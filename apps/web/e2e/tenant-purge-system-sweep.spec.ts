// @tier critical
// @area platform

import { expect } from '@playwright/test';
import {
  clockTest as test,
  closeActorPages,
  expectBillingRetained,
  expectSeeded,
  expectTenantErased,
  keptBillingRows,
  operatorSuspend,
  provisionTenant,
  publishBillingCron,
  purgeWarningsOf,
  readPurgeJob,
  readPurgeWarningMark,
  atLeastDaysAfter,
  seedPurgeData,
  waitForPurge,
} from './helpers/billing';

// UC-132 golden path (M27-S24): a never-paid trial the operator suspended is left alone until its
// 90-day retention is over, and the daily sweep then erases it with no human step. Assertions are per
// tenant: the sweep acts on every due tenant of the stack.

test.afterEach(closeActorPages);

test.describe('tenant purge: the daily sweep', () => {
  test('a never-paid tenant is warned on day 83 and erased seven days later', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(420_000);
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-purge-c' });
    await seedPurgeData(browser, tenant);
    await operatorSuspend(tenant.tenantId);
    await expectSeeded(tenant.tenantId);
    const kept = await keptBillingRows(tenant.tenantId);

    // Day 83 is the first day the warning is due for a never-paid tenant (90 days less the 7 of
    // notice). The sweep warns, and never erases in the run that warns: both are read from rows that
    // survive, and the warning log row is read now because the purge erases it with the rest.
    const beforeAdvance = new Date().toISOString();
    await clock.advance({ days: 83 });
    await publishBillingCron('billing-tenant-purge');
    await expect.poll(() => purgeWarningsOf(tenant.tenantId), { timeout: 30_000 }).toBe(1);
    const mark = await readPurgeWarningMark(tenant.tenantId);
    expect(mark, 'the warning mark is on the subscription').not.toBeNull();
    // The mark is stamped by the dev clock at day 83 or later (the day-82 side of the boundary is
    // pinned in the sweep use case and selector specs, where a run is observable).
    expect(atLeastDaysAfter(beforeAdvance, mark!, 83)).toBe(true);
    expect(await readPurgeJob(tenant.tenantId), 'the warning run does not erase').toBeNull();

    await clock.advance({ days: 7 });
    await publishBillingCron('billing-tenant-purge');
    await waitForPurge(tenant.tenantId, 'COMPLETED');
    const job = await readPurgeJob(tenant.tenantId);
    expect(job?.reason).toBe('SUSPENSION_AGE');
    // The purge was requested only once the seven days of notice had passed.
    expect(atLeastDaysAfter(mark!, job!.requestedAt, 7)).toBe(true);
    await expectTenantErased(tenant.tenantId);
    await expectBillingRetained(tenant.tenantId, kept);
  });
});
