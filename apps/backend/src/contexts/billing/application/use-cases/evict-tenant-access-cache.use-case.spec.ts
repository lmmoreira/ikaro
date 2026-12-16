import type { IBillingAccessCacheControl } from '../ports/billing-access-cache-control.port';
import { EvictTenantAccessCacheUseCase } from './evict-tenant-access-cache.use-case';

class RecordingCacheControl implements IBillingAccessCacheControl {
  readonly evicted: string[] = [];

  async evict(tenantId: string): Promise<void> {
    this.evicted.push(tenantId);
  }
}

describe('EvictTenantAccessCacheUseCase', () => {
  it('evicts exactly the given tenant and answers its id', async () => {
    const control = new RecordingCacheControl();
    const useCase = new EvictTenantAccessCacheUseCase(control);

    const result = await useCase.execute({ tenantId: 'tenant-a' });

    expect(control.evicted).toEqual(['tenant-a']);
    expect(result).toEqual({ tenantId: 'tenant-a' });
  });
});
