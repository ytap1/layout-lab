/* Layout Studio — Layers panel, Z-ordering, Group/Ungroup & Merge to 1 Design */
import {
  DPI,
  state,
  history,
  el,
  pushUndo,
  updateUndoButtons,
  getSheetSpec,
  showToast,
  nextUid,
  escapeHtml,
  expandUidsWithGroups,
  setSelection,
  toggleSelection,
  getSelectedItems,
  getSelectionBounds,
  createPlacedItem,
  uiHooks,
} from './state.js';
import {
  analyzeSourceImage,
  cropTransparentCanvas,
  createDesignFromCanvas,
  drawItemToContext,
} from './image-ops.js';
import { recomputeCollisions } from './packer.js';

export function renderLayersList() {
  const curItems = state.sheets[state.currentSheetIdx] || [];
  const designMap = new Map(state.designs.map(d => [d.id, d]));
  const selItems = getSelectedItems();
  const hasAnyGroup = selItems.some(it => Boolean(it.groupId));

  el.layerCountBadge.textContent = String(curItems.length);
  el.emptyLayersHint.classList.toggle('hidden', curItems.length > 0);
  el.btnLayerSelectAll.disabled = curItems.length === 0;
  el.btnLayerSelectNone.disabled = selItems.length === 0;
  el.btnLayerAlignC.disabled = selItems.length < 2;
  el.btnLayerGroup.disabled = selItems.length < 2;
  el.btnLayerUngroup.disabled = !hasAnyGroup;
  el.btnLayerMerge.disabled = selItems.length < 2;

  // Friendly group labels per unique groupId on current sheet
  const groupNums = new Map();
  let gCounter = 1;
  for (const it of curItems) {
    if (it.groupId && !groupNums.has(it.groupId)) {
      groupNums.set(it.groupId, gCounter++);
    }
  }

  el.layerList.innerHTML = '';
  for (let i = curItems.length - 1; i >= 0; i--) {
    const it = curItems[i];
    const d = designMap.get(it.designId);
    const isSelected = state.selectedItemUids.has(it.uid);
    const gNum = it.groupId ? groupNums.get(it.groupId) : null;
    const wIn = (it.baseW / DPI).toFixed(2);
    const hIn = (it.baseH / DPI).toFixed(2);
    const name = d ? d.name : 'Item';
    const thumb = d ? d.thumbUrl : '';

    const row = document.createElement('div');
    row.className = `layer-row${isSelected ? ' selected' : ''}${gNum ? ' grouped' : ''}`;
    row.innerHTML = `
      <input type="checkbox" class="layer-chk" ${isSelected ? 'checked' : ''} aria-label="Select layer ${escapeHtml(name)}">
      <img class="layer-thumb" src="${thumb}" alt="">
      <div class="layer-meta">
        <div class="layer-name" title="${escapeHtml(name)}">${escapeHtml(name)}</div>
        <div class="layer-sub">
          <span>${wIn}"×${hIn}"</span>
          ${gNum ? `<span class="layer-group-pill">🔗 G${gNum}</span>` : ''}
          ${it.locked ? '<span>📌</span>' : ''}
        </div>
      </div>
      <div class="layer-actions">
        <button class="btn" data-layer-act="up" ${i === curItems.length - 1 ? 'disabled' : ''} title="Bring Forward">▲</button>
        <button class="btn" data-layer-act="down" ${i === 0 ? 'disabled' : ''} title="Send Backward">▼</button>
      </div>
    `;

    row.querySelector('.layer-chk').addEventListener('change', () => {
      toggleSelection(it.uid);
      uiHooks.updateStatsAndHeader();
      uiHooks.renderPreview();
    });

    row.querySelector('[data-layer-act="up"]').addEventListener('click', (e) => {
      e.stopPropagation();
      moveLayerItem(it.uid, 1);
    });
    row.querySelector('[data-layer-act="down"]').addEventListener('click', (e) => {
      e.stopPropagation();
      moveLayerItem(it.uid, -1);
    });

    row.addEventListener('click', (e) => {
      if (e.target.closest('button, input')) return;
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        toggleSelection(it.uid);
      } else {
        setSelection([it.uid]);
      }
      if (d) state.selectedDesignId = d.id;
      uiHooks.updateStatsAndHeader();
      uiHooks.renderPreview();
    });

    el.layerList.appendChild(row);
  }
}

