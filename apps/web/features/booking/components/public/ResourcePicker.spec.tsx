// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { HotsiteServiceResourceOptionsRequirement } from '@ikaro/types';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import { ResourcePicker } from './ResourcePicker';

function requirement(
  resourceType: HotsiteServiceResourceOptionsRequirement['resourceType'],
  names: string[],
  legIndex: number | null = null,
  label: string | null = null,
): HotsiteServiceResourceOptionsRequirement {
  return {
    requirementId: `requirement-${resourceType}-${legIndex ?? 'flat'}`,
    label,
    serviceId: 's1',
    legIndex,
    resourceType,
    selectionMode: 'CUSTOMER_CHOICE',
    requiredQuantity: 1,
    options: names.map((name, i) => ({ resourceId: `${resourceType}-${i}`, name })),
  };
}

const staff = requirement('STAFF', ['Camila Duarte', 'Bruno Alves']);
const room = requirement('ROOM', ['Sala Aurora', 'Sala Horizonte']);
const equipment = requirement('EQUIPMENT', ['Poltrona 1', 'Poltrona 2']);

function renderPicker(overrides: Partial<React.ComponentProps<typeof ResourcePicker>> = {}) {
  const props = {
    heading: 'Escolha o profissional',
    status: 'ready' as const,
    requirements: [staff],
    picks: [],
    onPick: vi.fn(),
    onRetry: vi.fn(),
    ...overrides,
  };
  renderWithIntl(<ResourcePicker {...props} />);
  return props;
}

