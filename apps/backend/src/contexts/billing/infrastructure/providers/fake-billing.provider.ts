import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { CLOCK, type IClock } from '../../../../shared/ports/clock.port';
import type {
  BillingProviderPort,
  CreateProviderChargeInput,
  CreatedProviderCharge,
  ProviderCustomerIdentity,
  ProviderPaymentCharge,
  ProviderPaymentLink,
  WebhookHeaders,
} from '../../application/ports/billing-provider.port';
import {
  ChargeAlreadyPaidError,
  ProviderNotSupportedError,
  ProviderRequestError,
} from '../../domain/errors/billing-provider.errors';
import type {
  AutoBillingMode,
  NormalizedChargeStatus,
  NormalizedProviderEvent,
  ProviderAccountHealth,
} from '../../domain/provider-events';
import { BR_FAKE_FLAVOUR, FAKE_FLAVOUR, type FakeFlavour } from './fake-billing.flavour';
import { FakeBillingScenarios } from './fake-billing-scenarios';
import { receiptUrlOf, type FakeCharge } from './fake-billing.types';

const FAKE_PAYMENT_URL_BASE = 'https://fake-billing.invalid/i';
const PAID_STATES: ReadonlySet<FakeCharge['state']> = new Set(['PAID', 'PARTIALLY_REFUNDED']);

/**
 * The in-process provider behind `BRL_FAKE` and `USD_FAKE`. It is a real adapter, not a `jest.fn()`
 * stub, and as strict as the provider it stands in for: its `FakeFlavour` says which rules, webhooks
 * and operations that is (Asaas by default: the R$ 5 minimum, one paid signal per method; the USD
 * flavour: Stripe's invoice events, a required billing email). The state machine is the same for
 * both. Charges live in memory per process, one instance per flavour, never shared. Webhooks are
 * queued by the port calls and the `simulate*` controls, then handed out by `drainDeliveries`.
 */
@Injectable()
export class FakeBillingProvider extends FakeBillingScenarios implements BillingProviderPort {
  private readonly customerByTenant = new Map<string, string>();
  private readonly identityByCustomer = new Map<string, ProviderCustomerIdentity>();
  private readonly autoBillingCustomers = new Set<string>();
  /** How many times `cancelCharge` was called, failed or not: the purge step's "exactly N passes". */
  cancelCalls = 0;

  constructor(
    @Inject(CLOCK) clock: IClock,
    @Optional() @Inject(FAKE_FLAVOUR) flavour: FakeFlavour = BR_FAKE_FLAVOUR,
  ) {
    super(clock, flavour);
  }

  /** Creates the provider customer, or updates the identity of the one this tenant already has. */
  async ensureCustomer(
    tenantId: string,
    identity: ProviderCustomerIdentity,
    knownProviderCustomerId: string | null,
  ): Promise<{ providerCustomerId: string }> {
    this.consumeFailure();
    this.flavour.assertCustomer(identity);
    // A customer the account already stores is updated by id, as the Asaas adapter does; an id this
    // process never issued (a restart) falls back to the tenant's own customer.
    const known =
      knownProviderCustomerId !== null && this.identityByCustomer.has(knownProviderCustomerId)
        ? knownProviderCustomerId
        : null;
    const providerCustomerId = known ?? this.customerByTenant.get(tenantId) ?? this.newId('cus');
    this.customerByTenant.set(tenantId, providerCustomerId);
    this.identityByCustomer.set(providerCustomerId, identity);
    return { providerCustomerId };
  }

  /** What the fake holds as the customer's name: the read-back the contract suite compares an update with. */
  customerNameOf(providerCustomerId: string): string {
    return this.identityOf(providerCustomerId).name;
  }

  /** The whole identity the fake holds for a customer (its tax id type, our account id, the email): the contract's read-back. */
  customerIdentityOf(providerCustomerId: string): ProviderCustomerIdentity {
    return this.identityOf(providerCustomerId);
  }

