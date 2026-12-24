import type { INotificationTenantEraser } from '../../../contexts/notification/application/ports/notification-tenant-eraser.port';
import type { NotificationPurgeTable } from '../../../contexts/notification/domain/notification-purge-tables';

/** Row counts per tenant and table: the purge only needs to know how many rows a batch removes. */
export class InMemoryNotificationTenantEraserRepository implements INotificationTenantEraser {
  private readonly rows = new Map<string, number>();

  /** Every `deleteBatch` call, in order (one entry per call, empty batches included). */
  readonly erasureLog: NotificationPurgeTable[] = [];

  /** Throws from the matching `deleteBatch` call, once, to prove a failure leaves the work resumable. */
  failOnce: { table: NotificationPurgeTable; error: Error } | null = null;

  /**
   * Runs after each `deleteBatch` with the number of rows that batch removed. A batch that removed
   * nothing is the one that ends a table's erase loop, so `deleted === 0` is the moment a row can
   * land "after the last batch" and only the verification pass can still see it.
   */
  afterBatch: ((table: NotificationPurgeTable, deleted: number) => void) | null = null;

  seed(tenantId: string, table: NotificationPurgeTable, count: number): void {
    this.rows.set(this.keyOf(tenantId, table), this.count(tenantId, table) + count);
  }

  count(tenantId: string, table: NotificationPurgeTable): number {
    return this.rows.get(this.keyOf(tenantId, table)) ?? 0;
  }

  async deleteBatch(
    tenantId: string,
    table: NotificationPurgeTable,
    limit: number,
  ): Promise<number> {
    this.erasureLog.push(table);
    if (this.failOnce?.table === table) {
      const { error } = this.failOnce;
      this.failOnce = null;
      throw error;
    }
    const deleted = Math.min(limit, this.count(tenantId, table));
    this.rows.set(this.keyOf(tenantId, table), this.count(tenantId, table) - deleted);
    this.afterBatch?.(table, deleted);
    return deleted;
  }

  async hasRows(tenantId: string, table: NotificationPurgeTable): Promise<boolean> {
    return this.count(tenantId, table) > 0;
  }

  private keyOf(tenantId: string, table: NotificationPurgeTable): string {
    return `${tenantId}:${table}`;
  }
}
