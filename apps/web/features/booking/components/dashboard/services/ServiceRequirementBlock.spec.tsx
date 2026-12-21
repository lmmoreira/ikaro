// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ResourceResponse } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import { ServiceRequirementBlock } from './ServiceRequirementBlock';
import { requirementFeedback } from './requirement-feedback.fixture';
import type { EditableRequirement } from '@/features/booking/model/editable-service-items';

const CAMERA: ResourceResponse = {
  id: 'cam-1',
  type: 'EQUIPMENT',
  refId: null,
  name: 'Câmera A',
  workingHours: null,
  turnoverMinutes: 0,
  maxCapacity: null,
  isActive: true,
};

const REQUIREMENT: EditableRequirement = {
  id: 'req-cam',
  label: 'Câmera',
  type: 'EQUIPMENT',
  selectionMode: 'AUTO_ANY',
  resourcePoolIds: ['cam-1'],
  requiredQuantity: 1,
};

function renderBlock(props: Partial<React.ComponentProps<typeof ServiceRequirementBlock>> = {}) {
  const onChange = vi.fn();
  const onRemove = vi.fn();
  const view = renderWithIntl(
    <ServiceRequirementBlock
      type="EQUIPMENT"
      typeLabel="Equipamento"
      row={{ requirement: REQUIREMENT, index: 3, ordinal: 2 }}
      repeated
      availableResources={[CAMERA]}
      scope="flat"
      legIndex={null}
      eligibilityReady
      feedback={requirementFeedback()}
      labelError={null}
      overlap={null}
      demandShortfall={null}
      onChange={onChange}
      onRemove={onRemove}
      {...props}
    />,
  );
  return { ...view, onChange, onRemove };
}

describe('ServiceRequirementBlock', () => {
  it('draws the heading and label in the legend and names the remove button after the row', () => {
    renderBlock();

    expect(screen.getByRole('group', { name: 'Equipamento 2 · Câmera' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Remover Equipamento 2 · Câmera' })).toBeVisible();
  });

  it('draws a lone requirement as its bare fields: no fieldset, no label, no remove', () => {
    renderBlock({ repeated: false });

    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.queryByTestId('requirement-label')).not.toBeInTheDocument();
    expect(screen.queryByTestId('requirement-remove')).not.toBeInTheDocument();
    expect(screen.getByTestId('resource-type-quantity')).toBeVisible();
  });

  it('reports the row index when it is removed', async () => {
    const user = userEvent.setup();
    const { onRemove } = renderBlock();

    await user.click(screen.getByTestId('requirement-remove'));

    expect(onRemove).toHaveBeenCalledWith(3);
  });

  it('caps the label at the backend length', () => {
    renderBlock();

    expect(screen.getByTestId('requirement-label')).toHaveAttribute('maxlength', '80');
  });

  it('keeps the id and label when the quantity changes', () => {
    const { onChange } = renderBlock();

    fireEvent.change(screen.getByTestId('resource-type-quantity'), { target: { value: '2' } });

    expect(onChange).toHaveBeenCalledWith(
      3,
      expect.objectContaining({ id: 'req-cam', label: 'Câmera', requiredQuantity: 2 }),
    );
  });

  it('announces the combined-demand error through the quantity field', () => {
    renderBlock({ demandShortfall: { demand: 3, candidates: 2 } });

    const quantity = screen.getByTestId('resource-type-quantity');
    const error = screen.getByTestId('requirement-demand-error');
    expect(quantity).toHaveAttribute('aria-invalid', 'true');
    expect(quantity.getAttribute('aria-describedby')).toContain(error.id);
  });

  it('points the label at its hint, or at its error when it has one', () => {
    const { rerender } = renderBlock();
    expect(screen.getByTestId('requirement-label').getAttribute('aria-describedby')).toMatch(
      /label-hint$/,
    );

    rerender(
      <ServiceRequirementBlock
        type="EQUIPMENT"
        typeLabel="Equipamento"
        row={{ requirement: REQUIREMENT, index: 3, ordinal: 2 }}
        repeated
        availableResources={[CAMERA]}
        scope="flat"
        legIndex={null}
        eligibilityReady
        feedback={requirementFeedback()}
        labelError="duplicate"
        overlap={null}
        demandShortfall={null}
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    const label = screen.getByTestId('requirement-label');
    expect(label).toHaveAttribute('aria-invalid', 'true');
    expect(label.getAttribute('aria-describedby')).toBe(
      screen.getByTestId('requirement-label-error').id,
    );
  });
});
