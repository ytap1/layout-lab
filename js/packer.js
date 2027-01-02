/* Layout Studio — True-Shape bitset nester, MaxRects packer & collision/snap */
import {
  DPI,
  ALPHA_THRESHOLD,
  state,
  history,
  pushUndo,
  updateUndoButtons,
  saveStorage,
  getSheetSpec,
  showToast,
  normalizeAngle,
  rotatedAABB,
  clearSelection,
  setSelection,
  createPlacedItem,
  uiHooks,
} from './state.js';

/* ============================================================================
 * 5. PACKING ENGINES: TRUE-SHAPE BITSET NESTER + MAXRECTS BOX PACKER
 * ========================================================================== */

// ── 5A. TRUE-SHAPE ALPHA-MASK BITSET PACKER ──
export function buildItemGridMask(sourceImg, baseW, baseH, angleDeg, cellPx, gapPx) {
  const aabb = rotatedAABB(baseW, baseH, angleDeg);
  const maskW = Math.max(1, Math.ceil(aabb.w / cellPx));
  const maskH = Math.max(1, Math.ceil(aabb.h / cellPx));

  // 2x supersampled rasterization so thin strokes/text are never missed
  const ss = 2;
  const cw = Math.max(2, maskW * ss);
  const ch = Math.max(2, maskH * ss);
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, cw, ch);

  const scale = ss / cellPx;
  ctx.save();
  ctx.translate((aabb.w * scale) / 2, (aabb.h * scale) / 2);
  if (angleDeg) ctx.rotate((angleDeg * Math.PI) / 180);
  ctx.drawImage(
    sourceImg,
    (-baseW * scale) / 2,
    (-baseH * scale) / 2,
    baseW * scale,
    baseH * scale
  );
  ctx.restore();

  const rgba = ctx.getImageData(0, 0, cw, ch).data;
  const solid = new Uint8Array(maskW * maskH);
  let solidCount = 0;

  for (let gy = 0; gy < maskH; gy++) {
    for (let gx = 0; gx < maskW; gx++) {
      let hit = false;
      const y0 = gy * ss;
      const x0 = gx * ss;
      for (let dy = 0; dy < ss && !hit; dy++) {
        const rowOff = (y0 + dy) * cw * 4;
        for (let dx = 0; dx < ss; dx++) {
          if (rgba[rowOff + (x0 + dx) * 4 + 3] > ALPHA_THRESHOLD) {
            hit = true;
            break;
          }
        }
      }
      if (hit) {
        solid[gy * maskW + gx] = 1;
        solidCount++;
      }
    }
  }

  // Fallback: if completely empty image, mark center cell
  if (solidCount === 0) {
    solid[0] = 1;
    solidCount = 1;
  }

  // Build 32 pre-shifted bitset variants for zero-shift collision testing
  const wordsPerRow = Math.ceil(maskW / 32) + 1;
  const shifted = new Array(32);
  const rowDensities = new Int32Array(maskH);

  for (let y = 0; y < maskH; y++) {
    let cnt = 0;
    const off = y * maskW;
    for (let x = 0; x < maskW; x++) if (solid[off + x]) cnt++;
    rowDensities[y] = cnt;
  }

  // Sort non-empty rows by density descending so collisions fail on row 0
  const checkRows = [];
  for (let y = 0; y < maskH; y++) {
    if (rowDensities[y] > 0) checkRows.push(y);
  }
  checkRows.sort((a, b) => rowDensities[b] - rowDensities[a]);

  for (let shift = 0; shift < 32; shift++) {
    const bits = new Uint32Array(maskH * wordsPerRow);
    for (let y = 0; y < maskH; y++) {
      const srcOff = y * maskW;
      const dstOff = y * wordsPerRow;
      for (let x = 0; x < maskW; x++) {
        if (!solid[srcOff + x]) continue;
        const bitPos = x + shift;
        bits[dstOff + (bitPos >>> 5)] |= (1 << (bitPos & 31)) >>> 0;
      }
    }
    shifted[shift] = bits;
  }

  // Precompute circular dilated stamp offsets for stamping onto sheet occupancy grid
  const dilR = gapPx > 0 ? Math.max(1, Math.ceil(gapPx / cellPx)) : 0;
  const dilW = maskW + dilR * 2;
  const dilH = maskH + dilR * 2;
  const dil = new Uint8Array(dilW * dilH);

  if (dilR === 0) {
    dil.set(solid);
  } else {
    // Precompute disk offsets
    const disk = [];
    const rSq = dilR * dilR + 0.25;
    for (let dy = -dilR; dy <= dilR; dy++) {
      for (let dx = -dilR; dx <= dilR; dx++) {
        if (dx * dx + dy * dy <= rSq) disk.push([dx, dy]);
      }
    }
    for (let y = 0; y < maskH; y++) {
      const rowOff = y * maskW;
      for (let x = 0; x < maskW; x++) {
        if (!solid[rowOff + x]) continue;
        for (let k = 0; k < disk.length; k++) {
          const nx = x + dilR + disk[k][0];
          const ny = y + dilR + disk[k][1];
          dil[ny * dilW + nx] = 1;
        }
      }
    }
  }

  // Compact list of horizontal spans in dilated mask for super-fast stamping
  const dilSpans = [];
  for (let y = 0; y < dilH; y++) {
    const off = y * dilW;
    let x = 0;
    while (x < dilW) {
      while (x < dilW && !dil[off + x]) x++;
      if (x >= dilW) break;
      const x0 = x;
      while (x < dilW && dil[off + x]) x++;
      dilSpans.push(y - dilR, x0 - dilR, x - 1 - dilR);
    }
  }

  return {
    bbW: aabb.w,
    bbH: aabb.h,
    baseW,
    baseH,
    angle: normalizeAngle(angleDeg),
    maskW,
    maskH,
    wordsPerRow,
    shifted,
    checkRows,
    dilSpans,
    solidCount
  };
}

