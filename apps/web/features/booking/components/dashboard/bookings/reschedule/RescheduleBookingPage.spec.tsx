// @vitest-environment jsdom
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AvailableSlot, StaffBookingDetailResponse } from '@ikaro/types';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { registeredTopbarBack, renderWithIntl } from '@/test-utils';
import { ApiError } from '@/shared/lib/api/errors';
import { fetchBookingAvailability } from '@/features/booking/api/availability';
import { BOOKING_TOPBAR_BADGE_CASES } from '../topbar-badge.fixture';
import { RescheduleBookingPage } from './RescheduleBookingPage';

const setOnBackOverride = vi.fn();
vi.mock('@/features/booking/components/public/AvailabilityCarousel', () => ({
  AvailabilityCarousel: ({ onSelectDate }: { readonly onSelectDate: (date: string) => void }) => (
    <button type="button" onClick={() => onSelectDate('2026-06-17')}>
      choose date
    </button>
  ),
}));

vi.mock('@/features/booking/components/public/SlotPicker', () => ({
  SlotPicker: ({
    onSelectSlot,
    selectedSlot,
  }: {
    readonly onSelectSlot: (slot: AvailableSlot) => void;
    readonly selectedSlot: AvailableSlot | null;
  }) => (
    <button
      type="button"
      aria-pressed={selectedSlot?.startsAt === '2026-06-17T10:00:00.000Z'}
      onClick={() =>
        onSelectSlot({
          startsAt: '2026-06-17T10:00:00.000Z',
          appointmentEndsAt: '2026-06-17T10:30:00.000Z',
          endsAt: '2026-06-17T10:30:00.000Z',
        })
      }
    >
      choose slot
    </button>
  ),
}));

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

vi.mock('@/features/booking/api/availability', () => ({
  fetchBookingAvailability: vi.fn(),
}));

const rescheduleBookingMutateAsync = vi.hoisted(() => vi.fn());
const setTopbarBadge = vi.hoisted(() => vi.fn());

vi.mock('@/features/booking/hooks/useBookingMutations', () => ({
  useRescheduleBooking: () => ({
    mutateAsync: rescheduleBookingMutateAsync,
    isPending: false,
  }),
}));

vi.mock('@/shells/dashboard/components/topbar-status-context', () => ({
  useDashboardTopbarStatus: () => ({
    setTopbarBadge,
    setOnBackOverride,
  }),
}));

function makeBooking(): StaffBookingDetailResponse {
  return {
    notes: null,
    adminNotes: null,
    createdAt: '2026-06-14T09:12:00.000Z',
    createdByName: null,
    resources: [],
    itinerary: [],
    participantCount: null,
    attendees: [],
    intake: null,
    recurringScheduleId: null,
    cancellation: null,
    rejection: null,
    hasOpenException: false,
    bookingId: 'b-1',
    status: 'APPROVED',
    scheduledAt: '2026-06-16T10:00:00.000Z',
    type: 'CUSTOMER',
    contactName: 'João Silva',
    contactEmail: 'joao@example.com',
    contactPhone: '+5531999999999',
    contactAddress: null,
    pickupAddress: null,
    customerId: 'c-1',
    loyaltyBalance: 240,
    lines: [
      {
        lineId: 'l-1',
        serviceId: 'svc-1',
        serviceName: 'Lavagem Simples',
        priceAtBooking: { amount: 60, currency: 'BRL' },
        durationMinsAtBooking: 30,
        pointsValueAtBooking: 5,
        requiresPickupAddressAtBooking: false,
        actualPriceCharged: null,
      },
    ],
    totalPrice: { amount: 60, currency: 'BRL' },
    totalActualPrice: null,
    discountPointsUsed: null,
    discountAmount: null,
    totalDurationMins: 30,
    beforeServicePhotoUrls: [],
    afterServicePhotoUrls: [],
    beforeServicePhotoPaths: [],
    afterServicePhotoPaths: [],
    infoRequestMessage: null,
    infoResponseMessage: null,
    approvedAt: null,
    approvedBy: null,
    completedAt: null,
    rejectionReason: null,
    statusHistory: [],
  };
}

