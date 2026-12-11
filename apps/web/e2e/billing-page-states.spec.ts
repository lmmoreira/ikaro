import { expect, test } from '@playwright/test';
import {
  closeActorPages,
  layoutColumns,
  newActorPage,
  openBillingPage,
  openBillingTab,
  openRecoveryChargeOnTrial,
  paneButton,
  provisionTenant,
  readCharges,
  readSummary,
  signInManager,
  statusBadge,
  tabTrigger,
} from './helpers/billing';

// The billing page's states that need no dev clock (M26-S35, UC-117): a trial, an unpaid trial that is
// canceled, an exempt account, and two tenants side by side. The states that DO need time (an open
// invoice, ACTIVE, PAST_DUE, the suspensions for payment) are rendered by the steps of
// `billing-money-loop.spec.ts`; the operator suspension and the staff gate are in
// `billing-banner-and-suspension.spec.ts`. The first two tests are the scenarios of the S27 smoke spec
// this file replaces, every assertion kept; each test owns one tenant because a cancel is terminal.

test.afterEach(closeActorPages);

test.describe('billing page states', () => {
  test('a trial manager reaches the Assinatura page from the nav and sees its five tabs', async ({
    browser,
  }) => {
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-bill-trial' });
    const page = await newActorPage(browser);
    await signInManager(page, tenant);

    await test.step('the nav entry opens the page: five tabs, Resumo active, the status badge in the topbar', async () => {
      await page.goto('/dashboard/bookings');
      await page.getByTestId('sidebar-nav-billing').click();

      await expect(page).toHaveURL(/\/dashboard\/billing$/);
      await expect(page.getByTestId('billing-tab-trigger')).toHaveCount(5);
      await expect(page.getByRole('tab', { name: 'Resumo' })).toHaveAttribute(
        'data-state',
        'active',
      );
      // The status badge is the topbar's, like the service pages'; the body starts with the tabs and
      // carries no title of its own (the one `h1` is the topbar's).
      await expect(statusBadge(page)).toHaveText('Em teste');
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveCount(0);
      await expect(page.getByTestId('billing-tab-summary')).toBeVisible();
    });

    await test.step('Resumo has its action pane: the content and the pane share the row', async () => {
      await expect(page.getByTestId('action-pane-desktop')).toBeVisible();
      expect(await layoutColumns(page)).toBe(2);
      // The pane holds buttons, never a caption restating a button or the tab.
      await expect(page.getByTestId('action-pane-desktop')).not.toContainText('Salva só a aba');
      await expect(page.getByTestId('action-pane-desktop')).not.toContainText(
        'Aguardando a confirmação',
      );
    });

    await test.step('Cobranças has no button, so no pane and its content spans the full width', async () => {
      await openBillingTab(page, 'charges');
      await expect(page.getByTestId('billing-charges-empty')).toBeVisible();
      await expect(page.getByTestId('action-pane-desktop')).toHaveCount(0);
      expect(await layoutColumns(page)).toBe(1);
    });

    await test.step('Cobrança automática says "Em breve": no pane, full width, the tab is in the address', async () => {
      await tabTrigger(page, 'automatic').click();

      await expect(page).toHaveURL(/tab=automatic/);
      await expect(page.getByTestId('billing-auto-soon')).toHaveText('Em breve');
      await expect(page.getByTestId('action-pane-desktop')).toHaveCount(0);
      expect(await layoutColumns(page)).toBe(1);
    });
  });

  // M26-S31: the cancel route against the real proxy, BFF and backend. A scenario of its own on its own
  // tenant because a cancel is terminal (the tenant ends suspended). The paid cancel, the undo and the
  // payment of the recovery charge are in `billing-cancel-reactivate.spec.ts`.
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
    await expect(statusBadge(page)).toHaveText('Suspensa');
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

  // UC-117 A7: an exempt account has nothing to pay, plan or change. Every tab shows only the exempt
  // notice: no tab content, no action pane, none of the other tabs' empty states.
  test('an exempt account sees only the exempt notice on each of the five tabs', async ({
    browser,
  }) => {
    const tenant = await provisionTenant({ exempt: true, prefix: 'e2e-bill-exempt' });
    const page = await newActorPage(browser);
    await signInManager(page, tenant);
    await openBillingPage(page);
    await expect(statusBadge(page)).toHaveText('Isenta');

    for (const tab of ['summary', 'plan', 'charges', 'details', 'automatic'] as const) {
      await test.step(`the ${tab} tab`, async () => {
        await tabTrigger(page, tab).click();
        await expect(tabTrigger(page, tab)).toHaveAttribute('data-state', 'active');

        await expect(page.getByTestId('billing-exempt-notice')).toContainText(
          'Conta isenta de cobrança',
        );
        await expect(page.getByTestId('billing-exempt-notice')).toContainText(
          'Esta conta não gera cobranças.',
        );
        await expect(page.getByTestId('billing-tab-summary')).toHaveCount(0);
        await expect(page.getByTestId('action-pane-desktop')).toHaveCount(0);
        const main = page.getByRole('main');
        await expect(main).not.toContainText('Em breve');
        await expect(main).not.toContainText('Nenhuma cobrança ainda');
        await expect(main).not.toContainText('Esta aba é só leitura.');
      });
    }
  });

  // Tenant isolation: tenant A holds a charge; tenant B, side by side, sees only its own billing.
  test("a tenant's billing page and charges never show another tenant's", async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await provisionTenant({ exempt: false, prefix: 'e2e-bill-iso-a' });
    const b = await provisionTenant({ exempt: false, prefix: 'e2e-bill-iso-b' });
    const pageA = await newActorPage(browser);
    const pageB = await newActorPage(browser);
    await signInManager(pageA, a);
    await signInManager(pageB, b);

    const chargeOfA = await openRecoveryChargeOnTrial(pageA);

    await test.step("A's page shows its open charge and its history", async () => {
      await openBillingPage(pageA);
      await expect(pageA.getByTestId('billing-open-charge')).toBeVisible();
      await expect(paneButton(pageA, 'pay')).toBeEnabled();
      expect((await readCharges(pageA)).items.map((item) => item.id)).toContain(chargeOfA.id);
    });

    await test.step("B's page shows no charge of A: its own summary, an empty history", async () => {
      await openBillingPage(pageB);
      await expect(pageB.getByTestId('billing-open-charge')).toHaveCount(0);
      expect((await readSummary(pageB)).openCharge).toBeNull();
      const chargesOfB = await readCharges(pageB);
      expect(chargesOfB.items.map((item) => item.id)).not.toContain(chargeOfA.id);
      expect(chargesOfB.items).toHaveLength(0);
      await openBillingTab(pageB, 'charges');
      await expect(pageB.getByTestId('billing-charges-empty')).toBeVisible();
    });
  });
});
