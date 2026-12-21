import { Inject, Injectable } from '@nestjs/common';
import { CACHE_PORT, CachePort } from '../../../../shared/ports/cache.port';
import { scheduleAfterCommit } from '../../../../shared/infrastructure/transaction-context';
import { toDate } from '../../../../shared/utils/date';
import { Slug } from '../../../../shared/value-objects/slug.vo';
import {
  ITenantRepository,
  TenantAgeCursor,
  TenantFilters,
} from '../../application/ports/tenant-repository.port';
import { Tenant } from '../../domain/tenant.aggregate';
import { TenantSettings } from '../../domain/value-objects/tenant-settings.vo';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { TypeOrmTenantRepository } from './typeorm-tenant.repository';

type TenantCacheRecord = {
  id: string;
  name: string;
  slug: string;
  settings: ReturnType<TenantSettings['toJSON']>;
  createdAt: Date | string;
  updatedAt: Date | string;
};

@Injectable()
export class CachingTenantRepository implements ITenantRepository {
  private static readonly CACHE_TTL_MS = 60_000;
  private static readonly CACHE_KEY_PREFIX = 'platform:tenant:';
  private readonly logger = new AppLogger(CachingTenantRepository.name);

  constructor(
    // Explicit @Inject(TypeOrmTenantRepository) — required now that the parameter's static type
    // is the ITenantRepository interface: interfaces are erased at runtime, so Nest's constructor
    // reflection alone can't infer a token from an interface-typed parameter (PR #373 review,
    // Codex — the concrete class stays the real DI token; the interface type only widens what a
    // test can substitute here, e.g. InMemoryTenantRepository).
    @Inject(TypeOrmTenantRepository) private readonly repo: ITenantRepository,
    @Inject(CACHE_PORT) private readonly cache: CachePort,
  ) {}

  async findBySlug(slug: string): Promise<Tenant | null> {
    return this.repo.findBySlug(slug);
  }

  async findById(id: string): Promise<Tenant | null> {
    const cachedTenant = await this.readCache(id);
    if (cachedTenant) {
      return this.toDomain(cachedTenant);
    }

    const tenant = await this.repo.findById(id);
    if (!tenant) return null;

    await this.writeCache(this.toCacheRecord(tenant));
    return tenant;
  }

  // Deliberately bypasses the cache in both directions — a locking read backing a write-time
  // invariant check must see the current committed row, never a stale cached copy, and the lock
  // itself is only meaningful for the caller's own transaction, not something to memoize.
  async findByIdForUpdate(id: string): Promise<Tenant | null> {
    return this.repo.findByIdForUpdate(id);
  }

  async findByIds(ids: string[]): Promise<Tenant[]> {
    return this.repo.findByIds(ids);
  }

  async findMany(filters: TenantFilters = {}): Promise<Tenant[]> {
    return this.repo.findMany(filters);
  }

  async findAll(): Promise<Tenant[]> {
    return this.repo.findAll();
  }

  // Uncached: a cross-tenant listing by age is a job's read, and the caching decorator stays the
  // one place tenant read caching lives (it caches single-tenant reads only).
  async findCreatedBefore(cutoff: Date, limit: number, after?: TenantAgeCursor): Promise<Tenant[]> {
    return this.repo.findCreatedBefore(cutoff, limit, after);
  }

  async save(tenant: Tenant): Promise<void> {
    await this.repo.save(tenant);
    await scheduleAfterCommit(() => this.invalidateCache(tenant.id));
  }

  // Best-effort invalidation after the commit (docs/ENGINEERING_RULES_TESTING.md § Platform tenant
  // cache); another instance may serve the cached tenant for up to the 60 s TTL, which the access
  // decision answers with the denied `purging` shape first (M27 decision 23). `findBySlug` is
  // uncached, so only the id entry exists.
  async delete(tenantId: string): Promise<string | null> {
    const slug = await this.repo.delete(tenantId);
    await scheduleAfterCommit(() => this.invalidateCache(tenantId));
    return slug;
  }

  async existsBySlug(slug: string): Promise<boolean> {
    return this.repo.existsBySlug(slug);
  }

  private cacheKey(tenantId: string): string {
    return `${CachingTenantRepository.CACHE_KEY_PREFIX}${tenantId}`;
  }

  private async readCache(tenantId: string): Promise<TenantCacheRecord | null> {
    try {
      return (await this.cache.get<TenantCacheRecord>(this.cacheKey(tenantId))) ?? null;
    } catch (err) {
      this.logger.warn(
        `Cache read failed for ${this.cacheKey(tenantId)}: ${this.describeCacheError(err)}`,
      );
      return null;
    }
  }

  private async writeCache(record: TenantCacheRecord): Promise<void> {
    try {
      await this.cache.set(this.cacheKey(record.id), record, CachingTenantRepository.CACHE_TTL_MS);
    } catch (err) {
      this.logger.warn(
        `Cache write failed for ${this.cacheKey(record.id)}: ${this.describeCacheError(err)}`,
      );
    }
  }

  private async invalidateCache(tenantId: string): Promise<void> {
    try {
      await this.cache.del(this.cacheKey(tenantId));
    } catch (err) {
      this.logger.warn(
        `Cache invalidation failed for ${this.cacheKey(tenantId)}: ${this.describeCacheError(err)}`,
      );
    }
  }

  private describeCacheError(err: unknown): string {
    if (err instanceof Error) {
      return err.message;
    }

    return String(err);
  }

  private toDomain(entity: TenantCacheRecord): Tenant {
    return Tenant.reconstitute({
      id: entity.id,
      name: entity.name,
      slug: Slug.create(entity.slug),
      settings: TenantSettings.reconstitute(entity.settings),
      createdAt: toDate(entity.createdAt),
      updatedAt: toDate(entity.updatedAt),
    });
  }

  private toCacheRecord(tenant: Tenant): TenantCacheRecord {
    return {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug.value,
      settings: tenant.settings.toJSON(),
      createdAt: tenant.createdAt,
      updatedAt: tenant.updatedAt,
    };
  }
}
