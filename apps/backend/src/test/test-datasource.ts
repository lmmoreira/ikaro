import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { BookingEntity } from '../contexts/booking/infrastructure/entities/booking.entity';
import { BookingLineEntity } from '../contexts/booking/infrastructure/entities/booking-line.entity';
import { ScheduleClosureEntity } from '../contexts/booking/infrastructure/entities/schedule-closure.entity';
import { ScheduleOpeningEntity } from '../contexts/booking/infrastructure/entities/schedule-opening.entity';
import { ServiceEntity } from '../contexts/booking/infrastructure/entities/service.entity';
import {
  ServiceResourceRequirementEntity,
  ServiceResourceRequirementPoolEntity,
} from '../contexts/booking/infrastructure/entities/service-resource-requirement.entity';
import {
  ServiceLegEntity,
  ServiceLegResourceRequirementEntity,
  ServiceLegResourceRequirementPoolEntity,
} from '../contexts/booking/infrastructure/entities/service-leg.entity';
import { ServiceClassResourcePoolEntity } from '../contexts/booking/infrastructure/entities/service-class-resource-pool.entity';
import { ServiceBookingIntakeSchemaEntity } from '../contexts/booking/infrastructure/entities/service-booking-intake-schema.entity';
import { BookingAttendeeEntity } from '../contexts/booking/infrastructure/entities/booking-attendee.entity';
import { ResourceEntity } from '../contexts/booking/infrastructure/entities/resource.entity';
import { BookingLineResourceAssignmentEntity } from '../contexts/booking/infrastructure/entities/booking-line-resource-assignment.entity';
import { ResourceOccupancyEntity } from '../contexts/booking/infrastructure/entities/resource-occupancy.entity';
import { RecurringBookingScheduleEntity } from '../contexts/booking/infrastructure/entities/recurring-booking-schedule.entity';
import { RecurringBookingScheduleResourceAssignmentEntity } from '../contexts/booking/infrastructure/entities/recurring-booking-schedule-resource-assignment.entity';
import { FutureCommitmentExceptionEntity } from '../contexts/booking/infrastructure/entities/future-commitment-exception.entity';
import { AvailabilityAlertEntity } from '../contexts/booking/infrastructure/entities/availability-alert.entity';
import { AvailabilityAlertNotificationAttemptEntity } from '../contexts/booking/infrastructure/entities/availability-alert-notification-attempt.entity';
import { BookingStatusTransitionEntity } from '../contexts/booking/infrastructure/entities/booking-status-transition.entity';
import { CustomerEntity } from '../contexts/customer/infrastructure/entities/customer.entity';
import { BalanceExpiryLogEntity } from '../contexts/loyalty/infrastructure/entities/balance-expiry-log.entity';
import { ExpirySweepStateEntity } from '../contexts/loyalty/infrastructure/entities/expiry-sweep-state.entity';
import { LoyaltyBalanceEntity } from '../contexts/loyalty/infrastructure/entities/loyalty-balance.entity';
import { LoyaltyEntryEntity } from '../contexts/loyalty/infrastructure/entities/loyalty-entry.entity';
import { LoyaltyRedemptionEntity } from '../contexts/loyalty/infrastructure/entities/loyalty-redemption.entity';
import { NotificationLogEntity } from '../contexts/notification/infrastructure/entities/notification-log.entity';
import { FeaturePriceVersionEntity } from '../contexts/billing/infrastructure/entities/feature-price-version.entity';
import { FeaturePriceEntity } from '../contexts/billing/infrastructure/entities/feature-price.entity';
import { BillingAccountEntity } from '../contexts/billing/infrastructure/entities/billing-account.entity';
import { SignupRegistrationEntity } from '../contexts/billing/infrastructure/entities/signup-registration.entity';
import { OperatorAuditEntity } from '../contexts/billing/infrastructure/entities/operator-audit.entity';
import { ChargeLineEntity } from '../contexts/billing/infrastructure/entities/charge-line.entity';
import { ChargeEntity } from '../contexts/billing/infrastructure/entities/charge.entity';
import { ProviderEventEntity } from '../contexts/billing/infrastructure/entities/provider-event.entity';
import { ProviderHealthEntity } from '../contexts/billing/infrastructure/entities/provider-health.entity';
import { TenantPurgeJobEntity } from '../contexts/billing/infrastructure/entities/tenant-purge-job.entity';
import { TenantPurgeStepEntity } from '../contexts/billing/infrastructure/entities/tenant-purge-step.entity';
import { SubscriptionItemEntity } from '../contexts/billing/infrastructure/entities/subscription-item.entity';
import { SubscriptionEntity } from '../contexts/billing/infrastructure/entities/subscription.entity';
import { ChatbotMessageEntity } from '../contexts/platform/infrastructure/entities/chatbot-message.entity';
import { ChatbotProviderBalanceEntity } from '../contexts/platform/infrastructure/entities/chatbot-provider-balance.entity';
import { ChatbotSessionEntity } from '../contexts/platform/infrastructure/entities/chatbot-session.entity';
import { HotsiteConfigEntity } from '../contexts/platform/infrastructure/entities/hotsite-config.entity';
import { LeadFormAnswerEntity } from '../contexts/platform/infrastructure/entities/lead-form-answer.entity';
import { LeadFormConfigEntity } from '../contexts/platform/infrastructure/entities/lead-form-config.entity';
import { LeadFormSubmissionEntity } from '../contexts/platform/infrastructure/entities/lead-form-submission.entity';
import { TenantEntity } from '../contexts/platform/infrastructure/entities/tenant.entity';
import { StaffEntity } from '../contexts/staff/infrastructure/entities/staff.entity';
import { InboxRecordEntity } from '../shared/infrastructure/inbox/inbox-record.entity';
import { OutboxEventEntity } from '../shared/infrastructure/outbox/outbox-event.entity';

