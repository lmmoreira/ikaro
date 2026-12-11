import { expect, test } from '@playwright/test';
import { loginAsStaff } from './helpers/auth';
import {
  closeActorPages,
  layoutColumns,
  newActorPage,
  openBillingPage,
  openBillingTab,
  operatorSuspend,
  operatorUnsuspend,
  paneButton,
  provisionTenant,
  saveBillingIdentity,
  seedStaffOfTenant,
  sidebarOf,
  signInManager,
  statusBadge,
  subscriptionBanner,
} from './helpers/billing';

// The dashboard's subscription banner and the suspended manager's navigation (M26-S35, UC-130 and
// UC-121), in a real browser: what jsdom cannot show is that a dismissal survives a real Next.js
// section transition and not a reload, and that the page, the proxy and the settings read agree on
// what a suspended manager may open. The banner's variants and copy are Vitest's (`banner-state.spec.ts`,
// `SubscriptionBanner.spec.tsx`); the banner of a manager whose first charge is PAID is asserted in the
// money loop, because reaching it needs the dev clock. Each test owns one tenant.

// A tenant suspended in the middle of a test would stay suspended in a compose database that later runs
// reuse, so it is restored on every path (a no-op `200` on a tenant that is not suspended).
let tenantToRestore: string | undefined;

test.afterEach(async () => {
  try {
    if (tenantToRestore !== undefined) await operatorUnsuspend(tenantToRestore);
  } finally {
    tenantToRestore = undefined;
    await closeActorPages();
  }
});

test.describe('billing: the banner and the suspended navigation', () => {
  test('a dismissed banner stays hidden across a section change and comes back on a reload', async ({
    browser,
  }) => {
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-bill-banner' });
    const page = await newActorPage(browser);
    await signInManager(page, tenant);
    // With the billing identity saved the trial asks for the plan to be confirmed.
    await saveBillingIdentity(page);

    await page.goto('/dashboard/bookings');
    await expect(subscriptionBanner(page)).toHaveAttribute('data-kind', 'PLAN_UNCONFIRMED');

    await test.step('the x hides it', async () => {
      await page.getByTestId('subscription-banner-dismiss').click();
      await expect(subscriptionBanner(page)).toHaveCount(0);
    });

    await test.step('a client-side move to another dashboard section keeps it hidden', async () => {
      await sidebarOf(page).locator('a[href="/dashboard/schedule"]').click();
      await expect(page).toHaveURL(/\/dashboard\/schedule/);
      await expect(subscriptionBanner(page)).toHaveCount(0);
    });

    await test.step('the billing section shows no banner at all', async () => {
      await page.getByTestId('sidebar-nav-billing').click();
      await expect(page).toHaveURL(/\/dashboard\/billing$/);
      await expect(statusBadge(page)).toHaveText('Em teste');
      await expect(subscriptionBanner(page)).toHaveCount(0);
    });

    await test.step('a reload brings it back: the dismissal is not stored', async () => {
      await page.goto('/dashboard/schedule');
      await expect(subscriptionBanner(page)).toHaveAttribute('data-kind', 'PLAN_UNCONFIRMED');
    });
  });

  test('an exempt manager sees no banner', async ({ browser }) => {
    const tenant = await provisionTenant({ exempt: true, prefix: 'e2e-bill-nobanner' });
    const page = await newActorPage(browser);
    await signInManager(page, tenant);

    await page.goto('/dashboard/bookings');
    // The shell is up (its navigation is drawn) and still no banner: an exempt account is never billed.
    await expect(page.getByTestId('sidebar-nav-billing')).toBeVisible();
    await expect(subscriptionBanner(page)).toHaveCount(0);
  });

  test('an operator-suspended manager keeps the billing page while every other page redirects', async ({
    browser,
  }) => {
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-bill-susp' });
    tenantToRestore = tenant.tenantId;
    const page = await newActorPage(browser);
    await signInManager(page, tenant);

    await operatorSuspend(tenant.tenantId);
    await page.goto('/dashboard/billing');

    await test.step('no redirect: the shell loaded and the summary came from the real BFF and backend', async () => {
      await expect(page).toHaveURL(/\/dashboard\/billing$/);
      await expect(statusBadge(page)).toHaveText('Suspensa');
      await expect(page.getByTestId('billing-notice-suspended')).toContainText(
        'Conta suspensa pela Ikaro',
      );
    });

    await test.step('every navigation entry but "Assinatura" is disabled, with no link', async () => {
      const sidebar = sidebarOf(page);
      await expect(sidebar.locator('a[href="/dashboard/billing"]')).toBeVisible();
      await expect(sidebar.locator('a[href="/dashboard/schedule"]')).toHaveCount(0);
      await expect(sidebar.getByTestId('sidebar-nav-scheduling-exceptions')).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      // The only dashboard link left in the navigation is the billing one.
      const links = await sidebar
        .locator('a[href^="/dashboard"]')
        .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')));
      expect(links).toEqual(['/dashboard/billing']);
    });

    await test.step('an operator suspension is lifted only by the operator: no way to pay', async () => {
      await expect(paneButton(page, 'pay')).toHaveCount(0);
      await expect(paneButton(page, 'reactivate')).toHaveCount(0);
    });

    await test.step('the Plano tab is read-only: it explains why and has no pane and no caption', async () => {
      await openBillingTab(page, 'plan');
      await expect(page.getByTestId('billing-plan-read-only')).toBeVisible();
      await expect(page.getByTestId('action-pane-desktop')).toHaveCount(0);
      expect(await layoutColumns(page)).toBe(1);
      await expect(page.getByRole('main')).not.toContainText('Salva só a aba');
    });

    await test.step('every other page lands on the billing page', async () => {
      await page.goto('/dashboard/schedule');
      await expect(page).toHaveURL(/\/dashboard\/billing$/);
    });
  });

  test('a staff member is sent away from the billing page and never sees its nav entry', async ({
    browser,
  }) => {
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-bill-staff' });
    const managerPage = await newActorPage(browser);
    await signInManager(managerPage, tenant);
    const staffEmail = await seedStaffOfTenant(managerPage, tenant);

    const staffPage = await newActorPage(browser);
    await loginAsStaff(staffPage, staffEmail, tenant.slug);
    await staffPage.goto('/dashboard/billing');

    await expect(staffPage).not.toHaveURL(/billing/);
    await expect(staffPage).toHaveURL(/\/dashboard/);
    await expect(staffPage.getByTestId('topbar-status-badge')).toHaveCount(0);
    await expect(staffPage.getByTestId('sidebar-nav-billing')).toHaveCount(0);
    // The page a manager reaches by the same route is reachable for the manager of the same tenant.
    await openBillingPage(managerPage);
    await expect(statusBadge(managerPage)).toHaveText('Em teste');
  });
});
