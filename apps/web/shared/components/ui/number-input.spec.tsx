// @vitest-environment jsdom
import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import { NumberInput } from './number-input';

describe('NumberInput', () => {
  it('renders a number input with the unit after it', () => {
    render(<NumberInput unit="min" value={10} onChange={vi.fn()} aria-label="Buffer" />);

    const input = screen.getByRole('spinbutton', { name: 'Buffer' });
    expect(input).toHaveAttribute('type', 'number');
    expect(input).toHaveValue(10);
    const unit = screen.getByText('min');
    // The unit follows the input inside one box: nothing is measured or computed.
    expect(input.nextElementSibling).toBe(unit);
    expect(input).not.toHaveAttribute('style');
  });

  it('puts a prefix unit before the input', () => {
    render(<NumberInput unit="R$" unitPosition="prefix" onChange={vi.fn()} aria-label="Price" />);

    const input = screen.getByRole('spinbutton', { name: 'Price' });
    expect(input.previousElementSibling).toBe(screen.getByText('R$'));
    expect(input).not.toHaveAttribute('style');
  });

  it('forwards value props, the ref and calls onChange as the user types', async () => {
    const onChange = vi.fn();
    const ref = createRef<HTMLInputElement>();
    const user = userEvent.setup();
    render(
      <NumberInput
        ref={ref}
        unit="dias"
        id="days"
        data-testid="days-input"
        min={1}
        max={90}
        step={1}
        disabled={false}
        value=""
        onChange={onChange}
      />,
    );

    const input = screen.getByTestId('days-input');
    expect(input).toHaveAttribute('id', 'days');
    expect(input).toHaveAttribute('min', '1');
    expect(input).toHaveAttribute('max', '90');
    expect(input).toHaveAttribute('step', '1');
    expect(ref.current).toBe(input);

    await user.type(input, '5');
    expect(onChange).toHaveBeenCalled();
  });

  it('applies wrapperClassName and className to the one bordered box, not the input', () => {
    render(
      <NumberInput
        unit="pts"
        wrapperClassName="max-w-56"
        className="font-semibold"
        onChange={vi.fn()}
        aria-label="Points"
      />,
    );

    const input = screen.getByRole('spinbutton', { name: 'Points' });
    const box = input.parentElement;
    expect(box).toHaveClass('max-w-56', 'font-semibold', 'border', 'border-input');
    expect(input).not.toHaveClass('max-w-56');
    expect(input).not.toHaveClass('border');
  });

  it('lets a caller className override the box surface', () => {
    render(
      <NumberInput unit="min" className="bg-surface-panel" onChange={vi.fn()} aria-label="A" />,
    );

    const box = screen.getByRole('spinbutton', { name: 'A' }).parentElement;
    expect(box).toHaveClass('bg-surface-panel');
    expect(box).not.toHaveClass('bg-background');
  });

  it('describes the input by its unit and never replaces a caller aria-describedby', () => {
    render(
      <>
        <p id="hint">Hint text</p>
        <NumberInput unit="min" aria-describedby="hint" onChange={vi.fn()} aria-label="Buffer" />
      </>,
    );

    const input = screen.getByRole('spinbutton', { name: 'Buffer' });
    const unitId = screen.getByText('min').id;
    expect(unitId).not.toBe('');
    expect(input.getAttribute('aria-describedby')).toBe(`hint ${unitId}`);
    expect(input).toHaveAccessibleDescription('Hint text min');
  });

  it('describes the input by the unit alone when the caller passes no description', () => {
    render(<NumberInput unit="min" onChange={vi.fn()} aria-label="Buffer" />);

    expect(screen.getByRole('spinbutton', { name: 'Buffer' })).toHaveAccessibleDescription('min');
  });

  it('keeps aria-invalid on the input and paints the invalid look on the box', () => {
    render(<NumberInput unit="min" aria-invalid onChange={vi.fn()} aria-label="Buffer" />);

    const input = screen.getByRole('spinbutton', { name: 'Buffer' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.parentElement).toHaveClass(
      'has-[input[aria-invalid=true]]:border-destructive',
      'has-[input[aria-invalid=true]]:bg-destructive-tint',
      'has-[input[aria-invalid=true]]:ring-destructive',
    );
  });

  it('draws the focus ring and the disabled look on the box', () => {
    render(<NumberInput unit="min" disabled onChange={vi.fn()} aria-label="Buffer" />);

    const input = screen.getByRole('spinbutton', { name: 'Buffer' });
    expect(input).toBeDisabled();
    expect(input.parentElement).toHaveClass(
      'focus-within:ring-ring',
      'focus-within:outline-hidden',
      'has-[input:disabled]:border-input/50',
    );
    // The input dims itself; the unit stays at full colour so its contrast still holds.
    expect(input).toHaveClass('disabled:opacity-50');
  });

  it('never renders an inline style, whatever the unit length', () => {
    const { container } = render(
      <NumberInput unit="pontos por real" onChange={vi.fn()} aria-label="Long" />,
    );

    expect(container.querySelector('[style]')).toBeNull();
  });

  it('requires a unit at compile time', () => {
    // Never rendered: the assertion is the type error. Without a unit the component would throw.
    // @ts-expect-error a number input without a unit must not compile
    const bare = <NumberInput onChange={vi.fn()} aria-label="Bare" />;

    expect(bare).toBeDefined();
  });

  it('has no axe violations', async () => {
    const { container } = render(
      <div>
        <label htmlFor="buffer">Buffer</label>
        <NumberInput id="buffer" unit="min" value={5} onChange={vi.fn()} />
      </div>,
    );

    expect(await axe(container)).toHaveNoViolations();
  });

  it('focuses the input when the unit is pressed', async () => {
    const user = userEvent.setup();
    render(<NumberInput unit="min" onChange={vi.fn()} aria-label="Duration" />);

    await user.click(screen.getByText('min'));

    expect(screen.getByRole('spinbutton', { name: 'Duration' })).toHaveFocus();
  });

  it('fills the box with the muted token while the input is read-only', () => {
    render(<NumberInput unit="min" readOnly defaultValue={30} aria-label="Locked" />);

    expect(screen.getByRole('spinbutton', { name: 'Locked' }).parentElement).toHaveClass(
      'has-[input:read-only]:bg-muted',
    );
  });
});
