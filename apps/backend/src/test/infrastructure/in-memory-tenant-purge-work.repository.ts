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
  private readonly updatedAt = new Map<string, Date>();

  async createIfAbsent(key: TenantPurgeWorkKey, now: Date): Promise<void> {
    if (this.rows.has(keyOf(key))) return;
    this.updatedAt.set(keyOf(key), new Date(now));
    this.rows.set(keyOf(key), {
      ...key,
      counts: {},
      unknownOutcomes: {},
      checkpoint: {},
      leaseGeneration: 0,
      leaseExpiresAt: null,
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

  async latestUpdatedAt(tenantId: string, jobId: string): Promise<Date | null> {
    let latest: Date | null = null;
    for (const [key, at] of this.updatedAt) {
      if (!key.startsWith(`${tenantId}|${jobId}|`)) continue;
      if (latest === null || at.getTime() > latest.getTime()) latest = at;
    }
    return latest ? new Date(latest) : null;
  }

  async latestUpdatedAtByJobs(
    jobs: readonly { tenantId: string; jobId: string }[],
  ): Promise<{ tenantId: string; jobId: string; latest: Date }[]> {
    const found: { tenantId: string; jobId: string; latest: Date }[] = [];
    for (const { tenantId, jobId } of jobs) {
      const latest = await this.latestUpdatedAt(tenantId, jobId);
      if (latest) found.push({ tenantId, jobId, latest });
    }
    return found;
  }

  async save(record: TenantPurgeWorkRecord, now: Date): Promise<void> {
    this.rows.set(keyOf(record), clone(record));
    this.updatedAt.set(keyOf(record), new Date(now));
  }

  /** Test seam: seed or read a row without going through the protocol; `updatedAt` stamps its `updated_at`. */
  seed(record: TenantPurgeWorkRecord, updatedAt: Date = new Date()): void {
    this.rows.set(keyOf(record), clone(record));
    this.updatedAt.set(keyOf(record), new Date(updatedAt));
  }

  get(key: TenantPurgeWorkKey): TenantPurgeWorkRecord | undefined {
    const row = this.rows.get(keyOf(key));
    return row ? clone(row) : undefined;
  }

  get size(): number {
    return this.rows.size;
  }
}
