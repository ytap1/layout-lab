/* Layout Studio — application entry point, sidebar UI & event wiring */
import {
  DPI,
  CM_PER_INCH,
  state,
  appClipboard,
  sheetClipboard,
  el,
  registerUiHooks,
  pushUndo,
  performUndo,
  performRedo,
  updateUndoButtons,
  loadStorage,
  saveStorage,
  getSheetSpec,
  showToast,
  nextUid,
  escapeHtml,
  toInches,
  fromInches,
  normalizeAngle,
  rotatedAABB,
  setSelection,
  toggleSelection,
  clearSelection,
  getSelectedItems,
  getSelectionBounds,
  areSelectedItemsSingleGroup,
} from './state.js';
import {
  buildHitMask,
  analyzeSourceImage,
  cropTransparentCanvas,
  makeThumbDataUrl,
  removeSolidBackgroundCanvas,
  detectGraphicClusters,
  refreshDesignActiveImage,
  cloneCanvas,
  createDesignFromCanvas,
  isSupportedImageFile,
} from './image-ops.js';
import {
  exportSheets,
  exportSingleDesignPng,
  renderSheetToPngBlob,
  inject300DpiMetadata,
} from './export-png.js';
import {
  autoPackAll,
  fillGapsWithDesigns,
  repeatWholeSetToFillSheet,
  placeSingleCopyOnSheet,
  trimSheetHeightToContent,
  recomputeCollisions,
} from './packer.js';
import {
  renderPreview,
  fitSheetToViewport,
  zoomBy,
  initCanvasStage,
} from './canvas-stage.js';
import {
  ed,
  openDesignEditor,
  closeDesignEditor,
  switchEditorDesign,
  setEditorTool,
  editorCopy,
  editorPaste,
  editorClearSelectionPixels,
  editorKeepSelectionOnly,
  editorExtractSelectionAsNew,
  applyEditorCrop,
  saveCropAsNewDesign,
  floatAlignCenterH,
  floatPlaceBelow,
  floatPlaceAbove,
  commitFloatingLayer,
  edMagicEraseAt,
  edTransformRotate,
  edTransformFlip,
  edAutoTrim,
  edAddPadding,
  edUndo,
  edRedo,
  edSaveChanges,
  edSaveAsNew,
  handleEditorKeydown,
  initArtEditor,
} from './art-editor.js';
import {
  renderLayersList,
  moveSelectedLayers,
  moveLayerItem,
  groupSelectedItems,
  ungroupSelectedItems,
  alignSelectedCenterH,
  mergeSelectedItemsToDesign,
} from './layers.js';

function splitDesignIntoSeparateGraphics(design) {
  const clusters = detectGraphicClusters(design.img);
  if (clusters.length <= 1) {
    showToast('Only 1 graphic detected in this image.');
    return;
  }

  const baseName = design.name.replace(/\.[^.]+$/, '');
  const effDpi = design.natW / Math.max(0.1, design.wIn);
  let created = 0;

  for (let i = 0; i < clusters.length; i++) {
    const cropped = cropTransparentCanvas(design.img, clusters[i]);
    const analysis = analyzeSourceImage(cropped);
    const tight = (analysis.trimmedPct > 0) ? cropTransparentCanvas(cropped, analysis.trimRect) : cropped;
    const nw = tight.width;
    const nh = tight.height;
    const newDesign = {
      id: nextUid('dsn'),
      name: `${baseName}_part${i + 1}.png`,
      origImg: tight,
      origUrl: null,
      origW: nw,
      origH: nh,
      hasTransparency: true,
      trimRect: { x: 0, y: 0, w: nw, h: nh },
      trimmedPct: 0,
      trimEnabled: true,
      bgRemovedCanvas: null,
      bgRemoved: false,
      editedCanvas: null,
      img: tight,
      thumbUrl: makeThumbDataUrl(tight),
      natW: nw,
      natH: nh,
      wIn: Number(Math.max(0.3, nw / effDpi).toFixed(2)),
      hIn: Number(Math.max(0.3, nh / effDpi).toFixed(2)),
      lockAspect: true,
      qty: design.qty || 1,
      allowRotate: true,
      isFiller: true,
      hitMask: buildHitMask(tight),
      splitCount: 1
    };
    state.designs.push(newDesign);
    created++;
  }

  // Set original composite sheet qty to 0 so Auto-Pack packs the extracted pieces
  design.qty = 0;
  design.isFiller = false;
  state.dirtySincePack = true;
  updateAllUI();
  showToast(`Extracted ${created} transparent graphics from "${design.name}"!`);
}

function handleFiles(fileList) {
  const files = Array.from(fileList).filter(isSupportedImageFile);
  if (files.length === 0) {
    showToast('Please select PNG, JPG, or WEBP image files.');
    return;
  }

  const wasEmptySheet = state.sheets.every(sh => sh.length === 0);
  let processed = 0;
  let loaded = 0;

  function onDoneOne() {
    processed++;
    if (processed === files.length) {
      if (loaded > 0) {
        state.dirtySincePack = true;
        updateAllUI();
        if (wasEmptySheet || state.autoRepack) {
          autoPackAll({ silent: true, recordUndo: false });
          showToast(`Loaded & auto-nested ${loaded} design(s) with transparent bounds!`);
        } else {
          showToast(`Loaded ${loaded} design(s). Click Auto-Pack or + Sheet.`);
        }
      }
    }
  }

  for (const file of files) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const origW = img.naturalWidth;
      const origH = img.naturalHeight;
      const analysis = analyzeSourceImage(img);
      const trimEnabled = state.autoTrim && analysis.hasTransparency && analysis.trimmedPct >= 2;
      const activeImg = trimEnabled ? cropTransparentCanvas(img, analysis.trimRect) : img;
      const natW = activeImg.naturalWidth || activeImg.width;
      const natH = activeImg.naturalHeight || activeImg.height;

      let wIn = natW / DPI;
      let hIn = natH / DPI;
      const maxInitIn = 11;
      if (Math.max(wIn, hIn) > maxInitIn) {
        const ratio = maxInitIn / Math.max(wIn, hIn);
        wIn *= ratio;
        hIn *= ratio;
      }

      const design = {
        id: nextUid('dsn'),
        name: file.name || `pasted-${Date.now().toString(36)}.png`,
        origImg: img,
        origUrl: url,
        origW,
        origH,
        hasTransparency: analysis.hasTransparency,
        trimRect: analysis.trimRect,
        trimmedPct: analysis.trimmedPct,
        trimEnabled,
        bgRemovedCanvas: null,
        bgRemoved: false,
        editedCanvas: null,
        img: activeImg,
        thumbUrl: makeThumbDataUrl(activeImg),
        natW,
        natH,
        wIn: Number(Math.max(0.25, wIn).toFixed(2)),
        hIn: Number(Math.max(0.25, hIn).toFixed(2)),
        lockAspect: true,
        qty: 1,
        allowRotate: true,
        isFiller: true,
        hitMask: buildHitMask(activeImg),
        splitCount: analysis.hasTransparency ? detectGraphicClusters(activeImg).length : 0
      };

      state.designs.push(design);
      state.selectedDesignId = design.id;
      loaded++;
      onDoneOne();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      showToast(`Failed to load ${file.name}`);
      onDoneOne();
    };
    img.src = url;
  }
}

