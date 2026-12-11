# TD65 — ONE-OFF-BOOKING-AUTO-CONFIRM

## Status

- **Type**: Technical Debt / Booking approval policy (product-rule gap)
- **Priority**: Medium (a tenant that sets a service to `AUTO_CONFIRM` still gets `PENDING` requests for every one-off booking and must approve each by hand; no data is wrong, but the setting does not do what its name and the docs promise)
- **Context**: Booking (aggregate, request use cases, approval), Notification (booking emails), Loyalty (consumes booking events), BFF/web booking flows
- **Created**: 2026-11-29
- **Discovered**: TD63-S0 story discovery, while re-verifying the documentation audit against the code. The user decided the intended rule there.
- **State**: ✅ Done — Story 0 discovered (2026-12-10); Story 1 (backend) done, merged via PR #907 (2026-12-11); Story 2 (web) done, merged via PR #909 (2026-12-11).
- **Related**: `archive/td/TD63-DOCUMENTATION-AUDIT-DRIFT.md` (the docs already describe the intended rule and state today's behavior as this gap), `docs/USE_CASES.md` UC-055, UC-001/UC-002, UC-061–065, UC-070, `docs/discovery/multivertical-booking/multivertical-booking.md` (decision items 20, 21 and 32: service-owned approval policy with a tenant default, snapshotted onto the booking)

## Problem

A service's effective approval mode (`Service.defaultApprovalMode`, inheriting `tenants.settings.booking.autoApproveEnabled` when `null`, resolved by `resolveApprovalMode` in `service-result.mapper.ts`) is only consulted by the recurring-schedule path (`request-recurring-booking-schedule.use-case.ts` via `getAutoApproveEnabled`, and `recurring-booking-schedule-request.helpers.ts` `resolveApprovalStatus`). A one-off request never reads it:

- `Booking.requestBooking` always builds a `PENDING` booking (`apps/backend/src/contexts/booking/domain/booking.aggregate.ts` ~239, `buildRequestedProps` ~366).
- `persistRequestedBooking` defaults the occupancy rows to `HOLD`; only `create-booking-by-staff.use-case.ts` passes `COMMITTED`.
- The one-off request use cases are `request-booking.use-case.ts` (guest) and `request-authenticated-booking.use-case.ts` (customer); `submit-guest-booking-info.use-case.ts` handles the answer to an information request.

So `AUTO_CONFIRM` on a service does nothing for a one-off booking, although `docs/USE_CASES.md` UC-055 and the M23 appointment use cases were written to promise an `APPROVED` booking. The intended rule, decided on 2026-11-29: a one-off customer, guest or authenticated booking request on an `AUTO_CONFIRM` service creates an `APPROVED` booking directly; a `MANUAL_APPROVAL` service keeps creating a capacity-holding `PENDING` one with a hold.

The documented design already supports this: the multivertical-booking discovery makes approval a service-owned policy with a tenant default, snapshotted onto the booking, and `autoApproveEnabled` only supplies the default.

### Why this matters

A tenant that picks `AUTO_CONFIRM` (or leaves the tenant default on) expects bookings to confirm themselves. Today every request waits for a manager, holds its slot for the hold duration and can expire unanswered. Customers get no instant confirmation, and managers get an approval queue they chose not to have.

## Chosen approach

Investigate first, then write implementation stories. No code changes in this TD's own story.

## Stories

### Story 0 — Investigate one-off AUTO_CONFIRM and write the implementation stories ✅ Done

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-055, UC-001/002, UC-061–065, UC-070, UC-108; `docs/BUSINESS_LOGIC_REFERENCE.md` § `resource_occupancy.lock_state` lifecycle and the booking state machine; `docs/DOMAIN_EVENTS.md` BookingRequested, BookingApproved; `docs/DOMAIN_MODEL.md` Booking and Service; `docs/TENANTS_SETTINGS_SCHEMA.md` `autoApproveEnabled`; `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers and § Transactions; `docs/LOCK_CATALOG.md` § The order locks are taken in; `docs/discovery/multivertical-booking/multivertical-booking.md` decision items 20, 21 and 32; `docs/STORY_SCHEMA.md`
**Dependencies:** none
**Pattern:** plain composition — no named pattern applies (investigation; the pattern for the implementation stories is chosen in their own discovery)
**Discovered:** 2026-11-29, TD63-S0 story discovery

**Description:**

Establish exactly how a one-off request on an `AUTO_CONFIRM` service should create an `APPROVED` booking, and turn the answer into implementation stories. The investigation answers, with file:line evidence:

1. **Where the approval mode is resolved for a one-off request.** The recurring path reads it through `getAutoApproveEnabled` / `resolveApprovalStatus`; the service result mapper resolves `resolveApprovalMode`. Decide whether the one-off use cases reuse that resolver, and what to do for a basket of several services with different modes (the request carries lines; the hold duration already takes the longest `manualHoldMinutes`). Candidates to compare: an `AUTO_CONFIRM` basket only when every line is `AUTO_CONFIRM`, versus any line forcing `PENDING`.
2. **The aggregate shape.** `requestBooking` never produces `APPROVED`. The staff path (`createBookingByStaff`, UC-108) and the recurring occurrence path (M23-S05) already create `APPROVED` directly; compare their factories and decide whether a third factory, a parameter on `requestBooking`, or reuse of the staff factory is the smallest correct change. Record whether `PENDING → APPROVED` as one step needs a `booking_status_transitions` row (the recurring occurrences write none; staff creation does not either).
3. **Occupancy.** `AUTO_CONFIRM` bookings must take `COMMITTED` occupancy rows directly, not `HOLD` rows with `hold_expires_at`. Check the exclusion constraint, the resource locks and the lock order in `docs/LOCK_CATALOG.md`, the `ExpireBookingHoldsJob` selection, and the worklist and availability-alert consumers of freed slots.
4. **Events and emails.** Today `BookingRequested` drives the manager alert and the customer "request received" email, and `BookingApproved` the customer confirmation. Decide what an auto-approved one-off raises: `BookingApproved` only (as UC-108 staff creation and the M23-S05 occurrences do), or both. List every consumer (Notification handlers, Loyalty, audit-log, availability-alert matcher) and what each needs. Guest bookings carry no `customerId`: check the guest email path.
5. **Guest and information-request flows.** `INFO_REQUESTED` and `submit-guest-booking-info.use-case.ts` only exist for `PENDING`; confirm nothing breaks when a booking is never `PENDING`. Check the intake-schema and attachment flows that assume a pending booking.
6. **The settings snapshot.** The discovery decisions say the approval mode is snapshotted onto the booking. Check whether `Booking` stores it today (`approvalMode`/policy snapshot fields) and whether the one-off path must store it.
7. **Surfaces.** BFF and web: the booking success screens for a request (`PENDING`) versus a confirmation (`APPROVED`) in `apps/web/features/booking`, the customer "Meus agendamentos" sections, and the dashboard approval queue; plus the docs and journeys that describe `AUTO_CONFIRM` (TD63-S0 already describes the intended rule and the gap and cites this TD; they change again when the behavior ships).
8. **Existing tenants.** `autoApproveEnabled` defaults to `false`, but a tenant may already have `true`, or a service `AUTO_CONFIRM`, expecting the documented behavior. Decide whether turning the behavior on needs a flag, a staged rollout, or a note (the repo uses `FEATURE_FLAG_XYZ` env vars for flags).

Output: a decision record appended to this file, then the implementation stories appended with `/create-story` (backend aggregate and use cases; Notification/Loyalty consumer changes if any; BFF/web success screens; docs and journey updates), each with its own tests, tenant-isolation scenario and E2E plan. No code changes in this story.

**Backend use case steps:** none (investigation)
**Backend HTTP surface:** none
**BFF endpoint spec:** none
**Prototype references:** none (the booking success screens are checked in item 7; the implementation stories carry any journey references)
**New migration / i18n keys / env vars / feature flags:** none in this story; the investigation decides whether the implementation needs a feature flag

**Files to create/modify:**
- `td/TD65-ONE-OFF-BOOKING-AUTO-CONFIRM.md` (this file: the decision record below and the appended stories S1 and S2). Nothing else.

**Acceptance criteria — product:**
- [x] Every question 1–8 above has a recorded, source-backed answer (§ Decision record).
- [x] The decision record states the final rule for a multi-service basket, the events and emails an auto-approved one-off produces, and how existing `AUTO_CONFIRM` tenants are treated.
- [x] The implementation stories are appended to this TD in the canonical schema, dependency-ordered (Story 1, then Story 2).

**Acceptance criteria — technical:**
- Unit: none — investigation only.
- Integration: none.
- Tenant isolation: the cross-tenant scenarios are named in Story 1 (T-28) and Story 2 needs none (no data access).
- E2E: none — Story 2 names it (W-5).
- [x] No code changes in this story (the only changed file is this one).

**Resolved during story-discovery (2026-12-10):**
- **Pattern:** plain composition — one named aggregate factory per entry state (the repo convention: `materializeRecurringOccurrence`, `createByStaff`) plus one pure resolver helper. Force: keep `Booking.requestBooking` PENDING-only and reuse the born-APPROVED persistence path (`occupancyLockState: 'COMMITTED'`) that UC-108 already proves.
- **Decisions:** 1. Basket rule → auto-confirm only when EVERY service resolves to `AUTO_CONFIRM`, otherwise `PENDING` with a hold (decided by: user). 2. Approval-mode snapshot → none; the canonical `docs/DOMAIN_MODEL.md` (Service booking-policy block) wins over the discovery doc's "snapshotted" line, an auto-approved booking is recognisable as `approvedBy` null with no `createdByStaffId` and no `recurringScheduleId`, no migration (decided by: user). 3. Aggregate and resolver → new factory `Booking.requestAutoApprovedBooking` plus a helper reusing `resolveApprovalMode` (decided by: user). 4. Rollout → no feature flag, Story 1 then Story 2 (decided by: user). 5. Events → the booking is born `APPROVED` and raises `BookingApproved` only, no `BookingRequested`, no manager email (decided by: user, earlier in this session). 6. `BookingApproved.approvedBy` becomes `string | null` (null = approved automatically), `eventVersion` stays 1: no subscriber reads the field (evidence in the decision record) (decided by: user's event instruction plus evidence).
- **Design review:** helper `booking-approval-mode.helpers.ts` is a pure function (no port needed; the tenant default arrives as input `tenantAutoApproveEnabled` from `BookingController`, like `tenantServiceBufferMinutes`) · second implementation would be `Service.effectiveApprovalMode` (declined for scope) · likely next changes: per-line policy touches only the helper; a manager "booking confirmed" email is a new notification type and touches neither factory nor helper.
- **Out of scope / Non-goals:** a manager notification for auto-confirmed bookings; an approval-mode snapshot column; moving resolution into `Service`; recurring-path changes; class sessions (M24, not built).
- **Independent review:** Codex, 1 round, VERDICT `BLOCKED_NEEDS_DECISION` (0 critical, 5 important, 2 minor); every finding re-verified; all accepted or turned into a user decision; the user's four answers matched the recommendations, so no second round.
- **Not verified:** actual staging tenant settings; `BookingStatusHistory` rendering with an empty history (UC-108 is the precedent); whether the outbox test app also wires the audit-log handler.

## Decision record (answers to questions 1–8)

1. **Where the mode is resolved.** One-off requests resolve it per service with the existing `resolveApprovalMode` (`apps/backend/src/contexts/booking/application/use-cases/service-result.mapper.ts`), the same resolver the recurring path uses (`request-recurring-booking-schedule.use-case.ts`). The tenant default comes from the request's tenant settings, passed by `BookingController` as `tenantAutoApproveEnabled` (no extra read). Basket: `AUTO_CONFIRM` only when every service in the basket resolves to `AUTO_CONFIRM`; any `MANUAL_APPROVAL` service keeps the whole booking `PENDING` with the existing hold (longest `manualHoldMinutes`, floor 30).
2. **Aggregate shape.** A third factory `Booking.requestAutoApprovedBooking(RequestBookingInput)` next to `createByStaff` and `materializeRecurringOccurrence`, sharing `buildRequestedProps` and `buildLines`: status `APPROVED`, `approvedAt = now`, `approvedBy = null`, `createdByStaffId = null`, type GUEST or CUSTOMER as in `requestBooking`. Born-APPROVED creation writes no `booking_status_transitions` row (the `createByStaff` integration test asserts 0 rows). Correction to question 4's wording: recurring occurrences raise NEITHER booking event (`booking.aggregate.ts` comment on `materializeRecurringOccurrence`, `docs/DOMAIN_MODEL.md`); only `createByStaff` raises `BookingApproved`.
3. **Occupancy.** `persistRequestedBooking` already takes `occupancyLockState: 'COMMITTED'` (null `hold_expires_at`), as `create-booking-by-staff.use-case.ts` does. `COMMITTED` is never downgraded to `REQUESTED`, so for a degenerate (LOCATION-fallback) service a born-APPROVED booking is inside the exclusion constraint: a second concurrent request for the same slot now gets `409 BOOKING_SLOT_UNAVAILABLE` where two `PENDING` requests used to coexist. Locks: same transaction and acquisition order as today (`docs/LOCK_CATALOG.md`, one-off creation: shared bookable-until lock, service rows, resource locks); no new lock, no catalog change. `ExpireBookingHoldsJob` selects only `PENDING` bookings with a `HOLD` row, so it never touches a born-APPROVED booking.
4. **Events and emails.** Only `BookingApproved` (customer confirmation email, guests included as for UC-108), `approvedBy: null`. No `BookingRequested`, therefore no manager "Novo agendamento recebido" email (accepted consequence, follow-up outside this TD). Consumers: Notification `BookingApprovedHandler` (does not read `approvedBy`), `BookingAuditLogHandler` (generic), Loyalty none (it consumes only `BookingCompleted`); no availability-alert or worklist consumer of either event. Rolling deploy: the bus routes by event name only and no subscriber reads `approvedBy`, so an old reader that receives `null` ignores it; the flow test T-32 proves the JSONB round-trip. No new topic, subscription or Foundation apply (the topic and subscriptions exist).
5. **Guest and information-request flows.** `requestMoreInfo` is valid only from `PENDING` and `submitInformation` only from `INFO_REQUESTED`, so a booking that is never `PENDING` never enters them; `approve()` on an `APPROVED` booking already throws `InvalidBookingTransitionError`. Intake answers, attendees and photos are built before the status is decided and are identical on both paths.
6. **Settings snapshot.** `Booking` stores no approval mode and none is added (decision 2). The `docs/discovery/multivertical-booking/multivertical-booking.md` line "the effective mode plus hold duration are snapshotted" is superseded by the canonical `docs/DOMAIN_MODEL.md` (the hold deadline lives on the `HOLD` occupancy row; the mode is not stored); Story 1's docs sweep corrects the discovery line.
7. **Surfaces.** BFF: no source change (`POST /bookings` and `/bookings/authenticated` forward the body; `BookingResponse.status` is a string). Customer "Meus agendamentos": status-driven and already renders `APPROVED` (`BookingListItem.tsx`). Staff approval queue: the list defaults to `PENDING,INFO_REQUESTED`, so a born-APPROVED booking never enters it. The web success screen (`ConfirmationStep.tsx`, one component for the guest and customer flows) always says "Solicitação enviada!": Story 2. Docs to correct: `docs/USE_CASES.md` (UC-001/002/055, the cluster intro, UC-070 step 4), `docs/TENANTS_SETTINGS_SCHEMA.md`, `docs/DATABASE_SCHEMA.md`, `docs/BUSINESS_LOGIC_REFERENCE.md`, `docs/DOMAIN_EVENTS.md`, `docs/DOMAIN_MODEL.md`, `docs/API_CONTRACTS.md`, and the journeys (Story 2).
8. **Existing tenants.** No flag. `autoApproveEnabled` defaults to `false` and no service is seeded `AUTO_CONFIRM`, so nothing changes for a tenant that did not opt in; an opted-in tenant gets the documented behaviour on deploy. There is no production yet, so the only window is a staging tenant seeing "Solicitação enviada!" on a confirmed booking between Story 1 and Story 2: note it in Story 1's PR body. Existing `PENDING`/`HOLD` bookings are untouched.

**Consequences accepted:** a customer cannot self-cancel an auto-confirmed booking inside the cancellation window (it is `APPROVED` from birth, as after a staff approval); the manager gets no email for it; a degenerate service on `AUTO_CONFIRM` refuses a concurrent second request for the same slot.

### Story 1 — One-off AUTO_CONFIRM: backend creates the booking APPROVED ✅ Done

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-001, UC-002, UC-055, UC-108; `docs/BUSINESS_LOGIC_REFERENCE.md` § `resource_occupancy.lock_state` lifecycle; `docs/DOMAIN_EVENTS.md` BookingRequested, BookingApproved; `docs/DOMAIN_MODEL.md` Booking; `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers and § Transactions; `docs/LOCK_CATALOG.md` § The order locks are taken in; `docs/TESTING_STRATEGY.md`; this TD's Decision record
**Dependencies:** TD65-S0 (this discovery)
**Pattern:** plain composition — a named factory per entry state plus a pure resolver helper (force: `requestBooking` stays PENDING-only; the born-APPROVED persistence path already exists)

**Description:**

A one-off guest or customer request on a service whose effective approval mode is `AUTO_CONFIRM` (every service of the basket, decision record 1) creates an `APPROVED` booking directly, with `COMMITTED` occupancy and no hold, raising `BookingApproved` only. A `MANUAL_APPROVAL` basket behaves exactly as today. The mode comes from `resolveApprovalMode` per service and the tenant default `tenants.settings.booking.autoApproveEnabled`, passed by `BookingController` as `tenantAutoApproveEnabled`.

**Backend use case steps:** `RequestBookingUseCase` and `RequestAuthenticatedBookingUseCase`: (1) resolve the services as today; (2) `resolveOneOffApprovalMode(serviceMap values, input.tenantAutoApproveEnabled)`; (3) on `AUTO_CONFIRM` build with `Booking.requestAutoApprovedBooking(...)` and pass `occupancyLockState: 'COMMITTED'` to `persistRequestedBooking`, otherwise unchanged; (4) every other check (booking window including minimum notice, hours gate, bookable-until cap, conflicts, intake, customer phone) is unchanged and not exempted.
**Backend HTTP surface:** reuses `POST /bookings` and `POST /bookings/authenticated`; the `201` body's `status` is now `PENDING` or `APPROVED`. No new route, no `.http` change.
**BFF endpoint spec:** none (forwards the body).
**Prototype references:** none.
**New migration / i18n keys / env vars / feature flags:** none.
**Transaction and network I/O placement:** unchanged; the whole write stays inside the existing `persistRequestedBooking` transaction (events flush through the repository save, no I/O added).

**Files to create/modify:**
- `apps/backend/src/contexts/booking/domain/booking.aggregate.ts` (new factory; `buildApprovedEvent` takes `string | null`)
- `apps/backend/src/contexts/booking/domain/events/booking-approved.event.ts` (`approvedBy: string | null`)
- `apps/backend/src/contexts/booking/domain/booking.spec.ts`
- `apps/backend/src/contexts/booking/application/use-cases/booking-approval-mode.helpers.ts` (create) and `booking-approval-mode.helpers.spec.ts` (create)
- `apps/backend/src/contexts/booking/application/use-cases/request-booking.use-case.ts`, `request-authenticated-booking.use-case.ts` and their `.spec.ts`
- `apps/backend/src/contexts/booking/application/use-cases/booking-request.helpers.ts` (comments only: they say every one-off starts PENDING)
- `apps/backend/src/contexts/booking/infrastructure/controllers/booking.controller.ts` and `booking.controller.spec.ts`
- `apps/backend/src/contexts/booking/infrastructure/controllers/booking.controller.integration.spec.ts`, `cron-booking.controller.integration.spec.ts`
- `apps/backend/src/shared/infrastructure/outbox/outbox-full-topology.integration.spec.ts`
- `apps/backend/src/contexts/booking/application/use-cases/create-booking-by-staff.use-case.spec.ts` (it builds `RequestAuthenticatedBookingUseCase` and calls `execute` with a literal input at `:104,:313`: add `tenantAutoApproveEnabled: false`, keep its manual-path expectations)
- `apps/backend/src/contexts/notification/infrastructure/events/booking-approved.handler.spec.ts` (T-35)
- `apps/backend/src/test/builders/booking/booking-approved-event.builder.ts` (add `withApprovedBy(string | null)`; it hardcodes a staff id today, `:22,:53`)
- docs: `docs/USE_CASES.md`, `docs/TENANTS_SETTINGS_SCHEMA.md`, `docs/DATABASE_SCHEMA.md`, `docs/BUSINESS_LOGIC_REFERENCE.md`, `docs/DOMAIN_EVENTS.md`, `docs/DOMAIN_MODEL.md`, `docs/API_CONTRACTS.md`, `docs/discovery/multivertical-booking/multivertical-booking.md` (the "snapshotted" line), and every remaining "known gap / TD65" sentence (`grep -rn TD65 docs journeys`)
- verify-only: `apps/bff/**`, `packages/types/**`, `service-entity.builder.ts` (`withDefaultApprovalMode`), `packages/i18n/locales/*/web.json` `autoApproveHint`, `BookingListItem.tsx`

**Acceptance criteria — product:**
- [ ] A guest or customer one-off request on an `AUTO_CONFIRM` service (or a null service mode with the tenant default on) returns `201` with `status: "APPROVED"`; the slot is held as committed with no expiry.
- [ ] A basket with any `MANUAL_APPROVAL` service stays `PENDING` with its hold; a service explicit `MANUAL_APPROVAL` wins over a tenant default of on.
- [ ] The customer gets the booking-confirmed email and no manager request email.
- [ ] Docs no longer describe the one-off gap.

**Acceptance criteria — technical:**
- Unit:
  - [ ] T-1..T-4 `Booking.requestAutoApprovedBooking()` in `domain/booking.spec.ts`: `APPROVED`, `approvedAt` set, `approvedBy` and `createdByStaffId` null; exactly one `BookingApproved` (null `approvedBy`) and no `BookingRequested`, with the envelope fields; no status transition; no-lines and pickup-address invariants, GUEST and CUSTOMER
  - [ ] T-4b lifecycle on a factory-born booking (null approver), `domain/booking.spec.ts`: `complete`, `markNoShow`, `reschedule` and `cancel` all work as for any `APPROVED` booking, and `approve()` still throws `InvalidBookingTransitionError`
  - [ ] T-35 `booking-approved.handler.spec.ts`: the handler sends the customer email for both the old payload (`approvedBy` a staff id) and the new one (`approvedBy` null), forwarding only the fields it reads
  - [ ] T-5/T-6 `booking-approval-mode.helpers.spec.ts`: all-AUTO, one-MANUAL, same service twice; null plus tenant on/off, explicit MANUAL plus tenant on, explicit AUTO plus tenant off
  - [ ] T-7/T-8 guest and customer use-case specs: `AUTO_CONFIRM` saves an `APPROVED` booking with `COMMITTED` rows and null expiry and publishes `BookingApproved` only
  - [ ] T-9 manual service stays `PENDING` + `HOLD` + `BookingRequested`; T-9b a degenerate manual service stays `PENDING` + `REQUESTED` with no expiry; T-10 mixed basket stays `PENDING` with the longest hold
  - [ ] T-11 slot taken → `BookingSlotUnavailableError`, nothing saved or published; T-12 closed day and outside hours still refused; T-13 minimum notice and past start still refused (not staff-exempt); T-14 the bookable-until cap still applies and its shared lock is still first; T-15 customer without phone still refused before any write
  - [ ] T-16 `booking.controller.spec.ts`: `tenantAutoApproveEnabled` forwarded from `ctx.settings.booking.autoApproveEnabled` on both request endpoints and not added to `/staff`
- Integration (`booking.controller.integration.spec.ts` unless stated):
  - [ ] T-22/T-23 guest and customer `AUTO_CONFIRM`: `201 APPROVED`; DB booking `APPROVED`, `approved_at` set, `approved_by` and `created_by_staff_id` NULL; occupancy `COMMITTED` with NULL `hold_expires_at`; 0 `booking_status_transitions` rows
  - [ ] T-24 tenant default on (settings patched through the API, precedent `service.controller.integration.spec.ts`) with a null service mode → `APPROVED`; patched back off → `PENDING` (read live)
  - [ ] T-25 explicit `MANUAL_APPROVAL` with tenant on → `PENDING` + `HOLD` with expiry; T-25b the same on a degenerate service → `REQUESTED`, no expiry; T-26 mixed basket → `PENDING`
  - [ ] T-27 two concurrent `AUTO_CONFIRM` requests for the same slot → one `201`, one `409 BOOKING_SLOT_UNAVAILABLE`, one occupancy set; repeated for a degenerate service
  - [ ] T-29 customer detail of an auto-approved booking is `APPROVED` with `cancellableUntil`; customer cancel inside the window `422`, outside `200`
  - [ ] T-30 a guest can create an auto-confirmed booking; a STAFF token on `/bookings/authenticated` is still refused
  - [ ] T-33 the staff list with the default status filter does not contain the auto-approved booking; T-34 the customer list returns it as `APPROVED`
  - [ ] T-31 (`cron-booking.controller.integration.spec.ts`) the hold-expiry job leaves an auto-approved booking `APPROVED`
  - [ ] T-32 (`outbox-full-topology.integration.spec.ts`) real outbox → relay → notification log: exactly one `BookingApproved` row (payload `approvedBy` null) and zero `BookingRequested` for the booking, a SENT customer email and no email to the manager address
  - [ ] T-36 (`booking.controller.integration.spec.ts`) the customer reschedules an auto-approved booking through `PATCH /bookings/:id/reschedule`: it stays `APPROVED`, the occupancy moves and stays `COMMITTED`
- Tenant isolation:
  - [ ] T-28 tenant A (manual default) books while tenant B has `autoApproveEnabled: true` → A's booking is `PENDING`; tenant A cannot book tenant B's `AUTO_CONFIRM` service id (400, nothing created); the booking carries the caller's tenant
- E2E: none — Story 2 owns W-5.
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-10):**
- **Pattern:** plain composition — a named aggregate factory per entry state plus a pure resolver helper. Force: `requestBooking` stays PENDING-only while the born-APPROVED persistence path (`occupancyLockState: 'COMMITTED'`) already exists from UC-108.
- **Decisions:** the six decisions of the Story 0 block above stand (basket rule, no snapshot column, factory plus helper reusing `resolveApprovalMode`, no flag with Story 1 before Story 2, `BookingApproved` only, nullable `approvedBy`), all decided by the user. Added here: 1. `tenantAutoApproveEnabled: boolean` goes on the two request-use-case inputs directly, not on `BookingWindowRequest` (the staff and reschedule paths also use that type) (decided by: evidence `booking-window.helpers.ts:73-77`). 2. Event compatibility, `eventVersion` stays 1: the only subscribers are `BookingApprovedHandler`, which forwards `bookingId`, `contactEmail`, `contactName`, `approvedSlot`, `totalPrice` and `lineSummary` and never `approvedBy`, and the generic audit-log handler; the bus routes by event name only, so an old reader receiving `null` ignores it and an in-flight old message keeps its staff id; T-35 pins both payload shapes through the handler (decided by: evidence plus the user's event decision; reviewer-accepted). 3. A `null` approver is safe downstream: the only readers of `approvedBy`/`createdByStaffId` are the booking detail read model (`get-booking-by-id.use-case.ts`, typed `string | null`) and `booking-detail-extras.helpers.ts` (null-safe `createdByName`); reschedule, completion, no-show and cancel never read them, pinned by T-4b and T-36 (decided by: evidence; reviewer-accepted).
- **Design review:** `booking-approval-mode.helpers.ts` is a pure function, no port (the tenant default arrives as input) · second implementation would be `Service.effectiveApprovalMode` (declined) · likely next changes: a per-line policy touches only the helper and its spec; a manager "booking confirmed" email is a new notification type and touches neither the factory nor the helper.
- **Out of scope / Non-goals:** as in the Story 0 block (manager email for auto-confirmed bookings, a snapshot column, moving resolution into `Service`, recurring-path changes, classes), plus all web and journey work (Story 2).
- **Independent review:** Codex, 1 round, VERDICT `CHANGES_REQUESTED` (0 critical, 3 important, 1 minor); all three important findings verified and accepted (missing `create-booking-by-staff.use-case.spec.ts` caller, event-compatibility analysis, lifecycle tests); no second round because the changes are exactly the additions requested and no design changed. Inherits the Story 0 review of the same design.
- **Implementation deviations from the locked list (recorded while implementing):** (a) The real-Postgres tests are in a new `booking-auto-confirm.controller.integration.spec.ts`, not appended to the 3000-line `booking.controller.integration.spec.ts`, because the tenant default has to be driven through an overridden `TENANT_SETTINGS_PORT` (the harness interceptor reads the app-root in-memory port, so `PATCH /tenants/settings` does not reach it; precedent `booking-list.controller.integration.spec.ts`) and that override would change the big spec's other settings tests. T-24 therefore flips the in-memory port between requests instead of patching through the API. (b) T-31 lives in the same new spec and runs `ExpireBookingHoldsJob.expireForTenant` a year ahead; `cron-booking.controller.integration.spec.ts` covers only reminders and is untouched. (c) T-36 is covered through `reschedule-customer` and `reschedule-admin` (the story named a `/reschedule` route that does not exist). (d) none: T-9b/T-25b assert the degenerate manual booking's `REQUESTED` rows with no expiry, in the unit and the integration spec. (e) T-29 asserts the 422 inside the 48h window only; the outside-the-window `200` is already covered by the existing cancel-customer specs. (f) `request-authenticated-booking.use-case.ts` computes `autoConfirm` inside `prepareBooking` (the 40-line function cap).
- **Not verified:** that `BookingAuditLogHandler` actually receives the event inside the outbox test app (the module wires it, delivery is not asserted by T-32 and need not be); other callers of the two request use cases must be re-grepped at implementation (found: controller, controller spec, module providers, `create-booking-by-staff.use-case.spec.ts`).

### Story 2 — One-off AUTO_CONFIRM: confirmed success screen and journeys ✅ Done

**Agent:** web-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md`; `journeys/README.md`; `journeys/guest/book-a-service.md`, `journeys/customer/book-a-service.md` and their `dev-notes.md`; `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys; `docs/TESTING_STRATEGY.md`; this TD's Decision record
**Dependencies:** TD65 Story 1
**Pattern:** plain composition — the existing `ConfirmationStep` picks its success copy from `booking.status` (force: one component serves the guest and customer flows, so one branch fixes both)

**Description:**

When the booking response says `APPROVED`, the success state of the booking form shows confirmed copy instead of "Solicitação enviada!". `PENDING` (or no booking) keeps today's copy. CLAUDE.md §15 applies: run `/docs-audit` and report a clean baseline first, then update the guest and customer journey `.md`, their `use-cases.md` and the `journeys/README.md` index, and only then add the prototype screen (a confirmed variant beside `04d-success.html`) and its `dev-notes.md` entry. The exact pt-BR copy is settled in the prototype, then copied verbatim.

**Backend use case steps:** none. **Backend HTTP surface:** none. **BFF endpoint spec:** none (verify-only).
**Prototype references:** `journeys/guest/prototypes/book-a-service/` and `journeys/customer/prototypes/book-a-service/` (new confirmed screen; `04d-success.html` is the pending variant).
**New migration / i18n keys / env vars / feature flags:** i18n `booking.confirmation.confirmedHeading` and `booking.confirmation.confirmedBody` in `packages/i18n/locales/pt-BR/web.json` and `en/web.json`, both locales in the same change; no migration, env var or flag.

**Files to create/modify:**
- modify `apps/web/features/booking/components/public/ConfirmationStep.tsx` and `ConfirmationStep.spec.tsx` (the success branch picks its copy from `booking?.status === 'APPROVED'`)
- modify `apps/web/features/booking/components/public/BookingSubmittedDetails.tsx` and `BookingSubmittedDetails.spec.tsx` (the details-box heading reads "Detalhes do seu agendamento" for an `APPROVED` booking, decided with the user during implementation: the confirmed heading above a box titled "request details" read wrong)
- modify `apps/web/features/booking/components/public/BookingForm.spec.tsx` (guest and authenticated submit cases that resolve `APPROVED`)
- modify `packages/i18n/locales/pt-BR/web.json` and `packages/i18n/locales/en/web.json` (`booking.confirmation.confirmedHeading`, `booking.confirmation.confirmedBody`, `booking.submitted.confirmedHeading`)
- modify `apps/web/e2e/guest-booking.spec.ts` (W-5, a new `test` with its own seeded service, a separate guest browser context and `finally` cleanup)
- create `apps/web/e2e/helpers/booking-form/guest-page.ts` (`newGuestPage`, exported from the helpers index) and modify `apps/web/e2e/booking-submit-routing.spec.ts` and `apps/web/e2e/booking-appointment-end.spec.ts` to import it: the same function was already copied in those two specs, and W-5 would have been the third copy
- modify `journeys/guest/book-a-service.md`, `journeys/guest/use-cases.md`, `journeys/customer/book-a-service.md`, `journeys/customer/use-cases.md`, `journeys/README.md` (a status note on the two book-a-service rows, lines 739 and 745; no new row)
- create `journeys/guest/prototypes/book-a-service/04j-success-confirmed.html` and `journeys/customer/prototypes/book-a-service/04j-success-confirmed.html`; modify both folders' `dev-notes.md` and `index.html`
- verify-only: `apps/bff/**`, `BookingForm.tsx`, `BookingSubmittedDetails.tsx`, `apps/web/e2e/helpers/booking-form/seeds.ts` (`seedSingleRoomService`), `apps/web/e2e/helpers/services/service-config-api.ts` (`setBookingPolicy`); no new seed helper is needed

**Acceptance criteria — product:**
- [ ] A guest or customer who books an `AUTO_CONFIRM` service sees "Agendamento confirmado!" and "Seu horário já está reservado.", not "Solicitação enviada!"; a manual service still shows the request message.
- [ ] The journeys and prototypes show the confirmed state.

**Acceptance criteria — technical:**
- Unit (`apps/web/features/booking/components/public/ConfirmationStep.spec.tsx`):
  - [ ] W-1 success with `booking.status === 'APPROVED'` shows the pt-BR confirmed heading and body, keeps `data-testid="booking-success"` and does not show "Aguarde a confirmação por email."; the same case rendered with `renderWithIntl(ui, { locale: 'en' })` shows the English confirmed copy (this also fails if either key is missing in a locale)
  - [ ] W-2 success with `status: 'PENDING'` and success with `booking === null` keep the existing request copy (a manual booking never reads "confirmed")
  - [ ] W-8 `BookingSubmittedDetails.spec.tsx`: an `APPROVED` booking shows the heading "Detalhes do seu agendamento" and not "Detalhes da sua solicitação"
  - [ ] W-2b any other status string (for example `INFO_REQUESTED`) keeps the existing request copy, so only `APPROVED` flips it
- Unit (`apps/web/features/booking/components/public/BookingForm.spec.tsx`, beside the submit tests at lines 430-469; `bookingResponse()` defaults to `PENDING`, so the new cases override `status`):
  - [ ] W-6 guest submit where `createBooking` resolves `APPROVED` shows the confirmed copy; one that resolves `PENDING` shows the request copy
  - [ ] W-7 customer submit through `createAuthenticatedBooking` resolving `APPROVED` shows the confirmed copy
- Locale parity:
  - [ ] W-3 `apps/web/shared/lib/i18n/locale-family-key-parity.spec.ts` stays green (both keys added to both locales); existence in each locale is pinned by W-1
- Tenant isolation: not applicable (no data access).
- E2E (`apps/web/e2e/guest-booking.spec.ts`):
  - [ ] W-5 a separate `test` (not a `test.step` of the golden path: it seeds its own service, and the nearest sibling that does is `booking-appointment-end.spec.ts`). The manager `page` seeds a service on a room of its own with `seedSingleRoomService` (so a parallel spec cannot take the slot the guest picked, `docs/ENGINEERING_RULES_TESTING.md` § A fixed-time-slot booking fixture) and `setBookingPolicy({ defaultApprovalMode: 'AUTO_CONFIRM' })`; the guest books it in a separate browser context; the confirmed screen shows the heading and `booking-success`; an `AxeBuilder` scan of that screen has no violations (the existing axe tests cover only the hotsite landing page and booking step 1); the booking is `APPROVED` through the API; the seeding runs inside the `try` and the `finally` block deactivates the service and the room
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-11):**
- **Pattern:** plain composition (no named pattern) — force: `ConfirmationStep` is the single consumer of the success keys and serves the guest and the authenticated customer flows (`BookingForm.tsx:179`), so one comparison on data it already receives fixes both. A parent-resolved prop was rejected: it duplicates a derivation the child can do from the response.
- **Decisions:** 1. Only `booking?.status === 'APPROVED'` flips the copy; `PENDING`, any other status and `booking === null` keep today's copy (decided by: evidence, S1 contract; the web never reads per-service approval mode). 2. Copy: heading "Agendamento confirmado!" / "Booking confirmed!", body "Seu horário já está reservado." / "Your time slot is reserved." (decided by: user, 2026-12-11). The body does not claim an email was sent: the approval notification use case returns `emailSent: false` when the tenant has no template (`send-booking-approved-notification.use-case.ts:68-74`) and the create response does not prove delivery (reviewer-accepted). 3. No new seed helper: `seedSingleRoomService` and `setBookingPolicy` already exist; the room isolates the slot from parallel specs on the shared tenant (author; first written with `seedFixedService`, changed after review because that service books on the shared LOCATION). 4. W-5 includes an axe scan of the confirmed screen, because no existing axe test covers a success screen (author). 5. Form-level wiring tests go in `BookingForm.spec.tsx`, which already covers both submit paths (reviewer-accepted). 6. The authenticated customer path has unit coverage only (W-7), no second E2E: the same component, and the BFF create routes are symmetric pass-throughs (`bookings.controller.ts:119-139`) (decided by: evidence; the reviewer agreed the question needed no ask). 7. The new prototype screen is `04j-success-confirmed.html` in both folders (English name; guest's highest is `04i`, customer's `04e`). 8. The details-box heading also changes for an `APPROVED` booking, to "Detalhes do seu agendamento" / "Your booking details" (key `booking.submitted.confirmedHeading`, read by `BookingSubmittedDetails` from `booking.status`) (decided by: user, 2026-12-11, during implementation: found while drawing `04j`, where the confirmed heading sat above a box still titled "request details"). 9. `newGuestPage` is extracted to `helpers/booking-form/guest-page.ts` because W-5 would have been a third copy of the same function (author; the contract's earlier "extract only if a second spec needs it" is superseded: two copies already existed).
- **Design review:** `ConfirmationStep` success branch — no port (no I/O); second change likely a third state (for example approved but unpaid) → one more branch, two keys and a prototype screen; a "Ver meus agendamentos" CTA (the documented GAP in `journeys/customer/prototypes/book-a-service/dev-notes.md:239`) → `ConfirmationStep.tsx` and both locales.
- **Out of scope / Non-goals:** the "Ver meus agendamentos" CTA; the confirmation e-mail copy or any claim about e-mail; BFF changes; tightening `BookingResponse.status` from `string` to `BookingStatus`; a feature flag; a customer E2E.
- **Order of work (CLAUDE.md §15 hard stop):** run `/docs-audit` and report a clean baseline first; then the guest and customer journey `.md`, their `use-cases.md` and the `journeys/README.md` notes (this also removes "POST /bookings (always created PENDING)" at `journeys/guest/book-a-service.md:81`); only then the prototype screens and their `dev-notes.md`/`index.html` entries; then the code.
- **Independent review:** Codex, 1 round, final VERDICT CHANGES_REQUESTED (critical=0, important=3, minor=1, drop=1), every finding re-verified and accepted and reflected here; no disagreements.
- **Not verified:** `newGuestPage` is a local function in `booking-appointment-end.spec.ts:45`, not exported: the implementer extracts it to a helper only if a second spec needs it, otherwise inlines it in the new test; the customer prototype folder's `index.html` structure is read when registering the new screen; the `/docs-audit` baseline result for `journeys/` is unknown until it runs.

## Self-dry-run findings

- **Premise verified (2026-11-29):** `requestBooking` always creates `PENDING`; only the recurring path reads the approval mode (`getAutoApproveEnabled` is read only in `request-recurring-booking-schedule.use-case.ts` among the request flows). The service-owned policy decision (discovery items 20/21/32) supports the intended rule, so nothing here reverses a documented decision.
- **Open for discovery:** whether to model the shortcut as a third aggregate factory or a `requestBooking` parameter, the multi-service basket rule, and whether the rollout needs a feature flag.
