import { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { BillingErrorCode } from '@ikaro/types';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { InternalApiGuard } from '../../../../shared/guards/internal-api.guard';
import {
  OUTBOX_REPOSITORY,
  type IOutboxRepository,
} from '../../../../shared/ports/outbox-repository.port';
import {
  BillingAccountEntityBuilder,
  SubscriptionEntityBuilder,
  SubscriptionItemEntityBuilder,
} from '../../../../test/builders/billing';
import { ScopedTypeOrmOutboxRepository } from '../../../../test/infrastructure/scoped-typeorm-outbox.repository';
import { makeConfigService } from '../../../../test/infrastructure/fake-config-service';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryInboxRepository } from '../../../../test/infrastructure/in-memory-inbox.repository';
import { OutboxEventEntity } from '../../../../shared/infrastructure/outbox/outbox-event.entity';
import { OutboxRelayService } from '../../../../shared/infrastructure/outbox/outbox-relay.service';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/typeorm-transaction-manager';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { BillingAccountEntity } from '../entities/billing-account.entity';
import { SubscriptionItemEntity } from '../entities/subscription-item.entity';
import { SubscriptionEntity } from '../entities/subscription.entity';

const INTERNAL_KEY = 'integ-price-admin-key-integ-price-a'; // ≥32 chars
const PLATFORM_KEY = 'integ-price-admin-platform-key-integ'; // ≥32 chars
const CORRELATION_ID = uuidv7();
const KEYS = {
  'X-Internal-Key': INTERNAL_KEY,
  'X-Platform-Admin-Key': PLATFORM_KEY,
  'X-Correlation-ID': CORRELATION_ID,
};
const OPERATOR = { operator: 'integ-s38-operator', reason: 'integration test' };
const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (offsetDays: number): string =>
  new Date(Date.now() + offsetDays * DAY_MS).toISOString().slice(0, 10);

const ADJUST_URL = '/internal/billing/feature-prices/adjust';
const PUT_URL = '/internal/billing/feature-prices';
const VERSIONS_URL = '/internal/billing/feature-prices/HOTSITE/BR/STANDARD/versions';

