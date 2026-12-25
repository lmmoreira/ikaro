// The retry mechanics belong to undici's own Agent and retry interceptor; this suite pins the
// configuration our code chooses: an Agent per factory call with a short connect timeout and an
// optional connection cap, a GET dispatcher that retries socket errors, and a POST dispatcher that
// retries only errors that prove the request was never sent (a reset after the body was written
// could double a charge). The cap's real effect on a socket is proven in
// `resilient-dispatchers.bulkhead.spec.ts`.
// The first two composes belong to the pair the module builds at load.
const mockAgentCompose = jest
  .fn()
  .mockReturnValueOnce('default-get-dispatcher')
  .mockReturnValueOnce('default-post-dispatcher');
const mockAgentCtor = jest.fn().mockImplementation(() => ({ compose: mockAgentCompose }));
const mockRetryInterceptor = jest.fn().mockReturnValue('retry-interceptor');

jest.mock('undici', () => ({
  Agent: function MockAgent(...args: unknown[]) {
    return mockAgentCtor(...args);
  },
  interceptors: { retry: (...args: unknown[]) => mockRetryInterceptor(...args) },
}));

// require() runs after the mocks above; an import is hoisted over them.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a hoisted import would run before the jest.mock calls above
const dispatchers = require('./resilient-dispatchers') as typeof import('./resilient-dispatchers');

// The module builds its default pair once, at load.
const agentsBuiltAtLoad = mockAgentCtor.mock.calls.length;

interface RetryConfig {
  methods: string[];
  errorCodes: string[];
  statusCodes: number[];
  maxRetries: number;
  minTimeout: number;
  maxTimeout: number;
  timeoutFactor: number;
}

function build(options?: Parameters<typeof dispatchers.createResilientDispatchers>[0]) {
  mockAgentCtor.mockClear();
  mockRetryInterceptor.mockClear();
  mockAgentCompose
    .mockReset()
    .mockReturnValueOnce('get-dispatcher')
    .mockReturnValueOnce('post-dispatcher');
  const built = dispatchers.createResilientDispatchers(options);
  const configs = mockRetryInterceptor.mock.calls.map((call) => call[0] as RetryConfig);
  const configFor = (method: string): RetryConfig => {
    const found = configs.find((config) => config.methods.includes(method));
    if (!found) throw new Error(`no retry config for ${method}`);
    return found;
  };
  return { built, agentOptions: mockAgentCtor.mock.calls[0][0] as object, configFor };
}

describe('createResilientDispatchers', () => {
  it('builds one Agent with a 2 s connect timeout and no cap by default, and composes both dispatchers off it', () => {
    const { built, agentOptions } = build();

    expect(mockAgentCtor).toHaveBeenCalledTimes(1);
    expect(agentOptions).toEqual({ connectTimeout: 2000 });
    expect(mockAgentCompose).toHaveBeenCalledTimes(2);
    expect(built).toEqual({ get: 'get-dispatcher', post: 'post-dispatcher' });
  });

  it('builds a new Agent on every call, so two clients never share a pool or a cap', () => {
    mockAgentCtor.mockClear();
    mockAgentCompose.mockReset().mockReturnValue('dispatcher');

    dispatchers.createResilientDispatchers({ maxConnections: 5 });
    dispatchers.createResilientDispatchers({ maxConnections: 9 });

    expect(mockAgentCtor.mock.calls).toEqual([
      [{ connectTimeout: 2000, connections: 5 }],
      [{ connectTimeout: 2000, connections: 9 }],
    ]);
  });

  it('caps the connections per origin when asked', () => {
    expect(build({ maxConnections: 40 }).agentOptions).toEqual({
      connectTimeout: 2000,
      connections: 40,
    });
  });

  it('takes its own connect timeout', () => {
    expect(build({ connectTimeoutMs: 500 }).agentOptions).toEqual({ connectTimeout: 500 });
  });

  it('retries twice with a 300 to 800 ms backoff by default, on both dispatchers', () => {
    const { configFor } = build();

    for (const method of ['GET', 'POST']) {
      expect(configFor(method)).toMatchObject({
        maxRetries: 2,
        minTimeout: 300,
        maxTimeout: 800,
        timeoutFactor: 2,
      });
    }
  });

  it('overrides only the retry numbers it is given, on both dispatchers', () => {
    const { configFor } = build({ retry: { maxRetries: 0, maxTimeout: 1500 } });

    for (const method of ['GET', 'POST']) {
      expect(configFor(method)).toMatchObject({
        maxRetries: 0,
        minTimeout: 300,
        maxTimeout: 1500,
        timeoutFactor: 2,
      });
    }
  });

  it('retries a GET on socket errors and on a connect timeout, never on a completed response', () => {
    const config = build().configFor('GET');

    expect(config.methods).toEqual(['GET']);
    expect(config.errorCodes).toEqual(
      expect.arrayContaining(['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT']),
    );
    expect(config.statusCodes).toEqual([]);
  });

  it('retries a POST only on errors that prove the request was never sent, whatever numbers a caller sets', () => {
    const config = build({ retry: { maxRetries: 5 } }).configFor('POST');

    expect(config.methods).toEqual(['POST']);
    expect(config.errorCodes).toEqual(
      expect.arrayContaining(['ECONNREFUSED', 'ENOTFOUND', 'UND_ERR_CONNECT_TIMEOUT']),
    );
    expect(config.errorCodes).not.toContain('ECONNRESET');
    expect(config.errorCodes).not.toContain('EPIPE');
    expect(config.errorCodes).not.toContain('UND_ERR_SOCKET');
    expect(config.statusCodes).toEqual([]);
  });
});

describe('DEFAULT_RESILIENT_DISPATCHERS', () => {
  it('is the one uncapped pair built at load for clients with no cap of their own', () => {
    expect(agentsBuiltAtLoad).toBe(1);
    expect(dispatchers.DEFAULT_RESILIENT_DISPATCHERS).toEqual({
      get: 'default-get-dispatcher',
      post: 'default-post-dispatcher',
    });
  });
});
