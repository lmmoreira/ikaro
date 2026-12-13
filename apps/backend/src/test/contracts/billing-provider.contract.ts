import { addDaysUTC, todayInTimezone } from '../../shared/utils/calendar-date';
import type {
  BillingProviderPort,
  CreateProviderChargeInput,
} from '../../contexts/billing/application/ports/billing-provider.port';
import {
  ChargeAlreadyPaidError,
  InvalidProviderWebhookError,
  ProviderRequestError,
  type ProviderRequestFailure,
} from '../../contexts/billing/domain/errors/billing-provider.errors';
import type {
  NormalizedProviderEvent,
  PaymentMethod,
} from '../../contexts/billing/domain/provider-events';
import {
  CONTRACT_CASES,
  contractCaseRow,
  type ContractCapabilities,
  type ContractCaseRow,
} from './billing-provider.contract-cases';

export type { ContractCapabilities };

export interface ContractDelivery {
  readonly body: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly delayMs: number;
}

export interface DeliveryMisbehaviour {
  readonly duplicate?: boolean;
  readonly reverse?: boolean;
  readonly delayMs?: number;
}

/** What a provider can be driven to do. The Asaas sandbox cannot make a charge overdue, refund a boleto or charge back (docs/ASAAS_PROVIDER.md § 5), so those run on the fake only. */
export interface ContractScenarios {
  pay(providerChargeId: string, method: PaymentMethod): Promise<void>;
  settleCard(providerChargeId: string): Promise<void>;
  /** The payment is made but not yet cleared (a card `CONFIRMED`): the provider holds it and has not credited it. */
  payInClearing(providerChargeId: string): Promise<void>;
  overdue(providerChargeId: string): Promise<void>;
  refund(providerChargeId: string, kind: 'FULL' | 'PARTIAL'): Promise<void>;
  /** A dispute is opened: the charge stays paid. */
  openDispute(providerChargeId: string): Promise<void>;
  /** A dispute is lost. The Asaas event that finalises one is unobserved (G5), so this is fake-only until it is verified. */
  chargeback(providerChargeId: string): Promise<void>;
  failNextCall(reason: ProviderRequestFailure): void;
  pauseWebhookQueue(): void;
  /** Hands out the webhooks produced since the last call, in the provider's own wire format. */
  drain(misbehaviour?: DeliveryMisbehaviour): Promise<ContractDelivery[]>;
  /** A well-formed webhook of an event type the normaliser does not handle. */
  unknownEventBody(): string;
  /** What became of the charge's return URL: the provider took it, refused it (the charge was then created without it), or it was never sent. */
  returnUrlOutcome(): ReturnUrlOutcome;
  /** The name the provider holds for a customer, read back from the provider itself (not from what the adapter returned). */
  customerName(providerCustomerId: string): Promise<string>;
}

export type ReturnUrlOutcome = 'ACCEPTED' | 'REFUSED' | 'NOT_SENT';

export interface BillingProviderContractHarness {
  readonly provider: BillingProviderPort;
  readonly merchantProfileKey: string;
  readonly scenarios: Partial<ContractScenarios>;
  now(): Date;
}

/** Which implementation a run is for: the fake plays every case its capabilities allow, the sandbox only those a sandbox can produce. */
export type ContractMode = 'FAKE' | 'SANDBOX';

type CreateHarness = () => BillingProviderContractHarness | Promise<BillingProviderContractHarness>;
type CaseBody = () => Promise<void>;
/** How a registration function declares one case: by title, which must be a row of `CONTRACT_CASES`. */
export type AddCase = (title: string, body: CaseBody) => void;

