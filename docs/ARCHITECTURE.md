# System Architecture & Hexagonal Design - Ikaro

> **When to load:** orienting on the system: the modular monolith with hexagonal layers, the high-level diagram, the repository slice shape and how multi-tenancy is enforced; full trees are in `docs/REPOSITORY_STRUCTURE.md`, context boundaries in `docs/BOUNDED_CONTEXTS.md`.
> **Tags:** backend, bff, web

## Overview

Ikaro is designed as a **Modular Monolith** using **Hexagonal Architecture (Ports & Adapters)**. This ensures that the core business logic is isolated from external technologies (Database, APIs, UI), making the system highly testable and maintainable.

---

## High-Level System Diagram

```mermaid
graph TD
    subgraph "Web Layer (Next.js 16 — apps/web)"
        Hotsite[Hotsite Render Engine<br/>public, unauthenticated]
        Dashboard[Dashboard Backoffice<br/>authenticated - Customer & Staff]
    end

    subgraph "BFF — apps/bff (separate NestJS service)"
        BFF[Backend-for-Frontend<br/>sole entry point for Web Layer]
    end

    subgraph "Backend — apps/backend (NestJS Modular Monolith)"
        BC1[Booking Context]
        BC2[Customer Context]
        BC3[Loyalty Context]
        BC4[Notification Context]
        BC5[Staff Context]
        BC6[Platform Context]
        BC7[Billing Context]
        EB[(IEventBus Port<br/>GCP Pub/Sub)]
    end

    subgraph "Infrastructure"
        DB[(PostgreSQL 17<br/>Cloud SQL)]
        OAuth[Google OAuth 2.0]
        Email[IEmailSender Port<br/>Brevo adapter]
        Storage[S3-compatible Storage<br/>GCS adapter]
        Secrets[GCP Secret Manager]
    end

    Hotsite -->|GET /public/platform/manifest/:slug — manifest| BFF
    Dashboard -->|Authenticated API calls + JWT| BFF
    BFF -->|Validates JWT · injects tenantId| BC1
    BFF -->|Validates JWT · injects tenantId| BC2
    BFF -->|Validates JWT · injects tenantId| BC3
    BFF -->|Validates JWT · injects tenantId| BC5
    BFF -->|Validates JWT · injects tenantId| BC6
    BFF -->|Validates JWT · injects tenantId| BC7
    BC1 -->|publishes events| EB
    BC5 -->|publishes events| EB
    BC6 -->|publishes events| EB
    BC7 -->|publishes events| EB
    EB -->|BookingCompleted| BC3
    EB -->|its subscribed events| BC4
    BC3 -->|ServicePointsEarned, PointsExpiringSoon| EB
    BC4 -->|sends| Email
    BC1 & BC2 & BC3 & BC4 & BC5 & BC6 & BC7 -->|queries| DB
    BFF -->|Google OAuth callback| OAuth
    BC1 -->|photo upload/download| Storage
    BC6 -->|hotsite images| Storage
```

---

## Repository Slice Orientation

- **Backend:** canonical bounded contexts live under `apps/backend/src/contexts/<context>/`.
- **BFF:** business-owned code lives in `apps/bff/src/features/<capability>/`; `auth` is the technical slice (the BFF has no `uploads` slice; uploads go through the booking and hotsite endpoints).
- **Web:** business-owned code lives in `apps/web/features/<domain>/`; `dashboard` and `hotsite` are shell slices.
- **Shared code:** `shared/` is cross-cutting only; it must not become a dumping ground for feature-owned logic.

---

## 4. Hotsite & Dashboard Logic

### **Hotsite Manifest (UC-001, UC-011)**
The BFF serves a dynamic `Hotsite Manifest` (JSON) to the web hotsite shell. The manifest defines the branding (colors, logo) and the layout (which modules to render) for a specific tenant slug, while the route composition stays in `apps/web/shells/hotsite/` and the hotsite page model lives in `apps/web/features/platform/hotsite/`.