function cloneDesignVariant(sourceDesign) {
  const scaleFactor = sourceDesign.wIn > 4 ? 0.45 : 0.65;
  const newW = Number(Math.max(1.0, sourceDesign.wIn * scaleFactor).toFixed(2));
  const newH = Number((newW * (sourceDesign.natH / sourceDesign.natW)).toFixed(2));
  const baseName = sourceDesign.name.replace(/\.[^.]+$/, '');
  const variant = {
    ...sourceDesign,
    id: nextUid('dsn'),
    name: `${baseName} (Small)`,
    origUrl: null, // shared image, don't revoke source URL on delete
    wIn: newW,
    hIn: newH,
    qty: 2,
    isFiller: true
  };
  const idx = state.designs.findIndex(d => d.id === sourceDesign.id);
  state.designs.splice(idx + 1, 0, variant);
  state.selectedDesignId = variant.id;
  state.dirtySincePack = true;
  updateAllUI();
  showToast(`Added "${variant.name}" (${newW}" wide) — great for tucking into gaps!`);
}

function syncPlacedItemsToDesignSize(design) {
  if (state.autoRepack) return;
  const spec = getSheetSpec();
  const newBaseW = Math.max(15, Math.round(design.wIn * DPI));
  const newBaseH = Math.max(15, Math.round(design.hIn * DPI));
  const hasPlaced = state.sheets.some(sh => sh.some(it => it.designId === design.id));
  if (!hasPlaced) return;

  pushUndo();
  for (const sh of state.sheets) {
    for (const it of sh) {
      if (it.designId !== design.id) continue;
      const aabb = rotatedAABB(newBaseW, newBaseH, it.angle);
      it.baseW = newBaseW;
      it.baseH = newBaseH;
      it.w = aabb.w;
      it.h = aabb.h;
      it.x = Math.max(0, Math.min(Math.max(0, spec.pxW - it.w), it.x));
      it.y = Math.max(0, Math.min(Math.max(0, spec.pxH - it.h), it.y));
    }
  }
  recomputeCollisions();
  updateStatsAndHeader();
  renderPreview();
}

function maybeAutoRepack() {
  state.dirtySincePack = true;
  if (state.autoRepack) {
    autoPackAll({ silent: true, recordUndo: true });
  } else {
    updateStatsAndHeader();
  }
}

