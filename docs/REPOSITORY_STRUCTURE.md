# Ikaro — Repository Structure

> **When to load:** creating files in unfamiliar locations, answering architecture questions, or setting up a new context module.
> **Tags:** agent-process, backend, bff, web

---

## Monorepo (pnpm workspaces)

```text
.
├── apps/
│   ├── backend/          # NestJS modular monolith
│   │   └── src/contexts/ # booking/ customer/ staff/ loyalty/ notification/ platform/ billing/ (schema, price-list, subscription and billing-account aggregates and repositories, the access, operator, registration and dev-clock use cases; the Charge, ChargeLine and ProviderEvent model and repositories; the Charge flow's use cases are built: issue-charge and creation retry, status sweep, reconcile, self-heal and suspension freeze, dunning reminders and the `provider_events` purge, each with its `cron/billing-*` trigger (M26-S05..S10), the provider webhook processing, the dev simulate endpoint, the manager summary, charge-history, billing-identity, payment-link/return and plan catalog/preview reads, and the BOOKING-removal guard and `bookableUntil` cap (M26-S04, S13..S18b), and the plan save and trial confirm (`PUT /billing/plan`, `POST /billing/plan/confirm`, M26-S19b) are built too; so are cancel and reactivate (M26-S20), the real `AsaasBillingProvider` (M26-S37), operator price changes (M26-S38), the owner operator routes (M26-S42), tenant purge (M27: discard, operator delete and retry, the participants, the coordinator and the daily sweep) and the `TenantPurgeJob` aggregate with its append-only `TenantPurgeStep`s, `ITenantPurgeJobRepository` (the B-J1 row lock) and the `TenantPurgeWarning` event (M27-S02))
│   ├── bff/              # NestJS BFF (feature slices under src/features/)
│   └── web/              # Next.js 16 (domain features + shell slices + shared/)
├── packages/
│   ├── types/            # shared TypeScript types / DTOs and error codes; `protocol/` subpaths are what the backend imports for wire contracts
│   ├── config/           # shared ESLint, tsconfig, Prettier configs
│   ├── observability/    # shared BaseAppLogger (backend + bff each subclass it)
│   ├── env-validation/   # shared validateEnvWithSchema() (backend + bff env.validation.ts)
│   ├── hotsite-templates/ # the hotsite template catalogue: definitions, per-locale copy, versioned image assets + append-only asset manifest (README.md is the maintainer guide)
│   ├── http-utils/       # shared HTTP helpers (client IP; bff + web)
│   ├── i18n/             # shared locale files + supported-locale and country defaults
│   ├── infra-scripts/    # shared infra/tooling scripts (Terraform env contract, Pub/Sub catalog, hotsite asset sync)
│   ├── nestjs-http/      # shared NestJS HTTP module helpers (backend + bff): error filter base, Zod pipe, tenant-access decorators
│   ├── validation/       # shared validation primitives and request schemas (phone/email, address, booking, tenant settings …)
│   └── architecture-check/ # full-codebase static architecture validation (detectors + `architecture-policy.json`: contextDependencyMatrix, VO registry, harness registrations, max-lines exceptions); the policy's `contextDependencyMatrix.permittedEdges` is also what `scripts/dependency-cruiser.config.cjs` (dep-cruise) enforces
├── infra/
│   ├── terraform/        # GCP resources (Cloud Run, Cloud SQL, Pub/Sub, Secret Manager) — modules/, envs/{staging,prod}/, foundation/; see infra/terraform/README.md
│   └── docker/           # otel-collector image (infra/docker/otel-collector/)
├── .github/workflows/    # CI/CD pipeline YAML files
├── scripts/              # repo tooling: pre-pr.sh, local-e2e.sh, provision-tenant.sh, relay-vm-up/down.sh, billing-operator/simulate/clock-advance.sh, external-review.sh, pr-round-status.sh, heavy-lock.sh, local-int.sh, integration-run.cjs, dep-cruise, attw and knip helpers
├── knip.config.ts · sonar-project.properties  # unused-code and SonarCloud configuration
├── docker/               # docker-compose.yml, init-db.sh (local dev); each app owns its Dockerfile
├── .githooks/            # pre-push hook
├── .claude/              # agent commands, skills and settings
├── .copilot/context.md   # canonical agent context (symlinked as AGENTS.md, CLAUDE.md, gemini.md)
├── docs/                 # source of truth documentation (see CLAUDE.md §10)
├── journeys/             # canonical journeys + HTML prototypes per actor (guest/customer/staff/manager/shared); index: journeys/README.md
├── design-system/        # generated output for prototypes, never hand-edited: token CSS, compiled `css/prototype.css`, shell partials, catalog HTML equivalents (`pnpm design-system:*`); see design-system/README.md and docs/DESIGN_SYSTEM.md
├── prototypes/           # prototypes built from the design system, including journeys exported from the real components; see prototypes/README.md
├── plan/                 # milestone plans (M*.md) and their IMPLEMENTATION_DETAILS files
├── td/                   # technical-debt files (TD*.md), stories in the same schema as milestones
└── archive/              # superseded docs — never load
```

