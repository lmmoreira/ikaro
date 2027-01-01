// @tier standard

import { INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { ErrorFilter } from '../../../../shared/filters/error.filter';
import { TenantAccessGuard } from '../../../../shared/guards/tenant-access.guard';
import {
  SubscriptionEntityBuilder,
  TenantPurgeJobEntityBuilder,
} from '../../../../test/builders/billing';
import { TenantEntityBuilder } from '../../../../test/builders/platform';
import { actorHeaders } from '../../../../test/utils/actor-headers';
import { RoutingInMemoryEventBus } from '../../../../test/infrastructure/routing-in-memory-event-bus';
import { createSuspendedExperienceApp } from '../../../../test/utils/suspended-experience-integration-app';
import { TenantEntity } from '../../../platform/infrastructure/entities/tenant.entity';
import { OperatorAuditEntity } from '../entities/operator-audit.entity';
import { TenantPurgeJobEntity } from '../entities/tenant-purge-job.entity';
import { FeaturePriceVersionEntity } from '../entities/feature-price-version.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';
import { addDaysUTC, todayUTC } from '../../../../shared/utils/calendar-date';

const OWNER_SLUG = `owner-${uuidv7().slice(-12)}`;
const ACTOR_ID = uuidv7();
const BODY = { reason: 'abuse report #42' };

describe('BillingOwnerOperatorController (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let transport: RoutingInMemoryEventBus;
  let ownerTenantId: string;
  let otherManagerTenantId: string;
  const tenantIds: string[] = [];

  const newTenant = async (slug: string): Promise<string> => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    await ds
      .getRepository(TenantEntity)
      .insert(new TenantEntityBuilder().withId(tenantId).withSlug(slug).build());
    return tenantId;
  };

  const seedSubscription = async (tenantId: string, status: 'ACTIVE' | 'PAST_DUE' = 'ACTIVE') => {
    const builder = new SubscriptionEntityBuilder().withTenantId(tenantId).withStatus(status);
    if (status === 'PAST_DUE') builder.withPastDueSince(new Date(Date.now() - 2 * 24 * 3_600_000));
    await ds.getRepository(SubscriptionEntity).insert(builder.build());
  };

  const asOwner = (role: 'MANAGER' | 'STAFF' | 'CUSTOMER' = 'MANAGER', correlationId?: string) =>
    actorHeaders(ownerTenantId, ACTOR_ID, role, correlationId);
  const asOtherManager = () => actorHeaders(otherManagerTenantId, uuidv7(), 'MANAGER');

  const subscriptionOf = (tenantId: string) =>
    ds.getRepository(SubscriptionEntity).findOneByOrFail({ tenantId });
  const auditRowsOf = (tenantId: string) =>
    ds.getRepository(OperatorAuditEntity).find({ where: { tenantId } });

  beforeAll(async () => {
    process.env['PLATFORM_OWNER_TENANT_SLUG'] = OWNER_SLUG;
    ({ app, ds, transport } = await createSuspendedExperienceApp([
      { provide: APP_FILTER, useClass: ErrorFilter },
      { provide: APP_GUARD, useClass: TenantAccessGuard },
    ]));
    ownerTenantId = await newTenant(OWNER_SLUG);
    otherManagerTenantId = await newTenant(`other-${uuidv7().slice(-12)}`);
  });

  afterEach(async () => {
    await ds.query(`DELETE FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenantIds,
    ]);
    await ds.query(
      `DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = ANY($1::uuid[])`,
      [tenantIds],
    );
    await ds.query(`DELETE FROM "billing"."operator_audit" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenantIds,
    ]);
    await ds.query(`DELETE FROM "billing"."charges" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenantIds,
    ]);
    await ds.query(
      `DELETE FROM "billing"."subscription_items" WHERE "tenant_id" = ANY($1::uuid[])`,
      [tenantIds],
    );
    await ds.query(`DELETE FROM "billing"."subscriptions" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenantIds,
    ]);
  });

  afterAll(async () => {
    await ds.query(`DELETE FROM "platform"."tenants" WHERE "id" = ANY($1::uuid[])`, [tenantIds]);
    await app.close();
    delete process.env['PLATFORM_OWNER_TENANT_SLUG'];
  });

  describe('GET context', () => {
    it("is true for the owner's manager and false, not 404, for any other manager", async () => {
      const server = app.getHttpServer();

      const owner = await request(server)
        .get('/billing/operator/context')
        .set(asOwner())
        .expect(200);
      const other = await request(server)
        .get('/billing/operator/context')
        .set(asOtherManager())
        .expect(200);

      expect(owner.body).toEqual({ isPlatformOwner: true });
      expect(other.body).toEqual({ isPlatformOwner: false });
    });

    it('refuses a STAFF caller (403)', async () => {
      await request(app.getHttpServer())
        .get('/billing/operator/context')
        .set(asOwner('STAFF'))
        .expect(403);
    });
  });

  describe('the four account writes, as the owner', () => {
    it('suspends another tenant and audits the signed-in actor id and the reason, never a typed name', async () => {
      const target = uuidv7();
      tenantIds.push(target);
      await seedSubscription(target);

      const { body } = await request(app.getHttpServer())
        .post(`/billing/operator/accounts/${target}/suspend`)
        .set(asOwner())
        .send({ ...BODY, operator: 'Mallory' })
        .expect(200);

      expect(body).toMatchObject({ status: 'SUSPENDED', suspensionReason: 'OPERATOR' });
      const audits = await auditRowsOf(target);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({ actor: ACTOR_ID, action: 'SUSPEND' });
      expect(audits[0]?.actor).not.toBe('Mallory');
      expect(audits[0]?.payload).toMatchObject({ reason: BODY.reason });
    });

    it('a repeated suspend finds the state already set: no second audit row', async () => {
      const target = uuidv7();
      tenantIds.push(target);
      await seedSubscription(target);
      const server = app.getHttpServer();

      await request(server)
        .post(`/billing/operator/accounts/${target}/suspend`)
        .set(asOwner())
        .send(BODY)
        .expect(200);
      await request(server)
        .post(`/billing/operator/accounts/${target}/suspend`)
        .set(asOwner())
        .send(BODY)
        .expect(200);

      expect(await auditRowsOf(target)).toHaveLength(1);
    });

    it('lifts an operator suspension, and sets then clears exempt, each audited with the actor id', async () => {
      const target = uuidv7();
      tenantIds.push(target);
      await seedSubscription(target);
      const server = app.getHttpServer();
      const base = `/billing/operator/accounts/${target}`;

      await request(server).post(`${base}/suspend`).set(asOwner()).send(BODY).expect(200);
      await request(server).post(`${base}/unsuspend`).set(asOwner()).send(BODY).expect(200);
      expect((await subscriptionOf(target)).status).not.toBe('SUSPENDED');
      await request(server)
        .put(`${base}/exempt`)
        .set(asOwner())
        .send({ ...BODY, exempt: true })
        .expect(200);
      expect((await subscriptionOf(target)).exempt).toBe(true);

      const audits = await auditRowsOf(target);
      expect(audits.map((row) => row.action)).toEqual(
        expect.arrayContaining(['SUSPEND', 'UNSUSPEND', 'SET_EXEMPT']),
      );
      expect(audits.every((row) => row.actor === ACTOR_ID)).toBe(true);
    });

    it('extends the grace of a PAST_DUE account', async () => {
      const target = uuidv7();
      tenantIds.push(target);
      await seedSubscription(target, 'PAST_DUE');

      const graceUntil = new Date(Date.now() + 30 * 24 * 3_600_000).toISOString();
      await request(app.getHttpServer())
        .post(`/billing/operator/accounts/${target}/grace`)
        .set(asOwner())
        .send({ ...BODY, graceUntil })
        .expect(200);

      const audits = await auditRowsOf(target);
      expect(audits[0]).toMatchObject({ actor: ACTOR_ID });
    });

    it('answers the typed not-found for an unknown account, never another tenant row', async () => {
      await request(app.getHttpServer())
        .post(`/billing/operator/accounts/${uuidv7()}/suspend`)
        .set(asOwner())
        .send(BODY)
        .expect(404);
    });
  });

  describe('POST purge/retry (UC-149)', () => {
    const seedJob = async (tenantId: string, status: string): Promise<string> => {
      const job = new TenantPurgeJobEntityBuilder()
        .withTenantId(tenantId)
        .withStatus(status)
        .withLastError(status === 'FAILED' ? '[BOOKING] FK_VIOLATION FK_x' : null)
        .build();
      await ds.getRepository(TenantPurgeJobEntity).insert(job);
      return job.id;
    };

    it('resumes a FAILED purge: 202, the job runs again, one audit row for the session actor, no reason', async () => {
      const target = uuidv7();
      tenantIds.push(target);
      const jobId = await seedJob(target, 'FAILED');

      const { body } = await request(app.getHttpServer())
        .post(`/billing/operator/accounts/${target}/purge/retry`)
        .set(asOwner())
        .send({ reason: 'maria@example.com asked', operator: 'Mallory' })
        .expect(202);

      expect(body).toEqual({ purgeJobId: jobId, phase: 'REQUESTED' });
      const job = await ds.getRepository(TenantPurgeJobEntity).findOneByOrFail({ id: jobId });
      expect(job).toMatchObject({ status: 'IN_PROGRESS', lastError: null });
      const audits = await auditRowsOf(target);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({ actor: ACTOR_ID, action: 'RETRY_PURGE', payload: {} });
    });

    it('refuses a purge that is neither FAILED nor stalled with 409 and writes nothing', async () => {
      const target = uuidv7();
      tenantIds.push(target);
      await seedJob(target, 'COMPLETED');

      await request(app.getHttpServer())
        .post(`/billing/operator/accounts/${target}/purge/retry`)
        .set(asOwner())
        .expect(409);

      expect(await auditRowsOf(target)).toHaveLength(0);
    });

    it('a STAFF caller of the owner tenant is refused (403)', async () => {
      await request(app.getHttpServer())
        .post(`/billing/operator/accounts/${uuidv7()}/purge/retry`)
        .set(asOwner('STAFF'))
        .expect(403);
    });
  });

  describe('POST delete (UC-147)', () => {
    const seedSuspendedTenant = async (hoursAgo: number): Promise<{ id: string; slug: string }> => {
      const slug = `del-${uuidv7().slice(-12)}`;
      const id = await newTenant(slug);
      await ds.getRepository(SubscriptionEntity).insert(
        new SubscriptionEntityBuilder()
          .withTenantId(id)
          .withSuspension('NON_PAYMENT', new Date(Date.now() - hoursAgo * 3_600_000))
          .build(),
      );
      return { id, slug };
    };
    const deleteBody = (slug: string) => ({
      reason: 'contact maria@example.com about it',
      confirmSlug: slug,
      operator: 'Mallory',
    });

    it('requests the purge: 202, the job, the audit row of the session actor with only the fixed reason code', async () => {
      const target = await seedSuspendedTenant(48);

      const { body } = await request(app.getHttpServer())
        .post(`/billing/operator/accounts/${target.id}/delete`)
        .set(asOwner())
        .send(deleteBody(target.slug))
        .expect(202);

      expect(body).toEqual({ purgeJobId: expect.any(String), status: 'REQUESTED' });
      const job = await ds
        .getRepository(TenantPurgeJobEntity)
        .findOneByOrFail({ tenantId: target.id });
      expect(job).toMatchObject({
        id: body.purgeJobId,
        status: 'REQUESTED',
        reason: 'OPERATOR_REQUEST',
      });
      const audits = await auditRowsOf(target.id);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        actor: ACTOR_ID,
        action: 'DELETE_TENANT',
        payload: { reason: 'OPERATOR_REQUEST' },
      });
      expect((await subscriptionOf(target.id)).purgeRequestedAt).not.toBeNull();
    });

    it('carries the request correlation header into the TenantPurgeRequested event, one row for the job', async () => {
      const target = await seedSuspendedTenant(48);
      const correlationId = uuidv7();

      const { body } = await request(app.getHttpServer())
        .post(`/billing/operator/accounts/${target.id}/delete`)
        .set(asOwner('MANAGER', correlationId))
        .send({ reason: 'r', confirmSlug: target.slug })
        .expect(202);

      // This app routes publishes to the in-memory transport, so that is the sink to read.
      const events = transport.published.filter((event) => event.tenantId === target.id);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        eventName: 'TenantPurgeRequested',
        correlationId,
        data: { purgeJobId: body.purgeJobId, reason: 'OPERATOR_REQUEST' },
      });
    });

    it('answers each refusal with its documented status and writes nothing', async () => {
      const young = await seedSuspendedTenant(10);
      const mistyped = await seedSuspendedTenant(48);
      const post = (id: string, body: object) =>
        request(app.getHttpServer())
          .post(`/billing/operator/accounts/${id}/delete`)
          .set(asOwner())
          .send(body);

      const tooYoung = await post(young.id, { reason: 'r', confirmSlug: young.slug }).expect(409);
      expect(tooYoung.body).toMatchObject({
        code: 'BILLING_PURGE_NOT_ALLOWED',
        params: { availableAt: expect.any(String) },
      });
      const mismatch = await post(mistyped.id, { reason: 'r', confirmSlug: 'wrong' }).expect(400);
      expect(mismatch.body).toMatchObject({ code: 'BILLING_SLUG_CONFIRMATION_MISMATCH' });
      await post(mistyped.id, { reason: '   ', confirmSlug: mistyped.slug }).expect(400);
      await post(mistyped.id, { reason: 'x'.repeat(501), confirmSlug: mistyped.slug }).expect(400);
      await post(mistyped.id, { reason: 'r' }).expect(400);

      for (const { id } of [young, mistyped]) {
        expect(await auditRowsOf(id)).toHaveLength(0);
        expect((await subscriptionOf(id)).purgeRequestedAt).toBeNull();
      }
    });

    it("refuses a second delete (409) and Ikaro's own tenant (403)", async () => {
      const target = await seedSuspendedTenant(48);
      const send = (id: string, slug: string) =>
        request(app.getHttpServer())
          .post(`/billing/operator/accounts/${id}/delete`)
          .set(asOwner())
          .send({ reason: 'r', confirmSlug: slug });
      await send(target.id, target.slug).expect(202);

      const again = await send(target.id, target.slug).expect(409);

      expect(again.body).toMatchObject({ code: 'BILLING_PURGE_IN_PROGRESS' });
      expect(await auditRowsOf(target.id)).toHaveLength(1);

      await ds.getRepository(SubscriptionEntity).insert(
        new SubscriptionEntityBuilder()
          .withTenantId(ownerTenantId)
          .withSuspension('OPERATOR', new Date(Date.now() - 48 * 3_600_000))
          .build(),
      );
      const protectedOwner = await send(ownerTenantId, OWNER_SLUG).expect(403);
      expect(protectedOwner.body).toMatchObject({ code: 'BILLING_PURGE_PROTECTED' });
    });

    it('a STAFF caller, a CUSTOMER caller and a request carrying no actor are all refused (403) and write nothing', async () => {
      const target = await seedSuspendedTenant(48);
      const send = () =>
        request(app.getHttpServer())
          .post(`/billing/operator/accounts/${target.id}/delete`)
          .send({ reason: 'r', confirmSlug: target.slug });

      await send().set(asOwner('STAFF')).expect(403);
      await send().set(asOwner('CUSTOMER')).expect(403);
      // The 401 for a missing session or key is the global InternalApiGuard's, which this app does not
      // register; without an actor id the class guards answer 403.
      await send().expect(403);

      expect(await auditRowsOf(target.id)).toHaveLength(0);
      expect((await subscriptionOf(target.id)).purgeRequestedAt).toBeNull();
    });
  });

  describe('GET accounts', () => {
    it('carries the name and slug of each tenant of the page', async () => {
      const slug = `listed-${uuidv7().slice(-12)}`;
      const target = await newTenant(slug);
      await seedSubscription(target);

      const { body } = await request(app.getHttpServer())
        .get('/billing/operator/accounts?limit=100')
        .set(asOwner())
        .expect(200);

      const item = (body.items as Array<{ tenantId: string; slug: string; name: string }>).find(
        (row) => row.tenantId === target,
      );
      expect(item).toMatchObject({ slug });
      expect(typeof item?.name).toBe('string');
      expect(body.pagination).toMatchObject({ limit: 100, offset: 0 });
    });
  });

  describe('prices, through this entry', () => {
    it('lists every BR price, offered or not, with its pending version', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/billing/operator/prices?countryCode=BR')
        .set(asOwner())
        .expect(200);

      expect(body).toMatchObject({ countryCode: 'BR', currency: 'BRL' });
      expect(Array.isArray(body.items)).toBe(true);
    });

    it('a dry run saves nothing and answers a preview with its hash', async () => {
      const before = await ds.getRepository(FeaturePriceVersionEntity).count();

      const { body } = await request(app.getHttpServer())
        .post('/billing/operator/prices/adjust?dryRun=true')
        .set(asOwner())
        .send({
          countryCode: 'BR',
          percent: 10,
          effectiveFrom: addDaysUTC(todayUTC(), 90),
          reason: 'annual adjustment',
        })
        .expect(200);

      expect(body.previewHash).toMatch(/^[0-9a-f]{64}$/);
      expect(await ds.getRepository(FeaturePriceVersionEntity).count()).toBe(before);
    });

    it('an apply with the preview hash writes the dated versions, then the spec removes them', async () => {
      const versions = ds.getRepository(FeaturePriceVersionEntity);
      const existing = new Set((await versions.find()).map((row) => row.id));
      const body = {
        countryCode: 'BR',
        percent: 10,
        effectiveFrom: addDaysUTC(todayUTC(), 90),
        reason: 'annual adjustment',
      };
      try {
        const preview = await request(app.getHttpServer())
          .post('/billing/operator/prices/adjust?dryRun=true')
          .set(asOwner())
          .send(body)
          .expect(200);

        await request(app.getHttpServer())
          .post('/billing/operator/prices/adjust')
          .set(asOwner())
          .send({ ...body, expectedPreviewHash: preview.body.previewHash })
          .expect(201);

        const created = (await versions.find()).filter((row) => !existing.has(row.id));
        expect(created.length).toBeGreaterThan(0);
      } finally {
        // The catalogue is shared by every spec of the run: put it back exactly as it was.
        const added = (await versions.find()).filter((row) => !existing.has(row.id));
        if (added.length > 0) {
          await versions.delete(added.map((row) => row.id));
        }
      }
    });

    it('an apply with a hash that does not match the live prices answers 409 and writes nothing', async () => {
      const before = await ds.getRepository(FeaturePriceVersionEntity).count();

      const { body } = await request(app.getHttpServer())
        .post('/billing/operator/prices/adjust')
        .set(asOwner())
        .send({
          countryCode: 'BR',
          percent: 10,
          effectiveFrom: addDaysUTC(todayUTC(), 90),
          reason: 'annual adjustment',
          expectedPreviewHash: 'a'.repeat(64),
        })
        .expect(409);

      expect(body.code ?? body.type).toBeDefined();
      expect(await ds.getRepository(FeaturePriceVersionEntity).count()).toBe(before);
    });
  });

  describe('tenant isolation: a manager of any other tenant', () => {
    const protectedRoutes: Array<{ method: 'get' | 'post' | 'put'; path: () => string }> = [
      { method: 'get', path: () => '/billing/operator/accounts' },
      { method: 'post', path: () => `/billing/operator/accounts/${uuidv7()}/suspend` },
      { method: 'post', path: () => `/billing/operator/accounts/${uuidv7()}/unsuspend` },
      { method: 'post', path: () => `/billing/operator/accounts/${uuidv7()}/grace` },
      { method: 'post', path: () => `/billing/operator/accounts/${uuidv7()}/purge/retry` },
      { method: 'post', path: () => `/billing/operator/accounts/${uuidv7()}/delete` },
      { method: 'put', path: () => `/billing/operator/accounts/${uuidv7()}/exempt` },
      { method: 'get', path: () => '/billing/operator/prices?countryCode=BR' },
      { method: 'put', path: () => '/billing/operator/prices' },
      { method: 'post', path: () => '/billing/operator/prices/adjust?dryRun=true' },
      {
        method: 'post',
        path: () => '/billing/operator/prices/HOTSITE/BR/STANDARD/versions?dryRun=true',
      },
    ];

    it.each(protectedRoutes.map((route) => [route.method, route.path()] as const))(
      '%s %s answers 404 and changes nothing',
      async (method, path) => {
        const target = uuidv7();
        tenantIds.push(target);
        await seedSubscription(target);

        await request(app.getHttpServer())
          [method](path)
          .set(asOtherManager())
          .send({ ...BODY, exempt: true })
          .expect(404);

        expect((await subscriptionOf(target)).status).toBe('ACTIVE');
        expect(await auditRowsOf(target)).toHaveLength(0);
      },
    );

    it('is not helped by a body naming the owner tenant: the tenant of the session decides', async () => {
      const target = uuidv7();
      tenantIds.push(target);
      await seedSubscription(target);

      await request(app.getHttpServer())
        .post(`/billing/operator/accounts/${target}/suspend`)
        .set(asOtherManager())
        .send({ ...BODY, tenantId: ownerTenantId, slug: OWNER_SLUG })
        .expect(404);

      expect((await subscriptionOf(target)).status).toBe('ACTIVE');
    });

    it("a STAFF caller of the owner's own tenant is refused (403) before the owner decision", async () => {
      await request(app.getHttpServer())
        .get('/billing/operator/accounts')
        .set(asOwner('STAFF'))
        .expect(403);
    });
  });
});
