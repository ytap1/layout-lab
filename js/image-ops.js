/* Layout Studio — lossless alpha analysis, trimming, BG removal & canvas ops */
import {
  DPI,
  ALPHA_THRESHOLD,
  state,
  nextUid,
} from './state.js';

/* ============================================================================
 * 4. ALPHA ANALYSIS, AUTO-TRIM, BG REMOVAL & MULTI-GRAPHIC SPLIT
 * ========================================================================== */
export function buildHitMask(sourceImg) {
  const sw = sourceImg.naturalWidth || sourceImg.width;
  const sh = sourceImg.naturalHeight || sourceImg.height;
  const MAX_DIM = 96;
  const scale = Math.min(1, MAX_DIM / Math.max(sw, sh));
  const mw = Math.max(1, Math.round(sw * scale));
  const mh = Math.max(1, Math.round(sh * scale));

  const c = document.createElement('canvas');
  c.width = mw;
  c.height = mh;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, mw, mh);
  ctx.drawImage(sourceImg, 0, 0, mw, mh);
  const data = ctx.getImageData(0, 0, mw, mh).data;
  const bits = new Uint8Array(mw * mh);
  let opaqueCount = 0;
  for (let i = 0; i < bits.length; i++) {
    if (data[i * 4 + 3] > ALPHA_THRESHOLD) {
      bits[i] = 1;
      opaqueCount++;
    }
  }
  return {
    w: mw,
    h: mh,
    data: bits,
    fillRatio: opaqueCount / Math.max(1, bits.length)
  };
}

