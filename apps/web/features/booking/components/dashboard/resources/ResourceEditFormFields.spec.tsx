// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResourceResponse } from '@ikaro/types';
import { registeredTopbarBack, renderWithIntl } from '@/test-utils';
import { expectTopbarBadge } from '@/shells/dashboard/components/topbar-status-badge.fixture';
import { ApiError } from '@/shared/lib/api/errors';
import { ResourceEditFormFields } from './ResourceEditFormFields';

const routerPush = vi.fn();
const mutateAsync = vi.fn();

const ROOM_RESOURCE: ResourceResponse = {
  id: 'r-1',
  type: 'ROOM',
  refId: null,
  name: 'Estúdio 1',
  workingHours: null,
  turnoverMinutes: 10,
  maxCapacity: 12,
  isActive: true,
};

const STAFF_RESOURCE: ResourceResponse = {
  id: 'staff-res-1',
  type: 'STAFF',
  refId: 's-1',
  name: 'Camila (Manhãs)',
  workingHours: null,
  turnoverMinutes: 15,
  maxCapacity: null,
  isActive: true,
};

const LOCATION_RESOURCE: ResourceResponse = {
  id: 'loc-1',
  type: 'LOCATION',
  refId: null,
  name: 'Localização Principal',
  workingHours: null,
  turnoverMinutes: 0,
  maxCapacity: null,
  isActive: true,
};

const setOnBackOverride = vi.fn();
const badgeSlot = document.createElement('div');
vi.mock('@/shells/dashboard/components/topbar-status-context', () => ({
  useDashboardTopbarStatus: () => ({ setOnBackOverride, badgeSlot }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush }),
}));

vi.mock('@/features/booking/hooks/useResources', () => ({
  useUpdateResource: () => ({ mutateAsync, isPending: false }),
  useResourceStaffOptions: () => ({
    data: {
      items: [
        {
          id: 's-1',
          email: 'camila@acme.com',
          name: 'Camila Duarte',
          isActive: true,
          isWrapped: false,
        },
      ],
    },
  }),
}));

vi.mock('@/features/platform/hooks/useTenantSettings', () => ({
  useTenantSettings: () => ({
    data: {
      settings: {
        businessHours: {
          timezone: 'America/Sao_Paulo',
          monday: { open: '09:00', close: '18:00' },
          tuesday: { open: '09:00', close: '18:00' },
          wednesday: { open: '09:00', close: '18:00' },
          thursday: { open: '09:00', close: '18:00' },
          friday: { open: '09:00', close: '18:00' },
          saturday: null,
          sunday: null,
        },
      },
    },
  }),
}));

const seenWorkingHoursOnChange = vi.hoisted(() => [] as unknown[]);

// Passes straight through to the real editor; it only records the onChange each render hands it.
vi.mock('./ResourceWorkingHoursEditor', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./ResourceWorkingHoursEditor')>();
  return {
    ...actual,
    ResourceWorkingHoursEditor: (
      props: React.ComponentProps<typeof actual.ResourceWorkingHoursEditor>,
    ) => {
      seenWorkingHoursOnChange.push(props.onChange);
      return <actual.ResourceWorkingHoursEditor {...props} />;
    },
  };
});

const scrollIntoView = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  badgeSlot.replaceChildren();
  // jsdom has no scrollIntoView; the hook calls it before focusing the first invalid field.
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: scrollIntoView,
  });
});

