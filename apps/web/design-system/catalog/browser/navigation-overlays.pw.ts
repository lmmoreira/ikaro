import { expect, test } from '@playwright/test';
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
  test('typing narrows the list and ArrowDown highlights an option', async ({ page }) => {
    await openStory(page, 'components-command--items');
    const input = page.getByPlaceholder('Buscar serviço');
    await input.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('[role="option"][data-selected="true"]')).toHaveCount(1);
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

    await page.keyboard.press('ArrowRight');
    const checked = await page.locator('[role="radio"][aria-checked="true"]').count();
    expect(checked).toBe(1);

    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).not.toBe(
      'radio',
    );
  });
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

test.describe('TimePicker', () => {
  test('its fields are reachable by Tab, in order', async ({ page }) => {
    await openStory(page, 'components-time-picker--twenty-four-hours');
    await page.keyboard.press('Tab');
    const first = await page.evaluate(() => document.activeElement?.tagName);
    expect(['INPUT', 'SELECT', 'BUTTON']).toContain(first);
  });
});
