# TD83 — Featuring a booking photo does not check the booking

> **Tags:** backend, bff, hotsite, booking

## Status
- **Type**: Technical Debt / Security hardening
- **Priority**: Medium (a MANAGER, inside their own tenant only, can publish any private booking-path object and label it either way)
- **Context**: Platform context (backend), Booking context (read), apps/bff, packages/types
- **Created**: 2026-12-30
- **Discovered**: documentation audit; already recorded as "Not enforced today" in `docs/API_CONTRACTS.md` (Feature booking photo)
- **State**: Ready for story discovery
- **Related**: M12 hotsite gallery, TD81 (booking photo request)

## Problem
`POST /v1/tenants/hotsite/gallery/feature-booking-photo` copies a private booking photo into the public hotsite bucket. `FeatureBookingPhotoUseCase` (`apps/backend/src/contexts/platform/application/use-cases/feature-booking-photo.use-case.ts`) checks only that the path carries the caller's tenant and that the object exists. It loads no booking, and returns the `photoType` the client sent. The BFF and backend schemas require the path to contain `/bookings/<bookingId>/` (`apps/bff/src/features/platform/hotsite-admin.schemas.ts`, `.../application/dtos/feature-booking-photo.dto.ts`), but nothing proves the booking exists or that the file is one of its service photos. The route is MANAGER-only.

The intended rule is already written in `docs/API_CONTRACTS.md`: load the booking by `(tenantId, bookingId)`, derive `photoType` from `beforeServicePhotoUrls` / `afterServicePhotoUrls`, and reject a photo in neither.

### TD83 — Check the booking when featuring its photo

**Agent:** backend-ts + bff-ts
**Complexity:** M
**Docs to load:** `docs/API_CONTRACTS.md` (Feature booking photo); `docs/ENGINEERING_RULES_BACKEND.md` § Backend read use cases for cross-context access; `docs/BOUNDED_CONTEXTS.md` § Communication Patterns; `docs/ENGINEERING_RULES_SHARED.md` § Adding a new error — checklist
**Dependencies:** none
**Pattern:** Port and Adapter (cross-context read)

**Discovered:** 2026-12-30, documentation audit
**Root cause:** `feature-booking-photo.use-case.ts` validates the path and object only, then echoes `dto.photoType`.

**Description:**
The use case asks a Platform port which kind of photo `filePath` is for `(tenantId, bookingId)`. The adapter in `platform/infrastructure/cross-context/` calls a Booking read use case that returns a stable DTO of the booking's service photos (both lists), and the adapter derives the kind from it (`docs/ENGINEERING_RULES_BACKEND.md` § Backend read use cases for cross-context access). That use case reads through its own Booking-owned read port, whose TypeORM adapter selects only the two photo lists for `(id, tenantId)`; the full `TypeOrmBookingRepository` has far more dependencies than this needs. A small Booking read module exports it (`booking-feature-removal.module.ts` is the precedent), so `BookingModule` is not imported or changed. A BFF-only check was rejected: the backend endpoint would still trust its input. The new platform-to-booking dependency needs a `permittedEdges` entry in `architecture-policy.json`.

**Decided with the requester (2026-12-30):**
- `photoType` becomes optional in the BFF and backend request schemas and is ignored. The web keeps sending it, and the BFF forwards it, so requests from the current web pass old and new revisions during a rollout. A caller that omits the field would be refused by a revision that still requires it, and an old backend still echoes the client's label until it is drained. The response `photoType` comes from the booking.
- The existing tenant-path and object-exists checks stay first and keep their 400. Only then: a missing booking is 404, and a path that is not one of its service photos is 400.
- A path listed both as a before and as an after photo is rejected with the same 400.

Every rejection happens before the storage copy, so it publishes nothing.

The check applies only when a photo is copied. Public copies already made are not verified or relabelled and stay as they are, as independent copies.

