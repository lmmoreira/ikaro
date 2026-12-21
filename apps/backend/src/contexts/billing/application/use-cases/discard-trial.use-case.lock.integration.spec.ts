import { INestApplication } from '@nestjs/common';
import { BILLING_SUSPENSION_REASONS } from '@ikaro/types/protocol/billing-suspension';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { addDaysUTC, todayUTC } from '../../../../shared/utils/calendar-date';
import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import { ChargeBuilder, SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { TenantEntityBuilder } from '../../../../test/builders/platform';
import { InMemoryTenantPurgeFlag } from '../../../../test/infrastructure/in-memory-tenant-purge-flag';
import type { RoutingInMemoryEventBus } from '../../../../test/infrastructure/routing-in-memory-event-bus';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import {
  databaseNow,
  holdTransaction,
  waitForBlockedLock,
} from '../../../../test/utils/booking-lock-race-world';
import { TenantEntity } from '../../../platform/infrastructure/entities/tenant.entity';
import {
  DiscardNotAllowedError,
  SlugConfirmationMismatchError,
} from '../../domain/errors/purge.errors';
import { SubscriptionEntity } from '../../infrastructure/entities/subscription.entity';
import { CHARGE_REPOSITORY, IChargeRepository } from '../ports/charge-repository.port';
import { TENANT_PURGE_FLAG } from '../ports/tenant-purge-flag.port';
import {
  ISubscriptionRepository,
  SUBSCRIPTION_REPOSITORY,
} from '../ports/subscription-repository.port';
import { ApplyChargeFactService } from '../services/apply-charge-fact.service';
import { DiscardTrialUseCase } from './discard-trial.use-case';

const HOUR_MS = 60 * 60 * 1000;
const ROUNDS = 6;

// UC-141 against Postgres, through the Billing module's own wiring: the discard reads the
// subscription under lock B-R1 (docs/LOCK_CATALOG.md) and re-reads `has_ever_paid` there, so a
// payment that lands first wins and a discard that lands first is lifted by the ordinary
// reactivation. The interleaving is the database's, so the race repeats over fresh tenants and the
// end-state check holds either way.
describe('DiscardTrialUseCase (integration): UC-141 and lock B-R1', () => {
  let app: INestApplication;
  let ds: DataSource;
  let eventBus: RoutingInMemoryEventBus;
  let txManager: ITransactionManager;
  let subscriptions: ISubscriptionRepository;
  let charges: IChargeRepository;
  let applyFact: ApplyChargeFactService;
  let discardTrial: DiscardTrialUseCase;
  const flag = InMemoryTenantPurgeFlag.allOn();
  const tenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds, eventBus } = await createBillingIntegrationApp({
      overrideProviders: [{ provide: TENANT_PURGE_FLAG, useValue: flag }],
    }));
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
    subscriptions = app.get<ISubscriptionRepository>(SUBSCRIPTION_REPOSITORY);
    charges = app.get<IChargeRepository>(CHARGE_REPOSITORY);
    applyFact = app.get(ApplyChargeFactService, { strict: false });
    discardTrial = app.get(DiscardTrialUseCase, { strict: false });
  });

  afterEach(async () => {
    flag.set(true, true);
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
    await ds.query(`DELETE FROM "platform"."tenants" WHERE "id" = ANY($1::uuid[])`, [tenantIds]);
    tenantIds.length = 0;
    eventBus.published.length = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  const slugOf = (tenantId: string) => `sw-${tenantId.slice(-8)}`;
  const subscriptionRow = (tenantId: string) =>
    ds.getRepository(SubscriptionEntity).findOneByOrFail({ tenantId });
  const publishedNames = (tenantId: string) =>
    eventBus.published.filter((e) => e.tenantId === tenantId).map((e) => e.eventName);
  const discard = (tenantId: string, confirmSlug = slugOf(tenantId)) =>
    discardTrial.execute({ tenantId, correlationId: uuidv7(), confirmSlug });
  const seed = async (configure: (b: SubscriptionEntityBuilder) => SubscriptionEntityBuilder) => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    await ds
      .getRepository(TenantEntity)
      .insert(new TenantEntityBuilder().withId(tenantId).withSlug(slugOf(tenantId)).build());
    const subscription = configure(new SubscriptionEntityBuilder().withTenantId(tenantId)).build();
    await ds.getRepository(SubscriptionEntity).insert(subscription);
    return { tenantId, subscriptionId: subscription.id };
  };
  const seedTrial = () => seed((b) => b.withStatus('TRIALING').withHasEverPaid(false));

  it('suspends a trial as SELF_DISCARD, answers suspended_at + 24 h and publishes one SubscriptionSuspended with no recipient', async () => {
    const tenant = await seedTrial();
    const before = Date.now();

    const { purgeAt } = await discard(tenant.tenantId);

    const row = await subscriptionRow(tenant.tenantId);
    expect(row.status).toBe('SUSPENDED');
    expect(row.suspensionReason).toBe('SELF_DISCARD');
    expect(row.purgeRequestedAt).toBeNull();
    expect(new Date(purgeAt).getTime()).toBe(row.suspendedAt!.getTime() + 24 * HOUR_MS);
    expect(row.suspendedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(publishedNames(tenant.tenantId)).toEqual(['SubscriptionSuspended']);
  });

  it('a second discard answers the same purgeAt and writes nothing more', async () => {
    const tenant = await seedTrial();
    const first = await discard(tenant.tenantId);
    const versionAfterFirst = (await subscriptionRow(tenant.tenantId)).version;

    const second = await discard(tenant.tenantId);

    expect(second).toEqual(first);
    expect((await subscriptionRow(tenant.tenantId)).version).toBe(versionAfterFirst);
    expect(publishedNames(tenant.tenantId)).toHaveLength(1);
  });

  it('a never-paid tenant already suspended for non-payment keeps its original suspended_at', async () => {
    const suspendedAt = new Date(Date.now() - 72 * HOUR_MS);
    const tenant = await seed((b) =>
      b.withSuspension('NON_PAYMENT', suspendedAt).withTrialEndsAt(null).withHasEverPaid(false),
    );

    await discard(tenant.tenantId);

    const row = await subscriptionRow(tenant.tenantId);
    expect(row.suspensionReason).toBe('SELF_DISCARD');
    expect(row.suspendedAt).toEqual(suspendedAt);
  });

  it('is refused for an ever-paid tenant and leaves the row untouched', async () => {
    const tenant = await seed((b) => b.withStatus('TRIALING').withHasEverPaid(true));

    await expect(discard(tenant.tenantId)).rejects.toBeInstanceOf(DiscardNotAllowedError);

    expect((await subscriptionRow(tenant.tenantId)).status).toBe('TRIALING');
    expect(publishedNames(tenant.tenantId)).toHaveLength(0);
  });

  it('refuses a wrong slug before touching the row, and never discards another tenant', async () => {
    const mine = await seedTrial();
    const other = await seedTrial();

    await expect(discard(mine.tenantId, slugOf(other.tenantId))).rejects.toBeInstanceOf(
      SlugConfirmationMismatchError,
    );

    expect((await subscriptionRow(mine.tenantId)).status).toBe('TRIALING');
    expect((await subscriptionRow(other.tenantId)).status).toBe('TRIALING');
  });

  it.each([
    ['the purge flag', false, true],
    ['the automatic purge flag', true, false],
  ])('is refused while %s is off', async (_name, purge, automatic) => {
    const tenant = await seedTrial();
    flag.set(purge, automatic);

    await expect(discard(tenant.tenantId)).rejects.toBeInstanceOf(DiscardNotAllowedError);

    expect((await subscriptionRow(tenant.tenantId)).status).toBe('TRIALING');
  });

  it('the suspension_reason CHECK accepts every member of the shared reason list', async () => {
    for (const reason of BILLING_SUSPENSION_REASONS) {
      const tenantId = uuidv7();
      tenantIds.push(tenantId);
      await expect(
        ds.getRepository(SubscriptionEntity).insert(
          new SubscriptionEntityBuilder()
            .withTenantId(tenantId)
            .withSuspension(reason, new Date(Date.now() - HOUR_MS))
            .build(),
        ),
      ).resolves.toBeDefined();
    }
  });

  it('a discard that waits on the subscription row lock reads the payment committed meanwhile and is refused (deterministic B-R1 case)', async () => {
    const tenant = await seedTrial();
    // The holder is a first payment: it takes the row lock, records ever-paid and commits last.
    const holder = await holdTransaction({ txManager }, async () => {
      const locked = await subscriptions.findByTenantIdForUpdate(tenant.tenantId);
      locked!.markPeriodPaid(
        CalendarDate.reconstitute(todayUTC()),
        CalendarDate.reconstitute(addDaysUTC(todayUTC(), 29)),
        new Date(),
        'corr-holder',
        null,
      );
      await subscriptions.save(locked!);
    });
    const since = await databaseNow(ds);
    let discarding: Promise<unknown> = Promise.resolve();
    let outcome: unknown;
    try {
      discarding = discard(tenant.tenantId).then(
        () => undefined,
        (err: unknown) => err,
      );
      await waitForBlockedLock(ds, 'row', since);
    } finally {
      await holder.release();
      outcome = await discarding;
    }

    // A read taken without the lock would have seen the never-paid trial and suspended it.
    expect(outcome).toBeInstanceOf(DiscardNotAllowedError);
    const row = await subscriptionRow(tenant.tenantId);
    expect(row.hasEverPaid).toBe(true);
    expect(row.suspensionReason).toBeNull();
  });

  it(`a discard racing the first payment ends "paid and active" or "discarded, then lifted by payment", never "discarded and paid" (${ROUNDS} rounds)`, async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const tenant = await seedTrial();
      const dueDate = addDaysUTC(todayUTC(), 3);
      const charge = new ChargeBuilder()
        .withTenantId(tenant.tenantId)
        .withSubscriptionId(tenant.subscriptionId)
        .withDueDate(dueDate)
        .withPeriod(addDaysUTC(dueDate, -30), dueDate)
        .withVersion(undefined)
        .build();
      await charges.save(charge);

      const [discarded, paid] = await Promise.allSettled([
        discard(tenant.tenantId),
        applyFact.executeWithReport({
          tenantId: tenant.tenantId,
          chargeId: charge.id,
          fact: { type: 'PAID', method: 'PIX', paidAt: new Date(), receiptUrl: null },
          recipientEmail: null,
          correlationId: uuidv7(),
        }),
      ]);

      // The payment is recorded whichever lock order the database picks.
      expect(paid.status).toBe('fulfilled');
      const row = await subscriptionRow(tenant.tenantId);
      expect(row.hasEverPaid).toBe(true);
      if (discarded.status === 'rejected') {
        // The payment landed first: ever-paid is re-read under the lock, so the discard is refused.
        expect((discarded as PromiseRejectedResult).reason).toBeInstanceOf(DiscardNotAllowedError);
        expect(row.suspensionReason).toBeNull();
        expect(row.status).not.toBe('SUSPENDED');
      } else {
        // The discard landed first: the payment lifts it through the ordinary reactivation, so the
        // tenant never ends suspended-and-paid for a purge the sweep could still pick.
        expect(row.status).not.toBe('SUSPENDED');
        expect(row.suspensionReason).toBeNull();
      }
    }
  });
});
