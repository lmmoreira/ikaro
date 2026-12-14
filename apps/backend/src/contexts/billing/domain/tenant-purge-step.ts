import { isPurgeParticipant } from '../../../shared/purge/purge-participants';
import { PurgeJobInvariantError } from './errors/purge.errors';
import type { TenantPurgeStepProps } from './tenant-purge-job.types';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertCounts(counts: unknown): asserts counts is Record<string, number> {
  if (!isPlainObject(counts)) throw new PurgeJobInvariantError('counts must be a plain object');
  for (const [table, count] of Object.entries(counts)) {
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      throw new PurgeJobInvariantError(`count for "${table}" must be a non-negative integer`);
    }
  }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

/**
 * One participant's completion: written once per `(job, participant)` and never changed. `counts`
 * and `metadata` stay separate here; the mapper stores them under their own keys of the one JSONB
 * column.
 */
export class TenantPurgeStep {
  readonly participant: TenantPurgeStepProps['participant'];
  private readonly recordedAt: Date;
  readonly counts: TenantPurgeStepProps['counts'];
  readonly metadata: TenantPurgeStepProps['metadata'];

  private constructor(props: TenantPurgeStepProps) {
    this.participant = props.participant;
    // Own the values, nested ones included: a caller that keeps its input (a `chargeIds` array)
    // cannot change what is persisted afterwards, and a reader of the step cannot either.
    this.recordedAt = new Date(props.completedAt);
    this.counts = deepFreeze(structuredClone(props.counts));
    this.metadata = props.metadata ? deepFreeze(structuredClone(props.metadata)) : null;
  }

  /** A copy: the stored instant cannot be changed through the returned `Date`. */
  get completedAt(): Date {
    return new Date(this.recordedAt);
  }

  /** Builds a step from a participant's result; throws `PurgeJobInvariantError` for a value no participant may send. */
  static record(input: {
    participant: unknown;
    completedAt: Date;
    counts: unknown;
    metadata?: unknown;
  }): TenantPurgeStep {
    if (!isPurgeParticipant(input.participant)) {
      throw new PurgeJobInvariantError(`unknown purge participant "${String(input.participant)}"`);
    }
    assertCounts(input.counts);
    if (input.metadata != null && !isPlainObject(input.metadata)) {
      throw new PurgeJobInvariantError('metadata must be a plain object');
    }
    return new TenantPurgeStep({
      participant: input.participant,
      completedAt: input.completedAt,
      counts: input.counts,
      metadata: input.metadata ?? null,
    });
  }

  /** Rebuilds a persisted step; the values were validated when it was recorded. */
  static reconstitute(props: TenantPurgeStepProps): TenantPurgeStep {
    return new TenantPurgeStep(props);
  }
}
