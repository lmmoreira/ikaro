import { SubscriptionBuilder } from '../../../../test/builders/billing';
import { FixedClock } from '../../../../test/infrastructure/fixed-clock';
import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { InMemoryChargeRepository } from '../../../../test/repositories/billing/in-memory-charge.repository';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { ListOperatorAccountsUseCase } from './list-operator-accounts.use-case';

const NOW = new Date('2026-11-12T12:00:00.000Z');

function seedTenant(platform: InMemoryBillingPlatformPort, tenantId: string, slug: string): void {
  platform.seed({
    tenantId,
    slug,
    countryCode: 'BR',
    timezone: 'America/Sao_Paulo',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    isActive: true,
  });
}

describe('ListOperatorAccountsUseCase', () => {
  let subscriptions: InMemorySubscriptionRepository;
  let platform: InMemoryBillingPlatformPort;
  let useCase: ListOperatorAccountsUseCase;

  beforeEach(() => {
    subscriptions = new InMemorySubscriptionRepository();
    platform = new InMemoryBillingPlatformPort();
    useCase = new ListOperatorAccountsUseCase(
      subscriptions,
      new InMemoryChargeRepository(),
      platform,
      new FixedClock(NOW),
    );
  });

  it('adds the tenant name and slug to each billing row with ONE Platform read for the page', async () => {
    const first = new SubscriptionBuilder().withStatus('ACTIVE').build();
    const second = new SubscriptionBuilder().withStatus('PAST_DUE').build();
    await subscriptions.save(first);
    await subscriptions.save(second);
    seedTenant(platform, first.tenantId, 'first-wash');
    seedTenant(platform, second.tenantId, 'second-wash');
    platform.setName(first.tenantId, 'First Wash');

    const result = await useCase.execute({ limit: 25, offset: 0 });

    expect(platform.identityReads).toHaveLength(1);
    expect(platform.identityReads[0]).toEqual(
      expect.arrayContaining([first.tenantId, second.tenantId]),
    );
    const byTenant = new Map(result.items.map((item) => [item.tenantId, item]));
    expect(byTenant.get(first.tenantId)).toMatchObject({
      name: 'First Wash',
      slug: 'first-wash',
      status: 'ACTIVE',
    });
    expect(byTenant.get(second.tenantId)).toMatchObject({
      slug: 'second-wash',
      status: 'PAST_DUE',
    });
    expect(result.pagination).toEqual({ limit: 25, offset: 0, total: 2, hasMore: false });
  });

  it('leaves name and slug null for an id Platform does not know instead of failing the page', async () => {
    const orphan = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await subscriptions.save(orphan);

    const result = await useCase.execute({ limit: 25, offset: 0 });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ tenantId: orphan.tenantId, name: null, slug: null });
  });

  it('asks Platform only for the ids of the requested page', async () => {
    for (let i = 0; i < 3; i += 1) {
      const subscription = new SubscriptionBuilder().withStatus('ACTIVE').build();
      await subscriptions.save(subscription);
      seedTenant(platform, subscription.tenantId, `wash-${i}`);
    }

    const page = await useCase.execute({ limit: 2, offset: 0 });

    expect(page.items).toHaveLength(2);
    expect(platform.identityReads[0]).toHaveLength(2);
    expect(page.pagination).toMatchObject({ total: 3, hasMore: true });
  });

  it('narrows the page to one tenant and reads only that tenant from Platform', async () => {
    const wanted = new SubscriptionBuilder().withStatus('ACTIVE').build();
    const other = new SubscriptionBuilder().withStatus('ACTIVE').build();
    await subscriptions.save(wanted);
    await subscriptions.save(other);
    seedTenant(platform, wanted.tenantId, 'wanted');
    seedTenant(platform, other.tenantId, 'other');

    const page = await useCase.execute({ tenantId: wanted.tenantId, limit: 1, offset: 0 });

    expect(page.items.map((item) => item.tenantId)).toEqual([wanted.tenantId]);
    expect(page.pagination.total).toBe(1);
    expect(platform.identityReads[0]).toEqual([wanted.tenantId]);
  });

  it('NEGATIVE: a tenant with no subscription answers an empty page, not another tenant', async () => {
    await subscriptions.save(new SubscriptionBuilder().withStatus('ACTIVE').build());

    const page = await useCase.execute({
      tenantId: '00000000-0000-4000-8000-000000000999',
      limit: 1,
      offset: 0,
    });

    expect(page.items).toEqual([]);
    expect(page.pagination.total).toBe(0);
  });
});
