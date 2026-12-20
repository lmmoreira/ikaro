import { TenantPurgeJobBuilder } from '../../../../test/builders/billing';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import { RecordTenantPurgeFailureUseCase } from '../../application/use-cases/record-tenant-purge-failure.use-case';
import { BillingTenantPurgeFailureRecorder } from './billing-tenant-purge-failure-recorder';

describe('BillingTenantPurgeFailureRecorder', () => {
  it('hands the failure to the record use case, which marks the tenant job FAILED', async () => {
    const jobs = new InMemoryTenantPurgeJobRepository();
    const job = new TenantPurgeJobBuilder().withStatus('IN_PROGRESS').build();
    jobs.saved.push(job);
    const useCase = new RecordTenantPurgeFailureUseCase(jobs, new InMemoryTransactionManager());
    jest.spyOn(Reflect.get(useCase, 'logger') as { error: () => void }, 'error').mockReturnValue();
    const recorder = new BillingTenantPurgeFailureRecorder(useCase);

    await expect(
      recorder.record({
        tenantId: job.tenantId,
        jobId: job.id,
        participant: 'STAFF',
        code: 'CHECK_VIOLATION',
        constraint: 'CHK_staff_x',
      }),
    ).resolves.toBeUndefined();

    expect(job.status).toBe('FAILED');
    expect(job.lastError).toBe('[STAFF] CHECK_VIOLATION CHK_staff_x');
  });

  it('acknowledges a failure for an unknown job without throwing', async () => {
    const useCase = new RecordTenantPurgeFailureUseCase(
      new InMemoryTenantPurgeJobRepository(),
      new InMemoryTransactionManager(),
    );
    const recorder = new BillingTenantPurgeFailureRecorder(useCase);

    await expect(
      recorder.record({
        tenantId: 't',
        jobId: 'j',
        participant: 'STAFF',
        code: 'DATA_ERROR',
      }),
    ).resolves.toBeUndefined();
  });
});
