// @vitest-environment jsdom
import * as React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import { RequirementQuantityField } from './RequirementQuantityField';
import { requirementFeedback } from './requirement-feedback.fixture';

const PATH = 'resourceRequirements.0.requiredQuantity';

function renderField(props: Partial<React.ComponentProps<typeof RequirementQuantityField>> = {}) {
  const onChange = vi.fn();
  const view = renderWithIntl(
    <RequirementQuantityField
      idBase="flat-EQUIPMENT-0"
      path={PATH}
      value={2}
      exceedsCandidates={null}
      hasDemandError={false}
      feedback={requirementFeedback()}
      onChange={onChange}
      {...props}
    />,
  );
  return { ...view, onChange };
}

describe('RequirementQuantityField', () => {
  it('is a plain field with no error while nothing is wrong', async () => {
    const { container } = renderField();

    const input = screen.getByTestId('resource-type-quantity');
    expect(input).toHaveValue(2);
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByTestId('resource-type-quantity-error')).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('names the candidates when the quantity asks for more than exist', () => {
    renderField({ exceedsCandidates: 1 });

    expect(screen.getByTestId('resource-type-quantity')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('resource-type-quantity-error')).toHaveTextContent(/1/);
  });

  it("prefers the backend's message over the form's own bound", () => {
    renderField({ exceedsCandidates: 1, feedback: requirementFeedback({ [PATH]: 'Limite de 8' }) });

    expect(screen.getByTestId('resource-type-quantity-error')).toHaveTextContent('Limite de 8');
  });

  it('is described by the combined-demand error when the row carries one', () => {
    renderField({ hasDemandError: true });

    const input = screen.getByTestId('resource-type-quantity');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.getAttribute('aria-describedby')).toContain('flat-EQUIPMENT-0-demand-error');
  });

  it('reports the typed quantity as text', () => {
    const { onChange } = renderField();

    fireEvent.change(screen.getByTestId('resource-type-quantity'), { target: { value: '4' } });

    expect(onChange).toHaveBeenCalledWith('4');
  });
});
