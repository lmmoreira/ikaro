import { AppLogger } from '../../../../shared/observability/app-logger';
import {
  ChargeBuilder,
  FeaturePriceBuilder,
  FeaturePriceVersionBuilder,
  ProviderEventBuilder,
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
import type { ChargeFact } from '../helpers/charge-fact';
import { ApplyChargeFactService } from './apply-charge-fact.service';
import { RecoveryChargePlanner } from './recovery-charge-planner.service';

// M27-S03b, UC-132 A7: a fact that lands after the purge was requested. São Paulo is UTC-3, no DST.
const NOW = new Date('2026-03-10T15:00:00Z');
const PAID: ChargeFact = {
  type: 'PAID',
  method: 'PIX',
  paidAt: new Date('2026-03-10T14:55:00Z'),
  receiptUrl: 'https://receipt.example.test/1',
};

describe('ApplyChargeFactService for a tenant with a purge requested', () => {
  let outbox: InMemoryOutboxPublisher;
  let subscriptions: InMemorySubscriptionRepository;
  let charges: InMemoryChargeRepository;
  let useCase: ApplyChargeFactService;
  let warn: jest.SpyInstance;
  let log: jest.SpyInstance;

  beforeEach(() => {
    const txManager = new InMemoryTransactionManager();
    outbox = new InMemoryOutboxPublisher(txManager);
    subscriptions = new InMemorySubscriptionRepository(outbox);
    charges = new InMemoryChargeRepository(outbox);
    const prices = new InMemoryFeaturePriceRepository();
    prices.seed(
      new FeaturePriceBuilder()
        .withVersions([new FeaturePriceVersionBuilder().withAmountMinor(4900).build()])
        .build(),
    );
    useCase = new ApplyChargeFactService(
      subscriptions,
      charges,
      new InMemoryProviderEventRepository(),
      new RecoveryChargePlanner(charges, prices),
      txManager,
      new AdvanceableClock(NOW),
    );
    warn = jest.spyOn(AppLogger.prototype, 'warn').mockImplementation();
    log = jest.spyOn(AppLogger.prototype, 'log').mockImplementation();
  });
  afterEach(() => {
    warn.mockRestore();
    log.mockRestore();
  });

  const purgingSubscription = async (purging = true): Promise<Subscription> => {
    const subscription = new SubscriptionBuilder()
      .withStatus('PAST_DUE')
      .withPurgeRequestedAt(purging ? new Date('2026-03-09T12:00:00Z') : null)
      .withItems([
        new SubscriptionItemBuilder().withStartsAt(new Date('2026-02-10T03:00:00Z')).build(),
      ])
      .build();
    await subscriptions.save(subscription);
    return subscription;
  };
  const chargeOf = async (subscription: Subscription, status: 'PENDING' | 'PAID' | 'CANCELED') => {
    const charge = new ChargeBuilder()
      .withTenantId(subscription.tenantId)
      .withSubscriptionId(subscription.id)
      .withPeriod('2026-03-10', '2026-04-09')
      .withStatus(status)
      .build();
    await charges.save(charge);
    return charge;
  };
  const apply = (subscription: Subscription, charge: Charge, fact: ChargeFact, inbox?: unknown) =>
    useCase.execute({
      tenantId: subscription.tenantId,
      chargeId: charge.id,
      fact,
      recipientEmail: 'billing@example.test',
      correlationId: 'corr-webhook',
      inbox: inbox as never,
    });
  const alerts = () =>
    warn.mock.calls.filter(([message]) =>
      String(message).startsWith('billing_payment_during_purge'),
    );
  const paidLines = () => log.mock.calls.filter(([message]) => message === 'billing_charge_paid');

  it('payment_during_purge_logs_billing_payment_during_purge_once_after_commit_and_not_billing_charge_paid', async () => {
    const subscription = await purgingSubscription();
    const charge = await chargeOf(subscription, 'PENDING');
    const inbox = new ProviderEventBuilder().withTenantId(subscription.tenantId).build();

    expect(await apply(subscription, charge, PAID, inbox)).toBe('APPLIED');

    expect(alerts()).toHaveLength(1);
    expect(alerts()[0][1]).toEqual({
      tenantId: subscription.tenantId,
      chargeId: charge.id,
      correlationId: 'corr-webhook',
      source: 'WEBHOOK',
    });
    expect(paidLines()).toHaveLength(0);
    expect((await charges.findById(subscription.tenantId, charge.id))?.status).toBe('PAID');
  });

  it('the subscription is neither advanced nor reactivated nor saved, and the event says purging with no link or address', async () => {
    const subscription = await purgingSubscription();
    const charge = await chargeOf(subscription, 'PENDING');
    const subscriptionSave = jest.spyOn(subscriptions, 'save');

    await apply(subscription, charge, PAID);

    expect(subscriptionSave).not.toHaveBeenCalled();
    expect(subscription.status).toBe('PAST_DUE');
    const paid = outbox.published.find((event) => event.eventName === 'ChargePaid');
    expect(paid?.data).toMatchObject({ purging: true, receiptUrl: null, recipientEmail: null });
  });

  it('duplicate_delivery_during_purge_logs_nothing_twice', async () => {
    const subscription = await purgingSubscription();
    const charge = await chargeOf(subscription, 'PENDING');

    await apply(subscription, charge, PAID);
    await apply(subscription, charge, PAID);

    expect(alerts()).toHaveLength(1);
  });

  it('held_period_payment_during_purge_logs_the_alert_exactly_once', async () => {
    const subscription = await purgingSubscription();
    const cancelled = await chargeOf(subscription, 'CANCELED');
    // A settled sibling holds the period (`UQ_billing_charges_period`): today's double-payment rule.
    await charges.save(
      new ChargeBuilder()
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .withPeriod('2026-03-10', '2026-04-09')
        .withStatus('PAID')
        .build(),
    );

    expect(await apply(subscription, cancelled, PAID)).toBe('NO_CHANGE');

    expect(alerts()).toHaveLength(1);
    expect((await charges.findById(subscription.tenantId, cancelled.id))?.status).toBe('CANCELED');
  });

  it.each(['REFUNDED', 'CHARGEBACK'] as const)(
    'reversal_during_purge_logs_no_purge_alert_and_never_suspends (%s)',
    async (type) => {
      const subscription = await purgingSubscription();
      const charge = await chargeOf(subscription, 'PAID');

      await apply(subscription, charge, { type });

      expect(alerts()).toHaveLength(0);
      expect(subscription.status).toBe('PAST_DUE');
      expect(await charges.findOpenByTenant(subscription.tenantId)).toEqual([]);
      expect((await charges.findById(subscription.tenantId, charge.id))?.status).toBe(type);
    },
  );

  it('a tenant with no purge requested is unaffected: billing_charge_paid, no purge alert, the subscription advances', async () => {
    const subscription = await purgingSubscription(false);
    const charge = await chargeOf(subscription, 'PENDING');

    await apply(subscription, charge, PAID);

    expect(alerts()).toHaveLength(0);
    expect(paidLines()).toHaveLength(1);
    expect(subscription.status).toBe('ACTIVE');
  });
});
