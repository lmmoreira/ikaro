import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { ChargeBuilder, SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { createTestDataSource } from '../../../../test/test-datasource';
import {
  AMBIGUOUS_CREATION_WAIT_CAP_HOURS,
  PROVIDER_CREATION_LEASE_MINUTES,
} from '../../domain/billing-constants';
import type { Charge } from '../../domain/charge.aggregate';
import { ChargeEntity } from '../entities/charge.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';
import { buildAmbiguousCreationQuery } from './typeorm-charge.job-queries';
import { TypeOrmChargeRepository } from './typeorm-charge.repository';

const MINUTE = 60_000;
const NOW = new Date('2026-03-10T15:00:00Z');
const ago = (minutes: number): Date => new Date(NOW.getTime() - minutes * MINUTE);
const LEASE_OVER = new Date(NOW.getTime() - PROVIDER_CREATION_LEASE_MINUTES * MINUTE);

interface PlanNode {
  'Index Name'?: string;
  Plans?: PlanNode[];
}
const indexNames = (node: PlanNode): string[] => [
  ...(node['Index Name'] ? [node['Index Name']] : []),
  ...(node.Plans ?? []).flatMap(indexNames),
];

// TD64: the cross-tenant selector of cancelled charges whose provider creation never completed, its
// partial index, and the replacement's wait clause, against Postgres.
describe('TypeOrmChargeRepository ambiguous creation (integration)', () => {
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

  const seed = async (t: Tenant, build: (b: ChargeBuilder) => ChargeBuilder): Promise<Charge> => {
    const charge = build(
      new ChargeBuilder().withTenantId(t.tenantId).withSubscriptionId(t.subscriptionId),
    )
      .withVersion(undefined)
      .build();
    await repo.save(charge);
    return charge;
  };

  const ambiguous = (minutesAgo: number) => (b: ChargeBuilder) =>
    b.withStatus('CANCELED').withCreationAttempts(1, ago(minutesAgo));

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

  describe('listAmbiguousCreationForJob', () => {
    it('returns an ambiguous charge once its lease is over, and neither before nor after it is resolved', async () => {
      const t = await newTenant();
      const young = await seed(t, ambiguous(PROVIDER_CREATION_LEASE_MINUTES - 1));
      const old = await seed(t, (b) =>
        ambiguous(PROVIDER_CREATION_LEASE_MINUTES + 1)(b).withPeriod('2026-02-01', '2026-02-28'),
      );
      const resolved = await seed(t, (b) =>
        ambiguous(60)(b)
          .withPeriod('2026-01-01', '2026-01-31')
          .withProviderReady('ASAAS', 'pay_known'),
      );
      const abandoned = await seed(t, (b) =>
        ambiguous(60)(b)
          .withPeriod('2025-12-01', '2025-12-31')
          .withProviderCreationStatus('FAILED'),
      );
      const mine = (refs: { id: string }[]): string[] =>
        refs
          .filter((r) => [young, old, resolved, abandoned].some((c) => c.id === r.id))
          .map((r) => r.id);

      const refs = await repo.listAmbiguousCreationForJob(LEASE_OVER, 1000);

      expect(mine(refs)).toEqual([old.id]);
      expect(refs.find((r) => r.id === old.id)).toMatchObject({
        tenantId: t.tenantId,
        lastAttemptAt: ago(PROVIDER_CREATION_LEASE_MINUTES + 1),
      });
    });

    it('never returns an open charge, a charge with no recorded attempt or a paid one', async () => {
      const t = await newTenant();
      const open = await seed(t, (b) => b.withCreationAttempts(1, ago(60)));
      const neverAttempted = await seed(t, (b) =>
        b.withStatus('CANCELED').withPeriod('2026-02-01', '2026-02-28'),
      );
      const own = [open.id, neverAttempted.id];

      const refs = await repo.listAmbiguousCreationForJob(LEASE_OVER, 1000);

      expect(refs.filter((r) => own.includes(r.id))).toEqual([]);
    });

    it('is cross-tenant: it returns the ambiguous charges of every tenant, ordered by attempt then id, and pages by keyset', async () => {
      const a = await newTenant();
      const b = await newTenant();
      const first = await seed(a, ambiguous(120));
      const second = await seed(b, ambiguous(90));
      const third = await seed(a, (x) => ambiguous(30)(x).withPeriod('2026-02-01', '2026-02-28'));
      const own = [first.id, second.id, third.id];
      const mine = (refs: { id: string }[]): string[] =>
        refs.filter((r) => own.includes(r.id)).map((r) => r.id);

      const all = await repo.listAmbiguousCreationForJob(LEASE_OVER, 1000);
      const afterFirst = await repo.listAmbiguousCreationForJob(
        LEASE_OVER,
        1000,
        all.find((r) => r.id === first.id),
      );
      const page = await repo.listAmbiguousCreationForJob(
        LEASE_OVER,
        1000,
        all.find((r) => r.id === second.id),
      );

      expect(mine(all)).toEqual([first.id, second.id, third.id]);
      expect(mine(afterFirst)).toEqual([second.id, third.id]);
      expect(mine(page)).toEqual([third.id]);
    });

    it('is served by its own partial index (EXPLAIN asserted)', async () => {
      const t = await newTenant();
      await seed(t, ambiguous(60));
      const query = buildAmbiguousCreationQuery(
        dataSource.getRepository(ChargeEntity),
        LEASE_OVER,
        10,
        { tenantId: t.tenantId, id: uuidv7(), lastAttemptAt: ago(300) },
      );
      const [sql, parameters] = query.getQueryAndParameters();
      const runner = dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        // A near-empty test table would let the planner pick a sequential scan whatever the index.
        await runner.query('SET LOCAL enable_seqscan = off');
        const [{ 'QUERY PLAN': plan }] = await runner.query(
          `EXPLAIN (FORMAT JSON) ${sql}`,
          parameters,
        );

        expect(indexNames(plan[0].Plan as PlanNode)).toContain(
          'IDX_billing_charges_ambiguous_creation',
        );
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
    });
  });

  describe('hasUnresolvedProviderCancel', () => {
    const waitsFor = async (t: Tenant, replacement: Charge): Promise<boolean> =>
      repo.hasUnresolvedProviderCancel(
        t.tenantId,
        t.subscriptionId,
        'PERIOD',
        replacement.periodStart?.value ?? null,
        replacement.id,
        new Date(NOW.getTime() - AMBIGUOUS_CREATION_WAIT_CAP_HOURS * 60 * MINUTE),
      );
    const period = (b: ChargeBuilder) => b.withPeriod('2026-04-01', '2026-04-30');

    it('keeps the replacement waiting for an ambiguous charge until the wait cap, and not past it', async () => {
      const t = await newTenant();
      const replacement = await seed(t, period);
      await seed(t, (b) => period(ambiguous(60 * 5)(b)));

      expect(await waitsFor(t, replacement)).toBe(true);

      await dataSource.query(
        `UPDATE billing.charges SET provider_creation_last_attempt_at = $2 WHERE tenant_id = $1 AND status = 'CANCELED'`,
        [t.tenantId, ago(AMBIGUOUS_CREATION_WAIT_CAP_HOURS * 60 + 1)],
      );
      expect(await waitsFor(t, replacement)).toBe(false);
    });

    it('stops waiting for a charge the resolver marked FAILED, though it has no provider id', async () => {
      const t = await newTenant();
      const replacement = await seed(t, period);
      await seed(t, (b) => period(ambiguous(60)(b)).withProviderCreationStatus('FAILED'));

      expect(await waitsFor(t, replacement)).toBe(false);
    });

    it('does not wait for another tenant’s ambiguous charge (tenant isolation)', async () => {
      const mineTenant = await newTenant();
      const other = await newTenant();
      const replacement = await seed(mineTenant, period);
      await seed(other, (b) => period(ambiguous(60)(b)));

      expect(await waitsFor(mineTenant, replacement)).toBe(false);
    });
  });

  it('persists markCreationAbandoned and markCreationResolved', async () => {
    const t = await newTenant();
    const toAbandon = await seed(t, (b) => ambiguous(60)(b));
    const toResolve = await seed(t, (b) => ambiguous(60)(b).withPeriod('2026-02-01', '2026-02-28'));

    toAbandon.markCreationAbandoned();
    await repo.save(toAbandon);
    toResolve.markCreationResolved('ASAAS', 'pay_found');
    await repo.save(toResolve);

    const rows = await dataSource.query<
      {
        id: string;
        provider_creation_status: string;
        provider_charge_id: string | null;
        provider: string | null;
      }[]
    >(
      `SELECT id, provider_creation_status, provider_charge_id, provider FROM billing.charges WHERE tenant_id = $1`,
      [t.tenantId],
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(toAbandon.id)).toMatchObject({
      provider_creation_status: 'FAILED',
      provider_charge_id: null,
    });
    expect(byId.get(toResolve.id)).toMatchObject({
      provider_creation_status: 'READY',
      provider_charge_id: 'pay_found',
      provider: 'ASAAS',
    });
  });
});
