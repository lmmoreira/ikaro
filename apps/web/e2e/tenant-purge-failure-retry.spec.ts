// @tier standard
// @area platform

import { expect } from '@playwright/test';
import {
  addPurgeBlocker,
  clockTest as test,
  closeActorPages,
  expectSeeded,
  expectTenantErased,
  expectTenantNotOperational,
  listRowOf,
  newActorPage,
  deleteAccountAsOwner,
  operatorSuspend,
  provisionTenant,
  readPurgeJob,
  removePurgeBlocker,
  seedPurgeData,
  signInAsOwnerManager,
  tenantRowExists,
  waitForPurge,
} from './helpers/billing';

// UC-149 failure path (M27-S24): a real foreign key stops the BOOKING step, the job fails at once
// with fewer than eight steps recorded and no PLATFORM step, the tenant and its slug are still there, and after
// the blocker is removed the real "Tentar novamente" completes the erasure.

test.afterEach(async () => {
  await removePurgeBlocker();
  await closeActorPages();
});

test.describe('tenant purge: a failed step is retried', () => {
  test('the operator retries after the blocker is gone and the purge completes', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(420_000);
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-purge-d' });
    const data = await seedPurgeData(browser, tenant);
    await expectSeeded(tenant.tenantId);
    await addPurgeBlocker(tenant.tenantId, data.bookingId);
    await operatorSuspend(tenant.tenantId);
    await clock.advance({ hours: 25 });

    const owner = await newActorPage(browser);
    await signInAsOwnerManager(owner);
    await deleteAccountAsOwner(owner, tenant, 'E2E: the purge fails once');

    await waitForPurge(tenant.tenantId, 'FAILED');
    const failed = await readPurgeJob(tenant.tenantId);
    // The participants run side by side and a failed job records no later step, so how many of the
    // other seven finished first varies (STORAGE is the slow one): the invariant is fewer than eight.
    expect(failed!.steps.length).toBeLessThan(8);
    expect(failed?.steps).not.toContain('BOOKING');
    expect(failed?.steps).not.toContain('PLATFORM');
    expect(await tenantRowExists(tenant.tenantId)).toBe(true);
    // A half-erased tenant stays unreachable while the job is failed.
    await expectTenantNotOperational(tenant.tenantId);

    // The accounts grid names the step the job failed at.
    const row = await listRowOf(owner, tenant.tenantId);
    await expect(row!.getByTestId('account-purge-state')).toContainText(/Falhou em|Failed at/);

    await owner.goto(`/dashboard/platform/accounts/${tenant.tenantId}/purge?job=${failed!.id}`);
    const bookingStep = owner.locator('[data-testid="purge-step"][data-participant="BOOKING"]');
    await expect(bookingStep).toHaveAttribute('data-state', 'failed');
    await expect(
      owner.locator('[data-testid="purge-step"][data-participant="PLATFORM"]'),
    ).toHaveAttribute('data-state', 'pending');

    await removePurgeBlocker();
    await owner.getByTestId('purge-retry').first().click();
    await expect(owner.getByTestId('purge-completed')).toBeVisible({ timeout: 60_000 });

    await waitForPurge(tenant.tenantId, 'COMPLETED');
    expect((await readPurgeJob(tenant.tenantId))?.steps).toHaveLength(9);
    await expectTenantErased(tenant.tenantId);
  });
});
