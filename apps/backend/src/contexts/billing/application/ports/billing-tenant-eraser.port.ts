import type { BillingPurgeTable } from '../../domain/billing-purge-tables';

export const BILLING_TENANT_ERASER = Symbol('IBillingTenantEraser');

/**
 * Erases or anonymises one tenant's rows of the `billing` schema for the tenant purge (UC-132,
 * M27-S12). The use case decides the order and the loop; this port only knows how to process a
 * bounded batch of one target and whether the target still has rows that need it. It exposes no
 * method that could delete a fiscal row (`subscriptions`, `charges`, `charge_lines`, the purge
 * job and its steps, an audit row itself).
 */
export interface IBillingTenantEraser {
  /**
   * Processes at most `limit` of the tenant's rows of `table` that still need it (a delete for
   * `signup_registrations`, an in-place anonymisation for the others) and returns how many rows
   * it changed. A row already processed is never selected again, so a rerun returns 0. It joins
   * the transaction the purge kit opened for the batch and never opens its own.
   */
  eraseBatch(tenantId: string, table: BillingPurgeTable, limit: number): Promise<number>;

  /** Whether the tenant still has at least one row in `table` that needs erasing (a read, no lock). */
  hasPendingWork(tenantId: string, table: BillingPurgeTable): Promise<boolean>;
}
