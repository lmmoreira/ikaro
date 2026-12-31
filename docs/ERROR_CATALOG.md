# API Error Catalog - Ikaro

> **When to load:** adding or mapping an error code, or showing an API error in the UI: the RFC 9457 format, HTTP status usage, where each code originates (including the planned `BILLING_*` / `SIGNUP_*` origins) and how frontend and API code should use them; endpoint contracts are in `docs/API_CONTRACTS.md`.
> **Tags:** backend, bff, web

**Status:** Live — reflects the shipped `code`-driven pattern. The `BILLING_*` and `SIGNUP_*` origins are in `packages/types/src/error-codes.ts` since M25-S06 (`SignupErrorCode`: `TAX_ID_INVALID`, `TAX_ID_REQUIRED`, and `TERMS_NOT_ACCEPTED` since M25-S09, thrown by the Billing registration use case as a `422`, the slug codes since M26-S22, and since M26-S24 `TRIAL_NOT_AVAILABLE`, `TURNSTILE_FAILED`, `RATE_LIMITED` and `COUNTRY_NOT_SUPPORTED`, all with pt-BR and en messages; `BillingErrorCode`: `EXEMPT_PROTECTED` (`403`), `GRACE_NOT_ALLOWED` and `UNSUSPEND_NOT_ALLOWED` (`409`) since M25-S15b, the operator refusals, `CONCURRENT_MODIFICATION` (`409`, the retryable lost-race refusal, M25-S15b), and the two typed gate denials `FEATURE_NOT_ENTITLED` and `TENANT_SUSPENDED` (`403`, M25-S16), and since M26-S15 the payment codes `CHARGE_NOT_PAYABLE` (`409`), `ADDRESS_REQUIRED` (`422`), `PROVIDER_UNAVAILABLE` (`503`, retryable) and `CHARGE_NOT_FOUND` (`404`), and since M26-S16 the identity codes `IDENTITY_TAX_ID_INVALID` and `IDENTITY_EMAIL_INVALID` (`422`) and `PROVISIONING` (`503`, retryable), all with pt-BR and en messages; later stories add members, see *Planned origins*, whose heading predates the code: both origins are built and only the members it labels planned or unshipped are not); every other member listed under *Planned origins* is added, with its locale entries, by the story that first throws it.
**Audience:** Frontend developers, API consumers, AI agents
**Standard:** RFC 9457 Problem Details for HTTP APIs
**Last Updated:** 2026-12-29

---

## Overview

Every non-2xx response from the BFF is an RFC 9457 Problem Details object. `type` is always the literal string `'about:blank'` — it is **not** a machine-readable identifier. The machine-readable identifier is `code`.

An earlier version of this document specified a `type: 'https://api.<ikaro-domain>/errors#error-code'` URI-fragment scheme with frontend guidance to branch on `type`. That scheme was **never implemented** anywhere in the codebase — this document describes the pattern actually shipped.

This document is the error-response *reference*. The canonical code catalog is `packages/types/src/error-codes.ts`, and translations live in `packages/i18n/locales/{locale}/errors.json` — both are the actual source of truth and are **not** duplicated inline here, since a copy would drift the moment either file changes. Full pattern detail (envelope shape, naming convention, frontend resolver, "adding a new error" checklist): `docs/ENGINEERING_RULES_SHARED.md` § Exception handling & i18n pattern.

---

## Error Response Format

### Single-cause errors (most errors)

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