describe('ResourcePicker', () => {
  it('renders the heading, one section per requirement and the names only', () => {
    renderPicker({ requirements: [staff, room, equipment], heading: 'Faça suas escolhas' });

    expect(screen.getByRole('heading', { name: 'Faça suas escolhas' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Profissional' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Sala' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Equipamento' })).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(6);
    expect(screen.getByText('Sala Horizonte')).toBeInTheDocument();
  });

  it('renders a room-only picker with its own heading and no staff section', () => {
    renderPicker({ heading: 'Escolha a sala', requirements: [room] });

    expect(screen.getByRole('group', { name: 'Sala' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Profissional' })).not.toBeInTheDocument();
  });

  it('pre-selects nothing and shows the single-section hint', () => {
    renderPicker();

    screen.getAllByRole('radio').forEach((radio) => expect(radio).not.toBeChecked());
    expect(screen.getByTestId('picker-hint')).toHaveTextContent(
      'Escolha um profissional para continuar.',
    );
  });

  it('shows the multi-section hint until every section has a pick', () => {
    renderPicker({
      requirements: [staff, room],
      picks: [{ requirementId: staff.requirementId, resourceId: 'STAFF-0' }],
    });

    expect(screen.getByTestId('picker-hint')).toHaveTextContent(
      'Escolha uma opção em cada seção para continuar.',
    );
  });

  it('marks the picked option checked and hides the hint once everything is picked', () => {
    renderPicker({
      picks: [{ requirementId: staff.requirementId, resourceId: 'STAFF-1' }],
    });

    expect(screen.getByRole('radio', { name: 'Bruno Alves' })).toBeChecked();
    expect(screen.queryByTestId('picker-hint')).not.toBeInTheDocument();
  });

  it('reports the requirement and resource id of a pick', async () => {
    const user = userEvent.setup();
    const { onPick } = renderPicker({ requirements: [staff, room] });

    await user.click(within(screen.getByRole('group', { name: 'Sala' })).getByText('Sala Aurora'));

    expect(onPick).toHaveBeenCalledWith(room, 'ROOM-0');
  });

  it('keeps one pick per requirement, so another leg’s pick does not check this one', () => {
    const leg1 = requirement('STAFF', ['Ana'], 1);
    const leg2 = requirement('STAFF', ['Ana'], 2);
    renderPicker({
      requirements: [leg1],
      picks: [{ requirementId: leg2.requirementId, resourceId: 'STAFF-0' }],
    });

    expect(screen.getByRole('radio')).not.toBeChecked();
  });

  describe('two requirements of the same type', () => {
    const kit = requirement('EQUIPMENT', ['Kit A', 'Kit B'], null, 'Kit de iluminação');
    const camera = {
      ...requirement('EQUIPMENT', ['Kit A', 'Kit B'], null, 'Câmera do estúdio'),
      requirementId: 'camera',
    };
    const sameType = [kit, camera];

    it('renders one labelled section each, with the type as a caption', () => {
      renderPicker({ requirements: sameType, heading: 'Faça suas escolhas' });

      const sections = screen.getAllByTestId('picker-section');
      expect(sections).toHaveLength(2);
      expect(screen.getByRole('group', { name: /Kit de iluminação/ })).toBeInTheDocument();
      expect(screen.getByRole('group', { name: /Câmera do estúdio/ })).toBeInTheDocument();
      expect(within(sections[0]!).getByText('Equipamento')).toBeInTheDocument();
      expect(sections.map((s) => s.getAttribute('data-requirement-id'))).toEqual([
        kit.requirementId,
        'camera',
      ]);
    });

    it('gives each section its own radio group, so the picks never share a selection', () => {
      renderPicker({
        requirements: sameType,
        picks: [
          { requirementId: kit.requirementId, resourceId: 'EQUIPMENT-0' },
          { requirementId: 'camera', resourceId: 'EQUIPMENT-1' },
        ],
      });

      const [kitSection, cameraSection] = screen.getAllByTestId('picker-section');
      expect(within(kitSection!).getByRole('radio', { name: /Kit A/ })).toBeChecked();
      expect(within(cameraSection!).getByRole('radio', { name: /Kit B/ })).toBeChecked();
      expect(within(kitSection!).getByRole('radio', { name: /Kit B/ })).not.toBeChecked();
    });

    it('names the sibling that holds a resource and still lets the customer choose it', async () => {
      const user = userEvent.setup();
      const { onPick } = renderPicker({
        requirements: sameType,
        picks: [{ requirementId: 'camera', resourceId: 'EQUIPMENT-0' }],
      });

      const kitSection = screen.getAllByTestId('picker-section')[0]!;
      expect(within(kitSection).getByTestId('picker-option-taken')).toHaveTextContent(
        'Já escolhida em Câmera do estúdio',
      );
      const taken = within(kitSection).getByRole('radio', { name: /Kit A/ });
      expect(taken).toBeEnabled();

      await user.click(taken);
      expect(onPick).toHaveBeenCalledWith(kit, 'EQUIPMENT-0');
    });

    it('shows the section message, with no role, only on an unpicked section marked to repick', () => {
      renderPicker({
        requirements: sameType,
        picks: [{ requirementId: kit.requirementId, resourceId: 'EQUIPMENT-0' }],
        repickIds: new Set([kit.requirementId, 'camera']),
      });

      const [kitSection, cameraSection] = screen.getAllByTestId('picker-section');
      expect(within(kitSection!).queryByText(/Escolha novamente nesta seção/)).toBeNull();
      const message = within(cameraSection!).getByText('Escolha novamente nesta seção.');
      expect(message).not.toHaveAttribute('role');
      expect(cameraSection).toHaveAttribute('aria-describedby', message.id);
    });

    it('has no accessibility violations', async () => {
      const { container } = renderWithIntl(
        <ResourcePicker
          heading="Faça suas escolhas"
          status="ready"
          requirements={sameType}
          picks={[{ requirementId: 'camera', resourceId: 'EQUIPMENT-0' }]}
          repickIds={new Set([kit.requirementId])}
          onPick={vi.fn()}
          onRetry={vi.fn()}
        />,
      );

      expect(await axe(container)).toHaveNoViolations();
    });
  });

  it('shows the loading state instead of the sections', () => {
    renderPicker({ status: 'loading' });

    expect(screen.getByTestId('picker-loading')).toBeInTheDocument();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });

  it('shows the fetch error with a retry', async () => {
    const user = userEvent.setup();
    const { onRetry } = renderPicker({ status: 'error' });

    expect(screen.getByTestId('picker-load-error')).toHaveTextContent(
      'Não foi possível carregar as opções.',
    );
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(onRetry).toHaveBeenCalled();
  });

  it('renders the subtitle and summary line when given', () => {
    renderPicker({
      subtitle: 'Jornada · Etapa 2 de 3 da jornada',
      summaryLine: 'Corte — R$ 90,00 — 50 min',
    });

    expect(screen.getByText('Jornada · Etapa 2 de 3 da jornada')).toBeInTheDocument();
    expect(screen.getByText('Corte — R$ 90,00 — 50 min')).toBeInTheDocument();
  });
});
