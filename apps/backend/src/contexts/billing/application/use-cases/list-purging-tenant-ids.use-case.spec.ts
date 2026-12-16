import { SubscriptionBuilder } from '../../../../test/builders/billing';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { ListPurgingTenantIdsUseCase } from './list-purging-tenant-ids.use-case';

describe('ListPurgingTenantIdsUseCase', () => {
  it('returns exactly the tenants with a purge requested, whatever their status, as ids only', async () => {
    const subscriptions = new InMemorySubscriptionRepository();
    const requestedAt = new Date(1_000_000);
    const marked = [
      new SubscriptionBuilder().withStatus('ACTIVE').withPurgeRequestedAt(requestedAt).build(),
      new SubscriptionBuilder().withStatus('TRIALING').withPurgeRequestedAt(requestedAt).build(),
      new SubscriptionBuilder()
        .withSuspension('OPERATOR', new Date())
        .withPurgeRequestedAt(requestedAt)
        .build(),
    ];
    const suspendedOnly = new SubscriptionBuilder().withSuspension('OPERATOR', new Date()).build();
    const active = new SubscriptionBuilder().withStatus('ACTIVE').build();
    for (const subscription of [...marked, suspendedOnly, active]) {
      await subscriptions.save(subscription);
    }

    const result = await new ListPurgingTenantIdsUseCase(subscriptions).execute();

    expect([...result.tenantIds].sort()).toEqual(marked.map((s) => s.tenantId).sort());
  });

  it('never includes a plain SUSPENDED tenant (loyalty expiry keeps running for it, O-L1)', async () => {
    const subscriptions = new InMemorySubscriptionRepository();
    await subscriptions.save(
      new SubscriptionBuilder().withSuspension('NON_PAYMENT', new Date()).build(),
    );

    await expect(new ListPurgingTenantIdsUseCase(subscriptions).execute()).resolves.toEqual({
      tenantIds: [],
    });
  });

  it('lists the oldest purge request first, whatever order they were saved in', async () => {
    const subscriptions = new InMemorySubscriptionRepository();
    const newer = new SubscriptionBuilder().withPurgeRequestedAt(new Date(2_000_000)).build();
    const older = new SubscriptionBuilder().withPurgeRequestedAt(new Date(1_000_000)).build();
    await subscriptions.save(newer);
    await subscriptions.save(older);

    const result = await new ListPurgingTenantIdsUseCase(subscriptions).execute();

    expect(result.tenantIds).toEqual([older.tenantId, newer.tenantId]);
  });
});
