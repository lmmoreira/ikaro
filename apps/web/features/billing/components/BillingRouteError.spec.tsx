// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { BillingRouteError } from './BillingRouteError';

describe('BillingRouteError', () => {
  it('shows the load error with a retry that resets the route', async () => {
    const reset = vi.fn();
    renderWithIntl(<BillingRouteError error={new Error('boom')} reset={reset} />);

    expect(screen.getByTestId('billing-route-error')).toHaveTextContent(
      'Não foi possível carregar sua assinatura',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(reset).toHaveBeenCalledOnce();
  });

  it('is in English and never shows a raw translation key', () => {
    renderWithIntl(<BillingRouteError error={new Error('boom')} reset={vi.fn()} />, {
      locale: 'en',
    });

    const alert = screen.getByTestId('billing-route-error');
    expect(alert).toHaveTextContent('We could not load your subscription');
    expect(alert.textContent).not.toMatch(/loadError|dashboard\.billing/);
  });
});
