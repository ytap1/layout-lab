import { test as base, expect } from '@playwright/test';

/**
 * Shared Playwright fixture that automatically fails any test if:
 * - console.error fires
 * - an uncaught pageerror fires
 * - any asset/network request returns HTTP >= 400
 */
export const test = base.extend({
  app: async ({ page }, use) => {
    const consoleErrors = [];
    const pageErrors = [];
    const failedResponses = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message || String(err));
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().startsWith('http://127.0.0.1')) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto('/');
    await expect(page.locator('#fileProtoBanner')).toBeHidden();
    await expect(page.locator('#previewCanvas')).toBeVisible();

    await use(page);

    expect(consoleErrors, `Unexpected console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
    expect(pageErrors, `Unexpected uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    expect(failedResponses, `Failed HTTP responses:\n${failedResponses.join('\n')}`).toEqual([]);
  },
});

export { expect };

export async function uploadPngFiles(page, files) {
  await page.locator('#fileInput').setInputFiles(
    files.map(({ name, buffer }) => ({
      name,
      mimeType: 'image/png',
      buffer,
    }))
  );
}

/**
 * Converts sheet-pixel coordinates (x, y) into client viewport coordinates (cx, cy)
 * using the live zoom/pan state (respects mirrorPreview).
 */
export async function sheetToClient(page, sx, sy) {
  return page.evaluate(({ x, y }) => {
    const st = window.__LAYOUT_STUDIO__.getState();
    const spec = window.__LAYOUT_STUDIO__.getSheetSpec();
    const rect = document.getElementById('viewport').getBoundingClientRect();
    const mx = st.mirrorPreview ? (spec.pxW - x) : x;
    return {
      x: rect.left + st.panX + mx * st.zoom,
      y: rect.top + st.panY + y * st.zoom,
    };
  }, { x: sx, y: sy });
}

/**
 * Converts editor-image pixel coordinates (x, y) into client viewport coordinates.
 */
export async function editorToClient(page, ix, iy) {
  return page.evaluate(({ x, y }) => {
    const ed = window.__LAYOUT_STUDIO__.getEditorState();
    const rect = document.getElementById('editorViewport').getBoundingClientRect();
    return {
      x: rect.left + ed.panX + x * ed.zoom,
      y: rect.top + ed.panY + y * ed.zoom,
    };
  }, { x: ix, y: iy });
}

export async function assertNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollW, `Horizontal page overflow: ${overflow.scrollW} > ${overflow.clientW}`)
    .toBeLessThanOrEqual(overflow.clientW + 1);
}

export async function assertToolbarButtonsHealthy(page, containerSelector, { minHeight = 40 } = {}) {
  const issues = await page.evaluate(({ sel, minH }) => {
    const container = document.querySelector(sel);
    if (!container) return [`Missing container ${sel}`];
    const buttons = Array.from(container.querySelectorAll('button, .seg-btn'))
      .filter((b) => b.offsetParent !== null);
    const problems = [];
    const rects = [];

    for (const btn of buttons) {
      const r = btn.getBoundingClientRect();
      if (r.height < minH) {
        problems.push(`Button "${btn.textContent.trim()}" height ${r.height.toFixed(1)} < ${minH}`);
      }
      if (btn.scrollWidth > btn.clientWidth + 2) {
        problems.push(`Button "${btn.textContent.trim()}" text clipped (${btn.scrollWidth} > ${btn.clientWidth})`);
      }
      rects.push({ label: btn.textContent.trim(), r });
    }

    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i].r;
        const b = rects[j].r;
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (overlapX > 2 && overlapY > 2) {
          problems.push(`Buttons overlap: "${rects[i].label}" and "${rects[j].label}"`);
        }
      }
    }
    return problems;
  }, { sel: containerSelector, minH: minHeight });

  expect(issues, `Toolbar issues in ${containerSelector}:\n${issues.join('\n')}`).toEqual([]);
}
