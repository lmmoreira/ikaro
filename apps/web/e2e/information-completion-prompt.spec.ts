// @tier standard
// @area customer-account

import { test, expect } from '@playwright/test';
import { loginAsCustomer, uniqueTestEmail } from './helpers/auth';
import { fillValidAddress } from './helpers/customer';

// HotsiteAuthBar resolves auth state client-side, after hydration, via /api/session (not
// synchronously in server-rendered HTML — see docs/HOTSITE_DYNAMIC_ARCHITECTURE.md §6). The
// default 5s Playwright timeout can be too tight for that extra network round trip under CI load.
const AUTH_RESOLVE_TIMEOUT = 15_000;

test.describe('Information completion prompt (mandatory phone + address)', () => {
  test('submitting a valid phone + address closes the prompt and persists across reload', async ({
    page,
  }) => {
    const email = uniqueTestEmail('icp-success');
    await loginAsCustomer(page, email, 'lavacar-beloauto');

    await page.goto('/lavacar-beloauto');
    await expect(page.locator('[data-testid="information-completion-prompt"]')).toBeVisible();

    await test.step('a customer with no phone/address sees the mandatory, non-dismissible prompt', async () => {
      await expect(page.locator('[data-testid="information-completion-phone-prefix"]')).toHaveText(
        '+55',
      );
    });

    await page.locator('[data-testid="information-completion-phone-input"]').fill('11999999999');
    await fillValidAddress(page);
    await page.locator('[data-testid="information-completion-submit"]').click();

    await expect(page.locator('[data-testid="information-completion-prompt"]')).not.toBeVisible();

    // Reload: the profile is now complete, so the prompt must not reappear
    await page.reload();
    await expect(page.locator('[data-testid="information-completion-prompt"]')).not.toBeVisible();
  });

  test('"Sair" logs the customer out instead of requiring the form to be filled', async ({
    page,
  }) => {
    const email = uniqueTestEmail('icp-sign-out');
    await loginAsCustomer(page, email, 'lavacar-beloauto');

    await page.goto('/lavacar-beloauto');
    await expect(page.locator('[data-testid="information-completion-prompt"]')).toBeVisible();

    await page.locator('[data-testid="information-completion-logout"]').click();

    await expect(page).toHaveURL('/lavacar-beloauto');
    await expect(page.locator('[data-testid="hotsite-login-link"]')).toBeVisible({
      timeout: AUTH_RESOLVE_TIMEOUT,
    });
  });
});
