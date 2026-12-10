// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import { ApiError, AuthError } from '@/shared/lib/api/errors';
import { clearPublicEnv, makeTestQueryClient, renderWithIntl, stubPublicEnv } from '@/test-utils';
import { AccountCreatedPage } from './AccountCreatedPage';

const resendSignupInvitation = vi.hoisted(() => vi.fn());
vi.mock('@/features/platform/api/signup', () => ({ resendSignupInvitation }));

function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return <QueryClientProvider client={makeTestQueryClient()}>{children}</QueryClientProvider>;
}

function renderPage(tenantSlug?: string, locale = 'pt-BR') {
  return renderWithIntl(
    <AccountCreatedPage
      brandName="Ikaro"
      homeHref="/ikaro"
      tenantSlug={tenantSlug}
      talkToUsHref="/ikaro/booking"
    />,
    { locale, contextWrapper: Providers },
  );
}

beforeEach(() => {
  resendSignupInvitation.mockReset();
  stubPublicEnv({ NEXT_PUBLIC_BFF_URL: 'https://bff.example.test/v1' });
});

afterEach(() => {
  clearPublicEnv();
});

describe('AccountCreatedPage', () => {
  it('says the account was created without printing the email address (05)', () => {
    renderPage('lavacar-beloauto');

    expect(screen.getByTestId('trial-created')).toHaveTextContent('Sua conta foi criada');
    expect(screen.getByTestId('trial-created')).toHaveTextContent('o e-mail da sua conta Google');
    expect(document.body.textContent).not.toMatch(/@/);
  });

  it('does not poll: nothing is read until the visitor asks, and the only way in is the login link', () => {
    renderPage('lavacar-beloauto');

    expect(resendSignupInvitation).not.toHaveBeenCalled();
    // The login page shows its Google button only with the tenant: a bare `/dashboard/login` is the
    // "access through your company's site" dead end.
    expect(screen.getByTestId('trial-dashboard-login')).toHaveAttribute(
      'href',
      '/dashboard/login?tenantSlug=lavacar-beloauto',
    );
    expect(screen.queryByTestId('trial-google-sign-in')).not.toBeInTheDocument();
  });

  it('shows the one-click Google sign-in only once the resend answer says ready', async () => {
    resendSignupInvitation.mockResolvedValue({ sent: true, ready: true });
    renderPage('lavacar-beloauto');
    expect(screen.queryByTestId('trial-google-sign-in')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('trial-resend'));

    const signIn = await screen.findByTestId('trial-google-sign-in');
    expect(signIn.getAttribute('href')).toContain('tenantSlug=lavacar-beloauto');
    expect(signIn.getAttribute('href')).toContain('type=staff');
    expect(screen.queryByTestId('trial-dashboard-login')).not.toBeInTheDocument();
  });

  it('does not claim an email was sent when none was queued, and keeps the plain login link (sent: false, ready: false)', async () => {
    resendSignupInvitation.mockResolvedValue({ sent: false, ready: false });
    renderPage('lavacar-beloauto');

    fireEvent.click(screen.getByTestId('trial-resend'));

    expect(await screen.findByTestId('trial-resend-pending')).toHaveTextContent(
      'Ainda estamos preparando o seu acesso.',
    );
    expect(screen.queryByText('E-mail reenviado.')).not.toBeInTheDocument();
    expect(screen.queryByTestId('trial-google-sign-in')).not.toBeInTheDocument();
    expect(screen.getByTestId('trial-dashboard-login')).toBeInTheDocument();
  });

  it('says the account is already ready, not that an email was sent, and offers the one-click sign-in (sent: false, ready: true)', async () => {
    resendSignupInvitation.mockResolvedValue({ sent: false, ready: true });
    renderPage('lavacar-beloauto');

    fireEvent.click(screen.getByTestId('trial-resend'));

    expect(await screen.findByTestId('trial-resend-already-active')).toHaveTextContent(
      'Sua conta já está pronta.',
    );
    expect(screen.queryByText('E-mail reenviado.')).not.toBeInTheDocument();
    expect(await screen.findByTestId('trial-google-sign-in')).toBeInTheDocument();
  });

  it('without a tenant: generic copy, resend still works, and no sign-in card at all (a bare login link is a dead end)', async () => {
    resendSignupInvitation.mockResolvedValue({ sent: true, ready: true });
    renderPage(undefined);
    expect(screen.queryByTestId('trial-sign-in-card')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('trial-resend'));

    expect(await screen.findByTestId('trial-resend-sent')).toBeInTheDocument();
    expect(resendSignupInvitation).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('trial-sign-in-card')).not.toBeInTheDocument();
    expect(screen.queryByTestId('trial-google-sign-in')).not.toBeInTheDocument();
    expect(screen.queryByTestId('trial-dashboard-login')).not.toBeInTheDocument();
  });

  it.each([
    ['a 401', new AuthError('expired'), 'trial-resend-unauthorized', 'Não foi possível reenviar.'],
    [
      'a 429',
      new ApiError(429, 'slow', {}, 30),
      'trial-resend-rate-limited',
      'Muitos pedidos de reenvio.',
    ],
    [
      'a network failure',
      new ApiError(0, 'Network Error'),
      'trial-resend-failed',
      'Não foi possível reenviar agora.',
    ],
  ])('never reads %s as ready and shows actionable copy', async (_label, error, testId, title) => {
    resendSignupInvitation.mockRejectedValue(error);
    renderPage('lavacar-beloauto');

    fireEvent.click(screen.getByTestId('trial-resend'));

    expect(await screen.findByTestId(testId)).toHaveTextContent(title);
    expect(screen.queryByTestId('trial-google-sign-in')).not.toBeInTheDocument();
  });

  it('shows a cosmetic 60 s cooldown after a resend and disables the button meanwhile', async () => {
    resendSignupInvitation.mockResolvedValue({ sent: true, ready: true });
    renderPage('lavacar-beloauto');

    fireEvent.click(screen.getByTestId('trial-resend'));

    await waitFor(() =>
      expect(screen.getByTestId('trial-resend-cooldown')).toHaveTextContent(
        'Disponível novamente em 60 s',
      ),
    );
    expect(screen.getByTestId('trial-resend')).toBeDisabled();
  });

  it('offers "falar com a gente" when the owner slug is known', () => {
    renderPage('lavacar-beloauto');

    expect(screen.getByRole('link', { name: 'Falar com a gente' })).toHaveAttribute(
      'href',
      '/ikaro/booking',
    );
  });

  it('paints the owner background itself', () => {
    const { container } = renderPage('lavacar-beloauto');

    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toBe(
      'var(--ba-background)',
    );
  });

  it('renders in English', () => {
    renderPage('lavacar-beloauto', 'en');

    expect(screen.getByTestId('trial-created')).toHaveTextContent('Your account was created');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderPage('lavacar-beloauto');

    expect(await axe(container)).toHaveNoViolations();
  });
});