`detail` is backend-internal/debug text only — **never** rendered to a user (enforced by `docs/ANTI_PATTERNS.md`'s raw-error-text rule). `code` is the only field a client should branch on to select a user-facing message; `field` is for routing (e.g. highlighting the invalid input), never for message selection.

### Batch validation errors (Zod pipes, multi-field)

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
| `type` | string | Always `'about:blank'` — not a machine-readable identifier |
| `status` | integer | HTTP status code |
| `title` | string | Short error summary, derived from `status` |
| `code` | string (optional) | Machine-readable error identifier — single-cause errors only. Full catalog: `packages/types/src/error-codes.ts` **One known exception:** the backend's `RequestInterceptor` answers a request with no `X-Tenant-ID` header with a `400` titled `Missing Tenant Header` and no `code`. It is a backend-internal contract error (the BFF always sets the header from the JWT, so a browser never sees it); it is deliberately not in the catalog or the locale files. |
| `field` | string (optional) | Which request field is at fault — single-cause errors only, routing use, never message selection |
| `params` | object (optional) | Interpolation values for the resolved message template (e.g. `{ hours: 48 }`) |
| `violations` | array (optional) | Batch validation failures — `{ field, code, params? }[]`. Mutually exclusive with top-level `code`/`field` |
| `conflicts` | array (optional) | Extension member of the `409` `BOOKING_RECURRING_SCHEDULE_CONFLICT` only (M23-S18, UC-070 A1) — every occurrence of a recurring pattern that cannot be honored, `{ occurrenceStart: ISO-8601 UTC, reason: 'OCCUPIED' \| 'CLOSED' \| 'OUTSIDE_HOURS' }[]`, ordered by `occurrenceStart`. Absent when the refusal is not about specific occurrences. Typed once in `@ikaro/types` (`RecurringScheduleConflict`) |
| `detail` | string | Backend-internal/debug text — never rendered to a user |
| `correlationId` | UUID | Trace ID for debugging |

`correlationId` is also echoed as the `X-Correlation-ID` response header, and every non-2xx response is served with `Content-Type: application/problem+json` (not `application/json`) — both closed by M17-S31 (2026-07-20); previously the header was `application/json` and `correlationId` only reached the header on a lucky subset of requests (see that story for the guard-vs-middleware root cause).

---

## HTTP Status Usage

`status` is transport/routing only — it never selects the message shown to a user. `code` does that.

| Code | Meaning | Usage |
|------|---------|-------|
| **400** | Bad Request | Validation errors (a malformed or missing field); a few field-level rules also answer `400` (e.g. a too-short info message or rejection reason, `SIGNUP_TURNSTILE_FAILED`). A business-rule refusal is normally `409` or `422` |
| **401** | Unauthorized | Missing/invalid/expired JWT |
| **403** | Forbidden | Tenant mismatch or insufficient role |
| **404** | Not Found | Resource does not exist in the current tenant |
| **409** | Conflict | Slot/state conflict — e.g. overlapping booking, a closed day or a time outside business hours, a booking already in a terminal state |
| **422** | Unprocessable Entity | Request is well-formed but a domain rule rejects it — e.g. a cancel or reschedule window, an invalid booking state transition, an availability alert's criteria, a recurring schedule's term, a required resource selection or intake answer |
| **429** | Too Many Requests | Rate limit / per-session quota exceeded |
| **500** | Internal Server Error | Unhandled exception |
| **503** | Service Unavailable | Transient — always carries `Retry-After: 1` (set once in the shared `BaseErrorFilter`, so it also leaves the BFF). Two origins: the backend aborted the request because a lock wait exceeded the 2s `lock_timeout` or Postgres chose it as a deadlock victim (code `AUTH_TRANSACTION_CONTENTION`, M23-S49; nothing was written, so a retry is safe), or the backend was unreachable or timed out (BFF-originated, `BFF_UPSTREAM_UNAVAILABLE`; the backend may have committed a write before the BFF gave up, so retry a write only if it is idempotent) |

---

## Code Origins

Every code is namespaced `<ORIGIN>_<REASON>` (upper snake case). Full catalog: `packages/types/src/error-codes.ts` — each origin is exported as an `as const` object + derived literal union type (e.g. `BookingErrorCode`).

| Origin prefix | Where it's thrown |
|---|---|
| `BOOKING_*` | `apps/backend/src/contexts/booking/` |
| `CUSTOMER_*` | `apps/backend/src/contexts/customer/` |
| `STAFF_*` | `apps/backend/src/contexts/staff/` |
| `LOYALTY_*` | `apps/backend/src/contexts/loyalty/` |
| `PLATFORM_*` | `apps/backend/src/contexts/platform/` |
| `ADDRESS_*`, `COUNTRY_CODE_*`, `PHONE_*`, `MONEY_*`, `SEO_*`, `SLUG_*`, `HEX_COLOR_*`, `TIMEZONE_*`, `TIME_OF_DAY_*`, `EMAIL_*`, `CALENDAR_DATE_*` | Shared value objects, `apps/backend/src/shared/value-objects/` — reused by whichever context calls the VO |
| `BILLING_*` *(Billing release; group created in M25-S06, members added as thrown)* | Emitted by Billing use cases (`apps/backend/src/contexts/billing/`), and the BFF billing slice for BFF-thrown ones. Exception: `BILLING_FEATURE_NOT_ENTITLED` and `BILLING_TENANT_SUSPENDED` are thrown by the backend's shared tenant-access guard (`apps/backend/src/shared/guards/tenant-access.guard.ts`), not by a Billing use case; the BFF never throws them, it only matches the denial and forwards it (`apps/bff/src/shared/http/feature-not-entitled.ts`). |
| `SIGNUP_*` *(Billing release; `TAX_ID_*` shipped in M25-S06, `TERMS_NOT_ACCEPTED` in M25-S09, the rest added as thrown)* | Self-signup: the Billing registration use case (`POST /internal/billing/registrations`: trial eligibility, terms, tax id), Platform for slug validation on `POST /internal/tenants` (UC-024), the BFF signup routes (`SIGNUP_RATE_LIMITED` and `SIGNUP_TRIAL_NOT_AVAILABLE` are BFF-thrown), and Platform's stateless `POST /internal/signup/validate` use case (`SIGNUP_TURNSTILE_FAILED` and the slug codes only; the Terms, tax-id and country codes are Billing's, thrown by the reservation, `SIGNUP_COUNTRY_NOT_SUPPORTED` included; the BFF passes them through) |
| `BFF_*` | BFF-originated conditions (guest-token failures, guard rejections, tenant-not-registered checks) — `apps/bff/src/shared/` and the BFF `features/` slices |
| `AUTH_*` | Auth/role framework fallback, shared by backend and BFF; also the infrastructure-level `AUTH_INTERNAL_ERROR`, `AUTH_RATE_LIMITED` and `AUTH_TRANSACTION_CONTENTION` (a lock timeout or deadlock abort, 503) |
| `GENERIC_*` | VO-less Zod validation rules (no domain VO behind the rule) |

