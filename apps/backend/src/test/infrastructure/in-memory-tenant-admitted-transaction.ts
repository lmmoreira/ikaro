import { TenantAdmittedTransaction } from '../../shared/application/services/tenant-admitted-transaction.service';
import type { ITenantAdmittedTransaction } from '../../shared/ports/tenant-admitted-transaction.port';
import { InMemoryTenantAccessPort } from './in-memory-tenant-access.port';
import { InMemoryTenantWriteLock } from './in-memory-tenant-write-lock';
import { InMemoryTransactionManager } from './in-memory-transaction-manager';

// The writer's transaction in a unit spec: the REAL runner over the in-memory twins, so a spec
// proves the lock-then-read order and the refusal, not a pass-through. A tenant nobody seeded is
// not purging; `access.seedPurging(tenantId)` makes the next `run` refuse.
export class InMemoryTenantAdmittedTransaction implements ITenantAdmittedTransaction {
  readonly lock = new InMemoryTenantWriteLock();
  private readonly runner: TenantAdmittedTransaction;

  constructor(
    readonly transactions: InMemoryTransactionManager = new InMemoryTransactionManager(),
    readonly access: InMemoryTenantAccessPort = new InMemoryTenantAccessPort(),
  ) {
    this.runner = new TenantAdmittedTransaction(this.transactions, this.lock, this.access);
  }

  // Delegates to the wrapped manager, so a spec that asserted on `InMemoryTransactionManager`
  // before the writer moved to the admitted runner keeps its state-based assertions.
  get runCallCount(): number {
    return this.transactions.runCallCount;
  }

  get isInTransaction(): boolean {
    return this.transactions.isInTransaction;
  }

  run<T>(tenantId: string, work: () => Promise<T>): Promise<T> {
    return this.runner.run(tenantId, work);
  }

  scheduleAfterCommit(callback: () => Promise<void> | void): Promise<void> {
    return this.runner.scheduleAfterCommit(callback);
  }
}
