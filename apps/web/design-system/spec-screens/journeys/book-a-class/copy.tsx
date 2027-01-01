import { NextIntlClientProvider } from 'next-intl';
import { createContext, useContext } from 'react';
import enWeb from '@ikaro/i18n/locales/en/web.json';
import ptBRWeb from '@ikaro/i18n/locales/pt-BR/web.json';
import en from './locales/en.json';
import ptBR from './locales/pt-BR.json';
import { FormattingProvider } from '@/providers/formatting-provider';

// The copy of screens whose components are not built yet stays beside them: no key reaches
// `packages/i18n` before the product has the component (TD78 Story 15b). The real components the
// screens reuse keep resolving their own messages.

export type JourneyLocale = 'pt-BR' | 'en';

export const JourneyLocaleContext = createContext<JourneyLocale>('pt-BR');

const MESSAGES = {
  'pt-BR': { ...ptBRWeb, bookAClass: ptBR },
  en: { ...enWeb, bookAClass: en },
} as const;

export function JourneyCopy({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const locale = useContext(JourneyLocaleContext);
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={MESSAGES[locale]}
      timeZone="America/Sao_Paulo"
    >
      <FormattingProvider
        locale={locale}
        currency="BRL"
        timezone="America/Sao_Paulo"
        dateFormat="DD/MM/YYYY"
        timeFormat="24h"
      >
        {children}
      </FormattingProvider>
    </NextIntlClientProvider>
  );
}
