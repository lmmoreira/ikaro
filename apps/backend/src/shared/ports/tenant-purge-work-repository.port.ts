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

  /** `FOR UPDATE`; throws outside a transaction. `null` when no row exists for the key. */
  findForUpdate(key: TenantPurgeWorkKey): Promise<TenantPurgeWorkRecord | null>;

  /** Writes every mutable field of a record loaded with `findForUpdate`, in the same transaction. */
  save(record: TenantPurgeWorkRecord, now: Date): Promise<void>;
}
