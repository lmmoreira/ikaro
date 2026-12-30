# Dev Notes — GUEST: Book a Service

> **Status:** ✅ Base flow done (M12-S07); the M23 Cluster 3 extension (`M23-S11a`, `M23-S11b`) is also built — see the M23 section below. Updated 2026-07-31 — this file cited pre-domain-slice paths (`apps/web/components/booking/**`, `apps/web/lib/api/**`) which no longer exist, and didn't document 3 real capabilities added since the original build: authenticated-customer auto-detection, a calendar/carousel date-picker toggle, and i18n phone/address props.

---

## Overview

The guest booking flow is a React form of 4 to 7 steps (computed by `resolveBookingSteps()` — 4 for the base path, more with the M23 intake/resource/leg/variable-duration steps; see "Step paths" below) orchestrated by `BookingForm`. All step components live under `apps/web/features/booking/components/public/`. No shadcn/ui is currently used in this path — components use Tailwind + `--ba-*` custom properties directly.

**Also handles the authenticated-customer path** (see `customer/prototypes/book-a-service/`): `BookingForm` (state in `useBookingFormController`, submit in `useBookingSubmission`) calls `getHotsiteCustomerProfile(slug)`; if it resolves, it switches to `createAuthenticatedBooking()`, passes `hideContactFields={true}` to `PersonalInfoStep` and feeds the profile's `defaultAddress` into the form core as the pickup-address default. This isn't a separate flow/component — it's the same `BookingForm` reused for both actors.

---

## File map

| File | Status | Role |
|---|---|---|
| `apps/web/app/[slug]/booking/page.tsx` | ✅ EXISTS | Server component — fetches services, renders `<BookingForm>` |
| `apps/web/features/booking/components/public/BookingForm.tsx` | ✅ EXISTS | Orchestrator — owns all step state, handles submit, detects authenticated customers |
| `apps/web/features/booking/components/public/ServiceSelectionStep.tsx` | ✅ EXISTS | Step 1 |
| `apps/web/features/booking/components/public/AvailabilityCarousel.tsx` | ✅ EXISTS | Step 2 — carousel date picker (one of two variants — see below) |
| `apps/web/features/booking/components/public/AvailabilityCalendar.tsx` | ✅ EXISTS | Step 2 — calendar date picker, selected via the tenant's `datePickerType` setting; not shown in this prototype (only the carousel variant is) |
| `apps/web/features/booking/components/public/SlotPicker.tsx` | ✅ EXISTS | Step 2 — time slots |
| `apps/web/features/booking/components/public/PersonalInfoStep.tsx` | ✅ EXISTS | Step 3 — also reused for the authenticated-customer path (`hideContactFields`) |
| `apps/web/features/booking/components/public/AddressFields.tsx` | ✅ EXISTS | Used in Steps 1 + 3; takes an `addressSpec` prop for country-specific field sets |
| `apps/web/features/booking/components/public/PhotoUpload.tsx` | ✅ EXISTS | Used in Step 3 |
| `apps/web/features/booking/components/public/ConfirmationStep.tsx` | ✅ EXISTS | Step 4 |
| `apps/web/features/booking/api/public.ts` — `createBooking()`, `createAuthenticatedBooking()` | ✅ EXISTS | `POST /bookings` / `POST /bookings/authenticated` |
| `apps/web/features/platform/hotsite/api/schedule.ts` | ✅ EXISTS | Calls `GET /schedule/availability/summary` + `/availability` — **note:** `apps/web/features/booking/api/schedule.ts` is a different, real file (staff-facing closure/opening management), not this one — easy to grep the wrong file |
| `apps/web/shared/utils/phone-format.ts` | ✅ EXISTS | Country-specific phone masks (`phonePrefix` prop: `+55`/`+1`), replacing the old guest-only `formatPhoneBR()` |

---

## Prototype variants — alternate states

In addition to the 4 happy-path screens (`01`–`04`), this prototype includes clickable
variants for every error/loading/empty/success state referenced in the sections below.
None of these are new routes — each is the same component in a different state.

| Screen | Step | Scenario | `data-testid` | Notes |
|---|---|---|---|---|
| `01b-pickup-address-error.html` | 1 | Pickup address required, fields empty, "Próximo" clicked | `step1-error` | |
| `02b-loading.html` | 2 | `fetchAvailabilitySummary()` pending | — | |
| `02c-availability-error.html` | 2 | `fetchAvailabilitySummary()` rejected | — | ✅ Retry button shipped (`handleRetry` in `AvailabilityCarousel`) — see Known limitations |
| `02d-fully-booked.html` | 2 | All days `available: false` | — | ✅ Explanatory copy shipped (`fully-booked-message`) — see Known limitations. ✅ Gains the "Avise-me quando abrir" button (M23-S31) |
| `02e-slot-conflict.html` | 2 | 409 on submit → back to step 2 | `step2-error` | |
| `02f-slot-fetch-error.html` | 2 | `SlotPicker` day fetch rejected | — | ✅ Retry button shipped (`handleRetry` in `SlotPicker`) — see Known limitations |
| `03b-validation-error.html` | 3 | Invalid e-mail, "Próximo" clicked | `personal-info-error` | |
| `03c-photo-states.html` | 3 | Photo items: done / uploading / error | — | ✅ Error item shows "Remover" (`PhotoUpload`) — see Known limitations |
| `04b-submitting.html` | 4 | `status = 'submitting'` | — | |
| `04c-submission-error.html` | 4 | `status = 'error'` (non-409) | `confirmation-error` | |
| `04d-success.html` | 4 | `status = 'success'`, booking `PENDING` (or none) | `booking-success` | Terminal state |
| `04j-success-confirmed.html` | 4 | `status = 'success'`, booking `APPROVED` (every service of the basket resolves to `AUTO_CONFIRM`) | `booking-success` | Terminal state; TD65-S2 — only the copy differs from `04d` |
| `03d-personal-info-with-intake.html` | 3 of 5 | Intake-path copy of `03` (service with an intake schema) | — | M23-S11a; Próximo → `13` |
| `13b-intake-answers-error.html` | 4 of 5 | Required answer / consent missing; alt A1 notice | `intake-error-summary` | M23-S11a |
| `04e-confirmation-with-intake.html` | 5 of 5 | Intake-path copy of `04` | — | M23-S11a; Voltar → `13` |

---

## Booking entry: which services, deep link, window

- **Only `APPOINTMENT` services are offered** (`features/booking/model/bookable-services.ts`, `filterBookableServices`); classes and sessions book elsewhere.
- **Deep link** `?serviceId=…` (optionally with the date, duration and resource): `BookingFormWithDeepLink.tsx` (wrapped in `Suspense` by `app/[slug]/booking/page.tsx`) seeds `BookingForm` through `resolveBookingDeepLinkSeed` (`model/booking-deep-link.ts`). A service the page does not offer drops the whole link; a date outside the booking window, a duration the service does not offer, and a resource on a composite service are ignored.
- **Booking window:** the calendar is limited by the basket's strictest per-service window — the smallest maximum advance days and the largest minimum notice hours, bounded by the tenant's maximum (`resolveBasketBookingWindow`, `model/booking-window.ts`; rendered by `AvailabilityStep.tsx`).

