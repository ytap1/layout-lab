/* Layout Studio — built-in Quick Art Editor modal (crop, select, paste, erase) */
import {
  DPI,
  state,
  appClipboard,
  pushUndo,
  getSheetSpec,
  showToast,
  normalizeAngle,
  rotatedAABB,
  uiHooks,
} from './state.js';
import {
  analyzeSourceImage,
  cropTransparentCanvas,
  refreshDesignActiveImage,
  cloneCanvas,
  trimCanvasAlpha,
  canvasHasVisiblePixels,
  createDesignFromCanvas,
} from './image-ops.js';
import { recomputeCollisions } from './packer.js';

export function applyEditedCanvasToDesign(design, editedCanvas) {
  const oldNatW = Math.max(1, design.natW || design.origW || editedCanvas.width);
  const oldNatH = Math.max(1, design.natH || design.origH || editedCanvas.height);
  const oldWIn = design.wIn;
  const oldHIn = design.hIn;

  design.editedCanvas = cloneCanvas(editedCanvas);
  design.trimEnabled = false;
  refreshDesignActiveImage(design, false);

  const scaleX = design.natW / oldNatW;
  const scaleY = design.natH / oldNatH;
  design.wIn = Number(Math.max(0.2, oldWIn * scaleX).toFixed(2));
  design.hIn = Number(Math.max(0.2, oldHIn * scaleY).toFixed(2));

  const hasPlaced = state.sheets.some(sh => sh.some(it => it.designId === design.id));
  if (hasPlaced) {
    pushUndo();
    const spec = getSheetSpec();
    for (const sh of state.sheets) {
      for (const it of sh) {
        if (it.designId !== design.id) continue;
        const cx = it.x + it.w / 2;
        const cy = it.y + it.h / 2;
        it.baseW = Math.max(15, Math.round(it.baseW * scaleX));
        it.baseH = Math.max(15, Math.round(it.baseH * scaleY));
        const aabb = rotatedAABB(it.baseW, it.baseH, it.angle);
        it.w = aabb.w;
        it.h = aabb.h;
        it.x = Math.max(0, Math.min(Math.max(0, spec.pxW - it.w), Math.round(cx - it.w / 2)));
        it.y = Math.max(0, Math.min(Math.max(0, spec.pxH - it.h), Math.round(cy - it.h / 2)));
      }
    }
  }
  state.dirtySincePack = true;
  recomputeCollisions();
  uiHooks.updateAllUI();
}

const edEl = {
  modal: document.getElementById('editorModal'),
  designSelect: document.getElementById('edDesignSelect'),
  dimsBadge: document.getElementById('edDimsBadge'),
  btnCancel: document.getElementById('edBtnCancel'),
  btnSaveNew: document.getElementById('edBtnSaveNew'),
  btnSave: document.getElementById('edBtnSave'),
  toolButtons: Array.from(document.querySelectorAll('[data-ed-tool]')),
  btnCopy: document.getElementById('edBtnCopy'),
  btnCut: document.getElementById('edBtnCut'),
  btnPaste: document.getElementById('edBtnPaste'),
  btnRotCCW: document.getElementById('edBtnRotCCW'),
  btnRotCW: document.getElementById('edBtnRotCW'),
  btnFlipH: document.getElementById('edBtnFlipH'),
  btnFlipV: document.getElementById('edBtnFlipV'),
  btnTrim: document.getElementById('edBtnTrim'),
  btnPad: document.getElementById('edBtnPad'),
  btnUndo: document.getElementById('edBtnUndo'),
  btnRedo: document.getElementById('edBtnRedo'),
  btnReset: document.getElementById('edBtnReset'),
  subbar: document.getElementById('edSubbar'),
  optsSelect: document.getElementById('edOptsSelect'),
  btnSelClear: document.getElementById('edBtnSelClear'),
  btnSelKeep: document.getElementById('edBtnSelKeep'),
  btnSelExtract: document.getElementById('edBtnSelExtract'),
  btnSelAll: document.getElementById('edBtnSelAll'),
  btnSelNone: document.getElementById('edBtnSelNone'),
  selBadge: document.getElementById('edSelBadge'),
  optsCrop: document.getElementById('edOptsCrop'),
  cropBadge: document.getElementById('edCropBadge'),
  btnCropApply: document.getElementById('edBtnCropApply'),
  btnCropNew: document.getElementById('edBtnCropNew'),
  btnCropReset: document.getElementById('edBtnCropReset'),
  optsEraser: document.getElementById('edOptsEraser'),
  brushSize: document.getElementById('edBrushSize'),
  brushSizeVal: document.getElementById('edBrushSizeVal'),
  brushSoft: document.getElementById('edBrushSoft'),
  brushSoftVal: document.getElementById('edBrushSoftVal'),
  optsMagic: document.getElementById('edOptsMagic'),
  magicTol: document.getElementById('edMagicTol'),
  magicTolVal: document.getElementById('edMagicTolVal'),
  magicContig: document.getElementById('edMagicContig'),
  optsPan: document.getElementById('edOptsPan'),
  optsFloating: document.getElementById('edOptsFloating'),
  btnFloatCenterH: document.getElementById('edBtnFloatCenterH'),
  btnFloatBelow: document.getElementById('edBtnFloatBelow'),
  btnFloatAbove: document.getElementById('edBtnFloatAbove'),
  btnFloatStamp: document.getElementById('edBtnFloatStamp'),
  btnFloatCancel: document.getElementById('edBtnFloatCancel'),
  viewport: document.getElementById('editorViewport'),
  canvas: document.getElementById('editorCanvas'),
  backdropSelect: document.getElementById('edBackdropSelect'),
  clipBadge: document.getElementById('edClipboardBadge'),
  statusText: document.getElementById('edStatusText'),
  btnZoomOut: document.getElementById('edBtnZoomOut'),
  zoomLabel: document.getElementById('edZoomLabel'),
  btnZoomIn: document.getElementById('edBtnZoomIn'),
  btnZoom100: document.getElementById('edBtnZoom100'),
  btnZoomFit: document.getElementById('edBtnZoomFit')
};

const MAX_ED_HISTORY = 25;
export const ed = {
  isOpen: false,
  designId: null,
  workCanvas: null,
  undoStack: [],
  redoStack: [],
  dirty: false,
  tool: 'select', // 'select' | 'crop' | 'eraser' | 'magic' | 'pan'
  selection: null, // { x, y, w, h }
  cropRect: null,  // { x, y, w, h }
  floating: null,  // { canvas, x, y, w, h, angle, aspect }
  brushSize: 36,
  brushSoft: 15,
  magicTol: 32,
  magicContig: true,
  backdrop: 'mid-checker',
  zoom: 1,
  panX: 0,
  panY: 0,
  hoverPt: null,
  spaceDown: false
};

let edMantsTimer = null;
let edMantsOffset = 0;

function edGetDesign() {
  return state.designs.find(d => d.id === ed.designId) || null;
}

function edUpdateClipboardBadge() {
  if (appClipboard.canvas) {
    edEl.clipBadge.textContent = `📋 Clipboard: ${appClipboard.canvas.width}×${appClipboard.canvas.height} px`;
    edEl.clipBadge.classList.add('has-data');
    edEl.btnPaste.disabled = false;
  } else {
    edEl.clipBadge.textContent = 'Clipboard empty';
    edEl.clipBadge.classList.remove('has-data');
  }
}

