import { expect, type APIResponse, type Page } from '@playwright/test';
import type {
  BillingChargesResponse,
  BillingIdentityResponse,
  BillingIdentityUpdateRequest,
  BillingPlanResponse,
  BillingPlanSaveResponse,
  BillingSummaryReadyResponse,
  BillingSummaryResponse,
  TenantAccessStatus,
} from '@ikaro/types';
import { BFF_URL, WEB_INTERNAL_KEY } from '../auth/shared';
import { daysUntilLocalDate, localDateOfInstant } from './billing-dates';
import { publishBillingCron, simulateProviderEvent } from './billing-simulate';
import type { BillingClock } from './clock-scope';
import { paneButton } from './billing-page';
import { uniqueValidCpf } from './signup-data';

// The state recipes of the billing E2E (M26-S13 decision 1: written once, here, over the dev
// primitives, never as a backend endpoint). Small steps a spec composes to walk ONE tenant up the
// status ladder, asserting the page at each rung; every step that waits for an asynchronous effect
// (a cron run only PUBLISHES its trigger) polls, never sleeps.
//
// Reads and writes go through the signed-in manager's own session against the BFF, exactly as the
// page does, so a recipe also exercises the real routes.

const POLL_TIMEOUT_MS = 30_000;
const HEADERS = { 'X-Web-Internal-Key': WEB_INTERNAL_KEY! };

async function readJson<T>(res: APIResponse, what: string): Promise<T> {
  if (!res.ok()) throw new Error(`${what} failed: ${res.status()} ${await res.text()}`);
  return (await res.json()) as T;
}

export async function readSummary(page: Page): Promise<BillingSummaryReadyResponse> {
  const body = await readJson<BillingSummaryResponse>(
    await page.request.get(`${BFF_URL}/billing/summary`, { headers: HEADERS }),
    'read the billing summary',
  );
  if (body.provisioning) throw new Error('the billing summary is still provisioning');
  return body;
}

export async function readCharges(page: Page): Promise<BillingChargesResponse> {
  return readJson<BillingChargesResponse>(
    await page.request.get(`${BFF_URL}/billing/charges`, { headers: HEADERS }),
    'read the billing charges',
  );
}

export async function readIdentity(page: Page): Promise<BillingIdentityResponse> {
  return readJson<BillingIdentityResponse>(
    await page.request.get(`${BFF_URL}/billing/identity`, { headers: HEADERS }),
    'read the billing identity',
  );
}

export async function readPlan(page: Page): Promise<BillingPlanResponse> {
  return readJson<BillingPlanResponse>(
    await page.request.get(`${BFF_URL}/billing/plan`, { headers: HEADERS }),
    'read the billing plan',
  );
}

// Saves the minimum a BR charge needs (UC-118): a valid CPF and a full address. A tenant provisioned by
// the operator route has neither, and its first charge is held until both exist.
export async function saveBillingIdentity(
  page: Page,
  overrides: BillingIdentityUpdateRequest = {},
): Promise<void> {
  const body: BillingIdentityUpdateRequest = {
    taxIdType: 'CPF',
    taxId: uniqueValidCpf(),
    legalName: 'E2E Legal Name',
    address: {
      street: 'Rua das Flores',
      number: '100',
      neighborhood: 'Centro',
      city: 'Belo Horizonte',
      state: 'MG',
      zipCode: '30130-000',
    },
    ...overrides,
  };
  await readJson(
    await page.request.put(`${BFF_URL}/billing/identity`, { headers: HEADERS, data: body }),
    'save the billing identity',
  );
}

// The address alone: a self-signup tenant already has the tax id its owner typed at signup.
export async function saveBillingAddress(page: Page): Promise<void> {
  await readJson(
    await page.request.put(`${BFF_URL}/billing/identity`, {
      headers: HEADERS,
      data: {
        address: {
          street: 'Rua das Flores',
          number: '100',
          neighborhood: 'Centro',
          city: 'Belo Horizonte',
          state: 'MG',
          zipCode: '30130-000',
        },
      },
    }),
    'save the billing address',
  );
}

// The first paid selection of a trial (UC-136 A13), without the page: the default selection (every
// trial feature) is confirmed as it is.
export async function confirmPlanViaApi(page: Page): Promise<void> {
  await readJson(
    await page.request.post(`${BFF_URL}/billing/plan/confirm`, { headers: HEADERS, data: {} }),
    'confirm the plan',
  );
}

