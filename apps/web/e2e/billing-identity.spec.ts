// @tier standard
// @area billing

import { expect, test } from '@playwright/test';
import {
  cancelViaApi,
  closeActorPages,
  fillBrazilianIdentity,
  newActorPage,
  openBillingPage,
  openBillingTab,
  operatorSuspend,
  operatorUnsuspend,
  paneButton,
  provisionTenant,
  readIdentity,
  readSummary,
  saveBillingIdentity,
  signInManager,
  STUBBED_ADDRESS,
  stubHostedPaymentPage,
  stubZipLookup,
  uniqueValidCpf,
  waitForOpenCharge,
} from './helpers/billing';

// The Dados de cobrança tab against the real BFF and backend (M26-S35, UC-118): what a Brazilian tenant
// types, what is stored, and the two paths where the missing address sends the manager here. The form's
// validation and copy are Vitest's (`BillingIdentityForm.spec.tsx`); the browser proves the save, the
// cross-tab hand-off and that a suspended manager can still save. Each test owns one tenant.

let tenantToRestore: string | undefined;

test.afterEach(async () => {
  try {
    if (tenantToRestore !== undefined) await operatorUnsuspend(tenantToRestore);
  } finally {
    tenantToRestore = undefined;
    await closeActorPages();
  }
});

test.describe('billing identity', () => {
  test('a trial manager is sent from the Plano tab to Dados, saves a Brazilian identity, and the plan is then confirmed', async ({
    browser,
  }) => {
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-bill-ident' });
    const page = await newActorPage(browser);
    await signInManager(page, tenant);
    await stubZipLookup(page);
    const cpf = uniqueValidCpf();

    await test.step('confirming the plan without an address is refused and points at Dados de cobrança', async () => {
      await openBillingPage(page, 'plan');
      await paneButton(page, 'save').click();
      await expect(page.getByTestId('billing-plan-feedback')).toBeVisible();
      await expect(paneButton(page, 'identity')).toBeVisible();
      expect((await readSummary(page)).planConfirmationRequired).toBe(true);

      await paneButton(page, 'identity').click();
      await expect(page.getByTestId('billing-identity-form')).toBeVisible();
    });

    await test.step('the form saves a CPF, a legal name and the address the ZIP filled in', async () => {
      await fillBrazilianIdentity(page, {
        cpf,
        legalName: 'E2E Razão Social',
        zipCode: '30130-000',
        number: '742',
      });
      await paneButton(page, 'save').click();
      await expect(page.getByTestId('billing-identity-feedback')).toBeVisible();

      const identity = await readIdentity(page);
      if (identity.provisioning) throw new Error('the identity is still provisioning');
      expect(identity.taxIdType).toBe('CPF');
      expect(identity.taxId).toBe(cpf);
      expect(identity.legalName).toBe('E2E Razão Social');
      expect(identity.address).toMatchObject({ ...STUBBED_ADDRESS, number: '742' });
      expect((await readSummary(page)).addressRequired).toBe(false);
    });

    await test.step('with the address saved the Plano tab accepts the selection', async () => {
      await openBillingTab(page, 'plan');
      await paneButton(page, 'save').click();
      await expect
        .poll(async () => (await readSummary(page)).planConfirmationRequired, {
          message: 'the plan to be confirmed',
        })
        .toBe(false);
    });
  });

  test('a suspended manager can still save the billing identity', async ({ browser }) => {
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-bill-ident-susp' });
    tenantToRestore = tenant.tenantId;
    const page = await newActorPage(browser);
    await signInManager(page, tenant);
    await stubZipLookup(page);
    await saveBillingIdentity(page);

    await operatorSuspend(tenant.tenantId);
    await openBillingPage(page, 'details');
    await page.getByTestId('billing-identity-legal-name').fill('Nome após a suspensão');
    await paneButton(page, 'save').click();

    await expect(page.getByTestId('billing-identity-feedback')).toBeVisible();
    const identity = await readIdentity(page);
    if (identity.provisioning) throw new Error('the identity is still provisioning');
    expect(identity.legalName).toBe('Nome após a suspensão');
  });

  // UC-134 A6 and UC-118 A6: a recovery charge needs the billing address like any charge. The manager of
  // a canceled account without one is told so, sent to Dados de cobrança, and the charge appears once it
  // is saved. (The held recovery charge of a payment suspension is the same rule at the backend; this
  // route reaches it without moving the dev clock.)
  test('reactivating without an address sends the manager to Dados, and saving it opens the recovery charge', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const tenant = await provisionTenant({ exempt: false, prefix: 'e2e-bill-ident-recov' });
    const page = await newActorPage(browser);
    await signInManager(page, tenant);
    await stubZipLookup(page);
    await stubHostedPaymentPage(page);
    await cancelViaApi(page);

    await test.step('the canceled account has no address: "Reativar assinatura" is refused and points at Dados', async () => {
      await openBillingPage(page);
      await paneButton(page, 'reactivate').click();
      await expect(page.getByTestId('billing-reactivate-feedback')).toBeVisible();
      await expect(paneButton(page, 'identity')).toBeVisible();
      expect((await readSummary(page)).openCharge).toBeNull();
    });

    await test.step('Dados de cobrança saves the identity', async () => {
      await paneButton(page, 'identity').click();
      await fillBrazilianIdentity(page, {
        cpf: uniqueValidCpf(),
        legalName: 'E2E Razão Social',
        zipCode: '30130-000',
        number: '10',
      });
      await paneButton(page, 'save').click();
      await expect(page.getByTestId('billing-identity-feedback')).toBeVisible();
    });

    await test.step('reactivating now opens the one-month recovery charge and its payment page', async () => {
      await openBillingPage(page);
      await paneButton(page, 'reactivate').click();
      await expect(page.getByTestId('fake-hosted-page')).toBeVisible();
      const recovery = await waitForOpenCharge(page, 'RECOVERY');
      expect(recovery.hasPaymentLink).toBe(true);
    });
  });
});
