/**
 * What a run can produce or what its provider does, declared per run. A case a run's provider cannot
 * play is skipped only through the capability its row names, so the audit sees every skip. `refund`,
 * `recordedRefund` and `chargeback` are the Asaas shape, whose refund and dispute events name the
 * charge; a provider whose events name only its payment (Stripe) declares them off and plays the
 * `paymentKeyedEvents` cases instead.
 */
export interface ContractCapabilities {
  readonly methodSequences: boolean;
  readonly overdue: boolean;
  readonly refund: boolean;
  /** A payment made but not yet cleared by the provider (a card `CONFIRMED`) can be produced on demand. */
  readonly clearingPayment: boolean;
  /** A refund played from a recorded event and a recorded `REFUNDED` read-back, with no refund driven at the provider. */
  readonly recordedRefund: boolean;
  readonly chargeback: boolean;
  readonly deliveryControl: boolean;
  readonly queuePause: boolean;
  readonly autoBilling: boolean;
  /** The provider refuses a customer with no tax id, and accepts an alphanumeric CNPJ (Asaas). */
  readonly taxIdEnforced: boolean;
  /** The provider validates the customer's location when a charge is created (Asaas: "invalid location"). */
  readonly locationValidated: boolean;
  /** The provider refuses a new charge due before today (Asaas). */
  readonly dueDateValidated: boolean;
  /** The provider takes a Pix and a boleto payment (Asaas); a Stripe invoice is paid by card only. */
  readonly pixAndBoleto: boolean;
  /** A refund or dispute event names only the provider's payment id, resolved through `findChargeByPayment` (Stripe). */
  readonly paymentKeyedEvents: boolean;
  /** The provider has an invoice that stays open when a payment attempt fails, a void event and a won-dispute event (Stripe). */
  readonly invoiceLifecycle: boolean;
  /** The provider refuses a customer with no email (Stripe `send_invoice`). */
  readonly emailRequired: boolean;
}

/**
 * Where a contract case can run (docs/TESTING_STRATEGY.md § Testing the billing provider):
 * - `SANDBOX_LIVE`: API calls and reads the Asaas sandbox can answer; runs on the fake and, weekly, on the sandbox.
 * - `RECORDED_PAYLOAD`: goes through `parseWebhook` with a payload the provider produced; runs on both.
 * - `FAKE_ONLY`: a state or delivery the sandbox cannot produce (overdue, a chargeback, a boleto refund,
 *   a paused queue, a delayed card settlement, a Pix or card payment: the sandbox confirm call always
 *   reports a boleto). Named here so it is never silently skipped.
 */
export type ContractCaseTag = 'SANDBOX_LIVE' | 'RECORDED_PAYLOAD' | 'FAKE_ONLY';

export interface ContractCaseRow {
  readonly title: string;
  readonly tag: ContractCaseTag;
  /** A case only a provider with this capability can play; a runner leaves the capability off to skip it. */
  readonly requires?: keyof ContractCapabilities;
}

const live = (title: string, requires?: keyof ContractCapabilities): ContractCaseRow => ({
  title,
  tag: 'SANDBOX_LIVE',
  ...(requires === undefined ? {} : { requires }),
});
const recorded = (title: string, requires?: keyof ContractCapabilities): ContractCaseRow => ({
  title,
  tag: 'RECORDED_PAYLOAD',
  ...(requires === undefined ? {} : { requires }),
});
const fakeOnly = (title: string, requires?: keyof ContractCapabilities): ContractCaseRow => ({
  title,
  tag: 'FAKE_ONLY',
  requires,
});

/**
 * The one list of contract cases. The suite registers a case only through a row of this list (an
 * unlisted title throws while the suite is being built), and `asaas-billing.provider.contract.tagging.spec.ts`
 * audits the list itself, so a case cannot exist without a tag and a tag cannot hide a case.
 */
