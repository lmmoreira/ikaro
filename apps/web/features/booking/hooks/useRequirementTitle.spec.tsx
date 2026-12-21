// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import type React from 'react';
import ptBRMessages from '@ikaro/i18n/locales/pt-BR/web.json';
import { useRequirementTitle } from './useRequirementTitle';

function wrapper({ children }: { readonly children: React.ReactNode }) {
  return (
    <NextIntlClientProvider locale="pt-BR" messages={ptBRMessages}>
      {children}
    </NextIntlClientProvider>
  );
}

describe('useRequirementTitle', () => {
  it('is the tenant label when the requirement has one', () => {
    const { result } = renderHook(() => useRequirementTitle(), { wrapper });

    expect(result.current({ label: 'Kit de iluminação', resourceType: 'EQUIPMENT' })).toBe(
      'Kit de iluminação',
    );
  });

  it('is the translated resource type when there is no label', () => {
    const { result } = renderHook(() => useRequirementTitle(), { wrapper });

    expect(result.current({ label: null, resourceType: 'EQUIPMENT' })).toBe('Equipamento');
    expect(result.current({ label: null, resourceType: 'ROOM' })).toBe('Sala');
  });
});
