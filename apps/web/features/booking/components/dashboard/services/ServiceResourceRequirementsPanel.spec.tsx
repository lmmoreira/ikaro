// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import type {
  ResourceRequirementItem,
  ResourceRequirementRequestItem,
  ResourceResponse,
  ServiceLegItem,
  ServiceLegRequestItem,
  UpdateServiceLegsRequest,
  UpdateServiceResourceRequirementsRequest,
} from '@ikaro/types';
import type { ServiceTabAction } from '@/features/booking/types/service';
import { renderWithIntl, TabActionFeedback } from '@/test-utils';
import { ApiError } from '@/shared/lib/api/errors';
import { ServiceResourceRequirementsPanel } from './ServiceResourceRequirementsPanel';

// The panel no longer draws its own Save/Publish button — it registers the action with
// ServiceEditPage's sticky action panel. This harness plays that role so the panel's own
// behavior (validation, in-flight state, dirty tracking) stays testable in isolation.
function ResourcePanelWithAction(
  props: Omit<Parameters<typeof ServiceResourceRequirementsPanel>[0], 'onActionChange'>,
) {
  const [action, setAction] = useState<ServiceTabAction | null>(null);
  return (
    <>
      <ServiceResourceRequirementsPanel {...props} onActionChange={setAction} />
      <button
        type="button"
        data-testid="resource-requirements-save"
        disabled={action === null || action.disabled || action.pending}
        onClick={action?.onSubmit}
      >
        {action?.label}
      </button>
      <TabActionFeedback feedback={action?.feedback} />
    </>
  );
}

// What the server answers: the rows it was sent, each with an id (kept when sent, minted when not).
function serverRequirements(
  requirements: readonly ResourceRequirementRequestItem[],
  prefix = 'minted',
): ResourceRequirementItem[] {
  return requirements.map((requirement, index) => ({
    id: requirement.id ?? `${prefix}-${index}`,
    label: requirement.label ?? null,
    type: requirement.type,
    selectionMode: requirement.selectionMode,
    resourcePoolIds: requirement.resourcePoolIds ?? null,
    requiredQuantity: requirement.requiredQuantity ?? 1,
  }));
}

function serverLegs(legs: readonly ServiceLegRequestItem[]): ServiceLegItem[] {
  return legs.map((leg) => ({
    id: leg.id ?? `leg-${leg.legIndex}`,
    legIndex: leg.legIndex,
    name: leg.name,
    durationMinutes: leg.durationMinutes,
    resourceRequirements: serverRequirements(leg.resourceRequirements, `leg${leg.legIndex}-minted`),
    transitionGapAfterMinutes: leg.transitionGapAfterMinutes ?? 0,
  }));
}

const resourceRequirementsMutateAsync = vi.fn();
const legsMutateAsync = vi.fn();
const updateServiceMutateAsync = vi.fn().mockResolvedValue({});
interface UseResourcesMockResult {
  readonly data: { items: unknown[] } | undefined;
  readonly isLoading: boolean;
  readonly isError: boolean;
}
const useResourcesMock = vi.fn<() => UseResourcesMockResult>(() => ({
  data: { items: [] },
  isLoading: false,
  isError: false,
}));

vi.mock('@/features/booking/hooks/useResources', () => ({
  useResources: () => useResourcesMock(),
}));

vi.mock('@/features/booking/services/useServices', async () => {
  const { useState: useMockState } = await import('react');
  return {
    // Like React Query's mutation, `isPending` is true from the call until the promise settles.
    useUpdateServiceResourceRequirements: () => {
      const [isPending, setPending] = useMockState(false);
      return {
        isPending,
        mutateAsync: async (args: unknown) => {
          setPending(true);
          try {
            return await resourceRequirementsMutateAsync(args);
          } finally {
            setPending(false);
          }
        },
      };
    },
    useUpdateServiceLegs: () => ({ mutateAsync: legsMutateAsync, isPending: false }),
    useUpdateService: () => ({ mutateAsync: updateServiceMutateAsync, isPending: false }),
  };
});

function staff(id: string): ResourceResponse {
  return {
    id,
    type: 'STAFF',
    refId: null,
    name: `Staff ${id}`,
    workingHours: null,
    turnoverMinutes: 0,
    maxCapacity: null,
    isActive: true,
  };
}

function stubActiveStaff(...ids: string[]): void {
  useResourcesMock.mockReturnValue({
    data: { items: ids.map(staff) },
    isLoading: false,
    isError: false,
  });
}

