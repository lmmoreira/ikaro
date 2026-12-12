// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { OperatorDateField } from './OperatorDateField';
import { pickOperatorDay } from './pick-operator-day';

function renderField(props: Partial<React.ComponentProps<typeof OperatorDateField>> = {}) {
  const onChange = vi.fn();
  renderWithIntl(
    <OperatorDateField
      id="f-id"
      testId="f"
      value=""
      min="2026-12-16"
      invalid={false}
      onChange={onChange}
      {...props}
    />,
  );
  return onChange;
}

describe('OperatorDateField', () => {
  it('shows the placeholder until a day is chosen, then the day in the tenant format', () => {
    const { unmount } = renderWithIntl(
      <OperatorDateField id="a" testId="a" value="" invalid={false} onChange={vi.fn()} />,
    );
    expect(screen.getByTestId('a')).toHaveTextContent('Escolher data');
    unmount();

    renderField({ value: '2026-12-23' });
    expect(screen.getByTestId('f')).toHaveTextContent('23/12/2026');
  });

  it('opens on the month of the minimum, reports the clicked day and closes', () => {
    const onChange = renderField();

    pickOperatorDay('f', 23);

    expect(onChange).toHaveBeenCalledWith('2026-12-23');
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
  });

  it('NEGATIVE: a day before the minimum cannot be picked', () => {
    const onChange = renderField();

    fireEvent.click(screen.getByTestId('f'));
    const day = within(screen.getByRole('grid')).getByRole('button', { name: /(^|\D)15(\D|$)/ });

    expect(day).toBeDisabled();
    fireEvent.click(day);
    expect(onChange).not.toHaveBeenCalled();
    expect(
      within(screen.getByRole('grid')).getByRole('button', { name: /(^|\D)16(\D|$)/ }),
    ).toBeEnabled();
  });

  it('marks the trigger invalid and carries the label id', () => {
    renderField({ invalid: true });

    expect(screen.getByTestId('f')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('f')).toHaveAttribute('id', 'f-id');
  });

  it('points the trigger at its error message only while invalid', () => {
    renderField({ invalid: true, errorId: 'f-error' });

    expect(screen.getByTestId('f')).toHaveAttribute('aria-describedby', 'f-error');
  });

  it('NEGATIVE: carries no description while valid', () => {
    renderField({ errorId: 'f-error' });

    expect(screen.getByTestId('f')).not.toHaveAttribute('aria-describedby');
  });

  it('is not marked invalid while valid', () => {
    renderField();

    expect(screen.getByTestId('f')).not.toHaveAttribute('aria-invalid');
  });
});
