// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { TrialAlreadyUsedNotice } from './TrialAlreadyUsedNotice';

describe('TrialAlreadyUsedNotice', () => {
  it('offers to sign in to the existing account and to talk to us, side by side (03c)', () => {
    renderWithIntl(
      <TrialAlreadyUsedNotice
        existingTenantSlug="lavacar-beloauto"
        email="maria@example.com"
        talkToUsHref="/ikaro/booking"
      />,
    );

    expect(screen.getByTestId('trial-already-used-notice')).toHaveTextContent(
      'Esta conta Google já iniciou um teste.',
    );
    expect(screen.getByTestId('trial-sign-in-existing')).toHaveAttribute(
      'href',
      '/dashboard/login?tenantSlug=lavacar-beloauto',
    );
    expect(screen.getByTestId('trial-contact-us')).toHaveAttribute('href', '/ikaro/booking');
    expect(screen.getByText('maria@example.com')).toBeInTheDocument();
  });

  it.each([
    ['pt-BR', 'Descartar este teste'],
    ['en', 'Discard this trial'],
  ])(
    'guides the same Google account to discard the unpaid trial from its own billing page (%s)',
    (locale, action) => {
      renderWithIntl(
        <TrialAlreadyUsedNotice
          existingTenantSlug="lavacar-beloauto"
          talkToUsHref="/ikaro/booking"
        />,
        { locale },
      );

      expect(screen.getByTestId('trial-restart-hint')).toHaveTextContent(action);
      expect(screen.getByTestId('trial-restart-hint')).not.toHaveTextContent(
        /talk to us|fale com a gente/,
      );
    },
  );

  it('gives a tax-id-only refusal no discard guidance and no slug: contact only (UC-127 A3)', () => {
    renderWithIntl(<TrialAlreadyUsedNotice talkToUsHref="/ikaro/booking" />);

    expect(screen.queryByTestId('trial-restart-hint')).not.toBeInTheDocument();
    expect(screen.queryByTestId('trial-sign-in-existing')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('Descartar este teste');
  });

  it('offers "fale com a gente" only, and no sign-in link, when there is no existing tenant', () => {
    renderWithIntl(<TrialAlreadyUsedNotice talkToUsHref="/ikaro/booking" />);

    expect(screen.queryByTestId('trial-sign-in-existing')).not.toBeInTheDocument();
    expect(screen.getByTestId('trial-contact-us')).toBeInTheDocument();
    expect(screen.getByTestId('trial-already-used-notice')).toHaveTextContent(
      'Não foi possível iniciar um novo teste.',
    );
  });

  it('says nothing about another owner’s tenant: no email and no slug without a match on the same account', () => {
    renderWithIntl(<TrialAlreadyUsedNotice talkToUsHref="/ikaro/booking" email="x@example.com" />);

    expect(screen.queryByText('x@example.com')).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('tenantSlug');
  });

  it('hides the contact link when there is no owner slug to point at', () => {
    renderWithIntl(<TrialAlreadyUsedNotice existingTenantSlug="lavacar" talkToUsHref={null} />);

    expect(screen.queryByTestId('trial-contact-us')).not.toBeInTheDocument();
    expect(screen.getByTestId('trial-sign-in-existing')).toBeInTheDocument();
  });

  it('renders in English', () => {
    renderWithIntl(
      <TrialAlreadyUsedNotice existingTenantSlug="lavacar" talkToUsHref="/x/booking" />,
      {
        locale: 'en',
      },
    );

    expect(screen.getByTestId('trial-sign-in-existing')).toHaveTextContent(
      'Sign in to the existing account',
    );
  });
});
