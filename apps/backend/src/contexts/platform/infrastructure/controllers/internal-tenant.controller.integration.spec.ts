// @tier critical

import { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { HotsiteConfigEntity } from '../entities/hotsite-config.entity';
import { TenantEntity } from '../entities/tenant.entity';
import { InternalApiGuard } from '../../../../shared/guards/internal-api.guard';
import { EVENT_BUS } from '../../../../shared/ports/event-bus.port';
import { OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { TEST_REGISTRATION_ID } from '../../../../test/utils/test-registration-id';
import { createPlatformIntegrationApp } from '../../../../test/utils/platform-integration-app';
import { TenantProvisioned } from '../../domain/events/tenant-provisioned.event';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';

const PLATFORM_KEY = 'integ-test-key-integ-test-key-xx'; // exactly 32 chars
const INTERNAL_KEY = 'integ-tenant-key-integ-tenant-key'; // 33 chars (≥32)
// Random per run: every spec file of a run shares one Postgres, and the owner slug is
// provisioned for real below.
// The suffix is the random tail of a uuidv7; every slug built from it stays under 30 characters.
const RUN_SUFFIX = uuidv7().slice(-8);
const OWNER_SLUG = `ikaro-owner-${RUN_SUFFIX}`;
const TAKEN_SLUG = `reserved-then-taken-${RUN_SUFFIX}`;
const UNSET_OWNER_SLUG = `unset-owner-${RUN_SUFFIX}`;

describe('InternalTenantController (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  const eventBus = new InMemoryEventBus();

  beforeAll(async () => {
    process.env['PLATFORM_ADMIN_KEY'] = PLATFORM_KEY;
    process.env['INTERNAL_API_KEY'] = INTERNAL_KEY;
    process.env['PLATFORM_OWNER_TENANT_SLUG'] = OWNER_SLUG;
    ({ app, ds } = await createPlatformIntegrationApp({
      extraProviders: [{ provide: APP_GUARD, useClass: InternalApiGuard }],
      // The harness's own bus is private; sharing ours lets the spec read what was published.
      overrideProviders: [
        { provide: EVENT_BUS, useValue: eventBus },
        { provide: OUTBOX_PUBLISHER, useValue: eventBus },
      ],
    }));
  });

  afterAll(async () => {
    await app.close();
    delete process.env['PLATFORM_ADMIN_KEY'];
    delete process.env['INTERNAL_API_KEY'];
    delete process.env['PLATFORM_OWNER_TENANT_SLUG'];
  });

  it('returns 401 when X-Internal-Key header is absent (global guard)', async () => {
    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .send({ name: 'Test', slug: 'test', adminEmail: 'test@test.com', country_code: 'BR' })
      .expect(401);

    expect(body.type).toBe('about:blank');
    expect(body.status).toBe(401);
  });

  it('returns 401 when X-Platform-Admin-Key header is absent (PlatformAdminGuard — X-Internal-Key present)', async () => {
    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Internal-Key', INTERNAL_KEY)
      .send({ name: 'Test', slug: 'test', adminEmail: 'test@test.com', country_code: 'BR' })
      .expect(401);

    expect(body.type).toBe('about:blank');
    expect(body.status).toBe(401);
  });

  it('returns 401 for a wrong X-Platform-Admin-Key (PlatformAdminGuard — X-Internal-Key present)', async () => {
    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Internal-Key', INTERNAL_KEY)
      .set('X-Platform-Admin-Key', 'wrong-key-wrong-key-wrong-key')
      .send({ name: 'Test', slug: 'test', adminEmail: 'test@test.com', country_code: 'BR' })
      .expect(401);

    expect(body.status).toBe(401);
  });

  it('returns 401 when the correct platform key is sent through Authorization', async () => {
    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Internal-Key', INTERNAL_KEY)
      .set('Authorization', `Bearer ${PLATFORM_KEY}`)
      .send({ name: 'Test', slug: 'test', adminEmail: 'test@test.com', country_code: 'BR' })
      .expect(401);

    expect(body.status).toBe(401);
  });

  it('returns 400 for an invalid email', async () => {
    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Internal-Key', INTERNAL_KEY)
      .set('X-Platform-Admin-Key', PLATFORM_KEY)
      .send({ name: 'Test', slug: 'valid-slug-01', adminEmail: 'not-an-email', country_code: 'BR' })
      .expect(400);

    expect(body.status).toBe(400);
  });

  it('returns 400 for an invalid slug format', async () => {
    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Internal-Key', INTERNAL_KEY)
      .set('X-Platform-Admin-Key', PLATFORM_KEY)
      .send({
        name: 'Test',
        slug: 'Invalid Slug!',
        adminEmail: 'test@test.com',
        country_code: 'BR',
      })
      .expect(400);

    expect(body.status).toBe(400);
  });

  it('returns 400 for an invalid IANA timezone', async () => {
    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Internal-Key', INTERNAL_KEY)
      .set('X-Platform-Admin-Key', PLATFORM_KEY)
      .send({
        name: 'Test',
        slug: 'valid-slug-02',
        adminEmail: 'test@test.com',
        country_code: 'BR',
        timezone: 'Not/AZone',
      })
      .expect(400);

    expect(body.status).toBe(400);
  });

  it('provisions a tenant and creates DB rows on valid request', async () => {
    const slug = 'lavacar-integ-ctrl-01';

    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Internal-Key', INTERNAL_KEY)
      .set('X-Platform-Admin-Key', PLATFORM_KEY)
      .send({
        name: 'Lavacar Integração',
        slug,
        adminEmail: 'admin@lavacar.com.br',
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID,
      })
      .expect(201);

    expect(body.tenantId).toBeDefined();
    expect(body.slug).toBe(slug);
    expect(body.name).toBe('Lavacar Integração');

    const tenantRow = await ds.getRepository(TenantEntity).findOne({ where: { slug } });
    expect(tenantRow).not.toBeNull();

    const hotsiteRow = await ds
      .getRepository(HotsiteConfigEntity)
      .findOne({ where: { tenantId: body.tenantId } });
    expect(hotsiteRow).not.toBeNull();
    expect(hotsiteRow!.isPublished).toBe(false);
  });

  it('returns 409 for a duplicate slug', async () => {
    const slug = 'lavacar-integ-ctrl-dup-01';
    const payload = {
      name: 'Dup',
      slug,
      adminEmail: 'dup@dup.com',
      country_code: 'BR',
      registrationId: TEST_REGISTRATION_ID,
    };

    await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Internal-Key', INTERNAL_KEY)
      .set('X-Platform-Admin-Key', PLATFORM_KEY)
      .send(payload)
      .expect(201);

    const { body } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Internal-Key', INTERNAL_KEY)
      .set('X-Platform-Admin-Key', PLATFORM_KEY)
      .send(payload)
      .expect(409);

    expect(body.status).toBe(409);
    expect(body.detail).toContain(slug);
  });

  describe('registration reference (UC-024, UC-110)', () => {
    const provision = (body: Record<string, unknown>) =>
      request(app.getHttpServer())
        .post('/internal/tenants')
        .set('X-Internal-Key', INTERNAL_KEY)
        .set('X-Platform-Admin-Key', PLATFORM_KEY)
        .send({ name: 'Registered', adminEmail: 'b@b.com.br', country_code: 'BR', ...body });

    function publishedData(tenantId: string): Record<string, unknown> {
      const events = eventBus.published.filter(
        (event) => event.eventName === 'TenantProvisioned' && event.tenantId === tenantId,
      );
      expect(events).toHaveLength(1);
      return (events[0] as TenantProvisioned).data;
    }

    it('publishes TenantProvisioned with countryCode and the registrationId, and nothing billing-related', async () => {
      const { body } = await provision({
        slug: 'registered-tenant',
        registrationId: TEST_REGISTRATION_ID,
      }).expect(201);

      const data = publishedData(body.tenantId);
      expect(data['registrationId']).toBe(TEST_REGISTRATION_ID);
      expect(data['countryCode']).toBe('BR');
      for (const key of ['taxId', 'exempt', 'features', 'billingHint']) {
        expect(data).not.toHaveProperty(key);
      }
    });

    it('a US tenant is provisioned and publishes its country (no price or tax id check here)', async () => {
      const { body } = await provision({
        slug: 'registered-us',
        country_code: 'US',
        registrationId: TEST_REGISTRATION_ID,
      }).expect(201);

      expect(publishedData(body.tenantId)['countryCode']).toBe('US');
    });

    it('does not read Billing: an id no registration has is still accepted by this route', async () => {
      const unknownId = '00000000-0000-4000-8000-0000000000ff';

      const { body } = await provision({
        slug: 'registered-unknown',
        registrationId: unknownId,
      }).expect(201);

      expect(publishedData(body.tenantId)['registrationId']).toBe(unknownId);
    });

    it.each([
      ['a missing registrationId', {}],
      ['a registrationId that is not a UUID', { registrationId: 'not-a-uuid' }],
    ])('refuses %s with 400 and creates no tenant', async (_label, extra) => {
      const slug = `registered-refused-${Math.random().toString(36).slice(2, 8)}`;
      const eventsBefore = eventBus.published.length;

      await provision({ slug, ...extra }).expect(400);

      expect(await ds.getRepository(TenantEntity).findOne({ where: { slug } })).toBeNull();
      expect(eventBus.published).toHaveLength(eventsBefore);
    });
  });

  describe('reserved slugs (UC-024 A9, UC-128)', () => {
    const provision = (slug: string) =>
      request(app.getHttpServer())
        .post('/internal/tenants')
        .set('X-Internal-Key', INTERNAL_KEY)
        .set('X-Platform-Admin-Key', PLATFORM_KEY)
        .send({
          name: 'Reservado',
          slug,
          adminEmail: 'r@r.com.br',
          country_code: 'BR',
          registrationId: TEST_REGISTRATION_ID,
        });

    it('refuses a reserved word with 422 SIGNUP_SLUG_RESERVED and creates nothing', async () => {
      const { body } = await provision('dashboard').expect(422);

      expect(body.code).toBe('SIGNUP_SLUG_RESERVED');
      expect(
        await ds.getRepository(TenantEntity).findOne({ where: { slug: 'dashboard' } }),
      ).toBeNull();
    });

    it('provisions the configured owner slug on the operator path', async () => {
      const { body } = await provision(OWNER_SLUG).expect(201);

      expect(body.slug).toBe(OWNER_SLUG);
    });

    it('keeps the operator codes unchanged: 400 SLUG_FORMAT_INVALID and 409 PLATFORM_SLUG_ALREADY_TAKEN', async () => {
      const invalid = await provision('Not Valid!').expect(400);
      expect(invalid.body.violations).toEqual(
        expect.arrayContaining([expect.objectContaining({ code: 'SLUG_FORMAT_INVALID' })]),
      );

      await provision(TAKEN_SLUG).expect(201);
      const taken = await provision(TAKEN_SLUG).expect(409);
      expect(taken.body.code).toBe('PLATFORM_SLUG_ALREADY_TAKEN');
    });
  });
});

describe('InternalTenantController with PLATFORM_OWNER_TENANT_SLUG unset (integration)', () => {
  let app: INestApplication;

  const provision = (slug: string) =>
    request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Internal-Key', INTERNAL_KEY)
      .set('X-Platform-Admin-Key', PLATFORM_KEY)
      .send({
        name: 'Sem dono',
        slug,
        adminEmail: 'n@n.com.br',
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID,
      });

  beforeAll(async () => {
    process.env['PLATFORM_ADMIN_KEY'] = PLATFORM_KEY;
    process.env['INTERNAL_API_KEY'] = INTERNAL_KEY;
    delete process.env['PLATFORM_OWNER_TENANT_SLUG'];
    ({ app } = await createPlatformIntegrationApp({
      extraProviders: [{ provide: APP_GUARD, useClass: InternalApiGuard }],
    }));
  });

  afterAll(async () => {
    await app.close();
    delete process.env['PLATFORM_ADMIN_KEY'];
    delete process.env['INTERNAL_API_KEY'];
  });

  it('still provisions an ordinary slug: no owner slug means no owner exception, not an error', async () => {
    const { body } = await provision(UNSET_OWNER_SLUG).expect(201);

    expect(body.slug).toBe(UNSET_OWNER_SLUG);
  });

  it('refuses ikaro on the operator path too: without a configured owner it is just a reserved word', async () => {
    const { body } = await provision('ikaro').expect(422);

    expect(body.code).toBe('SIGNUP_SLUG_RESERVED');
  });
});
