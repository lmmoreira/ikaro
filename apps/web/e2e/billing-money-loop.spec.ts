// @tier critical
// @area billing, staff-agenda

import { expect } from '@playwright/test';
import {
  addDays,
  advancePastTrialEnd,
  clockTest as test,
  closeActorPages,
  expectAccess,
  expectFeatures,
  expectNoSubscriptionBanner,
  expectOnlyBillingNavEnabled,
  issueNextCharge,
  letPeriodGoUnpaid,
  localDateOfInstant,
  newActorPage,
  openBillingPage,
  openBillingTab,
  paneButton,
  payNowAndReturn,
  planSwitch,
  provisionTenant,
  readSummary,
  reachSuspendedForNonPayment,
  refundPaidCharge,
  saveBillingIdentity,
  signInManager,
  statusBadge,
  stubHostedPaymentPage,
  subscriptionBanner,
  suspendForNonPayment,
  waitForFirstChargePaid,
  waitForOpenCharge,
  waitForStatus,
} from './helpers/billing';

// The money loop (M26-S35, UC-113 to UC-121, UC-136 A14): a trial tenant registered by the operator
// walks the whole status ladder on the fake provider, and the page is asserted at each rung. Time
// moves only through the `clockTest` fixture (reset before and after each test); provider events
// only through `simulate`; the jobs through their cron publishers, awaited by polling.
//
// The banner reads a summary the browser caches, so every banner assertion follows a fresh `goto`.

const BANNER_SECTION = '/dashboard/bookings';

test.afterEach(closeActorPages);