  async createCharge(input: CreateProviderChargeInput): Promise<CreatedProviderCharge> {
    this.consumeFailure();
    this.assertCustomer(input.providerCustomerId);
    const charge = this.findByReference(input.externalReference) ?? this.insertNewCharge(input);
    return {
      ...this.linkOf(charge),
      providerChargeId: charge.id,
      totalMinor: charge.amountMinor,
      tax: { totalTaxMinor: 0, lines: [] },
    };
  }

  async regeneratePaymentLink(providerChargeId: string): Promise<ProviderPaymentLink> {
    this.consumeFailure();
    return this.linkOf(this.chargeOrThrow(providerChargeId));
  }

  async cancelCharge(providerChargeId: string): Promise<void> {
    this.cancelCalls += 1;
    this.consumeFailure();
    const charge = this.chargeOrThrow(providerChargeId);
    if (charge.state === 'CANCELED') return;
    // Only a charge that is paid (even partly refunded) is "the payment" a caller must honour. A
    // refunded or charged-back one is refused too, but it must never read as a payment.
    if (PAID_STATES.has(charge.state)) throw new ChargeAlreadyPaidError(providerChargeId);
    if (charge.state !== 'PENDING' && charge.state !== 'OVERDUE') {
      throw new ProviderRequestError('NOT_CANCELLABLE');
    }
    charge.state = 'CANCELED';
    this.enqueue({ kind: 'CANCELED' }, charge);
  }

  async startAutoBilling(
    providerCustomerId: string,
    mode: AutoBillingMode,
  ): Promise<{ authorizationUrl: string }> {
    this.consumeFailure();
    this.assertAutoBilling();
    this.assertCustomer(providerCustomerId);
    this.autoBillingCustomers.add(providerCustomerId);
    return { authorizationUrl: `${FAKE_PAYMENT_URL_BASE}/auto/${providerCustomerId}?mode=${mode}` };
  }

  async revokeAutoBilling(providerCustomerId: string): Promise<void> {
    this.consumeFailure();
    this.assertAutoBilling();
    this.assertCustomer(providerCustomerId);
    this.autoBillingCustomers.delete(providerCustomerId);
  }

  async fetchChargeStatus(providerChargeId: string): Promise<NormalizedChargeStatus> {
    this.consumeFailure();
    return this.statusOf(this.chargeOrThrow(providerChargeId));
  }

  private statusOf(charge: FakeCharge): NormalizedChargeStatus {
    return {
      providerChargeId: charge.id,
      state: charge.state,
      paymentMethod: charge.paymentMethod,
      paidAt: charge.paidAt,
      receiptUrl: receiptUrlOf(charge),
      amountMinor: charge.amountMinor,
      disputeOpen: charge.disputeOpen,
      externalReference: charge.externalReference,
    };
  }

  // The customer id is the port's lookup hint; the fake, like Asaas, matches the reference alone.
  async findChargeByReference(
    externalReference: string,
    _providerCustomerId: string,
  ): Promise<NormalizedChargeStatus[]> {
    this.consumeFailure();
    return [...this.charges.values()]
      .filter((charge) => charge.externalReference === externalReference)
      .map((charge) => this.statusOf(charge));
  }

  async findChargeByPayment(providerPaymentId: string): Promise<ProviderPaymentCharge | null> {
    this.consumeFailure();
    if (!this.flavour.eventsNamePayment) {
      throw new ProviderNotSupportedError(`${this.flavour.merchantProfileKey} payment lookup`);
    }
    const charge = [...this.charges.values()].find(
      (candidate) => candidate.paymentId === providerPaymentId,
    );
    if (charge === undefined) return null;
    return {
      providerChargeId: charge.id,
      chargeReference: charge.externalReference,
      providerCustomerId: charge.customerId,
    };
  }

  async readAccountHealth(_merchantProfileKey: string): Promise<ProviderAccountHealth> {
    this.consumeFailure();
    const queuePaused = this.isQueuePaused();
    return { webhookStatus: queuePaused ? 'PAUSED' : 'OK', queuePaused };
  }

