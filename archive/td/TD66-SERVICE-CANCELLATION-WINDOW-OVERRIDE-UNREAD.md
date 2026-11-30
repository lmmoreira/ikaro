# TD66 — SERVICE-CANCELLATION-WINDOW-OVERRIDE-UNREAD

## Status

- **Type**: Technical Debt / Booking policy (editable setting with no effect)
- **Priority**: Medium (a manager can set a per-service cancellation window in the dashboard and nothing honors it; customers are cancelled against the tenant window instead)
- **Context**: Booking (customer self-cancel, list/detail read models), BFF, web service-policy form
- **Created**: 2026-11-29
- **Discovered**: TD63-S0 story discovery, while verifying the cancellation-settings documentation against the code
- **State**: ✅ Done — Story 0 implemented and merged via PR #861 (2026-11-30)
- **Related**: `archive/td/TD63-DOCUMENTATION-AUDIT-DRIFT.md` (the docs already describe the override as stored but not yet effective), `td/TD08-AUDIT-REMEDIATION-BACKLOG.md` (cancellation-boundary test coverage), `docs/USE_CASES.md` UC-007, UC-055, `docs/TENANTS_SETTINGS_SCHEMA.md` `cancellationWindowHours`

## Problem

`Service.bookingPolicy.cancellationWindowHoursOverride` is a real, persisted, dashboard-editable field that nothing reads on the cancellation path:

- Written and validated: `packages/validation/src/booking.ts:257` (`0–720`, nullable), `update-service-booking-policy.use-case.ts:100-110`, `typeorm-service-booking-policy.mapper.ts:20,41`, `service.entity.ts:63`, `service.types.ts:26`.
- Exposed: `packages/types/src/service.dto.ts:81`, `apps/bff/src/features/booking/services.types.ts:34`, and an editable input in `apps/web/features/booking/components/dashboard/services/PolicyConfirmationAndWindowCards.tsx:72-75`.
- Not read: `cancel-booking-as-customer.use-case.ts` (~31, ~70) takes a single `cancellationWindowHours` from its input, and the controllers (`booking-completion.controller.ts:105`, `booking.controller.ts:83,100`) pass only the tenant's current `settings.booking.cancellationWindowHours`. The same value feeds `cancellableUntil` in list and detail responses. The reschedule window, by contrast, does honor its own per-service override (`rescheduleWindowHoursOverride`, `reschedule-quote.helpers.ts`).

So a manager who sets "cancel up to 2 hours before" on one service sees no effect: customers are still held to the tenant window, and the cancel button and `cancellableUntil` use the tenant window too.

### Why this matters

A control that saves and shows a value but has no effect misleads the manager. The booking-policy form promises a per-service rule, and a customer can be refused (or allowed) a cancellation against a window the manager did not intend. The documentation now states the override is not yet effective (TD63-S0), but the behavior should match the form.

## Chosen approach

One story. Decisions locked in discovery (2026-11-29):

- **Honor the override** (the form, the validation and the docs all promise it); it is not removed.
- **Read live, no snapshot.** `docs/DOMAIN_MODEL.md` (Service booking policy), UC-007 and UC-055 A1 already say the cancellation and reschedule windows are evaluated against current values, so a policy change also affects existing bookings. No migration and no booking column.
- **Effective window per line** = `cancellationWindowHoursOverride ?? tenant cancellationWindowHours` (`??`, so an override of `0` means "cancellable until the start", the same as the tenant `0`). **A booking uses the largest effective window across its lines** (strictest notice). A basket of [2h override, service with no override] under a 48h tenant window gets 48h. This differs on purpose from the reschedule helper, which takes the largest *override* only and ignores a line that inherits.
- A line whose service is not found falls back to the tenant window.
- **Reschedule is unchanged**: a blank `rescheduleWindowHoursOverride` keeps inheriting the tenant window (what the code, UC-069 and `API_CONTRACTS.md` say). `DOMAIN_MODEL.md` and `DATABASE_SCHEMA.md` claim it inherits the cancellation override; that wording is corrected to match the code, not the code to the wording. Making reschedule follow the effective cancel window is a separate product decision, out of scope here.
- `cancellableUntil` is computed for every `APPROVED` row of a list, staff-scoped or customer-scoped, so every caller sees the same value.

## Stories

### Story 0 — Honor (or remove) the per-service cancellation window override ✅ Done

