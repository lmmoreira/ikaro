// @tier critical

import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { ChargeBuilder, SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { createTestDataSource } from '../../../../test/test-datasource';
import { Charge } from '../../domain/charge.aggregate';
import { ChargeEntity } from '../entities/charge.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';
import { TypeOrmChargeRepository } from './typeorm-charge.repository';

// M27-S03b: every cross-tenant charge job selector leaves out a tenant whose purge was requested,
// and only that tenant: the exclusion is per tenant, inside the selection (so a keyset page cannot
// be starved by it).

describe('TypeOrmChargeRepository job selectors and a purge request (integration)', () => {
  let dataSource: DataSource;
  let repo: TypeOrmChargeRepository;
  const tenants: string[] = [];

  type Tenant = { tenantId: string; subscriptionId: string };
  type Ref = { tenantId: string; id: string };
  type Case = {
    name: string;
    shape: (b: ChargeBuilder) => ChargeBuilder;
    trial?: boolean;
    select: () => Promise<Ref[]>;
  };

  const ago = (minutes: number): Date => new Date(Date.now() - minutes * 60_000);
  const WIDE = '2099-12-31';

  const newTenant = async (trial = false): Promise<Tenant> => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    const builder = new SubscriptionEntityBuilder().withTenantId(tenantId);
    const subscription = builder.build();
    await dataSource.getRepository(SubscriptionEntity).insert(subscription);
    if (trial) {
      await dataSource
        .getRepository(SubscriptionEntity)
        .update(
          { tenantId },
          { status: 'TRIALING', trialEndsAt: new Date('2026-03-10T12:00:00Z') },
        );
    }
    return { tenantId, subscriptionId: subscription.id };
  };

  const seed = async (t: Tenant, build: (b: ChargeBuilder) => ChargeBuilder): Promise<Charge> => {
    const charge = build(
      new ChargeBuilder().withTenantId(t.tenantId).withSubscriptionId(t.subscriptionId),
    )
      .withVersion(undefined)
      .build();
    await repo.save(charge);
    return charge;
  };

  const markPurge = (tenantId: string, at: Date | null): Promise<unknown> =>
    dataSource.query(
      `UPDATE billing.subscriptions SET purge_requested_at = $2 WHERE tenant_id = $1`,
      [tenantId, at],
    );

  // One charge shaped for each selector, and the selector call that must return it.
  const cases: Case[] = [
    {
      name: 'listPendingCreationForJob',
      shape: (b) => b,
      select: () => repo.listPendingCreationForJob(new Date(), 100_000),
    },
    {
      name: 'listAmbiguousCreationForJob',
      shape: (b) => b.withStatus('CANCELED').withCreationAttempts(1, ago(120)),
      select: () => repo.listAmbiguousCreationForJob(ago(30), 100_000),
    },
    {
      name: 'listOverdueCandidatesForJob',
      shape: (b) => b.withProviderReady('ASAAS', `pay_${uuidv7()}`).withDueDate('2026-03-05'),
      select: () => repo.listOverdueCandidatesForJob(WIDE, 100_000),
    },
    {
      name: 'listOpenDueForJob',
      shape: (b) => b.withDueDate('2026-03-05'),
      select: () => repo.listOpenDueForJob(WIDE, 100_000),
    },
    {
      name: 'listOpenDueBetweenForJob',
      shape: (b) => b.withDueDate('2026-03-05'),
      select: () => repo.listOpenDueBetweenForJob('2026-03-01', '2026-03-31', 100_000),
    },
    {
      name: 'listOpenForJob',
      shape: (b) => b.withDueDate('2026-03-05'),
      select: () => repo.listOpenForJob(100_000),
    },
    {
      name: 'listOpenRecoveryForJob',
      shape: (b) => b.asRecovery().withDueDate('2026-03-05'),
      select: () => repo.listOpenRecoveryForJob(100_000),
    },
    {
      name: 'listOpenTrialChargesForJob',
      trial: true,
      shape: (b) => b.withDueDate('2026-03-10'),
      select: () => repo.listOpenTrialChargesForJob(new Date('2026-03-20T00:00:00Z'), 100_000),
    },
    {
      name: 'listRecentlyPaidForJob',
      shape: (b) => b.withStatus('PAID').withPaid('CARD', new Date('2026-03-01T12:00:00Z')),
      select: () => repo.listRecentlyPaidForJob(new Date('2026-02-01T00:00:00Z'), 100_000),
    },
    {
      name: 'listProviderCancelPendingForJob',
      shape: (b) =>
        b
          .withStatus('CANCELED')
          .withProviderReady('ASAAS', `pay_${uuidv7()}`)
          .withProviderCancelPending(),
      select: () => repo.listProviderCancelPendingForJob(100_000),
    },
  ];

  beforeAll(async () => {
    dataSource = await createTestDataSource();
    repo = new TypeOrmChargeRepository(
      dataSource.getRepository(ChargeEntity),
      new InMemoryOutboxPublisher(),
    );
  });

  afterEach(async () => {
    if (tenants.length > 0) {
      for (const table of ['charge_lines', 'charges', 'subscription_items', 'subscriptions']) {
        await dataSource.query(`DELETE FROM billing.${table} WHERE tenant_id = ANY($1::uuid[])`, [
          tenants,
        ]);
      }
      tenants.length = 0;
    }
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it.each(cases)(
    '$name excludes a purge-requested tenant, includes its unmarked twin and includes the tenant again once the column is NULL',
    async ({ shape, trial, select }) => {
      const marked = await newTenant(trial);
      const twin = await newTenant(trial);
      const markedCharge = await seed(marked, shape);
      const twinCharge = await seed(twin, shape);
      await markPurge(marked.tenantId, new Date());

      const during = (await select()).map((r) => r.id);

      expect(during).toContain(twinCharge.id);
      expect(during).not.toContain(markedCharge.id);

      await markPurge(marked.tenantId, null);

      expect((await select()).map((r) => r.id)).toContain(markedCharge.id);
    },
  );

  it('a purge on tenant A never hides tenant B: every selector still returns B for its own shape', async () => {
    const a = await newTenant();
    await markPurge(a.tenantId, new Date());
    for (const c of cases) {
      const b = await newTenant(c.trial);
      const charge = await seed(b, c.shape);

      expect((await c.select()).map((r) => r.id)).toContain(charge.id);
    }
  });

  it('a keyset page over marked and unmarked tenants returns every unmarked row and no marked one (no starvation)', async () => {
    const marked = await newTenant();
    await markPurge(marked.tenantId, new Date());
    const unmarked = await newTenant();
    // The marked tenant's rows sort first by due date, so a head-only LIMIT that filtered after the
    // selection would return only them and starve the rest.
    for (let i = 1; i <= 4; i += 1) {
      await seed(marked, (b) =>
        b.withPeriod(`2026-0${i}-01`, `2026-0${i}-28`).withDueDate(`2026-0${i}-05`),
      );
    }
    const wanted: string[] = [];
    for (let i = 1; i <= 3; i += 1) {
      const c = await seed(unmarked, (b) =>
        b.withPeriod(`2027-0${i}-01`, `2027-0${i}-28`).withDueDate(`2027-0${i}-05`),
      );
      wanted.push(c.id);
    }

    const seen: string[] = [];
    let after: Awaited<ReturnType<typeof repo.listOpenForJob>>[number] | undefined;
    for (;;) {
      const page = await repo.listOpenForJob(2, after);
      if (page.length === 0) break;
      seen.push(...page.map((r) => r.id));
      after = page.at(-1);
    }

    expect(seen.filter((id) => wanted.includes(id))).toEqual(wanted);
    const markedIds = (await repo.findOpenByTenant(marked.tenantId)).map((c) => c.id);
    expect(seen.filter((id) => markedIds.includes(id))).toEqual([]);
  });

  describe('the creation claim', () => {
    it('claim_for_provider_creation_ignores_the_purge_marker: the claim is eligibility and lease only', async () => {
      const t = await newTenant();
      const charge = await seed(t, (b) => b);
      await markPurge(t.tenantId, new Date());

      expect(await repo.claimForProviderCreation(t.tenantId, charge.id, new Date())).toBe(true);

      const [row] = await dataSource.query<{ provider_creation_attempts: number }[]>(
        `SELECT provider_creation_attempts FROM billing.charges WHERE id = $1`,
        [charge.id],
      );
      expect(row.provider_creation_attempts).toBe(1);
    });

    it('still claims for an unmarked tenant beside a marked one', async () => {
      const marked = await newTenant();
      const unmarked = await newTenant();
      await markPurge(marked.tenantId, new Date());
      const charge = await seed(unmarked, (b) => b);

      expect(await repo.claimForProviderCreation(unmarked.tenantId, charge.id, new Date())).toBe(
        true,
      );
    });
  });
});
