// @tier standard
// @area billing

import { expect } from '@playwright/test';
import {
  clockTest as test,
  closeActorPages,
  expectAccess,
  expectFeatures,
  layoutColumns,
  managerWithCanceledTrialRecoveryCharge,
  managerWithFirstInvoice,
  managerWithSuspendedRecoveryCharge,
  openBillingPage,
  openBillingTab,
  paneButton,
  passTheWaitWindow,
  payNowAndReturn,
  payOpenCharge,
  readSummary,
  reloadAfterSummaryRead,
  statusBadge,
  summaryTab,
  waitForFirstChargePaid,
  waitForReturnRecorded,
  waitForStatus,
} from './helpers/billing';

// "Pagar agora" and the way back from the provider's page (M26-S35, UC-119, the notes of M26-S28): what
// jsdom cannot show about the return, the stored marker, the Back button, a lost report and the wait.
// Most scenarios pay the trial's FIRST invoice, issued ten days before the trial ends (so they move the dev
// clock through the `clockTest` fixture); two pay a RECOVERY charge (a suspended account's, and a canceled
// unpaid trial's, which needs no clock). The hosted page is the fake provider's address, answered by a stub.
// Each test owns one tenant: paying changes the account.

test.afterEach(closeActorPages);

test.describe('billing: paying and coming back', () => {
  test('returning through the address reports once, waits, and ends paid on its own', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(120_000);
    const { page, tenantId, chargeId, reports } = await managerWithFirstInvoice(
      browser,
      clock,
      'e2e-pay-url',
    );
    await openBillingPage(page);

    await test.step('Pagar agora leaves for the provider page', async () => {
      await paneButton(page, 'pay').click();
      await expect(page.getByTestId('fake-hosted-page')).toBeVisible();
    });

    await test.step('the return address reports once, is stripped (the tab kept), and the Resumo waits', async () => {
      await page.goto(`/dashboard/billing?tab=summary&payment=return&charge=${chargeId}`);
      await expect(page.getByTestId('billing-notice-pending')).toBeVisible();
      await expect(page).not.toHaveURL(/payment=return/);
      await expect(page).toHaveURL(/tab=summary/);
      // The notice shows as soon as the return is read; the report itself starts a moment later.
      await expect.poll(() => reports.length, { message: 'the return to be reported' }).toBe(1);
      await waitForReturnRecorded(page);
    });

    await test.step('a reload during the wait does not report again and the wait goes on', async () => {
      // A report is started when the page mounts, before its summary read answers: once that read has
      // answered and been drawn, a second report would already be in the count.
      await reloadAfterSummaryRead(page);
      await expect(page.getByTestId('billing-notice-pending')).toBeVisible();
      expect(reports).toHaveLength(1);
    });

    await test.step('while a payment waits the Plano tab has no action pane and no caption', async () => {
      await openBillingTab(page, 'plan');
      await expect(page.getByTestId('billing-plan-payment-pending')).toBeVisible();
      await expect(page.getByTestId('action-pane-desktop')).toHaveCount(0);
      expect(await layoutColumns(page)).toBe(1);
      await openBillingTab(page, 'summary');
    });

    await test.step('the payment arrives and the wait ends on its own, with no reload', async () => {
      await payOpenCharge(tenantId);
      await expect(page.getByTestId('billing-notice-pending')).toHaveCount(0, { timeout: 20_000 });
      await expect(summaryTab(page)).toBeVisible();
      await waitForFirstChargePaid(page);
      expect((await readSummary(page)).openCharge).toBeNull();
      expect(reports).toHaveLength(1);
    });
  });

  // A provider may ignore the return address Ikaro gives it (whether Asaas honours it is only known once
  // the real adapter runs, M26-S37): "Pagar agora" also leaves a marker in the browser, and the page
  // reports the return from either. The 60 s window is driven through the page clock, never a sleep.
  test('a provider that ignores the return address still reports the return, and the refresh shows only after the window', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(120_000);
    const { page, tenantId, reports } = await managerWithFirstInvoice(
      browser,
      clock,
      'e2e-pay-marker',
    );
    await page.clock.install();
    await openBillingPage(page);
    await paneButton(page, 'pay').click();
    await expect(page.getByTestId('fake-hosted-page')).toBeVisible();

    await test.step('coming back with no parameters at all reports the return once', async () => {
      await page.goto('/dashboard/billing');
      await expect(page.getByTestId('billing-notice-pending')).toBeVisible();
      // The notice shows as soon as the return is read; the report itself starts a moment later.
      await expect.poll(() => reports.length, { message: 'the return to be reported' }).toBe(1);
      await waitForReturnRecorded(page);
      expect(reports).toHaveLength(1);
    });

    await test.step('inside the window there is no manual refresh; after it the page says it is still processing', async () => {
      await expect(paneButton(page, 'refresh')).toHaveCount(0);
      await passTheWaitWindow(
        page,
        page.getByTestId('billing-notice-still-processing'),
        paneButton(page, 'refresh'),
      );
    });

    await test.step('"Atualizar agora" reads the summary and the paid state appears', async () => {
      await payOpenCharge(tenantId);
      // The manual refresh is offered, and pressing it reads the summary. The page may also have caught
      // the payment by itself a moment earlier (its own read), in which case the button is already gone.
      const refresh = paneButton(page, 'refresh');
      await expect(async () => {
        if ((await refresh.count()) > 0 && (await refresh.isEnabled())) {
          await refresh.click({ timeout: 2_000 });
        }
        await expect(page.getByTestId('billing-notice-still-processing')).toHaveCount(0, {
          timeout: 1_500,
        });
      }).toPass({ timeout: 20_000 });
      await waitForFirstChargePaid(page);
      expect(reports).toHaveLength(1);
    });
  });

  // UC-119 A3. The Back button returns to the page with nothing paid. A full page load cannot tell Back
  // from a return (the marker is all it has), so it reports a return and waits, exactly as for a payment
  // in clearing; once the window ends "Tentar pagar novamente" is offered and opens the provider again.
  // (M26-S28's note asks for no pending state after a Back; that holds only for a page restored from the
  // browser's back/forward cache with its state intact, which headless Chromium does not do. Recorded in
  // the PR for the owner.)
  test('going back from the provider page without paying waits, then offers to try again', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(120_000);
    const { page, reports } = await managerWithFirstInvoice(browser, clock, 'e2e-pay-back');
    await page.clock.install();
    await openBillingPage(page);
    await paneButton(page, 'pay').click();
    await expect(page.getByTestId('fake-hosted-page')).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard\/billing$/);
    await expect(page.getByTestId('billing-notice-pending')).toBeVisible();
    await expect.poll(() => reports.length, { message: 'the return to be reported' }).toBe(1);
    // Nothing was paid: the charge is still open on the server.
    await waitForReturnRecorded(page);
    expect((await readSummary(page)).openCharge?.status).toBe('PENDING');

    await passTheWaitWindow(page, paneButton(page, 'retry'));
    await paneButton(page, 'retry').click();
    await expect(page.getByTestId('fake-hosted-page')).toBeVisible();
  });

  // A report lost on the way (the request fails): the page sends it again and the wait still ends paid.
  test('a lost payment-return report is sent again and the wait still ends paid', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(120_000);
    const { page, tenantId, chargeId, reports } = await managerWithFirstInvoice(
      browser,
      clock,
      'e2e-pay-lost',
    );
    let aborted = 0;
    await page.route('**/payment-return', async (route) => {
      if (aborted === 0) {
        aborted += 1;
        await route.abort('failed');
        return;
      }
      await route.continue();
    });

    await page.goto(`/dashboard/billing?payment=return&charge=${chargeId}`);
    await expect
      .poll(() => reports.length, { message: 'the report to be sent again' })
      .toBeGreaterThanOrEqual(2);
    expect(aborted).toBe(1);
    await waitForReturnRecorded(page);

    await payOpenCharge(tenantId);
    await expect(page.getByTestId('billing-notice-pending')).toHaveCount(0, { timeout: 20_000 });
    await waitForFirstChargePaid(page);
  });

  // A trial that never paid and was canceled can come back by paying one month: the recovery charge opens
  // with no dev clock. The account must end ACTIVE WITH its features (its selection waited for the trial's
  // end, so the payment has to bring it back) and a billing page that still works.
  test('a canceled trial that pays its recovery charge ends active with its features and a working billing page', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { page, tenantId, chargeId } = await managerWithCanceledTrialRecoveryCharge(
      browser,
      'e2e-pay-trial',
    );
    await openBillingPage(page);
    await expect(statusBadge(page)).toHaveText('Suspensa');

    await payNowAndReturn(page, tenantId, chargeId);
    await waitForStatus(page, 'ACTIVE');
    await expectAccess(tenantId, { operational: true });

    await test.step('every feature of the selection is entitled, not only the status', async () => {
      await expectFeatures(tenantId, ['BOOKING', 'CHATBOT', 'HOTSITE', 'LEAD_FORM', 'LOYALTY']);
    });

    await test.step('the billing page reads its own summary and shows the active account', async () => {
      await openBillingPage(page);
      await expect(statusBadge(page)).toHaveText('Ativa');
      expect((await readSummary(page)).openCharge).toBeNull();
    });
  });

  // The recovery charge of an account suspended for non-payment, through the same return: it waits for the
  // confirmation (and, while it waits, the Plano tab has no pane), then the account is restored.
  test('the recovery charge of a suspended account: the return waits, the payment restores the account', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(180_000);
    const { page, tenantId, chargeId, reports } = await managerWithSuspendedRecoveryCharge(
      browser,
      clock,
      'e2e-pay-recov',
    );
    await openBillingPage(page);
    await paneButton(page, 'pay').click();
    await expect(page.getByTestId('fake-hosted-page')).toBeVisible();

    await page.goto(`/dashboard/billing?tab=summary&payment=return&charge=${chargeId}`);
    await expect(page.getByTestId('billing-notice-pending')).toBeVisible();
    await expect.poll(() => reports.length, { message: 'the return to be reported' }).toBe(1);
    await waitForReturnRecorded(page);

    await test.step('while it waits the Plano tab has no action pane and no caption', async () => {
      await openBillingTab(page, 'plan');
      await expect(page.getByTestId('billing-plan-payment-pending')).toBeVisible();
      await expect(page.getByTestId('action-pane-desktop')).toHaveCount(0);
      expect(await layoutColumns(page)).toBe(1);
      await openBillingTab(page, 'summary');
    });

    await payOpenCharge(tenantId);
    await expect(page.getByTestId('billing-notice-pending')).toHaveCount(0, { timeout: 20_000 });
    await waitForStatus(page, 'ACTIVE');
    await expectAccess(tenantId, { operational: true });
    await expectFeatures(tenantId, ['BOOKING', 'CHATBOT', 'HOTSITE', 'LEAD_FORM', 'LOYALTY']);
  });
});
