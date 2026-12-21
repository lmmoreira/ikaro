import { INestApplication } from '@nestjs/common';
import type { Provider } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EventBusModule } from '../../shared/infrastructure/event-bus/event-bus.module';
import { InboxModule } from '../../shared/infrastructure/inbox/inbox.module';
import { InboxRecordEntity } from '../../shared/infrastructure/inbox/inbox-record.entity';
import { OutboxEventEntity } from '../../shared/infrastructure/outbox/outbox-event.entity';
import { OutboxModule } from '../../shared/infrastructure/outbox/outbox.module';
import { TenantPurgeWorkEntity } from '../../shared/infrastructure/purge/tenant-purge-work.entity';
import { TenantPurgeKitModule } from '../../shared/infrastructure/purge/tenant-purge-kit.module';
import { TransactionManagerModule } from '../../shared/infrastructure/transaction-manager.module';
import { EVENT_BUS, EVENT_BUS_TRANSPORT } from '../../shared/ports/event-bus.port';
import { OUTBOX_PUBLISHER } from '../../shared/ports/outbox-publisher.port';
import { STORAGE_SERVICE } from '../../shared/ports/storage.service.port';
import { RequestInterceptor } from '../../shared/request/request.interceptor';
import { RequestModule } from '../../shared/request/request.module';
import { FRONTEND_REVALIDATION_PORT } from '../../contexts/platform/application/ports/frontend-revalidation.port';
import { ChatbotMessageEntity } from '../../contexts/platform/infrastructure/entities/chatbot-message.entity';
import { ChatbotProviderBalanceEntity } from '../../contexts/platform/infrastructure/entities/chatbot-provider-balance.entity';
import { ChatbotSessionEntity } from '../../contexts/platform/infrastructure/entities/chatbot-session.entity';
import { HotsiteConfigEntity } from '../../contexts/platform/infrastructure/entities/hotsite-config.entity';
import { LeadFormAnswerEntity } from '../../contexts/platform/infrastructure/entities/lead-form-answer.entity';
import { LeadFormConfigEntity } from '../../contexts/platform/infrastructure/entities/lead-form-config.entity';
import { LeadFormSubmissionEntity } from '../../contexts/platform/infrastructure/entities/lead-form-submission.entity';
import { TenantEntity } from '../../contexts/platform/infrastructure/entities/tenant.entity';
import { PlatformModule } from '../../contexts/platform/platform.module';
import { PlatformPurgeModule } from '../../contexts/platform/platform-purge.module';
import { InMemoryEventBus } from '../infrastructure/in-memory-event-bus';
import { InMemoryStorageService } from '../infrastructure/in-memory-storage.service';
import { InMemoryFrontendRevalidationPort } from '../infrastructure/in-memory-frontend-revalidation.port';
import { InMemoryTenantSettingsPort } from '../infrastructure/in-memory-tenant-settings.port';
import { TENANT_SETTINGS_PORT } from '../../shared/ports/tenant-settings.port';
import { setOutboxEnv } from './outbox-env';
import { testCacheModule } from './test-cache-module';
import { testConfigModule } from './test-config-module';
import { assertRealStorageRunEnvironment } from '../integration-run-guard';
import { testTenantAccessModule } from './test-tenant-access-module';
import { testTenantPurgeParticipantModule } from './test-tenant-purge-participant-module';

export interface PlatformIntegrationAppOptions {
  extraProviders?: Provider[];
  overrideProviders?: Array<{ provide: symbol | string; useValue: unknown }>;
  /**
   * Skip the STORAGE_SERVICE override, letting StorageModule's real GcsSignedUrlAdapter wire in
   * against the real GCS emulator started in integration-global-setup.ts — only for specs that
   * specifically need to exercise real bucket behavior (promotion, cross-bucket copy, delete).
   * Defaults to false (every other integration spec keeps using InMemoryStorageService).
   */
  useRealStorage?: boolean;
  /**
   * Keep the app's real `OutboxPublisher` (rows land in `shared.outbox` in the caller's
   * transaction; the relay delivers them to the routing bus) instead of publishing straight to the
   * bus. Default false.
   */
  useRealOutbox?: boolean;
  /** Outbox settings the real publisher and relay read (see `setOutboxEnv`). */
  outboxConfig?: Readonly<Record<string, string | number | boolean>>;
  /**
   * Boot Platform's tenant-purge root step (M27-S14): the real purge kit (`shared.tenant_purge_work`),
   * `PlatformPurgeModule`, and in-memory stand-ins for the validator and failure recorder Billing
   * provides in production. Default false.
   */
  withPurgeKit?: boolean;
}

export async function createPlatformIntegrationApp(
  options: PlatformIntegrationAppOptions = {},
): Promise<{ app: INestApplication; ds: DataSource; eventBus: InMemoryEventBus }> {
  const {
    extraProviders = [],
    overrideProviders = [],
    useRealStorage = false,
    useRealOutbox = false,
    outboxConfig = {},
    withPurgeKit = false,
  } = options;
  setOutboxEnv(outboxConfig);
  if (useRealStorage) assertRealStorageRunEnvironment(process.env['NODE_OPTIONS']);

  const eventBus = new InMemoryEventBus();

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
          LeadFormConfigEntity,
          LeadFormSubmissionEntity,
          LeadFormAnswerEntity,
          InboxRecordEntity,
          ...(useRealOutbox ? [OutboxEventEntity] : []),
          ChatbotSessionEntity,
          ChatbotMessageEntity,
          ChatbotProviderBalanceEntity,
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
      ...(withPurgeKit
        ? [testTenantPurgeParticipantModule(), TenantPurgeKitModule, PlatformPurgeModule]
        : []),
    ],
    providers: [{ provide: APP_INTERCEPTOR, useClass: RequestInterceptor }, ...extraProviders],
  })
    .overrideProvider(EVENT_BUS)
    .useValue(eventBus)
    .overrideProvider(EVENT_BUS_TRANSPORT)
    .useValue(eventBus)
    .overrideProvider(FRONTEND_REVALIDATION_PORT)
    .useValue(new InMemoryFrontendRevalidationPort())
    .overrideProvider(TENANT_SETTINGS_PORT)
    .useValue(new InMemoryTenantSettingsPort());

  if (!useRealOutbox) builder = builder.overrideProvider(OUTBOX_PUBLISHER).useValue(eventBus);
  if (!useRealStorage) {
    builder = builder.overrideProvider(STORAGE_SERVICE).useValue(new InMemoryStorageService());
  }

  for (const { provide, useValue } of overrideProviders) {
    builder = builder.overrideProvider(provide).useValue(useValue);
  }

  const moduleRef = await builder.compile();

  const app = moduleRef.createNestApplication();
  await app.init();
  return { app, ds: moduleRef.get(DataSource), eventBus };
}
