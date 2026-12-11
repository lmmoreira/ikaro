import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import {
  clockTest as test,
  closeActorPages,
  issueNextCharge,
  layoutColumns,
  newActorPage,
  openBillingPage,
  openBillingTab,
  paneButton,
  payOpenCharge,
  provisionTenant,
  readSummary,
  readyTrialForFirstInvoice,
  reloadAfterSummaryRead,
  signInManager,
  stubHostedPaymentPage,
  summaryTab,
  waitForFirstChargePaid,
  type BillingClock,
} from './helpers/billing';

// "Pagar agora" and the way back from the provider's page (M26-S35, UC-119, the notes of M26-S28): what
// jsdom cannot show about the return, the stored marker, the Back button, a lost report and the wait.
// The charge is the trial's FIRST invoice, issued ten days before the trial ends (so each test moves the
// dev clock through the `clockTest` fixture); the hosted page is the fake provider's address, answered
// by a stub. Each test owns one tenant: paying changes the account.
//
// A canceled trial reactivated by paying would open a charge without moving the clock, but it ends
// `ACTIVE` with no entitled feature (found while writing this spec, see the PR), so it is not used.

test.afterEach(closeActorPages);

interface Scenario {
  readonly page: Page;
  readonly tenantId: string;
  readonly chargeId: string;
  // The `payment-return` requests the page sent, aborted ones included.
  readonly reports: string[];
}

// A manager with the first invoice open and a page that counts the `payment-return` reports it sends.
async function managerWithFirstInvoice(
  browser: Browser,
  clock: BillingClock,
  prefix: string,
): Promise<Scenario> {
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
  await readyTrialForFirstInvoice(page);
  const charge = await issueNextCharge(page, clock);
  return { page, tenantId: tenant.tenantId, chargeId: charge.id, reports };
}

// The page's 60 s wait window runs on the page clock. A jump forward only fires a timer that already
// exists, and the timer is armed a moment after the waiting notice appears, so the jump is repeated until
// the window has ended and every sign of it is on screen in the SAME look (what `ended` shows), instead of
// being timed against React's effects.
async function passTheWaitWindow(page: Page, ...ended: Locator[]): Promise<void> {
  await expect(async () => {
    await page.clock.fastForward(61_000);
    for (const sign of ended) await expect(sign).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 30_000 });
}

async function waitForReturnRecorded(page: Page): Promise<void> {
  await expect
    .poll(async () => (await readSummary(page)).paymentConfirmationPending, {
      message: 'the server to record the return',
    })
    .toBe(true);
}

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
});
