import { describe, expect, it } from 'vitest';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { makeBillingSummary, makeOpenCharge } from '../test/billing-test-data';
import {
  buildBillingView,
  chargeLinkState,
  resolveBillingState,
  type BillingBadgeKey,
  type BillingPrimaryKind,
  type BillingStateKey,
} from './billing-view-model';

interface Row {
  readonly name: string;
  readonly summary: Partial<BillingSummaryReadyResponse>;
  readonly state: BillingStateKey;
  readonly badge: BillingBadgeKey;
  readonly primary: BillingPrimaryKind | null;
}

// One row per state of the Resumo (the prototypes 01 to 01s and 06b).
const ROWS: readonly Row[] = [
  {
    name: 'trial, plan not confirmed (01b)',
    summary: { status: 'TRIALING', planConfirmationRequired: true, hasEverPaid: false },
    state: 'TRIAL_UNCONFIRMED',
    badge: 'TRIAL',
    primary: 'CONFIRM_PLAN',
  },
  {
    name: 'trial, plan confirmed, first invoice not issued (01r)',
    summary: { status: 'TRIALING', hasEverPaid: false },
    state: 'TRIAL_CONFIRMED',
    badge: 'TRIAL',
    primary: null,
  },
  {
    name: 'trial with the first invoice open (01h)',
    summary: { status: 'TRIALING', hasEverPaid: false, openCharge: makeOpenCharge() },
    state: 'TRIAL_INVOICE_OPEN',
    badge: 'TRIAL',
    primary: 'PAY',
  },
  {
    name: 'trial, plan unconfirmed and the automatic invoice already issued',
    summary: {
      status: 'TRIALING',
      planConfirmationRequired: true,
      openCharge: makeOpenCharge(),
    },
    state: 'TRIAL_UNCONFIRMED',
    badge: 'TRIAL',
    primary: 'PAY',
  },
  {
    name: 'active with an open charge (01)',
    summary: { openCharge: makeOpenCharge() },
    state: 'ACTIVE_OPEN',
    badge: 'ACTIVE',
    primary: 'PAY',
  },
  {
    name: 'active with nothing open (01s)',
    summary: {},
    state: 'ACTIVE_NOTHING_OPEN',
    badge: 'ACTIVE',
    primary: null,
  },
  {
    name: 'active with a scheduled cancel (06b)',
    summary: { cancelAt: '2026-11-09T02:59:59.999Z', canCancel: false },
    state: 'ACTIVE_CANCELING',
    badge: 'CANCELING',
    primary: 'REACTIVATE',
  },
  {
    name: 'past due (01c)',
    summary: { status: 'PAST_DUE', openCharge: makeOpenCharge({ status: 'OVERDUE' }) },
    state: 'PAST_DUE',
    badge: 'PAST_DUE',
    primary: 'PAY',
  },
  {
    name: 'suspended for non-payment with the recovery charge (01d)',
    summary: {
      status: 'SUSPENDED',
      suspensionReason: 'NON_PAYMENT',
      canCancel: false,
      openCharge: makeOpenCharge({ kind: 'RECOVERY' }),
    },
    state: 'SUSPENDED_NON_PAYMENT',
    badge: 'SUSPENDED',
    primary: 'PAY',
  },
  {
    name: 'suspended after a cancel, no charge yet (01e)',
    summary: { status: 'SUSPENDED', suspensionReason: 'CANCELED', canCancel: false },
    state: 'SUSPENDED_CANCELED',
    badge: 'SUSPENDED',
    primary: 'REACTIVATE',
  },
  {
    name: 'suspended after a cancel with the recovery charge already open',
    summary: {
      status: 'SUSPENDED',
      suspensionReason: 'CANCELED',
      openCharge: makeOpenCharge({ kind: 'RECOVERY' }),
    },
    state: 'SUSPENDED_CANCELED',
    badge: 'SUSPENDED',
    primary: 'PAY',
  },
  {
    name: 'suspended, payment reversed (01m)',
    summary: {
      status: 'SUSPENDED',
      suspensionReason: 'PAYMENT_REVERSED',
      openCharge: makeOpenCharge({ kind: 'RECOVERY' }),
    },
    state: 'SUSPENDED_PAYMENT_REVERSED',
    badge: 'SUSPENDED',
    primary: 'PAY',
  },
  {
    name: 'suspended by Ikaro (01n): nothing for the manager to press',
    summary: {
      status: 'SUSPENDED',
      suspensionReason: 'OPERATOR',
      openCharge: makeOpenCharge({ kind: 'RECOVERY' }),
    },
    state: 'SUSPENDED_OPERATOR',
    badge: 'SUSPENDED',
    primary: null,
  },
  {
    name: 'exempt (01l): no action even with a stale open charge',
    summary: { exempt: true, canCancel: false, openCharge: makeOpenCharge() },
    state: 'EXEMPT',
    badge: 'EXEMPT',
    primary: null,
  },
  {
    name: 'payment returned from the hosted page and still open (01i): no button',
    summary: { openCharge: makeOpenCharge(), paymentConfirmationPending: true },
    state: 'ACTIVE_OPEN',
    badge: 'ACTIVE',
    primary: null,
  },
  {
    name: 'link expired (01j)',
    summary: { openCharge: makeOpenCharge({ hasPaymentLink: false }) },
    state: 'ACTIVE_OPEN',
    badge: 'ACTIVE',
    primary: 'GENERATE_LINK',
  },
  {
    name: 'link not created yet',
    summary: {
      openCharge: makeOpenCharge({ hasPaymentLink: false, paymentLinkExpiresAt: null }),
    },
    state: 'ACTIVE_OPEN',
    badge: 'ACTIVE',
    primary: 'PREPARING',
  },
];

