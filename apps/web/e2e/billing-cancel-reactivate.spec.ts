// @tier standard
// @area billing

import { expect } from '@playwright/test';
import {
  advancePastCancel,
  clockTest as test,
  closeActorPages,
  expectAccess,
  newActorPage,
  openBillingPage,
  paneButton,
  payOpenCharge,
  provisionTenant,
  reachActive,
  readSummary,
  signInManager,
  statusBadge,
  stubHostedPaymentPage,
  waitForOpenCharge,
  waitForStatus,
} from './helpers/billing';

// UC-133 and UC-134 on the fake provider (M26-S35): a manager cancels a paid subscription, undoes it
// inside the paid period, cancels again, loses the account when the paid period ends, and reactivates
// by paying the one-month recovery charge. The unpaid-trial cancel (no money involved) is a scenario
// of `billing-page-states.spec.ts`.

test.afterEach(closeActorPages);

test.describe('billing: cancel and reactivate', () => {
  test('a paid subscription is canceled, the cancel is undone, then it ends and is reactivated by paying', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(240_000);
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-cancel' });
    const page = await newActorPage(browser);
    await signInManager(page, tenant);
    await stubHostedPaymentPage(page);
    await reachActive(page, clock, tenant.tenantId);

    await test.step('cancel: the paid period is kept and the Resumo says when it ends', async () => {
      await openBillingPage(page);
      await paneButton(page, 'cancel').click();
      // The cancel page is visited once per run: a dev server compiles it on that visit (and again after
      // it sat idle), which takes longer than the default expectation.
      await expect(page).toHaveURL(/\/dashboard\/billing\/cancel$/, { timeout: 20_000 });
      await expect(page.getByTestId('cancel-when')).toBeVisible();
      await page.getByTestId('cancel-confirm').click();

      await expect(page).toHaveURL(/\/dashboard\/billing$/);
      await expect(page.getByTestId('billing-notice-canceling')).toBeVisible();
      await expect(statusBadge(page)).toHaveText('Cancelando');
      expect((await readSummary(page)).cancelAt).not.toBeNull();
      await expect(paneButton(page, 'reactivate')).toBeVisible();
      await expect(paneButton(page, 'cancel')).toHaveCount(0);
    });

    await test.step('undo: reactivating inside the paid period clears the cancel and charges nothing', async () => {
      await paneButton(page, 'reactivate').click();
      await expect(page.getByTestId('billing-notice-canceling')).toHaveCount(0);
      await expect(statusBadge(page)).toHaveText('Ativa');
      await expect.poll(async () => (await readSummary(page)).cancelAt).toBeNull();
      // Undoing inside the paid period charges nothing: no invoice is open.
      expect((await readSummary(page)).openCharge).toBeNull();
      await expect(paneButton(page, 'cancel')).toBeVisible();
    });

    await test.step('cancel again and let the paid period end: the account is suspended for the cancellation', async () => {
      await paneButton(page, 'cancel').click();
      await page.getByTestId('cancel-confirm').click();
      await expect(page.getByTestId('billing-notice-canceling')).toBeVisible();

      await advancePastCancel(page, clock);
      await openBillingPage(page);
      await expect(statusBadge(page)).toHaveText('Suspensa');
      await expect(page.getByTestId('billing-notice-suspended')).toContainText('cancelamento');
      await expect(paneButton(page, 'reactivate')).toBeVisible();
    });

    await test.step('reactivate: one month is charged, paying it restores the account', async () => {
      await paneButton(page, 'reactivate').click();
      // The click opens the recovery charge's hosted page, as "Pagar agora" does.
      await expect(page.getByTestId('fake-hosted-page')).toBeVisible();
      const recovery = await waitForOpenCharge(page, 'RECOVERY');

      await payOpenCharge(tenant.tenantId);
      await page.goto(`/dashboard/billing?payment=return&charge=${recovery.id}`);
      await waitForStatus(page, 'ACTIVE');
      await expectAccess(tenant.tenantId, { operational: true });
      await openBillingPage(page);
      await expect(statusBadge(page)).toHaveText('Ativa');
      expect((await readSummary(page)).cancelAt).toBeNull();
    });
  });
});
