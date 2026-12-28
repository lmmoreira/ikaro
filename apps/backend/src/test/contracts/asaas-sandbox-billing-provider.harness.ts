import { fetch as undiciFetch, Response } from 'undici';
import { MERCHANT_PROFILE_KEYS } from '../../contexts/billing/domain/merchant-profile-key';
import { AsaasBillingProvider } from '../../contexts/billing/infrastructure/providers/asaas-billing.provider';
import {
  AsaasHttpClient,
  ASAAS_SANDBOX_BASE_URL,
} from '../../contexts/billing/infrastructure/providers/asaas-http.client';
import type { PaymentMethod } from '../../contexts/billing/domain/provider-events';
import {
  BRAZIL_CONTRACT_FIXTURES,
  type BillingProviderContractHarness,
  type ReturnUrlOutcome,
  type ContractCapabilities,
  type ContractDelivery,
} from './billing-provider.contract';

/** What the Asaas sandbox can produce: it confirms a payment on demand, and nothing else of the lifecycle (docs/ASAAS_PROVIDER.md § 5). */
export const ASAAS_SANDBOX_CONTRACT_CAPABILITIES: ContractCapabilities = {
  // The event sequences and the duplicate / out-of-order deliveries are played from recorded bodies
  // through `parseWebhook`; the refund, overdue and chargeback *lifecycle* needs the real provider.
  methodSequences: true,
  overdue: false,
  refund: false,
  // The refund is played from a recorded event and a recorded `REFUNDED` read-back (see `refund` below).
  recordedRefund: true,
  // A card payment through the sandbox test card is `CONFIRMED` (paid, credited 32 days later).
  clearingPayment: true,
  chargeback: false,
  deliveryControl: true,
  queuePause: false,
  autoBilling: false,
  // Asaas's own rules: it refuses a customer with no tax id, an invalid location and a past due date,
  // and takes Pix, boleto and card. Its events name the charge and it needs no email.
  taxIdEnforced: true,
  locationValidated: true,
  dueDateValidated: true,
  pixAndBoleto: true,
  paymentKeyedEvents: false,
  invoiceLifecycle: false,
  emailRequired: false,
};

// The events Asaas sends per payment method (docs/ASAAS_PROVIDER.md § 2): a Pix pays with RECEIVED only,
// a boleto with CONFIRMED then RECEIVED, a card with CONFIRMED now and RECEIVED when it settles.
const SEQUENCE_BY_METHOD: Readonly<Record<PaymentMethod, readonly string[]>> = {
  PIX: ['PAYMENT_RECEIVED'],
  BOLETO: ['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED'],
  CARD: ['PAYMENT_CONFIRMED'],
};

const BILLING_TYPE_BY_METHOD: Readonly<Record<PaymentMethod, string>> = {
  PIX: 'PIX',
  BOLETO: 'BOLETO',
  CARD: 'CREDIT_CARD',
};

// A webhook body shaped as the sandbox delivers one: the fields and the São Paulo local `dateCreated` are
// the ones M25-S01 captured (docs/ASAAS_PROVIDER.md § 2, items 9 and 11). The sandbox cannot deliver a
// webhook to a test on demand (no public URL), so the body is built here with the method's own
// `billingType`; the staging replay (M26-S39) sends a real captured one. Each body gets its own id.
let recordedCount = 0;
function nextEventId(): string {
  recordedCount += 1;
  return `evt_${recordedCount.toString(16).padStart(32, '0')}`;
}

const recordedWebhook = (
  event: string,
  paymentId: string,
  billingType: string = BILLING_TYPE_BY_METHOD.BOLETO,
): string =>
  JSON.stringify({
    id: nextEventId(),
    event,
    dateCreated: '2026-11-09 09:26:37',
    account: { id: 'acc', ownerId: 'own' },
    payment: {
      id: paymentId,
      customer: 'cus_000007',
      value: 49,
      billingType,
      transactionReceiptUrl: 'https://sandbox.asaas.com/comprovantes/0',
    },
  });

// Asaas's documented sandbox test card and a throwaway holder: it only works against the sandbox.
const SANDBOX_TEST_CARD_PAYMENT = {
  creditCard: {
    holderName: 'Contract Test',
    number: '5162306219378829',
    expiryMonth: '12',
    expiryYear: '2030',
    ccv: '318',
  },
  creditCardHolderInfo: {
    name: 'Contract Test',
    email: 'contato@example.com',
    cpfCnpj: '24971563792',
    postalCode: '01310100',
    addressNumber: '100',
    phone: '11999999999',
  },
} as const;

