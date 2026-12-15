import { Inject, Injectable } from '@nestjs/common';
import {
  TenantAdmissionUnavailableError,
  TenantPurgingError,
} from '../../domain/tenant-admission.errors';
import type { ITenantAdmittedTransaction } from '../../ports/tenant-admitted-transaction.port';
import { TENANT_ACCESS_PORT, type TenantAccessPort } from '../../ports/tenant-access.port';
import {
  TENANT_WRITE_LOCK_PORT,
  type TenantWriteLockPort,
} from '../../ports/tenant-write-lock.port';
import {
  TRANSACTION_MANAGER,
  type ITransactionManager,
} from '../../ports/transaction-manager.port';

/**
 * The one place a tenant data writer takes P-W1 (docs/LOCK_CATALOG.md, M27-S03c). The lock is the
 * first lock of the transaction and the purge read is a fresh statement after it, so a purge
 * request that committed before the lock was granted is always seen, whatever any cache says.
 * A path that opens its transaction another way reopens the race and nothing fails; the
 * `tenant-write-admission` detector is what keeps the list of such paths closed.
 */
@Injectable()
export class TenantAdmittedTransaction implements ITenantAdmittedTransaction {
  constructor(
    @Inject(TRANSACTION_MANAGER) private readonly transactions: ITransactionManager,
    @Inject(TENANT_WRITE_LOCK_PORT) private readonly lock: TenantWriteLockPort,
    @Inject(TENANT_ACCESS_PORT) private readonly access: TenantAccessPort,
  ) {}

  run<T>(tenantId: string, work: () => Promise<T>): Promise<T> {
    return this.transactions.run(async () => {
      await this.lock.lockShared(tenantId);
      if (await this.readPurgeRequested(tenantId)) {
        throw new TenantPurgingError(tenantId);
      }
      return work();
    });
  }

  scheduleAfterCommit(callback: () => Promise<void> | void): Promise<void> {
    return this.transactions.scheduleAfterCommit(callback);
  }

  private async readPurgeRequested(tenantId: string): Promise<boolean> {
    try {
      return await this.access.isPurgeRequested(tenantId);
    } catch (error) {
      throw new TenantAdmissionUnavailableError(tenantId, error);
    }
  }
}
