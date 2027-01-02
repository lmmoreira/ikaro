// @tier critical

import { INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { ErrorFilter } from '../../../../shared/filters/error.filter';
import { TenantAccessGuard } from '../../../../shared/guards/tenant-access.guard';
import { addDaysUTC, todayUTC } from '../../../../shared/utils/calendar-date';
import {
  BillingAccountEntityBuilder,
  SubscriptionEntityBuilder,
  SubscriptionItemEntityBuilder,
} from '../../../../test/builders/billing';
import { TenantEntityBuilder } from '../../../../test/builders/platform';
import { actorHeaders } from '../../../../test/utils/actor-headers';
import { createSuspendedExperienceApp } from '../../../../test/utils/suspended-experience-integration-app';
import { TenantEntity } from '../../../platform/infrastructure/entities/tenant.entity';
import { IssueNextChargesJob } from '../../application/jobs/issue-next-charges.job';
import { BillingAccountEntity } from '../entities/billing-account.entity';
import { ChargeLineEntity } from '../entities/charge-line.entity';
import { ChargeEntity } from '../entities/charge.entity';
import { SubscriptionItemEntity } from '../entities/subscription-item.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';
import { deleteOutboxRows } from '../../../../test/utils/outbox-rows';

const INTERNAL_KEY = 'integ-price-e2e-key-integ-price-e2e-k'; // ≥32 chars
const PLATFORM_KEY = 'integ-price-e2e-platform-key-integ-p'; // ≥32 chars
const KEYS = {
  'X-Internal-Key': INTERNAL_KEY,
  'X-Platform-Admin-Key': PLATFORM_KEY,
  'X-Correlation-ID': uuidv7(),
};
const OPERATOR = { operator: 'integ-s38-e2e', reason: 'integration test' };
const DAY_MS = 24 * 60 * 60 * 1000;
const VERSIONS_URL = '/internal/billing/feature-prices/HOTSITE/BR/STANDARD/versions';

// What a tenant and the invoice issuer see after an operator apply: the plan and the summary carry
// the upcoming amount, and the next invoice is priced by the period it covers, never by the day it
// is issued. `feature_prices` is shared by every spec of the run, so each test puts the BR rows back
// as it found them (`docs/ENGINEERING_RULES_TESTING.md` § An integration test seeding fixtures).
describe('Operator price change, seen by tenants and by the invoice issuer (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let priceSnapshot: unknown[];
  let versionSnapshot: unknown[];
  const tenantIds: string[] = [];

  const post = (body: unknown) =>
    request(app.getHttpServer())
      .post(VERSIONS_URL)
      .set(KEYS)
      .send(body as object);
  const getAs = (path: string, tenantId: string) =>
    request(app.getHttpServer())
      .get(path)
      .set(actorHeaders(tenantId, uuidv7(), 'MANAGER'));

  const seedTenant = async (nextDueDate: string): Promise<string> => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    await ds.getRepository(TenantEntity).insert(
      new TenantEntityBuilder()
        .withId(tenantId)
        .withSlug(`pce-${tenantId.slice(-12)}`)
        .withCreatedAt(new Date(Date.now() - 60 * DAY_MS))
        .build(),
    );
    const subscription = new SubscriptionEntityBuilder()
      .withTenantId(tenantId)
      .withStatus('ACTIVE')
      .withTrialEndsAt(null)
      .withNextDueDate(nextDueDate)
      .build();
    await ds.getRepository(SubscriptionEntity).insert(subscription);
    await ds.getRepository(SubscriptionItemEntity).insert(
      new SubscriptionItemEntityBuilder()
        .withTenantId(tenantId)
        .withSubscriptionId(subscription.id)
        .withFeatureKey('HOTSITE')
        .withStartsAt(new Date(Date.now() - 60 * DAY_MS))
        .build(),
    );
    await ds.getRepository(BillingAccountEntity).insert(
      new BillingAccountEntityBuilder()
        .withTenantId(tenantId)
        .withTaxId('CPF', '11144477735')
        .withBillingEmail(`pce-${tenantId.slice(-8)}@example.com`)
        .withAddress({
          street: 'Rua A',
          number: '10',
          city: 'São Paulo',
          state: 'SP',
          zipCode: '01310-100',
        })
        .build(),
    );
    return tenantId;
  };

  const issueDueCharges = () => app.get(IssueNextChargesJob).run({ correlationId: uuidv7() });
  const chargeOf = async (tenantId: string) => {
    const charges = await ds.getRepository(ChargeEntity).find({ where: { tenantId } });
    expect(charges).toHaveLength(1);
    const lines = await ds.getRepository(ChargeLineEntity).find({ where: { tenantId } });
    return { amountMinor: charges[0]!.amountMinor, lineUnits: lines.map((l) => l.unitPriceMinor) };
  };

  beforeAll(async () => {
    process.env['INTERNAL_API_KEY'] = INTERNAL_KEY;
    process.env['PLATFORM_ADMIN_KEY'] = PLATFORM_KEY;
    ({ app, ds } = await createSuspendedExperienceApp([
      { provide: APP_FILTER, useClass: ErrorFilter },
      { provide: APP_GUARD, useClass: TenantAccessGuard },
    ]));
  });

  beforeEach(async () => {
    priceSnapshot = (
      await ds.query(
        `SELECT row_to_json(p) AS r FROM "billing"."feature_prices" p WHERE p."country_code" = 'BR'`,
      )
    ).map((row: { r: unknown }) => row.r);
    versionSnapshot = (
      await ds.query(
        `SELECT row_to_json(v) AS r FROM "billing"."feature_price_versions" v
         WHERE v."feature_price_id" IN (SELECT "id" FROM "billing"."feature_prices" WHERE "country_code" = 'BR')`,
      )
    ).map((row: { r: unknown }) => row.r);
  });

  afterEach(async () => {
    await ds.query(
      `DELETE FROM "billing"."feature_price_versions"
       WHERE "feature_price_id" IN (SELECT "id" FROM "billing"."feature_prices" WHERE "country_code" = 'BR')`,
    );
    await ds.query(`DELETE FROM "billing"."feature_prices" WHERE "country_code" = 'BR'`);
    await ds.query(
      `INSERT INTO "billing"."feature_prices"
       SELECT * FROM jsonb_populate_recordset(null::"billing"."feature_prices", $1::jsonb)`,
      [JSON.stringify(priceSnapshot)],
    );
    await ds.query(
      `INSERT INTO "billing"."feature_price_versions"
       SELECT * FROM jsonb_populate_recordset(null::"billing"."feature_price_versions", $1::jsonb)`,
      [JSON.stringify(versionSnapshot)],
    );
    const ids = [tenantIds];
    await deleteOutboxRows(ds, tenantIds);
    await ds.query(`DELETE FROM "billing"."charge_lines" WHERE "tenant_id" = ANY($1::uuid[])`, ids);
    await ds.query(`DELETE FROM "billing"."charges" WHERE "tenant_id" = ANY($1::uuid[])`, ids);
    await ds.query(
      `DELETE FROM "billing"."billing_accounts" WHERE "tenant_id" = ANY($1::uuid[])`,
      ids,
    );
    await ds.query(
      `DELETE FROM "billing"."subscription_items" WHERE "tenant_id" = ANY($1::uuid[])`,
      ids,
    );
    await ds.query(
      `DELETE FROM "billing"."subscriptions" WHERE "tenant_id" = ANY($1::uuid[])`,
      ids,
    );
    await ds.query(`DELETE FROM "platform"."tenants" WHERE "id" = ANY($1::uuid[])`, ids);
    tenantIds.length = 0;
  });

  afterAll(async () => {
    await app.close();
    delete process.env['INTERNAL_API_KEY'];
    delete process.env['PLATFORM_ADMIN_KEY'];
  });

  it('shows the upcoming amount and date on the plan and on the summary of an affected tenant', async () => {
    const tenantId = await seedTenant(addDaysUTC(todayUTC(), 20));
    const effectiveFrom = addDaysUTC(todayUTC(), 60);

    await post({ amountMinor: 5200, effectiveFrom, ...OPERATOR }).expect(201);

    const plan = (await getAs('/billing/plan', tenantId).expect(200)).body;
    const hotsite = plan.features.find((f: { featureKey: string }) => f.featureKey === 'HOTSITE');
    expect(hotsite.tiers[0].unitPriceMinor).toBe(4900);
    expect(hotsite.tiers[0].upcoming).toEqual({ amountMinor: 5200, effectiveFrom });
    const summary = (await getAs('/billing/summary', tenantId).expect(200)).body;
    expect(summary.upcomingPriceChanges).toEqual([
      {
        featureKey: 'HOTSITE',
        tier: 'STANDARD',
        currentAmountMinor: 4900,
        newAmountMinor: 5200,
        effectiveFrom,
      },
    ]);
  });

  it('prices the next invoice by the period it covers: old before effectiveFrom, new from it, an issued invoice untouched', async () => {
    const issuedBefore = await seedTenant(todayUTC());
    await issueDueCharges();
    const issuedAtOldPrice = await chargeOf(issuedBefore);
    const effectiveFrom = addDaysUTC(todayUTC(), 1);

    await post({ amountMinor: 4000, effectiveFrom, ...OPERATOR }).expect(201);

    const startsBefore = await seedTenant(todayUTC());
    const startsOnOrAfter = await seedTenant(addDaysUTC(todayUTC(), 5));
    await issueDueCharges();
    expect(issuedAtOldPrice).toEqual({ amountMinor: '4900', lineUnits: ['4900'] });
    expect(await chargeOf(issuedBefore)).toEqual(issuedAtOldPrice);
    expect(await chargeOf(startsBefore)).toEqual({ amountMinor: '4900', lineUnits: ['4900'] });
    expect(await chargeOf(startsOnOrAfter)).toEqual({ amountMinor: '4000', lineUnits: ['4000'] });
  });
});
