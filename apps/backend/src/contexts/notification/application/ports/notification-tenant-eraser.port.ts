import type { NotificationPurgeTable } from '../../domain/notification-purge-tables';

export const NOTIFICATION_TENANT_ERASER = Symbol('INotificationTenantEraser');

/**
 * Erases one tenant's rows of the `notification` schema for the tenant purge (UC-132, M27-S10). The use
 * case decides the order and the loop; this port only knows how to delete a bounded batch of one
 * table and whether a table still holds rows of the tenant.
 */
export interface INotificationTenantEraser {
  /**
   * Deletes at most `limit` of the tenant's rows from `table` and returns how many it deleted. It
   * joins the transaction the purge kit opened for the batch and never opens its own.
   */
  deleteBatch(tenantId: string, table: NotificationPurgeTable, limit: number): Promise<number>;

  /** Whether the tenant still has at least one row in `table` (a read, no lock). */
  hasRows(tenantId: string, table: NotificationPurgeTable): Promise<boolean>;
}
