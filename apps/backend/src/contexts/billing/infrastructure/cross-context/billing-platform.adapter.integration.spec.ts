import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { TenantEntityBuilder } from '../../../../test/builders/platform';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { TenantEntity } from '../../../platform/infrastructure/entities/tenant.entity';
import {
  BILLING_PLATFORM_PORT,
  IBillingPlatformPort,
} from '../../application/ports/billing-platform.port';
import { PLATFORM_OWNER_POLICY } from '../../../platform/domain/platform-owner.policy';
import { BillingTenantNotFoundError } from '../../domain/errors/billing-domain.error';

const OWNER_SLUG = `owner-${uuidv7().slice(-12)}`;

describe('BillingPlatformAdapter (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let port: IBillingPlatformPort;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    process.env['PLATFORM_OWNER_TENANT_SLUG'] = OWNER_SLUG;
    ({ app, ds } = await createBillingIntegrationApp());
    port = app.get<IBillingPlatformPort>(BILLING_PLATFORM_PORT);
  });

  afterEach(async () => {
    await ds.query(`DELETE FROM "platform"."tenants" WHERE "id" = ANY($1::uuid[])`, [tenantIds]);
    tenantIds.length = 0;
  });

  afterAll(async () => {
    await app.close();
    delete process.env['PLATFORM_OWNER_TENANT_SLUG'];
  });

  it('returns the real tenant’s createdAt, countryCode, timezone and slug through GetTenantBillingInfoUseCase', async () => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    const slug = `adapter-${uuidv7()}`;
    const createdAt = new Date('2026-03-04T05:06:07.000Z');
    await ds
      .getRepository(TenantEntity)
      .insert(
        new TenantEntityBuilder().withId(tenantId).withSlug(slug).withCreatedAt(createdAt).build(),
      );

    const info = await port.getTenantInfo(tenantId);

    expect(info).toEqual({
      tenantId,
      slug,
      countryCode: 'BR',
      timezone: 'America/Sao_Paulo',
      createdAt,
      isActive: true,
    });
  });

  it('raises a typed not-found, not a transient error, for an unknown tenant id', async () => {
    await expect(port.getTenantInfo(uuidv7())).rejects.toBeInstanceOf(BillingTenantNotFoundError);
  });

  it('reads the name and slug of the requested tenants in one batch, leaving out an unknown id and an id nobody asked for', async () => {
    const [a, b, outside] = [uuidv7(), uuidv7(), uuidv7()];
    tenantIds.push(a, b, outside);
    const repo = ds.getRepository(TenantEntity);
    await repo.insert(
      new TenantEntityBuilder()
        .withId(a)
        .withSlug(`ident-a-${a.slice(-8)}`)
        .build(),
    );
    await repo.insert(
      new TenantEntityBuilder()
        .withId(b)
        .withSlug(`ident-b-${b.slice(-8)}`)
        .build(),
    );
    await repo.insert(
      new TenantEntityBuilder()
        .withId(outside)
        .withSlug(`ident-c-${outside.slice(-8)}`)
        .build(),
    );

    const identities = await port.getTenantIdentities([a, b, uuidv7()]);

    expect(identities.map((i) => i.tenantId).sort()).toEqual([a, b].sort());
    expect(identities.find((i) => i.tenantId === a)).toMatchObject({
      slug: `ident-a-${a.slice(-8)}`,
    });
    await expect(port.getTenantIdentities([])).resolves.toEqual([]);
  });

  it('answers isPlatformOwner from the one PlatformOwnerPolicy: true only for the owner slug, false for an unknown tenant', async () => {
    const owner = uuidv7();
    const other = uuidv7();
    tenantIds.push(owner, other);
    const repo = ds.getRepository(TenantEntity);
    await repo.insert(new TenantEntityBuilder().withId(owner).withSlug(OWNER_SLUG).build());
    await repo.insert(
      new TenantEntityBuilder()
        .withId(other)
        .withSlug(`not-owner-${other.slice(-8)}`)
        .build(),
    );

    await expect(port.isPlatformOwner(owner)).resolves.toBe(true);
    await expect(port.isPlatformOwner(other)).resolves.toBe(false);
    await expect(port.isPlatformOwner(uuidv7())).resolves.toBe(false);
    // The same instance Platform's own use cases inject (one policy, one variable).
    expect(app.get(PLATFORM_OWNER_POLICY, { strict: false }).isOwner(OWNER_SLUG)).toBe(true);
  });
});
