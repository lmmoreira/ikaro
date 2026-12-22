import { DateTime } from 'luxon';
import { FEATURE_KEYS, type FeatureKey } from '@ikaro/validation';
import { AggregateRoot } from '../../../shared/domain/aggregate-root';
import { CalendarDate } from '../../../shared/value-objects/calendar-date.vo';
import { CountryCode } from '../../../shared/value-objects/country-code.vo';
import { Timezone } from '../../../shared/value-objects/timezone.vo';
import { uuidv7 } from '../../../shared/domain/uuid-v7';
import {
  addDaysUTC,
  localDateEndUTC,
  localDateStartUTC,
  utcDateToLocalDate,
} from '../../../shared/utils/calendar-date';
import type { PurgeReason } from '../../../shared/purge/purge-reason';
import {
  PLAN_CONFIRM_FALLBACK_DAYS,
  PURGE_MIN_SUSPENSION_HOURS,
  PURGE_WARNING_DAYS,
} from './billing-constants';
import {
  ExemptProtectedError,
  GraceNotAllowedError,
  PlanAlreadyConfirmedError,
  PlanChangeNotAllowedError,
  SubscriptionInvariantError,
  UnsuspendNotAllowedError,
} from './errors/billing-domain.error';
import {
  AlreadyCancellingError,
  CancelNotAllowedError,
  ReactivateNotAllowedError,
} from './errors/subscription-lifecycle.errors';
import {
  DiscardNotAllowedError,
  PurgeInProgressError,
  PurgeProtectedError,
} from './errors/purge.errors';
import { PlanChanged } from './events/plan-changed.event';
import { SubscriptionPriceChangeAnnounced } from './events/subscription-price-change-announced.event';
import { SubscriptionCancelled } from './events/subscription-cancelled.event';
import { SubscriptionPastDue } from './events/subscription-past-due.event';
import { SubscriptionReactivated } from './events/subscription-reactivated.event';
import { SubscriptionSuspended } from './events/subscription-suspended.event';
import { TenantPurgeWarning } from './events/tenant-purge-warning.event';
import { assertPurgeReasonAdmissible } from './purge-admission';
import { defaultSelection, type SelectionEntry, validateSelection } from './plan-selection';
import {
  previewPriceChange as buildPriceChangePreview,
  type PriceChangeAnnouncement,
  type PriceChangePreview,
  type PriceChangePreviewRequest,
} from './subscription-price-change';
import { SubscriptionItem } from './subscription-item';
import {
  type IssuedPeriodWindow,
  issuedPeriodWindow,
  issueDateFor,
  issueLeadDays,
  type NextInvoiceFacts,
} from './subscription-issue-window';
import {
  applySelectionTimeline,
  assertNoOverlap,
  diffSelections,
  openSelection,
  sameSelection,
  type SelectionDelta,
  selectionActiveAt,
} from './subscription-timeline';
import { recoveryPaymentWindow } from './subscription-payment-window';
import { graceEndsAt, trialSettlementDeadline } from './subscription-sweep-window';
import { assertCurrencyMatchesCountry, trialWindow } from './subscription-trial-window';
import {
  ANCHOR_DAY_MAX,
  GRACE_DAYS,
  PURGE_DAYS_NEVER_PAID,
  PURGE_DAYS_PAID,
  type PlanChangedRecord,
  type PlanReadOnlyReason,
  type SelectionChange,
  type SelectionChangeKind,
  type ReversedChargeFacts,
  type SelectionPreview,
  type StartSubscriptionInput,
  type SubscriptionCycle,
  type SubscriptionProps,
  type SubscriptionStatus,
  type SuspensionReason,
} from './subscription.types';

// The types and constants live in subscription.types.ts and the trial-window maths in
// subscription-trial-window.ts; the types are re-exported so callers keep one import path.
export * from './subscription.types';

const SYSTEM_ACTOR = 'SYSTEM';
const DAY_MS = 24 * 60 * 60 * 1000;

/** What the proposed tier does to the plan's current one: a tier that appears, goes or changes. */
function selectionChangeKind(
  before: SelectionEntry['tier'] | undefined,
  after: SelectionEntry['tier'] | undefined,
): SelectionChangeKind {
  if (before === undefined) return 'ADD';
  if (after === undefined) return 'REMOVE';
  return 'TIER_CHANGE';
}

/**
 * The tenant's subscription (1 per tenant): status ladder, entitlement and plan. Entitlement is
 * computed, never stored. The aggregate never reads a clock or configuration: every state-changing
 * method takes `now`, and the platform-owner protection arrives as a flag the caller resolved.
 * The payment-driven transitions (M26) are added by the first M26 story that needs each one; the
 * provider-confirmed paid and reversed facts of the webhook (UC-114) are `markPeriodPaid`,
 * `reactivateOnPayment` and `reversePayment`.
 */
export class Subscription extends AggregateRoot {
  readonly id: string;
  readonly tenantId: string;
  readonly countryCode: CountryCode;
  readonly currency: string;
  readonly timezone: Timezone;
  readonly merchantProfileKey: string;
  readonly cycle: SubscriptionCycle;
  private _status: SubscriptionStatus;
  private _suspensionReason: SuspensionReason | null;
  private _anchorDay: number;
  private _trialEndsAt: Date | null;
  private _currentPeriodStart: Date | null;
  private _currentPeriodEnd: Date | null;
  private _nextDueDate: CalendarDate | null;
  private _pastDueSince: Date | null;
  private _graceUntil: Date | null;
  private _cancelAt: Date | null;
  private _planConfirmedAt: Date | null;
  private _suspendedAt: Date | null;
  private _purgeWarning7SentAt: Date | null;
  private _purgeRequestedAt: Date | null;
  private _hasEverPaid: boolean;
  private _exempt: boolean;
  private _items: SubscriptionItem[];
  private _version: number | undefined;
  // True after create/startX and after any method that touches the items; false after
  // reconstitute(): a status-only save (sweep, payment) then writes no item row at all.
  private _itemsDirty: boolean;

  private constructor(props: SubscriptionProps, itemsDirty: boolean) {
    super();
    this.id = props.id;
    this.tenantId = props.tenantId;
    this.countryCode = props.countryCode;
    this.currency = props.currency;
    this.timezone = props.timezone;
    this.merchantProfileKey = props.merchantProfileKey;
    this.cycle = props.cycle;
    this._status = props.status;
    this._suspensionReason = props.suspensionReason;
    this._anchorDay = props.anchorDay;
    this._trialEndsAt = props.trialEndsAt;
    this._currentPeriodStart = props.currentPeriodStart;
    this._currentPeriodEnd = props.currentPeriodEnd;
    this._nextDueDate = props.nextDueDate;
    this._pastDueSince = props.pastDueSince;
    this._graceUntil = props.graceUntil;
    this._cancelAt = props.cancelAt;
    this._planConfirmedAt = props.planConfirmedAt;
    this._suspendedAt = props.suspendedAt;
    this._purgeWarning7SentAt = props.purgeWarning7SentAt;
    this._purgeRequestedAt = props.purgeRequestedAt;
    this._hasEverPaid = props.hasEverPaid;
    this._exempt = props.exempt;
    this._items = [...props.items];
    this._version = props.version;
    this._itemsDirty = itemsDirty;
  }

  /**
   * A new `TRIALING` subscription: the trial window, the renewal anchor, the due date of the first
   * invoice (the trial-end date) and the default paid items `[trialEndsAt, ∞)` — the plan the
   * manager can still change during the trial. Trial ACCESS is computed from the status, so the
   * items are never read for it.
   */
  static startTrial(input: StartSubscriptionInput): Subscription {
    const timezone = Timezone.create(input.timezone);
    assertCurrencyMatchesCountry(input.countryCode, input.currency);
    const selection = defaultSelection();
    validateSelection([], selection);
    const window = trialWindow(input.start, timezone);
    return new Subscription(
      {
        ...Subscription.baseProps(input, timezone, window.anchorDay),
        status: 'TRIALING',
        trialEndsAt: window.trialEndsAt,
        nextDueDate: window.nextDueDate,
        items: Subscription.itemsFor(selection, window.trialEndsAt, SYSTEM_ACTOR),
      },
      true,
    );
  }

