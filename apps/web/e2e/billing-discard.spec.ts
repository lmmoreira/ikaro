// @tier standard
// @area billing

import { expect, test } from '@playwright/test';
import {
  closeActorPages,
  newActorPage,
  openBillingPage,
  paneButton,
  provisionTenant,
  readSummary,
  signInManager,
  statusBadge,
} from './helpers/billing';

// UC-141 on the fake provider (M27-S20): the manager of a never-paid trial discards it from the
// Assinatura page. The erasure itself is verified by the spanning golden path (M27-S24); this spec ends
// where the page does: the closing message, then the suspended billing page. It is its own spec, not a
// step of `billing-cancel-reactivate.spec.ts`, because it destroys its throwaway tenant (a discard is
// terminal) and that spec's tenant is paid, which cannot be discarded.

test.afterEach(closeActorPages);

test.describe('billing: discard a never-paid trial', () => {
  test('the manager discards the trial by typing its slug and lands on the closing message', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-discard' });
    const page = await newActorPage(browser);
    await signInManager(page, tenant);

    await test.step('the Resumo of a never-paid trial offers "Descartar este teste" in the pane, not a "talk to us" line', async () => {
      await openBillingPage(page);
      await expect(paneButton(page, 'discard')).toBeVisible();
      await expect(page.getByTestId('billing-notice-discard')).toHaveCount(0);
    });

    await test.step('the confirmation page blocks the button until the slug is typed exactly', async () => {
      await paneButton(page, 'discard').click();
      // A dev server compiles the page on its first visit, which takes longer than the default wait.
      await expect(page).toHaveURL(/\/dashboard\/billing\/discard$/, { timeout: 20_000 });
      await expect(page.getByTestId('discard-erased')).toBeVisible();
      const confirm = page.getByTestId('discard-confirm');
      await expect(confirm).toBeDisabled();

      await page.getByTestId('discard-slug').fill(`${tenant.slug}x`);
      await expect(page.getByTestId('discard-slug-error')).toBeVisible();
      await expect(confirm).toBeDisabled();

      await page.getByTestId('discard-slug').fill(tenant.slug);
      await expect(confirm).toBeEnabled();
    });

    await test.step('confirming ends on the closing message, with no way on but signing out', async () => {
      await page.getByTestId('discard-confirm').click();

      await expect(page.getByTestId('discard-closing')).toBeVisible();
      await expect(page.getByTestId('discard-closing-when')).toContainText('serão apagados');
      await expect(page.getByTestId('discard-closing-undo')).toContainText(
        'ainda pode desfazer o descarte',
      );
      await expect(page.getByTestId('discard-sign-out')).toBeVisible();
      await expect(page.getByTestId('discard-slug')).toHaveCount(0);
    });

    await test.step('reopening the billing page shows the suspended account, discarded by its manager', async () => {
      await openBillingPage(page);
      await expect(statusBadge(page)).toHaveText('Suspensa');
      expect((await readSummary(page)).suspensionReason).toBe('SELF_DISCARD');
      await expect(paneButton(page, 'discard')).toHaveCount(0);
    });
  });
});