function renderDesignsList() {
  el.designCountBadge.textContent = String(state.designs.length);
  el.emptyDesignsHint.classList.toggle('hidden', state.designs.length > 0);
  el.designList.innerHTML = '';

  const unit = state.designUnit;
  const quickSizesIn = unit === 'in'
    ? [{ label: '2"', v: 2 }, { label: '3.5"', v: 3.5 }, { label: '5"', v: 5 }, { label: '9"', v: 9 }, { label: '11"', v: 11 }]
    : [{ label: '5cm', v: 5 / CM_PER_INCH }, { label: '9cm', v: 9 / CM_PER_INCH }, { label: '13cm', v: 13 / CM_PER_INCH }, { label: '23cm', v: 23 / CM_PER_INCH }, { label: '28cm', v: 28 / CM_PER_INCH }];

  for (const d of state.designs) {
    const effDpi = Math.round(Math.min(d.natW / Math.max(0.01, d.wIn), d.natH / Math.max(0.01, d.hIn)));
    let dpiClass = 'dpi-ok';
    let dpiText = `${effDpi} DPI`;
    if (effDpi < 200) {
      dpiClass = 'dpi-bad';
      dpiText = `⚠ ${effDpi} DPI (Low)`;
    } else if (effDpi < 300) {
      dpiClass = 'dpi-warn';
      dpiText = `⚠ ${effDpi} DPI`;
    }

    const dispW = fromInches(d.wIn, unit).toFixed(2);
    const dispH = fromInches(d.hIn, unit).toFixed(2);

    const alphaPill = d.hasTransparency
      ? `<span class="pill pill-alpha">⬚ Transparent</span>`
      : `<button class="pill pill-muted pill-clickable" data-action="remove-bg" title="Remove solid corner background to make transparent">Opaque · Remove BG</button>`;

    const trimPill = (d.hasTransparency && d.trimmedPct >= 2)
      ? `<button class="pill ${d.trimEnabled ? 'pill-alpha' : 'pill-muted'} pill-clickable" data-action="toggle-trim" title="Toggle trimming empty transparent borders">${d.trimEnabled ? `Trimmed -${d.trimmedPct}%` : 'Untrimmed'}</button>`
      : '';

    const restoreBgPill = d.bgRemoved
      ? `<button class="pill pill-muted pill-clickable" data-action="restore-bg" title="Restore original background">Undo BG Remove</button>`
      : '';

    const splitBtn = (d.hasTransparency && d.splitCount > 1)
      ? `<button class="btn btn-teal" data-action="split" title="Extract ${d.splitCount} separate transparent graphics from this image">✂ Split (${d.splitCount})</button>`
      : '';

    const card = document.createElement('div');
    card.className = `design-card${d.id === state.selectedDesignId ? ' selected' : ''}`;
    card.innerHTML = `
      <div class="design-head">
        <img class="design-thumb" src="${d.thumbUrl}" alt="">
        <div class="design-meta">
          <div class="design-name" title="${escapeHtml(d.name)}">${escapeHtml(d.name)}</div>
          <div class="design-dims">${d.natW}×${d.natH} px</div>
          <div class="pill-row">
            <span class="pill ${dpiClass}">${dpiText}</span>
            ${alphaPill}
            ${trimPill}
            ${restoreBgPill}
          </div>
        </div>
        <button class="btn btn-xs btn-danger" data-action="remove" title="Remove design">✕</button>
      </div>

      <div class="size-chips">
        ${quickSizesIn.map(s => `<button class="size-chip" data-quick-w="${s.v}">${s.label}</button>`).join('')}
        <button class="size-chip" data-action="native" title="Reset to exact native 300 DPI size">Native</button>
      </div>

      <div class="design-controls">
        <div class="field">
          <label>Width (${unit})</label>
          <input type="number" step="0.05" min="0.2" class="input" data-field="w" value="${dispW}">
        </div>
        <div class="field">
          <label>Height (${unit})</label>
          <input type="number" step="0.05" min="0.2" class="input" data-field="h" value="${dispH}">
        </div>
      </div>

      <div class="design-controls" style="align-items:end;">
        <div class="field">
          <label>Copy Qty</label>
          <div class="qty-row">
            <button class="btn btn-sm btn-icon" data-action="qty-dec" aria-label="Decrease quantity">−</button>
            <input type="number" step="1" min="0" class="input" data-field="qty" value="${d.qty}">
            <button class="btn btn-sm btn-icon" data-action="qty-inc" aria-label="Increase quantity">+</button>
          </div>
        </div>
        <div class="field">
          <button class="btn btn-sm" data-action="place-one" title="Drop 1 copy into best open pocket on sheet">+ Add to Sheet</button>
        </div>
      </div>

      <div class="card-actions">
        <button class="btn btn-teal" data-action="edit" title="Edit artwork: crop, select, copy/paste, erase">✏ Edit</button>
        <button class="btn" data-action="clone-size" title="Clone at a smaller size to tuck into pockets">+ Small Size</button>
        ${splitBtn}
        <button class="btn" data-action="extract-png" title="Download this design as a transparent PNG">⬇ PNG</button>
      </div>

      <div class="toggle-row">
        <label class="check-label">
          <input type="checkbox" data-field="lockAspect" ${d.lockAspect ? 'checked' : ''}>
          <span>Lock Ratio</span>
        </label>
        <label class="check-label">
          <input type="checkbox" data-field="allowRotate" ${d.allowRotate ? 'checked' : ''}>
          <span>Rotate</span>
        </label>
        <label class="check-label" title="Allow Smart Tuck Fillers to use this design">
          <input type="checkbox" data-field="isFiller" ${d.isFiller ? 'checked' : ''}>
          <span>Filler</span>
        </label>
      </div>
    `;

    card.addEventListener('click', (e) => {
      if (e.target.closest('button, input, label')) return;
      state.selectedDesignId = d.id;
      renderDesignsList();
    });

    const wInput = card.querySelector('[data-field="w"]');
    const hInput = card.querySelector('[data-field="h"]');
    const qtyInput = card.querySelector('[data-field="qty"]');

    wInput.addEventListener('change', () => {
      const val = Math.max(0.1, Number(wInput.value) || 0.1);
      const newWIn = toInches(val, state.designUnit);
      if (d.lockAspect) d.hIn = Number((newWIn * (d.natH / d.natW)).toFixed(3));
      d.wIn = Number(newWIn.toFixed(3));
      state.selectedDesignId = d.id;
      renderDesignsList();
      syncPlacedItemsToDesignSize(d);
      maybeAutoRepack();
    });

    hInput.addEventListener('change', () => {
      const val = Math.max(0.1, Number(hInput.value) || 0.1);
      const newHIn = toInches(val, state.designUnit);
      if (d.lockAspect) d.wIn = Number((newHIn * (d.natW / d.natH)).toFixed(3));
      d.hIn = Number(newHIn.toFixed(3));
      state.selectedDesignId = d.id;
      renderDesignsList();
      syncPlacedItemsToDesignSize(d);
      maybeAutoRepack();
    });

    qtyInput.addEventListener('change', () => {
      d.qty = Math.max(0, Math.floor(Number(qtyInput.value) || 0));
      qtyInput.value = d.qty;
      maybeAutoRepack();
    });

    card.querySelector('[data-field="lockAspect"]').addEventListener('change', (e) => { d.lockAspect = e.target.checked; });
    card.querySelector('[data-field="allowRotate"]').addEventListener('change', (e) => { d.allowRotate = e.target.checked; maybeAutoRepack(); });
    card.querySelector('[data-field="isFiller"]').addEventListener('change', (e) => { d.isFiller = e.target.checked; });

    card.querySelectorAll('[data-quick-w]').forEach(btn => {
      btn.addEventListener('click', () => {
        const newW = Number(btn.dataset.quickW);
        d.wIn = Number(newW.toFixed(3));
        d.hIn = Number((newW * (d.natH / d.natW)).toFixed(3));
        state.selectedDesignId = d.id;
        renderDesignsList();
        syncPlacedItemsToDesignSize(d);
        maybeAutoRepack();
      });
    });

    card.querySelector('[data-action="native"]').addEventListener('click', () => {
      d.wIn = Number((d.natW / DPI).toFixed(3));
      d.hIn = Number((d.natH / DPI).toFixed(3));
      renderDesignsList();
      syncPlacedItemsToDesignSize(d);
      maybeAutoRepack();
    });

    card.querySelector('[data-action="qty-dec"]').addEventListener('click', () => {
      d.qty = Math.max(0, d.qty - 1);
      qtyInput.value = d.qty;
      maybeAutoRepack();
    });

    card.querySelector('[data-action="qty-inc"]').addEventListener('click', () => {
      d.qty = d.qty + 1;
      qtyInput.value = d.qty;
      maybeAutoRepack();
    });

    card.querySelector('[data-action="place-one"]').addEventListener('click', () => {
      state.selectedDesignId = d.id;
      placeSingleCopyOnSheet(d);
    });

    card.querySelector('[data-action="edit"]').addEventListener('click', () => openDesignEditor(d.id));
    card.querySelector('.design-thumb').addEventListener('dblclick', () => openDesignEditor(d.id));
    card.querySelector('[data-action="clone-size"]').addEventListener('click', () => cloneDesignVariant(d));
    card.querySelector('[data-action="extract-png"]').addEventListener('click', () => exportSingleDesignPng(d));

    const splitEl = card.querySelector('[data-action="split"]');
    if (splitEl) splitEl.addEventListener('click', () => splitDesignIntoSeparateGraphics(d));

    const trimEl = card.querySelector('[data-action="toggle-trim"]');
    if (trimEl) {
      trimEl.addEventListener('click', () => {
        d.trimEnabled = !d.trimEnabled;
        refreshDesignActiveImage(d, true);
        state.dirtySincePack = true;
        updateAllUI();
        showToast(d.trimEnabled ? 'Trimmed transparent margin.' : 'Restored original margin.');
      });
    }

    const removeBgEl = card.querySelector('[data-action="remove-bg"]');
    if (removeBgEl) {
      removeBgEl.addEventListener('click', () => {
        d.bgRemovedCanvas = removeSolidBackgroundCanvas(d.origImg, 28);
        d.bgRemoved = true;
        d.trimEnabled = state.autoTrim;
        refreshDesignActiveImage(d, true);
        state.dirtySincePack = true;
        updateAllUI();
        showToast(`Removed solid background from "${d.name}" (transparent PNG ready!).`);
      });
    }

    const restoreBgEl = card.querySelector('[data-action="restore-bg"]');
    if (restoreBgEl) {
      restoreBgEl.addEventListener('click', () => {
        d.bgRemoved = false;
        refreshDesignActiveImage(d, true);
        state.dirtySincePack = true;
        updateAllUI();
        showToast('Restored original background.');
      });
    }

    card.querySelector('[data-action="remove"]').addEventListener('click', () => {
      if (d.origUrl) URL.revokeObjectURL(d.origUrl);
      state.designs = state.designs.filter(x => x.id !== d.id);
      for (let s = 0; s < state.sheets.length; s++) {
        state.sheets[s] = state.sheets[s].filter(it => it.designId !== d.id);
      }
      if (state.selectedDesignId === d.id) {
        state.selectedDesignId = state.designs[0]?.id || null;
      }
      recomputeCollisions();
      updateAllUI();
    });

    el.designList.appendChild(card);
  }
}

