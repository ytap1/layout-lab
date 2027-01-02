/* Layout Studio — shared state, constants, undo/redo, selection & DOM refs */

/* ============================================================================
 * 1. CONSTANTS, UNIT MATH & ROTATION GEOMETRY
 * ========================================================================== */
export const DPI = 300;
export const MM_PER_INCH = 25.4;
export const CM_PER_INCH = 2.54;
export const PIXELS_PER_METER_300DPI = 11811; // Math.round(300 / 0.0254)
export const ALPHA_THRESHOLD = 10;

export const BUILTIN_PRESETS = {
  a4:        { name: 'A4 Sheet (210 × 297 mm)',      w: 210, h: 297, unit: 'mm', pxW: 2480, pxH: 3508 },
  a3:        { name: 'A3 Sheet (297 × 420 mm)',      w: 297, h: 420, unit: 'mm', pxW: 3508, pxH: 4961 },
  std_1m:    { name: '1m Standard Roll (22" × 39")', w: 22,  h: 39,  unit: 'in', pxW: 6600, pxH: 11700 },
  wide_1m:   { name: '1m Wide Roll (60 × 100 cm)',   w: 60,  h: 100, unit: 'cm', pxW: 7087, pxH: 11811 },
  narrow_1m: { name: '1m Narrow Roll (30 × 100 cm)', w: 30,  h: 100, unit: 'cm', pxW: 3543, pxH: 11811 }
};

export function toInches(val, unit) {
  const n = Number(val) || 0;
  if (unit === 'in') return n;
  if (unit === 'cm') return n / CM_PER_INCH;
  if (unit === 'mm') return n / MM_PER_INCH;
  return n;
}

export function fromInches(inches, unit) {
  if (unit === 'in') return inches;
  if (unit === 'cm') return inches * CM_PER_INCH;
  if (unit === 'mm') return inches * MM_PER_INCH;
  return inches;
}

export function toPixels(val, unit) {
  return Math.round(toInches(val, unit) * DPI);
}

export function normalizeAngle(deg) {
  let a = ((Number(deg) || 0) % 360 + 360) % 360;
  if (Math.abs(a - Math.round(a)) < 1e-4) a = Math.round(a) % 360;
  return a;
}

