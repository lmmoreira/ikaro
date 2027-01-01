# Bounded Contexts & Communication - Ikaro

> **When to load:** deciding how one bounded context talks to another (events, BFF orchestration or a port), or checking context ownership, the isolation contract or an allowed cross-context edge; aggregate shapes are in `docs/DOMAIN_MODEL.md`, event payloads in `docs/DOMAIN_EVENTS.md`.
> **Tags:** backend, events

This document describes how the independent bounded contexts in Ikaro interact and communicate, ensuring loose coupling and high cohesion, **while maintaining complete tenant isolation**.

---

## Multi-Tenancy Architecture

### **Tenant Isolation Principle**

Every bounded context is **tenant-scoped**. No context can ever access or modify data from another tenant (the tree shows examples, not the full list: Platform and Billing are contexts too):

```
Tenant A (AutoWash Pro)
├── Booking Context (Tenant A's bookings only)
├── Customer Context (Tenant A's customers only)
├── Loyalty Context (Tenant A's loyalty records only)
├── Notification Context (Tenant A's emails only)
└── Staff Context (Tenant A's staff only)

Tenant B (SuperClean)
├── Booking Context (Tenant B's bookings only)
├── Customer Context (Tenant B's customers only)
├── Loyalty Context (Tenant B's loyalty records only)
├── Notification Context (Tenant B's emails only)
└── Staff Context (Tenant B's staff only)

NEVER: Tenant A's Booking Context talks to Tenant B's data
NEVER: Queries cross tenant boundaries
NEVER: Events leak between tenants
```

### **Data Filtering Pattern**

Every query is filtered by tenant:
```sql
-- Correct (tenant-scoped)
SELECT * FROM bookings WHERE tenant_id = ? AND status = 'APPROVED'

-- Wrong (crosses tenant boundary - never allowed)
SELECT * FROM bookings WHERE status = 'APPROVED'  -- No tenant_id filter!
```

### **Event Isolation Pattern**

Events include tenantId and are only processed within tenant:
```
Event: BookingRequested (tenantId: "tenant1", ...)
↓
Event Bus (in-memory or pub/sub)
↓
Notification Context subscribes: 
  "If BookingRequested and tenantId = 'tenant1', send email"
  
(Never processes BookingRequested from 'tenant2')
```

---

## Context Map (Tenant-Scoped)

```
┌────────────────────────────────────────────────────────────────────────┐
│                           Ikaro System                               │
├────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  ┌───────────────────────────────────────────────────────────────────┐ │
│  │                      BOOKING CONTEXT  (Core)                      │ │
│  │  Aggregates: Booking (root + BookingLine), Service,               │ │
│  │             ScheduleClosure, ScheduleOpening, Resource,           │ │
│  │             RecurringBookingSchedule, AvailabilityAlert,          │ │
│  │             FutureCommitmentException (M21-M23)                   │ │
│  │  Published: BookingRequested, BookingApproved, BookingRejected,   │ │
│  │             BookingInfoRequested, BookingInfoSubmitted,           │ │
│  │             BookingCompleted, BookingCancelled, BookingRescheduled,│ │
│  │             BookingNoShow, RecurringBookingSchedule*,             │ │
│  │             AvailabilityAlert*, FutureCommitmentException*,       │ │
│  │             ResourceDeactivationImpactRaised,                     │ │
│  │             BookingResourceReassigned,                            │ │
│  │             BookingReminderDue(Today) / AdminDailyScheduleReminder│ │
│  │             (commands, not events)                                │ │
│  │  Consumes:  StaffDeactivated (Staff),                             │ │
│  │             TenantProvisioned (Platform),                         │ │
│  │             SubscriptionSuspended (Billing)                       │ │
│  └──────────┬──────────────────────────────────────────┬─────────────┘ │
│             │ BookingCompleted only                    │ most events    │
│             ▼                                          ▼               │
│  ┌──────────────────────┐              ┌───────────────────────────┐  │
│  │   LOYALTY CONTEXT    │              │   NOTIFICATION CONTEXT    │  │
│  │   (Supporting)       │              │   (Supporting)            │  │
│  │                      │              │                           │  │
│  │  Aggregates:         │              │  Aggregates:              │  │
│  │  - LoyaltyEntry      │              │  - NotificationTemplate   │  │
│  │  - LoyaltyBalance    │              │  - NotificationLog        │  │
│  │  - LoyaltyRedemption │  ServicePointsEarned, PointsExpiringSoon │  │
│  │  Published:          │──────────────►                           │  │
│  │  - ServicePointsEarned              │  Sends email via          │  │
│  │  - PointsExpiringSoon│              │  IEmailSender port        │  │
│  │                      │              │  (Brevo prod /            │  │
│  │                      │              │   Mailhog local)          │  │
│  └──────────────────────┘              │                           │  │
│                                        └───────────────────────────┘  │
│                                                                          │
│  ┌──────────────────────┐  ┌────────────────────┐  ┌───────────────┐  │
│  │   CUSTOMER CONTEXT   │  │   STAFF CONTEXT    │  │PLATFORM CONTEXT│ │
│  │   (Supporting)       │  │   (Supporting)     │  │(Foundational) │  │
│  │                      │  │                    │  │               │  │
│  │  Aggregates:         │  │  Aggregates:       │  │  Aggregates:  │  │
│  │  - Customer (root)   │  │  - Staff (root)    │  │  - Tenant     │  │
│  │    (multi-tenant)    │  │    (multi-tenant)  │  │  - Hotsite-   │  │
│  │                      │  │                    │  │    Config     │  │
│  │  Only purge events   │  │  Published:        │  │               │  │
│  │  (passive context)   │  │  - StaffInvited    │  │  Published:   │  │
│  └──────────────────────┘  │  - StaffActivated  │  │  - TenantProv.│ │
│                             │  - StaffDeactivated│  │  - LeadForm-  │ │
│                             └────────────────────┘  │    Submission-│ │
│                                                      │    Received   │ │
│                                                      └───────────────┘ │
│                                                                          │
│  ┌───────────────────────────────────────────────────────────────────┐ │
│  │          BILLING CONTEXT  (Supporting, 7th; Stripe/US: M28)        │ │
│  │  Aggregates: Subscription (+ items), BillingAccount, Charge        │ │
│  │             (+ lines), FeaturePrice (+ versions, platform-wide)    │ │
│  │  Published: ChargeIssued, ChargePaid, Subscription*, PlanChanged,  │ │
│  │             BillingReminderDue, TenantPurge*                       │ │
│  │  Consumes:  TenantProvisioned (Platform), TenantPurgeRequested,    │ │
│  │             TenantPurgeContextCompleted                            │ │
│  │  Implements the shared TenantAccessPort                            │ │
│  └───────────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────┘
```

**Edges the diagram does not draw (verified against the subscribers):** Staff consumes `TenantProvisioned` (creates the first MANAGER); Platform consumes `SubscriptionSuspended` / `SubscriptionReactivated` / `PlanChanged` from Billing (hotsite revalidation only); Notification consumes the Billing events (billing emails). The tenant purge (M27, built) adds: Billing's coordinator publishes `TenantPurgeRequested` and `TenantPurgeRootRequested` and consumes `TenantPurgeContextCompleted`; the daily sweep and the operator delete request purges (the manager's discard only suspends, and the sweep requests the purge 24 h later); every context consumes `TenantPurgeRequested` as a participant; the sweep emits `TenantPurgeWarning`, which Notification emails.

**Not pictured — `shared.outbox`/`shared.inbox` are transport infrastructure, not a context (TD24):** the diagram above shows the 7 bounded contexts (Billing, § 7, is the 7th); the transactional outbox (publish-side durability) and shared inbox (consume-side idempotency) that carry every event between them are deliberately absent from it — they're the same category as Pub/Sub itself, a cross-cutting mechanism every context's events flow through, not a further business capability with its own aggregates. See `docs/ARCHITECTURE.md` §Communication Patterns and `docs/DOMAIN_EVENTS.md`.

---

## Context Descriptions

> The Billing context drawn in the diagram above is built (§ 7), except the second provider, Stripe / US (M28): its `billing` schema, the `FeaturePrice`, `Subscription` and `BillingAccount` aggregates with their repositories, and the price-list read use cases exist (M25-S03, S04, S08); built so far are also the two events `SubscriptionSuspended` / `SubscriptionReactivated`, the operator, access, registration and non-production dev-clock routes, the trial handler on `TenantProvisioned` and the `TenantAccessPort` read; the `Charge` aggregate, the `ProviderEvent` inbox and their repositories are built too (M26-S02), as are the use cases that issue, pay, sweep, reconcile and self-heal charges and subscriptions, the six cron triggers (issue, status sweep, reconcile, self-heal, reminders, provider-events purge), the remaining events with their nine Notification handlers and the manager-facing routes (`billing.controller.ts`); also built are the plan save and trial confirm (M26-S19b), cancel and reactivate (M26-S20) and the real Asaas adapter (M26-S37). Contexts **1–5** are described below. **§ 6. Platform Context (Foundational Domain)** is further down, after *Deployment & CI/CD Implications* — it was added later and was not moved here. Use the heading `6. Platform Context` to find it. **§ 7. Billing Context (Supporting Domain)** follows Platform, directly before *Future Scaling*.

### **1. Booking Context (Core Domain, Tenant-Scoped)**

**Purpose:** The heart of Ikaro. Manages the complete booking lifecycle **for a specific tenant**.

