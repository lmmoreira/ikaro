import { PurgeInProgressError } from '../../domain/errors/purge.errors';
import { ReactivateNotAllowedError } from '../../domain/errors/subscription-lifecycle.errors';
import type { Subscription } from '../../domain/subscription.aggregate';
import type { ITenantPurgeJobRepository } from '../ports/tenant-purge-job-repository.port';

/**
 * UC-134 A1: refuses a command on a subscription whose purge was requested (`purge_requested_at`,
 * M27). The guard already denies an admitted manager session; this covers a request admitted before
 * the purge was requested and the operator routes the guard does not gate. A subscription with no
 * purge requested returns without reading anything: the job is read on the refusal path only.
 *
 * - the latest job is `COMPLETED` → `ReactivateNotAllowedError('PURGED')` (`409
 *   BILLING_REACTIVATE_NOT_ALLOWED`, the code reactivate, unsuspend and payment-link share);
 * - any other state, and a marked subscription with no job (a repair-only state, since the column and
 *   the job are written together under B-R1) → `PurgeInProgressError` (`409
 *   BILLING_PURGE_IN_PROGRESS`): it fails closed, never allows.
 *
 * A plain read, no lock: it takes nothing of the lock ladder, so it is safe inside B-R1.
 */
export async function assertNotPurging(
  subscription: Subscription | null,
  jobs: ITenantPurgeJobRepository,
): Promise<void> {
  if (subscription === null || subscription.purgeRequestedAt === null) return;
  const job = await jobs.findLatestByTenant(subscription.tenantId);
  if (job?.status === 'COMPLETED') throw new ReactivateNotAllowedError('PURGED');
  throw new PurgeInProgressError();
}
