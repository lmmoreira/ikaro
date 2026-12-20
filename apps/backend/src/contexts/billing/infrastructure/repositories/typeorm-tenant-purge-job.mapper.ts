import type { PurgeParticipant } from '../../../../shared/purge/purge-participants';
import type { PurgeReason } from '../../../../shared/purge/purge-reason';
import { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';
import type { PurgeJobStatus } from '../../domain/tenant-purge-job.types';
import type { TenantPurgeStep } from '../../domain/tenant-purge-step';
import { TenantPurgeJobEntity } from '../entities/tenant-purge-job.entity';
import { TenantPurgeStepEntity } from '../entities/tenant-purge-step.entity';

export function tenantPurgeJobToEntity(job: TenantPurgeJob, now: Date): TenantPurgeJobEntity {
  const entity = new TenantPurgeJobEntity();
  entity.id = job.id;
  entity.tenantId = job.tenantId;
  entity.reason = job.reason;
  entity.status = job.status;
  entity.requestedAt = job.requestedAt;
  entity.completedAt = job.completedAt;
  entity.lastError = job.lastError;
  entity.updatedAt = now;
  return entity;
}

/** The mutable columns of an existing job: its status, completion and last error. */
export function tenantPurgeJobUpdateSet(
  entity: TenantPurgeJobEntity,
): Partial<TenantPurgeJobEntity> {
  return {
    status: entity.status,
    completedAt: entity.completedAt,
    lastError: entity.lastError,
    updatedAt: entity.updatedAt,
  };
}

/** `counts` and `metadata` under their own keys, so a participant's metadata can never shadow its counts. */
export function tenantPurgeStepToEntity(
  tenantId: string,
  jobId: string,
  step: TenantPurgeStep,
): TenantPurgeStepEntity {
  const entity = new TenantPurgeStepEntity();
  entity.tenantId = tenantId;
  entity.jobId = jobId;
  entity.participant = step.participant;
  entity.completedAt = step.completedAt;
  entity.metadata = {
    counts: { ...step.counts },
    ...(step.metadata ? { metadata: { ...step.metadata } } : {}),
  };
  return entity;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads the stored JSONB back: a null (or malformed) payload is no counts and no metadata. */
function readTenantPurgeStepPayload(value: unknown): {
  counts: Record<string, number>;
  metadata: Record<string, unknown> | null;
} {
  if (!isRecord(value)) return { counts: {}, metadata: null };
  const counts: Record<string, number> = {};
  if (isRecord(value.counts)) {
    for (const [table, count] of Object.entries(value.counts)) {
      if (typeof count === 'number') counts[table] = count;
    }
  }
  return { counts, metadata: isRecord(value.metadata) ? value.metadata : null };
}

export function tenantPurgeJobToDomain(
  entity: TenantPurgeJobEntity,
  steps: readonly TenantPurgeStepEntity[],
): TenantPurgeJob {
  return TenantPurgeJob.reconstitute({
    id: entity.id,
    tenantId: entity.tenantId,
    reason: entity.reason as PurgeReason,
    status: entity.status as PurgeJobStatus,
    requestedAt: entity.requestedAt,
    completedAt: entity.completedAt,
    lastError: entity.lastError,
    updatedAt: entity.updatedAt,
    steps: steps.map((step) => ({
      participant: step.participant as PurgeParticipant,
      completedAt: step.completedAt,
      ...readTenantPurgeStepPayload(step.metadata),
    })),
  });
}