export class AlphaOccupancySheet {
  constructor(usableW, usableH, cellPx, gapPx) {
    this.usableW = usableW;
    this.usableH = usableH;
    this.cellPx = cellPx;
    this.gapPx = gapPx;
    this.gridW = Math.max(1, Math.ceil(usableW / cellPx));
    this.gridH = Math.max(1, Math.ceil(usableH / cellPx));
    this.wordsPerRow = Math.ceil(this.gridW / 32) + 2;
    this.bits = new Uint32Array(this.gridH * this.wordsPerRow);
    this.maxOccupiedY = 0;
  }

  canPlace(mask, gx, gy) {
    const wpr = this.wordsPerRow;
    const mWpr = mask.wordsPerRow;
    const shift = gx & 31;
    const wordOff = gx >>> 5;
    const mBits = mask.shifted[shift];
    const sBits = this.bits;
    const checkRows = mask.checkRows;

    for (let i = 0; i < checkRows.length; i++) {
      const ry = checkRows[i];
      const sRow = (gy + ry) * wpr + wordOff;
      const mRow = ry * mWpr;
      for (let w = 0; w < mWpr; w++) {
        if ((sBits[sRow + w] & mBits[mRow + w]) !== 0) return false;
      }
    }
    return true;
  }

  stamp(mask, gx, gy) {
    const spans = mask.dilSpans;
    const gW = this.gridW;
    const gH = this.gridH;
    const wpr = this.wordsPerRow;
    const bits = this.bits;

    for (let i = 0; i < spans.length; i += 3) {
      const sy = gy + spans[i];
      if (sy < 0 || sy >= gH) continue;
      const sx0 = Math.max(0, gx + spans[i + 1]);
      const sx1 = Math.min(gW - 1, gx + spans[i + 2]);
      if (sx0 > sx1) continue;
      const rowOff = sy * wpr;
      const w0 = sx0 >>> 5;
      const w1 = sx1 >>> 5;
      if (w0 === w1) {
        const b0 = sx0 & 31;
        const b1 = sx1 & 31;
        const m = (b1 === 31 ? 0xffffffff : ((1 << (b1 + 1)) - 1)) & (~((1 << b0) - 1));
        bits[rowOff + w0] = (bits[rowOff + w0] | m) >>> 0;
      } else {
        const b0 = sx0 & 31;
        const b1 = sx1 & 31;
        bits[rowOff + w0] = (bits[rowOff + w0] | (~((1 << b0) - 1))) >>> 0;
        for (let w = w0 + 1; w < w1; w++) bits[rowOff + w] = 0xffffffff;
        const endM = b1 === 31 ? 0xffffffff : ((1 << (b1 + 1)) - 1);
        bits[rowOff + w1] = (bits[rowOff + w1] | endM) >>> 0;
      }
    }

    if (gy + mask.maskH > this.maxOccupiedY) {
      this.maxOccupiedY = Math.min(gH, gy + mask.maskH);
    }
  }

  // Find best placement for a list of rotated masks (minimizing roll height, then top-left pocket tuck)
  findBest(masks) {
    let best = null;
    let bestScore = Infinity;
    const curMaxY = this.maxOccupiedY;

    for (let mIdx = 0; mIdx < masks.length; mIdx++) {
      const mask = masks[mIdx];
      const maxGx = Math.floor((this.usableW - mask.bbW) / this.cellPx);
      const maxGy = Math.floor((this.usableH - mask.bbH) / this.cellPx);
      if (maxGx < 0 || maxGy < 0) continue;

      let foundInThisOrient = false;
      for (let gy = 0; gy <= maxGy; gy++) {
        const newBottom = Math.max(curMaxY, gy + mask.maskH);
        // Branch-and-bound: cannot beat current best newBottom!
        const minPossibleScore = newBottom * 100000 + gy * 100;
        if (minPossibleScore >= bestScore) break;

        for (let gx = 0; gx <= maxGx; gx++) {
          if (!this.canPlace(mask, gx, gy)) continue;

          // Prefer hugging left/right walls or existing ink to leave cleaner open space
          const edgeBonus = (gx === 0 || gx === maxGx) ? -12 : 0;
          // Slight tie-breaker favoring 0°/90° over 180°/270°/45° when tied
          const orientPenalty = mIdx * 2;
          const score = newBottom * 100000 + gy * 100 + gx + edgeBonus + orientPenalty;

          if (score < bestScore) {
            bestScore = score;
            best = { mask, gx, gy };
          }
          foundInThisOrient = true;
          // Check right-edge mirror candidate in same row too (great for symmetric left/right columns!)
          if (gx < maxGx && this.canPlace(mask, maxGx, gy)) {
            const rScore = newBottom * 100000 + gy * 100 + maxGx - 12 + orientPenalty;
            if (rScore < bestScore) {
              bestScore = rScore;
              best = { mask, gx: maxGx, gy };
            }
          }
          break; // Found leftmost fit on this row
        }

        if (foundInThisOrient && gy + mask.maskH >= curMaxY) {
          // Past existing bottom: first fitting row is strictly optimal for this orientation
          break;
        }
      }
    }

    return best;
  }
}

