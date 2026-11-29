import { ProviderRequestError } from '../../domain/errors/billing-provider.errors';
import { PlanChangeNotAllowedError } from '../../domain/errors/billing-domain.error';
import { TypeOrmBookableUntilLockAdapter } from '../../../../shared/infrastructure/typeorm-bookable-until-lock.adapter';
import {
  addDaysUTC,
  localDateEndUTC,
  todayInTimezone,
} from '../../../../shared/utils/calendar-date';
import { SubscriptionItemEntityBuilder } from '../../../../test/builders/billing';
import { InMemoryBillingBookingPort } from '../../../../test/infrastructure/in-memory-billing-booking.port';
import {
  createSweepWorld,
  type SweepTenant,
  type SweepWorld,
} from '../../../../test/utils/billing-sweep-world';
import {
  databaseNow,
  holdTransaction,
  waitForBlockedLock,
} from '../../../../test/utils/booking-lock-race-world';
import { ChargeEntity } from '../../infrastructure/entities/charge.entity';
import { SubscriptionEntity } from '../../infrastructure/entities/subscription.entity';
import { SubscriptionItemEntity } from '../../infrastructure/entities/subscription-item.entity';
import { PeriodChargeIssuer } from '../services/period-charge-issuer.service';
import { PlanChangeChargePlanner } from '../services/plan-change-charge-planner.service';
import { ProviderChargeReissueService } from '../services/provider-charge-reissue.service';
import { RecoveryChargePlanner } from '../services/recovery-charge-planner.service';
import { SavePlanUseCase } from './save-plan.use-case';

const ZONE = 'America/Sao_Paulo';
const HOTSITE = { featureKey: 'HOTSITE' as const, tier: 'STANDARD' as const };