  async reenableWebhookQueue(_merchantProfileKey: string): Promise<void> {
    this.consumeFailure();
    this.resumeQueue();
  }

  parseWebhook(rawBody: string, _headers: WebhookHeaders): NormalizedProviderEvent {
    return this.flavour.normalize(rawBody);
  }

  hasAutoBilling(providerCustomerId: string): boolean {
    return this.autoBillingCustomers.has(providerCustomerId);
  }

  // ---- internals ----

  // Random, not a counter: a restarted process must never reissue an id an earlier run already
  // persisted for another tenant (the provider ids are unique across the Billing tables).
  private newId(prefix: string): string {
    return `${prefix}_fake_${randomUUID().replaceAll('-', '').slice(0, 20)}`;
  }

  private assertAutoBilling(): void {
    if (!this.flavour.supportsAutoBilling) {
      throw new ProviderNotSupportedError(`${this.flavour.merchantProfileKey} automatic billing`);
    }
  }

  private identityOf(providerCustomerId: string): ProviderCustomerIdentity {
    const identity = this.identityByCustomer.get(providerCustomerId);
    if (identity === undefined) throw new ProviderRequestError('NOT_FOUND');
    return identity;
  }

  private linkOf(charge: FakeCharge): ProviderPaymentLink {
    return {
      paymentUrl: charge.paymentUrl,
      // Asaas documents no expiry for its hosted invoice, so the fake has none either: the contract asserts both agree.
      expiresAt: null,
    };
  }

  private findByReference(externalReference: string): FakeCharge | undefined {
    return [...this.charges.values()].find(
      (charge) => charge.externalReference === externalReference,
    );
  }

  private assertCustomer(providerCustomerId: string): void {
    if (!this.identityByCustomer.has(providerCustomerId)) {
      throw new ProviderRequestError('NOT_FOUND');
    }
  }

  private insertNewCharge(input: CreateProviderChargeInput): FakeCharge {
    this.flavour.assertNewCharge(
      input,
      this.identityByCustomer.get(input.providerCustomerId),
      this.clock.now(),
    );
    const charge = this.buildCharge({
      customerId: input.providerCustomerId,
      externalReference: input.externalReference,
      amountMinor: input.lines.reduce((sum, line) => sum + line.amountMinor, 0),
      dueDate: input.dueDate,
    });
    this.enqueue({ kind: 'CREATED' }, charge);
    return charge;
  }

  /**
   * A second charge under the same reference, as when two creation attempts with different
   * idempotency keys both landed at the provider (the TD64 case): the reference lookup then answers
   * with both, and the port's own create stays idempotent.
   */
  simulateDuplicateCharge(providerChargeId: string): void {
    const original = this.chargeOrThrow(providerChargeId);
    const duplicate = this.buildCharge({
      customerId: original.customerId,
      externalReference: original.externalReference,
      amountMinor: original.amountMinor,
      dueDate: original.dueDate,
    });
    this.enqueue({ kind: 'CREATED' }, duplicate);
  }

  private buildCharge(
    fields: Pick<FakeCharge, 'customerId' | 'externalReference' | 'amountMinor' | 'dueDate'>,
  ): FakeCharge {
    // A Stripe invoice (`in_`) and its PaymentIntent (`pi_`) are two ids; an Asaas payment is both.
    const id = this.newId(this.flavour.eventsNamePayment ? 'in' : 'pay');
    const charge: FakeCharge = {
      id,
      paymentId: this.flavour.eventsNamePayment ? this.newId('pi') : id,
      ...fields,
      paymentUrl: `${FAKE_PAYMENT_URL_BASE}/${id.replace(/^(pay|in)_/, '')}`,
      state: 'PENDING',
      paymentMethod: null,
      paidAt: null,
      disputeOpen: false,
      refundedMinor: 0,
    };
    this.charges.set(id, charge);
    return charge;
  }
}
