// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import React from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import ptBR from '@ikaro/i18n/locales/pt-BR/web.json';
import en from '@ikaro/i18n/locales/en/web.json';
import { useFeatureLabel } from './useFeatureLabel';

function withLocale(locale: 'pt-BR' | 'en') {
  const messages = locale === 'pt-BR' ? ptBR : en;
  return function Wrapper({ children }: Readonly<{ children: React.ReactNode }>) {
    return (
      <NextIntlClientProvider locale={locale} messages={messages}>
        {children}
      </NextIntlClientProvider>
    );
  };
}

describe('useFeatureLabel', () => {
  it('names a single-tier feature without a tier, in both styles', () => {
    const { result } = renderHook(() => useFeatureLabel(), { wrapper: withLocale('pt-BR') });

    expect(result.current('HOTSITE', 'STANDARD', 'row')).toBe('Hotsite');
    expect(result.current('BOOKING', 'STANDARD', 'sentence')).toBe('Agendamento');
  });

  it('adds the tier: after a dot in a plan row, in parentheses in a sentence', () => {
    const { result } = renderHook(() => useFeatureLabel(), { wrapper: withLocale('pt-BR') });

    expect(result.current('CHATBOT', 'BASIC', 'row')).toBe('Chatbot · Básico');
    expect(result.current('CHATBOT', 'PLUS', 'sentence')).toBe('Chatbot (Plus)');
  });

  it('is in English too', () => {
    const { result } = renderHook(() => useFeatureLabel(), { wrapper: withLocale('en') });

    expect(result.current('LEAD_FORM', 'STANDARD', 'row')).toBe('Contact form');
    expect(result.current('CHATBOT', 'BASIC', 'row')).toBe('Chatbot · Basic');
  });
});
