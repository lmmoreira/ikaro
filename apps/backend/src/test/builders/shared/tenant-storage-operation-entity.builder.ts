import { uuidv7 } from '../../../shared/domain/uuid-v7';
import { TenantStorageOperationEntity } from '../../../shared/infrastructure/storage-operations/tenant-storage-operation.entity';

export class TenantStorageOperationEntityBuilder {
  private tenantId = uuidv7();
  private readonly id = uuidv7();
  private storagePath = 'tmp/tenant/upload/photo.jpg';
  private readonly bucket: 'private' | 'public' = 'private';
  private status: 'RESERVED' | 'READY' | 'PROMOTING' = 'RESERVED';
  private generation: string | null = null;
  private expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  private readonly createdAt = new Date();

  withTenantId(tenantId: string): this {
    this.tenantId = tenantId;
    return this;
  }

  withStoragePath(storagePath: string): this {
    this.storagePath = storagePath;
    return this;
  }

  ready(generation: string): this {
    this.status = 'READY';
    this.generation = generation;
    return this;
  }

  promoting(generation: string): this {
    this.status = 'PROMOTING';
    this.generation = generation;
    return this;
  }

  withExpiresAt(expiresAt: Date): this {
    this.expiresAt = expiresAt;
    return this;
  }

  build(): TenantStorageOperationEntity {
    const e = new TenantStorageOperationEntity();
    e.tenantId = this.tenantId;
    e.id = this.id;
    e.storagePath = this.storagePath;
    e.bucket = this.bucket;
    e.status = this.status;
    e.generation = this.generation;
    e.expiresAt = this.expiresAt;
    e.createdAt = this.createdAt;
    return e;
  }
}
