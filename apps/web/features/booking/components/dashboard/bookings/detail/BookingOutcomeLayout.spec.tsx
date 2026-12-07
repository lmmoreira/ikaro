// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { StaffBookingDetailResponse } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import { BookingOutcomeLayout } from './BookingOutcomeLayout';

function makeBooking(overrides?: Partial<StaffBookingDetailResponse>): StaffBookingDetailResponse {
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
    status: 'COMPLETED',
    scheduledAt: '2026-06-16T10:00:00.000Z',
    type: 'CUSTOMER',
    contactName: 'João Silva',
    contactEmail: 'joao@example.com',
    contactPhone: '+5531999999999',
    contactAddress: null,
    pickupAddress: null,
    customerId: 'c-1',
    loyaltyBalance: 240,
    lines: [],
    totalPrice: { amount: 0, currency: 'BRL' },
    totalActualPrice: null,
    discountPointsUsed: null,
    discountAmount: null,
    totalDurationMins: 0,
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
    ...overrides,
  };
}

describe('BookingOutcomeLayout', () => {
  it('renders the banner title/body and the rail holds only its buttons', () => {
    renderWithIntl(
      <BookingOutcomeLayout
        booking={makeBooking()}
        bannerTitle="Agendamento concluído"
        bannerBody="O serviço foi finalizado."
        primaryAction={{ label: 'Ver agendamentos', href: '/dashboard/bookings' }}
      />,
    );

    expect(screen.getByTestId('outcome-banner-title')).toHaveTextContent('Agendamento concluído');
    expect(screen.getByText('O serviço foi finalizado.')).toBeInTheDocument();
    // The rail renders its children twice (desktop aside + mobile fixed bar): two copies of the one
    // button, and no caption line beside it.
    expect(screen.getAllByRole('link', { name: 'Ver agendamentos' })).toHaveLength(2);
    const rail = screen.getAllByRole('link', { name: 'Ver agendamentos' })[0]
      .parentElement as HTMLElement;
    expect(rail.querySelectorAll('p')).toHaveLength(0);
  });

  it('holds no aside caption in the rail or the mobile bar', () => {
    renderWithIntl(
      <BookingOutcomeLayout
        booking={makeBooking()}
        bannerTitle="Agendamento concluído"
        bannerBody="O serviço foi finalizado."
        primaryAction={{ label: 'Ver agendamentos', href: '/dashboard/bookings' }}
      />,
    );

    const aside = document.querySelector('aside') as HTMLElement;
    const bar = document.querySelector('div.fixed.inset-x-0.bottom-0') as HTMLElement;
    for (const rail of [aside, bar]) {
      expect(rail).not.toBeNull();
      expect(within(rail).getByRole('link', { name: 'Ver agendamentos' })).toBeInTheDocument();
      expect(within(rail).queryByText(/Este agendamento foi/)).not.toBeInTheDocument();
      expect(within(rail).queryByText(/Não há mais ações disponíveis/)).not.toBeInTheDocument();
    }
  });

  it('renders the primary action as a link to its href', () => {
    // BookingOutcomeActionRail renders `children` twice (a desktop <aside> and a mobile fixed
    // bottom bar, visibility controlled by CSS) — every action link appears twice in the DOM.
    renderWithIntl(
      <BookingOutcomeLayout
        booking={makeBooking()}
        bannerTitle="title"
        bannerBody="body"
        primaryAction={{ label: 'Ver agendamentos', href: '/dashboard/bookings' }}
      />,
    );

    const links = screen.getAllByRole('link', { name: 'Ver agendamentos' });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveAttribute('href', '/dashboard/bookings');
    }
  });

  it('does not render a secondary action when none is provided', () => {
    renderWithIntl(
      <BookingOutcomeLayout
        booking={makeBooking()}
        bannerTitle="title"
        bannerBody="body"
        primaryAction={{ label: 'Primary', href: '/a' }}
      />,
    );

    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('renders the secondary action as a link when provided', () => {
    renderWithIntl(
      <BookingOutcomeLayout
        booking={makeBooking()}
        bannerTitle="title"
        bannerBody="body"
        primaryAction={{ label: 'Primary', href: '/a' }}
        secondaryAction={{ label: 'Secondary', href: '/b' }}
      />,
    );

    const links = screen.getAllByRole('link', { name: 'Secondary' });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveAttribute('href', '/b');
    }
  });

  it('renders children below the banner card', () => {
    renderWithIntl(
      <BookingOutcomeLayout
        booking={makeBooking()}
        bannerTitle="title"
        bannerBody="body"
        primaryAction={{ label: 'Primary', href: '/a' }}
      >
        <div data-testid="outcome-extra">Extra content</div>
      </BookingOutcomeLayout>,
    );

    expect(screen.getByTestId('outcome-extra')).toHaveTextContent('Extra content');
  });

  it.each([
    ['success', 'text-green-700'],
    ['danger', 'text-red-700'],
    ['info', 'text-blue-700'],
  ] as const)('applies the %s tone class to the banner title', (tone, expectedClass) => {
    renderWithIntl(
      <BookingOutcomeLayout
        booking={makeBooking()}
        bannerTitle="title"
        bannerBody="body"
        primaryAction={{ label: 'Primary', href: '/a' }}
        tone={tone}
      />,
    );

    expect(screen.getByTestId('outcome-banner-title').className).toContain(expectedClass);
  });

  it('is page content: the outcome banner renders no role=alert', () => {
    // Negative guarantee (TD57-S12): an informational banner is page content, never a role=alert message.
    renderWithIntl(
      <BookingOutcomeLayout
        booking={makeBooking()}
        bannerTitle="Agendamento concluído"
        bannerBody="O serviço foi finalizado."
        primaryAction={{ label: 'Ver agendamentos', href: '/dashboard/bookings' }}
      />,
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
