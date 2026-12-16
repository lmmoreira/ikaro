/**
 * Starting values of the tenant-purge participant kit (M27-S04). The plan leaves them to be tuned
 * against the largest staging tenant (plan/M27-TENANT-PURGE.md, Known open items; tuned in S06), so
 * they are code constants in one place and no participant carries an env var of its own.
 */

/** Rows one `deleteBatch(limit)` call may delete. */
export const PURGE_BATCH_SIZE = 500;

/** `deleteBatch` calls per table before the eraser fails loudly (500 x 2000 = 1M rows). */
export const PURGE_MAX_PASSES = 2000;

/** How long one delivery may work before it checkpoints and enqueues a continuation. Below the 60 s push deadline. */
export const PURGE_TIME_BUDGET_MS = 40_000;

/** How long a claim stays live: the budget plus the push deadline and slack, so a slow holder keeps its lease. */
export const PURGE_LEASE_TTL_MS = 120_000;

/** The backstop wake-up written with a continuation, in case the continuation envelope is never delivered. */
export const PURGE_CONTINUATION_RESUME_DELAY_MS = 60_000;

/** The size caps the `shared.tenant_purge_work` CHECK constraints enforce (migration `1748500000054`). */
export const PURGE_CHECKPOINT_MAX_BYTES = 8192;
export const PURGE_UNKNOWN_OUTCOMES_MAX_BYTES = 8192;
export const PURGE_RESULT_MAX_BYTES = 16_384;
