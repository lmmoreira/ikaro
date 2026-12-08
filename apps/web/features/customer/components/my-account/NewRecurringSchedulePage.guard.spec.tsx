// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HotsiteServiceResponse } from '@ikaro/types';
import {
  earliestStartDate,
  type RecurringScheduleDraft,
} from '@/features/booking/model/recurring-schedule-form';
import { addIsoDays } from '@/features/booking/model/booking-window';
import { ShellNavLink } from '@/shared/components/ShellNavLink';
import { ApiError } from '@/shared/lib/api/errors';
import {
  choiceRequirement,
  hotsiteServiceBookingDefaults,
  makeHotsiteService,
  makeTestQueryClient,
  renderWithIntl,
} from '@/test-utils';
import {
  CustomerTopbarStatusProvider,
  useCustomerTopbarStatus,
} from '../customer-topbar-status-context';
import { NewRecurringSchedulePage } from './NewRecurringSchedulePage';

const push = vi.hoisted(() => vi.fn());
// A stable router, as next's own: a new object per render would re-register the topbar back every time.
const router = vi.hoisted(() => ({ push }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/lavacar-bh/my-account/recurring-schedules/new',
}));
const createRecurringScheduleAsCustomer = vi.hoisted(() => vi.fn());
vi.mock('@/features/booking/api/recurring-booking-schedules', () => ({
  createRecurringScheduleAsCustomer,
}));
const fetchServiceResourceOptions = vi.hoisted(() => vi.fn());
vi.mock('@/features/booking/api/public', () => ({ fetchServiceResourceOptions }));

const LIST_HREF = '/lavacar-bh/my-account/recurring-schedules';
const TZ = 'America/Sao_Paulo';
const tomorrow = addIsoDays(earliestStartDate(new Date(), TZ), 1);
const ALL_WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;
// Every weekday, a week from tomorrow: valid, and the draft the form opens with.
const READY: Partial<RecurringScheduleDraft> = {
  daysOfWeek: ALL_WEEKDAYS,
  startTime: '10:00',
  startsOn: tomorrow,
  endsOn: addIsoDays(tomorrow, 6),
};

function eligibleService(overrides: Partial<HotsiteServiceResponse> = {}): HotsiteServiceResponse {
  return makeHotsiteService({
    name: 'Sala Aurora',
    durationMinutes: 120,
    bookingPolicy: { ...hotsiteServiceBookingDefaults.bookingPolicy, recurrenceEligible: true },
    ...overrides,
  });
}

// Stands for the topbar's back button, which a guarded page takes over.
function TopbarBack(): React.JSX.Element {
  const status = useCustomerTopbarStatus();
  return (
    <button type="button" data-testid="topbar-back" onClick={() => status?.onBackOverride?.()}>
      back
    </button>
  );
}

function renderPage(
  options: {
    services?: HotsiteServiceResponse[];
    initialDraft?: Partial<RecurringScheduleDraft>;
  } = {},
) {
  const queryClient = makeTestQueryClient();
  return renderWithIntl(
    <QueryClientProvider client={queryClient}>
      <CustomerTopbarStatusProvider>
        <TopbarBack />
        <ShellNavLink href="/lavacar-bh/my-account/loyalty">Fidelidade</ShellNavLink>
        <NewRecurringSchedulePage
          services={options.services ?? [eligibleService()]}
          tenantSlug="lavacar-bh"
          initialDraft={options.initialDraft}
        />
      </CustomerTopbarStatusProvider>
    </QueryClientProvider>,
  );
}

function press(testId: string): void {
  fireEvent.click(screen.getAllByTestId(testId)[0]!);
}

// One weekday pill off: the pattern still validates and now differs from the draft it opened with.
function editPattern(): void {
  fireEvent.click(screen.getAllByTestId('new-schedule-weekday')[0]!);
}

function cancelLink(): HTMLElement {
  return screen.getAllByRole('link', { name: 'Cancelar' })[0]!;
}

function topbarBack(): void {
  fireEvent.click(screen.getByTestId('topbar-back'));
}

const dialogTitle = (): HTMLElement | null => screen.queryByText('Descartar alterações?');

