import type { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';

export const TENANT_PURGE_JOB_REPOSITORY = Symbol('ITenantPurgeJobRepository');

/**
 * The durable record of a tenant erasure. Every read filters `tenant_id`. A tenant can have
 * several jobs over time (a new one is added once the earlier one is
 * `COMPLETED`); at most one is in flight (B-Q1). The rows are kept after `COMPLETED` and no job
 * deletes them: the retention period of the erasure evidence is not decided (an owner decision,
 * recorded in `docs/DATA_RETENTION_AND_PRIVACY.md`).
 */
export interface ITenantPurgeJobRepository {
  /** The tenant's newest job by `(requested_at, id)`, with its steps, or `null` when it never had one. */
  findLatestByTenant(tenantId: string): Promise<TenantPurgeJob | null>;

  /**
   * The newest job (`(requested_at, id)`, with its steps) of each given tenant, one batched read for
   * a page of the owner's list (M27-S18). A tenant with no job is simply absent; every row filters
   * the given tenant ids, so no other tenant can appear.
   */
  findLatestByTenantIds(tenantIds: readonly string[]): Promise<TenantPurgeJob[]>;

  /**
   * The tenant's own job by id, with its steps, read without a lock (M27-S04 admission of a
   * participant delivery, which only needs the job's status and recorded steps). `null` when the
   * tenant has no such job (another tenant's id answers `null`).
   */
  findById(tenantId: string, id: string): Promise<TenantPurgeJob | null>;

  /**
   * Lock B-J1 (docs/LOCK_CATALOG.md): `FOR UPDATE` on the job row, then its steps. Two participants
   * completing at the same moment serialize here, so only one sees "eight recorded". Must run
   * inside an active `ITransactionManager.run()`; throws outside one. `null` when the tenant has no
   * such job (another tenant's id answers `null`).
   */
  findByIdForUpdate(tenantId: string, id: string): Promise<TenantPurgeJob | null>;

  /**
   * Inserts a new job with its steps, or updates a loaded one's status, `completed_at` and
   * `last_error` and inserts the steps recorded since it was loaded (never rewriting a step: the
   * first result wins). No optimistic version: B-J1 is the concurrency primitive. A second in-flight
   * job for a tenant is `PurgeInProgressError` (B-Q1).
   */
  save(job: TenantPurgeJob): Promise<void>;
}