export async function savePlanViaApi(
  page: Page,
  items: { featureKey: string; tier: string }[],
): Promise<BillingPlanSaveResponse> {
  return readJson<BillingPlanSaveResponse>(
    await page.request.put(`${BFF_URL}/billing/plan`, { headers: HEADERS, data: { items } }),
    'save the plan',
  );
}

export async function cancelViaApi(page: Page): Promise<void> {
  await readJson(
    await page.request.post(`${BFF_URL}/billing/cancel`, { headers: HEADERS, data: {} }),
    'cancel the subscription',
  );
}

export async function reactivateViaApi(page: Page): Promise<void> {
  await readJson(
    await page.request.post(`${BFF_URL}/billing/reactivate`, { headers: HEADERS, data: {} }),
    'reactivate the subscription',
  );
}

// ── waiting ──────────────────────────────────────────────────────────────────

export async function waitForStatus(
  page: Page,
  status: TenantAccessStatus,
  options: { timeoutMs?: number } = {},
): Promise<BillingSummaryReadyResponse> {
  await expect
    .poll(async () => (await readSummary(page)).status, {
      message: `the subscription to reach ${status}`,
      timeout: options.timeoutMs ?? POLL_TIMEOUT_MS,
    })
    .toBe(status);
  return readSummary(page);
}

export async function waitForOpenCharge(
  page: Page,
  kind?: 'PERIOD' | 'RECOVERY',
): Promise<NonNullable<BillingSummaryReadyResponse['openCharge']>> {
  await expect
    .poll(
      async () => {
        const open = (await readSummary(page)).openCharge;
        return open !== null && (kind === undefined || open.kind === kind) ? open.id : null;
      },
      { message: `an open ${kind ?? ''} charge`.replace('  ', ' '), timeout: POLL_TIMEOUT_MS },
    )
    .not.toBeNull();
  return (await readSummary(page)).openCharge!;
}

// ── time ─────────────────────────────────────────────────────────────────────

// Advances the dev clock to `targetDate` (`YYYY-MM-DD`, the tenant's calendar), keeping the local time
// of day. A target already reached advances nothing.
export async function advanceToLocalDate(
  page: Page,
  clock: BillingClock,
  targetDate: string,
): Promise<void> {
  const { timezone } = await readSummary(page);
  const now = Date.now() + (await clock.offsetMs());
  const days = daysUntilLocalDate(targetDate, now, timezone);
  if (days > 0) await clock.advance({ days });
}

async function advanceDaysPast(page: Page, clock: BillingClock, iso: string): Promise<void> {
  const { timezone } = await readSummary(page);
  await advanceToLocalDate(page, clock, localDateOfInstant(iso, timezone));
}

// ── recipes ──────────────────────────────────────────────────────────────────

// A trial manager's own setup: the billing identity a charge needs and the confirmed plan. After it the
// summary names the day the issue job generates the first invoice (`nextInvoiceIssuesAt`).
export async function readyTrialForFirstInvoice(page: Page): Promise<void> {
  await saveBillingIdentity(page);
  await confirmPlanViaApi(page);
}

// The issue day arrives, the issue job runs, the invoice exists with its payment link.
export async function issueNextCharge(
  page: Page,
  clock: BillingClock,
): Promise<NonNullable<BillingSummaryReadyResponse['openCharge']>> {
  const summary = await readSummary(page);
  if (summary.nextInvoiceIssuesAt === null) {
    throw new Error(
      'no invoice is scheduled to issue (is the plan confirmed and the address saved?)',
    );
  }
  await advanceToLocalDate(page, clock, summary.nextInvoiceIssuesAt);
  await publishBillingCron('billing-issue-charges');
  return waitForOpenCharge(page, 'PERIOD');
}

export async function payOpenCharge(tenantId: string): Promise<void> {
  await simulateProviderEvent({ tenantId, event: 'PAID_PIX' });
}

// "Pagar agora" as the manager does it: the pane button leaves the app for the provider's hosted page
// (the fake's address, answered by a stub), the provider reports the payment, and the manager comes
// back through the return address the provider would send them to.
export async function payNowAndReturn(
  page: Page,
  tenantId: string,
  chargeId: string,
): Promise<void> {
  await paneButton(page, 'pay').click();
  await expect(page.getByTestId('fake-hosted-page')).toBeVisible();
  await payOpenCharge(tenantId);
  await page.goto(`/dashboard/billing?payment=return&charge=${chargeId}`);
}

// The first invoice is paid while the subscription is still `TRIALING`.
export async function waitForFirstChargePaid(page: Page): Promise<void> {
  await expect
    .poll(async () => (await readSummary(page)).firstChargePaid, {
      message: 'the first charge to be paid',
      timeout: POLL_TIMEOUT_MS,
    })
    .toBe(true);
}

