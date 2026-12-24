import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { CacheModule } from '@nestjs/cache-manager';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TerminusModule } from '@nestjs/terminus';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BillingModule } from './contexts/billing/billing.module';
import { DevBillingModule } from './contexts/billing/infrastructure/dev-billing.module';
import { DevClockModule } from './contexts/billing/infrastructure/dev-clock.module';
import { resolveAppEnv } from './shared/database/resolve-app-env';
import { ClockModule } from './shared/infrastructure/clock/clock.module';
import { BookingModule } from './contexts/booking/booking.module';
import { CustomerModule } from './contexts/customer/customer.module';
import { CustomerPurgeModule } from './contexts/customer/customer-purge.module';
import { StaffPurgeModule } from './contexts/staff/staff-purge.module';
import { LoyaltyPurgeModule } from './contexts/loyalty/loyalty-purge.module';
import { NotificationPurgeModule } from './contexts/notification/notification-purge.module';
import { BillingPurgeModule } from './contexts/billing/billing-purge.module';
import { LoyaltyModule } from './contexts/loyalty/loyalty.module';
import { NotificationModule } from './contexts/notification/notification.module';
import { PlatformModule } from './contexts/platform/platform.module';
import { BookingPurgeModule } from './contexts/booking/booking-purge.module';
import { PlatformPurgeModule } from './contexts/platform/platform-purge.module';
import { StaffModule } from './contexts/staff/staff.module';
import { HealthController } from './health/health.controller';
import { EventBusModule } from './shared/infrastructure/event-bus/event-bus.module';
import { InboxModule } from './shared/infrastructure/inbox/inbox.module';
import { TenantPurgeKitModule } from './shared/infrastructure/purge/tenant-purge-kit.module';
import { OutboxModule } from './shared/infrastructure/outbox/outbox.module';
import { TransactionManagerModule } from './shared/infrastructure/transaction-manager.module';
import { InternalApiGuard } from './shared/guards/internal-api.guard';
import { PubSubPushGuard } from './shared/guards/pubsub-push.guard';
import { TenantAccessGuard } from './shared/guards/tenant-access.guard';
import { RequestInterceptor } from './shared/request/request.interceptor';
import { RequestModule } from './shared/request/request.module';
import { CorrelationMiddleware } from './shared/request/correlation.middleware';
import { ErrorFilter } from './shared/filters/error.filter';
import { validateEnv } from './config/env.validation';
import { PubSubPushController } from './shared/infrastructure/event-bus/pubsub-push.controller';
import { GoogleOidcTokenVerifier } from './shared/infrastructure/google-oidc-token-verifier.adapter';
import { OIDC_TOKEN_VERIFIER } from './shared/ports/oidc-token-verifier.port';
import {
  CloudSqlConnectorShutdownHook,
  getCloudSqlConnectorExtra,
} from './shared/infrastructure/database/cloud-sql-connector.adapter';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // Evaluated after ConfigModule.forRoot() above has loaded the env file into process.env, so
    // APP_ENV is already set by the time these two read it (an import-time read inside a context
    // module would run before that).
    ClockModule.register(resolveAppEnv(process.env)),
    DevClockModule.register(resolveAppEnv(process.env)),
    DevBillingModule.register(resolveAppEnv(process.env)),
    CacheModule.register({
      isGlobal: true,
      ttl: 60_000,
    }),
    TypeOrmModule.forRootAsync({
      useFactory: async (config: ConfigService) => {
        const baseOptions = {
          type: 'postgres' as const,
          username: config.get<string>('DB_USER'),
          password: config.get<string>('DB_PASSWORD'),
          database: config.get<string>('DB_NAME'),
          poolSize: config.get<number>('DB_POOL_SIZE', 10),
          synchronize: false,
          migrationsRun: false,
          entities: [
            __dirname + '/contexts/**/infrastructure/entities/*.entity{.ts,.js}',
            // shared/infrastructure/ entities (e.g. outbox/outbox-event.entity.ts, TD24-S01) live
            // outside contexts/** — a separate glob is required or they silently fail to load.
            __dirname + '/shared/infrastructure/**/*.entity{.ts,.js}',
          ],
        };

        // TD33 — local/CI Testcontainers Postgres has no Cloud SQL instance and no TLS at all;
        // staging/production route through the Cloud SQL Connector (verified server cert,
        // auto-rotating ephemeral client cert) instead of a raw TCP host/port.
        if (config.get<string>('APP_ENV', 'local') === 'local') {
          return {
            ...baseOptions,
            host: config.get<string>('DB_HOST'),
            port: config.get<number>('DB_PORT', 5432),
          };
        }

        return {
          ...baseOptions,
          extra: await getCloudSqlConnectorExtra(
            config.getOrThrow<string>('DB_INSTANCE_CONNECTION_NAME'),
          ),
        };
      },
      inject: [ConfigService],
    }),
    TerminusModule,
    EventBusModule,
    OutboxModule,
    InboxModule,
    TenantPurgeKitModule,
    TransactionManagerModule,
    RequestModule,
    PlatformModule,
    PlatformPurgeModule,
    BookingModule,
    BookingPurgeModule,
    CustomerModule,
    CustomerPurgeModule,
    StaffPurgeModule,
    LoyaltyPurgeModule,
    NotificationPurgeModule,
    BillingPurgeModule,
    LoyaltyModule,
    StaffModule,
    NotificationModule,
    BillingModule,
  ],
  controllers: [HealthController, PubSubPushController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: RequestInterceptor },
    { provide: APP_FILTER, useClass: ErrorFilter },
    { provide: APP_GUARD, useClass: InternalApiGuard },
    // After InternalApiGuard (registration order): an unauthenticated internal call is refused
    // first. Wired dark (M25-S16) — it denies nothing until a tenant is suspended or lacks a
    // feature a route declares.
    { provide: APP_GUARD, useClass: TenantAccessGuard },
    { provide: OIDC_TOKEN_VERIFIER, useClass: GoogleOidcTokenVerifier },
    PubSubPushGuard,
    CloudSqlConnectorShutdownHook,
  ],
})
export class AppModule implements NestModule {
  // CorrelationMiddleware must run before Guards (see its own comment) — registering it
  // here via MiddlewareConsumer, not app.use() in main.ts, is what makes it apply
  // automatically to every test app built via Test.createTestingModule({ imports: [AppModule] })
  // too, the same way APP_GUARD/APP_INTERCEPTOR/APP_FILTER providers already do.
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware).forRoutes('*');
  }
}