describe('buildBillingView', () => {
  it.each(ROWS)('$name', ({ summary, state, badge, primary }) => {
    const view = buildBillingView(makeBillingSummary(summary));

    expect(view.state).toBe(state);
    expect(view.badge).toBe(badge);
    expect(view.primary).toBe(primary);
  });

  it('is exhaustive over the suspension reasons', () => {
    const reasons = ['NON_PAYMENT', 'CANCELED', 'PAYMENT_REVERSED', 'OPERATOR'] as const;
    const states = reasons.map((suspensionReason) =>
      resolveBillingState(makeBillingSummary({ status: 'SUSPENDED', suspensionReason })),
    );

    expect(new Set(states).size).toBe(reasons.length);
  });
});

describe('chargeLinkState', () => {
  it.each([
    [{ hasPaymentLink: true, paymentLinkExpiresAt: '2026-11-09T12:00:00.000Z' }, 'READY'],
    [{ hasPaymentLink: true, paymentLinkExpiresAt: null }, 'READY'],
    [{ hasPaymentLink: false, paymentLinkExpiresAt: '2026-11-01T12:00:00.000Z' }, 'EXPIRED'],
    [{ hasPaymentLink: false, paymentLinkExpiresAt: null }, 'PREPARING'],
  ] as const)('%j is %s', (charge, expected) => {
    expect(chargeLinkState(charge)).toBe(expected);
  });
});

describe('the Ver plano and Cancelar assinatura rules', () => {
  it('hides Ver plano for an exempt tenant and when the primary already opens the Plano tab', () => {
    const exempt = buildBillingView(makeBillingSummary({ exempt: true }));
    const unconfirmed = buildBillingView(
      makeBillingSummary({ status: 'TRIALING', planConfirmationRequired: true }),
    );

    expect(exempt.showViewPlan).toBe(false);
    expect(unconfirmed.showViewPlan).toBe(false);
  });

  it.each([
    ['active', {}],
    ['past due', { status: 'PAST_DUE' as const }],
    ['suspended by Ikaro', { status: 'SUSPENDED' as const, suspensionReason: 'OPERATOR' as const }],
    ['confirmed trial', { status: 'TRIALING' as const }],
  ])('shows one neutral Ver plano for %s', (_name, summary) => {
    expect(buildBillingView(makeBillingSummary(summary)).showViewPlan).toBe(true);
  });

  it('follows summary.canCancel for the cancel button, whatever the state', () => {
    expect(buildBillingView(makeBillingSummary({ canCancel: true })).showCancel).toBe(true);
    expect(buildBillingView(makeBillingSummary({ canCancel: false })).showCancel).toBe(false);
  });
});

describe('retention, discard and the empty history', () => {
  it('states 180 days from the earliest date for a tenant that paid and 90 for one that never did', () => {
    const paid = buildBillingView(
      makeBillingSummary({
        status: 'SUSPENDED',
        suspensionReason: 'NON_PAYMENT',
        purgeAt: '2027-05-30T03:00:00.000Z',
        hasEverPaid: true,
      }),
    );
    const never = buildBillingView(
      makeBillingSummary({
        status: 'SUSPENDED',
        suspensionReason: 'NON_PAYMENT',
        purgeAt: '2027-03-01T03:00:00.000Z',
        hasEverPaid: false,
      }),
    );

    expect(paid.retention).toEqual({ days: 180, earliestAt: '2027-05-30T03:00:00.000Z' });
    expect(never.retention).toEqual({ days: 90, earliestAt: '2027-03-01T03:00:00.000Z' });
    expect(buildBillingView(makeBillingSummary()).retention).toBeNull();
  });

  it('shows the interim discard line only for a never-paid trial or suspended account', () => {
    const trial = makeBillingSummary({ status: 'TRIALING', hasEverPaid: false });
    const suspended = makeBillingSummary({ status: 'SUSPENDED', hasEverPaid: false });

    expect(buildBillingView(trial).discardInterim).toBe(true);
    expect(buildBillingView(suspended).discardInterim).toBe(true);
    expect(buildBillingView(makeBillingSummary({ hasEverPaid: false })).discardInterim).toBe(false);
    expect(buildBillingView({ ...trial, hasEverPaid: true }).discardInterim).toBe(false);
    expect(buildBillingView({ ...trial, exempt: true }).discardInterim).toBe(false);
  });

  it.each([
    [{ planConfirmationRequired: true, status: 'TRIALING' as const }, 'AWAITING_CONFIRMATION'],
    [{ status: 'TRIALING' as const, nextInvoiceIssuesAt: '2026-11-20' }, 'SCHEDULED'],
    [{ nextInvoiceIssuesAt: null }, 'NONE'],
  ])('picks the empty-history wording %j -> %s', (summary, expected) => {
    expect(buildBillingView(makeBillingSummary(summary)).chargesEmpty).toBe(expected);
  });
});
