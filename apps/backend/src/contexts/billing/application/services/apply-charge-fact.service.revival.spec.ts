import {
  ChargeBuilder,
  ChargeLineBuilder,
  SubscriptionBuilder,
  SubscriptionItemBuilder,
} from '../../../../test/builders/billing';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryChargeRepository } from '../../../../test/repositories/billing/in-memory-charge.repository';
import { InMemoryFeaturePriceRepository } from '../../../../test/repositories/billing/in-memory-feature-price.repository';
import { InMemoryProviderEventRepository } from '../../../../test/repositories/billing/in-memory-provider-event.repository';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import type { Charge } from '../../domain/charge.aggregate';
import type { Subscription } from '../../domain/subscription.aggregate';
import type { SelectionEntry } from '../../domain/plan-selection';
import type { ChargeFact } from '../helpers/charge-fact';
import { ApplyChargeFactService } from './apply-charge-fact.service';
import { RecoveryChargePlanner } from './recovery-charge-planner.service';

// São Paulo is UTC-3, no DST: NOW is 12:00 local on 2026-03-10.
const NOW = new Date('2026-03-10T15:00:00Z');
const PAID_AT = new Date('2026-03-10T14:55:00Z');
const PAID: ChargeFact = { type: 'PAID', method: 'PIX', paidAt: PAID_AT, receiptUrl: null };
const SINCE = new Date('2026-01-01T03:00:00Z');
const D = new Date('2026-04-10T03:00:00Z'); // the next unpaid period starts here
const D2 = new Date('2026-05-10T03:00:00Z');

const line = (featureKey: 'HOTSITE' | 'BOOKING' | 'LOYALTY') =>
  new ChargeLineBuilder().withFeatureKey(featureKey).build();
const keys = (list: readonly SelectionEntry[]): string[] => list.map((e) => e.featureKey).sort();