export function rotatedAABB(baseW, baseH, angleDeg) {
  const a = normalizeAngle(angleDeg);
  if (a === 0 || a === 180) return { w: Math.round(baseW), h: Math.round(baseH) };
  if (a === 90 || a === 270) return { w: Math.round(baseH), h: Math.round(baseW) };
  const rad = (a * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  return {
    w: Math.max(1, Math.round(baseW * c + baseH * s)),
    h: Math.max(1, Math.round(baseW * s + baseH * c))
  };
}

/* ============================================================================
 * 2. STATE, UNDO/REDO HISTORY & PERSISTENCE (localStorage)
 * ========================================================================== */
export const STORAGE_KEY = 'dtf_gang_sheet_studio_v2';

export const state = {
  theme: 'dark',
  presetKey: 'std_1m',
  customW: 22,
  customH: 39,
  customUnit: 'in',
  marginVal: 0.25,
  gapVal: 0.15,
  spacingUnit: 'in',
  designUnit: 'in',
  packMode: 'true-shape', // 'true-shape' | 'box'
  allowDiagonal: false,
  autoTrim: true,
  autoRepack: false,
  backdrop: 'mid-checker',
  showGuides: true,
  snapEnabled: true,
  mirrorPreview: false,
  exportMirror: false,
  exportTrimRoll: false,
  savedPresets: [],
  designs: [],
  selectedDesignId: null,
  sheets: [[]],
  currentSheetIdx: 0,
  selectedItemUid: null,
  selectedItemUids: new Set(),
  marqueeRect: null,
  zoom: 0.1,
  panX: 20,
  panY: 20,
  dirtySincePack: false,
  activeSnapLines: [], // { axis: 'x'|'y', pos: number }
  collidingUids: new Set()
};

export const MAX_HISTORY = 40;
export const history = { undo: [], redo: [] };

export function syncPrimarySelection() {
  const curItems = state.sheets[state.currentSheetIdx] || [];
  const valid = new Set(curItems.map(it => it.uid));
  for (const uid of Array.from(state.selectedItemUids)) {
    if (!valid.has(uid)) state.selectedItemUids.delete(uid);
  }
  if (state.selectedItemUids.size === 0) {
    state.selectedItemUid = null;
  } else if (!state.selectedItemUids.has(state.selectedItemUid)) {
    state.selectedItemUid = state.selectedItemUids.values().next().value;
  }
}

export function expandUidsWithGroups(uids) {
  const curItems = state.sheets[state.currentSheetIdx] || [];
  const byUid = new Map(curItems.map(it => [it.uid, it]));
  const out = new Set();
  const groups = new Set();
  for (const uid of uids) {
    const it = byUid.get(uid);
    if (!it) continue;
    out.add(it.uid);
    if (it.groupId) groups.add(it.groupId);
  }
  if (groups.size > 0) {
    for (const it of curItems) {
      if (it.groupId && groups.has(it.groupId)) out.add(it.uid);
    }
  }
  return out;
}

export function setSelection(uids) {
  state.selectedItemUids = expandUidsWithGroups(uids);
  syncPrimarySelection();
}

export function toggleSelection(uid) {
  const expanded = expandUidsWithGroups([uid]);
  if (expanded.size === 0) return;
  if (state.selectedItemUids.has(uid)) {
    for (const id of expanded) state.selectedItemUids.delete(id);
  } else {
    for (const id of expanded) state.selectedItemUids.add(id);
  }
  syncPrimarySelection();
}

export function clearSelection() {
  state.selectedItemUids.clear();
  state.selectedItemUid = null;
}

export function getSelectedItems() {
  syncPrimarySelection();
  const curItems = state.sheets[state.currentSheetIdx] || [];
  return curItems.filter(it => state.selectedItemUids.has(it.uid));
}

export function getSelectionBounds(items) {
  if (!items || items.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const it of items) {
    if (it.x < minX) minX = it.x;
    if (it.y < minY) minY = it.y;
    if (it.x + it.w > maxX) maxX = it.x + it.w;
    if (it.y + it.h > maxY) maxY = it.y + it.h;
  }
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

export function areSelectedItemsSingleGroup(selItems) {
  return (
    selItems.length >= 2 &&
    Boolean(selItems[0].groupId) &&
    selItems.every(it => it.groupId === selItems[0].groupId)
  );
}

export function snapshotSheets() {
  return {
    sheets: state.sheets.map(sh => sh.map(it => ({ ...it }))),
    currentSheetIdx: state.currentSheetIdx,
    selectedItemUid: state.selectedItemUid,
    selectedItemUids: Array.from(state.selectedItemUids)
  };
}

export function pushUndo() {
  history.undo.push(snapshotSheets());
  if (history.undo.length > MAX_HISTORY) history.undo.shift();
  history.redo.length = 0;
  updateUndoButtons();
}

export function performUndo() {
  if (history.undo.length === 0) return;
  history.redo.push(snapshotSheets());
  const prev = history.undo.pop();
  state.sheets = prev.sheets;
  state.currentSheetIdx = Math.min(prev.currentSheetIdx, Math.max(0, state.sheets.length - 1));
  state.selectedItemUids = new Set(prev.selectedItemUids || (prev.selectedItemUid ? [prev.selectedItemUid] : []));
  state.selectedItemUid = prev.selectedItemUid;
  syncPrimarySelection();
  uiHooks.recomputeCollisions();
  updateUndoButtons();
  uiHooks.updateAllUI();
  showToast('Undid last change');
}

export function performRedo() {
  if (history.redo.length === 0) return;
  history.undo.push(snapshotSheets());
  const next = history.redo.pop();
  state.sheets = next.sheets;
  state.currentSheetIdx = Math.min(next.currentSheetIdx, Math.max(0, state.sheets.length - 1));
  state.selectedItemUids = new Set(next.selectedItemUids || (next.selectedItemUid ? [next.selectedItemUid] : []));
  state.selectedItemUid = next.selectedItemUid;
  syncPrimarySelection();
  uiHooks.recomputeCollisions();
  updateUndoButtons();
  uiHooks.updateAllUI();
  showToast('Redid change');
}

export function updateUndoButtons() {
  el.btnUndo.disabled = history.undo.length === 0;
  el.btnRedo.disabled = history.redo.length === 0;
}

export function loadStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('dtf_gang_sheet_studio_v1');
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.theme === 'light' || saved.theme === 'dark') state.theme = saved.theme;
    if (saved.presetKey) state.presetKey = saved.presetKey;
    if (typeof saved.customW === 'number') state.customW = saved.customW;
    if (typeof saved.customH === 'number') state.customH = saved.customH;
    if (saved.customUnit) state.customUnit = saved.customUnit;
    if (typeof saved.marginVal === 'number') state.marginVal = saved.marginVal;
    if (typeof saved.gapVal === 'number') state.gapVal = saved.gapVal;
    if (saved.spacingUnit) state.spacingUnit = saved.spacingUnit;
    if (saved.designUnit) state.designUnit = saved.designUnit;
    if (saved.packMode === 'true-shape' || saved.packMode === 'box') state.packMode = saved.packMode;
    if (typeof saved.allowDiagonal === 'boolean') state.allowDiagonal = saved.allowDiagonal;
    if (typeof saved.autoTrim === 'boolean') state.autoTrim = saved.autoTrim;
    if (typeof saved.autoRepack === 'boolean') state.autoRepack = saved.autoRepack;
    if (saved.backdrop) state.backdrop = saved.backdrop;
    if (typeof saved.showGuides === 'boolean') state.showGuides = saved.showGuides;
    if (typeof saved.snapEnabled === 'boolean') state.snapEnabled = saved.snapEnabled;
    if (typeof saved.exportMirror === 'boolean') state.exportMirror = saved.exportMirror;
    if (typeof saved.exportTrimRoll === 'boolean') state.exportTrimRoll = saved.exportTrimRoll;
    if (Array.isArray(saved.savedPresets)) state.savedPresets = saved.savedPresets;
  } catch (_) {}
}