  /**
   * A new free subscription: `ACTIVE`, `exempt`, open-ended items from the start instant (every
   * feature), and every trial / period / due field left NULL — it is never
   * charged. `anchorDay` follows the same rule as a trial so a later `clearExempt` is consistent.
   */
  static startExempt(input: StartSubscriptionInput): Subscription {
    const timezone = Timezone.create(input.timezone);
    assertCurrencyMatchesCountry(input.countryCode, input.currency);
    const selection = defaultSelection();
    validateSelection([], selection);
    const { anchorDay } = trialWindow(input.start, timezone);
    return new Subscription(
      {
        ...Subscription.baseProps(input, timezone, anchorDay),
        status: 'ACTIVE',
        exempt: true,
        trialEndsAt: null,
        nextDueDate: null,
        items: Subscription.itemsFor(selection, input.start, SYSTEM_ACTOR),
      },
      true,
    );
  }

  static reconstitute(props: SubscriptionProps): Subscription {
    return new Subscription(props, false);
  }

  private static baseProps(
    input: StartSubscriptionInput,
    timezone: Timezone,
    anchorDay: number,
  ): Omit<SubscriptionProps, 'status' | 'trialEndsAt' | 'nextDueDate' | 'items'> {
    return {
      id: uuidv7(),
      tenantId: input.tenantId,
      suspensionReason: null,
      countryCode: input.countryCode,
      currency: input.currency,
      timezone,
      merchantProfileKey: input.merchantProfileKey,
      cycle: 'MONTHLY',
      anchorDay,
      currentPeriodStart: null,
      currentPeriodEnd: null,
      pastDueSince: null,
      graceUntil: null,
      cancelAt: null,
      planConfirmedAt: null,
      suspendedAt: null,
      purgeWarning7SentAt: null,
      purgeRequestedAt: null,
      hasEverPaid: false,
      exempt: false,
    };
  }

  private static itemsFor(
    selection: readonly SelectionEntry[],
    startsAt: Date,
    createdBy: string,
  ): SubscriptionItem[] {
    return selection.map((entry) =>
      SubscriptionItem.create({
        featureKey: entry.featureKey,
        tier: entry.tier,
        startsAt,
        endsAt: null,
        createdBy,
      }),
    );
  }

  get status(): SubscriptionStatus {
    return this._status;
  }
  get suspensionReason(): SuspensionReason | null {
    return this._suspensionReason;
  }
  get anchorDay(): number {
    return this._anchorDay;
  }
  get trialEndsAt(): Date | null {
    return this._trialEndsAt;
  }
  get currentPeriodStart(): Date | null {
    return this._currentPeriodStart;
  }
  get currentPeriodEnd(): Date | null {
    return this._currentPeriodEnd;
  }
  get nextDueDate(): CalendarDate | null {
    return this._nextDueDate;
  }
  get pastDueSince(): Date | null {
    return this._pastDueSince;
  }
  get graceUntil(): Date | null {
    return this._graceUntil;
  }
  get cancelAt(): Date | null {
    return this._cancelAt;
  }
  get planConfirmedAt(): Date | null {
    return this._planConfirmedAt;
  }
  get suspendedAt(): Date | null {
    return this._suspendedAt;
  }
  get purgeWarning7SentAt(): Date | null {
    return this._purgeWarning7SentAt;
  }
  get purgeRequestedAt(): Date | null {
    return this._purgeRequestedAt;
  }
  get hasEverPaid(): boolean {
    return this._hasEverPaid;
  }
  get exempt(): boolean {
    return this._exempt;
  }
  get items(): readonly SubscriptionItem[] {
    return [...this._items];
  }
  get version(): number | undefined {
    return this._version;
  }
  /** Whether `save()` must write the item rows (false for a status-only change). */
  get itemsDirty(): boolean {
    return this._itemsDirty;
  }

  /** Everything except SUSPENDED: a suspended tenant has nothing entitled and its hotsite is down. */
  get operational(): boolean {
    return this._status !== 'SUSPENDED';
  }

  /**
   * The effective clean-up date; null while not suspended. The nominal deadline is `suspendedAt` + 90
   * days (never paid) or + 180 (paid at least once), + 24 h for a discard. Once the seven-day warning is
   * marked it is the later of the nominal deadline and the mark + 7 days (UC-132), so before the mark
   * the date is a lower bound. A discard is never warned and keeps `suspendedAt` + 24 h even when the
   * tenant was marked during an earlier `NON_PAYMENT` suspension.
   */
  get purgeAt(): Date | null {
    const nominal = this.nominalPurgeAt;
    if (nominal === null || this._purgeWarning7SentAt === null) return nominal;
    if (this._suspensionReason === 'SELF_DISCARD') return nominal;
    const afterWarning = this._purgeWarning7SentAt.getTime() + PURGE_WARNING_DAYS * DAY_MS;
    return new Date(Math.max(nominal.getTime(), afterWarning));
  }

  /** The nominal clean-up deadline, before the seven-day floor; null while not suspended. */
  get nominalPurgeAt(): Date | null {
    return this._suspendedAt === null ? null : this.purgeAtFrom(this._suspendedAt);
  }

  /** The end of the grace period: `PAST_DUE` only (`graceUntil`, else `pastDueSince` + 14 days); null otherwise. */
  get suspendsAt(): Date | null {
    if (this._status !== 'PAST_DUE' || this._pastDueSince === null) return null;
    return graceEndsAt(this._pastDueSince, this._graceUntil);
  }

  /** A non-exempt trial whose first paid plan the manager has not confirmed (UC-136 A8). */
  get planConfirmationRequired(): boolean {
    return !this._exempt && this._status === 'TRIALING' && this._planConfirmedAt === null;
  }

  /**
   * The tenant-local date the unconfirmed default plan is invoiced on its own: the trial's end date
   * (the first due date) minus `PLAN_CONFIRM_FALLBACK_DAYS`, the lead `isDueForIssue` applies; null
   * once confirmed. Anchored to the trial end, not the renewal cursor: issuing that first invoice
   * moves `nextDueDate` a cycle forward while the trial and the confirmation are still open.
   */
  get planConfirmationFallbackDate(): string | null {
    const firstInvoice = this.firstInvoiceFrom;
    if (!this.planConfirmationRequired || firstInvoice === null) return null;
    return addDaysUTC(firstInvoice, -PLAN_CONFIRM_FALLBACK_DAYS);
  }

  /**
   * The single entitlement formula: a purge requested (M27) or SUSPENDED → none; TRIALING → every
   * sellable feature (chatbot at BASIC); otherwise the items active now. Computed on demand, never
   * stored.
   */
  entitledAt(now: Date): SelectionEntry[] {
    if (this._purgeRequestedAt !== null || this._status === 'SUSPENDED') return [];
    if (this._status === 'TRIALING') return defaultSelection();
    return selectionActiveAt(this._items, now);
  }

  /**
   * The first instant at or after `now` at which `featureKey` stops being entitled, or `null` when
   * no end is pending (M26-S18b: the BOOKING cap). Reads the items directly: `entitledAt` grants
   * every feature during a trial, so it cannot see that the first paid period omits one.
   *
   * - `SUSPENDED`, or a purge requested (M27) → `null` (the entitlement gate already blocks
   *   everything).
   * - `TRIALING` → the feature is granted until `trialEndsAt`; if no item covers `trialEndsAt` that
   *   instant is the end, otherwise the chain of covering items is followed.
   * - otherwise → the chain of items covering `now`: an open-ended item ends nothing, an item with
   *   an `endsAt` that no successor covers (touching windows `[a,b) [b,c)` are one run) ends there.
   *   A feature not entitled now answers the end of its latest ended item (a date already past),
   *   so a write that passed the entitlement gate just before the end and reads the cap just after
   *   it is still refused beyond that boundary; a feature the subscription never held answers `null`.
   */
  entitlementEndsAt(featureKey: FeatureKey, now: Date): Date | null {
    if (this._purgeRequestedAt !== null || this._status === 'SUSPENDED') return null;
    let cursor: Date;
    if (this._status === 'TRIALING') {
      if (this._trialEndsAt === null) return null;
      cursor = this._trialEndsAt;
      if (!this._items.some((item) => item.featureKey === featureKey && item.isActiveAt(cursor))) {
        return cursor;
      }
    } else {
      cursor = now;
    }
    for (;;) {
      const covering = this._items.find(
        (item) => item.featureKey === featureKey && item.isActiveAt(cursor),
      );
      if (!covering) return cursor === now ? this.latestEndOf(featureKey, now) : cursor;
      if (covering.endsAt === null) return null;
      cursor = covering.endsAt;
    }
  }

