import type {
  BillingProviderPort,
  CreateProviderChargeInput,
  CreatedProviderCharge,
  ProviderCustomerIdentity,
  ProviderPaymentLink,
  WebhookHeaders,
} from '../../application/ports/billing-provider.port';
import {
  ChargeAlreadyPaidError,
  ProviderNotSupportedError,
  ProviderRequestError,
  type ProviderRequestFailure,
} from '../../domain/errors/billing-provider.errors';
import type {
  AutoBillingMode,
  NormalizedChargeStatus,
  NormalizedProviderEvent,
  ProviderAccountHealth,
} from '../../domain/provider-events';
import { normalizeAsaasWebhook } from './asaas-event-normalizer';
import type { AsaasHttpClient, AsaasResponse } from './asaas-http.client';
import {
  chargeStatusOf,
  customerBodyOf,
  customerIsCurrent,
  firstApiError,
  idOf,
  idempotencyKeyOf,
  invoiceUrlOf,
  isDeleted,
  isRecord,
  listOf,
  minorToDecimal,
  oldestFirst,
  decimalToMinor,
  type JsonRecord,
} from './asaas-payload.mapper';

const PAGE_SIZE = 100;
// A reference matches a handful of payments at most; the cap only bounds a runaway answer.
const MAX_PAGES = 20;
const DESCRIPTION_MAX = 500;

// Asaas's 4xx codes that name a field of the charge or the customer (docs/ASAAS_PROVIDER.md § 1, § 2).
const FAILURE_BY_CODE: Readonly<Record<string, ProviderRequestFailure>> = {
  invalid_dueDate: 'INVALID_DUE_DATE',
  invalid_externalReference: 'INVALID_REFERENCE',
  invalid_value: 'INVALID_AMOUNT',
  invalid_customer: 'NOT_FOUND',
  invalid_cpfCnpj: 'TAX_ID_REQUIRED',
  invalid_postalCode: 'INVALID_LOCATION',
};

/**
 * `BillingProviderPort` over the Asaas REST API (BRL). One class serves both profiles: the sandbox
 * and the live key differ only by the base URL and the key the `AsaasHttpClient` carries, and the
 * registry's guard keeps each profile in its own environment. Nothing here touches the database or
 * a tenant's data beyond the customer's `externalReference` (our tenant id).
 *
 * Asaas enforces no unique `externalReference` and honours an `Idempotency-Key` only on
 * `POST /payments` (docs/ASAAS_PROVIDER.md A23), so a retry never creates a second charge (the
 * charge id is the key; a 409 is "already received" and ends in a lookup) and a customer is looked
 * up before it is created. Every method that crosses the network is registered in
 * `externalSideEffectPorts`: none may run inside `txManager.run()`.
 */
export class AsaasBillingProvider implements BillingProviderPort {
  constructor(private readonly http: AsaasHttpClient) {}

  // ---- customers ----

  async ensureCustomer(
    tenantId: string,
    identity: ProviderCustomerIdentity,
    knownProviderCustomerId: string | null,
  ): Promise<{ providerCustomerId: string }> {
    // Asaas serves Brazil only; a customer elsewhere is a configuration error, caught before the call.
    if (identity.countryCode !== 'BR') throw new ProviderRequestError('INVALID_LOCATION');
    const body = customerBodyOf(tenantId, identity);
    const existing = await this.findCustomer(tenantId, knownProviderCustomerId);
    if (existing !== null) return { providerCustomerId: await this.syncCustomer(existing, body) };
    return { providerCustomerId: await this.createCustomer(tenantId, body) };
  }

  // The stored id when there is one (an update by id never looks one up, so two charges of one tenant
  // cannot each create a customer); the lookup by our tenant id only when none is stored.
  private async findCustomer(
    tenantId: string,
    knownProviderCustomerId: string | null,
  ): Promise<JsonRecord | null> {
    if (knownProviderCustomerId !== null) {
      const known = await this.http.request('GET', `/customers/${knownProviderCustomerId}`);
      if (known.status === 200 && isRecord(known.body)) {
        // A customer deleted at Asaas is restored, never replaced: the account keeps its first customer for good.
        return known.body['deleted'] === true
          ? await this.restoreCustomer(knownProviderCustomerId)
          : known.body;
      }
      // The account is bound to this customer for good: a customer Asaas does not know (404) is
      // never replaced by another one found or created here, because the caller would refuse it and
      // the charge could never be created. It fails closed (NOT_FOUND) for an operator to look at.
      throw this.failureOf(known);
    }
    return (await this.customersByReference(tenantId))[0] ?? null;
  }

  private async restoreCustomer(providerCustomerId: string): Promise<JsonRecord> {
    const restored = await this.http.request('POST', `/customers/${providerCustomerId}/restore`);
    if (restored.status !== 200 || !isRecord(restored.body)) throw this.failureOf(restored);
    return restored.body;
  }

