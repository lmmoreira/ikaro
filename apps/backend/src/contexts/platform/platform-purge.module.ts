import { Module } from '@nestjs/common';
import { StorageModule } from '../../shared/infrastructure/storage.module';
import { PurgeTenantRootUseCase } from './application/use-cases/purge-tenant-root.use-case';
import { PurgeTenantStorageUseCase } from './application/use-cases/purge-tenant-storage.use-case';
import { TenantPurgeRootRequestedPlatformHandler } from './infrastructure/events/tenant-purge-root-requested-platform.handler';
import { TenantPurgeStorageHandler } from './infrastructure/events/tenant-purge-storage.handler';
import { PlatformModule } from './platform.module';

// The tenant purge's Platform steps (UC-132): the PLATFORM root step (M27-S14) and the STORAGE
// step (M27-S05, which needs `StorageModule` for `STORAGE_SERVICE`). A module of its own, imported by
// `AppModule` only, because its use case needs the global purge kit and Billing's failure recorder:
// inside `PlatformModule` every test app and context module that imports Platform would have to
// provide them too. The Platform repositories it erases come from `PlatformModule`'s exports.
@Module({
  imports: [PlatformModule, StorageModule],
  providers: [
    PurgeTenantRootUseCase,
    TenantPurgeRootRequestedPlatformHandler,
    PurgeTenantStorageUseCase,
    TenantPurgeStorageHandler,
  ],
})
export class PlatformPurgeModule {}
