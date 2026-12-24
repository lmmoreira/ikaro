import { DataSource } from 'typeorm';
import { createTestDataSource } from '../../../../test/test-datasource';
import { StaffBuilder } from '../../../../test/builders/staff/index';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { Staff } from '../../domain/staff.aggregate';
import { StaffEntity } from '../entities/staff.entity';
import { TypeOrmStaffRepository } from './typeorm-staff.repository';

describe('TypeOrmStaffRepository (integration)', () => {
  let dataSource: DataSource;
  let repo: TypeOrmStaffRepository;

  beforeAll(async () => {
    dataSource = await createTestDataSource();
    repo = new TypeOrmStaffRepository(
      dataSource.getRepository(StaffEntity),
      new InMemoryEventBus(),
    );
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it('creates and retrieves a staff member — all fields survive the round-trip', async () => {
    const staff = new StaffBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000020')
      .withEmail('gerente@lavacar-m03s02.com.br')
      .withRole('MANAGER')
      .build();

    await repo.save(staff);

    const found = await repo.findByTenantAndEmail(
      '00000000-0000-0000-0000-000000000020',
      'gerente@lavacar-m03s02.com.br',
    );
    expect(found).not.toBeNull();
    expect(found!.id).toBe(staff.id);
    expect(found!.role).toBe('MANAGER');
    expect(found!.isActive).toBe(true);
    expect(found!.googleOAuthId).toBeNull();
  });

  it('activate sets googleOAuthId, name, and isActive=true — all persist correctly', async () => {
    const staff = new StaffBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000021')
      .withEmail('staff@lavacar-m03s02.com.br')
      .withRole('STAFF')
      .build();
    await repo.save(staff);

    staff.linkGoogleAccount('google-sub-m03s02-activate', 'Staff Ativado');
    await repo.save(staff);

    const found = await repo.findByTenantAndOAuthId(
      '00000000-0000-0000-0000-000000000021',
      'google-sub-m03s02-activate',
    );
    expect(found).not.toBeNull();
    expect(found!.googleOAuthId).toBe('google-sub-m03s02-activate');
    expect(found!.name).toBe('Staff Ativado');
    expect(found!.isActive).toBe(true);
  });

  it('multi-tenant: same google_oauth_id in different tenants is allowed (per-tenant unique index)', async () => {
    const sharedSub = 'google-sub-m03s02-multi-tenant';

    const staffA = new StaffBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000022')
      .withEmail('a@tenanta.com.br')
      .withGoogleOAuthId(sharedSub)
      .build();
    await repo.save(staffA);

    const staffB = new StaffBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000023')
      .withEmail('a@tenantb.com.br')
      .withGoogleOAuthId(sharedSub)
      .build();

    await expect(repo.save(staffB)).resolves.toBeUndefined();

    const foundA = await repo.findByTenantAndOAuthId(
      '00000000-0000-0000-0000-000000000022',
      sharedSub,
    );
    const foundB = await repo.findByTenantAndOAuthId(
      '00000000-0000-0000-0000-000000000023',
      sharedSub,
    );
    expect(foundA?.id).toBe(staffA.id);
    expect(foundA?.tenantId).toBe('00000000-0000-0000-0000-000000000022');
    expect(foundB?.id).toBe(staffB.id);
    expect(foundB?.tenantId).toBe('00000000-0000-0000-0000-000000000023');
  });

  it('multiple null googleOAuthId rows in the same tenant are allowed (invited but not yet activated)', async () => {
    const staffA = new StaffBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000024')
      .withEmail('invite1@lavacar.com.br')
      .build();
    const staffB = new StaffBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000024')
      .withEmail('invite2@lavacar.com.br')
      .build();

    await repo.save(staffA);
    await expect(repo.save(staffB)).resolves.toBeUndefined();
  });

  it('findById returns null for wrong tenant (isolation)', async () => {
    const staff = new StaffBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000025')
      .withEmail('iso@lavacar.com.br')
      .build();
    await repo.save(staff);

    const wrongTenant = await repo.findById(staff.id, '00000000-0000-0000-0000-000000000099');
    expect(wrongTenant).toBeNull();
  });

  it('findAllByTenant returns only staff for the given tenant with pagination', async () => {
    const tenantId = '00000000-0000-0000-0000-000000000026';

    const s1 = new StaffBuilder().withTenantId(tenantId).withEmail('s1@lavacar.com.br').build();
    const s2 = new StaffBuilder().withTenantId(tenantId).withEmail('s2@lavacar.com.br').build();
    const other = new StaffBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000027')
      .withEmail('other@lavacar.com.br')
      .build();

    await repo.save(s1);
    await repo.save(s2);
    await repo.save(other);

    const { items, total } = await repo.findAllByTenant(tenantId, { limit: 50, offset: 0 });
    expect(items.length).toBeGreaterThanOrEqual(2);
    expect(items.every((s) => s.tenantId === tenantId)).toBe(true);
    expect(total).toBeGreaterThanOrEqual(2);
  });

  it('findAllByTenant respects limit and offset', async () => {
    const tenantId = '00000000-0000-0000-0000-000000000029';

    for (let i = 1; i <= 3; i++) {
      const s = new StaffBuilder()
        .withTenantId(tenantId)
        .withEmail(`page${i}@lavacar.com.br`)
        .build();
      await repo.save(s);
    }

    const page1 = await repo.findAllByTenant(tenantId, { limit: 2, offset: 0 });
    expect(page1.items).toHaveLength(2);
    expect(page1.total).toBe(3);

    const page2 = await repo.findAllByTenant(tenantId, { limit: 2, offset: 2 });
    expect(page2.items).toHaveLength(1);
    expect(page2.total).toBe(3);
  });

  it('search treats a typed % as literal text, scoped to the tenant (TD54-S4)', async () => {
    const tenantId = '00000000-0000-0000-0000-0000000054a1';
    const otherTenantId = '00000000-0000-0000-0000-0000000054a2';

    const literal = new StaffBuilder()
      .withTenantId(tenantId)
      .withEmail('literal-pct@lavacar.com.br')
      .withName('50% Maria')
      .build();
    const plain = new StaffBuilder()
      .withTenantId(tenantId)
      .withEmail('plain-pct@lavacar.com.br')
      .withName('Joao')
      .build();
    const otherTenantLiteral = new StaffBuilder()
      .withTenantId(otherTenantId)
      .withEmail('other-pct@lavacar.com.br')
      .withName('50% Pedro')
      .build();
    await repo.save(literal);
    await repo.save(plain);
    await repo.save(otherTenantLiteral);

    const result = await repo.findAllByTenant(tenantId, { search: '%', limit: 10, offset: 0 });

    expect(result.items.map((s) => s.id)).toEqual([literal.id]);
    expect(result.total).toBe(1);
  });

  it('countActiveManagersByTenant counts only active managers for the tenant', async () => {
    const tenantId = '00000000-0000-0000-0000-000000000028';

    const manager = new StaffBuilder()
      .withTenantId(tenantId)
      .withEmail('mgr@lavacar.com.br')
      .withRole('MANAGER')
      .withGoogleOAuthId('google-sub-m03s02-count-mgr')
      .build();
    const inactiveManager = new StaffBuilder()
      .withTenantId(tenantId)
      .withEmail('mgr-inactive@lavacar.com.br')
      .withRole('MANAGER')
      .build();
    inactiveManager.deactivate(manager.id, 'corr-count-test');
    inactiveManager.clearDomainEvents();
    const staffMember = new StaffBuilder()
      .withTenantId(tenantId)
      .withEmail('staff-count@lavacar.com.br')
      .withRole('STAFF')
      .withGoogleOAuthId('google-sub-m03s02-count-staff')
      .build();

    await repo.save(manager);
    await repo.save(inactiveManager);
    await repo.save(staffMember);

    const count = await repo.countActiveManagersByTenant(tenantId);
    expect(count).toBe(1);
  });
  describe('linkGoogleAccount (update-only)', () => {
    it('writes the Google link of an existing row and reports true', async () => {
      const tenantId = '00000000-0000-0000-0000-000000000030';
      const staff = new StaffBuilder().withTenantId(tenantId).withEmail('link@x.com.br').build();
      await repo.save(staff);

      staff.linkGoogleAccount('google-sub-m27s08-link', 'Pessoa Ligada');
      const updated = await repo.linkGoogleAccount(staff);

      expect(updated).toBe(true);
      const found = await repo.findByTenantAndOAuthId(tenantId, 'google-sub-m27s08-link');
      expect(found?.name).toBe('Pessoa Ligada');
    });

    it('returns false and inserts nothing when the row was deleted after it was read', async () => {
      const tenantId = '00000000-0000-0000-0000-000000000031';
      const staff = new StaffBuilder().withTenantId(tenantId).withEmail('gone@x.com.br').build();
      await repo.save(staff);
      await dataSource.query(`DELETE FROM "staff"."staff" WHERE "id" = $1`, [staff.id]);

      staff.linkGoogleAccount('google-sub-m27s08-gone', 'Pessoa Apagada');
      const updated = await repo.linkGoogleAccount(staff);

      expect(updated).toBe(false);
      expect(await repo.findById(staff.id, tenantId)).toBeNull();
    });

    it('updates only the row of the given tenant', async () => {
      const staff = new StaffBuilder()
        .withTenantId('00000000-0000-0000-0000-000000000032')
        .withEmail('iso@x.com.br')
        .build();
      await repo.save(staff);
      // The same id read as another tenant's row: the tenant filter must keep the UPDATE away.
      const sameIdOtherTenant = Staff.reconstitute({
        id: staff.id,
        tenantId: '00000000-0000-0000-0000-000000000033',
        googleOAuthId: null,
        name: staff.name,
        email: staff.email,
        role: staff.role,
        isActive: staff.isActive,
        invitedBy: null,
        deactivatedBy: null,
        createdAt: staff.createdAt,
        updatedAt: staff.updatedAt,
      });
      sameIdOtherTenant.linkGoogleAccount('google-sub-m27s08-iso', 'Outro Tenant');

      expect(await repo.linkGoogleAccount(sameIdOtherTenant)).toBe(false);
      expect((await repo.findById(staff.id, staff.tenantId))?.googleOAuthId).toBeNull();
    });
  });
});
