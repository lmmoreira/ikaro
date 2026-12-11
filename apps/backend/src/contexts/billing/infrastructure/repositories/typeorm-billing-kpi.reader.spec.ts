import { EntityManager, Repository } from 'typeorm';
import { runWithEntityManager } from '../../../../shared/infrastructure/transaction-context';
import { ChargeEntity } from '../entities/charge.entity';
import { TypeOrmBillingKpiReader } from './typeorm-billing-kpi.reader';

const WINDOW = {
  since: new Date('2026-12-04T12:00:00.000Z'),
  staleBefore: new Date('2026-12-10T12:00:00.000Z'),
};

// pg returns `count(*)` as a string and `percentile_cont` as a number (or null on an empty set).
const ROW = {
  active_subscriptions: '47',
  involuntarily_suspended: '3',
  webhook_events: '120',
  webhook_p95_ms: 183.4,
  stale_creations: '2',
  stale_provider_cancels: '1',
};

function fakeManager(rows: unknown[]): { manager: EntityManager; queries: unknown[][] } {
  const queries: unknown[][] = [];
  const manager = {
    query: (sql: string, params: unknown[]) => {
      queries.push([sql, params]);
      return Promise.resolve(rows);
    },
  } as unknown as EntityManager;
  return { manager, queries };
}

describe('TypeOrmBillingKpiReader', () => {
  const readerOver = (manager: EntityManager) =>
    new TypeOrmBillingKpiReader({ manager } as unknown as Repository<ChargeEntity>);

  it('maps the single result row to numbers', async () => {
    const own = fakeManager([ROW]);

    await expect(readerOver(own.manager).read(WINDOW)).resolves.toEqual({
      activeSubscriptions: 47,
      involuntarilySuspended: 3,
      webhookEvents: 120,
      webhookProcessingP95Ms: 183.4,
      staleCreations: 2,
      staleProviderCancels: 1,
    });
  });

  it('passes the window start and the cutoff as the only parameters, with no tenant predicate', async () => {
    const own = fakeManager([ROW]);

    await readerOver(own.manager).read(WINDOW);

    const [sql, params] = own.queries[0] as [string, unknown[]];
    expect(params).toEqual([WINDOW.since, WINDOW.staleBefore]);
    expect(sql).not.toContain('tenant_id');
  });

  it('answers a null p95 when the window holds no webhook event', async () => {
    const own = fakeManager([{ ...ROW, webhook_events: '0', webhook_p95_ms: null }]);

    const reading = await readerOver(own.manager).read(WINDOW);

    expect(reading.webhookEvents).toBe(0);
    expect(reading.webhookProcessingP95Ms).toBeNull();
  });

  it('reads a p95 that arrives as a string', async () => {
    const own = fakeManager([{ ...ROW, webhook_p95_ms: '290.5' }]);

    await expect(readerOver(own.manager).read(WINDOW)).resolves.toMatchObject({
      webhookProcessingP95Ms: 290.5,
    });
  });

  it('uses the transaction entity manager when one is active', async () => {
    const own = fakeManager([ROW]);
    const active = fakeManager([ROW]);

    await runWithEntityManager(active.manager, () => readerOver(own.manager).read(WINDOW));

    expect(own.queries).toHaveLength(0);
    expect(active.queries).toHaveLength(1);
  });
});
