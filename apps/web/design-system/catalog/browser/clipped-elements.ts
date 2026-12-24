import type { Page } from '@playwright/test';

// Content cut off without a scroll bar: a box that hides what overflows it, or an element drawn
// outside the viewport. A text-overflow ellipsis is a deliberate truncation and is not clipped content.
export async function clippedElements(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const clipped: string[] = [];
    const viewportWidth = document.documentElement.clientWidth;
    for (const element of document.body.querySelectorAll('*')) {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const label = element.outerHTML.slice(0, 80);
      const hides = (value: string): boolean => value === 'hidden' || value === 'clip';
      const cutsText = style.textOverflow === 'ellipsis';
      if (
        !cutsText &&
        ((hides(style.overflowX) && element.scrollWidth > element.clientWidth + 1) ||
          (hides(style.overflowY) && element.scrollHeight > element.clientHeight + 1))
      ) {
        clipped.push(`hides overflow: ${label}`);
      }
      const box = element.getBoundingClientRect();
      const drawn = box.width > 0 && box.height > 0 && style.position !== 'fixed';
      if (drawn && (box.right > viewportWidth + 1 || box.left < -1)) {
        clipped.push(`outside the viewport: ${label}`);
      }
    }
    return clipped;
  });
}
