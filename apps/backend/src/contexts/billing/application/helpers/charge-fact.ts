import type { Charge } from '../../domain/charge.aggregate';
import { IllegalChargeTransitionError } from '../../domain/errors/illegal-charge-transition.error';
import type { PaymentMethod } from '../../domain/provider-events';
import type { Subscription } from '../../domain/subscription.aggregate';
import { paidServiceWindow } from '../../domain/subscription-payment-window';

/** A provider-verified fact about one charge: the only input `ApplyChargeFactService` takes. */
export type ChargeFact =
  | {
      readonly type: 'PAID';
      readonly method: PaymentMethod | null;
      readonly paidAt: Date;
      readonly receiptUrl: string | null;
    }
  | { readonly type: 'REFUNDED' }
  | { readonly type: 'CHARGEBACK' };

export interface ChargeFactContext {
  readonly now: Date;
  readonly correlationId: string;
  readonly recipientEmail: string | null;
  /**
   * The other non-cancelled `PERIOD` charge of the same period start, when a cancelled charge is
   * being paid: `OPEN` (a replacement still waiting for its payment), `SETTLED` (paid, refunded or
   * charged back: the period is taken) or `NONE`. Read by the service before the fact is applied.
   */
  readonly periodSibling?: 'NONE' | 'OPEN' | 'SETTLED';
}

export type ChargeFactResult = 'APPLIED' | 'NO_CHANGE' | 'ILLEGAL';

/** What the pure transition did, so the use case knows what to save and which follow-up applies. */
export interface ChargeFactOutcome {
  readonly result: ChargeFactResult;
  readonly chargeChanged: boolean;
  readonly subscriptionChanged: boolean;
  /** A `PERIOD` payment ended a payment suspension: the open `RECOVERY` charge is no longer needed. */
  readonly staleRecoveryPaid: boolean;
  /** A reversal suspended the tenant: a `RECOVERY` charge must exist. */
  readonly suspendedByReversal: boolean;
  /** A `RECOVERY` charge was paid for a tenant the stale charge had already reactivated. */
  readonly doublePaid: boolean;
  /**
   * A `CANCELED` charge was paid and is the payment (UC-114 step 4): not a second payment of a
   * period or a month already bought. Its open replacement, if there is one, is cancelled.
   */
  readonly revived: boolean;
  /** The subscription's plan rows were moved to match the revived charge's lines. */
  readonly realigned: boolean;
  /**
   * This payment took a `SUSPENDED` subscription out of that status (a recovery payment, or a period
   * payment that made the recovery charge stale). The KPI line `billing_charge_paid` reads it
   * (M26-S36: payment to reactivation time).
   */
  readonly reactivated: boolean;
  /**
   * A payment landed for a subscription whose purge was requested (M27-S03b): recorded (or, for a
   * period already held by a settled sibling, left for the manual return) with no effect on the
   * subscription. The service logs `billing_payment_during_purge` after commit.
   */
  readonly paymentDuringPurge: boolean;
}

const NO_CHANGE: ChargeFactOutcome = {
  result: 'NO_CHANGE',
  chargeChanged: false,
  subscriptionChanged: false,
  staleRecoveryPaid: false,
  suspendedByReversal: false,
  doublePaid: false,
  revived: false,
  realigned: false,
  reactivated: false,
  paymentDuringPurge: false,
};

const ILLEGAL: ChargeFactOutcome = { ...NO_CHANGE, result: 'ILLEGAL' };

/** A payment suspension a payment lifts: not an operator one, and the tenant is not exempt. */
function paymentSuspended(subscription: Subscription): boolean {
  return (
    subscription.status === 'SUSPENDED' &&
    subscription.suspensionReason !== 'OPERATOR' &&
    !subscription.exempt
  );
}

