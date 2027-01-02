// @tier standard

import { getActiveEntityManager } from '../infrastructure/transaction-context';
import { RecordTenantPurgeFailureUseCase } from '../../contexts/billing/application/use-cases/record-tenant-purge-failure.use-case';
import { RetryTenantPurgeUseCase } from '../../contexts/billing/application/use-cases/retry-tenant-purge.use-case';
import { TENANT_PURGE_DISPATCH_VALIDATOR } from '../ports/tenant-purge-dispatch-validator.port';
import type { ITenantPurgeDispatchValidator } from '../ports/tenant-purge-dispatch-validator.port';
import {
  createTenantPurgeWorkWorld,
  type TenantPurgeWorkWorld,
} from '../../test/utils/tenant-purge-work-world';
import { TenantPurgeParticipantError } from './tenant-purge-work.errors';
import type { ExecuteTenantPurgeWorkInput, TenantPurgeWorkKey } from './tenant-purge-work.types';

const PARENT = 'purge_failure_parent';
const CHILD = 'purge_failure_child';
const FK = 'FK_purge_failure_child_parent';

// The participant handler base against the real kit, the real Billing recorder and a real foreign
// key: what a permanent error looks like on TypeORM v1 and Postgres 17, end to end.
describe('TenantPurgeParticipantHandler (integration): failure recording', () => {
  let world: TenantPurgeWorkWorld;
  const tenants: string[] = [];

  beforeAll(async () => {
    world = await createTenantPurgeWorkWorld();
    await world.ds.query(
      `CREATE TABLE IF NOT EXISTS "shared"."${PARENT}" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenant_id" UUID NOT NULL)`,
    );
    await world.ds.query(
      `CREATE TABLE IF NOT EXISTS "shared"."${CHILD}" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenant_id" UUID NOT NULL, "parent_id" UUID NOT NULL, CONSTRAINT "${FK}" FOREIGN KEY ("parent_id") REFERENCES "shared"."${PARENT}" ("id"))`,
    );
  });

  afterAll(async () => {
    await world.ds.query(`DROP TABLE IF EXISTS "shared"."${CHILD}"`);
    await world.ds.query(`DROP TABLE IF EXISTS "shared"."${PARENT}"`);
    await world.ds.query(`DELETE FROM "billing"."operator_audit" WHERE "tenant_id" = ANY($1)`, [
      tenants,
    ]);
    await world.cleanup();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    world.clock.reset();
  });

  const seed = async (participant: TenantPurgeWorkKey['participant'] = 'BOOKING') => {
    const key = await world.seedJob(participant);
    tenants.push(key.tenantId);
    return key;
  };
  const seedFkRows = async (tenantId: string, parents: number): Promise<void> => {
    for (let i = 0; i < parents; i++) {
      const [row] = (await world.ds.query(
        `INSERT INTO "shared"."${PARENT}" ("tenant_id") VALUES ($1) RETURNING "id"`,
        [tenantId],
      )) as Array<{ id: string }>;
      if (i === 0) {
        await world.ds.query(
          `INSERT INTO "shared"."${CHILD}" ("tenant_id", "parent_id") VALUES ($1, $2)`,
          [tenantId, row!.id],
        );
      }
    }
  };
  const count = async (table: string, tenantId: string): Promise<number> =>
    (
      (await world.ds.query(
        `SELECT count(*)::int AS n FROM "shared"."${table}" WHERE "tenant_id" = $1`,
        [tenantId],
      )) as Array<{ n: number }>
    )[0]!.n;
  const deleteParents: ExecuteTenantPurgeWorkInput['work'] = async (session) => {
    await session.eraseTable('parents', async (limit) => {
      const manager = getActiveEntityManager();
      if (!manager) throw new Error('the batch must join the kit transaction');
      const rows = (await manager.query(
        `WITH "d" AS (DELETE FROM "shared"."${PARENT}" WHERE "ctid" IN (SELECT "ctid" FROM "shared"."${PARENT}" WHERE "tenant_id" = $1 LIMIT $2) RETURNING 1) SELECT count(*)::int AS "n" FROM "d"`,
        [tenantKey, limit],
      )) as Array<{ n: number }>;
      return rows[0]?.n ?? 0;
    });
  };
  // The work callback closes over the tenant of the delivery under test.
  let tenantKey = '';
  const jobRow = async (key: TenantPurgeWorkKey) =>
    (
      (await world.ds.query(
        `SELECT "status", "last_error" FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = $1 AND "id" = $2`,
        [key.tenantId, key.jobId],
      )) as Array<{ status: string; last_error: string | null }>
    )[0];
  const recordCustomerStep = (key: TenantPurgeWorkKey) =>
    world.txManager.run(async () => {
      const job = await world.jobRepo.findByIdForUpdate(key.tenantId, key.jobId);
      job!.recordStep('CUSTOMER', new Date(), { counts: { rows: 1 } });
      await world.jobRepo.save(job!);
    });
  const stepCount = async (key: TenantPurgeWorkKey): Promise<number> =>
    (
      (await world.ds.query(
        `SELECT count(*)::int AS n FROM "billing"."tenant_purge_steps" WHERE "tenant_id" = $1 AND "job_id" = $2`,
        [key.tenantId, key.jobId],
      )) as Array<{ n: number }>
    )[0]!.n;

  it('a real foreign-key violation marks the job FAILED once, rolls the batch back, keeps other steps, and a retry completes it once the cause is fixed', async () => {
    const key = await seed();
    tenantKey = key.tenantId;
    await seedFkRows(key.tenantId, 3);
    await recordCustomerStep(key);
    const participant = world.participant('BOOKING', deleteParents);

    await expect(participant.deliver(key)).resolves.toBeUndefined();

    expect(await jobRow(key)).toEqual({
      status: 'FAILED',
      last_error: `[BOOKING] FK_VIOLATION ${FK}`,
    });
    expect(await count(PARENT, key.tenantId)).toBe(3);
    expect((await world.workRow(key))?.counts).toEqual({});
    expect(await stepCount(key)).toBe(1);

    // A redelivery of the same message is turned away at admission: the job is no longer active.
    await expect(participant.deliver(key)).resolves.toBeUndefined();
    expect(await jobRow(key)).toMatchObject({ status: 'FAILED' });

    await world.ds.query(`DELETE FROM "shared"."${CHILD}" WHERE "tenant_id" = $1`, [key.tenantId]);
    await world.app
      .get(RetryTenantPurgeUseCase)
      .execute({ tenantId: key.tenantId, operator: 'ana', correlationId: 'corr-retry' });
    expect(await jobRow(key)).toMatchObject({ status: 'IN_PROGRESS', last_error: null });

    await participant.deliver(key);
    expect(await count(PARENT, key.tenantId)).toBe(0);
    expect((await world.workRow(key))?.completed_at).toBeInstanceOf(Date);
    // The completion is recorded as a step beside the other participant's.
    expect(await stepCount(key)).toBe(2);
  });

  it('a permanent error at finalize is recorded as INVARIANT', async () => {
    const key = await seed();
    const participant = world.participant('BOOKING', async () => ({
      metadata: { blob: 'x'.repeat(40_000) },
    }));

    await participant.deliver(key);

    expect(await jobRow(key)).toEqual({ status: 'FAILED', last_error: '[BOOKING] INVARIANT' });
  });

  it('a permanent error at admission is recorded too', async () => {
    const key = await seed();
    const validator = world.app.get<ITenantPurgeDispatchValidator>(TENANT_PURGE_DISPATCH_VALIDATOR);
    jest
      .spyOn(validator, 'validate')
      .mockRejectedValueOnce(Object.assign(new Error('undefined table'), { code: '42P01' }));
    const participant = world.participant('BOOKING', async () => undefined);

    await participant.deliver(key);

    expect(await jobRow(key)).toEqual({ status: 'FAILED', last_error: '[BOOKING] SCHEMA_ERROR' });
  });

  it('a failing lease release still records the failure', async () => {
    const key = await seed();
    tenantKey = key.tenantId;
    await seedFkRows(key.tenantId, 2);
    // The claim's save is the first call; the lease release after the failed batch is the second.
    const save = world.workRepo.save.bind(world.workRepo);
    let calls = 0;
    jest.spyOn(world.workRepo, 'save').mockImplementation((record, now) => {
      calls += 1;
      return calls === 2 ? Promise.reject(new Error('connection blip')) : save(record, now);
    });
    const participant = world.participant('BOOKING', deleteParents);

    await expect(participant.deliver(key)).resolves.toBeUndefined();

    expect(await jobRow(key)).toMatchObject({
      status: 'FAILED',
      last_error: `[BOOKING] FK_VIOLATION ${FK}`,
    });
  });

  it('a transient error is rethrown for redelivery and never changes the job', async () => {
    const key = await seed();
    const participant = world.participant('BOOKING', async () => {
      throw new Error('gcs unavailable');
    });

    await expect(participant.deliver(key)).rejects.toBeInstanceOf(TenantPurgeParticipantError);

    expect(await jobRow(key)).toEqual({ status: 'REQUESTED', last_error: null });
  });

  it('an older in-flight invocation that fails permanently after a retry marks the job FAILED again (pinned)', async () => {
    const key = await seed();
    const recorder = world.app.get(RecordTenantPurgeFailureUseCase);
    const failure = {
      tenantId: key.tenantId,
      jobId: key.jobId,
      participant: 'BOOKING' as const,
      code: 'DATA_ERROR' as const,
    };
    await recorder.execute(failure);
    world.clock.advanceBy(1000);
    await world.app
      .get(RetryTenantPurgeUseCase)
      .execute({ tenantId: key.tenantId, operator: 'ana', correlationId: 'corr-retry' });
    expect(await jobRow(key)).toMatchObject({ status: 'IN_PROGRESS' });

    await expect(recorder.execute(failure)).resolves.toEqual({ recorded: true });

    expect(await jobRow(key)).toEqual({ status: 'FAILED', last_error: '[BOOKING] DATA_ERROR' });
  });

  it('a failure for a COMPLETED job, another tenant job, or an unknown job changes nothing', async () => {
    const a = await seed();
    const b = await seed();
    await world.ds.query(
      `UPDATE "billing"."tenant_purge_jobs" SET "status" = 'COMPLETED', "completed_at" = now() WHERE "tenant_id" = $1`,
      [a.tenantId],
    );
    const recorder = world.app.get(RecordTenantPurgeFailureUseCase);
    const base = { participant: 'BOOKING' as const, code: 'FK_VIOLATION' as const };

    await expect(
      recorder.execute({ ...base, tenantId: a.tenantId, jobId: a.jobId }),
    ).resolves.toEqual({ recorded: false });
    // Tenant B's id with tenant A's job id: the tenant filter finds no job.
    await expect(
      recorder.execute({ ...base, tenantId: b.tenantId, jobId: a.jobId }),
    ).resolves.toEqual({ recorded: false });
    await expect(
      recorder.execute({
        ...base,
        tenantId: b.tenantId,
        jobId: '0197b0a0-0000-7000-8000-0000000000ff',
      }),
    ).resolves.toEqual({ recorded: false });

    expect(await jobRow(a)).toMatchObject({ status: 'COMPLETED', last_error: null });
    expect(await jobRow(b)).toMatchObject({ status: 'REQUESTED', last_error: null });
  });
});
