// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ResourceResponse, ResourceType } from '@ikaro/types';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import { ServiceResourceTypeFields } from './ServiceResourceTypeFields';
import { requirementFeedback } from './requirement-feedback.fixture';
import type { EditableRequirement } from '@/features/booking/model/editable-service-items';

function resource(id: string, type: ResourceType, name: string): ResourceResponse {
  return {
    id,
    type,
    refId: null,
    name,
    workingHours: null,
    turnoverMinutes: 0,
    maxCapacity: null,
    isActive: true,
  };
}

const STAFF_A = resource('staff-1', 'STAFF', 'Renata Souza');
const STAFF_B = resource('staff-2', 'STAFF', 'Maria Santos');
const KIT = resource('kit-1', 'EQUIPMENT', 'Kit Softbox');
const KIT_B = resource('kit-2', 'EQUIPMENT', 'Kit LED painel');
const CAMERA = resource('cam-1', 'EQUIPMENT', 'Câmera A');

function requirement(
  type: ResourceType,
  patch: Partial<EditableRequirement> = {},
): EditableRequirement {
  return {
    type,
    selectionMode: 'AUTO_ANY',
    resourcePoolIds: null,
    requiredQuantity: 1,
    ...patch,
  };
}

interface RenderOptions {
  readonly type?: ResourceType;
  readonly requirements?: EditableRequirement[];
  readonly available?: ResourceResponse[];
  readonly eligibilityReady?: boolean;
  readonly legIndex?: number | null;
  readonly fieldErrors?: Record<string, string>;
}

function renderType(options: RenderOptions = {}) {
  const handlers = {
    onToggle: vi.fn(),
    onAdd: vi.fn(),
    onRemove: vi.fn(),
    onChange: vi.fn(),
  };
  const legIndex = options.legIndex === undefined ? null : options.legIndex;
  const view = renderWithIntl(
    <ServiceResourceTypeFields
      type={options.type ?? 'STAFF'}
      requirements={options.requirements ?? []}
      availableResources={options.available ?? [STAFF_A, STAFF_B]}
      scope={legIndex === null ? 'flat' : `leg-${legIndex}`}
      legIndex={legIndex}
      eligibilityReady={options.eligibilityReady}
      feedback={requirementFeedback(options.fieldErrors)}
      {...handlers}
    />,
  );
  return { ...view, ...handlers };
}

function twoEquipment(): EditableRequirement[] {
  return [
    requirement('EQUIPMENT', {
      id: 'req-kit',
      label: 'Kit de iluminação',
      resourcePoolIds: ['kit-1', 'kit-2'],
    }),
    requirement('EQUIPMENT', { id: 'req-cam', label: 'Câmera', resourcePoolIds: ['cam-1'] }),
  ];
}

const EQUIPMENT_POOL = [KIT, KIT_B, CAMERA];

