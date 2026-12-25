import { AppLogger } from '../../../../shared/observability/app-logger';
import { SubscriptionBuilder } from '../../../../test/builders/billing';
import { AdvanceableClock } from '../../../../test/infrastructure/advanceable-clock';
import { InMemoryOperatorAuditRepository } from '../../../../test/repositories/billing/in-memory-operator-audit.repository';
import { InMemoryBillingPlatformPort } from '../../../../test/infrastructure/in-memory-billing-platform.port';
import { InMemoryOutboxPublisher } from '../../../../test/infrastructure/in-memory-outbox-publisher';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryBillingAccountRepository } from '../../../../test/repositories/billing/in-memory-billing-account.repository';
import { InMemorySubscriptionRepository } from '../../../../test/repositories/billing/in-memory-subscription.repository';
import { InMemoryTenantPurgeJobRepository } from '../../../../test/repositories/billing/in-memory-tenant-purge-job.repository';
import { TenantPurgeRequesterService } from '../services/tenant-purge-requester.service';
import { SweepTenantPurgeUseCase } from '../use-cases/sweep-tenant-purge.use-case';
import { RunTenantPurgeSweepJob } from './run-tenant-purge-sweep.job';

// A page of 2, so paging is reachable with a handful of rows.
jest.mock('../../domain/billing-constants', () => ({
  ...jest.requireActual('../../domain/billing-constants'),
  BILLING_JOB_PAGE_SIZE: 2,
}));

const NOW = new Date('2026-12-10T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

describe('RunTenantPurgeSweepJob (UC-132)', () => {
  let subscriptions: InMemorySubscriptionRepository;
  let sweepTenant: SweepTenantPurgeUseCase;
  let job: RunTenantPurgeSweepJob;

  // One warned-and-due tenant per day of suspension: a distinct place in the selection order.
  const seedDue = async (count: number) => {
    const seeded = [];
    for (let day = 0; day < count; day += 1) {
      const subscription = new SubscriptionBuilder()
        .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - (200 + day) * DAY_MS))
        .build();
      await subscriptions.save(subscription);
      seeded.push(subscription);
    }
    return seeded;
  };

  beforeEach(() => {
    const txManager = new InMemoryTransactionManager();
    const outbox = new InMemoryOutboxPublisher(txManager);
    subscriptions = new InMemorySubscriptionRepository(outbox);
    const clock = new AdvanceableClock(NOW);
    const request = new TenantPurgeRequesterService(
      subscriptions,
      new InMemoryTenantPurgeJobRepository(),
      outbox,
      new InMemoryOperatorAuditRepository(),
      new InMemoryBillingPlatformPort(),
      txManager,
      clock,
    );
    sweepTenant = new SweepTenantPurgeUseCase(
      subscriptions,
      new InMemoryBillingAccountRepository(),
      txManager,
      clock,
      request,
    );
    job = new RunTenantPurgeSweepJob(subscriptions, clock, sweepTenant);
    jest.restoreAllMocks();
  });

  it('pages_the_selection_by_keyset_and_visits_every_tenant_once_across_pages', async () => {
    await seedDue(5);

    const result = await job.run({ correlationId: 'corr-job' });

    expect(result).toMatchObject({ selected: 5, failed: 0, outcomes: { WARNED: 5 } });
  });

  it('a_warned_tenant_that_must_still_wait_stays_selected_and_does_not_starve_the_rows_behind_it', async () => {
    const [first, ...rest] = await seedDue(4);
    // The first row (the oldest suspension) is warned just now: it waits seven days and stays selected.
    const waiting = new SubscriptionBuilder()
      .withTenantId(first!.tenantId)
      .withSuspension('NON_PAYMENT', new Date(NOW.getTime() - 300 * DAY_MS))
      .withPurgeWarnedAt(new Date(NOW.getTime() - DAY_MS))
      .build();
    await subscriptions.save(waiting);

    const result = await job.run({ correlationId: 'corr-job' });

    expect(result.selected).toBe(rest.length + 1);
    expect(result.outcomes.WARNED).toBe(rest.length);
    expect(result.outcomes.UNCHANGED).toBe(1);
  });

  it('one_failing_tenant_does_not_stop_the_others_and_the_first_error_is_rethrown_after_the_run_line', async () => {
    const seeded = await seedDue(3);
    const real = sweepTenant.execute.bind(sweepTenant);
    jest.spyOn(sweepTenant, 'execute').mockImplementation(async (input) => {
      if (input.tenantId === seeded[1]!.tenantId) throw new Error('boom');
      return real(input);
    });
    const logged = jest.spyOn(AppLogger.prototype, 'log');

    await expect(job.run({ correlationId: 'corr-job' })).rejects.toThrow(
      '1 subscriptions failed the purge sweep',
    );

    expect(seeded[0]!.purgeWarning7SentAt).not.toBeNull();
    expect(seeded[2]!.purgeWarning7SentAt).not.toBeNull();
    expect(logged).toHaveBeenCalledWith(
      'billing_tenant_purge_run',
      expect.objectContaining({ correlationId: 'corr-job', selected: 3, failed: 1 }),
    );
  });

  it('a_run_with_nothing_due_visits_nobody', async () => {
    await subscriptions.save(new SubscriptionBuilder().build());

    expect(await job.run({ correlationId: 'corr-job' })).toEqual({
      selected: 0,
      outcomes: {},
      failed: 0,
    });
  });
});
