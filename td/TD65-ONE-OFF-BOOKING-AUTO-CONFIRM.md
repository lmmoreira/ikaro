# TD65 — ONE-OFF-BOOKING-AUTO-CONFIRM

## Status

- **Type**: Technical Debt / Booking approval policy (product-rule gap)
- **Priority**: Medium (a tenant that sets a service to `AUTO_CONFIRM` still gets `PENDING` requests for every one-off booking and must approve each by hand; no data is wrong, but the setting does not do what its name and the docs promise)
- **Context**: Booking (aggregate, request use cases, approval), Notification (booking emails), Loyalty (consumes booking events), BFF/web booking flows
- **Created**: 2026-11-29
- **Discovered**: TD63-S0 story discovery, while re-verifying the documentation audit against the code. The user decided the intended rule there.
- **State**: Open — one investigation story, awaiting story discovery. Its output is the implementation stories, appended with `/create-story`.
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

### Story 0 — Investigate one-off AUTO_CONFIRM and write the implementation stories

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
- `td/TD65-ONE-OFF-BOOKING-AUTO-CONFIRM.md` (decision record and the appended implementation stories)

**Acceptance criteria — product:**
- [ ] Every question 1–8 above has a recorded, source-backed answer.
- [ ] The decision record states the final rule for a multi-service basket, the events and emails an auto-approved one-off produces, and how existing `AUTO_CONFIRM` tenants are treated.
- [ ] The implementation stories are appended to this TD in the canonical schema, dependency-ordered.

**Acceptance criteria — technical:**
- Unit: none — investigation only.
- Integration: none.
- Tenant isolation: the recorded design names the cross-tenant scenarios the implementation stories must test.
- E2E: none — the implementation stories name them.
- [ ] No code changes in this story.

## Self-dry-run findings

- **Premise verified (2026-11-29):** `requestBooking` always creates `PENDING`; only the recurring path reads the approval mode (`getAutoApproveEnabled` is read only in `request-recurring-booking-schedule.use-case.ts` among the request flows). The service-owned policy decision (discovery items 20/21/32) supports the intended rule, so nothing here reverses a documented decision.
- **Open for discovery:** whether to model the shortcut as a third aggregate factory or a `requestBooking` parameter, the multi-service basket rule, and whether the rollout needs a feature flag.