describe('ServiceResourceTypeFields — one requirement', () => {
  it('renders unchecked with no detail fields when the type is not used', () => {
    renderType();

    expect(screen.getByTestId('resource-type-checkbox')).not.toBeChecked();
    expect(screen.queryByTestId('resource-type-quantity')).not.toBeInTheDocument();
    expect(screen.queryByTestId('requirement-add')).not.toBeInTheDocument();
  });

  it('calls onToggle when the checkbox is toggled', async () => {
    const user = userEvent.setup();
    const { onToggle } = renderType();

    await user.click(screen.getByTestId('resource-type-checkbox'));

    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it('draws a lone requirement with no label field and no block chrome', () => {
    renderType({
      requirements: [
        requirement('STAFF', { resourcePoolIds: ['staff-1'], selectionMode: 'CUSTOMER_CHOICE' }),
      ],
    });

    expect(screen.getByTestId('resource-type-checkbox')).toBeChecked();
    expect(screen.getByTestId('resource-type-checkbox')).toBeEnabled();
    expect(screen.queryByTestId('requirement-block')).not.toBeInTheDocument();
    expect(screen.queryByTestId('requirement-label')).not.toBeInTheDocument();
    expect(screen.getByTestId('resource-type-quantity')).toHaveValue(1);
    const chips = screen.getByTestId('resource-type-eligible-chips');
    expect(within(chips).getByText('Renata Souza')).toBeInTheDocument();
    expect(within(chips).queryByText('Maria Santos')).not.toBeInTheDocument();
  });

  it('adds a resource to the eligible pool and keeps the row id and label', async () => {
    const user = userEvent.setup();
    const { onChange } = renderType({
      requirements: [
        requirement('STAFF', { id: 'req-1', label: 'Principal', resourcePoolIds: ['staff-1'] }),
      ],
    });

    await user.selectOptions(screen.getByTestId('resource-type-add-eligible'), 'staff-2');

    expect(onChange).toHaveBeenCalledWith(
      0,
      expect.objectContaining({
        id: 'req-1',
        label: 'Principal',
        resourcePoolIds: ['staff-1', 'staff-2'],
      }),
    );
  });

  it('removes a resource from the eligible pool via the chip remove button', async () => {
    const user = userEvent.setup();
    const { onChange } = renderType({
      requirements: [
        requirement('STAFF', { id: 'req-1', resourcePoolIds: ['staff-1', 'staff-2'] }),
      ],
    });

    await user.click(screen.getByLabelText('Remover Renata Souza'));

    expect(onChange).toHaveBeenCalledWith(
      0,
      expect.objectContaining({ id: 'req-1', resourcePoolIds: ['staff-2'] }),
    );
  });

  it('keeps a wholly stale saved pool as saved when an unrelated field is edited', () => {
    const { onChange } = renderType({
      requirements: [
        requirement('STAFF', { id: 'req-1', resourcePoolIds: ['staff-gone'], requiredQuantity: 1 }),
      ],
    });

    fireEvent.change(screen.getByTestId('resource-type-quantity'), { target: { value: '2' } });

    expect(onChange).toHaveBeenLastCalledWith(
      0,
      expect.objectContaining({ resourcePoolIds: ['staff-gone'], requiredQuantity: 2 }),
    );
  });

  it('keeps the saved pool while the active resources are still loading', () => {
    const { onChange } = renderType({
      requirements: [
        requirement('STAFF', { id: 'req-1', resourcePoolIds: ['staff-1'], requiredQuantity: 1 }),
      ],
      available: [],
      eligibilityReady: false,
    });

    fireEvent.change(screen.getByTestId('resource-type-quantity'), { target: { value: '2' } });

    expect(onChange).toHaveBeenLastCalledWith(
      0,
      expect.objectContaining({ resourcePoolIds: ['staff-1'] }),
    );
  });

  it('derives AUTO_FUNGIBLE_POOL from requiredQuantity > 1 while auto-assign is selected', () => {
    const { onChange } = renderType({
      requirements: [
        requirement('STAFF', { id: 'req-1', resourcePoolIds: ['staff-1', 'staff-2'] }),
      ],
    });

    fireEvent.change(screen.getByTestId('resource-type-quantity'), { target: { value: '3' } });

    expect(onChange).toHaveBeenLastCalledWith(
      0,
      expect.objectContaining({
        id: 'req-1',
        requiredQuantity: 3,
        selectionMode: 'AUTO_FUNGIBLE_POOL',
      }),
    );
  });

  it('sets CUSTOMER_CHOICE and NONE through their own radios', async () => {
    const user = userEvent.setup();
    const { onChange } = renderType({ requirements: [requirement('STAFF', { id: 'req-1' })] });

    await user.click(screen.getByText('Cliente escolhe entre os elegíveis'));
    expect(onChange).toHaveBeenLastCalledWith(
      0,
      expect.objectContaining({ id: 'req-1', selectionMode: 'CUSTOMER_CHOICE' }),
    );

    expect(screen.getByTestId('resource-selection-mode-none')).not.toBeChecked();
    await user.click(screen.getByTestId('resource-selection-mode-none'));
    expect(onChange).toHaveBeenLastCalledWith(
      0,
      expect.objectContaining({ selectionMode: 'NONE' }),
    );
  });

  it('keeps a NONE selection when requiredQuantity changes (only AUTO re-derives)', () => {
    const { onChange } = renderType({
      requirements: [requirement('STAFF', { selectionMode: 'NONE' })],
    });

    fireEvent.change(screen.getByTestId('resource-type-quantity'), { target: { value: '2' } });

    expect(onChange).toHaveBeenLastCalledWith(
      0,
      expect.objectContaining({ requiredQuantity: 2, selectionMode: 'NONE' }),
    );
  });

  it('shows an inline error under the quantity when it exceeds the eligible resources', () => {
    renderType({
      requirements: [
        requirement('STAFF', {
          selectionMode: 'AUTO_FUNGIBLE_POOL',
          resourcePoolIds: ['staff-1'],
          requiredQuantity: 2,
        }),
      ],
    });

    const message = screen.getByTestId('resource-type-quantity-error');
    expect(message).toHaveTextContent('(2)');
    expect(message).not.toHaveAttribute('role');
    const quantity = screen.getByTestId('resource-type-quantity');
    expect(quantity).toHaveAttribute('aria-invalid', 'true');
    expect(quantity.getAttribute('aria-describedby')).toContain(message.id);
  });

  it('shows no quantity error when the eligible resources cover the quantity', () => {
    renderType({
      requirements: [
        requirement('STAFF', {
          selectionMode: 'AUTO_FUNGIBLE_POOL',
          resourcePoolIds: ['staff-1', 'staff-2'],
          requiredQuantity: 2,
        }),
      ],
    });

    expect(screen.queryByTestId('resource-type-quantity-error')).not.toBeInTheDocument();
  });

  it('shows the stale-pool notice, not a second quantity error, when every saved eligible resource is inactive', () => {
    renderType({
      requirements: [
        requirement('STAFF', { resourcePoolIds: ['staff-gone'], requiredQuantity: 2 }),
      ],
    });

    expect(screen.getByTestId('resource-type-stale-pool')).toBeInTheDocument();
    expect(screen.queryByTestId('resource-type-quantity-error')).not.toBeInTheDocument();
  });

  it('shows neither eligibility message while the active resources are still loading', () => {
    renderType({
      requirements: [
        requirement('STAFF', { resourcePoolIds: ['staff-gone'], requiredQuantity: 3 }),
      ],
      available: [],
      eligibilityReady: false,
    });

    expect(screen.queryByTestId('resource-type-stale-pool')).not.toBeInTheDocument();
    expect(screen.queryByTestId('resource-type-quantity-error')).not.toBeInTheDocument();
  });

  it('shows the unit of the required quantity', () => {
    renderType({ requirements: [requirement('STAFF')] });

    expect(screen.getByTestId('resource-type-quantity').parentElement).toHaveTextContent('unid.');
  });

  it('adds a second requirement from the type card', async () => {
    const user = userEvent.setup();
    const { onAdd } = renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: [requirement('EQUIPMENT', { id: 'req-kit' })],
    });

    await user.click(screen.getByTestId('requirement-add'));

    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('names the add button for the type and offers none for LOCATION', () => {
    renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: [requirement('EQUIPMENT')],
    });
    expect(screen.getByTestId('requirement-add')).toHaveTextContent(
      '+ Adicionar outro equipamento',
    );
  });
});

