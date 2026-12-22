import type {
  BillingOpenChargeDto,
  BillingSuspensionReason,
  BillingSummaryReadyResponse,
} from '@ikaro/types';
import type { BadgeTone } from '@/shared/components/ui/badge';

// The pure mapping from the summary to what the Resumo draws (UC-117). Every state of the page is a
// row of the tables below, so a new summary field or state changes this file and its table-driven
// spec, not a component. No string lives here: the web translates the keys.

export type BillingStateKey =
  | 'TRIAL_UNCONFIRMED'
  | 'TRIAL_CONFIRMED'
  | 'TRIAL_INVOICE_OPEN'
  | 'ACTIVE_OPEN'
  | 'ACTIVE_NOTHING_OPEN'
  | 'CANCELING'
  | 'PAST_DUE'
  | 'SUSPENDED_NON_PAYMENT'
  | 'SUSPENDED_CANCELED'
  | 'SUSPENDED_PAYMENT_REVERSED'
  | 'SUSPENDED_OPERATOR'
  | 'SUSPENDED_SELF_DISCARD'
  | 'EXEMPT';

export type BillingBadgeKey =
  'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELING' | 'EXEMPT';

// The tone the subscription status is drawn in at the right of the dashboard topbar.
export const BILLING_BADGE_TONE: Readonly<Record<BillingBadgeKey, BadgeTone>> = {
  TRIAL: 'info',
  ACTIVE: 'success',
  PAST_DUE: 'warning',
  SUSPENDED: 'destructive',
  CANCELING: 'neutral',
  EXEMPT: 'neutral',
};

// What an open charge's link allows. `hasPaymentLink` is the backend's answer at its own clock (a
// stored link that has not expired); the web never compares dates. A link with an expiry date that
// the backend no longer counts is EXPIRED; a charge with no link at all (still being created at the
// provider) is PREPARING, and its button is disabled (S28).
export type ChargeLinkState = 'READY' | 'EXPIRED' | 'PREPARING';

// The single filled button of the Resumo. `CONFIRM_PLAN` only switches tab; `PAY`, `GENERATE_LINK` and
// `RETRY` all open the provider's hosted page (the same call, UC-119 A1); `PREPARING` is the disabled
// button of a charge whose link is still being created; `REACTIVATE` is S31's.
export type BillingPrimaryKind =
  'CONFIRM_PLAN' | 'PAY' | 'GENERATE_LINK' | 'RETRY' | 'PREPARING' | 'REACTIVATE';

export type BillingChargesEmpty = 'AWAITING_CONFIRMATION' | 'SCHEDULED' | 'NONE';

export interface BillingRetention {
  // At least this many days, from the earliest clean-up date; `null` for a discarded tenant (UC-141),
  // which is erased automatically from `earliestAt` (24 hours after the discard), with no waiting period.
  readonly days: 90 | 180 | null;
  readonly earliestAt: string;
}

// What the page itself knows about a payment in progress, which the summary cannot say: the manager
// returned from the hosted page and no read since has answered (`confirming`), and the window that
// waits for the confirmation is over (`windowEnded`). Both are about the open charge only.
export interface BillingPaymentFlow {
  readonly confirming: boolean;
  readonly windowEnded: boolean;
}

const NO_PAYMENT_FLOW: BillingPaymentFlow = { confirming: false, windowEnded: false };

// Whether a scheduled cancel's date has been reached (UC-134 A7): from `cancelAt` until the status
// sweep suspends the subscription the undo is refused, so the page offers none. Instants, not days:
// the comparison needs no timezone, and `>=` is the backend's own boundary (`isCancelDue`). The caller
// passes the result into `buildBillingView` as a boolean, so the view is recomputed only when it flips.
export function isCancelWindowEnded(cancelAt: string | null, now: Date): boolean {
  return cancelAt !== null && Date.parse(cancelAt) <= now.getTime();
}

export interface BillingView {
  readonly state: BillingStateKey;
  readonly badge: BillingBadgeKey;
  readonly primary: BillingPrimaryKind | null;
  readonly linkState: ChargeLinkState | null;
  readonly paymentPending: boolean;
  // The wait is over and the charge is still not paid: the page stopped reading on its own.
  readonly paymentWindowEnded: boolean;
  // "Atualizar agora": only once the page stopped reading by itself, for a payment that is still
  // pending or a link that is still being created.
  readonly showRefresh: boolean;
  readonly showCancel: boolean;
  // A scheduled cancel whose date has been reached and which the status sweep has not suspended yet:
  // no undo any more (UC-134 A7), and the notice says the account is about to be suspended.
  readonly cancelWindowEnded: boolean;
  // The billing address is missing (and the account pays): the Resumo asks for it (UC-118). A charge
  // with no link is only blamed on it when the address is the reason, `linkNeedsAddress`.
  readonly addressRequired: boolean;
  readonly linkNeedsAddress: boolean;
  readonly discardInterim: boolean;
  readonly retention: BillingRetention | null;
  readonly chargesEmpty: BillingChargesEmpty;
}

