// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import type { StaffBookingDetailResponse } from '@ikaro/types';
import { BookingDetailMain } from './BookingDetailMain';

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
    status: 'PENDING',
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
        priceAtBooking: { amount: 100, currency: 'BRL' },
        durationMinsAtBooking: 30,
        pointsValueAtBooking: 5,
        requiresPickupAddressAtBooking: false,
        actualPriceCharged: null,
      },
    ],
    totalPrice: { amount: 100, currency: 'BRL' },
    totalActualPrice: null,
    discountPointsUsed: null,
    discountAmount: null,
    totalDurationMins: 30,
    beforeServicePhotoUrls: ['https://cdn.example.com/before-1.jpg'],
    afterServicePhotoUrls: ['https://cdn.example.com/after-1.jpg'],
    beforeServicePhotoPaths: ['tenants/tenant-1/bookings/b-1/before-1.jpg'],
    afterServicePhotoPaths: ['tenants/tenant-1/bookings/b-1/after-1.jpg'],
    infoRequestMessage: 'Enviar mais fotos?',
    infoResponseMessage: 'Claro',
    approvedAt: null,
    approvedBy: null,
    completedAt: null,
    rejectionReason: null,
    statusHistory: [],
    ...overrides,
  };
}

describe('BookingDetailMain', () => {
  it('renders the customer, time, services, and photos sections', () => {
    renderWithIntl(<BookingDetailMain booking={makeBooking()} />);

    expect(screen.getByText('João Silva')).toBeInTheDocument();
    expect(screen.getByText('joao@example.com')).toBeInTheDocument();
    expect(screen.getByText('★ 240 pontos ativos')).toBeInTheDocument();
    expect(screen.getByText('Lavagem Simples')).toBeInTheDocument();
    expect(screen.getAllByText('R$ 100,00')).toHaveLength(2);
    expect(screen.getAllByText('R$ 100,00')[0]).toHaveClass('text-blue-700');
    expect(screen.getAllByText('R$ 100,00')[1]).toHaveClass('text-blue-700');
    expect(screen.getAllByText('30 min')).toHaveLength(2);
    expect(screen.getByText('Fotos')).toBeInTheDocument();
    expect(screen.getAllByRole('img')).toHaveLength(2);
  });

  it('shows the info request section when present', () => {
    renderWithIntl(<BookingDetailMain booking={makeBooking()} />);

    expect(screen.getByText('O que foi pedido')).toBeInTheDocument();
    expect(screen.getByText('Enviar mais fotos?')).toBeInTheDocument();
    expect(screen.getByText('Resposta do cliente')).toBeInTheDocument();
    expect(screen.getByText('Claro')).toBeInTheDocument();
  });

  it('shows the info sent badge when the booking is already awaiting info', () => {
    renderWithIntl(<BookingDetailMain booking={makeBooking({ status: 'INFO_REQUESTED' })} />);

    expect(screen.getByText('Info enviada')).toBeInTheDocument();
  });

  it('shows the pt-BR placeholder when a booking photo fails to load', () => {
    renderWithIntl(<BookingDetailMain booking={makeBooking()} />);

    fireEvent.error(screen.getByRole('img', { name: 'Foto antes do serviço 1' }));

    expect(screen.queryByRole('img', { name: 'Foto antes do serviço 1' })).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Foto indisponível' })).toBeInTheDocument();
    expect(screen.getByText('Foto expirada')).toBeInTheDocument();
    // The other photo, still loaded, is unaffected.
    expect(screen.getByRole('img', { name: 'Foto depois do serviço 1' })).toBeInTheDocument();
  });

  it('shows the en placeholder when a booking photo fails to load', () => {
    renderWithIntl(<BookingDetailMain booking={makeBooking()} />, { locale: 'en' });

    fireEvent.error(screen.getByRole('img', { name: 'Before-service photo 1' }));

    expect(screen.getByRole('img', { name: 'Photo unavailable' })).toBeInTheDocument();
    expect(screen.getByText('Photo expired')).toBeInTheDocument();
  });
  it('adds no extra card to a booking with none of the new data, except when it was requested', () => {
    renderWithIntl(<BookingDetailMain booking={makeBooking()} />);

    expect(screen.getByTestId('booking-origin-card')).toBeInTheDocument();
    for (const id of [
      'booking-resources-card',
      'booking-itinerary-card',
      'booking-participants-card',
      'booking-intake-card',
      'booking-addresses-card',
      'booking-cancellation-card',
    ]) {
      expect(screen.queryByTestId(id)).not.toBeInTheDocument();
    }
  });

  it('renders the resources card when the booking has resources', () => {
    renderWithIntl(
      <BookingDetailMain
        booking={makeBooking({
          resources: [
            {
              lineId: 'l-1',
              serviceName: 'Sala',
              resourceType: 'ROOM',
              requirementId: null,
              requirementLabel: null,
              resourceName: 'Sala Aurora',
              origin: 'CUSTOMER_CHOICE',
              quantity: null,
            },
          ],
        })}
      />,
    );

    expect(screen.getByTestId('booking-resources-card')).toBeInTheDocument();
    expect(screen.getByText('Sala Aurora')).toBeInTheDocument();
  });
});