export function moveSelectedLayers(dir) {
  const curItems = state.sheets[state.currentSheetIdx] || [];
  if (curItems.length < 2 || state.selectedItemUids.size === 0) return;
  pushUndo();
  let moved = false;
  if (dir > 0) {
    for (let i = curItems.length - 2; i >= 0; i--) {
      if (state.selectedItemUids.has(curItems[i].uid) && !state.selectedItemUids.has(curItems[i + 1].uid)) {
        [curItems[i], curItems[i + 1]] = [curItems[i + 1], curItems[i]];
        moved = true;
      }
    }
  } else {
    for (let i = 1; i < curItems.length; i++) {
      if (state.selectedItemUids.has(curItems[i].uid) && !state.selectedItemUids.has(curItems[i - 1].uid)) {
        [curItems[i], curItems[i - 1]] = [curItems[i - 1], curItems[i]];
        moved = true;
      }
    }
  }
  if (!moved) {
    history.undo.pop();
    updateUndoButtons();
    return;
  }
  uiHooks.updateStatsAndHeader();
  uiHooks.renderPreview();
}

export function moveLayerItem(uid, dir) {
  const curItems = state.sheets[state.currentSheetIdx] || [];
  const target = curItems.find(it => it.uid === uid);
  if (!target || curItems.length < 2) return;
  const moveSet = expandUidsWithGroups([uid]);
  pushUndo();
  let moved = false;
  if (dir > 0) {
    for (let i = curItems.length - 2; i >= 0; i--) {
      if (moveSet.has(curItems[i].uid) && !moveSet.has(curItems[i + 1].uid)) {
        [curItems[i], curItems[i + 1]] = [curItems[i + 1], curItems[i]];
        moved = true;
      }
    }
  } else {
    for (let i = 1; i < curItems.length; i++) {
      if (moveSet.has(curItems[i].uid) && !moveSet.has(curItems[i - 1].uid)) {
        [curItems[i], curItems[i - 1]] = [curItems[i - 1], curItems[i]];
        moved = true;
      }
    }
  }
  if (!moved) {
    history.undo.pop();
    updateUndoButtons();
    return;
  }
  uiHooks.updateStatsAndHeader();
  uiHooks.renderPreview();
}

export function groupSelectedItems() {
  const selItems = getSelectedItems();
  if (selItems.length < 2) {
    showToast('Select 2 or more layers first.');
    return;
  }
  pushUndo();
  const gid = nextUid('grp');
  for (const it of selItems) it.groupId = gid;
  recomputeCollisions();
  uiHooks.updateStatsAndHeader();
  uiHooks.renderPreview();
  showToast(`Grouped ${selItems.length} layers — move, duplicate, or merge together!`);
}

export function ungroupSelectedItems() {
  const selItems = getSelectedItems();
  if (!selItems.some(it => Boolean(it.groupId))) return;
  pushUndo();
  for (const it of selItems) it.groupId = null;
  recomputeCollisions();
  uiHooks.updateStatsAndHeader();
  uiHooks.renderPreview();
  showToast('Ungrouped layers.');
}

export function alignSelectedCenterH() {
  const selItems = getSelectedItems();
  if (selItems.length < 2) return;
  const spec = getSheetSpec();
  const bounds = getSelectionBounds(selItems);
  const cx = bounds.x + bounds.w / 2;
  pushUndo();
  for (const it of selItems) {
    it.x = Math.max(0, Math.min(spec.pxW - it.w, Math.round(cx - it.w / 2)));
  }
  recomputeCollisions();
  uiHooks.updateStatsAndHeader();
  uiHooks.renderPreview();
  showToast(`Center-aligned ${selItems.length} layers horizontally.`);
}

