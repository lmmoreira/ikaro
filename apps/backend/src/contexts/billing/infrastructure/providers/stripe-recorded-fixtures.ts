/**
 * Stripe webhook bodies shaped as the test-mode probe recorded them (docs/STRIPE_PROVIDER.md § 1 and
 * its appendix), reduced to the fields the normalizer reads plus the ones that decide a disposition.
 * The ids are made up (`in_rec_…`, `pi_rec_…`): the repository is public and a recorded id is not
 * committed. A body is built, not stored, so a spec states the one field it varies.
 */

export const STRIPE_RECORDED_API_VERSION = '2026-12-16.endive';
const CREATED = 1798465162;

interface EventOptions {
  readonly id?: string;
  readonly created?: number;
}

function event(type: string, object: Record<string, unknown>, options: EventOptions = {}): string {
  return JSON.stringify({
    id: options.id ?? `evt_rec_${type.replaceAll('.', '_')}`,
    object: 'event',
    api_version: STRIPE_RECORDED_API_VERSION,
    created: options.created ?? CREATED,
    type,
    livemode: false,
    data: { object },
  });
}

const invoice = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'in_rec_0001',
  object: 'invoice',
  customer: 'cus_rec_0001',
  currency: 'usd',
  amount_due: 4900,
  amount_paid: 4900,
  status: 'paid',
  collection_method: 'send_invoice',
  metadata: { chargeId: '01a2bdf9-a849-70b1-bad0-69e2e251cd16' },
  ...overrides,
});

/** `invoice.paid` of a card-paid $49.00 invoice. */
export const invoicePaid = (options?: EventOptions): string =>
  event('invoice.paid', invoice(), options);

/** `invoice.paid` of a zero-total invoice: paid on finalize, no customer charge, `amount_paid` 0. */
export const invoicePaidZeroTotal = (options?: EventOptions): string =>
  event(
    'invoice.paid',
    invoice({ amount_due: 0, amount_paid: 0, customer: null, status: 'paid' }),
    options,
  );

/** `invoice.payment_succeeded`: sent beside `invoice.paid` for the same payment, so it means nothing more. */
export const invoicePaymentSucceeded = (options?: EventOptions): string =>
  event('invoice.payment_succeeded', invoice(), options);

/** `invoice.voided`: the invoice we cancelled (a paid one cannot be voided). */
export const invoiceVoided = (options?: EventOptions): string =>
  event('invoice.voided', invoice({ status: 'void', amount_paid: 0 }), options);

const stripeCharge = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'ch_rec_0001',
  object: 'charge',
  amount: 4900,
  amount_refunded: 0,
  refunded: false,
  currency: 'usd',
  customer: 'cus_rec_0001',
  payment_intent: 'pi_rec_0001',
  ...overrides,
});

/** `charge.refunded` after a partial refund: `amount_refunded` is the cumulative total. */
export const chargeRefundedPartial = (amountRefunded = 1225, options?: EventOptions): string =>
  event('charge.refunded', stripeCharge({ amount_refunded: amountRefunded }), options);

/** `charge.refunded` once the whole charge is refunded: `refunded` is true. */
export const chargeRefundedInFull = (options?: EventOptions): string =>
  event('charge.refunded', stripeCharge({ amount_refunded: 4900, refunded: true }), options);

/** `charge.refunded` whose `refunded` flag is set while the amounts alone would read as partial: the flag decides on its own. */
export const chargeRefundedByFlagOnly = (options?: EventOptions): string =>
  event('charge.refunded', stripeCharge({ amount_refunded: 100, refunded: true }), options);

/** `charge.refunded` with no customer on the charge (a deleted customer): still resolvable by its PaymentIntent. */
export const chargeRefundedNoCustomer = (options?: EventOptions): string =>
  event('charge.refunded', stripeCharge({ customer: null, amount_refunded: 1225 }), options);

/** `charge.refunded` whose cumulative amount reaches the charge but whose `refunded` flag is absent. */
export const chargeRefundedByAmountOnly = (options?: EventOptions): string =>
  event('charge.refunded', stripeCharge({ amount_refunded: 4900, refunded: undefined }), options);

/** `refund.created`: carries only that refund's own amount, so it cannot tell a partial refund from a full one. */
export const refundCreated = (options?: EventOptions): string =>
  event(
    'refund.created',
    {
      id: 're_rec_0001',
      object: 'refund',
      amount: 1225,
      charge: 'ch_rec_0001',
      payment_intent: 'pi_rec_0001',
      status: 'succeeded',
    },
    options,
  );

const dispute = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'dp_rec_0001',
  object: 'dispute',
  amount: 4900,
  charge: 'ch_rec_0001',
  payment_intent: 'pi_rec_0001',
  status: 'needs_response',
  ...overrides,
});

/** A dispute event names the PaymentIntent and carries no customer. */
export const disputeCreated = (options?: EventOptions): string =>
  event('charge.dispute.created', dispute(), options);

export const disputeUpdated = (options?: EventOptions): string =>
  event('charge.dispute.updated', dispute({ status: 'under_review' }), options);

export const disputeClosedLost = (options?: EventOptions): string =>
  event('charge.dispute.closed', dispute({ status: 'lost' }), options);

export const disputeClosedWon = (options?: EventOptions): string =>
  event('charge.dispute.closed', dispute({ status: 'won' }), options);

/** Events the probe saw that carry no Ikaro fact. */
export const invoiceFinalized = (options?: EventOptions): string =>
  event('invoice.finalized', invoice({ status: 'open', amount_paid: 0 }), options);

export const invoicePaymentFailed = (options?: EventOptions): string =>
  event('invoice.payment_failed', invoice({ status: 'open', amount_paid: 0 }), options);

export const customerUpdated = (options?: EventOptions): string =>
  event('customer.updated', { id: 'cus_rec_0001', object: 'customer' }, options);
