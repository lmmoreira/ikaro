# BFF Architecture - Ikaro

> **When to load:** implementing or changing the BFF (`apps/bff/`): module and controller naming, the web-to-BFF transport helpers, the Google OAuth and JWT flow, the protected-request lifecycle, error passthrough, rate limiting and environment variables; endpoint shapes are in `docs/API_CONTRACTS.md`.
> **Tags:** bff

## Purpose

The BFF (Backend-for-Frontend) is a **separate NestJS service** (`apps/bff/`) that acts as the sole public entry point for the web layer (`apps/web/`). The frontend never calls the backend directly.

**Responsibilities:**
- Handle Google OAuth 2.0 flow and issue signed JWTs
- Validate JWTs on every protected request
- Enforce tenant isolation: reject requests where `X-Tenant-Slug` does not match the JWT
- Proxy and orchestrate calls to the internal backend service
- Inject `tenantId` and `correlationId` into every backend call
- Translate errors to RFC 9457 Problem Details
- Apply rate limiting on all public endpoints

**Not responsibilities:** the BFF does not decide business rules (entitlement, suspension, pricing, status). The backend owns the data and decides; the BFF forwards its typed denial unchanged. Two narrow, deliberate cases exist and stay consistent with that: a fail-open read of the backend access answer (`tenant-access.reader.ts`: a 4xx is rethrown, anything else reads as "operational" and is logged; it adds no cache and decides nothing), and a denial match that turns the loyalty balances read's `BILLING_FEATURE_NOT_ENTITLED` into "no points" for the customer-search enrichment (`customers.loyalty-balances.ts`; any other failure still surfaces). A BFF guard, interceptor or cache that reads backend data to make a decision the backend also makes is a design error: it adds no independent safety and costs duplicate annotations, a second cache and stacked staleness (M25-S16 added one, M25-S33 removed it). A new BFF route carries no entitlement annotation; the backend route it calls does.

---

## NestJS Module Structure

> **Note:** the tree below reflects the real `apps/bff/src/` layout. Controllers call `BackendHttpService` directly — there is **no** separate `.service.ts` delegation layer per module (the early `booking.service.ts` / `customer.service.ts` design was dropped; only `auth/` has standalone services, for JWT issuance, OAuth state handling, the login flow and the signup session, which have no `BackendHttpService` equivalent to delegate to, and `platform/signup.service.ts`, which orchestrates the multi-call self-signup flow (validate, reserve, provision, release) across Platform and Billing).

```
apps/bff/src/
├── features/
│   ├── auth/                 ← technical slice: OAuth, JWT issuance, session, tenant switching
│   ├── booking/              ← domain slice: bookings, schedule, services, resources, recurring schedules, availability alerts, scheduling exceptions, attachments
│   ├── customer/             ← domain slice
│   ├── loyalty/              ← domain slice
│   ├── billing/              ← domain slice: the manager's subscription, charges, plan and payment routes, the access read, and the provider webhook
│   ├── platform/             ← domain slice: hotsite, tenant settings, manifest, lead form, self-signup
│   ├── staff/                ← domain slice
│   └── (no uploads/ slice today — it would exist only if the signed-url flow became genuinely shared)
├── shared/                   ← cross-cutting transport and infra helpers only
├── config/
├── health/
├── test/                     ← shared test helpers (mocks, component-test harness)
└── app.module.ts
```

---

## Module & Controller Naming Conventions

**Modules are named after bounded contexts (CLAUDE.md §3), not aggregates.** A module name must match a row in the Bounded Contexts table — e.g. `platform/` for the Platform context (`Tenant`, `HotsiteConfig`), never `tenants/` (`Tenant` is one aggregate *inside* Platform, not a module of its own). This is the rule that the M12-S05 `tenants/` → `platform/` rename now enforces — it should not need to happen again.

**Within a module, split controllers by audience, not by resource:**

| File | Audience | Example |
|---|---|---|
| `<context>.controller.ts` | Authenticated dashboard (STAFF/MANAGER/CUSTOMER), `@Roles(...)` guarded | `ServicesController` — `GET /services`, `GET /services/:id`, `POST /services`, `PATCH /services/:id`, `DELETE /services/:id` |
| `<context>.public.controller.ts` | Unauthenticated hotsite, `@Public()` | `ServicesPublicController` — `GET /public/services`, `GET /public/services/by-slug/:publicSlug`; `PlatformPublicController` — `GET /public/platform/manifest/:slug`. A resource that spans contexts may name its public controller by resource instead (`signup.public.controller.ts`, `GET /public/signup/slug-availability`: the signup routes span Platform and Billing), keeping the `.public.` marker and the sibling `.schemas.ts` |

**Sibling files, same flat `features/<domain>/` folder (no `presentation/application/infrastructure` subfolders):** `<context>.mapper.ts` (extracted mapper functions, see below), `<context>.types.ts` (request/response interfaces), and `<context>.schemas.ts` (Zod validation schemas — present in nearly every feature folder alongside the other three; a schema the backend shares lives in `packages/validation` and the feature's file re-exports it, so check there before looking for a second copy).

- **`.public.controller.ts` always lives under a `public/<resource>` prefix — never the bare resource path.** (The rule is per `*.public.controller.ts` file. Some `@Public()` routes sit under bare resource paths inside non-`.public` controllers, for example `POST /bookings` (guest), `GET /schedule/availability` and its `/summary`, `POST /bookings/attachments/signed-url` and the guest-token booking routes (`GET /bookings/:id/guest`, `PATCH /bookings/:id/submit-info/guest`); the route table below is the authoritative list.) Settled in `M13-S05` after `ServicesController`'s staff list (`GET /services`, returning inactive services too) needed the exact same method+path the existing `ServicesPublicController` already occupied (`GET /services`, active-only). Putting the public variant under `public/` frees the bare resource path entirely for the authenticated controller, so audience-split controllers never have to coordinate which one "owns" a given method+path. This is the default now — not an "optional-auth guard" workaround, and not something to re-litigate per endpoint.
- A single `.public.controller.ts` can serve **multiple hotsite module types** — it is not 1:1 with `HotsiteModuleType`.
- `@Public()` is binary — a public route never receives `req.user`. Two different audiences needing the same conceptual resource get two different paths (`public/<resource>` vs `<resource>`), each with its own consistent guard — not one route branching on whether a JWT happens to be present.
- Public route paths describe the **resource/action returned**, prefixed with `public/` (`public/platform/manifest/:slug`, `public/services`), independent of the module folder name.

**Response types for `.public.controller.ts` endpoints** live in `@ikaro/types` (`packages/types/src/hotsite.ts`), named `Hotsite<Resource>Response` / `Hotsite<Resource>ListResponse` (e.g. `HotsiteManifestResponse`, `HotsiteServiceResponse` / `HotsiteServiceListResponse`). Authenticated/staff response types use a `Staff<Resource>Response` / `Staff<Resource>ListResponse` naming (e.g. `StaffServiceResponse` / `StaffServiceListResponse` in `service.dto.ts`, `StaffBookingDetailResponse` in `booking.dto.ts`) since they aren't part of the public hotsite contract — see the mapper convention below for how the backend-internal shape gets translated into these public types.

**Mapper extraction:** before adding a new request/response interface in `apps/web/features/**/api/**`, `apps/web/shared/lib/api/**`, or `apps/web/shared/types/**`, grep `@ikaro/types` first — verify against the live BFF schema if shapes differ. Once a second mapper function appears in a `*.controller.ts`, extract both into a sibling `<module>.mapper.ts` (plain functions, not a class) — this is the file that owns translating the backend-internal shape into the public/staff response types above.

**Frontend fetchers (`apps/web/features/<domain>/api/<name>.ts` or `apps/web/shells/<surface>/...`) mirror the BFF feature slice name** they call — e.g. `features/booking/api/booking.ts` ↔ `bookings.controller.ts`. The hotsite's `features/platform/hotsite/api/services.ts` is a deliberate exception: it lives in the web `platform` slice (hotsite rendering) but calls `GET /public/services`, served by the booking slice's `services.public.controller.ts`.

### Web-facing composite views

**Web-facing composite views belong in the BFF, not in `apps/web`.** If a dashboard screen needs multiple backend reads, response merging, or display shaping across endpoints, expose one BFF contract that owns that fan-out and aggregation. Pages, route files, and feature helpers in `apps/web` should consume a single BFF response and render it; they should not orchestrate multiple BFF calls and merge the results themselves.

### Canonical Config And Settings Reads

Do not add separate read endpoints or backend use cases just to return a smaller projection of an aggregate/config already exposed by a canonical endpoint. Example anti-pattern: `GET /tenants/formatting` and `GET /tenants/booking-config` re-reading the same tenant row already returned by `GET /tenants/settings`.

Use one canonical source-of-truth read path, then derive caller-specific values in the BFF mapper or web helper. This keeps caching, authorization, tests, and contract ownership centralized.

A separate read endpoint is acceptable only when:
- it enforces a materially different authorization boundary and the canonical payload would expose forbidden data;
- it composes data from multiple sources;
- it represents a stable public contract distinct from internal/admin configuration.

---

## Web → BFF Transport Layer (apps/web)

The browser-facing BFF base is always `NEXT_PUBLIC_BFF_URL=/v1`. `apps/web/app/v1/[...path]/route.ts` is the same-origin gateway: it forwards the request to the absolute, server-only `BFF_UPSTREAM_URL` (which also includes `/v1`). This is required because staging's web and BFF Cloud Run hosts do not share a parent domain; it is also the production contract. Never expose `BFF_UPSTREAM_URL` to browser code or write a raw BFF URL outside the shared helpers.

`buildBffUrl()` centralizes this split: it resolves to `/v1` in browser code and to `BFF_UPSTREAM_URL` on the web server. BFF itself still sets the global `v1` prefix, so both configured bases include it.

### `bffServerFetch(token, path, init?)` — server-only

**File:** `apps/web/shared/lib/api/bff-server.ts`

```ts
bffServerFetch(token: string, path: string, init?: BffServerFetchInit): Promise<Response>
```

**Use in:** Server Components, Route Handlers (`app/api/**/route.ts`), `page.tsx`, `layout.tsx`

- Passes the JWT as the session-cookie value — `__Host-access_token` in production and `access_token` locally — read by the server from the request cookies
- Default `cache: 'no-store'` — always fetches fresh data
- Reuses the shared base transport (`bffPublicFetch`) for URL construction, timeout, and default request policy
- **Never import in `'use client'` files** — server transport only

Canonical callers:
- feature-owned authenticated API helpers such as `features/booking/api/booking.server.ts`, `features/booking/api/customer.server.ts`, `features/loyalty/api.server.ts`, and `features/platform/api/tenant-settings.server.ts`
- shell-owned route helpers under `shells/dashboard/**` when server-side composition needs BFF data
- Route Handlers (`app/api/bookings/route.ts`, etc.) — these proxy BFF calls for React Query's client-side refetch (the exceptions are `app/api/health/{live,ready}/route.ts`, the web service's own probes; `ready` checks the BFF through `shared/lib/health/check-bff-readiness`)