function roomOptions(names: readonly [string, string][]): void {
  fetchServiceResourceOptions.mockResolvedValue({
    requirements: [
      {
        serviceId: eligibleService().id,
        legIndex: null,
        resourceType: 'ROOM',
        selectionMode: 'CUSTOMER_CHOICE',
        requiredQuantity: 1,
        options: names.map(([resourceId, name]) => ({ resourceId, name })),
      },
    ],
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchServiceResourceOptions.mockResolvedValue({ requirements: [] });
});

describe('NewRecurringSchedulePage — unsaved changes, the pattern step', () => {
  it('dirty_cancel_shows_dialog_and_does_not_navigate', async () => {
    renderPage({ initialDraft: READY });
    editPattern();

    const notPrevented = fireEvent.click(cancelLink());

    expect(notPrevented).toBe(false);
    expect(await screen.findByText('Descartar alterações?')).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it('untouched_cancel_leaves_without_dialog', () => {
    renderPage({ initialDraft: READY });

    const notPrevented = fireEvent.click(cancelLink());

    expect(notPrevented).toBe(true);
    expect(dialogTitle()).not.toBeInTheDocument();
  });

  it('keep_editing_keeps_the_draft', async () => {
    renderPage({ initialDraft: READY });
    editPattern();
    fireEvent.click(cancelLink());

    fireEvent.click(await screen.findByRole('button', { name: 'Continuar editando' }));

    await waitFor(() => expect(dialogTitle()).not.toBeInTheDocument());
    const pressed = screen
      .getAllByTestId('new-schedule-weekday')
      .filter((pill) => pill.getAttribute('aria-pressed') === 'true');
    expect(pressed).toHaveLength(6);
    expect(push).not.toHaveBeenCalled();
  });

  it('confirming_the_discard_leaves_for_the_list', async () => {
    renderPage({ initialDraft: READY });
    editPattern();
    fireEvent.click(cancelLink());

    fireEvent.click(await screen.findByRole('button', { name: 'Descartar alterações' }));

    expect(push).toHaveBeenCalledWith(LIST_HREF);
  });

  it('edit_then_revert_is_clean', () => {
    renderPage({ initialDraft: READY });
    editPattern();
    editPattern();

    expect(fireEvent.click(cancelLink())).toBe(true);
    expect(dialogTitle()).not.toBeInTheDocument();
  });

  it('dirty_nav_item_click_shows_dialog_and_discard_goes_to_the_clicked_href', async () => {
    renderPage({ initialDraft: READY });
    editPattern();

    const notPrevented = fireEvent.click(screen.getByRole('link', { name: 'Fidelidade' }));

    expect(notPrevented).toBe(false);
    expect(await screen.findByText('Descartar alterações?')).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Descartar alterações' }));
    expect(push).toHaveBeenCalledWith('/lavacar-bh/my-account/loyalty');
  });

  it('keep_editing_after_a_nav_item_click_keeps_the_draft_and_stays', async () => {
    renderPage({ initialDraft: READY });
    editPattern();
    fireEvent.click(screen.getByRole('link', { name: 'Fidelidade' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Continuar editando' }));

    await waitFor(() => expect(dialogTitle()).not.toBeInTheDocument());
    const pressed = screen
      .getAllByTestId('new-schedule-weekday')
      .filter((pill) => pill.getAttribute('aria-pressed') === 'true');
    expect(pressed).toHaveLength(6);
    expect(push).not.toHaveBeenCalled();
  });

  it('clean_nav_item_click_is_not_intercepted (negative guarantee)', () => {
    renderPage({ initialDraft: READY });

    expect(fireEvent.click(screen.getByRole('link', { name: 'Fidelidade' }))).toBe(true);
    expect(dialogTitle()).not.toBeInTheDocument();
  });

  it('dirty_topbar_back_shows_dialog', async () => {
    renderPage({ initialDraft: READY });
    editPattern();

    topbarBack();

    expect(await screen.findByText('Descartar alterações?')).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it('clean_topbar_back_leaves_at_once', () => {
    renderPage({ initialDraft: READY });

    topbarBack();

    expect(dialogTitle()).not.toBeInTheDocument();
    expect(push).toHaveBeenCalledWith(LIST_HREF);
  });

  it('beforeunload_only_while_dirty', () => {
    renderPage({ initialDraft: READY });
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);

    editPattern();
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });
});

describe('NewRecurringSchedulePage — unsaved changes, the review step and the results', () => {
  async function dirtyReviewThenConfirm(): Promise<void> {
    editPattern();
    press('new-schedule-review');
    press('new-schedule-confirm');
  }

  it('guard_holds_on_the_review_step', async () => {
    renderPage({ initialDraft: READY });
    editPattern();
    press('new-schedule-review');
    expect(screen.getAllByTestId('new-schedule-confirm').length).toBeGreaterThan(0);

    topbarBack();

    expect(await screen.findByText('Descartar alterações?')).toBeInTheDocument();
  });

  it('voltar_on_review_never_asks', () => {
    renderPage({ initialDraft: READY });
    editPattern();
    press('new-schedule-review');

    press('new-schedule-back');

    expect(dialogTitle()).not.toBeInTheDocument();
    expect(screen.getByTestId('new-schedule-form')).toBeInTheDocument();
  });

  it.each([
    ['ACTIVE', 'new-schedule-created'],
    ['PENDING_APPROVAL', 'recurring-schedule-pending'],
  ])('a_created_schedule_is_unguarded (%s)', async (status, testId) => {
    createRecurringScheduleAsCustomer.mockResolvedValue({
      id: 's-1',
      status,
      approvalHoldExpiresAt: '2999-06-20T12:30:00.000Z',
    });
    renderPage({ initialDraft: READY });
    await dirtyReviewThenConfirm();
    await screen.findByTestId(testId);

    topbarBack();

    expect(dialogTitle()).not.toBeInTheDocument();
    expect(push).toHaveBeenCalledWith(LIST_HREF);
  });

  it('a_question_open_while_the_schedule_is_created_closes_with_the_result', async () => {
    let finish: (value: { id: string; status: string }) => void = () => undefined;
    createRecurringScheduleAsCustomer.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderPage({ initialDraft: READY });
    await dirtyReviewThenConfirm();
    topbarBack();
    expect(await screen.findByText('Descartar alterações?')).toBeInTheDocument();

    await act(async () => finish({ id: 's-1', status: 'ACTIVE' }));

    await screen.findByTestId('new-schedule-created');
    expect(dialogTitle()).not.toBeInTheDocument();
  });

  it.each([
    ['a conflict', new ApiError(409, 'c', { code: 'BOOKING_RECURRING_SCHEDULE_CONFLICT' })],
    ['a full cap', new ApiError(409, 'c', { code: 'BOOKING_RECURRING_SCHEDULE_CAP_REACHED' })],
    ['a failure', new Error('network')],
  ])('%s_stays_guarded', async (_name, error) => {
    createRecurringScheduleAsCustomer.mockRejectedValue(error);
    renderPage({ initialDraft: READY });
    await dirtyReviewThenConfirm();
    await waitFor(() => expect(screen.queryAllByTestId('new-schedule-confirm')).toHaveLength(0));

    topbarBack();

    expect(await screen.findByText('Descartar alterações?')).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it('pattern_refused_returns_to_a_guarded_form', async () => {
    createRecurringScheduleAsCustomer.mockRejectedValue(
      new ApiError(422, 'soon', { code: 'BOOKING_TOO_SOON' }),
    );
    renderPage({ initialDraft: READY });
    await dirtyReviewThenConfirm();
    expect(await screen.findByTestId('new-schedule-form')).toBeInTheDocument();

    topbarBack();

    expect(await screen.findByText('Descartar alterações?')).toBeInTheDocument();
  });
});

describe('NewRecurringSchedulePage — the resources the form picks itself', () => {
  const roomService = eligibleService({ resourceRequirements: [choiceRequirement('ROOM')] });

  it('resource_autopick_after_options_load_is_not_an_edit', async () => {
    roomOptions([
      ['room-a', 'Sala Aurora'],
      ['room-b', 'Sala Horizonte'],
    ]);
    renderPage({ services: [roomService], initialDraft: READY });
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Sala Aurora' })).toBeChecked());

    topbarBack();

    expect(dialogTitle()).not.toBeInTheDocument();
    expect(push).toHaveBeenCalledWith(LIST_HREF);
  });

  it('renewal_opens_clean_even_when_the_prefilled_resource_is_not_the_first_offered', async () => {
    roomOptions([
      ['room-a', 'Sala Aurora'],
      ['room-b', 'Sala Horizonte'],
    ]);
    renderPage({
      services: [roomService],
      initialDraft: { ...READY, serviceId: roomService.id, resourceIds: ['room-b'] },
    });
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Sala Horizonte' })).toBeChecked(),
    );

    topbarBack();

    expect(dialogTitle()).not.toBeInTheDocument();
    expect(push).toHaveBeenCalledWith(LIST_HREF);
  });

  it('picking_another_resource_is_an_edit', async () => {
    roomOptions([
      ['room-a', 'Sala Aurora'],
      ['room-b', 'Sala Horizonte'],
    ]);
    renderPage({ services: [roomService], initialDraft: READY });
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Sala Aurora' })).toBeChecked());

    fireEvent.click(screen.getByRole('radio', { name: 'Sala Horizonte' }));
    topbarBack();

    expect(await screen.findByText('Descartar alterações?')).toBeInTheDocument();
  });

  it('an_edit_made_before_the_options_arrive_is_not_swallowed', async () => {
    let resolveOptions: (value: unknown) => void = () => undefined;
    fetchServiceResourceOptions.mockReturnValue(
      new Promise((resolve) => {
        resolveOptions = resolve;
      }),
    );
    renderPage({ services: [roomService], initialDraft: READY });
    editPattern();

    await act(async () => {
      resolveOptions({
        requirements: [
          {
            serviceId: roomService.id,
            legIndex: null,
            resourceType: 'ROOM',
            selectionMode: 'CUSTOMER_CHOICE',
            requiredQuantity: 1,
            options: [{ resourceId: 'room-a', name: 'Sala Aurora' }],
          },
        ],
      });
    });
    await screen.findByRole('radio', { name: 'Sala Aurora' });
    topbarBack();

    expect(await screen.findByText('Descartar alterações?')).toBeInTheDocument();
  });
});
