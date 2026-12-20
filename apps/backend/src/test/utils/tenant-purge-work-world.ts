import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  ITenantPurgeJobRepository,
  TENANT_PURGE_JOB_REPOSITORY,
} from '../../contexts/billing/application/ports/tenant-purge-job-repository.port';
import { TenantPurgeJobBuilder } from '../builders/billing/tenant-purge-job.builder';
import { uuidv7 } from '../../shared/domain/uuid-v7';
import { getActiveEntityManager } from '../../shared/infrastructure/transaction-context';
import { OUTBOX_PUBLISHER } from '../../shared/ports/outbox-publisher.port';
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
import {
  ITenantPurgeFailureRecorder,
  TENANT_PURGE_FAILURE_RECORDER,
} from '../../shared/ports/tenant-purge-failure-recorder.port';
import { TenantPurgeRequested } from '../../shared/purge/events/tenant-purge-requested.event';
import type { PurgeParticipant } from '../../shared/purge/purge-participants';
import {
  TenantPurgeParticipantHandler,
  type TenantPurgePhaseEvent,
} from '../../shared/purge/tenant-purge-participant.handler';
import { TenantPurgeWorkService } from '../../shared/purge/tenant-purge-work.service';
import type {
  ExecuteTenantPurgeWorkInput,
  TenantPurgeWorkKey,
} from '../../shared/purge/tenant-purge-work.types';
import { FailingOnceOutboxPublisher } from '../infrastructure/failing-once-outbox-publisher';
import type { RoutingInMemoryEventBus } from '../infrastructure/routing-in-memory-event-bus';
import { createBillingIntegrationApp } from './billing-integration-app';
import { deleteOutboxRows, findOutboxRows, type OutboxRowView } from './outbox-rows';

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
  outboxRows(tenantId: string, eventName?: string): Promise<OutboxRowView[]>;
  /** The app's advanceable clock (local env), to spend a time budget or expire a lease. */
  clock: AdvanceableClock;
  /** A real table with a `tenant_id`, for erasure against Postgres. */
  probe(table: string): ProbeTable;
  /** A participant handler running `work` through the real kit, recording a permanent failure on the real job. */
  participant(
    participant: PurgeParticipant,
    work: ExecuteTenantPurgeWorkInput['work'],
  ): TestParticipant;
  cleanup(): Promise<void>;
}

/** A participant handler the way S05-S12 write one, over the real kit and the real Billing recorder. */
export interface TestParticipant {
  /** Delivers `TenantPurgeRequested` for the key's job to the handler, as Pub/Sub would. */
  deliver(key: TenantPurgeWorkKey, correlationId?: string): Promise<void>;
}

class WorldParticipantHandler extends TenantPurgeParticipantHandler<TenantPurgeWorkKey> {
  constructor(
    eventBus: RoutingInMemoryEventBus,
    recorder: ITenantPurgeFailureRecorder,
    private readonly service: TenantPurgeWorkService,
    protected readonly participant: PurgeParticipant,
    private readonly work: ExecuteTenantPurgeWorkInput['work'],
  ) {
    super(eventBus, recorder);
  }

  // Never subscribed: the world delivers events by hand, so no consumer name enters the catalog.
  onModuleInit(): void {}

  protected toInput(event: TenantPurgePhaseEvent): TenantPurgeWorkKey & { correlationId: string } {
    return {
      tenantId: event.tenantId,
      jobId: event.data.purgeJobId,
      participant: this.participant,
      correlationId: event.correlationId,
    };
  }

  protected execute(input: TenantPurgeWorkKey & { correlationId: string }): Promise<unknown> {
    return this.service.execute({
      ...input,
      phase: { kind: 'REQUESTED', reason: 'OPERATOR_REQUEST' },
      work: this.work,
    });
  }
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
  const { app, ds, eventBus } = await createBillingIntegrationApp({ failableOutbox: true });
  const outbox = app.get<FailingOnceOutboxPublisher>(OUTBOX_PUBLISHER);
  const jobRepo = app.get<ITenantPurgeJobRepository>(TENANT_PURGE_JOB_REPOSITORY);
  const tenants: string[] = [];

  return {
    app,
    ds,
    eventBus,
    service: app.get(TenantPurgeWorkService),
    outbox,
    clock: app.get<AdvanceableClock>(CLOCK),
    outboxRows: (tenantId, eventName) => findOutboxRows(ds, { tenantIds: [tenantId], eventName }),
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
    participant: (participant, work) => {
      const handler = new WorldParticipantHandler(
        eventBus,
        app.get<ITenantPurgeFailureRecorder>(TENANT_PURGE_FAILURE_RECORDER),
        app.get(TenantPurgeWorkService),
        participant,
        work,
      );
      return {
        deliver: (key, correlationId = 'corr-participant') =>
          handler.handle(
            new TenantPurgeRequested(key.tenantId, correlationId, {
              purgeJobId: key.jobId,
              reason: 'OPERATOR_REQUEST',
            }),
          ),
      };
    },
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
      await deleteOutboxRows(ds, tenants);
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