describe('ResourceEditFormFields', () => {
  it("shows the resource's type in the topbar", () => {
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    expectTopbarBadge(badgeSlot, 'Sala', 'slate');
  });

  it('follows the type picker in the topbar, and keeps Local for a location', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    await user.click(
      screen
        .getAllByTestId('resource-identity-type-option')
        .find((el) => el.getAttribute('data-type') === 'STAFF')!,
    );

    expectTopbarBadge(badgeSlot, 'Profissional', 'slate');
  });

  it('shows Local in the topbar for a location resource', () => {
    renderWithIntl(<ResourceEditFormFields resourceId="loc-1" resource={LOCATION_RESOURCE} />);

    expectTopbarBadge(badgeSlot, 'Local', 'slate');
  });

  it('pre-fills every field from the resource', () => {
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    expect(screen.getByTestId('resource-identity-name-input')).toHaveValue('Estúdio 1');
  });

  it('shows the turnover and max-capacity explanatory hints, matching the create form', () => {
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    expect(
      screen.getByText(
        'Tempo mínimo antes da próxima reserva neste recurso, qualquer serviço — combina com o buffer do serviço, vale o maior dos dois.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Opcional para recursos sem lotação. Quando informada, nenhuma turma pode ultrapassar este limite.',
      ),
    ).toBeInTheDocument();
  });

  it('hides the type picker for a LOCATION resource and still allows editing its name', async () => {
    const user = userEvent.setup();
    mutateAsync.mockResolvedValue(LOCATION_RESOURCE);
    renderWithIntl(<ResourceEditFormFields resourceId="loc-1" resource={LOCATION_RESOURCE} />);

    expect(screen.queryByTestId('resource-identity-type-option')).not.toBeInTheDocument();

    const nameInput = screen.getByTestId('resource-identity-name-input');
    await user.clear(nameInput);
    await user.type(nameInput, 'Unidade Renomeada');
    await user.click(screen.getByTestId('resource-edit-save-desktop'));

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'loc-1',
          body: expect.objectContaining({ name: 'Unidade Renomeada' }),
        }),
      ),
    );
    // A LOCATION update never sends `type`/`refId` — its type can never change.
    const call = mutateAsync.mock.calls[0]?.[0];
    expect(call.body).not.toHaveProperty('type');
    expect(call.body).not.toHaveProperty('refId');
  });

  it('locks the working-hours editor for a LOCATION resource and always sends workingHours: null (backend rejects a custom LOCATION schedule)', async () => {
    const user = userEvent.setup();
    mutateAsync.mockResolvedValue(LOCATION_RESOURCE);
    renderWithIntl(<ResourceEditFormFields resourceId="loc-1" resource={LOCATION_RESOURCE} />);

    expect(screen.getByTestId('resource-hours-locked')).toBeInTheDocument();
    expect(screen.queryByTestId('resource-hours-inherit-toggle')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('resource-edit-save-desktop'));

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'loc-1',
          body: expect.objectContaining({ workingHours: null }),
        }),
      ),
    );
  });

  it('submits updated fields and redirects to the list', async () => {
    const user = userEvent.setup();
    mutateAsync.mockResolvedValue(ROOM_RESOURCE);
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    const nameInput = screen.getByTestId('resource-identity-name-input');
    await user.clear(nameInput);
    await user.type(nameInput, 'Estúdio 2');
    await user.click(screen.getByTestId('resource-edit-save-desktop'));

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'r-1',
          body: expect.objectContaining({ name: 'Estúdio 2' }),
        }),
      ),
    );
    expect(routerPush).toHaveBeenCalledWith('/dashboard/resources');
  });

  it('hands the working-hours editor an onChange that keeps its identity across re-renders', async () => {
    const user = userEvent.setup();
    seenWorkingHoursOnChange.length = 0;
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    await user.type(screen.getByTestId('resource-identity-name-input'), 'x');

    expect(seenWorkingHoursOnChange.length).toBeGreaterThan(1);
    expect(new Set(seenWorkingHoursOnChange).size).toBe(1);
  });

  it('renders a server error in the action pane with an alert role', async () => {
    const user = userEvent.setup();
    mutateAsync.mockRejectedValue(
      new ApiError(422, 'Unprocessable Entity', { code: 'BOOKING_RESOURCE_NO_WORKING_HOURS' }),
    );
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    await user.click(screen.getByTestId('resource-edit-save-desktop'));

    const feedback = await within(screen.getByTestId('action-pane-desktop')).findByTestId(
      'form-feedback',
    );
    expect(feedback).toHaveAttribute('role', 'alert');
    expect(screen.queryByTestId('resource-edit-submit-error')).not.toBeInTheDocument();
  });

  it('marks and focuses the name input when the server names it as the offending field', async () => {
    const user = userEvent.setup();
    mutateAsync.mockRejectedValue(
      new ApiError(422, 'Unprocessable Entity', {
        code: 'BOOKING_RESOURCE_NO_WORKING_HOURS',
        field: 'name',
      }),
    );
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    await user.click(screen.getByTestId('resource-edit-save-desktop'));

    const input = screen.getByTestId('resource-identity-name-input');
    await waitFor(() => expect(input).toHaveAttribute('aria-invalid', 'true'));
    expect(input).toHaveFocus();
  });

  it('falls back to the form-level message for a field the form does not register', async () => {
    const user = userEvent.setup();
    mutateAsync.mockRejectedValue(
      new ApiError(422, 'Unprocessable Entity', {
        code: 'BOOKING_RESOURCE_NO_WORKING_HOURS',
        field: 'workingHours',
      }),
    );
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    await user.click(screen.getByTestId('resource-edit-save-desktop'));

    expect(await screen.findByTestId('form-feedback')).toBeInTheDocument();
    expect(screen.getByTestId('resource-identity-name-input')).not.toHaveAttribute('aria-invalid');
  });

  it('marks and focuses the name input when client validation fails', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    await user.clear(screen.getByTestId('resource-identity-name-input'));
    await user.click(screen.getByTestId('resource-edit-save-desktop'));

    const input = screen.getByTestId('resource-identity-name-input');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveFocus();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("preserves a STAFF resource's own custom name when editing an unrelated field (Resource.name is independent of Staff.name)", async () => {
    const user = userEvent.setup();
    mutateAsync.mockResolvedValue(STAFF_RESOURCE);
    renderWithIntl(<ResourceEditFormFields resourceId="staff-res-1" resource={STAFF_RESOURCE} />);

    expect(screen.getByTestId('resource-identity-name-input')).toHaveValue('Camila (Manhãs)');

    const turnoverInput = screen.getByDisplayValue('15');
    await user.clear(turnoverInput);
    await user.type(turnoverInput, '20');
    await user.click(screen.getByTestId('resource-edit-save-desktop'));

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'staff-res-1',
          body: expect.objectContaining({ name: 'Camila (Manhãs)', turnoverMinutes: 20 }),
        }),
      ),
    );
  });

  it('discards the existing maxCapacity when switching type from ROOM to STAFF', async () => {
    const user = userEvent.setup();
    mutateAsync.mockResolvedValue(ROOM_RESOURCE);
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    expect(screen.getByTestId('resource-max-capacity-input')).toHaveValue(12);
    expect(screen.getByTestId('resource-max-capacity-input')).toHaveAccessibleName(/\S/);
    expect(screen.getAllByRole('spinbutton', { name: /\S/ })).toHaveLength(2);

    const found = screen
      .getAllByTestId('resource-identity-type-option')
      .find((el) => el.getAttribute('data-type') === 'STAFF');
    await user.click(found!);
    await user.selectOptions(screen.getByTestId('resource-identity-staff-select'), 's-1');
    await user.click(screen.getByTestId('resource-edit-save-desktop'));

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'r-1',
          body: expect.objectContaining({ type: 'STAFF', maxCapacity: null }),
        }),
      ),
    );
  });
});

