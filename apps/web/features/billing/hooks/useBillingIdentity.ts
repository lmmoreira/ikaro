import { useQuery } from '@tanstack/react-query';
import { getBillingIdentity } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';

export function billingIdentityKey(tenantId: string): readonly ['billing', 'identity', string] {
  return ['billing', 'identity', tenantId];
}

// The billing identity of the Dados tab. `enabled` is false until the tab is first opened (each tab
// fetches lazily). Never fresh (`staleTime: 0` over the app-wide 30 s default): the tax id, the name
// and the address are read again when the tab is revisited, as the other billing reads are. The key
// carries the tenant, so a tenant switch never shows another tenant's identity.
export function useBillingIdentity(enabled: boolean) {
  const { tenantId } = useTenant();
  return useQuery({
    queryKey: billingIdentityKey(tenantId),
    queryFn: getBillingIdentity,
    enabled,
    staleTime: 0,
  });
}
