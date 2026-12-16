import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TENANT_PURGE_WORK_REPOSITORY } from '../../ports/tenant-purge-work-repository.port';
import { BatchEraser } from '../../purge/batch-eraser';
import { TenantPurgeCompletionPublisher } from '../../purge/tenant-purge-completion.publisher';
import { TenantPurgeWorkService } from '../../purge/tenant-purge-work.service';
import { TenantPurgeWorkTransitions } from '../../purge/tenant-purge-work.transitions';
import { TenantPurgeWorkEntity } from './tenant-purge-work.entity';
import { TypeOrmTenantPurgeWorkRepository } from './typeorm-tenant-purge-work.repository';

// @Global(), like InboxModule: nine participants in seven contexts inject the work service, the
// eraser and the completion publisher without each importing this module. It needs
// TENANT_PURGE_DISPATCH_VALIDATOR from the (global) BillingModule, TRANSACTION_MANAGER, CLOCK and
// OUTBOX_PUBLISHER from their global modules. Imported once in AppModule.
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([TenantPurgeWorkEntity])],
  providers: [
    { provide: TENANT_PURGE_WORK_REPOSITORY, useClass: TypeOrmTenantPurgeWorkRepository },
    BatchEraser,
    TenantPurgeCompletionPublisher,
    TenantPurgeWorkTransitions,
    TenantPurgeWorkService,
  ],
  exports: [
    TENANT_PURGE_WORK_REPOSITORY,
    BatchEraser,
    TenantPurgeCompletionPublisher,
    TenantPurgeWorkService,
  ],
})
export class TenantPurgeKitModule {}