describe('ApplyChargeFactService: a cancelled charge is paid (UC-114 step 4)', () => {
  let outbox: InMemoryOutboxPublisher;
  let subscriptions: InMemorySubscriptionRepository;
  let charges: InMemoryChargeRepository;
  let service: ApplyChargeFactService;

  beforeEach(() => {
    const txManager = new InMemoryTransactionManager();
    outbox = new InMemoryOutboxPublisher(txManager);
    subscriptions = new InMemorySubscriptionRepository(outbox);
    charges = new InMemoryChargeRepository(outbox);
    service = new ApplyChargeFactService(
      subscriptions,
      charges,
      new InMemoryProviderEventRepository(),
      new RecoveryChargePlanner(charges, new InMemoryFeaturePriceRepository()),
      txManager,
      new AdvanceableClock(NOW),
    );
  });

  const saveSubscription = async (builder: SubscriptionBuilder): Promise<Subscription> => {
    const subscription = builder.build();
    await subscriptions.save(subscription);
    return subscription;
  };
  const saveCharge = async (
    builder: ChargeBuilder,
    subscription: Subscription,
  ): Promise<Charge> => {
    const charge = builder
      .withTenantId(subscription.tenantId)
      .withSubscriptionId(subscription.id)
      .build();
    await charges.save(charge);
    return charge;
  };
  const pay = (subscription: Subscription, charge: Charge) =>
    service.executeWithReport({
      tenantId: subscription.tenantId,
      chargeId: charge.id,
      fact: PAID,
      recipientEmail: null,
      correlationId: 'corr-late',
    });

  // The plan after a save that removes BOOKING from the period starting at D.
  const savedRemovalOfBooking = () =>
    new SubscriptionBuilder()
      .withStatus('ACTIVE')
      .withCurrentPeriod(new Date('2026-03-10T03:00:00Z'), new Date('2026-04-10T02:59:59Z'))
      .withItems([
        new SubscriptionItemBuilder().withFeatureKey('HOTSITE').withStartsAt(SINCE).build(),
        new SubscriptionItemBuilder()
          .withFeatureKey('BOOKING')
          .withStartsAt(SINCE)
          .withEndsAt(D)
          .build(),
      ]);

  it('a PERIOD charge cancelled by a plan save and then paid keeps the plan it was issued for, applies the saved plan after it and cancels the replacement', async () => {
    const subscription = await saveSubscription(savedRemovalOfBooking());
    const old = await saveCharge(
      new ChargeBuilder()
        .withPeriod('2026-04-10', '2026-05-09')
        .withLines([line('HOTSITE'), line('BOOKING')])
        .withStatus('CANCELED'),
      subscription,
    );
    const replacement = await saveCharge(
      new ChargeBuilder().withPeriod('2026-04-10', '2026-05-09').withLines([line('HOTSITE')]),
      subscription,
    );

    const report = await pay(subscription, old);

    expect(report).toMatchObject({
      result: 'APPLIED',
      revived: true,
      realigned: true,
      cancelledReplacementId: replacement.id,
    });
    expect(old.status).toBe('PAID');
    expect(replacement.status).toBe('CANCELED');
    expect(keys(subscription.entitledAt(new Date('2026-04-20T12:00:00Z')))).toEqual([
      'BOOKING',
      'HOTSITE',
    ]);
    expect(keys(subscription.entitledAt(D2))).toEqual(['HOTSITE']);
  });

  it('the replacement already at the provider is flagged for the cancel retry', async () => {
    const subscription = await saveSubscription(savedRemovalOfBooking());
    const old = await saveCharge(
      new ChargeBuilder()
        .withPeriod('2026-04-10', '2026-05-09')
        .withLines([line('HOTSITE'), line('BOOKING')])
        .withStatus('CANCELED'),
      subscription,
    );
    const replacement = await saveCharge(
      new ChargeBuilder()
        .withPeriod('2026-04-10', '2026-05-09')
        .withLines([line('HOTSITE')])
        .withProviderReady('ASAAS', 'pay_replacement'),
      subscription,
    );

    await pay(subscription, old);

    expect(replacement.status).toBe('CANCELED');
    expect(replacement.providerCancelPending).toBe(true);
  });

  it('the replacement paid first: the cancelled charge paid later is a second payment, left CANCELED (the period index allows one), and the plan is left alone', async () => {
    const subscription = await saveSubscription(savedRemovalOfBooking());
    const old = await saveCharge(
      new ChargeBuilder()
        .withPeriod('2026-04-10', '2026-05-09')
        .withLines([line('HOTSITE'), line('BOOKING')])
        .withStatus('CANCELED'),
      subscription,
    );
    await saveCharge(
      new ChargeBuilder()
        .withPeriod('2026-04-10', '2026-05-09')
        .withLines([line('HOTSITE')])
        .withStatus('PAID'),
      subscription,
    );
    const before = subscription.items.map((i) => `${i.id}|${i.endsAt?.toISOString()}`);

    const report = await pay(subscription, old);

    expect(report).toMatchObject({ result: 'NO_CHANGE', revived: false, realigned: false });
    expect(old.status).toBe('CANCELED');
    expect(subscription.items.map((i) => `${i.id}|${i.endsAt?.toISOString()}`)).toEqual(before);
  });

  it('a cancelled charge whose lines already equal the plan is revived and no row moves (an ordinary cancel)', async () => {
    const subscription = await saveSubscription(
      new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withCurrentPeriod(new Date('2026-03-10T03:00:00Z'), new Date('2026-04-10T02:59:59Z'))
        .withItems([
          new SubscriptionItemBuilder().withFeatureKey('HOTSITE').withStartsAt(SINCE).build(),
        ]),
    );
    const old = await saveCharge(
      new ChargeBuilder()
        .withPeriod('2026-04-10', '2026-05-09')
        .withLines([line('HOTSITE')])
        .withStatus('CANCELED'),
      subscription,
    );

    const report = await pay(subscription, old);

    expect(report).toMatchObject({ result: 'APPLIED', revived: true, realigned: false });
    expect(report.cancelledReplacementId).toBeNull();
    expect(subscription.itemsDirty).toBe(false);
  });

  it('a RECOVERY charge cancelled by a plan saved while suspended and then paid reactivates on its own lines for the month, then applies the smaller plan', async () => {
    const savedAt = new Date('2026-03-05T15:00:00Z');
    const subscription = await saveSubscription(
      new SubscriptionBuilder()
        .withSuspension('NON_PAYMENT', new Date('2026-03-01T15:00:00Z'))
        .withItems([
          new SubscriptionItemBuilder().withFeatureKey('HOTSITE').withStartsAt(SINCE).build(),
          new SubscriptionItemBuilder()
            .withFeatureKey('BOOKING')
            .withStartsAt(SINCE)
            .withEndsAt(savedAt)
            .build(),
        ]),
    );
    const old = await saveCharge(
      new ChargeBuilder()
        .asRecovery()
        .withLines([line('HOTSITE'), line('BOOKING')])
        .withStatus('CANCELED'),
      subscription,
    );
    const replacement = await saveCharge(
      new ChargeBuilder().asRecovery().withLines([line('HOTSITE')]),
      subscription,
    );

    const report = await pay(subscription, old);

    expect(report).toMatchObject({
      revived: true,
      realigned: true,
      cancelledReplacementId: replacement.id,
    });
    expect(subscription.status).toBe('ACTIVE');
    expect(keys(subscription.entitledAt(NOW))).toEqual(['BOOKING', 'HOTSITE']);
    expect(keys(subscription.entitledAt(new Date('2026-04-15T12:00:00Z')))).toEqual(['HOTSITE']);
  });

  it('a cancelled PERIOD charge paid while the tenant is payment-suspended cancels both the stale recovery charge and its replacement', async () => {
    const subscription = await saveSubscription(
      new SubscriptionBuilder()
        .withSuspension('NON_PAYMENT', new Date('2026-03-01T15:00:00Z'))
        .withItems([
          new SubscriptionItemBuilder().withFeatureKey('HOTSITE').withStartsAt(SINCE).build(),
        ]),
    );
    const old = await saveCharge(
      new ChargeBuilder()
        .withPeriod('2026-04-10', '2026-05-09')
        .withLines([line('HOTSITE')])
        .withStatus('CANCELED'),
      subscription,
    );
    const replacement = await saveCharge(
      new ChargeBuilder().withPeriod('2026-04-10', '2026-05-09').withLines([line('HOTSITE')]),
      subscription,
    );
    const recovery = await saveCharge(
      new ChargeBuilder().asRecovery().withLines([line('HOTSITE')]),
      subscription,
    );

    const report = await pay(subscription, old);

    expect(report).toMatchObject({ revived: true, cancelledReplacementId: replacement.id });
    expect(replacement.status).toBe('CANCELED');
    expect(recovery.status).toBe('CANCELED');
    expect(subscription.status).toBe('ACTIVE');
  });

  it.each(['REFUNDED', 'CHARGEBACK'] as const)(
    'a replacement that was %s still holds the period: the cancelled charge paid later stays CANCELED',
    async (settled) => {
      const subscription = await saveSubscription(savedRemovalOfBooking());
      const old = await saveCharge(
        new ChargeBuilder()
          .withPeriod('2026-04-10', '2026-05-09')
          .withLines([line('HOTSITE'), line('BOOKING')])
          .withStatus('CANCELED'),
        subscription,
      );
      await saveCharge(
        new ChargeBuilder()
          .withPeriod('2026-04-10', '2026-05-09')
          .withLines([line('HOTSITE')])
          .withStatus(settled),
        subscription,
      );

      const report = await pay(subscription, old);

      expect(report).toMatchObject({ result: 'NO_CHANGE', revived: false });
      expect(old.status).toBe('CANCELED');
    },
  );

  it('a cancelled charge with no replacement leaves the next period’s open charge alone', async () => {
    const subscription = await saveSubscription(savedRemovalOfBooking());
    const old = await saveCharge(
      new ChargeBuilder()
        .withPeriod('2026-04-10', '2026-05-09')
        .withLines([line('HOTSITE'), line('BOOKING')])
        .withStatus('CANCELED'),
      subscription,
    );
    const nextPeriod = await saveCharge(
      new ChargeBuilder().withPeriod('2026-05-10', '2026-06-09').withLines([line('HOTSITE')]),
      subscription,
    );

    const report = await pay(subscription, old);

    expect(report).toMatchObject({ revived: true, cancelledReplacementId: null });
    expect(nextPeriod.status).toBe('PENDING');
  });

  it('a recovery replacement already at the provider is flagged for the cancel retry', async () => {
    const subscription = await saveSubscription(
      new SubscriptionBuilder()
        .withSuspension('NON_PAYMENT', new Date('2026-03-01T15:00:00Z'))
        .withItems([
          new SubscriptionItemBuilder().withFeatureKey('HOTSITE').withStartsAt(SINCE).build(),
        ]),
    );
    const old = await saveCharge(
      new ChargeBuilder()
        .asRecovery()
        .withLines([line('HOTSITE')])
        .withStatus('CANCELED'),
      subscription,
    );
    const replacement = await saveCharge(
      new ChargeBuilder()
        .asRecovery()
        .withLines([line('HOTSITE')])
        .withProviderReady('ASAAS', 'pay_recovery_2'),
      subscription,
    );

    await pay(subscription, old);

    expect(replacement.status).toBe('CANCELED');
    expect(replacement.providerCancelPending).toBe(true);
  });

  it('negative guarantee: a charge that was never cancelled is applied exactly as before (no revival, no row moves)', async () => {
    const subscription = await saveSubscription(savedRemovalOfBooking());
    // Its lines differ from the plan (BOOKING is scheduled to leave), so an alignment that ran for
    // any paid charge would move rows; for a charge that was never cancelled it must not.
    const charge = await saveCharge(
      new ChargeBuilder()
        .withPeriod('2026-04-10', '2026-05-09')
        .withLines([line('HOTSITE'), line('BOOKING')]),
      subscription,
    );

    const report = await pay(subscription, charge);

    expect(report).toMatchObject({ result: 'APPLIED', revived: false, realigned: false });
    expect(subscription.itemsDirty).toBe(false);
  });

  it('a revived charge is saved as paid: its payment is announced exactly once', async () => {
    const subscription = await saveSubscription(savedRemovalOfBooking());
    const old = await saveCharge(
      new ChargeBuilder()
        .withPeriod('2026-04-10', '2026-05-09')
        .withLines([line('HOTSITE'), line('BOOKING')])
        .withStatus('CANCELED'),
      subscription,
    );
    await saveCharge(
      new ChargeBuilder().withPeriod('2026-04-10', '2026-05-09').withLines([line('HOTSITE')]),
      subscription,
    );

    await pay(subscription, old);

    expect(outbox.published.filter((event) => event.eventName === 'ChargePaid')).toHaveLength(1);
  });

  it('a cancelled charge left flagged for the provider-cancel retry is cleared when it is a second payment, so the retry stops selecting it', async () => {
    const subscription = await saveSubscription(savedRemovalOfBooking());
    const old = await saveCharge(
      new ChargeBuilder()
        .withPeriod('2026-04-10', '2026-05-09')
        .withLines([line('HOTSITE'), line('BOOKING')])
        .withProviderReady('ASAAS', 'pay_cancelled')
        .withStatus('CANCELED')
        .withProviderCancelPending(),
      subscription,
    );
    await saveCharge(
      new ChargeBuilder()
        .withPeriod('2026-04-10', '2026-05-09')
        .withLines([line('HOTSITE')])
        .withStatus('PAID'),
      subscription,
    );

    await pay(subscription, old);

    expect(old.status).toBe('CANCELED');
    expect(old.providerCancelPending).toBe(false);
  });

  it('an open replacement of a period the subscription already moved past is left open and the cancelled charge stays CANCELED (a second non-cancelled charge would break the period index)', async () => {
    const subscription = await saveSubscription(
      new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withCurrentPeriod(new Date('2026-03-10T03:00:00Z'), new Date('2026-04-10T02:59:59Z'))
        .withItems([
          new SubscriptionItemBuilder().withFeatureKey('HOTSITE').withStartsAt(SINCE).build(),
        ]),
    );
    const old = await saveCharge(
      new ChargeBuilder()
        .withPeriod('2026-02-10', '2026-03-09')
        .withLines([line('HOTSITE')])
        .withStatus('CANCELED'),
      subscription,
    );
    const replacement = await saveCharge(
      new ChargeBuilder().withPeriod('2026-02-10', '2026-03-09').withLines([line('HOTSITE')]),
      subscription,
    );

    const report = await pay(subscription, old);

    expect(report).toMatchObject({ result: 'NO_CHANGE', revived: false });
    expect(old.status).toBe('CANCELED');
    expect(replacement.status).toBe('PENDING');
  });

  it('a cancelled RECOVERY charge paid after the tenant was already reactivated is a second payment: recorded REFUNDED, never a revival', async () => {
    const subscription = await saveSubscription(
      new SubscriptionBuilder()
        .withStatus('ACTIVE')
        .withCurrentPeriod(new Date('2026-03-10T03:00:00Z'), new Date('2026-04-10T02:59:59Z'))
        .withItems([
          new SubscriptionItemBuilder().withFeatureKey('HOTSITE').withStartsAt(SINCE).build(),
        ]),
    );
    const old = await saveCharge(
      new ChargeBuilder()
        .asRecovery()
        .withLines([line('HOTSITE')])
        .withStatus('CANCELED'),
      subscription,
    );

    const report = await pay(subscription, old);

    expect(report).toMatchObject({ revived: false, realigned: false });
    expect(old.status).toBe('REFUNDED');
  });
});
