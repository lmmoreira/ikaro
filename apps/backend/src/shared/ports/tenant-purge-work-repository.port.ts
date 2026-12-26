import type { TenantPurgeWorkKey, TenantPurgeWorkRecord } from '../purge/tenant-purge-work.types';

export const TENANT_PURGE_WORK_REPOSITORY = Symbol('ITenantPurgeWorkRepository');

/**
 * The durable work row of one participant of one purge job (`shared.tenant_purge_work`). Every
 * read and write is keyed by `(tenantId, jobId, participant)`. Lock `P-K1` (docs/LOCK_CATALOG.md):
 * `findForUpdate` takes the row lock, inside an active `ITransactionManager.run()`.
 */
export interface ITenantPurgeWorkRepository {
  /** `INSERT … ON CONFLICT DO NOTHING`: a row lock cannot serialize the creation of an absent row. */
  createIfAbsent(key: TenantPurgeWorkKey, now: Date): Promise<void>;

  /**
   * The row as last committed, with no lock (M27-S13: the coordinator checks a participant's durable
   * result under the job lock B-J1, and taking P-K1 there would be a new lock order). `null` when no
   * row exists for the key; the key carries the tenant, so another tenant's key answers `null`.
   */
  find(key: TenantPurgeWorkKey): Promise<TenantPurgeWorkRecord | null>;

  /** `FOR UPDATE`; throws outside a transaction. `null` when no row exists for the key. */
  findForUpdate(key: TenantPurgeWorkKey): Promise<TenantPurgeWorkRecord | null>;

  /**
   * The newest `updated_at` over the job's work rows (every committed batch, claim and release moves
   * it), or `null` when the job has none. Read with no lock by the stall predicate (M27-S15). The key
   * carries the tenant, so another tenant's job answers `null`.
   */
  latestUpdatedAt(tenantId: string, jobId: string): Promise<Date | null>;

  /**
   * `latestUpdatedAt` for several jobs in one read (the owner's list, M27-S18). A job with no work
   * rows is absent from the answer; each pair carries its tenant, so another tenant's job id never
   * matches.
   */
  latestUpdatedAtByJobs(
    jobs: readonly { tenantId: string; jobId: string }[],
  ): Promise<{ tenantId: string; jobId: string; latest: Date }[]>;

  /** Writes every mutable field of a record loaded with `findForUpdate`, in the same transaction. */
  save(record: TenantPurgeWorkRecord, now: Date): Promise<void>;
}
