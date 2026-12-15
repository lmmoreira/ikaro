export const TENANT_STORAGE_OPERATION_REPOSITORY = Symbol('ITenantStorageOperationRepository');

export interface TenantStorageOperation {
  tenantId: string;
  id: string;
  storagePath: string;
  bucket: 'private' | 'public';
  /**
   * RESERVED: path reserved, placeholder creation not yet confirmed (it may be in flight or lost to
   * a crash). READY: placeholder generation recorded, the signed PUT is live until `expiresAt`.
   * PROMOTING: the object is being copied to its permanent path (recorded under the write fence,
   * settled when the copy has returned).
   */
  status: 'RESERVED' | 'READY' | 'PROMOTING';
  generation: string | null;
  expiresAt: Date;
}

/**
 * The tenant's outstanding external storage work (M27-S03c), tracked to a definitive result. A row
 * is created under the tenant write fence (so a purging tenant never gets one) and is removed only
 * when its work has a result: a placeholder created or cleaned up, a copy returned. Time alone
 * never settles creation or promotion, because a call that is still in flight or lost to a crash
 * may yet create an object; the purge's STORAGE step resolves what is still pending.
 */
export interface ITenantStorageOperationRepository {
  insertReserved(operation: Omit<TenantStorageOperation, 'status' | 'generation'>): Promise<void>;
  /** RESERVED -> READY with the placeholder's generation; false when the row is gone or not RESERVED. */
  markReady(tenantId: string, id: string, generation: string): Promise<boolean>;
  /**
   * Records, under the fence, that these objects are about to be copied (READY -> PROMOTING, or a
   * new PROMOTING row for an upload that has no reservation, such as one signed before this
   * tracking existed). `generation` is the version the copy is pinned to.
   */
  beginPromotions(
    tenantId: string,
    promotions: ReadonlyArray<{ storagePath: string; generation: string }>,
    expiresAt: Date,
  ): Promise<void>;
  /** The work for this path has a definitive result: removes its row (any status). */
  settle(tenantId: string, storagePath: string): Promise<void>;
  /** Removes the tenant's READY reservations whose signed URL expired before `before`; returns how many. */
  deleteExpired(tenantId: string, before: Date): Promise<number>;
  /**
   * Outstanding work: every RESERVED and PROMOTING row whatever its age, plus READY rows whose
   * signed URL is still valid. The STORAGE purge step does not verify the prefixes until this is
   * zero or it has resolved what remains.
   */
  countOutstanding(tenantId: string, now: Date): Promise<number>;
}