/* ============================================================================
 * 10. STATS, PRESETS & INSPECTOR UPDATES
 * ========================================================================== */
function updateStatsAndHeader() {
  const spec = getSheetSpec();
  const curItems = state.sheets[state.currentSheetIdx] || [];
  const totalPlaced = state.sheets.reduce((s, sh) => s + sh.length, 0);
  const requested = state.designs.reduce((s, d) => s + Math.max(0, Math.floor(d.qty || 0)), 0);
  const designMap = new Map(state.designs.map(d => [d.id, d]));

  el.sheetPxBadge.textContent = `${spec.pxW}×${spec.pxH} px`;
  el.statCounts.textContent = `${totalPlaced} / ${requested} pcs`;
  el.btnAutoPack.classList.toggle('needs-pack', state.dirtySincePack && state.designs.length > 0);

  let maxBottomPx = 0;
  let inkAreaPx = 0;
  for (const it of curItems) {
    if (it.y + it.h > maxBottomPx) maxBottomPx = it.y + it.h;
    const d = designMap.get(it.designId);
    const fillRatio = d?.hitMask?.fillRatio ?? 0.85;
    inkAreaPx += it.baseW * it.baseH * fillRatio;
  }

  const usedHIn = maxBottomPx > 0 ? Math.min(spec.hIn, (maxBottomPx + spec.marginPx) / DPI) : 0;
  const remIn = Math.max(0, spec.hIn - usedHIn);
  el.statUsedHeight.textContent = `${usedHIn.toFixed(2)}" / ${spec.hIn.toFixed(2)}"`;
  el.statRemaining.textContent = `${remIn.toFixed(2)}" (${(remIn * CM_PER_INCH).toFixed(1)} cm)`;

  const usableArea = Math.max(1, (spec.pxW - spec.marginPx * 2) * (spec.pxH - spec.marginPx * 2));
  const inkPct = Math.min(100, (inkAreaPx / usableArea) * 100);
  el.statUsage.textContent = `${inkPct.toFixed(1)}% ink`;

  const numSheets = state.sheets.length;
  el.sheetPageLabel.textContent = `Sheet ${state.currentSheetIdx + 1} / ${numSheets}`;
  el.btnPrevSheet.disabled = state.currentSheetIdx <= 0;
  el.btnNextSheet.disabled = state.currentSheetIdx >= numSheets - 1;
  el.btnExportAll.classList.toggle('hidden', numSheets <= 1);
  el.exportAllCount.textContent = String(numSheets);

  const selItems = getSelectedItems();
  const sel = selItems.length === 1 ? selItems[0] : null;
  if (sel) {
    const d = designMap.get(sel.designId);
    const wIn = (sel.baseW / DPI).toFixed(2);
    const hIn = (sel.baseH / DPI).toFixed(2);
    const xIn = (sel.x / DPI).toFixed(2);
    const yIn = (sel.y / DPI).toFixed(2);
    const effDpi = d ? Math.round(Math.min(d.natW / (sel.baseW / DPI), d.natH / (sel.baseH / DPI))) : 300;
    const collisionHtml = state.collidingUids.has(sel.uid)
      ? `<span class="overlap-warn">⚠ OVERLAP</span>`
      : '';
    el.inspectorInfo.innerHTML = `${escapeHtml(d ? d.name : 'Item')} | ${wIn}"×${hIn}" @ (${xIn}", ${yIn}") · ${sel.angle}° · ${effDpi} DPI ${sel.locked ? '📌' : ''} ${collisionHtml}`;
    el.btnSelMerge.classList.add('hidden');
    el.btnSelGroup.classList.add('hidden');
    el.btnSelAlignC.classList.add('hidden');
    el.btnSelEdit.disabled = false;
    el.btnSelRotCCW.disabled = false;
    el.btnSelRotate.disabled = false;
    el.btnSelLayerUp.disabled = false;
    el.btnSelLayerDown.disabled = false;
    el.btnSelLock.disabled = false;
    el.btnSelLock.classList.toggle('active', !!sel.locked);
    el.btnSelDup.disabled = false;
    el.btnSelDelete.disabled = false;
  } else if (selItems.length >= 2) {
    const b = getSelectionBounds(selItems);
    const isSingleGroup = areSelectedItemsSingleGroup(selItems);
    const hasAnyGroup = selItems.some(it => Boolean(it.groupId));
    const allLocked = selItems.every(it => it.locked);
    const groupTag = isSingleGroup ? ' · 🔗 Grouped' : (hasAnyGroup ? ' · Mixed Groups' : '');
    el.inspectorInfo.innerHTML = `<strong>${selItems.length} layers selected</strong>${groupTag} | ${(b.w / DPI).toFixed(2)}"×${(b.h / DPI).toFixed(2)}"`;
    el.btnSelMerge.classList.remove('hidden');
    el.btnSelGroup.classList.remove('hidden');
    el.btnSelGroup.textContent = isSingleGroup ? '🔓 Ungroup' : '🔗 Group';
    el.btnSelAlignC.classList.remove('hidden');
    el.btnSelEdit.disabled = true;
    el.btnSelRotCCW.disabled = true;
    el.btnSelRotate.disabled = true;
    el.btnSelLayerUp.disabled = false;
    el.btnSelLayerDown.disabled = false;
    el.btnSelLock.disabled = false;
    el.btnSelLock.classList.toggle('active', allLocked);
    el.btnSelDup.disabled = false;
    el.btnSelDelete.disabled = false;
  } else {
    const overlapCount = state.collidingUids.size;
    el.inspectorInfo.innerHTML = overlapCount > 0
      ? `<span class="overlap-warn">⚠ ${overlapCount} item(s) have overlapping artwork — nudge apart or re-run Auto-Pack.</span>`
      : 'Click to select · Shift+Click / Shift+Drag to multi-select · Group or Merge in Layers tab.';
    el.btnSelMerge.classList.add('hidden');
    el.btnSelGroup.classList.add('hidden');
    el.btnSelAlignC.classList.add('hidden');
    el.btnSelEdit.disabled = true;
    el.btnSelRotCCW.disabled = true;
    el.btnSelRotate.disabled = true;
    el.btnSelLayerUp.disabled = true;
    el.btnSelLayerDown.disabled = true;
    el.btnSelLock.disabled = true;
    el.btnSelLock.classList.remove('active');
    el.btnSelDup.disabled = true;
    el.btnSelDelete.disabled = true;
  }
  renderLayersList();
}