// The stale charge was the payment and already reactivated the tenant: a second payment buys
// nothing, so it is recorded `REFUNDED` (the actual refund is made in the provider console).
function applyRecoveryPaid(
  charge: Charge,
  subscription: Subscription,
  fact: Extract<ChargeFact, { type: 'PAID' }>,
  ctx: ChargeFactContext,
): ChargeFactOutcome {
  const doublePaid = subscription.status !== 'SUSPENDED' && !subscription.exempt;
  if (doublePaid) charge.markRefunded(charge.amount);
  const changed = subscription.reactivateOnPayment(
    fact.paidAt,
    ctx.now,
    ctx.correlationId,
    ctx.recipientEmail,
  );
  return {
    ...NO_CHANGE,
    result: 'APPLIED',
    chargeChanged: true,
    subscriptionChanged: changed,
    doublePaid,
  };
}

function applyPeriodPaid(
  charge: Charge,
  subscription: Subscription,
  ctx: ChargeFactContext,
): ChargeFactOutcome {
  // The period moved on (a recovery payment began a newer month): this payment buys nothing, so it
  // is recorded `REFUNDED` and the subscription's period is left alone.
  if (subscription.hasMovedPast(charge.periodStart!)) {
    charge.markRefunded(charge.amount);
    return { ...NO_CHANGE, result: 'APPLIED', chargeChanged: true, doublePaid: true };
  }
  const wasPaymentSuspended = paymentSuspended(subscription);
  const changed = subscription.markPeriodPaid(
    charge.periodStart!,
    charge.periodEnd!,
    ctx.now,
    ctx.correlationId,
    ctx.recipientEmail,
  );
  return {
    ...NO_CHANGE,
    result: 'APPLIED',
    chargeChanged: true,
    subscriptionChanged: changed,
    staleRecoveryPaid: wasPaymentSuspended && subscription.status !== 'SUSPENDED',
  };
}

function applyPaid(
  charge: Charge,
  subscription: Subscription,
  fact: Extract<ChargeFact, { type: 'PAID' }>,
  ctx: ChargeFactContext,
): ChargeFactOutcome {
  if (charge.status === 'PAID') return NO_CHANGE;
  const wasCancelled = charge.status === 'CANCELED';
  if (wasCancelled && periodHeldBySibling(charge, subscription, ctx)) {
    // The row cannot be recorded `PAID` or `REFUNDED` (`UQ_billing_charges_period` allows one
    // non-cancelled charge per period), so it stays `CANCELED` and the second payment is refunded in
    // the provider console. A flag left by its failed provider cancel is cleared, or the retry job
    // would keep selecting it.
    const flagged = charge.providerCancelPending;
    charge.clearProviderCancelPending();
    return { ...NO_CHANGE, chargeChanged: flagged, doublePaid: true };
  }
  const purging = isPurging(subscription);
  const wasSuspended = subscription.status === 'SUSPENDED';
  // A purge records the payment and nothing else: no receipt link or billing e-mail is kept (the
  // BILLING purge step clears them), and the event says so, so no receipt is sent.
  charge.markPaid(
    fact.method,
    fact.paidAt,
    purging ? null : fact.receiptUrl,
    ctx.correlationId,
    purging ? null : ctx.recipientEmail,
    subscription.exempt,
    purging,
  );
  if (purging) return paidDuringPurge(wasCancelled);
  const applied =
    charge.kind === 'RECOVERY'
      ? applyRecoveryPaid(charge, subscription, fact, ctx)
      : applyPeriodPaid(charge, subscription, ctx);
  const outcome = {
    ...applied,
    reactivated: wasSuspended && subscription.status !== 'SUSPENDED',
  };
  return wasCancelled && !outcome.doublePaid
    ? alignToRevivedCharge(charge, subscription, fact.paidAt, outcome)
    : outcome;
}

/** A purge was requested for the tenant (M27): no payment or reversal may change its subscription. */
function isPurging(subscription: Subscription): boolean {
  return subscription.purgeRequestedAt !== null;
}