function edUpdateUI() {
  if (!ed.workCanvas) return;
  edEl.dimsBadge.textContent = `${ed.workCanvas.width}×${ed.workCanvas.height} px`;
  edEl.btnUndo.disabled = ed.undoStack.length === 0;
  edEl.btnRedo.disabled = ed.redoStack.length === 0;
  edEl.zoomLabel.textContent = `${Math.round(ed.zoom * 100)}%`;
  edEl.backdropSelect.value = ed.backdrop;
  edUpdateClipboardBadge();

  edEl.toolButtons.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.edTool === ed.tool);
  });

  edEl.viewport.classList.toggle('tool-pan', ed.tool === 'pan' || ed.spaceDown);
  edEl.viewport.classList.toggle('tool-magic', ed.tool === 'magic' && !ed.spaceDown && !ed.floating);
  edEl.viewport.classList.toggle('tool-eraser', ed.tool === 'eraser' && !ed.spaceDown && !ed.floating);

  const hasFloat = !!ed.floating;
  edEl.subbar.classList.toggle('floating-active', hasFloat);
  edEl.optsFloating.classList.toggle('hidden', !hasFloat);
  edEl.optsSelect.classList.toggle('hidden', hasFloat || ed.tool !== 'select');
  edEl.optsCrop.classList.toggle('hidden', hasFloat || ed.tool !== 'crop');
  edEl.optsEraser.classList.toggle('hidden', hasFloat || ed.tool !== 'eraser');
  edEl.optsMagic.classList.toggle('hidden', hasFloat || ed.tool !== 'magic');
  edEl.optsPan.classList.toggle('hidden', hasFloat || ed.tool !== 'pan');

  const hasSel = !!(ed.selection && ed.selection.w >= 2 && ed.selection.h >= 2);
  edEl.btnSelClear.disabled = !hasSel;
  edEl.btnSelKeep.disabled = !hasSel;
  edEl.btnSelExtract.disabled = !hasSel;
  edEl.btnSelNone.disabled = !hasSel;
  edEl.selBadge.classList.toggle('hidden', !hasSel);
  if (hasSel) {
    edEl.selBadge.textContent = `${Math.round(ed.selection.w)}×${Math.round(ed.selection.h)} px`;
  }
  if (ed.cropRect) {
    edEl.cropBadge.textContent = `${Math.round(ed.cropRect.w)}×${Math.round(ed.cropRect.h)} px`;
  }
}

function edPopulateDesignSelect() {
  edEl.designSelect.innerHTML = '';
  for (const d of state.designs) {
    const opt = document.createElement('option');
    opt.value = d.id;
    opt.textContent = `${d.name} (${d.natW}×${d.natH})`;
    edEl.designSelect.appendChild(opt);
  }
  edEl.designSelect.value = ed.designId || '';
}

function edPushUndo() {
  if (!ed.workCanvas) return;
  ed.undoStack.push(cloneCanvas(ed.workCanvas));
  if (ed.undoStack.length > MAX_ED_HISTORY) ed.undoStack.shift();
  ed.redoStack = [];
  ed.dirty = true;
  edUpdateUI();
}

export function edUndo() {
  if (ed.undoStack.length === 0) return;
  ed.redoStack.push(cloneCanvas(ed.workCanvas));
  ed.workCanvas = ed.undoStack.pop();
  ed.floating = null;
  ed.selection = null;
  if (ed.tool === 'crop') ed.cropRect = { x: 0, y: 0, w: ed.workCanvas.width, h: ed.workCanvas.height };
  ed.dirty = true;
  edUpdateUI();
  renderEditor();
}

export function edRedo() {
  if (ed.redoStack.length === 0) return;
  ed.undoStack.push(cloneCanvas(ed.workCanvas));
  ed.workCanvas = ed.redoStack.pop();
  ed.floating = null;
  ed.selection = null;
  if (ed.tool === 'crop') ed.cropRect = { x: 0, y: 0, w: ed.workCanvas.width, h: ed.workCanvas.height };
  ed.dirty = true;
  edUpdateUI();
  renderEditor();
}

function edClampRect(r) {
  const cw = ed.workCanvas.width;
  const ch = ed.workCanvas.height;
  const x1 = Math.max(0, Math.min(cw, r.x));
  const y1 = Math.max(0, Math.min(ch, r.y));
  const x2 = Math.max(0, Math.min(cw, r.x + r.w));
  const y2 = Math.max(0, Math.min(ch, r.y + r.h));
  return {
    x: Math.round(Math.min(x1, x2)),
    y: Math.round(Math.min(y1, y2)),
    w: Math.round(Math.abs(x2 - x1)),
    h: Math.round(Math.abs(y2 - y1))
  };
}

function edFitToViewport(includeFloating = false) {
  if (!ed.workCanvas) return;
  const rect = edEl.viewport.getBoundingClientRect();
  const vw = Math.max(100, rect.width);
  const vh = Math.max(100, rect.height);

  let minX = 0, minY = 0, maxX = ed.workCanvas.width, maxY = ed.workCanvas.height;
  if (includeFloating && ed.floating) {
    const f = ed.floating;
    const aabb = rotatedAABB(f.w, f.h, f.angle || 0);
    const fcx = f.x + f.w / 2;
    const fcy = f.y + f.h / 2;
    minX = Math.min(minX, fcx - aabb.w / 2);
    minY = Math.min(minY, fcy - aabb.h / 2);
    maxX = Math.max(maxX, fcx + aabb.w / 2);
    maxY = Math.max(maxY, fcy + aabb.h / 2);
  }

  const boxW = Math.max(1, maxX - minX);
  const boxH = Math.max(1, maxY - minY);
  const pad = 44;
  const z = Math.max(0.05, Math.min(4, Math.min((vw - pad * 2) / boxW, (vh - pad * 2) / boxH)));
  ed.zoom = z;
  ed.panX = (vw - boxW * z) / 2 - minX * z;
  ed.panY = (vh - boxH * z) / 2 - minY * z;
  edUpdateUI();
  renderEditor();
}

function edZoomBy(factor, pivotX = null, pivotY = null) {
  const rect = edEl.viewport.getBoundingClientRect();
  const cx = pivotX !== null ? pivotX : rect.width / 2;
  const cy = pivotY !== null ? pivotY : rect.height / 2;
  const nextZoom = Math.max(0.04, Math.min(12, ed.zoom * factor));
  const ratio = nextZoom / ed.zoom;
  ed.panX = cx - (cx - ed.panX) * ratio;
  ed.panY = cy - (cy - ed.panY) * ratio;
  ed.zoom = nextZoom;
  edUpdateUI();
  renderEditor();
}

export function setEditorTool(tool) {
  if (ed.tool === tool) return;
  ed.tool = tool;
  if (tool === 'crop' && ed.workCanvas) {
    if (ed.selection && ed.selection.w >= 4 && ed.selection.h >= 4) {
      ed.cropRect = { ...ed.selection };
    } else {
      ed.cropRect = { x: 0, y: 0, w: ed.workCanvas.width, h: ed.workCanvas.height };
    }
  }
  edUpdateUI();
  renderEditor();
}

function edStartMants() {
  if (edMantsTimer) return;
  edMantsTimer = setInterval(() => {
    if (!ed.isOpen) return;
    if (ed.selection || ed.floating) {
      edMantsOffset = (edMantsOffset + 1) % 16;
      renderEditor();
    }
  }, 120);
}

function edStopMants() {
  if (edMantsTimer) {
    clearInterval(edMantsTimer);
    edMantsTimer = null;
  }
}

export function openDesignEditor(designId) {
  const design = state.designs.find(d => d.id === designId);
  if (!design) {
    showToast('Select or upload a design first.');
    return;
  }
  ed.designId = design.id;
  ed.workCanvas = cloneCanvas(design.img);
  ed.undoStack = [];
  ed.redoStack = [];
  ed.dirty = false;
  ed.tool = 'select';
  ed.selection = null;
  ed.cropRect = { x: 0, y: 0, w: ed.workCanvas.width, h: ed.workCanvas.height };
  ed.floating = null;
  ed.backdrop = state.backdrop;
  ed.hoverPt = null;
  ed.spaceDown = false;
  ed.isOpen = true;

  edEl.modal.classList.remove('hidden');
  edPopulateDesignSelect();
  edUpdateUI();
  edStartMants();
  edFitToViewport();
  requestAnimationFrame(() => edFitToViewport());
}

