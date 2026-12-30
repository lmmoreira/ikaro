import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { GenericContainer, Wait } from 'testcontainers';
import { Storage } from '@google-cloud/storage';
import { readFileSync } from 'fs';
import { AddressInfo, createServer } from 'node:net';
import { join } from 'path';
import 'reflect-metadata';
import { assertHeavyLockOwned } from '../../../../scripts/heavy-lock-guard.cjs';
import { DataSource } from 'typeorm';
import { BookingLineEntity } from '../contexts/booking/infrastructure/entities/booking-line.entity';
import { BookingEntity } from '../contexts/booking/infrastructure/entities/booking.entity';
import { ResourceEntity } from '../contexts/booking/infrastructure/entities/resource.entity';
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
import { BookingQuoteRevisionEntity } from '../contexts/booking/infrastructure/entities/booking-quote-revision.entity';
import { BookingStatusTransitionEntity } from '../contexts/booking/infrastructure/entities/booking-status-transition.entity';
import { RecurringBookingScheduleEntity } from '../contexts/booking/infrastructure/entities/recurring-booking-schedule.entity';
import { RecurringBookingScheduleResourceAssignmentEntity } from '../contexts/booking/infrastructure/entities/recurring-booking-schedule-resource-assignment.entity';
import { FutureCommitmentExceptionEntity } from '../contexts/booking/infrastructure/entities/future-commitment-exception.entity';
import { AvailabilityAlertEntity } from '../contexts/booking/infrastructure/entities/availability-alert.entity';
import { AvailabilityAlertNotificationAttemptEntity } from '../contexts/booking/infrastructure/entities/availability-alert-notification-attempt.entity';
import { BookingAttendeeEntity } from '../contexts/booking/infrastructure/entities/booking-attendee.entity';
import { BookingLineResourceAssignmentEntity } from '../contexts/booking/infrastructure/entities/booking-line-resource-assignment.entity';
import { ResourceOccupancyEntity } from '../contexts/booking/infrastructure/entities/resource-occupancy.entity';
import { CreateBookingServices1748000000011 } from '../contexts/booking/infrastructure/migrations/1748000000011-CreateBookingServices';
import { CreateBookingScheduleClosures1748000000012 } from '../contexts/booking/infrastructure/migrations/1748000000012-CreateBookingScheduleClosures';
import { CreateBookingScheduleOpenings1748000000013 } from '../contexts/booking/infrastructure/migrations/1748000000013-CreateBookingScheduleOpenings';
import { CreateBookingBookings1748000000014 } from '../contexts/booking/infrastructure/migrations/1748000000014-CreateBookingBookings';
import { CreateBookingResources1748500000007 } from '../contexts/booking/infrastructure/migrations/1748500000007-CreateBookingResources';
import { BackfillLocationResources1748500000008 } from '../contexts/booking/infrastructure/migrations/1748500000008-BackfillLocationResources';
import { AddResourceIdToScheduleClosuresAndOpenings1748500000009 } from '../contexts/booking/infrastructure/migrations/1748500000009-AddResourceIdToScheduleClosuresAndOpenings';
import { AddServiceResourceRequirementsAndLegs1748500000010 } from '../contexts/booking/infrastructure/migrations/1748500000010-AddServiceResourceRequirementsAndLegs';
import { AddServiceBookingPolicyAndIntakeSchema1748500000011 } from '../contexts/booking/infrastructure/migrations/1748500000011-AddServiceBookingPolicyAndIntakeSchema';
import { CreateResourceOccupancy1748500000012 } from '../contexts/booking/infrastructure/migrations/1748500000012-CreateResourceOccupancy';
import { BackfillResourceOccupancy1748500000013 } from '../contexts/booking/infrastructure/migrations/1748500000013-BackfillResourceOccupancy';
import { DropTenantWideExclusion1748500000014 } from '../contexts/booking/infrastructure/migrations/1748500000014-DropTenantWideExclusion';
import { AddEndsAtIndexToResourceOccupancy1748500000015 } from '../contexts/booking/infrastructure/migrations/1748500000015-AddEndsAtIndexToResourceOccupancy';
import { CreateBookingQuoteRevisions1748500000016 } from '../contexts/booking/infrastructure/migrations/1748500000016-CreateBookingQuoteRevisions';
import { CreateRecurringBookingSchedules1748500000017 } from '../contexts/booking/infrastructure/migrations/1748500000017-CreateRecurringBookingSchedules';
import { RequireRecurringBookingScheduleEndsOn1748500000018 } from '../contexts/booking/infrastructure/migrations/1748500000018-RequireRecurringBookingScheduleEndsOn';
import { RemoveRecurringBookingSchedulePausedStatus1748500000019 } from '../contexts/booking/infrastructure/migrations/1748500000019-RemoveRecurringBookingSchedulePausedStatus';
import { CreateFutureCommitmentExceptions1748500000020 } from '../contexts/booking/infrastructure/migrations/1748500000020-CreateFutureCommitmentExceptions';
import { DropRecurringBookingScheduleExceptions1748500000021 } from '../contexts/booking/infrastructure/migrations/1748500000021-DropRecurringBookingScheduleExceptions';
import { AddEndedToRecurringBookingScheduleStatus1748500000022 } from '../contexts/booking/infrastructure/migrations/1748500000022-AddEndedToRecurringBookingScheduleStatus';
import { CreateBookingStatusTransitions1748500000023 } from '../contexts/booking/infrastructure/migrations/1748500000023-CreateBookingStatusTransitions';
import { BackfillLeggedServiceDurationToSpan1748500000024 } from '../contexts/booking/infrastructure/migrations/1748500000024-BackfillLeggedServiceDurationToSpan';
import { AddGapToResourceOccupancy1748500000025 } from '../contexts/booking/infrastructure/migrations/1748500000025-AddGapToResourceOccupancy';
import { CreateAvailabilityAlerts1748500000026 } from '../contexts/booking/infrastructure/migrations/1748500000026-CreateAvailabilityAlerts';
import { WidenBookingStatusTransitionReasonToText1748500000027 } from '../contexts/booking/infrastructure/migrations/1748500000027-WidenBookingStatusTransitionReasonToText';
import { AddStaffCancelledToRecurringBookingScheduleCancellationReason1748500000028 } from '../contexts/booking/infrastructure/migrations/1748500000028-AddStaffCancelledToRecurringBookingScheduleCancellationReason';
import { AddRecurringScheduleTemplates1748500000029 } from '../contexts/notification/infrastructure/migrations/1748500000029-AddRecurringScheduleTemplates';
import { AddAvailabilityAlertAttemptTracking1748500000030 } from '../contexts/booking/infrastructure/migrations/1748500000030-AddAvailabilityAlertAttemptTracking';
import { AddAvailabilityAlertMatchedTemplate1748500000031 } from '../contexts/notification/infrastructure/migrations/1748500000031-AddAvailabilityAlertMatchedTemplate';
import { AddBookingNoShowCustomerTemplate1748500000032 } from '../contexts/notification/infrastructure/migrations/1748500000032-AddBookingNoShowCustomerTemplate';
import { AddBookingCreatedByStaffId1748500000033 } from '../contexts/booking/infrastructure/migrations/1748500000033-AddBookingCreatedByStaffId';
import { AddRecurringScheduleRenewalDueTemplate1748500000034 } from '../contexts/notification/infrastructure/migrations/1748500000034-AddRecurringScheduleRenewalDueTemplate';
import { AddFutureCommitmentWorklistTemplates1748500000035 } from '../contexts/notification/infrastructure/migrations/1748500000035-AddFutureCommitmentWorklistTemplates';
import { AddBookingApprovalExpiredCustomerTemplate1748500000036 } from '../contexts/notification/infrastructure/migrations/1748500000036-AddBookingApprovalExpiredCustomerTemplate';
import { AddResourceOccupancyHoldExpiryIndex1748500000037 } from '../contexts/booking/infrastructure/migrations/1748500000037-AddResourceOccupancyHoldExpiryIndex';
import { AddServicePublicPage1748500000038 } from '../contexts/booking/infrastructure/migrations/1748500000038-AddServicePublicPage';
import { CreateBillingSchema1748500000039 } from '../contexts/billing/infrastructure/migrations/1748500000039-CreateBillingSchema';
import { SeedFeaturePrices1748500000040 } from '../contexts/billing/infrastructure/migrations/1748500000040-SeedFeaturePrices';
import { BackfillExemptSubscriptions1748500000041 } from '../contexts/billing/infrastructure/migrations/1748500000041-BackfillExemptSubscriptions';
import { AllowEinTaxIdType1748500000042 } from '../contexts/billing/infrastructure/migrations/1748500000042-AllowEinTaxIdType';
import { AddExemptToSignupRegistrations1748500000043 } from '../contexts/billing/infrastructure/migrations/1748500000043-AddExemptToSignupRegistrations';
import { AddTenantUnavailableCustomerTemplate1748500000044 } from '../contexts/notification/infrastructure/migrations/1748500000044-AddTenantUnavailableCustomerTemplate';
import { FeaturePriceVersionEntity } from '../contexts/billing/infrastructure/entities/feature-price-version.entity';
import { FeaturePriceEntity } from '../contexts/billing/infrastructure/entities/feature-price.entity';
import { BillingAccountEntity } from '../contexts/billing/infrastructure/entities/billing-account.entity';
import { SignupRegistrationEntity } from '../contexts/billing/infrastructure/entities/signup-registration.entity';
import { OperatorAuditEntity } from '../contexts/billing/infrastructure/entities/operator-audit.entity';
import { ChargeLineEntity } from '../contexts/billing/infrastructure/entities/charge-line.entity';
import { ChargeEntity } from '../contexts/billing/infrastructure/entities/charge.entity';
import { ProviderEventEntity } from '../contexts/billing/infrastructure/entities/provider-event.entity';
import { ProviderHealthEntity } from '../contexts/billing/infrastructure/entities/provider-health.entity';
import { SubscriptionItemEntity } from '../contexts/billing/infrastructure/entities/subscription-item.entity';
import { SubscriptionEntity } from '../contexts/billing/infrastructure/entities/subscription.entity';
import { TenantPurgeJobEntity } from '../contexts/billing/infrastructure/entities/tenant-purge-job.entity';
import { TenantPurgeStepEntity } from '../contexts/billing/infrastructure/entities/tenant-purge-step.entity';
import { CustomerEntity } from '../contexts/customer/infrastructure/entities/customer.entity';
import { CreateCustomerCustomers1716600000001 } from '../contexts/customer/infrastructure/migrations/1716600000001-CreateCustomerCustomers';
import { AddCustomerTenantOAuthUniqueConstraint1748000000002 } from '../contexts/customer/infrastructure/migrations/1748000000002-AddCustomerTenantOAuthUniqueConstraint';
import { BalanceExpiryLogEntity } from '../contexts/loyalty/infrastructure/entities/balance-expiry-log.entity';
import { ExpirySweepStateEntity } from '../contexts/loyalty/infrastructure/entities/expiry-sweep-state.entity';
import { LoyaltyBalanceEntity } from '../contexts/loyalty/infrastructure/entities/loyalty-balance.entity';
import { LoyaltyEntryEntity } from '../contexts/loyalty/infrastructure/entities/loyalty-entry.entity';
import { LoyaltyRedemptionEntity } from '../contexts/loyalty/infrastructure/entities/loyalty-redemption.entity';
import { CreateLoyaltyLoyaltyEntries1748000000016 } from '../contexts/loyalty/infrastructure/migrations/1748000000016-CreateLoyaltyLoyaltyEntries';
import { CreateLoyaltyBalancesRedemptionsExpiryLog1748000000017 } from '../contexts/loyalty/infrastructure/migrations/1748000000017-CreateLoyaltyBalancesRedemptionsExpiryLog';
import { AddLoyaltyRedemptionPointsPerCurrencyUnit1748400000003 } from '../contexts/loyalty/infrastructure/migrations/1748400000003-AddLoyaltyRedemptionPointsPerCurrencyUnit';
import { AddLoyaltyExpirySweepStateAndEntriesExpiresAtIndex1748500000045 } from '../contexts/loyalty/infrastructure/migrations/1748500000045-AddLoyaltyExpirySweepStateAndEntriesExpiresAtIndex';
import { AddTenantsCreatedAtIndex1748500000047 } from '../contexts/platform/infrastructure/migrations/1748500000047-AddTenantsCreatedAtIndex';
import { AddHealthReadFailuresToProviderHealth1748500000048 } from '../contexts/billing/infrastructure/migrations/1748500000048-AddHealthReadFailuresToProviderHealth';
import { AddWebhookReenabledAtToProviderHealth1748500000049 } from '../contexts/billing/infrastructure/migrations/1748500000049-AddWebhookReenabledAtToProviderHealth';
import { SeedBillingTemplates1748500000050 } from '../contexts/notification/infrastructure/migrations/1748500000050-SeedBillingTemplates';
import { AddAmbiguousCreationIndex1748500000051 } from '../contexts/billing/infrastructure/migrations/1748500000051-AddAmbiguousCreationIndex';
import { AddOperatorAuditOccurredAtIndex1748500000052 } from '../contexts/billing/infrastructure/migrations/1748500000052-AddOperatorAuditOccurredAtIndex';
import { AddPurgeRequestedAtToSubscriptions1748500000053 } from '../contexts/billing/infrastructure/migrations/1748500000053-AddPurgeRequestedAtToSubscriptions';
import { AddChargeVersion1748500000046 } from '../contexts/billing/infrastructure/migrations/1748500000046-AddChargeVersion';
import { NotificationLogEntity } from '../contexts/notification/infrastructure/entities/notification-log.entity';
import { NotificationTemplateEntity } from '../contexts/notification/infrastructure/entities/notification-template.entity';
import { CreateNotificationLogs1748000000010 } from '../contexts/notification/infrastructure/migrations/1748000000010-CreateNotificationLogs';
import { CreateNotificationTemplates1748100000010 } from '../contexts/notification/infrastructure/migrations/1748100000010-CreateNotificationTemplates';
import { AlterNotificationLogs1748200000010 } from '../contexts/notification/infrastructure/migrations/1748200000010-AlterNotificationLogs';
import { AddNotificationLogUniqueConstraint1748300000010 } from '../contexts/notification/infrastructure/migrations/1748300000010-AddNotificationLogUniqueConstraint';
import { ChatbotMessageEntity } from '../contexts/platform/infrastructure/entities/chatbot-message.entity';
import { ChatbotProviderBalanceEntity } from '../contexts/platform/infrastructure/entities/chatbot-provider-balance.entity';
import { ChatbotSessionEntity } from '../contexts/platform/infrastructure/entities/chatbot-session.entity';
import { HotsiteConfigEntity } from '../contexts/platform/infrastructure/entities/hotsite-config.entity';
import { LeadFormAnswerEntity } from '../contexts/platform/infrastructure/entities/lead-form-answer.entity';
import { LeadFormConfigEntity } from '../contexts/platform/infrastructure/entities/lead-form-config.entity';
import { LeadFormSubmissionEntity } from '../contexts/platform/infrastructure/entities/lead-form-submission.entity';
import { TenantEntity } from '../contexts/platform/infrastructure/entities/tenant.entity';
import { BootstrapSchemas1700000000000 } from '../contexts/platform/infrastructure/migrations/1700000000000-BootstrapSchemas';
import { CreatePlatformTenants1716500000001 } from '../contexts/platform/infrastructure/migrations/1716500000001-CreatePlatformTenants';
import { CreatePlatformHotsiteConfigs1716500000002 } from '../contexts/platform/infrastructure/migrations/1716500000002-CreatePlatformHotsiteConfigs';
import { AddSeoToHotsiteConfigs1748400000001 } from '../contexts/platform/infrastructure/migrations/1748400000001-AddSeoToHotsiteConfigs';
import { AddVersionToHotsiteConfigs1748400000009 } from '../contexts/platform/infrastructure/migrations/1748400000009-AddVersionToHotsiteConfigs';
import { CreateChatbotTables1748400000010 } from '../contexts/platform/infrastructure/migrations/1748400000010-CreateChatbotTables';
import { AddCostUsdToChatbotMessages1748400000011 } from '../contexts/platform/infrastructure/migrations/1748400000011-AddCostUsdToChatbotMessages';
import { AddHealthColumnsToChatbotProviderBalance1748400000012 } from '../contexts/platform/infrastructure/migrations/1748400000012-AddHealthColumnsToChatbotProviderBalance';
import { AddStartedAtIndexToChatbotSessions1748400000013 } from '../contexts/platform/infrastructure/migrations/1748400000013-AddStartedAtIndexToChatbotSessions';
import { CreateLeadFormSubmissions1748400000014 } from '../contexts/platform/infrastructure/migrations/1748400000014-CreateLeadFormSubmissions';
import { CreatePlatformLeadFormConfigs1748500000002 } from '../contexts/platform/infrastructure/migrations/1748500000002-CreatePlatformLeadFormConfigs';
import { AddExpiresAtIndexToLeadFormSubmissions1748500000003 } from '../contexts/platform/infrastructure/migrations/1748500000003-AddExpiresAtIndexToLeadFormSubmissions';
import { CreateLeadFormSubmissionQuestionRefs1748500000004 } from '../contexts/platform/infrastructure/migrations/1748500000004-CreateLeadFormSubmissionQuestionRefs';
import { AddVersionToLeadFormConfigs1748500000005 } from '../contexts/platform/infrastructure/migrations/1748500000005-AddVersionToLeadFormConfigs';
import { CreateLeadFormAnswers1748500000006 } from '../contexts/platform/infrastructure/migrations/1748500000006-CreateLeadFormAnswers';
import { StaffEntity } from '../contexts/staff/infrastructure/entities/staff.entity';
import { CreateStaffStaff1716600000002 } from '../contexts/staff/infrastructure/migrations/1716600000002-CreateStaffStaff';
import { AddNameToStaff1716600000003 } from '../contexts/staff/infrastructure/migrations/1716600000003-AddNameToStaff';
import { AddUniqueEmailPerTenant1716600000004 } from '../contexts/staff/infrastructure/migrations/1716600000004-AddUniqueEmailPerTenant';
import { AddInvitedByDeactivatedByToStaff1748000000001 } from '../contexts/staff/infrastructure/migrations/1748000000001-AddInvitedByDeactivatedByToStaff';
import { InboxRecordEntity } from '../shared/infrastructure/inbox/inbox-record.entity';
import { TenantPurgeWorkEntity } from '../shared/infrastructure/purge/tenant-purge-work.entity';
import { AddRequirementIdentityColumns1748500000055 } from '../contexts/booking/infrastructure/migrations/1748500000055-AddRequirementIdentityColumns';
import { KeyAssignmentsAndRequirementsById1748500000056 } from '../contexts/booking/infrastructure/migrations/1748500000056-KeyAssignmentsAndRequirementsById';
import { KeyRecurringAssignmentsByRequirement1748500000057 } from '../contexts/booking/infrastructure/migrations/1748500000057-KeyRecurringAssignmentsByRequirement';
import { RemoveDeactivateTenantAuditAction1748500000058 } from '../contexts/billing/infrastructure/migrations/1748500000058-RemoveDeactivateTenantAuditAction';
import { AddRetryPurgeAuditAction1748500000060 } from '../contexts/billing/infrastructure/migrations/1748500000060-AddRetryPurgeAuditAction';
import { DropTenantsIsActive1748500000059 } from '../contexts/platform/infrastructure/migrations/1748500000059-DropTenantsIsActive';
import { AddSelfDiscardSuspensionReason1748500000062 } from '../contexts/billing/infrastructure/migrations/1748500000062-AddSelfDiscardSuspensionReason';
import { DropPurgeWarning30SentAt1748500000063 } from '../contexts/billing/infrastructure/migrations/1748500000063-DropPurgeWarning30SentAt';
import { DropPurgeWorkNextDueAt1748500000061 } from '../shared/infrastructure/migrations/1748500000061-DropPurgeWorkNextDueAt';
import { CreateSharedTenantPurgeWork1748500000054 } from '../shared/infrastructure/migrations/1748500000054-CreateSharedTenantPurgeWork';
import { OutboxEventEntity } from '../shared/infrastructure/outbox/outbox-event.entity';
import { AddSharedSchema1748400000005 } from '../shared/infrastructure/migrations/1748400000005-AddSharedSchema';
import { CreateSharedOutbox1748400000006 } from '../shared/infrastructure/migrations/1748400000006-CreateSharedOutbox';
import { CreateSharedInbox1748400000007 } from '../shared/infrastructure/migrations/1748400000007-CreateSharedInbox';
import { GrantRelayReadAccess1748400000008 } from '../shared/infrastructure/migrations/1748400000008-GrantRelayReadAccess';
import { AddOutboxLease1748500000001 } from '../shared/infrastructure/migrations/1748500000001-AddOutboxLease';

