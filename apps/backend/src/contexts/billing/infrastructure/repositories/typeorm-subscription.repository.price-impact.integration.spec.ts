// @tier standard

import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  SubscriptionEntityBuilder,
  SubscriptionItemEntityBuilder,
} from '../../../../test/builders/billing';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { createTestDataSource } from '../../../../test/test-datasource';
import { SubscriptionItemEntity } from '../entities/subscription-item.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';
import { TypeOrmSubscriptionRepository } from './typeorm-subscription.repository';

// The operator price-change reads (M26-S38, UC-112): which tenants a change reaches and which
// prices are still held. Every scenario seeds its own tenants and filters the answer to them, so
// rows another spec left in the shared database never matter.
describe('TypeOrmSubscriptionRepository price-impact reads (integration)', () => {
  let ds: DataSource;
  let repo: TypeOrmSubscriptionRepository;
  const tenants: string[] = [];

  const seed = async (
    configure: (b: SubscriptionEntityBuilder) => SubscriptionEntityBuilder = (b) => b,
    featureKey = 'HOTSITE',
    endsAt: Date | null = null,
  ): Promise<string> => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    const subscription = configure(new SubscriptionEntityBuilder().withTenantId(tenantId)).build();
    await ds.getRepository(SubscriptionEntity).insert(subscription);
    await ds
      .getRepository(SubscriptionItemEntity)
      .insert(
        new SubscriptionItemEntityBuilder()
          .withTenantId(tenantId)
          .withSubscriptionId(subscription.id)
          .withFeatureKey(featureKey)
          .withEndsAt(endsAt)
          .build(),
      );
    return tenantId;
  };

  const key = [{ featureKey: 'HOTSITE' as const, tier: 'STANDARD' as const }];
  const mine = (ids: string[]) => ids.filter((id) => tenants.includes(id));

  beforeAll(async () => {
    ds = await createTestDataSource();
    repo = new TypeOrmSubscriptionRepository(
      ds.getRepository(SubscriptionEntity),
      new InMemoryOutboxPublisher(),
    );
  });

  afterEach(async () => {
    await ds.query(
      `DELETE FROM "billing"."subscription_items" WHERE "tenant_id" = ANY($1::uuid[])`,
      [tenants],
    );
    await ds.query(`DELETE FROM "billing"."subscriptions" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenants,
    ]);
    tenants.length = 0;
  });

  afterAll(async () => {
    await ds.destroy();
  });

  it('reaches TRIALING, ACTIVE and PAST_DUE tenants of the country with an open item for a changed price', async () => {
    const trial = await seed((b) => b.withStatus('TRIALING'));
    const active = await seed((b) => b.withStatus('ACTIVE'));
    const pastDue = await seed((b) => b.withStatus('PAST_DUE').withPastDueSince(new Date()));
    await seed((b) => b.withStatus('SUSPENDED').withSuspension('OPERATOR', new Date()));
    await seed((b) => b.withCountryCode('US').withCurrency('USD'));
    await seed((b) => b, 'BOOKING');
    await seed((b) => b, 'HOTSITE', new Date(Date.now() + 5 * 86_400_000));
    const exempt = await seed();
    await ds.query(`UPDATE "billing"."subscriptions" SET "exempt" = true WHERE "tenant_id" = $1`, [
      exempt,
    ]);

    const page = await repo.listAffectedByPriceChange({ countryCode: 'BR', keys: key, limit: 500 });

    expect(mine(page.map((s) => s.tenantId)).sort()).toEqual([trial, active, pastDue].sort());
  });

  it('leaves a purge-requested tenant out of the reach and of the used prices, keeping its unmarked twin (M27-S03)', async () => {
    const twin = await seed((b) => b.withStatus('ACTIVE'));
    const purged = await seed((b) => b.withStatus('ACTIVE').withPurgeRequestedAt(new Date()));

    const page = await repo.listAffectedByPriceChange({ countryCode: 'BR', keys: key, limit: 500 });
    const ids = mine(page.map((s) => s.tenantId));

    expect(ids).toContain(twin);
    expect(ids).not.toContain(purged);
  });

  it('a price held only by a purge-requested tenant is no longer used, and is again once unmarked (M27-S03)', async () => {
    // Mexico is no other spec's country, so the marked tenant is the only holder of its prices.
    await seed((b) => b.withCountryCode('MX').withCurrency('MXN').withPurgeRequestedAt(new Date()));

    expect(await repo.listUsedPriceKeys('MX')).toEqual([]);

    await ds.query(
      `UPDATE "billing"."subscriptions" SET "purge_requested_at" = NULL WHERE "tenant_id" = ANY($1::uuid[])`,
      [tenants],
    );
    expect(await repo.listUsedPriceKeys('MX')).toEqual([
      { featureKey: 'HOTSITE', tier: 'STANDARD' },
    ]);
  });

  it('pages by keyset on the tenant id without skipping or repeating one', async () => {
    const seeded: string[] = [];
    for (let i = 0; i < 7; i++) seeded.push(await seed());

    const seen: string[] = [];
    let after: string | undefined;
    for (let pages = 0; pages < 1000; pages++) {
      const page = await repo.listAffectedByPriceChange({
        countryCode: 'BR',
        keys: key,
        afterTenantId: after,
        limit: 3,
      });
      seen.push(...page.map((s) => s.tenantId));
      if (page.length < 3) break;
      after = page[page.length - 1]!.tenantId;
    }

    expect(mine(seen).sort()).toEqual([...seeded].sort());
    expect(new Set(seen).size).toBe(seen.length);
    expect([...seen]).toEqual([...seen].sort());
  });

  it('answers an empty page for no keys', async () => {
    await seed();

    expect(
      await repo.listAffectedByPriceChange({ countryCode: 'BR', keys: [], limit: 10 }),
    ).toEqual([]);
  });

  it('lists a price as used even by a suspended subscription, so a hidden price keeps being adjusted for it', async () => {
    await seed((b) => b.withStatus('SUSPENDED').withSuspension('OPERATOR', new Date()), 'LOYALTY');

    const used = await repo.listUsedPriceKeys('BR');

    expect(used).toContainEqual({ featureKey: 'LOYALTY', tier: 'STANDARD' });
  });
});
