import type {
  ITenantStorageOperationRepository,
  TenantStorageOperation,
} from '../../../shared/ports/tenant-storage-operation-repository.port';

export class InMemoryTenantStorageOperationRepository implements ITenantStorageOperationRepository {
  private readonly rows = new Map<string, TenantStorageOperation>();

  get all(): TenantStorageOperation[] {
    return [...this.rows.values()];
  }

  private key(tenantId: string, id: string): string {
    return `${tenantId}:${id}`;
  }

  async insertReserved(
    operation: Omit<TenantStorageOperation, 'status' | 'generation'>,
  ): Promise<void> {
    for (const row of this.rows.values()) {
      if (row.tenantId === operation.tenantId && row.storagePath === operation.storagePath) {
        throw new Error(`Storage path already reserved: ${operation.storagePath}`);
      }
    }
    this.rows.set(this.key(operation.tenantId, operation.id), {
      ...operation,
      status: 'RESERVED',
      generation: null,
    });
  }

  async markReady(tenantId: string, id: string, generation: string): Promise<boolean> {
    const row = this.rows.get(this.key(tenantId, id));
    if (!row || row.status !== 'RESERVED') return false;
    this.rows.set(this.key(tenantId, id), { ...row, status: 'READY', generation });
    return true;
  }

  async deleteExpired(tenantId: string, before: Date): Promise<number> {
    let removed = 0;
    for (const [key, row] of this.rows) {
      if (row.tenantId === tenantId && row.expiresAt < before) {
        this.rows.delete(key);
        removed++;
      }
    }
    return removed;
  }

  async countOutstanding(tenantId: string, now: Date): Promise<number> {
    return this.all.filter((row) => row.tenantId === tenantId && row.expiresAt >= now).length;
  }
}
