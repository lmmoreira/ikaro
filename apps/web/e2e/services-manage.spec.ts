// @tier standard
// @area catalog

import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { loginAsStaff } from './helpers/auth';
import { createService, makeUniqueServiceName } from './helpers/services';

async function openEditPage(page: Page, serviceId: string): Promise<void> {
  await page.goto(`/dashboard/services/${serviceId}/edit`);
}

async function seedEditableService(
  page: Page,
  overrides: Partial<{
    readonly name: string;
    readonly description: string;
    readonly priceAmount: number;
    readonly durationMinutes: number;
    readonly loyaltyPointsValue: number;
    readonly requiresPickupAddress: boolean;
    readonly isActive: boolean;
  }> = {},
): Promise<{ readonly serviceId: string; readonly name: string }> {
  const service = await createService(page, {
    name: overrides.name ?? makeUniqueServiceName('e2e-edit'),
    description: overrides.description ?? 'Serviço de teste',
    priceAmount: overrides.priceAmount ?? 180,
    durationMinutes: overrides.durationMinutes ?? 60,
    loyaltyPointsValue: overrides.loyaltyPointsValue ?? 10,
    requiresPickupAddress: overrides.requiresPickupAddress ?? false,
    isActive: overrides.isActive ?? true,
  });

  return {
    serviceId: service.serviceId,
    name: service.name,
  };
}

test.describe('service management flows', () => {
  test.beforeEach(async ({ page }) => {
    await loginAsStaff(page, 'admin@lavacar.com.br', 'lavacar-beloauto');
  });

  test('deactivates an active service and reactivates it from the edit screen', async ({
    page,
  }) => {
    const service = await seedEditableService(page);

    await openEditPage(page, service.serviceId);
    await page.getByRole('link', { name: 'Desativar serviço' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Desativar serviço');

    await page.getByRole('button', { name: 'Confirmar desativação' }).click();

    const serviceCard = page.getByRole('link', { name: new RegExp(service.name) });
    await expect(serviceCard).toBeVisible();
    await expect(serviceCard).toContainText('Inativo');

    await test.step('the list shows no status badge left over from the deactivate page', async () => {
      await expect(page.locator('header').getByTestId('topbar-status-badge')).toHaveCount(0);
    });

    await serviceCard.click();
    await expect(page.getByRole('button', { name: 'Ativar serviço' })).toBeVisible();
    await expect(page.locator('header')).toContainText('Inativo');

    await page.getByRole('button', { name: 'Ativar serviço' }).click();
    await expect(page.locator('header')).toContainText('Ativo');

    await page.getByRole('button', { name: 'Salvar alterações' }).click();

    // M22-S04: saving now stays on the edit page — confirm via the list separately.
    await expect(page).toHaveURL(`/dashboard/services/${service.serviceId}/edit`);
    await page.goto('/dashboard/services');
    await expect(page.getByRole('link', { name: new RegExp(service.name) })).toContainText('Ativo');

    await test.step('edits the service and returns to the list with the updated values', async () => {
      const updatedName = `${service.name}-updated`;

      await openEditPage(page, service.serviceId);
      await page.getByTestId('service-name-input').fill(updatedName);
      await page.getByTestId('service-description-input').fill('Serviço atualizado via Playwright');
      await page.getByTestId('service-price-input').fill('210');
      await page.getByTestId('service-duration-input').fill('75');
      await page.getByTestId('service-points-input').fill('12');
      await page.getByTestId('service-pickup-switch').click();

      // The page stays on the edit URL and the name input already holds the typed text, so neither
      // proves the save: wait for the PATCH itself before leaving the page.
      const saved = page.waitForResponse(
        (res) =>
          res.request().method() === 'PATCH' &&
          new URL(res.url()).pathname.endsWith(`/services/${service.serviceId}`) &&
          res.ok(),
      );
      await page.getByRole('button', { name: 'Salvar alterações' }).click();
      await saved;

      // M22-S04: each tab now saves in place — no redirect to the list.
      await expect(page).toHaveURL(`/dashboard/services/${service.serviceId}/edit`);
      await expect(page.getByTestId('service-name-input')).toHaveValue(updatedName);

      await page.goto('/dashboard/services');
      const updatedServiceCard = page.locator(
        `a[href="/dashboard/services/${service.serviceId}/edit"]`,
      );
      await expect(updatedServiceCard).toBeVisible();
      await expect(updatedServiceCard).toContainText('Ativo');
      await expect(updatedServiceCard).toContainText('🚗 Coleta');
    });
  });

  test('shows the not-found page for an invalid service id', async ({ page }) => {
    await page.goto('/dashboard/services/00000000-0000-7000-8003-0000000000ff/edit');

    await expect(page.locator('[data-testid="not-found-heading"]')).toHaveText(
      'Tenant não encontrado',
    );
  });
});
