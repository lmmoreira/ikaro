import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BillingPlanSelectionRequest } from '@ikaro/types';
import { saveBillingPlan } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';
import { billingPlanKey } from './useBillingPlan';
import { invalidateBillingReads } from './useBillingSummary';

// The save of the Plano tab (UC-136). The answer carries only four of the nine fields of the
// summary's open charge, so nothing is patched into the summary: the plan, the summary and the
// charges are read again. A read already in flight would land after the save and bring back the old
// plan, so it is cancelled first. Only the plan read itself, never the quotes under the same prefix: the
// quote of the selection just saved must not be asked again (one POST per settled selection).
export function useSavePlan() {
  const queryClient = useQueryClient();
  const { tenantId } = useTenant();
  return useMutation({
    mutationFn: (body: BillingPlanSelectionRequest) => saveBillingPlan(body),
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: billingPlanKey(tenantId), exact: true });
      await invalidateBillingReads(queryClient, tenantId);
    },
  });
}
