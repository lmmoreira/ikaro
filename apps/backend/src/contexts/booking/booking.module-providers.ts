import { Provider } from '@nestjs/common';
import { TenantJobRunner } from '../../shared/application/jobs/tenant-job-runner';
import { BOOKING_AVAILABILITY_PORT } from './application/ports/booking-availability.port';
import { TENANT_LOCK_PORT } from './application/ports/tenant-lock.port';
import { BOOKING_REPOSITORY } from './application/ports/booking-repository.port';
import { BOOKING_CUSTOMER_PORT } from './application/ports/booking-customer.port';
import { BOOKING_PLATFORM_PORT } from './application/ports/booking-platform.port';
import { BOOKING_STAFF_PORT } from './application/ports/booking-staff.port';
import { RESOURCE_REPOSITORY } from './application/ports/resource-repository.port';
import { RESOURCE_OCCUPANCY_REPOSITORY } from './application/ports/resource-occupancy-repository.port';
import { SCHEDULE_CLOSURE_REPOSITORY } from './application/ports/schedule-closure-repository.port';
import { SCHEDULE_OPENING_REPOSITORY } from './application/ports/schedule-opening-repository.port';
import { SERVICE_REPOSITORY } from './application/ports/service-repository.port';
import { SERVICE_INTAKE_SCHEMA_REPOSITORY } from './application/ports/service-intake-schema-repository.port';
import { BOOKING_QUOTE_REVISION_REPOSITORY } from './application/ports/booking-quote-revision-repository.port';
import { BOOKING_STATUS_TRANSITION_REPOSITORY } from './application/ports/booking-status-transition-repository.port';
import { RECURRING_BOOKING_SCHEDULE_REPOSITORY } from './application/ports/recurring-booking-schedule-repository.port';
import { AVAILABILITY_ALERT_REPOSITORY } from './application/ports/availability-alert-repository.port';
import { FUTURE_COMMITMENT_EXCEPTION_REPOSITORY } from './application/ports/future-commitment-exception-repository.port';
import { RaiseFutureCommitmentExceptionsForResourceService } from './application/services/raise-future-commitment-exceptions-for-resource.service';
import { ListFutureCommitmentExceptionsUseCase } from './application/use-cases/list-future-commitment-exceptions.use-case';
import { CountFutureCommitmentExceptionsUseCase } from './application/use-cases/count-future-commitment-exceptions.use-case';
import { ResolveFutureCommitmentExceptionsUseCase } from './application/use-cases/resolve-future-commitment-exceptions.use-case';
import { DismissFutureCommitmentExceptionsUseCase } from './application/use-cases/dismiss-future-commitment-exceptions.use-case';
import { TypeOrmFutureCommitmentExceptionRepository } from './infrastructure/repositories/typeorm-future-commitment-exception.repository';
import { AdminScheduleReminderJob } from './application/jobs/admin-schedule-reminder.job';
import { BookingReminderJob } from './application/jobs/booking-reminder.job';
import { ExpireBookingHoldsJob } from './application/jobs/expire-booking-holds.job';
import { ExpireRecurringBookingScheduleApprovalsJob } from './application/jobs/expire-recurring-schedule-approvals.job';
import { RecurringScheduleRenewalReminderJob } from './application/jobs/recurring-schedule-renewal-reminder.job';
import { ExpireAvailabilityAlertsJob } from './application/jobs/expire-availability-alerts.job';
import { ResourceOccupancyRetentionPurgeJob } from './application/jobs/resource-occupancy-retention-purge.job';
import { BookingReminderTriggerHandler } from './infrastructure/events/booking-reminder-trigger.handler';
import { ExpireBookingHoldsTriggerHandler } from './infrastructure/events/expire-booking-holds-trigger.handler';
import { ExpireRecurringScheduleApprovalsTriggerHandler } from './infrastructure/events/expire-recurring-schedule-approvals-trigger.handler';
import { RecurringScheduleRenewalReminderTriggerHandler } from './infrastructure/events/recurring-schedule-renewal-reminder-trigger.handler';
import { ExpireAvailabilityAlertsTriggerHandler } from './infrastructure/events/expire-availability-alerts-trigger.handler';
import { availabilityAlertMatchingProviders } from './availability-alert-matching.module-providers';
import { AdminScheduleReminderTriggerHandler } from './infrastructure/events/admin-schedule-reminder-trigger.handler';
import { ResourceOccupancyRetentionPurgeTriggerHandler } from './infrastructure/events/resource-occupancy-retention-purge-trigger.handler';
import { StaffDeactivatedHandler } from './infrastructure/events/staff-deactivated.handler';
import { TenantProvisionedBookingHandler } from './infrastructure/events/tenant-provisioned.handler';
import { SubscriptionSuspendedTenantUnavailableHandler } from './infrastructure/events/subscription-suspended-tenant-unavailable.handler';
import { RaiseTenantUnavailableNoticesUseCase } from './application/use-cases/raise-tenant-unavailable-notices.use-case';
import { CreateTenantLocationResourceUseCase } from './application/use-cases/create-tenant-location-resource.use-case';
import { CloseScheduleUseCase } from './application/use-cases/close-schedule.use-case';
import { ActivateServiceUseCase } from './application/use-cases/activate-service.use-case';
import { CreateResourceUseCase } from './application/use-cases/create-resource.use-case';
import { GetResourceByIdUseCase } from './application/use-cases/get-resource-by-id.use-case';
import { UpdateResourceUseCase } from './application/use-cases/update-resource.use-case';
import { StaffWrapValidationService } from './application/services/staff-wrap-validation.service';
import { DeactivateResourceUseCase } from './application/use-cases/deactivate-resource.use-case';
import { ReactivateResourceUseCase } from './application/use-cases/reactivate-resource.use-case';
import { ListResourcesUseCase } from './application/use-cases/list-resources.use-case';
import { CascadeStaffDeactivationUseCase } from './application/use-cases/cascade-staff-deactivation.use-case';
import { CreateServiceUseCase } from './application/use-cases/create-service.use-case';
import { RequestAuthenticatedBookingUseCase } from './application/use-cases/request-authenticated-booking.use-case';
import { CreateBookingByStaffUseCase } from './application/use-cases/create-booking-by-staff.use-case';
import { RequestBookingUseCase } from './application/use-cases/request-booking.use-case';
import { DeactivateServiceUseCase } from './application/use-cases/deactivate-service.use-case';
import { GetAvailabilityUseCase } from './application/use-cases/get-availability.use-case';
import { GetAvailabilitySummaryUseCase } from './application/use-cases/get-availability-summary.use-case';
import { GetScheduleDayGridUseCase } from './application/use-cases/get-schedule-day-grid.use-case';
import { GetServiceByIdUseCase } from './application/use-cases/get-service-by-id.use-case';
import { ListClosuresUseCase } from './application/use-cases/list-closures.use-case';
import { ListOpeningsUseCase } from './application/use-cases/list-openings.use-case';
import { GetServicesUseCase } from './application/use-cases/get-services.use-case';
import { OpenScheduleUseCase } from './application/use-cases/open-schedule.use-case';
import { RemoveClosureUseCase } from './application/use-cases/remove-closure.use-case';
import { RemoveScheduleOpeningUseCase } from './application/use-cases/remove-schedule-opening.use-case';
import { UpdateServiceUseCase } from './application/use-cases/update-service.use-case';
import { serviceConfigProviders } from './service-config.module-providers';
import { ListServiceResourceOptionsUseCase } from './application/use-cases/list-service-resource-options.use-case';
import { QuoteServiceDurationUseCase } from './application/use-cases/quote-service-duration.use-case';
import { ApproveBookingUseCase } from './application/use-cases/approve-booking.use-case';
import { RejectBookingUseCase } from './application/use-cases/reject-booking.use-case';
import { RequestMoreInfoUseCase } from './application/use-cases/request-more-info.use-case';
import { SubmitBookingInfoUseCase } from './application/use-cases/submit-booking-info.use-case';
import { SubmitGuestBookingInfoUseCase } from './application/use-cases/submit-guest-booking-info.use-case';
import { ListBookingsUseCase } from './application/use-cases/list-bookings.use-case';
import { CancelBookingAsCustomerUseCase } from './application/use-cases/cancel-booking-as-customer.use-case';
import { CancelBookingAsAdminUseCase } from './application/use-cases/cancel-booking-as-admin.use-case';
import { RescheduleBookingUseCase } from './application/use-cases/reschedule-booking.use-case';
import { RescheduleBookingAsCustomerUseCase } from './application/use-cases/reschedule-booking-as-customer.use-case';
import { CompleteBookingUseCase } from './application/use-cases/complete-booking.use-case';
import { MarkBookingNoShowUseCase } from './application/use-cases/mark-booking-no-show.use-case';
import { CorrectBookingNoShowUseCase } from './application/use-cases/correct-booking-no-show.use-case';
import { GenerateAttachmentSignedUrlUseCase } from './application/use-cases/generate-attachment-signed-url.use-case';
import { GetBookingByIdUseCase } from './application/use-cases/get-booking-by-id.use-case';
import { RequestRecurringBookingScheduleUseCase } from './application/use-cases/request-recurring-booking-schedule.use-case';
import { EndRecurringBookingScheduleUseCase } from './application/use-cases/end-recurring-booking-schedule.use-case';
import { ApproveRecurringBookingScheduleUseCase } from './application/use-cases/approve-recurring-booking-schedule.use-case';
import { RejectRecurringBookingScheduleUseCase } from './application/use-cases/reject-recurring-booking-schedule.use-case';
import { ListRecurringBookingSchedulesUseCase } from './application/use-cases/list-recurring-booking-schedules.use-case';
import { GetRecurringBookingScheduleUseCase } from './application/use-cases/get-recurring-booking-schedule.use-case';
import { GetAvailabilityAlertUseCase } from './application/use-cases/get-availability-alert.use-case';
import { CreateAvailabilityAlertUseCase } from './application/use-cases/create-availability-alert.use-case';
import { ListAvailabilityAlertsUseCase } from './application/use-cases/list-availability-alerts.use-case';
import { UpdateAvailabilityAlertUseCase } from './application/use-cases/update-availability-alert.use-case';
import { CancelAvailabilityAlertUseCase } from './application/use-cases/cancel-availability-alert.use-case';
import { RecordAvailabilityAlertOutcomeUseCase } from './application/use-cases/record-availability-alert-outcome.use-case';
import { BookingSlotConflictService } from './application/services/booking-slot-conflict.service';
import { BookableUntilGuard } from './application/services/bookable-until.guard';
import { AvailabilityAlertResultAssembler } from './application/services/availability-alert-result.assembler';
import { BookingQuoteService } from './application/services/booking-quote.service';
import { RecurringScheduleRenewalService } from './application/services/recurring-schedule-renewal.service';
import { BookingIntakeValidationService } from './application/services/booking-intake-validation.service';
import { FeatureBookingPhotoUseCase } from './application/use-cases/feature-booking-photo.use-case';
import { PhotoExistenceService } from './application/services/photo-existence.service';
import { BookingCustomerAdapter } from './infrastructure/cross-context/booking-customer.adapter';
import { BookingStaffAdapter } from './infrastructure/cross-context/booking-staff.adapter';
import { BookingPlatformAdapter } from './infrastructure/cross-context/booking-platform.adapter';
import { TypeOrmBookingAvailabilityAdapter } from './infrastructure/cross-context/typeorm-booking-availability.adapter';
import { TypeOrmBookingRepository } from './infrastructure/repositories/typeorm-booking.repository';
import { TypeOrmScheduleClosureRepository } from './infrastructure/repositories/typeorm-schedule-closure.repository';
import { TypeOrmScheduleOpeningRepository } from './infrastructure/repositories/typeorm-schedule-opening.repository';
import { TypeOrmTenantLockAdapter } from './infrastructure/repositories/typeorm-tenant-lock.adapter';
import { TypeOrmResourceRepository } from './infrastructure/repositories/typeorm-resource.repository';
import { TypeOrmResourceOccupancyRepository } from './infrastructure/repositories/typeorm-resource-occupancy.repository';
import { CachingServiceRepository } from './infrastructure/repositories/caching-service.repository';
import { TypeOrmServiceRepository } from './infrastructure/repositories/typeorm-service.repository';
import { TypeOrmServiceIntakeSchemaRepository } from './infrastructure/repositories/typeorm-service-intake-schema.repository';
import { TypeOrmBookingQuoteRevisionRepository } from './infrastructure/repositories/typeorm-booking-quote-revision.repository';
import { TypeOrmBookingStatusTransitionRepository } from './infrastructure/repositories/typeorm-booking-status-transition.repository';
import { TypeOrmRecurringBookingScheduleRepository } from './infrastructure/repositories/typeorm-recurring-booking-schedule.repository';
import { TypeOrmAvailabilityAlertRepository } from './infrastructure/repositories/typeorm-availability-alert.repository';
import { AvailabilityService } from './domain/services/availability.service';
import { BookingAuditLogHandler } from './infrastructure/events/booking-audit-log.handler';