  // The oldest customer of the reference, so two racing first calls settle on the same one.
  private async customersByReference(tenantId: string): Promise<JsonRecord[]> {
    const response = await this.http.request('GET', '/customers', {
      query: { externalReference: tenantId, limit: 10 },
    });
    if (response.status !== 200) throw this.failureOf(response);
    return oldestFirst(
      listOf(response.body).items.filter(
        (customer) => customer['externalReference'] === tenantId && customer['deleted'] !== true,
      ),
    );
  }

  private async syncCustomer(existing: JsonRecord, body: JsonRecord): Promise<string> {
    const id = idOf(existing);
    if (customerIsCurrent(existing, body)) return id;
    const response = await this.http.request('PUT', `/customers/${id}`, { body });
    if (response.status !== 200) throw this.failureOf(response);
    return id;
  }

  // After a create the reference is read once more: if a concurrent call created one too, both
  // callers return the oldest and the other is an empty orphan (no charge is ever attached to it).
  private async createCustomer(tenantId: string, body: JsonRecord): Promise<string> {
    const response = await this.http.request('POST', '/customers', { body });
    if (response.status !== 200) throw this.failureOf(response);
    const created = idOf(response.body);
    const [oldest] = await this.customersByReference(tenantId);
    return oldest === undefined ? created : idOf(oldest);
  }

  // ---- charges ----

  async createCharge(input: CreateProviderChargeInput): Promise<CreatedProviderCharge> {
    if (input.currency !== 'BRL') throw new ProviderRequestError('INVALID_CURRENCY');
    if (input.customerLocation.countryCode !== 'BR') {
      throw new ProviderRequestError('INVALID_LOCATION');
    }
    const totalMinor = input.lines.reduce((sum, line) => sum + line.amountMinor, 0);
    if (!Number.isInteger(totalMinor) || totalMinor <= 0) {
      throw new ProviderRequestError('INVALID_AMOUNT');
    }
    const payment = await this.postCharge(input, totalMinor);
    return {
      providerChargeId: idOf(payment),
      paymentUrl: invoiceUrlOf(payment),
      expiresAt: null,
      totalMinor: decimalToMinor(isRecord(payment) ? payment['value'] : undefined),
      tax: { totalTaxMinor: 0, lines: [] },
    };
  }

  private chargeBody(input: CreateProviderChargeInput, totalMinor: number): JsonRecord {
    return {
      customer: input.providerCustomerId,
      // The payer picks Pix, boleto or card on the hosted invoice page.
      billingType: 'UNDEFINED',
      value: minorToDecimal(totalMinor),
      dueDate: input.dueDate,
      description: input.description.slice(0, DESCRIPTION_MAX),
      externalReference: input.externalReference,
      // The tenant owes the list price only (docs/ASAAS_PROVIDER.md A5): an account default must not add to it.
      interest: { value: 0 },
      fine: { value: 0 },
    };
  }

  // The returnUrl goes in as the hosted page's `callback`; Asaas refuses it with 400 `invalid_object`
  // until a site is registered on the account (A25, G16), in which case the charge is created without
  // it (the return is also detected by the web's own marker and polling).
  private async postCharge(input: CreateProviderChargeInput, totalMinor: number): Promise<unknown> {
    const base = this.chargeBody(input, totalMinor);
    const withCallback = { ...base, callback: { successUrl: input.returnUrl, autoRedirect: true } };
    const first = await this.postPayment(input, withCallback);
    if (first.status === 400 && firstApiError(first.body)?.code === 'invalid_object') {
      const second = await this.postPayment(input, base);
      return this.chargeFrom(second, input);
    }
    return this.chargeFrom(first, input);
  }

  private postPayment(input: CreateProviderChargeInput, body: JsonRecord): Promise<AsaasResponse> {
    return this.http.request('POST', '/payments', {
      body,
      headers: { 'Idempotency-Key': idempotencyKeyOf(input.externalReference) },
    });
  }

  private async chargeFrom(
    response: AsaasResponse,
    input: CreateProviderChargeInput,
  ): Promise<unknown> {
    if (response.status === 200) return response.body;
    // 409 with no body: the key was seen, so the charge exists; find it by the reference.
    if (response.status === 409) {
      const [existing] = oldestFirst(await this.paymentsByReference(input.externalReference));
      if (existing === undefined) throw new ProviderRequestError('UNAVAILABLE');
      return existing;
    }
    throw await this.chargeFailureOf(response, input.providerCustomerId);
  }

  async regeneratePaymentLink(providerChargeId: string): Promise<ProviderPaymentLink> {
    // Asaas has no regenerate call: the hosted invoice URL is stable, so the link is read again.
    return { paymentUrl: invoiceUrlOf(await this.readPayment(providerChargeId)), expiresAt: null };
  }

  async cancelCharge(providerChargeId: string): Promise<void> {
    const response = await this.http.request('DELETE', `/payments/${providerChargeId}`);
    if (response.status === 200) return;
    // Never decided from the Portuguese error text: the generic `invalid_action` is settled by a re-read.
    const payment = await this.readPayment(providerChargeId);
    if (isDeleted(payment)) return;
    if (chargeStatusOf(payment).state === 'PAID')
      throw new ChargeAlreadyPaidError(providerChargeId);
    throw new ProviderRequestError('NOT_CANCELLABLE');
  }

