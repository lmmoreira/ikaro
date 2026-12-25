// @vitest-environment jsdom
import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import { CheckboxField } from './checkbox-field';

describe('CheckboxField', () => {
  it('toggles once when the label text is clicked', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<CheckboxField label="Precisa de ação" checked={false} onChange={onChange} />);

    await user.click(screen.getByText('Precisa de ação'));

    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('toggles once when the padding of the row is clicked', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<CheckboxField variant="menu" label="Hoje" checked={false} onChange={onChange} />);

    await user.click(screen.getByText('Hoje').closest('label') as HTMLElement);

    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('sets the menu row text to 14px medium and keeps the inline row at 14px regular', () => {
    const { rerender } = render(
      <CheckboxField variant="menu" label="Hoje" checked={false} onChange={vi.fn()} />,
    );
    const menuRow = screen.getByText('Hoje').closest('label') as HTMLElement;
    expect(menuRow).toHaveClass('text-sm', 'font-medium');

    rerender(<CheckboxField label="Hoje" checked={false} onChange={vi.fn()} />);
    const inlineRow = screen.getByText('Hoje').closest('label') as HTMLElement;
    expect(inlineRow).toHaveClass('text-sm');
    expect(inlineRow).not.toHaveClass('font-medium');
  });

  it('is named by its label alone, not by the hint or the trailing count', () => {
    render(
      <CheckboxField
        label="Confirmados"
        hint="Reservas já aprovadas"
        trailing={3}
        checked
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByRole('checkbox', { name: 'Confirmados' })).toBeChecked();
    expect(screen.getByText('Reservas já aprovadas')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('does not toggle while disabled and dims the row', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<CheckboxField label="Hoje" disabled checked={false} onChange={onChange} />);

    await user.click(screen.getByText('Hoje'));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByText('Hoje').parentElement).toHaveClass(
      'group-has-[input:disabled]:opacity-50',
    );
  });

  it('forwards the ref, name, value and test id to the native input, inside one label', () => {
    const ref = createRef<HTMLInputElement>();
    render(
      <CheckboxField
        ref={ref}
        label="Aceito"
        name="terms"
        value="yes"
        data-testid="terms-input"
        onChange={vi.fn()}
      />,
    );

    const input = screen.getByTestId('terms-input');
    expect(ref.current).toBe(input);
    expect(input).toHaveAttribute('name', 'terms');
    expect(input).toHaveAttribute('value', 'yes');
    expect(document.querySelectorAll('label')).toHaveLength(1);
    expect(input.closest('label')).toContainElement(screen.getByText('Aceito'));
  });

  it('keeps the 16 px mark and draws the row on tokens', () => {
    render(<CheckboxField variant="menu" label="Hoje" onChange={vi.fn()} />);

    expect(screen.getByRole('checkbox')).toHaveClass('h-4', 'w-4', 'accent-primary');
    expect(screen.getByText('Hoje').closest('label')).toHaveClass(
      'min-h-6',
      'has-[input:enabled]:hover:bg-surface-panel',
    );
  });

  it('srOnlyLabel is a 24 px label target around the mark, named by the label text', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <CheckboxField srOnlyLabel label="Selecionar Ana" checked={false} onChange={onChange} />,
    );

    const input = screen.getByRole('checkbox', { name: 'Selecionar Ana' });
    const target = input.closest('label') as HTMLElement;
    expect(target).toHaveClass('size-6');
    expect(screen.getByText('Selecionar Ana')).toHaveClass('sr-only');

    await user.click(target);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('has no nested interactive element and no axe violation', async () => {
    const { container } = render(
      <CheckboxField label="Aceito os termos" hint="Obrigatório" onChange={vi.fn()} />,
    );

    expect(container.querySelectorAll('button, a, select, textarea')).toHaveLength(0);
    expect(container.querySelectorAll('input')).toHaveLength(1);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('keeps a caller-provided aria-label as the name and renders no trailing span for null', () => {
    render(
      <CheckboxField label="Visible" aria-label="Explicit" trailing={null} onChange={vi.fn()} />,
    );

    const box = screen.getByRole('checkbox', { name: 'Explicit' });
    expect(box).not.toHaveAttribute('aria-labelledby');
    expect(box).not.toHaveAttribute('aria-describedby');
  });
});
