import { describe, expect, it } from 'vitest';
import type { BillingSummaryReadyResponse } from '@ikaro/types';
import { makeBillingSummary, makeOpenCharge } from '../test/billing-test-data';
import {
  isConfirmingReturn,
  NO_PAYMENT_RETURN,
  waitingChargeId,
  type PaymentReturn,
} from './billing-payment-wait';

const CHARGE = makeOpenCharge().id;
const returnedFor = (chargeId: string, settledAt: number | null = null): PaymentReturn => ({
  chargeId,
  settledAt,
});

function summaryWith(overrides: Partial<BillingSummaryReadyResponse>) {
  return makeBillingSummary(overrides);
}

describe('waitingChargeId', () => {
  it.each([
    ['a payment already returned from and still open', { paymentConfirmationPending: true }],
    [
      'a link that is still being created',
      { openCharge: makeOpenCharge({ hasPaymentLink: false, paymentLinkExpiresAt: null }) },
    ],
  ])('waits for the open charge when it is %s', (_name, overrides) => {
    const summary = summaryWith({ openCharge: makeOpenCharge(), ...overrides });

    expect(waitingChargeId(summary, NO_PAYMENT_RETURN, 0)).toBe(summary.openCharge?.id);
  });

  it('waits for the charge this visit returned from paying, before the summary says so', () => {
    const summary = summaryWith({ openCharge: makeOpenCharge() });

    expect(waitingChargeId(summary, returnedFor(CHARGE), 0)).toBe(CHARGE);
    expect(waitingChargeId(summary, returnedFor(CHARGE, 10_000), 4_000)).toBe(CHARGE);
  });

  it('stops waiting once a summary read after the return says the payment is not pending (named)', () => {
    const summary = summaryWith({ openCharge: makeOpenCharge() });

    expect(waitingChargeId(summary, returnedFor(CHARGE, 10_000), 10_001)).toBeNull();
  });

  it('keeps waiting after the return when the fresh summary still says pending', () => {
    const summary = summaryWith({ openCharge: makeOpenCharge(), paymentConfirmationPending: true });

    expect(waitingChargeId(summary, returnedFor(CHARGE, 10_000), 10_001)).toBe(CHARGE);
  });

  it('waits for nothing on an open charge nobody paid, whose link is alive', () => {
    expect(
      waitingChargeId(summaryWith({ openCharge: makeOpenCharge() }), NO_PAYMENT_RETURN, 0),
    ).toBeNull();
  });

  it('does not attach a return to a different open charge (named)', () => {
    const summary = summaryWith({ openCharge: makeOpenCharge() });
    const other = '10000000-0000-4000-8000-0000000000ff';

    expect(waitingChargeId(summary, returnedFor(other), 0)).toBeNull();
  });

  it('waits for nothing without an open charge, or for an exempt tenant (named)', () => {
    expect(waitingChargeId(summaryWith({}), returnedFor(CHARGE), 0)).toBeNull();
    expect(
      waitingChargeId(
        summaryWith({
          exempt: true,
          canCancel: false,
          openCharge: makeOpenCharge(),
          paymentConfirmationPending: true,
        }),
        returnedFor(CHARGE),
        0,
      ),
    ).toBeNull();
  });
});

describe('isConfirmingReturn', () => {
  it('is confirming while the return call runs, whatever the cached summary says', () => {
    expect(isConfirmingReturn(CHARGE, returnedFor(CHARGE), 5_000)).toBe(true);
  });

  it('is confirming after the call until a summary read after it has arrived', () => {
    expect(isConfirmingReturn(CHARGE, returnedFor(CHARGE, 10_000), 10_000)).toBe(true);
    expect(isConfirmingReturn(CHARGE, returnedFor(CHARGE, 10_000), 4_000)).toBe(true);
    expect(isConfirmingReturn(CHARGE, returnedFor(CHARGE, 10_000), 10_001)).toBe(false);
  });

  it('is not confirming another charge, no charge, or a visit that is not a return', () => {
    expect(isConfirmingReturn('other', returnedFor(CHARGE), 0)).toBe(false);
    expect(isConfirmingReturn(null, returnedFor(CHARGE), 0)).toBe(false);
    expect(isConfirmingReturn(CHARGE, NO_PAYMENT_RETURN, 0)).toBe(false);
  });
});
