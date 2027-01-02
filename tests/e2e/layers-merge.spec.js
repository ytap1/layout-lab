import { test, expect, uploadPngFiles, sheetToClient } from './fixtures.mjs';
import { createEmblemAndTextPng, createSolidShapePng } from '../helpers/png-fixtures.mjs';

test('Layers tab supports Z-order, Group/Dup/Ungroup, Merge to 1 Design, live resize after Merge, and Auto-Pack', async ({ app }) => {
  await uploadPngFiles(app, [
    { name: 'emblem.png', buffer: createSolidShapePng(450, 450, [249, 115, 22]) },
    { name: 'wordmark.png', buffer: createEmblemAndTextPng(500, 200) },
  ]);
  await expect(app.locator('#designCountBadge')).toHaveText('2');
  await expect(app.locator('#layerCountBadge')).toHaveText('2');

  // Open Layers tab & test Z-order swap
  await app.locator('.tab-btn[data-tab="layers"]').click();
  const topBefore = await app.locator('#layerList .layer-name').first().textContent();
  await app.locator('#layerList [data-layer-act="down"]').first().click();
  const topAfter = await app.locator('#layerList .layer-name').first().textContent();
  expect(topAfter).not.toBe(topBefore);

  // Select All, Center H, Group
  await app.locator('#btnLayerSelectAll').click();
  await expect(app.locator('#btnSelMerge')).toBeVisible();
  await expect(app.locator('#btnSelGroup')).toBeVisible();
  await app.locator('#btnLayerAlignC').click();
  await app.locator('#btnLayerGroup').click();
  await expect(app.locator('#layerList .layer-group-pill')).toHaveCount(2);
  await expect(app.locator('#btnSelGroup')).toContainText('Ungroup');

  // Rigid group drag moves BOTH members together by the same delta
  const beforeMove = await app.evaluate(() =>
    window.__LAYOUT_STUDIO__.getState().sheets[0].map((it) => ({ uid: it.uid, x: it.x, y: it.y }))
  );
  const firstItem = await app.evaluate(() => window.__LAYOUT_STUDIO__.getState().sheets[0][0]);
  const dragStart = await sheetToClient(app, firstItem.x + firstItem.w / 2, firstItem.y + firstItem.h / 2);
  await app.mouse.move(dragStart.x, dragStart.y);
  await app.mouse.down();
  await app.mouse.move(dragStart.x + 50, dragStart.y + 40, { steps: 6 });
  await app.mouse.up();
  const afterMove = await app.evaluate(() =>
    window.__LAYOUT_STUDIO__.getState().sheets[0].map((it) => ({ uid: it.uid, x: it.x, y: it.y }))
  );
  const dx0 = afterMove[0].x - beforeMove[0].x;
  const dx1 = afterMove[1].x - beforeMove[1].x;
  const dy0 = afterMove[0].y - beforeMove[0].y;
  const dy1 = afterMove[1].y - beforeMove[1].y;
  expect(Math.abs(dx0)).toBeGreaterThan(20);
  expect(Math.abs(dx0 - dx1)).toBeLessThanOrEqual(1);
  expect(Math.abs(dy0 - dy1)).toBeLessThanOrEqual(1);

  // Dup creates independent second group (Layers 2 -> 4), Undo reverts to 2
  await app.locator('#btnSelDup').click();
  await expect(app.locator('#layerCountBadge')).toHaveText('4');
  await app.locator('#btnUndo').click();
  await expect(app.locator('#layerCountBadge')).toHaveText('2');

  // Ungroup clears pills
  await app.locator('#btnLayerSelectAll').click();
  await app.locator('#btnLayerUngroup').click();
  await expect(app.locator('#layerList .layer-group-pill')).toHaveCount(0);

  // Merge to 1 Design -> switches to Designs tab with Combined-1.png
  await app.locator('#btnLayerSelectAll').click();
  await app.locator('#btnLayerMerge').click();
  await expect(app.locator('#designCountBadge')).toHaveText('3');
  await expect(app.locator('#layerCountBadge')).toHaveText('1');
  const combinedCard = app.locator('.design-card', { hasText: 'Combined-1.png' });
  await expect(combinedCard).toBeVisible();

  // Critical seam: resize merged Combined-1.png to Height = 2.50" in sidebar -> canvas MUST update live!
  const hInput = combinedCard.locator('[data-field="h"]');
  await hInput.fill('2.50');
  await hInput.press('Enter');
  await expect(app.locator('#inspectorInfo')).toContainText('Combined-1.png');
  await expect(app.locator('#inspectorInfo')).toContainText('×2.50"');

  // Set Copy Qty to 4 and Auto-Pack
  const qtyInput = combinedCard.locator('[data-field="qty"]');
  await qtyInput.fill('4');
  await qtyInput.press('Enter');
  await app.locator('#btnAutoPack').click();
  await expect(app.locator('#statCounts')).toHaveText('4 / 4 pcs');
  await expect(app.locator('#layerCountBadge')).toHaveText('4');

  // Undo & Redo work cleanly
  await app.locator('#btnUndo').click();
  await expect(app.locator('#layerCountBadge')).toHaveText('1');
  await app.locator('#btnRedo').click();
  await expect(app.locator('#layerCountBadge')).toHaveText('4');
});
