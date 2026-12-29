// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  StaffBookingListResponse,
  ScheduleClosureListResponse,
  ScheduleOpeningListResponse,
  ScheduleClosure,
  ScheduleOpening,
  StaffBookingCardResponse,
  TenantBusinessHours,
} from '@ikaro/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderWithIntl as renderBase } from '@/test-utils';
import { SCHEDULE_BOOKING_TIMELINE_CLASSES } from '@/features/booking/model/booking-status';
import { SchedulePage } from './SchedulePage';

const scheduleHooks = vi.hoisted(() => ({
  useScheduleClosures: vi.fn(),
  useScheduleOpenings: vi.fn(),
  useWeekBookings: vi.fn(),
  useCreateClosure: vi.fn(),
  useCreateOpening: vi.fn(),
  useRemoveClosure: vi.fn(),
  useRemoveOpening: vi.fn(),
  useScheduleDayGrid: vi.fn(),
  useScheduleWeekDayGrid: vi.fn(),
}));

vi.mock('@/features/booking/schedule/useSchedule', () => scheduleHooks);

// SchedulePage retries its failed queries through the QueryClient (the data hooks themselves are mocked).
function renderWithIntl(ui: React.ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderBase(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

const tenantProvider = vi.hoisted(() => ({ useTenant: vi.fn() }));

vi.mock('@/providers/tenant-provider', () => tenantProvider);

const resourcesHooks = vi.hoisted(() => ({ useResources: vi.fn() }));

vi.mock('@/features/booking/hooks/useResources', () => resourcesHooks);

vi.mock('@/features/booking/components/dashboard/bookings/sheets/BookingActionSheetShell', () => ({
  BookingActionSheetShell: ({
    open,
    children,
    onClose,
    onSubmit,
    cancelLabel,
    submitLabel,
    title,
    description,
    error,
  }: {
    readonly open: boolean;
    readonly children: React.ReactNode;
    readonly onClose: () => void;
    readonly onSubmit: (event: React.FormEvent<HTMLFormElement>) => void | Promise<void>;
    readonly cancelLabel: string;
    readonly submitLabel: string;
    readonly title: React.ReactNode;
    readonly description: React.ReactNode;
    readonly error: string | null;
  }) =>
    // The real shell renders nothing while it is closed.
    open ? (
      <form onSubmit={onSubmit}>
        <h2>{title}</h2>
        <p>{description}</p>
        {children}
        {error ? <p>{error}</p> : null}
        <button type="button" onClick={onClose}>
          {cancelLabel}
        </button>
        <button type="submit">{submitLabel}</button>
      </form>
    ) : null,
}));

function getHiddenSelects(container: HTMLElement): HTMLSelectElement[] {
  return Array.from(container.querySelectorAll('select')) as HTMLSelectElement[];
}

function emptyClosures(): ScheduleClosureListResponse {
  return { items: [] };
}

function emptyOpenings(): ScheduleOpeningListResponse {
  return { items: [] };
}

function openingsWith(items: ScheduleOpening[]): ScheduleOpeningListResponse {
  return { items };
}

function closuresWith(items: ScheduleClosure[]): ScheduleClosureListResponse {
  return { items };
}

function emptyBookings(): StaffBookingListResponse {
  return { items: [], total: 0, page: 1, limit: 25 };
}

function makeBookingCard(
  overrides: Partial<StaffBookingCardResponse> = {},
): StaffBookingCardResponse {
  return {
    hasOpenException: false,
    bookingId: '019f0ea9-eda7-7dad-9f4e-9f33f9fa5f44',
    status: 'APPROVED',
    scheduledAt: '2026-06-30T00:00:00.000Z',
    contactName: 'Alice',
    serviceNames: ['Lavagem completa'],
    totalPrice: { amount: 100, currency: 'BRL' },
    totalDurationMins: 60,
    isCustomer: false,
    assignedResources: [],
    ...overrides,
  };
}

function makeBusinessHours(open: boolean): TenantBusinessHours {
  return {
    timezone: 'America/Sao_Paulo',
    monday: open ? { open: '09:00', close: '18:00' } : null,
    tuesday: null,
    wednesday: null,
    thursday: null,
    friday: null,
    saturday: null,
    sunday: null,
  };
}

function mockMatchMedia(matches: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mockMatchMedia(false);
  scheduleHooks.useScheduleClosures.mockReturnValue({ data: emptyClosures() });
  scheduleHooks.useScheduleOpenings.mockReturnValue({ data: emptyOpenings() });
  scheduleHooks.useWeekBookings.mockReturnValue({ data: emptyBookings() });
  scheduleHooks.useCreateClosure.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue({}) });
  scheduleHooks.useCreateOpening.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue({}) });
  scheduleHooks.useRemoveClosure.mockReturnValue({
    mutateAsync: vi.fn().mockResolvedValue(undefined),
  });
  scheduleHooks.useRemoveOpening.mockReturnValue({
    mutateAsync: vi.fn().mockResolvedValue(undefined),
  });
  scheduleHooks.useScheduleDayGrid.mockReturnValue({
    isLoading: false,
    isError: false,
    data: { date: '2026-08-17', columns: [] },
  });
  scheduleHooks.useScheduleWeekDayGrid.mockReturnValue({
    data: [],
    isError: false,
    error: undefined,
  });
  tenantProvider.useTenant.mockReturnValue({
    tenantId: 't-1',
    tenantSlug: 'lavacar-bh',
    role: 'STAFF',
  });
  resourcesHooks.useResources.mockReturnValue({ data: { items: [] } });
});

