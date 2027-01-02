// @tier critical
// @area platform

import { expect } from '@playwright/test';
import { uniqueTestEmail } from './helpers/auth';
import {
  clockTest as test,
  closeActorPages,
  deleteAccountAsOwner,
  expectBillingAnonymised,
  expectBillingRetained,
  expectNoFreeTextInAudit,
  expectSeeded,
  expectTenantErased,
  expectTenantNotOperational,
  expectTenantSuspendedAnswer,
  joinTenants,
  keptBillingRows,
  listRowOf,
  newActorPage,
  provisionTenant,
  reachSuspendedForNonPayment,
  readPurgeJob,
  readTenantAccess,
  seedPurgeData,
  seedStaffOfBothTenants,
  signInAsOwnerManager,
  signInManager,
  tenantRowCounts,
  waitForPurge,
} from './helpers/billing';

// UC-147 golden path (M27-S24): a paid tenant that went unpaid is suspended, the platform owner
// deletes it, and every context erases its rows. The screens of the delete (the refusal with its date,
// the form, the banner, the progress page) are M27-S19's; this spec asserts the END STATE across
// contexts, the kept Billing rows, the denial from the request on, a second tenant that keeps
// everything (with a customer and a staff member who belong to both), and that the slug is free again.

test.afterEach(closeActorPages);

test.describe('tenant purge: the operator deletes a suspended tenant', () => {
  test('every context is erased, Billing keeps its rows, the other tenant is untouched and the slug can be reused', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(600_000);
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-purge-a' });
    const survivor = await provisionTenant({ exempt: true, prefix: 'e2e-purge-a2' });
    const data = await seedPurgeData(browser, tenant);
    // A customer and a staff member who belong to both tenants.
    const survivorManager = await newActorPage(browser);
    await signInManager(survivorManager, survivor);
    const sharedCustomer = await newActorPage(browser);
    await joinTenants(sharedCustomer, uniqueTestEmail('purge-shared'), [
      tenant.slug,
      survivor.slug,
    ]);
    await seedStaffOfBothTenants(data.managerPage, tenant, survivorManager, survivor);
    await sharedCustomer.goto('/switch-tenant');
    // The list offers the OTHER tenant of the person, the one about to be purged.
    await expect(sharedCustomer.getByTestId('switch-tenant-option')).toHaveCount(1);

    await reachSuspendedForNonPayment(data.managerPage, clock, tenant.tenantId);
    await clock.advance({ hours: 25 });

    await expectSeeded(tenant.tenantId);
    const kept = await keptBillingRows(tenant.tenantId);
    expect(kept.charges.length, 'the paid, overdue and recovery charges').toBeGreaterThan(0);
    const survivorBefore = await tenantRowCounts(survivor.tenantId);
    // A suspended tenant's manager still reads the billing page: only the purge request closes it.
    expect((await data.managerPage.request.get('/v1/billing/summary')).status()).toBe(200);

    const owner = await newActorPage(browser);
    await signInAsOwnerManager(owner);
    const typedReason = 'E2E: the operator deletes the tenant';
    await deleteAccountAsOwner(owner, tenant, typedReason);

    // From the request on every actor of the tenant is refused, under every policy.
    await expectTenantSuspendedAnswer(data.managerPage, '/v1/billing/summary');
    await expectTenantSuspendedAnswer(data.customerPage, '/v1/availability-alerts');
    await expectTenantNotOperational(tenant.tenantId);

    await waitForPurge(tenant.tenantId, 'COMPLETED');
    const job = await readPurgeJob(tenant.tenantId);
    expect(job?.reason).toBe('OPERATOR_REQUEST');
    expect(job?.steps).toHaveLength(9);
    expect(job?.steps.at(-1)).toBe('PLATFORM');
    await expectTenantErased(tenant.tenantId);
    await expectBillingRetained(tenant.tenantId, kept);
    await expectBillingAnonymised(tenant.tenantId);
    await expectNoFreeTextInAudit(tenant.tenantId, typedReason);
    // The tenant's public address no longer resolves, and its row left the owner's list.
    expect((await owner.request.get(`/${tenant.slug}`)).status()).toBe(404);
    expect(await listRowOf(owner, tenant.tenantId)).toBeNull();

    // The other tenant keeps every row and its access, and the person who belonged to both sees one.
    const survivorAfter = await tenantRowCounts(survivor.tenantId);
    // The relay and retention cleanups move rows of the shared schema on their own; every other table
    // of the surviving tenant keeps what it had.
    for (const [table, rows] of Object.entries(survivorBefore)) {
      if (table.startsWith('shared.')) continue;
      expect(survivorAfter[table], table).toBeGreaterThanOrEqual(rows);
    }
    expect((await readTenantAccess(survivor.tenantId)).operational).toBe(true);
    await sharedCustomer.goto('/switch-tenant');
    // Nothing else to switch to: the page sends the person back to the tenant that is left.
    await expect(sharedCustomer).toHaveURL(`/${survivor.slug}`);

    const reborn = await provisionTenant({
      exempt: false,
      prefix: 'e2e-purge-a',
      slug: tenant.slug,
    });
    expect(reborn.slug).toBe(tenant.slug);
    expect(reborn.tenantId).not.toBe(tenant.tenantId);
  });
});