### Planned origins: `BILLING_*` and `SIGNUP_*` (Billing release)

**Built vs still planned.** The heading is kept because other docs and `packages/types/src/error-codes.ts` point at it; the two origins are built (`BillingErrorCode` and `SignupErrorCode` in `packages/types/src/error-codes.ts`, with both locale files), and the lists below name each member's status. Not yet in `error-codes.ts` (planned, added by the story that first throws it): only `BILLING_ADDON_NOT_ALLOWED` (slice H). The M27 codes (`BILLING_PURGE_IN_PROGRESS`, `BILLING_PURGE_NOT_ALLOWED`, `BILLING_PURGE_PROTECTED`, `BILLING_DISCARD_NOT_ALLOWED`, `BILLING_SLUG_CONFIRMATION_MISMATCH`) ship, with both locale entries and their `mapBillingError` branches, and are thrown (M27 is complete); every other member named below ships (`PLATFORM_HOTSITE_MODULE_OWNER_ONLY` shipped with M26-S26).

Two new origins, added in `packages/types/src/error-codes.ts` as `BillingErrorCode` and `SignupErrorCode` (each `<ORIGIN>_<MEMBER>`). The plumbing a new origin needs (`AnyErrorCode`, the exhaustiveness `CATALOGS` map, both locale files, `BffThrowableCode`) is the checklist in `docs/ENGINEERING_RULES_SHARED.md` § Adding a new error — checklist, steps 1–4. The locale entries (`pt-BR` and `en` `errors.json`) for every member below are added by the story that introduces the code (shipped so far, M26-S19b's `BILLING_FEATURE_IN_USE`, `BILLING_PLAN_CHANGE_NOT_ALLOWED` and `BILLING_PLAN_ALREADY_CONFIRMED` (each `409`) among them: `SIGNUP_TAX_ID_INVALID`, `SIGNUP_TAX_ID_REQUIRED`, `SIGNUP_TERMS_NOT_ACCEPTED` and, since M26-S22, `SIGNUP_SLUG_INVALID`, `SIGNUP_SLUG_RESERVED` (both `422`) and `SIGNUP_SLUG_TAKEN` (`409`; thrown by the signup use case of S24, the public availability read answers a status instead), and since M26-S24 `SIGNUP_TRIAL_NOT_AVAILABLE` (`409`, BFF-thrown), `SIGNUP_TURNSTILE_FAILED` (`400`), `SIGNUP_RATE_LIMITED` (`429`, BFF-thrown) and `SIGNUP_COUNTRY_NOT_SUPPORTED` (`422`), and since M25-S15b the operator refusals `BILLING_EXEMPT_PROTECTED`, `BILLING_GRACE_NOT_ALLOWED` and `BILLING_UNSUSPEND_NOT_ALLOWED` plus the retryable `BILLING_CONCURRENT_MODIFICATION`, `409`; and since M25-S16 the two gate denials `BILLING_FEATURE_NOT_ENTITLED` and `BILLING_TENANT_SUSPENDED`, both `403`; and since M26-S17 the plan refusals `BILLING_FEATURE_DEPENDENCY_UNMET`, `BILLING_FEATURE_HAS_DEPENDENTS`, `BILLING_PLAN_EMPTY` and `BILLING_NO_PRICE_FOR_COUNTRY`, each `422`; and since M26-S16 the identity refusals `BILLING_IDENTITY_TAX_ID_INVALID` and `BILLING_IDENTITY_EMAIL_INVALID`, both `422`, and the retryable `BILLING_PROVISIONING`, `503`; and since M26-S15 the payment-route codes `BILLING_CHARGE_NOT_PAYABLE` (`409`), `BILLING_CHARGE_NOT_FOUND`, `BILLING_ADDRESS_REQUIRED` (`422`) and `BILLING_PROVIDER_UNAVAILABLE` (`503`), each detailed in the `BILLING_*` bullet below: the web branches on `code`, never on status). The list next is the full catalog of these origins, shipped and planned; the shipped members are the ones named above (the list is additive, never renamed):

- **`BILLING_*`:** `ALREADY_CANCELLING`, `IDENTITY_TAX_ID_INVALID`, `IDENTITY_EMAIL_INVALID`, `PROVISIONING` (the identity save while the billing account does not exist yet, `503`; built with the first two, M26-S16), `FEATURE_IN_USE` (`409`, shipped M26-S19b: removing `BOOKING` while a booking or recurring schedule extends past the effective date; an availability alert never blocks; the body carries `params: { effectiveFrom, bookings, recurringSchedules }` and a bounded `blockers` list beside it), `PRICE_NOTICE_TOO_SHORT` (`422`, shipped M26-S38; `params: { minNoticeDays }`), `PRICE_UNCHANGED` (`422`, shipped M26-S38: nothing in the run changes, or an exact amount equal to the one in force), `PRICE_CURRENCY_MISMATCH` (`422`, shipped M26-S38), `CYCLE_NOT_AVAILABLE` (`422`, shipped M26-S38 for the price routes: any cycle but `MONTHLY`; slice H sells the annual one), `PRICE_BATCH_CHANGED` (`409`, shipped M26-S38: the prices moved since the dry run, run it again), `PRICE_ALREADY_EXISTS` (`409`, shipped M26-S38), `PLAN_CHANGE_NOT_ALLOWED` (`409`, shipped M26-S19b), `PLAN_ALREADY_CONFIRMED` (`409`, shipped M26-S19b), `DISCARD_NOT_ALLOWED` (`409`: UC-141 status or payment eligibility fails, or the tenant is exempt, UC-141), the M27 purge codes (built in M27-S01 with a `BillingErrorCode` member, both locale entries, a typed error in `purge.errors.ts` and a `mapBillingError` branch; the story that first throws each wires it): `PURGE_IN_PROGRESS` (`409`: a purge job is in flight or `FAILED` for the tenant (once `COMPLETED` the tenant is purged and reactivation answers `REACTIVATE_NOT_ALLOWED`), so commands admitted before denial (otherwise `403 BILLING_TENANT_SUSPENDED`) including reactivate, unsuspend, set and clear exempt, payment-link creation, discard and the operator delete are refused; a payment confirmed by the provider is recorded instead of refused), `PURGE_NOT_ALLOWED` (`409`; a tenant suspended for less than 24 hours also carries `params: { availableAt }`, the ISO 8601 UTC instant it becomes eligible, M27-S13; the operator delete of an active, non-exempt tenant, which must be suspended first, UC-147) and `PURGE_PROTECTED` (`403`: Ikaro's own tenant cannot be deleted), and for slice H `ADDON_NOT_ALLOWED`. The payment routes' codes are shipped (M26-S15): `CHARGE_NOT_PAYABLE` `409` (a `CANCELED`, `REFUNDED` or `CHARGEBACK` charge), `ADDRESS_REQUIRED` `422` (a recovery charge held for the billing identity; also thrown by the plan save and by `POST /plan/confirm` while the identity is not billable, M26-S19b, and by reactivate, S20), `PROVIDER_UNAVAILABLE` `503` (the provider cannot issue a link or has no adapter for the merchant key, or the charge is not created at the provider yet; retryable; also thrown by reactivate, S20) and `CHARGE_NOT_FOUND` `404` (a charge id the tenant does not own). M26 adds, each with **status confirmed at story discovery**: `ALREADY_CANCELLING` (`409`, a cancel on a subscription whose cancel is already scheduled, UC-133 A1), `CANCEL_NOT_ALLOWED` (`409`, cancel on a `SUSPENDED` or `exempt` subscription, UC-133), `REACTIVATE_NOT_ALLOWED` (`409`, reactivate on an `OPERATOR` suspension, with nothing to reactivate, or on a scheduled cancel whose `cancelAt` has passed while the status sweep has not suspended it yet, UC-134 A7; the response carries no reason, the three cases share one message; the purged-tenant case is permanent: a tenant with `purge_requested_at` set is refused with `BILLING_PURGE_IN_PROGRESS` while its job is in flight or `FAILED` and with `BILLING_REACTIVATE_NOT_ALLOWED` once the job is `COMPLETED`, and the access lookup answers a customer session once the root is gone with the denied `SUSPENDED` shape, `403 BILLING_TENANT_SUSPENDED`; it never throws), all three shipped in M26-S20 with their locale entries, mapper branch and the domain errors in `subscription-lifecycle.errors.ts`; and `PRICE_CURRENCY_MISMATCH` (`422`, an operator price change whose currency differs from the country's price list, UC-112 A1). `CYCLE_NOT_AVAILABLE` has two uses: the slice H plan endpoints (a cycle the tenant's plan cannot take) and the M26 operator price-create rejection of an annual cycle where it is not available (`422`, UC-112 A3). Any further `BILLING_*` refusal an M26 story introduces is added by the story that first throws it, with its `packages/types` entry, both locale files, the mapper and (if BFF-thrown) `BffThrowableCode`; only `SIGNUP_TAX_ID_*` are translated by M25-S06 (`BILLING_IDENTITY_TAX_ID_INVALID`, `BILLING_IDENTITY_EMAIL_INVALID` and `BILLING_PROVISIONING` were first thrown by M26-S16's identity save and added there).
- **`BILLING_*` (M27-S16b, UC-141):** `BILLING_DISCARD_NOT_ALLOWED` (`409`; ever paid, exempt, or operator-suspended; thrown by `Subscription.discard` and the discard use case, branch in `billing-error.mapper.ts`) and `BILLING_SLUG_CONFIRMATION_MISMATCH` (`400`; the typed tenant slug of a discard or an operator delete does not match the tenant's own; shared with M27-S17). Both have `pt-BR` and `en` entries.
- **Billing domain errors thrown before their wire code exists (M25-S08):** the `Subscription` and `BillingAccount` aggregates throw `BillingDomainError` subclasses (`apps/backend/src/contexts/billing/domain/errors/billing-domain.error.ts`) that no endpoint can reach yet, so none has a `BillingErrorCode` member, a locale entry or a `billing-error.mapper.ts` branch (except the three operator refusals, mapped by M25-S15b, which have all three and no longer carry an exception); each carries one `error-mapper-coverage` exception in `packages/architecture-check/architecture-policy.json` that the mapping story removes. Mapping, class → code: `FeatureDependencyUnmetError` → `FEATURE_DEPENDENCY_UNMET`, `FeatureHasDependentsError` → `FEATURE_HAS_DEPENDENTS`, `PlanEmptyError` → `PLAN_EMPTY` and the new `NoPriceForCountryError` → `NO_PRICE_FOR_COUNTRY`, each `422` (shipped in M26-S17; the save of M26-S19b throws them too); `ExemptProtectedError` → `EXEMPT_PROTECTED` (`403`), `GraceNotAllowedError` → `GRACE_NOT_ALLOWED`, `UnsuspendNotAllowedError` → `UNSUSPEND_NOT_ALLOWED` and `SubscriptionConcurrentModificationError` → `CONCURRENT_MODIFICATION` (`409`) (shipped in M25-S15b). Five classes have no wire code planned yet: `SubscriptionInvariantError`, `SubscriptionAlreadyExistsError`, `BillingAccountTaxIdNotAllowedError`, `BillingAccountAlreadyExistsError` and `BillingAccountSubscriptionMissingError` (internal invariant or persistence failures; M25-S11 treats the two `AlreadyExists` errors as an idempotent redelivery); the story that first lets one reach an endpoint decides its code. `FeaturePriceNotFoundError`, `OperatorAuditInvariantError` and `SignupRegistrationNotAvailableError` also have no wire code and carry their own `error-mapper-coverage` exception (the rationale is in each entry). **The `Charge` errors (M26-S02, each in its own file under `domain/errors/`):** `IllegalChargeTransitionError`, `ChargeConcurrentModificationError`, `ChargeAlreadyExistsError` (`UQ_billing_charges_period`) and `RecoveryChargeAlreadyOpenError` (`UQ_billing_charges_open_recovery`) are internal and never reach a client as a code of their own: `billing-error.mapper.ts` answers all four with `409` `BILLING_CONCURRENT_MODIFICATION`, and the two `…Already…` ones are caught by the use case, which re-reads the existing charge. `ChargeInvariantError` (a malformed charge, line or missing price) has no wire code and one `error-mapper-coverage` exception, like `SubscriptionInvariantError`. **The purge job errors (M27-S02, `domain/errors/purge.errors.ts`):** `IllegalPurgeJobTransitionError` (a status move the `TenantPurgeJob` machine forbids) is internal and `billing-error.mapper.ts` answers it with `409` `BILLING_CONCURRENT_MODIFICATION`, like the Charge ones; `PurgeJobInvariantError` (a step value no participant may send: an unknown participant, a count that is not a non-negative integer, metadata that is not a plain object) has no wire code and one `error-mapper-coverage` exception, removed by the first story that exposes it to user input.
- **`SIGNUP_*`:** `SLUG_TAKEN`, `SLUG_RESERVED`, `SLUG_INVALID`, `TERMS_NOT_ACCEPTED`, `TAX_ID_INVALID`, `TAX_ID_REQUIRED` (BR), `TRIAL_NOT_AVAILABLE`, `COUNTRY_NOT_SUPPORTED` (`422`, thrown by Billing's reservation for a country outside `SIGNUP_SUPPORTED_COUNTRIES`), `RATE_LIMITED` (`429`, BFF-thrown only: the burst throttle on the signup `POST`) — the two BFF-thrown ones (`RATE_LIMITED`, and `TRIAL_NOT_AVAILABLE`, which the BFF maps from Billing's `trialAvailable: false` answer) also have a `BffThrowableCode` entry — and `TURNSTILE_FAILED` (`400`) — the generic replacement for the lead-form-specific `PLATFORM_LEAD_FORM_TURNSTILE_VERIFICATION_FAILED` for the signup flow; it is **thrown by the backend** (Platform `ValidateSignupUseCase`, `POST /internal/signup/validate`, the only place Turnstile is verified) and the BFF passes it through. Statuses (decided at M26-S24 discovery): `TURNSTILE_FAILED` 400, `TRIAL_NOT_AVAILABLE` 409, `TERMS_NOT_ACCEPTED` 422, `COUNTRY_NOT_SUPPORTED` 422, `RATE_LIMITED` 429.
- **`PLATFORM_*` (TD61):** `PLATFORM_TENANT_TIMEZONE_IMMUTABLE` (`422`, field `settings.businessHours.timezone`) — a tenant settings update that changes `businessHours.timezone`; thrown by `Tenant.updateSettings` and passed through unchanged by the BFF. The timezone is set at provisioning because Billing keeps an immutable snapshot of it; only an operator corrects it.
- **`PLATFORM_*` (M26-S26):** `PLATFORM_HOTSITE_MODULE_OWNER_ONLY` (`422`, field `layout`; an explicit branch in `platform-error.mapper.ts`, because a bare `PlatformDomainError` maps to `400`) — a hotsite layout carrying the `TRIAL_SIGNUP_CTA` module on a tenant that is not the platform-owner tenant; thrown by Platform's `hotsite-layout.rules.ts`, translated in both locale files like any other `PLATFORM_*` code.
- **`BOOKING_*` (TD83):** `BOOKING_PHOTO_NOT_ON_BOOKING` (`400`; `POST /tenants/hotsite/gallery/feature-booking-photo`) — the photo is not in exactly one of the booking's before or after lists.
- **`BOOKING_*` (TD72-S01):** `BOOKING_RESOURCE_REQUIREMENT_UNKNOWN` (`422`, field `resourceSelections`; an explicit branch in `booking-error.mapper.ts`) — a `resourceSelections` entry names a requirement id that none of the requested services holds (another tenant's id included). Thrown on every path that takes a pick from the customer (guest and authenticated `POST /bookings`, both reschedule bodies, the availability reads, and, TD72-S03, `POST /recurring-booking-schedules`). `BOOKING_RESOURCE_SELECTION_REQUIRED` and `BOOKING_SERVICE_RESOURCE_TYPE_UNAVAILABLE` now name the failing requirement by its label in their message when it has one.
- **`BOOKING_*` (TD72-S04):** `BOOKING_SERVICE_RESOURCE_REQUIREMENT_LABEL_REQUIRED`, `_LABEL_DUPLICATE`, `_TYPE_LIMIT_EXCEEDED`, `_UNIT_LIMIT_EXCEEDED`, `_COMBINED_DEMAND_UNSATISFIABLE`, `_LOCATION_NOT_REPEATABLE` and `_ID_REQUIRED` (all `422`, thrown as one `ResourceRequirementSetInvalidError` mapped in `booking-error.mapper.ts`) — the rules for a service or leg that holds several requirements of one resource type. `field` is the path of the offending row (`resourceRequirements.<i>.label`; in a leg `legs.<legIndex>.resourceRequirements.<i>.label`), so a form can mark that row; each code has its own pt-BR and en text.

---

## For Frontend Developers

1. **Branch on `code`, never `type`, `status`, or raw text.** Resolve the message via `resolveErrorMessage(code, locale, params?)` (`apps/web/shared/lib/i18n/resolve-error-message.ts`) — see `docs/ANTI_PATTERNS.md` for the anti-pattern this prevents.
2. **Use `field` for routing** (e.g. highlight the invalid input, or pick which of two address forms a 400 is about), never for message selection.
3. **Log `correlationId`** for debugging — never surface `detail` in the UI.
4. **`status` picks the UI shape, not the message:** 401 → redirect to login, 403 → forbidden screen, 404 → `notFound()`, 409 → conflict-specific UI state, 5xx → generic retry copy.
5. **Retry logic:** 409 — don't retry (business conflict); 429 — retry with exponential backoff; 5xx — retry with exponential backoff (bounded attempts). A `503` carries `Retry-After` (seconds): wait at least that long before the first retry. Nothing in the web app or the BFF retries a write automatically today (React Query retries a failed query once, never a mutation), so a `503 AUTH_TRANSACTION_CONTENTION` reaches the user as the translated "the system is busy, try again" message. Any future automatic retry of a 503 must be bounded, jittered and honour `Retry-After`, and must decide then whether a circuit breaker is warranted (`docs/ENGINEERING_RULES_BACKEND.md` § Transactions).

## For API Developers (Backend/BFF, AI Agents)

Adding a new error follows the checklist in `docs/ENGINEERING_RULES_SHARED.md` § Exception handling & i18n pattern (a brand-new origin, and copy for a code thrown for several countries, need more steps there). The three core steps:

1. Add the code to the relevant literal union in `packages/types/src/error-codes.ts`.
2. Add a translation entry to **both** `packages/i18n/locales/pt-BR/errors.json` and `.../en/errors.json` — CI-enforced by `apps/web/shared/lib/i18n/error-codes-exhaustiveness.spec.ts`.
3. Throw it via the typed constructor — `throwProblemDetail(status, BookingErrorCode.XXX, detail, field?)` (`packages/nestjs-http/src/problem-detail.ts`, or the BFF's narrower `apps/bff/src/shared/http/problem-detail.ts` wrapper) — or a named domain error class implementing `DomainErrorShape`.

Codes are additive-only once shipped: never renamed or repurposed. Retiring a code means removing every throw site first, then leaving the catalog entry + translation in place for at least one release cycle before deleting both together (a released frontend bundle may hold a cached reference to a code during a rolling deploy).

---

**Status:** Live
**Reference:** RFC 9457 (https://tools.ietf.org/html/rfc9457)
**Full pattern:** `docs/ENGINEERING_RULES_SHARED.md` § Exception handling & i18n pattern.
