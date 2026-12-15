import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type {
  ITenantStorageOperationRepository,
  TenantStorageOperation,
} from '../../ports/tenant-storage-operation-repository.port';
import { getActiveEntityManager } from '../transaction-context';
import { TenantStorageOperationEntity } from './tenant-storage-operation.entity';

@Injectable()
export class TypeOrmTenantStorageOperationRepository implements ITenantStorageOperationRepository {
  constructor(
    @InjectRepository(TenantStorageOperationEntity)
    private readonly repo: Repository<TenantStorageOperationEntity>,
  ) {}

  private get repository(): Repository<TenantStorageOperationEntity> {
    const manager = getActiveEntityManager();
    return manager ? manager.getRepository(TenantStorageOperationEntity) : this.repo;
  }

  async insertReserved(
    operation: Omit<TenantStorageOperation, 'status' | 'generation'>,
  ): Promise<void> {
    await this.repository.insert({
      tenantId: operation.tenantId,
      id: operation.id,
      storagePath: operation.storagePath,
      bucket: operation.bucket,
      status: 'RESERVED',
      generation: null,
      expiresAt: operation.expiresAt,
      createdAt: new Date(),
    });
  }

  async markReady(tenantId: string, id: string, generation: string): Promise<boolean> {
    const result = await this.repository.update(
      { tenantId, id, status: 'RESERVED' },
      { status: 'READY', generation },
    );
    return (result.affected ?? 0) > 0;
  }

  async deleteExpired(tenantId: string, before: Date): Promise<number> {
    const result = await this.repository
      .createQueryBuilder()
      .delete()
      .where('tenant_id = :tenantId AND expires_at < :before', { tenantId, before })
      .execute();
    return result.affected ?? 0;
  }

  async countOutstanding(tenantId: string, now: Date): Promise<number> {
    return this.repository
      .createQueryBuilder('op')
      .where('op.tenant_id = :tenantId AND op.expires_at >= :now', { tenantId, now })
      .getCount();
  }
}
