import type { FeatureKey } from '@ikaro/validation';
import type {
  Subscription,
  SubscriptionStatus,
  SuspensionReason,
} from '../../domain/subscription.aggregate';

export const SUBSCRIPTION_REPOSITORY = Symbol('ISubscriptionRepository');

/** One row of the operator's investigation list: subscription-derived facts only (M25-S15b). */
export interface OperatorSubscriptionSummary {
  tenantId: string;
  /** The subscription's IANA zone: the overdue age counts local days in it (M26-S14). */
  timezone: string;
  status: SubscriptionStatus;
  suspensionReason: SuspensionReason | null;
  exempt: boolean;
  trialEndsAt: Date | null;
  graceUntil: Date | null;
  pastDueSince: Date | null;
  suspendedAt: Date | null;
  hasEverPaid: boolean;
  /** `purge_requested_at`: set for good by the first purge request (M27); the delete's `canDelete` reads it. */
  purgeRequestedAt: Date | null;
}

/** A subscription the issue job may be due to invoice, and its place in the selection order. */
export interface DueIssueRef {
  tenantId: string;
  /** `YYYY-MM-DD`. */
  nextDueDate: string;
}

/**
 * A subscription one of the status sweep's rules may be due on, and its place in that rule's
 * selection order: the instant the rule's index is keyed by (`trial_ends_at`, `past_due_since` or
 * `cancel_at`), then the tenant id.
 */
export interface SweepDueRef {
  tenantId: string;
  dueAt: Date;
}

/** A price the list holds: the feature and its tier. */
export interface PriceKey {
  featureKey: string;
  tier: string;
}

/** One page of the subscriptions an operator price change reaches (UC-112), keyset by tenant id. */
export interface ListAffectedByPriceChangeQuery {
  countryCode: string;
  /** The changed prices: a subscription is affected when it has an open-ended item for one of them. */
  keys: readonly PriceKey[];
  afterTenantId?: string;
  limit: number;
}

export interface ListOperatorSubscriptionsQuery {
  status?: SubscriptionStatus;
  /** Narrows the page to one tenant's subscription (`UNIQUE (tenant_id)`). */
  tenantId?: string;
  /**
   * Leaves out a tenant whose newest purge job is `COMPLETED`, before the page and the total are
   * cut (the owner's ordinary list, M27-S18). Off by default: the key-guarded internal list and an
   * exact `tenantId` lookup still see it.
   */
  excludeCompletedPurge?: boolean;
  limit: number;
  offset: number;
}

/** One subscription per tenant (`UNIQUE(tenant_id)`): the tenant id is its natural key. */
export interface ISubscriptionRepository {
  findByTenantId(tenantId: string): Promise<Subscription | null>;

  /**
   * The committed row, with no lock and never from the cache: the re-check of a job that must see
   * a change another instance just made (the reminders' exempt check, UC-139) but does not write
   * the subscription, so it takes no row lock. `findByTenantId` may serve a cached copy up to its
   * TTL, and the cache has no cross-instance invalidation.
   */
  findFreshByTenantId(tenantId: string): Promise<Subscription | null>;

  /**
   * Lock B-R1 (docs/LOCK_CATALOG.md): takes `FOR UPDATE` on the subscription row, then loads its
   * items in the same transaction — safe because every writer takes the row lock first, so the
   * items cannot change underneath. Must run inside an active `ITransactionManager.run()`; throws
   * outside one. Every use case that changes a subscription's status or period takes it first.
   */
  findByTenantIdForUpdate(tenantId: string): Promise<Subscription | null>;

  /**
   * Inserts a new subscription or updates a loaded one under its optimistic `version`
   * (`SubscriptionConcurrentModificationError` when the row moved). Writes the item rows only when
   * `subscription.itemsDirty`. A second subscription for a tenant is `SubscriptionAlreadyExistsError`.
   */
  save(subscription: Subscription): Promise<void>;

  /**
   * Cross-tenant system read (UC-120 A4): ids of `SUSPENDED` subscriptions, oldest suspension
   * first. Served by the standalone partial index `IDX_billing_subscriptions_suspended_at`.
   * Ids only, never another tenant's state.
   */
  listSuspendedTenantIds(): Promise<string[]>;

  /**
   * Cross-tenant system read (M27-S21): ids of subscriptions with `purge_requested_at` set, any
   * status, oldest request first. Served by the partial index
   * `IDX_billing_subscriptions_purge_requested_at`. Ids only.
   */
  listPurgingTenantIds(): Promise<string[]>;

  /**
   * Cross-tenant system read (UC-120 A4): ids of operational tenants that are not on a trial (a
   * trial grants every feature) and have no item for `featureKey` active at `now`. Ids only.
   */
  findTenantIdsNotEntitledTo(featureKey: FeatureKey, now: Date): Promise<string[]>;

  /**
   * Cross-tenant job selector (UC-113, M26-S05): one page of the `TRIALING` / `ACTIVE`, non-exempt
   * subscriptions whose `next_due_date` is on or before `dueOnOrBefore` (a `YYYY-MM-DD` the caller
   * widened by one day of slack, because the date is in each subscription's own zone), ordered by
   * `(next_due_date, tenant_id)`, at most `limit`, starting after the `after` row. A subscription
   * the job skips (held identity, missing price) stays due, so the caller pages
   * on from the last row it was given instead of asking for the head again, or it would never get
   * past the skipped ones. Ids and dates only: the job re-reads each one under B-R1 and re-checks
   * the date in the subscription's zone. Served by the standalone partial index
   * `IDX_billing_subscriptions_issuing`; the predicate must repeat the index's literally.
   */
  findDueForIssueForJob(
    dueOnOrBefore: string,
    limit: number,
    after?: DueIssueRef,
  ): Promise<DueIssueRef[]>;

