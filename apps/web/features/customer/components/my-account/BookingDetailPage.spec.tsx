// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { CustomerBookingDetailResponse } from '@ikaro/types';
import {
  CustomerTopbarStatusProvider,
  useCustomerTopbarStatus,
} from '../customer-topbar-status-context';
import { CustomerTenantAccessProvider } from '../customer-tenant-access-context';
import { ShellNavLink } from '@/shared/components/ShellNavLink';
import { BookingDetailPage } from './BookingDetailPage';

function TopbarStatusProbe(): React.JSX.Element {
  const status = useCustomerTopbarStatus();
  return (
    <div data-testid="topbar-status-probe">
      <p data-testid="probe-booking-status">{status?.bookingStatus ?? 'none'}</p>
      <p data-testid="probe-back-href">{status?.backHrefOverride ?? 'none'}</p>
      <p data-testid="probe-back-label">{status?.backLabelOverride ?? 'none'}</p>
      <p data-testid="probe-back-handler">{status?.onBackOverride ? 'handler' : 'none'}</p>
      <button
        type="button"
        data-testid="probe-topbar-back"
        onClick={() => status?.onBackOverride?.()}
      >
        back
      </button>
    </div>
  );
}

function renderWithTopbarStatus(ui: React.ReactElement): ReturnType<typeof render> {
  return render(
    <CustomerTopbarStatusProvider>
      <TopbarStatusProbe />
      {ui}
    </CustomerTopbarStatusProvider>,
  );
}

// A stable router, as next's own: the leave guard re-registers the topbar back when it changes.
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/lavacar-bh/my-account/bookings/b1',
}));

vi.mock('next-intl', () => ({
  useTranslations: (namespace: string) => (key: string, params?: Record<string, unknown>) => {
    const translations: Record<string, Record<string, string>> = {
      'customer.bookingDetail': {
        backToBookings: 'Agendamentos',
        backToLoyalty: 'Fidelidade',
        backToSchedule: 'Recorrência',
        dateTimeTitle: 'Data e horário',
        dateLabel: 'Data',
        timeLabel: 'Horário',
        timeWithDuration: '{time} — duração estimada {minutes} min',
        servicesTitle: 'Serviços',
        total: 'Total',
        cancelWindowNote: 'Cancelamento gratuito até {date} às {time}',
        cancelButton: 'Cancelar agendamento',
        cancelRequestButton: 'Cancelar solicitação',
        rescheduleWindowNote: 'Você pode reagendar até {date} às {time}',
        rescheduleButton: 'Reagendar',
        responseSentConfirmation: 'Resposta enviada! Nossa equipe vai analisar em breve.',
        completedNote: 'Serviço concluído. Pontos já adicionados.',
        noShowTitle: 'Não comparecimento registrado',
        noShowBody: 'O estabelecimento registrou que você não compareceu.',
        noShowContact: 'Se foi um engano, entre em contato com o estabelecimento.',
        noShowNote: 'Este agendamento foi encerrado como não comparecimento.',
        cancelledTitle: 'Agendamento cancelado',
        cancelledBody: 'O horário foi liberado.',
        cancelledNote: 'Este agendamento foi cancelado e o horário foi liberado.',
        rejectedTitle: 'Pedido recusado',
        rejectedBody: 'O estabelecimento não pôde aceitar. Nenhum horário foi reservado.',
        rejectedNote: 'Este pedido foi recusado.',
        newBookingCta: 'Fazer novo agendamento',
        viewPointsCta: 'Ver meus pontos →',
      },
      'customer.bookingItem': {
        statusPending: 'Aguardando',
        statusInfoRequested: 'Info pedida',
        statusApproved: 'Aprovado',
        statusRejected: 'Rejeitado',
        statusCancelled: 'Cancelado',
        statusCompleted: 'Concluído',
      },
      'common.unsavedChanges': {
        title: 'Descartar alterações?',
        keepEditing: 'Continuar editando',
        discard: 'Descartar alterações',
      },
      'customer.infoSubmit': {
        discardConfirmDescription: 'Você tem uma resposta que ainda não foi enviada.',
        label: 'Mensagem',
        submit: 'Enviar resposta',
        submitting: 'Enviando...',
        retry: 'Tentar novamente',
        validationError: 'Informe sua resposta antes de enviar.',
        submitError: 'Falha ao enviar.',
      },
    };
    let value = translations[namespace]?.[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        value = value.replace(`{${k}}`, String(v));
      }
    }
    return value;
  },
}));

