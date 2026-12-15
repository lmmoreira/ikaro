import { Global, Module } from '@nestjs/common';
import { TenantAdmittedTransaction } from '../application/services/tenant-admitted-transaction.service';
import { TENANT_ADMITTED_TRANSACTION } from '../ports/tenant-admitted-transaction.port';
import { TenantWriteLockModule } from './tenant-write-lock.module';

// @Global like TransactionManagerModule: every context injects TENANT_ADMITTED_TRANSACTION without
// an import. It depends on TRANSACTION_MANAGER, TENANT_WRITE_LOCK_PORT and TENANT_ACCESS_PORT
// (BillingModule is @Global too); none of them depends back on it, so there is no DI cycle.
@Global()
@Module({
  imports: [TenantWriteLockModule],
  providers: [{ provide: TENANT_ADMITTED_TRANSACTION, useClass: TenantAdmittedTransaction }],
  exports: [TENANT_ADMITTED_TRANSACTION, TenantWriteLockModule],
})
export class TenantAdmissionModule {}
