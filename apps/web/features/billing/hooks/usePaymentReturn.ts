import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { reportPaymentReturn } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';
import { NO_PAYMENT_RETURN, type PaymentReturn } from '../model/billing-payment-wait';
import { consumePaymentReturn } from '../utils/payment-return-marker';
import { billingSummaryKey } from './useBillingSummary';

// The return from the provider's hosted page (UC-119): reports it once for the charge and then reads
// the summary again. The marker and the address parameters are consumed **before** the call, so a
// reload or a second effect run during it finds nothing and calls nothing. The call can fail (a
// network error, a charge the tenant does not own) and is never retried: the page keeps reading the
// summary, which is the source of truth; a retry would only repeat a report the backend already has.
export function usePaymentReturn(): PaymentReturn {
  const queryClient = useQueryClient();
  const { tenantId } = useTenant();
  const [state, setState] = useState<PaymentReturn>(NO_PAYMENT_RETURN);

  useEffect(() => {
    const chargeId = consumePaymentReturn(tenantId);
    if (chargeId === null) return;

    const report = async (): Promise<void> => {
      setState({ chargeId, settledAt: null });
      try {
        await reportPaymentReturn(chargeId);
      } catch {
        // Nothing to undo: the summary read below decides what the page shows.
      }
      setState({ chargeId, settledAt: Date.now() });
      await queryClient.invalidateQueries({ queryKey: billingSummaryKey(tenantId) });
    };
    void report();
  }, [tenantId, queryClient]);

  return state;
}
