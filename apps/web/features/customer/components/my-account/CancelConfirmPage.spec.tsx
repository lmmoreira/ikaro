// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { CustomerBookingDetailResponse } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import {
  CustomerTopbarStatusProvider,
  useCustomerTopbarStatus,
} from '../customer-topbar-status-context';
import { CancelConfirmPage } from './CancelConfirmPage';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) => {
    const translations: Record<string, string> = {
      title: 'Cancelar agendamento?',
      irreversibleNote: 'Esta ação não pode ser desfeita.',
      bookingSectionLabel: 'Agendamento',
      windowNote: 'Cancelamento gratuito até {date} às {time}',
      confirmButton: 'Confirmar cancelamento',
      confirming: 'Cancelando...',
      backButton: 'Voltar',
      backToBooking: 'Agendamento',
    };
    const template = translations[key] ?? key;
    return template.replace(/\{(\w+)\}/g, (_match, name: string) => values?.[name] ?? '');
  },
  useLocale: () => 'pt-BR',
}));

function TopbarStatusProbe(): React.JSX.Element {
  const status = useCustomerTopbarStatus();
  return (
    <div>
      <p data-testid="probe-booking-status">{status?.bookingStatus ?? 'none'}</p>
      <p data-testid="probe-back-href">{status?.backHrefOverride ?? 'none'}</p>
      <p data-testid="probe-back-label">{status?.backLabelOverride ?? 'none'}</p>
    </div>
  );
}

// The real formatters in a real tenant zone (not a UTC stand-in), so a date and a time that disagree
// on the zone would show up here.
vi.mock('@/shared/lib/formatting/use-formatting', async () => {
  const real = await vi.importActual<typeof import('@/shared/lib/formatting/format-time')>(
    '@/shared/lib/formatting/format-time',
  );
  return {
    useFormatting: () => ({
      formatMoney: (amount: number) => `R$ ${amount.toFixed(2)}`,
      formatTime: (date: Date) => real.formatTime(date, 'pt-BR', 'America/Sao_Paulo', '24h'),
      formatDateLong: (date: Date) => real.formatDateLong(date, 'pt-BR', 'America/Sao_Paulo'),
    }),
  };
});

const pushMock = vi.fn();
const backMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, back: backMock }),
}));

const cancelBookingMock = vi.fn();
vi.mock('@/features/booking/api/customer', () => ({
  cancelBookingAsCustomer: (...args: unknown[]) => cancelBookingMock(...args),
}));

function makeBooking(
  overrides: Partial<CustomerBookingDetailResponse> = {},
): CustomerBookingDetailResponse {
  return {
    pickupAddress: null,
    resources: [],
    itinerary: [],
    participantCount: null,
    attendees: [],
    intake: null,
    recurringScheduleId: null,
    cancellation: null,
    rejection: null,
    bookingId: 'b1',
    status: 'APPROVED',
    scheduledAt: '2026-06-20T10:00:00.000Z',
    lines: [
      {
        lineId: 'l1',
        serviceName: 'Lavagem Completa',
        durationMinsAtBooking: 60,
        priceAtBooking: { amount: 180, currency: 'BRL' },
        actualPriceCharged: null,
      },
    ],
    totalPrice: { amount: 180, currency: 'BRL' },
    notes: null,
    cancellableUntil: '2026-06-18T10:00:00.000Z',
    reschedule: null,
    infoRequestMessage: null,
    infoResponseMessage: null,
    beforeServicePhotoUrls: [],
    afterServicePhotoUrls: [],
    completedAt: null,
    totalActualPrice: null,
    discountPointsUsed: null,
    discountAmount: null,
    pointsEarned: null,
    ...overrides,
  };
}

