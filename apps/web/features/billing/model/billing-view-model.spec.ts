import { describe, expect, it } from 'vitest';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { makeBillingSummary, makeOpenCharge } from '../test/billing-test-data';
import {
  buildBillingView,
  chargeLinkState,
  isCancelWindowEnded,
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
    state: 'CANCELING',
    badge: 'CANCELING',
    primary: 'REACTIVATE',
  },
  {
    // A trial whose first month is paid is cancelled at the end of that month and stays TRIALING until
    // then (UC-133), so the Resumo must show the scheduled cancel, not a plain trial.
    name: 'a paid trial with a scheduled cancel',
    summary: {
      status: 'TRIALING',
      cancelAt: '2026-12-03T02:59:59.999Z',
      canCancel: false,
      firstChargePaid: true,
    },
    state: 'CANCELING',
    badge: 'CANCELING',
    primary: 'REACTIVATE',
  },
  {
    // No flow schedules a cancel for a PAST_DUE subscription; the code allows the combination, and a
    // payment owed outranks the cancel notice.
    name: 'past due that holds a cancelAt keeps its pay state',
    summary: {
      status: 'PAST_DUE',
      cancelAt: '2026-11-09T02:59:59.999Z',
      openCharge: makeOpenCharge({ status: 'OVERDUE' }),
    },
    state: 'PAST_DUE',
    badge: 'PAST_DUE',
    primary: 'PAY',
  },
  {
    name: 'an exempt tenant never shows a cancel state',
    summary: { exempt: true, cancelAt: '2026-11-09T02:59:59.999Z' },
    state: 'EXEMPT',
    badge: 'EXEMPT',
    primary: null,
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
    name: 'suspended by the manager discarding a never-paid tenant (UC-141), no charge yet',
    summary: { status: 'SUSPENDED', suspensionReason: 'SELF_DISCARD', canCancel: false },
    state: 'SUSPENDED_SELF_DISCARD',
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

describe('the cancel rule', () => {
  it('follows summary.canCancel for the cancel button, whatever the state', () => {
    expect(buildBillingView(makeBillingSummary({ canCancel: true })).showCancel).toBe(true);
    expect(buildBillingView(makeBillingSummary({ canCancel: false })).showCancel).toBe(false);
  });
});

describe('the retry of a recovery charge the provider could not create (UC-134 A3)', () => {
  const CANCELED = { status: 'SUSPENDED' as const, suspensionReason: 'CANCELED' as const };
  const NO_LINK = makeOpenCharge({
    kind: 'RECOVERY',
    hasPaymentLink: false,
    paymentLinkExpiresAt: null,
  });

  it('keeps "Reativar assinatura" as the primary while the recovery charge has no link, so the retry survives the refresh (named)', () => {
    const view = buildBillingView(makeBillingSummary({ ...CANCELED, openCharge: NO_LINK }));

    expect(view.state).toBe('SUSPENDED_CANCELED');
    expect(view.primary).toBe('REACTIVATE');
  });

  it('pays a canceled suspension whose recovery charge has a live link, and regenerates an expired one', () => {
    const live = makeOpenCharge({ kind: 'RECOVERY', hasPaymentLink: true });
    const expired = makeOpenCharge({
      kind: 'RECOVERY',
      hasPaymentLink: false,
      paymentLinkExpiresAt: '2026-11-01T12:00:00.000Z',
    });

    expect(buildBillingView(makeBillingSummary({ ...CANCELED, openCharge: live })).primary).toBe(
      'PAY',
    );
    expect(buildBillingView(makeBillingSummary({ ...CANCELED, openCharge: expired })).primary).toBe(
      'GENERATE_LINK',
    );
  });

  it('leaves the Dados button to the missing billing address instead (the retry would be refused)', () => {
    const summary = makeBillingSummary({
      ...CANCELED,
      addressRequired: true,
      openCharge: NO_LINK,
    });

    expect(buildBillingView(summary).primary).toBe('PREPARING');
  });

  it.each(['NON_PAYMENT', 'PAYMENT_REVERSED'] as const)(
    'keeps the disabled "preparing" button for a %s suspension: the charge is the sweep\'s, not a reactivate\'s',
    (suspensionReason) => {
      const summary = makeBillingSummary({
        status: 'SUSPENDED',
        suspensionReason,
        openCharge: NO_LINK,
      });

      expect(buildBillingView(summary).primary).toBe('PREPARING');
    },
  );
});

describe('the undo window of a scheduled cancel (UC-134 A7)', () => {
  const CANCEL_AT = '2026-11-09T02:59:59.999Z';
  const scheduled = makeBillingSummary({ cancelAt: CANCEL_AT, canCancel: false });

  it('offers the undo while the date is ahead and none once it was reached', () => {
    const open = buildBillingView(scheduled, undefined, false);
    const ended = buildBillingView(scheduled, undefined, true);

    expect(open.primary).toBe('REACTIVATE');
    expect(open.cancelWindowEnded).toBe(false);
    expect(ended.primary).toBeNull();
    expect(ended.cancelWindowEnded).toBe(true);
  });

  it('keeps the canceling state, and the badge, while the window is over (the sweep has not run yet)', () => {
    const ended = buildBillingView(scheduled, undefined, true);

    expect(ended.state).toBe('CANCELING');
    expect(ended.badge).toBe('CANCELING');
  });

  it('never marks a window as ended for a state that is not a scheduled cancel', () => {
    expect(buildBillingView(makeBillingSummary(), undefined, true).cancelWindowEnded).toBe(false);
  });

  it('keeps reactivation for a canceled suspension whatever the flag says (it is the recovery path)', () => {
    const suspended = makeBillingSummary({ status: 'SUSPENDED', suspensionReason: 'CANCELED' });

    expect(buildBillingView(suspended, undefined, true).primary).toBe('REACTIVATE');
  });

  describe('isCancelWindowEnded', () => {
    const at = Date.parse(CANCEL_AT);

    it.each([
      ['one millisecond before the date', new Date(at - 1), false],
      ['the exact instant (the backend sweep boundary is >=)', new Date(at), true],
      ['after the date', new Date(at + 60_000), true],
    ] as const)('%s → %s', (_name, now, expected) => {
      expect(isCancelWindowEnded(CANCEL_AT, now)).toBe(expected);
    });

    it('is never ended without a scheduled cancel', () => {
      expect(isCancelWindowEnded(null, new Date(at))).toBe(false);
    });
  });
});

const WAITING = { openCharge: makeOpenCharge(), paymentConfirmationPending: true };
const POLLING = { confirming: false, windowEnded: false };
const ENDED = { confirming: false, windowEnded: true };

describe('the payment in progress (UC-119)', () => {
  it('has no primary while the page waits for the confirmation, and RETRY once the wait is over', () => {
    const summary = makeBillingSummary(WAITING);

    expect(buildBillingView(summary, POLLING).primary).toBeNull();
    expect(buildBillingView(summary, ENDED).primary).toBe('RETRY');
  });

  // The end state needs both: the charge is pending and the wait is over. Either alone is something else.
  it('never offers RETRY while the wait is running, nor when nothing is pending (named)', () => {
    const open = makeBillingSummary({ openCharge: makeOpenCharge() });

    expect(buildBillingView(makeBillingSummary(WAITING)).primary).toBeNull();
    expect(buildBillingView(open, ENDED).primary).toBe('PAY');
    expect(buildBillingView(makeBillingSummary(), ENDED).primary).toBeNull();
  });

  it('never offers RETRY or a pay button to an exempt tenant or an operator suspension (named)', () => {
    const exempt = makeBillingSummary({ ...WAITING, exempt: true, canCancel: false });
    const operator = makeBillingSummary({
      ...WAITING,
      status: 'SUSPENDED',
      suspensionReason: 'OPERATOR',
    });

    expect(buildBillingView(exempt, ENDED).primary).toBeNull();
    expect(buildBillingView(operator, ENDED).primary).toBeNull();
  });

  it('counts a return no summary read has answered yet as pending, whatever the cached summary says', () => {
    const cached = makeBillingSummary({ openCharge: makeOpenCharge() });

    const view = buildBillingView(cached, { confirming: true, windowEnded: false });

    expect(view.paymentPending).toBe(true);
    expect(view.primary).toBeNull();
  });

  it('ends the wait with RETRY for a return that was never answered either', () => {
    const cached = makeBillingSummary({ openCharge: makeOpenCharge() });

    const view = buildBillingView(cached, { confirming: true, windowEnded: true });

    expect(view.primary).toBe('RETRY');
    expect(view.paymentWindowEnded).toBe(true);
  });

  it('is not pending without an open charge, even when the flow says it is confirming', () => {
    const view = buildBillingView(makeBillingSummary(), { confirming: true, windowEnded: true });

    expect(view.paymentPending).toBe(false);
    expect(view.paymentWindowEnded).toBe(false);
  });

  it.each([
    ['a pending payment whose wait is over', WAITING, ENDED, true],
    ['a pending payment still being waited for', WAITING, POLLING, false],
    [
      'a link still being created, wait over',
      { openCharge: makeOpenCharge({ hasPaymentLink: false, paymentLinkExpiresAt: null }) },
      ENDED,
      true,
    ],
    [
      'a link still being created, wait running',
      { openCharge: makeOpenCharge({ hasPaymentLink: false, paymentLinkExpiresAt: null }) },
      POLLING,
      false,
    ],
    ['an open charge nothing waits for', { openCharge: makeOpenCharge() }, ENDED, false],
    ['no open charge', {}, ENDED, false],
    ['an exempt tenant', { ...WAITING, exempt: true, canCancel: false }, ENDED, false],
  ])(
    'shows "Atualizar agora" only when the page stopped waiting: %s',
    (_name, summary, flow, expected) => {
      expect(buildBillingView(makeBillingSummary(summary), flow).showRefresh).toBe(expected);
    },
  );

  it('keeps the disabled primary of a link still being created after the wait is over', () => {
    const summary = makeBillingSummary({
      openCharge: makeOpenCharge({ hasPaymentLink: false, paymentLinkExpiresAt: null }),
    });

    expect(buildBillingView(summary, ENDED).primary).toBe('PREPARING');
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

  it('states no retention days for a discarded tenant: the clean-up date is a day away, not a quarter', () => {
    const discarded = buildBillingView(
      makeBillingSummary({
        status: 'SUSPENDED',
        suspensionReason: 'SELF_DISCARD',
        purgeAt: '2026-12-22T14:00:00.000Z',
        hasEverPaid: false,
      }),
    );

    expect(discarded.retention).toEqual({ days: null, earliestAt: '2026-12-22T14:00:00.000Z' });
  });

  it('keeps the reactivation retry for a discarded tenant whose recovery charge has no link yet, like a canceled one', () => {
    const view = buildBillingView(
      makeBillingSummary({
        status: 'SUSPENDED',
        suspensionReason: 'SELF_DISCARD',
        openCharge: makeOpenCharge({
          kind: 'RECOVERY',
          hasPaymentLink: false,
          paymentLinkExpiresAt: null,
        }),
      }),
    );

    expect(view.state).toBe('SUSPENDED_SELF_DISCARD');
    expect(view.primary).toBe('REACTIVATE');
  });

  it('shows no interim discard line next to the banner of an account that was already discarded', () => {
    const discarded = makeBillingSummary({
      status: 'SUSPENDED',
      suspensionReason: 'SELF_DISCARD',
      hasEverPaid: false,
      canDiscard: false,
    });

    expect(buildBillingView(discarded).discardInterim).toBe(false);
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

// UC-118, the Resumo matrix: `addressRequired` alone never explains a charge without a link (it is
// also a provider creation still in progress), so only the pair blames the address.
describe('buildBillingView — the billing address', () => {
  const NO_LINK = { hasPaymentLink: false, paymentLinkExpiresAt: null };

  it.each([
    ['a ready link', {}, 'PAY', false],
    [
      'an expired link',
      { hasPaymentLink: false, paymentLinkExpiresAt: '2026-11-09T12:00:00.000Z' },
      'GENERATE_LINK',
      false,
    ],
    ['no link yet', NO_LINK, 'PREPARING', true],
  ] as const)(
    'with a missing address and %s: asks for it, blames it for the link only when there is none',
    (_name, charge, primary, needsAddress) => {
      const view = buildBillingView(
        makeBillingSummary({ addressRequired: true, openCharge: makeOpenCharge(charge) }),
      );

      expect(view.addressRequired).toBe(true);
      expect(view.primary).toBe(primary);
      expect(view.linkNeedsAddress).toBe(needsAddress);
    },
  );

  it('asks for the address with no charge at all', () => {
    const view = buildBillingView(makeBillingSummary({ addressRequired: true }));

    expect(view.addressRequired).toBe(true);
    expect(view.linkNeedsAddress).toBe(false);
  });

  it('leaves a charge being prepared with a complete address as it was (named)', () => {
    const view = buildBillingView(
      makeBillingSummary({ addressRequired: false, openCharge: makeOpenCharge(NO_LINK) }),
    );

    expect(view.addressRequired).toBe(false);
    expect(view.linkNeedsAddress).toBe(false);
    expect(view.primary).toBe('PREPARING');
  });

  it('never asks an exempt account for it', () => {
    const view = buildBillingView(
      makeBillingSummary({
        exempt: true,
        addressRequired: true,
        openCharge: makeOpenCharge(NO_LINK),
      }),
    );

    expect(view.addressRequired).toBe(false);
    expect(view.linkNeedsAddress).toBe(false);
  });
});
