import type { Page } from '@playwright/test';

// What the page reports about one element; the verdict is taken here, in Node, so the page-side
// function stays a plain measurement.
interface Measured {
  readonly label: string;
  readonly hidden: boolean;
  readonly inClosedDetails: boolean;
  readonly srOnly: boolean;
  readonly textOverflow: string;
  readonly isTextField: boolean;
  readonly overflowX: string;
  readonly overflowY: string;
  readonly scrollsX: boolean;
  readonly scrollsY: boolean;
  readonly inScroller: boolean;
  readonly fixed: boolean;
  readonly left: number;
  readonly right: number;
  readonly width: number;
  readonly height: number;
}

interface Measurement {
  readonly viewportWidth: number;
  readonly elements: readonly Measured[];
}

function measureElements(): Measurement {
  const inScroller = (element: Element): boolean => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (['auto', 'scroll'].includes(getComputedStyle(parent).overflowX)) return true;
    }
    return false;
  };
  const elements = [...document.body.querySelectorAll('*')].map((element) => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return {
      label: element.outerHTML.slice(0, 80),
      hidden: style.display === 'none' || style.visibility === 'hidden',
      // The content of a closed disclosure (`<details>`) is not shown, so it cannot be clipped.
      inClosedDetails:
        element.closest('details:not([open])') !== null && !element.closest('summary'),
      srOnly: element.classList.contains('sr-only'),
      textOverflow: style.textOverflow,
      isTextField: element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement,
      overflowX: style.overflowX,
      overflowY: style.overflowY,
      scrollsX: element.scrollWidth > element.clientWidth + 1,
      scrollsY: element.scrollHeight > element.clientHeight + 1,
      inScroller: inScroller(element),
      fixed: style.position === 'fixed',
      left: box.left,
      right: box.right,
      width: box.width,
      height: box.height,
    };
  });
  return { viewportWidth: document.documentElement.clientWidth, elements };
}

const hides = (value: string): boolean => value === 'hidden' || value === 'clip';

// Text kept only for assistive technology is clipped to 1 px on purpose (`sr-only`): the visible
// label sits elsewhere, so it is not content a sighted user loses.
const isIgnored = (element: Measured): boolean =>
  element.hidden || element.inClosedDetails || element.srOnly;

// A text-overflow ellipsis is a deliberate truncation, and a text field scrolls its own value.
const cutsText = (element: Measured): boolean =>
  element.textOverflow === 'ellipsis' || element.isTextField;

const hidesOverflow = (element: Measured): boolean =>
  !cutsText(element) &&
  ((hides(element.overflowX) && element.scrollsX) ||
    (hides(element.overflowY) && element.scrollsY));

// What sits inside a horizontal scroller and beyond its edge is reached by scrolling it, so it is not
// lost; the scroller itself is still held to the viewport.
const isOutside = (element: Measured, viewportWidth: number): boolean =>
  element.width > 0 &&
  element.height > 0 &&
  !element.fixed &&
  !element.inScroller &&
  (element.right > viewportWidth + 1 || element.left < -1);

// Content cut off without a scroll bar: a box that hides what overflows it, or an element drawn
// outside the viewport.
export async function clippedElements(page: Page): Promise<string[]> {
  const { viewportWidth, elements } = await page.evaluate(measureElements);
  const clipped: string[] = [];
  for (const element of elements.filter((candidate) => !isIgnored(candidate))) {
    if (hidesOverflow(element)) clipped.push(`hides overflow: ${element.label}`);
    if (isOutside(element, viewportWidth)) clipped.push(`outside the viewport: ${element.label}`);
  }
  return clipped;
}
