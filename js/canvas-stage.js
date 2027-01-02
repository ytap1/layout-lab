/* Layout Studio — high-DPI Retina main sheet canvas & pointer interactions */
import {
  state,
  el,
  pushUndo,
  getSheetSpec,
  normalizeAngle,
  rotatedAABB,
  setSelection,
  toggleSelection,
  clearSelection,
  getSelectedItems,
  getSelectionBounds,
  areSelectedItemsSingleGroup,
  uiHooks,
} from './state.js';
import { drawItemToContext } from './image-ops.js';
import {
  isPointOpaqueInItem,
  recomputeCollisions,
  computeSnappedPosition,
} from './packer.js';

/* ============================================================================
 * 7. PREVIEW RENDERING (BACKDROPS, GUIDES, HANDLES, SNAP LINES, OVERLAPS)
 * ========================================================================== */
export function getSelectionHandles(item) {
  // Handle size & rotation stem in sheet pixels, scaled so they look crisp at any zoom
  const invZoom = 1 / Math.max(0.03, state.zoom);
  const r = 7 * invZoom;
  const stem = 26 * invZoom;
  const cx = item.x + item.w / 2;
  return {
    r,
    corners: [
      { id: 'nw', x: item.x, y: item.y },
      { id: 'ne', x: item.x + item.w, y: item.y },
      { id: 'se', x: item.x + item.w, y: item.y + item.h },
      { id: 'sw', x: item.x, y: item.y + item.h }
    ],
    rotate: { id: 'rotate', x: cx, y: item.y - stem, stemY: item.y }
  };
}

const checkerPatternCache = { key: null, pattern: null };

export function getPreviewBackdropFill(ctx, bg) {
  if (bg === 'dark-solid') return '#0f172a';
  if (bg === 'light-solid') return '#ffffff';
  if (checkerPatternCache.key === bg && checkerPatternCache.pattern) {
    return checkerPatternCache.pattern;
  }
  let c1 = '#64748b', c2 = '#7c8ba1'; // mid-checker
  if (bg === 'dark-checker') { c1 = '#1c212e'; c2 = '#252c3d'; }
  else if (bg === 'light-checker') { c1 = '#e2e8f0'; c2 = '#f8fafc'; }
  const tile = 16;
  const pCanvas = document.createElement('canvas');
  pCanvas.width = tile * 2;
  pCanvas.height = tile * 2;
  const pCtx = pCanvas.getContext('2d');
  pCtx.fillStyle = c1;
  pCtx.fillRect(0, 0, tile * 2, tile * 2);
  pCtx.fillStyle = c2;
  pCtx.fillRect(0, 0, tile, tile);
  pCtx.fillRect(tile, tile, tile, tile);
  const pat = ctx.createPattern(pCanvas, 'repeat');
  checkerPatternCache.key = bg;
  checkerPatternCache.pattern = pat;
  return pat || c1;
}

