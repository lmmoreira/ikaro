// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { TypedSlugField } from './TypedSlugField';

function renderField(props: Partial<React.ComponentProps<typeof TypedSlugField>> = {}) {
  const onChange = vi.fn();
  renderWithIntl(
    <TypedSlugField
      id="x-slug"
      submittingTestId="x-submitting-hint"
      errorTestId="x-slug-error"
      title="Confirme"
      prompt={<strong>garage-lux</strong>}
      hint="A dica"
      mismatchText="Não confere"
      submittingText="Enviando"
      value=""
      onChange={onChange}
      disabled={false}
      mismatch={false}
      {...props}
    />,
  );
  return onChange;
}

describe('TypedSlugField', () => {
  it('labels the input by its title and reports what is typed', async () => {
    const onChange = renderField();

    await userEvent.type(screen.getByLabelText('Confirme'), 'g');

    expect(onChange).toHaveBeenCalledWith('g');
    expect(screen.getByTestId('x-slug')).toHaveAttribute('id', 'x-slug');
  });

  it('tells assistive technology the field is required', () => {
    renderField();

    expect(screen.getByTestId('x-slug')).toHaveAttribute('aria-required', 'true');
  });

  it.each([
    ['idle', { disabled: false, mismatch: false }, 'x-slug-hint'],
    ['mismatch', { value: 'g', disabled: false, mismatch: true }, 'x-slug-error'],
    ['submitting', { value: 'garage-lux', disabled: true, mismatch: false }, 'x-slug-submitting'],
  ])('points aria-describedby at the line that is on screen while %s', async (_s, props, id) => {
    renderField(props);

    const field = screen.getByTestId('x-slug');
    expect(field.getAttribute('aria-describedby')).toBe(id);
    expect(document.getElementById(id)).not.toBeNull();
    expect(await axe(field.closest('div') as HTMLElement)).toHaveNoViolations();
  });

  it('shows the mismatch as a field message with no ARIA role, and marks the field invalid', () => {
    renderField({ value: 'g', mismatch: true });

    const message = screen.getByTestId('x-slug-error');
    expect(message).toHaveTextContent('Não confere');
    expect(message.getAttribute('role')).toBeNull();
    expect(screen.getByTestId('x-slug')).toHaveAttribute('aria-invalid', 'true');
  });

  it('is read-only with the pending notice while the request runs, and hides the hint', () => {
    renderField({ value: 'garage-lux', disabled: true });

    expect(screen.getByTestId('x-slug')).toHaveAttribute('readonly');
    expect(screen.getByTestId('x-submitting-hint')).toHaveTextContent('Enviando');
    expect(screen.queryByText('A dica')).toBeNull();
  });
});
