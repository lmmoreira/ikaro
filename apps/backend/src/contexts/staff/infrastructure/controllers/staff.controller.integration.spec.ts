import { INestApplication } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { EventBusModule } from '../../../../shared/infrastructure/event-bus/event-bus.module';
import { InboxModule } from '../../../../shared/infrastructure/inbox/inbox.module';
import { InboxRecordEntity } from '../../../../shared/infrastructure/inbox/inbox-record.entity';
import { OutboxModule } from '../../../../shared/infrastructure/outbox/outbox.module';
import { TenantAdmissionModule } from '../../../../shared/infrastructure/tenant-admission.module';
import { testTenantAccessModule } from '../../../../test/utils/test-tenant-access-module';
import { TransactionManagerModule } from '../../../../shared/infrastructure/transaction-manager.module';
import { EVENT_BUS, EVENT_BUS_TRANSPORT } from '../../../../shared/ports/event-bus.port';
import { OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import { RequestInterceptor } from '../../../../shared/request/request.interceptor';
import { RequestModule } from '../../../../shared/request/request.module';
import { RoutingInMemoryEventBus } from '../../../../test/infrastructure/routing-in-memory-event-bus';
import { InMemoryTenantSettingsPort } from '../../../../test/infrastructure/in-memory-tenant-settings.port';
import { TENANT_SETTINGS_PORT } from '../../../../shared/ports/tenant-settings.port';
import { StaffEntityBuilder } from '../../../../test/builders/staff';
import { actorHeaders } from '../../../../test/utils/actor-headers';
import { DeactivateStaffUseCase } from '../../application/use-cases/deactivate-staff.use-case';
import { IStaffRepository, STAFF_REPOSITORY } from '../../application/ports/staff-repository.port';
import { LastActiveManagerError } from '../../domain/errors/staff-domain.error';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { TRANSACTION_MANAGER } from '../../../../shared/ports/transaction-manager.port';
import {
  databaseNow,
  holdTransaction,
  waitForBlockedLock,
} from '../../../../test/utils/booking-lock-race-world';
import { StaffEntity } from '../entities/staff.entity';
import { StaffModule } from '../../staff.module';
import { testConfigModule } from '../../../../test/utils/test-config-module';

const TENANT_A = '10000000-0000-4000-8000-000000000100';
const TENANT_B = '10000000-0000-4000-8000-000000000101';
const MANAGER_ID = '20000000-0000-4000-8000-000000000001';

describe('StaffController (integration) — management endpoints', () => {
  let app: INestApplication;
  let ds: DataSource;

  beforeAll(async () => {
    const routingBus = new RoutingInMemoryEventBus();
    const moduleRef = await Test.createTestingModule({
      imports: [
        testConfigModule(),
        TypeOrmModule.forRoot({
          type: 'postgres',
          url: process.env['TEST_DATABASE_URL'],
          entities: [StaffEntity, InboxRecordEntity],
          synchronize: false,
        }),
        EventBusModule,
        OutboxModule,
        InboxModule,
        TransactionManagerModule,
        TenantAdmissionModule,
        testTenantAccessModule(),
        RequestModule,
        StaffModule,
      ],
      providers: [
        { provide: APP_INTERCEPTOR, useClass: RequestInterceptor },
        { provide: TENANT_SETTINGS_PORT, useClass: InMemoryTenantSettingsPort },
      ],
    })
      .overrideProvider(EVENT_BUS)
      .useValue(routingBus)
      .overrideProvider(EVENT_BUS_TRANSPORT)
      .useValue(routingBus)
      .overrideProvider(OUTBOX_PUBLISHER)
      .useValue(routingBus)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
    ds = moduleRef.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /staff', () => {
    it('returns 403 when no auth headers are provided', async () => {
      const { body } = await request(app.getHttpServer()).get('/staff').expect(403);
      expect(body.status ?? body.statusCode).toBe(403);
    });

    it('returns empty list when tenant has no staff', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/staff')
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .expect(200);

      expect(body.items).toHaveLength(0);
      expect(body.pagination.total).toBe(0);
    });

    it('returns staff for the tenant from RequestContext with pagination metadata', async () => {
      const e1 = new StaffEntityBuilder()
        .withTenantId(TENANT_A)
        .withEmail('list1-m04s04@lavacar.com.br')
        .withRole('MANAGER')
        .withIsActive(false)
        .build();
      const e2 = new StaffEntityBuilder()
        .withTenantId(TENANT_A)
        .withEmail('list2-m04s04@lavacar.com.br')
        .withIsActive(false)
        .build();
      await ds.getRepository(StaffEntity).save(e1);
      await ds.getRepository(StaffEntity).save(e2);

      const { body } = await request(app.getHttpServer())
        .get('/staff')
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .expect(200);

      expect(body.items.length).toBeGreaterThanOrEqual(2);
      expect(body.pagination.total).toBeGreaterThanOrEqual(2);
    });

    it('tenant isolation: does not return staff from other tenants', async () => {
      const eA = new StaffEntityBuilder()
        .withTenantId(TENANT_A)
        .withEmail('iso-list-a-m04s04@lavacar.com.br')
        .withIsActive(false)
        .build();
      const eB = new StaffEntityBuilder()
        .withTenantId(TENANT_B)
        .withEmail('iso-list-b-m04s04@lavacar.com.br')
        .withIsActive(false)
        .build();
      await ds.getRepository(StaffEntity).save(eA);
      await ds.getRepository(StaffEntity).save(eB);

      const { body } = await request(app.getHttpServer())
        .get('/staff')
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .expect(200);

      expect(body.items.every((i: { id: string }) => i.id !== eB.id)).toBe(true);
    });
  });

  describe('GET /staff/:id', () => {
    it('returns 404 when staff does not exist', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/staff/10000000-0000-4000-8000-000000000199')
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('returns staff member with correct shape', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId(TENANT_A)
        .withEmail('detail-m04s04@lavacar.com.br')
        .withRole('MANAGER')
        .withIsActive(false)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .get(`/staff/${entity.id}`)
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .expect(200);

      expect(body.id).toBe(entity.id);
      expect(body.email).toBe('detail-m04s04@lavacar.com.br');
      expect(body.isActive).toBe(false);
    });

    it('tenant isolation: returns 404 for staff belonging to another tenant', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId(TENANT_B)
        .withEmail('iso-detail-m04s04@lavacar.com.br')
        .withIsActive(false)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .get(`/staff/${entity.id}`)
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .expect(404);

      expect(body.status).toBe(404);
    });
  });

  describe('POST /staff/invite', () => {
    it('creates an active staff row using tenantId from RequestContext', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/staff/invite')
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .send({
          email: 'invite-m04s04@lavacar.com.br',
          firstName: 'João',
          lastName: 'Silva',
          role: 'STAFF',
        })
        .expect(201);

      expect(body.email).toBe('invite-m04s04@lavacar.com.br');
      expect(body.isActive).toBe(true);

      const row = await ds
        .getRepository(StaffEntity)
        .findOne({ where: { id: body.staffId, tenantId: TENANT_A } });
      expect(row).not.toBeNull();
    });

    it('returns 409 when email is already active in the same tenant', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId(TENANT_A)
        .withEmail('active-m04s04@lavacar.com.br')
        .withGoogleOAuthId('google-sub-m04s04-active')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .post('/staff/invite')
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .send({
          email: 'active-m04s04@lavacar.com.br',
          firstName: 'M',
          lastName: 'C',
          role: 'STAFF',
        })
        .expect(409);

      expect(body.status).toBe(409);
    });

    it('tenant isolation: invited staff row belongs to tenant from RequestContext', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/staff/invite')
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .send({
          email: 'iso-invite-m04s04@lavacar.com.br',
          firstName: 'C',
          lastName: 'L',
          role: 'MANAGER',
        })
        .expect(201);

      const rowInB = await ds
        .getRepository(StaffEntity)
        .findOne({ where: { tenantId: TENANT_B, email: 'iso-invite-m04s04@lavacar.com.br' } });
      expect(rowInB).toBeNull();
      expect(body.staffId).toBeDefined();
    });
  });

  describe('PATCH /staff/:id', () => {
    it('updates name and role, returns 200', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId(TENANT_A)
        .withEmail('update-m13s43@lavacar.com.br')
        .withRole('STAFF')
        .withGoogleOAuthId('google-update-m13s43')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .patch(`/staff/${entity.id}`)
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .send({ name: 'Nome Editado', role: 'MANAGER' })
        .expect(200);

      expect(body.staffId).toBe(entity.id);
      expect(body.name).toBe('Nome Editado');
      expect(body.role).toBe('MANAGER');

      const row = await ds.getRepository(StaffEntity).findOne({ where: { id: entity.id } });
      expect(row!.name).toBe('Nome Editado');
      expect(row!.role).toBe('MANAGER');
      expect(row!.email).toBe('update-m13s43@lavacar.com.br');
    });

    it('returns 400 when name is empty', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId(TENANT_A)
        .withEmail('update-empty-m13s43@lavacar.com.br')
        .withRole('STAFF')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .patch(`/staff/${entity.id}`)
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .send({ name: '', role: 'STAFF' })
        .expect(400);

      expect(body.status).toBe(400);
    });

    it('returns 404 when staff does not exist', async () => {
      const { body } = await request(app.getHttpServer())
        .patch('/staff/10000000-0000-4000-8000-000000000199')
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .send({ name: 'Nome', role: 'STAFF' })
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('returns 409 when demoting the last active MANAGER', async () => {
      // Isolated tenant to avoid contamination from other tests that create MANAGERs in TENANT_A
      const lastMgrTenant = '10000000-0000-4000-8000-000000000111';
      const onlyManager = new StaffEntityBuilder()
        .withTenantId(lastMgrTenant)
        .withEmail('update-last-mgr-m13s43@lavacar.com.br')
        .withRole('MANAGER')
        .withGoogleOAuthId('google-update-last-mgr-m13s43')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(onlyManager);

      const { body } = await request(app.getHttpServer())
        .patch(`/staff/${onlyManager.id}`)
        .set(actorHeaders(lastMgrTenant, MANAGER_ID))
        .send({ name: onlyManager.name ?? 'Nome', role: 'STAFF' })
        .expect(409);

      expect(body.status).toBe(409);
    });

    it('tenant isolation: returns 404 for staff belonging to another tenant', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId(TENANT_B)
        .withEmail('iso-update-m13s43@lavacar.com.br')
        .withRole('STAFF')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .patch(`/staff/${entity.id}`)
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .send({ name: 'Nome', role: 'STAFF' })
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('returns 403 when no auth headers are provided', async () => {
      const { body } = await request(app.getHttpServer())
        .patch('/staff/10000000-0000-4000-8000-000000000199')
        .send({ name: 'Nome', role: 'STAFF' })
        .expect(403);

      expect(body.status ?? body.statusCode).toBe(403);
    });
  });

  describe('PATCH /staff/:id/deactivate', () => {
    it('deactivates a STAFF member and returns 200', async () => {
      const managerEntity = new StaffEntityBuilder()
        .withTenantId(TENANT_A)
        .withEmail('mgr-deact-m04s04@lavacar.com.br')
        .withRole('MANAGER')
        .withGoogleOAuthId('google-mgr-deact-m04s04')
        .withIsActive(true)
        .build();
      const staffEntity = new StaffEntityBuilder()
        .withTenantId(TENANT_A)
        .withEmail('staff-deact-m04s04@lavacar.com.br')
        .withRole('STAFF')
        .withGoogleOAuthId('google-staff-deact-m04s04')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(managerEntity);
      await ds.getRepository(StaffEntity).save(staffEntity);

      const { body } = await request(app.getHttpServer())
        .patch(`/staff/${staffEntity.id}/deactivate`)
        .set(actorHeaders(TENANT_A, managerEntity.id))
        .expect(200);

      expect(body.staffId).toBe(staffEntity.id);
      expect(body.isActive).toBe(false);

      const row = await ds.getRepository(StaffEntity).findOne({ where: { id: staffEntity.id } });
      expect(row!.isActive).toBe(false);
    });

    it('returns 403 when attempting to deactivate own account', async () => {
      const managerEntity = new StaffEntityBuilder()
        .withTenantId(TENANT_A)
        .withEmail('self-deact-m04s04@lavacar.com.br')
        .withRole('MANAGER')
        .withGoogleOAuthId('google-self-deact-m04s04')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(managerEntity);

      const { body } = await request(app.getHttpServer())
        .patch(`/staff/${managerEntity.id}/deactivate`)
        .set(actorHeaders(TENANT_A, managerEntity.id))
        .expect(403);

      expect(body.status).toBe(403);
    });

    it('returns 409 when deactivating the last active MANAGER', async () => {
      // Isolated tenant to avoid contamination from other tests that create MANAGERs in TENANT_A
      const lastMgrTenant = '10000000-0000-4000-8000-000000000110';
      const onlyManager = new StaffEntityBuilder()
        .withTenantId(lastMgrTenant)
        .withEmail('last-mgr-m04s04@lavacar.com.br')
        .withRole('MANAGER')
        .withGoogleOAuthId('google-last-mgr-m04s04')
        .withIsActive(true)
        .build();
      const actor = new StaffEntityBuilder()
        .withTenantId(lastMgrTenant)
        .withEmail('actor-m04s04@lavacar.com.br')
        .withRole('MANAGER')
        .withGoogleOAuthId('google-actor-m04s04')
        .withIsActive(false)
        .build();
      await ds.getRepository(StaffEntity).save(onlyManager);
      await ds.getRepository(StaffEntity).save(actor);

      const { body } = await request(app.getHttpServer())
        .patch(`/staff/${onlyManager.id}/deactivate`)
        .set(actorHeaders(lastMgrTenant, actor.id))
        .expect(409);

      expect(body.status).toBe(409);
    });

    // docs/LOCK_CATALOG.md R5. The first deactivation has locked the manager rows and changed
    // one of them but not committed; the second one must wait for it and then see one manager
    // left. Without the row lock it counts two from its snapshot and both managers end up inactive.
    it('the last-manager guard waits for an uncommitted manager deactivation, then refuses (M23-S48)', async () => {
      const tenantId = '10000000-0000-4000-8000-000000000111';
      const [first, second] = ['a', 'b'].map((suffix) =>
        new StaffEntityBuilder()
          .withTenantId(tenantId)
          .withEmail(`race-mgr-${suffix}-s48@lavacar.com.br`)
          .withRole('MANAGER')
          .withGoogleOAuthId(`google-race-mgr-${suffix}-s48`)
          .withIsActive(true)
          .build(),
      );
      await ds.getRepository(StaffEntity).delete({ tenantId });
      await ds.getRepository(StaffEntity).save([first, second]);
      const staffRepo = app.get<IStaffRepository>(STAFF_REPOSITORY);
      const deactivateStaff = app.get(DeactivateStaffUseCase);

      const held = await holdTransaction({ txManager: app.get(TRANSACTION_MANAGER) }, async () => {
        await staffRepo.countActiveManagersByTenant(tenantId);
        const target = (await staffRepo.findById(second.id, tenantId))!;
        target.deactivate(first.id, uuidv7());
        await staffRepo.save(target);
      });
      try {
        const since = await databaseNow(ds);
        let finished = false;
        const outcome = deactivateStaff
          .execute({
            staffId: first.id,
            tenantId,
            deactivatedBy: second.id,
            correlationId: uuidv7(),
          })
          .then(
            () => ({ error: undefined }),
            (error: unknown) => ({ error }),
          )
          .finally(() => (finished = true));
        await Promise.race([
          waitForBlockedLock(ds, 'row', since),
          outcome.then(() => {
            throw new Error('the guard finished without waiting for the uncommitted deactivation');
          }),
        ]);
        expect(finished).toBe(false);

        await held.release();
        expect((await outcome).error).toBeInstanceOf(LastActiveManagerError);
        expect(
          await ds
            .getRepository(StaffEntity)
            .count({ where: { tenantId, role: 'MANAGER', isActive: true } }),
        ).toBe(1);
      } finally {
        await held.release();
        await ds.getRepository(StaffEntity).delete({ tenantId });
      }
    });

    it('tenant isolation: returns 404 for staff belonging to another tenant', async () => {
      const staffEntity = new StaffEntityBuilder()
        .withTenantId(TENANT_B)
        .withEmail('iso-deact-m04s04@lavacar.com.br')
        .withRole('STAFF')
        .withGoogleOAuthId('google-iso-deact-m04s04')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(staffEntity);

      const { body } = await request(app.getHttpServer())
        .patch(`/staff/${staffEntity.id}/deactivate`)
        .set(actorHeaders(TENANT_A, MANAGER_ID))
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('returns 403 when no auth headers are provided', async () => {
      const { body } = await request(app.getHttpServer()).get('/staff').expect(403);
      expect(body.status ?? body.statusCode).toBe(403);
    });
  });
});
