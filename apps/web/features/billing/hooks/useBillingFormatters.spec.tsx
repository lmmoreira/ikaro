// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { FormattingProvider } from '@/providers/formatting-provider';
import { useBillingFormatters } from './useBillingFormatters';

function withFormatting(locale: string, dateFormat: 'DD/MM/YYYY' | 'MM/DD/YYYY') {
  // The tenant's own display currency and zone are deliberately different from the summary's: the
  // hook must ignore them.
  return function Wrapper({ children }: Readonly<{ children: React.ReactNode }>) {
    return (
      <FormattingProvider
        locale={locale}
        currency="USD"
        timezone="Asia/Tokyo"
        dateFormat={dateFormat}
        timeFormat="24h"
      >
        {children}
      </FormattingProvider>
    );
  };
}

describe('useBillingFormatters', () => {
  it('takes the locale and date format from the dashboard and the currency and zone from the summary', () => {
    const { result } = renderHook(() => useBillingFormatters('BRL', 'America/Sao_Paulo'), {
      wrapper: withFormatting('pt-BR', 'DD/MM/YYYY'),
    });

    expect(result.current.money(24500)).toBe('R$ 245,00');
    expect(result.current.day('2026-11-01')).toBe('01/11/2026');
    expect(result.current.instant('2026-11-10T02:59:59.999Z')).toBe('09/11/2026');
  });

  it('follows a US date format', () => {
    const { result } = renderHook(() => useBillingFormatters('BRL', 'America/Sao_Paulo'), {
      wrapper: withFormatting('en', 'MM/DD/YYYY'),
    });

    expect(result.current.day('2026-11-20')).toBe('11/20/2026');
  });

  it('keeps the same formatters while nothing changes', () => {
    const { result, rerender } = renderHook(
      () => useBillingFormatters('BRL', 'America/Sao_Paulo'),
      { wrapper: withFormatting('pt-BR', 'DD/MM/YYYY') },
    );
    const first = result.current;

    rerender();

    expect(result.current).toBe(first);
  });
});
