import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { OutboxPublisher } from '../../../../shared/infrastructure/outbox/outbox-publisher';
import { OutboxRelayService } from '../../../../shared/infrastructure/outbox/outbox-relay.service';
import { OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import {
  IOutboxRepository,
  OUTBOX_REPOSITORY,
} from '../../../../shared/ports/outbox-repository.port';
import {
  ITenantPurgeWorkRepository,
  TENANT_PURGE_WORK_REPOSITORY,
} from '../../../../shared/ports/tenant-purge-work-repository.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import {
  NON_ROOT_PURGE_PARTICIPANTS,
  type PurgeParticipant,
} from '../../../../shared/purge/purge-participants';
import { TenantPurgeJobBuilder } from '../../../../test/builders/billing';
import { FailingOnceOutboxPublisher } from '../../../../test/infrastructure/failing-once-outbox-publisher';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { databaseNow, waitForBlockedLock } from '../../../../test/utils/booking-lock-race-world';
import { TenantPurgeJobEntity } from '../../infrastructure/entities/tenant-purge-job.entity';
import { TenantPurgeStepEntity } from '../../infrastructure/entities/tenant-purge-step.entity';
import {
  ITenantPurgeJobRepository,
  TENANT_PURGE_JOB_REPOSITORY,
} from '../ports/tenant-purge-job-repository.port';
import { RecordTenantPurgeStepUseCase } from './record-tenant-purge-step.use-case';

// Lock B-J1 (docs/LOCK_CATALOG.md): the job row serialises the participants' completions, so the
// transaction that records the eighth non-root step is the only one that enqueues the root request.
// The step is built from the participant's stored work result, which this suite seeds with the real
// work repository (it never takes P-K1 under B-J1).
interface OutboxRow {
  readonly event_name: string;
  readonly tenant_id: string;
  readonly payload: { readonly data: unknown };
}

