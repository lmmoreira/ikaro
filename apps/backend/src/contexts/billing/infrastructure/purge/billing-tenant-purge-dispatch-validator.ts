import { Inject, Injectable } from '@nestjs/common';
import type { ITenantPurgeDispatchValidator } from '../../../../shared/ports/tenant-purge-dispatch-validator.port';
import {
  NON_ROOT_PURGE_PARTICIPANTS,
  ROOT_PURGE_PARTICIPANT,
} from '../../../../shared/purge/purge-participants';
import type {
  TenantPurgeDispatchDecision,
  TenantPurgeDispatchRequest,
} from '../../../../shared/purge/tenant-purge-work.types';
import {
  type ITenantPurgeJobRepository,
  TENANT_PURGE_JOB_REPOSITORY,
} from '../../application/ports/tenant-purge-job-repository.port';

/**
 * Billing's answer to "may this participant run for this job" (M27-S04): the job must exist for
 * the event's own tenant and be `REQUESTED` or `IN_PROGRESS` (never `FAILED` or `COMPLETED`), and
 * PLATFORM, the root, is admitted only once the eight other participants are recorded. Read once
 * per delivery, without a lock. M27-S13b adds the independent authorization evidence here.
 */
@Injectable()
export class BillingTenantPurgeDispatchValidator implements ITenantPurgeDispatchValidator {
  constructor(
    @Inject(TENANT_PURGE_JOB_REPOSITORY) private readonly jobs: ITenantPurgeJobRepository,
  ) {}

  async validate(request: TenantPurgeDispatchRequest): Promise<TenantPurgeDispatchDecision> {
    const job = await this.jobs.findById(request.tenantId, request.jobId);
    if (!job) return { admitted: false, reason: 'JOB_NOT_FOUND' };
    if (job.status !== 'REQUESTED' && job.status !== 'IN_PROGRESS') {
      return { admitted: false, reason: 'JOB_NOT_ACTIVE' };
    }
    if (request.participant === ROOT_PURGE_PARTICIPANT) {
      const recorded = new Set(job.steps.map((step) => step.participant));
      const rootReady = NON_ROOT_PURGE_PARTICIPANTS.every((participant) =>
        recorded.has(participant),
      );
      if (!rootReady) return { admitted: false, reason: 'PHASE_NOT_REACHED' };
    }
    return { admitted: true };
  }
}
