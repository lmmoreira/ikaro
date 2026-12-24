import type { LoyaltyPurgeTable } from '../../domain/loyalty-purge-tables';

export const LOYALTY_TENANT_ERASER = Symbol('ILoyaltyTenantEraser');

/**
 * Erases one tenant's rows of the `loyalty` schema for the tenant purge (UC-132, M27-S09). The use
 * case decides the order and the loop; this port only knows how to delete a bounded batch of one
 * table and whether a table still holds rows of the tenant. How a table is tied to the tenant
 * (a `tenant_id` column, or a join for the expiry log) is the adapter's concern.
 */
export interface ILoyaltyTenantEraser {
  /**
   * Deletes at most `limit` of the tenant's rows from `table` and returns how many it deleted. It
   * joins the transaction the purge kit opened for the batch and never opens its own.
   */
  deleteBatch(tenantId: string, table: LoyaltyPurgeTable, limit: number): Promise<number>;

  /** Whether the tenant still has at least one row in `table` (a read, no lock). */
  hasRows(tenantId: string, table: LoyaltyPurgeTable): Promise<boolean>;
}
