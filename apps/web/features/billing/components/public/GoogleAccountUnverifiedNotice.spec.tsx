// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { GoogleAccountUnverifiedNotice } from './GoogleAccountUnverifiedNotice';

describe('GoogleAccountUnverifiedNotice', () => {
  it('says the Google account is not verified and links back to the Google step', () => {
    renderWithIntl(<GoogleAccountUnverifiedNotice brandName="Ikaro" homeHref="/ikaro" />);

    expect(
      screen.getByRole('heading', { name: 'A sua conta Google não está verificada' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('trial-unverified-notice')).toHaveTextContent(
      'Não foi possível usar esta conta Google.',
    );
    expect(screen.getByTestId('trial-unverified-retry')).toHaveAttribute(
      'href',
      '/ikaro-trial/signup',
    );
    expect(screen.getByTestId('trial-unverified-back')).toHaveAttribute('href', '/ikaro-trial');
  });

  it('paints the owner background itself', () => {
    const { container } = renderWithIntl(
      <GoogleAccountUnverifiedNotice brandName="Ikaro" homeHref="/ikaro" />,
    );

    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toBe(
      'var(--ba-background)',
    );
  });

  it('renders in English', () => {
    renderWithIntl(<GoogleAccountUnverifiedNotice brandName="Ikaro" homeHref="/ikaro" />, {
      locale: 'en',
    });

    expect(screen.getByTestId('trial-unverified-retry')).toHaveTextContent('Try again');
  });
});
