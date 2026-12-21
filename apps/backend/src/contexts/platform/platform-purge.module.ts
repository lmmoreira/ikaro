import { Module } from '@nestjs/common';
import { PurgeTenantRootUseCase } from './application/use-cases/purge-tenant-root.use-case';
import { TenantPurgeRootRequestedPlatformHandler } from './infrastructure/events/tenant-purge-root-requested-platform.handler';
import { PlatformModule } from './platform.module';

// The tenant purge's PLATFORM root step (UC-132, M27-S14). A module of its own, imported by
// `AppModule` only, because its use case needs the global purge kit and Billing's failure recorder:
// inside `PlatformModule` every test app and context module that imports Platform would have to
// provide them too. The Platform repositories it erases come from `PlatformModule`'s exports.
@Module({
  imports: [PlatformModule],
  providers: [PurgeTenantRootUseCase, TenantPurgeRootRequestedPlatformHandler],
})
export class PlatformPurgeModule {}