  /**
   * Cross-tenant job selector (UC-115 rules 2 and 5, M26-S06): one page of the `TRIALING`,
   * non-exempt subscriptions whose `trial_ends_at` is on or before `now`, ordered by
   * `(trial_ends_at, tenant_id)`, at most `limit`, after the `after` row. A trial inside its
   * settlement margin or under a freeze stays selected, so the job pages on from the last row
   * instead of asking for the head again. Ids and instants only: the sweep re-reads each one under
   * B-R1. Served by the standalone partial index `IDX_billing_subscriptions_trial_ends_at`; the
   * `status = 'TRIALING'` predicate must repeat the index's literally.
   */
  findTrialEndedForJob(now: Date, limit: number, after?: SweepDueRef): Promise<SweepDueRef[]>;

  /**
   * Cross-tenant job selector (UC-139, M26-S09): one page of the `TRIALING`, non-exempt
   * subscriptions whose `trial_ends_at` lies in `[from, to]`, ordered by `(trial_ends_at,
   * tenant_id)`, at most `limit`, after the `after` row: the trials a dunning reminder can still be
   * due for. The window is wider than the reminder offsets by a day, so the job re-checks each
   * subscription's own local date; a trial it skips stays selected, so it pages on from the last
   * row. Ids and instants only. Served by `IDX_billing_subscriptions_trial_ends_at`; the
   * `status = 'TRIALING'` predicate repeats the index's literally.
   */
  findTrialEndingForJob(
    from: Date,
    to: Date,
    limit: number,
    after?: SweepDueRef,
  ): Promise<SweepDueRef[]>;

  /**
   * Cross-tenant job selector (UC-115 rule 3): one page of the non-exempt `PAST_DUE` subscriptions
   * whose grace has run out at `now` (`past_due_since` plus 14 days has passed and no later
   * operator `grace_until` is set), ordered by `(past_due_since, tenant_id)`, after the `after`
   * row. Served by `IDX_billing_subscriptions_status_past_due_since`.
   */
  findGraceExpiredForJob(now: Date, limit: number, after?: SweepDueRef): Promise<SweepDueRef[]>;

  /**
   * Cross-tenant job selector (UC-115 rule 4): one page of the non-exempt `TRIALING`, `ACTIVE` and
   * `PAST_DUE` subscriptions whose `cancel_at` is on or before `now`, ordered by
   * `(cancel_at, tenant_id)`, after the `after` row. A `SUSPENDED` subscription never matches (it
   * keeps its reason, and its `cancel_at` would otherwise stay selected for the whole clean-up
   * delay). Served by `IDX_billing_subscriptions_cancel_at`, the status as a residual filter.
   */
  findCancelDueForJob(now: Date, limit: number, after?: SweepDueRef): Promise<SweepDueRef[]>;

  /**
   * Cross-tenant job selector (UC-132, M27-S22): one page of the `SUSPENDED`, non-exempt
   * subscriptions with no purge requested that the daily clean-up may have something to do on: a
   * `SELF_DISCARD` one suspended for 24 hours, any other once `now` reaches its nominal clean-up
   * deadline minus seven days. Ordered by `(suspended_at, tenant_id)`, after the `after` row; a row
   * the sweep leaves (warned and waiting) stays selected. Served by
   * `IDX_billing_subscriptions_suspended_at`.
   */
  findPurgeCandidatesForJob(now: Date, limit: number, after?: SweepDueRef): Promise<SweepDueRef[]>;

  /**
   * Cross-tenant system read (UC-116): the distinct merchant profile keys subscriptions use, one
   * per provider account, in key order. Reconcile reads each account's health through it. Keys
   * only, never a tenant's state.
   */
  listMerchantProfileKeys(): Promise<string[]>;

  /**
   * The ids, among `tenantIds`, that already have a subscription row (UC-140): the self-heal job
   * diffs a page of tenants Platform listed against this, so no query joins across contexts. Reads
   * the `UNIQUE (tenant_id)` index; an empty input answers empty without a query.
   */
  findExistingTenantIds(tenantIds: readonly string[]): Promise<string[]>;

  /**
   * Cross-tenant operator read (UC-111): one page of subscription summaries, newest-created first
   * (id as tiebreak), optionally narrowed to one status, with the unpaged total. It reads the
   * subscription row only (no items, no other context's data) and serves a manual lookup over one
   * row per tenant, so it needs no index of its own.
   */
  listSummaries(
    query: ListOperatorSubscriptionsQuery,
  ): Promise<{ items: OperatorSubscriptionSummary[]; total: number }>;

  /**
   * Cross-tenant operator read (UC-112): a page, as aggregates, of the non-exempt `TRIALING` /
   * `ACTIVE` / `PAST_DUE` subscriptions of one country that hold an open-ended item for one of the
   * changed prices, ordered by tenant id after `afterTenantId`. Joins the caller's transaction.
   */
  listAffectedByPriceChange(query: ListAffectedByPriceChangeQuery): Promise<Subscription[]>;

  /**
   * Cross-tenant operator read (UC-112): the distinct prices a non-exempt subscription of the
   * country still holds as an open-ended item, whatever its status. Decides whether a hidden price
   * still belongs in a percentage run.
   */
  listUsedPriceKeys(countryCode: string): Promise<PriceKey[]>;
}
