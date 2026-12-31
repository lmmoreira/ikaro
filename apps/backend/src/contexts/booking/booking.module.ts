import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventBusModule } from '../../shared/infrastructure/event-bus/event-bus.module';
import { RequestModule } from '../../shared/request/request.module';
import { BookableUntilLockModule } from '../../shared/infrastructure/bookable-until-lock.module';
import { TransactionManagerModule } from '../../shared/infrastructure/transaction-manager.module';
import { StorageModule } from '../../shared/infrastructure/storage.module';
import { CustomerModule } from '../customer/customer.module';
import { PlatformSettingsModule } from '../platform/platform-settings.module';
import { StaffModule } from '../staff/staff.module';
import { GetBookingByIdUseCase } from './application/use-cases/get-booking-by-id.use-case';
import { GetServicesUseCase } from './application/use-cases/get-services.use-case';
import { RecordAvailabilityAlertOutcomeUseCase } from './application/use-cases/record-availability-alert-outcome.use-case';
import { BookingAttachmentsController } from './infrastructure/controllers/booking-attachments.controller';
import { BookingEntity } from './infrastructure/entities/booking.entity';
import { BookingLineEntity } from './infrastructure/entities/booking-line.entity';
import { ScheduleClosureEntity } from './infrastructure/entities/schedule-closure.entity';
import { ScheduleOpeningEntity } from './infrastructure/entities/schedule-opening.entity';
import { ServiceEntity } from './infrastructure/entities/service.entity';
import {
  ServiceResourceRequirementEntity,
  ServiceResourceRequirementPoolEntity,
} from './infrastructure/entities/service-resource-requirement.entity';
import {
  ServiceLegEntity,
  ServiceLegResourceRequirementEntity,
  ServiceLegResourceRequirementPoolEntity,
} from './infrastructure/entities/service-leg.entity';
import { ServiceClassResourcePoolEntity } from './infrastructure/entities/service-class-resource-pool.entity';
import { ServiceBookingIntakeSchemaEntity } from './infrastructure/entities/service-booking-intake-schema.entity';
import { BookingQuoteRevisionEntity } from './infrastructure/entities/booking-quote-revision.entity';
import { BookingStatusTransitionEntity } from './infrastructure/entities/booking-status-transition.entity';
import { RecurringBookingScheduleEntity } from './infrastructure/entities/recurring-booking-schedule.entity';
import { RecurringBookingScheduleResourceAssignmentEntity } from './infrastructure/entities/recurring-booking-schedule-resource-assignment.entity';
import { FutureCommitmentExceptionEntity } from './infrastructure/entities/future-commitment-exception.entity';
import { AvailabilityAlertEntity } from './infrastructure/entities/availability-alert.entity';
import { AvailabilityAlertNotificationAttemptEntity } from './infrastructure/entities/availability-alert-notification-attempt.entity';
import { BookingAttendeeEntity } from './infrastructure/entities/booking-attendee.entity';
import { ResourceEntity } from './infrastructure/entities/resource.entity';
import { BookingLineResourceAssignmentEntity } from './infrastructure/entities/booking-line-resource-assignment.entity';
import { ResourceOccupancyEntity } from './infrastructure/entities/resource-occupancy.entity';
import { BookingHotsiteGalleryController } from './infrastructure/controllers/booking-hotsite-gallery.controller';
import { BookingController } from './infrastructure/controllers/booking.controller';
import { BookingLifecycleController } from './infrastructure/controllers/booking-lifecycle.controller';
import { BookingCompletionController } from './infrastructure/controllers/booking-completion.controller';
import { CronBookingController } from './infrastructure/controllers/cron-booking.controller';
import { ResourceController } from './infrastructure/controllers/resource.controller';
import { RecurringBookingScheduleController } from './infrastructure/controllers/recurring-booking-schedule.controller';
import { SchedulingExceptionController } from './infrastructure/controllers/scheduling-exception.controller';
import { AvailabilityAlertController } from './infrastructure/controllers/availability-alert.controller';
import { ScheduleAvailabilityController } from './infrastructure/controllers/schedule-availability.controller';
import { ScheduleAvailabilitySummaryController } from './infrastructure/controllers/schedule-availability-summary.controller';
import { ScheduleDayGridController } from './infrastructure/controllers/schedule-day-grid.controller';
import { ScheduleClosureController } from './infrastructure/controllers/schedule-closure.controller';
import { ScheduleOpeningController } from './infrastructure/controllers/schedule-opening.controller';
import { ServiceController } from './infrastructure/controllers/service.controller';
import { ServicePublicController } from './infrastructure/controllers/service-public.controller';
import { ServicePublicPageController } from './infrastructure/controllers/service-public-page.controller';
import { SharedCacheModule } from '../../shared/infrastructure/cache/shared-cache.module';
import { bookingModuleProviders } from './booking.module-providers';
import { AuditLogModule } from '../../shared/infrastructure/audit-log/audit-log.module';

@Module({
  imports: [
    AuditLogModule,
    TypeOrmModule.forFeature([
      ServiceEntity,
      ServiceResourceRequirementEntity,
      ServiceResourceRequirementPoolEntity,
      ServiceLegEntity,
      ServiceLegResourceRequirementEntity,
      ServiceLegResourceRequirementPoolEntity,
      ServiceClassResourcePoolEntity,
      ServiceBookingIntakeSchemaEntity,
      BookingAttendeeEntity,
      ScheduleClosureEntity,
      ScheduleOpeningEntity,
      BookingEntity,
      BookingLineEntity,
      ResourceEntity,
      BookingLineResourceAssignmentEntity,
      ResourceOccupancyEntity,
      BookingQuoteRevisionEntity,
      BookingStatusTransitionEntity,
      RecurringBookingScheduleEntity,
      RecurringBookingScheduleResourceAssignmentEntity,
      FutureCommitmentExceptionEntity,
      AvailabilityAlertEntity,
      AvailabilityAlertNotificationAttemptEntity,
    ]),
    EventBusModule,
    RequestModule,
    TransactionManagerModule,
    BookableUntilLockModule,
    StorageModule,
    CustomerModule,
    PlatformSettingsModule,
    StaffModule,
    SharedCacheModule,
  ],
  controllers: [
    BookingAttachmentsController,
    BookingHotsiteGalleryController,
    BookingController,
    BookingLifecycleController,
    BookingCompletionController,
    ServiceController,
    ServicePublicController,
    ServicePublicPageController,
    ScheduleClosureController,
    ScheduleOpeningController,
    ScheduleAvailabilityController,
    ScheduleAvailabilitySummaryController,
    ScheduleDayGridController,
    ResourceController,
    CronBookingController,
    RecurringBookingScheduleController,
    SchedulingExceptionController,
    AvailabilityAlertController,
  ],
  providers: bookingModuleProviders,
  exports: [GetBookingByIdUseCase, GetServicesUseCase, RecordAvailabilityAlertOutcomeUseCase],
})
export class BookingModule {}
