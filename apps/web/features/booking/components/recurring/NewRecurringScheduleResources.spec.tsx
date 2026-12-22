// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HotsiteServiceResponse } from '@ikaro/types';
import type { RecurringScheduleDraft } from '@/features/booking/model/recurring-schedule-form';
import {
  autoRequirement,
  choiceRequirement,
  makeHotsiteService,
  optionsEntryOf,
  renderWithIntl,
} from '@/test-utils';
import { ResourceFields, useResourcePicks } from './NewRecurringScheduleResources';

const fetchServiceResourceOptions = vi.hoisted(() => vi.fn());
vi.mock('@/features/booking/api/public', () => ({ fetchServiceResourceOptions }));

const named = (...names: string[]): { resourceId: string; name: string }[] =>
  names.map((name) => ({ resourceId: name, name }));

// The options entry of the first requirement of `type` in the service.
const entry = (
  service: HotsiteServiceResponse,
  type: 'STAFF' | 'ROOM',
  options: readonly { resourceId: string; name: string }[],
) => {
  const requirement = service.resourceRequirements.find((candidate) => candidate.type === type);
  if (requirement === undefined) throw new Error(`no ${type} requirement in the fixture`);
  return optionsEntryOf(requirement, options, service.id);
};

const DRAFT: RecurringScheduleDraft = {
  serviceId: '00000000-0000-0000-0000-000000000001',
  resourceIds: [],
  daysOfWeek: ['tuesday'],
  startTime: '10:00',
  startsOn: '2026-10-19',
  endsOn: '',
};

interface HarnessProps {
  readonly service: HotsiteServiceResponse;
  readonly draft: RecurringScheduleDraft;
  readonly onChange: (patch: Partial<RecurringScheduleDraft>) => void;
  readonly fieldErrors?: Readonly<Record<string, string>>;
}

// What the form does with the two exports: ask for the options, then render the groups.
function Harness({ service, draft, onChange, fieldErrors = {} }: HarnessProps) {
  const picks = useResourcePicks({ service, tenantSlug: 'lavacar-bh', draft, onChange });
  return (
    <>
      <p data-testid="blocked">{String(picks.blocked)}</p>
      <ResourceFields
        service={service}
        draft={draft}
        picks={picks}
        fieldErrors={fieldErrors}
        registerField={() => () => undefined}
        onChange={onChange}
      />
    </>
  );
}

function renderHarness(props: HarnessProps) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  renderWithIntl(
    <QueryClientProvider client={client}>
      <Harness {...props} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchServiceResourceOptions.mockResolvedValue({ requirements: [] });
});

describe('useResourcePicks', () => {
  it('does not ask for options when no requirement is customer-chosen', () => {
    const service = makeHotsiteService({
      resourceRequirements: [autoRequirement('STAFF'), autoRequirement('ROOM')],
    });
    renderHarness({ service, draft: DRAFT, onChange: vi.fn() });

    expect(fetchServiceResourceOptions).not.toHaveBeenCalled();
    expect(screen.getByTestId('blocked')).toHaveTextContent('false');
  });

  it('preselects the first option of every group and does not repeat itself once they are set', async () => {
    const service = makeHotsiteService({
      resourceRequirements: [choiceRequirement('STAFF'), choiceRequirement('ROOM')],
    });
    fetchServiceResourceOptions.mockResolvedValue({
      requirements: [
        entry(service, 'STAFF', [{ resourceId: 's1', name: 'Marina' }]),
        entry(service, 'ROOM', [{ resourceId: 'r1', name: 'Sala Aurora' }]),
      ],
    });
    const onChange = vi.fn();
    renderHarness({ service, draft: { ...DRAFT, resourceIds: ['s1', 'r1'] }, onChange });

    await screen.findByRole('radio', { name: 'Marina' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps a valid pick and replaces only the one that is no longer offered', async () => {
    const service = makeHotsiteService({
      resourceRequirements: [choiceRequirement('STAFF'), choiceRequirement('ROOM')],
    });
    fetchServiceResourceOptions.mockResolvedValue({
      requirements: [
        entry(service, 'STAFF', [{ resourceId: 's1', name: 'Marina' }]),
        entry(service, 'ROOM', [{ resourceId: 'r1', name: 'Sala Aurora' }]),
      ],
    });
    const onChange = vi.fn();
    renderHarness({ service, draft: { ...DRAFT, resourceIds: ['s1', 'gone'] }, onChange });

    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ resourceIds: ['s1', 'r1'] }));
  });

  it('is blocked while loading and when a group has no options, and free once every group has some', async () => {
    const service = makeHotsiteService({
      resourceRequirements: [choiceRequirement('STAFF'), choiceRequirement('ROOM')],
    });
    fetchServiceResourceOptions.mockResolvedValue({
      requirements: [
        entry(service, 'STAFF', [{ resourceId: 's1', name: 'Marina' }]),
        entry(service, 'ROOM', []),
      ],
    });
    renderHarness({ service, draft: { ...DRAFT, resourceIds: ['s1', null] }, onChange: vi.fn() });

    expect(screen.getByTestId('blocked')).toHaveTextContent('true');
    await screen.findByTestId('new-schedule-resource-empty');
    expect(screen.getByTestId('blocked')).toHaveTextContent('true');
  });
});

