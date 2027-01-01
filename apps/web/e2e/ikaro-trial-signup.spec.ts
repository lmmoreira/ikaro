// @tier critical
// @area billing, staff-agenda

import { expect, test } from '@playwright/test';
import { loginAsCustomer, uniqueTestEmail } from './helpers/auth';
import {
  assertCleanClockNow,
  closeActorPages,
  fillSignupForm,
  newActorPage,
  openBillingPage,
  paneButton,
  signInAsOwnerManager,
  signInFirstManager,
  snapshotOwnerHotsite,
  startSignupSession,
  statusBadge,
  submitSignupForm,
  subscriptionBanner,
  uniqueSignupIdentity,
  unpublishOwnerHotsite,
} from './helpers/billing';

// UC-127 and UC-128 as a visitor lives them (M26-S35, M26-S33's pages), against the real BFF and backend:
// the price table, the Google step, the form, the Terms and Privacy texts, Turnstile (Cloudflare's
// always-pass TEST sitekey), the tenant created, the account-created page with its resend and its
// one-click sign-in, and the first manager's first minutes in a trial dashboard. The Google step is the
// dev signup session; the sign-in after it is the dev login of the new tenant. Google itself is never
// reached. The unverified-Google-email page has no E2E: the dev issuer cannot produce an unverified
// profile (S33's unit spec covers it). The self-signup tenant's money loop is
// `billing-self-signup-loop.spec.ts`.

test.describe.configure({ mode: 'serial' });

let restoreHotsite: (() => Promise<void>) | undefined;

test.afterEach(async () => {
  try {
    await restoreHotsite?.();
  } finally {
    restoreHotsite = undefined;
    await closeActorPages();
  }
});