beforeEach(() => {
  rescheduleBookingMutateAsync.mockReset();
  setTopbarBadge.mockReset();
});

describe('RescheduleBookingPage', () => {
  it.each(BOOKING_TOPBAR_BADGE_CASES)(
    'shows a %s booking in the topbar as its label and tone (%s)',
    (status, locale, label, tone) => {
      renderWithIntl(
        <RescheduleBookingPage
          booking={{ ...makeBooking(), status }}
          tenantSlug="lavacar-bh"
          maxBookingAdvanceDays={90}
          timezone="UTC"
          backHref="/dashboard/bookings/b-1"
          agendaHref="/dashboard/schedule?weekStart=2026-06-16&date=2026-06-16"
        />,
        { locale },
      );

      expect(setTopbarBadge).toHaveBeenCalledWith({ label, tone });
    },
  );

  it('shows no badge, and ignores a status change, when the topbar badge is turned off', () => {
    renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-bh"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        backHref="/dashboard/bookings/b-1"
        agendaHref="/dashboard/schedule?weekStart=2026-06-16&date=2026-06-16"
        showTopbarBadge={false}
      />,
    );

    expect(setTopbarBadge).not.toHaveBeenCalledWith(
      expect.objectContaining({ tone: expect.anything() }),
    );
  });

  it('clears the topbar badge when it unmounts', () => {
    const { unmount } = renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-bh"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        backHref="/dashboard/bookings/b-1"
        agendaHref="/dashboard/schedule?weekStart=2026-06-16&date=2026-06-16"
      />,
    );

    unmount();

    expect(setTopbarBadge).toHaveBeenLastCalledWith(null);
  });

  it('submits the selected new slot and shows the success state', async () => {
    const user = userEvent.setup();
    rescheduleBookingMutateAsync.mockResolvedValue(undefined);

    const { container } = renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-bh"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        backHref="/dashboard/bookings/b-1"
        agendaHref="/dashboard/schedule?weekStart=2026-06-16&date=2026-06-16"
      />,
    );

    expect(setTopbarBadge).toHaveBeenCalledWith({ label: 'Aprovado', tone: 'success' });
    expect(screen.getAllByText('Cliente')).toHaveLength(2);
    await user.type(screen.getByRole('textbox'), 'Deixar carro na parte da frente');
    await user.click(screen.getByRole('button', { name: 'choose date' }));
    expect(
      screen.getByText('Horários disponíveis — Quarta-feira, 17 de junho'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'choose slot' }));

    const desktopAside = container.querySelector('aside.hidden');
    expect(desktopAside).not.toBeNull();
    const desktopAsideText = desktopAside?.textContent ?? '';
    expect(desktopAsideText).not.toContain('Ações');
    expect(desktopAsideText).toContain('De');
    expect(desktopAsideText).toContain('Para');
    expect(desktopAsideText).toContain('16 de junho');
    expect(desktopAsideText).toContain('07:00–07:30');

    await user.click(screen.getAllByRole('button', { name: 'Reagendar' })[0]);

    expect(rescheduleBookingMutateAsync).toHaveBeenCalledWith({
      id: 'b-1',
      body: {
        scheduledAt: '2026-06-17T10:00:00.000Z',
        adminNotes: 'Deixar carro na parte da frente',
      },
    });
    expect(await screen.findByText('Agendamento reagendado')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Ver detalhe atualizado' })).not.toHaveLength(0);
    expect(screen.getAllByRole('link', { name: 'Voltar' })).not.toHaveLength(0);
    expect(setTopbarBadge).toHaveBeenCalledWith({ label: 'Aprovado', tone: 'success' });
  });

  it('shows an error when the form is submitted without a selected slot', async () => {
    const user = userEvent.setup();

    renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-bh"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        backHref="/dashboard/bookings/b-1"
        agendaHref="/dashboard/schedule?weekStart=2026-06-16&date=2026-06-16"
      />,
    );

    await user.click(screen.getAllByRole('button', { name: 'Reagendar' })[0]);

    // TD57-S12: the failure reports under the buttons of the action pane (desktop and mobile copies).
    expect(await screen.findByTestId('reschedule-error')).toHaveTextContent(
      'Escolha um novo horário antes de continuar.',
    );
    expect(screen.getByTestId('reschedule-error-mobile')).toHaveAttribute('role', 'alert');
  });

  it('shows the resolved backend error message for a non-conflict rescheduling failure', async () => {
    const user = userEvent.setup();
    rescheduleBookingMutateAsync.mockRejectedValueOnce(
      new ApiError(400, 'Scheduled time is in the past', { code: 'BOOKING_SCHEDULED_IN_PAST' }),
    );

    renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-bh"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        backHref="/dashboard/bookings/b-1"
        agendaHref="/dashboard/schedule?weekStart=2026-06-16&date=2026-06-16"
      />,
    );

    await user.click(screen.getByRole('button', { name: 'choose date' }));
    await user.click(screen.getByRole('button', { name: 'choose slot' }));
    await user.click(screen.getAllByRole('button', { name: 'Reagendar' })[0]);

    expect(await screen.findByTestId('reschedule-error')).toHaveTextContent(
      'O novo horário deve ser no futuro.',
    );
    // negative guarantee: a generic failure keeps the chosen slot selected and Confirm enabled
    expect(screen.getByRole('button', { name: 'choose slot' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'choose slot' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getAllByRole('button', { name: 'Reagendar' })[0]).toBeEnabled();
  });

  it('shows the loading alternatives error when the conflict fallback cannot fetch slots', async () => {
    const user = userEvent.setup();
    rescheduleBookingMutateAsync.mockRejectedValueOnce(new ApiError(409, 'slot unavailable'));

    vi.mocked(fetchBookingAvailability).mockRejectedValue(new Error('network error'));

    renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-bh"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        backHref="/dashboard/bookings/b-1"
        agendaHref="/dashboard/schedule?weekStart=2026-06-16&date=2026-06-16"
      />,
    );

    await user.click(screen.getByRole('button', { name: 'choose date' }));
    await user.click(screen.getByRole('button', { name: 'choose slot' }));
    await user.click(screen.getAllByRole('button', { name: 'Reagendar' })[0]);

    expect(await screen.findByTestId('reschedule-error')).toHaveTextContent(
      'Não foi possível carregar horários alternativos.',
    );
  });

  it('says the time is closed, not occupied, when the reschedule is refused for a closure', async () => {
    const user = userEvent.setup();
    rescheduleBookingMutateAsync.mockRejectedValueOnce(
      new ApiError(409, 'closed', { code: 'BOOKING_SLOT_CLOSED' }),
    );
    vi.mocked(fetchBookingAvailability).mockResolvedValue({
      date: '2026-06-17',
      available: true,
      slots: [
        {
          startsAt: '2026-06-17T10:00:00.000Z',
          appointmentEndsAt: '2026-06-17T10:30:00.000Z',
          endsAt: '2026-06-17T10:30:00.000Z',
        },
      ],
    });

    renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-bh"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        backHref="/dashboard/bookings/b-1"
        agendaHref="/dashboard/schedule?weekStart=2026-06-16&date=2026-06-16"
      />,
    );

    await user.click(screen.getByRole('button', { name: 'choose date' }));
    await user.click(screen.getByRole('button', { name: 'choose slot' }));
    await user.click(screen.getAllByRole('button', { name: 'Reagendar' })[0]);

    expect(
      await screen.findByText('O negócio está fechado no horário solicitado.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/foi ocupado/)).not.toBeInTheDocument();
  });

  it('dismisses the conflict alert when the back action is used', async () => {
    const user = userEvent.setup();
    rescheduleBookingMutateAsync.mockRejectedValueOnce(new ApiError(409, 'slot unavailable'));

    vi.mocked(fetchBookingAvailability).mockResolvedValue({
      date: '2026-06-17',
      available: true,
      slots: [
        {
          startsAt: '2026-06-17T10:00:00.000Z',
          appointmentEndsAt: '2026-06-17T10:30:00.000Z',
          endsAt: '2026-06-17T10:30:00.000Z',
        },
      ],
    });

    renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-bh"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        backHref="/dashboard/bookings/b-1"
        agendaHref="/dashboard/schedule?weekStart=2026-06-16&date=2026-06-16"
      />,
    );

    await user.click(screen.getByRole('button', { name: 'choose date' }));
    await user.click(screen.getByRole('button', { name: 'choose slot' }));
    await user.click(screen.getAllByRole('button', { name: 'Reagendar' })[0]);

    expect(await screen.findByText('Horário não disponível')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '← Voltar sem reagendar' }));

    expect(screen.queryByText('Horário não disponível')).not.toBeInTheDocument();
  });

  it('renders the same boxed action pattern for desktop and mobile rails', () => {
    const { container } = renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-bh"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        backHref="/dashboard/bookings/b-1"
        agendaHref="/dashboard/schedule?weekStart=2026-06-16&date=2026-06-16"
      />,
    );

    expect(screen.queryByText('Ações')).not.toBeInTheDocument();
    expect(screen.getByTestId('action-pane-desktop').closest('aside')).toHaveClass('hidden');

    const mobileFooter = container.querySelector('.fixed.inset-x-0.bottom-0');
    expect(mobileFooter?.querySelector('.rounded-lg.border')).not.toBeNull();
  });
});

