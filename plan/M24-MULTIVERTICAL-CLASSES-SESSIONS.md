# M24 — Multi-Vertical Scheduling: Classes & Sessions

**Phase:** Local Development
**Goal:** Deliver the SESSION booking model end-to-end — recurring class schedule templates, generated sessions, capacity/waitlist-managed bookings (contract, pay-per-class, verified-guest group), recurring enrollments, class-access contracts, and staff close-out/attendance — completing the fourth and final cluster of the Multi-Vertical Scheduling discovery. This is the largest cluster: it also completes UC-056's SESSION branch (`Service.classResourceSlots` becomes actionable), UC-058's forward-referenced class-template availability check, UC-060's cross-family `resource_occupancy` exclusivity, and UC-075 — the whole tenant onboarding bootstrap and wizard, all seven presets, moved here from M23 on 2026-10-10 and scheduled last.
**Depends on:** M21 (`Resource` aggregate), M22 (`Service.bookingModel`/`classResourceSlots`, availability engine, `resource_occupancy`), M23 (`booking_quote_revisions` precedent, `FutureCommitmentException`/no-show shape; M23 provides nothing for onboarding — the UC-075 bootstrap and wizard (formerly M23-S10/S15) are now built in this milestone as S21/S05/S22). Where a story needs one specific M21/M22/M23 story it cites its exact ID (e.g. `M21-S01`, `M23-S11a`, `M23-S29`); a bare `M21`/`M22` means the milestone as a whole. Verify against `plan/M21-*.md`/`plan/M22-*.md`/`plan/M23-*.md` before running `/story-discovery` on any M24 story.
**Blocks:** none — this is the final milestone of the Multi-Vertical Scheduling sequence.
**Design rationale:** `docs/discovery/multivertical-booking/multivertical-booking.md` (Cluster 4, promoted via `/discovery-to-milestone` on 2026-08-31) — kept as the permanent *why*; this file and the canonical docs it cites (`docs/USE_CASES.md` UC-078–107, `docs/DOMAIN_MODEL.md` § `ClassScheduleTemplate`/`ClassSession`/`ClassSessionBooking`/`RecurringEnrollment`/`ClassAccessContract`/`ClassScheduleTemplateException`, `docs/DOMAIN_EVENTS.md`, `docs/DATABASE_SCHEMA.md`, `docs/API_CONTRACTS.md` § 4b, `docs/TENANTS_SETTINGS_SCHEMA.md`) are the source of truth for implementation — nothing below should require opening the discovery doc to understand.

## Non-Goals

- **Payment processing** — UC-101/UC-107's "manual charge record" is an operational log only; Ikaro never charges a card or integrates a payment gateway for classes, same as the rest of the platform.
- **Hotel/multi-day session models** — a `ClassSession` is a single bounded time window; no overnight/multi-day session support.
- **Adding/replacing attendees mid-reservation, or partially changing an APPOINTMENT booking's attendees** — UC-105 A1 explicitly defers this; only removal is supported.
- **A family-account/dependent hierarchy for minors** — UC-068's "a responsible authenticated adult may be the booker" note applies unchanged; no separate minor-account model.
- **Dynamic per-day session duration ("span to closing time")** — a `ClassScheduleTemplate`'s occurrence duration always comes from the one `Service.durationMinutes` value, uniform across every day in its `recurrence` (see `docs/DOMAIN_MODEL.md` § `ClassScheduleTemplate`). A business whose hours vary by weekday and wants a full-day session on each (e.g. a coworking-style day pass, shorter Saturday) creates one template per distinct-hours weekday group instead — zero new machinery, reuses the existing "two independent instances" pattern. A `durationMode: FIXED | SPAN_TO_CLOSE`-style field is deliberately deferred until a real discovery pass validates a vertical that actually needs it — raised 2026-09-02 while reasoning through a hypothetical coworking/hot-desk vertical (not a discovered one; no such vertical is in scope for this milestone).

## Billing interaction (tenant billing is a separate, earlier milestone — M25 is built; M26 is built apart from M26-S39 and M26-S43; M27 has shipped)

Ikaro billing its tenants (`docs/USE_CASES.md` UC-110–145, `docs/discovery/tenant-billing/tenant-billing.md`) is independent of this milestone and was sequenced to deploy **before** it: M25 (Foundation & Dark Enforcement) is built and its enforcement ships dark, and M26 (BR Collection, Self-Signup & Launch) is built apart from its launch gate (M26-S39) and staging live verification (M26-S43). M27 (tenant purge) has shipped. The Non-Goal above (no payment gateway for classes) is about customers paying a tenant for classes; the tenant's own subscription to Ikaro is a different thing. Nothing in M24 depends on Billing, but because Billing's enforcement machinery already exists (M25), these M24 stories must account for it:

- **Route and job annotation.** Every new M24 **backend** route needs an entitlement declaration (`@RequiresFeature`, or `@NoFeatureGate` for a route no feature owns) **and** `@SuspensionAccess`; a BFF route needs none, since the BFF carries no gate (M25-S33), every new event subscription the `requires` / `skipWhenSuspended` options, and every new cron the shared tenant-job helper — `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement — the declarative choke points. The route detector fails CI on a missing annotation on a backend route (M25-S24), so an unannotated M24 backend route fails CI.
- **Tenant purge, audit, locks and test harness (M27).** A story that adds a booking table lists it in `apps/backend/src/contexts/booking/domain/booking-purge-tables.ts` (FK delete order; the completeness spec fails otherwise) and registers it in `apps/backend/src/test/integration-global-setup.ts`; a new domain event gets its line in `BookingAuditLogHandler` (CI `domain-event-audit-coverage`); a new lock goes in `docs/LOCK_CATALOG.md` (CI `lock-catalog-coverage`); a new subscription that writes tenant data or sends an e-mail decides `skipWhenPurging`, and a new cron skips tenants with a purge requested. Add these files to the story's file list.
- **BOOKING removal guard.** A tenant cannot remove the BOOKING feature while it still has live bookings (UC-136 A11, `docs/BUSINESS_LOGIC_REFERENCE.md` Booking Window `bookableUntil` subsection). The Booking use case behind the single cross-context port that Billing calls for this check (`docs/BOUNDED_CONTEXTS.md` § 7, "Billing → Booking") must also count **class-session bookings, enrollments and waitlist entries**; whichever M24 story introduces each of those records must extend that use case's queries in the same story, never with a cross-context SQL join.
- **Onboarding checklist (optional, last).** UC-129 adds the trial banner and "Confirmar plano" step to the onboarding wizard (UC-075, S21/S22) only if that wizard ships; it is not a prerequisite for either milestone.

## Build order

| Wave | Story | Theme |
|---|---|---|
| 1 | M24-S01 | `ClassScheduleTemplate` aggregate — CRUD and exception model (UC-079, UC-080) |
| 1 | M24-S02 | `ClassAccessContract` aggregate — create and query (UC-099) |
| 1 | M24-S03 | `Service` guest-access-policy extension (UC-078) |
| 2 | M24-S04 | `ClassSession` aggregate + rolling-horizon generation worker (UC-081) |
| 3 | M24-S06 | Staff/Manager session list + single-session override (UC-082, UC-083) |
| 4 | M24-S07 | `ClassSessionBooking` aggregate — core booking creation + guest verification (UC-086, UC-087, UC-088, UC-097) |
| 5 | M24-S08 | Cancellation, template range cancellation, waitlist join/auto-promotion, and session-level cancel-with-bookings (UC-084, UC-089, UC-090, UC-091, UC-096) |
| 5 | M24-S09 | Staff approval of verified-guest reservations (UC-098) |
| 6 | M24-S10 | Timer-worker bundle — end-of-session waitlist cleanup, guest-request expiry, offer expiry (UC-092, UC-100, UC-106) |
| 6 | M24-S11 | `RecurringEnrollment` aggregate — enroll/skip/cancel/reschedule (UC-093, UC-094, UC-095, UC-102) |
| 6 | M24-S12 | Attendee editing (UC-105) |
| 7 | M24-S13 | Enrollment views + staff manual booking (UC-103, UC-104) |
| 7 | M24-S14 | Session close-out + attendance + manual payment record (UC-101, UC-107) |
| 8 | M24-S15 | Manager "Turmas" admin frontend |
| 8 | M24-S16 | Staff "Turmas" frontend |
| 8 | M24-S17 | Customer "Reservar Aula" frontend (browse + book) |
| 8 | M24-S18 | Customer "Minha Conta" class extension frontend |
| 8 | M24-S19 | Guest "Book-a-Class" frontend |
| 9 | M24-S20 | Class entry point on the booking page — `SESSION` services link to the class agenda |
| 9 | M24-S21 | Tenant onboarding bootstrap, appointment presets A/B/C/G — backend + BFF (UC-075; moved from M23-S10) |
| 10 | M24-S05 | Onboarding bootstrap SESSION-preset extension — Presets D/E/F (UC-075 completion) |
| 11 | M24-S22 | Manager onboarding wizard frontend, all presets (UC-075; moved from M23-S15) |

```mermaid
graph TD
  S01 --> S04
  S01 --> S05
  S21 --> S05
  S05 --> S22
  S21 --> S22
  S04 --> S06
  S04 --> S07
  S02 --> S07
  S03 --> S07
  S01 --> S08
  S04 --> S08
  S06 --> S08
  S07 --> S08
  S07 --> S09
  S07 --> S10
  S08 --> S10
  S04 --> S10
  S07 --> S11
  S02 --> S11
  S01 --> S11
  S08 --> S11
  S07 --> S12
  S11 --> S13
  S07 --> S13
  S07 --> S14
  S01 --> S15
  S02 --> S15
  S11 --> S15
  S13 --> S15
  S06 --> S16
  S08 --> S16
  S09 --> S16
  S14 --> S16
  S07 --> S17
  S08 --> S17
  S08 --> S18
  S11 --> S18
  S12 --> S18
  S03 --> S19
  S07 --> S19
  S08 --> S19
  S17 --> S20
  S19 --> S20
