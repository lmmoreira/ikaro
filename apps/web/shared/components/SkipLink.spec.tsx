// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '@ikaro/i18n/locales/en/web.json';
import ptBR from '@ikaro/i18n/locales/pt-BR/web.json';
import { MAIN_CONTENT_ID, SkipLink } from './SkipLink';

function renderIn(locale: string, messages: object): void {
  render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <SkipLink />
    </NextIntlClientProvider>,
  );
}

describe('SkipLink', () => {
  it('points at the main content id', () => {
    renderIn('pt-BR', ptBR);
    expect(screen.getByRole('link').getAttribute('href')).toBe(`#${MAIN_CONTENT_ID}`);
  });

  it('reads in pt-BR', () => {
    renderIn('pt-BR', ptBR);
    expect(screen.getByRole('link', { name: 'Pular para o conteúdo' })).toBeTruthy();
  });

  it('reads in English', () => {
    renderIn('en', en);
    expect(screen.getByRole('link', { name: 'Skip to content' })).toBeTruthy();
  });

  it('is hidden until it takes focus and then drawn above the sticky chrome', () => {
    renderIn('pt-BR', ptBR);
    const classes = screen.getByRole('link').className.split(' ');
    expect(classes).toContain('sr-only');
    expect(classes).toContain('focus:not-sr-only');
    expect(classes).toContain('focus:fixed');
    expect(classes).toContain('focus:z-50');
  });
});
