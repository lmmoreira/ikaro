// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { StaffServiceResponse } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import { ServiceCard } from './ServiceCard';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

function makeService(overrides?: Partial<StaffServiceResponse>): StaffServiceResponse {
  return {
    serviceId: 'svc-1',
    name: 'Lavagem Completa',
    description: 'Lavagem externa e interna',
    price: { amount: 180, currency: 'BRL' },
    durationMinutes: 90,
    loyaltyPointsValue: 20,
    requiresPickupAddress: true,
    isActive: true,
    createdAt: '2026-06-01T00:00:00.000Z',
    bookingModel: 'APPOINTMENT',
    resourceRequirements: [],
    bufferAfterMinutes: null,
    tenantDefaultBufferMinutes: 60,
    legs: null,
    classResourceSlots: null,
    publicPagePublished: false,
    publicSlug: null,
    publicProfile: null,
    bookingPolicy: {
      defaultApprovalMode: null,
      manualHoldMinutes: null,
      cancellationWindowHoursOverride: null,
      rescheduleWindowHoursOverride: null,
      minBookingAdvanceHoursOverride: null,
      maxBookingAdvanceDaysOverride: null,
      effectiveMinBookingAdvanceHours: 0,
      effectiveMaxBookingAdvanceDays: 90,
      recurrenceEligible: false,
      recurringHorizonDays: null,
      availabilityAlertEligible: false,
      durationPolicy: 'FIXED',
      durationMinMinutes: null,
      durationMaxMinutes: null,
      durationIncrementMinutes: null,
      pricingPolicy: 'FIXED',
      pricingIncrementMinutes: null,
      pricePerIncrementAmount: null,
      minimumChargeAmount: null,
    },
    ...overrides,
  };
}

describe('ServiceCard', () => {
  it('renders the service summary and links to the edit page', () => {
    renderWithIntl(<ServiceCard service={makeService()} />);

    expect(screen.getByRole('link')).toHaveAttribute('href', '/dashboard/services/svc-1/edit');
    expect(screen.getByRole('heading', { name: 'Lavagem Completa' })).toBeInTheDocument();
    expect(screen.getByText('1h 30min')).toBeInTheDocument();
    expect(screen.getByText('🚗 Coleta')).toBeInTheDocument();
    expect(screen.getByText('20 pts')).toBeInTheDocument();
    expect(screen.getByText('R$ 180,00')).toBeInTheDocument();
    expect(screen.getByText('Ativo')).toBeInTheDocument();
  });

  it('renders inactive services with the inactive badge and dimmed text, never faded by opacity', () => {
    const { container } = renderWithIntl(
      <ServiceCard service={makeService({ isActive: false })} />,
    );

    // opacity on the link would fade the text below 4.5:1 (the badge to about 2.5:1)
    expect(container.querySelector('[class*="opacity-"]')).toBeNull();
    expect(screen.getByRole('heading', { level: 3 })).toHaveClass('text-gray-600');
    expect(screen.getByText('Inativo')).toBeInTheDocument();
  });

  it('keeps the active title in gray-900', () => {
    renderWithIntl(<ServiceCard service={makeService({ isActive: true })} />);

    expect(screen.getByRole('heading', { level: 3 })).toHaveClass('text-gray-900');
  });

  it('draws the icon tile in slate-600 when inactive and keeps the blue tile when active', () => {
    const inactive = renderWithIntl(<ServiceCard service={makeService({ isActive: false })} />);
    const inactiveTile = inactive.container.querySelector('svg')?.parentElement;
    expect(inactiveTile).toHaveClass('bg-slate-100', 'text-slate-600');
    expect(inactiveTile).not.toHaveClass('text-slate-400');
    inactive.unmount();

    const active = renderWithIntl(<ServiceCard service={makeService({ isActive: true })} />);
    expect(active.container.querySelector('svg')?.parentElement).toHaveClass(
      'bg-blue-50',
      'text-blue-600',
    );
  });

  it('renders the Turma badge iff bookingModel is SESSION', () => {
    renderWithIntl(<ServiceCard service={makeService({ bookingModel: 'SESSION' })} />);
    expect(screen.getByText('Turma')).toHaveClass('border-tone-blue-edge', 'bg-tone-blue-wash');
  });

  it('names a tone for every chip instead of passing a colour', () => {
    renderWithIntl(<ServiceCard service={makeService({ requiresPickupAddress: true })} />);

    expect(screen.getByText('🚗 Coleta')).toHaveClass(
      'border-tone-violet-edge',
      'bg-tone-violet-wash',
    );
    expect(screen.getByText('20 pts')).toHaveClass('border-tone-amber-edge', 'bg-tone-amber-wash');
    expect(screen.getByText('Ativo')).toHaveClass('bg-tone-green-tint', 'text-tone-green-ink');
  });

  it('draws the inactive chip in the slate tone', () => {
    renderWithIntl(<ServiceCard service={makeService({ isActive: false })} />);

    expect(screen.getByText('Inativo')).toHaveClass('bg-tone-slate-tint', 'text-tone-slate-ink');
  });

  it('does not render the Turma badge for APPOINTMENT services', () => {
    renderWithIntl(<ServiceCard service={makeService({ bookingModel: 'APPOINTMENT' })} />);
    expect(screen.queryByText('Turma')).not.toBeInTheDocument();
  });
});
