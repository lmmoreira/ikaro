import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { uuidv7 } from '../../domain/uuid-v7';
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

  async beginPromotions(
    tenantId: string,
    promotions: ReadonlyArray<{ storagePath: string; generation: string }>,
    expiresAt: Date,
  ): Promise<void> {
    if (promotions.length === 0) return;
    const createdAt = new Date();
    await this.repository
      .createQueryBuilder()
      .insert()
      .values(
        promotions.map(({ storagePath, generation }) => ({
          tenantId,
          id: uuidv7(),
          storagePath,
          bucket: 'private' as const,
          status: 'PROMOTING' as const,
          generation,
          expiresAt,
          createdAt,
        })),
      )
      .orUpdate(['status', 'generation', 'expires_at'], ['tenant_id', 'storage_path'])
      .execute();
  }

  async settle(tenantId: string, storagePath: string): Promise<void> {
    await this.repository.delete({ tenantId, storagePath });
  }

  async deleteExpired(tenantId: string, before: Date): Promise<number> {
    const result = await this.repository
      .createQueryBuilder()
      .delete()
      .where("tenant_id = :tenantId AND status = 'READY' AND expires_at < :before", {
        tenantId,
        before,
      })
      .execute();
    return result.affected ?? 0;
  }

  async countOutstanding(tenantId: string, now: Date): Promise<number> {
    return this.repository
      .createQueryBuilder('op')
      .where(
        "op.tenant_id = :tenantId AND (op.status IN ('RESERVED', 'PROMOTING') OR op.expires_at >= :now)",
        { tenantId, now },
      )
      .getCount();
  }
}
