import type { IBillingTenantEraser } from '../../../contexts/billing/application/ports/billing-tenant-eraser.port';
import type { BillingPurgeTable } from '../../../contexts/billing/domain/billing-purge-tables';

/** Pending-row counts per tenant and target: the purge only needs to know how many rows a batch changes. */
export class InMemoryBillingTenantEraserRepository implements IBillingTenantEraser {
  private readonly rows = new Map<string, number>();

  /** Every `eraseBatch` call, in order (one entry per call, empty batches included). */
  readonly erasureLog: BillingPurgeTable[] = [];

  /** Throws from the matching `eraseBatch` call, once, to prove a failure leaves the work resumable. */
  failOnce: { table: BillingPurgeTable; error: Error } | null = null;

  /**
   * Runs after each `eraseBatch` with the number of rows that batch changed. A batch that changed
   * nothing ends a target's loop, so `changed === 0` is the moment a row can land "after the last
   * batch" and only the verification pass can still see it.
   */
  afterBatch: ((table: BillingPurgeTable, changed: number) => void) | null = null;

  seed(tenantId: string, table: BillingPurgeTable, count: number): void {
    this.rows.set(this.keyOf(tenantId, table), this.pending(tenantId, table) + count);
  }

  pending(tenantId: string, table: BillingPurgeTable): number {
    return this.rows.get(this.keyOf(tenantId, table)) ?? 0;
  }

  async eraseBatch(tenantId: string, table: BillingPurgeTable, limit: number): Promise<number> {
    this.erasureLog.push(table);
    if (this.failOnce?.table === table) {
      const { error } = this.failOnce;
      this.failOnce = null;
      throw error;
    }
    const changed = Math.min(limit, this.pending(tenantId, table));
    this.rows.set(this.keyOf(tenantId, table), this.pending(tenantId, table) - changed);
    this.afterBatch?.(table, changed);
    return changed;
  }

  async hasPendingWork(tenantId: string, table: BillingPurgeTable): Promise<boolean> {
    return this.pending(tenantId, table) > 0;
  }

  private keyOf(tenantId: string, table: BillingPurgeTable): string {
    return `${tenantId}:${table}`;
  }
}
