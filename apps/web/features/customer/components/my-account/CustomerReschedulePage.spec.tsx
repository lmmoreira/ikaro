// @vitest-environment jsdom
import { useEffect } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BookingErrorCode,
  type AvailableSlot,
  type BookingRescheduleOptions,
  type CustomerBookingDetailResponse,
} from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { renderWithIntl } from '@/test-utils';
import {
  CustomerTopbarStatusProvider,
  useCustomerTopbarStatus,
} from '../customer-topbar-status-context';
import { CustomerReschedulePage } from './CustomerReschedulePage';

const rescheduleMock = vi.fn();
vi.mock('@/features/booking/api/customer', () => ({
  rescheduleBookingAsCustomer: (...args: unknown[]) => rescheduleMock(...args),
}));

const pickerMounts = vi.fn();
vi.mock('./ReschedulePicker', () => ({
  ReschedulePicker: ({
    onSelectSlot,
    selectedDate,
  }: {
    onSelectSlot: (slot: AvailableSlot) => void;
    selectedDate: string | null;
  }) => {
    useEffect(() => {
      pickerMounts();
    }, []);
    return (
      <div data-testid="picker" data-date={selectedDate ?? ''}>
        <button
          type="button"
          onClick={() =>
            onSelectSlot({
              startsAt: '2030-06-23T13:00:00.000Z',
              // Appointment 10:00–11:00 local; the 10-minute buffer reserves it until 11:10.
              appointmentEndsAt: '2030-06-23T14:00:00.000Z',
              endsAt: '2030-06-23T14:10:00.000Z',
            })
          }
        >
          pick-slot
        </button>
      </div>
    );
  },
}));

const NEW_START = '2030-06-23T13:00:00.000Z';
const DAY_MS = 24 * 60 * 60 * 1000;
// Only the day is relative to now. The time of day is fixed (15:00 in the tenant's timezone): a
// booking that starts at the wall-clock time prints that time in the summary and collides with
// the clock values the assertions look for whenever the suite runs at that hour.
const daysFromNow = (days: number): string => {
  const date = new Date(Date.now() + days * DAY_MS);
  date.setUTCHours(18, 0, 0, 0);
  return date.toISOString();
};
const tenantDay = (iso: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso));

function topbarProbe(): React.JSX.Element {
  function Probe(): React.JSX.Element {
    const status = useCustomerTopbarStatus();
    return (
      <p data-testid="probe">
        {status?.bookingStatus ?? 'none'}|{status?.backHrefOverride ?? 'none'}|
        {status?.backLabelOverride ?? 'none'}
      </p>
    );
  }
  return <Probe />;
}

function makeReschedule(
  overrides: Partial<BookingRescheduleOptions> = {},
): BookingRescheduleOptions {
  return {
    eligibleUntil: new Date(Date.now() + 48 * 3_600_000).toISOString(),
    serviceIds: ['svc-1'],
    resourceSelections: [],
    durationMinutes: null,
    window: { minAdvanceHours: 0, maxAdvanceDays: 90 },
    keptPicks: [],
    ...overrides,
  };
}

const SCHEDULED_AT = daysFromNow(5);

function makeBooking(
  reschedule: BookingRescheduleOptions,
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
    scheduledAt: SCHEDULED_AT,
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
    reschedule,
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

function renderPage(
  reschedule = makeReschedule(),
  returnTo: string | null = null,
  scheduledAt = SCHEDULED_AT,
) {
  return renderWithIntl(
    <CustomerTopbarStatusProvider>
      {topbarProbe()}
      <CustomerReschedulePage
        booking={makeBooking(reschedule, { scheduledAt })}
        reschedule={reschedule}
        scheduledAt={scheduledAt}
        tenantSlug="lavacar-bh"
        whatsapp="+55 11 99999-0000"
        returnTo={returnTo}
      />
    </CustomerTopbarStatusProvider>,
  );
}

async function pickSlotAndConfirm(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: 'pick-slot' }));
  const confirms = screen.getAllByRole('button', { name: 'Confirmar novo horário' });
  await userEvent.click(confirms[0]!);
}

function rejectWith(code: string | undefined, status = 409): void {
  rescheduleMock.mockRejectedValueOnce(new ApiError(status, 'failure', code ? { code } : {}));
}

