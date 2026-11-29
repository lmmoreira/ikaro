import { createPlanHarness } from '../../../../test/infrastructure/billing-plan-harness';
import { SubscriptionBuilder, SubscriptionItemBuilder } from '../../../../test/builders/billing';
import type { Subscription } from '../../domain/subscription.aggregate';

function active(): Subscription {
  return new SubscriptionBuilder()
    .withStatus('ACTIVE')
    .withTrialEndsAt(null)
    .withItems([
      new SubscriptionItemBuilder().withStartsAt(new Date('2026-01-01T03:00:00Z')).build(),
    ])
    .build();
}

describe('ProviderChargeReissueService (UC-136 main flow 3)', () => {
  let h: ReturnType<typeof createPlanHarness>;
  const run = (tenantId: string, cancelChargeIds: string[], createChargeId: string | null) =>
    h.reissue.execute({ tenantId, cancelChargeIds, createChargeId, correlationId: 'corr-reissue' });

  beforeEach(() => {
    h = createPlanHarness();
  });

  it('cancels the old charge at the provider, clears its flag and makes the replacement payable', async () => {
    const subscription = active();
    await h.seedTenant(subscription);
    const old = await h.seedCharge(subscription, {
      period: ['2026-04-01', '2026-04-30'],
      dueDate: '2026-04-01',
    });
    const locked = (await h.charges.findById(subscription.tenantId, old.id))!;
    locked.cancel();
    locked.markProviderCancelPending();
    await h.charges.save(locked);
    const replacement = await h.seedCharge(subscription, {
      period: ['2026-04-01', '2026-04-30'],
      dueDate: '2026-04-01',
      ready: false,
    });

    const result = await run(subscription.tenantId, [old.id], replacement.id);

    expect(result).toEqual({ paid: false, creation: 'READY' });
    expect((await h.charges.findById(subscription.tenantId, old.id))!.providerCancelPending).toBe(
      false,
    );
    expect(
      (await h.charges.findById(subscription.tenantId, replacement.id))!.paymentUrl,
    ).not.toBeNull();
  });

  it('does not create the replacement when the old charge turned out to be paid', async () => {
    const subscription = active();
    await h.seedTenant(subscription);
    const old = await h.seedCharge(subscription, {
      period: ['2026-04-01', '2026-04-30'],
      dueDate: '2026-04-01',
    });
    const locked = (await h.charges.findById(subscription.tenantId, old.id))!;
    locked.cancel();
    locked.markProviderCancelPending();
    await h.charges.save(locked);
    h.provider.simulatePayment(old.providerChargeId!, 'PIX');
    const replacement = await h.seedCharge(subscription, {
      period: ['2026-05-01', '2026-05-31'],
      dueDate: '2026-05-01',
      ready: false,
    });

    const result = await run(subscription.tenantId, [old.id], replacement.id);

    expect(result).toEqual({ paid: true, creation: null });
    expect(
      (await h.charges.findById(subscription.tenantId, replacement.id))!.providerCreationStatus,
    ).toBe('PENDING');
  });

  it('never makes the replacement payable while the old charge is still payable at the provider', async () => {
    const subscription = active();
    await h.seedTenant(subscription);
    const old = await h.seedCharge(subscription, {
      period: ['2026-04-01', '2026-04-30'],
      dueDate: '2026-04-01',
    });
    const locked = (await h.charges.findById(subscription.tenantId, old.id))!;
    locked.cancel();
    locked.markProviderCancelPending();
    await h.charges.save(locked);
    const replacement = await h.seedCharge(subscription, {
      period: ['2026-04-01', '2026-04-30'],
      dueDate: '2026-04-01',
      ready: false,
    });
    h.provider.failNextCall('UNAVAILABLE');

    const first = await run(subscription.tenantId, [old.id], replacement.id);

    expect(first).toEqual({ paid: false, creation: 'WAITING_FOR_CANCEL' });
    expect((await h.charges.findById(subscription.tenantId, old.id))!.providerCancelPending).toBe(
      true,
    );
    expect(
      (await h.charges.findById(subscription.tenantId, replacement.id))!.providerCreationStatus,
    ).toBe('PENDING');

    // The cancel retry clears the flag; the creation retry then proceeds.
    await h.cancellation.execute({
      tenantId: subscription.tenantId,
      chargeIds: [old.id],
      correlationId: 'corr-retry',
    });
    await expect(run(subscription.tenantId, [], replacement.id)).resolves.toEqual({
      paid: false,
      creation: 'READY',
    });
  });

  it('waits while the old charge’s own provider creation may still be running, and creates once its lease is over', async () => {
    const subscription = active();
    await h.seedTenant(subscription);
    const old = await h.seedCharge(subscription, {
      period: ['2026-04-01', '2026-04-30'],
      dueDate: '2026-04-01',
      ready: false,
    });
    // The old charge's creation holds its lease (the provider call is in flight, no provider id
    // yet) when the save cancels it locally: nothing is flagged, because nothing is known yet.
    await h.charges.claimForProviderCreation(subscription.tenantId, old.id, h.clock.now());
    const locked = (await h.charges.findById(subscription.tenantId, old.id))!;
    locked.cancel();
    await h.charges.save(locked);
    const replacement = await h.seedCharge(subscription, {
      period: ['2026-04-01', '2026-04-30'],
      dueDate: '2026-04-01',
      ready: false,
    });

    await expect(run(subscription.tenantId, [], replacement.id)).resolves.toEqual({
      paid: false,
      creation: 'WAITING_FOR_CANCEL',
    });

    h.clock.advanceMs(11 * 60_000);
    await expect(run(subscription.tenantId, [], replacement.id)).resolves.toEqual({
      paid: false,
      creation: 'READY',
    });
  });

  it('only creates when there is nothing to cancel, and does nothing when there is neither', async () => {
    const subscription = active();
    await h.seedTenant(subscription);
    const replacement = await h.seedCharge(subscription, {
      kind: 'RECOVERY',
      dueDate: '2026-03-17',
      ready: false,
    });

    await expect(run(subscription.tenantId, [], replacement.id)).resolves.toEqual({
      paid: false,
      creation: 'READY',
    });
    await expect(run(subscription.tenantId, [], null)).resolves.toEqual({
      paid: false,
      creation: null,
    });
  });
});