// Split out of booking.module.ts to stay under docs/CODE_STANDARDS.md's file-length limit — a
// plain data array, no logic, so the split carries no behavioral risk (mirrors the *.types.ts
// split precedent used elsewhere in this context).
export const bookingModuleProviders: Provider[] = [
  TypeOrmServiceRepository,
  { provide: SERVICE_REPOSITORY, useClass: CachingServiceRepository },
  { provide: SERVICE_INTAKE_SCHEMA_REPOSITORY, useClass: TypeOrmServiceIntakeSchemaRepository },
  {
    provide: BOOKING_QUOTE_REVISION_REPOSITORY,
    useClass: TypeOrmBookingQuoteRevisionRepository,
  },
  {
    provide: BOOKING_STATUS_TRANSITION_REPOSITORY,
    useClass: TypeOrmBookingStatusTransitionRepository,
  },
  {
    provide: RECURRING_BOOKING_SCHEDULE_REPOSITORY,
    useClass: TypeOrmRecurringBookingScheduleRepository,
  },
  { provide: AVAILABILITY_ALERT_REPOSITORY, useClass: TypeOrmAvailabilityAlertRepository },
  {
    provide: FUTURE_COMMITMENT_EXCEPTION_REPOSITORY,
    useClass: TypeOrmFutureCommitmentExceptionRepository,
  },
  { provide: SCHEDULE_CLOSURE_REPOSITORY, useClass: TypeOrmScheduleClosureRepository },
  { provide: SCHEDULE_OPENING_REPOSITORY, useClass: TypeOrmScheduleOpeningRepository },
  { provide: RESOURCE_REPOSITORY, useClass: TypeOrmResourceRepository },
  { provide: RESOURCE_OCCUPANCY_REPOSITORY, useClass: TypeOrmResourceOccupancyRepository },
  { provide: BOOKING_PLATFORM_PORT, useClass: BookingPlatformAdapter },
  { provide: BOOKING_AVAILABILITY_PORT, useClass: TypeOrmBookingAvailabilityAdapter },
  { provide: TENANT_LOCK_PORT, useClass: TypeOrmTenantLockAdapter },
  { provide: BOOKING_REPOSITORY, useClass: TypeOrmBookingRepository },
  { provide: BOOKING_CUSTOMER_PORT, useClass: BookingCustomerAdapter },
  { provide: BOOKING_STAFF_PORT, useClass: BookingStaffAdapter },
  AvailabilityService,
  TenantJobRunner,
  BookingReminderJob,
  ExpireBookingHoldsJob,
  ExpireRecurringBookingScheduleApprovalsJob,
  RecurringScheduleRenewalReminderJob,
  ExpireAvailabilityAlertsJob,
  AdminScheduleReminderJob,
  ResourceOccupancyRetentionPurgeJob,
  BookingReminderTriggerHandler,
  ExpireBookingHoldsTriggerHandler,
  ExpireRecurringScheduleApprovalsTriggerHandler,
  RecurringScheduleRenewalReminderTriggerHandler,
  ExpireAvailabilityAlertsTriggerHandler,
  AdminScheduleReminderTriggerHandler,
  ResourceOccupancyRetentionPurgeTriggerHandler,
  BookingSlotConflictService,
  BookableUntilGuard,
  BookingQuoteService,
  AvailabilityAlertResultAssembler,
  RecurringScheduleRenewalService,
  BookingIntakeValidationService,
  PhotoExistenceService,
  ActivateServiceUseCase,
  CreateServiceUseCase,
  RequestBookingUseCase,
  RequestAuthenticatedBookingUseCase,
  CreateBookingByStaffUseCase,
  GetServicesUseCase,
  GetServiceByIdUseCase,
  GetBookingByIdUseCase,
  UpdateServiceUseCase,
  ...serviceConfigProviders,
  ListServiceResourceOptionsUseCase,
  QuoteServiceDurationUseCase,
  DeactivateServiceUseCase,
  CloseScheduleUseCase,
  RemoveClosureUseCase,
  ListClosuresUseCase,
  OpenScheduleUseCase,
  RemoveScheduleOpeningUseCase,
  ListOpeningsUseCase,
  GetAvailabilityUseCase,
  GetAvailabilitySummaryUseCase,
  GetScheduleDayGridUseCase,
  ApproveBookingUseCase,
  RejectBookingUseCase,
  RequestMoreInfoUseCase,
  SubmitBookingInfoUseCase,
  SubmitGuestBookingInfoUseCase,
  ListBookingsUseCase,
  CancelBookingAsCustomerUseCase,
  CancelBookingAsAdminUseCase,
  RescheduleBookingUseCase,
  RescheduleBookingAsCustomerUseCase,
  CompleteBookingUseCase,
  MarkBookingNoShowUseCase,
  CorrectBookingNoShowUseCase,
  GenerateAttachmentSignedUrlUseCase,
  FeatureBookingPhotoUseCase,
  CreateResourceUseCase,
  GetResourceByIdUseCase,
  UpdateResourceUseCase,
  StaffWrapValidationService,
  DeactivateResourceUseCase,
  ReactivateResourceUseCase,
  ListResourcesUseCase,
  CascadeStaffDeactivationUseCase,
  StaffDeactivatedHandler,
  CreateTenantLocationResourceUseCase,
  TenantProvisionedBookingHandler,
  RaiseTenantUnavailableNoticesUseCase,
  SubscriptionSuspendedTenantUnavailableHandler,
  RequestRecurringBookingScheduleUseCase,
  EndRecurringBookingScheduleUseCase,
  ApproveRecurringBookingScheduleUseCase,
  RejectRecurringBookingScheduleUseCase,
  ListRecurringBookingSchedulesUseCase,
  GetRecurringBookingScheduleUseCase,
  CreateAvailabilityAlertUseCase,
  ListAvailabilityAlertsUseCase,
  GetAvailabilityAlertUseCase,
  UpdateAvailabilityAlertUseCase,
  CancelAvailabilityAlertUseCase,
  RecordAvailabilityAlertOutcomeUseCase,
  ...availabilityAlertMatchingProviders,
  RaiseFutureCommitmentExceptionsForResourceService,
  ListFutureCommitmentExceptionsUseCase,
  CountFutureCommitmentExceptionsUseCase,
  ResolveFutureCommitmentExceptionsUseCase,
  DismissFutureCommitmentExceptionsUseCase,
  BookingAuditLogHandler,
];