// ── 5B. MAXRECTS 2D BIN-PACKING ENGINE (STRAIGHT-CUT BOX MODE) ──
export class MaxRectsBin {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.freeRects = [{ x: 0, y: 0, w: width, h: height }];
    this.usedRects = [];
  }

  findBestPosition(w, h, allowRotate) {
    let bestScore1 = Infinity;
    let bestScore2 = Infinity;
    let bestNode = null;

    for (let i = 0; i < this.freeRects.length; i++) {
      const fr = this.freeRects[i];
      if (w <= fr.w && h <= fr.h) {
        const score1 = fr.y + h; // bottom-left gravity for roll efficiency
        const score2 = Math.min(fr.w - w, fr.h - h);
        if (score1 < bestScore1 || (score1 === bestScore1 && score2 < bestScore2)) {
          bestScore1 = score1;
          bestScore2 = score2;
          bestNode = { x: fr.x, y: fr.y, w, h, angle: 0 };
        }
      }
      if (allowRotate && w !== h && h <= fr.w && w <= fr.h) {
        const score1 = fr.y + w;
        const score2 = Math.min(fr.w - h, fr.h - w);
        if (score1 < bestScore1 || (score1 === bestScore1 && score2 < bestScore2)) {
          bestScore1 = score1;
          bestScore2 = score2;
          bestNode = { x: fr.x, y: fr.y, w: h, h: w, angle: 90 };
        }
      }
    }
    return bestNode;
  }

  placeRect(node) {
    let numRects = this.freeRects.length;
    for (let i = 0; i < numRects; i++) {
      if (this.splitFreeNode(this.freeRects[i], node)) {
        this.freeRects.splice(i, 1);
        i--;
        numRects--;
      }
    }
    this.pruneFreeList();
    this.usedRects.push(node);
  }

  insert(w, h, allowRotate) {
    const node = this.findBestPosition(w, h, allowRotate);
    if (!node) return null;
    this.placeRect(node);
    return node;
  }

  splitFreeNode(freeNode, usedNode) {
    if (
      usedNode.x >= freeNode.x + freeNode.w ||
      usedNode.x + usedNode.w <= freeNode.x ||
      usedNode.y >= freeNode.y + freeNode.h ||
      usedNode.y + usedNode.h <= freeNode.y
    ) {
      return false;
    }
    if (usedNode.x < freeNode.x + freeNode.w && usedNode.x + usedNode.w > freeNode.x) {
      if (usedNode.y > freeNode.y && usedNode.y < freeNode.y + freeNode.h) {
        this.freeRects.push({ x: freeNode.x, y: freeNode.y, w: freeNode.w, h: usedNode.y - freeNode.y });
      }
      if (usedNode.y + usedNode.h < freeNode.y + freeNode.h) {
        this.freeRects.push({ x: freeNode.x, y: usedNode.y + usedNode.h, w: freeNode.w, h: freeNode.y + freeNode.h - (usedNode.y + usedNode.h) });
      }
    }
    if (usedNode.y < freeNode.y + freeNode.h && usedNode.y + usedNode.h > freeNode.y) {
      if (usedNode.x > freeNode.x && usedNode.x < freeNode.x + freeNode.w) {
        this.freeRects.push({ x: freeNode.x, y: freeNode.y, w: usedNode.x - freeNode.x, h: freeNode.h });
      }
      if (usedNode.x + usedNode.w < freeNode.x + freeNode.w) {
        this.freeRects.push({ x: usedNode.x + usedNode.w, y: freeNode.y, w: freeNode.x + freeNode.w - (usedNode.x + usedNode.w), h: freeNode.h });
      }
    }
    return true;
  }

  pruneFreeList() {
    for (let i = 0; i < this.freeRects.length; i++) {
      for (let j = i + 1; j < this.freeRects.length; j++) {
        const a = this.freeRects[i];
        const b = this.freeRects[j];
        if (a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h) {
          this.freeRects.splice(i, 1);
          i--;
          break;
        }
        if (b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h) {
          this.freeRects.splice(j, 1);
          j--;
        }
      }
    }
  }
}

