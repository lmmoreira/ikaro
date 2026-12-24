import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Provider } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { FeaturePriceVersionEntity } from '../../contexts/billing/infrastructure/entities/feature-price-version.entity';
import { FeaturePriceEntity } from '../../contexts/billing/infrastructure/entities/feature-price.entity';
import { BillingAccountEntity } from '../../contexts/billing/infrastructure/entities/billing-account.entity';
import { SignupRegistrationEntity } from '../../contexts/billing/infrastructure/entities/signup-registration.entity';
import { OperatorAuditEntity } from '../../contexts/billing/infrastructure/entities/operator-audit.entity';
import { ChargeLineEntity } from '../../contexts/billing/infrastructure/entities/charge-line.entity';
import { ChargeEntity } from '../../contexts/billing/infrastructure/entities/charge.entity';
import { ProviderEventEntity } from '../../contexts/billing/infrastructure/entities/provider-event.entity';
import { ProviderHealthEntity } from '../../contexts/billing/infrastructure/entities/provider-health.entity';
import { TenantPurgeJobEntity } from '../../contexts/billing/infrastructure/entities/tenant-purge-job.entity';
import { TenantPurgeStepEntity } from '../../contexts/billing/infrastructure/entities/tenant-purge-step.entity';
import { SubscriptionItemEntity } from '../../contexts/billing/infrastructure/entities/subscription-item.entity';
import { SubscriptionEntity } from '../../contexts/billing/infrastructure/entities/subscription.entity';
import { BillingPurgeModule } from '../../contexts/billing/billing-purge.module';
import { BillingModule } from '../../contexts/billing/billing.module';
import { HotsiteConfigEntity } from '../../contexts/platform/infrastructure/entities/hotsite-config.entity';
import { TenantEntity } from '../../contexts/platform/infrastructure/entities/tenant.entity';
import { DevBillingModule } from '../../contexts/billing/infrastructure/dev-billing.module';
import { DevClockModule } from '../../contexts/billing/infrastructure/dev-clock.module';
import { AppEnv } from '../../shared/database/resolve-app-env';
import { ClockModule } from '../../shared/infrastructure/clock/clock.module';
import { EventBusModule } from '../../shared/infrastructure/event-bus/event-bus.module';
import { InboxModule } from '../../shared/infrastructure/inbox/inbox.module';
import { InboxRecordEntity } from '../../shared/infrastructure/inbox/inbox-record.entity';
import { OutboxModule } from '../../shared/infrastructure/outbox/outbox.module';
import { TenantPurgeKitModule } from '../../shared/infrastructure/purge/tenant-purge-kit.module';
import { TenantPurgeWorkEntity } from '../../shared/infrastructure/purge/tenant-purge-work.entity';
import { TransactionManagerModule } from '../../shared/infrastructure/transaction-manager.module';
import { EVENT_BUS, EVENT_BUS_TRANSPORT } from '../../shared/ports/event-bus.port';
import { OUTBOX_PUBLISHER } from '../../shared/ports/outbox-publisher.port';
import { IOutboxRepository, OUTBOX_REPOSITORY } from '../../shared/ports/outbox-repository.port';
import { OutboxPublisher } from '../../shared/infrastructure/outbox/outbox-publisher';
import { OutboxRelayService } from '../../shared/infrastructure/outbox/outbox-relay.service';
import { FailingOnceOutboxPublisher } from '../infrastructure/failing-once-outbox-publisher';
import { RoutingInMemoryEventBus } from '../infrastructure/routing-in-memory-event-bus';
import { setOutboxEnv } from './outbox-env';
import { testCacheModule } from './test-cache-module';
import { testConfigModule } from './test-config-module';

