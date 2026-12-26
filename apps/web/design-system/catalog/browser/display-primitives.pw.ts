import { expect, test } from '@playwright/test';
import { VIEWPORTS, openStory } from './catalog-helpers';

// The display primitives' real-browser checks (TD78 Story 8): what jsdom cannot see (a toggle by
// keyboard, rendered sizes, a breakpoint). The generic checks of every story live in catalog.pw.ts.

test.describe('FilterChip and ChoiceCard are toggle buttons', () => {
  test.use({ viewport: VIEWPORTS.desktop });

  for (const [name, storyId, pick, first, second] of [
    ['FilterChip', 'components-filter-chip--row', /Ativos/, /Todos/, /Ativos/],
    ['ChoiceCard', 'components-choice-card--group', /Sessão/, /Hora marcada/, /Sessão/],
  ] as const) {
    test(`${name}: a click moves aria-pressed to the clicked one`, async ({ page }) => {
      await openStory(page, storyId);
      await expect(page.getByRole('button', { name: first })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await page.getByRole('button', { name: pick }).click();
      await expect(page.getByRole('button', { name: second })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByRole('button', { name: first })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    });

    for (const key of ['Space', 'Enter'] as const) {
      test(`${name}: ${key} on the focused one presses it`, async ({ page }) => {
        await openStory(page, storyId);
        const target = page.getByRole('button', { name: pick });
        await target.focus();
        await page.keyboard.press(key);
        await expect(target).toHaveAttribute('aria-pressed', 'true');
      });
    }
  }
});

test.describe('DragHandle is a 24 px target around its grip', () => {
  for (const [viewport, size] of Object.entries(VIEWPORTS)) {
    test(`at ${viewport}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openStory(page, 'components-drag-handle--default');
      const box = await page.getByRole('button', { name: 'Arrastar para reordenar' }).boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(24);
      expect(box?.height).toBeGreaterThanOrEqual(24);
    });
  }
});

test.describe('WeekDayRow', () => {
  test.use({ viewport: VIEWPORTS.desktop });

  test('closing the day disables both time pickers', async ({ page }) => {
    await openStory(page, 'components-week-day-row--open');
    const pickers = page.getByRole('combobox');
    await expect(pickers.first()).toBeEnabled();
    await page.getByRole('checkbox', { name: /Fechado — Segunda/ }).click();
    const count = await pickers.count();
    expect(count).toBeGreaterThanOrEqual(4);
    for (let index = 0; index < count; index += 1) await expect(pickers.nth(index)).toBeDisabled();
  });

  test('the closed row and the copy action are at least 24 px', async ({ page }) => {
    await openStory(page, 'components-week-day-row--with-copy-action');
    const row = await page
      .getByRole('checkbox', { name: /Fechado — Segunda/ })
      .locator('xpath=ancestor::label[1]')
      .boundingBox();
    const copy = await page.getByTestId('day-copy-monday').boundingBox();
    expect(row?.height).toBeGreaterThanOrEqual(24);
    expect(copy?.height).toBeGreaterThanOrEqual(24);
  });
});

test.describe('FloatingCreateButton is mobile only', () => {
  const button = (page: import('@playwright/test').Page) =>
    page.getByRole('link', { name: 'Novo recurso' });

  test('at 390 it is visible and a 24 px target', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.mobile);
    await openStory(page, 'components-floating-create-button--default');
    await expect(button(page)).toBeVisible();
    const box = await button(page).boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(24);
    expect(box?.height).toBeGreaterThanOrEqual(24);
  });

  // `lg` is 1024: one pixel below it the button shows, at it the button is gone.
  for (const [width, visible] of [
    [1023, true],
    [1024, false],
    [1280, false],
  ] as const) {
    test(`at ${width} it is ${visible ? 'visible' : 'hidden'}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openStory(page, 'components-floating-create-button--default');
      if (visible) await expect(button(page)).toBeVisible();
      else await expect(button(page)).toBeHidden();
    });
  }
});
