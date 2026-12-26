import { EntityManager, Repository } from 'typeorm';
import {
  TenantPurgeWorkEntityBuilder,
  TenantPurgeWorkRecordBuilder,
} from '../../../test/builders/shared';
import { runWithEntityManager } from '../transaction-context';
import { TenantPurgeWorkEntity } from './tenant-purge-work.entity';
import { TypeOrmTenantPurgeWorkRepository } from './typeorm-tenant-purge-work.repository';

describe('TypeOrmTenantPurgeWorkRepository', () => {
  const now = new Date('2026-12-01T10:00:00.000Z');
  const key = { tenantId: 'tenant-1', jobId: 'job-1', participant: 'BOOKING' } as const;
  let pooled: { query: jest.Mock };
  let repo: TypeOrmTenantPurgeWorkRepository;

  beforeEach(() => {
    pooled = { query: jest.fn().mockResolvedValue(undefined) };
    repo = new TypeOrmTenantPurgeWorkRepository({
      manager: pooled,
    } as unknown as Repository<TenantPurgeWorkEntity>);
  });

  it('findForUpdate outside a transaction throws instead of taking a lock that is released at once', async () => {
    await expect(repo.findForUpdate(key)).rejects.toThrow(/active transaction/);
  });

  it('findForUpdate locks the row on the ambient manager and maps the BIGINT generation to a number', async () => {
    const entity = new TenantPurgeWorkEntityBuilder()
      .withTenantId(key.tenantId)
      .withJobId(key.jobId)
      .withParticipant(key.participant)
      .withCounts({ t: 2 })
      .withLeaseGeneration(7)
      .build();
    const manager = { findOne: jest.fn().mockResolvedValue(entity) } as unknown as EntityManager;

    const record = await runWithEntityManager(manager, () => repo.findForUpdate(key));

    expect(record).toMatchObject({ ...key, counts: { t: 2 }, leaseGeneration: 7 });
    expect(manager.findOne).toHaveBeenCalledWith(TenantPurgeWorkEntity, {
      where: { tenantId: 'tenant-1', jobId: 'job-1', participant: 'BOOKING' },
      lock: { mode: 'pessimistic_write' },
    });
  });

  it('find reads without a lock, on the ambient manager when there is one and the pooled one otherwise', async () => {
    const entity = new TenantPurgeWorkEntityBuilder()
      .withTenantId(key.tenantId)
      .withJobId(key.jobId)
      .withParticipant(key.participant)
      .withLeaseGeneration(3)
      .build();
    const findOne = jest.fn().mockResolvedValue(entity);
    // One-method stubs cast once, the repo-wide boundary for an adapter unit spec; the behaviour is
    // proven against real Postgres by the adapter's integration spec.
    const manager = { findOne } as unknown as EntityManager;
    const pooledRepo = new TypeOrmTenantPurgeWorkRepository({
      manager,
    } as unknown as Repository<TenantPurgeWorkEntity>);

    // Outside a transaction there is no ambient manager and it still works (findForUpdate throws).
    await expect(pooledRepo.find(key)).resolves.toMatchObject({ ...key, leaseGeneration: 3 });
    expect(findOne).toHaveBeenCalledWith(TenantPurgeWorkEntity, {
      where: { tenantId: 'tenant-1', jobId: 'job-1', participant: 'BOOKING' },
    });
    expect(findOne.mock.calls[0][1]).not.toHaveProperty('lock');

    findOne.mockResolvedValue(null);
    await expect(pooledRepo.find(key)).resolves.toBeNull();
  });

  it('findForUpdate answers null when the row is absent', async () => {
    const manager = { findOne: jest.fn().mockResolvedValue(null) } as unknown as EntityManager;
    await expect(runWithEntityManager(manager, () => repo.findForUpdate(key))).resolves.toBeNull();
  });

  it('createIfAbsent uses the ambient manager when there is one and the pooled one otherwise', async () => {
    const ambient = { query: jest.fn().mockResolvedValue(undefined) } as unknown as EntityManager;

    await runWithEntityManager(ambient, () => repo.createIfAbsent(key, now));
    expect(ambient.query).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT'), [
      'tenant-1',
      'job-1',
      'BOOKING',
      now,
    ]);
    expect(pooled.query).not.toHaveBeenCalled();

    await repo.createIfAbsent(key, now);
    expect(pooled.query).toHaveBeenCalledTimes(1);
  });

  it('save writes every mutable column, JSON-encoded, keyed by the full primary key', async () => {
    const record = new TenantPurgeWorkRecordBuilder()
      .withCounts({ t: 3 })
      .withLeaseGeneration(2)
      .build();

    await repo.save(record, now);

    const [sql, params] = pooled.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('WHERE "tenant_id" = $1 AND "job_id" = $2 AND "participant" = $3');
    expect(params.slice(0, 3)).toEqual([record.tenantId, record.jobId, record.participant]);
    expect(params[3]).toBe('{"t":3}');
    expect(params[6]).toBe(2);
    expect(params[8]).toBeNull();
    expect(params).toHaveLength(11);
    expect(params[10]).toBe(now);
  });
  describe('latestUpdatedAtByJobs (operator list, M27-S18)', () => {
    const queryBuilderReturning = (rows: unknown[]) => {
      const qb = {
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        addGroupBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue(rows),
      };
      return qb;
    };

    it('answers [] for no jobs without reading', async () => {
      await expect(repo.latestUpdatedAtByJobs([])).resolves.toEqual([]);
    });

    it('groups per (tenant, job) and keeps only the asked pairs, not a cross-tenant combination', async () => {
      const latest = new Date('2026-12-01T09:00:00.000Z');
      const qb = queryBuilderReturning([
        { tenantId: 'tenant-a', jobId: 'job-a', latest },
        // The two IN lists also match tenant A with tenant B's job: never asked, must be dropped.
        { tenantId: 'tenant-a', jobId: 'job-b', latest },
      ]);
      const manager = {
        createQueryBuilder: jest.fn().mockReturnValue(qb),
      } as unknown as EntityManager;

      const rows = await runWithEntityManager(manager, () =>
        repo.latestUpdatedAtByJobs([
          { tenantId: 'tenant-a', jobId: 'job-a' },
          { tenantId: 'tenant-b', jobId: 'job-b' },
        ]),
      );

      expect(rows).toEqual([{ tenantId: 'tenant-a', jobId: 'job-a', latest }]);
      expect(qb.where).toHaveBeenCalledWith('work.tenant_id IN (:...tenantIds)', {
        tenantIds: ['tenant-a', 'tenant-b'],
      });
      expect(qb.andWhere).toHaveBeenCalledWith('work.job_id IN (:...jobIds)', {
        jobIds: ['job-a', 'job-b'],
      });
      expect(qb.groupBy).toHaveBeenCalledWith('work.tenant_id');
    });
  });
});
