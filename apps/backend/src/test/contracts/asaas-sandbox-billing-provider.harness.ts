import { MERCHANT_PROFILE_KEYS } from '../../contexts/billing/domain/merchant-profile-key';
import { AsaasBillingProvider } from '../../contexts/billing/infrastructure/providers/asaas-billing.provider';
import {
  AsaasHttpClient,
  ASAAS_SANDBOX_BASE_URL,
} from '../../contexts/billing/infrastructure/providers/asaas-http.client';
import type { PaymentMethod } from '../../contexts/billing/domain/provider-events';
import type {
  BillingProviderContractHarness,
  ContractCapabilities,
  ContractDelivery,
} from './billing-provider.contract';

/** What the Asaas sandbox can produce: it confirms a payment on demand, and nothing else of the lifecycle (docs/ASAAS_PROVIDER.md § 5). */
export const ASAAS_SANDBOX_CONTRACT_CAPABILITIES: ContractCapabilities = {
  // The event sequences and the duplicate / out-of-order deliveries are played from recorded bodies
  // through `parseWebhook`; the refund, overdue and chargeback *lifecycle* needs the real provider.
  methodSequences: true,
  overdue: false,
  refund: false,
  chargeback: false,
  deliveryControl: true,
  queuePause: false,
  autoBilling: false,
};

// The events Asaas sends per payment method (docs/ASAAS_PROVIDER.md § 2): a Pix pays with RECEIVED only,
// a boleto with CONFIRMED then RECEIVED, a card with CONFIRMED now and RECEIVED when it settles.
const SEQUENCE_BY_METHOD: Readonly<Record<PaymentMethod, readonly string[]>> = {
  PIX: ['PAYMENT_RECEIVED'],
  BOLETO: ['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED'],
  CARD: ['PAYMENT_CONFIRMED'],
};

// A webhook body as the sandbox delivers one (recorded): the contract's webhook cases read it through
// `parseWebhook`, the sandbox having no way to deliver one to a test on demand. Each body gets its own id.
let recordedSequence = 0;
const recordedWebhook = (event: string, paymentId: string): string =>
  JSON.stringify({
    id: `evt_${(recordedSequence += 1).toString(16).padStart(32, '0')}`,
    event,
    dateCreated: '2026-11-09 09:26:37',
    account: { id: 'acc', ownerId: 'own' },
    payment: {
      id: paymentId,
      customer: 'cus_000007',
      value: 49,
      billingType: 'BOLETO',
      transactionReceiptUrl: 'https://sandbox.asaas.com/comprovantes/0',
    },
  });

/** Wires the real adapter, over the real sandbox, into the contract suite. The key is the caller's: never read here. */
export function asaasSandboxHarness(apiKey: string): BillingProviderContractHarness {
  const http = new AsaasHttpClient({ apiKey, baseUrl: ASAAS_SANDBOX_BASE_URL });
  let lastPaymentId = 'pay_0000000000000000';
  let pending: ContractDelivery[] = [];
  const queue = (events: readonly string[], paymentId: string): void => {
    pending.push(
      ...events.map((event) => ({
        body: recordedWebhook(event, paymentId),
        headers: {},
        delayMs: 0,
      })),
    );
  };
  return {
    provider: new AsaasBillingProvider(http),
    merchantProfileKey: MERCHANT_PROFILE_KEYS.BRL_ASAAS_SANDBOX,
    now: () => new Date(),
    scenarios: {
      // The sandbox's confirm call settles the payment as a boleto whatever method is asked for; the
      // events of the method asked for are the recorded ones.
      pay: async (providerChargeId, method) => {
        const response = await http.request('POST', `/sandbox/payment/${providerChargeId}/confirm`);
        if (response.status !== 200) {
          throw new Error(`Sandbox confirm refused with ${response.status}`);
        }
        lastPaymentId = providerChargeId;
        queue(SEQUENCE_BY_METHOD[method], providerChargeId);
      },
      settleCard: (providerChargeId) => {
        queue(['PAYMENT_RECEIVED'], providerChargeId);
        return Promise.resolve();
      },
      // Recorded only: a boleto refund completes at the payer's bank, so no sandbox call is made.
      refund: (providerChargeId) => {
        queue(['PAYMENT_REFUNDED'], providerChargeId);
        return Promise.resolve();
      },
      drain: ({ duplicate = false, reverse = false, delayMs = 0 } = {}): Promise<
        ContractDelivery[]
      > => {
        const ordered = reverse ? [...pending].reverse() : pending;
        const delivered = ordered
          .flatMap((delivery) => (duplicate ? [delivery, delivery] : [delivery]))
          .map((delivery) => ({ ...delivery, delayMs }));
        pending = [];
        return Promise.resolve(delivered);
      },
      unknownEventBody: () => recordedWebhook('PAYMENT_CHECKOUT_VIEWED', lastPaymentId),
    },
  };
}
