import { BILLING_SUSPENSION_REASONS } from '@ikaro/types/protocol/billing-suspension';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { addDaysUTC, todayUTC } from '../../../../shared/utils/calendar-date';
import { SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { InMemoryTenantPurgeFlag } from '../../../../test/infrastructure/in-memory-tenant-purge-flag';
import { createSweepWorld, type SweepWorld } from '../../../../test/utils/billing-sweep-world';
import {
  databaseNow,
  holdTransaction,
  waitForBlockedLock,
} from '../../../../test/utils/booking-lock-race-world';
import { CalendarDate } from '../../../../shared/value-objects/calendar-date.vo';
import {
  DiscardNotAllowedError,
  SlugConfirmationMismatchError,
} from '../../domain/errors/purge.errors';
import { SubscriptionEntity } from '../../infrastructure/entities/subscription.entity';
import { DiscardTrialUseCase } from './discard-trial.use-case';

const HOUR_MS = 60 * 60 * 1000;
const ROUNDS = 6;

// UC-141 against Postgres: the discard reads the subscription under lock B-R1
// (docs/LOCK_CATALOG.md) and re-reads `has_ever_paid` there, so a payment that lands first wins and
// a discard that lands first is lifted by the ordinary reactivation. The interleaving is the
// database's, so the race repeats over fresh tenants and the end-state check holds either way.
describe('DiscardTrialUseCase (integration): UC-141 and lock B-R1', () => {
  let world: SweepWorld;
  let flag: InMemoryTenantPurgeFlag;
  let discardTrial: DiscardTrialUseCase;
  const tenantIds: string[] = [];
  const directTenantIds: string[] = [];

  beforeAll(async () => {
    world = await createSweepWorld();
    flag = InMemoryTenantPurgeFlag.allOn();
    discardTrial = new DiscardTrialUseCase(
      world.subscriptions,
      world.platform,
      world.txManager,
      world.clock,
      flag,
    );
  });

  afterEach(async () => {
    flag.set(true, true);
    world.outbox.published.length = 0;
    // Rows the CHECK test inserted directly are not known to the world: remove them here.
    await world.ds.query(`DELETE FROM "billing"."subscriptions" WHERE "tenant_id" = ANY($1)`, [
      directTenantIds,
    ]);
    directTenantIds.length = 0;
    tenantIds.length = 0;
    await world.cleanup();
  });

  afterAll(async () => {
    await world.destroy();
  });

  const slugOf = (tenantId: string) => `sw-${tenantId.slice(-8)}`;
  const discard = (tenantId: string, confirmSlug = slugOf(tenantId)) =>
    discardTrial.execute({ tenantId, correlationId: uuidv7(), confirmSlug });
  const seedTrial = async () => {
    const tenant = await world.seedSubscription({
      configure: (b) => b.withStatus('TRIALING').withHasEverPaid(false),
    });
    tenantIds.push(tenant.tenantId);
    return tenant;
  };

  it('suspends a trial as SELF_DISCARD, answers suspended_at + 24 h and publishes one SubscriptionSuspended with no recipient', async () => {
    const tenant = await seedTrial();
    const before = Date.now();

    const { purgeAt } = await discard(tenant.tenantId);

    const row = await world.subscriptionRow(tenant.tenantId);
    expect(row.status).toBe('SUSPENDED');
    expect(row.suspensionReason).toBe('SELF_DISCARD');
    expect(row.purgeRequestedAt).toBeNull();
    expect(new Date(purgeAt).getTime()).toBe(row.suspendedAt!.getTime() + 24 * HOUR_MS);
    expect(row.suspendedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(world.outbox.published.map((e) => e.eventName)).toEqual(['SubscriptionSuspended']);
  });

  it('a second discard answers the same purgeAt and writes nothing more', async () => {
    const tenant = await seedTrial();
    const first = await discard(tenant.tenantId);
    const versionAfterFirst = (await world.subscriptionRow(tenant.tenantId)).version;

    const second = await discard(tenant.tenantId);

    expect(second).toEqual(first);
    expect((await world.subscriptionRow(tenant.tenantId)).version).toBe(versionAfterFirst);
    expect(world.outbox.published).toHaveLength(1);
  });

  it('a never-paid tenant already suspended for non-payment keeps its original suspended_at', async () => {
    const suspendedAt = world.daysAgo(3);
    const tenant = await world.seedSubscription({
      configure: (b) =>
        b.withSuspension('NON_PAYMENT', suspendedAt).withTrialEndsAt(null).withHasEverPaid(false),
    });
    tenantIds.push(tenant.tenantId);

    await discard(tenant.tenantId);

    const row = await world.subscriptionRow(tenant.tenantId);
    expect(row.suspensionReason).toBe('SELF_DISCARD');
    expect(row.suspendedAt).toEqual(suspendedAt);
  });

  it('is refused for an ever-paid tenant and leaves the row untouched', async () => {
    const tenant = await world.seedSubscription({
      configure: (b) => b.withStatus('TRIALING').withHasEverPaid(true),
    });
    tenantIds.push(tenant.tenantId);

    await expect(discard(tenant.tenantId)).rejects.toBeInstanceOf(DiscardNotAllowedError);

    expect((await world.subscriptionRow(tenant.tenantId)).status).toBe('TRIALING');
    expect(world.outbox.published).toHaveLength(0);
  });

  it('refuses a wrong slug before touching the row, and never discards another tenant', async () => {
    const mine = await seedTrial();
    const other = await seedTrial();

    await expect(discard(mine.tenantId, slugOf(other.tenantId))).rejects.toBeInstanceOf(
      SlugConfirmationMismatchError,
    );

    expect((await world.subscriptionRow(mine.tenantId)).status).toBe('TRIALING');
    expect((await world.subscriptionRow(other.tenantId)).status).toBe('TRIALING');
  });

  it.each([
    ['the purge flag', false, true],
    ['the automatic purge flag', true, false],
  ])('is refused while %s is off', async (_name, purge, automatic) => {
    const tenant = await seedTrial();
    flag.set(purge, automatic);

    await expect(discard(tenant.tenantId)).rejects.toBeInstanceOf(DiscardNotAllowedError);

    expect((await world.subscriptionRow(tenant.tenantId)).status).toBe('TRIALING');
  });

  it('the suspension_reason CHECK accepts every member of the shared reason list', async () => {
    for (const reason of BILLING_SUSPENSION_REASONS) {
      const tenantId = uuidv7();
      directTenantIds.push(tenantId);
      await expect(
        world.ds.getRepository(SubscriptionEntity).insert(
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
    const holder = await holdTransaction({ txManager: world.txManager }, async () => {
      const locked = await world.subscriptions.findByTenantIdForUpdate(tenant.tenantId);
      locked!.markPeriodPaid(
        CalendarDate.reconstitute(todayUTC()),
        CalendarDate.reconstitute(addDaysUTC(todayUTC(), 29)),
        new Date(),
        'corr-holder',
        null,
      );
      await world.subscriptions.save(locked!);
    });
    const since = await databaseNow(world.ds);
    let discarding: Promise<unknown> = Promise.resolve();
    let outcome: unknown;
    try {
      discarding = discard(tenant.tenantId).then(
        () => undefined,
        (err: unknown) => err,
      );
      await waitForBlockedLock(world.ds, 'row', since);
    } finally {
      await holder.release();
      outcome = await discarding;
    }

    // A read taken without the lock would have seen the never-paid trial and suspended it.
    expect(outcome).toBeInstanceOf(DiscardNotAllowedError);
    const row = await world.subscriptionRow(tenant.tenantId);
    expect(row.hasEverPaid).toBe(true);
    expect(row.suspensionReason).toBeNull();
  });

  it(`a discard racing the first payment ends "paid and active" or "discarded, then lifted by payment", never "discarded and paid" (${ROUNDS} rounds)`, async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const tenant = await world.seedSubscription({
        configure: (b) => b.withStatus('TRIALING').withHasEverPaid(false),
      });
      tenantIds.push(tenant.tenantId);
      const charge = await world.seedCharge(tenant, {
        dueDate: addDaysUTC(todayUTC(), 3),
      });

      const [discarded, paid] = await Promise.allSettled([
        discard(tenant.tenantId),
        world.applyFact.executeWithReport({
          tenantId: tenant.tenantId,
          chargeId: charge.id,
          fact: { type: 'PAID', method: 'PIX', paidAt: new Date(), receiptUrl: null },
          recipientEmail: null,
          correlationId: uuidv7(),
        }),
      ]);

      // The payment is recorded whichever lock order the database picks.
      expect(paid.status).toBe('fulfilled');
      const row = await world.subscriptionRow(tenant.tenantId);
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
