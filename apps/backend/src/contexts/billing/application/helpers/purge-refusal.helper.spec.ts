import { SubscriptionBuilder } from '../../../../test/builders/billing/subscription.builder';
import { TenantPurgeJobBuilder } from '../../../../test/builders/billing/tenant-purge-job.builder';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import { PurgeInProgressError } from '../../domain/errors/purge.errors';
import { ReactivateNotAllowedError } from '../../domain/errors/subscription-lifecycle.errors';
import type { PurgeJobStatus } from '../../domain/tenant-purge-job.types';
import { assertNotPurging } from './purge-refusal.helper';

describe('assertNotPurging', () => {
  const TENANT = '0190a000-0000-7000-8000-000000000001';
  let jobs: InMemoryTenantPurgeJobRepository;

  const marked = () =>
    new SubscriptionBuilder().withTenantId(TENANT).withPurgeRequestedAt(new Date()).build();

  beforeEach(() => {
    jobs = new InMemoryTenantPurgeJobRepository();
  });

  const seedJob = (status: PurgeJobStatus, tenantId = TENANT) => {
    jobs.saved.push(new TenantPurgeJobBuilder().withTenantId(tenantId).withStatus(status).build());
  };

  it.each<PurgeJobStatus>(['REQUESTED', 'IN_PROGRESS', 'FAILED'])(
    'refuses with PURGE_IN_PROGRESS while the latest job is %s',
    async (status) => {
      seedJob(status);
      await expect(assertNotPurging(marked(), jobs)).rejects.toBeInstanceOf(PurgeInProgressError);
    },
  );

  it('refuses with REACTIVATE_NOT_ALLOWED (PURGED) once the latest job is COMPLETED', async () => {
    seedJob('COMPLETED');
    const refusal = assertNotPurging(marked(), jobs);
    await expect(refusal).rejects.toBeInstanceOf(ReactivateNotAllowedError);
    await expect(refusal).rejects.toMatchObject({ reason: 'PURGED' });
  });

  it('judges by the newest job, not an older COMPLETED one (a re-purge in flight)', async () => {
    jobs.saved.push(
      new TenantPurgeJobBuilder()
        .withTenantId(TENANT)
        .withStatus('COMPLETED')
        .withRequestedAt(new Date(Date.now() - 86_400_000))
        .build(),
      new TenantPurgeJobBuilder().withTenantId(TENANT).withStatus('IN_PROGRESS').build(),
    );
    await expect(assertNotPurging(marked(), jobs)).rejects.toBeInstanceOf(PurgeInProgressError);
  });

  it('purge_marked_without_job_fails_closed: PURGE_IN_PROGRESS, never allowed', async () => {
    await expect(assertNotPurging(marked(), jobs)).rejects.toBeInstanceOf(PurgeInProgressError);
  });

  it('ignores another tenant job (tenant isolation)', async () => {
    seedJob('COMPLETED', '0190a000-0000-7000-8000-000000000099');
    await expect(assertNotPurging(marked(), jobs)).rejects.toBeInstanceOf(PurgeInProgressError);
  });

  it('unmarked_subscription_never_reads_the_job: returns without a lookup', async () => {
    const spy = jest.spyOn(jobs, 'findLatestByTenant');
    await expect(
      assertNotPurging(new SubscriptionBuilder().withTenantId(TENANT).build(), jobs),
    ).resolves.toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
  });

  it('allows a tenant with no subscription row (nothing to refuse)', async () => {
    await expect(assertNotPurging(null, jobs)).resolves.toBeUndefined();
  });
});