> **Build status (as of M23):** the `Resource` aggregate and resource-scoped scheduling (M21), `Service.resourceRequirements`/`legs`, the availability engine and `resource_occupancy` (M22), and the appointment-family extensions of M23 — resource resolution, variable duration, intake/attendees, `RecurringBookingSchedule`, `AvailabilityAlert`, `FutureCommitmentException`, no-show — are **live**. Every M23 story is shipped except the two moved to M24 (S10, S15); see `plan/M23-MULTIVERTICAL-APPOINTMENT-BOOKING.md`. ⚠️ **PLANNED, NOT YET BUILT:** everything tagged `(M24 Cluster 4)` (classes/sessions, waitlists, in-person payments, `RecurringEnrollment`, `ClassAccessContract`) and `TenantSchedulingBootstrapped` / the onboarding bootstrap (UC-075, moved to M24-S21) — see `plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md`. Untagged content in this section is live MVP behavior.

**Owned Aggregates:**
- `Booking` (root) — a customer visit; parent of 1..N `BookingLine` child entities (tenant-scoped). The Booking aggregate enforces ≥1 line, snapshots line fields at request time, and computes `totalPrice` / `totalDurationMins` from its lines.
- `Service` — type of car wash offered (tenant-scoped). Edits to a service NEVER retroactively affect past bookings — the `BookingLine` snapshot is the source of truth for an existing booking.
- `ScheduleClosure` — blocks the schedule for a full day or a partial time window (tenant-scoped); optionally scoped to one `Resource` (M21 Cluster 1).
- `ScheduleOpening` — opens a normally-closed day (per `businessHours`) for a specific time window (tenant-scoped). Inverse of `ScheduleClosure`; optionally scoped to one `Resource` (M21 Cluster 1).
- `Resource` — generic bookable unit (`LOCATION`/`STAFF`/`ROOM`/`EQUIPMENT`), tenant-scoped. **Added M21 — Multi-Vertical Scheduling, Cluster 1 (Foundation).** A `STAFF`-type resource wraps an existing `Staff` row by reference; every tenant gets exactly one active `LOCATION` resource by migration backfill. See `docs/DOMAIN_MODEL.md` § Booking Context.
- `ServiceBookingIntakeSchema` — versioned per-service intake-question schema (M22).
- `RecurringBookingSchedule` — a fixed-term recurring private reservation (`PENDING_APPROVAL`/`ACTIVE`/`CANCELLED`/`ENDED`); its occurrences are ordinary bookings linked by `recurringScheduleId`. **M23 Cluster 3** (UC-070/071).
- `AvailabilityAlert` — a customer's "tell me when this opens" request, with an append-only notification-attempt history. **M23 Cluster 3** (UC-072/076).
- `FutureCommitmentException` — a manager-owned worklist entry for a future booking affected by a resource deactivation (`OPEN`/`RESOLVED`/`DISMISSED`). **M23 Cluster 3** (UC-073/077).

**Responsibilities:**
- Accept booking requests (guest & authenticated customers) for a specific tenant
- Validate calendar availability for that tenant only
- Manage approval/rejection workflow (tenant-scoped)
- Track booking state changes (tenant-scoped)
- Support cancellations with business rules (the tenant-scoped cancellation window, 48 hours by default, with a per-service override)
- Trigger workflow changes
- Publish a booking's service photo to the hotsite gallery (TD83): Booking checks it against the booking and writes that one public copy; hotsite configuration stays Platform's

**Database:** `booking` schema
- Tables: bookings, booking_lines, services, schedule_closures, schedule_openings, resources (M21 Cluster 1); service_resource_requirements(_pool), service_legs, service_leg_resource_requirements(_pool), service_class_resource_pool, service_booking_intake_schema, booking_attendees, booking_line_resource_assignments, resource_occupancy (M22 Cluster 2); recurring_booking_schedules(_resource_assignments), availability_alerts(_notification_attempts), future_commitment_exceptions, booking_quote_revisions, booking_status_transitions (M23 Cluster 3); *(planned, not built — M24 Cluster 4)* class_schedule_templates(_slots/_exceptions), class_sessions(_resources), class_session_bookings(_attendees/_transitions), class_session_payments, recurring_enrollments, class_access_contracts, guest_class_booking_email_verifications, guest_class_trial_redemptions (M24 Cluster 4)
- Every row has: `tenant_id` (required, indexed)
- Queries: Always filtered by `WHERE tenant_id = ?`

