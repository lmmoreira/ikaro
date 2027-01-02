// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { addDaysUTC, todayUTC } from '../../../../shared/utils/calendar-date';
import { ChargeBuilder, SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import {
  databaseNow,
  holdTransaction,
  waitForBlockedLock,
} from '../../../../test/utils/booking-lock-race-world';
import { SubscriptionEntity } from '../../infrastructure/entities/subscription.entity';
import { CHARGE_REPOSITORY, IChargeRepository } from '../ports/charge-repository.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { ApplyChargeFactService } from '../services/apply-charge-fact.service';
import { PurgeProviderChargeSettler } from '../services/purge-provider-charge-settler.service';

const ROUNDS = 6;

// The PROVIDER step's local cancel against Postgres: it takes B-R1 (the subscription row) before the
// batched B-C1 charge locks, the order `ApplyChargeFactService` uses (docs/LOCK_CATALOG.md). B-C1
// alone would deadlock against a payment that holds B-R1 and waits for the charges.
describe('PurgeProviderChargeSettler.cancelOpenLocally (integration): lock B-R1 then B-C1', () => {
  let app: INestApplication;
  let ds: DataSource;
  let txManager: ITransactionManager;
  let subscriptions: ISubscriptionRepository;
  let charges: IChargeRepository;
  let applyFact: ApplyChargeFactService;
  let settler: PurgeProviderChargeSettler;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createBillingIntegrationApp({ withBillingPurge: true }));
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
    subscriptions = app.get<ISubscriptionRepository>(SUBSCRIPTION_REPOSITORY);
    charges = app.get<IChargeRepository>(CHARGE_REPOSITORY);
    applyFact = app.get(ApplyChargeFactService, { strict: false });
    settler = app.get(PurgeProviderChargeSettler);
  });

  afterEach(async () => {
    for (const table of [
      'charge_lines',
      'charges',
      'provider_events',
      'subscription_items',
      'subscriptions',
    ]) {
      await ds.query(`DELETE FROM "billing"."${table}" WHERE "tenant_id" = ANY($1::uuid[])`, [
        tenantIds,
      ]);
    }
    tenantIds.length = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  const seed = async () => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    const subscription = new SubscriptionEntityBuilder().withTenantId(tenantId).build();
    await ds.getRepository(SubscriptionEntity).insert(subscription);
    const dueDate = addDaysUTC(todayUTC(), 3);
    const charge = new ChargeBuilder()
      .withTenantId(tenantId)
      .withSubscriptionId(subscription.id)
      .withDueDate(dueDate)
      .withPeriod(addDaysUTC(dueDate, -30), dueDate)
      .withVersion(undefined)
      .build();
    await charges.save(charge);
    return { tenantId, chargeId: charge.id };
  };
  const statusOf = async (tenantId: string, chargeId: string) =>
    (
      (await ds.query(
        `SELECT "status" FROM "billing"."charges" WHERE "tenant_id" = $1 AND "id" = $2`,
        [tenantId, chargeId],
      )) as { status: string }[]
    )[0].status;

  it('waits for the subscription row lock (B-R1) before it touches any charge (deterministic order case)', async () => {
    const tenant = await seed();
    const holder = await holdTransaction({ txManager }, async () => {
      await subscriptions.findByTenantIdForUpdate(tenant.tenantId);
    });
    const since = await databaseNow(ds);
    let cancelling: Promise<void> = Promise.resolve();
    try {
      cancelling = settler.cancelOpenLocally(tenant.tenantId);
      await waitForBlockedLock(ds, 'row', since);
      // Blocked on B-R1, so the charge is still open and unlocked by the purge.
      expect(await statusOf(tenant.tenantId, tenant.chargeId)).toBe('PENDING');
    } finally {
      await holder.release();
      await cancelling;
    }

    expect(await statusOf(tenant.tenantId, tenant.chargeId)).toBe('CANCELED');
  });

  it('a payment committed while the cancel waits is not overwritten: the charge stays PAID', async () => {
    const tenant = await seed();
    const holder = await holdTransaction({ txManager }, async () => {
      await subscriptions.findByTenantIdForUpdate(tenant.tenantId);
      const [locked] = await charges.findByIdsForUpdate(tenant.tenantId, [tenant.chargeId]);
      locked.markPaid('PIX', new Date(), null, 'corr-holder', null, false);
      await charges.save(locked);
    });
    const since = await databaseNow(ds);
    let cancelling: Promise<void> = Promise.resolve();
    try {
      cancelling = settler.cancelOpenLocally(tenant.tenantId);
      await waitForBlockedLock(ds, 'row', since);
    } finally {
      await holder.release();
      await cancelling;
    }

    expect(await statusOf(tenant.tenantId, tenant.chargeId)).toBe('PAID');
  });

  it(`a local cancel racing a payment never deadlocks and the payment is always recorded (${ROUNDS} rounds)`, async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const tenant = await seed();

      const [cancelled, paid] = await Promise.allSettled([
        settler.cancelOpenLocally(tenant.tenantId),
        applyFact.executeWithReport({
          tenantId: tenant.tenantId,
          chargeId: tenant.chargeId,
          fact: { type: 'PAID', method: 'PIX', paidAt: new Date(), receiptUrl: null },
          recipientEmail: null,
          correlationId: uuidv7(),
        }),
      ]);

      expect(cancelled.status).toBe('fulfilled');
      expect(paid.status).toBe('fulfilled');
      expect(await statusOf(tenant.tenantId, tenant.chargeId)).toBe('PAID');
    }
  });
});
