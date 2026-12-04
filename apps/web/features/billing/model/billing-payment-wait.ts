import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { chargeLinkState } from './billing-view-model';

// What `usePaymentReturn` knows about this visit's return from the hosted page (UC-119).
export interface PaymentReturn {
  // The charge the manager came back from paying, `null` when this visit is not a return.
  readonly chargeId: string | null;
  // When the `payment-return` call finished (`Date.now()`); `null` while it is still running. A summary
  // read after this instant is the one that tells what the return did.
  readonly settledAt: number | null;
}

export const NO_PAYMENT_RETURN: PaymentReturn = { chargeId: null, settledAt: null };

// The open charge the page is waiting on, or `null` when it waits for nothing (also for an exempt
// tenant, which has no charge to wait for). Everything that waits (the polling, its 60 s window, the
// "ainda processando" end state) is bound to this id, so a different open charge never inherits the
// previous one's state. The page waits for a charge when:
//  - the summary says the manager returned and the charge is still open (`paymentConfirmationPending`);
//  - this visit returned from paying that very charge and no summary read since has answered
//    (`isConfirmingReturn`): once one has, the summary is the source of truth, so a return the summary
//    does not call pending ends the wait;
//  - the charge has no link yet (`PREPARING`): the provider is still creating it.
export function waitingChargeId(
  summary: BillingSummaryReadyResponse,
  returned: PaymentReturn,
  summaryUpdatedAt: number,
): string | null {
  const { openCharge } = summary;
  if (summary.exempt || openCharge === null) return null;
  const waiting =
    summary.paymentConfirmationPending ||
    isConfirmingReturn(openCharge.id, returned, summaryUpdatedAt) ||
    chargeLinkState(openCharge) === 'PREPARING';
  return waiting ? openCharge.id : null;
}

// True from the moment this visit reports the return of `chargeId` until a summary read **after** that
// call has arrived. Until then the cached `paymentConfirmationPending: false` may predate the return,
// and drawing "Pagar agora" on it would let the manager pay a second time.
export function isConfirmingReturn(
  chargeId: string | null,
  returned: PaymentReturn,
  summaryUpdatedAt: number,
): boolean {
  if (chargeId === null || returned.chargeId !== chargeId) return false;
  return returned.settledAt === null || summaryUpdatedAt <= returned.settledAt;
}
