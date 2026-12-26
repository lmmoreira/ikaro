import type { BillingProvider } from '../../domain/billing-account.aggregate';
import type { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import type { Charge } from '../../domain/charge.aggregate';
import type { ChargeKind, ChargeStatus } from '../../domain/charge.types';

export const CHARGE_REPOSITORY = Symbol('IChargeRepository');

export interface ListChargesQuery {
  limit: number;
  offset: number;
}

/**
 * Charges are their own aggregate (not a child of the subscription). Every finder is scoped by
 * `tenantId` except the explicitly cross-tenant job selectors, which take no tenant and are named
 * `…ForJob`. After B-R1 (the subscription row) a use case that changes an existing charge takes
 * B-C1 (`findByIdForUpdate`): docs/LOCK_CATALOG.md § Billing locks.
 */
export interface IChargeRepository {
  findById(tenantId: string, id: string): Promise<Charge | null>;

  /**
   * Lock B-C1: takes `FOR UPDATE` on the charge row, then loads its lines in the same transaction,
   * so a copy read before a provider call is never saved over a newer state. Must run inside an
   * active `ITransactionManager.run()`; throws outside one. Taken after B-R1.
   */
  findByIdForUpdate(tenantId: string, id: string): Promise<Charge | null>;

  /**
   * Lock B-C1 on several charges of one tenant at once: **one** query, `ORDER BY id`, `FOR UPDATE`,
   * their lines loaded in the same transaction. A use case that must lock more than one charge takes
   * them here, never one `findByIdForUpdate` after another (one round trip while the subscription
   * row is held, and one deterministic order). Answers the charges found, in id order; an unknown
   * id is simply absent. Must run inside an active `ITransactionManager.run()`; throws outside one.
   * Taken after B-R1.
   */
  findByIdsForUpdate(tenantId: string, ids: readonly string[]): Promise<Charge[]>;

  /**
   * Cross-tenant job lookup by our own charge id (the id sent to the provider as the external
   * reference), for the webhook that outruns the provider customer's save. It takes no tenant, so
   * the caller must compare the charge's tenant with the one it already resolved. Primary key.
   */
  findByIdForJob(id: string): Promise<Charge | null>;

  /** The webhook has resolved the tenant already; the provider is part of the key (`UQ_billing_charges_provider_charge`). */
  findByProviderChargeId(
    tenantId: string,
    provider: BillingProvider,
    providerChargeId: string,
  ): Promise<Charge | null>;

  /**
   * Whether a charge this one replaced may still be payable at the provider: another charge of the
   * subscription, of the same `kind` and (for a `PERIOD` charge) the same `period_start`, that is
   * `CANCELED` and either has `provider_cancel_pending` still set, or has **no provider id yet, a
   * creation still `PENDING` and a creation attempt started at or after `inFlightSince`** (a resolved
   * or abandoned creation, TD64, no longer holds a replacement back) (its provider call may still be running;
   * once it returns, the creation step sets the flag itself and cancels it) (UC-136 main flow 3,
   * UC-134). A replacement must not be made payable while this is true, or the payer holds two
   * payable invoices for one period; the cancel retry clears the flag and the creation retry then
   * proceeds. `excludeChargeId` is the replacement itself. Served by the subscription's own charges
   * (a handful of rows).
   */
  hasUnresolvedProviderCancel(
    tenantId: string,
    subscriptionId: string,
    kind: 'PERIOD' | 'RECOVERY',
    periodStart: string | null,
    excludeChargeId: string,
    inFlightSince: Date,
  ): Promise<boolean>;

  /** The charges a tenant can still pay (`PENDING` / `OVERDUE`), oldest due date first. */
  findOpenByTenant(tenantId: string): Promise<Charge[]>;

  /**
   * The charges the PROVIDER purge step (M27-S11) still has to settle at the provider, one page,
   * ordered by id after `afterId` (`null` starts the pass): open charges (`PENDING` / `OVERDUE`),
   * cancelled ones whose `provider_cancel_pending` flag is set, and cancelled ones whose provider
   * creation was in flight and never answered (`provider_creation_status = 'PENDING'`, no provider
   * id, a creation attempt recorded: the TD64 predicate; a charge cancelled before any attempt holds
   * nothing at the provider and is not selected). Tenant-scoped, served by `IDX_billing_charges_history`;
   * a tenant has a handful of charges, so the page is a cursor, not a scan. A charge that stays
   * unresolved stays selected, which is why the caller pages on from the last id.
   */
  listPurgeUnresolvedByTenant(
    tenantId: string,
    afterId: string | null,
    limit: number,
  ): Promise<Charge[]>;

  /** The subscription's one open `RECOVERY` charge (`UQ_billing_charges_open_recovery`), if any. */
  findOpenRecoveryBySubscription(tenantId: string, subscriptionId: string): Promise<Charge | null>;

  /**
   * The first `PERIOD` charge of the subscription's **current trial**: the one with the earliest
   * period start on or after `periodStartOnOrAfter` that is not `CANCELED` (a re-issued charge
   * replaces a cancelled one). A trial's invoice starts on the day the trial ends, so the caller
   * passes that tenant-local date: a subscription that was exempted and then cleared starts a new
   * trial but keeps its id and its history, and an older paid invoice must never stand in for the
   * new trial's. The trial's invoice for the status sweep (UC-115 rules 2 and 5); `null` when none
   * was issued. Served by `UQ_billing_charges_period (tenant_id, subscription_id, period_start)`.
   */
  findFirstPeriodCharge(
    tenantId: string,
    subscriptionId: string,
    periodStartOnOrAfter: string,
  ): Promise<Charge | null>;

  /**
   * The latest `period_end` among the subscription's `PAID` `PERIOD` charges, or `null` when none
   * was paid (UC-133: the end of the last paid period, which a next period already paid can push
   * past the current one). Served by `UQ_billing_charges_period (tenant_id, subscription_id,
   * period_start)`: a subscription has a handful of charges. `periodStartOnOrAfter` keeps a paid
   * period of an earlier lifecycle out of the answer (an exempted-then-cleared tenant starts a
   * fresh trial and its old paid charges stay in the table); `null` applies no bound.
   */
  findLatestPaidPeriodEnd(
    tenantId: string,
    subscriptionId: string,
    periodStartOnOrAfter: CalendarDate | null,
  ): Promise<CalendarDate | null>;

  /** One page of a tenant's history, newest due date first (id as tiebreak), with the unpaged total. */
  listByTenantPage(
    tenantId: string,
    query: ListChargesQuery,
  ): Promise<{ items: Charge[]; total: number }>;

  /**
   * The operator list's charge facts (UC-111, M26-S14) for one page of tenants: **one** query for
   * all of them (never one per tenant), scoped by `tenant_id = ANY(tenantIds)` so only the page's
   * own tenants can appear. A tenant with no charge is absent from the answer. At most one page of
   * ids (the operator list caps it at 100); an empty input answers empty without a query. Served by
   * `IDX_billing_charges_history`.
   */
  summarizeForOperator(tenantIds: readonly string[]): Promise<OperatorChargeSummary[]>;

  /**
   * Inserts a new charge with its lines, or updates a loaded one under its optimistic `version`
   * (`ChargeConcurrentModificationError` when the row moved). An update writes **only the mutable
   * columns**, never `provider_creation_attempts` / `provider_creation_last_attempt_at`: the claim
   * owns those. A unique violation is `ChargeAlreadyExistsError` (`UQ_billing_charges_period`) or
   * `RecoveryChargeAlreadyOpenError` (`UQ_billing_charges_open_recovery`): the caller re-reads the
   * existing charge.
   */
  save(charge: Charge): Promise<void>;

  /**
   * The creation lease every creator takes before any `createCharge`: one conditional `UPDATE`
   * that sets the last-attempt instant to `now` and adds 1 to the attempts, only for an open
   * (`PENDING` / `OVERDUE`) charge whose creation is still `PENDING`, with no provider id, whose
   * last attempt is older than the lease (a cancelled or paid charge is never claimed). Returns whether this
   * caller owns the creation. It is the **single place that increments the attempts**, runs as its
   * own statement (never joining the caller's transaction: the lease must be committed before the
   * provider call) and takes no B-C1.
   */
  claimForProviderCreation(tenantId: string, chargeId: string, now: Date): Promise<boolean>;

  // ── Cross-tenant job selectors (no tenant: ids only, each served by its own standalone index) ──

  /**
   * Open charges waiting for the provider whose lease is free at `now` (never attempted, or last
   * attempted more than the lease ago), least recently attempted first (`provider_creation_last_attempt_at`
   * NULLS FIRST, then id: the order of `IDX_billing_charges_creation_retry`), one page after the
   * `after` row: the creation retry. A charge the retry skips (held identity, a profile with no
   * adapter) stays selected, so the caller pages on from the last row it was given instead of asking
   * for the head again.
   * `IDX_billing_charges_creation_retry`.
   */
  listPendingCreationForJob(
    now: Date,
    limit: number,
    after?: PendingCreationRef,
  ): Promise<PendingCreationRef[]>;

  /**
   * Cross-tenant job selector (UC-115 rule 1, M26-S06): one page of the `PENDING` charges whose
   * provider creation is `READY` (the payer has a payment link) and whose due date is on or before
   * `dueOnOrBefore`, ordered by `(due_date, id)`, at most `limit`, after the `after` row. The date
   * is the caller's UTC date (each charge's due date is in its subscription's own zone, so the
   * sweep re-checks the local date). A charge the sweep skips stays selected, so the caller pages on
   * from the last row. Served by `IDX_billing_charges_open`; `status = 'PENDING'` repeats its
   * predicate literally and the `READY` filter is residual.
   */
  listOverdueCandidatesForJob(
    dueOnOrBefore: string,
    limit: number,
    after?: OverdueChargeRef,
  ): Promise<OverdueChargeRef[]>;

  // The reconcile selectors (UC-116, M26-S07). Each is one page of ids, at most `limit`, after the
  // `after` row, in its own index's order, and is served by that index alone. A charge the pass
  // leaves open stays selected, so the caller pages on from the last row it was given: asking for
  // the head again would return the same oldest rows and starve the rest.

  /** Open charges whose due date is on or before `dueOnOrBefore`, by `(due_date, id)`: `IDX_billing_charges_open`. */
  listOpenDueForJob(
    dueOnOrBefore: string,
    limit: number,
    after?: DueChargeRef,
  ): Promise<DueChargeRef[]>;

  /**
   * Open charges whose due date lies in `[fromDate, toDate]` (`YYYY-MM-DD`), by `(due_date, id)`
   * (UC-139, M26-S09): the charges a dunning reminder can still be due for. The window is wider
   * than the reminder offsets by a day, so the job re-checks each subscription's own local date; a
   * charge it skips stays inside it, so the caller pages on from the last row. Bounded on purpose:
   * a charge that is never paid leaves the window once its last reminder has passed.
   * `IDX_billing_charges_open`.
   */
  listOpenDueBetweenForJob(
    fromDate: string,
    toDate: string,
    limit: number,
    after?: DueChargeRef,
  ): Promise<DueChargeRef[]>;

  /** Every open charge, by `(due_date, id)`: `IDX_billing_charges_open`. */
  listOpenForJob(limit: number, after?: DueChargeRef): Promise<DueChargeRef[]>;

  /**
   * Open `RECOVERY` charges, by `(tenant_id, subscription_id)`: a suspended tenant's way back.
   * `UQ_billing_charges_open_recovery` holds at most one per subscription, so the key is unique.
   */
  listOpenRecoveryForJob(limit: number, after?: RecoveryChargeRef): Promise<RecoveryChargeRef[]>;

  /**
   * Open charges of `TRIALING` subscriptions whose trial ends on or before `trialEndsOnOrBefore`,
   * by `(due_date, id)`: the trial index (`IDX_billing_subscriptions_trial_ends_at`) into the
   * charge's own `(tenant_id, subscription_id, period_start)` unique index.
   */
  listOpenTrialChargesForJob(
    trialEndsOnOrBefore: Date,
    limit: number,
    after?: DueChargeRef,
  ): Promise<DueChargeRef[]>;

  /** Charges paid at or after `paidSince`, by `(paid_at, id)`: `IDX_billing_charges_paid_recent`. */
  listRecentlyPaidForJob(
    paidSince: Date,
    limit: number,
    after?: PaidChargeRef,
  ): Promise<PaidChargeRef[]>;

  /** Locally cancelled charges whose provider cancel is still to do, by `(due_date, id)`: `IDX_billing_charges_cancel_pending`. */
  listProviderCancelPendingForJob(limit: number, after?: DueChargeRef): Promise<DueChargeRef[]>;

  /**
   * TD64: cancelled charges whose provider creation was in flight when they were cancelled and never
   * completed (`CANCELED`, creation still `PENDING`, no provider id) and whose last attempt is older
   * than `attemptedBefore`: the provider may hold an invoice nothing knows about. Ordered by
   * `(provider_creation_last_attempt_at, id)`, at most `limit`, after the `after` row:
   * `IDX_billing_charges_ambiguous_creation`. A charge the resolver cannot settle yet stays
   * selected, so the caller pages on from the last row.
   */
  listAmbiguousCreationForJob(
    attemptedBefore: Date,
    limit: number,
    after?: AmbiguousCreationRef,
  ): Promise<AmbiguousCreationRef[]>;
}

/** One charge as the operator's list shows it: facts only, no payment link or provider data. */
export interface OperatorChargeFact {
  id: string;
  kind: ChargeKind;
  status: ChargeStatus;
  amountMinor: number;
  currency: string;
  /** `YYYY-MM-DD`, in the subscription's own zone. */
  dueDate: string;
}

/** A tenant's charge facts for the operator list (UC-111). */
export interface OperatorChargeSummary {
  tenantId: string;
  /** The latest non-`CANCELED` charge by due date, or `null`. */
  lastCharge: OperatorChargeFact | null;
  /** The oldest `OVERDUE` charge's due date (`YYYY-MM-DD`), or `null` when none is overdue. */
  oldestOverdueDueDate: string | null;
  /** The open `RECOVERY` charge, or `null`. */
  openRecovery: OperatorChargeFact | null;
  /** True when any of the tenant's charges still has `provider_cancel_pending` (a cancel the provider has not confirmed, M27-S11). */
  providerCancellationPending: boolean;
}

/** A job selects ids and reads each charge through its own tenant-scoped, locked path. */
export interface ChargeRef {
  tenantId: string;
  id: string;
}

/** A charge with its place in a `(due_date, id)` selection order. */
export interface DueChargeRef extends ChargeRef {
  /** `YYYY-MM-DD`. */
  dueDate: string;
}

/** A charge the overdue rule may be due on, with its place in the selection order. */
export type OverdueChargeRef = DueChargeRef;

/** A charge with its place in the `(paid_at, id)` order of the recently-paid selection. */
export interface PaidChargeRef extends ChargeRef {
  paidAt: Date;
}

/** An open `RECOVERY` charge with the subscription that keys its selection order. */
export interface RecoveryChargeRef extends ChargeRef {
  subscriptionId: string;
}

/** A cancelled charge whose provider creation may have reached the provider, with its place in the resolver's order. */
export interface AmbiguousCreationRef extends ChargeRef {
  lastAttemptAt: Date;
}

/** A charge the creation retry may attempt, with its place in the retry order. */
export interface PendingCreationRef extends ChargeRef {
  /** `null` for a charge never attempted: those sort first. */
  lastAttemptAt: Date | null;
}
