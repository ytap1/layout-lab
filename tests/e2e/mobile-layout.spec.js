import {
  test,
  expect,
  uploadPngFiles,
  assertNoHorizontalOverflow,
  assertToolbarButtonsHealthy,
} from './fixtures.mjs';
import { createEmblemAndTextPng } from '../helpers/png-fixtures.mjs';

test('mobile viewport (390x844) renders 4-button nav, Layers panel, and scrollable Art Editor with no clipping or overflow', async ({ app }) => {
  await assertNoHorizontalOverflow(app);
  await assertToolbarButtonsHealthy(app, '.mobile-nav', { minHeight: 44 });

  // Open Designs tab, upload PNG, check no overflow
  await app.locator('.mobile-nav-btn[data-mobile-view="designs"]').click();
  await uploadPngFiles(app, [
    { name: 'mobile_logo.png', buffer: createEmblemAndTextPng(400, 480) },
  ]);
  await expect(app.locator('#designCountBadge')).toHaveText('1');
  await assertNoHorizontalOverflow(app);

  // Switch to Layers tab via mobile bottom nav
  await app.locator('.mobile-nav-btn[data-mobile-view="layers"]').click();
  await expect(app.locator('#tab-layers')).toBeVisible();
  await assertNoHorizontalOverflow(app);

  // Open Quick Art Editor modal and verify toolbar buttons don't squeeze or overlap
  await app.locator('.mobile-nav-btn[data-mobile-view="designs"]').click();
  await app.locator('.design-card [data-action="edit"]').first().click();
  await expect(app.locator('#editorModal')).toBeVisible();
  await assertNoHorizontalOverflow(app);
  await assertToolbarButtonsHealthy(app, '.ed-toolbar', { minHeight: 44 });
  await assertToolbarButtonsHealthy(app, '.ed-subbar', { minHeight: 44 });

  // Scroll toolbar to verify right-side buttons (Flip H, Flip V, Trim, +Pad) stay healthy
  await app.evaluate(() => {
    const tb = document.querySelector('.ed-toolbar');
    if (tb) tb.scrollLeft = tb.scrollWidth;
  });
  await assertToolbarButtonsHealthy(app, '.ed-toolbar', { minHeight: 44 });

  await app.locator('#edBtnCancel').click();
  await expect(app.locator('#editorModal')).toBeHidden();
});