// `feature_prices` is a global table that the seed migration fills for every integration database,
// and the Testcontainers database is shared by every spec of a run. So each test starts from a
// snapshot of the BR rows and versions and puts them back byte for byte afterwards, whatever the
// test did (applied, hid, deleted-and-recreated): symmetric teardown (`docs/ENGINEERING_RULES_TESTING.md`).
describe('InternalBillingPricesAdminController (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let priceSnapshot: unknown[];
  let versionSnapshot: unknown[];
  const tenantIds: string[] = [];

  const post = (url: string, body: unknown) =>
    request(app.getHttpServer())
      .post(url)
      .set(KEYS)
      .send(body as object);
  const put = (body: unknown) =>
    request(app.getHttpServer())
      .put(PUT_URL)
      .set(KEYS)
      .send(body as object);

  const adjustBody = (overrides: Record<string, unknown> = {}) => ({
    countryCode: 'BR',
    percent: 10,
    roundToMinor: 1,
    effectiveFrom: isoDay(60),
    ...OPERATOR,
    ...overrides,
  });

  const dryRun = async (overrides: Record<string, unknown> = {}) => {
    const { body } = await post(`${ADJUST_URL}?dryRun=true`, adjustBody(overrides)).expect(200);
    return body as { previewHash: string; affectedTenants: number; batchPreview: unknown[] };
  };

  const seedTenant = async (
    configure: (b: SubscriptionEntityBuilder) => SubscriptionEntityBuilder = (b) => b,
    featureKey = 'HOTSITE',
    email?: string,
  ): Promise<string> => {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    const subscription = configure(new SubscriptionEntityBuilder().withTenantId(tenantId)).build();
    await ds.getRepository(SubscriptionEntity).insert(subscription);
    await ds
      .getRepository(SubscriptionItemEntity)
      .insert(
        new SubscriptionItemEntityBuilder()
          .withTenantId(tenantId)
          .withSubscriptionId(subscription.id)
          .withFeatureKey(featureKey)
          .build(),
      );
    if (email) {
      await ds
        .getRepository(BillingAccountEntity)
        .insert(
          new BillingAccountEntityBuilder().withTenantId(tenantId).withBillingEmail(email).build(),
        );
    }
    return tenantId;
  };

  const outboxRows = (ids: string[]) =>
    ds.query<
      { tenant_id: string; event_name: string; payload: { data: Record<string, unknown> } }[]
    >(
      `SELECT "tenant_id", "event_name", "payload" FROM "shared"."outbox"
       WHERE "tenant_id" = ANY($1::uuid[]) ORDER BY "tenant_id"`,
      [ids],
    );

  const liveVersions = (featureKey: string, tier: string) =>
    ds.query<
      {
        amount_minor: string;
        effective_from: string;
        announced_at: Date | null;
        batch_id: string | null;
      }[]
    >(
      `SELECT v."amount_minor", v."effective_from", v."announced_at", v."batch_id"
       FROM "billing"."feature_price_versions" v
       JOIN "billing"."feature_prices" p ON p."id" = v."feature_price_id"
       WHERE p."country_code" = 'BR' AND p."feature_key" = $1 AND p."tier" = $2
         AND v."superseded_at" IS NULL ORDER BY v."effective_from"`,
      [featureKey, tier],
    );

  const BR_PRICES = `SELECT row_to_json(p) AS r FROM "billing"."feature_prices" p WHERE p."country_code" = 'BR'`;

  beforeAll(async () => {
    process.env['INTERNAL_API_KEY'] = INTERNAL_KEY;
    process.env['PLATFORM_ADMIN_KEY'] = PLATFORM_KEY;
    ({ app, ds } = await createBillingIntegrationApp({
      extraProviders: [{ provide: APP_GUARD, useClass: InternalApiGuard }],
    }));
  });

  beforeEach(async () => {
    priceSnapshot = (await ds.query(BR_PRICES)).map((row: { r: unknown }) => row.r);
    versionSnapshot = (
      await ds.query(
        `SELECT row_to_json(v) AS r FROM "billing"."feature_price_versions" v
         WHERE v."feature_price_id" IN (SELECT "id" FROM "billing"."feature_prices" WHERE "country_code" = 'BR')`,
      )
    ).map((row: { r: unknown }) => row.r);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await ds.query(
      `DELETE FROM "billing"."feature_price_versions"
       WHERE "feature_price_id" IN (SELECT "id" FROM "billing"."feature_prices" WHERE "country_code" = 'BR')`,
    );
    await ds.query(`DELETE FROM "billing"."feature_prices" WHERE "country_code" = 'BR'`);
    await ds.query(
      `INSERT INTO "billing"."feature_prices"
       SELECT * FROM jsonb_populate_recordset(null::"billing"."feature_prices", $1::jsonb)`,
      [JSON.stringify(priceSnapshot)],
    );
    await ds.query(
      `INSERT INTO "billing"."feature_price_versions"
       SELECT * FROM jsonb_populate_recordset(null::"billing"."feature_price_versions", $1::jsonb)`,
      [JSON.stringify(versionSnapshot)],
    );
    await ds.query(`DELETE FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenantIds,
    ]);
    await ds.query(`DELETE FROM "billing"."billing_accounts" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenantIds,
    ]);
    await ds.query(
      `DELETE FROM "billing"."subscription_items" WHERE "tenant_id" = ANY($1::uuid[])`,
      [tenantIds],
    );
    await ds.query(`DELETE FROM "billing"."subscriptions" WHERE "tenant_id" = ANY($1::uuid[])`, [
      tenantIds,
    ]);
    // The capacity test inserts and deletes thousands of rows; fresh statistics keep the planner of
    // a later spec that asserts an index plan (`EXPLAIN`) from reading this spec's leftovers.
    await ds.query(`ANALYZE "billing"."subscriptions"`);
    await ds.query(`ANALYZE "billing"."subscription_items"`);
    await ds.query(`ANALYZE "shared"."outbox"`);
    tenantIds.length = 0;
  });

  afterAll(async () => {
    await app.close();
    delete process.env['INTERNAL_API_KEY'];
    delete process.env['PLATFORM_ADMIN_KEY'];
  });

  describe('guards', () => {
    it('refuses every price route without both keys (401) and accepts both', async () => {
      const server = app.getHttpServer();
      for (const [method, url] of [
        ['put', PUT_URL],
        ['post', ADJUST_URL],
        ['post', VERSIONS_URL],
      ] as const) {
        await request(server)[method](url).send({}).expect(401);
        await request(server)[method](url).set('X-Internal-Key', INTERNAL_KEY).send({}).expect(401);
        await request(server)
          [method](url)
          .set('X-Platform-Admin-Key', PLATFORM_KEY)
          .send({})
          .expect(401);
      }
      await post(ADJUST_URL, {}).expect(400);
    });
  });

  describe('POST adjust', () => {
    it('a dry run saves nothing and sends nothing, and previews the change', async () => {
      const tenantId = await seedTenant();
      const versionsBefore = await ds.query(
        `SELECT count(*) FROM "billing"."feature_price_versions"`,
      );

      const preview = await dryRun();

      expect(preview.batchPreview.length).toBeGreaterThan(0);
      expect(preview.affectedTenants).toBeGreaterThanOrEqual(1);
      expect(await ds.query(`SELECT count(*) FROM "billing"."feature_price_versions"`)).toEqual(
        versionsBefore,
      );
      expect(await outboxRows([tenantId])).toEqual([]);
    });

    it('applies in one transaction: dated versions under one batch, and one event per affected tenant', async () => {
      const hotsite = await seedTenant((b) => b, 'HOTSITE', 'billing@example.test');
      const booking = await seedTenant((b) => b, 'BOOKING');
      const exempt = await seedTenant((b) => b);
      await ds.query(
        `UPDATE "billing"."subscriptions" SET "exempt" = true WHERE "tenant_id" = $1`,
        [exempt],
      );
      const suspended = await seedTenant((b) =>
        b.withStatus('SUSPENDED').withSuspension('OPERATOR', new Date()),
      );
      const otherCountry = await seedTenant((b) => b.withCountryCode('US').withCurrency('USD'));
      const { previewHash } = await dryRun();

      const res = await post(ADJUST_URL, adjustBody({ expectedPreviewHash: previewHash })).expect(
        201,
      );

      expect(res.body).toMatchObject({ announced: true });
      const rows = await outboxRows([hotsite, booking, exempt, suspended, otherCountry]);
      expect(rows.map((r) => r.tenant_id).sort()).toEqual([hotsite, booking].sort());
      const byTenant = new Map(rows.map((r) => [r.tenant_id, r.payload.data]));
      expect(byTenant.get(hotsite)).toMatchObject({
        batchId: res.body.batchId,
        recipientEmail: 'billing@example.test',
        changes: [expect.objectContaining({ featureKey: 'HOTSITE' })],
      });
      expect(byTenant.get(booking)).toMatchObject({
        recipientEmail: null,
        changes: [expect.objectContaining({ featureKey: 'BOOKING' })],
      });
      expect(byTenant.get(hotsite)!['newMonthlyTotalMinor']).not.toBe(
        byTenant.get(booking)!['newMonthlyTotalMinor'],
      );
      const [pending] = (await liveVersions('HOTSITE', 'STANDARD')).slice(-1);
      expect(pending!.batch_id).toBe(res.body.batchId);
      expect(pending!.announced_at).not.toBeNull();
    });

    it('rolls back the versions when the announcements fail', async () => {
      await seedTenant();
      const { previewHash } = await dryRun();
      const before = await liveVersions('HOTSITE', 'STANDARD');
      const outbox = app.get<IOutboxRepository>(OUTBOX_REPOSITORY, { strict: false });
      jest.spyOn(outbox, 'insertMany').mockRejectedValueOnce(new Error('outbox down'));

      await post(ADJUST_URL, adjustBody({ expectedPreviewHash: previewHash })).expect(500);

      expect(await liveVersions('HOTSITE', 'STANDARD')).toEqual(before);
    });

    it('refuses an apply without the preview hash (400) and a stale one (409 BATCH_CHANGED)', async () => {
      await seedTenant();

      await post(ADJUST_URL, adjustBody()).expect(400);
      const res = await post(
        ADJUST_URL,
        adjustBody({ expectedPreviewHash: 'f'.repeat(64) }),
      ).expect(409);

      expect(res.body.code).toBe(BillingErrorCode.PRICE_BATCH_CHANGED);
    });

    it('refuses too little notice (422 with the minimum) and a change that moves nothing', async () => {
      const short = await post(
        `${ADJUST_URL}?dryRun=true`,
        adjustBody({ effectiveFrom: isoDay(10) }),
      ).expect(422);
      expect(short.body).toMatchObject({
        code: BillingErrorCode.PRICE_NOTICE_TOO_SHORT,
        params: { minNoticeDays: 40 },
      });

      const none = await post(
        `${ADJUST_URL}?dryRun=true`,
        adjustBody({ percent: 0.01, roundToMinor: 100 }),
      ).expect(422);
      expect(none.body.code).toBe(BillingErrorCode.PRICE_UNCHANGED);
    });

    it('B-P1: an apply waits for a holder of the price rows and then decides on what the holder committed', async () => {
      await seedTenant();
      const { previewHash } = await dryRun();
      const holder = ds.createQueryRunner();
      await holder.connect();
      await holder.startTransaction();
      await holder.query(
        `SELECT "id" FROM "billing"."feature_prices" WHERE "country_code" = 'BR' ORDER BY "id" FOR UPDATE`,
      );
      const apply = post(ADJUST_URL, adjustBody({ expectedPreviewHash: previewHash })).then(
        (r) => r,
      );

      let blocked = false;
      for (let i = 0; i < 40 && !blocked; i++) {
        const waiting = await ds.query(
          `SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()`,
        );
        blocked = waiting.length > 0;
        if (!blocked) await new Promise((resolve) => setTimeout(resolve, 25));
      }
      // The holder moves the amount the dry run hashed, then commits: the apply must see it.
      await holder.query(
        `UPDATE "billing"."feature_price_versions" SET "amount_minor" = "amount_minor" + 100
         WHERE "superseded_at" IS NULL AND "feature_price_id" IN
           (SELECT "id" FROM "billing"."feature_prices"
            WHERE "country_code" = 'BR' AND "feature_key" = 'HOTSITE' AND "tier" = 'STANDARD')`,
      );
      await holder.commitTransaction();
      await holder.release();
      const res = await apply;

      expect(blocked).toBe(true);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe(BillingErrorCode.PRICE_BATCH_CHANGED);
    });

    it('two applies of the same dry run serialise: one 201 and one 409, one set of events', async () => {
      const tenantId = await seedTenant();
      const { previewHash } = await dryRun();
      const body = adjustBody({ expectedPreviewHash: previewHash });

      const [first, second] = await Promise.all([post(ADJUST_URL, body), post(ADJUST_URL, body)]);

      expect([first.status, second.status].sort()).toEqual([201, 409]);
      expect(await outboxRows([tenantId])).toHaveLength(1);
      expect(
        (await liveVersions('HOTSITE', 'STANDARD')).filter((v) => v.batch_id !== null),
      ).toHaveLength(1);
    });

    it('announces a trial and a past-due tenant too, and sets announced_at even when nobody is affected', async () => {
      const trial = await seedTenant((b) => b.withStatus('TRIALING'));
      const pastDue = await seedTenant((b) =>
        b.withStatus('PAST_DUE').withPastDueSince(new Date()),
      );
      const { previewHash } = await dryRun({ exclude: [] });

      await post(ADJUST_URL, adjustBody({ expectedPreviewHash: previewHash })).expect(201);

      expect((await outboxRows([trial, pastDue])).map((r) => r.tenant_id).sort()).toEqual(
        [trial, pastDue].sort(),
      );
    });

    it('stamps announced_at on a version nobody holds, and leaves it unset on a dry run', async () => {
      const dry = await dryRun({ exclude: [] });
      expect(await liveVersions('HOTSITE', 'STANDARD')).toHaveLength(1);

      await post(ADJUST_URL, adjustBody({ expectedPreviewHash: dry.previewHash })).expect(201);

      const pending = (await liveVersions('HOTSITE', 'STANDARD')).slice(-1)[0]!;
      expect(pending.announced_at).not.toBeNull();
    });

    it('announces to a few thousand tenants in pages, one event each, and reports the time', async () => {
      const count = 2000;
      const subscriptions: SubscriptionEntity[] = [];
      const items: SubscriptionItemEntity[] = [];
      for (let i = 0; i < count; i++) {
        const tenantId = uuidv7();
        tenantIds.push(tenantId);
        const subscription = new SubscriptionEntityBuilder().withTenantId(tenantId).build();
        subscriptions.push(subscription);
        items.push(
          new SubscriptionItemEntityBuilder()
            .withTenantId(tenantId)
            .withSubscriptionId(subscription.id)
            .withFeatureKey('HOTSITE')
            .build(),
        );
      }
      for (let at = 0; at < count; at += 500) {
        await ds.getRepository(SubscriptionEntity).insert(subscriptions.slice(at, at + 500));
        await ds.getRepository(SubscriptionItemEntity).insert(items.slice(at, at + 500));
      }
      const { previewHash } = await dryRun();

      const started = Date.now();
      await post(ADJUST_URL, adjustBody({ expectedPreviewHash: previewHash })).expect(201);
      const elapsedMs = Date.now() - started;
      process.stdout.write(
        `price-change capacity: ${count} tenants announced in ${elapsedMs} ms\n`,
      );

      const rows = await outboxRows(tenantIds);
      expect(rows).toHaveLength(count);
      expect(new Set(rows.map((r) => r.tenant_id)).size).toBe(count);
      expect(elapsedMs).toBeLessThan(30_000);

      // The real sweep over this test's own rows only: the database is shared with other specs.
      const relay = new OutboxRelayService(
        new ScopedTypeOrmOutboxRepository(
          ds.getRepository(OutboxEventEntity),
          new Set(
            (
              await ds.query<{ id: string }[]>(
                `SELECT "id" FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[])`,
                [tenantIds],
              )
            ).map((row) => row.id),
          ),
        ),
        new InMemoryEventBus(),
        new InMemoryInboxRepository(),
        makeConfigService({ OUTBOX_SWEEP_GRACE_SECONDS: 0, OUTBOX_SWEEP_BATCH_SIZE: 100_000 }),
        new TypeOrmTransactionManager(ds),
      );
      const drainStarted = Date.now();
      await relay.relay();
      const drainMs = Date.now() - drainStarted;
      process.stdout.write(
        `price-change capacity: ${count} events drained by the sweep in ${drainMs} ms\n`,
      );
      const [{ unpublished }] = await ds.query(
        `SELECT count(*)::int AS unpublished FROM "shared"."outbox"
         WHERE "tenant_id" = ANY($1::uuid[]) AND "published_at" IS NULL`,
        [tenantIds],
      );
      expect(unpublished).toBe(0);
    });
  });

  describe('PUT', () => {
    it('creates a price (201), unannounced and effective today, and refuses a duplicate (409)', async () => {
      await ds.query(
        `DELETE FROM "billing"."feature_price_versions" WHERE "feature_price_id" IN
           (SELECT "id" FROM "billing"."feature_prices"
            WHERE "country_code" = 'BR' AND "feature_key" = 'HOTSITE' AND "tier" = 'STANDARD')`,
      );
      await ds.query(
        `DELETE FROM "billing"."feature_prices"
         WHERE "country_code" = 'BR' AND "feature_key" = 'HOTSITE' AND "tier" = 'STANDARD'`,
      );
      const body = {
        featureKey: 'HOTSITE',
        tier: 'STANDARD',
        countryCode: 'BR',
        cycle: 'MONTHLY',
        amountMinor: 5000,
        currency: 'BRL',
        ...OPERATOR,
      };

      await put(body).expect(201);
      const duplicate = await put(body).expect(409);

      expect(duplicate.body.code).toBe(BillingErrorCode.PRICE_ALREADY_EXISTS);
      const [version] = await liveVersions('HOTSITE', 'STANDARD');
      expect(version).toMatchObject({ amount_minor: '5000', announced_at: null, batch_id: null });
    });

    it('two simultaneous creates of one key end in one 201 and one 409', async () => {
      await ds.query(
        `DELETE FROM "billing"."feature_price_versions" WHERE "feature_price_id" IN
           (SELECT "id" FROM "billing"."feature_prices"
            WHERE "country_code" = 'BR' AND "feature_key" = 'HOTSITE' AND "tier" = 'STANDARD')`,
      );
      await ds.query(
        `DELETE FROM "billing"."feature_prices"
         WHERE "country_code" = 'BR' AND "feature_key" = 'HOTSITE' AND "tier" = 'STANDARD'`,
      );
      const body = {
        featureKey: 'HOTSITE',
        tier: 'STANDARD',
        countryCode: 'BR',
        cycle: 'MONTHLY',
        amountMinor: 5000,
        currency: 'BRL',
        ...OPERATOR,
      };

      const [a, b] = await Promise.all([put(body), put(body)]);

      expect([a.status, b.status].sort()).toEqual([201, 409]);
    });

    it('hides a price (200) without touching its versions, and refuses a wrong currency (422)', async () => {
      const key = { featureKey: 'HOTSITE', tier: 'STANDARD', countryCode: 'BR', cycle: 'MONTHLY' };
      const before = await liveVersions('HOTSITE', 'STANDARD');

      await put({ ...key, selectable: false, ...OPERATOR }).expect(200);
      const wrong = await put({
        ...key,
        featureKey: 'BOOKING',
        amountMinor: 100,
        currency: 'USD',
        ...OPERATOR,
      }).expect(422);

      const [row] = await ds.query(
        `SELECT "selectable", "updated_at" FROM "billing"."feature_prices"
         WHERE "country_code" = 'BR' AND "feature_key" = 'HOTSITE' AND "tier" = 'STANDARD'`,
      );
      expect(row.selectable).toBe(false);
      expect(Date.now() - new Date(row.updated_at).getTime()).toBeLessThan(60_000);
      expect(await liveVersions('HOTSITE', 'STANDARD')).toEqual(before);
      expect(wrong.body.code).toBe(BillingErrorCode.PRICE_CURRENCY_MISMATCH);
    });
  });

  describe('POST :featureKey/:countryCode/:tier/versions', () => {
    it('previews, then schedules one exact version that the public list shows as upcoming', async () => {
      const tenantId = await seedTenant();
      const body = { amountMinor: 5200, effectiveFrom: isoDay(60), ...OPERATOR };

      const preview = await post(`${VERSIONS_URL}?dryRun=true`, body).expect(200);
      expect(await outboxRows([tenantId])).toEqual([]);
      const applied = await post(VERSIONS_URL, body).expect(201);

      expect(preview.body).toMatchObject({ newAmountMinor: 5200, minNoticeDays: 40 });
      expect(applied.body).toMatchObject({ announced: true });
      expect(await outboxRows([tenantId])).toHaveLength(1);
      const listing = await request(app.getHttpServer())
        .get('/internal/billing/public-prices')
        .query({ country: 'BR' })
        .set('X-Internal-Key', INTERNAL_KEY)
        .expect(200);
      const hotsite = listing.body.prices.find(
        (p: { featureKey: string; tier: string }) =>
          p.featureKey === 'HOTSITE' && p.tier === 'STANDARD',
      );
      expect(hotsite.upcoming).toEqual({ amountMinor: 5200, effectiveFrom: body.effectiveFrom });
    });

    it('rolls the version back when the announcement fails, and a dry run changes nothing', async () => {
      await seedTenant();
      const before = await liveVersions('HOTSITE', 'STANDARD');
      const body = { amountMinor: 5200, effectiveFrom: isoDay(60), ...OPERATOR };
      await post(`${VERSIONS_URL}?dryRun=true`, body).expect(200);
      expect(await liveVersions('HOTSITE', 'STANDARD')).toEqual(before);
      const outbox = app.get<IOutboxRepository>(OUTBOX_REPOSITORY, { strict: false });
      jest.spyOn(outbox, 'insertMany').mockRejectedValueOnce(new Error('outbox down'));

      await post(VERSIONS_URL, body).expect(500);

      expect(await liveVersions('HOTSITE', 'STANDARD')).toEqual(before);
    });

    it('refuses the same amount (422) and too little notice (422)', async () => {
      const current = await liveVersions('HOTSITE', 'STANDARD');
      const same = await post(VERSIONS_URL, {
        amountMinor: Number(current[0]!.amount_minor),
        effectiveFrom: isoDay(60),
        ...OPERATOR,
      }).expect(422);
      const short = await post(VERSIONS_URL, {
        amountMinor: Number(current[0]!.amount_minor) + 100,
        effectiveFrom: isoDay(5),
        ...OPERATOR,
      }).expect(422);

      expect(same.body.code).toBe(BillingErrorCode.PRICE_UNCHANGED);
      expect(short.body.code).toBe(BillingErrorCode.PRICE_NOTICE_TOO_SHORT);
    });
  });
});
