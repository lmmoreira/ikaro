import type { TenantWriteLockPort } from '../../shared/ports/tenant-write-lock.port';

// Records the calls so a spec can assert the writer took the shared mode first, without a database.
export class InMemoryTenantWriteLock implements TenantWriteLockPort {
  readonly calls: { mode: 'shared' | 'exclusive'; tenantId: string }[] = [];

  async lockShared(tenantId: string): Promise<void> {
    this.calls.push({ mode: 'shared', tenantId });
  }

  async lockExclusive(tenantId: string): Promise<void> {
    this.calls.push({ mode: 'exclusive', tenantId });
  }
}
