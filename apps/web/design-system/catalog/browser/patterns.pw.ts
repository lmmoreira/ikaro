import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { VIEWPORTS, openStory } from './catalog-helpers';

// The keyboard path of the form pattern (TD78 Story 11), which jsdom cannot see: focus order,
// the discard dialog and its focus return, and Enter submitting. The generic per-story checks
// (axe, tab order, focus indicator, target size, reflow) in catalog.pw.ts already walk every
// `patterns-*` story at both viewports.

test.use({ viewport: VIEWPORTS.desktop });

test.describe('the form screen is operable from the keyboard', () => {
  test('Cancelar on a dirty form asks first, Escape keeps the form and returns focus to Cancelar', async ({
    page,
  }) => {
    await openStory(page, 'patterns-form-screen--create-dirty');
    // The story's play types the name after the first paint: the form is dirty once it shows.
    await expect(page.getByTestId('resource-identity-name-input')).toHaveValue('Sala 2');
    // The pane is drawn twice (desktop and the mobile bar); at 1280 only the desktop one is visible.
    const cancel = page.getByRole('link', { name: 'Cancelar' }).filter({ visible: true });
    await cancel.focus();
    await page.keyboard.press('Enter');

    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: /descartar/i })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(cancel).toBeFocused();
    await expect(page.getByTestId('resource-identity-name-input')).toHaveValue('Sala 2');
  });
});

test.describe('the form screen submits from the keyboard', () => {
  test('Enter in the name field submits and a refused request shows its message in the pane', async ({
    page,
  }) => {
    await openStory(page, 'patterns-form-screen--create-dirty');
    await expect(page.getByTestId('resource-identity-name-input')).toHaveValue('Sala 2');
    await page.getByTestId('resource-identity-name-input').focus();
    await page.keyboard.press('Enter');

    const pane = page.getByTestId('action-pane-desktop');
    await expect(pane.getByRole('alert')).toBeVisible();
  });
});

test.describe('the form screen has a reading focus order', () => {
  test('Tab visits the name field, then Save, then Cancelar', async ({ page }) => {
    await openStory(page, 'patterns-form-screen--create-dirty');
    const order: string[] = [];
    for (let step = 0; step < 16; step += 1) {
      await page.keyboard.press('Tab');
      order.push(
        await page.evaluate(() => {
          const active = document.activeElement;
          if (!(active instanceof HTMLElement)) return '';
          return active.dataset.testid ?? active.textContent?.trim() ?? '';
        }),
      );
    }
    const nameAt = order.indexOf('resource-identity-name-input');
    const saveAt = order.indexOf('resource-create-save-desktop');
    const cancelAt = order.indexOf('Cancelar');
    expect(nameAt).toBeGreaterThan(-1);
    expect(saveAt).toBeGreaterThan(nameAt);
    expect(cancelAt).toBeGreaterThan(saveAt);
  });
});

test.describe('the patterns have no axe violation at both widths', () => {
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    test(`form screen with an error, ${name}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openStory(page, 'patterns-form-screen--create-server-error');
      await expect(page.getByRole('alert').first()).toBeVisible();
      const result = await new AxeBuilder({ page })
        .disableRules(['landmark-one-main', 'page-has-heading-one', 'region'])
        .analyze();
      expect(result.violations.map((violation) => violation.id)).toEqual([]);
    });
  }
});