**Agent:** backend-ts (the BFF mapper and the web `canCancelBooking` rule already pass through and read `cancellableUntil`; neither changes)
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-006, UC-007, UC-055; `docs/TENANTS_SETTINGS_SCHEMA.md` `cancellationWindowHours` and § Updating Settings; `docs/BUSINESS_LOGIC_REFERENCE.md` booking cancellation and reschedule sections; `docs/DOMAIN_MODEL.md` Service booking policy and Booking; `docs/API_CONTRACTS.md` the booking list/detail response (`cancellableUntil`); `docs/ENGINEERING_RULES_BACKEND.md` § Layering inside `application/`; `docs/STORY_SCHEMA.md`
**Dependencies:** none
**Pattern:** plain composition — no named pattern applies. One pure resolver, `resolveEffectiveCancellationWindowHours(booking, overrides, tenantDefaultHours)` (`overrides` is a `Map<serviceId, number | null>`), in a new `booking-cancellation-window.helpers.ts` next to `reschedule-quote.helpers.ts`; the aggregate keeps taking a number, so `Booking.isEligibleForCancellation` and `cancellableUntil` keep their strict `<` boundary and signature. `CancelBookingAsCustomerUseCase`, `ListBookingsUseCase` and `GetBookingByIdUseCase` read the overrides through a new narrow method on the existing port, `IServiceRepository.findCancellationWindowOverrides(ids, tenantId): Map<serviceId, number | null>` (`SERVICE_REPOSITORY`, already provided by the booking module), beside `existsById` and `lockBookingModels`, which already read one column without hydrating the aggregate. Adapters: TypeORM (one `SELECT id, cancellation_window_hours_override`), the caching decorator (pass-through, never cached), the in-memory fake and the auto-degenerate test fixture. Chosen over reusing `findByIds` at PR review: `findByIds` hydrates the whole aggregate (about 7 queries) to read one number.
**Load:** one extra narrow primary-key query per request (`id` and the override column only), only for the distinct services of `APPROVED` bookings (a list page is bounded by its `limit`, max 100; a non-`APPROVED` row has `cancellableUntil = null` and needs none). Failure propagates (fails closed); the cancel check is still enforced server-side. No locks: the service read is plain and outside the transaction, like the tenant-window read today.
**Discovered:** 2026-11-29, TD63-S0 story discovery
**Root cause:** the customer-cancel use case and the list/detail read models take only the tenant window (`booking-completion.controller.ts:105`, `booking.controller.ts:83,100`); no code path reads `cancellationWindowHoursOverride`.

**Description:**

Make the per-service cancellation window effective. The effective window for a booking follows the locked rule in "Chosen approach", resolved in one place and used by the customer cancel check and `cancellableUntil` in list and detail; the web `canCancelBooking` rule keeps comparing against the returned `cancellableUntil`, so the three never disagree (`docs/USE_CASES.md` UC-007 and the web `booking-sections.ts` rule stay the same strict boundary: allowed while `now < scheduledAt − window`).

**Backend use case steps:**
1. Resolve the effective cancellation window for the booking from its lines' services and the tenant default, in the new helper next to the reschedule resolution (only for an `APPROVED` booking; the overrides come from one `findCancellationWindowOverrides` call).
2. `CancelBookingAsCustomerUseCase` uses it for the `APPROVED` eligibility check (its input field becomes the tenant default, renamed to say so); `ListBookingsUseCase` and `GetBookingByIdUseCase` use it for `cancellableUntil`. `PENDING` / `INFO_REQUESTED` stay always self-cancellable.
3. The controllers keep passing the tenant `settings.booking.cancellationWindowHours` as the default; the web rule continues to compare against the `cancellableUntil` the backend returns.

**Backend HTTP surface:** reuses the existing customer cancel endpoint and the booking list/detail endpoints; no new route (response values change).
**BFF endpoint spec:** none new; mapper unchanged apart from passing `cancellableUntil` through.
**Prototype references:** none
**New migration / i18n keys / env vars / feature flags:** none (the column exists, the read is live, and the form label "Cancelar até" already exists).

