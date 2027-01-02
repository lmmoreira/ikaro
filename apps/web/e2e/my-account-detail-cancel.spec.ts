// @tier standard
// @area customer-account, loyalty

import { expect, test } from '@playwright/test';
import { loginAsCustomer, uniqueTestEmail } from './helpers/auth';
import {
  createAuthenticatedBooking,
  createFreshApprovedBooking,
  createInfoRequestedBooking,
  createSoonestApprovedBookingInOwnRoom,
} from './helpers/booking';
import { createCompletedLoyaltyFlow } from './helpers/loyalty';

const TENANT_SLUG = 'lavacar-beloauto';
const STAFF_EMAIL = 'admin@lavacar.com.br';

test.describe('customer my-account: booking detail, cancel and info-submit', () => {
  test('APPROVED within the window: cancel confirmation redirects to the list with the booking cancelled', async ({
    page,
  }) => {
    const customerEmail = uniqueTestEmail('detail-cancel-approved');
    const setup = await createFreshApprovedBooking(page, 18, STAFF_EMAIL, {
      contactEmail: customerEmail,
    });
    await loginAsCustomer(page, customerEmail, TENANT_SLUG);

    await page.goto(`/${TENANT_SLUG}/my-account/bookings/${setup.bookingId}`);
    await expect(page.getByTestId('topbar-booking-status-badge')).toBeVisible();

    await page
      .getByTestId('action-pane-desktop')
      .getByRole('link', { name: 'Cancelar agendamento' })
      .click();
    await expect(page).toHaveURL(`/${TENANT_SLUG}/my-account/bookings/${setup.bookingId}/cancel`);
    // The booking's own deadline from the backend, not a fixed hour count.
    await expect(page.getByTestId('confirm-notice')).toContainText('Cancelamento gratuito até');

    await page
      .getByTestId('action-pane-desktop')
      .getByRole('button', { name: 'Confirmar cancelamento' })
      .click();
    await expect(page).toHaveURL(`/${TENANT_SLUG}/my-account`);

    await page.goto(`/${TENANT_SLUG}/my-account/bookings/${setup.bookingId}`);
    await expect(page.getByTestId('topbar-booking-status-badge')).toContainText('Cancelado');

    await test.step('PENDING: "Cancelar solicitação" confirmation cancels the request', async () => {
      const pendingSetup = await createAuthenticatedBooking(page, {
        tenantSlug: TENANT_SLUG,
        emailPrefix: 'detail-cancel-pending',
        daysAhead: 19,
        contactEmail: customerEmail,
      });
      await loginAsCustomer(page, customerEmail, TENANT_SLUG);

      await page.goto(`/${TENANT_SLUG}/my-account/bookings/${pendingSetup.bookingId}`);
      await page
        .getByTestId('action-pane-desktop')
        .getByRole('link', { name: 'Cancelar solicitação' })
        .click();
      const confirmButton = page
        .getByTestId('action-pane-desktop')
        .getByRole('button', { name: 'Confirmar cancelamento' });
      // A pending request has no cancellation window, so the confirmation shows no note.
      await expect(confirmButton).toBeVisible();
      await expect(page.getByTestId('confirm-notice')).toHaveCount(0);
      await confirmButton.click();

      await expect(page).toHaveURL(`/${TENANT_SLUG}/my-account`);
    });
  });

  test('cancelling an APPROVED booking outside the window redirects to the error page', async ({
    page,
  }) => {
    const customerEmail = uniqueTestEmail('detail-cancel-outside-window');
    // 'soonest' is the nearest open slot, so it is inside the 48h cancellationWindowHours setting
    // whatever weekday the run happens on — i.e. already outside the window a customer is allowed
    // to self-cancel from. It is booked on a room of its own: the few slots a 48h look-ahead leaves
    // (two on a Saturday) are not shared with the other specs that need one.
    const { setup, cleanup } = await createSoonestApprovedBookingInOwnRoom(page, {
      prefix: 'e2e-cancel-outside-window',
      contactEmail: customerEmail,
      staffEmail: STAFF_EMAIL,
    });
    try {
      await loginAsCustomer(page, customerEmail, TENANT_SLUG);

      await page.goto(`/${TENANT_SLUG}/my-account/bookings/${setup.bookingId}/cancel`);
      await page
        .getByTestId('action-pane-desktop')
        .getByRole('button', { name: 'Confirmar cancelamento' })
        .click();

      await expect(page).toHaveURL(
        `/${TENANT_SLUG}/my-account/bookings/${setup.bookingId}/cancel/error`,
      );
      await expect(page.getByRole('link', { name: 'Voltar ao agendamento' })).toBeVisible();
    } finally {
      await cleanup();
    }
  });

  test('INFO_REQUESTED: submitting a response shows a confirmation and flips the badge to PENDING', async ({
    page,
  }) => {
    const customerEmail = uniqueTestEmail('detail-info-submit');
    const setup = await createInfoRequestedBooking(
      page,
      22,
      STAFF_EMAIL,
      'Confirme o endereço de coleta antes do horário agendado.',
      { contactEmail: customerEmail },
    );
    await loginAsCustomer(page, customerEmail, TENANT_SLUG);

    await page.goto(`/${TENANT_SLUG}/my-account/bookings/${setup.bookingId}`);
    await expect(page.getByTestId('topbar-booking-status-badge')).toContainText('Info pedida');

    // The answer fields sit in the page; the submit button exists twice (desktop pane + mobile bar),
    // so click the one in the desktop pane.
    const desktopPane = page.getByTestId('action-pane-desktop');
    await desktopPane.getByRole('button', { name: 'Enviar resposta' }).click();
    await expect(page.getByTestId('info-validation-error')).toBeVisible();

    await page.getByTestId('info-response-textarea').fill('Sim, pode confirmar o endereço.');
    await desktopPane.getByRole('button', { name: 'Enviar resposta' }).click();

    await expect(page.getByTestId('topbar-booking-status-badge')).toContainText('Aguardando');
    await expect(page.getByTestId('info-response-textarea')).toHaveCount(0);
  });

  test('COMPLETED: shows the charged price and points-earned banner, with no cancel action', async ({
    page,
  }) => {
    const customerEmail = uniqueTestEmail('detail-completed');
    const flow = await createCompletedLoyaltyFlow(page, STAFF_EMAIL, customerEmail);
    await loginAsCustomer(page, customerEmail, TENANT_SLUG);

    await page.goto(`/${TENANT_SLUG}/my-account/bookings/${flow.earnedBookingId}`);

    await expect(page.getByTestId('points-earned-banner')).toBeVisible();
    await expect(page.getByTestId('booking-total-value')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Cancelar agendamento' })).toHaveCount(0);
    await expect(
      page.getByTestId('action-pane-desktop').getByRole('link', { name: 'Ver meus pontos →' }),
    ).toBeVisible();

    await test.step('cancelling an already-COMPLETED booking shows an inline error, not the deadline-error page', async () => {
      // Direct navigation — the detail page never renders a cancel link for a COMPLETED booking
      // (see the "no cancel action" check above), this exercises the API-level defensive guard
      // behind that UI-level hiding, and proves a BOOKING_INVALID_TRANSITION 422 is no longer
      // mis-routed to the cancellation-window-expired explanation screen (TD23-S16).
      const setup = { bookingId: flow.earnedBookingId };

      await page.goto(`/${TENANT_SLUG}/my-account/bookings/${setup.bookingId}/cancel`);
      await page
        .getByTestId('action-pane-desktop')
        .getByRole('button', { name: 'Confirmar cancelamento' })
        .click();

      await expect(page.getByTestId('cancel-confirm-error')).toHaveText(
        'Não é possível alterar o status do agendamento para o status solicitado.',
      );
      await expect(page).toHaveURL(`/${TENANT_SLUG}/my-account/bookings/${setup.bookingId}/cancel`);
    });
  });

  test("a customer cannot view another customer's booking (404, not 403)", async ({ page }) => {
    const ownerEmail = uniqueTestEmail('detail-ownership-owner');
    const setup = await createAuthenticatedBooking(page, {
      tenantSlug: TENANT_SLUG,
      emailPrefix: 'detail-ownership-owner',
      daysAhead: 20,
      contactEmail: ownerEmail,
    });

    const otherEmail = uniqueTestEmail('detail-ownership-other');
    await loginAsCustomer(page, otherEmail, TENANT_SLUG);

    const res = await page.goto(`/${TENANT_SLUG}/my-account/bookings/${setup.bookingId}`);
    expect(res?.status()).toBe(404);
  });

  test('an unauthenticated visitor is redirected to login', async ({ page }) => {
    await page.context().clearCookies();

    await page.goto(`/${TENANT_SLUG}/my-account/bookings/00000000-0000-7000-8005-000000000002`);

    await expect(page).toHaveURL(new RegExp(`/${TENANT_SLUG}/login`));
  });
});
