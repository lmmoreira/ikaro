import { INestApplication } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { ModuleMetadata } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RequestInterceptor } from '../../shared/request/request.interceptor';
import { RequestModule } from '../../shared/request/request.module';
import { EventBusModule } from '../../shared/infrastructure/event-bus/event-bus.module';
import { InboxModule } from '../../shared/infrastructure/inbox/inbox.module';
import { InboxRecordEntity } from '../../shared/infrastructure/inbox/inbox-record.entity';
import { OutboxModule } from '../../shared/infrastructure/outbox/outbox.module';
import { TransactionManagerModule } from '../../shared/infrastructure/transaction-manager.module';
import { HotsiteConfigEntity } from '../../contexts/platform/infrastructure/entities/hotsite-config.entity';
import { TenantEntity } from '../../contexts/platform/infrastructure/entities/tenant.entity';
import { PlatformModule } from '../../contexts/platform/platform.module';
import { StaffEntity } from '../../contexts/staff/infrastructure/entities/staff.entity';
import { StaffModule } from '../../contexts/staff/staff.module';
import { NOTIFICATION_DISPATCHER } from '../../contexts/notification/application/ports/notification-dispatcher.port';
import { NotificationLogEntity } from '../../contexts/notification/infrastructure/entities/notification-log.entity';
import { NotificationTemplateEntity } from '../../contexts/notification/infrastructure/entities/notification-template.entity';
import { NotificationModule } from '../../contexts/notification/notification.module';
import { NotificationPurgeModule } from '../../contexts/notification/notification-purge.module';
import { TenantPurgeKitModule } from '../../shared/infrastructure/purge/tenant-purge-kit.module';
import { TenantPurgeWorkEntity } from '../../shared/infrastructure/purge/tenant-purge-work.entity';
import { InMemoryNotificationDispatcher } from '../infrastructure/in-memory-notification-dispatcher';
import { OutboxEventEntity } from '../../shared/infrastructure/outbox/outbox-event.entity';
import { EVENT_BUS_TRANSPORT, IEventBus } from '../../shared/ports/event-bus.port';
import { OUTBOX_PUBLISHER } from '../../shared/ports/outbox-publisher.port';
import { STORAGE_SERVICE } from '../../shared/ports/storage.service.port';
import { RoutingInMemoryEventBus } from '../infrastructure/routing-in-memory-event-bus';
import { InMemoryStorageService } from '../infrastructure/in-memory-storage.service';
import { InMemoryTenantSettingsPort } from '../infrastructure/in-memory-tenant-settings.port';
import { TENANT_SETTINGS_PORT } from '../../shared/ports/tenant-settings.port';
import { testCacheModule } from './test-cache-module';
import { testTenantAccessModule } from './test-tenant-access-module';
import { testConfigModule } from './test-config-module';
import { testTenantPurgeParticipantModule } from './test-tenant-purge-participant-module';

type EntityClass = abstract new (...args: unknown[]) => unknown;

export interface NotificationIntegrationAppOptions {
  dispatcher: InMemoryNotificationDispatcher;
  configure?: (builder: TestingModuleBuilder) => TestingModuleBuilder;
  extraModules?: NonNullable<ModuleMetadata['imports']>;
  extraEntities?: EntityClass[];
  withRequestInterceptor?: boolean;
  /**
   * Skip the OUTBOX_PUBLISHER → routingBus override, letting it resolve to the real
   * OutboxPublisher (backed by a real shared.outbox row via TypeOrmOutboxRepository) — only for
   * the TD24-S02 full-topology spec proving the production pipeline shape end-to-end. Every other
   * flow test keeps OUTBOX_PUBLISHER bypassing real Postgres persistence (default false).
   */
  useRealOutbox?: boolean;
  /**
   * Boot Notification's tenant-purge step (M27-S10): the real purge kit (`shared.tenant_purge_work`),
   * `NotificationPurgeModule` and in-memory stand-ins for the validator and failure recorder Billing
   * provides in production. A published `TenantPurgeRequested` reaches the handler's subscription
   * through the same gated bus as every other notification handler. Default false: the other specs
   * keep their wiring.
   */
  withPurgeKit?: boolean;
}

export async function createNotificationIntegrationApp(
  options: NotificationIntegrationAppOptions,
): Promise<{ app: INestApplication; ds: DataSource; eventBus: IEventBus }> {
  const {
    dispatcher,
    configure,
    extraModules = [],
    extraEntities = [],
    withRequestInterceptor = false,
    useRealOutbox = false,
    withPurgeKit = false,
  } = options;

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
          StaffEntity,
          NotificationLogEntity,
          NotificationTemplateEntity,
          InboxRecordEntity,
          OutboxEventEntity,
          ...(withPurgeKit ? [TenantPurgeWorkEntity] : []),
          ...extraEntities,
        ],
        synchronize: false,
      }),
      EventBusModule,
      OutboxModule,
      InboxModule,
      TransactionManagerModule,
      PlatformModule,
      StaffModule,
      NotificationModule,
      ...(withPurgeKit
        ? [testTenantPurgeParticipantModule(), TenantPurgeKitModule, NotificationPurgeModule]
        : []),
      ...(withRequestInterceptor ? [RequestModule] : []),
      ...extraModules,
    ],
    providers: withRequestInterceptor
      ? [{ provide: APP_INTERCEPTOR, useClass: RequestInterceptor }]
      : [],
  })
    .overrideProvider(EVENT_BUS_TRANSPORT)
    .useValue(routingBus)
    .overrideProvider(NOTIFICATION_DISPATCHER)
    .useValue(dispatcher)
    .overrideProvider(STORAGE_SERVICE)
    .useValue(new InMemoryStorageService())
    .overrideProvider(TENANT_SETTINGS_PORT)
    .useValue(new InMemoryTenantSettingsPort());

  if (!useRealOutbox) {
    builder = builder.overrideProvider(OUTBOX_PUBLISHER).useValue(routingBus);
  }

  if (configure) {
    builder = configure(builder);
  }

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  // The hand-built bus, not moduleRef.get(EVENT_BUS): EVENT_BUS is the GatedEventBus over it.
  return { app, ds: moduleRef.get(DataSource), eventBus: routingBus };
}