// The first invoice is paid and the trial ends: the status sweep moves a paid trial to `ACTIVE`.
export async function advancePastTrialEnd(page: Page, clock: BillingClock): Promise<void> {
  const { trialEndsAt } = await readSummary(page);
  if (trialEndsAt === null) throw new Error('the subscription has no trial end');
  await advanceDaysPast(page, clock, trialEndsAt);
  await publishBillingCron('billing-status-sweep');
  await waitForStatus(page, 'ACTIVE');
}

// A period charge the manager never pays: it is issued, its due date passes, the provider reports it
// overdue and the sweep moves the subscription to `PAST_DUE`.
export async function letPeriodGoUnpaid(
  page: Page,
  clock: BillingClock,
  tenantId: string,
): Promise<void> {
  const charge = await issueNextCharge(page, clock);
  await advanceToLocalDate(page, clock, addDays(charge.dueDate, 1));
  await simulateProviderEvent({ tenantId, event: 'OVERDUE' });
  await publishBillingCron('billing-status-sweep');
  await waitForStatus(page, 'PAST_DUE');
}

// The grace period (14 days) runs out: the sweep suspends for non-payment and opens the recovery charge.
export async function suspendForNonPayment(
  page: Page,
  clock: BillingClock,
): Promise<NonNullable<BillingSummaryReadyResponse['openCharge']>> {
  const { suspendsAt } = await readSummary(page);
  if (suspendsAt === null)
    throw new Error('the subscription has no suspension date (is it past due?)');
  await advanceToLocalDate(
    page,
    clock,
    addDays(localDateOfInstant(suspendsAt, (await readSummary(page)).timezone), 1),
  );
  await publishBillingCron('billing-status-sweep');
  await waitForStatus(page, 'SUSPENDED');
  return waitForOpenCharge(page, 'RECOVERY');
}

// An open charge WITHOUT moving the dev clock: an unpaid trial is canceled (suspended for the
// cancellation) and reactivated, which opens the one-month `RECOVERY` charge with its payment link.
// The billing identity comes first, because a charge needs the tax id and the address.
export async function openRecoveryChargeOnTrial(
  page: Page,
): Promise<NonNullable<BillingSummaryReadyResponse['openCharge']>> {
  await saveBillingIdentity(page);
  await cancelViaApi(page);
  await reactivateViaApi(page);
  return waitForOpenCharge(page, 'RECOVERY');
}

// A standalone tenant for a scenario that starts `ACTIVE` with a paid period: identity, confirmed plan,
// first invoice paid, trial over. Takes seconds against the fake.
export async function reachActive(
  page: Page,
  clock: BillingClock,
  tenantId: string,
): Promise<void> {
  await readyTrialForFirstInvoice(page);
  await issueNextCharge(page, clock);
  await payOpenCharge(tenantId);
  await waitForFirstChargePaid(page);
  await advancePastTrialEnd(page, clock);
}

// ... and one that starts suspended for non-payment: a period left unpaid, grace run out.
export async function reachSuspendedForNonPayment(
  page: Page,
  clock: BillingClock,
  tenantId: string,
): Promise<NonNullable<BillingSummaryReadyResponse['openCharge']>> {
  await reachActive(page, clock, tenantId);
  await letPeriodGoUnpaid(page, clock, tenantId);
  return suspendForNonPayment(page, clock);
}

// A scheduled cancel (`cancelAt`, the end of the paid period) arrives and the sweep suspends.
export async function advancePastCancel(page: Page, clock: BillingClock): Promise<void> {
  const { cancelAt, timezone } = await readSummary(page);
  if (cancelAt === null) throw new Error('no cancel is scheduled');
  await advanceToLocalDate(page, clock, addDays(localDateOfInstant(cancelAt, timezone), 1));
  await publishBillingCron('billing-status-sweep');
  await waitForStatus(page, 'SUSPENDED');
}

// A full refund of the paid charge, as the provider reports it.
export async function refundPaidCharge(tenantId: string): Promise<void> {
  await simulateProviderEvent({ tenantId, event: 'REFUND_FULL' });
}

// `YYYY-MM-DD` plus whole days, in UTC calendar arithmetic (no timezone: the value is a date).
export function addDays(date: string, days: number): string {
  const moved = new Date(Date.parse(`${date}T00:00:00Z`) + days * 24 * 60 * 60 * 1000);
  return moved.toISOString().slice(0, 10);
}
