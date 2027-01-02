// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { IOutboxPublisher, OUTBOX_PUBLISHER } from '../../../../shared/ports/outbox-publisher.port';
import {
  ITransactionManager,
  TRANSACTION_MANAGER,
} from '../../../../shared/ports/transaction-manager.port';
import { PURGE_BATCH_SIZE } from '../../../../shared/purge/tenant-purge-kit.constants';
import { TenantPurgeContextCompletedEventBuilder } from '../../../../test/builders/shared';
import { createStaffIntegrationApp } from '../../../../test/utils/staff-integration-app';
import { deleteOutboxRows, findOutboxRows } from '../../../../test/utils/outbox-rows';
import {
  countStaff,
  deleteStaffTenantRows,
  deletePurgeRows,
  readStaffSignInRow,
  seedStaff,
  seedStaffWithSub,
  seedPurgeJob,
} from '../../../../test/utils/seed-staff-tenant';
import { PurgeStaffTenantDataUseCase } from './purge-staff-tenant-data.use-case';

// The real use case over the real kit and the real `staff` schema: it proves the counts against
// the rows seeded, the batch loop past one batch, and that another tenant is never touched.
describe('PurgeStaffTenantDataUseCase (integration — real Postgres and purge kit)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let useCase: PurgeStaffTenantDataUseCase;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    ({ app, ds } = await createStaffIntegrationApp({ withPurgeKit: true, useRealOutbox: true }));
    useCase = app.get(PurgeStaffTenantDataUseCase);
  });

  afterAll(async () => {
    await deleteOutboxRows(ds, tenantIds);
    await deletePurgeRows(ds, tenantIds);
    await deleteStaffTenantRows(ds, tenantIds);
    await app.close();
  });

  async function seedTenant(staff: number): Promise<{ tenantId: string; jobId: string }> {
    const tenantId = uuidv7();
    tenantIds.push(tenantId);
    await seedStaff(ds, tenantId, staff);
    return { tenantId, jobId: await seedPurgeJob(ds, tenantId) };
  }

  const run = (tenantId: string, jobId: string) =>
    useCase.execute({
      tenantId,
      purgeJobId: jobId,
      correlationId: uuidv7(),
      reason: 'OPERATOR_REQUEST',
    });

  async function storedCounts(tenantId: string, jobId: string): Promise<Record<string, number>> {
    const rows = (await ds.query(
      `SELECT "result" FROM "shared"."tenant_purge_work"
        WHERE "tenant_id" = $1 AND "job_id" = $2 AND "participant" = 'STAFF'`,
      [tenantId, jobId],
    )) as Array<{ result: { counts: Record<string, number> } | null }>;
    return rows[0]?.result?.counts ?? {};
  }

  it('erases a tenant with one staff and counts it', async () => {
    const { tenantId, jobId } = await seedTenant(1);

    const result = await run(tenantId, jobId);

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(await countStaff(ds, tenantId)).toBe(0);
    expect(await storedCounts(tenantId, jobId)).toEqual({ staff: 1 });
  });

  it('erases more staff than one batch holds, in several batches, and reports the exact count', async () => {
    const seeded = PURGE_BATCH_SIZE * 2 + 100;
    const { tenantId, jobId } = await seedTenant(seeded);
    expect(await countStaff(ds, tenantId)).toBe(seeded);

    const result = await run(tenantId, jobId);

    expect(result).toEqual({ status: 'COMPLETED' });
    expect(await countStaff(ds, tenantId)).toBe(0);
    expect(await storedCounts(tenantId, jobId)).toEqual({ staff: seeded });
  });

  it("leaves the same person's staff row at another tenant intact, with its role, Google id and active flag (invariant 6)", async () => {
    const a = await seedTenant(0);
    const b = await seedTenant(0);
    await seedStaffWithSub(ds, a.tenantId, 'google-sub-shared');
    await seedStaffWithSub(ds, b.tenantId, 'google-sub-shared');

    await run(a.tenantId, a.jobId);

    expect(await countStaff(ds, a.tenantId)).toBe(0);
    expect(await countStaff(ds, b.tenantId)).toBe(1);
    // What a sign-in at B reads: the Google id still matches, the role and the active flag survive.
    expect(await readStaffSignInRow(ds, b.tenantId, 'google-sub-shared')).toEqual({
      role: 'MANAGER',
      is_active: true,
    });
  });

  it('replays the original result on a second delivery and deletes nothing more', async () => {
    const { tenantId, jobId } = await seedTenant(3);
    await run(tenantId, jobId);
    const original = await storedCounts(tenantId, jobId);
    // A row written after completion survives a redelivery: the replay never erases.
    await seedStaff(ds, tenantId, 1, 'late');

    const second = await run(tenantId, jobId);

    expect(second).toEqual({ status: 'REPLAYED' });
    expect(await storedCounts(tenantId, jobId)).toEqual(original);
    expect(await countStaff(ds, tenantId)).toBe(1);
  });

  it("creates no business event and touches no other tenant's outbox rows", async () => {
    const a = await seedTenant(2);
    const b = await seedTenant(1);
    // Tenant B has an outbox row of its own, so the preservation check compares something.
    await app
      .get<ITransactionManager>(TRANSACTION_MANAGER)
      .run(() =>
        app
          .get<IOutboxPublisher>(OUTBOX_PUBLISHER)
          .publish(new TenantPurgeContextCompletedEventBuilder().withTenantId(b.tenantId).build()),
      );
    const beforeB = await findOutboxRows(ds, { tenantIds: [b.tenantId] });
    expect(beforeB).toHaveLength(1);

    await run(a.tenantId, a.jobId);

    const rowsA = await findOutboxRows(ds, { tenantIds: [a.tenantId] });
    expect(rowsA.map((row) => row.eventName)).toEqual(['TenantPurgeContextCompleted']);
    expect(rowsA[0].payload.data).toMatchObject({ participant: 'STAFF', purgeJobId: a.jobId });
    expect(await findOutboxRows(ds, { tenantIds: [b.tenantId] })).toEqual(beforeB);
  });
});
