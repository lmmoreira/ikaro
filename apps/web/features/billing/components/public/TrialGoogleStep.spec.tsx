// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { TrialGoogleStep } from './TrialGoogleStep';

describe('TrialGoogleStep', () => {
  it('links to the signup OAuth route with no tenant and no returnTo', () => {
    renderWithIntl(<TrialGoogleStep />);

    const button = screen.getByTestId('trial-google-button');
    expect(button).toHaveAttribute('href', '/v1/auth/google?type=signup');
    expect(button.getAttribute('href')).not.toContain('tenantSlug');
    expect(button.getAttribute('href')).not.toContain('returnTo');
  });

  it('carries no Turnstile on this step', () => {
    renderWithIntl(<TrialGoogleStep />);

    expect(screen.queryByTestId('turnstile-widget')).not.toBeInTheDocument();
  });

  it('explains what is used and where the visitor can go back', () => {
    renderWithIntl(<TrialGoogleStep />);

    expect(screen.getByText(/Usamos seu e-mail e nome do Google/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Voltar aos detalhes/ })).toHaveAttribute(
      'href',
      '/ikaro-trial',
    );
  });

  it('says the session expired when the final request found none', () => {
    renderWithIntl(<TrialGoogleStep sessionExpired />);

    expect(screen.getByTestId('trial-session-expired')).toHaveTextContent(
      'A sua sessão de cadastro expirou.',
    );
  });

  it('renders in English', () => {
    renderWithIntl(<TrialGoogleStep />, { locale: 'en' });

    expect(screen.getByTestId('trial-google-button')).toHaveTextContent('Continue with Google');
  });
});
