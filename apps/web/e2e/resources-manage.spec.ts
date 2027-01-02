// @tier standard
// @area catalog, auth-team, platform, staff-agenda

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { loginAsStaff, uniqueTestEmail } from './helpers/auth';
import { inviteStaff } from './helpers/staff';
import { getResourceRow } from './helpers/booking';

test.describe('manager resource management flow', () => {
  test('creates a STAFF resource, edits it, deactivates it, reactivates it', async ({ page }) => {
    // inviteStaff needs an authenticated MANAGER session on page.request (the tenant is derived
    // from the caller's own JWT, not a body param) — login must happen first.
    await loginAsStaff(page, 'admin@lavacar.com.br', 'lavacar-beloauto');

    // Names are unique per attempt: a retry must not match rows an earlier attempt left behind.
    const runId = Date.now();
    const staffName = `Recurso Teste ${runId}`;
    const editedName = `Recurso Editado ${runId}`;

    const staff = await inviteStaff(page, {
      email: uniqueTestEmail('e2e-resource'),
      firstName: 'Recurso',
      lastName: `Teste ${runId}`,
      role: 'STAFF',
    });

    await page.goto('/dashboard/resources/new');
    await page.locator('[data-testid="resource-identity-type-option"][data-type="STAFF"]').click();
    await expect(page.locator('header').getByTestId('topbar-status-badge')).toHaveText(
      'Profissional',
    );
    await page.getByTestId('resource-identity-staff-select').selectOption(staff.staffId);
    await page.getByTestId('resource-create-save-desktop').click();

    await expect(page).toHaveURL('/dashboard/resources');
    const row = getResourceRow(page, staffName);
    await expect(row).toBeVisible();
    await expect(row).toContainText('Ativo');

    // Edit — the row's own overlay link is the only way into the edit screen (UC-046); no
    // dedicated "Editar" button exists, matching the prototype's row-is-the-link design.
    await row.getByTestId('resource-row-edit-link').click();
    await expect(page).toHaveURL(/\/dashboard\/resources\/[^/]+$/);
    await expect(page.locator('header').getByTestId('topbar-status-badge')).toHaveText(
      'Profissional',
    );
    const nameInput = page.getByTestId('resource-identity-name-input');
    await nameInput.fill(editedName);
    await page.getByTestId('resource-edit-save-desktop').click();

    await expect(page).toHaveURL('/dashboard/resources');
    const editedRow = getResourceRow(page, editedName);
    await expect(editedRow).toBeVisible();
    await expect(editedRow).toContainText('Ativo');

    await editedRow.getByTestId('resource-row-deactivate-link').click();
    // The route's first visit compiles it on the dev server the suite runs against.
    await expect(page).toHaveURL(/\/dashboard\/resources\/.+\/deactivate/, { timeout: 20_000 });
    await page.getByTestId('resource-deactivate-confirm-desktop').click();

    await expect(page).toHaveURL('/dashboard/resources');
    const inactiveRow = getResourceRow(page, editedName);
    await expect(inactiveRow).toContainText('Inativo');

    // Reactivation is a one-click row action, no navigation — mirrors TeamListPage's own
    // established precedent (reactivate has no dedicated confirmation screen).
    await inactiveRow.getByTestId('resource-row-reactivate-button').click();
    await expect(page).toHaveURL('/dashboard/resources');

    const reactivatedRow = getResourceRow(page, editedName);
    await expect(reactivatedRow).toContainText('Ativo');

    await test.step('creates a ROOM and an EQUIPMENT resource and sees both in the list', async () => {
      const suffix = Date.now();
      const roomName = `Sala Teste E2E ${suffix}`;
      const equipmentName = `Equipamento Teste E2E ${suffix}`;

      await page.goto('/dashboard/resources/new');
      await page.locator('[data-testid="resource-identity-type-option"][data-type="ROOM"]').click();
      await page.getByTestId('resource-identity-name-input').fill(roomName);
      await page.getByTestId('resource-create-save-desktop').click();

      await expect(page).toHaveURL('/dashboard/resources');
      const roomRow = getResourceRow(page, roomName);
      await expect(roomRow).toBeVisible();
      await expect(roomRow).toContainText('Ativo');

      await page.goto('/dashboard/resources/new');
      await page
        .locator('[data-testid="resource-identity-type-option"][data-type="EQUIPMENT"]')
        .click();
      await page.getByTestId('resource-identity-name-input').fill(equipmentName);
      await page.getByTestId('resource-create-save-desktop').click();

      await expect(page).toHaveURL('/dashboard/resources');
      const equipmentRow = getResourceRow(page, equipmentName);
      await expect(equipmentRow).toBeVisible();
      await expect(equipmentRow).toContainText('Ativo');
    });
  });

  test('the LOCATION resource never offers Desativar and its working-hours editor is locked to inherit', async ({
    page,
  }) => {
    await loginAsStaff(page, 'admin@lavacar.com.br', 'lavacar-beloauto');

    await page.goto('/dashboard/resources');
    // M21-S02 backfills exactly one LOCATION resource per tenant, named "Localização Principal"
    // for a pt-BR tenant (apps/backend/src/shared/database/seed.ts's seedResources()) — a
    // pre-existing row, not created by this test.
    const locationRow = getResourceRow(page, 'Localização Principal');
    await expect(locationRow).toBeVisible();
    await expect(locationRow.getByTestId('resource-row-deactivate-link')).not.toBeVisible();

    await locationRow.getByTestId('resource-row-edit-link').click();
    await expect(page).toHaveURL(/\/dashboard\/resources\/[^/]+$/);

    // The working-hours editor is locked (no customize toggle) — a LOCATION resource always
    // inherits the tenant's own business hours (backend enforces this too, 409 Conflict:
    // ResourceLocationWorkingHoursImmutableError).
    await expect(page.getByTestId('resource-hours-locked')).toBeVisible();
    await expect(page.getByTestId('resource-hours-inherit-toggle')).not.toBeVisible();
  });

  // One scenario for the shared unsaved-changes guard: the other create and edit pages use the same
  // hook and dialog and are proven by their component specs.
  test('Cancelar on an edited create form asks first, keeps the edit, and discards on confirm', async ({
    page,
  }) => {
    await loginAsStaff(page, 'admin@lavacar.com.br', 'lavacar-beloauto');

    await page.goto('/dashboard/resources/new');
    await page.locator('[data-testid="resource-identity-type-option"][data-type="ROOM"]').click();
    const nameInput = page.getByTestId('resource-identity-name-input');
    await nameInput.fill('Sala descartada');

    await page.getByRole('link', { name: 'Cancelar' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL('/dashboard/resources/new');

    await dialog.getByRole('button', { name: 'Continuar editando' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(nameInput).toHaveValue('Sala descartada');

    await page.getByRole('link', { name: 'Cancelar' }).click();
    await dialog.getByRole('button', { name: 'Descartar alterações' }).click();
    await expect(page).toHaveURL('/dashboard/resources');

    // The shell's navigation asks too (TD75-S05): a Sidebar item is another way off the edited
    // form, and it lands on the clicked section once the discard is confirmed. Same login and
    // page as above, so a step rather than a new test.
    await test.step('a Sidebar item asks first, keeps the edit, and discards on confirm', async () => {
      await page.goto('/dashboard/resources/new');
      await page.locator('[data-testid="resource-identity-type-option"][data-type="ROOM"]').click();
      await nameInput.fill('Sala descartada pelo menu');
      const teamItem = page.locator('a[href="/dashboard/team"]:visible').first();

      await teamItem.click();
      await expect(dialog).toBeVisible();
      await expect(page).toHaveURL('/dashboard/resources/new');

      await dialog.getByRole('button', { name: 'Continuar editando' }).click();
      await expect(dialog).not.toBeVisible();
      await expect(nameInput).toHaveValue('Sala descartada pelo menu');

      await teamItem.click();
      await dialog.getByRole('button', { name: 'Descartar alterações' }).click();
      await expect(page).toHaveURL('/dashboard/team');
    });

    // The mobile path: the BottomNav's "Mais" sheet. A create form hides the BottomNav (its own
    // fixed action bar takes the bottom), so a top-level page that keeps it is edited instead:
    // Settings, never saved here. The blocked click closes the sheet and the dialog takes over.
    await test.step('a MoreSheet item asks first on a phone, and the sheet closes behind the dialog', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/dashboard/settings');
      const windowField = page.getByTestId('settings-cancellation-window');
      await windowField.fill('97');

      await page.getByRole('button', { name: 'Mais opções' }).click();
      const sheet = page.getByTestId('more-sheet-panel');
      await sheet.locator('a[href="/dashboard/team"]').click();

      await expect(dialog).toBeVisible();
      await expect(page).toHaveURL('/dashboard/settings');
      // Focus enters the dialog on the safe action, and the open dialog passes axe.
      await expect(dialog.getByRole('button', { name: 'Continuar editando' })).toBeFocused();
      const a11y = await new AxeBuilder({ page }).include('[role="alertdialog"]').analyze();
      expect(a11y.violations).toEqual([]);
      // The sheet is a modal dialog: it is unmounted when it closes, not kept hidden.
      await expect(sheet).toHaveCount(0);

      await dialog.getByRole('button', { name: 'Continuar editando' }).click();
      await expect(dialog).not.toBeVisible();
      await expect(windowField).toHaveValue('97');

      await page.getByRole('button', { name: 'Mais opções' }).click();
      await sheet.locator('a[href="/dashboard/team"]').click();
      await dialog.getByRole('button', { name: 'Descartar alterações' }).click();
      await expect(page).toHaveURL('/dashboard/team');
    });

    // WCAG 2.4.1: the first Tab on a dashboard page reaches the skip link, and following it moves
    // focus into `main`, past the sidebar and the topbar.
    await test.step('the skip link is the first Tab stop and lands in main', async () => {
      await page.goto('/dashboard/team');
      await page.keyboard.press('Tab');
      await expect(page.getByRole('link', { name: 'Pular para o conteúdo' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('main')).toBeFocused();
    });
  });
});

test.describe('resource management access control', () => {
  test('STAFF does not see "Recursos" in the sidebar and is redirected off the route directly', async ({
    page,
  }) => {
    await loginAsStaff(page, 'funcionario@lavacar.com.br', 'lavacar-beloauto');

    await page.goto('/dashboard/bookings');
    await expect(page.getByTestId('sidebar-nav-resources')).not.toBeVisible();

    // Manager-only route — proxy.ts redirects STAFF back to /dashboard before the page ever
    // renders, matching every other manager-only section (Equipe/Configurações/Hotsite).
    // /dashboard itself then redirects to /dashboard/bookings (app/dashboard/page.tsx) — the
    // real final landing page after the double redirect.
    await page.goto('/dashboard/resources');
    await expect(page).toHaveURL('/dashboard/bookings');
  });
});
