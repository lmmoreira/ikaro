// @tier critical
// @area booking

import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { loginAsStaff } from './helpers/auth';
import { deactivateResource } from './helpers/booking';
import {
  confirmBooking,
  fillGuestContact,
  MANAGER_EMAIL,
  navigateToStep3,
  newGuestPage,
  nextButton,
  openBooking,
  openFirstDayWithSlots,
  pickFirstSlot,
  seedSingleRoomService,
  selectService,
  TENANT_SLUG,
} from './helpers/booking-form';
import { gotoBookingPage } from './helpers/booking-form/goto';
import { deactivateService, setBookingPolicy } from './helpers/services';

test.describe('UC-001 — Guest booking golden path', () => {
  test('guest navigates from hotsite to booking form and submits successfully', async ({
    page,
  }) => {
    // Hotsite renders
    await page.goto('/ikaro');
    await expect(page.locator('#service-list')).toBeVisible();

    // Navigate to booking form — step 1 visible
    await gotoBookingPage(page, '/ikaro/booking');
    await expect(page.locator('[data-testid="step-service-selection"]')).toBeVisible();

    // Step 1 — select first service that does not require pickup address
    await page
      .locator('[data-testid="service-card"][data-requires-pickup="false"]')
      .first()
      .click();
    await page.locator('[data-testid="step-next"]').click();

    // Step 2 — pick first available day then first slot
    const pickedDate = await openFirstDayWithSlots(page);
    await test.step('the carousel shows its month and the chosen date heads the slots', async () => {
      await expect(page.getByTestId('month-marker').first()).toBeVisible();
      const pickedDay = String(Number(pickedDate.slice(8, 10)));
      await expect(page.getByTestId('slots-heading')).toContainText(pickedDay);
    });
    await page.locator('[data-testid="time-slot"]').first().click();
    await page.locator('[data-testid="step-next"]').click();

    // Step 3 — personal info
    await page.locator('[data-testid="input-name"]').fill('E2E Teste');
    await page.locator('[data-testid="input-email"]').fill('e2e@teste.com.br');
    await page.locator('[data-testid="input-phone"]').fill('11999999999');
    await page.locator('[data-testid="step-next"]').click();

    // Step 4 — submit
    await page.locator('[data-testid="step-confirm"]').click();
    await expect(page.locator('[data-testid="booking-success"]')).toBeVisible();
  });
});

// TD65-S2 — a booking born APPROVED (every service of the basket resolves to AUTO_CONFIRM) ends on
// the confirmed screen, not on the request screen. It cannot be a step of the golden path: it seeds
// its own AUTO_CONFIRM service (the tenant default is manual), on a room of its own so a parallel
// spec cannot take the slot the guest picked, and the guest books in a separate browser context so
// the manager's session never reaches the guest's requests.
test.describe('UC-001 — Auto-confirmed booking', () => {
  test('guest books an AUTO_CONFIRM service and sees the confirmed screen', async ({
    page,
    browser,
  }) => {
    await loginAsStaff(page, MANAGER_EMAIL, TENANT_SLUG);
    const guest = await newGuestPage(browser);
    let seeded: Awaited<ReturnType<typeof seedSingleRoomService>> | undefined;

    try {
      seeded = await seedSingleRoomService(page, 'e2e-auto-confirm', 30);
      const { service } = seeded;
      await setBookingPolicy(page, service.serviceId, { defaultApprovalMode: 'AUTO_CONFIRM' });
      await openBooking(guest.page);
      await selectService(guest.page, service.serviceId);
      await nextButton(guest.page).click();
      await pickFirstSlot(guest.page);
      await nextButton(guest.page).click();
      await fillGuestContact(guest.page);
      await nextButton(guest.page).click();

      const created = guest.page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname.endsWith('/bookings'),
      );
      await confirmBooking(guest.page);

      // The real create response says APPROVED, so the screen reads from the response, not a guess.
      expect((await (await created).json()).status).toBe('APPROVED');
      await expect(
        guest.page.getByRole('heading', { name: 'Agendamento confirmado!' }),
      ).toBeVisible();
      await expect(guest.page.getByTestId('booking-success')).toHaveText(
        'Seu horário já está reservado.',
      );
      await expect(guest.page.getByRole('heading', { name: 'Solicitação enviada!' })).toHaveCount(
        0,
      );

      const results = await new AxeBuilder({ page: guest.page })
        .disableRules(['color-contrast'])
        .analyze();
      expect(results.violations).toEqual([]);
    } finally {
      await guest.close();
      if (seeded) {
        await deactivateService(page, seeded.service.serviceId);
        await deactivateResource(page, seeded.room.id);
      }
    }
  });
});

test.describe('UC-001 — Booking form error paths', () => {
  test('step 4 submit: routes back to step 3 with an address-specific error when the backend rejects the contact address (400)', async ({
    page,
  }) => {
    // Simulates the backend Address VO rejecting contactAddress (e.g. a country-specific
    // postal-code format failure) — mapped to a structured 400 carrying `code`/`field`. The
    // form must route the guest back to step 3 and show the address-specific message there,
    // not the generic step 4 fallback.
    await page.route('**/v1/bookings', (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      return route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({
          type: 'about:blank',
          title: 'Bad Request',
          status: 400,
          code: 'ADDRESS_POSTAL_CODE_INVALID',
          field: 'contactAddress',
          detail: 'Invalid ZIP Code: 00000-000',
        }),
      });
    });

    await navigateToStep3(page);

    await page.locator('[data-testid="input-name"]').fill('E2E Teste');
    await page.locator('[data-testid="input-email"]').fill('e2e@teste.com.br');
    await page.locator('[data-testid="input-phone"]').fill('11999999999');
    await page.locator('[data-testid="step-next"]').click();

    await page.locator('[data-testid="step-confirm"]').click();

    // Back on step 3, with the address-specific message
    await expect(page.locator('[data-testid="input-name"]')).toBeVisible();
    await expect(page.locator('[data-testid="step3-submit-error"]')).toContainText(
      'The postal code provided is invalid.',
    );
  });

  test('back navigation: step 3 back button returns to step 2', async ({ page }) => {
    await navigateToStep3(page);

    await page.locator('[data-testid="step-back"]').click();

    // Back on step 2 — day/slot picker visible again
    await expect(page.locator('[data-testid="day-option"]').first()).toBeVisible();
  });
});

// color-contrast is disabled: seeded tenant branding colors may not meet WCAG AA
// against each other. Contrast correctness is verified by contrastRatio unit tests
// in apply-branding.spec.ts (same rationale as the jsdom component specs).
test.describe('UC-001 — Accessibility (axe)', () => {
  test('hotsite landing page has no axe violations', async ({ page }) => {
    await page.goto('/ikaro');
    await expect(page.locator('#service-list')).toBeVisible();

    const results = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
    expect(results.violations).toEqual([]);
  });

  test('booking form step 1 has no axe violations', async ({ page }) => {
    await gotoBookingPage(page, '/ikaro/booking');
    await expect(page.locator('[data-testid="step-service-selection"]')).toBeVisible();

    const results = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
    expect(results.violations).toEqual([]);
  });
});