export function closeDesignEditor(force = false) {
  if (!force && ed.dirty) {
    if (!confirm('Discard unsaved edits to this design?')) return;
  }
  ed.isOpen = false;
  ed.floating = null;
  ed.selection = null;
  ed.spaceDown = false;
  edStopMants();
  edEl.modal.classList.add('hidden');
}

export function switchEditorDesign(nextDesignId) {
  if (nextDesignId === ed.designId) return;
  if (ed.floating) {
    if (confirm('Apply the current pasted layer before switching?')) {
      commitFloatingLayer();
    } else {
      ed.floating = null;
    }
  }
  if (ed.dirty) {
    if (!confirm('Discard unsaved edits to this design and switch?')) {
      edEl.designSelect.value = ed.designId;
      return;
    }
  }
  openDesignEditor(nextDesignId);
}

// ── Editor Actions: Select / Crop / Copy / Cut / Paste / Floating / Transform ──
export function editorClearSelectionPixels() {
  if (!ed.selection || ed.selection.w < 1 || ed.selection.h < 1) return;
  edPushUndo();
  const ctx = ed.workCanvas.getContext('2d');
  ctx.clearRect(ed.selection.x, ed.selection.y, ed.selection.w, ed.selection.h);
  ed.selection = null;
  edUpdateUI();
  renderEditor();
  showToast('Cleared selected area to transparent.');
}

export function editorKeepSelectionOnly() {
  if (!ed.selection || ed.selection.w < 2 || ed.selection.h < 2) return;
  const r = edClampRect(ed.selection);
  if (r.w < 2 || r.h < 2) return;
  edPushUndo();
  ed.workCanvas = cropTransparentCanvas(ed.workCanvas, r);
  ed.selection = null;
  ed.cropRect = { x: 0, y: 0, w: ed.workCanvas.width, h: ed.workCanvas.height };
  edFitToViewport();
  showToast(`Cropped to ${ed.workCanvas.width}×${ed.workCanvas.height} px.`);
}

export function editorExtractSelectionAsNew() {
  if (!ed.selection || ed.selection.w < 2 || ed.selection.h < 2) return;
  const r = edClampRect(ed.selection);
  const raw = cropTransparentCanvas(ed.workCanvas, r);
  if (!canvasHasVisiblePixels(raw)) {
    showToast('Selected area is completely transparent.');
    return;
  }
  const trimmed = trimCanvasAlpha(raw);
  const d = edGetDesign();
  const effDpi = d ? d.natW / Math.max(0.1, d.wIn) : DPI;
  const baseName = d ? d.name.replace(/\.[^.]+$/, '') : 'extract';
  const created = createDesignFromCanvas(trimmed, `${baseName}-part.png`, effDpi, true);
  uiHooks.renderDesignsList();
  uiHooks.updateStatsAndHeader();
  edPopulateDesignSelect();
  showToast(`Extracted "${created.name}" (${created.natW}×${created.natH} px) to sidebar!`);
}

export function applyEditorCrop() {
  if (!ed.cropRect) return;
  const r = edClampRect(ed.cropRect);
  if (r.w < 2 || r.h < 2) {
    showToast('Crop box is too small.');
    return;
  }
  if (r.x === 0 && r.y === 0 && r.w === ed.workCanvas.width && r.h === ed.workCanvas.height) {
    showToast('Adjust the crop box edges first.');
    return;
  }
  edPushUndo();
  ed.workCanvas = cropTransparentCanvas(ed.workCanvas, r);
  ed.cropRect = { x: 0, y: 0, w: ed.workCanvas.width, h: ed.workCanvas.height };
  ed.selection = null;
  ed.tool = 'select';
  edFitToViewport();
  showToast(`Cropped to ${ed.workCanvas.width}×${ed.workCanvas.height} px.`);
}

export function saveCropAsNewDesign() {
  if (!ed.cropRect) return;
  const r = edClampRect(ed.cropRect);
  if (r.w < 2 || r.h < 2) return;
  const raw = cropTransparentCanvas(ed.workCanvas, r);
  if (!canvasHasVisiblePixels(raw)) {
    showToast('Cropped area is completely transparent.');
    return;
  }
  const trimmed = trimCanvasAlpha(raw);
  const d = edGetDesign();
  const effDpi = d ? d.natW / Math.max(0.1, d.wIn) : DPI;
  const baseName = d ? d.name.replace(/\.[^.]+$/, '') : 'crop';
  const created = createDesignFromCanvas(trimmed, `${baseName}-crop.png`, effDpi, true);
  uiHooks.renderDesignsList();
  uiHooks.updateStatsAndHeader();
  edPopulateDesignSelect();
  showToast(`Saved crop as "${created.name}"!`);
}

export function editorCopy(isCut = false) {
  if (!ed.workCanvas) return;
  const d = edGetDesign();
  let clipCanvas = null;
  if (ed.floating) {
    clipCanvas = cloneCanvas(ed.floating.canvas);
  } else if (ed.selection && ed.selection.w >= 2 && ed.selection.h >= 2) {
    const r = edClampRect(ed.selection);
    const raw = cropTransparentCanvas(ed.workCanvas, r);
    if (!canvasHasVisiblePixels(raw)) {
      showToast('Selection is completely transparent — nothing to copy.');
      return;
    }
    clipCanvas = trimCanvasAlpha(raw);
  } else {
    clipCanvas = trimCanvasAlpha(ed.workCanvas);
  }

  appClipboard.canvas = clipCanvas;
  appClipboard.sourceName = d ? d.name : 'artwork';
  appClipboard.effDpi = d ? d.natW / Math.max(0.1, d.wIn) : DPI;

  // Best-effort OS clipboard write (never block/throw on failure)
  if (navigator.clipboard && typeof ClipboardItem !== 'undefined' && clipCanvas.toBlob) {
    try {
      clipCanvas.toBlob((blob) => {
        if (!blob) return;
        navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).catch(() => {});
      }, 'image/png');
    } catch (_) {}
  }

  if (isCut) {
    if (ed.floating) {
      ed.floating = null;
      showToast(`Cut floating layer (${clipCanvas.width}×${clipCanvas.height} px).`);
    } else if (ed.selection && ed.selection.w >= 2 && ed.selection.h >= 2) {
      edPushUndo();
      const ctx = ed.workCanvas.getContext('2d');
      ctx.clearRect(ed.selection.x, ed.selection.y, ed.selection.w, ed.selection.h);
      ed.selection = null;
      showToast(`Cut ${clipCanvas.width}×${clipCanvas.height} px to clipboard.`);
    } else {
      edPushUndo();
      const ctx = ed.workCanvas.getContext('2d');
      ctx.clearRect(0, 0, ed.workCanvas.width, ed.workCanvas.height);
      showToast('Cut whole canvas to clipboard.');
    }
  } else {
    showToast(`Copied ${clipCanvas.width}×${clipCanvas.height} px — switch design & Paste!`);
  }

  edUpdateUI();
  renderEditor();
}

export function editorPaste(externalImg = null) {
  if (!ed.workCanvas) return;
  if (ed.floating) commitFloatingLayer();

  let srcCanvas = null;
  if (externalImg) {
    srcCanvas = trimCanvasAlpha(cloneCanvas(externalImg));
  } else if (appClipboard.canvas) {
    srcCanvas = cloneCanvas(appClipboard.canvas);
  } else {
    showToast('Clipboard is empty. Select & Copy something first.');
    return;
  }

  const cw = ed.workCanvas.width;
  const ch = ed.workCanvas.height;
  let w = srcCanvas.width;
  let h = srcCanvas.height;
  if (w > cw * 1.1) {
    const s = (cw * 0.9) / w;
    w = Math.max(10, Math.round(w * s));
    h = Math.max(10, Math.round(h * s));
  }
  ed.selection = null;
  ed.floating = {
    canvas: srcCanvas,
    x: Math.round((cw - w) / 2),
    y: Math.round((ch - h) / 2),
    w,
    h,
    angle: 0,
    aspect: srcCanvas.width / Math.max(1, srcCanvas.height)
  };
  edUpdateUI();
  renderEditor();
  showToast('Pasted! Drag to position, or use ↓ Place Below / ↔ Center H.');
}

