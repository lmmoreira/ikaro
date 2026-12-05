import { useQuery } from '@tanstack/react-query';
import { getBillingPlan } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';

export function billingPlanKey(tenantId: string): readonly ['billing', 'plan', string] {
  return ['billing', 'plan', tenantId];
}

// The catalog and the selection of the Plano tab (UC-136). `enabled` is false until the tab is first
// opened. Never fresh (`staleTime: 0`): what is scheduled and the read-only reason change with the
// subscription, so the plan is read again when the window regains focus or the tab remounts, and
// whenever the billing reads are invalidated (a payment, an identity save, a plan save). The tab stays
// mounted while the manager moves between tabs, so that switch alone does not read again. The key
// carries the tenant.
export function useBillingPlan(enabled: boolean) {
  const { tenantId } = useTenant();
  return useQuery({
    queryKey: billingPlanKey(tenantId),
    queryFn: getBillingPlan,
    enabled,
    staleTime: 0,
  });
}
