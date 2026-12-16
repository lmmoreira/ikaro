import type { PurgeParticipant } from './purge-participants';

/** `BatchEraser` made `maxPasses` calls and the last one still deleted rows. */
export class TenantPurgeEraserExhaustedError extends Error {
  constructor(readonly maxPasses: number) {
    super(`Batch eraser still deleting after ${maxPasses} passes`);
    this.name = 'TenantPurgeEraserExhaustedError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** A `deleteBatch` callback returned something that is not a non-negative integer. */
export class TenantPurgeInvalidBatchResultError extends Error {
  constructor(readonly value: unknown) {
    super('deleteBatch must return a non-negative integer row count');
    this.name = 'TenantPurgeInvalidBatchResultError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Another holder took the work over (a newer lease generation) or it already completed. */
export class TenantPurgeLeaseLostError extends Error {
  constructor() {
    super('Tenant purge work lease was lost to a newer holder');
    this.name = 'TenantPurgeLeaseLostError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** The delivery's time budget is spent: checkpoint, enqueue a continuation, stay incomplete. */
export class TenantPurgeTimeBudgetExhaustedError extends Error {
  /** A cursor to store in the same transaction that enqueues the continuation. */
  constructor(readonly checkpoint?: Record<string, unknown>) {
    super('Tenant purge delivery time budget exhausted');
    this.name = 'TenantPurgeTimeBudgetExhaustedError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** A participant tried to finalize with operations of unknown result still recorded. */
export class TenantPurgeUnresolvedOutcomesError extends Error {
  constructor(readonly keys: readonly string[]) {
    super(`Cannot finalize with ${keys.length} unresolved outcome(s)`);
    this.name = 'TenantPurgeUnresolvedOutcomesError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** A counts, metadata or checkpoint value breaks the shape or size the work table accepts. */
export class TenantPurgeInvalidWorkValueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantPurgeInvalidWorkValueError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** A participant's failure, prefixed `[PARTICIPANT]` (discovery decision 16); the cause is kept. */
export class TenantPurgeParticipantError extends Error {
  constructor(
    readonly participant: PurgeParticipant,
    cause: unknown,
  ) {
    super(`[${participant}] ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'TenantPurgeParticipantError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
