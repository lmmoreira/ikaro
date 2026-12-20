import { Inject, Injectable } from '@nestjs/common';
import { AppLogger } from '../../../../shared/observability/app-logger';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import type { TenantPurgeFailure } from '../../../../shared/ports/tenant-purge-failure-recorder.port';
import {
  ITenantPurgeJobRepository,
  TENANT_PURGE_JOB_REPOSITORY,
} from '../ports/tenant-purge-job-repository.port';

/** `billing.tenant_purge_jobs.last_error` is read by operators: short, code and constraint only. */
const LAST_ERROR_MAX_LENGTH = 200;

export type RecordTenantPurgeFailureUseCaseInput = TenantPurgeFailure;

export interface RecordTenantPurgeFailureUseCaseResult {
  /** False when the job was terminal, unknown or another tenant's: nothing changed. */
  recorded: boolean;
}

/**
 * UC-149, failure recording: a participant hit a permanent error (the handler base classified it),
 * so the job is marked `FAILED` at once and waits for the operator's retry. Under B-J1 the job is
 * re-read and changed only while it is `REQUESTED` or `IN_PROGRESS`: a `COMPLETED` job is never
 * moved to `FAILED`, an already `FAILED` job keeps its first error, and an unknown job or another
 * tenant's id changes nothing (acknowledged, never an error). `last_error` is
 * `[PARTICIPANT] CODE constraint`, at most 200 characters, built from the classifier's closed code
 * and a schema identifier: never exception text, a payload or personal data. The full exception
 * is in the participant's own error log and trace. `billing_purge_job_failed` is logged once after
 * the commit that marked the job; a crash between commit and log loses the line, never the state.
 */
@Injectable()
export class RecordTenantPurgeFailureUseCase {
  private readonly logger = new AppLogger(RecordTenantPurgeFailureUseCase.name);

  constructor(
    @Inject(TENANT_PURGE_JOB_REPOSITORY) private readonly jobs: ITenantPurgeJobRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
  ) {}

  async execute(
    input: RecordTenantPurgeFailureUseCaseInput,
  ): Promise<RecordTenantPurgeFailureUseCaseResult> {
    const recorded = await this.txManager.run(async () => {
      const job = await this.jobs.findByIdForUpdate(input.tenantId, input.jobId);
      if (!job || (job.status !== 'REQUESTED' && job.status !== 'IN_PROGRESS')) return false;
      job.markFailed(lastErrorOf(input));
      await this.jobs.save(job);
      return true;
    });
    if (recorded) {
      this.logger.error('billing_purge_job_failed', undefined, {
        tenantId: input.tenantId,
        purgeJobId: input.jobId,
        participant: input.participant,
        code: input.code,
        ...(input.constraint === undefined ? {} : { constraint: input.constraint }),
      });
    }
    return { recorded };
  }
}

function lastErrorOf(input: RecordTenantPurgeFailureUseCaseInput): string {
  const text = [`[${input.participant}]`, input.code, input.constraint].filter(Boolean).join(' ');
  return text.slice(0, LAST_ERROR_MAX_LENGTH);
}
