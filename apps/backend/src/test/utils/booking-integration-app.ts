import { INestApplication } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test, TestingModule, TestingModuleBuilder } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { ModuleMetadata, Provider } from '@nestjs/common';
import { TransactionManagerModule } from '../../shared/infrastructure/transaction-manager.module';
import { EventBusModule } from '../../shared/infrastructure/event-bus/event-bus.module';
import { InboxModule } from '../../shared/infrastructure/inbox/inbox.module';
import { InboxRecordEntity } from '../../shared/infrastructure/inbox/inbox-record.entity';
import { OutboxModule } from '../../shared/infrastructure/outbox/outbox.module';
import { OutboxEventEntity } from '../../shared/infrastructure/outbox/outbox-event.entity';
import { EVENT_BUS_TRANSPORT } from '../../shared/ports/event-bus.port';
import { OUTBOX_PUBLISHER } from '../../shared/ports/outbox-publisher.port';
import { RequestInterceptor } from '../../shared/request/request.interceptor';
import { RequestModule } from '../../shared/request/request.module';
import { TenantPurgeKitModule } from '../../shared/infrastructure/purge/tenant-purge-kit.module';
import { TenantPurgeWorkEntity } from '../../shared/infrastructure/purge/tenant-purge-work.entity';
import { BookingEntity } from '../../contexts/booking/infrastructure/entities/booking.entity';
import { BookingLineEntity } from '../../contexts/booking/infrastructure/entities/booking-line.entity';
import { ResourceEntity } from '../../contexts/booking/infrastructure/entities/resource.entity';
import { ScheduleClosureEntity } from '../../contexts/booking/infrastructure/entities/schedule-closure.entity';
import { ScheduleOpeningEntity } from '../../contexts/booking/infrastructure/entities/schedule-opening.entity';
import { ServiceEntity } from '../../contexts/booking/infrastructure/entities/service.entity';
import {
  ServiceResourceRequirementEntity,
  ServiceResourceRequirementPoolEntity,
} from '../../contexts/booking/infrastructure/entities/service-resource-requirement.entity';
import {
  ServiceLegEntity,
  ServiceLegResourceRequirementEntity,
  ServiceLegResourceRequirementPoolEntity,
} from '../../contexts/booking/infrastructure/entities/service-leg.entity';
import { ServiceClassResourcePoolEntity } from '../../contexts/booking/infrastructure/entities/service-class-resource-pool.entity';
import { ServiceBookingIntakeSchemaEntity } from '../../contexts/booking/infrastructure/entities/service-booking-intake-schema.entity';
import { BookingAttendeeEntity } from '../../contexts/booking/infrastructure/entities/booking-attendee.entity';
import { BookingLineResourceAssignmentEntity } from '../../contexts/booking/infrastructure/entities/booking-line-resource-assignment.entity';
import { ResourceOccupancyEntity } from '../../contexts/booking/infrastructure/entities/resource-occupancy.entity';
import { BookingQuoteRevisionEntity } from '../../contexts/booking/infrastructure/entities/booking-quote-revision.entity';
import { BookingStatusTransitionEntity } from '../../contexts/booking/infrastructure/entities/booking-status-transition.entity';
import { RecurringBookingScheduleEntity } from '../../contexts/booking/infrastructure/entities/recurring-booking-schedule.entity';
import { RecurringBookingScheduleResourceAssignmentEntity } from '../../contexts/booking/infrastructure/entities/recurring-booking-schedule-resource-assignment.entity';
import { FutureCommitmentExceptionEntity } from '../../contexts/booking/infrastructure/entities/future-commitment-exception.entity';
import { AvailabilityAlertEntity } from '../../contexts/booking/infrastructure/entities/availability-alert.entity';
import { AvailabilityAlertNotificationAttemptEntity } from '../../contexts/booking/infrastructure/entities/availability-alert-notification-attempt.entity';
import { BookingModule } from '../../contexts/booking/booking.module';
import { BookingPurgeModule } from '../../contexts/booking/booking-purge.module';
import { CustomerEntity } from '../../contexts/customer/infrastructure/entities/customer.entity';
import { FRONTEND_REVALIDATION_PORT } from '../../contexts/platform/application/ports/frontend-revalidation.port';
import { HotsiteConfigEntity } from '../../contexts/platform/infrastructure/entities/hotsite-config.entity';
import { TenantEntity } from '../../contexts/platform/infrastructure/entities/tenant.entity';
import { StaffEntity } from '../../contexts/staff/infrastructure/entities/staff.entity';
import { RoutingInMemoryEventBus } from '../infrastructure/routing-in-memory-event-bus';
import { InMemoryFrontendRevalidationPort } from '../infrastructure/in-memory-frontend-revalidation.port';
import { InMemoryStorageService } from '../infrastructure/in-memory-storage.service';
import { InMemoryTenantSettingsPort } from '../infrastructure/in-memory-tenant-settings.port';
import { STORAGE_SERVICE } from '../../shared/ports/storage.service.port';
import { TENANT_SETTINGS_PORT } from '../../shared/ports/tenant-settings.port';
import { setOutboxEnv } from './outbox-env';
import { testCacheModule } from './test-cache-module';
import { testTenantAccessModule } from './test-tenant-access-module';
import { testConfigModule } from './test-config-module';
import { testTenantPurgeParticipantModule } from './test-tenant-purge-participant-module';

