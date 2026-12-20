import type { Repository } from 'typeorm';
import type { TenantPurgeJobEntity } from '../entities/tenant-purge-job.entity';
import { FixedClock } from '../../../../test/infrastructure/fixed-clock';
import { TypeOrmTenantPurgeJobRepository } from './typeorm-tenant-purge-job.repository';

describe('TypeOrmTenantPurgeJobRepository', () => {
  it('findByIdForUpdate (B-J1) throws outside an active transaction', async () => {
    // A partial test double: the method under test throws before it touches the repository, so a
    // full TypeORM `Repository` (which has no typed partial form) is not needed.
    const repo = new TypeOrmTenantPurgeJobRepository(
      { manager: {} } as unknown as Repository<TenantPurgeJobEntity>,
      new FixedClock(),
    );

    await expect(repo.findByIdForUpdate('tenant-1', 'job-1')).rejects.toThrow(
      'findByIdForUpdate must be called inside an active transaction',
    );
  });
});