**Published Events** (every event carries `tenantId`, `eventId`, `occurredAt`, `correlationId`):
- `TenantPurgeContextCompleted` (purge participant) → consumed by Billing and the shared `audit-log` consumer
- `BookingRequested` → consumed by Notification and the shared `audit-log` consumer
- `BookingApproved` → consumed by Notification and the shared `audit-log` consumer
- `BookingRejected` → consumed by Notification, by Booking's own `availability-alert-matching` and by the shared `audit-log` consumer
- `BookingInfoRequested` (PENDING → INFO_REQUESTED) → consumed by Notification and the shared `audit-log` consumer
- `BookingInfoSubmitted` (INFO_REQUESTED → PENDING) → consumed by Notification and the shared `audit-log` consumer
- `BookingCompleted` → consumed by **Loyalty** (inserts LoyaltyEntry per line) and the shared `audit-log` consumer; **no Notification consumer** (a customer with an account gets the `ServicePointsEarned` email instead)
- `BookingCancelled` → consumed by Notification, by Booking's own `availability-alert-matching` and by the shared `audit-log` consumer
- `BookingRescheduled` → consumed by Notification, by Booking's own `availability-alert-matching` and by the shared `audit-log` consumer
- Cron-emitted reminder **commands** (not domain events — `booking/domain/commands/`): `BookingReminderDue`, `BookingReminderDueToday`, `AdminDailyScheduleReminder`, `RecurringScheduleRenewalDue` (M23-S21, the renewal reminder for an ending recurring schedule) → all consumed by Notification; and `TenantUnavailableNoticeDue` (M25-S28, raised by Booking from Billing's `SubscriptionSuspended`, one per affected customer; carries the customer id only) → consumed by Notification
- `RecurringBookingScheduleCreated`/`ApprovalRequested`/`Rejected`/`Ended` (M23 Cluster 3) → consumed by Notification
- `AvailabilityAlertCreated`/`Updated`/`Cancelled`/`Expired`/`Matched` (M23 Cluster 3) → `Matched` consumed by Notification; the rest only by the shared `audit-log` consumer
- `FutureCommitmentExceptionRaised`/`Resolved`/`Dismissed` (M23 Cluster 3) → only the shared `audit-log` consumer, by design. M23-S23 adds two events instead: `ResourceDeactivationImpactRaised` (one manager alert per deactivation) and `BookingResourceReassigned` (customer message on a reassign), each consumed by Notification and the shared `audit-log` consumer
- `TenantSchedulingBootstrapped` (UC-075, planned — M24-S21) → **no event class exists yet**
- `BookingNoShow` (M23 Cluster 3) → shared `audit-log` consumer (M23-S36), Notification (customer email) added by M23-S25; explicitly **not** consumed by Loyalty (no points for a no-show)
- **Planned, not built — the `ClassSession*`, `WaitlistPromoted` and `InPersonPayment*` events below have no event class in code yet (M24 Cluster 4):**
- `ClassSessionCancelled`, `ClassSessionBookingConfirmed`/`Waitlisted`/`Cancelled` (M24 Cluster 4) → consumed by Notification
- `WaitlistPromoted` (M24 Cluster 4) → consumed by Notification
- `ClassSessionBookingCompleted` (M24 Cluster 4) → consumed by **Loyalty** (inserts a `LoyaltyEntry` via `class_session_booking_id`) and Notification — the SESSION-family counterpart to `BookingCompleted`
- `ClassSessionBookingNoShow` (M24 Cluster 4) → consumed by Notification; explicitly **not** consumed by Loyalty
- `InPersonPaymentRecorded`/`Reversed` (M24 Cluster 4) → no consumers in MVP

> **Loyalty subscribes to `BookingCompleted` and, from M24 Cluster 4, `ClassSessionBookingCompleted`.** It does not consume any other Booking event.

**Consumed Events:**
- `TenantPurgeRequested` *(M27; UC-132, UC-141, UC-147)* → this context is a purge participant: it erases its own tenant data per `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` in bounded batches and then publishes `TenantPurgeContextCompleted` (handler declares a literal `{ skipWhenSuspended: false }`; see Communication Patterns § 1)
- `StaffDeactivated` (Staff Context) → UC-048, cascades to the wrapping `STAFF`-type `Resource` (M21 Cluster 1)
- `TenantProvisioned` (Platform Context) → creates the tenant's `LOCATION` resource (`create-tenant-location-resource`)
- `SubscriptionSuspended` (Billing Context) → `fan-out-tenant-unavailable-notice` (M25-S28) raises one `TenantUnavailableNoticeDue` command per logged-in customer with an upcoming approved booking, for the reasons `OPERATOR` / `NON_PAYMENT` / `PAYMENT_REVERSED` only; the subscription declares `skipWhenSuspended: false`
- Its own `BookingCancelled`/`BookingRejected`/`BookingRescheduled` (`availability-alert-matching`, M23-S07) and the `cron-reminders` trigger (alert sweep/expiry, recurring-schedule approval expiry, manual-approval booking hold expiry — TD51)

**Dependencies:**
- **Input:** Requires Customer data (optional), Staff data (optional) and Platform settings (booking window, business hours, hotsite booking picker) to validate - all tenant-scoped, read through the existing cross-context adapters (`booking-customer`, `booking-staff`, `booking-platform`; `architecture-policy.json` is the authority, including the `get-staff` edge used for actor names). Consumes `StaffDeactivated` and `TenantProvisioned` (see above).
- **Output:** Publishes tenant-scoped events

**Tech Stack:**
- Repository pattern (tenant-scoped queries)
- Domain services for business logic (availability check, cancellation-window rule)
- Event emitter to publish tenant-scoped events

**Tenant Isolation Guarantees:**
- ✓ Cannot query other tenant's bookings
- ✓ Cannot access other tenant's services
- ✓ Cannot view other tenant's schedule closures or openings
- ✓ Events are tagged with tenantId
- ✓ Staff member from Tenant A sees only Tenant A bookings

---

### **2. Loyalty Context (Supporting Domain, Tenant-Scoped)**

**Purpose:** Track points earned by customers for completed services, with per-tenant expiration, and allow admins to record point redemptions.

**Owned Aggregates:**
- `LoyaltyEntry` — one immutable row per booking line completion, **or, from M24 Cluster 4, per class-session-booking completion** (mutually exclusive source columns — `docs/DATABASE_SCHEMA.md`). Append-only. Never updated or deleted.
- `LoyaltyBalance` — running active point total per `(tenant_id, customer_id)`. O(1) reads. Updated atomically on earn, redeem, and expiry.
- `LoyaltyRedemption` — append-only audit record of each admin-recorded redemption.

**Responsibilities:**
- Listen to `BookingCompleted` from Booking Context. When the booking has a `customerId`, insert a `LoyaltyEntry` and increment `LoyaltyBalance` in one transaction.
- **M24 Cluster 4:** also listens to `ClassSessionBookingCompleted` — same insert-and-increment transaction, sourced from `class_session_booking_id` instead of `booking_line_id`. Not consumed for a guest attendee (no `customerId`) or a `NO_SHOW` outcome.
- Allow admin to record a redemption via `POST /v1/loyalty/redeem` — insert `LoyaltyRedemption` and decrement `LoyaltyBalance` atomically.
- On `BookingCompleted`, also settle a discount already applied with points (`discountByPoints`): decrement `LoyaltyBalance` and insert a `LoyaltyRedemption` in the same transaction as the earn. The handler is never gated by the tenant's suspension, so a discount already spent is still settled for a suspended tenant (`docs/BUSINESS_LOGIC_REFERENCE.md`).
- Run a **daily expiry cron** at 02:00 UTC: take every `loyalty_entries` row due since the sweep's stored watermark (`expiry_sweep_state`, moved only after a fully successful run) that is not yet in `balance_expiry_log` (not only the ones that expired that day, so a missed or failed run is caught up) and, per customer, in one transaction decrement `loyalty_balances.current_points` by the expired total (clamped to the balance) and record the entries in `balance_expiry_log`. Idempotent via `balance_expiry_log`. The sweep is system-wide and does not load the tenant, so points keep expiring while a tenant is suspended (M25-S27 decision, `docs/DOMAIN_MODEL.md` § Expiration window).
- Run a **weekly cron** (Mondays 06:00 UTC) to emit `PointsExpiringSoon` warnings for entries expiring within the next 7 days.

**Database:** `loyalty` schema
- `loyalty_entries` — INSERT-only, UNIQUE(tenant_id, booking_line_id)
- `loyalty_balances` — UNIQUE(tenant_id, customer_id); current_points CHECK >= 0
- `loyalty_redemptions` — INSERT-only
- `balance_expiry_log` — PK(entry_id), no `tenant_id` column — idempotency for cron
- `expiry_sweep_state` — PK(job_name), no `tenant_id` column — the sweep's watermark
- Event consumer dedup lives in `shared.inbox` (TD24-S04) — not a per-context table
- See `docs/DATABASE_SCHEMA.md` for full column definitions.

**Published Events** (every event carries `tenantId`, `eventId`, `occurredAt`, `correlationId`):
- `TenantPurgeContextCompleted` (purge participant) → consumed by Billing and the shared `audit-log` consumer
- `ServicePointsEarned` → consumed by Notification. **One event per booking** (`eventVersion` 2) — its `data.lines[]` carries one entry per `BookingLine`, so a 3-line booking produces 1 event with 3 lines.
- `PointsExpiringSoon` (a Command published through the outbox, not a `DomainEvent`) → consumed by Notification. Forward-looking weekly warning.

**Consumed Events:**
- `TenantPurgeRequested` *(M27; UC-132, UC-141, UC-147)* → this context is a purge participant: it erases its own tenant data per `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` in bounded batches and then publishes `TenantPurgeContextCompleted` (handler declares a literal `{ skipWhenSuspended: false }`; see Communication Patterns § 1)
- `BookingCompleted` (from Booking) — **the only Booking event Loyalty subscribes to** today (besides it, Loyalty consumes `TenantPurgeRequested` and its two cron triggers). For each line in `data.lines[]`, insert one `LoyaltyEntry` when `customerId != null`.

**Tech Stack:**
- Event subscriber pattern (GCP Pub/Sub via `IEventBus` port — idempotent via `UNIQUE(tenant_id, booking_line_id)`)
- Repositories for `loyalty_entries`, `loyalty_balances`, `loyalty_redemptions` (insert + select; balances also update)
- Cloud Scheduler -> Pub/Sub trigger for the daily expiry (`infra/terraform/modules/scheduler/main.tf`); there is no in-process `@Cron` scheduler
- **Weekly cron** (Mondays 06:00 UTC) for `PointsExpiringSoon` warnings

**MVP constraints:** No tiers, no manual bonus adjustments, no bulk expiry triggers — only the daily cron and admin-recorded redemptions.

**Tenant Isolation Guarantees:**
- ✓ Cannot read another tenant's rows — all queries filter `tenant_id`
- ✓ Expiration window is per-tenant via `tenants.settings.loyalty.expiryDays`
- ✓ Events filtered by `tenantId` on consume

**Example flow (tenant-scoped, multi-line booking):**
```
TENANT A: customer completes a booking with 3 lines:
  • Basic Wash    (points_value = 1)
  • Wax           (points_value = 3)
  • Interior Vac  (points_value = 1)
  (tenants.settings.loyalty.expiryDays = 180)

→ BookingCompleted (envelope.tenantId = "tenant_a") published by Booking

→ Loyalty Context inserts 3 LoyaltyEntry rows and increments LoyaltyBalance by 5 (all in one tx):
     balance: current_points = 5

→ Loyalty Context publishes 1 ServicePointsEarned event for the booking (its `lines[]` carries the 3 entries).

~173 days later, weekly cron notices entry1 expires within 7 days:
→ PointsExpiringSoon published; NO DB write.

Day 180 (02:00 UTC), daily expiry cron:
→ Finds entries with expires_at < now that are not yet in balance_expiry_log (this customer's entry1 among them).
→ In one transaction: decrements loyalty_balances.current_points by 1 (basic wash point) and records entry1 in balance_expiry_log (idempotent: a re-run skips it).
→ Balance: current_points = 4.

Admin records a redemption (customer exchanges 4 points for a free wash):
→ POST /v1/loyalty/redeem { customerId, pointsToRedeem: 4, notes: "free wash voucher" }
→ LoyaltyRedemption inserted + current_points decremented to 0 in one transaction.

TENANT B (completely separate):
→ Same customer can also use Tenant B
→ All tables scoped to tenant_id="tenant_b" — completely independent
```

---

### **3. Notification Context (Supporting Domain)**

**Purpose:** Centralized email communication.

**Owned Aggregates:**
- `NotificationTemplate` - Email template definitions
- `NotificationLog` - Record of sent/failed emails

**Responsibilities:**
- Listen to the events listed under Consumed Events
- Compose emails from templates
- Send via the current email provider (`docs/TECH_STACK_DECISIONS.md` §9)
- Retry failed emails
- Log all notifications

**Database:** `notification` schema
- Tables: notification_templates, notification_logs

**Published Events:**
- Only `TenantPurgeContextCompleted` (purge participant). Otherwise none — audit/retry state is tracked on the `NotificationLog` entity itself, not via published domain events. (`EmailSent`/`EmailFailed` event classes do not exist in code.)

**Consumed Events** (the authoritative list is `infra/terraform/pubsub-catalog.json`; each is a named consumer, not a catch-all):
- `TenantPurgeRequested` *(M27; UC-132, UC-141, UC-147)* → this context is a purge participant: it erases its own tenant data per `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` in bounded batches and then publishes `TenantPurgeContextCompleted` (handler declares a literal `{ skipWhenSuspended: false }`; see Communication Patterns § 1)
- Booking: `BookingRequested`, `BookingApproved`, `BookingRejected`, `BookingInfoRequested`, `BookingInfoSubmitted`, `BookingCancelled`, `BookingRescheduled`, `BookingNoShow`, `RecurringBookingScheduleCreated`/`ApprovalRequested`/`Rejected`/`Ended`, `AvailabilityAlertMatched`, and the reminder/daily-schedule commands. **Not** `BookingCompleted`.
- Loyalty: `ServicePointsEarned`, `PointsExpiringSoon`.
- Booking (resource impact, M23-S23): `ResourceDeactivationImpactRaised`, `BookingResourceReassigned`.
- Booking (command, M25-S28): `TenantUnavailableNoticeDue` → consumer `notify-customer-tenant-unavailable`, one reason-neutral email per command; declared `skipWhenSuspended: false`.
- Staff: `StaffInvited`. Platform: `TenantProvisioned` (seeds the default templates).
- Billing *(event classes, topics and audit-log lines built in M26-S03; the Notification consumers built in M26-S12 (`send-<event-kebab>-notification`, nine of them, `BillingReminderDue` included); the publishers are built — `ChargeIssued`/`ChargePaid` with the Charge flow, `SubscriptionPastDue`/`SubscriptionSuspended`/`SubscriptionReactivated` from the Subscription aggregate, `BillingReminderDue` (M26-S05..S10, S15) — and `SubscriptionPriceChangeAnnounced` (M26-S38, the operator price-list adjustment) (`SubscriptionCancelled` is raised by the manager's cancel, M26-S20; `PlanChanged` by the plan save, M26-S19b); § 7)*: `ChargeIssued`, `ChargePaid`, `SubscriptionPastDue`, `SubscriptionSuspended`, `SubscriptionReactivated`, `SubscriptionCancelled`, `PlanChanged`, `BillingReminderDue`, `SubscriptionPriceChangeAnnounced` (the nine wired in M26-S12) and `TenantPurgeWarning` (M27: `tenant-purge-warning.handler.ts`, consumer `send-tenant-purge-warning-notification`, `skipWhenSuspended: false` + `skipWhenPurging: true`) — `SubscriptionSuspended` also drives a reason-neutral **customer** notice (built, M25-S28: Booking's `fan-out-tenant-unavailable-notice` publishes one `TenantUnavailableNoticeDue` command per logged-in customer with an upcoming approved booking, and Notification's `notify-customer-tenant-unavailable` sends one email per command, never saying why, only for reasons `OPERATOR` / `NON_PAYMENT` / `PAYMENT_REVERSED`; a documented exception to the suspended-tenant event-subscription gate: both handlers declare `skipWhenSuspended: false`); each of the nine wired events sends a manager email from a **platform-level** (`tenant_id IS NULL`) Billing template, read through `findPlatformTemplate` (M26-S11), the global-template lookup these send use cases use (the tenant lookup stays tenant-strict). The recipient is the event's `recipientEmail`, else the tenant's managers; Notification reads no Billing data. Billing's email handlers are exempt from the suspension gate (they declare `skipWhenSuspended: false`, UC-123).

**Event-to-Email Mapping:**
```
BookingRequested → Email #1: Admin notification "New request from [name]"
                 → Email #2: Guest notification "Your request is pending"

BookingApproved → Email: Customer "Your booking is confirmed for [date/time]"

BookingRejected → Email: Customer "Your booking was declined. Reason: [reason]"

BookingInfoRequested → Email: Customer "We need: [info]. Please reply."

BookingInfoSubmitted → Email: Admin, the customer's response to the information request

BookingNoShow → Email: Customer (no-show notice; never shows the staff-entered reason)

RecurringBookingScheduleCreated / ApprovalRequested / Rejected / Ended → Emails: Customer and/or staff for the recurring-schedule lifecycle

ResourceDeactivationImpactRaised → Email: Admin, how many future bookings need a decision after a resource deactivation

BookingResourceReassigned → Email: Customer, the booking keeps its time but is served by a different resource

AvailabilityAlertMatched → Email: Customer "A slot opened up for [service]" (with a link into the booking page)

StaffInvited → Email: Invitee, with the login link

TenantProvisioned → (no email) seeds the tenant's default notification templates

BookingCancelled → Email #1: Customer "Cancellation confirmed"
                 → Email #2: Admin "[name] cancelled booking"
                 (a manual-approval request the system cancelled after its hold ran out sends only the customer an "expired unanswered" email instead, and no admin email — TD51)

BookingRescheduled → Email: Customer/guest "Your booking has been rescheduled to [new date/time]"

BookingReminderDue → Email: Customer/guest "Reminder: your appointment is tomorrow at [time]"

BookingReminderDueToday → Email: Customer/guest "Reminder: your appointment is today at [time]"

AdminDailyScheduleReminder → Email: Admin "Today's schedule: [X] appointments, see details below"

RecurringScheduleRenewalDue → Email: Customer "Your recurring reservation ends on [date]", with a link that opens the pre-filled renewal form

TenantUnavailableNoticeDue → Email: Customer "[Business] is temporarily unavailable", asking them to contact the business; never says why, no link

ServicePointsEarned → (one email per event, so per booking) Email: Customer "You earned [total] points across [N] services in your last visit."

PointsExpiringSoon → Email (weekly digest): Customer "Heads up — [X] points on [Service] will expire on [date]. Book again to keep earning."

Billing events (classes built in M26-S03; the publishers and the nine Notification handlers are built too, § 7) → Email: the recipient is resolved by Billing (its `billing_email`) and carried as `recipientEmail` (nullable) in the email-triggering events; Notification uses it, and falls back to the tenant's MANAGER emails (through its existing staff adapter) when it is null. No new cross-context read edge. Platform-level templates, exempt from the suspension gate:
  ChargeIssued (payment link) · ChargePaid (receipt) · SubscriptionPastDue · SubscriptionSuspended · SubscriptionReactivated · SubscriptionCancelled · PlanChanged · BillingReminderDue (five kinds: plan confirmation, trial ending, charge due soon, charge overdue, recovery charge open) · TenantPurgeWarning (seven days before the purge) · SubscriptionPriceChangeAnnounced (one consolidated email per tenant)
```

**Dependencies:**
- **Input:** The event streams listed under Consumed Events (decoupled via event bus), plus cross-context reads of booking projections, customer/staff contact data and platform settings through the existing adapters (`notification-booking`, `-customer`, `-staff`, `-platform`); it also reports the availability-alert email outcome back to Booking
- **Output:** Calls Brevo (prod) / Mailhog (local) API

**Tech Stack:**
- Event subscriber pattern (GCP Pub/Sub via `IEventBus`)
- Email templating: custom `{{key}}` interpolation in `NotificationTemplate.render()` (no Handlebars/EJS)
- `IEmailSender` port with `BrevoEmailAdapter` (prod) / `MailhogEmailAdapter` (local) implementations
- Retry logic with exponential backoff

---

### **4. Customer Context (Supporting Domain, Multi-Tenant)**

**Purpose:** Store and manage authenticated customers (users with Google OAuth accounts) across multiple tenants.

**Owned Aggregates:**
- `Customer` - Authenticated user profile (can exist in multiple tenants)

**Responsibilities:**
- Store customer information per tenant
- Link Google OAuth ID to customer (same person can have multiple Customer records across tenants)
- Provide customer profile lookup per tenant
- Reference for other contexts

**Database:** `customer` schema
- Tables: customers
- Every row has: `tenant_id` (required, indexed)
- Queries: Always filtered by `WHERE tenant_id = ?`
- **KEY DIFFERENCE:** No UNIQUE constraint on googleOAuthId alone
  - Same person (googleOAuthId) can appear in multiple tenants as separate Customer records
  - Example: maria@email.com → customer_id=1 in tenant_a, customer_id=2 in tenant_b

**Published Events:**
- Only `TenantPurgeContextCompleted` (purge participant)

**Consumed Events:**
- `TenantPurgeRequested` *(M27; UC-132, UC-141, UC-147)* → this context is a purge participant: it erases its own tenant data per `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` in bounded batches and then publishes `TenantPurgeContextCompleted` (handler declares a literal `{ skipWhenSuspended: false }`; see Communication Patterns § 1)
- Booking events reference customers (tenant-scoped), but this context subscribes to none of them

**Dependencies:**
- **Input:** None
- **Output:** Referenced by Booking Context (lookups, tenant-scoped), Loyalty Context (ownership, tenant-scoped)
- **External:** Google OAuth

**Tech Stack:**
- Repository pattern (tenant-scoped queries)
- Simple CRUD operations (all filtered by tenant_id)

**Tenant Isolation Model:**
```
Same Person, Multiple Tenants:
  
  maria@email.com (googleOAuthId: xyz123)
  
  Tenant A:
    → Customer(tenantId="tenant_a", customerId=1, googleOAuthId="xyz123", ...)
    → Loyalty(tenantId="tenant_a", customerId=1, points=50, ...)
    
  Tenant B:
    → Customer(tenantId="tenant_b", customerId=1, googleOAuthId="xyz123", ...)
    → Loyalty(tenantId="tenant_b", customerId=1, points=8, ...)
  
  On Login:
    - System finds: maria has Customer records in Tenant A and Tenant B
    - Login starts on one tenant's hotsite, so it targets that tenant directly (no pre-login chooser since M13-S14)
    - Creates session: {userId: maria, tenantId: that tenant}; a post-login switch changes it
    - Session scoped to ONE tenant at a time
```

**Tenant Isolation Guarantees:**
- ✓ Cannot view customers from other tenants
- ✓ Same person as separate Customer records per tenant
- ✓ Completely isolated loyalty records per tenant
- ✓ A session is scoped to the one tenant whose hotsite the login started from

---

### **5. Staff Context (Supporting Domain, Tenant-Scoped)**

**Purpose:** Store and manage staff information per tenant — same multi-tenant shape as Customer: one `Staff` row per `(tenant, person)` pair, not one global identity (`CLAUDE.md` §2 invariant 6, `docs/TENANT_ISOLATION_STRATEGY.md`).

**Owned Aggregates:**
- `Staff` - Employee profile (one row per tenant a person is staff at — multi-tenant rows)

> `ScheduleClosure` is **owned by the Booking Context** — it directly controls calendar availability. The Staff Context neither reads nor writes `schedule_closures` (a closure is scoped by `resource_id`, not `staff_id`; a staff member's schedule lives on their wrapping `STAFF`-type `Resource` in the Booking Context).

**Responsibilities:**
- Store staff information for a specific tenant
- Link Google OAuth ID to staff (with tenant constraint)
- Manage staff status (active/inactive) per-tenant
- Foundation for future role-based access control per-tenant

**Database:** `staff` schema
- Tables: staff.staff
- Every row has: `tenant_id` (required, indexed)
- Queries: Always filtered by `WHERE tenant_id = ?`
- Unique constraint: UNIQUE(tenantId, googleOAuthId) — per-tenant unique, which is what *allows* the same person to have separate active `Staff` rows at multiple tenants, not what prevents it. 2+ active rows → a post-login tenant switch at `/select-staff-tenant` (login itself is always per-tenant; no selection token).

**Published Events:**
- `StaffInvited`, `StaffDeactivated`, `StaffActivated`
- `TenantPurgeContextCompleted` (purge participant) → consumed by Billing and the shared `audit-log` consumer

> `StaffDeactivated` is consumed by **Booking Context** (UC-048, added M21 Cluster 1) to cascade-deactivate a `STAFF`-type `Resource` — Staff Context itself remains unaware of this; it just publishes the event.

**Consumed Events:**
- `TenantPurgeRequested` *(M27; UC-132, UC-141, UC-147)* → this context is a purge participant: it erases its own tenant data per `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` in bounded batches and then publishes `TenantPurgeContextCompleted` (handler declares a literal `{ skipWhenSuspended: false }`; see Communication Patterns § 1)
- `TenantProvisioned` (Platform Context) → creates the tenant's first MANAGER `Staff` row and publishes `StaffInvited` (M04-S06)

**Dependencies:**
- **Input:** `TenantProvisioned` (see above)
- **Output:** `StaffDeactivated` consumed by Booking Context (see above); `StaffInvited` consumed by Notification; staff are also referenced by Booking (approvedBy, completedBy), Notification (recipient), Loyalty (audit)
- **External:** Google OAuth

**Tenant Isolation Guarantees:**
- ✓ Cannot view other tenant's staff
- ✓ Every query and every published event is scoped to the tenant that row belongs to
- ✓ A staff row's data never leaks across tenants even when the same person holds rows at 2+ tenants
- ✓ Staff login is per tenant and goes straight to that tenant's dashboard; with 2+ active rows, `/select-staff-tenant` is a post-login switch
- ✓ Staff from Tenant A never sees Tenant B data

**Tech Stack:**
- Repository pattern
- Simple CRUD operations
- Admin-only staff management

---

## Communication Patterns

### **1. Event-Driven Communication (Asynchronous)**

**Most contexts communicate via domain events:**

```
Booking Context publishes BookingCompleted
       ↓
Event Bus (GCP Pub/Sub Emulator locally · GCP Pub/Sub in production)
       ↓
Loyalty Context subscribes, inserts LoyaltyEntry, publishes ServicePointsEarned
       ↓
Event Bus
       ↓
Notification Context subscribes, composes email, sends
```

**Benefits:**
- Loose coupling (Booking doesn't know about Loyalty or Notification)
- Resilience (if Notification fails, doesn't block Booking)
- Scalability (can add new subscribers without changing Booking)
- Testability (can mock events)

**Tenant purge (M27, complete):** the participant kit is built (S04: `src/shared/purge/`, the `shared.tenant_purge_work` table, and Billing's `BillingTenantPurgeDispatchValidator` behind the `TENANT_PURGE_DISPATCH_VALIDATOR` port, so no participant reads the Billing job); Billing's coordinator and the PLATFORM root, STORAGE, BOOKING, CUSTOMER, STAFF, LOYALTY, NOTIFICATION, BILLING and PROVIDER steps are built (S13, S14, S05, S06, S07, S08, S09, S10, S12, S11). The PROVIDER step cancels the tenant's open charges at the payment provider (it keeps the provider customer, the paid payments and the NFS-e), retries a failing provider in at most five complete passes, and completes with an `OPEN_CHARGES_NOT_CANCELLED` warning rather than failing the job. Every bounded context, including Platform for STORAGE, is a `TenantPurgeRequested` consumer and a `TenantPurgeContextCompleted` publisher: each erases its own tenant data idempotently and reports completion, and Billing's coordinator records each step under the job row lock. When the eighth step is recorded (Platform owns STORAGE and Billing owns PROVIDER) Billing publishes `TenantPurgeRootRequested`; Platform's own step (its data, then the tenant root and the slug last) runs on it and its completion completes the job (`docs/DOMAIN_EVENTS.md` § Billing Context Events, UC-132). The tenant is denied from the moment the job is created (`subscriptions.purge_requested_at`). Each context's *Consumed Events* list carries a cross-reference line.

**MVP Approach:**
- GCP Pub/Sub Emulator (Docker) locally; GCP Pub/Sub (managed) in production
- All event handling is asynchronous from day one via the `IEventBus` port

---

### **2. Direct API Calls (Synchronous)**

**The BFF Gateway as the Orchestrator:**
- The BFF is the only entry point for the **Web Layer** (Hotsite & Dashboard).
- When a Hotsite loads, the BFF queries the **Tenant Context** to build the **Hotsite Manifest**.
- When a Dashboard loads, the BFF validates the JWT and aggregates data from multiple contexts (e.g., Bookings + Loyalty) to provide a unified "Customer Profile" or "Admin Dashboard" response.
- Writes that span contexts are orchestrated here too: the self-signup (`SignupService`, UC-127) calls Platform's `validate`, Billing's reservation and Platform's provisioning in a fixed order, and releases the reservation only after a definitive (4xx) refusal of the provisioning call.

---

### **3. ScheduleClosure Reference**

`ScheduleClosure` is owned by the **Booking Context**. When a staff member creates a day-off entry, the write goes through the Booking Context use case (UC-010). The Staff Context never reads or writes `schedule_closures`; closures are scoped by `resource_id`, not `staff_id`.

---

### **4. Shared Access Port (Synchronous, Billing → every context)**

"May this tenant do this, now?" is a synchronous, hot-path question that events cannot answer (an event arrives after the request). It is answered through **one shared port, `TenantAccessPort`, in `src/shared/ports/`** — not through a cross-context Port+Adapter per consumer — implemented by Billing and read by every context, guard and job with an explicit `tenantId`. Access control reads state, never events; Billing's own events (`SubscriptionSuspended`, `SubscriptionReactivated`, …) only trigger emails and durable cross-context work such as hotsite revalidation. Cache TTLs, the fail-open rule and the missing-subscription incident are in `docs/DOMAIN_MODEL.md` § Context 7: Billing Context (Entry point: `TenantAccessPort`); enforcement choke points are in `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement — the declarative choke points. On the event side the readers are the event delivery gate (`GatedEventBus`) and the one Loyalty use case that reads the port before its transaction; the Pub/Sub transport and the outbox relay must never depend on it, because `EVENT_BUS → TENANT_ACCESS_PORT → … → OUTBOX_PUBLISHER → relay → EVENT_BUS` would be a dependency loop.

---

## Context Isolation Contract

These rules are **non-negotiable**. Any violation creates cross-context coupling — the spaghetti that eventually prevents independent testing, deployment, and evolution of each context. CI code review MUST reject PRs that break them.

---

### Rule 1 — No Cross-Context Module Imports

A NestJS module belonging to Context A **MUST NOT** import any code from Context B's module path (`src/contexts/<B>/`).

```typescript
// ❌ FORBIDDEN — Loyalty module importing from Customer context
import { CustomerRepository } from '../../customer/infrastructure/persistence/customer.repository';
import { Customer } from '../../customer/domain/entities/customer.entity';

// ✅ ALLOWED — importing from src/shared/ (cross-cutting concerns only)
import { IEventBus } from '../../../shared/ports/event-bus.port';
import { Money } from '../../../shared/value-objects/money';

// ✅ ALLOWED — importing from within the same context
import { LoyaltyEntry } from '../domain/entities/loyalty-entry.entity';
```

NestJS module files (`*.module.ts`) MUST NOT `imports:` or `providers:` any class from another context's module.

> **Sanctioned exception — cross-context Port+Adapter:** a narrow, CI-governed exception to Rules 1 and 2 exists for same-process synchronous reads that don't fit the event/BFF patterns above — an `infrastructure/cross-context/*.adapter.ts` file importing a use case directly from another context. Every such import must be an exact-path entry in `packages/architecture-check/architecture-policy.json`'s `contextDependencyMatrix.permittedEdges` (with rationale, owner, review date) — an edge not in that allowlist is still forbidden. The module that provides such an adapter imports the owning context's lightest module that exports the use case, so Nest can resolve it (`BookingModule` and `BillingModule` import `PlatformSettingsModule`, never the full `PlatformModule`); that import is the adapter edge's DI side, not a second exception. Grep `infrastructure/cross-context/` before adding a new port; extend an existing adapter rather than creating a duplicate. See `docs/ANTI_PATTERNS.md` and CLAUDE.md §7 Architecture.

> **Sanctioned exception — event/command subscription:** an `infrastructure/events/*.handler.ts` that subscribes to another context's event or command imports that one class from the publisher's `domain/events/` or `domain/commands/`. The class is the publisher's published contract (it gives the subscription its name and the handler its payload type), so it stays in the publisher's domain and is not moved to `@ikaro/types`. The import is an exact-path `permittedEdges` entry like any other (handler as `source`, the one event or command file as its single `targetPaths` entry, no globs), which keeps the list a map of who consumes which contract. `pnpm dep-cruise` is a blocking CI gate: a handler without its entry fails the PR. See `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers.

---

### Rule 2 — Communication via Events or BFF Only

The one synchronous exception a consumer context should reach for is the shared `TenantAccessPort` (Communication Patterns § 4): a single port in `src/shared/ports/`, never a per-consumer cross-context Port+Adapter. Other ports in `src/shared/ports/` are also implemented by one context for shared infrastructure (Platform: `ITenantDirectoryPort` for the per-tenant job runner, `ITenantSettingsPort` for request settings; Billing: the purge kit's `ITenantPurgeDispatchValidator` and `ITenantPurgeFailureRecorder`).

| Need | Allowed pattern | Forbidden |
|---|---|---|
| Notify another context of a state change | Publish a domain event via `IEventBus` | Direct method call |
| Read data from another context (Web Layer) | BFF aggregates from each context's own API | Context A calling Context B's service |
| React to another context's state change | Subscribe to that context's event | Polling or shared DB query |

```typescript
// ❌ FORBIDDEN — Booking use case calling Loyalty directly
class CompleteBookingUseCase {
  constructor(private loyaltyService: LoyaltyService) {}  // cross-context injection
}

// ✅ CORRECT — Booking publishes; Loyalty subscribes independently
class CompleteBookingUseCase {
  constructor(private bookingRepo: IBookingRepository, private txManager: ITransactionManager) {}
  async execute(...) {
    // ... load the booking ...
    booking.complete(...);  // the aggregate raises BookingCompleted
    await this.txManager.run(() => this.bookingRepo.save(booking));  // the repository drains it to shared.outbox
  }
}
```

---

### Rule 3 — Database Schema Isolation

Each context owns its own **PostgreSQL schema**. TypeORM entities in a context only reference tables within that context's schema.

| Context | Schema |
|---|---|
| Booking | `booking` |
| Customer | `customer` |
| Staff | `staff` |
| Loyalty | `loyalty` |
| Notification | `notification` |
| Platform | `platform` |
| Billing | `billing` |

**Cross-context UUID references have no DB-level FK constraint.** If `loyalty.loyalty_entries` needs to reference a booking, it stores `booking_id UUID` with no `REFERENCES booking.bookings(id)`. Referential integrity across contexts is the application's responsibility (enforced by events and idempotency keys).

```sql
-- ✅ Intra-context FK (within booking schema) — ALLOWED
ALTER TABLE booking.booking_lines
  ADD CONSTRAINT fk_booking_lines_booking
  FOREIGN KEY (booking_id) REFERENCES booking.bookings(id);

-- ❌ Cross-context FK — FORBIDDEN
ALTER TABLE loyalty.loyalty_entries
  ADD CONSTRAINT fk_loyalty_booking
  FOREIGN KEY (booking_id) REFERENCES booking.bookings(id);  -- couples schemas

-- ✅ Correct: store UUID, no constraint
-- booking_id UUID NOT NULL  ← just a column, no FK
```

**One exception:** the `platform`-schema tables `hotsite_configs`, `lead_form_configs`, `lead_form_submissions` and `chatbot_sessions` keep `tenant_id` with a FK to `platform.tenants` (their child tables `chatbot_messages`, `lead_form_answers` and `lead_form_submission_question_refs` are tenant-safe through a composite `(tenant_id, …)` FK to the parent instead). Tenant existence is a foundational platform invariant — not a context coupling. Tables in other contexts' schemas carry `tenant_id` as a plain indexed column with no FK (`docs/DATABASE_SCHEMA.md` Global Standards).

```sql
-- ✅ tenant_id FK to platform.tenants exists only within the platform schema's own tables
ALTER TABLE platform.lead_form_configs
  ADD CONSTRAINT FK_platform_lead_form_configs_tenant_id
  FOREIGN KEY (tenant_id) REFERENCES platform.tenants(id);
```

---

### Rule 4 — Self-Contained Events

Events carry all data their consumers need. A consumer **MUST NOT** read another context's data directly (SQL, another context's repository or entity) to fill in data missing from an event. The only sanctioned cross-context reads are the reviewed ports/adapters under `infrastructure/cross-context/` (e.g. Notification's `notification-booking`/`-customer`/`-staff`/`-platform` adapters), registered in `architecture-policy.json`'s `contextDependencyMatrix.permittedEdges`.

```typescript
// ❌ FORBIDDEN — Notification handler querying the Customer context's repository directly
async handle(event: BookingApproved) {
  const customer = await this.customerRepo.findById(event.customerId); // cross-context query
  await this.send(customer.email, ...);
}

// ✅ CORRECT — event carries everything Notification needs
async handle(event: BookingApproved) {
  await this.send(event.contactEmail, ...);  // email is in the event payload
}
```

If a consumer needs data that the event does not carry, the fix is to **add that data to the event payload** — not to add a cross-context query.

---

### Rule 5 — Shared Folder for Cross-Cutting Concerns Only

`src/shared/` is the **only** place code is shared across contexts.

| What belongs in `src/shared/` | What does NOT |
|---|---|
| `IEventBus` port | Any entity or aggregate |
| `TenantAccessPort` (Billing implements it; callers read status and entitled features) | Billing's subscription or charge state itself |
| Base classes: `AggregateRoot`, `DomainEvent`, `ValueObject` | Any use case |
| Value objects used by multiple contexts: `Money`, `Address` | Any repository implementation |
| `RequestContext` (request-scoped tenant identity) | Any context-specific domain service |
| Logger, OTel utilities | Any controller |
| Pagination DTOs, RFC 9457 error base type | Any context-specific DTO |

If you find yourself wanting to put a domain concept in `shared/`, it is a signal that either (a) it belongs to a specific context, or (b) it should become its own context.

---

### Rule 6 — No Shared Domain State

If two contexts represent the same real-world data, each owns its own copy. Data reaches a context via events and is stored locally if queries need it.

```
✅ Correct:
  booking.bookings.contact_email        VARCHAR  ← Booking owns this copy
  notification.notification_logs.recipient  VARCHAR  ← Notification owns its copy
  Both received the email from the BookingRequested event.

❌ Wrong:
  Notification runs SQL against customer.customers (or imports the Customer repository) to get the email.
  (Reading it through the reviewed `notification-customer` cross-context adapter is the sanctioned path.)
```

---

## Data Ownership & Consistency

### **Each context owns its data:**

| Context | Owns | Reads | Watches |
|---------|------|-------|---------|
| Booking | Bookings, BookingLines, Services, ServiceBookingIntakeSchemas, ScheduleClosures, ScheduleOpenings, Resources, RecurringBookingSchedules, AvailabilityAlerts, FutureCommitmentExceptions | Customer, Staff, Platform settings (via the `booking-*` cross-context adapters) | `StaffDeactivated`, `TenantProvisioned`, `SubscriptionSuspended`, its own cancel/reject/reschedule events and the `cron-reminders` trigger |
| Customer | Customers | — | — |
| Staff | Staff members | — | `TenantProvisioned` (creates the first MANAGER) |
| Loyalty | LoyaltyEntry (append-only, insert only), LoyaltyBalance, LoyaltyRedemption (append-only) | Customer, Booking and Platform: events for completions, plus synchronous reads through three Port+Adapters (`loyalty-booking`, `loyalty-customer`, `loyalty-platform` in `contexts/loyalty/infrastructure/cross-context/`) | `BookingCompleted` only — inserts one `LoyaltyEntry` per line; idempotent on `UNIQUE(tenant_id, booking_line_id)` |
| Notification | NotificationTemplates, NotificationLogs | Booking projections, Customer, Staff, Platform settings (via the `notification-*` adapters) | A named list of Booking, Loyalty, Staff and Platform events (see the Notification section; not `BookingCompleted`) |
| Platform | Tenants, HotsiteConfigs, ChatbotSessions/Messages/ProviderBalance, LeadFormConfigs, LeadFormSubmissions | — | `SubscriptionSuspended`/`SubscriptionReactivated`/`PlanChanged` (hotsite revalidation), `TenantPurgeRequested` (STORAGE), `TenantPurgeRootRequested` |
| Billing | Subscriptions, BillingAccounts, Charges, FeaturePrices, tenant purge jobs | Platform tenant info (`billing-platform`), Booking removal blockers (`billing-booking`) | `TenantProvisioned`, `TenantPurgeRequested`, `TenantPurgeContextCompleted` and its own cron triggers |

Every row also consumes `TenantPurgeRequested` (M27 participant), except that Platform's is the STORAGE step.

### **Consistency Model:**

- **Strong Consistency:** Within a bounded context (single transaction)
- **Eventual Consistency:** Between contexts (event-driven)

Example:
```
1. Booking Context: Booking transitions APPROVED → COMPLETED (strong)
2. Booking publishes: BookingCompleted event
3. Loyalty Context asynchronously: receives event, inserts one `LoyaltyEntry` per `BookingLine` (idempotent on `(tenant_id, booking_line_id)`)
4. Notification Context: (no consumer of `BookingCompleted`; the customer email is triggered by Loyalty's `ServicePointsEarned`)

If Loyalty fails, the event is retried. Booking already committed.
```

---

## Integration Points

### **External Systems**

1. **Google OAuth (all contexts)**
   - Customer Context: validate and store OAuth ID
   - Staff Context: validate and store OAuth ID

2. **Brevo / Mailhog (Notification Context)**
   - Calls external email service
   - Handles API failures and retries

3. **GCS (Booking Context)**
   - Stores car photos
   - Separate from Booking domain, but accessed by Booking

---

## Anti-Corruption Layer (Future)

When integrating future third-party services (e.g., payment provider, SMS), create an anti-corruption layer:

```
External Service → Adapter (Anti-Corruption Layer) → Domain Model
```

This prevents external system models from polluting domain.

**Example (future):**
```
PaymentGateway API → PaymentAdapter → Payment domain model
```

This shape is already in use for the payment provider: Billing's `BillingProviderPort` with its Asaas and fake adapters (§ 7); SMS or other integrations would follow it.

---

## Deployment & CI/CD Implications

Each context could later be deployed independently:

```
Backend Service 1: Booking Context API
Backend Service 2: Loyalty Context Worker
Backend Service 3: Notification Context Worker
Frontend Service: Next.js App Router app (`apps/web`)
BFF Service: API Gateway

Each would have its own pipeline, tests and database schema.
```

For MVP: All deployed as single service, but code organized as separate modules (monolith).

---

---

### **6. Platform Context (Foundational Domain)**

**Purpose:** Lifecycle management for tenants — configuration, hotsite, chatbot and lead forms.

**Owned Aggregates:**
- `Tenant` — name, slug, settings JSONB (there is no active flag since M27-S03e; whether a tenant is operational comes from `TenantAccessPort`)
- `HotsiteConfig` — branding, layout modules, publish flag
- `ChatbotSession` / `ChatbotMessage` / `ChatbotProviderBalance` — chat widget conversation log + cost/cap tracking (thin persistence records, not rich aggregates — same treatment as `NotificationLog`)
- `LeadFormConfig` — one per tenant; question catalog + audience gating for the `LEAD_FORM` hotsite module (M20)
- `LeadFormSubmission` — one per visitor submission to a tenant's lead form (M20)

**Responsibilities:**
- Provision new tenants: the operator CLI (`scripts/provision-tenant.sh`, UC-024) and, for a trial, the public self-signup (UC-127: `ValidateSignupUseCase` and `SignupTenantUseCase`, both entry points over the shared `TenantProvisioningService`); there is no super-admin UI
- Allow MANAGER-role staff to edit `tenants.settings` (UC-026)
- Allow MANAGER-role staff to edit and publish the hotsite (UC-027)
- Validate that `slug` is globally unique on create
- Answer public hotsite visitors' FAQ-style questions via an LLM-backed chatbot widget, scoped to the tenant's own business data — informational only (UC-033/UC-034)
- Let a MANAGER configure a lead-capture form (up to 20 custom questions) on the hotsite, and let guests/logged-in customers submit it, protected by Cloudflare Turnstile + per-IP/per-tenant rate limits (UC-037–UC-043)

**Database:** `tenants` + `hotsite_configs` + `chatbot_sessions` + `chatbot_messages` + `chatbot_provider_balance` + `lead_form_configs` + `lead_form_submissions` + `lead_form_answers` + `lead_form_submission_question_refs` tables (see `docs/DATABASE_SCHEMA.md`)

**Published Events:**
- `TenantProvisioned` → consumed by **Staff** (first MANAGER), **Booking** (the tenant's location resource), **Notification** (default-template seed) and **Billing** (the trial `Subscription` and `BillingAccount`, read from the billing registration named by the event's `registrationId`), plus the shared `audit-log` consumer
- `LeadFormSubmissionReceived` → consumed by `audit-log` (a placeholder logging consumer, M20-S16); a real notification/webhook consumer to the manager is still an explicitly deferred fast-follow
- `TenantPurgeContextCompleted` (purge participant) → consumed by Billing and the shared `audit-log` consumer

> Staff invite/deactivate (UC-025/UC-028) and their `StaffInvited`/`StaffDeactivated` events are owned by the **Staff Context** (§5), not Platform — Platform only hosts the tenant/hotsite/chatbot/lead-form aggregates listed above.

**Consumed Events:** `TenantPurgeRootRequested` *(M27; UC-132, UC-141, UC-147)*: Platform's own purge step, run once Billing has recorded the other eight completions (the tenant's chatbot, lead-form and hotsite data, then the tenant root and the slug last; Platform separately consumes `TenantPurgeRequested` for STORAGE); `SubscriptionSuspended` / `SubscriptionReactivated` (from Billing; built in M25-S25) → hotsite revalidation only (consumers `revalidate-hotsite-on-suspension` / `revalidate-hotsite-on-reactivation`; Platform's data is untouched); `PlanChanged` (from Billing; built in M26-S19b) → the same revalidation on every plan save, with no feature filter (consumer `revalidate-hotsite-on-plan-change`, `skipWhenSuspended: false`), because a saved BOOKING cap changes the booking window the manifest carries; otherwise none — Platform is the source for its own data. The chatbot flow reads live services/prices from Booking context via BFF orchestration (`BackendHttpService.getForPublic('/services', tenantId)`), not an event or an in-process port — see `docs/USE_CASES.md` UC-033.

**Dependencies:**
- **Output:** All other contexts read `tenant_id` and `tenants.settings` from here through their cross-context adapters, which call Platform's exported `GetTenantByIdUseCase` (e.g. `loyalty-platform.adapter.ts`) — never Platform's repository or tables directly. The Loyalty adapter fails closed: a failed tenant read, including a missing tenant, propagates to its caller (the handler nacks, the warning job isolates the tenant) and is never replaced by default settings
- **External:** Google OAuth (to validate the invited email belongs to a Google account at login time); an LLM provider (OpenRouter primary, Anthropic and OpenAI as additional adapters — behind `ILlmProvider`, resolved per-tenant, `docs/USE_CASES.md` UC-033–UC-036)

**Tenant Isolation:**
- `Tenant` itself is NOT scoped by `tenant_id` (it IS the tenant).
- `HotsiteConfig` is scoped by `tenant_id`.
- `ChatbotSession`/`ChatbotMessage` are scoped by `tenant_id`, with a composite FK `(tenant_id, session_id)` on `chatbot_messages` blocking cross-tenant references at the DB level. `ChatbotProviderBalance` is platform-wide, not tenant-scoped (one row per provider, shared across all tenants).
- `LeadFormConfig`/`LeadFormSubmission` are scoped by `tenant_id`. `LeadFormSubmission.customerId` is a UUID-only cross-context reference (no FK), matching the `docs/ANTI_PATTERNS.md` "cross-schema DB FK between contexts" rule.
- Staff invite/deactivate use cases are scoped to the actor's `tenant_id` — a MANAGER can only manage staff in their own tenant.

**Tech Stack:**
- Repository pattern for `Tenant` and `HotsiteConfig`
- Slug uniqueness enforced at DB level (`UNIQUE(slug)`) and validated at application level before insert
- Chatbot cap enforcement queries Postgres directly (`chatbot_sessions`/`chatbot_messages` `COUNT`s) — never a per-instance `CachePort` cache, which would undercount independently on each Cloud Run replica and silently multiply an intended platform-wide/tenant-wide limit by the replica count

---

### **7. Billing Context (Supporting Domain, Tenant-Scoped)**

> **PARTLY BUILT** (Billing milestone): the `billing` schema (M25-S03), the `FeaturePrice` aggregate and its read use cases (M25-S04), and the `Subscription` and `BillingAccount` aggregates with their repositories (M25-S08) exist. The operator routes and the two operator events `SubscriptionSuspended` / `SubscriptionReactivated` are built too (M25-S15b), as are the access read (`GET /internal/billing/tenants/{id}/access` and `suspended-tenant-ids`, behind the shared `TenantAccessPort`), the registration route, the non-production dev-clock routes, the trial handler on `TenantProvisioned`, the backend tenant-access guard (M25-S16), the billing provider port with its fake provider (M25-S14) and the Platform hotsite revalidation handlers for the two events. `Charge` with `ApplyChargeFactService`, the issue / status-sweep / reconcile / self-heal / reminders / provider-events-purge jobs (six cron triggers), the manager routes (`billing.controller.ts`), the other events and their nine Notification handlers are built too (M26-S02 to S19a); so are the plan save (M26-S19b), cancel / reactivate (M26-S20), the real Asaas adapter (M26-S37), the operator price-list routes (M26-S38) and the whole tenant purge (M27: coordinator, sweep, discard, operator delete and retry, UC-132/141/147). The Stripe (USD) provider is M28 and not built.

**Purpose:** Ikaro charging its tenants — price list, subscription, charges, payment-provider integration, the access ladder (`TRIALING → ACTIVE → PAST_DUE → SUSPENDED`) and the entitlement set. The payment provider owns the money; Billing owns only three policies: the access ladder, the entitlement set and the clean-up (`docs/DOMAIN_MODEL.md` § Context 7: Billing Context).

**Owned Aggregates:**
- `Subscription` (1 per tenant) — status, suspension reason, currency/country/timezone snapshot, cycle, anchor day, trial end, period, `cancelAt`, `exempt`, plus child **items** (feature, tier, `startsAt`, `endsAt`; no price)
- `BillingAccount` (1 per tenant) — tax identity, legal name, billing email, address, provider customer id, accepted terms
- `Charge` — one bill for one period (+ `charge_lines` price snapshot; US tax lines are slice E, deferred past M28)
- `FeaturePrice` (platform-wide, no `tenant_id`) — feature × country × tier × cycle with dated `feature_price_versions`
- Supporting tables: `provider_events` (webhook inbox), `signup_registrations` (provisioning registration), `tenant_purge_jobs` / `tenant_purge_steps` (erasure coordinator), `provider_health`, `operator_audit`

**Responsibilities:** issue and track charges against the provider (`BillingProviderPort`: Asaas for BRL, Stripe for USD (M28, not built), a `FakeBillingProvider` outside production; the verified Asaas facts are in `docs/ASAAS_PROVIDER.md`); apply provider webhooks and reconcile; sweep statuses hourly; send every billing email; answer `TenantAccessPort`; own the operator touchpoints (`exempt`, `suspend`/`unsuspend`, `grace`, list-price changes); coordinate tenant erasure.

**Database:** schema `billing` (`docs/DATABASE_SCHEMA.md` § Schema: billing).

**Published Events:** `ChargeIssued`, `ChargePaid`, `SubscriptionPastDue`, `SubscriptionSuspended`, `SubscriptionReactivated`, `SubscriptionCancelled`, `PlanChanged`, `BillingReminderDue`, `SubscriptionPriceChangeAnnounced`, `TenantPurgeWarning`, `TenantPurgeRequested`, `TenantPurgeRootRequested` *(these three have their event classes and audit-log lines since M27-S02; the coordinator, built in M27-S13, publishes `TenantPurgeRequested` and `TenantPurgeRootRequested`, called by the daily sweep (M27-S22; scheduler job M27-S23, paused in production) and by the operator delete (UC-147); the warning's emitter is the sweep, M27-S22; the nine purge participants publish `TenantPurgeContextCompleted`, which Billing consumes under B-J1)* — consumed by **Notification** (billing emails), hotsite revalidation (suspend, reactivate, plan change) and every context as a purge participant, plus the shared `audit-log` consumer (`BillingAuditLogHandler`).

**Consumed Events:** `TenantProvisioned` (Platform), `TenantPurgeRequested` (BILLING and PROVIDER), `TenantPurgeContextCompleted` (all participants, UC-132). Deployed push DLQs are diagnostic. A stalled job shows as "sem progresso" on the operator grid, computed on read from persisted progress (M27-S15).

**Dependencies (the reviewed exceptions):**
- **Input:** callers across the system read access through the shared `TenantAccessPort` (§ Communication Patterns 4) — never Billing's repositories.
- **Billing → Platform (one narrow read):** the self-heal job (M26) creates subscriptions for tenants whose `TenantProvisioned` event was lost or dead-lettered, so it reads the tenant's country (`settings.localization.countryCode`), timezone (`settings.businessHours.timezone`), `slug` and `created_at` through a small read-only tenant-info port (`IBillingPlatformPort`, implemented by `billing-platform.adapter.ts` over the Platform read use case `GetTenantBillingInfoUseCase`; it returns `{ tenantId, slug, countryCode, timezone, createdAt }`; the `listTenantsCreatedBefore(cutoff, limit, after?)` keyset lister (M26-S08: a second target path, `ListTenantsCreatedBeforeUseCase`, of the same exact-path edge)); the **release backfill is migration SQL over `platform.tenants`**, not this port; the lister walks tenants through it and diffs against `subscriptions` in application code, never a cross-schema join; the access resolver additionally reads `created_at` for the 15-minute provisioning window) (precedent: Notification's `INotificationPlatformPort.getTenantInfo`), registered as an exact-path `permittedEdges` entry in `architecture-policy.json` (the adapter, plus one for `tenant-provisioned-billing.handler.ts` importing the `TenantProvisioned` event). The live trial handler stays event-driven and does not call Platform. Since M26-S24 `GetSignupEligibilityUseCase` also calls `getTenantInfo` to name the earliest unpaid tenant's slug in a signup session; nothing else in Billing reads Platform.
- **Platform → Billing (events only):** Platform's hotsite revalidation handlers (`subscription-suspended-hotsite-revalidation.handler.ts`, `subscription-reactivated-hotsite-revalidation.handler.ts`, M25-S25) subscribe to Billing's two events, one exact-path `permittedEdges` entry each; no call, no query.
- **Billing → Booking (Plano tab only; the read is built, M26-S18a; the plan save that throws on it is built, M26-S19b: B-R1 → B-U1 exclusive → the guard in one transaction):** removing `BOOKING` is rejected while any `PENDING`/`INFO_REQUESTED`/`APPROVED` booking or recurring schedule extends past the effective date (an availability alert never blocks) (`BILLING_FEATURE_IN_USE`). Billing asks through `BillingBookingPort` (`billing-booking.adapter.ts`, the one exact-path `permittedEdges` entry), which calls Booking's read-only `GetBookingFeatureRemovalImpactUseCase` and its `IFeatureRemovalBlockersRepository` read model (ids and dates, two tenant-scoped statements, no aggregate loaded). `BillingModule` imports the lighter `BookingFeatureRemovalModule`, not `BookingModule`, so Billing never pulls Booking's entities, handlers or controllers into its module graph or its integration harness. The `bookableUntil` cap is built (M26-S18b): it rides on the shared `TenantAccessPort` answer (no new Billing → Booking or Booking → Billing import), Booking's new-commitment paths take a shared per-tenant advisory lock and read it uncached before saving, and the plan save takes the same lock exclusive (`docs/LOCK_CATALOG.md` B-U1).
- **Billing → Notification:** none by call — emails flow through events; Notification has a global (`tenant_id IS NULL`) template lookup for Billing's platform-level templates (`findPlatformTemplate`, built in M26-S11; the 17 templates are never copied to a tenant). Freshness is Billing's job: it re-checks "charge still open" and "tenant not exempt" before publishing an email-triggering event or command; Notification does no re-check and has no read port into Billing.
- **Operator endpoints:** Billing's operator routes (`suspend`/`unsuspend`/`grace`, `exempt`, the non-production `dev` routes, and the `feature-prices` price-list routes, UC-112, built M26-S38) are guarded by `InternalApiGuard` + `PlatformAdminGuard`. `PlatformAdminGuard` lives in `src/shared/guards/platform-admin.guard.ts` (moved there from the Platform context by M25-S15a), so a Billing controller uses it with no `permittedEdges` entry. The operator routes themselves (`suspend`, `unsuspend`, `grace`, `exempt`, the investigation list) are built (M25-S15b, `InternalBillingOperatorController`); the price-list routes are `InternalBillingPricesAdminController` (`internal/billing/feature-prices`), and the dashboard's owner-tenant operator routes are `BillingOwnerOperatorController` (`/billing/operator/...`, guarded for the Ikaro owner tenant's manager, not by `PlatformAdminGuard`).
- **External:** Asaas; Stripe from M28, not built (hosted pages, webhooks), Cloud Scheduler → Pub/Sub triggers for the jobs.

**Tenant Isolation:**
- Every Billing table is scoped by `tenant_id` with composite `(tenant_id, id)` FKs, **except** the platform-wide `feature_prices`, `feature_price_versions` and `provider_health`, `provider_events` whose PK is `(provider, event_id)` (the webhook dedupes before it can resolve a tenant), and `signup_registrations`, whose `tenant_id` is NULL until the `TenantProvisioned` handler completes the registration (the row is created before the tenant exists) — listed in `docs/TENANT_ISOLATION_STRATEGY.md`. Cross-tenant jobs (issue, sweep, reminders, reconcile, self-heal, provider-events purge, tenant purge) select through their own standalone indexes because no tenant id arrives with a trigger.
- Billing never mutates a Platform tenant row (a payment problem is not an offboarding; a tenant has no active flag since M27-S03e) and never mutates the manager's `isPublished`: effective published = manager's flag AND tenant operational.

**Built ports (M25):** `ISubscriptionRepository` (`findByTenantId`, `findByTenantIdForUpdate` = lock B-R1, `save` with an optimistic `version` check, items written only when the aggregate's `itemsDirty` flag is set; `findFreshByTenantId` = the committed row, never cached, no lock, for a job's re-check of another instance's change, plus the bulk reads `listSuspendedTenantIds`, `listPurgingTenantIds` (M27-S21), `findTenantIdsNotEntitledTo`, `listSummaries`, the job selectors `findDueForIssueForJob`, `findTrialEndedForJob`, `findTrialEndingForJob`, `findGraceExpiredForJob` and `findCancelDueForJob` (ids and dates only, re-read under B-R1; the first, `findDueForIssueForJob`, is M26-S05), `listMerchantProfileKeys` and `findExistingTenantIds`) and `IBillingAccountRepository` (`findByTenantId` hydrates `countryCode` from the tenant's subscription row; `save` never writes it), both M25-S08. Added since: `IChargeRepository` (M26-S02 onwards: reads, the locked `findByIdForUpdate`/`findByIdsForUpdate`, `save`, `claimForProviderCreation` and the cross-tenant `list*ForJob` selectors), `IProviderEventRepository` (the webhook inbox: `insertIfAbsent`, `exists`, `existsProcessedAfter`, `deleteOlderThanBatch`), `IProviderHealthRepository` (per merchant-profile key: `findByKey`, `listFrozenKeys`, `save`, `recordReconcileOk`, `recordHealthReadOk`/`recordHealthReadFailure`, `setFreeze`), `IFeaturePriceRepository` (M25-S04; writes added by M26-S38), `ISignupRegistrationRepository` (M25-S09; `deleteReserved` and the tenant id and reservation time on its history entries since M26-S24) and `ISignupRegistrationLockPort` (the B-A1 advisory lock; M25-S09), with `GetSignupEligibilityUseCase` and `ReleaseSignupRegistrationUseCase` (M26-S24), `IOperatorAuditRepository` (M25-S15b), `ITenantPurgeJobRepository` and `IBillingTenantEraserRepository` (M27: the purge coordinator and Billing's own purge step), `IBillingKpiRepository` and `IBillingAccessCacheControl`, `IBillingPlatformPort` (above), `IBillingBookingPort` (M26-S18a: the BOOKING-removal guard read, see Billing → Booking above), the `BillingProvisioningConfig` value (`APP_ENV` and the owner-tenant slug, provided once by `BILLING_PROVISIONING_CONFIG_PROVIDER` in `infrastructure/config/billing-config.providers.ts`, registered by `BillingModule`: a plain value, not a port; M25-S07) and `BillingProviderPort` with its registry (`BillingProviderRegistryPort`) and the `FakeBillingProvider` (M25-S14; the real Asaas adapter is built, M26-S37). The clock the use cases read is the shared `IClock`, with `IDevClockControl` for the non-production clock routes (`src/shared/ports/`, not Billing ports). `Subscription` raises `SubscriptionSuspended` / `SubscriptionReactivated` (M25-S15b; the repository drains them into the outbox in the transaction of the save), `BillingAccount` raises none; the operator-refusal domain errors have wire codes since S15b, M26-S15 added the payment codes (`BILLING_CHARGE_NOT_PAYABLE`, `BILLING_ADDRESS_REQUIRED`, `BILLING_PROVIDER_UNAVAILABLE`, `BILLING_CHARGE_NOT_FOUND`), the plan codes shipped with S17 and S19b and the cancel / reactivate codes (`BILLING_CANCEL_NOT_ALLOWED`, `BILLING_REACTIVATE_NOT_ALLOWED`) with S20, and M27 added the purge and discard codes (`docs/ERROR_CATALOG.md` § Code Origins).

**Tech Stack:** repository pattern per aggregate; paying a `Charge` may move the `Subscription` back to `ACTIVE` in one transaction under `findByTenantIdForUpdate` (`docs/LOCK_CATALOG.md`); provider I/O is never inside `txManager.run()`.

---

## Future Scaling: Microservices

If Ikaro grows beyond single business:

```
Current (MVP Modular Monolith):
  Single PostgreSQL
  All contexts in one Node.js process (NestJS modules)
  Event bus: GCP Pub/Sub Emulator (Docker locally) · GCP Pub/Sub (production)
  BFF: separate NestJS service in apps/bff/

Future (Microservices — only if needed at scale):
  Database per context (Loyalty DB, Notification DB, etc.)
  Separate Node.js processes per context
  Event bus: same GCP Pub/Sub (or Kafka via IEventBus swap)
  API Gateway (BFF) routes to appropriate service
```

Current architecture supports this evolution without major changes.
