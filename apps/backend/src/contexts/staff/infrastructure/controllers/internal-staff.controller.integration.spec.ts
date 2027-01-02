// @tier critical

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { EventBusModule } from '../../../../shared/infrastructure/event-bus/event-bus.module';
import { InboxModule } from '../../../../shared/infrastructure/inbox/inbox.module';
import { InboxRecordEntity } from '../../../../shared/infrastructure/inbox/inbox-record.entity';
import { OutboxModule } from '../../../../shared/infrastructure/outbox/outbox.module';
import { TransactionManagerModule } from '../../../../shared/infrastructure/transaction-manager.module';
import { EVENT_BUS, EVENT_BUS_TRANSPORT } from '../../../../shared/ports/event-bus.port';
import { OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import { RoutingInMemoryEventBus } from '../../../../test/infrastructure/routing-in-memory-event-bus';
import { StaffEntityBuilder } from '../../../../test/builders/staff';
import { StaffEntity } from '../entities/staff.entity';
import { StaffModule } from '../../staff.module';
import { IStaffRepository, STAFF_REPOSITORY } from '../../application/ports/staff-repository.port';
import { InternalApiGuard } from '../../../../shared/guards/internal-api.guard';
import { testConfigModule } from '../../../../test/utils/test-config-module';

const INTERNAL_KEY = 'integ-staff-key-integ-staff-key-x'; // 33 chars (≥32)

describe('InternalStaffController (integration) — auth-flow endpoints', () => {
  let app: INestApplication;
  let ds: DataSource;

  beforeAll(async () => {
    process.env['INTERNAL_API_KEY'] = INTERNAL_KEY;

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
        StaffModule,
      ],
      providers: [{ provide: APP_GUARD, useClass: InternalApiGuard }],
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
    delete process.env['INTERNAL_API_KEY'];
  });

  it('returns 401 when X-Internal-Key header is absent', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/internal/staff/by-oauth?googleOAuthId=any-sub')
      .expect(401);

    expect(body.status).toBe(401);
    expect(body.type).toBe('about:blank');
  });

  describe('GET /internal/staff/by-oauth', () => {
    it('returns 400 when googleOAuthId query param is absent', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/internal/staff/by-oauth')
        .set('X-Internal-Key', INTERNAL_KEY)
        .expect(400);

      expect(body.status).toBe(400);
      expect(body.detail).toContain('googleOAuthId');
      expect(body.code).toBe('GENERIC_FIELD_REQUIRED');
    });

    it('returns 200 with empty array when no staff is found for the given googleOAuthId', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/internal/staff/by-oauth?googleOAuthId=google-sub-m03s07-unknown')
        .set('X-Internal-Key', INTERNAL_KEY)
        .expect(200);

      expect(body).toEqual([]);
    });

    it('returns array with one result for an active staff member', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId('00000000-0000-0000-0000-000000000050')
        .withGoogleOAuthId('google-sub-m03s07-active')
        .withEmail('gerente-m03s07@lavacar.com.br')
        .withRole('MANAGER')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .get('/internal/staff/by-oauth?googleOAuthId=google-sub-m03s07-active')
        .set('X-Internal-Key', INTERNAL_KEY)
        .expect(200);

      expect(Array.isArray(body)).toBe(true);
      expect(body).toHaveLength(1);
      expect(body[0].staffId).toBe(entity.id);
      expect(body[0].tenantId).toBe('00000000-0000-0000-0000-000000000050');
      expect(body[0].role).toBe('MANAGER');
      expect(body[0].isActive).toBe(true);
    });

    it('returns isActive=false for a deactivated staff member', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId('00000000-0000-0000-0000-000000000051')
        .withGoogleOAuthId('google-sub-m03s07-inactive')
        .withEmail('deactivated-m03s07@lavacar.com.br')
        .withRole('STAFF')
        .withIsActive(false)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .get('/internal/staff/by-oauth?googleOAuthId=google-sub-m03s07-inactive')
        .set('X-Internal-Key', INTERNAL_KEY)
        .expect(200);

      expect(body).toHaveLength(1);
      expect(body[0].isActive).toBe(false);
      expect(body[0].role).toBe('STAFF');
    });

    it('tenant isolation: same googleOAuthId in different tenants returns both records', async () => {
      const sharedSub = 'google-sub-m03s07-multi-tenant';
      const entityA = new StaffEntityBuilder()
        .withTenantId('00000000-0000-0000-0000-000000000052')
        .withGoogleOAuthId(sharedSub)
        .withEmail('staff-a-m03s07@tenanta.com.br')
        .withIsActive(true)
        .build();
      const entityB = new StaffEntityBuilder()
        .withTenantId('00000000-0000-0000-0000-000000000053')
        .withGoogleOAuthId(sharedSub)
        .withEmail('staff-b-m03s07@tenantb.com.br')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(entityA);
      await ds.getRepository(StaffEntity).save(entityB);

      const { body } = await request(app.getHttpServer())
        .get(`/internal/staff/by-oauth?googleOAuthId=${sharedSub}`)
        .set('X-Internal-Key', INTERNAL_KEY)
        .expect(200);

      expect(body).toHaveLength(2);
      const tenantIds = body.map((s: { tenantId: string }) => s.tenantId);
      expect(tenantIds).toContain('00000000-0000-0000-0000-000000000052');
      expect(tenantIds).toContain('00000000-0000-0000-0000-000000000053');
    });
  });

  describe('GET /internal/staff/by-email', () => {
    it('returns 400 when email is absent', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/internal/staff/by-email?tenantId=10000000-0000-4000-8000-000000000060')
        .set('X-Internal-Key', INTERNAL_KEY)
        .expect(400);
      expect(body.status).toBe(400);
      expect(body.code).toBe('GENERIC_FIELD_REQUIRED');
    });

    it("returns 400 with GENERIC_FIELD_REQUIRED when tenantId is absent — caught by CanonicalParseUUIDPipe's own missing-value check, not the controller body's", async () => {
      const response = await request(app.getHttpServer())
        .get('/internal/staff/by-email?email=staff@lavacar.com.br')
        .set('X-Internal-Key', INTERNAL_KEY);
      expect(response.status).toBe(400);
      expect(response.body.code).toBe('GENERIC_FIELD_REQUIRED');
    });

    it('returns 400 with the canonical envelope when tenantId is not a valid UUID (CanonicalParseUUIDPipe)', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/internal/staff/by-email?email=staff@lavacar.com.br&tenantId=not-a-uuid')
        .set('X-Internal-Key', INTERNAL_KEY)
        .expect(400);
      expect(body.type).toBe('about:blank');
      expect(body.code).toBe('GENERIC_FORMAT_INVALID');
      expect(body.field).toBe('tenantId');
    });

    it('returns 404 when no staff found for given email + tenantId', async () => {
      const { body } = await request(app.getHttpServer())
        .get(
          '/internal/staff/by-email?email=nobody-m04s01@lavacar.com.br&tenantId=10000000-0000-4000-8000-000000000060',
        )
        .set('X-Internal-Key', INTERNAL_KEY)
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('returns GetStaffByEmailUseCaseResult for an active staff (not yet linked)', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId('10000000-0000-4000-8000-000000000060')
        .withEmail('invited-m04s01@lavacar.com.br')
        .withRole('MANAGER')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .get(
          '/internal/staff/by-email?email=invited-m04s01@lavacar.com.br&tenantId=10000000-0000-4000-8000-000000000060',
        )
        .set('X-Internal-Key', INTERNAL_KEY)
        .expect(200);

      expect(body.staffId).toBe(entity.id);
      expect(body.email).toBe('invited-m04s01@lavacar.com.br');
      expect(body.role).toBe('MANAGER');
      expect(body.isActive).toBe(true);
    });

    it('tenant isolation: same email in different tenant returns 404', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId('10000000-0000-4000-8000-000000000061')
        .withEmail('iso-m04s01@lavacar.com.br')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .get(
          '/internal/staff/by-email?email=iso-m04s01@lavacar.com.br&tenantId=10000000-0000-4000-8000-000000000099',
        )
        .set('X-Internal-Key', INTERNAL_KEY)
        .expect(404);

      expect(body.status).toBe(404);
    });
  });

  describe('POST /internal/staff/:staffId/link-google', () => {
    it('returns 404 when staffId does not exist', async () => {
      const { body } = await request(app.getHttpServer())
        .post('/internal/staff/10000000-0000-4000-8000-000000009999/link-google')
        .set('X-Internal-Key', INTERNAL_KEY)
        .send({
          tenantId: '10000000-0000-4000-8000-000000000070',
          googleOAuthId: 'google-sub-m04s01-new',
          email: 'staff@lavacar.com.br',
          name: 'Staff User',
        })
        .expect(404);

      expect(body.status).toBe(404);
    });

    it('returns 422 when Google email does not match invited email', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId('10000000-0000-4000-8000-000000000070')
        .withEmail('invited-m04s01-act@lavacar.com.br')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .post(`/internal/staff/${entity.id}/link-google`)
        .set('X-Internal-Key', INTERNAL_KEY)
        .send({
          tenantId: '10000000-0000-4000-8000-000000000070',
          googleOAuthId: 'google-sub-m04s01-act',
          email: 'wrong@gmail.com',
          name: 'Staff User',
        })
        .expect(422);

      expect(body.status).toBe(422);
    });

    it('links google account, persists name, and returns 200 with result', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId('10000000-0000-4000-8000-000000000071')
        .withEmail('activate-m04s01@lavacar.com.br')
        .withRole('MANAGER')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .post(`/internal/staff/${entity.id}/link-google`)
        .set('X-Internal-Key', INTERNAL_KEY)
        .send({
          tenantId: '10000000-0000-4000-8000-000000000071',
          googleOAuthId: 'google-sub-m04s01-activated',
          email: 'activate-m04s01@lavacar.com.br',
          name: 'Gerente Vinculado',
        })
        .expect(200);

      expect(body.staffId).toBe(entity.id);
      expect(body.role).toBe('MANAGER');
      expect(body.tenantId).toBe('10000000-0000-4000-8000-000000000071');

      const saved = await ds.getRepository(StaffEntity).findOneBy({ id: entity.id });
      expect(saved?.googleOAuthId).toBe('google-sub-m04s01-activated');
      expect(saved?.name).toBe('Gerente Vinculado');
    });

    it('returns 403 when staff is deactivated', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId('10000000-0000-4000-8000-000000000073')
        .withEmail('deactivated-link@lavacar.com.br')
        .withIsActive(false)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .post(`/internal/staff/${entity.id}/link-google`)
        .set('X-Internal-Key', INTERNAL_KEY)
        .send({
          tenantId: '10000000-0000-4000-8000-000000000073',
          googleOAuthId: 'google-sub-deactivated',
          email: 'deactivated-link@lavacar.com.br',
          name: 'Staff User',
        })
        .expect(403);

      expect(body.status).toBe(403);
    });

    it('answers 404 and re-creates no row when the staff row is erased between the read and the write (a tenant purge)', async () => {
      const tenantId = '10000000-0000-4000-8000-000000000074';
      const entity = new StaffEntityBuilder()
        .withTenantId(tenantId)
        .withEmail('erased-link@lavacar.com.br')
        .withRole('MANAGER')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(entity);
      const repo = app.get<IStaffRepository>(STAFF_REPOSITORY);
      const realFindById = repo.findById.bind(repo);
      // The purge's delete lands after the use case read the row and before it writes it.
      const spy = jest.spyOn(repo, 'findById').mockImplementation(async (id, tenant) => {
        const found = await realFindById(id, tenant);
        await ds.query(`DELETE FROM "staff"."staff" WHERE "tenant_id" = $1`, [tenantId]);
        return found;
      });

      try {
        await request(app.getHttpServer())
          .post(`/internal/staff/${entity.id}/link-google`)
          .set('X-Internal-Key', INTERNAL_KEY)
          .send({
            tenantId,
            googleOAuthId: 'google-sub-erased-link',
            email: 'erased-link@lavacar.com.br',
            name: 'Gerente Apagado',
          })
          .expect(404);
      } finally {
        spy.mockRestore();
      }

      expect(await ds.getRepository(StaffEntity).countBy({ tenantId })).toBe(0);
    });

    it('tenant isolation: cannot link google account for staff from a different tenant (404)', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId('10000000-0000-4000-8000-000000000072')
        .withEmail('iso-activate-m04s01@lavacar.com.br')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await request(app.getHttpServer())
        .post(`/internal/staff/${entity.id}/link-google`)
        .set('X-Internal-Key', INTERNAL_KEY)
        .send({
          tenantId: '10000000-0000-4000-8000-000000000099',
          googleOAuthId: 'google-sub-m04s01-iso',
          email: 'iso-activate-m04s01@lavacar.com.br',
          name: 'Staff User',
        })
        .expect(404);

      expect(body.status).toBe(404);
    });
  });

  describe('POST /internal/staff/resend-first-manager-invitation (UC-127 A10)', () => {
    const TENANT = '10000000-0000-4000-8000-000000000081';

    // A fixed tenant id is shared with every other spec of the run (one Postgres container): the row
    // this describe saves is removed when it ends.
    afterAll(async () => {
      await ds.getRepository(StaffEntity).delete({ tenantId: TENANT });
    });

    const resend = (body: object) =>
      request(app.getHttpServer())
        .post('/internal/staff/resend-first-manager-invitation')
        .set('X-Internal-Key', INTERNAL_KEY)
        .send(body);

    it('returns 401 without the internal key', async () => {
      await request(app.getHttpServer())
        .post('/internal/staff/resend-first-manager-invitation')
        .send({ tenantId: TENANT, email: 'dona@lavacar.com.br' })
        .expect(401);
    });

    it('returns 200 { sent: true, ready: true } for a pending first manager', async () => {
      const entity = new StaffEntityBuilder()
        .withTenantId(TENANT)
        .withEmail('dona-resend@lavacar.com.br')
        .withRole('MANAGER')
        .withIsActive(true)
        .build();
      await ds.getRepository(StaffEntity).save(entity);

      const { body } = await resend({
        tenantId: TENANT,
        email: 'dona-resend@lavacar.com.br',
      }).expect(200);

      expect(body).toEqual({ sent: true, ready: true });
    });

    it('returns 200 { sent: false, ready: false } for an absent row, not a 404', async () => {
      const { body } = await resend({
        tenantId: TENANT,
        email: 'nobody-resend@lavacar.com.br',
      }).expect(200);

      expect(body).toEqual({ sent: false, ready: false });
    });

    it('returns 400 for a tenantId that is not a UUID or an email that is malformed', async () => {
      await resend({ tenantId: 'not-a-uuid', email: 'dona@lavacar.com.br' }).expect(400);
      await resend({ tenantId: TENANT, email: 'not-an-email' }).expect(400);
      await resend({ tenantId: TENANT }).expect(400);
    });
  });
});
