# TD81 — Booking photo request: neutral wording and a per-service option

> **Tags:** web-frontend, booking

## Status
- **Type**: Technical Debt / Multivertical product gap
- **Priority**: High (customer-facing: every business is asked for vehicle photos)
- **Context**: Booking context, apps/bff, apps/web (public booking, dashboard service form), packages/types, packages/i18n, journeys/
- **Created**: 2026-12-26
- **Discovered**: user report, card IKA-20
- **Decision status**: Product decisions taken by the requester on 2026-12-26. Ready for discovery in order: Story 1, then Story 2. Each still begins with `/story-discovery`.
- **Related**: M12-S08 (original optional vehicle-photo field), UC-001, UC-002, UC-005, UC-012, UC-013

## Problem
The personal-details step of public booking always shows a photo upload, for every business and service, guest or logged in (`apps/web/features/booking/components/public/PersonalInfoStep.tsx:190-196`). Its title is fixed as "Fotos do veículo (opcional)" / "Vehicle photos (optional)" (`packages/i18n/locales/{pt-BR,en}/web.json:169`). No service or tenant setting hides it. The guest reply to an information request reuses the component, so it shows the same title (`SubmitInfoForm.tsx:198`). The logged-in reply is already neutral (`customer.infoSubmit.photoUploadTitle`).

The flow was designed for car washes (UC-001 step 8 and UC-002 step 5 say "car photos"). A salon, a clinic or an Ikaro intro call asking for vehicle photos looks like the wrong product.

## Decisions (requester, 2026-12-26)
1. A per-service option "Pedir fotos ao cliente", off by default. No backfill: nothing in the data identifies a car wash (`Tenant` has no business type), so existing car washes turn it on by hand.
2. With several services in one booking, the upload shows if any selected service asks.
3. The option does not affect information-request replies: photos stay available there.
4. Story 1 ships first: the wording fix, plus the fix for typed details being reverted when an upload finishes.
5. In public booking, the customer cannot continue while a photo is uploading (Story 2).
6. Information-request replies, guest and logged-in, cannot be submitted while a photo is uploading (Story 2).
7. The same upload bugs on other screens are fixed too (Story 3).

```mermaid
graph TD
  S1[Story 1: wording and reverted details] --> S2[Story 2: per-service option]
  S3[Story 3: upload bugs on other screens]
```

### Story 1 — Neutral photo wording; an upload no longer reverts typed details

**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys; `journeys/README.md`
**Dependencies:** none
**Pattern:** plain composition — no named pattern applies

**Description:**
Change the value of `booking.photo.title` to "Fotos (opcional)" / "Photos (optional)". The one key covers public booking and the guest reply. `AfterServicePhotoUpload.tsx` shares the `booking.photo` namespace but not this key. Visibility does not change.

Also fix a bug that exists today: a finished upload writes back the personal details as they were when the files were picked (`PersonalInfoStep.tsx:194`, `onChange({ ...value, photoFilePaths })`), reverting a name, e-mail, phone or address typed meanwhile. The upload must update only the photo paths, on top of the current details (`setPersonalInfo` in `useBookingSelections.ts` is a React state setter, so a functional update does it).

Update the specs and prototypes that show the old text, the "car photos" wording of UC-001 (lines 56, 124) and UC-002 (line 91), and both the heading "Booking photos (vehicle photos)" (line 12) and the "Customer vehicle photos" sentence under it (line 14) in `docs/DATA_RETENTION_AND_PRIVACY.md`, which covers any customer photo, and "Stores car photos" in `docs/BOUNDED_CONTEXTS.md` (line 763). Example messages and car-wash examples stay.

**Backend use case steps / Backend HTTP surface / BFF endpoint spec:** none
**Prototype references:** `journeys/guest/prototypes/book-a-service/`, `journeys/customer/prototypes/book-a-service/`
**New migration / i18n keys / env vars / feature flags:** none (one existing value changes per locale)

