import { Module } from '@nestjs/common';
import { BILLING_TENANT_ERASER } from './application/ports/billing-tenant-eraser.port';
import { PurgeBillingTenantDataUseCase } from './application/use-cases/purge-billing-tenant-data.use-case';
import { TenantPurgeBillingHandler } from './infrastructure/events/tenant-purge-billing.handler';
import { TypeOrmBillingTenantEraserRepository } from './infrastructure/repositories/typeorm-billing-tenant-eraser.repository';

// The BILLING step of the tenant purge (UC-132, M27-S12). A module of its own, imported by
// `AppModule` only, like `NotificationPurgeModule` and `PlatformPurgeModule`: its use case needs
// the global purge kit, and inside `BillingModule` every test app that imports Billing would have
// to provide it too. The failure recorder the handler needs is the one `BillingModule` already
// provides globally. The eraser changes rows through raw SQL on the active transaction, so it
// needs no entity of its own.
@Module({
  providers: [
    { provide: BILLING_TENANT_ERASER, useClass: TypeOrmBillingTenantEraserRepository },
    PurgeBillingTenantDataUseCase,
    TenantPurgeBillingHandler,
  ],
})
export class BillingPurgeModule {}