// ── 5C. PACKING ORCHESTRATION (TRUE-SHAPE & BOX, LOCKED ITEMS, FILL & REPEAT) ──
export function getAnglesForDesign(design) {
  if (!design.allowRotate) return [0];
  if (state.packMode === 'box') return [0, 90];
  if (state.allowDiagonal) return [0, 90, 180, 270, 45, 135, 225, 315];
  return [0, 90, 180, 270];
}

export function computeCellPx(usableW, usableH) {
  return Math.max(8, Math.ceil(Math.max(usableW, usableH) / 340));
}

export function makeMaskCache(cellPx, gapPx) {
  const cache = new Map();
  return function getMasks(design, baseW, baseH, angles) {
    const key = `${design.id}_${baseW}x${baseH}_${angles.join(',')}`;
    if (!cache.has(key)) {
      const list = angles.map(ang => buildItemGridMask(design.img, baseW, baseH, ang, cellPx, gapPx));
      cache.set(key, list);
    }
    return cache.get(key);
  };
}

export function stampExistingItemsOnAlphaSheet(sheetGrid, items, spec, designMap) {
  for (const it of items) {
    const d = designMap.get(it.designId);
    if (!d || !d.img) continue;
    const mask = buildItemGridMask(d.img, it.baseW, it.baseH, it.angle, sheetGrid.cellPx, spec.gapPx);
    const gx = Math.max(0, Math.round((it.x - spec.marginPx) / sheetGrid.cellPx));
    const gy = Math.max(0, Math.round((it.y - spec.marginPx) / sheetGrid.cellPx));
    sheetGrid.stamp(mask, gx, gy);
  }
}