vi.mock('@/shared/lib/formatting/use-formatting', () => ({
  useFormatting: () => ({
    formatMoney: (amount: number) => `R$ ${amount.toFixed(2)}`,
    formatTime: () => '10:00',
    formatDateLong: () => 'Sábado, 20 de junho',
  }),
}));

const submitInfoMock = vi.fn();
const createAttachmentUrlMock = vi.fn();
vi.mock('@/features/booking/api/customer', () => ({
  submitBookingInfoAsCustomer: (...args: unknown[]) => submitInfoMock(...args),
  createCustomerAttachmentSignedUrl: (...args: unknown[]) => createAttachmentUrlMock(...args),
}));
vi.mock('@/shared/utils/compress-image', () => ({
  compressImage: (file: File) => Promise.resolve(file),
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
    cancellableUntil: null,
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

describe('BookingDetailPage', () => {
  beforeEach(() => {
    submitInfoMock.mockReset();
    router.push.mockReset();
  });

  it('syncs the back link and booking status to the shared topbar context', () => {
    renderWithTopbarStatus(<BookingDetailPage booking={makeBooking()} tenantSlug="lavacar-bh" />);

    expect(screen.getByTestId('probe-back-href')).toHaveTextContent(
      '/lavacar-bh/my-account/bookings',
    );
    expect(screen.getByTestId('probe-back-label')).toHaveTextContent('Agendamentos');
    expect(screen.getByTestId('probe-booking-status')).toHaveTextContent('APPROVED');
  });

  it('uses returnTo for the back link when reached from the loyalty page', () => {
    renderWithTopbarStatus(
      <BookingDetailPage
        booking={makeBooking()}
        tenantSlug="lavacar-bh"
        returnTo="/lavacar-bh/my-account/loyalty"
      />,
    );

    expect(screen.getByTestId('probe-back-href')).toHaveTextContent(
      '/lavacar-bh/my-account/loyalty',
    );
    expect(screen.getByTestId('probe-back-label')).toHaveTextContent('Fidelidade');
  });

  it('uses returnTo and a schedule label when reached from a recurring schedule', () => {
    renderWithTopbarStatus(
      <BookingDetailPage
        booking={makeBooking()}
        tenantSlug="lavacar-bh"
        returnTo="/lavacar-bh/my-account/recurring-schedules/sched-1?page=2"
      />,
    );

    expect(screen.getByTestId('probe-back-href')).toHaveTextContent(
      '/lavacar-bh/my-account/recurring-schedules/sched-1?page=2',
    );
    expect(screen.getByTestId('probe-back-label')).toHaveTextContent('Recorrência');
  });

  it('APPROVED within window: shows the cancel action, no info form', () => {
    render(
      <BookingDetailPage
        booking={makeBooking({
          status: 'APPROVED',
          cancellableUntil: new Date(Date.now() + 24 * 3_600_000).toISOString(),
        })}
        tenantSlug="lavacar-bh"
      />,
    );

    // Rendered twice: once inline for mobile, once in the sticky desktop sidebar.
    expect(screen.getAllByRole('link', { name: 'Cancelar agendamento' })).toHaveLength(2);
  });

  it('APPROVED outside window: hides the cancel action', () => {
    render(
      <BookingDetailPage
        booking={makeBooking({ status: 'APPROVED', cancellableUntil: null })}
        tenantSlug="lavacar-bh"
      />,
    );

    expect(screen.queryByRole('link', { name: 'Cancelar agendamento' })).not.toBeInTheDocument();
  });

  it('APPROVED with a cancellableUntil already in the past: hides the cancel action', () => {
    render(
      <BookingDetailPage
        booking={makeBooking({
          status: 'APPROVED',
          cancellableUntil: new Date(Date.now() - 3_600_000).toISOString(),
        })}
        tenantSlug="lavacar-bh"
      />,
    );

    expect(screen.queryByRole('link', { name: 'Cancelar agendamento' })).not.toBeInTheDocument();
  });

  describe('reschedule action (UC-069)', () => {
    const rescheduleBlock = (eligibleUntil: string) => ({
      eligibleUntil,
      serviceIds: ['s1'],
      resourceSelections: [],
      durationMinutes: null,
      window: { minAdvanceHours: 0, maxAdvanceDays: 90 },
      keptPicks: [],
    });

    it('APPROVED before eligibleUntil: shows the reschedule link in both action panes', () => {
      render(
        <BookingDetailPage
          booking={makeBooking({
            status: 'APPROVED',
            reschedule: rescheduleBlock(new Date(Date.now() + 24 * 3_600_000).toISOString()),
          })}
          tenantSlug="lavacar-bh"
        />,
      );

      const links = screen.getAllByRole('link', { name: 'Reagendar' });
      expect(links).toHaveLength(2);
      expect(links[0]).toHaveAttribute('href', '/lavacar-bh/my-account/bookings/b1/reschedule');
    });

    it('shows the reschedule link even when the cancel window has already closed', () => {
      render(
        <BookingDetailPage
          booking={makeBooking({
            status: 'APPROVED',
            cancellableUntil: null,
            reschedule: rescheduleBlock(new Date(Date.now() + 24 * 3_600_000).toISOString()),
          })}
          tenantSlug="lavacar-bh"
        />,
      );

      expect(screen.getAllByRole('link', { name: 'Reagendar' })).toHaveLength(2);
      expect(screen.queryByRole('link', { name: 'Cancelar agendamento' })).not.toBeInTheDocument();
    });

    it('APPROVED past eligibleUntil: hides the reschedule link', () => {
      render(
        <BookingDetailPage
          booking={makeBooking({
            status: 'APPROVED',
            reschedule: rescheduleBlock(new Date(Date.now() - 3_600_000).toISOString()),
          })}
          tenantSlug="lavacar-bh"
        />,
      );

      expect(screen.queryByRole('link', { name: 'Reagendar' })).not.toBeInTheDocument();
    });

    it('PENDING: offers only the cancel action', () => {
      render(
        <BookingDetailPage booking={makeBooking({ status: 'PENDING' })} tenantSlug="lavacar-bh" />,
      );

      expect(screen.queryByRole('link', { name: 'Reagendar' })).not.toBeInTheDocument();
      expect(screen.getAllByRole('link', { name: 'Cancelar solicitação' })).toHaveLength(2);
    });
  });

  it('INFO_REQUESTED with no prior response: shows the info-submit form', () => {
    render(
      <BookingDetailPage
        booking={makeBooking({
          status: 'INFO_REQUESTED',
          infoRequestMessage: 'Pode confirmar o polimento?',
          infoResponseMessage: null,
        })}
        tenantSlug="lavacar-bh"
      />,
    );

    // The request and the answer fields sit in the page; the submit button sits in the action pane.
    expect(screen.getByText('Pode confirmar o polimento?')).toBeInTheDocument();
    expect(screen.getByLabelText('Mensagem')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('action-pane-desktop')).getByRole('button', {
        name: 'Enviar resposta',
      }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('action-pane-desktop')).queryByLabelText('Mensagem'),
    ).toBeNull();
  });

  it('INFO_REQUESTED with a prior response: hides the form', () => {
    render(
      <BookingDetailPage
        booking={makeBooking({
          status: 'INFO_REQUESTED',
          infoRequestMessage: 'Pode confirmar o polimento?',
          infoResponseMessage: 'Sim, pode confirmar',
        })}
        tenantSlug="lavacar-bh"
      />,
    );

    expect(screen.queryByLabelText('Mensagem')).not.toBeInTheDocument();
  });

  it('submitting the info form flips the synced topbar status to PENDING and shows a confirmation', async () => {
    submitInfoMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderWithTopbarStatus(
      <BookingDetailPage
        booking={makeBooking({
          status: 'INFO_REQUESTED',
          infoRequestMessage: 'Pode confirmar o polimento?',
          infoResponseMessage: null,
        })}
        tenantSlug="lavacar-bh"
      />,
    );

    // The answer is typed in the page and sent from the pane's button.
    const desktopPane = screen.getByTestId('action-pane-desktop');
    await user.type(screen.getByLabelText('Mensagem'), 'Sim, pode');
    await user.click(within(desktopPane).getByRole('button', { name: 'Enviar resposta' }));

    await waitFor(() =>
      expect(screen.getByTestId('probe-booking-status')).toHaveTextContent('PENDING'),
    );
    // The confirmation is the shared success message in the action pane, not a box in the page.
    const sent = within(desktopPane).getByTestId('info-sent-confirmation');
    expect(sent).toHaveTextContent('Resposta enviada! Nossa equipe vai analisar em breve.');
    expect(sent.tagName).toBe('OUTPUT');
    expect(screen.queryByLabelText('Mensagem')).not.toBeInTheDocument();
  });

  it('COMPLETED: no cancel action, shows the new-booking CTA', () => {
    render(
      <BookingDetailPage booking={makeBooking({ status: 'COMPLETED' })} tenantSlug="lavacar-bh" />,
    );

    expect(screen.queryByRole('link', { name: 'Cancelar agendamento' })).not.toBeInTheDocument();
    // Rendered twice: once inline for mobile, once in the sticky desktop sidebar.
    const ctas = screen.getAllByRole('link', { name: 'Fazer novo agendamento' });
    expect(ctas).toHaveLength(2);
    ctas.forEach((cta) => expect(cta).toHaveAttribute('href', '/lavacar-bh/booking'));
  });

  it('CANCELLED: no cancel action, but a way to book again', () => {
    render(
      <BookingDetailPage booking={makeBooking({ status: 'CANCELLED' })} tenantSlug="lavacar-bh" />,
    );

    expect(screen.queryByRole('link', { name: 'Cancelar agendamento' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Fazer novo agendamento' })[0]).toHaveAttribute(
      'href',
      '/lavacar-bh/booking',
    );
  });

  it('shows the 02f notice with the contact line, and no cancel or reschedule action, for a NO_SHOW booking', () => {
    render(
      <BookingDetailPage booking={makeBooking({ status: 'NO_SHOW' })} tenantSlug="beloauto" />,
    );

    const notice = screen.getByTestId('booking-no-show-notice');
    expect(notice).toHaveTextContent('Não comparecimento registrado');
    expect(notice).toHaveTextContent('Se foi um engano, entre em contato com o estabelecimento.');
    expect(screen.queryByRole('button', { name: /cancelar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /reagendar/i })).not.toBeInTheDocument();
  });

  it('offers a new booking and the points page, with the no-show note, for a NO_SHOW booking', () => {
    render(
      <BookingDetailPage booking={makeBooking({ status: 'NO_SHOW' })} tenantSlug="beloauto" />,
    );

    expect(
      screen.getAllByText('Este agendamento foi encerrado como não comparecimento.').length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Fazer novo agendamento' })[0]).toHaveAttribute(
      'href',
      '/beloauto/booking',
    );
    expect(screen.getAllByRole('link', { name: 'Ver meus pontos →' })[0]).toHaveAttribute(
      'href',
      '/beloauto/my-account/loyalty',
    );
  });

  it("never shows the staff member's internal reason, even if the payload carried it", () => {
    const booking = {
      ...makeBooking({ status: 'NO_SHOW' }),
      statusHistory: [{ toStatus: 'NO_SHOW', reason: 'Motivo interno da equipe' }],
      noShowReason: 'Motivo interno da equipe',
    } as unknown as CustomerBookingDetailResponse;

    render(<BookingDetailPage booking={booking} tenantSlug="beloauto" />);

    expect(screen.queryByText(/Motivo interno da equipe/)).not.toBeInTheDocument();
  });

  it.each([
    ['CANCELLED', 'Agendamento cancelado', 'O horário foi liberado.'],
    ['REJECTED', 'Pedido recusado', 'Nenhum horário foi reservado'],
  ] as const)(
    'shows a %s booking an ended notice, a way to book again and no cancel or reschedule action',
    (status, title, body) => {
      render(<BookingDetailPage booking={makeBooking({ status })} tenantSlug="beloauto" />);

      const notice = screen.getByTestId('booking-ended-notice');
      expect(notice).toHaveTextContent(title);
      expect(notice).toHaveTextContent(body);
      expect(screen.getAllByRole('link', { name: 'Fazer novo agendamento' })[0]).toHaveAttribute(
        'href',
        '/beloauto/booking',
      );
      expect(screen.queryByRole('button', { name: /cancelar/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /reagendar/i })).not.toBeInTheDocument();
    },
  );

  it('shows no ended notice for a booking that is still active', () => {
    render(
      <BookingDetailPage booking={makeBooking({ status: 'APPROVED' })} tenantSlug="beloauto" />,
    );

    expect(screen.queryByTestId('booking-ended-notice')).not.toBeInTheDocument();
  });

  it('does not show the no-show notice for other statuses', () => {
    render(
      <BookingDetailPage booking={makeBooking({ status: 'COMPLETED' })} tenantSlug="beloauto" />,
    );

    expect(screen.queryByTestId('booking-no-show-notice')).not.toBeInTheDocument();
  });
});

describe('BookingDetailPage while the tenant is suspended (UC-121)', () => {
  const WITHIN_WINDOW = () => new Date(Date.now() + 24 * 3_600_000).toISOString();

  function renderSuspended(booking: CustomerBookingDetailResponse) {
    return render(
      <CustomerTenantAccessProvider operational={false} entitledFeatures={null}>
        <BookingDetailPage booking={booking} tenantSlug="lavacar-bh" />
      </CustomerTenantAccessProvider>,
    );
  }

  it('shows the neutral "Empresa inativa" notice above the detail', () => {
    renderSuspended(makeBooking({ status: 'APPROVED', cancellableUntil: WITHIN_WINDOW() }));

    expect(screen.getByTestId('booking-inactive-notice')).toBeInTheDocument();
    expect(screen.getByText('Lavagem Completa')).toBeInTheDocument();
  });

  it('keeps the cancel action for a future booking', () => {
    renderSuspended(makeBooking({ status: 'APPROVED', cancellableUntil: WITHIN_WINDOW() }));

    expect(
      within(screen.getByTestId('action-pane-desktop')).getByRole('link', {
        name: 'Cancelar agendamento',
      }),
    ).toHaveAttribute('href', '/lavacar-bh/my-account/bookings/b1/cancel');
  });

  it('offers no reschedule even when the booking is eligible', () => {
    renderSuspended(
      makeBooking({
        status: 'APPROVED',
        cancellableUntil: WITHIN_WINDOW(),
        reschedule: {
          eligibleUntil: WITHIN_WINDOW(),
          serviceIds: ['s1'],
          resourceSelections: [],
          durationMinutes: null,
          window: { minAdvanceHours: 2, maxAdvanceDays: 30 },
          keptPicks: [],
        },
      }),
    );

    expect(screen.queryByRole('link', { name: 'Reagendar' })).not.toBeInTheDocument();
  });

  it('offers no info form on an info-requested booking, but still allows cancelling the request', () => {
    renderSuspended(
      makeBooking({
        status: 'INFO_REQUESTED',
        infoRequestMessage: 'Pode confirmar o polimento?',
        infoResponseMessage: null,
      }),
    );

    expect(screen.queryByLabelText('Mensagem')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar resposta' })).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId('action-pane-desktop')).getByRole('link', {
        name: 'Cancelar solicitação',
      }),
    ).toBeInTheDocument();
  });

  it('offers no new booking on a completed booking, only the points link', () => {
    renderSuspended(makeBooking({ status: 'COMPLETED' }));

    expect(screen.queryByRole('link', { name: 'Fazer novo agendamento' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Ver meus pontos →' }).length).toBeGreaterThan(0);
  });

  it('shows no notice and the new-booking link for an operational tenant', () => {
    render(
      <BookingDetailPage booking={makeBooking({ status: 'COMPLETED' })} tenantSlug="lavacar-bh" />,
    );

    expect(screen.queryByTestId('booking-inactive-notice')).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Fazer novo agendamento' }).length).toBeGreaterThan(
      0,
    );
  });
});

describe('BookingDetailPage — page-body notes', () => {
  it('shows the closed-booking note in the page body, outside both action panes', () => {
    render(
      <BookingDetailPage booking={makeBooking({ status: 'CANCELLED' })} tenantSlug="lavacar-bh" />,
    );

    const note = screen.getByTestId('booking-closed-note');
    expect(note).toHaveTextContent('Este agendamento foi cancelado e o horário foi liberado.');
    expect(screen.getByTestId('action-pane-desktop')).not.toContainElement(note);
    expect(screen.getByTestId('action-pane-mobile')).not.toContainElement(note);
  });

  it('shows the cancel and reschedule deadlines once in the page body, not in the panes', () => {
    render(
      <BookingDetailPage
        booking={makeBooking({
          status: 'APPROVED',
          cancellableUntil: new Date(Date.now() + 24 * 3_600_000).toISOString(),
          reschedule: {
            eligibleUntil: new Date(Date.now() + 24 * 3_600_000).toISOString(),
            serviceIds: ['s1'],
            resourceSelections: [],
            durationMinutes: null,
            window: { minAdvanceHours: 0, maxAdvanceDays: 90 },
            keptPicks: [],
          },
        })}
        tenantSlug="lavacar-bh"
      />,
    );

    const notes = screen.getByTestId('booking-window-notes');
    expect(notes).toHaveTextContent('Cancelamento gratuito até Sábado, 20 de junho às 10:00');
    expect(notes).toHaveTextContent('Você pode reagendar até Sábado, 20 de junho às 10:00');
    expect(screen.getByTestId('action-pane-desktop')).not.toHaveTextContent(
      /Cancelamento gratuito/,
    );
    expect(screen.getByTestId('action-pane-mobile')).not.toHaveTextContent(/Você pode reagendar/);
  });
});

describe('BookingDetailPage — the unsaved info response', () => {
  const infoRequested = (): CustomerBookingDetailResponse =>
    makeBooking({
      status: 'INFO_REQUESTED',
      infoRequestMessage: 'Pode confirmar o polimento?',
      infoResponseMessage: null,
    });

  beforeEach(() => {
    submitInfoMock.mockReset();
    router.push.mockReset();
  });

  function renderInfo(returnTo?: string): ReturnType<typeof render> {
    return renderWithTopbarStatus(
      <BookingDetailPage booking={infoRequested()} tenantSlug="lavacar-bh" returnTo={returnTo} />,
    );
  }

  it('other_statuses_keep_the_topbar_back_a_link', () => {
    renderWithTopbarStatus(<BookingDetailPage booking={makeBooking()} tenantSlug="lavacar-bh" />);

    expect(screen.getByTestId('probe-back-handler')).toHaveTextContent('none');
  });

  it('dirty_topbar_back_shows_dialog_and_discard_goes_to_returnTo', async () => {
    const user = userEvent.setup();
    renderInfo('/lavacar-bh/my-account/loyalty');
    await user.type(screen.getByLabelText('Mensagem'), 'Sim, pode');

    await user.click(screen.getByTestId('probe-topbar-back'));

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Descartar alterações' }));
    expect(router.push).toHaveBeenCalledWith('/lavacar-bh/my-account/loyalty');
  });

  it('dirty_nav_item_click_shows_dialog_and_discard_goes_to_the_clicked_href', async () => {
    const user = userEvent.setup();
    renderWithTopbarStatus(
      <>
        <ShellNavLink href="/lavacar-bh/my-account/loyalty">Fidelidade</ShellNavLink>
        <BookingDetailPage booking={infoRequested()} tenantSlug="lavacar-bh" />
      </>,
    );
    await user.type(screen.getByLabelText('Mensagem'), 'Sim, pode');

    fireEvent.click(screen.getByRole('link', { name: 'Fidelidade' }));

    expect(await screen.findByText('Descartar alterações?')).toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Descartar alterações' }));
    expect(router.push).toHaveBeenCalledWith('/lavacar-bh/my-account/loyalty');
  });

  it('keep_editing_after_a_nav_item_click_keeps_the_typed_answer_and_stays', async () => {
    const user = userEvent.setup();
    renderWithTopbarStatus(
      <>
        <ShellNavLink href="/lavacar-bh/my-account/loyalty">Fidelidade</ShellNavLink>
        <BookingDetailPage booking={infoRequested()} tenantSlug="lavacar-bh" />
      </>,
    );
    await user.type(screen.getByLabelText('Mensagem'), 'Sim, pode');
    fireEvent.click(screen.getByRole('link', { name: 'Fidelidade' }));

    await user.click(await screen.findByRole('button', { name: 'Continuar editando' }));

    await waitFor(() =>
      expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Mensagem')).toHaveValue('Sim, pode');
    expect(router.push).not.toHaveBeenCalled();
  });

  it('keep_editing_after_a_nav_item_click_keeps_an_uploaded_photo_and_stays', async () => {
    const user = userEvent.setup();
    createAttachmentUrlMock.mockResolvedValue({
      signedUrl: 'https://storage.example.com/upload?sig=abc',
      filePath: 'tenants/t1/bookings/b1/a.jpg',
      expiresAt: '2026-06-15T12:00:00.000Z',
    });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 200 }));
    renderWithTopbarStatus(
      <>
        <ShellNavLink href="/lavacar-bh/my-account/loyalty">Fidelidade</ShellNavLink>
        <BookingDetailPage booking={infoRequested()} tenantSlug="lavacar-bh" />
      </>,
    );
    // A photo alone, with no typed text, makes the form dirty.
    await user.upload(
      screen.getByLabelText('photoUploadTitle'),
      new File(['fake-image-content'], 'a.jpg', { type: 'image/jpeg' }),
    );
    expect(await screen.findByText('photoUploaded')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Fidelidade' }));

    await user.click(await screen.findByRole('button', { name: 'Continuar editando' }));

    await waitFor(() =>
      expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('img', { name: 'a.jpg' })).toBeInTheDocument();
    expect(screen.getByText('photoUploaded')).toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('clean_nav_item_click_is_not_intercepted (negative guarantee)', () => {
    renderWithTopbarStatus(
      <>
        <ShellNavLink href="/lavacar-bh/my-account/loyalty">Fidelidade</ShellNavLink>
        <BookingDetailPage booking={infoRequested()} tenantSlug="lavacar-bh" />
      </>,
    );

    expect(fireEvent.click(screen.getByRole('link', { name: 'Fidelidade' }))).toBe(true);
    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
  });

  it('clean_topbar_back_leaves_at_once', async () => {
    const user = userEvent.setup();
    renderInfo();
    expect(screen.getByTestId('probe-back-handler')).toHaveTextContent('handler');

    await user.click(screen.getByTestId('probe-topbar-back'));

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    expect(router.push).toHaveBeenCalledWith('/lavacar-bh/my-account/bookings');
  });

  it('whitespace_only_is_clean', async () => {
    const user = userEvent.setup();
    renderInfo();
    await user.type(screen.getByLabelText('Mensagem'), '   ');

    await user.click(screen.getByTestId('probe-topbar-back'));

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    expect(router.push).toHaveBeenCalled();
  });

  it('keep_editing_keeps_text_and_photos', async () => {
    const user = userEvent.setup();
    renderInfo();
    await user.type(screen.getByLabelText('Mensagem'), 'Sim, pode');
    await user.click(screen.getByTestId('probe-topbar-back'));

    await user.click(screen.getByRole('button', { name: 'Continuar editando' }));

    await waitFor(() =>
      expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Mensagem')).toHaveValue('Sim, pode');
    expect(router.push).not.toHaveBeenCalled();
  });

  it('failed_submit_stays_guarded', async () => {
    submitInfoMock.mockRejectedValue(new Error('network'));
    const user = userEvent.setup();
    renderInfo();
    await user.type(screen.getByLabelText('Mensagem'), 'Sim, pode');
    await user.click(
      within(screen.getByTestId('action-pane-desktop')).getByRole('button', {
        name: 'Enviar resposta',
      }),
    );
    await screen.findByTestId('info-submit-error');

    await user.click(screen.getByTestId('probe-topbar-back'));

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
  });

  it('successful_submit_unguards_and_the_topbar_back_is_a_link_again', async () => {
    submitInfoMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderInfo();
    await user.type(screen.getByLabelText('Mensagem'), 'Sim, pode');
    await user.click(
      within(screen.getByTestId('action-pane-desktop')).getByRole('button', {
        name: 'Enviar resposta',
      }),
    );

    await waitFor(() => expect(screen.getByTestId('probe-back-handler')).toHaveTextContent('none'));
  });

  it('beforeunload_only_while_an_answer_is_held', async () => {
    const user = userEvent.setup();
    renderInfo();
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);

    await user.type(screen.getByLabelText('Mensagem'), 'Sim, pode');
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });

  it('cancelar_solicitacao_link_is_not_guarded', async () => {
    const user = userEvent.setup();
    renderInfo();
    await user.type(screen.getByLabelText('Mensagem'), 'Sim, pode');

    const link = within(screen.getByTestId('action-pane-desktop')).getByRole('link', {
      name: 'Cancelar solicitação',
    });
    const notPrevented = fireEvent.click(link);

    expect(notPrevented).toBe(true);
    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
  });
});
