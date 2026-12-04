import { useMutation, useQueryClient } from '@tanstack/react-query';
import { updateBillingIdentity } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';
import { billingIdentityKey } from './useBillingIdentity';
import { invalidateBillingReads } from './useBillingSummary';

// The save of the Dados tab (UC-118). The answer is the saved identity, so it goes straight into the
// identity cache (the tab shows it without another read), and the summary and the charge history are
// invalidated: `addressRequired`, the dashboard banner (S32) and the Plano tab follow the address.
export function useUpdateBillingIdentity() {
  const queryClient = useQueryClient();
  const { tenantId } = useTenant();
  return useMutation({
    mutationFn: updateBillingIdentity,
    onSuccess: async (saved) => {
      // A read already in flight would land after this write and bring back the old identity.
      await queryClient.cancelQueries({ queryKey: billingIdentityKey(tenantId) });
      queryClient.setQueryData(billingIdentityKey(tenantId), saved);
      void invalidateBillingReads(queryClient, tenantId);
    },
  });
}
