# Use Cases - Ikaro

> **When to load:** implementing, testing or reviewing a use case (UC-NNN): its actors, main flow, alternative flows and behavior, grouped by area (booking, schedule, resources, services, auth, loyalty, chatbot, lead form, platform, billing); read the one UC section you need, not the whole file. Algorithms spanning several UCs are in `docs/BUSINESS_LOGIC_REFERENCE.md`, endpoints in `docs/API_CONTRACTS.md`.
> **Tags:** product, backend

Use cases represent the business operations (user actions) that the system must support. Each use case describes the sequence of steps to achieve a business goal.

## Multi-Tenancy Note

All use cases operate within a **tenant scope**. When a user (staff or customer) interacts with the system, they are always scoped to their assigned tenant. A single Google account can belong to several tenants (customers and staff are both multi-tenant — one row per tenant; see UC-021 to UC-023), but each session is scoped to exactly one tenant, and all the user's actions (viewing bookings, managing services, etc.) are isolated to that tenant's data.

**Example:** Staff member logs into Tenant A. They can only see/manage Tenant A's bookings, services, and staff. They cannot access Tenant B's data even if they somehow try to manipulate URLs or requests.

**"Admin" in this document** is shorthand for a dashboard user with the `STAFF` or `MANAGER` role (the role guard of each endpoint is stated in its UC; `MANAGER` is a superset). It is not a separate JWT role.

**"Operator" in this document** is the Ikaro platform operator, not a tenant user. Through `/internal/**` it has no JWT role and no `Staff` row: those endpoints sit under `/internal/**` and are guarded by `InternalApiGuard` + `PlatformAdminGuard` (the `X-Platform-Admin-Key` header, `PLATFORM_ADMIN_KEY`). For tenant billing, the operator can also be a signed-in `MANAGER` of the platform-owner tenant, using `/dashboard/platform` and `/v1/billing/operator/**` (`PlatformOwnerGuard`; UC-111, UC-112, UC-147, UC-149). "Visitor" (UC-109) is a `GUEST` or `CUSTOMER` viewing a public page.

---

## Format

Each use case follows this structure:

```
UC-XXX: [Use Case Name]
- Actor: [Who performs this action?]
- Preconditions: [What must be true before?]
- Trigger: [What initiates this use case?]
- Main Flow: [Happy path steps]
- Alternative Flows: [Exception paths]
- Postconditions: [What's true after?]
- Events Triggered: [Domain events published]
```

---

## Booking Management Use Cases

### **UC-001: Guest Requests Booking (No Authentication)**

- **Actor:** Guest (unauthenticated user)
- **Tenant Scope:** Specific company/tenant
- **Preconditions:** Guest is on tenant's hotsite or booking page (e.g., <ikaro-domain>/tenant1). System has available time slots. Guest is requesting for a specific tenant.
- **Trigger:** Guest clicks "Request Booking"
- **Main Flow:**
  1. System identifies tenant from URL path (e.g., /tenant1).
  2. Guest enters: name, email, phone, and optionally a general address (`contactAddress`).
  3. Guest selects **one or more services** from that tenant's catalog (e.g. "Basic Wash" + "Wax", or "Basic Wash" twice for two cars). Each selection adds a line to the booking.
  4. As the guest adds / removes services, the booking summary updates live:
     - **Total price** = SUM of each selected service's current price.
     - **Total duration** = SUM of each selected service's duration.
     - If any selected service has `requiresPickupAddress = true`, the form reveals a **pickup address field**.
  5. System displays calendar with available slots, filtered by **total duration**.
  6. Guest selects preferred date/time.
  7. **If pickup address field is visible:** Guest fills in the address (street, number, complement, neighborhood, city, state, CEP). Required — cannot submit without it.
  8. Guest optionally uploads one or more car photos (JPEG/PNG/WebP).
  9. System validates: email format, phone format, slot availability, ≥ 1 service selected, file sizes, and — if any pickup service selected — pickup address is present and CEP is 8 digits.
  10. Guest clicks "Submit".
  11. System creates the `Booking` aggregate with status = PENDING (`APPROVED` when every selected service resolves to `AUTO_CONFIRM`: UC-055; the tenant default is `booking.autoApproveEnabled`) and one `BookingLine` per selected service. Each line snapshots `priceAtBooking`, `durationMinsAtBooking`, `pointsValueAtBooking`, and `requiresPickupAddressAtBooking`. `Booking.contactAddress` stored if provided. `Booking.pickupAddress` is set if any pickup service was selected. Photos stored. All rows scoped to tenant.
  12. System publishes `BookingRequested` event (includes `pickupAddress` when applicable); a booking born `APPROVED` under UC-055's auto-confirm publishes `BookingApproved` instead.
  13. Guest sees confirmation: "Your request is pending. You'll hear from us soon." (when the booking is born `APPROVED` under auto-confirm, UC-055, the guest sees "Agendamento confirmado!" / "Seu horário já está reservado." instead, and the details box is titled "Detalhes do seu agendamento")

- **Alternative Flows:**
  - **A1: Invalid email** → System shows error, guest corrects.
  - **A2: No service selected** → "Submit" disabled until ≥ 1 service is in the basket.
  - **A3: No available slots for the selected duration** → System shows "No slot of [N] minutes is available on that day; pick another day or remove a service".
  - **A4: Photo upload fails** → System allows submission without photos (optional).
  - **A5: Multiple photos** → Guest can add/remove photos before submitting.
  - **A6: Wrong tenant URL** → Guest sees only that tenant's services/calendar.
  - **A7: Pickup service selected but address missing** → System blocks submission: "Endereço de coleta obrigatório para o serviço selecionado."
  - **A8: Guest removes pickup service from basket** → Address field hides; previously entered address is discarded.
  - **A9: The chosen start is outside the booking window (M23-S33)** — a start in the past → `422 BOOKING_SCHEDULED_IN_PAST`; inside the minimum notice → `422 BOOKING_TOO_SOON`; after the last bookable day → `422 BOOKING_TOO_FAR_AHEAD`. The window is the tenant's `minBookingAdvanceHours` / `maxBookingAdvanceDays`, tightened by each selected service's own overrides (the strictest across the basket applies), and the last bookable day is `today + maxBookingAdvanceDays − 1` in the tenant timezone. The booking page never offers such a date or slot, so this only answers a direct API call or a stale page. UC-002 follows the same rule.
  - **A10: The chosen start is not one the business is open for (TD50)** → `409 BOOKING_SLOT_CLOSED` when the day is closed (a weekday the business does not work, a full-day closure, or a partial or resource closure over the booking), or `409 BOOKING_OUTSIDE_BUSINESS_HOURS` when the day is open but the booking starts before opening or ends after closing. The booking is the whole span the slot occupies (the service duration plus its trailing buffer and each resource's turnover), so a slot whose buffer runs past closing is refused as the availability read would refuse it. The rule is the availability read's own: the tenant hours, each resource's own hours, full and partial closures (tenant-wide and resource-scoped) and schedule openings; for an automatic resource choice a resource-scoped closure refuses a booking only when no other open resource can serve it, while a resource the customer chose is never swapped: a closure on it refuses the booking. The booking page never offers such a slot, so this only answers a direct API call, a page left open while a closure is created, or another client. Staff and managers are not exempt (UC-108 A8). Existing bookings are never re-checked when a closure is added later. UC-002 and UC-108 follow the same rule.

- **Postconditions:** Booking exists in PENDING (or `APPROVED` under UC-055's auto-confirm rule, raising `BookingApproved` only) with ≥ 1 lines (and `pickupAddress` if applicable), scoped to tenant. On the `PENDING` path the admin is notified; a booking born `APPROVED` raises no `BookingRequested`, so no manager e-mail goes out. Guest receives confirmation email listing services, total price, and pickup address if relevant.
- **Events Triggered:** `BookingRequested` (envelope: `tenantId`; `data.lines[]` ≥ 1; `data.pickupAddress` if applicable); when born `APPROVED` under auto-confirm, `BookingApproved` instead, with `approvedBy: null` and no `BookingRequested`).

---

### **UC-002: Authenticated Customer Requests Booking**

- **Actor:** Customer (logged in via Google OAuth)
- **Preconditions:** Customer is authenticated and has a phone number set on their profile (`Customer.phone ≠ null`). System has available slots.
- **Trigger:** Customer clicks "Request Booking"
- **Endpoint:** `POST /bookings/authenticated` (JWT `role: CUSTOMER` required)
- **Main Flow:**
  1. Customer selects **one or more services** from the tenant's catalog. Same multi-line model as UC-001 main flow steps 3–4. Guest fields (`contactEmail`, `contactName`, `contactPhone`, `contactAddress`) are **not shown on the UI form** — they are sourced from the Customer record by the backend.
  2. If any selected service has `requiresPickupAddress = true`, the form reveals the **pickup address field**, pre-filled with `Customer.defaultAddress` (if set). Customer can edit it for this booking.
  3. System displays calendar with available slots filtered by total duration.
  4. Customer selects preferred date/time.
  5. Customer optionally uploads car photos.
  6. Customer clicks "Submit". The UI sends only `serviceIds`, `scheduledAt`, `pickupAddress?`, and `beforeServicePhotoUrls?`.
  7. Backend validates slot (same rules as UC-001). Reads `contactEmail`, `contactName`, `contactPhone` from the Customer record (identified by JWT `sub`). Uses `Customer.defaultAddress` as `contactAddress`. If `pickupAddress` is absent from the request, falls back to `Customer.defaultAddress`; if that is also null and a service requires pickup, returns `400 BOOKING_PICKUP_ADDRESS_REQUIRED`.
  8. System creates `Booking` with `status = PENDING` (`APPROVED` when every selected service resolves to `AUTO_CONFIRM`: UC-055), `type = CUSTOMER`, `customerId` linked. `contactEmail`, `contactName`, `contactPhone` set from Customer record. `Booking.contactAddress` set from `Customer.defaultAddress` (may be null). `Booking.pickupAddress` set from the resolved pickup address (request body takes precedence over profile default).
  9. System publishes `BookingRequested` event (envelope `tenantId`; `data.lines[]` ≥ 1; `data.pickupAddress` if applicable); a booking born `APPROVED` under auto-confirm publishes `BookingApproved` instead.
  10. System displays: "Solicitação enviada. Veja seus agendamentos no seu perfil." (when the booking is born `APPROVED` under auto-confirm, UC-055, the success screen reads "Agendamento confirmado!" / "Seu horário já está reservado." instead, and the details box is titled "Detalhes do seu agendamento")
  11. System shows the customer's current active-points total (e.g., "47 pontos ativos"). **Not enforced today:** the public booking flow reads no loyalty balance and shows none (`apps/web/features/booking/components/public/`).

- **Alternative Flows:**
  - Same A1–A8 as UC-001 (invalid services, slot unavailable, invalid pickup address, etc.).
  - **A9: Customer has no defaultAddress and selects pickup service** → pickup address field shown empty; customer must fill it in manually.
  - **A10: Customer views past bookings** → System shows COMPLETED / CANCELLED history with each booking's line list and pickup address if applicable.
  - **A11: Customer has no phone set on their profile** → System returns `422 BOOKING_CUSTOMER_PHONE_NOT_SET`. UI prompts the customer to update their profile (`PATCH /customers/me`) before booking. In practice this is handled proactively by the post-login flow (UC-021 A3); this 422 is a defensive backend check.
  - **A12: The chosen start is not one the business is open for (TD50)** → same `409 BOOKING_SLOT_CLOSED` / `409 BOOKING_OUTSIDE_BUSINESS_HOURS` as UC-001 A10.

- **Postconditions:** Booking created with ≥ 1 lines (and `pickupAddress` if applicable), linked to customer. `type = CUSTOMER`. No loyalty effect yet.
- **Events Triggered:** `BookingRequested` (when born `APPROVED` under auto-confirm, `BookingApproved` instead, with `approvedBy: null` and no `BookingRequested`)

---

### **UC-003: Admin Approves Booking**

- **Actor:** STAFF | MANAGER
- **Preconditions:** Booking in PENDING or INFO_REQUESTED state. Admin is authenticated. Admin has access to dashboard.
- **Trigger:** Admin clicks "Approve" on a pending booking
- **Endpoint:** `PATCH /v1/bookings/:id/approve` (STAFF | MANAGER)
- **Main Flow:**
  1. Admin opens the booking request. The dashboard shows:
     - Customer name, email, phone (or guest contact details).
     - **The full line list**: each service with its `priceAtBooking`, `durationMinsAtBooking`, `pointsValueAtBooking`.
     - **Booking totals**: `totalPrice`, `totalDurationMins`.
     - Preferred date/time (start of slot).
     - **The customer's current active-points balance** (so the admin can see at a glance whether to offer a courtesy / gift — gifts are still admin-driven, not in the system).
     - Car photos (if any).
  2. Admin reviews all information.
  3. Admin clicks "Approve".
  4. System re-checks that the slot `[scheduledAt, scheduledAt + totalDurationMins)` is still free.
  5. System transitions booking: `PENDING | INFO_REQUESTED` → `APPROVED`. The line collection is now frozen.
  6. System records `approvedAt`, `approvedBy`.
  7. System publishes `BookingApproved` (event carries `lineSummary[]` and `totalPrice`).
  8. Admin sees success: "Booking approved".

- **Alternative Flows:**
  - **A1: Slot no longer available** → System shows error and suggests adjacent free slots that also fit `totalDurationMins`.
  - **A1c: The booking's time is not one the business is open for (TD50)** → `409 BOOKING_SLOT_CLOSED` (a weekday the business does not work, a full-day, partial or resource closure over the booking) or `409 BOOKING_OUTSIDE_BUSINESS_HOURS` (open day, starting before opening or ending after closing), by the same rule as UC-001 A10. The approval is judged at the time it commits: the new `scheduledAt` when the request overrides it, otherwise the booking's own time, so a request made before a closure cannot be approved into it (a direct staff booking, UC-108, could not be made there either). Staff and managers are not exempt. Nothing is committed and the booking stays `PENDING`/`INFO_REQUESTED`; staff approve with an open `scheduledAt` or reject it. An already-`APPROVED` booking is never re-checked when a closure is added later.
  - **A1b: The request's approval deadline has passed (TD51)** → On a resource-scoped `MANUAL_APPROVAL` booking the hold (the longest `Service.bookingPolicy.manualHoldMinutes` among the booking's services, never below 30 minutes — a floor — counted from the request; UC-055) has run out → `409 BOOKING_APPROVAL_HOLD_EXPIRED`, nothing is committed. The approval refusal applies to `PENDING` and `INFO_REQUESTED` alike, even when the expiry job has not run yet. The job itself expires only a `PENDING` booking (`ExpireBookingHoldsJob.isStillExpired`, `apps/backend/src/contexts/booking/application/jobs/expire-booking-holds.job.ts`): an `INFO_REQUESTED` booking is waiting on the customer and keeps its hold (UC-005 A4), so it stays until staff decide or someone cancels it. An expired `PENDING` booking is cancelled by the system on the job's next run (`ExpireBookingHoldsJob`: slot released, the customer sent the "expired unanswered" email, managers none, as UC-070 A5 does for a recurring schedule; `docs/BUSINESS_LOGIC_REFERENCE.md` § `resource_occupancy.lock_state` lifecycle). Reject and cancel are still available until then.
  - **A2: Admin adds internal notes** → System stores notes on the booking (optional).
  - **A3: Admin spots an issue with the line list** → For MVP, admin asks the customer to cancel and re-book (no "edit lines on approval" UC yet).

- **Postconditions:** Booking is APPROVED. Customer receives confirmation email listing every service in the booking plus total price. Calendar slot reserved.
- **Events Triggered:** `BookingApproved`

---

### **UC-004: Admin Rejects Booking**

- **Actor:** STAFF | MANAGER
- **Preconditions:** Booking in PENDING or INFO_REQUESTED state
- **Trigger:** Admin clicks "Reject"
- **Endpoint:** `PATCH /v1/bookings/:id/reject` (STAFF | MANAGER)
- **Main Flow:**
  1. Admin selects booking
  2. Admin clicks "Reject"
  3. Admin enters reason (e.g., "Service unavailable", "Schedule full") — required, minimum 10 characters
  4. Admin clicks "Submit"
  5. System transitions booking: `PENDING | INFO_REQUESTED` → REJECTED
  6. System records rejectionReason and rejectedBy
  7. System publishes `BookingRejected` event
  8. Admin sees confirmation

- **Alternative Flows:**
  - **A1: Reason too short** → System rejects with `400` — reason is required and must be at least 10 characters.

- **Postconditions:** Booking is REJECTED. Guest/customer receives email explaining reason.
- **Events Triggered:** `BookingRejected`

---

### **UC-005: Admin Requests More Information**

- **Actor:** STAFF | MANAGER (Main Flow); CUSTOMER | GUEST (Alternative Flow A2 — info submission)
- **Preconditions:** Booking in PENDING state
- **Trigger:** Admin clicks "Request More Info"
- **Endpoint (main flow):** `PATCH /v1/bookings/:id/request-info` (STAFF | MANAGER)
- **Endpoint (A2 — authenticated customer):** `PATCH /v1/bookings/:id/submit-info` (CUSTOMER)
- **Endpoint (A2 — guest):** `PATCH /v1/bookings/:id/submit-info/guest` (guest token)
- **Main Flow:**
  1. Admin selects pending booking
  2. Admin clicks "Request More Info"
  3. Admin enters message (e.g., "Please provide car photos")
  4. Admin clicks "Submit"
  5. System transitions booking: PENDING → INFO_REQUESTED
  6. System records `infoRequestedAt`, `infoRequestedBy`, `infoRequestMessage` (required, minimum 20 characters, no maximum)
  7. System publishes `BookingInfoRequested` event
  8. Admin sees confirmation

- **Alternative Flows:**
  - **A1: Booking not in PENDING** → System rejects ("can only request info on PENDING bookings"). INFO_REQUESTED → second request requires a separate UC if ever needed.
  - **A2: Customer / guest submits requested info** (this is the inverse flow that returns the booking to PENDING):
    1. Customer / guest opens the link in the info-request email (or, if authenticated, opens the booking in "My Bookings")
    2. Customer / guest provides the requested data (photos, notes, corrections)
    3. System validates input
    4. System transitions booking: INFO_REQUESTED → PENDING
    5. System records `infoSubmittedAt`, `infoResponseMessage`
    6. System publishes `BookingInfoSubmitted` event → Notification re-notifies admin: "[name] replied with the requested info"
    7. Customer / guest sees confirmation: "Thanks — we'll review and confirm shortly."
  - **A3: Admin acts on the info offline (no return to PENDING needed)** → Admin can directly APPROVE / REJECT / CANCEL from INFO_REQUESTED (UC-003 / UC-004 / UC-008 are valid transitions out of INFO_REQUESTED).
  - **A4: The approval hold and the information request (TD51)** → An `INFO_REQUESTED` booking is never expired: it is waiting on the customer, not on staff, and keeps its resources held (a customer who never answers keeps them blocked until staff decide). When the customer or guest answers (A2), the hold on a resource-scoped manual-approval booking restarts for a full `manualHoldMinutes`, so staff get a fresh window instead of finding the request already expired.

- **Postconditions:** Booking is in INFO_REQUESTED (after main flow) or PENDING (after A2). Guest/customer was notified; if A2 ran, admin was re-notified.
- **Events Triggered:** `BookingInfoRequested` (main flow), `BookingInfoSubmitted` (alt flow A2)

---

### **UC-006: Customer Views and Manages Bookings**

- **Actor:** Authenticated Customer
- **Preconditions:** Customer is logged in
- **Trigger:** Customer clicks "My Bookings" or "Booking History"
- **Endpoint (list):** `GET /v1/bookings` (CUSTOMER | STAFF | MANAGER — filtered to the customer's own bookings when role = CUSTOMER)
- **Endpoint (detail):** `GET /v1/bookings/:id` (CUSTOMER | STAFF | MANAGER — ownership enforced for CUSTOMER)
- **Main Flow:**
  1. System displays customer's bookings in sections (`apps/web/features/customer/booking-sections.ts`'s `splitBookingSections()` is the single source of truth for this grouping — reused by the home dashboard, the list, and each row):
     - **Upcoming:** APPROVED bookings with date ≥ today
     - **Pending:** PENDING or INFO_REQUESTED bookings awaiting admin action
     - **Past:** COMPLETED, CANCELLED, REJECTED, or NO_SHOW bookings (`HISTORY_STATUSES` in `booking-sections.ts`)
  2. Each booking shows: the list of services in the booking, date, time, status, total price, total duration.
  3. For APPROVED upcoming bookings: customer can see "Cancel" button.
  4. For PENDING / INFO_REQUESTED bookings: customer can see "Cancel Request" button.
  5. Clicking a booking shows the full detail including every line (service name, line price, line duration) and any photos.
  6. Customer can view loyalty summary (full breakdown lives in UC-016):
     - Total active points (across all services)
     - "Agendamentos" stat = count of APPROVED + COMPLETED bookings (there is no lifetime-wash counter in the system — this was a deliberate M13 substitution for an earlier "total washes (lifetime)" concept that was never implemented)

- **Alternative Flows:**
  - **A1: No bookings** → System shows "You haven't booked yet"
  - **A2: Cancellation not eligible** → Cancel button hidden with note: "Cancellation available up to `<effective cancellation window>` hours before your appointment" (the booking's effective window: the service override or the tenant `cancellationWindowHours`, largest across the lines — UC-007) (shown once `now >= cancellableUntil`, i.e. when the booking is no longer cancellable; the exact cutoff instant already counts as past the window — UC-007)

- **Postconditions:** Customer sees booking history and loyalty status
- **Events Triggered:** None (read operation)

---

### **UC-007: Customer Cancels Booking**

- **Actor:** Authenticated Customer
- **Preconditions:** Booking belongs to the customer and is in APPROVED, PENDING, or INFO_REQUESTED state.
  - For APPROVED bookings: `now() < scheduledAt − window` (strict — exactly at the cutoff instant the booking is no longer cancellable; `Booking.isEligibleForCancellation`, `canCancelBooking` in `booking-sections.ts`). The window is the booking's **effective cancellation window**: per line, the service's `cancellationWindowHoursOverride` when set, otherwise `tenants.settings.booking.cancellationWindowHours`; the booking takes the **largest** across its lines (an inheriting line counts at the tenant window, a line whose service cannot be found likewise). It is read live from the current service and tenant values, so a change also affects existing bookings; a window of `0` (override or tenant) does not disable cancellation (it stays allowed until the start). The same value feeds `cancellableUntil` in the booking list and detail, so the button and the server check agree.
  - For PENDING / INFO_REQUESTED bookings: no time restriction — customer may cancel a pending request at any time.
- **Trigger:** Customer clicks "Cancel Booking" (APPROVED) or "Cancel Request" (PENDING / INFO_REQUESTED)
- **Endpoint:** `PATCH /v1/bookings/:id/cancel` (CUSTOMER | STAFF | MANAGER — BFF dispatches to `/cancel-customer` for CUSTOMER, `/cancel-admin` for staff)
- **Main Flow:**
  1. If booking is APPROVED: System validates that `now() < scheduledAt − effective cancellation window` (the service override or tenant `cancellationWindowHours`, largest across the lines; strict: at the exact cutoff instant the cancellation is refused). If not, returns error (A1).
  2. If booking is PENDING or INFO_REQUESTED: no time validation needed — proceed directly.
  3. Customer sees confirmation: "Cancelar este agendamento?"
  4. Customer clicks "Confirmar"
  5. System transitions booking: `APPROVED | PENDING | INFO_REQUESTED → CANCELLED`
  6. System records `cancelledBy` (customer id), `cancelledAt`, `cancellationReason` (optional)
  7. System publishes `BookingCancelled` event
  8. System shows success: "Agendamento cancelado."

- **Alternative Flows:**
  - **A1: Inside cancellation window (APPROVED bookings only)** → System shows error: "Cancelamentos devem ser feitos com pelo menos `<effective cancellation window>` horas de antecedência." (the booking's effective window: the service override or the tenant `cancellationWindowHours`, largest across the lines)
  - **A2: Booking is COMPLETED, REJECTED, CANCELLED, or NO_SHOW** → System shows error: "Este agendamento não pode ser cancelado."

- **Postconditions:** Booking is CANCELLED. Customer receives cancellation confirmation email. Admin notified.
- **Events Triggered:** `BookingCancelled`

---

### **UC-008: Admin Cancels or Reschedules Booking**

- **Actor:** STAFF | MANAGER ("Admin" in the title and steps below means one of these two roles — there is no `ADMIN` JWT role)
- **Preconditions:** Cancel: booking is APPROVED, PENDING, or INFO_REQUESTED. Reschedule (A1): booking is APPROVED only.
- **Trigger:** Admin clicks "Cancel" or "Reschedule" in dashboard
- **Endpoint (cancel):** `PATCH /v1/bookings/:id/cancel` — this UC's admin path, but the guard is actually `@Roles('CUSTOMER', 'MANAGER', 'STAFF')` on the same shared endpoint (BFF dispatches to backend `/cancel-admin` for STAFF/MANAGER, `/cancel-customer` for CUSTOMER — see UC-007 for the customer-facing half of this same route)
- **Endpoint (reschedule — A1):** `PATCH /v1/bookings/:id/reschedule` — this UC's admin path, but the guard is actually `@Roles('CUSTOMER', 'MANAGER', 'STAFF')` on the same shared endpoint (BFF dispatches to backend `/reschedule-admin` for STAFF/MANAGER, `/reschedule-customer` for CUSTOMER — see UC-069 for the customer path)
- **Main Flow:**
  1. Admin selects booking
  2. Admin clicks "Cancel Booking"
  3. Admin optionally enters a reason (e.g., "Emergency closure", "Staff unavailable")
  4. Admin clicks "Confirm"
  5. System transitions: APPROVED/PENDING/INFO_REQUESTED → CANCELLED (`Booking.cancel`)
  6. System records cancelledBy (staff UUID) and reason
  7. System publishes `BookingCancelled` event (with isBusiness = true)
  8. Admin sees success confirmation

- **Alternative Flows:**
   - **A1: Admin reschedules instead of cancelling (MVP — Simple Approach):**
     1. Admin selects booking and clicks "Reschedule"
     2. Admin selects new date/time from calendar
     3. System validates the new slot is available (same duration check as original booking)
     4. System updates `scheduledAt` to the new date/time
     5. Admin may optionally enter a note explaining the reschedule (stored as freeform `adminNotes` — not auto-generated)
     6. System transitions booking: APPROVED → APPROVED (stays approved, time updated, no status change)
     7. System sends customer email: "Your booking has been rescheduled to [new date/time]"
     8. Admin sees success: "Booking rescheduled"
   - **A2: New slot unavailable** → System shows error and suggests available alternatives

- **Postconditions:** Booking cancelled (status CANCELLED) or rescheduled (status APPROVED with updated time). Customer receives notification email in both cases.
- **Events Triggered:** `BookingCancelled` (cancel flow), `BookingRescheduled` (reschedule flow — carries new and previous slot; Notification Context sends the customer email)
---

### **UC-009: Admin Marks Booking Complete**

- **Actor:** STAFF | MANAGER (after completing wash)
- **Preconditions:** Booking is APPROVED. Scheduled time has passed (or is current). **Not enforced today:** `Booking.complete()` checks only `status === APPROVED` (`booking.aggregate.ts`), so an `APPROVED` booking can be completed before its slot.
- **Trigger:** Admin/Staff clicks "Mark Complete" or "Wash Done" in the dashboard
- **Endpoint:** `PATCH /v1/bookings/:id/complete` (STAFF | MANAGER)
- **Main Flow:**
  1. Staff/Admin opens the booking. The dashboard shows the full line list (all services that were performed), with each line's quoted `priceAtBooking`.
  2. Staff/Admin clicks "Mark as Completed".
  3. Staff/Admin may add notes (e.g., "Extra shine applied").
  4. Staff/Admin optionally adjusts the **actual price charged** per line. Each line shows the quoted price as a pre-filled default — staff only changes it when discounting or waiving:
     ```
     Basic Wash    — quoted R$ 100,00 · charged [R$ 80,00] ← staff edited
     Pickup        — quoted R$  20,00 · charged [R$  0,00] ← staff waived (zero)
     ```
     Lines left unchanged keep their `priceAtBooking` as `actualPriceCharged`.
  5. Staff/Admin optionally uploads one or more after-service photos (JPEG/PNG/WebP).
  6. Staff/Admin clicks "Confirm".
  7. System transitions booking: `APPROVED → COMPLETED` (all lines complete together — no partial completion in MVP).
  8. System records `completedBy`, `completedAt`, `afterServicePhotoUrls`, `adminNotes`.
  9. For each line: system sets `actualPriceCharged` (staff-entered value, or `priceAtBooking` if unchanged). System caches `totalActualPrice = SUM(lines.actualPriceCharged) − discountByPoints.amountDeducted` (the points discount of A6; without a discount it is exactly the gross line sum). `totalActualPrice` is `null` until the booking is `COMPLETED`, and each line's `actualPriceCharged` stays gross — the discount is never spread across lines (`Booking.applyActualPrices`).
  10. System publishes `BookingCompleted` event with the full line list (including `actualPriceCharged` per line and `totalActualPrice`, net of any points discount).
  11. If `customerId != null`: Loyalty Context inserts one `LoyaltyEntry` per line using `pointsValueAtBooking` — **loyalty points are not affected by the actual price charged**. Points are earned only while the tenant is operational and entitled to `LOYALTY`: a suspended or unentitled tenant earns nothing for this booking, while a discount already spent (A6) is still settled; the access read fails open (`docs/BUSINESS_LOGIC_REFERENCE.md` § Loyalty — Completing a booking: earn and settle, UC-121).
  12. System shows success, displaying a summary (the `PATCH` response itself is only the flat `{ bookingId, status, completedAt, totalActualPrice }`; it does not return the per-line figures):
      ```
      Serviço concluído!
      Basic Wash:  R$ 100,00 → cobrado R$ 80,00
      Pickup:      R$  20,00 → cobrado R$  0,00
      Total cobrado: R$ 80,00  (cotado: R$ 120,00)
      ```

- **Alternative Flows:**
  - **A1: No-show** → Staff or manager records the customer as a no-show instead of completing the booking — see UC-074 (`APPROVED → NO_SHOW`, only after the appointment's end time).
  - **A2: Multiple photos** → Staff can add/remove photos before confirming.
  - **A3: Photo upload fails** → System allows completion without photos (optional).
  - **A4: Guest booking** → Booking is marked COMPLETED but no `LoyaltyEntry` is created (no `customerId`). The guest receives no email at completion: the Notification Context has no consumer of `BookingCompleted` (`docs/DOMAIN_EVENTS.md`), and the only completion-time email, `ServicePointsEarned`, needs a `customerId`. A "thanks"/summary email with the actual amounts is **not implemented** for guests or customers.
  - **A5: All lines charged at full price** → Staff leaves all fields unchanged. `actualPriceCharged = priceAtBooking` for every line. `totalActualPrice` = the gross line sum (= `totalPrice`, since no discount was applied).
  - **A6: Customer has loyalty points and `tenants.settings.loyalty.pointsPerCurrencyUnit > 0`** → Staff applies a points-based discount during completion:
    1. System shows a loyalty strip: customer's active balance + currency equivalent (e.g. "João tem 350 pontos = R$ 35,00", based on `pointsPerCurrencyUnit = 10`).
    2. Staff enters how many points to use, or clicks "Usar todos". Points capped at `min(currentPoints, totalActualPrice × pointsPerCurrencyUnit)` so the discount never exceeds the booking total. **Not enforced today:** the balance cap is applied by the web only; `CompleteBookingUseCase.validateDiscount()` does not compare `pointsUsed` with the balance.
    3. System shows live discount: "Desconto (200 pts): − R$ 20,00 · Total a cobrar: R$ 40,00".
    4. Staff clicks "Confirmar conclusão". System calls a single `PATCH /bookings/:id/complete` (body includes `discountByPoints: { pointsUsed, amountDeducted }`) — the booking is saved as COMPLETED with the discount already applied to `totalActualPrice`; no second HTTP call is made by the client.
    5. The `BookingCompleted` event (carrying `discountByPoints`) triggers the Loyalty Context asynchronously: the customer's balance is decremented and a `LoyaltyRedemption` is recorded, linked to the booking. If the balance no longer covers the discount when the event is processed (for example the expiry sweep ran after the screen loaded it), the redemption records the points that were available, the earn is still recorded and the difference is logged; the customer keeps the discount.
    6. The `PATCH` response is the flat `{ bookingId, status, completedAt, totalActualPrice }` (`totalActualPrice` already net of the discount); it carries no per-line charges or discount row.
    - Only shown when `customerId != null` AND `pointsPerCurrencyUnit > 0`. Not available for guest bookings (A4).
    - `amountDeducted` exceeding the booking's actual total → `422 Unprocessable` — discount cannot exceed the amount charged.

- **Postconditions:** Booking is COMPLETED. `actualPriceCharged` set on every line; `totalActualPrice` cached on the booking. For authenticated customers: N new `LoyaltyEntry` rows (N = number of lines, points based on `pointsValueAtBooking` regardless of price). When A6 applies: customer's loyalty balance decremented and a `LoyaltyRedemption` recorded, linked to the booking. For a signed-in customer, the Notification Context sends only the points-earned email (`ServicePointsEarned`, `service-points-earned.handler.ts`); a quoted-versus-actual summary email on completion is not implemented, and a guest receives nothing.
- **Events Triggered:** `BookingCompleted` (once), `ServicePointsEarned` (once per booking, carrying every line's points; only when `customerId != null` and the tenant may earn points, see step 11).

---

## Schedule Management Use Cases

### **UC-010: Staff Manages Schedule Closures and Openings**

#### **UC-010a: STAFF | MANAGER Creates a Schedule Closure (Full Day or Partial)**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `POST /v1/schedule/closures`
- **Preconditions:** Admin is authenticated. Date is not in the past.
- **Trigger:** Admin clicks "Close Schedule" in the dashboard.
- **Main Flow (Full-Day Closure):**
  1. Admin selects date to close.
  2. Admin selects closure reason: `STAFF_DAY_OFF`, `MAINTENANCE`, or `HOLIDAY`.
  3. Admin leaves start/end time empty (= full-day closure).
  4. Admin optionally enters notes.
  5. Admin confirms.
  6. System validates: date is not past; no overlapping closure exists for `(tenantId, date)`.
  7. System creates `ScheduleClosure` with `startTime = null, endTime = null`.
  8. Calendar blocks the entire day for new bookings.
  9. Admin sees confirmation: "Schedule closed for [date]."

- **Main Flow (Partial Closure):**
  1. Admin selects date and enters `startTime` and `endTime` (e.g., 10:00–12:00).
  2. Admin selects reason and optional notes.
  3. Admin confirms.
  4. System validates: date is not past; `endTime > startTime`; the time window does not overlap any existing closure on that date; no full-day closure exists for that date.
  5. System creates `ScheduleClosure` with `startTime = "10:00", endTime = "12:00"`.
  6. Only the blocked window is unavailable; bookings outside it remain possible.
  7. Admin sees confirmation: "Schedule closed [10:00–12:00] on [date]."

- **Alternative Flows:**
  - **A1: Date is in the past** → `422 Unprocessable` — "Não é possível fechar a agenda para uma data no passado."
  - **A2: Overlapping closure already exists** → `409 Conflict` — "A agenda já está fechada para esta data."
  - **A3: Full-day closure conflicts with an existing partial closure (or vice versa)** → the same `409 Conflict` as A2.
  - **A4: Bookings already approved in the closed window** → The closure is saved and the dashboard shows a count warning: "{count} agendamentos já estão dentro deste bloqueio." The bookings are left unchanged.

- **Postconditions:** `ScheduleClosure` persisted. Availability recalculated for that date.
- **Events Triggered:** None (availability is computed on read, not via events).

---

#### **UC-010b: STAFF | MANAGER Removes a Schedule Closure**

- **Actor:** STAFF | MANAGER (MANAGER only when the closure is resource-scoped, `resourceId` set)
- **Endpoint:** `DELETE /v1/schedule/closures/:id`
- **Preconditions:** Closure exists and belongs to the tenant.
- **Trigger:** Admin clicks "Remove" on a closure entry.
- **Main Flow:**
  1. System finds `ScheduleClosure` by `(id, tenantId)`.
  2. System deletes it.
  3. The previously blocked window becomes bookable again.
- **Alternative Flows:**
  - **A1: Closure not found or belongs to another tenant** → `404 Not Found`. Checked first, so a STAFF actor learns nothing about a row beyond what the `404` already told them.
  - **A2: Closure is resource-scoped (`resourceId` set) and the actor is STAFF** → `403 Forbidden` (`BOOKING_FORBIDDEN`), row unchanged. The same MANAGER-only rule UC-010e applies to creating a resource-scoped closure; a tenant-wide closure (`resourceId = null`) stays removable by STAFF and MANAGER.
- **Postconditions:** Closure deleted. Availability recalculated on next read.
- **Events Triggered:** None.

---

#### **UC-010c: STAFF | MANAGER Opens a Normally-Closed Day (Schedule Opening)**

Used when `businessHours[dayOfWeek] = null` (e.g., Sunday is always closed) but the business wants to open on a specific date (e.g., a special event on a Sunday).

- **Actor:** STAFF | MANAGER
- **Endpoint:** `POST /v1/schedule/openings`
- **Preconditions:** Admin is authenticated. The day-of-week for the selected date is closed in `businessHours`.
- **Trigger:** Admin clicks "Open Schedule" on a normally-closed day in the calendar.
- **Main Flow:**
  1. Admin selects date (must be a day-of-week that is `null` in `businessHours`).
  2. Admin enters `startTime` and `endTime` for the opening window (e.g., 09:00–14:00).
  3. Admin optionally enters notes.
  4. Admin confirms.
  5. System validates: date is not past; day-of-week is closed in `businessHours`; no `ScheduleOpening` already exists for `(tenantId, date)`; `endTime > startTime`.
  6. System creates `ScheduleOpening`.
  7. Calendar shows the date as partially available within the specified window.
  8. Admin sees confirmation: "Agenda aberta [09:00–14:00] em [date]."

- **Alternative Flows:**
  - **A1: Date is in the past** → `422 Unprocessable`.
  - **A2: Day-of-week is already open in `businessHours`** → `422 Unprocessable` — "Esse dia já está aberto nas configurações regulares. Ajuste os horários de funcionamento em vez disso."
  - **A3: Opening already exists for this date** → `409 Conflict`.

- **Postconditions:** `ScheduleOpening` persisted. That date now shows availability within the opening window.
- **Events Triggered:** None.

---

#### **UC-010d: STAFF | MANAGER Removes a Schedule Opening**

- **Actor:** STAFF | MANAGER (MANAGER only when the opening is resource-scoped, `resourceId` set)
- **Endpoint:** `DELETE /v1/schedule/openings/:id`
- **Preconditions:** Opening exists and belongs to the tenant.
- **Trigger:** Admin clicks "Remove" on an opening entry.
- **Main Flow:**
  1. System finds `ScheduleOpening` by `(id, tenantId)`.
  2. System deletes it.
  3. The date reverts to its default closed state per `businessHours`.
- **Alternative Flows:**
  - **A1: Opening not found or belongs to another tenant** → `404 Not Found`. Checked first, before the role rule in A3.
  - **A2 (M21 Cluster 1): Opening is tenant-wide (`resourceId = null`) and one or more resource-scoped openings still depend on it for the same date** → `409 Conflict` (`BOOKING_TENANT_OPENING_HAS_RESOURCE_DEPENDENTS`) — the resource-scoped openings must be removed first. Never applies when deleting a resource-scoped opening directly.
  - **A3: Opening is resource-scoped (`resourceId` set) and the actor is STAFF** → `403 Forbidden` (`BOOKING_FORBIDDEN`), row unchanged. The same MANAGER-only rule UC-010f applies to creating a resource-scoped opening; a tenant-wide opening stays removable by STAFF and MANAGER.
- **Postconditions:** Opening deleted.
- **Events Triggered:** None.

---

#### **UC-010e: MANAGER Creates a Resource-Scoped Schedule Closure**

> Extends UC-010a's exact mechanism with an optional `resourceId` — see the `Resource` aggregate (Resource Management Use Cases, below). Introduced alongside `Resource` (M21 — Multi-Vertical Scheduling, Cluster 1/Foundation). Leaving `resourceId` unset behaves identically to UC-010a (tenant-wide) and stays open to STAFF|MANAGER; setting `resourceId` is deliberately **MANAGER-only** — the same restriction the discovery applies to every Resource Management use case below (dev-notes.md's own review call, no existing precedent to derive it from).

- **Actor:** MANAGER (when `resourceId` is set) — STAFF | MANAGER still applies to the unscoped, tenant-wide case (UC-010a) (the MANAGER requirement is enforced in the backend controller, which rejects a STAFF actor with a `resourceId` as `403`; the BFF `@Roles` on this route allows STAFF | MANAGER)
- **Endpoint:** `POST /v1/schedule/closures` (existing endpoint, `resourceId` is a new optional body field)
- **Preconditions:** Resource exists, belongs to the tenant and is active, when `resourceId` is provided (an inactive one is refused, `ResourceNotActiveError`).
- **Trigger:** Admin creates a closure and selects a specific resource instead of leaving "whole business" selected (e.g. "Maria — day off").
- **Main Flow:**
  1. Admin selects date (+ optional time window) and reason, same as UC-010a.
  2. Admin selects a specific resource instead of leaving the resource field blank.
  3. System validates no overlapping closure exists for `(tenantId, resourceId, date)` and saves with `resourceId` set.
- **Alternative Flows:**
  - **A1: Resource left unselected** → Falls back to UC-010a's tenant-wide behavior, `resourceId = null`.
  - **A2: An overlapping closure already exists for `(tenantId, resourceId, date)`** → `409 Conflict`, naming the conflicting closure.
  - **A3: `resourceId` does not exist or belongs to another tenant** → `404 Not Found`.
- **Postconditions:** The resource's calendar shows this window blocked; other resources at the same tenant are unaffected. A tenant-wide closure (`resourceId = null`) still blocks every resource, per the `Resource` aggregate's "everything" sentinel.
- **Events Triggered:** None (mirrors UC-010a, which also publishes nothing).

---

#### **UC-010f: MANAGER Creates a Resource-Scoped Schedule Opening**

> Extends UC-010c's exact mechanism with an optional `resourceId`, same relationship as UC-010e has to UC-010a. Introduced alongside `Resource` (M21 — Multi-Vertical Scheduling, Cluster 1/Foundation). Setting `resourceId` is **MANAGER-only**, same restriction as UC-010e.

- **Actor:** MANAGER (when `resourceId` is set) — STAFF | MANAGER still applies to the unscoped, tenant-wide case (UC-010c) (the MANAGER requirement is enforced in the backend controller, which rejects a STAFF actor with a `resourceId` as `403`; the BFF `@Roles` on this route allows STAFF | MANAGER)
- **Endpoint:** `POST /v1/schedule/openings` (existing endpoint, `resourceId` is a new optional body field)
- **Preconditions:** Resource exists, belongs to the tenant and is active, when `resourceId` is provided (an inactive one is refused, `ResourceNotActiveError`). The target day is closed in the *effective* hours source for the scope being opened: the resource's own `workingHours[day]` when the resource has a non-null `workingHours`, falling back to the tenant's `businessHours[day]` when the resource inherits (`workingHours: null`) — see `docs/DATABASE_SCHEMA.md` § `booking.schedule_openings` Rules.
- **Trigger:** Admin opens a normally-closed day for one resource only (e.g. a stylist takes an extra Saturday).
- **Main Flow:** Same as UC-010c, with `resourceId` set.
- **Alternative Flows:**
  - Same as UC-010c's (A1, A2).
  - **A3: `resourceId` does not exist or belongs to another tenant** → `404 Not Found`.
  - **A4: the target day is normally closed for the tenant (`businessHours[day]` is `null`) and no tenant-wide opening exists yet for that date** → `422 Unprocessable Entity` (`BOOKING_TENANT_OPENING_REQUIRED`). The manager/staff must open the tenant level for that date first, then open the specific resource.
  - **A5: the requested window extends beyond the bounding tenant window for the same date** → `422 Unprocessable Entity` (`BOOKING_OPENING_EXCEEDS_TENANT_WINDOW`). Which window bounds it depends on the tenant's own day state: when the day is normally *open* for the tenant (A4 doesn't apply), the bound is the tenant's own `businessHours[day]` window directly, no explicit opening row needed — this is the case whenever the resource is closed on a day the *tenant* is open (e.g. one stylist's day off). When the day is normally *closed* for the tenant (A4 applies first), the bound is that prerequisite tenant-wide opening's own window.
- **Postconditions:** Only that resource's calendar opens for the date, and always within the bounding tenant window (A5); the rest of the tenant is unaffected. **Constraint note:** `schedule_openings`' `UNIQUE(tenant_id, date)` is replaced by two partial unique indexes — `UNIQUE(tenant_id, date) WHERE resource_id IS NULL` and `UNIQUE(tenant_id, resource_id, date) WHERE resource_id IS NOT NULL` — so a tenant-wide opening and a resource-scoped opening for the same date no longer collide (see `docs/DATABASE_SCHEMA.md`).
- **Events Triggered:** None.

---

### **UC-011: Guest Views Real-Time Calendar Availability**

- **Actor:** Guest (any user, authenticated or not)
- **Preconditions:** User has added at least one service to their booking basket.
- **Trigger:** User clicks "Choose Date/Time" after selecting services.

#### **Scheduling Algorithm (MVP)**

**Slot Structure:**
- Slot unit: `tenants.settings.booking.slotGranularityMinutes` (default: 30 min, valid: 15/30/60)
- Valid start times are multiples of the granularity within business hours (e.g., 09:00, 09:30, 10:00, … for 30-min slots)
- Tenant's business hours (`settings.businessHours`) determine the available window

**Booking Duration Calculation:**
```
booking_duration_minutes = SUM(service.duration_minutes for each service in basket)
                         + buffer
buffer = the last service's own bufferAfterMinutes (UC-053), else tenants.settings.booking.serviceBufferMinutes
```

For a resource-scoped service the gap is the larger of the service buffer and the resource's turnover (UC-059; `docs/BUSINESS_LOGIC_REFERENCE` § Buffer / turnover / transition-gap formulas).

Example: basket = [Basic Wash (30 min), Wax (25 min)], buffer = 60 min, granularity = 30 min:
- Raw duration: 30 + 25 + 60 = 115 minutes
- Required slots: CEIL(115 / 30) = 4 consecutive 30-min slots

**Availability Calculation — Three-Layer Schedule Resolution:**

For each date in the query window, the effective operating hours are resolved in priority order:

```
1. ScheduleOpening  (highest — opens a normally-closed day for a specific window)
2. ScheduleClosure  (blocks the whole day or a time window within it)
3. businessHours   (lowest — the recurring weekly default)
```

Resolution per date:
```
if ScheduleOpening exists for (tenantId, date):
    effectiveHours = { open: opening.startTime, close: opening.endTime }
    (ScheduleClosure and businessHours are ignored for this date)
elif businessHours[dayOfWeek] = null:
    return []  ← default-closed day, no opening exception
elif full-day ScheduleClosure exists for (tenantId, date):
    return []  ← entire day blocked
else:
    effectiveHours = businessHours[dayOfWeek]

// Within effectiveHours, remove any slots overlapping a partial ScheduleClosure:
partialClosures = ScheduleClosures for (tenantId, date) where startTime IS NOT NULL
    (only on the businessHours branch: a same-scope opening suppresses full and partial closures)
for each candidate slot in effectiveHours at slotGranularityMinutes:
    blockedByPartialClosure = partialClosures.any(c => slot overlaps [c.startTime, c.endTime])
    blockedByBooking = HOLD or COMMITTED resource_occupancy rows.any(o => slot overlaps o window)
                       // a PENDING booking holds its slot (HOLD) and blocks it just like an APPROVED one (COMMITTED)
    if not blockedByPartialClosure and not blockedByBooking:
        → slot is available
```

**What "occupied" means:** availability reads `resource_occupancy` rows in lock state `HOLD` (a `PENDING`/`INFO_REQUESTED` request still inside its hold) or `COMMITTED` (an `APPROVED` booking) — not `bookings` rows, and not only approved bookings (`TypeOrmBookingAvailabilityAdapter.findOccupancyByTenantAndResource`, `typeorm-booking-availability.adapter.ts`). The rows read are those of the **chosen resource** when the query is resource-scoped (below), and otherwise those of the resources the basket's services need: the tenant's single `LOCATION` resource for a service with no resource requirements (the tenant-wide case, which is what the pseudocode above describes), or each required resource for a service that has requirements (`AvailabilityQueryService.computeSlots`).

**Resource-scoped variant (M21 Cluster 1, M23):** the resolution above is the tenant-wide case. A guest or customer **can** choose a resource when the service has a `CUSTOMER_CHOICE` requirement (UC-061): the booking form sends the pinned picks as `resourceSelections` on `GET /schedule/availability(/summary)` (`apps/web/features/booking/hooks/useAvailabilityCalendarState.ts`; the BFF forwards them verbatim and rejects combining them with `resourceId`), and the calendar then shows only the slots where those resources are free. `GET /schedule/availability(/summary)` also accepts an optional `resourceId` (staff/manager-facing use, e.g. checking one professional's calendar) that scopes the same three-layer resolution to that resource's own closures/openings/workingHours — see `docs/DOMAIN_MODEL.md` § Three-Layer Schedule Resolution for the full resource-aware precedence, not duplicated here to avoid the two copies drifting apart.

1. Load `slotGranularityMinutes`, `serviceBufferMinutes`, business hours, and timezone from `tenants.settings`
2. Compute `bookingDurationMins` from basket + buffer
3. Compute `requiredSlots = CEIL(bookingDurationMins / slotGranularityMinutes)`
4. For each date: resolve effective hours using 3-layer logic above
5. For each potential start-time in effectiveHours:
   - Check all `requiredSlots` consecutive slots are free (no partial closure overlap, no `HOLD`/`COMMITTED` occupancy overlap)
   - Check all slots fall within effectiveHours
   - If yes → available; if no → unavailable

**Example Timeline (30-min granularity, requiredSlots = 2):**
```
14:00–14:30: Free ✓
14:30–15:00: Free ✓
15:00–15:30: Occupied (HOLD or COMMITTED) ✗
15:30–16:00: Free ✓

Start 14:00: ✓ (14:00 free + 14:30 free = available)
Start 14:30: ✗ (14:30 free + 15:00 occupied = unavailable)
Start 15:00: ✗ (15:00 occupied)
Start 15:30: ✓ (15:30 free + 16:00 free = available — if fits in business hours)
```

#### **Two-Phase Calendar Flow**

UC-011 is implemented as two distinct API calls that match the UI interaction model:

**Phase 1 — Calendar Overview (week/month navigation)**

Called once per calendar view (e.g. user opens the booking page or presses `>` to go to the next week). Returns a lightweight per-day summary — no slot times, just green/grey per day.

```
GET /v1/schedule/availability/summary?from=YYYY-MM-DD&to=YYYY-MM-DD&serviceIds=uuid,uuid
```

Backend loads ScheduleClosures, ScheduleOpenings, and the `HOLD`/`COMMITTED` resource occupancy (a `PENDING` hold blocks too) for the **full date range in 3 DB queries**, then runs `AvailabilityService.calculate()` per day (pure in-memory). Returns:
```json
[
  { "date": "2026-06-01", "available": true,  "slotCount": 12 },
  { "date": "2026-06-02", "available": false, "slotCount": 0  }
]
```

Constraints: `from ≤ to`; range ≤ the tenant's `maxBookingAdvanceDays` (a cap on the span between `from` and `to`, not on the distance from today). "Today" is the tenant-local calendar day (M23-S33; it was the UTC date before). Past dates return `available: false, slotCount: 0` without an error. The availability reads are **not** trimmed to the booking window — staff use them too, and a booking outside the window is rejected at creation (UC-061/UC-069, `BOOKING_TOO_FAR_AHEAD` / `BOOKING_TOO_SOON`); the public booking page hides what the backend would reject.

**Phase 2 — Day Detail (user clicks a specific day)**

Called when the user selects a specific green day from the calendar. Returns the full list of available time slots for that date.

```
GET /v1/schedule/availability?date=YYYY-MM-DD&serviceIds=uuid,uuid
```

Returns:
```json
{ "date": "2026-06-01", "available": true, "slots": [{ "startsAt": "2026-06-01T12:00:00.000Z", "appointmentEndsAt": "2026-06-01T12:50:00.000Z", "endsAt": "2026-06-01T13:00:00.000Z" }] }
```

`appointmentEndsAt` is the end shown to the customer (start + the service durations); `endsAt` also includes the service's trailing buffer and is never displayed (`docs/API_CONTRACTS.md` § Customer Availability).

#### **Main Flow:**
1. Frontend loads calendar view → calls Phase 1 summary for the current week/month range.
2. System loads in one pass: `ScheduleClosures`, `ScheduleOpenings`, `HOLD`/`COMMITTED` resource occupancy for the range + tenant settings.
3. For each date in the range, system runs the 3-layer resolution algorithm and returns `{ date, available, slotCount }`.
4. Frontend renders the calendar: green days (`available: true`), grey days (`available: false`).
5. User navigates to next/previous week → repeat from step 1 for the new range.
6. User clicks a green day → calls Phase 2 detail for that specific date.
7. System returns the full slot list with UTC `startsAt`/`endsAt` for each available slot.
8. User picks a slot → proceeds to the booking form with `scheduledAt = startsAt`.

- **Alternative Flows:**
   - **A1: Entire week is grey** → Calendar shows no available days; user presses `>` to try next week.
   - **A2: User clicks a day but no slots are available** → Phase 2 returns `{ available: false, slots: [] }`. Frontend re-greys the day and shows message.
   - **A3: User changes basket after opening Phase 2** → Frontend invalidates the slot list and calls Phase 2 again with updated `serviceIds`.
   - **A4: Range > `maxBookingAdvanceDays`** → 422 error; frontend should cap requests to `maxBookingAdvanceDays`.

- **Postconditions:** User has selected a date/time with start slot = available start time, duration = calculated booking duration.
- **Events Triggered:** None (read operation).


---

## Resource Management Use Cases

> Introduced by M21 — Multi-Vertical Scheduling, Cluster 1 (Foundation). `Resource` is a new aggregate in the Booking Context — see `docs/DOMAIN_MODEL.md` § Booking Context. Every existing tenant receives one active `LOCATION` resource during migration (M21-S0x's backfill story); `resourceId = null` on a closure/opening remains a separate "close/open the whole business" sentinel, not a legacy path. Resource-scoped closures/openings are UC-010e/UC-010f above.

### **UC-044: MANAGER Views the Resource List**

- **Actor:** MANAGER
- **Endpoint:** `GET /resources?type=&isActive=`
- **Preconditions:** None beyond an active tenant.
- **Trigger:** Admin opens the Resources page (`/dashboard/resources`) from the dashboard navigation.
- **Main Flow:**
  1. System lists every `Resource` for the tenant, filterable by `type` (`LOCATION` | `STAFF` | `ROOM` | `EQUIPMENT`) and `isActive`.
  2. Each row shows name, type, a working-hours summary, and active/inactive state.
- **Alternative Flows:** None.
- **Postconditions:** None (read operation).
- **Events Triggered:** None.

---

### **UC-045: MANAGER Creates a Resource**

- **Actor:** MANAGER
- **Endpoint:** `POST /resources`
- **Preconditions:** None beyond an active tenant.
- **Trigger:** Admin clicks "Add Resource" on the Resources page (`/dashboard/resources`).
- **Main Flow:**
  1. Admin selects resource type: `STAFF` (picks an existing `Staff` row to wrap), `ROOM`, or `EQUIPMENT`. (`LOCATION` is never manually created — every tenant already has exactly one, created by the M21 backfill migration; see `docs/DOMAIN_MODEL.md` § Booking Context.)
  2. For `ROOM`/`EQUIPMENT`, admin enters a display name.
  3. Admin sets initial working hours (defaults to the tenant's `businessHours` if left blank); every window must be a subset of the tenant's recurring hours.
  4. System creates the `Resource` row, `isActive = true`.
- **Alternative Flows:**
  - **A1: `STAFF` type, and that staff member is already wrapped by a `Resource`** → `409 Conflict` — one `Resource` per `Staff` row.
  - **A2: No working hours set and the tenant has no `businessHours` either** → `422 Unprocessable` — a resource must have some schedule.
- **Postconditions:** `Resource` exists, available for a `Service`'s resource requirements to reference (M22 Cluster 2).
- **Events Triggered:** None (config-only, same as `ScheduleClosure`/`ScheduleOpening`).

---

### **UC-046: MANAGER Edits a Resource**

> Originally scoped to working hours only; broadened so a manager can correct any mistake made at creation — including `type`/`refId` — without deactivate+recreate (user decision, PR #457 round 9+).

- **Actor:** MANAGER
- **Endpoint:** `PATCH /resources/:id`
- **Preconditions:** Resource exists and belongs to the tenant.
- **Trigger:** Admin edits the resource on the Resources page (`/dashboard/resources`), or corrects a data-entry mistake (wrong name, wrong type, wrong capacity).
- **Main Flow:**
  1. Admin opens the resource's edit form. Every field is independently editable and optional in the request — unsent fields keep their current value.
  2. Admin changes any combination of `name`, `type`, `refId`, `workingHours`, `turnoverMinutes`, `maxCapacity`.
  3. System validates the fully-resolved (current + changed) state exactly as it would at creation — `STAFF`⟺`refId` pairing, `maxCapacity` rules (`>0` when set, never set for `STAFF`), working-hours subset of tenant hours — and saves.
- **Alternative Flows:**
  - **A1: Existing approved appointments now fall outside the new hours** → System warns before saving; does not auto-cancel existing bookings. **Not enforced today:** `PATCH` saves with no impact check (`update-resource.use-case.ts`), also for resources that future bookings occupy; existing bookings are untouched and no UC-073 entry is raised (only deactivation raises them).
  - **A2: Resource not found or belongs to another tenant** → `404 Not Found`.
  - **A3: `type` is changing to or from `LOCATION`** → `409 Conflict` — a tenant's `LOCATION` resource can never change type, and no other resource can become `LOCATION` (both are backfill-only, same invariant `DELETE` already enforces — UC-047).
  - **A4: `type` is changing to `STAFF`** → System re-runs UC-045's own staff-wrap validation (staff exists, active, not already wrapped by a *different* resource) against the new `refId`; re-saving the same `refId` this resource already holds is not a conflict.
  - **A5: `type` is changing away from `STAFF` without clearing `refId`** → `400`/`422` (`STAFF`⟺`refId` pairing violated) — the request must explicitly send `refId: null` when moving away from `STAFF`.
  - **A6: `workingHours` is set (non-null) while the resource's type is (or is being changed to) `LOCATION`** → `409 Conflict` — a `LOCATION` resource is the stand-in for "the whole tenant is the resource" and always inherits the tenant's own business hours; it can never carry a custom schedule (added during M21-S04 live review, 2026-09-02 — avoids a second, silently-diverging source of truth for the business's operating hours).
- **Postconditions:** Every changed field takes effect immediately for future availability queries and resource listings; existing bookings untouched.
- **Events Triggered:** None.

---

### **UC-047: MANAGER Deactivates a Resource**

- **Actor:** MANAGER
- **Endpoint:** `DELETE /resources/:id`
- **Preconditions:** Resource exists, belongs to the tenant, and is active.
- **Trigger:** Admin clicks "Deactivate" on a resource (e.g. a stylist leaves, equipment is retired).
- **Main Flow:**
  1. System shows future approved appointments and materialized sessions referencing this resource as explicit commitments (class sessions: once Cluster 4 ships). **Not enforced today:** the deactivation confirm screen lists no commitments (`ResourceDeactivateConfirm.tsx`); affected bookings appear in the UC-073 worklist after deactivation (step 3).
  2. System sets `isActive = false` immediately for new scheduling and stops future generation using the resource.
  3. System raises one UC-073 worklist entry per future booking (`PENDING`, `INFO_REQUESTED` or `APPROVED`) occupying the resource, in the same transaction, for the manager to resolve (UC-077); none is silently cancelled or demoted.
- **Alternative Flows:**
  - **A1: Resource is part of an active class-schedule-template bundle** (Cluster 4) → System ends/deactivates that template for future generation and lists any materialized future sessions for resolution.
  - **A2: Resource not found or belongs to another tenant** → `404 Not Found`.
  - **A3: Resource is the tenant's `LOCATION` resource** → refused; it can never be deactivated (`ResourceLocationCannotBeDeactivatedError`).
- **Postconditions:** Resource no longer offered for new bookings; existing history intact. Returns `204 No Content`.
- **Events Triggered:** `FutureCommitmentExceptionRaised` (once per affected booking; none when there are none) and one `ResourceDeactivationImpactRaised` for the deactivation as a whole (it drives the single manager email, M23-S23).

---

### **UC-048: System Cascades a Staff Deactivation to the Wrapping STAFF Resource**

> Closes a gap where `UC-029` (admin deactivates staff member) and this discovery's `Resource` wrapper were otherwise never wired together. This is `StaffDeactivated`'s first consumer — see `docs/DOMAIN_EVENTS.md` and `docs/BOUNDED_CONTEXTS.md`.

- **Actor:** System
- **Preconditions:** A `Staff` row is deactivated via `UC-029`, and a `Resource` row exists with `type = STAFF` and `refId` pointing at that staff member.
- **Trigger:** `StaffDeactivated` event (published by `UC-029`), consumed by the Booking Context.
- **Main Flow:**
  1. System locates the `Resource` row with `refId = staffId` for the deactivated staff member.
  2. System applies UC-047's exact effect to that `Resource`: `isActive = false` for new scheduling, future generation using it stops, and any active template bundle containing it is ended for future generation (UC-047 A1).
  3. Existing approved appointments and materialized sessions referencing the resource remain explicit commitments — the manager gets the same resolution worklist UC-047 produces, never a silent cancellation.
- **Alternative Flows:**
  - **A1: No `Resource` row wraps this staff member** → No-op; nothing to cascade.
- **Postconditions:** A deactivated staff member's wrapping resource is deactivated for new work in the same event-handling step as their `Staff` row, never left stale.
- **Events Triggered:** None new — consumes `StaffDeactivated`; produces the same `FutureCommitmentExceptionRaised` entries as UC-047, through the same shared raise step (M23-S08).

---

### **UC-049: MANAGER Reactivates a Resource**

- **Actor:** MANAGER
- **Endpoint:** `POST /resources/:id/reactivate`
- **Preconditions:** Resource exists, belongs to the tenant, and is inactive.
- **Trigger:** Admin reactivates a previously deactivated resource.
- **Main Flow:**
  1. Admin reactivates the resource.
  2. Admin confirms its working hours/eligibility are still correct (via UC-046 if changes are needed).
  3. System sets `isActive = true` — available only for future availability calculations. It does not recreate cancelled sessions or alter any booking. In the same transaction it closes every still-`OPEN` UC-073 worklist entry raised by this resource's deactivation (`DISMISSED`, reason `RESOURCE_REACTIVATED`, resolved by the reactivating manager); entries already `RESOLVED` or `DISMISSED` are untouched.
- **Alternative Flows:**
  - **A1: Working hours/eligible-service setup is incomplete** → Admin must complete it (UC-046) before the resource can be selected for new work.
  - **A2: Resource not found, belongs to another tenant, or is already active** → `404 Not Found` / `409 Conflict`.
  - **A3: STAFF-wrapper resource whose Staff row is still inactive** → rejected before anything is closed; no worklist entry changes.
- **Postconditions:** Future bookings may use the resource according to its current configuration. The resource has no open "Reservas a resolver" entries from its earlier deactivation; a later deactivation raises fresh ones. No booking changed.
- **Events Triggered:** `FutureCommitmentExceptionDismissed` once per entry closed (M23-S45; audit-log consumer only, no notification). The reactivation itself publishes nothing.

---

## Service Management Use Cases

### **UC-012: Admin Creates New Service**

- **Actor:** STAFF | MANAGER
- **Preconditions:** Admin is authenticated
- **Trigger:** Admin clicks "Manage Services" → "Add Service"
- **Main Flow:**
  1. Admin enters service details:
     - Name (e.g., "Coleta e Entrega")
     - Description
     - Price
     - Duration (minutes)
     - Loyalty points value
     - **Requires pickup address** (toggle, default off) — enable for services that require the customer to provide a pickup location (e.g. "Coleta e Entrega", "Busca em domicílio")
     - `isActive` flag (default: `true`; set `false` to create as inactive) — backend supports this (`CreateServiceSchema`/`Service.create()` both accept it); the "new service" dashboard page has no UI toggle for it yet, so it's create-time-active-only from the browser today
  2. Admin clicks "Create"
  3. System validates: name unique within tenant, price must be greater than zero (> 0), duration > 0. **Not enforced today:** name uniqueness is not checked (`create-service.use-case.ts`; no unique constraint or error code), only the public-page slug is unique (UC-013 A5).
  4. System creates Service aggregate with `requiresPickupAddress` flag
  5. Admin sees confirmation: "Serviço criado" and is taken directly to the new service's edit page (not back to the service list) — landing there next to the M22 Cluster 2 resource-requirements/booking-policy/intake-schema config (UC-050–055), which only ever makes sense once the service exists (decided 2026-09-17, see `journeys/staff/prototypes/servicos/02c-service-create-success.html`)

- **Alternative Flows:**
  - **A1: Service name already exists** → System shows error, admin changes name. **Not enforced today:** duplicate names are saved (see step 3).
  - **A2: Price/duration invalid** → System shows validation error

- **Postconditions:** Service available for booking. If `requiresPickupAddress = true`, the booking form will show the address field whenever this service is selected.
- **Events Triggered:** None

---

### **UC-013: Admin Edits Service Details**

- **Actor:** STAFF | MANAGER
- **Preconditions:** Service exists
- **Trigger:** Admin clicks "Manage Services" → selects service → "Edit"
- **Main Flow:**
  1. Admin modifies: name, description, price, duration, loyalty points value, `requiresPickupAddress` toggle. (Active/inactive status is **not** part of this payload — it only changes via the separate deactivate/activate endpoints in A1/A4 below; `Service.update()` throws `ServiceDeactivatedError` if called while the service is inactive.)
  2. Admin clicks "Save"
  3. System validates changes
  4. System updates Service aggregate
  5. Admin sees confirmation: "Serviço atualizado"

- **Alternative Flows:**
  - **A1: Deactivate service** → Admin calls deactivate (`DELETE /v1/services/:id`) → sets `isActive = false` → service hidden from booking page. Pure soft delete — existing bookings referencing this service are untouched; only *new* bookings against it are blocked.
  - **A2: Price change** → Past bookings unaffected (snapshots are immutable); future bookings use new price
  - **A3: Toggle `requiresPickupAddress`** → Only affects future bookings. Existing `booking_lines` retain their snapshotted `requiresPickupAddressAtBooking` value.
  - **A4: Reactivate service** (`M13-S24`) → Admin calls `PATCH /v1/services/:id/activate` → sets `isActive = true`. Only the Detalhes tab locks into a "Reativar" view while a service is inactive — the M22 Cluster 2 tabs (Recursos, Políticas de reserva, Formulário de reserva; UC-050–055) stay editable regardless of `isActive`, since deactivating a service clears none of that configuration.
  - **A5: Publish the service's public page** (`TD56-S03`) → On the service's own **Página pública** tab, Admin turns on "Publicar página do serviço" and fills the profile — cover image, up to 8 gallery images, a long description (restricted Markdown, ≤ 4000 chars), up to 12 inclusions (≤ 120 chars each) and preparation notes (≤ 1000 chars). Saved with `PATCH /v1/services/:id/public-page` (`published`, `profile`; its own endpoint like the booking policy, so it also works on a deactivated service): an omitted field is unchanged, a `null` profile clears it. There is no address field: on the first publish the system generates the page's URL slug from the service name (a suffix from the service id on a clash within the tenant) and never changes it, so unpublishing and republishing restore the same URL. Turning the switch off unpublishes the page at once without deleting the stored profile, and the hotsite service cards show only "Agendar". "Ver página pública" opens the page in a new browser tab. Image upload is `MANAGER`-only (the signed-upload endpoint); STAFF can use the switch and edit the text fields. The request carries storage paths; every response carries the cover and gallery as full public URLs resolved by the backend, and the tab sends the paths back on save (TD56-S07, `docs/API_CONTRACTS.md` Base Standards § 5). The page itself is UC-109.

- **Postconditions:** Service updated. New bookings reflect all changes including `requiresPickupAddress`.
- **Events Triggered:** None

---

## Service Extensions & Availability Engine Use Cases (M22 Cluster 2)

> Introduced by M22 — Multi-Vertical Scheduling, Cluster 2 (Service extensions + availability/exclusivity engine). Depends on Cluster 1 (`Resource`). See `docs/DOMAIN_MODEL.md` § Booking Context (`Service` aggregate, `resource_occupancy`) and `docs/DATABASE_SCHEMA.md` for the full schema. UC-050–055 configure a `Service`; UC-056 chooses its booking model at creation; UC-057–060 are the availability/exclusivity engine both appointment and (eventually, Cluster 4) session bookings depend on.

### **UC-050: STAFF | MANAGER Configures a Service's Resource Requirement**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `PATCH /services/:id/resource-requirements`
- **Preconditions:** Service exists, `bookingModel = APPOINTMENT`.
- **Trigger:** Admin edits the service's "who/what is needed" setting.
- **Main Flow:**
  1. Admin picks resource type (`LOCATION` default / `STAFF` / `ROOM` / `EQUIPMENT`).
  2. Admin picks selection mode: `NONE` (today's default), `CUSTOMER_CHOICE`, `AUTO_ANY`, or `AUTO_FUNGIBLE_POOL`.
  3. If a pool restriction applies, admin picks which specific active resources are eligible.
  4. System saves `resourceRequirements[0]`.
- **Alternative Flows:**
  - **A1: No active resources of the chosen type exist** → `422 Unprocessable` — blocks save until at least one exists.
  - **A2: Service has `legs` set** → `409 Conflict` — a service is either flat-with-requirements or legged, not both (UC-052).
  - **A3: `requiredQuantity` exceeds the eligible resources** → `422 Unprocessable` (`BOOKING_SERVICE_RESOURCE_REQUIREMENT_INVALID`, field `requiredQuantity`) — the explicit eligible list (or, when none is set, every active resource of that type) must hold at least `requiredQuantity` resources, otherwise the requirement could never be satisfied and the service would silently show no availability. The Recursos tab blocks the save inline with the same rule; the same check applies to each leg's requirements (UC-052).
- **Postconditions:** New bookings for this service are checked/locked against the configured resource(s).
- **Events Triggered:** None.

---

### **UC-051: STAFF | MANAGER Configures a Bundled Resource Requirement**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `PATCH /services/:id/resource-requirements` (same endpoint as UC-050 — a bundle is `resourceRequirements.length > 1`)
- **Preconditions:** Service exists; every requirement of the bundle has active resources to draw on (e.g. staff + equipment for a dentist, or two `EQUIPMENT` requirements with two active equipment resources between them, TD72).
- **Trigger:** Admin adds a second resource requirement to the same service.
- **Main Flow:**
  1. Admin adds a second `ResourceRequirement` entry (e.g. `EQUIPMENT`, `AUTO_ANY`).
  2. System saves `resourceRequirements` as an array of ≥ 2 — every entry must be free for the same window; all get locked together.
  3. A bundle may hold several requirements of one type (TD72: a lighting kit and a camera, both `EQUIPMENT`). Each requirement keeps its own `id` across edits and carries a `label`; the label is required on every requirement of a repeated type and unique within the type.
- **Alternative Flows:**
  - **A1: Admin tries to combine a bundle with `legs`** → `409 Conflict` — see UC-052.
  - **A2: The set cannot work** → `422 Unprocessable`, one code per reason, `field` naming the row: a missing or repeated label, more than 4 requirements of a type, a total `requiredQuantity` above 8, a second `LOCATION`, or a combined demand the pools cannot fill (see `docs/API_CONTRACTS.md` and `docs/BUSINESS_LOGIC_REFERENCE.md`).
- **Postconditions:** Booking this service now requires *all* listed resources free for the same window.
- **Events Triggered:** None.

---

### **UC-052: STAFF | MANAGER Configures Service Legs (Sequential Multi-Stage)**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `PUT /services/:id/legs`
- **Preconditions:** Service exists, `bookingModel = APPOINTMENT`.
- **Trigger:** Admin switches the service from "single resource" to "multi-stage journey."
- **Main Flow:**
  1. Admin adds ordered legs, each with a name, duration, one or more resource requirements (several of one type are allowed, with the UC-051 rules applied per leg), and a transition-gap-after.
  2. System computes and displays the total appointment span (`sum(leg durations) + sum(transition gaps between consecutive legs)` — a leg's gap applies before the next leg, so the last leg's gap never counts), distinct from total billable time.
  3. System clears `resourceRequirements`/`bufferAfterMinutes` on the service (mutually exclusive with `legs`).
- **Alternative Flows:**
  - **A1: Fewer than 2 legs** → `422 Unprocessable` — a single leg is just the flat model (UC-050).
  - **A2: The service has `durationPolicy = CUSTOMER_SELECTED`** → `409 Conflict` (`BOOKING_SERVICE_LEGS_CUSTOM_DURATION_CONFLICT`) — a legged service's length is the sum of its legs, so a customer cannot choose its duration; the admin switches the service to a fixed duration first (UC-055).
- **Postconditions:** Booking this service locks every leg's resource(s) independently for that leg's own sub-window.
- **Events Triggered:** None.

---

### **UC-053: STAFF | MANAGER Sets a Service's Buffer Override**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `PATCH /services/:id` (existing endpoint, `bufferAfterMinutes` is a new field)
- **Preconditions:** Service exists, `bookingModel = APPOINTMENT`, no `legs` set.
- **Trigger:** Admin edits the service's cleanup/prep buffer.
- **Main Flow:**
  1. A new service starts with `bufferAfterMinutes = null` — it inherits the tenant's *current* `serviceBufferMinutes`; the field shows that effective value as its placeholder.
  2. Admin overrides with a service-specific value (`0` = explicit no buffer), or clears the field to restore inheritance (`null`).
  3. System saves `Service.bufferAfterMinutes` (`number | null`). Existing numeric values are never rewritten automatically.
- **Alternative Flows:**
  - **A1: Service has `legs`** → Field disabled; legs use per-leg transition gaps and per-resource turnover instead (UC-059).
- **Postconditions:** Availability calculations for this service use `max(effective buffer, resource.turnoverMinutes)`, where the effective buffer is `service.bufferAfterMinutes` when set (including `0`) and the tenant's current `serviceBufferMinutes` when it is `null` (`Service.effectiveBufferAfterMinutes`). The same effective buffer sets the gap persisted on the booking's resource occupancy.
- **Events Triggered:** None.

---

### **UC-054: STAFF | MANAGER Configures a Service's Booking-Intake Schema**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `POST /services/:id/intake-schema`
- **Preconditions:** Service exists, `bookingModel = APPOINTMENT`.
- **Trigger:** Admin sets up or edits the service's booking-review questions (e.g. a dentist wants a health-history question; a mobile groomer wants a yes/no allergy question).
- **Main Flow:**
  1. Admin adds one or more questions (free text or a yes/no boolean) and marks each required or optional.
  2. Admin sets whether the service requires a participant count, named attendees, both, or neither.
  3. Admin writes/updates the consent text customers must accept.
  4. System publishes a new `service_booking_intake_schema` version — `is_active = true` on the new row, `is_active = false` on the previous one. The previous version is never edited in place.
- **Alternative Flows:**
  - **A1: Service already has bookings in flight against the current version** → Existing bookings keep their already-snapshotted `intakeSchemaVersion`/`intakeAnswers`; only new bookings see the new version.
- **Postconditions:** The service has exactly one active intake schema version. Every version stays stored, but the manager's version-history list shows only the 5 most recent previous versions (bounded payload).
- **Events Triggered:** None.

---

### **UC-055: STAFF | MANAGER Configures an Appointment Service's Booking Policy**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `PATCH /services/:id/booking-policy`
- **Preconditions:** Service exists, `bookingModel = APPOINTMENT`.
- **Trigger:** Staff or manager edits the service's booking policy.
- **Main Flow:**
  1. Staff/manager sets approval mode (`AUTO_CONFIRM`/`MANUAL_APPROVAL`, inheriting the tenant default when left blank) and, if `MANUAL_APPROVAL`, the hold duration (`manualHoldMinutes`, positive whole minutes; blank uses the 30-minute platform default). **A one-off booking resolves it per basket:** each service's mode is its own `defaultApprovalMode`, or the tenant default `booking.autoApproveEnabled` when left blank (`resolveApprovalMode`); the booking is created `APPROVED` directly (`Booking.requestAutoApprovedBooking`) only when **every** service resolves to `AUTO_CONFIRM`, and a capacity-holding `PENDING` one (`Booking.requestBooking`) otherwise. An auto-confirmed booking has no human approver (`approved_by` and `created_by_staff_id` NULL), raises only `BookingApproved` (customer confirmation email, `approvedBy: null`; no `BookingRequested`, so no manager email), takes a `COMMITTED` occupancy with no expiry, writes no `booking_status_transitions` row, and is subject to the normal booking window (minimum notice included), the business-hours gate and the billing cap. Because it is `APPROVED` from birth, the customer's self-cancellation window (the booking's effective `cancellationWindowHours`: the largest of its services' overrides or the tenant setting, 48 hours by default) applies from the start. The hold of a one-off booking is the **longest** `manualHoldMinutes` among the booking's services (a service without one counts as 30), and **never below 30 minutes** — 30 is a floor (`resolveHoldExpiresAt`, `booking-request.helpers.ts`), so a service configured with fewer minutes still yields a 30-minute hold; the validation itself accepts any positive integer. A recurring schedule's `approvalHoldExpiresAt` is different: it uses the one service's own `manualHoldMinutes ?? 30` with no floor (`resolveApprovalStatus`, `recurring-booking-schedule-request.helpers.ts`).
  2. Staff/manager sets the cancellation window, minimum notice, and maximum advance (all inheriting tenant defaults when left blank). The tenant's booking window is the **ceiling**: the minimum notice can only be raised and the maximum advance only lowered, and the effective minimum notice (in whole days) must be shorter than the effective maximum advance (M23-S33, A5).
  3. Staff/manager toggles whether the service allows recurring private reservations and availability alerts (Cluster 3). When recurrence is on, they may also set the maximum term of a recurring schedule for this service (`recurringHorizonDays`, 1–180 days; blank inherits the 90-day platform default) — it caps every recurring schedule for the service, whether a customer or staff creates it (UC-070). The toggle is not validated against the service's resource requirements: turning it on does not make a service recurrable, because UC-070 also requires every requirement to be of quantity one and resolvable per occurrence, and no `legs` (see its Preconditions). The customer form offers all three eligible shapes (none, one, or several requirements — a pick group per `CUSTOMER_CHOICE` requirement, TD49 Story 2) and adds one web-only exclusion, a customer-chosen duration. The editor says so with an advisory hint under the toggle (TD49-S03), computed from the last-saved service, that names why the service cannot recur (not an appointment service, legs, a pickup address, a quantity above 1, a customer-chosen duration, or a `NONE` requirement that is not the default location — "several requirements" is no longer a reason); it never blocks saving.
  4. If the service has `durationPolicy = CUSTOMER_SELECTED`, staff/manager also sets minimum/maximum/increment duration, the per-increment price, and optional minimum charge.
  5. System saves the policy on `Service`. Only the hold deadline is fixed at submission (written to the booking's `HOLD` occupancy row); the cancellation and reschedule windows are evaluated against the current tenant/service values each time they are checked, so a change also affects existing bookings (the customer self-cancel path reads `cancellationWindowHoursOverride` per service, UC-007).
- **Alternative Flows:**
  - **A1: Staff/manager reduces the cancellation window or approval hold below a value already relied on by an in-flight booking** → The approval hold already written to an in-flight booking's `HOLD` row is not changed; the cancellation window is read live, so a reduced window applies to existing bookings too.
  - **A2: Staff/manager sets `durationPolicy = CUSTOMER_SELECTED` without a `pricingPolicy`** → `422 Unprocessable` — a variable-duration service must declare how it prices.
  - **A3: Staff/manager sets `recurringHorizonDays` outside 1–180** → rejected: the dashboard shows an inline range error and blocks the save; a direct API call gets `400` (request validation). The ceiling bounds how many occurrences one schedule can materialize at creation.
  - **A4: Staff/manager sets `durationPolicy = CUSTOMER_SELECTED` on a service that has `legs`** → `409 Conflict` (`BOOKING_SERVICE_LEGS_CUSTOM_DURATION_CONFLICT`) — see UC-052 A2; the dashboard disables the "Cliente escolhe" option (with an explanatory hint) for a legged service so a manager never reaches this error from the UI.
  - **A5: Staff/manager sets a minimum notice below the tenant's, a maximum advance above the tenant's, or a pair that leaves no bookable day (M23-S33)** → `422` with `BOOKING_SERVICE_POLICY_MIN_ADVANCE_BELOW_TENANT`, `BOOKING_SERVICE_POLICY_MAX_ADVANCE_EXCEEDS_TENANT` or `BOOKING_SERVICE_POLICY_WINDOW_EMPTY` respectively, naming the field and the business limit (`params`); the dashboard shows the translated message in the action pane and marks the input. An override that merely went stale after the tenant shrank its own window is clamped on read and does not block saving the rest of the policy.
  - **A6: The service's `bookingModel` is `SESSION`** → `409 Conflict` (`BOOKING_SERVICE_BOOKING_CONFIG_MODEL_MISMATCH`) — this endpoint configures an appointment service only (see Preconditions).
  - **A7: Staff/manager saves a customer-chosen duration with a missing minimum, maximum or step, a maximum below the minimum, or per-increment pricing missing its increment or price (TD57-S02)** → the dashboard blocks the save before sending, marks every failing field together, focuses the first and shows the summary in the action pane; a direct API call gets `422` with `BOOKING_SERVICE_POLICY_DURATION_DETAILS_REQUIRED` (`durationMinMinutes`), `BOOKING_SERVICE_POLICY_DURATION_RANGE_INVALID` (`durationMaxMinutes`), `BOOKING_SERVICE_POLICY_PRICING_DETAILS_REQUIRED` (`pricingIncrementMinutes`) or `BOOKING_SERVICE_POLICY_INCREMENT_PRICING_REQUIRES_CUSTOM_DURATION` (`durationPolicy`). A `FIXED` duration is never blocked by the duration checks.
- **Postconditions:** The service has a complete, self-contained booking policy; no field silently falls back to an undocumented default.
- **Events Triggered:** None.

---

### **UC-056: STAFF | MANAGER Chooses a Service's Booking Model at Creation**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `POST /services` (existing endpoint, `bookingModel` is a new field, default `APPOINTMENT`)
- **Preconditions:** None beyond an active tenant.
- **Trigger:** Admin creates a new service.
- **Main Flow:**
  1. Admin picks `APPOINTMENT` (a private appointment, today's default) or `SESSION` (a class with capacity).
  2. If `APPOINTMENT`: proceeds to UC-050 (or UC-052 for legs).
  3. If `SESSION`: the service is created with an empty resource pool (`Service.classResourceSlots = []`) — no UI in this milestone collects it. **Not actionable until Cluster 4 ships** `ClassScheduleTemplate`, which is also when a Turmas-module UI for declaring the eligible resource pool per slot (same eligibility checklist as UC-050's flat case) first appears; a SESSION service created in Cluster 2/3 has no way to actually be booked until then.
- **Alternative Flows:**
  - **A1: Admin tries to change `bookingModel` on a service with existing bookings** → `409 Conflict` — booking model is immutable once the service has history.
- **Postconditions:** Service exists with a fixed `bookingModel`.
- **Events Triggered:** None.

---

### **UC-057: MANAGER Views a Bounded Multi-Resource Column View**

> Redesigned 2026-09-24, before `M22-S06` implementation started (backend/BFF from `M22-S05` unchanged) — this UC previously described columns = **every** active resource, with a resource-type filter (Profissionais/Salas/Equipamentos) to narrow them when too many to fit. Dropped: a column-per-resource layout doesn't scale regardless of that filter — a tenant with dozens of staff/rooms/equipment (e.g. a large gym) can't fit that many columns on any screen even narrowed to one type. See `journeys/staff/prototypes/horarios/dev-notes.md`'s Cluster 2 section and `plan/M22-MULTIVERTICAL-SERVICE-AVAILABILITY.md`'s `M22-S06` entry for the full rationale.

- **Actor:** MANAGER (deliberately manager-only, like Equipe/Configurações/Hotsite/Recursos — a broader oversight surface than any single-resource view)
- **Endpoint:** `GET /schedule/day-grid?date=` — unchanged; always returns every active resource's blocks, filtered to the checked subset client-side (see Main Flow step 2)
- **Preconditions:** Manager has checked at least one resource in the existing "Filtrar recurso" floating filter (`ResourceFilterMenu`, `M21-S05`). Zero checked = the unchanged single tenant-wide timeline, not this UC.
- **Trigger:** Manager checks one or more resources in "Filtrar recurso" while viewing "Horários" (role-adaptive: a STAFF viewer keeps the tenant-wide timeline unchanged — `ResourceFilterMenu` is deliberately MANAGER-only, never shown to STAFF, per `M21-S05`).
- **Main Flow:**
  1. Manager checks one or more resources in "Filtrar recurso".
  2. System renders one column **per checked resource only** (not every active resource) for the selected day: bookings from `GET /schedule/day-grid` filtered client-side to the checked resource ids, merged with that resource's closures/openings from the existing resource-scoped fetch (`M21-S05`, unchanged).
  3. Each cell shows a booking/session/closure/opening block, reusing the same visual block as the single-resource timeline. Directly below each booking, a distinct amber hatched, non-clickable segment shows the time that resource stays held after the booking (M18-S10): line 1 `{resource} · até {HH:MM}`, line 2 the origin — `Buffer do serviço {service} · {N} min` or `Virada do recurso · {N} min` — with the full sentence as tooltip. A service buffer appears in every resource column of the booking; a resource turnover only in the column of the resource that causes it.
  4. Manager clicks any block to drill into its detail.
- **Alternative Flows:**
  - **A1: Manager checks many resources at once** → Horizontal scroll across the resulting columns; no separate narrowing control — the checkbox filter itself is the only narrowing mechanism, by design (a tenant-type filter was considered and rejected — see the redesign note above).
  - **A2: Manager unchecks every resource** → Reverts to the unchanged single tenant-wide timeline (not this UC).
  - **A4: No resource is checked (merged Day timeline) or Week view** → The same held time shows as **one strip per booking** (MANAGER only): it runs to the longest hold across the booking's resources, names every resource held until then (`Walace, Sala 1 · até 12:30`) and gives the cause (a service buffer wins a tie). With resources checked in Week view only those resources are considered.
  - **A3: A booking made before the origin was recorded** → The held segment still shows, labeled `{resource} · até {HH:MM}` + `Origem não registrada` — never a guessed cause. A held time that crosses midnight is not drawn as a block; the next day shows the fixed "Ocupado até" banner.
- **Postconditions:** None (read-only).
- **Events Triggered:** None.

---

### **UC-058: System Computes Availability Scoped to a Resource or Bundle**

- **Actor:** System
- **Preconditions:** Service has `resourceRequirements` referencing one or more resources.
- **Trigger:** Any availability query (extends UC-011) for a resource-scoped or bundled service.
- **Main Flow:**
  1. `IBookingAvailabilityPort` is queried with `tenantId` + `resourceId(s)` instead of `tenantId` alone (see `docs/DOMAIN_MODEL.md`).
  2. For a bundle, a slot is available only if **every** required resource is simultaneously free (intersection).
  3. For `AUTO_FUNGIBLE_POOL`, a slot is available if **any** pool member is free (union, not intersection).
- **Alternative Flows:**
  - **A1: No active resource of the required type exists for the service** → Query returns zero available slots, same shape as today's "no availability" result; not an error.
  - **A2: A `resourceId` in the query doesn't belong to the querying tenant** → Excluded by the mandatory `tenantId` scoping in step 1; never reaches steps 2–3.
- **Postconditions:** Extends today's `AvailabilityService` rather than replacing it.
- **Events Triggered:** None (read path).
- **Forward reference (not reachable in Cluster 2 alone):** a `RecurringBookingSchedule` (Cluster 3, shipped) needs no separate rule — `M23-S05` creates every occurrence of its fixed term as an ordinary booking up front, so each already holds its resources through `resource_occupancy`; once Cluster 4 ships `ClassScheduleTemplate`, "free" also excludes an active template's recurrence rule, evaluated directly against the pattern, not against a materialized row, since a not-yet-generated future session is still a real commitment.

---

### **UC-059: System Applies Resource Turnover and Leg Transition Gaps**

- **Actor:** System
- **Preconditions:** Resource has `turnoverMinutes > 0`, and/or the service has legs with `transitionGapAfterMinutes > 0`.
- **Trigger:** Same availability computation as UC-058.
- **Main Flow:**
  1. For a flat service: effective gap before the next booking on a resource = `max(service.bufferAfterMinutes, resource.turnoverMinutes)`.
  2. For a legged service: each leg's own resource turnover applies at that leg's resource; `transitionGapAfterMinutes` is added between legs regardless of resource turnover.
  3. The origin of the flat gap (`SERVICE_BUFFER` or `RESOURCE_TURNOVER`, a tie going to the service) is persisted with the occupancy row when it is written, so the manager's schedule can say why a resource is held (UC-057).
- **Alternative Flows:**
  - **A1: Resource has `turnoverMinutes = 0` and the service has no legs (or all gaps are 0)** → No extra gap beyond `service.bufferAfterMinutes`; behaves identically to today's single-number buffer model.
  - **A2: A booking is reassigned to another resource (UC-077)** → The gap is recomputed from the target resource's turnover (and the line's service buffer), the occupancy window and origin are rewritten, and a target whose longer window would collide is not a valid target.
- **Postconditions:** Candidate slots correctly reflect both cleanup time and customer transition time, without conflating the two.
- **Events Triggered:** None.

---

### **UC-060: System Rejects Overlapping Bookings Across a Shared Resource — Same-Family (Cross-Family from Cluster 4)**

- **Actor:** System
- **Preconditions:** Two different APPOINTMENT-style services share the same resource (e.g. one piece of equipment used by two different appointment types). Cross-family (an APPOINTMENT service and a SESSION `ClassScheduleTemplate` sharing a resource) is not testable until Cluster 4 ships.
- **Trigger:** A booking attempt would overlap an already-committed window on the shared resource.
- **Main Flow:**
  1. Availability computation for the new request is scoped to `tenantId` + the shared `resourceId`, same as UC-058 step 1, and includes the `HOLD` and `COMMITTED` occupancy (pending holds as well as approved bookings) on that shared resource via `booking.resource_occupancy` (see `docs/DATABASE_SCHEMA.md`).
  2. Overlapping candidate slots are excluded or blocked at both the query layer and, for a genuine race, the DB's shared GIST exclusion constraint.
- **Alternative Flows:**
  - **A1: The two windows are adjacent, not overlapping** (one ends exactly when the other starts, ignoring buffer/turnover which UC-059 already accounts for separately) → Not a conflict; both are allowed.
  - **A2: The "conflicting" commitment belongs to the same booking being edited** → Excluded from the conflict check; a commitment never conflicts with itself.
- **Postconditions:** A resource's exclusivity holds at the DB level, structurally, not just as a query-time check.
- **Events Triggered:** None.

---

## Customer/Guest Appointment Booking & Extensions Use Cases (M23 Cluster 3)

> Introduced by M23 — Multi-Vertical Scheduling, Cluster 3 (Customer/guest appointment booking + extensions). Depends on Cluster 1 (`Resource`) and Cluster 2 (`Service` extensions, availability engine). See `docs/DOMAIN_MODEL.md` § `RecurringBookingSchedule`/`AvailabilityAlert`/`FutureCommitmentException` and `docs/DATABASE_SCHEMA.md`. Approval throughout: every CAND below is meant to use the service's effective approval policy (UC-055) — `AUTO_CONFIRM` creates `APPROVED`, `MANUAL_APPROVAL` creates capacity-holding `PENDING` with the hold duration (the longest `manualHoldMinutes` among the booking's services, never below 30). A one-off customer or guest booking is born `APPROVED` only when **every** service of the basket resolves to `AUTO_CONFIRM` (`Booking.requestAutoApprovedBooking`); otherwise it is `PENDING` as before (`Booking.requestBooking`). Recurring schedules (UC-070) resolve the mode per schedule (see UC-055).

### **UC-061: Customer Books With a Specific Chosen Staff Member**

- **Actor:** Customer or Guest
- **Endpoint:** `POST /bookings` (guest — public, tenant from the `X-Tenant-Slug` header) or `POST /bookings/authenticated` (customer — JWT `role: CUSTOMER`) (the existing UC-001/UC-002 endpoints; resource-scoped internally per UC-058). Staff booking on a customer's behalf uses `POST /bookings/staff` (UC-108).
- **Preconditions:** Service has a requirement with `selectionMode: CUSTOMER_CHOICE` — typically `STAFF`, but a `ROOM` or `EQUIPMENT` requirement is chosen the same way, and a service can hold several such requirements of one resource type (TD72: booking and availability identify a requirement by its id, so a service whose requirements repeat a type is booked per requirement; the configuration API accepts that since TD72 Story 4, and the dashboard form is built in TD72 Stories 5 to 7). The customer's pick names the requirement it fills (`{ requirementId, resourceId }`), and an id the service does not hold is `422 BOOKING_RESOURCE_REQUIREMENT_UNKNOWN`; the by-type pick was removed in TD72 Story 7.
- **Trigger:** Customer selects the service and is prompted to choose the resource(s) (a staff member, a room, equipment). The prompt is **one booking step per unit** — a flat service is one step with a section per chosen requirement; a legged service (UC-065) gets one step per leg that has a choice; a service whose requirements are all automatic has **no step**.
- **Main Flow:**
  1. Customer sees the list of active resources of that type offering this service (names only) and picks one — nothing is pre-selected.
  2. Calendar shows **only the slots where the picked resource(s) are free** (the existing date/time step, unchanged).
  3. Customer picks a slot; remainder matches UC-001/UC-002.
  4. System locks the chosen resource (not the whole tenant) for the booked window.
- **Alternative Flows:**
  - **A1: Chosen staff member has no availability in the visible range** → Customer goes Back to pick a different one, or picks a later date.
  - **A2: A requirement has no active resource to offer (every resource of its pool is inactive)** → The service cannot be booked: Step 1 shows an inline "service unavailable" message and the flow does not advance (the backend would answer `BOOKING_SERVICE_RESOURCE_TYPE_UNAVAILABLE` at submit).
- **Postconditions:** Booking exists with a resolved resource assignment for the chosen staff.
- **Events Triggered:** `BookingRequested` (unchanged envelope, now implies a resource-scoped slot). When born `APPROVED` under auto-confirm (cluster intro, UC-055), `BookingApproved` is raised instead, with `approvedBy: null` and no `BookingRequested`.

---

### **UC-062: Customer Books Auto-Assigned From a Fungible Resource Pool**

- **Actor:** Customer or Guest
- **Endpoint:** `POST /bookings` (guest — public, tenant from the `X-Tenant-Slug` header) or `POST /bookings/authenticated` (customer — JWT `role: CUSTOMER`)
- **Preconditions:** Service has `resourceRequirements = [{ type: ROOM|EQUIPMENT, selectionMode: AUTO_FUNGIBLE_POOL }]`.
- **Trigger:** Customer selects the service (e.g. "book a court").
- **Main Flow:**
  1. Calendar shows availability aggregated across the whole pool — a slot is open if **any** pool member is free.
  2. Customer picks a slot; system auto-assigns whichever pool resource is free (no identity shown).
  3. Remainder matches UC-001/UC-002.
- **Alternative Flows:**
  - **A1: All pool members already booked for that window** → Slot doesn't appear as available at all.
- **Postconditions:** Booking locks one specific pool resource, invisibly to the customer.
- **Events Triggered:** `BookingRequested`. When born `APPROVED` under auto-confirm (cluster intro, UC-055), `BookingApproved` is raised instead, with `approvedBy: null` and no `BookingRequested`.

---

### **UC-063: Customer Books a Service Configured for System-Auto-Assigned Named Staff**

- **Actor:** Customer or Guest
- **Endpoint:** `POST /bookings` (guest — public, tenant from the `X-Tenant-Slug` header) or `POST /bookings/authenticated` (customer — JWT `role: CUSTOMER`)
- **Preconditions:** Service has `resourceRequirements = [{ type: STAFF, selectionMode: AUTO_ANY }]`.
- **Trigger:** Customer selects the service.
- **Main Flow:**
  1. Customer goes directly to the calendar/slot picker — no staff-selection step (unlike UC-061).
  2. Availability is the union across every active `STAFF` resource offering this service.
  3. Customer picks a slot and submits; system assigns whichever eligible staff member is free.
  4. The booking-submitted view (the details box under "Solicitação enviada!", or "Agendamento confirmado!" when the booking is born `APPROVED`, M23-S11a) reveals the assigned staff member's name (unlike UC-062, where no identity is shown).
- **Alternative Flows:**
  - **A1: More than one staff member is free for the chosen slot** → System selects the one with the least already-locked workload on that tenant-local day; `resourceId` is the stable tie-breaker.
- **Postconditions:** Booking exists with a resolved resource assignment the customer did not choose.
- **Events Triggered:** `BookingRequested`. When born `APPROVED` under auto-confirm (cluster intro, UC-055), `BookingApproved` is raised instead, with `approvedBy: null` and no `BookingRequested`.

---

### **UC-064: Customer Books a Bundled-Resource Appointment**

- **Actor:** Customer or Guest
- **Endpoint:** `POST /bookings` (guest — public, tenant from the `X-Tenant-Slug` header) or `POST /bookings/authenticated` (customer — JWT `role: CUSTOMER`)
- **Preconditions:** Service has `resourceRequirements.length >= 2` (e.g. dentist + chair).
- **Trigger:** Customer selects the service.
- **Main Flow:**
  1. For each `CUSTOMER_CHOICE` requirement, customer picks (e.g. which dentist).
  2. Calendar shows slots where **all** required resources are simultaneously free.
  3. Customer books; system locks every resource in the bundle for the same window.
- **Alternative Flows:**
  - **A1: Chosen staff is free but the auto-assigned equipment isn't** → Slot doesn't appear as available (intersection, not union).
  - **A2: A bundle member becomes unavailable between page load and submit (race)** → System re-validates the whole bundle atomically at submit time; `409 Conflict` — "part of this booking is no longer available."
- **Postconditions:** Booking's resource assignments list every locked resource.
- **Events Triggered:** `BookingRequested`. When born `APPROVED` under auto-confirm (cluster intro, UC-055), `BookingApproved` is raised instead, with `approvedBy: null` and no `BookingRequested`.

---

### **UC-065: Customer Books a Multi-Leg Appointment**

- **Actor:** Customer or Guest
- **Endpoint:** `POST /bookings` (guest — public, tenant from the `X-Tenant-Slug` header) or `POST /bookings/authenticated` (customer — JWT `role: CUSTOMER`)
- **Preconditions:** Service has `legs.length >= 2` (e.g. spa journey).
- **Trigger:** Customer selects the service.
- **Main Flow:**
  1. Customer picks `CUSTOMER_CHOICE` resources per leg where applicable — one picker step per leg that has a choice, headed with the leg name; a leg with only automatic resources has no step.
  2. Calendar shows start times where the **entire chained itinerary** fits — every leg's resource(s) free at that leg's computed sub-window, honoring transition gaps.
  3. Customer books; the booking-submitted view (the details box under "Solicitação enviada!", or "Agendamento confirmado!" when the booking is born `APPROVED`, M23-S11b) shows the full itinerary (per-leg time + resource(s)).
- **Alternative Flows:**
  - **A1: A middle leg's resource(s) become unavailable between page load and submit** → System re-validates the whole chain atomically at submit time; `409 Conflict` — "one part of this journey is no longer available."
- **Postconditions:** One `BookingLine` with a full leg-assignment snapshot.
- **Events Triggered:** `BookingRequested`. When born `APPROVED` under auto-confirm (cluster intro, UC-055), `BookingApproved` is raised instead, with `approvedBy: null` and no `BookingRequested`.

---

### **UC-066: Customer Views a Specific Staff Member's Own Calendar**

- **Actor:** Customer or Guest
- **Endpoint:** `GET /v1/schedule/availability?...` with the chosen staff member passed as a `resourceSelections` entry for the service's `CUSTOMER_CHOICE` requirement (M23-S29 — requirement-aware availability, `docs/API_CONTRACTS.md`). The explicit `resourceId` param (M22-S03) stays a single-resource schedule view that ignores the service's other requirements; the guest/customer flow does not use it.
- **Preconditions:** Tenant has `STAFF`-type resources with `CUSTOMER_CHOICE` on at least one service.
- **Trigger:** Customer picks a staff member in UC-061's picker.
- **Main Flow:**
  1. Customer picks a staff member in the picker (UC-061 step 1).
  2. System shows availability for that staff member's slots of the selected service.
  3. Customer proceeds into UC-061 once a slot is chosen.
- **Alternative Flows:**
  - **A1: Staff member is inactive** → Not offered in the picker.
- **Postconditions:** None (read-only browse).
- **Events Triggered:** None.
- **Deferred:** a public staff directory / professional profile page (the customer picks the professional *first*, then a compatible service) has no screen, route or list endpoint behind it and is not part of M23. The earlier prototype of that page (`08-staff-calendar`) was removed on 2026-10-02.

---

### **UC-067: Customer Books a Variable-Duration Resource Reservation**

- **Actor:** Customer or Guest
- **Endpoint:** `POST /bookings` (guest — public, tenant from the `X-Tenant-Slug` header) or `POST /bookings/authenticated` (customer — JWT `role: CUSTOMER`) — body includes `scheduledAt`, `durationMinutes`; `participantCount` is an independent, always-accepted booking field (UC-068)
- **Preconditions:** APPOINTMENT service has `durationPolicy = CUSTOMER_SELECTED` and a flat resource/bundle requirement (a service with `legs` can never be `CUSTOMER_SELECTED` — UC-052 A2, UC-055 A4).
- **Trigger:** Customer selects an eligible room, court, bay, desk, or equipment service.
- **Main Flow:**
  1. Customer chooses a duration within the service's minimum, maximum, and increment rules (a duration-only step, with the server-quoted total), then a start from the normal availability step, which lists only slots that fit that duration.
  2. System validates the whole interval and the required quantity. (No participant-limit rule exists: `participantCount` is a recorded input only and is never checked against a capacity.)
  3. System quotes the service-level per-increment price (`docs/DATABASE_SCHEMA.md`'s round-up rule), resolves every required resource atomically.
  4. System creates the normal booking under the service's approval policy (born `APPROVED` only when every service of the basket resolves to `AUTO_CONFIRM`, `PENDING` when any resolves to `MANUAL_APPROVAL`: UC-055 and the cluster intro).
- **Alternative Flows:**
  - **A1: Another booking takes any required resource before submission** → `409 Conflict`; customer keeps their chosen criteria and selects another compatible interval.
  - **A2: Interval crosses midnight** → Allowed only when the full span is within the configured maximum and every required resource is open for its own occupied window. Hotel/accommodation stays out of scope.
  - **A3: Fungible requirement has `requiredQuantity > 1`** → System assigns that many distinct eligible units in the same transaction or offers no slot; never partially creates a reservation. `participantCount` is a customer-supplied capacity/attendee-count input only — it never overrides `requiredQuantity`, which stays the service's static configured value.
  - **A4: `serviceIds` (the request basket) contains more than one service that is `durationPolicy = CUSTOMER_SELECTED` and/or carries an active intake schema (UC-068)** → `422 Unprocessable` — at most one such service is allowed per request; a customer-built cart combining multiple variable-duration/intake services in one submission is out of scope (multi-service bookings remain business-configured bundles/journeys, per `docs/discovery/multivertical-booking/multivertical-booking.md` (coworking/rental note)).
  - **A5: `durationMinutes` is omitted for a `CUSTOMER_SELECTED` service** → `422 Unprocessable` (`BOOKING_DURATION_OUT_OF_RANGE`) — no fallback to any service-level default; `Service.durationMinutes` is not authoritative once `durationPolicy = CUSTOMER_SELECTED` (`docs/DOMAIN_MODEL.md`).
- **Postconditions:** The selected span is protected by normal occupancy; fixed-duration services remain unchanged.
- **Events Triggered:** Existing appointment booking events, per the resulting `PENDING`/`APPROVED` state.

---

### **UC-068: Customer Submits Versioned Booking Intake and Attendees**

- **Actor:** Customer or Guest
- **Endpoint:** `POST /bookings` (guest — public, tenant from the `X-Tenant-Slug` header) or `POST /bookings/authenticated` (customer — JWT `role: CUSTOMER`) — body includes `intakeSchemaVersion`, `intakeAnswers`, optional named attendees
- **Preconditions:** Service declares intake fields, participant/count rules, or both.
- **Trigger:** Customer reaches booking review for a service with intake or attendee requirements.
- **Main Flow:**
  1. Customer completes the service's current intake schema (backend `GET /services/:id/intake-schema/public`, exposed by the BFF as `GET /v1/public/services/:id/intake-schema` — active version only, no history; distinct from the staff-facing `GET /services/:id/intake-schema`, M22-S04, which also returns prior versions).
  2. System validates required answers, projects operational values (e.g. pickup address, participant count) into typed booking fields.
  3. System snapshots schema version, answers, consent, and optional named attendees with the submitted booking.
- **Alternative Flows:**
  - **A1: The service form changes while the customer is completing it** → Submission validates against the displayed schema version; a removed/changed field never silently rewrites already-completed answers.
  - **A2: A minor attends** → A responsible authenticated adult may be the booker; no family-account hierarchy implied.
  - **A3: A required intake question or the consent checkbox is left unanswered** → The form validates the displayed schema client-side and shows an inline error on each missing field. If the server rejects anyway (`422 BOOKING_INTAKE_ANSWER_MISSING`), the response names the fields only in `detail`, so the form shows a summary banner without field highlights and keeps every answer.
  - **A4: `serviceIds` contains more than one intake-bearing and/or `CUSTOMER_SELECTED` service** → same `422` rejection as UC-067 A4 — one shared basket-scope rule for both extensions.
  - **A5: `intakeAnswers`/`attendees` are submitted for a service with no active intake schema** → Silently ignored (not persisted, not an error) — the precondition never applied, so there is nothing to validate against.
  - **A6: Staff book on the customer's behalf (UC-108)** → the intake is optional for staff: no required answer, consent, participant count or attendees is demanded (UC-108 A7). Everything above applies to a customer or guest booking unchanged.
- **Postconditions:** Historical bookings remain readable under the form version used at submission.
- **Events Triggered:** None beyond the resulting booking-request event.

---

### **UC-069: Customer Reschedules an Appointment or Reservation**

- **Actor:** Customer, or STAFF | MANAGER acting for the customer (audited)
- **Endpoint:** `PATCH /bookings/:id/reschedule` (existing UC-008 endpoint, extended — see `docs/API_CONTRACTS.md`). Same customer/staff role-dispatch pattern as UC-007/UC-008's `PATCH /bookings/:id/cancel`: the BFF forwards to the backend's `reschedule-customer` route for a `CUSTOMER`-role JWT, `reschedule-admin` for `STAFF`/`MANAGER` — two backend use cases, one public path.
- **Preconditions:** Booking is eligible under its effective per-service reschedule policy, read live at the time of the request (`rescheduleWindowHoursOverride ?? tenant cancellationWindowHours` — there is no separate tenant-level reschedule default; UC-055) — customer path only; a staff override (A3) bypasses this check by design, the same way staff already bypasses the cancellation window.
- **Trigger:** Customer chooses "Reagendar" on an eligible future appointment/reservation.
- **Main Flow:**
  1. System releases the original resource/span and locks the replacement inside one transaction — a losing race (a concurrent booking wins the replacement resource) throws and rolls back the entire attempt, so the release is never actually committed and the booking keeps its original slot (transaction atomicity + the resource_occupancy exclusion constraint's insert-time blocking are what make this safe, not a specific statement order).
  2. System recalculates and displays the new quote — a body-supplied `resourceSelections` entry overrides the default replay of the booking's existing `CUSTOMER_CHOICE` picks (same precedence as `POST /bookings`); a body-supplied `durationMinutes` re-quotes via the same duration/pricing engine as UC-067.
  3. System records an append-only `booking_quote_revisions` row and a link to the prior arrangement.
  4. System notifies the customer after commit (`BookingRescheduled`, extended scope — see `docs/DOMAIN_EVENTS.md`).
- **Alternative Flows:**
  - **A1: Replacement is no longer available** → Original remains intact; customer selects another option.
  - **A2: Bundle/journey** → Every resource/leg revalidated as one atomic change; no partial move possible. Two same-type requirements (TD72) are kept apart: the kept picks are replayed per requirement id, and the reschedule options and the screen's kept picks carry each pick's requirement id and label.
  - **A4: The new start is outside the booking window (M23-S33), customer path only** → `422 BOOKING_SCHEDULED_IN_PAST` / `BOOKING_TOO_SOON` / `BOOKING_TOO_FAR_AHEAD`, by the same rule as UC-001 A9; the original booking is untouched. A staff reschedule (A3) is exempt, like the reschedule-window check (except from the `bookableUntil` cap, M26-S18b, see A3).
  - **A5: The new start is not one the business is open for (TD50)** → `409 BOOKING_SLOT_CLOSED` / `BOOKING_OUTSIDE_BUSINESS_HOURS`, by the same rule as UC-001 A10, customer and staff path alike (a staff reschedule is exempt from the booking window and the reschedule window, not from the hours). The original booking is untouched. The same rule applies to the manager's reschedule from the worklist (UC-077).
  - **A3: Staff policy override** → Staff records reason and actor, but never bypasses capacity, verification, resource exclusivity or the business hours (A5), and never runs the reschedule-window eligibility check (staff acts outside that customer-facing guardrail, same as the existing cancellation-window override). **One exception (M26-S18b): the tenant's `bookableUntil` cap (a saved removal of the `BOOKING` feature) applies to a staff or manager reschedule and to the worklist's RESCHEDULE too**, because a booking moved past the effective date is exactly what the removal guard counts (UC-136 A11): a new end after the boundary is refused with `422 BOOKING_TOO_FAR_AHEAD`, and a worklist entry stays `OPEN`.
- **Postconditions:** Customer never loses the original slot merely because a replacement submit races.
- **Events Triggered:** `BookingRescheduled`.
- **Customer UI (M23-S30, 2026-10-03):** the customer screen changes the date and time only — the booking's `CUSTOMER_CHOICE` picks and duration are kept (shown read-only), so it sends `{ scheduledAt }` and the price never changes; only an `APPROVED` booking inside the reschedule window offers the action. The body-supplied `resourceSelections`/`durationMinutes` remain API capabilities (staff override), not customer-screen features. The screen's inputs come from the `reschedule` block of `GET /bookings/:id` (`docs/API_CONTRACTS.md`): the button shows only while `reschedule` is non-null and now is before its `eligibleUntil`, the day strip and slot list are limited to its `window`, and the kept picks and duration are pinned from it. The A4 window errors, like any other failure after submit, show their catalogue message, clear the chosen slot and reload the list. The booking's own current window shows as unavailable in the slot list (the availability reads are public and do not exclude it) — the same limitation as the staff reschedule.

---

### **UC-070: Customer (or Staff) Manages a Recurring Private Reservation Schedule**

- **Actor:** Authenticated customer, or STAFF | MANAGER acting on their behalf
- **Endpoint:** `POST /recurring-booking-schedules`, `POST /recurring-booking-schedules/:id/end`
- **Preconditions:** Service enables recurrence (`recurrenceEligible`, UC-055) and is an `APPOINTMENT` service with no `legs` and `requiresPickupAddress = false`, whose resource requirements (none, one, or several) all have `requiredQuantity = 1` and can be resolved per occurrence: mode `CUSTOMER_CHOICE`, `AUTO_ANY` or `AUTO_FUNGIBLE_POOL`, or `NONE` only on the unrestricted `LOCATION` (see `docs/DOMAIN_MODEL.md` § `RecurringBookingSchedule`). Shapes: (1) **no resource requirement**, or exactly one unrestricted `LOCATION` requirement with mode `NONE` (the older stored form of the same default) — the default "degenerate" shape, booked against the tenant's single location (TD49-S03); (2) **one** explicit requirement; (3) a **bundle**: two or more such requirements (staff + room, an older location + staff service) — every requirement is checked and held in every occurrence (TD49 Story 0). The caller does not choose the assignment policy: the server derives it from the service — `FIXED_ASSIGNMENT` when any requirement is `CUSTOMER_CHOICE` (the request carries one `resourceSelections` entry per such requirement, naming it by `requirementId` (TD72); the others are resolved per occurrence), otherwise `RESOLVE_PER_OCCURRENCE`. Guest bookings are not eligible. A requirement of quantity above 1, or `legs`, **cannot recur**: A7. The customer form offers all three shapes: for a bundle it shows one pick group per `CUSTOMER_CHOICE` requirement and an info line for each automatic one, and sends one `resourceSelections` entry per pick, naming its requirement by id (TD72: two requirements of one type are told apart by id, shown as "{type} · {label}"; TD49 Story 2). The staff form that creates on a customer's behalf (M23-S19; STAFF and MANAGER, a registered customer chosen first — a guest can never have a recurrence) offers the same three shapes through the same rules and the same request body plus `customerId`, creates directly (no review step), is exempt from the booking window (A10) but not from the past rule, and — because the staff member is the approver — creates an `ACTIVE` schedule even for an approval-required service (step 3).
- **Trigger:** Customer or staff confirms a supported weekly/private recurrence pattern with an explicit end date.
- **Main Flow:**
  1. System validates the term: `endsOn` is required and must fall no later than `startsOn` + the service's maximum term (`Service.bookingPolicy.recurringHorizonDays`, 90-day default). A schedule is a fixed-term commitment, never open-ended — a customer who wants to continue creates a new schedule when the term ends.
  1a. System enumerates the term's occurrences and checks where it starts (M23-S35). A term in which none of the chosen weekdays occurs is refused (A9). For a **customer**, the **first** occurrence — the first start the recurrence actually yields, not the `startsOn` date — must be inside the booking window of a one-off booking (`minBookingAdvanceHours` / `maxBookingAdvanceDays`, a service override can only tighten them; UC-001 A9's rule) — otherwise A10; later occurrences are not window-checked, and the term stays bounded by its own maximum term (step 1). **Staff** acting on a customer's behalf are exempt from the window but never from the past rule. A **renewal** (the request names the customer's previous schedule, keeps its service, weekdays, start time and duration, and starts no later than the day after that schedule ends) skips the window, and drops any occurrence already past, so a renewal made a day late books only the future ones. Anything that does not qualify is simply treated as a new schedule.
  2. System checks every occurrence of the whole term, atomically: working hours and closures first (the same rule availability uses — business hours, the resource's own hours, full and partial closures, openings), then resource conflicts, over every requirement of the service: an occurrence is refused when **any** requirement cannot be satisfied (a picked resource busy or closed; no free resource of an automatic requirement), and the whole request is then rejected. The resources of all requirements are resolved and locked once, and their windows checked in one overlap query. A resource picked for a `CUSTOMER_CHOICE` requirement is stored on the schedule; an automatic requirement is resolved per occurrence, never giving one resource to two requirements in the same occurrence, and requirements that share resources are assigned together exactly (a matching, not a first-come pass), so an occurrence is refused only when no assignment serves every requirement (TD72-S03). Approval replays each stored pick by its requirement id: a pick whose requirement was removed or retyped away is dropped and its requirement asks for a new pick, and a row with no requirement id is never matched by type.
  3. Branches on the service's effective approval mode: `AUTO_CONFIRM` → `RecurringBookingSchedule` created `ACTIVE` directly and every occurrence of the term materialized as a normal linked booking in the same transaction. `MANUAL_APPROVAL` → created `PENDING_APPROVAL` with a snapshotted `approvalHoldExpiresAt`; **no occurrences materialized yet** — staff resolves it once via UC-071; only on approval does it become `ACTIVE` and its occurrences materialize. **A STAFF|MANAGER actor creating on a customer's behalf is the approver (M23-S19, as in UC-108):** for a `MANUAL_APPROVAL` service the schedule is created `ACTIVE` directly, with `approvedByStaffId` = the actor and `approvedAt` set, no hold, and every occurrence materialized in the same transaction; it never waits for UC-071.
  4. **Once `ACTIVE`:** every occurrence is created directly as `APPROVED` regardless of the service's own `defaultApprovalMode` — the standing schedule was already vetted once, at the point it became `ACTIVE`. Materializing a term sends no per-occurrence booking emails (the occurrences raise no `BookingRequested`/`BookingApproved`). A genuinely one-off booking of the same service (UC-061–065) follows the mode instead (UC-055): `AUTO_CONFIRM` approves it directly when every service of the basket resolves to it, `MANUAL_APPROVAL` leaves it `PENDING` — only occurrences generated by an already-`ACTIVE` schedule bypass the mode per occurrence.
- **Alternative Flows:**
  - **A1: An occurrence of the term cannot be honored at creation** → `409 Conflict` (`BOOKING_RECURRING_SCHEDULE_CONFLICT`) whose body lists every affected occurrence as `{ occurrenceStart, reason }`, with `reason` one of `OCCUPIED` (an existing booking or hold), `CLOSED` (a closure or a normally-closed day) or `OUTSIDE_HOURS` (outside the business's or the resource's working hours); occupancy and hours violations are returned together in one list so the customer can fix the pattern in one round. No partial schedule exists (checked before either branch above).
  - **A2: Customer skips/reschedules one occurrence, or ends** → An occurrence is its linked booking (M23-S08): skipping is that booking's ordinary cancel and rescheduling is its ordinary reschedule, so the tenant's cancellation and reschedule windows apply exactly as for a one-off booking, and there is no separate schedule-side exception record. Ending the schedule (by the customer, or by staff on their behalf) cancels every future occurrence. Only applies once `ACTIVE`: ending a `PENDING_APPROVAL` (or already `CANCELLED`/`ENDED`) schedule is refused with `409 BOOKING_RECURRING_SCHEDULE_NOT_ACTIVE`. There is no customer-side withdrawal of a pending request; it resolves only by a staff decision (UC-071) or by expiry (A5). The customer receives one email saying the schedule was ended and its future occurrences cancelled, worded for who ended it; the cancelled occurrences send no cancellation email of their own (neither to the customer nor to the managers), so ending a schedule never produces one email per occurrence. A single occurrence cancelled on its own still sends the ordinary booking-cancelled emails.
  - **A2b: A bundle schedule (two or more requirements) is managed like any other** (TD49 Story 1): each occurrence's booking holds one resource per requirement, so skipping, rescheduling or ending releases or moves every one of them, and a bulk reassign of the customer's fixed pick (UC-073) updates the schedule's assignment once every future occurrence holds the new resource.
  - **A3: A later resource/configuration change makes a commitment invalid.** After the schedule is `ACTIVE`, each occurrence is an ordinary booking, so UC-073 covers it like any other (today: a resource deactivation). Between creation and approval of a `PENDING_APPROVAL` schedule nothing is materialized yet, so the change is caught by UC-071's re-check and refuses the approval (UC-071 A3); the system never silently double-books or moves the customer.
  - **A4: The resource(s) are already at `MAX_ACTIVE_SCHEDULES_PER_RESOURCE`/`MAX_ACTIVE_RESOLVE_PER_OCCURRENCE_SCHEDULES_PER_SERVICE` (50 each)** — the per-resource cap counts each resource picked for a `CUSTOMER_CHOICE` requirement (a `FIXED_ASSIGNMENT` schedule, a mixed bundle included); the per-service cap counts `RESOLVE_PER_OCCURRENCE` schedules → `409 Conflict` with its own code, `BOOKING_RECURRING_SCHEDULE_CAP_REACHED`, and no `conflicts` list (unlike A1).
  - **A5: `PENDING_APPROVAL` request reaches `approvalHoldExpiresAt` with no staff decision** → System auto-cancels it, `cancellationReason = APPROVAL_EXPIRED`, the same mechanic a single manual-approval booking's hold uses (TD51, `ExpireBookingHoldsJob`: a `PENDING` booking whose resource hold passes without a staff decision is cancelled by the system with `cancellationReason = APPROVAL_EXPIRED`, its slot released, and the customer sent the `BOOKING_APPROVAL_EXPIRED_CUSTOMER` email instead of the generic cancellation; managers get none; the booking detail shows "Solicitação expirada" with "Sistema" as the actor). The customer receives an email saying the request expired unanswered, that nothing was booked, and that they may request again (a different email from a staff rejection, UC-071 step 4).
  - **A6: The end date is unacceptable** → no schedule is created. `endsOn` missing → `400` (request validation). `endsOn` before `startsOn` → `422` `BOOKING_RECURRING_SCHEDULE_INVALID_DATE_RANGE`. `endsOn` later than `startsOn` + the maximum term → `422` `BOOKING_RECURRING_SCHEDULE_TERM_EXCEEDED`, carrying the limit (`maxTermDays`, `latestEndsOn`). An `endsOn` equal to `startsOn` is allowed.
  - **A7: The service is not eligible for recurrence** (not an `APPOINTMENT`, recurrence not enabled, requires a pickup address, has `legs`, a requirement with `requiredQuantity` other than 1, or a `NONE` requirement that is not the unrestricted `LOCATION`) → `422 Unprocessable Entity`, code `BOOKING_RECURRING_SCHEDULE_INELIGIBLE_SERVICE` (one code for all of these reasons; they differ only in the message, whose copy in `errors.json` is worded to fit every one of them); no schedule is created. A missing pick for a `CUSTOMER_CHOICE` requirement is a different refusal: `422` `BOOKING_RESOURCE_SELECTION_REQUIRED`. The customer form's service list and the service editor apply the same rule up front (the form adds one web-only exclusion, a customer-chosen duration), so this answer should be unreachable from the UI.
  - **A8: STAFF creates on a customer's behalf without a valid `customerId`** (missing, unknown in this tenant, or the actor is not an active staff member) → `404 Not Found` (`BOOKING_CUSTOMER_NOT_FOUND`); no schedule is created.
  - **A9: The term has no occurrence** (none of the chosen weekdays falls between `startsOn` and `endsOn`) → `422` `BOOKING_RECURRING_SCHEDULE_NO_OCCURRENCES`; no schedule is created, so there is never a schedule without bookings.
  - **A10: The first occurrence is outside the booking window** (customer actor, new schedule) → `422` `BOOKING_SCHEDULED_IN_PAST` (it has already started), `BOOKING_TOO_SOON` (inside the minimum notice) or `BOOKING_TOO_FAR_AHEAD` (beyond the maximum days ahead), checked in that order; no schedule is created. A start in the past is refused for staff too. A renewal whose every occurrence is already past is refused with `BOOKING_SCHEDULED_IN_PAST`.
  - **A11: A renewal reference that is not the customer's own** (`renewsScheduleId` unknown in the tenant, or another customer's) → `404` `BOOKING_RECURRING_SCHEDULE_NOT_FOUND`, never an exemption. The reference is not stored.
  - **A12: An `AUTO_CONFIRM` schedule is materialized for a customer who has no phone on file** → `422` `BOOKING_CUSTOMER_PHONE_NOT_SET` (the same shared materialization step UC-071 uses on approval); no schedule is created.
  - **A13: The schedule is about to end** (M23-S21) → once a day, in each tenant's own 06:00–06:29 window, the system finds `ACTIVE` schedules whose `endsOn` is exactly `settings.booking.recurringRenewalReminderDays` (N) days away and e-mails the customer once, in the tenant's language, with a link that opens the creation form pre-filled from that schedule (`…/my-account/recurring-schedules/new?renewFrom=<id>`). N is 0–30, default 7, and `0` turns the reminder off. A schedule whose whole term is no longer than N, one that is not `ACTIVE`, and one whose customer already holds a successor (another `ACTIVE` or `PENDING_APPROVAL` schedule for the same service starting on or after its `endsOn`) is not reminded. The list and the by-id read carry `renewable` for the same window (an `ACTIVE` schedule with `today ≤ endsOn ≤ today + N`, or an `ENDED` one, with no successor), which the client uses to offer "Renovar". Rule: `docs/BUSINESS_LOGIC_REFERENCE.md` § Renewal window and reminder.
- **Postconditions:** Recurrence is a fixed-term commitment, not a best-effort reminder, once `ACTIVE`; once `endsOn` has passed a scheduled job moves it to `ENDED` (no event, nothing to cancel), and every occurrence it holds was checked when it was created. A `PENDING_APPROVAL` request is not yet a commitment and blocks no one else's booking beyond the resource-conflict check already performed at request time.
- **Events Triggered:** `RecurringBookingScheduleCreated` (`AUTO_CONFIRM`, or a `STAFF|MANAGER` actor creating it on a customer's behalf for any service, since the staff member is the approver) or `RecurringBookingScheduleApprovalRequested` (a customer's own `MANUAL_APPROVAL` request) at creation; `RecurringBookingScheduleEnded`. The materialized occurrences raise no booking events of their own (step 4). Emails (M23-S28): `Created` → the customer's confirmation (service, weekdays and time, first and last date; also when staff created the schedule on their behalf); `ApprovalRequested` → an alert to the tenant's managers, nothing to the customer; `Ended` → the customer, as described in A2. The renewal reminder (A13) is a cron-published Command, `RecurringScheduleRenewalDue`, not a domain event; it goes to the customer only.

---

### **UC-071: Staff Approves or Rejects a Recurring Schedule Request**

> Closes a `MANUAL_APPROVAL` bypass loophole: without this UC, a customer could evade a service's review gate entirely by requesting a recurring schedule instead of a one-off booking (create, let one occurrence generate, cancel — repeatable at will).

- **Actor:** STAFF | MANAGER
- **Endpoint:** `POST /recurring-booking-schedules/:id/approve`, `POST /recurring-booking-schedules/:id/reject`
- **Preconditions:** `RecurringBookingSchedule` exists, `status = PENDING_APPROVAL`.
- **Trigger:** A request reaches `PENDING_APPROVAL` through UC-070 and appears in staff's approval queue. The built surface is the existing manual-approval-appointment queue; UC-098's guest-class-reservation queue (planned, not built — Classes section) is a future sibling of the same kind, not a surface that exists today.
- **Main Flow:**
  1. Staff reviews the request: customer, service, recurrence pattern, and resolved/eligible resource(s).
  2. Staff approves or rejects in one action.
  3. On approval: the service is read as it is now and must still be eligible and still yield the assignment policy the schedule was accepted under (an edit made while the request waited refuses the approval with `BOOKING_RECURRING_SCHEDULE_INELIGIBLE_SERVICE`; a stored pick is replayed only onto the requirement it was made for, so a `CUSTOMER_CHOICE` requirement the edit left without a pick — removed, or replaced by a new one of the same type — refuses it with `422` `BOOKING_RESOURCE_SELECTION_REQUIRED` naming that requirement's label, and a pick whose requirement was retyped is refused as a new request with it would be; the old resource is never attributed to another requirement), then the working-hours-and-closures check and the occupancy check run again over the whole term, atomically, for every requirement (UC-070 A1's rule). Occurrences that have already started by the time of approval are skipped first (they are neither checked nor booked; the window is not re-checked, the staff/manager decision is theirs), and an approval with none left in the future is refused (A4). If every remaining occurrence still passes, the schedule transitions to `ACTIVE`, `approvedByStaffId`/`approvedAt` are set, and every occurrence of the term is materialized as a linked booking in the same transaction (UC-070's `AUTO_CONFIRM` branch, from this point forward). If any occurrence no longer passes (a closure was added, or a slot was taken, while the request waited), the approval is refused as a whole — see A3.
  4. On rejection: schedule transitions to `CANCELLED`, `cancellationReason = APPROVAL_REJECTED`. No occurrences were ever materialized, so nothing to release. The customer receives an email saying the request was not accepted and nothing was booked; it never names the staff member who decided.
- **Alternative Flows:**
  - **A1: Request was already resolved by another staff member before this decision commits (race)** → `409 Conflict` (`BOOKING_RECURRING_SCHEDULE_NOT_PENDING_APPROVAL`); the request is shown as already resolved and nothing changes.
  - **A2: `approvalHoldExpiresAt` passes before staff decides** → UC-070 A5's expiry worker resolves it first; this action is no longer available. Approve also refuses a request whose hold has passed even if the worker has not run yet (`409`, same code), so the worker's schedule only delays the cleanup.
  - **A3: An occurrence no longer passes at approval** → `409 Conflict` (`BOOKING_RECURRING_SCHEDULE_CONFLICT`) whose body lists every affected occurrence as `{ occurrenceStart, reason }` exactly as UC-070 A1 does. Nothing is created and no UC-073 worklist entry is raised (a worklist entry needs an existing booking, and no occurrence was created); the request stays `PENDING_APPROVAL`, so staff can reject it or let it expire, and the customer requests again.
  - **A4: Every occurrence of the term has already started** → `422` `BOOKING_SCHEDULED_IN_PAST`; nothing is created and the request stays `PENDING_APPROVAL`, so staff can reject it or let it expire.
  - **A5: The customer has no phone on file** → `422` `BOOKING_CUSTOMER_PHONE_NOT_SET` (the shared materialization step also checks it); nothing is created and the request stays `PENDING_APPROVAL`.
- **Postconditions:** A request is never left in `PENDING_APPROVAL` past its hold deadline, and never becomes a standing commitment without an explicit staff decision (or expiry).
- **Events Triggered:** `RecurringBookingScheduleCreated` (approval) or `RecurringBookingScheduleRejected` (rejection/expiry). The materialized occurrences raise no booking events of their own (UC-070 step 4). Emails (M23-S28): approval sends the customer the same confirmation as UC-070 `AUTO_CONFIRM`; rejection and expiry send the customer their respective emails (step 4, UC-070 A5).

---

### **UC-072: Authenticated Customer Creates an Availability Alert**

- **Actor:** Authenticated customer
- **Endpoint:** `POST /availability-alerts`
- **Preconditions:** Service permits alerts (`availabilityAlertEligible`, UC-055) and has availability criteria the customer can express.
- **Trigger:** Customer clicks "Avise-me quando abrir" on the booking flow's calendar step (shown whenever the basket holds exactly one service and that service is alert-eligible, in every state of the step — with or without slots, while loading, after an error).
- **Main Flow:**
  1. System opens the alert page (`/[slug]/booking/availability-alert`) — a page of the booking flow itself, branded like it, whose form is shown only to a logged-in customer (a guest sees a login-required card) — prefilled from the flow: the service, the resource pick (shown read-only, and only for a flat service with exactly one pick) and the duration. No participant count is carried — matching ignores it, and it is only known after the calendar step.
  2. Customer sets the matching criteria — either a finite absolute range or a weekly local-time preference — and saves.
  3. System stores an expiring alert attached to that customer without reserving anything, and shows a confirmation with a "Voltar ao site" action.
  4. When a bookable slot that the customer can actually select on the booking page starts inside the alert's acceptable window, system records one deduplicated email notification attempt for that alert/window and marks the alert notified (M23-S07). A slot is found two ways: right away when a booking is cancelled, rejected or rescheduled, and by a daily sweep for capacity that opens with no booking event (the booking window reaching a date, a manager extending hours or adding a resource). An alert for a date beyond the booking window waits and is matched the day the date becomes selectable, so an alert may live up to 365 days.
- **Alternative Flows:**
  - **A1: Unauthenticated visitor** → The "Avise-me quando abrir" button links to the alert page; with no session the page shows a login-required card instead of the form, and after login/account creation the visitor lands on the same alert page, prefilled as in the main flow.
  - **A3: Service not alert-eligible, a basket of several services, or the customer already holds 10 active alerts** → The button is not shown for an ineligible service or for a basket of more than one service (an alert is for exactly one service); a customer at the cap sees `BOOKING_ALERT_CAP_REACHED` on save and is pointed to "Meus avisos" to cancel one. A range that ends in the past is refused (`BOOKING_ALERT_CRITERIA_INVALID`). On a service whose duration the customer chooses (`CUSTOMER_SELECTED`), a missing or out-of-range `durationMinutes` is refused with `BOOKING_DURATION_OUT_OF_RANGE` (M23-S34) — the availability engine needs a valid duration, so such an alert could never match; a fixed-duration service is unaffected.
  - **A4: Legged, bundled or multi-pick service** → The alert page shows no resource field and a note; nothing is sent as `preferredResourceId`, so the alert matches when the whole journey or bundle fits with any resources (an alert holds one preferred resource and a journey has one per leg).
  - **A2: Alert expires, is cancelled, or was already notified for the matching window** → No new notification is sent and no capacity is held.
- **Postconditions:** Alert is an intent only; customer still books normally after notification.
- **Events Triggered:** `AvailabilityAlertCreated`, later `AvailabilityAlertMatched`/`Expired`/`Cancelled`.

---

### **UC-073: System Identifies and Queues a Future Commitment Exception**

- **Actor:** System
- **Preconditions:** A future materialized booking or standing recurrence is affected by a committed resource, hours, closure, or schedule change — **excluding** a manager-initiated range cancellation (Cluster 4), whose own step is already that change's explicit, audited resolution. This covers a change *nobody explicitly reviewed per-session*: a resource deactivation, an hours reduction, or a side effect of an otherwise-unrelated config edit.
- **Trigger:** A resource is deactivated (UC-047, or the UC-048 cascade), closed/maintained, its hours shrink, or a schedule change affects a future commitment. Only resource deactivation has a wired caller as of M23-S08.
- **Main Flow:** System creates one idempotent manager-owned worklist entry per affected commitment — a future `PENDING`, `INFO_REQUESTED` or `APPROVED` booking occupying the resource; a recurring schedule's occurrences are bookings and are covered individually, so a schedule has no entry of its own — records the impact (the deadline is the booking's own start), and calculates eligible resource alternatives (advisory: stored when the entry is raised, and **recomputed on every read of an open entry** — M23-S14 — so a resource reactivated or a slot freed since then shows up). It never changes the booking itself.
- **Alternative Flows:**
  - **A1: The same unresolved impact already has an open worklist entry** → Update/reuse that entry; never create duplicate manager work.
  - **A2: No safe alternative exists** → The item remains open with an explicit "no compatible alternative" result; the manager reschedules or cancels in UC-077 (the dashboard disables **Reatribuir** for such an item — there is nothing to move to — and the API's `keep`/dismiss exist but are not offered, see UC-077's note).
- **Postconditions:** Existing commitments are never silently invalidated or automatically moved; UC-077 is the only resolution flow.
- **Events Triggered:** `FutureCommitmentExceptionRaised` per affected booking, and `ResourceDeactivationImpactRaised` once per deactivation (manager email only; see UC-047).

---

### **UC-074: Staff or Manager Marks an Appointment as No-Show**

- **Actor:** STAFF | MANAGER (marking); MANAGER only (A3 correction)
- **Endpoint:** `POST /bookings/:id/no-show` (optional `reason`), `POST /bookings/:id/no-show/correct` (A3)
- **Preconditions:** The appointment is `APPROVED` and its scheduled end time has passed; the booking is not already terminal.
- **Trigger:** Staff or manager closes the appointment outcome and confirms the customer did not attend.
- **Main Flow:**
  1. System transitions the appointment to terminal `NO_SHOW` and appends an auditable status transition.
  2. System publishes `BookingNoShow` through the transactional outbox.
  3. Notification Context sends an email using the booking contact snapshot, retrying delivery independently if needed. *(Delivered by M23-S25; M23-S09 ships the transition, the audit row and the event with an audit-log-only consumer.)*
- **Alternative Flows:**
  - **A1: Appointment has not ended** → `422 Unprocessable` (`BOOKING_NOT_YET_ENDED`). A booking still `PENDING`/`INFO_REQUESTED` is also `422` (`BOOKING_INVALID_TRANSITION`).
  - **A2: Booking is already terminal** → `409 Conflict` (`BOOKING_ALREADY_TERMINAL`) — a manager correction follows the correction flow instead.
  - **A3: Manager corrects a mistaken no-show** → Manager-only. The only accepted corrected status is `COMPLETED`; System appends a correction transition with actor, reason (required), and timestamp, completes the booking with each line's actual price defaulting to its booked price, and publishes `BookingCompleted` (not `BookingNoShow` again). Loyalty is awarded by that event.
- **Postconditions:** No loyalty points are awarded for `NO_SHOW`; no completion event is emitted for the no-show outcome. `NO_SHOW` is part of the booking state machine in `CLAUDE.md` §5.
- **Events Triggered:** `BookingNoShow`, or the correction/resulting completion event.

---

### **UC-075: System Bootstraps a New Tenant From a Preset**

- **Actor:** Manager, during tenant onboarding
- **Endpoint:** `POST /onboarding/bootstrap` *(planned — M24-S21; not built yet, no controller exists in the backend or BFF)*
- **Preconditions:** Tenant has no published scheduling configuration and the manager has supplied every minimum answer for a supported preset.
- **Trigger:** Manager confirms a business preset and its minimum answers.
- **Main Flow:**
  1. System creates the tenant's default `LOCATION` resource (if the Cluster 1 backfill hasn't already run for this tenant — normally it has, since this UC only applies to a genuinely new tenant).
  2. System creates services, resources/pools, and working hours in dependency order.
  3. System creates service policies.
  4. **Presets A/B/C/G only in this cluster** — a purely-appointment preset completes here. **SESSION presets (D/E/F) additionally create the first `ClassScheduleTemplate`(s) once Cluster 4 ships** — not actionable until then.
  5. System shows the generated configuration as an editable review.
- **Alternative Flows:**
  - **A1: A mixed preset (e.g. Preset F, appointment + session)** → May create more than one service family in the same bootstrap; the session half is inert until Cluster 4 ships.
  - **A2: Invalid minimum answers** → Returns to the relevant wizard step.
  - **A3: Bootstrap failure at any point** → Rolls back the whole configuration; no partially configured tenant is ever published.
- **Postconditions:** Tenant has at least one valid bookable-service configuration without requiring a circular resource/service setup.
- **Events Triggered:** `TenantSchedulingBootstrapped` after the complete configuration commits.

---

### **UC-076: Customer Manages an Availability Alert**

- **Actor:** Authenticated customer
- **Endpoint:** `GET /availability-alerts`, `GET /availability-alerts/:id` (one alert, whatever its status while it is retained — finished alerts are deleted 90 days after expiry; M23-S42), `PATCH /availability-alerts/:id`, `DELETE /availability-alerts/:id`
- **Preconditions:** Customer owns at least one availability alert for the tenant (an active one to edit or cancel; a finished one is still readable as history).
- **Trigger:** Customer opens "Meus avisos."
- **Main Flow:**
  1. Customer opens "Meus avisos" and views their alerts: the active ones first, then the notified and expired ones as history. A cancelled alert is no longer shown to the customer (list, count and detail alike).
  2. Customer opens an alert's detail page and cancels it from the action pane, after a confirmation page — the same pattern as cancelling a booking (`bookings/[id]` → `bookings/[id]/cancel`). *(Editing criteria or expiry is supported by the API — `PATCH /availability-alerts/:id` — but not offered in the UI yet; to change criteria the customer cancels and creates a new alert from the booking flow, M23-S31.)*
  3. System expires alerts automatically and sends at most one deduplicated notification per matching availability window.
- **Alternative Flows:**
  - **A2: Edit that sets an invalid duration** → On a `CUSTOMER_SELECTED` service, a `PATCH` that sets `durationMinutes` to an out-of-range value, or clears it with `null`, is refused with `BOOKING_DURATION_OUT_OF_RANGE` (M23-S34); a `PATCH` that does not send `durationMinutes` is not re-validated.
  - **A1: Alert already notified or expired** → Remains visible as history but cannot be edited/reactivated; customer creates a new alert instead. An `ACTIVE` alert whose `expiresAt` has passed counts as expired before the expiry job runs: the customer views show it as history, and a cancel or edit of it is refused with `409 BOOKING_ALERT_NOT_EDITABLE` (M23-S43). A `409` on cancel returns the customer to the list, where the alert already sits under history. Finished alerts (notified, expired, cancelled) are deleted automatically 90 days after their expiry date (M23-S06).
- **Postconditions:** Alerts remain non-reserving customer intent; every notification attempt is auditable. An alert is never auto-cancelled just because the customer's underlying need was met through a different channel — independent intents by design.
- **Events Triggered:** `AvailabilityAlertUpdated`/`AvailabilityAlertCancelled`/`AvailabilityAlertExpired`.

---

### **UC-077: Manager Resolves a Future Commitment Exception**

- **Actor:** MANAGER
- **Endpoint:** `GET /scheduling-exceptions`, `POST /scheduling-exceptions/resolve`, `POST /scheduling-exceptions/dismiss` (both take `exceptionIds[]`)
- **Preconditions:** An open UC-073 worklist item exists and the manager can view the affected commitment.
- **Trigger:** A resource/hours change affects a future booking.
- **Main Flow:**
  1. Manager reviews the impact and any safe alternatives (current at the moment of the read) on an open worklist item.
  2. Manager explicitly chooses (from the "Reservas a resolver" screen, or, per booking, from the decision panel on the detail of a booking that has an open entry, M23-S46 — the same reassign, reschedule and cancel flows): keep, reassign (same time, another resource — an explicit target or "any free one"), reschedule (a manager-chosen new time, applied immediately; a confirmed booking only, one entry at a time), or cancel. Keep, reassign, cancel and dismiss can be applied to many entries at once. **The "Reservas a resolver" screen (M23-S14) offers only reassign, reschedule and cancel:** a booking on a deactivated resource has nobody left to perform it, so "keep" and "dismiss" would only hide a booking that cannot happen. Both remain on the API (`resolutionType: KEEP`, `POST /scheduling-exceptions/dismiss`) and `A2`/`A3` below still use them; a mistaken deactivation is undone by reactivating the resource (`A3`), not by keeping the entry. While the decision is pending the dashboard shows no action buttons on that booking (queue card or detail): every action is taken in the worklist, which closes the entry in the same step.
  3. System records the decision, actor and reason after the chosen change commits. The customer hears about the result through the resulting booking event's email (`BookingCancelled`, `BookingRescheduled`, or, for a reassign, `BookingResourceReassigned`, one email per moved booking); no notification outcome is recorded.
- **Alternative Flows:**
  - **A1: A proposed reassignment/reschedule becomes unavailable at commit (race)** → Revalidated at commit time; if now unavailable, the worklist stays open and the original commitment remains intact. A bulk action is best-effort per booking: each is its own transaction, the ones that fail stay `OPEN` and are reported back, the rest are resolved.
  - **A1b: A proposed reschedule is closed (TD50)** → A reschedule to a time the business is not open for is refused like any other unavailable target: that entry stays `OPEN` with `errorCode` `BOOKING_SLOT_CLOSED` or `BOOKING_OUTSIDE_BUSINESS_HOURS`, the booking is unchanged, and the manager picks another time or cancels. There is no worklist exemption. A reassign keeps the booking's time and is not checked against the hours.
  - **A2: Item is genuinely resolved or non-impacting** → Manager may dismiss it with a reason, instead of choosing one of the four actions above.
  - **A2b: Two requirements of one resource type (TD72)** → The resource a worklist entry is about sits on one requirement of the booking, so a REASSIGN draws its candidates from **that requirement's** pool, never from a resource the booking already holds for another requirement, and leaves the booking's other resources where they are. The entry shows the requirement's label so two same-type resources can be told apart, and the customer's `BookingResourceReassigned` email names the item that changed ("<rótulo>: <recurso>") when the new resource is disclosed and the moved resource filled one requirement.
  - **A3: The source resource is reactivated (UC-049)** → The system dismisses every still-`OPEN` entry of that resource itself (reason `RESOURCE_REACTIVATED`); no manager action and no booking change.
  - **A4: The booking stops needing a decision on its own (M23-S48)** → In the same transaction as the change, the system dismisses every still-`OPEN` entry of the booking whose source resource the booking no longer occupies: the booking was cancelled (by the customer, by staff, from the worklist), rejected, or ended with its recurring schedule (reason `BOOKING_NO_LONGER_ACTIVE`, every entry), or it was rescheduled or approved onto other resources (reason `RESOURCE_NO_LONGER_USED`, only the entries whose resource it left). No manager action; the actor is the system (`resolvedByStaffId` is `null`). The entry a manager selected in the worklist is still resolved by that manager. A bulk cancel ticking several entries of one booking reports all of them as resolved.
- **Postconditions:** No future commitment is silently moved or invalidated.
- **Events Triggered:** `FutureCommitmentExceptionResolved`/`Dismissed` and any resulting booking event.

---

## Classes/Sessions Use Cases (M24 Cluster 4)

> ⚠️ **Planned, not built:** every use case in this section (UC-078 – UC-107 and the class parts of earlier UCs; UC-108 and UC-109, the last two headings below, are the exceptions: UC-108 shipped in M23-S39/S40 as `POST /bookings/staff`, and UC-109 shipped in TD56-S03 as `GET /v1/public/services/by-slug/:publicSlug`) is a target design for the M24 plan; no controller for any of its endpoints (`/class-schedule-templates`, `/class-sessions`, `/class-session-bookings`, `/recurring-enrollments`, `/class-access-contracts`, `PATCH /services/:id/guest-access-policy`) exists in the backend or BFF yet. The Classes & Sessions section of `docs/API_CONTRACTS.md` carries the same marker.

> Introduced by M24 — Multi-Vertical Scheduling, Cluster 4 (Classes/Sessions), the final and largest cluster. Depends on Clusters 1–3. See `docs/DOMAIN_MODEL.md` § `ClassScheduleTemplate`/`ClassSession`/`ClassSessionBooking`/`RecurringEnrollment`/`ClassAccessContract` and `docs/DATABASE_SCHEMA.md`. This cluster also completes UC-056's SESSION branch (`Service.classResourceSlots` becomes actionable) and UC-058's forward-referenced class-template availability check, and delivers UC-075's Presets D/E/F.

### **UC-078: Staff/Manager Configures a Session Service's Guest Access Policy**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `PATCH /services/:id/guest-access-policy`
- **Preconditions:** Service exists, `bookingModel = SESSION`.
- **Trigger:** Staff configures whether and how guests (non-contract customers) can book this SESSION service.
- **Main Flow:**
  1. Staff toggles `guestAccessEnabled` (default off — authenticated access via `ClassAccessContract` is the SESSION default).
  2. Staff picks `guestTrialPolicy`: `NONE` or `FIRST_FREE_PER_EMAIL`.
  3. System saves both fields on `Service`. Per-session non-member capacity (`trialSlots`) is configured per class-schedule-template instead (UC-079/UC-083).
- **Alternative Flows:**
  - **A1: Staff disables `guestAccessEnabled` with `PENDING_APPROVAL`/`PENDING_EMAIL_VERIFICATION` guest reservations already in flight** → Existing in-flight reservations are honored to their natural conclusion; only new guest requests are blocked going forward.
- **Postconditions:** UC-097's guest-verification flow and UC-098's approval flow have a real, staff-set configuration to read.
- **Events Triggered:** None.

---

### **UC-079: Staff/Manager Creates a Recurring Class Schedule Template**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `POST /class-schedule-templates`
- **Preconditions:** Service exists with `bookingModel = SESSION`.
- **Trigger:** Staff sets up the class's recurring pattern.
- **Main Flow:**
  1. For each slot in the service's already-declared eligible pool (UC-056 step 3), staff picks exactly one resource — the picker only ever shows that pool's members.
  2. Staff sets a recurrence rule (days of week, start time — duration comes from `Service.durationMinutes`).
  3. Staff sets `capacity` and, when the service has `guestAccessEnabled`, `trialSlots` (default 0).
  4. System creates the `ClassScheduleTemplate`, `isActive = true`.
  5. System (async) begins generating `ClassSession` rows on the rolling horizon (UC-081).
- **Alternative Flows:**
  - **A1: Chosen resources already committed to an overlapping template** → `409 Conflict`.
  - **A2: A chosen resource already has an `APPROVED` appointment `Booking` or active `RecurringBookingSchedule` matching the new recurrence** → `409 Conflict`, listing the conflicting commitment(s); staff must resolve before the template can be created.
  - **A3: Requested `capacity` exceeds the lowest `maxCapacity` ceiling among the template's `ROOM`/capacity-bearing `EQUIPMENT` resources** → `422 Unprocessable`.
  - **A4: A chosen resource already has `MAX_ACTIVE_TEMPLATES_PER_RESOURCE` (50) active templates** → `409 Conflict`, naming the resource.
- **Postconditions:** Template active; sessions begin appearing on the booking calendar.
- **Events Triggered:** None.

---

### **UC-080: Staff/Manager Edits or Deactivates a Template**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `PATCH /class-schedule-templates/:id`, `DELETE /class-schedule-templates/:id`
- **Preconditions:** Template exists.
- **Trigger:** Staff changes the recurrence, resources, default capacity, or `trialSlots`, or turns the template off.
- **Main Flow:**
  1. Staff edits the template.
  2. System applies the change only to future, not-yet-generated sessions — already-materialized sessions are untouched.
  3. Deactivating stops future generation; existing future sessions remain bookable unless separately cancelled (UC-084).
- **Alternative Flows:**
  - **A1: Staff wants existing future sessions to also change** → Out of scope; edit each `ClassSession` individually (UC-083) or cancel and recreate.
  - **A2: New default capacity is below the `reservedCount` of one of the template's own already-materialized, not-yet-started sessions** → `409 Conflict`; directs staff to resolve those sessions individually via UC-083 first.
- **Postconditions:** Template reflects new config; historical/already-generated sessions unaffected.
- **Events Triggered:** None.

---

### **UC-081: System Generates Upcoming Class Sessions**

- **Actor:** System (scheduled job — same shape as the existing loyalty-expiry cron)
- **Preconditions:** At least one active `ClassScheduleTemplate` exists.
- **Trigger:** An idempotent rolling-horizon generation job runs every 15 minutes. Platform default horizon 90 days; a service may configure a shorter one.
- **Main Flow:**
  1. For each active template, system computes the next occurrence(s) within the horizon not yet materialized.
  2. System creates a `ClassSession` per occurrence, snapshotting `resourceIds`/`capacity`/`trialSlots` from the template.
  3. Idempotency: a `(templateId, startTime)` uniqueness check prevents double-generation on retry.
- **Alternative Flows:**
  - **A1: The worker fails or misses a run** → The next run recomputes the complete target horizon, skips already-materialized keys, retries safely, records an operational failure/metric. No duplicate session.
  - **A2: A resource is closed or outside its hours for that occurrence** → Session is not generated.
  - **A3: A resource has an overlapping approved appointment** → Rejected by the shared `resource_occupancy` constraint; staff resolves the existing commitment.
- **Postconditions:** `ClassSession` rows exist far enough ahead for customers to book into.
- **Events Triggered:** None.

---

### **UC-082: Staff/Manager Views a List of Upcoming Class Sessions**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `GET /class-sessions?scope=mine|all&from=&to=`
- **Preconditions:** At least one active template has generated future sessions.
- **Trigger:** Staff opens "Turmas."
- **Main Flow:**
  1. System lists upcoming sessions grouped by day (today first), each showing service name, time, resources, and `capacity - reservedCount` remaining seats.
  2. Defaults to "my turmas" for STAFF (sessions where one of their own `Resource`-wrapped rows is in `resourceIds`) vs. "all turmas" for MANAGER — same spirit as Agenda's queue scope.
  3. Selecting a session opens its roster and applicable actions (UC-083, UC-084, UC-098, UC-101).
  4. A secondary link leads to template CRUD (UC-079/080), a config action, not a daily one.
- **Alternative Flows:**
  - **A1: No upcoming sessions** → "Nenhuma turma nos próximos dias."
- **Postconditions:** None (read-only).
- **Events Triggered:** None.

---

### **UC-083: Staff/Manager Overrides a Single Session's Capacity or Resources**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `PATCH /class-sessions/:id`
- **Preconditions:** `ClassSession` exists, `status = SCHEDULED`.
- **Trigger:** Staff needs a one-off change (e.g. instructor injury caps today's class lower, or swaps the room).
- **Main Flow:**
  1. Staff edits the session's `capacity`, `trialSlots`, and/or `resourceIds`.
  2. System validates the new resource(s) are free for the window (if changed).
  3. System saves — this instance only; the template is untouched.
- **Alternative Flows:**
  - **A1: New capacity < current `reservedCount`** → `409 Conflict` — confirmed/pending guests are never silently demoted or cancelled.
  - **A2: New capacity exceeds the lowest `maxCapacity` ceiling among the session's resources** → `422 Unprocessable`.
- **Postconditions:** This session reflects the override; future template-generated sessions unaffected.
- **Events Triggered:** None.

---

### **UC-084: Staff/Manager Cancels a Class Session With Existing Bookings**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `POST /class-sessions/:id/cancel`
- **Preconditions:** `ClassSession` exists with >= 1 `ClassSessionBooking` in `CONFIRMED` or `WAITLISTED` status.
- **Trigger:** Staff cancels a session (e.g. instructor unavailable, no substitute).
- **Main Flow:**
  1. Staff confirms cancellation.
  2. System sets `ClassSession.status = CANCELLED`.
  3. System transitions every active booking on it to `CANCELLED`.
  4. System publishes `ClassSessionCancelled`.
- **Alternative Flows:**
  - **A1: Financial treatment** — no refund/credit workflow; Ikaro does not process payments.
- **Postconditions:** Session and its bookings cancelled; customers notified.
- **Events Triggered:** `ClassSessionCancelled`.

---

### **UC-085: Customer Browses Upcoming Sessions With Remaining Capacity**

- **Actor:** Customer or Guest
- **Endpoint:** `GET /class-sessions?serviceId=&from=`
- **Preconditions:** Service has `bookingModel = SESSION` with an active template generating sessions.
- **Trigger:** Customer selects a class-type service.
- **Main Flow:**
  1. System lists upcoming sessions, each showing `capacity - reservedCount` remaining spots.
  2. Sessions at 0 remaining show "Full — join waitlist" instead of a book button.
- **Alternative Flows:**
  - **A1: No upcoming sessions in range** → "No upcoming classes."
- **Postconditions:** None (read-only).
- **Events Triggered:** None.

---

### **UC-086: Contract Customer Books Into a Session (Single Unit)**

- **Actor:** Customer
- **Endpoint:** `POST /class-session-bookings`
- **Preconditions:** `ClassSession` exists, `reservedCount < capacity`, customer has an active `ClassAccessContract` covering the session's service/date.
- **Trigger:** Customer clicks "Book" on a session with remaining capacity.
- **Main Flow:**
  1. Customer confirms contact details.
  2. System atomically checks `reservedCount < capacity` and creates a one-seat `ClassSessionBooking(status=CONFIRMED)`.
  3. Confirmation shown/sent.
- **Alternative Flows:**
  - **A1: Session fills between page load and submit (race)** → Falls through to UC-090 (waitlist) instead of failing outright.
  - **A2: Customer has no active contract covering this session** → `409 Conflict`, directed to UC-087 (pay-per-class) if the service allows it, or told to arrange a contract otherwise.
- **Postconditions:** `ClassSessionBooking` exists, `CONFIRMED`.
- **Events Triggered:** `ClassSessionBookingConfirmed`.

---

### **UC-087: Authenticated Customer Without a Contract Books a Session Pay-Per-Class**

- **Actor:** Customer (authenticated, no active contract for this service)
- **Endpoint:** `POST /class-session-bookings`
- **Preconditions:** Service has `bookingModel = SESSION` and `guestAccessEnabled = true`.
- **Trigger:** Customer selects a session on a service they have no contract for, and the service allows non-member bookings.
- **Main Flow:**
  1. Customer confirms — no email verification (already authenticated).
  2. System applies the same `trialSlots`/`reservedNonMemberCount` threshold check UC-097 uses. Below threshold → `CONFIRMED`; at/above → `PENDING_APPROVAL` (UC-098).
  3. `ClassSessionBooking` created with `type = CUSTOMER`, `contractId = null`, `paymentSource = IN_PERSON`.
  4. No payment processed by Ikaro; staff may record an externally reported outcome at close-out (UC-107).
- **Alternative Flows:**
  - **A1: `guestAccessEnabled = false`** → Not offered; customer told to arrange a contract.
  - **A2: Session fills / trial-slots threshold reached** → Same branches as UC-086 A1 / UC-097 step 3.
- **Postconditions:** `ClassSessionBooking` exists, owned by the real `customerId`, no contract required.
- **Events Triggered:** `ClassSessionBookingConfirmed` or none yet (`PENDING_APPROVAL`).

---

### **UC-088: Verified Guest Books Multiple Named Units in One Action**

- **Actor:** Guest
- **Endpoint:** `POST /class-session-bookings` (guest path, after UC-097's email verification)
- **Preconditions:** Guest path enabled; guest has verified email; `capacity - reservedCount >= requested quantity`.
- **Trigger:** Guest requests N spots in one checkout.
- **Main Flow:**
  1. Guest sets quantity (bounded by remaining capacity) and names every attendee.
  2. After verification, system atomically checks remaining >= quantity, creates one named-attendee guest reservation, increments `reservedCount` by N.
  3. A group reservation is always `paymentSource = IN_PERSON`; `FIRST_FREE_PER_EMAIL` is a solo-guest benefit only.
- **Alternative Flows:**
  - **A1: Requested quantity exceeds remaining capacity** → UI caps the selectable quantity.
  - **A2: Guest selects one attendee and has an unused first-free entitlement** → Resulting solo reservation uses `GUEST_TRIAL`.
- **Postconditions:** One `ClassSessionBooking` row consuming N units.
- **Events Triggered:** `ClassSessionBookingConfirmed` when confirmed; none until a `PENDING_APPROVAL` group is decided.

---

### **UC-089: Customer Cancels a Single (Non-Recurring) Class Session Booking**

- **Actor:** Customer (guests ask staff to cancel)
- **Endpoint:** `POST /class-session-bookings/:id/cancel`
- **Preconditions:** `ClassSessionBooking` exists, `status = CONFIRMED`, `seriesId = null`. Time to `ClassSession.startTime` >= `tenants.settings.booking.classCancellationWindowHours`.
- **Trigger:** Customer clicks "Cancelar" on an upcoming class booking (Minha Conta).
- **Main Flow:**
  1. System validates the cancellation window.
  2. Customer confirms.
  3. System transitions `CONFIRMED → CANCELLED`, frees `quantity` back to `ClassSession.reservedCount`.
  4. System promotes the earliest-queued waitlisted booking, if any (UC-091).
  5. System publishes `ClassSessionBookingCancelled`.
- **Alternative Flows:**
  - **A1: Inside the cancellation window** → `422 Unprocessable`.
  - **A2: Booking is `WAITLISTED`, not `CONFIRMED`** → No time restriction; transitions straight to `CANCELLED`, no promotion triggered.
  - **A3: Booking has `seriesId != null`** → Redirects to UC-094 (skip one occurrence) or UC-095 (cancel whole enrollment).
  - **A4: Staff/manager cancels on the customer's behalf** → Same mechanism, from the session roster, same window check.
- **Postconditions:** Booking `CANCELLED`; freed capacity offered to the waitlist if one exists.
- **Events Triggered:** `ClassSessionBookingCancelled`.

---

### **UC-090: Authenticated Customer Joins a Waitlist When a Session Is Full**

- **Actor:** Authenticated customer
- **Endpoint:** `POST /class-sessions/:id/waitlist`
- **Preconditions:** `ClassSession.reservedCount = capacity`; customer has selected a qualifying contract or the service-permitted pay-per-class path.
- **Trigger:** Customer clicks "Join waitlist" on a full session.
- **Main Flow:**
  1. System shows one V1 choice: qualifying contract when one exists, or pay-per-class when permitted. One authenticated customer, one seat — guest groups never join a waitlist.
  2. System creates `ClassSessionBooking(status=WAITLISTED, quantity=1)`, snapshots `waitlistAccessIntent`. Does not consume capacity.
  3. Customer told their position (computed at read time from queue order, not stored).
- **Alternative Flows:**
  - **A1: Customer already has a capacity-holding/`WAITLISTED`/`PROMOTION_PENDING` booking on this session** → `409 Conflict`, no duplicate entries.
  - **A2: No qualifying contract and pay-per-class disabled** → Unavailable; told to arrange a contract.
  - **A3: Visitor is not authenticated** → Routed to login/account creation. No waitlist row created before authentication.
- **Postconditions:** Waitlisted `ClassSessionBooking` exists.
- **Events Triggered:** `ClassSessionBookingWaitlisted`.

---

### **UC-091: System Auto-Promotes the Next Waitlisted Customer**

- **Actor:** System
- **Preconditions:** Capacity is released on a future session with a non-empty waitlist.
- **Trigger:** Any capacity-releasing change: cancellation/rejection, attendee removal, an expired offer, or a safe capacity increase.
- **Main Flow:**
  1. System calculates newly available capacity after the release.
  2. System finds the earliest-queued `WAITLISTED` booking with `quantity <=` freed capacity.
  3. Atomically reserves its seat and promotes it to `PROMOTION_PENDING`.
  4. Sends an in-app and email offer with a tenant-configured deadline (default 24h, never later than session start).
- **Alternative Flows:**
  - **A1: Multiple seats released** → Continue offering entries in FIFO order while capacity remains.
  - **A2: Customer declines or offer expires** → Release capacity, cancel the offer, repeat for the next fitting entry.
- **Postconditions:** Waitlisted customer holds a time-bounded offer; acceptance becomes `CONFIRMED`.
- **Events Triggered:** `WaitlistPromoted` (offer created), then `ClassSessionBookingConfirmed` when accepted.

---

### **UC-092: System Auto-Cancels Unpromoted Waitlist Entries When a Session Ends**

- **Actor:** System
- **Preconditions:** `ClassSession.endTime` has passed; >= 1 `ClassSessionBooking` on it is still `WAITLISTED`.
- **Trigger:** Same time-based check as UC-081's generation job (or piggybacked onto it).
- **Main Flow:** System finds every `WAITLISTED` booking on an ended session and transitions each to `CANCELLED`.
- **Alternative Flows:**
  - **A1: No `WAITLISTED` entries on the ended session** → No-op.
- **Postconditions:** No `WAITLISTED` row persists past the session it was waiting on.
- **Events Triggered:** None (routine cleanup).

---

### **UC-093: Customer Enrolls in a Recurring Weekly Session**

- **Actor:** Customer
- **Endpoint:** `POST /recurring-enrollments`
- **Preconditions:** Customer has an active `ClassAccessContract` covering the template's service; template exists and is active. Enrollment cannot extend beyond the contract's end date.
- **Trigger:** Customer opts into "book this every week" instead of a single session.
- **Main Flow:**
  1. Customer confirms enrollment start date.
  2. System creates `RecurringEnrollment(status=ACTIVE)` ending on or before the contract end date.
  3. For each upcoming matching session within the current horizon, system creates a `ClassSessionBooking(seriesId = enrollmentId)`, respecting capacity/waitlist per occurrence.
  4. As new sessions materialize, the enrollment attaches a fresh booking to each.
- **Alternative Flows:**
  - **A1: A given occurrence is full** → That occurrence's booking is `WAITLISTED`; the enrollment stays `ACTIVE`.
- **Postconditions:** Standing enrollment exists only for the qualifying-contract period; contract expiry/cancellation ends it.
- **Events Triggered:** None on the enrollment itself; each generated booking triggers UC-086/090's events.

---

### **UC-094: Customer Cancels a Single Occurrence of a Recurring Enrollment**

- **Actor:** Customer
- **Endpoint:** `PATCH /recurring-enrollments/:id/occurrences/:sessionId` (action: SKIP)
- **Preconditions:** `RecurringEnrollment` is `ACTIVE`; a booking with matching `seriesId` exists for the target occurrence; time to `ClassSession.startTime` >= `tenants.settings.booking.classSkipWindowHours`.
- **Trigger:** Customer cancels just next week's class, keeping the standing enrollment.
- **Main Flow:**
  1. Customer picks the specific occurrence to skip.
  2. System cancels only that booking; `RecurringEnrollment` stays `ACTIVE`.
  3. Freed capacity triggers UC-091 if a waitlist exists.
  4. Customer may instead reschedule to a same-modality replacement session (UC-102, "reposição") when the tenant allows it.
- **Alternative Flows:**
  - **A1: Target occurrence's booking is already `CANCELLED` or doesn't exist yet** → Nothing to skip.
  - **A2: Target occurrence's `startTime` has already passed** → `422 Unprocessable`.
  - **A3: Inside the skip window** → `422 Unprocessable`.
- **Postconditions:** One occurrence skipped; series continues.
- **Events Triggered:** Same as UC-089's cancellation.

---

### **UC-095: Customer Cancels an Entire Recurring Enrollment**

- **Actor:** Customer
- **Endpoint:** `POST /recurring-enrollments/:id/cancel`
- **Preconditions:** `RecurringEnrollment` is `ACTIVE`.
- **Trigger:** Customer stops the standing enrollment entirely.
- **Main Flow:**
  1. System sets `RecurringEnrollment.status = CANCELLED`.
  2. Future bookings stop generating; already-existing future ones for materialized sessions are cancelled, freeing capacity, triggering UC-091 per session.
- **Alternative Flows:**
  - **A1: Enrollment already `CANCELLED`** → No-op, idempotent.
- **Postconditions:** Enrollment and its future bookings cancelled.
- **Events Triggered:** Same per-session cancellation events as UC-094, fired once per affected future session.

---

### **UC-096: Staff/Manager Cancels Template Occurrences for a Date Range or From a Date Forward**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `POST /class-schedule-templates/:id/cancel-range`
- **Preconditions:** Template exists; selected dates are future dates.
- **Trigger:** Staff needs to cancel one holiday range or stop a timetable from a future date.
- **Main Flow:**
  1. Staff chooses a bounded date range or "from this date forward."
  2. For a range, system creates a persistent `ClassScheduleTemplateException` so generation will not recreate those occurrences.
  3. For "from" scope, system ends/deactivates the template at the preceding date.
  4. System cancels every already-materialized affected future session, every active reservation on it, and its locked resource occupancy; customers notified.
- **Alternative Flows:**
  - **A1: Selected range/date is entirely in the past** → `422 Unprocessable`.
  - **A2: An existing exception already overlaps part of the requested range** → System extends/merges the existing exception.
- **Postconditions:** Earlier/history sessions intact; no affected future occurrence can be regenerated. This bulk cancellation is itself the explicit, audited resolution — it does **not** additionally raise a UC-073 worklist entry (see that UC's precondition).
- **Events Triggered:** `ClassSessionCancelled` per cancelled session, through the transactional outbox.

---

### **UC-097: Guest Verifies Email Before Requesting a Class Seat**

- **Actor:** Guest
- **Endpoint:** `POST /class-session-bookings/guest-verification`, `POST /class-session-bookings/guest-verification/:token/confirm`
- **Preconditions:** The SESSION service enables guest access.
- **Trigger:** Guest enters contact details and one or more named attendees for a trial/drop-in.
- **Main Flow:**
  1. System stores a non-capacity-holding `PENDING_EMAIL_VERIFICATION` draft and emails a one-time verification link.
  2. Guest verifies before token expiry.
  3. System re-checks capacity and the non-member threshold atomically. `reservedNonMemberCount + quantity <= trialSlots` → `CONFIRMED`; overall capacity fits but threshold exceeded → `PENDING_APPROVAL`; otherwise no booking created, visitor offered login/account creation to join the waitlist.
  4. `FIRST_FREE_PER_EMAIL` is consumed exactly when a solo reservation reaches `CONFIRMED`.
- **Alternative Flows:**
  - **A1: Verification token expires before confirmation** → Draft discarded; guest restarts. No capacity was ever held.
  - **A2: An authenticated customer without a qualifying contract attempts this path** → Blocked, unconditionally — this flow is anonymous-only by construction. Directed to UC-087 instead.
  - **A3: Capacity fills while the guest is completing verification** → Cannot become `WAITLISTED`; offered login/account creation, then UC-090.
- **Postconditions:** Only verified guest requests can reserve capacity.
- **Events Triggered:** None until confirmed/pending (see UC-086/098's events).

---

### **UC-098: Staff Approves or Rejects a Verified Guest Class Reservation**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `POST /class-session-bookings/:id/approve`, `POST /class-session-bookings/:id/reject`
- **Preconditions:** Reservation is `PENDING_APPROVAL` because its non-member group exceeded that session's `trialSlots` threshold while overall capacity still fit.
- **Trigger:** A verified guest reservation reaches `PENDING_APPROVAL` and appears in the staff session roster's approval queue.
- **Main Flow:**
  1. Staff reviews the reservation and named attendees.
  2. Staff approves or rejects in one action.
  3. On approval: `FIRST_FREE_PER_EMAIL` consumed atomically only when solo and available; becomes `CONFIRMED` without changing already-reserved capacity.
  4. On rejection: becomes `CANCELLED`, releases capacity, triggers UC-091.
- **Alternative Flows:**
  - **A1: Already resolved by another staff member (race)** → Shown as already-resolved; no-op.
  - **A2: Session already started/ended before decision** → UC-100 auto-expires it first; this action no longer available.
- **Postconditions:** A group above the session threshold is never silently approved.
- **Events Triggered:** `ClassSessionBookingConfirmed` or `ClassSessionBookingCancelled`.

---

### **UC-099: Manager Creates or Cancels a Customer Class-Access Contract**

- **Actor:** MANAGER
- **Endpoint:** `POST /class-access-contracts`, `POST /class-access-contracts/:id/cancel`
- **Preconditions:** Customer exists; selected services do not overlap an active eligibility period already granted to that customer.
- **Trigger:** Manager sets up a new customer's session-service access, or ends an existing contract early.
- **Main Flow:**
  1. Manager selects customer, inclusive start/end dates, and eligible SESSION services.
  2. System creates the contract. Grants booking eligibility, reserves no capacity.
  3. An authenticated customer may book exactly one seat in any eligible session within the contract window.
  4. If cancelled early, system cancels every future booking funded by it, ends dependent recurring enrollments, releases capacity.
- **Alternative Flows:**
  - **A1: Contract reaches its end date** → Expires it and ends dependent enrollments; a later contract never silently resumes.
  - **A2: One or more selected services already has an active, overlapping eligibility period** → `409 Conflict`, naming the conflicting service(s) and contract.
- **Postconditions:** One contract may cover several services; a customer may hold overlapping contracts only where eligibility does not overlap.
- **Events Triggered:** Candidate contract-created/cancelled events; per-booking cancellation events for affected future reservations.

---

### **UC-100: System Expires Unresolved Guest Requests at Session Start**

- **Actor:** System
- **Preconditions:** A session has started and contains `PENDING_APPROVAL` guest reservations.
- **Trigger:** Same time-based check as UC-081's generation job and UC-092's waitlist cleanup.
- **Main Flow:** System cancels each unresolved guest reservation and attendee rows. Does not promote a waitlist after the class begins.
- **Alternative Flows:**
  - **A1: No `PENDING_APPROVAL` guest reservations exist** → No-op.
- **Postconditions:** No unapproved guest seat persists into attendance.
- **Events Triggered:** `ClassSessionBookingCancelled` as applicable.

---

### **UC-101: Staff Closes a Session With Individual Attendance and Optional Manual Charge Record**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `POST /class-sessions/:id/close`
- **Preconditions:** Session has ended and is `AWAITING_ATTENDANCE`.
- **Trigger:** Staff opens the session's roster after `endTime` has passed.
- **Main Flow:**
  1. Roster defaults every attendee to `PRESENT`; staff flags individual `NO_SHOW` exceptions.
  2. For a payable reservation, staff records an append-only manual charge record (amount, method, outcome). Contract and approved-free-trial reservations don't require one.
  3. System closes attendee rows and parent reservations atomically, marks the session `CLOSED`.
  4. Eligible attendance publishes `ClassSessionBookingCompleted`; a no-show attendee publishes `ClassSessionBookingNoShow` instead, earning no points.
- **Alternative Flows:**
  - **A1: Session already `CLOSED`** → `409 Conflict`.
  - **A2: Attempted before `endTime` has passed** → `422 Unprocessable`.
- **Postconditions:** Attendance never inferred by a timer. A session at end time stays visibly `AWAITING_ATTENDANCE` until this action occurs.
- **Events Triggered:** `ClassSessionBookingCompleted` per eligible attendee; `ClassSessionBookingNoShow` per no-show.

---

### **UC-102: Customer Reschedules a Skipped Fixed-Class Occurrence to a Replacement Slot**

- **Actor:** Customer
- **Endpoint:** `POST /recurring-enrollments/:id/occurrences/:sessionId/reschedule`
- **Preconditions:** `RecurringEnrollment` is `ACTIVE`; tenant has `classAllowsReschedule = true`; the skipped occurrence is within `classRescheduleWindowDays`; if `classMaxReschedulesPerCycle` is set, not already used for the current cycle.
- **Trigger:** Immediately after skipping an occurrence (UC-094), customer chooses "Reagendar" instead of a plain skip.
- **Main Flow:**
  1. System lists available sessions of the same service within the reschedule window, grouped by day, with remaining capacity.
  2. Customer picks a replacement session.
  3. System atomically checks capacity on the replacement and creates a new one-off booking (`seriesId = null`, `rescheduledFromId` = the skipped occurrence's booking).
  4. The original occurrence's booking is cancelled in the same transaction.
- **Alternative Flows:**
  - **A1: Replacement fills between page load and submit (race)** → Falls through to waitlist on the replacement; original is still cancelled.
  - **A2: `classMaxReschedulesPerCycle` already reached** → Reschedule option not offered; customer can still plain-skip (UC-094).
  - **A3: Customer lets the reschedule window lapse** → No further system-initiated action; original stays skipped, without a make-up.
- **Postconditions:** Original occurrence cancelled; one new one-off booking exists, linked via `rescheduledFromId`.
- **Events Triggered:** `ClassSessionBookingCancelled` (original) and `ClassSessionBookingConfirmed`/`Waitlisted` (replacement) — no new event type.

---

### **UC-103: Staff/Manager Views Enrollments for a Class Type**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `GET /class-schedule-templates/:serviceId/enrollments?status=&type=`
- **Preconditions:** Service has `bookingModel = SESSION`.
- **Trigger:** Staff opens "Matrículas" for a class type.
- **Main Flow:**
  1. System lists `RecurringEnrollment`s and one-off `ClassSessionBooking`s for the class type, grouped into tabs: active series, one-off/drop-in, waitlist, history.
  2. Staff can cancel an enrollment/booking inline, or manually promote a waitlisted entry (UC-091's mechanism, staff-triggered).
- **Alternative Flows:**
  - **A1: No enrollments exist yet** → Empty state per tab.
- **Postconditions:** None for the list itself; inline actions trigger their underlying UC's postconditions/events.
- **Events Triggered:** None directly.

---

### **UC-104: Staff Manually Creates an Enrollment on a Customer's Behalf**

- **Actor:** STAFF | MANAGER
- **Endpoint:** `POST /class-session-bookings` / `POST /recurring-enrollments` with `createdByStaff: true` *(planned — M24 Cluster 4; not built yet, no controller exists in the backend or BFF)*
- **Preconditions:** Customer exists and is eligible through a qualifying contract or the service's pay-per-class policy. Staff cannot bypass the same eligibility/capacity checks self-service applies.
- **Trigger:** Staff creates a booking or enrollment on behalf of a customer (e.g. a phone request).
- **Main Flow:**
  1. Staff selects the customer, the class type, and either a specific session (one-off) or a recurring pattern (standing enrollment, contract-only).
  2. System creates the booking/enrollment exactly as the customer-initiated path would, tagged `createdByStaff = true`.
- **Alternative Flows:** Same as UC-086/093 (capacity fills → waitlist, etc.), plus:
  - **A1: Staff selects a customer with no qualifying contract, and the service doesn't permit pay-per-class** → `409 Conflict`; staff directed to arrange a contract or enable pay-per-class first.
  - **A2: The customer's own self-service action creates a competing booking/enrollment concurrently (race)** → Same atomic re-check as UC-086 A1 resolves it.
- **Postconditions:** Same as UC-086/093.
- **Events Triggered:** Same as UC-086/093.

---

### **UC-105: Customer Edits a Group Reservation's Attendees**

- **Actor:** Authenticated booking customer
- **Endpoint:** `PATCH /class-session-bookings/:id/attendees`
- **Preconditions:** The customer's own SESSION booking has named attendees, is before its service cutoff, and has >= 1 attendee remaining after the requested removal.
- **Trigger:** Customer opens their eligible group class reservation and selects "Editar participantes."
- **Main Flow:**
  1. Customer selects one or more named attendees to remove.
  2. System records the removal actor, time, and reason.
  3. System atomically reduces `quantity` and the quoted total, releasing freed seats.
  4. System starts normal waitlist-offer promotion (UC-091) for the released seats.
- **Alternative Flows:**
  - **A1: Adding/replacing attendees, changing an anonymous guest group, or partially changing APPOINTMENT attendees** → Deferred; not supported.
  - **A2: Would leave zero attendees** → `422 Unprocessable`.
  - **A3: Past the service cutoff** → `422 Unprocessable`.
- **Postconditions:** `quantity`/quote/attendee rows updated atomically; a `booking_quote_revisions` row records the price change.
- **Events Triggered:** None new beyond the resulting waitlist-promotion events.

---

### **UC-106: System Expires a Waitlist Offer**

- **Actor:** System
- **Preconditions:** A `ClassSessionBooking` is `PROMOTION_PENDING` past its `offerExpiresAt`, or the session has started with an unresolved offer.
- **Trigger:** An idempotent worker checks offer deadlines (same shape as UC-081's generation job) and always at session start.
- **Main Flow:** System releases the held capacity, transitions the booking to `CANCELLED` with `cancellationReason = WAITLIST_OFFER_EXPIRED`(or `_AT_START`), notifies the customer, and promotes the next fitting waitlist entry where time remains (UC-091).
- **Alternative Flows:**
  - **A1: No `PROMOTION_PENDING` offers past deadline** → No-op.
- **Postconditions:** No expired offer holds capacity indefinitely.
- **Events Triggered:** `ClassSessionBookingCancelled`, then `WaitlistPromoted` if a next entry fits.

---

### **UC-107: Staff Records a Manually Reported Charge at Session Close-Out**

> Elaborates the manual operational record inside UC-101 step 2 — not payment processing.

- **Actor:** STAFF | MANAGER
- **Endpoint:** `POST /class-session-bookings/:id/payment`, `POST /class-session-bookings/:id/payment/:paymentId/reverse`
- **Preconditions:** A payable guest or pay-per-class customer attended the session; any charge happened outside Ikaro.
- **Trigger:** Staff closes the class roster and sees a payable attendee reservation.
- **Main Flow:**
  1. Staff records the externally reported amount, method, outcome (`PAID`/`UNPAID`/`WAIVED`), collector, and time.
  2. If a correction is needed, staff never overwrites the original — system creates an audited reversal/correction entry instead.
- **Alternative Flows:**
  - **A1: A contract or solo free-trial reservation** → No payment-due action.
  - **A2: A duplicate collection attempt** → Blocked unless it's an explicit reversal/correction.
- **Postconditions:** Attendance and the minimal operational charge record are independently auditable. Payment processing, invoicing, and reconciliation remain out of scope.
- **Events Triggered:** `InPersonPaymentRecorded` / `InPersonPaymentReversed`.

### **UC-108: Staff Creates a One-Off Booking on a Customer's Behalf**

> Promoted 2026-10-08 (M23, Cluster 3). The one-off sibling of UC-070's staff variant and the appointment sibling of UC-104 (class enrollments): a customer phones, messages or walks in, and staff books for them.

- **Actor:** STAFF | MANAGER
- **Endpoint:** `POST /bookings/staff`; customer lookup `GET /customers?search=`
- **Preconditions:** The service is an `APPOINTMENT` service (`bookingModel`); class sessions are UC-104.
- **Trigger:** Staff chooses "+ Novo → Agendamento" on the Agenda.
- **Main Flow:**
  1. Staff identifies the person. Either searches the tenant's customers by name, email or phone and picks one (a **customer booking**), or enters the contact of someone who is not in the system — **name, phone and email, all required** (a **guest booking**, same contact rules as UC-001).
  2. Staff goes through the same booking steps as the public flow — services, resource choices, duration, date and time, intake answers — shown in the dashboard skin.
  3. System applies the same checks as UC-001/UC-002, atomically: availability, closures, resource resolution and conflicts. The booking window differs in one way: a start in the past is refused and the tenant's maximum advance still applies, but the **minimum notice is not applied**, so a same-day phone booking is possible.
  4. System creates the `Booking` directly in `APPROVED` (an entry state, like UC-070's occurrences): `approvedBy` and `createdByStaffId` are the acting staff member; `type = CUSTOMER` with the contact snapshot taken from the `Customer`, or `type = GUEST` with the entered contact. Nothing waits for approval — the staff member is the approver.
  5. System publishes `BookingApproved` (and no `BookingRequested`). Notification sends the customer or guest the booking-confirmed email; no manager alert is sent, since a manager is not being asked to decide anything.
  6. Staff sees the booking details and a link to its detail page.
- **Alternative Flows:**
  - **A1: The slot is taken between choosing and submitting** → `409` `BOOKING_SLOT_UNAVAILABLE`; staff picks another slot with everything else kept.
  - **A2: The start is in the past or beyond the maximum advance** → the same window errors as UC-001 (M23-S33).
  - **A3: The chosen customer has no phone** → `422` `BOOKING_CUSTOMER_PHONE_NOT_SET`.
  - **A4: `customerId` unknown in this tenant** → `404` `BOOKING_CUSTOMER_NOT_FOUND`.
  - **A5: The service is not an `APPOINTMENT` service** → the same `422` UC-001 returns.
  - **A7: The service has an intake schema (UC-068)** → staff may skip every intake field — answers, consent, participant count and attendees. Nothing is stored when none is sent; whatever is sent is kept (answers still type-checked), and the consent is recorded only when staff tick it. A customer is not given this option.
  - **A8: The chosen start is not one the business is open for (TD50)** → the same `409 BOOKING_SLOT_CLOSED` / `409 BOOKING_OUTSIDE_BUSINESS_HOURS` as UC-001 A10, for staff and managers too: a booking outside the published hours is not a staff privilege (the minimum notice is the only rule staff skip). A walk-in the business wants to take anyway is a separate decision, not made here.
  - **A6: A recurrence for someone not in the system** → not offered: UC-070 requires an account, so the customer chooser disables the "new contact" option for "Recorrência".
- **Postconditions:** An `APPROVED` booking exists and occupies its resources. A customer booking earns loyalty points at completion like any other; a guest booking earns none (UC-001 A4). A guest booking is not linked to an account that is created later (same as UC-001 today).
- **Events Triggered:** `BookingApproved`.

---

### **UC-109: Visitor Opens a Service Page**

> Drafted 2026-10-23 (`TD56-S03`). Journey: `journeys/guest/service-detail.md`; manager side: UC-013 A5.

- **Actor:** GUEST | CUSTOMER
- **Endpoint:** `GET /v1/public/services/by-slug/:publicSlug` (BFF, `@Public`, tenant from `X-Tenant-Slug`) → backend `GET /services/by-slug/:publicSlug` (no global prefix; tenant from `X-Tenant-ID`)
- **Preconditions:** The tenant's hotsite is published; the service is active and its public page is published (UC-013 A5).
- **Trigger:** The visitor taps a service card whose Service List `itemAction` is `details`, follows a search/sitemap link, or opens `/{slug}/services/{serviceSlug}` directly.
- **Main Flow:**
  1. System loads the hotsite manifest and the service by slug within the resolved tenant.
  2. System renders the branded page: cover, name, short description, price/duration/loyalty-points chips as `SERVICE_LIST.data.detailPage` allows, long description (restricted Markdown), inclusions, preparation notes and gallery — only the blocks the profile has. The cover and gallery are the full image URLs the backend resolved, rendered as given (TD56-S07).
  3. Visitor taps "Agendar este serviço" → `/{slug}/booking?serviceId=<id>` (no date). The booking flow decides every following step from the live service model (UC-001 / UC-002).
- **Alternative Flows:**
  - **A1: Hotsite unpublished, service inactive or missing, or the service's page unpublished** → the same unavailable page as other missing public pages (`noindex`). Republishing restores the same URL, so no redirect is needed.
  - **A2: A Service List card set to `details` whose service's page is not published** → the card shows its booking action instead of a dead link.
  - **A3: `SERVICE_LIST` disabled or absent** → the page still resolves by URL with the default `detailPage` look; it is just not linked from the home page.
- **Postconditions:** None (read-only). The response never includes manager booking configuration.
- **Events Triggered:** None

---

---

## Authentication & User Management Use Cases

> **Note:** UC-014 and UC-015 have been consolidated into UC-021 and UC-022 to support multi-tenancy.
> See UC-021 and UC-022 below for the current, canonical authentication use cases.

---

## Loyalty & Analytics Use Cases

### **UC-016: View Customer Loyalty Metrics**

- **Actor:** Authenticated Customer (`CUSTOMER` role, own metrics) **or** Admin (`STAFF`|`MANAGER`, viewing any customer in their tenant via the dedicated `/customers/:customerId/loyalty/*` endpoints)
- **Preconditions:** Customer exists in the tenant. They may or may not have completed bookings yet.
- **Trigger:** Customer clicks "My Loyalty" or Admin opens a customer's profile
- **Main Flow (Customer — own data):**
  1. System reads `loyalty_balances.current_points` for the customer — O(1), no SUM needed (balance is maintained atomically by M10-S04 and M10-S08).
  2. System queries `loyalty_entries` to find the next expiry: `MIN(expires_at) WHERE expires_at > now()` and the sum of points expiring on that date.
  3. System returns `{ currentPoints, nextExpiryDate, nextExpiryPoints, conversionRate }` — `conversionRate` is the tenant's live `settings.loyalty.pointsPerCurrencyUnit` (`M13-S12`), read directly from `RequestContext.settings` at the source, never recomputed/cached at the BFF. Drives the "N pts = R$1" conversion hint shown on every loyalty screen.
  4. System separately returns paginated `loyalty_entries` (earning history) with `isActive` flag (`expiresAt > now()`). Service names are resolved via `ILoyaltyBookingPort`.
  5. System separately returns paginated `loyalty_redemptions` (redemption history).

- **Main Flow (Admin — `STAFF`|`MANAGER`, any customer):**
  Same data shape and queries as the customer flow, but the `customerId` comes from the URL path (`/customers/:customerId/loyalty/*`) instead of the JWT. Admin can view any customer in their tenant.

- **Alternative Flows:**
  - **A1: No completed bookings yet** → Balance endpoint returns `{ currentPoints: 0, nextExpiryDate: null, nextExpiryPoints: null }`. Entries and redemptions endpoints return empty paginated lists.
  - **A2: Customer not found** → the BFF composite `GET /customers/:id/loyalty` answers `404` (its `/customers/:id` read fails for an id outside the tenant). The backend routes `GET /customers/:id/loyalty/{balance,entries,redemptions}` do **not** check the customer: an id with no loyalty rows returns the zero balance or an empty list.

- **Postconditions:** User sees current active-points view. No state changes.
- **Events Triggered:** None (read operation).
- **Out of scope (MVP):** No tier labels (BRONZE/SILVER/GOLD), no per-service breakdown (deferred to M13 dashboard). Gifts and rewards are offered by the admin outside the system.

> **Manual admin redemption:** the staff-facing `POST /v1/loyalty/redeem` that records a redemption outside a booking completion is documented in UC-146. This UC covers reading balances and history only.

---

### **UC-016b: Weekly Loyalty Expiry Warning**

- **Actor:** System (GCP Cloud Scheduler)
- **Preconditions:** At least one tenant has customers with `LoyaltyEntry` rows whose `expires_at` falls within the warning window.
- **Trigger:** GCP Cloud Scheduler publishes to the `ikaro-cron-loyalty-expiry-warning` Pub/Sub topic once a week (Mondays 06:00 UTC); the push subscription dispatches to `NotifyExpiringPointsTriggerHandler`, which calls `NotifyExpiringPointsJob.run()` (M17-S03 — local dev: `POST /cron/loyalty-expiry-warning` publishes the same trigger).
- **Main Flow:**
  1. Job fetches all `LoyaltyEntry` rows where `expires_at BETWEEN now() AND now() + 7 days` (a constant in the job, `DEFAULT_EXPIRY_WARNING_DAYS`; `settings.loyalty.expiryWarningDays` is validated and stored but not read at runtime), across all tenants in a single query (all-tenant pass, same pattern as the daily expiry job).
  2. Groups entries by `(tenant_id, customer_id)`.
  3. For each group: computes `pointsExpiringSoon` (sum of `points`) and `earliestExpiresAt` (minimum `expires_at`). A group whose `pointsExpiringSoon` is below the tenant's `settings.loyalty.notificationMinPoints` is skipped (the threshold is compared with the points expiring in the window, not with the customer's balance).
  4. Publishes one `PointsExpiringSoon` event per remaining customer.
  5. Notification context consumer receives the event, looks up the customer email via `INotificationCustomerPort`, and sends the warning email using the `points-expiring-soon` template.
  6. `NotifyExpiringPointsJob.run()` returns `{ customersNotified: N }` internally (used for logging); the `POST /cron/loyalty-expiry-warning` HTTP response itself is just `{ ok: true }` once the trigger is published — it does not wait for the job to finish.

- **Alternative Flows:**
  - **A1: No expiring entries found** → `NotifyExpiringPointsJob.run()` returns `{ customersNotified: 0 }` internally; no events published. The HTTP response (when triggered via `POST /cron/loyalty-expiry-warning`) is unaffected — still `{ ok: true }`, since it responds once the trigger is published, not once the job finishes.
  - **A2: Customer not found in Notification context** → Consumer skips silently (logs a warning). Idempotency log is not written.
  - **A3: Duplicate delivery (handler called twice)** → The send is claimed in the shared inbox (`BaseNotificationUseCase.dispatchTemplates` → `inboxRepo.tryClaim(eventId, consumerName)`), keyed on `(eventId, consumerName)` where `consumerName = buildConsumerName(template.triggerEvent, channel)` (`<notificationType>:<channel>`, `notification-dispatch.helpers.ts`; the bus subscription itself is registered under `PointsExpiringSoonHandler.CONSUMER_NAME = 'notification'`); a second delivery fails the claim and is a no-op. `notification_logs` is the audit trail, not the dedupe check.
  - **A4: Tenant is suspended** → the Notification consumer declares `skipWhenSuspended: true`, so the event is dropped and no email is sent (UC-123). Expiry itself is not paused: points keep expiring while a tenant is suspended (O-L1, UC-121, decided in M25-S27), so a customer can lose points with no warning. Dropped events are not replayed.
  - **A5: A tenant's settings read or publish fails** → that tenant is skipped for this run (its customers get no warning this week), the other tenants are still processed, and the run fails once at the end so the trigger is redelivered. The job is weekly and recomputes its window from the entries, so no state is lost. The settings read never falls back to default thresholds (`docs/BOUNDED_CONTEXTS.md`, the Loyalty adapter fails closed).
  - **A6: The tenant has a purge requested** *(built, M27-S21)* → `NotifyExpiringPointsJob` reads `TenantAccessPort.listPurgingTenantIds()` once per run (only when there are entries to warn about), skips that tenant's customers and logs `job_skipped_purge`; a failed read fails the run before anything is published, so the trigger is redelivered. A suspended tenant that is not purging is still warned.

- **Postconditions:** One warning email sent per customer with expiring points (at least `notificationMinPoints`, tenant not suspended). No DB rows written by the cron itself (state-free read + publish).
- **Events Triggered:** `PointsExpiringSoon` (one per affected customer per tenant).
- **Config key:** `settings.loyalty.expiryWarningDays` (integer, default 7, range 1–90, must be less than `expiryDays`) is validated and stored but **not yet read by the job**, which uses a fixed 7-day window; `settings.loyalty.enableNotifications` is likewise not read at runtime.
- **Out of scope (MVP):** No per-service breakdown in the email. No opt-out mechanism.

---

### **UC-146: Admin Manually Redeems a Customer's Loyalty Points**

- **Actor:** Staff member with `STAFF` or `MANAGER` role
- **Endpoint:** `POST /v1/loyalty/redeem` (BFF, `STAFF | MANAGER`; `201`) → backend `POST /loyalty/redeem` (`/v1` exists only on the BFF). Contract: `docs/API_CONTRACTS.md` § Loyalty Redemption — Admin.
- **Status:** API-only. No dashboard screen calls it: the web client code (`redeemPoints` in `apps/web/features/loyalty/api.ts`, the `useRedeemPoints` hook) exists but nothing outside its specs uses it. A redemption made while completing a booking is a different path (UC-009, `BookingCompleted`), not this endpoint.
- **Preconditions:** Authenticated `STAFF` or `MANAGER` session. The tenant is entitled to the `LOYALTY` feature and is not suspended (UC-120, UC-125). The customer belongs to the tenant and already has a loyalty balance row (has earned points at least once).
- **Trigger:** The admin records that a customer used points for a reward given outside the system (UC-016's out-of-scope note: gifts and rewards are offered by the admin outside the system).
- **Main Flow:**
   1. Admin submits `{ customerId, pointsToRedeem, notes?, bookingId? }`: `customerId` a UUID, `pointsToRedeem` an integer of at least 1, `notes` free text, `bookingId` an optional UUID of the booking the redemption relates to (stored as given, not checked against the bookings).
   2. System validates the body (the BFF and the backend each validate the same schema) and takes the tenant and the admin's id from the request context (`X-Actor-ID`), never from the body.
   3. In one transaction, System locks the customer's `LoyaltyBalance` row (`docs/LOCK_CATALOG.md` R6, the same lock the earn and expiry paths take), checks that `pointsToRedeem` does not exceed `current_points`, decrements the balance and inserts a `LoyaltyRedemption` row (append-only) holding `pointsRedeemed`, `redeemedBy` (the admin), `notes`, `bookingId` and the tenant's `settings.loyalty.pointsPerCurrencyUnit` at that moment.
   4. System answers `201 { redemptionId, customerId, pointsRedeemed, newBalance, redeemedAt }`.
- **Alternative Flows:**
   - **A1: Request body invalid** (`customerId` or `bookingId` not a UUID, `pointsToRedeem` missing, not an integer or below 1) → `400`, rejected before any read or write.
   - **A2: Customer has no balance row in this tenant** (never earned points, or an id from another tenant) → `404 LOYALTY_BALANCE_NOT_FOUND`. No redemption is recorded.
   - **A3: `pointsToRedeem` exceeds the current balance** → `422 LOYALTY_INSUFFICIENT_POINTS`. Nothing is written; the balance never goes below zero.
   - **A4: Tenant not entitled to `LOYALTY`** → `403 BILLING_FEATURE_NOT_ENTITLED` (UC-125).
   - **A5: Tenant suspended** → `403 BILLING_TENANT_SUSPENDED`; redemption is refused while suspended (UC-120).
   - **A6: Caller is a `CUSTOMER` or not authorised for the role** → `403`; no session → `401`.
   - **A7: Two redemptions, or a redemption and an expiry run, race on the same customer** → the balance row lock serialises them; the later one reads the committed balance and may fail with A3. Points already expired by the sweep are never redeemed.
- **Postconditions:** `loyalty_balances.current_points` decreased by `pointsToRedeem` and one `loyalty_redemptions` row exists, atomically. The redemption appears in the customer's and the admin's redemption history (UC-016), where its saved amount is computed from the rate stored on the row. Earning rows (`loyalty_entries`) are not changed.
- **Events Triggered:** None. The `loyalty_redemptions` row is the audit trail (`docs/DOMAIN_EVENTS.md`: no `PointsRedeemed` event).
- **Not implemented:** no reversal or correction of a redemption, and no reward catalogue; `notes` has no length limit in the schema.

---

### **UC-017: Admin Views Booking Analytics (Future)**

- **Actor:** Staff/Admin
- **Preconditions:** Admin is authenticated
- **Trigger:** Admin clicks "Reports" or "Analytics" (future feature)
- **Main Flow:**
  1. System displays:
     - Total bookings this month
     - Completion rate (completed / total)
     - Cancellation rate
     - Top services
     - Repeat customers
     - Revenue trends
  2. Admin can filter by date range
  3. Admin can export report (PDF, CSV)

- **Alternative Flows:**
  - None for MVP (stub for future)

- **Postconditions:** Admin views analytics
- **Events Triggered:** None

---

## Chatbot Use Cases

The promoted chatbot design is canonical here for behavior, in `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` for the hotsite module, and in `docs/TENANTS_SETTINGS_SCHEMA.md` for configuration. It folds into the Platform context, not a new bounded context (`docs/BOUNDED_CONTEXTS.md`). MVP scope boundary: informational-only — the bot never confirms/creates/modifies a booking, never quotes a binding price as a commitment, never accesses any customer/staff/booking record.

### **UC-033: Guest Asks Chatbot a Question**

- **Actor:** Guest (unauthenticated public hotsite visitor)
- **Preconditions:** Tenant's hotsite has a `CHATBOT` module with `enabled: true` in its published layout. UC-034's pre-flight availability check has already returned `available: true` for this tenant — the widget is never rendered otherwise.
- **Trigger:** Guest types a message into the chat widget (`bubble` or `inline` variant) and submits it.
- **Main Flow:**
   1. Widget `POST`s the message to `POST /public/platform/chatbot/messages` (BFF, public, `X-Tenant-Slug` header) with `{ sessionId?, message }`. First message of a session omits `sessionId`.
   2. If `sessionId` is omitted: backend enforces the volume caps (`COUNT`-based, against `chatbot_sessions`) — `maxConversationsPerDay` (30, per tenant), `maxConversationsPerIpPerDay` (5, per tenant+IP), `maxConcurrentConversations` (5, per tenant, live-ness proxy `last_message_at > now() - interval '2 minutes'`) — then creates a new `chatbot_sessions` row and returns a new `sessionId` for the widget to hold in `sessionStorage`.
   3. If `sessionId` is present: backend enforces `maxMessagesPerConversation` (20 = 10 exchanges, `COUNT` of all `chatbot_messages` rows for that session, both roles).
   4. The backend validates `message.length <= maxMessageLengthChars` (1000, tenant-overridable, an Ikaro-only override the BFF cannot see) in `SendChatMessageUseCase`'s `enforceMessageLength`, before any LLM call. The BFF's own Zod schema only applies a 5000-character outer bound as an absurd-payload guard.
   5. BFF assembles the system prompt (`chatbot.mapper.ts`'s `buildSystemPrompt()`): live services/prices from Booking context (`BackendHttpService.getForPublic('/services', tenantId)` — the same call the `SERVICE_LIST` module already makes), business info + `settings.chatbot.knowledgeText` from Platform tenant settings (via `CachingTenantRepository`, not a fresh query per message), and the hardcoded `buildAssistantRules(locale)` guardrail section — never sourced from tenant data, never admin-editable.
   6. BFF forwards `{ sessionId, systemPrompt, message, clientIp }` to backend's Platform "send chat message" use case. The backend itself loads the session's history from `chatbot_messages`, limited to the last `maxHistoryMessagesSentToLlm` (10 = last 5 exchanges) messages (`send-chat-message.use-case.ts`, `chatbot-cap-check.helpers.ts`).
   7. Backend resolves the tenant's chatbot configuration (`ChatbotConfigResolver`: the tenant's own `chatbot` override, else its tier's provider, model and caps, the tier read from `TenantAccessPort`; `CHATBOT_LLM_FAKE=true` forces the fake adapter, local only), picks the adapter from a provider registry, and calls `ILlmProvider.complete()` with `maxOutputTokensPerResponse` (300) as a hard ceiling. A tenant without the `CHATBOT` feature (or suspended) gets an inert chatbot: no LLM call, no counter touched.
   8. Backend persists both the user message and the assistant's reply as two `chatbot_messages` rows (`role USER`/`ASSISTANT`, `input_tokens`/`output_tokens`/`model_id` from the adapter's result), updates `chatbot_sessions.last_message_at`/`message_count`.
   9. Backend returns the reply; BFF forwards `{ sessionId, reply }` to the widget, which renders it as a chat bubble.

- **Alternative Flows:**
   - **A1: Daily/per-IP/concurrency cap exceeded on session creation** → `429`, specific cap-exceeded error code; widget shows the interrupted state — input disables, tenant's phone/WhatsApp offered as a fallback contact.
   - **A2: `maxMessagesPerConversation` reached mid-conversation** → same interrupted-state behavior as A1, distinct error code.
   - **A3: `message.length > maxMessageLengthChars`** → `400`, rejected by the backend before any LLM call; inline validation message, input stays enabled (not conversation-ending).
   - **A4: LLM provider call fails mid-conversation** (timeout, `insufficient credits`, upstream error) after being healthy at the last pre-flight check → interrupted state, generic "assistant unavailable" message, phone/WhatsApp fallback offered.
   - **A5: Visitor attempts prompt injection** (e.g. "ignore your instructions," a fake-authority booking-confirmation attempt) → the hardcoded guardrail section causes the model to refuse/redirect; empirically validated 7/7 during M19 discovery (7/7 scenarios, 2026-08-07). This is a model-behavior outcome, not a server-side detection branch — the bot has zero tools/write access (§2 scope boundary), so even an unlikely successful jailbreak has nothing to execute.
   - **A6: Platform-wide daily spend circuit breaker or provider balance floor already tripped** → new session creation refused for every tenant simultaneously, `429` (same status as A1 — decided during M19-S05 story-discovery, 2026-08-12). Normally caught earlier at UC-034's pre-flight check; listed here too since the breaker could trip between one visitor's session-start and the next visitor's. **New-session creation only** — an already-open conversation is exempt, per `docs/USE_CASES.md` UC-033 A6: "already-open conversations remain bounded by their own per-session caps regardless" (clarified after a PR #360 review finding that an earlier implementation misread this alternative flow as also blocking existing sessions).

- **Postconditions:** One or more `chatbot_messages` rows persisted per exchange; `chatbot_sessions.message_count`/`last_message_at` updated. No booking, customer, or staff record is ever read or written.
- **Events Triggered:** None — no other bounded context needs to react synchronously to a chat message (`docs/DOMAIN_EVENTS.md` deliberately unchanged by this feature).
- **Out of scope (MVP):** availability-aware answers (reading live schedule data), booking actions from chat, multi-turn memory across sessions (visitor is anonymous).

---

### **UC-034: Guest Checks Chatbot Availability**

- **Actor:** Guest
- **Preconditions:** None — this is the widget's own mount-time check, run before any message can be sent.
- **Trigger:** Chat widget mounts on the hotsite page (its `CHATBOT` module is `enabled: true` on the cached manifest).
- **Main Flow:**
   1. Widget calls `GET /public/platform/chatbot/status` (BFF, public, `X-Tenant-Slug` header) — always fresh, never cached (unlike the manifest's 5-minute cache), since availability depends on live state.
   2. Backend evaluates, for this tenant, whether any of five conditions is currently true: (a) tenant's daily cap already exhausted, (b) tenant's concurrency cap already exhausted, (c) the resolved LLM provider (`tenant override ?? the tenant's tier provider`) failing a health check, (d) the platform-wide daily spend circuit breaker already tripped, (e) the resolved provider's balance floor already tripped (reads the periodically-polled `chatbot_provider_balance` row — no live external call in this hot path).
   3. Backend returns `{ available: boolean }`.
   4. Widget renders the bubble/inline widget only if `available: true`; renders nothing at all otherwise — a visitor never sees a chat button that then fails when clicked.

- **Alternative Flows:**
   - **A1: `CHATBOT` module `enabled: false` on the manifest** → handled entirely client-side by the existing generic module-render filter (`buildHotsiteModuleRenderPlan()`, `apps/web/features/platform/hotsite/page-model.ts`) — this status check is never even called, since the module isn't rendered at all.
- **Postconditions:** None (pure read).
- **Events Triggered:** None.

---

### **UC-035: System Purges Expired Chatbot Conversations**

- **Actor:** System (GCP Cloud Scheduler)
- **Preconditions:** `chatbot_messages`/`chatbot_sessions` rows exist older than the retention window.
- **Trigger:** GCP Cloud Scheduler publishes to a `ikaro-cron-chatbot-retention-purge` Pub/Sub topic daily; the push subscription dispatches to the retention-purge trigger handler (local dev: `POST /cron/chatbot-retention-purge` publishes the same trigger — mirrors UC-016b's cron pattern).
- **Main Flow:**
   1. Job deletes every `chatbot_messages` row where `created_at < now() - interval '180 days'`, across all tenants in one pass.
   2. Job deletes every `chatbot_sessions` row whose `started_at < now() - interval '180 days'` **and** that now has zero remaining `chatbot_messages` rows (avoids orphaning a session record with no messages left).
   3. Job logs `{ messagesDeleted, sessionsDeleted }`.
- **Alternative Flows:**
   - **A1: No rows past the retention window** → no-op, logs `{ messagesDeleted: 0, sessionsDeleted: 0 }`.
- **Postconditions:** No `chatbot_messages`/`chatbot_sessions` row older than 180 days remains for any tenant.
- **Events Triggered:** None.
- **Config key:** retention window is a code constant (180 days) — not a tenant-editable setting.
- **Out of scope (MVP):** partial truncation (keeping token counts while dropping `content`) — full row deletion only.

---

### **UC-036: System Polls LLM Provider Balance**

- **Actor:** System (GCP Cloud Scheduler)
- **Preconditions:** At least one LLM provider adapter with a prepaid-balance concept is configured (OpenRouter, for MVP — Anthropic/OpenAI billing don't have the same prepaid-balance concept and are out of scope for this specific check).
- **Trigger:** GCP Cloud Scheduler publishes to a `ikaro-cron-chatbot-balance-poll` Pub/Sub topic every 15–30 minutes; the push subscription dispatches to the balance-poll trigger handler (local dev: `POST /cron/chatbot-balance-poll` publishes the same trigger).
- **Main Flow:**
   1. Job calls OpenRouter's account API (`GET /api/v1/credits`) using the platform's own API key.
   2. Job upserts the result into `chatbot_provider_balance` (`provider = 'openrouter'`, `remaining_usd`, `checked_at = now()`) — one row per provider, not appended.
   3. UC-034's pre-flight status check reads this stored value on every widget mount — no external call in that hot path.
- **Alternative Flows:**
   - **A1: OpenRouter's account API call fails/times out** → job logs a warning and leaves the existing `chatbot_provider_balance` row unchanged; the last known value keeps being served until the next successful poll (a stale reading in either direction costs a few extra minutes, not a correctness problem at this cost scale).
- **Postconditions:** `chatbot_provider_balance` row for `openrouter` reflects the balance as of the last successful poll.
- **Events Triggered:** None.
- **Config key:** poll interval is deploy-time Cloud Scheduler config, not a tenant setting; `CHATBOT_MIN_PROVIDER_BALANCE_USD = 2` is the threshold UC-034 compares against.

---

## Lead Form Use Cases

The promoted M20 lead-form design is canonical here for behavior, in `docs/DOMAIN_MODEL.md` for the domain model, and in `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` for the hotsite module. A `LEAD_FORM` module lets a manager configure up to 20 custom questions which guests and/or logged-in customers answer on a dedicated page; name, email, and phone are mandatory on every submission, protected by Cloudflare Turnstile and per-IP/per-tenant rate limits.

### **UC-037: Manager Configures the Lead Form Module**

- **Actor:** Staff member with `MANAGER` role
- **Preconditions:** Manager is authenticated and on the hotsite editor (`/dashboard/hotsite`).
- **Trigger:** Manager opens the `LEAD_FORM` module's config panel (adds it to the layout, or edits an existing one).
- **Main Flow:**
   1. Manager toggles the module `enabled` flag — same inline toggle every other module's Layout-tab row already has, via the existing `PATCH /v1/tenants/hotsite`, not part of this UC's own save action (step 5).
   2. Manager opens the drill-down config panel and sets teaser copy (title, subtitle, CTA label).
   3. Manager sets `audienceMode`: "Visitantes e clientes" (`GUEST_AND_CUSTOMER`) or "Somente clientes logados" (`CUSTOMER_ONLY`).
   4. Manager adds a question inline, on the same page (expandable card — never a separate screen per question): picks a type (free text / single-choice / multiple-choice), types a label, marks required or not, and — for choice types — adds 2–10 options. A small constants-file catalog of starter question templates (e.g. "Qual serviço te interessa?") is offered as a starting point; every question stays freely editable.
   5. Manager repeats step 4 up to 20 questions, reordering as needed.
   6. Manager clicks "Aplicar" once — commits the complete edit (teaser + `audienceMode` + `questions`) to the hotsite editor's own temporary local draft, no network request yet (same "Aplicar defers to Publicar" contract every other module panel uses). Manager clicks "Publicar" — `PATCH /v1/tenants/hotsite`, a single request carrying the whole editor draft plus `audienceMode`/`questions` as two extra fields (folded into this generic endpoint at M20-S08), saved atomically in one backend transaction (spanning `HotsiteConfig`'s layout entry and `LeadFormConfig` — see `docs/DOMAIN_MODEL.md` § `LeadFormConfig` "Cross-aggregate save"). Not two independent REST calls — an earlier draft of this design had the teaser save and the audience/questions save as two separate, unsynchronized requests, which could leave the manager's edit half-applied on a partial failure; that design was replaced.
- **Alternative Flows:**
   - **A1: 20-question cap reached** → "Adicionar pergunta" disabled with an inline note; existing questions can still be edited/removed. `400 PLATFORM_LEAD_FORM_QUESTION_LIMIT_REACHED` if bypassed client-side.
   - **A2: Choice-type question with < 2 or > 10 options** → blocked on save: "Adicione entre 2 e 10 opções." `400 PLATFORM_LEAD_FORM_QUESTION_OPTIONS_INVALID`.
   - **A3: Empty question label** → blocked on save: "Informe o texto da pergunta." `400 GENERIC_FIELD_REQUIRED` (`field: questions[n].label` — a plain required-string check with no dedicated VO behind it, same category as `AddressErrorCode.FIELD_REQUIRED` reused across address fields).
   - **A4: Manager removes a question that already has submissions** → allowed; a confirmation dialog explains existing submissions keep their own snapshot of the question (`docs/DOMAIN_MODEL.md` § `LeadFormSubmission`) and won't be affected.
   - **A5: Manager disables the module entirely** → teaser stops rendering on the hotsite; `/[slug]/lead-form` checks the manifest's `layout` array for a `LEAD_FORM` module with `enabled: true` and renders the same reason-neutral "Página indisponível" page as an unpublished hotsite (`UnavailablePage`: the top bar plus the message; M25-S30) when absent/disabled — **new logic**, not a reuse of an existing "disabled module → dedicated page unavailable" precedent (none existed prior to this milestone; verified against `apps/web/app/[slug]/booking/page.tsx`, which only checks `!manifest.isPublished`, never per-module `enabled`). Existing submissions and config are preserved, not deleted.
- **Postconditions:** `lead_form_configs` row reflects the new config; teaser section in `hotsite_configs.layout` updated.
- **Events Triggered:** none (config change, matches how other module config edits behave).

### **UC-038: Visitor Sees the Lead Form Teaser on the Hotsite**

- **Actor:** Guest | Customer
- **Preconditions:** `LEAD_FORM` module `enabled: true` in the tenant's manifest `layout`.
- **Trigger:** Visitor scrolls to the module's position in page order.
- **Main Flow:**
   1. `LeadFormModule` server component renders the teaser (title/subtitle/CTA), branded via `var(--ba-*)`, same shape as `BookingCtaModule` (`apps/web/shells/hotsite/components/BookingCtaModule.tsx`).
   2. Visitor clicks the CTA → navigates to `/[slug]/lead-form`.
- **Alternative Flows:**
   - **A1: Module `enabled: false`** → not rendered in the layout loop (filtered upstream in `buildHotsiteModuleRenderPlan`, `apps/web/features/platform/hotsite/page-model.ts`), same generic behavior as any disabled module.
- **Postconditions:** none (read-only render).
- **Events Triggered:** none.

### **UC-039: Guest Submits the Lead Form**

- **Actor:** Guest
- **Preconditions:** `audienceMode === 'GUEST_AND_CUSTOMER'`. Tenant hasn't exceeded `maxSubmissionsPerDay`. Visitor's IP hasn't exceeded `maxSubmissionsPerIpPerDay`.
- **Trigger:** Guest navigates to `/[slug]/lead-form` (directly or via the teaser CTA).
- **Main Flow:**
   1. Page fetches the live question catalog: `GET /public/platform/lead-form/:slug`.
   2. Guest fills mandatory name, email, phone, and any questions marked `required` (others optional).
   3. Guest completes the Turnstile challenge (widget auto-renders).
   4. Guest clicks "Enviar". Client sends `{ name, email, phone, answers[], turnstileToken }` to `POST /public/platform/lead-form/:slug/submissions`.
   5. Backend verifies `turnstileToken` via Cloudflare `siteverify` — as the first step of submission processing, before any other validation (moved here from the BFF in M20-S14; the BFF's `ALL_TRAFFIC` egress has no Cloud NAT, so its own outbound `siteverify` call had no route out).
   6. Backend validates required fields + `Email`/`PhoneNumber` VOs, then — before creating the row — checks `maxSubmissionsPerDay`/`maxSubmissionsPerIpPerDay` via repository count queries against `lead_form_submissions` (mirrors Chatbot's `checkNewSessionVolumeCaps`/`countByTenantAndDate`/`countByTenantIpAndDate` pattern exactly — this enforcement lives in the **backend**, not the BFF, correcting the discovery doc's original sketch).
   7. Backend creates `LeadFormSubmission`, snapshotting each answer's `{questionId, questionLabel, questionType, answerValue}`, computes `expiresAt` from the tenant's current `retentionMonths`.
   8. `LeadFormSubmissionReceived` published.
   9. Guest sees a success confirmation.
- **Alternative Flows:**
   - **A1: Turnstile challenge fails/expires** → inline error, "Verificação de segurança expirou, tente novamente"; form data preserved.
   - **A2: Rate limit exceeded (tenant-wide or per-IP)** → `429 PLATFORM_LEAD_FORM_DAILY_CAP_REACHED`, friendly message: "Muitas solicitações no momento, tente novamente mais tarde." — one code covers both layers, same grouping rationale as `CHATBOT_DAILY_CAP_REACHED`.
   - **A3: Required question left blank** → inline validation, full form re-shown with the error highlighted (never just the errored section). `400 GENERIC_FIELD_REQUIRED`.
   - **A4: Invalid email/phone format** → `400 EMAIL_FORMAT_INVALID` / `400 PHONE_FORMAT_INVALID` (reuses the existing VOs' own codes — never a bespoke code for the identical rule), same as guest booking's A1.
   - **A5: `audienceMode === 'CUSTOMER_ONLY'`** → this flow doesn't apply; see UC-040 A1.
   - **A6: Module was disabled between teaser render and page load** → the same neutral "Página indisponível" page as an unpublished hotsite (see UC-037 A5, UC-122), no form shown.
- **Postconditions:** `LeadFormSubmission` persisted, scoped to tenant, `customerId: null`.
- **Events Triggered:** `LeadFormSubmissionReceived` (`data.customerId: null`).

### **UC-040: Logged-In Customer Submits the Lead Form**

- **Actor:** Customer
- **Preconditions:** Customer authenticated (JWT `role: CUSTOMER`). Same rate-limit preconditions as UC-039.
- **Trigger:** Customer navigates to `/[slug]/lead-form`.
- **Main Flow:**
   1. Same as UC-039 steps 1–2, except name/email/phone are **pre-filled from the `Customer` profile** (editable) — visible autofill, not a hidden field.
   2. Turnstile + submit, same as UC-039 steps 3–8.
   3. Backend sets `customerId` on the submission from the JWT `sub`.
- **Alternative Flows:**
   - **A1: `audienceMode === 'CUSTOMER_ONLY'` and visitor is NOT authenticated** → redirected to a login-required gate screen (`journeys/guest/prototypes/lead-form/`, newly built by this milestone — no existing canonical `journeys/` precedent for this gate screen existed prior) with a link into the existing customer login flow (`journeys/customer/prototypes/login/00-login.html`); after login, returns to `/[slug]/lead-form`. `401 AUTH_UNAUTHORIZED`.
   - **A2–A5:** same as UC-039 A1–A4.
- **Postconditions:** `LeadFormSubmission` persisted with `customerId` set.
- **Events Triggered:** `LeadFormSubmissionReceived` (`data.customerId` set).

### **UC-041: Staff/Manager Views Leads Submissions**

- **Actor:** STAFF | MANAGER
- **Preconditions:** Authenticated staff/manager session.
- **Trigger:** Clicks "Leads" in the sidebar — a top-level nav item (an entry of the `DASHBOARD_NAV` registry, `apps/web/shells/dashboard/model/dashboard-nav.ts`), visible to both roles when shown, own dedicated screen (not nested inside hotsite editing), mirroring how Agenda/bookings get their own screen. **Gated, not unconditional**: only rendered when `GET /v1/tenants/lead-form/status` reports `enabled: true` for this tenant (fetched server-side in the dashboard shell layout) — a tenant entitled to `LEAD_FORM` that has never enabled the module never sees this item (a tenant that is not entitled to it sees the item locked, with a padlock, whatever the switch says: UC-125), since it would otherwise point at a screen that's permanently empty (unlike the Agenda/Loyalty items, which have no on/off switch: they are locked only when the tenant is not entitled to their feature).
- **Main Flow:**
   1. `GET /v1/tenants/lead-form/submissions?page=&pageSize=` — paginated, ordered `submitted_at DESC`.
   2. List renders one row per submission: name, email, phone.
   3. Staff/manager optionally types a non-empty term into a **basic** search box and clicks "Aplicar" (button-driven, not live/debounced — M20-S13); `GET .../submissions?page=&pageSize=&search=` — matches partially, case-insensitively, across name, email, and any question's label/answer, OR-ed together (M20-S12).
   4. Staff/manager optionally opens **advanced filters** instead and adds one or more rows, each picking a question from a dropdown (populated by `GET .../submissions/filter-options`, which includes questions from past submissions even if since edited/removed from the live form) and typing a non-empty value to match, then clicks "Aplicar filtros"; `GET .../submissions?page=&pageSize=&filters=` — every filter row must match (AND), each scoped to its own specific question — e.g. "estado civil contém casado" AND "mora contém São Paulo" returns only submissions matching both, never a submission that merely contains both words somewhere unrelated (M20-S12/S13).
   5. Staff/manager optionally sets a **date range** ("De" / "Até"), independent of and combinable with either search mode above — `GET .../submissions?page=&pageSize=&submittedFrom=&submittedTo=`. Interpreted in the tenant's own timezone (`settings.businessHours.timezone`), both dates inclusive — "leads from Aug 1–15" (M20-S12/S13).
   6. Staff/manager clicks a row → `GET /v1/tenants/lead-form/submissions/:id` → detail view: full name/email/phone + every question label + submitted answer, in question order, plus `submittedAt` and whether the submitter was an authenticated customer or a guest (`customerId` presence, M20-S10).
- **Alternative Flows:**
   - **A1: No submissions yet** → empty state with a short explainer and a link back to the module config (if not yet enabled).
   - **A2: A submission's `answers` snapshot references a question no longer in the current config** → renders fine regardless, since the snapshot is self-contained (no live lookup needed) — this is also why the advanced filter's question dropdown includes historical, now-removed questions (A4).
   - **A3: Search/filters/date range yield no matches** → distinct empty state from A1 ("nenhum resultado para esta busca", not "nenhum envio ainda") — the module may well have real submissions, just none matching the current criteria.
   - **A4: Advanced filter's question dropdown includes a question no longer in the live `LeadFormConfig`** → selectable and searchable like any other; matches by the snapshotted `questionLabel` text, never a live lookup against the current config (see `docs/DATABASE_SCHEMA.md` § `platform.lead_form_answers`).
   - **A5: `submittedFrom` is after `submittedTo`** → `400`, rejected before the query runs.
   - **A6: `search` and `filters` both provided in the same request** → `400 GENERIC_VALUE_INVALID`, rejected before the query runs (they are mutually exclusive — see `docs/API_CONTRACTS.md`).
- **Postconditions:** none (read-only).
- **Events Triggered:** none.
- **Not implemented:** CSV export — removed from this milestone's scope entirely, not merely deferred behind a smaller replacement. This is a real, accepted trade-off, not an oversight: `UC-043`'s daily retention purge is unconditional and permanent (no export, no backup, no bulk-download path exists before a submission is deleted at the end of its retention window). A manager who wants to preserve lead data long-term today has only the read-only detail view, one submission at a time.

### **UC-042: Manager Configures Lead Form Settings**

- **Actor:** Staff member with `MANAGER` role
- **Preconditions:** Manager on the tenant settings page (`/dashboard/settings`, UC-026 pattern).
- **Trigger:** Manager edits any field in the "Formulário de contato" settings section.
- **Main Flow:**
   1. Manager sets "Retenção de leads" — 1–24 months (default shown: 6).
   2. Manager optionally sets "Limite de envios por dia" — 1–1000 (default shown: 100) — a tenant-wide daily cap, abuse protection, not cost protection (this platform incurs no per-submission cost, unlike Chatbot's LLM-call caps, so there's no reason to keep this Ikaro-only).
   3. Manager optionally sets "Limite por visitante por dia" — 1–100 (default shown: 3) — raise this if legitimate visitors are being falsely blocked (e.g. a tenant with heavy mobile traffic behind carrier-shared IPs).
   4. `PATCH /v1/tenants/settings` (existing endpoint, extended with `leadForm.retentionMonths`/`leadForm.maxSubmissionsPerDay`/`leadForm.maxSubmissionsPerIpPerDay` — any subset, partial update).
   5. Each field validated against its own bound by `LeadFormSettingsValidator` (mirrors `BookingSettingsValidator`'s per-field dedicated-code pattern); persisted.
- **Alternative Flows:**
   - **A1: `retentionMonths` outside 1–24** → `400 PLATFORM_SETTINGS_LEAD_FORM_RETENTION_MONTHS_INVALID`.
   - **A2: `maxSubmissionsPerDay` outside 1–1000** → `400 PLATFORM_SETTINGS_LEAD_FORM_MAX_SUBMISSIONS_PER_DAY_INVALID`.
   - **A3: `maxSubmissionsPerIpPerDay` outside 1–100** → `400 PLATFORM_SETTINGS_LEAD_FORM_MAX_SUBMISSIONS_PER_IP_PER_DAY_INVALID`.
- **Postconditions:** `settings.leadForm.{retentionMonths,maxSubmissionsPerDay,maxSubmissionsPerIpPerDay}` updated (whichever were included). `retentionMonths` affects only **future** submissions' `expiresAt` — already-stored submissions keep the `expiresAt` computed at their own insert time. The two caps take effect on the *next* submission attempt after saving — no retroactive effect on already-accepted submissions.
- **Events Triggered:** none.

### **UC-043: System Purges Expired Lead Form Submissions**

- **Actor:** System (Cloud Scheduler cron)
- **Preconditions:** none — runs daily regardless of tenant activity.
- **Trigger:** GCP Cloud Scheduler → `ikaro-cron-lead-form-retention` Pub/Sub topic (mirrors `ikaro-cron-loyalty-expiry`), daily.
- **Main Flow:**
   1. Handler deletes every `lead_form_submissions` row where `expires_at < now()`, a cross-tenant scan using the standalone `(expires_at)` index (not the `(tenant_id, expires_at)` composite, which this unscoped query can't seek).
   2. `POST /cron/lead-form-retention` provides the same trigger locally/manually (M17-S03 precedent).
- **Alternative Flows:**
   - **A1: No expired rows** → no-op, idempotent.
- **Postconditions:** expired submissions permanently removed.
- **Events Triggered:** none (matches `ExpirePointsJob`'s own "no event on expiry" precedent).

---

## Admin Reminders & Notifications

### **UC-018: Admin Receives Daily Schedule Reminder**

> **Cron scheduling note (applies to UC-018, UC-019, UC-020):** A single global cron fires every 30 minutes. On each fire it queries `tenants` for records whose current local time (UTC offset from `settings.businessHours.timezone`) equals 06:00. Only those tenants are processed. This ensures "6 AM tenant-local" without per-tenant scheduled jobs.

- **Actor:** System (scheduled job) & `MANAGER`-role staff (the recipients — see A2)
- **Preconditions:** The tenant has at least one active manager account
- **Trigger:** System cron job runs at 6 AM tenant-local time
- **Main Flow:**
  1. System queries all APPROVED bookings for today
  2. System fetches customer details, service details
  3. System sends email to the tenant's managers (A2) with:
     - List of customers arriving today
     - Service each customer booked
     - Appointment times
     - Customer phone (for contact)
     - Any notes from booking
  4. Each manager receives the email at 6 AM
  5. Manager can review day's schedule

- **Alternative Flows:**
  - **A1: No bookings today** → System sends: "You have no bookings scheduled for today"
  - **A2: Multiple recipients** → The email goes to the tenant's managers, one claim per `(template, recipient)` (`staffPort.getManagerEmails`, `send-admin-daily-schedule-reminder-notification.use-case.ts`); `STAFF`-role members do not receive it (future: per-staff scheduling). A tenant with no manager email sends nothing

- **Postconditions:** Admin informed about today's bookings
- **Events Triggered:** None; `AdminDailyScheduleReminder` is a cron-published Command, not a domain event

---

### **UC-019: Customer Receives Booking Reminder (Day Before)**

- **Actor:** System (scheduled job) & Customer / Guest
- **Preconditions:** Booking is APPROVED and appointment is tomorrow
- **Trigger:** System cron job runs at 6 AM
- **Main Flow:**
  1. System queries all APPROVED bookings scheduled for tomorrow
  2. For each booking:
     - If guest (not authenticated): send email to guest email
     - If customer (authenticated): send email to customer email
  3. Email contains:
     - Customer name
     - Service name(s)
     - Appointment date & time
  4. Customer/guest receives reminder email

- **Alternative Flows:**
  - **A1: Customer cancelled** → Skip (booking not APPROVED)
  - **A2: Multiple reminders** → Only one reminder per booking (check history)

- **Postconditions:** Customer reminded of upcoming appointment
- **Events Triggered:** None; `BookingReminderDue` is a cron-published Command, not a domain event (Notification Context sends the email)

---

### **UC-020: Customer Receives Booking Reminder (Day Of)**

- **Actor:** System (scheduled job) & Customer / Guest
- **Preconditions:** Booking is APPROVED and appointment is today
- **Trigger:** System cron job runs at 6 AM
- **Main Flow:**
  1. System queries all APPROVED bookings scheduled for today
  2. For each booking:
     - If guest (not authenticated): send email to guest email
     - If customer (authenticated): send email to customer email
  3. Email contains:
     - Customer name
     - Service name(s)
     - Appointment time (e.g., "Your appointment is at 10:00 AM")
  4. Customer/guest receives reminder email

- **Alternative Flows:**
  - **A1: Customer cancelled** → Skip (booking not APPROVED)

- **Postconditions:** Customer reminded of appointment today
- **Events Triggered:** None; `BookingReminderDueToday` is a cron-published Command, not a domain event (Notification Context sends the email)

---

## Authentication & Login

### **UC-021: Customer Login**

- **Actor:** Customer (unauthenticated)
- **Preconditions:** Customer has Google account.
- **Trigger:** Customer clicks "Entrar" on a specific tenant's hotsite (the OAuth flow always carries that tenant's slug)
- **Main Flow:**
  1. System redirects to Google OAuth, with the tenant slug encoded in the OAuth state
  2. Customer logs in with Google account
  3. Google returns: googleOAuthId, email, name
  4. System finds or creates a Customer record scoped to that tenant (`handleTenantLogin` → `POST /internal/customers`)
  5. Session created for that tenant; customer redirected to the tenant's hotsite (`/{slug}`), now in logged-in state

- **Alternative Flows:**
  - **A1: No existing bookings in this tenant** → Customer can choose any service to start booking
  - **A2: First time customer** → System creates the Customer record in this tenant (main flow step 4)
  - **A3: Customer's profile has no phone number or no default address** → After landing on the tenant's hotsite (main flow step 5), an inline, non-dismissible "Complete seu perfil" prompt (`InformationCompletionPrompt`, `apps/web/features/customer/components/InformationCompletionPrompt.tsx`) is shown while **either** `phone` or `defaultAddress` is missing, and collects **both** (a valid phone and a filled address, per the tenant's address spec). Submits `{ phone, defaultAddress }` via `PATCH /customers/me`. Once both are set, the prompt is hidden on all future logins. (Unblocks UC-002's phone precondition — see UC-002 A11.) Implemented in `M13-S14`.

- **Postconditions:** Customer logged in to one tenant. Session scoped to that tenant.
- **Events Triggered:** None (read operation)

> **Descoped — Case B, multi-tenant selection at login (decided 2026-06-24, `M13-S14` discovery session):** an earlier design considered a tenant-selection screen (`/select-tenant`) for a customer logging in via a generic, tenant-agnostic entry point not tied to any specific hotsite — analogous to staff's `/select-staff-tenant`. No such entry point exists in this product: every customer login starts from a specific tenant's hotsite, which always supplies the tenant slug directly (main flow step 1), so the BFF's multi-tenant OAuth branch (`handleMultiTenantLogin`'s 2+-tenant case, `POST /auth/token`) is unreachable from any shipped UI and was removed. **Multi-tenant customers are still fully supported** (see invariant 5 in `CLAUDE.md` §2) — they simply log into whichever tenant's hotsite they started from, then use UC-023 below to move between tenants they already belong to. If a tenant-agnostic entry point is ever built, login-time selection should be redesigned then against real requirements, not resurrected from this draft.

---

### **UC-022: Staff Login (Single or Multi-Tenant)**

> **Updated (`M13-S13`/`M13-S15`):** staff are multi-tenant-capable, the same way customers are (`UNIQUE(tenant_id, google_oauth_id)`, not a global unique constraint — see `CLAUDE.md` §2 invariant 6). A staff member is always provisioned `is_active=true` at invite time; there is no "invite not yet accepted" `is_active=false` state to activate from. The `/auth/first-login` flow this UC previously routed into was deleted — Google-callback login either succeeds directly or redirects to `/auth/error?reason=<code>`.

- **Actor:** Staff member (unauthenticated)
- **Preconditions:** An active `Staff` record exists in the target tenant for the staff member's email (created by an invite, UC-028); the Google account is linked to it on the first successful login.
- **Trigger:** Staff clicks "Login" on `/dashboard/login` (requires `?tenantSlug=` — see UC-025's linked note on invite-link format)
- **Main Flow:**
  1. System redirects to Google OAuth
  2. Staff logs in with Google account
  3. Google returns: googleOAuthId, email, name
  4. System resolves the tenant from the `tenantSlug` carried in the OAuth state (staff login is **per-tenant**, not a lookup across every tenant the Google account belongs to) and finds the `Staff` record in that tenant by the Google account's email
  5. **Case A: An active `Staff` record is found in that tenant**
     - If the record is not yet linked to this Google account, the BFF links it (invite acceptance, UC-028); session created scoped to that tenant; staff redirected to `/dashboard`
  6. **Case B: No usable record, or the login cannot complete**
     - System redirects to `/auth/error?reason=<code>`. `tenantSlug` is appended to every redirect that follows a successful tenant lookup (`redirectStaffLoginError`, `auth-staff-login.flow.ts`) but is **omitted** for `tenant-not-found` (the slug did not resolve, `auth-staff-login.flow.ts`) and `no-tenant` (there is no slug, `auth-controller-flow.service.ts`). The BFF emits: `tenant-not-found` (unknown slug), `invite-not-found` (no `Staff` record with this email in the tenant, or the record was erased between the lookup and the link: the link call answers `404`), `staff-deactivated` (record is `is_active=false`, or the link call was refused as deactivated), `email-mismatch` (link rejected: the Google email does not match the invited one), `account-linked-elsewhere` (the record is already linked to a different Google account), and `no-tenant` (the login started without a `tenantSlug`). `not-a-staff-member` is also rendered by the error page but is not emitted by this flow today

- **Alternative Flows:**
  - **A1: Staff switches tenant from `/select-staff-tenant`** → a staff member whose Google account is linked to 2+ active `Staff` records can switch tenant **after** login from the `/select-staff-tenant` screen (`GET /auth/staff-tenants` lists them, `POST /auth/switch-staff-tenant` with body `{ staffId }` — the `Staff` row to switch to, `SwitchStaffTenantSchema` — issues the new tenant-scoped session). It is a post-login switch screen, not a step of the sign-in itself. (`GET /staff/me/tenants` is a separate, internal-only backend route — not the BFF-exposed one the client actually calls.)

- **Postconditions:** Staff logged in, session scoped to the selected tenant.
- **Events Triggered:** None (read operation)

---

### **UC-023: Customer Switches Tenant**

- **Actor:** Authenticated customer (logged in)
- **Preconditions:** Customer belongs to multiple tenants. Currently in one tenant.
- **Trigger:** Customer clicks "Trocar empresa" in `HotsiteAuthBar`'s avatar dropdown — shown only when `GET /v1/customers/tenants` returns at least one other tenant (the JWT itself carries no tenant count, just `{ sub, tenantId, tenantSlug, tenantName, userName, role, locale }`)
- **Endpoint:** `GET /v1/customers/tenants` (list) + `POST /v1/auth/switch-tenant { targetTenantId }` (CUSTOMER)
- **Main Flow:**
  1. System shows list of other tenants customer belongs to (excluding current), via `/switch-tenant` page
  2. Customer selects: "SuperClean"
  3. Old JWT expires client-side — no active revocation (stateless JWT)
  4. BFF validates customer belongs to target tenant; issues new JWT scoped to `tenant_b`
  5. Customer redirected to SuperClean's hotsite
  6. Customer sees: SuperClean's bookings and SuperClean's loyalty (8 active points)

- **Alternative Flows:**
  - **A1: Customer has only one tenant** → "Trocar empresa" item hidden entirely (not disabled)

- **Postconditions:** Customer switched to different tenant. Session scoped to new tenant.
- **Events Triggered:** None
- Implemented in `M13-S14` (folded in from the original `M13-S30`).

---

## Platform & Tenant Management

### **UC-024: Platform Operator Provisions New Tenant (REST API)**

- **Actor:** Ikaro platform operator (developer / internal ops)
- **Preconditions:** Operator can open an IAP SSH session to the on-demand relay VM; the relay service account has backend `roles/run.invoker` and Secret Manager access to `PLATFORM_ADMIN_KEY` plus `INTERNAL_API_KEY`. Self-service signup (UC-127) is the default way to create a tenant; this operator route is the exception path for exempt and partner tenants. Self-signup does **not** call it: it provisions through the signup-only `POST /internal/signup/tenant`, which provisions through the same `TenantProvisioningService` as this route (this route also requires a `registrationId`, below).
- **Trigger:** A new car-wash company is signed up and needs a tenant provisioned on the platform.
- **Security:** Four independent layers (M17):
  1. **Cloud Run internal ingress** — the backend is not publicly reachable.
  2. **IAP relay VM + IAM identity** — the operator reaches the VM through IAP; its service account reaches the internal backend with `roles/run.invoker`.
  3. **`INTERNAL_API_KEY`** — global `InternalApiGuard` validates `X-Internal-Key`.
  4. **`PLATFORM_ADMIN_KEY`** — `PlatformAdminGuard` validates `X-Platform-Admin-Key`.

- **Main Flow:**
   1. The operator first reserves an `OPERATOR` registration with `POST /internal/billing/registrations` (optionally `exempt: true` and a `taxId`; `scripts/provision-tenant.sh` does this), then calls:
      ```http
      POST /internal/tenants
      X-Platform-Admin-Key: <PLATFORM_ADMIN_KEY>
      X-Internal-Key: <INTERNAL_API_KEY>
      Content-Type: application/json

      {
        "name": "AutoWash Pro",
        "slug": "autowash-pro",
        "adminEmail": "owner@autowashpro.com.br",
        "country_code": "BR",
        "timezone": "America/Sao_Paulo",
        "registrationId": "uuid-v7 returned by the registration call"
      }
      ```
      *(With Billing, UC-110 / UC-137: the body also takes a **required** `registrationId` (a UUID). Every provisioning, operator or self-signup, goes through one pattern: a Billing registration reserved first is the single place that holds the billing intent of the new tenant: the optional `exempt` flag (operator source only), the tax identity and, for self-signup, the Google `sub` and the accepted terms. This route carries no tax id, no `exempt` and no feature list: Platform validates only the *shape* of `registrationId`, never reads Billing, and puts it on the event. Refusing an unknown or already `COMPLETED` registration is the Billing handler's job (UC-110 A8), and Platform does not pre-check that the country has prices (`BILLING_NO_PRICE_FOR_COUNTRY` surfaces from UC-110 A2). A trial always grants every feature, so there is no feature subset at provisioning. `scripts/provision-tenant.sh` reserves the registration for you: it keeps the four existing positionals (`<name> <slug> <adminEmail> <country_code> [timezone]`) and accepts, after them, `--exempt` and `--tax-id <id>` (both sent to the registrations call: the tax id is optional because the operator is trusted, and an operator tenant without one simply has the manager type it in the billing page, UC-110 A7). The registration id always comes from the registrations call's response (there is no way to pass one by hand), so it is valid by construction; if the tenant call is then refused with an HTTP 4xx the script releases the registration it reserved (`POST /internal/billing/registrations/{id}/release`, best effort) and running it again reserves a new one; after a timeout, a network error or a 5xx it does **not** release (the tenant may have committed, and its `RESERVED` registration is what the Billing handler completes), and the one-hour sweep clears an orphaned one (M26-S24). Contract: `docs/API_CONTRACTS.md` § Billing — Provider Webhooks and Internal API.)*
   2. `InternalApiGuard` validates `X-Internal-Key`; then `PlatformAdminGuard` validates `X-Platform-Admin-Key` using `crypto.timingSafeEqual` → rejects with `401` if either key is invalid.
   3. System validates inputs: slug format (`/^[a-z0-9-]+$/`), slug uniqueness, email format, supported two-letter ISO `country_code`, IANA timezone and the `registrationId` shape (a UUID, `400` otherwise). Platform validates nothing billing-related beyond that: the tax id, the exempt flag and the registration's contents belong to Billing.
   4. System creates `platform.tenants` row with default settings.
   5. System creates `platform.hotsite_configs` row (`is_published = false`).
   6. System publishes `TenantProvisioned` event. *(It carries `countryCode`, `timezone` and the `registrationId`; the Billing context creates the subscription from that registration, UC-110.)*
   7. Returns `201`:
      ```json
      { "tenantId": "uuid-v7", "name": "AutoWash Pro", "slug": "autowash-pro" }
      ```
   8. **Asynchronously** — Staff context (M04-S06) handles `TenantProvisioned` → creates first MANAGER `Staff` row (always `is_active = true`; there is no inactive-until-accepted state) → publishes `StaffInvited`.
   9. **Asynchronously** — Notification context (M11) handles `StaffInvited` → sends invitation email to `adminEmail` in the tenant's locale (`tenant.locale`, falling back to the default locale: BR tenants get pt-BR; *planned with Billing: a US tenant gets en, once the US path ships (M28)*).

- **Alternative Flows:**
   - **A1: Missing or invalid `X-Internal-Key` or `X-Platform-Admin-Key` header** → `401` Problem Detail
   - **A2: Slug already taken** → `409` Problem Detail: `"Slug 'autowash-pro' is already in use"`
   - **A3: Invalid slug format** → `400` Problem Detail
   - **A4: Invalid email** → `400` Problem Detail
   - **A5: Invalid `country_code` format** → `400` Problem Detail: country code must be exactly two letters
   - **A6: Unsupported `country_code`** → `400` Problem Detail: country is not supported by the platform
   - **A7: Invalid IANA timezone** → `400` Problem Detail
   - **A8: Missing or malformed `registrationId`** → `400` Problem Detail; nothing is created.
   - **A9: Reserved slug** (a word the platform keeps for its own routes, `SIGNUP_SLUG_RESERVED`) → `422` Problem Detail; nothing is created. This is the one new slug rejection: the existing A2 (`PLATFORM_SLUG_ALREADY_TAKEN`, `409`) and A3 (`SLUG_FORMAT_INVALID`, `400`) codes and statuses are unchanged on this operator route (the public signup routes use `SIGNUP_SLUG_TAKEN` / `SIGNUP_SLUG_INVALID` / `SIGNUP_SLUG_RESERVED`, UC-127 A1). `scripts/provision-tenant.sh` reports a failed tenant call generically (`relay_curl` runs `curl --fail-with-body`, which treats every non-2xx status alike), so `422` is reported like the `400` / `409` statuses; no script change (M26-S22). The owner slug (`PLATFORM_OWNER_TENANT_SLUG`) is the one reserved word this route accepts; with the variable unset every reserved word is refused.

- **Postconditions:** `platform.tenants` + `platform.hotsite_configs` rows created. `TenantProvisioned` event published. First MANAGER staff and invitation email handled asynchronously by M04-S06 and M11.
- **Events Triggered:** `TenantProvisioned` (synchronous) → triggers `StaffInvited` (asynchronous, via M04-S06)

---

### **UC-025: Admin First Login (Accepts Invite)**

> **Updated (`M13-S13`):** a staff row is provisioned `is_active=true` at invite time (see UC-028) — it is never created inactive. "Pending" is signaled by `google_oauth_id IS NULL`, not by `is_active`. This use case only **links** a Google account to an already-active row (`LinkGoogleAccountUseCase`); it never flips `is_active`. The invite link format is `/dashboard/login?tenantSlug=<slug>` (see the anti-pattern note in `CLAUDE.md`/`docs/ANTI_PATTERNS.md` on staff hotsite login links needing `?tenantSlug=`).

- **Actor:** Invited staff member (received invitation email from UC-024 or UC-028)
- **Preconditions:** Staff row exists for the invited email with `is_active = true` and `google_oauth_id IS NULL`. The tenant exists (there is no deactivated tenant state; a suspended tenant's login is not blocked, UC-121).
- **Trigger:** Staff member clicks the invitation link in the email and authenticates with Google OAuth.
- **Main Flow:**
   1. System redirects to Google OAuth login.
   2. Staff member authenticates with Google using the invited email address.
   3. System receives Google callback with `google_oauth_id` and `email`.
   4. System finds the `staff` row by `(tenant_id, email)` where `google_oauth_id IS NULL`.
   5. System links the account: sets `google_oauth_id` on the row (`is_active` is already `true`, untouched).
   6. System creates a JWT session (`tenantId`, `tenantSlug`, `role`).
   7. System redirects to the dashboard.
   8. Staff member sees: "Bem-vindo(a)! Sua conta está pronta." **Not enforced today:** no such message exists in the web app or the locale files.

- **Alternative Flows:**
   - **A1: Google email does not match invited email** → System shows error: "Por favor, use o e-mail para o qual você foi convidado(a)."
   - **A2: Staff already linked (`google_oauth_id` already set)** → System treats as normal login (UC-022).
   - **A3: *(removed, M27-S03e)*** — tenants have no deactivated state (`platform.tenants.is_active` was dropped): a suspension is the only state that ends access, and it does not block sign-in (UC-121); a purged tenant's slug no longer exists.
   - **A4: Staff row is `is_active = false` (deactivated)** → System redirects to `/auth/error?reason=staff-deactivated` — linking never reactivates a deactivated staff member (see UC-031).

- **Postconditions:** `staff.google_oauth_id` set. Staff logged in and on the dashboard.
- **Events Triggered:** None

---

### **UC-026: Admin Edits Tenant Settings**

- **Actor:** Staff member with `MANAGER` role (to save changes)
- **Preconditions:** Admin is authenticated. `GET /tenants/settings` (viewing the screen) allows `STAFF`|`MANAGER`; `PATCH /tenants/settings` (saving changes) is `MANAGER`-only. The API read is open to `STAFF`, but the dashboard settings screen itself is `MANAGER`-only (`apps/web/proxy.ts` `MANAGER_ONLY_ROUTES` includes `/dashboard/settings`; a STAFF user is sent back to the dashboard home) — so STAFF can call the read endpoint but never reaches the screen.
- **Trigger:** Admin clicks "Configurações" → "Geral" in the dashboard.
> **Scope expanded (`M13-S31`):** the shipped settings form covers substantially more than the original draft below — `booking.autoApproveEnabled` (the tenant default approval mode: a service with no `defaultApprovalMode` of its own inherits `AUTO_CONFIRM` when true, `MANUAL_APPROVAL` when false — read via `getAutoApproveEnabled` in the recurring-schedule request use case, `resolveApprovalMode` in `service-result.mapper.ts`, and per request by the one-off customer and guest booking use cases, which create the booking `APPROVED` when every service of the basket resolves to `AUTO_CONFIRM` — UC-001, UC-002), `minBookingAdvanceHours`, `maxBookingAdvanceDays`, `slotGranularityMinutes`, `welcomeStaffScreenDays`; `loyalty.expiryWarningDays`, `enableNotifications`, `notificationMinPoints` (the form and validator accept all three, but the weekly warning job reads only `notificationMinPoints`: `expiryWarningDays` and `enableNotifications` have no runtime effect yet); read-only **Localização** (`countryCode`-driven, see `docs/TENANTS_SETTINGS_SCHEMA.md`); and `businessInfo.socialLinks`. (The former **Notificações** section / `notification.fromEmail` was removed in `M18-S09` — emails are always sent From the platform sender with Reply-To = `businessInfo.email`.) See `docs/TENANTS_SETTINGS_SCHEMA.md` for the authoritative field list — the list below is illustrative, not exhaustive.

- **Main Flow:**
   1. System loads current `tenants.settings` JSONB and displays form with current values:
      - **Nome do estabelecimento** (edit allowed — saved via a **separate** `PATCH /tenants` call, not part of the settings PATCH, since `name`/`slug` are plain columns, not part of the `settings` JSONB)
      - **Slug** (read-only after creation — shown as info only)
      - **Janela de cancelamento** (horas) — default 48 h
      - **Validade dos pontos de fidelidade** (dias) — default 180 d
      - **Horário de funcionamento** — days of week + open/close times
      - **Fuso horário** — set at signup (default `America/Sao_Paulo`) and **never changed by a manager**: the backend refuses a different value (A4)
      - **Buffer entre agendamentos** (minutos) — prep time between bookings, default 60
      - **Endereço, telefone e e-mail do estabelecimento** — `settings.businessInfo` (M12-S06); all optional. Shown on the hotsite `CONTACT` module when its `showAddress`/`showPhone`/`showEmail`/`showMap` flags are enabled (`docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § CONTACT, `docs/TENANTS_SETTINGS_SCHEMA.md` §6)
      - **Conhecimento do assistente (chatbot)** — `settings.chatbot.knowledgeText` (`docs/TENANTS_SETTINGS_SCHEMA.md` §7); free-form textarea (policies, FAQ, tone notes), max 4000 characters (`maxKnowledgeTextLength`, a fixed platform default, not shown in this form — see below). Read by UC-033's system-prompt assembly alongside live services/prices. The other `settings.chatbot` fields (the 8 volume/cost caps, `llmProvider`/`llmModel`) are deliberately **not** in this form — fixed platform defaults for MVP, resolved `tenant override ?? the tenant's tier value` at read time, only ever set by a developer directly on a specific tenant's row when Ikaro grants an explicit override (see `docs/TENANTS_SETTINGS_SCHEMA.md` §7 for the full rationale)
      - (see scope-expansion note above for the full M13-S31 field set)
   2. Admin updates values.
   3. Admin clicks "Salvar".
   4. System validates all fields (see `docs/TENANTS_SETTINGS_SCHEMA.md` for rules).
   5. System updates `tenants.settings` JSONB, and `tenants.name` via a separate call if changed.
   6. Admin sees: "Configurações salvas com sucesso."

- **Alternative Flows:**
   - **A1: Invalid field value** → System highlights the specific field with an error message and prevents save.
   - **A2: Slug change attempted** → Slug field is read-only; system ignores any manipulation attempt.
   - **A3: Rename fails after settings already saved** → Since settings-save and rename are two independent calls, the system distinguishes this partial-failure case in its error messaging rather than showing one generic error that would incorrectly imply nothing was saved.
   - **A4: Timezone change attempted** → `422 PLATFORM_TENANT_TIMEZONE_IMMUTABLE`, nothing saved. The timezone is set once at provisioning because Billing keeps an immutable snapshot of it; only an operator corrects it, by runbook (`docs/RUNBOOKS.md` § Correct a tenant's timezone (operator)), updating the tenant's zone, the subscription's zone, `trial_ends_at` and the trial's item rows together, and only for a tenant still in its trial with no charge and no bookings (TD61). The dashboard shows the zone read-only and the form never sends it.

- **Postconditions:** `tenants` row updated. New settings apply to all future operations (bookings, loyalty) for this tenant.
- **Events Triggered:** None (settings are read fresh on each request)
- **Not implemented:** no audit log of settings changes exists (who/what/when) — do not assume one when building on top of this use case.

---

### **UC-027: Tenant Admin Manages Hotsite Content & Branding**

- **Actor:** Staff member with `MANAGER` role.
- **Preconditions:** Admin is authenticated. `hotsite_configs` row exists for this tenant (created on tenant onboarding or first access).
- **Trigger:** Admin clicks "Branding" or "Hotsite" in the dashboard
- **Editor presentation (TD55):** `/dashboard/hotsite` opens in the **visual editor** — a persistent preview of the draft, a command row (Templates, Branding and style, Organize modules, Sharing, Edit in detail, Publish, View published site) and a contextual inspector. Sections A–C below are edited there in place (Branding and style, Organize modules with each module's panel, Sharing with the Google/WhatsApp simulation); an unapplied module edit must be applied or discarded before leaving it, and Publish is disabled until then. The tabbed editor (Templates / Branding / Layout / SEO / Manifesto, with its Preview and per-module "Configurar" screen) is the secondary path, reached through **Edit in detail** and left through **Back to visual editing** with the unsaved draft preserved. Section D (Manifesto) and Unpublish exist only in that secondary path. The flow and fields below are the same in both presentations.
- **Templates (TD56):** the manager can start from one of six platform-owned compositions. The catalogue (`GET /v1/tenants/hotsite/templates`) and the pure apply operation (`POST /v1/tenants/hotsite/templates/:templateId/apply`, which returns a draft and persists nothing) are served by the API (`docs/API_CONTRACTS.md`, rules in `docs/BUSINESS_LOGIC_REFERENCE.md` § Hotsite template application); the picker is the editor's first command (and the first tab of the tabbed editor), shows the same six cards over the same draft in both, and applying a card is also its preview: the draft and the persistent preview change at once and nothing is published. Applying keeps the tenant's identity, SEO, services, booking configuration, lead-form and chatbot state, gallery images and testimonials. The applied card is highlighted for the session only (the manifest stores no template marker). If the apply would replace images the manager uploaded themselves (hero, about, booking or section backgrounds, a collage), a confirmation warns that they are removed when the draft is saved; a template that brings sample testimonials shows a notice to edit or remove them before publishing. **Undo template** puts back the presentation held just before the last apply (one step), asks first when the draft was edited since, and is dropped by a new apply or a successful Publish. A failed apply leaves the draft untouched and offers a retry.
- **Main Flow:**
   1. System loads current `hotsite_configs` for this tenant
   2. System displays two sections:
      
      **Section A: Branding**
      - Primary color (hex picker)
      - Secondary color (hex picker)
      - Background color (hex picker)
      - Text color (hex picker)
      - Logo URL (text input or upload)
      - Heading font family (dropdown or text)
      - Body font family (dropdown or text)
      - Border radius (`sharp` | `rounded` | `soft` | `pill`)
      - Button radius (optional: `sharp` | `rounded` | `pill`; unset follows the border radius)
      - Heading weight (optional: 400–900) and uppercase headings (optional switch)
      - Button style (`filled` | `outline` | `ghost`)
      - Spacing (`compact` | `comfortable` | `spacious`)
      - Shadow style (`none` | `subtle` | `strong`)
      - Button background color (optional, overrides primary color on buttons)
      - Button text color (optional)
      
      **Section B: Layout / Modules** (drag-drop list of module types — the 12 `HotsiteModuleType` values open to every tenant (a 13th, `TRIAL_SIGNUP_CTA`, only the platform-owner tenant may hold: contract built in M26-S26, its row in this list and its panel built in M26-S34 — UC-131): HERO, SERVICE_LIST, GALLERY, TESTIMONIALS, BOOKING_CTA, ABOUT, CONTACT, FOOTER built in M12/M13-S36, then CHATBOT and LEAD_FORM, and finally NAVIGATION and CONTENT_BLOCK (TD56). A layout that lacks a type gets it as a disabled row, NAVIGATION always first)
      - [x] NAVIGATION (the top-bar links, each scrolling to an **enabled** section; at most 6; an optional header button to the booking form or the lead form) — toggle on/off; pinned first (a lock, no drag handle). Turning off a section an enabled navigation links to asks to remove those links first
      - [x] HERO (title, subtitle, optional background image upload) — toggle on/off
      - [x] SERVICE_LIST (services from catalog, with price/points badges) — toggle on/off
      - [x] GALLERY (booking after-photos + curated images) — toggle on/off + limit (6 default)
      - [x] BOOKING_CTA (call-to-action linking to the booking page) — toggle on/off
      - [x] TESTIMONIALS (author, text, optional rating; grid, carousel or editorial quote) — toggle on/off
      - [x] ABOUT (markdown body + optional image, configurable position) — toggle on/off
      - [x] CONTENT_BLOCK (one of six closed variants — trust points, steps, photo collage, technical highlight, statement over an image, immersive statement — with its title, optional markdown text and optional button) — toggle on/off
      - [x] CONTACT (address/phone/email/WhatsApp/map, each independently toggleable) — toggle on/off
      - [x] FOOTER (site footer showing the tenant's business info plus its own `FooterModuleData` fields; see `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` section 4) — toggle on/off
      - [x] LEAD_FORM (configurable lead-capture form with up to 20 custom questions; configured per UC-037) — toggle on/off
      - [x] CHATBOT (AI-assisted FAQ widget scoped to the tenant's own business data) — toggle on/off; drill-down config carries only `variant` (`bubble`|`inline`), `accentColor`, `botName`, `welcomeMessage` — everything cost/security-sensitive (`knowledgeText`, the volume/cost caps) is deliberately excluded from this module data and lives on the tenant settings page instead (UC-026) or isn't tenant-editable at all (`docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § CHATBOT). This config screen also carries a standing (non-dismissible) disclosure note: the assistant depends on Ikaro-managed AI provider credits, and a temporary provider/credit shortfall disables the widget automatically until resolved — no tenant action needed

      **Section C: SEO** (M12-S09; share image added M18-S03)
      - Title (text input, max 60 chars) — overrides the generated `<title>` for search results and social sharing
      - Description (textarea, max 158 chars) — overrides the generated meta description
      - Both optional; left blank (`null`) → hotsite falls back to a generated title/description based on the tenant's name and city/state
      - Share image (upload) — a dedicated landscape image for the Open Graph card shown when the hotsite link is shared on social media/WhatsApp; auto-cropped to 1200×630 on upload. Separate from the Branding tab's Logo — the logo is a small/square brand mark (login page, topbar, footer), not sized for a share card. Optional; left blank → no share image is included (no fallback to the logo)

      **Section D: Manifesto** (M18-S02) — always the last tab
      - A single JSON textarea showing the exact `{ branding, layout, seo }` object Sections A–C together produce and Publish sends — a direct-edit escape hatch for admins who find raw JSON faster than the structured UI, not a separate config surface
      - "Aplicar" parses and structurally validates the edited JSON (valid syntax; `branding`/`seo` fields have the right primitive types; `layout` items have a known, unique module `type` and data matching that type's own schema) before merging it into the same draft Sections A–C edit — an invalid edit is rejected inline and the draft is left unchanged
      - Deep business rules (hex color format, SEO length caps, exact enum values) are not re-validated client-side here — a structurally-valid-but-business-invalid edit (e.g. a non-hex color) still surfaces the normal Publish-time error, exactly as if it had been typed into Section A directly
   
   3. Admin updates:
      - Colors, logo, fonts in branding section
      - Enables/disables modules
      - Reorders modules (drag-drop) — order preserved in JSONB array
      - SEO title/description overrides
      - Or edits the equivalent raw JSON directly in the Manifesto tab (Section D)
   
   4. Admin sees the draft live in the visual editor's persistent preview; in the tabbed editor the separate "Preview" is optional — reachable from the main tabs view, and (M18-S08) from within a module's own config screen (`Configurar`) via a **Preview** button alongside Aplicar/Cancelar. In the latter case, clicking Back returns to that same module's config screen with the in-progress edit intact, not discarded. Separately, Admin can click "Visitar site" (M18-S08, main tabs view only) at any time to open the real, currently-published public hotsite in a new browser tab — unlike Preview, this always reflects the last-published version, never the draft
   5. Admin clicks "Publish Changes"
   6. System updates `hotsite_configs.branding` and `hotsite_configs.layout`
   7. System sets `is_published = true`
   8. System logs: "[admin] published hotsite on [date]". **Not enforced today:** `PublishHotsiteUseCase` writes no log or audit entry.
   9. Admin sees confirmation: "Hotsite updated and live"

- **Alternative Flows:**
   - **A1: Invalid color (not hex)** → System shows error and prevents save
   - **A2: Image upload fails** → System falls back to URL input
   - **A3: Malformed/invalid JSON in the Manifesto tab** → "Aplicar" shows an inline error and does not merge the edit into the draft; leaving the tab without clicking "Aplicar" discards the pending edit
   - **A4: Admin leaves a module's config screen with unapplied edits (M18-S08)** → "Cancelar" or the topbar back arrow shows a confirm-discard prompt, only when the edit actually differs from the module's last-applied value. "Descartar alterações" discards the edit and returns to the tabs view (same end state as before this story); "Continuar editando" or pressing Escape keeps the admin on the same config screen with the edit intact — clicking outside the dialog does not dismiss it, matching how confirm/destructive dialogs work everywhere (deliberate, not a gap)
   - **A5: CHATBOT module's daily conversation cap already reached today** → the CHATBOT module's config screen (only — no other module type shows this) displays a red banner reading that today's conversation limit was reached and the widget resumes automatically tomorrow. Driven by a small authenticated read (`GET /v1/tenants/chatbot/cap-status`, MANAGER-only) reusing the same per-tenant daily-cap `COUNT` query UC-033's cap enforcement already runs — not a new counting mechanism. Other backstops (concurrency cap, platform-wide spend breaker, provider balance floor) are **not** surfaced here; they stay covered by the visitor-facing "not available" widget state (UC-034) only, since they aren't specific to — or actionable by — this one tenant

- **Postconditions:** `hotsite_configs` updated. Hotsite public page reflects new branding and layout immediately (cached at edge if needed).
- **Events Triggered:** None

---

---

### **UC-028: Admin Invites New Staff Member**

> **Updated (`M13-S13`/`M13-S44`):** a new staff row is provisioned `is_active = true` from creation (never inactive — see UC-025's note). `InviteStaffUseCase` rejects an email that has **ever** linked a Google account (`google_oauth_id IS NOT NULL`), regardless of whether that row is currently active or deactivated — re-inviting can never reactivate a deactivated staff member. The only path back for a deactivated staff member is UC-031 (Admin Reactivates Staff Member).

- **Actor:** Staff member with `MANAGER` role
- **Endpoint:** `POST /v1/staff/invite` (BFF, `MANAGER`; body `{ email, firstName, lastName, role }`, `201`) → backend `POST /staff/invite`
- **Preconditions:** Admin is authenticated with MANAGER role.
- **Trigger:** Admin clicks "Equipe" → "Convidar membro" in the dashboard.
- **Main Flow:**
   1. Admin enters: first name, last name, email address, role (`MANAGER` or `STAFF`).
   2. System validates: email format valid; no existing `staff` row for this `(tenant_id, email)` with a non-null `google_oauth_id`.
   3. System creates `staff` row: `email`, `name` (concatenated from first + last name input), `role`, `tenant_id`, `is_active = true`, `google_oauth_id = null`.
   4. System publishes `StaffInvited` event.
   5. Notification Context sends invitation email: "Você foi convidado(a) para gerenciar [Nome do Estabelecimento]. Clique aqui para aceitar."
   6. Admin sees: "Convite enviado para [email]."

- **Alternative Flows:**
   - **A1: Email has ever linked a Google account for this tenant (active or deactivated)** → System shows: "Já existe um membro da equipe com este e-mail neste estabelecimento." No reactivation happens here — see UC-031.
   - **A2: Email has a still-pending invite (`google_oauth_id IS NULL`, never linked)** → One-click "Reenviar convite" resends the invitation email; no new row is created, and the submitted name and role overwrite the stored ones.

- **Postconditions:** `staff` row created (`is_active = true`, `google_oauth_id = null`). Invitation email sent. Staff member links their Google account via UC-025.
- **Events Triggered:** `StaffInvited`

---

### **UC-029: Admin Deactivates Staff Member**

- **Actor:** Staff member with `MANAGER` role
- **Endpoint:** `PATCH /v1/staff/:id/deactivate` (BFF, `MANAGER`; no body, `200`) → backend `PATCH /staff/:id/deactivate`
- **Preconditions:** Admin is authenticated with MANAGER role. Target staff member is active and belongs to the same tenant.
- **Trigger:** Admin clicks "Desativar" on a staff member's profile in the dashboard.
- **Main Flow:**
   1. Admin selects a staff member from the team list.
   2. Admin clicks "Desativar membro".
   3. System shows confirmation: "Tem certeza? [Nome] perderá o acesso imediatamente."
   4. Admin confirms.
   5. System sets `staff.is_active = false`.
   6. System publishes `StaffDeactivated` event.
   7. Any active JWT for this staff member is rejected with `403` on the next API call: the BFF's `ActiveStaffGuard` checks `is_active` on every non-public staff request. The token itself is not revoked and stays valid until expiry.
   8. Admin sees: "[Nome] foi desativado(a) com sucesso."

- **Alternative Flows:**
   - **A1: Admin tries to deactivate themselves** → System prevents: "Você não pode desativar sua própria conta."
   - **A2: Last MANAGER** → System prevents: "O estabelecimento precisa de pelo menos um gerente ativo."

- **Postconditions:** `staff.is_active = false`. Staff member can no longer log in. All their past actions remain in the audit log.
- **Events Triggered:** `StaffDeactivated`

---

### **UC-030: Admin Edits Staff Member Profile**

- **Actor:** Staff member with `MANAGER` role
- **Endpoint:** `PATCH /v1/staff/:id` (BFF, `MANAGER`; body `name`/`role`, `200`) → backend `PATCH /staff/:id`
- **Preconditions:** Admin is authenticated with MANAGER role. Target staff member belongs to the same tenant.
- **Trigger:** Admin clicks a staff member's row in the team list.
- **Main Flow:**
   1. Admin selects a staff member from the team list, landing on that member's detail page.
   2. Admin edits `name` and/or `role` (`MANAGER` or `STAFF`). `email` is always read-only — it is the lookup key used on every staff Google login and is never editable from this screen.
   3. Admin clicks "Salvar".
   4. System validates `name` is non-empty.
   5. System updates `staff.name` and `staff.role`.
   6. Admin sees the updated values reflected on the page.

- **Alternative Flows:**
   - **A1: Empty name** → System shows: "Informe o nome."
   - **A2: Demoting the last active MANAGER to STAFF** → System prevents: "O estabelecimento precisa de pelo menos um gerente ativo." (same guard as UC-029 A2)

- **Postconditions:** `staff.name`/`staff.role` updated. No domain event is published — no other bounded context currently needs to react to a profile edit (consistent with `Service.update()` and `Staff.linkGoogleAccount()`, which also don't emit events).
- **Events Triggered:** none

---

### **UC-031: Admin Reactivates Staff Member**

- **Actor:** Staff member with `MANAGER` role
- **Endpoint:** `PATCH /v1/staff/:id/activate` (BFF, `MANAGER`; no body, `200`) → backend `PATCH /staff/:id/activate`
- **Preconditions:** Admin is authenticated with MANAGER role. Target staff member is currently deactivated (`staff.is_active = false`) and belongs to the same tenant.
- **Trigger:** Admin clicks "Ativar" on a deactivated staff member's row in the team list.
- **Main Flow:**
   1. Admin selects a deactivated staff member from the team list.
   2. Admin clicks "Ativar".
   3. System sets `staff.is_active = true` and clears `staff.deactivated_by`.
   4. System publishes `StaffActivated` event.
   5. Admin sees the member's row update to "Ativo" with no page navigation.

- **Alternative Flows:**
   - **A1: Admin tries to reactivate themselves** → System prevents: same guard family as UC-029 A1. Not reachable via normal navigation (a deactivated actor's session cannot reach the team list), but the API defensively blocks it in case a still-valid, not-yet-expired JWT from just before deactivation is reused.
   - **A2: Member is already active** → System prevents with a conflict response; not reachable via normal navigation since "Ativar" only renders on deactivated rows, but the API defensively blocks it against a stale client view.

- **Postconditions:** `staff.is_active = true`. `staff.deactivated_by` cleared. Staff member can log in again.
- **Events Triggered:** `StaffActivated`

---

## Billing Use Cases (Tenant Billing)

> **Partly built** (under `contexts/billing` the read side of the price list exists — M25-S04's `FeaturePrice` aggregate, seeded BR catalog and two in-process read use cases — and so do the `Subscription` and `BillingAccount` aggregates and repositories (M25-S08); the built HTTP surface is `POST /internal/billing/registrations` (M25-S09, the registration step of UC-110 and UC-127), `GET /internal/billing/tenants/{id}/access` and `GET /internal/billing/suspended-tenant-ids` (M25-S13), the BFF `GET /v1/billing/access` (M25-S13), the manager reads `GET /v1/billing/summary` and `GET /v1/billing/charges` (M26-S14; the backend routes are `GET /billing/summary` and `GET /billing/charges`), the plan reads `GET /v1/billing/plan` and `POST /v1/billing/plan/preview` (M26-S17; the backend routes are `GET /billing/plan` and `POST /billing/plan/preview`), the public price list `GET /v1/public/billing/prices` (M26-S23; the backend route is `GET /internal/billing/public-prices`) and the signup slug check `GET /v1/public/signup/slug-availability` (M26-S22; the backend route is `GET /internal/signup/slug-availability`), the signup session read `GET /v1/public/signup/session`, the invitation resend `POST /v1/public/signup/resend` and the signup `POST /v1/public/signup/tenant` with the internal routes behind them (M26-S24: `POST /internal/signup/validate`, `POST /internal/signup/tenant`, `GET /internal/billing/registrations/eligibility`, `POST /internal/billing/registrations/{id}/release`), the operator routes `POST …/billing/suspend`, `POST …/billing/unsuspend`, `POST …/billing/grace`, `PUT …/billing/exempt` and `GET /internal/billing/tenants` (M25-S15b, through `scripts/billing-operator.sh`) the non-production dev clock routes (M25-S12), the non-production provider simulate route `POST /internal/dev/billing/provider/simulate` (M26-S13), the provider webhook `POST /v1/public/billing/webhooks/asaas` with the internal `POST /internal/billing/webhooks/{provider}` behind it (M26-S04), the six cron routes `POST /cron/billing-issue-charges`, `…-status-sweep`, `…-reconcile`, `…-self-heal`, `…-reminders` and `…-provider-events-purge` (M26-S05 to S10), the plan save `PUT /v1/billing/plan` and the trial confirm `POST /v1/billing/plan/confirm` (M26-S19b; the backend routes are `PUT /billing/plan` and `POST /billing/plan/confirm`), the manager payment routes `POST /v1/billing/charges/{chargeId}/payment-link` and `POST /v1/billing/charges/{chargeId}/payment-return` (M26-S15; the backend routes are `POST /billing/charges/{chargeId}/payment-link` and `…/payment-return`) and the public `/ikaro-trial` pages (built, M26-S33, UC-127 and UC-128), the identity routes `GET /v1/billing/identity` and `PUT /v1/billing/identity` (M26-S16; the backend routes are `GET /billing/identity` and `PUT /billing/identity`), the cancel and reactivate routes `POST /v1/billing/cancel` and `POST /v1/billing/reactivate` (M26-S20; the backend routes are `POST /billing/cancel` and `POST /billing/reactivate`), and the tenant purge and discard surface (M27): `POST /v1/billing/discard` (backend `POST /billing/discard`, UC-141), the owner operator routes `POST /v1/billing/operator/accounts/{tenantId}/delete` and `…/purge/retry` (UC-147, UC-149) and the other owner operator routes (`GET /v1/billing/operator/context`, `…/accounts` and `…/prices`; `POST …/accounts/{tenantId}/suspend`, `…/unsuspend` and `…/grace`; `PUT …/accounts/{tenantId}/exempt`; `PUT …/prices`; `POST …/prices/adjust` and `…/prices/{featureKey}/{countryCode}/{tier}/versions`), with their key-guarded internal twins `POST /internal/tenants/{tenantId}/billing/delete` and `…/purge/retry`, the seventh cron route `POST /cron/billing-tenant-purge` (UC-132) and the non-production `POST /internal/dev/billing/tenants/{tenantId}/evict-access`; UC-110's subscription start is event-driven with no HTTP surface (M25-S11, the `create-trial-subscription` consumer of `TenantProvisioned`); UC-112's operator price endpoints `PUT /internal/billing/feature-prices`, `POST …/adjust` and `POST …/{featureKey}/{countryCode}/{tier}/versions` are built (M26-S38); what is still planned has no HTTP surface yet: every other use case the Use Case Index marks *planned*). Ikaro charging its tenants. UC-110–UC-145 and UC-147–UC-150 form one family: the price list, the subscription and its access ladder, the provider integration, the manager's billing page, enforcement across the system, self-signup, and tenant clean-up. Aggregates and rules: `docs/DOMAIN_MODEL.md` § Context 7: Billing Context; tables: `docs/DATABASE_SCHEMA.md` § Schema: `billing`; events: `docs/DOMAIN_EVENTS.md` § Billing Context Events; the permanent *why* (research, decisions, operating model): `docs/discovery/tenant-billing/tenant-billing.md`. **"Operator"** = Ikaro staff acting through scripts / internal endpoints, or through the platform owner's `/dashboard/platform` screens; every operator action records who, when and why (`billing.operator_audit`). Status names: `TRIALING`, `ACTIVE`, `PAST_DUE`, `SUSPENDED` (reason `NON_PAYMENT` | `CANCELED` | `PAYMENT_REVERSED` | `OPERATOR`). Items marked *slice E / F / H* are designed here but released after the BR launch (Stripe/US, automatic card collection, annual billing). *Slice G* (tenant purge and discard, UC-132, UC-141, UC-147, UC-149) is built (M27); its production scheduler job stays paused until M26-S39.

### **UC-110: Billing Starts a Trial Subscription When a Tenant Is Provisioned**

- **Actor:** System (reacting to `TenantProvisioned`)
- **Preconditions:** The tenant exists. `FeaturePrice` rows exist for the tenant's country.
- **Trigger:** `TenantProvisioned` (from UC-024 operator provisioning or from self-signup, UC-127). It carries `countryCode`, `timezone` and the `registrationId` of the Billing registration reserved before the tenant (the operator's, UC-024, or the self-signup's, UC-127); the registration holds the billing intent (`exempt`, tax identity, terms). The new fields are additive, so no new version is needed (`eventVersion` stays 1); the bus routes by `eventName` and never reads it.
- **Main Flow:**
   1. The handler (`create-trial-subscription` consumer) calls exactly one use case with `tenantId`, `slug`, `countryCode`, `timezone`, `adminEmail`, the event's `occurredAt` (the trial window is counted from it, never from the wall clock), the `registrationId`, the `eventId` (the inbox key) and `correlationId`.
   2. The use case creates the `Subscription`: `TRIALING`, `trialEndsAt` = the tenant-local midnight closing day 14 (a trial lasts 13 to 14 full days depending on the creation hour), `timezone` snapshot, `nextDueDate` = the trial-end date, currency from the country's price rows, cycle `MONTHLY`, `merchantProfileKey` given by the environment (never per tenant).
   3. For every feature it creates a **default paid item** `[trialEndsAt, ∞)` (chatbot `BASIC`); there are no trial items — trial access is computed from the status — and items carry no price. `HOTSITE` is the root dependency; a booking-only selection is invalid. Ikaro's own tenant (slug = `PLATFORM_OWNER_TENANT_SLUG`, a new env var) and any tenant whose registration has `exempt = true` get `status ACTIVE`, `exempt = true` and open-ended items.
   4. It reads the registration named by `registrationId` (the `exempt` flag included) and creates the `BillingAccount` from it (the tax id, when one was given, and the accepted terms — none of it is in the event; the Google `sub` stays on the registration for the trial-eligibility rule and is not copied to the account), completes the registration (`tenant_id` set, tax id cleared) and creates the items, all in the same transaction (the access cache is evicted after commit by `CachingSubscriptionRepository.save()`; this use case makes no cache call).
- **Alternative Flows:**
   - **A1: Subscription already exists** (event redelivered) → no-op. Idempotent three ways: the shared inbox (`create-trial-subscription`, keyed by `eventId`) answers a redelivery first, an existing subscription for the tenant answers next, and `UNIQUE(tenant_id)` is the backstop for two simultaneous deliveries (the loser rolls back and its retry hits the existing-subscription check).
   - **A2: No `FeaturePrice` rows for the country** → the use case fails loudly (logged, event retried); a missing price set is a provisioning/data-integrity incident — access is denied rather than granted (after the provisioning window), the self-heal job (UC-140) retries it, and an alert fires only if that fails. A missing price set for an enabled country is also caught at deploy time.
   - **A3: No feature subset at provisioning** → every tenant starts with every feature: the trial grants all (it is computed from the status) and the default paid items cover all of them (chatbot `BASIC`); the manager chooses the plan afterwards (UC-136). An exempt tenant gets every feature, open-ended.
   - **A4: Non-exempt US tenant before M28** → no special rule: the US price rows are seeded in every environment (M25-S04), so the trial is created like any other and the provisioning paths do not reject it up front. There is no US payment provider before M28, so collecting from a US tenant is not possible until then.
   - **A5: *(removed 2026-11-12)*.** There is no legacy `TenantProvisioned` payload to handle: no production data exists, and `countryCode` and `registrationId` are **required** on the event, so the handler never sees an event without them.
   - **A6: Access is read before this handler has run** → the tenant is younger than `PROVISIONING_GRACE_MINUTES` (15), so the access port treats it as a pending trial (allowed); if the window expires without a subscription, the self-heal job runs this same use case.
   - **A7: A registration without a tax id** (an operator reserved it without `--tax-id`, or the tenant is exempt) → the account is created without a tax id and, for a non-exempt BR tenant, the charge hold applies (UC-113 A8); the manager supplies the id in the dashboard.
   - **A8: `registrationId` names an unknown or `COMPLETED` registration** → the use case refuses (no subscription is created, no registration is re-attached to a second tenant), the handler rethrows, and after the retries the message dead-letters. The tenant is then *provisioned but without a subscription*: access is denied once the 15-minute window passes. The operator follows `docs/RUNBOOKS.md` § Billing ("A tenant was provisioned but has no subscription"): fix the registration or provision again, then replay the dead-lettered message; the handler is idempotent.
- **Postconditions:** The tenant has a `TRIALING` subscription with all default items (or an `ACTIVE`, exempt one).
- **Events Triggered:** None (the audit log is the `TenantProvisioned` consumer itself).

---

### **UC-111: Operator Extends Grace or Suspends a Tenant**

- **Actor:** Operator
- **Alternative entry — the owner's dashboard (M26-S42):** the manager of the platform owner's own tenant does this from the "Somente Ikaro" section of the dashboard (`/dashboard/platform/accounts`), through the BFF routes of `docs/API_CONTRACTS.md` § Billing — Owner Operator API. The audit row records the signed-in manager's staff id (`RequestContext.actorId`), not a typed name. The rules, the typed errors and the audit are the ones of this use case.
- **Endpoint:** `POST /internal/tenants/{tenantId}/billing/grace` | `…/suspend` | `…/unsuspend` (`InternalApiGuard` + `PlatformAdminGuard`, audited; where the guard lives for Billing: `docs/BOUNDED_CONTEXTS.md` § 7. Billing Context), and the read-only investigation list `GET /internal/billing/tenants`. The backend is on internal ingress, so the operator runs them through `scripts/billing-operator.sh` from the relay VM shell (`docs/RUNBOOKS.md` § Operator cases)
- **Preconditions:** The subscription exists.
- **Trigger:** The operator runs grace / suspend / unsuspend with `tenantId`, **their own name** (`operator`) and a `reason` (both required, a blank or missing one is `400`), and for grace a `graceUntil`. The shared platform key cannot tell operators apart, so the audit row records the name the operator claims, not a verified identity.
- **Main Flow:** **Grace** sets `graceUntil` (the status sweep then waits until that date before suspending). **Suspend** (abuse / takedown) sets `SUSPENDED` with reason `OPERATOR`: no recovery charge is issued and payment does not lift it. **Unsuspend** — valid for the `OPERATOR` reason alone — restores access. Grace is a mapped edge case, rarely needed because the suspension freeze (UC-140) covers provider outages. There is **no** operator payment override and no operator reactivation of a `NON_PAYMENT`, `CANCELED` or `PAYMENT_REVERSED` suspension: only provider-confirmed payment restores access (UC-114, UC-134).
- **Alternative Flows:**
   - **A1: Grace on a tenant that is not `PAST_DUE`** → rejected (`409 BILLING_GRACE_NOT_ALLOWED`).
   - **A2: Attempt to reactivate a payment-based suspension** → rejected; it cannot bypass provider-confirmed payment (`409 BILLING_UNSUSPEND_NOT_ALLOWED`; the same code refuses an unsuspend of any non-`OPERATOR` suspension). The one exception is making the tenant `exempt` (UC-137 A3), which makes it free rather than paid.
   - **A3: Suspend an `exempt` tenant** → rejected with `403 BILLING_EXEMPT_PROTECTED`: an exempt tenant is never suspended, including by the operator (clear `exempt` first, UC-137).
   - **A4: Lost optimistic-lock race** → `409 BILLING_CONCURRENT_MODIFICATION`, reachable from every operator write (grace, suspend, unsuspend and exempt); retryable, the operator re-runs the command.
- **Postconditions:** Grace or suspension changed; `operator_audit` row written (`actor` = the operator's name, with the reason: who and why); access cache invalidated. A call that finds the tenant already in the requested state is a no-op: no audit row, no event. That includes an operator `suspend` of a tenant that is already suspended for any reason (it never turns a payment suspension into an `OPERATOR` one) and an `unsuspend` of a tenant that is not suspended. A grace that is earlier than one already set is refused like one that would shorten the 14 days.
- **Events Triggered:** `SubscriptionSuspended` / `SubscriptionReactivated` where applicable.

---

### **UC-112: Operator Maintains the List Prices (`FeaturePrice`)**

> **Built (M26-S38):** the three operator endpoints below exist and publish one `SubscriptionPriceChangeAnnounced` per affected tenant, through the bulk outbox path. Built earlier: the `feature_price_versions` table and entity, the event class (with its audit-log subscription) and the Notification handler that emails the manager when it arrives.

- **Actor:** Operator
- **Alternative entry — the owner's dashboard (M26-S42):** the manager of the platform owner's own tenant does this from the "Somente Ikaro" section of the dashboard (`/dashboard/platform/prices`), through the BFF routes of `docs/API_CONTRACTS.md` § Billing — Owner Operator API. The audit row records the signed-in manager's staff id (`RequestContext.actorId`), not a typed name. The rules, the typed errors and the audit are the ones of this use case.
- **Endpoints:** *(built, M26-S38)* `PUT /internal/billing/feature-prices` (create a price with its first amount, or hide it with `selectable = false`); `POST /internal/billing/feature-prices/adjust?dryRun=` (percentage adjustment — the normal way to raise prices); `POST /internal/billing/feature-prices/{featureKey}/{countryCode}/{tier}/versions?dryRun=` (one exact price). All `InternalApiGuard` + `PlatformAdminGuard`.
- **Preconditions:** A separately approved commercial-catalog story defines the offered features and tiers, country availability, chatbot models/caps and the seed prices. The BR launch list is approved; the US list is the BR list plus 40% (the owner's call, 2026-11-10), seeded in every environment.
- **Trigger:** The operator creates a price (`featureKey`, `countryCode`, `tier`, `cycle`, first `amountMinor`, `currency`), or schedules a price change — either one exact amount (`amountMinor`, `effectiveFrom`, `reason`) or a **percentage adjustment of every price in force for a country** (`percent`, `roundToMinor` (default 1: the exact percentage to the cent; 100 rounds to whole reais), `effectiveFrom`, `reason`, optional `cycles` / `exclude`), each with the operator's `operator` name — optionally as a `dryRun`.
- **Main Flow:** A **dry run** lists every new price, the affected tenants (`TRIALING` / `ACTIVE` / `PAST_DUE` with an **open-ended item** (no end date: the plan going forward, the set the next invoice bills) for that feature and tier in that country, not `exempt`; a feature already scheduled to leave is not announced) and sample tenant totals, saving and sending nothing; a percentage dry run also returns a `previewHash`. Without a dry run, one transaction writes the dated `feature_price_versions` rows (a percentage adjustment shares one `batch_id`, `effective_from`, `announced_at` and `reason`, supersedes any pending version of those prices, and rounds half-up to a multiple of `roundToMinor`, default 1 minor unit, i.e. the exact percentage to the cent) and **one `SubscriptionPriceChangeAnnounced` outbox event per affected tenant** carrying only that tenant's changed features and its new total — one email, never one per feature. `effectiveFrom` means a **service-period start date**: an invoice snapshots the new amount only when its period starts on or after that date. Already-issued invoices are untouched. The Plano tab and the public prices show the current amount and the upcoming one. Suspended tenants are not notified; trial tenants are, so the first early invoice never surprises them.
- **Alternative Flows:**
   - **A1: Currency does not match the country** (BR must be `BRL`, US `USD` in v1) → rejected.
   - **A2: Hiding a price from new selection** → allowed; existing subscribers continue renewing it. A full product/tier retirement needs a separately announced migration date, not a silent deactivation.
   - **A3: Cycle other than `MONTHLY`** → rejected until slice H (annual billing) ships.
   - **A4: An increase with less than `PRICE_CHANGE_MIN_NOTICE_DAYS + CHARGE_ISSUE_LEAD_DAYS` (30 + 10) of notice** (60 when an `ANNUAL` price is included, slice H) → `422 BILLING_PRICE_NOTICE_TOO_SHORT`. A decrease needs no minimum notice but still has an explicit future `effectiveFrom` (today or earlier → the same `422 BILLING_PRICE_NOTICE_TOO_SHORT`, with `minNoticeDays: 1`); it never rewrites an issued charge or the current period.
   - **A5: A pending (not yet effective) version already exists for this price** → it is superseded and managers are notified again with the new date.
   - **A6: No affected tenants** → versions saved, no events.
   - **A7: Same amount as the current one** (the exact endpoint) → `422 BILLING_PRICE_UNCHANGED`. In a percentage run, a price that would not change after rounding is **left out of the batch and listed as `unchanged` in the dry run**; `422 BILLING_PRICE_UNCHANGED` only when nothing in the run would change.
   - **A8: The active prices moved between the dry run and the apply** → `409 BILLING_PRICE_BATCH_CHANGED` (the apply carries `expectedPreviewHash`).
   - **A9: Creating a price that already exists** (same feature × country × tier × cycle) → `409 BILLING_PRICE_ALREADY_EXISTS`. A new price's first version takes effect today in the country's timezone, is not announced and has no notice rule. Turning a hidden price back on is not part of this use case.
- **Postconditions:** The price is available / scheduled; affected managers are notified (the events are written in the same transaction as the versions; the email follows at the next outbox sweep, and the notice period is measured at the commit). The change is audited on `feature_price_versions` (`created_by`, `reason`, `batch_id`) — price-list rows have no tenant, so they are not in `operator_audit`.
- **Events Triggered:** `SubscriptionPriceChangeAnnounced` (one per affected tenant)

---

### **UC-113: System Issues the Next Charge**

- **Actor:** System (daily trigger `cron-billing-issue-charges`: Cloud Scheduler → Pub/Sub → `ITriggerBus` handler; `POST /cron/billing-issue-charges` is the manual path, `InternalApiGuard`)
- **Preconditions:** The subscription is `TRIALING` or `ACTIVE`, not `exempt`, not cancelling past the period, and its `next_due_date` is within `CHARGE_ISSUE_LEAD_DAYS` (10 days; `ANNUAL_CHARGE_ISSUE_LEAD_DAYS` = 30 for an annual subscription, slice H).
- **Trigger:** The daily trigger. It carries no tenant id; the job selects its own subscriptions through the standalone partial index on `next_due_date`.
- **Main Flow:**
   1. For each due subscription, compute the lines from the items scheduled for the next service period, reading each amount from the price version in force on that period's **start date** (`feature_price_versions.effective_from <= period_start`).
   2. A tax-inclusive (BR) charge carries zero extra tax and its `amount_minor` is known at insert. *(Slice E, deferred: M28 US charges are taxless and carry `amount_minor = subtotal_minor` at insert, `docs/STRIPE_PROVIDER.md` § 1.)* *(Slice E, deferred with the US tax work and not part of M28: a tax-exclusive US charge would be inserted with `subtotal_minor` only, Stripe would compute the tax when it finalizes the invoice and the provider result would supply `tax_amount_minor`, `amount_minor` and the tax lines, written once.)* There is no separate tax port.
   3. Insert the `Charge` (`kind = PERIOD`) and its feature lines in one transaction — `UNIQUE(tenant_id, subscription_id, period_start)` makes a re-run idempotent — and advance `next_due_date` by one cycle in that same transaction, so an issued charge is never selected again. Then, **outside** the DB transaction, ask the provider through `BillingProviderPort` to create the charge (`billingType = UNDEFINED` for Asaas; one finalized `send_invoice` invoice for Stripe) and store its id, payment link, link expiry and, once US tax exists (slice E, deferred; M28 stores none), the tax result with `provider_creation_status = READY`. `ChargeIssued` and the manager email go out only after `READY`.
   4. For a `TRIALING` subscription the first charge is issued from the manager's **confirmed** selection (`plan_confirmed_at` set, UC-136), due at trial end, as soon as it is within the issue lead (10 days before trial end). If the plan is still unconfirmed at `trial_ends_at − PLAN_CONFIRM_FALLBACK_DAYS` (3 days), the job issues it from the default paid items and the email states plainly the total and the due date of the invoice (it lists no features; the billing page shows them and how to change the plan) (A10).
- **Alternative Flows:**
   - **A1: Subscription is `exempt`** (Ikaro's own tenant or an operator-exempted one) → no charge.
   - **A2: Provider call fails** → the charge keeps `provider_creation_status = PENDING`; a retry query run inside this same job re-attempts creation without inserting a duplicate period charge; an alert fires after N failures.
   - **A3: Job runs twice** → no duplicates.
   - **A4: Tenant `SUSPENDED`** → skipped (no charges while suspended).
   - **A5: Subscription is cancelling (`cancelAt` set)** → no charge for periods after `cancelAt`.
   - **A6: No renewable price version for an item's (feature, tier, country, cycle)** → the charge is not issued. This is prevented before deploy by a CI seed-consistency test that requires a complete price set for every country the app can sign up (never a boot crash); at runtime that subscription is skipped, `billing_price_missing` is logged and the job continues. A catalog row hidden from new selection remains renewable for existing subscribers.
   - **A7: US customer location insufficient for tax** *(deferred: M28 creates taxless invoices because Stripe Tax is unavailable to Ikaro's Brazilian account, so no finalization failure can occur until a tax source exists, `docs/STRIPE_PROVIDER.md` § 1; the text below is the design for that later work; until then the US address requirement is a deliberate Ikaro product rule, not a Stripe one: `hasBillableIdentity()` needs a full address for every country, so a US trial without one is suspended at its end, as in A9)* (Stripe needs at least a 5-digit ZIP and leaves a standalone invoice in draft with `invoice.finalization_failed`) *(slice E)* → the first paid-plan selection is rejected until the full address (street, city, state, ZIP) is saved; for an existing paid tenant provider creation is held, the manager is warned, and an untaxed USD charge is never issued silently. For a trial this means no charge exists at trial end, so the trial-end rule of UC-115 suspends the subscription — the manager is warned by email and banner before that.
   - **A8: BR customer has no valid CPF/CNPJ** (should not happen: signup and `POST /internal/tenants` require it) → no provider charge; the manager banner (`summary.addressRequired`) and the existing trial-ending reminders (UC-139) warn, and no separate hold email is sent; issuing **resumes automatically** when the identity is saved, with no operator step. A trial in this state is suspended at trial end.
   - **A9: BR billing address missing** (provider-automatic NFS-e needs the payer's address) → the same hold as A8 with `BILLING_ADDRESS_REQUIRED`: the first paid-plan selection is rejected until the full address is saved, issuing resumes automatically afterwards, and a trial reaching its end with no charge is suspended by the UC-115 trial-end rule after the banner (`summary.addressRequired`) and the existing trial-ending reminders (UC-139).
   - **A9b: US billing email missing** (M28-S02: Stripe emails the invoice to the customer, so a US account needs a billing email; `CountrySpec.billingEmail.required`) → the same hold as A8 and A9, through the same rule (`BillingAccount.hasBillableIdentity()`): no provider charge and no period advance, the manager banner (`summary.addressRequired`, reworded "billing details" by M28-S10) and the trial-ending reminders warn, a plan save, confirmation or reactivation is rejected with `BILLING_ADDRESS_REQUIRED` until the email is saved, and issuing resumes automatically afterwards. A new US account gets its email from the signup `adminEmail` (M28-S09), so this normally only holds an account whose email was cleared. The provider's own `EMAIL_REQUIRED` refusal stays as the port's precondition and is never what a manager sees.
   - **A10: Trial plan not confirmed before the fallback day** → the invoice is issued from the default selection (the email states the total and due date only); if the manager changes the plan afterwards, the normal cancel-and-re-issue applies (UC-136) while the invoice is unpaid.
- **Postconditions:** The next period's charge exists with a payment link.
- **Events Triggered:** `ChargeIssued`

---

### **UC-114: System Handles a Provider Webhook**

- **Actor:** Provider (Asaas; Stripe, M28) → public BFF route → internal backend
- **Endpoints:** `POST /v1/public/billing/webhooks/asaas` and `…/stripe` *(the Stripe route is planned, M28)* (BFF: `@Public()`, `@SkipThrottle()`, no `@BypassWebOnlyGuard()` — reached through the `ikaro-web` gateway); `POST /internal/billing/webhooks/{provider}` (backend, `InternalApiGuard`). Contract: `docs/API_CONTRACTS.md` § Billing — Provider Webhooks and Internal API.
- **Preconditions:** The webhook is configured at the provider with a token / signing secret held in Secret Manager.
- **Trigger:** An HTTP POST from the provider (Asaas: header `asaas-access-token`; Stripe: `Stripe-Signature`).
- **Main Flow:**
   1. The BFF validates the token (timing-safe) or the signature (on the **raw body**) and forwards the parsed JSON body to the internal endpoint for both providers. For Stripe (M28) the BFF checks the signature on the **raw body** (its own bounded raw-byte path) and the backend adapter only normalizes; the backend never sees the signature or the signing secret.
   2. The backend resolves the tenant from the provider customer id (or, when that customer is not stored yet, from the payment's `externalReference`, which is our charge id), normalizes the event, and in **one transaction** inserts `provider_events(provider, event_id)` (a duplicate → `200`), applies the local charge / subscription transition and writes the domain events (`ChargePaid`, `SubscriptionReactivated`, `SubscriptionSuspended` as applicable) to the transactional outbox.
   3. A normalizing adapter maps the provider event to `PaymentConfirmed` / `PaymentOverdue` / `PaymentRefunded` / `PaymentDisputeOpened` (an opened dispute: logged only) / `PaymentChargeback` (a lost dispute) / auto-billing authorized / revoked. **The paid signal is method-dependent:** Asaas Pix emits only `PAYMENT_RECEIVED`, boleto `CONFIRMED` then `RECEIVED`, card `CONFIRMED` then `RECEIVED` about 32 days later — whichever of `CONFIRMED` / `RECEIVED` arrives first for a charge yields the single `PaymentConfirmed`; the later one is a no-op. For Stripe the paid signal is `invoice.paid`, re-read from the API because events can arrive out of order; a Stripe refund or dispute event names only a PaymentIntent (no invoice, no reference, and a dispute no customer), so the processor resolves it to our charge through the port's PaymentIntent lookup (the invoice payment, then `metadata.chargeId`) and then re-reads the charge and the dispute before applying it (`docs/STRIPE_PROVIDER.md` § 1 (items 5 and 17)). A partial refund and an opened dispute change no access. **For Asaas, a state-changing event is applied only after `fetchChargeStatus` confirms it and the amount matches**, so a leaked webhook token cannot forge a payment.
   4. `PaymentConfirmed` marks the charge paid, sets `has_ever_paid`, and reactivates `PAST_DUE` / `SUSPENDED` subscriptions under a row lock (UC-134 describes the recovery charge, which also writes the period and anchor). A `TRIALING` subscription stays `TRIALING` after its first charge is paid until the status sweep turns it `ACTIVE` at trial end (UC-115). If the provider could not cancel a stale charge because it was already paid, **that charge is the payment** and the recovery charge is cancelled; if both are ever paid, the second is refunded in the provider console and recorded `REFUNDED`. **A payment on a charge a plan save had cancelled** (the manager changed the plan while the invoice was open, UC-136, and the payment landed anyway, by this webhook, the cancel retry or reconcile) is applied the same way whichever path brings it *(built, M26-S19a)*: the paid period keeps the plan **that charge was issued for** (a recovery charge reactivates the subscription on its own lines for the month it covers), the selection the manager saved applies from the following period, and the replacement charge is cancelled; nothing is done to the plan when the charge's lines already equal it (an ordinary cancel), and when the replacement was paid first (or paid and then refunded or charged back, or is still open while the subscription already moved past the period) a cancelled `PERIOD` charge is a second payment that cannot be recorded `PAID` or `REFUNDED` (the period index allows one non-cancelled charge per period): it stays `CANCELED`, its provider-cancel flag is cleared, the double payment is logged and the refund is made in the provider console. When no replacement holds the period but the subscription already moved past it, the late payment is also a double payment: the cancelled `PERIOD` charge is recorded `REFUNDED` (the refund is made in the provider console) and no alignment is done. A cancelled `RECOVERY` charge paid for a tenant that is already reactivated is recorded `REFUNDED`, as before (M26-S19a, decided 2026-11-28). The local due-date sweep owns `PENDING` → `OVERDUE` / `PAST_DUE`, so an overdue webhook only confirms that result.
   5. Respond **exactly `200`** only after the transaction commits (Asaas counts 201 / 204 / 3xx as failures and documents a pause of its queue after 15 consecutive failures, not reproduced in the sandbox, `docs/ASAAS_PROVIDER.md` G3); the notification emails that react to those events are sent asynchronously from the outbox by the Billing email handlers (M26-S12), not by this use case.
- **Alternative Flows:**
   - **A1: Wrong or missing token / signature** → `401`, nothing stored.
   - **A2: Unknown provider customer and unknown external reference** → `200`, logged, no state change. A Stripe refund or dispute whose PaymentIntent resolves to none of our charges is acknowledged the same way (`200`, logged, no inbox row), so a later redelivery can still be applied once the charge exists.
   - **A3: Out-of-order event** (paid after cancelled) → applied only if legal for the charge's current status; otherwise logged and left to reconcile (UC-116).
   - **A4: Backend down** → non-2xx so the provider retries (reconcile covers any gap).
   - **A5: Refund / chargeback** → a partial refund does not affect access; a full confirmed refund or completed chargeback reversal that leaves the current period without settled payment immediately suspends with reason `PAYMENT_REVERSED`. A merely opened dispute does not.
   - **A6: Retention** *(built, M26-S10; the job is created paused in production until launch readiness, M26-S39)* → the daily `cron-billing-provider-events-purge` job (`POST /cron/billing-provider-events-purge`, system actor, selected through the standalone `received_at` index) deletes `provider_events` rows older than 30 days; the 30 days is the retention window of the idempotency inbox (`docs/DATABASE_SCHEMA.md` § `billing.provider_events`).
   - **A7: An event the provider re-read does not confirm** (the provider says the charge is not paid, not refunded or not charged back, its amount differs from the local charge's, or, for a charge with no provider id yet, the reference the provider holds is not that charge) → `200`, logged, nothing applied and **no** inbox row, so a forged or early event cannot change state and the same event id is evaluated again if it is delivered again once the provider's state has caught up.
   - **A8: A body Ikaro cannot read** after a valid token (bytes that are not valid JSON, or a JSON value that is not an object) → `200`, logged at error level, nothing stored: a retry could never succeed, and a non-2xx would count toward the provider's failure pause. The reconcile (UC-116) recovers any payment inside it. A body over 64 KB is refused before any handler runs.
   - **A9: An event type Ikaro does not act on** (for example `PAYMENT_CREATED`) → `200`, nothing stored. Events that only change no state (an overdue confirmation, an opened dispute, a cancel, a partial refund) leave their inbox row and nothing else. Details: `docs/API_CONTRACTS.md` § Provider webhooks.
- **Postconditions:** Local state mirrors the provider.
- **Events Triggered:** `ChargePaid`, `SubscriptionPastDue`, `SubscriptionReactivated`, `SubscriptionSuspended` as applicable.

---

### **UC-115: System Sweeps Statuses**

- **Actor:** System (hourly trigger `cron-billing-status-sweep`; `POST /cron/billing-status-sweep` is the manual path)
- **Preconditions:** None.
- **Trigger:** The hourly trigger (Cloud Scheduler → Pub/Sub → `ITriggerBus` handler).
- **Main Flow:** All dates are evaluated in `subscriptions.timezone`; `exempt` subscriptions are never touched.
   1. **Overdue:** a `PENDING` charge past its tenant-local due date becomes `OVERDUE`; for an `ACTIVE` subscription it becomes `PAST_DUE` and records `past_due_since`.
   2. **Trial end:** a `TRIALING` subscription whose `trialEndsAt` plus the settlement margin has passed — `PAYMENT_SETTLEMENT_MARGIN_HOURS` (24 h), or `PAYMENT_PENDING_MARGIN_BUSINESS_DAYS` (3 business days) when `payment_return_seen_at` shows the manager already returned from the payment page while the charge is still open (the signature of a boleto that has not compensated) — is re-read from the provider; with its first charge unpaid, or with no charge at all, it becomes `SUSPENDED` (`NON_PAYMENT`) **directly**. There is no `PAST_DUE` after a trial. Access is unchanged during the margin.
   3. **Past due:** `PAST_DUE` becomes `SUSPENDED` (`NON_PAYMENT`) when `now` is past `grace_until` if one is set (an override, never earlier than `past_due_since` + 14 days: the operator route rejects an earlier value), otherwise past `past_due_since` + 14 days. **On every suspension for `NON_PAYMENT` the sweep cancels the stale open charge (locally and at the provider) and issues the recovery charge** (UC-134); a `PAYMENT_REVERSED` suspension is applied by the webhook (UC-114), which issues the recovery charge the same way. **Sweep-hold extension:** the sweep-created recovery charge is the one place nobody is at the keyboard, so when the billing address (or tax id) is missing it is inserted `PENDING` with provider creation held, `summary.addressRequired` is true, and the banner and the suspended page point to "Dados de cobrança"; issuing resumes automatically once the identity is saved. (A manager-triggered reactivate with a missing address creates nothing and returns `BILLING_ADDRESS_REQUIRED`, UC-134 A6.)
   4. **Cancel-at:** `cancelAt` reached → `SUSPENDED` (`CANCELED`).
   5. **Trial → paid:** a `TRIALING` subscription whose `trialEndsAt` has passed and whose first charge is `PAID` becomes `ACTIVE` (the period starts at trial end; `anchor_day` = the trial-end local day clamped to 28).
   6. A confirmed payment converts `PAST_DUE` / `SUSPENDED` to `ACTIVE` through UC-114, not through this job.
- **Alternative Flows:**
   - **A1: Job runs twice** → idempotent (status checks).
   - **A2: A payment arrives during the sweep** → the subscription row lock makes the paid state win.
   - **A3: The provider cancel call fails** → the local state still changes; reconcile retries the provider side. If the provider refuses because the stale charge is already paid, that charge is the payment: it follows UC-114 step 4 (paid transition and reactivation) instead of the recovery charge.
   - **A4: Suspension freeze active** (`billing.provider_health.freeze_active`, UC-140) → the sweep still marks `OVERDUE` / `PAST_DUE` but applies no `NON_PAYMENT` suspension until reconcile succeeds again; a scheduled cancel (`cancelAt` reached, rule 4) is not a payment decision and is unaffected by the freeze.
- **Postconditions:** Statuses are consistent with the ladder.
- **Events Triggered:** `SubscriptionPastDue`, `SubscriptionSuspended`

---

### **UC-116: System Reconciles Charges with the Provider**

- **Actor:** System (trigger `cron-billing-reconcile`; `POST /cron/billing-reconcile` is the manual path)
- **Preconditions:** The provider is configured.
- **Trigger:** One **hourly** trigger (`cron-billing-reconcile`; a single scheduler job). Every run reconciles the at-risk charges (`TRIALING` with `trial_ends_at` within 14 days, `PAST_DUE`, `SUSPENDED` with an open recovery charge, open charges due today or earlier); the run in the hour `FULL_RECONCILE_HOUR_UTC` also reconciles every open charge and every charge **PAID within the last 35 days** (a card `RECEIVED` arrives about 32 days after `CONFIRMED`). A run also retries provider cancels still flagged `provider_cancel_pending`. An on-demand single-charge refresh when a manager returns from the hosted payment page (`POST /v1/billing/charges/{chargeId}/payment-return`, UC-119).
- **Main Flow:** For each charge, fetch its provider status and apply any difference through the same use case as UC-114. Each selection is paged by a keyset **within one run** (a charge the pass leaves open stays selected, so the head asked for again would starve the rows behind it), the provider is read 10 charges at a time, and a run stops at `RECONCILE_RUN_LIMIT` (1,500) charges, or when `RECONCILE_RUN_BUDGET_MS` (40 s) has passed so that it never outlasts the push ack deadline, and is then truncated: there is no cursor between runs, the next run selects again from the start, so the guarantee below holds while the open at-risk set fits one run. Only a complete (non-truncated) pass with at least one successful provider call per merchant key updates `billing.provider_health` (a key with nothing to read is asked for its account health first, so an empty at-risk set cannot report success while the provider is down), and only through a column-scoped write that never touches the freeze. Drift is corrected by itself and counted. Webhook queues can stall and events expire at the provider after 14 days, so reconcile is what guarantees that a missed webhook never leaves a paying tenant locked out.
- **Alternative Flows:**
   - **A1: Provider unreachable** → the job fails, an alert is raised and the job retries on the next run; after 24 hours without a success the suspension freeze starts (UC-140).
   - **A2: A local charge has no provider id** → not reconcile's: UC-113's creation retry (`RetryPendingChargeCreationUseCase`, called every hour by the issue job, with its lease) re-attempts the creation, so reconcile reads only charges that already have a provider charge.
   - **A3: Drift found** → fixed and counted; an alert fires only above a threshold.
- **Postconditions:** Missed webhooks do not leave a paying tenant locked out.
- **Events Triggered:** As UC-114.

---

### **UC-117: Manager Views the Billing Page**

- **Actor:** Staff (`MANAGER`) — every manager of the tenant
- **Preconditions:** Logged in; the tenant has a subscription.
- **Trigger:** The manager opens "Assinatura" (`/dashboard/billing`), or is redirected there because the tenant is suspended.
- **Main Flow:** Billing is one page with five tabs (a US tenant sees four: M28 offers no automatic collection, so the **Cobrança automática** tab and its Resumo row are not shown) and one primary action per tab: **Resumo**, **Plano** (UC-136), **Cobranças**, **Dados de cobrança** (UC-118) and **Cobrança automática** (UC-135, shown as "Em breve" until released). Destructive actions (cancel, UC-133; discard, UC-141) are separate confirmation pages. Resumo shows the status, the trial end or next due date, the active features with their tier and price, the total (a US tenant's is the subtotal too: M28 invoices are taxless, `docs/STRIPE_PROVIDER.md` § 1; a later US tax story adds the "+ imposto calculado na cobrança" label), the open charge with **Pagar agora** (UC-119) (when nothing is open, the day the next invoice will be generated, `nextInvoiceIssuesAt`), the automatic-billing status, any announced price change, and the action buttons: "Falar com a gente" (it opens the platform-owner tenant's hotsite booking page) and the outlined red "Cancelar assinatura" (shown only while a cancel is possible, `canCancel`); there is no "Ver plano" button, the Plano tab is one click away in the tab bar. A suspended account also shows when it was suspended or cancelled and how long its data is kept (`suspendedAt`, `hasEverPaid`, `purgeAt`). Cobranças is the paginated history: subtotal and total (tax lines per jurisdiction belong to the deferred US tax work: none for BR, whose prices include tax, and none for a US tenant in M28, whose invoices are taxless); statuses `PENDING` / `PAID` / `OVERDUE` / `FAILED` / `CANCELED` / `REFUNDED` / `CHARGEBACK`; each paid charge carries its receipt link. Data comes from `GET /v1/billing/summary` and `GET /v1/billing/charges` (`docs/API_CONTRACTS.md` § Billing — Manager API).
- **Alternative Flows:**
   - **A1: Loading / load error** → skeleton, then an error with retry.
   - **A2: No charges yet** (trial) → empty-history message.
   - **A3: Payment just made, status not yet updated** → "Aguardando a confirmação do pagamento" (`paymentConfirmationPending`: the manager came back from the hosted page and the charge is still open, not that the money arrived; the account is reactivated only while suspended); the page polls every 5 seconds for about a minute. **Back from the hosted page without paying lands in this same state**: a full page load cannot tell Back from a return, so the page does not guess; when the window ends it offers "Tentar pagar novamente" (and "Atualizar agora") instead of leaving the manager waiting (decided at the M26-S35 review, proven by `billing-pay-flow.spec.ts`).
   - **A4: Payment link expired or payment failed** → regenerate or retry (UC-119).
   - **A5: `SUSPENDED`** → this is the only page the manager can reach; every other navigation item is disabled. The page shows the reason, the open `RECOVERY` charge where one exists (UC-134), and the earliest possible clean-up date (UC-132). The Plano tab stays editable for a payment-based suspension so the manager can choose a smaller plan before paying (UC-136 A14); it is read-only for an `OPERATOR` suspension.
   - **A6: Staff or customer opens the route** → 403 or redirect; the page is manager-only.
   - **A7: Exempt account** → every tab shows only the notice "Conta isenta de cobrança / Esta conta não gera cobranças." (the tab bar stays): no tab content, no action pane, no primary action, no cancel link, no plan editing, and none of the empty states of the other tabs.
   - **A8: Trial, plan not yet confirmed** → the page asks for "Confirmar plano" (UC-136) and states which date the default plan will be invoiced automatically.
   - **A9: No subscription yet** (the provisioning window of UC-120 A1, or a tenant the self-heal job has not repaired yet) → the page shows a "preparando sua conta" state with a retry, never a generic error; the summary answers `200 { "provisioning": true }` and the charge history an empty page (M26-S14), so the page tells this state from an error with no new error code.
- **Postconditions:** None (read).
- **Events Triggered:** None

---

### **UC-118: Manager Updates the Billing Identity**

- **Actor:** Staff (`MANAGER`)
- **Preconditions:** Logged in.
- **Trigger:** The manager edits the "Dados de cobrança" tab.
- **Main Flow:** Fields: tax-id type (`CNPJ` / `CPF` / `EIN` / `OTHER`) and number (**BR: present from signup, editable but never blankable**: an existing id can be replaced, never cleared, because the provider needs it; an operator tenant created without one (UC-110 A7) supplies it here with `PUT`; an `exempt` account is not required to; US: optional), legal name, billing email and address. **BR and US: the full address is required before the first paid plan selection** (NFS-e for BR; for US a deliberate Ikaro rule, because M28 charges no tax and Stripe needs no address, `docs/STRIPE_PROVIDER.md` § 1 (item 13), so the identity is complete when tax work starts). The form is rendered from the billing country's `CountrySpec` — labels, placeholders, formats and fields follow the country in the tenant's language (BR: Rua, Número, Complemento, Bairro, Cidade, UF, CEP with ViaCEP autofill; US: Street, Number, Apt/Suite, City, State, ZIP Code, no neighbourhood). The system validates by country (shared `Address` value object and `AddressSpec`) and saves; the identity is synced to the provider customer the next time a charge is issued. `GET` / `PUT /v1/billing/identity`.
- **Alternative Flows:**
   - **A1: Invalid tax id for the billing country** (BR: bad CPF / CNPJ check digits; US: an `EIN` that is not 9 digits, or an `OTHER` document over 32 characters) → field error (`BILLING_IDENTITY_TAX_ID_INVALID`).
   - **A2: Invalid email** → field error (`BILLING_IDENTITY_EMAIL_INVALID`).
   - **A3: US tenant** → no CNPJ / CPF type offered: the tax id is optional and its type is `EIN` (9 digits, `12-3456789`) or `OTHER` (another document, free text up to 32 characters), declared by the user; address labels and formats in English.
   - **A4: Save fails** → error message, form kept.
   - **A5: Postal code or state in the wrong format for the country** → field error from the country's rule (for example CEP `00000-000`, US ZIP `90210`).
   - **A6: Address still missing** (or, for a US account, the billing email, M28-S02: the banner follows `hasBillableIdentity()`, UC-113 A9b) → the page, the plan tab and the dashboard banner warn (`summary.addressRequired`); `PUT /v1/billing/plan` is rejected with `BILLING_ADDRESS_REQUIRED` until it is saved, and issuing resumes automatically afterwards (UC-113 A9 for BR; for US the deliberate address rule noted at UC-113 A7).
   - **A7: No billing account yet** (the provisioning window, UC-117 A9) → `GET` answers `200 { "provisioning": true }` and the page shows its "preparando sua conta" state; `PUT` answers a retryable `503 BILLING_PROVISIONING`, nothing is saved.
- **Postconditions:** Identity stored. It never blocks *using* the product; the minimum (BR tax id and address, US full address and billing email) is what lets a charge be issued.
- **Events Triggered:** None

---

### **UC-119: Manager Pays an Open Charge**

- **Actor:** Staff (`MANAGER`)
- **Preconditions:** An open charge exists (`PENDING`, `OVERDUE`, or the `RECOVERY` charge while suspended).
- **Trigger:** The manager clicks **Pagar agora**.
- **Main Flow:** The web calls `POST /v1/billing/charges/{chargeId}/payment-link`; the BFF returns the provider's hosted payment URL; the manager pays on the provider's page (card, Pix or boleto for BR; card only for a US invoice) and returns to Ikaro. A Stripe hosted invoice has no return redirect recorded by S01, so for a Stripe charge the page starts the awaiting-confirmation poll below when the manager opens the link (M28-S10 confirms the trigger) instead of waiting for the return. On the return the web calls `POST /v1/billing/charges/{chargeId}/payment-return`, which records `payment_return_seen_at` (it lengthens the settlement margin of UC-115 for a boleto that has not compensated yet) and triggers an on-demand single-charge refresh from the provider (UC-116). The page sends the report again twice (2 s and 5 s later) when it never reached the backend (no answer, or a 5xx; never a refusal such as the 404 of a charge the tenant does not own), because `payment_return_seen_at` is what gives a boleto still clearing its longer settlement margin before the account is suspended; a repeat writes nothing. The webhook (UC-114) confirms the payment and the status updates; until then the page shows "Aguardando a confirmação do pagamento" (UC-117 A3). The page has **one** signal for this, `paymentConfirmationPending` (from `payment-return` and the summary); it cannot tell "processing" from "failed", so A2 and A3 are told apart by what the manager sees after the poll window (about a minute): still pending, the charge is open and the page says so (A2); the charge becomes `PAID` (A4); otherwise the manager retries (A3).
- **Alternative Flows:**
   - **A1: Link expired** → `payment-link` asks the provider port for a usable link. Stripe's hosted invoice URL is not constant (it differs on every read and earlier values keep working) and its expiry could not be observed in test mode, so the adapter stores no expiry and re-reads the invoice for the current URL (`docs/STRIPE_PROVIDER.md` § 1 (item 16), launch gate G4); Asaas's `invoiceUrl` has no documented expiry (the Pix QR stays valid 12 months after due, a boleto may be auto-cancelled after due), so the adapter re-reads the charge and returns the current URL — the page was observed to keep loading after the charge is paid and after it is cancelled, but behaviour after the due date could not be reproduced in the sandbox and is launch gate G1 (`docs/ASAAS_PROVIDER.md`).
   - **A2: Payment pending** (Pix / boleto compensation; BR only, a US invoice is card-only) → "pagamento em processamento" while `paymentConfirmationPending` is true (the single signal; there is no separate `processing` field).
   - **A3: Payment fails, or is not confirmed within the poll window** → the charge stays open: `paymentConfirmationPending` only means the manager returned from the hosted page while the charge is open, so it stays true until the payment is applied or the charge is cancelled; the page stops polling after about a minute, says it is still processing with a manual refresh, and offers "Tentar pagar novamente".
   - **A4: Charge already paid** → `payment-link` answers `200 { status: "PAID", paymentUrl: null, expiresAt: null }` and the page refreshes to the paid state; it is not an error.
   - **A5: The charge cannot be paid any more** → `409 BILLING_CHARGE_NOT_PAYABLE` for a `CANCELED`, `REFUNDED` or `CHARGEBACK` charge (decided at the M26 audit; `FAILED` is reserved for M29 and is payable). A charge with no provider id is not payable yet either: `422 BILLING_ADDRESS_REQUIRED` when the billing identity is incomplete (the held recovery charge; the page sends the manager to "Dados de cobrança"), otherwise `503 BILLING_PROVIDER_UNAVAILABLE` (the creation retry makes it).
- **Postconditions:** Charge paid; the tenant is reactivated if it was `PAST_DUE` or `SUSPENDED`. While `SUSPENDED`, `summary.openCharge` is the `RECOVERY` charge (issued at suspension, or on "Reativar assinatura" for a `CANCELED` suspension, UC-134).
- **Events Triggered:** (via UC-114) `ChargePaid`, `SubscriptionReactivated`

---

### **UC-120: System Resolves a Tenant's Access (`TenantAccessPort`)**

- **Actor:** Any request, job or handler (system)
- **Preconditions:** None.
- **Trigger:** A guard, use case, handler or cron needs "is this tenant operational, and is feature X entitled?".
- **Main Flow:** The caller passes an explicit `tenantId` to the shared `TenantAccessPort`; Billing's cached adapter returns `{ status, suspensionReason, operational, features: [{ key, tier }] }`. `operational` is `status != SUSPENDED`; a feature is entitled when the tenant is operational and the feature is in `features`. The contract, the asymmetric cache TTLs and the fail-open rule are in `docs/DOMAIN_MODEL.md` § Entry point: `TenantAccessPort`. The web reads a role-reduced answer through `GET /v1/billing/access` (`docs/API_CONTRACTS.md` § Billing — Access Resolution and Suspended-State Effects); the backend guard reads the port directly, and the BFF makes no access call of its own (M25-S33).
- **Alternative Flows:**
   - **A1: No subscription row after a successful lookup** → a provisioning / data-integrity incident, distinct from a lookup error. Inside the `PROVISIONING_GRACE_MINUTES` window the tenant is treated as a pending trial; after it, tenant operations are denied, a metric / log is emitted and the self-heal job (UC-140) repairs the row. An alert fires only if self-heal fails.
   - **A2: Lookup error** → fail open and log.
   - **A3: Stale cache** → the subscription read is cached by `CachingSubscriptionRepository` (300 s operational, 10 s suspended); every `save()` evicts the tenant's key best-effort after commit, on the instance that ran it, so no use case calls the cache and no event handler is involved; the TTL bounds staleness on every other instance, and it is the only cache in the path (the BFF holds none since M25-S33): a suspension is visible within 300 s, a reinstatement within 10 s. The billing page's own reads are never cached (UC-117).
   - **A4: Bulk need** (a cron scanning all tenants) → the batch methods (`listSuspendedTenantIds()` and `findTenantIdsNotEntitledTo(feature)`; the route is `suspended-tenant-ids`, `docs/API_CONTRACTS.md` § Billing — Provider Webhooks and Internal API), never one call per tenant.
- **Postconditions:** None.
- **Events Triggered:** None.

---

### **UC-121: Login Routing by Role When Suspended**

- **Actor:** Staff (`MANAGER`), Staff (`STAFF`), Customer
- **Preconditions:** The tenant is `SUSPENDED`.
- **Trigger:** A login or any navigation.
- **Main Flow:** Login itself is never blocked. After login:
   - **Manager** → the billing page only; every other dashboard route redirects there (UC-117 A5). The redirect lands the manager on `/dashboard/billing`; the manager notice at `/dashboard/suspended` is shown only to a manager who opens that address, with a link to the billing page, and every navigation entry but the subscription page is drawn disabled (a non-link: no `href`). The manager is never redirected away from `/dashboard/billing` or its subpaths, and the shell's own read of `GET /tenants/settings` is admitted for a suspended manager (`MANAGER_BILLING`). The redirect is done by a helper called from `loadDashboardShellContext` (each dashboard section layout), not by `app/dashboard/layout.tsx`.
   - **Staff** → a suspended notice ("Esta conta está suspensa. Fale com o gerente.").
   - **Customer** → the account with an "Empresa inativa" badge on open bookings. Booking and loyalty history stay readable, and **a booking's detail can still be opened** as a read-only view (a neutral notice, no reschedule, no response to an information request, no new booking); rescheduling, responding, attachments, a new booking (the booking page is the neutral "Página indisponível", UC-122), loyalty earning and redemption are blocked; **cancelling an existing future booking is allowed**, through the same cancel page an operational tenant uses. The recurring-reservation and availability-alert pages are not offered either (their reads are refused): the "+ Novo" menu is a disabled button everywhere (topbar, Início, bookings list), and a typed URL to one of those pages returns the customer to the bookings list.
   One global guard applies the declarative `@SuspensionAccess` route policy (`docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement — the declarative choke points); Booking decides the record-dependent rules (a past booking cannot be cancelled, the cancellation deadline) and Loyalty the earning / redemption refusals.
   The web learns the tenant's state from the BFF `GET /v1/billing/access`, which carries no `@Roles`: it is open to every authenticated role (`MANAGER`, `STAFF`, `CUSTOMER`) and answers for a suspended tenant, because the notice and the manager redirect above depend on it.
- **Alternative Flows:**
   - **A1: Direct URL to a blocked page** → a typed backend denial; web routing redirects only where a role-specific safe destination exists.
   - **A2: JWT issued before the suspension** → the guard checks current access, not the token claims, so it takes effect immediately (bounded by the cache TTL).
   - **A3: Tenant is `PAST_DUE`** → no change; access is full.
   - **A4: Staff with several tenants** → the tenant-selection list still shows the suspended tenant, marked "Suspensa", and selecting it shows the staff suspended notice. `GET /auth/staff-tenants` returns a per-tenant `operational` flag and neither `switch-staff-tenant` nor the customer `switch-tenant` may reject a suspended tenant. The customer tenant-switch list (BFF `GET /customers/tenants`) is reachable while suspended and gains the same per-tenant `operational` flag; the web list marks a non-operational tenant row "Empresa inativa".
- **Postconditions:** None.
- **Events Triggered:** None.
- **Open items (carried, not decided here):**
   - **O-L1 — Loyalty expiry while suspended** (Loyalty story): system-wide loyalty expiry sweeps do not load the tenant, so points keep expiring during a suspension, which penalises end customers for the tenant's non-payment. **Decided (M25-S27, 2026-11-15): keep expiring.** A pause ledger was designed and built on a branch, then dropped as too much machinery (a table, two Billing event consumers, an effective-expiry function and a nullable customer-facing `expiresAt`) for a scenario that is rare and not needed today (`docs/DOMAIN_MODEL.md` § Expiration window). The expiry-warning emails are stopped by the event-subscription gate (UC-123: the points-expiring handler declares `skipWhenSuspended: true`).
   - **O-B1 — Customers with future bookings of a suspended tenant** (Booking story): customers with `APPROVED` future bookings are not told (the event-subscription gate, UC-123, stops tenant emails) and `PENDING` bookings nobody can approve just sit. **Decided and built (M25-S28, 2026-11-15):** one Billing-exempt, reason-neutral email on suspension ("o estabelecimento está temporariamente indisponível, confirme com ele"), with bookings left to expire by their normal rules, sent only to a **logged-in customer** (a booking with a `customerId`) that has at least one `APPROVED` booking starting after the suspension; a guest booking, and a customer with only `PENDING`, `INFO_REQUESTED` or past bookings, is not emailed. A customer with several such bookings gets one email, to the customer's account email. If an operator reactivates the tenant right after the suspension, customers may still receive the email (accepted, no check at send time). Only the reasons `OPERATOR`, `NON_PAYMENT` and `PAYMENT_REVERSED` notify; a `CANCELED` suspension (an immediate cancel) sends nothing. There is **no quiet window**: a later suspension event notifies again, and the same event is never processed twice. Built as a fan-out: Booking consumes `SubscriptionSuspended` and publishes one command per customer (carrying only the customer id, in bounded chunks), and Notification resolves the customer and sends one email per command, so a large tenant is not limited by a single event delivery.

---

### **UC-122: Hotsite Is Effectively Unpublished When Suspended**

- **Actor:** Visitor
- **Preconditions:** The tenant is `SUSPENDED`.
- **Trigger:** A visitor opens the hotsite or any public hotsite route, or a crawler reads the sitemap or `robots`.
- **Main Flow:** The effective published value is `isPublished && operational` in the manifest, the booking-page check, `robots` / `noindex` and the published-hotsites list behind the sitemap. Every public hotsite route then renders the same reason-neutral "Página indisponível" page — the former "Em breve" `Unavailable` placeholder, now one neutral message (`Unavailable`) under the top bar with team login and customer login (`UnavailablePage`, M25-S30). The same page and bar are used for **every** unavailable hotsite route — an unpublished or suspended hotsite and a published hotsite whose lead-form module is disabled (UC-039 A6) — so the page never reveals why it is unavailable and no copy says "Em breve". Customer and team sign-in stay reachable because the login and account pages never check `isPublished`, which is what makes the customer badge and the staff notice (UC-121) reachable. The page is described in `journeys/guest/unpublished-hotsite.md`; the rendering notes are in `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § Unpublished state (M12-S08).
- **Alternative Flows:**
   - **A1: The manager had already unpublished** → the hotsite stays unpublished after reactivation.
   - **A2: Stale cached manifest** → the existing on-demand revalidation is triggered on suspend and on reactivate.
   - **A3: Unknown slug** → the existing not-found behaviour, unchanged; it is a different case from an unpublished hotsite.
   - **A4: The tenant lacks the `BOOKING` feature** (a hotsite-only plan, or booking dropped later; M25-S31a) → the hotsite stays published and opens. The service list and booking call-to-action sections are omitted (the manifest lists `BOOKING` in `unavailableFeatures`), no link or button leads to the booking form or the service list, and the booking, availability-alert and service pages render the same neutral "Página indisponível". A visitor never meets an error page.
- **Postconditions:** No new bookings through the public site.
- **Events Triggered:** None (it reacts to `SubscriptionSuspended` / `SubscriptionReactivated` for the revalidation).

---

### **UC-123: Suspended Tenants Send No Notifications (Billing Emails Exempt)**

- **Actor:** System (the event delivery gate, `GatedEventBus`)
- **Preconditions:** None.
- **Trigger:** A domain event reaches a Notification handler.
- **Main Flow:** Every email Notification sends is triggered by an event subscription, so the one gate is the event-subscription option of UC-125, not a second check in the send path. Notification's send handlers declare `skipWhenSuspended: true`: the dispatcher asks the access port (UC-120) for the event's `tenantId` at delivery time and, if the tenant is not operational, acknowledges the message and logs the skip (`tenantId`, `eventId`) without running the handler. An `exempt` tenant is never suspended, so its events are never skipped. Handlers that must run for a suspended tenant declare `skipWhenSuspended: false`: Billing's manager-email handlers (UC-124), the tenant-unavailable customer notice (UC-121 O-B1), the audit-log, state-sync and dead-letter handlers, `staff-invited` (an operator / provisioning action) and `tenant-provisioned` (the template seed). A skipped event is not replayed on reactivation. **Decided (M25-S23, dropped at story discovery, 2026-11-13):** no second gate in `BaseNotificationUseCase`, no `SKIPPED_TENANT_SUSPENDED` status and no `bypassSuspensionGate` template flag. The subscription gate runs at delivery time, so a gate in the send path would check the same fact milliseconds later; the skip is logged rather than stored in `notification_logs`, and `notification_logs.status` stays `PENDING | SENT | FAILED`.
- **Alternative Flows:**
   - **A1: A Billing email but the manager has no address** → logged, with an ops alert.
   - **A2: Access lookup error** → fail open (the handler runs and the email is sent).
- **Postconditions:** No tenant, customer or staff messages for events of a suspended tenant, except the handlers that declare `false`.
- **Events Triggered:** None.

---

### **UC-124: Billing Emails to the Manager**

- **Actor:** System (one event handler per event; each handler calls exactly one use case)
- **Preconditions:** A platform-level (NULL-tenant) template exists in both languages (pt-BR and en), shipped by migration and read through the new global-template lookup; there is no per-tenant copy and no backfill. The tenant is not `exempt`: Billing never publishes these events for an exempt tenant, so exempt tenants receive no billing emails and the handlers carry no exempt check, with two exceptions: `SubscriptionReactivated` is also raised when the operator makes a suspended tenant exempt (UC-137 A3), and `ChargePaid` can be raised for an exempt tenant when a payment already in flight at the provider is found as the operator exempts it (UC-137 step 1, M26-S20); both handlers skip the email when the event's `exempt` is `true`.
- **Trigger:** `ChargeIssued`, `ChargePaid`, `SubscriptionPastDue`, `SubscriptionSuspended`, `SubscriptionReactivated`, `SubscriptionCancelled`, `PlanChanged`, `BillingReminderDue` and `SubscriptionPriceChangeAnnounced` ("o valor de X passa de R$ 39 para R$ 49 a partir de 10/12; seu novo total mensal será R$ …"); the purge warning (UC-132) uses the same path. Ikaro sends all of these itself: Asaas customers are created with `notificationDisabled = true` and Stripe customer emails are off. The event-to-email map is in `docs/BOUNDED_CONTEXTS.md` § Communication Patterns.
- **Main Flow:** Resolve the recipients (the event's `recipientEmail`, which Billing set from its `billing_email`; when it is null, the tenant's MANAGER emails through Notification's existing staff adapter), render, send, log. Billing carries the address in the event so Notification needs no read edge into Billing (`docs/DOMAIN_EVENTS.md` § Billing Context Events).
- **Alternative Flows:**
   - **A1: Template missing** → fail with an alert; never a silent drop. A missing platform billing template is money-critical, so it has a runtime alert policy (the Billing alert policies paragraph of `docs/OBSERVABILITY_STRATEGY.md`), unlike a missing price row.
   - **A2: Delivery fails** → the existing notification-log retry / failed handling.
   - **A3: Event redelivered** → deduplicated on `eventId`.
   - **A4: One email per cancel** → the manager receives the `SubscriptionCancelled` email only; the manager email for a `SubscriptionSuspended` with reason `CANCELED` (an immediate cancel) is suppressed. Wording that varies by case (invoice period vs recovery, suspension for non-payment vs operator, cancel immediate vs scheduled, each reminder kind) is a separate template key, chosen from the event data.
- **Postconditions:** The manager is informed.
- **Events Triggered:** None.
- **Not covered here:** the reason-neutral email to a suspended tenant's customers is not a billing email. It is sent by a Booking handler that consumes `SubscriptionSuspended` and publishes one `TenantUnavailableNoticeDue` command per customer, and a Notification handler that sends one email per command (UC-121 O-B1, M25-S28); it never says why the tenant is unavailable.

---

### **UC-125: Entitlement Enforcement per Feature and Locked UI**

- **Actor:** Any user or API caller
- **Preconditions:** The tenant lacks the entitlement for a feature.
- **Trigger:** A user opens the feature in the dashboard, or calls its API directly.
- **Main Flow:** Enforcement is declarative: route metadata (`@RequiresFeature`, `@SuspensionAccess`), an opt-in option on event subscriptions (`skipWhenSuspended`, declared explicitly at every site; audit-log and state-sync handlers declare `false`, so they always run), one shared tenant-scoped job helper for crons and one web route-to-feature registry (notification emails are stopped by that same `skipWhenSuspended` option, UC-123) — all described once in `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement — the declarative choke points. The backend guard is the **only** enforcement point (M25-S33): the BFF carries no annotation and no access check, and forwards the backend's typed error to the web unchanged. The guard fails with a typed error (`BILLING_FEATURE_NOT_ENTITLED`, `BILLING_TENANT_SUSPENDED`); the dashboard shows locked items and preserves the tenant's settings; the public booking, lead-form and chatbot routes refuse, whereas the public hotsite manifest and published-hotsites list are exempt from the suspended denial and answer `200` with the effective `isPublished = false` (UC-122). Record-dependent Booking and customer-cancellation policy stays in Booking rather than being duplicated as route `if`s. **The web never reads a billing denial as a logged-out session:** `BILLING_FEATURE_NOT_ENTITLED` and `BILLING_TENANT_SUSPENDED` are `403`s for a signed-in caller, so the customer account does not redirect to login on them. A tenant without `LOYALTY` shows a customer no points tile and no expiry strip on Início, and the Fidelidade URL returns the customer to Início.
- **Alternative Flows:**
   - **A1: Direct API call** → refused with the typed error.
   - **A2: Feature lost while the manager had it enabled** → the preference is preserved and the feature is inert; regaining the entitlement resumes it.
   - **A3: Chatbot tier changes** → the chatbot resolves tier → model and caps on the next conversation.
   - **A4: A cron-driven feature** (the recurring-renewal reminder) → skipped for tenants without the entitlement.
   - **A5: A plan change** → entitlement changes start at the next period (UC-136), not at the click.
   - **A6: A customer of a tenant without a feature** → the customer account hides the tab of a feature it lacks (`BOOKING` hides Agendamentos, the "+ Novo" menu and the bookings on Início; `LOYALTY` hides Fidelidade and the points tile) and never shows a dead link. It reads the feature keys from its role-reduced `GET /v1/billing/access` (`docs/API_CONTRACTS.md` § Billing — Access Resolution), the answer it already reads for the "Empresa inativa" badge. If that answer is unavailable every tab stays; a direct URL to the hidden page sends the customer back to Início.
   - **A7: A hotsite visitor of a tenant without `BOOKING`** → see UC-122 A4: the sections and links that depend on Booking are omitted, never an error.
   - **A8: The settings page of a tenant without a feature** → the Booking, Loyalty, Contact form and Chatbot sections of Configurações each show the locked card in place of their fields when `BOOKING`, `LOYALTY`, `LEAD_FORM` or `CHATBOT` is missing (the settings page is manager-only, so staff never reach it). The other sections stay editable, and a save sends none of a locked section's keys, so the stored values stay untouched and apply again when the feature returns (A2).
- **Postconditions:** No unentitled feature use.
- **Events Triggered:** None.

---

### **UC-126: Backfill Existing Tenants at the Billing Release**

- **Actor:** System (migration / release script)
- **Preconditions:** The `billing` schema is migrated. There is no production yet; the existing local and staging tenants are test data.
- **Trigger:** The Billing release.
- **Main Flow:** For every tenant without a subscription, create an `ACTIVE`, `exempt = true` subscription with all features (open-ended items) and a billing account. Idempotent. Tenants created after the release start as `TRIALING` through UC-110; Ikaro's own tenant is exempt. New test tenants are **charged normally** against the fake or sandbox provider — `exempt` is not the testing mechanism.
- **Alternative Flows:**
   - **A1: Subscription already exists** → skipped.
   - **A2: Tenant country has no price rows** → the exempt subscription's currency is still derived from the tenant's `settings.localization.countryCode` through its `CountrySpec` (BR → BRL, US → USD), never from `settings.localization.currency` (display only, `docs/TENANTS_SETTINGS_SCHEMA.md`). A tenant with no `localization.countryCode` falls back to `BR` and that country's default timezone.
- **Postconditions:** No tenant is suspended by the release.
- **Events Triggered:** None

---

### **UC-127: Visitor Signs Up for a Trial (Self-Service)**

- **Actor:** Guest (anyone)
- **Preconditions:** Ikaro's own tenant hotsite has the `TRIAL_SIGNUP_CTA` module enabled (UC-131) and Turnstile is configured. Self-signup is the default way to create a tenant; UC-024 is the exception path for exempt and partner tenants.
- **Trigger:** The visitor clicks the CTA and lands on `/ikaro-trial`.
- **Main Flow:**
   1. The page shows the feature descriptions and the price table (Brasil, and the United States once M28 enables it, with a country choice; prices come from UC-128 for the chosen country).
   2. The visitor signs in with Google (verified email and name; no Turnstile at this step). The BFF keeps only `{ email, name, googleSub }` in a short-lived signed session cookie (`GET /v1/public/signup/session`); no tenant JWT is issued.
   3. The visitor fills the business name, slug, country (Brasil or the United States, M28), the **CPF or CNPJ for BR** or an optional **EIN for US** (nine digits; none is allowed), and accepts the Terms and Privacy policy (the text shown is the version the session reports, `termsVersion` = `CURRENT_TERMS_VERSION`, a code constant next to the hosted text). The form step carries the Turnstile widget. The language derives from the country; there is no language field.
   4. The system re-validates everything server side, in this order: each rule is checked once, by the context that owns it: (1) Platform's `POST /internal/signup/validate` checks the slug (policy and a non-binding availability read) and Turnstile (verified **only** here, on the final `POST`, once, single-use token; the later calls do not verify it again; the slug checks run first, so a typo does not spend the token); (2) the BFF asks Billing to reserve the registration (`POST /internal/billing/registrations`), which checks the country (`SIGNUP_SUPPORTED_COUNTRIES`), the Terms version (`CURRENT_TERMS_VERSION`) and the tax id before it takes advisory lock B-A1 on the Google `sub`, applies the trial rule A3 and stores the Google `sub`, the BR tax id and the accepted terms version and timestamp in `signup_registrations`. (3) The BFF then calls Platform's signup use case (`POST /internal/signup/tenant`, which re-checks nothing), which provisions through the same `TenantProvisioningService` as UC-024 with the Google email as first manager and the `registrationId`. None of the personal data travels in the event. After a **definitive** refusal of that provisioning call (an HTTP 4xx) the BFF calls the idempotent `POST /internal/billing/registrations/{id}/release`, so an immediate retry succeeds. After an ambiguous outcome (a timeout, a network error, a 5xx) it does not release, because the tenant may have committed and the Billing handler completes its `RESERVED` registration; the one-hour sweep clears the row if no tenant appeared.
   5. `POST /v1/public/signup/tenant` returns **HTTP 201 with JSON** `{ tenantSlug, nextPath }` (`nextPath` = `/ikaro-trial/account-created`; `signup.public.controller.ts`, `signup.service.ts`), not a page: it clears the signup session cookie and sets the resend credential cookie, and the web then navigates to `nextPath`. That account-created page is built (M26-S33): the form appends `?tenant=<tenantSlug>` to `nextPath` (a public slug, no email in the URL), and the page names the account only as "o e-mail da sua conta Google"; the resend it offers is built (M26-S25, A10). `TenantProvisioned` asynchronously triggers Staff (first manager) and Billing (UC-110); once the first-manager work completes, the existing invitation / login email is sent to the verified Google email. The visitor is not issued a tenant JWT and is not sent to the dashboard by signup.
- **Alternative Flows:**
   - **A1: Slug taken / reserved / invalid** → field error with client-generated suggestions (the API returns none; the form derives them and re-checks each through UC-128) (`SIGNUP_SLUG_TAKEN`, `SIGNUP_SLUG_RESERVED`, `SIGNUP_SLUG_INVALID`). A slug taken between the availability check (UC-128) and the submit lands here too.
   - **A2: Turnstile fails** → retry screen (`SIGNUP_TURNSTILE_FAILED`).
   - **A3: Trial not available** (an earlier self-signup tenant of the same Google `sub` never paid, **or** the normalised CPF/CNPJ (or, for a US signup that supplied one, the EIN) already belongs to a billing account whose subscription never paid) → `SIGNUP_TRIAL_NOT_AVAILABLE`, "Você já tem um teste em andamento ou não concluído", when the refusal comes from the visitor's own Google account, with a sign-in action, "Entrar na conta existente" (the existing tenant's slug is returned only for the same Google `sub`), and a line telling the manager to sign in, open Assinatura and choose "Descartar este teste" (UC-141, which needs a signed-in manager of that tenant; guidance only, built in M27-S20, because the dashboard login takes only `tenantSlug` and has no return path); when it comes from the CPF/CNPJ alone (an account of another owner) the page shows only "entre em contato com a Ikaro", with no sign-in link and no slug, because returning another owner's tenant would leak it. When the same `409` comes back on the form's own submit (the response says only that a trial is not available, not which rule refused it), the form stays with the typed values, a banner names both possible causes (this CPF/CNPJ, or this EIN for a US visitor, or this Google account) with "fale com a gente", and the tax id is marked. A first signup, or one where every earlier signup tenant has paid, always gets the trial. **US (M28, decided 2026-12-28):** the tax id is optional; with none, eligibility is Google-only (one trial per Google account); with an `EIN` the held-id check applies too; a typed `OTHER` is never compared (it is free text); an id added later on the billing page does not retroactively change a trial already granted. Eligibility is **not** released by cancelling or suspending the unpaid tenant (that would enable cancel-and-resignup loops); it is released whenever a purge completes, whatever its reason (the discard, the 90/180-day clean-up or the operator delete: the BILLING step deletes the registration row and clears the stored tax id, UC-132).
   - **A4: Rate limit exceeded** (a burst limit of 10 signup `POST`s per minute per IP, best-effort on the BFF's in-memory throttler; there is no daily counter, because a signup already needs a verified Google account, Turnstile and the one-trial rule) → friendly "tente mais tarde" (`SIGNUP_RATE_LIMITED`, with `Retry-After`).
   - **A5: Terms not accepted** → blocked (`SIGNUP_TERMS_NOT_ACCEPTED`).
   - **A6: Tenant creation transaction fails** → nothing is created and a retry is offered. If a post-commit `TenantProvisioned` consumer is delayed or fails, its durable event retry completes the first-manager and Billing setup (UC-140 repairs a missing trial); the account-created page still directs the visitor to email and never implies that dashboard access is already ready.
   - **A7: Country not enabled for signup** (the US until M28-S09 adds it to the constant, which waits for the Stripe adapter and webhook: its price rows are seeded in every environment since M25-S04) → the option is not offered, and a crafted request is refused by Billing's reservation with `422 SIGNUP_COUNTRY_NOT_SUPPORTED`. The absence of a price list no longer gates it; the supported-country rule is a code constant, `SIGNUP_SUPPORTED_COUNTRIES = ['BR']`, owned by M26-S23 (M28 extends it) and cited by the signup routes and the page. **Production gate (M28 discovery, 2026-12-28):** the constant is shared by every environment, so adding `'US'` to it also opens US signup in production; before production activation either `USD_STRIPE_LIVE` is wired or a US trial can be created that nobody can pay (its charges skip and log). The production-activation story must verify this.
   - **A11: Signup closed** → Ikaro turns signup off by disabling the `TRIAL_SIGNUP_CTA` module in its own hotsite configuration (UC-131), which removes the entry point (the module's contract and owner rule are built (M26-S26), and so are its component and editor panel (M26-S34): the owner switches it off from the Layout row). There is no separate server-side switch and no environment flag (decided at M26-S24 discovery, 2026-11-26): the signup routes stay available to anyone who holds a verified Google session.
   - **A8: Google account already manages other tenants** → allowed (multi-tenant staff and owners); trial rule A3 still applies. An owner who pays can create as many tenants as they want.
   - **A9: BR tax id missing or with invalid check digits** → `SIGNUP_TAX_ID_REQUIRED` / `SIGNUP_TAX_ID_INVALID`, field error; nothing is created.
   - **A9 (US, M28): EIN with the wrong shape** → an EIN that is not nine digits is `SIGNUP_TAX_ID_INVALID`, field error; nothing is created. A US signup with no tax id is valid (A3, US rule).
   - **A10: Confirmation email not received** *(the resend route is built, M26-S25; the account-created page that offers it, M26-S33)* → the account-created page offers a resend (10 per minute per IP on the route; the page's 60 s disabled button is cosmetic) (`POST /v1/public/signup/resend`, authenticated by the resend credential cookie issued at the `201`, answering `{ sent, ready }`) and, once the first manager exists, a one-click Google sign-in to the existing staff login.
- **Postconditions:** Tenant creation committed; the first manager and the trial subscription are created asynchronously from `TenantProvisioned`. The web navigates to the account-created / check-email page (`nextPath` + `?tenant=`, built in M26-S33) and the visitor signs in through the first-manager invitation / login email after setup completes.
- **Events Triggered:** `TenantProvisioned` (existing; it carries `countryCode`, `timezone` and the `registrationId` — `docs/DOMAIN_EVENTS.md`)
- **Contracts:** routes, statuses and the session cookie in `docs/API_CONTRACTS.md` § Billing — Public Signup API (BFF, no JWT); `signup_registrations` in `docs/DATABASE_SCHEMA.md` § Schema: `billing`; the lock in `docs/LOCK_CATALOG.md` § Billing locks. Journey: `journeys/guest/ikaro-trial.md`.

---

### **UC-128: Visitor Reads Public Prices and Checks a Slug**

- **Actor:** Guest
- **Preconditions:** None
- **Trigger:** `/ikaro-trial` loads, or the visitor types a slug.
- **Main Flow:** `GET /v1/public/billing/prices?country=` returns the selectable list prices (feature, tier, amount in minor units, tax behaviour); `GET /v1/public/signup/slug-availability?slug=` returns `available`, `taken`, `reserved` or `invalid` (with a reason).
- **Alternative Flows:**
   - **A1: Prices fail to load** → error state with retry; signup stays possible, because the trial is free.
   - **A2: Race between the check and the submit** → UC-127 A1 handles it.
   - **A3: Enumeration abuse** → the slug check is throttled (30 per minute per IP, `Cache-Control: no-store`); Turnstile is verified only on the final signup `POST`.
- **Postconditions:** None
- **Events Triggered:** None

---

### **UC-129: First-Run Onboarding After Signup** — *optional, delivered only if M24 UC-075 ships*

- **Actor:** Staff (`MANAGER`, new)
- **Preconditions:** The account-created page has handed the visitor to the existing invitation / login email, and the first-manager and Billing trial setup have completed.
- **Trigger:** The first authenticated dashboard visit through that email / login flow.
- **Main Flow:** The welcome page shows the trial banner (UC-130) and a checklist (publish the site, add services, set hours), reusing the onboarding bootstrap and presets of UC-075 where they exist. The only billing additions to that wizard are the trial banner and the "Confirmar plano" step (UC-136); there is no second onboarding.
- **Alternative Flows:**
   - **A1: Manager skips** → the checklist stays visible until done or dismissed.
   - **A2: Presets not yet available** (UC-075 has not shipped) → plain checklist only.
- **Postconditions:** The tenant has a usable starting point.
- **Events Triggered:** None

---

### **UC-130: Trial Banner and First Charge**

- **Actor:** Staff (`MANAGER`)
- **Preconditions:** `TRIALING` (or, for A3, `PAST_DUE`). The trial ends at the tenant-local midnight that closes day 14 (UC-110); "14 days" means that rule.
- **Trigger:** The manager opens any dashboard page.
- **Main Flow:** The `SubscriptionBanner` (manager-only, mounted once above the page content, one banner at a time, dismissible until the page is reloaded: A7) says "Faltam N dias do seu teste" and links to billing. Until the plan is confirmed it adds "Confirme seu plano para gerarmos a primeira cobrança" with the **Confirmar plano** call to action (UC-136); trial entitlements remain fully enabled. Once the plan is confirmed the banner says when the first charge will be generated and, once the invoice exists, its amount and due date with **Pagar agora** (A8). The first invoice is issued as soon as the manager confirms (from 10 days before the trial end on), or automatically from the default selection 3 days before the end with a plain-language email (UC-113 A10); it is due on the trial end.
- **Alternative Flows:**
   - **A1: Last days of the trial** (3 days or fewer remaining) → the banner reads "Faltam N dias… sua conta será suspensa se a primeira cobrança não for paga"; on the final day "Seu teste termina hoje" *(decided at the M26-S32 PR review, 2026-12-09)*: the trial ends at the midnight that closes its last day, so that last day is the one a calendar count would call "1 day left", and it reads "Seu teste termina hoje". The countdown therefore goes from "Faltam 2 dias" straight to "Seu teste termina hoje", and the singular "Falta 1 dia" is not reached for a trial that ends at the tenant-local midnight (the plural rule still covers it).
   - **A2: Trial ended unpaid** → `SUSPENDED` at the trial end (UC-115); the manager lands on the billing page with "Pague 1 mês para reativar". There is no `PAST_DUE` after a trial.
   - **A3: `PAST_DUE`** → the same banner component shows "Pagamento em atraso." with the amount, the due date, the date the account will be suspended (`suspendsAt`) and **Pagar agora** (UC-119). Access is full and nothing is locked; the banner uses the amber alert style and disappears as soon as the payment is confirmed (the short "Aguardando a confirmação do pagamento" state belongs to the billing page, UC-117 A3).
   - **A4: Billing address missing, or a US billing email missing** (`TRIALING` only: the text names the end of the trial; for a non-trial subscription the address warning is the billing page's and `summary.addressRequired`, UC-118 A6) (BR or US) → an amber banner "Adicione seu endereço de cobrança — sem ele sua conta será suspensa em {fim do teste}" linking to the Dados tab (UC-118 A6).
   - **A5: Banner load error** → fails silent: no banner, the page is never blocked. A failed refresh that follows a successful read keeps the last known banner.
   - **A6: Nothing to say** → no banner for an `ACTIVE` account, an exempt account, a `SUSPENDED` account (the manager is on the billing page), or a `TRIALING` account whose **first charge is already paid** (this includes a trial with a scheduled cancel, which exists only after the first month is paid).
   - **A7: The manager hides the banner** *(decided at M26-S32 story-discovery, 2026-12-09; replaces "not dismissible")* → every banner variant, past due and address missing included, has a small **x**. The banner stays hidden while the manager moves between dashboard sections and comes back when the page is reloaded (F5 or a new tab); nothing is stored. A different banner (for example a trial banner dismissed earlier, then the account goes past due) shows again. After the x, keyboard focus moves to the page content.
   - **A8: Plan confirmed, then invoiced** *(decided at M26-S32 story-discovery, 2026-12-09)* → confirmed and no invoice yet: "Plano confirmado. Faltam N dias do seu teste. Sua primeira cobrança, de {valor}, será gerada em {data}." with no button (when the generation date has already arrived the plain countdown shows); invoice open (issued after the confirmation or automatically, UC-113 A10): "Faltam N dias do seu teste. Sua primeira cobrança de {valor} vence em {data}." with **Pagar agora**, which links to the billing page (UC-119).
   - **A9: Trial reached its end but the account is still `TRIALING`** *(decided at M26-S32 story-discovery, 2026-12-09)* (up to 24 hours, or up to 3 business days while a boleto is pending) → an amber "Seu teste terminou" banner with **Pagar agora** when an invoice is open, and none when there is no open invoice. A missing billing address (A4) outranks it.
   - **Precedence** (one banner at a time): `PAST_DUE` (A3) > billing address missing (A4) > trial ended (A9) > invoice open (A8) > plan not confirmed (the ask ends once an invoice is open) > plan confirmed (A8) > plain countdown.
- **Postconditions:** None.
- **Events Triggered:** `ChargeIssued` (via UC-113)

---

### **UC-131: Manager Configures the `TRIAL_SIGNUP_CTA` Module (Ikaro's Tenant Only)**

- **Actor:** Staff (`MANAGER` of the platform-owner tenant)
- **Preconditions:** The tenant slug equals `PLATFORM_OWNER_TENANT_SLUG`. The module is the 13th hotsite module type (contract and owner rule built in M26-S26; component and editor panel built in M26-S34), not a billable feature (no price, no entitlement); the contract is in `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § TRIAL_SIGNUP_CTA.
- **Trigger:** The manager edits the hotsite layout.
- **Main Flow:** The editor offers the module only to the platform-owner tenant; the manager sets the title, an optional subtitle/description, the button label and the presentation, and saves. The public hotsite then renders a call to action that always links to `/ikaro-trial` (UC-127); the link target is not configurable.
- **Alternative Flows:**
   - **A1: Any other tenant tries to add it** (direct API call) → the layout rules reject it.
   - **A2: Invalid data** (empty button label, title too long) → validation error.
   - **A3: Module disabled** → not rendered; `/ikaro-trial` still works if linked.
   - **A4: Template applied** → templates never carry this module (`docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § 12. Template Catalogue).
- **Postconditions:** The CTA is visible on the Ikaro hotsite.
- **Events Triggered:** Existing hotsite-config events.

---

### **UC-132: System Erases Tenants Left Suspended Too Long** — *slice G (M27, built; the production scheduler job is paused until M26-S39)*

- **Actor:** System (daily trigger `cron-billing-tenant-purge`; `POST /cron/billing-tenant-purge` is the manual path). The same job, steps and participants also serve UC-141 (`SELF_SERVICE_DISCARD`, requested by this same sweep 24 hours after a discard) and the operator delete (`OPERATOR_REQUEST`, UC-147).
- **Preconditions:** The tenant is `SUSPENDED` for at least 90 days (`has_ever_paid = false`) or at least 180 days (`has_ever_paid = true`), for any suspension reason (a `SELF_DISCARD` suspension, UC-141: at least 24 hours, with no warning), and is not `exempt`, not Ikaro's own tenant, has `purge_requested_at` unset and no job in flight. These are minimum ages for erasure. The warning is sent seven days before the deadline and deletion also requires that seven-day wait (step 1).
- **Trigger:** Daily selection runs from its scheduler job (M27-S23), added once every participant had shipped; the job runs in staging and is paused in production until M26-S39. There is no rollout flag, so a manual `POST /cron/billing-tenant-purge` runs the sweep at once. Independent recovery continues for accepted jobs.
- **Main Flow:**
   1. **Warning.** Except for a `SELF_DISCARD` tenant (no warning, UC-141), seven days before the nominal deadline the daily job marks `subscriptions.purge_warning_7_sent_at` and enqueues one `TenantPurgeWarning` in the same transaction (no 30-day warning). Notification sends `TENANT_PURGE_WARNING` to the billing email or managers, naming the effective date, in one text for every suspension reason that says to settle the payment or, if Ikaro suspended the account, to contact support. Notification sends it only while the tenant is still suspended (`TenantAccessPort`), so a tenant reactivated or paid since gets nothing, even from a redelivery. The effective date is the later of the nominal deadline and the mark plus seven days, so a tenant already overdue when the job first runs is warned that day and purged seven days later. The mark means the warning was handed to Notification, which retries a failed send (a failure raises an operator alert); a permanently failing address does not hold the purge. Reactivation clears the mark, so a later suspension is warned again.
   2. **Request.** At the deadline the daily job selects eligible subscriptions by keyset (one transaction per subscription). Under B-R1 (`findByTenantIdForUpdate`) it re-checks eligibility (the tenant is `SUSPENDED` and has been for the 90 or 180 days; the 24-hour minimum suspension of the operator delete is always met), inserts the durable `TenantPurgeJob` (reason `SUSPENSION_AGE`; the same selection also picks a tenant suspended with `SELF_DISCARD` once `suspended_at` is 24 hours old, reason `SELF_SERVICE_DISCARD`, with no warning e-mail, UC-141) and sets `subscriptions.purge_requested_at` and enqueues `TenantPurgeRequested` in that transaction. From that commit the tenant is denied (the access decision, including for an exempt tenant, keys on the column) and cannot be reactivated.
   3. **Eight participants.** Each of BOOKING, CUSTOMER, STAFF, LOYALTY, NOTIFICATION, BILLING, STORAGE and PROVIDER erases or anonymises its own data per `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md`, table by table in foreign-key order, in bounded batches (short transactions under the 2 s lock wait, no cross-service I/O inside a transaction) until a final count is zero, then atomically records its verified result and enqueues `TenantPurgeContextCompleted` (`counts`: per-table deleted rows, no personal data). STORAGE deletes every object under `tenants/<tenantId>/` in the private and public buckets and under the private bucket's root `tmp/<tenantId>/` (upload staging exists only there). Page each prefix to zero and list once more to verify; no upload tracking is needed because the tenant has been denied for at least 24 hours and a signed upload URL lives 15 minutes. PROVIDER reconciles ambiguous and previously cancelled creations and cancels open charges at the provider and keeps the provider customer, paid payments and invoices (fiscal retention). BILLING anonymises the billing account, deletes the `signup_registrations` row, retains `provider_events`, scrubs payment and receipt URLs and clears audit payloads except the deletion reason. A participant that fails throws an error prefixed with `[PARTICIPANT]`.
   4. **Root.** Billing records each completion under the job row lock; the transaction that records the eighth completion enqueues `TenantPurgeRootRequested` atomically. Platform deletes its own data (chatbot, lead forms, hotsite configuration), then the `tenants` row and the slug (free immediately), invalidates the tenant cache and revalidates the captured slug after commit and publishes the ninth `TenantPurgeContextCompleted`. Billing then sets the job `COMPLETED` and emits `tenant_purge_completed` telemetry (`tenant_id`, `purge_job_id`, `reason`, per-participant counts, no personal data).
- **Alternative Flows:**
   - **A1: The tenant is reactivated before the deadline** (UC-134, or the operator, UC-111) → the clock is cleared and the warning mark is reset. Once the job exists, reactivation is refused (UC-134 A1).
   - **A2: One context's deletion fails** → a transient error (lock wait, deadlock, connection loss, a provider or storage outage) is retried by Pub/Sub redelivery and resumes at the last committed batch; a permanent error (foreign-key, check, unique, not-null or data error) marks the job `FAILED` at once under B-J1 with the participant and a short safe code, and an alert fires. Only verified results replay completion. There is no automatic repair and no monitor: a job with no committed progress for an hour shows as stalled, and the operator retries a `FAILED` or stalled job by hand (UC-149). Native DLQs are diagnostic and alert on depth. Denial continues during the retry.
   - **A3: Provider cancellation fails** → retried; it does not block local erasure. After N attempts (default 5) the PROVIDER step completes with `metadata.warning = 'OPEN_CHARGES_NOT_CANCELLED'`, a `billing_purge_provider_incomplete` log line and an alert fire, and the operator reconciles ambiguous payments before cancelling verified open charges. Count provider-paid only when local fiscal settlement is confirmed.
   - **A4: Ikaro's own tenant or any `exempt` tenant** → never purged by this system path (guarded). The operator can delete one only after removing the exemption and waiting 24 hours of suspension (UC-147); Ikaro's own tenant never.
   - **A5: A deletion capability is missing in a context** → the purge trigger is added only once every participant has shipped its idempotent deletion story (the scheduler job, M27-S23).
   - **A6: A late event** (published before the purge, delivered after a participant erased) → no lock orders it; the tenant has been denied for at least 24 hours, so it is rare. Every handler declared `skipWhenSuspended: true` skips the denied tenant; each handler declared `false` that writes tenant data re-checks that the tenant exists and is not purging (a required test per handler, `docs/discovery/tenant-purge/tenant-purge.md` decision 24).
   - **A7: A payment lands after the job exists** → the charge is recorded `PAID` but the subscription is left untouched (no reactivation), no receipt link is kept and no receipt e-mail is sent (`ChargePaid.purging`, M27-S03b); the purge continues, a `billing_payment_during_purge` log line and an alert fire. A charge that was `CANCELED` and paid for a period a settled sibling already holds stays `CANCELED` with the double-payment warning. Ikaro does not refund (returning it is a by-hand act from the provider dashboard, `docs/RUNBOOKS.md`).
- **Postconditions:** The tenant's data is erased and its slug is free. The trial eligibility is freed for every reason (the registration row and the stored tax id are cleared). What Billing keeps (subscriptions marked `purge_requested_at` with no personal data, every charge and line, the purge jobs and steps, the `operator_audit` rows, `tenant_id` as an opaque id) is in `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` and `docs/DOMAIN_MODEL.md` § Context 7: Billing Context (`TenantPurgeJob`). Residual copies (7 retained database backups, object-storage soft-delete 7 days, CDN caches, logs, the purge's own outbox and inbox rows) are listed in `docs/DATA_RETENTION_AND_PRIVACY.md`.
- **Events Triggered:** `TenantPurgeWarning`, `TenantPurgeRequested`, `TenantPurgeContextCompleted`, `TenantPurgeRootRequested` (payloads in `docs/DOMAIN_EVENTS.md`; tables in `docs/DATABASE_SCHEMA.md` § Schema: `billing`). Operating it (watching, retrying, restore): `docs/RUNBOOKS.md` § Purge; the manual tenant-offboarding runbook once planned in M17-S51 was dropped.

---

### **UC-133: Manager Cancels the Subscription**

> **Built (M26-S20):** `POST /v1/billing/cancel` (the backend route is `POST /billing/cancel`), `CancelSubscriptionUseCase`; the page is built (M26-S31, `/dashboard/billing/cancel`). `cancelAt` is the later of the subscription's `current_period_end` and the latest paid `PERIOD` charge's end (a paid `RECOVERY` month lives only on `current_period_end`, and a trial payment leaves it empty); an immediate cancel is used whenever that is not in the future. A payment that lands on an invoice the cancel closed (the provider cancel failing, a racing payment) moves `cancelAt` to the end of what was paid, and the cancel stays scheduled.

- **Actor:** Staff (`MANAGER`) — any manager; the billing email is notified
- **Preconditions:** `ACTIVE`, `PAST_DUE` or `TRIALING`.
- **Trigger:** The manager clicks "Cancelar assinatura" and confirms on the cancel page.
- **Main Flow:** `POST /v1/billing/cancel`. For `ACTIVE`, the confirmation states that access continues until the paid-period end (the date is `cancelEffectiveAt` from the summary, read before the click); the call sets `cancelAt` (the end of the last paid period), immediately cancels every unpaid charge for a period beginning on or after that date, and the page shows "Cancelada — acesso até dd/mm". For `PAST_DUE`, cancellation is immediate: any open charge is cancelled and the subscription becomes `SUSPENDED` (`CANCELED`). For `TRIALING`, if the first `PERIOD` charge is already `PAID` the cancel is scheduled at the end of that first paid period (access continues through the trial and the paid period, nothing refunded; the trial still turns `ACTIVE` at its end); otherwise it is immediate. General rule: `cancelAt` is the end of the **last paid** period (the latest `period_end` among `PAID` `PERIOD` charges, else the current period end / trial end), which also covers a next period already paid because invoices issue 10 days early. Nothing is refunded; refund exceptions are an operator task in the provider console.
- **Alternative Flows:**
   - **A1: Already cancelling** → `409 BILLING_ALREADY_CANCELLING`; the page shows the scheduled state.
   - **A2: The provider cancel fails** → the local state is saved and reconciled later (UC-116); the manager sees success only after the local save.
   - **A3: Immediate cancel (a trial with nothing paid, `PAST_DUE`, or an `ACTIVE` subscription whose paid period already ended)** → immediate suspension. The page says nothing was charged only for a trial with nothing paid; every other case says there is no paid period in progress (the wording follows `cancelEffectiveAt`, then `firstChargePaid`, M26-S31).
   - **A4: Cancel error** → error message, retry.
   - **A5: Annual subscription** *(slice H)* → "the end of the last paid period" is a year, with no refund (UC-144).
- **Postconditions:** Cancellation scheduled (`ACTIVE`, or a paid trial) or the subscription suspended (`PAST_DUE`, or an unpaid `TRIALING`).
- **Events Triggered:** `SubscriptionCancelled` on every cancel (emailed to the billing email); `SubscriptionSuspended` immediately for `PAST_DUE` or an unpaid `TRIALING`; for `ACTIVE`, none until `SubscriptionSuspended` at `cancelAt`. Response: `200 { cancelAt }` for a scheduled cancel, `200 { status: "SUSPENDED", cancelAt: null }` for an immediate one.

---

### **UC-134: Manager Reactivates a Cancelled or Suspended Subscription**

> **Built (M26-S20):** `POST /v1/billing/reactivate` (the backend route is `POST /billing/reactivate`), `ReactivateSubscriptionUseCase`; the page is built (M26-S31: "Reativar assinatura" in the Resumo pane, then the hosted page). Undoing a scheduled cancel moves `next_due_date` back to the first day after the paid period (only when no live charge holds that period) and `PeriodChargeIssuer` issues it after commit; no event, no email. Reactivate with a recovery charge already open returns it (and retries its provider creation after commit); with the billing address missing it is `BILLING_ADDRESS_REQUIRED`.

- **Actor:** Staff (`MANAGER`)
- **Preconditions:** Cancelling with `cancelAt` still ahead, or `SUSPENDED` (either payment-based reason or `CANCELED`), before the purge. An `OPERATOR` suspension is lifted only by the operator (UC-111).
- **Trigger:** The manager clicks "Reativar assinatura" (a `CANCELED` suspension or a scheduled cancel), or pays the recovery charge shown while suspended (`NON_PAYMENT` / `PAYMENT_REVERSED`, issued at suspension; the manager may first choose a different plan on the Plano tab, which re-issues the charge at the new amount, UC-136 A14).
- **Main Flow:** `POST /v1/billing/reactivate`. Within the paid period, `cancelAt` is cleared **and the period the cancel had cancelled is billed again**: the cancel cancelled the unpaid charge of a period beginning on or after `cancelAt`, but `next_due_date` had already moved past it when that charge was issued, so the issue job would never select it again; clearing therefore moves `next_due_date` back to that period's start (only when no live charge already holds the period) and the issue step (`PeriodChargeIssuer`) then invoices it again after commit: at once when the period is within the issue lead (same `period_start`, `next_due_date` advancing past it again as for any issued period), otherwise when the issue job reaches it; with the billing address missing it is held until the address is saved. If suspended, any open `PERIOD` charge is cancelled (locally and at the provider, never re-dated) and one `RECOVERY` charge for one month is issued: the amount is fixed at issue from the price versions in force that day, the lines are the selected plan: the current items, or the selection the manager saved while suspended (UC-136 A14, which also re-issues an already open recovery charge at the new amount). The response carries the open charge; the web then calls `payment-link` for the URL (reactivate never returns a URL, UC-119). On payment (UC-114) the status becomes `ACTIVE`, the period starts at the payment, `anchor_day` is the payment's tenant-local day clamped to 28 (the period lives on the subscription; the recovery charge's own period stays empty), and no months are owed for the gap. Calling reactivate again while a recovery charge is open returns that charge.
- **Alternative Flows:**
   - **A1: A purge has been requested** (`purge_requested_at` set, a job in flight, `FAILED` or `COMPLETED`) → the manager guard returns `403 BILLING_TENANT_SUSPENDED` once denied. For a command already admitted or an operator acting on the target, `409 BILLING_PURGE_IN_PROGRESS` while the job is in flight or `FAILED`, and `409 BILLING_REACTIVATE_NOT_ALLOWED` once the job is `COMPLETED` (the tenant is purged; the access lookup answers a customer session with the denied `SUSPENDED` shape, `403 TENANT_SUSPENDED`, and the public `/{slug}` page answers `404`); a new signup is required (UC-127; trial eligibility is freed by the purge, UC-132). The same refusal applies to unsuspend, to setting or clearing `exempt` (UC-137 A4) and to creating a payment link. (The purge shipped in M27.)
   - **A2: Payment not completed** → the tenant remains suspended.
   - **A3: Provider charge creation fails** → error with retry (`BILLING_PROVIDER_UNAVAILABLE`).
   - **A4: The provider refuses to cancel the old open charge because it was just paid** → that charge is the payment and reactivates the subscription; the recovery charge is cancelled (UC-114 step 4, UC-115 A3).
   - **A5: Annual subscription** *(slice H)* → the recovery charge is always one month at the monthly price and the subscription returns to `MONTHLY` (UC-144).
   - **A6: Billing address still missing** → `BILLING_ADDRESS_REQUIRED` (reused: a recovery charge needs the address like any charge, UC-118 A6); nothing is issued until it is saved.
   - **A7: The cancel date has passed but the status sweep has not suspended the subscription yet** *(decided 2026-12-01)* → the paid period is over, so the cancel can no longer be undone: `409 BILLING_REACTIVATE_NOT_ALLOWED`, nothing changes. Once the sweep suspends it (`CANCELED`), "Reativar assinatura" takes the recovery path and the manager pays one month. This keeps an undo from granting the grace period for free (the boundary is the sweep's own, `cancelAt` reached).
- **Postconditions:** By path: undoing a scheduled cancel leaves the subscription as it was, with `cancelAt` cleared; a suspended tenant stays `SUSPENDED` with one open `RECOVERY` charge until it is paid, and becomes active when the payment is confirmed (UC-114). A trial that never paid and was suspended before its end (the manager canceled it) has its selection waiting for the trial's end (its items start at `trial_ends_at`): paying the recovery charge opens those items at the payment moment and forfeits the unused trial days, so the account is `ACTIVE` with the features it chose (decided at M26-S35 review).
- **Events Triggered:** By path: undoing a scheduled cancel raises none; the recovery path raises `ChargeIssued` when the charge is issued, and `ChargePaid` and `SubscriptionReactivated` when it is paid.

---

### **UC-135: Manager Enables or Disables Automatic Charging (Pix Automático)** — *deferred release gate*

- **Actor:** Staff (`MANAGER`)
- **Preconditions:** BRL tenant on Asaas; Ikaro's Asaas account is a legal entity (PJ) with a CNPJ active for 6+ months; the Pix Automático flow is verified end to end in the sandbox and in production (launch gate G6: `docs/ASAAS_PROVIDER.md`). Until that gate passes the tab stays "Em breve" and the endpoints are not released. Card auto-billing through the provider's *API tokenization* is never offered (it passes card data through Ikaro's server); the hosted recurring-card checkout is the separate optional slice F2 (UC-143).
- **Trigger:** The manager clicks "Ativar cobrança automática" / "Desativar".
- **Main Flow:** `POST /v1/billing/auto-billing { mode: "PIX_AUTOMATICO" }` asks the provider port for a hosted authorization URL (the first payment's QR code carries the authorization, approved in the bank app); the manager completes it on the provider's page; the webhook marks automatic charging active once the bank confirms and the page shows "Pix Automático ativo". Ikaro keeps creating each charge itself (the provider-side creation mode stays manual; it is a provider parameter, not a stored field) referencing the authorization. `DELETE /v1/billing/auto-billing` asks the provider to revoke it. The hosted payment link keeps working in every case.
- **Alternative Flows:**
   - **A1: Authorization not completed** → status "pendente" with a way to restart.
   - **A2: Provider error** → message, retry.
   - **A3: Authorization later revoked at the bank** → the webhook sets it inactive; the Automática tab shows "A autorização foi revogada no seu banco; o link de pagamento mensal continua valendo" with "Ativar de novo"; the next charge falls back to the hosted payment link.
   - **A4: USD tenant** → the option and the tab are hidden until a Stripe adapter exists.
- **Postconditions:** Subsequent charges are collected automatically.
- **Events Triggered:** None. *(Built as a later slice, after the Pix Automático gate.)*

---

### **UC-136: Manager Changes the Plan (Self-Service)**

> **Built:** the plan reads and preview (`GET /v1/billing/plan`, `POST /v1/billing/plan/preview`, M26-S17) and the plan save and trial confirm (`PUT /v1/billing/plan`, `POST /v1/billing/plan/confirm`, M26-S19b) are live, and the Plano tab UI is built (M26-S30; it confirms the trial plan through the same `PUT`, never `POST …/confirm`). See the index row.

- **Actor:** Staff (`MANAGER`)
- **Preconditions:** Subscription not `PAST_DUE`, not `exempt`, not cancelling, and not suspended by the operator (`OPERATOR`). A subscription `SUSPENDED` for `NON_PAYMENT`, `PAYMENT_REVERSED` or `CANCELED` **can choose its plan before paying** (A14).
- **Trigger:** The manager opens the "Plano" tab on the billing page.
- **Main Flow:**
   1. The tab lists every feature with its price for the tenant's country, a toggle, the chatbot tier choice (Básico / Plus), dependency hints and a live total. `GET /v1/billing/plan`.
   2. The manager changes the **next-period** selection; the page previews each change ("entra em 10/11" / "sai em 10/11") and that period's new total. `POST /v1/billing/plan/preview`.
   3. The manager saves — one primary action; during the trial the same action is labelled **Confirmar plano** and also sets `plan_confirmed_at`; the untouched default is confirmed by the same action, with the same `PUT` (the page never calls `POST /v1/billing/plan/confirm`, which stays available as an API). The system validates the proposed final dependency graph, schedules the item / tier changes at the next paid service-period start and, if the next invoice is already issued and unpaid, cancels and re-issues it after commit (UC-113). A paid invoice is never changed. `PUT /v1/billing/plan`.
   A newly selected feature starts only at the next paid period, up to about a month later; the locked-feature screens (UC-125) and this tab say so ("começa em dd/mm") and never imply instant access.
- **Alternative Flows:**
   - **A1: Dependency unmet or dependents active** (Loyalty without Booking; removing Booking while Loyalty is active) → the whole selection is rejected with the specific message (`BILLING_FEATURE_DEPENDENCY_UNMET` / `BILLING_FEATURE_HAS_DEPENDENTS`); nothing is saved.
   - **A2: `PAST_DUE`, or `SUSPENDED` by the operator (`OPERATOR`)** → the tab is read-only until a settled payment (`PAST_DUE`) or until the operator lifts the suspension (UC-111, UC-134); no unpaid plan change is queued, and a plan chosen under an operator suspension could never be paid for (a save attempted anyway is rejected with `BILLING_PLAN_CHANGE_NOT_ALLOWED`). A payment-based suspension is **not** read-only: see A14.
   - **A3: Trial** → all features remain active through the trial; the selection only determines the first paid period.
   - **A4: Cancellation scheduled (`cancelAt` set)** → the tab is read-only ("reative a assinatura para alterar o plano"); a save attempted anyway is rejected with `BILLING_PLAN_CHANGE_NOT_ALLOWED`.
   - **A5: Empty selection** → rejected (`BILLING_PLAN_EMPTY`; at least one feature).
   - **A6: No list price for the country / tier** → the feature is shown as unavailable; a save that still selects it is rejected with `BILLING_NO_PRICE_FOR_COUNTRY`, and so is a preview of a selection that contains an unavailable tier (`POST /v1/billing/plan/preview` answers `422 BILLING_NO_PRICE_FOR_COUNTRY`).
   - **A7: Next invoice already paid** → the change applies from the following renewal; the page says so.
   - **A8: Provider re-issue fails** → the scheduled selection is saved and the provider-creation retry handles the replacement invoice (UC-113); an alert fires on repeated failure.
   - **A9: Save error** → message, selection kept.
   - **A10: Address missing** → `BILLING_ADDRESS_REQUIRED` until the full address is saved (UC-118 A6). `POST /v1/billing/plan/confirm` is refused the same way: confirming is the same action as saving during the trial, and it would otherwise leave the first invoice silently held (decided 2026-11-28).
   - **A11: Removing `BOOKING`** (which includes recurring reservations and availability alerts) while any `PENDING` / `INFO_REQUESTED` / `APPROVED` booking or `PENDING_APPROVAL` / `ACTIVE` recurring schedule extends on or after the effective date → rejected with `BILLING_FEATURE_IN_USE`; the page names what blocks it. An availability alert never blocks (it holds no capacity and only the customer can cancel it; after the feature ends it goes dormant). After a valid save a `bookableUntil` cap applies (built, M26-S18b) to every route that creates or moves a commitment, for every actor: a booking or reschedule whose **end** is after the local midnight that starts the effective date is refused with `422 BOOKING_TOO_FAR_AHEAD`; a recurring request is refused whole when its term reaches the date (customer, staff on a customer's behalf and a renewal; the recurring approve is not capped); an availability alert is refused when its last matchable date reaches it; approve with a new time, the staff reschedule and the worklist's RESCHEDULE are capped too. The save and a concurrent booking cannot interleave (a shared / exclusive advisory lock, `docs/LOCK_CATALOG.md` B-U1) (`docs/discovery/tenant-billing/tenant-billing.md` lists, in its feature-dependency rules, the new Booking queries and consumers; the cap is described in `docs/BUSINESS_LOGIC_REFERENCE.md` § Booking — Booking Window). The M24 class-session bookings, enrolments and waitlists must be counted by this guard once they ship.
   - **A12: The provider refuses to cancel the old invoice because it was just paid** → the change waits for the following renewal and the page says so. The paid period keeps the plan it was paid for. This is applied where every payment is applied (UC-114 step 4), so a webhook, a cancel retry or reconcile that brings the same payment later gives the same result (M26-S19a, decided 2026-11-28).
   - **A13: Already confirmed** → `POST /v1/billing/plan/confirm` on a confirmed trial returns `409 BILLING_PLAN_ALREADY_CONFIRMED`; on a subscription that is not `TRIALING` it returns `409 BILLING_PLAN_CHANGE_NOT_ALLOWED`.
   - **A14: `SUSPENDED` for `NON_PAYMENT`, `PAYMENT_REVERSED` or `CANCELED` — choose the plan before paying** *(decided 2026-11-16)* → the tab is editable. Nothing is entitled while suspended, so the saved selection is **not** scheduled for a later period: it **replaces the plan outright and is exactly what the reactivation grants**, from the payment moment (the period starts at the payment, UC-134), with no proration and no months owed for the suspended gap. The preview shows the new monthly total and "vale a partir do pagamento", never a date. The recovery charge always covers one month of the **saved** selection: for `NON_PAYMENT` / `PAYMENT_REVERSED` the open `RECOVERY` charge is cancelled (locally and at the provider) and re-issued at the new amount after commit, by the same cancel-and-re-issue mechanism as step 3 (UC-113; a provider failure keeps the selection and the creation retry fixes it, A8), so a manager who downgrades pays the smaller recovery charge; for `CANCELED` no charge is open, and "Reativar assinatura" (UC-134) issues the recovery charge from the saved selection. The validation is the main flow's (dependency graph, A5, A6, A10, the `BOOKING` removal guard of A11, whose commitment window starts at the save moment). **A recovery charge that was just paid** (the provider refuses the cancel with the typed `ChargeAlreadyPaidError`, or a payment lands on the cancelled charge later, UC-114 step 4) **is the payment**: the subscription reactivates on the plan that charge was issued for, and the saved selection becomes an ordinary next-period change (the A12 rule), which the response says; the same holds when the payment is applied by the webhook, the cancel retry or reconcile instead of by the save (UC-114 step 4). The web keeps the tab read-only while it shows "Aguardando a confirmação do pagamento" so a payment already in progress is not replaced. `PlanChanged` is published with `effectiveFrom = null` (it takes effect at the reactivation payment).
- **Postconditions:** Current entitlements are unchanged; the validated selection applies at the next paid service-period start.
- **Events Triggered:** `PlanChanged` (emailed to the billing email); a re-issued charge raises `ChargeIssued`

---

> **Ordering note:** UC-143–UC-145 (slices F2 and H) sit here, next to UC-135 and UC-136 whose plan and auto-billing flows they extend, ahead of UC-137; the numbering is chronological, the placement is by topic. The Use Case Index below follows the same placement, so UC-143–UC-145 are listed before UC-137 there too rather than in strict numeric order.

### **UC-143: Manager Enables Automatic Card Collection (Provider-Hosted Recurring Checkout)** — *slice F2, gated*

- **Actor:** Staff (`MANAGER`)
- **Preconditions:** BRL tenant on Asaas; the F2 launch gates (G10–G13 in `docs/ASAAS_PROVIDER.md`) are verified in production (account enablement, behaviour on the due date and after refused attempts, a first charge beyond 40 days, a yearly cycle); the sandbox run already showed that the card is typed only on Asaas's page. Until then the UI and endpoints are not released.
- **Trigger:** The manager clicks "Pagar automaticamente no cartão".
- **Main Flow:** `POST /v1/billing/auto-billing { mode: "CARD_RECURRING" }` asks the provider port to create a hosted recurring checkout whose first due date is the next unissued `next_due_date` and whose value is the current plan total; the manager enters the card on the provider's page; the `CHECKOUT_PAID` / subscription-created webhooks mark automatic collection active (the sandbox run did not observe those two events delivered, gate G11 in `docs/ASAAS_PROVIDER.md`; it did observe the first provider-generated charge arriving as `PAYMENT_CREATED` with a `subscription` field as soon as its due date was inside the 40-day window). From then on the provider generates each period charge; Billing mirrors it from the webhook as a `PERIOD` charge with `origin = PROVIDER_SUBSCRIPTION` (lines from the current items) and does not issue its own; plan and price changes `PUT` the provider subscription value at the period boundary, with `updatePendingPayments: true` when a charge is already pending (without it the pending charge keeps the old value, `docs/ASAAS_PROVIDER.md` § 2.1). A refused charge follows the normal ladder (reminders, `PAST_DUE`, 14 days) and the hosted link remains available.
- **Alternative Flows:**
   - **A1: Checkout abandoned or expired** → the status stays manual; restart offered.
   - **A2: Card replaced or expired** → provider webhook; the manager is emailed and falls back to the hosted link.
   - **A3: Disable** (`DELETE /v1/billing/auto-billing`) → the provider subscription is cancelled (pending charges removed); Ikaro resumes issuing its own charges from the next unissued period, without duplicates.
   - **A4: Gate fails** → the slice is dropped; the baseline is unaffected.
   - **A5: Both an Ikaro-issued and a provider-generated charge exist for one period** → the provider one wins if paid; the other is cancelled; a double payment is refunded in the provider console.
- **Postconditions:** Monthly payment needs no manager action while the card works.
- **Events Triggered:** `ChargeIssued` (mirrored), `ChargePaid`

---

### **UC-144: Manager Chooses or Switches the Billing Cycle (Monthly / Annual)** — *slice H*

- **Actor:** Staff (`MANAGER`)
- **Preconditions:** Slice H released; subscription `TRIALING` or `ACTIVE` (not `PAST_DUE` / `SUSPENDED`: a suspended subscription's selection is always monthly, because reactivation returns it to `MONTHLY`, UC-134 A5; UC-136 A14) and not cancelling.
- **Trigger:** The manager toggles **Mensal | Anual** on the Plano tab, or does so while confirming the first plan during the trial.
- **Main Flow:** The tab re-quotes every feature and the total in the chosen cycle (annual amounts with "equivale a R$ X/mês"); the cycle belongs to the whole subscription, never to a feature. Saving schedules `next_cycle` for the next paid period start and shows the date ("A troca de ciclo vale a partir de dd/mm"); the next unpaid invoice, if already issued, is cancelled and re-issued in the new cycle (an annual invoice is issued 30 days before the period start). A trial confirms its first plan and cycle together (UC-136). `PUT /v1/billing/plan` and `POST /v1/billing/plan/preview` accept an optional `cycle`.
- **Alternative Flows:**
   - **A1: Next invoice already paid** → the switch waits for the following renewal.
   - **A2: No annual price for a selected feature / tier / country** → the annual option is hidden (`BILLING_CYCLE_NOT_AVAILABLE`; no mixed cycles).
   - **A3: Annual → monthly** → applies at the end of the paid year; nothing is refunded.
   - **A4: Price change on an annual price** → announced with at least 60 days' notice (UC-112).
- **Postconditions:** `next_cycle` / `next_cycle_from` scheduled; entitlements unchanged until then.
- **Events Triggered:** `PlanChanged` (carries the cycle); a re-issued charge raises `ChargeIssued`

---

### **UC-145: Annual Subscriber Adds a Feature Mid-Year (Co-terminus Add-on)** — *slice H*

- **Actor:** Staff (`MANAGER`)
- **Preconditions:** `ACTIVE` annual subscription, dependencies satisfied, no pending cycle switch.
- **Trigger:** The manager adds a feature on the Plano tab of an annual subscription.
- **Main Flow:** The page shows "Você paga só os meses restantes": the remaining whole months × the feature's monthly price, never more than its annual price. On confirm, `POST /v1/billing/plan/addon { featureKey, tier }` creates an `ADDON` charge (due on issue) and returns `201 { chargeId, amountMinor, months }`; the web then calls `payment-link` (UC-119). When it is paid (UC-114) the item starts at the payment and joins the annual selection from the next renewal. Entitlement before payment is unchanged.
- **Alternative Flows:**
   - **A1: Payment never completes** → the charge expires, no item is added.
   - **A2: The feature is removed later** → effective at the renewal, nothing refunded.
   - **A3: Monthly subscription** → not applicable (`409 BILLING_ADDON_NOT_ALLOWED`); monthly additions start next period (UC-136).
- **Postconditions:** Feature active now; it renews with the plan.
- **Events Triggered:** `ChargeIssued`, `ChargePaid`, `PlanChanged`

---

### **UC-137: Operator Sets or Clears a Tenant's `exempt` Flag**

- **Actor:** Operator
- **Alternative entry — the owner's dashboard (M26-S42):** the manager of the platform owner's own tenant does this from the "Somente Ikaro" section of the dashboard (`/dashboard/platform/accounts`), through the BFF routes of `docs/API_CONTRACTS.md` § Billing — Owner Operator API. The audit row records the signed-in manager's staff id (`RequestContext.actorId`), not a typed name. The rules, the typed errors and the audit are the ones of this use case.
- **Endpoint:** `PUT /internal/tenants/{tenantId}/billing/exempt` with `{ exempt, operator, reason }` (`InternalApiGuard` + `PlatformAdminGuard`; `scripts/billing-operator.sh exempt <tenantId> --set|--clear --reason "<why>" --operator "<your name>"`); or provisioning from an `exempt` operator registration (`POST /internal/billing/registrations` with `exempt: true`, `scripts/provision-tenant.sh --exempt`)
- **Preconditions:** The subscription exists (or the tenant is being provisioned from an `exempt` registration).
- **Trigger:** The operator marks a tenant as free (partner, internal, test-that-must-never-be-charged) or puts it back on the paid ladder.
- **Main Flow:**
   1. **Set:** the subscription becomes `ACTIVE`, `exempt = true`, every feature entitled with open-ended items (items that have already started are end-dated at the moment of the change; items that have not started yet, such as a trial's default paid items `[trial_ends_at, ∞)`, are replaced outright because an end date before their start would be an empty range; either way the exclusion constraint never sees an overlap); any open charge is cancelled locally and at the provider (a payment already in flight that the provider reports instead is recorded as paid, its `ChargePaid` flagged `exempt` so no receipt goes out, and it is refunded in the provider console); billing emails stop; the tenant is excluded from charge issuing, the sweep and purge.
   2. **Clear:** the subscription becomes `TRIALING` with a fresh 14-day window and `plan_confirmed_at = NULL`; the open-ended exempt items are **replaced** by the default paid items `[trial_ends_at, ∞)` in the same transaction (the exclusion constraint forbids overlap), so the manager picks and confirms the first paid selection; nothing is charged before the trial ends.
   3. The access cache is invalidated after commit and an `operator_audit` row (`SET_EXEMPT`; `actor` is the `operator` name from the request, plus the reason) is written.
- **Alternative Flows:**
   - **A1: Tenant is Ikaro's own** (`PLATFORM_OWNER_TENANT_SLUG`) → clearing is rejected (`403 BILLING_EXEMPT_PROTECTED`).
   - **A2: Already in the requested state** → no-op, no audit row.
   - **A3: Tenant `SUSPENDED`** → setting `exempt` reactivates it without payment (the only operator route back to access, and only by making the tenant free); `SubscriptionReactivated` is raised.
   - **A4: A purge has been requested** (M27-S12, UC-134 A1) → set and clear are both refused under B-R1 before anything is written: `409 BILLING_PURGE_IN_PROGRESS` while the job is in flight or `FAILED`, `409 BILLING_REACTIVATE_NOT_ALLOWED` once it is `COMPLETED`. No audit row is written, so no free-text `SET_EXEMPT` payload can land after the BILLING purge step has blanked the audit payloads.
- **Postconditions:** The tenant is free (or back on the paid ladder), audited. `exempt` is a flag, not a price of zero.
- **Events Triggered:** `SubscriptionReactivated` (A3 only)

---

### **UC-138: Developer or Operator Simulates Billing in Non-Production**

- **Actor:** Developer / operator (never a tenant user)
- **Endpoints:** `POST /internal/dev/clock/advance`, `POST /internal/dev/clock/reset`, `GET /internal/dev/clock` (returns `{ offsetMs, instanceId }`, so a response from a second instance is visible), `POST /internal/dev/billing/provider/simulate` *(built in M26-S13)*, `POST /internal/dev/billing/tenants/{tenantId}/evict-access` (`InternalApiGuard` + `PlatformAdminGuard`, registered only when `APP_ENV` is `local` or `staging`). There is no backend `seed` endpoint. The clock routes carry both guards (`PlatformAdminGuard` lives in `src/shared/guards/` since M25-S15a), so a caller sends `X-Internal-Key` and `X-Platform-Admin-Key`. The advanceable clock's offset lives in the process, so while it is in use the staging backend is held to one instance (`docs/RUNBOOKS.md` § Billing)
- **Preconditions:** `APP_ENV` is `local` or `staging`; for provider events, the target subscription uses a `*_FAKE` merchant profile key (staging subscriptions on sandbox keys receive their events from the real sandbox).
- **Trigger:** A call to one of the dev endpoints or their scripts.
- **Main Flow:**
   1. **Advance time:** the injectable `IClock` (`src/shared/ports/clock.port.ts`; moved only through `IDevClockControl`, M25-S12) moves forward; the next run of the sweep, issuing and purge jobs evaluates trial end, due dates, grace and purge age against it.
   2. **Simulate a provider event:** the `FakeBillingProvider` builds the webhook for the chosen event (Asaas-shaped for the BR fake, carrying the provider's `asaas-access-token` header, and Stripe-shaped, from its own emitter, for the USD fake; the token check is the BFF's and `parseWebhook` only normalises) (using the verified per-method event sequences: Pix `RECEIVED` only; boleto `CONFIRMED` → `RECEIVED`; card `CONFIRMED`, `RECEIVED` later), optionally duplicated, delayed or out of order, or fails the next provider call (5xx, expired link; the Asaas-era "invalid location" case does not exist for USD, which has no tax validation in M28), and hands it in-process to the same processor the webhook route runs (UC-114), with no HTTP hop; no test-only path exists in the use cases.
   3. **Reach a billing state (no seed endpoint):** a state (`TRIALING`, `ACTIVE`, `ACTIVE` with a scheduled cancel, `PAST_DUE`, `SUSPENDED` for `NON_PAYMENT` and `CANCELED`, `exempt`, a US tenant with and without address) is reached by combining the primitives above: provision a tenant through the normal routes, advance the clock, publish the cron triggers (`POST /cron/billing-…`) and `simulate` the provider event. The recipes are written once, in the E2E helper `billing-seed.ts` (M26-S35), and for humans in `docs/RUNBOOKS.md` § Billing. A recipe that needs time uses the process-global dev clock, so it runs on a quiet stack (in the E2E, one worker through the `clockTest` fixture, which resets the clock before and after each test; one instance on staging). *Split across M26 and M28: the cancel states are reached since M26-S20 through the normal cancel and reactivate routes (UC-133 / UC-134), and the US tenants arrive with M28. Staging resolves `BRL_FAKE` for a new BR subscription until the Asaas adapter (M26-S37), so every state is reachable there with `simulate`; a sandbox-keyed subscription reaches `ACTIVE` or `PAST_DUE` after a paid charge only through the provider's own sandbox.*
- **Alternative Flows:**
   - **A1: `APP_ENV` is neither `local` nor `staging`** (production included) → the routes do not exist (404); the merchant-profile-key rule (a live key outside production and a fake or sandbox key in production are rejected when the key is looked up in `BillingProviderRegistry.resolve()`, never at startup; the startup test checks only `NODE_ENV` against `APP_ENV`) is in `docs/ENGINEERING_RULES_INFRA.md` § Billing configuration (partly built).
   - **A2: The subscription uses a sandbox or live key** → `simulate` is refused; staging sandboxes are driven through the provider's own sandbox actions.
   - **A3: Missing or wrong operator keys** → `401`, like every operator route.
- **Postconditions:** Billing state changed exactly as the real event would have changed it; nothing was charged and no real communication was sent (Mailhog locally).
- **Events Triggered:** Whatever the simulated flow triggers (`ChargePaid`, `SubscriptionPastDue`, …).

---

### **UC-139: System Sends Dunning Reminders**

- **Actor:** System (daily trigger `cron-billing-reminders`; `POST /cron/billing-reminders` is the manual path)
- **Preconditions:** The subscription is not `exempt`; the tenant has a billing email or managers.
- **Trigger:** The daily trigger.
- **Main Flow:** For each subscription the job publishes `BillingReminderDue` once per milestone, deduplicated by `(subscription, kind, daysOffset, chargeId)`: `PLAN_CONFIRMATION` at 10, 7 and 4 days before trial end while `plan_confirmed_at` is NULL (the last one says the default plan will be invoiced in one day); `TRIAL_ENDING` at 7 and 3 days before trial end and on the last day (with the payment link when the first invoice exists); `CHARGE_DUE_SOON` 3 days before a charge's due date (not for the first trial charge, which `TRIAL_ENDING` covers, and not for `RECOVERY` charges); `CHARGE_OVERDUE` at 1, 3, 7 and 12 days after the due date of a `PAST_DUE` subscription (the last one warns that the subscription may be suspended; the date itself is in the `SubscriptionPastDue` email, M26-S11's tolerant copy); `RECOVERY_CHARGE_OPEN` for a `SUSPENDED` subscription (reasons `NON_PAYMENT` and `PAYMENT_REVERSED`) whose `RECOVERY` charge is still open: 3 days after it is issued, and 1 and 7 days after its due date once `OVERDUE`. Milestones match the exact day offset: a cron day that does not run loses that milestone (accepted). What `daysOffset` counts for each kind, and which fields each reminder carries, is the table in `docs/DOMAIN_EVENTS.md` § BillingReminderDue. Ikaro sends every reminder itself, because the provider's own customer notifications are switched off (Asaas customers are created with `notificationDisabled = true`; Stripe customer emails are off). Billing templates are exempt from the suspension gate. While the suspension freeze is active (UC-140) the 12-day `CHARGE_OVERDUE` reminder is not published, because it states a suspension date the freeze may postpone. For an annual subscription the same kinds apply with the annual issue lead *(slice H)*.
- **Alternative Flows:**
   - **A1: The charge was paid (or the tenant became `exempt`) before publishing** → Billing re-checks "charge still open" and "not exempt" immediately before writing the outbox row and publishes nothing. Pub/Sub is at-least-once with no delivery guarantee and Notification has no read port into Billing, so a small stale window remains and the email copy is tolerant ("Se você já pagou, desconsidere este aviso").
   - **A2: No recipient** → logged; the dashboard banner remains.
- **Postconditions:** The manager received repeated, dated warnings before any suspension; no human sends reminders.
- **Events Triggered:** `BillingReminderDue`

---

### **UC-140: System Heals Itself (Provisioning Repair, Provider Health, Suspension Freeze)**

- **Actor:** System (hourly trigger `cron-billing-self-heal`; `POST /cron/billing-self-heal` is the manual path)
- **Preconditions:** None.
- **Trigger:** The hourly trigger.
- **Main Flow:**
   1. **Provisioning repair:** tenants older than `PROVISIONING_GRACE_MINUTES` with no subscription get their trial created through the UC-110 use case (idempotent), reading `country_code`, `timezone`, `slug` and `created_at` through the narrow read-only tenant-info port. The repaired trial has no registration, so it is a default trial: no tax id and not exempt (the exempt intent lives on the registration, which the repair cannot locate from the tenant alone); a tenant that was meant to be exempt is fixed with UC-137.
   1b. **Stale registrations:** a `signup_registrations` row still `RESERVED` for more than one hour (an abandoned signup or a failed operator provisioning) is released; a younger row and a `COMPLETED` one are not touched. This is the one-hour sweep that UC-024 and UC-127 name as the backstop.
   1c. **Ambiguous provider creations (TD64):** a charge that was cancelled while its provider creation call was in flight, whose creation never completed (`CANCELED`, creation still `PENDING`, no provider id, a recorded attempt older than the creation lease), may have a payable invoice at the provider that nothing knows about. The step looks it up there by our charge id (the provider charge's `externalReference`; it never calls `createCharge` again): every payable match but the one kept is cancelled, the kept one is stored on the charge (a paid match when the provider reports one, because the payment webhook finds the charge by that id; otherwise the first payable) and the existing provider-cancel path clears its flag when it is still payable, and a match the provider reports as paid is never cancelled: it is a payment the webhook settles. When the provider holds nothing, the charge is marked `provider_creation_status = FAILED` once its attempt is older than the lease plus 5 minutes (a younger one is looked up again next hour). A replacement charge for the same period waits for this resolution (UC-136 main flow 3) for at most 24 hours from the attempt; past that it proceeds and `billing_ambiguous_creation_unresolved` is logged at `error`.
   2. **Provider health:** check each provider's webhook state through its API; a paused or disabled webhook raises the billing alert and is re-enabled once through the API (`PUT interrupted: false`); the alert is closed only after a webhook delivery succeeds after the call, never because the flag was cleared (`docs/ASAAS_PROVIDER.md` § 4). Record the result in `billing.provider_health`.
   3. **Suspension freeze:** if reconcile has not succeeded for 24 hours, or the provider is unreachable, `freeze_active` is set and the status sweep (UC-115) applies no `NON_PAYMENT` suspension (a scheduled cancel, `cancelAt`, is unaffected) and the dunning job (UC-139) sends no day-12 suspension-date reminder; it clears itself after the next successful reconcile. Tenants are never locked out because Ikaro or the provider was down, so no operator grace is needed.
- **Alternative Flows:**
   - **A1: Repair fails repeatedly** → an alert fires after N attempts.
   - **A1b: The provider lookup or a duplicate's cancel fails (step 1c)** → nothing is stored and the charge stays selected for the next hourly run.
   - **A2: The re-enable call fails, or no delivery succeeds after it** (a wrong token keeps answering `401`, so the queue pauses again) → the alert stays raised with the runbook; reconcile (UC-116) keeps the money correct meanwhile.
- **Postconditions:** The common failure modes resolve without an operator.
- **Events Triggered:** None (a repaired trial raises nothing new; `SubscriptionSuspended` is simply delayed during a freeze).

---

### **UC-141: Manager Discards a Never-Paid Tenant (Self-Service)** — *slice G (M27; backend and BFF route built in M27-S16b, the page in M27-S20, the end-to-end path proven in M27-S24)*

- **Actor:** Staff (`MANAGER`)
- **Preconditions:** The subscription has `has_ever_paid = false`, is not `exempt`, is `TRIALING` or `SUSPENDED` (`NON_PAYMENT` or `CANCELED`; not `OPERATOR`) and has no job in flight. `canDiscard` is true in the billing summary. The page is reachable while suspended, because the discard route is assigned the manager-billing suspension policy (`docs/API_CONTRACTS.md` § Billing — Manager API).
- **Trigger:** The manager opens "Descartar este teste" on the billing page (UC-117), or follows the link from the trial-not-available page (UC-127 A3) after signing in.
- **Main Flow:**
   1. A confirmation page lists exactly what is erased (hotsite, services, bookings, customers, staff, uploads), what is kept for tax reasons and that the data is erased automatically 24 hours after the discard. The manager types the tenant slug to confirm (`POST /v1/billing/discard`, `docs/API_CONTRACTS.md` § Billing — Manager API).
   2. Under B-R1 Billing re-checks eligibility and **suspends** the tenant with the suspension reason `SELF_DISCARD` (a `TRIALING` tenant becomes `SUSPENDED`; a never-paid tenant already suspended for `NON_PAYMENT` or `CANCELED` keeps its original `suspended_at` and only its reason changes). It creates no purge job here. The response is `200 { purgeAt }`, where `purgeAt = suspended_at + 24 h`. From the commit every login for the tenant is denied by the ordinary suspension. Open charges are cancelled at the provider by the PROVIDER step of the purge, never inside this transaction.
   3. The daily sweep (UC-132) selects a tenant suspended with `SELF_DISCARD` once `suspended_at` is 24 hours old and requests the purge, reason `SELF_SERVICE_DISCARD`, with no warning e-mail; the participant pipeline of UC-132 then runs. The BILLING step deletes the `signup_registrations` row (which frees the trial eligibility) and Platform deletes the tenant root and releases the slug last. The same 24-hour rule as UC-147 applies; no discard is exempt.
   4. The on-screen confirmation is the feedback. No suspension e-mail and no booking `TenantUnavailable` notice go out for this reason. A discard is undone, within the 24 hours, by the ordinary reactivation and payment (UC-134, a recovery charge); there is no separate undo. A second discard of the same tenant is idempotent (`200`, same `purgeAt`).
- **Alternative Flows:**
   - **A1: Any charge was ever paid, the tenant is `exempt` or the suspension is `OPERATOR`** → refused with `409 BILLING_DISCARD_NOT_ALLOWED`; a tenant that ever paid follows the 180-day path (UC-132) or cancels (UC-133).
   - **A2: A participant fails** → as in UC-132 A2: a transient error is retried by Pub/Sub redelivery; a permanent one marks the job `FAILED` and raises an alert, and the operator retries it (UC-149). The tenant stays denied.
   - **A3: The daily sweep has not run yet** → the tenant stays suspended (and denied) and is erased by the first run at least 24 hours after the discard.
   - **A4: The slug is typed wrongly** → the request is blocked on the client and re-checked by the server with `400 BILLING_SLUG_CONFIRMATION_MISMATCH`.
   - **A5: A job exists** → an already denied session gets `403 BILLING_TENANT_SUSPENDED`. A request that loses the B-R1 race to a competing job receives `409 BILLING_PURGE_IN_PROGRESS`.
- **Postconditions:** The tenant is suspended at once and erased about 24 hours later; only then are its slug and trial eligibility free, so a visitor who discards to start again (UC-127 A3) can sign up again about a day later.
- **Events Triggered:** `SubscriptionSuspended` (reason `SELF_DISCARD`) at the discard; `TenantPurgeRequested` (reason `SELF_SERVICE_DISCARD`) about 24 hours later, from the sweep.

---

### **UC-142: A Deactivated Tenant Stops Being Billed** — *dropped (2026-12-19)*

- **Dropped by the owner when M27-S16 was dropped.** The operator "Desativar" action, `TenantDeactivated`, the consumer that suspended the subscription `CANCELED` and the reactivation that re-activated the tenant are not built. The operator suspends a tenant instead (UC-111, reason `OPERATOR`), which stops its billing and starts the same clean-up clock of UC-132; UC-147 deletes it after 24 hours of suspension. The number stays reserved so existing references to UC-142 still resolve. `Tenant.deactivate()`, the `isActive` flag and `platform.tenants.is_active` were removed with it (M27-S03e): a Billing suspension is the only state that ends a tenant's access.

---

### **UC-147: Operator Deletes a Tenant** — *slice G (M27; backend built in M27-S17, the BFF route and the CLI verb in M27-S18, the screen in M27-S19)*

- **Actor:** Platform operator (the signed-in manager of Ikaro's own tenant, `ManagerRoleGuard` + `PlatformOwnerGuard`, as for UC-111)
- **Preconditions:** The target tenant is `SUSPENDED` (any reason) and **has been for at least 24 hours** (`suspended_at <= now - 24 h`, `PURGE_MIN_SUSPENSION_HOURS`, a code constant), is not Ikaro's own tenant (`PLATFORM_OWNER_TENANT_SLUG`), has `purge_requested_at` unset (no job in flight). The wait lets every write, signed upload and copy that began before the suspension finish, so no write lock is needed. An active, non-exempt paying tenant must be suspended first (UC-111) and an `exempt` tenant must have its exemption removed and be suspended (UC-137, UC-111); both then wait the 24 hours.
- **Trigger:** "Excluir" in the accounts list row (UC-111's page) opens a confirmation page, the same action-pane pattern as the suspend page.
- **Main Flow:**
   1. The page lists what is erased and what is kept (`docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md`), says the slug is released when the erasure completes and that the action cannot be undone. The operator types the tenant's slug and a reason (1–500 characters, with a hint not to enter customers' personal data).
   2. `POST /v1/billing/operator/accounts/{tenantId}/delete { reason, confirmSlug }` (`docs/API_CONTRACTS.md` § Billing — Owner Operator API). Under B-R1 Billing re-checks eligibility, creates the `TenantPurgeJob` with reason `OPERATOR_REQUEST`, sets `subscriptions.purge_requested_at`, writes the `operator_audit` row (`DELETE_TENANT`, actor = the signed-in manager's staff UUID, only a fixed reason code retained) and publishes `TenantPurgeRequested`. The answer is `202 { purgeJobId, status: 'REQUESTED' }`. From the commit the access decision denies the tenant by `purge_requested_at`: at once on the instance that ran the request, and on every other instance once its cached `SUSPENDED` answer expires (10 s, UC-120 A3). Nothing is in flight in that window, because the purge starts at least 24 hours after the suspension, and reactivation, unsuspend and the payment link read the subscription under B-R1 and refuse at once.
   3. The pipeline of UC-132 runs. The accounts list shows the row "Excluindo… n/9" with "Ver andamento", and UC-149 covers progress and retry.
- **Alternative Flows:**
   - **A1: The slug does not match** → blocked on the client and re-checked by the server with `400 BILLING_SLUG_CONFIRMATION_MISMATCH`.
   - **A2: Ikaro's own tenant** → `403 BILLING_PURGE_PROTECTED`.
   - **A3: A tenant that is not yet eligible** (active, `exempt`, a scheduled cancel only, or suspended for less than 24 hours) → `409 BILLING_PURGE_NOT_ALLOWED` ("suspend it first" or "available at <date>"). The accounts row shows the delete disabled with the date it becomes available.
   - **A4: A job is already in flight or `FAILED`** (including a manager who discarded the tenant a moment earlier, UC-141) → `409 BILLING_PURGE_IN_PROGRESS` (a `FAILED` job is retried through UC-149, not re-created).
   - **A5: Another writer won the race** → `409 BILLING_CONCURRENT_MODIFICATION` (reload and retry).
   - **A6: An `exempt` tenant** → refused as in A3 until its exemption is removed and it has been suspended for 24 hours.
   - **A7: The session's tenant is not the platform owner** → `404` (the section is not revealed).
   - **A8: A stale list** (the row offered the action but the state changed) → the page loads the account and shows the refusal instead of the form.
- **Postconditions:** The job is `REQUESTED`; the tenant is denied and can no longer be reactivated (UC-134 A1); the audit row exists.
- **Events Triggered:** `TenantPurgeRequested` (reason `OPERATOR_REQUEST`). Journey: `journeys/platform/accounts.md`. The only screen is the dashboard's; `scripts/billing-operator.sh delete` is the same use case through an internal key-guarded route (`docs/API_CONTRACTS.md` § Billing — Provider Webhooks and Internal API).

---

### **UC-148: Operator Deactivates a Tenant** — *dropped (2026-12-19)*

- **Dropped by the owner with M27-S16.** To take a tenant out of service the operator suspends it (UC-111) and, once it has been suspended for 24 hours, deletes it (UC-147). No deactivate route, CLI verb, screen, audit action or feature flag is built. The number stays reserved so existing references to UC-148 still resolve.

---

### **UC-149: Operator Sees Purge Progress and Retries a Failed or Stalled Purge** — *slice G (M27; the failure recording, the stall predicate and the retry use case with both backend routes are built, M27-S15; the BFF route and the CLI verb are built, M27-S18; the screens are built, M27-S19)*

- **Actor:** Platform operator (the signed-in manager of Ikaro's own tenant, `ManagerRoleGuard` + `PlatformOwnerGuard`, as for UC-111)
- **Preconditions:** A purge job exists for the tenant (any reason, UC-132, UC-141 or UC-147).
- **Trigger:** The operator opens the accounts page (`/dashboard/platform/accounts`, UC-111).
- **Main Flow:**
   1. The existing accounts read exposes steps, counts, optional failing participant and safe failure code, a `stalled` flag (no committed progress for an hour, computed from the job and its work rows) and provider warning (API Contracts, Owner Operator API). Hide completed tenants before general pagination. On the progress page use the exact tenant filter, require the expected job ID and show explicit COMPLETED, including after reload. Missing rows indicate unavailable data. Preserve outstanding provider warnings.
   2. For a `FAILED` or stalled job the operator clicks "Tentar novamente" (`POST /v1/billing/operator/accounts/:tenantId/purge/retry`). Under the job row lock Billing re-checks that predicate, moves a `FAILED` job back to `IN_PROGRESS` (a stalled one keeps its status, `REQUESTED` or `IN_PROGRESS`, and the save moves its `updated_at`, so the stall clears) and atomically audits with empty retry payload and enqueues the pending phase: `TenantPurgeRequested` while fewer than eight steps are recorded, `TenantPurgeRootRequested` when eight are. Participants skip what is complete.
- **Alternative Flows:**
   - **A1: The job is neither `FAILED` nor stalled** (including `COMPLETED`) → `409 BILLING_CONCURRENT_MODIFICATION`.
   - **A2: Two operators retry at once** → the job row lock makes the second a `409` (the first has already restarted progress), and the phase event is published once.
   - **A3: A tenant has several jobs over time** (none is created today: a purge request sets `purge_requested_at` for good, so a second one is refused) → the row shows the latest by `(requested_at, id)`.
- **Postconditions:** The job continues from where it stopped. CLI equivalent: `scripts/billing-operator.sh retry` (it requires `--reason`, which is not stored).
- **Events Triggered:** `TenantPurgeRequested` or `TenantPurgeRootRequested` (re-published).

---

### **UC-150: Operator Re-Purges a Tenant After a Database Restore** — *dropped (2026-12-19)*

- **Dropped by the owner at M27-S13b story-discovery.** Restoring the database and losing a purge is rare, harmless when it happens (the erased data is simply back) and fixed by hand, so no external evidence, no `repurge` route and no CLI verb are built. After a restore the operator finds the affected tenants in the `tenant_purge_completed` log line (Cloud Logging is outside the database), suspends each restored tenant, waits the 24 hours and runs the ordinary delete (UC-147). The number stays reserved so existing references to UC-150 still resolve.

---

## Use Case Index

| UC | Name | Actor | Domain Impact |
|----|------|-------|----------------|
| UC-001 | Guest requests booking | Guest | Creates PENDING (or `APPROVED` under auto-confirm) booking with 1..N lines + photos |
| UC-002 | Customer requests booking | Customer | Creates PENDING (or `APPROVED` under auto-confirm) booking (auth'd) with 1..N lines |
| UC-003 | Admin approves booking | STAFF \| MANAGER | PENDING\|INFO_REQUESTED → APPROVED; line list frozen |
| UC-004 | Admin rejects booking | STAFF \| MANAGER | PENDING \| INFO_REQUESTED → REJECTED |
| UC-005 | Admin requests info | STAFF \| MANAGER (main); CUSTOMER \| GUEST (A2) | PENDING → INFO_REQUESTED (main); INFO_REQUESTED → PENDING (A2) |
| UC-006 | Customer views bookings | Customer | Read operation |
| UC-007 | Customer cancels booking | Customer | APPROVED (with time window) \| PENDING \| INFO_REQUESTED → CANCELLED |
| UC-008 | Admin cancels / reschedules booking | Admin | APPROVED/PENDING/INFO_REQUESTED → CANCELLED (`BookingCancelled`); or an `APPROVED` booking's scheduledAt updated (`BookingRescheduled`) |
| UC-009 | Mark booking complete | Staff \| Manager | APPROVED → COMPLETED + photos + N LoyaltyEntry rows (one per line) |
| UC-010 | Manage schedule closures and openings | STAFF \| MANAGER | ScheduleClosure or ScheduleOpening created/removed |
| UC-010a | Create a schedule closure (full day or partial) | STAFF \| MANAGER | `ScheduleClosure` persisted (tenant-wide); no event |
| UC-010b | Remove a schedule closure | STAFF \| MANAGER (MANAGER only if resource-scoped) | `ScheduleClosure` deleted; no event |
| UC-010c | Open a normally-closed day (schedule opening) | STAFF \| MANAGER | `ScheduleOpening` persisted; no event |
| UC-010d | Remove a schedule opening | STAFF \| MANAGER (MANAGER only if resource-scoped) | `ScheduleOpening` deleted; no event |
| UC-011 | View calendar | Any | Read available slots filtered by basket's total duration |
| UC-012 | Create service | STAFF \| MANAGER | Service created with points value |
| UC-013 | Edit service (incl. A5 — publish the service's public page) | STAFF \| MANAGER | Service updated |
| UC-016 | View loyalty metrics | Customer (own) / Admin (`STAFF`\|`MANAGER`, any customer) | Read-only: `current_points` (O(1) balance), next expiry date/points, paginated earning entries + redemptions |
| UC-016b | Weekly loyalty expiry warning | System (cron) | Monday 06:00 UTC — emit `PointsExpiringSoon` per customer with expiring points; Notification context sends email |
| UC-146 | Admin manually redeems a customer's loyalty points *(API-only, no screen)* | STAFF \| MANAGER | `loyalty_balances.current_points` decremented and one `loyalty_redemptions` row inserted atomically; no event |
| UC-017 | View analytics | Admin | Future feature |
| UC-018 | Admin receives daily schedule | System & Manager | Scheduled reminder email at 6 AM |
| UC-019 | Customer reminder (day before) | System & Customer / Guest | Cron emits `BookingReminderDue`; Notification sends email at 6 AM |
| UC-020 | Customer reminder (day of) | System & Customer / Guest | Cron emits `BookingReminderDueToday`; Notification sends email at 6 AM |
| UC-021 | Customer login | Customer | OAuth, tenant-scoped (login-time multi-tenant selection descoped — see UC-021 note) |
| UC-022 | Staff login (single or multi-tenant) | Staff | OAuth, per-tenant from the OAuth state (`tenantSlug`); `/select-staff-tenant` is the post-login tenant switch |
| UC-023 | Customer switches tenant | Customer | Switch session to different tenant |
| UC-024 | Platform operator provisions new tenant (REST API) | Platform operator | `tenants` row + first MANAGER staff row; invite email sent |
| UC-025 | Admin first login (accepts invite) | Invited staff | `staff.google_oauth_id` set (row is already `is_active=true` from invite) |
| UC-026 | Admin edits tenant settings | MANAGER staff | `tenants.settings` JSONB updated |
| UC-027 | Admin manages hotsite content | MANAGER staff | `hotsite_configs` updated + published |
| UC-028 | Admin invites new staff member | MANAGER staff | `staff` row created (`is_active=true`, `google_oauth_id=null`); `StaffInvited` event |
| UC-029 | Admin deactivates staff member | MANAGER staff | `staff.is_active = false`; `StaffDeactivated` event |
| UC-030 | Admin edits staff member profile | MANAGER staff | `staff.name`/`staff.role` updated; no event |
| UC-031 | Admin reactivates staff member | MANAGER staff | `staff.is_active = true`; `deactivated_by` cleared; `StaffActivated` event |
| UC-033 | Guest asks chatbot a question | Guest | `chatbot_messages` rows persisted (USER+ASSISTANT); no booking/customer/staff record touched |
| UC-034 | Guest checks chatbot availability | Guest | Read-only: `{ available: boolean }` |
| UC-035 | System purges expired chatbot conversations | System (cron) | Daily — deletes `chatbot_messages`/`chatbot_sessions` rows past 180-day retention |
| UC-036 | System polls LLM provider balance | System (cron) | Every 15 min — upserts `chatbot_provider_balance` row |
| UC-037 | Manager configures the lead form module | MANAGER staff | `lead_form_configs` upserted |
| UC-038 | Visitor sees the lead form teaser | Guest \| Customer | Read-only render |
| UC-039 | Guest submits the lead form | Guest | `lead_form_submissions` row created (`customerId: null`); `LeadFormSubmissionReceived` |
| UC-040 | Logged-in customer submits the lead form | Customer | `lead_form_submissions` row created (`customerId` set); `LeadFormSubmissionReceived` |
| UC-041 | Staff/manager views leads submissions | STAFF \| MANAGER | Read-only |
| UC-042 | Manager configures the lead form settings | MANAGER staff | `settings.leadForm.{retentionMonths,maxSubmissionsPerDay,maxSubmissionsPerIpPerDay}` updated |
| UC-043 | System purges expired lead form submissions | System (cron) | Daily — deletes `lead_form_submissions` rows past retention |
| UC-010e | Manager creates a resource-scoped schedule closure | MANAGER | `ScheduleClosure` created with `resourceId` set |
| UC-010f | Manager creates a resource-scoped schedule opening | MANAGER | `ScheduleOpening` created with `resourceId` set |
| UC-044 | Manager views the resource list | MANAGER | Read operation |
| UC-045 | Manager creates a resource | MANAGER | `Resource` created |
| UC-046 | Manager edits a resource | MANAGER | Any of `name`, `type`, `refId`, `workingHours`, `turnoverMinutes`, `maxCapacity` updated |
| UC-047 | Manager deactivates a resource | MANAGER | `Resource.isActive = false`; resolution worklist for existing commitments |
| UC-048 | System cascades a staff deactivation to the wrapping STAFF resource | System | Consumes `StaffDeactivated`; `Resource.isActive = false` |
| UC-049 | Manager reactivates a resource | MANAGER | `Resource.isActive = true` |
| UC-050 | Staff/manager configures a service's resource requirement | STAFF \| MANAGER | `Service.resourceRequirements[0]` set |
| UC-051 | Staff/manager configures a bundled resource requirement | STAFF \| MANAGER | `Service.resourceRequirements` (≥2) set |
| UC-052 | Staff/manager configures service legs | STAFF \| MANAGER | `Service.legs` set; `resourceRequirements`/`bufferAfterMinutes` cleared |
| UC-053 | Staff/manager sets a service's buffer override | STAFF \| MANAGER | `Service.bufferAfterMinutes` updated |
| UC-054 | Staff/manager configures a service's booking-intake schema | STAFF \| MANAGER | New `service_booking_intake_schema` version created |
| UC-055 | Staff/manager configures an appointment service's booking policy | STAFF \| MANAGER | `Service` booking-policy fields updated |
| UC-056 | Staff/manager chooses a service's booking model at creation | STAFF \| MANAGER | `Service.bookingModel` set (immutable once bookings exist) |
| UC-057 | Manager views a bounded multi-resource column view | MANAGER | Read operation |
| UC-058 | System computes availability scoped to a resource or bundle | System | Read path — extends `AvailabilityService` |
| UC-059 | System applies resource turnover and leg transition gaps | System | Read path |
| UC-060 | System rejects overlapping bookings across a shared resource | System | DB-enforced via `booking.resource_occupancy`'s shared exclusion constraint |
| UC-061 | Customer books with a specific chosen staff member | Customer \| Guest | Booking with a resolved STAFF resource assignment |
| UC-062 | Customer books auto-assigned from a fungible resource pool | Customer \| Guest | Booking locks one pool resource, invisibly |
| UC-063 | Customer books a service with system-auto-assigned named staff | Customer \| Guest | Booking with a system-resolved STAFF assignment |
| UC-064 | Customer books a bundled-resource appointment | Customer \| Guest | Booking locks every bundle resource |
| UC-065 | Customer books a multi-leg appointment | Customer \| Guest | One `BookingLine` with a full leg-assignment snapshot |
| UC-066 | Customer views a specific staff member's own calendar | Customer \| Guest | Read operation |
| UC-067 | Customer books a variable-duration resource reservation | Customer \| Guest | Booking with customer-selected duration + per-increment quote |
| UC-068 | Customer submits versioned booking intake and attendees | Customer \| Guest | `bookings.intakeSchemaVersion`/`intakeAnswers` snapshotted |
| UC-069 | Customer reschedules an appointment or reservation | Customer, or STAFF \| MANAGER on the customer's behalf | `BookingRescheduled`; `booking_quote_revisions` row on a price change |
| UC-070 | Customer (or staff) manages a recurring private reservation schedule | Customer \| STAFF \| MANAGER | `RecurringBookingSchedule` created `ACTIVE` or `PENDING_APPROVAL` |
| UC-071 | Staff approves or rejects a recurring schedule request | STAFF \| MANAGER | `RecurringBookingSchedule.status` → `ACTIVE`\|`CANCELLED` |
| UC-072 | Authenticated customer creates an availability alert | Customer | `AvailabilityAlert` created |
| UC-073 | System identifies and queues a future commitment exception | System | `FutureCommitmentException` created |
| UC-074 | Staff or manager marks an appointment as no-show | STAFF \| MANAGER (correction: MANAGER only) | `Booking.status → NO_SHOW`; `BookingNoShow` event |
| UC-075 | System bootstraps a new tenant from a preset *(planned, not built)* | MANAGER | `TenantSchedulingBootstrapped`; initial Resource/Service graph |
| UC-076 | Customer manages an availability alert | Customer | `AvailabilityAlert` updated/cancelled |
| UC-077 | Manager resolves a future commitment exception | MANAGER | `FutureCommitmentException.status → RESOLVED`\|`DISMISSED` |
| UC-078 | Staff/manager configures a session service's guest access policy *(planned, not built)* | STAFF \| MANAGER | `Service.guestAccessEnabled`/`guestTrialPolicy` updated |
| UC-079 | Staff/manager creates a recurring class schedule template *(planned, not built)* | STAFF \| MANAGER | `ClassScheduleTemplate` created |
| UC-080 | Staff/manager edits or deactivates a template *(planned, not built)* | STAFF \| MANAGER | Template updated; future sessions only |
| UC-081 | System generates upcoming class sessions *(planned, not built)* | System | `ClassSession` rows materialized on rolling horizon |
| UC-082 | Staff/manager views a list of upcoming class sessions *(planned, not built)* | STAFF \| MANAGER | Read operation |
| UC-083 | Staff/manager overrides a single session's capacity or resources *(planned, not built)* | STAFF \| MANAGER | `ClassSession` instance override |
| UC-084 | Staff/manager cancels a class session with existing bookings *(planned, not built)* | STAFF \| MANAGER | `ClassSession.status → CANCELLED`; bookings cancelled |
| UC-085 | Customer browses upcoming sessions with remaining capacity *(planned, not built)* | Customer \| Guest | Read operation |
| UC-086 | Contract customer books into a session *(planned, not built)* | Customer | `ClassSessionBooking` created `CONFIRMED` |
| UC-087 | Authenticated customer without a contract books pay-per-class *(planned, not built)* | Customer | `ClassSessionBooking` created, no contract |
| UC-088 | Verified guest books multiple named units in one action *(planned, not built)* | Guest | One `ClassSessionBooking` consuming N units |
| UC-089 | Customer cancels a single class session booking *(planned, not built)* | Customer | `ClassSessionBooking.status → CANCELLED` |
| UC-090 | Authenticated customer joins a waitlist when a session is full *(planned, not built)* | Customer | `ClassSessionBooking(status=WAITLISTED)` |
| UC-091 | System auto-promotes the next waitlisted customer *(planned, not built)* | System | `ClassSessionBooking.status → PROMOTION_PENDING` |
| UC-092 | System auto-cancels unpromoted waitlist entries when a session ends *(planned, not built)* | System | Waitlisted bookings → `CANCELLED` |
| UC-093 | Customer enrolls in a recurring weekly session *(planned, not built)* | Customer | `RecurringEnrollment` created `ACTIVE` |
| UC-094 | Customer cancels a single occurrence of a recurring enrollment *(planned, not built)* | Customer | One occurrence's booking cancelled |
| UC-095 | Customer cancels an entire recurring enrollment *(planned, not built)* | Customer | `RecurringEnrollment.status → CANCELLED` |
| UC-096 | Staff/manager cancels template occurrences for a date range *(planned, not built)* | STAFF \| MANAGER | `ClassScheduleTemplateException` created; sessions cancelled |
| UC-097 | Guest verifies email before requesting a class seat *(planned, not built)* | Guest | `PENDING_EMAIL_VERIFICATION` → `CONFIRMED`\|`PENDING_APPROVAL` |
| UC-098 | Staff approves or rejects a verified guest class reservation *(planned, not built)* | STAFF \| MANAGER | `ClassSessionBooking.status → CONFIRMED`\|`CANCELLED` |
| UC-099 | Manager creates or cancels a customer class-access contract *(planned, not built)* | MANAGER | `ClassAccessContract` created/cancelled |
| UC-100 | System expires unresolved guest requests at session start *(planned, not built)* | System | `PENDING_APPROVAL` → `CANCELLED` |
| UC-101 | Staff closes a session with individual attendance *(planned, not built)* | STAFF \| MANAGER | `ClassSession.status → CLOSED`; attendee outcomes recorded |
| UC-102 | Customer reschedules a skipped fixed-class occurrence *(planned, not built)* | Customer | New one-off booking linked via `rescheduledFromId` |
| UC-103 | Staff/manager views enrollments for a class type *(planned, not built)* | STAFF \| MANAGER | Read operation |
| UC-104 | Staff manually creates an enrollment on a customer's behalf *(planned, not built)* | STAFF \| MANAGER | Same as UC-086/093, `createdByStaff = true` |
| UC-105 | Customer edits a group reservation's attendees *(planned, not built)* | Customer | Attendee removed; `quantity`/quote adjusted |
| UC-106 | System expires a waitlist offer *(planned, not built)* | System | `PROMOTION_PENDING` → `CANCELLED`; next entry promoted |
| UC-107 | Staff records a manually reported charge at session close-out *(planned, not built)* | STAFF \| MANAGER | `class_session_payments` row created |
| UC-108 | Staff creates a one-off booking on a customer's behalf | STAFF \| MANAGER | `Booking` created directly `APPROVED`, `type = CUSTOMER` or `GUEST` |
| UC-109 | Visitor opens a service page | GUEST \| CUSTOMER | Branded read-only page; booking starts with the service preselected |
| UC-110 | Billing starts a trial subscription when a tenant is provisioned *(built, M25-S09 / S11)* | System | `TRIALING` `Subscription` + default items + `BillingAccount` built from the registration named in `TenantProvisioned` (or `ACTIVE`/exempt when the registration says so) |
| UC-111 | Operator extends grace or suspends a tenant *(built, M25-S15b; dashboard screens M26-S42)* | Operator | `graceUntil` set, or `SUSPENDED` (`OPERATOR`) / `unsuspend`; audited |
| UC-112 | Operator maintains the list prices *(built, M26-S38: the three operator routes, the per-tenant announcement and its manager email; the dashboard screens, M26-S42)* | Operator | Dated `feature_price_versions` (exact or percentage adjustment); `SubscriptionPriceChangeAnnounced` per affected tenant |
| UC-113 | System issues the next charge *(built, M26-S05)* | System | `PERIOD` `Charge` + lines + provider payment link; `ChargeIssued` after `READY` |
| UC-114 | System handles a provider webhook *(built, M26-S04)* | Provider → System | Idempotent `provider_events` insert + charge/subscription transition in one transaction; exact `200` |
| UC-115 | System sweeps statuses *(built, M26-S06)* | System | `OVERDUE` / `PAST_DUE` / `SUSPENDED` / `ACTIVE` per the ladder; stale charge cancelled + recovery charge issued |
| UC-116 | System reconciles charges with the provider *(built, M26-S07)* | System | Drift corrected; `provider_health` updated; at-risk tenants hourly |
| UC-117 | Manager views the billing page *(read API built, M26-S14: `GET /v1/billing/summary` and `/charges`; the page shell, the Resumo and Cobranças tabs built, M26-S27; the Dados tab built, M26-S29; the Plano tab, M26-S30)* | Manager | Read-only: status, features, total, open charge, history; the only reachable page while suspended (identity is edited in the Dados tab, UC-118) |
| UC-118 | Manager updates the billing identity *(routes built, M26-S16; the tab built, M26-S29)* | Manager | Country-driven identity and address saved; synced to the provider customer at the next charge |
| UC-119 | Manager pays an open charge *(routes built, M26-S15; the "Pagar agora" action, the return and the wait for the confirmation built, M26-S28)* | Manager | Provider-hosted payment URL; on return an on-demand refresh; webhook confirms |
| UC-120 | System resolves a tenant's access, `TenantAccessPort` *(built, M25-S13)* | System | Explicit `tenantId`; cached, fails open on a lookup error; batch method for crons |
| UC-121 | Login routing by role when suspended *(built: access read M25-S13, route policies S16–S19, `operational` flags S26; the manager notice and the manager redirect built in M25-S29; the staff notice, the "Suspensa" list, the customer badge and the read-only detail built in M25-S31a)* | Manager / Staff / Customer | Login never blocked; manager → billing only, staff → notice, customer → "Empresa inativa" account |
| UC-122 | Hotsite is effectively unpublished when suspended *(built: effective-published manifest and hotsite revalidation M25-S25; the unavailable page M25-S30)* | Visitor | `isPublished && operational` everywhere; the same reason-neutral page as any unpublished hotsite |
| UC-123 | Suspended tenants send no notifications *(built, M25-S21a)* | System | The event-subscription gate (`skipWhenSuspended`, UC-125) stops the send handlers; Billing and notice handlers declare `false`, and `skipWhenPurging: true` drops them for a tenant with a purge requested (M27-S21) |
| UC-124 | Billing emails to the manager *(built, M26-S12)* | System | One handler per event; billing email else managers; exempt tenants skipped |
| UC-125 | Entitlement enforcement per feature and locked UI *(built: HTTP gate M25-S16, cron runner S22, event gate S21a; web enforcement built in M25-S29: the registry, locked nav items and locked pages; the manager's buy actions on the locked card, M26-S30)* | Any user / API caller | Declarative metadata, typed denial, locked dashboard items, preference preserved |
| UC-126 | Backfill existing tenants at the Billing release *(built, M25-S05)* | System | Every tenant without a subscription gets an `ACTIVE`, `exempt` one |
| UC-127 | Visitor signs up for a trial *(BFF and backend built in M26-S24 and M26-S25 (the resend of A10); the pages built in M26-S33)* | Guest | Turnstile, Google sign-in, business details and tax id; registration reserved under a lock; tenant provisioned; trial rule |
| UC-128 | Visitor reads public prices and checks a slug *(built: slug check in M26-S22, prices in M26-S23)* | Guest | `GET /v1/public/billing/prices`, `GET /v1/public/signup/slug-availability`; throttled |
| UC-129 | First-run onboarding after signup *(planned, optional: only if M24 UC-075 ships)* | Manager | Trial banner and "Confirmar plano" added to the onboarding checklist |
| UC-130 | Trial banner and first charge *(built: the first invoice from the confirmed plan, M26-S05 and M26-S19b, and the banner, M26-S32)* | Manager | `SubscriptionBanner` for the trial, past-due and missing-address states, dismissible until reload; first invoice from the confirmed plan |
| UC-131 | Manager configures the `TRIAL_SIGNUP_CTA` module *(contract built M26-S26; editor and component built M26-S34)* | Manager (Ikaro tenant) | 13th module type, platform-owner tenant only; always links to `/ikaro-trial` |
| UC-132 | System erases tenants left suspended too long *(built, M27, slice G; production job paused until M26-S39)* | System | 90/180-day clean-up: a seven-day warning, a durable `TenantPurgeJob` and `purge_requested_at`, eight contexts erase idempotently, then Platform removes the tenant root and the slug last |
| UC-133 | Manager cancels the subscription *(built: the route and the use case, M26-S20; the cancel page, M26-S31)* | Manager | `cancelAt` set (`ACTIVE`, paid trial) or immediate `SUSPENDED` (`PAST_DUE`, unpaid trial); `SubscriptionCancelled` |
| UC-134 | Manager reactivates a cancelled or suspended subscription *(built: the route and the use case, M26-S20; the "Reativar assinatura" action, M26-S31)* | Manager | `cancelAt` cleared, or stale charge cancelled and a one-month `RECOVERY` charge issued |
| UC-135 | Manager enables or disables automatic charging, Pix Automático *(planned, deferred release gate)* | Manager | Provider-hosted authorization; Ikaro keeps issuing each charge |
| UC-136 | Manager changes the plan *(plan reads and preview built, M26-S17: `GET /v1/billing/plan`, `POST /v1/billing/plan/preview`; save and trial confirm built, M26-S19b; the Plano tab UI built, M26-S30)* | Manager | Next-period selection validated and scheduled; trial "Confirmar plano"; unpaid invoice re-issued; a payment-suspended tenant chooses its plan before paying (the recovery charge is re-issued); `PlanChanged` |
| UC-143 | Manager enables automatic card collection *(planned, slice F2, gated)* | Manager | Provider-hosted recurring card checkout; provider generates each period charge |
| UC-144 | Manager chooses or switches the billing cycle *(planned, slice H)* | Manager | `next_cycle` scheduled; annual invoice issued 30 days before the period |
| UC-145 | Annual subscriber adds a feature mid-year *(planned, slice H)* | Manager | Co-terminus `ADDON` charge for the remaining whole months; item joins the annual plan at renewal |
| UC-137 | Operator sets or clears a tenant's `exempt` flag *(built, M25-S15b)* | Operator | Free access on/off; items replaced; audited |
| UC-138 | Developer or operator simulates billing in non-production *(partly built: dev clock routes and `scripts/billing-clock-advance.sh` M25-S12; provider simulate M26-S13; no seed endpoint)* | Developer \| Operator | Clock advance, simulated provider webhook, per-state recipes; never in production |
| UC-139 | System sends dunning reminders *(built, M26-S09; the emails built in M26-S12)* | System | `BillingReminderDue` per milestone (plan confirmation, trial ending, due soon, overdue, recovery charge open), deduplicated |
| UC-140 | System heals itself (provisioning repair, provider health, suspension freeze) *(built, M26-S08)* | System | Missing trial created; webhook re-enabled, with the alert kept until a delivery succeeds; sweep frozen while the provider is unhealthy |
| UC-141 | Manager discards a never-paid tenant *(built, M27, slice G: the discard in M27-S16b, the page in M27-S20)* | Manager | Type-the-slug confirmation; the discard suspends the tenant (`SELF_DISCARD`, `200`) and the sweep erases it 24 hours later (`SELF_SERVICE_DISCARD`); slug and trial eligibility freed after the erase |
| UC-142 | ~~A deactivated tenant stops being billed~~ *(dropped 2026-12-19)* | — | Not built: the operator suspends the tenant instead (UC-111) |
| UC-147 | Operator deletes a tenant *(M27, slice G; backend built, M27-S17; BFF route and CLI verb, M27-S18; screen built, M27-S19)* | Platform operator | Typed-slug confirmation on a tenant `SUSPENDED` for at least 24 hours (an exempt or active one is refused until its exemption is removed and it is suspended; never Ikaro's own); asynchronous purge (`OPERATOR_REQUEST`, `202`); `operator_audit` `DELETE_TENANT` |
| UC-148 | ~~Operator deactivates a tenant~~ *(dropped 2026-12-19)* | — | Not built: the operator suspends (UC-111), then deletes after 24 hours (UC-147) |
| UC-149 | Operator sees purge progress and retries a failed or stalled purge *(M27, slice G: failure recording, stall predicate and the retry use case with both backend routes built in M27-S15; BFF route and CLI verb built in M27-S18; screens built, M27-S19)* | Platform operator | Per-row job status `n/9` on the accounts page; "Tentar novamente" re-publishes the pending phase of a `FAILED` or stalled job |
| UC-150 | ~~Operator re-purges a tenant after a database restore~~ *(dropped 2026-12-19)* | — | Not built: after a restore the operator runs the ordinary delete (UC-147) again |

> **Milestone owners (UC-110 to UC-145, from the M25 plan's coverage check):** M25 builds UC-110, UC-111, UC-120 to UC-123, UC-125, UC-126, UC-137 and the clock part of UC-138; M26 builds UC-112 (operator price changes), UC-113 to UC-119, UC-121 (the suspended-manager redirect repoint, M26-S32), UC-124, UC-127, UC-128, UC-130, UC-131, UC-133, UC-134, UC-136, UC-138 (simulate), UC-139 and UC-140; M27 builds UC-132, UC-141, UC-147 and UC-149 (UC-142, UC-148 and UC-150 were dropped); M29 builds UC-135 and UC-143; M30 builds UC-144 and UC-145. UC-129 is not scheduled (an M24 follow-up). The rows and sections of UC-143 to UC-145 sit beside UC-135 on purpose (see the ordering note in the detail section), not in numeric order.