  // The end of the latest item of the feature that has already ended at `now`, or `null` when none.
  private latestEndOf(featureKey: FeatureKey, now: Date): Date | null {
    let latest: Date | null = null;
    for (const item of this._items) {
      const end = item.endsAt;
      if (item.featureKey !== featureKey || end === null || end.getTime() > now.getTime()) continue;
      if (latest === null || end.getTime() > latest.getTime()) latest = end;
    }
    return latest;
  }

  /**
   * The BOOKING cap (M26-S18b): the `YYYY-MM-DD` of the first day BOOKING no longer applies, in
   * this subscription's timezone, or `null` when no end is pending.
   */
  bookableUntil(now: Date): string | null {
    const end = this.entitlementEndsAt('BOOKING', now);
    return end === null ? null : utcDateToLocalDate(end, this.timezone.value);
  }

  /**
   * Why the plan cannot be changed now, or `null` when it can (UC-136 A2, A4, UC-117 A7). Exempt
   * first, then an operator suspension, `PAST_DUE` and a scheduled cancel. A suspension for payment
   * is deliberately editable: the saved selection is what the reactivation grants (A14).
   */
  get planReadOnlyReason(): PlanReadOnlyReason | null {
    if (this._exempt) return 'EXEMPT';
    if (this._status === 'SUSPENDED' && this._suspensionReason === 'OPERATOR') {
      return 'OPERATOR_SUSPENDED';
    }
    if (this._status === 'PAST_DUE') return 'PAST_DUE';
    if (this._cancelAt !== null && this._status !== 'SUSPENDED') return 'CANCEL_SCHEDULED';
    return null;
  }

  /** The plan going forward: the items with no end date (a feature scheduled to leave is not in it). */
  get selection(): SelectionEntry[] {
    return openSelection(this._items);
  }

  /** Validates a proposed FINAL selection against this plan (pure). See `validateSelection`. */
  validateSelection(proposed: readonly SelectionEntry[]): void {
    validateSelection(this.selection, proposed);
  }

  /**
   * The tenant-local date a plan change saved now takes effect: the start of the next service
   * period that is not yet paid (UC-136 main flow 3, A7).
   * - `TRIALING`: the first invoice's start (the trial's end day), or, when that invoice is already
   *   paid (`nextPeriodPaid`), the period after it. A trial has no `currentPeriodEnd`, so the
   *   charge fact is the only way to know.
   * - `ACTIVE` / `PAST_DUE`: the day after `currentPeriodEnd`, which `markPeriodPaid` already moves
   *   past a period paid ahead, so `nextPeriodPaid` needs no second shift here (it would skip one).
   * - `SUSPENDED` and exempt: `null`. A payment suspension applies the plan at the reactivation
   *   payment (A14); an operator suspension and an exempt subscription have no paid period to wait for.
   */
  nextPeriodStart(nextPeriodPaid: boolean): CalendarDate | null {
    if (this._exempt || this._status === 'SUSPENDED') return null;
    if (this._status === 'TRIALING') {
      const first = this.firstInvoiceFrom;
      if (first === null) return null;
      const start = CalendarDate.reconstitute(first);
      return nextPeriodPaid ? issuedPeriodWindow(start, this._anchorDay).nextDueDate : start;
    }
    if (this._currentPeriodEnd === null) return null;
    return this.dayAfterLocal(this._currentPeriodEnd);
  }

  // The tenant-local day after the one `instant` falls on: where the period after a paid one starts.
  private dayAfterLocal(instant: Date): CalendarDate {
    const day = utcDateToLocalDate(instant, this.timezone.value);
    return CalendarDate.reconstitute(addDaysUTC(day, 1));
  }

  /**
   * What saving `proposed` would change, with the date each change takes effect (`nextPeriodStart`).
   * Pure: nothing is saved and no price is read; the use case adds the total. Rejects exactly as
   * `validateSelection` does.
   */
  previewSelection(proposed: readonly SelectionEntry[], nextPeriodPaid = false): SelectionPreview {
    this.validateSelection(proposed);
    const effectiveFrom = this.nextPeriodStart(nextPeriodPaid);
    const current = new Map(this.selection.map((entry) => [entry.featureKey, entry.tier]));
    const next = new Map(proposed.map((entry) => [entry.featureKey, entry.tier]));
    const changes: SelectionChange[] = [];
    for (const featureKey of FEATURE_KEYS) {
      const before = current.get(featureKey);
      const after = next.get(featureKey);
      if (before === after) continue;
      changes.push({
        featureKey,
        kind: selectionChangeKind(before, after),
        fromTier: before ?? null,
        toTier: after ?? null,
        effectiveFrom,
      });
    }
    return { changes, effectiveFrom };
  }

  /**
   * UC-136: from `from` on, the plan is exactly `selection`; nothing before `from` moves. Rows that
   * leave end at `from`, rows scheduled by an earlier save at or after it are rebuilt, and a feature
   * nobody covers gets an open-ended row from `from` (`subscription-timeline.ts`). Idempotent: the
   * same selection at the same instant changes nothing. `from` is the start of the next unpaid
   * period (`nextPeriodStart`), or the save moment while suspended for payment, where nothing is
   * entitled. Rejected while `planReadOnlyReason` is set. Returns what was added and removed
   * relative to the plan going forward before the call, for `PlanChanged` (raised by the caller:
   * the alignment below must never publish it).
   */
  applySelectionFrom(
    from: Date,
    selection: readonly SelectionEntry[],
    actor: string,
  ): SelectionDelta {
    const reason = this.planReadOnlyReason;
    if (reason !== null) throw new PlanChangeNotAllowedError(reason);
    this.validateSelection(selection);
    return this.reshapeTimeline(from, selection, actor);
  }

  /**
   * A charge that had been cancelled was paid anyway (UC-114 step 4): the paid service window
   * `[windowStart, windowEnd)` keeps the plan the charge was issued for, and the plan going forward
   * applies from `windowEnd`. Does nothing when the plan already holds the charge's lines at
   * `windowStart` (an ordinary cancel), and for an exempt or suspended subscription, whose plan
   * rows no payment moves (an operator suspension is not lifted by a payment, and an exempt
   * subscription always holds every feature). Returns whether any row moved.
   */
  alignToPaidCharge(windowStart: Date, windowEnd: Date, lines: readonly SelectionEntry[]): boolean {
    if (this._exempt || this._status === 'SUSPENDED' || lines.length === 0) return false;
    if (this.planHolds(lines, windowStart, windowEnd)) return false;
    const forward = openSelection(this._items);
    this.reshapeTimeline(windowStart, lines, SYSTEM_ACTOR);
    this.reshapeTimeline(windowEnd, forward, SYSTEM_ACTOR);
    return true;
  }

  /**
   * Records that the manager saved a plan (docs/DOMAIN_EVENTS.md § PlanChanged), in the same
   * transaction as `applySelectionFrom`: the event drains with this subscription's `save()`. The
   * alignment never calls it. Nothing is raised for a save that changed nothing (an empty delta).
   * `effectiveFrom` is `null` for a selection saved while suspended for payment.
   */
  recordPlanChanged(input: PlanChangedRecord): void {
    const { delta } = input;
    if (delta.added.length === 0 && delta.removed.length === 0) return;
    this.addDomainEvent(
      new PlanChanged(this.tenantId, input.correlationId, {
        subscriptionId: this.id,
        recipientEmail: input.recipientEmail,
        effectiveFrom: input.effectiveFrom?.toISOString() ?? null,
        cycle: this.cycle,
        newTotalMinor: input.newTotalMinor,
        currency: this.currency,
        added: delta.added.map(({ featureKey, tier }) => ({ featureKey, tier })),
        removed: delta.removed.map(({ featureKey, tier }) => ({ featureKey, tier })),
      }),
    );
  }

