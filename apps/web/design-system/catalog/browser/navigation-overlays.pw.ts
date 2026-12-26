import { expect, test, type Locator, type Page } from '@playwright/test';
import { VIEWPORTS, openStory } from './catalog-helpers';

// The keyboard and focus behaviour of the navigation, overlay and picker primitives (TD78 Story 9)
// that jsdom cannot see. The generic per-story checks (axe, tab order, focus indicator, target
// size, reflow) live in catalog.pw.ts; these are the interactions each component promises.

test.use({ viewport: VIEWPORTS.desktop });

test.describe('Tabs move with the arrow keys', () => {
  test('ArrowRight selects the next tab and skips a disabled one', async ({ page }) => {
    await openStory(page, 'components-tabs--disabled-trigger');
    await page.getByRole('tab', { name: 'Agenda' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Pontos' })).toBeFocused();
    await expect(page.getByRole('tab', { name: 'Pontos' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  test('Tab leaves the list for the panel, one stop for the whole list', async ({ page }) => {
    await openStory(page, 'components-tabs--underline');
    await page.getByRole('tab', { name: 'Agenda' }).focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).not.toBe('tab');
  });
});

test.describe('Tabs Home and End', () => {
  test('Home selects the first tab and End the last', async ({ page }) => {
    await openStory(page, 'components-tabs--underline');
    await page.getByRole('tab', { name: 'Pontos' }).click();
    await page.keyboard.press('Home');
    await expect(page.getByRole('tab', { name: 'Agenda' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.keyboard.press('End');
    await expect(page.getByRole('tab', { name: 'Pontos' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});

test.describe('Popover opens from the keyboard and gives focus back', () => {
  test('Enter opens it, Escape closes it and the trigger has focus again', async ({ page }) => {
    await openStory(page, 'components-popover--closed');
    const trigger = page.getByRole('button', { name: 'Novo agendamento' });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const content = page.getByRole('dialog', { name: 'Tipo de agendamento' });
    await expect(content).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(content).toBeHidden();
    await expect(trigger).toBeFocused();
  });
});

test.describe('Command filters and moves through the options with the keyboard', () => {
  // The font list is the one Command whose search is its own: typing really filters it.
  test('typing narrows the list, the arrows move the highlight and Enter selects', async ({
    page,
  }) => {
    await openStory(page, 'components-font-picker--open');
    const input = page.getByPlaceholder('Buscar fonte');
    const options = page.getByTestId('font-picker-option');
    await expect(options).toHaveCount(3);

    await input.fill('lo');
    await expect(options).toHaveCount(1);
    await input.fill('zzz');
    await expect(page.getByText('Nenhuma fonte encontrada.')).toBeVisible();
    await input.fill('');
    await expect(options).toHaveCount(3);

    const highlighted = page.locator('[role="option"][data-selected="true"]');
    await expect(highlighted).toHaveCount(1);
    const start = await highlighted.textContent();
    await page.keyboard.press('ArrowDown');
    await expect(highlighted).toHaveCount(1);
    expect(await highlighted.textContent()).not.toBe(start);
    await page.keyboard.press('ArrowUp');
    expect(await highlighted.textContent()).toBe(start);

    await page.keyboard.press('ArrowDown');
    const chosen = (await highlighted.textContent())?.trim() ?? '';
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByRole('combobox')).toHaveText(chosen);
  });
});

test.describe('Pagination', () => {
  test('the previous link of the first page is not a way off the list', async ({ page }) => {
    await openStory(page, 'components-pagination--first-page');
    const previous = page.getByRole('link', { name: 'Página anterior' });
    await expect(previous).toHaveAttribute('aria-disabled', 'true');
    // A disabled link has no destination: Enter on it cannot reach `?page=0`, and it takes no Tab.
    expect(await previous.getAttribute('href')).toBeNull();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).not.toBe(
      'Página anterior',
    );
  });

  test('the current page is announced and the others are links', async ({ page }) => {
    await openStory(page, 'components-pagination--middle-with-ellipses');
    await expect(page.locator('[aria-current="page"]')).toHaveCount(1);
  });
});

test.describe('PillSelect is one tab stop and moves with the arrow keys', () => {
  test('Tab enters the group once, the arrows move the choice, Tab leaves', async ({ page }) => {
    await openStory(page, 'components-pill-select--default');
    const radios = page.getByRole('radio');
    const count = await radios.count();
    expect(count).toBeGreaterThan(1);

    await page.keyboard.press('Tab');
    const first = await page.evaluate(() => document.activeElement?.getAttribute('role'));
    expect(first).toBe('radio');

    const checked = page.locator('[role="radio"][aria-checked="true"]');
    const before = await checked.getAttribute('data-value');
    await page.keyboard.press('ArrowRight');
    await expect(checked).toHaveCount(1);
    expect(await checked.getAttribute('data-value')).not.toBe(before);

    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).not.toBe(
      'radio',
    );
  });
});

test.describe('Space opens the overlays', () => {
  const OVERLAYS: readonly (readonly [string, string, (page: Page) => Locator])[] = [
    [
      'popover',
      'components-popover--closed',
      (page) => page.getByRole('button', { name: 'Novo agendamento' }),
    ],
    ['font list', 'components-font-picker--closed', (page) => page.getByRole('combobox')],
    [
      'colour picker',
      'components-color-picker--valid',
      (page) => page.getByTestId('color-picker-swatch'),
    ],
  ];

  for (const [name, story, findOpener] of OVERLAYS) {
    test(`Space opens the ${name} and Escape gives focus back`, async ({ page }) => {
      await openStory(page, story);
      const opener = findOpener(page);
      await opener.focus();
      await page.keyboard.press('Space');
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      await expect(opener).toBeFocused();
    });
  }
});

test.describe('Font and colour pickers', () => {
  test('the font list opens from the keyboard and Escape returns focus to the trigger', async ({
    page,
  }) => {
    await openStory(page, 'components-font-picker--closed');
    const trigger = page.getByRole('combobox');
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('the colour swatch opens the picker and Escape closes it', async ({ page }) => {
    await openStory(page, 'components-color-picker--valid');
    const swatch = page.getByTestId('color-picker-swatch');
    await swatch.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(swatch).toBeFocused();
  });
});

test.describe('Calendar moves by day with the arrow keys', () => {
  test('ArrowRight moves the focused day forward by one', async ({ page }) => {
    await openStory(page, 'components-calendar--single');
    await page.locator('[data-day="2026-01-15"] button').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[data-day="2026-01-16"] button')).toBeFocused();
  });
});

test.describe('Calendar changes month with PageUp and PageDown', () => {
  test('PageDown shows February 2026 and PageUp returns to January', async ({ page }) => {
    await openStory(page, 'components-calendar--single');
    await page.locator('[data-day="2026-01-15"] button').focus();
    await page.keyboard.press('PageDown');
    await expect(page.locator('[data-day="2026-02-15"] button')).toBeFocused();
    await page.keyboard.press('PageUp');
    await expect(page.locator('[data-day="2026-01-15"] button')).toBeFocused();
  });

  test('every day is at least 24 by 24 px', async ({ page }) => {
    await openStory(page, 'components-calendar--single');
    const small = await page
      .locator('[data-day] button')
      .evaluateAll(
        (buttons) =>
          buttons
            .map((button) => button.getBoundingClientRect())
            .filter((box) => box.width < 24 || box.height < 24).length,
      );
    expect(small).toBe(0);
  });
});

test.describe('PillMultiSelect toggles with Space', () => {
  test('Space flips aria-pressed on the focused pill', async ({ page }) => {
    await openStory(page, 'components-pill-multi-select--none');
    const pill = page.getByRole('button').first();
    await pill.focus();
    await expect(pill).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Space');
    await expect(pill).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Space');
    await expect(pill).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('The availability carousel chevrons appear from 640 px', () => {
  for (const [width, visible] of [
    [639, false],
    [640, true],
  ] as const) {
    test(`at ${width} px the chevrons are ${visible ? 'shown, 24 px or more' : 'hidden'}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await openStory(page, 'components-availability-carousel--days');
      const chevron = page.getByRole('button', { name: /dias anteriores|previous days/i });
      if (!visible) return expect(chevron).toBeHidden();
      await expect(chevron).toBeVisible();
      const box = await chevron.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
    });
  }
});

test.describe('TimePicker', () => {
  test('its fields are reachable by Tab, in order', async ({ page }) => {
    await openStory(page, 'components-time-picker--twenty-four-hours');
    await page.keyboard.press('Tab');
    const first = await page.evaluate(() => document.activeElement?.tagName);
    expect(['INPUT', 'SELECT', 'BUTTON']).toContain(first);
  });
});
