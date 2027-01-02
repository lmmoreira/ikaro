// @tier critical

import { INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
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
import { ChargeLineEntity } from '../entities/charge-line.entity';
import { ChargeEntity } from '../entities/charge.entity';
import { SubscriptionItemEntity } from '../entities/subscription-item.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_END = new Date(Date.now() + 10 * DAY_MS);

// The real database behind cancel and reactivate (UC-133, UC-134, M26-S20): the route wiring, the
// status codes of every refusal, the manager-only role guard and the suspension policy that lets a
// manager of a SUSPENDED tenant reach both routes. The provider steps run over the fake provider.
describe('BillingController cancel and reactivate (integration, UC-133, UC-134)', () => {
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
    for (const table of ['charge_lines', 'charges', 'subscription_items', 'billing_accounts']) {
      await ds.query(`DELETE FROM "billing"."${table}" WHERE "tenant_id" = ANY($1::uuid[])`, ids);
    }
    await ds.query(
      `DELETE FROM "billing"."subscriptions" WHERE "tenant_id" = ANY($1::uuid[])`,
      ids,
    );
    await ds.query(`DELETE FROM "platform"."tenants" WHERE "id" = ANY($1::uuid[])`, ids);
    await app.close();
  });

  const seedTenant = async (
    configure: (builder: SubscriptionEntityBuilder) => SubscriptionEntityBuilder = (b) => b,
    billable = true,
  ): Promise<string> => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    await ds.getRepository(TenantEntity).insert(
      new TenantEntityBuilder()
        .withId(tenantId)
        .withSlug(`cancel-${tenantId.slice(-12)}`)
        .withCreatedAt(new Date(Date.now() - 30 * DAY_MS))
        .build(),
    );
    const subscription = configure(
      new SubscriptionEntityBuilder()
        .withTenantId(tenantId)
        .withStatus('ACTIVE')
        .withTrialEndsAt(null)
        .withNextDueDate('2030-01-20'),
    ).build();
    await ds.getRepository(SubscriptionEntity).insert(subscription);
    await ds
      .getRepository(SubscriptionEntity)
      .update(
        { tenantId },
        { currentPeriodStart: new Date(Date.now() - 20 * DAY_MS), currentPeriodEnd: PERIOD_END },
      );
    await ds.getRepository(SubscriptionItemEntity).insert(
      new SubscriptionItemEntityBuilder()
        .withTenantId(tenantId)
        .withSubscriptionId(subscription.id)
        .withFeatureKey('HOTSITE')
        .withStartsAt(new Date(Date.now() - 30 * DAY_MS))
        .build(),
    );
    await ds.getRepository(BillingAccountEntity).insert(
      new BillingAccountEntityBuilder()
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
        )
        .build(),
    );
    return tenantId;
  };

  const as = (tenantId: string, role: 'MANAGER' | 'STAFF' | 'CUSTOMER' = 'MANAGER') =>
    actorHeaders(tenantId, uuidv7(), role);
  const post = (
    route: 'cancel' | 'reactivate',
    tenantId: string,
    role: 'MANAGER' | 'STAFF' | 'CUSTOMER' = 'MANAGER',
  ) => request(app.getHttpServer()).post(`/billing/${route}`).set(as(tenantId, role));
  const row = (tenantId: string) =>
    ds.getRepository(SubscriptionEntity).findOneByOrFail({ tenantId });
  const suspend = (reason: string) => (b: SubscriptionEntityBuilder) =>
    b.withStatus('SUSPENDED').withSuspension(reason, new Date(Date.now() - DAY_MS));

  describe('cancel', () => {
    it('schedules the cancel at the paid period end, and a second call is 409 BILLING_ALREADY_CANCELLING', async () => {
      const tenantId = await seedTenant();

      const { body } = await post('cancel', tenantId).expect(200);
      const again = await post('cancel', tenantId).expect(409);

      expect(new Date(body.cancelAt).getTime()).toBe(PERIOD_END.getTime());
      expect((await row(tenantId)).cancelAt?.getTime()).toBe(PERIOD_END.getTime());
      expect(again.body.code).toBe('BILLING_ALREADY_CANCELLING');
    });

    it('suspends at once when nothing is paid: 200 { status: SUSPENDED, cancelAt: null }', async () => {
      const tenantId = await seedTenant((b) =>
        b.withStatus('PAST_DUE').withPastDueSince(new Date(Date.now() - DAY_MS)),
      );

      const { body } = await post('cancel', tenantId).expect(200);

      expect(body).toEqual({ status: 'SUSPENDED', cancelAt: null });
      expect((await row(tenantId)).suspensionReason).toBe('CANCELED');
    });

    it.each([
      [
        'a suspended subscription (the manager of a suspended tenant still reaches the route)',
        suspend('NON_PAYMENT'),
      ],
      ['an exempt subscription', (b: SubscriptionEntityBuilder) => b.withExempt(true)],
    ])('%s has nothing to cancel: 409 BILLING_CANCEL_NOT_ALLOWED', async (_label, configure) => {
      const tenantId = await seedTenant(configure);

      const { body } = await post('cancel', tenantId).expect(409);

      expect(body.code).toBe('BILLING_CANCEL_NOT_ALLOWED');
    });

    it.each(['STAFF', 'CUSTOMER'] as const)(
      'refuses a %s token with 403 and changes nothing',
      async (role) => {
        const tenantId = await seedTenant();

        await post('cancel', tenantId, role).expect(403);

        expect((await row(tenantId)).cancelAt).toBeNull();
      },
    );

    it("tenant isolation: tenant A's manager cancels A only, B stays untouched", async () => {
      const a = await seedTenant();
      const b = await seedTenant();

      await post('cancel', a).expect(200);

      expect((await row(b)).cancelAt).toBeNull();
    });
  });

  describe('reactivate', () => {
    it('undoes a scheduled cancel: 200 { cancelAt: null, openCharge: null }', async () => {
      const tenantId = await seedTenant((b) => b.withCancelAt(PERIOD_END));

      const { body } = await post('reactivate', tenantId).expect(200);

      expect(body).toEqual({ cancelAt: null, openCharge: null });
      expect((await row(tenantId)).cancelAt).toBeNull();
    });

    it('issues the one-month RECOVERY charge for a payment suspension and never returns a URL', async () => {
      const tenantId = await seedTenant(suspend('NON_PAYMENT'));

      const { body, text } = await post('reactivate', tenantId).expect(200);

      expect(body.cancelAt).toBeNull();
      expect(body.openCharge).toMatchObject({
        kind: 'RECOVERY',
        status: 'PENDING',
        hasPaymentLink: true,
      });
      expect(text).not.toContain('http');
      const charges = await ds.getRepository(ChargeEntity).find({ where: { tenantId } });
      expect(charges).toHaveLength(1);
      const lines = await ds.getRepository(ChargeLineEntity).find({ where: { tenantId } });
      expect(lines.map((line) => line.featureKey)).toEqual(['HOTSITE']);
    });

    it('refuses an OPERATOR suspension and an active subscription with nothing to undo: 409 BILLING_REACTIVATE_NOT_ALLOWED', async () => {
      const operator = await seedTenant(suspend('OPERATOR'));
      const active = await seedTenant();

      const first = await post('reactivate', operator).expect(409);
      const second = await post('reactivate', active).expect(409);

      expect([first.body.code, second.body.code]).toEqual([
        'BILLING_REACTIVATE_NOT_ALLOWED',
        'BILLING_REACTIVATE_NOT_ALLOWED',
      ]);
      expect((await row(operator)).suspensionReason).toBe('OPERATOR');
    });

    it('refuses a recovery charge with no billing address: 422 BILLING_ADDRESS_REQUIRED, nothing created', async () => {
      const tenantId = await seedTenant(suspend('NON_PAYMENT'), false);

      const { body } = await post('reactivate', tenantId).expect(422);

      expect(body.code).toBe('BILLING_ADDRESS_REQUIRED');
      expect(await ds.getRepository(ChargeEntity).count({ where: { tenantId } })).toBe(0);
    });

    it.each(['STAFF', 'CUSTOMER'] as const)(
      'refuses a %s token with 403 and changes nothing',
      async (role) => {
        const tenantId = await seedTenant(suspend('NON_PAYMENT'));

        await post('reactivate', tenantId, role).expect(403);

        expect(await ds.getRepository(ChargeEntity).count({ where: { tenantId } })).toBe(0);
      },
    );

    it("tenant isolation: tenant A's manager reactivates A only, B gets no recovery charge", async () => {
      const a = await seedTenant(suspend('NON_PAYMENT'));
      const b = await seedTenant(suspend('NON_PAYMENT'));

      await post('reactivate', a).expect(200);

      expect(await ds.getRepository(ChargeEntity).count({ where: { tenantId: b } })).toBe(0);
    });
  });
});
