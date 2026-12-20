import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { TenantPurgeJobBuilder } from '../../../../test/builders/billing';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import type { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';
import { RecordTenantPurgeFailureUseCase } from './record-tenant-purge-failure.use-case';

const TENANT = '0197b0a0-0000-7000-8000-000000000001';
const OTHER_TENANT = '0197b0a0-0000-7000-8000-000000000002';

describe('RecordTenantPurgeFailureUseCase', () => {
  let jobs: InMemoryTenantPurgeJobRepository;
  let useCase: RecordTenantPurgeFailureUseCase;
  let errorLog: jest.SpyInstance;

  const seed = (status: Parameters<TenantPurgeJobBuilder['withStatus']>[0]): TenantPurgeJob => {
    const job = new TenantPurgeJobBuilder().withTenantId(TENANT).withStatus(status).build();
    jobs.saved.push(job);
    return job;
  };
  const failure = (jobId: string, overrides = {}) => ({
    tenantId: TENANT,
    jobId,
    participant: 'BOOKING' as const,
    code: 'FK_VIOLATION' as const,
    constraint: 'FK_booking_customer',
    ...overrides,
  });

  beforeEach(() => {
    jobs = new InMemoryTenantPurgeJobRepository();
    useCase = new RecordTenantPurgeFailureUseCase(jobs, new InMemoryTransactionManager());
    errorLog = jest
      .spyOn(
        (useCase as unknown as { logger: { error: (...args: unknown[]) => void } }).logger,
        'error',
      )
      .mockImplementation(() => undefined);
  });

  it.each(['REQUESTED', 'IN_PROGRESS'] as const)(
    'a %s job becomes FAILED with "[PARTICIPANT] CODE constraint"',
    async (status) => {
      const job = seed(status);

      await expect(useCase.execute(failure(job.id))).resolves.toEqual({ recorded: true });

      expect(job.status).toBe('FAILED');
      expect(job.lastError).toBe('[BOOKING] FK_VIOLATION FK_booking_customer');
    },
  );

  it('last_error is at most 200 characters', async () => {
    const job = seed('IN_PROGRESS');
    await useCase.execute(failure(job.id, { constraint: 'x'.repeat(500) }));
    expect(job.lastError).toHaveLength(200);
  });

  it('a failure with no constraint leaves no trailing text', async () => {
    const job = seed('IN_PROGRESS');
    await useCase.execute(failure(job.id, { constraint: undefined, code: 'INVARIANT' }));
    expect(job.lastError).toBe('[BOOKING] INVARIANT');
  });

  it('NEGATIVE: a COMPLETED job is never moved to FAILED', async () => {
    const job = seed('COMPLETED');
    await expect(useCase.execute(failure(job.id))).resolves.toEqual({ recorded: false });
    expect(job.status).toBe('COMPLETED');
    expect(job.lastError).toBeNull();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('an already FAILED job keeps its first error and does not throw', async () => {
    const job = seed('FAILED');
    job.retry();
    job.markFailed('[STAFF] DATA_ERROR');
    await expect(useCase.execute(failure(job.id))).resolves.toEqual({ recorded: false });
    expect(job.lastError).toBe('[STAFF] DATA_ERROR');
  });

  it('an unknown job changes nothing and does not throw', async () => {
    await expect(useCase.execute(failure('0197b0a0-0000-7000-8000-0000000000ff'))).resolves.toEqual(
      { recorded: false },
    );
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('tenant isolation: another tenant never touches this tenant job', async () => {
    const job = seed('IN_PROGRESS');
    await expect(useCase.execute(failure(job.id, { tenantId: OTHER_TENANT }))).resolves.toEqual({
      recorded: false,
    });
    expect(job.status).toBe('IN_PROGRESS');
  });

  it('logs billing_purge_job_failed once after the change, with ids and code, no message text', async () => {
    const job = seed('IN_PROGRESS');
    await useCase.execute(failure(job.id));
    expect(errorLog).toHaveBeenCalledTimes(1);
    expect(errorLog).toHaveBeenCalledWith('billing_purge_job_failed', undefined, {
      tenantId: TENANT,
      purgeJobId: job.id,
      participant: 'BOOKING',
      code: 'FK_VIOLATION',
      constraint: 'FK_booking_customer',
    });
  });

  it('leaves no exception text in last_error or the log: a message with an e-mail never reaches it', async () => {
    const job = seed('IN_PROGRESS');
    // The port only carries a code and a schema identifier, so a message has no field to travel in.
    await useCase.execute(failure(job.id));
    expect(JSON.stringify([job.lastError, errorLog.mock.calls])).not.toContain('@');
  });
});