**Files to create/modify:**
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json`
- `apps/web/features/booking/components/public/{PhotoUpload,PersonalInfoStep,SubmitInfoForm}.spec.tsx`
- `apps/web/features/booking/components/public/PersonalInfoStep.tsx`, `apps/web/features/booking/hooks/useBookingSelections.ts`
- `docs/USE_CASES.md`, `docs/DATA_RETENTION_AND_PRIVACY.md`, `docs/BOUNDED_CONTEXTS.md`
- `journeys/guest/prototypes/book-a-service/{03-personal-info,03b-validation-error,03c-photo-states,03d-personal-info-with-intake}.html`
- `journeys/customer/prototypes/book-a-service/{03-review-confirm,03d-review-confirm-with-intake}.html`

**Acceptance criteria — product:**
- [ ] Public booking and the guest information reply show "Fotos (opcional)" in pt-BR and "Photos (optional)" in en
- [ ] When the upload shows is unchanged
- [ ] Details typed or changed while a photo uploads are kept when it finishes

**Acceptance criteria — technical:**
- Unit:
  - [ ] PhotoUpload, PersonalInfoStep and SubmitInfoForm specs assert the new title
  - [ ] PersonalInfoStep: change the name while an upload is pending, then finish it; the name and the photo path are both kept
- E2E:
  - [ ] `guest-submit-info.spec.ts` still passes
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

### Story 2 — Per-service "ask the customer for photos" option

**Agent:** fullstack-ts
**Complexity:** L
**Docs to load:** `docs/USE_CASES.md` (UC-001, UC-002, UC-012, UC-013); `docs/DOMAIN_MODEL.md` § Aggregates (Service); `docs/DATABASE_SCHEMA.md` § `booking.services`; `docs/API_CONTRACTS.md` § Base Standards + services and bookings sections; `docs/ENGINEERING_RULES_BACKEND.md` § Migration backfills; `docs/BFF_ARCHITECTURE.md` § Module & Controller Naming Conventions; `docs/ENGINEERING_RULES_FRONTEND.md`; `docs/ENGINEERING_RULES_TESTING.md`
**Dependencies:** Story 1
**Pattern:** plain composition — follows the existing `requiresPickupAddress` field end to end

**Description:**
Add `requestsCustomerPhotos: boolean` (default `false`) to `Service`, editable on create and edit, exposed by the staff and public service reads. Public booking shows the upload only when any selected service has it. Unlike pickup, no booking-line snapshot and no event change are needed: the flag only controls the form.

- The column is `booking.services.requests_customer_photos BOOLEAN NOT NULL DEFAULT false`. The new migration takes the next free number and is registered in `integration-global-setup.ts`.
- Bump `CACHE_KEY_PREFIX` in `caching-service.repository.ts` and extend its record type.
- The public mapper `toPublicServiceResponse` and the BFF zod schemas name fields explicitly; a missed field is dropped silently.
- `Service.update()` already takes six positional parameters; discovery decides whether to add a seventh or pass an input object.
- Uploaded paths are kept in `personalInfo.photoFilePaths` and survive a service change. The guest and authenticated payload builders must omit them when no selected service asks.
- Every photo that will be sent must be visible and removable on the personal-details step. Today it is not: `BookingForm.tsx` mounts the step only while it is current, and `PhotoUpload.tsx` keeps its previews and remove buttons in local state, so after going back and returning the paths are still sent but nothing is shown. Story 2 fixes this; discovery picks the mechanism. This includes a photo removed while another is still uploading: today the upload loop writes its own list back, so the removed path returns with no preview. The same cause drops photos when a second selection starts before the first finishes: each selection writes back its own list.
- The backend keeps accepting `beforeServicePhotoUrls` as today. Rejecting them would fail the booking of a page opened before the manager turned the option off.
- `SESSION` services get no toggle and keep `false`. Hide it on create and on edit: today the pickup toggle is hidden on create only (`ServiceEditDetailsTab.tsx` never passes `hidePickupToggle`), so copying pickup is not enough. The backend does not force the value, as for pickup; public booking does not offer `SESSION` services.
- While any photo is uploading, the personal-details step cannot be advanced, and the step says why. This still holds after going back and returning. A failed upload does not block.
- The two information-reply forms cannot be submitted while a photo is uploading, and say why. The guest form (`SubmitInfoForm.tsx`) disables submit only while submitting, and needs `PhotoUpload` to report uploads. The logged-in form (`InfoSubmitForm.tsx`) already tracks `photosUploading`, but uses it only for the unsaved-changes guard. Both still always offer the upload.
- The create page's `isDirty` must include the new toggle, or changing only it skips the unsaved-changes guard.
- The new value reaches the payload builders through `payloadSelections()` in `useBookingSubmission.ts`; keep it optional or separate so staff booking, which shares `BookingPayloadSelections`, is unaffected.
- The dev seed turns the option on for its car-wash services.
- Staff-created bookings and recurring schedules collect no photos today and do not change. The signed-URL endpoint does not change.

**Backend use case steps:** `CreateService` and `UpdateService` accept and persist the field; the service result mapper returns it.
**Backend HTTP surface:** reuses the existing service create, update and read endpoints
**BFF endpoint spec:** `POST /services`, `PATCH /services/:id` accept `requestsCustomerPhotos?: boolean`; staff service reads and `GET /public/services` return it; auth unchanged
**Prototype references:** `journeys/staff/prototypes/servicos/` (create and edit), `journeys/guest/prototypes/book-a-service/`, `journeys/customer/prototypes/book-a-service/` (use `/prototype`)
**New migration / i18n keys / env vars / feature flags:** one migration; toggle label and hint in `dashboard.servicesPage` and the "wait for the upload" message in `booking.photo` and `customer.infoSubmit`, both locales; no env vars or flags

**Files to create/modify:**
- Backend (`apps/backend/src/contexts/booking/`): `domain/{service.types,service.aggregate}.ts`; `infrastructure/migrations/<next>-AddServiceRequestsCustomerPhotos.ts`; `infrastructure/entities/service.entity.ts`; `infrastructure/repositories/{typeorm-service.mapper,caching-service.repository}.ts`; `application/dtos/{create,update}-service.dto.ts`; `application/use-cases/{create-service.use-case,update-service.use-case,service-result.mapper}.ts`
- Backend support: `apps/backend/src/test/integration-global-setup.ts`; `apps/backend/src/test/builders/booking/{service.builder,service-entity.builder}.ts`; `apps/backend/src/shared/database/seed.ts`; `apps/backend/http/booking/services.http`
- BFF: `apps/bff/src/features/booking/{services.schemas,services.types,services.mapper}.ts`; `apps/bff/src/test/builders/hotsite-service.builder.ts`; `apps/bff/http/services/services.http`
- Types: `packages/types/src/{service.dto,hotsite}.ts`
- Web (`apps/web/features/booking/`): `components/dashboard/services/{ServiceFormFields,ServiceCreatePage,ServiceEditPage,ServiceEditDetailsTab}.tsx` (and a switch component beside `ServicePickupSwitch.tsx`, with its spec); `hooks/{useServiceDetailsForm,useBookingFormCore,useBookingFormController,useBookingSubmission}.ts`; `components/public/{BookingForm,PersonalInfoStep,PhotoUpload,SubmitInfoForm}.tsx`; `apps/web/features/customer/components/my-account/InfoSubmitForm.tsx` and its spec; `model/{booking-payload,personal-info}.ts`; fixtures (`services/staff-service.fixture.ts`, `apps/web/test-utils.tsx`, affected `apps/web/e2e/` helpers)
- `packages/i18n/locales/{pt-BR,en}/web.json`
- `docs/{USE_CASES,DOMAIN_MODEL,DATABASE_SCHEMA,API_CONTRACTS}.md`; `journeys/guest/book-a-service.md`; `journeys/{guest,customer}/prototypes/book-a-service/dev-notes.md` (the customer one says the upload is always present); the service form prototypes in `journeys/staff/prototypes/servicos/`

**Acceptance criteria — product:**
- [ ] A manager or staff member can turn "Pedir fotos ao cliente" on and off when creating or editing a service; it starts off, including for existing services
- [ ] Class (`SESSION`) services show no toggle, on create or edit
- [ ] Public booking shows the upload only if a selected service has it on, for guests and logged-in customers
- [ ] Photos uploaded before the customer switched to services without it are not sent
- [ ] After going back to an earlier step and returning, every photo that will be sent is still shown and can be removed
- [ ] The customer cannot continue while a photo is uploading, and is told why
- [ ] Information-request replies still offer photos
- [ ] A guest or logged-in reply cannot be sent while a photo is uploading, and the customer is told why

**Acceptance criteria — technical:**
- Unit:
  - [ ] `Service` create defaults to false; update changes it
  - [ ] BFF: create and update schemas pass the field through; `toPublicServiceResponse` and `toStaffServiceResponse` return it
  - [ ] Service create sends it and edit can turn it off; `SESSION` shows no toggle on either; toggling only it marks the create form dirty
  - [ ] Removing a photo while another uploads does not bring it back
  - [ ] A second selection made during an upload keeps both sets of photos
  - [ ] Next does not advance during an upload, including after back and return; it advances once the upload finishes or fails
  - [ ] The logged-in `InfoSubmitForm` still shows the upload
  - [ ] `SubmitInfoForm` and `InfoSubmitForm`: no submit while an upload is pending; it submits once the upload finishes or fails
  - [ ] PersonalInfoStep hides and shows the upload; BookingForm shows it when one of two selected services asks
  - [ ] Both payload builders omit stale photo paths
  - [ ] BookingForm: upload a photo, go back, change or keep the service, return; the photo is shown and removable
  - [ ] Cache record round-trips the field
- Integration:
  - [ ] Create, update and read a service with the field through HTTP; an existing row reads false
- Tenant isolation:
  - [ ] Another tenant's `PATCH` returns 404, and its service list never includes the service
- E2E:
  - [ ] Manager turns the option on; public booking shows the upload for that service and not for another
  - [ ] `guest-submit-info.spec.ts` still uploads on the information reply
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

### Story 3 — Uploads on other screens no longer undo changes or get left out

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md`; `docs/ENGINEERING_RULES_TESTING.md`
**Dependencies:** none
**Pattern:** plain composition — no named pattern applies

