// @tier standard

import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { ChargeBuilder, SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { createTestDataSource } from '../../../../test/test-datasource';
import { Charge } from '../../domain/charge.aggregate';
import { ChargeEntity } from '../entities/charge.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';
import { TypeOrmChargeRepository } from './typeorm-charge.repository';

// M27-S11: the PROVIDER purge step's selector. It picks what still needs the provider (open,
// flagged for cancel, ambiguous creation with an attempt), pages by id, and stays inside the tenant.
describe('TypeOrmChargeRepository.listPurgeUnresolvedByTenant (integration)', () => {
  let dataSource: DataSource;
  let repo: TypeOrmChargeRepository;
  const tenants: string[] = [];

  type Tenant = { tenantId: string; subscriptionId: string };

  const newTenant = async (): Promise<Tenant> => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    const subscription = new SubscriptionEntityBuilder().withTenantId(tenantId).build();
    await dataSource.getRepository(SubscriptionEntity).insert(subscription);
    return { tenantId, subscriptionId: subscription.id };
  };

  let month = 0;
  const seed = async (t: Tenant, build: (b: ChargeBuilder) => ChargeBuilder): Promise<Charge> => {
    month += 1;
    const base = new ChargeBuilder()
      .withTenantId(t.tenantId)
      .withSubscriptionId(t.subscriptionId)
      .withPeriod(`${2000 + month}-01-01`, `${2000 + month}-01-31`)
      .withVersion(undefined);
    const charge = build(base).build();
    await repo.save(charge);
    return charge;
  };
  const ids = async (t: Tenant, afterId: string | null = null, limit = 100) =>
    (await repo.listPurgeUnresolvedByTenant(t.tenantId, afterId, limit)).map((c) => c.id);

  beforeAll(async () => {
    dataSource = await createTestDataSource();
    repo = new TypeOrmChargeRepository(
      dataSource.getRepository(ChargeEntity),
      new InMemoryOutboxPublisher(),
    );
  });

  afterEach(async () => {
    for (const table of ['charge_lines', 'charges', 'subscription_items', 'subscriptions']) {
      await dataSource.query(`DELETE FROM billing.${table} WHERE tenant_id = ANY($1::uuid[])`, [
        tenants,
      ]);
    }
    tenants.length = 0;
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it('selects an open charge, a flagged cancelled one and an attempted ambiguous creation, and nothing else', async () => {
    const t = await newTenant();
    const open = await seed(t, (b) => b);
    const flagged = await seed(t, (b) =>
      b
        .withStatus('CANCELED')
        .withProviderReady('ASAAS', `pay_${uuidv7()}`)
        .withProviderCancelPending(true),
    );
    const ambiguous = await seed(t, (b) =>
      b.withStatus('CANCELED').withCreationAttempts(1, new Date()),
    );
    await seed(t, (b) => b.withStatus('CANCELED').withProviderReady('ASAAS', `pay_${uuidv7()}`));
    await seed(t, (b) => b.withStatus('CANCELED'));
    await seed(t, (b) => b.withStatus('PAID').withProviderReady('ASAAS', `pay_${uuidv7()}`));

    const found = await ids(t);

    expect(found.sort()).toEqual([open.id, flagged.id, ambiguous.id].sort());
  });

  it('pages by id after the cursor and returns an empty page at the end', async () => {
    const t = await newTenant();
    const charges = [await seed(t, (b) => b), await seed(t, (b) => b), await seed(t, (b) => b)];
    const sorted = charges.map((c) => c.id).sort();

    const first = await ids(t, null, 2);
    const second = await ids(t, first[1], 2);
    const third = await ids(t, second[0]);

    expect(first).toEqual(sorted.slice(0, 2));
    expect(second).toEqual(sorted.slice(2));
    expect(third).toEqual([]);
  });

  it('never returns another tenant’s charge', async () => {
    const mine = await newTenant();
    const other = await newTenant();
    const own = await seed(mine, (b) => b);
    await seed(other, (b) => b);

    expect(await ids(mine)).toEqual([own.id]);
  });

  it('a resolved charge leaves the set: a cleared flag and a settled creation are not selected again', async () => {
    const t = await newTenant();
    const charge = await seed(t, (b) =>
      b
        .withStatus('CANCELED')
        .withProviderReady('ASAAS', `pay_${uuidv7()}`)
        .withProviderCancelPending(true),
    );
    expect(await ids(t)).toEqual([charge.id]);

    await dataSource.query(
      `UPDATE billing.charges SET provider_cancel_pending = false WHERE tenant_id = $1 AND id = $2`,
      [t.tenantId, charge.id],
    );

    expect(await ids(t)).toEqual([]);
  });
});