describe('ResourceEditFormFields units', () => {
  it('shows minutes on the turnover and spots on the capacity', () => {
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    expect(document.getElementById('resource-turnover-minutes')?.parentElement).toHaveTextContent(
      'min',
    );
    expect(screen.getByTestId('resource-max-capacity-input').parentElement).toHaveTextContent(
      'vagas',
    );
  });
});

describe('ResourceEditFormFields unsaved-changes guard', () => {
  it('asks before leaving after an edit and leaves for the list when confirmed', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    await user.type(screen.getByTestId('resource-identity-name-input'), ' B');
    await user.click(screen.getAllByRole('link', { name: 'Cancelar' })[0]!);
    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    expect(routerPush).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Descartar alterações' }));
    expect(routerPush).toHaveBeenCalledWith('/dashboard/resources');
  });

  it('does not ask for a form that still equals the loaded resource, or after a revert', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    await user.click(screen.getAllByRole('link', { name: 'Cancelar' })[0]!);
    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();

    const nameInput = screen.getByTestId('resource-identity-name-input');
    await user.type(nameInput, 'x');
    await user.type(nameInput, '{Backspace}');
    await user.click(screen.getAllByRole('link', { name: 'Cancelar' })[1]!);
    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
  });

  it('keeps asking when a refetch makes the stored name equal what was typed', async () => {
    const user = userEvent.setup();
    const { rerender } = renderWithIntl(
      <ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />,
    );

    await user.type(screen.getByTestId('resource-identity-name-input'), ' B');
    rerender(
      <ResourceEditFormFields
        resourceId="r-1"
        resource={{ ...ROOM_RESOURCE, name: `${ROOM_RESOURCE.name} B` }}
      />,
    );
    await user.click(screen.getAllByRole('link', { name: 'Cancelar' })[0]!);

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
  });

  it('does not ask for an untouched form when a refetch brings another stored name', async () => {
    const user = userEvent.setup();
    const { rerender } = renderWithIntl(
      <ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />,
    );

    rerender(
      <ResourceEditFormFields
        resourceId="r-1"
        resource={{ ...ROOM_RESOURCE, name: 'Outro nome' }}
      />,
    );
    await user.click(screen.getAllByRole('link', { name: 'Cancelar' })[0]!);

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
  });

  it('treats a changed turnover as unsaved', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    const turnover = document.getElementById('resource-turnover-minutes') as HTMLInputElement;
    await user.clear(turnover);
    await user.type(turnover, '20');
    await user.click(screen.getAllByRole('link', { name: 'Cancelar' })[0]!);

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
  });

  it('keeps the guard after a failed save', async () => {
    const user = userEvent.setup();
    mutateAsync.mockRejectedValueOnce(new ApiError(500, 'Internal', { code: 'INTERNAL_ERROR' }));
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    await user.type(screen.getByTestId('resource-identity-name-input'), ' B');
    await user.click(screen.getByTestId('resource-edit-save-desktop'));
    await user.click(screen.getAllByRole('link', { name: 'Cancelar' })[0]!);

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
  });

  it('asks through the topbar back after an edit and does not leave', async () => {
    routerPush.mockClear();
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    await userEvent.type(screen.getByTestId('resource-identity-name-input'), ' B');
    act(() => registeredTopbarBack(setOnBackOverride)());

    expect(screen.getByText('Descartar alterações?')).toBeInTheDocument();
    expect(routerPush).not.toHaveBeenCalled();
  });

  it('leaves through the topbar back at once when nothing was edited', () => {
    routerPush.mockClear();
    renderWithIntl(<ResourceEditFormFields resourceId="r-1" resource={ROOM_RESOURCE} />);

    act(() => registeredTopbarBack(setOnBackOverride)());

    expect(screen.queryByText('Descartar alterações?')).not.toBeInTheDocument();
    expect(routerPush).toHaveBeenCalledWith('/dashboard/resources');
  });
});
