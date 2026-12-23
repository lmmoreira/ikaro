'use client';
import type { ResourceResponse } from '@ikaro/types';
import { ResourceListPage } from '@/features/booking/components/dashboard/resources/ResourceListPage';
import { TenantProvider } from '@/providers/tenant-provider';
import { FormattingProvider } from '@/providers/formatting-provider';
import { QueryClientProvider, QueryClient } from '@tanstack/react-query';

// A spread keeps jsx-a11y/aria-role from reading TenantProvider's `role` prop as an ARIA role.
const MANAGER_ROLE = { role: 'MANAGER' } as const;

const TENANT_ID = '00000000-0000-0000-0000-00000000000a';
const RESOURCES: ResourceResponse[] = [
  {
    id: 'loc-1',
    type: 'LOCATION',
    refId: null,
    name: 'Localização Principal',
    workingHours: null,
    turnoverMinutes: 0,
    maxCapacity: null,
    isActive: true,
  },
  {
    id: 'staff-1',
    type: 'STAFF',
    refId: 's-1',
    name: 'Camila Duarte',
    workingHours: null,
    turnoverMinutes: 15,
    maxCapacity: null,
    isActive: true,
  },
];
const client = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: false } },
});
client.setQueryData(['resources', TENANT_ID, undefined], { items: RESOURCES });

export function Screens(): React.JSX.Element {
  return (
    <FormattingProvider
      locale="pt-BR"
      currency="BRL"
      timezone="America/Sao_Paulo"
      dateFormat="DD/MM/YYYY"
      timeFormat="24h"
    >
      <TenantProvider tenantId={TENANT_ID} tenantSlug="lava-rapido" {...MANAGER_ROLE}>
        <QueryClientProvider client={client}>
          <div className="bg-surface-app p-4">
            <ResourceListPage />
          </div>
        </QueryClientProvider>
      </TenantProvider>
    </FormattingProvider>
  );
}