  async fetchChargeStatus(providerChargeId: string): Promise<NormalizedChargeStatus> {
    return chargeStatusOf(await this.readPayment(providerChargeId));
  }

  // Asaas filters by reference alone: the customer id is the port's lookup hint, which only a provider
  // that lists a customer's invoices needs.
  async findChargeByReference(
    externalReference: string,
    _providerCustomerId: string,
  ): Promise<NormalizedChargeStatus[]> {
    return (await this.paymentsByReference(externalReference)).map(chargeStatusOf);
  }

  // An Asaas event names the payment (our charge) itself, so there is never a payment id to resolve.
  findChargeByPayment(_providerPaymentId: string): Promise<never> {
    return Promise.reject(new ProviderNotSupportedError('Asaas payment lookup'));
  }

  private async readPayment(providerChargeId: string): Promise<unknown> {
    const response = await this.http.request('GET', `/payments/${providerChargeId}`);
    if (response.status === 200) return response.body;
    throw this.failureOf(response);
  }

  // Every payment whose reference is exactly ours: the filter is Asaas's, the equality is ours.
  private async paymentsByReference(externalReference: string): Promise<JsonRecord[]> {
    const found: JsonRecord[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const response = await this.http.request('GET', '/payments', {
        query: { externalReference, limit: PAGE_SIZE, offset: page * PAGE_SIZE },
      });
      if (response.status !== 200) throw this.failureOf(response);
      const { items, hasMore } = listOf(response.body);
      found.push(...items.filter((payment) => payment['externalReference'] === externalReference));
      if (!hasMore) return found;
    }
    // A reference matches a handful of payments at most: more pages than the cap is a runaway answer,
    // and a partial list must never be returned as if it were every match.
    throw new ProviderRequestError('UNAVAILABLE');
  }

  // ---- account health ----

  async readAccountHealth(_merchantProfileKey: string): Promise<ProviderAccountHealth> {
    const webhooks = await this.webhooks();
    if (webhooks.length === 0) return { webhookStatus: 'UNKNOWN', queuePaused: false };
    const paused = webhooks.some(isPausedWebhook);
    return { webhookStatus: paused ? 'PAUSED' : 'OK', queuePaused: paused };
  }

  async reenableWebhookQueue(_merchantProfileKey: string): Promise<void> {
    const paused = (await this.webhooks()).filter(isPausedWebhook);
    await Promise.all(
      paused.map(async (webhook) => {
        const response = await this.http.request('PUT', `/webhooks/${idOf(webhook)}`, {
          body: { enabled: true, interrupted: false },
        });
        if (response.status !== 200) throw this.failureOf(response);
      }),
    );
  }

  private async webhooks(): Promise<JsonRecord[]> {
    const response = await this.http.request('GET', '/webhooks');
    if (response.status !== 200) throw this.failureOf(response);
    return listOf(response.body).items;
  }

  // ---- not built yet (M29) ----

  startAutoBilling(_providerCustomerId: string, _mode: AutoBillingMode): Promise<never> {
    return Promise.reject(new ProviderNotSupportedError('Asaas automatic billing'));
  }

  revokeAutoBilling(_providerCustomerId: string): Promise<never> {
    return Promise.reject(new ProviderNotSupportedError('Asaas automatic billing'));
  }

  // ---- webhook ----

  parseWebhook(rawBody: string, _headers: WebhookHeaders): NormalizedProviderEvent {
    return normalizeAsaasWebhook(rawBody);
  }

  // ---- errors ----

  // A 404 is a missing object; any other 4xx a caller cannot fix by retrying is mapped from Asaas's
  // own code, and what is left is retryable. Never carries the response body.
  private failureOf(response: AsaasResponse): ProviderRequestError {
    if (response.status === 404) return new ProviderRequestError('NOT_FOUND');
    const code = firstApiError(response.body)?.code;
    return new ProviderRequestError((code && FAILURE_BY_CODE[code]) || 'UNAVAILABLE');
  }

  // `invalid_object` is Asaas's generic refusal. On a charge it most often means the customer has
  // no CPF/CNPJ (§ 1 item 2), which the customer's own record settles.
  private async chargeFailureOf(
    response: AsaasResponse,
    providerCustomerId: string,
  ): Promise<ProviderRequestError> {
    const code = firstApiError(response.body)?.code;
    if (code !== 'invalid_object') return this.failureOf(response);
    const customer = await this.http.request('GET', `/customers/${providerCustomerId}`);
    const hasTaxId = isRecord(customer.body) && customer.body['cpfCnpj'] != null;
    return new ProviderRequestError(hasTaxId ? 'INVALID_LOCATION' : 'TAX_ID_REQUIRED');
  }
}

function isPausedWebhook(webhook: JsonRecord): boolean {
  return webhook['interrupted'] === true || webhook['enabled'] === false;
}
