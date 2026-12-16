import { Inject, Injectable } from '@nestjs/common';
import { AppLogger } from '../observability/app-logger';
import { CLOCK, type IClock } from '../ports/clock.port';
import {
  type ITenantPurgeDispatchValidator,
  TENANT_PURGE_DISPATCH_VALIDATOR,
} from '../ports/tenant-purge-dispatch-validator.port';
import {
  type ITenantPurgeWorkRepository,
  TENANT_PURGE_WORK_REPOSITORY,
} from '../ports/tenant-purge-work-repository.port';
import { ITransactionManager, TRANSACTION_MANAGER } from '../ports/transaction-manager.port';
import { BatchEraser } from './batch-eraser';
import { PURGE_TIME_BUDGET_MS } from './tenant-purge-kit.constants';
import {
  TenantPurgeLeaseLostError,
  TenantPurgeTimeBudgetExhaustedError,
} from './tenant-purge-work.errors';
import { TenantPurgeWorkSessionImpl } from './tenant-purge-work.session';
import { TenantPurgeWorkTransitions } from './tenant-purge-work.transitions';
import type {
  ExecuteTenantPurgeWorkInput,
  ExecuteTenantPurgeWorkResult,
  TenantPurgeWorkKey,
  TenantPurgeWorkRecord,
} from './tenant-purge-work.types';

/**
 * The one protocol every purge participant follows (M27-S04): admit through Billing, take a lease
 * on its durable work row, run the participant's erasure in committed batches, then finalize the
 * verified result and enqueue the completion in one transaction. A crash resumes at the last
 * committed batch; a duplicate delivery never starts a second lease or turns an unfinished claim
 * into success; at the time budget the work checkpoints, enqueues a continuation and stays
 * incomplete. A participant's use case calls `execute`; it never touches the work row itself.
 */
@Injectable()
export class TenantPurgeWorkService {
  private readonly logger = new AppLogger(TenantPurgeWorkService.name);

  constructor(
    @Inject(TENANT_PURGE_DISPATCH_VALIDATOR)
    private readonly validator: ITenantPurgeDispatchValidator,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(TENANT_PURGE_WORK_REPOSITORY) private readonly repo: ITenantPurgeWorkRepository,
    @Inject(CLOCK) private readonly clock: IClock,
    private readonly transitions: TenantPurgeWorkTransitions,
    private readonly eraser: BatchEraser,
  ) {}

  async execute(input: ExecuteTenantPurgeWorkInput): Promise<ExecuteTenantPurgeWorkResult> {
    const key = this.keyOf(input);
    const decision = await this.validator.validate({ ...key, correlationId: input.correlationId });
    if (!decision.admitted) {
      this.logger.warn('Tenant purge delivery refused at admission', {
        tenantId: input.tenantId,
        correlationId: input.correlationId,
        participant: input.participant,
        reason: decision.reason,
      });
      return { status: 'REFUSED', reason: decision.reason };
    }
    const claim = await this.transitions.claim(key, input.correlationId);
    if (claim.kind === 'BUSY') return { status: 'BUSY' };
    if (claim.kind === 'REPLAYED') return { status: 'REPLAYED' };
    return this.runClaimed(input, key, claim.record);
  }

  private async runClaimed(
    input: ExecuteTenantPurgeWorkInput,
    key: TenantPurgeWorkKey,
    claimed: TenantPurgeWorkRecord,
  ): Promise<ExecuteTenantPurgeWorkResult> {
    const deadline = new Date(this.clock.now().getTime() + PURGE_TIME_BUDGET_MS);
    const session = new TenantPurgeWorkSessionImpl(
      { txManager: this.txManager, repo: this.repo, clock: this.clock, eraser: this.eraser },
      key,
      claimed,
      deadline,
    );
    try {
      const final = await input.work(session);
      await this.transitions.finalize(key, claimed.leaseGeneration, input.correlationId, {
        metadata: final?.metadata,
        resolvedOutcomes: session.resolvedOutcomes,
      });
      return { status: 'COMPLETED' };
    } catch (error) {
      return this.settle(error, input, key, claimed.leaseGeneration);
    }
  }

  private async settle(
    error: unknown,
    input: ExecuteTenantPurgeWorkInput,
    key: TenantPurgeWorkKey,
    generation: number,
  ): Promise<ExecuteTenantPurgeWorkResult> {
    if (error instanceof TenantPurgeLeaseLostError) return { status: 'LEASE_LOST' };
    if (error instanceof TenantPurgeTimeBudgetExhaustedError) {
      try {
        await this.transitions.continueLater(
          key,
          generation,
          input.correlationId,
          input.phase,
          error.checkpoint,
        );
        return { status: 'CONTINUED' };
      } catch (continuationError) {
        if (continuationError instanceof TenantPurgeLeaseLostError) return { status: 'LEASE_LOST' };
        await this.releaseBestEffort(key, generation, input.correlationId);
        throw continuationError;
      }
    }
    await this.releaseBestEffort(key, generation, input.correlationId);
    throw error;
  }

  private async releaseBestEffort(
    key: TenantPurgeWorkKey,
    generation: number,
    correlationId: string,
  ): Promise<void> {
    try {
      await this.transitions.release(key, generation);
    } catch (releaseError) {
      this.logger.warn('Tenant purge lease could not be released after a failure', {
        tenantId: key.tenantId,
        correlationId,
        participant: key.participant,
        error: releaseError instanceof Error ? releaseError.message : String(releaseError),
      });
    }
  }

  private keyOf(input: ExecuteTenantPurgeWorkInput): TenantPurgeWorkKey {
    return { tenantId: input.tenantId, jobId: input.jobId, participant: input.participant };
  }
}
