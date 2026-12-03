import {
  type ExplainedPlan,
  type PlanNode,
  expectIndexUsed,
  expectNoSeqScan,
  expectPlanNode,
  indexNamesOf,
} from './explain-plan';

const planOf = (...nodes: PlanNode[]): ExplainedPlan => ({
  nodes,
  json: JSON.stringify(nodes),
});

const indexScan: PlanNode = {
  'Node Type': 'Index Scan',
  'Index Name': 'IDX_a',
  'Relation Name': 'subscriptions',
  'Index Cond': '(tenant_id = $1)',
};
const seqScanOnItems: PlanNode = {
  'Node Type': 'Seq Scan',
  'Relation Name': 'subscription_items',
};

describe('explain-plan assertions', () => {
  it('expectIndexUsed passes when the index is in a scan node', () => {
    expect(() => expectIndexUsed(planOf(indexScan), 'IDX_a')).not.toThrow();
  });

  it('expectIndexUsed throws with the whole plan JSON when the index is not used', () => {
    const plan = planOf(indexScan);
    expect(() => expectIndexUsed(plan, 'IDX_b')).toThrow('IDX_b');
    expect(() => expectIndexUsed(plan, 'IDX_b')).toThrow(plan.json);
  });

  it('expectIndexUsed honours the relation filter', () => {
    const plan = planOf(indexScan, seqScanOnItems);
    expect(() => expectIndexUsed(plan, 'IDX_a', { relation: 'subscriptions' })).not.toThrow();
    expect(() => expectIndexUsed(plan, 'IDX_a', { relation: 'subscription_items' })).toThrow(
      'on subscription_items',
    );
  });

  it('expectNoSeqScan passes on an index-only plan', () => {
    expect(() => expectNoSeqScan(planOf(indexScan))).not.toThrow();
  });

  it('expectNoSeqScan throws with the plan on a Seq Scan, and scopes to a relation', () => {
    const plan = planOf(indexScan, seqScanOnItems);
    expect(() => expectNoSeqScan(plan)).toThrow(plan.json);
    expect(() => expectNoSeqScan(plan, { relation: 'subscriptions' })).not.toThrow();
  });

  it('expectPlanNode throws with its description and the plan when the predicate is false', () => {
    const plan = planOf(indexScan);
    expect(() =>
      expectPlanNode(plan, 'an Index Only Scan', (n) => n['Node Type'] === 'Index Only Scan'),
    ).toThrow(/an Index Only Scan[\s\S]*Plan:/);
    expect(() =>
      expectPlanNode(plan, 'an Index Scan', (n) => n['Node Type'] === 'Index Scan'),
    ).not.toThrow();
  });

  it('indexNamesOf lists every index in the plan', () => {
    expect(indexNamesOf(planOf(indexScan, seqScanOnItems))).toEqual(['IDX_a']);
  });
});