export function autoPackAll(options = {}) {
  const { silent = false, recordUndo = true } = options;
  if (state.designs.length === 0) {
    if (!silent) showToast('Upload at least one design first.');
    return;
  }

  const spec = getSheetSpec();
  const usableW = spec.pxW - spec.marginPx * 2;
  const usableH = spec.pxH - spec.marginPx * 2;
  if (usableW <= 0 || usableH <= 0) {
    showToast('Safe margin is too large for the current sheet.');
    return;
  }

  const designMap = new Map(state.designs.map(d => [d.id, d]));

  // Preserve pinned/locked items on Sheet 1 (and subtract their count from jobs)
  const lockedItems = (state.sheets[0] || []).filter(it => it.locked && designMap.has(it.designId));
  const lockedCounts = new Map();
  for (const it of lockedItems) {
    lockedCounts.set(it.designId, (lockedCounts.get(it.designId) || 0) + 1);
  }

  const jobs = [];
  const oversized = [];

  for (const d of state.designs) {
    const qty = Math.max(0, Math.floor(d.qty || 0));
    const alreadyLocked = lockedCounts.get(d.id) || 0;
    const remainingQty = Math.max(0, qty - alreadyLocked);
    if (remainingQty === 0) continue;

    const wPx = Math.max(1, Math.round(d.wIn * DPI));
    const hPx = Math.max(1, Math.round(d.hIn * DPI));
    const fitsNormal = wPx <= usableW && hPx <= usableH;
    const fitsRot = d.allowRotate && hPx <= usableW && wPx <= usableH;
    if (!fitsNormal && !fitsRot) {
      oversized.push(d.name);
      continue;
    }

    for (let i = 0; i < remainingQty; i++) {
      jobs.push({
        design: d,
        designId: d.id,
        wPx,
        hPx,
        area: wPx * hPx * (d.hitMask?.fillRatio || 0.7),
        allowRotate: d.allowRotate
      });
    }
  }

  if (jobs.length === 0 && lockedItems.length === 0) {
    if (oversized.length > 0) {
      showToast(`Skipped oversized design(s): ${oversized.join(', ')}`);
    } else if (!silent) {
      showToast('Set copy quantity >= 1 on at least one design.');
    }
    return;
  }

  if (recordUndo) pushUndo();

  // Sort large items first so big concave graphics create pockets for smaller ones to tuck into
  jobs.sort((a, b) => {
    const maxA = Math.max(a.wPx, a.hPx);
    const maxB = Math.max(b.wPx, b.hPx);
    if (Math.abs(maxB - maxA) > 40) return maxB - maxA;
    return b.area - a.area;
  });

  const MAX_SHEETS = 50;
  const packedSheets = [lockedItems.map(it => ({ ...it }))];

  if (state.packMode === 'true-shape') {
    const cellPx = computeCellPx(usableW, usableH);
    const getMasks = makeMaskCache(cellPx, spec.gapPx);
    const grids = [new AlphaOccupancySheet(usableW, usableH, cellPx, spec.gapPx)];
    if (lockedItems.length > 0) {
      stampExistingItemsOnAlphaSheet(grids[0], lockedItems, spec, designMap);
    }

    for (const job of jobs) {
      const angles = getAnglesForDesign(job.design);
      const masks = getMasks(job.design, job.wPx, job.hPx, angles);
      let placed = null;
      let targetIdx = -1;

      for (let b = 0; b < grids.length; b++) {
        const hit = grids[b].findBest(masks);
        if (hit) {
          placed = hit;
          targetIdx = b;
          break;
        }
      }

      if (!placed && grids.length < MAX_SHEETS) {
        const nextGrid = new AlphaOccupancySheet(usableW, usableH, cellPx, spec.gapPx);
        const hit = nextGrid.findBest(masks);
        if (hit) {
          grids.push(nextGrid);
          packedSheets.push([]);
          placed = hit;
          targetIdx = grids.length - 1;
        }
      }

      if (placed) {
        grids[targetIdx].stamp(placed.mask, placed.gx, placed.gy);
        const px = Math.min(spec.pxW - spec.marginPx - placed.mask.bbW, spec.marginPx + placed.gx * cellPx);
        const py = Math.min(spec.pxH - spec.marginPx - placed.mask.bbH, spec.marginPx + placed.gy * cellPx);
        packedSheets[targetIdx].push(
          createPlacedItem(job.designId, px, py, job.wPx, job.hPx, placed.mask.angle, false)
        );
      }
    }
  } else {
    // Box Mode (MaxRects)
    const binW = usableW + spec.gapPx;
    const binH = usableH + spec.gapPx;
    const bins = [new MaxRectsBin(binW, binH)];
    for (const it of lockedItems) {
      const rx = Math.max(0, it.x - spec.marginPx);
      const ry = Math.max(0, it.y - spec.marginPx);
      bins[0].placeRect({ x: rx, y: ry, w: Math.min(binW - rx, it.w + spec.gapPx), h: Math.min(binH - ry, it.h + spec.gapPx) });
    }

    for (const job of jobs) {
      const reqW = job.wPx + spec.gapPx;
      const reqH = job.hPx + spec.gapPx;
      let placed = null;
      let targetIdx = -1;

      for (let b = 0; b < bins.length; b++) {
        const res = bins[b].insert(reqW, reqH, job.allowRotate);
        if (res) {
          placed = res;
          targetIdx = b;
          break;
        }
      }

      if (!placed && bins.length < MAX_SHEETS) {
        const newBin = new MaxRectsBin(binW, binH);
        const res = newBin.insert(reqW, reqH, job.allowRotate);
        if (res) {
          bins.push(newBin);
          packedSheets.push([]);
          placed = res;
          targetIdx = bins.length - 1;
        }
      }

      if (placed) {
        packedSheets[targetIdx].push(
          createPlacedItem(job.designId, spec.marginPx + placed.x, spec.marginPx + placed.y, job.wPx, job.hPx, placed.angle, false)
        );
      }
    }
  }

  state.sheets = packedSheets;
  state.currentSheetIdx = 0;
  clearSelection();
  state.dirtySincePack = false;
  recomputeCollisions();
  uiHooks.updateAllUI();
  uiHooks.fitSheetToViewport();

  if (!silent) {
    const totalPlaced = packedSheets.reduce((s, sh) => s + sh.length, 0);
    const modeTag = state.packMode === 'true-shape' ? 'True-Shape nested' : 'Box packed';
    if (oversized.length > 0) {
      showToast(`${modeTag} ${totalPlaced} pcs. Oversized skipped: ${oversized.join(', ')}`);
    } else if (packedSheets.length > 1) {
      showToast(`${modeTag} ${totalPlaced} pcs across ${packedSheets.length} sheets.`);
    } else {
      showToast(`${modeTag} ${totalPlaced} pcs onto 1 sheet.`);
    }
  }
}