// The charge is `PAID` and the subscription is left exactly as it is (no reactivation, no period
// move, no realignment). A revived charge still counts as revived, so its open replacement is
// cancelled and `UQ_billing_charges_period` holds when the revived charge is saved.
function paidDuringPurge(wasCancelled: boolean): ChargeFactOutcome {
  return { ...NO_CHANGE, result: 'APPLIED', chargeChanged: true, revived: wasCancelled };
}

// The period of a cancelled `PERIOD` charge is already held by the charge that replaced it: the
// replacement is settled, or it is still open and this payment would be recorded `REFUNDED` because
// the subscription moved past the period.
function periodHeldBySibling(
  charge: Charge,
  subscription: Subscription,
  ctx: ChargeFactContext,
): boolean {
  if (charge.kind !== 'PERIOD') return false;
  if (ctx.periodSibling === 'SETTLED') return true;
  return ctx.periodSibling === 'OPEN' && subscription.hasMovedPast(charge.periodStart!);
}

// A cancelled charge was paid and is the payment: the window it bought keeps the plan it was issued
// for, and the plan the manager saved in the meantime applies from the window's end.
function alignToRevivedCharge(
  charge: Charge,
  subscription: Subscription,
  paidAt: Date,
  outcome: ChargeFactOutcome,
): ChargeFactOutcome {
  const { from, until } = paidServiceWindow(charge, paidAt, subscription.timezone);
  const lines = charge.lines.map(({ featureKey, tier }) => ({ featureKey, tier }));
  const realigned = subscription.alignToPaidCharge(from, until, lines);
  return {
    ...outcome,
    revived: true,
    realigned,
    subscriptionChanged: outcome.subscriptionChanged || realigned,
  };
}

function applyReversal(
  charge: Charge,
  subscription: Subscription,
  fact: Exclude<ChargeFact, { type: 'PAID' }>,
  ctx: ChargeFactContext,
): ChargeFactOutcome {
  const before = charge.status;
  if (fact.type === 'REFUNDED') charge.markRefunded(charge.amount);
  else charge.markChargeback();
  if (charge.status === before) return NO_CHANGE;
  // A tenant being purged is never suspended or given a recovery charge: the charge alone records it.
  if (isPurging(subscription)) return { ...NO_CHANGE, result: 'APPLIED', chargeChanged: true };
  const suspendedByReversal = subscription.reversePayment(
    {
      kind: charge.kind,
      periodStart: charge.periodStart,
      periodEnd: charge.periodEnd,
      paidAt: charge.paidAt,
    },
    ctx.now,
    ctx.correlationId,
    ctx.recipientEmail,
  );
  return {
    ...NO_CHANGE,
    result: 'APPLIED',
    chargeChanged: true,
    subscriptionChanged: suspendedByReversal,
    suspendedByReversal,
  };
}

/**
 * The paid / refunded / charged-back transitions of one charge and the subscription change they
 * cause (UC-114), pure: it never saves and never reads a clock. An illegal transition (a paid fact
 * for a refunded charge, a refund of an unpaid one) is not thrown: it is `ILLEGAL`, logged by the
 * caller and left to reconcile (S07).
 */
export function applyChargeFact(
  charge: Charge,
  subscription: Subscription,
  fact: ChargeFact,
  ctx: ChargeFactContext,
): ChargeFactOutcome {
  try {
    const outcome =
      fact.type === 'PAID'
        ? applyPaid(charge, subscription, fact, ctx)
        : applyReversal(charge, subscription, fact, ctx);
    // The payment alert: a recorded payment, or a second one on a held period left for the manual return.
    const alert =
      fact.type === 'PAID' &&
      isPurging(subscription) &&
      (outcome.result === 'APPLIED' || outcome.doublePaid);
    return alert ? { ...outcome, paymentDuringPurge: true } : outcome;
  } catch (err) {
    if (err instanceof IllegalChargeTransitionError) return ILLEGAL;
    throw err;
  }
}
