// @tier standard

import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { NON_ROOT_PURGE_PARTICIPANTS } from '../../../../shared/purge/purge-participants';
import type { TenantPurgeWorkKey } from '../../../../shared/purge/tenant-purge-work.types';
import {
  createTenantPurgeWorkWorld,
  type TenantPurgeWorkWorld,
} from '../../../../test/utils/tenant-purge-work-world';
import { IllegalPurgeJobTransitionError } from '../../domain/errors/purge.errors';
import type { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';
import { RetryTenantPurgeUseCase } from './retry-tenant-purge.use-case';

const HOUR_MS = 60 * 60 * 1000;
const STALL_MS = HOUR_MS + 1000;

describe('RetryTenantPurgeUseCase (integration)', () => {
  let world: TenantPurgeWorkWorld;
  let retry: RetryTenantPurgeUseCase;
  const tenants: string[] = [];

  beforeAll(async () => {
    world = await createTenantPurgeWorkWorld();
    retry = world.app.get(RetryTenantPurgeUseCase);
  });

  afterEach(() => {
    world.clock.reset();
  });

  afterAll(async () => {
    await world.ds.query(`DELETE FROM "billing"."operator_audit" WHERE "tenant_id" = ANY($1)`, [
      tenants,
    ]);
    await world.cleanup();
  });

  const seed = async (): Promise<TenantPurgeWorkKey> => {
    const key = await world.seedJob();
    tenants.push(key.tenantId);
    return key;
  };
  const edit = (key: TenantPurgeWorkKey, change: (job: TenantPurgeJob) => void) =>
    world.txManager.run(async () => {
      const job = await world.jobRepo.findByIdForUpdate(key.tenantId, key.jobId);
      if (!job) throw new Error('job missing');
      change(job);
      await world.jobRepo.save(job);
    });
  const fail = (key: TenantPurgeWorkKey, withSteps = 0) =>
    edit(key, (job) => {
      NON_ROOT_PURGE_PARTICIPANTS.slice(0, withSteps).forEach((participant) =>
        job.recordStep(participant, new Date(), { counts: {} }),
      );
      job.markFailed('[BOOKING] FK_VIOLATION FK_x');
    });
  const jobRow = async (key: TenantPurgeWorkKey) =>
    (
      (await world.ds.query(
        `SELECT "status", "last_error", "updated_at" FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = $1 AND "id" = $2`,
        [key.tenantId, key.jobId],
      )) as Array<{ status: string; last_error: string | null; updated_at: Date }>
    )[0];
  const auditRows = async (tenantId: string) =>
    (await world.ds.query(
      `SELECT "action", "actor", "payload" FROM "billing"."operator_audit" WHERE "tenant_id" = $1`,
      [tenantId],
    )) as Array<{ action: string; actor: string; payload: Record<string, unknown> }>;
  const run = (key: TenantPurgeWorkKey) =>
    retry.execute({ tenantId: key.tenantId, operator: 'ana', correlationId: uuidv7() });

  it('a FAILED job resumes: IN_PROGRESS, last_error cleared, one TenantPurgeRequested, one empty-payload audit row', async () => {
    const key = await seed();
    await fail(key);

    await expect(run(key)).resolves.toEqual({ purgeJobId: key.jobId, phase: 'REQUESTED' });

    expect(await jobRow(key)).toMatchObject({ status: 'IN_PROGRESS', last_error: null });
    const events = await world.outboxRows(key.tenantId, 'TenantPurgeRequested');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload.data).toMatchObject({ purgeJobId: key.jobId });
    expect(await auditRows(key.tenantId)).toEqual([
      { action: 'RETRY_PURGE', actor: 'ana', payload: {} },
    ]);
  });

  it('a FAILED job whose root phase failed retries into TenantPurgeRootRequested, not TenantPurgeRequested', async () => {
    const key = await seed();
    await fail(key, NON_ROOT_PURGE_PARTICIPANTS.length);

    await expect(run(key)).resolves.toMatchObject({ phase: 'ROOT' });

    expect(await world.outboxRows(key.tenantId, 'TenantPurgeRootRequested')).toHaveLength(1);
    expect(await world.outboxRows(key.tenantId, 'TenantPurgeRequested')).toHaveLength(0);
  });

  it('a stalled job is retried once the clock passes an hour, and the stall clears', async () => {
    const key = await seed();
    await expect(run(key)).rejects.toBeInstanceOf(IllegalPurgeJobTransitionError);

    world.clock.advanceBy(STALL_MS);
    await expect(run(key)).resolves.toMatchObject({ phase: 'REQUESTED' });
    expect((await jobRow(key))?.status).toBe('REQUESTED');
    await expect(run(key)).rejects.toBeInstanceOf(IllegalPurgeJobTransitionError);
  });

  it('a work row that committed recently keeps the job from being stalled', async () => {
    const key = await seed();
    world.clock.advanceBy(STALL_MS);
    await world.workRepo.createIfAbsent(key, world.clock.now());

    await expect(run(key)).rejects.toBeInstanceOf(IllegalPurgeJobTransitionError);
    expect(await world.outboxRows(key.tenantId, 'TenantPurgeRequested')).toHaveLength(0);
  });

  it('a job saved while the clock ran ahead is not stalled once the clock is back (behind the saved time)', async () => {
    const key = await seed();
    world.clock.advanceBy(3 * HOUR_MS);
    await edit(key, (job) => job.markFailed('[STAFF] DATA_ERROR'));
    world.clock.reset();

    await expect(run(key)).resolves.toMatchObject({ phase: 'REQUESTED' });
    await expect(run(key)).rejects.toBeInstanceOf(IllegalPurgeJobTransitionError);
  });

  it('refuses a COMPLETED job and a tenant with no job, writing nothing', async () => {
    const key = await seed();
    await world.ds.query(
      `UPDATE "billing"."tenant_purge_jobs" SET "status" = 'COMPLETED', "completed_at" = now() WHERE "tenant_id" = $1 AND "id" = $2`,
      [key.tenantId, key.jobId],
    );
    await expect(run(key)).rejects.toBeInstanceOf(IllegalPurgeJobTransitionError);
    await expect(run({ ...key, tenantId: uuidv7() })).rejects.toBeInstanceOf(
      IllegalPurgeJobTransitionError,
    );
    expect(await auditRows(key.tenantId)).toEqual([]);
    expect(await world.outboxRows(key.tenantId)).toHaveLength(0);
  });

  it('tenant isolation: tenant B retrying never moves tenant A job', async () => {
    const a = await seed();
    const b = await seed();
    await fail(a);
    await fail(b);

    await run(b);

    expect((await jobRow(a))?.status).toBe('FAILED');
    expect((await jobRow(b))?.status).toBe('IN_PROGRESS');
    expect(await world.outboxRows(a.tenantId)).toHaveLength(0);
  });

  it('rollback removes both the retry and the outbox intent', async () => {
    const key = await seed();
    await fail(key);
    world.outbox.failNextPublish(new Error('outbox unavailable'));

    await expect(run(key)).rejects.toThrow('outbox unavailable');

    expect(await jobRow(key)).toMatchObject({ status: 'FAILED' });
    expect(await auditRows(key.tenantId)).toEqual([]);
    expect(await world.outboxRows(key.tenantId)).toHaveLength(0);
  });

  it('a failure after the outbox insert also rolls the insert back', async () => {
    const key = await seed();
    await fail(key);
    world.outbox.failNextPublishAfterInsert();

    await expect(run(key)).rejects.toThrow();

    expect(await jobRow(key)).toMatchObject({ status: 'FAILED' });
    expect(await world.outboxRows(key.tenantId)).toHaveLength(0);
  });

  it('after commit the outbox intent is durable whatever the relay does next', async () => {
    const key = await seed();
    await fail(key);

    await run(key);

    const rows = await world.outboxRows(key.tenantId, 'TenantPurgeRequested');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.dedupKey).toEqual(expect.any(String));
  });
});
