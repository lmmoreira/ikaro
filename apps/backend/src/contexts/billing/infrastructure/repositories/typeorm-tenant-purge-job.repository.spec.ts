import type { Repository } from 'typeorm';
import type { TenantPurgeJobEntity } from '../entities/tenant-purge-job.entity';
import { TypeOrmTenantPurgeJobRepository } from './typeorm-tenant-purge-job.repository';

describe('TypeOrmTenantPurgeJobRepository', () => {
  it('findByIdForUpdate (B-J1) throws outside an active transaction', async () => {
    const repo = new TypeOrmTenantPurgeJobRepository({
      manager: {},
    } as unknown as Repository<TenantPurgeJobEntity>);

    await expect(repo.findByIdForUpdate('tenant-1', 'job-1')).rejects.toThrow(
      'findByIdForUpdate must be called inside an active transaction',
    );
  });
});