**Discovered:** 2026-12-26, by reading every component that uploads a file, while drafting this TD
**Root cause:** an upload that finishes writes back the list as it was when it started: `CustomerPhotoUpload.tsx` and `AfterServicePhotoUpload.tsx` build `let filePaths = [...value]`; `GalleryImageManager.tsx` calls `onChange([...images, newImage])` with the `images` of that render.

**Description:**
- Logged-in information reply and staff after-service photos: removing a photo while another uploads brings it back, and a second selection made during an upload can drop the first one's photos.
- Staff booking completion: `MarkCompleteActionRail.tsx` disables the button only while submitting, so a photo still uploading is left out. Block completion while uploading and say why (`MarkCompleteBookingPage.tsx` already tracks `photoUploading`).
- Hotsite gallery editor: a finished upload undoes captions typed and images removed while it ran. A removed image's file is already deleted, so the gallery gets a broken image.

The other single-file upload (`SingleImageUploadField.tsx`) writes only its own path and is not affected. Each list must be updated from its current value.

**Backend use case steps / Backend HTTP surface / BFF endpoint spec / Prototype references:** none
**New migration / i18n keys / env vars / feature flags:** the "wait for the upload" message for staff completion, both locales

**Files to create/modify:**
- `apps/web/features/customer/components/my-account/CustomerPhotoUpload.tsx` and its spec
- `apps/web/features/booking/components/dashboard/bookings/mark-complete/{AfterServicePhotoUpload,MarkCompleteBookingPage,MarkCompleteActionRail}.tsx` and their specs
- `apps/web/features/platform/components/hotsite/modules/GalleryImageManager.tsx` and its spec
- `packages/i18n/locales/{pt-BR,en}/web.json`

**Acceptance criteria — product:**
- [ ] A removed photo or image does not come back, and no selected photo is silently dropped
- [ ] Captions typed during a gallery upload are kept
- [ ] Staff cannot complete a booking while a photo is uploading, and are told why

**Acceptance criteria — technical:**
- Unit:
  - [ ] CustomerPhotoUpload and AfterServicePhotoUpload: remove during an upload; second selection during an upload
  - [ ] GalleryImageManager: remove and edit a caption during an upload
  - [ ] MarkComplete: no completion while an upload is pending
- E2E:
  - [ ] none — covered by unit tests
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean
