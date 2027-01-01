// @tier critical

import { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { BillingErrorCode, GenericErrorCode } from '@ikaro/types';
import { CustomerEntityBuilder } from '../../../../test/builders/customer';
import { CustomerEntity } from '../entities/customer.entity';
import { InternalApiGuard } from '../../../../shared/guards/internal-api.guard';
import { InMemoryTenantAccessPort } from '../../../../test/infrastructure/in-memory-tenant-access.port';
import { TENANT_ACCESS_PORT } from '../../../../shared/ports/tenant-access.port';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { createCustomerIntegrationApp } from '../../../../test/utils/customer-integration-app';

const INTERNAL_KEY = 'integ-cust-key-integ-cust-key-xxx'; // 34 chars (≥32)

describe('InternalCustomerController (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;

  beforeAll(async () => {
    process.env['INTERNAL_API_KEY'] = INTERNAL_KEY;
    ({ app, ds } = await createCustomerIntegrationApp({
      extraProviders: [{ provide: APP_GUARD, useClass: InternalApiGuard }],
    }));
  });

  afterAll(async () => {
    await app.close();
    delete process.env['INTERNAL_API_KEY'];
  });

  it('returns 401 when X-Internal-Key header is absent', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/internal/customers/tenants?googleOAuthId=any-sub')
      .expect(401);

    expect(body.status).toBe(401);
    expect(body.type).toBe('about:blank');
  });

  it('returns 400 when googleOAuthId query param is absent', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/internal/customers/tenants')
      .set('X-Internal-Key', INTERNAL_KEY)
      .expect(400);

    expect(body.status).toBe(400);
    expect(body.detail).toBe('Request validation failed');
    expect(body.violations).toEqual([
      expect.objectContaining({
        field: 'googleOAuthId',
        code: GenericErrorCode.FIELD_REQUIRED,
      }),
    ]);
  });

  it('returns empty array when no customer records exist for the given googleOAuthId', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/internal/customers/tenants?googleOAuthId=no-such-sub')
      .set('X-Internal-Key', INTERNAL_KEY)
      .expect(200);

    expect(body).toEqual([]);
  });

  it('returns the customer tenant entries for a known googleOAuthId', async () => {
    const tenantId = '00000000-0000-0000-0000-000000000020';
    const entity = new CustomerEntityBuilder()
      .withTenantId(tenantId)
      .withGoogleOAuthId('google-sub-m03s06-01')
      .withEmail('joao-m03s06@lavacar.com.br')
      .build();
    await ds.getRepository(CustomerEntity).save(entity);

    const { body } = await request(app.getHttpServer())
      .get('/internal/customers/tenants?googleOAuthId=google-sub-m03s06-01')
      .set('X-Internal-Key', INTERNAL_KEY)
      .expect(200);

    expect(body).toHaveLength(1);
    expect(body[0].tenantId).toBe(tenantId);
    expect(body[0].customerId).toBe(entity.id);
  });

  it('tenant isolation: returns only entries for the specified googleOAuthId', async () => {
    const entity1 = new CustomerEntityBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000021')
      .withGoogleOAuthId('google-sub-m03s06-alice')
      .withEmail('alice-m03s06@lavacar.com.br')
      .build();
    const entity2 = new CustomerEntityBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000022')
      .withGoogleOAuthId('google-sub-m03s06-bob')
      .withEmail('bob-m03s06@lavacar.com.br')
      .build();
    await ds.getRepository(CustomerEntity).save([entity1, entity2]);

    const { body } = await request(app.getHttpServer())
      .get('/internal/customers/tenants?googleOAuthId=google-sub-m03s06-alice')
      .set('X-Internal-Key', INTERNAL_KEY)
      .expect(200);

    expect(body).toHaveLength(1);
    expect(body[0].tenantId).toBe('00000000-0000-0000-0000-000000000021');
  });

  it('returns multiple entries when the same googleOAuthId exists in multiple tenants', async () => {
    const sub = 'google-sub-m03s06-multi';
    const entityA = new CustomerEntityBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000023')
      .withGoogleOAuthId(sub)
      .withEmail('multi-a-m03s06@lavacar.com.br')
      .build();
    const entityB = new CustomerEntityBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000024')
      .withGoogleOAuthId(sub)
      .withEmail('multi-b-m03s06@lavacar.com.br')
      .build();
    await ds.getRepository(CustomerEntity).save([entityA, entityB]);

    const { body } = await request(app.getHttpServer())
      .get(`/internal/customers/tenants?googleOAuthId=${sub}`)
      .set('X-Internal-Key', INTERNAL_KEY)
      .expect(200);

    expect(body).toHaveLength(2);
    const tenantIds = (body as { tenantId: string }[]).map((r) => r.tenantId);
    expect(tenantIds).toContain('00000000-0000-0000-0000-000000000023');
    expect(tenantIds).toContain('00000000-0000-0000-0000-000000000024');
  });

  describe('POST /internal/customers at a tenant with a purge requested', () => {
    const register = (tenantId: string, googleOAuthId: string) =>
      request(app.getHttpServer())
        .post('/internal/customers')
        .set('X-Internal-Key', INTERNAL_KEY)
        .send({ tenantId, googleOAuthId, email: 'novo@example.com', name: 'Novo Cliente' });

    it('refuses a new customer with 403 TENANT_SUSPENDED and writes no row', async () => {
      const tenantId = uuidv7();
      app.get<InMemoryTenantAccessPort>(TENANT_ACCESS_PORT).seedPurging(tenantId);

      const { body } = await register(tenantId, 'sub-purging-new').expect(403);

      expect(body.code).toBe(BillingErrorCode.TENANT_SUSPENDED);
      expect(await ds.getRepository(CustomerEntity).countBy({ tenantId })).toBe(0);
    });

    it('still answers a customer that already exists (a login is not a registration)', async () => {
      const tenantId = uuidv7();
      const entity = new CustomerEntityBuilder()
        .withTenantId(tenantId)
        .withGoogleOAuthId('sub-purging-existing')
        .build();
      await ds.getRepository(CustomerEntity).save(entity);
      app.get<InMemoryTenantAccessPort>(TENANT_ACCESS_PORT).seedPurging(tenantId);

      const { body } = await register(tenantId, 'sub-purging-existing').expect(200);

      expect(body).toEqual({ customerId: entity.id, created: false });
    });

    it('registers a new customer at a tenant with no purge requested', async () => {
      const tenantId = uuidv7();

      const { body } = await register(tenantId, 'sub-operational-new').expect(200);

      expect(body.created).toBe(true);
      expect(await ds.getRepository(CustomerEntity).countBy({ tenantId })).toBe(1);
    });
  });
});
