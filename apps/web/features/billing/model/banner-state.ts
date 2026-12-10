import type { BillingSummaryReadyResponse } from '@ikaro/types';
import type { BillingFormatters } from './billing-format';
import { billingTabHref } from './billing-tabs';

// The pure mapping from the billing summary to the one banner the dashboard shows (UC-130). Every
// variant is a row of this file and its table-driven spec, so a new one changes this module and the
// locale files, not a component. No string lives here: the component translates the keys.

// Three days or fewer left: the trial banners add the suspension warning (UC-130 A1).
export const LAST_DAYS_THRESHOLD = 3;

// Stable identifiers: the dismissal is keyed by them, so they are never translated copy and a new
// kind shows again after an older one was hidden.
export type BannerKind =
  | 'PAST_DUE'
  | 'ADDRESS_REQUIRED'
  | 'TRIAL_ENDED'
  | 'PLAN_UNCONFIRMED'
  | 'TRIAL_INVOICE_OPEN'
  | 'TRIAL_PLAN_CONFIRMED'
  | 'TRIAL_COUNTDOWN';

export type BannerTone = 'info' | 'warning';

export type BannerActionLabel = 'confirmPlan' | 'fillAddress' | 'payNow' | 'viewSubscription';

export interface BannerAction {
  readonly label: BannerActionLabel;
  readonly href: string;
}

export interface BannerView {
  readonly kind: BannerKind;
  readonly tone: BannerTone;
  // Whole calendar days left, in the subscription's zone: of the trial, or until `suspendsAt` for a
  // past-due account. `null` for a kind with no count.
  readonly daysLeft: number | null;
  // A trial banner inside the last days: it adds the suspension warning.
  readonly lastDays: boolean;
  readonly amountMinor: number | null;
  // Instants (`trialEndsAt`, `suspendsAt`) and calendar days (`dueDate`, `invoiceIssuesAt`) are
  // formatted by the caller: the two never share a formatter.
  readonly trialEndsAt: string | null;
  readonly suspendsAt: string | null;
  readonly dueDate: string | null;
  readonly invoiceIssuesAt: string | null;
  readonly action: BannerAction | null;
}

type Summary = BillingSummaryReadyResponse;
type DayCounter = Pick<BillingFormatters, 'daysUntil'>;

const BILLING_PATH = '/dashboard/billing';
const PAY_NOW: BannerAction = { label: 'payNow', href: BILLING_PATH };

const EMPTY: Omit<BannerView, 'kind' | 'tone'> = {
  daysLeft: null,
  lastDays: false,
  amountMinor: null,
  trialEndsAt: null,
  suspendsAt: null,
  dueDate: null,
  invoiceIssuesAt: null,
  action: null,
};

function banner(
  fields: Pick<BannerView, 'kind' | 'tone'> & Partial<Omit<BannerView, 'kind' | 'tone'>>,
): BannerView {
  return { ...EMPTY, ...fields };
}

function pastDue(summary: Summary, now: Date, f: DayCounter): BannerView {
  const { openCharge, suspendsAt } = summary;
  return banner({
    kind: 'PAST_DUE',
    tone: 'warning',
    daysLeft: suspendsAt === null ? null : Math.max(0, f.daysUntil(suspendsAt, now)),
    amountMinor: openCharge?.amountMinor ?? null,
    dueDate: openCharge?.dueDate ?? null,
    suspendsAt,
    action: PAY_NOW,
  });
}

// A trial that is still counting down. An open invoice outranks the ask to confirm (the automatic
// one is issued with the default plan), which outranks the "will be generated on" line.
function countdown(summary: Summary, daysLeft: number): BannerView {
  const { openCharge, trialEndsAt } = summary;
  const shared = {
    tone: 'info',
    daysLeft,
    lastDays: daysLeft <= LAST_DAYS_THRESHOLD,
    trialEndsAt,
  } as const;
  if (openCharge) {
    return banner({
      ...shared,
      kind: 'TRIAL_INVOICE_OPEN',
      amountMinor: openCharge.amountMinor,
      dueDate: openCharge.dueDate,
      action: PAY_NOW,
    });
  }
  if (summary.planConfirmationRequired) {
    return banner({
      ...shared,
      kind: 'PLAN_UNCONFIRMED',
      action: { label: 'confirmPlan', href: billingTabHref('plan') },
    });
  }
  if (summary.nextInvoiceIssuesAt !== null && summary.totalMinor !== null) {
    return banner({
      ...shared,
      kind: 'TRIAL_PLAN_CONFIRMED',
      amountMinor: summary.totalMinor,
      invoiceIssuesAt: summary.nextInvoiceIssuesAt,
    });
  }
  return banner({
    ...shared,
    kind: 'TRIAL_COUNTDOWN',
    action: { label: 'viewSubscription', href: BILLING_PATH },
  });
}

// The trial ends at the tenant-local midnight that closes its last day, so the date of that instant
// is the day after the last one: a count of one is the last day itself, which reads "ends today"
// (zero). Every other count is the number of local days left, today included.
function trialDaysLeft(trialEndsAt: string, now: Date, f: DayCounter): number {
  const days = f.daysUntil(trialEndsAt, now);
  return days === 1 ? 0 : days;
}

// The trial end is an instant: it is compared as an instant before any calendar-day count, so a
// trial past its end that is still `TRIALING` never counts down or reads a negative number.
function trial(summary: Summary, now: Date, f: DayCounter): BannerView | null {
  const { trialEndsAt, openCharge } = summary;
  if (trialEndsAt === null || summary.firstChargePaid) return null;
  const ended = now.getTime() >= Date.parse(trialEndsAt);
  const daysLeft = ended ? null : trialDaysLeft(trialEndsAt, now, f);
  if (summary.addressRequired) {
    return banner({
      kind: 'ADDRESS_REQUIRED',
      tone: 'warning',
      lastDays: daysLeft !== null && daysLeft <= LAST_DAYS_THRESHOLD,
      trialEndsAt,
      action: { label: 'fillAddress', href: billingTabHref('details') },
    });
  }
  if (daysLeft === null) {
    if (openCharge === null) return null;
    return banner({
      kind: 'TRIAL_ENDED',
      tone: 'warning',
      amountMinor: openCharge.amountMinor,
      dueDate: openCharge.dueDate,
      action: PAY_NOW,
    });
  }
  return countdown(summary, daysLeft);
}

// The one banner for this summary, or `null`. An exempt account, an active one and a suspended one
// (the manager is on the billing page) have nothing to say, and neither has a trial whose first
// charge is paid. Precedence, highest first: past due, address missing, trial ended, invoice open,
// plan not confirmed (the ask ends once an invoice is open), plan confirmed, plain countdown.
export function resolveBanner(summary: Summary, now: Date, f: DayCounter): BannerView | null {
  if (summary.exempt) return null;
  if (summary.status === 'PAST_DUE') return pastDue(summary, now, f);
  if (summary.status === 'TRIALING') return trial(summary, now, f);
  return null;
}
