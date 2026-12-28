import type {
  CreateProviderChargeInput,
  ProviderCustomerIdentity,
} from '../../application/ports/billing-provider.port';
import { ProviderRequestError } from '../../domain/errors/billing-provider.errors';
import { MERCHANT_PROFILE_KEYS } from '../../domain/merchant-profile-key';
import type { NormalizedProviderEvent, PaymentMethod } from '../../domain/provider-events';
import type { IClock } from '../../../../shared/ports/clock.port';
import { todayInTimezone } from '../../../../shared/utils/calendar-date';
import { ASAAS_ZONE, normalizeAsaasWebhook } from './asaas-event-normalizer';
import { FAKE_CHARGEBACK_LOST_EVENT, FakeAsaasWebhookEmitter } from './fake-asaas-webhook.emitter';
import type { FakeWebhookEmitter } from './fake-billing.types';
import { assertValidNewCharge, assertValidNewUsdCharge } from './fake-charge-rules';
import { FakeStripeWebhookEmitter } from './fake-stripe-webhook.emitter';
import { normalizeStripeWebhook } from './stripe-event-normalizer';

export const FAKE_FLAVOUR = Symbol('FakeBillingFlavour');

/**
 * What differs between the two fakes: the profile key it serves, the rules its provider applies to
 * a customer and a new charge, the webhooks it emits and the normalizer that reads them, and which
 * operations it supports. The state machine (charges, refunds, scenario controls) is the same
 * `FakeBillingProvider`, so a second provider adds one object here and one registry parameter, never
 * a second fake class to keep in step with the first.
 */
export interface FakeFlavour {
  readonly merchantProfileKey: string;
  /** Whether the provider can bill a saved payment method on its own (Asaas Pix Automático yes, Stripe cards in M28 no). */
  readonly supportsAutoBilling: boolean;
  /** Whether a refund or dispute event names only the provider's payment id, so it has to be looked up. */
  readonly eventsNamePayment: boolean;
  /**
   * Whether the provider's refund events carry the cumulative amount refunded, so the fake keeps the sum
   * and refuses a partial refund that would leave nothing (Stripe's `amount_refunded`). Asaas's events
   * carry no amount: its fake never refuses a partial refund, as before M28.
   */
  readonly cumulativeRefunds: boolean;
  /** What a payer can pay with: every Asaas method, a card only on a Stripe invoice (§ 1 (item 4)). */
  readonly paymentMethods: readonly PaymentMethod[];
  createEmitter(clock: IClock): FakeWebhookEmitter;
  /** Refuses a customer the provider could not create or could not invoice. */
  assertCustomer(identity: ProviderCustomerIdentity): void;
  /** Refuses a new charge the provider would refuse; a retry of an existing reference never reaches it. */
  assertNewCharge(
    input: CreateProviderChargeInput,
    identity: ProviderCustomerIdentity | undefined,
    now: Date,
  ): void;
  normalize(rawBody: string): NormalizedProviderEvent;
}

/** `BRL_FAKE`: as strict as Asaas (the R$ 5 minimum, a tax id, a due date not in the past, one paid signal per method). */
export const BR_FAKE_FLAVOUR: FakeFlavour = {
  merchantProfileKey: MERCHANT_PROFILE_KEYS.BRL_FAKE,
  supportsAutoBilling: true,
  eventsNamePayment: false,
  cumulativeRefunds: false,
  paymentMethods: ['PIX', 'BOLETO', 'CARD'],
  createEmitter: (clock) => new FakeAsaasWebhookEmitter(clock),
  assertCustomer: () => undefined,
  assertNewCharge: (input, identity, now) =>
    assertValidNewCharge(input, identity?.taxId, todayInTimezone(ASAAS_ZONE, now)),
  // The lost chargeback is the fake's own event name: Asaas's own is unobserved (G5).
  normalize: (rawBody) =>
    normalizeAsaasWebhook(rawBody, { [FAKE_CHARGEBACK_LOST_EVENT]: 'PaymentChargeback' }),
};

/**
 * `USD_FAKE`: Stripe's shape. It needs a billing email (Stripe refuses a `send_invoice` invoice
 * without one, docs/STRIPE_PROVIDER.md § 1 (item 2)), needs no tax id, offers no automatic billing in
 * M28 and imposes only the rules the port itself promises (`assertValidNewUsdCharge`).
 */
export const US_FAKE_FLAVOUR: FakeFlavour = {
  merchantProfileKey: MERCHANT_PROFILE_KEYS.USD_FAKE,
  supportsAutoBilling: false,
  eventsNamePayment: true,
  cumulativeRefunds: true,
  paymentMethods: ['CARD'],
  createEmitter: (clock) => new FakeStripeWebhookEmitter(clock),
  assertCustomer: (identity) => {
    if (identity.email === null || identity.email === '') {
      throw new ProviderRequestError('EMAIL_REQUIRED');
    }
  },
  assertNewCharge: (input) => assertValidNewUsdCharge(input),
  normalize: normalizeStripeWebhook,
};
