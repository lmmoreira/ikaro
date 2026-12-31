# TD83 — Featuring a booking photo does not check the booking

> **Tags:** backend, bff, hotsite, booking

## Status
- **Type**: Technical Debt / Security hardening
- **Priority**: Medium (a MANAGER, inside their own tenant only, can publish any private booking-path object and label it either way)
- **Context**: Booking context (takes over the endpoint), Platform context (backend, code removed), apps/bff, apps/web (request only), packages/types, packages/validation
- **Created**: 2026-12-30
- **Discovered**: documentation audit; already recorded as "Not enforced today" in `docs/API_CONTRACTS.md` (Feature booking photo)
- **State**: ✅ Done — implemented and merged via PR #1019 (2026-12-31)
- **Related**: M12 hotsite gallery, TD81 (booking photo request)

## Problem
`POST /v1/tenants/hotsite/gallery/feature-booking-photo` copies a private booking photo into the public hotsite bucket. `FeatureBookingPhotoUseCase` (`apps/backend/src/contexts/platform/application/use-cases/feature-booking-photo.use-case.ts`) checks only that the path carries the caller's tenant and that the object exists. It loads no booking, and returns the `photoType` the client sent. The BFF and backend schemas require the path to contain `/bookings/<bookingId>/` (`apps/bff/src/features/platform/hotsite-admin.schemas.ts`, `.../application/dtos/feature-booking-photo.dto.ts`), but nothing proves the booking exists or that the file is one of its service photos. The route is MANAGER-only.

The intended rule is already written in `docs/API_CONTRACTS.md`: load the booking by `(tenantId, bookingId)`, derive `photoType` from `beforeServicePhotoUrls` / `afterServicePhotoUrls`, and reject a photo in neither.

### TD83 — Check the booking when featuring its photo ✅ Done

