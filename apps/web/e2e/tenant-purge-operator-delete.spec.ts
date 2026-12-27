import { expect } from '@playwright/test';
import {
  clockTest as test,
  closeActorPages,
  expectBillingRetained,
  expectNoFreeTextInAudit,
  expectTenantErased,
  deleteAccountAsOwner,
  provisionTenant,
  reachSuspendedForNonPayment,
  readPurgeJob,
  seedPurgeData,
  signInAsOwnerManager,
  waitForPurge,
  newActorPage,
} from './helpers/billing';

// UC-147 golden path (M27-S24): a paid tenant that went unpaid is suspended, the platform owner
// deletes it, and every context erases its rows. The screens of the delete (the refusal with its date,
// the form, the banner, the progress page) are M27-S19's; this spec asserts the END STATE across
// contexts, the kept Billing rows, and that the slug is free again.

test.afterEach(closeActorPages);

test.describe('tenant purge: the operator deletes a suspended tenant', () => {
  test('every context is erased, Billing keeps its rows, and the slug can be reused', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(420_000);
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-purge-a' });
    const data = await seedPurgeData(browser, tenant);
    await reachSuspendedForNonPayment(data.managerPage, clock, tenant.tenantId);
    await clock.advance({ hours: 25 });

    const owner = await newActorPage(browser);
    await signInAsOwnerManager(owner);
    const typedReason = 'E2E: the operator deletes the tenant';
    await deleteAccountAsOwner(owner, tenant, typedReason);

    await waitForPurge(tenant.tenantId, 'COMPLETED');
    const job = await readPurgeJob(tenant.tenantId);
    expect(job?.reason).toBe('OPERATOR_REQUEST');
    expect(job?.steps).toHaveLength(9);
    expect(job?.steps.at(-1)).toBe('PLATFORM');
    await expectTenantErased(tenant.tenantId);
    await expectBillingRetained(tenant.tenantId);
    await expectNoFreeTextInAudit(tenant.tenantId, typedReason);
    // The tenant's public address no longer resolves.
    expect((await owner.request.get(`/${tenant.slug}`)).status()).toBe(404);

    const reborn = await provisionTenant({
      exempt: false,
      prefix: 'e2e-purge-a',
      slug: tenant.slug,
    });
    expect(reborn.slug).toBe(tenant.slug);
    expect(reborn.tenantId).not.toBe(tenant.tenantId);
  });
});
