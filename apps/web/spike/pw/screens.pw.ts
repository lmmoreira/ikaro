import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const names = [
  'list-screen',
  'dialog',
  'hotsite-step',
  'dashboard-shell',
  'customer-shell',
  'hotsite-modules',
  'hotsite-shell-loading',
  'hotsite-shell-signed-out',
  'hotsite-shell-customer',
  'hotsite-shell-staff',
  'hotsite-shell-footer',
];
for (const n of names) {
  test(`${n}`, async ({ page }, info) => {
    await page.goto(pathToFileURL(path.resolve(__dirname, '../out', `${n}.html`)).href);
    await expect(page).toHaveScreenshot(`${n}.png`, { fullPage: true });
    const axe = await new AxeBuilder({ page }).analyze();
    info.annotations.push({ type: 'axe', description: `${axe.violations.length} violations` });
  });
}
