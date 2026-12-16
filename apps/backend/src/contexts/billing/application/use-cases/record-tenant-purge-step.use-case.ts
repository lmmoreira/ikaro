import { Inject, Injectable } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import {
  ITenantPurgeWorkRepository,
  TENANT_PURGE_WORK_REPOSITORY,
} from '../../../../shared/ports/tenant-purge-work-repository.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { TenantPurgeRootRequested } from '../../../../shared/purge/events/tenant-purge-root-requested.event';
import {
  isPurgeParticipant,
  type PurgeParticipant,
} from '../../../../shared/purge/purge-participants';
import type { PurgeReason } from '../../../../shared/purge/purge-reason';
import { PurgeJobInvariantError } from '../../domain/errors/purge.errors';
import type { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';
import {
  ITenantPurgeJobRepository,
  TENANT_PURGE_JOB_REPOSITORY,
} from '../ports/tenant-purge-job-repository.port';

export interface RecordTenantPurgeStepUseCaseInput {
  tenantId: string;
  jobId: string;
  participant: PurgeParticipant;
  /** The completion event's correlation id, carried onto `TenantPurgeRootRequested`. */
  correlationId: string;
}

export type RecordTenantPurgeStepIgnoreReason =
  'JOB_NOT_FOUND' | 'WORK_NOT_COMPLETED' | 'NOT_RECORDED';

export interface RecordTenantPurgeStepUseCaseResult {
  recorded: boolean;
  /** Why nothing was recorded: no job, no durable result, or the job's state refused the step. */
  ignoredReason?: RecordTenantPurgeStepIgnoreReason;
  rootRequested: boolean;
  completed: boolean;
}

interface Locked {
  result: RecordTenantPurgeStepUseCaseResult;
  completion: Completion | null;
}

interface Completion {
  jobId: string;
  reason: PurgeReason;
  counts: Record<string, Record<string, number>>;
}

/**
 * UC-132 steps 3 and 4: records one participant's completion under B-J1 and starts the next
 * phase. The step is built from the participant's **durable work result**
 * (`shared.tenant_purge_work`, written in the same transaction as the completion event), never
 * from the event's own payload, so the event only says "look at this participant". A missing job
 * or an unfinished work row is ignored (acknowledged, not recorded); a duplicate, a terminal job
 * and a premature root step are ignored by the aggregate. Only the transaction that records the
 * eighth non-root step enqueues `TenantPurgeRootRequested`, and the root's step completes the job
 * (the aggregate decides both, B-J1 serialises the callers). A retried transaction reloads the job
 * under the lock; it never reuses an instance from a failed attempt.
 *
 * `tenant_purge_completed` is logged once after the commit that completed the job. It is a
 * diagnostic: a crash between commit and log loses the line, never the job's state.
 */
@Injectable()
export class RecordTenantPurgeStepUseCase {
  private readonly logger = new AppLogger(RecordTenantPurgeStepUseCase.name);

  constructor(
    @Inject(TENANT_PURGE_JOB_REPOSITORY) private readonly jobs: ITenantPurgeJobRepository,
    @Inject(TENANT_PURGE_WORK_REPOSITORY) private readonly work: ITenantPurgeWorkRepository,
    @Inject(OUTBOX_PUBLISHER) private readonly outbox: IOutboxPublisher,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
  ) {}

  async execute(
    input: RecordTenantPurgeStepUseCaseInput,
  ): Promise<RecordTenantPurgeStepUseCaseResult> {
    // A malformed event is rethrown (nack) before any lookup, whatever the job or its work looks
    // like; only a valid participant with no finished work is acknowledged.
    if (!isPurgeParticipant(input.participant)) {
      throw new PurgeJobInvariantError(`unknown purge participant "${String(input.participant)}"`);
    }
    const { result, completion } = await this.txManager.run<Locked>(async () => {
      const job = await this.jobs.findByIdForUpdate(input.tenantId, input.jobId);
      if (!job) return ignored('JOB_NOT_FOUND');
      const stored = await this.work.find({
        tenantId: input.tenantId,
        jobId: input.jobId,
        participant: input.participant,
      });
      if (!stored?.result || !stored.completedAt) return ignored('WORK_NOT_COMPLETED');

      const outcome = job.recordStep(input.participant, stored.completedAt, {
        counts: stored.result.counts,
        metadata: stored.result.metadata ?? undefined,
      });
      if (!outcome.recorded) return ignored('NOT_RECORDED');

      await this.jobs.save(job);
      if (outcome.rootRequestDue) {
        await this.outbox.publish(
          new TenantPurgeRootRequested(input.tenantId, input.correlationId, {
            purgeJobId: job.id,
          }),
        );
      }
      return {
        result: {
          recorded: true,
          rootRequested: outcome.rootRequestDue,
          completed: outcome.completed,
        },
        completion: outcome.completed ? completionOf(job) : null,
      };
    });
    if (completion) this.logCompleted(input, completion);
    return result;
  }

  private logCompleted(input: RecordTenantPurgeStepUseCaseInput, completion: Completion): void {
    this.logger.log('tenant_purge_completed', {
      tenantId: input.tenantId,
      correlationId: input.correlationId,
      purgeJobId: completion.jobId,
      reason: completion.reason,
      counts: completion.counts,
    });
  }
}

function ignored(reason: RecordTenantPurgeStepIgnoreReason): Locked {
  return {
    result: { recorded: false, ignoredReason: reason, rootRequested: false, completed: false },
    completion: null,
  };
}

function completionOf(job: TenantPurgeJob): Completion {
  const counts: Record<string, Record<string, number>> = {};
  for (const step of job.steps) counts[step.participant] = { ...step.counts };
  return { jobId: job.id, reason: job.reason, counts };
}
