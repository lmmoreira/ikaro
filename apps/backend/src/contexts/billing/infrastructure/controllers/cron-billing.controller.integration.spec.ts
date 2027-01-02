// @tier standard

import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource, In } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { SubscriptionEntityBuilder } from '../../../../test/builders/billing';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { deleteOutboxRows, findOutboxRows } from '../../../../test/utils/outbox-rows';
import { PURGE_MIN_SUSPENSION_HOURS, PURGE_WARNING_DAYS } from '../../domain/billing-constants';
import { PURGE_DAYS_NEVER_PAID, PURGE_DAYS_PAID } from '../../domain/subscription.types';
import { SubscriptionEntity } from '../entities/subscription.entity';

const DAY_MS = 24 * 60 * 60 * 1000;

// The daily purge sweep's cron route end to end (M27-S23): the real route publishes the trigger, the
// harness bus (the same `TRIGGER_BUS` token the production adapter fills) delivers it to the handler
// `BillingModule` registered, and the handler runs `RunTenantPurgeSweepJob` against the real schema.
// The scheduler job runs the same route daily (01:00 BRT); a manual trigger runs it at once.
describe('CronBillingController tenant purge (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let runLines: Array<Record<string, unknown>>;
  const seededTenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createBillingIntegrationApp({ useRealOutbox: true }));
  });

  afterAll(async () => {
    await ds.getRepository(SubscriptionEntity).delete({ tenantId: In(seededTenantIds) });
    await deleteOutboxRows(ds, seededTenantIds);
    await app.close();
  });

  beforeEach(() => {
    runLines = [];
    jest.spyOn(AppLogger.prototype, 'log').mockImplementation((message, context) => {
      if (message === 'billing_tenant_purge_run') runLines.push(context as Record<string, unknown>);
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // The WHERE of `selectableCount`, shared so the set-aside and the count can never disagree. It has no
  // `tenant_id` filter on purpose: it mirrors the cross-tenant selection of the sweep itself
  // (`findPurgeCandidatesForJob`, S22), which is what this test has to predict.
  const SELECTABLE_WHERE = `status = 'SUSPENDED' AND exempt = false AND purge_requested_at IS NULL AND (
          (suspension_reason = 'SELF_DISCARD'
            AND suspended_at <= now() - make_interval(hours => $1))
          OR ((suspension_reason IS NULL OR suspension_reason <> 'SELF_DISCARD') AND (
            (NOT has_ever_paid AND suspended_at <= now() - make_interval(days => $2))
            OR (has_ever_paid AND suspended_at <= now() - make_interval(days => $3))
          ))
        )`;
  const SELECTABLE_PARAMS = [
    PURGE_MIN_SUSPENSION_HOURS,
    PURGE_DAYS_NEVER_PAID - PURGE_WARNING_DAYS,
    PURGE_DAYS_PAID - PURGE_WARNING_DAYS,
  ];

  // What the job's selection returns, written from the same cutoffs as the selector: a suspended,
  // non-exempt subscription with no purge requested that is within seven days of its deadline (90 or
  // 180 days) or, for a discard, 24 hours old. Counting it keeps the spec independent of rows another
  // integration spec of the same invocation left behind.
  const selectableCount = async (): Promise<number> => {
    const rows = await ds.query<Array<{ n: string }>>(
      `SELECT count(*)::text AS n FROM billing.subscriptions WHERE ${SELECTABLE_WHERE}`,
      SELECTABLE_PARAMS,
    );
    return Number(rows[0].n);
  };

  const seedSuspended = async (daysAgo: number): Promise<string> => {
    const tenantId = uuidv7();
    seededTenantIds.push(tenantId);
    await ds.getRepository(SubscriptionEntity).insert(
      new SubscriptionEntityBuilder()
        .withTenantId(tenantId)
        .withSuspension('NON_PAYMENT', new Date(Date.now() - daysAgo * DAY_MS))
        .build(),
    );
    return tenantId;
  };

  // The integration specs of one invocation share a database and run one after the other, so a
  // subscription another spec left selectable would make the sweep act on it. Marking those rows
  // exempt for the length of the call gives the empty selection this test needs, and the rows go back
  // exactly as they were.
  const withEmptySelection = async (run: () => Promise<void>): Promise<void> => {
    const rows = await ds.query<Array<{ tenant_id: string }>>(
      `UPDATE billing.subscriptions SET exempt = true WHERE ${SELECTABLE_WHERE} RETURNING tenant_id`,
      SELECTABLE_PARAMS,
    );
    const setAside = rows.map((row) => row.tenant_id);
    try {
      await run();
    } finally {
      if (setAside.length > 0) {
        await ds.query(
          `UPDATE billing.subscriptions SET exempt = false WHERE tenant_id = ANY($1::uuid[])`,
          [setAside],
        );
      }
    }
  };

  const subscriptionsDigest = async (): Promise<string> => {
    const rows = await ds.query<Array<{ digest: string | null }>>(
      `SELECT md5(string_agg(s::text, '|' ORDER BY s.tenant_id)) AS digest FROM billing.subscriptions s`,
    );
    return rows[0].digest ?? '';
  };

  it('POST /cron/billing-tenant-purge with an empty selection answers 200, selects nothing and writes no subscription or outbox row', async () => {
    await withEmptySelection(async () => {
      expect(await selectableCount()).toBe(0);
      const digestBefore = await subscriptionsDigest();
      const outboxIdsBefore = (await findOutboxRows(ds)).map((row) => row.id);

      const { body } = await request(app.getHttpServer())
        .post('/cron/billing-tenant-purge')
        .expect(200);

      expect(body).toEqual({ ok: true });
      expect(runLines).toHaveLength(1);
      expect(runLines[0]).toMatchObject({ selected: 0, failed: 0, selectionFailed: 0 });
      expect(await subscriptionsDigest()).toBe(digestBefore);
      expect((await findOutboxRows(ds)).map((row) => row.id)).toEqual(outboxIdsBefore);
    });
  });

  it('does not select a suspended tenant still inside its wait and leaves it untouched: no warning mark, no purge, no outbox row', async () => {
    const tenantId = await seedSuspended(10);

    await withEmptySelection(async () => {
      expect(await selectableCount()).toBe(0);

      await request(app.getHttpServer()).post('/cron/billing-tenant-purge').expect(200);

      const row = await ds.getRepository(SubscriptionEntity).findOneByOrFail({ tenantId });
      expect(row.purgeWarning7SentAt).toBeNull();
      expect(row.purgeRequestedAt).toBeNull();
      expect(await findOutboxRows(ds, { tenantIds: [tenantId] })).toEqual([]);
      expect(runLines).toHaveLength(1);
      expect(runLines[0]).toMatchObject({ selected: 0, failed: 0 });
    });
  });
});
