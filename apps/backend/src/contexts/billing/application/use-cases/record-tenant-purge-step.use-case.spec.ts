import { TenantPurgeWorkRecordBuilder } from '../../../../test/builders/shared';
import { TenantPurgeJobBuilder } from '../../../../test/builders/billing';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTenantPurgeWorkRepository } from '../../../../test/infrastructure/in-memory-tenant-purge-work.repository';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import { AppLogger } from '../../../../shared/observability/app-logger';
import {
  NON_ROOT_PURGE_PARTICIPANTS,
  type PurgeParticipant,
} from '../../../../shared/purge/purge-participants';
import { PurgeJobInvariantError } from '../../domain/errors/purge.errors';
import type { TenantPurgeJob } from '../../domain/tenant-purge-job.aggregate';
import { RecordTenantPurgeStepUseCase } from './record-tenant-purge-step.use-case';

const CORRELATION = 'corr-step-1';

describe('RecordTenantPurgeStepUseCase', () => {
  let outbox: InMemoryOutboxPublisher;
  let jobs: InMemoryTenantPurgeJobRepository;
  let work: InMemoryTenantPurgeWorkRepository;
  let useCase: RecordTenantPurgeStepUseCase;
  let log: jest.SpyInstance;

  const seedJob = (recorded: readonly PurgeParticipant[] = []): TenantPurgeJob => {
    const job = new TenantPurgeJobBuilder().withStatus('IN_PROGRESS').withSteps(recorded).build();
    jobs.saved.push(job);
    return job;
  };
  const seedWork = (
    job: TenantPurgeJob,
    participant: PurgeParticipant,
    counts: Record<string, number> = { rows: 2 },
    metadata: Record<string, unknown> | null = null,
  ): void => {
    work.seed(
      new TenantPurgeWorkRecordBuilder()
        .withTenantId(job.tenantId)
        .withJobId(job.id)
        .withParticipant(participant)
        .withCompleted({ counts, metadata })
        .build(),
    );
  };
  const record = (job: TenantPurgeJob, participant: PurgeParticipant) =>
    useCase.execute({
      tenantId: job.tenantId,
      jobId: job.id,
      participant,
      correlationId: CORRELATION,
    });

  beforeEach(() => {
    const txManager = new InMemoryTransactionManager();
    outbox = new InMemoryOutboxPublisher(txManager);
    jobs = new InMemoryTenantPurgeJobRepository();
    work = new InMemoryTenantPurgeWorkRepository();
    useCase = new RecordTenantPurgeStepUseCase(jobs, work, outbox, txManager);
    log = jest.spyOn(AppLogger.prototype, 'log').mockImplementation();
  });

  afterEach(() => jest.restoreAllMocks());

  it('records the step from the stored durable result and moves the first step to IN_PROGRESS', async () => {
    const job = new TenantPurgeJobBuilder().withStatus('REQUESTED').build();
    jobs.saved.push(job);
    seedWork(job, 'BOOKING', { bookings: 5, lines: 9 }, { note: 'x' });

    const result = await record(job, 'BOOKING');

    expect(result).toEqual({ recorded: true, rootRequested: false, completed: false });
    expect(job.status).toBe('IN_PROGRESS');
    expect(job.steps).toHaveLength(1);
    expect(job.steps[0]).toMatchObject({
      participant: 'BOOKING',
      counts: { bookings: 5, lines: 9 },
      metadata: { note: 'x' },
    });
    expect(job.steps[0].completedAt).toEqual(
      work.get({ tenantId: job.tenantId, jobId: job.id, participant: 'BOOKING' })?.completedAt,
    );
    expect(outbox.published).toHaveLength(0);
  });

  it('a duplicate completion of one participant is a no-op', async () => {
    const job = seedJob();
    seedWork(job, 'STAFF');
    await record(job, 'STAFF');

    await expect(record(job, 'STAFF')).resolves.toEqual({
      recorded: false,
      ignoredReason: 'NOT_RECORDED',
      rootRequested: false,
      completed: false,
    });
    expect(job.steps).toHaveLength(1);
  });

  it('enqueues TenantPurgeRootRequested only with the eighth distinct non-root step, once', async () => {
    const seven = NON_ROOT_PURGE_PARTICIPANTS.slice(0, 7);
    const eighth = NON_ROOT_PURGE_PARTICIPANTS[7];
    const job = seedJob(seven);
    seedWork(job, eighth);

    const result = await record(job, eighth);

    expect(result).toEqual({ recorded: true, rootRequested: true, completed: false });
    expect(outbox.published).toEqual([
      expect.objectContaining({
        eventName: 'TenantPurgeRootRequested',
        tenantId: job.tenantId,
        correlationId: CORRELATION,
        data: { purgeJobId: job.id },
      }),
    ]);

    await record(job, eighth);
    expect(outbox.published).toHaveLength(1);
  });

  it('ignores PLATFORM before the eight other steps and completes the job after them', async () => {
    const job = seedJob(NON_ROOT_PURGE_PARTICIPANTS.slice(0, 7));
    seedWork(job, 'PLATFORM');
    await expect(record(job, 'PLATFORM')).resolves.toMatchObject({
      recorded: false,
      ignoredReason: 'NOT_RECORDED',
    });
    expect(job.status).toBe('IN_PROGRESS');

    const ready = seedJob(NON_ROOT_PURGE_PARTICIPANTS);
    seedWork(ready, 'PLATFORM', { tenants: 1 });
    await expect(record(ready, 'PLATFORM')).resolves.toEqual({
      recorded: true,
      rootRequested: false,
      completed: true,
    });
    expect(ready.status).toBe('COMPLETED');
    expect(outbox.published).toHaveLength(0);
  });

  it("acknowledges an unknown job and another tenant's job without recording", async () => {
    const job = seedJob();
    seedWork(job, 'BOOKING');

    await expect(
      useCase.execute({
        tenantId: job.tenantId,
        jobId: 'unknown-job',
        participant: 'BOOKING',
        correlationId: CORRELATION,
      }),
    ).resolves.toMatchObject({ recorded: false, ignoredReason: 'JOB_NOT_FOUND' });
    await expect(
      useCase.execute({
        tenantId: 'another-tenant',
        jobId: job.id,
        participant: 'BOOKING',
        correlationId: CORRELATION,
      }),
    ).resolves.toMatchObject({ recorded: false, ignoredReason: 'JOB_NOT_FOUND' });
    expect(job.steps).toHaveLength(0);
  });

  it('ignores a completion with no work row, an unfinished work row, or a work row of another participant', async () => {
    const job = seedJob();
    await expect(record(job, 'BOOKING')).resolves.toMatchObject({
      recorded: false,
      ignoredReason: 'WORK_NOT_COMPLETED',
    });

    await work.createIfAbsent(
      { tenantId: job.tenantId, jobId: job.id, participant: 'BOOKING' },
      new Date(),
    );
    await expect(record(job, 'BOOKING')).resolves.toMatchObject({
      recorded: false,
      ignoredReason: 'WORK_NOT_COMPLETED',
    });

    seedWork(job, 'CUSTOMER');
    await expect(record(job, 'BOOKING')).resolves.toMatchObject({
      ignoredReason: 'WORK_NOT_COMPLETED',
    });
    expect(job.steps).toHaveLength(0);
  });

  it.each(['FAILED', 'COMPLETED'] as const)(
    'a %s job ignores the step and stays as it was',
    async (status) => {
      const job = new TenantPurgeJobBuilder().withStatus(status).build();
      jobs.saved.push(job);
      seedWork(job, 'BOOKING');

      await expect(record(job, 'BOOKING')).resolves.toMatchObject({
        recorded: false,
        ignoredReason: 'NOT_RECORDED',
      });
      expect(job.status).toBe(status);
      expect(job.steps).toHaveLength(0);
    },
  );

  it('a malformed stored result still throws, even for a terminal job (validation runs first)', async () => {
    const job = new TenantPurgeJobBuilder().withStatus('COMPLETED').build();
    jobs.saved.push(job);
    seedWork(job, 'BOOKING', { rows: -1 });

    await expect(record(job, 'BOOKING')).rejects.toBeInstanceOf(PurgeJobInvariantError);
  });

  it('rethrows an event naming no known participant before any lookup, even for an unknown or a terminal job', async () => {
    const terminal = new TenantPurgeJobBuilder().withStatus('COMPLETED').build();
    jobs.saved.push(terminal);

    await expect(record(terminal, 'BOGUS' as PurgeParticipant)).rejects.toBeInstanceOf(
      PurgeJobInvariantError,
    );
    await expect(
      useCase.execute({
        tenantId: terminal.tenantId,
        jobId: 'unknown-job',
        participant: 'BOGUS' as PurgeParticipant,
        correlationId: CORRELATION,
      }),
    ).rejects.toBeInstanceOf(PurgeJobInvariantError);
  });

  it('logs tenant_purge_completed once after the job completes, with the counts and no personal data, and never again', async () => {
    const job = seedJob(NON_ROOT_PURGE_PARTICIPANTS);
    seedWork(job, 'PLATFORM', { tenants: 1 });

    await record(job, 'PLATFORM');
    await record(job, 'PLATFORM');

    const lines = log.mock.calls.filter(([message]) => message === 'tenant_purge_completed');
    expect(lines).toHaveLength(1);
    expect(lines[0][1]).toEqual({
      tenantId: job.tenantId,
      correlationId: CORRELATION,
      purgeJobId: job.id,
      reason: job.reason,
      counts: expect.objectContaining({ PLATFORM: { tenants: 1 } }),
    });
  });
});
