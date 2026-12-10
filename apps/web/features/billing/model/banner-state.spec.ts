import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { describe, expect, it } from 'vitest';
import { makeBillingSummary, makeOpenCharge } from '../test/billing-test-data';
import { createBillingFormatters } from './billing-format';
import { LAST_DAYS_THRESHOLD, resolveBanner, type BannerKind } from './banner-state';

const SAO_PAULO = createBillingFormatters({
  locale: 'pt-BR',
  dateFormat: 'DD/MM/YYYY',
  currency: 'BRL',
  timezone: 'America/Sao_Paulo',
});
const NEW_YORK = createBillingFormatters({
  locale: 'en',
  dateFormat: 'MM/DD/YYYY',
  currency: 'USD',
  timezone: 'America/New_York',
});

// The trial ends at the São Paulo midnight that closes day 14: 04/11/2026 00:00 (-03:00).
const TRIAL_ENDS_AT = '2026-11-04T03:00:00.000Z';
const day = (iso: string): Date => new Date(iso);

function trial(overrides: Partial<BillingSummaryReadyResponse> = {}): BillingSummaryReadyResponse {
  return makeBillingSummary({
    status: 'TRIALING',
    trialEndsAt: TRIAL_ENDS_AT,
    firstChargePaid: false,
    planConfirmationRequired: true,
    planConfirmationFallbackAt: '2026-11-01',
    nextInvoiceIssuesAt: null,
    openCharge: null,
    ...overrides,
  });
}

function kindOf(
  summary: BillingSummaryReadyResponse,
  now = day('2026-10-26T15:00:00.000Z'),
  f = SAO_PAULO,
): BannerKind | null {
  return resolveBanner(summary, now, f)?.kind ?? null;
}

describe('resolveBanner: the trial countdown', () => {
  it.each([
    ['2026-10-21T15:00:00.000Z', 14, false],
    ['2026-10-26T15:00:00.000Z', 9, false],
    ['2026-10-31T15:00:00.000Z', 4, false],
    ['2026-11-01T15:00:00.000Z', 3, true],
    ['2026-11-02T15:00:00.000Z', 2, true],
    ['2026-11-03T15:00:00.000Z', 0, true],
  ])('counts the whole local days left on %s: %i (last days: %s)', (now, days, lastDays) => {
    const banner = resolveBanner(trial(), day(now), SAO_PAULO);

    expect(banner?.daysLeft).toBe(days);
    expect(banner?.lastDays).toBe(lastDays);
  });

  // The trial ends at the midnight that closes its last day, so a calendar count of one is that last
  // day and reads zero: the countdown goes from two days straight to "ends today", never to one.
  it('counts a whole trial down from 14 to 2 and then reads zero, never one', () => {
    const nowOf = (index: number): Date =>
      day(`2026-10-${String(21 + index).padStart(2, '0')}T15:00:00.000Z`);
    const october = Array.from({ length: 11 }, (_, index) => nowOf(index));
    const november = ['2026-11-01', '2026-11-02', '2026-11-03'].map((date) =>
      day(`${date}T15:00:00.000Z`),
    );

    const counts = [...october, ...november].map(
      (now) => resolveBanner(trial(), now, SAO_PAULO)?.daysLeft,
    );

    expect(counts).toEqual([14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 0]);
  });

  it('puts the last-days threshold at three days', () => {
    expect(LAST_DAYS_THRESHOLD).toBe(3);
  });

  it('counts zero days when the trial ends later today, in the subscription zone', () => {
    const banner = resolveBanner(
      trial({ trialEndsAt: '2026-11-04T20:00:00.000Z' }),
      day('2026-11-04T15:00:00.000Z'),
      SAO_PAULO,
    );

    expect(banner).toMatchObject({ daysLeft: 0, lastDays: true });
  });

  // The end is the instant that closes the last local day: a minute before it it is still the last
  // day ("ends today"), whatever the runner's own zone says (the date in UTC is already the 4th).
  it('is still the last day a minute before the São Paulo midnight that ends the trial', () => {
    const banner = resolveBanner(trial(), day('2026-11-04T02:59:00.000Z'), SAO_PAULO);

    expect(banner).toMatchObject({ kind: 'PLAN_UNCONFIRMED', daysLeft: 0, lastDays: true });
  });

  it('counts in the New York zone too', () => {
    const summary = trial({
      timezone: 'America/New_York',
      trialEndsAt: '2026-11-05T05:00:00.000Z',
    });

    expect(resolveBanner(summary, day('2026-11-05T04:59:00.000Z'), NEW_YORK)).toMatchObject({
      daysLeft: 0,
    });
    expect(resolveBanner(summary, day('2026-11-02T17:00:00.000Z'), NEW_YORK)).toMatchObject({
      daysLeft: 3,
    });
  });
});

