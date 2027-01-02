# Ikaro — Engineering Rules: Shared / Cross-Cutting

> **When to load:** writing any code (baseline), value objects, exception/i18n handling, RequestContext, observability, controller/route boundaries, and (partly built Billing) tenant access enforcement: the declarative `@RequiresFeature` / `@SuspensionAccess` choke points.
> Split from the former single `ENGINEERING_RULES.md` (TD41-S4, 2026-09-23). Summary rules are in `CLAUDE.md §7`.
> **Tags:** backend, bff, web, agent-process

---

## Repository slice ownership

- **Backend:** bounded-context first. Canonical roots live under `apps/backend/src/contexts/<context>/`.
- **BFF:** feature first. Business-owned code lives under `apps/bff/src/features/<capability>/`; `auth` is a technical slice, not a bounded context (there is no `uploads` slice in the BFF).
- **Web:** domain feature first. Business-owned code lives under `apps/web/features/<domain>/`; `dashboard` and `hotsite` are shell slices only.
- **Shared:** `shared/` is cross-cutting only. If a file has slice-specific policy, it belongs next to the owning feature or shell.
- **Flat roots:** the migration to slice roots is done (no flat capability folders remain under `apps/web`, `apps/bff/src` or `apps/backend/src`). A new flat capability folder or generic bucket is not allowed; new code lands in its slice path.

---


## Value Objects

Fields with domain validation → `src/shared/value-objects/` (never plain primitives). The catalog of which VO covers which field, with its validation rule and getter, is `docs/VALUE_OBJECTS_REFERENCE.md` § Catalog (`src/shared/value-objects/`); add a new VO's row there.

Every VO must have a `.spec.ts` covering valid and invalid inputs. PhoneNumber format and normalisation boundary rules → `docs/CODE_STANDARDS.md`.

**Adding a new VO:** also add its concept entry to `packages/architecture-check/architecture-policy.json`'s `aggregateValueObjectRegistry` (exact field names or a camelCase suffix rule, mapped to the VO's class name) — this is what `pnpm architecture-check`'s `aggregate-primitive-vo` detector (TD37-S09) uses to flag a future aggregate field for that concept left as a plain primitive. A brand-new *aggregate* that reuses an already-registered concept needs no registry change — the check is concept-driven, not per-aggregate.

### Option A — aggregate props typed as VOs (mandatory)

Aggregate props interfaces use VO types; getters return VOs; `create()` constructs VOs from raw strings; `reconstitute()` skips validation where a VO has it (`Slug`, `Money`, `TimeOfDay` and `Timezone` have only validating factories).

→ Code patterns, mapper examples, in-memory repo comparisons: `docs/VALUE_OBJECTS_REFERENCE.md`.

### VO validation errors must be mapped with a typed `code` (`DomainErrorShape`)

Every VO's `create()` throws a typed error class implementing `DomainErrorShape` (`{ code: string; field?: string }`) — never a bare `Error`. A plain `Error` falls through every `mapXxxError`'s `if (err instanceof Error) throw err;` line unchanged and becomes an unhandled 500 instead of a shaped 400. Pattern (mirrors `AddressValidationError` in `shared/value-objects/address.ts`):

```typescript
export class XxxValidationError extends Error implements DomainErrorShape {
  readonly code: XxxErrorCode;
  constructor(message: string, code: XxxErrorCode) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'XxxValidationError';
    this.code = code;
  }
}
```

`code` is typed against that VO's own literal union in `packages/types/src/error-codes.ts` (e.g. `PhoneErrorCode`, `EmailErrorCode`) — never `string` — so a code outside the catalog is a compile error (TD23 §9).

Wire an `instanceof XxxValidationError` branch (→ 400, except `TaxIdValidationError` → 422, a signup field rule per `docs/API_CONTRACTS.md`) into **every** context's error mapper that calls the VO's `create()` — a shared VO can be called from multiple contexts (`Address` is called from both `booking` and `customer`). The shared branches already exist in `shared/http/`: a context mapper calls `mapSharedVoError(err)` (`vo-validation-error.mapper.ts`: Money, PhoneNumber, SeoTitle, SeoDescription, Slug, HexColor, Timezone, TimeOfDay, CalendarDate, Email, TaxId) and `mapSharedAddressError(err)` (`address-validation-error.mapper.ts`: Address, CountryCode) — never re-write those `instanceof` branches per context. Add a branch to the matching existing helper (or, for a new VO family, extract a new `mapSharedXxxError()` helper into `shared/http/`) instead of duplicating it — SonarCloud's new-code-duplication gate fails on the second copy.

### Single source of truth for a validation rule's code

A business rule gets **one** code, owned by whichever layer defines it — not one code per layer that happens to check it:

