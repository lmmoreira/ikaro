// @vitest-environment jsdom
import * as React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import { RequirementLabelField } from './RequirementLabelField';
import { requirementFeedback } from './requirement-feedback.fixture';

const PATH = 'resourceRequirements.1.label';

function renderField(props: Partial<React.ComponentProps<typeof RequirementLabelField>> = {}) {
  const onChange = vi.fn();
  const view = renderWithIntl(
    <RequirementLabelField
      idBase="flat-EQUIPMENT-1"
      path={PATH}
      value="Câmera"
      message={undefined}
      feedback={requirementFeedback()}
      onChange={onChange}
      {...props}
    />,
  );
  return { ...view, onChange };
}

describe('RequirementLabelField', () => {
  it('shows the plain hint and points the input at it when there is no message', async () => {
    const { container } = renderField();

    const input = screen.getByTestId('requirement-label');
    expect(input).toHaveValue('Câmera');
    expect(input).toHaveAttribute('maxlength', '80');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input.getAttribute('aria-describedby')).toBe('flat-EQUIPMENT-1-label-hint');
    expect(screen.queryByTestId('requirement-label-error')).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('replaces the hint with the message and describes the input by it', () => {
    renderField({ message: 'Informe um rótulo' });

    const input = screen.getByTestId('requirement-label');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.getAttribute('aria-describedby')).toBe(`error-${PATH}`);
    expect(screen.getByTestId('requirement-label-error')).toHaveTextContent('Informe um rótulo');
    expect(document.getElementById('flat-EQUIPMENT-1-label-hint')).toBeNull();
  });

  it('reports the typed value and hands the input to the caller ref', () => {
    const ref = React.createRef<HTMLInputElement>();
    const { onChange } = renderField({ inputRef: ref });

    fireEvent.change(screen.getByTestId('requirement-label'), { target: { value: 'Kit' } });

    expect(onChange).toHaveBeenCalledWith('Kit');
    expect(ref.current).toBe(screen.getByTestId('requirement-label'));
  });
});