**Agent:** backend-ts + bff-ts + web-ts
**Complexity:** M
**Docs to load:** `docs/API_CONTRACTS.md` (Feature booking photo); `docs/ENGINEERING_RULES_BACKEND.md`; `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement and § Adding a new error — checklist; `docs/ENGINEERING_RULES_TESTING.md`
**Dependencies:** none
**Pattern:** plain composition — no named pattern applies

**Discovered:** 2026-12-30, documentation audit
**Root cause:** `feature-booking-photo.use-case.ts` validates the path and object only, then echoes `dto.photoType`.

**Description:**
The operation moves from Platform to Booking, which owns the photos. Booking reads its own booking (`IBookingRepository.findById(bookingId, tenantId)`), checks the photo against its two lists, copies it with `IStorageService` to the public gallery path `tenants/<tenantId>/hotsite/gallery/<uuid>/<fileName>` and returns `{ filePath, url, photoType }`. The route `POST /tenants/hotsite/gallery/feature-booking-photo` is unchanged and is served by a Booking controller with the same `@RequiresFeature('HOTSITE')`, `@SuspensionAccess('DEFAULT_DENY')` and `ManagerRoleGuard`. No cross-context import, port or policy entry is added.

The hotsite itself is still updated by Platform, unchanged: the picker puts the returned path in the editor draft and `PATCH /tenants/hotsite` saves it, checking only that the object exists. Booking never writes hotsite configuration.

**Backend use case steps:**
1. `filePath` is under the caller's tenant and the object exists, else 400 with Booking's existing `BOOKING_PHOTO_NOT_UPLOADED` (same status as today, Booking's own code).
2. The booking exists for `(bookingId, tenantId)`, else 404.
3. The path is in exactly one of `beforeServicePhotoUrls` / `afterServicePhotoUrls`, else 400 with a new Booking error code.
4. Copy, and return the kind of the list it was found in. Every rejection happens before the copy.

**Backend HTTP surface:** same route, moved to a Booking controller
**BFF endpoint spec:** same path and role; request `{ bookingId, filePath }`; response unchanged. `photoType` is removed from the request in web, BFF and backend: the server derives it and returns it in the response. The request schema is defined once in `packages/validation` and used by the BFF and the backend. No compatibility field is kept for a rolling deploy: there is no production yet.
**Prototype references:** none (no visible change)
**New migration / i18n keys / env vars / feature flags:** one new error code with `errors.json` entries in pt-BR and en; nothing else

**Removed from Platform:** the use case, its spec and its DTO; the `featureBookingPhoto` handler in `hotsite-admin.controller.ts` and its provider in `platform.module.ts`; its cases in the controller spec, the controller integration spec and `platform-tenant-access.integration.spec.ts`; its four request examples in `apps/backend/http/platform/hotsite-admin.http`. `extractTenantIdFromPath`, `IStorageService` and the gallery schemas stay.

**Removed with it:** the path/bookingId format rule in the BFF and backend schemas and its code `PLATFORM_FEATURED_PHOTO_PATH_MISMATCH` (`packages/types/src/error-codes.ts`, both `errors.json`, `docs/API_CONTRACTS.md`). The membership check (step 3) refuses the same requests and more, with the new Booking code.

**Files to create/modify:**
- create, under `apps/backend/src/contexts/booking/`: `application/use-cases/feature-booking-photo.use-case.ts` and `.spec.ts`; `application/dtos/feature-booking-photo.dto.ts` (from the shared schema); `infrastructure/controllers/booking-hotsite-gallery.controller.ts`, `.spec.ts` and `.integration.spec.ts`
- delete: the three Platform files named above
- modify: `booking.module.ts`; `booking.module-providers.ts`; `domain/errors/booking-lifecycle.error.ts` and its spec; `infrastructure/http/booking-error.mapper.ts` and spec; `booking-tenant-access.integration.spec.ts`; `platform.module.ts`; `hotsite-admin.controller.ts`, `.spec.ts`, `.integration.spec.ts`; `platform-tenant-access.integration.spec.ts`
- `apps/backend/http/booking/booking-hotsite-gallery.http` (new; all four examples moved, and their `photoUrl` field corrected to `filePath`); `apps/bff/http/platform/hotsite-admin.http`
- `apps/bff/src/features/platform/hotsite-admin.schemas.ts`, `hotsite-admin.controller.spec.ts`, `hotsite-admin.controller.component.spec.ts`
- `packages/validation/src/hotsite.ts` and `hotsite.spec.ts`
- `apps/web/features/platform/api/tenant-settings.ts` and `.spec.ts`; `apps/web/features/platform/components/hotsite/modules/BookingPhotoPicker.tsx` and `.spec.tsx`; `apps/web/features/platform/hotsite/useHotsite.ts` and `.spec.tsx`, where they carry the request field
- `packages/types/src/error-codes.ts`; `packages/i18n/locales/{pt-BR,en}/errors.json`
- `docs/API_CONTRACTS.md`, `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md`, `docs/ERROR_CATALOG.md`, `docs/BOUNDED_CONTEXTS.md` (Booking writes this one gallery copy)

**Acceptance criteria — product:**
- [ ] A manager features a before or after photo of one of their bookings, labelled as the booking records it
- [ ] A file that is not a service photo of that booking, or is listed as both kinds, is rejected and nothing is published
- [ ] A booking of another tenant, or one that does not exist, is rejected and nothing is published
- [ ] The label comes only from the booking; the client does not send one

**Acceptance criteria — technical:**
- Unit (`feature-booking-photo.use-case.spec.ts` unless named; existing booking builders and in-memory repository):
  - [ ] before photo returns `before`; after photo returns `after`
  - [ ] the returned label is the one of the list the path was found in, with no label in the input
  - [ ] path not on the booking, booking with no photos, path in both lists: new error, no copy
  - [ ] path twice in one list succeeds
  - [ ] a path under another booking's folder: the new not-on-this-booking error, no copy
  - [ ] unknown booking: not found, no copy
  - [ ] listed photo whose object is missing, and foreign-tenant path: 400 `BOOKING_PHOTO_NOT_UPLOADED` before any booking read
  - [ ] a booking that is not COMPLETED is accepted
  - [ ] controller spec: the three access protections are declared
  - [ ] controller spec: the moved backend schema has no `photoType` field and no path/bookingId rule
  - [ ] BFF specs: `{ bookingId, filePath }` is accepted and forwarded; a path of another booking is forwarded too, and the backend refuses it
  - [ ] web specs: the picker and the API call send `{ bookingId, filePath }`, and the gallery entry takes `photoType` from the response
- Integration (`booking-hotsite-gallery.controller.integration.spec.ts`):
  - [ ] before and after succeed with a public copy, for a guest booking and a customer booking
  - [ ] non-member 400, missing booking 404, each with its error code and no copy
  - [ ] missing object, and foreign-tenant path: 400 with `BOOKING_PHOTO_NOT_UPLOADED` in the HTTP response, no copy
  - [ ] STAFF, CUSTOMER and no actor are refused, no copy
  - [ ] `booking-tenant-access.integration.spec.ts`: a tenant without HOTSITE and a suspended tenant are refused; a tenant with HOTSITE and without BOOKING succeeds (this route stays outside the all-BOOKING denial list)
  - [ ] every "no copy" assertion reads the storage double the app is wired with, which a success case in the same file proves records copies
- Tenant isolation:
  - [ ] tenant B, object present under B, tenant A's bookingId: 404, no copy
  - [ ] tenant B with tenant A's path: 400, no copy
- E2E:
  - [ ] none — no screen changes; covered by unit/integration
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-31):**
- **Pattern:** none, plain composition.
- **Decisions:** 1. Booking serves the operation (user). Rejected: a Platform port into Booking (a first pair of direct calls in both directions, and every harness loading `PlatformModule` would boot Booking); a BFF-only check (backend still trusts its input). 2. `photoType` removed from the request, no compatibility field: the project takes no workarounds and there is no production to roll over (user). 3. Tenant path and existence checks first, then booking 404, then membership 400; both lists is 400 (user). 4. No booking-status rule: the documented intended rule has none, the picker just lists COMPLETED (user accepted). 5. The missing or foreign file answers with `BOOKING_PHOTO_NOT_UPLOADED`, replacing `PLATFORM_HOTSITE_IMAGE_NOT_UPLOADED` for this route (user): keeping the old code would need a special error class in Booking, and no web or BFF code was found branching on it. 6. One shared request schema, not two identical copies (user). 7. The path/bookingId format rule and its Platform code are removed, not renamed: the membership check covers them (user).
- **Design review:** no new port or adapter; one use case and one controller in Booking. Not a hot path.
- **Accepted exception:** `CLAUDE.md` §11 places hotsite logic in Platform; this one action lives in Booking because the data it checks is Booking's.
- **Out of scope:** public copies already made are not verified or relabelled; `PATCH /tenants/hotsite` still saves whatever `bookingId`/`photoType` the manager's draft carries (editorial data, like the caption); no visible web change.
- **Independent review:** Codex, BLOCKED_NEEDS_DECISION on the draft (ownership and error code); decisions taken, findings applied. Round 2 (file list and test plan): CHANGES_REQUESTED, three test gaps and the HTTP examples, all applied; no further round.
- **Not verified:** that the moved route needs nothing else in the tenant-access catalog.
