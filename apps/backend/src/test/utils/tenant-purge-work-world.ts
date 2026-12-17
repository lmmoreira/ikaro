import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { OutboxPublisher } from '../../shared/infrastructure/outbox/outbox-publisher';
import { OutboxRelayService } from '../../shared/infrastructure/outbox/outbox-relay.service';
import {
  ITenantPurgeJobRepository,
  TENANT_PURGE_JOB_REPOSITORY,
} from '../../contexts/billing/application/ports/tenant-purge-job-repository.port';
import { TenantPurgeJobBuilder } from '../builders/billing/tenant-purge-job.builder';
import { uuidv7 } from '../../shared/domain/uuid-v7';
import { getActiveEntityManager } from '../../shared/infrastructure/transaction-context';
import { OUTBOX_PUBLISHER } from '../../shared/ports/outbox-publisher.port';
import { IOutboxRepository, OUTBOX_REPOSITORY } from '../../shared/ports/outbox-repository.port';
import { AdvanceableClock } from '../../shared/infrastructure/clock/advanceable-clock.adapter';
import { CLOCK } from '../../shared/ports/clock.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../shared/ports/transaction-manager.port';
import {
  ITenantPurgeWorkRepository,
  TENANT_PURGE_WORK_REPOSITORY,
} from '../../shared/ports/tenant-purge-work-repository.port';
import { TenantPurgeWorkService } from '../../shared/purge/tenant-purge-work.service';
import type { TenantPurgeWorkKey } from '../../shared/purge/tenant-purge-work.types';
import { FailingOnceOutboxPublisher } from '../infrastructure/failing-once-outbox-publisher';
import type { RoutingInMemoryEventBus } from '../infrastructure/routing-in-memory-event-bus';
import { createBillingIntegrationApp } from './billing-integration-app';

/**
 * The real kit against the shared Testcontainers database (M27-S04 integration and lock specs):
 * the Billing integration app already boots `TenantPurgeKitModule`, and a tenant gets a real
 * `billing.tenant_purge_jobs` row because the work table has a composite FK to it.
 */
export interface TenantPurgeWorkWorld {
  app: INestApplication;
  ds: DataSource;
  eventBus: RoutingInMemoryEventBus;
  service: TenantPurgeWorkService;
  workRepo: ITenantPurgeWorkRepository;
  jobRepo: ITenantPurgeJobRepository;
  txManager: ITransactionManager;
  /** Creates a `REQUESTED` job for a fresh tenant and returns the work key for a participant. */
  seedJob(participant?: TenantPurgeWorkKey['participant']): Promise<TenantPurgeWorkKey>;
  workRow(key: TenantPurgeWorkKey): Promise<Record<string, unknown> | undefined>;
  /** Fails the next outbox publish, to prove a failure after a write rolls the transaction back. */
  outbox: FailingOnceOutboxPublisher;
  /** Persisted `shared.outbox` rows of one tenant, oldest first. */
  outboxRows(tenantId: string, eventName?: string): Promise<OutboxRow[]>;
  /** The app's advanceable clock (local env), to spend a time budget or expire a lease. */
  clock: AdvanceableClock;
  /** A real table with a `tenant_id`, for erasure against Postgres. */
  probe(table: string): ProbeTable;
  cleanup(): Promise<void>;
}

export interface OutboxRow {
  readonly id: string;
  readonly event_name: string;
  readonly payload: Record<string, unknown>;
}

export interface ProbeTable {
  create(): Promise<void>;
  drop(): Promise<void>;
  seed(tenantId: string, rows: number): Promise<void>;
  count(tenantId: string): Promise<number>;
  /** One bounded batch; joins the ambient transaction like a participant's eraser adapter. */
  deleteBatch(tenantId: string, limit: number): Promise<number>;
}

