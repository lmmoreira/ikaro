import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EntityManager, QueryFailedError, Repository } from 'typeorm';
import { StaffBuilder, StaffEntityBuilder } from '../../../../test/builders/staff/index';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { runWithEntityManager } from '../../../../shared/infrastructure/transaction-context';
import { OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import { Staff } from '../../domain/staff.aggregate';
import { StaffAlreadyExistsError } from '../../domain/errors/staff-domain.error';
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
  describe('linkGoogleAccount (update-only)', () => {
    function updateBuilder(affected: number | undefined) {
      const builder = {
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected }),
      };
      const manager = { createQueryBuilder: jest.fn().mockReturnValue(builder) };
      return { builder, manager: manager as unknown as EntityManager };
    }
    const linked = () =>
      new StaffBuilder().withTenantId('tenant-1').withEmail('ana@lavacar.com.br').build();

    it('updates only the Google link of the row of that tenant and never saves', async () => {
      const { builder, manager } = updateBuilder(1);
      const staff = linked();
      staff.linkGoogleAccount('google-sub-1', 'Ana Silva');

      const result = await runWithEntityManager(manager, () => repo.linkGoogleAccount(staff));

      expect(result).toBe(true);
      expect(builder.set).toHaveBeenCalledWith({
        googleOAuthId: 'google-sub-1',
        name: 'Ana Silva',
        updatedAt: staff.updatedAt,
      });
      expect(builder.where).toHaveBeenCalledWith('id = :id AND tenant_id = :tenantId', {
        id: staff.id,
        tenantId: 'tenant-1',
      });
      expect(ormRepo.save).not.toHaveBeenCalled();
    });

    it('maps a unique-key violation (23505) to StaffAlreadyExistsError and rethrows anything else', async () => {
      const { builder, manager } = updateBuilder(1);
      const staff = linked();
      const unique = Object.assign(new QueryFailedError('UPDATE', [], new Error('dup')), {
        code: '23505',
      });
      builder.execute.mockRejectedValueOnce(unique);
      await expect(
        runWithEntityManager(manager, () => repo.linkGoogleAccount(staff)),
      ).rejects.toThrow(StaffAlreadyExistsError);

      const boom = new Error('connection lost');
      builder.execute.mockRejectedValueOnce(boom);
      await expect(runWithEntityManager(manager, () => repo.linkGoogleAccount(staff))).rejects.toBe(
        boom,
      );
    });

    it('returns false when the row no longer exists', async () => {
      const { manager } = updateBuilder(0);
      const staff = linked();

      expect(await runWithEntityManager(manager, () => repo.linkGoogleAccount(staff))).toBe(false);
    });
  });
});
