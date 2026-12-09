import { expect, test } from '@playwright/test';
import { loginAsStaff } from './helpers/auth';
import {
  closeActorPages,
  newActorPage,
  operatorSuspend,
  operatorUnsuspend,
  provisionTenant,
  seedStaffOfTenant,
  signInManager,
} from './helpers/billing';

// A light smoke of the billing page (M26-S27), only to validate that the new route works in a real
// browser against the real BFF and backend: what the jsdom specs cannot exercise (the shell, the
// proxy, the suspension policy of the settings read). It is not the page's coverage: S35's
// `billing-page-states.spec.ts` renders every state on its own seed recipes, and S35 decides whether
// to fold these three scenarios into its specs and delete this file.
//
// Each test provisions its own tenant: a seeded tenant is shared by dozens of specs, and a
// suspension is keyed by tenant.

// A tenant suspended in the middle of a test would stay suspended in a compose database that later
// runs reuse, so it is restored on every path (a no-op `200` on a tenant that is not suspended).
let tenantToRestore: string | undefined;

test.afterEach(async () => {
  try {
    if (tenantToRestore !== undefined) await operatorUnsuspend(tenantToRestore);
  } finally {
    tenantToRestore = undefined;
    await closeActorPages();
  }
});

test.describe('billing page smoke', () => {
  test('a trial manager reaches the Assinatura page from the nav and sees its five tabs', async ({
    browser,
  }) => {
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-bill-trial' });
    const page = await newActorPage(browser);
    await signInManager(page, tenant);

    await page.goto('/dashboard/bookings');
    await page.getByTestId('sidebar-nav-billing').click();

    await expect(page).toHaveURL(/\/dashboard\/billing$/);
    await expect(page.getByTestId('billing-tab-trigger')).toHaveCount(5);
    await expect(page.getByRole('tab', { name: 'Resumo' })).toHaveAttribute('data-state', 'active');
    // The status badge is the topbar's, like the service pages'; the body starts with the tabs and
    // carries no title of its own (the one `h1` is the topbar's).
    await expect(page.locator('header').getByTestId('billing-status-badge')).toHaveText('Em teste');
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveCount(0);
    await expect(page.getByTestId('billing-tab-resumo')).toBeVisible();

    await page.getByRole('tab', { name: 'Cobrança automática' }).click();

    await expect(page).toHaveURL(/tab=automatica/);
    await expect(page.getByTestId('billing-auto-soon')).toHaveText('Em breve');
  });

  // M26-S31: the cancel route against the real proxy, BFF and backend. It is a scenario of its own on
  // its own provisioned tenant because a cancel is terminal (the tenant ends suspended), so it cannot
  // be a step of the scenarios above. S35's `billing-cancel-reactivate.spec.ts` owns the money loop
  // (a paid cancel, the recovery charge, the payment on the fake provider).
  test('a trial manager cancels from the Resumo and lands on the canceled suspension with "Reativar assinatura"', async ({
    browser,
  }) => {
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-bill-cancel' });
    const page = await newActorPage(browser);
    await signInManager(page, tenant);

    await page.goto('/dashboard/billing');
    await page
      .getByTestId('action-pane-desktop')
      .getByRole('link', { name: 'Cancelar assinatura' })
      .click();

    await expect(page).toHaveURL(/\/dashboard\/billing\/cancel$/);
    await expect(page.locator('header')).toContainText('Cancelar assinatura');
    // A trial that never paid: the wording says nothing was charged, and the pane holds two buttons.
    await expect(page.getByTestId('cancel-refund')).toContainText('nada foi cobrado');
    const pane = page.getByTestId('action-pane-desktop');
    await expect(pane.getByRole('button')).toHaveCount(1);
    await expect(pane.getByRole('link', { name: 'Voltar' })).toBeVisible();

    await pane.getByRole('button', { name: 'Cancelar assinatura' }).click();

    await expect(page).toHaveURL(/\/dashboard\/billing$/);
    await expect(page.locator('header').getByTestId('billing-status-badge')).toHaveText('Suspensa');
    await expect(page.getByTestId('billing-notice-suspended')).toContainText(
      'Conta suspensa por cancelamento',
    );
    await expect(
      page.getByTestId('action-pane-desktop').getByRole('button', { name: 'Reativar assinatura' }),
    ).toBeVisible();
    // Nothing left to cancel: the cancel page now sends the manager back to the Resumo.
    await page.goto('/dashboard/billing/cancel');
    await expect(page).toHaveURL(/\/dashboard\/billing$/);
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

    // No redirect: the shell loaded (the settings read is admitted for a suspended manager) and the
    // summary came from the real BFF and backend.
    await expect(page).toHaveURL(/\/dashboard\/billing$/);
    await expect(page.locator('header').getByTestId('billing-status-badge')).toHaveText('Suspensa');
    await expect(page.getByTestId('billing-notice-suspended')).toContainText(
      'Conta suspensa pela Ikaro',
    );

    await page.goto('/dashboard/schedule');
    await expect(page).toHaveURL(/\/dashboard\/billing$/);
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
    await expect(staffPage.getByTestId('billing-status-badge')).toHaveCount(0);
    await expect(staffPage.getByTestId('sidebar-nav-billing')).toHaveCount(0);
  });
});