  /**
   * Whether `previewPriceChange` needs the paid-ahead fact: only a trial whose first invoice starts
   * on or after the change's date, where a paid first invoice moves the first affected due date to
   * the period after it. Everywhere else the period start does not depend on it, so the caller
   * skips the charge read.
   */
  needsNextPeriodPaidForPriceChange(effectiveFrom: CalendarDate): boolean {
    const first = this.firstInvoiceFrom;
    return (
      this._status === 'TRIALING' &&
      first !== null &&
      !CalendarDate.reconstitute(first).isBefore(effectiveFrom)
    );
  }

  /**
   * What an operator's list-price change does to this plan (UC-112), without raising anything: the
   * dry run's view. `null` when none of the open items changes price, and for an exempt or
   * suspended subscription, which is never told.
   */
  previewPriceChange(request: PriceChangePreviewRequest): PriceChangePreview | null {
    // An exempt tenant is never told about billing, and a suspended one has no plan going forward.
    if (this._exempt || this._status === 'SUSPENDED') return null;
    return buildPriceChangePreview({
      selection: this.selection,
      cycle: this.cycle,
      anchorDay: this._anchorDay,
      nextPeriodStart: this.nextPeriodStart(request.nextPeriodPaid),
      effectiveFrom: request.effectiveFrom,
      quotes: request.quotes,
    });
  }

  /**
   * Raises `SubscriptionPriceChangeAnnounced` for this tenant's own changed features (the event
   * enters the outbox through the publisher, never built by a use case). Changes no state and takes
   * no lock: the notice is advisory. Returns whether the tenant is affected (an event was raised).
   */
  announcePriceChange(input: PriceChangeAnnouncement): boolean {
    const preview = this.previewPriceChange(input);
    if (preview === null) return false;
    this.addDomainEvent(
      new SubscriptionPriceChangeAnnounced(this.tenantId, input.correlationId, {
        changes: preview.changes,
        currency: this.currency,
        effectiveFrom: input.effectiveFrom.value,
        firstAffectedDueDate: preview.firstAffectedDueDate.value,
        newMonthlyTotalMinor: preview.newMonthlyTotalMinor,
        batchId: input.batchId,
        recipientEmail: input.recipientEmail,
      }),
    );
    return true;
  }

  /**
   * Whether a purge may be requested now for `reason` (UC-132, UC-147): throws and changes nothing
   * when it may not. The owner flag is resolved by the caller (the aggregate never reads
   * configuration, like `clearExempt`). The order is the answer's priority: Ikaro's own tenant
   * (`PurgeProtectedError`), then a purge already requested, whatever became of its job
   * (`PurgeInProgressError`), then the reason's own rule (`PurgeNotAllowedError`, with the instant
   * it becomes eligible when a suspension is merely too young). The coordinator calls it on the
   * subscription it locked under B-R1, before `requestPurge`.
   */
  assertPurgeAdmissible(reason: PurgeReason, now: Date, isPlatformOwner: boolean): void {
    if (isPlatformOwner) throw new PurgeProtectedError();
    if (this._purgeRequestedAt !== null) throw new PurgeInProgressError();
    assertPurgeReasonAdmissible(
      reason,
      {
        status: this._status,
        suspendedAt: this._suspendedAt,
        exempt: this._exempt,
        suspensionReason: this._suspensionReason,
        hasEverPaid: this._hasEverPaid,
        nominalPurgeAt: this.nominalPurgeAt,
        purgeWarnedAt: this._purgeWarning7SentAt,
      },
      now,
    );
  }

  /**
   * Marks the subscription as the subject of a purge (M27). State only: it checks no status and
   * raises no event, and the job insert belongs to the coordinator. The caller has to run
   * `assertPurgeAdmissible` first on the instance it locked under B-R1; this method does not
   * repeat it. Set once and never cleared; a second call keeps the first instant.
   */
  requestPurge(now: Date): void {
    if (this._purgeRequestedAt !== null) return;
    this._purgeRequestedAt = now;
  }

  /**
   * Whether the seven-day clean-up warning is due now (UC-132 step 1): suspended for a reason that is
   * warned (not `SELF_DISCARD`, which the sweep purges after 24 hours with no e-mail), not exempt, no
   * purge requested, not yet warned, and `now` is at or past the nominal deadline minus seven days.
   */
  isPurgeWarningDue(now: Date): boolean {
    const nominal = this.nominalPurgeAt;
    if (
      nominal === null ||
      this._status !== 'SUSPENDED' ||
      this._exempt ||
      this._suspensionReason === 'SELF_DISCARD' ||
      this._purgeRequestedAt !== null ||
      this._purgeWarning7SentAt !== null
    ) {
      return false;
    }
    return now.getTime() >= nominal.getTime() - PURGE_WARNING_DAYS * DAY_MS;
  }

  /**
   * Marks the seven-day warning as handed to Notification and raises one `TenantPurgeWarning` carrying
   * the effective purge date (the later of the nominal deadline and `now` + 7 days). Returns `false`
   * with no change and no event when the warning is not due or was already marked, so a second run the
   * same day sends nothing. The mark is cleared on reactivation, so a later suspension is warned again.
   */
  markPurgeWarned(now: Date, correlationId: string, recipientEmail: string | null): boolean {
    if (!this.isPurgeWarningDue(now)) return false;
    this._purgeWarning7SentAt = now;
    this.addDomainEvent(
      new TenantPurgeWarning(this.tenantId, correlationId, {
        subscriptionId: this.id,
        daysBefore: PURGE_WARNING_DAYS,
        purgeAt: (this.purgeAt as Date).toISOString(),
        suspensionReason: this._suspensionReason,
        recipientEmail,
      }),
    );
    return true;
  }

  /** The manager confirms the trial's first paid selection unchanged (UC-136 A13). */
  confirmPlan(now: Date): void {
    if (this._exempt || this._status !== 'TRIALING') {
      throw new PlanChangeNotAllowedError(this._exempt ? 'EXEMPT' : 'NOT_TRIALING');
    }
    if (this._planConfirmedAt !== null) throw new PlanAlreadyConfirmedError();
    this._planConfirmedAt = now;
  }

  // The plan equals `lines` at the window's start and at every row boundary inside it: a plan saved
  // between the payment and the delayed webhook changes the plan in the middle of the paid window.
  private planHolds(lines: readonly SelectionEntry[], windowStart: Date, windowEnd: Date): boolean {
    const boundaries = this._items
      .flatMap((item) => [item.startsAt, item.endsAt])
      .filter(
        (at): at is Date =>
          at !== null && at.getTime() > windowStart.getTime() && at.getTime() < windowEnd.getTime(),
      );
    return [windowStart, ...boundaries].every((at) =>
      sameSelection(selectionActiveAt(this._items, at), lines),
    );
  }

  private reshapeTimeline(
    from: Date,
    selection: readonly SelectionEntry[],
    actor: string,
  ): SelectionDelta {
    const before = openSelection(this._items);
    const result = applySelectionTimeline(this._items, from, selection, actor);
    if (result.changed) {
      assertNoOverlap(result.items);
      this._items = result.items;
      this._itemsDirty = true;
    }
    return diffSelections(before, openSelection(this._items));
  }

  /**
   * Operator suspension (abuse / takedown): payment does not lift it, only `unsuspendOperator`.
   * An exempt subscription is never suspended. A tenant that is already suspended, for any
   * reason, is left exactly as it is (no change, no event): converting a payment suspension into an
   * `OPERATOR` one would let the operator lift it with `unsuspendOperator` and restore access
   * without a payment, which UC-111 forbids. Returns whether the state changed.
   */
  suspendByOperator(now: Date, correlationId: string, recipientEmail: string | null): boolean {
    this.assertNotExempt();
    if (this._status === 'SUSPENDED') return false;
    this.suspend('OPERATOR', now, correlationId, recipientEmail);
    return true;
  }

  /**
   * The status sweep's non-payment suspension (UC-115 rules 2 and 3): an unpaid `TRIALING`
   * subscription goes straight to `SUSPENDED`, a `PAST_DUE` one when its grace has run out. The
   * caller decides it is due (`isTrialSettlementOver`, `isGraceOver`); a subscription in any other
   * status, or already suspended, is left as it is. Exempt: refused. Returns whether it changed.
   */
  suspendForNonPayment(now: Date, correlationId: string, recipientEmail: string | null): boolean {
    this.assertNotExempt();
    if (this._status !== 'TRIALING' && this._status !== 'PAST_DUE') return false;
    this.suspend('NON_PAYMENT', now, correlationId, recipientEmail);
    return true;
  }