// Tuck copies of candidate designs into every leftover pocket on current sheet
export function fillGapsWithDesigns(candidateDesigns, label) {
  if (!candidateDesigns || candidateDesigns.length === 0) {
    showToast('Upload at least one design to fill space.');
    return 0;
  }

  const spec = getSheetSpec();
  const usableW = spec.pxW - spec.marginPx * 2;
  const usableH = spec.pxH - spec.marginPx * 2;
  const curItems = state.sheets[state.currentSheetIdx] || [];
  const designMap = new Map(state.designs.map(d => [d.id, d]));

  // Sort candidates medium-to-small so larger gaps get filled before tiny corners
  const ordered = [...candidateDesigns].sort((a, b) => (b.wIn * b.hIn) - (a.wIn * a.hIn));
  let added = 0;
  const MAX_FILL = 300;

  pushUndo();

  if (state.packMode === 'true-shape') {
    const cellPx = computeCellPx(usableW, usableH);
    const getMasks = makeMaskCache(cellPx, spec.gapPx);
    const grid = new AlphaOccupancySheet(usableW, usableH, cellPx, spec.gapPx);
    stampExistingItemsOnAlphaSheet(grid, curItems, spec, designMap);

    // Round-robin through candidate designs from largest to smallest until nothing fits
    for (const d of ordered) {
      const wPx = Math.max(1, Math.round(d.wIn * DPI));
      const hPx = Math.max(1, Math.round(d.hIn * DPI));
      const masks = getMasks(d, wPx, hPx, getAnglesForDesign(d));

      while (added < MAX_FILL) {
        const hit = grid.findBest(masks);
        if (!hit) break;
        grid.stamp(hit.mask, hit.gx, hit.gy);
        const px = Math.min(spec.pxW - spec.marginPx - hit.mask.bbW, spec.marginPx + hit.gx * cellPx);
        const py = Math.min(spec.pxH - spec.marginPx - hit.mask.bbH, spec.marginPx + hit.gy * cellPx);
        curItems.push(createPlacedItem(d.id, px, py, wPx, hPx, hit.mask.angle, false));
        added++;
      }
    }
  } else {
    const binW = usableW + spec.gapPx;
    const binH = usableH + spec.gapPx;
    const bin = new MaxRectsBin(binW, binH);
    for (const it of curItems) {
      const rx = Math.max(0, it.x - spec.marginPx);
      const ry = Math.max(0, it.y - spec.marginPx);
      bin.placeRect({ x: rx, y: ry, w: Math.min(binW - rx, it.w + spec.gapPx), h: Math.min(binH - ry, it.h + spec.gapPx) });
    }
    for (const d of ordered) {
      const wPx = Math.max(1, Math.round(d.wIn * DPI));
      const hPx = Math.max(1, Math.round(d.hIn * DPI));
      const reqW = wPx + spec.gapPx;
      const reqH = hPx + spec.gapPx;
      while (added < MAX_FILL) {
        const res = bin.insert(reqW, reqH, d.allowRotate);
        if (!res) break;
        curItems.push(createPlacedItem(d.id, spec.marginPx + res.x, spec.marginPx + res.y, wPx, hPx, res.angle, false));
        added++;
      }
    }
  }

  if (added === 0) {
    history.undo.pop();
    updateUndoButtons();
    showToast(`No remaining pocket fits ${label} on Sheet ${state.currentSheetIdx + 1}.`);
  } else {
    recomputeCollisions();
    uiHooks.updateAllUI();
    showToast(`Tucked ${added} extra piece(s) (${label}) into leftover space!`);
  }
  return added;
}

// Repeat entire design set proportionally until the current sheet is maximized, then tuck fillers!
export function repeatWholeSetToFillSheet() {
  const activeDesigns = state.designs.filter(d => (d.qty || 0) > 0);
  if (activeDesigns.length === 0) {
    showToast('Set qty >= 1 on at least one design first.');
    return;
  }

  const spec = getSheetSpec();
  const usableW = spec.pxW - spec.marginPx * 2;
  const usableH = spec.pxH - spec.marginPx * 2;
  const cellPx = computeCellPx(usableW, usableH);
  const getMasks = makeMaskCache(cellPx, spec.gapPx);

  // Build one cycle of jobs
  const cycleJobs = [];
  for (const d of activeDesigns) {
    const wPx = Math.max(1, Math.round(d.wIn * DPI));
    const hPx = Math.max(1, Math.round(d.hIn * DPI));
    for (let i = 0; i < d.qty; i++) {
      cycleJobs.push({ design: d, wPx, hPx, area: wPx * hPx * (d.hitMask?.fillRatio || 0.7) });
    }
  }
  cycleJobs.sort((a, b) => Math.max(b.wPx, b.hPx) - Math.max(a.wPx, a.hPx) || b.area - a.area);

  pushUndo();

  const grid = new AlphaOccupancySheet(usableW, usableH, cellPx, spec.gapPx);
  const placedItems = [];
  let fullCycles = 0;
  const MAX_CYCLES = 25;

  for (let cyc = 0; cyc < MAX_CYCLES; cyc++) {
    // Try packing a full cycle on a cloned grid so we only commit complete cycles
    const trialBits = new Uint32Array(grid.bits);
    const trialMaxY = grid.maxOccupiedY;
    const trialPlaced = [];
    let allFit = true;

    for (const job of cycleJobs) {
      const masks = getMasks(job.design, job.wPx, job.hPx, getAnglesForDesign(job.design));
      const hit = grid.findBest(masks);
      if (!hit) {
        allFit = false;
        break;
      }
      grid.stamp(hit.mask, hit.gx, hit.gy);
      const px = Math.min(spec.pxW - spec.marginPx - hit.mask.bbW, spec.marginPx + hit.gx * cellPx);
      const py = Math.min(spec.pxH - spec.marginPx - hit.mask.bbH, spec.marginPx + hit.gy * cellPx);
      trialPlaced.push(createPlacedItem(job.design.id, px, py, job.wPx, job.hPx, hit.mask.angle, false));
    }

    if (allFit) {
      placedItems.push(...trialPlaced);
      fullCycles++;
    } else {
      // Restore grid to before the partial cycle
      grid.bits.set(trialBits);
      grid.maxOccupiedY = trialMaxY;
      break;
    }
  }

  // Now tuck filler designs into any leftover pockets!
  const fillers = state.designs.filter(d => d.isFiller).sort((a, b) => (a.wIn * a.hIn) - (b.wIn * b.hIn));
  let fillerCount = 0;
  for (const d of fillers) {
    const wPx = Math.max(1, Math.round(d.wIn * DPI));
    const hPx = Math.max(1, Math.round(d.hIn * DPI));
    const masks = getMasks(d, wPx, hPx, getAnglesForDesign(d));
    while (fillerCount < 200) {
      const hit = grid.findBest(masks);
      if (!hit) break;
      grid.stamp(hit.mask, hit.gx, hit.gy);
      const px = Math.min(spec.pxW - spec.marginPx - hit.mask.bbW, spec.marginPx + hit.gx * cellPx);
      const py = Math.min(spec.pxH - spec.marginPx - hit.mask.bbH, spec.marginPx + hit.gy * cellPx);
      placedItems.push(createPlacedItem(d.id, px, py, wPx, hPx, hit.mask.angle, false));
      fillerCount++;
    }
  }

  if (placedItems.length === 0) {
    history.undo.pop();
    updateUndoButtons();
    showToast('Designs are too large to fit on the current sheet.');
    return;
  }

  state.sheets[state.currentSheetIdx] = placedItems;
  clearSelection();
  state.dirtySincePack = false;
  recomputeCollisions();
  uiHooks.updateAllUI();
  uiHooks.fitSheetToViewport();
  showToast(`Repeated set ${fullCycles}× + tucked ${fillerCount} filler(s) (${placedItems.length} total pcs)!`);
}