function renderSavedPresets() {
  el.savedPresetsList.innerHTML = '';
  if (state.savedPresets.length === 0) {
    el.savedPresetsList.innerHTML = '<div style="font-size:12px;color:var(--text-muted);">No custom presets saved yet.</div>';
    return;
  }
  for (const p of state.savedPresets) {
    const row = document.createElement('div');
    row.className = 'saved-preset-item';
    row.innerHTML = `
      <span style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(p.name)} (${p.w}×${p.h} ${p.unit})</span>
      <div style="display:flex;gap:4px;">
        <button class="btn btn-xs" data-act="load">Load</button>
        <button class="btn btn-xs btn-danger" data-act="del">✕</button>
      </div>
    `;
    row.querySelector('[data-act="load"]').addEventListener('click', () => {
      state.presetKey = 'custom';
      state.customW = p.w;
      state.customH = p.h;
      state.customUnit = p.unit;
      state.marginVal = p.marginVal;
      state.gapVal = p.gapVal;
      state.spacingUnit = p.spacingUnit;
      syncSheetInputs();
      saveStorage();
      updateAllUI();
      fitSheetToViewport();
      showToast(`Loaded preset "${p.name}"`);
    });
    row.querySelector('[data-act="del"]').addEventListener('click', () => {
      state.savedPresets = state.savedPresets.filter(x => x.id !== p.id);
      saveStorage();
      renderSavedPresets();
    });
    el.savedPresetsList.appendChild(row);
  }
}

function syncSheetInputs() {
  el.presetSelect.value = state.presetKey;
  el.customSizeBox.classList.toggle('hidden', state.presetKey !== 'custom');
  el.customW.value = state.customW;
  el.customH.value = state.customH;
  el.customUnit.value = state.customUnit;
  el.marginInput.value = state.marginVal;
  el.gapInput.value = state.gapVal;
  el.spacingUnit.value = state.spacingUnit;
  el.packModeSelect.value = state.packMode;
  el.btnModeTrueShape.classList.toggle('active', state.packMode === 'true-shape');
  el.btnModeBox.classList.toggle('active', state.packMode === 'box');
  el.allowDiagChk.checked = state.allowDiagonal;
  el.autoTrimChk.checked = state.autoTrim;
  el.autoRepackChk.checked = state.autoRepack;
  el.backdropSelect.value = state.backdrop;
  el.btnToggleGuides.classList.toggle('active', state.showGuides);
  el.btnToggleSnap.classList.toggle('active', state.snapEnabled);
  el.exportMirrorChk.checked = state.exportMirror;
  el.exportTrimRollChk.checked = state.exportTrimRoll;
}

function updateAllUI() {
  renderDesignsList();
  updateStatsAndHeader();
  renderPreview();
}

/* ============================================================================
 * 12. EVENT WIRING & KEYBOARD SHORTCUTS
 * ========================================================================== */
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    document.getElementById('tab-designs').classList.toggle('hidden', tab !== 'designs');
    document.getElementById('tab-layers').classList.toggle('hidden', tab !== 'layers');
    document.getElementById('tab-sheet').classList.toggle('hidden', tab !== 'sheet');
    if (tab === 'layers') renderLayersList();
  });
});

document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mobile-nav-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const v = btn.dataset.mobileView;
    if (v === 'canvas') {
      el.sidebar.classList.remove('mobile-open');
      el.stageWrap.classList.remove('mobile-hidden');
      setTimeout(fitSheetToViewport, 30);
    } else {
      el.sidebar.classList.add('mobile-open');
      el.stageWrap.classList.add('mobile-hidden');
      document.querySelector(`.tab-btn[data-tab="${v}"]`)?.click();
    }
  });
});

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.theme);
  el.btnTheme.textContent = state.theme === 'dark' ? '☀️' : '🌙';
}
el.btnTheme.addEventListener('click', () => {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  saveStorage();
  renderPreview();
});

// Upload dropzone + full-window drag & drop + clipboard paste
el.dropzone.addEventListener('click', () => el.fileInput.click());
el.dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    el.fileInput.click();
  }
});
el.fileInput.addEventListener('change', (e) => {
  if (e.target.files?.length) handleFiles(e.target.files);
  e.target.value = '';
});

let dragCounter = 0;
window.addEventListener('dragenter', (e) => {
  if (e.dataTransfer?.types?.includes('Files')) {
    e.preventDefault();
    dragCounter++;
    el.dropOverlay.classList.remove('hidden');
  }
});
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
});
window.addEventListener('dragleave', (e) => {
  if (e.dataTransfer?.types?.includes('Files')) {
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) el.dropOverlay.classList.add('hidden');
  }
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragCounter = 0;
  el.dropOverlay.classList.add('hidden');
  if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
});

