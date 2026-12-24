import type { PurgeParticipant } from './purge-participants';
import type { PurgeReason } from './purge-reason';

/** Rows deleted per table: non-negative integers only, never personal data. */
export type TenantPurgeCounts = Record<string, number>;

/** A participant-defined, free-form plain object (PROVIDER: `{ warning, chargeIds }`); never personal data. */
export type TenantPurgeMetadata = Record<string, unknown>;

export interface TenantPurgeWorkKey {
  tenantId: string;
  jobId: string;
  participant: PurgeParticipant;
}

/** The verified outcome of a participant: what a completed replay re-emits, with a new event ID. */
export interface TenantPurgeWorkResult {
  counts: TenantPurgeCounts;
  metadata: TenantPurgeMetadata | null;
}

/**
 * One row of `shared.tenant_purge_work` (docs/DATABASE_SCHEMA.md § `shared.tenant_purge_work`). A
 * claim alone has no completion meaning: only `result` and `completedAt`, set together, do.
 */
export interface TenantPurgeWorkRecord extends TenantPurgeWorkKey {
  /** Confirmed deletions per table. */
  counts: TenantPurgeCounts;
  /** Operations whose result is not known, never counted as confirmed; finalize is refused while non-empty. */
  unknownOutcomes: Record<string, unknown>;
  /** A bounded cursor or opaque ids; cleared on finalization. */
  checkpoint: Record<string, unknown>;
  leaseGeneration: number;
  leaseExpiresAt: Date | null;
  result: TenantPurgeWorkResult | null;
  completedAt: Date | null;
}

/** Which phase event the participant answers, so a continuation can republish it. */
export type TenantPurgeWorkPhase = { kind: 'REQUESTED'; reason: PurgeReason } | { kind: 'ROOT' };

export type TenantPurgeDispatchRefusal = 'JOB_NOT_FOUND' | 'JOB_NOT_ACTIVE' | 'PHASE_NOT_REACHED';

export type TenantPurgeDispatchDecision =
  { admitted: true } | { admitted: false; reason: TenantPurgeDispatchRefusal };

export interface TenantPurgeDispatchRequest extends TenantPurgeWorkKey {
  /** Present for tracing only; the decision never depends on it. */
  correlationId?: string;
}

/**
 * Why a participant's work can never succeed as it stands (M27-S15): a short code, never exception
 * text. `INVARIANT` is a kit shape error (a value the work table refuses, a bad batch result).
 */
export const PURGE_FAILURE_CODES = [
  'DATA_ERROR',
  'FK_VIOLATION',
  'CHECK_VIOLATION',
  'UNIQUE_VIOLATION',
  'NOT_NULL_VIOLATION',
  'SCHEMA_ERROR',
  'INVARIANT',
] as const;
export type PurgeFailureCode = (typeof PURGE_FAILURE_CODES)[number];

/** What the participant's work callback returns once every postcondition is verified. */
export interface TenantPurgeWorkFinal {
  /** Merged into the completion event; PLATFORM-free, PII-free, plain JSON. */
  metadata?: TenantPurgeMetadata;
}

/** What one delivery ended as. Anything but `FAILED` is acknowledged by the handler. */
export type ExecuteTenantPurgeWorkResult =
  | { status: 'COMPLETED' }
  | { status: 'REPLAYED' }
  | { status: 'CONTINUED' }
  | { status: 'BUSY' }
  | { status: 'LEASE_LOST' }
  | { status: 'REFUSED'; reason: TenantPurgeDispatchRefusal };

/** The handle a participant's work callback gets: every durable step goes through it. */
export interface TenantPurgeWorkSession {
  /** The checkpoint as last committed. */
  readonly checkpoint: Readonly<Record<string, unknown>>;
  /** Confirmed deletions committed so far, per table. */
  readonly counts: Readonly<TenantPurgeCounts>;
  /** Milliseconds left of this delivery's time budget. */
  remainingMs(): number;
  /** Throws the internal budget signal when no time is left; call it between external calls. */
  ensureTimeLeft(): void;
  /**
   * Deletes `table`'s rows in bounded batches until a batch returns 0. Each batch is one
   * transaction opened by the kit; `deleteBatch` joins it and must not open its own.
   */
  eraseTable(
    table: string,
    deleteBatch: (limit: number) => Promise<number>,
    /** Computed inside the batch's transaction: the cursor commits or rolls back with the rows it covers. */
    nextCheckpoint?: (deleted: number) => Record<string, unknown>,
  ): Promise<number>;
  /**
   * Ends this delivery now: the kit stores `checkpoint` and enqueues the continuation in one
   * transaction, and the work stays incomplete. Never returns.
   */
  continueWith(checkpoint: Record<string, unknown>): never;
  saveCheckpoint(checkpoint: Record<string, unknown>): Promise<void>;
  recordUnknownOutcome(key: string, detail: Record<string, unknown>): Promise<void>;
  /** The unknown outcomes as last committed; a redelivery reads them to resolve what a crash left. */
  readonly unknownOutcomes: Readonly<Record<string, unknown>>;
  /**
   * Marks a recorded outcome as resolved into the final `metadata`. The row keeps it until
   * finalize clears it in the same transaction that stores the metadata, so a crash in between
   * leaves it recorded for the redelivery instead of losing the warning.
   */
  resolveUnknownOutcome(key: string): void;
  /**
   * Assigns the **absolute** count of `key` in the work row (one short transaction, like every
   * durable step). For a participant that deletes nothing and derives its numbers from durable
   * facts at the end (PROVIDER): assigning, never adding, so a replay or a crash before finalize
   * cannot double a count. Throws for a negative or non-integer value.
   */
  setCount(key: string, value: number): Promise<void>;
  /** Extends the lease during a long external call. */
  renewLease(): Promise<void>;
}

export interface ExecuteTenantPurgeWorkInput {
  tenantId: string;
  jobId: string;
  participant: PurgeParticipant;
  correlationId: string;
  phase: TenantPurgeWorkPhase;
  /** Runs the participant's erasure; returns once every postcondition is verified. */
  work: (session: TenantPurgeWorkSession) => Promise<TenantPurgeWorkFinal | void>;
}

export interface PublishTenantPurgeCompletionInput {
  tenantId: string;
  correlationId: string;
  jobId: string;
  participant: PurgeParticipant;
  completedAt: Date;
  counts: TenantPurgeCounts;
  metadata?: TenantPurgeMetadata | null;
}
