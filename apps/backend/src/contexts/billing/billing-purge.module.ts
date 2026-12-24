import { Module } from '@nestjs/common';
import { SystemSleeper } from '../../shared/infrastructure/clock/system-sleeper.adapter';
import { SLEEPER } from '../../shared/ports/sleeper.port';
import { BILLING_TENANT_ERASER } from './application/ports/billing-tenant-eraser.port';
import { PurgeProviderChargeSettler } from './application/services/purge-provider-charge-settler.service';
import { PurgeBillingTenantDataUseCase } from './application/use-cases/purge-billing-tenant-data.use-case';
import { PurgeProviderTenantDataUseCase } from './application/use-cases/purge-provider-tenant-data.use-case';
import { TenantPurgeBillingHandler } from './infrastructure/events/tenant-purge-billing.handler';
import { TenantPurgeProviderHandler } from './infrastructure/events/tenant-purge-provider.handler';
import { TypeOrmBillingTenantEraserRepository } from './infrastructure/repositories/typeorm-billing-tenant-eraser.repository';

// The BILLING (M27-S12) and PROVIDER (M27-S11) steps of the tenant purge (UC-132). A module of its own, imported by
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
    // The PROVIDER step (M27-S11): its use case needs the cancellation and resolver services and the
    // charge and subscription repositories `BillingModule` provides globally, and a sleeper for its backoff.
    { provide: SLEEPER, useClass: SystemSleeper },
    PurgeProviderChargeSettler,
    PurgeProviderTenantDataUseCase,
    TenantPurgeProviderHandler,
  ],
})
export class BillingPurgeModule {}
