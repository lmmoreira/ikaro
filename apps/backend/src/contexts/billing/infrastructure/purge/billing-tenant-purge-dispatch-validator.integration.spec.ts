// @tier standard

import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import {
  ITenantPurgeDispatchValidator,
  TENANT_PURGE_DISPATCH_VALIDATOR,
} from '../../../../shared/ports/tenant-purge-dispatch-validator.port';
import { NON_ROOT_PURGE_PARTICIPANTS } from '../../../../shared/purge/purge-participants';
import type { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';
import { TenantPurgeJobBuilder } from '../../../../test/builders/billing/tenant-purge-job.builder';
import { createBillingIntegrationApp } from '../../../../test/utils/billing-integration-app';
import {
  ITenantPurgeJobRepository,
  TENANT_PURGE_JOB_REPOSITORY,
} from '../../application/ports/tenant-purge-job-repository.port';

describe('BillingTenantPurgeDispatchValidator (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let validator: ITenantPurgeDispatchValidator;
  let jobs: ITenantPurgeJobRepository;
  const tenants: string[] = [];
  const now = new Date('2026-12-01T10:00:00.000Z');

  const newJob = async (): Promise<TenantPurgeJob> => {
    const tenantId = uuidv7();
    tenants.push(tenantId);
    const job = new TenantPurgeJobBuilder().withTenantId(tenantId).withRequestedAt(now).buildNew();
    await jobs.save(job);
    return job;
  };

  beforeAll(async () => {
    ({ app, ds } = await createBillingIntegrationApp());
    validator = app.get<ITenantPurgeDispatchValidator>(TENANT_PURGE_DISPATCH_VALIDATOR);
    jobs = app.get<ITenantPurgeJobRepository>(TENANT_PURGE_JOB_REPOSITORY);
  });

  afterAll(async () => {
    for (const tenantId of tenants) {
      await ds.query(`DELETE FROM "billing"."tenant_purge_steps" WHERE "tenant_id" = $1`, [
        tenantId,
      ]);
      await ds.query(`DELETE FROM "billing"."tenant_purge_jobs" WHERE "tenant_id" = $1`, [
        tenantId,
      ]);
    }
    await app.close();
  });

  it('billing_validator_refuses_a_failed_completed_unknown_or_other_tenant_job_against_real_rows', async () => {
    const job = await newJob();
    const ask = (tenantId: string, jobId: string) =>
      validator.validate({ tenantId, jobId, participant: 'BOOKING' });

    await expect(ask(job.tenantId, job.id)).resolves.toEqual({ admitted: true });
    await expect(ask(job.tenantId, uuidv7())).resolves.toEqual({
      admitted: false,
      reason: 'JOB_NOT_FOUND',
    });
    await expect(ask(uuidv7(), job.id)).resolves.toEqual({
      admitted: false,
      reason: 'JOB_NOT_FOUND',
    });

    for (const status of ['FAILED', 'COMPLETED']) {
      await ds.query(
        `UPDATE "billing"."tenant_purge_jobs" SET "status" = $3 WHERE "tenant_id" = $1 AND "id" = $2`,
        [job.tenantId, job.id, status],
      );
      await expect(ask(job.tenantId, job.id)).resolves.toEqual({
        admitted: false,
        reason: 'JOB_NOT_ACTIVE',
      });
    }
  });

  it('admits PLATFORM only after the eight non-root steps are recorded', async () => {
    const job = await newJob();
    for (const participant of NON_ROOT_PURGE_PARTICIPANTS.slice(0, 7)) {
      job.recordStep(participant, now, { counts: {} });
    }
    await jobs.save(job);
    const platform = () =>
      validator.validate({ tenantId: job.tenantId, jobId: job.id, participant: 'PLATFORM' });

    await expect(platform()).resolves.toEqual({ admitted: false, reason: 'PHASE_NOT_REACHED' });

    job.recordStep(NON_ROOT_PURGE_PARTICIPANTS[7]!, now, { counts: {} });
    await jobs.save(job);
    await expect(platform()).resolves.toEqual({ admitted: true });
  });
});
