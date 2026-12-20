import type { PurgeParticipant } from '../purge/purge-participants';
import type { PurgeFailureCode } from '../purge/tenant-purge-work.types';

export const TENANT_PURGE_FAILURE_RECORDER = Symbol('ITenantPurgeFailureRecorder');

export interface TenantPurgeFailure {
  tenantId: string;
  jobId: string;
  participant: PurgeParticipant;
  code: PurgeFailureCode;
  /** The PostgreSQL constraint name when the error carries one: a schema identifier, no tenant data. */
  constraint?: string;
}

/**
 * Records a participant's permanent failure on the tenant's purge job (M27-S15). The mirror of
 * `ITenantPurgeDispatchValidator`: Billing owns the job, so Billing implements it and no other
 * context writes a Billing table. A resolved call means the failure is on the job (or the job no
 * longer cares: terminal, unknown, another tenant's), so the delivery is acknowledged; a rejected
 * call keeps the original error and Pub/Sub redelivers.
 */
export interface ITenantPurgeFailureRecorder {
  record(failure: TenantPurgeFailure): Promise<void>;
}