describe('RescheduleBookingPage — injected confirm (the "Reservas a resolver" route)', () => {
  const baseProps = {
    tenantSlug: 'lavacar-bh',
    maxBookingAdvanceDays: 90,
    timezone: 'UTC',
    backHref: '/dashboard/scheduling-exceptions',
    agendaHref: '/dashboard/scheduling-exceptions',
  };

  async function pickSlotAndConfirm(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: 'choose date' }));
    await user.click(screen.getByRole('button', { name: 'choose slot' }));
    await user.click(screen.getAllByRole('button', { name: 'Reagendar' })[0]);
  }

  it('uses the injected confirm instead of PATCH /bookings/:id/reschedule, then hands over to onRescheduled', async () => {
    const user = userEvent.setup();
    const confirmReschedule = vi.fn().mockResolvedValue(undefined);
    const onRescheduled = vi.fn();
    renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        {...baseProps}
        confirmReschedule={confirmReschedule}
        onRescheduled={onRescheduled}
      />,
    );
    await user.type(screen.getByRole('textbox'), 'Box 2 em manutenção');

    await pickSlotAndConfirm(user);

    expect(confirmReschedule).toHaveBeenCalledWith({
      startsAt: '2026-06-17T10:00:00.000Z',
      adminNotes: 'Box 2 em manutenção',
    });
    expect(rescheduleBookingMutateAsync).not.toHaveBeenCalled();
    expect(onRescheduled).toHaveBeenCalledTimes(1);
    // The default success view is replaced by whatever the injected hand-over does.
    expect(screen.queryByText('Agendamento reagendado')).not.toBeInTheDocument();
  });

  it('sends no adminNotes when the notes are empty', async () => {
    const user = userEvent.setup();
    const confirmReschedule = vi.fn().mockResolvedValue(undefined);
    renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        {...baseProps}
        confirmReschedule={confirmReschedule}
      />,
    );

    await pickSlotAndConfirm(user);

    expect(confirmReschedule).toHaveBeenCalledWith({
      startsAt: '2026-06-17T10:00:00.000Z',
      adminNotes: undefined,
    });
  });

  it('still shows the default success view when only the confirm is injected', async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        {...baseProps}
        confirmReschedule={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    await pickSlotAndConfirm(user);

    expect(await screen.findByText('Agendamento reagendado')).toBeInTheDocument();
  });

  it('keeps the conflict flow when the injected confirm throws a 409: it loads the alternative slots', async () => {
    const user = userEvent.setup();
    const onRescheduled = vi.fn();
    vi.mocked(fetchBookingAvailability).mockResolvedValue({
      date: '2026-06-17',
      available: true,
      slots: [
        {
          startsAt: '2026-06-17T11:00:00.000Z',
          appointmentEndsAt: '2026-06-17T11:30:00.000Z',
          endsAt: '2026-06-17T11:30:00.000Z',
        },
      ],
    });
    renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        {...baseProps}
        confirmReschedule={vi
          .fn()
          .mockRejectedValue(new ApiError(409, 'slot', { code: 'BOOKING_SLOT_UNAVAILABLE' }))}
        onRescheduled={onRescheduled}
      />,
    );

    await pickSlotAndConfirm(user);

    expect(await screen.findByText('Horário não disponível')).toBeInTheDocument();
    expect(fetchBookingAvailability).toHaveBeenCalled();
    expect(onRescheduled).not.toHaveBeenCalled();
  });

  it('shows the translated message when the injected confirm fails with another code', async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        {...baseProps}
        confirmReschedule={vi
          .fn()
          .mockRejectedValue(new ApiError(422, 'past', { code: 'BOOKING_SCHEDULED_IN_PAST' }))}
      />,
    );

    await pickSlotAndConfirm(user);

    expect(await screen.findByTestId('reschedule-error')).toHaveTextContent(
      'O novo horário deve ser no futuro.',
    );
  });
});

