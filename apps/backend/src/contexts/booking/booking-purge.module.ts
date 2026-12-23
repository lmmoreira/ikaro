import { Module } from '@nestjs/common';
import { BOOKING_TENANT_ERASER } from './application/ports/booking-tenant-eraser.port';
import { PurgeBookingTenantDataUseCase } from './application/use-cases/purge-booking-tenant-data.use-case';
import { TenantPurgeBookingHandler } from './infrastructure/events/tenant-purge-booking.handler';
import { TypeOrmBookingTenantEraserRepository } from './infrastructure/repositories/typeorm-booking-tenant-eraser.repository';

// The BOOKING step of the tenant purge (UC-132, M27-S06). A module of its own, imported by
// `AppModule` only, like `PlatformPurgeModule`: its use case needs the global purge kit and
// Billing's failure recorder, and inside `BookingModule` every test app that imports Booking would
// have to provide them too. The eraser reads and deletes through raw SQL on the active transaction,
// so it needs no entity of its own.
@Module({
  providers: [
    { provide: BOOKING_TENANT_ERASER, useClass: TypeOrmBookingTenantEraserRepository },
    PurgeBookingTenantDataUseCase,
    TenantPurgeBookingHandler,
  ],
})
export class BookingPurgeModule {}
