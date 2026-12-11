import type { Browser, Page } from '@playwright/test';

// A page in its own browser context, so a spec that seeds data as a logged-in manager can book as a
// guest without the manager's session cookie reaching the guest's requests.
export async function newGuestPage(
  browser: Browser,
): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000',
  });
  return { page: await context.newPage(), close: () => context.close() };
}