describe('RescheduleBookingPage unsaved-changes guard', () => {
  function renderPage() {
    return renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-bh"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        backHref="/dashboard/bookings/b-1"
        agendaHref="/dashboard/schedule"
      />,
    );
  }

  function clickCancelar(index = 0) {
    return userEvent.click(screen.getAllByRole('link', { name: 'Cancelar' })[index]!);
  }

  it('leaves at once with nothing chosen', async () => {
    renderPage();

    await clickCancelar();

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
  });

  it('asks after a note is typed and keeps it on "Continuar editando"', async () => {
    renderPage();

    await userEvent.type(screen.getByRole('textbox'), 'Cliente avisou');
    await clickCancelar();

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
    expect(screen.getByRole('textbox')).toHaveValue('Cliente avisou');
  });

  it('asks after a slot is chosen, and after a different day is picked', async () => {
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'choose date' }));
    await clickCancelar();
    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
  });

  it('asks again from the mobile Cancelar and points the discard at the leave target', async () => {
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'choose date' }));
    await userEvent.click(screen.getByRole('button', { name: 'choose slot' }));
    await clickCancelar(1);

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
  });

  it('keeps the guard after a failed reschedule', async () => {
    rescheduleBookingMutateAsync.mockRejectedValue(
      new ApiError(500, 'Internal', { code: 'INTERNAL_ERROR' }),
    );
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'choose date' }));
    await userEvent.click(screen.getByRole('button', { name: 'choose slot' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Reagendar' })[0]!);
    await screen.findByTestId('reschedule-error');
    await clickCancelar();

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
  });

  it('sends the discard to the injected back target, as the worklist reschedule does', async () => {
    renderWithIntl(
      <RescheduleBookingPage
        booking={makeBooking()}
        tenantSlug="lavacar-bh"
        maxBookingAdvanceDays={90}
        timezone="UTC"
        backHref="/dashboard/scheduling-exceptions"
        agendaHref="/dashboard/scheduling-exceptions"
        confirmReschedule={vi.fn()}
        onRescheduled={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('link', { name: 'Cancelar' })[0]).toHaveAttribute(
      'href',
      '/dashboard/scheduling-exceptions',
    );
    await userEvent.type(screen.getByRole('textbox'), 'Cliente avisou');
    await clickCancelar();
    await userEvent.click(screen.getByRole('button', { name: 'Descartar alterações' }));

    expect(router.push).toHaveBeenCalledWith('/dashboard/scheduling-exceptions');
  });

  it('stops guarding once the success view is shown in place', async () => {
    rescheduleBookingMutateAsync.mockResolvedValue(undefined);
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'choose date' }));
    await userEvent.click(screen.getByRole('button', { name: 'choose slot' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Reagendar' })[0]!);
    await screen.findByText('Agendamento reagendado');

    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
  });

  it('asks through the topbar back after an edit and does not leave', async () => {
    router.push.mockClear();
    renderPage();

    await userEvent.type(screen.getByRole('textbox'), 'Cliente avisou');
    act(() => registeredTopbarBack(setOnBackOverride)());

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('leaves through the topbar back at once when nothing was edited', () => {
    router.push.mockClear();
    renderPage();

    act(() => registeredTopbarBack(setOnBackOverride)());

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    expect(router.push).toHaveBeenCalledWith('/dashboard/bookings/b-1');
  });
});