export function placeSingleCopyOnSheet(design) {
  const spec = getSheetSpec();
  const usableW = spec.pxW - spec.marginPx * 2;
  const usableH = spec.pxH - spec.marginPx * 2;
  const curItems = state.sheets[state.currentSheetIdx] || [];
  const designMap = new Map(state.designs.map(d => [d.id, d]));

  const wPx = Math.max(1, Math.round(design.wIn * DPI));
  const hPx = Math.max(1, Math.round(design.hIn * DPI));
  const cellPx = computeCellPx(usableW, usableH);
  const grid = new AlphaOccupancySheet(usableW, usableH, cellPx, spec.gapPx);
  stampExistingItemsOnAlphaSheet(grid, curItems, spec, designMap);

  const masks = getAnglesForDesign(design).map(ang => buildItemGridMask(design.img, wPx, hPx, ang, cellPx, spec.gapPx));
  const hit = grid.findBest(masks);

  pushUndo();
  let newItem;
  if (hit) {
    const px = Math.min(spec.pxW - spec.marginPx - hit.mask.bbW, spec.marginPx + hit.gx * cellPx);
    const py = Math.min(spec.pxH - spec.marginPx - hit.mask.bbH, spec.marginPx + hit.gy * cellPx);
    newItem = createPlacedItem(design.id, px, py, wPx, hPx, hit.mask.angle, false);
  } else {
    // Place centered if sheet is full so user can still resize/nudge
    newItem = createPlacedItem(
      design.id,
      Math.max(0, Math.round((spec.pxW - wPx) / 2)),
      Math.max(0, Math.round((spec.pxH - hPx) / 2)),
      wPx, hPx, 0, false
    );
  }
  curItems.push(newItem);
  setSelection([newItem.uid]);
  recomputeCollisions();
  uiHooks.updateAllUI();
  showToast(hit ? `Placed "${design.name}" into open pocket.` : `Sheet full — placed "${design.name}" at center.`);
}

export function trimSheetHeightToContent() {
  const spec = getSheetSpec();
  const curItems = state.sheets[state.currentSheetIdx] || [];
  if (curItems.length === 0) {
    showToast('Place designs on the sheet before trimming height.');
    return;
  }
  let maxBottomPx = spec.marginPx;
  for (const it of curItems) {
    if (it.y + it.h > maxBottomPx) maxBottomPx = it.y + it.h;
  }
  const targetPxH = Math.min(spec.pxH, Math.max(300, Math.ceil(maxBottomPx + spec.marginPx)));
  const newHIn = Number((targetPxH / DPI).toFixed(2));
  const newWIn = Number((spec.pxW / DPI).toFixed(2));

  state.presetKey = 'custom';
  state.customW = newWIn;
  state.customH = newHIn;
  state.customUnit = 'in';
  uiHooks.syncSheetInputs();
  saveStorage();
  uiHooks.updateAllUI();
  uiHooks.fitSheetToViewport();
  showToast(`Trimmed roll height to ${newHIn}" (${targetPxH} px @ 300 DPI).`);
}

/* ============================================================================
 * 6. ALPHA-AWARE HIT TESTING, COLLISION CHECK & MAGNETIC SNAPPING
 * ========================================================================== */
