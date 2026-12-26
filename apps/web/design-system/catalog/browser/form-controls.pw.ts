import { type Locator, type Page, expect, test } from '@playwright/test';
import { STORIES, VIEWPORTS, openStory } from './catalog-helpers';

// The form controls' real-browser checks (TD78 Story 7): keyboard, focus, target and pointer
// behaviour that jsdom cannot see. The generic checks of every story live in catalog.pw.ts.

// Controls whose rest and hover colours differ: a mouse changes them, a tap on a touch screen
// leaves nothing behind.
// A toggle that a tap selects (`selectedPick`) is compared with the selected look it already has on
// another instance, so a tap that left a hover colour behind still fails.
const HOVER_CASES: {
  name: string;
  storyId: string;
  pick: (page: Page) => Locator;
  selectedPick?: (page: Page) => Locator;
}[] = [
  {
    name: 'Button',
    storyId: 'components-button--default',
    pick: (page) => page.getByRole('button'),
  },
  {
    name: 'SwitchField',
    storyId: 'components-switch-field--off',
    pick: (page) => page.getByRole('switch'),
  },
  {
    name: 'FileDropzone',
    storyId: 'components-file-dropzone--empty',
    pick: (page) => page.locator('label'),
  },
  {
    name: 'FilterChip',
    storyId: 'components-filter-chip--row',
    pick: (page) => page.getByRole('button', { name: /Ativos/ }),
    selectedPick: (page) => page.getByRole('button', { name: /Todos/ }),
  },
  {
    name: 'ChoiceCard',
    storyId: 'components-choice-card--group',
    pick: (page) => page.getByRole('button', { name: /Sessão/ }),
    selectedPick: (page) => page.getByRole('button', { name: /Hora marcada/ }),
  },
  {
    name: 'CheckboxField menu row',
    storyId: 'components-checkbox-field--menu',
    pick: (page) => page.locator('label').first(),
  },
];

for (const { name, storyId, pick, selectedPick } of HOVER_CASES) {
  test.describe(`hover changes ${name} only where a pointer can hover`, () => {
    const background = (page: Page): Promise<string> =>
      pick(page).evaluate((node) => getComputedStyle(node).backgroundColor);

    test('a mouse hover changes the background', async ({ page }) => {
      await openStory(page, storyId);
      const rest = await background(page);
      await pick(page).hover();
      await page.waitForTimeout(250);
      expect(await background(page)).not.toBe(rest);
    });

    test.describe('on a touch screen', () => {
      test.use({ hasTouch: true, isMobile: true, viewport: VIEWPORTS.mobile });
      test('a tap leaves no hover colour behind', async ({ page }) => {
        await openStory(page, storyId);
        expect(await page.evaluate(() => matchMedia('(hover: hover)').matches)).toBe(false);
        const expected = selectedPick
          ? await selectedPick(page).evaluate((node) => getComputedStyle(node).backgroundColor)
          : await background(page);
        await pick(page).tap();
        await page.waitForTimeout(250);
        expect(await background(page)).toBe(expected);
      });
    });
  });
}

test.describe('Select opens from the keyboard and gives focus back to its trigger', () => {
  test.use({ viewport: VIEWPORTS.desktop });
  const STORY = 'components-select--default';

  for (const openWith of ['Enter', 'ArrowDown', 'Space'] as const) {
    test(`opens with ${openWith}, arrows move, Enter selects, Escape returns focus`, async ({
      page,
    }) => {
      await openStory(page, STORY);
      const trigger = page.getByRole('combobox', { name: 'Dia da semana' });
      await trigger.focus();
      await page.keyboard.press(openWith === 'Space' ? ' ' : openWith);
      const list = page.getByRole('listbox');
      await expect(list).toBeVisible();

      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect(list).toBeHidden();
      await expect(trigger).toBeFocused();
      await expect(trigger).not.toHaveText('Escolher');

      await page.keyboard.press('Enter');
      await expect(list).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(list).toBeHidden();
      await expect(trigger).toBeFocused();
    });
  }

  test('the highlighted option draws an outline in forced colors', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await openStory(page, 'components-select--open');
    await page.keyboard.press('ArrowDown');
    const outline = await page.evaluate(() => {
      const item = document.querySelector('[role="option"][data-highlighted]');
      const style = getComputedStyle(item as Element);
      return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
    });
    expect(outline.style).not.toBe('none');
    expect(outline.width).toBeGreaterThan(0);
  });
});

