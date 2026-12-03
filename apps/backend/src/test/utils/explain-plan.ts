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
  /** Runs inside the same transaction before the plan is taken (seed rows, create a table). */
  readonly prepare?: (runner: QueryRunner) => Promise<void>;
}

function flatten(node: PlanNode): PlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(flatten)];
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
  await runner.connect();
  await runner.startTransaction();
  try {
    await options.prepare?.(runner);
    await runner.query('SET LOCAL enable_seqscan = off');
    if (options.planner?.sort === 'off') await runner.query('SET LOCAL enable_sort = off');
    if (options.planner?.indexscan === 'off')
      await runner.query('SET LOCAL enable_indexscan = off');
    for (const index of options.withoutIndexes ?? []) {
      await runner.query(`DROP INDEX "billing"."${index}"`);
    }
    const rows: Array<{ 'QUERY PLAN': Array<{ Plan: PlanNode }> }> = await runner.query(
      `EXPLAIN (FORMAT JSON) ${sql}`,
      [...parameters],
    );
    const root = rows[0]['QUERY PLAN'][0].Plan;
    return { nodes: flatten(root), json: JSON.stringify(root) };
  } finally {
    try {
      await runner.rollbackTransaction();
    } finally {
      await runner.release();
    }
  }
}

function fail(message: string, plan: ExplainedPlan): never {
  throw new Error(`${message}\nPlan: ${plan.json}`);
}

const inRelation = (plan: ExplainedPlan, relation?: string): PlanNode[] =>
  relation ? plan.nodes.filter((node) => node['Relation Name'] === relation) : plan.nodes;

/** Passes when an index scan node (a bitmap scan names its index on a child node) uses `indexName`. */
export function expectIndexUsed(
  plan: ExplainedPlan,
  indexName: string,
  options: { readonly relation?: string } = {},
): void {
  const nodes = inRelation(plan, options.relation);
  if (!nodes.some((node) => node['Index Name'] === indexName)) {
    fail(`expected index ${indexName} to be used${relationNote(options.relation)}`, plan);
  }
}

/** Passes when no `Seq Scan` node exists (in `relation` when one is given). */
export function expectNoSeqScan(
  plan: ExplainedPlan,
  options: { readonly relation?: string } = {},
): void {
  if (inRelation(plan, options.relation).some((node) => node['Node Type'] === 'Seq Scan')) {
    fail(`expected no Seq Scan${relationNote(options.relation)}`, plan);
  }
}

/** For a check the two helpers above cannot say (an `Index Cond`, an `Index Only Scan`). */
export function expectPlanNode(
  plan: ExplainedPlan,
  description: string,
  predicate: (node: PlanNode) => boolean,
): void {
  if (!plan.nodes.some(predicate)) fail(`expected a plan node: ${description}`, plan);
}

/** The names of every index the plan reads, for a spec that asserts on several at once. */
export function indexNamesOf(plan: ExplainedPlan): string[] {
  return plan.nodes.flatMap((node) => (node['Index Name'] ? [node['Index Name']] : []));
}

function relationNote(relation?: string): string {
  return relation ? ` on ${relation}` : '';
}
