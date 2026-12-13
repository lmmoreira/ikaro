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
}

/**
 * Where a contract case can run (docs/TESTING_STRATEGY.md § Testing the billing provider):
 * - `SANDBOX_LIVE`: API calls and reads the Asaas sandbox can answer; runs on the fake and, nightly, on the sandbox.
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
  live('creates a customer and a charge for an alphanumeric CNPJ'),
  live('updates the customer when the identity changes and finds it by the stored id'),
  live('creates a charge with a hosted payment link'),
  live('returns the same charge when created twice with one external reference'),
  live('rejects a charge for a customer location that is not valid'),
  live('rejects a new charge due before today and accepts one due today'),
  live('rejects an external reference longer than 100 characters'),
  live('rejects a charge for a customer that has no tax id'),
  live('regenerates the payment link'),
  live('cancels a pending charge, and cancelling again does not fail'),
  live(
    'finds a charge by its external reference, with its status, and finds none for an unknown one',
  ),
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
  live('records a BOLETO payment as paid with its method and receipt'),
  fakeOnly('records a PIX payment as paid with its method and receipt'),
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
];

export function contractCaseRow(title: string): ContractCaseRow {
  const row = CONTRACT_CASES.find((candidate) => candidate.title === title);
  if (!row) {
    throw new Error(`Contract case "${title}" is not in CONTRACT_CASES: add a row with its tag`);
  }
  return row;
}
