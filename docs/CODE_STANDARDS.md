# Code Standards — Ikaro

> **When to load:** writing or reviewing any TypeScript: strictness, repository signatures, controllers, domain errors, naming, value objects, events, Zod validators and Next.js component rules; code skeletons are in `docs/AGENT_PATTERNS.md`.
> **Tags:** agent-process, backend, bff, web

Detailed mandatory rules for all TypeScript code. CLAUDE.md §7 holds the condensed summary; this file is the authoritative reference. Load when writing new code or reviewing standards.

---

## TypeScript

- `strict: true` — no `any`, no `@ts-ignore`, and no file- or block-level ESLint suppressions. A rule-specific `eslint-disable-next-line`/`eslint-disable-line` is allowed only when it is limited to the smallest possible scope, names the exact rule, and includes a concrete justification; recurring or architectural exceptions must also be recorded in `packages/architecture-check/architecture-policy.json` with an owner and review/expiry date. Fix the underlying issue when a clean alternative exists.
- Functions ≤ 40 lines (`.ts`); ≤ 200 lines for `.tsx` component functions (JSX markup counts as function body under ESLint's `max-lines-per-function` — not the same complexity signal as equivalent-length imperative logic). Files ≤ 300 lines (supersedes the earlier "classes ≤ 200 lines" framing — ESLint's `max-lines` measures files, not classes, and this codebase is predominantly one-class/one-use-case-per-file already; see TD37-S05). A domain aggregate or other file with a documented reason further splitting would hurt cohesion or reintroduce a known incident (e.g. `booking.aggregate.ts`, `service.aggregate.ts`) may carry a reviewed `max-lines`/`max-lines-aggregate` exception in `packages/architecture-check/architecture-policy.json` instead of being force-split — `max-lines-per-function` still applies to these files regardless. **Plan the split up front:** once a panel/page component nears ~150 lines, extract sub-components into their own files (each with its `.spec.tsx`) *before* adding more — the 200-line function and file-length limits (the file cap was then 250) forced four mid-change extraction detours in M22-S04, each costing a re-lint and re-test cycle.
- No raw SQL outside repository adapters
- DI everywhere — no `new SomeRepository()` in services

---

## Repository signatures (mandatory)

Every repository port exposes `findById(id, tenantId)`, `findAllByTenant(tenantId, filters?)` and `save(entity)`. → the full port skeleton and its exact signatures: `docs/AGENT_PATTERNS.md` § 1. Repository Port.

**Not enforced today:** most ports declare only the methods a caller needs (e.g. `customer-repository.port.ts` has no `findAllByTenant`). Every tenant-scoped method still takes `tenantId`.

---

## Controller rules

- Controllers call use cases only — zero business logic
- Validate all external controller input with a DTO/pipeline at the boundary. Prefer `ZodValidationPipe` on `@Body()` and `@Query()` over raw `@Body('x')`, `@Query('x')`, or `@Param('x')` reads when the endpoint accepts structured input.
- No direct cross-context calls — data flows through events, BFF, or port+adapter
- No barrel `index.ts` in `ports/` or `shared/domain/` — import from the specific file. ESLint `no-restricted-imports` enforces this. Test builder barrels (`src/test/builders/`) are the only exception.
- Guards for a single context's endpoints: `src/contexts/<context>/infrastructure/guards/`. Cross-cutting guards only in `src/shared/guards/`.
- All configurable values read from `tenants.settings` — never hardcoded.
- Every new REST endpoint must have a corresponding request block in `apps/backend/http/<context>/<resource>.http` — happy path, all 4xx cases, edge cases.

---

## Domain error contract (mandatory)

Before writing any use case, define failure modes in `domain/errors/<context>-domain.error.ts` and register them in `infrastructure/http/<context>-error.mapper.ts`.

