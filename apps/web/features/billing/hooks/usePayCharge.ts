import { useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createPaymentLink } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';
import { payFailureOf, type PayFailure } from '../model/billing-pay-outcome';
import { rememberPaymentStarted } from '../utils/payment-return-marker';
import { billingSummaryKey } from './useBillingSummary';

export interface PayFailureState {
  // The charge the failed call was for: a failure belongs to that charge, not to whatever is open later.
  readonly chargeId: string;
  readonly kind: PayFailure;
  readonly error: unknown;
}

// "Pagar agora", "Gerar novo link" and "Tentar pagar novamente" are the same call (UC-119 A1: a link
// still alive is returned as it is, an expired one is regenerated). It takes the charge id, not the
// summary, so the cancel/reactivate page (S31) and the dashboard banner (S32) open the hosted page
// through the same hook.
//
// A paid charge (A4) answers no URL: the page only reads the summary again. Otherwise the marker that
// recognises the return is written first, then the browser leaves for the provider's page.
export function usePayCharge() {
  const queryClient = useQueryClient();
  const { tenantId } = useTenant();
  const mutation = useMutation({
    mutationFn: createPaymentLink,
    onSuccess: (link, chargeId) => {
      if (link.paymentUrl === null) return;
      rememberPaymentStarted(tenantId, chargeId);
      globalThis.location.assign(link.paymentUrl);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: billingSummaryKey(tenantId) }),
  });

  // Stable between renders: the Resumo registers it inside its pane descriptor, and a new object on
  // every render would register the pane again on every render.
  const { isError, variables, error } = mutation;
  const failure = useMemo<PayFailureState | null>(
    () =>
      isError && variables !== undefined
        ? { chargeId: variables, kind: payFailureOf(error), error }
        : null,
    [isError, variables, error],
  );

  return { pay: mutation.mutate, isPending: mutation.isPending, failure };
}