export function floatAlignCenterH() {
  if (!ed.floating || !ed.workCanvas) return;
  ed.floating.x = Math.round((ed.workCanvas.width - ed.floating.w) / 2);
  renderEditor();
}

export function floatPlaceBelow() {
  if (!ed.floating || !ed.workCanvas) return;
  const analysis = analyzeSourceImage(ed.workCanvas);
  const hasArt = canvasHasVisiblePixels(ed.workCanvas);
  const box = hasArt ? analysis.trimRect : { x: 0, y: 0, w: ed.workCanvas.width, h: ed.workCanvas.height };
  const artCenterX = box.x + box.w / 2;
  const gap = Math.max(16, Math.round(ed.workCanvas.height * 0.04));
  ed.floating.x = Math.round(artCenterX - ed.floating.w / 2);
  ed.floating.y = Math.round(box.y + box.h + gap);
  edFitToViewport(true);
  showToast('Placed below artwork — click ✓ Apply Paste to merge.');
}

export function floatPlaceAbove() {
  if (!ed.floating || !ed.workCanvas) return;
  const analysis = analyzeSourceImage(ed.workCanvas);
  const hasArt = canvasHasVisiblePixels(ed.workCanvas);
  const box = hasArt ? analysis.trimRect : { x: 0, y: 0, w: ed.workCanvas.width, h: ed.workCanvas.height };
  const artCenterX = box.x + box.w / 2;
  const gap = Math.max(16, Math.round(ed.workCanvas.height * 0.04));
  ed.floating.x = Math.round(artCenterX - ed.floating.w / 2);
  ed.floating.y = Math.round(box.y - ed.floating.h - gap);
  edFitToViewport(true);
  showToast('Placed above artwork — click ✓ Apply Paste to merge.');
}

export function commitFloatingLayer() {
  if (!ed.floating || !ed.workCanvas) return;
  const f = ed.floating;
  const aabb = rotatedAABB(f.w, f.h, f.angle || 0);
  const fcx = f.x + f.w / 2;
  const fcy = f.y + f.h / 2;
  const fLeft = Math.floor(fcx - aabb.w / 2);
  const fTop = Math.floor(fcy - aabb.h / 2);
  const fRight = Math.ceil(fcx + aabb.w / 2);
  const fBottom = Math.ceil(fcy + aabb.h / 2);

  const minX = Math.min(0, fLeft);
  const minY = Math.min(0, fTop);
  const maxX = Math.max(ed.workCanvas.width, fRight);
  const maxY = Math.max(ed.workCanvas.height, fBottom);
  const newW = Math.max(1, maxX - minX);
  const newH = Math.max(1, maxY - minY);
  const offX = -minX;
  const offY = -minY;

  edPushUndo();
  const out = document.createElement('canvas');
  out.width = newW;
  out.height = newH;
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(ed.workCanvas, offX, offY);
  ctx.save();
  ctx.translate(fcx + offX, fcy + offY);
  if (f.angle) ctx.rotate((f.angle * Math.PI) / 180);
  ctx.drawImage(f.canvas, -f.w / 2, -f.h / 2, f.w, f.h);
  ctx.restore();

  ed.workCanvas = out;
  ed.floating = null;
  ed.panX -= offX * ed.zoom;
  ed.panY -= offY * ed.zoom;
  ed.cropRect = { x: 0, y: 0, w: newW, h: newH };
  edUpdateUI();
  renderEditor();
  showToast(`Applied paste! Canvas is now ${newW}×${newH} px.`);
}

export function edTransformRotate(dir) {
  if (ed.floating) commitFloatingLayer();
  edPushUndo();
  const sw = ed.workCanvas.width;
  const sh = ed.workCanvas.height;
  const out = document.createElement('canvas');
  out.width = sh;
  out.height = sw;
  const ctx = out.getContext('2d');
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((dir * Math.PI) / 2);
  ctx.drawImage(ed.workCanvas, -sw / 2, -sh / 2);
  ed.workCanvas = out;
  ed.selection = null;
  ed.cropRect = { x: 0, y: 0, w: out.width, h: out.height };
  edFitToViewport();
}

export function edTransformFlip(axis) {
  if (ed.floating) commitFloatingLayer();
  edPushUndo();
  const sw = ed.workCanvas.width;
  const sh = ed.workCanvas.height;
  const out = document.createElement('canvas');
  out.width = sw;
  out.height = sh;
  const ctx = out.getContext('2d');
  if (axis === 'h') {
    ctx.translate(sw, 0);
    ctx.scale(-1, 1);
  } else {
    ctx.translate(0, sh);
    ctx.scale(1, -1);
  }
  ctx.drawImage(ed.workCanvas, 0, 0);
  ed.workCanvas = out;
  ed.selection = null;
  edUpdateUI();
  renderEditor();
}

export function edAutoTrim() {
  if (ed.floating) commitFloatingLayer();
  const analysis = analyzeSourceImage(ed.workCanvas);
  if (!analysis.trimmedPct) {
    showToast('No empty transparent margins to trim.');
    return;
  }
  edPushUndo();
  ed.workCanvas = cropTransparentCanvas(ed.workCanvas, analysis.trimRect);
  ed.selection = null;
  ed.cropRect = { x: 0, y: 0, w: ed.workCanvas.width, h: ed.workCanvas.height };
  edFitToViewport();
  showToast(`Trimmed to ${ed.workCanvas.width}×${ed.workCanvas.height} px.`);
}

export function edAddPadding() {
  if (ed.floating) commitFloatingLayer();
  const sw = ed.workCanvas.width;
  const sh = ed.workCanvas.height;
  const padX = Math.max(20, Math.round(sw * 0.15));
  const padY = Math.max(20, Math.round(sh * 0.15));
  edPushUndo();
  const out = document.createElement('canvas');
  out.width = sw + padX * 2;
  out.height = sh + padY * 2;
  const ctx = out.getContext('2d');
  ctx.drawImage(ed.workCanvas, padX, padY);
  ed.workCanvas = out;
  ed.selection = null;
  ed.cropRect = { x: 0, y: 0, w: out.width, h: out.height };
  edFitToViewport();
  showToast(`Added transparent padding (${out.width}×${out.height} px).`);
}

export function edResetToOriginal() {
  const d = edGetDesign();
  if (!d) return;
  edPushUndo();
  ed.workCanvas = cloneCanvas(d.origImg);
  ed.floating = null;
  ed.selection = null;
  ed.cropRect = { x: 0, y: 0, w: ed.workCanvas.width, h: ed.workCanvas.height };
  edFitToViewport();
  showToast('Reset canvas to original uploaded image.');
}

export function edSaveChanges() {
  if (ed.floating) commitFloatingLayer();
  const d = edGetDesign();
  if (!d || !ed.workCanvas) return;
  applyEditedCanvasToDesign(d, ed.workCanvas);
  ed.dirty = false;
  closeDesignEditor(true);
  showToast(`Saved edits to "${d.name}" (${d.natW}×${d.natH} px).`);
}

