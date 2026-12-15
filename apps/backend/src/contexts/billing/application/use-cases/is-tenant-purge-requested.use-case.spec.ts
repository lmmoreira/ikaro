import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { SubscriptionBuilder } from '../../../../test/builders/billing/subscription.builder';
import { IsTenantPurgeRequestedUseCase } from './is-tenant-purge-requested.use-case';

describe('IsTenantPurgeRequestedUseCase', () => {
  let subscriptions: InMemorySubscriptionRepository;
  let useCase: IsTenantPurgeRequestedUseCase;

  beforeEach(() => {
    subscriptions = new InMemorySubscriptionRepository();
    useCase = new IsTenantPurgeRequestedUseCase(subscriptions);
  });

  it('is true for a subscription with a purge requested, whatever its status', async () => {
    const marked = new SubscriptionBuilder().withPurgeRequestedAt(new Date()).build();
    await subscriptions.save(marked);

    await expect(useCase.execute({ tenantId: marked.tenantId })).resolves.toEqual({
      purgeRequested: true,
    });
  });

  it('is false for an unmarked subscription', async () => {
    const unmarked = new SubscriptionBuilder().build();
    await subscriptions.save(unmarked);

    await expect(useCase.execute({ tenantId: unmarked.tenantId })).resolves.toEqual({
      purgeRequested: false,
    });
  });

  it('no_row_is_not_purging: a tenant still being provisioned has no subscription yet', async () => {
    await expect(
      useCase.execute({ tenantId: '00000000-0000-7000-8000-000000000001' }),
    ).resolves.toEqual({ purgeRequested: false });
  });

  it('reads fresh, never the cached copy', async () => {
    const marked = new SubscriptionBuilder().withPurgeRequestedAt(new Date()).build();
    await subscriptions.save(marked);
    const fresh = jest.spyOn(subscriptions, 'findFreshByTenantId');
    const cached = jest.spyOn(subscriptions, 'findByTenantId');

    await useCase.execute({ tenantId: marked.tenantId });

    expect(fresh).toHaveBeenCalledWith(marked.tenantId);
    expect(cached).not.toHaveBeenCalled();
  });

  it('propagates a failed read: never fails open', async () => {
    jest.spyOn(subscriptions, 'findFreshByTenantId').mockRejectedValue(new Error('db down'));

    await expect(useCase.execute({ tenantId: 'any' })).rejects.toThrow('db down');
  });
});
