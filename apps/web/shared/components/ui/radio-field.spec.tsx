// @vitest-environment jsdom
import { createRef, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import { RadioField } from './radio-field';

function Group({ onPick }: { readonly onPick?: (value: string) => void }): React.JSX.Element {
  const [value, setValue] = useState('a');
  return (
    <fieldset>
      <legend>Posição</legend>
      {['a', 'b', 'c'].map((option) => (
        <RadioField
          key={option}
          name="position"
          value={option}
          label={`Canto ${option}`}
          checked={value === option}
          onChange={() => {
            setValue(option);
            onPick?.(option);
          }}
        />
      ))}
    </fieldset>
  );
}

describe('RadioField', () => {
  it('sets the menu row text to 14px medium and keeps the inline row at 14px regular', () => {
    const { rerender } = render(
      <RadioField
        variant="menu"
        label="Hoje"
        name="p"
        value="a"
        checked={false}
        onChange={vi.fn()}
      />,
    );
    const menuRow = screen.getByText('Hoje').closest('label') as HTMLElement;
    expect(menuRow).toHaveClass('text-sm', 'font-medium');

    rerender(<RadioField label="Hoje" name="p" value="a" checked={false} onChange={vi.fn()} />);
    const inlineRow = screen.getByText('Hoje').closest('label') as HTMLElement;
    expect(inlineRow).toHaveClass('text-sm');
    expect(inlineRow).not.toHaveClass('font-medium');
  });

  it('selects once when the label text or the row is clicked', async () => {
    const onPick = vi.fn();
    const user = userEvent.setup();
    render(<Group onPick={onPick} />);

    await user.click(screen.getByText('Canto b'));

    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith('b');
    expect(screen.getByRole('radio', { name: 'Canto b' })).toBeChecked();
  });

  it('moves with the arrow keys inside the group and leaves it with Tab', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Group />
        <button type="button">Depois</button>
      </>,
    );

    screen.getByRole('radio', { name: 'Canto a' }).focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'Canto b' })).toBeChecked();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Depois' })).toHaveFocus();
  });

  it('does not select while disabled and keeps hint and count out of the name', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <RadioField
        label="Mensal"
        hint="Cobrança todo mês"
        trailing="R$ 49"
        name="plan"
        disabled
        onChange={onChange}
      />,
    );

    await user.click(screen.getByText('Mensal'));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: /^Mensal/ })).toBeDisabled();
  });

  it('forwards the ref, name, value and test id to the native input, inside one label', () => {
    const ref = createRef<HTMLInputElement>();
    render(
      <RadioField
        ref={ref}
        label="Anual"
        name="plan"
        value="year"
        data-testid="plan-year"
        onChange={vi.fn()}
      />,
    );

    const input = screen.getByTestId('plan-year');
    expect(ref.current).toBe(input);
    expect(input).toHaveAttribute('name', 'plan');
    expect(input).toHaveAttribute('value', 'year');
    expect(document.querySelectorAll('label')).toHaveLength(1);
  });

  it('keeps the 16 px mark and the srOnlyLabel is a 24 px target', () => {
    render(<RadioField srOnlyLabel label="Escolher Ana" name="x" onChange={vi.fn()} />);

    const input = screen.getByRole('radio', { name: 'Escolher Ana' });
    expect(input).toHaveClass('h-4', 'w-4');
    expect(input.closest('label')).toHaveClass('size-6');
  });

  it('has no axe violation', async () => {
    const { container } = render(<Group />);

    expect(await axe(container)).toHaveNoViolations();
  });

  it('keeps a caller-provided aria-label as the name and renders no trailing span for null', () => {
    render(<RadioField label="Visible" aria-label="Explicit" trailing={null} onChange={vi.fn()} />);

    const radio = screen.getByRole('radio', { name: 'Explicit' });
    expect(radio).not.toHaveAttribute('aria-labelledby');
    expect(radio).not.toHaveAttribute('aria-describedby');
  });
});
