import { Response as UndiciResponse } from 'undici';
import * as resilientDispatchers from '../../../../shared/utils/resilient-dispatchers';
import { ProviderRequestError } from '../../domain/errors/billing-provider.errors';
import { AsaasStub } from './asaas-recorded-fixtures';
import {
  ASAAS_MAX_CONNECTIONS,
  ASAAS_REQUEST_TIMEOUT_MS,
  ASAAS_SANDBOX_BASE_URL,
  AsaasHttpClient,
} from './asaas-http.client';

const { createResilientDispatchers } = resilientDispatchers;

const API_KEY = 'secret-api-key-value';
const SECRET_PATH = '/customers/cus_with_tax_id_11222333000181';

function clientOver(stub: AsaasStub): AsaasHttpClient {
  return new AsaasHttpClient({ apiKey: API_KEY, baseUrl: ASAAS_SANDBOX_BASE_URL }, stub.fetch);
}

describe('AsaasHttpClient', () => {
  it('fails with UNAVAILABLE, naming nothing, when the response body cannot be read', async () => {
    const brokenBody = new ReadableStream({
      start: (controller) => controller.error(new Error(`reset while reading ${SECRET_PATH}`)),
    });
    const client = new AsaasHttpClient(
      { apiKey: API_KEY, baseUrl: ASAAS_SANDBOX_BASE_URL },
      async () => new UndiciResponse(brokenBody, { status: 200 }),
    );

    const failure = await client.request('GET', SECRET_PATH).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ProviderRequestError);
    expect(failure).toMatchObject({ reason: 'UNAVAILABLE' });
    expect(JSON.stringify(failure)).not.toContain('11222333000181');
    expect(String((failure as Error).message)).not.toContain('11222333000181');
  });

  it('bounds every call by an explicit timeout of 10 s or less', async () => {
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    const stub = new AsaasStub().on('GET', '/payments/p1', { status: 200, body: {} });

    await clientOver(stub).request('GET', '/payments/p1');

    expect(ASAAS_REQUEST_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
    expect(timeout).toHaveBeenCalledWith(ASAAS_REQUEST_TIMEOUT_MS);
    expect(stub.calls[0].signal).toBeInstanceOf(AbortSignal);
    timeout.mockRestore();
  });

  it('sends the key, a User-Agent and a JSON body, and builds the query string', async () => {
    const stub = new AsaasStub().on('POST', '/customers', { status: 200, body: { id: 'c1' } });

    await clientOver(stub).request('POST', '/customers', {
      body: { name: 'x' },
      query: { limit: 10, offset: 0 },
      headers: { 'Idempotency-Key': 'k1' },
    });

    expect(stub.calls[0]).toMatchObject({
      method: 'POST',
      path: '/customers',
      query: { limit: '10', offset: '0' },
      body: { name: 'x' },
      headers: {
        access_token: API_KEY,
        'User-Agent': expect.stringMatching(/\S/),
        'Content-Type': 'application/json',
        'Idempotency-Key': 'k1',
      },
    });
  });

  it('picks the POST dispatcher for a POST and the GET one for every other method', async () => {
    const stub = new AsaasStub()
      .on('POST', '/payments', { status: 200, body: {} })
      .on('GET', '/payments/p1', { status: 200, body: {} })
      .on('PUT', '/customers/c1', { status: 200, body: {} })
      .on('DELETE', '/payments/p1', { status: 200, body: {} });
    const dispatchers = createResilientDispatchers({ maxConnections: 1 });
    const client = new AsaasHttpClient(
      { apiKey: API_KEY, baseUrl: ASAAS_SANDBOX_BASE_URL },
      stub.fetch,
      dispatchers,
    );

    await client.request('POST', '/payments', { body: {} });
    await client.request('GET', '/payments/p1');
    await client.request('PUT', '/customers/c1', { body: {} });
    await client.request('DELETE', '/payments/p1');

    expect(stub.calls.map((call) => call.dispatcher)).toEqual([
      dispatchers.post,
      dispatchers.get,
      dispatchers.get,
      dispatchers.get,
    ]);
  });

  it('caps its own connections at ASAAS_MAX_CONNECTIONS when no dispatchers are injected', () => {
    const create = jest.spyOn(resilientDispatchers, 'createResilientDispatchers');

    new AsaasHttpClient({ apiKey: API_KEY, baseUrl: ASAAS_SANDBOX_BASE_URL });

    expect(create).toHaveBeenCalledWith({ maxConnections: ASAAS_MAX_CONNECTIONS });
    create.mockRestore();
  });

  it('builds its own dispatchers when none are injected, never sharing another client’s', async () => {
    const stub = new AsaasStub().on('GET', '/payments/p1', { status: 200, body: {} });
    const first = new AsaasHttpClient(
      { apiKey: API_KEY, baseUrl: ASAAS_SANDBOX_BASE_URL },
      stub.fetch,
    );
    const second = new AsaasHttpClient(
      { apiKey: API_KEY, baseUrl: ASAAS_SANDBOX_BASE_URL },
      stub.fetch,
    );

    await first.request('GET', '/payments/p1');
    await second.request('GET', '/payments/p1');

    expect(stub.calls[0].dispatcher).toBeDefined();
    expect(stub.calls[0].dispatcher).not.toBe(stub.calls[1].dispatcher);
  });

  it.each([500, 502, 429, 401])('answers a retryable error for status %s', async (status) => {
    const stub = new AsaasStub().on('GET', '/payments/p1', { status, body: { errors: [] } });

    await expect(clientOver(stub).request('GET', '/payments/p1')).rejects.toMatchObject({
      reason: 'UNAVAILABLE',
    });
  });

  it.each([
    [400, { errors: [{ code: 'invalid_object', description: 'x' }] }],
    [404, null],
    [409, undefined],
  ])('hands a %s answer to the adapter to read', async (status, body) => {
    const stub = new AsaasStub().on('POST', '/payments', { status, body });

    const response = await clientOver(stub).request('POST', '/payments', { body: {} });

    expect(response.status).toBe(status);
    expect(response.body).toEqual(body ?? null);
  });

  it('reads an empty or non-JSON body as none', async () => {
    const stub = {
      fetch: async () => new Response('<html>not json</html>', { status: 200 }),
    };
    const client = new AsaasHttpClient(
      { apiKey: API_KEY, baseUrl: ASAAS_SANDBOX_BASE_URL },
      stub.fetch as never,
    );

    await expect(client.request('GET', '/x')).resolves.toEqual({ status: 200, body: null });
  });

  it('turns a network failure into a retryable error that carries neither the URL, the key nor the cause', async () => {
    const failing = async (): Promise<never> => {
      throw new TypeError(
        `fetch failed for ${ASAAS_SANDBOX_BASE_URL}${SECRET_PATH} key=${API_KEY}`,
      );
    };
    const client = new AsaasHttpClient(
      { apiKey: API_KEY, baseUrl: ASAAS_SANDBOX_BASE_URL },
      failing as never,
    );

    const error = await client.request('GET', SECRET_PATH).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(ProviderRequestError);
    expect((error as ProviderRequestError).reason).toBe('UNAVAILABLE');
    expect(String((error as Error).message)).not.toContain(API_KEY);
    expect(String((error as Error).message)).not.toContain('11222333000181');
    expect(JSON.stringify(error)).not.toContain(API_KEY);
  });
});
