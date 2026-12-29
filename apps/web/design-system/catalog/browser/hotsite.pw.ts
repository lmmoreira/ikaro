import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { type IndexEntry, STORIES, VIEWPORTS, openStory } from './catalog-helpers';
import { brandedFolders, hotsiteShellFolders, leaks, poison } from './hotsite-isolation';

// The real-browser checks of the tenant-branded entries (TD78 Story 10) that jsdom cannot see. The
// generic per-story checks (axe with colour contrast, tab order, focus indicator, target size, reduced
// motion, reflow) live in catalog.pw.ts and run for every story, the custom brandings included.

const ROOT = '#storybook-root';

function folderOf(title: string): string {
  return title
    .replace(/^Components\//, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-');
}

async function addProbe(page: Page, html: string): Promise<void> {
  await openStory(page, 'components-notice--variants');
  await page.evaluate(
    ({ root, markup }) => {
      const probe = document.createElement('div');
      probe.id = 'probe';
      probe.innerHTML = markup;
      document.querySelector(root)?.append(probe);
    },
    { root: ROOT, markup: html },
  );
  await poison(page);
}

async function sweep(page: Page, stories: readonly IndexEntry[]): Promise<string[]> {
  const failures: string[] = [];
  for (const story of stories) {
    await openStory(page, story.id);
    await poison(page);
    const found = await leaks(page, ROOT);
    if (found.length === 0) continue;
    const shown = found.slice(0, 3).map((leak) => `${leak.element} ${leak.property}=${leak.value}`);
    failures.push(`${story.id}: ${shown.join('; ')}`);
  }
  return failures;
}

test.describe('a branded entry never resolves a dashboard token', () => {
  test.use({ viewport: VIEWPORTS.desktop });

  test('the poison is felt by a dashboard colour class and a dashboard font class (negative controls)', async ({
    page,
  }) => {
    await addProbe(
      page,
      '<p class="bg-primary text-muted-foreground border border-border">colour</p><p class="font-sans">font</p>',
    );
    const found = await leaks(page, '#probe');
    for (const property of ['backgroundColor', 'color', 'fontFamily']) {
      expect(
        found.some((leak) => leak.property === property),
        property,
      ).toBe(true);
    }
  });

  test('the poison is felt by a theme radius, a theme shadow and a palette colour (negative controls)', async ({
    page,
  }) => {
    await addProbe(
      page,
      '<p class="rounded-md border">radius</p><p style="box-shadow: var(--shadow-md)">shadow</p><p style="background-color: var(--color-red-500)">palette</p>',
    );
    const found = await leaks(page, '#probe');
    for (const property of ['borderTopLeftRadius', 'boxShadow', 'backgroundColor']) {
      expect(
        found.some((leak) => leak.property === property),
        property,
      ).toBe(true);
    }
  });
});

test.describe('a branded entry never resolves a dashboard token: tenant tokens and the sweep', () => {
  test.use({ viewport: VIEWPORTS.desktop });

  test('a tenant token is not felt by the poison (negative control)', async ({ page }) => {
    await addProbe(
      page,
      '<p style="color: var(--ba-text, rgb(1, 2, 3)); background-color: transparent; font-family: Georgia, serif">x</p>',
    );
    expect(await leaks(page, '#probe')).toEqual([]);
  });

  test('every branded story shows no dashboard token under any branding', async ({ page }) => {
    const entries = join(__dirname, '..', 'entries');
    const folders = brandedFolders(entries);
    const shells = hotsiteShellFolders(entries);
    const branded = STORIES.filter(
      (story) => folders.has(folderOf(story.title)) || shells.has(folderOf(story.title)),
    );
    // The hotsite shell stories are in the sweep (the entry has no `htmlEquivalent` to select it by).
    expect(
      branded.filter((story) => shells.has(folderOf(story.title))).map((story) => story.name),
    ).toEqual(
      expect.arrayContaining(['Loading', 'Signed Out', 'Signed In Customer', 'Signed In Staff']),
    );
    expect(branded.length).toBeGreaterThan(100);
    test.setTimeout(branded.length * 4_000 + 60_000);
    expect(await sweep(page, branded)).toEqual([]);
  });
});