- **A rule backed by a VO** (its predicate is `Xxx.isValid()`) — every other layer that also checks it (a Zod `.refine(Xxx.isValid, ...)` in a backend DTO or a BFF schema mirroring the same field) **imports and reuses that VO's code**. A `.refine(PhoneNumber.isValid, ...)` failure must emit the same `PhoneErrorCode.FORMAT_INVALID` the VO itself throws — never a second, bespoke code for the identical rule.
- **A rule with no VO behind it** (Zod-native `.min()`/`.max()`/required-field/enum checks with no domain VO — most numeric/length bounds and fixed-choice fields) — these share a small closed `GenericErrorCode` set (`FIELD_REQUIRED`, `VALUE_TOO_SHORT`, `VALUE_TOO_LONG`, `VALUE_OUT_OF_RANGE`, `FORMAT_INVALID`, `VALUE_INVALID` — the last for `z.enum()`/`z.union()`/unrecognized-key/invalid-map-or-set-key-or-element mismatches, i.e. Zod's `invalid_value`/`invalid_union`/`unrecognized_keys`/`invalid_key`/`invalid_element` issue codes), disambiguated by `field`/`params` — not one bespoke code per call site. Mirrors `AddressErrorCode.FIELD_REQUIRED` already being reused across 5 different address fields instead of five separate codes.

Why this matters: if the same rule gets two different codes depending on which layer catches it first (a BFF Zod schema vs. the backend VO), the frontend shows an inconsistent message for the identical violation depending on request timing.

---


## Partial-update types for deeply-nested Zod schemas

`Partial<T>` only makes a type's **outer** keys optional — fields inside a nested object stay fully required. When a Zod schema chains `.partial()` at more than one nesting level (e.g. `settings.businessInfo.address`, where each address field is independently optional), `Partial<TenantSettings>` does **not** match what the schema actually accepts: TypeScript rejects passing the Zod-inferred body into a function typed with `Partial<TenantSettings>`, because `Partial<>` requires `address`, if present, to have every `BusinessInfoAddress` field populated — Zod's `.partial()` on the inner schema allows any subset.

Define an explicit input type that mirrors the schema's real nesting depth instead of reaching for `Partial<T>` on the whole structure:

```typescript
// Matches what the Zod schema actually produces — not Partial<TenantSettings>
export interface TenantSettingsUpdateInput {
  loyalty?: Partial<TenantLoyaltySettings>;       // flat — Partial<> is correct here
  businessInfo?: {
    phone?: string | null;
    address?: Partial<TenantBusinessInfoAddress> | null;  // nested — needs its own Partial<>
  };
}
```

Apply `Partial<>` at the level where the schema actually stops requiring all fields together — one level per `.partial()` in the Zod chain, not once at the top.

---


## Schema-level enforcement of "never persisted here" invariants

A documented invariant that field X must never appear inside field Y (a comment, a doc row, a naming convention) is not actually enforced unless something validates it at the request boundary. A doc comment plus a client-side "strip before sending" helper is a UI courtesy for the legitimate client, not an API contract — a direct API call, a future caller, or a bug in the client-side strip logic all bypass it silently.

This bites hardest when Y's own schema is an unconstrained record (`z.record(z.string(), z.unknown())`), which many module/module-data-shaped fields are, since per-type shape isn't statically derivable from a generic array element. If X's field names are also real, recognized fields somewhere else in the same request body, nothing stops a caller from embedding them inside Y instead of at the top level.

**M20-S08 precedent (2026-08-26):** `HotsiteModuleSchema.data` accepts any record for every module type. Once `audienceMode`/`questions` became real top-level fields on `PATCH /v1/tenants/hotsite` (folded in from a former separate endpoint), a caller could embed those same key names inside a `LEAD_FORM` module's own `data` in the `layout[]` array — bypassing `LeadFormConfig`'s own validation (the 20-question cap included) and landing the values in `HotsiteConfig.layout[]`, which feeds the public-cached manifest. The frontend's `stripLeadFormConfig()` helper only protects the real web client, not the API boundary. Fixed with an explicit Zod `.refine()` on `HotsiteModuleSchema`, scoped to `type === 'LEAD_FORM'`, rejecting `audienceMode`/`questions` inside `data` — not a blanket tightening of the generic record, which would break every other module type's legitimately-unconstrained `data`. See `packages/validation/src/hotsite.ts`.

When adding a new field to a generic sibling endpoint that a per-type sub-schema could also plausibly accept, check whether the sub-schema's own record type needs the same scoped `.refine()` — the invariant is only real once something rejects the violation, not just documents it.

---


## RequestContext (per-request shared state)

`RequestContext` (`src/shared/request/request-context.ts`) is populated once per HTTP request by `RequestInterceptor` — `tenantId`, optional `actorId`/`actorType`/`actorRole`, and `settings: TenantSettingsProps` (the tenant's full `tenants.settings` JSONB, eager-loaded via `ITenantSettingsPort` before the request reaches any handler). `correlationId` itself is generated earlier, in `CorrelationMiddleware` (`src/shared/request/correlation.middleware.ts`) — an Interceptor runs *after* Guards, so a Guard-rejected request would otherwise carry no correlationId at all (M17-S31, 2026-07-20); `RequestInterceptor` only reads the value middleware already placed on `req.headers['x-correlation-id']`, it no longer generates a fallback itself.

**Prefer eager-loading into `RequestContext` over a new Port + Adapter when** the data is read by *many* contexts within the same request — tenant settings/localization/business hours are the textbook case — and is already fetched once, cheaply, at request start. Before the TD02-S04 cleanup, four separate contexts (`booking`, `customer`, `loyalty`, `notification`) each maintained their own Port + Adapter to re-fetch a different slice of the same `tenants.settings` row, duplicating the DB round-trip per use case that needed it within a single request.

**`RequestContext` is HTTP-request-scoped only — never read it from shared infrastructure.** Its `AsyncLocalStorage` store is populated exclusively by `RequestInterceptor`, which only runs in the HTTP request pipeline. Two other invocation contexts call into the same repositories and services with no interceptor in front of them:
- **Cron jobs** (`*.job.ts`) — triggered by an internal HTTP endpoint, but the job's per-tenant loop body runs outside any single request's interceptor.
- **Event handlers** (`infrastructure/events/*.handler.ts`) — Pub/Sub delivery, no HTTP request at all.

A repository or adapter that reads `this.requestContext.settings` works fine when called from a use case (always HTTP-request-scoped) but throws `Cannot read properties of undefined (reading 'settings')` the moment it's reached from a cron job or an event handler's cross-context adapter call chain — and both paths exist for the same shared repositories (`TypeOrmBookingRepository`, `TypeOrmServiceRepository`).

**Rule:**
- **Controllers** — the only layer that may inject `RequestContext`. Extract `tenantId`, `actorId`, `correlationId`, and any `settings.*` fields needed, then forward them as explicit DTO fields to the use case. **Use cases must never inject `RequestContext`.**
- **Use cases and application services** — must not inject `RequestContext`. All caller context is passed via the input DTO. This keeps use cases callable from event handlers, scheduled jobs, and cross-context adapters without an HTTP request in scope.
- **Shared infrastructure** (repositories, anything called from more than one invocation context) — must take `tenantId` as an explicit method parameter and read settings via a `tenantId`-parameterized port (`ITenantSettingsPort.getSettings(tenantId)`), never ambient context.
- **One sanctioned ambient read: logging.** `AppLogger.enrich()` (`src/shared/observability/app-logger.ts`) reads the request store and returns nothing when there is none, so a log line written from shared infrastructure (`runInNewTransaction`'s lock-contention `warn`, M23-S49) carries `tenantId` and `correlationId` inside an HTTP request and omits them in an event handler or a job, without breaking the rule above. Reading the store for anything other than log enrichment stays forbidden.

| Artifact | Location |
|---|---|
| `RequestContext` | `src/shared/request/request-context.ts` |
| `RequestInterceptor` (populates tenantId/actor/settings) | `src/shared/request/request.interceptor.ts` |
| `CorrelationMiddleware` (generates/validates `correlationId`, runs before Guards) | `src/shared/request/correlation.middleware.ts` |
| `ITenantSettingsPort` (tenantId-parameterized, for shared infra) | `src/shared/ports/tenant-settings.port.ts` |
| Real adapter | `src/contexts/platform/infrastructure/cross-context/platform-tenant-settings.adapter.ts` |
| Test builder | `src/test/factories/request-context.factory.ts` (`RequestContextBuilder`) |
| Test double for the port | `src/test/infrastructure/in-memory-tenant-settings.port.ts` |

---


## Observability ports (logging + tracing)

Both are shared, cross-app code in `packages/observability` (used by backend and BFF alike) — they follow the same port/adapter shape, and it's the shape to reuse for any future observability integration:

| Concern | Port | Default (real) adapter | Alternate adapter |
|---|---|---|---|
| Log line formatting | `LogVendorFormatter` (`log-vendor-formatter.ts`) | `GoogleCloudLogVendorFormatter` (`gcp-log-vendor-formatter.ts`) | `NoopLogVendorFormatter` |
| Trace enrichment | `ITracingPort` (`tracing-port.ts`) | `OtelTracingAdapter` (`otel-tracing-adapter.ts`) | — |

**Why a port at all, for `@opentelemetry/api`:** `trace.getActiveSpan()` itself is already vendor-neutral (OTLP is the standard; the collector, not app code, is where a vendor is ever selected — see D9 in `plan/M17-CLOUD-DEPLOY.md`). The port exists for the scenario D9 doesn't cover: a vendor requiring their own proprietary tracer SDK instead of OTLP ingestion. In that case every call site that imported `@opentelemetry/api` directly would need editing; behind a port, only one new adapter class does. It also closes a real testability gap — `trace.getActiveSpan()` returns `undefined` with no SDK running, so a raw import was untestable (a call either happened against nothing, or was trusted blindly); a fake `ITracingPort` lets a spec assert exactly what was set.

**Wiring differs by how the consumer itself is constructed — mirror whichever your class already does, don't introduce DI where there wasn't any:**
- **Never NestJS-DI-managed** (`BaseAppLogger`/`AppLogger` — always `new AppLogger(Context.name)`, never `@Inject`-ed): the port is a plain constructor parameter with a real-adapter default (`vendorFormatter: LogVendorFormatter = new NoopLogVendorFormatter()`, `tracingPort: ITracingPort = defaultTracingPort`). No `@Optional()` needed — nothing is asking Nest's container to resolve it.
- **Already NestJS-DI-managed** (`CorrelationMiddleware`, `RequestInterceptor` — real `@Injectable()`s Nest's container constructs): same constructor-parameter-with-default shape, but the parameter needs `@Optional()`. Without it, Nest reflects the parameter's design-time type for DI resolution; since `ITracingPort` is an interface (erased at runtime), Nest can't find a bound provider for it and throws `UnknownDependenciesException` instead of falling through to the default. `@Optional()` tells Nest to pass `undefined` when nothing is bound — which is what lets the JS default value apply. No token, no module registration needed for the default case.

**One exported default instance per port, not `new Adapter()` at every call site.** `otel-tracing-adapter.ts` exports `export const defaultTracingPort: ITracingPort = new OtelTracingAdapter();` and its consumers (several, e.g. `BaseAppLogger`, both apps' `CorrelationMiddleware`/`RequestInterceptor`, `BaseErrorFilter`) default to that same constant, not their own `new OtelTracingAdapter()`. `OtelTracingAdapter` has no state — its methods only delegate to `@opentelemetry/api`'s own global `trace` singleton — so this isn't a caching/perf concern, it's centralising *which* concrete adapter is the default: swapping it is one line in `otel-tracing-adapter.ts`, not one edit per call site across two apps. Still no NestJS DI/token — this is a plain shared constant, consistent with the "never DI-managed" callers above; a future port should follow this shape too rather than repeating `new X()` at each default-parameter site.

**Dependency direction:** shared code in `packages/*` depends on the port only, never on either app's concrete class — a shared package importing from `apps/backend` or `apps/bff` inverts the dependency direction. `BaseErrorFilter` (`packages/nestjs-http`) is the existing example: typed against `BaseAppLogger`, but each app's own `ErrorFilter` passes its real, enriching `AppLogger` into `super()` — the shared filter code gets full app-specific enrichment through polymorphism, without ever importing either app's concrete logger class.

**The tracing SDK bootstrap itself (`otel-tracing.ts`'s `bootstrapTracing()`, called once from each app's `src/tracing.ts`) is deliberately *not* behind `ITracingPort`.** It's the composition root, not a port consumer — its whole job is selecting and starting a concrete implementation, the same way `main.ts` calls `NestFactory.create()` directly. What it *does* get is a vendor-neutral name and argument shape: `bootstrapTracing(serviceName, options: TracingOptions)` — `TracingOptions` (`{ postgres?: boolean }`) is translated into OTel-specific instrumentation config *inside* `otel-tracing.ts`, so neither `tracing.ts` file ever references an OTel package name or config shape. A full tracer-SDK swap (e.g. a vendor contract requiring their own proprietary SDK instead of OTLP ingestion) is then confined entirely to `packages/observability` — both apps' `tracing.ts` files need zero changes, since they never named the vendor to begin with.

---


## Controller, Route, and Shared-UI Boundaries

- Controllers and route files are composition layers only. They may parse input and choose the use case/helper, but branching policy and response shaping belong in the owning slice.
- Controller input must be validated at the boundary. Prefer `@Body(new ZodValidationPipe(Schema))` or `@Query(new ZodValidationPipe(Schema))` with a typed DTO over raw `@Body('x')`, `@Query('x')`, or `@Param('x')` reads when the endpoint accepts structured input.
- Do not treat `/internal` routes as a shortcut around validation. They still need explicit DTO or pipe validation for every externally supplied value.
- Feature-specific transport helpers should live with the feature or capability that owns them. Generic buckets are for cross-cutting code only.
- Shared UI primitives should expose readonly props where practical, so consumers cannot mutate shared contracts by accident.
- Any `dangerouslySetInnerHTML` usage must go through a controlled helper or component with an explicit sanitization path; never inline raw HTML injection in a page or reusable component.

---


## Static locale/config files in workspace packages

`packages/i18n/locales/**` (and any future non-TypeScript static assets in a workspace package) sit outside that package's `src/`/`tsconfig.json` `include` — they are never compiled or copied into `dist/`. Importing them via a TS `import` statement only works in the source tree and silently breaks once the consuming app runs compiled JS.

Read them via Node's own module resolution instead, which works identically in dev (`ts-node`) and compiled prod:

```ts
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const localesRoot = join(dirname(require.resolve('@ikaro/i18n/package.json')), 'locales');
const data = JSON.parse(readFileSync(join(localesRoot, locale, 'notifications.json'), 'utf-8'));
```

`require.resolve('<package>/package.json')` always resolves to the package root regardless of whether the package ships `src/` or `dist/` — `package.json` is never excluded from a build. Read all supported locales once in the constructor (`JsonLocalizationAdapter` is the model here) rather than re-reading per call.

---


## Authoring new i18n UI copy keys (`packages/i18n/locales/*/web.json`)

- Always add the key to **both** `pt-BR/web.json` and `en/web.json` in the same commit — never ship a key in one locale only.
- **The customer area says "o estabelecimento" ("the business" in `en`) for the business, never "admin" or "staff"** — a customer-facing string names the business, not a role or an internal actor (`booking.detailCards.actorEstablishment`, `customer.bookingItem.infoNeeded`).
- Namespace by UI area, matching existing top-level keys (`hotsite.*`, `auth.*`, `booking.*`, `seo.*`, etc.) rather than inventing a new top-level namespace for a feature that belongs under an existing one.
- Use ICU placeholders (`{name}`, `{location}`) for interpolated values — see `seo.defaultTitleWithLocation` for the pattern — never string-concatenate translated fragments.
- Server Components call `useTranslations()` directly (no `'use client'` needed — see Code Standards). Only reach for a Context-based hook like `useFormatting()` when the value also depends on tenant-specific formatting (currency, date), not just translated text.

---


## Exception handling & i18n pattern (`code`-driven, TD23)

Every error that crosses an HTTP boundary — backend → BFF → web — carries a stable, machine-readable `code` (never just a free-text `message`/`detail`). `code` is the only thing frontend message-selection is allowed to branch on; `status` is transport/routing only.

### The envelope

`ProblemDetail` (`packages/types/src/errors.dto.ts`):

```typescript
interface ProblemDetail {
  type: string;          // always 'about:blank' — never a URI fragment encoding the error identity
  title: string;
  status: number;
  code?: string;          // the only field frontend message-selection is allowed to branch on
  field?: string;         // which request field is at fault, single-cause errors only — routing use, never message selection
  params?: Record<string, string | number>;
  detail?: string;        // backend-internal/debug text only — contractually never rendered to a user (docs/ANTI_PATTERNS.md)
  instance?: string;
  correlationId?: string; // attached centrally by BaseErrorFilter, never at a throw site
  [key: string]: unknown;
}

// Batch validation errors use the ValidationProblemDetail extension:
interface ValidationProblemDetail extends ProblemDetail {
  violations: { field: string; code: string; params?: Record<string, string | number> }[];
}
```

Two shapes, not one:
- **Single-cause errors** (the ~65 named domain error classes, raw base-class throws, and VO `create()` errors) use top-level `code` + optional `field`. Constructed via `buildProblemDetail()` (`packages/types/src/errors.dto.ts`) / thrown via `throwProblemDetail()` (`packages/nestjs-http/src/problem-detail.ts`).
- **Batch/multi-field validation** (Zod pipes, both backend's and the BFF's) use `violations[]`, one `{ field, code, params? }` entry per failing field.

### Code naming convention

`<ORIGIN>_<REASON>`, upper snake case:
- Backend domain, by context: `BOOKING_*`, `CUSTOMER_*`, `STAFF_*`, `LOYALTY_*`, `PLATFORM_*`, `BILLING_*`, and `SIGNUP_*` (provisioning-time signup rules, also thrown by the shared `TaxId` VO as `SIGNUP_TAX_ID_*`)
- Backend shared VOs: `ADDRESS_*`, `COUNTRY_CODE_*`, `PHONE_*`, `MONEY_*`, `SEO_*`, `SLUG_*`, `HEX_COLOR_*`, `TIMEZONE_*`, `TIME_OF_DAY_*`, `CALENDAR_DATE_*`, `EMAIL_*` — see "VO validation errors must be mapped with a typed `code`" above for how a VO's own error class ties into this
- BFF-originated: `BFF_*` (e.g. `BFF_GUEST_TOKEN_INVALID`, `BFF_UPSTREAM_UNAVAILABLE`)
- Framework/generic fallback: `AUTH_UNAUTHORIZED`, `AUTH_FORBIDDEN`, `AUTH_INTERNAL_ERROR` (the other `AUTH_*` values are in `AuthErrorCode`), and the small closed `GenericErrorCode` set for VO-less Zod rules (see "Single source of truth for a validation rule's code" above)

Every origin is exported from `packages/types/src/error-codes.ts` as an `as const` object + derived literal union type (e.g. `BookingErrorCode`), collected into `AnyErrorCode`. Each context's base error class constructor types its `code` param against its own union, not `string` — constructing an error with an uncatalogued code is a compile error, not just a documented convention. The BFF further narrows this: `apps/bff/src/shared/http/problem-detail.ts`'s `throwProblemDetail()` wraps `@ikaro/nestjs-http`'s and types its `code` param against `BffThrowableCode` (only the origins a BFF site is actually allowed to throw), so a BFF call site can't accidentally throw an unrelated backend-only code.

### Shared translation catalog

`packages/i18n/locales/{locale}/errors.json` — one entry per code, keyed by the exact code string. `apps/web/shared/lib/i18n/error-codes-exhaustiveness.spec.ts` (TD23 Story 17) CI-enforces that every catalog code has a translation key in both `pt-BR` and `en`, with no orphaned keys in either direction.

### Frontend resolver

`apps/web/shared/lib/i18n/resolve-error-message.ts`:
- `resolveErrorMessage(code, locale, params?)` — the only thing allowed to select a message. Never `status`, `.detail`, or raw backend text (`docs/ANTI_PATTERNS.md`).
- `extractProblemCode(err)` / `resolveErrorMessageFromApiError(err, locale)` / `resolveApiErrorFeedback(err, locale)` (the same message plus the `ProblemDetail.field`, for a form that marks the offending input) — pulls `code` out of the `bffClient`-backed error classes (`ApiError`, `AuthError`, `ForbiddenError`) that carry a parsed `ProblemDetail` body via `.data` (delegates to `extractProblemDetailShape()` in `shared/lib/api/errors.ts`, the single implementation for all three — TD31 Story 7).
- An unrecognized/missing code falls back to a generic message and `console.warn`s, so a code/locale gap is observable instead of silently swallowed — never falls through to rendering `detail`.

### `status` vs `code`

`status` is transport/routing only: 401 → redirect to login, 403 → forbidden screen, 404 → `notFound()`, 409 → conflict-specific UI state, 5xx → generic retry copy. `code` is the only thing that selects a message. No component branches on `status===400` to pick a message.

### Code lifecycle

Codes are additive-only once shipped — never renamed or repurposed (a released frontend bundle may hold a cached reference to one during a rolling deploy). Retiring a code: remove every throw site first, then leave the catalog entry + translation in place for at least one release cycle before deleting both together.

### Adding a new error — checklist

1. Add the code to the relevant literal union in `packages/types/src/error-codes.ts` — the compiler rejects step 3 until this is done.
2. Add a translation entry to **both** `packages/i18n/locales/pt-BR/errors.json` and `.../en/errors.json` — the exhaustiveness test (`apps/web/shared/lib/i18n/error-codes-exhaustiveness.spec.ts`) rejects a missing one.
3. Construct/throw the error with the typed constructor from step 1's origin — `throwProblemDetail(status, BookingErrorCode.XXX, detail, field?)` for a raw throw, or a named domain error class implementing `DomainErrorShape` for a VO/aggregate error.
4. **A brand-new origin** (a new `<ORIGIN>_*` prefix such as `BILLING_*` / `SIGNUP_*`, added in M25-S06) also needs, in the same change or CI fails: the new `<Origin>ErrorCode` added to the `AnyErrorCode` union; to the hard-coded `CATALOGS` map in `apps/web/shared/lib/i18n/error-codes-exhaustiveness.spec.ts`; the origin row in `docs/ERROR_CATALOG.md` § Code Origins; and, for a code the BFF itself throws, to the `BffThrowableCode` union used by `throwProblemDetail`.
5. **Copy for a code thrown for several countries or types is country-neutral.** A message must not name one country's document ("CPF ou CNPJ") when the same code is thrown for another's (a US EIN): a locale is not a country, since a `pt-BR` tenant can have a US billing country. Name the document in the field label beside the input, not in the message. (M25-S06: `SIGNUP_TAX_ID_*` first named CPF/CNPJ; found in review.)

### Security-sensitive errors: specificity is a per-case decision

The default is "assign the most specific code available" — wrong for paths where revealing the precise internal reason creates an enumeration/information-disclosure risk (e.g. distinguishing "no account with this email" from "account exists, wrong linked provider" in an auth/staff-linking flow). Each such error set must make an explicit, deliberate specificity decision — collapse multiple internal reasons into one generic code where warranted, rather than mechanically exposing the most specific code by default.

This section is the canonical implementation reference for the pattern.

---


## `no-restricted-syntax` selectors must be checked against every already-documented bypass shape in the same config file, not just the one form the target code currently uses

**A new `no-restricted-syntax` selector added to `apps/web/eslint.config.js` (or its backend/BFF equivalents) that only covers the literal AST shape of the code it was written against will miss every alternate JS/JSX shape expressing the same thing — and this file already documents 3 recurring bypass classes from real incidents, right next to wherever a new selector gets added.** Checking a new selector against all 3 before considering it done is cheap; discovering them one at a time across separate review rounds is not.

The 3 documented classes, each with an existing example selector in this same file to copy from:
1. **Computed-literal member access** — `window['fetch'](...)`, `page['getByText'](...)`. The property is a `Literal` node with a `.value`, not an `Identifier` with a `.name`, so `callee.property.name` alone never matches it. See `RAW_FETCH_SELECTOR`'s `:matches(...)` construct for the fix shape.
2. **A bare, non-member call** — `const { getByText } = page; getByText(...)`. No `MemberExpression` exists at all; needs a separate `[callee.type='Identifier'][callee.name=...]` branch in the same `:matches(...)`.
3. **A value nested inside a `JSXExpressionContainer` or a conditional/logical expression, rather than as the JSX attribute's own direct value** — `data-testid={'literal'}`, `data-testid={cond ? \`x\` : 'y'}`. A direct-child combinator (`>`) only matches the container's immediate expression; use a descendant combinator (plain whitespace) to reach one nested inside a `ConditionalExpression`/`LogicalExpression`.

**Confirmed recurring (TD37-S23, PR #450, 2026-08-31):** all 3 classes were rediscovered one at a time across 4 separate Codex review rounds while adding 3 new selectors (E2E-1/E2E-2/E2E-3) — despite class 1's own fix already sitting in the same file being edited, as `RAW_FETCH_SELECTOR`'s existing `window['fetch'](...)` handling (added for an earlier, unrelated selector, PR #375). Each round's finding was real and correctly fixed, but a systematic check against all 3 classes during the *first* pass would have caught most of them before ever pushing.

**Measure a new selector with the `Linter` API and read only its own messages — two traps made a first draft look like it worked (TD57-S17).** (1) Running the ESLint CLI over the tree with a throwaway config and counting every message counts `Unused eslint-disable directive` warnings too: they point at the comment line above an `<img>`, so a probe "hit" 18 files that were not matches at all while the real targets were missed. Filter by `ruleId` and the selector's own `message`, or run the selector through `new Linter({ configType: 'flat' }).verify(...)` on fixture strings the way `apps/web/shared/lib/eslint/restricted-syntax.eslint.spec.ts` does. (2) esquery does not match `:has(> A B)` (a child combinator followed by a descendant inside `:has`): the selector parses, matches nothing, and the spec for it fails in a way that looks like a typo. Use `:has(A B)` for "somewhere inside", or the sibling combinator `X ~ Y` when two markers must belong to the same element or object (`JSXAttribute[...] ~ JSXAttribute[...]`, `Property[...] ~ Property[...]`, written in both orders) so a nested element never pairs with a marker on its parent. Write the negative fixtures (a nested object, a render-prop element) before trusting the selector.


**Exemptions in `apps/web/eslint.config.js` are entries in `EXCEPTION_LISTS`, never hand-written blocks (TD51-S06).** `exceptionBlocks()` computes each exempt file's complete selector list from the lists that cover it (a list may lift a ban or swap a selector for one with a different message) and emits one block per distinct list, so a later block can no longer drop a ban the file should keep. A new exemption is a new entry or a new list there, plus a case in the matching `*.eslint.spec.ts`. **Before removing or narrowing a folder-level exemption, lint the tree with it gone and count every selector that fires:** removing the branded folders from the raw-control list would also have flagged 40 raw `<button>`s and 16 `<label htmlFor>`s that the same exemption had been lifting, a cost discovery missed and implementation found.

## Before a blind `Write` on a file believed to be new, grep for its expected exported symbols first

**A file's absence from the specific area you're currently working on is not proof of its absence from the repo.** The `Write` tool's own "must `Read` an existing file first" safeguard only tracks files *this agent session* has read — not actual on-disk state — so a file that already exists but was never `Read` in-session can be silently overwritten with no warning, no error, and no diff-conflict signal of any kind.

This is most likely to happen when a piece of shared infrastructure was built earlier (in an earlier story, or earlier in the same session) for one consumer's need, and a later task assumes — reasonably, but wrongly — that because *its own* area of the codebase has no wiring to that infrastructure, the infrastructure itself must not exist yet. Before creating a new file via `Write`, grep the codebase for the exact symbol names you're about to export — not just for wiring into the specific component you're currently touching.

**M21-S04 precedent, 2026-09-02:** `apps/web/shells/dashboard/model/resource-route.ts` (`matchResourceRoute`/`isResourceCreateRoute`) was blindly `Write`-created while investigating why the dashboard topbar showed the wrong title for a new section, on the reasonable-looking assumption that no such route-matcher existed (nothing in `topbar-route.ts`/`Topbar.tsx` referenced one). The file already existed from the section's original implementation and was already imported by `BottomNav.tsx` for an unrelated purpose (hiding the mobile nav on drill-down routes). The overwrite was functionally harmless only by luck — the rewritten logic happened to be equivalent, confirmed by `BottomNav.tsx`'s own spec suite still passing — but the overwrite of the sibling `.spec.ts` file silently dropped one of the original test cases, caught only by manually diffing against `git log --follow` after the fact, not by any automated check.


## Re-check a same-file documented invariant when extending an existing algorithm to a new dimension mid-PR

**When a bot review (or any mid-PR discovery) prompts adding a genuinely new dimension to an existing computation — not just fixing the one gap that was flagged — explicitly re-derive the new code against every invariant already documented for that feature area in the same doc file, not only the specific gap that triggered the change.** A sentence stating a general rule, sitting near the algorithm being extended, is a checklist item to verify the new code against — not ambient background reading that can be skimmed past because it predates the current change.

**The same applies when restoring a file to an older shape** (`git show <sha>^:<path>`): the old version predates every fix made since. Run `git log <sha>..main -- <path>` and re-derive the restored code against each one. (M25-S33: restoring the pre-S16 manifest handler brought back an unencoded slug in the by-slug path, a Critical that Codex found in round 4.)

This is easy to miss precisely because the invariant isn't new information — it was already read, understood, and even cited earlier in the same work session. The miss isn't "didn't know the rule," it's "didn't re-apply the rule to the specific new code path being written right now."

**M21-S03 precedent, PR #460 rounds 8–9, 2026-09-04:** `docs/DOMAIN_MODEL.md` already stated, before any resource-scoping work began on `AvailabilityService`, that "the tenant calendar is a hard outer boundary... a resource opening never bypasses a tenant-wide closure or extends beyond a tenant opening/window." Round 8 (prompted by a Codex finding that resource-scoped closures/openings were persisted but invisible to the availability calculator) extended `resolveEffectiveHours()` to be resource-aware — but the new code let *any* applicable opening, tenant-wide or resource-scoped, short-circuit past every closure check unconditionally, at every scope, violating the invariant that was already sitting in the same doc file the story's own discovery had loaded. Round 9's Codex review caught it one round later as a fresh Critical finding on code that had existed for exactly one round. The fix required resolving the tenant window first as a hard outer boundary (the original single-scope algorithm, unchanged), only then resolving a resource-level window within it, and intersecting — a design that was fully specified by the invariant that already existed before round 8 ever started.



## Before designing around a value or a case, find who can actually produce it

A permissive schema (`z.string()`), a doc line ("overridable per tenant"), or other code that copes with the case (the web app resolving `en-US`) is not evidence that the case exists. Trace the value to its writers: the provisioning input, the UI field (editable or read-only?), the callers that really send it. If nothing in the product can write it, do not build handling, a corrective migration or a backfill for it — at most a cheap defensive default — and say in the PR that the case is unreachable.

Precedent: a tenant's `localization.language` is set once, at provisioning, from its country (`pt-BR` or `en`) and is read-only in the Settings screen. A notification fix, a backfill migration and their tests were built for `en-US` tenants that cannot occur, then reverted; the field's doc said "overridable per tenant" while the screen showed it read-only. Before building, grep the UI field and the provisioning input, or ask. When a doc and the code disagree, the code wins and the doc is corrected in the same change. → `docs/TENANTS_SETTINGS_SCHEMA.md` § Localization Settings.

## A value one app produces and another parses lives once, in `@ikaro/types`

When the backend builds something the web (or the BFF) later reads back — an email link and the page that opens it, a query-string contract — write its builder and its parser **once** in `packages/types/src/` (pure functions, exported from `index.ts`, and from a `protocol/*` subpath for the backend) and import both ends from there, with a round-trip spec beside them: build then parse recovers every piece, and each malformed shape is rejected. `@ikaro/types` is the one package `apps/backend` and `apps/web` both depend on, and it already carries a few runtime helpers (`errors.dto.ts`, `zod-violation.ts`); `@ikaro/validation` is a dependency of the backend and the BFF but not of `apps/web`. Two hand-written copies of the same parameter names drift silently, and no test in either app can catch it because neither can import the other.

- This covers values that have a builder and a parser, not API responses: a use case's result type is the backend's own (`docs/ENGINEERING_RULES_BACKEND.md` § Layering inside `application/`).
- Only what both ends must agree on goes in the shared module. Validation that depends on the consuming page (checking a parsed service id against the services this tenant's page offers, or against the booking window) stays in the consuming app.
- Rebuild the package (`pnpm --filter @ikaro/types build`) before trusting a type-check in an app that imports a new export: apps resolve it from `dist/`.
- `/story-discovery` locks the module's location when a story's producer and consumer sit in different apps. A story that puts the builder in the consuming app while the producer lives elsewhere describes a contract nothing ties together. (M23-S44: `buildBookingDeepLinkUrl` and `parseBookingDeepLink`, raised as Codex's round-1 Critical.)

## Tenant access enforcement — the declarative choke points

> **BUILT** (Billing milestone): the HTTP gate (backend only; the BFF carries no gate since M25-S33) and the route detector are built (M25-S16), and the detector fails CI on a missing annotation (M25-S24), the cron runner is built (M25-S22), the event delivery gate and its declaration detector are built (M25-S21a); the web choke point is built (M25-S29; the staff, customer and hotsite surfaces are built too, M25-S30 and S31a). **Apply when:** you add a tenant-scoped route, an outbound event subscription (a notification handler included), a tenant-looping cron or a dashboard page / nav item. The access contract (fields, TTLs, fail-open) is `docs/DOMAIN_MODEL.md` § Entry point: `TenantAccessPort`; the behaviour is UC-120–UC-125 in `docs/USE_CASES.md`; the read routes are `docs/API_CONTRACTS.md` § Billing — Access Resolution and Suspended-State Effects.

A feature entitlement or the `SUSPENDED` state is checked at a few **declarative choke points**, never with an ad-hoc `if (tenant.hasChatbot)` inside a use case. Adding a sellable feature then means: add the `FeatureKey`, decorate its controllers, tag its subscriptions, and on the web (M25-S29) list it in `ALL_FEATURES_MAP` and map its dashboard route in `ROUTE_FEATURES` (`apps/web/shared/lib/billing/feature-registry.ts`; its spec fails on a `page.tsx` that is neither mapped nor deliberately ungated), add `dashboard.billing.locked.features.<KEY>.description` to both locales, and, for a hotsite module, its `HOTSITE_MODULE_FEATURE` entry (the editor then locks that module's panel by itself and the manifest omits it). For every other surface a feature owns, one entry in the registry that surface reads, never an `if` in the component: a button or link that leads to a hotsite section, the target's entry in `HOTSITE_LINK_TARGET_MODULE` (`@ikaro/types`, `packages/types/src/hotsite.ts`; keyed on the data fields that carry a target, so a new target is a compile error until mapped; the generic rule drops the button when that section's feature is unavailable, and the backend's layout rule and the editor read the same map), plus `NAVIGATION_CTA_REQUIRED_MODULE` for a header-button target that needs a module enabled; a public hotsite page, its row of `HOTSITE_PAGE_FEATURE` (`apps/web/features/platform/hotsite/feature-availability.ts`; the page asks `isHotsitePageAvailable` in its metadata and its body, and `hotsite-pages.contract.spec.ts` fails on a public page that is neither registered nor declared to have no feature of its own); a dashboard nav item, an entry of `DASHBOARD_NAV` (`apps/web/shells/dashboard/model/dashboard-nav.ts`, read by the sidebar, the bottom bar and the sheet through `resolveDashboardNav`; its feature comes from the `ROUTE_FEATURES` row, never from the entry); a customer-facing tab, `CUSTOMER_FEATURE_KEYS` (`@ikaro/types`, which the BFF customer reduction of `GET /v1/billing/access` reports) plus a feature-tagged item in `getCustomerNavItems`, and `redirectCustomerWithoutFeature(token, slug, '<KEY>')` first in every customer page the feature owns (`redirectCustomerWhenBookingUnavailable` instead on the recurring-reservations and availability-alerts pages, whose reads a suspended tenant refuses, so it also sends that tenant's customer to the bookings list; `customer-pages.contract.spec.ts` fails on a `my-account` page that is unlisted or does not call its guard before any read); what a suspended or feature-less tenant changes in the customer account, a capability of `resolveCustomerCapabilities` (`apps/web/features/customer/customer-capabilities.ts`, read through `useCustomerCapabilities()`), never a `tenantOperational` prop or an `if` in a component (a page provides the state it reads in its own render, `CustomerTenantAccessScope`, because the account layout is kept across client navigation); a section of Configurações, its `SETTINGS_SECTION_FEATURE` entry (`apps/web/features/platform/settings-locked-sections.ts`). `apps/web/shared/lib/billing/feature-surfaces.contract.spec.ts` and the manifest use-case spec loop those registries and fail until a feature owns a surface or is declared without one, so a forgotten step is a red test, not a review finding. What each actor then sees is `docs/ENGINEERING_RULES_FRONTEND.md` § A surface of a missing feature or a suspended tenant. Nothing in a use case.

1. **HTTP (backend only; the BFF is a pass-through)** *(built, M25-S16; the BFF gate removed, M25-S33)*. `@RequiresFeature(FeatureKey.X)` declares entitlement; the three decorators are defined once in `@ikaro/nestjs-http` (`tenant-access-decorators.ts`) and only the backend uses them, and the decision itself is `evaluateTenantAccess` plus the `SUSPENSION_POLICIES` table in `@ikaro/types` (the guard knows no feature or policy by name). `@SuspensionAccess(...)` declares the exceptional suspended-state policy of a route: `MANAGER_BILLING` (manager role only: the billing page and its routes, M26, and the read-only `GET /tenants/settings`, the read the dashboard shell makes on every page, so the billing page can render for a suspended manager, M26-S27; `PATCH /tenants/settings` stays `DEFAULT_DENY`), `STAFF_NOTICE` (staff and manager: the reads the suspended notice depends on, i.e. the self `GET /staff/me/status` check the BFF `ActiveStaffGuard` makes on every staff request), `CUSTOMER_HISTORY` (customer role only: own history reads, own loyalty reads, cancelling a future booking), `AUTH_TENANT_SWITCH` (any role: staff-tenants, both switch endpoints, the customer tenant list and the reads that feed it), `ANY_AUTHENTICATED` (reachable while suspended by any authenticated role; used by `GET /v1/billing/access`, the session read and the non-feature surface of the BFF-forwarded internal routes), `PUBLIC_MANIFEST` (the hotsite manifest and published list answer 200 for a suspended tenant), `PUBLIC_NONE` (public booking, lead-form and chatbot endpoints refuse) or `DEFAULT_DENY` (the explicit form of the default). The exceptional policies are role-scoped (e.g. `CUSTOMER_HISTORY` is customer-only). `@NoFeatureGate()` means **skip the entitlement check only**, never the suspension policy: it marks a route no feature owns, namely health, auth, webhooks, the `InternalApiGuard`-protected internal, cron, Pub/Sub-push and outbox-relay routes (built, M25-S20: the BFF forwards `X-Tenant-ID` and `X-Actor-Role` together on authenticated internal calls, so every `/internal/*` route also declares `ANY_AUTHENTICATED` and a suspended tenant's own calls, including the access read, still answer; cron, Pub/Sub-push, outbox-relay and backend health routes carry no `x-tenant-id`, pass through the guard and declare the same pair so the detector sees explicit metadata), and the access read itself. A request that carries no `x-tenant-id` has nothing to gate and passes through the guard. One global `TenantAccessGuard` reads the metadata with `Reflector`, asks `TenantAccessPort` and throws the typed errors (`BILLING_FEATURE_NOT_ENTITLED`, `BILLING_TENANT_SUSPENDED`). **Placement:** guards run *before* `RequestInterceptor` creates `RequestContext`, so the backend guard reads `x-tenant-id` from the request itself, never from `RequestContext`; it is a **Guard** (never an Interceptor, which does not run for a Guard-rejected request). **One authoritative gate (M25-S33):** the BFF carries no `@RequiresFeature` / `@NoFeatureGate` / `@SuspensionAccess` and no access check. Both layers decided from the same backend data, so a BFF check added no independent safety and cost 92 duplicate annotations, a second cache, a second fail-open path and stacked staleness; entitlement is a business rule and belongs to the service that owns the data. The BFF forwards the backend's typed `403` (`BILLING_FEATURE_NOT_ENTITLED`, `BILLING_TENANT_SUSPENDED`) unchanged, and the staleness bound is the backend cache alone (a suspension within 300 s, a reinstatement within 10 s). **A new BFF route needs no annotation; the backend route it calls does**, and a BFF handler that fans out to several backend routes is gated by all of them. A record-dependent exception — a customer may cancel a future booking but not open its detail — stays Booking domain policy, not a guessed route rule.
2. **Completeness is CI-enforced** *(built, M25-S16; it failed no build until every route was annotated, and has failed CI on a missing annotation since M25-S24)*. The `tenant-access-route-metadata` `architecture-check` detector requires explicit entitlement and suspension metadata (or `@NoFeatureGate`) on every **backend** tenant-scoped route (it scans the backend only since M25-S33). It has no warn mode: a missing annotation is an ordinary `architecture-check` error, like every other detector. A route without metadata defaults to entitlement-allowed and suspension-denied.
3. **Events** *(built, M25-S21a)*. `IEventBus.subscribe` takes an optional fourth `options` argument (`{ requires, skipWhenSuspended, skipWhenPurging }`); the gate is `GatedEventBus`, a decorator over the transport (`EVENT_BUS_TRANSPORT`) applied when a handler is registered, so the same code covers the pull, push and in-memory buses, and the runtime default is to run. The detector `event-handler-suspension-declaration` requires **every** `subscribe()` site to declare `skipWhenSuspended` explicitly, as an object literal with a literal `true` or `false`, so a forgotten flag fails CI; there is no exemption (the audit-log handlers declare `false`). A handler contains no access logic; the one exception is a subscription whose single transaction mixes an effect access must stop with one it must not (Loyalty's `BookingCompleted`), which declares `false` and decides inside its use case. **`skipWhenPurging: true` (M27-S21)** is the opt-in for a handler that writes tenant data or sends an e-mail while `skipWhenSuspended` is `false`: the gate acknowledges and drops the event of a tenant with a purge requested (`access.purging`), because a late event would otherwise recreate rows the purge already erased. It is the one place the gate **fails closed**: a lookup that throws or answers `degraded` throws `TenantAccessUnavailableError`, so the transport nacks and Pub/Sub redelivers (recovery: `docs/RUNBOOKS.md` § A message landed in a dead-letter topic). Audit-log, revalidation, dead-letter and purge-participant handlers never declare it, and `event-handler-suspension-declarations.spec.ts` classifies every `skipWhenSuspended: false` handler so a new one must pick a side. The full contract (fail-open rules, the exception's rationale and the rejected two-consumer split) is in `docs/ENGINEERING_RULES_BACKEND.md` § Billing (partly built) — provider webhooks, the access port, gated subscriptions and trigger jobs.
4. **Crons** *(built, M25-S22)*. A tenant-looping cron calls the shared `TenantJobRunner` (`shared/application/jobs/tenant-job-runner.ts`; composition, not a base class): it lists the active tenants and already excludes suspended and unentitled ones with `TenantAccessPort`'s two batch reads (never one `getAccess` per tenant). `scope: 'includingSuspended'` serves data-maintenance crons, `requires` takes one `FeatureKey` or a list (all-of), the schedule is an `isDue` predicate, and individual crons do not check. System-wide single-pass sweeps and the expiry-warning job sit outside the runner, and loyalty expiry keeps running during a suspension by decision (UC-121 O-L1, M25-S27); Billing's own jobs deliberately do not use the runner. The mechanics, the fail-once rule, the cleanup jobs, `NotifyExpiringPointsJob` and `mapSequentiallyIsolated`, and the checklist for a new cron are in `docs/ENGINEERING_RULES_BACKEND.md` § Adding a cron-published event, item 8.
5. **Notifications.** No gate of their own (UC-123): every email is sent by an event handler, so a suspended tenant's emails are stopped by the `skipWhenSuspended: true` declared on Notification's send handlers (item 3). Handlers that must run while suspended declare `false`: Billing's manager emails, the tenant-unavailable customer notice, `staff-invited`, the audit-log, state-sync and dead-letter handlers. There is no check in `BaseNotificationUseCase`, no `SKIPPED_TENANT_SUSPENDED` status and no template-level exemption flag (the story planned for it, M25-S23, was dropped: the subscription gate already runs at delivery time).
6. **Web** *(built, M25-S29)*. One route-to-feature registry (`apps/web/shared/lib/billing/feature-registry.ts`) feeds the dashboard nav (padlocked items that keep their href) and the section layouts. `loadDashboardShellContext` reads `GET /v1/billing/access` first (a failed read fails open), redirects a suspended manager to `/dashboard/billing` and a suspended staff member to `/dashboard/suspended` (`proxy.ts` cannot, the JWT carries no tenant status) and returns the locked features; each layout renders `<FeatureGate>`, which replaces `{children}` with the locked page on the server, so a locked feature's own page never runs. A page that needs the answer itself (Settings, for the Chatbot section) calls `fetchTenantAccess`, which React's `cache` shares with the layout.

**A tenant with a purge requested (M27-S03).** `purge_requested_at` makes `GetTenantAccessUseCase` answer the denied `SUSPENDED` shape with the internal marker `purging: true`, and `evaluateTenantAccess` denies it under **every** suspension policy (`MANAGER_BILLING` included): a purged tenant has no billing page to reach. Because the access lookup route is itself guarded, the BFF reads it with no `X-Tenant-ID` (`BackendHttpService.getWithoutTenant`); forwarding the header would have the guard refuse the lookup, and the caller would get that 403 (`recoverAccessLookup` rethrows a 4xx) instead of the denied access body. Two surfaces follow from the same denial: the public manifest is refused too, so the web's `fetchManifest` treats that `403 BILLING_TENANT_SUSPENDED` as the unavailable tenant (`notFound()`, as UC-134 A1 already does once purged), and the BFF's `GET /v1/billing/access` carries `@AdmitTenantDenial()`, which has `ActiveStaffGuard` admit the one `BILLING_TENANT_SUSPENDED` its staff-status call (which carries the tenant header) gets back, so the denied access body is not turned into a 403; a deactivated staff member and every other error are still refused. A new selector over `billing.subscriptions` that works on a tenant (a job, a sweep, a price read) adds `purge_requested_at IS NULL` beside `NOT exempt`.

**Gate points per feature (what the enforcement stories must annotate).** The exact routes are the ones annotated in the controllers; the `tenant-access-route-metadata` detector enforces completeness.

| Feature | Gate points |
|---|---|
| `HOTSITE` | hotsite config / manifest / publish routes, public hotsite pages, the `published-hotsites` list, sitemap, robots |
| `BOOKING` | every Booking controller (bookings, services, resources, schedule closures / openings), guest booking, booking event handlers that send notifications, booking crons, the recurring-booking-schedule controllers and the renewal reminder cron (`cron-booking`), the availability-alert controller, its matcher and notification |
| `LOYALTY` | the earning half of `BookingCompleted` (the handler always runs; `CompleteBookingLoyaltyEffectsUseCase` reads the tenant's access, so a discount already spent is still settled), `POST /v1/loyalty/redeem` (BFF; the backend route is `/loyalty/redeem`, `/v1` exists only on the BFF), balance / history reads (read-only while suspended), the expiry and expiry-warning crons (the expiry sweep is system-wide and keeps running by decision, UC-121 O-L1; the warning job isolates each tenant itself outside `TenantJobRunner`, and its email is stopped by the `skipWhenSuspended: true` on the points-expiring handler: `docs/ENGINEERING_RULES_BACKEND.md` § Adding a cron-published event, item 8) |
| `CHATBOT` | public chat endpoints (`POST /v1/public/platform/chatbot/messages` → `SendChatMessageUseCase`, and `GET …/chatbot/status`), the settings panel, tier → caps resolution |
| `LEAD_FORM` | public submission endpoint, public config, manager list / config routes, the retention cron |
| Cross-cutting | the event delivery gate (`GatedEventBus`; every `subscribe()` must declare a literal `skipWhenSuspended`, enforced by the `event-handler-suspension-declaration` detector; it also covers every notification send handler), the tenant-scoped cron helper |

**Risks to watch.** The event gate is a decorator over the shared event bus (built, M25-S21a); `event-bus.module.integration.spec.ts` guards its wiring against the dependency loop; a public route reaches the backend for a suspended tenant (answered from its 10 s suspended cache) instead of being refused at the BFF.

## A rule the story calls "rejected" is enforced by the use case itself, with the same schema the HTTP route uses

An acceptance criterion such as "negative, fractional, zero and empty input are rejected" holds for a direct caller only if the **use case** checks it. A route-level Zod schema alone leaves every other caller (a job, a handler, a spec) unguarded; Codex raised exactly this as a Critical in M25-S12. Parse the input with the route's own exported schema inside `execute()` and throw a typed domain error, so one definition covers both. Use `z.number().multipleOf(1)`, not `.int()`, when a fraction must derive `VALUE_OUT_OF_RANGE`: `.int()` produces a different issue code. A domain error shared by a route and a direct caller maps in `src/shared/http/<name>-error.mapper.ts` (see `docs/CI_TRAPS.md` § A shared domain error needs its mapper in `shared/http/`).

## architecture-check detectors — the rules an agent trips while writing code

`pnpm architecture-check` runs these detectors on every CI run, over the whole codebase. Each fails with its own message; the list is here so the rule is known before the first failure. (Moved here verbatim from `.copilot/context.md` §7 so that file keeps one line.)

- **`entity-builder-pk-uuidv7-default`:** every TypeORM UUID-PK entity's builder defaults the key to `uuidv7()`.
- **`test-builder-coverage`:** every TypeORM entity has a builder in `src/test/builders/<context>/`.
- **`test-catalog`:** every integration, component and Playwright spec starts with `// @tier` (a Playwright spec also `// @area`), `scripts/test-areas.json` paths match a file, its areas are the ones in `docs/TEST_CATALOG.md`, and no suite holds more `critical` specs than `criticalLimit` allows.
- **`use-case-input-naming`, `use-case-result-naming`:** a use case's `execute()` input and output types are named `{ClassName}Input` and `{ClassName}Result`. `ClassName` includes the `UseCase` suffix (`GetFooUseCaseInput`, never `GetFooInput`).
- **`bff-controller-inline-type`:** BFF response types and Zod schemas live in sibling `.types.ts` / `.schemas.ts` files, never inline in the controller.
- **`no-jest-fn-for-repository-or-port`:** never stub a port-typed constructor parameter with `jest.fn()`; use an `InMemoryXxx` double.
- **`vo-construction-validation`, `closed-enum-registry`:** value-object normalization is reachable, and closed-enum mirrors stay consistent.
- **`error-mapper-coverage`, `shared-vo-error-mapper-coverage`, `error-prototype-chain`:** every domain error maps to an HTTP status, and `instanceof` stays safe.
- **`aggregate-primitive-vo`:** shared value objects replace primitive aggregate fields.
- **`test-harness-registration`:** the integration test-data harness stays in sync with entities and migrations.
- **`jest-cache-directory`:** every Jest config and every project in it resolves (`jest --showConfig`) to a `cacheDirectory` under the base of `jestCacheDirectory('<package>')` in `scripts/jest-cache-directory.cjs`, so no Jest cache falls back to a RAM-backed `/tmp`. → `docs/ENGINEERING_RULES_TESTING.md` § Where the Jest cache lives
- **`english-names`:** every path, i18n key (judged by its last segment, excepted by its full dotted path), test id (`data-testid` / `testId` with a literal value) and name that a `.ts`/`.tsx`/`.js`/`.jsx`/`.mjs`/`.cjs` file declares (function, class, interface, type, enum, variable, `export { … }` specifier) under `apps/` and `packages/`, and every path under `journeys/` and `prototypes/` (paths only; old `journeys/*/prototypes/` folders excepted until migrated), is English: a closed Portuguese word list in `architecture-policy.json` (`englishNames.portugueseWords`), matched as whole words after splitting camelCase, acronyms and hyphens. The source is parsed, so strings, comments and test copy are never read; parameters, properties and class members are not judged. A name that predates the rule is an exact-path, exact-name exception with a rationale, an owner and a review date, and an exception that matches nothing fails, so a rename removes its entry. `scripts/english-names-check.sh` runs this detector alone. → `docs/ANTI_PATTERNS.md`
- **`tenant-access-route-metadata`:** every backend route declares its entitlement and suspension policy.
- **`event-handler-suspension-declaration`:** every `eventBus.subscribe()` passes a literal `{ skipWhenSuspended }`: `true` on a handler that sends something outbound, `false` on audit-log, state-sync and Billing handlers.
- **`transactional-save`, `transactional-io`:** in `contexts/*/application/**/*.use-case.ts`, every repository `save()` is textually inside the `txManager.run()` callback; and no call to a port registered in the policy's `ExternalSideEffectPort` registry (the cross-service I/O ports) runs inside it. Network I/O through a port not in that registry is not caught by this detector (`docs/ENGINEERING_RULES_BACKEND.md` § Transactions).
- **`unsafe-use-existing`, `reverse-di-alias`, `global-module-export-pairing`:** no `useExisting` that targets a class which is also registered as its own provider; no `{ provide: SomeClass, useExisting: FUNCTIONAL_TOKEN }` (a class token redirected to a functional one); and a `@Global()` module exports every provided token that is injected outside the module's own file.
- **`vo-create-no-bare-error`:** a shared value object's `create()` throws its own typed domain error, never a bare `Error`.
- **`ikaro-types-drift`:** the interfaces in `apps/web`'s transport files (`features/**/api/**`, `features/*/api.ts`, `features/*/api.server.ts`, `shared/lib/api/**`, `shared/types/**`) agree with `@ikaro/types`, over the full codebase, not only the diff.
- **`domain-event-audit-coverage`:** every domain event has a line in its context's audit-log handler.
- **`lock-catalog-coverage`:** every lock port method is catalogued in `docs/LOCK_CATALOG.md`.
- **`catalog-coverage`:** every `apps/web/shared/components/ui/*.tsx` and `shared/components/hotsite/*.tsx` has a catalog entry (its path in an `entries/*.entry.ts` `codePaths`), is a row of `packages/architecture-check/catalog-coverage-baseline.json` (today's gaps; the file only shrinks) or has an exact-path `catalog-coverage` exception; an entry never names a missing file; and a covered component that changed against `git merge-base HEAD origin/main` changes together with its `.entry.ts` or `.stories.tsx`. In CI an unresolvable base fails the run (`fetch-depth: 0`). → `docs/DESIGN_SYSTEM.md` § 15. Catalog entries
- **`journey-integrity`:** journey manifests are valid and their generated files are current; a prototype page is listed in a manifest (or is a row of `packages/architecture-check/journey-integrity-baseline.json`, which only shrinks; a `built` or `retired` journey may hold unlisted pages); relative links under `journeys/` and `prototypes/` resolve; new prototype paths are English; and a file under `prototypes/`, or added under `journeys/`, has no hand-written colour and no pasted shell. Existing `journeys/` files are not judged for colour or shell. Stage a moved file (`git add`) before running it, or it counts as new. → `docs/DESIGN_SYSTEM.md` § 7
- **`occupancy-release-choke-point`:** resource occupancy is released only through its choke point.
- **`doc-link-integrity`, `doc-orientation`:** doc pointers resolve, and every doc has its `When to load` / `Tags` header.
- **`doc-detector-citations`, `doc-size-annotations`:** a detector id written next to the word "detector" is a rule the run prints (use the id from the `[architecture-check] <id>:` line, never a source-file name), and a `N KB` figure in `.copilot/context.md` stays within about 8% (at least 2 KB) of the doc's real size. Scope: the citation check reads `docs/` (not `docs/discovery/`), `.claude/commands/` and `.copilot/context.md`, skips fenced code blocks, and only sees an id written next to the word "detector" or "detectors"; the size check reads `.copilot/context.md` only.
- **`skill-mirror`:** every `.claude/commands/<name>.md` is byte-identical to `.agents/skills/<name>/SKILL.md`; after editing a command run `bash scripts/codex-skill.sh` and commit both.
- **`agent-context-file`:** guards `.copilot/context.md` itself (deleted gate, broken pointer, PR number or ISO-date literal, section budget, divergent `CLAUDE.md` / `AGENTS.md` / `gemini.md` symlink).

## A new `architecture-check` detector must be decidable from source text, and its corpus comes first

A detector reads source text, so it can only enforce a rule whose truth is visible there. A rule that depends on what a handler does, how state flows or what the component renders at runtime (whether a dialog unmounts on close, whether a gate can stay true while a value clears) is not decidable from the source: each narrowing of the check moves its boundary and the next reviewer finds the new edge. That rule is documented and enforced by a test that runs the component (`docs/ENGINEERING_RULES_TESTING.md` § A test of a dialog's exit), not by a blocking scan (a source-text check for it was written, narrowed over four review rounds and closed unmerged).

Before writing a detector:
1. **Say whether the rule is decidable from source, in one line.** If it is not, write the runtime test instead.
2. **Fix the corpus first, from the real tree and the history:** the files or snippets it must flag (the defects that motivated it, restored from git) and the valid code it must not flag (the shapes already in the tree that look similar). The detector is done when it flags the first set and none of the second, in both directions, and that corpus is its tests. A counterexample outside the corpus and outside the stated scope is a documented limit, not a defect.
3. **State the known limits in the PR body and the detector's doc comment**, never "no false positives" or "catches every": an unqualified claim invites the next review to hunt for the counterexample.
4. **A blocking detector has no false positives on the real tree and says what it cannot see.** If it can only be made precise by guessing, make it advisory or drop it.

