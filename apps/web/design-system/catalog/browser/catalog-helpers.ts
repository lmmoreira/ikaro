import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Page } from '@playwright/test';

// What every catalog browser spec shares: the built catalog's story index, the two viewports and
// the way a story is opened.
const MODAL = '[role="dialog"], [role="alertdialog"]';

export interface IndexEntry {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly name: string;
}

const index = JSON.parse(
  readFileSync(join(__dirname, '..', '..', '..', 'storybook-static', 'index.json'), 'utf8'),
) as { entries: Record<string, IndexEntry> };
export const STORIES = Object.values(index.entries).filter((entry) => entry.type === 'story');

export const VIEWPORTS = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1280, height: 800 },
} as const;

export async function openStory(page: Page, id: string): Promise<void> {
  await page.goto(`/iframe.html?id=${id}&viewMode=story`);
  await page.locator(`#storybook-root > *, ${MODAL}`).first().waitFor({ state: 'visible' });
  // A story's play runs after the first paint and can open a dialog or fill a field; a check of the
  // finished state waits for Storybook to report the render as finished.
  const finished = await page.waitForFunction(() => {
    const preview: unknown = Reflect.get(window, '__STORYBOOK_PREVIEW__');
    const render: unknown =
      typeof preview === 'object' && preview !== null
        ? Reflect.get(preview, 'currentRender')
        : undefined;
    const phase: unknown =
      typeof render === 'object' && render !== null ? Reflect.get(render, 'phase') : undefined;
    return phase === 'finished' || phase === 'errored' || phase === 'aborted' ? phase : false;
  });
  // A play that threw leaves the first paint on screen, and every check after it would pass on the
  // wrong state: only a finished render is a state to check.
  const phase = await finished.jsonValue();
  if (phase !== 'finished') throw new Error(`Story ${id} did not finish rendering (${phase}).`);
  await page.evaluate(() => document.fonts.ready);
  await returnToTop(page);
}

// Puts the browser's Tab starting point back at the top of the page. A play that clicked or typed
// leaves it on the control it used, even once that control is blurred, and a form can move focus to
// a field after its story has finished, so a check that walks Tab calls this right before it starts.
// Focus is released only when it is not inside an overlay (a dialog, a popover, a list): releasing it
// there would close a story that opens one by default. Collapsing the selection to the start of the
// body moves the starting point without moving focus.
export async function returnToTop(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { body } = document;
    const active = document.activeElement;
    const inOverlay =
      active !== null &&
      active !== body &&
      active.closest(
        '[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"], [data-radix-popper-content-wrapper]',
      ) !== null;
    if (!inOverlay) {
      const hadTabIndex = body.hasAttribute('tabindex');
      body.tabIndex = -1;
      body.focus({ preventScroll: true });
      body.blur();
      if (!hadTabIndex) body.removeAttribute('tabindex');
    }
    document.getSelection()?.setPosition(body, 0);
  });
}
