import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { newActorPage, signInManager } from './tenant-seed';
import { provisionTenant } from './provisioning';
import { stubHostedPaymentPage } from './billing-page';
import {
  issueNextCharge,
  openRecoveryChargeOnTrial,
  reachSuspendedForNonPayment,
  readSummary,
  readyTrialForFirstInvoice,
} from './billing-seed';
import type { BillingClock } from './clock-scope';

// The setups and waits of the payment-flow specs (UC-119): a manager with one open charge, a page that
// counts the `payment-return` reports it sends, and the two waits that need the page's own timers.

export interface PayScenario {
  readonly page: Page;
  readonly tenantId: string;
  readonly chargeId: string;
  // The `payment-return` requests the page sent, aborted ones included.
  readonly reports: string[];
}

async function managerPage(browser: Browser, prefix: string) {
  const tenant = await provisionTenant({ exempt: false, prefix });
  const page = await newActorPage(browser);
  await signInManager(page, tenant);
  await stubHostedPaymentPage(page);
  const reports: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/payment-return')) {
      reports.push(request.url());
    }
  });
  return { tenant, page, reports };
}

// The trial's first invoice, issued ten days before the trial ends (so it moves the dev clock).
export async function managerWithFirstInvoice(
  browser: Browser,
  clock: BillingClock,
  prefix: string,
): Promise<PayScenario> {
  const { tenant, page, reports } = await managerPage(browser, prefix);
  await readyTrialForFirstInvoice(page);
  const charge = await issueNextCharge(page, clock);
  return { page, tenantId: tenant.tenantId, chargeId: charge.id, reports };
}

// The recovery charge of an account suspended for non-payment (so it moves the dev clock).
export async function managerWithSuspendedRecoveryCharge(
  browser: Browser,
  clock: BillingClock,
  prefix: string,
): Promise<PayScenario> {
  const { tenant, page, reports } = await managerPage(browser, prefix);
  const charge = await reachSuspendedForNonPayment(page, clock, tenant.tenantId);
  return { page, tenantId: tenant.tenantId, chargeId: charge.id, reports };
}

// The recovery charge of a trial that never paid and was canceled: reached with no dev clock at all.
export async function managerWithCanceledTrialRecoveryCharge(
  browser: Browser,
  prefix: string,
): Promise<PayScenario> {
  const { tenant, page, reports } = await managerPage(browser, prefix);
  const charge = await openRecoveryChargeOnTrial(page);
  return { page, tenantId: tenant.tenantId, chargeId: charge.id, reports };
}

// The page's 60 s wait window runs on the page clock. A jump forward only fires a timer that already
// exists, and the timer is armed a moment after the waiting notice appears, so the jump is repeated until
// the window has ended and every sign of it is on screen in the SAME look (what `ended` shows), instead of
// being timed against React's effects.
export async function passTheWaitWindow(page: Page, ...ended: Locator[]): Promise<void> {
  await expect(async () => {
    await page.clock.fastForward(61_000);
    for (const sign of ended) await expect(sign).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 30_000 });
}

// The server has recorded that the manager came back from the provider's page (the notice on screen
// shows as soon as the return is read, a moment before the report reaches the backend).
export async function waitForReturnRecorded(page: Page): Promise<void> {
  await expect
    .poll(async () => (await readSummary(page)).paymentConfirmationPending, {
      message: 'the server to record the return',
    })
    .toBe(true);
}