test.describe('the self-signup journey', () => {
  test('a visitor signs up, finds the account created, resends the invitation and enters as the first manager', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const identity = uniqueSignupIdentity('e2e-signup');
    const page = await newActorPage(browser);
    // A tenant born while the dev clock is moved would start in the wrong time (see `signUpThroughUi`).
    await assertCleanClockNow();

    await test.step('the details page shows the price table and the start button', async () => {
      await page.goto('/ikaro-trial');
      await expect(page.getByTestId('trial-prices')).toBeVisible();
      await expect(page.getByTestId('trial-price-row').first()).toBeVisible();
      await page.getByTestId('trial-start').click();
      await expect(page).toHaveURL(/\/ikaro-trial\/signup$/);
    });

    await test.step('without a Google session the next step is the Google sign-in', async () => {
      await expect(page.getByTestId('trial-google-step')).toBeVisible();
      await expect(page.getByTestId('trial-google-button')).toBeVisible();
    });

    await test.step('with the session the business form opens, showing the Google account read-only', async () => {
      await startSignupSession(page, identity);
      await page.goto('/ikaro-trial/signup');
      await expect(page.getByTestId('trial-signup-form')).toBeVisible();
      await expect(page.getByTestId('trial-session-email')).toHaveText(identity.email);
      await fillSignupForm(page, identity);
    });

    await test.step('Terms of Use and Privacy Policy open their hosted texts from the checkbox', async () => {
      for (const path of ['terms', 'privacy'] as const) {
        const [legal] = await Promise.all([
          page.context().waitForEvent('page'),
          page.locator(`a[href^="/ikaro-trial/${path}"]`).click(),
        ]);
        await expect(legal).toHaveURL(new RegExp(`/ikaro-trial/${path}\\?v=`));
        await expect(legal.getByTestId('legal-title')).toBeVisible();
        // The hosted text itself, not only its title: at least one section with a heading and a paragraph
        // (a page that lost its body would keep a title and a back button).
        await expect(legal.getByTestId('trial-page').locator('section h2').first()).toBeVisible();
        await expect(legal.getByTestId('trial-page').locator('section p').first()).toBeVisible();
        await expect(legal.getByTestId('legal-back')).toBeVisible();
        await legal.close();
      }
    });

    await test.step('Turnstile answers and the form creates the account', async () => {
      await submitSignupForm(page, identity);
      await expect(page.getByTestId('trial-created')).toBeVisible();
    });

    await test.step('the invitation can be sent again and then the one-click sign-in is offered', async () => {
      await page.getByTestId('trial-resend').click();
      // The resend answered "sent" (not just the sign-in card, which the page draws either way).
      await expect(page.getByTestId('trial-resend-sent')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('trial-sign-in-card')).toBeVisible();
    });

    await test.step('the one-click "Entrar com Google" starts the OAuth flow for this tenant (Google itself is intercepted)', async () => {
      const googleRequest = page.waitForRequest((request) =>
        request.url().startsWith('https://accounts.google.com/'),
      );
      await page.route('https://accounts.google.com/**', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: '<html><body>google</body></html>',
        }),
      );
      await page.getByTestId('trial-google-sign-in').click();

      const url = new URL((await googleRequest).url());
      // The client id is the environment's own (CI uses a test one), so it is only required to be there.
      expect(url.searchParams.get('client_id')).toBeTruthy();
      expect(url.searchParams.get('state')).not.toBeNull();
      expect(url.searchParams.get('redirect_uri')).toContain('/auth/google/callback');
    });

    await test.step('the new manager signs in and lands on a trial dashboard that asks for the billing address first and offers to confirm the plan', async () => {
      await signInFirstManager(page, identity);
      await page.goto('/dashboard/bookings');
      await expect(subscriptionBanner(page)).toHaveAttribute('data-kind', 'ADDRESS_REQUIRED');
      await openBillingPage(page);
      await expect(statusBadge(page)).toHaveText('Em teste');
      // The Resumo's primary action for an unconfirmed trial plan.
      await expect(paneButton(page, 'confirm-plan')).toBeVisible();
    });
  });

  // UC-128: the pages belong to Ikaro's own tenant and are served whether or not its hotsite is published,
  // and a visitor who is already signed in to that tenant as a customer with an unfinished profile is not
  // stopped by the profile-completion prompt every other page of the slug draws.
  test("the pages are served while Ikaro's hotsite is a draft, and a customer with an unfinished profile is not blocked", async ({
    browser,
  }) => {
    const ownerPage = await newActorPage(browser);
    await signInAsOwnerManager(ownerPage);
    // The undo is armed before anything changes.
    restoreHotsite = await snapshotOwnerHotsite(ownerPage);
    await unpublishOwnerHotsite(ownerPage);

    await test.step('a draft hotsite still serves the details and signup pages', async () => {
      const visitor = await newActorPage(browser);
      await visitor.goto('/ikaro-trial');
      await expect(visitor.getByTestId('trial-page')).toBeVisible();
      await visitor.goto('/ikaro-trial/signup');
      await expect(visitor.getByTestId('trial-page')).toBeVisible();
    });

    await test.step('a signed-in customer of the owner tenant with no profile yet is not intercepted', async () => {
      const customer = await newActorPage(browser);
      await loginAsCustomer(customer, uniqueTestEmail('trial-visitor'), 'ikaro');

      // A positive control first: on any other page of the slug THIS customer is stopped by the prompt,
      // so the profile is incomplete and the prompt works.
      await customer.goto('/ikaro');
      await expect(customer.getByTestId('information-completion-prompt')).toBeVisible();

      // Then the signup pages: the prompt is suppressed for them BEFORE it reads the profile, so there
      // is no read to wait for; what proves the absence is that the same customer, who was stopped a
      // moment ago, triggers no profile read here and nothing is drawn once the page has painted.
      let profileReads = 0;
      customer.on('request', (request) => {
        if (request.url().includes('/api/customers/me')) profileReads += 1;
      });
      await customer.goto('/ikaro-trial');
      await expect(customer.getByTestId('trial-page')).toBeVisible();
      await customer.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      );
      expect(profileReads).toBe(0);
      await expect(customer.getByTestId('information-completion-prompt')).toHaveCount(0);
    });
  });
});