  /**
   * A cancellation takes effect (UC-115 rule 4; `cancelNow`, the manager's immediate cancel of
   * M26-S20, writes the same suspension): a status that still has access goes to `SUSPENDED`
   * with reason `CANCELED`. An already suspended
   * subscription keeps its own reason, so a payment suspension is never relabelled and its recovery
   * charge stays payable. Exempt: refused. Returns whether it changed.
   */
  suspendCanceled(now: Date, correlationId: string, recipientEmail: string | null): boolean {
    this.assertNotExempt();
    if (this._status === 'SUSPENDED') return false;
    this.suspend('CANCELED', now, correlationId, recipientEmail);
    return true;
  }

  /**
   * UC-141: the manager discards a never-paid tenant. A suspension, never a purge request: a
   * `TRIALING` tenant is suspended with `SELF_DISCARD` at `now`; a never-paid tenant already
   * suspended for `NON_PAYMENT` or `CANCELED` keeps its `suspended_at` and only its reason changes
   * (it is denied already, so a new wait would protect nothing). `SubscriptionSuspended` is raised
   * with no recipient: a discard sends no e-mail. A `SELF_DISCARD` tenant is already discarded:
   * no change, no event, returns `false` (the use case answers the same `purgeAt`).
   *
   * Refused: a purge already requested (`PurgeInProgressError`), an exempt, ever-paid, `ACTIVE`,
   * `PAST_DUE` or `OPERATOR`/`PAYMENT_REVERSED`-suspended subscription (`DiscardNotAllowedError`).
   */
  discard(now: Date, correlationId: string): boolean {
    if (this._purgeRequestedAt !== null) throw new PurgeInProgressError();
    if (this._exempt || this._hasEverPaid || !this.discardableState) {
      throw new DiscardNotAllowedError();
    }
    if (this._suspensionReason === 'SELF_DISCARD') return false;
    if (this._status === 'TRIALING') {
      this.suspend('SELF_DISCARD', now, correlationId, null);
      return true;
    }
    this._suspensionReason = 'SELF_DISCARD';
    this.addSuspended(this._suspendedAt ?? now, correlationId, null);
    return true;
  }

  /** Whether the state is one a discard applies to: an unpaid trial, or a payment or cancel suspension (or already discarded). */
  private get discardableState(): boolean {
    if (this._status === 'TRIALING') return true;
    return (
      this._status === 'SUSPENDED' &&
      (this._suspensionReason === 'NON_PAYMENT' ||
        this._suspensionReason === 'CANCELED' ||
        this._suspensionReason === 'SELF_DISCARD')
    );
  }

  /**
   * The manager may discard this tenant now, the same predicate `discard` enforces. `false` for an already discarded one:
   * the page shows its banner and the POST stays idempotent.
   */
  get canDiscard(): boolean {
    return (
      this._purgeRequestedAt === null &&
      !this._exempt &&
      !this._hasEverPaid &&
      this.discardableState &&
      this._suspensionReason !== 'SELF_DISCARD'
    );
  }

  /**
   * The manager cancels and access continues to `cancelAt`, the end of the last paid period
   * (UC-133): sets it and raises `SubscriptionCancelled` (`immediate: false`). The status sweep
   * suspends at `cancelAt` (UC-115 rule 4). Refused for an exempt or suspended subscription and for
   * one already cancelling.
   */
  scheduleCancel(cancelAt: Date, correlationId: string, recipientEmail: string | null): void {
    this.assertCancellable();
    this._cancelAt = cancelAt;
    this.raiseCancelled(cancelAt, false, correlationId, recipientEmail);
  }

  /**
   * The manager cancels and nothing is paid (a `PAST_DUE` subscription or an unpaid trial, UC-133
   * A3): `SUSPENDED` with reason `CANCELED` at once, raising `SubscriptionCancelled`
   * (`immediate: true`) and `SubscriptionSuspended`. The suspended email is suppressed for this
   * reason, so the manager gets the one cancel email. Same refusals as `scheduleCancel`.
   */
  cancelNow(now: Date, correlationId: string, recipientEmail: string | null): void {
    this.assertCancellable();
    this.raiseCancelled(now, true, correlationId, recipientEmail);
    this.suspend('CANCELED', now, correlationId, recipientEmail);
  }

  /**
   * The first day after the paid period a scheduled cancel protects: the start of the period whose
   * unpaid charge the cancel cancelled. `null` when nothing is scheduled.
   */
  get cancelledPeriodStart(): CalendarDate | null {
    return this._cancelAt === null ? null : this.dayAfterLocal(this._cancelAt);
  }

  /** A scheduled cancel that has not taken effect yet: access remains, and the manager can undo it. */
  get cancelScheduled(): boolean {
    return this._cancelAt !== null && this._status !== 'SUSPENDED';
  }

  /**
   * What the manager's reactivate does here (UC-134): `CLEAR_CANCEL` for a scheduled cancel,
   * `RECOVERY` for a payment suspension (`NON_PAYMENT`, `PAYMENT_REVERSED`, `CANCELED`). An
   * `OPERATOR` suspension is lifted only by the operator, and anything else has nothing to reactivate.
   * A scheduled cancel whose `cancelAt` has passed is no longer undoable (the paid period is over and
   * the sweep suspends it next): refused, so the manager pays the recovery charge instead of getting
   * the grace for free. Same boundary as `isCancelDue`, the sweep's own.
   */
  reactivationPath(now: Date): 'CLEAR_CANCEL' | 'RECOVERY' {
    if (this._exempt) throw new ReactivateNotAllowedError('NOTHING_TO_REACTIVATE');
    if (this._status === 'SUSPENDED') {
      if (this._suspensionReason === 'OPERATOR') {
        throw new ReactivateNotAllowedError('OPERATOR_SUSPENSION');
      }
      return 'RECOVERY';
    }
    if (this.isCancelDue(now)) throw new ReactivateNotAllowedError('CANCELLATION_DUE');
    if (this.cancelScheduled) return 'CLEAR_CANCEL';
    throw new ReactivateNotAllowedError('NOTHING_TO_REACTIVATE');
  }

  /**
   * Undoes a scheduled cancel inside the paid period (UC-134): clears `cancelAt`. The cancel
   * cancelled the unpaid charge of the period starting at `cancelledPeriodStart`, but
   * `next_due_date` had already moved past it when that charge was issued, so the issue job would
   * never pick that period again. With `restorePeriod` the due date moves back to that start (only
   * ever backwards), and the issuer, run by the use case after commit, issues the period again. The
   * use case passes `false` when a live charge already holds that period. Raises no event.
   */
  clearCancel(restorePeriod: boolean): void {
    const start = this.cancelledPeriodStart;
    if (start === null || !this.cancelScheduled) {
      throw new ReactivateNotAllowedError('NOTHING_TO_REACTIVATE');
    }
    this._cancelAt = null;
    if (restorePeriod && this._nextDueDate !== null && start.isBefore(this._nextDueDate)) {
      this._nextDueDate = start;
    }
  }

  /** UC-133's refusals, checked before anything is read: exempt, suspended, already cancelling. */
  assertCancellable(): void {
    const refusal = this.cancelRefusal();
    if (refusal === 'CANCELLING') throw new AlreadyCancellingError();
    if (refusal !== null) throw new CancelNotAllowedError(refusal);
  }

  /** Whether a cancel is possible now (the billing page's button): exactly when `assertCancellable` does not throw. */
  get canCancel(): boolean {
    return this.cancelRefusal() === null;
  }

  private cancelRefusal(): 'EXEMPT' | 'SUSPENDED' | 'CANCELLING' | null {
    if (this._exempt) return 'EXEMPT';
    if (this._status === 'SUSPENDED') return 'SUSPENDED';
    return this._cancelAt === null ? null : 'CANCELLING';
  }

  private raiseCancelled(
    cancelAt: Date,
    immediate: boolean,
    correlationId: string,
    recipientEmail: string | null,
  ): void {
    this.addDomainEvent(
      new SubscriptionCancelled(this.tenantId, correlationId, {
        subscriptionId: this.id,
        cancelAt: cancelAt.toISOString(),
        immediate,
        recipientEmail,
      }),
    );
  }

