import type { DataSource, QueryRunner } from 'typeorm';

/**
 * One node of a PostgreSQL `EXPLAIN (FORMAT JSON)` plan. Only the keys the specs read are typed.
 */
export interface PlanNode {
  'Node Type': string;
  'Index Name'?: string;
  'Relation Name'?: string;
  'Index Cond'?: string;
  Plans?: PlanNode[];
  [key: string]: unknown;
}

export interface ExplainedPlan {
  /** Every node of the plan tree, the root first. */
  readonly nodes: PlanNode[];
  /** The whole plan as JSON text, for failure messages and regular-expression checks. */
  readonly json: string;
}

export interface ExplainOptions {
  /**
   * Planner settings turned off for this transaction on top of `enable_seqscan`. Name the one a
   * query needs and nothing more: `sort` for a query whose `ORDER BY` an index serves (without it a
   * stale-statistics tie makes the planner pick another index and sort), `indexscan` to force a
   * bitmap scan.
   */
  readonly planner?: { readonly sort?: 'off'; readonly indexscan?: 'off' };
  /** Indexes dropped inside the transaction (rolled back) so a tied competitor cannot be chosen. */
  readonly withoutIndexes?: readonly string[];
  /**
   * The one index of `table` the plan may use: every other index on it that no constraint depends on
   * is dropped inside the transaction (rolled back). Naming competitors by hand (`withoutIndexes`)
   * leaves a tie the day someone adds an index; this leaves the planner no other legal index path,
   * so the plan no longer depends on the statistics a parallel suite or an autovacuum left behind.
   * `table` is anything `regclass` resolves (`billing.subscriptions`, a temp table's bare name).
   */
  readonly onlyIndex?: { readonly table: string; readonly keep: string };
  /** Runs inside the same transaction before the plan is taken (seed rows, create a table). */
  readonly prepare?: (runner: QueryRunner) => Promise<void>;
}

const BITMAP_PARENTS = new Set(['Bitmap Heap Scan', 'BitmapAnd', 'BitmapOr']);

/**
 * A `Bitmap Heap Scan` names the relation and its child `Bitmap Index Scan` names the index, so a
 * child without a relation of its own takes the one of the bitmap scan above it. Without this a
 * relation-scoped check would never see the index of a bitmap plan.
 */
function flatten(node: PlanNode, inheritedRelation?: string): PlanNode[] {
  const relation = node['Relation Name'] ?? inheritedRelation;
  const self = relation && !node['Relation Name'] ? { ...node, 'Relation Name': relation } : node;
  const passDown = BITMAP_PARENTS.has(node['Node Type']) ? relation : undefined;
  return [self, ...(node.Plans ?? []).flatMap((child) => flatten(child, passDown))];
}

/**
 * Plans the exact SQL a repository runs. A near-empty test table makes the planner's choice
 * meaningless, so sequential scans are off for the transaction; everything else is opt-in per call.
 * The transaction is always rolled back and the runner released, also when `prepare` or `EXPLAIN`
 * throws, and every setting is `SET LOCAL`, so nothing leaks to the connection pool.
 */
export async function explainPlan(
  dataSource: DataSource,
  sql: string,
  parameters: readonly unknown[] = [],
  options: ExplainOptions = {},
): Promise<ExplainedPlan> {
  const runner = dataSource.createQueryRunner();
  try {
    await runner.connect();
    await runner.startTransaction();
    await options.prepare?.(runner);
    await runner.query('SET LOCAL enable_seqscan = off');
    if (options.planner?.sort === 'off') await runner.query('SET LOCAL enable_sort = off');
    if (options.planner?.indexscan === 'off')
      await runner.query('SET LOCAL enable_indexscan = off');
    if (options.onlyIndex) {
      const { table, keep } = options.onlyIndex;
      const others: Array<{ name: string }> = await runner.query(
        `SELECT format('%I.%I', n.nspname, i.relname) AS name
           FROM pg_index x
           JOIN pg_class i ON i.oid = x.indexrelid
           JOIN pg_namespace n ON n.oid = i.relnamespace
          WHERE x.indrelid = $1::regclass AND i.relname <> $2
            AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = x.indexrelid)`,
        [table, keep],
      );
      if (others.length) {
        await runner.query(`DROP INDEX ${others.map((index) => index.name).join(', ')}`);
      }
    }
    if (options.withoutIndexes?.length) {
      const names = options.withoutIndexes.map((index) => `"billing"."${index}"`).join(', ');
      await runner.query(`DROP INDEX ${names}`);
    }
    const rows: Array<{ 'QUERY PLAN': Array<{ Plan: PlanNode }> }> = await runner.query(
      `EXPLAIN (FORMAT JSON) ${sql}`,
      [...parameters],
    );
    const root = rows[0]['QUERY PLAN'][0].Plan;
    return { nodes: flatten(root), json: JSON.stringify(root) };
  } finally {
    try {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
    } finally {
      await runner.release();
    }
  }
}

const inRelation = (plan: ExplainedPlan, relation?: string): PlanNode[] =>
  relation ? plan.nodes.filter((node) => node['Relation Name'] === relation) : plan.nodes;

const relationNote = (relation?: string): string => (relation ? ` on ${relation}` : '');

const verdict = (
  pass: boolean,
  expectation: string,
  plan: ExplainedPlan,
): jest.CustomMatcherResult => ({
  pass,
  message: () => `${pass ? 'did not expect' : 'expected'} ${expectation}\nPlan: ${plan.json}`,
});

/** The names of every index the plan reads, for a spec that asserts on several at once. */
export function indexNamesOf(plan: ExplainedPlan): string[] {
  return plan.nodes.flatMap((node) => (node['Index Name'] ? [node['Index Name']] : []));
}

interface RelationOption {
  readonly relation?: string;
}

// The assertions are `expect` matchers so a plan assertion reads like every other one and a test
// that only checks a plan still counts as having an assertion (SonarCloud S2699). Importing this
// module registers them; a failure always prints the whole plan.
expect.extend({
  /** Passes when an index scan node (a bitmap scan names its index on a child node) uses `indexName`. */
  toUseIndex(plan: ExplainedPlan, indexName: string, options: RelationOption = {}) {
    const used = inRelation(plan, options.relation).some(
      (node) => node['Index Name'] === indexName,
    );
    return verdict(used, `index ${indexName} to be used${relationNote(options.relation)}`, plan);
  },
  /** Passes when no `Seq Scan` node exists (in `relation` when one is given). */
  toHaveNoSeqScan(plan: ExplainedPlan, options: RelationOption = {}) {
    const none = !inRelation(plan, options.relation).some(
      (node) => node['Node Type'] === 'Seq Scan',
    );
    return verdict(none, `no Seq Scan${relationNote(options.relation)}`, plan);
  },
  /** For a check the two matchers above cannot say (an `Index Cond`, an `Index Only Scan`). */
  toHavePlanNode(plan: ExplainedPlan, description: string, predicate: (node: PlanNode) => boolean) {
    return verdict(plan.nodes.some(predicate), `a plan node: ${description}`, plan);
  },
});

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- the only way to add matchers to jest's `Matchers`
  namespace jest {
    interface Matchers<R> {
      toUseIndex(indexName: string, options?: RelationOption): R;
      toHaveNoSeqScan(options?: RelationOption): R;
      toHavePlanNode(description: string, predicate: (node: PlanNode) => boolean): R;
    }
  }
}