### `bffPublicFetch(path, init?)` — public server-only

**File:** `apps/web/shared/lib/api/bff-server.ts`

```ts
bffPublicFetch(path: string, init?: BffServerFetchInit): Promise<Response>
```

**Use in:** public or guest Server Components and Route Handlers that need the BFF base URL and centralized timeout/cache policy but do **not** authenticate with the dashboard cookie

- Builds `BFF_UPSTREAM_URL + path` on the web server
- Default `cache: 'no-store'`
- Default timeout via `AbortSignal.timeout(8000)` when no signal is provided
- Attaches the gateway transport headers (`X-Web-Internal-Key`, `X-Real-Client-Ip` and, in IAM mode, `Authorization`); a raw `fetch` lacks them and the BFF's `WebOnlyGuard` rejects it
- Use this instead of a raw `fetch(NEXT_PUBLIC_BFF_URL + ...)` whenever the call is server-side but not cookie-authenticated

Canonical callers:
- guest/public server helpers such as `features/booking/api/public.server.ts`
- public Route Handlers that proxy anonymous BFF calls (`app/api/bookings/attachments/signed-url/route.ts`, `app/api/platform/lead-form/submissions/route.ts`) and `features/platform/api.server.ts`

### `bffClient` — client-only axios instance

**File:** `apps/web/shared/lib/api/bff-client.ts`

**Use in:** React Query hooks (`features/**/hooks/use*.ts`), client-side mutations

- Browser sends the first-party session cookie automatically to same-origin `/v1` — no token parameter needed
- **Never import in Server Components or Route Handlers** — axios with `withCredentials` sends no cookies server-side

Canonical callers: feature-owned client hooks and mutations under `features/<domain>/hooks/` or shell-owned hooks under `shells/<surface>/hooks/`

React Query cache key shape: `[namespace, tenantId, ...params]` — `tenantId` always comes from `useTenant()`.

### `TenantProvider` / `useTenant()` — tenant context for client components

**File:** `apps/web/providers/tenant-provider.tsx`

- Server layouts (each `app/dashboard/<section>/layout.tsx`, `app/[slug]/my-account/layout.tsx`) decode the JWT → extract `tenantId` and `tenantSlug` → wrap children in `<TenantProvider tenantId={...} tenantSlug={...}>`
- Client hooks call `const { tenantId } = useTenant()` to scope React Query cache keys per tenant
- Replaced the old `configureBffClient` / `getTenantId()` singleton (deleted M13-S17), which had a first-render race condition: the hook read `getTenantId()` during render but `useEffect` ran after mount, so the first render always had `tenantId = ''`

### Route Handler proxy pattern

Some React Query hooks call `bffClient` against a local Next.js Route Handler (`/api/**`) rather than hitting `NEXT_PUBLIC_BFF_URL` directly. The Route Handler uses `bffServerFetch` to proxy the call with the server-side cookie. Use this pattern when the hook needs server-authorised data but runs in a client component and the BFF response may need to be filtered or shaped before reaching the browser.

In these cases: **the Route Handler owns the `bffServerFetch` call; the hook calls `bffClient` against the Route Handler's `/api/...` path.** Both sides must be updated together when the BFF route changes.

### Decision table

| Context | Helper to use | Why |
|---|---|---|
| `page.tsx` / `layout.tsx` (authenticated) | `bffServerFetch(token, path)` | Runs on server with cookie-authenticated BFF access |
| `page.tsx` / `layout.tsx` (public or guest BFF call) | `bffPublicFetch(path, init?)` | Runs on server, but auth is not the dashboard cookie |
| `app/api/**/route.ts` | `bffServerFetch(token, path)` or `bffPublicFetch(path, init?)` | Route Handler — choose by auth mode |
| `features/**/hooks/use*.ts` | `bffClient.get(path)` | Runs in browser; cookie sent automatically |
| `features/**/api/*.server.ts` fetchers | `bffServerFetch(token, path)` or `bffPublicFetch(path, init?)` | Called from `page.tsx` / Route Handlers |
| `'use client'` component | `bffClient` (via a hook) | Never call server transport helpers client-side |

---

## Google OAuth + JWT Flow

### Step 1 — Login initiation
```
BROWSER → GET /v1/auth/google
BFF → redirects to Google OAuth consent screen
      (scope: openid, email, profile)
      (callback: GOOGLE_CALLBACK_URL)
```

### Step 2 — Google callback
```text
Google → GET /v1/auth/google/callback?code=... (web origin; gateway forwards to BFF)
BFF:
  1. GoogleStrategy.validate(): verify the signed state, exchange the code for the profile (googleOAuthId, email, name)
  2. AuthControllerFlowService.handleGoogleCallback() branches on the state's loginType:
     → 'signup': self-signup branch, no backend lookup (see below)
     → 'staff': needs tenantSlug; resolve the tenant, look the email up as Staff in that tenant only → Step 4 (staff login, UC-022)
     → none: customer login; needs tenantSlug, the tenant whose hotsite the customer started from; finds or creates the Customer there (`POST /internal/customers`) → Step 4 (UC-021)
       (moving between already-linked tenants afterwards is `POST /auth/switch-tenant`; staff use `GET /auth/staff-tenants` + `POST /auth/switch-staff-tenant`)
     → no tenantSlug (staff or customer): redirect to /auth/error?reason=no-tenant
```

