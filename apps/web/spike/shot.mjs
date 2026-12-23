import { chromium } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const names = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
for (const [w, h, tag] of [
  [1280, 800, 'desktop'],
  [390, 800, 'mobile'],
]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  for (const n of names) {
    const page = await ctx.newPage();
    await page.goto(pathToFileURL(path.resolve('spike/out', `${n}.html`)).href);
    await page.screenshot({ path: `spike/out/${n}.${tag}.png`, fullPage: true });
    await page.close();
  }
  await ctx.close();
}
await browser.close();
