// Billing constants defined once (docs/DOMAIN_MODEL.md § Context 7: Billing Context, "Constants").
// Every later Billing constant joins this file, added by the first story that needs it (M26-D5);
// `TRIAL_DAYS` and `PROVISIONING_GRACE_MINUTES` stay where M25 put them.

/** A recovery charge is due this many days after issue (a charge due today would be OVERDUE on the next sweep). */
export const RECOVERY_CHARGE_DUE_DAYS = 7;

/** A creation claim is held this long before another creator may take the charge over. */
export const PROVIDER_CREATION_LEASE_MINUTES = 10;

/** A `PERIOD` charge is issued once its due date is this many days away (UC-113; 30 for annual, slice H). */
export const CHARGE_ISSUE_LEAD_DAYS = 10;

/** A trial whose plan is still unconfirmed is invoiced from the default selection this many days before it ends (UC-113 A10). */
export const PLAN_CONFIRM_FALLBACK_DAYS = 3;

/**
 * UC-112: an increase in a list price takes effect no sooner than this many days after the operator
 * announces it (the Terms' promise). The notice the operator route enforces is this plus
 * `CHARGE_ISSUE_LEAD_DAYS`, because an invoice is issued that many days before its period starts and
 * the new amount reaches the first invoice whose period starts on the effective date.
 */
export const PRICE_CHANGE_MIN_NOTICE_DAYS = 30;

/** How many rows one page of a Billing job's selection returns; a run pages on until the selection is exhausted. */
export const BILLING_JOB_PAGE_SIZE = 500;

/** UC-115 rule 2: an unpaid trial is suspended this many hours after it ends, so a payment still settling is not judged early. */
export const PAYMENT_SETTLEMENT_MARGIN_HOURS = 24;

/**
 * UC-115 rule 2: the margin when the manager already returned from the payment page while the first
 * charge is still open (the signature of a boleto that has not compensated), in business days:
 * Monday to Friday of the tenant-local calendar, with no holiday calendar (a known limitation).
 */
export const PAYMENT_PENDING_MARGIN_BUSINESS_DAYS = 3;

/** UC-116: the UTC hour from which the daily full reconcile pass runs (the hourly job runs it once it is due). */
export const FULL_RECONCILE_HOUR_UTC = 4;

/** UC-116: a full reconcile pass is due again once the last complete one is older than this many hours. */
export const FULL_RECONCILE_INTERVAL_HOURS = 24;

/** UC-116: the at-risk scope covers trials ending within this many days. */
export const RECONCILE_AT_RISK_TRIAL_DAYS = 14;

/** UC-116: the full pass re-reads charges paid within this many days (a card `RECEIVED` lands about 32 days after `CONFIRMED`). */
export const RECONCILE_PAID_WINDOW_DAYS = 35;

/**
 * UC-116: the most charges one reconcile run reads at the provider: a ceiling on the count, with
 * `RECONCILE_RUN_BUDGET_MS` as the bound on the time. A run that reaches it is truncated and
 * advances nothing.
 */
export const RECONCILE_RUN_LIMIT = 1500;

/**
 * UC-116: how long a reconcile run keeps starting provider reads. The push subscription's ack
 * deadline is 60 s, so a run must end well inside it whatever the provider's latency: once this
 * much time has passed no further charge is read, the run is truncated and advances nothing (the
 * reads already in flight finish, which leaves the rest of the 60 s for them).
 */
export const RECONCILE_RUN_BUDGET_MS = 40_000;

/** UC-116: provider reads in flight at once (the provider allows 50 concurrent GETs). */
export const RECONCILE_CONCURRENCY = 10;

/** UC-140: a `RESERVED` signup registration older than this is an orphan (a failed signup step) and is released. */
export const STALE_SIGNUP_RESERVATION_HOURS = 1;

/** UC-140: the suspension freeze starts when no reconcile pass has succeeded for this many hours. */
export const SUSPENSION_FREEZE_RECONCILE_STALE_HOURS = 24;

/** UC-140: the freeze also starts after this many consecutive failed provider health reads. */
export const SUSPENSION_FREEZE_FAILED_HEALTH_READS = 2;

/**
 * UC-140: how long one self-heal run keeps paging tenants for a missing subscription, inside the
 * push subscription's 60 s ack deadline. A healthy tenant stays in the listing (it is old and has
 * its subscription), so every run walks the keyset from the oldest tenant to the end. A page is two
 * indexed reads, so the budget is reached only at hundreds of thousands of tenants; past it the run
 * logs `truncated` and the newest tenants are not reached (no cursor is kept between runs).
 */
