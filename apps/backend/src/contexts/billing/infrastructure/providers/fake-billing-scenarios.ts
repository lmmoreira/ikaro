import type { IClock } from '../../../../shared/ports/clock.port';
import {
  FakeScenarioNotApplicableError,
  ProviderRequestError,
  type ProviderRequestFailure,
} from '../../domain/errors/billing-provider.errors';
import type { PaymentMethod } from '../../domain/provider-events';
import type { FakeFlavour } from './fake-billing.flavour';
import {
  applyDeliveryOptions,
  type DeliveryOptions,
  type FakeCharge,
  type FakeChargeEvent,
  type FakeWebhookDelivery,
  type FakeWebhookEmitter,
} from './fake-billing.types';
import { assertChargeState } from './fake-charge-rules';

/** A partial refund returns a quarter of the charge, as one of several: the fake's own, arbitrary size. */
const PARTIAL_REFUND_DIVISOR = 4;

/**
 * The fake's own surface, which no port has: the state its charges are in, the webhooks they queue,
 * and the controls a spec or the dev `simulate` route drives (`simulate*`, `failNextCall`,
 * `pauseWebhookQueue`, `drainDeliveries`). `FakeBillingProvider` extends it with the port calls, so
 * the two halves share one set of charges and one queue and never drift apart.
 */
export abstract class FakeBillingScenarios {
  readonly charges = new Map<string, FakeCharge>();
  protected readonly emitter: FakeWebhookEmitter;
  private pending: FakeWebhookDelivery[] = [];
  private nextFailure: ProviderRequestFailure | null = null;
  private failuresLeft = 0;
  private failureReason: ProviderRequestFailure | null = null;
  private queuePaused = false;

  protected constructor(
    protected readonly clock: IClock,
    protected readonly flavour: FakeFlavour,
  ) {
    this.emitter = flavour.createEmitter(clock);
  }

  /** The next network call fails once, with the named failure. */
  failNextCall(reason: ProviderRequestFailure): void {
    this.nextFailure = reason;
  }

  /**
   * The next `times` network calls fail with the named failure (`Infinity`: every call until
   * `stopFailing`), a persistent outage for the purge's retry specs; `failNextCall` stays one-shot.
   */
  failCalls(reason: ProviderRequestFailure, times: number = Number.POSITIVE_INFINITY): void {
    this.failureReason = reason;
    this.failuresLeft = times;
  }

  /** Ends a `failCalls` outage. */
  stopFailing(): void {
    this.failureReason = null;
    this.failuresLeft = 0;
  }

  pauseWebhookQueue(): void {
    this.queuePaused = true;
  }

  /** How many webhooks are queued and not yet handed out. */
  pendingCount(): number {
    return this.pending.length;
  }

  /** Whether this process created the charge: after a restart, or on a second instance, it did not. */
  hasCharge(providerChargeId: string): boolean {
    return this.charges.has(providerChargeId);
  }

  /**
   * Pix emits `RECEIVED` only; boleto `CONFIRMED` then `RECEIVED`; a card `CONFIRMED` (`RECEIVED`
   * comes with `simulateCardSettlement`). A Stripe invoice is paid by card only, and emits `invoice.paid`.
   */
  simulatePayment(providerChargeId: string, method: PaymentMethod): void {
    const charge = this.chargeOrThrow(providerChargeId);
    assertChargeState(charge, ['PENDING', 'OVERDUE'], 'pay');
    if (!this.flavour.paymentMethods.includes(method)) {
      throw new FakeScenarioNotApplicableError(
        `The ${this.flavour.merchantProfileKey} fake cannot pay charge ${charge.id} by ${method}`,
      );
    }
    charge.state = 'PAID';
    charge.paymentMethod = method;
    charge.paidAt = this.clock.now();
    this.enqueue({ kind: 'PAID', method }, charge);
  }

  /** The `RECEIVED` that follows a card's `CONFIRMED` about 32 days later. */
  simulateCardSettlement(providerChargeId: string): void {
    const charge = this.chargeOrThrow(providerChargeId);
    this.assertSupported('CARD_SETTLED');
    assertChargeState(charge, ['PAID'], 'settle');
    this.enqueue({ kind: 'CARD_SETTLED' }, charge);
  }

  simulateOverdue(providerChargeId: string): void {
    const charge = this.chargeOrThrow(providerChargeId);
    this.assertSupported('OVERDUE');
    assertChargeState(charge, ['PENDING'], 'mark overdue');
    charge.state = 'OVERDUE';
    this.enqueue({ kind: 'OVERDUE' }, charge);
  }

