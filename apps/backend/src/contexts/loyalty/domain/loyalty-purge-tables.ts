/**
 * Every table of the `loyalty` schema the tenant purge erases, in erase order (UC-132, M27-S09):
 * children before parents. `balance_expiry_log` references `loyalty_entries(id)` with no
 * `ON DELETE`, so it goes first and `loyalty_entries` only after it is empty. It is also the one
 * table without a `tenant_id` column: its rows belong to a tenant through their entry, so the
 * adapter reaches them with a join. The list is data so a new table is one entry here, and the
 * schema-completeness integration test fails until it is added.
 */
export const LOYALTY_PURGE_TABLES = [
  'balance_expiry_log',
  'loyalty_redemptions',
  'loyalty_entries',
  'loyalty_balances',
] as const;

export type LoyaltyPurgeTable = (typeof LOYALTY_PURGE_TABLES)[number];

/**
 * Tables of the `loyalty` schema the purge never touches. `expiry_sweep_state` is the expiry
 * sweep's single system-wide row: it has no tenant, and erasing it would reset every tenant's
 * watermark.
 */
export const LOYALTY_PURGE_KEPT_TABLES = ['expiry_sweep_state'] as const;
