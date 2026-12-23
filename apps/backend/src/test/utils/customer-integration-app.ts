import { INestApplication } from '@nestjs/common';
import type { Provider } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EventBusModule } from '../../shared/infrastructure/event-bus/event-bus.module';
import { InboxModule } from '../../shared/infrastructure/inbox/inbox.module';
import { InboxRecordEntity } from '../../shared/infrastructure/inbox/inbox-record.entity';
import { OutboxModule } from '../../shared/infrastructure/outbox/outbox.module';
import { TransactionManagerModule } from '../../shared/infrastructure/transaction-manager.module';
import { EVENT_BUS, EVENT_BUS_TRANSPORT } from '../../shared/ports/event-bus.port';
import { OUTBOX_PUBLISHER } from '../../shared/ports/outbox-publisher.port';
import { STORAGE_SERVICE } from '../../shared/ports/storage.service.port';
import { RequestInterceptor } from '../../shared/request/request.interceptor';
import { RequestModule } from '../../shared/request/request.module';
import { CustomerEntity } from '../../contexts/customer/infrastructure/entities/customer.entity';
import { CustomerModule } from '../../contexts/customer/customer.module';
import { HotsiteConfigEntity } from '../../contexts/platform/infrastructure/entities/hotsite-config.entity';
import { TenantEntity } from '../../contexts/platform/infrastructure/entities/tenant.entity';
import { PlatformModule } from '../../contexts/platform/platform.module';
import { OutboxEventEntity } from '../../shared/infrastructure/outbox/outbox-event.entity';
import { TenantPurgeKitModule } from '../../shared/infrastructure/purge/tenant-purge-kit.module';
import { TenantPurgeWorkEntity } from '../../shared/infrastructure/purge/tenant-purge-work.entity';
import { CustomerPurgeModule } from '../../contexts/customer/customer-purge.module';
import { InMemoryEventBus } from '../infrastructure/in-memory-event-bus';
import { RoutingInMemoryEventBus } from '../infrastructure/routing-in-memory-event-bus';
import { InMemoryStorageService } from '../infrastructure/in-memory-storage.service';
import { InMemoryTenantSettingsPort } from '../infrastructure/in-memory-tenant-settings.port';
import { TENANT_SETTINGS_PORT } from '../../shared/ports/tenant-settings.port';
import { setOutboxEnv } from './outbox-env';
import { testCacheModule } from './test-cache-module';
import { testConfigModule } from './test-config-module';
import { testTenantAccessModule } from './test-tenant-access-module';
import { testTenantPurgeParticipantModule } from './test-tenant-purge-participant-module';

export interface CustomerIntegrationAppOptions {
  extraProviders?: Provider[];
  /**
   * Boot Customer's tenant-purge step (M27-S07): the real purge kit (`shared.tenant_purge_work`),
   * `CustomerPurgeModule`, in-memory stand-ins for the validator and failure recorder Billing
   * provides in production, and a routing event bus, so a published `TenantPurgeRequested` reaches
   * the handler's subscription. Default false: the other specs keep their plain bus.
   */
  withPurgeKit?: boolean;
  /**
   * Keep the real `OutboxPublisher` (and register its entity) instead of routing it to the
   * in-memory bus, so a spec can read the persisted outbox rows. Default false.
   */
  useRealOutbox?: boolean;
  /** Outbox settings the real publisher reads (see `setOutboxEnv`). */
  outboxConfig?: Readonly<Record<string, string | number | boolean>>;
}

export interface CustomerIntegrationApp {
  app: INestApplication;
  ds: DataSource;
  /** The bus every event goes through; a `RoutingInMemoryEventBus` when `withPurgeKit` is set. */
  eventBus: InMemoryEventBus | RoutingInMemoryEventBus;
}

export async function createCustomerIntegrationApp(
  options: CustomerIntegrationAppOptions = {},
): Promise<CustomerIntegrationApp> {
  const {
    extraProviders = [],
    withPurgeKit = false,
    useRealOutbox = false,
    outboxConfig = {},
  } = options;
  setOutboxEnv(outboxConfig);

  const eventBus = withPurgeKit ? new RoutingInMemoryEventBus() : new InMemoryEventBus();

  let builder = Test.createTestingModule({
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
          InboxRecordEntity,
          ...(useRealOutbox ? [OutboxEventEntity] : []),
          ...(withPurgeKit ? [TenantPurgeWorkEntity] : []),
        ],
        synchronize: false,
      }),
      TransactionManagerModule,
      RequestModule,
      EventBusModule,
      OutboxModule,
      InboxModule,
      PlatformModule,
      CustomerModule,
      ...(withPurgeKit
        ? [testTenantPurgeParticipantModule(), TenantPurgeKitModule, CustomerPurgeModule]
        : []),
    ],
    providers: [{ provide: APP_INTERCEPTOR, useClass: RequestInterceptor }, ...extraProviders],
  })
    .overrideProvider(EVENT_BUS)
    .useValue(eventBus)
    .overrideProvider(EVENT_BUS_TRANSPORT)
    .useValue(eventBus)
    .overrideProvider(STORAGE_SERVICE)
    .useValue(new InMemoryStorageService())
    .overrideProvider(TENANT_SETTINGS_PORT)
    .useValue(new InMemoryTenantSettingsPort());

  if (!useRealOutbox) builder = builder.overrideProvider(OUTBOX_PUBLISHER).useValue(eventBus);

  const moduleRef = await builder.compile();

  const app = moduleRef.createNestApplication();
  await app.init();
  return { app, ds: moduleRef.get(DataSource), eventBus };
}
