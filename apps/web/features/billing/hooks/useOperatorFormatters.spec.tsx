// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { useOperatorFormatters } from './useOperatorFormatters';

afterEach(() => vi.useRealTimers());

function wrapperFor(timezone: string) {
  return function Wrapper({ children }: { readonly children: React.ReactNode }) {
    return React.createElement(
      FormattingContext.Provider,
      { value: { locale: 'pt-BR', dateFormat: 'DD/MM/YYYY', timezone } as never },
      children,
    );
  };
}

describe('useOperatorFormatters', () => {
  it('writes money in the currency of the country being edited', () => {
    const { result: brl } = renderHook(() => useOperatorFormatters('BRL'), {
      wrapper: wrapperFor('America/Sao_Paulo'),
    });
    const { result: usd } = renderHook(() => useOperatorFormatters('USD'), {
      wrapper: wrapperFor('America/Sao_Paulo'),
    });

    expect(brl.current.money(4900)).toContain('49,00');
    expect(brl.current.money(4900)).toContain('R$');
    expect(usd.current.money(4900)).toContain('US$');
  });

  // 02:00 UTC on the 12th is still the 11th in Brasília: "today" is the owner's day, not the server's.
  it("answers today in the owner's own time zone", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T02:00:00Z'));

    const { result: saoPaulo } = renderHook(() => useOperatorFormatters('BRL'), {
      wrapper: wrapperFor('America/Sao_Paulo'),
    });
    const { result: utc } = renderHook(() => useOperatorFormatters('BRL'), {
      wrapper: wrapperFor('UTC'),
    });

    expect(saoPaulo.current.today()).toBe('2026-12-11');
    expect(utc.current.today()).toBe('2026-12-12');
  });

  // 02:00 UTC on the 12th is the 11th in Brasília but already the 12th in the owner's Auckland: the
  // minimum effective date counts from the edited country's day, as the backend does.
  it("answers today in the edited country's time zone when one is given", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T02:00:00Z'));

    const { result } = renderHook(() => useOperatorFormatters('BRL', 'BR'), {
      wrapper: wrapperFor('Pacific/Auckland'),
    });

    expect(result.current.today()).toBe('2026-12-11');
  });
});