describe('RecordTenantPurgeStepUseCase (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let useCase: RecordTenantPurgeStepUseCase;
  let txManager: ITransactionManager;
  let jobs: ITenantPurgeJobRepository;
  let work: ITenantPurgeWorkRepository;
  const outbox = new FailingOnceOutboxPublisher();
  const tenants: string[] = [];

  /** An IN_PROGRESS job whose first `recorded` participants already have their step. */
  const seedJob = async (recorded: readonly PurgeParticipant[]) => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    const job = new TenantPurgeJobBuilder().withTenantId(tenantId).buildNew();
    for (const participant of recorded) job.recordStep(participant, new Date(), { counts: {} });
    await txManager.run(() => jobs.save(job));
    return { tenantId, jobId: job.id };
  };
  const seedWork = async (
    key: { tenantId: string; jobId: string },
    participant: PurgeParticipant,
    counts: Record<string, number>,
  ): Promise<void> => {
    const workKey = { ...key, participant };
    await work.createIfAbsent(workKey, new Date());
    await txManager.run(async () => {
      const row = await work.findForUpdate(workKey);
      if (!row) throw new Error('work row missing');
      row.result = { counts, metadata: null };
      row.completedAt = new Date();
      await work.save(row, new Date());
    });
  };
  const record = (
    key: { tenantId: string; jobId: string },
    participant: PurgeParticipant,
    correlationId = 'corr-step',
  ) => useCase.execute({ ...key, participant, correlationId });
  const outboxRows = (tenantId: string): Promise<OutboxRow[]> =>
    ds.query(
      `SELECT "event_name", "tenant_id", "payload" FROM "shared"."outbox" WHERE "tenant_id" = $1 ORDER BY "created_at", "id"`,
      [tenantId],
    );
  const stepsOf = (jobId: string) => ds.getRepository(TenantPurgeStepEntity).findBy({ jobId });
  const statusOf = async (jobId: string) =>
    (await ds.getRepository(TenantPurgeJobEntity).findOneByOrFail({ id: jobId })).status;

  beforeAll(async () => {
    ({ app, ds } = await createBillingIntegrationApp({
      overrideProviders: [{ provide: OUTBOX_PUBLISHER, useValue: outbox }],
    }));
    // The app's own repository, relay and config, so the row is written in the caller's
    // transaction exactly as in production; only the failure injection wraps it.
    outbox.delegate = new OutboxPublisher(
      app.get<IOutboxRepository>(OUTBOX_REPOSITORY, { strict: false }),
      app.get(OutboxRelayService, { strict: false }),
      app.get(ConfigService),
    );
    useCase = app.get(RecordTenantPurgeStepUseCase);
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
    jobs = app.get<ITenantPurgeJobRepository>(TENANT_PURGE_JOB_REPOSITORY);
    work = app.get<ITenantPurgeWorkRepository>(TENANT_PURGE_WORK_REPOSITORY);
  });

  afterAll(async () => {
    // Inline dispatch is on, as in the app: the audit-log consumer claimed these events in the inbox.
    await ds.query(
      `DELETE FROM "shared"."inbox" WHERE "event_id" IN (SELECT "id" FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[]))`,
      [tenants],
    );
    await ds.query(`DELETE FROM "shared"."outbox" WHERE "tenant_id" = ANY($1::uuid[])`, [tenants]);
    await ds.query(`DELETE FROM "shared"."tenant_purge_work" WHERE "tenant_id" = ANY($1)`, [
      tenants,
    ]);
    await ds.query(`DELETE FROM "billing"."tenant_purge_steps" WHERE "tenant_id" = ANY($1)`, [
      tenants,
    ]);
    await ds.query(`DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = ANY($1)`, [
      tenants,
    ]);
    await app.close();
  });

  it('records the step from the stored result, with its counts, and enqueues nothing before the eighth', async () => {
    const key = await seedJob([]);
    await seedWork(key, 'BOOKING', { bookings: 4 });

    await expect(record(key, 'BOOKING')).resolves.toMatchObject({ recorded: true });

    expect(await stepsOf(key.jobId)).toEqual([
      expect.objectContaining({
        participant: 'BOOKING',
        metadata: expect.objectContaining({ counts: { bookings: 4 } }),
      }),
    ]);
    expect(await statusOf(key.jobId)).toBe('IN_PROGRESS');
    expect(await outboxRows(key.tenantId)).toHaveLength(0);
  });

  it('parks behind a recorder holding the job row, then counts its committed step, so its own is the 8th and the root request is enqueued once (B-J1)', async () => {
    const seventh = NON_ROOT_PURGE_PARTICIPANTS[6];
    const eighth = NON_ROOT_PURGE_PARTICIPANTS[7];
    const key = await seedJob(NON_ROOT_PURGE_PARTICIPANTS.slice(0, 6));
    await seedWork(key, eighth, { b: 2 });
    let release!: () => void;
    let signalLocked!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const locked = new Promise<void>((resolve) => (signalLocked = resolve));

    // The other participant's transaction: it holds the job row with its own step recorded.
    const holder = txManager.run(async () => {
      const job = await jobs.findByIdForUpdate(key.tenantId, key.jobId);
      if (job === null) throw new Error('seeded job missing');
      job.recordStep(seventh, new Date(), { counts: {} });
      await jobs.save(job);
      signalLocked();
      await gate;
    });
    await locked;

    const since = await databaseNow(ds);
    const parked = record(key, eighth);
    try {
      await waitForBlockedLock(ds, 'row', since);
    } finally {
      release();
      await holder;
    }

    // Without the row lock the parked recorder reads six steps, records a 7th and enqueues nothing.
    await expect(parked).resolves.toMatchObject({ recorded: true, rootRequested: true });
    expect(await stepsOf(key.jobId)).toHaveLength(8);
    expect(await outboxRows(key.tenantId)).toEqual([
      expect.objectContaining({
        event_name: 'TenantPurgeRootRequested',
        tenant_id: key.tenantId,
        payload: expect.objectContaining({ data: { purgeJobId: key.jobId } }),
      }),
    ]);
  });

  it('the same completion delivered twice records one step and one root request', async () => {
    const key = await seedJob(NON_ROOT_PURGE_PARTICIPANTS.slice(0, 7));
    const eighth = NON_ROOT_PURGE_PARTICIPANTS[7];
    await seedWork(key, eighth, { c: 3 });

    await record(key, eighth);
    await expect(record(key, eighth)).resolves.toMatchObject({ recorded: false });

    expect(await stepsOf(key.jobId)).toHaveLength(8);
    expect(await outboxRows(key.tenantId)).toHaveLength(1);
  });

  it('the root step completes the job and persists completed_at', async () => {
    const key = await seedJob(NON_ROOT_PURGE_PARTICIPANTS);
    await seedWork(key, 'PLATFORM', { tenants: 1 });

    await expect(record(key, 'PLATFORM')).resolves.toMatchObject({
      recorded: true,
      completed: true,
    });

    const row = await ds.getRepository(TenantPurgeJobEntity).findOneByOrFail({ id: key.jobId });
    expect(row.status).toBe('COMPLETED');
    expect(row.completedAt).not.toBeNull();
  });

  it('rolls the step back when the root-request outbox write fails, and the redelivery then records it', async () => {
    const key = await seedJob(NON_ROOT_PURGE_PARTICIPANTS.slice(0, 7));
    const eighth = NON_ROOT_PURGE_PARTICIPANTS[7];
    await seedWork(key, eighth, { d: 4 });
    // The outbox row is inserted, then the publish fails: neither it nor the step may survive.
    outbox.failNextPublishAfterInsert();

    await expect(record(key, eighth)).rejects.toThrow('failed after the outbox insert');
    expect(await stepsOf(key.jobId)).toHaveLength(7);
    expect(await outboxRows(key.tenantId)).toHaveLength(0);

    await expect(record(key, eighth)).resolves.toMatchObject({
      recorded: true,
      rootRequested: true,
    });
    expect(await stepsOf(key.jobId)).toHaveLength(8);
    expect(await outboxRows(key.tenantId)).toHaveLength(1);
  });

  it("acknowledges an unknown job, ignores a participant with no finished work, and never touches another tenant's job", async () => {
    const key = await seedJob([]);
    const other = await seedJob([]);
    await seedWork(other, 'STAFF', { s: 1 });

    await expect(record({ ...key, jobId: uuidv7() }, 'STAFF')).resolves.toMatchObject({
      ignoredReason: 'JOB_NOT_FOUND',
    });
    await expect(record(key, 'STAFF')).resolves.toMatchObject({
      ignoredReason: 'WORK_NOT_COMPLETED',
    });
    // The other tenant's finished work cannot be recorded onto this tenant's job.
    await expect(
      record({ tenantId: key.tenantId, jobId: other.jobId }, 'STAFF'),
    ).resolves.toMatchObject({ ignoredReason: 'JOB_NOT_FOUND' });
    expect(await stepsOf(key.jobId)).toHaveLength(0);
    expect(await stepsOf(other.jobId)).toHaveLength(0);
  });
});