export async function createTenantPurgeWorkWorld(): Promise<TenantPurgeWorkWorld> {
  const outbox = new FailingOnceOutboxPublisher();
  const { app, ds, eventBus } = await createBillingIntegrationApp({
    overrideProviders: [{ provide: OUTBOX_PUBLISHER, useValue: outbox }],
  });
  // The app's own repository, relay and config: the row is written in the caller's transaction
  // exactly as in production (inline dispatch follows the app's config), so a spec reads persisted
  // rows and a rollback leaves none.
  outbox.delegate = new OutboxPublisher(
    app.get<IOutboxRepository>(OUTBOX_REPOSITORY, { strict: false }),
    app.get(OutboxRelayService, { strict: false }),
    app.get(ConfigService),
  );
  const jobRepo = app.get<ITenantPurgeJobRepository>(TENANT_PURGE_JOB_REPOSITORY);
  const tenants: string[] = [];

  return {
    app,
    ds,
    eventBus,
    service: app.get(TenantPurgeWorkService),
    outbox,
    clock: app.get<AdvanceableClock>(CLOCK),
    async outboxRows(tenantId, eventName) {
      return (await ds.query(
        `SELECT "id", "event_name", "payload" FROM "shared"."outbox" WHERE "tenant_id" = $1 AND ($2::text IS NULL OR "event_name" = $2) ORDER BY "created_at", "id"`,
        [tenantId, eventName ?? null],
      )) as OutboxRow[];
    },
    probe: (table) => ({
      create: async () => {
        await ds.query(
          `CREATE TABLE IF NOT EXISTS "shared"."${table}" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenant_id" UUID NOT NULL)`,
        );
      },
      drop: async () => {
        await ds.query(`DROP TABLE IF EXISTS "shared"."${table}"`);
      },
      seed: async (tenantId, rows) => {
        await ds.query(
          `INSERT INTO "shared"."${table}" ("tenant_id") SELECT $1 FROM generate_series(1, $2)`,
          [tenantId, rows],
        );
      },
      count: async (tenantId) => {
        const rows = (await ds.query(
          `SELECT count(*)::int AS n FROM "shared"."${table}" WHERE "tenant_id" = $1`,
          [tenantId],
        )) as Array<{ n: number }>;
        return rows[0]?.n ?? 0;
      },
      deleteBatch: async (tenantId, limit) => {
        const manager = getActiveEntityManager();
        if (!manager) throw new Error('deleteBatch must join the kit transaction');
        // A CTE, because TypeORM's `query()` answers a bare `DELETE … RETURNING` as `[rows, count]`.
        const result = (await manager.query(
          `WITH "d" AS (DELETE FROM "shared"."${table}" WHERE "ctid" IN (SELECT "ctid" FROM "shared"."${table}" WHERE "tenant_id" = $1 LIMIT $2) RETURNING 1) SELECT count(*)::int AS "n" FROM "d"`,
          [tenantId, limit],
        )) as Array<{ n: number }>;
        return result[0]?.n ?? 0;
      },
    }),
    workRepo: app.get<ITenantPurgeWorkRepository>(TENANT_PURGE_WORK_REPOSITORY),
    jobRepo,
    txManager: app.get<ITransactionManager>(TRANSACTION_MANAGER),
    async seedJob(participant = 'BOOKING') {
      const tenantId = uuidv7();
      tenants.push(tenantId);
      const job = new TenantPurgeJobBuilder().withTenantId(tenantId).buildNew();
      await jobRepo.save(job);
      return { tenantId, jobId: job.id, participant };
    },
    async workRow(key) {
      const rows = (await ds.query(
        `SELECT * FROM "shared"."tenant_purge_work" WHERE "tenant_id" = $1 AND "job_id" = $2 AND "participant" = $3`,
        [key.tenantId, key.jobId, key.participant],
      )) as Record<string, unknown>[];
      return rows[0];
    },
    async cleanup() {
      // Inline dispatch is on, as in the app: the audit-log consumer claimed these events in the inbox.
      await ds.query(
        `DELETE FROM "shared"."inbox" WHERE "event_id" IN (SELECT "id" FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[]))`,
        [tenants],
      );
      await ds.query(`DELETE FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[])`, [
        tenants,
      ]);
      for (const tenantId of tenants) {
        await ds.query(`DELETE FROM "shared"."tenant_purge_work" WHERE "tenant_id" = $1`, [
          tenantId,
        ]);
        await ds.query(`DELETE FROM "billing"."tenant_purge_steps" WHERE "tenant_id" = $1`, [
          tenantId,
        ]);
        await ds.query(`DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = $1`, [
          tenantId,
        ]);
      }
      await app.close();
    },
  };
}