window.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items;
  const files = [];
  if (items) {
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
  }

  if (ed.isOpen) {
    if (files.length > 0) {
      e.preventDefault();
      const url = URL.createObjectURL(files[0]);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        editorPaste(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        editorPaste();
      };
      img.src = url;
    } else if (appClipboard.canvas) {
      e.preventDefault();
      editorPaste();
    }
    return;
  }

  if (files.length > 0) {
    e.preventDefault();
    handleFiles(files);
    return;
  }

  // Internal clipboard fallback on main sheet
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  if (sheetClipboard.items && sheetClipboard.items.length > 0) {
    const valid = sheetClipboard.items.filter(it => state.designs.some(x => x.id === it.designId));
    if (valid.length > 0) {
      e.preventDefault();
      pushUndo();
      const spec = getSheetSpec();
      const curItems = state.sheets[state.currentSheetIdx] || [];
      const b = getSelectionBounds(valid);
      const offset = Math.max(40, spec.gapPx);
      const dx = Math.min(offset, Math.max(0, spec.pxW - (b.x + b.w)));
      const dy = Math.min(offset, Math.max(0, spec.pxH - (b.y + b.h)));
      const groupMap = new Map();
      const newUids = [];
      for (const src of valid) {
        let gid = null;
        if (src.groupId) {
          if (!groupMap.has(src.groupId)) groupMap.set(src.groupId, nextUid('grp'));
          gid = groupMap.get(src.groupId);
        }
        const copy = {
          ...src,
          uid: nextUid('item'),
          locked: false,
          groupId: gid,
          x: Math.max(0, Math.min(spec.pxW - src.w, src.x + dx)),
          y: Math.max(0, Math.min(spec.pxH - src.h, src.y + dy))
        };
        curItems.push(copy);
        newUids.push(copy.uid);
      }
      setSelection(newUids);
      recomputeCollisions();
      updateStatsAndHeader();
      renderPreview();
      showToast(newUids.length === 1 ? 'Pasted layer onto sheet.' : `Pasted ${newUids.length} layers onto sheet.`);
      return;
    }
  }
  if (appClipboard.canvas) {
    e.preventDefault();
    const baseName = (appClipboard.sourceName || 'clip').replace(/\.[^.]+$/, '');
    const created = createDesignFromCanvas(cloneCanvas(appClipboard.canvas), `${baseName}-paste.png`, appClipboard.effDpi, true);
    updateAllUI();
    placeSingleCopyOnSheet(created);
    showToast(`Pasted clipboard as "${created.name}" on sheet.`);
  }
});

// Maximize Space popover menu
el.btnFillMenu.addEventListener('click', (e) => {
  e.stopPropagation();
  el.fillMenuPopover.classList.toggle('hidden');
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.menu-wrap')) el.fillMenuPopover.classList.add('hidden');
});
el.fillMenuPopover.querySelectorAll('[data-fill-mode]').forEach(btn => {
  btn.addEventListener('click', () => {
    el.fillMenuPopover.classList.add('hidden');
    const mode = btn.dataset.fillMode;
    if (mode === 'smart') {
      const fillers = state.designs.filter(d => d.isFiller);
      fillGapsWithDesigns(fillers.length ? fillers : state.designs, 'filler designs');
    } else if (mode === 'selected') {
      let target = state.designs.find(d => d.id === state.selectedDesignId);
      if (!target && state.selectedItemUid) {
        const cur = (state.sheets[state.currentSheetIdx] || []).find(it => it.uid === state.selectedItemUid);
        if (cur) target = state.designs.find(d => d.id === cur.designId);
      }
      if (!target) target = state.designs[0];
      if (!target) { showToast('Upload a design first.'); return; }
      fillGapsWithDesigns([target], `"${target.name}"`);
    } else if (mode === 'repeat') {
      repeatWholeSetToFillSheet();
    } else if (mode === 'trim-roll') {
      trimSheetHeightToContent();
    }
  });
});

function setDesignUnit(u) {
  state.designUnit = u;
  el.unitInBtn.classList.toggle('active', u === 'in');
  el.unitCmBtn.classList.toggle('active', u === 'cm');
  saveStorage();
  renderDesignsList();
}
el.unitInBtn.addEventListener('click', () => setDesignUnit('in'));
el.unitCmBtn.addEventListener('click', () => setDesignUnit('cm'));

function setPackMode(mode) {
  state.packMode = mode;
  el.packModeSelect.value = mode;
  el.btnModeTrueShape.classList.toggle('active', mode === 'true-shape');
  el.btnModeBox.classList.toggle('active', mode === 'box');
  saveStorage();
  if (state.designs.length > 0 && state.sheets.some(sh => sh.length > 0)) {
    autoPackAll();
  }
}
el.btnModeTrueShape.addEventListener('click', () => setPackMode('true-shape'));
el.btnModeBox.addEventListener('click', () => setPackMode('box'));
el.packModeSelect.addEventListener('change', () => setPackMode(el.packModeSelect.value));

el.allowDiagChk.addEventListener('change', () => {
  state.allowDiagonal = el.allowDiagChk.checked;
  saveStorage();
});
el.autoTrimChk.addEventListener('change', () => {
  state.autoTrim = el.autoTrimChk.checked;
  saveStorage();
});
el.autoRepackChk.addEventListener('change', () => {
  state.autoRepack = el.autoRepackChk.checked;
  saveStorage();
});

el.backdropSelect.addEventListener('change', () => {
  state.backdrop = el.backdropSelect.value;
  saveStorage();
  renderPreview();
});

el.presetSelect.addEventListener('change', () => {
  state.presetKey = el.presetSelect.value;
  el.customSizeBox.classList.toggle('hidden', state.presetKey !== 'custom');
  saveStorage();
  updateAllUI();
  fitSheetToViewport();
});

function onCustomDimChange() {
  state.customW = Math.max(1, Number(el.customW.value) || 1);
  state.customH = Math.max(1, Number(el.customH.value) || 1);
  state.customUnit = el.customUnit.value;
  saveStorage();
  updateAllUI();
  fitSheetToViewport();
}
el.customW.addEventListener('change', onCustomDimChange);
el.customH.addEventListener('change', onCustomDimChange);
el.customUnit.addEventListener('change', onCustomDimChange);

function onSpacingChange() {
  state.marginVal = Math.max(0, Number(el.marginInput.value) || 0);
  state.gapVal = Math.max(0, Number(el.gapInput.value) || 0);
  state.spacingUnit = el.spacingUnit.value;
  saveStorage();
  updateAllUI();
}
el.marginInput.addEventListener('change', onSpacingChange);
el.gapInput.addEventListener('change', onSpacingChange);
el.spacingUnit.addEventListener('change', onSpacingChange);

el.exportMirrorChk.addEventListener('change', () => { state.exportMirror = el.exportMirrorChk.checked; saveStorage(); });
el.exportTrimRollChk.addEventListener('change', () => { state.exportTrimRoll = el.exportTrimRollChk.checked; saveStorage(); });

