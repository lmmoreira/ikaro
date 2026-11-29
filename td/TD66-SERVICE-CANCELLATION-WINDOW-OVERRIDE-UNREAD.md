# TD66 — SERVICE-CANCELLATION-WINDOW-OVERRIDE-UNREAD

## Status

- **Type**: Technical Debt / Booking policy (editable setting with no effect)
- **Priority**: Medium (a manager can set a per-service cancellation window in the dashboard and nothing honors it; customers are cancelled against the tenant window instead)
- **Context**: Booking (customer self-cancel, list/detail read models), BFF, web service-policy form
- **Created**: 2026-11-29
- **Discovered**: TD63-S0 story discovery, while verifying the cancellation-settings documentation against the code
- **State**: Open — one story, awaiting story discovery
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

One story. Decide in discovery whether the override should be honored (the form and the validation both say it is meant to be) or removed from the form, the DTOs and the entity; honoring it is the expected outcome. This TD does not decide the rule for an existing booking whose service policy changes after the booking was made, so discovery must settle snapshot versus live resolution (the tenant window is read live today, and the reschedule override's own behavior is the precedent to read).

## Stories

### Story 0 — Honor (or remove) the per-service cancellation window override

**Agent:** backend-ts + bff-ts
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-006, UC-007, UC-055; `docs/TENANTS_SETTINGS_SCHEMA.md` `cancellationWindowHours` and § Updating Settings; `docs/BUSINESS_LOGIC_REFERENCE.md` booking cancellation and reschedule sections; `docs/DOMAIN_MODEL.md` Service booking policy and Booking; `docs/API_CONTRACTS.md` the booking list/detail response (`cancellableUntil`); `docs/ENGINEERING_RULES_BACKEND.md` § Layering inside `application/`; `docs/STORY_SCHEMA.md`
**Dependencies:** none
**Pattern:** plain composition — no named pattern applies (resolve one effective window per booking in one place, as the reschedule path already does; the locked choice is made in discovery)
**Discovered:** 2026-11-29, TD63-S0 story discovery
**Root cause:** the customer-cancel use case and the list/detail read models take only the tenant window (`booking-completion.controller.ts:105`, `booking.controller.ts:83,100`); no code path reads `cancellationWindowHoursOverride`.

**Description:**

Make the per-service cancellation window effective, or remove it. The effective window for a booking becomes the booking's service override when set, otherwise the tenant `cancellationWindowHours`, resolved in one place and used by the customer cancel check, `cancellableUntil` in list and detail, and the web `canCancelBooking` rule, so the three never disagree (`docs/USE_CASES.md` UC-007 and the web `booking-sections.ts` rule must stay the same strict boundary: allowed while `now < scheduledAt − window`). A multi-service booking needs a stated rule (for example the strictest window across its lines); discovery locks it, and also whether the window is read live from the service at cancel time or snapshotted onto the booking, following the reschedule override's behavior.

**Backend use case steps:**
1. Resolve the effective cancellation window for the booking from its lines' services and the tenant default, in one helper next to the reschedule resolution.
2. `CancelBookingAsCustomerUseCase` uses it for the `APPROVED` eligibility check; the list and detail read models use it for `cancellableUntil`.
3. The web rule continues to compare against the `cancellableUntil` the backend returns.

**Backend HTTP surface:** reuses the existing customer cancel endpoint and the booking list/detail endpoints; no new route (response values change).
**BFF endpoint spec:** none new; mapper unchanged apart from passing `cancellableUntil` through.
**Prototype references:** none
**New migration / i18n keys / env vars / feature flags:** none expected (the column exists); discovery confirms whether a booking snapshot field is needed.

**Files to create/modify:** (verify each path at discovery)
- `apps/backend/src/contexts/booking/application/use-cases/cancel-booking-as-customer.use-case.ts` (+ spec)
- `apps/backend/src/contexts/booking/infrastructure/controllers/booking-completion.controller.ts`, `booking.controller.ts` (+ specs)
- a window-resolution helper in `apps/backend/src/contexts/booking/application/use-cases/` (+ spec), next to `reschedule-quote.helpers.ts`
- `docs/USE_CASES.md` UC-007, `docs/TENANTS_SETTINGS_SCHEMA.md`, `docs/DOMAIN_MODEL.md`, `docs/DATABASE_SCHEMA.md` (remove the "not yet effective" notes that TD63-S0 added)

**Acceptance criteria — product:**
- [ ] A service with a cancellation override lets a customer cancel an `APPROVED` booking of it until `scheduledAt − override`, and refuses after, regardless of the tenant window.
- [ ] A service with no override keeps using the tenant window.
- [ ] The cancel button, `cancellableUntil` and the server check agree for the same booking.
- [ ] A multi-service booking follows the rule locked in discovery.
- [ ] The documentation no longer calls the override "not yet effective".

**Acceptance criteria — technical:**
- Unit:
  - [ ] the resolution helper: override set, override null, override 0, multi-service
  - [ ] `CancelBookingAsCustomerUseCase` honors the override on both sides of the boundary (strict `<`)
- Integration:
  - [ ] cancel through the real controller with a service override that differs from the tenant window
- Tenant isolation:
  - [ ] Tenant A's service override never applies to Tenant B's booking; a Tenant B customer cancelling a Tenant A booking is refused (404/403 as today)
- E2E:
  - [ ] none — covered by unit and integration (the web rule reads `cancellableUntil`)
- [ ] An AC phrased as "PENDING/INFO_REQUESTED stay always self-cancellable" has a named test pinning it
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

## Self-dry-run findings

- **Premise verified (2026-11-29):** `grep -rn cancellationWindowHoursOverride apps packages` finds only the write path, the DTOs, the form and the mapper; no read in the cancel use case, the controllers or the list/detail models.
- **Open for discovery:** remove versus honor, multi-service rule, live versus snapshotted, whether the booking needs a snapshot column.
