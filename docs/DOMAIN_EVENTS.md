# Domain Events - Ikaro

> **When to load:** emitting, handling or changing a domain event: the mandatory envelope, each event's `data` payload, publishing and consumption rules and versioning; which context subscribes to what is in `docs/BOUNDED_CONTEXTS.md`, handler rules in `docs/ENGINEERING_RULES_BACKEND.md`.
> **Tags:** backend, events

Domain events represent things that happened in the business. Other bounded contexts subscribe asynchronously through the event bus and react.

---

## Standard Envelope (mandatory on every event)

Every event — Booking, Loyalty, Notification, or any future event — is published with the following envelope. The per-event "Data" blocks below describe **only** the `data` field; the envelope is implicit and always present.

```json
{
  "eventId":       "uuid-v7",
  "tenantId":      "uuid-v7",
  "occurredAt":    "2026-05-11T14:23:45.123Z",
  "correlationId": "uuid-v7",
  "eventName":     "BookingApproved",
  "eventVersion":  1,
  "data":          { /* per-event payload, see below */ }
}
```

| Field | Why | Rules |
|---|---|---|
| `eventId` | Idempotency key for consumers (at-least-once delivery) | UUID v7; unique per publication; time-ordered for DB index performance |
| `tenantId` | Tenant isolation | UUID; consumers MUST filter on this |
| `occurredAt` | Business time the event happened | ISO-8601 UTC, millisecond precision |
| `correlationId` | Trace a chain of events back to one originating request | UUID v7; generated once per HTTP request, inherited by all child events |
| `eventName` | Routing & logging | PascalCase, matches the canonical name in this file |
| `eventVersion` | Schema evolution | Integer; bump on breaking change (see §"Event Versioning") |
| `data` | The payload below | Object; field names in camelCase |
| `traceContext` | Optional OTel trace propagation | `Record<string, string>`; set by `OutboxPublisher.publish()` for distributed tracing — not business payload, omit from any `data` design |

> **Multi-tenancy:** `tenantId` in the envelope is the authoritative tenant scope. The Notification Context running for Tenant A MUST discard any event whose envelope `tenantId` does not match Tenant A. Same rule for every other context.

> **Idempotency:** Consumers MUST persist `eventId` via the shared `shared.inbox` table (`IInboxRepository.hasBeenProcessed`/`markProcessed`, keyed on `(eventId, consumerName)` — TD24-S04) and skip on duplicate. The Notification and audit-log consumers claim the event atomically instead (`tryClaim`/`unclaim`); see `docs/DATABASE_SCHEMA.md` § `shared.inbox`.

---

## Event Categories

### **Booking Lifecycle Events** (Booking Context)