export function saveStorage() {
  try {
    const payload = {
      theme: state.theme,
      presetKey: state.presetKey,
      customW: state.customW,
      customH: state.customH,
      customUnit: state.customUnit,
      marginVal: state.marginVal,
      gapVal: state.gapVal,
      spacingUnit: state.spacingUnit,
      designUnit: state.designUnit,
      packMode: state.packMode,
      allowDiagonal: state.allowDiagonal,
      autoTrim: state.autoTrim,
      autoRepack: state.autoRepack,
      backdrop: state.backdrop,
      showGuides: state.showGuides,
      snapEnabled: state.snapEnabled,
      exportMirror: state.exportMirror,
      exportTrimRoll: state.exportTrimRoll,
      savedPresets: state.savedPresets
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (_) {}
}

export function getSheetSpec() {
  let pxW, pxH, wIn, hIn;
  if (state.presetKey !== 'custom' && BUILTIN_PRESETS[state.presetKey]) {
    const p = BUILTIN_PRESETS[state.presetKey];
    pxW = p.pxW;
    pxH = p.pxH;
    wIn = pxW / DPI;
    hIn = pxH / DPI;
  } else {
    wIn = Math.max(1, toInches(state.customW, state.customUnit));
    hIn = Math.max(1, toInches(state.customH, state.customUnit));
    pxW = Math.max(300, Math.round(wIn * DPI));
    pxH = Math.max(300, Math.round(hIn * DPI));
  }
  const marginPx = Math.max(0, Math.min(Math.floor(Math.min(pxW, pxH) / 3), toPixels(state.marginVal, state.spacingUnit)));
  const gapPx = Math.max(0, toPixels(state.gapVal, state.spacingUnit));
  return { pxW, pxH, wIn, hIn, marginPx, gapPx };
}

/* ============================================================================
 * 3. DOM REFERENCES & UTILITIES
 * ========================================================================== */
export const el = {
  sidebar: document.getElementById('sidebar'),
  stageWrap: document.getElementById('stageWrap'),
  packModeSelect: document.getElementById('packModeSelect'),
  allowDiagChk: document.getElementById('allowDiagChk'),
  autoTrimChk: document.getElementById('autoTrimChk'),
  autoRepackChk: document.getElementById('autoRepackChk'),
  presetSelect: document.getElementById('presetSelect'),
  customSizeBox: document.getElementById('customSizeBox'),
  customW: document.getElementById('customW'),
  customH: document.getElementById('customH'),
  customUnit: document.getElementById('customUnit'),
  marginInput: document.getElementById('marginInput'),
  gapInput: document.getElementById('gapInput'),
  spacingUnit: document.getElementById('spacingUnit'),
  exportMirrorChk: document.getElementById('exportMirrorChk'),
  exportTrimRollChk: document.getElementById('exportTrimRollChk'),
  sheetPxBadge: document.getElementById('sheetPxBadge'),
  savePresetName: document.getElementById('savePresetName'),
  btnSavePreset: document.getElementById('btnSavePreset'),
  savedPresetsList: document.getElementById('savedPresetsList'),
  dropzone: document.getElementById('dropzone'),
  dropOverlay: document.getElementById('dropOverlay'),
  fileInput: document.getElementById('fileInput'),
  unitInBtn: document.getElementById('unitInBtn'),
  unitCmBtn: document.getElementById('unitCmBtn'),
  designList: document.getElementById('designList'),
  designCountBadge: document.getElementById('designCountBadge'),
  layerCountBadge: document.getElementById('layerCountBadge'),
  layerList: document.getElementById('layerList'),
  emptyLayersHint: document.getElementById('emptyLayersHint'),
  btnLayerSelectAll: document.getElementById('btnLayerSelectAll'),
  btnLayerSelectNone: document.getElementById('btnLayerSelectNone'),
  btnLayerAlignC: document.getElementById('btnLayerAlignC'),
  btnLayerGroup: document.getElementById('btnLayerGroup'),
  btnLayerUngroup: document.getElementById('btnLayerUngroup'),
  btnLayerMerge: document.getElementById('btnLayerMerge'),
  emptyDesignsHint: document.getElementById('emptyDesignsHint'),
  btnAutoPack: document.getElementById('btnAutoPack'),
  btnFillMenu: document.getElementById('btnFillMenu'),
  fillMenuPopover: document.getElementById('fillMenuPopover'),
  btnExportCurrent: document.getElementById('btnExportCurrent'),
  btnExportAll: document.getElementById('btnExportAll'),
  exportAllCount: document.getElementById('exportAllCount'),
  btnTheme: document.getElementById('btnTheme'),
  statCounts: document.getElementById('statCounts'),
  statUsedHeight: document.getElementById('statUsedHeight'),
  statUsage: document.getElementById('statUsage'),
  statRemaining: document.getElementById('statRemaining'),
  btnPrevSheet: document.getElementById('btnPrevSheet'),
  btnNextSheet: document.getElementById('btnNextSheet'),
  sheetPageLabel: document.getElementById('sheetPageLabel'),
  btnModeTrueShape: document.getElementById('btnModeTrueShape'),
  btnModeBox: document.getElementById('btnModeBox'),
  backdropSelect: document.getElementById('backdropSelect'),
  btnToggleGuides: document.getElementById('btnToggleGuides'),
  btnToggleSnap: document.getElementById('btnToggleSnap'),
  btnToggleMirror: document.getElementById('btnToggleMirror'),
  btnUndo: document.getElementById('btnUndo'),
  btnRedo: document.getElementById('btnRedo'),
  btnClearSheet: document.getElementById('btnClearSheet'),
  btnZoomOut: document.getElementById('btnZoomOut'),
  btnZoomIn: document.getElementById('btnZoomIn'),
  btnZoomFit: document.getElementById('btnZoomFit'),
  zoomLabel: document.getElementById('zoomLabel'),
  viewport: document.getElementById('viewport'),
  canvasHolder: document.getElementById('canvasHolder'),
  previewCanvas: document.getElementById('previewCanvas'),
  inspectorInfo: document.getElementById('inspectorInfo'),
  btnSelMerge: document.getElementById('btnSelMerge'),
  btnSelGroup: document.getElementById('btnSelGroup'),
  btnSelAlignC: document.getElementById('btnSelAlignC'),
  btnSelEdit: document.getElementById('btnSelEdit'),
  btnSelRotCCW: document.getElementById('btnSelRotCCW'),
  btnSelRotate: document.getElementById('btnSelRotate'),
  btnSelLayerUp: document.getElementById('btnSelLayerUp'),
  btnSelLayerDown: document.getElementById('btnSelLayerDown'),
  btnSelLock: document.getElementById('btnSelLock'),
  btnSelDup: document.getElementById('btnSelDup'),
  btnSelDelete: document.getElementById('btnSelDelete'),
  toast: document.getElementById('toast')
};

let toastTimer = null;
export function showToast(msg, duration = 3000) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), duration);
}

let uidCounter = 1;
export function nextUid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${uidCounter++}`;
}

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

export const appClipboard = { canvas: null, sourceName: '', effDpi: DPI };
export const sheetClipboard = { items: null };

export const uiHooks = {
  updateAllUI: () => {},
  updateStatsAndHeader: () => {},
  renderPreview: () => {},
  fitSheetToViewport: () => {},
  syncSheetInputs: () => {},
  recomputeCollisions: () => {},
  renderDesignsList: () => {},
  renderLayersList: () => {},
};

export function registerUiHooks(hooks) {
  Object.assign(uiHooks, hooks);
}

export function createPlacedItem(designId, x, y, baseW, baseH, angle, locked = false, groupId = null) {
  const aabb = rotatedAABB(baseW, baseH, angle);
  return {
    uid: nextUid('item'),
    designId,
    x: Math.round(x),
    y: Math.round(y),
    baseW: Math.round(baseW),
    baseH: Math.round(baseH),
    w: aabb.w,
    h: aabb.h,
    angle: normalizeAngle(angle),
    locked,
    groupId
  };
}