el.btnSavePreset.addEventListener('click', () => {
  const name = el.savePresetName.value.trim();
  if (!name) { showToast('Enter a preset name first.'); return; }
  const spec = getSheetSpec();
  state.savedPresets.push({
    id: nextUid('pre'),
    name,
    w: state.presetKey === 'custom' ? state.customW : Number(spec.wIn.toFixed(2)),
    h: state.presetKey === 'custom' ? state.customH : Number(spec.hIn.toFixed(2)),
    unit: state.presetKey === 'custom' ? state.customUnit : 'in',
    marginVal: state.marginVal,
    gapVal: state.gapVal,
    spacingUnit: state.spacingUnit
  });
  el.savePresetName.value = '';
  saveStorage();
  renderSavedPresets();
  showToast(`Saved preset "${name}"`);
});

el.btnAutoPack.addEventListener('click', () => autoPackAll());
el.btnExportCurrent.addEventListener('click', () => exportSheets([state.currentSheetIdx]));
el.btnExportAll.addEventListener('click', () => exportSheets(state.sheets.map((_, i) => i)));

el.btnPrevSheet.addEventListener('click', () => {
  if (state.currentSheetIdx > 0) {
    state.currentSheetIdx--;
    clearSelection();
    recomputeCollisions();
    updateAllUI();
  }
});
el.btnNextSheet.addEventListener('click', () => {
  if (state.currentSheetIdx < state.sheets.length - 1) {
    state.currentSheetIdx++;
    clearSelection();
    recomputeCollisions();
    updateAllUI();
  }
});

el.btnToggleGuides.addEventListener('click', () => {
  state.showGuides = !state.showGuides;
  el.btnToggleGuides.classList.toggle('active', state.showGuides);
  saveStorage();
  renderPreview();
});
el.btnToggleSnap.addEventListener('click', () => {
  state.snapEnabled = !state.snapEnabled;
  el.btnToggleSnap.classList.toggle('active', state.snapEnabled);
  saveStorage();
});
el.btnToggleMirror.addEventListener('click', () => {
  state.mirrorPreview = !state.mirrorPreview;
  el.btnToggleMirror.classList.toggle('active', state.mirrorPreview);
  renderPreview();
});

el.btnUndo.addEventListener('click', performUndo);
el.btnRedo.addEventListener('click', performRedo);

el.btnClearSheet.addEventListener('click', () => {
  const cur = state.sheets[state.currentSheetIdx] || [];
  if (cur.length === 0) return;
  pushUndo();
  state.sheets[state.currentSheetIdx] = [];
  clearSelection();
  recomputeCollisions();
  updateAllUI();
  showToast('Cleared sheet (Ctrl/Cmd+Z to undo).');
});

el.btnZoomIn.addEventListener('click', () => zoomBy(1.25));
el.btnZoomOut.addEventListener('click', () => zoomBy(0.8));
el.btnZoomFit.addEventListener('click', fitSheetToViewport);

function rotateSelectedBy(deltaDeg) {
  const items = state.sheets[state.currentSheetIdx] || [];
  const it = items.find(x => x.uid === state.selectedItemUid);
  if (!it) return;
  pushUndo();
  const spec = getSheetSpec();
  const cx = it.x + it.w / 2;
  const cy = it.y + it.h / 2;
  const nextAngle = normalizeAngle((it.angle || 0) + deltaDeg);
  const aabb = rotatedAABB(it.baseW, it.baseH, nextAngle);
  it.angle = nextAngle;
  it.w = aabb.w;
  it.h = aabb.h;
  it.x = Math.max(0, Math.min(spec.pxW - it.w, Math.round(cx - it.w / 2)));
  it.y = Math.max(0, Math.min(spec.pxH - it.h, Math.round(cy - it.h / 2)));
  recomputeCollisions();
  updateStatsAndHeader();
  renderPreview();
}

el.btnLayerSelectAll.addEventListener('click', () => {
  const curItems = state.sheets[state.currentSheetIdx] || [];
  setSelection(curItems.map(it => it.uid));
  updateStatsAndHeader();
  renderPreview();
});
el.btnLayerSelectNone.addEventListener('click', () => {
  clearSelection();
  updateStatsAndHeader();
  renderPreview();
});
el.btnLayerAlignC.addEventListener('click', alignSelectedCenterH);
el.btnLayerGroup.addEventListener('click', groupSelectedItems);
el.btnLayerUngroup.addEventListener('click', ungroupSelectedItems);
el.btnLayerMerge.addEventListener('click', mergeSelectedItemsToDesign);

el.btnSelMerge.addEventListener('click', mergeSelectedItemsToDesign);
el.btnSelGroup.addEventListener('click', () => {
  const selItems = getSelectedItems();
  if (areSelectedItemsSingleGroup(selItems)) ungroupSelectedItems();
  else groupSelectedItems();
});
el.btnSelAlignC.addEventListener('click', alignSelectedCenterH);
el.btnSelLayerUp.addEventListener('click', () => moveSelectedLayers(1));
el.btnSelLayerDown.addEventListener('click', () => moveSelectedLayers(-1));

el.btnSelEdit.addEventListener('click', () => {
  const selItems = getSelectedItems();
  if (selItems.length !== 1) return;
  openDesignEditor(selItems[0].designId);
});

el.btnSelRotCCW.addEventListener('click', () => rotateSelectedBy(-90));
el.btnSelRotate.addEventListener('click', () => rotateSelectedBy(90));

el.btnSelLock.addEventListener('click', () => {
  const selItems = getSelectedItems();
  if (selItems.length === 0) return;
  pushUndo();
  const targetLock = !selItems.every(it => it.locked);
  for (const it of selItems) it.locked = targetLock;
  updateStatsAndHeader();
  renderPreview();
  showToast(targetLock ? `Pinned ${selItems.length} item(s) — Auto-Pack will nest around them.` : `Unpinned ${selItems.length} item(s).`);
});

