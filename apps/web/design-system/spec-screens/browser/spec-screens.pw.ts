import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const HUB = pathToFileURL(
  join(__dirname, '../../../../../prototypes/manager/team/index.html'),
).href;

const SCREENS = [
  '01-team-list.html',
  '02-invite-form.html',
  '02b-invite-error.html',
  '03-deactivate-confirm.html',
  '03b-deactivate-self-error.html',
  '03c-deactivate-lastmanager-error.html',
  '04-staff-detail-edit.html',
];

async function open(page: Page, file: string): Promise<void> {
  await page.goto(HUB);
  await page.locator(`a[href="${file}"]`).click();
  await expect(page).toHaveURL(new RegExp(`${file}$`));
}

for (const width of [1280, 390]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const file of SCREENS) {
      test(`${file} opens from the index and passes axe`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await open(page, file);
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
        expect(errors).toEqual([]);
      });
    }
  });
}

test('goes from the list to invite and back, and cancels a deactivation', async ({ page }) => {
  await open(page, '01-team-list.html');
  await page.getByRole('link', { name: '+ Convidar membro' }).first().click();
  await expect(page).toHaveURL(/02-invite-form\.html$/);
  await page.getByTestId('topbar-back-button').click();
  await expect(page).toHaveURL(/01-team-list\.html$/);
  await page.getByRole('link', { name: 'Desativar' }).first().click();
  await expect(page).toHaveURL(/03-deactivate-confirm\.html$/);
  await page.getByRole('button', { name: 'Cancelar' }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/01-team-list\.html$/);
});