---

## Backend target structure

Backend is already in the canonical shape and should stay close to this layout:

```text
apps/backend/src/
├── config/
├── contexts/
│   ├── billing/       # schema (M25-S03); aggregates land story by story: FeaturePrice (M25-S04), Subscription and BillingAccount (M25-S08) and Charge, ChargeLine and ProviderEvent (M26-S02) are built, and the Charge flow's use cases, the seven `cron` trigger routes (`cron-billing.controller.ts`, including `billing-tenant-purge`), the webhook, manager read, payment, identity and plan-read use cases (M26-S04..S18b), the plan save and trial confirm (M26-S19b), cancel and reactivate (M26-S20), operator price changes (M26-S38), the owner operator routes (M26-S42) and the tenant-purge coordinator, sweep and PROVIDER/BILLING participants (M27) are built too; the access resolution (the shared `TenantAccessPort`, its adapter and the `CachingSubscriptionRepository` cache, M25-S13), the internal operator, registration, access and dev-clock controllers, the billing provider port with its registry and fake provider and Asaas event normalizer (M25-S14), the real `AsaasBillingProvider` (M26-S37), and the signup-registration lock adapter (`infrastructure/locks/`) are built
│   ├── booking/
│   │   ├── domain/
│   │   ├── application/
│   │   └── infrastructure/
│   ├── customer/
│   ├── loyalty/
│   ├── notification/
│   ├── platform/
│   └── staff/
├── eslint/            # local ESLint rule specs (persistence-boundary, restricted-imports-syntax, like-pattern-syntax)
├── health/
├── shared/
├── test/
├── app.module.ts
├── main.ts
└── tracing.ts
```

### Per-context structure (`apps/backend/src/contexts/<context>/`)

```text
├── domain/           # entities, value objects, events, domain services (no framework deps)
├── application/      # use cases, port interfaces, DTOs
└── infrastructure/   # adapters: TypeORM repos, REST controllers, Pub/Sub publishers, HTTP clients
    └── migrations/   # TypeORM migrations scoped to this context's schema
```

### Shared folder (`apps/backend/src/shared/`)

Cross-cutting concerns ONLY. Domain objects and repositories are NEVER here, and neither are use cases — with three carve-outs: `purge/` (M27, the tenant-purge participant kit: the `TenantPurgeRequested`, `TenantPurgeContextCompleted` and `TenantPurgeRootRequested` event classes, `BatchEraser`, `TenantPurgeParticipantHandler` and `TenantPurgeCompletionPublisher`, technical work checkpoints and evidence ports, shared because nine participants across seven contexts publish or consume them and no one context owns them; each context wires its own participant in `<context>-purge.module.ts`, and the work-checkpoint/evidence ports are `shared/ports/tenant-purge-*.port.ts`), `application/use-cases/log-domain-event.use-case.ts`, the cross-cutting `audit-log` consumer every context's `<Context>AuditLogHandler` calls (M23-S36), and `application/jobs/`, the tenant-looping cron runner every context's jobs call (`TenantJobRunner`, M25-S22; it sits in `application/` because a job may never import `shared/infrastructure/`).

