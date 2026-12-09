// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffServiceResponse } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { renderWithIntl } from '@/test-utils';
import { ServiceDeactivatePage } from './ServiceDeactivatePage';

const routerPush = vi.fn();
const mockDeactivateService = vi.fn();
const mockSetTopbarBadge = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush }),
}));

vi.mock('@/shells/dashboard/components/topbar-status-context', () => ({
  useDashboardTopbarStatus: () => ({ setTopbarBadge: mockSetTopbarBadge }),
}));

vi.mock('@/features/booking/services/useServices', () => ({
  useDeactivateService: () => ({
    mutateAsync: mockDeactivateService,
    isPending: false,
  }),
}));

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

describe('ServiceDeactivatePage', () => {
  beforeEach(() => {
    routerPush.mockReset();
    mockDeactivateService.mockReset();
    mockSetTopbarBadge.mockReset();
  });

  it('renders the confirmation content and cancel link', () => {
    renderWithIntl(<ServiceDeactivatePage service={service} />);

    expect(screen.getByText('Desativar serviço?')).toBeInTheDocument();
    expect(screen.getByText('Lavagem Completa')).toBeInTheDocument();
    const meta = screen.getByText(
      (_, element) =>
        element?.tagName === 'P' &&
        element.classList.contains('mt-1') &&
        Boolean(element.textContent?.includes('1h')),
    );
    expect(meta).toHaveTextContent('1h');
    expect(meta).toHaveTextContent('20 pts');
    const cancelLinks = screen.getAllByRole('link', { name: 'Cancelar' });
    expect(cancelLinks).toHaveLength(2);
    expect(cancelLinks[0]).toHaveAttribute('href', '/dashboard/services/svc-1/edit');
  });

  it('says the reversibility once, in the card, and not in the desktop pane or the mobile bar', () => {
    renderWithIntl(<ServiceDeactivatePage service={service} />);

    const intro = 'Esta ação pode ser revertida editando o serviço novamente.';
    expect(screen.getAllByText(intro)).toHaveLength(1);
    for (const pane of ['action-pane-desktop', 'action-pane-mobile']) {
      expect(screen.getByTestId(pane)).not.toHaveTextContent(intro);
    }
  });

  it('shows the service as Ativo in the topbar and Inativo once it is deactivated', async () => {
    const user = userEvent.setup();
    mockDeactivateService.mockResolvedValue(undefined);

    renderWithIntl(<ServiceDeactivatePage service={service} />);
    expect(mockSetTopbarBadge).toHaveBeenLastCalledWith({ label: 'Ativo', tone: 'success' });

    await user.click(screen.getAllByRole('button', { name: 'Confirmar desativação' })[0]);

    expect(mockSetTopbarBadge).toHaveBeenLastCalledWith({ label: 'Inativo', tone: 'slate' });
  });

  it('shows the service as Active, then Inactive once deactivated, in English too', async () => {
    const user = userEvent.setup();
    mockDeactivateService.mockResolvedValue(undefined);

    renderWithIntl(<ServiceDeactivatePage service={service} />, { locale: 'en' });
    expect(mockSetTopbarBadge).toHaveBeenLastCalledWith({ label: 'Active', tone: 'success' });

    await user.click(screen.getAllByRole('button', { name: 'Confirm deactivation' })[0]);

    expect(mockSetTopbarBadge).toHaveBeenLastCalledWith({ label: 'Inactive', tone: 'slate' });
  });

  it('clears the topbar badge when it unmounts', () => {
    const { unmount } = renderWithIntl(<ServiceDeactivatePage service={service} />);

    unmount();

    expect(mockSetTopbarBadge).toHaveBeenLastCalledWith(null);
  });

  it('submits the deactivation and redirects back to the list', async () => {
    const user = userEvent.setup();
    mockDeactivateService.mockResolvedValue(undefined);

    renderWithIntl(<ServiceDeactivatePage service={service} />);

    await user.click(screen.getAllByRole('button', { name: 'Confirmar desativação' })[0]);

    expect(mockDeactivateService).toHaveBeenCalledWith('svc-1');
    expect(routerPush).toHaveBeenCalledWith('/dashboard/services');
  });

  it('shows the backend-resolved message under the buttons when deactivation fails', async () => {
    const user = userEvent.setup();
    mockDeactivateService.mockRejectedValue(
      new ApiError(500, 'server-error', { code: 'MONEY_AMOUNT_INVALID' }),
    );

    renderWithIntl(<ServiceDeactivatePage service={service} />);

    await user.click(screen.getAllByRole('button', { name: 'Confirmar desativação' })[0]);

    const alerts = await screen.findAllByRole('alert');
    for (const alert of alerts) expect(alert).toHaveTextContent('O valor informado é inválido.');
    expect(
      screen.queryByText('Erro ao desativar serviço. Tente novamente.'),
    ).not.toBeInTheDocument();
    expect(routerPush).not.toHaveBeenCalled();
  });

  it('renders no message before a failure and redirects without one on success', async () => {
    const user = userEvent.setup();
    mockDeactivateService.mockResolvedValue(undefined);

    renderWithIntl(<ServiceDeactivatePage service={service} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Confirmar desativação' })[0]);

    await waitFor(() => expect(routerPush).toHaveBeenCalledWith('/dashboard/services'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
