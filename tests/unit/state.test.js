import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DPI,
  toInches,
  fromInches,
  toPixels,
  normalizeAngle,
  rotatedAABB,
  state,
  history,
  getSheetSpec,
  createPlacedItem,
  setSelection,
  toggleSelection,
  clearSelection,
  getSelectedItems,
  getSelectionBounds,
  areSelectedItemsSingleGroup,
  pushUndo,
  performUndo,
  performRedo,
} from '../../js/state.js';

function resetState() {
  state.presetKey = 'std_1m';
  state.customW = 22;
  state.customH = 39;
  state.customUnit = 'in';
  state.marginVal = 0.25;
  state.gapVal = 0.15;
  state.spacingUnit = 'in';
  state.sheets = [[]];
  state.currentSheetIdx = 0;
  state.selectedItemUid = null;
  state.selectedItemUids = new Set();
  history.undo.length = 0;
  history.redo.length = 0;
}

test('unit conversions round-trip accurately at 300 DPI', () => {
  assert.equal(toInches(10, 'in'), 10);
  assert.ok(Math.abs(toInches(2.54, 'cm') - 1) < 1e-9);
  assert.ok(Math.abs(toInches(25.4, 'mm') - 1) < 1e-9);
  assert.ok(Math.abs(fromInches(1, 'cm') - 2.54) < 1e-9);
  assert.ok(Math.abs(fromInches(1, 'mm') - 25.4) < 1e-9);
  assert.equal(toPixels(1, 'in'), DPI);
  assert.equal(toPixels(22, 'in'), 6600);
  assert.equal(toPixels(210, 'mm'), 2480);
});

test('normalizeAngle and rotatedAABB handle cardinal and diagonal angles', () => {
  assert.equal(normalizeAngle(0), 0);
  assert.equal(normalizeAngle(-90), 270);
  assert.equal(normalizeAngle(450), 90);
  assert.equal(normalizeAngle(360), 0);

  assert.deepEqual(rotatedAABB(300, 600, 0), { w: 300, h: 600 });
  assert.deepEqual(rotatedAABB(300, 600, 180), { w: 300, h: 600 });
  assert.deepEqual(rotatedAABB(300, 600, 90), { w: 600, h: 300 });
  assert.deepEqual(rotatedAABB(300, 600, 270), { w: 600, h: 300 });

  const diag = rotatedAABB(100, 100, 45);
  assert.equal(diag.w, 141);
  assert.equal(diag.h, 141);
});

test('getSheetSpec computes builtin presets, custom dimensions, and clamps margin', () => {
  resetState();
  const std = getSheetSpec();
  assert.equal(std.pxW, 6600);
  assert.equal(std.pxH, 11700);
  assert.equal(std.marginPx, 75);
  assert.equal(std.gapPx, 45);

  state.presetKey = 'custom';
  state.customW = 2;
  state.customH = 3;
  state.customUnit = 'in';
  state.marginVal = 10; // exceeds 1/3 of sheet width -> clamped
  const custom = getSheetSpec();
  assert.equal(custom.pxW, 600);
  assert.equal(custom.pxH, 900);
  assert.equal(custom.marginPx, 200);
});

test('selection and group helpers expand groups and compute union bounds', () => {
  resetState();
  const a = createPlacedItem('d1', 100, 100, 200, 150, 0, false, 'grp_1');
  const b = createPlacedItem('d2', 120, 270, 240, 80, 0, false, 'grp_1');
  const c = createPlacedItem('d3', 500, 100, 100, 100, 0, false, null);
  state.sheets = [[a, b, c]];

  setSelection([a.uid]);
  assert.equal(state.selectedItemUids.size, 2);
  assert.ok(state.selectedItemUids.has(a.uid));
  assert.ok(state.selectedItemUids.has(b.uid));
  assert.ok(areSelectedItemsSingleGroup(getSelectedItems()));

  const bounds = getSelectionBounds(getSelectedItems());
  assert.deepEqual(bounds, { x: 100, y: 100, w: 260, h: 250 });

  toggleSelection(c.uid);
  assert.equal(state.selectedItemUids.size, 3);
  assert.equal(areSelectedItemsSingleGroup(getSelectedItems()), false);

  toggleSelection(a.uid);
  assert.equal(state.selectedItemUids.size, 1);
  assert.ok(state.selectedItemUids.has(c.uid));

  clearSelection();
  assert.equal(state.selectedItemUids.size, 0);
  assert.equal(state.selectedItemUid, null);
});

test('pushUndo / performUndo / performRedo isolate snapshots cleanly', () => {
  resetState();
  const item = createPlacedItem('d1', 50, 60, 300, 300, 0, false);
  state.sheets = [[item]];
  setSelection([item.uid]);

  pushUndo();
  state.sheets[0][0].x = 400;
  state.sheets[0][0].baseW = 600;

  performUndo();
  assert.equal(state.sheets[0][0].x, 50);
  assert.equal(state.sheets[0][0].baseW, 300);
  assert.ok(state.selectedItemUids.has(item.uid));

  performRedo();
  assert.equal(state.sheets[0][0].x, 400);
  assert.equal(state.sheets[0][0].baseW, 600);
});
