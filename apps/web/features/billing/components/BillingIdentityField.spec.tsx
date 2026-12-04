// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { axe } from '@/axe-helper';
import { makeIdentityWiring } from '../test/identity-wiring';
import { BillingIdentityField } from './BillingIdentityField';

function renderField(props: Partial<React.ComponentProps<typeof BillingIdentityField>> = {}) {
  return renderWithIntl(
    <BillingIdentityField
      id="f-legal"
      name="legalName"
      label="Razão social"
      value="Lava Car"
      onChange={vi.fn()}
      wiring={makeIdentityWiring()}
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
    const wiring = makeIdentityWiring({ legalName: 'Preencha.' });
    renderField({ hint: 'Dica', hintTestId: 'hint', wiring });

    expect(screen.queryByTestId('hint')).toBeNull();
    expect(screen.getByText('Preencha.')).toBeTruthy();
    const input = screen.getByLabelText('Razão social');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(wiring.fieldErrorId('legalName'));
  });

  it('has no role="alert" of its own: a field message is not a live region', () => {
    renderField({ wiring: makeIdentityWiring({ legalName: 'Preencha.' }) });

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('has no accessibility violations, with and without an error', async () => {
    const { container, unmount } = renderField({ hint: 'Dica' });
    expect(await axe(container)).toHaveNoViolations();
    unmount();

    const { container: invalid } = renderField({
      wiring: makeIdentityWiring({ legalName: 'Preencha.' }),
    });
    expect(await axe(invalid)).toHaveNoViolations();
  });
});
