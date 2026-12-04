import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { reportPaymentReturn } from '@/features/billing/api/billing';
import { useTenant } from '@/providers/tenant-provider';
import { isRetryableReturnFailure } from '../model/billing-pay-outcome';
import { NO_PAYMENT_RETURN, type PaymentReturn } from '../model/billing-payment-wait';
import { consumePaymentReturn } from '../utils/payment-return-marker';
import { invalidateBillingReads } from './useBillingSummary';

// Pauses before the second and the third attempt to report a return that did not reach the backend.
const REPORT_RETRY_DELAYS_MS: readonly number[] = [2_000, 5_000];

// Reports the return, and sends it again when it never reached the backend (no answer, or a 5xx): the
// backend records `payment_return_seen_at` once, and that timestamp is what gives a boleto still
// clearing its longer settlement margin before the account is suspended, so a report lost on the way
// must not be dropped. A repeat writes nothing, so a retry racing a reload is harmless. A refusal is final.
async function reportWithRetry(chargeId: string, attempt = 0): Promise<void> {
  try {
    await reportPaymentReturn(chargeId);
  } catch (error) {
    const delay = REPORT_RETRY_DELAYS_MS[attempt];
    if (delay === undefined || !isRetryableReturnFailure(error)) return;
    await new Promise((resolve) => setTimeout(resolve, delay));
    await reportWithRetry(chargeId, attempt + 1);
  }
}

// The return from the provider's hosted page (UC-119): reports it for the charge and then reads the
// summary again. The marker and the address parameters are consumed **before** the call, so a reload
// or a second effect run during it finds nothing and starts no second report. Whatever the report
// ends in, the summary read that follows is the source of truth for what the page shows.
export function usePaymentReturn(): PaymentReturn {
  const queryClient = useQueryClient();
  const { tenantId } = useTenant();
  const [state, setState] = useState<PaymentReturn>(NO_PAYMENT_RETURN);

  useEffect(() => {
    const chargeId = consumePaymentReturn(tenantId);
    if (chargeId === null) return;

    const report = async (): Promise<void> => {
      setState({ chargeId, settledAt: null });
      await reportWithRetry(chargeId);
      setState({ chargeId, settledAt: Date.now() });
      await invalidateBillingReads(queryClient, tenantId);
    };
    void report();
  }, [tenantId, queryClient]);

  return state;
}