describe('ServiceResourceTypeFields — several requirements', () => {
  it('draws one bordered block per requirement with its heading, label and remove button', () => {
    renderType({ type: 'EQUIPMENT', available: EQUIPMENT_POOL, requirements: twoEquipment() });

    const blocks = screen.getAllByTestId('requirement-block');
    expect(blocks).toHaveLength(2);
    expect(screen.getByRole('group', { name: /Equipamento 1 · Kit de iluminação/ })).toBe(
      blocks[0],
    );
    expect(within(blocks[1]!).getByTestId('requirement-label')).toHaveValue('Câmera');
    expect(
      within(blocks[1]!).getByRole('button', { name: 'Remover Equipamento 2 · Câmera' }),
    ).toBeVisible();
  });

  it('numbers headings per type, not per list, and carries the row index for the E2E', () => {
    renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: [requirement('STAFF'), ...twoEquipment()],
    });

    const blocks = screen.getAllByTestId('requirement-block');
    expect(blocks.map((block) => block.getAttribute('data-requirement-index'))).toEqual(['1', '2']);
    expect(within(blocks[0]!).getByText(/Equipamento 1/)).toBeVisible();
  });

  it('disables the type checkbox with a hint while it holds two or more requirements', async () => {
    const user = userEvent.setup();
    const { onToggle } = renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: twoEquipment(),
    });

    const checkbox = screen.getByTestId('resource-type-checkbox');
    expect(checkbox).toBeDisabled();
    expect(checkbox).toBeChecked();
    expect(checkbox.getAttribute('aria-describedby')).not.toBeNull();
    await user.click(checkbox);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('keeps the id and the label on every edit of a row', async () => {
    const user = userEvent.setup();
    const { onChange } = renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: twoEquipment(),
    });

    await user.click(screen.getAllByTestId('resource-selection-mode-customer-choice')[1]!);

    expect(onChange).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ id: 'req-cam', label: 'Câmera', selectionMode: 'CUSTOMER_CHOICE' }),
    );
  });

  it('edits the label of one row', async () => {
    const user = userEvent.setup();
    const { onChange } = renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: twoEquipment(),
    });

    await user.type(screen.getAllByTestId('requirement-label')[0]!, 'X');

    expect(onChange).toHaveBeenLastCalledWith(
      0,
      expect.objectContaining({ id: 'req-kit', label: 'Kit de iluminaçãoX' }),
    );
  });

  it('removes one requirement by its index in the whole list', async () => {
    const user = userEvent.setup();
    const { onRemove } = renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: [requirement('STAFF'), ...twoEquipment()],
    });

    await user.click(screen.getAllByTestId('requirement-remove')[1]!);

    expect(onRemove).toHaveBeenCalledWith(2);
  });

  it('gives each requirement its own radio group', () => {
    renderType({ type: 'EQUIPMENT', available: EQUIPMENT_POOL, requirements: twoEquipment() });

    const names = screen
      .getAllByTestId('resource-selection-mode-auto')
      .map((radio) => radio.getAttribute('name'));
    expect(new Set(names).size).toBe(2);
  });

  it('flags a missing label on every row once the type repeats', () => {
    renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: [requirement('EQUIPMENT'), requirement('EQUIPMENT', { label: '  ' })],
    });

    const errors = screen.getAllByTestId('requirement-label-error');
    expect(errors).toHaveLength(2);
    expect(errors[0]).toHaveTextContent('Informe um rótulo');
    expect(screen.getAllByTestId('requirement-label')[0]).toHaveAttribute('aria-invalid', 'true');
  });

  it('flags a duplicate label, trimmed and case-insensitive, on the repeated rows', () => {
    renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: [
        requirement('EQUIPMENT', { label: 'Kit' }),
        requirement('EQUIPMENT', { label: ' kit ' }),
      ],
    });

    expect(screen.getAllByTestId('requirement-label-error')[1]).toHaveTextContent(
      'não podem ter o mesmo rótulo',
    );
  });

  it('shows the label error the API named for this row, by its backend field path', () => {
    renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: twoEquipment(),
      legIndex: 2,
      fieldErrors: { 'legs.2.resourceRequirements.1.label': 'Rótulo já usado.' },
    });

    expect(screen.getByTestId('requirement-label-error')).toHaveTextContent('Rótulo já usado.');
    expect(screen.getAllByTestId('requirement-label')[1]).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByTestId('requirement-label')[0]).not.toHaveAttribute('aria-invalid');
  });

  it('shows the quantity error the API named for this row', () => {
    renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: twoEquipment(),
      fieldErrors: { 'resourceRequirements.0.requiredQuantity': 'Não cabe.' },
    });

    expect(screen.getByTestId('resource-type-quantity-error')).toHaveTextContent('Não cabe.');
  });

  it('disables add with the limit hint at four requirements of the type', () => {
    renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: Array.from({ length: 4 }, (_, index) =>
        requirement('EQUIPMENT', { id: `r${index}`, label: `Item ${index}` }),
      ),
    });

    expect(screen.getByTestId('requirement-add')).toBeDisabled();
    expect(screen.getByTestId('requirement-count-hint')).toHaveTextContent('Limite de 4 itens');
  });

  it('notes a resource two rows share, as information only', () => {
    renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: [
        requirement('EQUIPMENT', { label: 'Kit', resourcePoolIds: ['kit-1', 'cam-1'] }),
        requirement('EQUIPMENT', { label: 'Apoio', resourcePoolIds: ['cam-1', 'kit-2'] }),
      ],
    });

    expect(screen.getAllByTestId('requirement-overlap-note')[0]).toHaveTextContent(
      'Câmera A também é elegível em Equipamento 2',
    );
    expect(screen.queryByTestId('requirement-demand-error')).not.toBeInTheDocument();
  });

  it('shows the combined-demand error on the last row when the pools cannot fill both', () => {
    renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: [
        requirement('EQUIPMENT', { label: 'Principal', resourcePoolIds: ['cam-1'] }),
        requirement('EQUIPMENT', { label: 'Apoio', resourcePoolIds: ['cam-1'] }),
      ],
    });

    const errors = screen.getAllByTestId('requirement-demand-error');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toHaveTextContent('precisam de 2, mas só há 1');
    const blocks = screen.getAllByTestId('requirement-block');
    expect(within(blocks[1]!).getByTestId('requirement-demand-error')).toBeVisible();
  });

  it('shows no combined-demand error while the active resources are still loading', () => {
    renderType({
      type: 'EQUIPMENT',
      available: [],
      eligibilityReady: false,
      requirements: [
        requirement('EQUIPMENT', { label: 'A', resourcePoolIds: ['cam-1'] }),
        requirement('EQUIPMENT', { label: 'B', resourcePoolIds: ['cam-1'] }),
      ],
    });

    expect(screen.queryByTestId('requirement-demand-error')).not.toBeInTheDocument();
  });

  it('has no accessibility violations with two requirements of one type', async () => {
    const { container } = renderType({
      type: 'EQUIPMENT',
      available: EQUIPMENT_POOL,
      requirements: twoEquipment(),
    });

    expect(await axe(container)).toHaveNoViolations();
  });

  it('moves focus to the add button after a remove', async () => {
    const user = userEvent.setup();
    renderType({ type: 'EQUIPMENT', available: EQUIPMENT_POOL, requirements: twoEquipment() });

    await user.click(screen.getAllByTestId('requirement-remove')[0]!);

    expect(screen.getByTestId('requirement-add')).toHaveFocus();
  });
});