  /**
   * `ACTIVE` → `PAST_DUE` when a `PERIOD` charge has gone overdue (UC-115 rule 1): records
   * `pastDueSince` and raises `SubscriptionPastDue`, whose `suspendsAt` is the end of the grace.
   * Only `ACTIVE` moves: `TRIALING` has no `PAST_DUE`, and a suspended or exempt subscription is
   * left alone. Returns whether it changed.
   */
  markPastDue(now: Date, correlationId: string, recipientEmail: string | null): boolean {
    if (this._exempt || this._status !== 'ACTIVE') return false;
    this._status = 'PAST_DUE';
    this._pastDueSince = now;
    this.addDomainEvent(
      new SubscriptionPastDue(this.tenantId, correlationId, {
        subscriptionId: this.id,
        pastDueSince: now.toISOString(),
        suspendsAt: graceEndsAt(now, this._graceUntil).toISOString(),
        recipientEmail,
      }),
    );
    return true;
  }

  /**
   * `TRIALING` → `ACTIVE` once the trial window is over and the first charge is paid (UC-115 rule
   * 5). The period starts at `trialEndsAt` and is the first charge's own: one cycle on the anchor
   * day, which is the trial-end local day clamped to 28; `nextDueDate` stays where the issue job
   * moved it. Any other status, a trial still running and an exempt subscription are left as they
   * are. Returns whether it changed.
   */
  activateAfterTrial(now: Date): boolean {
    if (!this.hasTrialEnded(now) || this._trialEndsAt === null) return false;
    const zone = this.timezone.value;
    const endDate = utcDateToLocalDate(this._trialEndsAt, zone);
    const anchorDay = Math.min(Number(endDate.slice(8, 10)), ANCHOR_DAY_MAX);
    const window = issuedPeriodWindow(CalendarDate.reconstitute(endDate), anchorDay);
    this._status = 'ACTIVE';
    this._anchorDay = anchorDay;
    this._currentPeriodStart = this._trialEndsAt;
    this._currentPeriodEnd = localDateEndUTC(window.periodEnd.value, zone);
    this._pastDueSince = null;
    this._graceUntil = null;
    return true;
  }

  /**
   * The tenant-local date the current trial's first invoice covers from: the day the trial ends
   * (UC-113 issues it with that due date). `null` without a trial window. A subscription that was
   * exempted and cleared starts a new trial with a new date, so an older paid invoice is not its.
   */
  get firstInvoiceFrom(): string | null {
    return this._trialEndsAt === null
      ? null
      : utcDateToLocalDate(this._trialEndsAt, this.timezone.value);
  }

  /**
   * The first tenant-local day a paid `PERIOD` charge can belong to the current billing lifecycle:
   * the day the trial ends while `TRIALING` (its first invoice starts there), otherwise the day the
   * current period starts. Anything that starts earlier was paid in an earlier lifecycle (an
   * exempted-then-cleared tenant starts a fresh trial and keeps its old paid charges) or ends no
   * later than `current_period_end`, which the cancel date reads on its own. `null` without a start.
   */
  get paidChargesFrom(): CalendarDate | null {
    if (this._status === 'TRIALING') {
      const first = this.firstInvoiceFrom;
      return first === null ? null : CalendarDate.reconstitute(first);
    }
    return this._currentPeriodStart === null
      ? null
      : CalendarDate.reconstitute(
          utcDateToLocalDate(this._currentPeriodStart, this.timezone.value),
        );
  }

  /** The trial window is over (rules 2 and 5): `TRIALING`, not exempt, `trialEndsAt` reached. */
  hasTrialEnded(now: Date): boolean {
    return (
      !this._exempt &&
      this._status === 'TRIALING' &&
      this._trialEndsAt !== null &&
      now.getTime() >= this._trialEndsAt.getTime()
    );
  }

  /**
   * Rule 2 is due: the trial is over and its settlement margin has passed. `paymentReturnSeen` says
   * the manager came back from the payment page while the first charge is still open, which
   * lengthens the margin from 24 hours to 3 business days.
   */
  isTrialSettlementOver(now: Date, paymentReturnSeen: boolean): boolean {
    if (!this.hasTrialEnded(now) || this._trialEndsAt === null) return false;
    const deadline = trialSettlementDeadline(this._trialEndsAt, this.timezone, paymentReturnSeen);
    return now.getTime() > deadline.getTime();
  }

  /** Rule 3 is due: `PAST_DUE`, not exempt, and past `graceUntil` or `pastDueSince` + 14 days. */
  isGraceOver(now: Date): boolean {
    if (this._exempt || this._status !== 'PAST_DUE' || this._pastDueSince === null) return false;
    return now.getTime() > graceEndsAt(this._pastDueSince, this._graceUntil).getTime();
  }

  /** Rule 4 is due: `cancelAt` reached while the subscription still has access (a suspended one keeps its reason). */
  isCancelDue(now: Date): boolean {
    return (
      !this._exempt &&
      this._status !== 'SUSPENDED' &&
      this._cancelAt !== null &&
      now.getTime() >= this._cancelAt.getTime()
    );
  }

  /**
   * Lifts an `OPERATOR` suspension — and only that one. Access returns as `TRIALING` when the
   * trial window is still running (the trial was never consumed), otherwise as `ACTIVE`. The
   * clean-up clock and its warning marks are cleared. Raises `SubscriptionReactivated`. A
   * subscription that is not suspended is already in the requested state: no change, returns
   * `false`. A payment-based suspension is refused. Returns whether the state changed.
   */
  unsuspendOperator(now: Date, correlationId: string, recipientEmail: string | null): boolean {
    if (this._status !== 'SUSPENDED') return false;
    if (this._suspensionReason !== 'OPERATOR' || this._suspendedAt === null) {
      throw new UnsuspendNotAllowedError(
        'Only an OPERATOR suspension can be lifted by the operator; a payment-based one needs a payment',
      );
    }
    const suspendedAt = this._suspendedAt;
    const trialRunning = this._trialEndsAt !== null && this._trialEndsAt.getTime() > now.getTime();
    this._status = trialRunning ? 'TRIALING' : 'ACTIVE';
    this.clearSuspension();
    // Access returns as `TRIALING` or `ACTIVE`, never `PAST_DUE`: a grace clock the subscription
    // carried into the suspension must not outlive it, or the status sweep would judge a later
    // `PAST_DUE` against the old instants.
    this._pastDueSince = null;
    this._graceUntil = null;
    this.addReactivated(now, suspendedAt, correlationId, recipientEmail);
    return true;
  }

  /**
   * A `PERIOD` charge was paid (UC-114). Always records `hasEverPaid`. `TRIALING` stays as it is
   * (the status sweep writes the period at trial end); an exempt subscription and an `OPERATOR`
   * suspension are never changed by a payment. Otherwise the subscription is `ACTIVE`: the period
   * end moves to `max(current end, the charge's end)`, the start to the charge's start only when
   * that day is today or earlier (an invoice issued early does not change the current period),
   * `pastDueSince` / `graceUntil` clear, and a payment suspension ends (raising
   * `SubscriptionReactivated`). The period is the charge's own: `anchorDay` and `nextDueDate`
   * belong to the issue of the next charge and are never touched here. Returns whether the
   * subscription changed.
   */
  markPeriodPaid(
    periodStart: CalendarDate,
    periodEnd: CalendarDate,
    now: Date,
    correlationId: string,
    recipientEmail: string | null,
  ): boolean {
    const everPaid = this._hasEverPaid;
    this._hasEverPaid = true;
    const paidFlagChanged = !everPaid;
    if (this._exempt || this._status === 'TRIALING') return paidFlagChanged;
    if (this._status === 'SUSPENDED' && this._suspensionReason === 'OPERATOR') {
      return paidFlagChanged;
    }
    const suspendedAt = this._status === 'SUSPENDED' ? this._suspendedAt : null;
    const tz = this.timezone.value;
    const endsAt = localDateEndUTC(periodEnd.value, tz);
    if (this._currentPeriodEnd === null || endsAt.getTime() > this._currentPeriodEnd.getTime()) {
      this._currentPeriodEnd = endsAt;
    }
    // A scheduled cancel protects the last paid period (UC-133): a payment that lands beyond it
    // (the invoice a cancel had closed, paid anyway while the provider cancel was failing or racing)
    // moves the end to what was paid for. The cancel stays scheduled.
    if (this._cancelAt !== null && endsAt.getTime() > this._cancelAt.getTime()) {
      this._cancelAt = endsAt;
    }
    const startsAt = localDateStartUTC(periodStart.value, tz);
    // Only forward: an older period's payment (a stale charge paid after a recovery payment began a
    // newer month) never moves the current period's start back.
    const advances =
      this._currentPeriodStart === null || startsAt.getTime() > this._currentPeriodStart.getTime();
    if (periodStart.value <= utcDateToLocalDate(now, tz) && advances) {
      this._currentPeriodStart = startsAt;
    }
    this._status = 'ACTIVE';
    this._pastDueSince = null;
    this._graceUntil = null;
    if (suspendedAt !== null) {
      this.clearSuspension();
      this._cancelAt = null;
      // A trial suspended before its end (a discard, a non-payment) has its selection waiting for
      // that end; paying its invoice ahead makes it `ACTIVE`, so the selection opens at the payment.
      this.openWaitingItemsForTrialAt(now);
      this.addReactivated(now, suspendedAt, correlationId, recipientEmail);
    }
    return true;
  }

