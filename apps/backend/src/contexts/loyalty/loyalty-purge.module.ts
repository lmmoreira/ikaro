import { Module } from '@nestjs/common';
import { LOYALTY_TENANT_ERASER } from './application/ports/loyalty-tenant-eraser.port';
import { PurgeLoyaltyTenantDataUseCase } from './application/use-cases/purge-loyalty-tenant-data.use-case';
import { TenantPurgeLoyaltyHandler } from './infrastructure/events/tenant-purge-loyalty.handler';
import { TypeOrmLoyaltyTenantEraserRepository } from './infrastructure/repositories/typeorm-loyalty-tenant-eraser.repository';

// The LOYALTY step of the tenant purge (UC-132, M27-S09). A module of its own, imported by
// `AppModule` only, like `StaffPurgeModule` and `BookingPurgeModule`: its use case needs the
// global purge kit and Billing's failure recorder, and inside `LoyaltyModule` every test app that
// imports Loyalty would have to provide them too. The eraser reads and deletes through raw SQL on
// the active transaction, so it needs no entity of its own.
@Module({
  providers: [
    { provide: LOYALTY_TENANT_ERASER, useClass: TypeOrmLoyaltyTenantEraserRepository },
    PurgeLoyaltyTenantDataUseCase,
    TenantPurgeLoyaltyHandler,
  ],
})
export class LoyaltyPurgeModule {}
