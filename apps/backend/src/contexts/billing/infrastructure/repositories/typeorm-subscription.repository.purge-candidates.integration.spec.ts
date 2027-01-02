// @tier critical

import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { createTestDataSource } from '../../../../test/test-datasource';
import { explainPlan } from '../../../../test/utils/explain-plan';
import { SubscriptionEntity } from '../entities/subscription.entity';
import { TypeOrmSubscriptionRepository } from './typeorm-subscription.repository';
import { buildPurgeCandidatesQuery } from './typeorm-subscription.sweep-queries';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const NOW = new Date('2026-12-10T12:00:00Z');
const ago = (ms: number): Date => new Date(NOW.getTime() - ms);

describe('TypeOrmSubscriptionRepository.findPurgeCandidatesForJob (integration, UC-132)', () => {
  let dataSource: DataSource;
  let repo: TypeOrmSubscriptionRepository;
  const tenants: string[] = [];

  const seed = async (
    configure: (builder: SubscriptionEntityBuilder) => SubscriptionEntityBuilder,
  ): Promise<string> => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    await dataSource
      .getRepository(SubscriptionEntity)
      .insert(configure(new SubscriptionEntityBuilder().withTenantId(tenantId)).build());
    return tenantId;
  };
  // Other suites' rows share the table, so every assertion looks at this spec's own tenants only.
  const mine = (refs: { tenantId: string }[]): string[] =>
    refs.map((ref) => ref.tenantId).filter((id) => tenants.includes(id));
  const select = async (): Promise<string[]> =>
    mine(await repo.findPurgeCandidatesForJob(NOW, 1000));

  beforeAll(async () => {
    dataSource = await createTestDataSource();
    repo = new TypeOrmSubscriptionRepository(
      dataSource.getRepository(SubscriptionEntity),
      new InMemoryOutboxPublisher(),
    );
  });

  afterEach(async () => {
    await dataSource.query(
      `DELETE FROM "billing"."subscriptions" WHERE "tenant_id" = ANY($1::uuid[])`,
      [tenants],
    );
    tenants.length = 0;
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it('selects_a_never_paid_tenant_exactly_83_days_after_its_suspension_and_not_a_second_earlier', async () => {
    const due = await seed((b) => b.withSuspension('NON_PAYMENT', ago(83 * DAY_MS)));
    await seed((b) => b.withSuspension('NON_PAYMENT', ago(83 * DAY_MS - 1000)));

    expect(await select()).toEqual([due]);
  });

  it('selects_a_tenant_that_ever_paid_from_173_days', async () => {
    const due = await seed((b) =>
      b.withSuspension('NON_PAYMENT', ago(173 * DAY_MS)).withHasEverPaid(true),
    );
    await seed((b) => b.withSuspension('NON_PAYMENT', ago(172 * DAY_MS)).withHasEverPaid(true));

    expect(await select()).toEqual([due]);
  });

  it('selects_a_discarded_tenant_at_exactly_24_hours_and_not_at_23h59', async () => {
    const due = await seed((b) => b.withSuspension('SELF_DISCARD', ago(24 * HOUR_MS)));
    await seed((b) => b.withSuspension('SELF_DISCARD', ago(24 * HOUR_MS - 60_000)));

    expect(await select()).toEqual([due]);
  });

  it('never_selects_an_exempt_tenant_a_tenant_with_a_purge_requested_or_one_that_is_not_suspended', async () => {
    const old = ago(400 * DAY_MS);
    const eligible = await seed((b) => b.withSuspension('NON_PAYMENT', old));
    await seed((b) => b.withSuspension('NON_PAYMENT', old).withExempt(true));
    await seed((b) => b.withSuspension('NON_PAYMENT', old).withPurgeRequestedAt(ago(DAY_MS)));
    await seed((b) => b.withStatus('ACTIVE'));

    expect(await select()).toEqual([eligible]);
  });

  it('keeps_a_warned_tenant_that_must_still_wait_selected_so_the_sweep_reads_it_again_each_day', async () => {
    const waiting = await seed((b) =>
      b.withSuspension('NON_PAYMENT', ago(90 * DAY_MS)).withPurgeWarnedAt(ago(DAY_MS)),
    );

    expect(await select()).toEqual([waiting]);
  });

  it('pages_by_keyset_on_suspended_at_then_tenant_id_so_no_row_is_skipped_or_repeated', async () => {
    const seeded = [] as string[];
    for (let day = 0; day < 5; day += 1) {
      seeded.push(await seed((b) => b.withSuspension('NON_PAYMENT', ago((200 + day) * DAY_MS))));
    }
    const collected: string[] = [];
    let after: Awaited<ReturnType<typeof repo.findPurgeCandidatesForJob>>[number] | undefined;
    for (;;) {
      const page = await repo.findPurgeCandidatesForJob(NOW, 2, after);
      collected.push(...mine(page));
      if (page.length < 2) break;
      after = page.at(-1);
    }

    // Oldest suspension first: the most recently seeded tenant (200 + 4 days) leads.
    expect(collected.filter((id) => seeded.includes(id))).toEqual([...seeded].reverse());
  });

  it('is_served_by_the_standalone_partial_index_on_suspended_at_not_a_sequential_scan', async () => {
    await seed((b) => b.withSuspension('NON_PAYMENT', ago(200 * DAY_MS)));
    const [sql, parameters] = buildPurgeCandidatesQuery(
      dataSource.getRepository(SubscriptionEntity),
      NOW,
      500,
    ).getQueryAndParameters();

    const plan = await explainPlan(dataSource, sql, parameters, {
      onlyIndex: { table: 'billing.subscriptions', keep: 'IDX_billing_subscriptions_suspended_at' },
    });

    expect(plan).toUseIndex('IDX_billing_subscriptions_suspended_at');
    expect(plan).toHaveNoSeqScan();
  });
});
