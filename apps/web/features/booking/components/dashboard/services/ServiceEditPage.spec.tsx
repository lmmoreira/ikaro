// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServiceIntakeSchemaResponse, StaffServiceResponse } from '@ikaro/types';
import { ApiError } from '@/shared/lib/api/errors';
import { renderWithIntl } from '@/test-utils';
import { ServiceEditPage } from './ServiceEditPage';
import { expectTopbarBadge } from '@/shells/dashboard/components/topbar-status-badge.fixture';

const routerPush = vi.fn();
const mockUpdateService = vi.fn();
const mockActivateService = vi.fn();
const badgeSlot = document.createElement('div');
const mockSetOnBackOverride = vi.fn();

const mockRouterReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush, replace: mockRouterReplace }),
}));

vi.mock('@/features/booking/services/useServices', () => ({
  useUpdateService: () => ({
    mutateAsync: mockUpdateService,
    isPending: false,
  }),
  useActivateService: () => ({
    mutateAsync: mockActivateService,
    isPending: false,
  }),
  useUpdateServiceResourceRequirements: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateServiceLegs: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateServiceBookingPolicy: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePublishServiceIntakeSchema: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateServicePublicPage: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('@/features/booking/hooks/useResources', () => ({
  useResources: () => ({ data: { items: [] } }),
}));

vi.mock('@/shells/dashboard/components/topbar-status-context', () => ({
  useDashboardTopbarStatus: () => ({
    badgeSlot,
    setOnBackOverride: mockSetOnBackOverride,
  }),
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

// service-edit-tab / service-edit-tab-dirty-dot stay static (E2E-3) — disambiguated by the
// sibling data-tab attribute instead of a template-literal testid.
function getTabButton(container: HTMLElement, tab: string): HTMLElement {
  const el = container.querySelector(`[data-testid="service-edit-tab"][data-tab="${tab}"]`);
  if (!el) throw new Error(`No tab button found for tab=${tab}`);
  return el as HTMLElement;
}

function getTabDirtyDot(container: HTMLElement, tab: string): HTMLElement | null {
  return container.querySelector(`[data-testid="service-edit-tab-dirty-dot"][data-tab="${tab}"]`);
}

describe('ServiceEditPage', () => {
  beforeEach(() => {
    routerPush.mockReset();
    mockRouterReplace.mockReset();
    mockUpdateService.mockReset();
    mockActivateService.mockReset();
    badgeSlot.replaceChildren();
    mockSetOnBackOverride.mockReset();
  });

  it('renders the prefilled form and danger zone for active services', () => {
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    expect(screen.getByLabelText('Nome do serviço')).toHaveValue('Lavagem Completa');
    expect(screen.getByLabelText('Descrição')).toHaveValue('Serviço completo');
    expect(screen.getByLabelText('Preço')).toHaveDisplayValue('180');
    expect(screen.getByLabelText('Duração')).toHaveDisplayValue('60');
    expect(screen.getByLabelText('Pontos de fidelidade')).toHaveValue(20);
    expect(screen.getByText('Só afeta novos agendamentos')).toBeInTheDocument();
    const deactivateLinks = screen.getAllByRole('link', { name: 'Desativar serviço' });
    expect(deactivateLinks).toHaveLength(1);
    expect(deactivateLinks[0]).toHaveAttribute('href', '/dashboard/services/svc-1/deactivate');
    expectTopbarBadge(badgeSlot, 'Ativo', 'success');
  });

  it('shows the service as Active in the topbar in English too', () => {
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />, {
      locale: 'en',
    });

    expectTopbarBadge(badgeSlot, 'Active', 'success');
  });

  it('clears the topbar badge when it unmounts', () => {
    const { unmount } = renderWithIntl(
      <ServiceEditPage service={service} intakeSchema={intakeSchema} />,
    );

    unmount();

    expect(badgeSlot).toBeEmptyDOMElement();
  });

  it('shows a legged service duration as read-only, computed from its legs', () => {
    renderWithIntl(
      <ServiceEditPage
        service={{
          ...service,
          durationMinutes: 80,
          legs: [
            {
              id: 'leg-0',
              legIndex: 0,
              name: 'Sauna',
              durationMinutes: 20,
              resourceRequirements: [],
              transitionGapAfterMinutes: 10,
            },
            {
              id: 'leg-1',
              legIndex: 1,
              name: 'Massagem',
              durationMinutes: 50,
              resourceRequirements: [],
              transitionGapAfterMinutes: 0,
            },
          ],
        }}
        intakeSchema={intakeSchema}
      />,
    );

    expect(screen.getByTestId('service-duration-input')).toHaveDisplayValue('80');
    expect(screen.getByTestId('service-duration-input')).toHaveAttribute('readonly');
    expect(screen.getByTestId('service-duration-locked-hint')).toBeInTheDocument();
  });

  it('keeps a flat service duration editable', () => {
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    expect(screen.getByTestId('service-duration-input')).not.toHaveAttribute('readonly');
  });

  it('hides the danger zone for inactive services', () => {
    renderWithIntl(
      <ServiceEditPage
        service={{
          ...service,
          isActive: false,
        }}
        intakeSchema={intakeSchema}
      />,
    );

    expect(screen.queryByRole('link', { name: 'Desativar serviço' })).not.toBeInTheDocument();
  });

  it('submits the service update and stays on the edit page (no redirect to the list)', async () => {
    const user = userEvent.setup();
    mockUpdateService.mockResolvedValue({ id: 'svc-1' });

    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    await user.clear(screen.getByLabelText('Nome do serviço'));
    await user.type(screen.getByLabelText('Nome do serviço'), 'Lavagem Premium');
    await user.click(screen.getAllByRole('button', { name: 'Salvar alterações' })[0]);

    expect(mockUpdateService).toHaveBeenCalledWith({
      id: 'svc-1',
      body: {
        name: 'Lavagem Premium',
        description: 'Serviço completo',
        priceAmount: 180,
        durationMinutes: 60,
        loyaltyPointsValue: 20,
        requiresPickupAddress: true,
      },
    });
    expect(routerPush).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Nome do serviço')).toBeInTheDocument();
  });

  it('confirms a Detalhes save in the pane and clears the message on the next edit', async () => {
    const user = userEvent.setup();
    mockUpdateService.mockResolvedValue({ id: 'svc-1' });

    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    await user.type(screen.getByLabelText('Nome do serviço'), ' Premium');
    await user.click(screen.getAllByRole('button', { name: 'Salvar alterações' })[0]);

    expect(await screen.findByTestId('form-feedback')).toHaveTextContent('Alterações salvas');
    expect(screen.getByTestId('form-feedback')).toHaveTextContent(
      'Os dados do serviço foram atualizados.',
    );

    await user.type(screen.getByLabelText('Nome do serviço'), '!');
    expect(screen.queryByTestId('form-feedback')).not.toBeInTheDocument();
  });

  it('explains a rejected Detalhes save in the pane and does not call the API', async () => {
    const user = userEvent.setup();
    mockUpdateService.mockClear();

    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    await user.clear(screen.getByLabelText('Nome do serviço'));
    await user.click(screen.getAllByRole('button', { name: 'Salvar alterações' })[0]);

    expect(await screen.findByTestId('form-feedback')).toHaveTextContent(
      'Revise os campos destacados para salvar.',
    );
    expect(screen.getByTestId('form-feedback')).toHaveTextContent('Não foi possível salvar');
    expect(mockUpdateService).not.toHaveBeenCalled();
  });

  it('keeps the Detalhes failure out of the form body (no inline submit error)', async () => {
    const user = userEvent.setup();
    mockUpdateService.mockRejectedValue(new ApiError(500, 'Internal error'));

    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    await user.type(screen.getByLabelText('Nome do serviço'), ' Premium');
    await user.click(screen.getAllByRole('button', { name: 'Salvar alterações' })[0]);

    await screen.findByTestId('form-feedback');
    expect(screen.queryByTestId('service-submit-error')).not.toBeInTheDocument();
  });

  it('shows the deactivated-service message when the backend rejects the update by code', async () => {
    const user = userEvent.setup();
    mockUpdateService.mockRejectedValue(
      new ApiError(409, 'Cannot update a deactivated service', {
        code: 'BOOKING_SERVICE_DEACTIVATED',
      }),
    );

    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    await user.clear(screen.getByLabelText('Nome do serviço'));
    await user.type(screen.getByLabelText('Nome do serviço'), 'Lavagem Premium');
    await user.click(screen.getAllByRole('button', { name: 'Salvar alterações' })[0]);

    expect(await screen.findByTestId('form-feedback')).toHaveTextContent(
      'Este serviço está desativado e não pode ser atualizado.',
    );
  });

  it('shows the generic fallback message when the backend returns no code', async () => {
    const user = userEvent.setup();
    mockUpdateService.mockRejectedValue(new ApiError(500, 'Internal error'));

    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    await user.clear(screen.getByLabelText('Nome do serviço'));
    await user.type(screen.getByLabelText('Nome do serviço'), 'Lavagem Premium');
    await user.click(screen.getAllByRole('button', { name: 'Salvar alterações' })[0]);

    expect(await screen.findByTestId('form-feedback')).toHaveTextContent(
      'Algo deu errado. Tente novamente.',
    );
  });

  it('shows an activate action for inactive services and updates the top bar after activation', async () => {
    const user = userEvent.setup();
    mockActivateService.mockResolvedValue({ id: 'svc-1', isActive: true });

    renderWithIntl(
      <ServiceEditPage
        service={{
          ...service,
          isActive: false,
        }}
        intakeSchema={intakeSchema}
      />,
    );

    expect(screen.getByText('Serviço inativo')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Ativar serviço' })).toHaveLength(2);

    await user.click(screen.getAllByRole('button', { name: 'Ativar serviço' })[0]);

    expect(mockActivateService).toHaveBeenCalledWith('svc-1');
    expectTopbarBadge(badgeSlot, 'Ativo', 'success');
    expect(screen.getAllByRole('button', { name: 'Salvar alterações' })[0]).toBeInTheDocument();
  });

  it('blocks save when the service is inactive', async () => {
    renderWithIntl(
      <ServiceEditPage
        service={{
          ...service,
          isActive: false,
        }}
        intakeSchema={intakeSchema}
      />,
    );

    fireEvent.submit(screen.getByLabelText('Nome do serviço').closest('form')!);

    expect(await screen.findByTestId('form-feedback')).toHaveTextContent(
      'Ative este serviço antes de salvar alterações.',
    );
    expect(mockUpdateService).not.toHaveBeenCalled();
  });

  it('renders all 5 tabs, with Detalhes active by default', () => {
    const { container } = renderWithIntl(
      <ServiceEditPage service={service} intakeSchema={intakeSchema} />,
    );

    expect(getTabButton(container, 'detalhes')).toHaveAttribute('aria-selected', 'true');
    expect(getTabButton(container, 'recursos')).toHaveAttribute('aria-selected', 'false');
    expect(getTabButton(container, 'politicas')).toBeInTheDocument();
    expect(getTabButton(container, 'formulario')).toBeInTheDocument();
    expect(getTabButton(container, 'pagina')).toBeInTheDocument();
  });

  it('switches tabs and renders the Recursos panel', async () => {
    const user = userEvent.setup();
    const { container } = renderWithIntl(
      <ServiceEditPage service={service} intakeSchema={intakeSchema} />,
    );

    await user.click(getTabButton(container, 'recursos'));
    expect(getTabButton(container, 'recursos')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('resource-mode-flat')).toBeInTheDocument();
  });

  it('keeps an unsaved Recursos draft when switching away and back (panels stay mounted)', async () => {
    const user = userEvent.setup();
    const { container } = renderWithIntl(
      <ServiceEditPage service={service} intakeSchema={intakeSchema} />,
    );

    await user.click(getTabButton(container, 'recursos'));
    const bufferInput = screen.getByTestId('resource-buffer-input');
    await user.clear(bufferInput);
    await user.type(bufferInput, '45');

    await user.click(getTabButton(container, 'detalhes'));
    await user.click(getTabButton(container, 'recursos'));

    expect(screen.getByTestId('resource-buffer-input')).toHaveValue(45);
  });

  it('swaps the sticky action to the active tab: Detalhes save, then Salvar recursos / políticas, Publicar formulário', async () => {
    const user = userEvent.setup();
    const { container } = renderWithIntl(
      <ServiceEditPage service={service} intakeSchema={intakeSchema} />,
    );

    expect(screen.getByTestId('service-desktop-save-button')).toBeInTheDocument();
    expect(screen.queryByTestId('service-desktop-tab-action')).not.toBeInTheDocument();

    await user.click(getTabButton(container, 'recursos'));
    expect(screen.queryByTestId('service-desktop-save-button')).not.toBeInTheDocument();
    expect(screen.getByTestId('service-desktop-tab-action')).toHaveTextContent('Salvar recursos');
    expect(screen.getByTestId('service-mobile-tab-action')).toHaveTextContent('Salvar recursos');

    await user.click(getTabButton(container, 'politicas'));
    expect(screen.getByTestId('service-desktop-tab-action')).toHaveTextContent('Salvar políticas');

    await user.click(getTabButton(container, 'formulario'));
    expect(screen.getByTestId('service-desktop-tab-action')).toHaveTextContent(
      'Publicar formulário',
    );
    expect(screen.getByTestId('service-cancel-desktop-link')).toBeInTheDocument();
  });

  it('renders no inline Save/Publish button inside the config panels', () => {
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    expect(screen.queryByTestId('resource-requirements-save')).not.toBeInTheDocument();
    expect(screen.queryByTestId('policy-save')).not.toBeInTheDocument();
    expect(screen.queryByTestId('intake-publish')).not.toBeInTheDocument();
  });

  it('saves the Políticas tab from the sticky action and clears its dirty dot', async () => {
    const user = userEvent.setup();
    const { container } = renderWithIntl(
      <ServiceEditPage service={service} intakeSchema={intakeSchema} />,
    );

    await user.click(getTabButton(container, 'politicas'));
    await user.selectOptions(screen.getByTestId('policy-duration-policy'), 'CUSTOMER_SELECTED');
    await user.type(screen.getByTestId('policy-duration-min'), '30');
    await user.type(screen.getByTestId('policy-duration-max'), '120');
    await user.type(screen.getByTestId('policy-duration-increment'), '15');
    expect(getTabDirtyDot(container, 'politicas')).toBeInTheDocument();

    await user.click(screen.getByTestId('service-desktop-tab-action'));

    expect(await screen.findByTestId('form-feedback')).toHaveTextContent(
      'As políticas do serviço foram atualizadas.',
    );
  });

  it('shows the pickup-address recurrence hint only for the saved value, not the unsaved toggle', async () => {
    const user = userEvent.setup();
    mockUpdateService.mockResolvedValue({ id: 'svc-1' });
    renderWithIntl(
      <ServiceEditPage
        service={{ ...service, requiresPickupAddress: false }}
        intakeSchema={intakeSchema}
      />,
    );

    await user.click(screen.getByTestId('service-pickup-switch'));
    await user.click(screen.getByRole('tab', { name: 'Políticas de reserva' }));
    expect(screen.queryByTestId('policy-recurrence-hint')).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Detalhes' }));
    await user.click(screen.getAllByRole('button', { name: 'Salvar alterações' })[0]);
    await user.click(screen.getByRole('tab', { name: 'Políticas de reserva' }));

    expect(screen.getByTestId('policy-recurrence-hint')).toHaveTextContent('endereço de coleta');
  });

  it('marks the Detalhes tab dirty when a field changes, and clears it on save', async () => {
    const user = userEvent.setup();
    mockUpdateService.mockResolvedValue({ id: 'svc-1' });
    const { container } = renderWithIntl(
      <ServiceEditPage service={service} intakeSchema={intakeSchema} />,
    );

    await user.type(screen.getByLabelText('Nome do serviço'), 'X');
    expect(getTabDirtyDot(container, 'detalhes')).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Salvar alterações' })[0]);
    expect(getTabDirtyDot(container, 'detalhes')).not.toBeInTheDocument();
  });

  it('keeps Detalhes dirty when a newer edit lands while an earlier save is still pending', async () => {
    const user = userEvent.setup();
    let resolveSave: (value: { id: string }) => void = () => {};
    mockUpdateService.mockReturnValue(
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
    );
    const { container } = renderWithIntl(
      <ServiceEditPage service={service} intakeSchema={intakeSchema} />,
    );

    await user.type(screen.getByLabelText('Nome do serviço'), 'X');
    await user.click(screen.getAllByRole('button', { name: 'Salvar alterações' })[0]);

    // A second edit lands while the first save is still in flight.
    await user.type(screen.getByLabelText('Nome do serviço'), 'Y');

    resolveSave({ id: 'svc-1' });
    await screen.findAllByRole('button', { name: 'Salvar alterações' });

    expect(getTabDirtyDot(container, 'detalhes')).toBeInTheDocument();
  });

  it('registers an onBackOverride callback with the topbar status context', () => {
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);
    expect(mockSetOnBackOverride).toHaveBeenCalledWith(expect.any(Function));
  });

  it('opens the discard dialog instead of navigating when the cancel link is clicked while dirty', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    await user.type(screen.getByLabelText('Nome do serviço'), 'X');
    await user.click(screen.getByTestId('service-cancel-desktop-link'));

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    expect(routerPush).not.toHaveBeenCalled();
  });

  it('"Continuar editando" closes the discard dialog and keeps the edit', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    await user.type(screen.getByLabelText('Nome do serviço'), 'X');
    await user.click(screen.getByTestId('service-cancel-desktop-link'));
    await user.click(screen.getByRole('button', { name: 'Continuar editando' }));

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nome do serviço')).toHaveValue(`${service.name}X`);
    expect(routerPush).not.toHaveBeenCalled();
  });

  it('opens the discard dialog for an unsaved Recursos edit even after switching to another tab', async () => {
    const user = userEvent.setup();
    const { container } = renderWithIntl(
      <ServiceEditPage service={service} intakeSchema={intakeSchema} />,
    );

    await user.click(getTabButton(container, 'recursos'));
    await user.type(screen.getByTestId('resource-buffer-input'), '45');
    await user.click(getTabButton(container, 'politicas'));
    await user.click(screen.getByTestId('service-cancel-desktop-link'));

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    expect(routerPush).not.toHaveBeenCalled();
  });

  it('"Descartar alterações" navigates back to the services list', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    await user.type(screen.getByLabelText('Nome do serviço'), 'X');
    await user.click(screen.getByTestId('service-cancel-desktop-link'));
    await user.click(screen.getByTestId('service-discard-confirm'));

    expect(routerPush).toHaveBeenCalledWith('/dashboard/services');
  });

  it('opens the discard dialog from the topbar back override while dirty, and navigates directly when clean', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);
    // The component registers `() => () => {…}` (a state-updater wrapper) — call the wrapper once
    // to get the literal back handler the topbar would invoke.
    const readBack = (): (() => void) => {
      const wrapper = mockSetOnBackOverride.mock.calls
        .map(([fn]) => fn)
        .filter((fn): fn is () => () => void => typeof fn === 'function')
        .at(-1)!;
      return wrapper();
    };

    act(() => readBack()());
    expect(routerPush).toHaveBeenCalledWith('/dashboard/services');
    routerPush.mockClear();

    await user.type(screen.getByLabelText('Nome do serviço'), 'X');
    act(() => readBack()());

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    expect(routerPush).not.toHaveBeenCalled();
  });

  it('does not open the dialog when navigating away with nothing dirty', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    await user.click(screen.getByTestId('service-cancel-desktop-link'));

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
  });

  it('shows the created success in the Detalhes pane and cleans the url once', () => {
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} justCreated />);

    const statuses = screen.getAllByRole('status');
    expect(statuses.length).toBeGreaterThan(0);
    for (const status of statuses) expect(status).toHaveTextContent('Serviço criado!');
    expect(screen.queryByTestId('service-created-banner')).not.toBeInTheDocument();
    expect(mockRouterReplace).toHaveBeenCalledTimes(1);
    expect(mockRouterReplace).toHaveBeenCalledWith(
      `/dashboard/services/${service.serviceId}/edit`,
      {
        scroll: false,
      },
    );
  });

  it('keeps the created success until the next edit, then drops it', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} justCreated />);
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);

    await user.type(screen.getByLabelText('Nome do serviço'), 'x');

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('drops the created success when another tab is edited, and it stays gone back on Detalhes', async () => {
    const user = userEvent.setup();
    const { container } = renderWithIntl(
      <ServiceEditPage service={service} intakeSchema={intakeSchema} justCreated />,
    );
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);

    await user.click(getTabButton(container, 'recursos'));
    await user.clear(screen.getByTestId('resource-buffer-input'));
    await user.type(screen.getByTestId('resource-buffer-input'), '45');
    await user.click(getTabButton(container, 'detalhes'));

    expect(screen.queryByText('Serviço criado!')).not.toBeInTheDocument();
  });

  it('drops the created success when another tab is saved without an edit', async () => {
    const user = userEvent.setup();
    const { container } = renderWithIntl(
      <ServiceEditPage service={service} intakeSchema={intakeSchema} justCreated />,
    );
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);

    await user.click(getTabButton(container, 'politicas'));
    await user.click(screen.getByTestId('service-desktop-tab-action'));
    expect(await screen.findByTestId('form-feedback')).toHaveTextContent(
      'As políticas do serviço foram atualizadas.',
    );
    await user.click(getTabButton(container, 'detalhes'));

    expect(screen.queryByText('Serviço criado!')).not.toBeInTheDocument();
  });

  it('shows no created success without the query flag', () => {
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(mockRouterReplace).not.toHaveBeenCalled();
  });

  it('marks and focuses the Detalhes field the backend points at, with a form-level message', async () => {
    const user = userEvent.setup();
    mockUpdateService.mockRejectedValue(
      new ApiError(422, 'Invalid name', { code: 'BOOKING_SERVICE_NAME_REQUIRED', field: 'name' }),
    );
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    await user.type(screen.getByLabelText('Nome do serviço'), 'x');
    await user.click(screen.getAllByTestId('service-desktop-save-button')[0]);

    const nameInput = screen.getByTestId('service-name-input');
    await waitFor(() => expect(nameInput).toHaveAttribute('aria-invalid', 'true'));
    await waitFor(() => expect(nameInput).toHaveFocus());
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent('O nome do serviço é obrigatório.');
  });

  it('falls back to the form-level message for a field the Detalhes tab does not have', async () => {
    const user = userEvent.setup();
    mockUpdateService.mockRejectedValue(
      new ApiError(422, 'Invalid', { code: 'MONEY_AMOUNT_INVALID', field: 'unknownField' }),
    );
    renderWithIntl(<ServiceEditPage service={service} intakeSchema={intakeSchema} />);

    await user.type(screen.getByLabelText('Nome do serviço'), 'x');
    await user.click(screen.getAllByTestId('service-desktop-save-button')[0]);

    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent(
      'O valor informado é inválido.',
    );
    expect(screen.getByTestId('service-name-input')).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('exposes all 5 tabs even when the service is inactive', () => {
    const { container } = renderWithIntl(
      <ServiceEditPage service={{ ...service, isActive: false }} intakeSchema={intakeSchema} />,
    );

    expect(getTabButton(container, 'detalhes')).toBeInTheDocument();
    expect(getTabButton(container, 'recursos')).toBeInTheDocument();
    expect(getTabButton(container, 'politicas')).toBeInTheDocument();
    expect(getTabButton(container, 'formulario')).toBeInTheDocument();
    expect(getTabButton(container, 'pagina')).toBeInTheDocument();
  });

  it('opens the Página pública tab and keeps its draft when switching away and back (TD56-S03)', async () => {
    const user = userEvent.setup();
    const { container } = renderWithIntl(
      <ServiceEditPage service={service} intakeSchema={intakeSchema} />,
    );

    await user.click(getTabButton(container, 'pagina'));
    await user.type(screen.getByTestId('public-page-preparation'), 'Chegue cedo');
    expect(
      getTabButton(container, 'pagina').querySelector('[data-testid="service-edit-tab-dirty-dot"]'),
    ).toBeInTheDocument();

    await user.click(getTabButton(container, 'detalhes'));
    await user.click(getTabButton(container, 'pagina'));

    expect(screen.getByTestId('public-page-preparation')).toHaveValue('Chegue cedo');
    expect(screen.getByTestId('service-desktop-tab-action')).toHaveTextContent(
      'Salvar página pública',
    );
  });
});
