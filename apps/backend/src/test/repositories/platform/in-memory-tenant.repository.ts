import { drainDomainEvents } from '../../../shared/infrastructure/outbox/drain-domain-events';
import { IOutboxPublisher } from '../../../shared/ports/outbox-publisher.port';
import {
  ITenantRepository,
  TenantAgeCursor,
  TenantFilters,
} from '../../../contexts/platform/application/ports/tenant-repository.port';
import { Tenant } from '../../../contexts/platform/domain/tenant.aggregate';

export class InMemoryTenantRepository implements ITenantRepository {
  private readonly store = new Map<string, Tenant>();

  constructor(private readonly outboxPublisher: IOutboxPublisher = { publish: async () => {} }) {}

  async findBySlug(slug: string): Promise<Tenant | null> {
    for (const tenant of this.store.values()) {
      if (tenant.slug.value === slug) return tenant;
    }
    return null;
  }

  async findById(id: string): Promise<Tenant | null> {
    return this.store.get(id) ?? null;
  }

  async findByIdForUpdate(id: string): Promise<Tenant | null> {
    return this.store.get(id) ?? null;
  }

  async findByIds(ids: string[]): Promise<Tenant[]> {
    return ids.flatMap((id) => {
      const tenant = this.store.get(id);
      return tenant ? [tenant] : [];
    });
  }

  async findMany(filters: TenantFilters = {}): Promise<Tenant[]> {
    if (filters.ids && filters.ids.length === 0) return [];
    let tenants = Array.from(this.store.values());
    if (filters.ids) tenants = tenants.filter((t) => filters.ids!.includes(t.id));
    if (filters.name) {
      const search = filters.name.toLowerCase();
      tenants = tenants.filter((t) => t.name.toLowerCase().includes(search));
    }
    if (filters.slug) tenants = tenants.filter((t) => t.slug.value === filters.slug);
    const offset = filters.offset ?? 0;
    const end = filters.limit === undefined ? undefined : offset + filters.limit;
    return tenants.slice(offset, end);
  }

  async findAll(): Promise<Tenant[]> {
    return [...this.store.values()];
  }

  async findCreatedBefore(cutoff: Date, limit: number, after?: TenantAgeCursor): Promise<Tenant[]> {
    return [...this.store.values()]
      .filter((t) => t.createdAt.getTime() < cutoff.getTime())
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
      .filter(
        (t) =>
          after === undefined ||
          t.createdAt.getTime() > after.createdAt.getTime() ||
          (t.createdAt.getTime() === after.createdAt.getTime() && t.id > after.id),
      )
      .slice(0, limit);
  }

  async save(tenant: Tenant): Promise<void> {
    this.store.set(tenant.id, tenant);
    await drainDomainEvents(tenant, this.outboxPublisher);
  }

  async existsBySlug(slug: string): Promise<boolean> {
    for (const tenant of this.store.values()) {
      if (tenant.slug.value === slug) return true;
    }
    return false;
  }

  async delete(tenantId: string): Promise<string | null> {
    const tenant = this.store.get(tenantId);
    if (!tenant) return null;
    this.store.delete(tenantId);
    return tenant.slug.value;
  }
}