/** The URL of a fetch input in whichever of its three forms it arrives. */
function requestUrlOf(input: Parameters<typeof undiciFetch>[0]): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/** Wires the real adapter, over the real sandbox, into the contract suite. The key is the caller's: never read here. */
export function asaasSandboxHarness(apiKey: string): BillingProviderContractHarness {
  // A refund cannot be driven in the sandbox (a boleto refund completes at the payer's bank), so the
  // re-read of a refunded payment is the recorded one: the payment's own live payload, `status` set
  // to `REFUNDED`, which is what Asaas answers for a refunded payment (docs/ASAAS_PROVIDER.md § 2).
  const refundedPayments = new Map<string, unknown>();
  // What happened to the charge's `callback` (the return URL): the adapter retries without it when
  // Asaas refuses it, and hides that from its caller, so the harness watches the request path.
  let returnUrlOutcome: ReturnUrlOutcome | null = null;
  const watchCreate = (init: Parameters<typeof undiciFetch>[1], status: number): void => {
    const sentCallback = typeof init?.body === 'string' && init.body.includes('"callback"');
    if (sentCallback) returnUrlOutcome = status === 200 ? 'ACCEPTED' : 'REFUSED';
    else returnUrlOutcome ??= 'NOT_SENT';
  };
  const sandboxFetch: typeof undiciFetch = async (input, init) => {
    const url = requestUrlOf(input);
    const method = init?.method ?? 'GET';
    const paymentId = /\/payments\/([^/?]+)$/.exec(url)?.[1];
    const recorded = paymentId === undefined ? undefined : refundedPayments.get(paymentId);
    if (method === 'GET' && recorded !== undefined) {
      return new Response(JSON.stringify(recorded), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    const response = await undiciFetch(input, init);
    if (method === 'POST' && url.endsWith('/payments')) watchCreate(init, response.status);
    return response;
  };
  const http = new AsaasHttpClient({ apiKey, baseUrl: ASAAS_SANDBOX_BASE_URL }, sandboxFetch);
  let lastPaymentId = 'pay_0000000000000000';
  let pending: ContractDelivery[] = [];
  const queue = (events: readonly string[], paymentId: string, method: PaymentMethod): void => {
    const billingType = BILLING_TYPE_BY_METHOD[method];
    pending.push(
      ...events.map((event) => ({
        body: recordedWebhook(event, paymentId, billingType),
        headers: {},
        delayMs: 0,
      })),
    );
  };
  return {
    provider: new AsaasBillingProvider(http),
    merchantProfileKey: MERCHANT_PROFILE_KEYS.BRL_ASAAS_SANDBOX,
    fixtures: BRAZIL_CONTRACT_FIXTURES,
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
        queue(SEQUENCE_BY_METHOD[method], providerChargeId, method);
      },
      // The sandbox's published test card (never a real one): the payment is `CONFIRMED`, paid but not
      // yet credited, the one clearing state the sandbox can produce (docs/ASAAS_PROVIDER.md G18).
      payInClearing: async (providerChargeId) => {
        const response = await http.request(
          'POST',
          `/payments/${providerChargeId}/payWithCreditCard`,
          {
            body: SANDBOX_TEST_CARD_PAYMENT,
          },
        );
        if (response.status !== 200) {
          throw new Error(`Sandbox card payment refused with ${response.status}`);
        }
        lastPaymentId = providerChargeId;
      },
      settleCard: (providerChargeId) => {
        queue(['PAYMENT_RECEIVED'], providerChargeId, 'CARD');
        return Promise.resolve();
      },
      // Recorded only: a boleto refund completes at the payer's bank, so no sandbox call is made.
      refund: async (providerChargeId, kind) => {
        if (kind === 'FULL') {
          const live = await http.request('GET', `/payments/${providerChargeId}`);
          refundedPayments.set(providerChargeId, { ...(live.body as object), status: 'REFUNDED' });
        }
        queue(
          [kind === 'FULL' ? 'PAYMENT_REFUNDED' : 'PAYMENT_PARTIALLY_REFUNDED'],
          providerChargeId,
          'BOLETO',
        );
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
      returnUrlOutcome: () => returnUrlOutcome ?? 'NOT_SENT',
      customerName: async (providerCustomerId) => {
        const response = await http.request('GET', `/customers/${providerCustomerId}`);
        const name = (response.body as { name?: unknown } | null)?.name;
        if (response.status !== 200 || typeof name !== 'string') {
          throw new Error(`Sandbox customer read answered ${response.status}`);
        }
        return name;
      },
    },
  };
}
