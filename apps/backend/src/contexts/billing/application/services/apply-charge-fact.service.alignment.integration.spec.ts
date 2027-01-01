// @tier critical

import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { addDaysUTC, localDateStartUTC, todayUTC } from '../../../../shared/utils/calendar-date';
import { ChargeBuilder, ChargeLineBuilder } from '../../../../test/builders/billing';
import { SubscriptionItemEntityBuilder } from '../../../../test/builders/billing/subscription-item-entity.builder';
import {
  createSweepWorld,
  type SweepTenant,
  type SweepWorld,
} from '../../../../test/utils/billing-sweep-world';
import { databaseNow, waitForBlockedLock } from '../../../../test/utils/booking-lock-race-world';
import type { Charge } from '../../domain/charge.aggregate';
import { providerOfMerchantProfileKey } from '../../domain/merchant-profile-key';
import type { SelectionEntry } from '../../domain/plan-selection';
import { SubscriptionItemEntity } from '../../infrastructure/entities/subscription-item.entity';
import type { FeatureKey } from '@ikaro/validation';

// A cancelled charge that is paid anyway (UC-114 step 4), against Postgres: the one shared
// writer of paid facts keeps the paid window on the plan the charge was issued for, applies the
// plan the manager saved from the window's end, and cancels the replacement, all in the one B-R1 →
// B-C1 transaction, through the real repositories and the GIST exclusion on the item rows.
describe('ApplyChargeFactService: a cancelled charge is paid (integration)', () => {
  const ZONE = 'America/Sao_Paulo';
  let world: SweepWorld;
  let tenant: SweepTenant;
  let other: SweepTenant;

  // The next unpaid period: [START, END] as tenant-local days, D / D2 as the instants it spans.
  const START = addDaysUTC(todayUTC(), 10);
  const END = addDaysUTC(START, 30);
  const D = localDateStartUTC(START, ZONE);
  const D2 = localDateStartUTC(addDaysUTC(END, 1), ZONE);
  const SINCE = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const line = (featureKey: FeatureKey) =>
    new ChargeLineBuilder().withFeatureKey(featureKey).build();
  const keys = (list: readonly SelectionEntry[]): string[] => list.map((e) => e.featureKey).sort();

  beforeAll(async () => {
    world = await createSweepWorld();
  });

  afterEach(async () => {
    await world.cleanup();
  });

  afterAll(async () => {
    await world.destroy();
  });

  // An ACTIVE tenant holding HOTSITE + BOOKING that then saved a plan removing BOOKING from D.
  const seedTenantThatSavedARemoval = async (): Promise<SweepTenant> => {
    const seeded = await world.seedSubscription({
      configure: (b) => b.withStatus('ACTIVE').withTrialEndsAt(null).withHasEverPaid(true),
    });
    await world.ds
      .getRepository(SubscriptionItemEntity)
      .insert(
        new SubscriptionItemEntityBuilder()
          .withTenantId(seeded.tenantId)
          .withSubscriptionId(seeded.subscriptionId)
          .withFeatureKey('BOOKING')
          .withStartsAt(SINCE)
          .build(),
      );
    await world.txManager.run(async () => {
      const subscription = await world.subscriptions.findByTenantIdForUpdate(seeded.tenantId);
      subscription!.applySelectionFrom(D, [{ featureKey: 'HOTSITE', tier: 'STANDARD' }], 'mgr');
      await world.subscriptions.save(subscription!);
    });
    return seeded;
  };

  const seedCharge = async (
    owner: SweepTenant,
    configure: (builder: ChargeBuilder) => ChargeBuilder,
  ): Promise<Charge> => {
    const charge = configure(
      new ChargeBuilder()
        .withTenantId(owner.tenantId)
        .withSubscriptionId(owner.subscriptionId)
        .withPeriod(START, END)
        .withDueDate(START)
        .withVersion(undefined),
    ).build();
    await world.txManager.run(() => world.charges.save(charge));
    return charge;
  };

  const pay = (owner: SweepTenant, charge: Charge) =>
    world.applyFact.executeWithReport({
      tenantId: owner.tenantId,
      chargeId: charge.id,
      fact: { type: 'PAID', method: 'PIX', paidAt: new Date(), receiptUrl: null },
      recipientEmail: null,
      correlationId: uuidv7(),
    });

  const entitledKeys = async (owner: SweepTenant, at: Date): Promise<string[]> => {
    const subscription = await world.subscriptions.findFreshByTenantId(owner.tenantId);
    return keys(subscription!.entitledAt(at));
  };
  const statusOf = async (owner: SweepTenant, charge: Charge): Promise<string> =>
    (await world.chargeRows(owner.tenantId)).find((r) => r.id === charge.id)!.status;
  const midWindow = new Date((D.getTime() + D2.getTime()) / 2);

  beforeEach(async () => {
    tenant = await seedTenantThatSavedARemoval();
    other = await seedTenantThatSavedARemoval();
  });

  it('a cancelled PERIOD charge paid late keeps the paid period on the plan it was issued for, then applies the saved plan', async () => {
    const old = await seedCharge(tenant, (b) =>
      b.withLines([line('HOTSITE'), line('BOOKING')]).withStatus('CANCELED'),
    );
    const replacement = await seedCharge(tenant, (b) => b.withLines([line('HOTSITE')]));

    const report = await pay(tenant, old);

    expect(report).toMatchObject({
      result: 'APPLIED',
      revived: true,
      realigned: true,
      cancelledReplacementId: replacement.id,
    });
    expect(await statusOf(tenant, old)).toBe('PAID');
    expect(await statusOf(tenant, replacement)).toBe('CANCELED');
    expect(await entitledKeys(tenant, midWindow)).toEqual(['BOOKING', 'HOTSITE']);
    expect(await entitledKeys(tenant, D2)).toEqual(['HOTSITE']);
  });

  it('the replacement already at the provider is left flagged for the cancel retry', async () => {
    const old = await seedCharge(tenant, (b) =>
      b.withLines([line('HOTSITE'), line('BOOKING')]).withStatus('CANCELED'),
    );
    const replacement = await seedCharge(tenant, (b) =>
      b
        .withLines([line('HOTSITE')])
        .withProviderReady(providerOfMerchantProfileKey('BRL_FAKE'), 'pay_replacement'),
    );

    await pay(tenant, old);

    expect(
      (await world.chargeRows(tenant.tenantId)).find((r) => r.id === replacement.id),
    ).toMatchObject({ status: 'CANCELED', providerCancelPending: true });
  });

  it('the replacement paid first: the cancelled charge paid later stays CANCELED (one non-cancelled charge per period) and the plan is not touched', async () => {
    const old = await seedCharge(tenant, (b) =>
      b.withLines([line('HOTSITE'), line('BOOKING')]).withStatus('CANCELED'),
    );
    await seedCharge(tenant, (b) => b.withLines([line('HOTSITE')]).withStatus('PAID'));

    const report = await pay(tenant, old);

    expect(report).toMatchObject({ revived: false, realigned: false });
    expect(await statusOf(tenant, old)).toBe('CANCELED');
    expect(await entitledKeys(tenant, midWindow)).toEqual(['HOTSITE']);
  });

  it('negative guarantee: a cancelled charge whose lines equal the plan is revived and no item row moves', async () => {
    const old = await seedCharge(tenant, (b) =>
      b.withLines([line('HOTSITE')]).withStatus('CANCELED'),
    );
    const before = await world.ds
      .getRepository(SubscriptionItemEntity)
      .find({ where: { tenantId: tenant.tenantId }, order: { id: 'ASC' } });

    const report = await pay(tenant, old);

    expect(report).toMatchObject({ revived: true, realigned: false });
    const after = await world.ds
      .getRepository(SubscriptionItemEntity)
      .find({ where: { tenantId: tenant.tenantId }, order: { id: 'ASC' } });
    expect(after.map((r) => [r.id, r.startsAt, r.endsAt])).toEqual(
      before.map((r) => [r.id, r.startsAt, r.endsAt]),
    );
  });

  it('two deliveries of the same payment serialise under B-R1: one applies, the other changes nothing, and the rows do not overlap', async () => {
    const old = await seedCharge(tenant, (b) =>
      b.withLines([line('HOTSITE'), line('BOOKING')]).withStatus('CANCELED'),
    );

    const [first, second] = await Promise.all([pay(tenant, old), pay(tenant, old)]);

    expect([first.result, second.result].sort()).toEqual(['APPLIED', 'NO_CHANGE']);
    const booking = (
      await world.ds.getRepository(SubscriptionItemEntity).find({
        where: { tenantId: tenant.tenantId, featureKey: 'BOOKING' },
      })
    ).length;
    expect(booking).toBe(2); // [SINCE, D) and [D, D2): touching, never overlapping
    expect(await entitledKeys(tenant, midWindow)).toEqual(['BOOKING', 'HOTSITE']);
  });

  // A payment-suspended tenant that saved a smaller plan (UC-136 A14): HOTSITE + BOOKING became HOTSITE.
  const seedSuspendedTenantThatSavedASmallerPlan = async (): Promise<SweepTenant> => {
    const seeded = await world.seedSubscription({
      configure: (b) =>
        b
          .withSuspension('NON_PAYMENT', world.daysAgo(5))
          .withTrialEndsAt(null)
          .withHasEverPaid(true),
    });
    await world.ds
      .getRepository(SubscriptionItemEntity)
      .insert(
        new SubscriptionItemEntityBuilder()
          .withTenantId(seeded.tenantId)
          .withSubscriptionId(seeded.subscriptionId)
          .withFeatureKey('BOOKING')
          .withStartsAt(SINCE)
          .build(),
      );
    await world.txManager.run(async () => {
      const subscription = await world.subscriptions.findByTenantIdForUpdate(seeded.tenantId);
      subscription!.applySelectionFrom(
        new Date(),
        [{ featureKey: 'HOTSITE', tier: 'STANDARD' }],
        'mgr',
      );
      await world.subscriptions.save(subscription!);
    });
    return seeded;
  };

  const seedRecovery = (owner: SweepTenant, configure: (builder: ChargeBuilder) => ChargeBuilder) =>
    seedCharge(owner, (b) => configure(b.asRecovery().withDueDate(todayUTC())));

  it('a cancelled RECOVERY charge paid late reactivates on its own plan for the month, then the smaller saved plan; the replacement is cancelled and flagged; no open recovery charge is left', async () => {
    const suspended = await seedSuspendedTenantThatSavedASmallerPlan();
    const old = await seedRecovery(suspended, (b) =>
      b.withLines([line('HOTSITE'), line('BOOKING')]).withStatus('CANCELED'),
    );
    const replacement = await seedRecovery(suspended, (b) =>
      b
        .withLines([line('HOTSITE')])
        .withProviderReady(providerOfMerchantProfileKey('BRL_FAKE'), 'pay_recovery_replacement'),
    );

    const report = await pay(suspended, old);

    expect(report).toMatchObject({
      revived: true,
      realigned: true,
      cancelledReplacementId: replacement.id,
    });
    expect((await world.subscriptionRow(suspended.tenantId)).status).toBe('ACTIVE');
    expect(await entitledKeys(suspended, new Date())).toEqual(['BOOKING', 'HOTSITE']);
    expect(await entitledKeys(suspended, new Date(Date.now() + 45 * 86_400_000))).toEqual([
      'HOTSITE',
    ]);
    const rows = await world.chargeRows(suspended.tenantId);
    expect(rows.find((r) => r.id === replacement.id)).toMatchObject({
      status: 'CANCELED',
      providerCancelPending: true,
    });
    expect(
      rows.filter((r) => r.kind === 'RECOVERY' && ['PENDING', 'OVERDUE'].includes(r.status)),
    ).toHaveLength(0);
  });

  it('a cancelled PERIOD charge paid while the tenant is payment-suspended cancels BOTH the stale recovery charge and its replacement (the period index would reject the save otherwise)', async () => {
    const suspended = await world.seedSubscription({
      configure: (b) =>
        b
          .withSuspension('NON_PAYMENT', world.daysAgo(3))
          .withTrialEndsAt(null)
          .withHasEverPaid(true),
    });
    const old = await seedCharge(suspended, (b) =>
      b.withLines([line('HOTSITE')]).withStatus('CANCELED'),
    );
    const replacement = await seedCharge(suspended, (b) => b.withLines([line('HOTSITE')]));
    const recovery = await seedRecovery(suspended, (b) => b.withLines([line('HOTSITE')]));

    const report = await pay(suspended, old);

    expect(report).toMatchObject({ result: 'APPLIED', revived: true });
    expect(report.cancelledReplacementId).toBe(replacement.id);
    expect(await statusOf(suspended, old)).toBe('PAID');
    expect(await statusOf(suspended, replacement)).toBe('CANCELED');
    expect(await statusOf(suspended, recovery)).toBe('CANCELED');
    expect((await world.subscriptionRow(suspended.tenantId)).status).toBe('ACTIVE');
  });

  it('a replacement that was paid and then refunded still holds the period: the cancelled charge stays CANCELED instead of failing the save', async () => {
    const old = await seedCharge(tenant, (b) =>
      b.withLines([line('HOTSITE'), line('BOOKING')]).withStatus('CANCELED'),
    );
    await seedCharge(tenant, (b) => b.withLines([line('HOTSITE')]).withStatus('REFUNDED'));

    const report = await pay(tenant, old);

    expect(report).toMatchObject({ result: 'NO_CHANGE', revived: false });
    expect(await statusOf(tenant, old)).toBe('CANCELED');
  });

  it('tenant isolation: another tenant in the same state keeps its plan and its charges', async () => {
    const old = await seedCharge(tenant, (b) =>
      b.withLines([line('HOTSITE'), line('BOOKING')]).withStatus('CANCELED'),
    );
    const othersOld = await seedCharge(other, (b) =>
      b.withLines([line('HOTSITE'), line('BOOKING')]).withStatus('CANCELED'),
    );
    // The charges a leaked lookup would find and cancel: an open charge of the same period start and
    // an open recovery charge, both of the other tenant.
    const othersReplacement = await seedCharge(other, (b) => b.withLines([line('HOTSITE')]));
    const othersRecovery = await seedRecovery(other, (b) => b.withLines([line('HOTSITE')]));

    await pay(tenant, old);

    expect(await statusOf(other, othersOld)).toBe('CANCELED');
    expect(await statusOf(other, othersReplacement)).toBe('PENDING');
    expect(await statusOf(other, othersRecovery)).toBe('PENDING');
    expect(await entitledKeys(other, midWindow)).toEqual(['HOTSITE']);
  });

  it('a cancelled charge left flagged for the provider-cancel retry stops being selected once it turns out to be a second payment', async () => {
    const old = await seedCharge(tenant, (b) =>
      b
        .withLines([line('HOTSITE'), line('BOOKING')])
        .withProviderReady(providerOfMerchantProfileKey('BRL_FAKE'), 'pay_cancelled_old')
        .withStatus('CANCELED')
        .withProviderCancelPending(),
    );
    await seedCharge(tenant, (b) => b.withLines([line('HOTSITE')]).withStatus('PAID'));

    const report = await pay(tenant, old);

    expect(report).toMatchObject({ result: 'NO_CHANGE', revived: false });
    expect((await world.chargeRows(tenant.tenantId)).find((r) => r.id === old.id)).toMatchObject({
      status: 'CANCELED',
      providerCancelPending: false,
    });
  });

  it('B-C1: the replacement is locked before it is cancelled: a writer that commits meanwhile makes the payment wait and then act on the committed row, not fail the version check', async () => {
    const old = await seedCharge(tenant, (b) =>
      b.withLines([line('HOTSITE'), line('BOOKING')]).withStatus('CANCELED'),
    );
    const replacement = await seedCharge(tenant, (b) => b.withLines([line('HOTSITE')]));
    let release!: () => void;
    let signalLocked!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const locked = new Promise<void>((resolve) => (signalLocked = resolve));
    // The payment-return route's write: it changes the replacement row and commits after the payment
    // has read it.
    const holder = world.txManager.run(async () => {
      const row = await world.charges.findByIdForUpdate(tenant.tenantId, replacement.id);
      row!.recordPaymentReturn(new Date());
      await world.charges.save(row!);
      signalLocked();
      await gate;
    });
    await locked;

    const since = await databaseNow(world.ds);
    const paying = pay(tenant, old);
    try {
      await waitForBlockedLock(world.ds, 'row', since);
    } finally {
      release();
    }
    await holder;
    const report = await paying;

    expect(report).toMatchObject({ revived: true, cancelledReplacementId: replacement.id });
    expect(await statusOf(tenant, replacement)).toBe('CANCELED');
  });
});
