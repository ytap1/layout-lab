import { test, expect, uploadPngFiles, editorToClient } from './fixtures.mjs';
import { createEmblemAndTextPng, createEmblemWithNoisePng } from '../helpers/png-fixtures.mjs';

test('Quick Art Editor supports drag-select, copy, extract, cross-design paste with auto-expand, magic erase, crop & save', async ({ app }) => {
  await uploadPngFiles(app, [
    { name: 'logo_good_text.png', buffer: createEmblemAndTextPng(400, 480) },
    { name: 'logo_bad_text.png', buffer: createEmblemWithNoisePng(400, 480) },
  ]);
  await expect(app.locator('#designCountBadge')).toHaveText('2');

  // Open editor on first image & wait for fitted transform
  await app.locator('.design-card [data-action="edit"]').first().click();
  await expect(app.locator('#editorModal')).toBeVisible();
  await expect(app.locator('#edClipboardBadge')).toHaveText('Clipboard empty');
  await app.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  // Get actual workCanvas bounds so drag-select targets ONLY bottom text bar
  const imgDims = await app.evaluate(() => {
    const ed = window.__LAYOUT_STUDIO__.getEditorState();
    return { w: ed.workCanvas.width, h: ed.workCanvas.height };
  });

  // Real pointer drag across bottom ~28% text region
  const startPt = await editorToClient(app, 4, Math.round(imgDims.h * 0.72));
  const endPt = await editorToClient(app, imgDims.w - 4, imgDims.h - 2);
  await app.mouse.move(startPt.x, startPt.y);
  await app.mouse.down();
  await app.mouse.move(endPt.x, endPt.y, { steps: 8 });
  await app.mouse.up();

  // Regression guard: selection MUST cover only bottom band (catches edStartPan ReferenceError!)
  await expect(app.locator('#edSelBadge')).toBeVisible();
  const selDims = await app.evaluate(() => window.__LAYOUT_STUDIO__.getEditorState().selection);
  expect(selDims.h).toBeGreaterThan(30);
  expect(selDims.h).toBeLessThan(Math.round(imgDims.h * 0.45));

  // Copy & Extract as New Design
  await app.locator('#edBtnCopy').click();
  await expect(app.locator('#edClipboardBadge')).toContainText('Clipboard:');
  await app.locator('#edBtnSelExtract').click();
  await expect(app.locator('#edDesignSelect option')).toHaveCount(3);

  // Switch to Image 2 (clipboard persists)
  const secondId = await app.evaluate(() =>
    window.__LAYOUT_STUDIO__.getState().designs.find((d) => d.name === 'logo_bad_text.png').id
  );
  await app.locator('#edDesignSelect').selectOption(secondId);

  const dims2Before = await app.evaluate(() => {
    const ed = window.__LAYOUT_STUDIO__.getEditorState();
    return { w: ed.workCanvas.width, h: ed.workCanvas.height };
  });

  // Magic-erase the bottom red noise bar
  await app.locator('#edToolMagic').click();
  const noisePt = await editorToClient(app, Math.round(dims2Before.w * 0.5), Math.round(dims2Before.h * 0.90));
  await app.mouse.click(noisePt.x, noisePt.y);
  await expect(app.locator('#edBtnUndo')).toBeEnabled();

  // Auto-trim after removing noise so height shrinks -> verifying downward auto-expand next!
  await app.locator('#edBtnTrim').click();
  const dims2Trimmed = await app.evaluate(() => {
    const ed = window.__LAYOUT_STUDIO__.getEditorState();
    return { w: ed.workCanvas.width, h: ed.workCanvas.height };
  });
  expect(dims2Trimmed.h).toBeLessThan(dims2Before.h);

  // Paste copied text from Image 1, place below, center horizontally, and apply (auto-expands canvas!)
  await app.locator('#edBtnPaste').click();
  await expect(app.locator('#edOptsFloating')).toBeVisible();
  await app.locator('#edBtnFloatBelow').click();
  await app.locator('#edBtnFloatCenterH').click();
  await app.locator('#edBtnFloatStamp').click();
  await expect(app.locator('#edOptsFloating')).toBeHidden();

  const dims2Expanded = await app.evaluate(() => {
    const ed = window.__LAYOUT_STUDIO__.getEditorState();
    return { w: ed.workCanvas.width, h: ed.workCanvas.height };
  });
  expect(dims2Expanded.h).toBeGreaterThan(dims2Trimmed.h);

  // Quick transform smoke check: Flip H, Rotate 90° CW & CCW, Undo/Redo
  await app.locator('#edBtnFlipH').click();
  await app.locator('#edBtnRotCW').click();
  const dimsRot = await app.evaluate(() => {
    const ed = window.__LAYOUT_STUDIO__.getEditorState();
    return { w: ed.workCanvas.width, h: ed.workCanvas.height };
  });
  expect(dimsRot.w).toBe(dims2Expanded.h);
  await app.locator('#edBtnRotCCW').click();

  // Save Changes closes modal and updates design on main sheet
  await app.locator('#edBtnSave').click();
  await expect(app.locator('#editorModal')).toBeHidden();

  // Re-open on Image 1, Crop, and Save as New (design count 3 -> 4)
  await app.locator('.design-card [data-action="edit"]').first().click();
  await expect(app.locator('#editorModal')).toBeVisible();
  await app.locator('#edToolCrop').click();
  const cropBottom = await app.evaluate(() => {
    const ed = window.__LAYOUT_STUDIO__.getEditorState();
    return { cx: Math.round(ed.cropRect.w / 2), by: ed.cropRect.y + ed.cropRect.h };
  });
  const handleStart = await editorToClient(app, cropBottom.cx, cropBottom.by);
  const handleEnd = await editorToClient(app, cropBottom.cx, Math.round(cropBottom.by * 0.68));
  await app.mouse.move(handleStart.x, handleStart.y);
  await app.mouse.down();
  await app.mouse.move(handleEnd.x, handleEnd.y, { steps: 6 });
  await app.mouse.up();
  await app.locator('#edBtnCropApply').click();
  await app.locator('#edBtnSaveNew').click();
  await expect(app.locator('#editorModal')).toBeHidden();
  await expect(app.locator('#designCountBadge')).toHaveText('4');
});