### Step 3 — Tenant selection (customers only) — **removed, `M13-S14`**
> **Descoped:** the pre-login `/select-tenant` chooser + `POST /auth/token { code, tenantSlug }` described here were **deleted as dead code** during `M13-S14`'s discovery session — confirmed unreachable from any shipped UI, since every customer login starts from a specific tenant's hotsite (which always supplies the tenant slug directly). `IssueTokenResponse` was removed from `@ikaro/types`. Multi-tenant customers are still fully supported — they log into whichever tenant's hotsite they started from, then use Step 5/UC-023 below to move between tenants they already belong to. See `docs/USE_CASES.md` UC-021's note for the full rationale.

### Step 4 — JWT issuance
```typescript
// apps/bff/src/features/auth/jwt-issuer.service.ts
export interface JwtPayload {
  sub: string; // Customer or Staff UUID
  tenantId: string;
  tenantSlug: string;
  tenantName: string; // so shells never need a separate profile fetch
  userName: string | null;
  role: ActorRole; // 'CUSTOMER' | 'STAFF' | 'MANAGER'
  locale: string;
}

issueToken(payload: JwtPayload): string {
  return this.jwt.sign(payload);
}
```

**JWT TTL:** 7 days (configured via `JWT_EXPIRES_IN` env var). No refresh tokens in MVP — user re-authenticates after expiry. The BFF issues it only as an **httpOnly cookie**, named `__Host-access_token` in production and `access_token` locally, never in the response body. The browser receives that cookie on the web origin through the same-origin `/v1` gateway, rather than from the BFF deployment hostname.

### Self-signup — the `type=signup` branch (UC-127, M26-S24)

