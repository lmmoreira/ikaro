import { InboxRecordEntity } from '../../../../shared/infrastructure/inbox/inbox-record.entity';
import { TypeOrmInboxRepository } from '../../../../shared/infrastructure/inbox/typeorm-inbox.repository';
import { OutboxEventEntity } from '../../../../shared/infrastructure/outbox/outbox-event.entity';
import { OutboxPublisher } from '../../../../shared/infrastructure/outbox/outbox-publisher';
import { OutboxRelayService } from '../../../../shared/infrastructure/outbox/outbox-relay.service';
import { TypeOrmOutboxRepository } from '../../../../shared/infrastructure/outbox/typeorm-outbox.repository';
import { makeConfigService } from '../../../../test/infrastructure/fake-config-service';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import {
  FeatureInUseError,
  PlanChangeNotAllowedError,
} from '../../domain/errors/billing-domain.error';
import { ProviderRequestError } from '../../domain/errors/billing-provider.errors';
import { TypeOrmChargeRepository } from '../../infrastructure/repositories/typeorm-charge.repository';
import { TypeOrmSubscriptionRepository } from '../../infrastructure/repositories/typeorm-subscription.repository';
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
  let savePlanWithRealOutbox: SavePlanUseCase;
  let issuer: PeriodChargeIssuer;
  let effective: string;

  beforeAll(async () => {
    world = await createSweepWorld();
    booking = new InMemoryBillingBookingPort();
    issuer = new PeriodChargeIssuer(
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
    // The same use case over repositories that write the REAL outbox, to read `shared.outbox` itself.
    const outboxRepo = new TypeOrmOutboxRepository(world.ds.getRepository(OutboxEventEntity));
    const config = makeConfigService({ OUTBOX_INLINE_DISPATCH_ENABLED: false });
    const publisher = new OutboxPublisher(
      outboxRepo,
      new OutboxRelayService(
        outboxRepo,
        new InMemoryEventBus(),
        new TypeOrmInboxRepository(world.ds.getRepository(InboxRecordEntity)),
        config,
        world.txManager,
      ),
      config,
    );
    const realSubscriptions = new TypeOrmSubscriptionRepository(
      world.ds.getRepository(SubscriptionEntity),
      publisher,
    );
    const realCharges = new TypeOrmChargeRepository(
      world.ds.getRepository(ChargeEntity),
      publisher,
    );
    savePlanWithRealOutbox = new SavePlanUseCase(
      realSubscriptions,
      world.accounts,
      realCharges,
      world.prices,
      booking,
      lock,
      world.txManager,
      world.clock,
      new PlanChangeChargePlanner(
        realCharges,
        world.prices,
        new RecoveryChargePlanner(realCharges, world.prices),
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
  async function seedActive(withBooking = true, daysUntilEffective = 11): Promise<SweepTenant> {
    const today = todayInTimezone(ZONE, new Date());
    effective = addDaysUTC(today, daysUntilEffective);
    const tenant = await world.seedSubscription({
      configure: (b) => b.withStatus('ACTIVE').withTrialEndsAt(null).withNextDueDate(effective),
    });
    await world.ds.getRepository(SubscriptionEntity).update(
      { tenantId: tenant.tenantId },
      {
        currentPeriodStart: world.daysAgo(20),
        currentPeriodEnd: localDateEndUTC(addDaysUTC(today, daysUntilEffective - 1), ZONE),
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
      charge!.markPaid('PIX', new Date(), null, 'corr-webhook', null, false);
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

  it('writes the PlanChanged outbox row with the committed plan rows, in the save’s own transaction', async () => {
    const tenant = await seedActive();

    await savePlanWithRealOutbox.execute({
      tenantId: tenant.tenantId,
      items: [HOTSITE],
      actorId: 'manager-1',
      correlationId: 'corr-outbox',
    });

    const rows = await world.ds
      .getRepository(OutboxEventEntity)
      .find({ where: { tenantId: tenant.tenantId } });
    expect(rows.map((row) => row.eventName)).toEqual(['PlanChanged']);
    expect(rows[0].payload).toMatchObject({ correlationId: 'corr-outbox' });
    const items = await world.ds
      .getRepository(SubscriptionItemEntity)
      .find({ where: { tenantId: tenant.tenantId } });
    expect(items.some((item) => item.featureKey === 'BOOKING' && item.endsAt !== null)).toBe(true);
    await world.ds.query(`DELETE FROM "shared"."outbox" WHERE "tenant_id" = $1`, [tenant.tenantId]);
  });

  it('B-R1: a save racing the issue job on one subscription serialises: exactly one open invoice for the period, carrying the final selection', async () => {
    // The next invoice is due inside the 10-day lead and not issued yet: the job and the save both want it.
    const tenant = await seedActive(false, 5);

    await Promise.all([
      issuer.execute({ tenantId: tenant.tenantId, correlationId: 'corr-issue' }),
      save(tenant, [HOTSITE, BOOKING]),
    ]);

    const open = await world.charges.findOpenByTenant(tenant.tenantId);
    expect(open).toHaveLength(1);
    expect(open[0].periodStart?.value).toBe(effective);
    expect(open[0].lines.map((line) => line.featureKey).sort()).toEqual(['BOOKING', 'HOTSITE']);
  });

  it('a payment arriving after the save cancelled the invoice (the late webhook) keeps the paid period on the plan it was paid for', async () => {
    const tenant = await seedActive(false);
    const old = await world.seedCharge(tenant, {
      period: [effective, addDaysUTC(effective, 29)],
      dueDate: effective,
    });
    await save(tenant, [HOTSITE, BOOKING]);
    expect((await world.chargeRows(tenant.tenantId)).find((row) => row.id === old.id)?.status).toBe(
      'CANCELED',
    );

    await world.applyFact.execute({
      tenantId: tenant.tenantId,
      chargeId: old.id,
      fact: { type: 'PAID', method: 'PIX', paidAt: new Date(), receiptUrl: null },
      recipientEmail: null,
      correlationId: 'corr-late-payment',
    });

    const rows = await world.chargeRows(tenant.tenantId);
    expect(rows.find((row) => row.id === old.id)?.status).toBe('PAID');
    expect(rows.filter((row) => row.status === 'PAID' || row.status === 'PENDING')).toHaveLength(1);
    const items = await world.ds
      .getRepository(SubscriptionItemEntity)
      .find({ where: { tenantId: tenant.tenantId } });
    // The paid period holds HOTSITE alone; BOOKING starts only after it.
    const booking = items.filter((item) => item.featureKey === 'BOOKING');
    const periodEnd = localDateEndUTC(addDaysUTC(effective, 29), ZONE).getTime();
    expect(booking.length).toBeGreaterThan(0);
    expect(booking.every((item) => item.startsAt.getTime() > periodEnd)).toBe(true);
  });

  it('a save cancelling a charge whose provider creation is in flight: the orphan provider charge is cancelled when the call returns, and the replacement waits for it', async () => {
    const tenant = await seedActive(false);
    const old = await world.seedCharge(tenant, {
      period: [effective, addDaysUTC(effective, 29)],
      dueDate: effective,
      ready: false,
    });
    let release!: () => void;
    let reached!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const atProvider = new Promise<void>((resolve) => (reached = resolve));
    const original = world.provider.createCharge.bind(world.provider);
    jest.spyOn(world.provider, 'createCharge').mockImplementationOnce(async (input) => {
      reached();
      await gate;
      return original(input);
    });
    const creating = world.creation.execute({
      tenantId: tenant.tenantId,
      chargeId: old.id,
      correlationId: 'corr-create',
    });
    await atProvider;

    const result = await save(tenant, [HOTSITE, BOOKING]);

    // The replacement did not become payable beside the invoice still being created.
    expect(result.openCharge).toMatchObject({ hasPaymentLink: false });
    release();
    await expect(creating).resolves.toBe('CANCELED');
    const rows = await world.chargeRows(tenant.tenantId);
    const cancelled = rows.find((row) => row.id === old.id)!;
    expect(cancelled).toMatchObject({ status: 'CANCELED', providerCancelPending: false });
    expect(cancelled.providerChargeId).not.toBeNull();
    const replacement = rows.find((row) => row.id !== old.id)!;
    expect(replacement.providerCreationStatus).toBe('PENDING');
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

  it('B-U1: a booking that commits while the save waits is counted: the save is refused and writes nothing', async () => {
    const tenant = await seedActive();
    const holder = await holdTransaction({ txManager: world.txManager }, () =>
      lock.lockCommitmentsShared(tenant.tenantId),
    );
    const since = await databaseNow(world.ds);
    const saving = save(tenant, [HOTSITE]).then(
      () => null,
      (err: unknown) => err,
    );

    try {
      await waitForBlockedLock(world.ds, 'advisory', since);
      // The booking commits while the save waits: the count the save then reads includes it.
      booking.seedImpact(tenant.tenantId, {
        bookings: 1,
        recurringSchedules: 0,
        blockers: [{ category: 'BOOKING', id: 'booking-1', date: effective }],
      });
    } finally {
      await holder.release();
    }

    expect(await saving).toBeInstanceOf(FeatureInUseError);
    const items = await world.ds
      .getRepository(SubscriptionItemEntity)
      .find({ where: { tenantId: tenant.tenantId } });
    expect(items.every((item) => item.endsAt === null)).toBe(true);
    expect(world.outbox.published.filter((event) => event.eventName === 'PlanChanged')).toEqual([]);
  });

  it('suspended for payment: two saves racing leave exactly one open recovery charge', async () => {
    const tenant = await world.seedSubscription({
      configure: (b) =>
        b
          .withStatus('SUSPENDED')
          .withSuspension('NON_PAYMENT', world.daysAgo(2))
          .withTrialEndsAt(null),
    });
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
    await world.seedCharge(tenant, {
      kind: 'RECOVERY',
      dueDate: addDaysUTC(todayInTimezone(ZONE, new Date()), 5),
    });

    await Promise.all([save(tenant, [HOTSITE]), save(tenant, [HOTSITE, BOOKING])]);

    const rows = await world.chargeRows(tenant.tenantId);
    const openRecovery = rows.filter(
      (row) => row.kind === 'RECOVERY' && (row.status === 'PENDING' || row.status === 'OVERDUE'),
    );
    expect(openRecovery).toHaveLength(1);
  });

  it('a process that dies right after the commit leaves a recoverable state: the old invoice flagged, the replacement PENDING, and the retries finish the job in order', async () => {
    const tenant = await seedActive(false);
    const old = await world.seedCharge(tenant, {
      period: [effective, addDaysUTC(effective, 29)],
      dueDate: effective,
    });
    // The provider half never starts: the process is gone after the commit.
    const dying = new ProviderChargeReissueService(world.cancellation, world.creation);
    jest.spyOn(dying, 'execute').mockRejectedValueOnce(new Error('process died after commit'));
    const savePlanThatDies = new SavePlanUseCase(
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
      dying,
      issuer,
    );

    await expect(
      savePlanThatDies.execute({
        tenantId: tenant.tenantId,
        items: [HOTSITE, BOOKING],
        actorId: 'manager-1',
        correlationId: 'corr-dies',
      }),
    ).rejects.toThrow('process died after commit');

    const rows = await world.chargeRows(tenant.tenantId);
    const replacement = rows.find((row) => row.id !== old.id)!;
    expect(rows.find((row) => row.id === old.id)).toMatchObject({
      status: 'CANCELED',
      providerCancelPending: true,
    });
    expect(replacement).toMatchObject({ status: 'PENDING', providerCreationStatus: 'PENDING' });
    // The creation retry first finds the old invoice still payable and waits...
    await expect(
      world.creation.execute({
        tenantId: tenant.tenantId,
        chargeId: replacement.id,
        correlationId: 'corr-retry-1',
      }),
    ).resolves.toBe('WAITING_FOR_CANCEL');
    // ...the cancel retry cancels it at the provider and clears the flag...
    await world.cancellation.execute({
      tenantId: tenant.tenantId,
      chargeIds: [old.id],
      correlationId: 'corr-cancel-retry',
    });
    // ...and then the replacement becomes payable: the period is never without a payable invoice.
    await expect(
      world.creation.execute({
        tenantId: tenant.tenantId,
        chargeId: replacement.id,
        correlationId: 'corr-retry-2',
      }),
    ).resolves.toBe('READY');
  });

  it('B-R1: a save racing the status sweep on a payment-suspending subscription leaves one open recovery charge, priced from whichever plan won', async () => {
    const tenant = await world.seedSubscription({
      configure: (b) =>
        b.withStatus('PAST_DUE').withPastDueSince(world.daysAgo(15)).withTrialEndsAt(null),
    });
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
    await world.seedCharge(tenant, {
      dueDate: addDaysUTC(todayInTimezone(ZONE, new Date()), -20),
      status: 'OVERDUE',
    });

    const [swept, saved] = await Promise.allSettled([
      world.sweepOne.execute({
        tenantId: tenant.tenantId,
        correlationId: 'corr-sweep',
        frozenProfileKeys: new Set(),
      }),
      save(tenant, [HOTSITE]),
    ]);

    expect(swept.status).toBe('fulfilled');
    const open = (await world.charges.findOpenByTenant(tenant.tenantId)).filter(
      (charge) => charge.kind === 'RECOVERY',
    );
    expect(open).toHaveLength(1);
    // Save first: refused while PAST_DUE, the sweep prices HOTSITE and BOOKING. Sweep first: the
    // save replaces the recovery charge with HOTSITE alone.
    if (saved.status === 'fulfilled') {
      expect(open[0].lines.map((line) => line.featureKey)).toEqual(['HOTSITE']);
    } else {
      expect(saved.reason).toBeInstanceOf(PlanChangeNotAllowedError);
      expect(open[0].lines.map((line) => line.featureKey).sort()).toEqual(['BOOKING', 'HOTSITE']);
    }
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
