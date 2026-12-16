import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type IClock } from '../ports/clock.port';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../ports/outbox-publisher.port';
import {
  type ITenantPurgeWorkRepository,
  TENANT_PURGE_WORK_REPOSITORY,
} from '../ports/tenant-purge-work-repository.port';
import { ITransactionManager, TRANSACTION_MANAGER } from '../ports/transaction-manager.port';
import { TenantPurgeRequested } from './events/tenant-purge-requested.event';
import { TenantPurgeRootRequested } from './events/tenant-purge-root-requested.event';
import { TenantPurgeCompletionPublisher } from './tenant-purge-completion.publisher';
import {
  PURGE_CONTINUATION_RESUME_DELAY_MS,
  PURGE_LEASE_TTL_MS,
  PURGE_RESULT_MAX_BYTES,
} from './tenant-purge-kit.constants';
import {
  TenantPurgeInvalidWorkValueError,
  TenantPurgeLeaseLostError,
  TenantPurgeUnresolvedOutcomesError,
} from './tenant-purge-work.errors';
import type {
  TenantPurgeWorkFinal,
  TenantPurgeWorkKey,
  TenantPurgeWorkPhase,
  TenantPurgeWorkRecord,
} from './tenant-purge-work.types';
import { toBoundedStored } from './tenant-purge-work.values';

export type ClaimOutcome =
  { kind: 'CLAIMED'; record: TenantPurgeWorkRecord } | { kind: 'BUSY' } | { kind: 'REPLAYED' };

/**
 * The four short transactions around a participant's work: claim, finalize, continue and release.
 * Each locks the work row (`P-K1`) and none holds a transaction over network I/O.
 */
@Injectable()
export class TenantPurgeWorkTransitions {
  constructor(
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(TENANT_PURGE_WORK_REPOSITORY) private readonly repo: ITenantPurgeWorkRepository,
    @Inject(CLOCK) private readonly clock: IClock,
    @Inject(OUTBOX_PUBLISHER) private readonly outbox: IOutboxPublisher,
    private readonly completion: TenantPurgeCompletionPublisher,
  ) {}

  /**
   * Creates the row if this is the first delivery, then takes the lease. A completed row replays
   * its stored result with a new event ID; a live lease is `BUSY` (the holder, or the progress
   * monitor through `next_due_at`, finishes the work).
   */
  claim(key: TenantPurgeWorkKey, correlationId: string): Promise<ClaimOutcome> {
    return this.txManager.run(async () => {
      const now = this.clock.now();
      await this.repo.createIfAbsent(key, now);
      const row = await this.repo.findForUpdate(key);
      if (!row) throw new TenantPurgeLeaseLostError();
      if (row.completedAt && row.result) {
        await this.publishCompletion(key, correlationId, row);
        return { kind: 'REPLAYED' } as const;
      }
      if (row.leaseExpiresAt && row.leaseExpiresAt.getTime() > now.getTime()) {
        return { kind: 'BUSY' } as const;
      }
      row.leaseGeneration += 1;
      row.leaseExpiresAt = new Date(now.getTime() + PURGE_LEASE_TTL_MS);
      row.nextDueAt = row.leaseExpiresAt;
      await this.repo.save(row, now);
      return { kind: 'CLAIMED', record: row } as const;
    });
  }

  /** Writes the verified result and enqueues the completion in one transaction. */
  finalize(
    key: TenantPurgeWorkKey,
    generation: number,
    correlationId: string,
    final: TenantPurgeWorkFinal & { readonly resolvedOutcomes: readonly string[] },
  ): Promise<void> {
    const metadata =
      final.metadata === undefined
        ? undefined
        : toBoundedStored('metadata', final.metadata, PURGE_RESULT_MAX_BYTES);
    return this.txManager.run(async () => {
      const row = await this.lockOwned(key, generation);
      const unresolved = Object.keys(row.unknownOutcomes).filter(
        (outcome) => !final.resolvedOutcomes.includes(outcome),
      );
      if (unresolved.length > 0) throw new TenantPurgeUnresolvedOutcomesError(unresolved);
      if (final.resolvedOutcomes.length > 0 && metadata === undefined) {
        throw new TenantPurgeInvalidWorkValueError(
          'Resolved unknown outcomes must be reported in the metadata',
        );
      }
      const now = this.clock.now();
      row.unknownOutcomes = {};
      row.result = toBoundedStored(
        'result',
        { counts: row.counts, metadata: metadata ?? null },
        PURGE_RESULT_MAX_BYTES,
      );
      row.completedAt = now;
      row.checkpoint = {};
      row.leaseExpiresAt = null;
      row.nextDueAt = null;
      await this.repo.save(row, now);
      await this.publishCompletion(key, correlationId, row);
    });
  }

  /** The time budget is spent: release the lease and republish the participant's own phase event. */
  continueLater(
    key: TenantPurgeWorkKey,
    generation: number,
    correlationId: string,
    phase: TenantPurgeWorkPhase,
    checkpoint?: Record<string, unknown>,
  ): Promise<void> {
    return this.txManager.run(async () => {
      const row = await this.lockOwned(key, generation);
      const now = this.clock.now();
      if (checkpoint) row.checkpoint = checkpoint;
      row.leaseExpiresAt = null;
      row.nextDueAt = new Date(now.getTime() + PURGE_CONTINUATION_RESUME_DELAY_MS);
      await this.repo.save(row, now);
      await this.outbox.publish(this.phaseEvent(key, correlationId, phase));
    });
  }

  /** After a failure: free the lease so the redelivery is not turned away as `BUSY`. */
  release(key: TenantPurgeWorkKey, generation: number): Promise<void> {
    return this.txManager.run(async () => {
      const row = await this.lockOwned(key, generation);
      const now = this.clock.now();
      row.leaseExpiresAt = null;
      row.nextDueAt = now;
      await this.repo.save(row, now);
    });
  }

  private async lockOwned(
    key: TenantPurgeWorkKey,
    generation: number,
  ): Promise<TenantPurgeWorkRecord> {
    const row = await this.repo.findForUpdate(key);
    if (row?.completedAt !== null || row.leaseGeneration !== generation) {
      throw new TenantPurgeLeaseLostError();
    }
    return row;
  }

  private publishCompletion(
    key: TenantPurgeWorkKey,
    correlationId: string,
    row: TenantPurgeWorkRecord,
  ): Promise<void> {
    return this.completion.publish({
      tenantId: key.tenantId,
      correlationId,
      jobId: key.jobId,
      participant: key.participant,
      completedAt: row.completedAt as Date,
      counts: row.result?.counts ?? row.counts,
      metadata: row.result?.metadata ?? null,
    });
  }

  private phaseEvent(
    key: TenantPurgeWorkKey,
    correlationId: string,
    phase: TenantPurgeWorkPhase,
  ): TenantPurgeRequested | TenantPurgeRootRequested {
    return phase.kind === 'ROOT'
      ? new TenantPurgeRootRequested(key.tenantId, correlationId, { purgeJobId: key.jobId })
      : new TenantPurgeRequested(key.tenantId, correlationId, {
          purgeJobId: key.jobId,
          reason: phase.reason,
        });
  }
}
