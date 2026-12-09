import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cancelBillingSubscription } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';
import { invalidateBillingReads } from './useBillingSummary';

// "Cancelar assinatura" on the confirmation page (UC-133). The answer says whether the cancel was
// scheduled or immediate, but the page does not draw an outcome of its own: it goes back to the
// Resumo, which draws both states from the summary. So the summary is read again BEFORE the caller
// navigates (the mutation settles only after the invalidation resolves), or the Resumo would show the
// pre-cancel cache for a moment. It also runs after a refusal: a `409` (already scheduled, nothing to
// cancel) and a retryable server error both mean the real state may differ from the page's read.
//
// A refetch that fails does not reject here (the shared query keeps its last reading and sets
// `isError`), so the page still navigates and the Resumo reports the stale reading with its own retry.
export function useCancelSubscription() {
  const queryClient = useQueryClient();
  const { tenantId } = useTenant();
  return useMutation({
    mutationFn: cancelBillingSubscription,
    onSettled: () => invalidateBillingReads(queryClient, tenantId),
  });
}
