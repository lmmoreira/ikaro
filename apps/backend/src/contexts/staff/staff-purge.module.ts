import { Module } from '@nestjs/common';
import { STAFF_TENANT_ERASER } from './application/ports/staff-tenant-eraser.port';
import { PurgeStaffTenantDataUseCase } from './application/use-cases/purge-staff-tenant-data.use-case';
import { TenantPurgeStaffHandler } from './infrastructure/events/tenant-purge-staff.handler';
import { TypeOrmStaffTenantEraserRepository } from './infrastructure/repositories/typeorm-staff-tenant-eraser.repository';

// The STAFF step of the tenant purge (UC-132, M27-S08). A module of its own, imported by
// `AppModule` only, like `BookingPurgeModule` and `PlatformPurgeModule`: its use case needs the
// global purge kit and Billing's failure recorder, and inside `StaffModule` every test app that
// imports Staff would have to provide them too. The eraser reads and deletes through raw SQL on
// the active transaction, so it needs no entity of its own.
@Module({
  providers: [
    { provide: STAFF_TENANT_ERASER, useClass: TypeOrmStaffTenantEraserRepository },
    PurgeStaffTenantDataUseCase,
    TenantPurgeStaffHandler,
  ],
})
export class StaffPurgeModule {}
