import type { ICustomerTenantEraser } from '../../../contexts/customer/application/ports/customer-tenant-eraser.port';
import type { CustomerPurgeTable } from '../../../contexts/customer/domain/customer-purge-tables';

/** Row counts per tenant and table: the purge only needs to know how many rows a batch removes. */
export class InMemoryCustomerTenantEraserRepository implements ICustomerTenantEraser {
  private readonly rows = new Map<string, number>();

  /** Every `deleteBatch` call, in order (one entry per call, empty batches included). */
  readonly erasureLog: CustomerPurgeTable[] = [];

  /** Throws from the matching `deleteBatch` call, once, to prove a failure leaves the work resumable. */
  failOnce: { table: CustomerPurgeTable; error: Error } | null = null;

  /**
   * Runs after each `deleteBatch` with the number of rows that batch removed. A batch that removed
   * nothing is the one that ends a table's erase loop, so `deleted === 0` is the moment a row can
   * land "after the last batch" and only the verification pass can still see it.
   */
  afterBatch: ((table: CustomerPurgeTable, deleted: number) => void) | null = null;

  seed(tenantId: string, table: CustomerPurgeTable, count: number): void {
    this.rows.set(this.keyOf(tenantId, table), this.count(tenantId, table) + count);
  }

  count(tenantId: string, table: CustomerPurgeTable): number {
    return this.rows.get(this.keyOf(tenantId, table)) ?? 0;
  }

  async deleteBatch(tenantId: string, table: CustomerPurgeTable, limit: number): Promise<number> {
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

  async hasRows(tenantId: string, table: CustomerPurgeTable): Promise<boolean> {
    return this.count(tenantId, table) > 0;
  }

  private keyOf(tenantId: string, table: CustomerPurgeTable): string {
    return `${tenantId}:${table}`;
  }
}