const SUSPENDED_STATE: Readonly<Record<BillingSuspensionReason, BillingStateKey>> = {
  NON_PAYMENT: 'SUSPENDED_NON_PAYMENT',
  CANCELED: 'SUSPENDED_CANCELED',
  PAYMENT_REVERSED: 'SUSPENDED_PAYMENT_REVERSED',
  OPERATOR: 'SUSPENDED_OPERATOR',
  SELF_DISCARD: 'SUSPENDED_SELF_DISCARD',
};

const LINK_PRIMARY: Readonly<Record<ChargeLinkState, BillingPrimaryKind>> = {
  READY: 'PAY',
  EXPIRED: 'GENERATE_LINK',
  PREPARING: 'PREPARING',
};

const BADGE_BY_STATE: Readonly<Record<BillingStateKey, BillingBadgeKey>> = {
  TRIAL_UNCONFIRMED: 'TRIAL',
  TRIAL_CONFIRMED: 'TRIAL',
  TRIAL_INVOICE_OPEN: 'TRIAL',
  ACTIVE_OPEN: 'ACTIVE',
  ACTIVE_NOTHING_OPEN: 'ACTIVE',
  CANCELING: 'CANCELING',
  PAST_DUE: 'PAST_DUE',
  SUSPENDED_NON_PAYMENT: 'SUSPENDED',
  SUSPENDED_CANCELED: 'SUSPENDED',
  SUSPENDED_PAYMENT_REVERSED: 'SUSPENDED',
  SUSPENDED_OPERATOR: 'SUSPENDED',
  SUSPENDED_SELF_DISCARD: 'SUSPENDED',
  EXEMPT: 'EXEMPT',
};

type Summary = BillingSummaryReadyResponse;

export function chargeLinkState(
  charge: Pick<BillingOpenChargeDto, 'hasPaymentLink' | 'paymentLinkExpiresAt'>,
): ChargeLinkState {
  if (charge.hasPaymentLink) return 'READY';
  return charge.paymentLinkExpiresAt === null ? 'PREPARING' : 'EXPIRED';
}

function trialState(summary: Summary): BillingStateKey {
  if (summary.planConfirmationRequired) return 'TRIAL_UNCONFIRMED';
  return summary.openCharge ? 'TRIAL_INVOICE_OPEN' : 'TRIAL_CONFIRMED';
}

function activeState(summary: Summary): BillingStateKey {
  return summary.openCharge ? 'ACTIVE_OPEN' : 'ACTIVE_NOTHING_OPEN';
}

// A scheduled cancel (`cancelAt`) lives on any non-suspended, non-exempt subscription, a paid trial
// included (UC-133: a trial whose first month is paid is cancelled at the end of that month and stays
// `TRIALING` until then), so it takes precedence over the trial and active states. `PAST_DUE` keeps its
// pay state: a payment owed outranks the cancel notice, and no flow schedules a cancel for it.
function isCancelScheduled(summary: Summary): boolean {
  return (
    summary.cancelAt !== null && (summary.status === 'ACTIVE' || summary.status === 'TRIALING')
  );
}

export function resolveBillingState(summary: Summary): BillingStateKey {
  if (summary.exempt) return 'EXEMPT';
  if (isCancelScheduled(summary)) return 'CANCELING';
  switch (summary.status) {
    case 'TRIALING':
      return trialState(summary);
    case 'ACTIVE':
      return activeState(summary);
    case 'PAST_DUE':
      return 'PAST_DUE';
    default:
      return SUSPENDED_STATE[summary.suspensionReason ?? 'NON_PAYMENT'];
  }
}

function isPaymentPending(summary: Summary, flow: BillingPaymentFlow): boolean {
  return summary.openCharge !== null && (summary.paymentConfirmationPending || flow.confirming);
}