### **Role-Based Dashboard (UC-003+ )**
The Dashboard shell uses the JWT role (`STAFF`, `MANAGER` or `CUSTOMER`) to load the appropriate UI modules and enforce client-side permissions (manager-only routes such as settings, team, hotsite and resources are listed in `apps/web/proxy.ts`). Composition stays in `apps/web/shells/dashboard/`; domain-owned booking, customer, staff, and platform logic stays in the matching feature slice.

---

## Hexagonal Architecture (Ports & Adapters)

Each Bounded Context (e.g., Booking) follows the same internal structure to ensure isolation.

### 1. **The Core (Domain Layer)**
- **Entities:** Business objects with identity (e.g., `Booking`).
- **Value Objects:** Objects defined by attributes (e.g., `Money`, `TimeOfDay`).
- **Domain Events:** Significant business occurrences (e.g., `BookingApproved`).
- **Domain Services:** Logic that doesn't fit in a single entity.
- **Rules:** NO dependencies on any external libraries or frameworks.

### 2. **The Ports (Application Layer)**
- **Input Ports (Use Cases):** Concrete classes defining what the system can do (e.g., `RequestBookingUseCase`); only output ports are interfaces.
- **Output Ports (Gateways):** Interfaces defining what the system needs from the outside (e.g., `IBookingRepository`, `IEmailSender`).
- **Use Case Handlers:** Orchestrate the domain entities to fulfill a request.

### 3. **The Adapters (Infrastructure Layer)**
- **Driving Adapters (Input):**
  - REST Controllers (NestJS).
  - Internal Event Listeners.
  - **Scheduled Tasks (Cron Jobs):** Cloud Scheduler publishes to `cron-*` Pub/Sub topics (full list and consumers: `infra/terraform/pubsub-catalog.json`). Consumers include booking and admin-schedule reminders, loyalty expiry and its warning, the availability-alert sweep and expiry, recurring-schedule approval expiry, the outbox relay, the chatbot, lead-form and resource-occupancy retention purges, the chatbot provider-balance poll, and the Billing jobs (charge issuing, status sweep, provider reconcile, reminders, self-heal, provider-events purge, and the daily tenant-purge sweep, M27).
  - CLI Commands (operator scripts under `scripts/`, e.g. `provision-tenant.sh`, `billing-operator.sh`).
- **Driven Adapters (Output):**
  - `TypeOrmBookingRepository` (TypeORM).
  - `BrevoEmailAdapter` (production) and `MailhogEmailAdapter` (local), behind the `IEmailSender` port.
  - `GcsSignedUrlAdapter` (GCS signed URLs for photo uploads, `apps/backend/src/shared/infrastructure/gcs/gcs-signed-url.adapter.ts`).

---

## Folder Structure (Pattern)

Within the monorepo, each context looks like this (verified against `apps/backend/src/contexts/booking/`):

```text
src/contexts/booking/
├── domain/                # Pure business logic — flat, no entities/ subfolder
│   ├── *.aggregate.ts     # booking.aggregate.ts, service.aggregate.ts, schedule-closure.aggregate.ts, ...
│   ├── events/
│   ├── commands/          # cron-emitted Command classes (distinct from DomainEvent)
│   ├── errors/
│   └── services/          # domain services, e.g. availability.service.ts
├── application/           # Orchestration
│   ├── use-cases/
│   ├── ports/             # Interfaces (Repositories, Clients)
│   ├── services/          # application-level services (logic shared by use cases and jobs)
│   ├── helpers/           # pure helpers/types used by BOTH use cases and jobs (only when shared)
│   ├── jobs/               # cron job classes — batch orchestrators above use cases
│   └── dtos/
├── infrastructure/        # External implementations — flat, no adapters/ wrapper: an adapter that is not a repository, handler or cross-context one gets a folder named for what it adapts (`localization/`, `frontend-revalidation/`)
│   ├── controllers/       # REST API
│   ├── repositories/      # TypeORM repository adapters
│   ├── entities/          # TypeORM entity classes
│   ├── events/            # event/trigger handlers
│   ├── http/              # <context>-error.mapper.ts
│   ├── migrations/
│   └── cross-context/     # sanctioned cross-context Port+Adapter (docs/BOUNDED_CONTEXTS.md § Rule 1); by convention `<this-context>-<other>.adapter.ts`, this context first (`booking-customer.adapter.ts`, `billing-tenant-access.adapter.ts`)
├── booking.module.ts      # NestJS Module definition — at the context root, not inside infrastructure/
└── booking-purge.module.ts # M27: each purge participant wires its eraser in its own <ctx>-purge.module.ts (imported by AppModule, not by the context module)
```