- Use cases throw domain errors for every non-happy-path condition.
- Never return `null`/`undefined` to signal not-found.
- Never throw `HttpException` from a use case.
- Never return a Result/Either type.
- Controller method = one line: `return this.useCase.execute(dto).catch(mapXxxError)`.
- **Controller early-exit guards:** use `return Promise.reject(new HttpException({...}, status))` — not `throw`. A synchronous `throw` bypasses the `.catch(mapXxxError)` chain when the method returns `Promise<T>`.

**Domain error base class (mandatory):** every context's `XxxDomainError extends Error` must call `Object.setPrototypeOf(this, new.target.prototype)` in its constructor — `instanceof` fails without it. → the skeleton: `docs/AGENT_PATTERNS.md` § 2. Domain Error Class.

---

## Naming conventions (mandatory)

| Artifact | Pattern | Example |
|---|---|---|
| Use case input type | `{ClassName}Input` — full class name incl. the `UseCase` suffix | `ApproveBookingUseCaseInput` |
| Use case result type | `{ClassName}Result` — full class name incl. the `UseCase` suffix | `ApproveBookingUseCaseResult` |
| HTTP request body/query schema | `{Action}Schema` + `{Action}Dto` | `ApproveBookingSchema`, `ApproveBookingDto` |
| Zod schema | `{Action}Schema` | `ApproveBookingSchema` |
| Public hotsite response type (`@ikaro/types`) | `Hotsite<Resource>Response` / `Hotsite<Resource>ListResponse` | `HotsiteManifestResponse`, `HotsiteServiceResponse` / `HotsiteServiceListResponse` |

Both `{ClassName}Input` and `{ClassName}Result` (`ClassName` is the full class name including the `UseCase` suffix, e.g. `ApproveBookingUseCaseInput`) are defined in the use case file. HTTP Zod schemas stay in `dtos/` and are **not** reused as use case input types — the controller validates HTTP input with the Zod schema, constructs the `{ClassName}Input` (adding context-derived fields), then calls `execute(input)`.

- Never `*RequestDto`, `*InputDto`, `*Info`.
- One `{ClassName}Input` per use case. Use cases with genuinely no input (e.g. global scheduled jobs) may keep `execute()` with no arguments — do not create a dummy `{}` type.
- When a path param must be combined with a request body, merge them into the `{ClassName}Input` — the controller assembles it from `@Param`, `@Body`, and `RequestContext`.

---

## Comments and abstraction discipline (mandatory)

