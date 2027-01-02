// @tier standard

import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  ChargeBuilder,
  ProviderEventBuilder,
  SubscriptionEntityBuilder,
} from '../../../../test/builders/billing';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { createTestDataSource } from '../../../../test/test-datasource';
import { explainPlan } from '../../../../test/utils/explain-plan';
import { ChargeEntity } from '../entities/charge.entity';
import { ProviderEventEntity } from '../entities/provider-event.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';
import { READ_KPI_SQL, TypeOrmBillingKpiRepository } from './typeorm-billing-kpi.repository';
import { TypeOrmChargeRepository } from './typeorm-charge.repository';
import { TypeOrmProviderEventRepository } from './typeorm-provider-event.repository';

const DAY_MS = 24 * 60 * 60 * 1000;
// The trailing window starts in 2099, so only this spec's own events and suspensions fall inside it.
// The two counts with no window of their own (active subscriptions, stale charges) are asserted as
// deltas against a reading taken before the seed, because other suites' rows share the tables.
const SINCE = new Date('2099-01-01T00:00:00.000Z');
const IN_WINDOW = new Date('2099-01-10T12:00:00.000Z');
const BEFORE_WINDOW = new Date('2098-12-01T12:00:00.000Z');

describe('TypeOrmBillingKpiRepository (integration)', () => {
  let dataSource: DataSource;
  let kpiRepository: TypeOrmBillingKpiRepository;
  let charges: TypeOrmChargeRepository;
  let events: TypeOrmProviderEventRepository;
  const tenants: string[] = [];
  // Every charge created now is older than this cutoff: the "older than 24 h" test is the cutoff.
  const tomorrow = () => new Date(Date.now() + DAY_MS);
  const yesterday = () => new Date(Date.now() - DAY_MS);
  const read = (staleBefore: Date) => kpiRepository.read({ since: SINCE, staleBefore });

  type Tenant = { tenantId: string; subscriptionId: string };

  const subscribe = async (
    configure: (builder: SubscriptionEntityBuilder) => SubscriptionEntityBuilder,
  ): Promise<Tenant> => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    const subscription = configure(new SubscriptionEntityBuilder().withTenantId(tenantId)).build();
    await dataSource.getRepository(SubscriptionEntity).insert(subscription);
    return { tenantId, subscriptionId: subscription.id };
  };

  // The default period is applied before the fixture callback: `withPeriod()` sets the kind to
  // `PERIOD`, so applying it after would undo a callback's `asRecovery()` (a recovery has no period).
  let period = 0;
  const charge = async (t: Tenant, build: (b: ChargeBuilder) => ChargeBuilder): Promise<void> => {
    period += 1;
    const month = String(period).padStart(2, '0');
    const base = new ChargeBuilder()
      .withTenantId(t.tenantId)
      .withSubscriptionId(t.subscriptionId)
      .withPeriod(`2098-${month}-01`, `2098-${month}-28`);
    await charges.save(build(base).withVersion(undefined).build());
  };

  const event = (t: Tenant, receivedAt: Date, processingMs: number) =>
    events.insertIfAbsent(
      new ProviderEventBuilder()
        .withTenantId(t.tenantId)
        .withReceivedAt(receivedAt)
        .withProcessedAt(new Date(receivedAt.getTime() + processingMs))
        .build(),
    );

  beforeAll(async () => {
    dataSource = await createTestDataSource();
    kpiRepository = new TypeOrmBillingKpiRepository(dataSource.getRepository(ChargeEntity));
    charges = new TypeOrmChargeRepository(
      dataSource.getRepository(ChargeEntity),
      new InMemoryOutboxPublisher(),
    );
    events = new TypeOrmProviderEventRepository(dataSource.getRepository(ProviderEventEntity));
  });

  afterEach(async () => {
    if (tenants.length > 0) {
      await dataSource.query(
        `DELETE FROM billing.provider_events WHERE tenant_id = ANY($1::uuid[])`,
        [tenants],
      );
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

  it('counts the active subscriptions: ACTIVE and PAST_DUE, never TRIALING, SUSPENDED or exempt', async () => {
    const before = await read(yesterday());
    await subscribe((b) => b.withStatus('ACTIVE'));
    await subscribe((b) => b.withStatus('PAST_DUE'));
    await subscribe((b) => b.withStatus('ACTIVE').withExempt(true));
    await subscribe((b) => b.withStatus('TRIALING'));
    await subscribe((b) => b.withStatus('SUSPENDED').withSuspension('NON_PAYMENT', IN_WINDOW));

    const after = await read(yesterday());

    expect(after.activeSubscriptions - before.activeSubscriptions).toBe(2);
  });

  it('counts a NON_PAYMENT suspension from the window on: not an older one, not another reason', async () => {
    await subscribe((b) => b.withStatus('SUSPENDED').withSuspension('NON_PAYMENT', IN_WINDOW));
    await subscribe((b) => b.withStatus('SUSPENDED').withSuspension('NON_PAYMENT', BEFORE_WINDOW));
    await subscribe((b) => b.withStatus('SUSPENDED').withSuspension('OPERATOR', IN_WINDOW));
    await subscribe((b) => b.withStatus('SUSPENDED').withSuspension('PAYMENT_REVERSED', IN_WINDOW));
    // A suspension followed by a reactivation is ACTIVE again, so it is not still suspended.
    await subscribe((b) => b.withStatus('ACTIVE'));

    const reading = await read(yesterday());

    expect(reading.involuntarilySuspended).toBe(1);
  });

  it('reports the webhook count and the p95 processing time over the events of the window only', async () => {
    const tenant = await subscribe((b) => b.withStatus('ACTIVE'));
    await event(tenant, IN_WINDOW, 100);
    await event(tenant, IN_WINDOW, 200);
    await event(tenant, IN_WINDOW, 300);
    await event(tenant, BEFORE_WINDOW, 60_000);

    const reading = await read(yesterday());

    expect(reading.webhookEvents).toBe(3);
    // percentile_cont(0.95) of 100, 200, 300 ms interpolates at position 1.9 → 290.
    expect(reading.webhookProcessingP95Ms).toBeCloseTo(290, 5);
  });

  it('reports no p95 when the window holds no event', async () => {
    const reading = await read(yesterday());

    expect(reading.webhookEvents).toBe(0);
    expect(reading.webhookProcessingP95Ms).toBeNull();
  });

  it('counts the open charges whose provider creation is still PENDING (a held one too), not the settled ones', async () => {
    const tenant = await subscribe((b) => b.withStatus('ACTIVE'));
    const before = await read(tomorrow());
    await charge(tenant, (b) => b.withStatus('PENDING'));
    await charge(tenant, (b) => b.asRecovery().withStatus('PENDING'));
    await charge(tenant, (b) => b.withStatus('OVERDUE'));
    await charge(tenant, (b) => b.withStatus('PENDING').withProviderReady('ASAAS', 'pay_ready'));
    await charge(tenant, (b) => b.withStatus('CANCELED'));
    await charge(tenant, (b) => b.withStatus('PAID'));

    const after = await read(tomorrow());

    expect(after.staleCreations - before.staleCreations).toBe(3);
  });

  it('counts a held RECOVERY charge on its own: it is stored as a RECOVERY and the count rises by one', async () => {
    const tenant = await subscribe((b) =>
      b.withStatus('SUSPENDED').withSuspension('NON_PAYMENT', IN_WINDOW),
    );
    const before = await read(tomorrow());
    await charge(tenant, (b) => b.asRecovery().withStatus('PENDING'));

    const after = await read(tomorrow());

    const kinds: { kind: string; period_start: string | null }[] = await dataSource.query(
      `SELECT kind, period_start FROM billing.charges WHERE tenant_id = $1`,
      [tenant.tenantId],
    );
    expect(kinds).toEqual([{ kind: 'RECOVERY', period_start: null }]);
    expect(after.staleCreations - before.staleCreations).toBe(1);
  });

  it('the 24 h cutoff is the age test: a charge created now is not stale yet', async () => {
    const tenant = await subscribe((b) => b.withStatus('ACTIVE'));
    const before = await read(yesterday());
    await charge(tenant, (b) => b.withStatus('PENDING'));
    await charge(tenant, (b) => b.withStatus('PENDING').withProviderCancelPending());

    const after = await read(yesterday());

    expect(after.staleCreations).toBe(before.staleCreations);
    expect(after.staleProviderCancels).toBe(before.staleProviderCancels);
  });

  it('counts the charges still flagged for a provider cancel', async () => {
    const tenant = await subscribe((b) => b.withStatus('ACTIVE'));
    const before = await read(tomorrow());
    await charge(tenant, (b) => b.withStatus('CANCELED').withProviderCancelPending());
    await charge(tenant, (b) => b.withStatus('CANCELED'));

    const after = await read(tomorrow());

    expect(after.staleProviderCancels - before.staleProviderCancels).toBe(1);
  });

  // The kpiRepository is a cross-tenant read with no `tenant_id`, so each of its six counts must be served
  // by a standalone index and never by a sequential scan (sequential scans are off for the plan, so
  // a count the indexes cannot serve shows up as a `Seq Scan` node). Each table keeps only the indexes
  // the counts are designed around: the statement carries six subqueries, and a competitor that can
  // also serve one (the `(status, past_due_since)` index took the suspended count in CI once) would
  // make the chosen index depend on the statistics another spec or an autovacuum left behind.
  it('plans every count on an index: no sequential scan, each index the story relies on', async () => {
    const plan = await explainPlan(dataSource, READ_KPI_SQL, [SINCE, tomorrow()], {
      onlyIndex: [
        {
          table: 'billing.subscriptions',
          keep: ['IDX_billing_subscriptions_reminders', 'IDX_billing_subscriptions_suspended_at'],
        },
        { table: 'billing.provider_events', keep: 'IDX_billing_provider_events_received_at' },
        {
          table: 'billing.charges',
          keep: ['IDX_billing_charges_creation_retry', 'IDX_billing_charges_cancel_pending'],
        },
      ],
    });

    expect(plan.nodes.filter((node) => node['Node Type'] === 'Seq Scan')).toEqual([]);
    expect(plan.nodes.map((node) => node['Index Name']).filter(Boolean)).toEqual(
      expect.arrayContaining([
        'IDX_billing_subscriptions_reminders',
        'IDX_billing_subscriptions_suspended_at',
        'IDX_billing_provider_events_received_at',
        'IDX_billing_charges_creation_retry',
        'IDX_billing_charges_cancel_pending',
      ]),
    );
  });

  it('counts across tenants: two tenants each contribute their rows (a platform count, no tenant filter)', async () => {
    const before = await read(yesterday());
    await subscribe((b) => b.withStatus('ACTIVE'));
    await subscribe((b) => b.withStatus('ACTIVE'));

    const after = await read(yesterday());

    expect(after.activeSubscriptions - before.activeSubscriptions).toBe(2);
  });
});