**Backend use case steps:**
1. Keep the tenant-path and object-exists checks.
2. Read the booking's service photos and derive the kind: 404 for a missing booking, 400 when the path is in neither list or in both.
3. Copy to the public gallery path and return the derived `photoType`.

**Backend HTTP surface:** reuses `POST /tenants/hotsite/gallery/feature-booking-photo`
**BFF endpoint spec:** same path and role; request `{ bookingId, filePath, photoType? }` (`photoType` ignored); response unchanged
**Prototype references:** none (no visible change)
**New migration / i18n keys / env vars / feature flags:** one new error code with `errors.json` entries in pt-BR and en; nothing else

**Files to create/modify:**
- `apps/backend/src/contexts/platform/application/use-cases/feature-booking-photo.use-case.ts` and `.spec.ts`
- `apps/backend/src/contexts/platform/application/dtos/feature-booking-photo.dto.ts`
- `apps/backend/src/contexts/platform/application/ports/platform-booking.port.ts` (new)
- `apps/backend/src/contexts/platform/infrastructure/cross-context/platform-booking.adapter.ts` and spec (new)
- an in-memory port double under `apps/backend/src/test/` (new)
- `apps/backend/src/contexts/booking/application/use-cases/get-booking-service-photos.use-case.ts` and spec (new)
- `apps/backend/src/contexts/platform/platform.module.ts`
- `apps/backend/src/contexts/platform/domain/errors/platform-domain.error.ts`
- `apps/backend/src/contexts/platform/infrastructure/http/platform-error.mapper.ts` and `.spec.ts`
- `apps/backend/src/contexts/platform/infrastructure/controllers/hotsite-admin.controller.spec.ts`, `hotsite-admin.controller.integration.spec.ts`
- `apps/backend/http/platform/hotsite-admin.http`, `apps/bff/http/platform/hotsite-admin.http`
- `apps/bff/src/features/platform/hotsite-admin.schemas.ts`, `hotsite-admin.controller.spec.ts`, `hotsite-admin.controller.component.spec.ts`
- `packages/types/src/error-codes.ts`
- `packages/i18n/locales/{pt-BR,en}/errors.json`
- `packages/architecture-check/architecture-policy.json`
- `apps/backend/src/test/utils/platform-integration-app.ts` (Booking entity and guest and customer booking fixtures, with cleanup)
- the new Booking read module, read port, TypeORM adapter and in-memory double under `apps/backend/src/contexts/booking/` and `apps/backend/src/test/`
- the other `apps/backend/src/test/utils/*-integration-app.ts` harnesses that import Platform, where they need the Booking entity to boot
- `docs/API_CONTRACTS.md`, `docs/ERROR_CATALOG.md`, `docs/BOUNDED_CONTEXTS.md`, `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md`

**Acceptance criteria — product:**
- [ ] A manager features a before or after photo of one of their bookings, and it is labelled as the booking records it
- [ ] A file that is not a service photo of that booking, or is listed as both kinds, is rejected and nothing is published
- [ ] A wrong `photoType` sent by the client does not change the label
- [ ] A booking of another tenant, or one that does not exist, is rejected and nothing is published

**Acceptance criteria — technical:**
- Unit:
  - [ ] before photo and after photo each return the derived type
  - [ ] path in neither list, and path in both lists: new error, `storageService.copy` not called
  - [ ] unknown booking: not found, no copy
  - [ ] foreign-tenant path or absent object: the existing 400, before any booking read
  - [ ] a request without `photoType`, and one with a wrong value, both return the derived type (backend and BFF)
- Integration:
  - [ ] `hotsite-admin.controller.integration.spec.ts`: before and after succeed with the derived type and a public copy; a non-member file and a missing booking publish nothing
- Tenant isolation:
  - [ ] tenant B cannot feature a path under its own tenant using tenant A's booking id (404, no copy), with the object present under tenant B and the booking only under tenant A
  - [ ] tenant B cannot feature tenant A's path (400, no copy)
- E2E:
  - [ ] none — covered by unit/integration
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean
