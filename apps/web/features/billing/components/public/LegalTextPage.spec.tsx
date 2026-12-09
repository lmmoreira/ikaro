// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CURRENT_TERMS_VERSION } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import { findLegalText, LEGAL_LOCALE } from '../../legal/terms-texts';
import { LegalTextPage } from './LegalTextPage';

function renderLegal(document: 'terms' | 'privacy', locale = 'pt-BR') {
  const text = findLegalText(document, LEGAL_LOCALE, CURRENT_TERMS_VERSION);
  if (!text) throw new Error('no text');
  return renderWithIntl(<LegalTextPage brandName="Ikaro" homeHref="/ikaro" text={text} />, {
    locale,
  });
}

describe('LegalTextPage', () => {
  it.each([
    ['terms', 'Termos de Uso'],
    ['privacy', 'Política de Privacidade'],
  ] as const)('renders the %s text of the current version in pt-BR', (document, title) => {
    renderLegal(document);

    expect(screen.getByTestId('legal-title')).toHaveTextContent(title);
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThan(0);
  });

  it('still renders the pt-BR text under an English owner tenant, with the chrome in English', () => {
    renderLegal('terms', 'en');

    expect(screen.getByTestId('legal-title')).toHaveTextContent('Termos de Uso');
    expect(screen.getByTestId('legal-placeholder')).toHaveTextContent('Provisional text');
    expect(screen.getByTestId('legal-back')).toHaveTextContent('Back');
  });

  it('paints the owner background itself', () => {
    const { container } = renderLegal('terms');

    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toBe(
      'var(--ba-background)',
    );
  });

  it('shows the placeholder banner while the text is provisional', () => {
    renderLegal('privacy');

    expect(screen.getByTestId('legal-placeholder')).toHaveTextContent('Texto provisório');
  });

  it('shows no banner for a final text', () => {
    renderWithIntl(
      <LegalTextPage
        brandName="Ikaro"
        homeHref="/ikaro"
        text={{
          title: 'Termos',
          placeholder: false,
          sections: [{ heading: 'Uso', paragraphs: ['x'] }],
        }}
      />,
    );

    expect(screen.queryByTestId('legal-placeholder')).not.toBeInTheDocument();
  });
});
