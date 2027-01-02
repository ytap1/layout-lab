import fs from 'node:fs';
import { test, expect, uploadPngFiles, sheetToClient } from './fixtures.mjs';
import { createSolidShapePng, parsePngBuffer } from '../helpers/png-fixtures.mjs';

test('loads all ES modules cleanly, auto-packs, resizes live from sidebar, renders Retina sharp, and exports 300 DPI RGBA PNG', async ({ app }) => {
  // 1. Upload transparent PNG (600x800 -> solid centered rectangle)
  await uploadPngFiles(app, [
    { name: 'resize_test.png', buffer: createSolidShapePng(600, 800, [245, 158, 11]) },
  ]);
  await expect(app.locator('#designCountBadge')).toHaveText('1');
  await expect(app.locator('#statCounts')).toHaveText('1 / 1 pcs');

  // 2. Select item on canvas & capture initial size
  const initialItem = await app.evaluate(() => {
    const st = window.__LAYOUT_STUDIO__.getState();
    return st.sheets[0][0];
  });
  const clickPt = await sheetToClient(app, initialItem.x + initialItem.w / 2, initialItem.y + initialItem.h / 2);
  await app.mouse.click(clickPt.x, clickPt.y);
  await expect(app.locator('#btnSelEdit')).toBeEnabled();
  const initialHIn = (initialItem.baseH / 300).toFixed(2);
  await expect(app.locator('#inspectorInfo')).toContainText(`${initialHIn}"`);

  // 3. Regression seam: changing Height (in) in sidebar MUST resize placed canvas item live
  const heightInput = app.locator('.design-card [data-field="h"]').first();
  await heightInput.fill('2.50');
  await heightInput.press('Enter');
  await expect(app.locator('#inspectorInfo')).toContainText('×2.50"');

  // Quick size chip ("2\"") must update canvas immediately
  await app.locator('.design-card .size-chip', { hasText: '2"' }).first().click();
  await expect(app.locator('#inspectorInfo')).toContainText('2.00"×');

  // Undo reverts placed item back to 2.50" height
  await app.locator('#btnUndo').click();
  await expect(app.locator('#inspectorInfo')).toContainText('×2.50"');

  // 4. Retina sharpness invariant: zoomed #previewCanvas backing resolution matches viewport * dpr
  for (let i = 0; i < 12; i++) {
    await app.locator('#btnZoomIn').click();
  }
  const sharpness = await app.evaluate(() => {
    const vp = document.getElementById('viewport').getBoundingClientRect();
    const cv = document.getElementById('previewCanvas');
    const st = window.__LAYOUT_STUDIO__.getState();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    return {
      zoom: st.zoom,
      expectedW: Math.floor(Math.floor(vp.width) * dpr),
      actualW: cv.width,
      expectedH: Math.floor(Math.floor(vp.height) * dpr),
      actualH: cv.height,
    };
  });
  expect(sharpness.zoom).toBeGreaterThan(0.35);
  expect(Math.abs(sharpness.actualW - sharpness.expectedW)).toBeLessThanOrEqual(2);
  expect(Math.abs(sharpness.actualH - sharpness.expectedH)).toBeLessThanOrEqual(2);

  // Fit & verify Mirror toggle hit-testing works
  await app.locator('#btnZoomFit').click();
  await app.locator('#btnToggleMirror').click();
  const mirroredItem = await app.evaluate(() => window.__LAYOUT_STUDIO__.getState().sheets[0][0]);
  const mPt = await sheetToClient(app, mirroredItem.x + mirroredItem.w / 2, mirroredItem.y + mirroredItem.h / 2);
  await app.mouse.click(mPt.x, mPt.y);
  await expect(app.locator('#btnSelEdit')).toBeEnabled();
  await app.locator('#btnToggleMirror').click();

  // 5. Export PNG invariant: 6600x11700, 8-bit RGBA (colorType 6), exact 300 DPI pHYs, transparent corner
  const downloadPromise = app.waitForEvent('download');
  await app.locator('#btnExportCurrent').click();
  const download = await downloadPromise;
  const tmpPath = await download.path();
  const buf = fs.readFileSync(tmpPath);
  const parsed = await parsePngBuffer(buf);

  expect(parsed.width).toBe(6600);
  expect(parsed.height).toBe(11700);
  expect(parsed.bitDepth).toBe(8);
  expect(parsed.colorType).toBe(6);
  expect(parsed.physCount).toBe(1);
  expect(parsed.phys).toEqual({ ppuX: 11811, ppuY: 11811, unit: 1 });
  expect(parsed.topLeftRgba).toEqual([0, 0, 0, 0]);
});
