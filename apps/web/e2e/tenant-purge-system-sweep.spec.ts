import { expect } from '@playwright/test';
import {
  clockTest as test,
  closeActorPages,
  expectBillingRetained,
  expectTenantErased,
  operatorSuspend,
  provisionTenant,
  publishBillingCron,
  purgeWarningsOf,
  readPurgeJob,
  seedPurgeData,
  waitForPurge,
} from './helpers/billing';

// UC-132 golden path (M27-S24): a never-paid trial the operator suspended is left alone until its
// 90-day retention is over, and the daily sweep then erases it with no human step. Assertions are per
// tenant: the sweep acts on every due tenant of the stack.

test.afterEach(closeActorPages);

test.describe('tenant purge: the daily sweep', () => {
  test('a never-paid tenant is erased once its retention is over, and not a day before', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(420_000);
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-purge-c' });
    await seedPurgeData(browser, tenant);
    await operatorSuspend(tenant.tenantId);

    await clock.advance({ days: 80 });
    await publishBillingCron('billing-tenant-purge');
    expect(
      await readPurgeJob(tenant.tenantId),
      'nothing is purged inside the retention',
    ).toBeNull();
    expect(await purgeWarningsOf(tenant.tenantId), 'no warning before its window').toBe(0);

    // Seven days before the deadline the sweep warns the manager; it never erases in the same run.
    await clock.advance({ days: 4 });
    await publishBillingCron('billing-tenant-purge');
    await expect.poll(() => purgeWarningsOf(tenant.tenantId), { timeout: 30_000 }).toBe(1);
    expect(await readPurgeJob(tenant.tenantId), 'the warning does not erase').toBeNull();

    await clock.advance({ days: 7 });
    await publishBillingCron('billing-tenant-purge');
    await waitForPurge(tenant.tenantId, 'COMPLETED');
    expect((await readPurgeJob(tenant.tenantId))?.reason).toBe('SUSPENSION_AGE');
    await expectTenantErased(tenant.tenantId);
    await expectBillingRetained(tenant.tenantId);
  });
});
