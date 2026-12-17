// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ServiceIntakeSchemaResponse, StaffServiceResponse } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import { ServiceEditConfigTabPanels } from './ServiceEditConfigTabPanels';

vi.mock('@/features/booking/services/useServices', () => ({
  useUpdateServiceResourceRequirements: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateServiceLegs: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateService: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateServiceBookingPolicy: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePublishServiceIntakeSchema: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateServicePublicPage: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('@/features/booking/hooks/useResources', () => ({
  useResources: () => ({ data: { items: [] } }),
}));

const intakeSchema: ServiceIntakeSchemaResponse = { active: null, history: [] };

const service: StaffServiceResponse = {
  serviceId: 'svc-1',
  name: 'Lavagem Completa',
  description: 'Serviço completo',
  price: { amount: 180, currency: 'BRL' },
  durationMinutes: 60,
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
};

describe('ServiceEditConfigTabPanels', () => {
  it('bars a customer-chosen duration once legs are saved in this session, even though the loaded service had none', () => {
    const noop = vi.fn();
    const { rerender } = renderWithIntl(
      <ServiceEditConfigTabPanels
        activeTab="politicas"
        service={service}
        intakeSchema={intakeSchema}
        onTabDirtyChange={noop}
        onTabActionChange={noop}
      />,
    );
    expect(
      screen.getByRole('option', { name: /Cliente escolhe/ }) as HTMLOptionElement,
    ).not.toBeDisabled();

    rerender(
      <ServiceEditConfigTabPanels
        activeTab="politicas"
        service={service}
        hasLegs
        intakeSchema={intakeSchema}
        onTabDirtyChange={noop}
        onTabActionChange={noop}
      />,
    );

    expect(screen.getByRole('option', { name: /Cliente escolhe/ })).toBeDisabled();
  });

  it('renders all 4 panels mounted, hiding all but the active tab via the hidden attribute', () => {
    renderWithIntl(
      <ServiceEditConfigTabPanels
        activeTab="recursos"
        service={service}
        intakeSchema={intakeSchema}
        onTabDirtyChange={vi.fn()}
        onTabActionChange={vi.fn()}
      />,
    );

    expect(screen.getByRole('tabpanel', { hidden: false })).toHaveAttribute(
      'id',
      'service-edit-tabpanel-recursos',
    );
    expect(document.getElementById('service-edit-tabpanel-politicas')).toHaveAttribute('hidden');
    expect(document.getElementById('service-edit-tabpanel-formulario')).toHaveAttribute('hidden');
    expect(document.getElementById('service-edit-tabpanel-pagina')).toHaveAttribute('hidden');
  });

  it('forwards a dirty-change callback per tab', async () => {
    const user = userEvent.setup();
    const onTabDirtyChange = vi.fn();
    renderWithIntl(
      <ServiceEditConfigTabPanels
        activeTab="recursos"
        service={service}
        intakeSchema={intakeSchema}
        onTabDirtyChange={onTabDirtyChange}
        onTabActionChange={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('resource-mode-legs'));
    expect(onTabDirtyChange).toHaveBeenCalledWith('recursos', true);
  });

  it('registers a Save/Publish action per tab, all at once since every panel stays mounted', () => {
    const onTabActionChange = vi.fn();
    renderWithIntl(
      <ServiceEditConfigTabPanels
        activeTab="recursos"
        service={service}
        intakeSchema={intakeSchema}
        onTabDirtyChange={vi.fn()}
        onTabActionChange={onTabActionChange}
      />,
    );

    const labelByTab = Object.fromEntries(
      onTabActionChange.mock.calls
        .filter(([, action]) => action !== null)
        .map(([tab, action]) => [tab, action.label]),
    );
    expect(labelByTab).toEqual({
      recursos: 'Salvar recursos',
      politicas: 'Salvar políticas',
      formulario: 'Publicar formulário',
      pagina: 'Salvar página pública',
    });
  });

  it('tells the policies panel whether the service has legs, so a customer-chosen duration is only offered to a flat service', () => {
    const legs = [
      {
        id: 'leg-0',
        legIndex: 0,
        name: 'Etapa 1',
        durationMinutes: 20,
        resourceRequirements: [],
        transitionGapAfterMinutes: 0,
      },
      {
        id: 'leg-1',
        legIndex: 1,
        name: 'Etapa 2',
        durationMinutes: 30,
        resourceRequirements: [],
        transitionGapAfterMinutes: 0,
      },
    ];
    const { unmount } = renderWithIntl(
      <ServiceEditConfigTabPanels
        activeTab="politicas"
        service={service}
        intakeSchema={intakeSchema}
        onTabDirtyChange={vi.fn()}
        onTabActionChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('option', { name: 'Cliente escolhe' })).toBeEnabled();
    unmount();

    renderWithIntl(
      <ServiceEditConfigTabPanels
        activeTab="politicas"
        service={{ ...service, legs }}
        intakeSchema={intakeSchema}
        onTabDirtyChange={vi.fn()}
        onTabActionChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('option', { name: 'Cliente escolhe' })).toBeDisabled();
  });
});
