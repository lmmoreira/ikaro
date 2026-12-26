import type { ITenantPurgeJobRepository } from '../../../contexts/billing/application/ports/tenant-purge-job-repository.port';
import { PurgeInProgressError } from '../../../contexts/billing/domain/errors/purge.errors';
import type { IClock } from '../../../shared/ports/clock.port';
import type { TenantPurgeJob } from '../../../contexts/billing/domain/tenant-purge-job.aggregate';

/**
 * The same observable behaviour as the TypeORM adapter for use-case specs: a second in-flight job
 * for a tenant throws `PurgeInProgressError` (B-Q1) and "latest" is the newest `(requestedAt,
 * id)`. No row lock: concurrency is proved against the real adapter in the integration specs.
 */
export class InMemoryTenantPurgeJobRepository implements ITenantPurgeJobRepository {
  readonly saved: TenantPurgeJob[] = [];

  /** `clock` stamps `updatedAt` on every save, as the TypeORM adapter does. */
  constructor(private readonly clock: IClock = { now: () => new Date() }) {}

  async findLatestByTenant(tenantId: string): Promise<TenantPurgeJob | null> {
    const jobs = this.saved.filter((job) => job.tenantId === tenantId);
    jobs.sort(
      (a, b) => b.requestedAt.getTime() - a.requestedAt.getTime() || b.id.localeCompare(a.id),
    );
    return jobs[0] ?? null;
  }

  async findLatestByTenantIds(tenantIds: readonly string[]): Promise<TenantPurgeJob[]> {
    const latest = await Promise.all(tenantIds.map((id) => this.findLatestByTenant(id)));
    return latest.filter((job): job is TenantPurgeJob => job !== null);
  }

  async findById(tenantId: string, id: string): Promise<TenantPurgeJob | null> {
    return this.saved.find((job) => job.tenantId === tenantId && job.id === id) ?? null;
  }

  // No real row lock here, but the same contract: the tenant's own job, or null.
  async findByIdForUpdate(tenantId: string, id: string): Promise<TenantPurgeJob | null> {
    return this.saved.find((job) => job.tenantId === tenantId && job.id === id) ?? null;
  }

  async save(job: TenantPurgeJob): Promise<void> {
    if (job.isNew) {
      const inFlight = this.saved.some(
        (other) => other.tenantId === job.tenantId && other.status !== 'COMPLETED',
      );
      if (inFlight) throw new PurgeInProgressError();
      this.saved.push(job);
    }
    job.markPersisted(this.clock.now());
  }
}