describe('resolveBanner: which banner a trial shows', () => {
  it('asks to confirm the plan until it is confirmed', () => {
    expect(resolveBanner(trial(), day('2026-10-26T15:00:00.000Z'), SAO_PAULO)).toMatchObject({
      kind: 'PLAN_UNCONFIRMED',
      tone: 'info',
      action: { label: 'confirmPlan', href: '/dashboard/billing?tab=plan' },
    });
  });

  it('says when the first charge is generated once the plan is confirmed', () => {
    const summary = trial({
      planConfirmationRequired: false,
      nextInvoiceIssuesAt: '2026-10-25',
      totalMinor: 24500,
    });

    expect(resolveBanner(summary, day('2026-10-21T15:00:00.000Z'), SAO_PAULO)).toMatchObject({
      kind: 'TRIAL_PLAN_CONFIRMED',
      amountMinor: 24500,
      invoiceIssuesAt: '2026-10-25',
      action: null,
    });
  });

  it('falls back to the plain countdown when the generation day has arrived', () => {
    const summary = trial({ planConfirmationRequired: false, nextInvoiceIssuesAt: null });

    expect(resolveBanner(summary, day('2026-10-26T15:00:00.000Z'), SAO_PAULO)).toMatchObject({
      kind: 'TRIAL_COUNTDOWN',
      action: { label: 'viewSubscription', href: '/dashboard/billing' },
    });
  });

  it.each([true, false])(
    'shows the open invoice with its amount, due date and a pay link (plan confirmation required: %s)',
    (planConfirmationRequired) => {
      const summary = trial({
        planConfirmationRequired,
        openCharge: makeOpenCharge({ amountMinor: 24500, dueDate: '2026-11-04' }),
      });

      expect(resolveBanner(summary, day('2026-10-26T15:00:00.000Z'), SAO_PAULO)).toMatchObject({
        kind: 'TRIAL_INVOICE_OPEN',
        amountMinor: 24500,
        dueDate: '2026-11-04',
        action: { label: 'payNow', href: '/dashboard/billing' },
      });
    },
  );

  it('adds the last-days flag to every countdown kind', () => {
    const now = day('2026-11-02T15:00:00.000Z');
    const confirmed = trial({
      planConfirmationRequired: false,
      nextInvoiceIssuesAt: '2026-11-03',
      totalMinor: 24500,
    });
    const invoiced = trial({ openCharge: makeOpenCharge() });
    const plain = trial({ planConfirmationRequired: false });

    for (const summary of [trial(), confirmed, invoiced, plain]) {
      expect(resolveBanner(summary, now, SAO_PAULO)?.lastDays).toBe(true);
    }
  });
});

describe('resolveBanner: the trial is over but the account is still TRIALING', () => {
  const afterTheEnd = day('2026-11-04T03:00:00.000Z');

  it('warns with a pay link when an invoice is open', () => {
    const summary = trial({
      planConfirmationRequired: false,
      openCharge: makeOpenCharge({ amountMinor: 24500, dueDate: '2026-11-04' }),
    });

    expect(resolveBanner(summary, afterTheEnd, SAO_PAULO)).toMatchObject({
      kind: 'TRIAL_ENDED',
      tone: 'warning',
      amountMinor: 24500,
      daysLeft: null,
      action: { label: 'payNow', href: '/dashboard/billing' },
    });
  });

  it('says nothing when no invoice is open', () => {
    expect(kindOf(trial(), afterTheEnd)).toBeNull();
  });

  it('never reads a negative count a day after the end', () => {
    const summary = trial({ openCharge: makeOpenCharge() });

    expect(resolveBanner(summary, day('2026-11-05T15:00:00.000Z'), SAO_PAULO)).toMatchObject({
      kind: 'TRIAL_ENDED',
      daysLeft: null,
    });
  });

  it('is still outranked by a missing billing address', () => {
    const summary = trial({ addressRequired: true, openCharge: null });

    expect(kindOf(summary, afterTheEnd)).toBe('ADDRESS_REQUIRED');
  });
});

describe('resolveBanner: the last days on every trial variant', () => {
  it.each([
    ['2026-10-31T15:00:00.000Z', false],
    ['2026-11-01T15:00:00.000Z', true],
    ['2026-11-03T15:00:00.000Z', true],
  ])('the address banner on %s carries the last-days flag: %s', (now, lastDays) => {
    const banner = resolveBanner(trial({ addressRequired: true }), day(now), SAO_PAULO);

    expect(banner).toMatchObject({ kind: 'ADDRESS_REQUIRED', lastDays });
  });

  it('does not flag the last days of an address banner once the trial is over', () => {
    const banner = resolveBanner(
      trial({ addressRequired: true }),
      day('2026-11-04T03:00:00.000Z'),
      SAO_PAULO,
    );

    expect(banner).toMatchObject({ kind: 'ADDRESS_REQUIRED', lastDays: false });
  });
});

