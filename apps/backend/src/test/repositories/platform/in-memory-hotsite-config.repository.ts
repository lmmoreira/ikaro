import { IHotsiteConfigRepository } from '../../../contexts/platform/application/ports/hotsite-config-repository.port';
import {
  HotsiteConfig,
  HotsiteModuleType,
} from '../../../contexts/platform/domain/hotsite-config.aggregate';

export class InMemoryHotsiteConfigRepository implements IHotsiteConfigRepository {
  private readonly store = new Map<string, HotsiteConfig>();

  async findByTenantId(tenantId: string): Promise<HotsiteConfig | null> {
    return this.store.get(tenantId) ?? null;
  }

  async findByTenantIds(tenantIds: string[]): Promise<HotsiteConfig[]> {
    return tenantIds.flatMap((tenantId) => {
      const config = this.store.get(tenantId);
      return config ? [config] : [];
    });
  }

  async save(config: HotsiteConfig): Promise<void> {
    this.store.set(config.tenantId, config);
  }

  async isModuleEnabled(tenantId: string, moduleType: HotsiteModuleType): Promise<boolean | null> {
    const config = this.store.get(tenantId);
    if (!config) return null;
    return config.layout.find((module) => module.type === moduleType)?.enabled ?? false;
  }

  /** Every purge call, in order; a test may push it into a shared array to assert the cross-table order. */
  erasureLog: string[] = [];

  async deleteByTenantBatch(tenantId: string, limit: number): Promise<number> {
    this.erasureLog.push('hotsite_configs');
    const keys = [...this.store.entries()]
      .filter(([, row]) => row.tenantId === tenantId)
      .slice(0, limit)
      .map(([key]) => key);
    for (const key of keys) this.store.delete(key);
    return keys.length;
  }
}
