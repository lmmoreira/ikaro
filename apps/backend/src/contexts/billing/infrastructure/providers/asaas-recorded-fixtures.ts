import { Response as UndiciResponse, type fetch as undiciFetch } from 'undici';
import { AsaasBillingProvider } from './asaas-billing.provider';
import { AsaasHttpClient, ASAAS_SANDBOX_BASE_URL } from './asaas-http.client';

/**
 * Asaas request and response shapes as the sandbox returned them (docs/ASAAS_PROVIDER.md § 2), and a
 * scripted `fetch` that plays them back: the adapter specs drive a real `AsaasHttpClient` over it, so
 * a spec sees the exact calls (method, path, query, headers, body) the adapter makes.
 */
export interface AsaasAnswer {
  readonly status: number;
  readonly body?: unknown;
}

export interface RecordedCall {
  readonly method: string;
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
  readonly dispatcher: unknown;
  readonly signal: AbortSignal | null | undefined;
}

type FetchFn = typeof undiciFetch;

// The adapter always passes a plain record, and a spec reads the keys exactly as it wrote them.
function headerRecord(headers: unknown): Record<string, string> {
  if (typeof headers !== 'object' || headers === null || Array.isArray(headers)) return {};
  return Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, String(value)]));
}

/** Answers calls in the order they were scripted per `METHOD /path`; an unscripted call fails the spec. */
export class AsaasStub {
  readonly calls: RecordedCall[] = [];
  private readonly scripts = new Map<string, AsaasAnswer[]>();

  /** The answers `METHOD /path` gives, in order; the last one repeats. */
  on(method: string, path: string, ...answers: AsaasAnswer[]): this {
    this.scripts.set(`${method} ${path}`, answers);
    return this;
  }

  callsTo(method: string, path: string): RecordedCall[] {
    return this.calls.filter((call) => call.method === method && call.path === path);
  }

  readonly fetch: FetchFn = async (input, init) => {
    const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input));
    const method = init?.method ?? 'GET';
    const path = url.pathname.replace(/^\/v3/, '');
    this.calls.push({
      method,
      path,
      query: Object.fromEntries(url.searchParams.entries()),
      headers: headerRecord(init?.headers),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      dispatcher: init?.dispatcher,
      signal: init?.signal,
    });
    const script = this.scripts.get(`${method} ${path}`);
    if (!script) throw new Error(`Unscripted Asaas call: ${method} ${path}`);
    const index = Math.min(this.callsTo(method, path).length - 1, script.length - 1);
    const answer = script[index];
    return new UndiciResponse(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status,
    });
  };

  provider(): AsaasBillingProvider {
    return new AsaasBillingProvider(
      new AsaasHttpClient({ apiKey: 'test-api-key', baseUrl: ASAAS_SANDBOX_BASE_URL }, this.fetch),
    );
  }
}

export const ok = (body: unknown): AsaasAnswer => ({ status: 200, body });
export const list = (data: unknown[], hasMore = false): AsaasAnswer =>
  ok({ object: 'list', hasMore, totalCount: data.length, limit: 100, offset: 0, data });
export const refused = (code: string, description = 'refused'): AsaasAnswer => ({
  status: 400,
  body: { errors: [{ code, description }] },
});

export const TENANT_ID = '0192f5a0-0000-7000-8000-0000000000aa';
export const CHARGE_ID = '0192f5a0-0000-7000-8000-0000000000bb';

export function customerPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    object: 'customer',
    id: 'cus_000007',
    dateCreated: '2026-11-09',
    name: 'Lava Rápido Ltda',
    email: 'cobranca@lavarapido.test',
    cpfCnpj: '11222333000181',
    address: 'Rua das Flores',
    addressNumber: '100',
    complement: 'Sala 2',
    province: 'Centro',
    postalCode: '30130110',
    externalReference: TENANT_ID,
    notificationDisabled: true,
    deleted: false,
    ...overrides,
  };
}

export function paymentPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    object: 'payment',
    id: 'pay_0000000000000001',
    dateCreated: '2026-11-09',
    customer: 'cus_000007',
    value: 49,
    billingType: 'UNDEFINED',
    status: 'PENDING',
    dueDate: '2026-12-09',
    externalReference: CHARGE_ID,
    invoiceUrl: 'https://sandbox.asaas.com/i/0000000000000001',
    transactionReceiptUrl: null,
    deleted: false,
    ...overrides,
  };
}