describe('CustomerReschedulePage', () => {
  beforeEach(() => {
    rescheduleMock.mockReset();
    pickerMounts.mockClear();
  });

  it('shows the current booking and keeps confirming disabled until a slot is chosen', () => {
    renderPage();

    expect(screen.getByRole('heading', { name: 'Reagendar agendamento' })).toBeInTheDocument();
    expect(screen.getByText('Lavagem Completa')).toBeInTheDocument();
    expect(screen.getByTestId('picker')).toHaveAttribute('data-date', tenantDay(SCHEDULED_AT));
    for (const button of screen.getAllByRole('button', { name: 'Confirmar novo horário' })) {
      expect(button).toBeDisabled();
    }
  });

  it('preselects no day when the booking is beyond the date strip, so no slot list opens', () => {
    renderPage(makeReschedule(), null, daysFromNow(30));

    expect(screen.getByTestId('picker')).toHaveAttribute('data-date', '');
  });

  it('preselects no day when the booking is beyond the effective maximum advance', () => {
    renderPage(
      makeReschedule({ window: { minAdvanceHours: 0, maxAdvanceDays: 3 } }),
      null,
      daysFromNow(5),
    );

    expect(screen.getByTestId('picker')).toHaveAttribute('data-date', '');
  });

  it('lists the kept picks read-only when the booking has any', () => {
    renderPage(
      makeReschedule({
        keptPicks: [
          {
            serviceName: 'Massagem',
            legName: null,
            legIndex: null,
            resourceType: 'STAFF',
            requirementId: null,
            requirementLabel: null,
            resourceName: 'Renata Souza',
          },
        ],
      }),
    );

    expect(screen.getByTestId('reschedule-kept-picks')).toHaveTextContent('Renata Souza');
  });

  describe('kept pick titles (TD72)', () => {
    const keptPick = (serviceName: string) => ({
      serviceName,
      legName: null,
      legIndex: null,
      resourceType: 'EQUIPMENT' as const,
      requirementId: '30000000-0000-4000-8000-000000000001',
      requirementLabel: 'Kit de iluminação',
      resourceName: 'Kit LED painel',
    });

    it('names the pick by its label alone when the booking is one flat service', () => {
      renderPage(makeReschedule({ serviceIds: ['svc-1'], keptPicks: [keptPick('Ensaio')] }));

      const picks = screen.getByTestId('reschedule-kept-picks');
      expect(picks).toHaveTextContent('Equipamento · Kit de iluminação');
      expect(picks).not.toHaveTextContent('Ensaio');
    });

    it('keeps the service name in front of the pick when the booking holds several services', () => {
      renderPage(
        makeReschedule({ serviceIds: ['svc-1', 'svc-2'], keptPicks: [keptPick('Ensaio')] }),
      );

      expect(screen.getByTestId('reschedule-kept-picks')).toHaveTextContent(
        'Ensaio · Equipamento · Kit de iluminação',
      );
    });
  });

  it('syncs the booking status and the back link to the shared topbar', () => {
    renderPage(makeReschedule(), '/lavacar-bh/my-account/loyalty');

    expect(screen.getByTestId('probe')).toHaveTextContent(
      'APPROVED|/lavacar-bh/my-account/bookings/b1?returnTo=%2Flavacar-bh%2Fmy-account%2Floyalty|Agendamento',
    );
  });

  it('clears the status, the back link and its label when the page unmounts', () => {
    const view = renderPage();
    expect(screen.getByTestId('probe')).toHaveTextContent(
      'APPROVED|/lavacar-bh/my-account/bookings/b1|Agendamento',
    );

    view.rerender(<CustomerTopbarStatusProvider>{topbarProbe()}</CustomerTopbarStatusProvider>);

    expect(screen.getByTestId('probe')).toHaveTextContent('none|none|none');
  });

  it('keeps the status while the back link follows a changed returnTo', () => {
    const reschedule = makeReschedule();
    const view = renderPage(reschedule, null);
    const page = (returnTo: string | null) => (
      <CustomerTopbarStatusProvider>
        {topbarProbe()}
        <CustomerReschedulePage
          booking={makeBooking(reschedule, { scheduledAt: SCHEDULED_AT })}
          reschedule={reschedule}
          scheduledAt={SCHEDULED_AT}
          tenantSlug="lavacar-bh"
          whatsapp="+55 11 99999-0000"
          returnTo={returnTo}
        />
      </CustomerTopbarStatusProvider>
    );

    view.rerender(page('/lavacar-bh/my-account/loyalty'));

    expect(screen.getByTestId('probe')).toHaveTextContent(
      'APPROVED|/lavacar-bh/my-account/bookings/b1?returnTo=%2Flavacar-bh%2Fmy-account%2Floyalty|Agendamento',
    );
  });

  it('shows the De/Para summary once a slot is chosen, then reschedules with scheduledAt only', async () => {
    rescheduleMock.mockResolvedValueOnce(undefined);
    renderPage();

    await pickSlotAndConfirm();

    expect(rescheduleMock).toHaveBeenCalledWith('b1', NEW_START);
    expect(await screen.findByTestId('reschedule-success')).toHaveTextContent(
      'Agendamento reagendado!',
    );
  });

  it('shows the summary of what will change after picking a slot', async () => {
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'pick-slot' }));

    expect(screen.getAllByTestId('reschedule-change-summary')[0]).toHaveTextContent(/De: /);
    expect(screen.getAllByTestId('reschedule-change-summary')[0]).toHaveTextContent(/Para: /);
  });

  it('shows the appointment end in the change summary, never the buffer-inclusive end', async () => {
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'pick-slot' }));

    const summary = screen.getAllByTestId('reschedule-change-summary')[0];
    expect(summary).toHaveTextContent('11:00');
    expect(summary).not.toHaveTextContent('11:10');
  });

  it('shows the appointment end on the success screen, never the buffer-inclusive end', async () => {
    rescheduleMock.mockResolvedValueOnce(undefined);
    renderPage();

    await pickSlotAndConfirm();

    await screen.findByTestId('reschedule-success');
    const when = screen.getByTestId('reschedule-fact-when');
    expect(when).toHaveTextContent('11:00');
    expect(when).not.toHaveTextContent('11:10');
  });

  it('a lost race shows the catalogue message, clears the slot and reloads the list', async () => {
    rejectWith(BookingErrorCode.SLOT_UNAVAILABLE);
    renderPage();
    const mountsBefore = pickerMounts.mock.calls.length;

    await pickSlotAndConfirm();

    const alert = await within(screen.getByTestId('action-pane-desktop')).findByRole('alert');
    expect(alert).toHaveTextContent('O horário solicitado não está mais disponível.');
    expect(alert).toHaveTextContent('Seu agendamento continua no horário original.');
    expect(screen.getAllByRole('button', { name: 'Confirmar novo horário' })[0]).toBeDisabled();
    await waitFor(() => expect(pickerMounts.mock.calls.length).toBeGreaterThan(mountsBefore));
  });

  it.each([
    [BookingErrorCode.SLOT_CLOSED, 'O negócio está fechado no horário solicitado.'],
    [
      BookingErrorCode.OUTSIDE_BUSINESS_HOURS,
      'O horário solicitado está fora do horário de funcionamento.',
    ],
  ])(
    '%s shows the catalogue message, clears the slot and reloads the list',
    async (code, message) => {
      rejectWith(code);
      renderPage();
      const mountsBefore = pickerMounts.mock.calls.length;

      await pickSlotAndConfirm();

      const alert = await within(screen.getByTestId('action-pane-desktop')).findByRole('alert');
      expect(alert).toHaveTextContent(message);
      expect(alert).toHaveTextContent('Seu agendamento continua no horário original.');
      expect(screen.getAllByRole('button', { name: 'Confirmar novo horário' })[0]).toBeDisabled();
      await waitFor(() => expect(pickerMounts.mock.calls.length).toBeGreaterThan(mountsBefore));
    },
  );

  it.each([BookingErrorCode.BUNDLE_PARTIALLY_UNAVAILABLE, BookingErrorCode.LEG_UNAVAILABLE])(
    '%s says nothing was changed and reloads the list',
    async (code) => {
      rejectWith(code);
      renderPage();
      const mountsBefore = pickerMounts.mock.calls.length;

      await pickSlotAndConfirm();

      expect(
        await within(screen.getByTestId('action-pane-desktop')).findByRole('alert'),
      ).toHaveTextContent('Nada foi alterado');
      await waitFor(() => expect(pickerMounts.mock.calls.length).toBeGreaterThan(mountsBefore));
    },
  );

  it.each([
    [BookingErrorCode.TOO_SOON, 'Esse horário exige mais antecedência.'],
    [BookingErrorCode.TOO_FAR_AHEAD, 'Esse horário está além do prazo máximo de agendamento.'],
    [BookingErrorCode.SCHEDULED_IN_PAST, 'O novo horário deve ser no futuro.'],
  ])('%s shows its catalogue message and reloads the list', async (code, message) => {
    rejectWith(code, 422);
    renderPage();
    const mountsBefore = pickerMounts.mock.calls.length;

    await pickSlotAndConfirm();

    expect(
      await within(screen.getByTestId('action-pane-desktop')).findByRole('alert'),
    ).toHaveTextContent(message);
    expect(screen.getAllByRole('button', { name: 'Confirmar novo horário' })[0]).toBeDisabled();
    await waitFor(() => expect(pickerMounts.mock.calls.length).toBeGreaterThan(mountsBefore));
  });

  it('an expired window answered by the server shows the deadline screen', async () => {
    rejectWith(BookingErrorCode.RESCHEDULE_WINDOW_EXPIRED, 422);
    renderPage();

    await pickSlotAndConfirm();

    expect(await screen.findByTestId('reschedule-window-error')).toHaveTextContent(
      'Reagendamento fora do prazo',
    );
    expect(screen.queryByTestId('picker')).not.toBeInTheDocument();
  });

  it('a generic failure keeps the chosen slot so confirming again retries', async () => {
    rejectWith(undefined, 500);
    renderPage();
    const mountsBefore = pickerMounts.mock.calls.length;

    await pickSlotAndConfirm();

    expect(
      await within(screen.getByTestId('action-pane-desktop')).findByRole('alert'),
    ).toHaveTextContent('Não foi possível reagendar.');
    expect(screen.getAllByRole('button', { name: 'Confirmar novo horário' })[0]).toBeEnabled();
    expect(pickerMounts.mock.calls).toHaveLength(mountsBefore);
  });

  it('opened past the deadline it shows the deadline screen without the slot picker', () => {
    renderPage(makeReschedule({ eligibleUntil: new Date(Date.now() - 3_600_000).toISOString() }));

    expect(screen.getByTestId('reschedule-window-error')).toBeInTheDocument();
    expect(screen.queryByTestId('picker')).not.toBeInTheDocument();
  });
});