```text
apps/backend/src/shared/
├── ports/            # IEventBus, IOutboxRepository, ITransactionManager, ITriggerBus … (cross-cutting ports only; each context's repository ports live in its own application/ports/) — no barrel index.ts (ESLint enforced); Billing's `clock.port.ts` (M25-S12) and `tenant-access.port.ts` (M25-S13, the one access contract every context injects); the M27 `tenant-purge-*.port.ts` files
├── application/      # use-cases/log-domain-event.use-case.ts (the shared audit-log consumer, M23-S36) and jobs/ (TenantJobRunner + localTimeWindow, the shared tenant-looping cron runner, M25-S22)
├── domain/           # AggregateRoot, DomainEvent, ValueObject base classes, plus Command, the event envelope, system actor, UUIDv7 and storage-prefix assertion — no barrel index.ts
├── value-objects/    # Email, PhoneNumber, Address, Money, HexColor, Timezone, TimeOfDay, CalendarDate, Slug, CountryCode, SeoTitle, SeoDescription, TaxId
│                     # (plus the plain-type files business-hours.vo.ts and tenant-settings-data.ts — interfaces, not VO classes)
├── utils/            # deepMerge, startOfDayUTC, endOfDayUTC, todayUTC, todayInTimezone, localDateTimeToUTCIso,
│                     # utcDateToLocalDate, utcDateToLocalHHMM, getUtcWeekDayName, plus calendar-date.ts (addDaysUTC, addMonthsUTC,
│                     # localDayBounds*), escapeLikePattern, escapeHtml, redact-email/storage-path-for-logging, text-normalization —
│                     # `ls apps/backend/src/shared/utils/` is the authoritative list
├── schemas/          # shared Zod schemas (country-code.schema.ts)
├── request/          # RequestContext (request-scoped), RequestInterceptor, correlation middleware
├── observability/    # app-logger only (BaseAppLogger subclass); OTel/tracing code lives in packages/observability and apps/backend/src/tracing.ts
├── http/             # Shared validation-error mappers (address, VO, clock); the RFC 9457 ProblemDetail type lives in packages/types
├── guards/           # role guards used by more than one context
├── decorators/       # cross-cutting decorators (e.g. @Public())
├── filters/          # cross-cutting exception filters (RFC 9457 error filter)
├── infrastructure/   # transaction manager, typeorm helpers, cross-cutting adapters, audit-log/ (AuditLogHandlerBase), outbox/, inbox/, cache/,
│                     # event-bus/, gcs/, clock/, database/ (Cloud SQL connector), purge/ (work repository, kit module), migrations/ (shared schema)
├── purge/            # M27 tenant-purge participant kit (see above), events/ included
└── database/         # data-source.ts, seed.ts and the seed fixtures
```

**Context isolation rule:** a context module MUST NOT import from another context's path. Only `src/shared/` is importable across contexts, except the exact paths listed in `packages/architecture-check/architecture-policy.json#contextDependencyMatrix.permittedEdges` (adapters in `infrastructure/cross-context/`, handlers importing another context's events).

---

## BFF target structure

The BFF mirrors backend ownership by feature slice. Domain-owned code uses the canonical domain names; technical slices stay explicit.