const IDENTITY = {
  name: 'Ikaro contract test',
  email: 'contato@example.com',
  taxId: '11222333000181',
  countryCode: 'BR',
  address: {
    street: 'Rua Teste',
    number: '100',
    complement: 'Sala 1',
    neighborhood: 'Centro',
    city: 'São Paulo',
    state: 'SP',
    postalCode: '01310100',
  },
};
const METHODS: readonly PaymentMethod[] = ['PIX', 'BOLETO', 'CARD'];
const BRAZIL_ZONE = 'America/Sao_Paulo';
// One run's references never meet an earlier run's: the sandbox keeps every charge it was ever given,
// and a weekly run that reused `contract-charge-1` would be handed the previous run's (paid) charge back.
const RUN_ID = Date.now().toString(36);
// The sandbox is shared with staging, so a customer the contract creates is recognisable by its
// `externalReference` prefix (a clean-up filter) and, like the charges, is new for every run.
const customerReference = (name: string): string => `contract-customer-${RUN_ID}-${name}`;
const TENANT_ID = customerReference('main');
const OTHER_TENANT_ID = customerReference('other');
const NO_TAX_ID_TENANT_ID = customerReference('no-tax-id');
const RENAMED_TENANT_ID = customerReference('renamed');
const ALPHANUMERIC_TENANT_ID = customerReference('alphanumeric');
// The alphanumeric CNPJ Receita Federal issues from July 2026 (docs/ASAAS_PROVIDER.md G17).
const ALPHANUMERIC_TAX_ID = '12ABC34501DE35';

let referenceCounter = 0;

/** A Brazilian calendar day relative to the harness clock: a provider refuses a due date in the past, so a fixed date would start failing on the day it passes. */
function dueDateIn(harness: BillingProviderContractHarness, days: number): string {
  return addDaysUTC(todayInTimezone(BRAZIL_ZONE, harness.now()), days);
}

function chargeInput(
  harness: BillingProviderContractHarness,
  providerCustomerId: string,
  overrides: Partial<CreateProviderChargeInput> = {},
): CreateProviderChargeInput {
  referenceCounter += 1;
  return {
    merchantProfileKey: harness.merchantProfileKey,
    providerCustomerId,
    dueDate: dueDateIn(harness, 30),
    lines: [{ description: 'Hotsite', amountMinor: 4900 }],
    currency: 'BRL',
    taxBehavior: 'INCLUSIVE',
    customerLocation: { countryCode: 'BR' },
    description: 'Assinatura Ikaro',
    externalReference: `contract-charge-${RUN_ID}-${referenceCounter}`,
    // A real hosted-page return: Asaas refuses it until a site is registered on the account (A25), and
    // the adapter must create the charge anyway.
    returnUrl: 'https://app.example.com/dashboard/billing?payment=return&charge=contract',
    ...overrides,
  };
}

async function customerOf(harness: BillingProviderContractHarness): Promise<string> {
  const { providerCustomerId } = await harness.provider.ensureCustomer(TENANT_ID, IDENTITY, null);
  return providerCustomerId;
}

async function newCharge(
  harness: BillingProviderContractHarness,
): Promise<{ providerChargeId: string; providerCustomerId: string }> {
  const providerCustomerId = await customerOf(harness);
  const created = await harness.provider.createCharge(chargeInput(harness, providerCustomerId));
  return { providerChargeId: created.providerChargeId, providerCustomerId };
}

function scenario<K extends keyof ContractScenarios>(
  harness: BillingProviderContractHarness,
  name: K,
): ContractScenarios[K] {
  const found = harness.scenarios[name];
  if (!found) throw new Error(`The harness does not provide the "${name}" scenario`);
  return found;
}

function parse(
  harness: BillingProviderContractHarness,
  deliveries: readonly ContractDelivery[],
): NormalizedProviderEvent[] {
  return deliveries.map((delivery) =>
    harness.provider.parseWebhook(delivery.body, delivery.headers),
  );
}

async function drainEvents(
  harness: BillingProviderContractHarness,
  misbehaviour?: DeliveryMisbehaviour,
): Promise<NormalizedProviderEvent[]> {
  const deliveries = await scenario(harness, 'drain')(misbehaviour);
  return parse(harness, deliveries).filter((event) => event.type !== 'Ignored');
}

