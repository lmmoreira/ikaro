import { uuidv7 } from '../../domain/uuid-v7';
import { TenantPurgeWorkRecordBuilder } from '../../../test/builders/shared';
import {
  createTenantPurgeWorkWorld,
  type TenantPurgeWorkWorld,
} from '../../../test/utils/tenant-purge-work-world';

describe('TypeOrmTenantPurgeWorkRepository (integration)', () => {
  let world: TenantPurgeWorkWorld;
  const now = new Date('2026-12-01T10:00:00.000Z');

  beforeAll(async () => {
    world = await createTenantPurgeWorkWorld();
  });

  afterAll(async () => {
    await world.cleanup();
  });

  it('createIfAbsent inserts one row with empty state and a second call changes nothing', async () => {
    const key = await world.seedJob();
    await world.workRepo.createIfAbsent(key, now);
    await world.workRepo.createIfAbsent(key, new Date(now.getTime() + 5000));

    const rows = (await world.ds.query(
      `SELECT * FROM "shared"."tenant_purge_work" WHERE "tenant_id" = $1`,
      [key.tenantId],
    )) as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      counts: {},
      unknown_outcomes: {},
      checkpoint: {},
      lease_generation: '0',
      lease_expires_at: null,
      result: null,
      completed_at: null,
    });
  });

  it('round-trips every mutable field through findForUpdate and save', async () => {
    const key = await world.seedJob('STORAGE');
    await world.workRepo.createIfAbsent(key, now);
    const lease = new Date(now.getTime() + 120_000);
    await world.txManager.run(async () => {
      const row = await world.workRepo.findForUpdate(key);
      if (!row) throw new Error('row missing');
      row.counts = { objects: 7 };
      row.unknownOutcomes = { op1: { attempts: 2 } };
      row.checkpoint = { cursor: 'abc' };
      row.leaseGeneration = 4;
      row.leaseExpiresAt = lease;
      row.nextDueAt = lease;
      await world.workRepo.save(row, now);
    });
    const reread = await world.txManager.run(() => world.workRepo.findForUpdate(key));
    expect(reread).toMatchObject({
      ...key,
      counts: { objects: 7 },
      unknownOutcomes: { op1: { attempts: 2 } },
      checkpoint: { cursor: 'abc' },
      leaseGeneration: 4,
      leaseExpiresAt: lease,
      nextDueAt: lease,
      result: null,
      completedAt: null,
    });
  });

  it('findForUpdate answers null for an absent key and refuses to run outside a transaction', async () => {
    const key = await world.seedJob();
    await expect(world.txManager.run(() => world.workRepo.findForUpdate(key))).resolves.toBeNull();
    await expect(world.workRepo.findForUpdate(key)).rejects.toThrow(/active transaction/);
  });

  it('find_reads_the_committed_row_without_waiting_for_a_lock_holder_and_answers_null_for_another_tenants_key', async () => {
    const key = await world.seedJob('BOOKING');
    await world.workRepo.createIfAbsent(key, now);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => (locked = resolve));
    const holder = world.txManager.run(async () => {
      await world.workRepo.findForUpdate(key);
      locked();
      await held;
    });
    await lockTaken;
    try {
      // The row is locked by the holder; a locking read would wait out the 2 s lock timeout and fail.
      await expect(world.workRepo.find(key)).resolves.toMatchObject({ ...key, completedAt: null });
      await expect(world.workRepo.find({ ...key, tenantId: uuidv7() })).resolves.toBeNull();
    } finally {
      release();
      await holder;
    }
  });

  it('work_for_a_job_of_another_tenant_is_rejected_by_the_composite_fk', async () => {
    const key = await world.seedJob();
    await expect(
      world.workRepo.createIfAbsent({ ...key, tenantId: uuidv7() }, now),
    ).rejects.toThrow(/FK_shared_tenant_purge_work_job/);
  });

  it('the participant CHECK rejects a value outside the nine participants', async () => {
    const key = await world.seedJob();
    await expect(
      world.ds.query(
        `INSERT INTO "shared"."tenant_purge_work" ("tenant_id", "job_id", "participant") VALUES ($1, $2, 'NOBODY')`,
        [key.tenantId, key.jobId],
      ),
    ).rejects.toThrow(/CHK_shared_tenant_purge_work_participant/);
  });

  it('oversized_checkpoint_and_metadata_are_rejected_by_the_check; result and completed_at move together', async () => {
    const key = await world.seedJob();
    await world.workRepo.createIfAbsent(key, now);
    const save = (patch: (row: ReturnType<TenantPurgeWorkRecordBuilder['build']>) => void) =>
      world.txManager.run(async () => {
        const row = await world.workRepo.findForUpdate(key);
        if (!row) throw new Error('row missing');
        patch(row);
        await world.workRepo.save(row, now);
      });

    await expect(save((row) => (row.checkpoint = { blob: 'x'.repeat(9000) }))).rejects.toThrow(
      /CHK_shared_tenant_purge_work_checkpoint_size/,
    );
    await expect(
      save((row) => {
        row.result = { counts: { t: 1 }, metadata: { blob: 'x'.repeat(17_000) } };
        row.completedAt = now;
      }),
    ).rejects.toThrow(/CHK_shared_tenant_purge_work_result_size/);
    await expect(save((row) => (row.completedAt = now))).rejects.toThrow(
      /CHK_shared_tenant_purge_work_result_pair/,
    );
  });
});
