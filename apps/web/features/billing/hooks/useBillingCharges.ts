import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getBillingCharges } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';

export const BILLING_CHARGES_PAGE_SIZE = 5;

// The history of the Cobranças tab, one page of 5 at a time. `enabled` is false until the tab is
// first opened (each tab fetches lazily), and the previous page stays on screen while the next loads.
// Never fresh (`staleTime: 0` over the app-wide 30 s default): a new charge or a receipt appears on the
// next visit, as the summary's own reads do (UC-113 A3).
export function useBillingCharges(page: number, enabled: boolean) {
  const { tenantId } = useTenant();
  const offset = (page - 1) * BILLING_CHARGES_PAGE_SIZE;
  return useQuery({
    queryKey: ['billing', 'charges', tenantId, { limit: BILLING_CHARGES_PAGE_SIZE, offset }],
    queryFn: () => getBillingCharges({ limit: BILLING_CHARGES_PAGE_SIZE, offset }),
    enabled,
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
}
