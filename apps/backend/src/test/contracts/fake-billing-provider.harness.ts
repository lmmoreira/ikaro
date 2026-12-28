import { FakeBillingProvider } from '../../contexts/billing/infrastructure/providers/fake-billing.provider';
import { MERCHANT_PROFILE_KEYS } from '../../contexts/billing/domain/merchant-profile-key';
import type { IClock } from '../../shared/ports/clock.port';
import {
  BRAZIL_CONTRACT_FIXTURES,
  UNITED_STATES_CONTRACT_FIXTURES,
  type BillingProviderContractHarness,
  type ContractCapabilities,
  type ContractFixtures,
} from './billing-provider.contract';

/**
 * `BRL_FAKE` plays everything an Asaas-shaped provider can do. The three capabilities that are
 * Stripe's shape (events that name only the payment, the invoice lifecycle, a required email) are off
 * for it by declaration, and the audit pins exactly that list.
 */
export const FAKE_CONTRACT_CAPABILITIES: ContractCapabilities = {
  methodSequences: true,
  overdue: true,
  refund: true,
  clearingPayment: true,
  recordedRefund: true,
  chargeback: true,
  deliveryControl: true,
  queuePause: true,
  autoBilling: true,
  taxIdEnforced: true,
  locationValidated: true,
  dueDateValidated: true,
  pixAndBoleto: true,
  paymentKeyedEvents: false,
  invoiceLifecycle: false,
  emailRequired: false,
};

/**
 * `USD_FAKE`: Stripe's shape. Off, each for a reason of its provider: no Pix or boleto and no payment
 * sequences by method, no overdue event and no clearing delay, no automatic billing in M28, no tax id
 * or location or due-date rule that Stripe is known to apply (docs/STRIPE_PROVIDER.md § 1 (item 13)),
 * and refund and dispute events that name the payment rather than the charge (§ 1 (item 5)).
 */
export const USD_FAKE_CONTRACT_CAPABILITIES: ContractCapabilities = {
  methodSequences: false,
  overdue: false,
  refund: false,
  clearingPayment: false,
  recordedRefund: false,
  chargeback: false,
  deliveryControl: true,
  queuePause: true,
  autoBilling: false,
  taxIdEnforced: false,
  locationValidated: false,
  dueDateValidated: false,
  pixAndBoleto: false,
  paymentKeyedEvents: true,
  invoiceLifecycle: true,
  emailRequired: true,
};

const UNKNOWN_ASAAS_EVENT_BODY = JSON.stringify({
  id: 'evt_00000000000000000000000000000000&1',
  event: 'PAYMENT_CHECKOUT_VIEWED',
  dateCreated: '2026-11-09 09:26:37',
  payment: { id: 'pay_x', value: 49 },
});

const UNKNOWN_STRIPE_EVENT_BODY = JSON.stringify({
  id: 'evt_unknown_probe',
  object: 'event',
  type: 'customer.updated',
  api_version: '2026-12-16.endive',
  created: 1798465162,
  data: { object: { id: 'cus_probe' } },
});

/** What a flavour's runner passes to `runBillingProviderContract`: its fixtures and its declared capabilities. */
export interface FakeContractFlavour {
  readonly merchantProfileKey: string;
  readonly fixtures: ContractFixtures;
  readonly capabilities: ContractCapabilities;
  /** A well-formed webhook of an event type the flavour's normalizer does not handle. */
  readonly unknownEventBody: string;
}

export const BR_FAKE_CONTRACT_FLAVOUR: FakeContractFlavour = {
  merchantProfileKey: MERCHANT_PROFILE_KEYS.BRL_FAKE,
  fixtures: BRAZIL_CONTRACT_FIXTURES,
  capabilities: FAKE_CONTRACT_CAPABILITIES,
  unknownEventBody: UNKNOWN_ASAAS_EVENT_BODY,
};

export const US_FAKE_CONTRACT_FLAVOUR: FakeContractFlavour = {
  merchantProfileKey: MERCHANT_PROFILE_KEYS.USD_FAKE,
  fixtures: UNITED_STATES_CONTRACT_FIXTURES,
  capabilities: USD_FAKE_CONTRACT_CAPABILITIES,
  unknownEventBody: UNKNOWN_STRIPE_EVENT_BODY,
};

/** Wires a `FakeBillingProvider` (built by the caller, directly or through DI) into the contract suite. */
export function fakeBillingHarness(
  fake: FakeBillingProvider,
  clock: IClock,
  flavour: FakeContractFlavour = BR_FAKE_CONTRACT_FLAVOUR,
): BillingProviderContractHarness {
  return {
    provider: fake,
    merchantProfileKey: flavour.merchantProfileKey,
    fixtures: flavour.fixtures,
    now: () => clock.now(),
    scenarios: {
      pay: async (id, method) => fake.simulatePayment(id, method),
      settleCard: async (id) => fake.simulateCardSettlement(id),
      payInClearing: async (id) => fake.simulatePayment(id, 'CARD'),
      overdue: async (id) => fake.simulateOverdue(id),
      refund: async (id, kind) => fake.simulateRefund(id, kind),
      openDispute: async (id) => fake.simulateDisputeOpened(id),
      chargeback: async (id) => fake.simulateChargeback(id),
      failNextCall: (reason) => fake.failNextCall(reason),
      pauseWebhookQueue: () => fake.pauseWebhookQueue(),
      drain: async (misbehaviour) => fake.drainDeliveries(misbehaviour),
      unknownEventBody: () => flavour.unknownEventBody,
      // The fake takes every return URL: it has no registered-site rule to refuse it by.
      returnUrlOutcome: () => 'ACCEPTED',
      customerName: async (providerCustomerId) => fake.customerNameOf(providerCustomerId),
      customerIdentity: async (providerCustomerId) => fake.customerIdentityOf(providerCustomerId),
      failPayment: async (id) => fake.simulatePaymentFailure(id),
      winDispute: async (id) => fake.simulateDisputeWon(id),
      duplicateCharge: async (id) => fake.simulateDuplicateCharge(id),
    },
  };
}
