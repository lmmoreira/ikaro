export const TENANT_STORAGE_OPERATION_REPOSITORY = Symbol('ITenantStorageOperationRepository');

export interface TenantStorageOperation {
  tenantId: string;
  id: string;
  storagePath: string;
  bucket: 'private' | 'public';
  /** RESERVED: path reserved, no placeholder generation recorded yet. READY: generation recorded. */
  status: 'RESERVED' | 'READY';
  generation: string | null;
  expiresAt: Date;
}

/**
 * The tenant's outstanding external storage work (M27-S03c): an upload reservation lives from the
 * moment its path is reserved under the tenant write fence until it is promoted or expires. Every
 * write runs inside an admitted transaction (it joins the ambient one), so a reservation is
 * recorded only for a tenant that is not being purged.
 */
export interface ITenantStorageOperationRepository {
  insertReserved(operation: Omit<TenantStorageOperation, 'status' | 'generation'>): Promise<void>;
  /** RESERVED -> READY with the placeholder's generation; false when the row is gone or not RESERVED. */
  markReady(tenantId: string, id: string, generation: string): Promise<boolean>;
  /** Removes the tenant's reservations that expired before `before`; returns how many. */
  deleteExpired(tenantId: string, before: Date): Promise<number>;
  /** Outstanding reservations: the STORAGE purge step waits for zero, or for their expiry. */
  countOutstanding(tenantId: string, now: Date): Promise<number>;
}
