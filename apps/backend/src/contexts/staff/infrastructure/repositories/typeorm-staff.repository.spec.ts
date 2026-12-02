import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { StaffEntityBuilder } from '../../../../test/builders/staff/index';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { runWithEntityManager } from '../../../../shared/infrastructure/transaction-context';
import { OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import { Staff } from '../../domain/staff.aggregate';
import { StaffEntity } from '../entities/staff.entity';
import { TypeOrmStaffRepository } from './typeorm-staff.repository';

describe('TypeOrmStaffRepository', () => {
  let repo: TypeOrmStaffRepository;
  let ormRepo: jest.Mocked<Repository<StaffEntity>>;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        TypeOrmStaffRepository,
        {
          provide: getRepositoryToken(StaffEntity),
          useValue: {
            findOne: jest.fn(),
            find: jest.fn(),
            findAndCount: jest.fn(),
            createQueryBuilder: jest.fn(),
            count: jest.fn(),
            save: jest.fn(),
          },
        },
        { provide: OUTBOX_PUBLISHER, useValue: new InMemoryEventBus() },
      ],
    }).compile();

    repo = moduleRef.get(TypeOrmStaffRepository);
    ormRepo = moduleRef.get(getRepositoryToken(StaffEntity));
  });

  it('findByTenantAndOAuthId returns null when no row found', async () => {
    ormRepo.findOne.mockResolvedValue(null);
    const result = await repo.findByTenantAndOAuthId('tenant-1', 'sub-1');
    expect(result).toBeNull();
  });

  it('findByTenantAndOAuthId maps entity to domain aggregate with VO-typed email', async () => {
    const entity = new StaffEntityBuilder()
      .withTenantId('tenant-1')
      .withGoogleOAuthId('google-sub-1')
      .withEmail('gerente@lavacar.com.br')
      .withRole('MANAGER')
      .withIsActive(true)
      .build();
    ormRepo.findOne.mockResolvedValue(entity);

    const result = await repo.findByTenantAndOAuthId('tenant-1', 'google-sub-1');

    expect(result).toBeInstanceOf(Staff);
    expect(result!.email.address).toBe('gerente@lavacar.com.br');
    expect(result!.tenantId).toBe('tenant-1');
    expect(result!.role).toBe('MANAGER');
    expect(result!.isActive).toBe(true);
    expect(result!.googleOAuthId).toBe('google-sub-1');
  });

  it('findByTenantAndOAuthId maps entity with null googleOAuthId', async () => {
    const entity = new StaffEntityBuilder().withGoogleOAuthId(null).withIsActive(false).build();
    ormRepo.findOne.mockResolvedValue(entity);

    const result = await repo.findByTenantAndOAuthId('tenant-1', 'sub-1');

    expect(result).toBeInstanceOf(Staff);
    expect(result!.googleOAuthId).toBeNull();
    expect(result!.isActive).toBe(false);
  });

  it('findAllByGoogleOAuthId returns empty array when no rows found', async () => {
    ormRepo.find.mockResolvedValue([]);
    const result = await repo.findAllByGoogleOAuthId('unknown-sub');
    expect(result).toEqual([]);
  });

  it('findAllByGoogleOAuthId returns array of mapped Staff when found', async () => {
    const entity = new StaffEntityBuilder()
      .withGoogleOAuthId('google-sub-1')
      .withIsActive(true)
      .withRole('MANAGER')
      .build();
    ormRepo.find.mockResolvedValue([entity]);

    const result = await repo.findAllByGoogleOAuthId('google-sub-1');

    expect(result).toHaveLength(1);
    expect(result[0]).toBeInstanceOf(Staff);
    expect(result[0].googleOAuthId).toBe('google-sub-1');
    expect(result[0].isActive).toBe(true);
    expect(result[0].role).toBe('MANAGER');
  });

  it('findByTenantAndEmail returns null when not found', async () => {
    ormRepo.findOne.mockResolvedValue(null);
    const result = await repo.findByTenantAndEmail('tenant-1', 'a@b.com');
    expect(result).toBeNull();
  });

  it('findById returns null when not found', async () => {
    ormRepo.findOne.mockResolvedValue(null);
    const result = await repo.findById('some-id', 'tenant-1');
    expect(result).toBeNull();
  });

  it('findAllByTenant returns mapped domain objects with total', async () => {
    const entities = [
      new StaffEntityBuilder().withId('id-1').withEmail('a@b.com').build(),
      new StaffEntityBuilder().withId('id-2').withEmail('c@d.com').build(),
    ];
    const query = {
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([entities, 2]),
    };
    ormRepo.createQueryBuilder.mockReturnValue(query as never);

    const result = await repo.findAllByTenant('tenant-1', { limit: 50, offset: 0 });

    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toBeInstanceOf(Staff);
    expect(result.items[1]).toBeInstanceOf(Staff);
    expect(result.total).toBe(2);
    expect(query.where).toHaveBeenCalledWith('staff.tenantId = :tenantId', {
      tenantId: 'tenant-1',
    });
  });

  it('countActiveManagersByTenant returns count', async () => {
    ormRepo.count.mockResolvedValue(2);
    const result = await repo.countActiveManagersByTenant('tenant-1');
    expect(result).toBe(2);
  });

  it('locks the active manager rows in id order inside a transaction and counts them', async () => {
    const query = jest.fn().mockResolvedValue([{ id: 'a' }, { id: 'b' }]);

    const result = await runWithEntityManager({ query } as unknown as EntityManager, () =>
      repo.countActiveManagersByTenant('tenant-1'),
    );

    expect(result).toBe(2);
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/ORDER BY id\s+FOR UPDATE/);
    expect(params).toEqual(['tenant-1']);
    expect(ormRepo.count).not.toHaveBeenCalled();
  });

  describe('findByTenantAndEmailForUpdate', () => {
    // A partial EntityManager: `findOne` is the only member the method under test calls, as the
    // countActiveManagersByTenant test above passes only `query`; a full double of the manager has no
    // cheap form. The cast is repeated in the two tests below for that reason.
    it('refuses to run outside a transaction, where the row lock would be silently void', async () => {
      await expect(repo.findByTenantAndEmailForUpdate('tenant-1', 'a@b.com')).rejects.toThrow(
        'must be called inside an active transaction',
      );
      expect(ormRepo.findOne).not.toHaveBeenCalled();
    });

    it('reads the one row through the transaction manager with a pessimistic write lock', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId('tenant-1')
        .withEmail('dona@lavacar.com.br')
        .withRole('MANAGER')
        .build();
      const findOne = jest.fn().mockResolvedValue(entity);

      const result = await runWithEntityManager({ findOne } as unknown as EntityManager, () =>
        repo.findByTenantAndEmailForUpdate('tenant-1', 'dona@lavacar.com.br'),
      );

      expect(result).toBeInstanceOf(Staff);
      expect(result!.email.address).toBe('dona@lavacar.com.br');
      expect(findOne).toHaveBeenCalledWith(StaffEntity, {
        where: { tenantId: 'tenant-1', email: 'dona@lavacar.com.br' },
        lock: { mode: 'pessimistic_write' },
      });
      expect(ormRepo.findOne).not.toHaveBeenCalled();
    });

    it('returns null when the row does not exist', async () => {
      const findOne = jest.fn().mockResolvedValue(null);

      const result = await runWithEntityManager({ findOne } as unknown as EntityManager, () =>
        repo.findByTenantAndEmailForUpdate('tenant-1', 'nobody@lavacar.com.br'),
      );

      expect(result).toBeNull();
    });
  });

  it('save maps domain to entity and calls repo.save with string email', async () => {
    ormRepo.save.mockResolvedValue(new StaffEntityBuilder().build());
    const staff = Staff.invite(
      'tenant-1',
      'ana@lavacar.com.br',
      'STAFF',
      'Ana Silva',
      null,
      'corr-test',
    );
    await repo.save(staff);
    expect(ormRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'ana@lavacar.com.br', tenantId: 'tenant-1' }),
    );
  });
});
