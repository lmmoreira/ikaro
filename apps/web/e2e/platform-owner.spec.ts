import { expect, test, type Page } from '@playwright/test';
import { loginAsStaff } from './helpers/auth';
import {
  OWNER_SLUG,
  operatorUnsuspend,
  provisionTenant,
  readTenantAccess,
  signInAsOwnerManager,
} from './helpers/billing';

// UC-111 / UC-112 / UC-137 from the dashboard (M26-S42): the platform owner's manager runs the operator
// cases from "Somente Ikaro", and nobody else even sees the section. Spanning scenario: the real BFF,
// backend guard and routing, which a jsdom spec cannot exercise. The tenant is provisioned by the spec and
// suspended through the UI; it is unsuspended in the cleanup on every path (a no-op when not suspended).

let tenantToRestore: string | undefined;

test.afterEach(async () => {
  if (tenantToRestore !== undefined) {
    await operatorUnsuspend(tenantToRestore);
    tenantToRestore = undefined;
  }
});

async function openAccountAction(page: Page, tenantId: string, action: string): Promise<void> {
  // The list is filtered to nothing the spec controls, so go to the action page directly: it finds the account itself.
  await page.goto(`/dashboard/platform/accounts/${tenantId}/${action}`);
}

test.describe('platform owner: "Somente Ikaro"', () => {
  test('the owner suspends and reactivates a tenant, and previews a price change', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-owner' });
    tenantToRestore = tenant.tenantId;
    await signInAsOwnerManager(page);

    await test.step('the section is in the sidebar', async () => {
      await page.goto('/dashboard/platform/accounts');
      await expect(page.getByTestId('sidebar-platform-label')).toBeVisible();
      await expect(page.getByTestId('sidebar-nav-platform-accounts')).toBeVisible();
      await expect(page.getByTestId('sidebar-nav-platform-prices')).toBeVisible();
      await expect(page.getByTestId('accounts-list')).toBeVisible();
    });

    await test.step('suspend: reason required, then the list says so', async () => {
      await openAccountAction(page, tenant.tenantId, 'suspend');
      await expect(page.getByTestId('registered-as')).toBeVisible();
      await page.getByTestId('operator-reason').fill('E2E: owner dashboard');
      await page.getByTestId('account-action-confirm').click();

      await expect(page).toHaveURL(/\/dashboard\/platform\/accounts\?done=suspend/);
      await expect(page.getByTestId('accounts-done')).toBeVisible();
      await expect
        .poll(async () => (await readTenantAccess(tenant.tenantId)).operational)
        .toBe(false);
    });

    await test.step('unsuspend: the tenant is back', async () => {
      await openAccountAction(page, tenant.tenantId, 'unsuspend');
      await page.getByTestId('operator-reason').fill('E2E: owner dashboard, restore');
      await page.getByTestId('account-action-confirm').click();

      await expect(page.getByTestId('accounts-done')).toBeVisible();
      await expect
        .poll(async () => (await readTenantAccess(tenant.tenantId)).operational)
        .toBe(true);
    });

    await test.step('prices: the list and a preview that saves nothing', async () => {
      await page.goto('/dashboard/platform/prices');
      await expect(page.getByTestId('price-row').first()).toBeVisible();

      await page.goto('/dashboard/platform/prices/adjust?country=BR');
      await page.getByTestId('adjust-percent').fill('5');
      await page.getByTestId('adjust-effective').fill('2099-01-01');
      await page.getByTestId('adjust-reason').fill('E2E: preview only');
      await page.getByTestId('adjust-preview').first().click();

      await expect(page.getByTestId('adjust-apply').first()).toBeVisible();
      // Not applied: leaving the preview must leave the catalogue untouched for every other spec.
    });
  });

  test('a manager of another tenant sees no section and gets a not-found page', async ({
    page,
  }) => {
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-notowner' });
    await loginAsStaff(page, tenant.adminEmail, tenant.slug);

    await page.goto('/dashboard/billing');
    await expect(page.getByTestId('sidebar-platform-label')).toHaveCount(0);
    await expect(page.getByTestId('sidebar-nav-platform-accounts')).toHaveCount(0);

    await page.goto('/dashboard/platform/accounts');
    await expect(page.getByTestId('not-found-heading')).toBeVisible();
    expect(tenant.slug).not.toBe(OWNER_SLUG);
  });
});