test.describe('billing money loop', () => {
  test('a trial pays its first invoice, stays active, misses a payment, is suspended, recovers and survives a refund', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(240_000);
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-loop' });
    const page = await newActorPage(browser);
    await signInManager(page, tenant);
    await stubHostedPaymentPage(page);
    // A BR charge needs a tax id and an address; the operator route gave the tenant neither.
    await saveBillingIdentity(page);

    await test.step('trial: the plan is unconfirmed and the dashboard asks for it', async () => {
      await page.goto(BANNER_SECTION);
      await expect(subscriptionBanner(page)).toHaveAttribute('data-kind', 'PLAN_UNCONFIRMED');
      await openBillingPage(page);
      await expect(statusBadge(page)).toHaveText('Em teste');
    });

    await test.step('confirm the plan on the Plano tab', async () => {
      await openBillingTab(page, 'plan');
      await expect(paneButton(page, 'save')).toBeEnabled();
      await paneButton(page, 'save').click();
      await expect
        .poll(async () => (await readSummary(page)).planConfirmationRequired, {
          message: 'the plan to be confirmed',
        })
        .toBe(false);
      await page.goto(BANNER_SECTION);
      await expect(subscriptionBanner(page)).toHaveAttribute('data-kind', 'TRIAL_PLAN_CONFIRMED');
    });

    const firstCharge =
      await test.step('ten days before the trial ends the first invoice exists', async () => {
        // The invoice is generated ten days before the trial's last day, not on any other day.
        const scheduled = await readSummary(page);
        expect(scheduled.nextInvoiceIssuesAt).not.toBeNull();
        expect(addDays(scheduled.nextInvoiceIssuesAt!, 10)).toBe(
          localDateOfInstant(scheduled.trialEndsAt!, scheduled.timezone),
        );
        const charge = await issueNextCharge(page, clock);
        await page.goto(BANNER_SECTION);
        await expect(subscriptionBanner(page)).toHaveAttribute('data-kind', 'TRIAL_INVOICE_OPEN');
        await openBillingPage(page);
        await expect(page.getByTestId('billing-open-charge')).toBeVisible();
        await expect(paneButton(page, 'pay')).toBeEnabled();
        return charge;
      });

    await test.step('Pagar agora: the hosted page, the payment, the way back', async () => {
      await payNowAndReturn(page, tenant.tenantId, firstCharge.id);
      await waitForFirstChargePaid(page);
      await openBillingPage(page);
      await expect(page.getByTestId('billing-open-charge')).toHaveCount(0);
      await expect(statusBadge(page)).toHaveText('Em teste');
      await expectNoSubscriptionBanner(page, BANNER_SECTION);
    });

    await test.step('the trial ends and the paid subscription is ACTIVE', async () => {
      await advancePastTrialEnd(page, clock);
      await openBillingPage(page);
      await expect(statusBadge(page)).toHaveText('Ativa');
    });

    await test.step('a later period goes unpaid: PAST_DUE with its banner and the overdue charge', async () => {
      await letPeriodGoUnpaid(page, clock, tenant.tenantId);
      await page.goto(BANNER_SECTION);
      await expect(subscriptionBanner(page)).toHaveAttribute('data-kind', 'PAST_DUE');
      await openBillingPage(page);
      await expect(statusBadge(page)).toHaveText('Em atraso');
      await expect(page.getByTestId('billing-notice-past-due')).toBeVisible();
      await expect(page.getByTestId('billing-open-charge')).toBeVisible();
    });

    await test.step('the grace period runs out: SUSPENDED for non-payment with the recovery charge', async () => {
      await suspendForNonPayment(page, clock);
      await openBillingPage(page);
      await expect(statusBadge(page)).toHaveText('Suspensa');
      await expect(page.getByTestId('billing-notice-suspended')).toContainText(
        'falta de pagamento',
      );
      await expect(paneButton(page, 'pay')).toBeEnabled();
      // The billing page is the only page left: every other entry is disabled and routes land here.
      await expectOnlyBillingNavEnabled(page);
      await page.goto('/dashboard/schedule');
      await expect(page).toHaveURL(/\/dashboard\/billing$/);
    });

    await test.step('paying the recovery charge restores the account', async () => {
      const recovery = await waitForOpenCharge(page, 'RECOVERY');
      await openBillingPage(page);
      await payNowAndReturn(page, tenant.tenantId, recovery.id);
      await waitForStatus(page, 'ACTIVE');
      await expectAccess(tenant.tenantId, { operational: true });
      await openBillingPage(page);
      await expect(statusBadge(page)).toHaveText('Ativa');
      await page.goto('/dashboard/schedule');
      await expect(page).toHaveURL(/\/dashboard\/schedule/);
    });

    await test.step('a refund of the payment suspends the account for PAYMENT_REVERSED, and paying again restores it', async () => {
      await refundPaidCharge(tenant.tenantId);
      await waitForStatus(page, 'SUSPENDED');
      const recovery = await waitForOpenCharge(page, 'RECOVERY');
      await openBillingPage(page);
      await expect(statusBadge(page)).toHaveText('Suspensa');
      await expect(page.getByTestId('billing-notice-suspended')).toContainText('estornado');
      await payNowAndReturn(page, tenant.tenantId, recovery.id);
      await waitForStatus(page, 'ACTIVE');
    });
  });

  // UC-136 A14: a manager suspended for non-payment may choose a smaller plan before paying. The
  // open recovery charge is re-issued at the lower amount, paying it restores the account, and only
  // the saved features are entitled. A scenario of its own: it needs a tenant that is suspended, not
  // one that goes on to pay the full amount.
  test('a suspended manager removes a feature before paying: the recovery charge is re-issued lower', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(240_000);
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-a14' });
    const page = await newActorPage(browser);
    await signInManager(page, tenant);
    await stubHostedPaymentPage(page);
    const recovery = await reachSuspendedForNonPayment(page, clock, tenant.tenantId);

    await openBillingPage(page, 'plan');
    await expect(page.getByTestId('billing-plan-payment-suspended')).toBeVisible();
    await expect(planSwitch(page, 'LEAD_FORM')).toBeChecked();
    await planSwitch(page, 'LEAD_FORM').click();
    await expect(planSwitch(page, 'LEAD_FORM')).not.toBeChecked();
    await paneButton(page, 'save').click();

    await expect
      .poll(async () => (await readSummary(page)).openCharge?.amountMinor ?? Infinity, {
        message: 'the recovery charge to be re-issued at the lower amount',
      })
      .toBeLessThan(recovery.amountMinor);

    await openBillingPage(page);
    const reissued = await waitForOpenCharge(page, 'RECOVERY');
    expect(reissued.amountMinor).toBeLessThan(recovery.amountMinor);
    await payNowAndReturn(page, tenant.tenantId, reissued.id);
    await waitForStatus(page, 'ACTIVE');
    await expectAccess(tenant.tenantId, { operational: true });
    // What the tenant is ENTITLED to (the backend's access answer, which every guard reads), not only
    // what the plan echoes: the removed feature is gone and the others are kept.
    await expectFeatures(tenant.tenantId, ['HOTSITE', 'BOOKING', 'LOYALTY', 'CHATBOT']);
    const summary = await readSummary(page);
    expect(summary.items.map((item) => item.featureKey)).not.toContain('LEAD_FORM');
  });
});
