import { Module } from '@nestjs/common';
import { CUSTOMER_TENANT_ERASER } from './application/ports/customer-tenant-eraser.port';
import { PurgeCustomerTenantDataUseCase } from './application/use-cases/purge-customer-tenant-data.use-case';
import { TenantPurgeCustomerHandler } from './infrastructure/events/tenant-purge-customer.handler';
import { TypeOrmCustomerTenantEraserRepository } from './infrastructure/repositories/typeorm-customer-tenant-eraser.repository';

// The CUSTOMER step of the tenant purge (UC-132, M27-S07). A module of its own, imported by
// `AppModule` only, like `BookingPurgeModule` and `PlatformPurgeModule`: its use case needs the
// global purge kit and Billing's failure recorder, and inside `CustomerModule` every test app that
// imports Customer would have to provide them too. The eraser reads and deletes through raw SQL on
// the active transaction, so it needs no entity of its own.
@Module({
  providers: [
    { provide: CUSTOMER_TENANT_ERASER, useClass: TypeOrmCustomerTenantEraserRepository },
    PurgeCustomerTenantDataUseCase,
    TenantPurgeCustomerHandler,
  ],
})
export class CustomerPurgeModule {}
