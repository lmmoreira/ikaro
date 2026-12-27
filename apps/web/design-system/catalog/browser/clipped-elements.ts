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
      // The content of a closed disclosure (`<details>`) is not shown, so it cannot be clipped.
      if (element.closest('details:not([open])') && !element.closest('summary')) continue;
      // Text kept only for assistive technology is clipped to 1 px on purpose (`sr-only`): the
      // visible label sits elsewhere, so it is not content a sighted user loses.
      if (element.classList.contains('sr-only')) continue;
      const label = element.outerHTML.slice(0, 80);
      const hides = (value: string): boolean => value === 'hidden' || value === 'clip';
      // A text field scrolls its own value; that is not content cut off.
      const cutsText =
        style.textOverflow === 'ellipsis' ||
        element instanceof HTMLInputElement ||
        element instanceof HTMLTextAreaElement;
      if (
        !cutsText &&
        ((hides(style.overflowX) && element.scrollWidth > element.clientWidth + 1) ||
          (hides(style.overflowY) && element.scrollHeight > element.clientHeight + 1))
      ) {
        clipped.push(`hides overflow: ${label}`);
      }
      // What sits inside a horizontal scroller and beyond its edge is reached by scrolling it, so it
      // is not lost; the scroller itself is still held to the viewport.
      const inScroller = ((): boolean => {
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
          if (['auto', 'scroll'].includes(getComputedStyle(parent).overflowX)) return true;
        }
        return false;
      })();
      const box = element.getBoundingClientRect();
      const drawn = box.width > 0 && box.height > 0 && style.position !== 'fixed';
      if (drawn && !inScroller && (box.right > viewportWidth + 1 || box.left < -1)) {
        clipped.push(`outside the viewport: ${label}`);
      }
    }
    return clipped;
  });
}
