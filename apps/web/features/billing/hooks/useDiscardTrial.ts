import { useMutation, useQueryClient } from '@tanstack/react-query';
import { discardTrial } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';
import { invalidateBillingReads } from './useBillingSummary';

// "Descartar definitivamente" on the discard page (UC-141). The answer is the whole outcome: the page
// ends on a static closing message built from `purgeAt`, so after a success the billing reads are only
// marked stale (the next visit to the billing page reads them fresh) and nothing is fetched meanwhile,
// not even by the summary observer still on screen when the call settles. After a refusal the real state
// may differ from what the page read (the operator deleted the tenant a moment earlier), so the reads
// are refetched, as the cancel page does. The mutation settles only after that invalidation resolved.
export function useDiscardTrial() {
  const queryClient = useQueryClient();
  const { tenantId } = useTenant();
  return useMutation({
    mutationFn: (confirmSlug: string) => discardTrial(confirmSlug),
    onSettled: (_answer, error) =>
      invalidateBillingReads(queryClient, tenantId, { refetch: error !== null }),
  });
}