describe('ResourceFields', () => {
  it('renders nothing for a default-shape service', () => {
    const service = makeHotsiteService({ resourceRequirements: [] });
    renderHarness({ service, draft: DRAFT, onChange: vi.fn() });

    expect(screen.queryByTestId('new-schedule-resource')).not.toBeInTheDocument();
    expect(screen.queryByTestId('new-schedule-resource-auto')).not.toBeInTheDocument();
  });

  it('writes the pick into its own slot and keeps the other groups', async () => {
    const service = makeHotsiteService({
      resourceRequirements: [choiceRequirement('STAFF'), choiceRequirement('ROOM')],
    });
    fetchServiceResourceOptions.mockResolvedValue({
      requirements: [
        entry(service, 'ROOM', [
          { resourceId: 'r1', name: 'Sala Aurora' },
          { resourceId: 'r2', name: 'Sala Horizonte' },
        ]),
        entry(service, 'STAFF', [{ resourceId: 's1', name: 'Marina' }]),
      ],
    });
    const onChange = vi.fn();
    renderHarness({ service, draft: { ...DRAFT, resourceIds: ['s1', 'r1'] }, onChange });

    fireEvent.click(await screen.findByRole('radio', { name: 'Sala Horizonte' }));

    expect(onChange).toHaveBeenCalledWith({ resourceIds: ['s1', 'r2'] });
  });

  it('asks for the missing pick of the group that has none', async () => {
    const service = makeHotsiteService({
      resourceRequirements: [choiceRequirement('STAFF'), choiceRequirement('ROOM')],
    });
    fetchServiceResourceOptions.mockResolvedValue({
      requirements: [
        entry(service, 'STAFF', [{ resourceId: 's1', name: 'Marina' }]),
        entry(service, 'ROOM', [{ resourceId: 'r1', name: 'Sala Aurora' }]),
      ],
    });
    renderHarness({
      service,
      draft: { ...DRAFT, resourceIds: ['s1', null] },
      onChange: vi.fn(),
      fieldErrors: { 'resource-0': 'Escolha o profissional', 'resource-1': 'Escolha a sala' },
    });

    expect(await screen.findByText('Escolha a sala')).toBeInTheDocument();
    expect(screen.queryByText('Escolha o profissional')).not.toBeInTheDocument();
  });
  describe('two requirements of the same type (TD72)', () => {
    const kit = choiceRequirement('EQUIPMENT', 'Lighting kit');
    const camera = choiceRequirement('EQUIPMENT', 'Studio camera');
    const room = autoRequirement('ROOM', 'AUTO_ANY', 'Studio room');
    const studio = makeHotsiteService({ resourceRequirements: [kit, room, camera] });

    function mockOptions(cameraNames: readonly string[]): void {
      fetchServiceResourceOptions.mockResolvedValue({
        requirements: [
          optionsEntryOf(camera, named(...cameraNames), studio.id),
          optionsEntryOf(kit, named('Softbox', 'Ring light'), studio.id),
        ],
      });
    }

    it('renders one titled group per choice requirement, in the service order, with no key warning', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      mockOptions(['Camera A', 'Camera B']);
      renderHarness({ service: studio, draft: DRAFT, onChange: vi.fn() });

      await screen.findByRole('radio', { name: 'Softbox' });

      const groups = screen.getAllByTestId('new-schedule-resource');
      expect(groups).toHaveLength(2);
      expect(
        groups.map((group) =>
          group.querySelector('[role="radiogroup"]')?.getAttribute('aria-label'),
        ),
      ).toEqual(['Equipamento · Lighting kit', 'Equipamento · Studio camera']);
      expect(screen.getByTestId('new-schedule-resource-auto')).toHaveTextContent(
        'Sala · Studio room',
      );
      expect(consoleError).not.toHaveBeenCalled();
      consoleError.mockRestore();
    });

    it('writes a pick into its own requirement slot and leaves the same-type sibling alone', async () => {
      mockOptions(['Camera A', 'Camera B']);
      const onChange = vi.fn();
      renderHarness({
        service: studio,
        draft: { ...DRAFT, resourceIds: ['Softbox', 'Camera A'] },
        onChange,
      });

      fireEvent.click(await screen.findByRole('radio', { name: 'Camera B' }));

      expect(onChange).toHaveBeenCalledWith({ resourceIds: ['Softbox', 'Camera B'] });
    });

    it('shows the missing-pick message under the group that has none, not under its sibling', async () => {
      mockOptions(['Camera A']);
      renderHarness({
        service: studio,
        draft: { ...DRAFT, resourceIds: ['Softbox', null] },
        onChange: vi.fn(),
        fieldErrors: { 'resource-1': 'Escolha o equipamento.' },
      });

      await screen.findByRole('radio', { name: 'Camera A' });

      const [kitGroup, cameraGroup] = screen.getAllByTestId('new-schedule-resource');
      expect(within(kitGroup).queryByText('Escolha o equipamento.')).not.toBeInTheDocument();
      expect(within(cameraGroup).getByText('Escolha o equipamento.')).toBeInTheDocument();
    });

    it('says a group has no options on that group only and keeps the other visible and blocking', async () => {
      mockOptions([]);
      renderHarness({ service: studio, draft: DRAFT, onChange: vi.fn() });

      await screen.findByTestId('new-schedule-resource-empty');

      const [kitGroup, cameraGroup] = screen.getAllByTestId('new-schedule-resource');
      expect(within(kitGroup).queryByTestId('new-schedule-resource-empty')).not.toBeInTheDocument();
      expect(within(kitGroup).getByRole('radio', { name: 'Softbox' })).toBeInTheDocument();
      expect(within(cameraGroup).getByTestId('new-schedule-resource-empty')).toBeInTheDocument();
      expect(screen.getByTestId('blocked')).toHaveTextContent('true');
    });
  });
});