  /**
   * A refund is cumulative, as on the provider: a partial one returns a quarter of the charge and
   * reaches `REFUNDED` when the sum reaches the charge; a full one returns what is left.
   */
  simulateRefund(providerChargeId: string, kind: 'FULL' | 'PARTIAL'): void {
    const charge = this.chargeOrThrow(providerChargeId);
    assertChargeState(charge, ['PAID', 'PARTIALLY_REFUNDED'], 'refund');
    const remaining = charge.amountMinor - charge.refundedMinor;
    const refundMinor =
      kind === 'FULL'
        ? remaining
        : Math.max(
            0,
            Math.min(
              Math.max(1, Math.floor(charge.amountMinor / PARTIAL_REFUND_DIVISOR)),
              remaining - 1,
            ),
          );
    if (refundMinor <= 0 && this.flavour.cumulativeRefunds) {
      throw new FakeScenarioNotApplicableError(
        `The fake cannot refund charge ${charge.id} partially: ${remaining} is left`,
      );
    }
    charge.refundedMinor += refundMinor;
    const full = charge.refundedMinor >= charge.amountMinor;
    charge.state = full ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
    this.enqueue({ kind: 'REFUNDED', full, refundMinor }, charge);
  }

  /** A dispute is *opened*: the charge stays `PAID` and the re-read reports `disputeOpen`. */
  simulateDisputeOpened(providerChargeId: string): void {
    const charge = this.chargeOrThrow(providerChargeId);
    assertChargeState(charge, ['PAID'], 'open a dispute on');
    charge.disputeOpen = true;
    this.enqueue({ kind: 'DISPUTE_OPENED' }, charge);
  }

  /** A dispute is *lost* by the merchant (fake only until Asaas's own event is observed, G5). */
  simulateChargeback(providerChargeId: string): void {
    const charge = this.chargeOrThrow(providerChargeId);
    assertChargeState(charge, ['PAID'], 'charge back');
    charge.state = 'CHARGEBACK';
    charge.disputeOpen = false;
    this.enqueue({ kind: 'CHARGEBACK' }, charge);
  }

  /** A dispute is *won*: the charge stays `PAID`, the dispute is closed, and the provider's event changes nothing for Ikaro. */
  simulateDisputeWon(providerChargeId: string): void {
    const charge = this.chargeOrThrow(providerChargeId);
    this.assertSupported('DISPUTE_WON');
    assertChargeState(charge, ['PAID'], 'close a dispute on');
    charge.disputeOpen = false;
    this.enqueue({ kind: 'DISPUTE_WON' }, charge);
  }

  /** A payment attempt failed (a declined card): the invoice stays open and payable. */
  simulatePaymentFailure(providerChargeId: string): void {
    const charge = this.chargeOrThrow(providerChargeId);
    this.assertSupported('PAYMENT_FAILED');
    assertChargeState(charge, ['PENDING'], 'fail a payment on');
    this.enqueue({ kind: 'PAYMENT_FAILED' }, charge);
  }

  /**
   * Hands out and clears the queued webhooks, misbehaving as `options` says. While the queue is
   * paused nothing is handed out and nothing is lost: the events are kept and arrive after the
   * queue is re-enabled, as Asaas stores them (docs/ASAAS_PROVIDER.md § 4).
   */
  drainDeliveries(options: DeliveryOptions = {}, optionsFrom = 0): FakeWebhookDelivery[] {
    if (this.queuePaused) return [];
    const drained = applyDeliveryOptions(this.pending, options, optionsFrom);
    this.pending = [];
    return drained;
  }

  /** Throws the failure a spec armed (`failCalls` first, then the one-shot `failNextCall`), if any. */
  protected consumeFailure(): void {
    if (this.failureReason !== null && this.failuresLeft > 0) {
      this.failuresLeft -= 1;
      throw new ProviderRequestError(this.failureReason);
    }
    if (this.nextFailure === null) return;
    const reason = this.nextFailure;
    this.nextFailure = null;
    throw new ProviderRequestError(reason);
  }

  protected isQueuePaused(): boolean {
    return this.queuePaused;
  }

  protected resumeQueue(): void {
    this.queuePaused = false;
  }

  protected enqueue(event: FakeChargeEvent, charge: FakeCharge): void {
    this.pending.push(...this.emitter.build(event, charge));
  }

  protected chargeOrThrow(providerChargeId: string): FakeCharge {
    const charge = this.charges.get(providerChargeId);
    if (!charge) throw new ProviderRequestError('NOT_FOUND');
    return charge;
  }

  // A scenario the provider has no event for is refused before it changes the charge.
  private assertSupported(kind: FakeChargeEvent['kind']): void {
    if (this.emitter.supports(kind)) return;
    throw new FakeScenarioNotApplicableError(
      `The ${this.flavour.merchantProfileKey} fake has no ${kind} event: its provider does not send one`,
    );
  }
}