```text
apps/bff/src/
├── features/
│   ├── auth/                 # technical slice: OAuth, JWT issuance, tenant selection
│   ├── billing/              # domain slice (partly built): `GET /v1/billing/access` (M25-S13, role-reduced); the Asaas provider webhook route (`billing.webhook.public.controller.ts`, M26-S04); the manager reads (`GET /v1/billing/summary`, `/charges`, `/identity`, `/plan`), `PUT /v1/billing/identity`, `POST /v1/billing/plan/preview` and the two payment routes (`billing.controller.ts`, M26-S14..S17), and public prices (`billing.public.controller.ts`, M26-S23) are built; the plan save (`PUT /v1/billing/plan`) and trial confirm (`POST /v1/billing/plan/confirm`) routes are built too (M26-S19b), as are cancel, reactivate (M26-S20) and discard (`POST /v1/billing/{cancel,reactivate,discard}`, M27) and the owner operator routes `/v1/billing/operator/**` (`billing-operator.controller.ts`, M26-S42; delete and purge retry, M27-S18)
│   ├── booking/              # domain slice: bookings, schedule, services, attachments, resources, recurring schedules, availability alerts, scheduling exceptions
│   ├── customer/             # domain slice
│   ├── loyalty/              # domain slice
│   ├── platform/             # domain slice: hotsite and templates, tenant settings, manifest, lead form, chatbot, self-signup
│   ├── staff/                # domain slice
│   └── uploads/              # NOT a current slice — would exist only if the signed-url flow became genuinely shared
├── shared/                   # cross-cutting transport and infra helpers only
├── config/
├── health/
├── test/
├── main.ts
├── tracing.ts
└── app.module.ts
```

### BFF root-level exceptions

- `features/` is the primary business-owning tree.
- `shared/` is for reusable transport, guards, interceptors, and observability code only (today: `auth/`, `decorators/`, `domain/`, `filters/`, `guards/`, `http/`, `middleware/`, `observability/`, `request/`, `types/`).
- `config/` and `health/` remain root-level app concerns.
- `main.ts` and `app.module.ts` remain at the root.

### BFF placement rules

- `schedule`, `services`, and booking-related attachment flows belong inside `features/booking/`.
- `platform/hotsite` belongs inside `features/platform/`, not a standalone hotsite domain.
- Public and authenticated endpoints for the same capability stay together unless auth boundaries require a hard split.
- Controllers sit at the feature slice's root (`<domain>.controller.ts`, `<domain>.public.controller.ts`); the BFF has no `presentation/application/infrastructure` subfolders (`docs/BFF_ARCHITECTURE.md` § Module & Controller Naming Conventions).
- Response shaping and repeated mapping belong in the slice's `<domain>.mapper.ts` (plain functions).

---

## Web target structure

The web app is route-driven at the top, but feature-owned underneath. Dashboard and hotsite are shell slices, not business domains.

```text
apps/web/
├── app/                     # Next.js routes and layouts only
│   ├── [slug]/
│   ├── dashboard/
│   ├── auth/
│   ├── bookings/            # guest info-submission page (bookings/[id]/submit-info)
│   ├── select-staff-tenant/
│   ├── switch-tenant/
│   ├── v1/[...path]/        # same-origin gateway to the BFF (see docs/BFF_ARCHITECTURE)
│   ├── api/
│   └── layout.tsx, page.tsx, not-found.tsx, robots.ts, sitemap.ts, globals.css
├── proxy.ts                 # route protection (Next.js 16 proxy, formerly middleware)
├── features/
│   ├── auth/
│   ├── billing/              # partly built: components/ the Assinatura page (BillingPage and its tabs), FeatureGate and the locked screens, SubscriptionBanner, DismissedBannersProvider, the suspended notices, the cancel and discard confirmations, operator/ (accounts, prices) and public/ (trial signup); hooks/ (summary, plan, pay, banner dismissal, operator, signup); model/ (view model, banner-state); api/; legal/, utils/, test/
│   ├── booking/
│   ├── customer/
│   ├── loyalty/
│   ├── platform/
│   │   └── hotsite/
│   └── staff/
├── shells/
│   ├── dashboard/
│   └── hotsite/
├── shared/
│   ├── components/
│   │   ├── hotsite/
│   │   └── ui/
│   ├── lib/                 # illustrative: `ls apps/web/shared/lib` is authoritative
│   │   ├── address/ api/ auth/ billing/ design-tokens/ dialog/ eslint/
│   │   ├── feedback/ formatting/ health/ i18n/ preferences/
│   │   └── runtime-env/ timing/ unsaved-changes/ upload/
│   └── utils/
├── providers/
├── i18n/
├── design-system/          # component catalog, token and shell generators (docs/DESIGN_SYSTEM.md)
└── e2e/
```

### Web root-level exceptions

- `app/` remains the routing and layout surface.
- `features/` is the business-owning tree for billing (partly built), booking, customer, loyalty, platform, staff, and auth (`uploads` is not a current slice — see the BFF tree above for the condition under which it would become one).
- `shells/` owns route-composition only.
- `shared/` is for cross-surface primitives and helpers only.
- `providers/` stays root-level because it is app-wide composition.
- `i18n/request.ts` remains a thin Next Intl request entrypoint.
- `e2e/` remains at the root for Playwright specs and helpers.

### Web placement rules

- Domain-owned code lives under `features/<domain>/`.
- Feature-local transport helpers: `customer` and `loyalty` use flat `api.ts` (client-safe) and `api.server.ts` (server-only) at the feature root, and `auth` only a flat `api.ts`; `booking`, `staff` and `billing` use an `api/` folder with `<resource>.ts` / `<resource>.server.ts` files; `platform` has both the flat files and an `api/` folder. Follow the convention of the feature you are editing.
- Feature-local non-transport shared logic belongs in sibling folders such as `model/`, `hooks/`, `components/`, or `utils/`, depending on the concern.
- Which UI layer a new piece belongs to (primitive, composed pattern, feature component, shell, page), what each may import and what ESLint enforces: `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model.
- A large screen area under `components/` is grouped by flow, not left flat: `features/booking/components/dashboard/bookings/` holds `mark-complete/`, `reschedule/`, `recurring/`, `detail/`, `sheets/`, `queue/` and `new-booking/`, each component beside its spec. A `hooks/` or `model/` file does not import from a `components/` directory (`shared/components/ui/**` excepted); a type both sides share lives in `model/` (e.g. `model/booking-detail-state.ts`, `model/booking-submission-status.ts`), and a value a component owns, such as the dashboard topbar status, is passed into the hook by the component. ESLint's `no-restricted-imports` rule in `apps/web/eslint.config.js` enforces it for `features/*/hooks`, `features/*/model` and `shells/*/model`; it sees static imports, `import type` and `export … from`, not a dynamic `import()`.
- `features/platform/hotsite` owns hotsite page-model logic, manifest shaping, and public fetchers.
- `shells/dashboard` owns authenticated dashboard composition and shell-only presentation.
- `shells/hotsite` owns public route composition only.
- Route files stay thin and delegate reusable logic into the owning feature or shell slice.
- Shared UI primitives live only under `shared/components/ui/`; the one exception is the public hotsite's branded components under `shared/components/hotsite/`: the feedback components read only `--ba-radius`, `--ba-body-font` and `--ba-heading-font`, and the secondary-surface pieces (`BrandedPanel`, `brandedFieldStyle`, `BrandedMutedText`, `brandedSurfaceStyle`) and the form-control atoms (`BrandedInput`, `BrandedTextarea`, `BrandedSelect`) read `--ba-secondary` and its derived `--ba-secondary-text`, `--ba-secondary-accent`, `--ba-secondary-muted` and `--ba-field-border` (`docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception).
- Shared transport helpers live under `shared/lib/`.
- Shared pure utilities live under `shared/utils/`.
- **Actor-scoped view of another domain's aggregate** (e.g. a Customer reading/mutating their own Booking or Loyalty data): the *transport* (fetchers, and hooks that wrap them) and the domain logic live in the *owning* domain's slice (`booking`/`loyalty`), never the actor's own slice (`customer`) — matches the existing Staff-facing pattern. Decided 2026-07-23 per TD31 Story 11, closing a prior undocumented split where Customer-facing Booking/Loyalty transport had drifted into `features/customer/`. See `.copilot/context.md` §11 for the export-naming convention (e.g. `cancelBookingAsCustomer`).
- **Customer-shell pages** (the `my-account` booking list/detail/cancel/reschedule, loyalty) live together in `features/customer/components/my-account/` and import the owning slice's fetchers — they are one surface, the same way `features/booking/components/dashboard/` groups the staff screens. Clarified at M23-S30 discovery: the rule above covers transport and domain logic, and no customer-shell page has ever lived in the owning slice's `components/`.