## Step 1 — Service Selection (`ServiceSelectionStep`)

**Data source:** `HotsiteServiceResponse[]` — fetched server-side in `page.tsx` via `fetchServices` in `apps/web/features/platform/hotsite/api/services.server.ts`, passed as props. No client-side fetch on step 1.

**State (in `BookingForm`):**
- `selectedServiceIds: string[]`
- `pickupAddress: Address` (from `personalInfo.pickupAddress`)

**Conditional UI:**
- `requiresPickupAddress = services.some(s => selectedServiceIds.includes(s.id) && s.requiresPickupAddress)`
- When `true` → `<AddressFields idPrefix="pickup-address">` appears below card list

**Validation (in `ServiceSelectionStep.handleNext`):**
- `selected.length === 0` → button disabled (no error shown)
- `requiresPickupAddress && !isAddressFilled(pickupAddress)` → `"Informe o endereço de coleta para continuar."` (data-testid: `step1-error`)

**Address ZIP autocomplete:** `apps/web/shared/lib/address/viacep-address-lookup.adapter.ts` — fetches `https://viacep.com.br/ws/{cep}/json/` and fills street/neighborhood/city/state.

---

## Step 2 — Calendar + Slot (`AvailabilityCarousel` + `SlotPicker`)

**BFF call 1 — carousel month view:**
```
GET /schedule/availability/summary
  ?from=YYYY-MM-DD&to=YYYY-MM-DD&serviceIds=uuid,uuid[&resourceSelections=…][&durationMinutes=N]
  Header: X-Tenant-Slug: {slug}

Response: AvailabilitySummaryResponse  (packages/types/src/schedule.dto.ts)
  DaySummary[]   // a bare array: { date: string; available: boolean; slotCount: number }[]
```
Fetcher: `apps/web/features/platform/hotsite/api/schedule.ts`

**BFF call 2 — slot picker (triggered when day is clicked):**
```
GET /schedule/availability
  ?date=YYYY-MM-DD&serviceIds=uuid,uuid[&resourceSelections=…][&durationMinutes=N]
  Header: X-Tenant-Slug: {slug}

Response: AvailabilityResponse
  { date: string; slots: { startsAt: string; appointmentEndsAt: string; endsAt: string }[]; available: boolean }
```
Slot button label = `startsAt–appointmentEndsAt` (start + the service durations), e.g. `09:00–09:50`. `endsAt` additionally includes the service's trailing buffer: it is the window held, internal, and never rendered (TD51-S01).

**State (in `BookingForm`):**
- `selectedDate: string | null`
- `selectedSlot: AvailableSlot | null`
- `step2Error: string | null`

**Error handling:** a failed `POST /bookings` is routed by its error code through `resolveErrorStep()` (`apps/web/features/booking/model/booking-steps.ts`), which returns the step to go back to and the catalogue message from `packages/i18n/locales/{pt-BR,en}/errors.json` (for example `BOOKING_SLOT_UNAVAILABLE` returns to the availability step with "O horário solicitado não está mais disponível."; data-testid: `step2-error`; `BOOKING_SLOT_CLOSED` and `BOOKING_OUTSIDE_BUSINESS_HOURS` take the same route with their catalogue messages, TD50 Story 2). A code with no mapped step lands on Confirmation with its catalogue message; the generic message is used only when the mapped step is not in the current step list.

**Loading states:** `AvailabilityCarousel` renders skeleton placeholders while fetching (already implemented).

**Month context (TD51-S2):** the day strip opens with a month marker (`.month-marker`, `shared/tokens.css`: tenant `--ba-text`, no opacity, no new colour) and adds one before every month boundary (`.month-marker.boundary` draws the divider); a marker carries the year only when it differs from the first day's year. Markers scroll with the pills and are `aria-hidden`; the real component adds a visually-hidden month to each pill so its accessible name keeps the visible text. The line above the slots names the chosen date (`booking.availability.slotsHeading`, `Horários disponíveis — Quinta-feira, 2 de julho`), for the carousel and the calendar. `02` draws a strip crossing June→July; `02d`–`02f`, `09b`, `10b` and `customer/prototypes/book-a-service/02` draw the single-month case.

---

## Step 3 — Personal Info (`PersonalInfoStep`)

**Fields and validation (client-side, in `PersonalInfoStep.validate()`):**

| Field | Type | Rule | Error message |
|---|---|---|---|
| `contactName` | `string` | min 1 | `"Informe seu nome."` |
| `contactEmail` | `string` | `z.email()` | `"Informe um e-mail válido."` |
| `contactPhone` | `string` | E.164 — the format rule itself is enforced BFF-side (`isValidPhoneNumber`, `PhoneErrorCode.FORMAT_INVALID`); the client only shows the message below for an empty/invalid value | `"Informe seu telefone."` |
| `contactAddress` | `Address` | optional (toggle) | — |
| `photoFilePaths` | `string[]` | optional | — |

**Phone formatting:** `apps/web/shared/utils/phone-format.ts`, driven by a `phonePrefix` prop (`+55`/`+1`) — the old BR-only `formatPhoneBR()` no longer exists; the field is now i18n-aware per tenant country.

**Optional contact address:** Toggle button (`aria-expanded`) — renders `<AddressFields idPrefix="contact-address" required={false}>`. Sent as `contactAddress` in payload only if `isAddressFilled(contactAddress)` returns true.

**Photo upload flow (`PhotoUpload`):**
1. User selects file
2. `POST /api/bookings/attachments/signed-url` (same-origin Next route; `createAttachmentSignedUrl` in `features/booking/api/public.ts`) with `{ fileName, contentType, tenantSlug: slug }`
3. Receive `{ signedUrl: string; filePath: string; expiresAt: string }` (`AttachmentSignedUrlResponse`, `packages/types/src/booking.dto.ts`)
4. `PUT` file bytes directly to `signedUrl` (GCS signed URL — CORS pre-configured)
5. Push `filePath` to `photoFilePaths[]` — uploads always target `tmp/<a>/<b>/…` staging (the BFF accepts only that shape, `TMP_PHOTO_PATH_REGEX` in `bookings.schemas.ts`); the backend promotes them to `tenants/<tenantId>/bookings/<bookingId>/…` once the booking is saved
6. `photoFilePaths` sent as `beforeServicePhotoUrls` in step 4 payload

---

## Step 4 — Confirmation + Submit (`ConfirmationStep`)