export default async function globalSetup(): Promise<void> {
  assertHeavyLockOwned();
  const pgContainer = await new PostgreSqlContainer('postgres:17-alpine').start();

  process.env['TEST_DATABASE_URL'] = pgContainer.getConnectionUri();
  process.env['FRONTEND_URL'] = 'http://localhost:3000';
  process.env['JWT_SECRET'] ??= 'integration-test-jwt-secret-64-chars-xxxxxxxxxxxxxxxxxxxxxxxxxxx';
  // M19-S06 — IApplicationConfig.getOrThrow() reads process.env directly; it never sees a Zod
  // schema .default() unless something copies validated values back into process.env
  // (docs/CI_TRAPS.md's ConfigService.getOrThrow() trap). This test harness's ConfigModule.forRoot()
  // doesn't wire `validate` (adding it would also require DB_USER/DB_PASSWORD/DB_NAME, which this
  // harness never sets — it connects via TEST_DATABASE_URL directly), so these need the same
  // explicit-literal treatment as FRONTEND_URL/JWT_SECRET above, mirroring env.validation.ts's
  // real defaults.
  process.env['CHATBOT_GLOBAL_DAILY_SPEND_LIMIT_USD'] ??= '1';
  process.env['CHATBOT_MIN_PROVIDER_BALANCE_USD'] ??= '2';
  process.env['CHATBOT_PROVIDER_HEALTH_COOLDOWN_MINUTES'] ??= '5';

  (globalThis as Record<string, unknown>)['__TC_PG_CONTAINER__'] = pgContainer;

  const ds = new DataSource({
    type: 'postgres',
    url: pgContainer.getConnectionUri(),
    entities: [
      TenantEntity,
      HotsiteConfigEntity,
      LeadFormConfigEntity,
      ServiceEntity,
      ScheduleClosureEntity,
      ScheduleOpeningEntity,
      BookingEntity,
      BookingLineEntity,
      CustomerEntity,
      StaffEntity,
      NotificationLogEntity,
      NotificationTemplateEntity,
      LoyaltyEntryEntity,
      LoyaltyBalanceEntity,
      LoyaltyRedemptionEntity,
      BalanceExpiryLogEntity,
      ExpirySweepStateEntity,
      InboxRecordEntity,
      TenantPurgeWorkEntity,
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
      TenantPurgeJobEntity,
      TenantPurgeStepEntity,
      ChargeEntity,
      ChargeLineEntity,
      ProviderEventEntity,
      ProviderHealthEntity,
      LeadFormSubmissionEntity,
      LeadFormAnswerEntity,
      ResourceEntity,
      ServiceResourceRequirementEntity,
      ServiceResourceRequirementPoolEntity,
      ServiceLegEntity,
      ServiceLegResourceRequirementEntity,
      ServiceLegResourceRequirementPoolEntity,
      ServiceClassResourcePoolEntity,
      ServiceBookingIntakeSchemaEntity,
      BookingAttendeeEntity,
      BookingLineResourceAssignmentEntity,
      ResourceOccupancyEntity,
      BookingQuoteRevisionEntity,
      BookingStatusTransitionEntity,
      RecurringBookingScheduleEntity,
      RecurringBookingScheduleResourceAssignmentEntity,
      FutureCommitmentExceptionEntity,
      AvailabilityAlertEntity,
      AvailabilityAlertNotificationAttemptEntity,
    ],
    migrations: [
      BootstrapSchemas1700000000000,
      AddSharedSchema1748400000005,
      CreateSharedOutbox1748400000006,
      CreateSharedInbox1748400000007,
      GrantRelayReadAccess1748400000008,
      AddOutboxLease1748500000001,
      CreatePlatformTenants1716500000001,
      CreatePlatformHotsiteConfigs1716500000002,
      CreateCustomerCustomers1716600000001,
      AddCustomerTenantOAuthUniqueConstraint1748000000002,
      CreateStaffStaff1716600000002,
      AddNameToStaff1716600000003,
      AddUniqueEmailPerTenant1716600000004,
      AddInvitedByDeactivatedByToStaff1748000000001,
      CreateNotificationLogs1748000000010,
      CreateNotificationTemplates1748100000010,
      AlterNotificationLogs1748200000010,
      AddNotificationLogUniqueConstraint1748300000010,
      CreateBookingServices1748000000011,
      CreateBookingScheduleClosures1748000000012,
      CreateBookingScheduleOpenings1748000000013,
      CreateBookingBookings1748000000014,
      CreateLoyaltyLoyaltyEntries1748000000016,
      CreateLoyaltyBalancesRedemptionsExpiryLog1748000000017,
      AddLoyaltyRedemptionPointsPerCurrencyUnit1748400000003,
      AddSeoToHotsiteConfigs1748400000001,
      AddVersionToHotsiteConfigs1748400000009,
      CreateChatbotTables1748400000010,
      AddCostUsdToChatbotMessages1748400000011,
      AddHealthColumnsToChatbotProviderBalance1748400000012,
      AddStartedAtIndexToChatbotSessions1748400000013,
      CreateLeadFormSubmissions1748400000014,
      CreatePlatformLeadFormConfigs1748500000002,
      AddExpiresAtIndexToLeadFormSubmissions1748500000003,
      CreateLeadFormSubmissionQuestionRefs1748500000004,
      AddVersionToLeadFormConfigs1748500000005,
      CreateLeadFormAnswers1748500000006,
      CreateBookingResources1748500000007,
      BackfillLocationResources1748500000008,
      AddResourceIdToScheduleClosuresAndOpenings1748500000009,
      AddServiceResourceRequirementsAndLegs1748500000010,
      AddServiceBookingPolicyAndIntakeSchema1748500000011,
      CreateResourceOccupancy1748500000012,
      BackfillResourceOccupancy1748500000013,
      DropTenantWideExclusion1748500000014,
      AddEndsAtIndexToResourceOccupancy1748500000015,
      CreateBookingQuoteRevisions1748500000016,
      CreateRecurringBookingSchedules1748500000017,
      RequireRecurringBookingScheduleEndsOn1748500000018,
      RemoveRecurringBookingSchedulePausedStatus1748500000019,
      CreateFutureCommitmentExceptions1748500000020,
      DropRecurringBookingScheduleExceptions1748500000021,
      AddEndedToRecurringBookingScheduleStatus1748500000022,
      CreateBookingStatusTransitions1748500000023,
      BackfillLeggedServiceDurationToSpan1748500000024,
      AddGapToResourceOccupancy1748500000025,
      CreateAvailabilityAlerts1748500000026,
      WidenBookingStatusTransitionReasonToText1748500000027,
      AddStaffCancelledToRecurringBookingScheduleCancellationReason1748500000028,
      AddRecurringScheduleTemplates1748500000029,
      AddAvailabilityAlertAttemptTracking1748500000030,
      AddAvailabilityAlertMatchedTemplate1748500000031,
      AddBookingNoShowCustomerTemplate1748500000032,
      AddBookingCreatedByStaffId1748500000033,
      AddRecurringScheduleRenewalDueTemplate1748500000034,
      AddFutureCommitmentWorklistTemplates1748500000035,
      AddBookingApprovalExpiredCustomerTemplate1748500000036,
      AddResourceOccupancyHoldExpiryIndex1748500000037,
      AddServicePublicPage1748500000038,
      CreateBillingSchema1748500000039,
      SeedFeaturePrices1748500000040,
      BackfillExemptSubscriptions1748500000041,
      AllowEinTaxIdType1748500000042,
      AddExemptToSignupRegistrations1748500000043,
      AddTenantUnavailableCustomerTemplate1748500000044,
      AddLoyaltyExpirySweepStateAndEntriesExpiresAtIndex1748500000045,
      AddChargeVersion1748500000046,
      AddTenantsCreatedAtIndex1748500000047,
      AddHealthReadFailuresToProviderHealth1748500000048,
      AddWebhookReenabledAtToProviderHealth1748500000049,
      SeedBillingTemplates1748500000050,
      AddAmbiguousCreationIndex1748500000051,
      AddOperatorAuditOccurredAtIndex1748500000052,
      AddPurgeRequestedAtToSubscriptions1748500000053,
      CreateSharedTenantPurgeWork1748500000054,
      AddRequirementIdentityColumns1748500000055,
      KeyAssignmentsAndRequirementsById1748500000056,
      KeyRecurringAssignmentsByRequirement1748500000057,
      RemoveDeactivateTenantAuditAction1748500000058,
      DropTenantsIsActive1748500000059,
      AddRetryPurgeAuditAction1748500000060,
      DropPurgeWorkNextDueAt1748500000061,
      AddSelfDiscardSuspensionReason1748500000062,
      DropPurgeWarning30SentAt1748500000063,
    ],
    synchronize: false,
    migrationsRun: false,
  });

  // Run docker/init-db.sh inside the container — same script used by docker-compose
  // and production CI. The container already has bash + psql and the POSTGRES_USER /
  // POSTGRES_DB env vars set; the script falls back to safe defaults for passwords.
  const initScript = readFileSync(join(__dirname, '../../../../docker/init-db.sh'), 'utf8');
  const { exitCode, output } = await pgContainer.exec(['bash', '-c', initScript]);
  if (exitCode !== 0) {
    throw new Error(`docker/init-db.sh failed (exit ${exitCode}):\n${output}`);
  }

  await ds.initialize();
  await ds.runMigrations();
  await ds.destroy();

  await startGcsEmulator();
}

