import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  applyOperatorAdjust,
  applyOperatorSchedule,
  createOperatorPrice,
  getOperatorPrices,
  hideOperatorPrice,
  previewOperatorAdjust,
  previewOperatorSchedule,
} from '@/features/billing/api/operator';
import { useTenant } from '@/providers/tenant-provider';

// The owner's price reads and writes (M26-S42, UC-112). The tenant of the session is part of every key.
export function operatorPricesKey(tenantId: string, countryCode: string): readonly unknown[] {
  return ['billing', 'operator', 'prices', tenantId, countryCode];
}

export function useOperatorPrices(countryCode: string) {
  const { tenantId } = useTenant();
  return useQuery(
    queryOptions({
      queryKey: operatorPricesKey(tenantId, countryCode),
      queryFn: () => getOperatorPrices(countryCode),
      staleTime: 0,
    }),
  );
}

// Every price write refreshes the list, also after a refusal: the prices may have moved under the page.
function useRefreshPrices() {
  const queryClient = useQueryClient();
  const { tenantId } = useTenant();
  return () =>
    queryClient.invalidateQueries({ queryKey: ['billing', 'operator', 'prices', tenantId] });
}

// The previews save and send nothing, so they refresh nothing.
export function useAdjustPreview() {
  return useMutation({
    mutationFn: (body: Parameters<typeof previewOperatorAdjust>[0]) => previewOperatorAdjust(body),
  });
}

export function useAdjustApply() {
  const refresh = useRefreshPrices();
  return useMutation({
    mutationFn: (body: Parameters<typeof applyOperatorAdjust>[0]) => applyOperatorAdjust(body),
    onSettled: refresh,
  });
}

export function useSchedulePreview() {
  return useMutation({
    mutationFn: (body: Parameters<typeof previewOperatorSchedule>[0]) =>
      previewOperatorSchedule(body),
  });
}

export function useScheduleApply() {
  const refresh = useRefreshPrices();
  return useMutation({
    mutationFn: (body: Parameters<typeof applyOperatorSchedule>[0]) => applyOperatorSchedule(body),
    onSettled: refresh,
  });
}

export function useCreatePrice() {
  const refresh = useRefreshPrices();
  return useMutation({
    mutationFn: (body: Parameters<typeof createOperatorPrice>[0]) => createOperatorPrice(body),
    onSettled: refresh,
  });
}

export function useHidePrice() {
  const refresh = useRefreshPrices();
  return useMutation({
    mutationFn: (body: Parameters<typeof hideOperatorPrice>[0]) => hideOperatorPrice(body),
    onSettled: refresh,
  });
}