describe('SchedulePage', () => {
  it('opens the closure sheet for a regular open day', async () => {
    const user = userEvent.setup();

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-07-06"
        weekStartKey="2026-07-06"
        slotGranularityMinutes={30}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Bloquear período' }));

    expect(screen.getByRole('button', { name: 'Bloquear' })).toBeInTheDocument();
  });

  it('opens the special opening sheet for a closed day', async () => {
    const user = userEvent.setup();

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(false)}
        todayKey="2026-07-06"
        weekStartKey="2026-07-06"
        slotGranularityMinutes={30}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Abrir dia especial' }));

    expect(screen.getByRole('button', { name: 'Abrir dia' })).toBeInTheDocument();
  });

  it('pins the week and filter strip on the app-surface token, not a hex', async () => {
    mockMatchMedia(true);

    const { container } = renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-07-06"
        weekStartKey="2026-07-06"
        slotGranularityMinutes={30}
      />,
    );

    await screen.findByTestId('schedule-week-view');
    expect(container.querySelector('div.sticky.z-30')).toHaveClass('bg-surface-app');
  });

  it('renders the week grid on desktop browsers', async () => {
    mockMatchMedia(true);

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-07-06"
        weekStartKey="2026-07-06"
        slotGranularityMinutes={30}
      />,
    );

    expect(await screen.findByTestId('schedule-week-view')).toBeInTheDocument();
    expect(screen.queryByTestId('schedule-mobile-view')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('schedule-week-day-card')).toHaveLength(7);

    const user = userEvent.setup();

    await user.click(screen.getByRole('combobox', { name: 'Visualização' }));
    await user.click(screen.getByRole('option', { name: 'Dia' }));

    expect(screen.getByTestId('schedule-mobile-view')).toBeInTheDocument();
    expect(screen.queryByTestId('schedule-week-view')).not.toBeInTheDocument();
  });

  it('restores the last selected visual mode from browser storage', async () => {
    mockMatchMedia(false);

    const { unmount } = renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-07-06"
        weekStartKey="2026-07-06"
        slotGranularityMinutes={30}
      />,
    );

    expect(screen.getByTestId('schedule-mobile-view')).toBeInTheDocument();

    const user = userEvent.setup();

    await user.click(screen.getByRole('combobox', { name: 'Visualização' }));
    await user.click(screen.getByRole('option', { name: 'Semana' }));

    expect(screen.getByTestId('schedule-week-view')).toBeInTheDocument();

    unmount();

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-07-06"
        weekStartKey="2026-07-06"
        slotGranularityMinutes={30}
      />,
    );

    expect(await screen.findByTestId('schedule-week-view')).toBeInTheDocument();
  });

  it('isolates the grid stacking context so booking blocks never paint over the shell Topbar', () => {
    mockMatchMedia(true);

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-07-06"
        weekStartKey="2026-07-06"
        slotGranularityMinutes={30}
      />,
    );

    expect(screen.getByTestId('schedule-grid-stacking-context')).toHaveClass('isolate');
  });

  it('jumps back to today when the today button is clicked', async () => {
    const user = userEvent.setup();

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-22"
        initialSelectedDateKey="2026-06-22"
        slotGranularityMinutes={30}
      />,
    );

    expect(screen.getByRole('heading', { name: /22 de junho/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hoje' }));

    expect(screen.getByRole('heading', { name: /29 de junho/i })).toBeInTheDocument();
  });

  it('creates a closure from the open-day sheet', async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue({ id: 'closure-1' });
    scheduleHooks.useCreateClosure.mockReturnValue({ mutateAsync });

    const { container } = renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Bloquear período' }));
    await user.selectOptions(screen.getByLabelText('Motivo'), 'MAINTENANCE');
    const hiddenTimeSelects = getHiddenSelects(container).slice(-2);
    expect(hiddenTimeSelects).toHaveLength(2);
    fireEvent.change(hiddenTimeSelects[0], { target: { value: '09:00' } });
    fireEvent.change(hiddenTimeSelects[1], { target: { value: '12:00' } });
    await user.click(screen.getByRole('button', { name: 'Bloquear' }));

    expect(mutateAsync).toHaveBeenCalledWith({
      date: '2026-06-29',
      reason: 'MAINTENANCE',
      startTime: '09:00',
      endTime: '12:00',
    });
  }, 30_000);

  it('creates a special opening from the closed-day sheet', async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue({ id: 'opening-1' });
    scheduleHooks.useCreateOpening.mockReturnValue({ mutateAsync });

    const { container } = renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(false)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Abrir dia especial' }));
    const hiddenTimeSelects = getHiddenSelects(container).slice(-2);
    expect(hiddenTimeSelects).toHaveLength(2);
    fireEvent.change(hiddenTimeSelects[0], { target: { value: '09:00' } });
    fireEvent.change(hiddenTimeSelects[1], { target: { value: '14:00' } });
    await user.click(screen.getByRole('button', { name: 'Abrir dia' }));

    expect(mutateAsync).toHaveBeenCalledWith({
      date: '2026-06-29',
      startTime: '09:00',
      endTime: '14:00',
    });
  }, 30_000);

  it('opens the removal dialog for a closure and confirms removal', async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue(undefined);
    scheduleHooks.useRemoveClosure.mockReturnValue({ mutateAsync });
    scheduleHooks.useScheduleClosures.mockReturnValue({
      data: closuresWith([
        {
          id: 'closure-1',
          date: '2026-06-29',
          startTime: '00:00',
          endTime: '05:00',
          reason: 'STAFF_DAY_OFF',
          notes: 'Manutenção preventiva',
          resourceId: null,
        },
      ]),
    });

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        initialSelectedDateKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Folga da equipe/i }));
    expect(screen.getByRole('button', { name: 'Remover bloqueio' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remover bloqueio' }));

    expect(mutateAsync).toHaveBeenCalledWith('closure-1');
  });

  it('opens the removal dialog for an opening and confirms removal', async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue(undefined);
    scheduleHooks.useRemoveOpening.mockReturnValue({ mutateAsync });
    scheduleHooks.useScheduleOpenings.mockReturnValue({
      data: openingsWith([
        {
          id: 'opening-1',
          date: '2026-06-29',
          startTime: '09:00',
          endTime: '14:00',
          notes: 'Horário especial',
          resourceId: null,
        },
      ]),
    });

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(false)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        initialSelectedDateKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Abertura especial/i }));
    expect(screen.getByRole('button', { name: 'Remover abertura' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remover abertura' }));

    expect(mutateAsync).toHaveBeenCalledWith('opening-1');
  });

  it('renders an error banner instead of silently showing an empty schedule when a fetch fails', () => {
    scheduleHooks.useScheduleClosures.mockReturnValue({
      isError: true,
      error: new Error('network down'),
    });

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        initialSelectedDateKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    expect(screen.getByTestId('schedule-fetch-error')).toBeInTheDocument();
    expect(screen.getByTestId('schedule-fetch-error')).toHaveAttribute('role', 'alert');
  });

  it('retries the failed queries from the fetch error (TD57-S12)', async () => {
    const user = userEvent.setup();
    const refetchQueries = vi.spyOn(QueryClient.prototype, 'refetchQueries').mockResolvedValue();
    scheduleHooks.useScheduleClosures.mockReturnValue({
      isError: true,
      error: new Error('network down'),
    });

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        initialSelectedDateKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(refetchQueries).toHaveBeenCalledWith(
      expect.objectContaining({
        queryKey: ['schedule'],
        type: 'active',
        predicate: expect.any(Function),
      }),
    );
    refetchQueries.mockRestore();
  });

  it('closes the status filter when escape is pressed', async () => {
    const user = userEvent.setup();

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Filtrar status' }));
    expect(screen.getByRole('checkbox', { name: 'Pendente' })).toBeInTheDocument();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('checkbox', { name: 'Pendente' })).not.toBeInTheDocument();
  });

  it('navigates weeks and resets the status filter', async () => {
    const user = userEvent.setup();

    scheduleHooks.useWeekBookings.mockReturnValue({
      data: {
        items: [
          makeBookingCard({
            bookingId: 'approved',
            contactName: 'Approved',
            status: 'APPROVED',
            scheduledAt: '2026-06-29T12:00:00.000Z',
          }),
          makeBookingCard({
            bookingId: 'pending',
            contactName: 'Pending',
            status: 'PENDING',
            scheduledAt: '2026-06-29T13:00:00.000Z',
          }),
        ],
        total: 2,
        page: 1,
        limit: 25,
      },
    });

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Próximo período' }));
    expect(screen.getByRole('heading', { name: /6 de julho/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Período anterior' }));
    expect(screen.getByRole('heading', { name: /29 de junho/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Filtrar status' }));
    await user.click(screen.getByRole('checkbox', { name: 'Pendente' }));
    expect(screen.getByRole('link', { name: 'Pending' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Padrão' }));
    expect(screen.queryByRole('link', { name: 'Pending' })).not.toBeInTheDocument();
  });

  it('keeps booking events on the tenant-local day when the UTC date differs', async () => {
    scheduleHooks.useWeekBookings.mockReturnValue({
      data: {
        items: [makeBookingCard()],
        total: 1,
        page: 1,
        limit: 25,
      },
    });

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    expect(screen.getByRole('link', { name: 'Alice' })).toBeInTheDocument();
  });

  it('renders all non-pending booking statuses with their own palette', async () => {
    scheduleHooks.useWeekBookings.mockReturnValue({
      data: {
        items: [
          makeBookingCard({
            bookingId: 'approved',
            contactName: 'Approved',
            status: 'APPROVED',
            scheduledAt: '2026-06-29T12:00:00.000Z',
          }),
          makeBookingCard({
            bookingId: 'info-requested',
            contactName: 'Info requested',
            status: 'INFO_REQUESTED',
            scheduledAt: '2026-06-29T13:00:00.000Z',
          }),
          makeBookingCard({
            bookingId: 'rejected',
            contactName: 'Rejected',
            status: 'REJECTED',
            scheduledAt: '2026-06-29T14:00:00.000Z',
          }),
          makeBookingCard({
            bookingId: 'cancelled',
            contactName: 'Cancelled',
            status: 'CANCELLED',
            scheduledAt: '2026-06-29T15:00:00.000Z',
          }),
          makeBookingCard({
            bookingId: 'completed',
            contactName: 'Completed',
            status: 'COMPLETED',
            scheduledAt: '2026-06-29T16:00:00.000Z',
          }),
          makeBookingCard({
            bookingId: 'pending',
            contactName: 'Pending',
            status: 'PENDING',
            scheduledAt: '2026-06-29T17:00:00.000Z',
          }),
        ],
        total: 6,
        page: 1,
        limit: 25,
      },
    });

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    expect(screen.queryByText('Pendente')).not.toBeInTheDocument();
    expect(screen.getByText('Aprovado')).toHaveClass(
      ...SCHEDULE_BOOKING_TIMELINE_CLASSES.APPROVED.split(' '),
    );
    expect(screen.getByText('Aguardando info')).toHaveClass(
      ...SCHEDULE_BOOKING_TIMELINE_CLASSES.INFO_REQUESTED.split(' '),
    );
    expect(screen.getByText('Rejeitado')).toHaveClass(
      ...SCHEDULE_BOOKING_TIMELINE_CLASSES.REJECTED.split(' '),
    );
    expect(screen.getByText('Cancelado')).toHaveClass(
      ...SCHEDULE_BOOKING_TIMELINE_CLASSES.CANCELLED.split(' '),
    );
    expect(screen.getByText('Concluído')).toHaveClass(
      ...SCHEDULE_BOOKING_TIMELINE_CLASSES.COMPLETED.split(' '),
    );
  });

  it('splits overlapping bookings into equal lanes', async () => {
    scheduleHooks.useWeekBookings.mockReturnValue({
      data: {
        items: [
          makeBookingCard({
            bookingId: 'first',
            contactName: 'First',
            status: 'APPROVED',
            scheduledAt: '2026-06-29T12:00:00.000Z',
          }),
          makeBookingCard({
            bookingId: 'second',
            contactName: 'Second',
            status: 'CANCELLED',
            scheduledAt: '2026-06-29T12:15:00.000Z',
          }),
        ],
        total: 2,
        page: 1,
        limit: 25,
      },
    });

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    expect(screen.getByRole('link', { name: 'First' })).toHaveStyle({ width: '50%' });
    expect(screen.getByRole('link', { name: 'Second' })).toHaveStyle({ width: '50%' });
    expect(screen.getByRole('link', { name: 'First' })).toHaveStyle({ left: '0%' });
    expect(screen.getByRole('link', { name: 'Second' })).toHaveStyle({ left: '50%' });
  });

  it('does not render the resource filter trigger for STAFF', () => {
    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Filtrar recurso' })).not.toBeInTheDocument();
  });

  it('renders the resource filter trigger for MANAGER', () => {
    tenantProvider.useTenant.mockReturnValue({
      tenantId: 't-1',
      tenantSlug: 'lavacar-bh',
      role: 'MANAGER',
    });

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    expect(screen.getByRole('button', { name: 'Filtrar recurso' })).toBeInTheDocument();
  });

  it('checking a resource in the filter menu re-scopes the visible calendar query', async () => {
    const user = userEvent.setup();
    tenantProvider.useTenant.mockReturnValue({
      tenantId: 't-1',
      tenantSlug: 'lavacar-bh',
      role: 'MANAGER',
    });
    resourcesHooks.useResources.mockReturnValue({
      data: {
        items: [
          {
            id: 'res-1',
            type: 'ROOM',
            refId: null,
            name: 'Estúdio 1',
            workingHours: null,
            turnoverMinutes: 0,
            maxCapacity: null,
            isActive: true,
          },
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
    });

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Filtrar recurso' }));
    await user.click(screen.getByRole('checkbox', { name: 'Estúdio 1' }));

    await waitFor(() =>
      expect(scheduleHooks.useScheduleClosures).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.anything(),
        // Checking a resource means this is no longer the initial tenant-wide view, so the
        // initialData fallback is correctly undefined here (see isInitialTenantWideView in
        // schedule-page-query-data.ts).
        undefined,
        ['res-1'],
      ),
    );
  });

  it('switches from the single timeline to the bounded columns board once a resource is checked (M22-S06)', async () => {
    const user = userEvent.setup();
    tenantProvider.useTenant.mockReturnValue({
      tenantId: 't-1',
      tenantSlug: 'lavacar-bh',
      role: 'MANAGER',
    });
    resourcesHooks.useResources.mockReturnValue({
      data: {
        items: [
          {
            id: 'res-1',
            type: 'ROOM',
            refId: null,
            name: 'Estúdio 1',
            workingHours: null,
            turnoverMinutes: 0,
            maxCapacity: null,
            isActive: true,
          },
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
    });

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    // Zero resources checked (default) — the existing single timeline, not the columns board.
    expect(screen.getByTestId('schedule-mobile-view')).toBeInTheDocument();
    expect(screen.queryByTestId('schedule-resource-columns-board')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Filtrar recurso' }));
    await user.click(screen.getByRole('checkbox', { name: 'Estúdio 1' }));

    await waitFor(() => {
      expect(screen.getByTestId('schedule-resource-columns-board')).toBeInTheDocument();
      expect(screen.queryByTestId('schedule-mobile-view')).not.toBeInTheDocument();
    });
  });

  it('never shows the columns board for STAFF, even if a resourceId were somehow persisted', () => {
    tenantProvider.useTenant.mockReturnValue({
      tenantId: 't-1',
      tenantSlug: 'lavacar-bh',
      role: 'STAFF',
    });

    renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    expect(screen.getByTestId('schedule-mobile-view')).toBeInTheDocument();
    expect(screen.queryByTestId('schedule-resource-columns-board')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Filtrar recurso' })).not.toBeInTheDocument();
  });

  it('passes the selected resourceId through to closure creation via the per-action resource field', async () => {
    const user = userEvent.setup();
    tenantProvider.useTenant.mockReturnValue({
      tenantId: 't-1',
      tenantSlug: 'lavacar-bh',
      role: 'MANAGER',
    });
    resourcesHooks.useResources.mockReturnValue({
      data: {
        items: [
          {
            id: 'res-1',
            type: 'ROOM',
            refId: null,
            name: 'Estúdio 1',
            workingHours: null,
            turnoverMinutes: 0,
            maxCapacity: null,
            isActive: true,
          },
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
    });
    const mutateAsync = vi.fn().mockResolvedValue({ id: 'closure-1' });
    scheduleHooks.useCreateClosure.mockReturnValue({ mutateAsync });

    const { container } = renderWithIntl(
      <SchedulePage
        initialClosures={emptyClosures()}
        initialOpenings={emptyOpenings()}
        initialBookings={emptyBookings()}
        businessHours={makeBusinessHours(true)}
        todayKey="2026-06-29"
        weekStartKey="2026-06-29"
        slotGranularityMinutes={30}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Bloquear período' }));
    await userEvent.selectOptions(screen.getByTestId('resource-select-field'), 'res-1');
    await user.selectOptions(screen.getByLabelText('Motivo'), 'MAINTENANCE');
    const hiddenTimeSelects = getHiddenSelects(container).slice(-2);
    fireEvent.change(hiddenTimeSelects[0], { target: { value: '09:00' } });
    fireEvent.change(hiddenTimeSelects[1], { target: { value: '12:00' } });
    await user.click(screen.getByRole('button', { name: 'Bloquear' }));

    expect(mutateAsync).toHaveBeenCalledWith({
      date: '2026-06-29',
      reason: 'MAINTENANCE',
      startTime: '09:00',
      endTime: '12:00',
      resourceId: 'res-1',
    });
  }, 30_000);
});