#### **BookingRequested**
- **Trigger:** Guest or authenticated customer submits a booking request (1..N services)
- **State change:** new Booking is created with status `PENDING`, parented to 1..N `BookingLine` rows
- **Data (envelope's `data` field):**
  ```
  {
    bookingId:         string
    type:              "GUEST" | "CUSTOMER"
    customerId:        string | null    // null when type=GUEST
    contactEmail:        string
    contactName:         string
    contactPhone:        string
    contactAddress: {                                          // non-null if guest provided general address
      street: string, number: string, complement: string | null,
      neighborhood: string | null, city: string, state: string, zipCode: string
    } | null
    scheduledAt:       ISO8601                                // start of the slot
    totalDurationMins: number                                 // SUM(lines.durationMinsAtBooking)
    totalPrice:        { amount: string, currency: string }   // SUM(lines.priceAtBooking); every Money `amount` in these payloads is a 2-decimal string, e.g. "50.00"
    requiresPickup:    boolean                                // true if any line has requiresPickupAddressAtBooking=true
    pickupAddress: {                                          // non-null when requiresPickup=true
      street: string, number: string, complement: string | null,
      neighborhood: string | null, city: string, state: string, zipCode: string
    } | null
    lines: [                                                   // ≥ 1
      {
        lineId:                          string
        serviceId:                       string
        serviceNameAtBooking:            string               // point-in-time name; may differ from current Service.name
        priceAtBooking:                  { amount: string, currency: string }
        durationMinsAtBooking:           number
        pointsValueAtBooking:            number
        requiresPickupAddressAtBooking:  boolean
      }
    ]
    beforeServicePhotoUrls: string[]                           // 0..n; tenant-prefixed storage paths
  }
  ```
- **Consumers:**
  - **Notification Context** → admin email: subject `"Novo agendamento recebido"`; body includes customer name, date/time (the tenant's date and time format), services, total price formatted for the tenant, and the pickup address when the booking has one
  - **Notification Context** → customer/guest email: subject `"Solicitação de agendamento recebida"`; body includes booking details + "entraremos em contato para confirmar"

> Loyalty Context does NOT consume this event. Loyalty only reacts to `BookingCompleted` — points are awarded after the visit, not on request or approval.

---

#### **BookingApproved**
- **Trigger:** Admin approves a booking that is in `PENDING` or `INFO_REQUESTED`, **or** staff create a booking directly in `APPROVED` on a customer's behalf (UC-108, M23-S39 — the only event that creation raises; `BookingRequested` is not raised), **or** a customer or guest one-off booking whose services all resolve to `AUTO_CONFIRM` is created directly `APPROVED` (UC-001/UC-002, TD65 — likewise the only event raised, with `approvedBy: null`)
- **State change:** `PENDING | INFO_REQUESTED` → `APPROVED`, or none for a UC-108 or auto-confirmed booking (it starts `APPROVED`). After this, the line collection is frozen.
- **Data:**
  ```
  {
    bookingId:           string
    customerId:          string | null
    contactEmail:          string
    contactName:           string
    approvedSlot:        { startTime: ISO8601, endTime: ISO8601 }   // = [scheduledAt, scheduledAt + totalDurationMins)
    totalPrice:          { amount: string, currency: string }
    lineSummary: [                                                   // ≥ 1
      {
        serviceId:            string
        serviceNameAtBooking: string               // point-in-time name for email display
        priceAtBooking:       { amount: string, currency: string }
      }
    ]
    approvedBy:          string | null    // staff id; null when the booking was born APPROVED by the AUTO_CONFIRM policy (TD65), no human approver
  }
  ```
- **Consumers:**
  - **Notification Context** → email to customer/guest: "Your booking is confirmed for [date/time]" (lists every service in the booking + total)

> Loyalty Context does NOT consume this event.
>
> **`approvedBy` widened to `string | null` at `eventVersion` 1 (TD65).** No subscriber reads the field: the Notification handler forwards only `bookingId`, `contactEmail`, `contactName`, `approvedSlot`, `totalPrice` and `lineSummary`, the audit-log handler stores the payload as is, and the bus routes by event name only. An in-flight message published before the change still carries a staff id and is handled the same way (pinned by `booking-approved.handler.spec.ts`). A future consumer of `approvedBy` must tolerate `null`.

---

#### **BookingRejected**
- **Trigger:** Admin rejects a booking that is in `PENDING` or `INFO_REQUESTED`
- **State change:** `PENDING | INFO_REQUESTED` → `REJECTED`
- **Data:**
  ```
  {
    bookingId:    string
    customerId:   string | null
    contactEmail:   string
    contactName:    string
    reason:       string         // why
    rejectedBy:   string         // staff id
  }
  ```
- **Consumers:**
  - **Notification Context** → email to customer/guest: "Your booking was not approved. Reason: [reason]"
  - **Booking Context** (`availability-alert-matching`, M23-S07) → the freed window is offered to matching availability alerts (see `AvailabilityAlertMatched`)

---

#### **BookingInfoRequested**
- **Trigger:** Admin requests additional information from the customer/guest (e.g., better photos, clarification)
- **State change:** `PENDING` → `INFO_REQUESTED`
- **Data:**
  ```
  {
    bookingId:           string
    customerId:          string | null
    contactEmail:          string
    contactName:           string
    informationNeeded:   string     // free-text instructions for the customer
    requestedBy:         string     // staff id
  }
  ```
- **Consumers:**
  - **Notification Context** → email to customer/guest: "We need more info: [details]. Reply via [link]."

---

#### **BookingInfoSubmitted**
- **Trigger:** Customer / guest replies with the information that was requested
- **State change:** `INFO_REQUESTED` → `PENDING`
- **Data:**
  ```
  {
    bookingId:        string
    customerId:       string | null   // null if guest submitted via the email link
    submittedByEmail: string          // who replied (customer or guest)
    infoPayload:      object          // free-form notes/corrections (text, updated phone, etc.)
    photoUrls:        string[]        // 0..n before-service photos added with the info response;
                                      // appended to booking.beforeServicePhotoUrls
  }
  ```
- **Consumers:**
  - **Notification Context** → email to admin: "[name] replied with the requested info — review [link]"

---

#### **BookingCompleted**
- **Trigger:** Staff marks an APPROVED booking as completed after the visit
- **State change:** `APPROVED` → `COMPLETED`. All lines complete together (no partial completion in MVP).
- **Data:**
  ```
  {
    bookingId:               string
    customerId:              string | null
    contactEmail:              string
    contactName:               string
    completedSlot:           { startTime: ISO8601, endTime: ISO8601 }
    completedBy:             string         // staff id
    afterServicePhotoUrls:   string[]       // 0..n; tenant-prefixed storage paths
    adminNotes:              string | null
    pickupAddress: {                        // non-null if booking had a pickup service
      street: string, number: string, complement: string | null,
      neighborhood: string | null, city: string, state: string, zipCode: string
    } | null
    totalPrice:              { amount: string, currency: string }   // quoted total (sum of priceAtBooking)
    totalActualPrice:        { amount: string, currency: string }   // net charged total: sum of actualPriceCharged minus discountByPoints.amountDeducted (equals the gross line sum when no discount)
    lines: [                                // ≥ 1 — the full set of completed lines
      {
        lineId:               string
        serviceId:            string
        priceAtBooking:       { amount: string, currency: string }  // quoted price for this line
        actualPriceCharged:   { amount: string, currency: string }  // what was actually charged (may differ)
        pointsValueAtBooking: number        // becomes the resulting LoyaltyEntry.points (unaffected by price)
      }
    ]
    discountByPoints?: {                    // omitted (never null) unless a loyalty discount was applied (UC-009 A6)
      pointsUsed:     number
      amountDeducted: { amount: string, currency: string }
    }
  }
  ```
- **Consumers:**
  - **Notification Context** → no consumer today: a customer with an account receives the `ServicePointsEarned` email (Loyalty); a guest receives nothing. A completion summary email (all services completed, quoted versus actual prices) is not implemented.
  - **Loyalty Context** → if `customerId != null`, iterate `lines`: insert one `LoyaltyEntry` per line using `pointsValueAtBooking` (loyalty is **not** affected by `actualPriceCharged`); increment `LoyaltyBalance.current_points` by the total points across all lines; publish one `ServicePointsEarned` event containing the earned lines summary. If `discountByPoints` is present: also decrement `LoyaltyBalance.current_points` by the points the balance still covers, up to `pointsUsed`, and record a `LoyaltyRedemption` for that amount linked to `bookingId` (none when nothing is covered; a shortfall is logged after the commit, never retried). Earning and redemption commit together in a single transaction, deduplicated via one `shared.inbox` row keyed on `(eventId, consumerName)`. Points are earned (entries, balance increment, `ServicePointsEarned`) only while the tenant is operational and entitled to `LOYALTY`; otherwise only an applied discount is settled. The consumer declares `{ skipWhenSuspended: false, skipWhenPurging: true }`.

---

#### **BookingCancelled**
- **Trigger:** Customer cancels (UC-007) or admin cancels (UC-008) a booking that is in `PENDING`, `INFO_REQUESTED`, or `APPROVED`; or the system expires a `PENDING` manual-approval request nobody decided in time (TD51, `Booking.expireApproval()`)
- **State change:** `PENDING | INFO_REQUESTED | APPROVED` → `CANCELLED`
- **Data:**
  ```
  {
    bookingId:        string
    customerId:       string | null
    contactEmail:       string
    contactName:        string
    cancelledBy:      string | null   // customer id, guest email, or staff id; null when the system cancelled an unanswered manual-approval request (TD51)
    isBusiness:       boolean         // true = admin/business cancelled, false = customer cancelled
    reason:           string | null
    scheduledAt:      ISO8601         // the appointment time that was cancelled
    lineSummary: [
      {
        serviceId:            string
        serviceNameAtBooking: string
        priceAtBooking:       { amount: string, currency: string }
      }
    ]
    totalPrice:       { amount: string, currency: string }
    cancelledByScheduleEnd: boolean   // additive (M23-S28), false by default; true only for the occurrences cancelled when a recurring schedule is ended
    cancelledByHoldExpiry: boolean    // additive (TD51), false by default; true only when ExpireBookingHoldsJob cancelled a PENDING manual-approval booking whose hold ran out (then cancelledBy is null, isBusiness true and reason 'APPROVAL_EXPIRED')
  }
  ```
- **Consumers:**
  - **Notification Context** → email to customer: `"Seu agendamento foi cancelado"` — booking details (date/time, services, total), plus the reason when the business cancelled and gave one
  - **Notification Context** → email to admin: `"Agendamento cancelado"` — whether the customer or the business cancelled, the reason when the business gave one (a customer's own cancellation carries none), booking summary
  - **Booking Context** (`availability-alert-matching`, M23-S07) → the freed window is offered to matching availability alerts (see `AvailabilityAlertMatched`)
  - Neither email is sent when `cancelledByHoldExpiry = true` (TD51): the customer gets the dedicated `BOOKING_APPROVAL_EXPIRED_CUSTOMER` email (the request expired unanswered, nothing was booked, they may ask again; no staff name), routed by the same `BookingCancelled` consumer to its own use case, and managers get nothing. The audit-log and availability-alert consumers handle it like any cancellation.
  - Neither email is sent when `cancelledByScheduleEnd = true`: ending a recurring schedule sends the one `RecurringBookingScheduleEnded` email instead of one cancellation email per occurrence (M23-S28). The audit-log consumer still records every occurrence cancel.

> Loyalty Context does NOT consume this event. A booking cannot reach `COMPLETED` and then be cancelled (the state machine forbids it), so no `LoyaltyEntry` rows are ever affected by a cancellation.

---

#### **BookingRescheduled**
- **Trigger:** Admin reschedules a booking (UC-008 alt-flow A1) — `scheduledAt` is updated, status stays `APPROVED`
- **State change:** `booking.scheduledAt` updated. Status remains `APPROVED`.
- **Data:**
  ```
  {
    bookingId:         string
    customerId:        string | null
    contactEmail:        string
    contactName:         string
    newSlot:           { startTime: ISO8601, endTime: ISO8601 }   // new [scheduledAt, scheduledAt + totalDurationMins)
    previousSlot:      { startTime: ISO8601, endTime: ISO8601 }   // old slot (for the email)
    rescheduledBy:     string    // staff id (admin path) or customer id (self-service path, M23 Cluster 3)
    isBusiness:        boolean   // M23 Cluster 3 — true for a staff/manager-initiated reschedule, false for customer self-service; same convention as BookingCancelledData.isBusiness
    adminNotes:        string | null
    lineSummary: [
      {
        serviceId:            string
        serviceNameAtBooking: string
        priceAtBooking:       { amount: string, currency: string }
      }
    ]
    totalPrice:        { amount: string, currency: string }
  }
  ```
- **Consumers:**
  - **Notification Context** → email to customer/guest: `"Seu agendamento foi reagendado"` — old date/time, new date/time, services, total
  - **Notification Context** → email to admin: `"Agendamento reagendado"` — booking summary with old and new slot, and whether the customer or the business rescheduled (`isBusiness`)
  - **Booking Context** (`availability-alert-matching`, M23-S07) → the vacated window is offered to matching availability alerts (see `AvailabilityAlertMatched`)

> Loyalty Context does NOT consume this event — loyalty is unaffected by rescheduling.

> **Extended by M23 Cluster 3 (UC-069):** a customer-initiated reschedule (not just admin, UC-044) now goes through the same event — the trigger widens to include the customer's own "Reagendar" action, resource/bundle/leg re-validation is atomic (the release of the original `resource_occupancy` row(s) and the assignment of the replacement happen inside the same transaction as the rest of the reschedule; a losing race — a concurrent booking wins the replacement resource — throws, rolling back the whole transaction, so the original `resource_occupancy` row(s) are never actually deleted and the booking keeps its original slot), and a `booking_quote_revisions` row is recorded when the reschedule changes the price (e.g. a variable-duration service). No new event type was introduced — this is a scope extension of the existing envelope, not a new candidate event. **Actor split (story-discovery, M23-S03, 2026-09-26):** mirrors `BookingCancelled`'s existing `cancelledBy`/`isBusiness` shape — `RescheduleBookingAsCustomerUseCase` (new) handles the customer path, the existing staff/admin use case handles the other; the BFF's single `PATCH /bookings/:id/reschedule` route dispatches to the backend's `reschedule-customer`/`reschedule-admin` routes by JWT role, exactly like `PATCH /bookings/:id/cancel` already does for `cancel-customer`/`cancel-admin`.

---

#### **BookingReminderDue** *(Command — `booking/domain/commands/booking-reminder-due.command.ts`, published through the outbox like the other cron-emitted messages)*
- **Trigger:** Scheduled cron job (06:00 tenant-local) finds APPROVED bookings whose appointment is **tomorrow**. The cron emits one event per booking; Notification Context sends the email.
- **State change:** none (booking stays APPROVED)
- **Data:**
  ```
  {
    bookingId:        string
    customerId:       string | null
    recipientEmail:   string
    customerName:     string
    scheduledAt:      ISO8601
    appointmentSlot:  { startTime: ISO8601, endTime: ISO8601 }
    lines: [
      { serviceId: string, serviceName: string }
    ]
  }
  ```
- **Consumers:**
  - **Notification Context** → email to customer/guest: "Reminder: your appointment is tomorrow at [time]"

---

#### **BookingReminderDueToday** *(Command — `booking/domain/commands/booking-reminder-due-today.command.ts`, published through the outbox like the other cron-emitted messages)*
- **Trigger:** Scheduled cron job (06:00 tenant-local) finds APPROVED bookings whose appointment is **today**. The cron emits one event per booking; Notification Context sends the email.
- **State change:** none
- **Data:**
  ```
  {
    bookingId:        string
    customerId:       string | null
    recipientEmail:   string
    customerName:     string
    scheduledAt:      ISO8601
    appointmentSlot:  { startTime: ISO8601, endTime: ISO8601 }
    lines: [
      { serviceId: string, serviceName: string }
    ]
  }
  ```
- **Consumers:**
  - **Notification Context** → email to customer/guest: "Reminder: your appointment is today at [time]"

---

#### **TenantUnavailableNoticeDue** *(Command, M25-S28, `booking/domain/commands/tenant-unavailable-notice-due.command.ts`)*
- **Trigger:** Booking's `fan-out-tenant-unavailable-notice` consumer of `SubscriptionSuspended`, for the reasons `OPERATOR`, `NON_PAYMENT` and `PAYMENT_REVERSED` only (an allow-list; `CANCELED`, a cancellation, sends nothing). One Command per logged-in customer (a booking with a `customerId`) that has at least one `APPROVED` booking starting after the suspension's `suspendedAt`; a guest booking has none. Written to the outbox in bounded chunks, a page of customers at a time.
- **State change:** none
- **Dedup key:** `TenantUnavailableNoticeDue:{tenantId}:{suspensionEventId}:{customerId}` — a redelivery of the same `SubscriptionSuspended` writes nothing a second time, while a later suspension (a new event) notifies again.
- **Data:** `{ customerId }` only. No email and no name: Notification reads the customer's account email at send time, so no personal data sits in the outbox, in Pub/Sub or in a dead-letter queue.
- **Consumers:**
  - **Notification Context** (`notify-customer-tenant-unavailable`, declared `skipWhenSuspended: false` and `skipWhenPurging: true`: the tenant is already suspended when each command arrives, but one with a purge requested gets nothing) → one reason-neutral email to the customer: the business is temporarily unavailable, contact them to confirm the details. It never says why and carries no link.

---

#### **RecurringScheduleRenewalDue** *(Command, M23-S21)*
- **Trigger:** Scheduled cron job (`CRON_REMINDERS_TRIGGER`, tenant-local 06:00–06:29 window) finds `ACTIVE` recurring schedules whose `endsOn` equals the tenant-local today plus `settings.booking.recurringRenewalReminderDays` and whose term is longer than that lead time. One Command per schedule; a lead time of `0` disables it. A schedule is skipped when the customer already has a successor (another `ACTIVE` or `PENDING_APPROVAL` schedule for the same service starting on or after this one's `endsOn`).
- **State change:** none (the schedule stays `ACTIVE`)
- **Dedup key:** `RecurringScheduleRenewalDue:{tenantId}:{recurringScheduleId}:{localDate}` — at most one e-mail per schedule, even on a retried or overlapping tick.
- **Data:**
  ```
  {
    recurringScheduleId: string
    customerId:          string
    serviceId:           string
    daysOfWeek:          string[]     // weekday names, as the schedule stores them
    startTime:           HH:mm        // tenant-local
    startsOn:            YYYY-MM-DD
    endsOn:              YYYY-MM-DD
  }
  ```
  Ids and the schedule's pattern only, no e-mail address or name — the notification use case resolves the customer, service and tenant formats itself, like every other recurring-schedule e-mail (M23-S28).
- **Consumers:**
  - **Notification Context** → email to the customer, in the tenant's locale: which reservation ends and when, with a link built from the shared `buildRecurringRenewalUrl` (`@ikaro/types`) that opens `/{slug}/my-account/recurring-schedules/new?renewFrom=<id>`. A customer or service that no longer exists is logged and acknowledged, never retried.
- **Topic:** a Command published through the outbox still needs a Pub/Sub topic: `pubsub-catalog.json` lists `RecurringScheduleRenewalDue` (consumer `notification`) and adds the `recurring-schedule-renewal-reminder` subscription to `cron-reminders`; after merge, dispatch `foundation-deploy.yml` with `apply=true`.

---

#### **AdminDailyScheduleReminder** *(Command — `booking/domain/commands/admin-daily-schedule-reminder.command.ts`, published through the outbox like the other cron-emitted messages)*
- **Trigger:** Scheduled cron job (06:00 tenant-local) builds the day's schedule digest. One event emitted **per tenant** — the Notification handler fans out to all managers via `INotificationStaffPort.getManagerEmails()`.
- **State change:** none
- **Data:**
  ```
  {
    localDate:         string              // YYYY-MM-DD in tenant timezone — used in email subject
    bookingsToday:     [
      {
        bookingId:         string
        customerName:      string
        customerPhone:     string | null   // booking.contactPhone for guests; ICustomerProfilePort.phone for authenticated (null if not set)
        lines: [                           // ≥ 1 — all services in this booking
          { serviceId: string, serviceName: string }
        ]
        appointmentSlot:   { startTime: ISO8601, endTime: ISO8601 }
        adminNotes:        string | null
      }
    ]
    totalBookingsToday: number
  }
  ```
- **Consumers:**
  - **Notification Context** → digest email to all MANAGER-role staff; uses `INotificationStaffPort.getManagerEmails(tenantId)` to resolve recipients

---

> **M23 — Multi-Vertical Scheduling, Cluster 3 (Customer/guest appointment booking + extensions).** The events below are new Booking Context events for `RecurringBookingSchedule`, `AvailabilityAlert`, `FutureCommitmentException`, tenant-preset bootstrap, and appointment no-show.

#### **RecurringBookingScheduleCreated**
- **Trigger:** UC-070 confirms a recurring pattern on an `AUTO_CONFIRM` service, or UC-071 approves a `PENDING_APPROVAL` request on a `MANUAL_APPROVAL` service.
- **State change:** `RecurringBookingSchedule.status → ACTIVE`; every occurrence of the term is materialized as a linked booking in the same transaction (there is no rolling generation).
- **Data:** `{ recurringScheduleId, customerId, serviceId, resourceIds: string[], assignmentPolicy, recurrence, startsOn, endsOn }`
- **Consumers:** audit-log; Notification Context → customer confirmation email (M23-S28: service, weekdays and time, first and last date; sent at creation and at approval alike, to the schedule's customer even when staff created it). The materialized occurrence bookings raise no `BookingRequested`/`BookingApproved` of their own (M23-S05), so one schedule never produces one email per occurrence.

#### **RecurringBookingScheduleApprovalRequested**
- **Trigger:** UC-070 confirms a recurring pattern on a `MANUAL_APPROVAL` service.
- **State change:** `RecurringBookingSchedule` created `PENDING_APPROVAL`, `approvalHoldExpiresAt` set. No occurrences are materialized until staff approve (UC-071).
- **Data:** `{ recurringScheduleId, customerId, serviceId, resourceIds, assignmentPolicy, recurrence, startsOn, endsOn, approvalHoldExpiresAt }`
- **Consumers:** audit-log; Notification Context → email to the tenant's managers (M23-S28, the role `BookingRequested` plays for a manual-approval appointment). The customer gets no email for this event; the outcome reaches them through `Created` or `Rejected`.

#### **RecurringBookingScheduleRejected**
- **Trigger:** UC-071 (staff rejects) or its hold-expiry worker (unresolved past `approvalHoldExpiresAt`).
- **State change:** `RecurringBookingSchedule.status → CANCELLED`, `cancellationReason = APPROVAL_REJECTED | APPROVAL_EXPIRED`.
- **Data:** `{ recurringScheduleId, customerId, serviceId, reason }`
- **Consumers:** audit-log; Notification Context → customer email (M23-S28), with different wording per `reason`: `APPROVAL_REJECTED` (staff decided no) and `APPROVAL_EXPIRED` (nobody decided in time; nothing was booked and the customer may request again).

#### **RecurringBookingScheduleEnded**
- **Trigger:** UC-070 A2 (the customer, or staff on their behalf, ends the schedule entirely).
- **State change:** `status → CANCELLED` (`cancellationReason = CUSTOMER_CANCELLED` or, when staff ended it, `STAFF_CANCELLED`); future materialized occurrences cancelled, releasing their `resource_occupancy` rows. Each of those occurrences raises its own `BookingCancelled` with `cancelledByScheduleEnd = true`, which sends no email.
- **Data:** `{ recurringScheduleId, customerId, serviceId, cancelledBookingIds: string[], endedBy: 'CUSTOMER' | 'STAFF' }` (`endedBy` added by M23-S28, additive, no `eventVersion` bump)
- **Consumers:** audit-log; Notification Context → one customer email in both cases (M23-S28), worded "you ended it" for `CUSTOMER` and "the business ended it" for `STAFF`. No staff name or booking id appears in it.
- **Not emitted for a natural end:** when a schedule's term is over, the M23-S05 job moves it `ACTIVE → ENDED` without an event — nothing was cancelled and no consumer needs one (an event with no consumer must not ship).

#### **AvailabilityAlertCreated**
- **Trigger:** UC-072.
- **State change:** `availability_alerts` row created, `status = ACTIVE`.
- **Data:** `{ alertId, customerId, serviceId, criteriaType, expiresAt }`
- **Consumers:** `audit-log` only (`BookingAuditLogHandler` → `LogDomainEventUseCase`, M23-S36) — no business consumer.

#### **AvailabilityAlertUpdated**
- **Trigger:** UC-076/UC-053 (customer edits criteria or expiry).
- **Data:** `{ alertId, customerId, serviceId }`
- **Consumers:** `audit-log` only (`BookingAuditLogHandler` → `LogDomainEventUseCase`, M23-S36) — no business consumer.

#### **AvailabilityAlertCancelled**
- **Trigger:** UC-072 A2 (withdraws before a match) or UC-076/UC-053 (explicit cancel).
- **State change:** `status → CANCELLED`.
- **Data:** `{ alertId, customerId, serviceId }`
- **Consumers:** `audit-log` only (`BookingAuditLogHandler` → `LogDomainEventUseCase`, M23-S36) — no business consumer.

#### **AvailabilityAlertExpired**
- **Trigger:** System — `expiresAt` passed with no match.
- **State change:** `status → EXPIRED`.
- **Data:** `{ alertId, customerId, serviceId }`
- **Consumers:** `audit-log` only (`BookingAuditLogHandler` → `LogDomainEventUseCase`, M23-S36) — no business consumer.

#### **AvailabilityAlertMatched**
- **Trigger:** UC-072 step 3 — a bookable slot that a customer can actually select starts inside an `ACTIVE` alert's acceptable window. Two producers, one use case (`MatchAvailabilityAlertsUseCase`): the capacity-release handlers (`BookingCancelled`, `BookingRejected`, `BookingRescheduled` — one day re-checked) and the daily sweep on `cron-reminders` (the whole selectable window). See `docs/BUSINESS_LOGIC_REFERENCE.md` § Booking — Availability Alerts.
- **State change:** `status → NOTIFIED`; one `availability_alert_notification_attempts` row (`outcome = PENDING`) inserted for the matching window, in the same transaction as the status change. A `NOTIFIED` alert is never matched again, so the event is raised at most once per alert.
- **Data:** `{ alertId, customerId, serviceId, matchingWindowStart, matchingWindowEnd, resourceId: string | null, durationMinutes: number | null }` — `resourceId` and `durationMinutes` are the alert's own preferred resource and duration (M23-S44, additive: a message published before it lacks `durationMinutes`, so a consumer treats it as optional)
- **Consumers:** audit-log subscriber (`audit-log`, M23-S07), and the Notification Context (`notification`, M23-S38): one deduplicated email to the alert's customer, in the tenant's language, linking to the hotsite booking page on the alert's service and the tenant-local day the slot opened, with the alert's duration and preferred resource when it has them (M23-S44). The consumer then records the attempt's `outcome` (`SENT` or `FAILED`, with `attempt_count` and `last_error`) through a Notification port that calls a Booking use case — no outcome event is published. A failed send is retried by Pub/Sub redelivery and a later success turns `FAILED` into `SENT`. No `IN_APP` consumer exists.

#### **FutureCommitmentExceptionRaised**
- **Trigger:** UC-073 — a resource/hours/template/schedule change affects a future commitment nobody explicitly reviewed per-session (excludes a manager-initiated range cancellation, Cluster 4, whose own step is already the explicit resolution). Wired as of M23-S08 for resource deactivation only, from UC-047 and the UC-048 staff-deactivation cascade, once per affected booking.
- **State change:** `future_commitment_exceptions` row created, `status = OPEN`.
- **Data:** `{ exceptionId, sourceType, sourceId, affectedType, affectedId, ownerStaffId: string | null }`
- **Consumers:** M23-S08 ships an audit-log consumer only. **No Notification consumer, by design** (M23-S23): one `Raised` per affected booking would send a manager one email per booking, so the manager alert hangs on `ResourceDeactivationImpactRaised` below.

#### **ResourceDeactivationImpactRaised**
- **Trigger:** the shared raise step (`RaiseFutureCommitmentExceptionsForResourceService`, UC-047 and the UC-048 cascade) has raised its worklist entries and at least one booking is affected. Published once per deactivation, never when no booking is affected, through `OUTBOX_PUBLISHER` inside the deactivation transaction (a non-aggregate event).
- **State change:** none beyond the entries `FutureCommitmentExceptionRaised` already records.
- **Data:** `{ resourceId, resourceName, affectedCount }` — `affectedCount` is the number of live affected bookings (refreshed entries included).
- **Consumers:** audit-log subscriber, and the Notification Context: one email to every manager, in the tenant's language, naming the resource and the number of bookings that need a decision, linking to the dashboard (`${FRONTEND_URL}/dashboard`).

#### **BookingResourceReassigned**
- **Trigger:** UC-077 REASSIGN — a manager moves a booking to another resource at the same time. Recorded by `Booking.recordResourceReassigned()` and drained through the outbox on the booking's `save()`. The time, price and status do not change, so no `BookingRescheduled` is published.
- **State change:** none on the booking.
- **Data:** `{ bookingId, customerId: string | null, contactEmail, contactName, slot, lineSummary, reassignedBy, newResourceName: string | null, requirementLabel?: string | null }` — each `lineSummary` element is `{ serviceId, serviceNameAtBooking, priceAtBooking: { amount, currency } }`; `newResourceName` is set only when every affected requirement discloses the resource (`CUSTOMER_CHOICE`, `AUTO_ANY`), otherwise `null` (UC-062/063). `requirementLabel` (TD72, additive: `eventVersion` stays 1 and a consumer that ignores it still works; absent on an event published before it, read as `null`) is the tenant-entered label of the requirement the new resource fills, so a booking holding two resources of one type says which one changed; it is set only together with `newResourceName` and only when every affected row filled that one requirement. There is no `reason`: the manager's note is internal.
- **Consumers:** audit-log subscriber, and the Notification Context: one email per moved booking to the booking's own `contactEmail`, in the tenant's language, saying the time is unchanged and, when disclosed, the new resource.

#### **FutureCommitmentExceptionResolved**
- **Trigger:** UC-077 (manager keeps, reassigns, reschedules, or cancels).
- **State change:** `status → RESOLVED`.
- **Data:** `{ exceptionId, resolutionType, resolvedByStaffId, affectedType, affectedId }`
- **Consumers:** M23-S08 ships an audit-log consumer only. The customer-facing detail comes from the resulting booking event (`BookingCancelled`, `BookingRescheduled`); a reassign's customer message comes from `BookingResourceReassigned` (M23-S23). No Notification consumer on `Resolved` itself.

#### **FutureCommitmentExceptionDismissed**
- **Trigger:** UC-077 A2 (manager dismisses a genuinely resolved/non-impacting item), A3 (the source resource is reactivated, reason `RESOURCE_REACTIVATED`) and A4 (M23-S48: the booking was cancelled, rejected or ended with its recurring schedule, reason `BOOKING_NO_LONGER_ACTIVE`; or it was rescheduled or approved onto other resources, reason `RESOURCE_NO_LONGER_USED`).
- **State change:** `status → DISMISSED`.
- **Data:** `{ exceptionId, resolvedByStaffId, resolutionReason }` — `resolvedByStaffId` is `null` when the system closed the entry (A3 records the reactivating staff member; A4 has no actor, a customer may have cancelled).
- **Consumers:** `audit-log` only (`BookingAuditLogHandler` → `LogDomainEventUseCase`, M23-S36) — no business consumer.

#### **TenantSchedulingBootstrapped**
> ⚠️ **Planned, not built:** UC-075 moved to M24-S21; no event class or Pub/Sub topic exists yet.

- **Trigger:** UC-075 (preset bootstrap commits).
- **State change:** Tenant's initial `Resource`/`Service` graph created in one transaction (SESSION-preset templates arrive once Cluster 4 ships).
- **Data:** `{ tenantId, presetId, serviceIds: string[], resourceIds: string[] }`
- **Consumers:** None in MVP.

#### **BookingNoShow**
- **Trigger:** UC-074 — after an appointment's scheduled end time.
- **State change:** `Booking.status → NO_SHOW` (new terminal state).
- **Data:** `{ bookingId, actorId, reason, occurredAt }` (`tenantId`/`correlationId` are envelope fields); M23-S25 adds, without bumping `eventVersion`, the fields the customer email needs, in the same shape as `BookingCancelled`: `customerId: string | null`, `contactEmail`, `contactName`, `scheduledAt` (ISO-8601 UTC), `lineSummary` (`serviceId`, `serviceNameAtBooking`, `priceAtBooking` per line). The event class types them optional because a message published before M23-S25 lacks them, so the Notification consumer skips such a message without sending; `Booking.markNoShow()` always sets all of them
- **Consumers:** the shared booking `audit-log` consumer (M23-S36); the retryable customer email through the Notification Context (M23-S25, consumer `notification`, tenant locale, never shows `reason`). Loyalty does **not** award completion points for this event. A manager's correction of a no-show to `COMPLETED` publishes `BookingCompleted`, not `BookingNoShow` again.

---

> ⚠️ **Planned, not built:** none of the Cluster 4 events below (`ClassSession*`, `WaitlistPromoted`, `InPersonPayment*`) has an event class or a Pub/Sub topic yet.

> **M24 — Multi-Vertical Scheduling, Cluster 4 (Classes/Sessions).** `ClassSession` and `ClassSessionBooking` are full `AggregateRoot`s whose events are drained through the transactional outbox, matching the existing `Booking` pattern — delivery failure never rolls back the committed booking state.

#### **ClassSessionCancelled**
- **Trigger:** UC-084 (single session cancelled with existing bookings) or UC-096 (date-range/from-date template cancellation, once per affected session).
- **State change:** `ClassSession.status → CANCELLED`; every active `ClassSessionBooking` on it → `CANCELLED`.
- **Data:** `{ classSessionId, serviceId, startTime, cancelledBookingIds: string[] }`
- **Consumers:** Notification Context → email to every affected customer/guest.

#### **ClassSessionBookingConfirmed**
- **Trigger:** UC-086/087/088 (capacity check passes and confirms immediately) or UC-091 (waitlist offer accepted).
- **State change:** `ClassSessionBooking.status → CONFIRMED`.
- **Data:** `{ classSessionBookingId, sessionId, serviceId, customerId: string | null, contactEmail, contactName, quantity, priceAtBooking }` (mirrors `BookingRequested`'s self-contained-event shape)
- **Consumers:** Notification Context → confirmation email.

#### **ClassSessionBookingWaitlisted**
- **Trigger:** UC-090.
- **State change:** `ClassSessionBooking.status → WAITLISTED`. Does not consume capacity.
- **Data:** `{ classSessionBookingId, sessionId, customerId, waitlistAccessIntent }`
- **Consumers:** Notification Context → confirmation email with queue position (computed at read time, not stored).

#### **WaitlistPromoted**
- **Trigger:** UC-091 — capacity released, first fitting waitlisted entry offered the seat.
- **State change:** `ClassSessionBooking.status → PROMOTION_PENDING`; `offerOfferedAt`/`offerExpiresAt` set; counts against capacity.
- **Data:** `{ classSessionBookingId, sessionId, customerId, offerExpiresAt }`
- **Consumers:** Notification Context → email + in-app offer with explicit accept/decline actions and deadline.

#### **ClassSessionBookingCancelled**
- **Trigger:** UC-089 (customer/staff cancels a one-off booking), UC-094 (skip one recurring occurrence), UC-098 (staff rejects a guest reservation), UC-100 (system expires an unresolved guest request at session start), UC-102 (original occurrence cancelled as part of a reschedule, `reason: ENROLLMENT_OCCURRENCE_SKIPPED`).
- **State change:** `ClassSessionBooking.status → CANCELLED`; frees `quantity` back to `ClassSession.reservedCount`; triggers `WaitlistPromoted` if a waitlist exists.
- **Data:** `{ classSessionBookingId, sessionId, customerId: string | null, reason, quantity }`
- **Consumers:** Notification Context → cancellation email.

#### **ClassSessionBookingCompleted**
- **Trigger:** UC-101 — session closes with eligible attended contract/pay-per-class customer attendance.
- **State change:** Parent reservation → `CLOSED`; attendee row(s) → `PRESENT`.
- **Data:** `{ classSessionBookingId, customerId, serviceId, pointsValueAtBooking, priceAtBooking }` — mirrors `BookingCompleted`'s consumers.
- **Consumers:** **Loyalty Context** (inserts a `LoyaltyEntry` via `class_session_booking_id`, mutually exclusive with the appointment path) and Notification Context. Not published for a guest attendee (guests earn no loyalty points) or a `NO_SHOW` outcome.

#### **ClassSessionBookingNoShow**
- **Trigger:** UC-101 — staff closes a session and marks an attendee absent.
- **State change:** Attendee's `attendance → NO_SHOW`; the parent session booking remains auditable, no `ClassSessionBookingCompleted` for that attendee.
- **Data:** `{ classSessionBookingId, attendeeId, classSessionId, customerId: string | null }`
- **Consumers:** Notification Context → retryable customer email. Loyalty does **not** award points.

#### **InPersonPaymentRecorded**
- **Trigger:** UC-101 step 2 / UC-107 (staff records a manually reported charge outcome; Ikaro does not process the payment).
- **State change:** `class_session_payments` manual operational record created.
- **Data:** `{ paymentId, classSessionBookingId, amount, currency: "BRL", method, collectedByStaffId }`
- **Consumers:** None in MVP.

#### **InPersonPaymentReversed**
- **Trigger:** UC-107 — a correction/reversal, never an overwrite of the original record.
- **State change:** New `class_session_payments` row inserted with `reversalOfPaymentId` set; the original row is untouched.
- **Data:** `{ paymentId, reversalOfPaymentId, classSessionBookingId, amount, correctionReason }`
- **Consumers:** None in MVP.

---

### **Loyalty Events** (Loyalty Context)

#### **ServicePointsEarned**
- **Event version:** `eventVersion = 2` (booking-scoped payload with `lines`).
- **Trigger:** Loyalty Context inserted a `LoyaltyEntry` after consuming `BookingCompleted`. One event is published **per booking** — a booking with 3 lines inserts 3 entries and produces one `ServicePointsEarned` event listing all 3. ⚠️ **Planned, not built (M24 Cluster 4):** will also fire after consuming `ClassSessionBookingCompleted` — exactly one event per class-session completion (no "lines" concept for that family; `loyalty_entries.class_session_booking_id` is set instead of `booking_id`/`booking_line_id`, per `CHK_loyalty_entries_source_exclusive`, `docs/DATABASE_SCHEMA.md`).
- **State change:** new row in `loyalty_entries` + `loyalty_balances.current_points` incremented. Both writes are in one transaction. Idempotent against replay via `shared.inbox` (early-exit) + `UNIQUE(tenant_id, booking_line_id)` (appointment) or `UNIQUE(tenant_id, class_session_booking_id)` (class, planned, M24, not built) as the hard guard on the entry insert.
- **Data (booking-scoped — one event per booking, not per line):**
  ```
  {
    customerId:         string
    bookingId:          string
    totalPointsEarned:  number       // sum of all lines
    earnedAt:           ISO8601      // timestamp of the booking completion
    lines: [                         // one entry per booking line
      {
        entryId:        string
        serviceId:      string
        pointsEarned:   number
        expiresAt:      ISO8601      // earnedAt + tenants.settings.loyalty.expiryDays
      }
    ]
    currentBalance:     number       // customer's total active points after this increment (snapshot)
  }
  ```
- **Design note:** One `ServicePointsEarned` is published per **booking** (not per line) so the customer receives a single thank-you email summarising all services completed in that booking. The `LoyaltyEntry` rows are still one per line; the event is assembled in `CompleteBookingLoyaltyEffectsUseCase` after all entries are saved.
- **Consumers:**
  - **Notification Context** → sends one thank-you email per booking. Uses `INotificationCustomerPort` to resolve `customerId → email/name` and `INotificationBookingPort.findServicesByIds()` to resolve all service names in a single query.

---

#### **PointsExpiringSoon** *(Command — `loyalty/domain/commands/points-expiring-soon.command.ts`, published through the outbox like the other cron-emitted commands, not a `DomainEvent`)*
- **Trigger:** GCP Cloud Scheduler publishes to the `ikaro-cron-loyalty-expiry-warning` Pub/Sub topic once a week (Mondays 06:00 UTC); the push subscription dispatches to `NotifyExpiringPointsTriggerHandler`, which calls `NotifyExpiringPointsJob.run()` (M17-S03 — local dev: `POST /cron/loyalty-expiry-warning` publishes the same trigger). The job finds all customers across all tenants who have `LoyaltyEntry` rows whose `expires_at` falls within the warning window: a fixed 7 days (`DEFAULT_EXPIRY_WARNING_DAYS` in `notify-expiring-points.job.ts`; the `settings.loyalty.expiryWarningDays` setting is validated and stored but the job does not read it yet). Per tenant, a customer whose summed expiring points are below `settings.loyalty.notificationMinPoints` is skipped.
- **Direction:** Forward-looking — this is a heads-up, not a post-mortem. Once `expires_at` actually passes, the `ikaro-cron-loyalty-expiry` topic (daily, 02:00 UTC) dispatches to `ExpirePointsTriggerHandler`, which decrements `loyalty_balances.current_points` for those entries.
- **Aggregation:** One event per customer per tenant — all expiring entries for a customer are aggregated into a single event.
- **State change:** None — the weekly cron does not write any DB rows. It only computes and publishes.
- **Data:**
  ```
  {
    customerId:           string
    pointsExpiringSoon:   number    // sum of `points` from entries with expires_at in [now, now + 7 days)
    earliestExpiresAt:    ISO8601   // the soonest expires_at among those entries
  }
  ```
- **Consumers:**
  - **Notification Context** → sends one email per customer: "Você tem [X] pontos prestes a expirar em [earliestExpiresAt]. Realize um agendamento para utilizá-los."

> **No `PointsExpired` event.** When points actually expire, the daily `ikaro-cron-loyalty-expiry` trigger dispatches to `ExpirePointsTriggerHandler`, which decrements `loyalty_balances.current_points` and logs the processed entry IDs in `balance_expiry_log` (idempotent). No domain event is published — the customer was already warned in advance by `PointsExpiringSoon`, **unless** the warning was not sent: it is skipped when the customer's points sum is below `settings.loyalty.notificationMinPoints`, and it is dropped while the tenant is suspended (`skipWhenSuspended: true` on the points-expiring consumer, UC-123; dropped events are not replayed) although expiry itself keeps running (O-L1, M25-S27).

> **No `PointsRedeemed` event.** Redemptions are recorded synchronously via `POST /v1/loyalty/redeem` (admin-only REST endpoint). The `loyalty_redemptions` table is the audit trail. No async event is needed — the balance decrement and redemption row are written atomically in the same HTTP transaction.

---

### **Notification Events** (Notification Context)

> **Not implemented.** `EmailSent`/`EmailFailed` event classes do not exist in code — the section below documents the original design intent, not current behavior. Sent/failed state is currently tracked directly on the `NotificationLog` entity (`notification_logs.status`), not published as domain events. Do not implement against this section until it's confirmed still wanted; if so, promote it out of this warning block first.
>
> ```
> EmailSent   { notificationLogId, templateName, recipient, subject, sentAt }
> EmailFailed { notificationLogId, templateName, recipient, subject, errorMessage, retryCount }
> ```

---

## Event Flow Diagrams

### Happy path: guest books, admin approves, staff completes

```
Guest submits booking (with 1..N service lines)
        │
        ▼
BookingRequested ───► Notification (admin "new request" + guest "pending")

Admin approves
        │
        ▼
BookingApproved  ───► Notification (customer "confirmed" — lists every service + total)

Staff marks complete
        │
        ▼
BookingCompleted ───► Loyalty (if customerId != null:
                                  insert ONE LoyaltyEntry PER LINE
                                  publish ONE ServicePointsEarned PER BOOKING)
                                                  │
                                                  ▼
                                  Notification may batch per booking:
                                  "You earned 5 points across 3 services. Active total: 47."
```

> Loyalty only consumes `BookingCompleted`. `BookingRequested`, `BookingApproved`, `BookingRejected`, `BookingInfoRequested`, `BookingInfoSubmitted`, and `BookingCancelled` have no Loyalty consumer.

---

### Info-request loop

```
PENDING ──► BookingInfoRequested ──► INFO_REQUESTED
                                          │
                                          ▼
                              (customer replies via email link)
                                          │
                                          ▼
PENDING ◄── BookingInfoSubmitted ◄────────┘
   │
   ├──► BookingApproved   (admin acts)
   ├──► BookingRejected
   └──► BookingCancelled
```

---

### Cancellation (per-booking window, 48 h tenant default)

```
Customer clicks "Cancel"
        │
        ▼
  (now < appointment − effective cancellation window ?  -- strict; per line the service override ?? tenants.settings.booking.cancellationWindowHours, largest across the lines; APPROVED only, PENDING/INFO_REQUESTED skip this check)
        │           │
       NO         YES
        │           │
        ▼           ▼
   422 error  BookingCancelled
              ├──► Notification (customer "confirmed", admin "cancelled by …")
              (No Loyalty consumer — points are only created on COMPLETED,
               and a booking cannot reach COMPLETED then be cancelled.)
```

---

---

### **Staff Context Events** (Staff Context)

#### **StaffInvited**
- **Trigger:** Three sources:
  1. MANAGER invites a new team member (UC-028)
  2. M04-S06 `TenantProvisionedHandler` creates the first MANAGER staff during tenant provisioning
  3. The visitor who just signed up asks for the first manager's invitation again from the account-created page (UC-127 A10, M26-S25): `Staff.resendInvitation()` raises the same event for the pending first manager, with a fresh `eventId`, so Notification sends the email again (consumers dedup by `eventId`, never by `staffId`)
- **State change:** (a resend, source 3, changes no state) A new `Staff` row is created with `isActive = true` and `googleOAuthId = null` — `googleOAuthId IS NULL` is what marks the invite as pending the first Google OAuth login (`Staff.invite` / `Staff.inviteFromProvisioning`)
- **Data:**
  ```json
  {
    "staffId": "uuid"
  }
  ```
  (`tenantId`/`correlationId` are envelope fields on every event, not part of `data` — see the Event Envelope in CLAUDE.md §4. `email`, `role`, and `invitedBy` are **not** part of the event payload — a consumer needing them looks up the `Staff` row by `staffId`.)
- **`invitedBy` values (on the `Staff` row, not this event):**
  - Normal invite (UC-028): UUID of the MANAGER who sent the invite
  - Tenant provisioning (UC-024 → M04-S06): `SYSTEM_ACTOR_ID = '00000000-0000-0000-0000-000000000000'`
- **Consumers:** Notification Context → sends invitation email with login link (email template must handle `invitedBy = SYSTEM_ACTOR_ID` gracefully — omit the "invited by [name]" line or show "Ikaro Platform")

#### **StaffDeactivated**
- **Trigger:** MANAGER-role staff member deactivates a team member (UC-029)
- **State change:** `staff.isActive` set to `false`; the BFF `ActiveStaffGuard` refuses the staff member's next request (403), although the token itself lives until its JWT TTL
- **Data:**
  ```json
  {
    "staffId": "uuid"
  }
  ```
  (`tenantId`/`correlationId` are envelope fields on every event, not part of `data`. `deactivatedBy` is **not** part of the event payload — it's tracked on the `Staff` row itself, same pattern as `StaffInvited`'s `invitedBy`.)
- **Consumers:**
  - **Booking Context** (UC-048, added M21 Cluster 1) → cascades to the wrapping `STAFF`-type `Resource`: `isActive = false` for new scheduling, any active class-schedule-template bundle containing it ends for future generation (planned, M24; not built — `CascadeStaffDeactivationUseCase` touches only the `STAFF` Resource today). First real consumer of this event — ending the session does not depend on it: the BFF `ActiveStaffGuard` refuses the deactivated staff member's next request (403), while the token itself lives until its JWT TTL.

#### **StaffActivated**
- **Trigger:** MANAGER-role staff member reactivates a previously deactivated team member (UC-031)
- **State change:** `staff.isActive` set to `true`; `staff.deactivatedBy` cleared
- **Data:**
  ```json
  {
    "staffId": "uuid"
  }
  ```
  (`tenantId`/`correlationId` are envelope fields on every event, not part of `data` — see the Event Envelope in CLAUDE.md §4)
- **Consumers:** `audit-log` only (`StaffAuditLogHandler` → `LogDomainEventUseCase`, M23-S36) — no business consumer in MVP

---

### **Platform Context Events**

#### **TenantProvisioned**
- **Trigger:** Platform operator calls `POST /internal/tenants` to onboard a new car-wash company (UC-024), or a visitor self-signs up through `POST /internal/signup/tenant` (UC-127, `SignupTenantUseCase`); both go through the shared `TenantProvisioningService`
- **State change:** `Tenant` row + default `HotsiteConfig` row created. First MANAGER staff does NOT exist yet — that is handled by M04-S06 which subscribes to this event.
- **Data:**
  ```json
  {
    "name":        "string",
    "slug":        "string",
    "adminEmail":  "string",
    "timezone":    "America/Sao_Paulo",
    "countryCode": "BR | US",
    "registrationId": "uuid — the Billing provisioning registration that holds the billing intent (see below)"
  }
  ```
  (`tenantId` is the envelope's own field — the constructor's first argument — not part of `data`.) `countryCode` and `registrationId` are **additive** fields added for the Billing release; additive fields need no new version (`eventVersion` stays 1). `ProvisionTenantUseCaseInput` (an alias of `TenantProvisioningInput`, which `SignupTenantUseCase` also feeds) is `name`, `slug`, `adminEmail`, `country_code`, `timezone?` plus a **required** `registrationId` (a UUID, shape-checked only: Platform never reads Billing). The registration, not the event, holds the billing intent: the `exempt` flag, the tax identity and, for self-signup, the Google `sub` and the accepted terms. Both fields are **required** in the type (no production data exists, so there is no legacy payload without them); the Billing handler reads them as given. **Billing identity data never travels in this event** (`adminEmail` is the one personal field it carries): the Google `sub`, the BR CPF/CNPJ and the accepted-terms version live in the `billing.signup_registrations` row that Billing creates *before* provisioning (self-signup through BFF orchestration, operator provisioning through `POST /internal/billing/registrations`, the same pattern for both); the event carries only its `registrationId`, so the generic audit log and Pub/Sub never see them (LGPD).
- **Consumers:**
  - Staff context (M04-S06) → creates first MANAGER `Staff` row (`isActive=true`, `googleOAuthId=null` until first login) + publishes `StaffInvited`
  - Booking context (`booking` consumer, `create-tenant-location-resource`) → creates the tenant's `LOCATION` resource
  - Notification context (`notification-template-seed` consumer) → seeds the tenant's default notification templates
  - Billing context (`create-trial-subscription` consumer) → reads the registration named by `registrationId`, then creates the `TRIALING` `Subscription` (every feature), its default paid items and the `BillingAccount` (copying the tax id, if any, and the terms from the registration, then clearing the tax id from it, and setting its `tenant_id`) in one transaction; idempotent on `UNIQUE(tenant_id)`; a registration with `exempt = true` creates an `ACTIVE`, exempt subscription instead
  - `audit-log` (`PlatformAuditLogHandler`)
- **Design note:** `invitedBy` in the downstream `StaffInvited` event is set to `SYSTEM_ACTOR_ID = '00000000-0000-0000-0000-000000000000'` because no human actor exists yet at provisioning time.

---

#### **LeadFormSubmissionReceived**
- **Trigger:** A visitor (guest or logged-in customer) submits the `LEAD_FORM` hotsite module's public form (`docs/USE_CASES.md` UC-039/UC-040)
- **State change:** `platform.lead_form_submissions` row created
- **Data:**
  ```json
  {
    "submissionId": "uuid-v7",
    "customerId":   "uuid-v7 | null"
  }
  ```
  (`tenantId`/`eventId`/`occurredAt`/`correlationId` are the envelope's own fields, not part of `data`. Deliberately thin — the submitted content itself, e.g. name/email/answers, is never carried in the event payload, matching how other PII-bearing events in this codebase keep bulk content out of the envelope and readable only via the aggregate's own row.)
- **Consumers:** `audit-log` (`PlatformAuditLogHandler` → `LogDomainEventUseCase`, `platform` context) — a placeholder that only logs the envelope fields, added in M20-S16 purely to give the event a real Pub/Sub topic (see Outbox note below) and folded into the shared audit-log consumer by M23-S36. A real notification/webhook consumer to the manager is still the obvious fast-follow, still explicitly deferred — `docs/USE_CASES.md` UC-037–UC-043 Non-Goals.
- **Outbox note:** `LeadFormSubmission`'s repository joins the transactional-outbox pattern (`shared.outbox`, TD24-S02) to deliver this event — it drains `clearDomainEvents()` into the outbox exactly like the other event-emitting aggregates' repositories (see Transactional outbox below).

---

### **Billing Context Events** (Billing Context)

> **BUILT in M26-S03** (event classes, the `BillingReminderDue` command class, `BillingAuditLogHandler` lines and topics; the use cases that publish them are built in M26-S04–S09 and S12 and the Notification consumers in S12; `SubscriptionCancelled` is raised by `Subscription.scheduleCancel` / `cancelNow` inside `CancelSubscriptionUseCase`, built in M26-S20; `SubscriptionPriceChangeAnnounced` is raised by `Subscription.announcePriceChange`, called from `PriceChangeApplierService` (operator price change, UC-112, M26-S38)). The `billing` schema and the `Subscription` and `BillingAccount` aggregates exist (M25-S03, S08). `SubscriptionSuspended` and `SubscriptionReactivated` were built in M25-S15b; M26-S03 adds `recipientEmail` to both. The `BillingReminderDue` topic is created by S12's `subscribe()`, not by S03.

Ikaro charging its tenants (`docs/DOMAIN_MODEL.md` § Billing Context, `docs/USE_CASES.md` UC-110–UC-145). Ikaro sends **every** billing email itself (the provider's own customer notifications are switched off), so each event below has a Notification consumer. Billing emails are platform-level (`tenant_id IS NULL`) templates, sent *for* the event's tenant, and are exempt from the suspension gate (UC-124); an `exempt` tenant receives none: Billing never publishes an email-triggering event for an `exempt` subscription (events from exempt paths carry no `recipientEmail`). **The one documented exception to "events carry no contact data":** the email-triggering events carry `recipientEmail?` (nullable) — Billing resolves `billing_account.billing_email` and puts it in the event, so Notification needs no read edge into Billing; when it is null Notification falls back to the tenant's MANAGER emails (the two events that can be raised on an exempt path, `SubscriptionReactivated` and `ChargePaid`, also carry `exempt`, which Notification checks first). Events that carry it are marked below. The non-production `dev` routes (UC-138) publish no events of their own: the fake provider drives the same use cases, so the same events fire. All events carry the standard envelope; each needs a line in `BillingAuditLogHandler` (`domain-event-audit-coverage`). All are written to the outbox in the same transaction as the state change that produced them.

#### **ChargeIssued**
- **Trigger:** the issue job (UC-113), the recovery issue on suspension, "Reativar assinatura" (UC-134), a plan-change re-issue (UC-136), an annual add-on (UC-145, slice H), or a provider-generated charge mirrored from the webhook (UC-143, slice F2) — **only after** the provider call succeeds (`provider_creation_status = READY`)
- **Data:** `chargeId`, `kind` (`PERIOD` | `RECOVERY`; `ADDON` is slice H, not built), `dueDate`, `amountMinor`, `currency`, `paymentUrl`, `recipientEmail?` *(built, M26-S05: raised by `Charge.markCreationReady`, only while the charge is still open, so a charge already `PAID` or `CANCELED` when the provider call returns gets its provider fields but no `ChargeIssued`)*
- **Consumers:** Notification (invoice email; consumer `send-charge-issued-notification`); `audit-log`

#### **ChargePaid**
- **Trigger:** the first of the provider's paid signals for a charge (webhook, reconcile or on-demand refresh; UC-114)
- **Data:** `chargeId`, `amountMinor`, `currency`, `method` (`CARD` | `PIX` | `BOLETO`; `null` only when the provider reported none for a paid charge), `paidAt`, `receiptUrl?`, `recipientEmail?`, `exempt?`, `purging?` *(built, M26-S04: raised once by `Charge.markPaid`, so a repeated paid signal raises none, and drained into the outbox by the charge repository in the transaction of the write. `exempt` was added in M26-S20: the subscription's flag read under its lock in the transaction that applies the payment. A payment can reach an exempt tenant only through the race with the operator's exemption (an invoice already payable at the provider); the event is still published, so the payment keeps its audit record, and the receipt consumer sends nothing when `exempt` is true. Absent on an event written before it existed: not exempt. `purging` was added in M27-S03b: true when the subscription had a purge requested when the payment was applied (a late payment is recorded and the purge goes on); the event then carries `receiptUrl: null` and `recipientEmail: null`, the audit log still records it and the receipt consumer sends nothing: the Notification gate drops the delivery for a purging tenant (`skipWhenPurging`, M27-S21) before the handler runs, so no `notification_logs` row is written either. Absent: not purging; `eventVersion` stays 1)*
- **Consumers:** Notification (receipt; consumer `send-charge-paid-notification`); `audit-log`

#### **SubscriptionPastDue**
- **Trigger:** a `PERIOD` charge of an `ACTIVE` subscription went `OVERDUE` (status sweep, UC-115) *(built, M26-S06: raised by `Subscription.markPastDue`; `suspendsAt` is the end of the grace, the operator's `graceUntil` when one is set)*
- **Data:** `subscriptionId`, `pastDueSince`, `suspendsAt`, `recipientEmail?`
- **Consumers:** Notification (dunning; consumer `send-subscription-past-due-notification`); `audit-log`

#### **SubscriptionSuspended**
- **Trigger:** the sweep (`NON_PAYMENT`, `CANCELED`), a full refund/lost chargeback (`PAYMENT_REVERSED`), an immediate cancel (reason `CANCELED`, raised together with `SubscriptionCancelled`), the manager's discard of a never-paid tenant (UC-141: reason `SELF_DISCARD`, M27-S16b; a tenant already suspended for `NON_PAYMENT` or `CANCELED` keeps its `suspended_at` and the event is raised again for the reason change, with no recipient), or the operator (`OPERATOR`; never for an `exempt` tenant, `BILLING_EXEMPT_PROTECTED`). *Built in M25-S15b for the operator path: raised by the aggregate when it becomes `SUSPENDED` and drained into the outbox by the subscription repository, in the transaction of the state change. An operator suspend of a tenant already suspended, for any reason, changes nothing: no reason change, no audit row, no event.*
- **Data:** `subscriptionId`, `reason` (`NON_PAYMENT` | `CANCELED` | `PAYMENT_REVERSED` | `OPERATOR` | `SELF_DISCARD`; the list is `BILLING_SUSPENSION_REASONS` in `@ikaro/types`. `SELF_DISCARD` (M27-S16b, UC-141) sends no suspension e-mail and raises no booking `TenantUnavailable` notices, and its `purgeAt` is `suspendedAt + 24 h`), `suspendedAt`, `purgeAt`, `recipientEmail?` (added in M26-S03; `null` when unset or for an exempt subscription)
- **Consumers:** Notification (consumer `send-subscription-suspended-notification`, built in M26-S12: the billing email — suppressed for reason `CANCELED`, where the `SubscriptionCancelled` email is the one manager email —); Booking (consumer `fan-out-tenant-unavailable-notice`, built in M25-S28: for the reasons `OPERATOR` / `NON_PAYMENT` / `PAYMENT_REVERSED` only, it publishes one `TenantUnavailableNoticeDue` command per logged-in customer with an approved booking still ahead, which Notification turns into one reason-neutral email each; declared `skipWhenSuspended: false`); hotsite revalidation (Platform, consumer `revalidate-hotsite-on-suspension`, `IFrontendRevalidationPort.revalidate(slug)`, built in M25-S25: best effort, never throws into the bus, declared `skipWhenSuspended: false`); `audit-log` (the access cache is not an event consumer: the use case that changes the state invalidates it best-effort after commit, on its own instance)

#### **SubscriptionReactivated**
- **Trigger:** a recovery charge was paid, an `exempt` flag was set on a suspended tenant, or an `OPERATOR` suspension was lifted (`unsuspend`). *Built in M25-S15b for the operator paths (`unsuspend` and setting `exempt` on a suspended tenant); its consumers so far are `audit-log` (`BillingAuditLogHandler`) and, since M25-S25, Platform's hotsite revalidation (`revalidate-hotsite-on-reactivation`), and, since M26-S12, Notification's `send-subscription-reactivated-notification` (see Consumers).*
- **Data:** `subscriptionId`, `reactivatedAt`, `suspendedAt` (the start of the suspension being closed; lets a consumer pair the reactivation with its suspension without reading Billing); `recipientEmail?` (added in M26-S03); `exempt` (boolean, added in M26-S03: `true` only when the reactivation is the operator making the tenant exempt, UC-137 A3)
- **Consumers:** Notification (consumer `send-subscription-reactivated-notification`, built in M26-S12; skips the email and writes no log row when `exempt` is `true`: an exempt tenant is never emailed about billing, and a `null` `recipientEmail` alone means "no billing email set", which falls back to the managers); hotsite revalidation (Platform, consumer `revalidate-hotsite-on-reactivation`, built in M25-S25, same use case and rules); `audit-log` (the access cache is invalidated by the state-changing use case, not by a consumer)

#### **SubscriptionCancelled**
- **Raised by (built, M26-S20):** `Subscription.scheduleCancel` (`immediate: false`, `cancelAt` = the end of the last paid period) and `Subscription.cancelNow` (`immediate: true`, `cancelAt` = now, together with `SubscriptionSuspended` reason `CANCELED`), inside `CancelSubscriptionUseCase`'s transaction. Undoing a scheduled cancel (reactivate) raises no event.
- **Trigger:** the manager cancels (UC-133); an immediate cancel also raises `SubscriptionSuspended` with reason `CANCELED`
- **Data:** `subscriptionId`, `cancelAt`, `immediate`, `recipientEmail?`
- **Consumers:** Notification (to the billing email, else all managers; consumer `send-subscription-cancelled-notification`); `audit-log`

#### **PlanChanged**
- **Trigger:** the manager saves a plan (UC-136), switches cycle (UC-144, slice H) or adds an annual add-on (UC-145, slice H)
- **Data:** `subscriptionId`, `recipientEmail?`, `effectiveFrom` (`null` for a selection saved while suspended: it takes effect at the reactivation payment, UC-136 A14), `cycle`, `nextCycle?`, `nextCycleFrom?` *(`nextCycle` / `nextCycleFrom`: slice H, not built; not in the class today)*, `newTotalMinor` (total in the chosen cycle), `currency` (of `newTotalMinor`, so the email formats it from event data alone; M26-S12), `added[]`, `removed[]` (each item is `{ featureKey, tier }`)
- **Raised by:** `Subscription.recordPlanChanged` inside `SavePlanUseCase`'s transaction (M26-S19b), so it drains with the subscription `save()`; a save that changes nothing raises nothing, and the paid-charge alignment (a payment on a charge a save cancelled) never raises it. `added[]` / `removed[]` are the delta against the previously effective-or-scheduled selection (a tier change is one `removed` and one `added`; withdrawing a scheduled removal reads as `added`).
- **Consumers:** Notification (to the billing email, else the managers; consumer `send-plan-changed-notification`); Platform (consumer `revalidate-hotsite-on-plan-change`, `skipWhenSuspended: false`: refreshes the tenant's public pages on every `PlanChanged`, because a saved BOOKING cap changes the booking window the manifest carries); `audit-log`

#### **BillingReminderDue** *(a Command — see the note below the Billing events; not an audited domain event)*
- **Trigger:** the daily reminders job (UC-139), once per milestone, deduped by `(subscription, kind, daysOffset, chargeId)`
- **Data:** `subscriptionId`, `kind` (`PLAN_CONFIRMATION` | `TRIAL_ENDING` | `CHARGE_DUE_SOON` | `CHARGE_OVERDUE` | `RECOVERY_CHARGE_OPEN`), `daysOffset`, `chargeId?`, `paymentUrl?`, `recipientEmail?`, and (M26-S09) `dueDate?`, `trialEndsOn?`, `suspendsOn?` (local `YYYY-MM-DD` in the subscription's timezone), `amountMinor?`, `currency?`. Every `?` means "may be null". Notification has no Billing read port, so the copy's dates and amount come from these fields. Only `subscriptionId`, `kind`, `daysOffset` and `chargeId` are in the `dedup_key`.
- **`daysOffset` (a non-negative day count from the kind's anchor) and which fields each kind fills:**

  | `kind` | `daysOffset` | Anchor | `chargeId` | Fields filled besides `subscriptionId`, `kind`, `daysOffset`, `recipientEmail` |
  |---|---|---|---|---|
  | `PLAN_CONFIRMATION` | 10, 7, 4 | days **before** the local trial end date | always `null` | `trialEndsOn` |
  | `TRIAL_ENDING` | 7, 3, 0 | days **before** the local trial end date | always `null` | `trialEndsOn`; `dueDate`, `amountMinor`, `currency`, `paymentUrl` when the first invoice exists |
  | `CHARGE_DUE_SOON` | 3 | days **before** the due date | the charge | `dueDate`, `amountMinor`, `currency`, `paymentUrl?` |
  | `CHARGE_OVERDUE` | 1, 3, 7, 12 | days **after** the due date | the charge | `dueDate`, `amountMinor`, `currency`, `paymentUrl?`; `suspendsOn` only at 12 |
  | `RECOVERY_CHARGE_OPEN` | 3, 8, 14 | days **since issue** (issue date = due date − 7; 8 and 14 are the "1 and 7 days after due") | the charge | `dueDate`, `amountMinor`, `currency`, `paymentUrl?` |

  The trial kinds carry no `chargeId` so a retried run after the first invoice appeared cannot mint a second key for the same milestone. They are keyed on the local trial end date instead (the `dedup_key` tail is `chargeId`, else `trialEndsOn`, else `none`), so a second trial on the same subscription (exempt, then cleared, which keeps the subscription id) is reminded again under its own keys while a retry inside one trial still collapses.
- **Consumers:** Notification (consumer `send-billing-reminder-notification`, built in M26-S12, which also creates the topic: dunning email, one template key per kind). **Freshness is Billing's job:** Billing re-checks "charge still open" and "tenant not exempt" immediately before writing the outbox row; Notification does no re-check and has no read port into Billing. A small stale window is accepted and the copy is tolerant

#### **SubscriptionPriceChangeAnnounced**
- **Trigger:** the operator schedules a list-price change (UC-112; **published by M26-S38**: `Subscription.announcePriceChange`, raised for each affected tenant and sent to the outbox with one multi-row insert per page of 500 tenants, in the transaction that writes the versions, never dispatched inline: the sweep delivers). **One event per affected tenant per adjustment** (the envelope requires a `tenantId`, so a platform-wide change fans out per tenant); a tenant with five changed features gets one email
- **Data:** `changes[]` (`featureKey`, `tier`, `cycle`, `oldAmountMinor`, `newAmountMinor`) limited to the features this tenant actually has, `currency`, `effectiveFrom`, `firstAffectedDueDate`, `newMonthlyTotalMinor` (or the annual total), `batchId?`, `recipientEmail?`
- **Consumers:** Notification (to the billing email, else the managers; consumer `send-price-change-announced-notification`); `audit-log`

#### **TenantPurgeWarning** *(M27 — class built M27-S02 (`contexts/billing/domain/events/tenant-purge-warning.event.ts`, audit-log line in `BillingAuditLogHandler`); the emitter is the daily sweep (`SweepTenantPurgeUseCase`, built M27-S22), raised by `Subscription.markPurgeWarned`; the notification template key, its mapping and both locale entries already exist from M26-S11)*
- **Trigger:** the daily purge sweep, once per suspension, seven days before the clean-up deadline (UC-132, M27-S22); it sets `purge_warning_7_sent_at` and enqueues the event in the same transaction, and the mark is cleared on reactivation. There is no 30-day warning.
- **Data:** `subscriptionId`, `suspensionReason`, `daysBefore` (always 7), `purgeAt` (the effective purge date: the later of the nominal deadline and the mark plus seven days), `recipientEmail?`. The e-mail renders `purgeAt` as the `purgeDate` template variable, with one text for every suspension reason (settle the payment, or contact support when Ikaro suspended the account).
- **Consumers:** Notification (`{ skipWhenSuspended: false, skipWhenPurging: true }`, billing email else managers; consumer `send-tenant-purge-warning-notification`) and audit-log. The `skipWhenPurging` gate drops the event once a purge is requested, and the use case sends only while `TenantAccessPort.getAccess()` still answers `operational: false`, so a tenant reactivated or paid since the mark gets no e-mail. There is no receipt event back to Billing: the mark means the warning was handed to Notification, whose ordinary retry delivers it, and a failed send logs `notification_purge_warning_failed` for an operator alert.

#### **TenantPurgeRequested** *(M27 — class built M27-S02 (`src/shared/purge/events/`, audit-log line in `BillingAuditLogHandler`); emitted by `TenantPurgeRequesterService` (M27-S13), called by the operator delete (`OperatorDeleteTenantUseCase`, M27-S17) and the daily sweep (`SweepTenantPurgeUseCase`, M27-S22))*
- **Trigger:** admission for `SUSPENSION_AGE`, `SELF_SERVICE_DISCARD` (requested by the daily sweep 24 hours after a manager's discard, which is itself a `SubscriptionSuspended` with reason `SELF_DISCARD`) or `OPERATOR_REQUEST` (a tenant is always suspended for at least 24 hours first), or a retry/repair before eight steps. Enqueue atomically with the admission or recovery decision. The transport dispatches after commit. A participant that reaches its time budget with work left republishes this event as a fresh envelope in the same transaction as its checkpoint (M27-S04 continuation); the other participants replay their stored result.
- **Data:** `purgeJobId`, `reason` (`tenantId` is the envelope's own field; participants echo `purgeJobId` in `TenantPurgeContextCompleted`)
- **Consumers:** BOOKING, CUSTOMER, STAFF, LOYALTY, NOTIFICATION, BILLING, STORAGE (Platform) and PROVIDER (Billing). Each uses `skipWhenSuspended: false` and durable work keyed by tenant, job and participant. Platform root waits for the second phase. Billing owns the audit subscription.

#### **TenantPurgeContextCompleted** *(M27 — class built M27-S02 (`src/shared/purge/events/`, audit-log line in `BillingAuditLogHandler`); the emitters are each participant's story)*
- **Trigger:** a participant verified its final postconditions and persisted the result together with the completion outbox intent, or replays that result during recovery.
- **Data:** `purgeJobId`, `participant` (`BOOKING` | `CUSTOMER` | `STAFF` | `LOYALTY` | `NOTIFICATION` | `PLATFORM` | `BILLING` | `STORAGE` | `PROVIDER`), `completedAt`, `counts` (per-table deleted rows, no personal data; stored under the `counts` key of `tenant_purge_steps.metadata` and summed into diagnostics), optional free-form plain-object `metadata` the participant defines (PROVIDER warning and unresolved charge IDs; stored under the `metadata` key)
- **Consumers:** Billing's purge coordinator (consumer `billing-tenant-purge-step-recorder`), which records the completion under the job row lock; the transaction that records the eighth completion (every participant except PLATFORM) publishes `TenantPurgeRootRequested`, and PLATFORM's completion completes the job; `audit-log` (`BillingAuditLogHandler` records purge request/completion events as the purge coordinator, so a participant context needs no audit line of its own for it)

#### **TenantPurgeRootRequested** *(M27 — class built M27-S02 (`src/shared/purge/events/`, audit-log line in `BillingAuditLogHandler`); emitted by `RecordTenantPurgeStepUseCase`, M27-S13, with the eighth non-root step; the Platform consumer `TenantPurgeRootRequestedPlatformHandler` (consumer `purge-tenant-root-platform`, `PurgeTenantRootUseCase`, in `PlatformPurgeModule`) is built, M27-S14)*
- **Trigger:** Billing recorded the eighth `TenantPurgeContextCompleted` (every participant except PLATFORM), or an operator retried a job with eight steps recorded (UC-149); published once per job. Phase PLATFORM, at its time budget, republishes this event as a fresh envelope in the same transaction as its checkpoint (M27-S04 continuation).
- **Data:** `purgeJobId`
- **Consumers:** Platform (its own data, then the `tenants` row and the slug last, then it publishes its ninth `TenantPurgeContextCompleted`; the handler declares `{ skipWhenSuspended: false }`); `audit-log` (`BillingAuditLogHandler`)
- **Failure:** native push DLQs are for operator inspection. A permanent participant error (foreign key, check, unique, not-null or data error) marks the job FAILED under B-J1 through a port Billing implements; a transient error is retried by Pub/Sub redelivery; a stall is shown on read and retried by hand (UC-149, M27-S15), with no monitor. Request, root, completion, continuation and retry intents are written via transactional outbox. Replay uses fresh event IDs and preserved job/participant results.

> **`BillingReminderDue` and the command precedent:** the booking reminders (`BookingReminderDue` …) are `domain/commands/` classes, not events. `BillingReminderDue` follows the same cron-published-trigger shape; it is declared as a `domain/commands/` class (published through the outbox with a business `dedup_key`), not a domain event; its name, payload and Notification consumer are fixed here.

---

## Event Publishing & Consumption

- **Transport:** technology-agnostic `IEventBus` port. Local dev: GCP Pub/Sub Emulator (Docker). Production: GCP Pub/Sub (managed). Swappable to SQS/Kafka via a new adapter — domain code never changes.
- **Delivery semantics:** at-least-once. **All consumers MUST be idempotent** (deduplicate by `eventId`).
- **Every domain event has an `audit-log` consumer (M23-S36).** Each context owns one thin `<Context>AuditLogHandler` (`BookingAuditLogHandler`, `LoyaltyAuditLogHandler`, `StaffAuditLogHandler`, `PlatformAuditLogHandler`, `BillingAuditLogHandler`) (each extends `AuditLogHandlerBase`, which owns the constructor, logger and `handle()`) that subscribes with `<Event>.name` and `LogDomainEventUseCase.CONSUMER_NAME` (`audit-log`) and calls the shared `LogDomainEventUseCase` (`src/shared/application/use-cases/`). It claims the `eventId` in `shared.inbox` and writes one log line with the envelope fields only (`eventId`, `eventName`, `tenantId`, `occurredAt`, `correlationId`) — never `data`, which can carry customer contact details. It is not a persisted audit trail. It is also what gives every event a real Pub/Sub topic, so a new `DomainEvent` class must be added to its context's handler: `architecture-check`'s `domain-event-audit-coverage` detector fails CI otherwise. Commands (`BookingReminderDue` and the other `domain/commands/` classes), `cron-*` triggers and `dead-letter` are not domain events and get no `audit-log` subscription. Other consumers (`notification`, loyalty, `availability-alert-matching`, …) subscribe separately and are unaffected.
- **Operational (non-business) consumers, by `CONSUMER_NAME`** (each is a thin handler that calls one use case or job; all are in the `*-trigger.handler.ts` / `*.handler.ts` files under the owning context's `infrastructure/events/`, found with `grep -rn "CONSUMER_NAME =" apps/backend/src`):
  - **Cron-topic triggers** (a Cloud Scheduler job publishes to a `cron-*` topic, see `infra/terraform/pubsub-catalog.json` and `docs/API_CONTRACTS.md` cron routes): Booking — `booking-reminder`, `booking-admin-schedule-reminder`, `booking-hold-expiry`, `recurring-schedule-approval-expiry`, `recurring-schedule-renewal-reminder`, `resource-occupancy-retention-purge`, `availability-alert-sweep`, `availability-alert-expiry`; Loyalty — `loyalty-expire-points`, `loyalty-notify-expiring-points`; Platform — `chatbot-retention-purge`, `chatbot-balance-poll`, `lead-form-retention-purge`; Billing — `billing-issue-next-charges` (on `cron-billing-issue-charges`, built M26-S05), `billing-status-sweep` (on `cron-billing-status-sweep`, built M26-S06), `billing-reconcile` (on `cron-billing-reconcile`, built M26-S07), `billing-self-heal` (on `cron-billing-self-heal`, built M26-S08), `billing-reminders` (on `cron-billing-reminders`, built M26-S09), `billing-provider-events-purge` (on `cron-billing-provider-events-purge`, built M26-S10); `billing-tenant-purge` (on `cron-billing-tenant-purge`, built M27-S23); Shared — `outbox-relay`.
  - **Business-event reactions that are not in the per-event consumer lists above:** `cascade-staff-deactivation` (Booking, consumes `StaffDeactivated`), `create-initial-manager` (Staff, reacts to `TenantProvisioned`; this is the name the use case records in the inbox, while the handler subscribes under the consumer name `staff`), `notification-template-seed` (Notification, `TenantProvisioned`), `create-trial-subscription` (Billing, `TenantProvisioned`; built in M25-S11), and the `SubscriptionSuspended` / `SubscriptionReactivated` reactions of other contexts: `revalidate-hotsite-on-suspension` / `revalidate-hotsite-on-reactivation` (Platform; built in M25-S25) and, for the reason-neutral customer notice (M25-S28), `fan-out-tenant-unavailable-notice` (Booking, consumes `SubscriptionSuspended` and raises `TenantUnavailableNoticeDue`) followed by `notify-customer-tenant-unavailable` (Notification, consumes that command); both declare `skipWhenSuspended: false`. Loyalty has no reaction: points keep expiring while a tenant is suspended (M25-S27 decision, `docs/DOMAIN_MODEL.md` § Expiration window). The purge consumers are `purge-tenant-{booking,customer,staff,loyalty,notification,billing,provider,storage}` (on `TenantPurgeRequested`), `purge-tenant-root-platform`, and `billing-tenant-purge-step-recorder` (on `TenantPurgeContextCompleted`).
  - **Dead-letter monitor:** `monitor` (`DeadLetterHandler`, Notification) logs every message that reaches a dead-letter topic; the operator procedure is `docs/RUNBOOKS.md` § A message landed in a dead-letter topic.
- **Ordering:** not guaranteed across events. Consumers MUST tolerate out-of-order delivery and must not assume an earlier lifecycle event was already processed.
  - **Delivery gates:** the booking-domain Notification consumers (booking, recurring, alert, reminder and resource notices), the `availability-alert-matching` subscriptions and the points-expiring e-mail declare `skipWhenSuspended: true` (dropped, never replayed). The billing e-mails, `StaffInvited`, the `TenantProvisioned` reactions, `cascade-staff-deactivation`, the tenant-unavailable fan-out and notice, and loyalty completion declare `skipWhenPurging: true`. Audit-log and purge consumers always run.
- **Transactional outbox (`shared.outbox` + relay, TD24):** event publication for aggregate-driven events is transactional with the state change that produced it — the 9 event-emitting aggregates' repositories (`Booking`, `RecurringBookingSchedule`, `AvailabilityAlert`, `FutureCommitmentException`, `Staff`, `Tenant`, `LeadFormSubmission`, and Billing's `Subscription` and `Charge`) drain `clearDomainEvents()` into `shared.outbox` inside the same transaction as the business write (TD24-S02). A relay then delivers each row via Pub/Sub — inline immediately after commit on the happy path, with a scheduled sweep (`SKIP LOCKED`, every 5 min) as the durability guarantee if the inline attempt fails or the process crashes between commit and publish. End-to-end guarantee: **at-least-once delivery, exactly-once effect for idempotency-safe consumers** — dedup at both edges (`dedup_key` producer-side via `UNIQUE` + `ON CONFLICT DO NOTHING`, `eventId` consumer-side via `shared.inbox`). Notification's multi-recipient dispatch claims one `shared.inbox` row per recipient (`(eventId, type:channel:recipient)`), so a retry after a partial failure re-sends only to the recipients that failed (`td/TD08-AUDIT-REMEDIATION-BACKLOG.md` AUD-004 item 3, done). The 7 `Command` classes (the cron-published `BookingReminderDue`, `BookingReminderDueToday`, `AdminDailyScheduleReminder`, `PointsExpiringSoon`, `RecurringScheduleRenewalDue` and `BillingReminderDue`, the last one written per subscription in its own short transaction, M26-S09; and `TenantUnavailableNoticeDue`, raised by a `SubscriptionSuspended` reaction) publish through `OUTBOX_PUBLISHER` too, wrapped in a per-tenant-batch transaction (TD24-S03) — every publish site in the system goes through the same durable path now. Other command `dedup_key`s: `BookingReminderDue:{tenantId}:{bookingId}:{localDate}`, `BookingReminderDueToday:{tenantId}:{bookingId}:{localDate}`, `AdminDailyScheduleReminder:{tenantId}:{localDate}`, `PointsExpiringSoon:{tenantId}:{customerId}:{runDate}`, `BillingReminderDue:{tenantId}:{subscriptionId}:{kind}:{daysOffset}:{chargeId|trialEndsOn|none}`. See `docs/DATABASE_SCHEMA.md` § Event Publishing for the full design, its `Schema: shared` section for the table shapes, and `docs/ENGINEERING_RULES_BACKEND.md` § Aggregate domain events → outbox (repo auto-flush) for the repository auto-flush rule.

---

## Event Versioning

Add fields freely (consumers ignore unknown fields) — this is the repo practice, e.g. `TenantProvisioned` gained `countryCode` and `registrationId` for Billing without a new version. A breaking change (a renamed or removed field) bumps `eventVersion` **for documentation only**:

```
BookingRequested.v1 → BookingRequested.v2  (e.g. renamed or removed field)
```

**The bus never reads `eventVersion`.** Routing is by `eventName` alone: `IEventBus.subscribe(eventName, handler, consumerName, options?)` has no version parameter (the optional `options` is a per-subscription delivery policy, `skipWhenSuspended` / `requires` / `skipWhenPurging`, see `docs/ENGINEERING_RULES_BACKEND.md` § Billing (partly built) — provider webhooks, the access port, gated subscriptions and trigger jobs), so there is no per-version subscription and no fan-out to consumer versions. A consumer must therefore tolerate both the old and the new payload shape during a rolling deploy (old and new code run side by side, and in-flight outbox rows keep their stored payload). A genuinely incompatible change means publishing a differently named event.