describe('resolveBanner: the billing address', () => {
  it.each([
    ['BR', 'BRL'],
    ['US', 'USD'],
  ])('asks for it during the trial (%s)', (countryCode, currency) => {
    const summary = trial({ countryCode, currency, addressRequired: true });

    expect(resolveBanner(summary, day('2026-10-26T15:00:00.000Z'), SAO_PAULO)).toMatchObject({
      kind: 'ADDRESS_REQUIRED',
      tone: 'warning',
      trialEndsAt: TRIAL_ENDS_AT,
      action: { label: 'fillAddress', href: '/dashboard/billing?tab=details' },
    });
  });

  it("is the billing page's own warning once the account is no longer in its trial", () => {
    expect(kindOf(makeBillingSummary({ status: 'ACTIVE', addressRequired: true }))).toBeNull();
  });
});

describe('resolveBanner: past due', () => {
  const pastDue = makeBillingSummary({
    status: 'PAST_DUE',
    pastDueSince: '2026-10-21T03:00:00.000Z',
    suspendsAt: '2026-11-04T03:00:00.000Z',
    openCharge: makeOpenCharge({ amountMinor: 24500, dueDate: '2026-10-20', status: 'OVERDUE' }),
  });

  it('shows the amount, the dates and a pay link, with the days until the suspension', () => {
    expect(resolveBanner(pastDue, day('2026-10-26T15:00:00.000Z'), SAO_PAULO)).toMatchObject({
      kind: 'PAST_DUE',
      tone: 'warning',
      amountMinor: 24500,
      dueDate: '2026-10-20',
      suspendsAt: '2026-11-04T03:00:00.000Z',
      daysLeft: 9,
      action: { label: 'payNow', href: '/dashboard/billing' },
    });
  });

  it('never counts a negative number of days', () => {
    expect(resolveBanner(pastDue, day('2026-11-09T15:00:00.000Z'), SAO_PAULO)?.daysLeft).toBe(0);
  });

  it('still shows when the open charge is not in the answer', () => {
    const banner = resolveBanner(
      { ...pastDue, openCharge: null },
      day('2026-10-26T15:00:00.000Z'),
      SAO_PAULO,
    );

    expect(banner).toMatchObject({ kind: 'PAST_DUE', amountMinor: null, dueDate: null });
  });

  it('keeps showing for a payment that was returned from and is still pending', () => {
    expect(kindOf({ ...pastDue, paymentConfirmationPending: true })).toBe('PAST_DUE');
  });

  it('outranks a missing address and a scheduled cancel', () => {
    expect(kindOf({ ...pastDue, addressRequired: true })).toBe('PAST_DUE');
    expect(kindOf({ ...pastDue, cancelAt: '2026-11-30T02:59:59.999Z' })).toBe('PAST_DUE');
  });
});

describe('resolveBanner: nothing to say', () => {
  it.each([
    ['an active account', makeBillingSummary({ status: 'ACTIVE' })],
    ['an exempt account', makeBillingSummary({ status: 'ACTIVE', exempt: true })],
    ['an exempt trial', trial({ exempt: true })],
    [
      'a suspended account',
      makeBillingSummary({ status: 'SUSPENDED', suspensionReason: 'NON_PAYMENT' }),
    ],
    ['a trial whose first charge is paid', trial({ firstChargePaid: true })],
    [
      'a paid trial with a scheduled cancel',
      trial({ firstChargePaid: true, cancelAt: '2026-11-30T02:59:59.999Z' }),
    ],
    [
      'an active account with a scheduled cancel',
      makeBillingSummary({ cancelAt: '2026-11-30T02:59:59.999Z' }),
    ],
    ['a trial with no end date', trial({ trialEndsAt: null })],
  ])('shows no banner for %s', (_name, summary) => {
    expect(kindOf(summary)).toBeNull();
  });

  it('does not let a missing address show for a paid trial', () => {
    expect(kindOf(trial({ firstChargePaid: true, addressRequired: true }))).toBeNull();
  });
});

describe('resolveBanner: precedence', () => {
  const now = day('2026-10-26T15:00:00.000Z');
  const invoiced = makeOpenCharge();

  it.each<[string, Partial<BillingSummaryReadyResponse>, BannerKind]>([
    ['the address outranks the confirmation ask', { addressRequired: true }, 'ADDRESS_REQUIRED'],
    [
      'the address outranks an open invoice',
      { addressRequired: true, openCharge: invoiced },
      'ADDRESS_REQUIRED',
    ],
    [
      'an open invoice outranks the confirmation ask',
      { openCharge: invoiced, planConfirmationRequired: true },
      'TRIAL_INVOICE_OPEN',
    ],
    [
      'an open invoice outranks the confirmed line',
      {
        openCharge: invoiced,
        planConfirmationRequired: false,
        nextInvoiceIssuesAt: '2026-10-27',
        totalMinor: 24500,
      },
      'TRIAL_INVOICE_OPEN',
    ],
    [
      'the confirmed line outranks the plain countdown',
      { planConfirmationRequired: false, nextInvoiceIssuesAt: '2026-10-27', totalMinor: 24500 },
      'TRIAL_PLAN_CONFIRMED',
    ],
  ])('%s', (_name, overrides, expected) => {
    expect(kindOf(trial(overrides), now)).toBe(expected);
  });
});
