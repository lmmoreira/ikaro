import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenantUploadService } from '../application/services/tenant-upload.service';
import { TENANT_STORAGE_OPERATION_REPOSITORY } from '../ports/tenant-storage-operation-repository.port';
import { StorageModule } from './storage.module';
import { TenantStorageOperationEntity } from './storage-operations/tenant-storage-operation.entity';
import { TypeOrmTenantStorageOperationRepository } from './storage-operations/typeorm-tenant-storage-operation.repository';

// Booking (attachments) and Platform (hotsite images) both hand out signed uploads and promote
// them, so the service belongs to neither context; each imports this module. It relies on the
// @Global TenantAdmissionModule for TENANT_ADMITTED_TRANSACTION.
@Module({
  imports: [StorageModule, TypeOrmModule.forFeature([TenantStorageOperationEntity])],
  providers: [
    {
      provide: TENANT_STORAGE_OPERATION_REPOSITORY,
      useClass: TypeOrmTenantStorageOperationRepository,
    },
    TenantUploadService,
  ],
  exports: [TenantUploadService, TENANT_STORAGE_OPERATION_REPOSITORY],
})
export class TenantUploadModule {}
