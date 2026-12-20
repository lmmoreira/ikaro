import type { PurgeParticipant } from '../../../shared/purge/purge-participants';
import type { PurgeReason } from '../../../shared/purge/purge-reason';

/** Mirrors `CHK_billing_tenant_purge_jobs_status` (migration `1748500000039-CreateBillingSchema.ts`). */
export const PURGE_JOB_STATUSES = ['REQUESTED', 'IN_PROGRESS', 'FAILED', 'COMPLETED'] as const;
export type PurgeJobStatus = (typeof PURGE_JOB_STATUSES)[number];

/** Rows deleted per table: non-negative integers only, never personal data. */
export type PurgeStepCounts = Readonly<Record<string, number>>;
/** A participant-defined, free-form plain object (PROVIDER: `{ warning, chargeIds }`). */
export type PurgeStepMetadata = Readonly<Record<string, unknown>>;

/**
 * A purge with no committed progress for this long is shown as stalled and may be retried by the
 * operator (UC-149). One constant, one file; the comparison is strictly greater.
 */
export const PURGE_STALL_MINUTES = 60;

export interface TenantPurgeStepProps {
  participant: PurgeParticipant;
  completedAt: Date;
  counts: PurgeStepCounts;
  metadata: PurgeStepMetadata | null;
}

export interface TenantPurgeJobProps {
  id: string;
  tenantId: string;
  reason: PurgeReason;
  status: PurgeJobStatus;
  requestedAt: Date;
  completedAt: Date | null;
  lastError: string | null;
  /** The job row's `updated_at`: moved by the request, every recorded step and every retry. */
  updatedAt: Date;
  steps: readonly TenantPurgeStepProps[];
}

export interface CreateTenantPurgeJobInput {
  tenantId: string;
  reason: PurgeReason;
  now: Date;
}

/** What one `recordStep` call did: the coordinator publishes the root request on `rootRequestDue`. */
export interface RecordStepOutcome {
  /** False for a duplicate, a step on a `FAILED` or `COMPLETED` job, or the root step before the others. */
  recorded: boolean;
  /** True only on the call that recorded the 8th distinct non-root step. */
  rootRequestDue: boolean;
  /** True only on the call that recorded the root step and completed the job. */
  completed: boolean;
}
