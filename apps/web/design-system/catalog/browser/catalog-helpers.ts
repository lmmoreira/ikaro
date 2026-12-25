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
  await page.evaluate(() => document.fonts.ready);
}