// Real fake-gcs-server (same image as docker/docker-compose.yml), for the small set of
// integration specs that need to exercise the actual GcsSignedUrlAdapter — real V4 signed URLs,
// real cross-bucket copy, real delete — instead of the InMemoryStorageService double every other
// integration spec uses. See docs/API_CONTRACTS.md.
//
// The port is chosen here and not by Testcontainers: fake-gcs-server's V4 signed URLs are only valid
// against the exact `-public-host`/`-external-url` the server was started with, which must be known
// before `withCommand()`. It is a free port, not a fixed one, so two runs can each start their own
// emulator (`IKARO_LOCK_SLOTS` above 1) beside a developer's `pnpm infra:up` stack.
async function findFreePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject).listen(0, resolve);
  });
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

async function startGcsEmulator(): Promise<void> {
  const port = await findFreePort();
  const container = await new GenericContainer('fsouza/fake-gcs-server:latest')
    .withCommand([
      '-scheme',
      'http',
      '-port',
      '4443',
      '-backend',
      'memory',
      '-public-host',
      `localhost:${port}`,
      '-external-url',
      `http://localhost:${port}`,
    ])
    .withExposedPorts({ container: 4443, host: port })
    .withWaitStrategy(Wait.forHttp('/_internal/healthcheck', 4443).forStatusCode(200))
    .start();

  (globalThis as Record<string, unknown>)['__TC_GCS_CONTAINER__'] = container;

  const apiEndpoint = `http://localhost:${port}`;
  process.env['GCS_EMULATOR_HOST'] = apiEndpoint;
  process.env['GCS_BUCKET_NAME'] = 'ikaro-local';
  process.env['GCS_PUBLIC_BUCKET_NAME'] = 'ikaro-local-public';
  process.env['GCS_PUBLIC_BASE_URL'] = apiEndpoint;
  process.env['GCS_KEY_FILE'] = join(__dirname, '../../../../docker/fake-service-account.json');

  // Pre-create both buckets — GcsSignedUrlAdapter.onApplicationBootstrap() only does this when
  // GCS_EMULATOR_HOST is set and the app has actually started; doing it here too means the
  // adapter-level integration spec (which constructs GcsSignedUrlAdapter directly, no Nest app)
  // doesn't depend on bootstrap ordering.
  const storage = new Storage({ apiEndpoint, projectId: 'ikaro-local' });
  await Promise.all(
    ['ikaro-local', 'ikaro-local-public'].map(async (bucketName) => {
      const [exists] = await storage.bucket(bucketName).exists();
      if (!exists) await storage.createBucket(bucketName);
    }),
  );
}
