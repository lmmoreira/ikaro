import { test, expect } from '@playwright/test';
import { clippedElements } from './clipped-elements';

// The reflow check's own tests (TD78 Story 6, extended in Story 9 for a horizontal scroller).

test.describe('the clipped-content check', () => {
  test.use({ viewport: { width: 320, height: 256 } });

  test('flags a box that hides what overflows it and an element drawn outside the viewport', async ({
    page,
  }) => {
    await page.setContent(
      `<div style="overflow:hidden;width:100px"><p style="width:400px;white-space:nowrap">cut off text</p></div>
       <p style="position:absolute;left:600px">off screen</p>`,
    );
    const found = await clippedElements(page);
    expect(found.some((line) => line.startsWith('hides overflow'))).toBe(true);
    expect(found.some((line) => line.startsWith('outside the viewport'))).toBe(true);
  });

  test('passes content inside a horizontal scroller, and still flags the scroller drawn off screen', async ({
    page,
  }) => {
    await page.setContent(
      `<div style="overflow-x:auto;width:100px"><p style="width:400px;white-space:nowrap">scrolls</p></div>`,
    );
    expect(await clippedElements(page)).toEqual([]);
    await page.setContent(
      `<div style="position:absolute;left:600px;overflow-x:auto;width:100px"><p>off screen</p></div>`,
    );
    expect(
      (await clippedElements(page)).some((line) => line.startsWith('outside the viewport')),
    ).toBe(true);
  });

  test('passes an ellipsis truncation and content that fits', async ({ page }) => {
    await page.setContent(
      `<p style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;width:100px">a very long label that is truncated on purpose</p>
       <p>fits</p>`,
    );
    expect(await clippedElements(page)).toEqual([]);
  });
});