// The real repositories, row locks, advisory lock and transactions against Postgres (docs/LOCK_CATALOG.md
// B-R1, B-C1, B-U1 and the plan-save row). The clock is the real one; the fake provider sits behind
// the real registry; the seeded BR price list prices every feature.
describe('SavePlanUseCase (integration, UC-136)', () => {
  let world: SweepWorld;
  let booking: InMemoryBillingBookingPort;
  let savePlan: SavePlanUseCase;
  let effective: string;

  beforeAll(async () => {
    world = await createSweepWorld();
    booking = new InMemoryBillingBookingPort();
    const issuer = new PeriodChargeIssuer(
      world.subscriptions,
      world.accounts,
      world.charges,
      world.prices,
      world.txManager,
      world.clock,
      world.creation,
    );
    savePlan = new SavePlanUseCase(
      world.subscriptions,
      world.accounts,
      world.charges,
      world.prices,
      booking,
      lock,
      world.txManager,
      world.clock,
      new PlanChangeChargePlanner(
        world.charges,
        world.prices,
        new RecoveryChargePlanner(world.charges, world.prices),
      ),
      new ProviderChargeReissueService(world.cancellation, world.creation),
      issuer,
    );
  });

  const lock = new TypeOrmBookableUntilLockAdapter();

  afterEach(async () => {
    jest.restoreAllMocks();
    booking.clear();
    world.outbox.published.length = 0;
    await world.cleanup();
  });

  afterAll(async () => {
    await world.destroy();
  });

  // An ACTIVE tenant whose paid period ends in ten days: HOTSITE and BOOKING, the next period
  // starts on `effective`.
  async function seedActive(withBooking = true): Promise<SweepTenant> {
    const today = todayInTimezone(ZONE, new Date());
    effective = addDaysUTC(today, 11);
    const tenant = await world.seedSubscription({
      configure: (b) => b.withStatus('ACTIVE').withTrialEndsAt(null).withNextDueDate(effective),
    });
    await world.ds.getRepository(SubscriptionEntity).update(
      { tenantId: tenant.tenantId },
      {
        currentPeriodStart: world.daysAgo(20),
        currentPeriodEnd: localDateEndUTC(addDaysUTC(today, 10), ZONE),
      },
    );
    if (withBooking) {
      await world.ds
        .getRepository(SubscriptionItemEntity)
        .insert(
          new SubscriptionItemEntityBuilder()
            .withTenantId(tenant.tenantId)
            .withSubscriptionId(tenant.subscriptionId)
            .withFeatureKey('BOOKING')
            .withStartsAt(world.daysAgo(30))
            .build(),
        );
    }
    return tenant;
  }

  const BOOKING = { featureKey: 'BOOKING' as const, tier: 'STANDARD' as const };
  const save = (
    tenant: SweepTenant,
    items: Array<{ featureKey: 'HOTSITE' | 'BOOKING'; tier: 'STANDARD' }>,
  ) =>
    savePlan.execute({
      tenantId: tenant.tenantId,
      items,
      actorId: 'manager-1',
      correlationId: 'corr-save',
    });

  it('B-R1: a save parks behind a transaction holding the subscription row, then decides on its committed state', async () => {
    const tenant = await seedActive();
    // The holder's shape is a payment or a status change: the subscription row, changed, committed.
    const holder = await holdTransaction({ txManager: world.txManager }, async () => {
      const subscription = await world.subscriptions.findByTenantIdForUpdate(tenant.tenantId);
      subscription!.markPastDue(new Date(), 'corr-holder', null);
      await world.subscriptions.save(subscription!);
    });
    const since = await databaseNow(world.ds);
    const saving = save(tenant, [HOTSITE]).then(
      () => null,
      (err: unknown) => err,
    );

    try {
      await waitForBlockedLock(world.ds, 'row', since);
    } finally {
      await holder.release();
    }

    expect(await saving).toBeInstanceOf(PlanChangeNotAllowedError);
    const items = await world.ds
      .getRepository(SubscriptionItemEntity)
      .find({ where: { tenantId: tenant.tenantId } });
    expect(items.every((item) => item.endsAt === null)).toBe(true);
  });

  it('a payment landing first (B-R1 → B-C1): the parked save sees the next invoice paid, changes nothing of it and defers to the following period', async () => {
    const tenant = await seedActive(false);
    const paid = await world.seedCharge(tenant, {
      period: [effective, addDaysUTC(effective, 29)],
      dueDate: effective,
    });
    const holder = await holdTransaction({ txManager: world.txManager }, async () => {
      const subscription = await world.subscriptions.findByTenantIdForUpdate(tenant.tenantId);
      const charge = await world.charges.findByIdForUpdate(tenant.tenantId, paid.id);
      charge!.markPaid('PIX', new Date(), null, 'corr-webhook', null);
      subscription!.markPeriodPaid(
        charge!.periodStart!,
        charge!.periodEnd!,
        new Date(),
        'corr-webhook',
        null,
      );
      await world.charges.save(charge!);
      await world.subscriptions.save(subscription!);
    });
    const since = await databaseNow(world.ds);
    const saving = save(tenant, [HOTSITE, BOOKING]);

    try {
      await waitForBlockedLock(world.ds, 'row', since);
    } finally {
      await holder.release();
    }

    const result = await saving;
    expect(result.deferredBecauseNextInvoicePaid).toBe(true);
    expect(result.effectiveFrom! > effective).toBe(true);
    const rows = await world.chargeRows(tenant.tenantId);
    expect(rows.map((row) => row.status)).toEqual(['PAID']);
  });

  it('never makes the replacement payable while the old invoice is still payable at the provider; the creation proceeds once the cancel is retried', async () => {
    const tenant = await seedActive(false);
    const old = await world.seedCharge(tenant, {
      period: [effective, addDaysUTC(effective, 29)],
      dueDate: effective,
    });
    world.provider.failNextCall('UNAVAILABLE');

    const result = await save(tenant, [HOTSITE, BOOKING]);

    const rows = await world.chargeRows(tenant.tenantId);
    const replacement = rows.find((row) => row.id !== old.id)!;
    expect(rows.find((row) => row.id === old.id)).toMatchObject({
      status: 'CANCELED',
      providerCancelPending: true,
    });
    expect(replacement.providerCreationStatus).toBe('PENDING');
    expect(result.openCharge).toMatchObject({ id: replacement.id, hasPaymentLink: false });

    // The cancel retry clears the flag, and then (the failed attempt's lease aside) the replacement is created.
    await world.cancellation.execute({
      tenantId: tenant.tenantId,
      chargeIds: [old.id],
      correlationId: 'corr-cancel-retry',
    });
    await expect(
      world.creation.execute({
        tenantId: tenant.tenantId,
        chargeId: replacement.id,
        correlationId: 'corr-retry',
      }),
    ).resolves.toBe('READY');
  });

  it('B-U1: removing BOOKING waits for a booking that holds the shared lock, and reads nothing until it is gone', async () => {
    const tenant = await seedActive();
    const holder = await holdTransaction({ txManager: world.txManager }, () =>
      lock.lockCommitmentsShared(tenant.tenantId),
    );
    const since = await databaseNow(world.ds);
    const saving = save(tenant, [HOTSITE]);

    try {
      await waitForBlockedLock(world.ds, 'advisory', since);
      // Parked on the lock: the count has not been read, so it cannot have missed a booking the
      // holder is about to commit.
      expect(booking.calls).toEqual([]);
    } finally {
      await holder.release();
    }

    await expect(saving).resolves.toMatchObject({ effectiveFrom: effective });
    expect(booking.calls).toEqual([{ tenantId: tenant.tenantId, effectiveDate: effective }]);
  });

  it('replaces the unpaid next invoice and raises PlanChanged in one transaction; a provider that fails to create it leaves a PENDING replacement the retry then creates', async () => {
    // The plan holds HOTSITE only, so the seeded invoice (one HOTSITE line) matches it, and adding
    // BOOKING is a change that re-prices the unpaid invoice.
    const tenant = await seedActive(false);
    const old = await world.seedCharge(tenant, {
      period: [effective, addDaysUTC(effective, 29)],
      dueDate: effective,
    });
    jest
      .spyOn(world.provider, 'createCharge')
      .mockRejectedValueOnce(new ProviderRequestError('UNAVAILABLE'));

    const result = await save(tenant, [HOTSITE, BOOKING]);

    // Committed together: the old invoice cancelled (and cancelled at the provider), the replacement
    // of the same period inserted, the plan rows moved and the event written.
    const rows = await world.chargeRows(tenant.tenantId);
    const cancelled = rows.find((row) => row.id === old.id)!;
    const replacement = rows.find((row) => row.id !== old.id)!;
    expect(cancelled.status).toBe('CANCELED');
    expect(cancelled.providerCancelPending).toBe(false);
    expect(replacement.status).toBe('PENDING');
    expect(replacement.periodStart).toBe(effective);
    expect(replacement.providerCreationStatus).toBe('PENDING');
    expect(result.openCharge).toMatchObject({ id: replacement.id, hasPaymentLink: false });
    expect(
      world.outbox.published.filter(
        (event) => event.eventName === 'PlanChanged' && event.tenantId === tenant.tenantId,
      ),
    ).toHaveLength(1);

    // No period is left without a charge: once the failed attempt's lease has run out, the creation
    // retry makes the replacement payable.
    await world.ds
      .getRepository(ChargeEntity)
      .update({ id: replacement.id }, { providerCreationLastAttemptAt: null });
    await expect(
      world.creation.execute({
        tenantId: tenant.tenantId,
        chargeId: replacement.id,
        correlationId: 'corr-retry',
      }),
    ).resolves.toBe('READY');
  });
});
