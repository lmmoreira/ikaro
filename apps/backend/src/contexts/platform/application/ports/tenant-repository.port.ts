import { Tenant } from '../../domain/tenant.aggregate';

export const TENANT_REPOSITORY = Symbol('ITenantRepository');

export interface TenantFilters {
  ids?: string[];
  name?: string;
  slug?: string;
  limit?: number;
  offset?: number;
}

/** The keyset position of a tenant in the `(created_at, id)` order: the last row of the previous page. */
export interface TenantAgeCursor {
  createdAt: Date;
  id: string;
}

export interface ITenantRepository {
  findBySlug(slug: string): Promise<Tenant | null>;
  findById(id: string): Promise<Tenant | null>;
  /**
   * Locking read for cross-aggregate invariants that validate against tenant settings inside a
   * write transaction (e.g. HotsiteConfig's carouselDays vs. maxBookingAdvanceDays check). Must
   * be called inside `ITransactionManager.run()` — the row lock is only meaningful within an
   * active transaction, and is released when that transaction commits or rolls back.
   */
  findByIdForUpdate(id: string): Promise<Tenant | null>;
  findByIds(ids: string[]): Promise<Tenant[]>;
  findMany(filters?: TenantFilters): Promise<Tenant[]>;
  findAll(): Promise<Tenant[]>;
  /**
   * A keyset page of the tenants created strictly before `cutoff`, oldest first (`created_at ASC,
   * id ASC`), starting after `after` when given.
   * Served by the standalone `(created_at)` index (the cross-tenant self-heal job, M26-S08).
   */
  findCreatedBefore(cutoff: Date, limit: number, after?: TenantAgeCursor): Promise<Tenant[]>;
  save(tenant: Tenant): Promise<void>;
  existsBySlug(slug: string): Promise<boolean>;
  /**
   * Tenant purge (UC-132, M27-S14): deletes the `tenants` row and returns the slug it released, or
   * `null` when the row is already gone. One statement (`DELETE … RETURNING slug`), so the caller
   * stores the slug in the same transaction as the delete. Runs inside the purge kit's batch
   * transaction; the caching decorator drops the id entry after the commit.
   */
  delete(tenantId: string): Promise<string | null>;
}
