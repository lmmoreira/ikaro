import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApplicationConfigModule } from '../../shared/infrastructure/application-config.module';
import { APPLICATION_CONFIG, IApplicationConfig } from '../../shared/ports/application-config.port';
import { SharedCacheModule } from '../../shared/infrastructure/cache/shared-cache.module';
import { TENANT_DIRECTORY_PORT } from '../../shared/ports/tenant-directory.port';
import { TENANT_SETTINGS_PORT } from '../../shared/ports/tenant-settings.port';
import { FRONTEND_REVALIDATION_PORT } from './application/ports/frontend-revalidation.port';
import { HOTSITE_CONFIG_REPOSITORY } from './application/ports/hotsite-config-repository.port';
import { TENANT_REPOSITORY } from './application/ports/tenant-repository.port';
import { GetHotsiteBookingPickerUseCase } from './application/use-cases/get-hotsite-booking-picker.use-case';
import { GetTenantBillingInfoUseCase } from './application/use-cases/get-tenant-billing-info.use-case';
import { GetTenantByIdUseCase } from './application/use-cases/get-tenant-by-id.use-case';
import { ListTenantsCreatedBeforeUseCase } from './application/use-cases/list-tenants-created-before.use-case';
import { GetTenantsUseCase } from './application/use-cases/get-tenants.use-case';
import { GetTenantBusinessHoursForUpdateUseCase } from './application/use-cases/get-tenant-business-hours-for-update.use-case';
import { PLATFORM_OWNER_POLICY, PlatformOwnerPolicy } from './domain/platform-owner.policy';
import { HotsiteConfigEntity } from './infrastructure/entities/hotsite-config.entity';
import { TenantEntity } from './infrastructure/entities/tenant.entity';
import { FrontendRevalidationAdapter } from './infrastructure/frontend-revalidation/frontend-revalidation.adapter';
import { PlatformTenantDirectoryAdapter } from './infrastructure/cross-context/platform-tenant-directory.adapter';
import { PlatformTenantSettingsAdapter } from './infrastructure/cross-context/platform-tenant-settings.adapter';
import { CachingTenantRepository } from './infrastructure/repositories/caching-tenant.repository';
import { TypeOrmHotsiteConfigRepository } from './infrastructure/repositories/typeorm-hotsite-config.repository';
import { TypeOrmTenantRepository } from './infrastructure/repositories/typeorm-tenant.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([TenantEntity, HotsiteConfigEntity]),
    SharedCacheModule,
    ApplicationConfigModule,
  ],
  providers: [
    TypeOrmTenantRepository,
    CachingTenantRepository,
    { provide: TENANT_REPOSITORY, useClass: CachingTenantRepository },
    { provide: TENANT_SETTINGS_PORT, useClass: PlatformTenantSettingsAdapter },
    { provide: TENANT_DIRECTORY_PORT, useClass: PlatformTenantDirectoryAdapter },
    // Read-only (GetHotsiteBookingPickerUseCase) — the uncached repository is enough, no write path here.
    { provide: HOTSITE_CONFIG_REPOSITORY, useClass: TypeOrmHotsiteConfigRepository },
    { provide: FRONTEND_REVALIDATION_PORT, useClass: FrontendRevalidationAdapter },
    GetTenantByIdUseCase,
    GetTenantsUseCase,
    GetTenantBusinessHoursForUpdateUseCase,
    GetHotsiteBookingPickerUseCase,
    GetTenantBillingInfoUseCase,
    ListTenantsCreatedBeforeUseCase,
    {
      // Unset means nobody is the owner (UC-131). The only input is the owner slug.
      provide: PLATFORM_OWNER_POLICY,
      useFactory: (config: IApplicationConfig) =>
        new PlatformOwnerPolicy(config.getOptional('PLATFORM_OWNER_TENANT_SLUG')),
      inject: [APPLICATION_CONFIG],
    },
  ],
  exports: [
    GetTenantByIdUseCase,
    GetTenantBillingInfoUseCase,
    ListTenantsCreatedBeforeUseCase,
    GetTenantsUseCase,
    GetTenantBusinessHoursForUpdateUseCase,
    GetHotsiteBookingPickerUseCase,
    TENANT_SETTINGS_PORT,
    TENANT_DIRECTORY_PORT,
    FRONTEND_REVALIDATION_PORT,
    PLATFORM_OWNER_POLICY,
  ],
})
export class PlatformSettingsModule {}