export function edSaveAsNew() {
  if (ed.floating) commitFloatingLayer();
  const d = edGetDesign();
  if (!ed.workCanvas) return;
  if (!canvasHasVisiblePixels(ed.workCanvas)) {
    showToast('Canvas is completely transparent — nothing to save.');
    return;
  }
  const effDpi = d ? d.natW / Math.max(0.1, d.wIn) : DPI;
  const baseName = d ? d.name.replace(/\.[^.]+$/, '') : 'edited';
  const created = createDesignFromCanvas(cloneCanvas(ed.workCanvas), `${baseName}-edited.png`, effDpi, true);
  uiHooks.updateAllUI();
  ed.dirty = false;
  closeDesignEditor(true);
  showToast(`Saved new design "${created.name}" (${created.natW}×${created.natH} px)!`);
}

// ── Eraser & Magic Eraser ──
function edEraseDab(ctx, x, y, radius, softness) {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  if (softness <= 0.01) {
    ctx.fillStyle = 'rgba(0,0,0,1)';
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const innerR = Math.max(0, radius * (1 - softness));
    const grad = ctx.createRadialGradient(x, y, innerR, x, y, radius);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function edEraseSegment(x0, y0, x1, y1) {
  const ctx = ed.workCanvas.getContext('2d');
  const r = ed.brushSize / 2;
  const soft = ed.brushSoft / 100;
  if (soft <= 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = ed.brushSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
    return;
  }
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const step = Math.max(1.5, r * 0.25);
  const steps = Math.max(1, Math.ceil(dist / step));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    edEraseDab(ctx, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, soft);
  }
}

export function edMagicEraseAt(px, py) {
  const w = ed.workCanvas.width;
  const h = ed.workCanvas.height;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  if (ix < 0 || ix >= w || iy < 0 || iy >= h) return;

  const ctx = ed.workCanvas.getContext('2d', { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const startIdx = (iy * w + ix) * 4;
  if (d[startIdx + 3] <= 4) {
    showToast('Clicked area is already transparent.');
    return;
  }

  edPushUndo();
  const tr = d[startIdx];
  const tg = d[startIdx + 1];
  const tb = d[startIdx + 2];
  const tol = ed.magicTol;
  const tolSq = tol * tol * 3;
  const softSq = (tol + 14) * (tol + 14) * 3;

  const distSq = (pIdx) => {
    const i = pIdx * 4;
    const dr = d[i] - tr;
    const dg = d[i + 1] - tg;
    const db = d[i + 2] - tb;
    return dr * dr + dg * dg + db * db;
  };

  if (ed.magicContig) {
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0, tail = 0;
    const first = iy * w + ix;
    visited[first] = 1;
    queue[tail++] = first;
    while (head < tail) {
      const cur = queue[head++];
      d[cur * 4 + 3] = 0;
      const cx = cur % w;
      const cy = (cur - cx) / w;
      const nbs = [
        cx > 0 ? cur - 1 : -1,
        cx + 1 < w ? cur + 1 : -1,
        cy > 0 ? cur - w : -1,
        cy + 1 < h ? cur + w : -1
      ];
      for (const n of nbs) {
        if (n < 0 || visited[n] || d[n * 4 + 3] === 0) continue;
        const ds = distSq(n);
        if (ds <= tolSq) {
          visited[n] = 1;
          queue[tail++] = n;
        } else if (ds <= softSq) {
          const frac = (ds - tolSq) / Math.max(1, softSq - tolSq);
          d[n * 4 + 3] = Math.min(d[n * 4 + 3], Math.round(255 * frac));
        }
      }
    }
  } else {
    const total = w * h;
    for (let i = 0; i < total; i++) {
      if (d[i * 4 + 3] === 0) continue;
      const ds = distSq(i);
      if (ds <= tolSq) {
        d[i * 4 + 3] = 0;
      } else if (ds <= softSq) {
        const frac = (ds - tolSq) / Math.max(1, softSq - tolSq);
        d[i * 4 + 3] = Math.min(d[i * 4 + 3], Math.round(255 * frac));
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  renderEditor();
  showToast('Erased color to transparent.');
}

// ── Coordinate & Handle Helpers ──
function edClientToImg(clientX, clientY) {
  const rect = edEl.viewport.getBoundingClientRect();
  return {
    x: (clientX - rect.left - ed.panX) / ed.zoom,
    y: (clientY - rect.top - ed.panY) / ed.zoom
  };
}

function edRectHandles(r) {
  const mx = r.x + r.w / 2;
  const my = r.y + r.h / 2;
  return [
    { id: 'nw', x: r.x, y: r.y },
    { id: 'n',  x: mx, y: r.y },
    { id: 'ne', x: r.x + r.w, y: r.y },
    { id: 'e',  x: r.x + r.w, y: my },
    { id: 'se', x: r.x + r.w, y: r.y + r.h },
    { id: 's',  x: mx, y: r.y + r.h },
    { id: 'sw', x: r.x, y: r.y + r.h },
    { id: 'w',  x: r.x, y: my }
  ];
}

function edHitRectHandle(pt, r) {
  if (!r) return null;
  const hr = 10 / Math.max(0.05, ed.zoom);
  for (const h of edRectHandles(r)) {
    if (Math.abs(pt.x - h.x) <= hr && Math.abs(pt.y - h.y) <= hr) return h.id;
  }
  return null;
}

function edPointInRect(pt, r) {
  return r && pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h;
}

function edFloatLocalPoint(pt, f) {
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  const rad = -(f.angle || 0) * Math.PI / 180;
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  return {
    x: dx * Math.cos(rad) - dy * Math.sin(rad),
    y: dx * Math.sin(rad) + dy * Math.cos(rad)
  };
}

function edHitFloatingHandle(pt, f) {
  const lp = edFloatLocalPoint(pt, f);
  const hw = f.w / 2;
  const hh = f.h / 2;
  const inv = 1 / Math.max(0.05, ed.zoom);
  const hr = 11 * inv;
  const rotY = -hh - 26 * inv;
  if (Math.hypot(lp.x, lp.y - rotY) <= hr * 1.25) return 'rotate';
  const corners = [
    { id: 'nw', x: -hw, y: -hh },
    { id: 'ne', x: hw,  y: -hh },
    { id: 'se', x: hw,  y: hh },
    { id: 'sw', x: -hw, y: hh }
  ];
  for (const c of corners) {
    if (Math.abs(lp.x - c.x) <= hr && Math.abs(lp.y - c.y) <= hr) return c.id;
  }
  if (Math.abs(lp.x) <= hw && Math.abs(lp.y) <= hh) return 'move';
  return null;
}

function edApplyRectResize(orig, handle, dx, dy) {
  let x1 = orig.x, y1 = orig.y, x2 = orig.x + orig.w, y2 = orig.y + orig.h;
  if (handle.includes('w')) x1 += dx;
  if (handle.includes('e')) x2 += dx;
  if (handle.includes('n')) y1 += dy;
  if (handle.includes('s')) y2 += dy;
  return edClampRect({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
}

// ── Editor Renderer (High-DPI) ──
function renderEditor() {
  if (!ed.isOpen || !ed.workCanvas) return;
  const rect = edEl.viewport.getBoundingClientRect();
  const vw = Math.max(1, Math.floor(rect.width));
  const vh = Math.max(1, Math.floor(rect.height));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.floor(vw * dpr);
  const ch = Math.floor(vh * dpr);
  if (edEl.canvas.width !== cw || edEl.canvas.height !== ch) {
    edEl.canvas.width = cw;
    edEl.canvas.height = ch;
  }

  const ctx = edEl.canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, vw, vh);

  const imgW = ed.workCanvas.width;
  const imgH = ed.workCanvas.height;
  const inv = 1 / Math.max(0.04, ed.zoom);

  ctx.save();
  ctx.translate(ed.panX, ed.panY);
  ctx.scale(ed.zoom, ed.zoom);

  // Shadow behind canvas sheet
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 18 * inv;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, imgW, imgH);
  ctx.restore();

  // Backdrop pattern clipped to workCanvas bounds
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, imgW, imgH);
  ctx.clip();
  const bg = ed.backdrop;
  if (bg === 'dark-solid') {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, imgW, imgH);
  } else if (bg === 'light-solid') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, imgW, imgH);
  } else {
    let c1 = '#64748b', c2 = '#7c8ba1';
    if (bg === 'dark-checker') { c1 = '#1c212e'; c2 = '#252c3d'; }
    else if (bg === 'light-checker') { c1 = '#e2e8f0'; c2 = '#f8fafc'; }
    const tile = Math.max(8, 12 * inv);
    ctx.fillStyle = c1;
    ctx.fillRect(0, 0, imgW, imgH);
    ctx.fillStyle = c2;
    const cols = Math.ceil(imgW / tile);
    const rows = Math.ceil(imgH / tile);
    // Keep checker affordable when deeply zoomed out
    const maxCells = 160;
    const stepTile = Math.max(tile, Math.max(imgW, imgH) / maxCells);
    for (let y = 0; y < imgH; y += stepTile) {
      const ri = Math.round(y / stepTile);
      for (let x = (ri % 2) * stepTile; x < imgW; x += stepTile * 2) {
        ctx.fillRect(x, y, stepTile, stepTile);
      }
    }
    void cols; void rows;
  }
  ctx.restore();

  // Main artwork
  ctx.imageSmoothingEnabled = ed.zoom < 2.5;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(ed.workCanvas, 0, 0);

  // Canvas border
  ctx.strokeStyle = 'rgba(148,163,184,0.6)';
  ctx.lineWidth = 1.5 * inv;
  ctx.strokeRect(0, 0, imgW, imgH);

  // Draw Crop scrim + rule of thirds + handles
  if (ed.tool === 'crop' && ed.cropRect && !ed.floating) {
    const r = ed.cropRect;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.58)';
    ctx.beginPath();
    ctx.rect(0, 0, imgW, imgH);
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.fill('evenodd');

    // Rule of thirds
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1 * inv;
    for (let i = 1; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(r.x + (r.w * i) / 3, r.y);
      ctx.lineTo(r.x + (r.w * i) / 3, r.y + r.h);
      ctx.moveTo(r.x, r.y + (r.h * i) / 3);
      ctx.lineTo(r.x + r.w, r.y + (r.h * i) / 3);
      ctx.stroke();
    }

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2 * inv;
    ctx.strokeRect(r.x, r.y, r.w, r.h);

    const hs = 8 * inv;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2 * inv;
    for (const h of edRectHandles(r)) {
      ctx.fillRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
      ctx.strokeRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
    }
    ctx.restore();
  }

  // Draw marching-ants selection box
  if (ed.selection && ed.selection.w >= 1 && ed.selection.h >= 1 && !ed.floating && ed.tool !== 'crop') {
    const r = ed.selection;
    ctx.save();
    ctx.fillStyle = 'rgba(59,130,246,0.08)';
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.lineWidth = 1.6 * inv;
    ctx.strokeStyle = '#0f172a';
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.setLineDash([6 * inv, 6 * inv]);
    ctx.lineDashOffset = -edMantsOffset * inv;
    ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.setLineDash([]);

    if (ed.tool === 'select') {
      const hs = 7 * inv;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 1.8 * inv;
      for (const h of edRectHandles(r)) {
        ctx.fillRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
        ctx.strokeRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
      }
    }
    ctx.restore();
  }

  // Draw floating pasted layer + auto-expand preview outline
  if (ed.floating) {
    const f = ed.floating;
    const aabb = rotatedAABB(f.w, f.h, f.angle || 0);
    const fcx = f.x + f.w / 2;
    const fcy = f.y + f.h / 2;
    const minX = Math.min(0, fcx - aabb.w / 2);
    const minY = Math.min(0, fcy - aabb.h / 2);
    const maxX = Math.max(imgW, fcx + aabb.w / 2);
    const maxY = Math.max(imgH, fcy + aabb.h / 2);

    if (minX < 0 || minY < 0 || maxX > imgW || maxY > imgH) {
      ctx.save();
      ctx.strokeStyle = '#14b8a6';
      ctx.lineWidth = 1.6 * inv;
      ctx.setLineDash([7 * inv, 5 * inv]);
      ctx.strokeRect(minX, minY, maxX - minX, maxY - minY);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(fcx, fcy);
    if (f.angle) ctx.rotate((f.angle * Math.PI) / 180);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(f.canvas, -f.w / 2, -f.h / 2, f.w, f.h);

    // Bounding box & handles
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2 * inv;
    ctx.setLineDash([6 * inv, 4 * inv]);
    ctx.lineDashOffset = -edMantsOffset * inv;
    ctx.strokeRect(-f.w / 2, -f.h / 2, f.w, f.h);
    ctx.setLineDash([]);

    const stemY = -f.h / 2;
    const rotY = stemY - 26 * inv;
    ctx.beginPath();
    ctx.moveTo(0, stemY);
    ctx.lineTo(0, rotY);
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 1.6 * inv;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, rotY, 7 * inv, 0, Math.PI * 2);
    ctx.fillStyle = '#3b82f6';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6 * inv;
    ctx.stroke();

    const hs = 9 * inv;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#2563eb';
    for (const c of [
      { x: -f.w / 2, y: -f.h / 2 },
      { x: f.w / 2,  y: -f.h / 2 },
      { x: f.w / 2,  y: f.h / 2 },
      { x: -f.w / 2, y: f.h / 2 }
    ]) {
      ctx.fillRect(c.x - hs / 2, c.y - hs / 2, hs, hs);
      ctx.strokeRect(c.x - hs / 2, c.y - hs / 2, hs, hs);
    }
    ctx.restore();
  }

  // Eraser brush preview ring
  if (ed.tool === 'eraser' && ed.hoverPt && !ed.floating && !ed.spaceDown) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.5 * inv;
    ctx.beginPath();
    ctx.arc(ed.hoverPt.x, ed.hoverPt.y, ed.brushSize / 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(15,23,42,0.75)';
    ctx.lineWidth = 1 * inv;
    ctx.beginPath();
    ctx.arc(ed.hoverPt.x, ed.hoverPt.y, Math.max(0.5, ed.brushSize / 2 - 1 * inv), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

// ── Editor Pointer / Touch / Wheel Events ──
const edPointers = new Map();
let edPinchDist = 0, edPinchZoom = 1, edPinchMid = { x: 0, y: 0 }, edPinchPan = { x: 0, y: 0 };
let edMode = null; // 'pan' | 'erase' | 'sel-new' | 'sel-move' | 'sel-resize' | 'crop-move' | 'crop-resize' | 'crop-new' | 'float-move' | 'float-resize' | 'float-rotate'
let edHandle = null;
let edStartImg = null;
let edStartClient = null;
let edStartRect = null;
let edStartFloat = null;
let edStartPan = null;
let edLastErase = null;

export function handleEditorKeydown(e) {
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  const k = e.key.toLowerCase();
  const mod = e.metaKey || e.ctrlKey;

  if (e.code === 'Space') {
    e.preventDefault();
    ed.spaceDown = true;
    edUpdateUI();
    return;
  }

  if (mod && k === 'z') {
    e.preventDefault();
    if (e.shiftKey) edRedo(); else edUndo();
    return;
  }
  if (mod && k === 'y') {
    e.preventDefault();
    edRedo();
    return;
  }
  if (mod && k === 'c') {
    e.preventDefault();
    editorCopy(false);
    return;
  }
  if (mod && k === 'x') {
    e.preventDefault();
    editorCopy(true);
    return;
  }
  if (mod && k === 'a') {
    e.preventDefault();
    if (ed.workCanvas) {
      ed.selection = { x: 0, y: 0, w: ed.workCanvas.width, h: ed.workCanvas.height };
      edUpdateUI();
      renderEditor();
    }
    return;
  }
  if (mod && k === 'v') {
    // Allow browser paste event to fire for OS images; fallback handles internal clipboard
    return;
  }

  if (e.key === 'Escape') {
    e.preventDefault();
    if (ed.floating) {
      ed.floating = null;
      edUpdateUI();
      renderEditor();
    } else if (ed.selection) {
      ed.selection = null;
      edUpdateUI();
      renderEditor();
    } else {
      closeDesignEditor(false);
    }
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    if (ed.floating) commitFloatingLayer();
    else if (ed.tool === 'crop') applyEditorCrop();
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (ed.floating) {
      e.preventDefault();
      ed.floating = null;
      edUpdateUI();
      renderEditor();
    } else if (ed.selection) {
      e.preventDefault();
      editorClearSelectionPixels();
    }
    return;
  }
  if (e.key === '[') {
    ed.brushSize = Math.max(4, ed.brushSize - 6);
    edEl.brushSize.value = String(ed.brushSize);
    edEl.brushSizeVal.textContent = `${ed.brushSize}px`;
    renderEditor();
    return;
  }
  if (e.key === ']') {
    ed.brushSize = Math.min(200, ed.brushSize + 6);
    edEl.brushSize.value = String(ed.brushSize);
    edEl.brushSizeVal.textContent = `${ed.brushSize}px`;
    renderEditor();
    return;
  }
  if (k === '0') { e.preventDefault(); edFitToViewport(!!ed.floating); return; }
  if (!mod) {
    if (k === 's') setEditorTool('select');
    else if (k === 'c') setEditorTool('crop');
    else if (k === 'e') setEditorTool('eraser');
    else if (k === 'w') setEditorTool('magic');
    else if (k === 'h') setEditorTool('pan');
  }
}

export function initArtEditor() {
  edEl.viewport.addEventListener('pointerdown', (e) => {
    if (!ed.isOpen || !ed.workCanvas) return;
    edPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { edEl.viewport.setPointerCapture(e.pointerId); } catch (_) {}

    if (edPointers.size === 2) {
      const pts = Array.from(edPointers.values());
      const rect = edEl.viewport.getBoundingClientRect();
      edPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      edPinchZoom = ed.zoom;
      edPinchMid = { x: (pts[0].x + pts[1].x) / 2 - rect.left, y: (pts[0].y + pts[1].y) / 2 - rect.top };
      edPinchPan = { x: ed.panX, y: ed.panY };
      edMode = null;
      return;
    }

    const pt = edClientToImg(e.clientX, e.clientY);
    edStartImg = pt;
    edStartClient = { x: e.clientX, y: e.clientY };
    edStartPan = { x: ed.panX, y: ed.panY };

    if (ed.tool === 'pan' || ed.spaceDown || e.button === 1) {
      edMode = 'pan';
      edEl.viewport.classList.add('is-panning');
      return;
    }

    if (ed.floating) {
      const fh = edHitFloatingHandle(pt, ed.floating);
      if (fh) {
        edStartFloat = { ...ed.floating, cx: ed.floating.x + ed.floating.w / 2, cy: ed.floating.y + ed.floating.h / 2 };
        if (fh === 'rotate') edMode = 'float-rotate';
        else if (fh === 'move') edMode = 'float-move';
        else { edMode = 'float-resize'; edHandle = fh; }
        return;
      }
      edMode = 'pan';
      edEl.viewport.classList.add('is-panning');
      return;
    }

    if (ed.tool === 'eraser') {
      edPushUndo();
      edMode = 'erase';
      edLastErase = pt;
      edEraseDab(ed.workCanvas.getContext('2d'), pt.x, pt.y, ed.brushSize / 2, ed.brushSoft / 100);
      renderEditor();
      return;
    }

    if (ed.tool === 'magic') {
      edMagicEraseAt(pt.x, pt.y);
      return;
    }

    if (ed.tool === 'crop') {
      const ch = edHitRectHandle(pt, ed.cropRect);
      if (ch) {
        edMode = 'crop-resize';
        edHandle = ch;
        edStartRect = { ...ed.cropRect };
      } else if (edPointInRect(pt, ed.cropRect)) {
        edMode = 'crop-move';
        edStartRect = { ...ed.cropRect };
      } else {
        edMode = 'crop-new';
        ed.cropRect = edClampRect({ x: pt.x, y: pt.y, w: 1, h: 1 });
      }
      renderEditor();
      return;
    }

    // Select tool
    const sh = edHitRectHandle(pt, ed.selection);
    if (sh) {
      edMode = 'sel-resize';
      edHandle = sh;
      edStartRect = { ...ed.selection };
    } else if (edPointInRect(pt, ed.selection)) {
      edMode = 'sel-move';
      edStartRect = { ...ed.selection };
    } else {
      edMode = 'sel-new';
      ed.selection = edClampRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
    }
    edUpdateUI();
    renderEditor();
  });

  edEl.viewport.addEventListener('pointermove', (e) => {
    if (!ed.isOpen || !ed.workCanvas) return;
    if (edPointers.has(e.pointerId)) {
      edPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (edPointers.size === 2) {
      const pts = Array.from(edPointers.values());
      const rect = edEl.viewport.getBoundingClientRect();
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
      const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
      const nextZoom = Math.max(0.04, Math.min(12, edPinchZoom * (dist / edPinchDist)));
      const ratio = nextZoom / edPinchZoom;
      ed.panX = midX - (edPinchMid.x - edPinchPan.x) * ratio;
      ed.panY = midY - (edPinchMid.y - edPinchPan.y) * ratio;
      ed.zoom = nextZoom;
      edUpdateUI();
      renderEditor();
      return;
    }

    const pt = edClientToImg(e.clientX, e.clientY);
    ed.hoverPt = pt;
    edEl.statusText.textContent = `${Math.round(pt.x)}, ${Math.round(pt.y)} px`;

    if (!edMode) {
      if (ed.tool === 'eraser' && !ed.floating) renderEditor();
      return;
    }

    if (edMode === 'pan') {
      ed.panX = edStartPan.x + (e.clientX - edStartClient.x);
      ed.panY = edStartPan.y + (e.clientY - edStartClient.y);
      renderEditor();
      return;
    }

    if (edMode === 'erase') {
      edEraseSegment(edLastErase.x, edLastErase.y, pt.x, pt.y);
      edLastErase = pt;
      renderEditor();
      return;
    }

    const dx = pt.x - edStartImg.x;
    const dy = pt.y - edStartImg.y;

    if (edMode === 'sel-new') {
      ed.selection = edClampRect({ x: edStartImg.x, y: edStartImg.y, w: dx, h: dy });
      edUpdateUI();
      renderEditor();
    } else if (edMode === 'sel-move') {
      const w = edStartRect.w;
      const h = edStartRect.h;
      ed.selection = {
        x: Math.max(0, Math.min(ed.workCanvas.width - w, Math.round(edStartRect.x + dx))),
        y: Math.max(0, Math.min(ed.workCanvas.height - h, Math.round(edStartRect.y + dy))),
        w, h
      };
      edUpdateUI();
      renderEditor();
    } else if (edMode === 'sel-resize') {
      ed.selection = edApplyRectResize(edStartRect, edHandle, dx, dy);
      edUpdateUI();
      renderEditor();
    } else if (edMode === 'crop-new') {
      ed.cropRect = edClampRect({ x: edStartImg.x, y: edStartImg.y, w: dx, h: dy });
      edUpdateUI();
      renderEditor();
    } else if (edMode === 'crop-move') {
      const w = edStartRect.w;
      const h = edStartRect.h;
      ed.cropRect = {
        x: Math.max(0, Math.min(ed.workCanvas.width - w, Math.round(edStartRect.x + dx))),
        y: Math.max(0, Math.min(ed.workCanvas.height - h, Math.round(edStartRect.y + dy))),
        w, h
      };
      edUpdateUI();
      renderEditor();
    } else if (edMode === 'crop-resize') {
      ed.cropRect = edApplyRectResize(edStartRect, edHandle, dx, dy);
      edUpdateUI();
      renderEditor();
    } else if (edMode === 'float-move' && ed.floating) {
      ed.floating.x = Math.round(edStartFloat.x + dx);
      ed.floating.y = Math.round(edStartFloat.y + dy);
      renderEditor();
    } else if (edMode === 'float-resize' && ed.floating) {
      const f = ed.floating;
      const signX = edHandle.includes('w') ? -1 : 1;
      const signY = edHandle.includes('n') ? -1 : 1;
      const rad = -(edStartFloat.angle || 0) * Math.PI / 180;
      const ldx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ldy = dx * Math.sin(rad) + dy * Math.cos(rad);
      let newW = Math.max(16, edStartFloat.w + ldx * signX);
      let newH = Math.max(16, edStartFloat.h + ldy * signY);
      if (!e.shiftKey) {
        const scale = Math.max(newW / Math.max(1, edStartFloat.w), newH / Math.max(1, edStartFloat.h));
        newW = Math.max(16, edStartFloat.w * scale);
        newH = Math.max(16, newW / Math.max(0.01, edStartFloat.aspect));
      }
      f.w = Math.round(newW);
      f.h = Math.round(newH);
      f.x = Math.round(edStartFloat.cx - f.w / 2);
      f.y = Math.round(edStartFloat.cy - f.h / 2);
      renderEditor();
    } else if (edMode === 'float-rotate' && ed.floating) {
      const ang = Math.atan2(pt.y - edStartFloat.cy, pt.x - edStartFloat.cx) * 180 / Math.PI + 90;
      ed.floating.angle = e.shiftKey ? Math.round(ang / 15) * 15 : normalizeAngle(Math.round(ang));
      renderEditor();
    }
  });

  function edEndPointer(e) {
    edPointers.delete(e.pointerId);
    if (edMode) {
      if (edMode === 'sel-new' && ed.selection && (ed.selection.w < 3 || ed.selection.h < 3)) {
        ed.selection = null;
      }
      edMode = null;
      edHandle = null;
      edEl.viewport.classList.remove('is-panning');
      edUpdateUI();
      renderEditor();
      try { edEl.viewport.releasePointerCapture(e.pointerId); } catch (_) {}
    }
  }
  edEl.viewport.addEventListener('pointerup', edEndPointer);
  edEl.viewport.addEventListener('pointercancel', edEndPointer);
  edEl.viewport.addEventListener('pointerleave', () => {
    ed.hoverPt = null;
    if (ed.tool === 'eraser') renderEditor();
  });

  edEl.viewport.addEventListener('wheel', (e) => {
    if (!ed.isOpen) return;
    e.preventDefault();
    const rect = edEl.viewport.getBoundingClientRect();
    edZoomBy(e.deltaY < 0 ? 1.14 : 1 / 1.14, e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      if (ed.isOpen) renderEditor();
    }).observe(edEl.viewport);
  }

  // ── Wire Editor Buttons & Inputs ──
  edEl.btnCancel.addEventListener('click', () => closeDesignEditor(false));
  edEl.btnSave.addEventListener('click', edSaveChanges);
  edEl.btnSaveNew.addEventListener('click', edSaveAsNew);
  edEl.designSelect.addEventListener('change', () => switchEditorDesign(edEl.designSelect.value));

  edEl.toolButtons.forEach(btn => {
    btn.addEventListener('click', () => setEditorTool(btn.dataset.edTool));
  });

  edEl.btnCopy.addEventListener('click', () => editorCopy(false));
  edEl.btnCut.addEventListener('click', () => editorCopy(true));
  edEl.btnPaste.addEventListener('click', () => editorPaste());
  edEl.btnRotCCW.addEventListener('click', () => edTransformRotate(-1));
  edEl.btnRotCW.addEventListener('click', () => edTransformRotate(1));
  edEl.btnFlipH.addEventListener('click', () => edTransformFlip('h'));
  edEl.btnFlipV.addEventListener('click', () => edTransformFlip('v'));
  edEl.btnTrim.addEventListener('click', edAutoTrim);
  edEl.btnPad.addEventListener('click', edAddPadding);
  edEl.btnUndo.addEventListener('click', edUndo);
  edEl.btnRedo.addEventListener('click', edRedo);
  edEl.btnReset.addEventListener('click', edResetToOriginal);

  edEl.btnSelClear.addEventListener('click', editorClearSelectionPixels);
  edEl.btnSelKeep.addEventListener('click', editorKeepSelectionOnly);
  edEl.btnSelExtract.addEventListener('click', editorExtractSelectionAsNew);
  edEl.btnSelAll.addEventListener('click', () => {
    if (!ed.workCanvas) return;
    ed.selection = { x: 0, y: 0, w: ed.workCanvas.width, h: ed.workCanvas.height };
    edUpdateUI();
    renderEditor();
  });
  edEl.btnSelNone.addEventListener('click', () => {
    ed.selection = null;
    edUpdateUI();
    renderEditor();
  });

  edEl.btnCropApply.addEventListener('click', applyEditorCrop);
  edEl.btnCropNew.addEventListener('click', saveCropAsNewDesign);
  edEl.btnCropReset.addEventListener('click', () => {
    if (!ed.workCanvas) return;
    ed.cropRect = { x: 0, y: 0, w: ed.workCanvas.width, h: ed.workCanvas.height };
    edUpdateUI();
    renderEditor();
  });

  edEl.brushSize.addEventListener('input', () => {
    ed.brushSize = Number(edEl.brushSize.value) || 36;
    edEl.brushSizeVal.textContent = `${ed.brushSize}px`;
    renderEditor();
  });
  edEl.brushSoft.addEventListener('input', () => {
    ed.brushSoft = Number(edEl.brushSoft.value) || 0;
    edEl.brushSoftVal.textContent = `${ed.brushSoft}%`;
  });
  edEl.magicTol.addEventListener('input', () => {
    ed.magicTol = Number(edEl.magicTol.value) || 0;
    edEl.magicTolVal.textContent = `${ed.magicTol}`;
  });
  edEl.magicContig.addEventListener('change', () => {
    ed.magicContig = edEl.magicContig.checked;
  });

  edEl.btnFloatCenterH.addEventListener('click', floatAlignCenterH);
  edEl.btnFloatBelow.addEventListener('click', floatPlaceBelow);
  edEl.btnFloatAbove.addEventListener('click', floatPlaceAbove);
  edEl.btnFloatStamp.addEventListener('click', commitFloatingLayer);
  edEl.btnFloatCancel.addEventListener('click', () => {
    ed.floating = null;
    edUpdateUI();
    renderEditor();
  });

  edEl.backdropSelect.addEventListener('change', () => {
    ed.backdrop = edEl.backdropSelect.value;
    renderEditor();
  });

  edEl.btnZoomOut.addEventListener('click', () => edZoomBy(0.8));
  edEl.btnZoomIn.addEventListener('click', () => edZoomBy(1.25));
  edEl.btnZoom100.addEventListener('click', () => {
    if (!ed.workCanvas) return;
    const rect = edEl.viewport.getBoundingClientRect();
    ed.zoom = 1;
    ed.panX = (rect.width - ed.workCanvas.width) / 2;
    ed.panY = (rect.height - ed.workCanvas.height) / 2;
    edUpdateUI();
    renderEditor();
  });
  edEl.btnZoomFit.addEventListener('click', () => edFitToViewport(!!ed.floating));

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' && ed.spaceDown) {
      ed.spaceDown = false;
      if (ed.isOpen) edUpdateUI();
    }
  });
}