export function mergeSelectedItemsToDesign() {
  const selItems = getSelectedItems();
  if (selItems.length < 2) {
    showToast('Select 2 or more layers to merge into 1 design.');
    return;
  }
  const curItems = state.sheets[state.currentSheetIdx] || [];
  const designMap = new Map(state.designs.map(d => [d.id, d]));
  const bounds = getSelectionBounds(selItems);
  const minX = bounds.x;
  const minY = bounds.y;
  const boxW = Math.max(1, bounds.w);
  const boxH = Math.max(1, bounds.h);

  let maxEffDpi = DPI;
  for (const it of selItems) {
    const d = designMap.get(it.designId);
    if (!d) continue;
    const eff = Math.min(d.natW / Math.max(0.01, it.baseW / DPI), d.natH / Math.max(0.01, it.baseH / DPI));
    if (eff > maxEffDpi) maxEffDpi = eff;
  }
  let renderScale = Math.min(2, Math.max(1, maxEffDpi / DPI));
  if (Math.max(boxW, boxH) * renderScale > 4096) {
    renderScale = 4096 / Math.max(boxW, boxH);
  }

  const outW = Math.max(1, Math.round(boxW * renderScale));
  const outH = Math.max(1, Math.round(boxH * renderScale));
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d');
  ctx.clearRect(0, 0, outW, outH);
  ctx.save();
  ctx.scale(renderScale, renderScale);
  ctx.translate(-minX, -minY);
  for (const it of selItems) {
    const d = designMap.get(it.designId);
    if (d && d.img) drawItemToContext(ctx, it, d);
  }
  ctx.restore();

  const analysis = analyzeSourceImage(out);
  const hasPixels = analysis.trimmedPct < 100 && analysis.trimRect.w > 0 && analysis.trimRect.h > 0;
  const trimRect = hasPixels ? analysis.trimRect : { x: 0, y: 0, w: outW, h: outH };
  const trimmed = cropTransparentCanvas(out, trimRect);

  const newX = minX + Math.round(trimRect.x / renderScale);
  const newY = minY + Math.round(trimRect.y / renderScale);
  const newBaseW = Math.max(15, Math.round(trimRect.w / renderScale));
  const newBaseH = Math.max(15, Math.round(trimRect.h / renderScale));

  const existingMerged = state.designs.filter(d => /^Combined-\d+\.png$/i.test(d.name)).length;
  const mergedName = `Combined-${existingMerged + 1}.png`;
  const mergedDesign = createDesignFromCanvas(trimmed, mergedName, DPI * renderScale, true);
  mergedDesign.wIn = Number(Math.max(0.2, newBaseW / DPI).toFixed(2));
  mergedDesign.hIn = Number(Math.max(0.2, newBaseH / DPI).toFixed(2));
  mergedDesign.qty = 1;
  mergedDesign.isFiller = true;

  // Replace selected items at highest Z-index of removed items
  const removedSet = new Set(selItems.map(it => it.uid));
  let insertIdx = 0;
  const mergedCounts = new Map();
  for (let i = 0; i < curItems.length; i++) {
    if (removedSet.has(curItems[i].uid)) {
      insertIdx = i;
      mergedCounts.set(curItems[i].designId, (mergedCounts.get(curItems[i].designId) || 0) + 1);
    }
  }

  pushUndo();
  const nextItems = [];
  const mergedItem = createPlacedItem(mergedDesign.id, newX, newY, newBaseW, newBaseH, 0, false, null);
  let inserted = false;
  for (let i = 0; i < curItems.length; i++) {
    if (i === insertIdx && !inserted) {
      nextItems.push(mergedItem);
      inserted = true;
    }
    if (!removedSet.has(curItems[i].uid)) {
      nextItems.push(curItems[i]);
    }
  }
  if (!inserted) nextItems.push(mergedItem);
  state.sheets[state.currentSheetIdx] = nextItems;

  // Adjust component design quantities so Auto-Pack packs the merged design cleanly
  for (const [dsnId, cnt] of mergedCounts.entries()) {
    const comp = designMap.get(dsnId);
    if (!comp) continue;
    let remaining = 0;
    for (const sh of state.sheets) {
      for (const it of sh) {
        if (it.designId === dsnId) remaining++;
      }
    }
    if (remaining === 0) {
      comp.qty = 0;
      comp.isFiller = false;
    } else {
      comp.qty = Math.max(0, (comp.qty || 0) - cnt);
    }
  }

  state.selectedDesignId = mergedDesign.id;
  setSelection([mergedItem.uid]);
  state.dirtySincePack = true;
  recomputeCollisions();
  uiHooks.updateAllUI();
  document.querySelector('.tab-btn[data-tab="designs"]')?.click();
  showToast(`Merged ${selItems.length} layers into "${mergedName}" — set Copy Qty or click Auto-Pack!`);
}
