import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import {
  ITenantPurgeWorkRepository,
  TENANT_PURGE_WORK_REPOSITORY,
} from '../../../../shared/ports/tenant-purge-work-repository.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { TenantPurgeRequested } from '../../../../shared/purge/events/tenant-purge-requested.event';
import { TenantPurgeRootRequested } from '../../../../shared/purge/events/tenant-purge-root-requested.event';
import {
  NON_ROOT_PURGE_PARTICIPANTS,
  ROOT_PURGE_PARTICIPANT,
} from '../../../../shared/purge/purge-participants';
import { IllegalPurgeJobTransitionError } from '../../domain/errors/purge.errors';
import { OperatorAudit } from '../../domain/operator-audit';
import type { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';
import {
  IOperatorAuditRepository,
  OPERATOR_AUDIT_REPOSITORY,
} from '../ports/operator-audit-repository.port';
import {
  ITenantPurgeJobRepository,
  TENANT_PURGE_JOB_REPOSITORY,
} from '../ports/tenant-purge-job-repository.port';

export interface RetryTenantPurgeUseCaseInput {
  tenantId: string;
  /** The authenticated operator (the CLI's `operator` field, the owner route's actor). */
  operator: string;
  /** The caller's correlation id, carried onto the republished phase event. */
  correlationId: string;
}

export interface RetryTenantPurgeUseCaseResult {
  purgeJobId: string;
  /** Which phase was asked for again. */
  phase: 'REQUESTED' | 'ROOT';
}

/**
 * UC-149, retry: the operator resumes a purge that failed permanently or stopped making progress.
 * Allowed for the tenant's newest job when it is `FAILED`, or in flight (`REQUESTED`/`IN_PROGRESS`)
 * and stalled (no committed progress for `PURGE_STALL_MINUTES`); anything else, including a tenant
 * with no job, is `409 BILLING_CONCURRENT_MODIFICATION`. Under B-J1 the job is re-read and the same
 * predicate checked again, so two simultaneous retries republish once: the first's save moves
 * `updated_at` (and a `FAILED` job leaves `FAILED`), so the second finds nothing to retry. A
 * `FAILED` job goes `FAILED → IN_PROGRESS` and clears `last_error`; a stalled job only needs the
 * save, which stamps `updated_at` and so clears the stall. The audit row (`RETRY_PURGE`) has an
 * empty payload: no free text is persisted, emitted or logged. The phase event is enqueued in the
 * same transaction: `TenantPurgeRequested` while fewer than eight non-root steps are recorded,
 * `TenantPurgeRootRequested` once all eight are. Participants skip completed work through their
 * stored results and resume the rest from the checkpoint.
 */
@Injectable()
export class RetryTenantPurgeUseCase {
  constructor(
    @Inject(TENANT_PURGE_JOB_REPOSITORY) private readonly jobs: ITenantPurgeJobRepository,
    @Inject(TENANT_PURGE_WORK_REPOSITORY) private readonly work: ITenantPurgeWorkRepository,
    @Inject(OPERATOR_AUDIT_REPOSITORY) private readonly audits: IOperatorAuditRepository,
    @Inject(OUTBOX_PUBLISHER) private readonly outbox: IOutboxPublisher,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
    @Inject(CLOCK) private readonly clock: IClock,
  ) {}

  async execute(input: RetryTenantPurgeUseCaseInput): Promise<RetryTenantPurgeUseCaseResult> {
    return this.txManager.run(async () => {
      const latest = await this.jobs.findLatestByTenant(input.tenantId);
      if (!latest) throw new IllegalPurgeJobTransitionError('absent', 'retry');
      const job = await this.jobs.findByIdForUpdate(input.tenantId, latest.id);
      if (!job) throw new IllegalPurgeJobTransitionError('absent', 'retry');
      const now = this.clock.now();
      if (job.status === 'FAILED') {
        job.retry();
      } else if (!(await this.isStalled(job, now))) {
        throw new IllegalPurgeJobTransitionError(job.status, 'retry');
      }
      await this.jobs.save(job);
      await this.audits.save(
        OperatorAudit.record({
          tenantId: input.tenantId,
          actor: input.operator,
          action: 'RETRY_PURGE',
          now,
        }),
      );
      const phase = rootRequested(job) ? 'ROOT' : 'REQUESTED';
      await this.outbox.publish(
        phase === 'ROOT'
          ? new TenantPurgeRootRequested(input.tenantId, input.correlationId, {
              purgeJobId: job.id,
            })
          : new TenantPurgeRequested(input.tenantId, input.correlationId, {
              purgeJobId: job.id,
              reason: job.reason,
            }),
      );
      return { purgeJobId: job.id, phase };
    });
  }

  private async isStalled(job: TenantPurgeJob, now: Date): Promise<boolean> {
    if (job.status !== 'REQUESTED' && job.status !== 'IN_PROGRESS') return false;
    return job.isStalled(now, await this.work.latestUpdatedAt(job.tenantId, job.id));
  }
}

/** The root phase is the one to republish once all eight other participants are recorded. */
function rootRequested(job: TenantPurgeJob): boolean {
  const done = job.steps.filter((step) => step.participant !== ROOT_PURGE_PARTICIPANT).length;
  return done >= NON_ROOT_PURGE_PARTICIPANTS.length;
}
