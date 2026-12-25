import { Agent, interceptors, type Dispatcher } from 'undici';

// Shared by every outbound JSON-over-HTTP client (OpenRouter, Asaas): one place for the retry
// classification, so a provider never re-derives which errors are provably pre-send. Each client
// builds its own pair with `createResilientDispatchers`, so its connection cap and, if it needs
// them, its retry numbers are set where the provider is configured and never leak to another one.
//
// connectTimeout bounds only the TCP/TLS handshake phase, separately from a slow-but-connected
// response — which stays governed solely by the caller's own AbortSignal (passed via
// `init.signal`, still the hard ceiling for the whole operation: a shared AbortSignal.timeout()
// instance caps every attempt underneath it too, verified empirically — see
// OPENROUTER_TIMEOUT_MS's comment in openrouter-llm.adapter.ts). Replaces a hand-rolled retry
// loop that couldn't make this distinction — it only ever saw one error type (fetch() throwing)
// and had to guess whether a stalled connection or a genuinely slow response caused it. A real
// incident (2026-08-19) surfaced this gap: a request timed out with no corresponding entry in
// OpenRouter's own request log at all, meaning it never reached their servers — a connect-phase
// stall, not a slow response, and exactly the case the dispatchers below now retry on their own
// short budget instead of burning the full response-timeout window just to notice.

/** The backoff of the connection-error retry; every field defaults to the value below. */
export interface ResilientRetryOptions {
  maxRetries: number;
  minTimeout: number;
  maxTimeout: number;
  timeoutFactor: number;
}

export interface ResilientDispatcherOptions {
  /**
   * The most connections open to one origin at once, which is also the most requests in flight to
   * it (one per connection). A call over the cap waits in undici's queue for a free connection and
   * is still bounded by its own `AbortSignal`, so it fails at its deadline instead of piling up.
   * Unset means no cap, the behaviour before this option existed. A bulkhead per provider: the
   * pool is per origin, so one provider's backlog never uses another's connections.
   */
  maxConnections?: number;
  /** The TCP/TLS handshake budget, in milliseconds. */
  connectTimeoutMs?: number;
  retry?: Partial<ResilientRetryOptions>;
}

export interface ResilientDispatchers {
  get: Dispatcher;
  post: Dispatcher;
}

export const DEFAULT_CONNECT_TIMEOUT_MS = 2000;

export const DEFAULT_RETRY: ResilientRetryOptions = {
  maxRetries: 2,
  minTimeout: 300,
  maxTimeout: 800,
  timeoutFactor: 2,
};

// GET (OpenRouter credits, an Asaas read) is idempotent, so undici's full default error-code set
// is safe to retry as-is — restated explicitly (rather than left to the interceptor's own
// defaults) only to add UND_ERR_CONNECT_TIMEOUT, which undici excludes by default despite it
// being exactly the connect-phase stall from the incident above. statusCodes overridden to
// empty — a completed non-2xx response is a real answer (bad auth, rate limit), never a
// connectivity blip worth retrying.
const GET_ERROR_CODES = [
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'ENETDOWN',
  'ENETUNREACH',
  'EHOSTDOWN',
  'EHOSTUNREACH',
  'EPIPE',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
];

// POST (OpenRouter chat completions, an Asaas charge) is a non-idempotent, billable call, so it
// gets its own narrower error-code set — undici's own default already excludes POST from retries
// entirely for this reason. Retrying it is only safe for errors that are provably pre-send: the
// TCP/TLS handshake itself failing (refused, DNS failure, network/host unreachable) or the
// connect-phase timeout above — none of these can occur once a byte of the request has actually
// reached the server. ECONNRESET, EPIPE, and UND_ERR_SOCKET are deliberately left out even though
// GET retries them: each can just as easily fire after the request body was already fully written
// and the provider had started (and started billing for) the work, which this caller has no way
// to distinguish from a genuine pre-send failure after the fact — retrying in that case would
// silently double-bill a real, already-in-flight call. These sets are rules about the method, not
// tuning, so a caller can change the numbers but never loosen them.
const POST_ERROR_CODES = [
  'ECONNREFUSED',
  'ENOTFOUND',
  'ENETDOWN',
  'ENETUNREACH',
  'EHOSTDOWN',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
];

/** One `Agent` (its own connection pool and cap) and the GET and POST dispatchers composed off it. */
export function createResilientDispatchers(
  options: ResilientDispatcherOptions = {},
): ResilientDispatchers {
  const retry = { ...DEFAULT_RETRY, ...options.retry };
  const agent = new Agent({
    connectTimeout: options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS,
    ...(options.maxConnections === undefined ? {} : { connections: options.maxConnections }),
  });
  return {
    get: agent.compose(
      interceptors.retry({
        ...retry,
        methods: ['GET'],
        errorCodes: GET_ERROR_CODES,
        statusCodes: [],
      }),
    ),
    post: agent.compose(
      interceptors.retry({
        ...retry,
        methods: ['POST'],
        errorCodes: POST_ERROR_CODES,
        statusCodes: [],
      }),
    ),
  };
}

/** For a client that needs no cap of its own (OpenRouter, Turnstile): today's single shared pair. */
export const DEFAULT_RESILIENT_DISPATCHERS = createResilientDispatchers();