- **Default to no comments.** Well-named identifiers already say *what* the code does. Add a comment only when the *why* is genuinely non-obvious — a hidden constraint, a subtle invariant, a workaround for a specific bug, behavior that would surprise a reader. Never restate what the code visibly does, and never a comment referencing the current task/story/ticket ("added for M0X-SYY", "fix for #123") — that belongs in the commit message, not the source.
- **No speculative abstraction.** Don't add a pattern, interface, or extension point the current task doesn't need on the assumption a future task might. A bug fix doesn't need surrounding refactoring; a one-shot operation doesn't need a reusable helper. Three similar lines beat a premature abstraction. Extract only once a second real caller exists (see `docs/BFF_ARCHITECTURE.md`'s "second mapper function" convention for the canonical example of this threshold).
- These two rules apply identically regardless of which agent/tool authors the code — Claude, Codex, or a human — since neither is enforced by a linter.

---

## Domain events (mandatory)

- **Aggregate-driven events:** Aggregates record events via `this.addDomainEvent()` inside their domain methods — including system-initiated factory methods. A use case never flushes them: the aggregate's TypeORM repository drains `clearDomainEvents()` into the outbox as the last step of `save()`, inside the same transaction (`docs/ENGINEERING_RULES_BACKEND.md` "Aggregate domain events → outbox (repo auto-flush)"). A use case whose aggregate method changes no state and has nothing to write calls `IDomainEventPublisher.publishPending(aggregate)` inside its `txManager.run()` instead of a `save()` (`docs/ENGINEERING_RULES_BACKEND.md`, the event-only paragraph of that section). Non-aggregate events (cron jobs, consumer re-emits) call `outboxPublisher.publish()` inside their own `txManager.run()`.
- **Never** construct or publish events directly from a use case.
- **`correlationId`** — the **controller** reads it from `RequestContext.correlationId` and passes it as `dto.correlationId`. Use cases receive it via the input DTO and must never inject `RequestContext` or call `uuidv7()` to generate it. For `/internal` routes (no RequestContext), the controller reads the `x-correlation-id` header that `CorrelationMiddleware` set (`@Headers('x-correlation-id')`) and includes it in the DTO.
- **Domain events belong in the publishing context.** `StaffInvited` in `staff/domain/events/`, not in `platform/`. Duplicate class definitions cause SonarCloud failures.
- **Thin vs fat events:** if data is persistently stored on the entity, the event carries only the ID. If data is transient (not stored, or represents point-in-time state), it must be in the payload.

---

## `/internal` routes and RequestContext

`/internal` routes skip `RequestInterceptor` — `RequestContext` is never populated for them. → `docs/ENGINEERING_RULES_BACKEND.md` § `/internal/` routes are pre-auth only

`RequestModule` is **not** `@Global()`. Every module whose controller injects `RequestContext` must import `RequestModule` explicitly.

---

## Zod v4 validators

Use `z.uuid()` and `z.email()` — **never** `z.string().uuid()` / `z.string().email()`. The chained forms are deprecated in Zod v4 and flagged by SonarCloud (S1874). The same applies to `z.url()` instead of `z.string().url()`. `z.uuid()` rejects UUIDs that are not RFC 4122 compliant, so test fixtures must use a compliant one such as `'10000000-0000-4000-8000-000000000001'`. ESLint enforces the `.uuid()`/`.email()` chains (`ZOD_UUID_SELECTOR` / `ZOD_EMAIL_SELECTOR` in `packages/config/eslint-base.js`); nothing selects `.url()`, so that one is a review rule.

---

## Random IDs / nonces

Use `node:crypto`'s built-in `randomUUID()` for a bare random-ID need (nonces, one-off tokens) — no new dependency required. Reach for the `uuid` package's `v7()` only when time-ordering/sortability actually matters (event IDs, correlation IDs propagated through `DomainEvent`s). Don't add `uuid`/`@types/uuid` to a package that only needs the former (M17-S32 review, 2026-07-19).

---

## Default parameters

Default parameters must come **after** required parameters (SonarCloud S1788 MAJOR).

```typescript
// ❌ WRONG
create(name: string, slug: string, timezone = 'America/Sao_Paulo', adminEmail: string)

// ✅ CORRECT
create(name: string, slug: string, adminEmail: string, timezone = 'America/Sao_Paulo')
```

---

## Value objects — normalization boundary (mandatory)

VOs are the single normalisation boundary for their input type. When the DB returns an unexpected format (e.g. PostgreSQL `time` columns return `HH:MM:SS`), fix the VO's `create()` to normalise it — never add `.slice()` or format-stripping inside repository `toDomain()` mappers.

`TimeOfDay.create('09:00:00')` normalises to `'09:00'` — follow this pattern for any new VO.

---

## PhoneNumber HTTP format

HTTP request bodies (`contactPhone`, customer `phone`) must send strict E.164 format, prefix required (`+5531999999999` ✓, `31999999999` ✗). `PhoneNumber.create()` (`apps/backend/src/shared/value-objects/phone-number.vo.ts`) validates via `isValidPhoneNumber` from `@ikaro/validation` and throws `PhoneNumberValidationError` on anything else — it does not strip characters or accept a digits-only payload. HTTP bodies go through `ZodValidationPipe` and will 400 if the `+` prefix is missing.

---

## Locale and display

- Customer-facing copy (emails included) lives in `packages/i18n/locales/{pt-BR,en}` and follows the tenant language
- Money and date display follow the tenant's localization (e.g. `R$ 1.234,56` for BR)
- Domain error messages are **English only** — pt-BR copy from UC specs is frontend UI copy, never in domain error constructors.

---

## Next.js (`apps/web`): Server vs Client Components for `next-intl`

`useTranslations()` (imported from `'next-intl'`, not `'next-intl/server'`) works fine in **Server Components**. The package ships a dedicated `react-server` build, resolved automatically by Next.js's bundler for any file with no `'use client'` directive — calling the hook does **not**, by itself, require the component to be a Client Component.

Only add `'use client'` when the component has a genuine client-only need:
- State or effects (`useState`, `useEffect`)
- Browser-only APIs — event handlers, `window`, `localStorage`, client-side `fetch` on mount
- A **Context-based hook**, e.g. `useFormatting()` (`FormattingProvider`) — React Context only works inside a Client Component subtree, regardless of what the hook itself does

**Default hotsite/SEO-facing module components to Server Components** — smaller client bundle, no behavior change for translation, and they remain just as testable: Vitest/RTL doesn't honor the `'use client'` directive at all (Vite resolves the client `next-intl` build either way), so `renderWithIntl()`'s `NextIntlClientProvider` wrapper satisfies `useTranslations()` in tests regardless of which build actually ships in production.

**Worked example (TD02-S09):** `ServiceListModule`, `GalleryModule`, `GalleryItem`, `TestimonialsModule`, `ContactModule`, and `Unavailable` only called `useTranslations()` — no state, no effects, no Context — so they're Server Components. `ConfirmationStep`/`BookingSummaryCard` (from TD02-S07) *do* need `'use client'`, but because they call `useFormatting()`, not because of translation — don't generalize "this component needed `'use client'`" into "translation requires `'use client'`" without checking *why* it actually needed it.

`GalleryGrid`, `TestimonialsCarousel`, and `HotsiteAuthBar` correctly keep `'use client'` — they have real interactivity (lightbox/carousel state, client-side data fetching) independent of translation.

When in doubt, verify against the real dev server (`pnpm dev`), not just by reading next-intl's docs or package exports — confirm the page actually renders with zero console errors for at least one BR and one non-BR tenant before relying on the assumption.

## Next.js (`apps/web`): explicit return types on component functions (mandatory)

Every component function — exported or internal helper, `function Name(...)` declaration style — must declare an explicit return type: `React.JSX.Element` for components that always render, `React.JSX.Element | null` for ones with an early-return empty state (e.g. `GalleryModule`/`TestimonialsModule` returning `null` when their data array is empty).

**Lint enforcement is partial — don't rely on it alone.** `@typescript-eslint/explicit-module-boundary-types` in `apps/web/eslint.config.js` only checks `**/*.tsx` declarations that are actually `export`ed; it does not flag a missing return type on a non-exported internal helper component (e.g. a small sub-component defined above the file's main export). The convention above still applies to those — catch a missing one in code review, the same as any other style rule ESLint doesn't cover.