  /**
   * A `RECOVERY` charge was paid (UC-114, UC-134): a payment suspension (`NON_PAYMENT`, `CANCELED`,
   * `PAYMENT_REVERSED`) ends. The subscription is `ACTIVE`, the suspension and its purge clock are
   * cleared, the new month starts at the payment moment and renews on the payment's tenant-local
   * day clamped to 28, and the next invoice falls due the day after the month ends. Raises
   * `SubscriptionReactivated`. Always records `hasEverPaid`; an exempt subscription, an `OPERATOR`
   * suspension and a subscription that is not suspended are left as they are (a payment never lifts
   * an operator suspension). A trial that never paid and was suspended before its end has its selection
   * waiting for that end (`[trialEndsAt, ∞)`): paying before it brings the selection back from the
   * payment, and the unused trial days are forfeited (UC-134). Returns whether the subscription changed.
   */
  reactivateOnPayment(
    paidAt: Date,
    now: Date,
    correlationId: string,
    recipientEmail: string | null,
  ): boolean {
    const everPaid = this._hasEverPaid;
    this._hasEverPaid = true;
    const paidFlagChanged = !everPaid;
    if (this._exempt || this._status !== 'SUSPENDED' || this._suspendedAt === null) {
      return paidFlagChanged;
    }
    if (this._suspensionReason === 'OPERATOR') return paidFlagChanged;
    const suspendedAt = this._suspendedAt;
    const window = recoveryPaymentWindow(paidAt, this.timezone);
    this._status = 'ACTIVE';
    this.clearSuspension();
    this._cancelAt = null;
    this._pastDueSince = null;
    this._graceUntil = null;
    this._currentPeriodStart = paidAt;
    this._currentPeriodEnd = window.periodEnd;
    this._anchorDay = window.anchorDay;
    this._nextDueDate = window.nextDueDate;
    this.openWaitingItemsForTrialAt(paidAt);
    this.addReactivated(now, suspendedAt, correlationId, recipientEmail);
    return true;
  }

  /**
   * A trial's selection is stored as items that start at the trial's end (trial access comes from the
   * status, there are no trial rows). A recovery payment that lands before that end makes the subscription
   * `ACTIVE` while none of them is in force yet, so every feature would be gone: they open at the payment.
   * Only the trial's own waiting items move: after the trial's end, an item that starts later is a scheduled
   * plan change and keeps its date.
   */
  private openWaitingItemsForTrialAt(at: Date): void {
    if (this._trialEndsAt === null || at.getTime() >= this._trialEndsAt.getTime()) return;
    const waiting = (item: SubscriptionItem): boolean =>
      item.startsAfter(at) && item.startsAt.getTime() === this._trialEndsAt?.getTime();
    if (!this._items.some(waiting)) return;
    this._items = this._items.map((item) => (waiting(item) ? item.openedAt(at) : item));
    this._itemsDirty = true;
  }

  /**
   * A full refund or a lost chargeback of a charge that **settled the current period** suspends
   * with `PAYMENT_REVERSED` and raises `SubscriptionSuspended`. A `PERIOD` charge settles it when
   * its days cover today in the subscription's zone; a `RECOVERY` charge when its payment moment is
   * the current period's start. Any other charge (an older period, a future one) changes no access,
   * and neither does `TRIALING` (nothing settled is being reversed), `SUSPENDED` (already off), an
   * exempt subscription or an `OPERATOR` suspension. Returns whether the subscription changed.
   */
  reversePayment(
    settled: ReversedChargeFacts,
    now: Date,
    correlationId: string,
    recipientEmail: string | null,
  ): boolean {
    if (this._exempt || (this._status !== 'ACTIVE' && this._status !== 'PAST_DUE')) return false;
    if (!this.settlesCurrentPeriod(settled, now)) return false;
    this.suspend('PAYMENT_REVERSED', now, correlationId, recipientEmail);
    return true;
  }

  private settlesCurrentPeriod(settled: ReversedChargeFacts, now: Date): boolean {
    if (settled.kind === 'RECOVERY') {
      return (
        settled.paidAt !== null &&
        this._currentPeriodStart !== null &&
        settled.paidAt.getTime() === this._currentPeriodStart.getTime()
      );
    }
    if (settled.periodStart === null || settled.periodEnd === null) return false;
    const today = utcDateToLocalDate(now, this.timezone.value);
    const coversToday = settled.periodStart.value <= today && today <= settled.periodEnd.value;
    // A charge older than the current period's start (a stale one paid after a recovery payment
    // began a newer month) is not what funds the period, even when its days still cover today.
    return coversToday && !this.hasMovedPast(settled.periodStart);
  }

  /**
   * An `ACTIVE`, non-exempt subscription whose current period began on a later tenant-local day than `periodStart`: a payment
   * for that older period buys nothing now (UC-114 step 4: the second payment is refunded in the
   * provider console and recorded `REFUNDED`).
   */
  hasMovedPast(periodStart: CalendarDate): boolean {
    return (
      this._status === 'ACTIVE' &&
      !this._exempt &&
      this._currentPeriodStart !== null &&
      periodStart.value < utcDateToLocalDate(this._currentPeriodStart, this.timezone.value)
    );
  }

  /**
   * Operator override of the 14-day grace: only while `PAST_DUE`, and never earlier than
   * `pastDueSince` + 14 days, and never earlier than a grace already stored — a grace extends the
   * window, it never shortens it. Returns whether the stored `graceUntil` changed (the same
   * instant again is a no-op).
   */
  extendGrace(graceUntil: Date): boolean {
    if (this._status !== 'PAST_DUE' || this._pastDueSince === null) {
      throw new GraceNotAllowedError('Grace can only be extended on a PAST_DUE subscription');
    }
    const earliest = DateTime.fromJSDate(this._pastDueSince, { zone: 'utc' })
      .plus({ days: GRACE_DAYS })
      .toJSDate();
    if (graceUntil.getTime() < earliest.getTime()) {
      throw new GraceNotAllowedError(
        `Grace cannot end before pastDueSince + ${GRACE_DAYS} days (${earliest.toISOString()})`,
      );
    }
    if (this._graceUntil !== null && graceUntil.getTime() < this._graceUntil.getTime()) {
      throw new GraceNotAllowedError(
        `Grace cannot end before the grace already set (${this._graceUntil.toISOString()})`,
      );
    }
    if (this._graceUntil?.getTime() === graceUntil.getTime()) return false;
    this._graceUntil = graceUntil;
    return true;
  }

  /**
   * Free access: `ACTIVE`, never charged, suspended, purged or emailed about billing. Reactivates a
   * suspended subscription without payment (UC-137 A3), clears every trial / period / due field
   * (an exempt subscription has none), ends the plan as it stands — not-yet-started items are
   * removed, running ones end at `now` — and opens every feature from `now`. Raises
   * `SubscriptionReactivated` when it ends a suspension. Already exempt: no-op. Returns whether
   * the state changed.
   */
  setExempt(now: Date, actor: string, correlationId: string): boolean {
    if (this._exempt) return false;
    const suspendedAt = this._status === 'SUSPENDED' ? this._suspendedAt : null;
    this._exempt = true;
    this._status = 'ACTIVE';
    this.clearSuspension();
    this._trialEndsAt = null;
    this._currentPeriodStart = null;
    this._currentPeriodEnd = null;
    this._nextDueDate = null;
    this._pastDueSince = null;
    this._graceUntil = null;
    this._cancelAt = null;
    this._planConfirmedAt = null;
    this.replacePlan(now, now, actor);
    // An exempt subscription is never emailed about billing: no recipient.
    if (suspendedAt !== null) this.addReactivated(now, suspendedAt, correlationId, null);
    return true;
  }