/**
 * Creates a DataSource for the current test file using the PostgreSQL container
 * started by jest globalSetup. Each integration spec should call this in beforeAll
 * and destroy the result in afterAll to avoid open-handle warnings.
 */
export async function createTestDataSource(): Promise<DataSource> {
  const url = process.env['TEST_DATABASE_URL'];
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Run integration tests via: pnpm --filter @ikaro/backend ' +
        'test:integration (or jest --selectProjects integration / integration-gcs)',
    );
  }

  const ds = new DataSource({
    type: 'postgres',
    url,
    entities: [
      TenantEntity,
      HotsiteConfigEntity,
      LeadFormConfigEntity,
      ServiceEntity,
      ServiceResourceRequirementEntity,
      ServiceResourceRequirementPoolEntity,
      ServiceLegEntity,
      ServiceLegResourceRequirementEntity,
      ServiceLegResourceRequirementPoolEntity,
      ServiceClassResourcePoolEntity,
      ServiceBookingIntakeSchemaEntity,
      BookingAttendeeEntity,
      ResourceEntity,
      BookingLineResourceAssignmentEntity,
      ResourceOccupancyEntity,
      RecurringBookingScheduleEntity,
      RecurringBookingScheduleResourceAssignmentEntity,
      FutureCommitmentExceptionEntity,
      AvailabilityAlertEntity,
      AvailabilityAlertNotificationAttemptEntity,
      BookingStatusTransitionEntity,
      ScheduleClosureEntity,
      ScheduleOpeningEntity,
      BookingEntity,
      BookingLineEntity,
      CustomerEntity,
      StaffEntity,
      NotificationLogEntity,
      LoyaltyEntryEntity,
      LoyaltyBalanceEntity,
      LoyaltyRedemptionEntity,
      BalanceExpiryLogEntity,
      ExpirySweepStateEntity,
      InboxRecordEntity,
      OutboxEventEntity,
      ChatbotSessionEntity,
      ChatbotMessageEntity,
      ChatbotProviderBalanceEntity,
      FeaturePriceEntity,
      FeaturePriceVersionEntity,
      SubscriptionEntity,
      SubscriptionItemEntity,
      BillingAccountEntity,
      SignupRegistrationEntity,
      OperatorAuditEntity,
      ChargeEntity,
      ChargeLineEntity,
      ProviderEventEntity,
      ProviderHealthEntity,
      TenantPurgeJobEntity,
      TenantPurgeStepEntity,
      LeadFormSubmissionEntity,
      LeadFormAnswerEntity,
    ],
    synchronize: false,
    migrationsRun: false,
  });

  await ds.initialize();
  return ds;
}
