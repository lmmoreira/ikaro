// @vitest-environment jsdom
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PillSelect } from './pill-select';

const OPTIONS = [
  { value: 'sharp', label: 'Retos' },
  { value: 'rounded', label: 'Arredondados' },
  { value: 'pill', label: 'Bem arredondados' },
] as const;

// A controlled field: the choice follows what the arrow keys report, as in the app.
function Controlled({
  options,
  onChange,
}: {
  readonly options: readonly { value: string; label: string; disabled?: boolean }[];
  readonly onChange: (value: string) => void;
}): React.JSX.Element {
  const [value, setValue] = useState('sharp');
  return (
    <PillSelect
      label="Cantos"
      value={value}
      options={options}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('PillSelect', () => {
  it('renders the label and all options, marking the current value selected', () => {
    render(<PillSelect label="Cantos" value="rounded" options={OPTIONS} onChange={vi.fn()} />);

    expect(screen.getByText('Cantos')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Arredondados' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('radio', { name: 'Retos' })).toHaveAttribute('aria-checked', 'false');
  });

  // TD37-S23 (Codex review, PR #450): data-testid used to be a template literal
  // (`${testId}-${option.value}`), which the new E2E-3 ESLint rule correctly flags — a computed
  // testid forces every consuming e2e spec to reconstruct the same computation. Fixed to a static
  // data-testid plus a separate data-value attribute, matching this repo's documented pattern.
  it('renders a static data-testid shared across options, disambiguated by a separate data-value attribute', () => {
    render(
      <PillSelect
        label="Cantos"
        value="rounded"
        options={OPTIONS}
        onChange={vi.fn()}
        testId="corners"
      />,
    );

    const selected = screen.getByRole('radio', { name: 'Arredondados' });
    expect(selected).toHaveAttribute('data-testid', 'corners');
    expect(selected).toHaveAttribute('data-value', 'rounded');

    const other = screen.getByRole('radio', { name: 'Retos' });
    expect(other).toHaveAttribute('data-testid', 'corners');
    expect(other).toHaveAttribute('data-value', 'sharp');
  });

  it('omits data-testid entirely when no testId prop is passed', () => {
    render(<PillSelect label="Cantos" value="rounded" options={OPTIONS} onChange={vi.fn()} />);

    expect(screen.getByRole('radio', { name: 'Retos' })).not.toHaveAttribute('data-testid');
  });

  it('calls onChange with the clicked option value', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<PillSelect label="Cantos" value="rounded" options={OPTIONS} onChange={onChange} />);

    await user.click(screen.getByRole('radio', { name: 'Bem arredondados' }));

    expect(onChange).toHaveBeenCalledWith('pill');
  });

  it('renders a disabled option as a disabled button and does not call onChange when clicked', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    const optionsWithDisabled = [
      ...OPTIONS.slice(0, 2),
      { value: 'pill', label: 'Bem arredondados', disabled: true },
    ] as const;
    render(
      <PillSelect
        label="Cantos"
        value="rounded"
        options={optionsWithDisabled}
        onChange={onChange}
      />,
    );

    const disabledOption = screen.getByRole('radio', { name: 'Bem arredondados' });
    expect(disabledOption).toBeDisabled();

    await user.click(disabledOption);

    expect(onChange).not.toHaveBeenCalled();
  });

  // Copilot review, PR #329: a saved value that later becomes disabled (e.g. layout: 'featured'
  // once its image count drops below the minimum) used to render with plain disabled styling,
  // losing the "this is your current pick" signal aria-checked="true" still carries.
  it('renders a selected-but-disabled option with a distinct style from a plain (unselected) disabled option', () => {
    const optionsWithDisabled = [
      ...OPTIONS.slice(0, 2),
      { value: 'pill', label: 'Bem arredondados', disabled: true },
    ] as const;
    const { container } = render(
      <PillSelect label="Cantos" value="pill" options={optionsWithDisabled} onChange={vi.fn()} />,
    );

    const selectedDisabled = screen.getByRole('radio', { name: 'Bem arredondados' });
    expect(selectedDisabled).toBeDisabled();
    expect(selectedDisabled).toHaveAttribute('aria-checked', 'true');
    expect(selectedDisabled).toHaveClass('border-primary', 'bg-primary', 'opacity-50');
    expect(selectedDisabled).not.toHaveClass('bg-muted');

    render(
      <PillSelect
        label="Cantos (2)"
        value="rounded"
        options={optionsWithDisabled}
        onChange={vi.fn()}
      />,
      { container: container.appendChild(document.createElement('div')) },
    );
    const unselectedDisabled = screen
      .getByRole('radiogroup', { name: 'Cantos (2)' })
      .querySelector('[aria-checked="false"][disabled]');
    expect(unselectedDisabled).toHaveClass('bg-muted', 'text-subtle-foreground');
    expect(unselectedDisabled).not.toHaveClass('bg-primary');
  });

  it('leaves options without an explicit disabled flag enabled, unaffected by a sibling being disabled', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    const optionsWithDisabled = [
      ...OPTIONS.slice(0, 2),
      { value: 'pill', label: 'Bem arredondados', disabled: true },
    ] as const;
    render(
      <PillSelect
        label="Cantos"
        value="rounded"
        options={optionsWithDisabled}
        onChange={onChange}
      />,
    );

    const enabledOption = screen.getByRole('radio', { name: 'Retos' });
    expect(enabledOption).not.toBeDisabled();

    await user.click(enabledOption);

    expect(onChange).toHaveBeenCalledWith('sharp');
  });

  it('marks the group invalid and ties it to the caller message, with a red outline on the pills', () => {
    render(
      <PillSelect
        label="Cantos"
        value="rounded"
        options={OPTIONS}
        onChange={vi.fn()}
        invalid
        describedBy="cantos-error"
      />,
    );

    const group = screen.getByRole('radiogroup', { name: 'Cantos' });
    expect(group).toHaveAttribute('aria-invalid', 'true');
    expect(group).toHaveAttribute('aria-describedby', 'cantos-error');
    expect(screen.getByRole('radio', { name: 'Retos' }).className).toContain('border-destructive');
  });

  it('carries no invalid marks while valid', () => {
    render(<PillSelect label="Cantos" value="rounded" options={OPTIONS} onChange={vi.fn()} />);

    const group = screen.getByRole('radiogroup', { name: 'Cantos' });
    expect(group).not.toHaveAttribute('aria-invalid');
    expect(group).not.toHaveAttribute('aria-describedby');
  });

  describe('keyboard', () => {
    it('is one tab stop: the choice, or the first enabled option when it is disabled', () => {
      const { rerender } = render(
        <PillSelect label="Cantos" value="rounded" options={OPTIONS} onChange={vi.fn()} />,
      );
      const stops = () => screen.getAllByRole('radio').filter((radio) => radio.tabIndex === 0);
      expect(stops().map((radio) => radio.textContent)).toEqual(['Arredondados']);

      rerender(
        <PillSelect
          label="Cantos"
          value="sharp"
          options={[{ ...OPTIONS[0], disabled: true }, OPTIONS[1], OPTIONS[2]]}
          onChange={vi.fn()}
        />,
      );
      expect(stops().map((radio) => radio.textContent)).toEqual(['Arredondados']);
    });

    it('moves the choice with the arrow keys, skips a disabled option and wraps', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(
        <Controlled
          options={[OPTIONS[0], { ...OPTIONS[1], disabled: true }, OPTIONS[2]]}
          onChange={onChange}
        />,
      );

      screen.getByRole('radio', { name: 'Retos' }).focus();
      await user.keyboard('{ArrowRight}');
      expect(onChange).toHaveBeenLastCalledWith('pill');
      expect(screen.getByRole('radio', { name: 'Bem arredondados' })).toHaveFocus();

      await user.keyboard('{ArrowDown}');
      expect(onChange).toHaveBeenLastCalledWith('sharp');
      await user.keyboard('{ArrowUp}');
      expect(onChange).toHaveBeenLastCalledWith('pill');
      await user.keyboard('{ArrowLeft}');
      expect(onChange).toHaveBeenLastCalledWith('sharp');
    });

    it('reports no change when the arrow comes back to the only enabled option', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(
        <PillSelect
          label="Cantos"
          value="sharp"
          options={[
            OPTIONS[0],
            { ...OPTIONS[1], disabled: true },
            { ...OPTIONS[2], disabled: true },
          ]}
          onChange={onChange}
        />,
      );
      screen.getByRole('radio', { name: 'Retos' }).focus();
      await user.keyboard('{ArrowRight}');
      expect(onChange).not.toHaveBeenCalled();
      expect(screen.getByRole('radio', { name: 'Retos' })).toHaveFocus();
    });

    it('leaves a shortcut with a modifier key alone', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(<PillSelect label="Cantos" value="sharp" options={OPTIONS} onChange={onChange} />);
      screen.getByRole('radio', { name: 'Retos' }).focus();
      await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('ignores other keys', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(<PillSelect label="Cantos" value="sharp" options={OPTIONS} onChange={onChange} />);
      screen.getByRole('radio', { name: 'Retos' }).focus();
      await user.keyboard('a');
      expect(onChange).not.toHaveBeenCalled();
    });
  });
});
