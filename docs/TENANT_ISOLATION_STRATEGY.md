# Tenant Isolation Strategy - Ikaro

> **When to load:** touching anything that must stay tenant-scoped: the staff and customer tenant model, data, communication and infrastructure isolation, or tenant timezone handling; settings keys are in `docs/TENANTS_SETTINGS_SCHEMA.md`, schema-level rules in `docs/DATABASE_SCHEMA.md`.
> **Tags:** tenancy, backend, database

## Overview

Ikaro is a **multi-tenant SaaS platform** designed for absolute data isolation and professional scalability. This document defines how we separate service businesses (tenants) at both the **Business Logic** level (User-Tenant Model) and the **Infrastructure** level (Data Isolation).

---

## 1. User-Tenant Model

We distinguish between two types of users to balance flexibility for customers and security for staff.

### **Customers: Multi-Tenant ✓**
- **Person:** `maria@email.com` can use multiple businesses.
- **Isolation:** Each company = separate `Customer` record + separate `Loyalty` record.
- **Login:** Every customer login starts from one tenant's hotsite, which supplies the tenant slug, so login always targets that tenant. The pre-login tenant chooser was removed in `M13-S14`; only the post-login switch below remains.
- **Switching:** Customers can switch between their tenants via the "Switch company" button ("Trocar empresa" in pt-BR).

### **Staff: Multi-Tenant ✓** (updated `M13-S13`/`M13-S22`)
- **Person:** `john@autowash.com` can work for multiple companies — same model as customers, not a single-tenant restriction.
- **Isolation:** Each company = separate `Staff` record. `UNIQUE(tenant_id, google_oauth_id)` (per-tenant, not global) is enforced at the database level, so the same Google account can hold an active `Staff` row at 2+ tenants.
- **Login:** John signs in from a specific tenant (the tenant slug travels in the OAuth state) and is directed straight to that tenant's dashboard. If he has active rows at 2+ tenants, `/select-staff-tenant` is a post-login switch (`GET /auth/staff-tenants`, `POST /auth/switch-staff-tenant`), not a login-time selection (no selection token exists).
- **Provisioning:** A staff row is always created `is_active=true` (never inactive) — "pending invite" is signaled by `google_oauth_id IS NULL`, not by `is_active`. See `CLAUDE.md` §2 invariant 6.

### **Staff multi-tenant lifecycle & actor forwarding**

How a staff session is created, kept tenant-bound and revoked (BFF: `apps/bff/src/features/auth/`, `apps/bff/src/shared/guards/`; backend: `apps/backend/src/shared/guards/`, `contexts/staff/`).