async function expectRowsToToggleOnce(page: Page): Promise<void> {
  const rows = page.locator('label:has(input:enabled)');
  const count = await rows.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const box = await rows.nth(index).boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
  }
  // A click inside the row's padding, left of the label text, changes the state once.
  const row = rows.first();
  const input = row.locator('input');
  const before = await input.isChecked();
  await row.click({ position: { x: 4, y: 12 } });
  const after = await input.isChecked();
  // A radio that is already selected stays selected; a checkbox flips.
  expect(after).toBe((await input.getAttribute('type')) === 'radio' ? true : !before);
}

test.describe('the labelled rows are the target of a checkbox or a radio', () => {
  const ROW_STORIES = STORIES.filter(
    (story) =>
      (story.id.startsWith('components-checkbox-field--') ||
        story.id.startsWith('components-radio-field--')) &&
      !story.id.endsWith('--disabled'),
  );

  for (const [viewportName, size] of Object.entries(VIEWPORTS)) {
    for (const story of ROW_STORIES) {
      test(`${story.id} at ${viewportName}: every row is at least 24 px and one click toggles once`, async ({
        page,
      }) => {
        await page.setViewportSize(size);
        await openStory(page, story.id);
        await expectRowsToToggleOnce(page);
      });
    }
  }

  test('a radio group moves with the arrow keys and leaves with Tab', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.desktop);
    await openStory(page, 'components-radio-field--group');
    await page.getByRole('radio', { name: 'Mensal' }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('radio', { name: 'Anual' })).toBeChecked();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT');
  });
});

test.describe('SwitchField toggles from the keyboard and a disabled one is not reachable', () => {
  test.use({ viewport: VIEWPORTS.desktop });

  for (const key of ['Space', 'Enter'] as const) {
    test(`${key} flips aria-checked`, async ({ page }) => {
      await openStory(page, 'components-switch-field--off');
      const toggle = page.getByRole('switch');
      await toggle.focus();
      await expect(toggle).toHaveAttribute('aria-checked', 'false');
      await page.keyboard.press(key === 'Space' ? ' ' : 'Enter');
      await expect(toggle).toHaveAttribute('aria-checked', 'true');
    });
  }

  test('a disabled switch is skipped by Tab and keeps its value', async ({ page }) => {
    await openStory(page, 'components-switch-field--disabled');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).not.toBe(
      'switch',
    );
    await expect(page.getByRole('switch').nth(1)).toHaveAttribute('aria-checked', 'true');
  });
});

test.describe('FileDropzone shows keyboard focus on its card', () => {
  test.use({ viewport: VIEWPORTS.desktop });
  for (const forcedColors of ['none', 'active'] as const) {
    test(`the card draws an outline or a ring when the hidden input has focus (${forcedColors})`, async ({
      page,
    }) => {
      await page.emulateMedia({ forcedColors });
      await openStory(page, 'components-file-dropzone--empty');
      await page.keyboard.press('Tab');
      const drawn = await page.evaluate(() => {
        const card = (document.activeElement as Element).closest('label') as Element;
        const style = getComputedStyle(card);
        return {
          outline: style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0,
          shadow: style.boxShadow !== 'none',
        };
      });
      expect(drawn.outline || drawn.shadow).toBe(true);
      if (forcedColors === 'active') expect(drawn.outline).toBe(true);
    });
  }
});