export interface BookingIntegrationAppOptions {
  extraModules?: NonNullable<ModuleMetadata['imports']>;
  /** Extra root providers, e.g. an `APP_GUARD` a spec wants to run for real. */
  extraProviders?: Provider[];
  overrideProviders?: Array<{ provide: symbol | string; useValue: unknown }>;
  /** Entities a spec's extra modules need on top of the Booking ones. */
  extraEntities?: EntityClass[];
  /**
   * Keep the real `OutboxPublisher` (backed by a real `shared.outbox` row, so a command's
   * `dedupKey` really collapses a duplicate) instead of routing publishes straight to the bus.
   * Only for a spec proving the production pipeline shape; default false.
   */
  useRealOutbox?: boolean;
  /** Outbox settings the real publisher and relay read (see `setOutboxEnv`). */
  outboxConfig?: Readonly<Record<string, string | number | boolean>>;
  /**
   * Boot Booking's tenant-purge step (M27-S06): the real purge kit (`shared.tenant_purge_work`),
   * `BookingPurgeModule`, and in-memory stand-ins for the validator and failure recorder Billing
   * provides in production. Default false.
   */
  withPurgeKit?: boolean;
}

type EntityClass = abstract new (...args: unknown[]) => unknown;

export async function createBookingIntegrationApp(
  options: BookingIntegrationAppOptions = {},
): Promise<{
  app: INestApplication;
  ds: DataSource;
  eventBus: RoutingInMemoryEventBus;
  moduleRef: TestingModule;
}> {
  const {
    extraModules = [],
    extraProviders = [],
    overrideProviders = [],
    extraEntities = [],
    useRealOutbox = false,
    outboxConfig = {},
    withPurgeKit = false,
  } = options;
  setOutboxEnv(outboxConfig);

  const routingBus = new RoutingInMemoryEventBus();

  let builder: TestingModuleBuilder = Test.createTestingModule({
    imports: [
      testConfigModule(),
      testCacheModule(),
      testTenantAccessModule(),
      TypeOrmModule.forRoot({
        type: 'postgres',
        url: process.env['TEST_DATABASE_URL'],
        entities: [
          TenantEntity,
          HotsiteConfigEntity,
          CustomerEntity,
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
          StaffEntity,
          InboxRecordEntity,
          ...(useRealOutbox ? [OutboxEventEntity] : []),
          ...(withPurgeKit ? [TenantPurgeWorkEntity] : []),
          ...extraEntities,
        ],
        synchronize: false,
      }),
      EventBusModule,
      OutboxModule,
      InboxModule,
      TransactionManagerModule,
      RequestModule,
      BookingModule,
      ...(withPurgeKit
        ? [testTenantPurgeParticipantModule(), TenantPurgeKitModule, BookingPurgeModule]
        : []),
      ...extraModules,
    ],
    providers: [
      { provide: APP_INTERCEPTOR, useClass: RequestInterceptor },
      { provide: TENANT_SETTINGS_PORT, useClass: InMemoryTenantSettingsPort },
      ...extraProviders,
    ],
  })
    .overrideProvider(EVENT_BUS_TRANSPORT)
    .useValue(routingBus)
    .overrideProvider(STORAGE_SERVICE)
    .useValue(new InMemoryStorageService())
    .overrideProvider(FRONTEND_REVALIDATION_PORT)
    .useValue(new InMemoryFrontendRevalidationPort());

  if (!useRealOutbox) builder = builder.overrideProvider(OUTBOX_PUBLISHER).useValue(routingBus);

  for (const { provide, useValue } of overrideProviders) {
    builder = builder.overrideProvider(provide).useValue(useValue);
  }

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return { app, ds: moduleRef.get(DataSource), eventBus: routingBus, moduleRef };
}
