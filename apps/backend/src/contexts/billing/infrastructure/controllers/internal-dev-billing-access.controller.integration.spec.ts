// @tier standard

import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  SubscriptionEntityBuilder,
  SubscriptionItemEntityBuilder,
} from '../../../../test/builders/billing';
import { TenantEntityBuilder } from '../../../../test/builders/platform';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { TenantEntity } from '../../../platform/infrastructure/entities/tenant.entity';
import { SubscriptionItemEntity } from '../entities/subscription-item.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';

const INTERNAL_KEY = 'integ-evict-key-integ-evict-key-xx'; // ≥32 chars
const PLATFORM_KEY = 'integ-evict-platform-key-integ-evi'; // ≥32 chars
const KEYS = { 'X-Internal-Key': INTERNAL_KEY, 'X-Platform-Admin-Key': PLATFORM_KEY };
const evictUrl = (tenantId: string) => `/internal/dev/billing/tenants/${tenantId}/evict-access`;
const accessUrl = (tenantId: string) => `/internal/billing/tenants/${tenantId}/access`;

describe('InternalDevBillingAccessController (integration)', () => {
  describe('local', () => {
    let app: INestApplication;
    let ds: DataSource;
    const tenantIds: string[] = [];

    beforeAll(async () => {
      process.env['INTERNAL_API_KEY'] = INTERNAL_KEY;
      process.env['PLATFORM_ADMIN_KEY'] = PLATFORM_KEY;
      ({ app, ds } = await createBillingIntegrationApp());
    });

    afterEach(async () => {
      for (const table of ['subscription_items', 'subscriptions']) {
        await ds.query(`DELETE FROM "billing"."${table}" WHERE "tenant_id" = ANY($1::uuid[])`, [
          tenantIds,
        ]);
      }
      await ds.query(`DELETE FROM "platform"."tenants" WHERE "id" = ANY($1::uuid[])`, [tenantIds]);
      tenantIds.length = 0;
    });

    afterAll(async () => {
      await app.close();
      delete process.env['INTERNAL_API_KEY'];
      delete process.env['PLATFORM_ADMIN_KEY'];
    });

    // An operational tenant with a Platform row (a tenant with none is not-found on the access read).
    async function seedTenant(featureKeys: string[]): Promise<string> {
      const tenantId = uuidv7();
      tenantIds.push(tenantId);
      await ds
        .getRepository(TenantEntity)
        .insert(new TenantEntityBuilder().withId(tenantId).withSlug(`evict-${uuidv7()}`).build());
      const entity = new SubscriptionEntityBuilder()
        .withTenantId(tenantId)
        .withStatus('ACTIVE')
        .build();
      await ds.getRepository(SubscriptionEntity).insert(entity);
      for (const featureKey of featureKeys) {
        await ds
          .getRepository(SubscriptionItemEntity)
          .insert(
            new SubscriptionItemEntityBuilder()
              .withTenantId(tenantId)
              .withSubscriptionId(entity.id)
              .withFeatureKey(featureKey)
              .build(),
          );
      }
      return tenantId;
    }

    const featuresOf = async (tenantId: string): Promise<string[]> => {
      const { body } = await request(app.getHttpServer())
        .get(accessUrl(tenantId))
        .set(KEYS)
        .expect(200);
      return body.features.map((feature: { key: string }) => feature.key).sort();
    };

    const deleteItem = (tenantId: string, featureKey: string) =>
      ds.query(
        `DELETE FROM "billing"."subscription_items" WHERE "tenant_id" = $1 AND "feature_key" = $2`,
        [tenantId, featureKey],
      );

    it('serves the stale cached answer after a SQL edit until the route evicts it', async () => {
      const tenantId = await seedTenant(['HOTSITE', 'LOYALTY']);
      expect(await featuresOf(tenantId)).toEqual(['HOTSITE', 'LOYALTY']);
      await deleteItem(tenantId, 'LOYALTY');
      expect(await featuresOf(tenantId)).toEqual(['HOTSITE', 'LOYALTY']);

      const response = await request(app.getHttpServer()).post(evictUrl(tenantId)).set(KEYS);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ tenantId });
      expect(await featuresOf(tenantId)).toEqual(['HOTSITE']);
    });

    it("evicts only the given tenant's cached answer", async () => {
      const evicted = await seedTenant(['HOTSITE', 'LOYALTY']);
      const other = await seedTenant(['HOTSITE', 'LOYALTY']);
      await featuresOf(evicted);
      await featuresOf(other);
      await deleteItem(evicted, 'LOYALTY');
      await deleteItem(other, 'LOYALTY');

      await request(app.getHttpServer()).post(evictUrl(evicted)).set(KEYS).expect(200);

      expect(await featuresOf(evicted)).toEqual(['HOTSITE']);
      expect(await featuresOf(other)).toEqual(['HOTSITE', 'LOYALTY']);
    });

    it('is 401 with only the internal key, only the platform admin key, or neither', async () => {
      const tenantId = uuidv7();

      await request(app.getHttpServer())
        .post(evictUrl(tenantId))
        .set({ 'X-Internal-Key': INTERNAL_KEY })
        .expect(401);
      await request(app.getHttpServer())
        .post(evictUrl(tenantId))
        .set({ 'X-Platform-Admin-Key': PLATFORM_KEY })
        .expect(401);
      await request(app.getHttpServer()).post(evictUrl(tenantId)).expect(401);
    });

    it('is 400 for a tenant id that is not a UUID', async () => {
      await request(app.getHttpServer()).post(evictUrl('not-a-uuid')).set(KEYS).expect(400);
    });
  });

  describe('production', () => {
    let app: INestApplication;

    beforeAll(async () => {
      process.env['INTERNAL_API_KEY'] = INTERNAL_KEY;
      process.env['PLATFORM_ADMIN_KEY'] = PLATFORM_KEY;
      ({ app } = await createBillingIntegrationApp({ appEnv: 'production' }));
    });

    afterAll(async () => {
      await app.close();
      delete process.env['INTERNAL_API_KEY'];
      delete process.env['PLATFORM_ADMIN_KEY'];
    });

    it('answers 404 on the eviction route, whatever the keys', async () => {
      await request(app.getHttpServer()).post(evictUrl(uuidv7())).set(KEYS).expect(404);
    });
  });
});
