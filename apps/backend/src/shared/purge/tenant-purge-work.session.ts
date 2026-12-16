import type { IClock } from '../ports/clock.port';
import type { ITenantPurgeWorkRepository } from '../ports/tenant-purge-work-repository.port';
import type { ITransactionManager } from '../ports/transaction-manager.port';
import type { BatchEraser } from './batch-eraser';
import {
  PURGE_CHECKPOINT_MAX_BYTES,
  PURGE_LEASE_TTL_MS,
  PURGE_UNKNOWN_OUTCOMES_MAX_BYTES,
} from './tenant-purge-kit.constants';
import {
  TenantPurgeInvalidBatchResultError,
  TenantPurgeInvalidWorkValueError,
  TenantPurgeLeaseLostError,
  TenantPurgeTimeBudgetExhaustedError,
} from './tenant-purge-work.errors';
import type {
  TenantPurgeCounts,
  TenantPurgeWorkKey,
  TenantPurgeWorkRecord,
  TenantPurgeWorkSession,
} from './tenant-purge-work.types';
import { addCounts, toBoundedStored } from './tenant-purge-work.values';

export interface TenantPurgeSessionDeps {
  txManager: ITransactionManager;
  repo: ITenantPurgeWorkRepository;
  clock: IClock;
  eraser: BatchEraser;
}

/**
 * What a participant's work callback talks to. Every durable step is one short transaction that
 * locks the work row (`P-K1`), proves this holder still owns the lease generation, applies the
 * change and renews the lease. The participant's own `deleteBatch` joins that transaction, so a
 * batch and its progress commit or roll back together.
 */
export class TenantPurgeWorkSessionImpl implements TenantPurgeWorkSession {
  private record: TenantPurgeWorkRecord;
  private readonly resolved = new Set<string>();

  constructor(
    private readonly deps: TenantPurgeSessionDeps,
    private readonly key: TenantPurgeWorkKey,
    claimed: TenantPurgeWorkRecord,
    private readonly deadline: Date,
  ) {
    this.record = claimed;
  }

  get checkpoint(): Readonly<Record<string, unknown>> {
    return this.record.checkpoint;
  }

  get unknownOutcomes(): Readonly<Record<string, unknown>> {
    return this.record.unknownOutcomes;
  }

  /** The recorded outcomes this delivery resolved; finalize clears exactly these. */
  get resolvedOutcomes(): readonly string[] {
    return [...this.resolved];
  }

  get counts(): Readonly<TenantPurgeCounts> {
    return this.record.counts;
  }

  remainingMs(): number {
    return Math.max(0, this.deadline.getTime() - this.deps.clock.now().getTime());
  }

  ensureTimeLeft(): void {
    if (this.remainingMs() <= 0) throw new TenantPurgeTimeBudgetExhaustedError();
  }

  eraseTable(
    table: string,
    deleteBatch: (limit: number) => Promise<number>,
    nextCheckpoint?: (deleted: number) => Record<string, unknown>,
  ): Promise<number> {
    return this.deps.eraser.eraseInBatches((limit) =>
      this.runBatch(table, deleteBatch, limit, nextCheckpoint),
    );
  }

  continueWith(checkpoint: Record<string, unknown>): never {
    throw new TenantPurgeTimeBudgetExhaustedError(
      toBoundedStored('checkpoint', checkpoint, PURGE_CHECKPOINT_MAX_BYTES),
    );
  }

  async saveCheckpoint(checkpoint: Record<string, unknown>): Promise<void> {
    const stored = toBoundedStored('checkpoint', checkpoint, PURGE_CHECKPOINT_MAX_BYTES);
    await this.mutate((row) => {
      row.checkpoint = stored;
    });
  }

  async recordUnknownOutcome(key: string, detail: Record<string, unknown>): Promise<void> {
    const storedDetail = toBoundedStored(
      'unknownOutcome',
      detail,
      PURGE_UNKNOWN_OUTCOMES_MAX_BYTES,
    );
    await this.mutate((row) => {
      row.unknownOutcomes = toBoundedStored(
        'unknownOutcomes',
        { ...row.unknownOutcomes, [key]: storedDetail },
        PURGE_UNKNOWN_OUTCOMES_MAX_BYTES,
      );
    });
  }

  resolveUnknownOutcome(key: string): void {
    if (!(key in this.record.unknownOutcomes)) {
      throw new TenantPurgeInvalidWorkValueError(`No unknown outcome recorded for ${key}`);
    }
    this.resolved.add(key);
  }

  async recordConfirmed(table: string, deleted: number): Promise<void> {
    if (!Number.isInteger(deleted) || deleted < 0) {
      throw new TenantPurgeInvalidBatchResultError(deleted);
    }
    await this.mutate((row) => {
      row.counts = addCounts(row.counts, table, deleted);
    });
  }

  async renewLease(): Promise<void> {
    await this.mutate(() => undefined);
  }

  private async runBatch(
    table: string,
    deleteBatch: (limit: number) => Promise<number>,
    limit: number,
    nextCheckpoint?: (deleted: number) => Record<string, unknown>,
  ): Promise<number> {
    this.ensureTimeLeft();
    return this.mutate(async (row) => {
      const deleted = await deleteBatch(limit);
      if (!Number.isInteger(deleted) || deleted < 0) {
        throw new TenantPurgeInvalidBatchResultError(deleted);
      }
      row.counts = addCounts(row.counts, table, deleted);
      if (nextCheckpoint) {
        row.checkpoint = toBoundedStored(
          'checkpoint',
          nextCheckpoint(deleted),
          PURGE_CHECKPOINT_MAX_BYTES,
        );
      }
      return deleted;
    });
  }

  private async mutate<T>(change: (row: TenantPurgeWorkRecord) => Promise<T> | T): Promise<T> {
    const { result, row } = await this.deps.txManager.run(async () => {
      const locked = await this.deps.repo.findForUpdate(this.key);
      if (locked?.completedAt !== null || locked.leaseGeneration !== this.record.leaseGeneration) {
        throw new TenantPurgeLeaseLostError();
      }
      const changed = await change(locked);
      const now = this.deps.clock.now();
      locked.leaseExpiresAt = new Date(now.getTime() + PURGE_LEASE_TTL_MS);
      locked.nextDueAt = locked.leaseExpiresAt;
      await this.deps.repo.save(locked, now);
      return { result: changed, row: locked };
    });
    this.record = row;
    return result;
  }
}