beforeEach(() => {
  resourceRequirementsMutateAsync.mockReset();
  resourceRequirementsMutateAsync.mockImplementation(
    async ({ id, body }: { id: string; body: UpdateServiceResourceRequirementsRequest }) => ({
      id,
      resourceRequirements: serverRequirements(body.resourceRequirements),
    }),
  );
  legsMutateAsync.mockReset();
  legsMutateAsync.mockImplementation(
    async ({ id, body }: { id: string; body: UpdateServiceLegsRequest }) => ({
      id,
      legs: serverLegs(body.legs),
      totalSpanMinutes: 0,
    }),
  );
  updateServiceMutateAsync.mockClear();
  useResourcesMock.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
});

// data-testid stays static across all 3 resource-type rows (E2E-3) — disambiguated by the
// sibling data-resource-type attribute instead.
function getResourceTypeCheckbox(container: HTMLElement, type: string): HTMLElement {
  const el = container.querySelector(
    `[data-testid="resource-type-checkbox"][data-resource-type="${type}"]`,
  );
  if (!el) throw new Error(`No resource-type checkbox found for type=${type}`);
  return el as HTMLElement;
}

describe('ServiceResourceRequirementsPanel', () => {
  it('starts with the mode picker card, with no loose label before it', () => {
    const { container } = renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={10}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
      />,
    );

    const first = container.firstElementChild?.firstElementChild;
    expect(first).toHaveClass('shadow-sm');
    expect(first).toContainElement(screen.getByTestId('resource-mode-flat'));
    expect(container.querySelector(':scope > div > label')).toBeNull();
  });

  it('shows the empty state when no resource types are checked', () => {
    renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={10}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
      />,
    );

    expect(screen.getByTestId('resource-empty-state')).toBeInTheDocument();
  });

  it('checking a resource type marks the tab dirty and clears the empty state', async () => {
    const user = userEvent.setup();
    const onDirtyChange = vi.fn();
    const { container } = renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={10}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={onDirtyChange}
      />,
    );

    await user.click(getResourceTypeCheckbox(container, 'STAFF'));
    expect(onDirtyChange).toHaveBeenCalledWith(true);
    expect(screen.queryByTestId('resource-empty-state')).not.toBeInTheDocument();
  });

  it('switching to legs mode hides the flat checklist and shows the legs panel', async () => {
    const user = userEvent.setup();
    const { container } = renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('resource-mode-legs'));
    expect(screen.getByTestId('legs-add-button')).toBeInTheDocument();
    expect(
      container.querySelector('[data-testid="resource-type-checkbox"]'),
    ).not.toBeInTheDocument();
  });

  it('visibly disables the buffer field once legs mode is selected, instead of removing it', async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={30}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
      />,
    );

    expect(screen.getByTestId('resource-buffer-input')).toBeEnabled();

    await user.click(screen.getByTestId('resource-mode-legs'));

    expect(screen.getByTestId('resource-buffer-input')).toBeDisabled();
  });

  it('saving in flat mode, with both the requirements and the buffer changed, saves requirements first and then the buffer', async () => {
    const user = userEvent.setup();
    stubActiveStaff('staff-1');
    const onDirtyChange = vi.fn();
    const calls: string[] = [];
    resourceRequirementsMutateAsync.mockImplementationOnce(async () => {
      calls.push('requirements');
      return { id: 'svc-1', resourceRequirements: [] };
    });
    updateServiceMutateAsync.mockImplementationOnce(async () => {
      calls.push('buffer');
      return {};
    });
    const { container } = renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={onDirtyChange}
      />,
    );

    await user.click(getResourceTypeCheckbox(container, 'STAFF'));
    await user.type(screen.getByTestId('resource-buffer-input'), '10');
    await user.click(screen.getByTestId('resource-requirements-save'));

    expect(calls).toEqual(['requirements', 'buffer']);
    expect(resourceRequirementsMutateAsync).toHaveBeenCalledWith({
      id: 'svc-1',
      body: {
        resourceRequirements: [
          { type: 'STAFF', selectionMode: 'AUTO_ANY', resourcePoolIds: null, requiredQuantity: 1 },
        ],
      },
    });
    expect(updateServiceMutateAsync).toHaveBeenCalledWith({
      id: 'svc-1',
      body: { bufferAfterMinutes: 10 },
    });
    expect(await screen.findByTestId('form-feedback')).toBeInTheDocument();
    expect(screen.queryByTestId('resource-requirements-saved')).not.toBeInTheDocument();
    expect(screen.queryByTestId('resource-requirements-error')).not.toBeInTheDocument();
    expect(onDirtyChange).toHaveBeenCalledWith(false);
  });

  it('a buffer-only edit on a resource-free service never calls the requirements endpoint (TD51-S00)', async () => {
    const user = userEvent.setup();
    stubActiveStaff('staff-1');
    renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={60}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
      />,
    );

    await user.clear(screen.getByTestId('resource-buffer-input'));
    await user.type(screen.getByTestId('resource-buffer-input'), '10');
    await user.click(screen.getByTestId('resource-requirements-save'));

    expect(resourceRequirementsMutateAsync).not.toHaveBeenCalled();
    expect(updateServiceMutateAsync).toHaveBeenCalledWith({
      id: 'svc-1',
      body: { bufferAfterMinutes: 10 },
    });
    expect(await screen.findByTestId('form-feedback')).toBeInTheDocument();
  });

  it('a requirements-only edit never calls the service endpoint for the buffer', async () => {
    const user = userEvent.setup();
    stubActiveStaff('staff-1');
    const { container } = renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
      />,
    );

    await user.click(getResourceTypeCheckbox(container, 'STAFF'));
    await user.click(screen.getByTestId('resource-requirements-save'));

    expect(resourceRequirementsMutateAsync).toHaveBeenCalledTimes(1);
    expect(updateServiceMutateAsync).not.toHaveBeenCalled();
  });

  it('retries only the buffer after a half-failed save, not the requirements that already landed', async () => {
    const user = userEvent.setup();
    stubActiveStaff('staff-1');
    updateServiceMutateAsync.mockRejectedValueOnce(new Error('boom'));
    const { container } = renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
      />,
    );

    await user.click(getResourceTypeCheckbox(container, 'STAFF'));
    await user.type(screen.getByTestId('resource-buffer-input'), '10');
    await user.click(screen.getByTestId('resource-requirements-save'));
    await user.click(screen.getByTestId('resource-requirements-save'));

    expect(resourceRequirementsMutateAsync).toHaveBeenCalledTimes(1);
    expect(updateServiceMutateAsync).toHaveBeenCalledTimes(2);
  });

  it('saving in legs mode calls updateServiceLegs, not updateServiceResourceRequirements', async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={[
          {
            legIndex: 0,
            name: 'Sauna',
            durationMinutes: 20,
            resourceRequirements: [],
            transitionGapAfterMinutes: 0,
          },
          {
            legIndex: 1,
            name: 'Massagem',
            durationMinutes: 30,
            resourceRequirements: [],
            transitionGapAfterMinutes: 0,
          },
        ]}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
      />,
    );

    await user.type(screen.getAllByTestId('leg-name')[0]!, 'x');
    await user.click(screen.getByTestId('resource-requirements-save'));

    expect(legsMutateAsync).toHaveBeenCalled();
    expect(resourceRequirementsMutateAsync).not.toHaveBeenCalled();
  });

  it('reports the saved flat requirements so the Políticas tab hint can follow them', async () => {
    const user = userEvent.setup();
    stubActiveStaff('staff-1');
    const saved = [
      { type: 'STAFF', selectionMode: 'AUTO_ANY', resourcePoolIds: null, requiredQuantity: 1 },
    ];
    resourceRequirementsMutateAsync.mockResolvedValueOnce({
      id: 'svc-1',
      resourceRequirements: saved,
    });
    const onRequirementsSaved = vi.fn();
    const { container } = renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
        onRequirementsSaved={onRequirementsSaved}
      />,
    );

    await user.click(getResourceTypeCheckbox(container, 'STAFF'));
    await user.click(screen.getByTestId('resource-requirements-save'));

    expect(onRequirementsSaved).toHaveBeenCalledWith(saved);
  });

  it('reports the saved legs span so the Detalhes duration can follow it', async () => {
    const user = userEvent.setup();
    legsMutateAsync.mockResolvedValueOnce({ id: 'svc-1', legs: [], totalSpanMinutes: 80 });
    const onLegsSaved = vi.fn();
    renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={[
          {
            legIndex: 0,
            name: 'Sauna',
            durationMinutes: 20,
            resourceRequirements: [],
            transitionGapAfterMinutes: 10,
          },
          {
            legIndex: 1,
            name: 'Massagem',
            durationMinutes: 50,
            resourceRequirements: [],
            transitionGapAfterMinutes: 0,
          },
        ]}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
        onLegsSaved={onLegsSaved}
      />,
    );

    await user.type(screen.getAllByTestId('leg-name')[0]!, 'x');
    await user.click(screen.getByTestId('resource-requirements-save'));

    expect(onLegsSaved).toHaveBeenCalledWith(80);
  });

  it('disables save in legs mode with fewer than 2 legs, matching the backend minimum', async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('resource-mode-legs'));
    await user.click(screen.getByTestId('legs-add-button'));

    expect(screen.getByTestId('resource-requirements-save')).toBeDisabled();
  });

  it('clearing the buffer sends null — inherit the business default — not zero (TD51-S00)', async () => {
    const user = userEvent.setup();
    stubActiveStaff('staff-1');
    renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={30}
        tenantDefaultBufferMinutes={45}
        onDirtyChange={vi.fn()}
      />,
    );

    await user.clear(screen.getByTestId('resource-buffer-input'));
    await user.click(screen.getByTestId('resource-requirements-save'));

    expect(resourceRequirementsMutateAsync).not.toHaveBeenCalled();
    expect(updateServiceMutateAsync).toHaveBeenCalledWith({
      id: 'svc-1',
      body: { bufferAfterMinutes: null },
    });
  });

  it('typing 0 sends an explicit zero override, which is not the same as blank', async () => {
    const user = userEvent.setup();
    stubActiveStaff('staff-1');
    renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={45}
        onDirtyChange={vi.fn()}
      />,
    );

    await user.type(screen.getByTestId('resource-buffer-input'), '0');
    await user.click(screen.getByTestId('resource-requirements-save'));

    expect(updateServiceMutateAsync).toHaveBeenCalledWith({
      id: 'svc-1',
      body: { bufferAfterMinutes: 0 },
    });
  });

  it('shows the business default while the buffer is blank, and blocks saving a negative value', async () => {
    const user = userEvent.setup();
    stubActiveStaff('staff-1');
    renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={45}
        onDirtyChange={vi.fn()}
      />,
    );

    expect(screen.getByTestId('resource-buffer-input')).toHaveAttribute(
      'placeholder',
      '45 (padrão da empresa)',
    );

    await user.type(screen.getByTestId('resource-buffer-input'), '-5');

    expect(screen.getByTestId('resource-buffer-invalid')).toBeInTheDocument();
    expect(screen.getByTestId('resource-requirements-save')).toBeDisabled();
  });

  it('locks the flat mode option once the service is already legged on the server', () => {
    renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={[
          {
            legIndex: 0,
            name: 'Sauna',
            durationMinutes: 20,
            resourceRequirements: [],
            transitionGapAfterMinutes: 0,
          },
          {
            legIndex: 1,
            name: 'Massagem',
            durationMinutes: 30,
            resourceRequirements: [],
            transitionGapAfterMinutes: 0,
          },
        ]}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
      />,
    );

    expect(screen.getByTestId('resource-mode-flat')).toBeDisabled();
  });

  it('disables save while the active-resources query is still loading', () => {
    useResourcesMock.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
      />,
    );

    expect(screen.getByTestId('resource-requirements-save')).toBeDisabled();
  });

  it('blocks save if the active-resources query failed, without dropping pool IDs', () => {
    useResourcesMock.mockReturnValue({ data: undefined, isLoading: false, isError: true });
    renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[
          {
            type: 'STAFF',
            selectionMode: 'AUTO_ANY',
            resourcePoolIds: ['staff-1'],
            requiredQuantity: 1,
          },
        ]}
        initialLegs={null}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
      />,
    );

    // Disabled at the UI layer; handleSave() also refuses to run if it were somehow invoked
    // directly, so a stale pool ID is never silently dropped by a save that raced ahead of the
    // active-resources query.
    expect(screen.getByTestId('resource-requirements-save')).toBeDisabled();
    expect(resourceRequirementsMutateAsync).not.toHaveBeenCalled();
  });

  it('locks flat mode immediately after a successful flat-to-legs save, within the same session', async () => {
    const user = userEvent.setup();
    const { container } = renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={vi.fn()}
      />,
    );

    expect(screen.getByTestId('resource-mode-flat')).toBeEnabled();

    await user.click(screen.getByTestId('resource-mode-legs'));
    await user.click(screen.getByTestId('legs-add-button'));
    await user.click(screen.getByTestId('legs-add-button'));
    await user.type(container.querySelector('[data-testid="leg-name"][data-leg-index="0"]')!, 'A');
    await user.type(container.querySelector('[data-testid="leg-name"][data-leg-index="1"]')!, 'B');

    await user.click(screen.getByTestId('resource-requirements-save'));
    expect(legsMutateAsync).toHaveBeenCalled();

    // Service.setResourceRequirements() would 409 against this now-legged service — the flat
    // option must lock immediately, not only after a reload re-supplies initialLegs.
    expect(screen.getByTestId('resource-mode-flat')).toBeDisabled();
  });

  it('is inert while a save is pending, then adopts the server rows and clears dirty', async () => {
    const user = userEvent.setup();
    const onDirtyChange = vi.fn();
    let resolveSave: (value: unknown) => void = () => {};
    resourceRequirementsMutateAsync.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
    );
    stubActiveStaff('staff-1');
    const { container } = renderWithIntl(
      <ResourcePanelWithAction
        serviceId="svc-1"
        initialResourceRequirements={[]}
        initialLegs={null}
        initialBufferAfterMinutes={null}
        tenantDefaultBufferMinutes={60}
        onDirtyChange={onDirtyChange}
      />,
    );

    await user.click(getResourceTypeCheckbox(container, 'STAFF'));
    await user.click(screen.getByTestId('resource-requirements-save'));

    // No edit can land while the first save is in flight: the editor is inert.
    expect(resourceRequirementsMutateAsync).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[inert]')).not.toBeNull();

    resolveSave({
      id: 'svc-1',
      resourceRequirements: [
        {
          id: 'req-staff',
          type: 'STAFF',
          selectionMode: 'AUTO_ANY',
          resourcePoolIds: null,
          requiredQuantity: 1,
        },
      ],
    });
    await screen.findByTestId('form-feedback');

    expect(container.querySelector('[inert]')).toBeNull();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  describe('requiredQuantity vs. eligible resources', () => {
    function renderFlatStaff(resourcePoolIds: string[] | null, requiredQuantity: number) {
      return renderWithIntl(
        <ResourcePanelWithAction
          serviceId="svc-1"
          initialResourceRequirements={[
            { type: 'STAFF', selectionMode: 'AUTO_ANY', resourcePoolIds, requiredQuantity },
          ]}
          initialLegs={null}
          initialBufferAfterMinutes={null}
          tenantDefaultBufferMinutes={60}
          onDirtyChange={vi.fn()}
        />,
      );
    }

    it('disables save and shows the inline error when an explicit pool is smaller than the quantity', () => {
      stubActiveStaff('staff-1', 'staff-2', 'staff-3');
      renderFlatStaff(['staff-1'], 2);

      expect(screen.getByTestId('resource-type-quantity-error')).toBeInTheDocument();
      expect(screen.getByTestId('resource-requirements-save')).toBeDisabled();
    });

    it('disables save when no pool is set and fewer active resources exist than the quantity', () => {
      stubActiveStaff('staff-1');
      renderFlatStaff(null, 2);

      expect(screen.getByTestId('resource-type-quantity-error')).toBeInTheDocument();
      expect(screen.getByTestId('resource-requirements-save')).toBeDisabled();
    });

    it('keeps save enabled when the eligible resources cover the quantity', () => {
      stubActiveStaff('staff-1', 'staff-2', 'staff-3');
      renderFlatStaff(['staff-1', 'staff-2'], 2);

      expect(screen.queryByTestId('resource-type-quantity-error')).not.toBeInTheDocument();
      expect(screen.getByTestId('resource-requirements-save')).toBeEnabled();
    });

    it('blocks the save and shows the stale-pool notice when every saved eligible resource is inactive', () => {
      stubActiveStaff('staff-1');
      renderFlatStaff(['gone-1'], 1);

      expect(screen.getByTestId('resource-type-stale-pool')).toBeInTheDocument();
      expect(screen.getByTestId('resource-requirements-save')).toBeDisabled();
    });

    it('does not flash eligibility errors while the resources are still loading', () => {
      useResourcesMock.mockReturnValue({ data: undefined, isLoading: true, isError: false });
      renderFlatStaff(['staff-1'], 2);

      expect(screen.queryByTestId('resource-type-quantity-error')).not.toBeInTheDocument();
      expect(screen.queryByTestId('resource-type-stale-pool')).not.toBeInTheDocument();
    });

    it('disables save in legs mode when a leg requirement asks for more than its candidates', () => {
      stubActiveStaff('staff-1');
      renderWithIntl(
        <ResourcePanelWithAction
          serviceId="svc-1"
          initialResourceRequirements={[]}
          initialLegs={[
            {
              legIndex: 0,
              name: 'Sauna',
              durationMinutes: 30,
              resourceRequirements: [
                {
                  type: 'STAFF',
                  selectionMode: 'AUTO_ANY',
                  resourcePoolIds: null,
                  requiredQuantity: 2,
                },
              ],
              transitionGapAfterMinutes: 0,
            },
            {
              legIndex: 1,
              name: 'Massagem',
              durationMinutes: 30,
              resourceRequirements: [],
              transitionGapAfterMinutes: 0,
            },
          ]}
          initialBufferAfterMinutes={null}
          tenantDefaultBufferMinutes={60}
          onDirtyChange={vi.fn()}
        />,
      );

      expect(screen.getByTestId('resource-type-quantity-error')).toBeInTheDocument();
      expect(screen.getByTestId('resource-requirements-save')).toBeDisabled();
    });
  });

  describe('several requirements of one type (TD72 Story 5)', () => {
    function equipmentRows(): ResourceRequirementItem[] {
      return [
        {
          id: 'req-kit',
          label: 'Kit de iluminação',
          type: 'EQUIPMENT',
          selectionMode: 'AUTO_ANY',
          resourcePoolIds: ['eq-1', 'eq-2'],
          requiredQuantity: 1,
        },
        {
          id: 'req-cam',
          label: 'Câmera',
          type: 'EQUIPMENT',
          selectionMode: 'CUSTOMER_CHOICE',
          resourcePoolIds: ['eq-3'],
          requiredQuantity: 1,
        },
      ];
    }

    function stubEquipment(): void {
      useResourcesMock.mockReturnValue({
        data: {
          items: ['eq-1', 'eq-2', 'eq-3'].map((id) => ({
            ...staff(id),
            type: 'EQUIPMENT',
            name: `Equipment ${id}`,
          })),
        },
        isLoading: false,
        isError: false,
      });
    }

    function renderFlat(initial: ResourceRequirementItem[] = equipmentRows()) {
      stubEquipment();
      return renderWithIntl(
        <ResourcePanelWithAction
          serviceId="svc-1"
          initialResourceRequirements={initial}
          initialLegs={null}
          initialBufferAfterMinutes={null}
          tenantDefaultBufferMinutes={60}
          onDirtyChange={vi.fn()}
        />,
      );
    }

    function legWith(requirements: ResourceRequirementItem[]) {
      return [
        {
          id: 'leg-a',
          legIndex: 0,
          name: 'Preparação',
          durationMinutes: 20,
          resourceRequirements: [],
          transitionGapAfterMinutes: 0,
        },
        {
          id: 'leg-b',
          legIndex: 1,
          name: 'Ensaio',
          durationMinutes: 40,
          resourceRequirements: requirements,
          transitionGapAfterMinutes: 0,
        },
      ];
    }

    function renderLegs(requirements: ResourceRequirementItem[] = equipmentRows()) {
      stubEquipment();
      return renderWithIntl(
        <ResourcePanelWithAction
          serviceId="svc-1"
          initialResourceRequirements={[]}
          initialLegs={legWith(requirements)}
          initialBufferAfterMinutes={null}
          tenantDefaultBufferMinutes={null}
          onDirtyChange={vi.fn()}
        />,
      );
    }

    function quantityInputs(): HTMLElement[] {
      return screen.getAllByTestId('resource-type-quantity');
    }

    it('saving two untouched same-type requirements sends nothing', async () => {
      const user = userEvent.setup();
      renderFlat();

      await user.click(screen.getByTestId('resource-requirements-save'));

      expect(resourceRequirementsMutateAsync).not.toHaveBeenCalled();
    });

    it('keeps the id and label of both rows when one of them is edited (flat)', async () => {
      const user = userEvent.setup();
      renderFlat();

      await user.click(screen.getAllByTestId('resource-selection-mode-none')[1]!);
      await user.click(screen.getByTestId('resource-requirements-save'));

      const body = resourceRequirementsMutateAsync.mock.calls[0]![0].body;
      expect(body.resourceRequirements).toEqual([
        expect.objectContaining({ id: 'req-kit', label: 'Kit de iluminação' }),
        expect.objectContaining({ id: 'req-cam', label: 'Câmera', selectionMode: 'NONE' }),
      ]);
    });

    it('sends nothing when a legged service with two same-type rows is saved untouched', async () => {
      const user = userEvent.setup();
      renderLegs();

      await user.click(screen.getByTestId('resource-requirements-save'));

      expect(legsMutateAsync).not.toHaveBeenCalled();
      expect(screen.getByTestId('form-feedback')).toBeInTheDocument();
    });

    it('keeps the id and label of both rows inside a leg', async () => {
      const user = userEvent.setup();
      renderLegs();

      await user.type(screen.getAllByTestId('leg-name')[0]!, 'x');
      await user.click(screen.getByTestId('resource-requirements-save'));

      const { legs } = legsMutateAsync.mock.calls[0]![0].body;
      expect(legs[1].id).toBe('leg-b');
      expect(legs[1].resourceRequirements).toEqual([
        expect.objectContaining({ id: 'req-kit', label: 'Kit de iluminação' }),
        expect.objectContaining({ id: 'req-cam', label: 'Câmera' }),
      ]);
    });

    it('adopts the ids the server gave a new row, so the next save names it (flat)', async () => {
      const user = userEvent.setup();
      renderFlat([]);

      await user.click(
        screen
          .getAllByTestId('resource-type-checkbox')
          .find((box) => box.getAttribute('data-resource-type') === 'EQUIPMENT')!,
      );
      await user.click(screen.getByTestId('requirement-add'));
      const labels = screen.getAllByTestId('requirement-label');
      await user.type(labels[0]!, 'Kit');
      await user.type(labels[1]!, 'Câmera');
      await user.click(screen.getByTestId('resource-requirements-save'));

      expect(resourceRequirementsMutateAsync.mock.calls[0]![0].body.resourceRequirements).toEqual([
        expect.not.objectContaining({ id: expect.anything() }),
        expect.not.objectContaining({ id: expect.anything() }),
      ]);

      await user.click(screen.getAllByTestId('resource-selection-mode-none')[0]!);
      await user.click(screen.getByTestId('resource-requirements-save'));

      expect(
        resourceRequirementsMutateAsync.mock.calls[1]![0].body.resourceRequirements.map(
          (item: { id?: string }) => item.id,
        ),
      ).toEqual(['minted-0', 'minted-1']);
    });

    it('moves focus to the label of a row just added', async () => {
      const user = userEvent.setup();
      renderFlat();

      await user.click(screen.getByTestId('requirement-add'));

      expect(screen.getAllByTestId('requirement-label')[2]).toHaveFocus();
    });

    it('adopts the ids the server gave a new row inside a leg', async () => {
      const user = userEvent.setup();
      renderLegs();

      await user.click(screen.getByTestId('requirement-add'));
      await user.type(screen.getAllByTestId('requirement-label')[2]!, 'Refletor');
      await user.click(screen.getByTestId('resource-requirements-save'));
      await user.click(screen.getAllByTestId('resource-selection-mode-none')[0]!);
      await user.click(screen.getByTestId('resource-requirements-save'));

      const second = legsMutateAsync.mock.calls[1]![0].body.legs[1].resourceRequirements;
      expect(second.map((item: { id?: string }) => item.id)).toEqual([
        'req-kit',
        'req-cam',
        'leg1-minted-2',
      ]);
    });

    it('blocks the save while a repeated type has a missing or duplicate label, and frees it once fixed', async () => {
      const user = userEvent.setup();
      renderFlat();

      await user.click(screen.getByTestId('requirement-add'));
      expect(screen.getByTestId('resource-requirements-save')).toBeDisabled();

      expect(screen.getByTestId('form-feedback')).toHaveTextContent('Corrija os itens destacados');

      await user.type(screen.getAllByTestId('requirement-label')[2]!, 'camera');
      expect(screen.getByTestId('resource-requirements-save')).toBeEnabled();
      expect(screen.queryByTestId('form-feedback')).not.toBeInTheDocument();

      await user.clear(screen.getAllByTestId('requirement-label')[2]!);
      await user.type(screen.getAllByTestId('requirement-label')[2]!, ' câmera ');
      expect(screen.getByTestId('resource-requirements-save')).toBeDisabled();
      expect(screen.getAllByTestId('requirement-label-error')[0]).toBeInTheDocument();
    });

    it('blocks the save when the pools of a repeated type cannot fill the rows together', () => {
      const rows = equipmentRows().map((row) => ({ ...row, resourcePoolIds: ['eq-3'] }));
      renderFlat(rows);

      expect(screen.getByTestId('requirement-demand-error')).toBeInTheDocument();
      expect(screen.getByTestId('resource-requirements-save')).toBeDisabled();
    });

    it('unticking is only possible again after removing down to one row', async () => {
      const user = userEvent.setup();
      renderFlat();
      const box = () =>
        screen
          .getAllByTestId('resource-type-checkbox')
          .find((item) => item.getAttribute('data-resource-type') === 'EQUIPMENT')!;

      expect(box()).toBeDisabled();
      await user.click(screen.getAllByTestId('requirement-remove')[0]!);

      expect(box()).toBeEnabled();
      expect(screen.queryByTestId('requirement-block')).not.toBeInTheDocument();
    });

    it.each([
      ['BOOKING_SERVICE_RESOURCE_REQUIREMENT_LABEL_REQUIRED', 'resourceRequirements.1.label'],
      ['BOOKING_SERVICE_RESOURCE_REQUIREMENT_LABEL_DUPLICATE', 'resourceRequirements.1.label'],
      ['BOOKING_SERVICE_RESOURCE_REQUIREMENT_TYPE_LIMIT_EXCEEDED', 'resourceRequirements.1.type'],
      ['BOOKING_SERVICE_RESOURCE_REQUIREMENT_ID_REQUIRED', 'resourceRequirements.1.id'],
      [
        'BOOKING_SERVICE_RESOURCE_REQUIREMENT_LOCATION_NOT_REPEATABLE',
        'resourceRequirements.1.type',
      ],
    ])('marks the label of the row the API named for %s (flat)', async (code, field) => {
      const user = userEvent.setup();
      resourceRequirementsMutateAsync.mockRejectedValueOnce(
        new ApiError(422, 'detail', { code, field }),
      );
      renderFlat();

      await user.click(screen.getAllByTestId('resource-selection-mode-none')[0]!);
      await user.click(screen.getByTestId('resource-requirements-save'));

      const errors = await screen.findAllByTestId('requirement-label-error');
      expect(errors).toHaveLength(1);
      expect(screen.getAllByTestId('requirement-label')[1]).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByTestId('form-feedback')).toHaveTextContent(errors[0]!.textContent!);
    });

    it.each([
      ['BOOKING_SERVICE_RESOURCE_REQUIREMENT_COMBINED_DEMAND_UNSATISFIABLE'],
      ['BOOKING_SERVICE_RESOURCE_REQUIREMENT_UNIT_LIMIT_EXCEEDED'],
    ])('marks the quantity of the row the API named for %s', async (code) => {
      const user = userEvent.setup();
      resourceRequirementsMutateAsync.mockRejectedValueOnce(
        new ApiError(422, 'detail', { code, field: 'resourceRequirements.0.requiredQuantity' }),
      );
      renderFlat();

      await user.click(screen.getAllByTestId('resource-selection-mode-none')[1]!);
      await user.click(screen.getByTestId('resource-requirements-save'));

      const error = await screen.findByTestId('resource-type-quantity-error');
      expect(quantityInputs()[0]).toHaveAttribute('aria-invalid', 'true');
      expect(error).toBeInTheDocument();
    });

    it('marks the row of a leg by its legIndex when the API names it', async () => {
      const user = userEvent.setup();
      legsMutateAsync.mockRejectedValueOnce(
        new ApiError(422, 'detail', {
          code: 'BOOKING_SERVICE_RESOURCE_REQUIREMENT_LABEL_DUPLICATE',
          field: 'legs.1.resourceRequirements.0.label',
        }),
      );
      renderLegs();

      await user.type(screen.getAllByTestId('leg-name')[0]!, 'x');
      await user.click(screen.getByTestId('resource-requirements-save'));

      await screen.findByTestId('requirement-label-error');
      expect(screen.getAllByTestId('requirement-label')[0]).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getAllByTestId('requirement-label')[1]).not.toHaveAttribute('aria-invalid');
    });

    it('shows the unit-limit error of a legacy service already above 8 units when it is re-saved', async () => {
      const user = userEvent.setup();
      const legacy = equipmentRows().map((row, index) => ({
        ...row,
        requiredQuantity: index === 0 ? 5 : 4,
        resourcePoolIds: null,
      }));
      resourceRequirementsMutateAsync.mockRejectedValueOnce(
        new ApiError(422, 'detail', {
          code: 'BOOKING_SERVICE_RESOURCE_REQUIREMENT_UNIT_LIMIT_EXCEEDED',
          field: 'resourceRequirements.1.requiredQuantity',
        }),
      );
      stubEquipment();
      useResourcesMock.mockReturnValue({
        data: {
          items: Array.from({ length: 9 }, (_, index) => ({
            ...staff(`eq-${index}`),
            type: 'EQUIPMENT',
          })),
        },
        isLoading: false,
        isError: false,
      });
      renderWithIntl(
        <ResourcePanelWithAction
          serviceId="svc-1"
          initialResourceRequirements={legacy}
          initialLegs={null}
          initialBufferAfterMinutes={null}
          tenantDefaultBufferMinutes={60}
          onDirtyChange={vi.fn()}
        />,
      );

      await user.click(screen.getAllByTestId('resource-selection-mode-none')[0]!);
      await user.click(screen.getByTestId('resource-requirements-save'));

      expect(await screen.findByTestId('resource-type-quantity-error')).toBeInTheDocument();
      expect(screen.getByTestId('form-feedback')).toBeInTheDocument();
    });
  });
});
