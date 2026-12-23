import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const base = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
for (const id of ['screens--list-screen', 'screens--button-variants']) {
  await page.goto(`${base}/?story=${id}&mode=preview`);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `spike/out/ladle-${id}.png` });
  const axe = await new AxeBuilder({ page }).analyze();
  console.log(
    id,
    'axe violations:',
    axe.violations.length,
    axe.violations.map((v) => v.id).join(','),
  );
}
await browser.close();
