import { useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { reactivateBillingSubscription } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';
import { reactivateFailureOf, type ReactivateFailure } from '../model/billing-subscription-outcome';
import { invalidateBillingReads } from './useBillingSummary';

export interface ReactivateFailureState {
  readonly kind: ReactivateFailure;
  readonly error: unknown;
}

// "Reativar assinatura" (UC-134): undo a scheduled cancel (the answer carries no charge) or, for a
// canceled suspension, issue the one-month recovery charge. Reactivate never returns a URL, so for a
// charge the hosted page is opened through `pay`, which is the Resumo's single `usePayCharge` call: it
// is passed in, not created here, so its failures (a provider that is down, a missing address) reach
// the pane through the same state the "Pagar agora" button uses, and there is exactly one caller of
// `payment-link`. `usePayCharge` writes the return marker before the browser leaves, so the return
// lands on the Resumo's own handling.
//
// The summary is read again after every answer, a refusal included: a `409 BILLING_REACTIVATE_NOT_ALLOWED`
// means the state moved under the page (the undo date just passed), and the Resumo then shows the truth.
export function useReactivateSubscription(pay: (chargeId: string) => void) {
  const queryClient = useQueryClient();
  const { tenantId } = useTenant();
  const mutation = useMutation({
    mutationFn: reactivateBillingSubscription,
    onSuccess: (answer) => {
      if (answer.openCharge !== null) pay(answer.openCharge.id);
    },
    onSettled: () => invalidateBillingReads(queryClient, tenantId),
  });

  // Stable between renders: the Resumo registers it inside its pane descriptor.
  const { isError, error } = mutation;
  const failure = useMemo<ReactivateFailureState | null>(
    () => (isError ? { kind: reactivateFailureOf(error), error } : null),
    [isError, error],
  );

  return { reactivate: mutation.mutate, isPending: mutation.isPending, failure };
}
