import { TenantPurgeJobBuilder } from '../../../../test/builders/billing/tenant-purge-job.builder';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import {
  NON_ROOT_PURGE_PARTICIPANTS,
  type PurgeParticipant,
} from '../../../../shared/purge/purge-participants';
import type { PurgeJobStatus } from '../../domain/tenant-purge-job.types';
import { BillingTenantPurgeDispatchValidator } from './billing-tenant-purge-dispatch-validator';

describe('BillingTenantPurgeDispatchValidator', () => {
  const tenantId = 'tenant-a';
  const jobId = 'job-1';
  let jobs: InMemoryTenantPurgeJobRepository;
  let validator: BillingTenantPurgeDispatchValidator;

  const seed = (
    status: PurgeJobStatus,
    steps: readonly PurgeParticipant[] = [],
    owner = tenantId,
  ): void => {
    jobs.saved.push(
      new TenantPurgeJobBuilder()
        .withId(jobId)
        .withTenantId(owner)
        .withStatus(status)
        .withSteps(steps)
        .build(),
    );
  };
  const validate = (participant: PurgeParticipant) =>
    validator.validate({ tenantId, jobId, participant });

  beforeEach(() => {
    jobs = new InMemoryTenantPurgeJobRepository();
    validator = new BillingTenantPurgeDispatchValidator(jobs);
  });

  it('refuses an unknown job', async () => {
    await expect(validate('BOOKING')).resolves.toEqual({
      admitted: false,
      reason: 'JOB_NOT_FOUND',
    });
  });

  it("refuses another tenant's job: the event's tenant must own the job", async () => {
    seed('IN_PROGRESS', [], 'tenant-b');
    await expect(validate('BOOKING')).resolves.toEqual({
      admitted: false,
      reason: 'JOB_NOT_FOUND',
    });
  });

  it.each(['FAILED', 'COMPLETED'] as const)('refuses a %s job', async (status) => {
    seed(status);
    await expect(validate('BOOKING')).resolves.toEqual({
      admitted: false,
      reason: 'JOB_NOT_ACTIVE',
    });
  });

  it.each(['REQUESTED', 'IN_PROGRESS'] as const)(
    'admits a non-root participant on a %s job',
    async (status) => {
      seed(status);
      await expect(validate('BOOKING')).resolves.toEqual({ admitted: true });
    },
  );

  it('refuses PLATFORM before the eight other participants are recorded', async () => {
    seed('IN_PROGRESS', NON_ROOT_PURGE_PARTICIPANTS.slice(0, 7));
    await expect(validate('PLATFORM')).resolves.toEqual({
      admitted: false,
      reason: 'PHASE_NOT_REACHED',
    });
  });

  it('admits PLATFORM once the eight other participants are recorded', async () => {
    seed('IN_PROGRESS', NON_ROOT_PURGE_PARTICIPANTS);
    await expect(validate('PLATFORM')).resolves.toEqual({ admitted: true });
  });
});