export const SELF_HEAL_REPAIR_BUDGET_MS = 40_000;

/** UC-114: a webhook inbox row (`billing.provider_events`) is kept this many days, then purged. */
export const PROVIDER_EVENT_RETENTION_DAYS = 30;

/** UC-114: rows one purge batch deletes. */
export const PROVIDER_EVENTS_PURGE_BATCH_SIZE = 1000;

/** UC-114: batches one purge run may delete (20,000 rows); the next daily run continues. */
export const PROVIDER_EVENTS_PURGE_MAX_BATCHES = 20;

/**
 * UC-127, UC-128: the countries a visitor may sign up from (BR only until M28 opens the US). One
 * explicit constant, not a price-list check: the US seed rows exist in every environment, so the
 * absence of prices cannot keep US signup closed. The public price list is its only reader until
 * the signup use case (M26-S24) cites it too; M28 extends it.
 */
export const SIGNUP_SUPPORTED_COUNTRIES: readonly string[] = ['BR'];

/**
 * TD64: a charge cancelled while its provider creation call was in flight, whose creation answer was
 * never stored, is "not found at the provider" only once its last attempt is older than the lease
 * plus this many minutes (the provider's list may lag a write we cannot see the answer to).
 */
export const AMBIGUOUS_CREATION_GRACE_MINUTES = 5;

/**
 * TD64: a replacement charge waits for such an ambiguous creation to be resolved, but never longer
 * than this many hours after the attempt: past it the replacement proceeds and the resolver logs
 * `billing_ambiguous_creation_unresolved` at `error` for an operator.
 */
export const AMBIGUOUS_CREATION_WAIT_CAP_HOURS = 24;

/** TD64: how long the self-heal step keeps starting provider lookups (a run must end inside the 60 s ack deadline). */
export const AMBIGUOUS_CREATION_RUN_BUDGET_MS = 15_000;

/**
 * A tenant must have been `SUSPENDED` this long before a purge is requested (UC-132, UC-147): every write, signed
 * upload and copy that began before the suspension has finished, so no write fence is needed
 * (plan/M27-TENANT-PURGE.md § Re-plan 2026-12-15). A code constant, not a tenant setting.
 */
export const PURGE_MIN_SUSPENSION_HOURS = 24;

/**
 * The one purge warning (UC-132 step 1): the daily sweep marks and sends it this many days before the
 * clean-up deadline, and the purge waits this long after the mark. A code constant, not a tenant setting.
 */
export const PURGE_WARNING_DAYS = 7;

/**
 * The PROVIDER step of a tenant purge (M27-S11) retries its provider calls in complete passes over
 * the tenant's unresolved charges: at most this many, then the step completes with a warning (a
 * stuck provider never holds the erasure, decision 18). Code constants, not env vars (the purge kit
 * has none either, `shared/purge/tenant-purge-kit.constants.ts`).
 */
export const PURGE_PROVIDER_MAX_ATTEMPTS = 5;

/** The wait before pass n + 1 is this many ms times 2^(n - 1): 2, 4, 8 and 16 s. The longest is far below one delivery's 40 s budget. */
export const PURGE_PROVIDER_RETRY_DELAY_MS = 2_000;

/** Charges read per page of the unresolved set, ordered by id (the pass cursor is the last id attempted). */
export const PURGE_PROVIDER_PAGE_SIZE = 50;

/** Consecutive provider outages (`UNAVAILABLE`) that end a pass early: the provider is down, the rest would only time out. */
export const PURGE_PROVIDER_OUTAGE_STREAK = 3;

/** Charge ids listed in the warning's `chargeIds`; the total is exact and the rest come from the unresolved query. */
export const PURGE_PROVIDER_WARNING_ID_CAP = 100;

/** Unverified payments remembered in the checkpoint (and so listed in the warning); each also has its own log line. */
export const PURGE_PROVIDER_UNVERIFIED_ID_CAP = 50;
/**
 * Distinct unverified charges the checkpoint tracks, so the total is exact across passes and a
 * changing set. At 150 ids the checkpoint is about 6 KB of its 8 KB budget; a tenant has one charge
 * per period, so more is not a realistic case, and the warning then says the total is a lower bound.
 */
export const PURGE_PROVIDER_UNVERIFIED_TRACK_CAP = 150;

/**
 * A delivery starts another charge only with this much budget left: one charge can take up to three
 * sequential provider calls of 8 s (`ASAAS_REQUEST_TIMEOUT_MS`) and the push deadline is 60 s.
 */
export const PURGE_PROVIDER_CHARGE_RESERVE_MS = 20_000;
