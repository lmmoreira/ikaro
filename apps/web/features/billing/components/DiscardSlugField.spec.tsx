// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { DiscardSlugField } from './DiscardSlugField';

function renderField(props: Partial<React.ComponentProps<typeof DiscardSlugField>> = {}) {
  const onChange = vi.fn();
  renderWithIntl(
    <DiscardSlugField
      tenantSlug="lavacar"
      value=""
      onChange={onChange}
      disabled={false}
      mismatch={false}
      {...props}
    />,
  );
  return onChange;
}

describe('DiscardSlugField', () => {
  it.each([
    ['idle', { value: '', disabled: false, mismatch: false }],
    ['mismatch', { value: 'lava', disabled: false, mismatch: true }],
    ['submitting', { value: 'lavacar', disabled: true, mismatch: false }],
  ])('points aria-describedby at a line that is on screen while %s', async (_state, props) => {
    renderField(props);

    const field = screen.getByTestId('discard-slug');
    const target = document.getElementById(field.getAttribute('aria-describedby') ?? '');
    expect(target).not.toBeNull();
    expect(await axe(field.closest('div') as HTMLElement)).toHaveNoViolations();
  });

  it('asks for the tenant address and reports what is typed', async () => {
    const onChange = renderField();

    await userEvent.type(screen.getByTestId('discard-slug'), 'l');

    expect(screen.getByText('lavacar')).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledWith('l');
  });

  it('shows the field message, with no ARIA role, only on a mismatch', () => {
    renderField({ value: 'lava', mismatch: true });

    const message = screen.getByTestId('discard-slug-error');
    expect(message).toHaveTextContent('O texto não confere com o endereço do negócio.');
    expect(message.getAttribute('role')).toBeNull();
    expect(screen.getByTestId('discard-slug')).toHaveAttribute('aria-invalid', 'true');
  });

  it('is read-only with a "do not close the page" line while the request runs', () => {
    renderField({ value: 'lavacar', disabled: true });

    expect(screen.getByTestId('discard-slug')).toHaveAttribute('readonly');
    expect(screen.getByTestId('discard-submitting-hint')).toBeInTheDocument();
  });
});
