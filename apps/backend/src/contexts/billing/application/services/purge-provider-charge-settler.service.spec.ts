import { ChargeBuilder, SubscriptionBuilder } from '../../../../test/builders/billing';
import {
  createSweepHarness,
  SWEEP_NOW,
} from '../../../../test/infrastructure/billing-sweep-harness';
import type { Charge } from '../../domain/charge.aggregate';
import type { Subscription } from '../../domain/subscription.aggregate';
import { PurgeProviderChargeSettler } from './purge-provider-charge-settler.service';

const NO_SIGNAL = { providerDown: false, paid: false, paymentUnverified: false };

function build() {
  const h = createSweepHarness();
  const settler = new PurgeProviderChargeSettler(
    h.charges,
    h.subscriptions,
    h.txManager,
    h.registry,
    h.cancellation,
    h.ambiguousResolver,
  );
  return { h, settler };
}

describe('PurgeProviderChargeSettler', () => {
  let world: ReturnType<typeof build>;
  let subscription: Subscription;

  beforeEach(async () => {
    world = build();
    subscription = new SubscriptionBuilder()
      .withSuspension('NON_PAYMENT', new Date('2026-03-09T12:00:00Z'))
      .withItems([world.h.hotsiteItem()])
      .withPurgeRequestedAt(SWEEP_NOW)
      .build();
    await world.h.seedTenant(subscription);
  });

  afterEach(() => jest.restoreAllMocks());

  const openCharge = () =>
    world.h.seedCharge(subscription, {
      dueDate: '2026-03-12',
      period: ['2026-03-01', '2026-03-31'],
    });
  const reload = (charge: Charge) => world.h.charges.findById(charge.tenantId, charge.id);
  // A cancelled charge whose creation was ambiguous: no provider id yet, an attempt on record.
  const ambiguousCharge = async (providerChargeId: string | null = null) => {
    const builder = new ChargeBuilder()
      .withTenantId(subscription.tenantId)
      .withSubscriptionId(subscription.id)
      .withStatus('CANCELED')
      .withCreationAttempts(1, new Date(SWEEP_NOW.getTime() - 60 * 60_000));
    if (providerChargeId !== null) builder.withProviderReady('ASAAS', providerChargeId);
    const charge = builder.build();
    await world.h.charges.save(charge);
    return charge;
  };

  describe('hasAdapter', () => {
    it('is true when the tenant has a subscription whose profile an adapter serves', async () => {
      await expect(world.settler.hasAdapter(subscription.tenantId)).resolves.toBe(true);
    });

    it('is false when no adapter serves the profile', async () => {
      jest.spyOn(world.h.registry, 'tryResolve').mockReturnValue(null);

      await expect(world.settler.hasAdapter(subscription.tenantId)).resolves.toBe(false);
    });

    it('is false for a tenant with no subscription', async () => {
      await expect(world.settler.hasAdapter('00000000-0000-7000-8000-00000000dead')).resolves.toBe(
        false,
      );
    });
  });

  describe('cancelOpenLocally', () => {
    it('cancels every open charge and flags it for the provider, with no provider call', async () => {
      const charge = await openCharge();

      await world.settler.cancelOpenLocally(subscription.tenantId);

      const stored = await reload(charge);
      expect(stored?.status).toBe('CANCELED');
      expect(stored?.providerCancelPending).toBe(true);
      expect(world.h.provider.cancelCalls).toBe(0);
    });

    it('leaves a charge a payment already settled alone', async () => {
      const paid = new ChargeBuilder()
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .withStatus('PAID')
        .build();
      await world.h.charges.save(paid);

      await world.settler.cancelOpenLocally(subscription.tenantId);

      expect((await reload(paid))?.status).toBe('PAID');
    });

    it('does nothing for a tenant with no subscription', async () => {
      const savesBefore = world.h.charges.saved.length;

      await expect(
        world.settler.cancelOpenLocally('00000000-0000-7000-8000-00000000dead'),
      ).resolves.toBeUndefined();

      expect(world.h.charges.saved).toHaveLength(savesBefore);
    });
  });

  describe('settle a charge flagged for the provider cancel', () => {
    const flagged = async () => {
      const charge = await openCharge();
      await world.settler.cancelOpenLocally(subscription.tenantId);
      return (await reload(charge)) as Charge;
    };

    it('a cancel that went through reports nothing to retry', async () => {
      const charge = await flagged();

      await expect(world.settler.settle(charge, 'corr-1')).resolves.toEqual(NO_SIGNAL);

      expect(world.h.provider.cancelCalls).toBe(1);
    });

    it('an unreachable provider reports an outage', async () => {
      const charge = await flagged();
      world.h.provider.failCalls('UNAVAILABLE');

      await expect(world.settler.settle(charge, 'corr-1')).resolves.toEqual({
        ...NO_SIGNAL,
        providerDown: true,
      });
    });

    it('a refusal that is not an outage is not reported as one', async () => {
      const charge = await flagged();
      jest.spyOn(world.h.cancellation, 'execute').mockResolvedValue({
        cancelled: 0,
        paid: 0,
        leftFlagged: 1,
        skipped: 0,
        outcomes: [{ chargeId: charge.id, outcome: 'LEFT_FLAGGED', reason: 'NOT_CANCELLABLE' }],
      });

      await expect(world.settler.settle(charge, 'corr-1')).resolves.toEqual(NO_SIGNAL);
    });

    it('a payment found at the provider is reported paid', async () => {
      const charge = await flagged();
      world.h.provider.simulatePayment(charge.providerChargeId!, 'PIX');

      await expect(world.settler.settle(charge, 'corr-1')).resolves.toEqual({
        ...NO_SIGNAL,
        paid: true,
      });
      expect((await reload(charge))?.status).toBe('PAID');
    });

    it('a paid fact the local state refuses is reported unverified, never paid', async () => {
      const charge = await flagged();
      world.h.provider.simulatePayment(charge.providerChargeId!, 'PIX');
      jest.spyOn(world.h.applyFact, 'execute').mockResolvedValue('ILLEGAL');

      await expect(world.settler.settle(charge, 'corr-1')).resolves.toEqual({
        ...NO_SIGNAL,
        paymentUnverified: true,
      });
    });

    it('a failure that is not the provider’s is rethrown so the bus retries it', async () => {
      const charge = await flagged();
      const failure = new Error('database down');
      jest.spyOn(world.h.cancellation, 'execute').mockResolvedValue({
        cancelled: 0,
        paid: 0,
        leftFlagged: 0,
        skipped: 0,
        outcomes: [{ chargeId: charge.id, outcome: 'LOCAL_ERROR', error: failure }],
      });

      await expect(world.settler.settle(charge, 'corr-1')).rejects.toBe(failure);
    });
  });

  describe('settle a charge with an ambiguous creation', () => {
    const resolveWith = (resolution: 'RESOLVED' | 'ABANDONED' | 'WAITING' | 'LEFT' | 'SKIPPED') =>
      jest.spyOn(world.h.ambiguousResolver, 'resolve').mockResolvedValue(resolution);

    it('asks the resolver with the charge’s own last attempt', async () => {
      const charge = await ambiguousCharge();
      const resolve = resolveWith('WAITING');

      await world.settler.settle(charge, 'corr-9');

      expect(resolve).toHaveBeenCalledWith({
        tenantId: charge.tenantId,
        chargeId: charge.id,
        lastAttemptAt: charge.providerCreationLastAttemptAt,
        correlationId: 'corr-9',
      });
    });

    it('a charge with no attempt on record is looked up from the epoch, never with a null date', async () => {
      const charge = new ChargeBuilder()
        .withTenantId(subscription.tenantId)
        .withSubscriptionId(subscription.id)
        .withStatus('CANCELED')
        .build();
      await world.h.charges.save(charge);
      const resolve = resolveWith('WAITING');

      await world.settler.settle(charge, 'corr-1');

      expect(resolve).toHaveBeenCalledWith(expect.objectContaining({ lastAttemptAt: new Date(0) }));
    });

    it('a resolved creation whose charge is gone needs no cancel round', async () => {
      const charge = await ambiguousCharge('prov-orphan');
      resolveWith('RESOLVED');
      jest.spyOn(world.h.charges, 'findByIdForUpdate').mockResolvedValue(null);
      const cancel = jest.spyOn(world.h.cancellation, 'execute');

      await expect(world.settler.settle(charge, 'corr-1')).resolves.toEqual(NO_SIGNAL);

      expect(cancel).not.toHaveBeenCalled();
    });

    it('a failed lookup reports an outage', async () => {
      const charge = await ambiguousCharge();
      resolveWith('LEFT');

      await expect(world.settler.settle(charge, 'corr-1')).resolves.toEqual({
        ...NO_SIGNAL,
        providerDown: true,
      });
    });

    it.each(['WAITING', 'ABANDONED', 'SKIPPED'] as const)(
      'a %s creation reports nothing and calls the provider no more',
      async (resolution) => {
        const charge = await ambiguousCharge();
        resolveWith(resolution);

        await expect(world.settler.settle(charge, 'corr-1')).resolves.toEqual(NO_SIGNAL);

        expect(world.h.provider.cancelCalls).toBe(0);
      },
    );

    it('a resolved creation the resolver already cancelled is flagged and cancelled once more', async () => {
      const charge = await ambiguousCharge('prov-orphan');
      resolveWith('RESOLVED');
      const cancel = jest.spyOn(world.h.cancellation, 'execute');

      await world.settler.settle(charge, 'corr-1');

      expect(cancel).toHaveBeenCalledWith({
        tenantId: charge.tenantId,
        chargeIds: [charge.id],
        correlationId: 'corr-1',
      });
    });

    it('a resolved creation that stays flagged is not saved a second time', async () => {
      const charge = await ambiguousCharge('prov-orphan');
      charge.markProviderCancelPending();
      await world.h.charges.save(charge);
      resolveWith('RESOLVED');
      const savesBefore = world.h.charges.saved.length;

      await world.settler.settle(charge, 'corr-1');

      expect(world.h.charges.saved).toHaveLength(savesBefore);
    });

    it('a resolved creation with no provider id needs no cancel round', async () => {
      const charge = await ambiguousCharge(null);
      resolveWith('RESOLVED');
      const cancel = jest.spyOn(world.h.cancellation, 'execute');

      await expect(world.settler.settle(charge, 'corr-1')).resolves.toEqual(NO_SIGNAL);

      expect(cancel).not.toHaveBeenCalled();
    });

    it('a resolved creation found paid is reported paid, not a clean cancellation', async () => {
      const charge = await ambiguousCharge('prov-orphan');
      resolveWith('RESOLVED');
      jest.spyOn(world.h.cancellation, 'execute').mockResolvedValue({
        cancelled: 0,
        paid: 1,
        leftFlagged: 0,
        skipped: 0,
        outcomes: [{ chargeId: charge.id, outcome: 'PAID' }],
      });

      await expect(world.settler.settle(charge, 'corr-1')).resolves.toEqual({
        ...NO_SIGNAL,
        paid: true,
      });
    });
  });
});