function registerCustomerCases(create: CreateHarness, add: AddCase): void {
  add('creates a customer once per tenant', async () => {
    const { provider } = await create();

    const first = await provider.ensureCustomer(TENANT_ID, IDENTITY, null);
    const again = await provider.ensureCustomer(TENANT_ID, IDENTITY, null);
    const other = await provider.ensureCustomer(OTHER_TENANT_ID, IDENTITY, null);

    expect(again.providerCustomerId).toBe(first.providerCustomerId);
    expect(other.providerCustomerId).not.toBe(first.providerCustomerId);
  });

  add('creates a customer and a charge for an alphanumeric CNPJ', async () => {
    const harness = await create();
    const identity = { ...IDENTITY, taxId: ALPHANUMERIC_TAX_ID };

    const { providerCustomerId } = await harness.provider.ensureCustomer(
      ALPHANUMERIC_TENANT_ID,
      identity,
      null,
    );
    const created = await harness.provider.createCharge(chargeInput(harness, providerCustomerId));

    expect(created.paymentUrl).toMatch(/^https?:\/\//);
    expect((await harness.provider.fetchChargeStatus(created.providerChargeId)).state).toBe(
      'PENDING',
    );
  });

  add('updates the customer when the identity changes and finds it by the stored id', async () => {
    const harness = await create();
    const first = await harness.provider.ensureCustomer(RENAMED_TENANT_ID, IDENTITY, null);
    const renamedTo = `${IDENTITY.name} renamed ${RUN_ID}`;

    const renamed = await harness.provider.ensureCustomer(
      RENAMED_TENANT_ID,
      { ...IDENTITY, name: renamedTo },
      first.providerCustomerId,
    );

    expect(renamed.providerCustomerId).toBe(first.providerCustomerId);
    // Read back from the provider: the same id alone would also come back from an adapter that never updated.
    expect(await scenario(harness, 'customerName')(first.providerCustomerId)).toBe(renamedTo);
  });
}

function registerChargeCases(create: CreateHarness, add: AddCase): void {
  add('creates a charge with a hosted payment link', async () => {
    const harness = await create();
    const providerCustomerId = await customerOf(harness);

    const created = await harness.provider.createCharge(chargeInput(harness, providerCustomerId));

    expect(created.paymentUrl).toMatch(/^https?:\/\//);
    // Neither provider documents an expiry for the hosted link: both answer `null`, never an invented instant.
    expect(created.expiresAt).toBeNull();
    expect(created.totalMinor).toBe(4900);
    expect(created.tax.totalTaxMinor).toBe(0);
    const status = await harness.provider.fetchChargeStatus(created.providerChargeId);
    expect(status).toMatchObject({
      state: 'PENDING',
      paidAt: null,
      receiptUrl: null,
      amountMinor: 4900,
      disputeOpen: false,
      // The provider echoes the reference the charge was created with: the binding is authoritative.
      externalReference: expect.stringMatching(/^contract-charge-/),
    });
  });

  add('returns the same charge when created twice with one external reference', async () => {
    const harness = await create();
    const input = chargeInput(harness, await customerOf(harness));

    const first = await harness.provider.createCharge(input);
    const again = await harness.provider.createCharge(input);

    expect(again.providerChargeId).toBe(first.providerChargeId);
  });

  add('rejects a charge for a customer location that is not valid', async () => {
    const harness = await create();

    const attempt = harness.provider.createCharge(
      chargeInput(harness, await customerOf(harness), { customerLocation: { countryCode: '' } }),
    );

    await expect(attempt).rejects.toMatchObject({ reason: 'INVALID_LOCATION' });
  });

  add('rejects a new charge due before today and accepts one due today', async () => {
    const harness = await create();
    const providerCustomerId = await customerOf(harness);

    const yesterday = harness.provider.createCharge(
      chargeInput(harness, providerCustomerId, { dueDate: dueDateIn(harness, -1) }),
    );
    const today = harness.provider.createCharge(
      chargeInput(harness, providerCustomerId, { dueDate: dueDateIn(harness, 0) }),
    );

    await expect(yesterday).rejects.toMatchObject({ reason: 'INVALID_DUE_DATE' });
    await expect(today).resolves.toBeDefined();
  });

  add('rejects an external reference longer than 100 characters', async () => {
    const harness = await create();

    const attempt = harness.provider.createCharge(
      chargeInput(harness, await customerOf(harness), { externalReference: 'r'.repeat(101) }),
    );

    await expect(attempt).rejects.toMatchObject({ reason: 'INVALID_REFERENCE' });
  });

  add('rejects a charge for a customer that has no tax id', async () => {
    const harness = await create();
    const { providerCustomerId } = await harness.provider.ensureCustomer(
      NO_TAX_ID_TENANT_ID,
      { ...IDENTITY, taxId: null },
      null,
    );

    const attempt = harness.provider.createCharge(chargeInput(harness, providerCustomerId));

    await expect(attempt).rejects.toMatchObject({ reason: 'TAX_ID_REQUIRED' });
  });

  add('regenerates the payment link', async () => {
    const harness = await create();
    const { providerChargeId } = await newCharge(harness);

    const link = await harness.provider.regeneratePaymentLink(providerChargeId);

    expect(link.paymentUrl).toMatch(/^https?:\/\//);
    expect(link.expiresAt).toBeNull();
  });

  add('cancels a pending charge, and cancelling again does not fail', async () => {
    const harness = await create();
    const { providerChargeId } = await newCharge(harness);

    await harness.provider.cancelCharge(providerChargeId);
    await harness.provider.cancelCharge(providerChargeId);

    expect((await harness.provider.fetchChargeStatus(providerChargeId)).state).toBe('CANCELED');
  });

  // TD64: finding the invoice of a charge whose creation answer was lost.
  add(
    'finds a charge by its external reference, with its status, and finds none for an unknown one',
    async () => {
      const harness = await create();
      const input = chargeInput(harness, await customerOf(harness));
      const created = await harness.provider.createCharge(input);

      const found = await harness.provider.findChargeByReference(input.externalReference);

      expect(found.map((charge) => charge.providerChargeId)).toEqual([created.providerChargeId]);
      expect(found[0].state).toBe('PENDING');
      expect(found[0].externalReference).toBe(input.externalReference);
      await expect(
        harness.provider.findChargeByReference(`contract-never-created-${RUN_ID}`),
      ).resolves.toEqual([]);
    },
  );

  add(
    'creates a charge with a return URL whether the provider accepts the callback or refuses it',
    async () => {
      const harness = await create();
      const providerCustomerId = await customerOf(harness);
      const returnUrl =
        'https://app.example.com/dashboard/billing?payment=return&charge=return-url';

      const created = await harness.provider.createCharge(
        chargeInput(harness, providerCustomerId, { returnUrl }),
      );

      expect(created.paymentUrl).toMatch(/^https?:\/\//);
      expect((await harness.provider.fetchChargeStatus(created.providerChargeId)).state).toBe(
        'PENDING',
      );
      // The outcome is recorded in the run log: Asaas refuses the callback until a site is registered
      // on the account (A25) and takes it once one is. Either way the charge is created; a callback
      // that was never sent is the regression.
      const outcome = scenario(harness, 'returnUrlOutcome')();
      process.stdout.write(`contract: return URL ${outcome}\n`);
      expect(['ACCEPTED', 'REFUSED']).toContain(outcome);
    },
  );

  add(
    'refuses to cancel a charge whose payment is still clearing with ChargeAlreadyPaidError',
    async () => {
      const harness = await create();
      const { providerChargeId } = await newCharge(harness);
      await scenario(harness, 'payInClearing')(providerChargeId);

      await expect(harness.provider.cancelCharge(providerChargeId)).rejects.toBeInstanceOf(
        ChargeAlreadyPaidError,
      );
      expect((await harness.provider.fetchChargeStatus(providerChargeId)).state).toBe('PAID');
    },
  );

  add('refuses to cancel a paid charge with ChargeAlreadyPaidError', async () => {
    const harness = await create();
    const { providerChargeId } = await newCharge(harness);
    await scenario(harness, 'pay')(providerChargeId, 'PIX');

    await expect(harness.provider.cancelCharge(providerChargeId)).rejects.toBeInstanceOf(
      ChargeAlreadyPaidError,
    );
  });
}

function registerWebhookCases(create: CreateHarness, add: AddCase): void {
  add('reads an unknown body as an invalid webhook', async () => {
    const { provider } = await create();

    expect(() => provider.parseWebhook('not json', {})).toThrow(InvalidProviderWebhookError);
  });

  add('normalises an event type it does not handle to Ignored', async () => {
    const harness = await create();

    const event = harness.provider.parseWebhook(scenario(harness, 'unknownEventBody')(), {});

    expect(event.type).toBe('Ignored');
  });

  add('normalises the same webhook body to the same event every time', async () => {
    const harness = await create();
    const { providerChargeId } = await newCharge(harness);
    await scenario(harness, 'pay')(providerChargeId, 'PIX');
    const [delivery] = (await scenario(harness, 'drain')()).slice(-1);

    const first = harness.provider.parseWebhook(delivery.body, delivery.headers);
    const again = harness.provider.parseWebhook(delivery.body, delivery.headers);

    expect(again).toEqual(first);
    expect(first.type).toBe('PaymentConfirmed');
  });
}

function registerPaymentCases(create: CreateHarness, add: AddCase): void {
  for (const method of METHODS) {
    add(`records a ${method} payment as paid with its method and receipt`, async () => {
      const harness = await create();
      const { providerChargeId } = await newCharge(harness);

      await scenario(harness, 'pay')(providerChargeId, method);

      const status = await harness.provider.fetchChargeStatus(providerChargeId);
      expect(status).toMatchObject({ state: 'PAID', paymentMethod: method });
      // Asaas reports a payment date, not an instant: `paidAt` is an instant or `null`, never a wrong one.
      expect(status.paidAt === null || status.paidAt instanceof Date).toBe(true);
      expect(status.receiptUrl).toMatch(/^https?:\/\//);
    });
  }
}

function registerSequenceCases(create: CreateHarness, add: AddCase): void {
  add('emits only RECEIVED for a Pix payment', async () => {
    const harness = await create();
    const { providerChargeId } = await newCharge(harness);
    await scenario(harness, 'pay')(providerChargeId, 'PIX');

    const events = await drainEvents(harness);

    expect(events.map((event) => event.type)).toEqual(['PaymentConfirmed']);
  });

  add(
    'emits CONFIRMED then RECEIVED for a boleto, both normalised as the paid signal',
    async () => {
      const harness = await create();
      const { providerChargeId } = await newCharge(harness);
      await scenario(harness, 'pay')(providerChargeId, 'BOLETO');

      const events = await drainEvents(harness);

      expect(events.map((event) => event.type)).toEqual(['PaymentConfirmed', 'PaymentConfirmed']);
      expect(new Set(events.map((event) => event.providerEventId)).size).toBe(2);
    },
  );

  add('emits CONFIRMED for a card now and RECEIVED only when it settles', async () => {
    const harness = await create();
    const { providerChargeId } = await newCharge(harness);
    await scenario(harness, 'pay')(providerChargeId, 'CARD');
    const atPayment = await drainEvents(harness);

    await scenario(harness, 'settleCard')(providerChargeId);
    const atSettlement = await drainEvents(harness);

    expect(atPayment.map((event) => event.type)).toEqual(['PaymentConfirmed']);
    expect(atSettlement.map((event) => event.type)).toEqual(['PaymentConfirmed']);
  });
}

function registerLifecycleCases(create: CreateHarness, add: AddCase): void {
  add('marks an unpaid charge overdue', async () => {
    const harness = await create();
    const { providerChargeId } = await newCharge(harness);

    await scenario(harness, 'overdue')(providerChargeId);

    expect((await harness.provider.fetchChargeStatus(providerChargeId)).state).toBe('OVERDUE');
    expect((await drainEvents(harness)).map((event) => event.type)).toEqual(['PaymentOverdue']);
  });

  const refunds = [
    ['FULL', 'REFUNDED', 'PaymentRefunded'],
    ['PARTIAL', 'PARTIALLY_REFUNDED', 'PaymentPartiallyRefunded'],
  ] as const;
  add('delivers a partial refund as PaymentPartiallyRefunded', async () => {
    const harness = await create();
    const { providerChargeId } = await newCharge(harness);
    await scenario(harness, 'pay')(providerChargeId, 'CARD');
    await drainEvents(harness);

    await scenario(harness, 'refund')(providerChargeId, 'PARTIAL');

    expect((await drainEvents(harness)).map((event) => event.type)).toEqual([
      'PaymentPartiallyRefunded',
    ]);
  });

  for (const [kind, state, eventType] of refunds) {
    add(`refunds a paid charge (${kind})`, async () => {
      const harness = await create();
      const { providerChargeId } = await newCharge(harness);
      await scenario(harness, 'pay')(providerChargeId, 'CARD');
      await drainEvents(harness);

      await scenario(harness, 'refund')(providerChargeId, kind);

      expect((await harness.provider.fetchChargeStatus(providerChargeId)).state).toBe(state);
      expect((await drainEvents(harness)).map((event) => event.type)).toEqual([eventType]);
    });
  }

  add('reports an opened dispute as an observation, never a chargeback', async () => {
    const harness = await create();
    const { providerChargeId } = await newCharge(harness);
    await scenario(harness, 'pay')(providerChargeId, 'CARD');
    await drainEvents(harness);

    await scenario(harness, 'openDispute')(providerChargeId);

    expect(await harness.provider.fetchChargeStatus(providerChargeId)).toMatchObject({
      state: 'PAID',
      disputeOpen: true,
    });
    expect((await drainEvents(harness)).map((event) => event.type)).toEqual([
      'PaymentDisputeOpened',
    ]);
  });

  add(
    'reports a lost dispute as a chargeback (fake only until the Asaas event is verified)',
    async () => {
      const harness = await create();
      const { providerChargeId } = await newCharge(harness);
      await scenario(harness, 'pay')(providerChargeId, 'CARD');
      await drainEvents(harness);

      await scenario(harness, 'chargeback')(providerChargeId);

      expect(await harness.provider.fetchChargeStatus(providerChargeId)).toMatchObject({
        state: 'CHARGEBACK',
        disputeOpen: false,
      });
      expect((await drainEvents(harness)).map((event) => event.type)).toEqual([
        'PaymentChargeback',
      ]);
    },
  );
}

function registerDeliveryCases(create: CreateHarness, add: AddCase): void {
  add('delivers a duplicate with the same event id', async () => {
    const harness = await create();
    const { providerChargeId } = await newCharge(harness);
    await scenario(harness, 'pay')(providerChargeId, 'PIX');

    const events = await drainEvents(harness, { duplicate: true });

    expect(events).toHaveLength(2);
    expect(events[1]).toEqual(events[0]);
  });

  add('delivers out of order and every webhook still reads', async () => {
    const harness = await create();
    const { providerChargeId } = await newCharge(harness);
    await scenario(harness, 'pay')(providerChargeId, 'BOLETO');
    await scenario(harness, 'refund')(providerChargeId, 'FULL');

    const events = await drainEvents(harness, { reverse: true });

    expect(events.map((event) => event.type)).toEqual([
      'PaymentRefunded',
      'PaymentConfirmed',
      'PaymentConfirmed',
    ]);
  });

  add('holds a delivery back by the requested delay', async () => {
    const harness = await create();
    await newCharge(harness);

    const deliveries = await scenario(harness, 'drain')({ delayMs: 5000 });

    expect(deliveries.length).toBeGreaterThan(0);
    expect(deliveries.every((delivery) => delivery.delayMs === 5000)).toBe(true);
  });

  for (const reason of ['UNAVAILABLE', 'LINK_EXPIRED'] as const) {
    add(`fails the next call once with ${reason}`, async () => {
      const harness = await create();
      const { providerChargeId } = await newCharge(harness);
      scenario(harness, 'failNextCall')(reason);

      await expect(harness.provider.regeneratePaymentLink(providerChargeId)).rejects.toThrow(
        ProviderRequestError,
      );
      await expect(harness.provider.regeneratePaymentLink(providerChargeId)).resolves.toBeDefined();
    });
  }
}

function registerHealthAndAutoBillingCases(create: CreateHarness, add: AddCase): void {
  add('reads the webhook queue health and leaves a healthy queue alone', async () => {
    const { provider, merchantProfileKey } = await create();

    expect((await provider.readAccountHealth(merchantProfileKey)).queuePaused).toBe(false);
    await provider.reenableWebhookQueue(merchantProfileKey);

    expect((await provider.readAccountHealth(merchantProfileKey)).queuePaused).toBe(false);
  });

  add('reports a paused webhook queue and recovers it', async () => {
    const harness = await create();
    expect(await harness.provider.readAccountHealth(harness.merchantProfileKey)).toEqual({
      webhookStatus: 'OK',
      queuePaused: false,
    });

    scenario(harness, 'pauseWebhookQueue')();
    expect(await harness.provider.readAccountHealth(harness.merchantProfileKey)).toEqual({
      webhookStatus: 'PAUSED',
      queuePaused: true,
    });

    await harness.provider.reenableWebhookQueue(harness.merchantProfileKey);
    expect(
      (await harness.provider.readAccountHealth(harness.merchantProfileKey)).webhookStatus,
    ).toBe('OK');
  });

  add('starts and revokes automatic billing', async () => {
    const harness = await create();
    const providerCustomerId = await customerOf(harness);

    const started = await harness.provider.startAutoBilling(providerCustomerId, 'PIX_AUTOMATICO');

    expect(started.authorizationUrl).toMatch(/^https?:\/\//);
    await expect(harness.provider.revokeAutoBilling(providerCustomerId)).resolves.toBeUndefined();
  });
}

/**
 * Declares every case of the suite, by title, through `add`. It carries no capability or mode
 * switch: which cases a run plays is `casesRunOn`'s decision, made from the rows of `CONTRACT_CASES`,
 * so the audit can enumerate the whole suite without playing any of it.
 */
export function registerContractCases(create: CreateHarness, add: AddCase): void {
  registerCustomerCases(create, add);
  registerChargeCases(create, add);
  registerWebhookCases(create, add);
  registerPaymentCases(create, add);
  registerSequenceCases(create, add);
  registerLifecycleCases(create, add);
  registerDeliveryCases(create, add);
  registerHealthAndAutoBillingCases(create, add);
}

function runsOn(
  row: ContractCaseRow,
  capabilities: ContractCapabilities,
  mode: ContractMode,
): boolean {
  const capable = row.requires === undefined || capabilities[row.requires];
  return capable && (mode === 'FAKE' || row.tag !== 'FAKE_ONLY');
}

/** The titles a run plays: what the sandbox runner and the audit both ask. */
export function casesRunOn(capabilities: ContractCapabilities, mode: ContractMode): string[] {
  return CONTRACT_CASES.filter((row) => runsOn(row, capabilities, mode)).map((row) => row.title);
}

/**
 * The provider-agnostic behaviour of `BillingProviderPort`. It runs against the fake on every PR
 * and against the Asaas sandbox weekly; a case only the fake can produce is a `FAKE_ONLY` row, and a
 * case needing a capability the runner leaves off is skipped by its row, never by a code branch. A
 * change to the port changes this suite first.
 */
export function runBillingProviderContract(
  name: string,
  create: CreateHarness,
  capabilities: ContractCapabilities,
  mode: ContractMode = 'FAKE',
): void {
  describe(`BillingProviderPort contract: ${name}`, () => {
    registerContractCases(create, (title, body) => {
      if (runsOn(contractCaseRow(title), capabilities, mode)) it(title, body);
    });
  });
}
