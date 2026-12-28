import { useEffect, useState } from 'react';
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { bffClient } from '@/shared/lib/api/bff-client';

// What a pattern story needs to render a real screen without a network (TD78 Story 11). A screen
// reads through `bffClient`, so the catalog answers at the transport: the screen's own hook, query
// key and mapping run as in the product, and only the wire is replaced. One story shows one state,
// so the adapter is a plain global installed when the story renders and put back when it unmounts
// (the same by-lifetime rule as `hotsite-stubs.tsx`).

export interface BffReply {
  readonly status?: number;
  readonly data?: unknown;
}

// A reply, or `pending` for the request that never settles (the loading and submitting states).
export type BffAnswer = BffReply | 'pending';

// `GET /resources`, `POST /resources`, `PATCH /staff/abc`: the method, a space, the path under `/v1`
// without its query string.
export type BffRoutes = Readonly<Record<string, BffAnswer>>;

function routeKey(config: InternalAxiosRequestConfig): string {
  return `${(config.method ?? 'get').toUpperCase()} ${config.url ?? ''}`;
}

function adapterFor(routes: BffRoutes): AxiosAdapter {
  return (config) => {
    const answer = routes[routeKey(config)];
    if (answer === 'pending') {
      return new Promise(() => undefined);
    }
    const status = answer?.status ?? (answer === undefined ? 404 : 200);
    const response = {
      data: answer?.data ?? {},
      status,
      statusText: String(status),
      headers: {},
      config,
      request: {},
    };
    if (status >= 400) {
      return Promise.reject(
        new AxiosError(response.statusText, String(status), config, response.request, response),
      );
    }
    return Promise.resolve(response);
  };
}

function install(routes: BffRoutes): () => void {
  const previous = bffClient.defaults.adapter;
  bffClient.defaults.adapter = adapterFor(routes);
  return () => {
    bffClient.defaults.adapter = previous;
  };
}

export function BffStub({
  routes,
  children,
}: {
  readonly routes: BffRoutes;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  // Installed in the first render so a child's query, started in its own effect, already sees it.
  const [release] = useState(() => install(routes));
  useEffect(() => release, [release]);
  return <>{children}</>;
}
