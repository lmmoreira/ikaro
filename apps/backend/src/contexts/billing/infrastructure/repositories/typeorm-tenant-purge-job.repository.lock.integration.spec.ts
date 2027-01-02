// @tier critical

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import { databaseNow, waitForBlockedLock } from '../../../../test/utils/booking-lock-race-world';
import {
  ITenantPurgeJobRepository,
  TENANT_PURGE_JOB_REPOSITORY,
} from '../../application/ports/tenant-purge-job-repository.port';
import { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';

// Lock B-J1 (docs/LOCK_CATALOG.md): two transactions recording a step on the same job serialize on
// the job row. Six non-root steps exist; one recorder takes the 7th and another the 8th. The second
// reads the job only after the first committed, counts seven, and so sees ITS step as the 8th and
// the root request as due. Without the row lock it reads the six it started from, takes its own
// step as the 7th, and nobody ever sees the 8th: the root request is lost and the job stalls.
describe('TypeOrmTenantPurgeJobRepository (integration): lock B-J1', () => {
  let app: INestApplication;
  let ds: DataSource;
  let repo: ITenantPurgeJobRepository;
  let txManager: ITransactionManager;
  const tenantId = uuidv7();
  let jobId: string;
  const now = new Date('2026-12-01T10:00:00.000Z');

  beforeAll(async () => {
    ({ app, ds } = await createBillingIntegrationApp());
    repo = app.get<ITenantPurgeJobRepository>(TENANT_PURGE_JOB_REPOSITORY);
    txManager = app.get<ITransactionManager>(TRANSACTION_MANAGER);
    const job = TenantPurgeJob.create({ tenantId, reason: 'OPERATOR_REQUEST', now });
    (['BOOKING', 'CUSTOMER', 'STAFF', 'LOYALTY', 'NOTIFICATION', 'BILLING'] as const).forEach((p) =>
      job.recordStep(p, now, { counts: {} }),
    );
    await repo.save(job);
    jobId = job.id;
  });

  afterAll(async () => {
    await ds.query(`DELETE FROM "billing"."tenant_purge_steps" WHERE "tenant_id" = $1`, [tenantId]);
    await ds.query(`DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = $1`, [tenantId]);
    await app.close();
  });

  it("parks the second recorder behind the first, then counts the first one's committed step: its step is the 8th and makes the root due", async () => {
    let release!: () => void;
    let signalLocked!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const locked = new Promise<void>((resolve) => (signalLocked = resolve));

    const holder = txManager.run(async () => {
      const job = await repo.findByIdForUpdate(tenantId, jobId);
      if (!job) throw new Error('seeded job missing');
      const outcome = job.recordStep('PROVIDER', now, { counts: {} });
      await repo.save(job);
      signalLocked();
      await gate;
      return outcome;
    });
    await locked;

    const since = await databaseNow(ds);
    const contender = txManager.run(async () => {
      const job = await repo.findByIdForUpdate(tenantId, jobId);
      if (!job) throw new Error('seeded job missing');
      const outcome = job.recordStep('STORAGE', now, { counts: {} });
      await repo.save(job);
      return outcome;
    });
    // The contender is observably parked on the row lock (Postgres reports its session waiting), so
    // the release below cannot be what lets it through. Releasing in `finally` keeps a failed wait
    // from leaving the holder's lock behind for the teardown.
    try {
      await waitForBlockedLock(ds, 'row', since);
    } finally {
      release();
    }

    expect(await holder).toEqual({ recorded: true, rootRequestDue: false, completed: false });
    expect(await contender).toEqual({ recorded: true, rootRequestDue: true, completed: false });
    const rows = await ds.query<{ participant: string }[]>(
      `SELECT participant FROM "billing"."tenant_purge_steps" WHERE tenant_id = $1`,
      [tenantId],
    );
    expect(rows).toHaveLength(8);
  });
});
