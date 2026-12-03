import { type ExplainedPlan, type PlanNode, explainPlan, indexNamesOf } from './explain-plan';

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

describe('explain-plan matchers', () => {
  it('toUseIndex passes when the index is in a scan node', () => {
    expect(planOf(indexScan)).toUseIndex('IDX_a');
  });

  it('toUseIndex fails with the whole plan JSON when the index is not used', () => {
    const plan = planOf(indexScan);
    expect(() => expect(plan).toUseIndex('IDX_b')).toThrow('IDX_b');
    expect(() => expect(plan).toUseIndex('IDX_b')).toThrow(plan.json);
  });

  it('toUseIndex honours the relation filter', () => {
    const plan = planOf(indexScan, seqScanOnItems);
    expect(plan).toUseIndex('IDX_a', { relation: 'subscriptions' });
    expect(() => expect(plan).toUseIndex('IDX_a', { relation: 'subscription_items' })).toThrow(
      'on subscription_items',
    );
  });

  it('toHaveNoSeqScan passes on an index-only plan', () => {
    expect(planOf(indexScan)).toHaveNoSeqScan();
  });

  it('toHaveNoSeqScan fails with the plan on a Seq Scan, and scopes to a relation', () => {
    const plan = planOf(indexScan, seqScanOnItems);
    expect(() => expect(plan).toHaveNoSeqScan()).toThrow(plan.json);
    expect(plan).toHaveNoSeqScan({ relation: 'subscriptions' });
  });

  it('toHavePlanNode fails with its description and the plan when the predicate is false', () => {
    const plan = planOf(indexScan);
    expect(() =>
      expect(plan).toHavePlanNode(
        'an Index Only Scan',
        (n) => n['Node Type'] === 'Index Only Scan',
      ),
    ).toThrow(/an Index Only Scan[\s\S]*Plan:/);
    expect(plan).toHavePlanNode('an Index Scan', (n) => n['Node Type'] === 'Index Scan');
  });

  it('indexNamesOf lists every index in the plan', () => {
    expect(indexNamesOf(planOf(indexScan, seqScanOnItems))).toEqual(['IDX_a']);
  });
});

describe('explain-plan bitmap plans', () => {
  // PostgreSQL names the relation on the Bitmap Heap Scan and the index on its child.
  const bitmapPlan = async (
    relation: string,
    child: PlanNode = bitmapIndexScan,
  ): Promise<ExplainedPlan> => {
    const root: PlanNode = {
      'Node Type': 'Bitmap Heap Scan',
      'Relation Name': relation,
      Plans: [child],
    };
    const dataSource = {
      createQueryRunner: () => ({
        isTransactionActive: true,
        connect: jest.fn(),
        startTransaction: jest.fn(),
        rollbackTransaction: jest.fn(),
        release: jest.fn(),
        query: jest.fn(async (sql: string) =>
          sql.startsWith('EXPLAIN') ? [{ 'QUERY PLAN': [{ Plan: root }] }] : [],
        ),
      }),
    };
    return explainPlan(dataSource as never, 'SELECT 1');
  };
  const bitmapIndexScan: PlanNode = { 'Node Type': 'Bitmap Index Scan', 'Index Name': 'IDX_a' };

  it('finds the index of a bitmap scan inside the relation its heap scan names', async () => {
    const plan = await bitmapPlan('subscriptions');
    expect(plan).toUseIndex('IDX_a', { relation: 'subscriptions' });
  });

  it('does not attribute a bitmap index to a different relation', async () => {
    const plan = await bitmapPlan('subscriptions');
    expect(() => expect(plan).toUseIndex('IDX_a', { relation: 'charges' })).toThrow('on charges');
  });

  it('passes the relation through a BitmapAnd to the index scans below it', async () => {
    const plan = await bitmapPlan('subscriptions', {
      'Node Type': 'BitmapAnd',
      Plans: [bitmapIndexScan],
    });
    expect(plan).toUseIndex('IDX_a', { relation: 'subscriptions' });
  });
});

describe('explainPlan cleanup', () => {
  it('releases the runner when the transaction cannot be started', async () => {
    const release = jest.fn();
    const rollbackTransaction = jest.fn();
    const dataSource = {
      createQueryRunner: () => ({
        isTransactionActive: false,
        connect: jest.fn(),
        startTransaction: jest.fn().mockRejectedValue(new Error('no transaction')),
        rollbackTransaction,
        release,
        query: jest.fn(),
      }),
    };

    await expect(explainPlan(dataSource as never, 'SELECT 1')).rejects.toThrow('no transaction');
    expect(release).toHaveBeenCalledTimes(1);
    expect(rollbackTransaction).not.toHaveBeenCalled();
  });
});