**Submit → `createBooking(slug, payload)` in `apps/web/features/booking/api/public.ts`:**
```
POST /bookings
  Header: X-Tenant-Slug: {slug}
  Header: Content-Type: application/json

Body (CreateBookingRequest from @ikaro/types):
{
  contactName:             string
  contactEmail:            string
  contactPhone:            string          // E.164 (BFF `isValidPhoneNumber`)
  scheduledAt:             string          // ISO-8601 UTC, e.g. "2026-06-18T13:00:00.000Z"
  serviceIds:              string[]        // uuid[]
  contactAddress?:         Address         // optional
  notes?:                  string          // optional, trim, min 1, max 1000
  pickupAddress?:          Address         // optional, only when requiresPickupAddress
  beforeServicePhotoUrls?: string[]        // tmp/ staging paths, optional
  // M23 additions (all optional; BFF schema `RequestBookingBodySchema` in bookings.schemas.ts):
  resourceSelections?:     ResourceSelection[]   // max 100 — CUSTOMER_CHOICE picks
  durationMinutes?:        number          // positive int — variable-duration services
  participantCount?:       number          // positive int
  intakeSchemaVersion?:    number          // positive int
  intakeAnswers?:          BookingIntakeAnswers
  consentAccepted?:        boolean
  attendees?:              BookingAttendeeInput[]  // max 50
}
// serviceIds is min 1, max 20.
```

**Status transitions (managed in `BookingForm`):**

| Status | Button text | Button state | UI |
|---|---|---|---|
| `'idle'` | "Confirmar agendamento" | enabled | Normal view |
| `'submitting'` | "Enviando..." | disabled | Normal view |
| `'success'` | — | — | Success view replaces step (data-testid: `booking-success`) |
| `'error'` | "Confirmar agendamento" | enabled | Error message shown (data-testid: `confirmation-error`) |

**Error messages:**
- `errorMessage` is the catalogue message for the response's error code (see Error handling above); the generic message (`resolveErrorMessage(undefined, locale)`) is the fallback when the mapped step is not in the current step list (or the error carries no code)
- 409 → navigate back to step 2, not shown in step 4
- 401 on submit (an authenticated customer whose session lapsed) → redirect to `/{slug}/login?returnTo=…` (`useBookingFormCore.ts`, `useBookingFormController.ts`). **Not drawn** — no prototype screen shows this redirect.

---

## Mobile layout

All steps use `max-w-2xl mx-auto px-6` (from `BookingForm` wrapper).

| Step | Mobile-specific behavior |
|---|---|
| Step 1 | Cards stack full-width; address fields single-column |
| Step 2 | Carousel scrolls horizontally; slot pills wrap |
| Step 3 | `grid-cols-1 sm:grid-cols-2` — phone field spans 1 col on mobile |
| Step 4 | Single column; summary list + button stack vertically |

---

## Accessibility notes

- **Inline errors** render through `BrandedFeedbackMessage` (`role="alert"`); an error return to a step moves focus to the alert (`focusOnMount`).
- **Color contrast — error red `#dc2626`:**
  - On `--ba-background` (`#ffffff`): 4.83:1 — passes WCAG AA (4.5:1) for normal text, fails AAA (7:1).
  - On `--ba-secondary` (`#eff6ff`) — e.g. if an error appears inside a card/section using the secondary background: ~4.44:1 — **fails WCAG AA** for normal-size text by a small margin. Avoid placing `#dc2626` error text directly on `--ba-secondary`; use `--ba-background`, or a darker red such as `#b91c1c` (~5.9:1 on `#eff6ff`).

## Known limitations (all resolved — kept for history)

These were real component-behavior gaps found while building this prototype. All four are now fixed in production; the fixes matched what was proposed below.

- ~~`AvailabilityCarousel` has no "fully booked" empty state.~~ — **Resolved.** Renders `data-testid="fully-booked-message"` with `t('availability.noSlots')` when `days.every(d => !d.available)`. See `02d-fully-booked.html`.
- ~~`AvailabilityCarousel` fetch-error has no retry action.~~ — **Resolved.** Has `retryCount` state + `handleRetry()` wired into the load-error message's `onRetry` (each `*View` draws its own load error). See `02c-availability-error.html`.
- ~~`SlotPicker` fetch-error has no retry action.~~ — **Resolved.** `SlotPicker.tsx` has the identical `retryCount`/`handleRetry()` pattern. See `02f-slot-fetch-error.html`.
- ~~`PhotoUpload` errored items are a dead end.~~ — **Resolved.** "Remover" now renders for `status === 'done' || status === 'error'`. See `03c-photo-states.html`.

## Accessibility note (also resolved)

The "Inline validation errors are plain `<p>` elements with no `role=\"alert\"`" note above is stale — all of these now render through the branded feedback message (`ErrorAlert` was removed in TD57-S16), which carries `role="alert"`.

## No new files needed

Every component for the guest path already exists (M12-S07, extended by M23-S11a/S11b below), plus the 3 capabilities added since (auth-detection, calendar variant, i18n props — see Overview). This prototype is for UX review only.

---

## M23 Cluster 3 extension (UC-061–068; backend/BFF shipped in M23-S01–S03 and M23-S29; frontend = M23-S11a ✅ built, M23-S11b ✅ built)

> Everything above this line is shipped (`M12-S07`). Below: the screens tagged **M23-S11a** are built (✅); the screens tagged **M23-S11b** are built too (✅). Backend/BFF: `M23-S01`–`S03` (shipped) and `M23-S29` (public resource options, duration quote, requirement-aware availability, whitelisted public service shape). Frontend: **`M23-S11a`** (groups A, B, E — step engine, intake, service cards, resource picker, success box) and **`M23-S11b`** (groups C, D — bundle/journey and variable duration). See `docs/DOMAIN_MODEL.md` § `Service`/`Resource`, `docs/DATABASE_SCHEMA.md`, `docs/API_CONTRACTS.md` § Booking Requests.

### Design decisions (settled in the 2026-10-03 prototype review)

