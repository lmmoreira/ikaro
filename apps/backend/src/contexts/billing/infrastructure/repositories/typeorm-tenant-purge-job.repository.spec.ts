import type { EntityManager, Repository } from 'typeorm';
import {
  TenantPurgeJobEntityBuilder,
  TenantPurgeStepEntityBuilder,
} from '../../../../test/builders/billing';
import { runWithEntityManager } from '../../../../shared/infrastructure/transaction-context';
import type { TenantPurgeJobEntity } from '../entities/tenant-purge-job.entity';
import { TenantPurgeStepEntity } from '../entities/tenant-purge-step.entity';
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
  describe('findLatestByTenantIds (operator list, M27-S18)', () => {
    const builderFor = (jobs: TenantPurgeJobEntity[]) => {
      const qb = {
        distinctOn: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue(jobs),
      };
      return qb;
    };

    it('answers [] for no tenant ids without reading', async () => {
      const manager = { createQueryBuilder: jest.fn() } as unknown as EntityManager;
      const repo = new TypeOrmTenantPurgeJobRepository(
        { manager } as unknown as Repository<TenantPurgeJobEntity>,
        new FixedClock(),
      );

      await expect(repo.findLatestByTenantIds([])).resolves.toEqual([]);
      expect(manager.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('reads the newest job per tenant once, then pairs each job with only its own steps', async () => {
      const a = new TenantPurgeJobEntityBuilder().build();
      const b = new TenantPurgeJobEntityBuilder().build();
      const stepA = new TenantPurgeStepEntityBuilder()
        .withTenantId(a.tenantId)
        .withJobId(a.id)
        .withParticipant('BOOKING')
        .build();
      // Same job id under another tenant: the paired read must not hand it to `a`.
      const strayStep = new TenantPurgeStepEntityBuilder()
        .withTenantId(b.tenantId)
        .withJobId(a.id)
        .withParticipant('STAFF')
        .build();
      const qb = builderFor([a, b]);
      const find = jest.fn().mockResolvedValue([stepA, strayStep]);
      const manager = {
        createQueryBuilder: jest.fn().mockReturnValue(qb),
        find,
      } as unknown as EntityManager;
      const repo = new TypeOrmTenantPurgeJobRepository(
        { manager } as unknown as Repository<TenantPurgeJobEntity>,
        new FixedClock(),
      );

      const jobs = await repo.findLatestByTenantIds([a.tenantId, b.tenantId]);

      expect(qb.distinctOn).toHaveBeenCalledWith(['job.tenantId']);
      expect(qb.where).toHaveBeenCalledWith('job.tenantId IN (:...tenantIds)', {
        tenantIds: [a.tenantId, b.tenantId],
      });
      expect(find).toHaveBeenCalledWith(TenantPurgeStepEntity, expect.anything());
      expect(jobs.map((job) => job.tenantId)).toEqual([a.tenantId, b.tenantId]);
      expect(jobs[0].steps.map((step) => step.participant)).toEqual(['BOOKING']);
      expect(jobs[1].steps).toEqual([]);
    });

    it('does not read steps when no tenant has a job, and uses the ambient transaction manager', async () => {
      const qb = builderFor([]);
      const find = jest.fn();
      const ambient = {
        createQueryBuilder: jest.fn().mockReturnValue(qb),
        find,
      } as unknown as EntityManager;
      const repo = new TypeOrmTenantPurgeJobRepository(
        { manager: {} } as unknown as Repository<TenantPurgeJobEntity>,
        new FixedClock(),
      );

      const jobs = await runWithEntityManager(ambient, () => repo.findLatestByTenantIds(['t-1']));

      expect(jobs).toEqual([]);
      expect(find).not.toHaveBeenCalled();
    });
  });
});
