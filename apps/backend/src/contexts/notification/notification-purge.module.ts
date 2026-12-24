import { Module } from '@nestjs/common';
import { NOTIFICATION_TENANT_ERASER } from './application/ports/notification-tenant-eraser.port';
import { PurgeNotificationTenantDataUseCase } from './application/use-cases/purge-notification-tenant-data.use-case';
import { TenantPurgeNotificationHandler } from './infrastructure/events/tenant-purge-notification.handler';
import { TypeOrmNotificationTenantEraserRepository } from './infrastructure/repositories/typeorm-notification-tenant-eraser.repository';

// The NOTIFICATION step of the tenant purge (UC-132, M27-S10). A module of its own, imported by
// `AppModule` only, like `StaffPurgeModule` and `LoyaltyPurgeModule`: its use case needs the
// global purge kit and Billing's failure recorder, and inside `NotificationModule` every test app that
// imports Notification would have to provide them too. The eraser reads and deletes through raw SQL on
// the active transaction, so it needs no entity of its own.
@Module({
  providers: [
    { provide: NOTIFICATION_TENANT_ERASER, useClass: TypeOrmNotificationTenantEraserRepository },
    PurgeNotificationTenantDataUseCase,
    TenantPurgeNotificationHandler,
  ],
})
export class NotificationPurgeModule {}