---

## Communication Patterns

### **1. Synchronous (Internal API)**
- When the BFF needs data from multiple contexts, it orchestrates those reads through the owning feature slice and the relevant backend read use cases.
- **Rule:** Contexts should rarely call each other synchronously to avoid tight coupling.

### **2. Asynchronous (Domain Events)**
- **The Contract (Port):** We use a technology-agnostic `IEventBus` interface. The domain layer only knows how to `publish` and `subscribe`, never how the message is physically transported.
- **Local Development:** **GCP Pub/Sub Emulator** running in a Docker container (`google/cloud-sdk`). This ensures developers test real asynchronous behaviour, retries, and dead-letter subscriptions locally with full parity to production.
- **Production:** **GCP Pub/Sub** (managed, serverless). Swapping to another broker (AWS SQS, Apache Kafka) requires only a new **Adapter** implementation — the domain layer never changes.
- **Robustness (Idempotency):** Every event consumer (handler) must be **Idempotent**. This means if a message is delivered twice (at-least-once delivery), the system state remains consistent.
- **Technology Mapping:**
  - *Publisher:* `BookingContext` completes a wash → `eventBus.publish(new BookingCompleted(data))`.
  - *Subscriber:* `LoyaltyContext` → `eventBus.subscribe('BookingCompleted', handleLoyaltyUpdate)`.
- **Transactional guarantee (`shared.outbox` / `shared.inbox`, TD24):** `IEventBus.publish()`'s implied contract — a published fact reaches consumers exactly-once *in effect* — is made real by a transactional outbox on the publish side and a shared inbox on the consume side, **for consumers whose write path is idempotency-safe** (loyalty/staff via a DB unique constraint, notification via `shared.inbox`'s atomic `tryClaim`/`unclaim`). One known exception: notification's multi-recipient dispatch (`dispatchTemplatesToMany`) can still resend to already-successful recipients after a partial batch failure — see `td/TD08-AUDIT-REMEDIATION-BACKLOG.md` AUD-004 item 3, still open. Both `shared.outbox`/`shared.inbox` are **shared transport infrastructure, not a bounded context** — the same category as Pub/Sub itself, not a bounded context of its own alongside Booking/Loyalty/Notification/Customer/Staff/Platform/Billing. See `docs/DATABASE_SCHEMA.md`'s `Schema: shared` section and `docs/DOMAIN_EVENTS.md` for the full design.

---

## Multi-Tenancy Enforcement

The architecture enforces tenant isolation at the **Adapter Layer**:
- **Persistence Adapter:** Nothing injects the tenant filter for you. Every repository method takes an explicit `tenantId` argument and writes `WHERE tenant_id = :tenantId` itself (no tenant-aware base class, subscriber or row-level security), which is why the multi-tenancy rule in `CLAUDE.md` §2 is a review and test obligation.
- **Controller Adapter:** The global `RequestInterceptor` (`shared/request/request.interceptor.ts`) reads the `X-Tenant-ID` and `X-Actor-*` headers into the `RequestContext` (AsyncLocalStorage) and loads the tenant settings; `/health`, `/internal`, `/cron` and `/pubsub` bypass it.
- **Security:** Use cases always require a `tenantId` parameter to ensure operations are scoped correctly.

---

## Key Benefits for Ikaro

1. **Independent Testing:** We can test the `Booking` use cases with a "MemoryRepository" (no DB needed).
2. **Tech Agnostic:** If we switch from Brevo to another email provider, we only change one adapter in `infrastructure/`.
3. **Module Isolation:** If `Loyalty` grows too big, we can extract it into a microservice by changing its adapters to use HTTP instead of internal calls.

---

**Status:** Phase 2 - Technical Architecture  
**Next:** `DATABASE_SCHEMA.md` (Multi-tenant Table Design)

Probe line.
