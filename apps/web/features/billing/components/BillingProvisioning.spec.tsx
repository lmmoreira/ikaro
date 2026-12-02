// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { BillingProvisioning } from './BillingProvisioning';

describe('BillingProvisioning', () => {
  it('explains the wait and retries on request', async () => {
    const onRetry = vi.fn();
    renderWithIntl(<BillingProvisioning onRetry={onRetry} />);

    expect(screen.getByText('Estamos preparando sua conta')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('is in English and is not an error', () => {
    renderWithIntl(<BillingProvisioning onRetry={vi.fn()} />, { locale: 'en' });

    expect(screen.getByText('We are preparing your account')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