export const CONTRACT_CASES: readonly ContractCaseRow[] = [
  live('creates a customer once per tenant'),
  live('creates a customer and a charge for an alphanumeric CNPJ', 'taxIdEnforced'),
  live('updates the customer when the identity changes and finds it by the stored id'),
  live('creates a charge with a hosted payment link'),
  live('returns the same charge when created twice with one external reference'),
  live('rejects a charge for a customer location that is not valid', 'locationValidated'),
  live('rejects a new charge due before today and accepts one due today', 'dueDateValidated'),
  live('rejects an external reference longer than 100 characters'),
  live('rejects a charge for a customer that has no tax id', 'taxIdEnforced'),
  live('regenerates the payment link'),
  live('cancels a pending charge, and cancelling again does not fail'),
  live(
    'finds a charge by its external reference, with its status, and finds none for an unknown one',
  ),
  fakeOnly('finds every charge that carries the reference, however many the provider holds'),
  live(
    'creates a charge with a return URL whether the provider accepts the callback or refuses it',
  ),
  live(
    'refuses to cancel a charge whose payment is still clearing with ChargeAlreadyPaidError',
    'clearingPayment',
  ),
  live('refuses to cancel a paid charge with ChargeAlreadyPaidError'),
  live('reads the webhook queue health and leaves a healthy queue alone'),
  recorded('reads an unknown body as an invalid webhook'),
  recorded('normalises an event type it does not handle to Ignored'),
  recorded('normalises the same webhook body to the same event every time'),
  // The sandbox's confirm call reports `billingType: BOLETO` whatever the payer would pick.
  live('records a BOLETO payment as paid with its method and receipt', 'pixAndBoleto'),
  fakeOnly('records a PIX payment as paid with its method and receipt', 'pixAndBoleto'),
  fakeOnly('records a CARD payment as paid with its method and receipt'),
  recorded('emits only RECEIVED for a Pix payment', 'methodSequences'),
  recorded(
    'emits CONFIRMED then RECEIVED for a boleto, both normalised as the paid signal',
    'methodSequences',
  ),
  recorded('emits CONFIRMED for a card now and RECEIVED only when it settles', 'methodSequences'),
  fakeOnly('marks an unpaid charge overdue', 'overdue'),
  recorded('refunds a paid charge (FULL)', 'recordedRefund'),
  fakeOnly('refunds a paid charge (PARTIAL)', 'refund'),
  recorded('delivers a partial refund as PaymentPartiallyRefunded', 'recordedRefund'),
  fakeOnly('reports an opened dispute as an observation, never a chargeback', 'chargeback'),
  fakeOnly(
    'reports a lost dispute as a chargeback (fake only until the Asaas event is verified)',
    'chargeback',
  ),
  recorded('delivers a duplicate with the same event id', 'deliveryControl'),
  recorded('delivers out of order and every webhook still reads', 'deliveryControl'),
  fakeOnly('holds a delivery back by the requested delay', 'deliveryControl'),
  fakeOnly('fails the next call once with UNAVAILABLE', 'deliveryControl'),
  fakeOnly('fails the next call once with LINK_EXPIRED', 'deliveryControl'),
  fakeOnly('reports a paused webhook queue and recovers it', 'queuePause'),
  fakeOnly('starts and revokes automatic billing', 'autoBilling'),
  // M28-S02: what the USD fake adds. The identity and the zero total run on both fakes; the rest is
  // Stripe's shape, played on the fake until M28-S05 gives the sandbox leg a Stripe adapter.
  fakeOnly('reads back the customer identity: tax id type, account id and email'),
  fakeOnly('rejects a charge with a zero total with INVALID_AMOUNT and creates nothing'),
  fakeOnly('rejects a customer with no email with EMAIL_REQUIRED', 'emailRequired'),
  fakeOnly(
    'resolves a refund that names only the payment through the payment lookup',
    'paymentKeyedEvents',
  ),
  fakeOnly(
    'reaches a full refund through several partial refunds with cumulative amounts',
    'paymentKeyedEvents',
  ),
  fakeOnly('reports a dispute that names only the payment, with no customer', 'paymentKeyedEvents'),
  fakeOnly('ignores a dispute the merchant won and keeps the charge paid', 'invoiceLifecycle'),
  fakeOnly(
    'delivers a finalized invoice once, paid once, and ignores the repeats',
    'invoiceLifecycle',
  ),
  fakeOnly('keeps a charge open when a payment attempt fails', 'invoiceLifecycle'),
  fakeOnly('delivers a void as one cancellation and a second void as nothing', 'invoiceLifecycle'),
];

export function contractCaseRow(title: string): ContractCaseRow {
  const row = CONTRACT_CASES.find((candidate) => candidate.title === title);
  if (!row) {
    throw new Error(`Contract case "${title}" is not in CONTRACT_CASES: add a row with its tag`);
  }
  return row;
}
