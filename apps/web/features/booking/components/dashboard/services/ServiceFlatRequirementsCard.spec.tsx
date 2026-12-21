// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { renderWithIntl } from '@/test-utils';
import { ServiceFlatRequirementsCard } from './ServiceFlatRequirementsCard';
import { requirementFeedback } from './requirement-feedback.fixture';
import type { EditableRequirement } from '@/features/booking/model/editable-service-items';

const STAFF_REQUIREMENT: EditableRequirement = {
  type: 'STAFF',
  selectionMode: 'AUTO_ANY',
  resourcePoolIds: null,
  requiredQuantity: 1,
};

function renderCard(
  requirements: EditableRequirement[],
  handlers: {
    onToggleType?: () => void;
    onAddRequirement?: (type: string) => void;
    onRemoveRequirement?: (index: number) => void;
  } = {},
) {
  return renderWithIntl(
    <ServiceFlatRequirementsCard
      requirements={requirements}
      availableByType={() => []}
      eligibilityReady
      feedback={requirementFeedback()}
      onToggleType={handlers.onToggleType ?? vi.fn()}
      onAddRequirement={handlers.onAddRequirement ?? vi.fn()}
      onRemoveRequirement={handlers.onRemoveRequirement ?? vi.fn()}
      onChangeRequirement={vi.fn()}
    />,
  );
}

describe('ServiceFlatRequirementsCard', () => {
  it('shows the empty state when no resource type is checked — a valid resource-free service', () => {
    renderCard([]);

    expect(screen.getByTestId('resource-empty-state')).toBeInTheDocument();
  });

  it('hides the empty state once a requirement exists', () => {
    renderCard([STAFF_REQUIREMENT]);

    expect(screen.queryByTestId('resource-empty-state')).not.toBeInTheDocument();
  });

  it('reports a toggled resource type', async () => {
    const user = userEvent.setup();
    const onToggleType = vi.fn();
    const { container } = renderCard([], { onToggleType });

    await user.click(
      container.querySelector(
        '[data-testid="resource-type-checkbox"][data-scope="flat"][data-resource-type="ROOM"]',
      )!,
    );

    expect(onToggleType).toHaveBeenCalledWith('ROOM', true);
  });

  it('never offers LOCATION, and keeps a stored LOCATION row out of the cards', () => {
    renderCard([
      { type: 'LOCATION', selectionMode: 'NONE', resourcePoolIds: null, requiredQuantity: 1 },
      STAFF_REQUIREMENT,
    ]);

    const types = screen
      .getAllByTestId('resource-type-fields')
      .map((card) => card.getAttribute('data-resource-type'));
    expect(types).toEqual(['STAFF', 'ROOM', 'EQUIPMENT']);
  });

  it('adds a requirement of a type from its card and removes one by its list index', async () => {
    const user = userEvent.setup();
    const onAddRequirement = vi.fn();
    const onRemoveRequirement = vi.fn();
    renderCard(
      [
        { type: 'LOCATION', selectionMode: 'NONE', resourcePoolIds: null, requiredQuantity: 1 },
        { ...STAFF_REQUIREMENT, id: 'a', label: 'Um' },
        { ...STAFF_REQUIREMENT, id: 'b', label: 'Dois' },
      ],
      { onAddRequirement, onRemoveRequirement },
    );

    await user.click(screen.getByTestId('requirement-add'));
    await user.click(screen.getAllByTestId('requirement-remove')[1]!);

    expect(onAddRequirement).toHaveBeenCalledWith('STAFF');
    // The LOCATION row counts: the second STAFF row is index 2 of the submitted list.
    expect(onRemoveRequirement).toHaveBeenCalledWith(2);
  });
});