export interface BillingIntegrationAppOptions {
  extraProviders?: Provider[];
  overrideProviders?: Array<{ provide: symbol | string; useValue: unknown }>;
  /** The `APP_ENV` the dev clock and dev billing modules are registered for (default `local`). */
  appEnv?: AppEnv;
  /**
   * Keep the real `GatedEventBus` as `EVENT_BUS` (over the routing transport) instead of
   * replacing it with the raw bus, so a spec can prove a subscription's gate options through the
   * real Billing access adapter (M27-S21).
   */
  gatedEventBus?: boolean;
  /**
   * Keep the app's real `OutboxPublisher` (the row is written in the caller's transaction, as in
   * production) and wrap it in a `FailingOnceOutboxPublisher`, which the spec reads back with
   * `app.get(OUTBOX_PUBLISHER)` to fail the next publish. Default false: publishes go straight to
   * the routing bus.
   */
  failableOutbox?: boolean;
  /**
   * Keep the app's real `OutboxPublisher` (rows land in `shared.outbox` in the caller's
   * transaction; the relay delivers them to the routing bus) instead of publishing straight to the
   * bus. Default false.
   */
  useRealOutbox?: boolean;
  /** Outbox settings the real publisher and relay read (see `setOutboxEnv`). */
  outboxConfig?: Readonly<Record<string, string | number | boolean>>;
  /**
   * Boot Billing's own tenant-purge step (M27-S12): `BillingPurgeModule`, whose handler subscribes to
   * `TenantPurgeRequested`. The purge kit and the real admission validator and failure recorder are
   * already part of this app. Default false: the other specs keep their wiring.
   */
  withBillingPurge?: boolean;
}

/**
 * Boots only the Billing context against the shared Testcontainers database. Every Billing entity
 * story registers its entities in `entities` below and in the architecture policy's
 * `testDataHarnessRegistrations` entry for this file.
 */
export async function createBillingIntegrationApp(
  options: BillingIntegrationAppOptions = {},
): Promise<{ app: INestApplication; ds: DataSource; eventBus: RoutingInMemoryEventBus }> {
  const {
    extraProviders = [],
    overrideProviders = [],
    appEnv = 'local',
    gatedEventBus = false,
    failableOutbox = false,
    useRealOutbox = false,
    outboxConfig = {},
    withBillingPurge = false,
  } = options;
  setOutboxEnv(outboxConfig);

  // The in-process bus delivers synchronously and swallows handler errors (like Pub/Sub's
  // fire-and-forget publish), so a spec that needs a handler's failure calls the handler itself.
  const routingBus = new RoutingInMemoryEventBus();

  let builder: TestingModuleBuilder = Test.createTestingModule({
    imports: [
      testConfigModule(),
      testCacheModule(),
      TypeOrmModule.forRoot({
        type: 'postgres',
        url: process.env['TEST_DATABASE_URL'],
        entities: [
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
          InboxRecordEntity,
          // The purge participant kit's work row (M27-S04).
          TenantPurgeWorkEntity,
          // BillingModule imports PlatformSettingsModule (the access resolver's tenant-info read).
          TenantEntity,
          HotsiteConfigEntity,
        ],
        synchronize: false,
      }),
      EventBusModule,
      OutboxModule,
      InboxModule,
      TenantPurgeKitModule,
      TransactionManagerModule,
      ClockModule.register(appEnv),
      DevClockModule.register(appEnv),
      DevBillingModule.register(appEnv),
      BillingModule,
      ...(withBillingPurge ? [BillingPurgeModule] : []),
    ],
    providers: extraProviders,
  });
  if (!gatedEventBus) builder = builder.overrideProvider(EVENT_BUS).useValue(routingBus);
  builder = builder.overrideProvider(EVENT_BUS_TRANSPORT).useValue(routingBus);
  if (failableOutbox) {
    builder = builder.overrideProvider(OUTBOX_PUBLISHER).useFactory({
      factory: (repo: IOutboxRepository, relay: OutboxRelayService, config: ConfigService) =>
        new FailingOnceOutboxPublisher(new OutboxPublisher(repo, relay, config)),
      inject: [OUTBOX_REPOSITORY, OutboxRelayService, ConfigService],
    });
  } else if (!useRealOutbox) {
    builder = builder.overrideProvider(OUTBOX_PUBLISHER).useValue(routingBus);
  }

  for (const { provide, useValue } of overrideProviders) {
    builder = builder.overrideProvider(provide).useValue(useValue);
  }

  const moduleRef = await builder.compile();

  const app = moduleRef.createNestApplication();
  await app.init();
  return { app, ds: moduleRef.get(DataSource), eventBus: routingBus };
}