**Exception — Next.js App Router special files are excluded** (`page.tsx`, `layout.tsx`, `loading.tsx`, `error.tsx`, `template.tsx`, `default.tsx`, `not-found.tsx`, `global-error.tsx`): their default-export shape is already validated by Next's own type generation (`.next/types`) against `PageProps`/`LayoutProps` — annotating them manually fights that contract rather than reinforcing it. This is the same boundary the testing rules already draw (page/layout are Playwright-only, never unit-tested).

## Next.js (`apps/web`): dialog and submit-handler conventions

- A modal sheet or dialog in the dashboard or account shells is built on `ui/dialog` (Radix), never a native `<dialog>` with a hand-written focus trap; booking action sheets go through `BookingActionSheetShell`. The branded hotsite lightbox is the one native `<dialog>` left (`shells/hotsite/components/GalleryGrid.tsx`). → `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives
- Web submit handlers should type the event as `SubmitEvent<HTMLFormElement>` rather than deprecated `FormEvent<HTMLFormElement>`. SonarCloud flags the older type and the newer type matches native form submission semantics.

## Next.js (`apps/web`): localization-driven fields (address, phone, currency, dates)

Any screen or component that renders or edits an address, phone number, currency amount, date, or time must derive its **labels, input masks, and validation rules** from the tenant's own localization settings (`tenant.settings.localization.countryCode`) — never hardcode a pt-BR/en assumption or a fixed format string. A screen built against one country's conventions silently breaks (or worse, silently accepts invalid data) the moment a tenant in a different country is onboarded.

- **Address fields** (street/number/complement/neighborhood/city/state/postal code): source field labels, the postal-code mask/placeholder, the postal validation regex, the state pattern/max length, and whether a neighborhood field applies from `countrySpec(countryCode).address` (`@ikaro/i18n`). These labels are **not translated** — they're fixed per country by design (see `AddressSpec` in `packages/i18n/src/country-defaults.ts`); don't add them to `packages/i18n/locales/*/web.json`.
- **Postal-code lookup**: when `countrySpec(countryCode).address.lookupService === 'viacep'`, auto-fill street/neighborhood/city/state once the input reaches 8 digits, via the shared `apps/web/shared/lib/address/` port + adapter (`AddressLookup` / `viaCepAddressLookup`). Inject the adapter as a component prop defaulting to the real adapter, so a test double can be swapped in — see `SettingsForm.tsx`'s `addressLookup` prop or the booking flow's `AddressFields.tsx`.
- **Phone fields**: component state holds only the local digits; the country's dialing prefix (`countrySpec(countryCode).phonePrefix`, e.g. `+55`) is a fixed adornment shown beside the input, never typed by the user. Format the input as the user types with `formatPhoneForDisplay`/`sanitizePhoneInput`/`phonePlaceholder` (`apps/web/shared/utils/phone-format.ts`), and build the full E.164 value only at submit time with `buildContactPhone` (`apps/web/shared/utils/contact-phone.ts`). The backend's shared `PhoneNumber` VO (`apps/backend/src/shared/value-objects/phone-number.vo.ts`) requires strict E.164 (`+<prefix><digits>`) — a digits-only payload with no prefix fails validation.
- **Currency/date/time formatting**: use `useFormatting()` (`FormattingProvider`) — never a hardcoded `Intl` call or a fixed format string. A long date of an INSTANT (a booking start, a deadline) uses `formatDateLong`, which follows the tenant time zone like `formatTime`, so a date and a time printed together describe the same moment. A date-only day built by `utcDateFromISO` or `parseDateKey` uses `formatCalendarDateLong`, which is pinned to UTC so the day never shifts. Never pass one kind of value to the other function.
- Grep `apps/web/shared/lib/address/` and `apps/web/shared/utils/phone-format.ts` before writing a new address/phone implementation. The booking flow (`AddressFields.tsx`, `PersonalInfoStep.tsx`) and the dashboard settings form (`SettingsForm.tsx`) already share this infrastructure — a third bespoke implementation is exactly the anti-pattern this rule exists to prevent.

## Next.js (`apps/web`): shared data fetch between `generateMetadata()` and the page/layout body

A Server Component's `generateMetadata()` that needs the same data as the page/layout body must share one fetch, not re-fetch independently. Next.js does not deduplicate a plain `async function` data-fetcher across `generateMetadata()` and the component body on its own — only `fetch()` calls that keep the Next.js Data Cache enabled get that for free, and a per-request helper that explicitly disables it (e.g. `revalidate: isDev ? 0 : ...`, common in dev) gets no deduplication at all. Wrap the shared fetch function in React's `cache()` (from `'react'`) so every call site within one request shares a single result.

**M18-S03 precedent (2026-07-29):** `app/[slug]/layout.tsx`'s new `generateMetadata()` added a second, undeduplicated `fetchManifest()` call to a layout every customer `/my-account/**` route also shares — under CI's `next dev`, the two concurrent calls occasionally raced and one returned 404, intermittently rendering the global tenant-not-found page mid-test. Root-caused via the actual CI Playwright trace's page snapshot, not local reproduction — see `docs/CI_TRAPS.md`.
