import type { BillingOperatorPurgeJobDto } from '@ikaro/types';
import type { BadgeTone } from '@/shared/components/ui/badge';

// The one place a purge job's state is decided for the list row, the topbar badge and the job page, so
// the three can never disagree. A stalled job is an in-flight one that made no progress for an hour: the
// backend says so (`stalled`), the screen only names it.
export type PurgeJobState = 'IN_PROGRESS' | 'STALLED' | 'FAILED' | 'COMPLETED';

interface PurgeJobStateTraits {
  readonly tone: BadgeTone;
  // The job still runs (or should): the screens poll while this holds.
  readonly inFlight: boolean;
  // "Tentar novamente" is accepted (UC-149): a failed job, or a stalled one.
  readonly canRetry: boolean;
}

export const PURGE_JOB_STATE: Readonly<Record<PurgeJobState, PurgeJobStateTraits>> = {
  IN_PROGRESS: { tone: 'info', inFlight: true, canRetry: false },
  STALLED: { tone: 'warning', inFlight: true, canRetry: true },
  FAILED: { tone: 'red', inFlight: false, canRetry: true },
  COMPLETED: { tone: 'success', inFlight: false, canRetry: false },
};

// `REQUESTED` and `IN_PROGRESS` read the same to the operator: the job is running.
export function purgeJobStateOf(job: BillingOperatorPurgeJobDto): PurgeJobState {
  if (job.status === 'FAILED') return 'FAILED';
  if (job.status === 'COMPLETED') return 'COMPLETED';
  return job.stalled ? 'STALLED' : 'IN_PROGRESS';
}

export function isPurgeJobInFlight(job: BillingOperatorPurgeJobDto | null | undefined): boolean {
  return job !== null && job !== undefined && PURGE_JOB_STATE[purgeJobStateOf(job)].inFlight;
}

// The page shows a job only when it is the one the link named: the tenant alone does not prove which
// job is meant (UC-149), and a missing result is never a success.
export function purgeJobForLink(
  job: BillingOperatorPurgeJobDto | null | undefined,
  expectedJobId: string,
): BillingOperatorPurgeJobDto | null {
  if (expectedJobId === '' || job === null || job === undefined) return null;
  return job.id === expectedJobId ? job : null;
}
