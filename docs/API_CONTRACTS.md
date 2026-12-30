# API Contracts - Ikaro

> **When to load:** adding or changing an HTTP endpoint, or checking a request or response shape: base standards, auth and tenancy, discovery, bookings, schedule, classes, customers and loyalty, the internal platform API, billing provider webhooks, the internal billing API, the manager billing API, the platform owner's operator billing API, billing access resolution and suspended-state effects, the public billing and signup API, and RFC 9457 errors; error codes are in `docs/ERROR_CATALOG.md`, the BFF structure in `docs/BFF_ARCHITECTURE.md`.
> **Tags:** bff, backend

## Overview

Ikaro follows a **RESTful API** standard using **JSON** for all payloads. All communication must be encrypted over **HTTPS**.

**Error Response Standard:** [RFC 9457 Problem Details](https://tools.ietf.org/html/rfc9457) — see [ERROR_CATALOG.md](ERROR_CATALOG.md) for complete error reference.

> ⚠️ **PARTLY PLANNED:** the Tenant Onboarding Bootstrap (UC-075, `POST /onboarding/bootstrap`, moved to M24-S21) and §4b Classes & Sessions (M24 Cluster 4) — see `plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md` — are planned, not yet built. The **Billing** endpoints (`## Billing — Provider Webhooks and Internal API`, `## Billing — Manager API (BFF, role MANAGER)`, `## Billing — Access Resolution and Suspended-State Effects` and `## Billing — Public Signup API (BFF, no JWT)`, the Billing milestone) are mostly built and stay planned only where their own section marks a route or row planned or deferred; the access routes `GET /internal/billing/tenants/{tenantId}/access`, `GET /internal/billing/suspended-tenant-ids` and `GET /v1/billing/access` (shipped in M25-S13) are live, the non-production dev-clock routes (`POST /internal/dev/clock/advance`, `POST /internal/dev/clock/reset`, `GET /internal/dev/clock`, shipped in M25-S12) are live in `local` and `staging` and answer 404 in production, and `POST /internal/billing/registrations` (shipped in M25-S09) is live in every environment, the signup slug check `GET /internal/signup/slug-availability` and its BFF face `GET /v1/public/signup/slug-availability` (shipped in M26-S22) and the public price list `GET /internal/billing/public-prices` with its BFF face `GET /v1/public/billing/prices` (shipped in M26-S23) are live, the signup session read `GET /v1/public/signup/session` and the signup `POST /v1/public/signup/tenant` with the internal routes behind them (`POST /internal/signup/validate`, `POST /internal/signup/tenant`, `GET /internal/billing/registrations/eligibility`, `POST /internal/billing/registrations/{registrationId}/release`, shipped in M26-S24) are live, the signup resend `POST /v1/public/signup/resend` with `POST /internal/staff/resend-first-manager-invitation` behind it (shipped in M26-S25) is live, and the operator routes (`suspend`, `unsuspend`, `grace`, `exempt` and the `GET /internal/billing/tenants` list, shipped in M25-S15b) are live in every environment (internal ingress: reachable from the relay VM only); and every other Billing endpoint an M26 story has shipped is live from that story's merge, as its own section marks (for example `GET /v1/billing/summary` and `GET /v1/billing/charges`, M26-S14, and the two payment routes, M26-S15). **Everything else in this doc is live,** including every endpoint tagged M21, M22 or M23: Resource Management (UC-044–UC-049), Service Extensions (M22), `GET /schedule/day-grid` (UC-057), the `resourceId` param on schedule closures/openings, Recurring Reservations (an occurrence is its linked booking, listed via `GET /bookings?recurringScheduleId=`), the Future Commitment Exceptions worklist (`/scheduling-exceptions`), Availability Alerts, the no-show routes, and staff-created bookings (`POST /bookings/staff`). Untagged content is live MVP behavior.

---

## Base Standards

### 1. **Base URL**
All endpoints are served by the **BFF** (`apps/bff/`) — the frontend never calls the backend directly.

- **Public path (browser):** the web app's same-origin `/v1` gateway (`apps/web/app/v1/[...path]/route.ts`), e.g. `https://<web-host>/v1/...` (local: `http://localhost:3000/v1`). The gateway attaches the shared-secret `X-Web-Internal-Key` (and the Cloud Run IAM ID token when required) itself; the browser authenticates with the httpOnly session cookie, never a client-held token.
- **Direct BFF hosts (internal only):** the BFF Cloud Run services are internal-ingress (`infra/terraform/envs/prod/main.tf`), so a direct host is reachable only from inside the VPC / the relay VM and from local development (`http://localhost:3002/v1`; staging URL from `terraform output bff_url`). A direct call must send `X-Web-Internal-Key` (`WebOnlyGuard`, global) — the `apps/bff/http/` request collection does.

> The backend (`apps/backend/`) is an internal Cloud Run service. It is not publicly reachable. Only the BFF calls it, via `BACKEND_INTERNAL_URL`.

### 2. **Tenant Scoping (Mandatory)**
- **Public/Guest Endpoints:** The tenant-scoped ones (the public service, booking, availability and platform reads that resolve their tenant from the header) must include the `X-Tenant-Slug` header (e.g., `autowash-pro`); without it the BFF answers `400 BFF_TENANT_SLUG_HEADER_REQUIRED`. Public routes that do not resolve a tenant from it (signup, the public billing prices and the provider webhook, the path-slug hotsite manifest) do not take it; each route's own entry below states which applies (`docs/BFF_ARCHITECTURE.md` route table).
- **Authenticated Endpoints:** Must carry the session JWT — the httpOnly session cookie (browser path; `__Host-access_token` in production, `access_token` outside it, `SESSION_COOKIE_NAME` in `apps/bff/src/features/auth/session-cookie.ts`; `httpOnly`, `Secure` in production, `SameSite=Lax`, `Path=/`, 7-day max age per `JWT_COOKIE_OPTIONS` in `cookie-options.ts`); the BFF's `JwtStrategy` falls back to `Authorization: Bearer <JWT>` only when there is no cookie (direct/internal calls, `apps/bff/src/features/auth/strategies/jwt.strategy.ts`). `X-Tenant-Slug` is optional on these calls; when sent it must match the JWT.
- **Validation:** The BFF will reject (`403 AUTH_TENANT_MISMATCH`) any authenticated request whose `X-Tenant-Slug`, when present, does not match the JWT's tenant slug (`TenantGuard`).

### 3. **Transient `503` — retry on `Retry-After`**
Any endpoint can answer `503` with `Retry-After: 1` (seconds) and a problem body whose `code` is `AUTH_TRANSACTION_CONTENTION`: the backend aborted the request because a lock wait exceeded 2s or Postgres chose it as a deadlock victim (M23-S49). Nothing was written, so the request is safe to repeat; the body carries no SQL, lock key or identifier. The same status and header also leave the BFF when the backend is unreachable (`BFF_UPSTREAM_UNAVAILABLE`). Full contract: `docs/ERROR_CATALOG.md` § HTTP Status Usage and § For Frontend Developers.

### 4. **Pagination Strategy — Three Incompatible Shapes (Known Inconsistency)**

> ⚠️ **Known inconsistency — tech debt, not a typo.** List endpoints were originally designed around one universal `{ data, pagination }` shape. In practice, three different shapes were implemented across BFF modules, and a fourth endpoint returns no pagination wrapper at all. This section documents what each endpoint **actually** returns today. Do not "fix" one example to match another without a coordinated cross-module change — see the callout at the end of this section before unifying them.

#### **Pattern A — Offset-based, `items` key, no `nextOffset`**

Also the shape of the billing lists (`GET /v1/billing/charges`, `GET /v1/billing/operator/accounts`, `GET /internal/billing/tenants`; see their sections). Used by `GET /bookings` (`BookingListResponse`, `apps/bff/src/features/booking/bookings.types.ts`) and `GET /recurring-booking-schedules` (`RecurringBookingScheduleListResponse`, defined in `packages/types/src/recurring-booking-schedule.dto.ts` and re-exported by `apps/bff/src/features/booking/recurring-booking-schedules.types.ts`).

```
GET /bookings?status=APPROVED&limit=10&offset=0
Response:
{
  "items": [ /* 10 bookings */ ],
  "pagination": { "limit": 10, "offset": 0, "total": 45, "hasMore": true }
}
```

The BFF's own `GET /bookings` request takes `page` (default 1) and `limit` (default 20, max 100), not `offset`; see § Booking Management.

| Field | Type | Description |
|-------|------|-------------|
| `items` | array | Array of items for this page |
| `pagination.limit` | integer | Requested limit |
| `pagination.offset` | integer | Requested offset |
| `pagination.total` | integer | Total count of all items |
| `pagination.hasMore` | boolean | true = more items beyond this page |

#### **Pattern B — Offset-based, `items` key, with `nextOffset`**

Used by `GET /staff` (BFF-side `StaffItemListResponse` in `apps/bff/src/features/staff/staff.types.ts`, mapped to `StaffListResponse` from `@ikaro/types`, `packages/types/src/staff.dto.ts`). The BFF's `limit` defaults to 50 (`offset` to 0) when omitted (`apps/bff/src/features/staff/staff.controller.ts`); the example below passes `limit=25` explicitly.

```
GET /staff?limit=25&offset=0
Response:
{
  "items": [ /* 25 staff members */ ],
  "pagination": { "limit": 25, "offset": 0, "total": 8, "hasMore": false, "nextOffset": 25 }
}
```

Same fields as Pattern A, plus `pagination.nextOffset` (convenience: `offset + limit`).

#### **Pattern C — Page-based, custom item key, no `hasMore`/`nextOffset`**

Used by `GET /loyalty/entries` and `GET /loyalty/redemptions` (`BackendLoyaltyEntriesResponse` / `BackendLoyaltyRedemptionsResponse`, `apps/bff/src/features/loyalty/loyalty.types.ts`). The item array key matches the resource name (`entries`, `redemptions`) rather than a generic `items`/`data`. **This is the backend's shape.** The BFF reshapes it for every loyalty list it serves (`GET /v1/loyalty/entries` and `/redemptions`, and the staff `GET /v1/customers/:id/loyalty/entries` and `/redemptions`) into a flat `{ items, total, page, limit }` (see § Loyalty Metrics below), so the browser never receives `entries` / `redemptions` with a `pagination` object. The example below is the backend response.

```
GET /customers/:id/loyalty/entries?page=1&limit=20
Response:
{
  "entries": [ /* 20 entries */ ],
  "pagination": { "page": 1, "limit": 20, "total": 83 }
}
```

| Field | Type | Description |
|-------|------|-------------|
| `entries` | array | Array of items for this page (named after the resource — `redemptions` for the redemptions endpoint) |
| `pagination.page` | integer | 1-indexed page number (not an offset) |
| `pagination.limit` | integer | Requested page size |
| `pagination.total` | integer | Total count of all items |

#### **Pattern D — Unpaginated (full list)**

Used by `GET /public/services` (`HotsiteServiceListResponse`, `packages/types/src/hotsite.ts`) — see "Services List" example below. No `limit`/`offset`/`page` query params accepted; no pagination wrapper in the response. **Corrected 2026-08-08:** this was previously documented as the bare `GET /services` — that path is actually the `STAFF`|`MANAGER`-authenticated staff list endpoint (see § below); the public, unauthenticated list moved to `/public/services` in `M13-S05` (`docs/BFF_ARCHITECTURE.md`'s `.public.controller.ts` → `public/<resource>` convention).

```
GET /public/services
Response:
{ "items": [ /* all active services for the tenant */ ] }
```

#### **Important Notes:**

1. **Total Count**: Computing `total` requires a COUNT query. For performance-sensitive endpoints, consider caching or omitting `total` on subsequent pages.
2. **Validation** (Patterns A/B): `limit` must be 1–100 (`400` if not); `offset` must be ≥ 0 (`400` if not). **Not enforced today:** `GET /staff` only parses integers; the backend caps `limit` at 100 and checks no lower bound on `limit` or `offset` (`apps/backend/src/contexts/staff/infrastructure/controllers/staff.controller.ts`).
3. **Validation** (Pattern C): `page` must be ≥ 1; `limit` must be 1–100.
4. **New endpoints:** pick whichever existing pattern is closest to the consuming module's other endpoints — do not introduce a fifth shape.

> ⚠️ **Known inconsistency — worth unifying later.** Having three paginated shapes (plus one unpaginated endpoint) is tech debt: frontend fetchers cannot share a single generic pagination hook/type today. This is intentionally **not** silently merged into one "corrected" shape in this doc, because doing so would misrepresent what the code returns. If/when this is unified, update this section, the affected BFF response types, and every frontend consumer in the same change.

#### **Future: Cursor-Based Pagination**

For even better performance with large datasets (Phase 2), consider cursor-based pagination:
- Use `after` cursor instead of `offset`
- Cursor encodes the last item's ID and sort value
- More efficient, no deep scanning needed
- Can be introduced non-breaking: keep limit/offset, add `after` as alternative

### 5. **Stored objects in responses and requests (images, documents)**
A response field that refers to a stored public object is a **full public URL, resolved by the backend** through `IStorageService.getPublicUrl` at the response boundary; a request field that refers to one takes the **storage path** (`tenants/<tenantId>/…`, or a `tmp/…` staging path for a fresh upload). The web renders the URL it receives as given and never composes a public storage URL for saved data — so a change of public host (the planned `img.ikaro.online` domain) needs no web **code** change. The web's image-origin configuration must still match the new host: `NEXT_PUBLIC_HOTSITE_IMAGE_BASE_URL` (an origin only) feeds `next.config.ts` `remotePatterns` and the CSP `img-src`, and a stale origin blocks the images the backend now points to. Where a form edits a saved object, the web recovers the path on write from the URL it holds (`extractRawStoragePath`, the function the hotsite editor's `stripResolvedImageUrls` uses); a `tmp/` path passes through unchanged. Each resource section below names the fields that follow this rule: the hotsite manifest and admin content (all image fields) and a service's public profile (`coverImageUrl`, `galleryImageUrls` — TD56-S07). The booking photos in the private bucket are the other model: a fresh read-signed URL at display time (see "Media Upload"). Rule for backend code: `docs/ENGINEERING_RULES_BACKEND.md` § Resolve stored object paths at the response boundary.

### 6. **Health probes**
Probe routes carry no JWT and no tenant header, and are never throttled: BFF `GET /v1/health/live` (`200 { status: "ok" }`, process up) and `GET /v1/health/ready` (`200 { status: "ok" }` only when the backend's own `/health/ready` answers within 2 s, otherwise `503` Problem Details with code `BFF_UPSTREAM_UNAVAILABLE`); backend `GET /health/live` and `GET /health/ready` (readiness pings the database). The web service has its own `GET /api/health/live` and `GET /api/health/ready` (`{ status: "ok" | "error" }`, `503` when the BFF is not ready). Who calls them and how, uptime checks and Cloud Run probes: `docs/OBSERVABILITY_STRATEGY.md` and `docs/DEPLOYMENT_STRATEGY.md`.

---

## 1. Authentication & Multi-Tenancy

### **Auth Flow (UC-021, UC-022, UC-023)**
Every `/auth/*` BFF route is throttled to 10 requests per minute per IP (`429 AUTH_RATE_LIMITED`; in-memory, per instance, skipped outside staging and production); only the dev-only `POST /auth/dev-login` and `POST /auth/dev-signup-session` are exempt. Any other BFF route without its own limit gets the default 60 requests per minute per IP, under the same conditions (`ThrottlerModule.forRoot` in `apps/bff/src/app.module.ts`, `AppThrottlerGuard`).

- `GET /auth/google` -> Redirects to Google OAuth.
- `GET /auth/google/callback` -> Sets the session httpOnly cookie (`access_token`; `__Host-access_token` when `NODE_ENV=production` — `apps/bff/src/features/auth/session-cookie.ts`) directly and redirects; no intermediate temporary-code step for the flows that ship today.
- `GET /auth/logout` -> Clears the `access_token` cookie, redirects to the hotsite (or bare frontend URL if `tenantSlug` is absent/invalid).
- `POST /auth/switch-tenant` -> (UC-023, customer) `{ targetTenantId: uuid }` — sets `access_token` httpOnly cookie with new tenant scope; returns `{ tenantSlug: string; expiresIn: string }`. No JWT in response body.
- `GET /auth/staff-tenants` -> (UC-022, staff, authenticated) Lists every active tenant the current Google account is staff at: `StaffTenantOption[]` of `{ staffId, tenantId, tenantSlug, tenantName, role, operational }`. `operational` is `false` for a suspended tenant, which stays listed and can still be switched into; no reason is returned (*built, M25-S26*; read per tenant from the backend access answer, `## Billing — Access Resolution and Suspended-State Effects`).
- `POST /auth/switch-staff-tenant` -> (UC-022, staff) `{ staffId: uuid }` (the `staffId` of one entry of `GET /auth/staff-tenants`; `apps/bff/src/features/auth/dtos/switch-staff-tenant.dto.ts`) — same response and cookie behavior as the customer switch, staff-scoped.
- `GET /auth/session` -> (any authenticated role) One call for the hotsite's auth bar: `{ staff: { id, name } | null, customer: { customerId, name } | null }`. The BFF makes exactly one backend lookup (`/staff/me` for STAFF|MANAGER, `/customers/me` otherwise).
- `POST /auth/dev-login` -> (public, **local/staging dev tooling and E2E harnesses only**, never reachable by real users; not rate-limited) signs a test actor in without Google OAuth; see `docs/BFF_ARCHITECTURE.md` § Public vs Protected Routes.
- `GET /staff/me` -> (STAFF|MANAGER) The caller's own staff record, derived from the request context, never a URL param. The backend also has `GET /staff/me/tenants` and `GET /staff/me/status` (`{ isActive }`, the BFF's `ActiveStaffGuard` self-check); these two are backend-internal and not exposed by the BFF.
- `GET /customers/tenants` -> (CUSTOMER, BFF; profile routes are under *Customer Management* below) Lists the tenants the customer has a profile in, backed by the backend's `GET /customers/me/tenants`: `TenantOption[]` of `{ id, name, slug, loyaltyPoints, operational }`. `operational` is `false` for a suspended tenant, which stays listed and can still be switched into (*built, M25-S26*).

### **Staff Management (UC-028 – UC-031)**
All BFF routes below are `MANAGER`-only (class-level `@Roles('MANAGER')` on `StaffController`), except `GET /staff/me` above; the flows, preconditions and error codes are in `docs/USE_CASES.md` (UC-028 invite, UC-029 deactivate, UC-030 edit profile, UC-031 reactivate).
- `GET /staff` -> Paginated staff list (Pattern B under Base Standards).
- `GET /staff/:id` -> One staff member.
- `POST /staff/invite` -> (UC-028) Body `{ email, firstName, lastName, role: "MANAGER" | "STAFF" }`; `201 Created`.
- `PATCH /staff/:id` -> (UC-030) Body `{ name, role: "MANAGER" | "STAFF" }`; `200 OK`.
- `PATCH /staff/:id/deactivate` -> (UC-029) No body; `200 OK`.
- `PATCH /staff/:id/activate` -> (UC-031) No body; `200 OK`.

> **Removed (`M13-S14`):** `POST /auth/token` and `GET /auth/tenants` — the pre-login `/select-tenant` customer flow they backed was descoped as unreachable from any shipped UI (every customer login starts from a specific tenant's hotsite, which always supplies the tenant slug directly). Do not resurrect these without a real requirement driving them — see `docs/USE_CASES.md` UC-021's note.

### **JWT Structure**
```json
{
  "sub":        "user-uuid-v7",
  "tenantId":   "tenant-uuid-v7",
  "tenantSlug": "autowash-pro",
  "tenantName": "AutoWash Pro",
  "userName":   "Maria Silva",
  "role":       "CUSTOMER | STAFF | MANAGER",
  "locale":     "pt-BR",
  "iat":        123456789,
  "exp":        123456789
}
```
`tenantName`/`userName`/`locale` were added in `M13-S15` specifically so the dashboard/customer shells never need a separate profile fetch just to render a greeting/name.

| Role | Who | Access |
|---|---|---|
| `CUSTOMER` | Authenticated customer | Own bookings, loyalty, profile |
| `STAFF` | Regular employee | All bookings, services, schedule |
| `MANAGER` | Admin/owner (MANAGER role) | Everything STAFF can do + tenant settings, staff management, hotsite |

> **Guest bookings** (UC-001) carry no JWT. `POST /bookings` is always a guest booking (no actor is forwarded, even from a signed-in caller); a signed-in customer books with `POST /bookings/authenticated`. Tenant context comes from the `X-Tenant-Slug` header.

---

## 2. Tenant & Service Discovery

### **Tenant Hotsite Manifest (Public — UC-001, UC-011, M12-S01)**
Used by the Next.js hotsite renderer to fetch full branding and layout for a tenant slug.
- `GET /v1/public/platform/manifest/:slug` (the BFF route; the web app's `fetchManifest` calls it)
- **Public** — no auth required; no `X-Tenant-Slug` header needed (slug is the path param)
- **Response headers:** `Cache-Control: public, max-age=300` (for other HTTP clients and caches; the web app's own cache lifetime comes from `next.revalidate` in `fetchManifest`, see `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § 6)
- **Response:** `200 OK` with **Hotsite Manifest**:
  ```json
  {
    "tenant": { "id": "uuid-v7", "name": "Lavacar BeloAuto", "slug": "lavacar-beloauto" },
    "branding": {
      "primaryColor": "#f97316",
      "secondaryColor": "#fff7ed",
      "backgroundColor": "#ffffff",
      "textColor": "#111827",
      "headingFontFamily": "Inter, sans-serif",
      "bodyFontFamily": "Inter, sans-serif",
      "logoUrl": "https://storage.googleapis.com/tenants/.../logo.png",
      "borderRadius": "rounded",
      "buttonStyle": "filled",
      "spacing": "comfortable",
      "shadowStyle": "subtle",
      "buttonBackgroundColor": "#fbbf24",
      "buttonTextColor": "#0f172a"
    },
    "layout": [
      { "type": "HERO",         "enabled": true,  "data": { "variant": "centered", "title": "Bem-vindo", "ctaLabel": "Agendar agora", "ctaTarget": "booking-form" } },
      { "type": "SERVICE_LIST", "enabled": true,  "data": { "showPrices": true, "showPoints": true, "layout": "grid" } },
      { "type": "GALLERY",      "enabled": false, "data": { "images": [], "layout": "grid", "maxVisible": 6 } }
    ],
    "isPublished": true,
    "business": {
      "phone": "31999999999",
      "email": "contato@lavacar.com.br",
      "address": {
        "street": "Rua das Flores", "number": "123", "complement": "Loja 2",
        "neighborhood": "Centro", "city": "Belo Horizonte", "state": "MG", "zipCode": "30130000"
      },
      "socialLinks": { "whatsapp": null, "instagram": "https://instagram.com/lavacar", "facebook": null }
    },
    "localization": {
      "language": "pt-BR", "currency": "BRL", "timezone": "America/Sao_Paulo", "phonePrefix": "+55",
      "dateFormat": "...", "timeFormat": "24h", "numberFormat": "...", "firstDayOfWeek": 0,
      "address": { /* HotsiteAddressSpec: postal/state/street/number/complement/city labels, requireNeighborhood, lookupService */ }
    },
    "booking": { "maxBookingAdvanceDays": 60 },
    "unavailableFeatures": [],
    "seo": { "title": null, "description": null, "ogImageUrl": "" }
  }
  ```

- **Module types:** `NAVIGATION | HERO | SERVICE_LIST | GALLERY | TESTIMONIALS | BOOKING_CTA | ABOUT | CONTENT_BLOCK | CONTACT | FOOTER | CHATBOT | LEAD_FORM` (`HotsiteModuleType`, `packages/types/src/enums.ts`) *(a 13th, `TRIAL_SIGNUP_CTA`, is accepted for the platform-owner tenant only and answers `422 PLATFORM_HOTSITE_MODULE_OWNER_ONLY` for any other: contract built in M26-S26, editor and component built in M26-S34; the other 12 are open to every tenant — `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § TRIAL_SIGNUP_CTA)*; each layout entry may also carry an optional `presentation` (`docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` §4)
- **`enabled: false`** modules are included in the response; the frontend decides to skip them
- **Entitlement filtering** *(M25-S25)*: a module whose feature the tenant is not entitled to is omitted from `layout` (`CHATBOT` needs the `CHATBOT` feature, `LEAD_FORM` needs `LEAD_FORM`, and `SERVICE_LIST` and `BOOKING_CTA` need `BOOKING`, since they read from Booking; the other module types need no feature key). Its stored settings are preserved and it reappears when the entitlement returns. The manifest itself is exempt from the suspended denial: a suspended tenant gets `200` with the effective `isPublished = false` (see `## Billing — Access Resolution and Suspended-State Effects`).
- **`business`** (M12-S06) — resolved from `tenants.settings.businessInfo` (`docs/TENANTS_SETTINGS_SCHEMA.md` §6), camelCased. Always present; any of `phone`/`email`/`address`/`socialLinks` (`{ whatsapp, instagram, facebook }`, each `string | null`) may be `null` if the admin hasn't filled them in. Consumed by the `CONTACT` module — see `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § CONTACT.
- **`localization`** (M12-S09) — `HotsiteLocalizationResponse`: `language`, `currency`, `timezone`, `phonePrefix`, `dateFormat`, `timeFormat`, `numberFormat`, `firstDayOfWeek` and an `address` spec, all resolved from `tenants.settings.localization`. `language` is resolved from `tenants.settings.localization.language` (`docs/TENANTS_SETTINGS_SCHEMA.md` §5), e.g. `"pt-BR"`. Always present, in both the published and the `isPublished: false` payloads (the unpublished payload still resolves it from the tenant's settings; there is no `"pt-BR"` fallback). Drives the hotsite's `og:locale` (converted to `pt_BR` format).
- **`booking?`** — optional `HotsiteBookingSettingsResponse` (`{ maxBookingAdvanceDays }`), the booking-window setting the hotsite's booking flow reads, clamped to the whole days until the billing `bookableUntil` cap while a BOOKING removal is pending (M26-S18b); typed optional on the shared `HotsiteManifestResponse`, always populated by the BFF manifest route.
- **`unavailableFeatures?`** — optional `FeatureKey[]` (amended M25-S31a): the features that gate a hotsite surface (the values of `HOTSITE_MODULE_FEATURE`: `BOOKING`, `LEAD_FORM`, `CHATBOT`) that the tenant does not hold. Nothing else about the plan is published. The web hides every surface that depends on a listed feature: no button leads to a section the manifest omits, and a page owned by the feature (for `BOOKING`: `/booking`, `/booking/availability-alert`, `/services/{slug}`) renders the neutral "Página indisponível". Absent or empty means every feature is available, and a failed access lookup reports `[]` (fail open). A new gated surface adds its entry to `HOTSITE_MODULE_FEATURE` and nothing else here.
- **`seo`** (M12-S09; `ogImageUrl` added M18-S03) — tenant-configured overrides, edited via `PATCH /v1/tenants/hotsite` (see "Hotsite Admin Management" below). `title`/`description` are `string | null`; `null` means the admin hasn't set an override, and the frontend (`buildHotsiteMetadata()`) falls back to a generated `<title>`/meta description derived from `tenant.name` and `business.address` (city/state). `ogImageUrl` is `string` (never `null` — empty string means unset), a **permanent public address** like `branding.logoUrl`, resolved the same way; it's the source for the Open Graph share-image card and is intentionally separate from `branding.logoUrl` (small/square brand mark) — see `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` §11.
- **`isPublished: false`** — still a `200`, not a `404`. *(M25-S25: `isPublished` is the effective value, so a suspended tenant also gets this payload — `## Billing — Access Resolution and Suspended-State Effects`.)* Minimal payload: `branding` reflects the admin's configured (but unpublished) branding — needed so the unavailable page ("Página indisponível", M12-S08 placeholder reworked by M25-S30) can render with the tenant's `var(--ba-*)` tokens. `layout: []` and `business` (all fields `null`) are stubbed — this public, unauthenticated endpoint never exposes a tenant's draft layout/services/gallery/contact info before they publish. (The admin's full draft state remains available via the authenticated `GET /v1/tenants/hotsite` below.)
- `404` — tenant slug not found (no `HotsiteConfig` reachable for this slug at all)

### **Published Hotsites Listing (Public — M12-S09)**
Used by `app/sitemap.ts` to enumerate every published tenant hotsite for search-engine discovery.
- `GET /v1/public/platform/published-hotsites` (the BFF route, `PlatformPublicController`)
- **Public** — no auth required
- **Response:** `200 OK`
  ```json
  {
    "items": [
      { "slug": "lavacar-beloauto", "updatedAt": "2026-06-10T12:00:00.000Z" }
    ]
  }
  ```
- Only includes tenants where `hotsite_configs.is_published = true` AND the tenant is operational (not `SUSPENDED`; M25-S25: the backend drops the suspended ids from Billing's access port in memory, and lists every published tenant if that lookup fails)
- `updatedAt` is `hotsite_configs.updated_at` (ISO-8601 UTC) — used as `lastmod` in the sitemap
- Backed by `GET /internal/tenants/published-hotsites` (Platform context, gated by the global `InternalApiGuard`)

### **Chatbot Widget (Public — UC-033, UC-034)**
The `CHATBOT` hotsite module's own endpoints — never part of the cached manifest (§ above), since availability and message content are visitor-specific/live, not static per-tenant data. Full design: `docs/USE_CASES.md` UC-033–UC-036.

- `GET /public/platform/chatbot/status` -> backend `GET /platform/chatbot/status`
  - **Public** — `X-Tenant-Slug` header required (same convention as `GET /public/services`, not a query param; `.public.controller.ts` routes always carry the `public/` prefix — `docs/BFF_ARCHITECTURE.md`)
  - Never cached — always evaluates live state, unlike the 5-minute-cached manifest
  - **Response:** `200 OK` — `{ "available": boolean }`
  - Evaluates, for the tenant resolved from the header (and that tenant's resolved LLM provider — `tenant override ?? platform default`): tenant daily cap already exhausted, tenant concurrency cap already exhausted, resolved provider failing a health check, platform-wide daily spend circuit breaker tripped, resolved provider's balance floor tripped (`platform.chatbot_provider_balance`, a local lookup — never a live external call here)
  - `404` — tenant slug not found

- `POST /public/platform/chatbot/messages` -> backend `POST /platform/chatbot/messages`
  - **Public** — `X-Tenant-Slug` header required
  - **Request body:** `{ "sessionId"?: "uuid-v7", "message": "string, max 5000 chars" }` — `sessionId` omitted on the first message of a conversation
  - **Response `200 OK`:** `{ "sessionId": "uuid-v7", "reply": "string" }`
  - `400` — `message` exceeds 5000 chars (BFF-side absurd-payload outer bound) **or** the tenant's real, resolved `maxMessageLengthChars` (default 1000, an Ikaro-only override never exposed to the BFF — `docs/TENANTS_SETTINGS_SCHEMA.md` §7), enforced backend-only in `SendChatMessageUseCase`, still before any LLM call
  - `429` — a volume cap rejected the request: new-session caps (daily/per-IP/concurrency), existing-session cap (`maxMessagesPerConversation`), **or** either platform-wide backstop (global daily spend circuit breaker, provider balance floor — a documented cap/backstop decision; decided during M19-S05 story-discovery, 2026-08-12, that these map to the same status as the per-tenant caps, not `503`) — a specific error code per layer, see `docs/USE_CASES.md` UC-033 for the full list. **The platform-wide backstops are evaluated on new-session creation only** — the documented rule that already-open conversations remain bounded by their own per-session caps; an existing session is never rejected by either backstop mid-conversation (PR #360 review)
  - `503` — LLM provider call failed (timeout, upstream error, insufficient credits) — widget shows the interrupted state, phone/WhatsApp fallback offered
  - `404` — tenant slug not found, or `sessionId` doesn't belong to this tenant

### **Lead Form Widget (Public — UC-038, UC-039, UC-040)**
The `LEAD_FORM` hotsite module's own endpoints — extends the existing `platform.public.controller.ts` (`.public.controller.ts` under `public/`, `docs/BFF_ARCHITECTURE.md`), never part of the cached manifest, since the question catalog and submission are live/write data, not static per-tenant data. Full design: `docs/USE_CASES.md` UC-037–UC-043. Backend surface: a new bare, guest-reachable `platform/lead-form` controller (mirrors `platform/chatbot`'s `ChatbotController` shape exactly — no `/public/` prefix, that convention is BFF-only) — resolved during M20-S05's own story-discovery, 2026-08-25, since M20-S02 deferred all HTTP wiring to S05.

- `GET /public/platform/lead-form/:slug` -> backend `GET /platform/lead-form/config`
  - **Public** — `X-Tenant-Slug` header required (same convention as the Chatbot Widget above). The header is the authoritative tenant resolver; the `:slug` path segment must match it exactly (`400 GENERIC_VALUE_INVALID`, `field: slug`, if they disagree — a caller-side inconsistency, not "tenant doesn't exist," so `400` rather than `404`)
  - **Response:** `200 OK` — `{ "audienceMode": "GUEST_AND_CUSTOMER" | "CUSTOMER_ONLY", "questions": [{ "id", "label", "type", "required", "options"? }] }` — `options` present only for `SINGLE_CHOICE`/`MULTIPLE_CHOICE`
  - `404` — tenant slug not found (`withPublicTenant`), or the `LEAD_FORM` module isn't `enabled` in the tenant's layout (backend `LeadFormNotEnabledError`, `PLATFORM_LEAD_FORM_NOT_ENABLED`)

- `POST /public/platform/lead-form/:slug/submissions` -> backend `POST /platform/lead-form/submissions`
  - **Public** — `X-Tenant-Slug` header required. Route stays `@Public()` even for an authenticated customer — see the 401 row below for how customer identity is resolved without a guard
  - **Request body:** `{ "name": "string", "email": "string", "phone": "string", "answers": [{ "questionId": "uuid", "value": "string | string[]" }], "turnstileToken": "string" }`
  - **Response `200 OK`:** `{ "submissionId": "uuid-v7" }`
  - BFF forwards `turnstileToken` unverified; the **backend** verifies it via Cloudflare `siteverify` as the first step of `CreateLeadFormSubmissionUseCase.execute()`, before even reading the tenant's `LeadFormConfig` (relocated here from the BFF in M20-S14 — the BFF's `ALL_TRAFFIC` egress has no Cloud NAT, so its own outbound call to Cloudflare had no route out; the backend's `PRIVATE_RANGES_ONLY` egress already reaches third parties unconditionally)
  - BFF optionally decodes a customer session from the `Authorization: Bearer <jwt>` header via the existing `decodeUserJwt()` helper (`apps/bff/src/shared/auth/decode-user-jwt.ts` — the established pattern for a `@Public()` route that needs to identify an authenticated user manually, already used by the attachment-upload flow) and forwards `customerId: user.sub` only when the decoded token is both a genuine `CUSTOMER` role **and** scoped to the resolved tenant (`user.tenantId === tenantId`) — any other case (STAFF/MANAGER token, or a customer of a different tenant) forwards `customerId: null` instead of rejecting outright, since browsing another tenant's public hotsite while logged in elsewhere is a normal, benign scenario. This is identification only, never an auth requirement at the BFF layer
  - `400` — the `:slug` path segment doesn't match the `X-Tenant-Slug` header (`GENERIC_VALUE_INVALID`, `field: slug` — same rule as the `GET` row above; checked at the BFF, independent of Turnstile), missing/invalid `name`/`email`/`phone` (`EMAIL_FORMAT_INVALID`/`PHONE_FORMAT_INVALID`/`GENERIC_FIELD_REQUIRED`), a `required: true` question left unanswered (`GENERIC_FIELD_REQUIRED`), an answer referencing a `questionId` not in the tenant's current question catalog (`GENERIC_VALUE_INVALID` — whole submission rejected, not silently dropped), **or** Turnstile verification failed/expired — checked backend-side, as the very first step, before any of the other `400` checks above (`PLATFORM_LEAD_FORM_TURNSTILE_VERIFICATION_FAILED`, M20-S14 — was `BFF_TURNSTILE_VERIFICATION_FAILED` before relocation)
  - `401 AUTH_UNAUTHORIZED` — `audienceMode === 'CUSTOMER_ONLY'` and no customer session was decoded. Thrown **backend-side**, inside `CreateLeadFormSubmissionUseCase` (which already reads `LeadFormConfig` once for answer enrichment below, so this reuses that same read rather than costing a second BFF→backend round-trip) — the error's `code` is the existing `AuthErrorCode.UNAUTHORIZED`, not a new code
  - `429 PLATFORM_LEAD_FORM_DAILY_CAP_REACHED` — tenant-wide or per-IP daily submission cap reached, enforced backend-side via `lead_form_submissions` count queries (mirrors `POST /public/platform/chatbot/messages`'s cap-enforcement pattern exactly — never a BFF-layer check)
  - `404` — tenant slug not found, or the `LEAD_FORM` module isn't `enabled`
  - Every answer that passes validation is enriched backend-side from the tenant's own live question catalog into the full `{questionId, questionLabel, questionType, answerValue}` snapshot shape `LeadFormSubmission.create()` requires — the backend is the only trusted source for `questionLabel`/`questionType`, client-supplied values for those fields are never used even if present

### **Tenant Settings (Admin — UC-026)**
First documented entry for this route — it existed and was implemented (`M13-S31`) before it had a dedicated API contract entry; see `docs/USE_CASES.md` UC-026 and `docs/TENANTS_SETTINGS_SCHEMA.md` for the full field-level rules this section doesn't repeat.

- `GET /v1/tenants/settings` → `200 { tenantId, name, slug, settings: { loyalty, booking, businessHours, localization, businessInfo, chatbot, leadForm } }` — `STAFF`|`MANAGER` (read allowed to both roles)
- `PATCH /v1/tenants` → (MANAGER) rename the tenant: body `{ name: string }` (trimmed, non-empty); `200 OK` (`TenantController`, backend `PATCH /tenants`).
- `PATCH /v1/tenants/settings` → body `{ settings: { <category>?: {...}, ... } }` — partial update, any subset of the category keys nested under `settings` (unspecified categories/fields unchanged); `200` returns updated state — `MANAGER` only, `STAFF` gets `403`
  - Request body is validated against a `.strict()` schema with a fixed category key list on both the BFF (`UpdateTenantSettingsBodySchema`, `apps/bff/src/features/platform/tenant-settings.schemas.ts`) and backend DTO layers (`UpdateTenantSettingsSchema`, `apps/backend/src/contexts/platform/application/dtos/update-tenant-settings.dto.ts`) — an unrecognized top-level key under `settings` is rejected as `400`, not silently ignored. `chatbot` and `leadForm` are categories in that fixed list alongside the five pre-existing ones (`loyalty`, `booking`, `businessHours`, `localization`, `businessInfo`; there is no `notification` category — removed in M18-S09, see `docs/TENANTS_SETTINGS_SCHEMA.md`).
  - `chatbot.knowledgeText` (`docs/TENANTS_SETTINGS_SCHEMA.md` §7): optional string, no hardcoded length bound at the Zod layer — the resolved `maxKnowledgeTextLength` cap (default 4000, or a tenant's own Ikaro-granted override) is enforced solely by the domain-layer `ChatbotSettingsValidator`, `400 PLATFORM_SETTINGS_CHATBOT_KNOWLEDGE_TEXT_TOO_LONG` if exceeded (a static Zod max would make an above-4000 override unenforceable, since Zod would reject the request before the domain layer's resolved check ever ran — decided during M19-S04 `/story-discovery`, 2026-08-11). This is the **only** tenant-editable field in the `chatbot` settings category; the 8 volume/cost caps and `llmProvider`/`llmModel` are never accepted in this body — a request including any of them is rejected `400` (not silently stripped), same as any other unrecognized key under `chatbot`, since `chatbot` accepts only `knowledgeText` at the Zod layer (see `docs/USE_CASES.md` UC-033–UC-036 for why these stay Ikaro-only overrides)
- `booking.recurringRenewalReminderDays` (M23-S21, `docs/TENANTS_SETTINGS_SCHEMA.md` §2): integer 0-30, default 7 (`0` = no renewal reminder) — `400` with a violation on `settings.booking.recurringRenewalReminderDays` if out of range or not a whole number
- `400 PLATFORM_SETTINGS_UPDATE_EMPTY` — body has no recognized fields at all
- `422 PLATFORM_TENANT_TIMEZONE_IMMUTABLE` (`field: settings.businessHours.timezone`) — `businessHours.timezone` differs from the stored value. The timezone is set at provisioning and a manager can never change it (Billing keeps an immutable snapshot of it); a body that omits it, or restates the stored one, is accepted, and nothing is saved when it is refused. Only an operator corrects it, by runbook (TD61)
- `leadForm` (`docs/TENANTS_SETTINGS_SCHEMA.md` §8, UC-042): `leadForm` is a category in the fixed key list (added by M20) alongside the pre-existing ones (`loyalty`, `booking`, `businessHours`, `localization`, `businessInfo`, `chatbot`). **All three fields are tenant-editable — unlike `chatbot`, this category has no Ikaro-only deviation** (these caps are abuse protection, not shared-cost protection, so there's no reason to deny a tenant control over their own value):
  - `retentionMonths`: integer 1-24, default 6 — `400 PLATFORM_SETTINGS_LEAD_FORM_RETENTION_MONTHS_INVALID` if out of range
  - `maxSubmissionsPerDay`: integer 1-1000, default 100 — `400 PLATFORM_SETTINGS_LEAD_FORM_MAX_SUBMISSIONS_PER_DAY_INVALID` if out of range
  - `maxSubmissionsPerIpPerDay`: integer 1-100, default 3 — `400 PLATFORM_SETTINGS_LEAD_FORM_MAX_SUBMISSIONS_PER_IP_PER_DAY_INVALID` if out of range. Raising this is the documented mitigation for a tenant seeing false-positive blocks from legitimate visitors sharing one carrier-assigned IP (common on Brazilian mobile networks)
  - All three validated by the domain-layer `LeadFormSettingsValidator` (mirrors `BookingSettingsValidator`'s per-field dedicated-code pattern)

### **Hotsite Admin Management (Admin — UC-027, M12-S02)**
Lets a `MANAGER` configure branding, layout modules, and publish status. Mirrors the public manifest's `branding`/`layout`/`isPublished` shape, but `GET` always returns the full draft state regardless of publish status — unlike the public endpoint, which stubs `layout: []` and `business` (all fields `null`) when `isPublished: false` (see "Tenant Hotsite Manifest" above).

- `GET /v1/tenants/hotsite` → `200 { branding, layout, seo, isPublished, updatedAt, isPlatformOwner }` — `MANAGER` only. `isPlatformOwner` *(M26-S26)* is `true` only for the tenant whose slug equals `PLATFORM_OWNER_TENANT_SLUG`; the editor offers the `TRIAL_SIGNUP_CTA` module only when it is true, and the layout rules reject the module for any other tenant with `422 PLATFORM_HOTSITE_MODULE_OWNER_ONLY` (`422`, confirmed at M26-S26 discovery)
- `PATCH /v1/tenants/hotsite` → body `{ branding?, layout?, seo?, audienceMode?, questions? }` (partial update — unspecified fields unchanged); `200` returns the updated state `{ branding, layout, seo, isPublished, isPlatformOwner }`
  - Validation: hex colors must be `#rrggbb` · `borderRadius` (`sharp|rounded|soft|pill`)/`buttonStyle`/`spacing`/`shadowStyle` must be known enum values; the optional `buttonRadius` (`sharp|rounded|pill`, unset ⇒ follows `borderRadius`), `headingWeight` (400, 500, 600, 700, 800 or 900) and `headingTransform` (`none|uppercase`) are validated the same way and, when unset, change nothing about today's rendering (TD56-S06) · `headingFontFamily`/`bodyFontFamily` must be a font-registry key (`HOTSITE_FONT_FAMILIES`) or the default `'Inter, sans-serif'` · layout module `type` must be a known `HotsiteModuleType` — any violation → `400`
  - Layout modules (TD56): every `layout[]` entry is `{ type, enabled, data, presentation? }` and its `data` is validated **per module type** at the request boundary (closed shapes for `NAVIGATION`/`CONTENT_BLOCK`/`TRIAL_SIGNUP_CTA`, full required-field/enum/bound validation with unknown keys tolerated for the ten older types) — a violation is a `400` with a field-level `violations[]` entry such as `{ field: 'layout.0.data.layout', code: 'GENERIC_VALUE_INVALID' }`. `presentation` is validated the same way. Cross-field rules are domain errors, each a `400` except `PLATFORM_HOTSITE_MODULE_OWNER_ONLY` (`422`): `PLATFORM_HOTSITE_MODULE_DUPLICATE` (a type twice), `PLATFORM_HOTSITE_NAVIGATION_NOT_FIRST`, `PLATFORM_HOTSITE_NAVIGATION_TARGET_NOT_ENABLED` (while the `NAVIGATION` module is enabled, an item, or a `lead-form` header `cta`, targets a module that is disabled or absent; a `home` item targets no module and is never rejected), `PLATFORM_HOTSITE_PRESENTATION_NOT_ALLOWED` (on `NAVIGATION`/`CHATBOT`, or a `FOOTER` or `TRIAL_SIGNUP_CTA` presentation with any key besides `surface`/`customColor`), `PLATFORM_HOTSITE_PRESENTATION_BACKGROUND_NOT_ALLOWED` (on `HERO`/`BOOKING_CTA`/`LEAD_FORM`). A stored layout that violates these is rejected on its next save.
  - `audienceMode?`/`questions?` (M20-S01, folded into this endpoint at M20-S08 — see "Lead Form Admin Config" below) write the separate `LeadFormConfig` aggregate, not `HotsiteConfig` — both saved in the same transaction when either is present. `layout[]`'s own `LEAD_FORM` entry must never carry `audienceMode`/`questions` inside its `data`; only these two top-level fields do
    - `400 PLATFORM_LEAD_FORM_QUESTION_LIMIT_REACHED` — more than 20 questions
    - `400 PLATFORM_LEAD_FORM_QUESTION_OPTIONS_INVALID` — a `SINGLE_CHOICE`/`MULTIPLE_CHOICE` question with < 2 or > 10 options
    - `400 GENERIC_FIELD_REQUIRED` — a question with an empty `label`
  - `branding.buttonBackgroundColor`/`branding.buttonTextColor` (M12-S11) are optional hex overrides for CTA button colors — see `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` §2 "Button Color Tokens" for `filled`/`outline`/`ghost` semantics
  - Image promotion (TD22): every non-empty image path submitted (`branding.logoUrl`, `seo.ogImageUrl` (M18-S03), module `backgroundImageUrl`/`imageUrl`/`avatarUrl`, `GALLERY` images with `source: 'upload'`, `CONTENT_BLOCK` `collage-callout` `images[].url`, `presentation.background.imageUrl` (TD56)) is either a `tmp/<tenantId>/...` staging path — validated (tenant-owned, exists in the private bucket), promoted to a permanent `tenants/<tenantId>/hotsite/<purpose>/<uuid>/<fileName>` object in the public bucket, then rewritten and the tmp original deleted — or an already-permanent `tenants/<tenantId>/hotsite/...` path, validated as still existing and left untouched. A path matching neither shape, a cross-tenant `tmp/` path, or a nonexistent object → `400 PLATFORM_HOTSITE_IMAGE_NOT_UPLOADED`. **Catalogue images (TD56-S04) are the one other accepted shape:** an *exact* path registered in the template catalogue's append-only asset manifest (`shared/hotsite-templates/<templateId>/v<n>/<file>.webp`, every released version) is accepted as-is, with no storage existence call; an unregistered `shared/…` path and any `shared/` prefix are rejected, and a shared object is never scheduled for deletion by a tenant save. A field that changed from one permanent object to another also deletes the superseded object from the public bucket (delete-previous-on-replace); an untouched field is never re-promoted or deleted. See "Hotsite Image Upload" below for the full contract.
  - `seo.title`/`seo.description` (M12-S09) are optional `string | null` overrides for the public hotsite's `<title>`/meta description — `title` max 60 chars, `description` max 158 chars; exceeding either → `400`
  - Other `PATCH` errors (all `400` unless noted): `PLATFORM_HOTSITE_SEO_TITLE_TOO_LONG` / `PLATFORM_HOTSITE_SEO_DESCRIPTION_TOO_LONG` (the limits above), `PLATFORM_HOTSITE_BRANDING_COLOR_INVALID` / `PLATFORM_HOTSITE_BRANDING_OPTION_INVALID` (a non-hex colour; an unknown enum option), `PLATFORM_HOTSITE_MODULE_TYPE_INVALID` (a `type` outside the thirteen), `PLATFORM_HOTSITE_MODULE_OWNER_ONLY` (`422`, a `TRIAL_SIGNUP_CTA` entry on a tenant that is not the platform owner, enabled or not), `PLATFORM_HOTSITE_CAROUSEL_DAYS_EXCEEDS_MAX_ADVANCE` (`carouselDays` above the tenant's `maxBookingAdvanceDays`), `PLATFORM_HOTSITE_UPDATE_EMPTY` (none of `branding`, `layout`, `seo`, `audienceMode`, `questions` was sent), `404 PLATFORM_HOTSITE_NOT_FOUND`, and `409 PLATFORM_HOTSITE_CONCURRENT_MODIFICATION` (a retryable lost-update on the config row).
  - `seo.ogImageUrl` (M18-S03) is an optional `string` — same path-shape validation as `branding.logoUrl` (empty, a permanent `tenants/<id>/hotsite/...` path, or a `tmp/<id>/...` staging path); goes through the same promotion/existence-check flow above. Uploaded via the `'seo-og-image'` purpose (see "Hotsite Image Upload" below), auto center-cropped client-side to 1200×630 before upload — unlike `branding.logoUrl` (auto-cropped to 1:1), since it's a landscape share-image card, not a small brand mark.
- `POST /v1/tenants/hotsite/publish` → `200 { isPublished: true }`; `400 PLATFORM_HOTSITE_NO_ENABLED_MODULES` if the layout has no `enabled: true` modules
- `POST /v1/tenants/hotsite/unpublish` → `200 { isPublished: false }`
- `GET /v1/tenants/hotsite/templates` → `200 [{ id, version, thumbnailUrl, capabilities }]` (TD56-S04) — the platform-owned template catalogue, identical for every tenant, in picker order. **No display strings**: names and descriptions are the web's, keyed by `id` in its locale files. `thumbnailUrl` is a resolved public URL; `capabilities` is derived from the template's enabled modules and variants and drawn from the closed `HOTSITE_TEMPLATE_CAPABILITIES` set in `@ikaro/types`. (The backend returns `{ templates: [...] }`; the BFF unwraps it.)
- `POST /v1/tenants/hotsite/templates/:templateId/apply` → body `{ content: { branding?, layout, seo? } }`, the manager's **current draft** (it may be unsaved), image fields as storage paths exactly like a `PATCH`; `200 { content: { branding, layout, seo }, appliedTemplate: { id, version }, appliedSampleTestimonials }` with image fields resolved to public URLs. **Pure**: it persists nothing, never changes `isPublished` or `updatedAt`, creates no Service and writes nothing to storage — the editor shows the result as its live draft and publishes through the normal flow. It keeps the draft's identity, SEO, `LEAD_FORM`/`CHATBOT` state, gallery images and testimonials, and takes everything presentational from the template; copy follows the **tenant's** language. Rules and fittings: `docs/BUSINESS_LOGIC_REFERENCE.md` § Hotsite template application. `:templateId` is a catalogue slug (`^[a-z0-9]+(-[a-z0-9]+)*$`, otherwise `400`).
  - `404 PLATFORM_HOTSITE_TEMPLATE_NOT_FOUND` — the id is not in the catalogue
  - `404 PLATFORM_TENANT_NOT_FOUND` — the caller's tenant no longer exists (the tenant's language is read to pick the copy)
  - `400` — the body does not match the shared layout schema, or a layout rule fails (the same codes as `PATCH`)
- All of these require JWT + `MANAGER` role — `STAFF` gets `403`

### **Chatbot Cap Status (Admin — UC-027 A5)**
Powers the red banner on the `CHATBOT` module's own config screen only (not shown for any other module type, and not shown on the visitor-facing widget — that's `GET /public/platform/chatbot/status` above).

- `GET /v1/tenants/chatbot/cap-status` → `200 { dailyCapReachedToday: boolean }` — `MANAGER` only (matches Hotsite Admin Management's all-MANAGER convention, since this reads out inside `/dashboard/hotsite`)
  - Reuses the identical per-tenant daily-cap `COUNT` query `POST /public/platform/chatbot/messages` already runs for cap enforcement (`docs/DATABASE_SCHEMA.md`'s `platform.chatbot_sessions` index on `(tenant_id, conversation_date)`) — not a new counting mechanism
  - Deliberately narrow: only reports the daily-cap condition. Concurrency cap, platform-wide spend breaker, and provider balance floor are not surfaced here — they stay covered by the visitor-facing "not available" state only, since they aren't specific to or actionable by one tenant

### **Lead Form Admin Config (Admin — UC-037)**

**One read endpoint; writes go through the generic hotsite endpoint.** The teaser fields (`title`/`subtitle`/`eyebrow`/`ctaLabel`/`variant`/`backgroundImageUrl`/`backgroundImagePosition`/`bgStyle`) live in `HotsiteConfig`'s `layout[]` entry for this module (same as every other module type), while `audienceMode`/`questions[]` live in the separate `LeadFormConfig` aggregate (deliberately — see `docs/DATABASE_SCHEMA.md` § `platform.lead_form_configs` for why: embedding up to 20 questions in the publicly-cached manifest would bloat it for every visitor who never opens the form). That split is correct and stays.

An earlier design (M20-S01–S08) gave this its own parallel `PATCH /v1/tenants/lead-form/config`, accepting `branding`/`layout`/`seo` as a redundant second copy of the same fields `PATCH /v1/tenants/hotsite` already accepted, purely so both aggregates could save in one transaction. That duplicated `UpdateHotsiteContentUseCase`'s own image-promotion/persist logic near-completely in a second use case, and the frontend had to special-case which endpoint to call depending on whether the manager was editing `LEAD_FORM`. M20-S08 folded `audienceMode`/`questions` into `PATCH /v1/tenants/hotsite` as two additional optional fields instead (see that endpoint's own doc above) — one use case, one endpoint, one transaction, no redundant field duplication. The panel's "Aplicar" button still only commits to the hotsite editor's temporary local draft; "Publicar" is still the persistence boundary, now always through the one generic mutation.

**The module's `enabled` on/off toggle** is also just `layout[].enabled` on that same generic `PATCH /v1/tenants/hotsite` call, exactly like every other module type — nothing special about it.

- `GET /v1/tenants/lead-form/config` → `200 { title, subtitle, eyebrow, ctaLabel, variant, backgroundImageUrl, backgroundImagePosition, bgStyle, audienceMode, questions: [{id,label,type,required,options?,order,hasSubmissions}] }` — `MANAGER` only. Teaser fields resolved from `HotsiteConfig`'s current layout entry, `audienceMode`/`questions` from `LeadFormConfig` — one read, two sources, merged before responding. `hasSubmissions` is computed with one tenant-scoped lookup of distinct question IDs from submission snapshots, so the config panel can decide whether removal needs confirmation without one request per question. This is a genuinely distinct read shape from `GET /v1/tenants/hotsite` (the `hasSubmissions` computation, the merge of two aggregates into one config-panel-shaped response), which is why it stays its own endpoint even though the write side folded away.
- Writes: see `PATCH /v1/tenants/hotsite` above — no separate PATCH here.

### **Lead Form Status (Admin, nav-gating — UC-041)**
Powers the dashboard's "Leads" sidebar item, which is **gated**, not always shown — a tenant that has never enabled the `LEAD_FORM` module gets no nav item pointing at a screen that would be permanently empty. Deliberately separate from `GET /v1/tenants/lead-form/config` above (which is `MANAGER`-only and returns far more than a boolean) because both `STAFF` and `MANAGER` need to know whether to render this nav item — mirrors `GET /public/platform/chatbot/status`'s own shape, admin-side instead of public-side.

- `GET /v1/tenants/lead-form/status` → `200 { enabled: boolean }` — `STAFF`\|`MANAGER`. Reads the `LEAD_FORM` module's `enabled` flag from `HotsiteConfig`'s layout array only — no `audienceMode`/`questions` exposed. Called server-side by `loadDashboardShellContext()` (`apps/web/shells/dashboard/model/dashboard-shell-context.ts`, called independently by every top-level dashboard section's own `layout.tsx` — there is no single shared layout) on every dashboard page load (cheap, single boolean) to decide whether to render the "Leads" item for `Sidebar`/`BottomNav`/`MoreSheet`

### **Leads Submissions (Admin — UC-041)**

- `GET /v1/tenants/lead-form/submissions?page=&pageSize=&search=&filters=&submittedFrom=&submittedTo=` → `200 { items: [{id, name, email, phone, submittedAt}], page, pageSize, total }` — `STAFF`\|`MANAGER`, ordered `submittedAt DESC`; `page` defaults to 1, `pageSize` to 20 (maximum 100)
  - `search` (optional, M20-S12) — **basic** free-text search: case-insensitive partial match against `name`, `email`, or any `platform.lead_form_answers` row's `question_label`/`answer_value` for that submission (`docs/DATABASE_SCHEMA.md`). **Non-empty required, no minimum length beyond that** (revised M20-S13, 2026-08-27 — the original M20-S12 design rejected anything under 3 characters, reasoning the backing `pg_trgm` GIN index can't accelerate a pattern with no extractable trigram; that reasoning about the index is still correct, but rejecting the request outright was reconsidered after a more precise cost estimate: the per-question match is an `EXISTS` correlated on `(tenant_id, submission_id)`, which `lead_form_answers`'s own `(tenant_id, submission_id, question_label)` index covers, so the unindexed fallback only costs a short ILIKE over one submission's own ≤20 answer rows — the real bound scales with a tenant's own submission count (up to ~730,000 at this feature's absolute configured ceiling), not the much larger cross-submission answer-row total. Rejecting a real short search (an age, "25") outright was judged the worse trade-off — full reasoning: `packages/validation/src/lead-form-submission.ts`). An empty `search` is rejected `400 GENERIC_VALUE_TOO_SHORT`. `search` and `filters` are mutually exclusive in one request — pass one or the other, never both (the UI's basic/advanced modes are alternatives, not combinable in M20). Sending both is rejected `400 GENERIC_VALUE_INVALID` before the query runs (story-discovery decision, M20-S12, 2026-08-27).
  - `filters` (optional, M20-S12) — **advanced**, structured, ANDed per-question search: a URL-encoded JSON array, `[{"questionLabel": "Qual seu estado civil?", "value": "casado"}, {"questionLabel": "Onde você mora?", "value": "São Paulo"}]`. Each entry becomes one `EXISTS (... WHERE question_label = :questionLabel AND answer_value ILIKE '%'||:value||'%')`, ANDed together — matches only a submission satisfying *every* filter. `questionLabel` matches by **exact equality** (populated from a dropdown — see the filter-options endpoint below — never free-typed), `value` by the same non-empty-only rule as `search` (M20-S13). Capped at 5 filters per request (`400 GENERIC_VALUE_OUT_OF_RANGE` beyond that) — a deliberate small bound, not a real usage limit, purely to keep one request's `EXISTS` chain bounded.
  - `submittedFrom`/`submittedTo` (optional, M20-S12) — a **date range**, each `YYYY-MM-DD`, expressed in the tenant's own `settings.businessHours.timezone`, both inclusive from the caller's perspective. Orthogonal to `search`/`filters` — combines with either (or neither) via `AND`, never a third mutually-exclusive mode; "leads from Aug 1–15" works standalone or narrowed further by a search term. Resolved server-side to a half-open UTC instant range `[submittedFrom's tenant-local midnight, day-after-submittedTo's tenant-local midnight)` via `localDateTimeToUTCIso()` (`apps/backend/src/shared/utils/calendar-date.ts` — the same real utility Chatbot's own tenant-timezone-aware `conversationDate` bucketing uses, not the UTC-naive `todayUTC()`/`startOfDayUTC()` pair that exists only for the platform-wide, not-tenant-scoped spend breaker). `submittedFrom > submittedTo` (when both given) → `400 GENERIC_VALUE_OUT_OF_RANGE`. Uses the existing `(tenant_id, submitted_at DESC)` index directly — no new index needed.
  - Empty/omitted `search`/`filters`/`submittedFrom`/`submittedTo` behaves exactly as before this addition. A result set of zero matches is `200 { items: [], total: 0 }`, never `404`.
- `GET /v1/tenants/lead-form/submissions/filter-options` → `200 { questionLabels: string[] }` — `STAFF`\|`MANAGER`. Distinct `question_label` values ever recorded for this tenant in `platform.lead_form_answers`, alphabetically ordered — **includes labels from questions since edited or removed from the live `LeadFormConfig`** (decided explicitly during design: a manager can still filter by an old question's answers even after changing the live form, since the filter matches the submission's own snapshot, not the current config). Powers the advanced filter's "pergunta" dropdown; not paginated (bounded by how many distinct questions a tenant has ever asked, not by submission volume).
- `GET /v1/tenants/lead-form/submissions/:id` → `200 { id, name, email, phone, answers: [{questionLabel, questionType, answerValue}], submittedAt, customerId: string | null }` — `STAFF`\|`MANAGER`. `customerId` is set when the submitter was an authenticated customer at submission time, `null` for a guest — powers the detail page's guest/customer indicator (M20-S10, story-discovery 2026-08-27)
  - `404` — submission doesn't exist in this tenant
- **Not implemented:** no CSV export endpoint — removed from this milestone's scope entirely (see `plan/M20-LEAD-FORM-MODULE.md` Non-Goals for the accepted-risk note this implies alongside UC-043's retention purge). Do not assume `GET .../submissions/export` exists.

### **Hotsite Image Upload (Admin — UC-027, M12-S02 + M12-S10; tmp/ staging — TD22)**
Generates a GCS signed **upload** URL for hotsite images (logo, hero/CTA backgrounds, gallery, about photos). Reuses the same `IStorageService`/`GcsSignedUrlAdapter` and upload constraints introduced for booking attachments in M115-S01 (15-minute *upload*-URL expiry, content-type lock, 10 MB cap) — no new upload mechanics.

> **Staging, not final placement (TD22):** the signed URL targets a `tmp/<tenantId>/<purpose>/<uuid>/<fileName>` path in the **private** media bucket — not the public hotsite bucket. Nothing uploaded here is public or permanent yet. The object only becomes a real, publicly-addressable hotsite asset once `PATCH /v1/tenants/hotsite` promotes it (see below). This closes three leaks the previous "upload straight to the public bucket" design had: an abandoned upload, an explicit "Remove" before save, and a superseded upload all used to leave an orphaned object in the public bucket forever (the promotion rules are in the `PATCH /v1/tenants/hotsite` entry above).

**BFF:** `POST /v1/tenants/hotsite/images/signed-url`
- Requires JWT + `MANAGER` role

- **Request body:**
  ```json
  {
    "fileName":    "logo.png",
    "contentType": "image/png",
    "purpose":     "branding"
  }
  ```
  `purpose`: one of `branding | hero | gallery | about | booking-cta | testimonials | seo-og-image | lead-form | content-block | section-background | service-profile` (M18-S03, extended M20-S08 and TD56; the closed list is `HOTSITE_IMAGE_PURPOSES` in `@ikaro/types`) — groups uploaded assets by what they're for; also encoded into the staging path so promotion can rebuild the permanent path without a second lookup.

- **Response (201 Created):**
  ```json
  {
    "signedUrl": "http://localhost:4443/ikaro-local/tmp/.../logo.png?X-Goog-Signature=...",
    "filePath":  "tmp/<tenantId>/<purpose>/<uuid>/logo.png",
    "expiresAt": "2026-05-12T00:08:44Z"
  }
  ```

**Storage path rule:** `tmp/<tenantId>/<purpose>/<uuid>/<fileName>` — staged in the **private** media bucket. Not public, not permanent, not yet referenced by anything durable.

`filePath` is what the frontend holds as the field's draft value until the next save. **`PATCH /v1/tenants/hotsite` promotes every `tmp/`-referenced field**: validates the tmp object exists in the private bucket and belongs to the caller's tenant, copies it to `tenants/<tenantId>/hotsite/<purpose>/<uuid>/<fileName>` in the **public** hotsite bucket, rewrites the stored reference to that permanent path, and deletes the tmp original. If the field previously pointed at a different permanent object, that old object is deleted too (delete-previous-on-replace); a field left untouched (still pointing at its existing permanent object) is neither re-promoted nor deleted. **Reading hotsite images back** (post-promotion) works differently from booking attachments: because the object lives in a public bucket, `GetHotsiteManifestUseCase`/`GetHotsiteContentUseCase` resolve `filePath` to a **permanent public URL** via `IStorageService.getPublicUrl()` — a pure string template, no signed URL, no expiry, nothing to regenerate. The admin endpoint (`GET /v1/tenants/hotsite`) and the public manifest (`GET /v1/public/platform/manifest/:slug`) both return this same resolved address. This is what makes the manifest safely cacheable (`Cache-Control: public, max-age=300`, ISR, future CDN) — an expiring signed URL embedded in cached content would eventually serve a broken image.

(Contrast with booking attachments below, where the bucket is private and a fresh *read*-signed URL genuinely must be minted per display.)

**Error responses:** same constraint set as booking attachments (a plain Zod `400` for a bad `fileName` or unsupported `contentType`, plus `400` for an unknown `purpose`) — see §3 Media Upload below for the shared validation table. `PATCH /v1/tenants/hotsite` additionally returns `400 PLATFORM_HOTSITE_IMAGE_NOT_UPLOADED` for a `tmp/` path that doesn't exist or belongs to another tenant.

### **Hotsite Image Preview — Private Read Signed URL (Admin — TD22)**
A not-yet-promoted `tmp/` image lives in the private bucket, so it can't resolve via the public-bucket string template the admin editor otherwise uses for hotsite images. This endpoint mints a fresh private *read*-signed URL for previewing one — used whenever the editor re-mounts a field showing a `tmp/`-prefixed value with no local blob preview left (e.g. switching tabs before the first save).

**BFF:** `POST /v1/tenants/hotsite/images/read-signed-url`
- Requires JWT + `MANAGER` role

- **Request body:**
  ```json
  { "filePath": "tmp/<tenantId>/<purpose>/<uuid>/logo.png" }
  ```

- **Response (201 Created):**
  ```json
  {
    "signedUrl": "http://localhost:4443/ikaro-local/tmp/.../logo.png?X-Goog-Signature=...",
    "expiresAt": "2026-05-12T00:08:44Z"
  }
  ```

**Error responses:** `400 PLATFORM_HOTSITE_IMAGE_NOT_UPLOADED` — `filePath` isn't a `tmp/<callerTenantId>/...` path.

### **Hotsite Image Delete (Admin)**
**BFF:** `POST /v1/tenants/hotsite/images/delete` -> `204 No Content`
- Requires JWT + `MANAGER` role
- **Request body:** `{ "filePath": "tenants/<tenantId>/hotsite/..." }` — or a `tmp/<tenantId>/...` staging path (the BFF validates the shape with a regex; the backend route is `/tenants/hotsite/images/delete`).

### **Hotsite Gallery — Feature a Booking Photo (Admin — UC-027, M12-S02 + M12-S10)**
Lets the admin curate the GALLERY module's "before/after" showcase by selecting a photo straight from one of the tenant's own bookings — guest or authenticated-customer, it makes no difference; `tenantId` is the only check that matters.

**BFF:** `POST /v1/tenants/hotsite/gallery/feature-booking-photo`
- Requires JWT + `MANAGER` role

- **Request body:**
  ```json
  { "bookingId": "uuid", "filePath": "tenants/<tenantId>/bookings/<bookingId>/car-front.jpg", "photoType": "before" }
  ```

- **Response (201 Created):**
  ```json
  {
    "filePath":  "tenants/<tenantId>/hotsite/gallery/<uuid>/car-front.jpg",
    "url":       "https://storage.googleapis.com/ikaro-hotsite-public-prod/tenants/.../car-front.jpg",
    "photoType": "before"
  }
  ```

**What happens server-side:**
1. The BFF requires `filePath` to contain `/bookings/<bookingId>/` (`400 PLATFORM_FEATURED_PHOTO_PATH_MISMATCH`)
2. The backend requires `filePath` to be under the caller's tenant and the object to exist (`400 PLATFORM_HOTSITE_IMAGE_NOT_UPLOADED`), and returns the request's `photoType`
3. Copies the object from the private booking-photos path to `tenants/<tenantId>/hotsite/gallery/<uuid>/<fileName>` in the **public** hotsite bucket via `IStorageService.copy()` — a copy, not a live reference, so the featured image survives independently of whatever later happens to the source booking (archival, an LGPD erasure request, a dispute, etc.)

**Intended rule:** the server loads the `Booking` by `(tenantId, bookingId)` (`404` if it doesn't belong to the caller's tenant) and derives `photoType` by checking whether the photo is present in `booking.beforeServicePhotoUrls` (→ `"before"`) or `booking.afterServicePhotoUrls` (→ `"after"`) — **never** trusts a client-supplied type; a photo absent from both → `400` (the integrity check confirming the photo genuinely belongs to that booking). **Not enforced today:** `FeatureBookingPhotoUseCase` (`apps/backend/src/contexts/platform/application/use-cases/feature-booking-photo.use-case.ts`) loads no booking and uses the client's `photoType`.

The frontend then includes the returned `{ url, photoType }` (plus `bookingId` and an optional `caption`) as a `GalleryImage` entry in the next `PATCH /v1/tenants/hotsite` call — see `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` §4.

**Error responses:**
- `400 PLATFORM_FEATURED_PHOTO_PATH_MISMATCH` — `filePath` is not under the given `bookingId`
- `400 PLATFORM_HOTSITE_IMAGE_NOT_UPLOADED` — `filePath` is another tenant's or no object exists there
- `403` — caller is `STAFF`, not `MANAGER`

### **Service Management (Admin - UC-012, UC-013)**
- `GET /public/services` -> List **active-only** services for the hotsite (Public, no JWT — `X-Tenant-Slug` header). **Unpaginated** — no `limit`/`offset` query params accepted; returns `{ items: [...] }` (`HotsiteServiceListResponse`, see Pagination Strategy Pattern D above). Each item includes:
  ```json
  {
    "id": "uuid", "name": "Coleta e Entrega", "description": "...",
    "price": { "amount": 20.00, "currency": "BRL", "formatted": "R$ 20,00" },
    "durationMinutes": 15, "loyaltyPointsValue": 1,
    "requiresPickupAddress": true,
    "isActive": true, "createdAt": "2026-01-01T00:00:00.000Z",
    "bookingModel": "APPOINTMENT",
    "resourceRequirements": [{ "requirementId": "uuid", "label": null, "type": "STAFF", "selectionMode": "CUSTOMER_CHOICE", "requiredQuantity": 1 }],
    "legs": null,
    "bookingPolicy": {
      "effectiveMinBookingAdvanceHours": 0, "effectiveMaxBookingAdvanceDays": 90,
      "durationPolicy": "FIXED", "durationMinMinutes": null, "durationMaxMinutes": null, "durationIncrementMinutes": null,
      "pricingPolicy": "FIXED", "pricingIncrementMinutes": null, "pricePerIncrementAmount": null, "minimumChargeAmount": null,
      "recurrenceEligible": false, "recurringHorizonDays": null, "availabilityAlertEligible": false
    },
    "publicSlug": null
  }
  ```
  `publicSlug` (TD56-S03) is the address segment of the service's own page — **non-null only while that page is published**; it is how a Service List card set to `itemAction: "details"` knows whether it may link to `/{slug}/services/{publicSlug}` or must keep its booking action. The profile content and the publish flag are never part of this list.
  Response shape: `{ "items": [ { ...above... }, ... ] }`. The frontend uses `requiresPickupAddress` to show/hide the address field as services are added to the basket. **Whitelisted (M23-S29):** the BFF maps the backend result through `toPublicServiceResponse` (`services.mapper.ts`) naming every field explicitly — never an object spread. `resourceRequirements`/`legs[].resourceRequirements` carry `requirementId`, `label` (nullable, TD72-S07: the web names a requirement row "{type} · {label}" and keys recurring lines by the id), `type`, `selectionMode`, `requiredQuantity` only (no `resourcePoolIds` — which resources a requirement is restricted to is not public; see `resource-options` below); `legs[]` carry `legIndex`, `name`, `durationMinutes`, `transitionGapAfterMinutes`; `bookingPolicy` carries only the duration/pricing fields plus `recurrenceEligible`/`recurringHorizonDays` (read by the recurring-booking client-side service filter), `availabilityAlertEligible` (read by the calendar step to decide whether to offer "Avise-me quando abrir", M23-S31) and the service's **effective booking window** — `effectiveMinBookingAdvanceHours` / `effectiveMaxBookingAdvanceDays` (M23-S33: its own override clamped to the tenant window, resolved by the backend on every read; the booking page takes the smallest maximum and largest minimum across the basket). Never sent publicly: every raw `*Override`, `defaultApprovalMode`, `manualHoldMinutes`, `classResourceSlots`, `bufferAfterMinutes`, `tenantDefaultBufferMinutes`. The staff service result (`GET /services`, `/services/:id`, edit-view) carries both the raw `bufferAfterMinutes` (`null` = inherit) and the backend-resolved `tenantDefaultBufferMinutes` (TD51-S00).
- `GET /services` -> List **all** services for the tenant, including `isActive: false` (STAFF|MANAGER). Returns `{ items: [...], total: number }` (`StaffServiceListResponse`) — each item uses `serviceId` (not `id`) and `price: { amount, currency }` (no `formatted`); see `StaffServiceResponse` in `service.dto.ts`. Lives on the bare `/services` path — see `docs/BFF_ARCHITECTURE.md` for why the public list moved to `/public/services` (`M13-S05`).
- `GET /services/:id` -> Single service by id, active or inactive (STAFF|MANAGER). `StaffServiceResponse`. `404` if not found or wrong tenant.
- `GET /services/:id/edit-view` -> The Serviços edit page's composite read (STAFF|MANAGER; added M22-S04): `{ service: StaffServiceResponse, intakeSchema: ServiceIntakeSchemaResponse }` (`StaffServiceEditViewResponse`). BFF-only — it fans out to backend `GET /services/:id` and `GET /services/:id/intake-schema` so `apps/web` consumes one contract (`docs/BFF_ARCHITECTURE.md` § composite views). `404` if the service is not found or belongs to another tenant.
- `POST /services` -> Create service (STAFF|MANAGER). Body: `name`, `priceAmount` (> 0; the response carries `price: { amount, currency }`), `durationMinutes`, `loyaltyPointsValue` (≥ 0), optional `description` and `isActive`. Body includes `requiresPickupAddress: boolean` (default `false`), and, from M22 Cluster 2, `bookingModel: 'APPOINTMENT'|'SESSION'` (UC-056, default `APPOINTMENT`) and, when `bookingModel: 'SESSION'`, `classResourceSlots` (UC-056 step 3 — inert until M24).
- `PATCH /services/:id` -> Update service details/price/duration/`requiresPickupAddress` (STAFF|MANAGER). From M22 Cluster 2, also accepts `bufferAfterMinutes: number | null` (UC-053; `null` clears the override so the service inherits the tenant's current `serviceBufferMinutes`; TD51-S00) and `bookingModel` (UC-056, immutable once the service has booking history).
- `DELETE /services/:id` -> Deactivate service (STAFF|MANAGER). The BFF returns `204 No Content`; the backend itself answers `200`.
- `PATCH /services/:id/activate` -> Reactivate a deactivated service (STAFF|MANAGER).

### **Service Extensions — M22 Cluster 2 (UC-050–056)**

> Auth: JWT + `MANAGER|STAFF` on every endpoint below (same as UC-012/013 — this stays a Service management surface, not the MANAGER-only Resource Management restriction M21 Cluster 1 introduced).

- `PATCH /services/:id/resource-requirements` -> Set/replace a flat (non-legged) service's resource requirements (UC-050 create/edit, UC-051 for a bundle). Body:
  ```json
  {
    "resourceRequirements": [
      { "type": "STAFF", "selectionMode": "CUSTOMER_CHOICE", "resourcePoolIds": ["uuid", "uuid"], "requiredQuantity": 1 },
      { "type": "EQUIPMENT", "selectionMode": "AUTO_ANY" }
    ]
  }
  ```
  - **Requirement identity (TD72):** every requirement and leg in the dashboard service response (the public hotsite list carries `requirementId` and `label` on every requirement, never the pool ids) carries an `id`, and a requirement a `label` (`null` when unset). Both are optional on write: an item with no `id` is matched to the stored requirement of the same type while the service holds one of that type (a leg to the stored leg at the same `legIndex`), so a client that never sends ids keeps the ids it had; with two or more stored requirements of the type it is never matched by type (it is a new requirement when the request names stored ones of that type by id, otherwise `422 BOOKING_SERVICE_RESOURCE_REQUIREMENT_ID_REQUIRED`, field `resourceRequirements.<i>.id`); a label left out keeps the stored label and `null` clears it (max 80 characters). An `id` the service does not hold, or one sent twice, is `422 BOOKING_SERVICE_RESOURCE_REQUIREMENT_INVALID` (fields `id`; legs: `BOOKING_SERVICE_LEG_INVALID`)
  - `200` on success. A flat APPOINTMENT service may be saved with `resourceRequirements: []` (resource-free, LOCATION fallback); each leg's list keeps `min(1)` (TD51-S00)
  - `422` if no active resource of a chosen type exists (UC-050 A1)
  - `422` `BOOKING_SERVICE_RESOURCE_REQUIREMENT_INVALID` (field `requiredQuantity`) if a requirement's `requiredQuantity` exceeds its eligible resources — the explicit `resourcePoolIds`, or every active resource of the type when none is set (UC-050 A3); the same check applies to each leg's requirements on `PUT /services/:id/legs`
  - `409` if the service has `legs` set (UC-050 A2)
  - **Several requirements of one type (TD72):** allowed, flat and per leg. Each refusal is a `422` with its own code and a `field` naming the row (`resourceRequirements.<i>.<prop>`; on `PUT /services/:id/legs`, `legs.<legIndex>.resourceRequirements.<i>.<prop>`): `BOOKING_SERVICE_RESOURCE_REQUIREMENT_LABEL_REQUIRED` (a type that appears more than once needs a label on each requirement), `…_LABEL_DUPLICATE` (unique per type, trimmed, case-insensitive), `…_TYPE_LIMIT_EXCEEDED` (more than 4 of one type), `…_UNIT_LIMIT_EXCEEDED` (the `requiredQuantity` of a service or leg adds up to more than 8), `…_COMBINED_DEMAND_UNSATISFIABLE` (the requirements of one type cannot all be filled at once, a resource fills only one of them), `…_LOCATION_NOT_REPEATABLE` and `…_ID_REQUIRED`

- `PUT /services/:id/legs` -> Set/replace a service's sequential legs (UC-052). Clears `resourceRequirements`/`bufferAfterMinutes` on save. Body:
  ```json
  {
    "legs": [
      { "legIndex": 0, "name": "Sauna", "durationMinutes": 20, "resourceRequirements": [{ "type": "ROOM", "selectionMode": "AUTO_ANY" }], "transitionGapAfterMinutes": 10 },
      { "legIndex": 1, "name": "Massagem", "durationMinutes": 50, "resourceRequirements": [{ "type": "STAFF", "selectionMode": "CUSTOMER_CHOICE" }, { "type": "ROOM", "selectionMode": "AUTO_ANY" }], "transitionGapAfterMinutes": 5 }
    ]
  }
  ```
  - `200` on success; response includes the computed total span
  - `422` if fewer than 2 legs (UC-052 A1)
  - `409` `BOOKING_SERVICE_LEGS_CUSTOM_DURATION_CONFLICT` if the service has `durationPolicy = CUSTOMER_SELECTED` (UC-052 A2)

- `POST /services/:id/intake-schema` -> Publish a new booking-intake schema version (UC-054). Body:
  ```json
  {
    "questions": [{ "fieldKey": "accessNeeds", "label": "Necessidades de acesso", "type": "FREE_TEXT", "required": false }],
    "consentText": "...", "requiresNamedAttendees": true, "participantCountRequired": true
  }
  ```
  - `201` on success — new version `is_active = true`, previous version `is_active = false`

- `GET /services/:id/intake-schema` -> Read a service's active intake schema and its most recent previous versions — `history` is capped at the 5 latest (`SERVICE_INTAKE_HISTORY_LIMIT` in `@ikaro/types`), older versions stay stored but are not listed (UC-054 read path; added M22-S04, 2026-09-18 — no read endpoint existed for the aggregate `POST` above published to). Response:
  ```json
  {
    "active": { "version": 2, "questions": [...], "consentText": "...", "consentVersion": 2, "requiresNamedAttendees": true, "participantCountRequired": true, "createdAt": "..." },
    "history": [ { "version": 1, "questions": [...], "consentText": "...", "consentVersion": 1, "requiresNamedAttendees": false, "participantCountRequired": false, "createdAt": "..." } ]
  }
  ```
  - `200` on success — `active: null` if no version has ever been published
  - `404` if the service doesn't exist or belongs to another tenant
  - Backed by one bounded read, `IServiceIntakeSchemaRepository.findLatestByServiceId(…, SERVICE_INTAKE_HISTORY_LIMIT + 1)`, partitioned by `isActive` (the active version is always the newest) — the payload does not grow with every publish; no separate per-version endpoint

- `GET /services/:id/intake-schema/public` -> Read a service's **active** intake schema only (UC-068 step 1; M23-S02, locked at story-discovery). **BFF route (what the web calls): `GET /public/services/:id/intake-schema`** (`services.public.controller.ts`, `@Public`, `X-Tenant-Slug`); the path above is the backend's. Public — no auth guard, reuses `GetServiceIntakeSchemaUseCase` but returns only the `active` half of its result, never `history` — a customer has no reason to see prior form versions. Distinct path from the staff-facing `GET /services/:id/intake-schema` above (same path can't carry two different guards/handlers). Response:
  ```json
  { "active": { "version": 2, "questions": [...], "consentText": "...", "consentVersion": 2, "requiresNamedAttendees": true, "participantCountRequired": true, "createdAt": "..." } }
  ```
  - `200` on success — `active: null` if no version has ever been published (including for an inactive service — `IServiceRepository` has no lightweight active-only existence check, and an inactive service can't be booked regardless via the existing `BOOKING_SERVICE_NOT_ACTIVE` guard on `POST /bookings`, so this read intentionally doesn't add one)
  - `404` if the service doesn't exist or belongs to another tenant
  - BFF: fronted by the existing `apps/bff/src/features/booking/services.public.controller.ts` (already exists — only had the services-list route before this story)

- `GET /services/:id/resource-options` -> The resources a customer may pick for each of a service's `CUSTOMER_CHOICE` requirements (UC-061/064/065; M23-S29). **BFF route (what the web calls): `GET /public/services/:id/resource-options`** (`services.public.controller.ts`, `@Public`, `X-Tenant-Slug`). Backend: public, no role guard (`service-public.controller.ts`). Response:
  ```json
  { "requirements": [ { "requirementId": "uuid", "label": "Lighting kit", "serviceId": "uuid", "legIndex": null, "resourceType": "STAFF", "selectionMode": "CUSTOMER_CHOICE", "requiredQuantity": 1, "options": [ { "resourceId": "uuid", "name": "Camila Duarte" } ] } ] }
  ```
  - **TD72:** one entry per requirement, in the service's requirement order, each with the `requirementId` a pick names and the tenant-entered `label` (`null` when the requirement has none). Only `CUSTOMER_CHOICE` requirements are returned; flat requirements carry `legIndex: null`, a legged service's requirements carry their leg's `legIndex`. A service with none returns `{ "requirements": [] }`.
  - `options` are the tenant's **active** resources of that `type`, restricted to `resourcePoolIds` when it is non-null and non-empty (an empty array is unrestricted), ordered by name. A requirement with no eligible resource returns `options: []` — never an error. Only `{ resourceId, name }` is exposed: never `refId`, working hours or the linked staff record. `name` is the resource's stored display name.
  - `404 BOOKING_SERVICE_NOT_FOUND` if the service doesn't exist, belongs to another tenant, **or is inactive** (unlike `intake-schema/public`, which answers `{ active: null }` for an inactive service).
- `GET /services/:id/quote?durationMinutes=` -> What booking creation would persist for the chosen duration (UC-067; M23-S29). **BFF route: `GET /public/services/:id/quote`** (`@Public`, `X-Tenant-Slug`; the query is validated by `QuoteQuerySchema`). Wraps `BookingQuoteService.quote()` unchanged. Response: `{ "durationMinutes": 90, "price": { "amount": 100, "currency": "BRL" } }`.
  - A `FIXED`-duration service ignores `durationMinutes` and returns its own price/duration. A `CUSTOMER_SELECTED` service validates min/max/increment and prices per increment with the minimum-charge floor.
  - `404 BOOKING_SERVICE_NOT_FOUND` (unknown, other tenant or inactive); `422 BOOKING_DURATION_OUT_OF_RANGE` (missing or out-of-range duration for a `CUSTOMER_SELECTED` service); `400` for a non-numeric / non-positive `durationMinutes`.

- `PATCH /services/:id/public-page` -> Publish or unpublish a service's own public page and set its content (UC-013 A5; TD56-S03). **BFF route (what the web calls): `PATCH /v1/services/:id/public-page`** (`@Roles('MANAGER','STAFF')`, `services.controller.ts`); backend `service-public-page.controller.ts` (`StaffOrManagerRoleGuard`). Every field optional; an omitted one is unchanged. **There is no slug field** — the system generates it on the first publish (`ServicePublicSlug.fromName`, with the last 6 characters of the service id appended when another service of the tenant already holds the plain slug) and never changes it. Body:
  ```json
  {
    "published": true,
    "profile": {
      "coverImageUrl": "tmp/<tenantId>/service-profile/<uuid>/cover.webp",
      "galleryImageUrls": ["tenants/<tenantId>/hotsite/service-profile/<uuid>/g1.webp"],
      "longDescription": "Uma pausa para o corpo e para a mente.\n\n- Acolhimento",
      "inclusions": ["Óleos essenciais", "Chá de boas-vindas"],
      "preparationNotes": "Chegue com 10 minutos de antecedência."
    }
  }
  ```
  Bounds (`SERVICE_PUBLIC_PROFILE_LIMITS` in `@ikaro/types`, enforced by `UpdateServicePublicPageSchema` and again by the `ServicePublicProfile` value object): gallery ≤ 8 images; `longDescription` ≤ 4000 characters of restricted Markdown (never HTML); `inclusions` ≤ 12 items × 120 characters (blank rows dropped); `preparationNotes` ≤ 1000. `profile: null` clears the stored content; omitting it leaves it. Unpublishing keeps the slug and the profile, so republishing restores the same URL.
  - Images: a `tmp/<tenantId>/service-profile/<uuid>/<file>` path (uploaded through the MANAGER-only `POST /v1/tenants/hotsite/images/signed-url` with purpose `service-profile`) is validated and checked outside the transaction, moved to `tenants/<tenantId>/hotsite/service-profile/…` in the public bucket **after the save commits**, and a superseded permanent image of this prefix is deleted then; anything else (another tenant's tmp path, a booking-shaped tmp path, a hotsite image, a path that was never uploaded) is `400 BOOKING_SERVICE_PUBLIC_PROFILE_INVALID`. A hotsite save never deletes a service image and the reverse.
  - Response `200`: `{ "id": "uuid", "publicPagePublished": true, "publicSlug": "massagem-relaxante", "publicProfile": { ... } }` — `coverImageUrl` and every `galleryImageUrls` entry are **full public URLs** (a tmp upload comes back as its permanent object's URL); the stored value stays the path, and the request still takes only paths (a URL in the body is `400 BOOKING_SERVICE_PUBLIC_PROFILE_INVALID`) — see Base Standards § 5. `StaffServiceResponse` (`GET /services/:id`, the list and the edit view, and the create and update results) also carries `publicPagePublished`, `publicSlug` (read-only) and `publicProfile`, with the same resolved URLs.
  - Works on an inactive service (the page can be prepared while the service is off); the page simply is not visible until it is active.
  - After the commit the use case asks the hotsite to revalidate its public pages (best-effort: a failure is swallowed, the save already succeeded) and `CachingServiceRepository` invalidates the tenant's services list cache, so a publish or unpublish reaches the public site at once.
  - `404 BOOKING_SERVICE_NOT_FOUND` (unknown or another tenant); `400 BOOKING_SERVICE_PUBLIC_PROFILE_INVALID`; `409 BOOKING_SERVICE_PUBLIC_SLUG_TAKEN` (retryable — two same-named services were first published at the same instant); `403` for a `CUSTOMER`.

- `GET /services/by-slug/:publicSlug` -> The profile-facing content of one **published, active** service (UC-109; TD56-S03). **BFF route (what the web calls): `GET /v1/public/services/by-slug/:publicSlug`** (`services.public.controller.ts`, `@Public`, `X-Tenant-Slug`; the slug param is refused with `400` unless it matches `[a-z0-9-]{3,60}`). Backend: public, no role guard, tenant from `X-Tenant-ID` (`service-public.controller.ts`, declared before every `:id/...` route so `by-slug` can never be read as an id). Response `200`:
  ```json
  {
    "id": "uuid", "name": "Massagem Relaxante", "description": "...",
    "price": { "amount": 120.00, "currency": "BRL", "formatted": "R$ 120,00" },
    "durationMinutes": 60, "loyaltyPointsValue": 8, "durationPolicy": "FIXED",
    "publicSlug": "massagem-relaxante",
    "profile": { "coverImageUrl": "https://<public host>/<bucket>/tenants/<tenantId>/hotsite/service-profile/<uuid>/cover.webp", "galleryImageUrls": [], "longDescription": "...", "inclusions": [], "preparationNotes": null }
  }
  ```
  `coverImageUrl` and `galleryImageUrls` are full public URLs resolved by the backend (`GetPublicServiceBySlugUseCase`, Base Standards § 5); the page renders them as given, and the BFF passes them through unchanged.
  `durationPolicy: "CUSTOMER_SELECTED"` tells the page to show neither price nor duration (the booking flow quotes them). **Whitelisted:** the BFF names every field (`toPublicServiceDetailResponse`) — never the booking policy, resource requirements, legs, intake schema or buffers. `404 BOOKING_SERVICE_NOT_FOUND` for an unknown slug, another tenant's slug, an **unpublished** page or an **inactive** service — one answer for all of them. It does not know whether the hotsite is published; the web page checks that.

- `PATCH /services/:id/booking-policy` -> Set an appointment service's booking policy (UC-055). Body:
  ```json
  {
    "defaultApprovalMode": "MANUAL_APPROVAL", "manualHoldMinutes": 30,
    "cancellationWindowHoursOverride": null, "rescheduleWindowHoursOverride": null,
    "minBookingAdvanceHoursOverride": null, "maxBookingAdvanceDaysOverride": null,
    "recurrenceEligible": true, "recurringHorizonDays": null, "availabilityAlertEligible": true,
    "durationPolicy": "CUSTOMER_SELECTED", "durationMinMinutes": 60, "durationMaxMinutes": 480, "durationIncrementMinutes": 30,
    "pricingPolicy": "PER_TIME_INCREMENT", "pricingIncrementMinutes": 60, "pricePerIncrementAmount": 50.00, "minimumChargeAmount": 100.00
  }
  ```
  - `recurringHorizonDays`: integer 1–180 or `null` — the maximum term of a recurring schedule for this service; `null` inherits the 90-day platform default (UC-055 step 3)
  - `minBookingAdvanceHoursOverride` / `maxBookingAdvanceDaysOverride` (M23-S33): the tenant window is the ceiling — an override can only tighten it. `200` responses (and every service read) also carry the resolved `effectiveMinBookingAdvanceHours` / `effectiveMaxBookingAdvanceDays` (`max(override, tenant min)` / `min(override, tenant max)`; `effectiveMaxBookingAdvanceDays` is also clamped to the days until the billing `bookableUntil` cap, display only, M26-S18b: the override validation below still uses the unclamped tenant window); they are response-only and ignored in a request
  - `200` on success
  - `422` with one code per reason (TD57-S02 split the former catch-all `BOOKING_SERVICE_BOOKING_POLICY_INVALID`), always naming the offending `field`:
    - `BOOKING_SERVICE_POLICY_DURATION_DETAILS_REQUIRED` (`durationMinMinutes`): `CUSTOMER_SELECTED` without min, max and increment
    - `BOOKING_SERVICE_POLICY_DURATION_RANGE_INVALID` (`durationMaxMinutes`): max below min
    - `BOOKING_SERVICE_POLICY_PRICING_DETAILS_REQUIRED` (`pricingIncrementMinutes`): `PER_TIME_INCREMENT` without increment and price per increment
    - `BOOKING_SERVICE_POLICY_INCREMENT_PRICING_REQUIRES_CUSTOM_DURATION` (`durationPolicy`): `PER_TIME_INCREMENT` without `CUSTOMER_SELECTED`
    - `BOOKING_SERVICE_POLICY_MAX_ADVANCE_EXCEEDS_TENANT` (`maxBookingAdvanceDaysOverride`, M23-S33): `params.maxAdvanceDays` is the business maximum
    - `BOOKING_SERVICE_POLICY_MIN_ADVANCE_BELOW_TENANT` (`minBookingAdvanceHoursOverride`, M23-S33): `params.minAdvanceHours` is the business minimum
    - `BOOKING_SERVICE_POLICY_WINDOW_EMPTY` (`minBookingAdvanceHoursOverride`, M23-S33): the effective minimum notice (in whole days) is not shorter than the effective maximum; `params.minAdvanceHours` and `params.maxAdvanceDays` are the effective values

    An override that merely went stale after the tenant shrank its window does not block saving the rest of the policy; it is clamped on read
  - `422` if `durationPolicy = CUSTOMER_SELECTED` with no `pricingPolicy` (UC-055 A2)
  - `409` `BOOKING_SERVICE_LEGS_CUSTOM_DURATION_CONFLICT` if `durationPolicy = CUSTOMER_SELECTED` on a service that has `legs` (UC-055 A4)
  - `400` (request validation, `violations[]`, no error `code`) if `recurringHorizonDays` is outside 1–180 or not an integer (UC-055 A3); the dashboard validates the same bounds inline so it never sends one
  - `409` `BOOKING_SERVICE_BOOKING_CONFIG_MODEL_MISMATCH` if the service's `bookingModel` is `SESSION` (UC-055 A6)
  - Setting `recurrenceEligible: true` is not validated against the service's resource requirements; a service that fails UC-070's eligibility (A7) is still saved and simply cannot be recurred

- `GET /schedule/day-grid?date=` -> Combined multi-resource day grid (UC-057). MANAGER only.
  ```json
  { "date": "2026-08-04", "columns": [{ "resourceId": "uuid", "name": "Camila Duarte", "type": "STAFF", "blocks": [{ "startsAt": "...", "endsAt": "...", "kind": "BOOKING"|"CLASS_SESSION", "refId": "uuid", "gap": { "source": "SERVICE_BUFFER"|"RESOURCE_TURNOVER", "minutes": 60, "serviceName": "Polimento"|null }|null }] }] }
  ```
  `endsAt` includes the held time after the booking. `gap` (M18-S10) says why: `serviceName` is the booking line's own service-name snapshot and is set only for `SERVICE_BUFFER`; `gap` is `null` for a `CLASS_SESSION` and for a row with no recorded gap (no gap, or written before the gap was recorded — the web then shows "Origem não registrada" when `endsAt` still runs past the booking's end). The web draws the held segment from `endsAt`; `gap` only supplies the label.

**`GET /schedule/availability` (UC-011) — extended by M22 Cluster 2 (UC-058, UC-059):** the existing endpoint's response was unchanged in shape by M22 (TD51-S01 later added `appointmentEndsAt` to each slot — see § Customer Availability); internally, once a queried service has non-default `resourceRequirements`/`legs`, the backend scopes the query to the relevant `resourceId(s)` via `IBookingAvailabilityPort` against `booking.resource_occupancy` instead of the whole tenant — see `docs/DOMAIN_MODEL.md`. **M23-S29 — two optional params on `GET /schedule/availability` and `GET /schedule/availability/summary`:** `resourceSelections` — the customer's picks for the queried services' `CUSTOMER_CHOICE` requirements, encoded as **one comma-joined param** `<serviceId>:<requirementId>:<resourceId>[,…]` (TD72: the requirement id names the service's requirement, the service id is redundant but part of the grammar; the `serviceIds` convention; at most 100 items; the grammar is built and parsed by one codec in `@ikaro/types` (`resource-selection-query.ts`), and `ResourceSelectionsQuerySchema` in `@ikaro/validation` adds the UUID checks; the by-type four-part form was removed in TD72 Story 7 and is a `400`) — and `durationMinutes` (the chosen duration of the one `CUSTOMER_SELECTED` service). With either present the engine computes availability for the services' **full** requirements with the picks pinned — bundle intersection, leg chain and `requiredQuantity` all still apply — through the availability **read** engine (`resolveActiveCandidates`), never the explicit-`resourceId` bypass; the duration is validated by the same `BookingQuoteService` rules and used as that service's duration. Absent both, behaviour is byte-identical to before. See `docs/BUSINESS_LOGIC_REFERENCE.md` § Pinned selections and a chosen duration. Errors: `400` — `resourceId` together with `resourceSelections` (mutually exclusive) or a malformed item; `422 BOOKING_RESOURCE_REQUIREMENT_UNKNOWN` (TD72) — a pick whose requirement id belongs to none of the queried services (another tenant's id included); `422 BOOKING_SERVICE_RESOURCE_TYPE_UNAVAILABLE` — a pick that is not one of the service's `CUSTOMER_CHOICE` requirements, or names an inactive / out-of-pool / wrong-type / other-tenant resource; `422 BOOKING_DURATION_OUT_OF_RANGE` — a missing (once either param is sent) or out-of-range duration for a `CUSTOMER_SELECTED` service; `422 BOOKING_INVALID_MULTIPLE_VARIABLE_SERVICES` — `durationMinutes` with more than one `CUSTOMER_SELECTED` service in `serviceIds` (a `durationMinutes` sent when no requested service is `CUSTOMER_SELECTED` is ignored, as on `POST /bookings`). An **explicit `resourceId` still bypasses the queried service's requirements** (it uses only that resource's own schedule), so it is a manager/staff single-resource view, not what the guest/customer booking flow uses. BFF: both public routes validate the new params and forward `resourceSelections` to the backend verbatim (a parsed array would not round-trip through axios).

---

## 3. Booking Lifecycle

> **The billing `bookableUntil` cap (M26-S18b, UC-136 A11).** Once a manager saves the removal of the `BOOKING` feature, every route below that creates or moves a commitment refuses one whose **end** (`scheduledAt` + duration) is after the local midnight that starts the removal's effective date, with `422 BOOKING_TOO_FAR_AHEAD` (the same code as the booking window; an end exactly at that midnight is accepted). It applies to **every actor, with no exemption**: `POST /bookings`, `POST /bookings/authenticated`, `POST /bookings/staff`, both reschedule routes (`reschedule-customer` and `reschedule-admin`, the M23-S08 worklist reschedule included, where the entry stays `OPEN` with `errorCode: BOOKING_TOO_FAR_AHEAD`), `PATCH /bookings/{id}/approve` **when it carries a new `scheduledAt`** (approval at the requested time adds nothing and is never refused), `POST /recurring-booking-schedules` (the whole term, `endsOn` and the last occurrence's end, for a customer, for staff on a customer's behalf and for a renewal; a request that reaches the cap is refused whole), and `POST` / `PATCH /availability-alerts` (the alert's last matchable instant). The recurring-schedule approve and the availability reads are not capped. A tenant with no removal pending sees no change. The cap is internal: no response carries it, and the read clamps the day counts the pickers use (the manifest `booking.maxBookingAdvanceDays`, a service's `effectiveMaxBookingAdvanceDays`, `reschedule.window.maxAdvanceDays`) to the days until it (`docs/BUSINESS_LOGIC_REFERENCE.md` § The billing `bookableUntil` cap).

### **Media Upload (UC-001, UC-002, UC-005b, UC-009)**
Used to upload photos before creating a booking (UC-001/UC-002), when submitting more info as a guest (UC-005b), or when marking a booking complete (UC-009).

**BFF:** `POST /v1/bookings/attachments/signed-url`

Single endpoint covering four authentication scenarios — all four now upload to the exact same `tmp/` staging shape regardless of who's calling or what the photo will eventually be attached to (TD22):

| Scenario | Who | Auth |
|---|---|---|
| 1 | Authenticated customer | CUSTOMER JWT |
| 2 | Guest — anonymous | None; `tenantSlug` in body |
| 3 | Guest — with guest token | `guestToken` in body (`@Public`) |
| 4 | Staff / Manager | STAFF/MANAGER JWT |

- **Request body:**
  ```json
  {
    "fileName":    "car-front.jpg",
    "contentType": "image/jpeg",
    "tenantSlug":  "lavacar-bh",  // optional — scenario 2 only
    "guestToken":  "eyJ..."       // optional — scenario 3 only
  }
  ```
  (`bookingId` is no longer part of this request — the booking the photo will end up on may not even exist yet at upload time, and the upload destination no longer depends on it. If a caller sends one anyway, it's silently stripped by the Zod schema.)

- **Response (201 Created):**
  ```json
  {
    "signedUrl": "http://localhost:4443/ikaro-local/tmp/.../car-front.jpg?X-Goog-Signature=...",
    "filePath":  "tmp/<tenantId>/<uuid>/car-front.jpg",
    "expiresAt": "2026-05-12T00:08:44Z"
  }
  ```

**Storage path rule:** `tmp/<tenantId>/<uuid>/<fileName>` — staged in the **private** media bucket, unconditionally, for every scenario. `filePath` is what the backend stores and returns until the surrounding record is actually persisted.

`filePath` is a **staging** path, not the final one. The backend promotes it to `tenants/<tenantId>/bookings/<bookingId>/<fileName>` — still in the same **private** bucket — the moment the surrounding booking record is actually saved: booking creation (UC-001/UC-002, `bookingId` generated up front for exactly this reason), submitting requested info (UC-005b, guest or customer), or completing a booking (UC-009). Booking photos are genuinely private — only the customer and the tenant's staff should ever see a customer's car — so the bucket stays private throughout, and **fresh read-signed URLs are generated at display time; `signedUrl` is never stored.** (This is the opposite of how hotsite images work post-TD22 — see "Hotsite Image Upload" above. Hotsite images are public marketing assets with no privacy requirement, so promotion moves them into a separate public bucket with permanent addresses instead. Don't generalize this section's pattern to hotsite media.) Anything left in `tmp/` — abandoned, or superseded before the surrounding record is saved — ages out via a GCS lifecycle rule (`M17-S14`, `plan/M17-CLOUD-DEPLOY.md`); unlike hotsite, there's no delete-previous-on-replace here, since booking photo arrays are append-only in every current use case.

**Signed URL expiration:** 15 minutes.

#### **Upload Constraints (MVP):**
| Constraint | Value | Notes |
|---|---|---|
| Accepted MIME types | `image/jpeg`, `image/png`, `image/webp` | Others return `400`; also enforced by GCS at `PUT` time |
| Max file size | 10 MB | Enforced by GCS via `content-length-range` condition embedded in the signed URL — backend never sees the upload |
| `fileName` | 1–255 chars, no path separators | `../` or `/` returns `400` |
| URL expiration | 15 minutes | `signedUrl` expires 15 min after issuance |
| Rate limit | 10 requests / minute per IP | `429` on the 11th request — protects the public guest path |

#### **Error Responses:**
- `400` (plain Zod validation, no dedicated error code) — `fileName` contains `../` or `/`, or is empty
- `400` (plain Zod validation, no dedicated error code) — `contentType` not one of `image/jpeg`, `image/png`, `image/webp`
- `400 BFF_TENANT_SLUG_HEADER_REQUIRED` — scenario 2 called without `tenantSlug`
- `401 BFF_GUEST_TOKEN_INVALID` — scenario 3: `guestToken` missing, expired, or invalid
- `429 AUTH_RATE_LIMITED` — rate limit exceeded

(Promotion — not this endpoint — is what can return `400 BOOKING_PHOTO_NOT_UPLOADED` for a `tmp/` path that doesn't exist or belongs to another tenant; see the booking create/submit-info/complete endpoints.)

#### **3-step upload contract (frontend):**
```
1. POST /v1/bookings/attachments/signed-url
   → receive { signedUrl, filePath, expiresAt }

2. PUT <signedUrl>                         (browser → GCS directly, no backend involved)
   Content-Type: image/jpeg
   Body: <binary file>

3. Include filePath (not signedUrl) in the booking body — still a tmp/ staging path;
   the backend promotes it to its permanent tenants/.../bookings/<bookingId>/... path
   on save:
   beforeServicePhotoUrls: ["tmp/<tid>/<uuid>/car-front.jpg"]
   afterServicePhotoUrls:  ["tmp/<tid>/<uuid>/after.jpg"]
```

#### **Example flows:**

**UC-001 / UC-002 — before-photos (guest or authenticated customer):**
```
// Authenticated customer
POST /v1/bookings/attachments/signed-url
Authorization: Bearer <customerJwt>
{ "fileName": "car-front.jpg", "contentType": "image/jpeg" }
→ { signedUrl, filePath: "tmp/<tid>/<uuid>/car-front.jpg", expiresAt }

// Guest (no JWT)
POST /v1/bookings/attachments/signed-url
{ "fileName": "car-front.jpg", "contentType": "image/jpeg", "tenantSlug": "lavacar-bh" }
→ { signedUrl, filePath: "tmp/<tid>/<uuid>/car-front.jpg", expiresAt }
```

**UC-009 — after-photos (staff):**
```
POST /v1/bookings/attachments/signed-url
Authorization: Bearer <staffJwt>
{ "fileName": "after.jpg", "contentType": "image/jpeg" }
→ { signedUrl, filePath: "tmp/<tid>/<uuid>/after.jpg", expiresAt }
```
(No `bookingId` in the request — the destination is only known once the booking is actually persisted.)

### **Booking Requests**

A booking has **1..N service lines**. Order in the `serviceIds` array is preserved (so the customer sees the lines in the order they added them); duplicates are allowed (two `Basic Wash` lines = two cars).

#### **Guest Booking (UC-001) — `POST /bookings`**

Public — requires only `X-Tenant-Slug` header. No authentication.

- **Body:**
  ```json
  {
    "serviceIds":            ["uuid-basic-wash", "uuid-pickup"],
    "scheduledAt":           "ISO8601",
    "contactEmail":            "joao@example.com",
    "contactName":             "João Silva",
    "contactPhone":            "+5531999999999",
    "notes":                   "Portão azul",
    "contactAddress": {
      "street": "Rua das Acácias", "number": "45", "complement": null,
      "neighborhood": "Jardim América", "city": "Belo Horizonte", "state": "MG", "zipCode": "30130020"
    },
    "pickupAddress": {
      "street": "Rua das Flores", "number": "123", "complement": "Apto 4B",
      "neighborhood": "Centro", "city": "Belo Horizonte", "state": "MG", "zipCode": "30130010"
    },
    "beforeServicePhotoUrls": ["tmp/<tid>/<uuid>/car-front.jpg"],
    "resourceSelections": [
      { "requirementId": "uuid-staff-requirement", "resourceId": "uuid-staff-resource" }
    ],
    "durationMinutes":       60,
    "participantCount":      2,
    "intakeSchemaVersion":   3,
    "intakeAnswers":         { "vehiclePlate": "ABC1D23" },
    "consentAccepted":       true,
    "attendees": [
      { "name": "Maria Silva", "isMinor": false }
    ]
  }
  ```
  - `pickupAddress` **required** when any `serviceId` has `requiresPickupAddress = true`; omit otherwise.
  - `contactAddress` optional (general home address for the guest).
  - `contactPhone` must be a valid E.164 number (`isValidPhoneNumber`); `notes` is optional free text, 1–1000 characters.
  - `beforeServicePhotoUrls` optional, defaults to `[]`.
  - `resourceSelections` optional (M23-S01, UC-061/064/065) — one entry per `CUSTOMER_CHOICE` resource requirement the customer picked, `{ "requirementId": "uuid", "resourceId": "uuid" }` (TD72) — the requirement id (from `GET /public/services/:id/resource-options`) says the service, the leg and the type, and tells apart two requirements of one type. The by-type shape `{ serviceId, legIndex, resourceType, resourceId }` was removed in TD72 Story 7 (a body carrying it is `400`). An id that belongs to no requested service is the same `422` (a pick for a requirement that is not a `CUSTOMER_CHOICE` one is ignored, as before). Ignored for `AUTO_ANY`/`AUTO_FUNGIBLE_POOL`/`NONE` requirements — a service with no `resourceRequirements` (the pre-M22 default) needs no entries at all. **When `serviceIds` contains the same service more than once** (§ above, "duplicates are allowed"), submit that service's `resourceSelections` entries in the same relative order as its occurrences in `serviceIds` — the backend disambiguates duplicate-service lines by matching each occurrence to the next unconsumed entry for that requirement id, not by any other identifier (booking line IDs don't exist yet at request time).
  - `durationMinutes` (M23-S02, UC-067) — **required** when the request's basket includes a service with `durationPolicy = CUSTOMER_SELECTED`; ignored otherwise (no effect on a fixed-duration booking).
  - `participantCount` (M23-S02, UC-067/UC-068) — an independent, always-accepted booking-level field, persisted on the booking regardless of whether the basket has a variable-duration or intake-bearing service; also serves as the required answer when the resolved intake schema's `participantCountRequired = true`. It is a capacity/attendee-count input only — it never overrides `ResourceRequirement.requiredQuantity`, which stays the service's static configured value.
  - `intakeSchemaVersion`/`intakeAnswers`/`consentAccepted`/`attendees` (M23-S02, UC-068) — required when the basket includes a service with an active `service_booking_intake_schema`; `intakeSchemaVersion` must be the currently-active version or an explicitly-displayed prior one (never rejected solely for "not the latest"). `consentAccepted` must be `true` — `false`/omitted is `422 BOOKING_INTAKE_ANSWER_MISSING` naming `consentAccepted` (UC-068 A3). Submitted for a service with no active schema → silently ignored, not an error. `attendees` populated only when that schema's `requiresNamedAttendees = true`.
  - **At most one service in `serviceIds` may be `CUSTOMER_SELECTED` and/or intake-bearing per request** — a basket combining two such services (or the same one twice) is rejected with `422 BOOKING_INVALID_MULTIPLE_VARIABLE_SERVICES` (UC-067 A4/UC-068 A4). A customer-built cart mixing multiple variable-duration/intake services in one submission is out of scope; multi-service bookings remain business-configured bundles/journeys.

- **Approval mode (TD65):** the booking is created `APPROVED` directly when **every** service of `serviceIds` resolves to `AUTO_CONFIRM` (a service's own `defaultApprovalMode`, else the tenant default `booking.autoApproveEnabled`), and `PENDING` otherwise. The booking window (minimum notice included), the business-hours gate, availability, the billing cap and every error below apply identically; an `APPROVED` booking takes a `COMMITTED` occupancy with no expiry on the resources assigned to it, so a later request that needs any of those resources at an overlapping time is refused `409 BOOKING_SLOT_UNAVAILABLE` (a service with another eligible free resource can still be booked on that one).
- **Response (`201 Created`):** see [Shared Response Shape](#shared-booking-201-response-shape) below.

- **Errors (RFC 9457 Problem Details):**
  - `400` (plain Zod validation, no dedicated error code) — `serviceIds` is empty (`min(1)`).
  - `404 BOOKING_SERVICE_NOT_FOUND` — one or more `serviceId` does not exist in the tenant's catalog.
  - `400 BOOKING_SERVICE_NOT_IN_TENANT` — one or more `serviceId` exists globally but does not belong to this tenant.
  - `400 BOOKING_SERVICE_NOT_ACTIVE` — one or more service has `is_active = false`.
  - `400 BOOKING_PICKUP_ADDRESS_REQUIRED` — one or more selected services require a pickup address but none was provided.
  - `400` (plain Zod validation, no dedicated error code) — `pickupAddress` fields fail the shared address schema validation.
  - `400 BOOKING_PHOTO_NOT_UPLOADED` — one or more `beforeServicePhotoUrls` paths were never confirmed as uploaded to GCS (the backend calls `IStorageService.exists()` on each path before persisting — a stale, never-uploaded, or hand-crafted path is rejected rather than stored).
  - `409 BOOKING_SLOT_CLOSED` (TD50, UC-001 A10) — the business is closed for the requested start: a weekday it does not work, a full-day closure, or a partial or resource-scoped closure over the booking. Checked first, before occupancy. The booking page never offers such a slot, so this answers a direct call or a stale page.
  - `409 BOOKING_OUTSIDE_BUSINESS_HOURS` (TD50, UC-001 A10) — the day is open but the booking starts before opening or ends after closing. The booking is the whole span it occupies (service duration plus its trailing buffer and each resource's turnover). The rule is the availability read's own (tenant hours, each resource's own hours, closures, openings), and neither this nor `BOOKING_SLOT_CLOSED` has a staff exemption.
  - `409 BOOKING_SLOT_UNAVAILABLE` — the requested `scheduledAt + totalDurationMins` window overlaps another booking on a resource it needs.
  - `422 BOOKING_RESOURCE_SELECTION_REQUIRED` (M23-S01) — a `CUSTOMER_CHOICE` requirement has no matching `resourceSelections` entry.
  - `422 BOOKING_SERVICE_RESOURCE_TYPE_UNAVAILABLE` (M23-S01) — a `resourceSelections` entry names a resource that's inactive, the wrong type, outside the service's configured pool, or belongs to another tenant; also a service whose same-type requirements cannot all be given distinct resources (TD72), named by the requirement's label in the message.
  - `422 BOOKING_RESOURCE_REQUIREMENT_UNKNOWN` (TD72) — a `resourceSelections` entry names a requirement id no requested service holds (another tenant's included).
  - `409 BOOKING_BUNDLE_PARTIALLY_UNAVAILABLE` (M23-S01, UC-064 A2) — a bundle requirement (`resourceRequirements.length >= 2` on one service) had a real submit-time conflict on one of its resources; the whole booking fails atomically.
  - `409 BOOKING_LEG_UNAVAILABLE` (M23-S01, UC-065 A1) — a legged service's chain had a real submit-time conflict on one leg's resource; the whole chain fails atomically.
  - `422 BOOKING_DURATION_OUT_OF_RANGE` (M23-S02, UC-067) — `durationMinutes` missing (for a `CUSTOMER_SELECTED` service), or outside the service's min/max/increment rules.
  - `422 BOOKING_INTAKE_ANSWER_MISSING` (M23-S02, UC-068 A3) — a required intake question or the consent checkbox was left unanswered; the response names the missing field(s).
  - `422 BOOKING_INVALID_MULTIPLE_VARIABLE_SERVICES` (M23-S02, UC-067 A4/UC-068 A4) — more than one `CUSTOMER_SELECTED`/intake-bearing service in the same basket.
  - `422 BOOKING_SCHEDULED_IN_PAST` (M23-S33) — `scheduledAt` is not after now.
  - `422 BOOKING_TOO_SOON` (M23-S33) — `scheduledAt` starts inside the minimum notice: before `now + effectiveMinBookingAdvanceHours`, where the effective value is the strictest across the basket's services (each service's own override, never looser than the tenant's `minBookingAdvanceHours`).
  - `422 BOOKING_TOO_FAR_AHEAD` (M23-S33) — `scheduledAt` falls after the last bookable day, `today + effectiveMaxBookingAdvanceDays − 1` in the tenant timezone, with the same strictest-service rule. Existing bookings are never re-checked; only a new booking or a reschedule's new start is.

#### **Authenticated Customer Booking (UC-002) — `POST /bookings/authenticated`**

Requires JWT with `role: CUSTOMER`. Tenant resolved from JWT `tenantId` — no `X-Tenant-Slug` needed.

- **Body:**
  ```json
  {
    "serviceIds":            ["uuid-basic-wash", "uuid-pickup"],
    "scheduledAt":           "ISO8601",
    "pickupAddress": {
      "street": "Rua das Flores", "number": "123", "complement": "Apto 4B",
      "neighborhood": "Centro", "city": "Belo Horizonte", "state": "MG", "zipCode": "30130010"
    },
    "beforeServicePhotoUrls": ["tmp/<tid>/<uuid>/car-front.jpg"],
    "resourceSelections": [
      { "requirementId": "uuid-staff-requirement", "resourceId": "uuid-staff-resource" }
    ]
  }
  ```
  - Guest fields (`contactEmail`, `contactName`, `contactPhone`, `contactAddress`) are **not accepted** — the backend reads them from the Customer record identified by the JWT `sub`.
  - `pickupAddress` **required** when any service has `requiresPickupAddress = true`. If omitted, falls back to `Customer.defaultAddress` when set; if that is also absent, returns `400 BOOKING_PICKUP_ADDRESS_REQUIRED`.
  - `beforeServicePhotoUrls` optional, defaults to `[]`.
  - `notes` optional (1–1000 characters).
  - `resourceSelections`, `durationMinutes`, `participantCount`, `intakeSchemaVersion`, `intakeAnswers`, `consentAccepted`, `attendees` — identical shape, semantics, and validation rules (including the single-variable-service-per-basket restriction) as the guest endpoint above.

- **Approval mode (TD65):** resolved exactly as for `POST /bookings` above: `APPROVED` directly when every service resolves to `AUTO_CONFIRM`, `PENDING` otherwise.
- **Response (`201 Created`):** see [Shared Response Shape](#shared-booking-201-response-shape) below.

- **Errors (RFC 9457 Problem Details):**
  - All errors from guest booking apply (`400`, `404`, `409`, `422`).
  - `401 Unauthorized` — no valid JWT.
  - `403 Forbidden` — JWT role is not `CUSTOMER`.
  - `422 BOOKING_CUSTOMER_PHONE_NOT_SET` — the customer has not set a phone number on their profile; update via `PATCH /customers/me` before booking.

#### **Staff Booking on a Customer's Behalf (UC-108) — `POST /bookings/staff`**

`STAFF | MANAGER` only (JWT). The acting staff id comes from the authenticated context (`X-Actor-ID`), never from the body.

- **Body:** exactly the guest booking body (`POST /bookings` above — `serviceIds`, `scheduledAt`, `resourceSelections`, `durationMinutes`, `participantCount`, `intakeSchemaVersion`, `intakeAnswers`, `consentAccepted`, `attendees`, `pickupAddress`), with these differences:
  - **Who the booking is for — exactly one of:**
    - `customerId` (uuid) — a customer of this tenant. Contact name, email and phone are taken from the `Customer` row; sending `contactEmail`/`contactName`/`contactPhone` as well is a `400`. Creates `type = CUSTOMER`.
    - `contactName`, `contactPhone` and `contactEmail`, **all required** — a person not in the system. Creates `type = GUEST`.
  - `beforeServicePhotoUrls` is not accepted (the staff flow does not collect photos).
  - `notes` (optional, 1–1000 characters) is accepted as on the guest body. The body is a strict object: any key not listed here is a `400`. `contactName` is at most 255 characters, and `contactAddress` exists only on the guest-contact variant.
  - **The intake is optional for staff.** `intakeSchemaVersion`/`intakeAnswers`/`consentAccepted`/`participantCount`/`attendees` are never required on this endpoint: a service's required questions, the consent and a required participant count may all be skipped, and a request that sends none of them stores no intake at all (`intake_*` and `consent_*` columns `NULL`). Whatever staff do send is kept — an answer is still checked against its question's type (`422 BOOKING_INTAKE_ANSWER_MISSING` for a wrong-type answer or an unknown `intakeSchemaVersion`), and `consent_accepted_at`/`consent_version` are set only when `consentAccepted` is `true`. A customer booking the same service is unchanged (UC-068).
- **Behavior:** the booking is created directly `APPROVED` with `approvedBy` and `createdByStaffId` = the acting staff member. Availability, closures, resource resolution and conflicts are checked exactly as for `POST /bookings`. The booking window rejects a past start and a start beyond the maximum advance, but does **not** apply the minimum notice. When a service requires pickup: a `customerId` booking with no `pickupAddress` uses the customer's `defaultAddress` (as `POST /bookings/authenticated` does); a guest booking has no default, so a missing `pickupAddress` is refused.
- **Response (`201 Created`):** the [Shared Response Shape](#shared-booking-201-response-shape), with `status: "APPROVED"`.
- **Errors:** all errors from `POST /bookings` apply (`400`, `404`, `409 BOOKING_SLOT_UNAVAILABLE`, `409 BOOKING_SLOT_CLOSED`, `409 BOOKING_OUTSIDE_BUSINESS_HOURS`, `422`), plus `400` when both or neither of `customerId` and the contact trio is sent, `404 BOOKING_CUSTOMER_NOT_FOUND` for an unknown `customerId`, `422 BOOKING_CUSTOMER_PHONE_NOT_SET` for a chosen customer without a phone, `401`, and `403` when the role is `CUSTOMER`.

#### **Shared Booking `201` Response Shape** {#shared-booking-201-response-shape}

```json
{
  "bookingId":              "uuid",
  "status":                 "PENDING",   // "APPROVED" when every service resolved to AUTO_CONFIRM (TD65)
  "scheduledAt":            "ISO8601",
  "totalPrice":             { "amount": 120.00, "currency": "BRL" },
  "totalDurationMins":      85,
  "pickupAddress": {
    "street": "Rua das Flores", "number": "123", "complement": "Apto 4B",
    "neighborhood": "Centro", "city": "Belo Horizonte", "state": "MG", "zipCode": "30130010"
  },
  "beforeServicePhotoUrls": ["https://..."],
  "lines": [
    {
      "lineId":                         "uuid",
      "serviceId":                      "uuid-basic-wash",
      "priceAtBooking":                 { "amount": 100.00, "currency": "BRL" },
      "durationMinsAtBooking":          30,
      "pointsValueAtBooking":           1,
      "requiresPickupAddressAtBooking": false,
      "assignedResourceName":           "Ana Souza"
    },
    {
      "lineId":                         "uuid",
      "serviceId":                      "uuid-pickup",
      "priceAtBooking":                 { "amount": 20.00, "currency": "BRL" },
      "durationMinsAtBooking":          15,
      "pointsValueAtBooking":           1,
      "requiresPickupAddressAtBooking": true
    }
  ]
}
```
(`pickupAddress` omitted when null. `serviceNameAtBooking` stored on the line but not returned.)

**Per-line resource identity fields (M23-S01), both optional and mutually exclusive:**
- `assignedResourceName` — set only when that line resolved a flat `AUTO_ANY` requirement (UC-063), revealing the system-assigned staff member's name. Never set for `AUTO_FUNGIBLE_POOL` (UC-062 — pool identity must stay hidden) or `CUSTOMER_CHOICE` (the customer already knows their own pick).
- `itinerary` — set only when that line resolved a legged service (UC-065), an array of `{ legIndex, resourceName, startsAt, endsAt }` covering every leg's resolved resource and computed sub-window, regardless of each leg's own `selectionMode` (schedule disclosure, not identity disclosure):
  ```json
  "itinerary": [
    { "legIndex": 0, "resourceName": "Sala Spa",        "startsAt": "ISO8601", "endsAt": "ISO8601" },
    { "legIndex": 1, "resourceName": "Maca de Massagem", "startsAt": "ISO8601", "endsAt": "ISO8601" }
  ]
  ```

### **Booking Management (UC-003 - UC-008)**
- `GET /bookings` → List bookings. Query params: `status` (comma-separated), `from`, `to`, `limit` (default 25, max 100), `offset` (default 0), `recurringScheduleId` (M23-S08 — only that schedule's occurrence bookings). `from` and `to` each accept either a `YYYY-MM-DD` date key — a **tenant-local** calendar day, converted with the tenant's `businessHours.timezone`: `from` is the first instant of that local day and `to` its last millisecond (inclusive), so a booking at 22:00 local on the last day is included — or an ISO-8601 UTC instant, used exactly as given (no timezone applied). Each bound is interpreted independently, so the two forms may be mixed and either may be sent alone; a `from` later than `to` matches nothing; a value that is neither a real calendar date nor an ISO instant is a `400`. (The BFF's `GET /v1/bookings` additionally accepts `date` and `page` — see the BFF note below.) **No `customerId` filter param** — for a CUSTOMER caller, scoping to their own bookings is role-derived server-side, not a query filter. Each list item includes `totalPrice`, `totalDurationMins`, and a compact `lineSummary: [{ lineId, serviceId, serviceNameAtBooking, durationMinsAtBooking, priceAtBooking }, …]`. STAFF/MANAGER-facing items (`StaffBookingCardResponse`) additionally include `assignedResources: [{ resourceId, resourceType, resourceName }, …]` — every resource assigned to the booking's lines, sourced from `booking_line_resource_assignments`, unconditional (not filtered by any client-side resource selection; `TD44` Story 2 round 3). Absent/empty when the booking has no resource assignments. Not present on `CustomerBookingListItem`. **M23-S46:** STAFF/MANAGER-facing items also carry `hasOpenException: boolean` — `true` when the booking is the `affected_id` of an `OPEN` "Reservas a resolver" entry (a view of current data, never stored on the booking), looked up in one batched query for the page (none for an empty page); the queue card shows the "Precisa de decisão" pill from it. Never present on `CustomerBookingListItem`, and the backend does not even run the lookup for a customer-scoped list.
- `GET /bookings/:id` → Detailed view, response shape branches by caller role in one shared handler: STAFF/MANAGER get `StaffBookingDetailResponse` (loyalty balance, signed before/after-service photo read-URLs, `contactAddress`/`approvedAt`/`approvedBy`/`rejectionReason`, and — once `COMPLETED` — `totalActualPrice`/`discountAmount`/`discountPointsUsed`/`completedAt`); CUSTOMER gets `CustomerBookingDetailResponse` (same completion fields, plus `notes`, minus staff-only fields like `adminNotes`/`approvedBy`/`rejectionReason`/contact info). **M23-S30:** for an `APPROVED` booking the customer response also carries `reschedule` (otherwise `null`) — the reschedule screen's whole input, resolved server-side with the same helpers the `PATCH /bookings/:id/reschedule` write path replays: `{ eligibleUntil` (ISO, `scheduledAt` − the effective reschedule window, the MAX across lines' overrides else the tenant default), `serviceIds`, `resourceSelections` (the kept `CUSTOMER_CHOICE` picks only — automatic resources are re-resolved, never pinned; **TD72:** each item is `{ serviceId, requirementId, resourceId }`, the availability pick the reschedule page sends as-is; the requirement's type and label are in `keptPicks`), `durationMinutes` (the `CUSTOMER_SELECTED` line's kept duration, else `null`), `window: { minAdvanceHours, maxAdvanceDays }` (strictest across the services), `keptPicks: [{ serviceName, legName, legIndex, resourceType, requirementId, requirementLabel, resourceName }]` (display only; `legName` is `null` for a flat service; **TD72:** `requirementId` and `requirementLabel` tell apart two kept picks of one resource type, `null` for a booking whose assignment predates requirement ids and that two same-type requirements make ambiguous) `}`. The staff response has no such field. **M23-S47 (full booking detail):** one backend read returns, for both audiences, `resources`, `itinerary`, `participantCount`, `attendees`, `intake`, `recurringScheduleId` and the cancel/reject facts, and the BFF keeps each audience's subset. The resources and the itinerary order come from the latest `booking_line_resource_assignments` row per slot, so they are present for every status, a `CANCELLED` or `REJECTED` booking included; a leg's `startsAt`/`endsAt` come from the live `resource_occupancy` row and are `null` once it is gone (cancel, reject, the 90-day purge). **TD72:** `resources` and `itinerary` rows carry `requirementId` and `requirementLabel` (the tenant-entered label, `null` when none), one row per requirement in the requirements' position order, so a booking holding a lighting kit and a camera (both `EQUIPMENT`) shows two rows, never one merged row; a row whose assignment has no requirement id is attributed to a requirement only when the service holds exactly one requirement of that type in that flat or leg list, otherwise (and for a requirement the service no longer declares) it keeps `requirementId: null`, no `origin` and the by-type grouping. A fungible pool is one entry with `quantity` and no name; the implicit `LOCATION` of a service with no declared requirement is not listed, and the customer response also omits a named resource whose requirement the service no longer declares. `intake.answers` carry the labels of the schema version the booking was made on. **Staff response:** adds `notes`, `adminNotes`, `createdAt`, `createdByName`, `resources`, `itinerary`, `participantCount`, `attendees`, `intake` (with `consentVersion`), `recurringScheduleId`, and `cancellation` / `rejection` as `{ at, reason, by: { kind: 'CUSTOMER' | 'STAFF', name } }`. **Customer response:** adds `pickupAddress`, `resources`, `itinerary`, `participantCount`, `attendees`, `intake` (no `consentVersion`), `recurringScheduleId`, `cancellation: { at, byCustomer, reason }` and `rejection: { at, reason }`; it never carries `adminNotes`, the creator, `consentVersion` or the name or id of a staff member who acted on the booking (created, cancelled or rejected it); the names of the booking's *resources*, a professional included, are not actor data and follow the disclosure of UC-062/063/065 (a chosen or automatically assigned resource, and every leg of an itinerary, as the create response already shows), and a customer's own cancel has no `reason` (the customer cancel stores none), so the customer sees a cancellation reason only when the establishment cancelled. **M23-S46:** the staff response also carries `hasOpenException: boolean` (an `OPEN` "Reservas a resolver" entry exists for the booking); the customer response never does. **M23-S27:** the staff response also carries `statusHistory: [{ fromStatus, toStatus, reason, actorType, actorId, actorName, occurredAt }]` — every status change of the booking from `booking_status_transitions`, oldest first (`occurred_at`, then the UUIDv7 `id`), complete for every transition from M23-S26 on. `actorName` is resolved in the backend (the BFF's `/staff` list is manager-only, so it cannot serve a STAFF caller): the staff member's name for `STAFF`/`MANAGER`, the booking's contact name for `CUSTOMER`, and `null` for `GUEST`, `SYSTEM`, or a staff member who cannot be resolved or has no name (the UI then shows the role label — "Gerente", "Equipe", "Cliente", "Sistema"). The customer response never includes the history, so a staff member's internal no-show reason is never exposed to the customer. A CUSTOMER requesting a booking they don't own gets `404`, not `403` (deliberate — avoids confirming the booking's existence to a non-owner).

> **BFF note (M13-S03/S04/S06/S07):** `GET /v1/bookings` and `GET /v1/bookings/:id` are both accessible to STAFF, MANAGER, and CUSTOMER — same routes, same query schema/defaults, but the BFF maps the response differently per role: `StaffBookingCard/ListResponse`/`StaffBookingDetailResponse` for STAFF/MANAGER, `CustomerBookingListItem/Response`/`CustomerBookingDetailResponse` for CUSTOMER (no contact info, no staff-only fields). The BFF's `GET /v1/bookings` also accepts `status` (comma-separated; **default `PENDING,INFO_REQUESTED`, for every role**, so pass the statuses you want to see anything else), `recurringScheduleId` (uuid) and `limit` (default 20, max 100). The BFF's `GET /v1/bookings` accepts `date`, `from` and `to` — each a `YYYY-MM-DD` **tenant-local** date key, validated as a real calendar date (`to` requires `from`; `date` wins over `from`/`to`) — plus `page`. It forwards `date` as `from = to = date`, `from`/`to` unchanged, and `page` as `offset = (page − 1) × limit`, always as date keys and never as UTC instants, so the backend applies the tenant's `businessHours.timezone` (see the backend `GET /bookings` bullet above).

**Admin approval workflow** (JWT + `MANAGER|STAFF` role required):
- `PATCH /bookings/:id/approve` → (UC-003) Approve a PENDING or INFO_REQUESTED booking. Re-checks slot availability. Returns `200 { bookingId, status: 'APPROVED', approvedAt }`. Returns `409 BOOKING_SLOT_UNAVAILABLE` if slot is taken, and `409 BOOKING_APPROVAL_HOLD_EXPIRED` (TD51) when the request's approval hold (`manualHoldMinutes`) has passed, even if the expiry job has not cancelled it yet. Also `409 BOOKING_SLOT_CLOSED` / `409 BOOKING_OUTSIDE_BUSINESS_HOURS` (TD50, UC-003 A1c) when the time it would commit, the body's `scheduledAt` or else the booking's own, is closed or outside the working hours (same rule as `POST /bookings`; no staff exemption; the booking stays pending).
- `PATCH /bookings/:id/reject` → (UC-004) Reject a PENDING or INFO_REQUESTED booking. Body: `{ reason: string }` (required, min 10 chars). Returns `200 { bookingId, status: 'REJECTED' }`.
- `PATCH /bookings/:id/request-info` → (UC-005a) Transition PENDING → INFO_REQUESTED. Body: `{ message: string }` (required, min 20 chars). Returns `200 { bookingId, status: 'INFO_REQUESTED' }`.

**Customer info submission** (JWT + `CUSTOMER` role required):
- `PATCH /bookings/:id/submit-info` → (UC-005b) Transition INFO_REQUESTED → PENDING. Body: `{ response: string, photoUrls?: string[] }`. Returns `200 { bookingId, status: 'PENDING' }`. Any provided `photoUrls` are appended to `booking.beforeServicePhotoUrls`. Each path is verified via `IStorageService.exists()` before persisting — an unresolvable path returns `400 BOOKING_PHOTO_NOT_UPLOADED`.
- `PATCH /bookings/:id/submit-info/guest?token=<guestToken>` → (UC-005b, guest flow) Same transition for a guest booking. No JWT — identity comes from the signed `guestToken` query param (issued when the booking was put into `INFO_REQUESTED`); the token's `bookingId` must match the route `:id`. Body: same shape as the authenticated variant. Returns `200 { bookingId, status, infoSubmittedAt }`.
- `GET /bookings/:id/guest?token=<guestToken>` → **BFF-only, no backend route** (the BFF calls the backend's `GET /bookings/:id`) (UC-005 A2, M13-S39) Guest reads a booking summary before submitting info — the standalone `/bookings/:id/submit-info` page (M13-S40) uses this to pre-fill a summary card. Same guest-token identity as the PATCH variant above. Returns `200 GuestBookingReadResponse { bookingId, status: 'INFO_REQUESTED', serviceSummary, scheduledAt, infoRequestMessage, contactName }`. Returns `400` when the token is missing or its `bookingId` doesn't match the route; `401` when the JWT signature is invalid or expired; `409` when the booking is no longer `INFO_REQUESTED`; `404` when the booking belongs to a different tenant than the token's `tenantId`.

> **No generic `PATCH /bookings/:id` or `PATCH /bookings/:id/status` endpoint exists.** Every booking state transition and field update is its own action-specific route: `/cancel`, `/approve`, `/reject`, `/request-info`, `/submit-info`, `/submit-info/guest`, `/reschedule`, `/complete`, `/no-show`, `/no-show/correct`, and `POST /bookings/staff` for creation. Lines cannot be edited after `APPROVED`.

**Cancel** (JWT + `CUSTOMER|MANAGER|STAFF` role required):
- `PATCH /bookings/:id/cancel` → (UC-007, UC-008) Cancel a booking. The BFF dispatches to a different backend route depending on the caller's role: `CUSTOMER` → `cancel-customer` (no body), `MANAGER`/`STAFF` → `cancel-admin` (body: `{ reason?: string }`). Returns `200 { bookingId, status: 'CANCELLED' }`.

### **Reschedule (UC-008, extended by M23 Cluster 3 UC-069)**
- `PATCH /bookings/:id/reschedule` → Same customer/staff role-dispatch pattern as `PATCH /bookings/:id/cancel` above: the BFF dispatches to a different backend route depending on the caller's role: `CUSTOMER` → `reschedule-customer`, `MANAGER`/`STAFF` → `reschedule-admin`.
- **Body (`reschedule-admin`, staff-initiated, UC-008 + UC-069 A3 override):** `{ "scheduledAt": "ISO8601", "adminNotes": "...", "resourceSelections": [{ "requirementId": "uuid", "resourceId": "uuid" }], "durationMinutes": number }` — `resourceSelections`/`durationMinutes` optional, same shape/semantics as the customer body below; never subject to the reschedule-window eligibility check (A3).
- **Body (`reschedule-customer`, M23 Cluster 3):** `{ "scheduledAt": "ISO8601", "resourceSelections": [{ "requirementId": "uuid", "resourceId": "uuid" }], "durationMinutes": number }` — `resourceSelections` is an array of the same items as `POST /bookings` (see above). `resourceSelections`/`durationMinutes` are only relevant for a bundle/leg/variable-duration service, and the customer reschedule screen (M23-S30) never sends them — it keeps the booking's picks and duration and sends `{ scheduledAt }` only; validated and assigned atomically with the release of the original resource(s) — same transaction, so a losing race rolls back the whole attempt instead of releasing without a replacement. `resourceSelections`, when present, overrides the default replay of the booking's existing `CUSTOMER_CHOICE` picks (same precedence rule as `POST /bookings`, `docs/BUSINESS_LOGIC_REFERENCE.md`); omitted entries fall back to the existing pick. Subject to the reschedule-window eligibility check below.
- **Validation:**
  - New window must be free for every required resource. Returns `409 BOOKING_SLOT_UNAVAILABLE` if not (UC-069 A1). A bundle/journey revalidates every resource/leg as one atomic change (UC-069 A2).
  - Both routes (TD50, UC-069 A5): `409 BOOKING_SLOT_CLOSED` if the new window is on a closed weekday or over a full, partial or resource-scoped closure, and `409 BOOKING_OUTSIDE_BUSINESS_HOURS` if the day is open but the window starts before opening or ends after closing (the span includes the services' trailing buffer and each resource's turnover). Checked before `BOOKING_SLOT_UNAVAILABLE`, the rule `POST /bookings` applies, and `reschedule-admin` has no exemption from it; the booking keeps its old time.
  - `reschedule-customer` only: `422 BOOKING_RESCHEDULE_WINDOW_EXPIRED` if the booking is no longer within its effective `rescheduleWindowHoursOverride` (`Service.rescheduleWindowHoursOverride ?? tenant cancellationWindowHours default`, per `docs/DOMAIN_MODEL.md`).
  - `reschedule-customer` only (M23-S33): `422 BOOKING_SCHEDULED_IN_PAST` / `BOOKING_TOO_SOON` / `BOOKING_TOO_FAR_AHEAD` if the new `scheduledAt` is outside the booking window of its services (same rule as `POST /bookings`). `reschedule-admin` (and the M23-S08 worklist reschedule) is exempt from the window, like it is from the reschedule-window check, **but not from the billing `bookableUntil` cap** (M26-S18b): a new end after the removal's effective date is `422 BOOKING_TOO_FAR_AHEAD` for staff too (see the note at the top of this section).
- **Response, M23 Cluster 3 addition:** if the reschedule changes the price (e.g. a variable-duration service), a `booking_quote_revisions` row is recorded and the response includes `{ "quoteRevision": { "revisionNo": number, "amount": {...} } }`.
- **Event:** Publishes `BookingRescheduled` (extended scope, see `docs/DOMAIN_EVENTS.md`) → Notification sends customer email.

### **No-Show (UC-074, M23 Cluster 3)**
- `POST /bookings/:id/no-show` -> Mark an appointment as a no-show (STAFF|MANAGER). Optional body: `{ "reason"?: string }` (max 500 chars). `404` unknown booking; `409 BOOKING_ALREADY_TERMINAL` if already `COMPLETED`/`CANCELLED`/`REJECTED`/`NO_SHOW`; `422 BOOKING_INVALID_TRANSITION` if still `PENDING`/`INFO_REQUESTED`; `422 BOOKING_NOT_YET_ENDED` if the scheduled end time hasn't passed.
- `POST /bookings/:id/no-show/correct` -> Manager-only correction (append-only audit transition). Body: `{ "correctedStatus": "COMPLETED", "reason": "..." }` (`reason` required, 10–500 characters) — `COMPLETED` is the only accepted value and `reason` is required. Each line's actual price defaults to its booked price; loyalty is awarded by the `BookingCompleted` the correction publishes. `404` unknown booking; `422 BOOKING_INVALID_TRANSITION` if the booking is not `NO_SHOW`; `403` for a `STAFF` caller.

### **Information Workflow (UC-005)**
See `PATCH /bookings/:id/submit-info` in the Booking Management section above.

### **Completion (UC-009)**
- `PATCH /bookings/:id/complete`
- **Body:**
  ```json
  {
    "lines": [
      { "lineId": "uuid-line-1", "actualPriceCharged": 80.00 },
      { "lineId": "uuid-line-2", "actualPriceCharged": 0.00 }
    ],
    "afterServicePhotoUrls": ["tmp/<tid>/<uuid>/after.jpg"],
    "adminNotes": "Extra shine applied",
    "discountByPoints": { "pointsUsed": 200, "amountDeducted": 20.00 }
  }
  ```
  - `lines` is **required**, minimum 1 entry — every line on the booking must be listed with its actual charged price (`CompleteBookingBodySchema`, `apps/bff/src/features/booking/bookings.controller.ts`). There is no "omit lines charged at full price" shortcut.
  - `actualPriceCharged` must be `>= 0`. Zero is valid (waived service).
  - `afterServicePhotoUrls` optional, defaults to `[]`. Each path must match `tmp/<a>/<b>/...` (the BFF Zod schema; same temp-upload path as the 3-step photo contract above), not a final `tenants/<tenantId>/bookings/...` path.
  - `adminNotes` optional, 1–500 chars.
  - `discountByPoints` optional `{ pointsUsed, amountDeducted }` (`pointsUsed` positive integer, `amountDeducted` positive number) — the staff-applied loyalty-points discount (UC-009 A6); the booking is saved COMPLETED with the discount already applied to `totalActualPrice`.

- **Response (`200 OK`):**
  ```json
  {
    "bookingId": "uuid",
    "status": "COMPLETED",
    "completedAt": "2026-05-29T14:00:00.000Z",
    "totalActualPrice": { "amount": 80.00, "currency": "BRL" }
  }
  ```
  The response is flat — no per-line breakdown (`CompleteBookingResponse`, `apps/bff/src/features/booking/bookings.types.ts`). Per-line `actualPriceCharged` is persisted but only surfaced later via `GET /bookings/:id` (`BookingLineDetail`).

- **Errors:**
  - `400 BOOKING_COMPLETE_LINES_INCOMPLETE` — `lines` omits one or more of this booking's lines.
  - `400` (plain Zod validation, no dedicated error code) — `actualPriceCharged` is negative (`z.number().nonnegative()`) or `lines` is empty.
  - `400 BOOKING_PHOTO_NOT_UPLOADED` — one or more `afterServicePhotoUrls` paths were never confirmed as uploaded to GCS (verified via `IStorageService.exists()` before persisting).
  - `422 BOOKING_DISCOUNT_NOT_AVAILABLE` (discount on a guest booking), `422 BOOKING_DISCOUNT_DISABLED` (tenant has loyalty redemption disabled), `422 BOOKING_DISCOUNT_MISMATCH`, `422 BOOKING_DISCOUNT_EXCEEDS_TOTAL` — `discountByPoints` rejected.

---

## 4. Schedule & Availability

### **Customer Availability (UC-011)**

Availability is a **two-phase API** — one call for calendar navigation, one for slot detail. Both are public endpoints (no JWT, only `X-Tenant-Slug` header).

**Phase 1 — Calendar overview (range summary)**

Loads all data for the date range in 3 DB queries. Use for week/month calendar rendering.

```
GET /v1/schedule/availability/summary?from=YYYY-MM-DD&to=YYYY-MM-DD&serviceIds=uuid1,uuid2&resourceId=
X-Tenant-Slug: lavacar-test
```

`resourceId` optional (M21 Cluster 1, Codex PR #460 round-8 finding) — omit for tenant-wide availability (today's exact unchanged behavior). When set, scopes the calculation to that resource's own closures/openings/workingHours, combined with the tenant-wide ones (`docs/DOMAIN_MODEL.md` § Three-Layer Schedule Resolution). Without it, M22's availability engine already derives the resources from the queried service's `resourceRequirements`/`legs` (shipped, M22 Cluster 2); an explicit `resourceId` is a single-resource view that ignores them. The chosen resources and duration of the booking flow are passed with M23-S29's `resourceSelections`/`durationMinutes` (shipped, M23-S29 — see the `GET /schedule/availability` paragraph at the end of § Service Extensions — M22 Cluster 2).

Response `200`:
```json
[
  { "date": "2026-06-01", "available": true,  "slotCount": 12 },
  { "date": "2026-06-02", "available": false, "slotCount": 0  },
  { "date": "2026-06-03", "available": true,  "slotCount": 5  }
]
```

Errors:
- `404 BOOKING_SERVICE_NOT_FOUND` — serviceId unknown or from another tenant
- `400 BOOKING_SERVICE_NOT_ACTIVE` — serviceId exists but is inactive
- `404` — `resourceId` set and does not exist or belongs to another tenant
- `422` — `from > to`, or range exceeds `maxBookingAdvanceDays` (default 90 days). The reads are not trimmed to the booking window itself (M23-S33): a day beyond it still returns its real availability, and `POST /bookings` rejects it.

Constraints: past dates return `{ available: false, slotCount: 0 }` without an error (for seamless calendar rendering).

**Phase 2 — Day detail (single-date slots)**

Called when user clicks a specific day. Returns full slot list with UTC timestamps.

```
GET /v1/schedule/availability?date=YYYY-MM-DD&serviceIds=uuid1,uuid2&resourceId=
X-Tenant-Slug: lavacar-test
```

`resourceId` optional (M21 Cluster 1, Codex PR #460 round-8 finding) — same meaning as Phase 1's `resourceId` above.

Response `200`:
```json
{
  "date": "2026-06-01",
  "available": true,
  "slots": [
    { "startsAt": "2026-06-01T12:00:00.000Z", "appointmentEndsAt": "2026-06-01T13:05:00.000Z", "endsAt": "2026-06-01T13:15:00.000Z" },
    { "startsAt": "2026-06-01T12:30:00.000Z", "appointmentEndsAt": "2026-06-01T13:35:00.000Z", "endsAt": "2026-06-01T13:45:00.000Z" }
  ]
}
```

**Two end times per slot (TD51-S01).** `appointmentEndsAt` is the end the customer is told: the slot's `startsAt` plus the summed service durations (a legged service's duration is already its total span, transition gaps included), never the trailing buffer. `endsAt` is the offered window the engine checks against occupancy: `appointmentEndsAt` plus the last requested service's effective buffer (its own override, or the tenant `serviceBufferMinutes` when it inherits). It excludes resource turnover, which is only known per candidate resource. Every UI that shows a slot's end to a person (the booking slot picker, the review, confirmation and post-submission details, the customer and staff reschedule screens, the staff conflict alternatives) renders `appointmentEndsAt`; nothing public ever shows the buffer. Both fields are always present.

Errors:
- `404 BOOKING_SERVICE_NOT_FOUND` — serviceId unknown or from another tenant
- `400 BOOKING_SERVICE_NOT_ACTIVE` — serviceId exists but is inactive
- `404` — `resourceId` set and does not exist or belongs to another tenant
- `422` — date is in the past

### **Schedule Closures (UC-010a, UC-010b, UC-010e)**
Auth: JWT + `MANAGER|STAFF` on all write endpoints. **Exception (M21 Cluster 1):** a request body with `resourceId` set requires `MANAGER` specifically — `resourceId` omitted (tenant-wide, today's behavior) stays open to `MANAGER|STAFF`. The same rule covers removal: `DELETE` of a resource-scoped closure requires `MANAGER` (the backend checks the stored row's `resourceId`; the BFF forwards its `403`).

- `GET /schedule/closures?from=YYYY-MM-DD&to=YYYY-MM-DD&resourceId=` → list closures in range (sorted by date ASC). `resourceId` optional — omit for tenant-wide only.
- `POST /schedule/closures` → create closure (full-day or partial)
  ```json
  {
    "date":       "2026-12-26",
    "reason":     "HOLIDAY",  // STAFF_DAY_OFF | MAINTENANCE | HOLIDAY
    "startTime":  "10:00",   // optional — omit for full-day
    "endTime":    "12:00",   // optional — omit for full-day
    "resourceId": "uuid",    // optional (M21 Cluster 1) — omit for tenant-wide, matching today's behavior
    "notes":      "..."      // optional
  }
  ```
  - `201` on success; response body includes the created closure `id`
  - `422` if date is in the past
  - `409` if an overlapping closure already exists for that `(date, resourceId)`
  - `404` if `resourceId` is set and does not exist or belongs to another tenant (UC-010e)

- `DELETE /schedule/closures/:id` → remove closure
  - `204` on success
  - `404` if not found or belongs to another tenant (checked first)
  - `403` (`BOOKING_FORBIDDEN`) if the closure is resource-scoped (`resourceId` set) and the caller is `STAFF`; a tenant-wide closure stays removable by `MANAGER|STAFF` (UC-010b)

### **Schedule Openings (UC-010c, UC-010d, UC-010f)**
Auth: JWT + `MANAGER|STAFF` on all write endpoints. **Exception (M21 Cluster 1):** a request body with `resourceId` set requires `MANAGER` specifically — `resourceId` omitted (tenant-wide, today's behavior) stays open to `MANAGER|STAFF`. The same rule covers removal: `DELETE` of a resource-scoped opening requires `MANAGER` (the backend checks the stored row's `resourceId`; the BFF forwards its `403`).

- `GET /schedule/openings?from=YYYY-MM-DD&to=YYYY-MM-DD&resourceId=` → list openings in range. `resourceId` optional — omit for tenant-wide only.
- `POST /schedule/openings` → open a normally-closed day
  ```json
  {
    "date":       "2026-12-28",
    "startTime":  "09:00",
    "endTime":    "14:00",
    "resourceId": "uuid",   // optional (M21 Cluster 1) — omit for tenant-wide, matching today's behavior
    "notes":      "..."     // optional
  }
  ```
  - `201` on success
  - `422` if date is past, OR day-of-week is already open in the effective hours source (tenant `businessHours` for a tenant-wide opening; the resource's own `workingHours[day]` when `resourceId` is set and the resource has a non-null `workingHours`, else falling back to `businessHours` — M21 Cluster 1), OR (`resourceId` set only) the day is normally closed for the tenant and no tenant-wide opening exists yet for that date (`BOOKING_TENANT_OPENING_REQUIRED` — open the tenant level first), OR (`resourceId` set only) the requested window extends beyond the bounding tenant window for that date (`BOOKING_OPENING_EXCEEDS_TENANT_WINDOW` — the tenant's own `businessHours[day]` window when the day is normally open for the tenant, else the prerequisite tenant-wide opening's window)
  - `409` if an opening already exists for that `(date, resourceId)`
  - `404` if `resourceId` is set and does not exist or belongs to another tenant (UC-010f)

- `DELETE /schedule/openings/:id` → remove opening; day reverts to default-closed
  - `204` on success
  - `404` if not found or belongs to another tenant (checked first)
  - `403` (`BOOKING_FORBIDDEN`) if the opening is resource-scoped (`resourceId` set) and the caller is `STAFF`; a tenant-wide opening stays removable by `MANAGER|STAFF` (UC-010d)
  - `409` if the opening is tenant-wide (`resourceId` unset) and one or more resource-scoped openings still depend on it for that date (`BOOKING_TENANT_OPENING_HAS_RESOURCE_DEPENDENTS` — M21 Cluster 1) — remove the resource-scoped openings first. Never applies when deleting a resource-scoped opening directly.

### **Resource Management (UC-044–UC-049)**

> Introduced by M21 — Multi-Vertical Scheduling, Cluster 1 (Foundation). **Shipped in M21-S01** (backend + BFF); the `GET /resources/:id` single-item read below was added in M21-S04 (needed by the resource edit page — missed in S01, mirrors Staff's/Services' existing `GET /:id` pattern).

Auth: JWT + `MANAGER` only on every endpoint — a deliberate, self-consistent restriction distinct from every other Booking-context admin surface (`MANAGER|STAFF`), per the discovery's own review call (dev-notes.md item 1) with no existing precedent to derive it from.

- `GET /resources?type=&isActive=` → list resources (UC-044). `type` optional — `LOCATION | STAFF | ROOM | EQUIPMENT`. `isActive` optional boolean.
  ```json
  { "items": [ { "id": "uuid", "type": "STAFF", "refId": "uuid", "name": "Camila Duarte", "workingHours": null, "turnoverMinutes": 15, "maxCapacity": null, "isActive": true } ] }
  ```
- `GET /resources/:id` → get a single resource (added M21-S04, powers the edit page). Same response shape as one list item above.
  - `200` on success
  - `404` if not found or belongs to another tenant
- `GET /resources/staff-options?excludeResourceId=` → **BFF-only, no backend route** (added M21-S04). Merges a `GET /staff` read with a `GET /resources?type=STAFF` read server-side and returns each staff member annotated with whether they're already wrapped by a *different* `Resource` — the STAFF-picker's underlying data source on the create/edit forms, kept out of `apps/web` per `docs/BFF_ARCHITECTURE.md` § Web-facing composite views. `excludeResourceId` (optional) excludes one resource from the wrap check — the resource currently being edited, so its own already-wrapped staff member isn't marked as taken.
  ```json
  { "items": [ { "id": "uuid", "name": "Camila Duarte", "email": "camila@lavacar.com.br", "isActive": true, "isWrapped": false } ] }
  ```
  - `200` on success
- `POST /resources` → create a resource (UC-045)
  ```json
  {
    "type":            "STAFF",           // "STAFF" | "ROOM" | "EQUIPMENT" — never "LOCATION" (backfilled only)
    "refId":           "uuid",            // required iff type = "STAFF" (an existing Staff id); enforced in the domain (`BOOKING_RESOURCE_TYPE_REF_ID_MISMATCH`), the request schema only marks it optional
    "name":            "Camila Duarte",   // required for every type (1-255 chars); for STAFF it is the denormalized display name
    "workingHours":    { "monday": { "open": "09:00", "close": "18:00" }, "...": "..." }, // optional — omit to inherit tenant hours
    "turnoverMinutes": 15,                // optional, default 0
    "maxCapacity":     null               // optional, ROOM/EQUIPMENT/LOCATION only
  }
  ```
  - `201` on success
  - `409` if `type = STAFF` and that staff member is already wrapped by a `Resource` (A1)
  - `422` if `type = LOCATION` — never manually created, only the M21-S02 backfill migration creates it
  - `422` if no working hours are set and the tenant has no `businessHours` either (A2)
- `PATCH /resources/:id` → edit a resource (UC-046). Body: every field independently optional (unsent = unchanged) — `{ "name"?, "type"?, "refId"?: "uuid" | null, "workingHours"?: { ... } | null, "turnoverMinutes"?, "maxCapacity"?: number | null }`. An empty body `{}` is valid and changes nothing. **UC-046 A1's "warn before saving hours that put existing appointments outside them" is not implemented in M21-S01 and saves directly** — no `Service`/`Booking` references a `Resource` yet (Cluster 2's `resourceRequirements` wiring), so no appointment can exist to check against; same Cluster-1-scope deferral as UC-047's own "empty worklist for a Cluster-1-only tenant" (`docs/USE_CASES.md`).
  - `200` on success
  - `404` if not found, belongs to another tenant, or (when `type` is changing to `STAFF`) the target staff member is not found/inactive (mirrors `POST /resources`' A1 staff-lookup semantics — UC-045)
  - `409` if `type = STAFF` and the target staff member is already wrapped by a *different* `Resource` — re-saving the same `refId` this resource already holds is not a conflict
  - `409` if `type` is changing to or from `LOCATION` — a tenant's `LOCATION` resource can never change type, and no other resource can become `LOCATION`
  - `409` if `workingHours` is set (non-null) while `type` is (or is being changed to) `LOCATION` — a `LOCATION` resource always inherits the tenant's business hours and can never carry a custom schedule
  - `400`/`422` if `type` is changing away from `STAFF` without the request also explicitly sending `refId: null`
  - `422` if no working hours are set (after the update) and the tenant has no `businessHours` either
- `DELETE /resources/:id` → deactivate a resource (UC-047)
  - `204` on success
  - `404` if not found or belongs to another tenant
  - `409` if `type = LOCATION` — a tenant must always retain exactly one active LOCATION resource
- `POST /resources/:id/reactivate` → reactivate a deactivated resource (UC-049)
  - `200` on success
  - `404` if not found, belongs to another tenant, or (for a `type = STAFF` resource) the wrapped staff member is still inactive
  - `409` if already active

### **Recurring Private Reservation Schedules — M23 Cluster 3 (UC-070, UC-071)**

Auth: JWT + Customer (create/manage own) or STAFF|MANAGER (approve/reject, or create on a customer's behalf).

- `POST /recurring-booking-schedules` → create (UC-070). Body: `{ "serviceId", "recurrence": { "frequency": "WEEKLY", "daysOfWeek": ("monday"|…|"sunday")[], "startTime", "durationMinutes" }, "resourceSelections"?: [{ "requirementId", "resourceId" }], "startsOn", "endsOn", "customerId"?, "renewsScheduleId"? }`. `endsOn` is required and may not be later than `startsOn` + the service's maximum term (`Service.bookingPolicy.recurringHorizonDays`, 90-day default). `resourceSelections` holds one entry per `CUSTOMER_CHOICE` requirement of the service (TD72: each names the requirement it fills by `requirementId`, the id `GET /public/services/:id/resource-options` returns, which tells two requirements of one type apart; the by-type `{ "resourceType", "resourceId" }` entry was removed in TD72 Story 7 and is a `400`; an id the service does not hold is `422` `BOOKING_RESOURCE_REQUIREMENT_UNKNOWN`) and is omitted for a service with none — the default shape, or only automatic requirements; an entry for any other requirement is ignored. The assignment policy is not part of the request: the server derives it from the service (`FIXED_ASSIGNMENT` when any requirement is `CUSTOMER_CHOICE`, else `RESOLVE_PER_OCCURRENCE`), and a response still reports it. A bundle (several requirements) is accepted; every requirement must be satisfiable in every occurrence (`409` otherwise, listing the colliding occurrences). `customerId` is accepted only from STAFF|MANAGER acting on a customer's behalf. `renewsScheduleId` (uuid, optional, not stored) names the customer's previous schedule: when the request keeps its service, weekdays, start time and duration and starts no later than the day after its `endsOn`, it is a renewal — exempt from the minimum notice and maximum days ahead, and past occurrences are dropped; otherwise it is an ordinary new schedule (M23-S35).
  - `201` — `{ "id", "status": "ACTIVE", "approvalHoldExpiresAt": null }` (AUTO_CONFIRM) or `{ "id", "status": "PENDING_APPROVAL", "approvalHoldExpiresAt": "..." }` (MANUAL_APPROVAL, a CUSTOMER caller). A STAFF|MANAGER caller always gets `ACTIVE` with `approvalHoldExpiresAt: null` — the staff member is the approver (UC-070, M23-S19)
  - `400` on request-schema validation (e.g. no weekday, a `resourceSelections` entry that is not `{ requirementId, resourceId }` (a by-type entry included) or holds a non-uuid id); `422` `BOOKING_RESOURCE_SELECTION_REQUIRED` when a `CUSTOMER_CHOICE` requirement has no pick (or the same resource is picked twice); `422` `BOOKING_RESOURCE_REQUIREMENT_UNKNOWN` (TD72) when an entry names a requirement id the service does not hold (another tenant's included)
  - `404` when a STAFF|MANAGER caller's `customerId` is missing, unknown in the tenant, or the caller is not an active staff member (A8); `404` `BOOKING_RECURRING_SCHEDULE_NOT_FOUND` when `renewsScheduleId` is unknown in the tenant or belongs to another customer (A11)
  - `409` when an occurrence of the term cannot be honored (A1) or at the active-schedule cap (A4: `BOOKING_RECURRING_SCHEDULE_CAP_REACHED`, no `conflicts` list; 50 active `FIXED_ASSIGNMENT` schedules per resource, 50 active `RESOLVE_PER_OCCURRENCE` per service). An A1 refusal has code `BOOKING_RECURRING_SCHEDULE_CONFLICT` and carries `conflicts: [{ "occurrenceStart": "<ISO-8601 UTC>", "reason": "OCCUPIED"|"CLOSED"|"OUTSIDE_HOURS" }]` — every affected occurrence, occupancy and hours violations together
  - `422` when `endsOn` is before `startsOn` (`BOOKING_RECURRING_SCHEDULE_INVALID_DATE_RANGE`), later than `startsOn` + the maximum term (`BOOKING_RECURRING_SCHEDULE_TERM_EXCEEDED`, with `params: { maxTermDays, latestEndsOn }`) (A6), or the service is not eligible for recurrence (`BOOKING_RECURRING_SCHEDULE_INELIGIBLE_SERVICE`, A7: not an appointment, recurrence off, pickup address required, legs, a requirement of quantity other than one, or a `NONE` requirement that is not the unrestricted `LOCATION` — a service with no requirement, only the default location, or several requirements (a bundle) is eligible; the policy is derived from the service; one code, the reasons differ only in the message, which `errors.json` words to fit all of them); a missing `endsOn` is a `400` like any other schema violation. An `AUTO_CONFIRM` create can also answer `422` `BOOKING_CUSTOMER_PHONE_NOT_SET` (A12). A renewal whose every occurrence is already past answers `422` `BOOKING_SCHEDULED_IN_PAST`. Also `422` `BOOKING_RECURRING_SCHEDULE_NO_OCCURRENCES` when no chosen weekday occurs in the term (A9), and, for the first occurrence of a new schedule, `BOOKING_SCHEDULED_IN_PAST` / `BOOKING_TOO_SOON` / `BOOKING_TOO_FAR_AHEAD` (A10; customers only, except the past rule which applies to staff too)
- `GET /recurring-booking-schedules?limit=&offset=&status=` → list the caller's own (Customer) or all for the tenant (STAFF|MANAGER, approval queue). Offset-paginated, Pattern A: `{ "items": [...], "pagination": { "limit", "offset", "total", "hasMore" } }`, newest first. `limit` 1–100 (default 25), `offset` ≥ 0 (default 0), optional `status` (`PENDING_APPROVAL`|`ACTIVE`|`CANCELLED`|`ENDED` — `ENDED` is set by the M23-S05 job once `endsOn` has passed; omitted = all statuses). `400` on out-of-range params. Every item: `{ id, customerId, serviceId, serviceName, recurrence, startsOn, endsOn, status, assignmentPolicy, resourceIds, resourceAssignments, approvalHoldExpiresAt, createdAt, renewable }` (M23-S13 adds `createdAt`, the request time as ISO-8601 UTC, read from the stored `created_at` for the staff approval screen's "Solicitado em" row; M23-S21 adds `renewable`, a boolean computed server-side from the tenant's `settings.booking.recurringRenewalReminderDays` N and local date: `true` for an `ACTIVE` schedule with `today ≤ endsOn ≤ today + N` and no successor schedule, and for an `ENDED` one without a successor; `false` for `PENDING_APPROVAL` and `CANCELLED`, and for an `ACTIVE` one when N is `0`; a customer cannot read tenant settings, so the client never computes it) (M23-S42 added `serviceName`, the service's current name; M23-S22 adds `resourceIds`, the schedule's current resource assignments (read by `GET /:id` only: the list read loads no picks, so on a list item `resourceIds` and `resourceAssignments` are empty) — one entry for `FIXED_ASSIGNMENT`, empty for `RESOLVE_PER_OCCURRENCE`; TD49 Story 1 adds `resourceAssignments`, the same stored picks as `{ resourceType, resourceId, requirementId, requirementLabel }` (TD72-S03: the requirement each pick fills and its label, `null` when removed or unlabelled) — only the `CUSTOMER_CHOICE` requirements of a service, so a bundle lists its fixed staff member but not an `AUTO_*` requirement's resource, which varies per occurrence and is read from the occurrence bookings; the type is `RecurringBookingScheduleListItem` in `@ikaro/types`).
- `GET /recurring-booking-schedules/:id` → one schedule in the same shape as a list item (M23-S42). `CUSTOMER` reads only their own; `STAFF|MANAGER` read any in the tenant. `404` `BOOKING_RECURRING_SCHEDULE_NOT_FOUND` for an unknown id, another tenant's schedule, or — for a `CUSTOMER` — another customer's schedule (a read does not reveal that it exists; the mutating routes `end`, `approve` and `reject` still answer `403` to a foreign customer). **TD72:** each entry of `resourceAssignments` carries `requirementId` and `requirementLabel` (the requirement the pick fills and its label, `null` when the requirement was removed or has no label) for every caller. **M23-S13:** for a `STAFF|MANAGER` caller each entry of `resourceAssignments` also carries `resourceName` (the picked resource's name, read tenant-scoped in one query), so the approval screen needs no call to the MANAGER-only `/resources`; a `CUSTOMER` caller never receives it (no resource name reaches a customer). The list endpoint loads no picks, so it names nothing.
- *(Removed by M23-S08.)* There is no per-occurrence route: an occurrence is its linked booking, so skip is `PATCH /bookings/:id/cancel` and reschedule is `PATCH /bookings/:id/reschedule` (UC-070 A2), subject to the tenant's cancellation and reschedule windows for a customer. List a schedule's occurrences with `GET /bookings?recurringScheduleId=<id>`.
- `POST /recurring-booking-schedules/:id/end` → end a schedule early (UC-070 A2). `200 { "id", "status": "CANCELLED", "cancelledBookingIds": string[] }` — the schedule becomes `CANCELLED` (not `ENDED`, which only the term-over job sets) and its future occurrence bookings are cancelled; past ones are kept. `CUSTOMER` may end only their own (`403` `BOOKING_RECURRING_SCHEDULE_FORBIDDEN` otherwise); `STAFF|MANAGER` any in the tenant. `404` `BOOKING_RECURRING_SCHEDULE_NOT_FOUND` for an unknown id, and `409` `BOOKING_RECURRING_SCHEDULE_NOT_ACTIVE` for a schedule that is `PENDING_APPROVAL`, `CANCELLED` or `ENDED` (there is no customer-side withdrawal of a pending request). The schedule records why it was cancelled (`cancellationReason`: `CUSTOMER_CANCELLED`, `STAFF_CANCELLED`, `APPROVAL_REJECTED` or `APPROVAL_EXPIRED`), but the list and detail items do not expose it.
- `POST /recurring-booking-schedules/:id/approve` / `POST /recurring-booking-schedules/:id/reject` → UC-071. STAFF|MANAGER only.
  - No request body. `200` on success: approve returns `{ "id", "status": "ACTIVE", "occurrenceCount" }`, reject returns `{ "id", "status": "CANCELLED" }`.
  - Approve also answers `422` `BOOKING_SCHEDULED_IN_PAST` when every occurrence has already started (UC-071 A4); occurrences that started while the request waited are skipped, not booked.
  - Approve also answers `422` `BOOKING_RESOURCE_SELECTION_REQUIRED` (TD72), naming the requirement's label, when an edit made while the request waited left a `CUSTOMER_CHOICE` requirement without a pick (the requirement was removed, or replaced by a new one of the same type): a stored pick is replayed only onto the requirement it was made for, never matched by type.
  - `404` unknown schedule in this tenant.
  - `409` `BOOKING_RECURRING_SCHEDULE_NOT_PENDING_APPROVAL` if already resolved (A1) or past `approvalHoldExpiresAt` (A2)
  - `409` `BOOKING_RECURRING_SCHEDULE_CONFLICT` (approve only, A3) when an occurrence no longer passes the working-hours-and-closures or occupancy check; the body carries the same `conflicts: [{ occurrenceStart, reason }]` list as creation, nothing is created and the schedule stays `PENDING_APPROVAL`
  - `422` `BOOKING_CUSTOMER_PHONE_NOT_SET` (approve, and create for an `AUTO_CONFIRM` schedule — both run the same materialization step) when the customer has no phone for the occurrence bookings

### **Availability Alerts — M23 Cluster 3 (UC-072, UC-076)**

Auth: JWT + Customer only — the booking flow's "Avise-me quando abrir" button links to the alert page (`/[slug]/booking/availability-alert`, a page of the booking flow, UC-072); with no session that page shows a login-required card that returns the visitor to it through `/login?returnTo=` (UC-072 A1). Whether to show the button is the public service shape's `bookingPolicy.availabilityAlertEligible` (M23-S31), and only for a basket of exactly one service. The page sends no `participantCount`.

- `POST /availability-alerts` → create (UC-072). Body: `{ "serviceId", "preferredResourceId"?, "criteriaType": "ONE_TIME_RANGE"|"WEEKLY_PREFERENCE", "acceptableStartAt"?, "acceptableEndAt"?, "weekdays"? (lowercase `monday`…`sunday`, at least one entry), "localStartTime"?, "localEndTime"?, "durationMinutes"?, "participantCount"?, "expiresAt"? }`. The alert's timezone is always the tenant's (never sent). `expiresAt` defaults to 30 days after creation, at most 365 days (M23-S07; the highest value `maxBookingAdvanceDays` can take, so an alert for a date outside a short booking window can outlive the wait), clamped to `acceptableEndAt` for a range. Errors: `422` `BOOKING_ALERT_CRITERIA_INVALID` / `BOOKING_ALERT_INELIGIBLE_SERVICE` (service has `availabilityAlertEligible = false`), `409` `BOOKING_ALERT_CAP_REACHED` (10 active alerts per customer), `422` `BOOKING_DURATION_OUT_OF_RANGE` (M23-S34: the service is `CUSTOMER_SELECTED` and `durationMinutes` is missing, `null`, or outside its min/max/increment — checked after the service-exists/active/eligible checks and before the preferred-resource check; a `FIXED`-duration service ignores `durationMinutes` as before).
- `GET /availability-alerts` → `200 { items }`, the caller's own alerts newest first, history included (UC-076); at most the 100 most recent
- `GET /availability-alerts/:id` → `200`, one of the caller's own alerts in the list-item shape, whatever its status while it is retained (M23-S42; finished alerts are deleted 90 days after expiry, and the list holds only the 100 most recent). `404` `BOOKING_ALERT_NOT_FOUND` for an unknown id, another customer's alert in the same tenant, or another tenant's.
- `PATCH /availability-alerts/:id` → edit criteria/expiry (UC-076). Every body field optional, at least one required. Criteria fields of the alert's own type overlay its current values; a different `criteriaType` must carry that type's full set (nothing is carried over). `422` `BOOKING_DURATION_OUT_OF_RANGE` (M23-S34) when the body sets `durationMinutes` — including `null` — to a value that is invalid for the alert's `CUSTOMER_SELECTED` service (a body that omits `durationMinutes` is not re-validated); `409` `BOOKING_ALERT_NOT_EDITABLE` for a notified, expired or cancelled alert
- `DELETE /availability-alerts/:id` → cancel (UC-076), `200 { id, status: "CANCELLED" }`; idempotent on an already-cancelled alert, `409` `BOOKING_ALERT_NOT_EDITABLE` for a notified or expired one
- Every response item: `{ id, serviceId, preferredResourceId, criteriaType, timezone, acceptableStartAt, acceptableEndAt, weekdays, localStartTime, localEndTime, durationMinutes, participantCount, status, expiresAt, createdAt, serviceName, preferredResourceName, notifiedAt }` (the other criteria type's fields are `null`). `serviceName` is the service's current name; `preferredResourceName` is the preferred resource's name, `null` when the alert has none; `notifiedAt` is when the alert was notified (the `attempted_at` of its EMAIL notification attempt whose outcome is `SENT`, i.e. the match moment), `null` while none was sent (M23-S43; the names are read once per page, tenant-scoped). Another customer's alert in the same tenant and another tenant's alert both answer `404` `BOOKING_ALERT_NOT_FOUND`; STAFF, MANAGER and guests get `403`.

### **Future Commitment Exceptions — M23 Cluster 3 (UC-077)**

Auth: JWT + MANAGER only.

- `GET /scheduling-exceptions?status=OPEN` → list worklist items (UC-073's output). Each item: `{ id, sourceType, sourceId, affectedType, affectedId, status, alternatives: [{ resourceId, resourceName }], createdAt, booking: { contactName, scheduledAt, totalDurationMins, serviceNames, status, resourceName, requirementLabel, isCustomer, totalPrice: { amount, currency } } }` (for an `OPEN` entry `alternatives` is recomputed on every read — active, same type, inside the requirement pool, free at the booking's exact window **now** — so a resource reactivated or a slot freed since the entry was raised shows up; a closed entry keeps what was stored. The recompute is one batched conflict query per deactivated resource, M23-S14. `requirementLabel` (TD72) is the label of the requirement the deactivated resource fills on that booking, so two same-type resources can be told apart (`null` when it has none, when the resource sits on several requirements of the booking, and for a closed entry). The booking summary is the Booking context's own data, no Customer-context call; `isCustomer` = a registered customer's booking vs a guest, `totalPrice` — both feed the "Reservas a resolver" card exactly like the Agenda queue's, M23-S14). The response types live in `@ikaro/types` (`scheduling-exception.dto.ts`).
- `GET /scheduling-exceptions/by-booking/:bookingId` → the `OPEN` entries of ONE booking, in the same item shape as the list above (alternatives recomputed for those entries only), for the booking detail's decision panel (M23-S46). Normally one entry; several when the booking holds several deactivated resources (one entry per resource and booking). An unknown, other-tenant or unmarked booking returns `{ "items": [] }`, never a `404`. MANAGER only (`403` for STAFF); a malformed `bookingId` is a `400`. The BFF route is `GET /v1/scheduling-exceptions/by-booking/:bookingId`, a pass-through.
- `GET /scheduling-exceptions/count` → `{ "count": number }`, the tenant's `OPEN` entries (M23-S14). A count query, never the list: the dashboard sidebar's "Reservas a resolver" badge reads it on every page (cached 60 s on the client), so it must stay cheap.
- `POST /scheduling-exceptions/resolve` → Body: `{ "exceptionIds": [uuid, …] (1–100), "resolutionType": "KEEP"|"REASSIGN"|"RESCHEDULE"|"CANCEL", "reason"?, "target"? (REASSIGN only: `{ "resourceId" }` or `{ "mode": "AUTO" }`), "scheduledAt"? (RESCHEDULE only) }`. `RESCHEDULE` takes exactly one id and an `APPROVED` booking, and the new time is held to the business hours and closures like any reschedule: a closed or off-hours time is reported per item as `STILL_OPEN` with `errorCode` `BOOKING_SLOT_CLOSED` / `BOOKING_OUTSIDE_BUSINESS_HOURS` (TD50). `200` with `{ "results": [{ "exceptionId", "outcome": "RESOLVED"|"STILL_OPEN", "errorCode"? }] }` — best-effort per booking, each its own transaction; `404` `BOOKING_EXCEPTION_NOT_FOUND`, `409` `BOOKING_EXCEPTION_ALREADY_RESOLVED` / `BOOKING_EXCEPTION_REASSIGN_TARGET_INVALID` are reported per item.
- `POST /scheduling-exceptions/dismiss` → Body: `{ "exceptionIds": [uuid, …], "reason" }`, same per-item result shape. (These bulk routes replace the earlier per-id routes; a single entry is a list of one.)

### **Tenant Onboarding Bootstrap — PLANNED, M24-S21 (UC-075)**

> Not built: no controller exists in the backend or the BFF. The story moved from M23 to M24 (`plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md`).

Auth: JWT + MANAGER only.

- `POST /onboarding/bootstrap` → Body: `{ "presetId": "AUTO_ESTETICA"|"SALAO_BARBEARIA"|..., "answers": {...} }` (per-preset minimum-answer shape, see `docs/discovery/multivertical-booking/multivertical-booking_ONBOARDING_PRESETS.md`)
  - `201` — generated configuration as an editable review; whole bootstrap rolls back atomically on any failure (A3)
  - `422` on invalid minimum answers (A2)
  - **M24 Cluster 4 completion:** for a SESSION preset (D/E/F), step 4 also creates the first `ClassScheduleTemplate`(s) — inert until this cluster ships (Cluster 3 alone only completes Presets A/B/C/G).

---

## 4b. Classes & Sessions — M24 Cluster 4

> Auth: STAFF|MANAGER on every staff-facing endpoint below unless noted; Customer/Guest on the booking endpoints, matching UC-085–107's own actor fields.

### **Session Templates (UC-078–080)**

- `PATCH /services/:id/guest-access-policy` → Body: `{ "guestAccessEnabled": boolean, "guestTrialPolicy": "NONE"|"FIRST_FREE_PER_EMAIL" }` (UC-078)
- `POST /class-schedule-templates` → Body: `{ "serviceId", "resourceIds": string[], "recurrence": {...}, "capacity": number, "trialSlots"?: number }`
  - `201` on success
  - `409` on resource conflict (A1/A2) or `MAX_ACTIVE_TEMPLATES_PER_RESOURCE` cap (A4)
  - `422` if capacity exceeds a resource's `maxCapacity` ceiling (A3)
- `PATCH /class-schedule-templates/:id` → edit (UC-080). `409` if new default capacity < an in-flight session's `reservedCount` (A2).
- `DELETE /class-schedule-templates/:id` → deactivate (UC-080)
- `POST /class-schedule-templates/:id/cancel-range` → Body: `{ "rangeStart": "date", "rangeEnd": "date"|null }` (UC-096). `422` if entirely in the past (A1).

### **Sessions (UC-081–085, UC-101)**

- `GET /class-sessions?scope=mine|all&from=&to=` → list (UC-082)
- `GET /class-sessions?serviceId=&from=` → customer/guest browse (UC-085) — public/authenticated variant of the same read model
- `PATCH /class-sessions/:id` → override capacity/resources (UC-083). `409` if new capacity < `reservedCount` (A1); `422` if it exceeds a resource ceiling (A2).
- `POST /class-sessions/:id/cancel` → UC-084
- `POST /class-sessions/:id/close` → Body: `{ "attendeeOutcomes": [{ "attendeeId", "attendance": "PRESENT"|"NO_SHOW" }] }` (UC-101). `409` if already `CLOSED` (A1); `422` if before `endTime` (A2).

### **Class Session Bookings (UC-086–090, UC-097–098, UC-105)**

- `POST /class-session-bookings` → create (UC-086 contract / UC-087 pay-per-class / UC-088 guest group). Body varies by path — see each UC's Main Flow.
  - `201` — `CONFIRMED`, `PENDING_APPROVAL`, or falls through to waitlist per the trialSlots threshold
  - `409` if session fills at write time (A1) or no qualifying contract (A2, UC-086)
- `POST /class-session-bookings/guest-verification` → Body: `{ serviceId, sessionId, quantity, attendees: [{ name }], contactEmail, contactName, contactPhone }` (UC-097 step 1)
- `POST /class-session-bookings/guest-verification/:token/confirm` → UC-097 step 2–3
- `POST /class-session-bookings/:id/cancel` → UC-089. `422` inside the cancellation window (A1).
- `POST /class-sessions/:id/waitlist` → UC-090. `409` on a duplicate entry (A1).
- `POST /class-session-bookings/:id/approve` / `POST /class-session-bookings/:id/reject` → UC-098, STAFF|MANAGER
- `PATCH /class-session-bookings/:id/attendees` → Body: `{ "removeAttendeeIds": string[], "reason" }` (UC-105). `422` if it would leave zero attendees (A2) or past cutoff (A3).
- `POST /class-session-bookings/:id/waitlist-offer/accept` / `.../decline` → UC-091's offer acceptance

### **Recurring Enrollments (UC-093–095, UC-102–104)**

- `POST /recurring-enrollments` → Body: `{ "templateId", "startDate" }` (UC-093)
- `PATCH /recurring-enrollments/:id/occurrences/:sessionId` → Body: `{ "action": "SKIP" }` (UC-094). `422` inside the skip window (A3) or if the occurrence already passed (A2).
- `POST /recurring-enrollments/:id/occurrences/:sessionId/reschedule` → Body: `{ "replacementSessionId" }` (UC-102)
- `POST /recurring-enrollments/:id/cancel` → UC-095
- `GET /class-schedule-templates/:serviceId/enrollments?status=&type=` → UC-103, STAFF|MANAGER
- `POST /class-session-bookings` / `POST /recurring-enrollments` with `createdByStaff: true` → UC-104, STAFF|MANAGER. `409` if the customer has no qualifying access (A1).

### **Class Access Contracts (UC-099)**

- `POST /class-access-contracts` → Body: `{ "customerId", "startsOn", "endsOn", "eligibleServiceIds": string[] }`
  - `409` if an eligible service overlaps an existing active contract's period (A2)
- `POST /class-access-contracts/:id/cancel` → UC-099 step 4

### **Payments — In-Person Record (UC-107)**

- `POST /class-session-bookings/:id/payment` → Body: `{ "amount"?, "method", "outcome": "PAID"|"UNPAID"|"WAIVED" }`
- `POST /class-session-bookings/:id/payment/:paymentId/reverse` → Body: `{ "correctionReason" }`

---

## 5. Customer & Loyalty

### **Customer Management (UC-002, UC-006, UC-007)**
- `GET /customers?search=&limit=20` -> (Admin) Search customers in tenant by name, email or phone.
  - Requires JWT with `MANAGER|STAFF` role.
  - Query params:
    - `search` (optional, string, trimmed, min 1 char when present) — case-insensitive `ILIKE %search%` match on `name`, `email` and `phone` (a phone term is matched on its digits, so "(31) 99999-9999" and "31999999999" find the same customer — M23-S39; the phone is matched only when the term holds at least 4 digits, so a term like "Maria" never matches on phone; the wildcard characters in the term are escaped). When omitted, returns all customers up to `limit`.
    - `limit` (optional, integer, default 20, maximum 100) — max results to return.
  - Response:
    ```json
    {
      "items": [
        { "customerId": "uuid", "name": "João Silva", "email": "joao@example.com", "phone": "+5531999999999", "currentPoints": 150 }
      ],
      "total": 1
    }
    ```
  - `currentPoints` is read from `loyalty_balances.current_points` for the customer (`0` if no balance row).
  - Results are scoped to the caller's tenant — no cross-tenant leakage possible.
  - `CUSTOMER` role → `403`.
- `GET /customers/:customerId` -> (Admin: `STAFF|MANAGER` only; a customer reads their own profile via `GET /customers/me`) Detailed profile. Response includes `defaultAddress` (nullable).
- `GET /customers/me` -> (Self) Current authenticated customer profile.
  - Requires JWT with `role: CUSTOMER`.
  - Response:
    ```json
    {
      "customerId": "uuid",
      "email": "cliente@example.com",
      "name": "João Silva",
      "phone": "+5531999999999",
      "defaultAddress": {
        "street": "Av. Afonso Pena", "number": "1000", "complement": null,
        "neighborhood": "Centro", "city": "Belo Horizonte", "state": "MG", "zipCode": "30130921"
      }
    }
    ```
  - `phone` is E.164 (`^\+[1-9]\d{6,14}$`, e.g. `+5531999999999`). `null` when not set.
  - `defaultAddress` is `null` when not set.
- `PATCH /customers/me` -> (Self) Update own profile.
  - Requires JWT with `role: CUSTOMER`.
  - All fields optional (partial update — omitted fields are left unchanged).
  - Body:
    ```json
    {
      "name": "João Silva",
      "phone": "+5531999999999",
      "defaultAddress": {
        "street": "Av. Afonso Pena", "number": "1000", "complement": null,
        "neighborhood": "Centro", "city": "Belo Horizonte", "state": "MG", "zipCode": "30130921"
      }
    }
    ```
  - Set `defaultAddress` to `null` to clear it. Set `phone` to `null` to clear it.
  - `phone` must be E.164 (`^\+[1-9]\d{6,14}$`, e.g. `+5531999999999`).
  - `zipCode` must be 8 digits; hyphen is accepted and normalised (`"30130-921"` → `"30130921"`).
  - Returns the full updated profile (same shape as `GET /customers/me`).

### **Loyalty Metrics — Customer (UC-016)**

All three endpoints require JWT with `CUSTOMER` role. The `customerId` is inferred from the JWT `sub` (`X-Actor-ID`). Staff calling these endpoints → `403`.

- `GET /loyalty/balance`
  - Response:
    ```json
    { "currentPoints": 150, "nextExpiryDate": "2026-11-15T00:00:00.000Z", "nextExpiryPoints": 30, "conversionRate": 10 }
    ```
  - **`conversionRate` (M13-S06/M13-S12):** attached by the **backend** from the request tenant's settings (`pointsPerCurrencyUnit`; `0` = redemption disabled), and `null` when the balance was read cross-tenant (`?tenantId=`). The BFF (`GET /v1/loyalty/balance` returns `CustomerLoyaltyBalanceResponse`) forwards it, mapping `null` to `0`; it does not fetch tenant settings itself (that route is STAFF/MANAGER-only).
  - `currentPoints`: read from `loyalty_balances.current_points` (O(1) — no SUM).
  - `nextExpiryDate`: ISO-8601 datetime string (`Date.toISOString()`) of the earliest `expires_at` among active entries; `null` if no active entries.
  - `nextExpiryPoints`: sum of points expiring on `nextExpiryDate`; `null` if no active entries.
  - Returns `{ currentPoints: 0, nextExpiryDate: null, nextExpiryPoints: null }` when customer has no balance row.
  - **Cross-tenant switch (TD20):** accepts optional `?tenantId=X`. When present and different from the JWT's own tenant, the backend resolves the calling customer's record in tenant X itself (via `ILoyaltyCustomerPort`, matched by Google OAuth ID) — the client never supplies a `customerId` for this path. Returns `404` (`LOYALTY_CUSTOMER_NOT_FOUND_IN_TENANT`) if the customer has no record in tenant X. No BFF route forwards `?tenantId=` today: the BFF's `GET /customers/tenants` (switch-tenant screen, UC-023) makes a single `GET /loyalty/balances/own` call for all of the customer's tenants.

- `GET /loyalty/entries?page=1&limit=20`
  - Returns paginated earning history, most recent first. **Response below is the raw backend shape** — the BFF (`M13-S08`) reshapes this into `CustomerLoyaltyEntriesResponse` before it reaches the browser: `entries[]` → `items[]`, `points` → `pointsEarned`, `isActive` → `expired` (inverted), and `pagination: {page,limit,total}` flattened to top-level `page`/`limit`/`total` alongside `items`. Do not assume the browser sees the shape below verbatim.
  - Backend response:
    ```json
    {
      "entries": [{
        "entryId": "uuid",
        "bookingId": "uuid",
        "serviceId": "uuid",
        "serviceName": "Lavagem Completa",
        "points": 10,
        "earnedAt": "2026-05-28T14:00:00.000Z",
        "expiresAt": "2026-11-24T14:00:00.000Z",
        "isActive": true
      }],
      "pagination": { "page": 1, "limit": 20, "total": 45 }
    }
    ```
  - `expiresAt`: the entry's stored `expires_at`; `isActive`: `true` when it is later than `now()`.
  - `serviceName`: resolved via `ILoyaltyBookingPort` (the cross-context adapter queries `booking.services`).

- `GET /loyalty/redemptions?page=1&limit=20`
  - Returns paginated redemption history, most recent first. **Response below is the raw backend shape** — the BFF reshapes this into `CustomerLoyaltyRedemptionsResponse`: `redemptions[]` → `items[]`, `pointsRedeemed` → `pointsUsed`, adds `amountSaved` (computed from the redemption's own **snapshotted** `pointsPerCurrencyUnit`, never today's rate — see `M13-S11`) and `bookingReference` (resolved via `ILoyaltyBookingPort.findBookingServices()`), and flattens pagination the same way as entries.
  - Backend response:
    ```json
    {
      "redemptions": [{
        "redemptionId": "uuid",
        "pointsRedeemed": 50,
        "pointsPerCurrencyUnit": 10,
        "redeemedAt": "2026-05-28T10:00:00.000Z",
        "notes": "Free basic wash",
        "bookingId": "uuid-or-null",
        "bookingServices": [{ "serviceId": "uuid", "serviceName": "Lavagem Completa" }]
      }],
      "pagination": { "page": 1, "limit": 20, "total": 3 }
    }
    ```

### **Loyalty Metrics — Admin (UC-016, Admin variant)**

All endpoints require JWT with `MANAGER|STAFF` role. The `customerId` is taken from the URL path and the data is read by `(tenant_id, customerId)` of the caller's tenant: the backend does not check that the customer exists, so an id with no loyalty rows returns the zero balance or an empty list, never `404`. Only the BFF composite `GET /v1/customers/:id/loyalty` answers `404`, because its `/customers/:id` read fails for an id outside the tenant.

- `GET /customers/:customerId/loyalty` — the composite detail view (`StaffCustomerLoyaltyDetailResponse`): the customer, balance, entries and redemptions fetched in one BFF call (`apps/bff/src/features/loyalty/loyalty.controller.ts`).
- `GET /customers/:customerId/loyalty/balance` — returns `EnrichedLoyaltyBalanceResponse` (same fields as `CustomerLoyaltyBalanceResponse` including `conversionRate`).
- `GET /customers/:customerId/loyalty/entries?page=1&limit=20` — `PaginatedLoyaltyEntriesResponse`: `{ items, total, page, limit }` (flattened pagination like the customer endpoint), but the staff item shape differs from the customer one: `{ id, bookingId, serviceName, points, earnedAt, expiresAt, isActive }` (`LoyaltyEntryItem`; no `pointsEarned`/`expired` renaming).
- `GET /customers/:customerId/loyalty/redemptions?page=1&limit=20` — `PaginatedLoyaltyRedemptionsResponse`: `{ items, total, page, limit }` with items `{ id, pointsRedeemed, amountDeducted, redeemedAt, bookingId, notes }` (`LoyaltyRedemptionItem`; `amountDeducted` is a number computed from the redemption's snapshotted rate, not the customer endpoint's formatted `amountSaved`).

### **Loyalty Redemption — Admin (M10-S07)**

Records a point redemption for a customer. Decrements `LoyaltyBalance.current_points` and inserts a `LoyaltyRedemption` audit row atomically.

**Backend:** `POST /loyalty/redeem`  
**BFF:** `POST /v1/loyalty/redeem`  
Requires JWT with `MANAGER|STAFF` role.

Request body:
```json
{
  "customerId": "uuid",
  "pointsToRedeem": 50,
  "notes": "Free basic wash applied",
  "bookingId": "uuid"
}
```
- `notes`: optional string
- `bookingId`: optional UUID — the booking the redemption is tied to

Response `201`:
```json
{
  "redemptionId": "uuid",
  "customerId": "uuid",
  "pointsRedeemed": 50,
  "newBalance": 25,
  "redeemedAt": "2026-05-29T14:00:00.000Z"
}
```

Errors:
- `404` — customer has no loyalty balance row (has never earned points)
- `422` — `pointsToRedeem` exceeds `current_points` (`LoyaltyInsufficientPointsError`) or is not a valid amount (`LoyaltyInvalidPointsError`)
- `400` — any other `LoyaltyDomainError` (`loyalty-error.mapper.ts`)
- `403` — caller has `CUSTOMER` role
- `BILLING_TENANT_SUSPENDED` — refused while the tenant is suspended (the route keeps the class default `DEFAULT_DENY`; only the customer's own history reads stay open, see *Billing — Access Resolution and Suspended-State Effects*)

---

## 6. System & Future

> ⚠️ **Planned, not built:** neither endpoint below has a controller in the backend or BFF (UC-017 is out of MVP, and a notification-log view is listed under "Missing UCs" in `.copilot/context.md` §6).

### **Analytics (UC-017)**
- `GET /analytics/summary` -> Dashboard stats for admins.

### **Notifications (Audit)**
- `GET /notifications/logs` -> View status of emails sent (UC-018, 019, 020 verification).

---

## Internal Platform API (Operator Only)

> These endpoints are **not reachable from the public internet** in production. Four independent layers protect them (M17):
> 1. **Cloud Run internal ingress** — the backend is not publicly reachable.
> 2. **IAP relay VM + IAM identity** — the operator reaches the VM through IAP; the relay service account reaches the internal backend with a metadata-server identity token and `roles/run.invoker`.
> 3. **`INTERNAL_API_KEY`** — global `InternalApiGuard` validates `X-Internal-Key`.
> 4. **`PLATFORM_ADMIN_KEY`** — `PlatformAdminGuard` validates `X-Platform-Admin-Key` with `crypto.timingSafeEqual`.
>
> All four layers must pass. The `RequestInterceptor` skips `/internal/*` — no `X-Tenant-ID` header is expected.

---

### `POST /internal/tenants` — Provision new tenant (UC-024)

Provisions a new car-wash company on the platform. Creates `Tenant` + default `HotsiteConfig`. First MANAGER staff creation and invitation email happen asynchronously via events (see M04-S06, M11).

**Request headers:**
```
X-Platform-Admin-Key: <PLATFORM_ADMIN_KEY>
X-Internal-Key: <INTERNAL_API_KEY>
Content-Type: application/json
```

**Request body:**
```json
{
  "name":        "AutoWash Pro",
  "slug":        "autowash-pro",
  "adminEmail":  "owner@autowashpro.com.br",
  "country_code": "BR",
  "timezone":    "America/Sao_Paulo",
  "registrationId": "uuid-v7 returned by POST /internal/billing/registrations"
}
```

Every provisioning goes through one pattern: the operator reserves a Billing registration first (`scripts/provision-tenant.sh` does it; `source = OPERATOR`, with the optional `exempt` flag and tax id) and passes its `registrationId`. The registration, not this route, holds the billing intent, so this route carries no tax id, no `exempt` and no feature list.

| Field | Type | Required | Rules |
|---|---|---|---|
| `name` | string | ✓ | Non-empty |
| `slug` | string | ✓ | `/^[a-z0-9-]+$/` (any length), globally unique, and not a reserved word: the self-signup rules in `SlugPolicy` (3–30 characters, no leading or trailing hyphen) are **not** applied here, only the reserved list (every top-level web route, platform words, impersonation words). `PLATFORM_OWNER_TENANT_SLUG` is the one reserved word this operator route accepts; with that variable unset, every reserved word is refused |
| `adminEmail` | string | ✓ | Valid email format |
| `country_code` | string | ✓ | Exactly two letters in ISO format and supported by the platform; `BR` for the current Brazil deployment |
| `timezone` | string | — | Valid IANA timezone (default: `America/Sao_Paulo`) |
| `registrationId` | string (UUID) | ✓ | The registration reserved first through `POST /internal/billing/registrations`. Platform validates its shape only (`400` if missing or not a UUID) and puts it on `TenantProvisioned`; it never reads Billing. Billing's UC-110 handler refuses an unknown or `COMPLETED` one (the tenant then has no subscription until the operator repairs it, `docs/RUNBOOKS.md`) |

**Response `201 Created`:**
```json
{
  "tenantId": "uuid-v7",
  "name":     "AutoWash Pro",
  "slug":     "autowash-pro"
}
```

**Error responses:**

| Status | Condition |
|---|---|
| `401` | Missing or invalid Cloud Run IAM identity token in `Authorization`, invalid `X-Internal-Key`, or invalid `X-Platform-Admin-Key` |
| `400` | Validation failure (invalid slug format, `SLUG_FORMAT_INVALID`; invalid email, invalid or unsupported `country_code`, invalid timezone, a `registrationId` that is missing or not a UUID) |
| `409` | Slug already in use (`PLATFORM_SLUG_ALREADY_TAKEN`) |
| `422` | `SIGNUP_SLUG_RESERVED` (field `slug`): the slug is a reserved word; nothing is created. Checked after the format (`400`) and before uniqueness (`409`) |

---

### `POST /cron/loyalty-expiry` — Publish the daily points-expiry trigger (M10-S08, transport updated M17-S03)

Publishes the `cron-loyalty-expiry` trigger onto the event bus's trigger channel (`ITriggerBus`) — the same channel Cloud Scheduler publishes to directly in prod via the `ikaro-cron-loyalty-expiry` Pub/Sub topic (daily, 02:00 UTC). `ExpirePointsTriggerHandler`, subscribed to that trigger, calls `ExpirePointsJob.run()`, which decrements `loyalty_balances.current_points` for the `loyalty_entries` that became due since the last fully successful run (a stored watermark, `loyalty.expiry_sweep_state`, see `docs/DATABASE_SCHEMA.md`). Each customer is processed in its own transaction and a failing customer does not stop the others; the run then fails once, so the trigger is redelivered and the next run re-reads the same slice. Fully idempotent — safe to call multiple times; already-processed entries are skipped via `balance_expiry_log`.

**Suspended tenants:** both loyalty sweeps (this one and `POST /cron/loyalty-expiry-warning`) are system-wide, never load the tenant, and keep running for suspended tenants. Points keep expiring while a tenant is suspended, and the warning email is dropped by the event gate (`skipWhenSuspended: true` on the points-expiring consumer), so no warning is sent — a product decision (O-L1, M25-S27, 2026-11-15; `docs/USE_CASES.md` UC-121).

**Why a Pub/Sub trigger (not `@Cron` or a direct HTTP call):** Cloud Run scales to zero and multi-pod deployments would execute a `@Cron` on every pod simultaneously. The backend is internal-ingress only with no public URL, so Cloud Scheduler cannot call it directly either — Scheduler publishes to Pub/Sub, whose push subscription reaches the internal-ingress backend at `/pubsub/push` (D2/D3, `plan/M17-CLOUD-DEPLOY.md`). This `POST /cron/loyalty-expiry` endpoint is the local/manual trigger path only, protected by `InternalApiGuard` (not `PubSubPushGuard`) — it is not the endpoint Scheduler calls in prod.

**Request headers:** `X-Internal-Key` required — protected by the global `InternalApiGuard`, same as any other internal endpoint. No `PubSubPushGuard`/OIDC on this endpoint; that guard sits on the shared `/pubsub/push` receiver instead.

**Request body:** none

**Response `200 OK`:**

```json
{ "ok": true }
```

Returned once the trigger is published — not once `ExpirePointsJob` finishes running (dispatch is asynchronous in prod; the local pull-mode consumer processes it moments later).

**GCP Cloud Scheduler resource (Terraform — `modules/scheduler`, M17-S21):**

```hcl
# one entry of locals.jobs; google_cloud_scheduler_job.cron creates it (for_each), UTC, data "{}"
ikaro-cron-loyalty-expiry = {
  topic_key = "cron-loyalty-expiry"
  schedule  = "0 2 * * *"
}
```

---

### `POST /cron/chatbot-retention-purge` — Publish the daily chatbot-retention-purge trigger (UC-035)

Same shape as `POST /cron/loyalty-expiry` above — local/manual trigger path only, `InternalApiGuard`-protected, not the endpoint Cloud Scheduler calls in prod (Scheduler publishes to the `ikaro-cron-chatbot-retention-purge` Pub/Sub topic directly). The trigger handler deletes every `chatbot_messages` row older than 180 days, then every now-orphaned `chatbot_sessions` row past the same window.

**Request headers:** `X-Internal-Key` required.

**Request body:** none

**Response `200 OK`:** `{ "ok": true }` — returned once the trigger is published, not once the purge job finishes.

**GCP Cloud Scheduler resource (Terraform — `modules/scheduler`):**
```hcl
# one entry of locals.jobs; google_cloud_scheduler_job.cron creates it (for_each), UTC, data "{}"
ikaro-cron-chatbot-retention-purge = {
  topic_key = "cron-chatbot-retention-purge"
  schedule  = "0 3 * * *"
}
```

---

### `POST /cron/chatbot-balance-poll` — Publish the LLM provider balance-poll trigger (UC-036)

Same shape as `POST /cron/loyalty-expiry` above. The trigger handler calls OpenRouter's `GET /api/v1/credits` and upserts `platform.chatbot_provider_balance`.

**Request headers:** `X-Internal-Key` required.

**Request body:** none

**Response `200 OK`:** `{ "ok": true }`

**GCP Cloud Scheduler resource (Terraform — `modules/scheduler`):**
```hcl
# one entry of locals.jobs; google_cloud_scheduler_job.cron creates it (for_each), UTC, data "{}"
ikaro-cron-chatbot-balance-poll = {
  topic_key = "cron-chatbot-balance-poll"
  schedule  = "*/15 * * * *"
}
```

---

### `POST /cron/lead-form-retention` — Publish the daily lead-form-retention trigger (UC-043)

Same shape as `POST /cron/loyalty-expiry` above — local/manual trigger path only, `InternalApiGuard`-protected, not the endpoint Cloud Scheduler calls in prod (Scheduler publishes to the `ikaro-cron-lead-form-retention` Pub/Sub topic directly). The trigger handler deletes every `lead_form_submissions` row where `expires_at < now()`, a cross-tenant scan using the standalone `(expires_at)` index (not the `(tenant_id, expires_at)` composite, which this unscoped query can't seek — `docs/DATABASE_SCHEMA.md`).

**Request headers:** `X-Internal-Key` required.

**Request body:** none

**Response `200 OK`:** `{ "ok": true }` — returned once the trigger is published, not once the purge job finishes.

**GCP Cloud Scheduler resource (Terraform — `modules/scheduler`):**
```hcl
# one entry of locals.jobs; google_cloud_scheduler_job.cron creates it (for_each), UTC, data "{}"
ikaro-cron-lead-form-retention = {
  topic_key = "cron-lead-form-retention"
  schedule  = "0 3 * * *"
}
```

### `POST /cron/reminders`, `POST /cron/resource-occupancy-retention-purge`, `POST /cron/loyalty-expiry-warning` — Publish the remaining cron triggers

Same shape as `POST /cron/loyalty-expiry` above — local/manual trigger path only, `InternalApiGuard`-protected (`X-Internal-Key` required, no body), `200 { "ok": true }` once the trigger is published. In production Cloud Scheduler publishes to the matching `cron-*` Pub/Sub topic directly (`modules/scheduler`).

| Route | Trigger topic | What the trigger fans out to |
|---|---|---|
| `POST /cron/reminders` | `cron-reminders` | Seven consumers: `booking-reminder`, `booking-admin-schedule-reminder`, `availability-alert-expiry`, `availability-alert-sweep` (M23-S07), `recurring-schedule-approval-expiry` (M23-S05), `recurring-schedule-renewal-reminder` and `booking-hold-expiry` (TD51) |
| `POST /cron/resource-occupancy-retention-purge` | `cron-resource-occupancy-retention-purge` | `resource-occupancy-retention-purge` |
| `POST /cron/loyalty-expiry-warning` | `cron-loyalty-expiry-warning` | `loyalty-notify-expiring-points` |

The outbox relay (`cron-outbox-relay`) is triggered like the other cron jobs: `POST /cron/outbox-relay` (`OutboxRelayController`, `apps/backend/src/shared/infrastructure/outbox/outbox-relay.controller.ts`) publishes `CRON_OUTBOX_RELAY_TRIGGER` and returns `200 {ok:true}`, and Cloud Scheduler publishes to the same topic in deployed environments. The authoritative topic/consumer list is `infra/terraform/pubsub-catalog.json`.

### Backend-only read/lookup routes (BFF and operator tooling, no public contract)

These backend routes are consumed by the BFF (or operator tooling) and have no `/v1` counterpart of their own. The `/internal/*` ones sit behind the global `InternalApiGuard` (`X-Internal-Key`) and need no `X-Tenant-ID`.

| Route | Purpose | Guard |
|---|---|---|
| `GET /internal/tenants/by-slug/:slug` | Resolve a tenant by slug | `InternalApiGuard` |
| `GET /internal/tenants/published-hotsites` | List tenants with a published hotsite | `InternalApiGuard` |
| `GET /internal/tenants?ids=<uuid>,<uuid>` | Batch lookup of tenants by id (`ids` required) | `InternalApiGuard` |
| `GET /internal/tenants/:tenantId` | Fetch one tenant by id | `InternalApiGuard` |
| `GET /internal/staff/by-oauth?googleOAuthId=` | List the staff records linked to a Google account (multi-tenant) | `InternalApiGuard` |
| `GET /internal/staff/by-email?email=&tenantId=` | Find a staff record by email within a tenant | `InternalApiGuard` |
| `POST /internal/staff/:staffId/link-google` | Link a Google account to an invited staff record (`200`); the write is update-only, so a record erased meanwhile (a tenant purge) answers `404` and is never re-created | `InternalApiGuard` |
| `GET /internal/customers/tenants?googleOAuthId=` | List the tenants a Google account has a customer profile in | `InternalApiGuard` |
| `POST /internal/customers` | Find or create the customer row for a tenant + Google account (`200`); a new row at a tenant whose purge was requested is `403 BILLING_TENANT_SUSPENDED` (an existing customer is still returned) | `InternalApiGuard` |
| `GET /hotsite` | The tenant's hotsite manifest (`GetHotsiteManifestUseCase`); the BFF's public manifest route calls it after resolving the slug | `X-Tenant-ID`, no role guard |
| `GET /loyalty/balances?customerIds=<uuid>,<uuid>` | Batch loyalty balances for many customers in the caller's tenant (the BFF customer search calls it; not an `/internal` route) | `X-Tenant-ID` + `STAFF\|MANAGER` role guard |
| `GET /loyalty/balances/own` | The calling customer's balances across tenants, resolved from their own identity (takes no params) | `CUSTOMER` role guard |

---

## Billing — Provider Webhooks and Internal API

> **PARTLY BUILT** (Billing milestone): the routes named here are live, and every other route in this section is planned, not yet built: `POST /internal/billing/registrations` (M25-S09, live), the access routes `GET /internal/billing/tenants/{tenantId}/access` and `GET /internal/billing/suspended-tenant-ids` (M25-S13, live), the operator routes `suspend` / `unsuspend` / `grace` / `exempt` and `GET /internal/billing/tenants` (M25-S15b, live), the provider webhook routes `POST /v1/public/billing/webhooks/asaas` and `POST /internal/billing/webhooks/{provider}` for `asaas` (M26-S04, live; Stripe is M28), the signup slug check `GET /internal/signup/slug-availability` (M26-S22, live), the public price list `GET /internal/billing/public-prices` (M26-S23, live), the signup routes `POST /internal/signup/validate`, `POST /internal/signup/tenant`, `GET /internal/billing/registrations/eligibility` and `POST /internal/billing/registrations/{registrationId}/release` (M26-S24, live), the first-manager resend `POST /internal/staff/resend-first-manager-invitation` (M26-S25, live), the cron publishers `POST /cron/billing-issue-charges` (M26-S05, live), `POST /cron/billing-status-sweep` (M26-S06, live), `POST /cron/billing-reconcile` (M26-S07, live), `POST /cron/billing-self-heal` (M26-S08, live) and `POST /cron/billing-reminders` (M26-S09, live) and `POST /cron/billing-provider-events-purge` (M26-S10, live) and `POST /cron/billing-tenant-purge` (M27-S23, live), the price-list routes `PUT /internal/billing/feature-prices`, `POST …/adjust` and `POST …/{featureKey}/{countryCode}/{tier}/versions` (M26-S38, live), the operator delete and purge retry `POST /internal/tenants/{tenantId}/billing/delete` (M27-S17) and `…/billing/purge/retry` (M27-S15), and `POST /internal/dev/billing/tenants/{tenantId}/evict-access` (M27-S21, `local` and `staging`); rows below marked *(planned)* and the Stripe webhook route have no controller yet; also live: the non-production dev-clock routes (M25-S12, live in `local` and `staging`), and the provider port below with its fake and contract suite (M25-S14, built; the Asaas and Stripe adapters are M26 and M28). Ikaro charging its tenants: rules and aggregates in `docs/DOMAIN_MODEL.md` § Context 7: Billing Context, tables in `docs/DATABASE_SCHEMA.md` § Schema: `billing`, use cases UC-110–UC-145 in `docs/USE_CASES.md`. This section covers the provider webhooks, the operator / internal backend routes, the cron triggers, the non-production routes and the provider port. The manager-facing billing routes are in the next section, `## Billing — Manager API (BFF, role MANAGER)`; the access route and the effects of a suspension on existing routes are in `## Billing — Access Resolution and Suspended-State Effects`; the public price and signup routes are in `## Billing — Public Signup API (BFF, no JWT)` (UC-127, UC-128). Money is **integer minor units + ISO currency** (a convention introduced by this section: Base Standards above define no money format); dates are ISO-8601 UTC (`due_date`: `YYYY-MM-DD`). Error codes: `docs/ERROR_CATALOG.md` § Planned origins: `BILLING_*` and `SIGNUP_*`.

### `POST /v1/public/billing/webhooks/asaas` and `POST /v1/public/billing/webhooks/stripe` — Provider webhooks (UC-114)

BFF routes called by the payment provider (never by the web app). **Built:** the `asaas` route (M26-S04, `billing.webhook.public.controller.ts`). **Planned, not yet built:** the `stripe` route (reserved for M28; there is no Stripe controller or adapter yet), so the Stripe-specific rules below are the contract it will follow.

- **Registered URL:** the only public path to the BFF is the web app's same-origin gateway, so the URL registered at the provider is `https://<web-host>/v1/public/billing/webhooks/asaas` (the web origin, not a BFF host: both BFF Cloud Run services are internal-ingress only). The gateway resolves the client IP, which is why `@SkipThrottle()` is mandatory for this route; whether the edge (Cloud Armor / WAF) lets the provider through is a launch-gate item (M26-S39).
- **Decorators:** `@Public()` **and** `@SkipThrottle()` (provider retries all resolve to the gateway's one client IP, so a per-IP `429` must never meet a retry storm), and `@HttpCode(200)`. **No `@BypassWebOnlyGuard()`** (M26 audit H2): the provider calls the web gateway, which attaches the shared-secret header itself, so the web-only guard already passes. The route lives in `billing.webhook.public.controller.ts`, beside the authenticated `billing.controller.ts` (*built, M26-S04*).
- **Authenticity:** Asaas — static header `asaas-access-token` compared timing-safe, **in the BFF only**, with `ASAAS_WEBHOOK_TOKEN` (Ikaro does not use an IP allowlist; the backend never receives the token and the internal route is guarded by `InternalApiGuard`). Stripe (M28) — `Stripe-Signature` (`t`, `v1` and a `v0` entry; HMAC-SHA256 of `t.raw body`, verified on `v1`, 5-minute tolerance; the endpoint is registered with an explicit `api_version`, and what a delivery of another version does is decided in M28-S06) verified **in the BFF only**, on the **raw body** (the route has its own bounded raw-byte path and the web gateway must preserve the bytes), with `STRIPE_WEBHOOK_SECRET`; the backend never receives the signature or the secret. While `STRIPE_WEBHOOK_SECRET` is unset the route fails closed (`401`, nothing forwarded), like the Asaas one. While `ASAAS_WEBHOOK_TOKEN` is unset (production before the Asaas account is approved) every request fails the token check: the Asaas route answers `401` and calls no backend.
- **Processing:** the BFF forwards the JSON body to `POST /internal/billing/webhooks/{provider}` (a dedicated tenant-less call, `BackendHttpService.postWithoutTenant`, which sends the internal key and the correlation id and no tenant header; the same JSON forward for Stripe, whose adapter is selected by the delivery's own provider). The backend resolves the tenant from the provider customer id (or, when that customer is not stored yet, from the payment's `externalReference`, our own charge id, which the provider re-read must echo back before the payment is applied), deduplicates on `(provider, event_id)`, applies the charge / subscription transition and writes the outbox rows in **one transaction**, and for Asaas applies a state-changing event only after `fetchChargeStatus` confirms it and the amount matches; for Stripe the invoice is re-read before applying (events arrive out of order and duplicated), and a refund or dispute event, which names only a PaymentIntent, is resolved to our charge through the port's PaymentIntent lookup (the invoice payment, then `metadata.chargeId`) before the charge and the dispute are re-read; one that resolves to none of our charges is acknowledged `200` and logged with no inbox row (`docs/STRIPE_PROVIDER.md` § 1 (items 5 and 17)).
- **Response:** exactly `200` after the transaction commits — never `201`, `204` or a redirect (Asaas counts those as failures and documents a pause of its queue after 15 consecutive failures; the sandbox did not reproduce the pause, `docs/ASAAS_PROVIDER.md` G3). A duplicate event, an unknown provider customer **and** unknown external reference, an event type Ikaro does not act on, an event the provider re-read does not confirm (unpaid, or an amount that differs from the local charge), and a body the adapter cannot read (a JSON value that is not an object, or bytes that are not valid JSON, which the BFF forwards as `null`: logged at error level, stored nowhere; a retry could never succeed and the reconcile recovers any payment inside it) also return `200`. `401` for a wrong token / signature (nothing stored); a non-2xx on a backend failure (the provider re-read failed, the database is down) so the provider retries.

### Internal backend endpoints (`InternalApiGuard`; operator routes also `PlatformAdminGuard`)

All sit under the four-layer protection described in "Internal Platform API (Operator Only)" above; no `X-Tenant-ID` is expected. Where `PlatformAdminGuard` lives for Billing controllers: `docs/BOUNDED_CONTEXTS.md` § 7. Billing Context (Supporting Domain, Tenant-Scoped). Each tenant-scoped operator call takes the operator's name and a `reason` and, when it changes state, writes a `billing.operator_audit` row (a call that finds the tenant already in the requested state is a no-op and writes none); price-list changes have no tenant and are audited on `feature_price_versions`.

| Method / path | Purpose | UC |
|---|---|---|
| `GET /internal/billing/tenants/{tenantId}/access` | The access answer the backend guard and the `GET /v1/billing/access` read use: `{ status, suspensionReason, operational, features: [{ key, tier }] }`. Fail-open and missing-subscription handling: `docs/DOMAIN_MODEL.md` § Entry point: `TenantAccessPort`. Internal-only markers: `provisional: true` (a tenant inside the provisioning window, no subscription yet) and `degraded: true` (the uncached fail-open answer), and since M27-S03 `purging: true` (a purge was requested: the answer is the denied `SUSPENDED` shape with `suspensionReason: null`, `operational: false` and no features; the guard denies the tenant under every suspension policy, and the BFF reads this route with no `X-Tenant-ID` so the lookup is not itself refused). Since M26-S18b the backend answer also carries an optional internal-only `bookableUntil` (`YYYY-MM-DD` or `null`, `docs/DOMAIN_MODEL.md` § Entry point: `TenantAccessPort`); `GET /v1/billing/access` never exposes it (the BFF view omits it, and the web learns the cap only through the clamped booking window). An unknown tenant id → typed `404` (Platform's tenant-not-found code), never fail-open | UC-120 |
| `GET /internal/billing/suspended-tenant-ids` | Batch for the rare cross-tenant scan (a cron never calls the access port once per tenant). Returns the full id list, unpaginated by design (Pattern D), as `{ "tenantIds": ["<uuid>", …] }`. M27 includes purge-requested IDs regardless of subscription status in both exclusion sets. The per-feature batch (`findTenantIdsNotEntitledTo`) has no HTTP route: only in-process crons call it | UC-120 |
| `POST /internal/billing/registrations` | Creates the provisioning registration `{ source, googleSub?, taxId?, countryCode?, terms?, exempt? }` → `201 { registrationId, trialAvailable }`. The registration is the single holder of a tenant's billing intent for provisioning, for both sources: the optional `exempt` flag, the tax identity and, for self-signup, the Google `sub` and the terms. `SELF_SIGNUP` requires `googleSub` and `countryCode` (`400` if missing) and is where Billing checks what Billing owns, once, **before the lock and before anything is written** (M26-S24): the country must be in `SIGNUP_SUPPORTED_COUNTRIES` (`422 SIGNUP_COUNTRY_NOT_SUPPORTED`; an unknown code is the shared country schema's `400`), `terms: { version }` must be present and equal to `CURRENT_TERMS_VERSION` (`422 SIGNUP_TERMS_NOT_ACCEPTED` if missing or different; `terms_accepted_at` is stamped server-side, never sent by the client) and the `taxId` must be present and valid for the country (`422 SIGNUP_TAX_ID_REQUIRED` / `SIGNUP_TAX_ID_INVALID`). `taxId` requires `countryCode` (`400` otherwise); `countryCode` selects the `TaxId` spec, is never stored, and the tenant's own country is validated in `POST /internal/tenants`. For `SELF_SIGNUP` it runs the trial-eligibility check (Google `sub` **and** normalised tax id, UC-127 A3) under `pg_advisory_xact_lock(hashtextextended('signup:'||googleSub, 0))`. An ineligible result inserts **no row** and returns `{ registrationId: null, trialAvailable: false }`. `OPERATOR` takes no lock and runs no eligibility check: it always returns `trialAvailable: true` with a new `RESERVED` row, stores a given `taxId` (optional: the operator is trusted, and a tenant without one has the manager type it in the billing page, UC-110 A7), stores `exempt` (default `false`) and ignores `googleSub` and `terms`. `exempt: true` is accepted for `OPERATOR` only (`400` with `SELF_SIGNUP`); an exempt registration needs no tax id, and the Billing handler (UC-110) creates an `ACTIVE`, exempt subscription from it. Used by the BFF (self-signup) and by `scripts/provision-tenant.sh` (`source = OPERATOR`, always) | UC-110, UC-127 |
| `POST /internal/billing/registrations/{registrationId}/release` *(M26-S24, live)* | Idempotent release (delete) of a `RESERVED` registration of either source → `200 { released }` (`false` for an unknown, already released or `COMPLETED` id: a registration a tenant exists for is never deleted, one conditional `DELETE`). The BFF calls it only after a **definitive** refusal of the provisioning call (a `4xx`), never after a timeout, a network error or a `5xx`, because the tenant may have committed and `COMPLETED` is set later by the `TenantProvisioned` handler; `scripts/provision-tenant.sh` follows the same rule. The one-hour sweep is the backstop. `400` for an id that is not a UUID | UC-127 |
| `GET /internal/billing/registrations/eligibility?googleSub=` *(M26-S24, live)* | Read-only trial-eligibility check (no lock, no insert) → `{ trialAvailable, existingTenantSlug, termsVersion }`; feeds `GET /v1/public/signup/session`. `trialAvailable` is the Google half of the rule only (the tax id is checked at the reservation); `existingTenantSlug` is the earliest unpaid tenant's slug, read through `BillingPlatformPort.getTenantInfo`, or `null`; `termsVersion` is `CURRENT_TERMS_VERSION` | UC-127 |
| `GET /internal/billing/public-prices?country=` *(M26-S23, live)* | The selectable list prices for a country, behind the BFF's public `GET /v1/public/billing/prices` (`InternalApiGuard`, tenant-less). `200 { offered: true, countryCode, currency, taxBehavior, prices: [{ featureKey, tier, cycle, currency, amountMinor, effectiveFrom, upcoming? }] }` for a country a visitor can sign up from (`SIGNUP_SUPPORTED_COUNTRIES`), `200 { offered: false }` for any other country (the US included) and for a two-letter code the platform does not know; `400 COUNTRY_CODE_FORMAT_INVALID` for a malformed or missing one. "Today" is the date in the country's own timezone, read from the `CLOCK` port | UC-128 |
| `POST /internal/billing/webhooks/{provider}` *(M26-S04, live; `asaas` only, Stripe is M28)* | Normalised processing of the provider webhook, see above. `InternalApiGuard`, `@NoFeatureGate()` and `@SuspensionAccess(ANY_AUTHENTICATED)` (a payment must reach a suspended tenant); tenant-less. **Body:** the provider's JSON, as the BFF forwarded it and with no shape check of its own (the adapter is the one reader: a body it cannot read is logged at error level and acknowledged with `200`); the path slug is `asaas` (`stripe` is `400` until M28). **Response:** exactly `200`, empty (every outcome above; only a backend failure is non-2xx). An event that is processed (applied, or a log-only type whose tenant and charge resolve) leaves a `provider_events` row; `Ignored` events, unknown-tenant or unknown-charge events and events the provider re-read does not confirm leave none, so a later delivery of the same event id is evaluated again | UC-114 |
| *(M26-S38, live)* `PUT /internal/billing/feature-prices` | Create a price (feature × country × tier × cycle) with its first amount, or set `selectable = false`; the shapes are in the section below the table | UC-112 |
| *(M26-S38, live)* `POST /internal/billing/feature-prices/adjust?dryRun=` | Percentage adjustment of every price in force for a country | UC-112 |
| *(M26-S38, live)* `POST /internal/billing/feature-prices/{featureKey}/{countryCode}/{tier}/versions?dryRun=` | Schedule one exact price change | UC-112 |
| `POST /internal/tenants/{tenantId}/billing/suspend` \| `/unsuspend` \| `/grace` | The mapped operator edge cases: `OPERATOR` suspension, its lifting, a grace extension. Never a payment override or a reactivation of a payment-based suspension. **Body:** `{ operator, reason }`, plus `graceUntil` (ISO-8601 UTC) for `/grace`; `operator` is the person's name (stored as `operator_audit.actor`, trimmed, 1–100 characters), `reason` is trimmed, 1–500 characters, and a missing, blank or over-long one is `400`. **Response:** `200 { status, suspensionReason, exempt, graceUntil }`; a call that finds the tenant already in the requested state returns the same `200` with no audit row and no event. An operator `suspend` of a tenant that is already suspended, for any reason, changes nothing (no reason change, no audit row, no event): it can never turn a payment suspension into one the operator could lift. `unsuspend` of a tenant that is not suspended is the same no-op `200`; of a payment-based suspension it is `409 BILLING_UNSUSPEND_NOT_ALLOWED`. `/grace` is refused (`409 BILLING_GRACE_NOT_ALLOWED`) when the instant is earlier than `pastDueSince` + 14 days or earlier than a grace already set. Every write can also answer `409 BILLING_CONCURRENT_MODIFICATION` when it loses an optimistic-version race against another writer: reload and retry. Refusals: `403 BILLING_EXEMPT_PROTECTED` (suspend of an `exempt` tenant), `409 BILLING_GRACE_NOT_ALLOWED` (grace when not `PAST_DUE`), `409 BILLING_UNSUSPEND_NOT_ALLOWED` (unsuspend of a non-`OPERATOR` suspension, including a payment-based one). `/unsuspend` of a tenant with a purge requested is `409 BILLING_PURGE_IN_PROGRESS` (`409 BILLING_REACTIVATE_NOT_ALLOWED` once the purge completed) | UC-111 |
| `PUT /internal/tenants/{tenantId}/billing/exempt` | `{ exempt: boolean, operator, reason }` — set or clear free access (same field rules and `200` answer as above); `403 BILLING_EXEMPT_PROTECTED` for Ikaro's own tenant; `409 BILLING_PURGE_IN_PROGRESS` (or `BILLING_REACTIVATE_NOT_ALLOWED` once purged) for a tenant with a purge requested | UC-137 |
| `POST /internal/tenants/{tenantId}/billing/delete` *(built, M27-S17)* | `{ operator, reason, confirmSlug }`: the CLI twin of the dashboard delete (UC-147), same eligibility, answers and errors; `202 { purgeJobId, status: 'REQUESTED' }`. `reason` is validated (1–500 characters) and never stored, emitted or logged; the audit row's `actor` is the typed `operator` and its payload is the fixed code `OPERATOR_REQUEST`. The `scripts/billing-operator.sh delete <tenantId> --confirm-slug <slug> --reason --operator` verb calls it *(built, M27-S18)* | UC-147 |
| `POST /internal/tenants/{tenantId}/billing/purge/retry` *(M27-S15, built; the `scripts/billing-operator.sh retry` verb, M27-S18)* | `PlatformAdminGuard`, `{ operator, reason }` → `202 { purgeJobId, phase }` (`phase` is `REQUESTED`, or `ROOT` once eight steps are recorded). CLI `retry` audits the named operator with empty payload, never the free-text reason (accepted, then discarded: not persisted, emitted or logged). Only `FAILED` or stalled (no committed progress for an hour), otherwise `409 BILLING_CONCURRENT_MODIFICATION`. | UC-149 |
| `GET /internal/billing/tenants?status=&limit=&offset=` | Read-only investigation list; not a daily worklist. Offset-paginated, Pattern A `{ items, pagination { limit, offset, total, hasMore } }`: `limit` 1–100 (default 25), `offset` ≥ 0 (default 0), optional `status` (`TRIALING` \| `ACTIVE` \| `PAST_DUE` \| `SUSPENDED`; omitted = all), optional `tenantId` (a UUID: that one tenant's row); a value out of range or an unknown status is `400`. Newest-created first (subscription id as tiebreak). Each item is `{ tenantId, status, suspensionReason, exempt, trialEndsAt, graceUntil, pastDueSince, suspendedAt, hasEverPaid, overdueDays, lastCharge, openRecovery }` — no tenant name or slug (Platform data; the operator looks a tenant up by id). The last three are Charge-derived (M26-S14), read for the whole page in one tenant-scoped query: `overdueDays` is the whole days since the oldest `OVERDUE` charge's due date, counted in the subscription's own timezone (`null` when none is overdue); `lastCharge` is the latest non-`CANCELED` charge `{ id, kind, status, amountMinor, currency, dueDate }` (`null` for a tenant with no charge); `openRecovery` is the open `RECOVERY` charge in the same shape (`null` when none). No payment link or provider data | UC-111 |
| `POST /internal/tenants` (existing, UC-024) | Gains a **required** `registrationId` (a UUID, shape-checked only; the registration reserved first holds the exempt flag and the tax identity, so this route carries neither). Platform does **not** pre-check that the country has prices (it cannot read them), so a non-exempt US tenant is not rejected up front: `BILLING_NO_PRICE_FOR_COUNTRY` is the loud failure of the Billing handler (UC-110 A2) when the country has no price list (the US has its rows in every environment since M25-S04, so this concerns a country without any), not a status of this route. `scripts/provision-tenant.sh` always reserves the registration first and takes `--exempt` and `--tax-id` (both sent to the registrations call); the registration id always comes from that call's response, so there is no way to pass one by hand. Operator-only (`PlatformAdminGuard`): public self-signup does **not** call it, because the BFF never holds `PLATFORM_ADMIN_KEY` | UC-110, UC-137 |
| `POST /internal/signup/validate` *(M26-S24, live)* | Stateless pre-check (Platform `ValidateSignupUseCase`, persists nothing): checks only what Platform owns, **the slug** (policy, then a non-binding availability read) and **Turnstile, once** (single-use token, through the backend `ITurnstileVerifierPort`, client IP forwarded like the lead form, BFF timeout 15 s). The tax id, the Terms version and the trial rule are Billing's and are checked at the reservation, not here. The cheap slug checks run first, so a typo does not spend the visitor's token; Turnstile still runs before the BFF reserves anything. Body `{ slug, turnstileToken, clientIp }` → `204`. `InternalApiGuard` alone. `400 SIGNUP_TURNSTILE_FAILED`; `422 SIGNUP_SLUG_INVALID` / `SIGNUP_SLUG_RESERVED`; `409 SIGNUP_SLUG_TAKEN` | UC-127 |
| `POST /internal/signup/tenant` *(M26-S24, live)* | Self-signup provisioning (Platform `SignupTenantUseCase`, an entry point over the same `TenantProvisioningService` the operator route uses): neither verifies Turnstile (consumed by `/internal/signup/validate`) nor re-checks the tax id or the Terms version (Billing's, settled at the reservation); it provisions with `allowOwnerSlug = false` and the required `registrationId`. Body `{ name, slug, adminEmail, countryCode, registrationId }` → `201 { tenantId, name, slug }`. `InternalApiGuard` alone (no admin key). `409 SIGNUP_SLUG_TAKEN` (including the unique-violation race at commit); `422 SIGNUP_SLUG_RESERVED` (the owner slug included) | UC-127 |
| `GET /internal/signup/slug-availability?slug=` *(M26-S22, live)* | `available \| taken \| reserved \| invalid` for the public slug check (Platform `internal-slug.controller.ts`) | UC-128 |
| *(M26-S25, live)* `POST /internal/staff/resend-first-manager-invitation` | Resend of the first-manager invitation email from the account-created page (Staff `ResendFirstManagerInvitationUseCase`, `internal-staff.controller.ts`). Body `{ tenantId, email }`; finds the pending MANAGER (`googleOAuthId` null), never touches name or role, re-raises `StaffInvited`; returns `{ sent, ready }` (`ready` = the first-manager row exists; `{ sent: false, ready: true }` when the manager already linked Google; `{ sent: false, ready: false }` when the row is absent). `InternalApiGuard`. Replaces the earlier `POST /internal/signup/resend` placeholder | UC-127 A10 |

`GET /internal/tenants/{tenantId}/billing/tenant-info` is **not** an endpoint: it names the read-only tenant-info **port** that the self-heal job, the release backfill and (for `created_at`, the 15-minute provisioning window) the access resolver use: country (`settings.localization.countryCode`), timezone (`settings.businessHours.timezone`), `slug`, `created_at`, served by a Platform read use case. **The port returns `{ tenantId, slug, countryCode, timezone, createdAt }`**; the `listTenantsCreatedBefore(cutoff, limit, after?)` keyset lister (M26-S08: a second target path, `ListTenantsCreatedBeforeUseCase`, of the same exact-path edge) that self-heal walks returns the same five values, oldest tenant first. Self-heal lists tenants through it and diffs against `subscriptions` in application code — no cross-schema join.

#### `PUT /internal/billing/feature-prices` — create or hide a price (UC-112)

```
Create: { "featureKey","countryCode","tier","cycle":"MONTHLY","amountMinor","currency","operator","reason" }
        201 { "priceId", "versionId" }
Hide:   { "featureKey","countryCode","tier","cycle","selectable": false, "operator","reason" }
        200 { "priceId", "selectable": false }
422 BILLING_PRICE_CURRENCY_MISMATCH | 422 BILLING_CYCLE_NOT_AVAILABLE | 409 BILLING_PRICE_ALREADY_EXISTS (create for an existing price)
```

A new price's first version takes effect **today in the country's timezone**, keeps `announced_at` NULL (nobody holds it) and has no notice rule; no dry run, because it touches no subscription. Hiding keeps `versionInForceAt` working, so existing subscribers keep renewing the price; turning a hidden price back on is not part of this route yet. Hiding writes one structured log line (price key, `operator`, `reason`) because a price row carries no audit columns. Two concurrent creates of the same key end in one `201` and one `409` (the unique key `UQ_billing_feature_prices_key`).

#### `POST /internal/billing/feature-prices/adjust` — percentage adjustment (UC-112)

```
POST /internal/billing/feature-prices/adjust?dryRun=true
Body: { "countryCode": "BR", "percent": 20, "roundToMinor": 1 (optional, default 1 = exact to the cent; 100 = whole reais),
        "effectiveFrom": "2027-01-10", "reason": "annual adjustment", "operator": "<name>",
        "cycles": ["MONTHLY"]  (optional, default all),
        "exclude": [ { "featureKey": "LEAD_FORM", "tier": "STANDARD" } ]  (optional) }
200 (dryRun) { "batchPreview": [ { "featureKey","tier","cycle","oldAmountMinor","newAmountMinor" } ],
               "unchanged": [ { "featureKey","tier","cycle","amountMinor" } ]  (prices that round to their current amount: left out of the batch),
               "affectedTenants": 14,
               "sampleTenantTotals": [ { "tenantId","oldTotalMinor","newTotalMinor" } ],
               "minNoticeDays": 40, "effectiveFrom": "2027-01-10", "previewHash": "…" }
Without dryRun the body also carries "expectedPreviewHash":
201 { "batchId": "…", "versions": 6, "affectedTenants": 14, "announced": true }
422 BILLING_PRICE_NOTICE_TOO_SHORT | 409 BILLING_PRICE_BATCH_CHANGED | 422 BILLING_PRICE_UNCHANGED (only when nothing in the run changes)
```

`percent` is non-zero, greater than -90, at most +100, at most 2 decimals; a rounded amount of 0 is `400`. `operator` (1-100 characters) and `reason` (1-500) are required on every price write, as on the other operator routes; `operator` is stored as `feature_price_versions.created_by`.

It selects every price of the country that is in force today (a version with `effective_from <= today`, not superseded) and is either `selectable` or still used by a non-exempt subscription item, applies `percent` (negative = decrease) and rounds half-up to a multiple of `roundToMinor` (default 1). A price that would not change after rounding is left out of the batch and listed under `unchanged`. In **one transaction** it inserts one `feature_price_versions` row per price sharing a `batch_id`, `effective_from` and `reason`, supersedes any pending version of those prices, and writes **one** `SubscriptionPriceChangeAnnounced` outbox event per affected tenant (a tenant is affected when its `TRIALING` / `ACTIVE` / `PAST_DUE`, non-exempt subscription in the country has an open-ended item for the price; one bulk outbox insert in the same transaction, delivered by the outbox sweep; there is no tenant-count ceiling). The notice check runs once for the batch: 40 days (`PRICE_CHANGE_MIN_NOTICE_DAYS` 30 + `CHARGE_ISSUE_LEAD_DAYS` 10) for an increase, 60 when an annual price is included (slice H); a decrease needs `effectiveFrom` after today (`minNoticeDays: 1`). `previewHash` makes the apply fail if the active prices changed after the dry run. `effectiveFrom` (here and on the exact route) must not be after `2100-12-31` (`400`).

#### `POST /internal/billing/feature-prices/{featureKey}/{countryCode}/{tier}/versions` — one exact price (UC-112)

```
Body: { "amountMinor": 4900, "effectiveFrom": "2026-12-10", "reason": "correction", "operator": "<name>" }
200 (dryRun) { "affectedTenants": 14, "currency": "BRL", "oldAmountMinor": 3900, "newAmountMinor": 4900,
               "minNoticeDays": 40, "effectiveFrom": "2026-12-10" }      // nothing saved, nothing sent
Without dryRun: 201 { "versionId": "…", "affectedTenants": 14, "announced": true }
422 BILLING_PRICE_NOTICE_TOO_SHORT | 422 BILLING_PRICE_UNCHANGED (same amount as the current one)
```

No `previewHash` here: the guards are the price-row lock and the unique index on `(feature_price_id, effective_from)`.

The affected tenants are those `TRIALING`, `ACTIVE` or `PAST_DUE` with an open-ended item (no end date) for that feature and tier in that country, not `exempt`; suspended tenants are not notified.

### Billing cron triggers (UC-113, UC-114, UC-115, UC-116, UC-132, UC-139, UC-140)

Cloud Scheduler publishes a tenant-less trigger to Pub/Sub; it is delivered through the shared `/pubsub/push` receiver to a handler registered with `ITriggerBus.registerTrigger(name, handler, consumer)`. The `POST /cron/*` routes below are the local / manual publishers only, behind `InternalApiGuard`, exactly like `POST /cron/lead-form-retention` above. The **trigger name** is the `cron-…` constant (it is also the literal Pub/Sub topic `ikaro-cron-billing-…` and the scheduler job `ikaro-cron-billing-…`, validated one-to-one by `infra/terraform/modules/scheduler`); the route path drops the `cron-` prefix. In production all seven billing jobs (the six M26 ones and `cron-billing-tenant-purge`) are created paused (`paused` flag of the scheduler module) until launch readiness enables them; staging pauses none. All seven are built (table below); the run-log detail of the first two: `cron-billing-issue-charges` (M26-S05; the job logs one `billing_issue_charges_run` line per run) and `cron-billing-status-sweep` (M26-S06; the hourly job, at minute 40, logs one `billing_status_sweep_run` line per run with its counts per transition). Each returns `200 { "ok": true }` once the trigger is published, is idempotent, passes an explicit `tenantId` to every use case (no `RequestContext`), and skips `exempt` subscriptions. A trigger carries no tenant id, so each job selects its tenants through its own standalone index.

| Path | Trigger name | Schedule | Purpose | UC |
|---|---|---|---|---|
| `POST /cron/billing-issue-charges` *(built, M26-S05)* | `cron-billing-issue-charges` | daily | Issue next charges 10 days before due (30 days for annual, slice H) | UC-113 |
| `POST /cron/billing-status-sweep` *(built, M26-S06)* | `cron-billing-status-sweep` | **hourly** | Overdue / past-due / trial end (with the settlement margin) / suspend / cancel-at; honours the suspension freeze | UC-115 |
| `POST /cron/billing-reminders` *(built, M26-S09)* | `cron-billing-reminders` | daily | Dunning and plan-confirmation reminders (`BillingReminderDue`) | UC-139 |
| `POST /cron/billing-reconcile` *(built, M26-S07)* | `cron-billing-reconcile` | **hourly** (minute 10, before the sweep at minute 40) — one trigger and one scheduler job; the at-risk scope runs every hour and the full pass (every open charge and every charge PAID in the last 35 days) runs once a day, in the hour `FULL_RECONCILE_HOUR_UTC` | Reconcile with the provider | UC-116 |
| `POST /cron/billing-self-heal` *(built, M26-S08)* | `cron-billing-self-heal` | hourly | Provisioning repair, provider health, suspension freeze | UC-140 |
| `POST /cron/billing-provider-events-purge` *(built, M26-S10)* | `cron-billing-provider-events-purge` | daily (05:30 UTC) | Retention of `provider_events` (30 days): deletes in batches of 1,000, at most 20 batches a run, logs `billing_provider_events_purge_run` | UC-114 |
| `POST /cron/billing-tenant-purge` | `cron-billing-tenant-purge` | daily | Apply the UC-132 seven-day wait after the warning. The seven-day purge warning and the erasure request, which also covers a manager's discarded trial 24 hours after its `SELF_DISCARD` suspension with no warnings (selects eligible subscriptions by keyset, one transaction per subscription, then creates the job under B-R1); the scheduler job (`ikaro-cron-billing-tenant-purge`, `0 4 * * *` UTC) runs in staging and is paused in production with the six M26 jobs until M26-S39 (every participant has shipped); the route only publishes the trigger and the handler runs the sweep; there is no rollout flag, so a manual call runs it at once *(built, M27-S23)* | UC-132 |

### Non-production endpoints (UC-138)

`POST /internal/dev/clock/advance` (`{ days?, hours? }` advances the injectable `IClock` for Billing decisions and answers `{ offsetMs, instanceId }`; both are non-negative integers, `days` ≤ 36 500 and `hours` ≤ 876 000, and they must add up to more than zero; the whole offset is capped at 100 years, so an advance past the cap is refused rather than clamped; every rejection is `400 GENERIC_VALUE_OUT_OF_RANGE`), `POST /internal/dev/clock/reset` (offset back to zero, called by the E2E `clockTest` fixture before and after every clock-moving test), `GET /internal/dev/clock` (`{ offsetMs, instanceId }`: the clock offset is held in the process, so a different `instanceId` between calls reveals a multi-instance deployment), and, *(M26-S13)*, `POST /internal/dev/billing/provider/simulate` (no backend `seed` route: per-state recipes combine the routes below with provisioning and the cron publishers, in the E2E helper `billing-seed.ts` (M26-S35) and `docs/RUNBOOKS.md` § Billing). `simulate` queues the event on the fake and delivers each payload in-process to `ProviderWebhookProcessor` (the webhook use case's own service) (the BFF token check and the exact-`200` contract belong to the webhook route's own tests); a charge the fake does not know (a restarted or second instance) or an event that does not apply is `409`. The routes sit behind `InternalApiGuard` + `PlatformAdminGuard` and are registered **only when `APP_ENV` is `local` or `staging`** (`404` in every other environment, production included); `simulate` works only for a subscription whose `merchant_profile_key` is a `*_FAKE` key. A request needs both `X-Internal-Key` and `X-Platform-Admin-Key`; either alone is `401`.

*Shape of the simulate route (M26-S13). The success body is `{ tenantId, chargeId, providerChargeId, event, delivery, outcomes[] }`, one `outcome` per payload delivered (the webhook use case's result, or `PROVIDER_ERROR` when `failure` made its re-read fail: the event then stays unapplied for the reconcile job). `delivery` defaults to `NORMAL`; both ids, an unknown key or an unknown value is `400`. A webhook already queued on the fake (for example a `PAYMENT_CREATED`) is delivered first and unmodified, so `delivery` applies to the simulated event only:*

```
POST /internal/dev/billing/provider/simulate
Body: { "tenantId" | "chargeId": "…",
        "event": "PAID_PIX" | "PAID_BOLETO" | "PAID_CARD" | "OVERDUE" | "REFUND_FULL" | "REFUND_PARTIAL"
               | "CHARGEBACK_OPENED" | "CHARGEBACK_LOST",
        "delivery": "NORMAL" | "DUPLICATE" | "DELAYED" | "OUT_OF_ORDER",
        "failure"?: "PROVIDER_5XX" | "LINK_EXPIRED" | "INVALID_LOCATION" }
```

*Access-cache eviction (M27-S21).* `POST /internal/dev/billing/tenants/{tenantId}/evict-access` drops that tenant's cached subscription (the answer behind the tenant-access read, up to 300 s for an operational one) and answers `200 { tenantId }`. It exists for E2E tooling that edits the subscription rows with SQL, which no `save()` sees, while a consumer of `TenantProvisioned` may already have read and cached the full plan. Same two operator keys and the same registration as `simulate` (`local` and `staging` only, `404` in production); a tenant id that is not a UUID is `400`; a tenant with nothing cached is still `200`.

### Provider port (Ikaro's terms)

`BillingProviderPort` is defined in Ikaro's terms and never leaks a provider type beyond the adapter. Adapters: `AsaasBillingProvider` (BRL), `StripeBillingProvider` (USD, M28) and the non-production `FakeBillingProvider`; one contract suite runs against the fake on every PR and against the Asaas sandbox weekly (Stripe test mode joins in M28). The merchant-profile-key rule is enforced on lookup in the registry and never at startup: `docs/ENGINEERING_RULES_INFRA.md` § Billing configuration (partly built). Built: the port, the fakes, the registry and the contract suite (M25-S14) and the Asaas adapter (M26); the Stripe adapter is M28 and not built.

```ts
interface BillingProviderPort {
  // identity: { accountId, name, email, taxId, taxIdType, countryCode, address: { street, number, complement?, neighborhood?, city, state, postalCode } | null }. knownProviderCustomerId is the id the billing account already stores (null on the first creation): the adapter updates that customer by id and never looks one up, so two charges created at once cannot make two customers. Without it the Asaas adapter finds the tenant's customer by its externalReference (the oldest one, then the lowest id) and, on a first creation, re-lists after the create and keeps the oldest.
  ensureCustomer(tenantId, identity, knownProviderCustomerId: string | null): Promise<{ providerCustomerId: string }>;   // Asaas: name + cpfCnpj (Asaas enforces cpfCnpj when the charge is created, not the customer: docs/ASAAS_PROVIDER.md § 1), notificationDisabled=true; Stripe (M28): name, a required email, the address and an optional tax id on the customer, no tax location (`docs/STRIPE_PROVIDER.md` § 1)
  // Asaas: billingType UNDEFINED, our charge id as externalReference (Asaas allows at most 100 characters, docs/ASAAS_PROVIDER.md § 1). externalReference is also the retry key: createCharge with the same value returns the charge already created (the Asaas adapter sends it as the Idempotency-Key header and looks the charge up on the 409). Stripe (M28): one finalized USD invoice (`send_invoice`, `currency` set, card only, `automatic_tax` off because Stripe Tax is unavailable to Ikaro's Brazilian account, `docs/STRIPE_PROVIDER.md` § 1), so `tax` is always empty. Each Stripe request carries its own idempotency key (our charge id and the step: a key reused with different parameters answers 400), the invoice is finalized with `auto_advance=false` (Ikaro delivers the link; `/send` is never called), and `taxBehavior`, `customerLocation` and `returnUrl` are ignored in M28 (no tax, no hosted-page return).
  createCharge(input: { merchantProfileKey, providerCustomerId, dueDate, lines, currency, taxBehavior, customerLocation, description, externalReference, returnUrl }):
    Promise<{ providerChargeId, paymentUrl, expiresAt: Date | null, totalMinor, tax: { totalTaxMinor, lines, providerCalculationId? } }>;   // expiresAt is null when the provider documents no expiry (Asaas: the hosted invoice URL does not expire, docs/ASAAS_PROVIDER.md § 2.2); tax is empty while every price is tax-inclusive (BR); the Stripe adapter returns it empty in M28 (taxless invoices) and a later US tax story fills it
  regeneratePaymentLink(providerChargeId): Promise<{ paymentUrl, expiresAt: Date | null }>;   // Asaas has no regenerate call: the stable invoice URL is read again; Stripe re-reads the invoice and returns its current `hosted_invoice_url` with `expiresAt: null` (the URL differs on every read and earlier values keep working, `docs/STRIPE_PROVIDER.md` § 1 (item 16))
  cancelCharge(providerChargeId): Promise<void>;
  startAutoBilling(providerCustomerId, mode): Promise<{ authorizationUrl }>;   // slice F: Pix Automático / hosted recurring card checkout
  revokeAutoBilling(providerCustomerId): Promise<void>;
  fetchChargeStatus(providerChargeId): Promise<NormalizedChargeStatus>;
  findChargeByReference(externalReference, providerCustomerId): Promise<NormalizedChargeStatus[]>;   // every provider charge whose `externalReference` is exactly our charge id, each with its status; empty when none (TD64: the invoice of a charge cancelled while its creation call was in flight). The reference is a label, not a key, so more than one match is possible. Asaas: `GET /v3/payments?externalReference=…` (`docs/ASAAS_PROVIDER.md` A23). Stripe: it lists the customer's invoices and filters on `metadata.chargeId` (the search endpoint is eventually consistent, `docs/STRIPE_PROVIDER.md` § 1 (item 11)), so the port takes the provider customer id as a **lookup hint** (M28-S02): Asaas and the fakes ignore it and match on the reference alone (the reference is our charge id, unique across tenants, so isolation is by id), and its only production caller, the ambiguous-creation resolver, reads the account's stored `providerCustomerId` and, when none is stored (`createCharge` never ran), takes its "nothing found" path without calling the adapter.
  findChargeByPayment(providerPaymentId): Promise<{ providerChargeId, chargeReference: string | null, providerCustomerId: string | null } | null>;   // M28-S02: resolves the provider payment a refund or dispute event names (a Stripe PaymentIntent) to our charge, or null when the provider holds none; a provider whose events name the charge itself (Asaas) answers `ProviderNotSupportedError('Asaas payment lookup')`. The fakes implement it for the USD flavour only. The processor that uses it is M28-S06's; until then it answers `UNKNOWN_TARGET` for the event, logs `billing_webhook_unresolved_event` and writes no inbox row
  // Provider health (UC-140): the account-health read and the webhook-queue re-enable.
  readAccountHealth(merchantProfileKey): Promise<{ webhookStatus: 'OK' | 'PAUSED' | 'UNKNOWN', queuePaused: boolean }>;
  reenableWebhookQueue(merchantProfileKey): Promise<void>;   // Asaas: PUT /v3/webhooks/{id} {interrupted: false} is the documented reactivation (docs/ASAAS_PROVIDER.md § 4, launch gate G3). The health job raises the alert when the queue is PAUSED and closes it only after a webhook delivery succeeds after the call, never because the flag was cleared
  // Inbound, local, no network, stateless: the same body always yields the same event and providerEventId (de-duplication is the M26 inbox's). It normalises only: the Asaas token check is the BFF's, both providers' authenticity checks are the BFF's (Asaas token, Stripe signature, M28). A body it cannot read throws InvalidProviderWebhookError.
  parseWebhook(rawBody, headers): NormalizedProviderEvent;
}
// cancelCharge throws the typed ChargeAlreadyPaidError when the provider refuses because the charge was just paid (not a new method); fetchChargeStatus returns NormalizedChargeStatus incl. receiptUrl (set when paid), `amountMinor` (what the provider charged: the webhook's amount is checked against it, M26-S04), `disputeOpen` (a dispute is open on a charge that is still `PAID`: never a reason to change access) and `externalReference` (our charge id as the provider stored it: the authoritative binding, checked before a payment is applied to a local charge that has no provider id yet, because the webhook's own copy of the reference is the caller's word)
// NormalizedProviderEvent.type (every event carries providerEventId and occurredAt; a charge event also providerChargeId, providerCustomerId, chargeReference = our charge id, amountMinor):
//   PaymentConfirmed (the first of the provider's CONFIRMED / RECEIVED, idempotent) | PaymentOverdue | PaymentCancelled | PaymentRefunded | PaymentPartiallyRefunded | PaymentDisputeOpened (a dispute opened, e.g. Asaas `PAYMENT_CHARGEBACK_REQUESTED`: logged, no access change) | PaymentChargeback (a dispute lost; the Asaas event that finalizes one is unobserved, `docs/ASAAS_PROVIDER.md` A11 / G5, so only the fake produces it until M26-S37)
//   | AutoBillingAuthorized | AutoBillingRevoked | Ignored (any event the normaliser does not handle)
//   | PaymentUnresolved { providerEventId, occurredAt, providerPaymentId, resolvesTo: 'PaymentRefunded' | 'PaymentPartiallyRefunded' | 'PaymentDisputeOpened' | 'PaymentChargeback', amountMinor, providerCustomerId: string | null } (M28-S02): a Stripe refund or dispute names a PaymentIntent, never our invoice, so it carries no `providerChargeId`; it is a separate variant that `ChargeEvent` excludes, and the processor resolves it through `findChargeByPayment` (M28-S06). Stripe's `charge.refunded` alone decides partial versus full (its cumulative `amount_refunded` and `refunded`); `refund.*` events are `Ignored`
```

`BillingProviderRegistry.resolve(merchantProfileKey)` returns the adapter of a subscription's key and is what every use case injects; the fakes serve `BRL_FAKE` (Asaas's shape) and `USD_FAKE` (Stripe's shape: one `FakeBillingProvider` class, a separate instance per flavour, M28-S02), and the Asaas adapter serves `BRL_ASAAS_SANDBOX` outside production and `BRL_ASAAS_LIVE` in it, only while `ASAAS_API_KEY` is set; every other key (the Stripe keys, an Asaas key whose secret is unset) throws `ProviderNotSupportedError` until its adapter exists. `tryResolve(merchantProfileKey)` is the same lookup for a caller that must skip rather than fail (every cron job and provider-reading service): it returns `null` for a key with no adapter, which the caller logs at `warn` as `billing_provider_not_supported: skipped` and passes over, so the message is acked and never retried. A request-path caller (a manager action such as the payment link) uses `resolve` and lets `ProviderNotSupportedError` out: `mapBillingError` answers it as `503 BILLING_PROVIDER_UNAVAILABLE` with a fixed message that does not name the key (M26-S15); an operation's own `ProviderRequestError` is mapped by that operation's use case, because what each failure reason means depends on the operation. A fake or sandbox key is rejected when `APP_ENV=production` and a live key anywhere else (`MerchantProfileKeyNotAllowedError`).

There is no separate tax port (a Stripe invoice with `automatic_tax` would return the breakdown when it finalizes, but M28 creates taxless invoices, `docs/STRIPE_PROVIDER.md` § 1) and no manual provider or manual mark-paid route.

### Billing errors

Billing codes are `BILLING_*`, signup codes `SIGNUP_*`; every code and where it originates is in `docs/ERROR_CATALOG.md` § Planned origins: `BILLING_*` and `SIGNUP_*`. The codes this section returns, built (in `packages/types`, M25): `BILLING_EXEMPT_PROTECTED` (`403`), `BILLING_GRACE_NOT_ALLOWED` and `BILLING_UNSUSPEND_NOT_ALLOWED` (`409`), `BILLING_CONCURRENT_MODIFICATION` (`409`, the retryable lost-race refusal, reachable from every operator write), `SIGNUP_TAX_ID_REQUIRED` and `SIGNUP_TAX_ID_INVALID`; since M26-S24 the signup routes also return `SIGNUP_TERMS_NOT_ACCEPTED`, `SIGNUP_COUNTRY_NOT_SUPPORTED`, `SIGNUP_SLUG_TAKEN` / `SIGNUP_SLUG_INVALID` / `SIGNUP_SLUG_RESERVED`, `SIGNUP_TRIAL_NOT_AVAILABLE`, `SIGNUP_TURNSTILE_FAILED` and `SIGNUP_RATE_LIMITED`, and `BILLING_NO_PRICE_FOR_COUNTRY` is built too (M26-S17). The operator price-change codes are built as well (M26-S38): `BILLING_PRICE_NOTICE_TOO_SHORT` (`422`, `params: { minNoticeDays }`), `BILLING_PRICE_UNCHANGED`, `BILLING_PRICE_CURRENCY_MISMATCH` and `BILLING_CYCLE_NOT_AVAILABLE` (all `422`: the operator price-change route rejects a price whose currency differs from the country's price list (UC-112 A1), and an annual cycle where it is not available (UC-112 A3); slice H also raises `BILLING_CYCLE_NOT_AVAILABLE` for an annual selection with no annual price, UC-144), `BILLING_PRICE_BATCH_CHANGED` and `BILLING_PRICE_ALREADY_EXISTS` (`409`). The manager-route codes (`BILLING_CHARGE_NOT_PAYABLE`, `BILLING_ADDRESS_REQUIRED`, `BILLING_CANCEL_NOT_ALLOWED`, `BILLING_REACTIVATE_NOT_ALLOWED`, `BILLING_PLAN_*`) are listed with their routes in `## Billing — Manager API` below.

---

## Billing — Manager API (BFF, role MANAGER)

> **PARTLY BUILT** (Billing milestone): the routes named here are live, and every other route in this section is planned, not yet built (the rows marked *Deferred* are later slices): `GET /v1/billing/summary` and `GET /v1/billing/charges` (M26-S14, live; the backend routes are `GET /billing/summary` and `GET /billing/charges`) and `GET /v1/billing/plan` and `POST /v1/billing/plan/preview` (M26-S17, live; the backend routes are `GET /billing/plan` and `POST /billing/plan/preview`) and `POST /v1/billing/charges/{chargeId}/payment-link` and `POST /v1/billing/charges/{chargeId}/payment-return` (M26-S15, live; the backend routes are `POST /billing/charges/:chargeId/payment-link` and `…/payment-return`) and `GET /v1/billing/identity` and `PUT /v1/billing/identity` (M26-S16, live; the backend routes are `GET /billing/identity` and `PUT /billing/identity`) and `PUT /v1/billing/plan` and `POST /v1/billing/plan/confirm` (M26-S19b, live; the backend routes are `PUT /billing/plan` and `POST /billing/plan/confirm`) and `POST /v1/billing/cancel` and `POST /v1/billing/reactivate` (M26-S20, live; the backend routes are `POST /billing/cancel` and `POST /billing/reactivate`) and `POST /v1/billing/discard` (M27-S16b, live; the backend route is `POST /billing/discard`). The routes behind the manager's "Assinatura" page (`/dashboard/billing`, UC-117–UC-119, UC-130, UC-133–UC-136; slices UC-135, UC-143–UC-145 are deferred). Conventions are those of `## Billing — Provider Webhooks and Internal API` above (integer minor units + ISO currency, ISO-8601 UTC dates, `due_date` as `YYYY-MM-DD`); list endpoints are **Pattern A** (`items` + `pagination {limit, offset, total, hasMore}`). The flows, alternative paths and events of each route are in the cited use case — this section holds the contract only.

- **Placement:** authenticated routes live in the billing slice's `billing.controller.ts`; response types and Zod schemas in sibling `billing.types.ts` / `billing.schemas.ts`; the BFF mappers (`billing.mapper.ts` and its siblings `billing-payment.mapper.ts` and `billing-identity.mapper.ts`) map backend values to response enums and numbers and build **no display strings** (the web translates the enums). Types shared with the web go in `@ikaro/types` (grep it first).
- **Auth and gating:** every route is `@Roles('MANAGER')` (staff and customers get `403`) and its **backend** route declares `@SuspensionAccess(MANAGER_BILLING)` (the BFF controller carries no annotation, M25-S33), so a manager of a `SUSPENDED` tenant can still reach it — these routes, `GET /v1/billing/access`, `GET /v1/tenants/settings` (read-only, the read the dashboard shell makes so the billing page renders, M26-S27), logout and the tenant-switch endpoints are what a suspended manager's billing page uses; the session reads (`GET /v1/staff/me`, `GET /auth/session`, `GET /auth/staff-tenants`) and, for the platform owner, the `/v1/billing/operator/*` routes stay reachable too (the full list per route is in § Billing — Access Resolution and Suspended-State Effects). `GET /v1/billing/access` is the exception to the manager-only rule: its backend route is declared `@SuspensionAccess(ANY_AUTHENTICATED)` (reachable while suspended, by any authenticated role) together with `@NoFeatureGate()`, which skips the **entitlement** check only (no feature owns the route) and never waives the suspension policy (`docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement — the declarative choke points, item 1). The suspension guard is the backend's global `TenantAccessGuard` (placement and the guard-not-interceptor rule: `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement — the declarative choke points, item 1). Tenant scope comes from the JWT; the BFF forwards `X-Actor-ID` / `X-Actor-Type` / `X-Actor-Role` and the backend reads `RequestContext`.

| Method / path | Purpose | UC |
|---|---|---|
| `GET /v1/billing/summary` | Status, dates, active features, total, open charge, auto-billing, cancel state (shape below) | UC-117 |
| `GET /v1/billing/charges?limit=&offset=` | Paginated charge history (Pattern A, newest first) | UC-117 |
| `GET /v1/billing/identity` · `PUT /v1/billing/identity` | Read / save the billing identity; every `PUT` field is optional | UC-118 |
| `POST /v1/billing/charges/{chargeId}/payment-link` | (Re)generate the hosted payment URL → `200 { status, paymentUrl, expiresAt }`: for a payable charge `status` is `PENDING` or `OVERDUE` and the URL is set (the expiry is set when the provider documents one, `null` for Asaas); for an already-paid charge it is `200 { status: "PAID", paymentUrl: null, expiresAt: null }` and the page refreshes to the paid state (UC-119 A4); a stored link with a null or future expiry is returned as is with no provider call. Errors: `409 BILLING_CHARGE_NOT_PAYABLE` (not payable = `CANCELED`, `REFUNDED`, `CHARGEBACK`; `FAILED` is reserved for M29 and is payable, a fresh link on it would start a new provider attempt), `503 BILLING_PROVIDER_UNAVAILABLE` when the provider cannot issue a link, has no adapter for the merchant key, or the charge has no provider id yet and its account is billable (retryable; the creation retry makes the charge), `422 BILLING_ADDRESS_REQUIRED` for a sweep-created recovery charge still held for a missing billing identity or address (it has no link to give; the page sends the manager to "Dados de cobrança"), `404 BILLING_CHARGE_NOT_FOUND` for a charge id the tenant does not own, `409 BILLING_PURGE_IN_PROGRESS` while a purge is requested (`409 BILLING_REACTIVATE_NOT_ALLOWED` once it has completed) | UC-119 |
| `POST /v1/billing/charges/{chargeId}/payment-return` | The web calls it when the manager returns from the hosted page: sets `payment_return_seen_at` (once, idempotent) and triggers an on-demand single-charge refresh from the provider → `200 { status, paymentConfirmationPending }`; it **never fails because the provider is unreachable or has no adapter yet** (the page keeps polling the summary); a charge that is not open (paid, cancelled, refunded) records nothing and answers its current status with `paymentConfirmationPending: false`; `404 BILLING_CHARGE_NOT_FOUND` for a charge id the tenant does not own | UC-119, UC-116 |
| `GET /v1/billing/plan` | Catalog, current and next-paid-period selection, tiers, dependencies and effective dates | UC-136 |
| `POST /v1/billing/plan/preview` | Preview the proposed next-paid-period selection and total | UC-136 |
| `PUT /v1/billing/plan` | Schedule the next paid-period selection `{ items: [{ featureKey, tier }] }`; during the trial it also sets `plan_confirmed_at`; while `SUSPENDED` for `NON_PAYMENT` / `PAYMENT_REVERSED` / `CANCELED` the selection replaces the plan outright (it is what the reactivation grants) and an open recovery charge is cancelled and re-issued at the new amount (UC-136 A14); an `OPERATOR` suspension, `PAST_DUE` and a scheduled cancel are rejected. Rejections: `BILLING_FEATURE_DEPENDENCY_UNMET`, `BILLING_FEATURE_HAS_DEPENDENTS`, `BILLING_FEATURE_IN_USE`, `BILLING_PLAN_EMPTY`, `BILLING_PLAN_CHANGE_NOT_ALLOWED`, `BILLING_NO_PRICE_FOR_COUNTRY`, `BILLING_ADDRESS_REQUIRED` (built, M26-S19b: `409` for `BILLING_FEATURE_IN_USE`, `BILLING_PLAN_CHANGE_NOT_ALLOWED`; `422` for the rest) | UC-136 |
| `POST /v1/billing/plan/confirm` | Trial only: confirm the current first paid selection unchanged → `200 { planConfirmedAt }`; triggers first-invoice issuing when within the 10-day lead; `409 BILLING_PLAN_ALREADY_CONFIRMED`; `409 BILLING_PLAN_CHANGE_NOT_ALLOWED` on a subscription that is not `TRIALING`; `422 BILLING_ADDRESS_REQUIRED` while the billing identity is not billable (the same rule as the save) | UC-136 |
| `POST /v1/billing/cancel` | Cancel (scheduled or immediate by status) → `200 { cancelAt }` or `200 { status: "SUSPENDED", cancelAt: null }`; `409 BILLING_ALREADY_CANCELLING`; `409 BILLING_CANCEL_NOT_ALLOWED` for a `SUSPENDED` or `exempt` subscription (nothing to cancel). *(Built, M26-S20: `cancelAt` is an ISO-8601 UTC instant, the later of `current_period_end` and the latest paid `PERIOD` charge's end; the immediate answer is used for `PAST_DUE`, an unpaid trial and a subscription whose paid period already ended. No body.)* | UC-133 |
| `POST /v1/billing/reactivate` | Undo a scheduled cancel, or cancel the stale open charge and issue the one-month recovery charge → `200 { cancelAt: null, openCharge: { …, kind: "RECOVERY" } \| null }`; it never returns a URL (the web then calls `payment-link`). Errors: `BILLING_PROVIDER_UNAVAILABLE` (recovery charge creation failed, retryable), `BILLING_ADDRESS_REQUIRED` (reused: the recovery charge needs the billing address too), `409 BILLING_REACTIVATE_NOT_ALLOWED` (an `OPERATOR` suspension, which only the operator lifts; a subscription that is neither cancelling nor `SUSPENDED`; a scheduled cancel whose `cancelAt` has already passed, until the status sweep suspends it and the recovery path opens, UC-134 A7), `409 BILLING_PURGE_IN_PROGRESS` while a purge job is in flight or `FAILED` (M27, `purge_requested_at` set; the same refusal applies to unsuspend and payment-link creation), and `BILLING_REACTIVATE_NOT_ALLOWED` after the purge (M27). *(Built, M26-S20: no body; `openCharge` is the full open-charge object of the summary, `kind: "RECOVERY"`, or `null` for an undone scheduled cancel and for an old charge that turned out to be the payment; a creation another creator holds (a second click, the creation retry) answers the charge with `hasPaymentLink: false` and `payment-link` then answers the retryable `503` until it is created; `422 BILLING_ADDRESS_REQUIRED` also covers a recovery charge the sweep held for the missing identity.)* | UC-134 |
| `POST /v1/billing/discard` | *(M27-S16b, built)* Only non-exempt TRIALING or SUSPENDED for NON_PAYMENT or CANCELED, never paid, under B-R1. Self-service discard `{ confirmSlug }` → `200 { purgeAt }`. The discard is a **suspension**, not a purge request: a `TRIALING` tenant becomes `SUSPENDED` with the new reason `SELF_DISCARD`, and an already-suspended never-paid tenant keeps its `suspended_at` and only changes reason; `purgeAt = suspended_at + 24 h` is the earliest instant the daily sweep requests the purge (reason `SELF_SERVICE_DISCARD`, no warning e-mails); `409 BILLING_DISCARD_NOT_ALLOWED` when a charge was ever paid, the subscription is exempt or operator-suspended; `409 BILLING_PURGE_IN_PROGRESS` when a purge was already requested. A second discard of an already-discarded tenant is idempotent: `200` with the same `purgeAt`, nothing written. No suspension e-mail and no `TenantUnavailable` booking notice go out for this reason; undoing a discard inside the 24 hours is the ordinary reactivation and payment (UC-134, a recovery charge). A previously denied manager gets `403 BILLING_TENANT_SUSPENDED`; `400 BILLING_SLUG_CONFIRMATION_MISMATCH` when `confirmSlug` does not match the tenant's slug, checked before any lock (the same status as the operator delete). Assigned the manager-billing suspension policy (`@SuspensionAccess(MANAGER_BILLING)`), which keeps it reachable while suspended | UC-141 |
| `POST /v1/billing/auto-billing` | **Deferred.** Start a provider-hosted authorization `{ mode: "PIX_AUTOMATICO" \| "CARD_RECURRING" }` → `200 { authorizationUrl }` (the field is `mode`, never `method`; `CARD_RECURRING` is slice F2) | UC-135, UC-143 |
| `DELETE /v1/billing/auto-billing` | **Deferred.** Revoke automatic charging | UC-135, UC-143 |
| `PUT /v1/billing/plan`, `POST /plan/preview`, `POST /plan/confirm` *(slice H)* | Accept an optional `cycle: "MONTHLY" \| "ANNUAL"` (default: the subscription's current cycle); the preview returns the total and the monthly equivalent; `GET /plan` returns both cycles' prices per feature and `nextCycle` / `nextCycleFrom`; `BILLING_CYCLE_NOT_AVAILABLE` when a selected feature has no annual price | UC-144 |
| `POST /v1/billing/plan/addon` *(slice H)* | Annual subscribers: `{ featureKey, tier }` → `201 { chargeId, amountMinor, months }` (the web then calls `payment-link`); `409 BILLING_ADDON_NOT_ALLOWED` on a monthly subscription | UC-145 |

**Plan shapes** *(final for the two reads, M26-S17; M26-S19b defined the save response. Display strings are never in the response, the web translates enums)*: `GET /v1/billing/plan` → `{ provisioning: false, countryCode, currency, readOnly: null | { reason } (`reason` is `PAST_DUE`, `OPERATOR_SUSPENDED`, `CANCEL_SCHEDULED` or `EXEMPT`; an editable plan, a payment-based suspension included, is `null`, UC-136 A14), trial: { active, planConfirmed }, features: [{ featureKey, requires: [featureKey], tiers: [{ tier, unitPriceMinor | null, available, upcoming?: { amountMinor, effectiveFrom } }] }], current: [{ featureKey, tier, endsAt: date | null }] (the items active now; `endsAt` is set while a removal or tier change is pending; in a trial every entitled feature; while suspended for payment the plan that paying restores), scheduled: [{ featureKey, tier | null, startsAt: date }] | null (items that start later; `tier: null` is a removal; `null` when nothing is pending; in a trial the difference to the first paid selection, dated at the trial end), totalMinor (the going-forward selection priced at the next period start, so it equals a no-op preview's `newTotalMinor`) }`; a tenant with no subscription row yet answers `{ provisioning: true }` (a union on `provisioning`, as `GET /summary`). A tier is `available: false` when it has no selectable price in force for the country; an unchanged item the tenant already holds is still priced at its version in force (a hidden price still renews). `POST /v1/billing/plan/preview` `{ items: [{ featureKey, tier }] }` (`featureKey`s unique, tier sold for its feature, else `400`) → `{ changes: [{ featureKey, kind: ADD | REMOVE | TIER_CHANGE, fromTier | null, toTier | null, effectiveFrom: date | null }] (`kind` is the built aggregate's `SelectionChangeKind`, verbatim), newTotalMinor, effectiveFrom: date | null, deferredBecauseNextInvoicePaid }` (while `SUSPENDED` for a payment reason every `effectiveFrom` is `null`, meaning "at the reactivation payment", and `newTotalMinor` is the one-month recovery charge, UC-136 A14; for an `exempt` subscription `effectiveFrom` is `null` and the total is `0`; with the next period's invoice already paid every date moves to the following period and `deferredBecauseNextInvoicePaid` is `true`, UC-136 A7). The preview runs in the read-only states too (reported, not enforced) and is a pure function of the aggregate: the BOOKING-removal guard is checked only at save. It answers `422` with `BILLING_FEATURE_DEPENDENCY_UNMET`, `BILLING_FEATURE_HAS_DEPENDENTS`, `BILLING_PLAN_EMPTY` or `BILLING_NO_PRICE_FOR_COUNTRY` (an ADD or TIER_CHANGE onto a tier with no selectable price in force), and `404` when the tenant has no subscription row. `PUT /v1/billing/plan` *(built, M26-S19b; the backend route is `PUT /billing/plan`)* → `200 { planConfirmedAt: ISO-8601 | null, effectiveFrom: date | null, deferredBecauseNextInvoicePaid, newTotalMinor, openCharge: { id, amountMinor, status, hasPaymentLink } | null }`. The body is the preview's (`PlanPreviewSchema`). It is the committed state **after** the provider steps: `effectiveFrom` is what a preview of the same selection answers (`null` while `SUSPENDED` for a payment reason), `openCharge` is the re-issued next-period invoice or, while suspended, the re-issued recovery charge (never a URL: `hasPaymentLink` says whether one exists), and a payment that landed while the old invoice was being cancelled gives `deferredBecauseNextInvoicePaid: true` with `effectiveFrom` the following period (UC-136 A12). Validation order: read-only states (`409 BILLING_PLAN_CHANGE_NOT_ALLOWED`) → dependency graph and empty plan (`422`) → billing identity (`422 BILLING_ADDRESS_REQUIRED`) → prices (`422 BILLING_NO_PRICE_FOR_COUNTRY`) → the BOOKING guard. `409 BILLING_FEATURE_IN_USE` carries `params: { effectiveFrom, bookings, recurringSchedules }` (scalars, for the message) and, beside it, `blockers: [{ category: 'BOOKING' | 'RECURRING_SCHEDULE', id, date }]` (at most 10, bookings first; `params` cannot hold a list). `POST /v1/billing/plan/confirm` *(built, M26-S19b)* → `200 { planConfirmedAt }`; `409 BILLING_PLAN_ALREADY_CONFIRMED`, `409 BILLING_PLAN_CHANGE_NOT_ALLOWED`, `422 BILLING_ADDRESS_REQUIRED`.

`GET /v1/billing/access` (any role) is in `## Billing — Access Resolution and Suspended-State Effects` below (UC-120).

**Summary response** (`GET /v1/billing/summary`):

A tenant with no subscription row yet (the provisioning window, or one the self-heal has not repaired; UC-117 A9) gets `200 { "provisioning": true }` and nothing else; the full summary below carries `"provisioning": false`. `GET /v1/billing/charges` answers an empty page for it.

```json
{
  "provisioning": false,
  "status": "ACTIVE",
  "exempt": false,
  "suspensionReason": null,
  "currency": "BRL", "countryCode": "BR", "timezone": "America/Sao_Paulo",
  "cycle": "MONTHLY",
  "nextCycle": null, "nextCycleFrom": null,
  "trialEndsAt": null, "nextDueDate": "2026-11-20", "pastDueSince": null,
  "suspendsAt": null, "cancelAt": null, "purgeAt": null,
  "suspendedAt": null, "hasEverPaid": true, "nextInvoiceIssuesAt": null,
  "canCancel": true, "cancelEffectiveAt": "2026-11-20T02:59:59.999Z",
  "planConfirmationRequired": false, "planConfirmationFallbackAt": null,
  "canDiscard": false, "firstChargePaid": false, "addressRequired": false,
  "items": [ { "featureKey": "HOTSITE", "tier": "STANDARD", "unitPriceMinor": 4900 } ],
  "totalMinor": 8800,
  "openCharge": { "id": "…", "kind": "PERIOD", "dueDate": "2026-11-20", "subtotalMinor": 8800, "taxMinor": 0, "amountMinor": 8800, "status": "PENDING", "hasPaymentLink": true, "paymentLinkExpiresAt": "…" },
  "autoBilling": { "mode": "NONE", "status": "INACTIVE", "label": null },
  "paymentConfirmationPending": false,
  "upcomingPriceChanges": [ { "featureKey": "CHATBOT", "tier": "PLUS", "currentAmountMinor": 7900, "newAmountMinor": 8900, "effectiveFrom": "2026-12-10" } ]
}
```

- `status`: `TRIALING` | `ACTIVE` | `PAST_DUE` | `SUSPENDED`; `suspensionReason` is `NON_PAYMENT` | `CANCELED` | `PAYMENT_REVERSED` | `OPERATOR` | `SELF_DISCARD` (the list is `BILLING_SUSPENSION_REASONS` in `@ikaro/types`) only while `SUSPENDED`. `exempt: true` means no charges ever (the page shows "Conta isenta de cobrança" and no actions).
- `timezone` is the subscription's snapshot timezone: instants are formatted in it, `YYYY-MM-DD` dates are calendar days (never parsed as UTC instants). `purgeAt` is the **earliest** possible clean-up date (the daily `cron-billing-tenant-purge` job acts on it; its scheduler job is paused in production until M26-S39).
- `cycle` is `MONTHLY` | `ANNUAL` (slice H; only `MONTHLY` exists today, and the `@ikaro/types` response types it so, with `nextCycle` / `nextCycleFrom` always `null`); totals and item prices are in that cycle. `nextCycle` / `nextCycleFrom` carry a scheduled switch.
- `suspendsAt` is set only for `PAST_DUE` (`coalesce(grace_until, past_due_since + 14 days)`); `purgeAt` only for `SUSPENDED` (the clean-up delay is in `docs/DOMAIN_MODEL.md` § Context 7, `has_ever_paid`). M27 projects the later of that nominal date and the seven-day warning mark plus seven days. Until the warning is marked the nominal date is only a lower bound. For a `SELF_DISCARD` suspension `purgeAt = suspended_at + 24 h` with no warning floor (UC-141, M27-S16b).
- `suspendedAt` is the instant the subscription was suspended (or cancelled, for reason `CANCELED`); it is set exactly when `purgeAt` is. `hasEverPaid` is the subscription's `has_ever_paid` (it survives an exemption cycle): the suspended pages say "pelo menos 180 dias" when it is true and "90" when it is false (a `SELF_DISCARD` suspension names the clean-up date alone, never a number of days); the cancel pages have no `purgeAt` and keep the generic sentence.
- `canCancel` is false for an exempt tenant, a `SUSPENDED` one and one with a cancel already scheduled (the refusals of `POST /v1/billing/cancel`), true otherwise. `cancelEffectiveAt` is when a cancel made now takes effect (the end of the last paid period, the date the POST then schedules for the same state); `null` means the cancel would be immediate while `canCancel` is true, and is always `null` when it is false (`cancelAt` is the date once scheduled). If a payment lands between the read and the click, the POST outcome is the authoritative one.
- `nextInvoiceIssuesAt` is the earliest day the issue job generates the next invoice (its due date minus the 10-day lead): a confirmed trial's first invoice, or an active tenant's `nextDueDate`. `null` while an invoice is open, when a cancel is scheduled, for an unconfirmed trial plan (its date is `planConfirmationFallbackAt`), for a trial whose first invoice is paid, for `PAST_DUE`, `SUSPENDED` and exempt, and once that day is today or past. The job runs once a day at 04:30 UTC, so the day is exact for UTC−3 and can be one day later for UTC−8.
- Formats: every `…At` instant (`trialEndsAt`, `pastDueSince`, `suspendsAt`, `cancelAt`, `purgeAt`, `suspendedAt`, `cancelEffectiveAt`) is an ISO-8601 UTC string the page formats in `timezone`; `nextDueDate`, `planConfirmationFallbackAt` and `nextInvoiceIssuesAt` are calendar days (`YYYY-MM-DD`).
- `planConfirmationRequired` is true while `TRIALING` and `plan_confirmed_at` is null; `planConfirmationFallbackAt` is the date the default plan is invoiced automatically (the trial end minus 3 days, fixed). The flag stays `true` after that automatic invoice is issued, until the manager confirms a plan (changing it cancels and re-issues the unpaid invoice, UC-136) or the trial ends (UC-113 A10). `canDiscard` is true for a never-paid, non-`exempt` `TRIALING` / `SUSPENDED` (`NON_PAYMENT` or `CANCELED`) tenant with no purge requested (UC-141); it is `false` for a tenant already discarded (`SELF_DISCARD`). It is a `boolean` in `packages/types/src/billing.dto.ts`, the BFF `billing.schemas.ts` and `billing-summary.helper.ts` (M27-S16b). `addressRequired` is true until the billing identity is complete, by the one rule every charge path holds on (`BillingAccount.hasBillableIdentity()`): the tax id the country requires, the full address and, where the country requires it, the billing email (`CountrySpec.billingEmail`: US yes, BR no), and for a tenant with no billing account at all; it is `false` for an `exempt` tenant (UC-118 A6, M28-S02). One BR effect: an operator-registered BR tenant that holds no tax id now sees the banner.
- `items` carry the current-period price for display only (items store no price). `totalMinor` is net of tax; a US tenant's total is also the subtotal, because M28 issues taxless USD invoices (`docs/STRIPE_PROVIDER.md` § 1; a later tax story would add the "+ imposto calculado na cobrança" label). `unitPriceMinor` and `totalMinor` are `null` when an item has no price version in force (a data gap that is logged and alerted, never a failure of the page): the web shows "preço indisponível" and the open charge still pays. `TRIALING` lists the plan invoiced first, priced on the first paid period's start date. `SUSPENDED` lists the plan that paying reactivates, priced today; the amount due is the open `RECOVERY` charge's `amountMinor`, which can differ if a price changed after that charge was issued. `exempt` returns `items: []`, `totalMinor: 0` and no open charge.
- `firstChargePaid` is true when the current trial's first `PERIOD` charge is `PAID` (not derived from `has_ever_paid`, which a re-trial after an exemption keeps); the cancel page uses it only for a trial with no `cancelEffectiveAt`, to choose the "nothing was charged" wording over the neutral one (UC-133 A3).
- `openCharge.hasPaymentLink` is true only when the charge has a hosted link that has not expired at the backend's clock; `paymentLinkExpiresAt` is returned for display. The response never carries the URL: `POST /v1/billing/charges/{chargeId}/payment-link` does.
- `openCharge.kind` is a charge kind (`PERIOD` or `RECOVERY` here; enum in `docs/DOMAIN_MODEL.md` § Context 7); while `SUSPENDED` it is the recovery charge (UC-134). `autoBilling.mode` and `status` are the subscription's auto-billing enums (`docs/DATABASE_SCHEMA.md` § Schema: `billing`); the label comes from the provider as data.
- `paymentConfirmationPending` is true while `payment_return_seen_at` is set and the charge is still open, until the paid webhook or reconcile lands (polling cadence: UC-117 A3).
- `upcomingPriceChanges` lists dated list-price changes announced to the tenant (amounts illustrative above).

**Charge history item** (`GET /v1/billing/charges`): `{ id, kind: "PERIOD" | "RECOVERY", periodStart | null, periodEnd | null, dueDate, subtotalMinor, taxMinor, amountMinor, currency, status: "PAID" | "PENDING" | "OVERDUE" | "FAILED" | "CANCELED" | "REFUNDED" | "CHARGEBACK", method, paidAt, receiptUrl | null, lines: [{ featureKey, tier, unitPriceMinor }], taxLines: [{ jurisdiction, taxType, rateBasisPoints, amountMinor }] }`. For BR `taxLines` is always `[]` and `taxMinor` is `0` (prices are tax-inclusive); for a US charge in M28 they are also `[]`, `taxMinor` is `0` and `amountMinor = subtotalMinor` (taxless invoices, `docs/STRIPE_PROVIDER.md` § 1); a later US tax story (slice E, deferred) fills the lines with the immutable provider tax snapshot of that charge only and sets `amountMinor = subtotalMinor + taxMinor`. A recovery charge has no period dates. `receiptUrl` is the provider's hosted receipt link on a paid charge. Formats: `periodStart`, `periodEnd` and `dueDate` are calendar days (`YYYY-MM-DD`, the `DATE` columns of `billing.charges`), never parsed as UTC instants; `paidAt` is an ISO-8601 UTC instant the page formats in the summary's `timezone`.

**Identity** (`GET` / `PUT /v1/billing/identity`, *live, M26-S16*): the answer of both is `{ provisioning: false, taxIdType: "CNPJ" | "CPF" | "EIN" | "OTHER" | null, taxId, legalName, billingEmail, address: { street, number, complement, neighborhood, city, state, zipCode } | null }`, the tax id **normalised** (no punctuation, upper case: the web formats it) and a field with no value `null`; a tenant with no billing account yet (the provisioning window, UC-117 A9) gets `200 { provisioning: true }` on the `GET`. **`PUT` body, every field optional** (one shared schema, `BillingIdentityUpdateSchema` in `@ikaro/validation`, checked by the BFF and again by the backend): `{ taxIdType?, taxId?, legalName?, billingEmail?, address?: { street?, number?, complement?, neighborhood?, city?, state?, zipCode? } }`. A field left out is untouched. `taxId: null` or `""` clears the id for a country where it is optional (US) and is `422 BILLING_IDENTITY_TAX_ID_INVALID` for one that requires it (BR: an id is replaced, never cleared; a tenant that never had one is not refused for asking). `legalName: null` / `""` and `billingEmail: null` / `""` clear to `null` (the billing email then falls back to the managers). `taxIdType` needs a `taxId` beside it (`400` otherwise) and declares the type to check (`CNPJ` / `CPF` / `EIN` / `OTHER`); without it the type is inferred (BR by shape, US `EIN`). A `taxId` takes letters and punctuation as typed (an alphanumeric CNPJ). `address` **merges** the sent sub-fields over the stored address and the merged whole is validated by the billing country's `AddressSpec`: it can never be cleared (`address: null` is `400`) and a half-typed address is never stored. Saving never calls the provider (the identity is synced to the provider customer at the next charge) and takes a row lock on the account (`docs/LOCK_CATALOG.md` B-I1). Errors: `422 BILLING_IDENTITY_TAX_ID_INVALID`, `422 BILLING_IDENTITY_EMAIL_INVALID`, `400` with the shared `Address` codes (`ADDRESS_FIELD_REQUIRED`, `ADDRESS_POSTAL_CODE_INVALID`, `ADDRESS_STATE_INVALID`, `ADDRESS_NEIGHBORHOOD_REQUIRED`) for the billing country's field rules, `400` for a body the schema refuses, and `503 BILLING_PROVISIONING` (retryable) on the `PUT` when the tenant has no billing account yet. Field labels, placeholders and validation come from the billing country's `CountrySpec` (`address` for the address fields, `taxId` for the tax id: its accepted types, per-type placeholders and requirement); the BR form reuses the CEP lookup (`useAddressLookup` / ViaCEP).

---

## Billing — Owner Operator API (BFF, MANAGER of the platform owner)

> **Built (M26-S42).** The routes behind the dashboard's "Somente Ikaro" section: the owner's manager suspends, reactivates, extends the grace of and exempts tenant accounts, and maintains the list prices, without the relay VM. *M27, slice G:* the same section also deletes a tenant (UC-147) and retries a failed purge (UC-149); an operator who wants a tenant gone suspends it first (UC-111). These routes run the same use cases as `scripts/billing-operator.sh` and the three `/internal/billing/feature-prices*` routes; only the way in differs.

- **Placement:** the BFF `billing-operator.controller.ts` (with `billing-operator.schemas.ts`) and the backend `billing-owner-operator.controller.ts` + `billing-operator-context.controller.ts`, all under `billing/operator`.
- **Who may call:** the BFF routes are `@Roles('MANAGER')`; the **backend** `PlatformOwnerGuard` decides whether the session's tenant is the platform owner (`PlatformSettingsModule` provides the owner policy). A manager of any other tenant gets `404` (the section is not revealed), STAFF and CUSTOMER `403`. The tenant is the session's and no route takes one for the actor; the audit actor is the staff UUID (`RequestContext.actorId`). The web never compares slugs: it reads `isPlatformOwner` from `GET /v1/billing/operator/context`, fails closed, and asks only for a MANAGER.
- **Tenant access:** the context route declares `@SuspensionAccess('MANAGER_BILLING')` and the other routes `@SuspensionAccess('ANY_AUTHENTICATED')` (the owner's section is not a feature a suspension may take away); none declares a Billing feature gate.

| Method / path | Purpose | UC |
|---|---|---|
| `GET /v1/billing/operator/context` | `{ isPlatformOwner }` for the session's tenant | all |
| `GET /v1/billing/operator/accounts?status=&tenantId=&limit=&offset=` | Paginated tenant accounts (Pattern A) with status, dates, exempt, last charge and open recovery; *(built, M27-S18)* each row also carries `purgeJob` (`null`, or the tenant's latest job: `{ id, status, reason, requestedAt, completedParticipants, totalParticipants, steps: { participant, completedAt }[], failedParticipant?, failureCode?, failureConstraint?, stalled, providerIncomplete }`; `failedParticipant`, `failureCode` and `failureConstraint` (the PostgreSQL constraint name, a schema identifier) come from the job's `last_error` (`[PARTICIPANT] CODE constraint`, never raw exception text or personal data); `stalled` is true for a `REQUESTED` or `IN_PROGRESS` job with no committed progress for an hour), added to this read and never a second endpoint; `tenantId` narrows the page to that one tenant and also returns it after a completed purge. Each row also carries the backend flags `providerCancellationPending`, `canDelete` and `deleteAvailableAt` (the instant the delete becomes available, `null` when the tenant is not suspended or the delete is otherwise unavailable). The ordinary list (no `tenantId`) excludes tenants whose latest job is `COMPLETED` before pagination and counts. The exact lookup of a completed tenant returns the ordinary item from the retained `subscriptions` row (kept by the purge: charges reference it), with `name` and `slug` `null` and `purgeJob.status = 'COMPLETED'`; there is no job-only item. A missing result never proves completion | UC-111, UC-137 |
| `POST /v1/billing/operator/accounts/{tenantId}/suspend` \| `/unsuspend` \| `/grace` | `{ reason }`; `grace` also `{ graceUntil }` (ISO-8601 UTC instant) | UC-111 |
| `PUT /v1/billing/operator/accounts/{tenantId}/exempt` | `{ reason, exempt }` | UC-137 |
| `POST /v1/billing/operator/accounts/{tenantId}/delete` *(built: the backend route in M27-S17, the BFF route in M27-S18; the screen in M27-S19)* | `{ reason, confirmSlug }` → `202 { purgeJobId, status: 'REQUESTED' }`. Under B-R1: the `TenantPurgeJob` (`OPERATOR_REQUEST`), `subscriptions.purge_requested_at`, the `DELETE_TENANT` audit row (actor = staff UUID, `payload.reason` fixed to `OPERATOR_REQUEST`, no input text) and `TenantPurgeRequested`. `400` when `confirmSlug` differs from the tenant's slug (`BILLING_SLUG_CONFIRMATION_MISMATCH`, checked before any lock) or `reason` is blank or over 500 characters (the reason is validated and never stored); `403 BILLING_PURGE_PROTECTED` (Ikaro's own tenant); `409 BILLING_PURGE_NOT_ALLOWED` (a tenant that is not `SUSPENDED` for at least 24 hours: active, `exempt`, a scheduled cancel only, or suspended for less than that; `params.availableAt`, an ISO 8601 UTC instant, is present only in that last case, so an active or `exempt` tenant gets the same code with no `params`); `409 BILLING_PURGE_IN_PROGRESS` (a job in flight or `FAILED`); `409 BILLING_CONCURRENT_MODIFICATION` | UC-147 |
| `POST /v1/billing/operator/accounts/{tenantId}/purge/retry` *(M27-S15 built the backend route `POST /billing/operator/accounts/:tenantId/purge/retry`, `ManagerRoleGuard` + `PlatformOwnerGuard`, answering `202 { purgeJobId, phase }`; the BFF route, M27-S18, forwards it and answers the backend's `202 { purgeJobId, phase }`)* | No body → `202`. Under the job row lock a `FAILED` job returns to `IN_PROGRESS` (a stalled one stays `IN_PROGRESS`; the save moves its `updated_at`, so the stall clears) and the pending phase is re-published (`TenantPurgeRequested`, or `TenantPurgeRootRequested` once eight steps are recorded). `409 BILLING_CONCURRENT_MODIFICATION` when the job is neither `FAILED` nor stalled, or another operator restarted it | UC-149 |
| `GET /v1/billing/operator/prices?countryCode=` | Every price of a country (offered or not) with its pending version | UC-112 |
| `PUT /v1/billing/operator/prices` | Create a price (`featureKey, countryCode, tier, cycle, amountMinor, currency, reason`), or hide one with `selectable: false` (+ `reason`) | UC-112 |
| `POST /v1/billing/operator/prices/adjust?dryRun=` | Percentage adjustment; the apply repeats the body with `expectedPreviewHash` | UC-112 |
| `POST /v1/billing/operator/prices/{featureKey}/{countryCode}/{tier}/versions?dryRun=` | One exact price on a date | UC-112 |

Errors are the typed ones of the internal routes (`BILLING_UNSUSPEND_NOT_ALLOWED`, `BILLING_PRICE_NOTICE_TOO_SHORT`, `BILLING_PRICE_BATCH_CHANGED`, ...), forwarded unchanged. Response shapes: `BillingOperator*` in `@ikaro/types`.

---

## Billing — Access Resolution and Suspended-State Effects

> **BUILT** (Billing milestone): `GET /v1/billing/access` is live (M25-S13) and the HTTP gate is built, in the backend only (M25-S16; the BFF gate was removed, M25-S33: the BFF carries no annotation and forwards the backend's typed `403` unchanged); the Platform (M25-S17), Booking (M25-S18a, M25-S18b), Loyalty, Customer and Staff (M25-S19) and cross-cutting (auth, internal, cron, Pub/Sub, health; M25-S20) backend routes carry their entitlement and suspension metadata, while the web effects below are built (the locked dashboard items and pages and the suspended-manager redirect, M25-S29; the hotsite "Página indisponível" page, M25-S30; the staff tenant list and notice, the customer "Empresa inativa" surfaces and the hotsite feature surfaces, M25-S31a and the feature-surface contract specs under `apps/web/shared/lib/billing/`). The read side of enforcement: how the web learns whether a tenant is operational and what a `SUSPENDED` tenant changes on routes that already exist (UC-120–UC-125). Unlike the manager routes above, these are not `MANAGER`-only. The mechanism (guard, decorators, event and cron gates) is in `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement — the declarative choke points; the access contract itself (fields, TTLs, fail-open) is in `docs/DOMAIN_MODEL.md` § Entry point: `TenantAccessPort`.

**`GET /v1/billing/access`** (any authenticated role; UC-120)

| Field | Meaning |
|---|---|
| `status` | the subscription status |
| `operational` | `status != SUSPENDED` |
| `features` | `[{ key, tier }]` — the entitled features |

The answer is reduced to what the caller's role may see (decided at M25-S13 discovery):

| Role | Response |
|---|---|
| `MANAGER` | `{ status, operational, features }` |
| `STAFF` | `{ operational, features }` (no `status`, so staff never learn the tenant is `PAST_DUE`) |
| `CUSTOMER` | `{ operational, features }`, where `features` is a list of plain keys, only those of `BOOKING` and `LOYALTY` (the features a customer's account has a surface for) that the tenant holds (amended M25-S31a; no tier, no other feature) |

No role ever receives the suspension reason or the internal `provisional` / `degraded` / `purging` markers (a purging tenant is answered as `SUSPENDED` with no reason, M27-S03), and the tenant comes from the JWT, never from a parameter. The BFF reads the backend route tenant-less (`BackendHttpService.getWithoutTenant`, no `X-Tenant-ID`): a tenant with a purge requested is denied under every policy, so a forwarded tenant header would have the backend guard refuse the lookup itself. It is read by the web layouts (routing by role while suspended, UC-121; `proxy.ts` cannot, because the JWT carries no tenant status), the dashboard (locked items, UC-125) and the customer account (the "Empresa inativa" badge). The route itself adds no cache: it returns the backend's answer (the backend port keeps its 300 s / 10 s cache, and the BFF has no cache at all since M25-S33). It **fails open** on a lookup error; the billing page's reads are never cached (UC-117). It carries no BFF annotation: the BFF makes no access decision, the backend guard is the only enforcement point, and the staleness bound is the backend cache alone (a suspension within 300 s, a reinstatement within 10 s).

**What `SUSPENDED` changes on existing routes** (UC-121, UC-122)

| Route | Change |
|---|---|
| `GET /v1/public/platform/manifest/{slug}` | `isPublished` becomes the **effective** value (the manager's flag `&&` operational). A suspended tenant keeps `branding` and otherwise returns the same minimal payload as today's `isPublished: false` — still `200`, never `404` (see "Tenant Hotsite Manifest" above). |
| `GET /v1/public/platform/published-hotsites` | Excludes tenants that are not operational (a suspended tenant). |
| `GET /auth/staff-tenants` *(built, M25-S26)* | Carries a per-tenant `operational: boolean`. A suspended tenant stays listed and is never filtered; `POST /auth/switch-staff-tenant` and the customer `POST /auth/switch-tenant` accept it. |
| Customer booking and loyalty reads | The customer reads the role-reduced `GET /v1/billing/access` (no separate flag) for the "Empresa inativa" badge and the read-only history, and the customer tenant list (`GET /customers/tenants`) carries a per-tenant `operational` field (*built, M25-S26*). The customer reduction of `GET /v1/billing/access` is exactly `{ operational, features }` with the customer-facing feature keys only, and no reason, tier or billing detail (`{ operational }` at M25-S13, `features` added at M25-S31a so the account hides a tab for a feature the tenant lacks, from the one answer it already reads). A failed read hides nothing. A `SUSPENDED` tenant entitles nothing, so its `features` is `[]` without any feature being missing: the web reads that list only while `operational` is `true`, and for a suspended tenant `operational` alone decides what the customer sees (UC-121), so its tabs stay. Behaviour per UC-121. |
| Booking routes (`/v1/bookings`, `/v1/services`, `/v1/resources`, `/v1/schedule/*`, `/v1/recurring-booking-schedules`, `/v1/availability-alerts`, `/v1/scheduling-exceptions` and the public service and availability routes) *(built, M25-S18a / S18b)* | Need the `BOOKING` feature (`BILLING_FEATURE_NOT_ENTITLED` without it). A suspended tenant is refused with `BILLING_TENANT_SUSPENDED` on all of them, the public routes included, except the customer's own booking list (`GET /v1/bookings`), the booking detail (`GET /v1/bookings/{id}`, read-only; changed in M25-S31a so the detail and the cancel page work as they do for an operational tenant) and the cancel of a future booking (`PATCH /v1/bookings/{id}/cancel`), reachable by the customer role only (UC-121). Every action on a booking (reschedule, submit-info, attachments) stays refused. |
| Loyalty, Customer and Staff routes (`/v1/loyalty/*`, `/v1/customers/*`, `/v1/staff/*`) *(built, M25-S19)* | Loyalty routes need `LOYALTY`; customer and staff routes need `HOTSITE`, the root feature (`BILLING_FEATURE_NOT_ENTITLED` without it). A suspended tenant is refused with `BILLING_TENANT_SUSPENDED` on all of them except: the customer's own loyalty balance, entries and redemptions (`GET /v1/loyalty/balance`, `/entries`, `/redemptions`, customer role only), which stay readable; the session reads `GET /v1/customers/me` and `GET /v1/staff/me`, and the tenant switch list `GET /v1/customers/tenants` (its backend reads `GET /customers/me/tenants` and `GET /loyalty/balances/own`, the latter needing no feature), which any authenticated caller keeps. For a customer with tenants the BFF also reads `GET /internal/tenants?ids=`, which stays reachable while suspended (M25-S20), so the switch list of a suspended tenant is complete; and, backend only, `GET /staff/me/status` (the BFF's active-staff check, staff and manager roles) and `GET /staff/me/tenants`. Redemption (`POST /v1/loyalty/redeem`) is refused. No staff or customer route returns the suspension reason; the notice reads `GET /v1/billing/access`. |
| Auth, internal, cron, Pub/Sub, outbox-relay and health routes *(built, M25-S20; BFF side simplified, M25-S33)* | No feature owns them (`@NoFeatureGate()` on the backend routes), and none is refused for a suspended tenant. The BFF's own `/auth/google`, `/auth/google/callback`, `/auth/logout`, `/auth/dev-login` and health routes call no gated backend route and carry no annotation (the BFF has no gate). The session, tenant-list and switch routes (`GET /auth/session`, `GET /auth/staff-tenants`, `POST /auth/switch-staff-tenant`, `POST /auth/switch-tenant`) keep answering because every backend route they call is `ANY_AUTHENTICATED` or `AUTH_TENANT_SWITCH`; every backend `/internal/*`, `/cron/*`, `/pubsub/*` and health route is `ANY_AUTHENTICATED` (the BFF forwards the caller's tenant and role together, and the machine routes carry no tenant). |
| `GET /internal/tenants/by-slug/{slug}` | Unchanged by design: it ignores suspension so login can always resolve the tenant. |
| Routes `RequestInterceptor` skips | `/internal/*`, `/cron/*`, `/pubsub/*` and `/health` bypass the interceptor (note below the table). |

*Notes on the table.* Tenant-less signup and registration routes live under `/internal/*` because those paths bypass `RequestInterceptor`. `StaffTenantOption` (`GET /auth/staff-tenants`) and `TenantOption` (`GET /customers/tenants`) carry the per-tenant `operational` flag (UC-121 A4, M25-S26); the BFF attaches it from the backend access answer and decides nothing itself.

**Typed denials.** A route refused for entitlement fails with `BILLING_FEATURE_NOT_ENTITLED`; one refused because the tenant is suspended fails with `BILLING_TENANT_SUSPENDED` (`docs/ERROR_CATALOG.md` § Planned origins: `BILLING_*` and `SIGNUP_*`). Both answer `403` (decided at M25-S16's discovery: the web branches on `code`, never on status), with the RFC 9457 body of every other error and no tenant identifier, subscription state or feature list in it.

---

## Billing — Public Signup API (BFF, no JWT)

> **PARTLY BUILT** (Billing milestone): `GET /v1/public/billing/prices` (M26-S23) and `GET /v1/public/signup/slug-availability` (M26-S22) are live, and so are `GET /v1/public/signup/session` and `POST /v1/public/signup/tenant` (M26-S24), and so is `POST /v1/public/signup/resend` (M26-S25). The unauthenticated routes behind the public trial pages `/ikaro-trial` (built, M26-S33; the web sends the final `POST /v1/public/signup/tenant` through the same-origin `/v1` gateway, which allows that one path 40 s instead of 8 s): prices, slug availability and self-service signup (UC-127, UC-128). All carry `@Public()`; the provider webhook routes, which are also public, are in `## Billing — Provider Webhooks and Internal API`. Money is integer minor units + ISO currency (convention in that section). Errors: `docs/ERROR_CATALOG.md` § Planned origins: `BILLING_*` and `SIGNUP_*`.

| Route | Purpose | UC |
|---|---|---|
| `GET /v1/public/billing/prices?country=BR` *(M26-S23, live)* | The selectable list prices for a country (cacheable) | UC-128 |
| `GET /v1/public/signup/slug-availability?slug=` *(M26-S22, live)* | `available \| taken \| reserved \| invalid` (throttled) | UC-128 |
| `GET /v1/public/signup/session` | The verified Google identity of the in-progress signup: `{ email, name, trialAvailable, existingTenantSlug?, termsVersion }` (`existingTenantSlug` is omitted when there is none; `termsVersion` is `CURRENT_TERMS_VERSION` (a code constant in `@ikaro/types`, not an environment variable: the version names the hosted text, so a bump and its text ship together), carried on the eligibility answer, the single source: the web renders the hosted text for that version and sends it back as `acceptedTermsVersion`). `401 AUTH_UNAUTHORIZED` without a valid signup cookie; never cached (`Cache-Control: no-store`). `trialAvailable` is `false` when an earlier self-signup tenant of that Google `sub` never paid (read-only, through `GET /internal/billing/registrations/eligibility`; the normalised tax id is checked only on the final `POST`); `existingTenantSlug` lets the error page offer sign-in guidance for that verified account (UC-127 A3); there is no deep link to the discard page, because the dashboard login has no return path (M27-S20). | UC-127 |
| `POST /v1/public/signup/tenant` | The BFF orchestrates, in this fixed order: Platform's `validate` (the slug and Turnstile, once), the Billing reservation (the country, the Terms version, the tax id and the trial rule, under lock B-A1) and Platform's signup provisioning with the `registrationId`; it releases the reservation only after a definitive refusal of the provisioning call. The signup cookie is replaced by the resend credential only on the `201`. Requires the signup cookie (`401` without it) | UC-127 |
| `POST /v1/public/signup/resend` *(M26-S25, live)* | Rate-limited (`429 SIGNUP_RATE_LIMITED`) resend of the first-manager invitation email from the account-created page; needs the resend credential cookie (one generic `401` without it) and returns `{ sent, ready }`; the BFF calls `POST /internal/staff/resend-first-manager-invitation` | UC-127 A10 |

```
GET /v1/public/billing/prices?country=BR
200 { "countryCode":"BR", "currency":"BRL", "taxBehavior":"INCLUSIVE",
      "items":[ { "featureKey":"HOTSITE", "tier":"STANDARD", "amountMinor":4900 },
                { "featureKey":"CHATBOT", "tier":"PLUS", "amountMinor":7900,
                  "upcoming": { "amountMinor":8900, "effectiveFrom":"2026-12-10" } } ] }
```

- `upcoming` is present only when a dated price change is scheduled; the amounts above are illustrative. `taxBehavior` comes from the country (BR `INCLUSIVE`; a tax-exclusive country such as the US reports net-of-tax prices, UC-117), not from a constant. A country outside `SIGNUP_SUPPORTED_COUNTRIES` (`['BR']` until M28), or a two-letter code the platform does not know, answers exactly `200 { "items": [] }` (no `countryCode`: the page narrows on it); a supported country always carries its envelope (`countryCode`, `currency`, `taxBehavior`), even when every price is hidden. A malformed `country` is `400 COUNTRY_CODE_FORMAT_INVALID`, a missing one `400`, and a lowercase one is accepted. A `200` carries `Cache-Control: public, max-age=300` (the query string is part of the cache key); an error never does, because the header is set only after the backend answered. Feature descriptions are translated copy in the web app, not API data. *(Slice H: `&cycle=ANNUAL`, default `MONTHLY`, makes each item carry the annual amount and `monthlyEquivalentMinor`.)*

```
GET /v1/public/signup/slug-availability?slug=lavacar-top
200 { "status":"available" } | { "status":"reserved" } | { "status":"taken" } | { "status":"invalid", "reason":"TOO_SHORT" }
# 200 is for the four verdicts only. A missing or non-string `slug` is 400 (ZodValidationPipe, shape only), a throttled IP is 429 AUTH_RATE_LIMITED (the shared throttler's code; `SIGNUP_RATE_LIMITED` belongs to the signup POST), and a backend failure propagates (for example 503) instead of a guessed verdict.
# `reason` is one of TOO_SHORT | TOO_LONG | INVALID_CHARACTERS | INVALID_HYPHEN. Rules: 3-30 characters of a-z0-9-, no leading or trailing hyphen, no uppercase (the client lowercases); a word on the reserved list (every top-level web route, platform words and impersonation words, plus PLATFORM_OWNER_TENANT_SLUG) answers `reserved`; `invalid` and `reserved` answer before any lookup, `taken` is read live. Each of the four verdicts is a 200 (never a 4xx), `Cache-Control: no-store`, 30 requests per minute per IP (best-effort, per instance), no Turnstile.
# Slug suggestions are client-generated (derived from the business name in the web form) and re-checked through this same route; the API returns no `suggestions` field.

POST /v1/public/signup/tenant
  Body: { "businessName", "slug", "countryCode":"BR",   // businessName: trimmed, 1–120 characters; turnstileToken required (a malformed body is 400)
            // BR only until M28 (Stripe / US); the page offers only the countries in `SIGNUP_SUPPORTED_COUNTRIES` (`['BR']`, a code constant owned by M26-S23; M28 extends it)
         
          "taxId":"12.345.678/0001-90",          // BR only until M28, CPF or CNPJ with valid check digits
          "acceptedTermsVersion":"2026-11", "turnstileToken":"…" }
  201 { "tenantSlug":"lavacar-top", "nextPath":"/ikaro-trial/account-created" }
  400 SIGNUP_TURNSTILE_FAILED
  401 AUTH_UNAUTHORIZED     (no signup session cookie)
  409 SIGNUP_SLUG_TAKEN | SIGNUP_TRIAL_NOT_AVAILABLE
  422 SIGNUP_SLUG_INVALID | SIGNUP_SLUG_RESERVED | SIGNUP_TAX_ID_REQUIRED | SIGNUP_TAX_ID_INVALID | SIGNUP_TERMS_NOT_ACCEPTED | SIGNUP_COUNTRY_NOT_SUPPORTED
  429 SIGNUP_RATE_LIMITED   (Retry-After)
```

- **Resend credential.** The `201` also sets a short-lived (30 minutes) signed cookie bound to `{ tenantId, email }`; `POST /signup/resend` requires it and reports `ready` (the first-manager row exists, so one-click sign-in works). It re-raises the invitation of a pending MANAGER with no Google account yet (Staff `ResendFirstManagerInvitationUseCase`), never touching name or role.
- **Email and name come from the signup session, never from the body.** The language derives from `countryCode`; there is no language field.
- **Signup session.** After Google sign-in the BFF issues a short-lived (30 minutes), httpOnly, signed cookie that carries only `{ email, name, googleSub }` (no tenant yet), built on `JwtService` / `OAuthStateService`. There is no existing "staff selection token" to reuse: `/select-staff-tenant` is a page and `switch-staff-tenant` re-issues the session JWT. The `201` clears the cookie and does **not** issue a tenant JWT; the browser goes to the account-created page, and the existing invitation / login email created from `TenantProvisioned` is the only dashboard-access handoff. The cookie reuses `JWT_SECRET` through the BFF `JwtService` with a distinct `typ`/`aud` claim and a distinct cookie name (the `OAuthStateService` precedent; no new signing secret); it is `Secure` outside local, `SameSite=Lax`, `Path=/`, and uses the `__Host-` prefix in production. The names are `signup_session` (and `__Host-signup_session` in production), mirroring `SESSION_COOKIE_NAME`; the resend credential is `signup_resend` (`__Host-signup_resend`). A token of one kind is never accepted as another (the session JWT and the OAuth state carry no `aud`, the two signup cookies each verify their own) and a signup cookie never authenticates (it has no `sub`, `tenantId` or `role`). The Google step is `GET /auth/google?type=signup`: the state carries no tenant slug and no `returnTo`, an unverified Google email redirects to `/ikaro-trial/account-unverified` and sets no cookie, otherwise the callback sets the cookie and redirects to `/ikaro-trial/signup`. `POST /auth/dev-signup-session` (`{ email, name, googleSub }`, gated like `dev-login` by `ENABLE_DEV_AUTH`, refused in production) sets the same cookie for Playwright.
- **Abuse protection.** Turnstile is verified **only** on the final `POST /signup/tenant`, and exactly once: the BFF's stateless `POST /internal/signup/validate` call (before the registration is reserved) consumes the token, and `POST /internal/signup/tenant` does not verify it again (the widget sits on the form step; the token is single-use and verified server-side through the backend `ITurnstileVerifierPort`, client IP forwarded like the lead form, BFF timeout 15 s); step 1 (before the Google redirect) has none. Throttles (decided at M26-S24 discovery: no daily counters, because a signup already needs a verified Google account, Turnstile and the trial rule): the signup `POST` 10 per minute per IP on the shared in-memory throttler (best-effort, per instance, skipped outside staging and production), answering `429 SIGNUP_RATE_LIMITED`; the shared guard now sets `Retry-After` on every 429; slug availability 30 per minute per IP with `Cache-Control: no-store` (`429 AUTH_RATE_LIMITED`); resend 10 per minute per IP on the same in-memory throttler (a plain burst limit, no per-tenant or daily counter; the 30-minute credential and the use case's pending-manager check bound the rest; decided at M26-S25 discovery). The hard limits are Turnstile + the per-Google lock (B-A1) + the per-tax-id rule. `WebOnlyGuard` has no per-route allowance: every route, `@Public()` or not, needs the web key, so these routes work when ikaro-web calls them server-side with no bypass; the Google step `GET /auth/google` is reached through the web gateway like every other `/auth/*` route and needs no bypass either. These routes are platform-level and carry no `X-Tenant-Slug` header. **Closing signup:** there is no server-side switch (decided at M26-S24 discovery): Ikaro turns signup off by disabling the `TRIAL_SIGNUP_CTA` module in its own hotsite configuration (UC-131), which removes the entry point (the module's contract and owner rule are built (M26-S26), and so are its component and editor panel (M26-S34): the owner switches it off from the module's Layout row). The routes themselves stay available to anyone holding a verified Google session.
- **Scope of this section.** (UC-127 A1's "field error with suggestions": the suggestions are generated by the web form, not returned by the API.) Statuses are the ones above; anything not listed (for example the public prices answer for a country outside `SIGNUP_SUPPORTED_COUNTRIES`, which is `200 { items: [] }`, never an error — `BILLING_NO_PRICE_FOR_COUNTRY` is raised by the Billing handler (UC-110 A2), not by that route) is decided at story discovery. The internal routes behind it (the registration reservation, the signup-only `POST /internal/signup/tenant`, and the effect on the operator `POST /internal/tenants`, UC-024) are in `## Billing — Provider Webhooks and Internal API`.

---

## Error Handling (RFC 9457)

All non-2xx responses follow the **Problem Details for HTTP APIs** standard. `type` is always the literal string `'about:blank'` — it is **not** a machine-readable identifier. `code` is the machine-readable identifier. See `docs/ERROR_CATALOG.md` for the full error reference and `docs/ENGINEERING_RULES_SHARED.md` § Exception handling & i18n pattern for the end-to-end pattern (code catalog, naming convention, frontend resolver).

Single-cause error:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "code": "BOOKING_PICKUP_ADDRESS_REQUIRED",
  "field": "pickupAddress",
  "detail": "pickupAddress is required when a pickup service is selected",
  "correlationId": "uuid-v7"
}
```

Batch validation failure (Zod pipes) — `violations[]` instead of top-level `code`/`field`:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "Validation failed",
  "violations": [
    { "field": "email", "code": "GENERIC_FORMAT_INVALID" },
    { "field": "zipCode", "code": "ADDRESS_FIELD_REQUIRED" }
  ],
  "correlationId": "uuid-v7"
}
```

| Field | Type | Description |
|-------|------|-------------|
| `type` | string | Always `'about:blank'` |
| `status` | integer | HTTP status code |
| `code` | string (optional) | Machine-readable error identifier, single-cause errors only — the only field a client branches on to select a message |
| `field` | string (optional) | Which request field is at fault, single-cause errors only — routing use (e.g. highlight a field), never message selection |
| `params` | object (optional) | Interpolation values for the resolved message template (e.g. `{ hours: 48 }`) |
| `violations` | array (optional) | Batch validation failures — `{ field, code, params? }[]`. Mutually exclusive with top-level `code`/`field` |
| `detail` | string | Backend-internal/debug text — never rendered to a user |
| `correlationId` | UUID | Trace ID for debugging |

| Code | Meaning | Usage |
|------|---------|-------|
| **400** | Bad Request | Validation errors (a malformed or missing field). A business-rule refusal is normally a `409` or `422`; a few field-level rules answer `400` (e.g. a too-short info message or rejection reason, `SIGNUP_TURNSTILE_FAILED`). |
| **401** | Unauthorized | Invalid/Expired JWT. |
| **403** | Forbidden | Tenant mismatch or insufficient role; a billing denial (`BILLING_TENANT_SUSPENDED`, `BILLING_FEATURE_NOT_ENTITLED`). |
| **404** | Not Found | Resource does not exist in the current tenant. |
| **409** | Conflict | Slot/state conflict (overlapping booking, a closed day or a time outside business hours, a booking already in a terminal state). A recurring-schedule conflict also carries a `conflicts` list. |
| **422** | Unprocessable Entity | Well-formed request a domain rule rejects (a cancel or reschedule window such as the 48h cancel rule, an invalid booking state transition, a required selection or intake answer). |
| **429** | Too Many Requests | Rate limit / per-session quota. |
| **503** | Service Unavailable | Transient. Always carries `Retry-After: 1`. Besides the billing codes (`BILLING_PROVIDER_UNAVAILABLE`, `BILLING_PROVISIONING`), two general origins: the backend aborted the request on a lock wait or a deadlock (`AUTH_TRANSACTION_CONTENTION`; nothing was written, so the client may retry), or the backend was unreachable or timed out (BFF-originated `BFF_UPSTREAM_UNAVAILABLE`; the backend may have committed a write first, so retry a write only if it is idempotent). |

Full status table and the `conflicts` extension: [ERROR_CATALOG.md](ERROR_CATALOG.md).

---

**Status:** Phase 2 - Technical Architecture (Full UC Coverage)  
**Next:** `HOTSITE_DYNAMIC_ARCHITECTURE.md`
