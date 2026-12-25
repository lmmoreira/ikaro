import { fetch as undiciFetch, type RequestInit } from 'undici';
import { ProviderRequestError } from '../../domain/errors/billing-provider.errors';
import {
  createResilientDispatchers,
  type ResilientDispatchers,
} from '../../../../shared/utils/resilient-dispatchers';

export const ASAAS_SANDBOX_BASE_URL = 'https://api-sandbox.asaas.com/v3';
export const ASAAS_LIVE_BASE_URL = 'https://api.asaas.com/v3';

/**
 * The most calls in flight to Asaas from one instance: a bulkhead, so a burst (many tenants purged
 * at once, a sweep) queues here, bounded by each call's own timeout, instead of reaching Asaas
 * above its limit of 50 concurrent GETs (docs/ASAAS_PROVIDER.md A13). Below that limit on purpose:
 * every Cloud Run instance has its own pool, so the account-wide ceiling is this times the
 * instances.
 */
export const ASAAS_MAX_CONNECTIONS = 40;

/**
 * Every provider call ends within this budget. The reconcile job (M26-S07) stops starting reads
 * after `RECONCILE_RUN_BUDGET_MS` but awaits the ones in flight, so no call may outlast about 20 s
 * if the run is to finish inside the push ack deadline; 8 s leaves room for the retry of a connect
 * failure. `AbortSignal.timeout()` caps the whole call, retries included.
 */
export const ASAAS_REQUEST_TIMEOUT_MS = 8_000;

// Asaas answers an empty `User-Agent` with 400 `user_agent_not_informed` (docs/ASAAS_PROVIDER.md A24).
const USER_AGENT = 'ikaro-billing/1.0';

export interface AsaasHttpConfig {
  readonly apiKey: string;
  readonly baseUrl: string;
}

export type AsaasMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface AsaasRequest {
  readonly query?: Readonly<Record<string, string | number>>;
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

/** A completed answer: the adapter reads the status, the client never decides what a 4xx means. */
export interface AsaasResponse {
  readonly status: number;
  readonly body: unknown;
}

/**
 * The one place that talks HTTP to Asaas. It adds the key and the `User-Agent`, bounds every call,
 * and turns "no usable answer" (the network failed, a 5xx, a throttle or a rejected key) into a
 * retryable `ProviderRequestError('UNAVAILABLE')`. Its errors carry a reason only: never the body,
 * the key, a tax id, an invoice URL or a customer name, because this repository and its logs are
 * public.
 *
 * Retries are undici's (`resilient-dispatchers.ts`): a `POST` is retried only when it provably
 * never left (refused, unreachable, connect timeout); an ambiguous `POST` failure surfaces so the
 * caller's next attempt starts with the lookup by `externalReference`. A `PUT` and a `DELETE` are
 * not retried here at all.
 */
export class AsaasHttpClient {
  constructor(
    private readonly config: AsaasHttpConfig,
    private readonly fetchFn: typeof undiciFetch = undiciFetch,
    // Its own agent, so the cap and the retry numbers are Asaas's alone.
    private readonly dispatchers: ResilientDispatchers = createResilientDispatchers({
      maxConnections: ASAAS_MAX_CONNECTIONS,
    }),
  ) {}

  async request(
    method: AsaasMethod,
    path: string,
    request: AsaasRequest = {},
  ): Promise<AsaasResponse> {
    const init: RequestInit = {
      method,
      headers: {
        access_token: this.config.apiKey,
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        ...(request.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...request.headers,
      },
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
      signal: AbortSignal.timeout(ASAAS_REQUEST_TIMEOUT_MS),
      dispatcher: method === 'POST' ? this.dispatchers.post : this.dispatchers.get,
    };

    let response;
    try {
      response = await this.fetchFn(this.urlOf(path, request.query), init);
    } catch {
      // The cause is dropped on purpose: a fetch error can carry the URL, which carries a tax id.
      throw new ProviderRequestError('UNAVAILABLE');
    }

    // The key is wrong or revoked, the account is throttled, or Asaas is down: nothing the next
    // identical call can fix by itself, but nothing a charge's data caused either.
    if (response.status >= 500 || response.status === 429 || response.status === 401) {
      throw new ProviderRequestError('UNAVAILABLE');
    }
    return { status: response.status, body: await this.readBody(response) };
  }

  private urlOf(path: string, query: AsaasRequest['query']): string {
    const url = new URL(`${this.config.baseUrl}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, String(value));
    }
    return url.toString();
  }

  // An empty body is normal (a 409 answers with none), and a body that is not JSON is read as none.
  private async readBody(response: Awaited<ReturnType<typeof undiciFetch>>): Promise<unknown> {
    let text: string;
    try {
      text = await response.text();
    } catch {
      // The cause is dropped on purpose, as in request(): it can carry the URL.
      throw new ProviderRequestError('UNAVAILABLE');
    }
    if (text === '') return null;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  }
}
