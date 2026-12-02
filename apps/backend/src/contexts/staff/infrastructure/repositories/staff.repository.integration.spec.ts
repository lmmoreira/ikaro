import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { getActiveEntityManager } from '../../../../shared/infrastructure/transaction-context';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/typeorm-transaction-manager';
import { createTestDataSource } from '../../../../test/test-datasource';
import { StaffBuilder } from '../../../../test/builders/staff/index';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { waitForBlockedRowLock } from '../../../../test/utils/wait-for-blocked-row-lock';
import { LinkGoogleAccountUseCase } from '../../application/use-cases/link-google-account.use-case';
import { ResendFirstManagerInvitationUseCase } from '../../application/use-cases/resend-first-manager-invitation.use-case';
import { Staff } from '../../domain/staff.aggregate';
import { StaffEntity } from '../entities/staff.entity';
import { TypeOrmStaffRepository } from './typeorm-staff.repository';

// A link use case whose read of the row can be held: the resend then runs between the link's read
// and the link's save, which no real timing can be relied on to do.
class GatedStaffRepository extends TypeOrmStaffRepository {
  gate: Promise<void> = Promise.resolve();
  // Settles once findById has read the row and holds it, so a test starts the resend only after the
  // link really has its (soon stale) copy.
  readonly rowRead: Promise<void>;
  private signalRowRead!: () => void;

  constructor(...args: ConstructorParameters<typeof TypeOrmStaffRepository>) {
    super(...args);
    this.rowRead = new Promise<void>((resolve) => (this.signalRowRead = resolve));
  }

  override async findById(id: string, tenantId: string): Promise<Staff | null> {
    const staff = await super.findById(id, tenantId);
    this.signalRowRead();
    await this.gate;
    return staff;
  }
}

describe('TypeOrmStaffRepository (integration)', () => {
  let dataSource: DataSource;
  let repo: TypeOrmStaffRepository;
  let eventBus: InMemoryEventBus;
  let txManager: TypeOrmTransactionManager;

  beforeAll(async () => {
    dataSource = await createTestDataSource();
    eventBus = new InMemoryEventBus();
    txManager = new TypeOrmTransactionManager(dataSource);
    repo = new TypeOrmStaffRepository(dataSource.getRepository(StaffEntity), eventBus);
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

  // R7 (docs/LOCK_CATALOG.md): the resend rewrites the whole row from its own read, so it reads the
  // row under FOR UPDATE. A first manager who signs in at the same moment must keep the link.
  describe('findByTenantAndEmailForUpdate (R7) against the first manager linking Google', () => {
    const EMAIL = 'dona@lavacar-r7.com.br';
    const SUB = 'google-sub-r7';

    const pendingFirstManager = async (): Promise<{ tenantId: string; staffId: string }> => {
      const tenantId = uuidv7();
      const manager = new StaffBuilder()
        .withTenantId(tenantId)
        .withEmail(EMAIL)
        .withProvisionedFirstManager()
        .build();
      await repo.save(manager);
      return { tenantId, staffId: manager.id };
    };

    const invitationsOf = (staffId: string) =>
      eventBus.published.filter(
        (event) =>
          event.eventName === 'StaffInvited' &&
          (event.data as { staffId?: string }).staffId === staffId,
      );

    it('refuses to run outside a transaction', async () => {
      await expect(repo.findByTenantAndEmailForUpdate(uuidv7(), EMAIL)).rejects.toThrow(
        'active transaction',
      );
    });

    it('a resend that arrives while the link holds the row waits, then sees the link and writes nothing', async () => {
      const { tenantId, staffId } = await pendingFirstManager();
      const resend = new ResendFirstManagerInvitationUseCase(repo, txManager);
      let holderHasLock!: () => void;
      const holderLocked = new Promise<void>((resolve) => (holderHasLock = resolve));
      let releaseHolder!: () => void;
      const holderReleased = new Promise<void>((resolve) => (releaseHolder = resolve));

      // The link, holding the row with plain SQL so this test does not lean on the method it proves.
      const holder = txManager.run(async () => {
        await getActiveEntityManager()!.query(
          'SELECT id FROM staff.staff WHERE tenant_id = $1 AND email = $2 FOR UPDATE',
          [tenantId, EMAIL],
        );
        holderHasLock();
        await holderReleased;
        const staff = (await repo.findByTenantAndEmail(tenantId, EMAIL))!;
        staff.linkGoogleAccount(SUB, 'Dona Silva');
        await repo.save(staff);
      });
      await holderLocked;
      let resending!: ReturnType<ResendFirstManagerInvitationUseCase['execute']>;
      try {
        resending = resend.execute({ tenantId, email: EMAIL, correlationId: 'corr-r7-1' });
        await waitForBlockedRowLock(dataSource, 'StaffEntity');
      } finally {
        // Release the held transaction whether or not the wait succeeded, so a failed assertion
        // cannot leave an open transaction that blocks the data source's teardown.
        releaseHolder();
        await Promise.allSettled([holder, resending]);
      }
      await holder;
      const result = await resending;

      expect(result).toEqual({ sent: false, ready: true });
      const row = await dataSource.getRepository(StaffEntity).findOneByOrFail({ id: staffId });
      expect(row.googleOAuthId).toBe(SUB);
      expect(row.name).toBe('Dona Silva');
      expect(invitationsOf(staffId).filter((e) => e.correlationId === 'corr-r7-1')).toHaveLength(0);
    });

    it('a link that read the row before the resend completes still lands, and the invitation is raised once', async () => {
      const { tenantId, staffId } = await pendingFirstManager();
      const resend = new ResendFirstManagerInvitationUseCase(repo, txManager);
      const gatedRepo = new GatedStaffRepository(
        dataSource.getRepository(StaffEntity),
        new InMemoryEventBus(),
      );
      let openGate!: () => void;
      gatedRepo.gate = new Promise<void>((resolve) => (openGate = resolve));
      const link = new LinkGoogleAccountUseCase(gatedRepo, txManager);

      // The link has read the pending row (googleOAuthId null) and waits; the resend runs to its end.
      const linking = link.execute(staffId, {
        tenantId,
        googleOAuthId: SUB,
        email: EMAIL,
        name: 'Dona Silva',
      });
      let resent!: Awaited<ReturnType<ResendFirstManagerInvitationUseCase['execute']>>;
      try {
        await gatedRepo.rowRead; // the ordering this test names: the link read first
        resent = await resend.execute({ tenantId, email: EMAIL, correlationId: 'corr-r7-2' });
      } finally {
        openGate();
        await Promise.allSettled([linking]);
      }
      await linking;

      expect(resent).toEqual({ sent: true, ready: true });
      const row = await dataSource.getRepository(StaffEntity).findOneByOrFail({ id: staffId });
      expect(row.googleOAuthId).toBe(SUB);
      expect(row.name).toBe('Dona Silva');
      expect(invitationsOf(staffId).filter((e) => e.correlationId === 'corr-r7-2')).toHaveLength(1);
    });
  });
});
