// @tier critical
// @area billing, staff-agenda

import { expect } from '@playwright/test';
import {
  advancePastTrialEnd,
  clockTest as test,
  closeActorPages,
  expectNoSubscriptionBanner,
  issueNextCharge,
  newActorPage,
  openBillingPage,
  paneButton,
  payNowAndReturn,
  readSummary,
  saveBillingAddress,
  signInFirstManager,
  signUpThroughUi,
  statusBadge,
  stubHostedPaymentPage,
  subscriptionBanner,
  uniqueSignupIdentity,
  waitForFirstChargePaid,
} from './helpers/billing';

// The money loop on a tenant a VISITOR created (M26-S35, decided at story-discovery): the operator
// path of `billing-money-loop.spec.ts` registers its tenant as `OPERATOR`, so the self-signup path
// (a `SELF_SIGNUP` registration, the first manager invited by the signup use case, the tax id the
// owner typed) would otherwise never be carried from the first click to a paid, active subscription.
//
// Google cannot run here: the Google step is the dev signup session, and the sign-in after the
// account-created page is the dev login of the signup tenant. The one-click Google sign-in action
// itself is exercised up to its OAuth redirect in `ikaro-trial-signup.spec.ts`.

test.afterEach(closeActorPages);

test.describe('billing: the self-signup tenant', () => {
  test('a visitor signs up, the first manager confirms the plan and pays, and the account ends ACTIVE', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(240_000);
    const identity = uniqueSignupIdentity('e2e-self');
    const page = await newActorPage(browser);

    await test.step('the visitor signs up through the form and the account is created', async () => {
      await signUpThroughUi(page, identity);
      await expect(page.getByTestId('trial-created')).toBeVisible();
    });

    const tenantId =
      await test.step('the first manager signs in and lands on a trial dashboard', async () => {
        const id = await signInFirstManager(page, identity);
        await stubHostedPaymentPage(page);
        // The signup collected the tax id but not the address, and a missing address outranks the
        // unconfirmed plan: the dashboard's first ask is "Dados de cobrança".
        await page.goto('/dashboard/bookings');
        await expect(subscriptionBanner(page)).toHaveAttribute('data-kind', 'ADDRESS_REQUIRED');
        await openBillingPage(page);
        await expect(statusBadge(page)).toHaveText('Em teste');
        return id;
      });

    await test.step('the address is the one thing the signup did not collect: the plan is confirmed once it is saved', async () => {
      // The tax id came from the signup form; only the address is missing.
      expect((await readSummary(page)).addressRequired).toBe(true);
      await saveBillingAddress(page);
      await page.goto('/dashboard/bookings');
      await expect(subscriptionBanner(page)).toHaveAttribute('data-kind', 'PLAN_UNCONFIRMED');
      await openBillingPage(page, 'plan');
      await paneButton(page, 'save').click();
      await expect
        .poll(async () => (await readSummary(page)).planConfirmationRequired, {
          message: 'the plan to be confirmed',
        })
        .toBe(false);
    });

    await test.step('ten days before the trial ends the invoice exists and the manager pays it', async () => {
      const charge = await issueNextCharge(page, clock);
      await openBillingPage(page);
      await expect(page.getByTestId('billing-open-charge')).toBeVisible();
      await payNowAndReturn(page, tenantId, charge.id);
      await waitForFirstChargePaid(page);
    });

    await test.step('the trial ends and the self-signup subscription is ACTIVE', async () => {
      await advancePastTrialEnd(page, clock);
      await openBillingPage(page);
      await expect(statusBadge(page)).toHaveText('Ativa');
      await expectNoSubscriptionBanner(page, '/dashboard/bookings');
    });
  });
});
