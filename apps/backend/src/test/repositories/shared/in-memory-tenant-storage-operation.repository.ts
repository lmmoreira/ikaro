import { uuidv7 } from '../../../shared/domain/uuid-v7';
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

  async beginPromotions(
    tenantId: string,
    promotions: ReadonlyArray<{ storagePath: string; generation: string }>,
    expiresAt: Date,
  ): Promise<void> {
    for (const { storagePath, generation } of promotions) {
      const existing = this.all.find(
        (row) => row.tenantId === tenantId && row.storagePath === storagePath,
      );
      const id = existing?.id ?? uuidv7();
      this.rows.set(this.key(tenantId, id), {
        tenantId,
        id,
        storagePath,
        bucket: 'private',
        status: 'PROMOTING',
        generation,
        expiresAt,
      });
    }
  }

  async settle(tenantId: string, storagePath: string): Promise<void> {
    for (const [key, row] of this.rows) {
      if (row.tenantId === tenantId && row.storagePath === storagePath) this.rows.delete(key);
    }
  }

  async deleteExpired(tenantId: string, before: Date): Promise<number> {
    let removed = 0;
    for (const [key, row] of this.rows) {
      if (row.tenantId === tenantId && row.status === 'READY' && row.expiresAt < before) {
        this.rows.delete(key);
        removed++;
      }
    }
    return removed;
  }

  async countOutstanding(tenantId: string, now: Date): Promise<number> {
    return this.all.filter(
      (row) => row.tenantId === tenantId && (row.status !== 'READY' || row.expiresAt >= now),
    ).length;
  }
}