`GET /v1/auth/google?type=signup` follows Steps 1 and 2 with a `signup` state (no tenant slug and no `returnTo`: both are dropped if sent). `handleGoogleCallback` takes the signup branch first, with no backend lookup and **no tenant JWT**. An unverified Google email (`profile.emails[0].verified`, the v3 userinfo's `email_verified`) redirects to `/ikaro-trial/account-unverified` and sets no cookie; otherwise `{ email, name, googleSub }` goes into the signup-session cookie and the browser lands on `/ikaro-trial/signup`. The two signup cookies are `signup_session` and `signup_resend` (`__Host-` prefix in production): JWTs on the same `JWT_SECRET` with their own `aud` (`signup-session`, `signup-resend`), `httpOnly`, `SameSite=Lax`, 30 minutes (`features/auth/signup-session.service.ts`). A signup cookie has no `sub`, `tenantId` or `role`, so it can never authenticate as a session. The routes that read it and the orchestration (`features/platform/signup.service.ts`: validate, reserve, provision, release only after a definitive 4xx) are in `docs/API_CONTRACTS.md` § Billing — Public Signup API (BFF, no JWT).

### Step 5 — Tenant switch (UC-023, customer; and the equivalent staff flow)
```
POST /auth/switch-tenant { targetTenantId: uuid }
  → validates: customer has a Customer record in the requested tenant
  → issues new JWT with the new tenantId/tenantSlug
  → invalidates nothing (previous JWT remains valid until TTL — acceptable for MVP)
```
Staff have the analogous `POST /auth/switch-staff-tenant`, driven by `GET /auth/staff-tenants` and the `/select-staff-tenant` screen — staff are multi-tenant-capable since `M13-S13` (see `docs/TENANT_ISOLATION_STRATEGY.md`).

---

## Request Lifecycle (Protected Endpoints)

Every request to a protected BFF endpoint passes through this chain:

> **Updated (`TD35`, same-origin gateway):** authenticated browser calls no longer send `Authorization`/`X-Tenant-Slug` headers (the tenant-scoped public/guest calls — `/public/services*`, the public chatbot and lead-form routes, `POST /bookings`, the schedule availability reads — still send `X-Tenant-Slug`, `apps/web/features/booking/api/public.ts`, because they have no session to carry the tenant; other `/public/*` routes — signup, public billing prices/webhook, the path-slug manifest — do not read it). It calls `/v1/*` on the web origin; the gateway forwards the host-only session cookie to BFF. This keeps the JWT out of client JavaScript and works when web and BFF use unrelated hosts. `TenantProvider` is populated server-side from the session JWT.

```
Browser
  │  Cookie: __Host-access_token=<JWT> (production; httpOnly, sent automatically)
  │  GET /v1/* on the web origin → gateway → BFF
  │  X-Correlation-ID: <uuid-v7>  (optional — generated by BFF if absent)
  ▼
CorrelationMiddleware (Express middleware — runs before every Guard, so even a rejected request has an id)
  │  Reads X-Correlation-ID (only an already-valid UUIDv7 is accepted) or generates uuidv7()
  │  Attaches to request context
  │  Sets X-Correlation-ID on response header
  ▼
WebOnlyGuard (global, registered first)
  │  Rejects any caller that is not ikaro-web: X-Web-Internal-Key must match WEB_INTERNAL_KEY
  │  (constant-time compare). No @Public() escape hatch — only @BypassWebOnlyGuard() (health probes; the billing webhooks need none, they arrive through the web gateway, which sends the shared-secret header)
  ▼
AppThrottlerGuard
  │  Rate limit per route (see Rate Limiting) — rejects over-limit requests before any JWT work
  ▼
JwtAuthGuard (passport-jwt)
  │  Extracts JWT from the access_token cookie first; the Bearer header is only a fallback
  │  (it normally carries the Cloud Run IAM identity token, not the session JWT)
  │  Verifies signature with JWT_SECRET
  │  Verifies expiry
  │  Extracts payload → { sub, tenantId, tenantSlug, tenantName, userName, role, locale }
  │  Attaches to request as req.user
  │  → 401 if invalid/missing/expired
  ▼
TenantGuard
  │  Reads X-Tenant-Slug header IF PRESENT — authenticated browser calls no longer send it
  │  post-S17, so for them this guard is effectively a no-op (`if (!tenantSlug) return true`);
  │  authenticated tenant scoping is carried by the JWT/cookie. Tenant-scoped public/guest calls still
  │  send the header, and those public controllers resolve the tenant from it (the guard skips them).
  │  → 403 AUTH_TENANT_MISMATCH only if a caller supplies a mismatched header explicitly
  ▼
RolesGuard (only on routes decorated with @Roles())
  │  Reads req.user.role
  │  Compares with allowed roles from @Roles() decorator
  │  → 403 AUTH_FORBIDDEN if role insufficient
  ▼
ActiveStaffGuard (skipped on @Public() routes)
  │  For a staff caller, asks the backend whether the staff member is still active
  │  → rejects a deactivated staff member's still-valid JWT
  │  A route marked @AdmitTenantDenial() (only GET /v1/billing/access) also admits the one typed
  │  403 BILLING_TENANT_SUSPENDED that call gets from a tenant with a purge requested; a deactivated
  │  staff member and every other error are still refused
  ▼
(no tenant-access guard — the BFF makes no entitlement or suspension decision since M25-S33; the backend guard
  on the real call is the only enforcement point, and the BFF forwards its typed 403, BILLING_FEATURE_NOT_ENTITLED or
  BILLING_TENANT_SUSPENDED, unchanged — see docs/ENGINEERING_RULES_SHARED.md § Tenant access enforcement — the
  declarative choke points)
  ▼
RequestInterceptor
  │  Runs after the Guards, so req.user is populated: adds tenantId/actor to OTel span attributes
  │  and log enrichment (it never runs for a Guard-rejected request — see its own comment)
  ▼
Controller method
  │  Calls BackendHttpService with the domain command
  ▼
BackendHttpService
  │  Builds request to BACKEND_INTERNAL_URL
  │  Injects headers:
  │    X-Tenant-ID:       req.user.tenantId
  │    X-Correlation-ID:  req.correlationId
  │    X-Actor-ID:        req.user.sub
  │    X-Actor-Type:      'CUSTOMER' if req.user.role === 'CUSTOMER' else 'STAFF'
  │    X-Actor-Role:      req.user.role
  ▼
Backend (internal Cloud Run — not public)
  │  Returns response
  ▼
ErrorFilter
  │  If backend returns 4xx/5xx: re-emits as RFC 9457 ProblemDetail
  │  If backend is unreachable (timeout / no response): returns 503 BFF_UPSTREAM_UNAVAILABLE
  ▼
Browser
```

> **Updated (`TD23-S18`):** `ErrorFilter` (renamed from `ErrorInterceptor`) is a global NestJS `ExceptionFilter` (`@Catch()` + `APP_FILTER`), not an `Interceptor` — it's drawn at the bottom of this diagram because that's where it formats the final response, but it actually catches exceptions thrown by *any* step above, including `JwtAuthGuard`/`TenantGuard`/`RolesGuard`, not just backend response errors. The original `Interceptor`-based version of this class could not see Guard-thrown exceptions at all — NestJS runs Guards before Interceptors, so an interceptor-based `catchError` structurally never receives them. See `docs/ANTI_PATTERNS.md` for the general rule this drove.

---

## Backend HTTP Service

The `BackendHttpService` is the class that BFF feature code uses to call the backend. It prevents tenant headers from being forgotten on any call. The one exception is `BackendInternalClient` (`shared/http/backend-internal-client.ts`), the singleton used by `ActiveStaffGuard`, which cannot inject the request-scoped service and takes the request as an argument instead.

**A caller-supplied value interpolated into a backend path is encoded:** `` `/internal/tenants/by-slug/${encodeURIComponent(slug)}` ``. Express decodes `%2f` in a route param, so an unencoded slug such as `../<uuid>` walks to another route (M25-S33: a Critical in the manifest handler and in `findTenantBySlug`). Pin it with a spec that passes `../<uuid>` and asserts the encoded path. `docs/ANTI_PATTERNS.md` carries the row.

```typescript
// apps/bff/src/shared/http/backend-http.service.ts
@Injectable({ scope: Scope.REQUEST })
export class BackendHttpService {
  private readonly baseUrl: string;

  constructor(
    private readonly http: HttpService,  // @nestjs/axios
    private readonly config: ConfigService,
    @Inject(REQUEST) private readonly req: Request,
  ) {
    this.baseUrl = this.config.getOrThrow<string>('BACKEND_INTERNAL_URL');
  }

  private headers(): Record<string, string> {
    return {
      ...buildBackendHeaders(this.req),   // X-Tenant-ID, X-Correlation-ID, X-Actor-ID/Type/Role — see shared/http/backend-headers.ts
      'X-Internal-Key': this.config.getOrThrow('INTERNAL_API_KEY'),
    };
  }

  // get / post / patch / put / delete use headers() (JWT actor);
  // getWithoutTenant / postWithoutTenant use tenantlessHeaders() (X-Internal-Key + X-Correlation-ID, no tenant header:
  // the tenant-access read, the provider webhook and the signup flow's calls);
  // getForPublic / postForPublic / patchForPublic use publicHeaders(tenantId) (X-Tenant-ID + X-Internal-Key only).
  async get<T>(path: string, params?: Record<string, unknown>): Promise<T> {
    return this.call(
      this.http.get<T>(`${this.baseUrl}${path}`, { headers: this.headers(), params, timeout: 10_000 }),
    );
  }

  // Every method wraps its request in call():
  //   backend responded 4xx/5xx -> rethrown as HttpException(response.data, response.status)
  //   no response (timeout / connection error) -> 503 BFF_UPSTREAM_UNAVAILABLE
  private async call<T>(observable: Observable<AxiosResponse<T>>): Promise<T> { /* ... */ }
}
```

In production (`BACKEND_AUTH_MODE=iam`) a singleton `BackendAuthInterceptor` (`apps/bff/src/shared/http/backend-auth.interceptor.ts`) registers one axios request interceptor on the shared axios instance. For requests whose origin matches `BACKEND_INTERNAL_URL` it sets `Authorization: Bearer <Google identity token>` (audience `BACKEND_AUDIENCE`, defaulting to the backend URL), obtained through the `IIdentityTokenProvider` port (`GoogleIdentityTokenProvider` adapter) so Cloud Run's IAM invoker check passes. It lives outside the request-scoped service so it registers once, not per request.

**Timeout:** 10 seconds per call. If the backend does not respond within 10 s (or the connection fails), the BFF returns `503 BFF_UPSTREAM_UNAVAILABLE` with the correlationId so the ops team can trace the slow request.

**No response cache:** the BFF caches nothing. Every call goes to the backend, including the by-slug tenant read that each public route starts from (`withPublicTenant`, the hotsite manifest): one extra hop per public request, and a renamed slug resolves at once. M25-S16 briefly added an opt-in `cache: { key, ttlMs }` option, a `BffCache` port and an in-memory adapter so the tenant-access guard and the controller could share that read; M25-S33 removed the guard and, with it, the cache layer. A cache for a hot read returns only with a measured need and goes behind a port provided by DI.

**Public POST variant:** `postForPublic(path, body, tenantId, timeoutMs = 10_000)` is the unauthenticated (guest/hotsite) counterpart of `post`, built on the tenant id instead of a JWT actor. Its `timeoutMs` is a per-call timeout override: the chatbot message endpoint passes a longer value because a real LLM completion can outlast the usual 10 seconds. `postWithoutTenant(path, body, timeoutMs = 10_000)` takes the same override: it is the call for a caller with no user and no tenant (the provider webhook, and the signup flow's `validate` call, which raises it to 15 s because it verifies Turnstile).

---

## Error Passthrough Contract

`ErrorFilter` (referenced in the Request Lifecycle diagram above; a global NestJS `ExceptionFilter`, not an `Interceptor` — see the note under that diagram) re-emits every backend 4xx/5xx as an RFC 9457 `ProblemDetail` without altering its `code`, `field`, `params`, or `violations[]` — the BFF is structurally a passthrough for these fields, never a place that re-derives or discards them (TD23). This passthrough behavior already existed before TD23 (confirmed during that TD's discovery); TD23's work was populating what actually gets passed through (backend contexts previously emitted no `code` at all), not fixing the passthrough mechanism itself.

**`Retry-After` is set by the filter, not carried over from the backend.** `BackendHttpService.call` re-throws a backend error as `new HttpException(response.data, response.status)` — status and body cross the BFF unchanged, headers do not. So the shared `BaseErrorFilter` (`packages/nestjs-http`, the base of both apps' `ErrorFilter`) sets `Retry-After: 1` on every 503 it renders; a throttled `429` gets its own `Retry-After` (the seconds left in the limiter's window) from `AppThrottlerGuard` (M26-S24). A backend `503 AUTH_TRANSACTION_CONTENTION` (a lock wait over 2s or a deadlock abort, M23-S49) therefore leaves the BFF with the same status, code and `Retry-After`, as does the BFF's own `BFF_UPSTREAM_UNAVAILABLE`. The BFF does not retry a backend call itself; the 10s `BackendHttpService` timeout sits above the backend's 2s per-lock timeout, and the web's own 8s call budget is the tighter limit.

Because it's an `ExceptionFilter` and not an `Interceptor`, `ErrorFilter` also catches — and logs `error.code` for — exceptions thrown by any of the guards above it in the pipeline (`JwtAuthGuard`, `TenantGuard`, `RolesGuard`, `ActiveStaffGuard`), not just errors surfaced from `BackendHttpService`'s call to the backend.

The BFF also originates its own errors — guest-token failures, guard rejections (`RolesGuard`, `ActiveStaffGuard`, dev-login guards), tenant-not-registered checks — through the same canonical envelope, using `throwProblemDetail()` (`apps/bff/src/shared/http/problem-detail.ts`, which wraps `@ikaro/nestjs-http`'s implementation and narrows the allowed `code` type to `BffThrowableCode` — only the origins a BFF site is actually permitted to throw: `BffErrorCode`, `AuthErrorCode`, `GenericErrorCode`, the single reused `StaffErrorCode.DEACTIVATED`, and the two signup codes the BFF itself throws, `SignupErrorCode.RATE_LIMITED` and `SignupErrorCode.TRIAL_NOT_AVAILABLE`). No BFF-originated error uses a different shape from what the backend emits — exactly one `ProblemDetail` shape reaches the client regardless of which layer raised it.

Full pattern (code catalog, naming convention, frontend resolver, "adding a new error" checklist): `docs/ENGINEERING_RULES_SHARED.md` § Exception handling & i18n pattern. Full discovery/rollout history: `docs/ENGINEERING_RULES_SHARED.md`.

---

## Public vs Protected Routes

> **`Tenant header` column** — see the Request Lifecycle note above; authenticated browser calls haven't sent `X-Tenant-Slug` since `M13-S17`, so the authenticated rows below say "No" (older ones may still say "X-Tenant-Slug" as a historical artifact). The tenant-scoped public/guest rows (`/public/services*`, the chatbot and lead-form routes, `POST /bookings`, the schedule availability reads) still require it: the web sends it and the public controllers read it to resolve the tenant (`withPublicTenant`, `400 TENANT_SLUG_HEADER_REQUIRED` when missing). The other `/public/*` rows (signup, billing prices/webhook, the path-slug manifest, published hotsites) are marked "No" and do not read it.

| Route | Auth required | Tenant header | Roles |
|---|---|---|---|
| `GET /auth/google` | No | No | — |
| `GET /auth/google/callback` | No | No | — |
| `GET /auth/logout` | No | No | — |
| `POST /auth/switch-tenant` | JWT | No | CUSTOMER |
| `GET /auth/staff-tenants` (each tenant carries a per-tenant `operational` flag from the backend access read, `auth-tenant-login.flow.ts`) | JWT | No | STAFF \| MANAGER |
| `POST /auth/switch-staff-tenant` | JWT | No | STAFF \| MANAGER |
| `GET /auth/session` | JWT | No (X-Tenant-Slug forwarded if given, `TenantGuard`-checked) | any (branches on JWT role internally) |
| `POST /auth/dev-login` | No (dev only) | No | — |
| `POST /auth/dev-signup-session` (sets the signup-session cookie without Google; same gates as `dev-login`, M26-S24) | No (dev only) | No | — |
| `GET /billing/access` (the tenant's access state, role-reduced per `packages/types/src/billing.dto.ts`; no `@Roles`, so every authenticated role may read it, including while the tenant is suspended; the tenant comes from the JWT; no BFF cache, the backend port keeps its own) | JWT | No | any |
| `GET /billing/summary` (UC-117, M26-S14), `GET /billing/charges` (UC-117, M26-S14), `GET /billing/plan` and `POST /billing/plan/preview` (UC-136, M26-S17), `PUT /billing/plan` and `POST /billing/plan/confirm` (UC-136, M26-S19b) | JWT | No | MANAGER |
| `GET /billing/identity`, `PUT /billing/identity` (UC-118, M26-S16) | JWT | No | MANAGER |
| `POST /billing/charges/:chargeId/payment-link`, `POST /billing/charges/:chargeId/payment-return` (UC-119, M26-S15) | JWT | No | MANAGER |
| `POST /billing/cancel` (UC-133), `POST /billing/reactivate` (UC-134), `POST /billing/discard` (UC-141, M27) | JWT | No | MANAGER |
| `GET /billing/operator/context`, `GET /billing/operator/accounts`, `POST /billing/operator/accounts/:tenantId/{suspend,unsuspend,grace,delete,purge/retry}`, `PUT /billing/operator/accounts/:tenantId/exempt`, `GET`/`PUT /billing/operator/prices`, `POST /billing/operator/prices/adjust`, `POST /billing/operator/prices/:featureKey/:countryCode/:tier/versions` (the platform owner's routes, M26-S42 and M27; a pure forward: the backend's `PlatformOwnerGuard` answers `404` to every other tenant, and `context` answers `false` instead) | JWT | No | MANAGER |
| `GET /public/billing/prices` (UC-128, M26-S23) | No (`@Public()`) | No | — |
| `POST /public/billing/webhooks/asaas` (UC-114, M26-S04; `@Public()` and `@SkipThrottle()`, authenticated by the provider's `asaas-access-token` header checked in the BFF, not by a JWT) | No | No | — |
| `GET /public/platform/manifest/:slug` | No | No (slug is the path param) | — |
| `GET /public/platform/published-hotsites` | No | No | — |
| `GET /public/signup/slug-availability`, `GET /public/signup/session`, `POST /public/signup/tenant` (UC-127, UC-128; the last two need the signup-session cookie) | No (`@Public()`; the session routes answer `401` without the cookie) | No | — |
| `POST /public/signup/resend` (UC-127 A10: resends the first-manager invitation; needs the `signup_resend` credential cookie set by the `201`, else `401`) | No (`@Public()`) | No | — |
| `GET /public/platform/chatbot/status`, `POST /public/platform/chatbot/messages` | No | X-Tenant-Slug | — |
| `GET /public/platform/lead-form/:slug`, `POST /public/platform/lead-form/:slug/submissions` | No | X-Tenant-Slug | — |
| `GET /public/services` | No | X-Tenant-Slug | — |
| `GET /public/services/by-slug/:publicSlug` (published service detail page; one 404 for unknown, other-tenant, unpublished or inactive) | No | X-Tenant-Slug | — |
| `GET /public/services/:id/resource-options`, `/quote`, `/intake-schema` | No | X-Tenant-Slug | — |
| `GET /services` (authenticated, includes inactive) | JWT | No | STAFF \| MANAGER |
| `GET /services/:id`, `GET /services/:id/edit-view`, `GET /services/:id/intake-schema` | JWT | No | STAFF \| MANAGER |
| `POST /services`, `PATCH /services/:id`, `DELETE /services/:id` (deactivate), `PATCH /services/:id/activate` | JWT | No | STAFF \| MANAGER |
| `PATCH /services/:id/public-page` (publish switch and public profile; image upload stays MANAGER-only) | JWT | No | STAFF \| MANAGER |
| `PATCH /services/:id/resource-requirements`, `PUT /services/:id/legs`, `PATCH /services/:id/booking-policy`, `POST /services/:id/intake-schema` | JWT | No | STAFF \| MANAGER |
| `GET /schedule/availability`, `GET /schedule/availability/summary` | No | X-Tenant-Slug | — |
| `GET /schedule/day-grid` | JWT | No | MANAGER |
| `GET`/`POST /schedule/closures`, `DELETE /schedule/closures/:id`; `GET`/`POST /schedule/openings`, `DELETE /schedule/openings/:id` | JWT | No | STAFF \| MANAGER |
| `POST /bookings` | No (guest) | X-Tenant-Slug | — (public) |
| `POST /bookings/authenticated` | JWT | No | CUSTOMER |
| `POST /bookings/staff` (UC-108) | JWT | No | STAFF \| MANAGER |
| `POST /bookings/attachments/signed-url` | No | No | — (public) |
| `GET /bookings` | JWT | No | STAFF \| MANAGER \| CUSTOMER (own only) |
| `GET /bookings/:id` | JWT | No | STAFF \| MANAGER \| CUSTOMER (own only, else 404) |
| `PATCH /bookings/:id/cancel`, `PATCH /bookings/:id/reschedule` | JWT | No | CUSTOMER \| STAFF \| MANAGER |
| `PATCH /bookings/:id/approve`, `/reject`, `/request-info`, `/complete` | JWT | No | STAFF \| MANAGER |
| `PATCH /bookings/:id/submit-info` | JWT | No | CUSTOMER |
| `PATCH /bookings/:id/submit-info/guest`, `GET /bookings/:id/guest` (BFF-only) | No (guest token in query) | No | — |
| `POST /bookings/:id/no-show` | JWT | No | STAFF \| MANAGER |
| `POST /bookings/:id/no-show/correct` | JWT | No | MANAGER |
| `GET /recurring-booking-schedules`, `GET /recurring-booking-schedules/:id`, `POST /recurring-booking-schedules`, `POST /recurring-booking-schedules/:id/end` | JWT | No | CUSTOMER \| STAFF \| MANAGER (own only for CUSTOMER) |
| `POST /recurring-booking-schedules/:id/approve`, `/reject` | JWT | No | STAFF \| MANAGER |
| `POST /availability-alerts`, `GET /availability-alerts`, `GET`/`PATCH`/`DELETE /availability-alerts/:id` | JWT | No | CUSTOMER |
| `GET /scheduling-exceptions`, `GET /scheduling-exceptions/count` (sidebar badge), `GET /scheduling-exceptions/by-booking/:bookingId` (booking decision panel), `POST /scheduling-exceptions/resolve`, `POST /scheduling-exceptions/dismiss` | JWT | No | MANAGER |
| `GET /resources`, `GET /resources/staff-options` (BFF-only), `GET /resources/:id`, `POST /resources`, `PATCH /resources/:id`, `DELETE /resources/:id`, `POST /resources/:id/reactivate` | JWT | No | MANAGER |
| `GET /customers/me`, `PATCH /customers/me`, `GET /customers/tenants` (each tenant carries a per-tenant `operational` flag, `customers.controller.ts`) | JWT | No | CUSTOMER |
| `GET /customers` (search), `GET /customers/:customerId` | JWT | No | STAFF \| MANAGER |
| `GET /customers/:customerId/loyalty` (composite) and its `/balance`, `/entries`, `/redemptions` sub-routes | JWT | No | STAFF \| MANAGER |
| `GET /loyalty/balance`, `/loyalty/entries`, `/loyalty/redemptions` | JWT | No | CUSTOMER |
| `POST /loyalty/redeem` | JWT | No | STAFF \| MANAGER |
| `GET /tenants/settings` | JWT | No | STAFF \| MANAGER |
| `PATCH /tenants/settings`, `PATCH /tenants` (rename), `GET /tenants/chatbot/cap-status` | JWT | No | MANAGER |
| `GET`/`PATCH /tenants/hotsite`, `POST /tenants/hotsite/{publish,unpublish}`, hotsite image/gallery routes | JWT | No | MANAGER |
| `GET /tenants/hotsite/templates`, `POST /tenants/hotsite/templates/:templateId/apply` (pure: returns the draft content, persists nothing) | JWT | No | MANAGER |
| `GET /tenants/lead-form/config` | JWT | No | MANAGER |
| `GET /tenants/lead-form/status`, `/submissions`, `/submissions/filter-options`, `/submissions/:id` | JWT | No | STAFF \| MANAGER |
| `GET /staff`, `GET /staff/:id`, `POST /staff/invite`, `PATCH /staff/:id`, `PATCH /staff/:id/deactivate`, `PATCH /staff/:id/activate` | JWT | No | MANAGER |
| `GET /staff/me` | JWT | No | STAFF \| MANAGER |
| `GET /health/live`, `GET /health/ready` (served under the global `v1` prefix, i.e. `/v1/health/*`) | No | No | — (never throttled) |

> **No cron routes in the BFF.** The `/cron/*` trigger endpoints live in the backend (`InternalApiGuard`, local/manual path only); in production Cloud Scheduler publishes straight to the `cron-*` Pub/Sub topics. All routes above sit under the global `/v1` prefix (`main.ts`). Authoritative source: the `*.controller.ts` files under `apps/bff/src/features/`.

> **Guest booking:** `POST /bookings` is `@Public()` and callable without a JWT; a guest identifies themselves through the body's `contactEmail`/`contactName`/`contactPhone` (`RequestBookingBodySchema`, `apps/bff/src/features/booking/bookings.schemas.ts`). It is always a guest booking: the BFF inspects no session or header and forwards no actor; a signed-in customer uses `POST /bookings/authenticated`. Tenant identification comes from `X-Tenant-Slug`.

---

## Rate Limiting

**Only active in staging/production.** `AppThrottlerGuard.shouldSkip()` (`apps/bff/src/shared/guards/app-throttler.guard.ts`) no-ops the entire guard unless `APP_ENV` is `staging` or `production` — rate limiting only ever protects a real deployed environment, and `local` (the default when `APP_ENV` is unset, which covers both a developer's machine and CI — nothing sets `APP_ENV` in the Playwright/E2E jobs) was never a target. Without this gate, the blanket default tier applies to every BFF call from every parallel E2E worker sharing one CI runner IP — genuinely exceeded by ordinary test traffic, not abuse (this broke CI twice during M17-S30's own PR before the gate was added).

Single default per-IP tier (2026-07-18 simplification, M17-S30) — no separate authenticated/JWT-`sub` tier; identity-keyed limiting was dropped as unneeded complexity at this project's MVP scale:

```typescript
// app.module.ts
ThrottlerModule.forRoot([
  {
    ttl: 60_000,     // 1 minute window
    limit: 60,       // 60 requests/min per IP, applies to every route by default
  },
]),
```

`ThrottlerGuard` (as `AppThrottlerGuard`) must be bound globally (`APP_GUARD`) — registering the module alone does not enforce anything.

| Scope | Limit | Notes |
|---|---|---|
| Default (every route not listed below) | 60/min per IP | |
| `/auth/*` (whole controller) | 10/min per IP | Brute-force insurance on OAuth/tenant-switching |
| `/auth/dev-login` | unlimited (`@SkipThrottle()`) | Already hard-gated by `ENABLE_DEV_AUTH=true` + blocked outright when `APP_ENV=production` — never reachable by real traffic, so exempting it from the `/auth/*` tier doesn't weaken brute-force protection. Without this, CI's own dev-login test-helper (called once per E2E test, all from one runner IP) exhausts the bucket and every subsequent test fails at setup |
| `/public/signup/tenant` | 10/min per IP | The signup `POST`; answers `SIGNUP_RATE_LIMITED` (`@ThrottleErrorCode`). The hard controls are Turnstile and the trial rule, not this limit |
| `/public/signup/resend` | 10/min per IP | Same tier and `SIGNUP_RATE_LIMITED` answer as the signup `POST` |
| `/public/signup/slug-availability` | 30/min per IP | `Cache-Control: no-store` |
| `/auth/dev-signup-session` | unlimited (`@SkipThrottle()`) | Gated like `dev-login` (`ENABLE_DEV_AUTH`, refused in production) |
| `/bookings/attachments/signed-url` | 10/min per IP | `@Public()` — no auth at all, so IP-based limiting is the only throttle available |
| `/health/*` | unlimited (`@SkipThrottle()`) | Health checks must never be throttled |

**Public vs. authenticated endpoints that mint something costly (signed URLs, tokens):** only `@Public()` routes need a tighter override. `POST /tenants/hotsite/images/signed-url` (and `read-signed-url`) also mint GCS signed URLs but sit behind `@Roles('MANAGER')` — a full JWT + tenant-scoped role check is already a stronger gate than any IP-based count (abuse requires a real, accountable manager account, not "anyone on the internet"), so it correctly stays on the 60/min default rather than getting its own tier.

**Updated (`TD38`, staging):** the throttle key is the client IP, resolved via `apps/bff/src/shared/http/client-ip.ts`. The original CF-Connecting-IP/rightmost-XFF guessing logic described here in earlier revisions turned out to be unfixable in place — every real caller reaches BFF through `ikaro-web`'s same-origin gateway, which opens a *new* connection from `ikaro-web` itself, so neither header ever carried the real browser IP to begin with (verified live in M17-S27/PR #281: a real staging request from a known IP resolved to a Google Cloud–owned address, not the requester's). TD38 fixes this at the root instead of patching the derivation: BFF's Cloud Run ingress is locked to internal-only with its `allUsers` public invoker grant removed (staging only as of this writing — see `plan/M17-CLOUD-DEPLOY.md` for prod status), so the only caller left is `ikaro-web` itself. `ikaro-web` resolves the real client IP on the genuinely trustworthy browser→web hop (via the shared `@ikaro/http-utils` package) and forwards it as a trusted `X-Real-Client-Ip` header; BFF now just reads that header directly instead of re-deriving anything from raw proxy headers.

On limit exceeded: `429` with the standard RFC 9457 Problem Detail envelope, `code: AuthErrorCode.RATE_LIMITED` (a route can answer its own code with `@ThrottleErrorCode`: the signup `POST` answers `SIGNUP_RATE_LIMITED`), a `Retry-After` header (seconds until the limiter lets the client in again), pt-BR message. Known accepted limitation: counters are in-memory per Cloud Run instance, not shared across instances — acceptable at MVP scale (`max_instances` capped low); Redis (`td/TD08-AUDIT-REMEDIATION-BACKLOG.md` AUD-032) is the documented scale-up path, not built now.

---

## Environment Variables

| Variable | Source | Description |
|---|---|---|
| `NODE_ENV` | Cloud Run env | `development` (default) \| `staging` \| `production` \| `test` |
| `APP_ENV` | Cloud Run env | `local` (default) \| `staging` \| `production` — separate from `NODE_ENV`; `ENABLE_DEV_AUTH=true` is refused when `APP_ENV=production` |
| `PORT` | Cloud Run env | `3002` (local) — Cloud Run sets this automatically |
| `BACKEND_INTERNAL_URL` | Cloud Run env | Internal Cloud Run URL of the backend service (e.g. `https://ikaro-backend-xyz-uc.a.run.app`) |
| `JWT_SECRET` | Secret Manager | Signing secret for JWTs — must be ≥ 64 chars |
| `JWT_EXPIRES_IN` | Cloud Run env | `7d` |
| `GOOGLE_CLIENT_ID` | Secret Manager | OAuth client ID from Google Console |
| `GOOGLE_CLIENT_SECRET` | Secret Manager | OAuth client secret from Google Console |
| `FRONTEND_URL` | Cloud Run env | Web app URL used for post-login redirects (default `http://localhost:3000`) |
| `ALLOWED_ORIGINS` | Cloud Run env | CORS allow-list (default `http://localhost:3000`) |
| `ENABLE_DEV_AUTH` | Cloud Run env | Optional; `true` enables `POST /auth/dev-login` (local and staging E2E only, startup fails under `APP_ENV=production`) |
| `INTERNAL_API_KEY` | Secret Manager | Shared secret with the backend, min 32 chars |
| `WEB_INTERNAL_KEY` | Secret Manager | Shared secret with `ikaro-web`, min 32 chars, checked by `WebOnlyGuard` on every request |
| `ASAAS_WEBHOOK_TOKEN` *(built, M26-S04)*, `STRIPE_WEBHOOK_SECRET` *(env entry and secret wiring built, M28-S03; the route arrives with M28-S06)* | Secret Manager | Verify the provider webhooks on the `@Public()` + `@SkipThrottle()` routes reached through the web gateway (Asaas token header compared timing-safe; Stripe signature on the raw body). Sandbox and live are separate entries; the full secret list (`ASAAS_API_KEY`, `STRIPE_SECRET_KEY` live on the backend) is in `docs/ENGINEERING_RULES_INFRA.md` § Billing configuration (partly built) |
| `BACKEND_AUTH_MODE` | Cloud Run env | `none` (default) \| `iam`; must be `iam` when `NODE_ENV=production` |
| `BACKEND_AUDIENCE` | Cloud Run env | Optional URL used as the identity-token audience when `BACKEND_AUTH_MODE=iam` (defaults to the backend URL) |
| `GOOGLE_CALLBACK_URL` | Cloud Run env | `https://ikaro.online/v1/auth/google/callback` (prod; web-origin gateway) |
| `LOG_LEVEL` | Cloud Run env | `DEBUG` \| `INFO` (default) \| `WARN` \| `ERROR` \| `VERBOSE` |
| `LOG_VENDOR` | Cloud Run env | `gcp` (default, Cloud Logging format — `packages/observability/src/gcp-log-vendor-formatter.ts`) \| `none` |
| `GCP_PROJECT` | Cloud Run env | Optional GCP project id; Terraform sets it on `ikaro-bff` in both environments |
| `OTEL_TRACES_SAMPLER_ARG` | Cloud Run env | Trace sampling ratio, 0–1, default `1.0`; prod sets `0.1` on `ikaro-bff` |
| `OTEL_SDK_DISABLED` | Cloud Run env | Optional. Unset: disabled when `APP_ENV=local`, enabled on staging/production. Set: only the exact string `true` disables (`packages/observability/src/otel-sdk-disabled.ts`) |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Not Terraform-set | Falls back to the hardcoded `http://localhost:4318/v1/traces` (`packages/observability/src/otel-tracing.ts`; the env schema's own default is the bare `http://localhost:4318`) — correct because the otel-collector sidecar (M17-S34) shares this instance's network namespace |
| `SERVICE_NAME` | Not Terraform-set | Falls back to the literal `'ikaro-bff'` passed into `bootstrapTracing('ikaro-bff')` (`apps/bff/src/tracing.ts`) |

**Local `.env.local` values:**
```bash
NODE_ENV=development
PORT=3002
BACKEND_INTERNAL_URL=http://localhost:3001
JWT_SECRET=local-dev-jwt-secret-replace-with-at-least-64-chars-padding-here
JWT_EXPIRES_IN=7d
GOOGLE_CLIENT_ID=<from-google-console>
GOOGLE_CLIENT_SECRET=<from-google-console>
GOOGLE_CALLBACK_URL=http://localhost:3000/v1/auth/google/callback
INTERNAL_API_KEY=<openssl rand -hex 32>   # min 32 chars, identical to the backend's
WEB_INTERNAL_KEY=<openssl rand -hex 32>   # min 32 chars, identical to apps/web's
```

The full schema is `apps/bff/src/config/env.validation.ts`; `apps/bff/.env.example` has safe local defaults.

---

## Deployment

Terraform owns the deployed service: `module "cloudrun_bff"` in `infra/terraform/envs/{staging,prod}/main.tf` (module `modules/cloudrun-service`); images are built and rolled out by the deploy workflows (§ CI/CD). Do not deploy by hand with `gcloud run deploy` (`infra/terraform/README.md` § Gotchas, traffic pin).

| Property | Staging | Production |
|---|---|---|
| **Service name** | `ikaro-bff` | `ikaro-bff` (projects differ) |
| **Region** | `southamerica-east1` | `southamerica-east1` |
| **Ingress** | `INGRESS_TRAFFIC_INTERNAL_ONLY` (TD38: reached only by `ikaro-web`, via IAM + shared secret) | `INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER` (not yet locked down like staging); prod is still bootstrap scaffolding, not live |
| **Host** | the service's `*.run.app` URL, called by `ikaro-web` | `bff.ikaro.online` (prod edge module; unreachable until `enable_edge` and go-live) |
| **Egress** | `ALL_TRAFFIC` through the VPC | `ALL_TRAFFIC` through the VPC |
| **Port / health** | `3002`; `/v1/health/ready`, `/v1/health/live` | same |
| **Memory / CPU** | 512 Mi / 1 (module defaults) | same |
| **Min / max instances** | 0 / 20 (`bff_max_instances`) | 0 / 20 |
| **Service account** | `ikaro-bff@<project>` | `ikaro-bff@<project>` |
| **Sidecar** | OTel collector | OTel collector |

**Secrets** (Secret Manager, injected by Terraform `secret_env_vars`): `JWT_SECRET`, `INTERNAL_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `WEB_INTERNAL_KEY`, `ASAAS_WEBHOOK_TOKEN`, `STRIPE_WEBHOOK_SECRET`.

**Plain env vars** set by Terraform: `NODE_ENV=production`, `APP_ENV`, `GCP_PROJECT`, `BACKEND_INTERNAL_URL` (the backend module's `service_uri`), `GOOGLE_CALLBACK_URL`, `ALLOWED_ORIGINS`, `FRONTEND_URL`, `BACKEND_AUTH_MODE=iam`; staging also `ENABLE_DEV_AUTH=true` and `LOG_LEVEL=DEBUG`; prod also `OTEL_TRACES_SAMPLER_ARG=0.1`.

---

## CI/CD

The BFF has no workflow of its own; it runs through the shared pipelines described in `docs/CI_CD_PIPELINE.md`. Summary:

| Stage | Workflow | What runs |
|---|---|---|
| PR gate | `pr-quality.yml`, `pr-tests.yml` | ESLint, `tsc --noEmit`, unit and component tests, Gitleaks and the other quality/security gates |
| Merge to `main` | `deploy-staging.yml` | Run the test suite (`app-tests.yml`), build the images, deploy staging |
| Production | `deploy-production.yml` | Manual promotion (`workflow_dispatch`) of an image staging already runs |

**Testing in CI:**
- Unit tests: NestJS test module with mocked `BackendHttpService`
- Tests use Jest (`apps/bff/jest.config.ts`); there is no MSW (no `msw` dependency)
- Component specs (`*.component.spec.ts`) run apart: `test:component`, the `bff-component` job
- No Testcontainers needed for the BFF (it owns no database schema)

---

## Local Development

```bash
# Start all infrastructure first
pnpm infra:up   # PostgreSQL + Pub/Sub emulator + GCS emulator + MailHog

# Start all services in watch mode (backend on :3001, BFF on :3002, web on :3000)
pnpm dev
```

**BFF-specific scripts (run from `apps/bff/`):**
```bash
pnpm --filter bff dev          # start BFF in watch mode
pnpm --filter bff test         # unit specs only; component specs: pnpm local:int bff <path>
pnpm --filter bff lint         # ESLint
pnpm --filter bff type-check   # tsc --noEmit
```

**Testing the auth flow locally:**
1. Start all services (`pnpm dev`)
2. Visit `http://localhost:3000` (Next.js)
3. Click "Login with Google" → browser requests `http://localhost:3000/v1/auth/google`
4. Gateway forwards to BFF; Google calls back to `http://localhost:3000/v1/auth/google/callback`
5. Gateway forwards the callback; BFF issues the httpOnly cookie on the web origin
6. All subsequent browser API calls use same-origin `/v1/*`; server-side calls use `BFF_UPSTREAM_URL`

> **Google OAuth locally:** The Google Console must have `http://localhost:3000/v1/auth/google/callback` in the authorised redirect URIs. See Day 0 §9 in `docs/INFRASTRUCTURE_SETUP.md`.

---

## Key Dependencies

The authoritative list (and versions) is `apps/bff/package.json`; the auth/HTTP-relevant ones are:

```
@nestjs/passport, @nestjs/jwt, @nestjs/axios, @nestjs/throttler,
passport, passport-google-oauth20, passport-jwt, jsonwebtoken, google-auth-library,
axios, helmet, zod
```

---

## Folder Location in Monorepo

```
apps/bff/
├── src/                  ← NestJS source (structure above)
├── http/                 ← .http request files
├── Dockerfile            ← multi-stage build, digest-pinned node:22 base image
├── package.json
├── tsconfig.json         ← extends packages/config/tsconfig.base.json
└── .env.example          ← safe defaults for local dev (no secrets)
```

**Dockerfile pattern (multi-stage):** simplified. `apps/bff/Dockerfile` is the real one: it also builds the runtime workspace packages and runs `pnpm deploy`, without which the container crashes at startup.

```dockerfile
# Stage 1: build
FROM node:22-alpine AS builder  # the real Dockerfile pins this by sha256 digest
WORKDIR /app
COPY pnpm-lock.yaml package.json pnpm-workspace.yaml ./
COPY apps/bff/package.json apps/bff/
COPY packages/ packages/
RUN corepack enable && pnpm install --frozen-lockfile
COPY apps/bff/ apps/bff/
RUN pnpm --filter bff build

# Stage 2: runtime
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/apps/bff/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
EXPOSE 3002
CMD ["node", "dist/main.js"]
```

---

## Security Considerations / Known Limitations

### OAuth state parameter (CSRF protection) — M17-S32

The `state` param passed to Google carries functional routing data (`{ loginType?, tenantSlug?, returnTo? }`), used to route the callback to the correct login flow. On its own that payload has no integrity protection: an attacker could hand-craft a `state` value and have it trusted as-is, which is both a CSRF gap and a routing-tampering gap.

**Fix (M17-S32):** the routing payload is wrapped in a short-lived signed JWT rather than replaced by a bare nonce (a bare nonce would break staff/tenant login routing). `state` is `{ loginType?: 'staff' | 'signup', tenantSlug?: string, returnTo?: string, nonce: randomUUID() }` (a `signup` state carries no `tenantSlug` and no `returnTo`), signed via the app's `JwtService` (`JWT_SECRET`, HS256), 5-minute TTL:

```typescript
// oauth-state.service.ts
encodeOAuthState(type, tenantSlug)        // → signs { loginType?, tenantSlug?, nonce } as a JWT, returns { state, nonce }
decodeOAuthState(state, cookieNonce)      // → verifies signature + TTL + nonce-cookie match; throws OAuthStateInvalidError otherwise
```

**A signed JWT alone is not CSRF protection** (review finding, 2026-07-19) — signature + TTL prove the payload wasn't tampered with and hasn't expired, but prove nothing about which browser it was issued to. Without a browser-binding check, an attacker can start their own OAuth flow, capture the still-unused `callback?code=...&state=<validly-signed-JWT>` URL before exchanging it, and hand that URL to a victim; the victim's browser would complete a perfectly valid signature/TTL check and get logged into the attacker's account (login CSRF / authorization-code injection, RFC 6749 §10.12). The fix is a double-submit cookie: `GoogleAuthGuard.getAuthenticateOptions()` mirrors the state's `nonce` into a short-lived httpOnly cookie (`OAUTH_NONCE_COOKIE_NAME`, `cookie-options.ts`) when redirecting to Google; `decodeOAuthState()` requires the callback's cookie nonce to match the state's nonce (timing-safe comparison) or throws. The cookie is cleared after use in `AuthControllerFlowService.handleGoogleCallback()`.

`decodeOAuthState()` fails closed — no silent fallback to the customer flow. The throw (a typed `OAuthStateInvalidError`) happens inside `GoogleStrategy.validate()` (Passport); `GoogleCallbackGuard`'s `handleRequest()` override (mirroring `JwtAuthGuard`'s pattern in `shared/guards/jwt-auth.guard.ts`) maps only that error type to an RFC 9457 `400 BFF_OAUTH_STATE_INVALID` — one generic code/message shared by every state-related failure mode (tampered, expired, missing state, nonce mismatch), matching the existing "collapse security-sensitive errors" convention (`docs/ENGINEERING_RULES_SHARED.md` § Security-sensitive errors). Any other Passport failure (e.g. Google returning no email) is not an `OAuthStateInvalidError` and keeps the framework's default handling instead of being mislabeled as a state problem.

Two distinct guards, one per route: `GoogleAuthGuard` (`/auth/google`) only sets the state+nonce cookie; `GoogleCallbackGuard` (`/auth/google/callback`) only maps the 400. Applying the same guard class to both (an earlier version of this fix did) works but is wasteful — `getAuthenticateOptions()` still fires on the callback leg since it's the same `canActivate()` codepath, signing an unused JWT and overwriting the cookie the callback itself needs to read moments earlier in the same request.

See `plan/M17-CLOUD-DEPLOY.md` § M17-S32.

### OAuth state `returnTo` — post-login redirect target (M20-S09)

Every customer login link in the app (`HotsiteAuthBar`, `/[slug]/login`) redirects post-login to the tenant's hotsite home (`handleTenantLogin`'s hardcoded `${frontendUrl}/${tenantInfo.slug}`) — there was no way to return the customer to the page they were on before being sent to log in. UC-040 A1 (a `CUSTOMER_ONLY` lead-form gated behind login) needs exactly that, so the state JWT's routing payload gains one more optional field rather than inventing a parallel mechanism:

```typescript
// oauth-state.ts
export interface OAuthState {
  loginType?: 'staff' | 'signup';   // `signup`: the self-signup Google step, carries no tenantSlug or returnTo
  tenantSlug?: string;
  returnTo?: string;   // relative path, e.g. "/autowash-pro/lead-form"
}
```

**Validation (open-redirect prevention):** `isValidReturnTo(returnTo, tenantSlug)` requires the path to start with `/${tenantSlug}/` exactly — never an absolute URL, a protocol-relative `//host/...`, or a path under a different tenant's slug. `encodeOAuthState(type, tenantSlug?, returnTo?)` applies this the same way it already discards an invalid `tenantSlug` (silently omits the field rather than throwing — a malformed `returnTo` degrades to the existing hotsite-home fallback, it never fails the login). Re-validated again on decode for defense in depth, even though the signature already protects the payload from tampering.

**Threading:** `GoogleAuthGuard.getAuthenticateOptions()` reads `req.query['returnTo']` (set by the web app's `buildGoogleOAuthUrl({ tenantSlug, returnTo })` when a caller supplies one, e.g. the lead-form login-required gate linking to `/[slug]/login?returnTo=/[slug]/lead-form`) alongside the existing `tenantSlug`/`type` query params, and passes it into `encodeOAuthState`. `GoogleStrategy.validate()` decodes it back out via `decodeOAuthState()` and carries it on `GoogleProfile.returnTo` through to `AuthControllerFlowService.handleGoogleCallback()`, which forwards it into `handleTenantLogin(..., returnTo)`. `handleTenantLogin` redirects to `${frontendUrl}${returnTo}` when present, falling back to the original `${frontendUrl}/${tenantInfo.slug}` otherwise. The staff login flow (`handleStaffLogin`) is untouched — `returnTo` only ever applies to the customer flow.

---

## References

| Topic | Document |
|---|---|
| Full API surface (all endpoints) | `docs/API_CONTRACTS.md` |
| Infrastructure, Cloud Run, IAM, secrets | `docs/INFRASTRUCTURE_SETUP.md` |
| CI/CD pipeline YAML | `docs/CI_CD_PIPELINE.md` |
| Architecture overview | `docs/ARCHITECTURE.md` |
| Frontend that calls this BFF | `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` |
| Hotsite manifest endpoint | `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` |
