import { deleteTenantRowsFromStore } from './delete-in-memory-tenant-rows';
import { ILeadFormConfigRepository } from '../../../contexts/platform/application/ports/lead-form-config-repository.port';
import { LeadFormConfig } from '../../../contexts/platform/domain/lead-form-config.aggregate';

export class InMemoryLeadFormConfigRepository implements ILeadFormConfigRepository {
  private readonly store = new Map<string, LeadFormConfig>();

  async findByTenantId(tenantId: string): Promise<LeadFormConfig | null> {
    return this.store.get(tenantId) ?? null;
  }

  async save(config: LeadFormConfig): Promise<void> {
    this.store.set(config.tenantId, config);
  }

  /** Every purge call, in order; a test may push it into a shared array to assert the cross-table order. */
  erasureLog: string[] = [];

  async deleteByTenantBatch(tenantId: string, limit: number): Promise<number> {
    this.erasureLog.push('lead_form_configs');
    return deleteTenantRowsFromStore(this.store, tenantId, limit);
  }
}
