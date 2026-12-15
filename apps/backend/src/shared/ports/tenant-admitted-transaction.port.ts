export const TENANT_ADMITTED_TRANSACTION = Symbol('ITenantAdmittedTransaction');

/**
 * The one way a tenant data writer opens its transaction (M27-S03c, docs/LOCK_CATALOG.md P-W1).
 * `run` opens the transaction, takes the tenant write lock in shared mode as the first lock, reads
 * the purge flag fresh and uncached, and only then runs `work`. A tenant with a purge requested
 * gets `TenantPurgingError`; a purge read that failed gets `TenantAdmissionUnavailableError` and
 * nothing is written (fail closed).
 *
 * A writer that must still record after a purge is admitted (a payment fact, the purge's own work,
 * outbox and inbox rows) keeps `ITransactionManager` and is listed in the
 * `tenant-write-admission` registry of `architecture-policy.json`, with its reason.
 */
export interface ITenantAdmittedTransaction {
  run<T>(tenantId: string, work: () => Promise<T>): Promise<T>;
  scheduleAfterCommit(callback: () => Promise<void> | void): Promise<void>;
}
