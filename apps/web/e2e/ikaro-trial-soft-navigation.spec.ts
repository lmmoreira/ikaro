// @tier standard
// @area billing

import { expect, test } from '@playwright/test';
import {
  newActorPage,
  publishOwnerSignupCta,
  signInAsOwnerManager,
  snapshotOwnerHotsite,
  startSignupSession,
  uniqueSignupIdentity,
  waitForTurnstileToken,
  closeActorPages,
} from './helpers/billing';

// M26-S33's soft-navigation check, owned here (M26-S35): a visitor who arrives at the signup form by
// CLIENT-SIDE navigation from the owner's hotsite still gets the Turnstile widget. A Content-Security-
// Policy is only re-read on a fresh top-level navigation, so an allowance for Cloudflare that exists on
// `/ikaro-trial` but not on the hotsite it is reached from would work for a typed address and fail for
// the real journey, which jsdom and a direct `goto` cannot show (`docs/ENGINEERING_RULES_FRONTEND.md` §
// CSP allowances for a new external UI resource). Kept apart from `guest-lead-form.spec.ts`: other route,
// other fixtures. The owner's hotsite is shared state, so the CTA this adds is taken off again.

// The seeded owner hotsite is the one every spec of this file reads and changes.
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

test('the Turnstile widget loads when the visitor reaches the signup form from the hotsite CTA', async ({
  browser,
}) => {
  const ownerPage = await newActorPage(browser);
  await signInAsOwnerManager(ownerPage);
  // The undo is armed before anything changes: a publish that stalls until the timeout is still undone.
  restoreHotsite = await snapshotOwnerHotsite(ownerPage);
  await publishOwnerSignupCta(ownerPage, {
    title: 'Teste grátis por 14 dias',
    ctaLabel: 'Começar teste grátis',
  });

  const visitor = await newActorPage(browser);
  // The Google step is the dev signup session: the form (and its widget) is only drawn with one.
  await startSignupSession(visitor, uniqueSignupIdentity('e2e-soft'));

  await test.step('the visitor opens the hotsite and follows the CTA by client navigation', async () => {
    await visitor.goto('/ikaro');
    // A mark on THIS document: it survives a client-side navigation and is gone after a full page load, so
    // the URL and visibility checks below cannot pass through a reload that would use the destination's own
    // Content-Security-Policy and prove nothing about the hotsite's.
    await visitor.evaluate(() => {
      (window as unknown as { __softNav: string }).__softNav = 'from-the-hotsite';
    });
    const cta = visitor.locator('#trial-signup a[href="/ikaro-trial"]');
    await expect(cta).toBeVisible();
    await cta.click();
    await expect(visitor).toHaveURL(/\/ikaro-trial$/);
    await expect(visitor.getByTestId('trial-page')).toBeVisible();
    expect(
      await visitor.evaluate(() => (window as unknown as { __softNav?: string }).__softNav),
    ).toBe('from-the-hotsite');
  });

  await test.step('the start button reaches the form, still without a full page load', async () => {
    await visitor.getByTestId('trial-start').click();
    await expect(visitor).toHaveURL(/\/ikaro-trial\/signup$/);
    await expect(visitor.getByTestId('trial-signup-form')).toBeVisible();
    expect(
      await visitor.evaluate(() => (window as unknown as { __softNav?: string }).__softNav),
    ).toBe('from-the-hotsite');
  });

  await test.step('the widget answers: its script was allowed on every page the visitor came through', async () => {
    await waitForTurnstileToken(visitor);
    await expect(visitor.getByTestId('trial-turnstile-failed')).toHaveCount(0);
    await expect(visitor.getByTestId('trial-submit')).toBeEnabled();
  });
});
