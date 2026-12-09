import { NextRequest } from 'next/server';
import { attachBffAuthHeaders, resolveClientIp } from '@/shared/lib/api/bff-transport-headers';

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

const INTERNAL_IDENTITY_HEADERS = new Set([
  'x-actor-id',
  'x-actor-role',
  'x-actor-type',
  'x-internal-key',
  'x-jwt-actor-id',
  'x-platform-admin-key',
  'x-tenant-id',
]);

const BFF_GATEWAY_TIMEOUT_MS = 8_000;

// The one slower call (UC-127): the signup `POST` verifies Turnstile (up to 15 s), reserves the slug
// and tax id (10 s) and provisions the tenant (10 s) in one request, so 8 s would abort a signup the
// BFF is still completing. An exact method and path match: nothing else widens (the other signup
// routes are quick reads and keep the default).
const SIGNUP_TENANT_TIMEOUT_MS = 40_000;
const SIGNUP_TENANT_PATH = 'public/signup/tenant';

function gatewayTimeoutMs(method: string, path: readonly string[]): number {
  return method === 'POST' && path.join('/') === SIGNUP_TENANT_PATH
    ? SIGNUP_TENANT_TIMEOUT_MS
    : BFF_GATEWAY_TIMEOUT_MS;
}

function upstreamUrl(path: readonly string[], search: string): string {
  const baseUrl = process.env.BFF_UPSTREAM_URL;
  if (!baseUrl) throw new Error('BFF_UPSTREAM_URL is required for the /v1 gateway');
  return `${baseUrl.replace(/\/$/, '')}/${path.map(encodeURIComponent).join('/')}${search}`;
}

async function proxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await context.params;
  const headers = new Headers(request.headers);
  for (const header of HOP_BY_HOP_HEADERS) headers.delete(header);
  for (const header of INTERNAL_IDENTITY_HEADERS) headers.delete(header);
  headers.delete('content-length');

  // TD38: this is the genuinely trustworthy hop (single real proxy layer: GFE direct in
  // staging, Cloudflare in prod) -- resolve the real client IP here and forward it as a
  // trusted header. BFF no longer re-derives it from raw proxy headers on its own side, and
  // this always overwrites any client-supplied X-Real-Client-Ip rather than forwarding it.
  headers.set('x-real-client-ip', resolveClientIp(Object.fromEntries(request.headers.entries())));

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const body = hasBody ? await request.arrayBuffer() : undefined;
  let upstream: Response;
  try {
    // TD38: BFF only ever accepts calls from ikaro-web now -- attach the IAM ID token (when
    // required) and the app-layer shared-secret header on every outbound call. Inside this
    // try block so a synchronous config error (missing WEB_INTERNAL_KEY) or an async token-
    // fetch failure both fall through to the same generic 502 as an upstream fetch failure,
    // instead of surfacing as an unhandled rejection.
    await attachBffAuthHeaders(headers);
    // This Route Handler is the centralized same-origin gateway. It deliberately
    // uses fetch directly to forward arbitrary requests, cookies, redirects, and
    // response headers; feature code must use the shared BFF transport helpers.
    upstream = await fetch(upstreamUrl(path, request.nextUrl.search), {
      method: request.method,
      headers,
      body,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(gatewayTimeoutMs(request.method, path)),
    });
  } catch {
    return Response.json({ message: 'Upstream unavailable' }, { status: 502 });
  }

  return new Response(upstream.body, { status: upstream.status, headers: upstream.headers });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
export const HEAD = proxy;
export const OPTIONS = proxy;
