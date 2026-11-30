# TD68 — DOCS-AUDIT-CODE-FOLLOWUPS

## Status

- **Type**: Technical Debt / two small code corrections found by the 2026-11 full docs audit (an authorization gap and a dead request field)
- **Priority**: Low-Medium (S0 is a permission inconsistency inside one tenant's own staff; S1 is a harmless dead field)
- **Context**: Backend + BFF (`booking` schedule closures and openings), web (attachment signed-URL clients); no migration
- **Created**: 2026-11-30
- **Discovered**: the full `/docs-audit` sweep of 2026-11-29/30, where code and documentation disagreed and the right direction was a product call. Both decided with the recommendation below (2026-11-30).
- **State**: Discovered 2026-11-30 (`/run-batch`, batched discovery) — both stories READY; discovery decisions are folded into each story below
- **Related**: `docs/USE_CASES.md` UC-010b, UC-010d, UC-010e, UC-010f; `docs/API_CONTRACTS.md` § Schedule Closures and the openings section after it (the "Exception (M21 Cluster 1)" auth line); `docs/USE_CASES.md` UC-005; `journeys/customer/prototypes/book-a-service/dev-notes.md` § Photo upload (already describes the body without `bookingId`)

## Problem

### S0 — a STAFF member can remove a resource-scoped closure or opening a MANAGER created

Creating a closure or opening with a `resourceId` is MANAGER-only: `ScheduleClosureController.create` and `ScheduleOpeningController.create` return `403` ("MANAGER role required when resourceId is set") when `actorRole !== 'MANAGER'`. Deleting one has no such check: `remove()` in both controllers only checks the shared `StaffOrManagerRoleGuard`, and `RemoveClosureUseCase` loads the closure without looking at `resourceId` or the actor. So STAFF, who cannot block or open a resource, can undo a MANAGER's block of a resource (re-exposing a resource the manager took out of service) or remove a resource-scoped opening. UC-010b and UC-010d list the actor as `STAFF | MANAGER` with no resource exception, and UC-010e/UC-010f say resource-scoped writes are "deliberately MANAGER-only … the same restriction the discovery applies to every Resource Management use case", so the delete path is the one that was missed.

### S1 — the web sends a `bookingId` the BFF has no field for

`AttachmentSignedUrlBodySchema` (`apps/bff/src/features/booking/bookings.schemas.ts`) accepts `fileName`, `contentType`, `tenantSlug`, `guestToken`. The web still sends `bookingId` in both `createAttachmentSignedUrl(slug, fileName, contentType, bookingId?)` and `createGuestAttachmentSignedUrl(guestToken, bookingId, …)` (`apps/web/features/booking/api/public.ts`), and `PhotoUpload`/`AfterServicePhotoUpload` carry a `bookingId` prop only to forward it. The schema is non-strict, so the field is silently dropped, and `bookings-attachments.controller.ts` states that "bookingId is no longer needed at upload time, only tenant resolution is". The upload path does not contain the booking id either (the storage path is built from the tenant). The comment above `createGuestAttachmentSignedUrl` still describes a "guestToken+bookingId branch (Scenario 3) … scopes the upload to tenants/<tenantId>/bookings/<bookingId>", which the BFF no longer does.

## Chosen approach

Decided with the recommendation on 2026-11-30:

- **S0 — remove is MANAGER-only when the target is resource-scoped; tenant-wide closures and openings stay STAFF|MANAGER.** Same rule as create, enforced where create enforces it (the backend controller), so the BFF `@Roles('MANAGER','STAFF')` is unchanged. The rule needs the stored row's `resourceId`, so the use case (or the controller after a read) loads it, and a STAFF actor on a resource-scoped target gets the same `403` problem detail as create. Rejected: leaving STAFF able to remove (an inconsistent permission model) and making every removal MANAGER-only (a regression for tenant-wide closures, which STAFF legitimately create).
- **S1 — the web stops sending `bookingId`; the BFF schema stays as is.** The field has no consumer, and adding it to the schema would invent a consumer. Remove it from both client functions, from the two components' props where it is only forwarded, and from the stale comment.

## Stories

### Story 0 — A resource-scoped closure or opening can be removed only by a MANAGER

**Agent:** backend-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_BACKEND.md` § Layering inside `application/`; `docs/USE_CASES.md` UC-010b, UC-010d, UC-010e, UC-010f; `docs/API_CONTRACTS.md` § Schedule Closures (and the openings section); `docs/ENGINEERING_RULES_SHARED.md` § RequestContext; `docs/TESTING_STRATEGY.md`; `docs/STORY_SCHEMA.md`
**Dependencies:** none
**Pattern:** plain composition — no named pattern applies. **Locked at discovery (2026-11-30):** the two remove use cases take `actorRole` and, after loading the row, throw a new domain error subclass when `resourceId != null && actorRole !== 'MANAGER'`; it reuses `BookingErrorCode.FORBIDDEN` (`BOOKING_FORBIDDEN`, already translated in both locales) and `mapBookingError` maps it to `403` next to `BookingForbiddenError`. No new error code. Rejected: a new error code (needs `@ikaro/types`, both `errors.json` files, `ERROR_CATALOG.md` for wording nobody sees, since STAFF never get a Remove control for a resource-scoped entry); a controller pre-read with a code-less `403` (a second query, and the rule split across two layers). The load-then-check order keeps `404` ahead of `403`.
**Discovered:** 2026-11-30, full `/docs-audit` (code vs UC-010b/010d)
**Root cause:** `schedule-closure.controller.ts` `remove()` and `schedule-opening.controller.ts` `remove()` have no `actorRole` check, while `create()` in each throws `403` when `resourceId != null && actorRole !== 'MANAGER'`.

**Description:**

Make `DELETE /v1/schedule/closures/:id` and `DELETE /v1/schedule/openings/:id` reject a STAFF actor with `403` when the stored row has a `resourceId`, using the same problem detail as create. A tenant-wide row (`resourceId = null`) stays removable by STAFF and MANAGER. A `404` for a missing row still wins (do not reveal existence differences beyond today's). Update UC-010b and UC-010d (actor line plus the new alternate flow), the `docs/API_CONTRACTS.md` auth line for the two routes, and remove the "Known gap (TD68)" notes this audit left on UC-010b and UC-010d.

**Backend HTTP surface:** extends `DELETE /v1/schedule/closures/:id` and `DELETE /v1/schedule/openings/:id` (new `403`).
**BFF endpoint spec:** none — the BFF `@Roles('MANAGER','STAFF')` stays and forwards the backend's `403` (the BFF carries no copy of this decision).
**Prototype references:** none. Confirmed at discovery: no dashboard change. The resource filter is MANAGER-only (`SchedulePage.tsx`), so a STAFF schedule query is tenant-wide only (`useSchedule.ts`) and no Remove control for a resource-scoped entry is ever shown to STAFF.
**New migration / i18n keys / env vars / feature flags:** none

**Files to create/modify:**
- `apps/backend/src/contexts/booking/application/use-cases/remove-closure.use-case.ts` and `remove-schedule-opening.use-case.ts` (+ `.spec.ts` each): `actorRole` input and the check
- `apps/backend/src/contexts/booking/domain/errors/` (+ `booking-domain.error.spec.ts`): the new forbidden error subclass, reusing `BookingErrorCode.FORBIDDEN`
- `apps/backend/src/contexts/booking/infrastructure/http/booking-error.mapper.ts` (+ spec): add the class to the `FORBIDDEN` group
- `apps/backend/src/contexts/booking/infrastructure/controllers/schedule-closure.controller.ts` and `schedule-opening.controller.ts` (+ `.spec.ts`, `.integration.spec.ts` each): pass `actorRole` from `RequestContext` to `remove()`
- `apps/backend/http/booking/schedule-closures.http`, `schedule-openings.http` (a STAFF-on-resource-scoped example)
- Docs already updated by discovery (2026-11-30): `docs/USE_CASES.md` (UC-010b, UC-010d and the summary table, "Known gap (TD68)" notes removed), `docs/API_CONTRACTS.md` (the two `DELETE` routes and the auth exception lines). `docs/ERROR_CATALOG.md`: no change, no new code

**Acceptance criteria — product:**
- [ ] A STAFF member who tries to remove a resource-scoped closure or opening gets `403`, and the row is unchanged.
- [ ] A STAFF member can still remove a tenant-wide closure or opening, and a MANAGER can remove any.

**Acceptance criteria — technical:**
- Unit/integration (E2E: none, no UI change):
  - [ ] both remove use cases: STAFF + resource-scoped row → the forbidden error and the repository delete never called (named negative-guarantee test); STAFF + tenant-wide row → deleted; MANAGER + resource-scoped row → deleted; a missing id → not-found for both roles (404 before 403)
  - [ ] closure and opening controller specs and `.integration.spec.ts` (real HTTP): the same cases through `DELETE`, asserting `403` (`BOOKING_FORBIDDEN`) with the row still present afterwards; the opening also keeps the `409 BOOKING_TENANT_OPENING_HAS_RESOURCE_DEPENDENTS` case for a MANAGER; the existing cross-tenant delete → `404` tests stay
  - [ ] `booking-error.mapper` spec: the new error maps to `403`
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

### Story 1 — The web stops sending a `bookingId` the BFF ignores

**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model; `docs/CODE_STANDARDS.md`; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `journeys/customer/prototypes/book-a-service/dev-notes.md`; `docs/STORY_SCHEMA.md`
**Dependencies:** none
**Pattern:** plain composition — no named pattern applies (delete a dead argument)
**Discovered:** 2026-11-30, full `/docs-audit` (book-a-service dev-notes vs `AttachmentSignedUrlBodySchema`)
**Root cause:** `apps/web/features/booking/api/public.ts` `createAttachmentSignedUrl` and `createGuestAttachmentSignedUrl` still put `bookingId` in the body; `AttachmentSignedUrlBodySchema` has no such field and `bookings-attachments.controller.ts:37` says it is no longer needed.

**Description:**

Remove `bookingId` from all three signed-URL client functions (`createAttachmentSignedUrl`, `createGuestAttachmentSignedUrl`, and `createCustomerAttachmentSignedUrl` in `features/booking/api/customer.ts`, which posts the same dead field to the same Route Handler; folded in at discovery), the props that exist only to forward it, and the stale comment above `createGuestAttachmentSignedUrl`. Discovery confirmed that none of those props is used for anything else. What stays: `SubmitInfoForm` and `InfoSubmitForm` keep their own `bookingId` (they need it for `submitGuestBookingInfo` / `submitBookingInfoAsCustomer`), only the value they pass down to the photo components goes; `app/api/bookings/attachments/signed-url/route.ts` forwards the body verbatim and is unchanged, and so is its `route.spec.ts`.

**Backend HTTP surface:** none.
**BFF endpoint spec:** none — `AttachmentSignedUrlBodySchema` is unchanged.
**Prototype references:** none.
**New migration / i18n keys / env vars / feature flags:** none

**Files to create/modify:**
- `apps/web/features/booking/api/public.ts` (+ `public.spec.ts`)
- `apps/web/features/booking/api/customer.ts` (+ its spec): `createCustomerAttachmentSignedUrl` loses `bookingId`
- `apps/web/features/booking/components/public/PhotoUpload.tsx` (+ `PhotoUpload.spec.tsx`): the guest variant keeps `guestToken`, drops `bookingId`
- `apps/web/features/booking/components/public/SubmitInfoForm.tsx` (+ `SubmitInfoForm.spec.tsx`): stops passing `bookingId` to `PhotoUpload` (keeps its own prop)
- `apps/web/features/booking/components/dashboard/bookings/mark-complete/AfterServicePhotoUpload.tsx`, `MarkCompleteBookingPage.tsx` (+ specs)
- `apps/web/features/customer/components/my-account/CustomerPhotoUpload.tsx`, `InfoSubmitForm.tsx` (+ specs)

**Acceptance criteria — product:**
- [ ] Photo upload in the booking form, the guest feedback flow and the after-service upload behave exactly as before.

**Acceptance criteria — technical:**
- [ ] `public.spec.ts` and the customer API spec: the request body of all three functions contains no `bookingId` (named negative-guarantee tests)
- [ ] no `bookingId` prop remains on `PhotoUpload` / `AfterServicePhotoUpload` / `CustomerPhotoUpload` (discovery found no other use); the component specs' `toHaveBeenCalledWith` assertions drop the argument
- [ ] E2E: none new (no behavior change; the existing photo-upload flows are covered at the component layer)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

## Self-dry-run findings

- **Premise verified (2026-11-30, against `origin/main`):** the create-vs-delete controller asymmetry and the doc silence (UC-010b/010d actor lines); `AttachmentSignedUrlBodySchema` fields and the controller's own comment; both web client functions; no other TD tracks either item.
- **Need check:** S0 is a real authorization inconsistency, small and cheap; S1 is a dead argument that misleads readers (the audit first read a `bookingId` claim into the dev-notes because of it). No cheaper layer covers either. No new machinery.
- **Reversal check:** S0 aligns the delete path with the documented MANAGER-only rule for resource-scoped writes; S1 aligns the client with the BFF contract. Neither reverses a documented decision.
