import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const base = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
for (const id of ['spike-screens--list-screen', 'spike-screens--button-variants']) {
  await page.goto(`${base}/iframe.html?id=${id}&viewMode=story`);
  await page.waitForSelector('#storybook-root *', { timeout: 15000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `spike/out/sb-${id}.png` });
  const axe = await new AxeBuilder({ page }).analyze();
  console.log(id, 'axe violations:', axe.violations.length);
}
await browser.close();
