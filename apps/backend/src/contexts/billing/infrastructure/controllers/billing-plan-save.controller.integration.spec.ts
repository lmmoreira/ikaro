// @tier critical

import { INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  addDaysUTC,
  localDateStartUTC,
  utcDateToLocalDate,
} from '../../../../shared/utils/calendar-date';
import { ErrorFilter } from '../../../../shared/filters/error.filter';
import { TenantAccessGuard } from '../../../../shared/guards/tenant-access.guard';
import {
  BillingAccountEntityBuilder,
  SubscriptionEntityBuilder,
  SubscriptionItemEntityBuilder,
} from '../../../../test/builders/billing';
import { TenantEntityBuilder } from '../../../../test/builders/platform';
import { actorHeaders } from '../../../../test/utils/actor-headers';
import { createSuspendedExperienceApp } from '../../../../test/utils/suspended-experience-integration-app';
import { TenantEntity } from '../../../platform/infrastructure/entities/tenant.entity';
import { BillingAccountEntity } from '../entities/billing-account.entity';
import { SubscriptionItemEntity } from '../entities/subscription-item.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';

const DAY_MS = 24 * 60 * 60 * 1000;
const ZONE = 'America/Sao_Paulo';
// The paid period of every seeded tenant ends ten days from now: the next period starts the day after.
const PERIOD_END = new Date(Date.now() + 10 * DAY_MS);
type Item = { featureKey: string; tier: string };
const standard = (featureKey: string): Item => ({ featureKey, tier: 'STANDARD' });