describe('CancelConfirmPage', () => {
  beforeEach(() => {
    pushMock.mockReset();
    backMock.mockReset();
    cancelBookingMock.mockReset();
  });

  it('shows the booking summary', () => {
    render(<CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" />);

    expect(screen.getByText('Cancelar agendamento?')).toBeInTheDocument();
    expect(screen.getByText('Lavagem Completa')).toBeInTheDocument();
    expect(screen.getByText('R$ 180.00')).toBeInTheDocument();
  });

  describe('the cancellation deadline note', () => {
    it('shows the date and time of the booking own cancellableUntil for an APPROVED booking', () => {
      render(<CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" />);

      expect(screen.getByTestId('confirm-notice')).toHaveTextContent(
        'Cancelamento gratuito até Quinta-feira, 18 de junho às 07:00',
      );
    });

    // 01:00Z on the 19th is 22:00 on the 18th in São Paulo: the day must be the 18th, like the time.
    it('prints the date and the time in the same tenant zone, across a UTC midnight', () => {
      render(
        <CancelConfirmPage
          booking={makeBooking({ cancellableUntil: '2026-06-19T01:00:00.000Z' })}
          tenantSlug="lavacar-bh"
        />,
      );

      expect(screen.getByTestId('confirm-notice')).toHaveTextContent(
        'Cancelamento gratuito até Quinta-feira, 18 de junho às 22:00',
      );
    });

    it('shows a different deadline for a different cancellableUntil (it is not a constant)', () => {
      const { unmount } = render(
        <CancelConfirmPage
          booking={makeBooking({ cancellableUntil: '2026-06-19T14:30:00.000Z' })}
          tenantSlug="lavacar-bh"
        />,
      );
      expect(screen.getByTestId('confirm-notice')).toHaveTextContent(
        'Cancelamento gratuito até Sexta-feira, 19 de junho às 11:30',
      );
      unmount();

      render(
        <CancelConfirmPage
          booking={makeBooking({ cancellableUntil: '2026-07-02T08:15:00.000Z' })}
          tenantSlug="lavacar-bh"
        />,
      );
      expect(screen.getByTestId('confirm-notice')).toHaveTextContent(
        'Cancelamento gratuito até Quinta-feira, 2 de julho às 05:15',
      );
    });

    it.each(['PENDING', 'INFO_REQUESTED'] as const)(
      'shows no note and no empty box for a %s booking, which has no window',
      (status) => {
        render(
          <CancelConfirmPage
            booking={makeBooking({ status, cancellableUntil: null })}
            tenantSlug="lavacar-bh"
          />,
        );

        expect(screen.queryByTestId('confirm-notice')).toBeNull();
        expect(screen.queryByText(/Cancelamento gratuito/)).toBeNull();
        expect(screen.getByText('Lavagem Completa')).toBeInTheDocument();
      },
    );

    it('never renders a hardcoded hour count', () => {
      render(<CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" />);

      expect(screen.getByTestId('confirm-notice').textContent).not.toMatch(/\b48\b|horas/i);
    });
  });

  it('confirming a successful cancel redirects to the my-account list', async () => {
    cancelBookingMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" />);

    // Rendered twice: once inline for mobile, once in the sticky desktop sidebar.
    const desktopPane = screen.getByTestId('action-pane-desktop');
    await user.click(within(desktopPane).getByRole('button', { name: 'Confirmar cancelamento' }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/lavacar-bh/my-account'));
    expect(cancelBookingMock).toHaveBeenCalledWith('b1');
  });

  it('a cancellation-window-expired failure redirects to the cancel/error page', async () => {
    cancelBookingMock.mockRejectedValue(
      new ApiError(422, 'outside window', { code: 'BOOKING_CANCELLATION_WINDOW_EXPIRED' }),
    );
    const user = userEvent.setup();
    render(<CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" />);

    const desktopPane = screen.getByTestId('action-pane-desktop');
    await user.click(within(desktopPane).getByRole('button', { name: 'Confirmar cancelamento' }));

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith('/lavacar-bh/my-account/bookings/b1/cancel/error'),
    );
  });

  it('an invalid-transition 422 (e.g. booking already completed) shows an inline message instead of redirecting', async () => {
    cancelBookingMock.mockRejectedValue(
      new ApiError(422, 'invalid transition', { code: 'BOOKING_INVALID_TRANSITION' }),
    );
    const user = userEvent.setup();
    render(<CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" />);

    const desktopPane = screen.getByTestId('action-pane-desktop');
    await user.click(within(desktopPane).getByRole('button', { name: 'Confirmar cancelamento' }));

    expect(await within(desktopPane).findByRole('alert')).toHaveTextContent(
      'Não é possível alterar o status do agendamento para o status solicitado.',
    );
    // The message sits under the buttons, inside the action pane — not above the page content.
    expect(within(desktopPane).getByTestId('cancel-confirm-error')).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalledWith('/lavacar-bh/my-account/bookings/b1/cancel/error');
  });

  it('after a failure the pane holds the two buttons and the failure message, and no caption line', async () => {
    cancelBookingMock.mockRejectedValue(new Error('network error'));
    const user = userEvent.setup();
    render(<CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" />);

    const desktopPane = screen.getByTestId('action-pane-desktop');
    await user.click(within(desktopPane).getByRole('button', { name: 'Confirmar cancelamento' }));

    const failure = await within(desktopPane).findByRole('alert');
    expect(desktopPane.textContent).toBe(`Confirmar cancelamentoVoltar${failure.textContent}`);
  });

  it('shows a generic fallback message and re-enables the button for a failure with no recognizable code', async () => {
    cancelBookingMock.mockRejectedValue(new Error('network error'));
    const user = userEvent.setup();
    render(<CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" />);

    const desktopPane = screen.getByTestId('action-pane-desktop');
    await user.click(within(desktopPane).getByRole('button', { name: 'Confirmar cancelamento' }));

    expect(await within(desktopPane).findByRole('alert')).toHaveTextContent(
      'Algo deu errado. Tente novamente.',
    );
    expect(
      within(desktopPane).getByRole('button', { name: 'Confirmar cancelamento' }),
    ).not.toBeDisabled();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('shows no failure message before anything is submitted', () => {
    render(<CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cancel-confirm-error')).not.toBeInTheDocument();
  });

  it('holds only the two buttons in the pane: no caption line', () => {
    render(<CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" />);

    expect(screen.getByTestId('action-pane-desktop').textContent).toBe(
      'Confirmar cancelamentoVoltar',
    );
  });

  it('"Voltar" calls router.back()', async () => {
    const user = userEvent.setup();
    render(<CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" />);

    const desktopPane = screen.getByTestId('action-pane-desktop');
    await user.click(within(desktopPane).getByRole('button', { name: 'Voltar' }));

    expect(backMock).toHaveBeenCalledTimes(1);
  });

  it('syncs the booking status and back link to the shared topbar context', () => {
    render(
      <CustomerTopbarStatusProvider>
        <TopbarStatusProbe />
        <CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" />
      </CustomerTopbarStatusProvider>,
    );

    expect(screen.getByTestId('probe-booking-status')).toHaveTextContent('APPROVED');
    expect(screen.getByTestId('probe-back-href')).toHaveTextContent(
      '/lavacar-bh/my-account/bookings/b1',
    );
    expect(screen.getByTestId('probe-back-label')).toHaveTextContent('Agendamento');
  });
  describe('with a returnTo (coming from a recurring schedule)', () => {
    const RETURN_TO = '/lavacar-bh/my-account/recurring-schedules/sched-1?page=2';

    it('a successful cancel returns to it instead of the my-account home', async () => {
      cancelBookingMock.mockResolvedValue(undefined);
      const user = userEvent.setup();
      render(
        <CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" returnTo={RETURN_TO} />,
      );

      const desktopPane = screen.getByTestId('action-pane-desktop');
      await user.click(within(desktopPane).getByRole('button', { name: 'Confirmar cancelamento' }));

      await waitFor(() => expect(pushMock).toHaveBeenCalledWith(RETURN_TO));
      expect(pushMock).not.toHaveBeenCalledWith('/lavacar-bh/my-account');
    });

    it('a window-expired failure carries it on to the cancel/error page', async () => {
      cancelBookingMock.mockRejectedValue(
        new ApiError(422, 'outside window', { code: 'BOOKING_CANCELLATION_WINDOW_EXPIRED' }),
      );
      const user = userEvent.setup();
      render(
        <CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" returnTo={RETURN_TO} />,
      );

      const desktopPane = screen.getByTestId('action-pane-desktop');
      await user.click(within(desktopPane).getByRole('button', { name: 'Confirmar cancelamento' }));

      await waitFor(() =>
        expect(pushMock).toHaveBeenCalledWith(
          `/lavacar-bh/my-account/bookings/b1/cancel/error?returnTo=${encodeURIComponent(RETURN_TO)}`,
        ),
      );
    });

    it('points the topbar back link at it, labelled for the schedule', () => {
      render(
        <CustomerTopbarStatusProvider>
          <TopbarStatusProbe />
          <CancelConfirmPage booking={makeBooking()} tenantSlug="lavacar-bh" returnTo={RETURN_TO} />
        </CustomerTopbarStatusProvider>,
      );

      expect(screen.getByTestId('probe-back-href')).toHaveTextContent(RETURN_TO);
      expect(screen.getByTestId('probe-back-label')).toHaveTextContent('backToSchedule');
    });
  });
});
