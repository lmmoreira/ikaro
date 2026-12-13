import { MERCHANT_PROFILE_KEYS } from '../../contexts/billing/domain/merchant-profile-key';
import { AsaasBillingProvider } from '../../contexts/billing/infrastructure/providers/asaas-billing.provider';
import {
  AsaasHttpClient,
  ASAAS_SANDBOX_BASE_URL,
} from '../../contexts/billing/infrastructure/providers/asaas-http.client';
import type {
  BillingProviderContractHarness,
  ContractCapabilities,
  ContractDelivery,
} from './billing-provider.contract';

/** What the Asaas sandbox can produce: it confirms a payment on demand, and nothing else of the lifecycle (docs/ASAAS_PROVIDER.md § 5). */
export const ASAAS_SANDBOX_CONTRACT_CAPABILITIES: ContractCapabilities = {
  methodSequences: false,
  overdue: false,
  refund: false,
  chargeback: false,
  deliveryControl: false,
  queuePause: false,
  autoBilling: false,
};

// A webhook body as the sandbox delivers one (recorded): the contract's webhook cases read it through
// `parseWebhook`, the sandbox having no way to deliver one to a test on demand.
const recordedWebhook = (event: string, paymentId: string): string =>
  JSON.stringify({
    id: `evt_0123456789abcdef0123456789abcdef&${event.length}`,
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
  return {
    provider: new AsaasBillingProvider(http),
    merchantProfileKey: MERCHANT_PROFILE_KEYS.BRL_ASAAS_SANDBOX,
    now: () => new Date(),
    scenarios: {
      // The sandbox's confirm call settles the payment as a boleto whatever method is asked for.
      pay: async (providerChargeId) => {
        const response = await http.request('POST', `/sandbox/payment/${providerChargeId}/confirm`);
        if (response.status !== 200) {
          throw new Error(`Sandbox confirm refused with ${response.status}`);
        }
        lastPaymentId = providerChargeId;
      },
      drain: async (): Promise<ContractDelivery[]> => [
        { body: recordedWebhook('PAYMENT_RECEIVED', lastPaymentId), headers: {}, delayMs: 0 },
      ],
      unknownEventBody: () => recordedWebhook('PAYMENT_CHECKOUT_VIEWED', lastPaymentId),
    },
  };
}
