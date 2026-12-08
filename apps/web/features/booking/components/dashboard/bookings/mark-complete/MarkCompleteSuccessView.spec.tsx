// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { StaffBookingDetailResponse } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import { MarkCompleteSuccessView } from './MarkCompleteSuccessView';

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
    loyaltyBalance: 248,
    lines: [
      {
        lineId: 'l-1',
        serviceId: 'svc-1',
        serviceName: 'Lavagem Simples',
        priceAtBooking: { amount: 60, currency: 'BRL' },
        durationMinsAtBooking: 30,
        pointsValueAtBooking: 5,
        requiresPickupAddressAtBooking: false,
        actualPriceCharged: { amount: 60, currency: 'BRL' },
      },
    ],
    totalPrice: { amount: 60, currency: 'BRL' },
    totalActualPrice: { amount: 60, currency: 'BRL' },
    discountPointsUsed: null,
    discountAmount: null,
    totalDurationMins: 30,
    beforeServicePhotoUrls: ['https://cdn.example.com/before.jpg'],
    afterServicePhotoUrls: ['https://cdn.example.com/after.jpg'],
    beforeServicePhotoPaths: [],
    afterServicePhotoPaths: [],
    infoRequestMessage: null,
    infoResponseMessage: null,
    approvedAt: null,
    approvedBy: null,
    completedAt: '2026-06-16T10:50:00.000Z',
    rejectionReason: null,
    statusHistory: [],
    ...overrides,
  };
}

describe('MarkCompleteSuccessView', () => {
  it('renders the completed title and before/after photo sections', () => {
    const booking = makeBooking();
    renderWithIntl(
      <MarkCompleteSuccessView
        booking={booking}
        completedBookingForDisplay={booking}
        linePrices={{ 'l-1': '60' }}
        finalChargedTotal={60}
        showLoyaltyPanel={false}
        pointsUsed={0}
        discountAmount={0}
        totalEarnedPoints={5}
        backHref="/dashboard/bookings"
        refreshFailed={false}
        onRetryRefresh={vi.fn()}
      />,
    );

    expect(screen.getByText('Serviço concluído')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Foto antes do serviço 1' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Foto depois do serviço 1' })).toBeInTheDocument();
  });

  it('omits the after-photos section when there are none', () => {
    const booking = makeBooking({ afterServicePhotoUrls: [] });
    renderWithIntl(
      <MarkCompleteSuccessView
        booking={booking}
        completedBookingForDisplay={booking}
        linePrices={{ 'l-1': '60' }}
        finalChargedTotal={60}
        showLoyaltyPanel={false}
        pointsUsed={0}
        discountAmount={0}
        totalEarnedPoints={5}
        backHref="/dashboard/bookings"
        refreshFailed={false}
        onRetryRefresh={vi.fn()}
      />,
    );

    expect(screen.queryByRole('img', { name: /Foto depois/ })).not.toBeInTheDocument();
  });

  it('says the details could not be refreshed and offers to try again', async () => {
    const booking = makeBooking();
    const onRetryRefresh = vi.fn();
    renderWithIntl(
      <MarkCompleteSuccessView
        booking={booking}
        completedBookingForDisplay={booking}
        linePrices={{ 'l-1': '60' }}
        finalChargedTotal={60}
        showLoyaltyPanel={false}
        pointsUsed={0}
        discountAmount={0}
        totalEarnedPoints={5}
        backHref="/dashboard/bookings"
        refreshFailed
        onRetryRefresh={onRetryRefresh}
      />,
    );

    expect(screen.getByTestId('mark-complete-refresh-error')).toHaveTextContent(
      'O agendamento foi concluído, mas não conseguimos atualizar os detalhes',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    expect(onRetryRefresh).toHaveBeenCalledTimes(1);
  });

  it('shows no refresh notice when the details came back', () => {
    const booking = makeBooking();
    renderWithIntl(
      <MarkCompleteSuccessView
        booking={booking}
        completedBookingForDisplay={booking}
        linePrices={{ 'l-1': '60' }}
        finalChargedTotal={60}
        showLoyaltyPanel={false}
        pointsUsed={0}
        discountAmount={0}
        totalEarnedPoints={5}
        backHref="/dashboard/bookings"
        refreshFailed={false}
        onRetryRefresh={vi.fn()}
      />,
    );

    expect(screen.queryByTestId('mark-complete-refresh-error')).not.toBeInTheDocument();
  });

  it('holds only its buttons in the rail and the mobile bar: no "Este agendamento foi concluído" caption', () => {
    const booking = makeBooking();
    renderWithIntl(
      <MarkCompleteSuccessView
        booking={booking}
        completedBookingForDisplay={booking}
        linePrices={{ 'l-1': '60' }}
        finalChargedTotal={60}
        showLoyaltyPanel={false}
        pointsUsed={0}
        discountAmount={0}
        totalEarnedPoints={5}
        backHref="/dashboard/bookings"
        refreshFailed={false}
        onRetryRefresh={vi.fn()}
      />,
    );

    const aside = document.querySelector('aside') as HTMLElement;
    const bar = document.querySelector('div.fixed.inset-x-0.bottom-0') as HTMLElement;
    for (const rail of [aside, bar]) {
      expect(rail).not.toBeNull();
      expect(within(rail).getByRole('link')).toBeInTheDocument();
      expect(within(rail).queryByText(/Este agendamento foi concluído/)).not.toBeInTheDocument();
      expect(within(rail).queryByText(/Não há mais ações disponíveis/)).not.toBeInTheDocument();
    }
  });
});
