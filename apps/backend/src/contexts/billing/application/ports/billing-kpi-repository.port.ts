export const BILLING_KPI_REPOSITORY = Symbol('IBillingKpiRepository');

/** The two instants a reading is taken against: the trailing window and the "older than 24 h" cutoff. */
export interface BillingKpiWindow {
  /** The start of the trailing window (7 days before the reading). */
  readonly since: Date;
  /** An exception counts as open when it is older than this instant (24 h before the reading). */
  readonly staleBefore: Date;
}

/** What the daily KPI line needs from the database, platform-wide (no tenant: cross-tenant counts). */
export interface BillingKpiReading {
  /** Subscriptions `ACTIVE` or `PAST_DUE` and not exempt, now. */
  readonly activeSubscriptions: number;
  /**
   * Subscriptions `SUSPENDED` for `NON_PAYMENT` whose `suspended_at` is in the window and that are
   * still suspended now (a suspension followed by a reactivation is not counted).
   */
  readonly involuntarilySuspended: number;
  /** `provider_events` received in the window, and the p95 of their processing time in ms (null: none). */
  readonly webhookEvents: number;
  readonly webhookProcessingP95Ms: number | null;
  /** Open charges whose provider creation is still `PENDING` (a held recovery charge included), older than the cutoff. */
  readonly staleCreations: number;
  /** Charges flagged `provider_cancel_pending` since before the cutoff. */
  readonly staleProviderCancels: number;
}

/**
 * Read-only aggregate counts for the daily `billing_kpi_daily` line (M26-S36). Every count is a
 * cross-tenant platform number, so the adapter runs without a `tenant_id` predicate and each query
 * is served by a standalone index (`docs/DATABASE_SCHEMA.md` § Indexing Strategy).
 */
export interface IBillingKpiRepository {
  read(window: BillingKpiWindow): Promise<BillingKpiReading>;
}
