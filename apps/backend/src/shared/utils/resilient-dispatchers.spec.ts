// The retry mechanics belong to undici's own Agent and retry interceptor; this suite pins the
// configuration our code chooses: one shared Agent with a short connect timeout, a GET dispatcher
// that retries socket errors, and a POST dispatcher that retries only errors that prove the
// request was never sent (a reset after the body was written could double a charge).
const mockAgentCompose = jest
  .fn()
  .mockReturnValueOnce('get-dispatcher')
  .mockReturnValueOnce('post-dispatcher');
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

interface RetryConfig {
  methods: string[];
  errorCodes: string[];
  statusCodes: number[];
}

function retryConfigFor(method: string): RetryConfig {
  const configs = mockRetryInterceptor.mock.calls.map((call) => call[0] as RetryConfig);
  const found = configs.find((config) => config.methods.includes(method));
  if (!found) throw new Error(`no retry config for ${method}`);
  return found;
}

describe('resilient dispatchers', () => {
  it('builds one Agent with a 2 s connect timeout and composes both dispatchers off it', () => {
    expect(mockAgentCtor).toHaveBeenCalledTimes(1);
    expect(mockAgentCtor).toHaveBeenCalledWith({ connectTimeout: 2000 });
    expect(mockAgentCompose).toHaveBeenCalledTimes(2);
    expect(dispatchers.GET_RESILIENT_DISPATCHER).toBe('get-dispatcher');
    expect(dispatchers.POST_RESILIENT_DISPATCHER).toBe('post-dispatcher');
  });

  it('retries a GET on socket errors and on a connect timeout, never on a completed response', () => {
    const config = retryConfigFor('GET');

    expect(config.errorCodes).toEqual(
      expect.arrayContaining(['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT']),
    );
    expect(config.statusCodes).toEqual([]);
  });

  it('retries a POST only on errors that prove the request was never sent', () => {
    const config = retryConfigFor('POST');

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
