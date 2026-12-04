// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import type { IdentityFieldWiring } from '../hooks/useBillingIdentityForm';
import { BillingIdentityField } from './BillingIdentityField';

function wiring(errors: Record<string, string> = {}): IdentityFieldWiring {
  return {
    fieldProps: (name: string) =>
      errors[name]
        ? { 'aria-invalid': true as const, 'aria-describedby': `err-${name}` }
        : ({} as Record<string, never>),
    fieldErrors: errors,
    fieldErrorId: (name: string) => `err-${name}`,
  } as unknown as IdentityFieldWiring;
}

function renderField(props: Partial<React.ComponentProps<typeof BillingIdentityField>> = {}) {
  return renderWithIntl(
    <BillingIdentityField
      id="f-legal"
      name="legalName"
      label="Razão social"
      value="Lava Car"
      onChange={vi.fn()}
      wiring={wiring()}
      {...props}
    />,
  );
}

describe('BillingIdentityField', () => {
  it('labels the input and reports what is typed', async () => {
    const onChange = vi.fn();
    renderField({ onChange, value: '' });

    await userEvent.type(screen.getByLabelText('Razão social'), 'A');

    expect(onChange).toHaveBeenCalledWith('A');
  });

  it('shows the hint while the field is valid and describes the input with it', () => {
    renderField({ hint: 'Dica', hintTestId: 'hint' });

    expect(screen.getByTestId('hint')).toHaveTextContent('Dica');
    expect(screen.getByLabelText('Razão social').getAttribute('aria-describedby')).toBe(
      'f-legal-hint',
    );
  });

  it('replaces the hint with the error, marks the input invalid and links them', () => {
    renderField({ hint: 'Dica', hintTestId: 'hint', wiring: wiring({ legalName: 'Preencha.' }) });

    expect(screen.queryByTestId('hint')).toBeNull();
    expect(screen.getByText('Preencha.')).toBeTruthy();
    const input = screen.getByLabelText('Razão social');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('err-legalName');
  });

  it('has no role="alert" of its own: a field message is not a live region', () => {
    renderField({ wiring: wiring({ legalName: 'Preencha.' }) });

    expect(screen.queryByRole('alert')).toBeNull();
  });
});