export function analyzeSourceImage(sourceImg) {
  const sw = sourceImg.naturalWidth || sourceImg.width;
  const sh = sourceImg.naturalHeight || sourceImg.height;

  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, sw, sh);
  ctx.drawImage(sourceImg, 0, 0, sw, sh);
  const imgData = ctx.getImageData(0, 0, sw, sh).data;

  let hasTransparency = false;
  let minX = sw, minY = sh, maxX = -1, maxY = -1;

  for (let y = 0; y < sh; y++) {
    const rowOff = y * sw * 4;
    for (let x = 0; x < sw; x++) {
      const a = imgData[rowOff + x * 4 + 3];
      if (a < 250) hasTransparency = true;
      if (a > 4) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  let trimRect = { x: 0, y: 0, w: sw, h: sh };
  let trimmedPct = 0;
  if (maxX >= minX && maxY >= minY) {
    const tw = maxX - minX + 1;
    const th = maxY - minY + 1;
    trimRect = { x: minX, y: minY, w: tw, h: th };
    trimmedPct = Math.max(0, Math.round((1 - (tw * th) / (sw * sh)) * 100));
  }

  return { hasTransparency, trimRect, trimmedPct };
}

export function cropTransparentCanvas(sourceImg, rect) {
  const out = document.createElement('canvas');
  out.width = Math.max(1, rect.w);
  out.height = Math.max(1, rect.h);
  const ctx = out.getContext('2d');
  ctx.clearRect(0, 0, out.width, out.height);
  ctx.drawImage(sourceImg, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
  return out;
}

export function makeThumbDataUrl(sourceImg) {
  const sw = sourceImg.naturalWidth || sourceImg.width;
  const sh = sourceImg.naturalHeight || sourceImg.height;
  const maxDim = 128;
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.drawImage(sourceImg, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

// Edge flood-fill solid background remover (ONLY offered on opaque images!)
export function removeSolidBackgroundCanvas(sourceImg, tolerance = 28) {
  const sw = sourceImg.naturalWidth || sourceImg.width;
  const sh = sourceImg.naturalHeight || sourceImg.height;
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, sw, sh);
  ctx.drawImage(sourceImg, 0, 0, sw, sh);
  const imgData = ctx.getImageData(0, 0, sw, sh);
  const d = imgData.data;

  // Sample corner pixel average as background color
  const corners = [
    0,
    (sw - 1) * 4,
    (sh - 1) * sw * 4,
    ((sh - 1) * sw + (sw - 1)) * 4
  ];
  let br = 0, bg = 0, bb = 0;
  for (const idx of corners) {
    br += d[idx];
    bg += d[idx + 1];
    bb += d[idx + 2];
  }
  br /= 4; bg /= 4; bb /= 4;

  const tolSq = tolerance * tolerance * 3;
  const softSq = (tolerance + 18) * (tolerance + 18) * 3;
  const visited = new Uint8Array(sw * sh);
  const queue = new Int32Array(sw * sh);
  let qHead = 0, qTail = 0;

  function colorDistSq(pIdx) {
    const i = pIdx * 4;
    const dr = d[i] - br;
    const dg = d[i + 1] - bg;
    const db = d[i + 2] - bb;
    return dr * dr + dg * dg + db * db;
  }

  function enqueueBorder(x, y) {
    const idx = y * sw + x;
    if (visited[idx]) return;
    if (colorDistSq(idx) <= tolSq) {
      visited[idx] = 1;
      queue[qTail++] = idx;
    }
  }

  for (let x = 0; x < sw; x++) {
    enqueueBorder(x, 0);
    enqueueBorder(x, sh - 1);
  }
  for (let y = 0; y < sh; y++) {
    enqueueBorder(0, y);
    enqueueBorder(sw - 1, y);
  }

  while (qHead < qTail) {
    const cur = queue[qHead++];
    d[cur * 4 + 3] = 0;
    const cx = cur % sw;
    const cy = (cur - cx) / sw;
    const neighbors = [
      cx > 0 ? cur - 1 : -1,
      cx + 1 < sw ? cur + 1 : -1,
      cy > 0 ? cur - sw : -1,
      cy + 1 < sh ? cur + sw : -1
    ];
    for (const n of neighbors) {
      if (n < 0 || visited[n]) continue;
      const dist = colorDistSq(n);
      if (dist <= tolSq) {
        visited[n] = 1;
        queue[qTail++] = n;
      } else if (dist <= softSq) {
        // Soft anti-aliased edge feathering
        const frac = (dist - tolSq) / Math.max(1, softSq - tolSq);
        d[n * 4 + 3] = Math.min(d[n * 4 + 3], Math.round(255 * frac));
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return c;
}

// Detect separated transparent graphics (for multi-sticker transparent sheets)
export function detectGraphicClusters(sourceImg) {
  const sw = sourceImg.naturalWidth || sourceImg.width;
  const sh = sourceImg.naturalHeight || sourceImg.height;
  const MAX_WORK = 260;
  const scale = Math.min(1, MAX_WORK / Math.max(sw, sh));
  const ww = Math.max(1, Math.round(sw * scale));
  const wh = Math.max(1, Math.round(sh * scale));

  const c = document.createElement('canvas');
  c.width = ww;
  c.height = wh;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, ww, wh);
  ctx.drawImage(sourceImg, 0, 0, ww, wh);
  const data = ctx.getImageData(0, 0, ww, wh).data;

  const mask = new Uint8Array(ww * wh);
  for (let i = 0; i < mask.length; i++) {
    if (data[i * 4 + 3] > ALPHA_THRESHOLD) mask[i] = 1;
  }

  // Small morphological dilation (2px in work space) so nearby letters stay with their sticker
  const dil = new Uint8Array(ww * wh);
  const r = 2;
  for (let y = 0; y < wh; y++) {
    for (let x = 0; x < ww; x++) {
      if (!mask[y * ww + x]) continue;
      const y0 = Math.max(0, y - r), y1 = Math.min(wh - 1, y + r);
      const x0 = Math.max(0, x - r), x1 = Math.min(ww - 1, x + r);
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          dil[yy * ww + xx] = 1;
        }
      }
    }
  }

  const visited = new Uint8Array(ww * wh);
  const queue = new Int32Array(ww * wh);
  const rawBoxes = [];

  for (let i = 0; i < dil.length; i++) {
    if (!dil[i] || visited[i]) continue;
    let qHead = 0, qTail = 0;
    visited[i] = 1;
    queue[qTail++] = i;
    let minX = ww, minY = wh, maxX = 0, maxY = 0, count = 0;

    while (qHead < qTail) {
      const cur = queue[qHead++];
      const cx = cur % ww;
      const cy = (cur - cx) / ww;
      if (mask[cur]) {
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        count++;
      }
      const nbs = [
        cx > 0 ? cur - 1 : -1,
        cx + 1 < ww ? cur + 1 : -1,
        cy > 0 ? cur - ww : -1,
        cy + 1 < wh ? cur + ww : -1
      ];
      for (const n of nbs) {
        if (n >= 0 && dil[n] && !visited[n]) {
          visited[n] = 1;
          queue[qTail++] = n;
        }
      }
    }

    if (count >= Math.max(12, Math.round(ww * wh * 0.0015)) && maxX >= minX && maxY >= minY) {
      const pad = 2;
      const rx = Math.max(0, Math.floor((minX - pad) / scale));
      const ry = Math.max(0, Math.floor((minY - pad) / scale));
      const rw = Math.min(sw - rx, Math.ceil((maxX - minX + 1 + pad * 2) / scale));
      const rh = Math.min(sh - ry, Math.ceil((maxY - minY + 1 + pad * 2) / scale));
      rawBoxes.push({ x: rx, y: ry, w: rw, h: rh });
    }
  }

  return rawBoxes;
}

export function refreshDesignActiveImage(design, preservePhysicalScale = true) {
  const oldNatW = design.natW || design.origW;
  const oldWIn = design.wIn;

  const baseSource = design.editedCanvas || ((design.bgRemoved && design.bgRemovedCanvas) ? design.bgRemovedCanvas : design.origImg);
  const analysis = analyzeSourceImage(baseSource);
  design.hasTransparency = analysis.hasTransparency;
  design.trimRect = analysis.trimRect;
  design.trimmedPct = analysis.trimmedPct;

  if (design.trimEnabled && design.hasTransparency && design.trimmedPct > 0) {
    design.img = cropTransparentCanvas(baseSource, design.trimRect);
  } else {
    design.img = baseSource;
  }

  design.natW = design.img.naturalWidth || design.img.width;
  design.natH = design.img.naturalHeight || design.img.height;
  design.thumbUrl = makeThumbDataUrl(design.img);
  design.hitMask = buildHitMask(design.img);
  design.splitCount = design.hasTransparency ? detectGraphicClusters(design.img).length : 0;

  if (preservePhysicalScale && oldNatW > 0 && oldWIn > 0) {
    // Keep the same effective DPI so trimming empty borders shrinks the box, NOT stretches the art!
    const effDpi = oldNatW / oldWIn;
    design.wIn = Number(Math.max(0.2, design.natW / effDpi).toFixed(2));
    design.hIn = Number(Math.max(0.2, design.natH / effDpi).toFixed(2));
  }
}

export function cloneCanvas(sourceImg) {
  const w = Math.max(1, sourceImg.naturalWidth || sourceImg.width || 1);
  const h = Math.max(1, sourceImg.naturalHeight || sourceImg.height || 1);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(sourceImg, 0, 0, w, h);
  return c;
}

export function trimCanvasAlpha(srcCanvas) {
  const analysis = analyzeSourceImage(srcCanvas);
  if (analysis.trimmedPct > 0 && analysis.trimRect.w > 0 && analysis.trimRect.h > 0) {
    return cropTransparentCanvas(srcCanvas, analysis.trimRect);
  }
  return cloneCanvas(srcCanvas);
}

export function canvasHasVisiblePixels(srcCanvas) {
  const c = srcCanvas.getContext('2d', { willReadFrequently: true });
  const d = c.getImageData(0, 0, srcCanvas.width, srcCanvas.height).data;
  for (let i = 3; i < d.length; i += 4) {
    if (d[i] > 4) return true;
  }
  return false;
}

export function createDesignFromCanvas(canvas, name, effDpi = DPI, alreadyTrimmed = false) {
  const src = cloneCanvas(canvas);
  const analysis = analyzeSourceImage(src);
  const trimEnabled = !alreadyTrimmed && state.autoTrim && analysis.hasTransparency && analysis.trimmedPct >= 2;
  const activeImg = trimEnabled ? cropTransparentCanvas(src, analysis.trimRect) : src;
  const nw = activeImg.width;
  const nh = activeImg.height;
  const safeDpi = Math.max(30, effDpi || DPI);
  let wIn = nw / safeDpi;
  let hIn = nh / safeDpi;
  if (Math.max(wIn, hIn) > 11) {
    const r = 11 / Math.max(wIn, hIn);
    wIn *= r;
    hIn *= r;
  }
  if (Math.max(wIn, hIn) < 0.35) {
    const r = 0.35 / Math.max(0.01, Math.max(wIn, hIn));
    wIn *= r;
    hIn *= r;
  }
  const newDesign = {
    id: nextUid('dsn'),
    name: name.endsWith('.png') ? name : `${name}.png`,
    origImg: src,
    origUrl: null,
    origW: src.width,
    origH: src.height,
    hasTransparency: analysis.hasTransparency,
    trimRect: analysis.trimRect,
    trimmedPct: analysis.trimmedPct,
    trimEnabled,
    bgRemovedCanvas: null,
    bgRemoved: false,
    editedCanvas: null,
    img: activeImg,
    thumbUrl: makeThumbDataUrl(activeImg),
    natW: nw,
    natH: nh,
    wIn: Number(Math.max(0.25, wIn).toFixed(2)),
    hIn: Number(Math.max(0.25, hIn).toFixed(2)),
    lockAspect: true,
    qty: 1,
    allowRotate: true,
    isFiller: true,
    hitMask: buildHitMask(activeImg),
    splitCount: analysis.hasTransparency ? detectGraphicClusters(activeImg).length : 0
  };
  state.designs.push(newDesign);
  state.selectedDesignId = newDesign.id;
  state.dirtySincePack = true;
  return newDesign;
}

export function isSupportedImageFile(file) {
  if (!file) return false;
  if (/^image\/(png|jpeg|webp)$/i.test(file.type)) return true;
  return /\.(png|jpe?g|webp)$/i.test(file.name || '');
}

export function drawItemToContext(ctx, item, design) {
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const cx = item.x + item.w / 2;
  const cy = item.y + item.h / 2;
  ctx.translate(cx, cy);
  if (item.angle) ctx.rotate((item.angle * Math.PI) / 180);
  ctx.drawImage(design.img, -item.baseW / 2, -item.baseH / 2, item.baseW, item.baseH);
  ctx.restore();
}
