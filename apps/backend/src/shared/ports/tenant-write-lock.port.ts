export const TENANT_WRITE_LOCK_PORT = Symbol('TenantWriteLockPort');

/**
 * P-W1, the tenant write admission lock (docs/LOCK_CATALOG.md, M27-S03c).
 *
 * One advisory key per tenant, taken in two modes. A tenant data writer takes it **shared**, so
 * writers never wait for each other; the purge request takes it **exclusive**, so it waits for the
 * writers in flight and every writer that arrives after it waits for its commit and then reads the
 * purge flag. Both calls must run inside an active `ITransactionManager.run()` block and throw
 * outside one; the lock is released on commit or rollback. A shared holder never upgrades.
 *
 * Writers do not call this port: they open their transaction through
 * `TENANT_ADMITTED_TRANSACTION`, which takes the lock first and reads the purge flag after it.
 */
export interface TenantWriteLockPort {
  /** Writer side: held together with other shared holders, blocked only by the exclusive one. */
  lockShared(tenantId: string): Promise<void>;

  /** Purge side: waits for every shared holder, blocks every new one until commit. */
  lockExclusive(tenantId: string): Promise<void>;
}