export function isPointOpaqueInItem(pt, item, design) {
  if (!design || !design.hitMask) return true;
  const cx = item.x + item.w / 2;
  const cy = item.y + item.h / 2;
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  const rad = -(item.angle || 0) * Math.PI / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const lx = dx * cos - dy * sin + item.baseW / 2;
  const ly = dx * sin + dy * cos + item.baseH / 2;
  if (lx < 0 || ly < 0 || lx >= item.baseW || ly >= item.baseH) return false;
  const hm = design.hitMask;
  const mx = Math.min(hm.w - 1, Math.max(0, Math.floor((lx / item.baseW) * hm.w)));
  const my = Math.min(hm.h - 1, Math.max(0, Math.floor((ly / item.baseH) * hm.h)));
  return hm.data[my * hm.w + mx] === 1;
}

export function itemsAlphaOverlap(a, dA, b, dB) {
  const ix0 = Math.max(a.x, b.x);
  const iy0 = Math.max(a.y, b.y);
  const ix1 = Math.min(a.x + a.w, b.x + b.w);
  const iy1 = Math.min(a.y + a.h, b.y + b.h);
  if (ix1 - ix0 < 4 || iy1 - iy0 < 4) return false;

  const samples = 28;
  const stepX = Math.max(2, (ix1 - ix0) / samples);
  const stepY = Math.max(2, (iy1 - iy0) / samples);
  for (let y = iy0 + stepY * 0.5; y < iy1; y += stepY) {
    for (let x = ix0 + stepX * 0.5; x < ix1; x += stepX) {
      const pt = { x, y };
      if (isPointOpaqueInItem(pt, a, dA) && isPointOpaqueInItem(pt, b, dB)) {
        return true;
      }
    }
  }
  return false;
}

export function recomputeCollisions() {
  const set = new Set();
  const items = state.sheets[state.currentSheetIdx] || [];
  const designMap = new Map(state.designs.map(d => [d.id, d]));

  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    const dA = designMap.get(a.designId);
    if (!dA) continue;
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j];
      if (a.groupId && a.groupId === b.groupId) continue;
      const dB = designMap.get(b.designId);
      if (!dB) continue;
      if (itemsAlphaOverlap(a, dA, b, dB)) {
        set.add(a.uid);
        set.add(b.uid);
      }
    }
  }
  state.collidingUids = set;
}

export function computeSnappedPosition(dragItem, rawX, rawY, spec, bypassSnap) {
  state.activeSnapLines = [];
  let x = Math.max(0, Math.min(spec.pxW - dragItem.w, Math.round(rawX)));
  let y = Math.max(0, Math.min(spec.pxH - dragItem.h, Math.round(rawY)));

  if (!state.snapEnabled || bypassSnap) return { x, y };

  const thresh = Math.max(12, Math.round(10 / Math.max(0.05, state.zoom)));
  const items = state.sheets[state.currentSheetIdx] || [];
  const gap = spec.gapPx;

  let bestDx = thresh + 1;
  let snapX = null;
  let snapXLine = null;
  let bestDy = thresh + 1;
  let snapY = null;
  let snapYLine = null;

  const tryX = (targetX, linePos) => {
    const d = Math.abs(x - targetX);
    if (d < bestDx) {
      bestDx = d;
      snapX = targetX;
      snapXLine = linePos;
    }
  };
  const tryY = (targetY, linePos) => {
    const d = Math.abs(y - targetY);
    if (d < bestDy) {
      bestDy = d;
      snapY = targetY;
      snapYLine = linePos;
    }
  };

  // Sheet margin & center snaps
  tryX(spec.marginPx, spec.marginPx);
  tryX(spec.pxW - spec.marginPx - dragItem.w, spec.pxW - spec.marginPx);
  tryX(Math.round((spec.pxW - dragItem.w) / 2), Math.round(spec.pxW / 2));

  tryY(spec.marginPx, spec.marginPx);
  tryY(spec.pxH - spec.marginPx - dragItem.h, spec.pxH - spec.marginPx);

  // Neighbor item edges & cut-gap snaps
  for (const other of items) {
    if (other.uid === dragItem.uid || (dragItem.excludeUids && dragItem.excludeUids.has(other.uid))) continue;
    // Same-edge alignment
    tryX(other.x, other.x);
    tryX(other.x + other.w - dragItem.w, other.x + other.w);
    // Cut-gap abutment left/right
    tryX(other.x + other.w + gap, other.x + other.w + gap);
    tryX(other.x - gap - dragItem.w, other.x - gap);

    tryY(other.y, other.y);
    tryY(other.y + other.h - dragItem.h, other.y + other.h);
    // Cut-gap abutment top/bottom
    tryY(other.y + other.h + gap, other.y + other.h + gap);
    tryY(other.y - gap - dragItem.h, other.y - gap);
  }

  if (snapX !== null) {
    x = Math.max(0, Math.min(spec.pxW - dragItem.w, Math.round(snapX)));
    state.activeSnapLines.push({ axis: 'x', pos: snapXLine });
  }
  if (snapY !== null) {
    y = Math.max(0, Math.min(spec.pxH - dragItem.h, Math.round(snapY)));
    state.activeSnapLines.push({ axis: 'y', pos: snapYLine });
  }

  return { x, y };
}
