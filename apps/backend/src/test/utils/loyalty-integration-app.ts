import { INestApplication } from '@nestjs/common';
import type { Provider } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EventBusModule } from '../../shared/infrastructure/event-bus/event-bus.module';
import { InboxModule } from '../../shared/infrastructure/inbox/inbox.module';
import { InboxRecordEntity } from '../../shared/infrastructure/inbox/inbox-record.entity';
import { OutboxEventEntity } from '../../shared/infrastructure/outbox/outbox-event.entity';
import { OutboxModule } from '../../shared/infrastructure/outbox/outbox.module';
import { TransactionManagerModule } from '../../shared/infrastructure/transaction-manager.module';
import { EVENT_BUS_TRANSPORT } from '../../shared/ports/event-bus.port';
import { OUTBOX_PUBLISHER } from '../../shared/ports/outbox-publisher.port';
import { STORAGE_SERVICE } from '../../shared/ports/storage.service.port';
import { RequestInterceptor } from '../../shared/request/request.interceptor';
import { RequestModule } from '../../shared/request/request.module';
import { BalanceExpiryLogEntity } from '../../contexts/loyalty/infrastructure/entities/balance-expiry-log.entity';
import { ExpirySweepStateEntity } from '../../contexts/loyalty/infrastructure/entities/expiry-sweep-state.entity';
import { LoyaltyBalanceEntity } from '../../contexts/loyalty/infrastructure/entities/loyalty-balance.entity';
import { LoyaltyEntryEntity } from '../../contexts/loyalty/infrastructure/entities/loyalty-entry.entity';
import { LoyaltyRedemptionEntity } from '../../contexts/loyalty/infrastructure/entities/loyalty-redemption.entity';
import { LOYALTY_BOOKING_PORT } from '../../contexts/loyalty/application/ports/loyalty-booking.port';
import { LoyaltyModule } from '../../contexts/loyalty/loyalty.module';
import { LoyaltyPurgeModule } from '../../contexts/loyalty/loyalty-purge.module';
import { TenantPurgeKitModule } from '../../shared/infrastructure/purge/tenant-purge-kit.module';
import { TenantPurgeWorkEntity } from '../../shared/infrastructure/purge/tenant-purge-work.entity';
import { CustomerEntity } from '../../contexts/customer/infrastructure/entities/customer.entity';
import { HotsiteConfigEntity } from '../../contexts/platform/infrastructure/entities/hotsite-config.entity';
import { TenantEntity } from '../../contexts/platform/infrastructure/entities/tenant.entity';
import { PlatformModule } from '../../contexts/platform/platform.module';
import { RoutingInMemoryEventBus } from '../infrastructure/routing-in-memory-event-bus';
import { InMemoryLoyaltyBookingPort } from '../infrastructure/in-memory-loyalty-booking.port';
import { InMemoryStorageService } from '../infrastructure/in-memory-storage.service';
import { InMemoryTenantSettingsPort } from '../infrastructure/in-memory-tenant-settings.port';
import { TENANT_SETTINGS_PORT } from '../../shared/ports/tenant-settings.port';
import { setOutboxEnv } from './outbox-env';
import { testCacheModule } from './test-cache-module';
import { testTenantAccessModule } from './test-tenant-access-module';
import { testTenantPurgeParticipantModule } from './test-tenant-purge-participant-module';
import { testConfigModule } from './test-config-module';

export interface LoyaltyIntegrationAppResult {
  app: INestApplication;
  ds: DataSource;
  serviceCatalog: InMemoryLoyaltyBookingPort;
  eventBus: RoutingInMemoryEventBus;
}

export interface LoyaltyIntegrationAppOptions {
  extraProviders?: Provider[];
  /**
   * Boot Loyalty's tenant-purge step (M27-S09): the real purge kit (`shared.tenant_purge_work`),
   * `LoyaltyPurgeModule` and in-memory stand-ins for the validator and failure recorder Billing
   * provides in production. A published `TenantPurgeRequested` reaches the handler's subscription
   * through the same gated bus as every other loyalty handler. Default false: the other specs keep
   * their wiring.
   */
  withPurgeKit?: boolean;
  /**
   * Keep the app's real `OutboxPublisher` (rows land in `shared.outbox` in the caller's
   * transaction; the relay delivers them to the routing bus) instead of publishing straight to the
   * bus. Default false.
   */
  useRealOutbox?: boolean;
  /** Outbox settings the real publisher and relay read (see `setOutboxEnv`). */
  outboxConfig?: Readonly<Record<string, string | number | boolean>>;
}

export async function createLoyaltyIntegrationApp(
  options: LoyaltyIntegrationAppOptions = {},
): Promise<LoyaltyIntegrationAppResult> {
  const {
    extraProviders = [],
    withPurgeKit = false,
    useRealOutbox = false,
    outboxConfig = {},
  } = options;
  setOutboxEnv(outboxConfig);
  const serviceCatalog = new InMemoryLoyaltyBookingPort();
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
          LoyaltyEntryEntity,
          LoyaltyBalanceEntity,
          LoyaltyRedemptionEntity,
          BalanceExpiryLogEntity,
          ExpirySweepStateEntity,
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
      LoyaltyModule,
      ...(withPurgeKit
        ? [testTenantPurgeParticipantModule(), TenantPurgeKitModule, LoyaltyPurgeModule]
        : []),
    ],
    providers: [{ provide: APP_INTERCEPTOR, useClass: RequestInterceptor }, ...extraProviders],
  });

  builder = builder
    .overrideProvider(EVENT_BUS_TRANSPORT)
    .useValue(routingBus)
    .overrideProvider(LOYALTY_BOOKING_PORT)
    .useValue(serviceCatalog)
    .overrideProvider(STORAGE_SERVICE)
    .useValue(new InMemoryStorageService())
    .overrideProvider(TENANT_SETTINGS_PORT)
    .useValue(new InMemoryTenantSettingsPort());

  if (!useRealOutbox) builder = builder.overrideProvider(OUTBOX_PUBLISHER).useValue(routingBus);

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  await app.init();

  return { app, ds: moduleRef.get(DataSource), serviceCatalog, eventBus: routingBus };
}
