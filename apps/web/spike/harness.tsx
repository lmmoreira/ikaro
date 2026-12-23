// Spike harness: the providers a real screen needs when rendered outside the app, from fixtures.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import type { AbstractIntlMessages } from 'next-intl';
import ptBR from '@ikaro/i18n/locales/pt-BR/web.json';
import { FormattingProvider } from '@/providers/formatting-provider';
import { TenantProvider } from '@/providers/tenant-provider';
import { QUERY_DEFAULT_OPTIONS } from '@/providers/query-provider';

// A spread keeps jsx-a11y/aria-role from reading TenantProvider's `role` prop as an ARIA role.
const MANAGER_ROLE = { role: 'MANAGER' } as const;

export const TENANT_ID = '00000000-0000-0000-0000-00000000000a';

export function makeClient(
  seed: ReadonlyArray<readonly [readonly unknown[], unknown]> = [],
): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { ...QUERY_DEFAULT_OPTIONS.queries, retry: false } },
  });
  for (const [key, data] of seed) client.setQueryData(key as unknown[], data);
  return client;
}

export function Providers({
  client,
  children,
}: {
  readonly client: QueryClient;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <NextIntlClientProvider locale="pt-BR" messages={ptBR as AbstractIntlMessages}>
      <FormattingProvider
        locale="pt-BR"
        currency="BRL"
        timezone="America/Sao_Paulo"
        dateFormat="DD/MM/YYYY"
        timeFormat="24h"
      >
        <TenantProvider tenantId={TENANT_ID} tenantSlug="lava-rapido" {...MANAGER_ROLE}>
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        </TenantProvider>
      </FormattingProvider>
    </NextIntlClientProvider>
  );
}
