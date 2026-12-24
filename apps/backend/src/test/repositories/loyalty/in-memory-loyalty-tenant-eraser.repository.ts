import type { ILoyaltyTenantEraser } from '../../../contexts/loyalty/application/ports/loyalty-tenant-eraser.port';
import type { LoyaltyPurgeTable } from '../../../contexts/loyalty/domain/loyalty-purge-tables';

/** Row counts per tenant and table: the purge only needs to know how many rows a batch removes. */
export class InMemoryLoyaltyTenantEraserRepository implements ILoyaltyTenantEraser {
  private readonly rows = new Map<string, number>();

  /** Every `deleteBatch` call, in order (one entry per call, empty batches included). */
  readonly erasureLog: LoyaltyPurgeTable[] = [];

  /** Throws from the matching `deleteBatch` call, once, to prove a failure leaves the work resumable. */
  failOnce: { table: LoyaltyPurgeTable; error: Error } | null = null;

  /** Throws from every matching `deleteBatch` call, to prove a retry is capped. */
  failAlways: { table: LoyaltyPurgeTable; error: Error } | null = null;

  /**
   * Runs after each `deleteBatch` with the number of rows that batch removed. A batch that removed
   * nothing is the one that ends a table's erase loop, so `deleted === 0` is the moment a row can
   * land "after the last batch" and only the verification pass can still see it.
   */
  afterBatch: ((table: LoyaltyPurgeTable, deleted: number) => void) | null = null;

  seed(tenantId: string, table: LoyaltyPurgeTable, count: number): void {
    this.rows.set(this.keyOf(tenantId, table), this.count(tenantId, table) + count);
  }

  count(tenantId: string, table: LoyaltyPurgeTable): number {
    return this.rows.get(this.keyOf(tenantId, table)) ?? 0;
  }

  async deleteBatch(tenantId: string, table: LoyaltyPurgeTable, limit: number): Promise<number> {
    this.erasureLog.push(table);
    if (this.failAlways?.table === table) throw this.failAlways.error;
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

  async hasRows(tenantId: string, table: LoyaltyPurgeTable): Promise<boolean> {
    return this.count(tenantId, table) > 0;
  }

  private keyOf(tenantId: string, table: LoyaltyPurgeTable): string {
    return `${tenantId}:${table}`;
  }
}