**Files to create/modify:** (verify each path at discovery)
- The narrow read `IServiceRepository.findCancellationWindowOverrides(ids, tenantId)`: `apps/backend/src/contexts/booking/application/ports/service-repository.port.ts`, `infrastructure/repositories/typeorm-service.repository.ts` (one `SELECT id, cancellation_window_hours_override`), `caching-service.repository.ts` (pass-through), `apps/backend/src/test/repositories/booking/in-memory-service.repository.ts` and `auto-degenerate-fixtures.ts` (+ the TypeORM unit and integration specs and the caching spec)
- `apps/backend/src/contexts/booking/application/use-cases/cancel-booking-as-customer.use-case.ts` (+ spec)
- `apps/backend/src/contexts/booking/infrastructure/controllers/booking-completion.controller.ts`, `booking.controller.ts` (+ specs)
- `booking-cancellation-window.helpers.ts` in `apps/backend/src/contexts/booking/application/use-cases/` (+ spec), next to `reschedule-quote.helpers.ts`
- `get-booking-by-id.use-case.ts`, `list-bookings.use-case.ts` (+ specs; the list use case gains the `SERVICE_REPOSITORY` dependency)
- `booking.controller.integration.spec.ts` (the `PATCH /bookings/:id/cancel-customer` and `GET /bookings/:id` blocks), `booking-lock-order.integration.spec.ts` (passes the renamed input)
- `apps/backend/src/contexts/loyalty/infrastructure/cross-context/loyalty-booking.adapter.ts` (+ spec): update the "unused placeholder" comment, which is no longer true (one extra narrow override lookup for an `APPROVED` booking)
- Docs sweep: `docs/USE_CASES.md` UC-007 (precondition and main-flow step 1) and UC-055 (step 5, A1), `docs/TENANTS_SETTINGS_SCHEMA.md` (`cancellationWindowHours`), `docs/DOMAIN_MODEL.md:315-316`, `docs/DATABASE_SCHEMA.md:484-485` (remove the "not yet effective" notes that TD63-S0 added, and correct the reschedule-inherits-cancellation-override wording to the tenant window), `docs/API_CONTRACTS.md` (`cancellableUntil`), `docs/BUSINESS_LOGIC_REFERENCE.md` (add the cancellation rule to the Booking section next to the reschedule rule), and grep `journeys/staff/prototypes/servicos/dev-notes.md` for the same note

**Acceptance criteria — product:**
- [ ] A service with a cancellation override lets a customer cancel an `APPROVED` booking of it until `scheduledAt − override`, and refuses after, regardless of the tenant window.
- [ ] A service with no override keeps using the tenant window.
- [ ] The cancel button, `cancellableUntil` and the server check agree for the same booking.
- [ ] A multi-service booking uses the largest effective window across its lines (an inheriting line counts at the tenant window).
- [ ] An override of `0` keeps cancellation allowed until the start.
- [ ] Staff-scoped and customer-scoped lists return the same `cancellableUntil` for the same booking.
- [ ] Reschedule behavior is unchanged.
- [ ] The documentation no longer calls the override "not yet effective".

**Acceptance criteria — technical:**
- Unit:
  - [ ] the resolution helper: override set, override null, override 0, a mixed basket [2h override, inheriting line at 48h] gives 48h, two overrides give the larger, a missing service falls back to the tenant window
  - [ ] `CancelBookingAsCustomerUseCase` honors the override on both sides of the boundary (strict `<`), with an override shorter than and longer than the tenant window
  - [ ] `ListBookingsUseCase` and `GetBookingByIdUseCase` return `cancellableUntil` from the effective window and read the overrides once per request, only for `APPROVED` rows
- Integration:
  - [ ] `PATCH /bookings/:id/cancel-customer` through the real controller with a service override that differs from the tenant window: refused after the cutoff, allowed before it
  - [ ] `GET /bookings/:id` and `GET /bookings` return a `cancellableUntil` that matches the same override
- Tenant isolation:
  - [ ] Tenant A's service override never applies to Tenant B's booking; a Tenant B customer cancelling a Tenant A booking is refused (404/403 as today)
- E2E:
  - [ ] none — covered by unit and integration (the web rule reads `cancellableUntil`)
- [ ] "PENDING/INFO_REQUESTED stay always self-cancellable" has a named test pinning it with an override set (extends the existing cases at `cancel-booking-as-customer.use-case.spec.ts` lines ~208 and ~223)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

## Self-dry-run findings

- **Premise verified (2026-11-29):** `grep -rn cancellationWindowHoursOverride apps packages` finds only the write path, the DTOs, the form and the mapper; no read in the cancel use case, the controllers or the list/detail models.
- **Settled in discovery (2026-11-29):** honor the override; live read, no snapshot column and no migration; largest effective window across lines; missing service falls back to the tenant window; reschedule unchanged; `cancellableUntil` computed for every `APPROVED` row of every list.