  /**
   * Back to paid: a fresh 14-day first-selection window (`TRIALING`) starting at `now`, the old
   * open-ended items ended and the default paid items `[trialEndsAt, ∞)` in their place.
   * `hasEverPaid` is never touched. The platform-owner tenant is never un-exempted
   * (`isPlatformOwner` is resolved by the caller from `PLATFORM_OWNER_TENANT_SLUG`). Not exempt: no-op.
   * Returns whether the state changed.
   */
  clearExempt(now: Date, actor: string, isPlatformOwner: boolean): boolean {
    if (!this._exempt) return false;
    if (isPlatformOwner) {
      throw new ExemptProtectedError("The platform owner's subscription is always exempt");
    }
    const window = trialWindow(now, this.timezone);
    this._exempt = false;
    this._status = 'TRIALING';
    this._trialEndsAt = window.trialEndsAt;
    this._nextDueDate = window.nextDueDate;
    this._anchorDay = window.anchorDay;
    this._currentPeriodStart = null;
    this._currentPeriodEnd = null;
    this._pastDueSince = null;
    this._graceUntil = null;
    this._cancelAt = null;
    this._planConfirmedAt = null;
    this.replacePlan(now, window.trialEndsAt, actor);
    return true;
  }

  /**
   * Whether the next `PERIOD` charge is to be issued today (UC-113): the subscription is `TRIALING`
   * or `ACTIVE`, not `exempt` and has a due date; the due date is within `CHARGE_ISSUE_LEAD_DAYS`
   * of `today`, or within `PLAN_CONFIRM_FALLBACK_DAYS` for a trial whose plan is still unconfirmed
   * (A10); and the period it starts is not past `cancelAt` (A5). `today` is the date in the
   * subscription's own zone, resolved by the caller. A `PAST_DUE` or `SUSPENDED` subscription is
   * never due: its `next_due_date` stays put until payment makes it `ACTIVE` again.
   */
  isDueForIssue(today: CalendarDate): boolean {
    if (this._exempt || this._nextDueDate === null) return false;
    if (this._status !== 'TRIALING' && this._status !== 'ACTIVE') return false;
    const unconfirmedTrial = this._status === 'TRIALING' && this._planConfirmedAt === null;
    const leadDays = issueLeadDays(unconfirmedTrial);
    if (this._nextDueDate.value > addDaysUTC(today.value, leadDays)) return false;
    if (this._cancelAt === null) return true;
    return localDateStartUTC(this._nextDueDate.value, this.timezone.value) < this._cancelAt;
  }

  /**
   * The tenant-local day the issue job next generates an invoice, for the billing page (M26-S40):
   * `next_due_date` minus the issue lead of `isDueForIssue`. `null` when there is nothing to
   * announce: exempt, `PAST_DUE`, `SUSPENDED`, no due date, a scheduled cancel (no invoice is
   * promised), an unconfirmed trial plan (its day is `planConfirmationFallbackDate`), an invoice
   * already open, a trial whose first invoice is paid, and when that day is today or already past
   * (it is being issued, or is held for a missing address). The charge facts are the caller's.
   */
  nextInvoiceIssueDate(today: CalendarDate, facts: NextInvoiceFacts): string | null {
    if (this._exempt || this._nextDueDate === null || this._cancelAt !== null) return null;
    if (this._status !== 'TRIALING' && this._status !== 'ACTIVE') return null;
    if (facts.openInvoice) return null;
    if (this._status === 'TRIALING' && (this._planConfirmedAt === null || facts.firstInvoicePaid)) {
      return null;
    }
    const issueOn = issueDateFor(this._nextDueDate, issueLeadDays(false));
    return issueOn > today.value ? issueOn : null;
  }

  /**
   * Issues the next period: returns the window the new charge covers and moves `next_due_date` one
   * cycle forward, in the same transaction as the charge insert, so an issued period is never
   * selected again (UC-113 step 3). The caller checked `isDueForIssue`.
   */
  advanceToNextPeriod(): IssuedPeriodWindow {
    if (this._nextDueDate === null) {
      throw new SubscriptionInvariantError(
        'A subscription with no due date has no period to issue',
      );
    }
    const window = issuedPeriodWindow(this._nextDueDate, this._anchorDay);
    this._nextDueDate = window.nextDueDate;
    return window;
  }

  /** Called by the repository after a successful insert/update with the version now stored. */
  markPersisted(version: number): void {
    this._version = version;
    this._itemsDirty = false;
  }

  private assertNotExempt(): void {
    if (this._exempt) {
      throw new ExemptProtectedError(
        'An exempt subscription is never suspended: clear exempt first',
      );
    }
  }

  // The one place a suspension is written, so every reason starts the clean-up clock and raises
  // `SubscriptionSuspended` the same way. The caller has checked that the transition is legal.
  private suspend(
    reason: SuspensionReason,
    now: Date,
    correlationId: string,
    recipientEmail: string | null,
  ): void {
    this._status = 'SUSPENDED';
    this._suspensionReason = reason;
    this._suspendedAt = now;
    this.addSuspended(now, correlationId, recipientEmail);
  }

  private addSuspended(
    suspendedAt: Date,
    correlationId: string,
    recipientEmail: string | null,
  ): void {
    this.addDomainEvent(
      new SubscriptionSuspended(this.tenantId, correlationId, {
        subscriptionId: this.id,
        reason: this._suspensionReason as SuspensionReason,
        suspendedAt: suspendedAt.toISOString(),
        purgeAt: this.purgeAtFrom(suspendedAt).toISOString(),
        recipientEmail,
      }),
    );
  }

  // A discarded tenant is erased `PURGE_MIN_SUSPENSION_HOURS` after the suspension (UC-141); every
  // other reason waits 90 days (never paid) or 180 (paid at least once).
  private purgeAtFrom(suspendedAt: Date): Date {
    if (this._suspensionReason === 'SELF_DISCARD') {
      return new Date(suspendedAt.getTime() + PURGE_MIN_SUSPENSION_HOURS * 60 * 60 * 1000);
    }
    const days = this._hasEverPaid ? PURGE_DAYS_PAID : PURGE_DAYS_NEVER_PAID;
    return DateTime.fromJSDate(suspendedAt, { zone: 'utc' }).plus({ days }).toJSDate();
  }

  private addReactivated(
    now: Date,
    suspendedAt: Date,
    correlationId: string,
    recipientEmail: string | null,
  ): void {
    this.addDomainEvent(
      new SubscriptionReactivated(this.tenantId, correlationId, {
        subscriptionId: this.id,
        reactivatedAt: now.toISOString(),
        suspendedAt: suspendedAt.toISOString(),
        recipientEmail,
        exempt: this._exempt,
      }),
    );
  }

  private clearSuspension(): void {
    this._suspensionReason = null;
    this._suspendedAt = null;
    this._purgeWarning7SentAt = null;
  }

  /** Ends the plan as it stands at `now` and opens every feature from `from`, in one step. */
  private replacePlan(now: Date, from: Date, actor: string): void {
    const kept = this._items.flatMap((item) => {
      if (item.startsAt.getTime() >= now.getTime()) return []; // not started: removed
      if (item.endsAt === null || item.endsAt.getTime() > now.getTime()) {
        return [item.endedAt(now)]; // running: ends now
      }
      return [item]; // already over: history
    });
    const added = Subscription.itemsFor(defaultSelection(), from, actor);
    this._items = [...kept];
    this.appendItems(added);
  }

  /** The only way items are added: no two windows of one feature may overlap (the DB GIST is the backstop). */
  private appendItems(added: readonly SubscriptionItem[]): void {
    for (const item of added) {
      if (this._items.some((existing) => existing.overlaps(item))) {
        throw new SubscriptionInvariantError(
          `Item windows of feature ${item.featureKey} must not overlap`,
        );
      }
      this._items.push(item);
    }
    this._itemsDirty = true;
  }
}
