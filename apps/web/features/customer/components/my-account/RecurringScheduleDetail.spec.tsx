// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CustomerBookingListItem, RecurringBookingScheduleListItem } from '@ikaro/types';
import {
  CustomerTopbarStatusProvider,
  useCustomerTopbarStatus,
} from '../customer-topbar-status-context';
import { RecurringScheduleDetail } from './RecurringScheduleDetail';

vi.mock('next-intl', () => ({
  useLocale: () => 'pt-BR',
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}));

vi.mock('@/shared/lib/formatting/use-formatting', () => ({
  useFormatting: () => ({
    formatMoney: (amount: number) => `R$ ${amount.toFixed(2)}`,
    formatDate: (date: Date) => date.toISOString().slice(0, 10),
    formatTime: (date: Date) => date.toISOString().slice(11, 16),
    formatDateLong: (date: Date) => date.toISOString().slice(0, 10),
  }),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.PropsWithChildren<{ href: string } & Record<string, unknown>>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

function makeSchedule(
  overrides: Partial<RecurringBookingScheduleListItem> = {},
): RecurringBookingScheduleListItem {
  return {
    id: 'sched-1',
    customerId: 'c1',
    serviceId: 's1',
    serviceName: 'Sala Aurora',
    recurrence: {
      frequency: 'WEEKLY',
      daysOfWeek: ['tuesday'],
      startTime: '10:00',
      durationMinutes: 120,
    },
    startsOn: '2026-08-19',
    endsOn: '2026-11-11',
    status: 'ACTIVE',
    assignmentPolicy: 'FIXED_ASSIGNMENT',
    resourceIds: [],
    approvalHoldExpiresAt: null,
    ...overrides,
  };
}

function makeBooking(id: string, status: CustomerBookingListItem['status'] = 'APPROVED') {
  return {
    bookingId: id,
    status,
    scheduledAt: '2026-08-19T13:00:00.000Z',
    lines: [
      {
        lineId: `l-${id}`,
        serviceName: 'Sala Aurora',
        durationMinsAtBooking: 120,
        priceAtBooking: { amount: 100, currency: 'BRL' as const },
        actualPriceCharged: null,
      },
    ],
    totalPrice: { amount: 100, currency: 'BRL' as const },
    cancellableUntil: null,
  } satisfies CustomerBookingListItem;
}

function renderDetail(
  schedule: RecurringBookingScheduleListItem,
  occurrences: React.ComponentProps<typeof RecurringScheduleDetail>['occurrences'],
) {
  return render(
    <CustomerTopbarStatusProvider>
      <RecurringScheduleDetail schedule={schedule} tenantSlug="lavacar" occurrences={occurrences} />
    </CustomerTopbarStatusProvider>,
  );
}

const page = { items: [makeBooking('b1'), makeBooking('b2')], total: 13, page: 1, limit: 5 };

function BackProbe(): React.JSX.Element {
  const status = useCustomerTopbarStatus();
  return (
    <div>
      <p data-testid="probe-back-href">{status?.backHrefOverride ?? 'none'}</p>
      <p data-testid="probe-back-label">{status?.backLabelOverride ?? 'none'}</p>
    </div>
  );
}

describe('RecurringScheduleDetail — back link', () => {
  const renderWithProbe = (returnTo?: string | null) =>
    render(
      <CustomerTopbarStatusProvider>
        <BackProbe />
        <RecurringScheduleDetail
          schedule={makeSchedule()}
          tenantSlug="beloauto"
          occurrences={page}
          returnTo={returnTo}
        />
      </CustomerTopbarStatusProvider>,
    );

  it('goes back to the list by default', () => {
    renderWithProbe();

    expect(screen.getByTestId('probe-back-href')).toHaveTextContent(
      '/beloauto/my-account/recurring-schedules',
    );
    expect(screen.getByTestId('probe-back-label')).toHaveTextContent('backToList');
  });

  it('goes back to the booking the customer came from', () => {
    renderWithProbe('/beloauto/my-account/bookings/b-1');

    expect(screen.getByTestId('probe-back-href')).toHaveTextContent(
      '/beloauto/my-account/bookings/b-1',
    );
    expect(screen.getByTestId('probe-back-label')).toHaveTextContent('backToBooking');
  });

  it("points the action pane's back button (both layouts) at the booking, and at the list by default", () => {
    const { unmount } = renderWithProbe('/beloauto/my-account/bookings/b-1');
    for (const link of screen.getAllByRole('link', { name: 'backButton' })) {
      expect(link).toHaveAttribute('href', '/beloauto/my-account/bookings/b-1');
    }
    unmount();

    renderWithProbe();
    for (const link of screen.getAllByRole('link', { name: 'backButton' })) {
      expect(link).toHaveAttribute('href', '/beloauto/my-account/recurring-schedules');
    }
  });
});

describe('RecurringScheduleDetail — ACTIVE', () => {
  it('shows the upcoming occurrences with skip and reschedule, and the end link', () => {
    renderDetail(makeSchedule(), page);

    expect(screen.getAllByTestId('recurring-occurrence')).toHaveLength(2);
    expect(screen.getAllByTestId('occurrence-skip')).toHaveLength(2);
    expect(screen.getAllByTestId('end-schedule-link')[0]).toHaveAttribute(
      'href',
      '/lavacar/my-account/recurring-schedules/sched-1/end',
    );
    expect(screen.getAllByTestId('recurring-schedule-status-badge')[0]).toHaveTextContent(
      'statusActive',
    );
  });

  it('shows the status badge beside the title, with the service subtitle under it', () => {
    renderDetail(makeSchedule(), page);

    const heading = screen.getByRole('heading', { level: 1 });
    const header = heading.closest('.flex');
    expect(header).toContainElement(screen.getAllByTestId('recurring-schedule-status-badge')[0]);
    expect(heading.nextElementSibling).toHaveTextContent('serviceSubtitle');
  });

  it('shows the price and the upcoming count read from the loaded bookings', () => {
    renderDetail(makeSchedule(), page);

    // One in the "Dia e horário" row plus one per occurrence row.
    expect(screen.getAllByText(/perReservation.*R\$ 100\.00/)).toHaveLength(3);
    expect(screen.getByText('upcomingCount:{"count":13}')).toBeInTheDocument();
  });

  it('shows only the duration when no booking is loaded', () => {
    renderDetail(makeSchedule(), { items: [], total: 0, page: 1, limit: 5 });

    expect(screen.getByText(/durationOnly/)).toBeInTheDocument();
    expect(screen.queryByText(/perReservation/)).not.toBeInTheDocument();
  });

  it.each([false, undefined])(
    'offers no "Renovar" on a running schedule the server does not flag renewable (%s)',
    (renewable) => {
      renderDetail(makeSchedule({ renewable }), page);

      expect(screen.queryByTestId('renew-schedule-button')).not.toBeInTheDocument();
    },
  );

  it('offers "Renovar" on a running schedule the server flags renewable, opening the pre-filled form', () => {
    renderDetail(makeSchedule({ id: 'sched-7', renewable: true }), page);

    expect(screen.getAllByTestId('renew-schedule-button')[0]).toHaveAttribute(
      'href',
      '/lavacar/my-account/recurring-schedules/new?renewFrom=sched-7',
    );
  });

  it('has no resource row (the schedule item carries none)', () => {
    renderDetail(makeSchedule(), page);

    expect(screen.queryByText(/Recurso|resource/i)).not.toBeInTheDocument();
  });
});

describe.each([
  ['ENDED', 'endedBanner'],
  ['CANCELLED', 'cancelledBanner'],
] as const)('RecurringScheduleDetail — %s (read-only)', (status, banner) => {
  const terminalPage = {
    items: [makeBooking('b1', 'COMPLETED'), makeBooking('b2', 'CANCELLED')],
    total: 2,
    page: 1,
    limit: 5,
  };

  it('shows its banner and the period’s bookings as history', () => {
    renderDetail(makeSchedule({ status }), terminalPage);

    expect(screen.getByText(new RegExp(banner))).toBeInTheDocument();
    expect(screen.getAllByTestId('recurring-occurrence')).toHaveLength(2);
  });

  it('offers no skip, reschedule or end (negative guarantee)', () => {
    renderDetail(makeSchedule({ status }), terminalPage);

    expect(screen.queryByTestId('occurrence-skip')).not.toBeInTheDocument();
    expect(screen.queryByTestId('occurrence-reschedule')).not.toBeInTheDocument();
    expect(screen.queryByTestId('end-schedule-link')).not.toBeInTheDocument();
  });

  it('has no new-reservation action (not part of the renewal story)', () => {
    renderDetail(makeSchedule({ status }), terminalPage);

    expect(
      screen.queryByRole('link', { name: /nova reserva|new reservation/i }),
    ).not.toBeInTheDocument();
  });

  it(
    status === 'ENDED'
      ? 'offers "Renovar", opening the creation form pre-filled from this schedule'
      : 'offers no "Renovar" — a cancelled schedule is not renewed',
    () => {
      renderDetail(makeSchedule({ id: 'sched-9', status }), terminalPage);

      if (status === 'ENDED') {
        expect(screen.getAllByTestId('renew-schedule-button')[0]).toHaveAttribute(
          'href',
          '/lavacar/my-account/recurring-schedules/new?renewFrom=sched-9',
        );
      } else {
        expect(screen.queryByTestId('renew-schedule-button')).not.toBeInTheDocument();
      }
    },
  );
});

describe('RecurringScheduleDetail — ENDED and already renewed', () => {
  it('offers no "Renovar" once the server drops the renewable flag (a successor exists)', () => {
    renderDetail(makeSchedule({ status: 'ENDED', renewable: false }), {
      items: [makeBooking('b1', 'COMPLETED')],
      total: 1,
      page: 1,
      limit: 5,
    });

    expect(screen.queryByTestId('renew-schedule-button')).not.toBeInTheDocument();
  });
});

describe('RecurringScheduleDetail — PENDING_APPROVAL', () => {
  it('renders the under-review view and reads no bookings', () => {
    renderDetail(
      makeSchedule({
        status: 'PENDING_APPROVAL',
        approvalHoldExpiresAt: '2026-08-18T09:30:00.000Z',
      }),
      null,
    );

    expect(screen.getByTestId('recurring-schedule-pending')).toBeInTheDocument();
    expect(screen.queryByTestId('recurring-occurrences')).not.toBeInTheDocument();
  });

  it('uses the shared action pane for an active schedule', () => {
    renderDetail(makeSchedule(), null);

    expect(screen.getByTestId('action-pane-mobile').className).toContain('fixed');
    expect(screen.getByTestId('action-pane-desktop').className).toContain('lg:sticky');
    expect(
      within(screen.getByTestId('action-pane-desktop')).getByTestId('end-schedule-link'),
    ).toBeTruthy();
  });
});

describe.each(['ACTIVE', 'ENDED', 'CANCELLED'] as const)(
  'RecurringScheduleDetail — %s action pane holds no caption',
  (status) => {
    it('carries no activeUntil / endedAside / cancelledAside line in the desktop pane or the mobile bar', () => {
      renderDetail(makeSchedule({ status }), page);

      for (const pane of ['action-pane-desktop', 'action-pane-mobile']) {
        const scoped = within(screen.getByTestId(pane));
        expect(scoped.queryByText(/activeUntil/)).not.toBeInTheDocument();
        expect(scoped.queryByText(/endedAside/)).not.toBeInTheDocument();
        expect(scoped.queryByText(/cancelledAside/)).not.toBeInTheDocument();
      }
    });
  },
);
