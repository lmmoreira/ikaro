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