1. **Login is per tenant.** `/auth/google?type=staff&tenantSlug=<slug>` signs a state JWT carrying the login type and slug, mirrored by a nonce cookie (`OAuthStateService`). The callback (`handleStaffLogin`) resolves the slug to a tenant, then looks the staff row up by `(email, tenantId)` (`/internal/staff/by-email`). Outcomes: no row → `invite-not-found`; `is_active=false` → `staff-deactivated`; first login (the row's `google_oauth_id` differs from the Google `sub`) → `link-google` (`LinkGoogleAccountUseCase`: refuses an inactive row, an email that is not the invited one, a Google account already linked to another row of the same tenant, and a row already linked to a different Google account; the last two surface as `account-linked-elsewhere`). On success the BFF sets the httpOnly session cookie and redirects to `/dashboard`.
2. **Session JWT.** The claims are `sub` (the backend `staffId`), `tenantId`, `tenantSlug`, `tenantName`, `userName`, `role` (`STAFF` / `MANAGER`) and `locale` (`issueStaffToken`). The BFF `JwtStrategy` reads the cookie first (Bearer is only a fallback) and parses the payload against `CurrentUserPayloadSchema`. The cookie is `httpOnly`, `sameSite=lax`, valid 7 days (`JWT_COOKIE_OPTIONS`).
3. **Switching tenant (2+ active rows).** `GET /auth/staff-tenants` lists the caller's **active** rows across tenants (`/staff/me/tenants` finds every row with the same `google_oauth_id`; a suspended tenant stays listed, marked `operational: false`). `POST /auth/switch-staff-tenant` accepts only a `staffId` from that list that is still active (else `403 BFF_STAFF_NOT_REGISTERED_IN_TENANT`) and issues a fresh JWT for that tenant. Both are `STAFF`/`MANAGER` only; the web page is `/select-staff-tenant`.
4. **Deactivation and reactivation.** `Staff.deactivate()` / `activate()` refuse the actor acting on themselves (`StaffSelfDeactivationError` / `StaffSelfReactivationError`), and deactivating the tenant's last active manager is refused (`LastActiveManagerError`, checked inside the transaction). A deactivated row cannot log in (step 1), disappears from the switch list and cannot be switched into (step 3). Because the cookie outlives a deactivation, the BFF `ActiveStaffGuard` (global, registered after `JwtAuthGuard`, `TenantGuard` and `RolesGuard`) re-checks every non-public request from a non-`CUSTOMER` token with `GET /staff/me/status`: `isActive=false` → `403 STAFF_DEACTIVATED`; a backend `404` (stale token) → `401`; no response at all → `503 BFF_UPSTREAM_UNAVAILABLE` (fails closed). The status endpoint derives the target from the actor header, never from a URL parameter.
5. **Edge gate (`apps/web/proxy.ts`).** For `/dashboard/**` (except `/dashboard/login`) it verifies the cookie's HS256 signature and `exp` (`verifyStaffToken`, `jose`) and requires `role` `STAFF` or `MANAGER`, else redirects to `/dashboard/login`; the manager-only routes (`settings`, `team`, `hotsite`, `resources`, `scheduling-exceptions`, `billing`, `platform`; `MANAGER_ONLY_ROUTES` is the list) send a `STAFF` back to `/dashboard`. For `/<slug>/my-account/**` it requires a `CUSTOMER` token whose `tenantSlug` equals the slug in the path. This is a routing gate for the web shell; the BFF and backend checks below are the authorization boundary.
6. **Actor forwarding (BFF → backend).** `buildBackendHeaders` sends `X-Tenant-ID` from the JWT (never from the browser) and, when the JWT has a `sub`, `X-Actor-ID` (= `sub`), `X-Actor-Type` (`CUSTOMER` for role `CUSTOMER`, otherwise `STAFF`) and `X-Actor-Role`, plus `X-Correlation-ID`. A guest request has no `sub`, so no actor headers. The BFF `TenantGuard` rejects an `X-Tenant-Slug` header that differs from the JWT's `tenantSlug` (`403 AUTH_TENANT_MISMATCH`) and lets a request without that header through. The backend trusts `X-Actor-Role` because it is reachable only from the BFF (`ManagerRoleGuard`); `RequestInterceptor` copies the three actor headers into `RequestContext` (only when all three are present and valid).
7. **Backend suspension/entitlement gate.** `TenantAccessGuard` reads `x-tenant-id` and `x-actor-role` straight from the headers (Guards run before `RequestContext` exists). A request with **no** `x-tenant-id` (scheduler, Pub/Sub, outbox relay, health) is let through, and so is a request whose tenant-access lookup throws (logged as a warning) — it **fails open**; only a definite verdict yields `403 BILLING_FEATURE_NOT_ENTITLED` or `403 BILLING_TENANT_SUSPENDED`. Anything that must be enforced for a request with no tenant header needs its own check.
8. **Purged tenant (M27).** From the moment a purge is requested (`subscriptions.purge_requested_at`, never cleared) the tenant is denied under every policy, including to its staff and customers, with `403 BILLING_TENANT_SUSPENDED`, also after the tenant root is gone. The one BFF route that still answers for it is `GET /v1/billing/access` (`@AdmitTenantDenial()`, tenant-less backend read). Event consumers that write tenant data declare `skipWhenPurging`, which fails **closed** (nack) when the access state cannot be read; see `docs/BOUNDED_CONTEXTS.md` § Communication Patterns.

---

## 2. Data Isolation Strategy

Ikaro uses the **"Shared Database, Shared Schema"** pattern for simplicity and cost-effectiveness, but enforces isolation through strict software patterns.

### **Logical Isolation (tenant_id)**
- **Every Table:** Every single table in the database includes a `tenant_id` column, except the documented exemptions below (`shared.inbox`, which carries none; `platform.chatbot_provider_balance`, platform-operator data; `loyalty.balance_expiry_log`, keyed by `entry_id` alone; `loyalty.expiry_sweep_state`, the expiry sweep's single system-wide row; `platform.tenants`, which is the tenant itself; and the Billing cases below: `billing.feature_prices`, `billing.feature_price_versions` and `billing.provider_health` carry none, `billing.provider_events` has a `tenant_id` but its primary key is `(provider, event_id)`, and `billing.signup_registrations.tenant_id` is NULL until the registration completes).
- **Query Pattern:** Every query **MUST** include a `tenant_id` filter.
  ```sql
  -- CORRECT
  SELECT * FROM bookings WHERE tenant_id = 'company_a' AND id = '123';
  
  -- WRONG (Security Breach)
  SELECT * FROM bookings WHERE id = '123';
  ```

### **The "Tenant Context" Flow**
1. **Detection:** For an authenticated request, tenant identity comes exclusively from the JWT/session cookie (post-TD35 — see `docs/BFF_ARCHITECTURE.md` § Request Lifecycle). The BFF reads `tenantId` from `req.user` and forwards it to the backend as the `X-Tenant-ID` header — the browser never sends a tenant ID. A public (guest) request has no JWT: the BFF resolves the tenant from the slug in the path or in the `X-Tenant-Slug` header (`withPublicTenant`).
2. **Injection:** The `RequestInterceptor` injects this ID into the Request Context.
3. **Enforcement:** By convention, not automatically: every repository method takes `tenantId` and filters on it explicitly, and use cases always receive it from the request context. There is no shared base class, subscriber or row-level security that adds it for you, so a missing `WHERE tenant_id` is a defect that only review, the composite `(tenant_id, id)` FKs and the tenant-isolation tests catch.

### **Documented exemption: transport infrastructure (`shared.outbox` / `shared.inbox`)**

- `shared.outbox` and `shared.inbox` (TD24) are **not** tenant-first business tables — they are transport infrastructure, the same category as Pub/Sub itself, and their primary keys are `eventId` (`shared.outbox.id`) and `(eventId, consumerName)` (`shared.inbox`), not `tenant_id`-scoped.
- `shared.outbox` still carries a `tenant_id` column, but only for observability (logs/metrics/tracing) — never as a query filter, since the relay sweep and retention GC operate across all tenants' rows in one pass by design.
- `shared.inbox` carries no `tenant_id` at all — a consumer's dedup key is the event's own `eventId` plus its `consumerName`, which is already globally unique per event.
- **LGPD data inventory:** `shared.outbox.payload` persists the full event envelope — including customer names, emails, and phones for booking/customer events — in Postgres for `OUTBOX_RETENTION_DAYS` (default 14 days). This is not a new *class* of PII exposure (Pub/Sub already retains the same payload up to 7 days), but it is a new *store* and belongs in the data inventory alongside the tables above.

### **Documented exemption: platform-operator data (`platform.chatbot_provider_balance`)**

- `platform.chatbot_provider_balance` (M19) carries no `tenant_id` at all — its primary key is `provider` (e.g. `'openrouter'`), one row per LLM provider, platform-wide.
- This is a different exemption category from `shared.outbox`/`shared.inbox` above: it isn't transport infrastructure shared across contexts, it's a single Platform Context aggregate whose data genuinely isn't tenant business data — it's Ikaro's own prepaid balance with the LLM vendor, polled from the provider's account API (`GET /api/v1/credits`, UC-036) and read only by Platform Context's own use cases (`SendChatMessageUseCase`, `GetChatbotStatusUseCase`). No other bounded context ever reads or writes it.
- It stays in the `platform` schema — not a new bounded context — precisely because every consumer of this data is already a Platform Context use case; splitting it out would require a new cross-context Port+Adapter with no corresponding decoupling benefit, since there is no second context on the other side of that boundary.
- Not an audit table: upserted (never appended), no history kept — a periodically-refreshed live-status cache of the vendor's own balance, not a ledger. Exists specifically so `GET /public/platform/chatbot/status` (called on every widget mount, public and unauthenticated) never has to call the vendor's API live on that hot path.

### **Documented exemption: system-wide retention/expiry cron jobs (`loyalty.loyalty_entries`, `platform.chatbot_sessions`/`chatbot_messages`, `booking.resource_occupancy`, `platform.lead_form_submissions`)**

- A third, different category from both above: the tables themselves **are** ordinary tenant-scoped business data (loyalty point entries, real chatbot conversation content) — every business-facing read/write against them still filters by `tenant_id`, no exception. The exemption is narrow and applies only to a system-actor cron job's own bounded set of sweep queries — one or more queries, each finding or deleting rows past a time-based threshold, across every tenant, in one pass — by design, since the whole point of the job is a platform-wide sweep, not a per-tenant one.
- `SweepTenantPurgeUseCase` (M27, `RunTenantPurgeSweepJob`) is the same shape: it selects subscriptions eligible for a purge or a purge warning across all tenants and then acts per tenant with an explicit `tenantId`. The loyalty expiry and warning jobs skip purging tenants through `TenantAccessPort.listPurgingTenantIds()`.
- Precedent: `ILoyaltyEntryRepository.findUnprocessedDueBetween(from, to)` (the loyalty-expiry cron, UC-016) reads across all tenants with no `tenant_id` filter, then groups the results by `tenantId:customerId` in the job itself before writing any tenant-scoped decrement.
- `ChatbotRetentionPurgeJob` (UC-035, M19-S07) follows the same shape: `IChatbotMessageRepository.deleteOlderThan(cutoff)` and `IChatbotSessionRepository.deleteOrphanedStartedBefore(cutoff)` both delete across all tenants in one statement, matching UC-035's own acceptance criteria ("across all tenants in one pass").
- `ResourceOccupancyRetentionPurgeJob` (M22) calls `IResourceOccupancyRepository.deleteOlderThan(cutoff)` — one unscoped delete of `booking.resource_occupancy` rows well past their window, across every tenant, with no `tenant_id` predicate. `LeadFormRetentionPurgeJob` (UC-043) does the same for expired `platform.lead_form_submissions` (`deleteExpired`). Both are served by standalone indexes (see `docs/DATABASE_SCHEMA.md`).
- What makes this safe despite crossing tenant boundaries: (1) the actor is always "System (Cloud Scheduler)", never a request carrying tenant context that could leak into another tenant's data; (2) the operation is a pure time-based sweep (an age comparison), never a lookup keyed by any tenant-supplied identifier; (3) the job's own output (an entry, a session, a message) never crosses back into a response to any tenant or customer — it's deleted or aggregated, not returned. Contrast with a genuine violation: a query filtering by a caller-supplied `id` with no `tenant_id` check, which *would* leak cross-tenant data into a response.

### **Documented exemption: Billing platform-wide data and the webhook inbox (`billing.feature_prices`, `billing.feature_price_versions`, `billing.provider_health`, `billing.provider_events`)**

- Three Billing tables carry **no `tenant_id`**: `billing.feature_prices` and `billing.feature_price_versions` are Ikaro's own price list (one list per country, no per-tenant prices or negotiation), and `billing.provider_health` holds one row per merchant profile (webhook status, reconcile freshness, the suspension freeze). Same justification as `platform.chatbot_provider_balance`: the data is Ikaro's operational/commercial data with no tenant owner, written by operator endpoints and system jobs and read only by Billing use cases (the public price list is a read of the list, not of any tenant's data). They stay in the `billing` schema. Price-list changes are audited on `feature_price_versions` itself (`created_by`, `reason`, `batch_id`).
- `billing.provider_events` is a fourth, narrower case: it **does** carry a NOT NULL `tenant_id`, resolved from `billing.billing_accounts` before insert (events for an unknown provider customer are acknowledged and logged, never stored), but its **primary key is `(provider, event_id)`** — the webhook must dedupe before any tenant context exists. Tenant-scoped reads of it do not exist; only the webhook handler and the retention purge touch it.
- Everything else in `billing` is ordinary tenant-scoped data (`tenant_id` first in every composite index, composite `(tenant_id, id)` FKs). The Billing cross-tenant jobs (charge issuing, status sweep, reminders, reconcile, self-heal, provider-events purge, tenant clean-up) fall under the *system-wide cron job* exemption above: a system actor selects rows through a standalone index by a time/status predicate across every tenant, then hands each row to a use case that receives an explicit `tenantId`; the output never crosses back into a response to another tenant.
- Two further Billing cases follow the same shape: `billing.signup_registrations` is looked up by `google_sub` **before any tenant exists** (the signup eligibility check, serialized by an advisory lock; its `tenant_id` is NULL until the registration completes, so it is a tenant-id exemption like the others above), and the provider webhook resolves the tenant from `(provider, provider_customer_id)` through a standalone unique index.
- **Purge/retention:** after a tenant erasure Billing keeps `subscriptions` (no personal data) and the `charges` / `charge_lines` rows for fiscal reasons; `tenant_id` then stays as an opaque id that no longer matches a live tenant (no FK to `platform.tenants`), and the personal data is deleted (`docs/DATABASE_SCHEMA.md` § Schema: `billing`).
- `TenantAccessPort` always takes an **explicit `tenantId`** (never read from `RequestContext` inside the port); the backend `TenantAccessGuard` runs before `RequestInterceptor` creates the context and therefore reads `x-tenant-id` from the request itself (guard-before-interceptor placement: `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement, item 1).

---

## 3. Communication Isolation

### **Domain Events**
All events emitted by the system include the `tenant_id`.
```json
{
  "eventName": "BookingCompleted",
  "tenantId": "<tenant uuid>",
  "data": { "bookingId": "..." }
}
```
**Subscribers** must only process events that match their own tenant context or explicitly handle multi-tenancy (e.g., Notification service).

---

## 4. Infrastructure Resource Isolation

> Storage, logs and branding. Not related to the Booking context's `Resource` aggregate (people/rooms/equipment) — that one's tenant scoping follows the ordinary row-level rules in §2.

- **File Storage:** Object paths are prefixed by the tenant: `tenants/<tenant_id>/…` (booking photos: `tenants/<tenant_id>/bookings/<booking_id>/<file>`), plus `tmp/<tenant_id>/…` for pending uploads in the private bucket. The tenant purge deletes these prefixes (`platform/domain/tenant-storage-prefixes.ts`).
- **Logs & Metrics:** Log entries carry `tenantId` (added by the logger's request-context enrichment) for granular monitoring and debugging. The apps emit no application-level metrics of their own yet — only OpenTelemetry auto-instrumentation (`packages/observability/src/otel-tracing.ts`) — so there is no per-tenant metric label today.
- **Branding:** Email templates and hotsite content are fetched dynamically based on the `tenant_id`.

---

## 5. Summary Table

| Aspect | Customer | Staff |
|--------|----------|-------|
| **Tenancy** | Multi-tenant | Multi-tenant |
| **Google ID** | Shared across records (not unique across tenants; each `(tenant_id, google_oauth_id)` pair is unique) | Shared across records, but `UNIQUE(tenant_id, google_oauth_id)` per tenant |
| **Login Flow** | Direct entry into the tenant whose hotsite the login started from | Direct entry into the tenant whose hotsite the login started from (the tenant slug travels in the OAuth state); with active rows at 2+ tenants, `/select-staff-tenant` is a post-login switch, not a login step |
| **Data Scope** | Own history per tenant | Full tenant dashboard, scoped to the selected tenant |
| **Switching** | Allowed | Allowed |

---

## Security Guarantees

1. **No Cross-Tenant Leaks:** Even if a user knows a `booking_id` from another tenant, the mandatory `WHERE tenant_id = ?` clause ensures the query returns 404/Empty.
2. **Authorized Access:** Every authenticated API request is validated: `user.tenant_id === requested.tenant_id`.
3. **Database Constraints:** Composite foreign keys `(tenant_id, id)` prevent referencing entities across boundaries.

---

**Status:** Phase 2 - Consolidated Strategy  
**Replaces:** `06-USER_TENANT_MODEL.md`, `07-MULTI_TENANCY_ARCHITECTURE.md`

---

## 6. Timezone Handling (Single Tenant Timezone Model)

### **Principle: One Timezone per Tenant**
- Each tenant operates in **exactly one timezone**
- All staff, customers, and bookings use the **tenant's timezone**
- No per-user timezone override (MVP simplicity)

### **Implementation:**

**Storage Layer (Always UTC):**
- All timestamps stored in database as **UTC (ISO 8601 with Z suffix)**
- Example: `2026-05-12T18:00:00Z` (database row)

**Tenant Configuration (Timezone Reference):**
- Tenant's timezone defined in `tenants.settings.businessHours.timezone`
- Example: `"America/New_York"`
- Set once at provisioning (UC-024) and immutable afterwards — a manager cannot change it (UC-026 A4, `PLATFORM_TENANT_TIMEZONE_IMMUTABLE`; see *Tenant Admin Control* below); applies to entire tenant

**Display/Query Layer (Tenant Timezone):**
- When displaying times to user, convert UTC → tenant timezone
- When showing availability (UC-011), calculate in tenant timezone
- When sending emails/reminders, times shown in tenant timezone

**Example (UC-011 Availability):**
```
Database (UTC):        2026-05-12T18:00:00Z
Tenant Timezone:       America/New_York (UTC-4 in May)
Display to Customer:   2026-05-12 14:00 (2 PM local time)
Business Hours:        09:00–18:00 (interpreted as 09:00–18:00 EDT)
Result:                Available slot at 14:00 ET
```

**Example (UC-007 Cancellation Window):**
```
Booking Time (UTC):        2026-05-13T14:00:00Z (10 AM EDT)
Current Time (UTC):        2026-05-12T23:00:00Z (7 PM EDT)
Cancellation Window:       48 hours
Tenant Timezone:           America/New_York

Time Remaining:            15 hours
Cancellation Allowed:      No (< 48 hours)
Message to User:           "Cancellation available 48 hours before appointment.
                            Your appointment is May 13 at 10 AM ET.
                            (You have 15 hours remaining)"
```

### **Code Pattern (NestJS):**

```typescript
import { DateTime } from 'luxon';

// Get tenant's timezone
const tenantTimezone = tenant.settings.businessHours.timezone; // "America/New_York"

// Convert UTC timestamp to tenant timezone
const bookingTimeUTC = booking.scheduledAt; // ISO 8601 UTC string
const bookingTimeLocal = DateTime.fromISO(bookingTimeUTC)
  .setZone(tenantTimezone);

console.log(bookingTimeLocal.toFormat("yyyy-MM-dd HH:mm")); // "2026-05-13 10:00"

// When storing: always use UTC
const nowUTC = DateTime.now().toUTC().toISO(); // "2026-05-12T23:00:00Z"
booking.createdAt = nowUTC; // Database row
```

### **Tenant Admin Control:**
- Timezone is set at provisioning (UC-024) and a manager cannot change it: `PATCH /tenants/settings` refuses a different value (`422 PLATFORM_TENANT_TIMEZONE_IMMUTABLE`, UC-026 A4). Only an operator corrects it, by runbook (`docs/RUNBOOKS.md` § Correct a tenant's timezone (operator)), updating the tenant's zone, the billing subscription's zone, `trial_ends_at` and the trial's item rows together
- Impacts: business hours interpretation, availability calculations, email timestamps
- The runbook supports a correction only for a tenant still in its trial with no charge and no bookings, recurring schedules, availability alerts, schedule closures or openings; any other case stops for an owner decision

### **Multi-Location Future (Post-MVP):**
- If a tenant needs multiple locations with different timezones, model as separate tenants or Phase 2 enhancement
- MVP: One tenant = one timezone = one location