export function renderPreview() {
  const spec = getSheetSpec();
  const rect = el.viewport.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;

  const canvas = el.previewCanvas;
  const ctx = canvas.getContext('2d');
  const vw = Math.max(1, Math.floor(rect.width));
  const vh = Math.max(1, Math.floor(rect.height));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.floor(vw * dpr);
  const ch = Math.floor(vh * dpr);

  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, vw, vh);

  const sx = state.panX;
  const sy = state.panY;
  const sw = spec.pxW * state.zoom;
  const sh = spec.pxH * state.zoom;

  // Sheet drop shadow (screen space)
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(sx, sy, sw, sh);
  ctx.restore();

  // Crisp screen-space backdrop clipped to visible sheet area (aligned to sheet origin)
  const clipX = Math.max(0, sx);
  const clipY = Math.max(0, sy);
  const clipR = Math.min(vw, sx + sw);
  const clipB = Math.min(vh, sy + sh);
  if (clipR > clipX && clipB > clipY) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(clipX, clipY, clipR - clipX, clipB - clipY);
    ctx.clip();
    ctx.translate(sx, sy);
    ctx.fillStyle = getPreviewBackdropFill(ctx, state.backdrop);
    ctx.fillRect(clipX - sx, clipY - sy, clipR - clipX, clipB - clipY);
    ctx.restore();
  }

  // Enter full-resolution sheet coordinate space
  ctx.save();
  ctx.translate(state.panX, state.panY);
  ctx.scale(state.zoom, state.zoom);

  if (state.mirrorPreview) {
    ctx.translate(spec.pxW, 0);
    ctx.scale(-1, 1);
  }

  const invZoom = 1 / Math.max(0.02, state.zoom);

  // Visible bounds in sheet coords (for culling off-screen items)
  const rawMinX = -state.panX / state.zoom;
  const rawMaxX = (vw - state.panX) / state.zoom;
  const padPx = 64 * invZoom;
  const visMinX = (state.mirrorPreview ? spec.pxW - rawMaxX : rawMinX) - padPx;
  const visMaxX = (state.mirrorPreview ? spec.pxW - rawMinX : rawMaxX) + padPx;
  const visMinY = -state.panY / state.zoom - padPx;
  const visMaxY = (vh - state.panY) / state.zoom + padPx;

  // Subtle sheet border
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1 * invZoom;
  ctx.strokeRect(0, 0, spec.pxW, spec.pxH);
  ctx.restore();

  // Safe edge margin guide
  if (state.showGuides && spec.marginPx > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.8)';
    ctx.lineWidth = 1.5 * invZoom;
    ctx.setLineDash([8 * invZoom, 6 * invZoom]);
    ctx.strokeRect(
      spec.marginPx,
      spec.marginPx,
      spec.pxW - spec.marginPx * 2,
      spec.pxH - spec.marginPx * 2
    );
    ctx.restore();
  }

  const designMap = new Map(state.designs.map(d => [d.id, d]));
  const items = state.sheets[state.currentSheetIdx] || [];
  let selectedItem = null;

  for (const item of items) {
    if (item.uid === state.selectedItemUid) {
      selectedItem = item;
    }

    // Skip items completely outside the viewport
    if (
      item.x + item.w < visMinX ||
      item.x > visMaxX ||
      item.y + item.h < visMinY ||
      item.y > visMaxY
    ) {
      continue;
    }

    const design = designMap.get(item.designId);
    if (!design || !design.img) continue;

    if (state.showGuides && spec.gapPx > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
      ctx.lineWidth = 1 * invZoom;
      ctx.setLineDash([4 * invZoom, 4 * invZoom]);
      ctx.strokeRect(
        item.x - spec.gapPx / 2,
        item.y - spec.gapPx / 2,
        item.w + spec.gapPx,
        item.h + spec.gapPx
      );
      ctx.restore();
    }

    drawItemToContext(ctx, item, design);

    // Highlight real alpha collisions in red
    if (state.collidingUids.has(item.uid)) {
      ctx.save();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.5 * invZoom;
      ctx.setLineDash([6 * invZoom, 4 * invZoom]);
      ctx.strokeRect(item.x, item.y, item.w, item.h);
      ctx.restore();
    }

    // Locked/pinned badge
    if (item.locked) {
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.9)';
      ctx.lineWidth = 1.5 * invZoom;
      ctx.strokeRect(item.x, item.y, item.w, item.h);
      ctx.restore();
    }
  }

  // Active smart snap lines while dragging
  if (state.activeSnapLines.length > 0) {
    ctx.save();
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 1.5 * invZoom;
    ctx.setLineDash([6 * invZoom, 4 * invZoom]);
    for (const line of state.activeSnapLines) {
      ctx.beginPath();
      if (line.axis === 'x') {
        ctx.moveTo(line.pos, 0);
        ctx.lineTo(line.pos, spec.pxH);
      } else {
        ctx.moveTo(0, line.pos);
        ctx.lineTo(spec.pxW, line.pos);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // Draw selection box + interactive resize & rotate handles on top (unclipped)
  const selItems = getSelectedItems();
  if (selItems.length === 1) {
    const sel = selItems[0];
    const h = getSelectionHandles(sel);
    ctx.save();
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2 * invZoom;
    ctx.strokeRect(sel.x, sel.y, sel.w, sel.h);

    // Rotation stem & handle
    ctx.beginPath();
    ctx.moveTo(h.rotate.x, h.rotate.stemY);
    ctx.lineTo(h.rotate.x, h.rotate.y);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#3b82f6';
    ctx.beginPath();
    ctx.arc(h.rotate.x, h.rotate.y, h.r * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Corner resize handles
    for (const c of h.corners) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#3b82f6';
      ctx.fillRect(c.x - h.r, c.y - h.r, h.r * 2, h.r * 2);
      ctx.strokeRect(c.x - h.r, c.y - h.r, h.r * 2, h.r * 2);
    }
    ctx.restore();
  } else if (selItems.length >= 2) {
    const isSingleGroup = areSelectedItemsSingleGroup(selItems);
    const primaryColor = isSingleGroup ? '#14b8a6' : '#3b82f6';
    const bounds = getSelectionBounds(selItems);
    const h = getSelectionHandles(bounds);

    ctx.save();
    ctx.strokeStyle = isSingleGroup ? 'rgba(20, 184, 166, 0.55)' : 'rgba(59, 130, 246, 0.55)';
    ctx.lineWidth = 1.4 * invZoom;
    ctx.setLineDash([5 * invZoom, 4 * invZoom]);
    for (const it of selItems) {
      ctx.strokeRect(it.x, it.y, it.w, it.h);
    }
    ctx.setLineDash([]);

    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = 2.2 * invZoom;
    ctx.strokeRect(bounds.x, bounds.y, bounds.w, bounds.h);

    for (const c of h.corners) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = primaryColor;
      ctx.fillRect(c.x - h.r, c.y - h.r, h.r * 2, h.r * 2);
      ctx.strokeRect(c.x - h.r, c.y - h.r, h.r * 2, h.r * 2);
    }
    ctx.restore();
  }

  // Marquee selection box (Shift+Drag on empty space)
  if (state.marqueeRect) {
    const mr = state.marqueeRect;
    ctx.save();
    ctx.fillStyle = 'rgba(59, 130, 246, 0.12)';
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 1.6 * invZoom;
    ctx.setLineDash([6 * invZoom, 4 * invZoom]);
    ctx.fillRect(mr.x, mr.y, mr.w, mr.h);
    ctx.strokeRect(mr.x, mr.y, mr.w, mr.h);
    ctx.restore();
  }

  ctx.restore();
}

export function applyTransform() {
  el.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
  renderPreview();
}

export function fitSheetToViewport() {
  const spec = getSheetSpec();
  const rect = el.viewport.getBoundingClientRect();
  if (rect.width < 20 || rect.height < 20) return;
  const pad = 28;
  const scaleX = (rect.width - pad * 2) / spec.pxW;
  const scaleY = (rect.height - pad * 2) / spec.pxH;
  state.zoom = Math.max(0.02, Math.min(2, Math.min(scaleX, scaleY)));
  state.panX = (rect.width - spec.pxW * state.zoom) / 2;
  state.panY = (rect.height - spec.pxH * state.zoom) / 2;
  applyTransform();
}

/* ============================================================================
 * 11. INTERACTIVE CANVAS: ALPHA SELECT, DRAG+SNAP, RESIZE, ROTATE, PAN & PINCH
 * ========================================================================== */
const activePointers = new Map();
let pinchStartDist = 0;
let pinchStartZoom = 1;
let pinchStartMid = { x: 0, y: 0 };
let pinchStartPan = { x: 0, y: 0 };

let pointerMode = null; // 'drag-item' | 'resize' | 'group-resize' | 'rotate' | 'marquee' | 'pan'
let activeHandle = null;
let dragItem = null;
let dragItemsStart = [];
let dragBoundsStart = null;
let groupResizeStart = null;
let marqueeStart = null;
let dragDidMove = false;
let startClientX = 0;
let startClientY = 0;
let itemStart = null;
let panStartX = 0;
let panStartY = 0;

export function clientToSheetCoords(clientX, clientY) {
  const spec = getSheetSpec();
  const rect = el.viewport.getBoundingClientRect();
  let sx = (clientX - rect.left - state.panX) / state.zoom;
  const sy = (clientY - rect.top - state.panY) / state.zoom;
  if (state.mirrorPreview) sx = spec.pxW - sx;
  return { x: sx, y: sy };
}

export function hitTestSelectionHandles(pt, item) {
  const h = getSelectionHandles(item);
  const rotHitR = h.r * 1.9;
  if (Math.hypot(pt.x - h.rotate.x, pt.y - h.rotate.y) <= rotHitR * 1.2) {
    return 'rotate';
  }
  // Cap corner hitboxes on small/zoomed-out items so clicking the middle drags instead of resizing
  const cornerHitR = Math.min(
    h.r * 1.6,
    Math.max(h.r * 0.65, Math.min(item.w, item.h) * 0.28)
  );
  for (const c of h.corners) {
    if (Math.abs(pt.x - c.x) <= cornerHitR && Math.abs(pt.y - c.y) <= cornerHitR) {
      return c.id;
    }
  }
  return null;
}

export function zoomBy(factor) {
  const rect = el.viewport.getBoundingClientRect();
  const cx = rect.width / 2;
  const cy = rect.height / 2;
  const nextZoom = Math.max(0.02, Math.min(3, state.zoom * factor));
  const ratio = nextZoom / state.zoom;
  state.panX = cx - (cx - state.panX) * ratio;
  state.panY = cy - (cy - state.panY) * ratio;
  state.zoom = nextZoom;
  applyTransform();
}

export function initCanvasStage() {
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => renderPreview()).observe(el.viewport);
  }


  el.viewport.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    el.viewport.setPointerCapture(e.pointerId);
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch zoom on touch devices
    if (activePointers.size === 2) {
      pointerMode = 'pinch';
      dragItem = null;
      const pts = Array.from(activePointers.values());
      pinchStartDist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      pinchStartZoom = state.zoom;
      const rect = el.viewport.getBoundingClientRect();
      pinchStartMid = { x: (pts[0].x + pts[1].x) / 2 - rect.left, y: (pts[0].y + pts[1].y) / 2 - rect.top };
      pinchStartPan = { x: state.panX, y: state.panY };
      return;
    }

    startClientX = e.clientX;
    startClientY = e.clientY;
    dragDidMove = false;
    const pt = clientToSheetCoords(e.clientX, e.clientY);
    const items = state.sheets[state.currentSheetIdx] || [];
    const designMap = new Map(state.designs.map(d => [d.id, d]));

    // 1. Check handles on current selection first (single item OR group union corners)
    const curSelItems = getSelectedItems();
    if (curSelItems.length === 1) {
      const curSel = curSelItems[0];
      const handleId = hitTestSelectionHandles(pt, curSel);
      if (handleId) {
        pushUndo();
        dragItem = curSel;
        activeHandle = handleId;
        itemStart = {
          x: curSel.x, y: curSel.y, w: curSel.w, h: curSel.h,
          baseW: curSel.baseW, baseH: curSel.baseH, angle: curSel.angle,
          cx: curSel.x + curSel.w / 2, cy: curSel.y + curSel.h / 2
        };
        pointerMode = handleId === 'rotate' ? 'rotate' : 'resize';
        return;
      }
    } else if (curSelItems.length >= 2) {
      const bounds = getSelectionBounds(curSelItems);
      const handleId = hitTestSelectionHandles(pt, bounds);
      if (handleId && handleId !== 'rotate') {
        pushUndo();
        activeHandle = handleId;
        groupResizeStart = {
          bounds,
          cx: bounds.x + bounds.w / 2,
          cy: bounds.y + bounds.h / 2,
          items: curSelItems.map(it => ({
            item: it,
            baseW: it.baseW,
            baseH: it.baseH,
            cx: it.x + it.w / 2,
            cy: it.y + it.h / 2
          }))
        };
        pointerMode = 'group-resize';
        return;
      }
    }

    // 2. Alpha-aware hit testing (prefers opaque pixel hits, then smallest tucked item!)
    let opaqueHit = null;
    let bboxHit = null;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (pt.x >= it.x && pt.x <= it.x + it.w && pt.y >= it.y && pt.y <= it.y + it.h) {
        const d = designMap.get(it.designId);
        if (isPointOpaqueInItem(pt, it, d)) {
          opaqueHit = it;
          break;
        }
        if (!bboxHit || (it.w * it.h) < (bboxHit.w * bboxHit.h)) {
          bboxHit = it;
        }
      }
    }

    const hit = opaqueHit || bboxHit;
    if (hit) {
      if (e.shiftKey) {
        toggleSelection(hit.uid);
        uiHooks.updateStatsAndHeader();
        renderPreview();
        return;
      }
      if (!state.selectedItemUids.has(hit.uid)) {
        setSelection([hit.uid]);
      }
      const movingItems = getSelectedItems();
      dragItemsStart = movingItems.map(it => ({ item: it, x: it.x, y: it.y }));
      dragBoundsStart = getSelectionBounds(movingItems);
      pointerMode = 'drag-item';
      dragItem = hit;
      itemStart = { x: dragBoundsStart.x, y: dragBoundsStart.y };
      el.viewport.classList.add('dragging-item');
      uiHooks.updateStatsAndHeader();
      renderPreview();
    } else if (e.shiftKey) {
      pointerMode = 'marquee';
      marqueeStart = pt;
      state.marqueeRect = { x: pt.x, y: pt.y, w: 0, h: 0 };
      renderPreview();
    } else {
      pointerMode = 'pan';
      dragItem = null;
      panStartX = state.panX;
      panStartY = state.panY;
      el.viewport.classList.add('panning');
      if (state.selectedItemUids.size > 0) {
        clearSelection();
        uiHooks.updateStatsAndHeader();
        renderPreview();
      }
    }
  });

  el.viewport.addEventListener('pointermove', (e) => {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pointerMode === 'pinch' && activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const nextZoom = Math.max(0.02, Math.min(3, pinchStartZoom * (dist / pinchStartDist)));
      const ratio = nextZoom / pinchStartZoom;
      const rect = el.viewport.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
      const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
      state.zoom = nextZoom;
      state.panX = midX - (pinchStartMid.x - pinchStartPan.x) * ratio;
      state.panY = midY - (pinchStartMid.y - pinchStartPan.y) * ratio;
      applyTransform();
      return;
    }

    if (!pointerMode) return;
    const dx = e.clientX - startClientX;
    const dy = e.clientY - startClientY;

    if (pointerMode === 'drag-item' && dragItemsStart.length > 0 && dragBoundsStart) {
      if (!dragDidMove && Math.hypot(dx, dy) > 3) {
        pushUndo();
        dragDidMove = true;
      }
      if (!dragDidMove) return;

      const spec = getSheetSpec();
      const signX = state.mirrorPreview ? -1 : 1;
      const rawX = dragBoundsStart.x + (dx * signX) / state.zoom;
      const rawY = dragBoundsStart.y + dy / state.zoom;
      const excludeUids = new Set(dragItemsStart.map(s => s.item.uid));
      const snapped = computeSnappedPosition(
        { uid: dragItem?.uid || '', w: dragBoundsStart.w, h: dragBoundsStart.h, excludeUids },
        rawX, rawY, spec, e.altKey
      );
      const dmx = snapped.x - dragBoundsStart.x;
      const dmy = snapped.y - dragBoundsStart.y;
      for (const s of dragItemsStart) {
        s.item.x = Math.max(0, Math.min(spec.pxW - s.item.w, Math.round(s.x + dmx)));
        s.item.y = Math.max(0, Math.min(spec.pxH - s.item.h, Math.round(s.y + dmy)));
      }
      recomputeCollisions();
      uiHooks.updateStatsAndHeader();
      renderPreview();
    } else if (pointerMode === 'group-resize' && groupResizeStart) {
      const spec = getSheetSpec();
      const pt = clientToSheetCoords(e.clientX, e.clientY);
      const gs = groupResizeStart;
      const distStart = Math.max(20, Math.hypot(gs.bounds.w / 2, gs.bounds.h / 2));
      const distNow = Math.max(20, Math.hypot(pt.x - gs.cx, pt.y - gs.cy));
      const rawScale = Math.max(0.1, Math.min(8, distNow / distStart));
      let minAllowed = 0.1;
      let maxAllowed = 8;
      for (const s of gs.items) {
        minAllowed = Math.max(minAllowed, 30 / Math.max(1, Math.min(s.baseW, s.baseH)));
      }
      const scale = Math.max(minAllowed, Math.min(maxAllowed, rawScale));
      const maxW = gs.bounds.w * scale;
      const maxH = gs.bounds.h * scale;
      if (maxW <= spec.pxW && maxH <= spec.pxH) {
        for (const s of gs.items) {
          const newBaseW = Math.max(30, Math.round(s.baseW * scale));
          const newBaseH = Math.max(30, Math.round(s.baseH * scale));
          const aabb = rotatedAABB(newBaseW, newBaseH, s.item.angle);
          const ncx = gs.cx + (s.cx - gs.cx) * scale;
          const ncy = gs.cy + (s.cy - gs.cy) * scale;
          s.item.baseW = newBaseW;
          s.item.baseH = newBaseH;
          s.item.w = aabb.w;
          s.item.h = aabb.h;
          s.item.x = Math.max(0, Math.min(spec.pxW - aabb.w, Math.round(ncx - aabb.w / 2)));
          s.item.y = Math.max(0, Math.min(spec.pxH - aabb.h, Math.round(ncy - aabb.h / 2)));
        }
        recomputeCollisions();
        uiHooks.updateStatsAndHeader();
        renderPreview();
      }
    } else if (pointerMode === 'marquee' && marqueeStart) {
      const pt = clientToSheetCoords(e.clientX, e.clientY);
      state.marqueeRect = {
        x: Math.min(marqueeStart.x, pt.x),
        y: Math.min(marqueeStart.y, pt.y),
        w: Math.abs(pt.x - marqueeStart.x),
        h: Math.abs(pt.y - marqueeStart.y)
      };
      renderPreview();
    } else if (pointerMode === 'resize' && dragItem) {
      const spec = getSheetSpec();
      const pt = clientToSheetCoords(e.clientX, e.clientY);
      const distStart = Math.max(20, Math.hypot(itemStart.w / 2, itemStart.h / 2));
      const distNow = Math.max(20, Math.hypot(pt.x - itemStart.cx, pt.y - itemStart.cy));
      const scale = Math.max(0.08, Math.min(8, distNow / distStart));
      const newBaseW = Math.max(45, Math.round(itemStart.baseW * scale));
      const newBaseH = Math.max(45, Math.round(itemStart.baseH * scale));
      const aabb = rotatedAABB(newBaseW, newBaseH, dragItem.angle);
      if (aabb.w <= spec.pxW && aabb.h <= spec.pxH) {
        dragItem.baseW = newBaseW;
        dragItem.baseH = newBaseH;
        dragItem.w = aabb.w;
        dragItem.h = aabb.h;
        dragItem.x = Math.max(0, Math.min(spec.pxW - aabb.w, Math.round(itemStart.cx - aabb.w / 2)));
        dragItem.y = Math.max(0, Math.min(spec.pxH - aabb.h, Math.round(itemStart.cy - aabb.h / 2)));
        recomputeCollisions();
        uiHooks.updateStatsAndHeader();
        renderPreview();
      }
    } else if (pointerMode === 'rotate' && dragItem) {
      const spec = getSheetSpec();
      const pt = clientToSheetCoords(e.clientX, e.clientY);
      let deg = (Math.atan2(pt.y - itemStart.cy, pt.x - itemStart.cx) * 180) / Math.PI + 90;
      if (!e.shiftKey) deg = Math.round(deg / 15) * 15; // snap every 15° (hold Shift for 1° free angle)
      else deg = Math.round(deg);
      const nextAngle = normalizeAngle(deg);
      const aabb = rotatedAABB(dragItem.baseW, dragItem.baseH, nextAngle);
      dragItem.angle = nextAngle;
      dragItem.w = aabb.w;
      dragItem.h = aabb.h;
      dragItem.x = Math.max(0, Math.min(spec.pxW - aabb.w, Math.round(itemStart.cx - aabb.w / 2)));
      dragItem.y = Math.max(0, Math.min(spec.pxH - aabb.h, Math.round(itemStart.cy - aabb.h / 2)));
      recomputeCollisions();
      uiHooks.updateStatsAndHeader();
      renderPreview();
    } else if (pointerMode === 'pan') {
      state.panX = panStartX + dx;
      state.panY = panStartY + dy;
      applyTransform();
    }
  });

  function endPointer(e) {
    activePointers.delete(e.pointerId);
    if (pointerMode) {
      if (pointerMode === 'marquee' && state.marqueeRect) {
        const mr = state.marqueeRect;
        if (mr.w >= 4 && mr.h >= 4) {
          const curItems = state.sheets[state.currentSheetIdx] || [];
          const hitUids = [];
          for (const it of curItems) {
            if (it.x + it.w >= mr.x && it.x <= mr.x + mr.w && it.y + it.h >= mr.y && it.y <= mr.y + mr.h) {
              hitUids.push(it.uid);
            }
          }
          setSelection(hitUids);
          uiHooks.updateStatsAndHeader();
        }
        state.marqueeRect = null;
        marqueeStart = null;
      }
      pointerMode = null;
      activeHandle = null;
      dragItem = null;
      dragItemsStart = [];
      dragBoundsStart = null;
      groupResizeStart = null;
      state.activeSnapLines = [];
      el.viewport.classList.remove('panning', 'dragging-item');
      renderPreview();
      try { el.viewport.releasePointerCapture(e.pointerId); } catch (_) {}
    }
  }

  el.viewport.addEventListener('pointerup', endPointer);
  el.viewport.addEventListener('pointercancel', endPointer);

  el.viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = el.viewport.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextZoom = Math.max(0.02, Math.min(3, state.zoom * factor));
    const ratio = nextZoom / state.zoom;
    state.panX = mx - (mx - state.panX) * ratio;
    state.panY = my - (my - state.panY) * ratio;
    state.zoom = nextZoom;
    applyTransform();
  }, { passive: false });
}
