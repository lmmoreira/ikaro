// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { PURGE_PARTICIPANTS } from '../../../../shared/purge/purge-participants';
import { PURGE_REASONS } from '../../../../shared/purge/purge-reason';
import {
  TenantPurgeJobEntityBuilder,
  TenantPurgeStepEntityBuilder,
} from '../../../../test/builders/billing';
import { AdvanceableClock } from '../../../../shared/infrastructure/clock/advanceable-clock.adapter';
import { CLOCK } from '../../../../shared/ports/clock.port';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import {
  ITenantPurgeJobRepository,
  TENANT_PURGE_JOB_REPOSITORY,
} from '../../application/ports/tenant-purge-job-repository.port';
import { PurgeInProgressError } from '../../domain/errors/purge.errors';
import { TenantPurgeJobBuilder } from '../../../../test/builders/billing/tenant-purge-job.builder';
import { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';
import { PURGE_JOB_STATUSES } from '../../domain/tenant-purge-job.types';
import { TenantPurgeJobEntity } from '../entities/tenant-purge-job.entity';
import { TenantPurgeStepEntity } from '../entities/tenant-purge-step.entity';

const T0 = new Date('2026-12-01T10:00:00.000Z');

describe('TypeOrmTenantPurgeJobRepository (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let repo: ITenantPurgeJobRepository;
  let txManager: ITransactionManager;
  // A fresh tenant per scenario; its rows are deleted after each test (steps first: the FK has no cascade).
  const tenants: string[] = [];

  const newTenant = (): string => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    return tenantId;
  };
  const newJob = (tenantId: string, now = T0): TenantPurgeJob =>
    new TenantPurgeJobBuilder().withTenantId(tenantId).withRequestedAt(now).buildNew();

  // TypeORM cannot type the free-form JSONB `metadata` in `insert()`; the same cast the repository uses.
  const insertStep = (step: TenantPurgeStepEntity) =>
    ds
      .getRepository(TenantPurgeStepEntity)
      .insert(step as QueryDeepPartialEntity<TenantPurgeStepEntity>);

  beforeAll(async () => {
    ({ app, ds } = await createBillingIntegrationApp());
    repo = app.get<ITenantPurgeJobRepository>(TENANT_PURGE_JOB_REPOSITORY);
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
  });

  afterEach(async () => {
    const ids = tenants.length > 0 ? tenants : [uuidv7()];
    await ds.query(`DELETE FROM "billing"."tenant_purge_steps" WHERE "tenant_id" = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = ANY($1)`, [ids]);
    tenants.length = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  it('stamps updated_at from the injected clock on every save, and the aggregate carries it back', async () => {
    const clock = app.get<AdvanceableClock>(CLOCK);
    try {
      const tenantId = newTenant();
      const job = newJob(tenantId);
      await repo.save(job);
      const first = (await repo.findById(tenantId, job.id))!.updatedAt;
      expect(job.updatedAt).toEqual(first);

      clock.advanceBy(2 * 60 * 60 * 1000);
      await txManager.run(async () => {
        const locked = await repo.findByIdForUpdate(tenantId, job.id);
        await repo.save(locked!);
      });

      const second = (await repo.findById(tenantId, job.id))!.updatedAt;
      expect(second.getTime() - first.getTime()).toBeGreaterThanOrEqual(2 * 60 * 60 * 1000);
    } finally {
      clock.reset();
    }
  });

  it('operator_audit accepts RETRY_PURGE and still refuses an unknown action (migration 1748500000060)', async () => {
    const tenantId = newTenant();
    const insert = (action: string) =>
      ds.query(
        `INSERT INTO "billing"."operator_audit" ("id", "tenant_id", "actor", "action", "payload", "occurred_at") VALUES ($1, $2, 'ana', $3, '{}'::jsonb, now())`,
        [uuidv7(), tenantId, action],
      );
    await expect(insert('RETRY_PURGE')).resolves.toBeDefined();
    await expect(insert('DEACTIVATE_TENANT')).rejects.toThrow(/CHK_billing_operator_audit_action/);
    await ds.query(`DELETE FROM "billing"."operator_audit" WHERE "tenant_id" = $1`, [tenantId]);
  });

  it('persists a new job and reads it back as the latest of its tenant', async () => {
    const tenantId = newTenant();
    const job = newJob(tenantId);

    await repo.save(job);
    const found = await repo.findLatestByTenant(tenantId);

    expect(found).toMatchObject({
      id: job.id,
      tenantId,
      reason: 'OPERATOR_REQUEST',
      status: 'REQUESTED',
      completedAt: null,
      lastError: null,
      isNew: false,
    });
    expect(found?.requestedAt).toEqual(T0);
    expect(found?.steps).toEqual([]);
  });

  describe('B-Q1: one in-flight job per tenant', () => {
    it('rejects a second in-flight job with PurgeInProgressError and leaves the first intact', async () => {
      const tenantId = newTenant();
      const first = newJob(tenantId);
      await repo.save(first);

      await expect(repo.save(newJob(tenantId))).rejects.toBeInstanceOf(PurgeInProgressError);

      expect(await ds.getRepository(TenantPurgeJobEntity).countBy({ tenantId })).toBe(1);
      expect((await repo.findLatestByTenant(tenantId))?.id).toBe(first.id);
    });

    it.each(['IN_PROGRESS', 'FAILED'] as const)(
      'a %s job still blocks a new one',
      async (status) => {
        const tenantId = newTenant();
        await ds
          .getRepository(TenantPurgeJobEntity)
          .insert(
            new TenantPurgeJobEntityBuilder().withTenantId(tenantId).withStatus(status).build(),
          );

        await expect(repo.save(newJob(tenantId))).rejects.toBeInstanceOf(PurgeInProgressError);
      },
    );

    it('allows a new job once the earlier one is COMPLETED, and the newest is the latest', async () => {
      const tenantId = newTenant();
      await ds.getRepository(TenantPurgeJobEntity).insert(
        new TenantPurgeJobEntityBuilder()
          .withTenantId(tenantId)
          .withStatus('COMPLETED')
          .withCompletedAt(T0)
          .withRequestedAt(new Date(T0.getTime() - 3_600_000))
          .build(),
      );
      const next = newJob(tenantId);

      await repo.save(next);

      expect((await repo.findLatestByTenant(tenantId))?.id).toBe(next.id);
    });

    it('does not block another tenant', async () => {
      await repo.save(newJob(newTenant()));

      await expect(repo.save(newJob(newTenant()))).resolves.toBeUndefined();
    });
  });

  describe('findLatestByTenant', () => {
    it('orders by (requested_at, id): the newer request wins, and the higher id breaks a tie', async () => {
      const tenantId = newTenant();
      const insert = (id: string, requestedAt: Date) =>
        ds
          .getRepository(TenantPurgeJobEntity)
          .insert(
            new TenantPurgeJobEntityBuilder()
              .withId(id)
              .withTenantId(tenantId)
              .withStatus('COMPLETED')
              .withCompletedAt(requestedAt)
              .withRequestedAt(requestedAt)
              .build(),
          );
      const low = '00000000-0000-7000-8000-000000000001';
      const high = '00000000-0000-7000-8000-000000000002';
      const older = '00000000-0000-7000-8000-000000000003';
      // `low` goes in after `high` is NOT the order here: heap order would hand back `low` first,
      // so only the `id DESC` tie-break can return `high`.
      await insert(older, new Date(T0.getTime() - 86_400_000));
      await insert(low, T0);
      await insert(high, T0);

      expect((await repo.findLatestByTenant(tenantId))?.id).toBe(high);
    });

    it('answers null for a tenant without jobs', async () => {
      expect(await repo.findLatestByTenant(newTenant())).toBeNull();
    });

    it("tenant isolation: another tenant never reads this tenant's job", async () => {
      const tenantA = newTenant();
      const tenantB = newTenant();
      const job = newJob(tenantA);
      await repo.save(job);

      expect(await repo.findLatestByTenant(tenantB)).toBeNull();
      expect(await txManager.run(() => repo.findByIdForUpdate(tenantB, job.id))).toBeNull();
      expect(await txManager.run(() => repo.findByIdForUpdate(tenantA, job.id))).not.toBeNull();
    });
  });

  describe('findLatestByTenantIds (the owner list, M27-S18)', () => {
    const insertJob = (tenantId: string, id: string, requestedAt: Date, status = 'COMPLETED') =>
      ds.getRepository(TenantPurgeJobEntity).insert(
        new TenantPurgeJobEntityBuilder()
          .withId(id)
          .withTenantId(tenantId)
          .withStatus(status)
          .withCompletedAt(status === 'COMPLETED' ? requestedAt : null)
          .withRequestedAt(requestedAt)
          .build(),
      );

    it('returns the newest job of each tenant: the id breaks a tie, and an older COMPLETED job loses to a newer in-flight one', async () => {
      const tied = newTenant();
      const reopened = newTenant();
      await insertJob(tied, '00000000-0000-7000-8000-000000000001', T0);
      await insertJob(tied, '00000000-0000-7000-8000-000000000002', T0);
      await insertJob(
        reopened,
        '00000000-0000-7000-8000-000000000003',
        new Date(T0.getTime() - 86_400_000),
      );
      await insertJob(reopened, '00000000-0000-7000-8000-000000000004', T0, 'IN_PROGRESS');

      const jobs = await repo.findLatestByTenantIds([tied, reopened]);
      const byTenant = new Map(jobs.map((job) => [job.tenantId, job]));

      expect(jobs).toHaveLength(2);
      expect(byTenant.get(tied)?.id).toBe('00000000-0000-7000-8000-000000000002');
      expect(byTenant.get(reopened)?.id).toBe('00000000-0000-7000-8000-000000000004');
      expect(byTenant.get(reopened)?.status).toBe('IN_PROGRESS');
    });

    it('maps each job its own steps and metadata, and leaves a tenant with no job out', async () => {
      const withSteps = newTenant();
      const other = newTenant();
      const none = newTenant();
      const jobA = '00000000-0000-7000-8000-0000000000a1';
      const jobB = '00000000-0000-7000-8000-0000000000b1';
      await insertJob(withSteps, jobA, T0, 'IN_PROGRESS');
      await insertJob(other, jobB, T0, 'IN_PROGRESS');
      await insertStep(
        new TenantPurgeStepEntityBuilder()
          .withTenantId(withSteps)
          .withJobId(jobA)
          .withParticipant('PROVIDER')
          .withCompletedAt(T0)
          .withMetadata({ counts: {}, metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED' } })
          .build(),
      );
      await insertStep(
        new TenantPurgeStepEntityBuilder()
          .withTenantId(other)
          .withJobId(jobB)
          .withParticipant('BOOKING')
          .withCompletedAt(T0)
          .build(),
      );

      const jobs = await repo.findLatestByTenantIds([withSteps, other, none]);
      const byTenant = new Map(jobs.map((job) => [job.tenantId, job]));

      expect(jobs).toHaveLength(2);
      expect(byTenant.get(withSteps)?.steps.map((s) => s.participant)).toEqual(['PROVIDER']);
      expect(byTenant.get(withSteps)?.steps[0]?.metadata).toEqual({
        warning: 'OPEN_CHARGES_NOT_CANCELLED',
      });
      expect(byTenant.get(other)?.steps.map((s) => s.participant)).toEqual(['BOOKING']);
    });

    it("tenant isolation: another tenant's id never returns this tenant's job, and no ids read nothing", async () => {
      const tenantA = newTenant();
      const tenantB = newTenant();
      await repo.save(newJob(tenantA));

      expect(await repo.findLatestByTenantIds([tenantB])).toEqual([]);
      expect(await repo.findLatestByTenantIds([])).toEqual([]);
    });
  });

  describe('closed value sets', () => {
    it.each(PURGE_REASONS)('persists and reloads the reason %s', async (reason) => {
      const tenantId = newTenant();
      await repo.save(TenantPurgeJob.create({ tenantId, reason, now: T0 }));

      expect((await repo.findLatestByTenant(tenantId))?.reason).toBe(reason);
    });

    it.each(PURGE_JOB_STATUSES)('persists and reloads the status %s', async (status) => {
      const tenantId = newTenant();
      await ds.getRepository(TenantPurgeJobEntity).insert(
        new TenantPurgeJobEntityBuilder()
          .withTenantId(tenantId)
          .withStatus(status)
          .withCompletedAt(status === 'COMPLETED' ? T0 : null)
          .build(),
      );

      expect((await repo.findLatestByTenant(tenantId))?.status).toBe(status);
    });

    it.each(PURGE_PARTICIPANTS)('persists and reloads a step of participant %s', async (p) => {
      const tenantId = newTenant();
      const job = newJob(tenantId);
      // PLATFORM is the root: a job that has not seen the other eight cannot record it, so the
      // row is seeded to prove only that the stored CHECK accepts the value and it reads back.
      await repo.save(job);
      await insertStep(
        new TenantPurgeStepEntityBuilder()
          .withTenantId(tenantId)
          .withJobId(job.id)
          .withParticipant(p)
          .build(),
      );

      expect((await repo.findLatestByTenant(tenantId))?.steps.map((s) => s.participant)).toEqual([
        p,
      ]);
    });

    it('rejects a participant outside the closed set at the database', async () => {
      const tenantId = newTenant();
      const job = newJob(tenantId);
      await repo.save(job);

      await expect(
        insertStep(
          new TenantPurgeStepEntityBuilder()
            .withTenantId(tenantId)
            .withJobId(job.id)
            .withParticipant('UNKNOWN')
            .build(),
        ),
      ).rejects.toThrow(/chk_billing_tenant_purge_steps_participant|check constraint/i);
    });

    it('rejects a step whose job belongs to another tenant (composite FK)', async () => {
      const tenantA = newTenant();
      const tenantB = newTenant();
      const job = newJob(tenantA);
      await repo.save(job);

      await expect(
        insertStep(
          new TenantPurgeStepEntityBuilder().withTenantId(tenantB).withJobId(job.id).build(),
        ),
      ).rejects.toThrow(/foreign key/i);
    });
  });

  describe('saving a loaded job', () => {
    it('persists the nested counts and metadata of a recorded step and reads them back', async () => {
      const tenantId = newTenant();
      const job = newJob(tenantId);
      job.recordStep('PROVIDER', T0, {
        counts: { charges: 3 },
        metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: ['c-1', 'c-2'] },
      });
      job.recordStep('BOOKING', T0, { counts: { bookings: 7 } });

      await repo.save(job);
      const found = await repo.findLatestByTenant(tenantId);

      expect(found?.status).toBe('IN_PROGRESS');
      const byParticipant = Object.fromEntries((found?.steps ?? []).map((s) => [s.participant, s]));
      expect(byParticipant['PROVIDER']).toMatchObject({
        counts: { charges: 3 },
        metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds: ['c-1', 'c-2'] },
      });
      expect(byParticipant['BOOKING']).toMatchObject({ counts: { bookings: 7 }, metadata: null });
      const [{ metadata }] = await ds.query<{ metadata: unknown }[]>(
        `SELECT metadata FROM "billing"."tenant_purge_steps" WHERE tenant_id = $1 AND participant = 'BOOKING'`,
        [tenantId],
      );
      expect(metadata).toEqual({ counts: { bookings: 7 } });
    });

    it('a status-only save persists FAILED with its error, then the retry, then COMPLETED', async () => {
      const tenantId = newTenant();
      await repo.save(newJob(tenantId));
      const failed = await txManager.run(async () => {
        const job = await repo.findLatestByTenant(tenantId);
        job?.markFailed('NO_PROGRESS');
        if (job) await repo.save(job);
        return job;
      });
      expect(await repo.findLatestByTenant(tenantId)).toMatchObject({
        status: 'FAILED',
        lastError: 'NO_PROGRESS',
      });

      await txManager.run(async () => {
        const job = await repo.findByIdForUpdate(tenantId, failed?.id ?? '');
        job?.retry();
        if (job) await repo.save(job);
      });
      expect(await repo.findLatestByTenant(tenantId)).toMatchObject({
        status: 'IN_PROGRESS',
        lastError: null,
      });
    });

    it('completes: all nine steps persist, completed_at is stored and the job is COMPLETED', async () => {
      const tenantId = newTenant();
      const created = newJob(tenantId);
      await repo.save(created);
      const completedAt = new Date(T0.getTime() + 60_000);

      await txManager.run(async () => {
        const job = await repo.findByIdForUpdate(tenantId, created.id);
        if (!job) throw new Error('job missing');
        PURGE_PARTICIPANTS.filter((p) => p !== 'PLATFORM').forEach((p) =>
          job.recordStep(p, T0, { counts: {} }),
        );
        job.recordStep('PLATFORM', completedAt, { counts: { tenants: 1 } });
        await repo.save(job);
      });

      const found = await repo.findLatestByTenant(tenantId);
      expect(found?.status).toBe('COMPLETED');
      expect(found?.completedAt).toEqual(completedAt);
      expect(found?.steps).toHaveLength(9);
    });

    it('a step saved twice is inserted once and the first counts win (append-only)', async () => {
      const tenantId = newTenant();
      const created = newJob(tenantId);
      await repo.save(created);

      const record = (rows: number) =>
        txManager.run(async () => {
          const job = await repo.findByIdForUpdate(tenantId, created.id);
          if (!job) throw new Error('job missing');
          // A replayed delivery: the loaded job has no such step yet in this stale copy.
          job.recordStep('BOOKING', T0, { counts: { rows } });
          await repo.save(job);
        });
      await record(1);
      // Force the second save to carry the step again: a stale aggregate that never saw the first.
      await txManager.run(async () => {
        const stale = TenantPurgeJob.reconstitute({
          id: created.id,
          tenantId,
          reason: 'OPERATOR_REQUEST',
          status: 'IN_PROGRESS',
          requestedAt: T0,
          completedAt: null,
          lastError: null,
          updatedAt: T0,
          steps: [],
        });
        stale.recordStep('BOOKING', T0, { counts: { rows: 99 } });
        await repo.save(stale);
      });

      const steps = await ds.getRepository(TenantPurgeStepEntity).findBy({ tenantId });
      expect(steps).toHaveLength(1);
      expect(steps[0].metadata).toEqual({ counts: { rows: 1 } });
    });
  });

  describe('saving a job again and across tenants', () => {
    it('saving the same instance twice updates it instead of inserting a second job', async () => {
      const tenantId = newTenant();
      const job = newJob(tenantId);
      await repo.save(job);
      job.recordStep('BOOKING', T0, { counts: {} });

      await repo.save(job);

      expect(await ds.getRepository(TenantPurgeJobEntity).countBy({ tenantId })).toBe(1);
      const found = await repo.findLatestByTenant(tenantId);
      expect(found?.status).toBe('IN_PROGRESS');
      expect(found?.steps.map((s) => s.participant)).toEqual(['BOOKING']);
    });

    it('an update stamps updated_at', async () => {
      const tenantId = newTenant();
      const job = newJob(tenantId);
      await repo.save(job);
      const read = () =>
        ds
          .getRepository(TenantPurgeJobEntity)
          .findOneByOrFail({ tenantId })
          .then((e) => e.updatedAt);
      const before = await read();

      job.markFailed('NO_PROGRESS');
      await repo.save(job);

      expect((await read()).getTime()).toBeGreaterThan(before.getTime());
    });

    it("tenant isolation on write: a job carrying tenant B and the id of tenant A's job changes nothing", async () => {
      const tenantA = newTenant();
      const tenantB = newTenant();
      const jobA = newJob(tenantA);
      await repo.save(jobA);
      const forged = TenantPurgeJob.reconstitute({
        id: jobA.id,
        tenantId: tenantB,
        reason: 'OPERATOR_REQUEST',
        status: 'REQUESTED',
        requestedAt: T0,
        completedAt: null,
        lastError: null,
        updatedAt: T0,
        steps: [],
      });
      forged.markFailed('FORGED');

      await repo.save(forged);

      expect(await repo.findLatestByTenant(tenantA)).toMatchObject({
        status: 'REQUESTED',
        lastError: null,
      });
    });
  });

  describe('findById (no lock, M27-S04 admission)', () => {
    it("reads the tenant's own job with its steps outside a transaction, and another tenant's id answers null", async () => {
      const tenantId = newTenant();
      const job = newJob(tenantId);
      job.recordStep('BOOKING', T0, { counts: { bookings: 2 } });
      await repo.save(job);

      const found = await repo.findById(tenantId, job.id);
      expect(found?.id).toBe(job.id);
      expect(found?.steps.map((step) => step.participant)).toEqual(['BOOKING']);
      expect(await repo.findById(newTenant(), job.id)).toBeNull();
    });

    it('picks the requested job, not the latest one, when the tenant has several', async () => {
      const tenantId = newTenant();
      const first = newJob(tenantId);
      await repo.save(first);
      await ds.query(
        `UPDATE "billing"."tenant_purge_jobs" SET "status" = 'COMPLETED', "completed_at" = $3 WHERE "tenant_id" = $1 AND "id" = $2`,
        [tenantId, first.id, T0],
      );
      const second = newJob(tenantId, new Date(T0.getTime() + 60_000));
      await repo.save(second);

      expect((await repo.findById(tenantId, first.id))?.id).toBe(first.id);
      expect((await repo.findLatestByTenant(tenantId))?.id).toBe(second.id);
    });
  });

  describe('findByIdForUpdate (B-J1)', () => {
    it('answers null for a job that does not exist', async () => {
      const tenantId = newTenant();

      expect(await txManager.run(() => repo.findByIdForUpdate(tenantId, uuidv7()))).toBeNull();
    });

    it('refuses to run outside a transaction', async () => {
      await expect(repo.findByIdForUpdate(newTenant(), uuidv7())).rejects.toThrow(
        'findByIdForUpdate must be called inside an active transaction',
      );
    });
  });
});