// The real database behind the plan save and the trial confirm (UC-136, M26-S19b): the plan rows
// and their exclusion constraint, the status codes of the refusals and tenant isolation (the
// `PlanChanged` outbox drain is covered by the use case spec and the subscription repository's own
// outbox spec; this app replaces the outbox with an in-process bus). The provider is never reached by these cases (no
// unpaid next invoice is seeded); the provider steps are covered by the unit specs over the fake.
describe('BillingController plan save and confirm (integration, UC-136)', () => {
  let app: INestApplication;
  let ds: DataSource;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createSuspendedExperienceApp([
      { provide: APP_FILTER, useClass: ErrorFilter },
      { provide: APP_GUARD, useClass: TenantAccessGuard },
    ]));
  });

  afterAll(async () => {
    const ids = [tenantIds];
    await ds.query(
      `DELETE FROM "billing"."subscription_items" WHERE "tenant_id" = ANY($1::uuid[])`,
      ids,
    );
    await ds.query(
      `DELETE FROM "billing"."billing_accounts" WHERE "tenant_id" = ANY($1::uuid[])`,
      ids,
    );
    await ds.query(
      `DELETE FROM "billing"."subscriptions" WHERE "tenant_id" = ANY($1::uuid[])`,
      ids,
    );
    await ds.query(`DELETE FROM "platform"."tenants" WHERE "id" = ANY($1::uuid[])`, ids);
    await app.close();
  });

  const seedTenant = async (
    items: Item[],
    configure: (builder: SubscriptionEntityBuilder) => SubscriptionEntityBuilder = (b) => b,
    billable = true,
  ): Promise<string> => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    await ds.getRepository(TenantEntity).insert(
      new TenantEntityBuilder()
        .withId(tenantId)
        .withSlug(`save-${tenantId.slice(-12)}`)
        .withCreatedAt(new Date(Date.now() - 30 * DAY_MS))
        .build(),
    );
    const periodEnd = PERIOD_END;
    const subscription = configure(
      new SubscriptionEntityBuilder()
        .withTenantId(tenantId)
        .withStatus('ACTIVE')
        .withTrialEndsAt(null)
        .withNextDueDate('2030-01-20'),
    ).build();
    await ds.getRepository(SubscriptionEntity).insert(subscription);
    // The paid period: an ACTIVE subscription always has one, and the effective date follows it.
    await ds
      .getRepository(SubscriptionEntity)
      .update(
        { tenantId },
        { currentPeriodStart: new Date(Date.now() - 20 * DAY_MS), currentPeriodEnd: periodEnd },
      );
    for (const { featureKey, tier } of items) {
      await ds.getRepository(SubscriptionItemEntity).insert(
        new SubscriptionItemEntityBuilder()
          .withTenantId(tenantId)
          .withSubscriptionId(subscription.id)
          .withFeatureKey(featureKey)
          .withTier(tier)
          .withStartsAt(new Date(Date.now() - 30 * DAY_MS))
          .build(),
      );
    }
    const account = new BillingAccountEntityBuilder()
      .withTenantId(tenantId)
      .withTaxId('CPF', '11144477735')
      .withAddress(
        billable
          ? {
              street: 'Rua A',
              number: '10',
              city: 'São Paulo',
              state: 'SP',
              zipCode: '01310-100',
            }
          : null,
      );
    await ds.getRepository(BillingAccountEntity).insert(account.build());
    return tenantId;
  };

  const as = (tenantId: string, role: 'MANAGER' | 'STAFF' = 'MANAGER') =>
    actorHeaders(tenantId, uuidv7(), role);
  const put = (tenantId: string, items: unknown, role: 'MANAGER' | 'STAFF' = 'MANAGER') =>
    request(app.getHttpServer()).put('/billing/plan').set(as(tenantId, role)).send({ items });
  const itemsOf = (tenantId: string) =>
    ds.getRepository(SubscriptionItemEntity).find({ where: { tenantId } });

  it('schedules the removal at the next period, keeps today’s row and starts the change the day after the paid period', async () => {
    const tenantId = await seedTenant([standard('HOTSITE'), standard('BOOKING')]);

    const { body } = await put(tenantId, [standard('HOTSITE')]).expect(200);

    expect(body).toMatchObject({
      deferredBecauseNextInvoicePaid: false,
      openCharge: null,
      planConfirmedAt: null,
    });
    // The change starts the local day after the paid period ends (ten days from now), never now.
    const effective = addDaysUTC(utcDateToLocalDate(PERIOD_END, ZONE), 1);
    expect(body.effectiveFrom).toBe(effective);
    const booking = (await itemsOf(tenantId)).find((item) => item.featureKey === 'BOOKING')!;
    expect(booking.endsAt?.getTime()).toBe(localDateStartUTC(effective, ZONE).getTime());
    expect(booking.endsAt!.getTime()).toBeGreaterThan(Date.now());
    const hotsite = (await itemsOf(tenantId)).find((item) => item.featureKey === 'HOTSITE')!;
    expect(hotsite.endsAt).toBeNull();
  });

  it('is idempotent: the same selection again leaves the plan rows exactly as they were', async () => {
    const tenantId = await seedTenant([standard('HOTSITE'), standard('BOOKING')]);
    await put(tenantId, [standard('HOTSITE')]).expect(200);
    const before = await itemsOf(tenantId);

    await put(tenantId, [standard('HOTSITE')]).expect(200);

    const after = await itemsOf(tenantId);
    expect(after.map((item) => [item.id, item.endsAt])).toEqual(
      before.map((item) => [item.id, item.endsAt]),
    );
  });

  it.each([
    [
      'an unmet dependency',
      [standard('HOTSITE'), standard('LOYALTY')],
      422,
      'BILLING_FEATURE_HAS_DEPENDENTS',
    ],
    ['an empty plan', [], 422, 'BILLING_PLAN_EMPTY'],
  ])('refuses %s with its documented status and code', async (_label, items, status, code) => {
    const tenantId = await seedTenant([
      standard('HOTSITE'),
      standard('BOOKING'),
      standard('LOYALTY'),
    ]);

    const { body } = await put(tenantId, items).expect(status);

    expect(body.code).toBe(code);
  });

  it('refuses a save while PAST_DUE, with the documented 409', async () => {
    const tenantId = await seedTenant([standard('HOTSITE')], (b) =>
      b.withStatus('PAST_DUE').withPastDueSince(new Date(Date.now() - DAY_MS)),
    );

    const { body } = await put(tenantId, [standard('HOTSITE')]).expect(409);

    expect(body.code).toBe('BILLING_PLAN_CHANGE_NOT_ALLOWED');
  });

  it('refuses a save with no billing address, 422 BILLING_ADDRESS_REQUIRED', async () => {
    const tenantId = await seedTenant([standard('HOTSITE')], (b) => b, false);

    const { body } = await put(tenantId, [standard('HOTSITE')]).expect(422);

    expect(body.code).toBe('BILLING_ADDRESS_REQUIRED');
  });

  it('refuses a STAFF token with 403', async () => {
    const tenantId = await seedTenant([standard('HOTSITE')]);

    await put(tenantId, [standard('HOTSITE')], 'STAFF').expect(403);
  });

  it('confirms nothing outside a trial: 409 BILLING_PLAN_CHANGE_NOT_ALLOWED, and 403 for STAFF', async () => {
    const tenantId = await seedTenant([standard('HOTSITE')]);

    const { body } = await request(app.getHttpServer())
      .post('/billing/plan/confirm')
      .set(as(tenantId))
      .expect(409);
    await request(app.getHttpServer())
      .post('/billing/plan/confirm')
      .set(as(tenantId, 'STAFF'))
      .expect(403);

    expect(body.code).toBe('BILLING_PLAN_CHANGE_NOT_ALLOWED');
  });

  it('writes only the caller’s own subscription: another tenant’s plan rows are untouched', async () => {
    const mine = await seedTenant([standard('HOTSITE'), standard('BOOKING')]);
    const theirs = await seedTenant([standard('HOTSITE'), standard('BOOKING')]);

    await put(mine, [standard('HOTSITE')]).expect(200);

    const theirRows = await itemsOf(theirs);
    expect(theirRows.every((item) => item.endsAt === null)).toBe(true);
  });
});
