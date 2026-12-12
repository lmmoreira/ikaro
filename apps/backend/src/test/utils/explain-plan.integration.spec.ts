import type { DataSource, QueryRunner } from 'typeorm';
import { createTestDataSource } from '../test-datasource';
import { explainPlan, indexNamesOf } from './explain-plan';

// The tie behind TD73: statistics gathered while the table holds only other statuses make a sort
// of the one `SUSPENDED` row look free, so the status index plus a sort costs the same as the
// partial index that already returns the rows in `suspended_at` order. The tables below are
// temporary (created inside the helper's transaction), so the ANALYZE, which updates `pg_class`
// in place and is not undone by a rollback, never touches a table another spec reads.
const SUSPENDED_IDS = 'SELECT id FROM plan_probe WHERE status = $1 ORDER BY suspended_at ASC';

const staleStatistics =
  (otherRows: number) =>
  async (runner: QueryRunner): Promise<void> => {
    await runner.query(
      `CREATE TEMP TABLE plan_probe (
         id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text NOT NULL,
         past_due_since timestamptz, suspended_at timestamptz)`,
    );
    await runner.query('CREATE INDEX plan_probe_status ON plan_probe (status, past_due_since)');
    await runner.query(
      `CREATE INDEX plan_probe_suspended ON plan_probe (suspended_at) WHERE status = 'SUSPENDED'`,
    );
    await runner.query(
      `INSERT INTO plan_probe (status) SELECT CASE WHEN g % 2 = 0 THEN 'ACTIVE' ELSE 'PAST_DUE' END
         FROM generate_series(1, $1::int) g`,
      [otherRows],
    );
    await runner.query('ANALYZE plan_probe');
    await runner.query(`INSERT INTO plan_probe (status, suspended_at) VALUES ('SUSPENDED', now())`);
  };

// The tie behind the `findTrialEndingForJob` plan failing once in CI (M26-S36, PR #912): a second
// partial index whose predicate the query implies is also a legal bitmap path with no index
// condition at all, and on a near-empty table its cost ties with the index the query is written for.
const TRIAL_WINDOW =
  `SELECT id FROM plan_subscription WHERE status = 'TRIALING' AND NOT exempt ` +
  'AND trial_ends_at BETWEEN $1 AND $2 ORDER BY trial_ends_at, id LIMIT 500';

const subscriptionLikeTable =
  (otherRows: number) =>
  async (runner: QueryRunner): Promise<void> => {
    await runner.query(
      `CREATE TEMP TABLE plan_subscription (
         id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text NOT NULL,
         exempt boolean NOT NULL DEFAULT false, next_due_date date, trial_ends_at timestamptz)`,
    );
    await runner.query(
      `CREATE INDEX plan_subscription_trial ON plan_subscription (trial_ends_at)
         WHERE status = 'TRIALING'`,
    );
    await runner.query(
      `CREATE INDEX plan_subscription_reminders ON plan_subscription (next_due_date)
         WHERE status IN ('TRIALING', 'ACTIVE', 'PAST_DUE') AND NOT exempt`,
    );
    await runner.query(
      'CREATE INDEX plan_subscription_status ON plan_subscription (status, next_due_date)',
    );
    await runner.query(
      `INSERT INTO plan_subscription (status, next_due_date)
         SELECT CASE WHEN g % 2 = 0 THEN 'ACTIVE' ELSE 'PAST_DUE' END, current_date + g
           FROM generate_series(1, $1::int) g`,
      [otherRows],
    );
    await runner.query('ANALYZE plan_subscription');
    await runner.query(
      `INSERT INTO plan_subscription (status, trial_ends_at, next_due_date)
         VALUES ('TRIALING', '2026-03-10T15:00:00Z', current_date)`,
    );
  };

const WINDOW = ['2026-03-08T15:00:00Z', '2026-03-20T15:00:00Z'];

