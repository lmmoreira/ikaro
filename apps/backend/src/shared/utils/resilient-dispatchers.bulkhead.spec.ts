import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fetch as undiciFetch } from 'undici';
import { createResilientDispatchers, type ResilientDispatchers } from './resilient-dispatchers';

// Real sockets on localhost: `maxConnections` is undici's connections-per-origin cap, and this
// suite proves what the cap does to a caller, which a mocked Agent cannot show.

interface TestServer {
  readonly url: string;
  /** Requests that reached the server. */
  received(): number;
  /** The most requests the server held open at once. */
  peak(): number;
  /** Answers every request held open so far. */
  releaseAll(): void;
  close(): Promise<void>;
}

async function startServer(options: { answerAfterMs?: number } = {}): Promise<TestServer> {
  let received = 0;
  let inFlight = 0;
  let peak = 0;
  const held: Array<() => void> = [];
  const server: Server = createServer((_request, response) => {
    received += 1;
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    const answer = () => {
      inFlight -= 1;
      response.end('ok');
    };
    if (options.answerAfterMs === undefined) held.push(answer);
    else setTimeout(answer, options.answerAfterMs);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    received: () => received,
    peak: () => peak,
    releaseAll: () => held.splice(0).forEach((answer) => answer()),
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('the condition never held');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const get = async (dispatchers: ResilientDispatchers, url: string, signal?: AbortSignal) => {
  const response = await undiciFetch(url, { dispatcher: dispatchers.get, signal });
  return response.text();
};

describe('the connection cap of a resilient dispatcher', () => {
  const servers: TestServer[] = [];
  const agents: ResilientDispatchers[] = [];

  const server = async (options?: { answerAfterMs?: number }) => {
    const started = await startServer(options);
    servers.push(started);
    return started;
  };
  const dispatchers = (options: Parameters<typeof createResilientDispatchers>[0]) => {
    const created = createResilientDispatchers(options);
    agents.push(created);
    return created;
  };

  afterEach(async () => {
    await Promise.all(agents.splice(0).map((created) => created.get.close()));
    await Promise.all(servers.splice(0).map((started) => started.close()));
  });

  it('never has more requests in flight to an origin than the cap, and still serves every one', async () => {
    const origin = await server({ answerAfterMs: 60 });
    const capped = dispatchers({ maxConnections: 2 });

    const bodies = await Promise.all(Array.from({ length: 6 }, () => get(capped, origin.url)));

    expect(bodies).toEqual(Array(6).fill('ok'));
    expect(origin.received()).toBe(6);
    expect(origin.peak()).toBe(2);
  });

  it('does not cap an origin when no cap is given', async () => {
    const origin = await server({ answerAfterMs: 60 });
    const uncapped = dispatchers({});

    await Promise.all(Array.from({ length: 6 }, () => get(uncapped, origin.url)));

    expect(origin.peak()).toBeGreaterThan(2);
  });

  it('keeps a saturated origin from holding up another origin', async () => {
    const saturated = await server();
    const other = await server({ answerAfterMs: 0 });
    const capped = dispatchers({ maxConnections: 1 });
    const stuck = get(capped, saturated.url);
    await waitFor(() => saturated.received() === 1);

    await expect(get(capped, other.url)).resolves.toBe('ok');

    saturated.releaseAll();
    await expect(stuck).resolves.toBe('ok');
  });

  it('fails a call waiting for a slot at its own deadline, without it ever reaching the origin', async () => {
    const origin = await server();
    const capped = dispatchers({ maxConnections: 1 });
    const holding = get(capped, origin.url);
    await waitFor(() => origin.received() === 1);

    await expect(get(capped, origin.url, AbortSignal.timeout(150))).rejects.toBeDefined();

    expect(origin.received()).toBe(1);
    origin.releaseAll();
    await expect(holding).resolves.toBe('ok');
  });

  it('gives each client its own pool: one client at its cap does not queue another', async () => {
    const origin = await server();
    const first = dispatchers({ maxConnections: 1 });
    const second = dispatchers({ maxConnections: 1 });
    const holding = get(first, origin.url);
    await waitFor(() => origin.received() === 1);

    const concurrent = get(second, origin.url);
    await waitFor(() => origin.received() === 2);

    origin.releaseAll();
    await expect(Promise.all([holding, concurrent])).resolves.toEqual(['ok', 'ok']);
  });
});