---

## Guard placement

- **`src/shared/guards/`** - guards used across multiple contexts: the role guards that enforce the `X-Actor-Role` header contract (`CustomerRoleGuard`, `ManagerRoleGuard`, `StaffOrManagerRoleGuard`, `AnyAuthenticatedRoleGuard`), the service-to-service guards (`InternalApiGuard`, `PubSubPushGuard`), the global `TenantAccessGuard` (`tenant-access.guard.ts`: entitlement and suspension, see `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement) and `PlatformAdminGuard` (`platform-admin.guard.ts`, moved here from the Platform context by M25-S15a because Billing's operator routes also use it). Every guard has its own `.spec.ts`.
- **`src/contexts/<context>/infrastructure/guards/`** - guards with domain-specific logic tied to one context (no `guards/` folder exists today since `PlatformAdminGuard` moved to `src/shared/guards/`; the one context-local guard is Billing's `PlatformOwnerGuard`, which sits in `contexts/billing/infrastructure/http/platform-owner.guard.ts`). These stay local.
- Never import a guard from another context's `infrastructure/guards/` path - that is a context-isolation violation.

---

## Test helpers location

```text
apps/backend/src/test/
├── infrastructure/   # InMemory doubles: InMemoryEventBus, InMemoryTransactionManager,
│                     # InMemoryXxxPort, InMemoryStorageService, inbox/outbox doubles;
│                     # also the billing-*-harness.ts files (cancel, issue, plan, reconcile, reminders,
│                     # self-heal, sweep) that wire a real use-case graph over the in-memory doubles, and clock/sleeper/tracing/config fakes
├── contracts/        # billing-provider.contract.ts + .contract-cases.ts (the provider-port contract suite),
│                     # fake-billing-provider.harness.ts and asaas-sandbox-billing-provider.harness.ts
├── utils/            # create{Booking,Customer,Loyalty,Notification,Platform,Billing,Staff}IntegrationApp(), createSuspendedExperienceApp(),
│                     # purge-world.ts, tenant-purge-work-world.ts, seed-<context>-tenant.ts,
│                     # waitFor() (wait-for.ts), date-helpers.ts, address-helpers.ts,
│                     # actor-headers.ts, fake-config.ts, test-config-module.ts,
│                     # outbox-rows.ts (findOutboxRows/deleteOutboxRows), outbox-env.ts,
│                     # test-cache-module.ts, business-hours-fixtures.ts,
│                     # seed-resource-occupancy.ts / occupancy-seed.ts, future-commitment-*
│                     # fixtures, booking-lock-race-world.ts, chatbot-test-helpers.ts
├── builders/         # per-context builder classes (mandatory for entity/aggregate tests):
│                     # billing, booking, customer, loyalty, notification, platform, staff, and
│                     # shared/ (inbox-record and outbox-event entity builders)
├── factories/        # request-context.factory.ts
└── repositories/     # <context>/ InMemoryXxxRepository doubles and other test-only repository helpers
```

Also at the root of `apps/backend/src/test/`: `test-datasource.ts`, `integration-global-setup.ts`, `integration-global-teardown.ts`, `integration-run-guard.ts` (+ spec), `entity-column-types.integration.spec.ts` and `integration-gcs-setup.ts` (runs before every spec of the `integration-gcs` Jest project and fails fast when the real-storage run flag is missing).

`apps/bff/src/test/` holds the BFF equivalents: `backend-http.mock.ts`, `component-test.helpers.ts`, `execution-context.factory.ts` and `builders/` (`current-user-payload`, `hotsite-service`, `billing-identity`, `billing-plan`, `billing-summary`).

`integration-global-setup.ts` — explicit import lists for all migrations and TypeORM entities. Every new migration + entity must be registered here in the same commit.