describe('explainPlan', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = await createTestDataSource();
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it.each([5, 50, 500])(
    'uses the partial index with sort off after a stale ANALYZE with %i other rows',
    async (otherRows) => {
      const plan = await explainPlan(dataSource, SUSPENDED_IDS, ['SUSPENDED'], {
        planner: { sort: 'off' },
        prepare: staleStatistics(otherRows),
      });

      expect(plan).toUseIndex('plan_probe_suspended');
    },
  );

  it.each([0, 1, 2])('uses the partial index with %i other rows', async (otherRows) => {
    const plan = await explainPlan(dataSource, SUSPENDED_IDS, ['SUSPENDED'], {
      planner: { sort: 'off' },
      prepare: staleStatistics(otherRows),
    });

    expect(plan).toUseIndex('plan_probe_suspended');
  });

  it('rolls back what prepare created and leaves no setting behind when EXPLAIN fails', async () => {
    await expect(
      explainPlan(dataSource, 'SELECT * FROM table_that_does_not_exist', [], {
        planner: { sort: 'off', indexscan: 'off' },
        prepare: async (runner) => {
          await runner.query('CREATE TABLE explain_plan_probe_leftover (id int)');
        },
      }),
    ).rejects.toThrow();

    const [{ found }] = await dataSource.query<{ found: string | null }[]>(
      `SELECT to_regclass('public.explain_plan_probe_leftover') AS found`,
    );
    expect(found).toBeNull();
    const settings = await dataSource.query<{ name: string; setting: string }[]>(
      `SELECT name, setting FROM pg_settings
        WHERE name IN ('enable_seqscan', 'enable_sort', 'enable_indexscan')`,
    );
    expect(settings.map((row) => row.setting)).toEqual(['on', 'on', 'on']);
  });

  it.each([0, 1, 2, 5, 50, 500])(
    'onlyIndex leaves the planner one legal index whatever statistics %i other rows left',
    async (otherRows) => {
      const plan = await explainPlan(dataSource, TRIAL_WINDOW, WINDOW, {
        onlyIndex: { table: 'plan_subscription', keep: 'plan_subscription_trial' },
        prepare: subscriptionLikeTable(otherRows),
      });

      expect(new Set(indexNamesOf(plan))).toEqual(new Set(['plan_subscription_trial']));
      expect(plan).toHaveNoSeqScan();
    },
  );

  it('onlyIndex keeps the indexes a constraint depends on (the primary key is not dropped)', async () => {
    await expect(
      explainPlan(dataSource, TRIAL_WINDOW, WINDOW, {
        onlyIndex: { table: 'plan_subscription', keep: 'plan_subscription_trial' },
        prepare: subscriptionLikeTable(1),
      }),
    ).resolves.toBeDefined();
  });

  it('onlyIndex drops only inside the transaction', async () => {
    const countIndexes = async (): Promise<number> => {
      const [{ total }] = await dataSource.query<{ total: string }[]>(
        `SELECT count(*) AS total FROM pg_indexes
          WHERE schemaname = 'billing' AND tablename = 'subscriptions'`,
      );
      return Number(total);
    };
    const before = await countIndexes();

    const plan = await explainPlan(
      dataSource,
      `SELECT id FROM billing.subscriptions WHERE status = 'TRIALING' AND trial_ends_at <= now()`,
      [],
      {
        onlyIndex: {
          table: 'billing.subscriptions',
          keep: 'IDX_billing_subscriptions_trial_ends_at',
        },
      },
    );

    expect(plan).toUseIndex('IDX_billing_subscriptions_trial_ends_at');
    expect(await countIndexes()).toBe(before);
  });

  it('drops withoutIndexes only inside the transaction', async () => {
    const index = 'IDX_billing_subscriptions_suspended_at';
    const plan = await explainPlan(
      dataSource,
      `SELECT id FROM billing.subscriptions WHERE status = 'SUSPENDED' ORDER BY suspended_at`,
      [],
      { withoutIndexes: [index] },
    );

    expect(plan.json).not.toContain(index);
    const rows = await dataSource.query<{ indexname: string }[]>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'billing' AND indexname = $1`,
      [index],
    );
    expect(rows).toHaveLength(1);
  });
});