// A canceled suspension whose recovery charge exists but has no link at the provider: a reactivate whose
// provider call failed (UC-134 A3) leaves the charge `PENDING` for the creation retry. "Reativar
// assinatura" again is the retry the manager is owed: the backend returns the open charge and attempts
// its creation again, and the click then opens the hosted page. Without this the refreshed summary
// would swap the button for a disabled "Preparando o link…" and the retry would vanish. Not while the
// billing address is missing (the Dados tab is the way forward, `linkNeedsAddress`) and only for the
// canceled or discarded suspension: the other payment suspensions pay the charge the sweep issued.
// A manager's own cancel and a discard (UC-141) are suspensions the manager ends by reactivating:
// nothing issued a charge for them, so the click creates the recovery charge.
function isReactivatableSuspension(state: BillingStateKey): boolean {
  return state === 'SUSPENDED_CANCELED' || state === 'SUSPENDED_SELF_DISCARD';
}

function isRecoveryCreationRetry(summary: Summary, state: BillingStateKey): boolean {
  const { openCharge } = summary;
  return (
    isReactivatableSuspension(state) &&
    openCharge !== null &&
    chargeLinkState(openCharge) === 'PREPARING' &&
    !summary.addressRequired
  );
}

// Which filled button the state offers, in the order the rules apply. An exempt tenant and an
// operator suspension have nothing to press (only Ikaro lifts the latter); a payment already
// returned from shows no button while it is confirmed, and "Tentar pagar novamente" once the wait is
// over; a scheduled cancel offers the undo before any open charge, until its date (UC-134 A7: after
// it the backend refuses the undo, so no button); an open charge offers its link action; a canceled
// suspension with no charge yet offers reactivation; an unconfirmed trial with nothing open asks to
// confirm the plan.
function primaryKind(
  summary: Summary,
  state: BillingStateKey,
  flow: BillingPaymentFlow,
  cancelWindowEnded: boolean,
): BillingPrimaryKind | null {
  const { openCharge } = summary;
  if (state === 'EXEMPT' || state === 'SUSPENDED_OPERATOR') return null;
  if (openCharge && isPaymentPending(summary, flow)) return flow.windowEnded ? 'RETRY' : null;
  if (state === 'CANCELING') return cancelWindowEnded ? null : 'REACTIVATE';
  if (isRecoveryCreationRetry(summary, state)) return 'REACTIVATE';
  if (openCharge) return LINK_PRIMARY[chargeLinkState(openCharge)];
  if (isReactivatableSuspension(state)) return 'REACTIVATE';
  return state === 'TRIAL_UNCONFIRMED' ? 'CONFIRM_PLAN' : null;
}

function retentionOf(summary: Summary): BillingRetention | null {
  if (summary.status !== 'SUSPENDED' || summary.purgeAt === null) return null;
  if (summary.suspensionReason === 'SELF_DISCARD')
    return { days: null, earliestAt: summary.purgeAt };
  return { days: summary.hasEverPaid ? 180 : 90, earliestAt: summary.purgeAt };
}

function chargesEmptyOf(summary: Summary): BillingChargesEmpty {
  if (summary.planConfirmationRequired) return 'AWAITING_CONFIRMATION';
  return summary.nextInvoiceIssuesAt === null ? 'NONE' : 'SCHEDULED';
}

// While `canDiscard` is `false`, a never-paid trial or suspended account the discard does not
// apply to (operator-suspended, a purge in flight) gets the interim "talk to us" line instead of
// the button. A discarded account (`SELF_DISCARD`) has
// already used it: its banner replaces the line.
function discardInterimOf(summary: Summary): boolean {
  const never = !summary.hasEverPaid && !summary.exempt;
  if (summary.suspensionReason === 'SELF_DISCARD') return false;
  return never && !summary.canDiscard && ['TRIALING', 'SUSPENDED'].includes(summary.status);
}

export function buildBillingView(
  summary: Summary,
  flow: BillingPaymentFlow = NO_PAYMENT_FLOW,
  cancelWindowEnded = false,
): BillingView {
  const state = resolveBillingState(summary);
  const linkState = summary.openCharge ? chargeLinkState(summary.openCharge) : null;
  const paymentPending = isPaymentPending(summary, flow);
  const addressRequired = summary.addressRequired && state !== 'EXEMPT';
  return {
    state,
    badge: BADGE_BY_STATE[state],
    primary: primaryKind(summary, state, flow, cancelWindowEnded),
    linkState,
    paymentPending,
    paymentWindowEnded: paymentPending && flow.windowEnded,
    showRefresh:
      flow.windowEnded && state !== 'EXEMPT' && (paymentPending || linkState === 'PREPARING'),
    showCancel: summary.canCancel,
    cancelWindowEnded: state === 'CANCELING' && cancelWindowEnded,
    addressRequired,
    linkNeedsAddress: addressRequired && linkState === 'PREPARING',
    discardInterim: discardInterimOf(summary),
    retention: retentionOf(summary),
    chargesEmpty: chargesEmptyOf(summary),
  };
}
