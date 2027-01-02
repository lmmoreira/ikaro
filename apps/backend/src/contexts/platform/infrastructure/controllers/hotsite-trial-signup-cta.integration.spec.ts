// @tier standard

import { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import request from 'supertest';
import { DataSource, In } from 'typeorm';
import { PlatformErrorCode } from '@ikaro/types';
import {
  HotsiteConfigEntityBuilder,
  TenantEntityBuilder,
} from '../../../../test/builders/platform';
import { InternalApiGuard } from '../../../../shared/guards/internal-api.guard';
import { TENANT_ACCESS_PORT } from '../../../../shared/ports/tenant-access.port';
import { InMemoryTenantAccessPort } from '../../../../test/infrastructure/in-memory-tenant-access.port';
import { createPlatformIntegrationApp } from '../../../../test/utils/platform-integration-app';
import { HotsiteConfigEntity } from '../entities/hotsite-config.entity';
import { TenantEntity } from '../entities/tenant.entity';

// UC-131: the TRIAL_SIGNUP_CTA module is the platform-owner tenant's only. The owner is the tenant
// whose slug equals PLATFORM_OWNER_TENANT_SLUG, so the app is built with that variable set.
const OWNER_SLUG = 'cta-integ-owner';
const OWNER = 'e5f6a7b8-0000-0000-0000-000000000001';
const OTHER = 'e5f6a7b8-0000-0000-0000-000000000002';
const INTERNAL_KEY = 'integ-trial-cta-key-trial-cta-x'; // exactly 32 chars

const HERO = {
  type: 'HERO',
  enabled: true,
  data: { variant: 'centered', title: 'T', ctaLabel: 'Go', ctaTarget: 'booking-form' },
};
const cta = (enabled: boolean) => ({
  type: 'TRIAL_SIGNUP_CTA',
  enabled,
  data: { title: 'Teste o Ikaro grátis', ctaLabel: 'Começar meu teste' },
  presentation: { surface: 'primary' },
});

describe('TRIAL_SIGNUP_CTA module (integration, UC-131)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let access: InMemoryTenantAccessPort;

  const adminGet = (tenantId: string) =>
    request(app.getHttpServer())
      .get('/tenants/hotsite')
      .set('X-Internal-Key', INTERNAL_KEY)
      .set('X-Tenant-ID', tenantId)
      .set('X-Actor-Role', 'MANAGER');

  const adminPatch = (tenantId: string, layout: unknown[]) =>
    request(app.getHttpServer())
      .patch('/tenants/hotsite')
      .set('X-Internal-Key', INTERNAL_KEY)
      .set('X-Tenant-ID', tenantId)
      .set('X-Actor-Role', 'MANAGER')
      .send({ layout });

  // The manifest carries every layout entry with its `enabled` flag; the page renders only the
  // enabled ones (docs/HOTSITE_DYNAMIC_ARCHITECTURE.md § app/[slug]/page.tsx).
  const manifestModules = async (
    tenantId: string,
  ): Promise<{ type: string; enabled: boolean }[]> => {
    const { body } = await request(app.getHttpServer())
      .get('/hotsite')
      .set('X-Internal-Key', INTERNAL_KEY)
      .set('X-Tenant-ID', tenantId)
      .expect(200);
    return body.layout as { type: string; enabled: boolean }[];
  };
  const manifestTypes = async (tenantId: string): Promise<string[]> =>
    (await manifestModules(tenantId)).map((module) => module.type);

  beforeAll(async () => {
    process.env['INTERNAL_API_KEY'] = INTERNAL_KEY;
    process.env['PLATFORM_OWNER_TENANT_SLUG'] = OWNER_SLUG;
    ({ app, ds } = await createPlatformIntegrationApp({
      extraProviders: [{ provide: APP_GUARD, useClass: InternalApiGuard }],
    }));
    access = app.get<InMemoryTenantAccessPort>(TENANT_ACCESS_PORT);

    await ds
      .getRepository(TenantEntity)
      .save(new TenantEntityBuilder().withId(OWNER).withSlug(OWNER_SLUG).build());
    await ds
      .getRepository(TenantEntity)
      .save(new TenantEntityBuilder().withId(OTHER).withSlug('cta-integ-other').build());
    for (const tenantId of [OWNER, OTHER]) {
      await ds.getRepository(HotsiteConfigEntity).save(
        new HotsiteConfigEntityBuilder()
          .withId(`f${tenantId.slice(1)}`)
          .withTenantId(tenantId)
          .withIsPublished(true)
          .build(),
      );
    }
  });

  afterAll(async () => {
    // Fixed tenant ids: leave nothing behind for a later spec of the same Postgres container.
    await ds.getRepository(HotsiteConfigEntity).delete({ tenantId: In([OWNER, OTHER]) });
    await ds.getRepository(TenantEntity).delete({ id: In([OWNER, OTHER]) });
    await app.close();
    delete process.env['PLATFORM_OWNER_TENANT_SLUG'];
  });

  afterEach(() => {
    access.reactivate(OWNER);
    access.reactivate(OTHER);
  });

  it('lets the owner tenant save the module: PATCH and GET return it with isPlatformOwner true', async () => {
    const patched = await adminPatch(OWNER, [HERO, cta(true)]).expect(200);

    expect(patched.body.isPlatformOwner).toBe(true);
    expect(patched.body.layout.map((m: { type: string }) => m.type)).toEqual([
      'HERO',
      'TRIAL_SIGNUP_CTA',
    ]);

    const read = await adminGet(OWNER).expect(200);
    expect(read.body.isPlatformOwner).toBe(true);
    expect(read.body.layout[1]).toMatchObject({
      type: 'TRIAL_SIGNUP_CTA',
      enabled: true,
      data: { title: 'Teste o Ikaro grátis', ctaLabel: 'Começar meu teste' },
      presentation: { surface: 'primary' },
    });
  });

  it('the public manifest carries it with its enabled flag, so the page renders it only when enabled', async () => {
    await adminPatch(OWNER, [HERO, cta(true)]).expect(200);
    const enabled = (await manifestModules(OWNER)).find((m) => m.type === 'TRIAL_SIGNUP_CTA');
    expect(enabled?.enabled).toBe(true);

    await adminPatch(OWNER, [HERO, cta(false)]).expect(200);
    const disabled = (await manifestModules(OWNER)).find((m) => m.type === 'TRIAL_SIGNUP_CTA');
    expect(disabled?.enabled).toBe(false);
  });

  it('entitlement filtering never removes it: a tenant holding no feature at all still gets it', async () => {
    await adminPatch(OWNER, [HERO, cta(true)]).expect(200);
    access.seed(OWNER, {
      status: 'ACTIVE',
      suspensionReason: null,
      operational: true,
      features: [],
    });

    expect(await manifestTypes(OWNER)).toContain('TRIAL_SIGNUP_CTA');
  });

  it('rejects the module for any other tenant with 422 and leaves its layout unchanged', async () => {
    const before = (await adminGet(OTHER).expect(200)).body.layout;

    const { body } = await adminPatch(OTHER, [HERO, cta(true)]).expect(422);

    expect(body.code).toBe(PlatformErrorCode.HOTSITE_MODULE_OWNER_ONLY);
    expect(body.field).toBe('layout');
    expect((await adminGet(OTHER).expect(200)).body.layout).toEqual(before);
  });

  it("tenant isolation: another tenant's rejected attempt leaves the owner's row untouched", async () => {
    await adminPatch(OWNER, [HERO, cta(true)]).expect(200);
    const ownerBefore = (await adminGet(OWNER).expect(200)).body;

    await adminPatch(OTHER, [HERO, cta(true)]).expect(422);

    const ownerAfter = (await adminGet(OWNER).expect(200)).body;
    expect(ownerAfter.layout).toEqual(ownerBefore.layout);
    expect(ownerAfter.updatedAt).toEqual(ownerBefore.updatedAt);
  });

  it('rejects a disabled entry for another tenant too', async () => {
    const { body } = await adminPatch(OTHER, [HERO, cta(false)]).expect(422);

    expect(body.code).toBe(PlatformErrorCode.HOTSITE_MODULE_OWNER_ONLY);
  });

  it("tenant isolation: another tenant's read says it is not the owner and never shows the owner's layout", async () => {
    await adminPatch(OWNER, [HERO, cta(true)]).expect(200);

    const { body } = await adminGet(OTHER).expect(200);

    expect(body.isPlatformOwner).toBe(false);
    expect(body.layout.map((m: { type: string }) => m.type)).not.toContain('TRIAL_SIGNUP_CTA');
    expect(await manifestTypes(OTHER)).not.toContain('TRIAL_SIGNUP_CTA');
  });
});
