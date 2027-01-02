// @tier standard
// @area billing, booking

import { expect, test } from '@playwright/test';
import { uniqueTestEmail } from './helpers/auth';
import {
  closeActorPages,
  joinTenants,
  newActorPage,
  openBillingPage,
  paneButton,
  planSwitch,
  provisionTenant,
  readPlan,
  readSummary,
  saveBillingIdentity,
  seedBooking,
  seedService,
  signInManager,
} from './helpers/billing';

// The Plano tab against the real BFF and backend (M26-S35, UC-136): the trial's first paid selection,
// the live preview, the save, and the removal a live booking blocks (A11). The rows, the totals and the
// copy are Vitest's (`BillingPlanTab.spec.tsx`, `usePlanEditor`); the browser proves the round trip.
// Every scenario is on a trial, which needs no dev clock: a change takes effect when the trial ends.
// The paid periods (a change that starts next period, a payment-suspended manager's smaller plan) are
// in `billing-money-loop.spec.ts`. Each test owns one tenant.

test.afterEach(closeActorPages);

test.describe('billing plan', () => {
  test('a trial manager removes a feature, sees the preview and confirms the plan with that selection', async ({
    browser,
  }) => {
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-bill-plan' });
    const page = await newActorPage(browser);
    await signInManager(page, tenant);
    await saveBillingIdentity(page);
    await openBillingPage(page, 'plan');

    const before = await readPlan(page);
    if (before.provisioning) throw new Error('the plan is still provisioning');
    const totalBefore = before.totalMinor;
    expect(totalBefore).not.toBeNull();

    await test.step('the trial plan is unconfirmed: the prompt asks for it and the pane says so', async () => {
      await expect(page.getByTestId('billing-plan-confirm-prompt')).toBeVisible();
      await expect(paneButton(page, 'save')).toBeEnabled();
      await expect(paneButton(page, 'revert')).toBeDisabled();
    });

    await test.step('switching a feature off shows what changes and the new total', async () => {
      await expect(planSwitch(page, 'LEAD_FORM')).toBeChecked();
      await planSwitch(page, 'LEAD_FORM').click();
      await expect(planSwitch(page, 'LEAD_FORM')).not.toBeChecked();

      await expect(page.getByTestId('billing-plan-changes')).toBeVisible();
      await expect(page.getByTestId('billing-plan-change')).toHaveCount(1);
      await expect(
        page.getByTestId('billing-plan-changes').getByTestId('billing-plan-total'),
      ).toBeVisible();
      await expect(paneButton(page, 'revert')).toBeEnabled();
    });

    await test.step('the revert button gives the selection back', async () => {
      await paneButton(page, 'revert').click();
      await expect(planSwitch(page, 'LEAD_FORM')).toBeChecked();
      await expect(paneButton(page, 'revert')).toBeDisabled();
      await planSwitch(page, 'LEAD_FORM').click();
    });

    await test.step('saving confirms the plan with the smaller selection and lowers the total', async () => {
      await paneButton(page, 'save').click();
      await expect(page.getByTestId('billing-plan-feedback')).toBeVisible();

      await expect
        .poll(async () => (await readSummary(page)).planConfirmationRequired, {
          message: 'the plan to be confirmed',
        })
        .toBe(false);
      const after = await readPlan(page);
      if (after.provisioning) throw new Error('the plan is still provisioning');
      expect(after.trial.planConfirmed).toBe(true);
      expect(after.totalMinor).toBeLessThan(totalBefore!);
      await expect(page.getByTestId('billing-plan-confirm-prompt')).toHaveCount(0);
    });
  });

  // UC-136 A11: BOOKING cannot be removed while a booking would fall after the plan's new end. The tenant
  // holds a booking after the trial, so removing BOOKING is refused, the reason is shown and nothing is
  // saved.
  test('a manager cannot remove BOOKING while a live booking depends on it', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-bill-plan-block' });
    const managerPage = await newActorPage(browser);
    await signInManager(managerPage, tenant);
    await saveBillingIdentity(managerPage);
    const serviceId = await seedService(managerPage);

    const customerPage = await newActorPage(browser);
    const customerEmail = uniqueTestEmail('billing-plan');
    await joinTenants(customerPage, customerEmail, [tenant.slug]);
    // After the trial's end: the plan change takes effect when the trial ends, and this booking would
    // then fall outside the subscription.
    await seedBooking(customerPage, managerPage, tenant, {
      serviceId,
      customerEmail,
      daysAhead: 20,
      then: 'approve',
    });

    await openBillingPage(managerPage, 'plan');
    const planBefore = await readPlan(managerPage);
    if (planBefore.provisioning) throw new Error('the plan is still provisioning');
    // LOYALTY requires BOOKING, so BOOKING's switch stays locked until LOYALTY is off.
    await planSwitch(managerPage, 'LOYALTY').click();
    await planSwitch(managerPage, 'BOOKING').click();
    await expect(planSwitch(managerPage, 'BOOKING')).not.toBeChecked();
    await paneButton(managerPage, 'save').click();

    await expect(managerPage.getByTestId('billing-plan-in-use-blockers')).toBeVisible();
    // Nothing was saved: the plan is still unconfirmed and still holds BOOKING.
    expect((await readSummary(managerPage)).planConfirmationRequired).toBe(true);
    // The catalog (`features`) lists every feature whatever was selected, so it proves nothing: the
    // selection is what `scheduled` and the priced total hold, and both are as they were before the save.
    const planAfter = await readPlan(managerPage);
    if (planAfter.provisioning) throw new Error('the plan is still provisioning');
    expect(planAfter.scheduled).toEqual(planBefore.scheduled);
    expect(planAfter.totalMinor).toBe(planBefore.totalMinor);
  });
});