el.btnSelDup.addEventListener('click', () => {
  const selItems = getSelectedItems();
  if (selItems.length === 0) return;
  const curItems = state.sheets[state.currentSheetIdx] || [];
  pushUndo();
  const spec = getSheetSpec();
  const b = getSelectionBounds(selItems);
  const offset = Math.max(40, spec.gapPx);
  const dx = Math.min(offset, Math.max(0, spec.pxW - (b.x + b.w)));
  const dy = Math.min(offset, Math.max(0, spec.pxH - (b.y + b.h)));
  const groupMap = new Map();
  const newUids = [];
  for (const it of selItems) {
    let gid = null;
    if (it.groupId) {
      if (!groupMap.has(it.groupId)) groupMap.set(it.groupId, nextUid('grp'));
      gid = groupMap.get(it.groupId);
    }
    const copy = {
      ...it,
      uid: nextUid('item'),
      locked: false,
      groupId: gid,
      x: Math.max(0, Math.min(spec.pxW - it.w, it.x + dx)),
      y: Math.max(0, Math.min(spec.pxH - it.h, it.y + dy))
    };
    curItems.push(copy);
    newUids.push(copy.uid);
  }
  setSelection(newUids);
  recomputeCollisions();
  updateStatsAndHeader();
  renderPreview();
});

el.btnSelDelete.addEventListener('click', () => {
  const selItems = getSelectedItems();
  if (selItems.length === 0) return;
  const delSet = new Set(selItems.map(it => it.uid));
  pushUndo();
  state.sheets[state.currentSheetIdx] = (state.sheets[state.currentSheetIdx] || []).filter(x => !delSet.has(x.uid));
  clearSelection();
  recomputeCollisions();
  updateStatsAndHeader();
  renderPreview();
});

window.addEventListener('keydown', (e) => {
  if (ed.isOpen) {
    handleEditorKeydown(e);
    return;
  }
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;

  const k = e.key.toLowerCase();
  const mod = e.metaKey || e.ctrlKey;

  // Global shortcuts
  if (mod && k === 'a') {
    const curItems = state.sheets[state.currentSheetIdx] || [];
    if (curItems.length > 0) {
      e.preventDefault();
      setSelection(curItems.map(it => it.uid));
      updateStatsAndHeader();
      renderPreview();
    }
    return;
  }
  if (mod && k === 'g') {
    e.preventDefault();
    if (e.shiftKey) ungroupSelectedItems();
    else groupSelectedItems();
    return;
  }
  if (e.key === 'Escape' && state.selectedItemUids.size > 0) {
    e.preventDefault();
    clearSelection();
    updateStatsAndHeader();
    renderPreview();
    return;
  }
  if (mod && k === 'c' && state.selectedItemUids.size > 0) {
    const selItems = getSelectedItems();
    if (selItems.length > 0) {
      e.preventDefault();
      sheetClipboard.items = selItems.map(it => ({ ...it }));
      if (selItems.length === 1) {
        const d = state.designs.find(x => x.id === selItems[0].designId);
        if (d) {
          appClipboard.canvas = cloneCanvas(d.img);
          appClipboard.sourceName = d.name;
          appClipboard.effDpi = d.natW / Math.max(0.1, d.wIn);
        }
        showToast(`Copied layer — press Ctrl/Cmd+V to paste.`);
      } else {
        showToast(`Copied ${selItems.length} layers — press Ctrl/Cmd+V to paste.`);
      }
      return;
    }
  }
  if (mod && k === 'z') {
    e.preventDefault();
    if (e.shiftKey) performRedo();
    else performUndo();
    return;
  }
  if (mod && k === 'y') {
    e.preventDefault();
    performRedo();
    return;
  }
  if (e.key === '0') {
    e.preventDefault();
    fitSheetToViewport();
    return;
  }

  const selItems = getSelectedItems();
  if (selItems.length === 0) return;
  const spec = getSheetSpec();
  const step = e.shiftKey ? 75 : 15;

  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    el.btnSelDelete.click();
  } else if (k === 'r' && selItems.length === 1) {
    e.preventDefault();
    rotateSelectedBy(e.shiftKey ? -90 : 90);
  } else if (k === 'd') {
    e.preventDefault();
    el.btnSelDup.click();
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    const sign = state.mirrorPreview ? 1 : -1;
    for (const it of selItems) it.x = Math.max(0, Math.min(spec.pxW - it.w, it.x + sign * step));
    recomputeCollisions();
    updateStatsAndHeader();
    renderPreview();
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    const sign = state.mirrorPreview ? -1 : 1;
    for (const it of selItems) it.x = Math.max(0, Math.min(spec.pxW - it.w, it.x + sign * step));
    recomputeCollisions();
    updateStatsAndHeader();
    renderPreview();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    for (const it of selItems) it.y = Math.max(0, it.y - step);
    recomputeCollisions();
    updateStatsAndHeader();
    renderPreview();
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    for (const it of selItems) it.y = Math.min(spec.pxH - it.h, it.y + step);
    recomputeCollisions();
    updateStatsAndHeader();
    renderPreview();
  }
});

window.addEventListener('resize', () => fitSheetToViewport());

// Expose minimal read-only inspection API for automated verification
window.__LAYOUT_STUDIO__ = {
  getState: () => state,
  getSheetSpec,
  autoPackAll,
  repeatWholeSetToFillSheet,
  fillGapsWithDesigns,
  renderSheetToPngBlob,
  inject300DpiMetadata,
  splitDesignIntoSeparateGraphics,
  trimSheetHeightToContent,
  recomputeCollisions,
  openDesignEditor,
  closeDesignEditor,
  switchEditorDesign,
  getEditorState: () => ed,
  getAppClipboard: () => appClipboard,
  setEditorTool,
  editorCopy,
  editorPaste,
  editorClearSelectionPixels,
  editorKeepSelectionOnly,
  editorExtractSelectionAsNew,
  applyEditorCrop,
  saveCropAsNewDesign,
  floatAlignCenterH,
  floatPlaceBelow,
  floatPlaceAbove,
  commitFloatingLayer,
  edMagicEraseAt,
  edTransformRotate,
  edTransformFlip,
  edAutoTrim,
  edAddPadding,
  edUndo,
  edRedo,
  edSaveChanges,
  edSaveAsNew,
  setSelection,
  toggleSelection,
  clearSelection,
  getSelectedItems,
  moveSelectedLayers,
  moveLayerItem,
  groupSelectedItems,
  ungroupSelectedItems,
  alignSelectedCenterH,
  mergeSelectedItemsToDesign
};


registerUiHooks({
  updateAllUI,
  updateStatsAndHeader,
  renderPreview,
  fitSheetToViewport,
  syncSheetInputs,
  recomputeCollisions,
  renderDesignsList,
  renderLayersList,
});

initCanvasStage();
initArtEditor();

/* ============================================================================
 * 13. INITIALIZATION
 * ========================================================================== */
loadStorage();
applyTheme();
syncSheetInputs();
setDesignUnit(state.designUnit);
renderSavedPresets();
updateUndoButtons();
updateAllUI();
requestAnimationFrame(() => fitSheetToViewport());
