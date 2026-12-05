import { useQuery } from '@tanstack/react-query';
import { getBillingPlan } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';

export function billingPlanKey(tenantId: string): readonly ['billing', 'plan', string] {
  return ['billing', 'plan', tenantId];
}

// The catalog and the selection of the Plano tab (UC-136). `enabled` is false until the tab is first
// opened. Never fresh (`staleTime: 0`): what is scheduled and the read-only reason change with the
// subscription, so a revisit reads them again. The key carries the tenant.
export function useBillingPlan(enabled: boolean) {
  const { tenantId } = useTenant();
  return useQuery({
    queryKey: billingPlanKey(tenantId),
    queryFn: getBillingPlan,
    enabled,
    staleTime: 0,
  });
}
