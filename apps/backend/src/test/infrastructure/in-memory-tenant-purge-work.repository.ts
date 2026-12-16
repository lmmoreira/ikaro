import type { ITenantPurgeWorkRepository } from '../../shared/ports/tenant-purge-work-repository.port';
import type {
  TenantPurgeWorkKey,
  TenantPurgeWorkRecord,
} from '../../shared/purge/tenant-purge-work.types';

const keyOf = (key: TenantPurgeWorkKey): string =>
  `${key.tenantId}|${key.jobId}|${key.participant}`;

const clone = (record: TenantPurgeWorkRecord): TenantPurgeWorkRecord => structuredClone(record);

/**
 * The same observable behaviour as the TypeORM adapter for service specs: create-or-get, a
 * detached copy on every read so an unsaved change never leaks, and the row keyed by the whole
 * `(tenant, job, participant)` key. No real lock: concurrency is proved against the real adapter.
 */
export class InMemoryTenantPurgeWorkRepository implements ITenantPurgeWorkRepository {
  private readonly rows = new Map<string, TenantPurgeWorkRecord>();

  async createIfAbsent(key: TenantPurgeWorkKey): Promise<void> {
    if (this.rows.has(keyOf(key))) return;
    this.rows.set(keyOf(key), {
      ...key,
      counts: {},
      unknownOutcomes: {},
      checkpoint: {},
      leaseGeneration: 0,
      leaseExpiresAt: null,
      nextDueAt: null,
      result: null,
      completedAt: null,
    });
  }

  async find(key: TenantPurgeWorkKey): Promise<TenantPurgeWorkRecord | null> {
    const row = this.rows.get(keyOf(key));
    return row ? clone(row) : null;
  }

  async findForUpdate(key: TenantPurgeWorkKey): Promise<TenantPurgeWorkRecord | null> {
    const row = this.rows.get(keyOf(key));
    return row ? clone(row) : null;
  }

  async save(record: TenantPurgeWorkRecord): Promise<void> {
    this.rows.set(keyOf(record), clone(record));
  }

  /** Test seam: seed or read a row without going through the protocol. */
  seed(record: TenantPurgeWorkRecord): void {
    this.rows.set(keyOf(record), clone(record));
  }

  get(key: TenantPurgeWorkKey): TenantPurgeWorkRecord | undefined {
    const row = this.rows.get(keyOf(key));
    return row ? clone(row) : undefined;
  }

  get size(): number {
    return this.rows.size;
  }
}