```

**Wave note (self-dry-run):** UC-084 ("Staff/Manager Cancels a Class Session With Existing Bookings") reads like a natural fit alongside UC-082/083 in S06, but its own precondition — "≥1 `ClassSessionBooking` in `CONFIRMED`/`WAITLISTED` status" — means it cannot exist until the `ClassSessionBooking` aggregate does (S07). Moved to S08, bundled with the booking-level cancellation story instead, since UC-084 step 3 ("System transitions every active booking on it to `CANCELLED`") is literally a bulk invocation of the same cancel mechanism UC-089 implements at the single-booking level — a real shared code path, not just a shared aggregate type.

**Wave note (self-dry-run):** UC-092/UC-100/UC-106's own UC text explicitly says "same time-based check as UC-081's generation job (or piggybacked onto it)," which reads like they belong in S04. They were kept as a separate story (S10) instead, because all three require `ClassSessionBooking` rows to exist to have anything to check (an ended session's still-`WAITLISTED` entries, an unresolved `PENDING_APPROVAL` guest request, an expired `PROMOTION_PENDING` offer) — none of that exists until S07 ships. S10 reuses S04's cron-trigger *pattern* (same trigger-bus/`ITriggerBus` mechanism, same `CronBookingController`-style thin publisher), not its code.

**Wave note (corrected during `/docs-audit`):** S15 (Manager Turmas frontend) originally depended on S06/S08 (session list/override, cancel/waitlist) — but `journeys/manager/classes.md`'s own header scopes that journey to configuration only and explicitly delegates session-level daily operations to `staff/classes.md`'s shared STAFF|MANAGER surface (S16); no manager-only session-management screen was ever promoted or prototyped. Removed S06/S08 from S15's dependencies and the mermaid graph — S15's wave stays 8 regardless (its remaining dependencies, S11 at wave 6 and S13 at wave 7, already put its floor at 8).

**Likely-independent stories (preview — not authoritative):** S01, S02, and S03 touch disjoint aggregates/tables (`class_schedule_templates`+slots+exceptions vs. `class_access_contracts` vs. two new columns on the existing `services` table) with no `Dependencies:` edge between them — a candidate 3-way `/run-batch` group once M21/M22/M23 land. S01 and S02 both add tables, so they still share files (`booking-purge-tables.ts`, `integration-global-setup.ts`, `booking.module.ts`, the error codes and both `errors.json`); see § Billing interaction. `/run-batch` re-derives this live at run time; this is a courtesy preview, not a green light.

---

### M24-S01 — `ClassScheduleTemplate` aggregate — CRUD and exception model

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** L
**Docs to load:** `docs/DOMAIN_MODEL.md` § `ClassScheduleTemplate`, `ClassScheduleTemplateException`, `docs/DATABASE_SCHEMA.md` § `booking.class_schedule_templates`/`class_schedule_template_slots`/`class_schedule_template_exceptions`, `docs/API_CONTRACTS.md` § Session Templates (UC-078–080), `docs/USE_CASES.md` UC-079, UC-080, UC-096, `docs/AGENT_PATTERNS.md` Pattern #1 (port+adapter)
**Dependencies:** M22-S01 (`Service.bookingModel=SESSION`, `Service.classResourceSlots` pool), M21-S01 (`Resource`)
**Pattern:** Repository + Adapter (`IClassScheduleTemplateRepository`), matches every other Booking-context aggregate.

**Description:**
Create the `ClassScheduleTemplate` aggregate (root) with its `ClassScheduleTemplateSlot` child collection and the separate `ClassScheduleTemplateException` aggregate, per `docs/DOMAIN_MODEL.md`'s exact field lists. A template picks exactly one resource per slot from the service's already-declared `classResourceSlots` pool (M22), sets a recurrence rule, capacity, and optional `trialSlots`.

**Aggregate invariants (enforced in `ClassScheduleTemplate.create()`/`update()`, not just the DB):**
- Each `resourceIds` entry must be a member of `Service.classResourceSlots` for the same `(serviceId, resourceType)` — app-enforced.
- `capacity` cannot exceed the lowest `maxCapacity` ceiling among the template's `ROOM`/capacity-bearing `EQUIPMENT` resources (UC-079 A3).
- At most `MAX_ACTIVE_TEMPLATES_PER_RESOURCE = 50` active templates reference any one resource (UC-079 A4).
- A chosen resource must not already be committed to an overlapping template, an `APPROVED` appointment `Booking`, or an active `RecurringBookingSchedule` (UC-079 A1/A2) — checked via the same advisory-lock protocol `RecurringBookingSchedule` uses (M23 precedent; reuse, don't reinvent).
- Editing only affects future, not-yet-generated sessions (UC-080); a new default `capacity` below an already-materialized, not-yet-started session's `reservedCount` is blocked (UC-080 A2).
- `cancelRange(from, to?)` creates/merges a `ClassScheduleTemplateException` (UC-096 A2: an overlapping existing exception is extended, never duplicated); a range entirely in the past is rejected (UC-096 A1).

**Backend use case steps:**
1. **`CreateClassScheduleTemplateUseCase`** (UC-079): validates slot membership, resource conflicts (A1/A2), capacity ceiling (A3), the 50-cap (A4); persists via `IClassScheduleTemplateRepository.save()`.
2. **`UpdateClassScheduleTemplateUseCase`** (UC-080): loads by `(tenantId, id)`, re-validates capacity-vs-`reservedCount` (A2), saves.
3. **`DeactivateClassScheduleTemplateUseCase`** (UC-080): sets `isActive = false`; stops future generation (checked by S04's worker), does not touch already-materialized sessions.
4. **`ListClassScheduleTemplatesUseCase`**: `findByTenant(tenantId, { serviceId?, isActive? })`.

This story defines and persists `ClassScheduleTemplateException`, but deliberately does not expose range cancellation. The atomic UC-096 operation depends on materialized `ClassSession` rows and lands in M24-S08 after both session and booking cancellation semantics exist. No temporary no-op or cross-story TODO is permitted.

**Backend HTTP surface:** new controller `infrastructure/controllers/class-schedule-template.controller.ts` — `POST /class-schedule-templates`, `PATCH /class-schedule-templates/:id`, `DELETE /class-schedule-templates/:id`, `GET /class-schedule-templates`. `POST /class-schedule-templates/:id/cancel-range` lands atomically in M24-S08. `STAFF|MANAGER` per `docs/API_CONTRACTS.md` § 4b (blanket auth note).

**BFF endpoint spec:** new `apps/bff/src/features/booking/class-schedule-template.controller.ts` + `.schemas.ts` + `.types.ts`, forwarding via `BackendHttpService`. Register in the existing `apps/bff/src/features/booking/` module.

**New migration:** `apps/backend/src/contexts/booking/infrastructure/migrations/<timestamp>-CreateClassScheduleTemplates.ts` — `class_schedule_templates`, `class_schedule_template_slots`, `class_schedule_template_exceptions` exactly per `docs/DATABASE_SCHEMA.md`. Verify the current highest migration timestamp at implementation time (`1748500000006` as of this milestone's drafting — M21/M22/M23 will have added more by the time this story starts).

**Files to create/modify:**
- `apps/backend/src/contexts/booking/domain/class-schedule-template.aggregate.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/domain/class-schedule-template-exception.aggregate.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/domain/errors/class-schedule-template-*.error.ts` (new — one per new error code)
- `apps/backend/src/contexts/booking/application/ports/class-schedule-template-repository.port.ts` (new)
- `apps/backend/src/contexts/booking/application/use-cases/create-class-schedule-template.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/update-class-schedule-template.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/deactivate-class-schedule-template.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/list-class-schedule-templates.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/entities/class-schedule-template.entity.ts` (+ slot/exception entities) (new)
- `apps/backend/src/contexts/booking/infrastructure/repositories/typeorm-class-schedule-template.repository.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/controllers/class-schedule-template.controller.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/migrations/<timestamp>-CreateClassScheduleTemplates.ts` (new)
- `apps/backend/src/contexts/booking/booking.module.ts` (modify)
- `apps/backend/http/booking/class-schedule-templates.http` (new)
- `packages/types/src/error-codes.ts` (modify — `BOOKING_CLASS_TEMPLATE_RESOURCE_CONFLICT`, `BOOKING_CLASS_TEMPLATE_CAPACITY_EXCEEDS_RESOURCE`, `BOOKING_CLASS_TEMPLATE_MAX_ACTIVE_PER_RESOURCE`, `BOOKING_CLASS_TEMPLATE_CAPACITY_BELOW_RESERVED`, `BOOKING_CLASS_TEMPLATE_RANGE_IN_PAST`)
- `packages/i18n/locales/pt-BR/errors.json` + `.../en/errors.json` (modify)
- `apps/bff/src/features/booking/class-schedule-template.controller.ts` (+ `.spec.ts`, `.component.spec.ts`) (new)
- `apps/bff/src/features/booking/class-schedule-template.schemas.ts` (new)
- `apps/bff/http/class-schedule-templates/class-schedule-templates.http` (new — BFF `.http` files live in per-resource directories such as `apps/bff/http/services/` and `apps/bff/http/resources/`; there is no `apps/bff/http/booking/` directory)

**Acceptance criteria — product:**
- [ ] Staff/manager can create a class template picking one resource per declared slot, a recurrence rule, capacity, and optional trial slots.
- [ ] Editing a template never retroactively changes an already-generated session.
- [ ] Cancelling a date range blocks future generation for that range without touching history.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Rejects a `resourceIds` entry not in the service's `classResourceSlots` pool
  - [ ] Rejects `capacity` above the lowest resource `maxCapacity`
  - [ ] Rejects a 51st active template on an already-saturated resource
  - [ ] `cancelRange` merges an overlapping existing exception instead of duplicating it
- Integration:
  - [ ] `POST /class-schedule-templates` persists and is retrievable
  - [ ] A resource already committed to an overlapping template is rejected with `409`
- Tenant isolation:
  - [ ] Cross-tenant `serviceId`/`resourceIds` rejected with `404`, never silently scoped wrong
- E2E: none — covered by unit/integration; frontend E2E lands with S15
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

### M24-S02 — `ClassAccessContract` aggregate — create and query

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** M
**Docs to load:** `docs/DOMAIN_MODEL.md` § `ClassAccessContract`, `docs/DATABASE_SCHEMA.md` § `booking.class_access_contracts`, `docs/API_CONTRACTS.md` § Class Access Contracts, `docs/USE_CASES.md` UC-099
**Dependencies:** M22-S01 (`Service.bookingModel=SESSION`)
**Pattern:** Repository + Adapter (`IClassAccessContractRepository`).

**Description:**
Create the `ClassAccessContract` aggregate — a minimal, date-bounded eligibility record. Manager grants a customer booking eligibility for one or more SESSION services over a date range; the contract reserves no seat itself.

**Aggregate invariants:**
- Overlapping active contracts for the same customer are permitted only when `eligibleServiceIds` don't overlap (UC-099 A2) — checked via `(tenant_id, customer_id, status)` index + app-side array-overlap check (no DB constraint for array overlap across rows, per `docs/DATABASE_SCHEMA.md`).
- Cancelling early cancels every future booking it funded and ends dependent recurring enrollments (this milestone's S11), releasing capacity.
- Reaching `endsOn` expires the contract the same way — a later contract never silently resumes what an earlier one covered.

**Backend use case steps:**
1. **`CreateClassAccessContractUseCase`** (UC-099 steps 1-2): validates customer exists (cross-context lookup via a narrow adapter, grep `infrastructure/cross-context/` first per `CLAUDE.md` §8), validates no overlapping eligibility, persists.
2. **Expiry**: a lightweight query-time check (`endsOn < today`) marks a contract `EXPIRED` when read, mirroring how `LoyaltyBalance` expiry is query-time-only (`docs/DATABASE_SCHEMA.md`'s Loyalty precedent) — no separate cron needed for this aggregate alone.

Early cancellation is intentionally deferred to M24-S11, where contract, booking, and recurring-enrollment transitions can be committed atomically. This story must not ship a partial cancellation that leaves funded future commitments active.

**Backend HTTP surface:** new controller `infrastructure/controllers/class-access-contract.controller.ts` — `POST /class-access-contracts`, `GET /class-access-contracts?customerId=`. The cancel action lands in M24-S11. `MANAGER`-only (grants eligibility, a manager-level decision, matching the Resource Management precedent from M21).

**BFF endpoint spec:** new `apps/bff/src/features/booking/class-access-contract.controller.ts` + `.schemas.ts`.

**New migration:** `<timestamp>-CreateClassAccessContracts.ts` — `class_access_contracts` exactly per `docs/DATABASE_SCHEMA.md`.

**Files to create/modify:**
- `apps/backend/src/contexts/booking/domain/class-access-contract.aggregate.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/ports/class-access-contract-repository.port.ts` (new)
- `apps/backend/src/contexts/booking/application/use-cases/create-class-access-contract.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/entities/class-access-contract.entity.ts` (new)
- `apps/backend/src/contexts/booking/infrastructure/repositories/typeorm-class-access-contract.repository.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/controllers/class-access-contract.controller.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/migrations/<timestamp>-CreateClassAccessContracts.ts` (new)
- `apps/backend/src/contexts/booking/booking.module.ts` (modify)
- `packages/types/src/error-codes.ts` (modify — `BOOKING_CLASS_CONTRACT_ELIGIBILITY_OVERLAP`)
- `packages/i18n/locales/{pt-BR,en}/errors.json` (modify)
- `apps/bff/src/features/booking/class-access-contract.controller.ts` (+ `.spec.ts`, `.component.spec.ts`) (new)
- `apps/bff/src/features/booking/class-access-contract.schemas.ts` (new)

**Acceptance criteria — product:**
- [ ] Manager can grant and list customer eligibility for one or more SESSION services over a date range.
- [ ] Two contracts for the same customer with overlapping service coverage and overlapping dates are rejected.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Rejects overlapping eligibility for the same customer/service (A2)
- Integration:
  - [ ] `POST /class-access-contracts` persists and is retrievable
- Tenant isolation:
  - [ ] Cross-tenant `customerId` rejected
- E2E: none — covered by S15's manager frontend E2E
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

### M24-S03 — `Service` guest-access-policy extension

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** S
**Docs to load:** `docs/USE_CASES.md` UC-078, `docs/API_CONTRACTS.md` § Session Templates
**Dependencies:** M22-S01 (`Service.bookingModel=SESSION`)
**Pattern:** plain composition — extends the existing `Service` aggregate; no new pattern.

**Description:**
Add `guestAccessEnabled: boolean` (default `false`) and `guestTrialPolicy: 'NONE' | 'FIRST_FREE_PER_EMAIL'` to `Service`. Existing in-flight guest reservations are honored to conclusion if staff later disables guest access (A1) — a read-time check, not a migration concern.

**Backend use case steps:**
1. **`UpdateServiceGuestAccessPolicyUseCase`** (UC-078): loads service, validates `bookingModel = SESSION`, saves both fields.

**Backend HTTP surface:** `PATCH /services/:id/guest-access-policy` — new action on the existing `service.controller.ts`.

**BFF endpoint spec:** extend the existing `apps/bff/src/features/booking/services.controller.ts`/`.schemas.ts` (verify exact filename at implementation time — grep `apps/bff/src/features/booking/` for the real service controller name).

**New migration:** `<timestamp>-AddGuestAccessPolicyToServices.ts` — 2 nullable-with-default columns on `services`.

**Files to create/modify:**
- `apps/backend/src/contexts/booking/domain/service.aggregate.ts` (modify — 2 fields + `updateGuestAccessPolicy()`)
- `apps/backend/src/contexts/booking/domain/service.spec.ts` (modify)
- `apps/backend/src/contexts/booking/application/use-cases/update-service-guest-access-policy.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/entities/service.entity.ts` (modify)
- `apps/backend/src/contexts/booking/infrastructure/controllers/service.controller.ts` (+ `.spec.ts`, `.integration.spec.ts`) (modify)
- `apps/backend/src/contexts/booking/infrastructure/migrations/<timestamp>-AddGuestAccessPolicyToServices.ts` (new)
- `apps/backend/http/booking/services.http` (modify)
- `apps/bff/src/features/booking/services.controller.ts` (+ `.spec.ts`) (modify — verify real filename)
- `apps/bff/src/features/booking/services.schemas.ts` (modify)

**Acceptance criteria — product:**
- [ ] Staff can enable/disable guest access and pick a trial policy for a SESSION service.
- [ ] Disabling guest access with in-flight guest reservations doesn't cancel them — only blocks new requests.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Rejects the endpoint on a non-`SESSION` service
- Integration:
  - [ ] `PATCH .../guest-access-policy` persists and round-trips
- Tenant isolation: standard cross-tenant `404`
- E2E: none — covered by S15
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

### M24-S04 — `ClassSession` aggregate + rolling-horizon generation worker

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/DOMAIN_MODEL.md` § `ClassSession`, `docs/DATABASE_SCHEMA.md` § `booking.class_sessions`/`class_session_resources`, `docs/USE_CASES.md` UC-081, `docs/ENGINEERING_RULES_INFRA.md` § Cloud Run CPU throttling (timer/async work can be silently starved — this worker must run via the trigger-bus/Pub-Sub-push path, never a bare in-process `setInterval`)
**Dependencies:** M24-S01 (templates to generate from)
**Pattern:** plain composition, mirrors the existing loyalty-expiry cron shape (`apps/backend/src/contexts/loyalty/application/jobs/expire-points.job.ts` + `apps/backend/src/contexts/loyalty/infrastructure/events/expire-points-trigger.handler.ts` + `apps/backend/src/contexts/booking/infrastructure/controllers/cron-booking.controller.ts`'s thin-publisher pattern) — real, verified precedent, not invented.

**Description:**
Create the `ClassSession` aggregate (root, event-emitting) with its `ClassSessionResource` child. An idempotent worker runs every 15 minutes (Cloud Scheduler → `/pubsub/push`, same infra as the existing reminders cron), computing each active template's next occurrence(s) within the rolling horizon (platform default 90 days, service-configurable shorter) and materializing a `ClassSession` per occurrence not yet generated.

**Aggregate invariants:**
- `reservedCount <= capacity`, enforced by a guarded `UPDATE` (`WHERE reserved_count + :qty <= capacity`), never read-then-write — this milestone doesn't write `reservedCount` yet (that's S07), but the column/guard shape must exist now so S07 doesn't need a schema change.
- `(templateId, startTime)` uniqueness prevents double-generation on retry (UC-081 A1).
- A resource closed or outside its hours for a candidate occurrence blocks generation (A2); an overlapping approved appointment is rejected by the shared `resource_occupancy` constraint (A3, M22).
- Transitions to `AWAITING_ATTENDANCE` at `endTime` (a query-time-computed status transition, not a separate worker write — mirrors how `Booking`'s terminal-state checks work) — stays visible until closed (S14).

**Backend use case steps:**
1. **`GenerateClassSessionsJob`** (UC-081): for each active template, computes next occurrences in horizon, creates `ClassSession` + `ClassSessionResource` rows, skips already-materialized `(templateId, startTime)` keys, records an operational metric on partial failure (A1).
2. **`ListClassSessionsUseCase`** (UC-085): read-only, `findByTenant(tenantId, { serviceId?, from?, to? })` — used by both S06 (staff) and S17/S19 (customer/guest browse); this is the one shared read model both surfaces call, per `CLAUDE.md` §8's "duplicate read endpoints" anti-pattern.

**Backend HTTP surface:** extend `cron-booking.controller.ts`-style pattern with a new `infrastructure/controllers/cron-class-sessions.controller.ts` — `POST /cron/class-sessions/generate`, publishing a new trigger via `ITriggerBus`; new `infrastructure/events/generate-class-sessions-trigger.handler.ts` subscribes and calls the job. `GET /class-sessions` — public/authenticated variant per `docs/API_CONTRACTS.md`.

**New migration:** `<timestamp>-CreateClassSessions.ts` — `class_sessions`, `class_session_resources` exactly per `docs/DATABASE_SCHEMA.md`.

**Cross-story note:** S01 deliberately does not expose range cancellation (UC-096) and has no placeholder for it; the whole operation, including cancelling already-materialized sessions, is built in M24-S08.

**Files to create/modify:**
- `apps/backend/src/contexts/booking/domain/class-session.aggregate.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/ports/class-session-repository.port.ts` (new)
- `apps/backend/src/contexts/booking/application/use-cases/generate-class-sessions.job.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/list-class-sessions.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/entities/class-session.entity.ts` (+ resource child entity) (new)
- `apps/backend/src/contexts/booking/infrastructure/repositories/typeorm-class-session.repository.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/controllers/cron-class-sessions.controller.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/events/generate-class-sessions-trigger.handler.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/events/cron-trigger-names.constants.ts` (modify — add `CRON_GENERATE_CLASS_SESSIONS_TRIGGER`)
- `apps/backend/src/contexts/booking/infrastructure/controllers/class-session-availability.controller.ts` (new — `GET /class-sessions` read endpoint; verify against `schedule-availability.controller.ts`'s naming precedent)
- `apps/backend/src/contexts/booking/infrastructure/migrations/<timestamp>-CreateClassSessions.ts` (new)
- `apps/backend/src/contexts/booking/booking.module.ts` (modify)
- Cloud Scheduler config for the new 15-min trigger — verify against the existing reminders-cron Terraform/config precedent at implementation time (`infra/terraform/` — grep for the existing cron schedule resource)

**Acceptance criteria — product:**
- [ ] Active templates generate sessions far enough ahead for customers to book into (90-day default horizon).
- [ ] A closed/out-of-hours resource, or one with a conflicting approved appointment, correctly blocks generation for just that occurrence — other occurrences unaffected.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Generation is idempotent — a second run against the same horizon creates zero duplicate rows
  - [ ] A6/A2/A3 blocking conditions each correctly skip just the affected occurrence
- Integration:
  - [ ] End-to-end: an active template with matching-hours resources materializes real `ClassSession` rows after the job runs
  - [ ] `resource_occupancy` exclusion correctly rejects a session generation that would overlap an approved appointment
- Tenant isolation:
  - [ ] Generation for tenant A never creates sessions referencing tenant B's resources/templates
- E2E: none — internal worker; frontend E2E lands with S15/S17/S19
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

### M24-S05 — Onboarding bootstrap SESSION-preset extension (UC-075 completion)

**Agent:** `backend-ts`
**Complexity:** S
**Docs to load:** `docs/USE_CASES.md` UC-075 (steps 4/A1), `journeys/manager/onboarding.md`
**Dependencies:** M24-S01 (`ClassScheduleTemplate` to create), M24-S21 (extends its `BootstrapTenantSchedulingUseCase`; formerly M23-S10 — a forward reference by number only: S21 is built in an earlier wave than S05)
**Pattern:** plain composition — extends an existing M23 use case.

**Description:**
Extend the tenant-onboarding bootstrap use case (built in M24-S21 for Presets A/B/C/G) to additionally create the first `ClassScheduleTemplate`(s) for SESSION presets (D/E/F) and the SESSION half of mixed presets (e.g. Preset F). Per UC-075 A1, this is additive — the appointment half of a mixed preset is unaffected.

**Backend use case steps:**
1. Extend `BootstrapTenantSchedulingUseCase` (`apps/backend/src/contexts/booking/application/use-cases/bootstrap-tenant-scheduling.use-case.ts`, M24-S21): after the existing service/resource/policy creation steps, branch on preset type; for D/E/F, create the first `ClassScheduleTemplate`(s) per the preset's declared recurrence pattern (`docs/discovery/multivertical-booking/multivertical-booking_ONBOARDING_PRESETS.md` — read for the exact D/E/F recurrence defaults).
2. Same rollback guarantee as the rest of UC-075 (A3): the whole bootstrap rolls back atomically if any step fails, including this new one.

**Files to create/modify:**
- `apps/backend/src/contexts/booking/application/use-cases/bootstrap-tenant-scheduling.use-case.ts` (modify — path set by M24-S21)
- `apps/backend/src/contexts/booking/application/use-cases/bootstrap-tenant-scheduling.use-case.spec.ts` (modify — add D/E/F cases)
- the `POST /onboarding/bootstrap` integration spec (add the SESSION-preset case)

**Acceptance criteria — product:**
- [ ] Selecting a SESSION or mixed preset during onboarding produces a working `ClassScheduleTemplate`, immediately visible in the generated-configuration review.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Presets D/E/F each produce the documented template shape
  - [ ] A failure partway through a SESSION-preset bootstrap rolls back the whole configuration, template included
- Integration:
  - [ ] `POST /onboarding/bootstrap` with a SESSION preset creates a real, queryable template
- Tenant isolation: standard
- E2E: none — covered by M24-S22 (no onboarding E2E exists at this story's wave)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

### M24-S06 — Staff/Manager session list + single-session override

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-082, UC-083, `docs/API_CONTRACTS.md` § Sessions
**Dependencies:** M24-S04 (`ClassSession` must exist)
**Pattern:** plain composition.

**Description:**
Staff/manager list view over generated sessions (scoped "mine" for STAFF, "all" for MANAGER — mirrors Agenda's queue-scope precedent) with per-session capacity/resource override for one-off changes (instructor injury, room swap) that never touch the template.

**Backend use case steps:**
1. **`ListClassSessionsForStaffUseCase`** (UC-082): extends S04's `ListClassSessionsUseCase` with the `scope=mine|all` filter — STAFF's "mine" resolves via their own `Resource`-wrapped row (M21) being present in `resourceIds`.
2. **`OverrideClassSessionUseCase`** (UC-083): validates new resource(s) free for the window if changed, validates `capacity >= reservedCount` (A1) and `<=` resource ceiling (A2), saves — this instance only.

**Backend HTTP surface:** `GET /class-sessions?scope=mine|all&from=&to=` (extends S04's controller), `PATCH /class-sessions/:id` — new action on `cron-class-sessions.controller.ts`'s sibling `class-session.controller.ts` (create this controller now for the non-cron session actions).

**BFF endpoint spec:** new `apps/bff/src/features/booking/class-session.controller.ts` + `.schemas.ts`.

**Files to create/modify:**
- `apps/backend/src/contexts/booking/application/use-cases/list-class-sessions-for-staff.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/override-class-session.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/controllers/class-session.controller.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/booking/booking.module.ts` (modify)
- `apps/bff/src/features/booking/class-session.controller.ts` (+ `.spec.ts`, `.component.spec.ts`) (new)
- `apps/bff/src/features/booking/class-session.schemas.ts` (new)

**Acceptance criteria — product:**
- [ ] Staff sees their own sessions by default; manager sees all.
- [ ] Staff/manager can override a single session's capacity/resources without affecting the template or other sessions.

**Acceptance criteria — technical:**
- Unit: [ ] rejects new capacity below `reservedCount`; [ ] rejects new capacity above resource ceiling
- Integration: [ ] override persists as an instance-only change, template untouched
- Tenant isolation: standard
- E2E: none — covered by S15/S16
- [ ] Coverage ≥80%, `tsc --noEmit`/lint clean

---

### M24-S07 — `ClassSessionBooking` aggregate — core booking creation + guest verification

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** L
**Docs to load:** `docs/DOMAIN_MODEL.md` § `ClassSessionBooking`, `docs/DATABASE_SCHEMA.md` § `class_session_bookings`/`class_session_booking_attendees`/`class_session_booking_transitions`/`guest_class_booking_email_verifications`/`guest_class_trial_redemptions`, `docs/DOMAIN_EVENTS.md` § `ClassSessionBookingConfirmed`, `docs/USE_CASES.md` UC-086, UC-087, UC-088, UC-097, `docs/API_CONTRACTS.md` § Class Session Bookings
**Dependencies:** M24-S04 (sessions to book into), M24-S02 (contracts, for UC-086 eligibility), M24-S03 (guest access policy, for UC-087/088 gating)
**Pattern:** Repository + Adapter, full `AggregateRoot` with outbox-aware repository (matches `Booking`'s own pattern exactly, per `docs/DOMAIN_EVENTS.md`'s explicit note).

**Description:**
The biggest story in this milestone — the core session-booking write path. One `POST /class-session-bookings` endpoint branches on caller context: an authenticated customer with a qualifying `ClassAccessContract` books a single contract-funded seat (UC-086); an authenticated customer without one, on a `guestAccessEnabled` service, books pay-per-class (UC-087); an anonymous guest, after email verification, books 1..N named seats (UC-088/097).

**Decided in M22-S01 — leave the existing booking guard as-is.** `RequestBookingUseCase`/`RequestAuthenticatedBookingUseCase` (the `POST /bookings` flat-appointment path) explicitly reject any `SESSION` service with `BookingServiceSessionNotBookableError` (409) — added in M22-S01 once it became clear the appointment flow had no `bookingModel` check at all and could otherwise silently create a bogus one-off appointment against what's meant to be a shared-capacity class. This story's own `POST /class-session-bookings` is the correct, separate booking path for `SESSION` services — **do not remove or relax the M22-S01 guard**; the two endpoints are meant to stay mutually exclusive by `bookingModel`, not have the old one "learn" to handle SESSION services too.

**Aggregate invariants:**
- `reservedCount`/`reservedNonMemberCount` maintained by the *same* guarded update that creates/cancels this aggregate — never a separately-timed read-then-write (shared with S04's `ClassSession.reservedCount` guard).
- `WAITLISTED`/`PROMOTION_PENDING` requires non-null `waitlistAccessIntent` — not reachable in this story (waitlist is S08), but the CHECK constraint is created now since it's part of the same table.
- Active attendee count must equal `quantity` in the same transaction (enforced fully in S12, but attendee rows are created here for UC-088's initial group).
- `FIRST_FREE_PER_EMAIL` consumed atomically exactly when a solo verified-guest reservation reaches `CONFIRMED` — via `guest_class_trial_redemptions`' `UNIQUE(tenant_id, normalized_email)`.

**Backend use case steps:**
1. **`RequestClassSessionBookingUseCase`** (UC-086/087/088): atomically checks `reservedCount < capacity` under a guarded UPDATE; branches:
   - Contract path (UC-086): validates active `ClassAccessContract` covering session's service/date; `409 BOOKING_CLASS_NO_QUALIFYING_CONTRACT` if none (A2).
   - Pay-per-class path (UC-087): validates `guestAccessEnabled`; applies the `trialSlots`/`reservedNonMemberCount` threshold — below → `CONFIRMED`, at/above → `PENDING_APPROVAL`.
   - Guest group path (UC-088): only reachable after UC-097's verification confirms; quantity capped by remaining capacity; always `paymentSource = IN_PERSON` (group), `GUEST_TRIAL` only for a verified solo attendee with an unused entitlement.
   - Fills between load and submit (A1 of UC-086) → falls through to `409`, frontend directs to waitlist (S08).
2. **`RequestGuestClassVerificationUseCase`** (UC-097 step 1): stores non-capacity-holding `PENDING_EMAIL_VERIFICATION` draft row, creates `guest_class_booking_email_verifications` token, sends one-time email.
3. **`ConfirmGuestClassVerificationUseCase`** (UC-097 steps 2-3): validates token not expired, re-checks capacity + threshold atomically, transitions the draft to `CONFIRMED`/`PENDING_APPROVAL`, or — if capacity is now gone — leaves it unconfirmed and the frontend offers login/waitlist (A3).

**Backend HTTP surface:** new controller `infrastructure/controllers/class-session-booking.controller.ts` — `POST /class-session-bookings`, `POST /class-session-bookings/guest-verification`, `POST /class-session-bookings/guest-verification/:token/confirm`. Customer/Guest actors per `docs/API_CONTRACTS.md` § 4b.

**BFF endpoint spec:** new `apps/bff/src/features/booking/class-session-booking.public.controller.ts` (guest/unauthenticated paths — `.public.controller.ts` prefix per `docs/BFF_ARCHITECTURE.md` § Module & Controller Naming) + `class-session-booking.controller.ts` (authenticated customer path) + `.schemas.ts`.

**New migration:** `<timestamp>-CreateClassSessionBookings.ts` — `class_session_bookings`, `class_session_booking_attendees`, `class_session_booking_transitions`, `guest_class_booking_email_verifications`, `guest_class_trial_redemptions` exactly per `docs/DATABASE_SCHEMA.md`.

**Files to create/modify:**
- `apps/backend/src/contexts/booking/domain/class-session-booking.aggregate.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/domain/class-session-attendee.ts` (child entity) (new)
- `apps/backend/src/contexts/booking/domain/errors/class-session-booking-*.error.ts` (new)
- `apps/backend/src/contexts/booking/application/ports/class-session-booking-repository.port.ts` (new)
- `apps/backend/src/contexts/booking/application/use-cases/request-class-session-booking.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/request-guest-class-verification.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/confirm-guest-class-verification.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/entities/class-session-booking.entity.ts` (+ attendee/verification entities) (new)
- `apps/backend/src/contexts/booking/infrastructure/repositories/typeorm-class-session-booking.repository.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/controllers/class-session-booking.controller.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/migrations/<timestamp>-CreateClassSessionBookings.ts` (new)
- `apps/backend/src/contexts/booking/booking.module.ts` (modify)
- `packages/types/src/error-codes.ts` (modify — `BOOKING_CLASS_SESSION_FULL`, `BOOKING_CLASS_NO_QUALIFYING_CONTRACT`, `BOOKING_CLASS_GUEST_ACCESS_DISABLED`, `BOOKING_CLASS_VERIFICATION_EXPIRED`)
- `packages/i18n/locales/{pt-BR,en}/errors.json` (modify)
- `apps/bff/src/features/booking/class-session-booking.public.controller.ts` (+ `.spec.ts`, `.component.spec.ts`) (new)
- `apps/bff/src/features/booking/class-session-booking.controller.ts` (+ `.spec.ts`, `.component.spec.ts`) (new)
- `apps/bff/src/features/booking/class-session-booking.schemas.ts` (new)

**Acceptance criteria — product:**
- [ ] Contract customer books one seat in an eligible session with no email step.
- [ ] Authenticated customer without a contract can pay-per-class book when the service allows it, subject to the trial-slots threshold.
- [ ] Anonymous guest verifies email, then books 1..N named seats in one action within remaining capacity.
- [ ] A race that fills the session between load and submit never double-books; the second requester gets a clean rejection.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Threshold branch (`reservedNonMemberCount + quantity <= trialSlots`) correctly picks `CONFIRMED` vs `PENDING_APPROVAL`
  - [ ] `FIRST_FREE_PER_EMAIL` never double-consumed for the same email
  - [ ] Expired verification token rejected, no capacity held
- Integration:
  - [ ] Full guest flow: request verification → confirm → booking created, real row
  - [ ] Two concurrent contract-booking requests for the last seat: exactly one succeeds
- Tenant isolation:
  - [ ] A `sessionId` from another tenant is rejected
- E2E: none — covered by S17/S19
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

### M24-S08 — Cancellation + waitlist join/auto-promotion + session-level cancel-with-bookings

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** L
**Docs to load:** `docs/USE_CASES.md` UC-084, UC-089, UC-090, UC-091, `docs/DOMAIN_EVENTS.md` § `ClassSessionCancelled`/`ClassSessionBookingCancelled`/`ClassSessionBookingWaitlisted`/`WaitlistPromoted`, `docs/TENANTS_SETTINGS_SCHEMA.md` § `classCancellationWindowHours`
**Dependencies:** M24-S01 (template exceptions), M24-S04 (materialized sessions), M24-S07 (bookings must exist), M24-S06 (session-level cancel action surface)
**Pattern:** plain composition — extends S07's aggregate with cancellation/waitlist methods.

**Description:**
Customer self-cancellation (within `classCancellationWindowHours`), waitlist join when full, FIFO auto-promotion on any capacity release, and the session-level bulk cancel that cascades to every active booking on it — a real shared transaction: session cancel calls the same per-booking cancel path in a loop, both trigger the same promotion mechanism.

**Backend use case steps:**
1. **`CancelClassSessionBookingUseCase`** (UC-089): validates window (skipped for `WAITLISTED`, A2); transitions `CONFIRMED → CANCELLED`, frees `quantity`, triggers promotion (step 2 below) if a waitlist exists.
2. **`PromoteNextWaitlistEntryUseCase`** (UC-091): on any capacity release, finds earliest-queued `WAITLISTED` entry with `quantity <=` freed capacity, atomically reserves, transitions to `PROMOTION_PENDING`, sets `offerExpiresAt` (tenant-configured deadline, default 24h, never later than session start), sends offer.
3. **`JoinClassSessionWaitlistUseCase`** (UC-090): validates session is full, one qualifying-contract-or-pay-per-class choice, creates `WAITLISTED` row, snapshots `waitlistAccessIntent`; rejects a duplicate active entry (A1).
4. **`AcceptWaitlistOfferUseCase`**/**`DeclineWaitlistOfferUseCase`**: accept → `CONFIRMED`; decline → releases capacity, repeats promotion for the next entry (A2).
5. **`CancelClassSessionWithBookingsUseCase`** (UC-084): sets `ClassSession.status = CANCELLED`, iterates every `CONFIRMED`/`WAITLISTED` booking calling step 1's cancel method (without triggering per-cancellation promotion, since the session itself is gone), publishes one `ClassSessionCancelled` with `cancelledBookingIds`.
6. **`CancelTemplateRangeUseCase`** (UC-096): in one transaction, creates or merges the `ClassScheduleTemplateException`, locks the affected future materialized sessions in deterministic order, and cancels each through the session-level cancellation path from step 5. The exception prevents the generation worker from recreating cancelled occurrences.

**Backend HTTP surface:** `POST /class-session-bookings/:id/cancel`, `POST /class-sessions/:id/waitlist`, `POST /class-session-bookings/:id/waitlist-offer/accept`, `.../decline`, `POST /class-sessions/:id/cancel`, and `POST /class-schedule-templates/:id/cancel-range` — new actions on S01/S06/S07's controllers.

**BFF endpoint spec:** extend `class-session-booking.controller.ts`/`class-session.controller.ts`.

**Files to create/modify:**
- `apps/backend/src/contexts/booking/domain/class-session-booking.aggregate.ts` (modify — `cancel()`, `joinWaitlist()`, `promote()`, `acceptOffer()`/`declineOffer()`)
- `apps/backend/src/contexts/booking/domain/class-session.aggregate.ts` (modify — session cancellation)
- `apps/backend/src/contexts/booking/application/use-cases/cancel-template-range.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/cancel-class-session-booking.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/promote-next-waitlist-entry.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/join-class-session-waitlist.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/accept-waitlist-offer.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/decline-waitlist-offer.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/cancel-class-session-with-bookings.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/controllers/class-session-booking.controller.ts` (modify)
- `apps/backend/src/contexts/booking/infrastructure/controllers/class-session.controller.ts` (modify)
- `apps/bff/src/features/booking/class-session-booking.controller.ts` (modify)
- `apps/bff/src/features/booking/class-session.controller.ts` (modify)

**Acceptance criteria — product:**
- [ ] Customer can cancel within the tenant's window; blocked with a clear error otherwise.
- [ ] Waitlisted customer is auto-offered a seat FIFO the moment one opens, with a deadline.
- [ ] Cancelling a session with bookings cancels all of them and notifies every affected customer/guest in one action.

**Acceptance criteria — technical:**
- Unit: [ ] window validation; [ ] FIFO ordering of promotion; [ ] duplicate waitlist entry rejected
- Integration: [ ] cancel → promote round trip through the real event bus; [ ] session-cancel cascades to every active booking atomically
- Tenant isolation: standard
- E2E: none — covered by S17/S18
- [ ] Coverage ≥80%, `tsc --noEmit`/lint clean

---

### M24-S09 — Staff approval of verified-guest reservations

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** S
**Docs to load:** `docs/USE_CASES.md` UC-098
**Dependencies:** M24-S07 (`PENDING_APPROVAL` bookings must exist)
**Pattern:** plain composition.

**Description:**
Staff reviews a verified-guest reservation that crossed the `trialSlots` threshold (but still fit overall capacity) and approves or rejects it.

**Backend use case steps:**
1. **`ApproveClassSessionBookingUseCase`** / **`RejectClassSessionBookingUseCase`** (UC-098): approve → `CONFIRMED`, consumes `FIRST_FREE_PER_EMAIL` if solo/available, no capacity change (already reserved); reject → `CANCELLED`, releases capacity, triggers S08's promotion. Race-safe: already-resolved shown as no-op (A1).

**Backend HTTP surface:** `POST /class-session-bookings/:id/approve`, `POST /class-session-bookings/:id/reject` — new actions on S07's controller.

**Files to create/modify:**
- `apps/backend/src/contexts/booking/application/use-cases/approve-class-session-booking.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/reject-class-session-booking.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/controllers/class-session-booking.controller.ts` (modify)
- `apps/bff/src/features/booking/class-session-booking.controller.ts` (modify)

**Acceptance criteria — product:**
- [ ] Staff sees pending guest approvals in a queue and can approve/reject in one action.

**Acceptance criteria — technical:**
- Unit: [ ] race-safe no-op on already-resolved
- Integration: [ ] reject correctly triggers waitlist promotion
- Tenant isolation: standard
- E2E: none — covered by S16
- [ ] Coverage ≥80%, `tsc --noEmit`/lint clean

---

### M24-S10 — Timer-worker bundle: end-of-session cleanup, guest-request expiry, offer expiry

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-092, UC-100, UC-106
**Dependencies:** M24-S07 (bookings), M24-S08 (waitlist/offer mechanics), M24-S04 (cron-trigger infra pattern)
**Pattern:** plain composition, same trigger-bus pattern as S04.

**Description:**
Three time-based cleanup checks, all triggered the same way (piggybacked onto or alongside S04's generation cron, per the UCs' own text): expiring unpromoted waitlist entries when a session ends (UC-092), expiring unresolved `PENDING_APPROVAL` guest requests at session start (UC-100), and expiring unaccepted `PROMOTION_PENDING` waitlist offers past their deadline or at session start (UC-106).

**Backend use case steps:**
1. **`ExpireEndedSessionWaitlistUseCase`** (UC-092): finds `WAITLISTED` bookings on ended sessions, transitions each to `CANCELLED`.
2. **`ExpireUnresolvedGuestRequestsUseCase`** (UC-100): finds `PENDING_APPROVAL` bookings on started sessions, cancels each and their attendee rows — no promotion after the class begins.
3. **`ExpireWaitlistOffersUseCase`** (UC-106): finds `PROMOTION_PENDING` bookings past `offerExpiresAt` or on a started session, releases capacity, cancels with `WAITLIST_OFFER_EXPIRED`/`_AT_START`, promotes the next fitting entry where time remains.

**Backend HTTP surface:** new `infrastructure/controllers/cron-class-session-cleanup.controller.ts` — `POST /cron/class-sessions/cleanup`, one trigger firing all three use cases in sequence (same transaction-per-use-case, not one giant transaction).

**Files to create/modify:**
- `apps/backend/src/contexts/booking/application/use-cases/expire-ended-session-waitlist.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/expire-unresolved-guest-requests.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/expire-waitlist-offers.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/controllers/cron-class-session-cleanup.controller.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/events/cron-trigger-names.constants.ts` (modify — add `CRON_CLASS_SESSION_CLEANUP_TRIGGER`)
- `apps/backend/src/contexts/booking/infrastructure/events/class-session-cleanup-trigger.handler.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- Cloud Scheduler config — same verification note as S04

**Acceptance criteria — product:**
- [ ] No `WAITLISTED` row persists past the session it was waiting on.
- [ ] No unapproved guest seat persists into attendance.
- [ ] No expired offer holds capacity indefinitely.

**Acceptance criteria — technical:**
- Unit: [ ] each of the 3 checks is a correct no-op when nothing matches
- Integration: [ ] each check correctly transitions real rows end-to-end
- Tenant isolation: standard
- E2E: none — internal workers
- [ ] Coverage ≥80%, `tsc --noEmit`/lint clean

---

### M24-S11 — `RecurringEnrollment` aggregate — enroll/skip/cancel/reschedule

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** L
**Docs to load:** `docs/DOMAIN_MODEL.md` § `RecurringEnrollment`, `docs/DATABASE_SCHEMA.md` § `booking.recurring_enrollments`, `docs/USE_CASES.md` UC-093, UC-094, UC-095, UC-102, `docs/TENANTS_SETTINGS_SCHEMA.md` § `classSkipWindowHours`/`classAllowsReschedule`/`classRescheduleWindowDays`/`classMaxReschedulesPerCycle`
**Dependencies:** M24-S07 (bookings), M24-S02 (contracts — enrollment requires one), M24-S01 (templates), M24-S08 (atomic booking cancellation and waitlist promotion)
**Pattern:** Repository + Adapter (`IRecurringEnrollmentRepository`).

**Description:**
Standing customer enrollment in a recurring class — one aggregate whose 4 key methods (`enroll`, `skipOccurrence`, `reschedule`, `cancel`) map directly to the 4 bundled UCs.

**Aggregate invariants:**
- Customer-only, never guest; requires an active `ClassAccessContract` covering the template's service; cannot extend beyond the contract's end date.
- Ends automatically when the qualifying contract ends/cancels — never implicitly revived by a later contract.
- Each upcoming matching session gets its own `ClassSessionBooking(seriesId = enrollmentId)`, respecting capacity/waitlist independently per occurrence.

**Backend use case steps:**
1. **`EnrollInRecurringClassUseCase`** (UC-093): validates active qualifying contract, creates `ACTIVE` enrollment ending on/before contract end, creates a `ClassSessionBooking(seriesId=...)` for each matching session in the current horizon (full session → `WAITLISTED`, A1).
2. **`SkipEnrollmentOccurrenceUseCase`** (UC-094): validates `classSkipWindowHours`, cancels just that occurrence's booking, enrollment stays `ACTIVE`, triggers S08 promotion if a waitlist exists.
3. **`RescheduleEnrollmentOccurrenceUseCase`** (UC-102): validates `classAllowsReschedule`, the reschedule window (`classRescheduleWindowDays`), and `classMaxReschedulesPerCycle`; atomically creates a new one-off booking (`seriesId=null`, `rescheduledFromId`) on the replacement session and cancels the original in the same transaction.
4. **`CancelRecurringEnrollmentUseCase`** (UC-095): sets `status = CANCELLED`, cancels every future materialized booking, freeing capacity per session (triggers S08 promotion for each).
5. **`CancelClassAccessContractUseCase`** (UC-099 step 4): locks the contract and all funded future bookings/enrollments in deterministic order; in one transaction, sets the contract to `CANCELLED`, ends dependent recurring enrollments, and cancels their future bookings through the S08 cancellation path.

**Backend HTTP surface:** new controller `infrastructure/controllers/recurring-enrollment.controller.ts` — `POST /recurring-enrollments`, `PATCH /recurring-enrollments/:id/occurrences/:sessionId` (`action: SKIP`), `POST /recurring-enrollments/:id/occurrences/:sessionId/reschedule`, `POST /recurring-enrollments/:id/cancel`; extend the class-access-contract controller with `POST /class-access-contracts/:id/cancel`.

**BFF endpoint spec:** new `apps/bff/src/features/booking/recurring-enrollment.controller.ts` + `.schemas.ts`.

**New migration:** `<timestamp>-CreateRecurringEnrollments.ts` — `recurring_enrollments` exactly per `docs/DATABASE_SCHEMA.md`.

**Files to create/modify:**
- `apps/backend/src/contexts/booking/domain/recurring-enrollment.aggregate.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/ports/recurring-enrollment-repository.port.ts` (new)
- `apps/backend/src/contexts/booking/application/use-cases/enroll-in-recurring-class.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/skip-enrollment-occurrence.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/reschedule-enrollment-occurrence.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/cancel-recurring-enrollment.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/cancel-class-access-contract.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/entities/recurring-enrollment.entity.ts` (new)
- `apps/backend/src/contexts/booking/infrastructure/repositories/typeorm-recurring-enrollment.repository.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/controllers/recurring-enrollment.controller.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/migrations/<timestamp>-CreateRecurringEnrollments.ts` (new)
- `apps/backend/src/contexts/booking/booking.module.ts` (modify)
- `apps/bff/src/features/booking/recurring-enrollment.controller.ts` (+ `.spec.ts`, `.component.spec.ts`) (new)
- `apps/bff/src/features/booking/recurring-enrollment.schemas.ts` (new)

**Acceptance criteria — product:**
- [ ] Customer with a qualifying contract can enroll in a weekly class; sessions materialize as bookings automatically.
- [ ] Skipping one occurrence keeps the enrollment active; cancelling stops all future occurrences.
- [ ] Reschedule respects the tenant's window/cap settings and links the replacement back to the original.
- [ ] Manager can cancel an access contract atomically; every funded future enrollment/booking is cancelled and released capacity follows the normal waitlist-promotion path.

**Acceptance criteria — technical:**
- Unit: [ ] enrollment rejected without a qualifying contract; [ ] reschedule respects `classMaxReschedulesPerCycle`
- Integration: [ ] enroll creates bookings for every matching upcoming session; [ ] reschedule is atomic (original cancelled + replacement created together)
- Tenant isolation: standard
- E2E: none — covered by S18
- [ ] Coverage ≥80%, `tsc --noEmit`/lint clean

---

### M24-S12 — Attendee editing

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** S
**Docs to load:** `docs/USE_CASES.md` UC-105
**Dependencies:** M24-S07 (bookings + attendees must exist)
**Pattern:** plain composition.

**Description:**
Customer removes one or more named attendees from their own group reservation before the service cutoff; quantity/quote/capacity adjust atomically and freed seats trigger waitlist promotion.

**Backend use case steps:**
1. **`RemoveClassSessionAttendeesUseCase`** (UC-105): validates before cutoff (A3), validates ≥1 attendee remains after removal (A2), records removal actor/time/reason, atomically reduces `quantity` and quote, releases freed seats, triggers S08's promotion.

**Backend HTTP surface:** `PATCH /class-session-bookings/:id/attendees` — new action on S07's controller.

**Files to create/modify:**
- `apps/backend/src/contexts/booking/application/use-cases/remove-class-session-attendees.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/controllers/class-session-booking.controller.ts` (modify)
- `apps/bff/src/features/booking/class-session-booking.controller.ts` (modify)

**Acceptance criteria — product:**
- [ ] Customer can remove one or more attendees from their group reservation, never down to zero.

**Acceptance criteria — technical:**
- Unit: [ ] rejects removal to zero attendees; [ ] rejects past cutoff
- Integration: [ ] removal atomically adjusts quantity/quote and triggers promotion for freed seats
- Tenant isolation: standard
- E2E: none — covered by S18
- [ ] Coverage ≥80%, `tsc --noEmit`/lint clean

---

### M24-S13 — Enrollment views + staff manual booking

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-103, UC-104
**Dependencies:** M24-S11 (enrollments), M24-S07 (bookings)
**Pattern:** plain composition.

**Description:**
Staff/manager admin views over enrollments and one-off bookings for a class type (tabs: active series, one-off/drop-in, waitlist, history), plus staff creating a booking/enrollment on a customer's behalf (e.g. phone request) — same eligibility/capacity checks as self-service, tagged `createdByStaff = true`.

**Backend use case steps:**
1. **`ListClassEnrollmentsUseCase`** (UC-103): lists `RecurringEnrollment`s + one-off `ClassSessionBooking`s for a service, grouped by tab; supports inline cancel/manual-promote (reuses S08/S11's methods).
2. **`CreateStaffClassBookingUseCase`** (UC-104): same eligibility path as UC-086/093, tagged `createdByStaff`; `409` if the customer has no qualifying access and pay-per-class is disabled (A1).

**Backend HTTP surface:** `GET /class-schedule-templates/:serviceId/enrollments?status=&type=`, `POST /class-session-bookings` / `POST /recurring-enrollments` with `createdByStaff: true` (extends S07/S11's existing endpoints, not new routes).

**Files to create/modify:**
- `apps/backend/src/contexts/booking/application/use-cases/list-class-enrollments.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/create-staff-class-booking.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/controllers/recurring-enrollment.controller.ts` (modify — add the list endpoint)
- `apps/backend/src/contexts/booking/infrastructure/controllers/class-session-booking.controller.ts` (modify — `createdByStaff` branch)
- `apps/bff/src/features/booking/recurring-enrollment.controller.ts` (modify)
- `apps/bff/src/features/booking/class-session-booking.controller.ts` (modify)

**Acceptance criteria — product:**
- [ ] Staff can view all enrollments/one-offs for a class type across tabs and inline-cancel or promote.
- [ ] Staff can create a booking/enrollment for a customer over the phone, same eligibility rules as self-service.

**Acceptance criteria — technical:**
- Unit: [ ] staff booking rejected when customer has no qualifying access and pay-per-class is off
- Integration: [ ] staff-created booking is indistinguishable from self-service except `createdByStaff=true`
- Tenant isolation: standard
- E2E: none — covered by S15
- [ ] Coverage ≥80%, `tsc --noEmit`/lint clean

---

### M24-S14 — Session close-out + attendance + manual payment record

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** M
**Docs to load:** `docs/DOMAIN_MODEL.md` § Aggregate: ClassSession (`close()`), `docs/DATABASE_SCHEMA.md` § `class_session_payments`, `docs/DOMAIN_EVENTS.md` § `ClassSessionBookingCompleted`/`NoShow`/`InPersonPaymentRecorded`/`Reversed`, `docs/USE_CASES.md` UC-101, UC-107
**Dependencies:** M24-S07 (bookings/attendees)
**Pattern:** plain composition.

**Description:**
Staff closes a session's roster after `endTime`, marks individual attendance, and optionally records a manually-reported charge outcome for a payable reservation — the same staff action, one real transaction.

**Backend use case steps:**
1. **`CloseClassSessionUseCase`** (UC-101): validates `endTime` passed (A2), not already `CLOSED` (A1); defaults every attendee `PRESENT`, applies staff `NO_SHOW` flags; closes attendee rows + parent reservations atomically; marks session `CLOSED`; publishes `ClassSessionBookingCompleted` per eligible attendee, `ClassSessionBookingNoShow` per no-show.
2. **`RecordClassSessionPaymentUseCase`** / **`ReverseClassSessionPaymentUseCase`** (UC-107): append-only manual charge record; a correction creates a new reversal row (`reversalOfPaymentId`), never overwrites the original.

**Backend HTTP surface:** `POST /class-sessions/:id/close`, `POST /class-session-bookings/:id/payment`, `POST /class-session-bookings/:id/payment/:paymentId/reverse` — new actions on S06/S07's controllers.

**New migration:** `<timestamp>-CreateClassSessionPayments.ts` — `class_session_payments`, `class_session_booking_transitions` (if not already created alongside S07 — verify at implementation time whether S07's migration already included `class_session_booking_transitions`; per this milestone's own schema doc grouping it's listed with `class_session_payments`, so create both here if S07 didn't).

**Files to create/modify:**
- `apps/backend/src/contexts/booking/domain/class-session.aggregate.ts` (modify — `close(attendeeOutcomes)`)
- `apps/backend/src/contexts/booking/application/use-cases/close-class-session.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/record-class-session-payment.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/use-cases/reverse-class-session-payment.use-case.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/booking/infrastructure/entities/class-session-payment.entity.ts` (new)
- `apps/backend/src/contexts/booking/infrastructure/controllers/class-session.controller.ts` (modify)
- `apps/backend/src/contexts/booking/infrastructure/controllers/class-session-booking.controller.ts` (modify)
- `apps/backend/src/contexts/booking/infrastructure/migrations/<timestamp>-CreateClassSessionPayments.ts` (new — verify not already created by S07)
- `apps/bff/src/features/booking/class-session.controller.ts` (modify)
- `apps/bff/src/features/booking/class-session-booking.controller.ts` (modify)

**Acceptance criteria — product:**
- [ ] Staff closes a session marking individual attendance; loyalty is only awarded for `PRESENT` contract/pay-per-class attendees.
- [ ] Staff can record and, if needed, correct (never overwrite) an in-person payment outcome.

**Acceptance criteria — technical:**
- Unit: [ ] rejects close before `endTime`; [ ] rejects double-close; [ ] a correction always inserts, never updates the original
- Integration: [ ] close publishes exactly one `Completed`/`NoShow` event per attendee, correctly
- Tenant isolation: standard
- E2E: none — covered by S16
- [ ] Coverage ≥80%, `tsc --noEmit`/lint clean

---

### M24-S15 — Manager "Turmas" admin frontend

**Agent:** `frontend-ts`
**Complexity:** L
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`, `docs/BFF_ARCHITECTURE.md` § Web → BFF Transport Layer, `docs/API_CONTRACTS.md` § 4b
**Dependencies:** M24-S01, M24-S02, M24-S11, M24-S13, M25-S34 (the dashboard nav registry)
**Pattern:** plain composition — matches `apps/web/features/booking/components/dashboard/services/` shape.
**Prototype references:** `journeys/manager/classes.md`, `journeys/manager/prototypes/turmas/01-turmas-list.html` through `07b-nova-matricula-erro.html`, `dev-notes.md`.

**Description:**
Build the manager admin surface: template CRUD, contracts, and matrículas (enrollments) view — following `journeys/manager/prototypes/turmas/` exactly. **Session list/override/cancel is deliberately out of scope here** — `journeys/manager/classes.md`'s own header scopes this journey to configuration only (UC-079/080/096/099/103/104) and explicitly says session-level daily operations belong to `staff/classes.md`'s shared STAFF|MANAGER surface (S16); no manager-only session-management screen was ever promoted or prototyped (`docs-audit` found `01-turmas-list.html`'s "Ver sessões"/"Editar" links were dead `#` placeholders with no destination screen — this correction removes that dangling scope rather than treating it as a gap to fill). A manager wanting to manage sessions day-to-day uses S16 directly, same as a staff member. New MANAGER-only sidebar item "Turmas" (one manager entry in the `dashboard-nav.ts` registry that M25-S34 introduces; `Sidebar.tsx`, `BottomNav.tsx` and `MoreSheet.tsx` read it).

**Files to create/modify:**
- `apps/web/app/dashboard/classes/page.tsx`, `new/page.tsx`, `[id]/page.tsx`, `[id]/enrollments/page.tsx` (new)
- `apps/web/features/booking/components/dashboard/classes/ClassesListPage.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/booking/components/dashboard/classes/TemplateCreateForm.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/booking/components/dashboard/classes/StaffPickerPerSlot.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/booking/components/dashboard/classes/ContractCreateForm.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/booking/components/dashboard/classes/EnrollmentsPage.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/booking/api/class-schedule-templates.ts`, `class-access-contracts.ts`, `class-sessions.ts`, `recurring-enrollments.ts` (new — React Query hooks)
- `apps/web/shells/dashboard/model/dashboard-nav.ts` (modify — add the "Turmas" manager entry to the registry M25-S34 introduced, with its `ROUTE_FEATURES` row in `apps/web/shared/lib/billing/feature-registry.ts` if the route is feature-gated; the three nav components do not change)
- `packages/i18n/locales/{pt-BR,en}/web.json` (modify — `dashboard.nav.classes`, `dashboard.classesPage` namespace)

**Acceptance criteria — product:**
- [ ] Manager sees "Turmas" in the sidebar and can create/edit templates, manage contracts and view matrículas end to end, matching the prototype.
- [ ] All new UI copy localized pt-BR/en in the same commit.

**Acceptance criteria — technical:**
- Unit: [ ] template form validates slot/capacity rules client-side, mirrors backend errors inline
- Integration: n/a (Vitest jsdom/node only)
- Tenant isolation: n/a
- E2E: [ ] Playwright: manager creates a template, grants a contract, views matrículas
- [ ] Coverage ≥80%, `tsc --noEmit`/lint clean

---

### M24-S16 — Staff "Turmas" frontend

**Agent:** `frontend-ts`
**Complexity:** M
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`
**Dependencies:** M24-S06, M24-S08, M24-S09, M24-S14
**Pattern:** plain composition.
**Prototype references:** `journeys/staff/classes.md`, `journeys/staff/prototypes/turmas/01-turmas-proximas.html` through `05b-guest-approval-erro.html`, `dev-notes.md`.

**Description:**
Staff's own "Turmas" view — upcoming sessions (scoped to their own resource), roster, guest-approval queue, close-out with attendance/payment.

**Files to create/modify:**
- `apps/web/app/dashboard/classes/staff/page.tsx` (new — or a role-adaptive branch of S15's list page; verify against `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`'s role-adaptive precedent, mirroring UC-057's own STAFF-vs-MANAGER split)
- `apps/web/features/booking/components/dashboard/classes/SessionRoster.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/booking/components/dashboard/classes/GuestApprovalQueue.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/booking/components/dashboard/classes/CloseSessionSheet.tsx` (+ `.spec.tsx`) (new)
- `packages/i18n/locales/{pt-BR,en}/web.json` (modify)

**Acceptance criteria — product:**
- [ ] Staff sees their own upcoming turmas by default, can approve/reject guest requests, and close out a session with attendance/payment.

**Acceptance criteria — technical:**
- Unit: [ ] roster defaults every attendee PRESENT, correctly toggles NO_SHOW
- E2E: [ ] Playwright: staff closes a session, marks one no-show, records a payment
- [ ] Coverage ≥80%, `tsc --noEmit`/lint clean

---

### M24-S17 — Customer "Reservar Aula" frontend (browse + book)

**Agent:** `frontend-ts`
**Complexity:** M
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (customer-facing pages follow the same transport rules), `docs/BFF_ARCHITECTURE.md`
**Dependencies:** M24-S07, M24-S08
**Pattern:** plain composition — actor-scoped view of the Booking domain's own aggregate, lives in the `booking` slice per `CLAUDE.md` §11, not `customer`.
**Prototype references:** `journeys/customer/book-a-class.md`, `journeys/customer/prototypes/reservar-aula/00-tipo-reserva.html` through `05b-success-waitlist.html`, `dev-notes.md`.

**Description:**
Authenticated customer browses upcoming sessions for a SESSION service, books drop-in (contract or pay-per-class) or a recurring series, following the prototype's exact flow.

**Files to create/modify:**
- `apps/web/app/[slug]/classes/page.tsx`, `[serviceId]/page.tsx` (new — hotsite route, verify exact segment naming against `journeys/guest/book-a-class.md`'s already-documented `/{slug}/classes/agenda` route shape for consistency between the guest and customer paths)
- `apps/web/features/booking/components/public/ClassAgendaPage.tsx` (+ `.spec.tsx`) (new — lives in `public/` alongside the existing guest booking components per the actor-scoped-view rule, since an authenticated customer reaches this via the same hotsite route tree)
- `apps/web/features/booking/components/public/ClassBookingConfirm.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/booking/api/class-session-bookings.ts` (new)

**Acceptance criteria — product:**
- [ ] Authenticated customer browses sessions with remaining capacity, books drop-in or enrolls, matching the prototype.

**Acceptance criteria — technical:**
- Unit: [ ] full sessions show "Full — join waitlist" instead of a book button
- E2E: [ ] Playwright: customer books a drop-in session end to end
- [ ] Coverage ≥80%, `tsc --noEmit`/lint clean

---

### M24-S18 — Customer "Minha Conta" class extension frontend

**Agent:** `frontend-ts`
**Complexity:** M
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`
**Dependencies:** M24-S08, M24-S11, M24-S12
**Pattern:** plain composition — extends the existing, shipped Minha Conta bookings list.
**Prototype references:** `journeys/customer/my-account.md` (extension section), `journeys/customer/prototypes/minha-conta/08-turmas-lista.html` through `12b-waitlist-confirmed.html`, `dev-notes.md`. A waitlist offer is one seat (UC-090).

**Description:**
Extend the existing `apps/web/features/customer/components/my-account/` surface with class-booking management: view upcoming class bookings/enrollments, cancel, skip an occurrence, reschedule ("reposição"), edit attendees, manage a waitlist offer.

**Files to create/modify:**
- `apps/web/features/customer/components/my-account/ClassBookingsList.tsx` (+ `.spec.tsx`) (new — sibling to the existing `BookingsList.tsx`)
- `apps/web/features/customer/components/my-account/ClassBookingDetailPage.tsx` (+ `.spec.tsx`) (new — sibling to `BookingDetailPage.tsx`)
- `apps/web/features/customer/components/my-account/SkipOccurrenceSheet.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/customer/components/my-account/RescheduleOccurrenceSheet.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/customer/components/my-account/EditAttendeesSheet.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/customer/components/my-account/WaitlistOfferBanner.tsx` (+ `.spec.tsx`) (new)

**Acceptance criteria — product:**
- [ ] Customer manages every class booking/enrollment state from Minha Conta, matching the prototype's states (recorrente, waitlist, promovida, etc.).

**Acceptance criteria — technical:**
- Unit: [ ] skip/reschedule sheets enforce the tenant's configured windows client-side, mirror backend errors inline
- E2E: [ ] Playwright: customer skips one occurrence and reschedules it to a replacement
- [ ] Coverage ≥80%, `tsc --noEmit`/lint clean

---

### M24-S19 — Guest "Book-a-Class" frontend

**Agent:** `frontend-ts`
**Complexity:** M
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`, `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md`
**Dependencies:** M24-S03, M24-S07, M24-S08
**Pattern:** plain composition.
**Prototype references:** `journeys/guest/book-a-class.md`, `prototypes/guest/book-a-class/*.html`.
**To settle at `/story-discovery M24-S19`:** the reference draws more states than the criteria below name (waitlist, loading, empty, error, expired link, pending approval, class filled), so each needs a criterion or an explicit exclusion; the story also replaces the drafted markup in `apps/web/design-system/spec-screens/journeys/book-a-class/`, regenerates the export and updates the journey's manifest and `GAP` status.

**Description:**
Anonymous visitor browses a tenant's class agenda, verifies email, and requests a trial/drop-in seat (solo or named group) without an account — exactly per `journeys/guest/book-a-class.md`'s already-drafted flow.

**Files to create/modify:**
- `apps/web/app/[slug]/classes/agenda/page.tsx`, `[sessionId]/access/page.tsx`, `[sessionId]/waitlist/page.tsx` (new, the journey's routes with English segments)
- `apps/web/features/booking/components/public/GuestClassAgendaPage.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/booking/components/public/GuestClassAccessFlow.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/booking/components/public/GuestClassVerificationPending.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/booking/components/public/GuestClassWaitlistStatus.tsx` (+ `.spec.tsx`) (new)

**Acceptance criteria — product:**
- [ ] Guest browses the agenda, verifies email, and books a solo or group trial seat, matching the prototype's three auth states (`02-class-access.html` guest, `02b2-class-access-contract.html` contract customer, `02b3-class-access-pay-per-class.html` customer without a contract).
- [ ] `guestAccessEnabled=false` services never surface the guest path.

**Acceptance criteria — technical:**
- Unit: [ ] auto-hides guest booking CTA when `guestAccessEnabled=false`
- E2E: [ ] Playwright: guest verifies email and books a solo trial seat end to end
- [ ] Coverage ≥80%, `tsc --noEmit`/lint clean

---

### M24-S20 — Class entry point on the booking page — SESSION services link to the class agenda

**Agent:** `frontend-ts`
**Complexity:** S
**Docs to load:** `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md`, `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (hotsite equivalent conventions), `docs/BFF_ARCHITECTURE.md` § Web → BFF Transport Layer, `docs/ENGINEERING_RULES_FRONTEND.md` § Hotsite full-page components
**Dependencies:** M24-S17, M24-S19 (the class-agenda routes this story links to), M23-S11a (the Step 1 service list this story extends), M23-S29 (the public service list exposes `bookingModel`)
**Pattern:** plain composition — one extra card variant in the existing `ServiceSelectionStep`; no new pattern.
**Prototype references:** the existing screens of `journeys/guest/prototypes/book-a-service/` do not change; the destination screens are `prototypes/guest/book-a-class/01-class-agenda.html` and `journeys/customer/prototypes/reservar-aula/`. This story needs one new prototype variant of the booking-page Step 1 showing a class card (drafted at its own `/story-discovery`, per `journeys/README.md`).

**Description:**
`POST /bookings` rejects any service whose `bookingModel` is not `APPOINTMENT` (`booking-request-subject.helpers.ts`), so the appointment flow's Step 1 (M23-S11a) lists only `APPOINTMENT` services — a `SESSION` (class) service must never be selectable there. Without this story a tenant that offers classes has no way to reach them from the booking page: the class agenda routes (`/[slug]/classes`, M24-S17 for customers; `/[slug]/classes/agenda`, M24-S19 for guests) exist but nothing links to them. This story adds the entry point: the Step 1 list shows each `SESSION` service as a non-selectable "Ver turmas" card, below the appointment services, that routes to the class agenda for that service (`serviceId` retained). It replaces the type-selector screen (16) that was removed from M23 — a class is just another service in the same list, rendered differently by `bookingModel`.

**Open items carried into `/story-discovery M24-S20`:** (1) one link or two — the customer (`/classes`) and guest (`/classes/agenda`) routes differ, so the card either detects authentication (as `BookingForm` already does with `getHotsiteCustomerProfile`) or the two routes are unified; (2) whether the `BOOKING_CTA` hotsite module should route straight to the agenda when the tenant has only `SESSION` services; (3) whether a basket mixing an appointment service and a class is simply impossible (the class card is not selectable) or needs an explanation; (4) `guestAccessEnabled = false` services — hidden from guests, shown to customers only.

**Backend/BFF:** none — `bookingModel` and `guestAccessEnabled` come from the public service list M23-S29 whitelists (add `guestAccessEnabled` to that whitelist if M24-S03 exposes it there — verify at discovery).

**Files to create/modify:**
- `apps/web/features/booking/components/public/ServiceSelectionStep.tsx` (+ `.spec.tsx`) (modify — render `SESSION` services as link cards, keep them out of the selectable basket and out of the total)
- `apps/web/features/booking/components/public/ClassServiceLinkCard.tsx` (+ `.spec.tsx`) (new — hotsite-styled with `--ba-*` tokens)
- `packages/i18n/locales/{pt-BR,en}/web.json` (modify — new keys under the existing `booking` namespace, both locales in the same commit)
- `journeys/guest/book-a-service.md`, `journeys/customer/book-a-service.md` and both `dev-notes.md` (modify — the class-card variant; a new `01`-series prototype screen for it)

**Acceptance criteria — product:**
- [ ] A tenant offering both appointment and class services sees both in the booking page's Step 1; selecting an appointment service starts the booking flow, a class card links to the class agenda instead and cannot be added to the basket.
- [ ] A tenant with no `SESSION` services sees Step 1 exactly as M23-S11a leaves it.
- [ ] The card never appears for a service the visitor may not book (`guestAccessEnabled = false` for a guest, per M24-S19).

**Acceptance criteria — technical:**
- Unit:
  - [ ] `ServiceSelectionStep` renders a `SESSION` service as a link card and excludes it from the selected set, the total and the "Próximo" enablement
  - [ ] `ClassServiceLinkCard` renders its route per the guest/customer decision and respects `guestAccessEnabled`
- Integration: n/a — no `.integration.spec.ts` tier for `apps/web`
- Tenant isolation: n/a — hotsite already tenant-scoped by slug
- E2E:
  - [ ] Playwright: a visitor on the booking page follows a class card to the class agenda
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

### M24-S21 — Tenant onboarding bootstrap from preset — backend + BFF, appointment presets A/B/C/G (moved from M23-S10)

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** L
**Docs to load:** `docs/USE_CASES.md` UC-075, `docs/discovery/multivertical-booking/multivertical-booking_ONBOARDING_PRESETS.md` (preset taxonomy, minimum-answer shape per preset), `docs/API_CONTRACTS.md` § Tenant Onboarding Bootstrap, `docs/DOMAIN_EVENTS.md` § `TenantSchedulingBootstrapped`, `docs/DOMAIN_MODEL.md` § `Resource` (M21), `Service` extensions (M22)
**Dependencies:** M21-S01 (`Resource`), M22-S01 (`Service` extensions: `resourceRequirements`). Moved from M23-S10 on 2026-10-10; no M23 story depends on it. `M24-S05` (the SESSION presets) extends it.
**Pattern:** Orchestration use case — one transaction creating a `Resource`/`Service` graph in dependency order; no new named pattern, but this is the first use case in the Booking context to orchestrate two aggregate types' creation atomically, so verify the transaction-manager usage against `docs/ENGINEERING_RULES_BACKEND.md` § Transactions — read closely (cross-aggregate writes, single `txManager.run()`).

**Description:**
`BootstrapTenantSchedulingUseCase` takes a `presetId` (A/B/C/G only — a SESSION preset D/E/F is accepted at the API layer per the contract but this story's implementation only completes the appointment-only presets; a SESSION preset's session-half stays inert exactly as UC-075 A1 describes, real work deferred to M24) and per-preset minimum answers, and creates: the tenant's `Resource` graph (staff/room/equipment wrappers, skipping the `LOCATION` row if M21-S02's backfill already ran — check first, never duplicate), the `Service` graph (with `resourceRequirements`/booking policy pre-filled per the preset), and working hours, all in one transaction. Failure at any point rolls back the whole configuration (UC-075 A3) — no partially-configured tenant is ever published.

**Backend use case steps:**
1. Validate the preset's minimum answers (`422` on invalid, A2, returns to the relevant wizard step).
2. Inside one `txManager.run()`: create/verify the `LOCATION` resource, create additional resources per the preset's answers (e.g. named staff for a salon preset), create services with pre-filled `resourceRequirements`/policy per the preset's technical mapping, set working hours.
3. Publish `TenantSchedulingBootstrapped` after commit.
4. Return the generated configuration as an editable review (a read projection of what was just created, not a new aggregate).

**Backend HTTP surface:** new `POST /onboarding/bootstrap`. `MANAGER`-only. Body/response exactly per `docs/API_CONTRACTS.md`.

**BFF endpoint spec:** new `apps/bff/src/features/booking/onboarding.controller.ts` + `.schemas.ts` + `.types.ts` — the per-preset minimum-answer shape needs its own Zod union, one variant per preset; don't collapse into a loose `Record<string, unknown>` (violates the schema-level-enforcement rule in `CLAUDE.md` §7's critical invariants list for a similar per-type-data shape).

**Files to create/modify:**
- `apps/backend/src/contexts/booking/domain/services/preset-configuration.service.ts` (+ `.spec.ts`) (new — pure mapping from preset+answers to the concrete `Resource`/`Service` graph; kept separate from the use case so the mapping table is unit-testable in isolation)
- `apps/backend/src/contexts/booking/application/use-cases/bootstrap-tenant-scheduling.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/booking/application/dtos/bootstrap-tenant-scheduling.dto.ts` (new — one variant per preset A/B/C/G)
- `apps/backend/src/contexts/booking/infrastructure/controllers/onboarding.controller.ts` (+ specs) (new)
- `packages/types/src/error-codes.ts` + both `errors.json` (modify — `BOOKING_ONBOARDING_ANSWERS_INVALID`, `BOOKING_ONBOARDING_ALREADY_CONFIGURED`)
- `apps/bff/src/features/booking/onboarding.controller.ts` (+ `.schemas.ts`, `.types.ts`, specs) (new)
- `apps/backend/http/booking/onboarding.http` (new)

**Acceptance criteria — product:**
- [ ] Manager completing Preset A/B/C/G's minimum-answer wizard gets a fully working scheduling configuration in one action.
- [ ] Invalid minimum answers return to the relevant wizard step, never a generic error.
- [ ] A failure partway through never leaves a half-configured tenant.
- [ ] A SESSION preset (D/E/F) bootstraps its appointment half correctly; the session half is visibly inert, not broken or silently dropped.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Preset-configuration mapping produces the exact expected `Resource`/`Service` graph per preset (one test per preset A/B/C/G)
  - [ ] Rejects invalid minimum answers per preset with a field-level error
- Integration:
  - [ ] Full bootstrap for each of A/B/C/G persists real `resources`/`services` rows in one transaction
  - [ ] A forced mid-transaction failure leaves zero rows (rollback verified)
  - [ ] Re-running bootstrap on an already-configured tenant is rejected (`BOOKING_ONBOARDING_ALREADY_CONFIGURED`), not silently duplicated
- Tenant isolation:
  - [ ] Bootstrap only ever writes rows for the calling tenant
- E2E: none — covered by M24-S22
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M24-S22 — Manager onboarding wizard frontend (moved from M23-S15)

**Agent:** `frontend-ts`
**Complexity:** L
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`, `docs/BFF_ARCHITECTURE.md` § Web → BFF Transport Layer, `docs/API_CONTRACTS.md` § Tenant Onboarding Bootstrap, `docs/discovery/multivertical-booking/multivertical-booking_ONBOARDING_PRESETS.md`
**Dependencies:** M24-S21 (BFF endpoints), M24-S05 (SESSION presets — the wizard covers all seven). Moved from M23-S15 on 2026-10-10.
**Pattern:** plain composition — a new multi-step wizard; no existing precedent to extend, but follows the same step-form conventions as the hotsite booking flow.
**Prototype references:** `journeys/manager/onboarding.md`, `journeys/manager/prototypes/onboarding/01-onboarding-preset.html`, `01b-onboarding-preset-erro.html`, `dev-notes.md`

**Description:**
Build the preset-selection + minimum-answer wizard from the relocated prototype, ending in the "generated configuration as editable review" screen. Surfaces per-preset validation errors inline (422 → wizard step, per UC-075 A2).

**Files to create/modify:**
- `apps/web/app/dashboard/onboarding/page.tsx` (new)
- `apps/web/features/booking/components/dashboard/onboarding/OnboardingPresetPicker.tsx` (+ spec) (new)
- `apps/web/features/booking/components/dashboard/onboarding/OnboardingAnswersForm.tsx` (+ spec) (new — one variant per preset A–G)
- `apps/web/features/booking/components/dashboard/onboarding/OnboardingReview.tsx` (+ spec) (new)
- `apps/web/features/booking/api/onboarding.ts` (new)
- `packages/i18n/locales/{pt-BR,en}/web.json` (modify — `dashboard.onboardingPage` namespace)

**Acceptance criteria — product:**
- [ ] Manager completes the wizard for any of Presets A–G and reviews the generated configuration.
- [ ] Invalid answers surface inline at the relevant step, not a generic error page.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Preset picker + per-preset answer form render/validate correctly per fixture
- Integration: n/a
- Tenant isolation: n/a — client-side
- E2E:
  - [ ] Playwright: full bootstrap wizard for at least one preset end-to-end against the real BFF/backend
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

## Coverage check — every UC-078–107 addressed

UC-078 (S03) · UC-079/080 (S01) · UC-081 (S04) · UC-082/083 (S06) · UC-084 (S08) · UC-085 (S04's shared read model, consumed by S17/S19) · UC-086/087/088 (S07) · UC-089 (S08) · UC-090 (S08) · UC-091 (S08) · UC-092 (S10) · UC-093 (S11) · UC-094 (S11) · UC-095 (S11) · UC-096 (exception model S01; operation S08) · UC-097 (S07) · UC-098 (S09) · UC-099 (S02) · UC-100 (S10) · UC-101 (S14) · UC-102 (S11) · UC-103/104 (S13) · UC-105 (S12) · UC-106 (S10) · UC-107 (S14). All 30 covered, no gaps, no duplicates.