1. **One resource-picker step component for every resource type and service type, shown once per unit of the booking.** `ResourcePicker` is built from `GET /public/services/:id/resource-options` → `requirements[]` (grouped by `legIndex`). A **flat service (or bundle) is one unit**: one "Escolha" step with one section per `CUSTOMER_CHOICE` requirement — staff, room and/or equipment, any combination (`05`, `05f`). A **legged service has one unit per leg**: each leg that has a `CUSTOMER_CHOICE` requirement gets its **own full picker step**, headed with the leg name ("Etapa 2 de 3 — Massagem", `05g`/`05h`), so a 3-leg journey can show the step up to three times; a leg with only automatic resources (Sauna) has no step. **A unit with nothing to choose has no step at all**, whatever its type (`AUTO_ANY`, `AUTO_FUNGIBLE_POOL`, `NONE`). All picker steps come **before** availability (the slot search needs every pick pinned); going back keeps earlier picks and one leg's pick never invalidates another's. A room or equipment picker is the same screen with another heading. **An empty options list never reaches the picker:** a service whose `CUSTOMER_CHOICE` requirement has no active resource cannot be booked, so Step 1 shows an inline "serviço indisponível" message and stays put (`01g`, fails closed) — there is no empty-picker screen.
2. **Automatic resources have no screen and no note.** `AUTO_ANY` staff, `AUTO_FUNGIBLE_POOL` units and an automatic room/equipment never produce a section; when the options response has no `CUSTOMER_CHOICE` requirement the step is **omitted** from the step list and the customer goes from Serviços straight to the next step. The assigned name is shown only **after** booking, on the success box (`04d`); a pool shows no unit name at all (`04d`). `06-auto-staff`, `07-fungible-resource` and `09-bundle-booking` were **deleted** (the old "three stations" copy claimed pool data the API never sends).
3. **A pool with `requiredQuantity > 1` needs nothing** (no screen, no hint). **Two same-type picks in one bundle** are two sections; the leg or requirement position in the heading tells them apart. **Duplicate service lines cannot happen** (Step 1 is a toggle set) — `resourceSelections` follow the `serviceIds` order.
4. **Variable duration is a duration choice only (`12`).** Date and time come from the existing availability step (`02`, unchanged UI), re-fetched with `durationMinutes`. No free date/time input, no client-side midnight logic (the API's slot list is authoritative), "Total" from `/quote` with loading (`12d`) and error (`12c`) states; `BOOKING_DURATION_OUT_OF_RANGE` → `12b`.
5. **The legs review (`10`) is the final Confirmation step of a legged service**, not an extra step; a taken slot, a bundle race and a leg race return to the **availability step** with only the slot cleared (`02e`, `09b`, `10b`).
6. **Customer rescheduling is a separate story and prototype** (see `journeys/customer/minha-conta.md` § Reagendar) — it is no longer part of the booking flow.
7. **Attendees are optional with no UI minimum** (the backend never requires one) — confirmed at `/story-discovery M23-S11a`.

**Screens:**

| File | Screen | UC | Story |
|---|---|---|---|
| `01c-servico-por-tempo.html` | Step 1 — per-time service card (rate, duration range) and "a partir de" total | UC-067 | M23-S11a |
| `01d-erro-varios-servicos-variaveis.html` | Step 1 — inline `BOOKING_INVALID_MULTIPLE_VARIABLE_SERVICES` | UC-067 A4 / UC-068 A4 | M23-S11a |
| `01e-carregando-formulario.html` | Step 1 — "Próximo" while the intake schemas load | UC-068 | M23-S11a |
| `01f-erro-formulario.html` | Step 1 — schema fetch failed (fails closed, retry) | UC-068 | M23-S11a |
| `01g-servico-indisponivel.html` | Step 1 — a `CUSTOMER_CHOICE` requirement has no options: inline message on the service, flow stays on Step 1 | UC-061 | M23-S11a |
| `05-staff-picker.html` | Resource picker (one section per `CUSTOMER_CHOICE` requirement) | UC-061 (UC-066: the picked staff's slots follow) | M23-S11a |
| `05b`…`05e` | Picker states: nothing picked · loading · fetch error · 422 selection invalid | UC-061 | M23-S11a |
| `05f-picker-varias-secoes.html` | Picker for a flat service with three choices (staff + room + equipment); fewer sections when some are automatic | UC-061 / UC-064 | M23-S11a |
| `05i-picker-two-equipment-sections.html` | **EXISTS — TD72-S06.** Picker with three sections: Profissional \"Fotógrafo\", Equipamento \"Kit de iluminação\", Equipamento \"Câmera do estúdio\" (the automatic room has no section and no note; the success page names it, `04k`): the section title is the requirement label, the type a small caption | UC-061 / UC-064 | TD72 |
| `05j-picker-resource-taken.html` | **EXISTS — TD72-S06.** Two same-type sections sharing one pool: the resource held by a sibling section stays selectable and names its holder ("Já escolhida em Câmera principal"); choosing it moves it | UC-061 | TD72 |
| `05k-picker-section-needs-pick.html` | **EXISTS — TD72-S06.** After a refused submit: the step box (`picker-reselect-error`) plus the section message "Escolha novamente nesta seção." on the section left without a valid pick; the sibling's pick is kept | UC-061 | TD72 |
| `04k-success-two-equipment-details.html` | **EXISTS — TD72-S06.** Success box with labelled resource lines ("Equipamento · Kit de iluminação: Kit Softbox") | UC-061 / UC-065 | TD72 |
| `04l-confirmation-two-equipment.html` | **EXISTS — TD72-S06.** Review step whose own-pick lines carry the requirement label ("Kit de iluminação: com Kit Softbox (sua escolha)") | UC-061 | TD72 |
| `05g-picker-etapa-massagem.html` / `05h-picker-etapa-relaxamento.html` | Legged journey: one picker step per leg that has a choice (leg 2 asks for staff + room, leg 3 for equipment; leg 1 has none and no step) | UC-065 | M23-S11a |
| `13-intake-answers.html` / `13b` / `13c` | Intake step · client field errors · server-only rejection (summary banner) | UC-068 | M23-S11a |
| `04d-success.html` | Success box = a summary of the booking; the resource line varies (none · chosen staff · auto-assigned staff), shown in a prototype-only "Variantes" panel | UC-061 / UC-062 / UC-063 / all | M23-S11a |
| `09b-bundle-booking-erro.html` | Availability step — `BOOKING_BUNDLE_PARTIALLY_UNAVAILABLE` | UC-064 A2 | M23-S11b |
| `10-multi-leg-itinerary.html` / `10b` | Journey confirmation (leg timeline) · availability step — `BOOKING_LEG_UNAVAILABLE` | UC-065 / UC-065 A1 | M23-S11b |
| `12-reserva-por-tempo.html` / `12b` / `12c` / `12d` | Duration + quote · `OUT_OF_RANGE` · quote error · quote loading | UC-067 | M23-S11b |
| `04f-success-details-resources.html` | Success box with the leg timeline — every leg's assigned resources named (the response `itinerary` lists them all, automatic ones included) | UC-065 | M23-S11b |
| `03e-resumo-cesta-combinada.html` | Summary card ("Revisar pedido") of a combined basket — fixed + journey + variable duration, one total | UC-061–068 | M23-S11b |
| `04g-confirmacao-cesta-fixo-jornada.html` | Confirmation of fixed + journey: ordinary row + the leg timeline inside the journey row, one total | UC-065 | M23-S11b |
| `10c-jornada-com-tempo-variavel.html` | Journey review in a basket that also holds a variable-duration line (chosen duration + quote on its row) | UC-065 / UC-067 | M23-S11b |
| `04h-sucesso-cesta-combinada.html` | Success box of the combined basket — every line, assigned resources named from the response (pools never) | UC-065 / UC-067 | M23-S11b |
| `04i-confirmacao-pacote-na-cesta.html` | Confirmation of a bundle (staff pick + automatic room) next to a fixed service — only the pick is named | UC-064 | M23-S11b |
| `04j-success-confirmed.html` | Success box of a booking born `APPROVED`: heading "Agendamento confirmado!", body "Seu horário já está reservado." (never claims an e-mail was sent), details-box heading "Detalhes do seu agendamento"; same details box and link as `04d`. `ConfirmationStep` chooses it from `booking.status === 'APPROVED'` (the create response); `PENDING`, any other status and no booking keep `04d` | UC-001 / UC-002 | TD65-S2 |
| `15-login-required.html` | A **class-waitlist** login screen (Pilates, "fila de espera") — an M24 screen, **out of M23-S11a/S11b's scope**; it is not the appointment availability-alert entry (see § Availability-alert entry below) | M24 | — |
| `17-login-aviso.html` | The alert page's **login-required state** for a guest (no session): an "Entre para ser avisado" card whose "Entrar ou criar conta" goes to login with `returnTo` = the alert page URL, then back to the form (`customer/prototypes/book-a-service/16-novo-aviso.html`). It is a state of the alert page, not a separate route; ✅ built (`AvailabilityAlertLoginGate`) | UC-072 A1 | M23-S31 |

**Removed:** `06-auto-staff`, `07-fungible-resource`, `09-bundle-booking` (2026-10-03, decisions 1–2); `11-appointment-availability` (2026-10-03 — it redrew the date/time step in a different format; the existing `02-calendar-slot` day-pill carousel + slot buttons stays the single availability step for every flow, extended only by optional `resourceSelections`/`durationMinutes` props — documented in `02`'s header comment); `16-service-type-selector` (2026-10-02, Step 1's list already is the catalogue; class entry is `M24-S20`); `08-staff-calendar` (a public staff-profile page needing data that does not exist; UC-066 is served by the picker flow); `14-pending-approval` (replaced by the booking-details box).

**File map (S11a ✅ built; S11b ✅ built):**

| File | Status |
|---|---|
| `apps/web/features/booking/model/booking-steps.ts` — `resolveBookingSteps()`, `resolveBookingSubmitErrorRoute()`, `resolveErrorStep()` (moved from `useBookingSubmission.ts`); `resource-picks.ts`, `intake-answers.ts`, `booking-payload.ts`, `selection-totals.ts` beside it | ✅ Built (S11a) |
| `apps/web/features/booking/hooks/useBookingFlow.ts` (symbolic step ids + per-step errors), `useBookingFormData.ts` (intake schemas + resource options, fetched once per selection), `useBookingSelections.ts`, `useBookingFormController.ts` | ✅ Built (S11a) |
| `apps/web/features/booking/components/public/ResourcePicker.tsx` + `ResourcePickerStep.tsx` (`05`…`05h`) | ✅ Built (S11a) |
| `apps/web/features/booking/components/public/IntakeAnswersStep.tsx` + `IntakeQuestionField.tsx` + `IntakeAttendeesList.tsx` (`13`/`13b`/`13c`) | ✅ Built (S11a) |
| `apps/web/features/booking/components/public/ServiceCard.tsx` (`01c`/`01g`) | ✅ Built (S11a) |
| `apps/web/features/booking/components/public/BookingSubmittedDetails.tsx` (`04d`; `04f`/`04h` journey timeline, S11b) | ✅ Built (S11a), extended (S11b) |
| `ResourcePicker.tsx` (`05i`/`05j`), `BookingSubmittedDetails.tsx` (`04k`), `BasketLines.tsx` + `ConfirmationStep.tsx` (`04l`), `model/resource-picker-copy.ts`, `model/resource-picks.ts` — all EXIST, keyed by requirement id (sections, labels, held-resource hint and section message in `05i`/`05j`/`05k`/`04k`/`04l`) | **EXISTS — TD72-S06** (recurring pickers: TD72 Story 7, built) |
| `apps/web/features/booking/components/public/LegItineraryStep.tsx` (`10`: the journey timeline inside a basket row) | ✅ Built (S11b) |
| `apps/web/features/booking/components/public/VariableDurationStep.tsx` (`12`…`12d`) | ✅ Built (S11b) |
| `apps/web/features/booking/model/basket-lines.ts` (the one row composition behind `03e`/`04g`/`10c`/`04h`/`04i`), `duration-options.ts`, `hooks/useServiceQuote.ts`, `components/public/BasketLines.tsx` | ✅ Built (S11b) |

**BFF calls (new/extended — see `docs/API_CONTRACTS.md` and `plan/M23-…md` § M23-S29):**
```
GET  /public/services/:id/resource-options                  -- feeds ResourcePicker (CUSTOMER_CHOICE options, names only)  [M23-S29]
GET  /public/services/:id/quote?durationMinutes=            -- "Total" on the variable-duration step               [M23-S29]
GET  /public/services/:id/intake-schema                     -- feeds IntakeAnswersStep (active version only, no auth); backend path is /services/:id/intake-schema/public
GET  /schedule/availability(/summary)?serviceIds=&resourceSelections=&durationMinutes=   -- requirement-aware availability  [M23-S29]
POST /bookings, POST /bookings/authenticated               -- body gains resourceSelections, durationMinutes,
                                                              participantCount, intakeSchemaVersion/intakeAnswers/consentAccepted, attendees
```
Per-leg picks go in `resourceSelections[].legIndex` (there is no `legSelections` field); the start is `scheduledAt` (there is no `startsAt`); the explicit `resourceId` availability param is a single-resource view and is not used by this flow.

**Error routing — every `BOOKING_*` code the flow can receive, and the screen it lands on** (static catalogue copy from `packages/i18n/locales/*/errors.json` is the headline; the second line on a screen is screen copy and needs its own `web.json` key):

| Code | Lands on | Screen | Keeps | Clears |
|---|---|---|---|---|
| `BOOKING_SLOT_UNAVAILABLE` | availability | `02e` | everything | slot |
| `BOOKING_SLOT_CLOSED`, `BOOKING_OUTSIDE_BUSINESS_HOURS` (a closure or working hours refuse the time) | availability | `02e` (catalogue message: closed / outside business hours) | everything | slot |
| `BOOKING_BUNDLE_PARTIALLY_UNAVAILABLE` | availability | `09b` | services, picks, duration | slot |
| `BOOKING_LEG_UNAVAILABLE` | availability | `10b` | services, picks, duration | slot |
| `BOOKING_DURATION_OUT_OF_RANGE` (`field = durationMinutes`) | duration step | `12b` | services, picks | duration |
| `BOOKING_RESOURCE_SELECTION_REQUIRED`, `BOOKING_SERVICE_RESOURCE_TYPE_UNAVAILABLE`, `BOOKING_RESOURCE_REQUIREMENT_UNKNOWN` | resource picker — the first picker step whose pick is missing/invalid after the options are re-fetched (the error names no leg) | `05e` | services, other picks | invalid pick |
| `BOOKING_INTAKE_ANSWER_MISSING` | intake step | `13c` (summary only — no field names) | all answers | — |
| `BOOKING_INVALID_MULTIPLE_VARIABLE_SERVICES` | Step 1 | `01d` | selection | — |
| `BOOKING_SERVICE_NOT_ACTIVE` | Step 1 | `01d`-style inline error | rest of selection | — |
| `field = pickupAddress` / `contactAddress` | their steps | existing `01b` / `03b` | — | — |
| `401` (authenticated path) | hotsite login | existing handling | — | — |
| anything else | Confirmation, the code's catalogue message (generic when there is no code) | `04c` | — | — |

### UX rules (docs audit, 2026-10-03) — apply to every new screen in this set

1. **No option is pre-selected** in a picker — the initial state is `05b` (nothing picked, Próximo disabled until every section has an explicit pick); `05`, `05f`, `05g` and `05h` illustrate states *after* the customer has picked.
2. Each picker section is a **radio group in a `fieldset` with a `legend`** (the resource-type label) so screen readers announce the group.
3. On any **error return to a step** (picker, duration, intake, availability, Step 1) keyboard **focus moves to the error alert** (`role="alert"`) — the intake step already specified it; the rest now follow it.
4. The per-leg picker heading is the **leg name with a small subtitle** "Etapa N de M da jornada"; the page's "Passo N de M" indicator stays the only step counter.
5. The variable-duration total reads **"Total"** (the quote is exactly what booking creation persists); "a partir de…" appears only before a duration is chosen.
6. **Contrast:** error text on a red tint uses `#b91c1c` (5.9:1) — not `#dc2626` (4.41:1); hint text never goes below `opacity: .6` (`.5` is 3.4:1). The shipped legacy screens (`02`, `02e`, customer `02`) still use the old values and are not changed here; fix when those components are next touched.

### Availability-alert entry (M23-S31 — ✅ built)

The calendar step (`02` and `02d`) shows an **"Avise-me quando abrir"** button in **every state of the step** — with or without slots, while loading (`02b`), on fetch errors (`02c`/`02f`) and after a slot conflict (`02e`) — **only when the basket holds exactly one service and that service is alert-eligible** (`availabilityAlertEligible`, UC-055). An alert is for one service (matching evaluates one service's slots), so a multi-service basket never shows it. The button is not hidden on loading or errors: an alert does not depend on slots having loaded, and hiding it would need status callbacks lifted out of the three child components.

The button is a link to the alert page of the booking flow, `/{slug}/booking/availability-alert?serviceId=…&preferredResourceId=…&durationMinutes=…` (screens `16*` in `customer/prototypes/book-a-service/`; same shell and tenant branding as the booking steps). **No participant count** — it is only collected later (intake), and matching ignores it. A logged-in customer sees the form. With no session the page renders a **login-required card** (`17-login-aviso.html` is that state, not a separate route), whose "Entrar ou criar conta" goes to `/{slug}/login?returnTo=<encoded alert page URL with its query string>` (the BFF's `isValidReturnTo` checks only the pathname, so the query survives) and returns the visitor to the same prefilled page. The page, its states and "Voltar ao site" are specified in `customer/prototypes/book-a-service/dev-notes.md`. `15-login-required` is unrelated (class waitlist, M24).

**Pattern — one button, one label, every calendar state.** One button in the nav row, with no explanatory text, identical in guest `02`, guest `02d` and customer `02`.

| Aspect | Rule |
|---|---|
| Component | `AvailabilityAlertEntry` (`apps/web/features/booking/components/public/AvailabilityAlertEntry.tsx`) — rendered once by the calendar step, so the guest and customer flows cannot drift |
| Props | `href` only (`string \| null`, null = render nothing). The href comes from the pure helper `buildAvailabilityAlertLink({ slug, services, resourceSelections, durationMinutes })`, which returns null unless the basket is exactly one eligible service |
| Copy | Button label only: "Avise-me quando abrir" — identical in `02` and `02d`, never reworded per state, and **no explanatory sentence** next to it (the alert page explains what an alert is). i18n key in both locales, same change |
| Styling | The button is bespoke hotsite-tree styling: `--ba-*` tokens and the booking flow's own button look (same shape and size as "Voltar" and "Próximo"), like its neighbours in the nav row. The page it links to is also a hotsite-tree page of the booking flow, whose date/hour/duration controls are the shared shadcn primitives (`customer/prototypes/book-a-service/dev-notes.md`); only "Meus avisos" is an account-shell page |
| Look | One of three buttons in the existing nav row, in the order **Voltar · Avise-me quando abrir · Próximo**. It is outlined (`btn-secondary` shape) with the brand color for text and border, so it reads as an action without competing with the filled "Próximo". The row wraps on narrow screens |
| Visibility | Exactly one service in the basket **and** it is alert-eligible, in every state of the step. Not shown for an ineligible service or a multi-service basket |
| Link | Always `/{slug}/booking/availability-alert?serviceId=…&preferredResourceId=…&durationMinutes=…` (the resource only when a flat service has exactly one pick; the duration always for a customer-selected-duration service). The guest/customer difference is handled **by the page**, not the link |
| Test hook | `data-testid="availability-alert-entry"` |

**Drawn in this folder:** the button on `02-calendar-slot.html` and on `02d-fully-booked.html` (`data-testid="availability-alert-entry"`). In the prototype a guest's click goes to `17-login-aviso.html`, the alert page's login-required card ("Entre para ser avisado"); in the real app the button links to the alert page itself and the page renders that card.

**Open questions / gaps:**
- [x] Stories: `M23-S11a` then `M23-S11b` (`/story-discovery` each) — `plan/M23-MULTIVERTICAL-APPOINTMENT-BOOKING.md`. S11a must land first (the step engine S11b plugs into).
- [x] Decisions 1–7 above (resolves the former open items: per-leg picker, non-staff pickers, pool quantity, midnight, same-type picks, duplicate lines, reschedule preview).
- [x] `16-service-type-selector.html`, `08-staff-calendar.html`, `14-pending-approval.html`, `06`, `07`, `09` removed — see above.

### Intake step placement (decided before M23-S11a story-discovery)

Intake is **its own step**, not merged into the final summary: Services → Availability → Personal Info (Step 3) → **Intake (`IntakeAnswersStep`)** → Confirmation (the existing final summary + submit).

- Rendered only when the selected service has an active `service_booking_intake_schema`; otherwise Step 3 goes straight to Confirmation and the flow stays 4 steps. With intake the indicator reads "Passo N de 5" and Confirmation becomes "Passo 5 de 5".
- Schema-driven, never hardcoded: one control per `questions[]` entry (`FREE_TEXT` -> text input; `BOOLEAN` -> checkbox when optional, Sim/Não radio pair when required; `required` flag), "Quantidade de participantes" only when `participantCountRequired`, "Participantes nomeados" (repeatable `{ name, isMinor }` rows) only when `requiresNamedAttendees`, consent checkbox (`consentText`) always required.
- The displayed `version` is kept in form state and submitted as `intakeSchemaVersion`; answers are validated against that version, never silently re-validated against a newer one (UC-068 A1).
- The step does **not** submit. `POST /bookings` (guest) / `POST /bookings/authenticated` (customer) stays on Confirmation, which carries `intakeSchemaVersion`/`intakeAnswers`/`consentAccepted`/`attendees`/`participantCount` in the payload.
- Error handling: field-level errors come from client validation of the displayed schema (`13b-intake-answers-error.html` shows them plus the summary banner); the backend `422 BOOKING_INTAKE_ANSWER_MISSING` names the missing fields only in its `detail` text, which is never rendered, so a server-side rejection shows the summary banner only. Error text on `--ba-secondary` must use `#b91c1c`, not `#dc2626` (see § Accessibility / color contrast above).
- Personal Info stays before it: contact data (name, phone, email, address, photos) is not part of the intake schema.
- The authenticated customer path reuses the same step before its review-confirm step (see `customer/prototypes/book-a-service/`).

**Validation (client-side, `IntakeAnswersStep`; the backend re-validates and returns `422 BOOKING_INTAKE_ANSWER_MISSING`, whose missing field names are only in `detail` and never rendered — the field-level errors in this table are client-side):**

| Field | Source in the schema | Control | Rule | Error message | `data-testid` |
|---|---|---|---|---|---|
| each question, `type = FREE_TEXT` | `questions[]` | text input / textarea | required only when `required = true`; whitespace-only counts as missing | `"Este campo é obrigatório."` | `intake-field-error-<fieldKey>` |
| each question, `type = BOOLEAN`, optional | `questions[]` | single checkbox | none (unchecked = `false` or omitted) | — | — |
| each question, `type = BOOLEAN`, `required = true` | `questions[]` | **Sim / Não radio pair** | an explicit answer is required; `false` ("Não") is valid — the backend checks the key is present, not that it is `true` | `"Este campo é obrigatório."` | `intake-field-error-<fieldKey>` |
| `participantCount` | shown only if `participantCountRequired` | number input | integer > 0 (BFF `z.number().int().positive()`) | `"Informe a quantidade de participantes."` | `intake-field-error-participants` |
| `attendees[]` | shown only if `requiresNamedAttendees` | repeatable rows: name input + "Menor de idade" checkbox + Remover; "Adicionar participante" | each row `{ name: 1–255 chars trimmed, isMinor?: boolean (default false) }`; **no minimum count** — the backend never requires ≥ 1 attendee nor ties the count to `participantCount` (decided: no minimum is enforced in the UI) | row name blank → `"Informe o nome do participante."` (client-only) | `intake-field-error-attendees` |
| `consentAccepted` | `consentText` (always shown) | checkbox, label = `consentText` | must be `true` | `"Você precisa aceitar os termos para continuar."` | `intake-consent-error` |

Summary banner on any failure: `data-testid="intake-error-summary"`, `role="alert"`. The step holds no async state — it never submits, so there is no loading/success state of its own (the POST and its states stay on Confirmation).

**Step paths — the real indicator is computed ("Passo N de M", M from `resolveBookingSteps()`); each prototype screen shows the value of the path it illustrates and then re-joins the existing screens:**

| Path | Steps | Illustrated by |
|---|---|---|
| Default (4) | Serviços · Data e horário · Seus dados · Confirmar | `01` → `02` → `03` → `04` (→ `04b`/`04c`/`04d`) |
| + intake (5) | … · Dados do serviço (after Seus dados) | `03d` → `13` (`13b`/`13c`) → `04e` |
| + resource choice (5; with intake 6) | Serviços · **Escolha** · Data e horário · Seus dados [· Dados do serviço] · Confirmar | `05`…`05f` → `02` → `09b`/`02e` → `04d` |
| + variable duration (5; with intake 6) | Serviços · **Duração** · Data e horário · … | `12`…`12d` → `02` |
| + resource choice **and** variable duration (6; with intake 7) | Serviços · **Escolha(s)** · **Duração** · Data e horário · … — the order is fixed: every picker step first, then the duration step, then availability (the duration can depend on the chosen resource, and the slot search needs all of them) | `05`…`05f` → `12` → `02` |
| Legged journey (one step per leg that has a choice; the review replaces the final summary) | Serviços · **Escolha leg 2 · Escolha leg 3** · Data e horário · Seus dados · **Confirmar jornada** (6 here) | `05g` → `05h` → `02` → `10`/`10b` → `04f` |

**Combined baskets (decided 2026-10-03, M23-S11b).** Any mix of fixed services, one variable-duration service, a bundle and journeys is a valid basket (only one `CUSTOMER_SELECTED` service per basket). `03e`/`04g`/`10c`/`04h`/`04i` draw the combinations the pure screens (`03`/`04`/`10`/`04d`/`04f`) do not. Rules, shared by the summary card, the Confirmation/journey review and the success box (one shared row-composition helper, so the three can never disagree):
- **One row per line, one total.** Total = fixed prices + the quoted amount of the variable line (the "a partir de" form only before a duration is chosen). Duration = the sum of the line durations; a journey counts its legs **plus the transitions between them** (90 + 15 = 105 min).
- **Back-to-back from the chosen slot, in basket (`serviceIds`) order** — the backend's cursor. A journey that is not the first line starts when the previous lines end, so its leg times are the line start plus offsets, not the slot plus offsets.
- **Per-line time ranges appear only when the basket contains a journey**; a multi-line basket without one keeps today's price-and-duration rows and one start time (`04i`).
- **Date line is always a range (TD51-S01).** The summary card (Step 3), the review/confirmation (Step 4) and the success box show `{date} · {start} – {appointment end}` — the slot's `appointmentEndsAt`, or for a journey the end of its last leg — never `às {start}` alone, so it matches the slot button the guest picked and never includes the service's trailing buffer.
- **Chosen duration and own picks on every row:** a variable-duration line always shows its chosen duration (a bare duration, or inside the range when the basket has a journey), and a flat or bundle line names the customer's own picks — on the summary card and the confirmation alike.
- **Names:** before booking only the customer's own picks are named (`04g`/`10c`/`04i`); after booking every assigned resource from the response is named, automatic rooms included, a fungible pool never (`04h`).
- **Step counts** (no intake): fixed + journey = 6 (`04g`); journey + variable duration = 7 (`10c`, `03e`, `04h`); bundle + fixed = 5 (`04i`).
- **Duration preselection:** the duration step opens with `durationMinMinutes` selected and its quote fetched (`12` now shows 1 hora / R$ 50,00).

`03d` and `04e` are exact copies of `03`/`04` apart from the step indicator and the Próximo/Voltar targets. A path with both a choice and a duration adds one step to each count (6 / 7 with intake). The `04b`/`04c`/`04d` states are shared by every path and are not duplicated.

## TD57-S16 — branded feedback on the public hotsite forms (drawn 2026-11-04)

The public hotsite uses the branded feedback pattern (`manager/prototypes/feedback-pane/`, `docs/ENGINEERING_RULES_FRONTEND.md` § A form's error or success message lives in the action pane; branded counterpart from TD57-S06), not hand-rolled boxes. There is no shell and no `ActionPane`: a form-level message sits directly under the primary button (`.fb-ba .fb-ba-error`, `role="alert"`); a field message is `.fb-field-msg` with `aria-invalid` + `aria-describedby` on the input (`.fb-field-invalid`). `ErrorAlert` is removed. Every `data-testid` is kept on the same element. Drawn 2026-11-04 (build: TD57-S16).

**Placement rule (one rule for every screen):** an *action* failure (the visitor pressed Próximo, Enviar or Entrar) is under the buttons; a *load* failure with its own retry (`02c`, `02f`, `05d`, `12c`) replaces the content that failed to load.

| Screen | State | Rule |
|---|---|---|
| `01b` | Pickup address missing | Form-level `BrandedFeedbackMessage` (`step1-error`) under the buttons; each empty address field `.fb-field-invalid`. |
| `01d`, `01f` | Variable-duration conflict; form load failure | Title + body in one branded box (`01d`: `step1-submit-error`; `01f`: `step1-form-error`). |
| `01g` | Service unavailable | Branded error (`service-unavailable`), not a state card: the service cannot be booked, so it is a failure the visitor must act on. |
| `02c`, `02f` | Availability / slot fetch fails | Load failure: the branded error **replaces the content that failed to load**, with a "Tentar novamente" retry (`onRetry`). Not under the buttons. |
| `02d` | Fully booked | Branded error (`fully-booked-message`): no new variant; same id and `role`. |
| `02e` | Slot conflict at submit | Branded error `step2-error`, under the nav buttons. |
| `03b` | Invalid e-mail | Field `.fb-field-invalid` + message; form-level `personal-info-error` under the buttons. |
| `04c` | Submission failed | Branded error `confirmation-error` under the buttons. |
| `05d`, `05e` | Resource picker load / invalid selection | Branded error (`picker-load-error`, `picker-reselect-error`); the load error retries. |
| `09b`, `10b` | Bundle / leg no longer available | Branded error `step2-error` (the same id as `02e`, rendered by `AvailabilityStep`). |
| `12b`, `12c` | Duration invalid / total not computed | Branded error (`duration-error`, `duration-quote-error`). |
| `13b`, `13c` | Intake answers | Field messages `.fb-field-msg` (`intake-field-error-*`, `intake-consent-error`); summary `intake-error-summary` under the buttons. |

Destination pages (`04`, `04e`–`04i`, the saved/success views) are page content and are unchanged. **Not drawn separately:** the out-of-range notice (`AvailabilityCalendar`, `calendar-out-of-range-message`) is the same branded error as `02d`; `AvailabilityCarousel`'s `variant="dashboard"` (used by the staff New-booking flow) renders the SaaS `FeedbackMessage`, drawn in `manager/prototypes/feedback-pane/`.


## TD72 — several requirements of the same type (built — TD72-S06)

Screens `05i`, `05j`, `05k`, `04k`, `04l` (tenant "Lume Studio", service "Ensaio Fotográfico") draw the picker, the review and the success box of a service with two requirements of the same type, each with a tenant-entered label. Built by TD72-S06 for one-off bookings (guest, customer, staff); the recurring flows were built in TD72 Story 7.

| Screen | Real component (today) | Pattern source | What is new |
|---|---|---|---|
| `05i` | `ResourcePicker.tsx` | `05f` | One fieldset per requirement; legend = label, type caption above it; unique radio group per requirement; a 4-section unit uses the multi heading/hint (`headingMulti`, `pickHintMulti`) |
| `05j` | `ResourcePicker.tsx` | `05i` | A resource held by a sibling section of the same picker unit (flat service or one leg) stays selectable with the hint "Já escolhida em <rótulo>" (not disabled: a pool as big as the section count would make a swap impossible); choosing it moves it and the section it left shows the `05k` message |
| `05k` | `ResourcePicker.tsx` + `ResourcePickerStep.tsx` | `05j`, step box from `05e` | Step box kept; section message (no role, `aria-describedby` from the fieldset) only on a section with no valid pick; the backend 422 carries no requirement id, so the web marks only what it can derive |
| `04k` | `BookingSubmittedDetails.tsx` | `04f` (re-drawn from the code) | Resource line = "<Tipo> · <rótulo>: <recurso>"; an unlabelled requirement keeps "<Tipo>: <recurso>" |
| `04l` | `ConfirmationStep.tsx` + `BasketLines.tsx` (`OwnPicks`) | `04` | Own-pick line = "<rótulo>: com <recurso> (sua escolha)", because "com Kit Softbox" alone cannot tell two equipment requirements apart. `04e` needs no variant: it is the intake path and lists no resources |

Heading rule: `describePickerUnit` uses the single-type wording ("Escolha o equipamento") only when the unit has exactly ONE requirement; two same-type sections therefore fall in the multi wording ("Faça suas escolhas" / "Escolha uma opção em cada seção para continuar."), which reads correctly.

**Where the prototypes differ from the built code (found while drawing these; the old files are untouched):**
- `05e`/`05f` draw a visible native radio and a visually hidden legend (`05e`); the code hides the radio (`sr-only`, the primary border marks the choice) and always shows the legend.
- `05f`/`05g` colour avatars per option (violet, grey for non-staff); the code paints every avatar `--ba-primary`.
- `04f`/`04h` draw the success box as a flex-row card with a "Passo n de n" indicator; the code is a bordered `<section>` with an `<h3>`, the name in bold, the price/duration line in the primary colour, "Rótulo: nome" lines and a "Total: …" line, and the success view has no step indicator.
- `04f` writes the date as "seg, 18 de agosto de 2026" (and 18 Aug 2026 is a Tuesday); `formatCalendarDateLong` gives "Terça-feira, 18 de agosto" (no year, capitalised).
- `04`/`04e` draw one `<ul>` of services and "Total: R$ — 30 min"; the code renders `BasketLines` (name + price/duration per row, own picks beneath) and "Total: R$ · 30 min"; `formatDuration` yields "1h", "1h 30min", "45 min" — not "60 min".

## Branded field edge (TD51-S06)

Every branded input, textarea and select draws its border from `--ba-field-border` (`shared/tokens.css`), not from the faint `--ba-secondary`. The token is derived in `applyBranding()`: the first of 21 steps from the page colour towards the text colour that reaches 3:1 against both the page and the secondary colour (WCAG 1.4.11), so the edge is visible on any tenant palette. Screens opt in with `<body class="branded-fields">`; the phone-prefix spans use the token directly. Fill, radius and text colours are unchanged, the invalid state keeps the fixed red outline, and the focus ring still wins. The lead-form fields and the availability-alert page (`16*`) keep their own look (out of scope).
