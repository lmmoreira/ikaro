# M27 — Tenant Purge, Discard and Deactivation

**Phase:** Post-launch lifecycle (slice G of the billing discovery; follows M26)
**Goal:** End a tenant. Build the durable, resumable, nine-participant purge that erases a tenant's data (daily automatic purge of a suspended tenant at 90/180 days, UC-132; the manager's discard of a never-paid trial, UC-141; the operator's delete, UC-147, and re-purge after a restore, UC-150), the operator "Desativar" action that is the missing `TenantDeactivated` emitter (UC-148 / UC-142), the job progress and retry surface (UC-149), the 30- and 7-day warnings, and the safety rules around it (the denial from the moment a purge is requested, no race with a payment or a reactivation, the late-event hardening). The cron and the rollout flag stay off until every participant ships.
**Depends on:** M26 (suspension, `GetTenantAccessUseCase`, the operator surface, the `billing.tenant_purge_*` tables and the `TENANT_PURGE_WARNING` template). M17-S51 (LGPD lifecycle runbooks) reuses this milestone's data map.
**Blocks:** M28 (Stripe / US) only softly: its BILLING step must keep `charge_tax_lines` (the data map already says so). Nothing else is gated on M27. Production activation of the cron and the flag is deferred with M26-S39 (no prod yet).
**Design rationale:** `docs/discovery/tenant-purge/tenant-purge.md` (+ `tenant-purge_DATA_MAP.md`, the per-context deletion map) — kept as the permanent *why*. Canonical docs: `docs/USE_CASES.md` UC-132, UC-134, UC-141, UC-142, UC-147–UC-150; `docs/DOMAIN_MODEL.md` § Context 7: Billing Context; `docs/DOMAIN_EVENTS.md` § Billing Context Events; `docs/DATABASE_SCHEMA.md` § Schema: `billing`; `docs/LOCK_CATALOG.md` (B-R1, B-J1, B-I1); `docs/ERROR_CATALOG.md`; `docs/API_CONTRACTS.md`; `docs/DATA_RETENTION_AND_PRIVACY.md`; `docs/RUNBOOKS.md` § Billing "Purge". Journeys: `journeys/platform/accounts.md` (screens `08`–`10`), `journeys/manager/billing.md` (`10`–`10f`).

**Non-Goals**
- No data export before erasure (decision 4). No slug quarantine (decision 7). No refund tool (decision 8: a payment landing during a purge is returned by hand). Trial farming after a purge is an accepted risk (decision 11).
- No deleting the provider customer, paid payments or NFS-e (decision 6; the provider is a data processor).
- No partial or per-context erasure; no self-service full delete for a paying tenant (UC-141 stays limited to never-paid trials).
- No notification to a tenant's end customers that their data was erased.
- Not erased, documented as residual: `shared.outbox` / `shared.inbox` (swept after 14 days), database backups (7 retained), GCS soft-delete (7 days), Cloud Logging, DLQ messages, CDN caches, the kept Billing fiscal rows and `provider_events`.
- Custom hostnames (M17-S40) are a future tenth participant, not designed here.
- Whether the BFF and hotsite should honour `Tenant.isActive` is out of scope.
- `loyalty.balance_expiry_log` has no `tenant_id` (an invariant 1 breach): the LOYALTY step works around it through a join (S09); fixing the table is a separate TD.
- Production activation: the cron and flag are enabled in staging only (S25); production is deferred with M26-S39.

**Known open items** (each named in the story that carries it; none is resolved by guesswork)
- **Fiscal retention years** for `charges` / `charge_lines` / `charge_tax_lines` and the NFS-e references — the accountant; kept indefinitely until known (S12).
- **Retention of `tenant_purge_jobs` / `tenant_purge_steps` as erasure evidence** — owner (S13: kept indefinitely until decided); **what `last_error` may contain** (no PII) — S15 carries only this second part.
- **LGPD data-subject erasure response time** the runbook promises — owner (S23 runbook; M17-S51).
- **PROVIDER retry count N** (default 5, configurable) — confirm against the provider's cancellation failure modes (S11).
- **Batch size and per-participant timeout** — tune on the largest staging tenant (S04, S06).
- **Operator accounts list**: the active-row "Isentar" action, copying the shipped shell (sidebar, bottom-nav) and the filter chips, pagination and `.acc-cols` grid into the new screens are recorded in `journeys/platform/accounts.md` and decided at story discovery (S19).
- **Tables created outside a `CREATE TABLE` migration statement**: compare the data map against a schema dump (S06 adds a per-schema completeness guard; S13 owns the final check).
- Resolved in this milestone: the STORAGE owning context is Platform (S05), PROVIDER is Billing (S11), `provider_events` is kept (S12), the purge events live in `src/shared/purge/events/` (S02, verified there).

---

## Build order

| Story | Theme | Depends on |
|---|---|---|
| M27-S01 | `purge_requested_at` column, audit actions and purge error codes | — |
| M27-S02 | Purge job aggregate, repository, B-J1 lock and the purge events (incl. `TenantDeactivated`) | S01 |
| M27-S03 | Purge denial in the access decision, refusals and subscription batch reads | S01, S02 |
| M27-S03b | Billing job selectors and payment-during-purge rule | S03 |
| M27-S04 | Participant kit (shared eraser, handler base, completion publishing) | S02 |
| M27-S05 | STORAGE participant: `IStorageService.deletePrefix` and the Platform-owned storage erasure | S02, S04 |
| M27-S06 | BOOKING participant: erase the Booking context's tenant data in FK order | S02, S04 |
| M27-S07 | CUSTOMER participant: erase the tenant's customers | S02, S04 |
| M27-S08 | STAFF participant: erase the tenant's staff | S02, S04 |
| M27-S09 | LOYALTY participant: erase loyalty data, including the tenant-less `balance_expiry_log` | S02, S04 |
| M27-S10 | NOTIFICATION participant: erase notification logs and tenant templates | S02, S04 |
| M27-S11 | PROVIDER participant: cancel open charges at the payment provider, keep the provider customer | S02, S03, S03b, S04 |
| M27-S12 | BILLING participant: anonymise the billing account, erase the registration, keep the fiscal rows | S01, S02, S04 |
| M27-S13 | Purge coordinator: request, record steps, request the root, complete | S01, S02, S03, S04 |
| M27-S14 | PLATFORM root step: data, tenant root and slug, last | S04, S13 |
| M27-S15 | Failed jobs: Billing DLQ consumer, phase-aware retry, stuck-job signal | S02, S13 |
| M27-S16 | Operator deactivates a tenant | S01, S02 |
| M27-S16b | Manager discards a never-paid tenant | S01, S13 |
| M27-S17 | Operator deletes a tenant | S01, S13, S16b |
| M27-S18 | BFF operator routes, the `purgeJob` list field, internal routes and CLI parity | S15, S16, S17 |
| M27-S19 | Operator screens: row actions, deactivate, delete, purge progress and retry | S18 |
| M27-S20 | Manager discard page: "Descartar este teste" replaces the interim message | S16b |
| M27-S21 | Late-event hardening: handlers that run for a denied tenant must not recreate erased data | S03, S14 |
| M27-S22 | Daily purge sweep: eligible tenants, 30/7-day warnings, re-publish of stuck requests | S13, S16b, S03 |
| M27-S23 | `cron-billing-tenant-purge`: trigger, scheduler (paused), alerts, runbooks (infra) | S15, S22 |
| M27-S24 | Spanning golden path: operator delete to erased tenant | S05, S06, S07, S08, S09, S10, S11, S12, S13, S14, S15, S19, S20, S21, S22, S23 |
| M27-S25 | Staging enablement: flag, cron and live verification (infra) — prod stays deferred | S23, S24 |

```mermaid
graph TD
  S01 --> S02
  S01 --> S03
  S02 --> S03
  S03 --> S03b
  S02 --> S04
  S02 --> S05
  S04 --> S05
  S02 --> S06
  S04 --> S06
  S02 --> S07
  S04 --> S07
  S02 --> S08
  S04 --> S08
  S02 --> S09
  S04 --> S09
  S02 --> S10
  S04 --> S10
  S02 --> S11
  S03 --> S11
  S03b --> S11
  S04 --> S11
  S01 --> S12
  S02 --> S12
  S04 --> S12
  S01 --> S13
  S02 --> S13
  S03 --> S13
  S04 --> S13
  S04 --> S14
  S13 --> S14
  S02 --> S15
  S13 --> S15
  S01 --> S16
  S02 --> S16
  S01 --> S16b
  S13 --> S16b
  S01 --> S17
  S13 --> S17
  S16b --> S17
  S15 --> S18
  S16 --> S18
  S17 --> S18
  S18 --> S19
  S16b --> S20
  S03 --> S21
  S14 --> S21
  S13 --> S22
  S16b --> S22
  S03 --> S22
  S15 --> S23
  S22 --> S23
  S05 --> S24
  S06 --> S24
  S07 --> S24
  S08 --> S24
  S09 --> S24
  S10 --> S24
  S11 --> S24
  S12 --> S24
  S13 --> S24
  S14 --> S24
  S15 --> S24
  S19 --> S24
  S20 --> S24
  S21 --> S24
  S22 --> S24
  S23 --> S24
  S23 --> S25
  S24 --> S25
```


## Wave 0 — Foundations and migration safety

### M27-S01 — `purge_requested_at` column, audit actions and purge error codes

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/DATABASE_SCHEMA.md` § Global Standards + `billing.subscriptions` + `billing.operator_audit`; `docs/ENGINEERING_RULES_BACKEND.md` § Adding a CHECK constraint to an existing table with live rows; `docs/ENGINEERING_RULES_SHARED.md` § Adding a new error — checklist; `docs/ERROR_CATALOG.md` § Code Origins
**Dependencies:** none
**Pattern:** expand-only migration; aggregate prop + `requestPurge(now)` (state only, no orchestration); typed domain errors mapped in `billing-error.mapper.ts`.

**Description:** The single denormalized fact "a purge was requested" (decision D22) plus the vocabulary the later stories need. No behavior reads the column yet (S03 does).

**Steps:**
1. Migration `1748500000053-AddPurgeRequestedAtToSubscriptions`: `ALTER TABLE billing.subscriptions ADD COLUMN purge_requested_at timestamptz NULL`; partial standalone index `IDX_billing_subscriptions_purge_requested_at ON (purge_requested_at) WHERE purge_requested_at IS NOT NULL` (cross-tenant cron/batch reads have no `tenant_id`).
2. Same migration: replace `CHK_billing_operator_audit_action` with `DELETE_TENANT`, `DEACTIVATE_TENANT` added, as `DROP` + `ADD … NOT VALID` + separate `VALIDATE CONSTRAINT` (pattern of `1748500000042`). Expand only.
3. `OPERATOR_AUDIT_ACTIONS` gains the two values; `operatorAuditToDomain` already tolerates a payload with no extra keys — add the `{}` payload test.
4. `Subscription` aggregate: `purgeRequestedAt` prop/getter, `requestPurge(now)` (idempotent no-op when already set; throws nothing). Mapper, entity, `SubscriptionCacheRecord`, builders.
5. Error codes `BILLING_PURGE_IN_PROGRESS`, `BILLING_PURGE_NOT_ALLOWED` (409) and `BILLING_PURGE_PROTECTED` (403) in `@ikaro/types` `BillingErrorCode`, both `errors.json` files, typed domain errors, mapper branches (the two 409 codes map to 409, `BILLING_PURGE_PROTECTED` to 403). `docs/ERROR_CATALOG.md` § Code Origins: move the three codes from "planned" to "shipped".

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration:** `1748500000053`. **i18n keys:** the three codes in `errors.json` (both locales). **Env vars / flags:** none.

**Files to create/modify:**
- `apps/backend/src/contexts/billing/infrastructure/migrations/1748500000053-AddPurgeRequestedAtToSubscriptions.ts` (new)
- `apps/backend/src/contexts/billing/infrastructure/entities/subscription.entity.ts`
- `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-subscription.mapper.ts`
- `apps/backend/src/contexts/billing/infrastructure/repositories/caching-subscription.repository.ts` (cache record)
- `apps/backend/src/contexts/billing/domain/subscription.aggregate.ts`, `domain/operator-audit.ts`
- `apps/backend/src/contexts/billing/domain/errors/` (new `purge.errors.ts`), `infrastructure/http/billing-error.mapper.ts`
- `packages/types/src/error-codes.ts`, `packages/i18n/locales/{en,pt-BR}/errors.json`
- `apps/backend/src/test/integration-global-setup.ts`, `test/builders/billing/subscription*.builder.ts`, `docs/DATABASE_SCHEMA.md`, `docs/ERROR_CATALOG.md`
- `apps/web/shared/lib/i18n/error-codes-exhaustiveness.spec.ts` (runs unchanged; it fails if a locale entry is missing)

**Acceptance criteria — product:** none user-visible; the column and codes exist and nothing changes for any tenant.
**Acceptance criteria — technical:**
- Unit: `requestPurge` sets once and is idempotent; operator-audit accepts both new actions; `{}` payload reconstitutes; `BILLING_PURGE_IN_PROGRESS` and `BILLING_PURGE_NOT_ALLOWED` map to 409 and `BILLING_PURGE_PROTECTED` to 403, each with its code. `Subscription.requestPurge()` lives here only: S13 consumes it and does not re-test set-once.
- Integration: migration applies on a populated table; both audit actions insert; the old four still insert; the `NOT VALID`/`VALIDATE` pair leaves the constraint validated.
- Tenant isolation: column round-trips per tenant (no cross-tenant read).
- Exhaustiveness: `apps/web` error-code exhaustiveness spec green.
- Coverage ≥ 80% on changed code; `tsc --noEmit` clean.

---

---

### M27-S02 — Purge job aggregate, repository, B-J1 lock and the purge events (incl. `TenantDeactivated`)

**Agent:** backend-ts + devops
**Complexity:** L
**Docs to load:** `docs/DOMAIN_MODEL.md` (purge job); `docs/DOMAIN_EVENTS.md` (purge events, `TenantDeactivated`); `docs/LOCK_CATALOG.md` § The order locks are taken in; `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers, § Choosing a race-condition primitive; `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors; `infra/terraform/README.md` row "A new Pub/Sub topic … + its app code"
**Dependencies:** M27-S01
**Pattern:** aggregate + repository port + TypeORM adapter + `InMemory` twin; B-J1 is `findByIdForUpdate`; events extend `DomainEvent`, drained through the outbox. **Event home (decided, 2026-12-14):** the three events every participant imports (`TenantPurgeRequested`, `TenantPurgeContextCompleted`, `TenantPurgeRootRequested`) live in `apps/backend/src/shared/purge/events/`, one shared class each, so no participant story needs a `permittedEdges` entry; `TenantPurgeWarning` stays in Billing (only Billing publishes it; Notification consumes it through the existing billing-event `permittedEdges` precedent, S22) and `TenantDeactivated` lives in Platform.

**Description:** `TenantPurgeJob` (+ `TenantPurgeStep`) over the **existing** `billing.tenant_purge_jobs` / `tenant_purge_steps` tables (created by migration `1748500000039`: the reason CHECK already has `OPERATOR_REQUEST`, the status CHECK has `REQUESTED/IN_PROGRESS/FAILED/COMPLETED`, the partial unique index B-Q1 `UQ_billing_tenant_purge_jobs_in_flight` is `WHERE status <> 'COMPLETED'`, the step table has `metadata JSONB`). **No migration is needed.** Statuses move `REQUESTED → IN_PROGRESS → COMPLETED | FAILED → IN_PROGRESS`. A tenant can have several jobs over time (a `repurge` after a restore adds one), so the repository defines "latest" as the newest `requested_at`.

**Steps:**
1. **First, verify the shared event home.** The `domain-event-audit-coverage` detector scans only `contexts/*/domain/events/*.event.ts` (`packages/architecture-check/src/detectors/domain-event-audit-coverage.ts`), so it never inspects `src/shared/purge/events/` and cannot reject or approve it. The real checks are: (a) `pnpm --filter @ikaro/infra-scripts run pubsub-catalog` produces a topic for each shared event from the `subscribe(<Event>.name, …, LogDomainEventUseCase.CONSUMER_NAME)` call site in `BillingAuditLogHandler`; (b) the `permittedEdges` rule (`packages/architecture-check/architecture-policy.json`) and the dependency-cruiser run accept a participant context importing from `src/shared/purge/events/`; (c) `docs/REPOSITORY_STRUCTURE.md` § Shared folder (`apps/backend/src/shared/`): add a third named carve-out for the purge participant kit (events, handler base, publisher, eraser under `shared/purge/`) in the same change. If (a) or (b) fails, fall back to Billing-owned classes plus one `permittedEdges` entry per participant handler (precedent: `TenantProvisioned`) and record the change in this story and in S04/S05–S12 before continuing.
2. Aggregate and step; repository port `ITenantPurgeJobRepository` (`findLatestByTenant`, `findByIdForUpdate` = B-J1, `save`) with a TypeORM adapter and an `InMemory` twin; entities registered; `docs/LOCK_CATALOG.md` B-J1 entry (needed by `lock-catalog-coverage`).
3. Events: `TenantPurgeRequested { purgeJobId, reason }`, `TenantPurgeContextCompleted { purgeJobId, participant, completedAt, counts, metadata? }` (`metadata` is an optional `Record<string, unknown>`: S11 sets `{ warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds }`; S13 stores `{ counts, ...metadata }` in `tenant_purge_steps.metadata`), `TenantPurgeRootRequested { purgeJobId }` (shared home); `TenantPurgeWarning` (Billing); `TenantDeactivated { reason }` (Platform). One `subscribe(<Event>.name, …, LogDomainEventUseCase.CONSUMER_NAME, { skipWhenSuspended: false })` per event in `BillingAuditLogHandler` / `PlatformAuditLogHandler`.
4. Regenerate `infra/terraform/pubsub-catalog.json` (five new topics).

**Backend HTTP surface:** none. **BFF endpoint spec:** none.
**New migration:** none. **i18n / env / flags:** none.

**Files to create/modify:**
- `apps/backend/src/contexts/billing/domain/tenant-purge-job.aggregate.ts`, `tenant-purge-step.ts` (new)
- `apps/backend/src/shared/purge/events/{tenant-purge-requested,tenant-purge-context-completed,tenant-purge-root-requested}.event.ts` (new, three, shared home)
- `apps/backend/src/contexts/billing/domain/events/tenant-purge-warning.event.ts` (new)
- `apps/backend/src/contexts/platform/domain/events/tenant-deactivated.event.ts` (new)
- `apps/backend/src/contexts/billing/application/ports/tenant-purge-job-repository.port.ts` (new)
- `apps/backend/src/contexts/billing/infrastructure/{entities,repositories}/…` (new: purge job and step entities, TypeORM adapter)
- `apps/backend/src/contexts/billing/infrastructure/events/billing-audit-log.handler.ts`, `apps/backend/src/contexts/platform/infrastructure/events/platform-audit-log.handler.ts`
- `apps/backend/src/contexts/billing/billing.module.ts` (repository provider binding with `useClass`, entity registration), `apps/backend/src/contexts/platform/platform.module.ts`
- `apps/backend/src/test/repositories/billing/in-memory-tenant-purge-job.repository.ts`, `apps/backend/src/test/builders/billing/tenant-purge-job.builder.ts`, `apps/backend/src/test/integration-global-setup.ts`
- `infra/terraform/pubsub-catalog.json`, `docs/LOCK_CATALOG.md`, `docs/DATABASE_SCHEMA.md`, `docs/DOMAIN_EVENTS.md`, `docs/REPOSITORY_STRUCTURE.md` (third `shared/` carve-out)

**IAM / permissions:** Foundation apply creates the five topics and their publisher/subscriber bindings from the catalog (`pubsub-catalog.json` consumers are the single grant source); no hand-written IAM.
**Live-verification check:** after the Foundation apply, `gcloud pubsub topics get-iam-policy projects/<project>/topics/ikaro-TenantPurgeRequested` (and the other four) resolves with the workload service account as publisher, and each audit-log subscription `ikaro-<Event>-audit-log` exists for all five events.
**PR sequence:** one PR (`envs/*` + app, label `infra-app-mix-ok`, via `gh pr create --label infra-app-mix-ok`), then dispatch `foundation-deploy.yml` with `apply=true` from `main`, then verify.

**Acceptance criteria — product:** none user-visible.
**Acceptance criteria — technical:**
- Unit: every legal/illegal status transition; step recording is idempotent per participant; the eighth step (every participant except PLATFORM) flags root-request readiness exactly once.
- Integration: B-Q1 rejects a second in-flight row for a tenant and allows a new row after `COMPLETED`; `findByIdForUpdate` serializes two concurrent writers; "latest" = newest `requested_at` with two rows for one tenant.
- Tenant isolation: the repository never returns another tenant's job.
- `lock-catalog-coverage` and the dependency-cruiser/`permittedEdges` checks green; the pubsub-catalog regeneration lists a topic for every purge event (step 1 decides the event home; `domain-event-audit-coverage` covers only the context-owned `TenantPurgeWarning` and `TenantDeactivated`).
- Coverage ≥ 80% on changed code; `tsc --noEmit` clean.

---

---

### M27-S03 — Purge denial in the access decision, refusals and subscription batch reads

**Agent:** backend-ts
**Complexity:** L
**Docs to load:** `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement; `docs/USE_CASES.md` UC-134, UC-142; `docs/DOMAIN_MODEL.md` access paragraph; `docs/BOUNDED_CONTEXTS.md`
**Dependencies:** M27-S01, M27-S02 (the refusals read the job state through `ITenantPurgeJobRepository`)
**Pattern:** the owning layer decides (backend `GetTenantAccessUseCase`); BFF carries no check. Decision 20 (already synced in the docs at promotion): `GatedEventBus` and `TenantAccessGuard` fail open on a lookup error, so the lookup must never throw for a purge-requested tenant; it returns the denied `SUSPENDED` shape with `purging: true`.

**Description:**
1. A subscription with `purge_requested_at` set returns `{status:'SUSPENDED', suspensionReason:null, operational:false, features:[], purging:true}`; never throws. `evaluateTenantAccess` treats `purging` as denied under every policy (`MANAGER_BILLING`, `AUTHENTICATED`, `EVERYONE` included). `entitledAt` → `[]`; `entitlementEndsAt`/`bookableUntil` → null.
2. After the root is deleted, a customer session gets `403 TENANT_SUSPENDED` from the guard (never 500, never fail-open).
3. Refusals: reactivate, unsuspend and payment-link creation refuse on `purge_requested_at` (`409 BILLING_PURGE_IN_PROGRESS` while a job is in flight or `FAILED`; once the job is `COMPLETED` the code is `409 BILLING_REACTIVATE_NOT_ALLOWED` on reactivate and `409 BILLING_PURGE_IN_PROGRESS` is not used again — unsuspend and payment-link, which are not the reactivate route, answer the same `BILLING_REACTIVATE_NOT_ALLOWED` for a purged tenant). The job read happens on the refusal path only. The READY write under B-R1 re-checks (D26).
4. Subscription batch reads: on `ISubscriptionRepository`, `listSuspendedTenantIds` (`buildSuspendedIdsQuery` filters `status = 'SUSPENDED'`) and `findTenantIdsNotEntitledTo` gain `purge_requested_at IS NULL`; the due-for-issue / sweep / reminder selectors, which already carry the literal `NOT s.exempt` (`typeorm-subscription.sweep-queries.ts`, `typeorm-subscription.repository.ts`, `typeorm-subscription.price-impact-queries.ts`, `typeorm-subscription.sweep-selectors.ts`), add `purge_requested_at IS NULL` beside it so the partial indexes still apply. `getBookableUntil` is not a repository batch read: it is `TenantAccessPort.getBookableUntil`, served by `GetBookableUntilUseCase` through `tenant-access.adapter.ts`, and returns null for a purge-requested tenant. `listSummaries` (operator list, S18 decides its COMPLETED exclusion), `findExistingTenantIds`, `listMerchantProfileKeys` are unchanged.
4a. The marker `purging: true` lives on the backend `TenantAccess` interface (`apps/backend/src/shared/ports/tenant-access.port.ts`) and is internal-only: the role-reduced views of `packages/types/src/tenant-access.ts` map it to the denied shape and never expose the flag itself.
5. NULL column behaves exactly as today (non-regression contract).

**Backend HTTP surface:** existing routes only; the three refusals above are new responses on `POST …/billing/reactivate`, `POST /internal/tenants/{id}/billing/unsuspend` and the payment-link route.
**BFF endpoint spec:** none (BFF forwards the typed 409/403).
**New migration / i18n / env / flags:** none (codes added in S01).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/use-cases/get-tenant-access.use-case.ts`, `get-bookable-until.use-case.ts`
- `apps/backend/src/shared/ports/tenant-access.port.ts` (`purging` on `TenantAccess`), `apps/backend/src/contexts/billing/infrastructure/adapters/tenant-access.adapter.ts`
- `packages/types/src/tenant-access.ts` (`evaluateTenantAccess` treats the marker as denied)
- `apps/backend/src/contexts/billing/application/use-cases/{reactivate-subscription,unsuspend-tenant,get-or-regenerate-charge-payment-link}.use-case.ts`
- `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-subscription.repository.ts`, `typeorm-subscription.sweep-queries.ts`, `typeorm-subscription.sweep-selectors.ts`, `typeorm-subscription.price-impact-queries.ts`, `caching-subscription.repository.ts`
- `docs/USE_CASES.md` UC-134 A1, `docs/DOMAIN_MODEL.md` access paragraph (already synced at promotion; verify only)
- `apps/backend/src/test/repositories/billing/in-memory-subscription.repository.ts`

**Acceptance criteria — product:** a manager of a purge-requested tenant cannot reactivate or pay; the tenant's customers see the suspended page; nothing changes for any other tenant.
**Acceptance criteria — technical:**
- Unit: denied shape for every policy incl. `MANAGER_BILLING`; refusal code by job state; NULL column ⇒ output identical to today (golden comparison).
- Integration: each batch read excludes a purge-requested tenant and includes the same tenant with the column NULL; index still used (`EXPLAIN` asserts no seq scan on the sweep selector).
- Tenant isolation: tenant A's purge never denies tenant B.
- Negative guarantees (named tests): `purging_lookup_never_throws`, `purging_denied_under_manager_billing`, `guard_returns_403_after_root_deleted`.
- Coverage ≥ 80%; `tsc --noEmit` clean.

---

---

### M27-S03b — Billing job selectors and payment-during-purge rule

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_BACKEND.md` § Billing; `docs/LOCK_CATALOG.md` B-C1; `docs/USE_CASES.md` UC-114
**Dependencies:** M27-S03
**Pattern:** one shared `NOT EXISTS`/join helper reused by every charge selector (not ten copies).

**Description:** Every Billing job that reads charges (`pendingCreation`, `ambiguous`, `overdue`, `openDue`, `openDueBetween`, `open`, `openRecovery`, `openTrialCharges`, `providerCancelPending`, `recentlyPaid`) excludes a purge-requested subscription via the shared helper. The webhook (not a job) keeps recording payments but `ApplyChargeFactService` must not reactivate or advance the subscription for a purge-requested tenant and logs `billing_payment_during_purge`. `provider-charge-creation.service` re-checks `purge_requested_at` before creating at the provider.

**Backend HTTP surface:** none. **BFF endpoint spec:** none.

**Files to create/modify:**
- `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-charge.job-queries.ts`, `typeorm-charge.reconcile-queries.ts`, new `typeorm-charge.purge-filter.ts`
- `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-charge.sql.ts` (`CLAIM_FOR_PROVIDER_CREATION_SQL` gains the same exclusion; the re-check in the creation service is the second line, not a replacement)
- `apps/backend/src/contexts/billing/application/services/apply-charge-fact.service.ts`, `apps/backend/src/contexts/billing/application/helpers/charge-fact.ts`, `apps/backend/src/contexts/billing/application/services/provider-charge-creation.service.ts`
- `apps/backend/src/test/repositories/billing/in-memory-charge.repository.ts`

**Acceptance criteria — product:** a tenant being purged is never charged, reminded or reconciled again; a late payment is still recorded.
**Acceptance criteria — technical:**
- Unit: payment during purge records the charge `PAID`, leaves the subscription unchanged, logs `billing_payment_during_purge`.
- Integration: one case per selector (excluded when requested, included when NULL); B-R1 → B-C1 order kept.
- Tenant isolation: exclusion is per tenant.
- Coverage ≥ 80%; `tsc --noEmit` clean.

---

---

### M27-S04 — Participant kit (shared eraser, handler base, completion publishing)

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers (Pub/Sub consumers); `docs/DOMAIN_EVENTS.md` (`TenantPurgeContextCompleted`); `docs/BOUNDED_CONTEXTS.md` § Rule 2; `docs/discovery/tenant-purge/tenant-purge.md` decisions 16–19
**Dependencies:** M27-S02
**Pattern:** one-use-case handler; inbox dedupe by `eventId`; literal `{ skipWhenSuspended: false }`; `event.correlationId` into the DTO; thrown errors prefixed `[PARTICIPANT]` (decision 16). The purge events are the shared classes of S02, so a participant handler needs no `permittedEdges` entry.

**Description:** `apps/backend/src/shared/purge/` holds the kit every participant story (S05–S12, S14) cites **by these exact names**:
- `BatchEraser` (`batch-eraser.ts`): `eraseInBatches(deleteBatch, { batchSize, maxPasses })` loops a caller-supplied bounded `deleteBatch(limit)` until it returns 0, sums per-table counts and fails loudly past `maxPasses`.
- `TenantPurgeParticipantHandler<TInput>` (abstract, `tenant-purge-participant.handler.ts`): subscribes to its event with the literal `{ skipWhenSuspended: false }`, calls exactly one use case, passes `event.correlationId`, and rethrows errors prefixed with the participant name (`[BOOKING] …`).
- `TenantPurgeCompletionPublisher` (`tenant-purge-completion.publisher.ts`): publishes `TenantPurgeContextCompleted { purgeJobId, participant, completedAt, counts, metadata? }` through `IOutboxPublisher.publish(envelope)` (`OUTBOX_PUBLISHER`, `shared/ports/outbox-publisher.port.ts`, inside the caller's transaction; not `IDomainEventPublisher`, because there is no aggregate); Billing stores `{ counts, ...metadata }` in `tenant_purge_steps.metadata`.
- `InMemoryTenantPurgeParticipant` (test harness, `src/test/infrastructure/`): a participant double for coordinator and handler specs.
Inbox dedupe uses the existing inbox port with the use case's own `CONSUMER_NAME`. The batch size is a constant owned by the kit (tuned later on the largest staging tenant, discovery open item 4); no per-participant env var.

**Backend HTTP surface:** none. **BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/src/shared/purge/{batch-eraser,tenant-purge-participant.handler,tenant-purge-completion.publisher}.ts` (+ specs) (new)
- `apps/backend/src/test/infrastructure/in-memory-tenant-purge-participant.ts` (new)
- `docs/REPOSITORY_STRUCTURE.md` (third named `shared/` carve-out for `shared/purge/`; S02 lands the doc change, this story only confirms it names the kit)

**Acceptance criteria — product:** none user-visible.
**Acceptance criteria — technical:**
- Unit: `BatchEraser` stops at the batch cap per call and reports counts, and fails loudly past `maxPasses`; a redelivered event is a no-op (inbox) that republishes the completion; thrown errors carry `[PARTICIPANT]`; `correlationId` propagated.
- Integration: the eraser against a real table deletes only the given tenant's rows.
- Tenant isolation: erasing tenant A leaves tenant B untouched (named test `eraser_never_touches_other_tenant`).
- Detectors green: `transactional-io`; `event-handler-suspension-declaration` and handler-name uniqueness are asserted by each participant story on its own concrete handler class (the abstract base has no `subscribe()` call), and the kit's own spec asserts the base passes the literal `{ skipWhenSuspended: false }` to the bus.
- Coverage ≥ 80% on changed code; `tsc --noEmit` clean.

---


## Wave 1 — Participants (one story per context; each handles `TenantPurgeRequested`)

### M27-S05 — STORAGE participant: `IStorageService.deletePrefix` and the Platform-owned storage erasure (UC-132)

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (STORAGE row, residual list), `docs/discovery/tenant-purge/tenant-purge.md` CAND-06 and decisions 5 and 24 (late events), `docs/USE_CASES.md` UC-132 step 3, `docs/DOMAIN_EVENTS.md` § Billing Context Events (`TenantPurgeRequested`, `TenantPurgeContextCompleted`), `docs/API_CONTRACTS.md` § Stored objects in responses and requests, `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers, `docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit (large listings), `docs/BOUNDED_CONTEXTS.md` § Rule 2 — Communication via Events or BFF Only
**Dependencies:** M27-S02 (the shared `TenantPurgeRequested` / `TenantPurgeContextCompleted` event classes), M27-S04 (`BatchEraser`, `TenantPurgeParticipantHandler`, `TenantPurgeCompletionPublisher`)
**Pattern:** Port + Adapter for the new storage capability (a new method on the existing `IStorageService` port, a GCS adapter and an in-memory twin), plus the S04 participant kit for the handler. No named GoF pattern beyond that.

**Description:**
STORAGE is one of the nine participants (`tenant_purge_steps.participant = 'STORAGE'`). It erases every stored object that belongs to the tenant. `IStorageService` (`apps/backend/src/shared/ports/storage.service.port.ts`) has only a single-object `delete`; there is no list and no prefix delete, so this story adds one port method, `deletePrefix(prefix: string, bucket?: 'private' | 'public'): Promise<number>`, which pages through the objects under the prefix and deletes each one, returning how many it deleted. A missing prefix deletes 0 (idempotent). The method refuses an empty prefix or one that does not end in `/` (a typed `InvalidStoragePrefixError`), so a bug can never turn into "delete the bucket".

**What is erased (verified in code and Terraform, 2026-12-14).** (1) `tenants/<tenantId>/` in the **private** bucket (`GCS_BUCKET_NAME`; confirmed writers: `tenants/<id>/bookings/<bookingId>/…` by Booking's photo and attachment promotion, `tenants/<id>/hotsite/…` by Booking's service-image promotion); (2) `tenants/<tenantId>/` in the **public** bucket (`GCS_PUBLIC_BUCKET_NAME`; hotsite images, `getPublicUrl`); (3) the bucket-root `tmp/<tenantId>/` prefix in the **private** bucket (every upload lands there first, `GenerateAttachmentSignedUrlUseCase` and `GenerateHotsiteImageSignedUrlUseCase`; the bucket's lifecycle rule deletes `tmp/` after 2 days, so this only shortens the window; `copy()` always reads `tmp/` from the private bucket, so no `tmp/` prefix exists in the public one). The data map's earlier prefixes `access` and `billing` have no writer in the code and need no special case: the whole `tenants/<id>/` prefix covers them if one ever appears. The Terraform buckets have **no retention policy and no bucket lock** (only lifecycle rules: `tmp/` deleted at 2 days, `tenants/` moved to Nearline at 60 days and deleted at `booking_photo_retention_days` = 365), so a delete is never blocked; GCS soft-delete keeps deleted objects 7 days (residual, documented in the data map).

**Decided at drafting (2026-12-14): the owning context of the STORAGE handler is Platform.** `TenantPurgeStorageHandler` and `PurgeTenantStorageUseCase` live in `contexts/platform/`. Why: `tenants/<id>/` is a tenant-level concern, not one context's data (Booking writes `bookings/` and `hotsite/`, Platform writes `hotsite/`); Platform owns the `Tenant` aggregate and **already** manipulates the `tenants/<tenantId>/` prefix (`hotsite-image-promotion.service.ts`, `permanentPrefix: tenants/${tenantId}/`) and already imports `StorageModule`; Billing must not reach into another context's data (data-map rule 3) and Booking would own only part of the prefix. Platform's own **PLATFORM** participant is a different step (phase 2, the root) and does not conflict: its two handlers are distinct classes on distinct events. This resolves the discovery's open item 10 for STORAGE; the PROVIDER half of that item is resolved in M27-S11.

**Handler behaviour.** On `TenantPurgeRequested` the handler (`TenantPurgeParticipantHandler`, S04) runs `PurgeTenantStorageUseCase`, which calls `deletePrefix` for the three (bucket, prefix) pairs and **loops each pair until a pass deletes 0** (the "final count is zero" rule: a late `tmp/` upload landing between passes is caught by the next pass; the loop is bounded by a pass cap and fails loudly past it). No database access and no `txManager.run()` (this participant has no DB writes; the idempotency key is the kit's inbox claim). The use case then publishes `TenantPurgeContextCompleted` with `participant: 'STORAGE'` and `counts: { 'private:tenants/': n, 'public:tenants/': n, 'private:tmp/': n }`.

**Backend use case steps:**
1. `TenantPurgeParticipantHandler` (S04) claims the event (inbox, consumer name `PurgeTenantStorageUseCase.CONSUMER_NAME`); a redelivered event is a no-op that republishes the completion.
2. Build the three (bucket, prefix) pairs from the `tenantId` with one helper (`tenantStoragePrefixes(tenantId)` in `contexts/platform/domain/`), never string-concatenated in the use case.
3. For each pair: call `deletePrefix` repeatedly until it returns 0; sum the deleted counts.
4. Publish `TenantPurgeContextCompleted { purgeJobId, participant: 'STORAGE', completedAt, counts }` carrying the event's `correlationId`.
5. On any storage error the use case lets the error propagate with the `[STORAGE]` prefix (the kit rethrows so the message is retried with backoff).

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none (the bucket names are the existing `GCS_BUCKET_NAME` / `GCS_PUBLIC_BUCKET_NAME`).

**Transaction and network I/O placement:** there is no transaction at all in this participant (no database writes); all network I/O is the GCS calls.

**Files to create/modify:**
- `apps/backend/src/shared/ports/storage.service.port.ts` (modify — `deletePrefix`)
- `apps/backend/src/shared/infrastructure/gcs/gcs-signed-url.adapter.ts` (+ `.spec.ts`, `.integration.spec.ts`) (modify — `deletePrefix` over `bucket.getFiles({ prefix, maxResults, pageToken })` paging, deleting each page with `ignoreNotFound`)
- `apps/backend/src/test/infrastructure/in-memory-storage.service.ts` (modify — `deletePrefix` and a seeding helper for the specs)
- `apps/backend/src/shared/domain/invalid-storage-prefix.error.ts` (new — typed domain error, no HTTP mapping; add the `error-mapper-coverage` exception in `packages/architecture-check/architecture-policy.json` as `EmailDeliveryException` did, if the detector requires it)
- `apps/backend/src/contexts/platform/domain/tenant-storage-prefixes.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/platform/application/use-cases/purge-tenant-storage.use-case.ts` (+ `.spec.ts`) (new — `PurgeTenantStorageUseCaseInput` / `PurgeTenantStorageUseCaseResult`)
- `apps/backend/src/contexts/platform/infrastructure/events/tenant-purge-storage.handler.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/platform/platform.module.ts` (modify — register the handler and use case)
- `docs/discovery/tenant-purge/tenant-purge.md` (modify — §8 open item 10: STORAGE resolved, owner Platform), `docs/DOMAIN_EVENTS.md` and `docs/BOUNDED_CONTEXTS.md` (modify — the "owning context of STORAGE and PROVIDER is decided at story discovery" wording becomes "STORAGE: Platform")

**Acceptance criteria — product:**
- [ ] After a purge, no object remains under `tenants/<tenantId>/` in either bucket or under `tmp/<tenantId>/` in the private bucket; another tenant's objects are untouched.
- [ ] The step reports how many objects it removed per bucket and prefix (the counts feed the `tenant_purge_completed` ledger line).
- [ ] Residual copies (GCS soft-delete 7 days, CDN caches of public hotsite images) are the documented ones; this story does not try to remove them.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `PurgeTenantStorageUseCase` against `InMemoryStorageService`: deletes all three pairs, loops until a pass returns 0, publishes one completion with the summed counts and the event's `correlationId`
  - [ ] Redelivery (second run) deletes nothing and republishes the completion with zero counts
  - [ ] A storage failure propagates with the `[STORAGE]` prefix; the pass cap is enforced
  - [ ] `tenantStoragePrefixes` returns exactly the three pairs; `deletePrefix` rejects an empty prefix and one without a trailing `/` (`InvalidStoragePrefixError`)
  - [ ] **Negative guarantee, pinned:** the use case never calls `deletePrefix` with a prefix that does not start with `tenants/<thisTenantId>/` or `tmp/<thisTenantId>/` (a spec asserts every prefix the in-memory service receives)
  - [ ] Handler spec: subscribes with the literal `{ skipWhenSuspended: false }`, calls exactly one use case, passes `event.correlationId`, rethrows on failure
- Integration:
  - [ ] `gcs-signed-url.adapter.integration.spec.ts` (GCS emulator): `deletePrefix` pages through more objects than one page, returns the exact count, a second call returns 0, a missing prefix returns 0, and an object of another tenant sharing no prefix survives; a prefix equal to another tenant's id prefix as a *string prefix* (e.g. `tenants/<id>` without the slash) is refused
  - [ ] End-to-end handler test with the real adapter against the emulator: seed objects in both buckets and `tmp/`, deliver `TenantPurgeRequested`, assert everything is gone and the completion event carries the counts
- Tenant isolation:
  - [ ] Two tenants' objects in both buckets and `tmp/`; purging tenant A leaves tenant B's objects intact
- E2E: none — covered by the S24 spanning test
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S06 — BOOKING participant: erase the Booking context's tenant data in FK order (UC-132)

**Agent:** `backend-ts`
**Complexity:** L
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (BOOKING row), `docs/discovery/tenant-purge/tenant-purge.md` CAND-03 and decisions 5 and 24, `docs/DATABASE_SCHEMA.md` § Schema: `booking` (every table, the composite `(tenant_id, id)` FKs, the `ON DELETE CASCADE` ones), `docs/LOCK_CATALOG.md` § The order locks are taken in (confirm no booking lock is needed for a denied tenant), `docs/ENGINEERING_RULES_BACKEND.md` § Transactions and § Event Handlers, `docs/AGENT_PATTERNS.md` Pattern #1 (a port for raw SQL), `docs/ENGINEERING_RULES_TESTING.md` § An integration test seeding fixtures under fixed/hardcoded tenant UUIDs
**Dependencies:** M27-S02, M27-S04
**Pattern:** Port + Adapter (`IBookingTenantEraser` with a TypeORM adapter; the use case never touches SQL) around `BatchEraser` (S04); the ordered table list is data, not control flow.

**Description:**
BOOKING is by far the largest participant, and the only one that really needs the batch loop (many bookings, lines, occupancy rows per busy tenant). It erases every row of the `booking` schema for the tenant, children before parents, in bounded batches (`BatchEraser` (S04)), each batch in its own short transaction under the 2 s lock wait. Every one of the 23 tables has `tenant_id` (24 were ever created; `recurring_booking_schedule_exceptions` was dropped); the FK graph below was read from the migrations, not from the data map.

**The order, derived from the real foreign keys (2026-12-14), children first:**
1. `resource_occupancy` (FK → `resources`, `booking_line_resource_assignments`)
2. `booking_line_resource_assignments` (FK → `booking_lines`, `resources`)
3. `availability_alert_notification_attempts` (FK → `availability_alerts`)
4. `availability_alerts` (FK → `services`, `resources`)
5. `booking_status_transitions`, `booking_quote_revisions`, `booking_attendees` (each FK → `bookings`; `booking_attendees` holds minors' names)
6. `booking_lines` (FK → `bookings`, `services`)
7. `bookings` (FK → `recurring_booking_schedules` through `recurring_schedule_id`)
8. `recurring_booking_schedule_resource_assignments` (FK → `recurring_booking_schedules`, `resources`, `service_resource_requirements`)
9. `recurring_booking_schedules` (FK → `services`)
10. `future_commitment_exceptions` (no FK: polymorphic `source_id` / `affected_id`)
11. `schedule_closures`, `schedule_openings` (nullable `resource_id` FK → `resources`: they **must go before `resources`**)
12. `service_leg_resource_requirement_pool`, `service_leg_resource_requirements`, `service_legs`, `service_resource_requirement_pool`, `service_resource_requirements`, `service_class_resource_pool`, `service_booking_intake_schema` (the pools FK → `resources`; the rest FK → `services`; some carry `ON DELETE CASCADE`, but this story deletes children explicitly so every table's count is real)
13. `services`
14. `resources`

**Two corrections to the data map, made in this story's contract:** (a) `recurring_booking_schedule_exceptions` is **not erased because it no longer exists** (dropped by M23-S24, migration `1748500000021-DropRecurringBookingScheduleExceptions`; only its `down()` recreates it); the data map's BOOKING row lists it by mistake and is corrected here. (b) The data map listed `schedule_openings` and `schedule_closures` last, after `resources`; their nullable `resource_id` FK makes that order fail with an FK violation for any opening or closure bound to a resource, so they go before `resources` (step 11).

**Schema-completeness guard.** The ordered list lives in one constant. An integration test reads `information_schema.columns` for schema `booking` and fails if any table that has a `tenant_id` column is missing from the list (or from an explicit, commented exclusion list that is empty today). A future booking table cannot silently escape the purge. This also answers the discovery's open item 2 for this schema.

**Why no lock and no domain events.** The tenant is denied from job creation on (`purge_requested_at`, decisions 10 and 13), so no new booking, hold or recurring generation can start; the bulk delete takes no advisory lock and uses no `findByIdForUpdate()` because there is no read-then-write invariant to protect, only deletion of rows nobody can reach. It is a bounded bulk deletion, not a domain-state change: **no aggregate is loaded and no domain event is published** (no `BookingCancelled`, `StaffDeactivated`-style cascade, outbox row or notification), only `TenantPurgeContextCompleted`.

**Backend use case steps:**
1. `TenantPurgeParticipantHandler` (S04) claims the event (inbox, `PurgeBookingTenantDataUseCase.CONSUMER_NAME`); a redelivery republishes the completion with zero counts.
2. `PurgeBookingTenantDataUseCase` iterates the ordered table list through `IBookingTenantEraser.deleteBatch(tenantId, table, limit)`; each call is one short transaction (`txManager.run`, 2 s lock wait) deleting up to `limit` rows by `ctid` of that tenant's rows; the S04 eraser loops until a call returns 0 for the table, then moves to the next.
3. After the last table, one final count query per table (`SELECT count(*) … WHERE tenant_id = $1`, no lock) must return 0 for every table; a non-zero count (a row created between passes) triggers another pass, bounded by a pass cap that fails loudly.
4. Publish `TenantPurgeContextCompleted { participant: 'BOOKING', counts: { <table>: n } }` with `event.correlationId`.
5. Any failure propagates with the `[BOOKING]` prefix.

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none. The batch size is a constant owned by the S04 kit (default tuned later on the largest staging tenant, discovery open item 4); no per-participant env var.

**Transaction and network I/O placement:** every batch is its own `txManager.run()` containing only the DELETE; there is no network I/O in this participant.

**Files to create/modify:**
- `apps/backend/src/contexts/booking/application/ports/booking-tenant-eraser.port.ts` (new — `IBookingTenantEraser`, `BOOKING_TENANT_ERASER`)
- `apps/backend/src/contexts/booking/application/use-cases/purge-booking-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — `PurgeBookingTenantDataUseCaseInput` / `…Result`)
- `apps/backend/src/contexts/booking/infrastructure/repositories/typeorm-booking-tenant-eraser.repository.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — the ordered table constant and the `ctid`-batched DELETE; table names are constants, never interpolated from input)
- `apps/backend/src/contexts/booking/infrastructure/events/tenant-purge-booking.handler.ts` (+ `.spec.ts`) (new — `TenantPurgeBookingHandler`)
- `apps/backend/src/contexts/booking/booking.module.ts` (modify)
- `apps/backend/src/test/repositories/booking/in-memory-booking-tenant-eraser.repository.ts` (new)
- `apps/backend/src/test/builders/booking/` (modify — reuse the existing booking, service, resource, recurring-schedule and alert builders; add a `seedBookingTenant()` helper only if none exists)
- `apps/backend/src/test/integration-global-setup.ts` (modify only if a new migration or entity registration is needed — none expected)
- `docs/DATABASE_SCHEMA.md` (modify — a one-line pointer from § Schema: `booking` to the purge order; the data map's BOOKING row was already corrected at promotion, list the 23 tables there if still missing)

**Acceptance criteria — product:**
- [ ] After a purge no row of the tenant remains in any `booking` table, including the minors' names in `booking_attendees`; another tenant's rows are untouched.
- [ ] The step reports a per-table deleted count (the ledger line sums them).
- [ ] An opening or closure bound to a resource, a booking generated by a recurring schedule, a legged service with pools and a class service all erase without FK errors.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Use case with `InMemoryBookingTenantEraserRepository`: walks the 23 tables in the declared order, loops until zero, publishes one completion with per-table counts and the event's `correlationId`; redelivery republishes with zero counts
  - [ ] The ordered list respects the FK graph (a unit test encodes the parent-before-child pairs from the FK list above and asserts child index < parent index)
  - [ ] A failure on the 5th table propagates with `[BOOKING]` and a rerun resumes (earlier tables already empty)
  - [ ] **Negative guarantee, pinned:** no domain event other than `TenantPurgeContextCompleted` is published and no outbox row is written
  - [ ] Handler spec: literal `{ skipWhenSuspended: false }`, one use case, `event.correlationId`, rethrow
- Integration (real Postgres, `PurgeBookingTenantDataUseCase` + the TypeORM adapter):
  - [ ] Seed a full tenant (bookings with lines, attendees, status transitions, quote revisions, line resource assignments and occupancy; recurring schedules with assignments and generated bookings; availability alerts with attempts; a future-commitment exception; a legged service with requirement pools; a class service with a class pool and an intake schema; openings and closures bound to a resource; resources of each type), run the purge, assert every table is empty for the tenant
  - [ ] Batch size 1 and batch size larger than the table both finish; a second run is a no-op
  - [ ] Schema-completeness guard: every `booking` table with a `tenant_id` column is in the ordered list
  - [ ] A transaction never exceeds the lock-wait budget on a seeded large tenant (a bounded-size seed, asserting each batch is one transaction)
- Tenant isolation:
  - [ ] Two fully seeded tenants; purging A leaves every one of B's rows in every table (assert row counts per table), including B's FK-linked chains
- E2E: none — covered by the S24 spanning test
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S07 — CUSTOMER participant: erase the tenant's customers (UC-132)

**Agent:** `backend-ts`
**Complexity:** S
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (CUSTOMER row), `docs/discovery/tenant-purge/tenant-purge.md` CAND-03, `docs/DATABASE_SCHEMA.md` § Schema: `customer`, `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers, `docs/AGENT_PATTERNS.md` Pattern #1, `docs/TENANT_ISOLATION_STRATEGY.md` (customers are multi-tenant, invariant 5)
**Dependencies:** M27-S02, M27-S04
**Pattern:** Port + Adapter (`ICustomerTenantEraser`) around the S04 kit.

**Description:**
CUSTOMER erases the `customer.customers` rows of the tenant: names, phones, e-mails and the tenant-scoped Google identity. The context has one table, `customers`, with no foreign keys in or out (verified: no migration references it and no other schema references it), so there is no order to respect. Customers are multi-tenant (invariant 5): the same Google `sub` has one row per tenant, and the unique key is `(tenant_id, google_oauth_id)`, so deleting `WHERE tenant_id = $1` leaves the same person's rows at other tenants untouched. The S04 batched eraser is used even though most tenants fit one batch, so the participant follows the same shape as every other one (the batch loop costs nothing on a small table). Bulk deletion: no `Customer` aggregate is loaded and **no domain event is published** (no `CustomerDeactivated`-style event, which Loyalty or Booking could react to), only `TenantPurgeContextCompleted`. Loyalty and Booking hold `customer_id` values with no FK, and their own participants erase their rows in the same purge.

**Backend use case steps:**
1. `TenantPurgeParticipantHandler` (S04) claims the event (inbox, `PurgeCustomerTenantDataUseCase.CONSUMER_NAME`); redelivery republishes the completion.
2. Delete the tenant's `customers` rows in bounded batches until a final count is 0.
3. Publish `TenantPurgeContextCompleted { participant: 'CUSTOMER', counts: { customers: n } }` with `event.correlationId`; failures propagate with `[CUSTOMER]`.

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/src/contexts/customer/application/ports/customer-tenant-eraser.port.ts` (new — `ICustomerTenantEraser`, `CUSTOMER_TENANT_ERASER`)
- `apps/backend/src/contexts/customer/application/use-cases/purge-customer-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/customer/infrastructure/repositories/typeorm-customer-tenant-eraser.repository.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/customer/infrastructure/events/tenant-purge-customer.handler.ts` (+ `.spec.ts`) (new — the context has no `events/` folder yet; create it, `TenantPurgeCustomerHandler`)
- `apps/backend/src/contexts/customer/customer.module.ts` (modify)
- `apps/backend/src/test/repositories/customer/in-memory-customer-tenant-eraser.repository.ts` (new); `apps/backend/src/test/builders/customer/` (reuse the customer builder)

**Acceptance criteria — product:**
- [ ] After a purge, no customer row of the tenant remains; the same person's customer rows at other tenants are untouched.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Use case with `InMemoryCustomerTenantEraserRepository`: deletes, publishes one completion with `counts.customers`, correct `correlationId`; redelivery is a no-op that republishes
  - [ ] **Negative guarantee, pinned:** no domain event other than the completion is published
  - [ ] Failure propagates with `[CUSTOMER]`; handler spec (literal `{ skipWhenSuspended: false }`, one use case, rethrow)
- Integration:
  - [ ] Seed 1 and 250 customers (more than one batch), run, assert 0 remain; second run no-op
  - [ ] Schema-completeness guard: every `customer` table with a `tenant_id` column is erased
- Tenant isolation:
  - [ ] The same Google `sub` as a customer of tenant A and tenant B: purging A leaves B's row intact
- E2E: none — covered by the S24 spanning test
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S08 — STAFF participant: erase the tenant's staff (UC-132)

**Agent:** `backend-ts`
**Complexity:** S
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (STAFF row), `docs/discovery/tenant-purge/tenant-purge.md` CAND-03 and CAND-04 A2, `docs/DATABASE_SCHEMA.md` § Schema: `staff`, `docs/TENANT_ISOLATION_STRATEGY.md` (multi-tenant staff, invariant 6), `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers
**Dependencies:** M27-S02, M27-S04
**Pattern:** Port + Adapter (`IStaffTenantEraser`) around the S04 kit.

**Description:**
STAFF erases the `staff.staff` rows of the tenant (names, e-mails, the tenant-scoped Google identity, invitation and deactivation attribution). Like customers, staff are multi-tenant (`UNIQUE(tenant_id, google_oauth_id)`, invariant 6): the same person who staffs another tenant keeps that row. The table has no foreign keys in or out (verified: no migration references it; Booking's `STAFF`-type resources and `owner_staff_id` are plain UUID columns, erased by BOOKING in the same purge). Bulk deletion: no `Staff` aggregate is loaded and **no `StaffDeactivated` event is published** — that event would trigger Booking's `CascadeStaffDeactivationUseCase` (resources, future-commitment exceptions) against a tenant whose Booking data is being erased in the same purge — and no staff e-mail is sent. After this step, a staff session of the purged tenant fails closed: the BFF `ActiveStaffGuard` answers `401` once `/staff/me/status` returns `404` (its comment in `apps/bff/src/shared/guards/active-staff.guard.ts` is corrected by the PLATFORM story, S14).

**Backend use case steps:**
1. `TenantPurgeParticipantHandler` (S04) claims the event (inbox, `PurgeStaffTenantDataUseCase.CONSUMER_NAME`); redelivery republishes the completion.
2. Delete the tenant's `staff` rows in bounded batches until a final count is 0.
3. Publish `TenantPurgeContextCompleted { participant: 'STAFF', counts: { staff: n } }` with `event.correlationId`; failures propagate with `[STAFF]`.

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/src/contexts/staff/application/ports/staff-tenant-eraser.port.ts` (new — `IStaffTenantEraser`, `STAFF_TENANT_ERASER`)
- `apps/backend/src/contexts/staff/application/use-cases/purge-staff-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/staff/infrastructure/repositories/typeorm-staff-tenant-eraser.repository.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/staff/infrastructure/events/tenant-purge-staff.handler.ts` (+ `.spec.ts`) (new — `TenantPurgeStaffHandler`; the folder exists with `tenant-provisioned.handler.ts` and `staff-audit-log.handler.ts`)
- `apps/backend/src/contexts/staff/staff.module.ts` (modify)
- `apps/backend/src/test/repositories/staff/in-memory-staff-tenant-eraser.repository.ts` (new); `apps/backend/src/test/builders/staff/` (reuse the staff builder)

**Acceptance criteria — product:**
- [ ] After a purge, no staff row of the tenant remains; a person who is staff at another tenant keeps that row and can still sign in there.
- [ ] No staff-deactivation side effect (no Booking cascade, no e-mail) is triggered by the erasure.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Use case with the in-memory eraser: deletes, publishes one completion with `counts.staff`, `correlationId`; redelivery no-op
  - [ ] **Negative guarantee, pinned:** `StaffDeactivated` (and every other event) is never published, only the completion
  - [ ] Failure propagates with `[STAFF]`; handler spec (literal `{ skipWhenSuspended: false }`, one use case, rethrow)
- Integration:
  - [ ] Seed managers and staff (more than one batch), run, assert 0 remain; second run no-op
  - [ ] Schema-completeness guard for schema `staff`
- Tenant isolation:
  - [ ] The same Google identity staffing tenants A and B: purging A leaves B's row (and its role) intact
- E2E: none — covered by the S24 spanning test (staff session fails closed)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S09 — LOYALTY participant: erase loyalty data, including the `balance_expiry_log` that has no `tenant_id` (UC-132)

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (LOYALTY row, findings), `docs/discovery/tenant-purge/tenant-purge.md` CAND-03 and decisions 5 and 24, `docs/DATABASE_SCHEMA.md` § Schema: `loyalty`, `docs/BOUNDED_CONTEXTS.md` (Loyalty: append-only entries, redemptions), `docs/ENGINEERING_RULES_BACKEND.md` § Transactions, § Event Handlers and § A lock only orders callers who both acquire it, `docs/ENGINEERING_RULES_TESTING.md` § Standalone index for a cross-tenant system job
**Dependencies:** M27-S02, M27-S04
**Pattern:** Port + Adapter (`ILoyaltyTenantEraser`) around the S04 kit; the join delete for the one tenant-less table is an adapter detail.

**Description:**
LOYALTY erases `loyalty_entries`, `loyalty_redemptions`, `loyalty_balances` and the expiry log. `LoyaltyEntry` and `LoyaltyRedemption` are append-only **in the domain**; there is no database trigger, rule or revoked privilege that blocks a `DELETE` (verified in the migrations), so the purge deletes them through the adapter without touching the aggregates. Customer ids are plain UUIDs with no FK to the Customer schema.

**The tables and the order (verified against the migrations, 2026-12-14):** (1) `balance_expiry_log` — **it has no `tenant_id`** (PK `entry_id`, FK → `loyalty_entries(id)`), an existing breach of multi-tenancy invariant 1 that this story does **not** fix (a separate TD candidate, recorded in the data map): rows are deleted through a join, `DELETE … WHERE ctid IN (SELECT l.ctid FROM loyalty.balance_expiry_log l JOIN loyalty.loyalty_entries e ON e.id = l.entry_id WHERE e.tenant_id = $1 LIMIT $2)`; (2) `loyalty_redemptions` (`tenant_id`, no FK); (3) `loyalty_entries` (`tenant_id`; the FK target of the log, so the log goes first); (4) `loyalty_balances` (PK `(tenant_id, customer_id)`, no FK). `expiry_sweep_state` is global with no tenant and is kept.

**A race this story must tolerate, and the reason it is not a lock.** The system-wide `ExpirePointsJob` and the expiring-points notifier do not go through the tenant runner and are not gated for a denied tenant (S21 reviews them). The expiry job can insert a `balance_expiry_log` row for one of this tenant's entries, or append an expiry debit entry, between this participant's passes. Consequence: deleting `loyalty_entries` can hit an FK violation from a log row inserted after step 1 — the use case treats it as a retryable failure (the next attempt deletes the new log row first); the final count is evaluated **after** all four tables are empty and loops again if a row appeared. No lock is added: a lock only orders callers who both acquire it, and the expiry job does not; the loop-until-zero plus retry is the primitive that fits.

**Backend use case steps:**
1. `TenantPurgeParticipantHandler` (S04) claims the event (inbox, `PurgeLoyaltyTenantDataUseCase.CONSUMER_NAME`); redelivery republishes the completion.
2. Delete in the order above, each table in bounded batches, until a final count (including the log via the join) is 0 for all four tables.
3. Publish `TenantPurgeContextCompleted { participant: 'LOYALTY', counts: { balance_expiry_log, loyalty_redemptions, loyalty_entries, loyalty_balances } }` with `event.correlationId`; failures propagate with `[LOYALTY]`.
4. **No domain event** (no `PointsExpired`, `LoyaltyRedeemed`), no outbox row, no notification.

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none. (The standalone index question for the log join is answered by the existing `loyalty_entries` indexes: the join seeks by `entries.tenant_id`; the story's integration test asserts the plan uses an index scan on a seeded tenant, per `docs/ENGINEERING_RULES_TESTING.md`'s cross-tenant-job guidance, and adds no index unless it does not.)

**Files to create/modify:**
- `apps/backend/src/contexts/loyalty/application/ports/loyalty-tenant-eraser.port.ts` (new — `ILoyaltyTenantEraser`, `LOYALTY_TENANT_ERASER`)
- `apps/backend/src/contexts/loyalty/application/use-cases/purge-loyalty-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/loyalty/infrastructure/repositories/typeorm-loyalty-tenant-eraser.repository.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/loyalty/infrastructure/events/tenant-purge-loyalty.handler.ts` (+ `.spec.ts`) (new — `TenantPurgeLoyaltyHandler`)
- `apps/backend/src/contexts/loyalty/loyalty.module.ts` (modify)
- `apps/backend/src/test/repositories/loyalty/in-memory-loyalty-tenant-eraser.repository.ts` (new); `apps/backend/src/test/builders/loyalty/` (reuse entry, redemption and balance builders; an expiry-log seeding helper if none)

**Acceptance criteria — product:**
- [ ] After a purge, no loyalty entry, redemption, balance or expiry-log row of the tenant remains; other tenants' loyalty data, including their expiry logs, is untouched.
- [ ] `expiry_sweep_state` (global) is untouched.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Use case with the in-memory eraser: order log → redemptions → entries → balances, loops to zero, completion with the four counts and `correlationId`; redelivery no-op
  - [ ] An FK-violation style failure on entries is propagated with `[LOYALTY]` and the rerun succeeds
  - [ ] **Negative guarantee, pinned:** no event other than the completion is published
  - [ ] Handler spec (literal `{ skipWhenSuspended: false }`, one use case, rethrow)
- Integration:
  - [ ] Seed entries (more than one batch), some already expired with log rows, redemptions and balances; run; assert all four tables hold nothing for the tenant; second run no-op
  - [ ] Race: insert a `balance_expiry_log` row for a tenant entry after step 1 (a hook between passes), assert the use case still finishes with zero rows after its retry
  - [ ] No DB trigger blocks the delete (the test would fail on a future append-only trigger, making the dependency visible)
  - [ ] The log join uses an index scan on a seeded tenant (EXPLAIN assertion)
  - [ ] Schema-completeness guard: every `loyalty` table with a `tenant_id` column is erased, and the one without (`balance_expiry_log`) is handled explicitly, `expiry_sweep_state` is on the explicit exclusion list
- Tenant isolation:
  - [ ] Two tenants with entries, expiry logs, redemptions and balances; purging A leaves B's four tables (and B's log rows reached through the join) intact
- E2E: none — covered by the S24 spanning test
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S10 — NOTIFICATION participant: erase notification logs and tenant templates (UC-132)

**Agent:** `backend-ts`
**Complexity:** S
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (NOTIFICATION row), `docs/discovery/tenant-purge/tenant-purge.md` CAND-03 and decisions 5 and 24, `docs/DATABASE_SCHEMA.md` § Schema: `notification` (`notification_templates.tenant_id` nullability, the partial unique index `UQ_notification_templates_global`), `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers and § Adding a new notification type (platform-scoped templates), `docs/ENGINEERING_RULES_TESTING.md` § Platform tenant cache — adapter boundary and invalidation timing (not applicable here, read to confirm)
**Dependencies:** M27-S02, M27-S04
**Pattern:** Port + Adapter (`INotificationTenantEraser`) around the S04 kit.

**Description:**
NOTIFICATION erases `notification_logs` (recipient e-mail addresses, subjects, delivery status, including the purge warnings' own log rows) and the `notification_templates` rows whose `tenant_id` equals the tenant's. **The platform-scoped Billing templates have `tenant_id IS NULL`** (M26-S11: the 17 platform rows are never copied to a tenant), and `tenant_id = $1` never matches a NULL, so the filter is correct and the global defaults and the platform templates are left alone; a test pins that. Neither table has foreign keys in or out (verified). Bulk deletion: no `NotificationLog` / `NotificationTemplate` aggregate is loaded, nothing is sent, and **no event is published** except the completion.

**Backend use case steps:**
1. `TenantPurgeParticipantHandler` (S04) claims the event (inbox, `PurgeNotificationTenantDataUseCase.CONSUMER_NAME`); redelivery republishes the completion.
2. Delete the tenant's `notification_logs` rows, then its `notification_templates` rows, in bounded batches until both final counts are 0.
3. Publish `TenantPurgeContextCompleted { participant: 'NOTIFICATION', counts: { notification_logs: n, notification_templates: n } }` with `event.correlationId`; failures propagate with `[NOTIFICATION]`.

**A late-event note (owned by S21, recorded here).** The nine Billing e-mail handlers, `StaffInvited` and `TenantUnavailableNotice` (all `skipWhenSuspended: false`) write a `notification_logs` row for the tenant: after this step has run, a late event (for instance a `ChargePaid` for a payment that lands during the purge, decision 8) could recreate one. S21 adds the tenant-exists / not-purging check to those handlers; this participant does nothing special for it, and its own final-count loop only guarantees zero at the moment it completes.

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/src/contexts/notification/application/ports/notification-tenant-eraser.port.ts` (new — `INotificationTenantEraser`, `NOTIFICATION_TENANT_ERASER`)
- `apps/backend/src/contexts/notification/application/use-cases/purge-notification-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/notification/infrastructure/repositories/typeorm-notification-tenant-eraser.repository.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/notification/infrastructure/events/tenant-purge-notification.handler.ts` (+ `.spec.ts`) (new — `TenantPurgeNotificationHandler`)
- `apps/backend/src/contexts/notification/notification.module.ts` (modify)
- `apps/backend/src/test/repositories/notification/in-memory-notification-tenant-eraser.repository.ts` (new); `apps/backend/src/test/builders/notification/` (reuse the log and template builders, incl. `withPlatformScope()`)

**Acceptance criteria — product:**
- [ ] After a purge, no notification log and no template row of the tenant remains, so no recipient e-mail of the tenant's customers or staff is kept.
- [ ] The global default templates and the platform-scoped Billing templates (`tenant_id IS NULL`) are untouched and keep working for every other tenant.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Use case with the in-memory eraser: erases both tables, completion with both counts and `correlationId`; redelivery no-op
  - [ ] **Negative guarantee, pinned:** a `tenant_id IS NULL` template is never deleted (in-memory and integration)
  - [ ] **Negative guarantee, pinned:** no event other than the completion is published
  - [ ] Failure propagates with `[NOTIFICATION]`; handler spec (literal `{ skipWhenSuspended: false }`, one use case, rethrow)
- Integration:
  - [ ] Seed 1,000 logs and a full per-locale template copy for a tenant plus the 17 platform rows and the global defaults; run; assert only the tenant's rows are gone, the NULL-tenant rows are all present; second run no-op
  - [ ] Schema-completeness guard for schema `notification` (the `tenant_id` columns; `notification_templates` handled with the NULL-preserving filter)
- Tenant isolation:
  - [ ] Two tenants with logs and templates; purging A leaves B's logs and templates intact
- E2E: none — covered by the S24 spanning test
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S11 — PROVIDER participant: cancel open charges at the payment provider, keep the provider customer (UC-132)

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (PROVIDER row), `docs/discovery/tenant-purge/tenant-purge.md` decisions 6, 8, 12 and 18, CAND-03 and CAND-05, `docs/USE_CASES.md` UC-132 A3 and A7, `docs/ENGINEERING_RULES_BACKEND.md` § Transactions (no cross-service I/O inside `txManager.run()`) and § Event Handlers, `docs/LOCK_CATALOG.md` § Billing locks (B-C1), `docs/ASAAS_PROVIDER.md`, `docs/OBSERVABILITY_STRATEGY.md` § 7. Dashboards, alerts and uptime checks
**Dependencies:** M27-S02, M27-S03 (the denial), M27-S03b (the Billing-job exclusion, reconcile included, that this story's retry design depends on), M27-S04
**Pattern:** Reuse the existing `ProviderChargeCancellationService` (the provider side of cancelling charges, shared by the status sweep and the cancel paths) behind the S04 kit; a bounded in-process retry loop, no new retry machinery.

**Description:**
PROVIDER cancels every open charge of the tenant at the payment provider (Asaas today, Stripe later) and **keeps** the provider customer, the paid payments and the NFS-e (fiscal retention; the provider is a data processor, disclosed in the M26-S39 privacy text). Ikaro keeps only the opaque provider ids it already stores (`billing_accounts.provider_customer_id`, `charges.provider_charge_id`), which is why the step needs no ordering against the BILLING step (S12) (decision 12). The step lives in the **Billing** context (it needs the `BillingProviderRegistryPort`), in its own handler and use case distinct from S12's.

**The mechanism that already exists, and what it does not do.** `ProviderChargeCancellationService.execute({ tenantId, chargeIds, correlationId })` cancels at the provider the charges the **caller** already cancelled locally and flagged `provider_cancel_pending` in its own transaction; it runs outside any transaction (except the last short one clearing the flag, B-C1), never throws, and returns `{ cancelled, paid, leftFlagged, skipped }`. A charge it could not cancel stays flagged and **reconcile (M26-S07) retries it** — but S03b excludes a purging tenant from every Billing job, reconcile included, so for a purge nothing else will retry. This story therefore owns the retry. (A discrepancy between the service's contract and the purge, found while drafting; see the final report.)

**Use case steps (the contract):**
1. `TenantPurgeParticipantHandler` (S04) claims the event (inbox, `PurgeProviderTenantDataUseCase.CONSUMER_NAME`); redelivery re-runs from the current state (idempotent: nothing flagged and nothing open means 0 work) and republishes the completion.
2. **One short transaction** (`txManager.run`, no I/O): load the tenant's open charges (`IChargeRepository.findOpenByTenant`), cancel each locally with the existing aggregate method and set `provider_cancel_pending` (the same call the cancel and suspension paths make), save. A charge already cancelled locally and still flagged from before is included.
3. **After the commit, outside any transaction:** call `ProviderChargeCancellationService.execute` for the flagged charge ids. Outcomes: `CANCELLED` (done), `PAID` (the provider refused because the charge was just paid: the service already records the payment through `ApplyChargeFactService`; decision 8 applies — recorded, the purge continues, a `billing_payment_during_purge` log line and alert fire, and returning the money is a by-hand act), `SKIPPED` (the provider never knew the charge), `LEFT_FLAGGED` (provider unavailable or error).
4. **Bounded retry (decision 18):** while any charge is `LEFT_FLAGGED`, repeat step 3 up to **N attempts** (`BILLING_PURGE_PROVIDER_MAX_ATTEMPTS`, default 5) with a short exponential delay (`BILLING_PURGE_PROVIDER_RETRY_DELAY_MS`, default 2,000 ms, doubling), all inside the handler invocation (total bounded well under the subscription's ack deadline). **Decided at drafting (2026-12-14): the attempt count is in-process, not persisted** — the handler does not see the Pub/Sub delivery attempt (only the DLQ publisher does), and a persisted counter would need a new column on `tenant_purge_jobs` (a change to S01) for a behaviour the loop gives with no machinery; the cost is that a crash mid-loop restarts the count on redelivery, which only means a few extra attempts. The step **never throws for a provider failure**; throwing would walk the message to the DLQ and mark the whole job `FAILED` (S15) for something decision 18 says must not block.
5. After the last attempt: if any charge is still flagged, complete **with a warning**: `TenantPurgeContextCompleted { participant: 'PROVIDER', counts: { cancelled, paid, skipped, leftFlagged }, metadata: { warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds } }`, a `billing_purge_provider_incomplete` structured log line (fixed field `event`, `tenant_id`, `purge_job_id`, counts; no PII) that the alert policy of S23 reads, and the runbook has the operator cancel the charges by hand in the provider dashboard. Otherwise complete clean (no `metadata.warning`).
6. Any failure that is **not** a provider failure (a database error, the local cancel transaction) propagates with the `[PROVIDER]` prefix and is retried by the bus like any participant.

**What this step does not touch:** the provider customer is not deleted; `revokeAutoBilling` is **not** called by this story (auto-billing is M29, not built; if it exists by implementation time, story discovery decides whether revoking the authorization belongs here). No tenant data is deleted by PROVIDER, so no batch loop applies.

**A note for S21.** The `PAID` outcome publishes `ChargePaid` through `ApplyChargeFactService`; Billing's e-mail handler for it writes a `notification_logs` row after the NOTIFICATION step may already have erased them, and `resolveBillingRecipientEmail` may read a `billing_email` that the BILLING step (S12) already anonymised (the e-mail then falls back to staff, who may also be erased, so no one is e-mailed). That is the late-event case S21 covers; this story only records it.

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** env vars `BILLING_PURGE_PROVIDER_MAX_ATTEMPTS` (default 5) and `BILLING_PURGE_PROVIDER_RETRY_DELAY_MS` (default 2000), read through the Billing config port with validation; no migration.

**Transaction and network I/O placement:** the local cancel + flag is one short `txManager.run()` with no I/O; every provider call (`ProviderChargeCancellationService`, the retries and their delays) is after that commit and outside any transaction, as that service's own contract requires. The `transactional-io` detector must stay green.

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/use-cases/purge-provider-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — `PurgeProviderTenantDataUseCaseInput` / `…Result`)
- `apps/backend/src/contexts/billing/infrastructure/events/tenant-purge-provider.handler.ts` (+ `.spec.ts`) (new — `TenantPurgeProviderHandler`)
- `apps/backend/src/contexts/billing/application/services/provider-charge-cancellation.service.ts` (modify — required, not optional: `execute` returns counts only (`{ cancelled, paid, leftFlagged, skipped }`, lines 45-48, 76), and step 5 needs the `chargeIds` still flagged for `metadata.chargeIds`; add the per-charge outcome list to the result and keep its "never throws" contract)
- `apps/backend/src/contexts/billing/billing.module.ts` (modify)
- `apps/backend/src/contexts/billing/infrastructure/config/` (modify — the two env vars; check the exact file: `ls` the folder and follow a sibling's naming) and `docs/ENGINEERING_RULES_BACKEND.md`/`infra` env listings only if the repo lists Billing env vars there
- `apps/backend/src/test/builders/billing/` (reuse the charge and subscription builders), `apps/backend/src/contexts/billing/infrastructure/providers/fake-billing.provider.ts` (modify only if its failure injection cannot simulate "cancel fails N times then succeeds" and "cancel always fails")
- `docs/OBSERVABILITY_STRATEGY.md` (modify — the `billing_purge_provider_incomplete` log metric in the Billing alert policies paragraph, if not already added by S23; coordinate: S23 owns the alert policy, this story owns the log line and its fixed field name)
- `docs/discovery/tenant-purge/tenant-purge.md` (modify — §8 open item 10: PROVIDER resolved, owner Billing)

**Acceptance criteria — product:**
- [ ] After a purge, no charge of the tenant is left open at the provider; the provider customer, paid payments and NFS-e are untouched and Ikaro still holds the opaque ids.
- [ ] When the provider cannot be reached after the configured attempts, the purge is **not blocked**: the step completes with a warning, the operator is alerted and cancels the charges by hand (decision 18, an explicit product choice: a stuck provider must not hold the tenant's erasure hostage).
- [ ] A charge paid at the provider while the purge runs is recorded as paid (never lost), the purge continues, and an alert tells the operator; Ikaro does not refund.

**Acceptance criteria — technical:**
- Unit:
  - [ ] All charges `CANCELLED` on the first pass: one completion, no warning, counts match
  - [ ] Cancel fails twice then succeeds: exactly 3 passes, completes clean; fails always: exactly N passes, completes with `metadata.warning = 'OPEN_CHARGES_NOT_CANCELLED'` and the charge ids, one `billing_purge_provider_incomplete` log line, **no throw**
  - [ ] `PAID` outcome: the payment is recorded through the existing service, the `billing_payment_during_purge` log line is written, the step completes
  - [ ] No open charges: completes with zero counts and no provider call; redelivery is a no-op
  - [ ] **Negative guarantee, pinned:** the use case never deletes a charge, the billing account or the provider customer, and never calls the provider from inside a transaction (a spec asserts the provider call happens when no transaction is active)
  - [ ] A non-provider failure (the local cancel transaction fails) propagates with `[PROVIDER]`; handler spec (literal `{ skipWhenSuspended: false }`, one use case, `event.correlationId`, rethrow)
- Integration (real Postgres, fake provider):
  - [ ] Seed a subscription with an open `PERIOD` charge and an open `RECOVERY` charge both created at the provider; run; assert both are `CANCELLED` locally, the provider shows them cancelled, the flag is cleared, the charge rows still exist
  - [ ] Provider down for the whole run: charges stay locally cancelled and flagged, the completion carries the warning, a rerun after the provider recovers cancels them
  - [ ] A subscription already marked `purge_requested_at` (the real state during the step) does not stop the step from reading and cancelling its own charges
- Tenant isolation:
  - [ ] Two tenants with open charges; purging A cancels only A's charges and never calls the provider for B's
- E2E: none — covered by the S24 spanning test (the fake provider)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S12 — BILLING participant: anonymise the billing account and erase the registration, keep the fiscal rows (UC-132)

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (BILLING row), `docs/discovery/tenant-purge/tenant-purge.md` decisions 6, 11, 13, 20 and CAND-03, `docs/DATABASE_SCHEMA.md` § Schema: `billing` (`billing_accounts`, `signup_registrations`, `provider_events`, `operator_audit`), `docs/DATA_RETENTION_AND_PRIVACY.md` § Billing, `docs/LOCK_CATALOG.md` § Billing locks (B-I1 alone; the B-R1 → B-J1 ladder), `docs/ENGINEERING_RULES_BACKEND.md` § Transactions and § Event Handlers, `docs/USE_CASES.md` UC-127 A3 (trial eligibility)
**Dependencies:** M27-S01 (the `DELETE_TENANT` audit action), M27-S02, M27-S04
**Pattern:** Port + Adapter (`IBillingTenantEraser`) around the S04 kit; anonymise in place instead of deleting where a fiscal row must survive.

**Description:**
BILLING erases the personal data Billing holds, keeps what tax law requires, and **frees trial eligibility for every purge reason** (decision 11). It runs on `TenantPurgeRequested` like the other participants, in Billing, as a handler distinct from S11's. Note the timing: `subscriptions.purge_requested_at` is **already set** when the job is created (S13, decision 13), so this step does not set it, and the column means "a purge started or finished", never "erasure finished" (that is job `COMPLETED`).

**What it does, table by table (columns verified in the migrations, 2026-12-14):**
- **`signup_registrations`:** delete `WHERE tenant_id = $1`. The row holds `google_sub`, `tax_id_type`, `tax_id` and the accepted terms; deleting it, together with clearing the tax id on `billing_accounts` below, frees the trial-farming rules (UC-127 A3: same Google `sub`, same CPF/CNPJ) so the same person can start a new trial after any purge. The farming window this opens is an accepted risk (decision 11). `tenant_id` is nullable and unique on this table; rows of a registration that never completed have no tenant and are out of scope.
- **`provider_events`: kept (decided 2026-12-14).** The webhook idempotency inbox (`provider`, `event_id`, `event_type`, timestamps) holds **no personal data**, is opaque-id evidence tied to the kept charges, already has its own 30-day retention job (`cron-billing-provider-events-purge`, UC-114 A6), and erasing it would weaken webhook dedupe for a late provider retry. The BILLING step does not touch it; a spec pins that (negative guarantee below).
- **`billing_accounts`:** **anonymise in place** (one row per tenant, kept because charges and the provider ids hang off it): set to NULL `tax_id_type`, `tax_id`, `legal_name`, `billing_email`, `address`, `auto_billing_label` and `terms_accepted_by` (the signing admin's e-mail, which the data map's older list missed along with `auto_billing_label`); all of them are nullable. **Kept:** `id`, `tenant_id`, `provider`, `provider_customer_id` (opaque), `auto_billing`, `auto_billing_status`, `terms_version`, `terms_accepted_at`. Clearing `tax_id` also removes the row from the partial `tax_id` index the trial-farming lookup uses.
- **`operator_audit`:** set `payload = '{}'` for every row of the tenant **except** the `DELETE_TENANT` row, which keeps its payload (the operator's reason) as accountability evidence (the UI warns the operator not to type personal data). The rows themselves (id, tenant id, actor = a staff UUID or a CLI operator's name, action, time) are kept. `OperatorAudit.reconstitute` must tolerate a `{}` payload (a hydrated row then has `reason = ''`); this story adds the unit test and fixes the mapper if it does not.
- **Kept, never touched:** `subscriptions`, `subscription_items`, `charges`, `charge_lines` (and `charge_tax_lines` once M28 creates it), `provider_events` (`tenant_id` is `NOT NULL` there, so the schema-completeness guard lists it explicitly as kept), `tenant_purge_jobs` and `tenant_purge_steps`. Fiscal retention years are unknown (the accountant, discovery §8 item 1): kept indefinitely until known.

**Idempotence and the "final count".** Deleting is naturally idempotent; the anonymisation updates only rows that still need it (`WHERE tenant_id = $1 AND (tax_id IS NOT NULL OR … )`, and `payload <> '{}'::jsonb AND action <> 'DELETE_TENANT'`), so a rerun updates 0 rows. The final count is the number of rows still needing deletion or anonymisation (0). Rows are few per tenant (one account, a handful of audit rows), so these are single short statements; only `signup_registrations` goes through `BatchEraser` (S04). `provider_events` is not touched at all.

**Locking.** The step touches `billing_accounts` (the B-I1 object) without the subscription. B-I1 stays **alone in its transaction** (decided 2026-12-14; `docs/LOCK_CATALOG.md` is corrected accordingly in the same change): this step takes only B-I1, in its own short transaction, never together with B-R1 or the job-row lock B-J1. It records its completion afterwards as a published event; the coordinator (S13) records the step in a separate transaction that takes B-J1, so B-J1 → B-I1 nesting never happens. The M27 ladder is B-R1 → B-J1 only. The existing billing-account repository's `findByTenantIdForUpdate`-style method is reused if there is one; otherwise the adapter's `UPDATE` is a single statement with no read-then-write, which needs no lock.

**Backend use case steps:**
1. `TenantPurgeParticipantHandler` (S04) claims the event (inbox, `PurgeBillingTenantDataUseCase.CONSUMER_NAME`); redelivery republishes the completion with zero counts.
2. In order: delete `signup_registrations`; anonymise `billing_accounts`; blank `operator_audit.payload` (excluding `DELETE_TENANT`); each in a short transaction, until the final count is 0.
3. Publish `TenantPurgeContextCompleted { participant: 'BILLING', counts: { signup_registrations, billing_accounts, operator_audit } }` with `event.correlationId`; failures propagate with `[BILLING]`.
4. **No domain event** besides the completion (no `SubscriptionCancelled`, no e-mail).

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none (the `DELETE_TENANT` CHECK value is S01's migration).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/ports/billing-tenant-eraser.port.ts` (new — `IBillingTenantEraser`, `BILLING_TENANT_ERASER`)
- `apps/backend/src/contexts/billing/application/use-cases/purge-billing-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-billing-tenant-eraser.repository.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/billing/infrastructure/events/tenant-purge-billing.handler.ts` (+ `.spec.ts`) (new — `TenantPurgeBillingHandler`)
- `apps/backend/src/contexts/billing/billing.module.ts` (modify)
- `apps/backend/src/contexts/billing/domain/operator-audit.ts` and `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-operator-audit.mapper.ts` (+ specs) (modify only if `reconstitute` / the mapper reject an empty payload; the test decides)
- `apps/backend/src/test/repositories/billing/in-memory-billing-tenant-eraser.repository.ts` (new); `apps/backend/src/test/builders/billing/` (reuse the billing-account, signup-registration, subscription, charge and operator-audit builders)
- `docs/DATA_RETENTION_AND_PRIVACY.md` (modify — confirm the Billing PII row lists `terms_accepted_by` and `auto_billing_label` and that `provider_events` is kept)
- `docs/LOCK_CATALOG.md` (modify — B-I1 stays alone; ladder is B-R1 → B-J1; corrected in the same change as the promotion sync)

**Acceptance criteria — product:**
- [ ] After a purge, the tenant's billing identity is gone: no tax id, legal name, billing e-mail, address, auto-billing label or terms-signer e-mail remains; the signup registration is deleted; the same person can start a new trial (same Google account, same tax id).
- [ ] Every charge, charge line, subscription and item survives (fiscal), with the opaque provider ids only; the operator audit rows survive with their payload blanked, except the `DELETE_TENANT` row, which keeps its reason.
- [ ] Open item carried (named, not assumed): the fiscal retention years (accountant).
- [ ] `provider_events` rows of the tenant survive the purge unchanged (kept by decision).

**Acceptance criteria — technical:**
- Unit:
  - [ ] Use case with the in-memory eraser: runs the four operations in order, completion with the four counts and `correlationId`; redelivery updates 0 rows and republishes
  - [ ] **Negative guarantee, pinned:** `subscriptions`, `subscription_items`, `charges`, `charge_lines`, `tenant_purge_jobs`, `tenant_purge_steps` and the `operator_audit` rows themselves are never deleted (the adapter exposes no method that could; a spec on the port surface plus an integration assertion on row counts)
  - [ ] **Negative guarantee, pinned:** the `DELETE_TENANT` audit row keeps its payload; the other audit rows end with `{}`
  - [ ] `OperatorAudit.reconstitute` tolerates `{}` (`reason = ''`)
  - [ ] Failure propagates with `[BILLING]`; handler spec (literal `{ skipWhenSuspended: false }`, one use case, rethrow)
- Integration (real Postgres):
  - [ ] Seed a tenant with a completed registration, a billing account with every personal field set, a subscription with charges and lines, provider events, and audit rows (including a `DELETE_TENANT` row with a reason); run; assert the registration and provider events are gone, the account's personal columns are NULL and its provider ids and terms version/date are intact, charges and lines and subscription are untouched, audit payloads blank except `DELETE_TENANT`; second run a no-op
  - [ ] Trial eligibility: after the run, the signup eligibility lookup for the same Google `sub` and the same tax id answers "eligible" (the real `GetSignupEligibilityUseCase` against the seeded database)
  - [ ] **Negative guarantee, pinned:** `provider_events` rows of the purged tenant are untouched; batch size 1 and larger than the table both finish for the other tables
  - [ ] Schema-completeness guard: every `billing` table with a `tenant_id` column is either erased, anonymised, or on the explicit kept list (`subscriptions`, `subscription_items`, `charges`, `charge_lines`, `tenant_purge_jobs`, `tenant_purge_steps`, `operator_audit` rows), and the global tables (`feature_prices`, `feature_price_versions`, `provider_health`) are on the explicit exclusion list
- Tenant isolation:
  - [ ] Two tenants with registrations, accounts, events and audit rows; purging A leaves every one of B's rows and columns intact (including B's `tax_id`)
- E2E: none — covered by the S24 spanning test
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---


## Wave 2 — Coordinator, root step and failure handling

### M27-S13 — Purge coordinator: request, record steps, request the root, complete (UC-132)

**Agent:** `backend-ts`
**Complexity:** L
**Docs to load:** `docs/USE_CASES.md` UC-132 (all), UC-134 A1; `docs/DOMAIN_EVENTS.md` § Billing Context Events (`TenantPurgeRequested`, `TenantPurgeContextCompleted`, `TenantPurgeRootRequested`); `docs/LOCK_CATALOG.md` § Billing locks (B-R1, B-Q1, B-J1, B-I1 ladder); `docs/ENGINEERING_RULES_BACKEND.md` § Transactions, § Event Handlers, § Choosing a race-condition primitive; `docs/DOMAIN_MODEL.md` § Aggregate: Subscription, TenantPurgeJob; `docs/discovery/tenant-purge/tenant-purge.md` decisions 8, 12, 14, 17, 25
**Dependencies:** M27-S01, M27-S02, M27-S03, M27-S04 (S05–S12 are not required: the coordinator is tested with in-memory participants)
**Pattern:** Command use cases under B-R1 (creation) and B-J1 (step recording); the job row is the coordinator state (process-manager shape: the job records which participants finished, and the eighth recorded step triggers the next phase). Event handlers are thin: one use case each.

**Description:**
This story builds the single coordinator every purge entry point uses. **Request** (`RequestTenantPurgeUseCase`, called by the daily job S22, the manager discard S16b, the operator delete S17 and `repurge` S17): inside one `txManager.run()` it takes B-R1 (`subscriptions.findByTenantIdForUpdate`, cache-bypassing), re-checks eligibility for the given reason, calls `Subscription.requestPurge(now)` (sets `purge_requested_at` once, never cleared) and inserts the job (`REQUESTED`) through S02's repository, then saves the subscription (`CachingSubscriptionRepository.save()` evicts after commit on that instance, the 10 s / 300 s TTLs bound the others, decision 23). Eligibility by reason: `SUSPENSION_AGE` (suspended ≥ 90 days when never paid, ≥ 180 when ever paid, any suspension reason, not `exempt`, not Ikaro's own tenant, `purge_requested_at` null); `SELF_SERVICE_DISCARD` and `OPERATOR_REQUEST` (each entry point passes its own already-checked preconditions as a typed `EligibilityPolicy`; this use case only re-checks what a race can change: no job exists, the subscription still has the state the caller saw). Ikaro's own tenant (`PLATFORM_OWNER_TENANT_SLUG`) is refused with `BILLING_PURGE_PROTECTED`; an existing in-flight, `FAILED` or `COMPLETED` job returns `BILLING_PURGE_IN_PROGRESS` / `BILLING_REACTIVATE_NOT_ALLOWED` per S01/S03's codes; the partial unique index `UQ_billing_tenant_purge_jobs_in_flight` is the backstop. After commit it publishes `TenantPurgeRequested { purgeJobId, reason }` (never inside the transaction). **Record a step** (`RecordTenantPurgeStepUseCase`, called by `TenantPurgeContextCompletedHandler`, a Billing handler declared `{ skipWhenSuspended: false }`): in one transaction it locks the job row (`findByIdForUpdate`, B-J1), inserts `(tenant_id, job_id, participant, completed_at, metadata = { counts })` idempotently by its PK, moves the job `REQUESTED → IN_PROGRESS` on the first step, and decides the next phase from the count **inside the lock**: the transaction whose insert makes the eighth non-PLATFORM step publishes `TenantPurgeRootRequested { purgeJobId }` after its commit (a redelivery whose insert was a no-op never publishes; a lost publish is repaired by retry, S15, which re-publishes whichever phase is pending, decision 17); the transaction that records PLATFORM (the ninth) sets the job `COMPLETED` with `completed_at`, sums the per-table counts and, after commit, writes one structured `tenant_purge_completed` log line (`tenant_id`, `purge_job_id`, `reason`, per-participant counts, no PII; decision 15). **Two-aggregate write (DEFERRABLE, named):** the request writes the subscription column and the job in one transaction; "column set iff a job exists" cannot be a DB constraint across two tables. It is justified because the column is a denormalised flag of job existence, owned by the same coordinator, written only here; the story pins it with a test (a failure after the job insert rolls back both, and after commit both exist) and with an assertion on the request path (the saved subscription reads back with the column set and a job row exists). If the invariant is later found drifting in practice, revisit by deriving the flag in the repository. **Lock rules (decision 25):** creation takes B-R1 then inserts the job; step recording takes B-J1 only and never B-R1; the BILLING participant (S12) takes B-R1 → B-J1 → B-I1 only inside its own step, so no cycle with creation. **Late and duplicate events:** `TenantPurgeContextCompleted` for an unknown job or a different tenant is logged and acknowledged without recording (the handler never recreates a job).

**Backend use case steps:**
**UC-132 — request:** 1. Validate input (`tenantId`, `reason`, `correlationId`, `actor?`). 2. Inside `txManager.run()`: lock the subscription (B-R1), re-check eligibility, `Subscription.requestPurge(now)`, create the job `REQUESTED`, save both. 3. After commit publish `TenantPurgeRequested` with `event.correlationId` carried from the caller.
**UC-132 — record a step:** 1. `TenantPurgeContextCompletedHandler.handle()` calls only `RecordTenantPurgeStepUseCase`, passing `event.correlationId`. 2. Inside `txManager.run()`: lock the job (B-J1), insert the step (idempotent), move to `IN_PROGRESS` if first. 3. If the insert made the eighth non-PLATFORM step: after commit publish `TenantPurgeRootRequested`. 4. If the step is PLATFORM: set `COMPLETED`, after commit log `tenant_purge_completed`.
**Backend HTTP surface:** none (event-driven; the entry-point stories add the routes).
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none (the table, column and codes are S01/S02; the flag is S16b).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/use-cases/request-tenant-purge.use-case.ts`, `record-tenant-purge-step.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/billing/application/types/` or the use-case file itself: `RequestTenantPurgeInput`/`Result`, `RecordTenantPurgeStepInput`/`Result` (`{ClassName}Input` naming, `architecture-check`)
- (no change to `subscription.aggregate.ts`: `Subscription.requestPurge(now)` is added and tested in S01; this story only calls it)
- `apps/backend/src/contexts/billing/infrastructure/events/tenant-purge-context-completed.handler.ts` (+ spec) (new; literal `{ skipWhenSuspended: false }`; the class name is unique across the codebase)
- `apps/backend/src/contexts/billing/billing.module.ts` (modify — providers)
- `apps/backend/src/test/builders/` the `TenantPurgeJobBuilder` / step builder if S02 did not add them (new or modify; builder date defaults relative to `Date.now()`)
- `docs/LOCK_CATALOG.md` (modify — name the creation × reactivate/payment race tests and the step-recording race test)
- `docs/DOMAIN_MODEL.md`, `docs/DOMAIN_EVENTS.md` (modify only if "planned (M27)" wording is stale after this story)

**Acceptance criteria — product:**
- [ ] A purge request locks the tenant out at once (S03's denial reads the new column) and starts the nine-step erasure; a request for Ikaro's own tenant, a non-eligible tenant or a tenant with a job is refused with the documented typed code.
- [ ] The job shows `REQUESTED`, then `IN_PROGRESS`, then `COMPLETED` when all nine steps are recorded; the completion writes exactly one `tenant_purge_completed` ledger line with per-participant counts and no personal data.
- [ ] The root phase starts only after the eight other steps are recorded, and starts exactly once even when two participants finish at the same moment.
- [ ] DEFERRABLE (stated, not hidden): the "column set iff a job exists" invariant is held by one transaction plus a test and a read-back assertion, not by a database constraint.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Eligibility per reason (age 90/180, exempt, own tenant, existing job); the use case calls `Subscription.requestPurge` (set-once behaviour is S01's test); `RequestTenantPurgeUseCase` is flag-agnostic: `FEATURE_FLAG_TENANT_PURGE` is checked by its callers (S16b, S17), never here
  - [ ] Step recording is idempotent per `(job, participant)`; the eighth non-PLATFORM step is the only one that reports "publish root"; PLATFORM completes the job; counts are summed for the ledger line
  - [ ] The handler calls exactly one use case, rethrows, passes `event.correlationId`; a step for an unknown job is acknowledged and not recorded
- Integration:
  - [ ] **Race (B-R1, B-Q1):** two simultaneous requests for one tenant produce one job; a reactivation racing a request leaves either "reactivated, no job" or "job, reactivation refused" (mutation-check each)
  - [ ] **Race (B-J1):** two participants recording their steps at the same time publish `TenantPurgeRootRequested` once (assert one outbox/bus publish)
  - [ ] A failure after the job insert rolls back the column and the job together (atomicity of the two-aggregate write); a committed request has both
  - [ ] No bus publish inside `txManager.run()` (`transactional-io` passes)
- Tenant isolation:
  - [ ] A step event carrying tenant B's id for tenant A's job is ignored; a request affects only the given tenant's subscription
- E2E: none — covered by integration; the spanning golden path is S24
- [ ] Negative guarantee: `purge_requested_at` is never cleared by any path (aggregate spec, S01), and a `COMPLETED` job never moves back (state-machine spec)
- [ ] Known open item carried (retention of `tenant_purge_jobs` / `tenant_purge_steps` as erasure evidence — owner decision): the rows are kept after `COMPLETED` indefinitely, no job deletes them, and the story states "retention period not decided" in the JSDoc of the repository port and in `docs/DATA_RETENTION_AND_PRIVACY.md`; not guessed
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S14 — PLATFORM root step: data, tenant root and slug, last (UC-132, CAND-04)

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-132 (the root phase), UC-134 A1; `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (PLATFORM row); `docs/ENGINEERING_RULES_BACKEND.md` § Transactions, § Event Handlers; `docs/ENGINEERING_RULES_TESTING.md` § Platform tenant cache — adapter boundary and invalidation timing; `docs/DATABASE_SCHEMA.md` § Schema: `platform`
**Dependencies:** M27-S04 (`TenantPurgeParticipantHandler`, `BatchEraser`), M27-S13 (`TenantPurgeRootRequested` is published by the coordinator)
**Pattern:** Participant kit (S04) + Repository port extension (`ITenantRepository.delete`); cache invalidation stays in `CachingTenantRepository` behind `CachePort`, best-effort after commit.

**Description:**
Platform is the ninth participant and runs only on `TenantPurgeRootRequested` (not on `TenantPurgeRequested`; nothing is deleted in Platform before the other eight finish, decision 12). `PurgeTenantRootUseCase` deletes, in bounded batches through S04's `BatchEraser`, in FK order: `chatbot_messages`, `chatbot_sessions` (client IP), `lead_form_submission_question_refs`, `lead_form_answers`, `lead_form_submissions`, `lead_form_configs`, `hotsite_configs`; then, in one short transaction, the `tenants` row (the slug is free the moment it commits). `chatbot_provider_balance` is global and is kept. `ITenantRepository` has no delete today (`tenant-repository.port.ts`), so a `delete(tenantId)` method is added to the port, the TypeORM adapter and the in-memory twin; `CachingTenantRepository` invalidates its 60 s `findById` entry best-effort after the commit (`findBySlug` is uncached), and other instances may serve the cached tenant for up to 60 s, accepted (decision 23: the access check answers the denied `purging` shape first, never a throw). After commit the use case asks the frontend to revalidate the tenant's hotsite through the existing `RevalidateTenantHotsiteUseCase` (a network call, never inside the transaction), then publishes `TenantPurgeContextCompleted { participant: 'PLATFORM', counts }`. Idempotent: a run on an already-deleted tenant deletes nothing and republishes completion. The handler `TenantPurgeRootRequestedPlatformHandler` is declared `{ skipWhenSuspended: false }`, calls one use case, rethrows, and prefixes thrown errors `[PLATFORM]` (S04). The stale `ActiveStaffGuard` comment ("no hard-delete path exists anywhere in apps/backend/src/contexts/staff/", `apps/bff/src/shared/guards/active-staff.guard.ts:78`, and two spec titles repeating it) is corrected in this story, because the hard-delete path now exists.

**Backend use case steps:**
**UC-132 — root phase:** 1. Delete Platform data children first in batches (counts per table). 2. In one transaction delete the `tenants` row. 3. After commit: invalidate the tenant cache best-effort, revalidate the hotsite, publish `TenantPurgeContextCompleted` (PLATFORM) with `event.correlationId`.
**Backend HTTP surface:** none (event-driven).
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/src/contexts/platform/application/use-cases/purge-tenant-root.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/platform/infrastructure/events/tenant-purge-root-requested-platform.handler.ts` (+ spec) (new)
- `apps/backend/src/contexts/platform/application/ports/tenant-repository.port.ts` (modify — `delete`), `apps/backend/src/contexts/platform/infrastructure/repositories/typeorm-tenant.repository.ts` (+ spec), `apps/backend/src/contexts/platform/infrastructure/repositories/caching-tenant.repository.ts` (+ spec), `apps/backend/src/test/repositories/platform/in-memory-tenant.repository.ts` (modify)
- the Platform repositories' batched `deleteByTenantBatch` methods for the seven child tables (modify the existing repositories/ports: chatbot, lead-form, hotsite-config; paths verified at discovery)
- `apps/backend/src/contexts/platform/platform.module.ts` (modify — providers)
- `apps/bff/src/shared/guards/active-staff.guard.ts`, `active-staff.guard.spec.ts`, `apps/bff/src/features/staff/staff.controller.component.spec.ts` (modify — correct the stale comment and the two spec titles)
- `docs/DOMAIN_MODEL.md` (modify only if the Tenant section still says the root is never deleted)

**Acceptance criteria — product:**
- [ ] After the purge completes the slug is free: `/{slug}` answers 404 and a new tenant can register the slug immediately (accepted impersonation risk, decision 7).
- [ ] A customer or staff session of the erased tenant fails closed (`403 TENANT_SUSPENDED` for a customer session, `401` for a staff session), never a `500`.
- [ ] Platform deletes nothing until `TenantPurgeRootRequested` arrives.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Child-first order; counts per table; the `tenants` row is deleted last; a re-run on a deleted tenant deletes nothing and still publishes completion
  - [ ] The handler ignores `TenantPurgeRequested` for Platform (no PLATFORM handler on it) and prefixes errors `[PLATFORM]`
- Integration:
  - [ ] A tenant with chatbot sessions, lead forms and hotsite config is fully removed; `chatbot_provider_balance` untouched
  - [ ] A batch failure rethrows and leaves the tenant row in place (the job stays `IN_PROGRESS`)
  - [ ] The hotsite revalidation and the tenant cache invalidation run after commit, never inside `txManager.run()` (`transactional-io` passes); a failing revalidation does not fail the step
- Tenant isolation:
  - [ ] Deleting tenant A's Platform data leaves tenant B's chatbot, lead forms, hotsite config and root untouched
- E2E: none — covered by integration; spanning path is S24
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S15 — Failed jobs: Billing DLQ consumer, phase-aware retry, stuck-job signal (UC-149)

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-149; `docs/API_CONTRACTS.md` § Billing — Owner Operator API (`purge/retry`); `docs/discovery/tenant-purge/tenant-purge.md` decisions 16, 17, 24 and CAND-07; `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers; `docs/LOCK_CATALOG.md` B-J1; `docs/OBSERVABILITY_STRATEGY.md` § Where a change belongs
**Dependencies:** M27-S02, M27-S13
**Pattern:** Event handler → one use case (DLQ consumer); Command use case under B-J1 (retry).

**Description:**
**FAILED.** A purge message that exhausts its delivery attempts is routed to the shared DLQ topic by `publishToDlq` (envelope plus `deadLetterReason`, `deliveryAttempt`; `originalEventName` is only a message attribute the `subscribe` handler never sees). Notification's `DeadLetterHandler` only logs. This story adds a Billing DLQ consumer `TenantPurgeDeadLetterHandler`: `subscribe(DEAD_LETTER_CHANNEL_NAME, …, 'tenant-purge-monitor', { skipWhenSuspended: false })`, a unique class name, one use case, `event.correlationId` passed. It acts **only** when the envelope's `eventName` is `TenantPurgeRequested` or `TenantPurgeRootRequested` (decision 16: the filter is the envelope's own `eventName`, which the DLQ copies from the original event) and the job exists for the envelope's `tenantId`. `FailTenantPurgeJobUseCase` locks the job (B-J1), sets `FAILED` and a PII-free `last_error` built from the participant prefix the participant kit adds to every thrown error (`[BOOKING] …`, S04) plus `deadLetterReason`, truncated to a fixed length, and logs `billing_purge_job_failed` (the alert in S23 reads it). Dead letters of other events are ignored and acknowledged (the handler never throws, like `DeadLetterHandler`). **Retry** (`RetryTenantPurgeUseCase`, UC-149): only for a `FAILED` job, any operator; it locks the job (B-J1), moves it back to `IN_PROGRESS` and, after commit, republishes whichever phase is pending: `TenantPurgeRequested` while fewer than eight non-PLATFORM steps are recorded, `TenantPurgeRootRequested` when eight are (decision 17); idempotent participants skip what is complete. A retry on a job that is not `FAILED` is `409 BILLING_CONCURRENT_MODIFICATION` (two operators retrying at once: the lock makes the second a no-op). A job that is `REQUESTED`/`IN_PROGRESS` for longer than a threshold without reaching the DLQ (a lost publish, a stuck participant) is not `FAILED`: it is surfaced by S23's "stuck" alert from `billing_purge_run`'s age gauge and repaired by retry or by S22's re-publish sweep.

**Backend use case steps:**
**UC-149 — fail:** 1. DLQ handler filters on envelope `eventName` and tenant. 2. `FailTenantPurgeJobUseCase`: lock job (B-J1), `FAILED` + `last_error`, log. 
**UC-149 — retry:** 1. `RetryTenantPurgeUseCase`: lock job (B-J1); refuse unless `FAILED`. 2. `IN_PROGRESS`; after commit republish the pending phase. 
**Backend HTTP surface:** extends `apps/backend/src/contexts/billing/infrastructure/controllers/billing-owner-operator.controller.ts` — `POST /billing/operator/accounts/:tenantId/purge/retry` → `202` (`@UseGuards(ManagerRoleGuard, PlatformOwnerGuard)`, `@SuspensionAccess('ANY_AUTHENTICATED')`, like the existing operator routes).
**BFF endpoint spec:** the BFF route is S18's.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/use-cases/fail-tenant-purge-job.use-case.ts`, `retry-tenant-purge.use-case.ts` (+ specs, integration specs) (new)
- `apps/backend/src/contexts/billing/infrastructure/events/tenant-purge-dead-letter.handler.ts` (+ spec) (new)
- `apps/backend/src/contexts/billing/infrastructure/controllers/billing-owner-operator.controller.ts` (+ specs), `apps/backend/http/billing/owner-operator.http` (modify)
- `apps/backend/src/contexts/billing/billing.module.ts` (modify)
- `docs/OBSERVABILITY_STRATEGY.md` (modify only if it still lists the stuck/FAILED signals as planned)

**Acceptance criteria — product:**
- [ ] A purge that cannot finish shows as `FAILED` with the failing participant and a short error in the operator grid; "Tentar novamente" resumes it without redoing completed steps.
- [ ] A retry resumes the correct phase (the root phase when the eight other steps are done).
- [ ] A dead-lettered message of any other event never changes a purge job.

**Acceptance criteria — technical:**
- Unit:
  - [ ] The handler acts only for `TenantPurgeRequested`/`TenantPurgeRootRequested` and an existing job; other dead letters are ignored and acknowledged
  - [ ] `last_error` carries the participant prefix and the reason, truncated, with no PII (a payload containing an e-mail is never copied)
  - [ ] Retry refuses non-`FAILED` jobs; chooses the phase from the recorded step count
- Integration:
  - [ ] **Race (B-J1):** two simultaneous retries republish once; the second is `409 BILLING_CONCURRENT_MODIFICATION`
  - [ ] A `FAILED` job whose root phase failed retries into `TenantPurgeRootRequested`, not `TenantPurgeRequested`
  - [ ] Retry publishes after commit, never inside `txManager.run()`
- Tenant isolation:
  - [ ] A dead letter for tenant A's event never fails tenant B's job; retry is scoped by tenant
  - [ ] The retry route returns `404` to a non-owner staff (`PlatformOwnerGuard`) and `403` to `STAFF`/`CUSTOMER` (guard spec)
- E2E: none — covered by integration
- [ ] Negative guarantee: a `COMPLETED` job is never moved to `FAILED` by a late dead letter (named test)
- [ ] Known open item carried here: only what `last_error` may contain (participant prefix and a truncated reason, no PII, per the unit test above); the retention of the job rows themselves is S13's
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---


## Wave 3 — Entry points (backend and BFF)

### M27-S16 — Operator deactivates a tenant (UC-148, UC-142 emitter) and reactivation re-activates it

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-148, UC-142, UC-134; `docs/API_CONTRACTS.md` § Billing — Owner Operator API (`deactivate`) and § Billing — Provider Webhooks and Internal API (`/internal/tenants/{id}/billing/deactivate`); `docs/DOMAIN_EVENTS.md` `TenantDeactivated`; `docs/BOUNDED_CONTEXTS.md` § Communication Patterns; `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers, § Layering inside `application/`; `docs/discovery/tenant-purge/tenant-purge.md` CAND-02, decisions 3 and 21
**Dependencies:** M27-S01 (audit actions), M27-S02 (event class and audit line for `TenantDeactivated`)
**Pattern:** Port + adapter (Billing → Platform deactivation through a port in `infrastructure/cross-context/`, extending the existing `billing-platform.adapter.ts`); event-driven consumer (UC-142) owned by Billing.

**Description:**
Today `Tenant.deactivate()` has no caller and no event, and `isActive = false` already has effects (tenant-scoped crons skip the tenant through `listActiveTenants`, settings and name edits throw `TenantInactiveError`, Billing skips inactive tenants, UC-113 A11). This story adds the missing emitter and the missing reversal. **Deactivate** (UC-148, a **Billing** route, because the audit row and the UC-142 consumer are Billing's): the operator (dashboard `PlatformOwnerGuard` route or the internal key-guarded CLI route, same use case) names a reason; `OperatorDeactivateTenantUseCase` refuses Ikaro's own tenant (`403 BILLING_PURGE_PROTECTED`), is an idempotent `202` for an already-inactive tenant, calls Platform through the port (`Tenant.deactivate()`, saved, then `TenantDeactivated { reason }` published by Platform with `tenantId` as the envelope field), and writes the `operator_audit` row (`DEACTIVATE_TENANT`, `actor` = the staff UUID on the dashboard or a typed name on the CLI, `payload.reason`). **UC-142 consumer** (`TenantDeactivatedBillingHandler`, Billing, `{ skipWhenSuspended: false }`, one use case): cancels every open charge locally and at the provider (the shared `ProviderChargeCancellationService`, provider calls after commit), clears `cancel_at`, and sets the subscription `SUSPENDED` (`CANCELED`) through `suspendCanceled`, which raises only `SubscriptionSuspended`; the access cache is evicted by `CachingSubscriptionRepository.save()` after commit (not by an event), and Platform's existing `SubscriptionSuspended` hotsite-revalidation handler revalidates the hotsite. An `exempt` tenant is deactivated but Billing is unchanged (UC-142 A1); a provider cancellation failure is retried (the consumer is idempotent) and the grid shows the pending state. **Reactivation (decision 21):** `Tenant.activate()` is added; `SubscriptionReactivatedPlatformHandler` (Platform, `{ skipWhenSuspended: false }`, one use case) activates a tenant whose `isActive` is `false` when `SubscriptionReactivated` arrives and does nothing when it is already active. No marker is needed: the operator action is the only caller of `deactivate()`, so an inactive tenant is by definition operator-deactivated, and an ordinary suspend/unsuspend never touches `isActive`. **Bundling:** UC-148 and the activation handler share no transaction; they are one story because activation is meaningless without the deactivation it reverses and both change the same `Tenant.isActive` method pair; story-discovery may split them at that line (the activation handler is independent of the route).

**Backend use case steps:**
**UC-148 — deactivate:** 1. Refuse own tenant. 2. If already inactive → idempotent `202`. 3. Platform port: `Tenant.deactivate()`, save, publish `TenantDeactivated`. 4. Write `operator_audit` (`DEACTIVATE_TENANT`, reason).
**UC-142 — consumer:** 1. `TenantDeactivatedBillingHandler` → `SuspendDeactivatedTenantUseCase`: under B-R1 cancel open charges locally, clear `cancel_at`, `suspendCanceled` (skip when `exempt`); 2. after commit cancel at the provider.
**Platform — activation:** 1. `SubscriptionReactivatedPlatformHandler` → `ActivateTenantUseCase`: if `isActive === false`, `Tenant.activate()` and save; else no-op.
**Backend HTTP surface:** extends `billing-owner-operator.controller.ts` — `POST /billing/operator/accounts/:tenantId/deactivate { reason }` → `202` (`PlatformOwnerGuard`); extends `internal-billing-operator.controller.ts` — `POST /internal/tenants/:tenantId/billing/deactivate` (key-guarded, `PlatformAdminGuard`, same use case).
**BFF endpoint spec:** the BFF route is S18's.
**New migration / i18n keys / env vars / feature flags:** none (audit action and `BILLING_PURGE_PROTECTED` are S01).

**Files to create/modify:**
- `apps/backend/src/contexts/platform/domain/tenant.aggregate.ts` (+ spec) (modify — `activate()`)
- `apps/backend/src/contexts/platform/domain/events/tenant-deactivated.event.ts` (+ spec) (class created in S02, imported here), `apps/backend/src/contexts/platform/application/use-cases/deactivate-tenant.use-case.ts`, `activate-tenant.use-case.ts` (+ specs, integration specs) (new)
- `apps/backend/src/contexts/platform/infrastructure/events/subscription-reactivated-platform.handler.ts` (+ spec) (new); `platform-audit-log.handler.ts` (modify — `TenantDeactivated` line, if not done in S02)
- `apps/backend/src/contexts/billing/application/use-cases/operator-deactivate-tenant.use-case.ts`, `suspend-deactivated-tenant.use-case.ts` (+ specs, integration specs) (new)
- `apps/backend/src/contexts/billing/application/ports/billing-platform.port.ts`, `apps/backend/src/contexts/billing/infrastructure/cross-context/billing-platform.adapter.ts` (+ spec) (modify — `deactivateTenant`; extend the existing adapter, no new port/adapter pair)
- `apps/backend/src/contexts/billing/infrastructure/events/tenant-deactivated-billing.handler.ts` (+ spec) (new)
- `apps/backend/src/contexts/billing/domain/operator-audit.ts` (modify only if S01 did not add `DEACTIVATE_TENANT`)
- `apps/backend/src/contexts/billing/infrastructure/controllers/billing-owner-operator.controller.ts`, `internal-billing-operator.controller.ts` (+ specs), `apps/backend/http/billing/owner-operator.http`, `operator.http` (modify)
- `apps/backend/src/contexts/billing/billing.module.ts`, `apps/backend/src/contexts/platform/platform.module.ts` (modify)

**Acceptance criteria — product:**
- [ ] An operator can deactivate any tenant except Ikaro's own: its manager is locked out (billing `SUSPENDED` `CANCELED`), open charges are cancelled and the 90/180-day clock starts; a second deactivation changes nothing.
- [ ] An exempt tenant is deactivated but not suspended and is never removed by the system purge.
- [ ] When a deactivated tenant pays and reactivates, it works again (crons, invoicing, settings edits); an ordinary suspension reversal never changes `isActive`.
- [ ] A provider failure while cancelling charges is retried and shows as pending, never as a failed deactivation.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `Tenant.activate()` is idempotent; `deactivate()`/`activate()` pair; own-tenant refusal; already-inactive idempotence
  - [ ] The consumer skips `exempt`, raises only `SubscriptionSuspended`, clears `cancel_at`
  - [ ] The activation handler is a no-op for an active tenant and activates an inactive one
- Integration:
  - [ ] **Race (B-R1):** deactivation × a payment webhook serialise (a payment first leaves a suspended-then-paid state consistent with UC-142's idempotency)
  - [ ] Provider cancellation after commit, never inside `txManager.run()`; a failing provider call retries and leaves the local state saved
  - [ ] Both routes (dashboard, internal) call the same use case and write one audit row each
- Tenant isolation:
  - [ ] Deactivating tenant A never touches tenant B's subscription or charges; `404` for a non-owner staff, `403` for `STAFF`/`CUSTOMER` on the dashboard route
- E2E: none — spanning path is S24
- [ ] Negative guarantees (named tests): an ordinary unsuspend never calls `Tenant.activate()` on an active tenant with side effects; an `exempt` tenant's subscription is unchanged; Ikaro's own tenant is refused on both routes
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S16b — Manager discards a never-paid tenant (UC-141) and the rollout flag

**Agent:** `backend-ts + bff-ts`
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-141, UC-127 A3; `docs/API_CONTRACTS.md` § Billing — Manager API (`discard`, summary `canDiscard`, `purgeAt`); `docs/discovery/tenant-purge/tenant-purge.md` decisions 11, 22, 23, 26 (rollout flag); `docs/BFF_ARCHITECTURE.md` § Module & Controller Naming Conventions; `docs/CODE_STANDARDS.md` (env vars, `.http` files); `docs/ENGINEERING_RULES_SHARED.md` § Adding a new error — checklist
**Dependencies:** M27-S01, M27-S13
**Pattern:** Thin command use case over `RequestTenantPurgeUseCase` (S13); a feature flag read through the existing config port (no new flag system); a single canonical read (`BillingSummary`) whose `canDiscard` is computed in the backend and forwarded.

**Description:**
**Discard** (UC-141, `POST /v1/billing/discard { confirmSlug }` → `202 { purgeJobId }`, any manager of the tenant): allowed only for a tenant that has **never paid**, is not `exempt`, is not suspended by an operator and has no job. A `TRIALING` tenant is **not** made `SUSPENDED` first (decision 23): denial comes from `purge_requested_at` the moment the job is created. The server re-checks the typed slug (`400` on mismatch) and calls `RequestTenantPurgeUseCase` with `SELF_SERVICE_DISCARD`; no confirmation e-mail is sent (decision 22: it would race with the NOTIFICATION step that erases `notification_logs`; the on-screen confirmation and the billing-page "Descartando…" state are the confirmation). Refusals: ever paid, exempt, operator-suspended or flag off → `409 BILLING_DISCARD_NOT_ALLOWED` (new `BillingErrorCode`, locale entries in both `errors.json`; `docs/ERROR_CATALOG.md` already lists it); a job already in flight → `409 BILLING_PURGE_IN_PROGRESS`. **Rollout flag:** a new env var `FEATURE_FLAG_TENANT_PURGE` (default false, validated in `env.validation.ts`, wired as a plain `env_vars` entry in `cloudrun_backend` in both env roots by the infra row "a new plain env var", one PR) gates discard, the operator delete (S17) and `canDiscard`: with the flag off `canDiscard` is `false` and discard/delete answer the refusal above. **`canDiscard` today is the typed literal `false` in three places** (`packages/types/src/billing.dto.ts:132`, BFF `billing.schemas.ts:84` as `z.literal(false)`, and `billing-summary.helper.ts:164`); this story widens the type to `boolean`, the schema to `z.boolean()`, and computes the value in the backend helper (flag on, never paid, not exempt, not operator-suspended, no job). The BFF carries no copy of the rule (a layer never re-implements another layer's decision): it forwards the backend answer. The web hand-off (replace `discardInterim`) is S20; `purgeAt` ("the earliest possible clean-up date") is unchanged.

**Backend use case steps:**
**UC-141 — discard:** 1. Flag check (`TENANT_PURGE_FLAG.isEnabled()`). 2. Load summary state (never paid, exempt, operator suspension, job). 3. Slug check against the tenant's slug. 4. `RequestTenantPurgeUseCase` (`SELF_SERVICE_DISCARD`). 5. Return `202 { purgeJobId }`.
**Backend HTTP surface:** extends `apps/backend/src/contexts/billing/infrastructure/controllers/billing.controller.ts` — `POST /billing/discard { confirmSlug }` → `202` (`@NoFeatureGate()`, `@SuspensionAccess(MANAGER_BILLING)`, manager role).
**BFF endpoint spec:** extends `apps/bff/src/features/billing/billing.controller.ts` — `POST /v1/billing/discard` (`@Roles('MANAGER')`, JWT-gated, **not** under `/public/`); body `{ confirmSlug: string }` (Zod in `billing.schemas.ts`), response `202 { purgeJobId: string }`; errors forwarded as the backend's Problem Details.
**New migration / i18n keys / env vars / feature flags:** env var and flag `FEATURE_FLAG_TENANT_PURGE` (schema entry + `env_vars` in both `infra/terraform/envs/*/main.tf`, `env-contract` passes); `BILLING_DISCARD_NOT_ALLOWED` (`@ikaro/types` + both `errors.json`; the exhaustiveness spec passes).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/use-cases/discard-trial.use-case.ts` (+ spec, integration spec) (new)
- `apps/backend/src/contexts/billing/application/helpers/billing-summary.helper.ts` (+ spec) (modify — compute `canDiscard`)
- `apps/backend/src/config/env.validation.ts` (+ `env.validation.spec.ts`) (modify — the flag), `infra/terraform/envs/staging/main.tf`, `infra/terraform/envs/prod/main.tf` (modify — `env_vars`; same PR, plain env var row)
- `apps/backend/src/contexts/billing/infrastructure/config/tenant-purge-flag.provider.ts` (+ spec) (new — the flag helper: a `TENANT_PURGE_FLAG` provider exposing `isEnabled()` over the existing config port, in the style of `billing-config.providers.ts`; S17 and S22 inject it, nobody else reads the env var), `apps/backend/src/contexts/billing/billing.module.ts` (modify — register it)
- `packages/types/src/billing.dto.ts`, `packages/types/src/error-codes.ts` (modify — `canDiscard: boolean`, a shared `BillingDiscardResponse { purgeJobId: string }` used by the BFF schema and S20, `BILLING_DISCARD_NOT_ALLOWED`), `packages/i18n/locales/pt-BR/errors.json`, `packages/i18n/locales/en/errors.json` (modify)
- `apps/backend/src/contexts/billing/infrastructure/controllers/billing.controller.ts` (+ specs), `apps/backend/http/billing/billing.http` (modify)
- `apps/backend/src/contexts/billing/infrastructure/http/billing-error.mapper.ts` (+ spec), the domain error file under `domain/errors/` (modify/new)
- `apps/bff/src/features/billing/billing.controller.ts`, `billing.schemas.ts`, `billing.types.ts`, `billing.mapper.ts` (+ specs), `apps/bff/http/billing/billing.http`, `apps/bff/src/test/builders/billing-summary.builder.ts` (modify)
- `docs/USE_CASES.md`, `docs/API_CONTRACTS.md` (modify only where the "planned (M27)" notes become built)

**Acceptance criteria — product:**
- [ ] A manager of a never-paid tenant can discard it by typing the tenant slug; the tenant is locked out immediately and erased in the background; no e-mail is sent.
- [ ] A tenant that ever paid, an exempt tenant, an operator-suspended tenant and any tenant while the flag is off cannot discard (`BILLING_DISCARD_NOT_ALLOWED`); a tenant already being erased gets `BILLING_PURGE_IN_PROGRESS`.
- [ ] `canDiscard` is `true` only when the action would be accepted.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Discard eligibility matrix; slug mismatch `400`; flag off refuses; no fake suspension of a `TRIALING` tenant
  - [ ] `canDiscard` computed true/false per case; BFF schema accepts `boolean` and the mapper forwards the backend value
- Integration:
  - [ ] **Race (B-R1):** a discard racing a first payment: if the payment lands first the discard is refused (`ever paid`); if the discard wins the payment is recorded and the purge continues (decision 8)
  - [ ] A discard on a `TRIALING` tenant leaves the status `TRIALING` and the access answer denied by the new column
- Tenant isolation:
  - [ ] A manager can only discard the tenant in their own JWT; `STAFF`/`CUSTOMER` → `403`
- E2E: none — the page E2E is S20
- [ ] Negative guarantees (named tests): an exempt or ever-paid tenant is never discardable; the BFF holds no eligibility rule (controller spec asserts it forwards)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S17 — Operator deletes a tenant (UC-147) and re-purges after a restore (UC-150)

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-147, UC-150, UC-132; `docs/API_CONTRACTS.md` § Billing — Owner Operator API (`delete`) and the internal `delete`/`repurge` routes; `docs/discovery/tenant-purge/tenant-purge.md` CAND-01, decisions 2, 19, 30; `docs/RUNBOOKS.md` § Billing "Purge" (restore paragraph); `docs/ENGINEERING_RULES_BACKEND.md` § Transactions
**Dependencies:** M27-S01, M27-S13, M27-S16b (the `TENANT_PURGE_FLAG` provider, `isEnabled()`)
**Pattern:** Thin command use cases over the coordinator's `RequestTenantPurgeUseCase` (S13): each adds only its own precondition policy and the audit row; no second mechanism.

**Description:**
**Delete** (UC-147, `OperatorDeleteTenantUseCase`): allowed only on a `SUSPENDED` (any reason) **or** `exempt` tenant, never Ikaro's own, with the typed slug confirmation checked on the server (`400` on mismatch; the slug is read from Platform through the existing cross-context adapter, no new port) and a reason of 1–500 characters (the page warns not to enter customers' personal data). It maps refusals: own tenant `403 BILLING_PURGE_PROTECTED`; an active non-exempt tenant `409 BILLING_PURGE_NOT_ALLOWED` (suspend first); a job in flight `409 BILLING_PURGE_IN_PROGRESS`; flag off (`FEATURE_FLAG_TENANT_PURGE`) `409 BILLING_PURGE_NOT_ALLOWED`; a concurrent change `409 BILLING_CONCURRENT_MODIFICATION`. It calls `RequestTenantPurgeUseCase` with reason `OPERATOR_REQUEST` and writes `operator_audit` (`DELETE_TENANT`, `actor` = staff UUID on the dashboard / typed name on the CLI, `payload.reason` — the one audit row whose payload survives the BILLING step, decision 25 of the data map). The audit row is written in the same transaction as the job creation: the use case passes an `onCreated` callback (or the audit repository is called inside the coordinator's transaction through a typed `PurgeRequestAudit` argument) so a request never exists without its audit row. Response `202 { purgeJobId, status: 'REQUESTED' }`. **Re-purge** (UC-150, CLI only, internal key-guarded route): creates a **new** job with reason `OPERATOR_REQUEST` for a tenant whose earlier job is `COMPLETED` (the restored tenant looks active), bypassing the suspension and age preconditions, still refusing Ikaro's own tenant, writing `operator_audit` (`DELETE_TENANT`, typed name, reason "repurge after restore"). The repository's "latest job" lookup orders by `requested_at` because a tenant can now have several job rows; `RequestTenantPurgeUseCase` treats `COMPLETED` as "no in-flight job" only for `repurge`. **Bundling:** the two use cases share the coordinator call and the audit action but no transaction beyond it; they are one story because `repurge` is the same request with the preconditions relaxed and the same audit action. After the flag is off or a purge is in flight the dashboard "Excluir" action is not offered (S19).

**Backend use case steps:**
**UC-147 — operator delete:** 1. Flag check. 2. Load the account state (suspended / exempt / own tenant / job). 3. Server-side slug and reason validation. 4. `RequestTenantPurgeUseCase` (`OPERATOR_REQUEST`) with the audit row in the same transaction. 5. Return `202`.
**UC-150 — repurge:** 1. Own-tenant refusal. 2. Require an earlier `COMPLETED` job (otherwise `409 BILLING_PURGE_NOT_ALLOWED`). 3. `RequestTenantPurgeUseCase` with the relaxed policy and the audit row. 4. Return `202`.
**Backend HTTP surface:** extends `billing-owner-operator.controller.ts` — `POST /billing/operator/accounts/:tenantId/delete { reason, confirmSlug }` → `202` (`ManagerRoleGuard`, `PlatformOwnerGuard`, `@SuspensionAccess('ANY_AUTHENTICATED')`); extends `internal-billing-operator.controller.ts` — `POST /internal/tenants/:tenantId/billing/delete` and `POST /internal/tenants/:tenantId/billing/repurge` (key-guarded `PlatformAdminGuard`).
**BFF endpoint spec:** the BFF route is S18's.
**New migration / i18n keys / env vars / feature flags:** none (codes S01; flag S16b).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/use-cases/operator-delete-tenant.use-case.ts`, `repurge-tenant.use-case.ts` (+ specs, integration specs) (new)
- `apps/backend/src/contexts/billing/application/use-cases/request-tenant-purge.use-case.ts` (+ specs) (modify — the audit argument and the `repurge` policy; S13 owns the file, this story extends it)
- `apps/backend/src/contexts/billing/application/ports/tenant-purge-job-repository.port.ts` and its TypeORM/in-memory implementations (modify — "latest job by `requested_at`" lookup)
- `apps/backend/src/contexts/billing/infrastructure/controllers/billing-owner-operator.controller.ts`, `internal-billing-operator.controller.ts` (+ specs), `apps/backend/http/billing/owner-operator.http`, `operator.http` (modify)
- `apps/backend/src/contexts/billing/infrastructure/http/billing-error.mapper.ts` (+ spec) (modify only if a branch is missing)

**Acceptance criteria — product:**
- [ ] An operator can delete a suspended or exempt tenant after typing its slug and a reason; the tenant is locked out immediately and an audit entry names the operator and the reason.
- [ ] An active paying tenant, Ikaro's own tenant and a tenant with a job are refused with the documented codes; the staging exempt demo tenants cannot be deleted by a mistaken click without the slug confirmation.
- [ ] After a database restore an operator can re-run the purge for a tenant the ledger shows as erased.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Precondition matrix: suspended any reason, exempt, active non-exempt, own tenant, job in flight, flag off; slug mismatch `400`; reason length 1–500
  - [ ] `repurge` requires an earlier `COMPLETED` job; refuses own tenant; relaxed policy applies only to it
- Integration:
  - [ ] **Race (B-R1, B-Q1):** an operator delete racing a manager discard or the daily job yields one job and one `BILLING_PURGE_IN_PROGRESS`
  - [ ] The audit row and the job are written in one transaction (a failure rolls back both)
  - [ ] "Latest job" lookup with two rows for one tenant returns the newest
- Tenant isolation:
  - [ ] Deleting tenant A cannot reach tenant B's subscription; `404` for a non-owner staff, `403` for `STAFF`/`CUSTOMER`
- E2E: none — spanning path is S24
- [ ] Negative guarantee: the `repurge` route never works on an active tenant that has never had a `COMPLETED` job (named test)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S18 — BFF operator routes, the `purgeJob` list field, internal routes and CLI parity (UC-147, 148, 149, 150)

**Agent:** `backend-ts + bff-ts`
**Complexity:** M
**Docs to load:** `docs/API_CONTRACTS.md` § Billing — Owner Operator API and § Billing — Provider Webhooks and Internal API; `docs/BFF_ARCHITECTURE.md` § Module & Controller Naming Conventions and § Web → BFF Transport Layer; `docs/ENGINEERING_RULES_BACKEND.md` § Backend read use cases for cross-context access; `docs/RUNBOOKS.md` § Billing; `docs/CODE_STANDARDS.md`; `journeys/platform/accounts.md`; `journeys/platform/prototypes/accounts/dev-notes.md` (M27 section)
**Dependencies:** M27-S15 (retry), M27-S16 (deactivate), M27-S17 (delete, repurge)
**Pattern:** Plain composition — BFF controller methods forwarding to the backend (no policy); the BFF operator list has no mapper today (`billing-operator.controller.ts` returns `BackendOperatorAccountsSchema.parse(raw)`), so the read side is a Zod schema extension plus the shared DTO, not a new mapper (the backend already computes the counts, a BFF mapper "from job + steps" would duplicate that decision); one canonical read endpoint extended (no second endpoint for the purge progress).

**Description:**
This story exposes the operator actions of S15/S16/S17 through the BFF and finishes the read side. **Read:** the existing accounts list read (`GET /billing/operator/accounts`, `ListOperatorAccountsUseCase`) gains, per row, `purgeJob { id, status, reason, requestedAt, completedParticipants, totalParticipants, steps: { participant, completedAt }[], failedParticipant?, lastError?, providerIncomplete }` (null when no job; the latest job by `requested_at`; `completedParticipants` counts recorded steps and `steps` names which are done so the page can draw the nine steps with PLATFORM last; `providerIncomplete` is true when the PROVIDER step carries `metadata.warning = 'OPEN_CHARGES_NOT_CANCELLED'`), added to the same endpoint (CLAUDE.md §8: one canonical read, no second endpoint for progress), plus the account row's own flags the web needs to hide/show actions (`deactivated`, `deactivationPending` = deactivated and the subscription not yet `SUSPENDED` because the provider cancellation is still being retried, `canDelete`, `canDeactivate`). **A purged tenant leaves the list (decided 2026-12-14):** `ListOperatorAccountsUseCase` excludes subscriptions whose latest job is `COMPLETED` (named test); the purge page therefore treats "the row is gone after I saw it in progress" as completed, and shows the completion state from that. Reads of steps are served by the job's own repository (Billing owns both, no cross-context join). **BFF routes** (extends `billing-operator.controller.ts`, JWT-gated, `@Roles('MANAGER')` only: the BFF carries no owner check, that is the backend `PlatformOwnerGuard`, whose `404` for a non-owner the BFF forwards; never under `/public/`): `POST /v1/billing/operator/accounts/:tenantId/deactivate { reason }` → `202`; `.../delete { reason, confirmSlug }` → `202 { purgeJobId }`; `.../purge/retry` → `202`. The BFF validates shape only (Zod in `billing-operator.schemas.ts`) and forwards `X-Actor-ID`; it carries no eligibility rule. **Internal key-guarded routes** were added by S16/S17; this story adds `scripts/billing-operator.sh` verbs `delete <tenant> --confirm-slug <slug> --reason <text>`, `deactivate <tenant> --reason <text>` and `repurge <tenant> --reason <text>` (today it supports only `suspend|unsuspend|grace|exempt|list`). The CLI `list` is unchanged: it reads `GET /internal/billing/tenants`, which this story does not extend; the purge state is read from the dashboard list. The CLI actor is a typed name (`--operator "<your name>"`, the existing flag, `scripts/billing-operator.sh`), never the dashboard UUID.

**Backend use case steps:** extends `ListOperatorAccountsUseCase` (read-only; the purge-job lookup is a batched read by the page's tenant ids, no N+1; tenant-scoped).
**Backend HTTP surface:** reuses `GET /billing/operator/accounts` (extended response) and the routes of S15, S16, S17; no new backend route.
**BFF endpoint spec:** `POST /v1/billing/operator/accounts/:tenantId/deactivate` (`{ reason: string(1..500) }` → `202`), `POST .../delete` (`{ reason, confirmSlug }` → `202 { purgeJobId }`), `POST .../purge/retry` (no body → `202`), `GET /v1/billing/operator/accounts` (response gains `purgeJob`, `deactivated`, action flags). Errors: the backend's Problem Details forwarded (`BILLING_PURGE_*`, `BILLING_CONCURRENT_MODIFICATION`, `400` slug mismatch).
**New migration / i18n keys / env vars / feature flags:** none (error translations are S01; UI copy is S19).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/use-cases/list-operator-accounts.use-case.ts` (+ spec, integration spec) (modify — `purgeJob` batched read); `apps/backend/src/contexts/billing/application/ports/tenant-purge-job-repository.port.ts` and implementations (modify — `findLatestByTenantIds`)
- `packages/types/src/billing.dto.ts` (modify — `BillingOperatorAccountDto.purgeJob` incl. `steps`, `deactivationPending` and the other flags; run the `ikaro-types-drift` check)
- `apps/bff/src/features/billing/billing-operator.controller.ts`, `billing-operator.schemas.ts` (+ specs, `billing-operator.controller.component.spec.ts`), `apps/bff/http/billing/operator.http` (modify; no mapper and no `billing.types.ts` change unless a new `billing-operator.mapper.ts` is justified at discovery)
- `apps/backend/http/billing/owner-operator.http`, `operator.http` (modify — if S15/S16/S17 did not add them)
- `scripts/billing-operator.sh` (modify), `docs/RUNBOOKS.md` § Billing (modify — the shell offboarding bullet and the verbs)
- `apps/web/features/billing/api/operator.ts`, `operator.server.ts` (+ specs) are S19's

**Acceptance criteria — product:**
- [ ] The operator accounts list shows, per tenant, whether a purge is requested, running (`n/9`), failed (which participant, short error) or provider-incomplete; a completed purge's row is gone.
- [ ] The operator can deactivate, delete and retry from the dashboard routes and from the shell with the same results and audit rows.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Backend use case: `purgeJob` fields (status, counts, `steps`, `failedParticipant`, `providerIncomplete`) from job + steps; null when no job; the latest of several jobs; `deactivationPending` flag; a subscription whose latest job is `COMPLETED` is excluded from the list (named test)
  - [ ] BFF schema-parse test: `BackendOperatorAccountsSchema` accepts the extended shape and rejects a malformed `purgeJob`
  - [ ] BFF schemas reject a reason over 500 characters and a missing `confirmSlug`; the controller forwards without eligibility logic
- Integration:
  - [ ] The list read issues a bounded number of queries for a full page (no N+1), asserted with the query count
  - [ ] Backend routes return `404` to a non-owner staff and `403` to `STAFF`/`CUSTOMER` (guard specs on the backend); the BFF controller spec asserts `@Roles('MANAGER')` and that the backend's `404` is forwarded unchanged
- Tenant isolation:
  - [ ] The list never exposes another tenant's job fields to a non-operator; the operator read is cross-tenant by design and covered by the owner guard spec
- E2E: none — the page E2E is S19/S24
- [ ] `billing-operator.sh` verbs smoke-tested against the fake provider/local stack (recorded in the story as the real-environment check)
- [ ] `ikaro-types-drift` passes (no duplicate interface in `apps/web`)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---


## Wave 4 — Frontend

### M27-S19 — Operator screens: row actions, deactivate, delete, purge progress and retry

**Agent:** `frontend-ts`
**Complexity:** L
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model and § A form's error or success message lives in the action pane; `docs/BFF_ARCHITECTURE.md` § Web → BFF Transport Layer; `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `journeys/platform/accounts.md`; `journeys/platform/prototypes/accounts/dev-notes.md`
**Dependencies:** M27-S18
**Pattern:** Existing page + action-pane pattern (`PlatformAccountsPage`, `AccountRow`, `AccountActionPage`); React Query hooks over `bffClient`; polling hook for job progress; plain Tailwind + shadcn (no `--ba-*`).

**Description:**
The dashboard operator surface gains the M27 actions, following the built sibling screens `01`–`07`. **List** (`PlatformAccountsPage` / `AccountRow`): new row actions "Desativar" and "Excluir" (hidden for Ikaro's own tenant, which shows "Sem ações"; "Excluir" offered only for a suspended or exempt tenant and only while the flag is on; a pending-deactivation row and a row with a job show disabled actions), and a job-status cell: "Excluindo… n/9", "Falhou em <participante>" with "Tentar novamente", a provider-incomplete badge. **Pages** (routes under `app/dashboard/platform/accounts/[tenantId]/`): `deactivate` (reason, submit → `202`, pending state "Desativando…"), `delete` (lists what is erased and kept, states the slug is released and that backups and storage trash persist up to 7 days; typed slug and reason with client validation and the server re-check; an exempt-tenant variant; refusals `BILLING_PURGE_*` shown in the action pane), and `purge` (progress of the nine steps drawn from `purgeJob.steps` with the root phase shown last, "Plataforma — etapa final", polling the list read while a job is in flight, retry on `FAILED`; because a purged tenant's row leaves the list (S18), the page treats "the row is gone after I saw it in progress" as completed and shows the completion state). Components rely on `useTenant()` for the signed-in tenant id (own-tenant detection) and `FeedbackMessage` for every message; specs mock `useTenant`. Screens follow `journeys/platform/prototypes/accounts/` (`01e`, `08`–`08e`, `09`–`09i`, `10`–`10e`); the prototype is the visual reference, the code wins where they differ. **Known open items carried here (story-discovery decides, never assumed):** (a) the active row in `01e` omits "Isentar", which the shipped row offers; (b) the new prototype screens use a reduced shell (sidebar and bottom-nav) instead of the shipped one; (c) `01e` is drawn as a member-row layout while the built page uses the `.acc-cols` grid with filter chips and pagination; the page keeps the built grid, chips and pagination and the prototype is redrawn at discovery. **Localization:** every visible string comes from `useTranslations()` with keys in **both** `pt-BR` and `en` (`packages/i18n/locales/*/web.json`); error codes use the existing error-translation path (S01's entries).

**Prototype references:** `journeys/platform/prototypes/accounts/` — `01e-accounts-list-purge.html`, `08-deactivate.html` … `08e`, `09-delete.html` … `09i`, `10-purge-job-in-progress.html` … `10e`, and `dev-notes.md` (M27 section: props, state machine, file map).
**Backend HTTP surface:** none (consumes S18's BFF routes).
**BFF endpoint spec:** none new (consumes `GET /v1/billing/operator/accounts`, `POST .../deactivate|delete|purge/retry`).
**New migration / i18n keys / env vars / feature flags:** i18n keys in `packages/i18n/locales/pt-BR/web.json` and `en/web.json` under the existing operator namespace `dashboard.platform.accounts.*` (`platformAccounts` exists only as the nav key `dashboard.nav.platformAccounts`): actions, pages, statuses, step names; English key names; no env vars (the flag is read server-side through the list read's action flags).

**Files to create/modify:**
- `apps/web/features/billing/model/account-actions.ts` (+ `.spec.ts`) (modify — `AccountRowAction` gains `deactivate` and `delete`; `accountActionsOf(facts, ownTenantId)` is the single function that decides row actions so the list and the action pages can never disagree; own-tenant detection comes from `useTenant()`, the only source of the tenant id in hooks)
- `apps/web/features/billing/test/operator-test-data.ts` (modify — fixtures gain `purgeJob`, `deactivationPending` and the action flags); `useOperatorFormatters.ts` (modify only if a new formatter is needed)
- `apps/web/features/billing/components/operator/accounts/PlatformAccountsPage.tsx`, `AccountRow.tsx`, `AccountActionPage.tsx` (+ `.spec.tsx`) (modify)
- `apps/web/features/billing/components/operator/accounts/PurgeJobPanel.tsx`, `PurgeStepList.tsx`, `DeleteTenantForm.tsx`, `DeactivateTenantForm.tsx` (+ `.spec.tsx` each, same commit) (new; names confirmed against the prototype `dev-notes.md` props at discovery)
- `apps/web/app/dashboard/platform/accounts/[tenantId]/deactivate/page.tsx`, `delete/page.tsx`, `purge/page.tsx` (new; thin pages)
- `apps/web/features/billing/api/operator.ts`, `operator.server.ts` (+ specs) (modify — the three actions, the extended list type from `@ikaro/types`)
- `apps/web/features/billing/hooks/useDeactivateTenant.ts`, `useDeleteTenant.ts`, `useRetryPurge.ts`, `usePurgeJobProgress.ts` (+ specs) (new); `useOperatorAccounts.ts` (modify)
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (modify)
- `apps/web/e2e/platform-owner.spec.ts` (modify — the new row actions for the owner) and `apps/web/e2e/helpers/billing/account-ui.ts` (modify — helpers, not spec bodies)
- `journeys/platform/prototypes/accounts/dev-notes.md`, `journeys/platform/accounts.md` (modify — the resolved open items)

**Acceptance criteria — product:**
- [ ] The operator sees Desativar/Excluir per row with the right availability, can deactivate, delete (typed slug, reason) and watch progress `n/9` until the row disappears; a failed job shows the participant and a working retry.
- [ ] Ikaro's own tenant shows no actions; an exempt tenant can be deleted only through the typed-slug page.
- [ ] Every visible string exists in pt-BR and en; the screens match the prototype states (loading, validation, submitting, error, success).
- [ ] DEFERRABLE (stated): the three open items above are decided at story-discovery, not by default.

**Acceptance criteria — technical:**
- Unit (Vitest):
  - [ ] `AccountRow` per state: own tenant, active, suspended, exempt, pending deactivation, job `REQUESTED/IN_PROGRESS/FAILED`, provider-incomplete
  - [ ] Delete form: slug mismatch blocks submit, reason ≤ 500, submitting disables, server refusal shown in the action pane (`FeedbackMessage`, no hand-written `role="alert"`)
  - [ ] Progress hook polls only while a job is in flight and stops on `COMPLETED`/`FAILED`; axe has no violations on the three pages
- E2E:
  - [ ] Playwright (owner): deactivate a throwaway tenant and see the pending state; delete an exempt/suspended throwaway tenant by typing its slug and see progress (full path in S24; this spec covers the screens)
- [ ] Negative guarantee: Excluir is never offered for the own tenant or an active non-exempt tenant (component spec)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S20 — Manager discard page: "Descartar este teste" replaces the interim message (UC-141, UC-127 A3)

**Agent:** `frontend-ts`
**Complexity:** M
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, § A form's error or success message lives in the action pane; `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `journeys/manager/billing.md`; `journeys/manager/prototypes/billing/dev-notes.md` (discard section)
**Dependencies:** M27-S16b
**Pattern:** The existing cancel-page pattern (`app/dashboard/billing/cancel/page.tsx` + `CancelSubscriptionPage`): a separate action page opened from the billing page, a mutation hook, the action pane for feedback.

**Description:**
Replace the interim "contact Ikaro" line (`discardInterim` in `BillingSummaryNotices.tsx` and the `billing-view-model.ts` flag that feeds it) with a real "Descartar este teste" button, shown when the summary's `canDiscard` is `true`, linking to a new `app/dashboard/billing/discard/page.tsx` (`DiscardTrialPage`, name confirmed at discovery). The page reuses `BillingActionPane` (`apps/web/features/billing/components/BillingActionPane.tsx`) and `FeedbackMessage` as `CancelSubscriptionPage` does, and reads the tenant slug for the typed-slug check from `useTenant().tenantSlug` (specs mock `useTenant`). The page states what happens (asynchronous, in steps over a few minutes), what is erased, what is kept (the provider's customer record under fiscal duty, the audit entry; backups and storage trash up to 7 days), that no e-mail is sent and that the slug is freed; the manager types the tenant slug; submit calls `POST /v1/billing/discard`. After the `202` the page shows the "Descartando…" state **from the response itself**: the tenant is denied right after the request, so the billing page can no longer load (the access guard answers the denial); the page therefore never polls the billing summary and ends on a static closing message with a sign-out link. Refusals render in the action pane: `BILLING_DISCARD_NOT_ALLOWED` (a neutral heading that covers ever-paid, exempt, operator-suspended and flag-off), `BILLING_PURGE_IN_PROGRESS`, `400` slug mismatch (also blocked on the client). UC-127 A3's "contact Ikaro" message is replaced by a pointer to this action. **Prototype gaps from the discovery are now drawn** in `journeys/manager/prototypes/billing/` (`10`, `10b` submitting, `10c` slug mismatch, `10d` not allowed, `10e` error, `10f` "Descartando…"); the prototype's file map names `DiscardTrialPage` as a proposal and the code wins. Copy is localized in both locales.

**Prototype references:** `journeys/manager/prototypes/billing/10-discard-trial-confirm.html`, `10b-discard-submitting.html`, `10c-discard-slug-mismatch.html`, `10d-discard-not-allowed.html`, `10e-discard-error.html`, `10f-discarding.html`, `dev-notes.md`.
**Backend HTTP surface:** none (consumes S16b).
**BFF endpoint spec:** none new (consumes `POST /v1/billing/discard`).
**New migration / i18n keys / env vars / feature flags:** i18n keys in both `web.json` files under `dashboard.billing.discard.*` (the sibling is `dashboard.billing.cancel`); the existing `dashboard.billing.summary.discardInterim` key (line 3677 in both `web.json` files) is removed from both locales in the same change, together with `discardInterim` in `billing-view-model.ts` (type at line 96, `discardInterimOf` at line 228, assignment at line 255) and its spec assertions.

**Files to create/modify:**
- `apps/web/app/dashboard/billing/discard/page.tsx` (new; thin)
- `apps/web/features/billing/components/DiscardTrialPage.tsx` (+ `.spec.tsx`) (new)
- `apps/web/features/billing/components/BillingSummaryNotices.tsx` (+ spec) (modify — replace `discardInterim`), `apps/web/features/billing/model/billing-view-model.ts` (+ spec) (modify)
- `apps/web/features/billing/hooks/useDiscardTrial.ts` (+ spec) (new), `apps/web/features/billing/api/billing.ts` (+ spec) (modify — `discardTrial`)
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (modify)
- `apps/web/e2e/billing-cancel-reactivate.spec.ts` or a new `apps/web/e2e/billing-discard.spec.ts` (new), `apps/web/e2e/helpers/billing/billing-page.ts` (modify — helper)
- `journeys/manager/prototypes/billing/dev-notes.md`, `journeys/manager/billing.md` (modify — drop the "interim/deferred" notes)

**Acceptance criteria — product:**
- [ ] A manager of a never-paid trial sees "Descartar este teste", confirms by typing the slug and ends on the "Descartando…" message; the billing page is no longer reachable afterwards.
- [ ] A tenant that cannot discard sees no button (and, if reached directly, the refusal in the action pane).
- [ ] The page never promises an e-mail and states the 7-day residuals.
- [ ] All copy in pt-BR and en; the old interim message is gone.

**Acceptance criteria — technical:**
- Unit (Vitest):
  - [ ] `DiscardTrialPage`: slug mismatch blocks submit; submitting state; each refusal in the action pane; the `202` ends on the closing state without polling
  - [ ] Notices render the button only when `canDiscard` is `true`; the interim line is removed
- E2E:
  - [ ] Playwright: a fresh never-paid tenant discards by typing its slug and lands on the closing message (using the throwaway-tenant helper; the erasure itself is verified in S24)
- [ ] Negative guarantee: no polling of the billing summary after the `202` (hook spec)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---


## Wave 5 — Hardening, warnings, operations and go-live

### M27-S21 — Late-event hardening: handlers that run for a denied tenant must not recreate erased data

**Agent:** `backend-ts`
**Complexity:** L
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge.md` CAND-03 A3/A4, decision 24 and open item 3; `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers, § Backend read use cases for cross-context access; `docs/BOUNDED_CONTEXTS.md` § Communication Patterns; `docs/ENGINEERING_RULES_TESTING.md` § Notification spec setup and § InMemory doubles; `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement
**Dependencies:** M27-S03 (the shared `TenantAccess.purging` answer), M27-S14 (the root deletion that makes "tenant exists" meaningful)
**Pattern:** One shared guard (`assertTenantNotPurging`-style helper in `src/shared/`) invoked at the start of each affected use case; no per-handler reinvention. Read through the existing `TenantAccessPort` (`TENANT_ACCESS_PORT`, `apps/backend/src/shared/ports/tenant-access.port.ts`), never a new cross-context adapter.

**Description:**
Events are delivered at least once, with retries and backlog, so an event published before a purge can arrive after a participant has finished. Handlers declared `skipWhenSuspended: true` are skipped by the gated bus for a denied tenant (S03 makes a purging tenant denied). The risk is the handlers declared `{ skipWhenSuspended: false }` that **write tenant data**: they run for suspended tenants on purpose and would run for a purging one. This story fixes each with the shared guard: when the tenant access answer says `purging`, or (for provisioning) the tenant no longer exists, the use case acknowledges and writes nothing (it logs `late_event_skipped_purge` with `tenant_id`, `purge_job_id` unavailable, event name; no PII). **Enumeration (verified against the code at story-discovery; open item 3):** loyalty `BookingCompletedHandler` → `CompleteBookingLoyaltyEffectsUseCase` (earn and redemption settlement write `loyalty_entries/balances/redemptions`); booking `StaffDeactivatedHandler` → `CascadeStaffDeactivationUseCase` (writes future-commitment exceptions); the four `TenantProvisioned` consumers (booking `CreateTenantLocationResourceUseCase`, staff `CreateInitialManagerUseCase`, billing `CreateTrialSubscriptionUseCase`, notification `SeedDefaultTemplatesUseCase`); notification `StaffInvitedHandler` and `TenantUnavailableNoticeHandler` (write `notification_logs` and send e-mail); the nine Billing e-mail handlers (`billing-reminder`, `charge-paid`, `plan-changed`, `charge-issued`, `subscription-suspended`, `price-change-announced`, `subscription-past-due`, `subscription-reactivated`, `subscription-cancelled` notification handlers: each writes a `notification_logs` row and sends an e-mail; a `ChargePaid` landing during a purge must record the payment in Billing (S13 decision 8) but must **not** write a NOTIFICATION row after that step); booking `SubscriptionSuspendedTenantUnavailableHandler` → `RaiseTenantUnavailableNoticesUseCase` (writes outbox commands). Audit-log handlers write only `shared.inbox` and a log line and are out of scope. Platform's three hotsite-revalidation handlers write no tenant data and are out of scope. **System-wide crons outside the tenant runner** (`ExpirePointsJob` and the retention purges, which iterate across tenants without `TenantJobRunner` and so never see the denial) are reviewed one by one: each either skips a purging tenant through the same guard or is shown not to write for a tenant with no remaining rows; the result is recorded in the story. A tenant that does not yet have its provisioning data (first-time `TenantProvisioned`) is unaffected: the guard blocks only `purging` or a missing tenant.

**Backend use case steps:** per affected use case: 1. Read the tenant access (`purging`) / tenant existence through the port. 2. If purging or missing → log `late_event_skipped_purge` and return (the handler still acknowledges). 3. Otherwise run unchanged.
**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/src/shared/application/guards/` the shared guard helper + spec (new; location confirmed against `src/shared/` conventions)
- the use cases listed above, each (+ spec) (modify): `apps/backend/src/contexts/loyalty/application/use-cases/complete-booking-loyalty-effects/complete-booking-loyalty-effects.use-case.ts`, `contexts/booking/application/use-cases/cascade-staff-deactivation.use-case.ts`, `create-tenant-location-resource.use-case.ts`, `raise-tenant-unavailable-notices.use-case.ts`, `contexts/staff/application/use-cases/create-initial-manager.use-case.ts`, `contexts/billing/application/use-cases/create-trial-subscription.use-case.ts`, `contexts/notification/application/use-cases/seed-default-templates/seed-default-templates.use-case.ts`, plus (one subfolder per use case, exact names verified at discovery) the staff-invited, tenant-unavailable-notice and the nine `send-*-notification` Billing e-mail use cases, which share `base-billing-notification.use-case.ts` (a guard there may cover the nine at once)
- `apps/backend/src/contexts/loyalty/application/jobs/expire-points.job.ts` and the other cross-tenant jobs found at the review (modify); the tenant-runner lives at `apps/backend/src/shared/application/jobs/tenant-job-runner.ts`
- one integration spec per context under the existing `*.integration.spec.ts` naming (new)
- `docs/discovery/tenant-purge/tenant-purge.md` § 8. Open items (named owner), item 3 (modify — mark resolved with the final list), `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers (modify — one line pointing at the guard, only if the shared guard becomes a documented rule)

**Acceptance criteria — product:**
- [ ] After a tenant's purge has been requested, no late event recreates its loyalty entries, staff, resources, subscription, templates or notification rows.
- [ ] A payment that lands during a purge is still recorded (fiscal), but produces no new notification row or e-mail for the erased tenant.
- [ ] Provisioning a brand-new tenant and ordinary suspended-tenant e-mails behave exactly as today.

**Acceptance criteria — technical:**
- Unit:
  - [ ] For **each** listed use case: a purging tenant → nothing written, one skip log; a normal tenant → unchanged behaviour (named per use case)
- Integration:
  - [ ] Per context: after the participant's step has run, redelivering the late event leaves the tenant's tables empty (loyalty, booking, staff, billing, notification)
  - [ ] `ChargePaid` during a purge: the charge is recorded, no `notification_logs` row, no e-mail
  - [ ] A late `TenantProvisioned` for a deleted tenant creates nothing in any of the four contexts
- Tenant isolation:
  - [ ] A purging tenant A does not suppress tenant B's late events
- E2E: none — covered by integration; spanning path is S24
- [ ] Negative guarantee (named): an ordinary `SUSPENDED` tenant's `skipWhenSuspended: false` handlers still run (the guard keys on `purging`, not on suspension)
- [ ] The `skipWhenSuspended` literal is unchanged on every handler (`event-handler-suspension-declaration` passes)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S22 — Daily purge sweep: eligible tenants, 30/7-day warnings, re-publish of stuck requests (UC-132)

**Agent:** `backend-ts`
**Complexity:** L
**Docs to load:** `docs/USE_CASES.md` UC-132 (steps 1–3, A1–A5); `docs/DOMAIN_EVENTS.md` `TenantPurgeWarning`; `docs/BOUNDED_CONTEXTS.md` § Communication Patterns; `docs/ENGINEERING_RULES_BACKEND.md` § Adding a new notification type, § Event Handlers, § Transactions; `docs/ENGINEERING_RULES_TESTING.md` § Standalone index for a cross-tenant system job; `docs/DATABASE_SCHEMA.md` § Schema: `billing` (subscriptions indexes)
**Dependencies:** M27-S13, M27-S16b (the flag read), M27-S03 (`purge_requested_at` exclusion)
**Pattern:** System job over the shared tenant-runner-free cross-tenant selection, like `SweepSubscriptionStatusesJob` (keyset paged by id, **one transaction per subscription**), delegating each tenant to a use case; Billing publisher + Notification handler (the Billing-event → Notification mapping pattern of M26-S11/S12).

**Description:**
`RunTenantPurgeSweepJob` (the body of the daily `cron-billing-tenant-purge`; the trigger wiring and scheduler are S23) does three things per run, only when `FEATURE_FLAG_TENANT_PURGE` is on (flag off → logs `billing_tenant_purge_run { skipped: 'FLAG_OFF' }` and returns). **(1) Select** eligible subscriptions by keyset (paged by `id`, bounded page size): `status = 'SUSPENDED'` for ≥ 90 days when never paid or ≥ 180 days when ever paid (any suspension reason), `exempt = false`, `purge_requested_at IS NULL`, not Ikaro's own tenant; exempt and already-requested tenants are excluded by the query itself so skipped rows cannot starve the rest (decision on the hot path). One transaction per subscription: `RequestTenantPurgeUseCase` (S13) with reason `SUSPENSION_AGE` re-checks under B-R1 (a reactivation that won clears the clock and the tenant is skipped), so the job holds no cross-row lock. **Standalone index check:** the cross-tenant filter `(status, suspended_at)` has no `tenant_id`; `IDX_billing_subscriptions_suspended_at` exists today for `ListSuspendedTenantIds`; the story verifies with `EXPLAIN` on the real predicate (including `purge_requested_at IS NULL`) and adds a partial standalone index in an expand-only migration only if the plan cannot use the existing one. **(2) Warn:** a tenant suspended ≥ 30 days before its purge date and with `purge_warning_30_sent_at` null gets `TenantPurgeWarning { subscriptionId, daysBefore: 30, purgeAt, recipientEmail? }` and the column set; at ≥ 7 days the same with `purge_warning_7_sent_at`; a tenant that crosses both thresholds in one run (a late first deploy) gets the 7-day warning only (CAND-10 A2); reactivation clears both marks (the clearing is added to `Subscription` reactivation where the marks live, if not already cleared). **(3) Repair:** a job `REQUESTED` for longer than 15 minutes (a lost `TenantPurgeRequested` publish after commit) is re-published (bounded count per run, idempotent: participants skip what is complete). **Notification:** `TenantPurgeWarningHandler` (Notification, one use case, `{ skipWhenSuspended: false }`, unique class name) sends the existing `TENANT_PURGE_WARNING` template (`tenant-purge-warning`; its mapping row and both locale entries already exist; the template variable is `purgeDate`, derived from the event's `purgeAt`; recipients: the billing e-mail, else the managers) — the e-mail states the erasure date and that paying reactivates, with **no export mention**. The Notification handler and use case, and the Billing publisher, are the missing pieces (`docs/BOUNDED_CONTEXTS.md`: "its template ships in S11, its handler is M27's").

**Backend use case steps:**
**UC-132 — sweep:** 1. Flag check. 2. Keyset page of eligible subscriptions; per subscription (own transaction) `RequestTenantPurgeUseCase(SUSPENSION_AGE)`. 3. Per subscription due a warning: publish `TenantPurgeWarning` after setting the dedupe column (in its own transaction, publish after commit). 4. Re-publish stale `REQUESTED` jobs.
**UC-132 — warning e-mail:** 1. `TenantPurgeWarningHandler` → `SendTenantPurgeWarningUseCase`: resolve recipients, render the template (both locales), write `notification_logs`, send.
**Backend HTTP surface:** none in this story (the cron controller route and trigger are S23).
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** a standalone partial index migration **only if** the `EXPLAIN` check shows the need (expand-only, next timestamp after S01's); no i18n keys (the template entries exist); uses `FEATURE_FLAG_TENANT_PURGE` (S16b).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/jobs/run-tenant-purge-sweep.job.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/billing/application/ports/subscription-repository.port.ts`, its TypeORM adapter and in-memory twin (+ specs) (modify — `findPurgeEligible(afterId, limit, now)`, `findPurgeWarningDue(...)`)
- `apps/backend/src/contexts/billing/domain/subscription.aggregate.ts` (+ spec) (modify — `markPurgeWarned(days)`; mark clearing on reactivation)
- `apps/backend/src/contexts/notification/infrastructure/events/tenant-purge-warning.handler.ts` (+ spec, integration spec), `apps/backend/src/contexts/notification/application/use-cases/send-tenant-purge-warning.use-case.ts` (+ specs) (new)
- `apps/backend/src/contexts/notification/domain/billing-notification-template-key.mapping.ts` (+ spec) (modify only if a field is missing; the row exists)
- `apps/backend/src/contexts/billing/infrastructure/migrations/<next>-AddSubscriptionsPurgeSweepIndex.ts` (new, only if needed), `docs/DATABASE_SCHEMA.md` and `apps/backend/src/test/integration-global-setup.ts` (modify with it)
- the billing and notification modules (modify — providers)

**Acceptance criteria — product:**
- [ ] A tenant suspended for 90 days (never paid) or 180 days (ever paid) is purged by the daily run; an exempt tenant, Ikaro's own tenant and a tenant that reactivated in time are never purged by it.
- [ ] The manager receives one warning 30 days and one 7 days before the erasure date, naming the date and saying that paying reactivates; no export is mentioned; a tenant crossing both thresholds at once gets only the 7-day warning.
- [ ] With the flag off nothing is purged and nothing is warned.
- [ ] A purge request whose message was lost is repaired within a day.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Selection excludes exempt, own, already-requested and not-yet-due tenants; boundary at exactly 90/180 days
  - [ ] Warning dedupe columns; reactivation clears the marks; both-thresholds-at-once sends the 7-day only
  - [ ] Handler: recipients (billing e-mail else managers), `purgeDate` variable, both locales render, no "export" text
- Integration:
  - [ ] **Race (B-R1):** a reactivation racing the sweep: the reactivated tenant is skipped; the sweep never purges a tenant that paid in between
  - [ ] Keyset paging covers more than one page; a failing tenant does not stop the others (one transaction each); no publish inside `txManager.run()`
  - [ ] `EXPLAIN` of the selection uses an index (recorded in the story; new index only if required)
  - [ ] Stale `REQUESTED` job re-published; a recent one is not
- Tenant isolation:
  - [ ] Warning and purge for tenant A never touch tenant B; `notification_logs` rows carry the right tenant
- E2E: none — covered by integration; spanning path is S24
- [ ] Negative guarantees (named): an `exempt` tenant is never selected; a tenant with `purge_requested_at` set is never selected twice
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S23 — `cron-billing-tenant-purge`: trigger, scheduler (paused), alerts, runbooks (infra)

**Agent:** `devops + backend-ts`
**Complexity:** L
**Docs to load:** `infra/terraform/README.md` § New-resource PR-sequencing playbook (row "A new Pub/Sub topic … cron trigger" and row "A new plain env var"), § IAM binding review discipline, § Gotchas; `infra/terraform/foundation/README.md`; `docs/ENGINEERING_RULES_INFRA.md` § Cloud Run CPU throttling; `docs/OBSERVABILITY_STRATEGY.md` § Where a change belongs; `docs/RUNBOOKS.md` § Billing; `docs/GITHUB_WORKFLOWS_GUIDELINES.md`; `docs/discovery/tenant-purge/tenant-purge.md` decisions 14, 15, 18, 24 and CAND-09
**Dependencies:** M27-S15 (the alert signals), M27-S22 (the job it triggers)
**Pattern:** The existing billing cron shape: a trigger handler (`registerTrigger`) + a cron controller route + a catalog line + a `google_cloud_scheduler_job` in `modules/scheduler`'s `locals.jobs`, created **paused** through the same `paused_job_keys` mechanism M26 uses; monitoring in `billing_alerts.tf`.

**Description:**
The daily job and its alerts do not exist yet (`pubsub-catalog.json` has the six `cron-billing-*` entries, no purge entry; staging has no paused-job wiring at all, only prod does). **App half:** `TenantPurgeTrigger` handler (`registerTrigger` for `cron-billing-tenant-purge`, like `reminders-trigger.handler.ts`), the cron route `POST /cron/billing-tenant-purge` in `cron-billing.controller.ts` calling S22's `RunTenantPurgeSweepJob`, the name added to `cron-trigger-names.constants.ts`, `pubsub-catalog.json` regenerated (`pnpm --filter @ikaro/infra-scripts run pubsub-catalog`). **Infra half:** the scheduler job `ikaro-cron-billing-tenant-purge` in `modules/scheduler` `locals.jobs` (mandatory in the same PR: `variables.tf` rejects a catalog `cron-*` topic with no job); created **paused in staging and production** (decision 14: the cron stays disabled until every participant ships): prod adds the key to `local.paused_billing_scheduler_jobs`; **staging gets new wiring** (`paused_job_keys` on the scheduler module and `billing_paused_scheduler_jobs` on the monitoring module in `envs/staging/main.tf`, which today pass neither); monitoring in `billing_alerts.tf`: a "did not run" alert on `billing_tenant_purge_run` (disabled while the job is paused; the daily alert window is capped at 25 h, a job that never reports must violate), a **stuck job** alert (a job `REQUESTED`/`IN_PROGRESS` older than a threshold, from an age gauge the sweep or S15 logs), a **`FAILED` job** alert (`billing_purge_job_failed`, S15), a **provider-incomplete** alert (`billing_purge_provider_incomplete`, S11) and a `billing_payment_during_purge` alert (decision 8: the operator returns the money by hand), dashboard tiles, runbook links. **Foundation:** the scheduler-publisher grant now derives from the pubsub catalog, so no Foundation code change and no second PR is needed (verified against the code at the 2026-12-14 audit). After merge, the post-merge **Foundation apply** (dispatch `foundation-deploy.yml` with `apply=true` from `main`, review both plans, approve `staging-foundation` then `production-foundation`) provisions the new topic's grants. **Runbooks** (`docs/RUNBOOKS.md` § Billing): "Purge" (nine steps, the stuck/failed alerts, retry), "Provider incomplete" (cancel the open charges by hand in the provider dashboard), "Payment during a purge" (return the money by hand; Ikaro performs no refunds), "Restore, then re-purge" (the ledger line and `billing-operator.sh repurge`), the staging exempt-tenant guard, the LGPD data-subject erasure response time (**open item: a product/legal number the owner supplies**, M17-S51). Production stays paused (activation is deferred).

**Backend HTTP surface:** extends `cron-billing.controller.ts` — `POST /cron/billing-tenant-purge` (the existing cron guard, like the other six routes).
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none new (the flag is S16b's; `registerTrigger` name constant and catalog line only).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/infrastructure/events/tenant-purge-trigger.handler.ts` (+ spec), `cron-trigger-names.constants.ts` (modify), `apps/backend/src/contexts/billing/infrastructure/controllers/cron-billing.controller.ts` (+ `cron-billing.controller.spec.ts`), `apps/backend/http/billing/cron.http` (modify), `apps/backend/src/contexts/billing/billing.module.ts` (modify)
- `infra/terraform/pubsub-catalog.json` (regenerated), `infra/terraform/modules/scheduler/main.tf` (+ `tests/`) (modify — the job), `infra/terraform/modules/scheduler/variables.tf` (modify — `cron_topic_ids` description and the validation's hard-coded "all 14" list and message become 15 with `cron-billing-tenant-purge`), `infra/terraform/envs/prod/main.tf` (modify — pause list), `infra/terraform/envs/staging/main.tf` (modify — new pause wiring)
- `infra/terraform/modules/monitoring/billing_alerts.tf`, `variables.tf` (+ `tests/`) (modify — the five alerts, tiles; the "did not run" alert is an entry in `local.billing_job_alerts` (line 47), which the `for_each` resource at line 713 turns into a policy, enabled unless the job is in `billing_paused_scheduler_jobs`)
- `infra/terraform/README.md` (modify — the cron-count row that still says 80 or the old list, so it matches the catalog)
- `docs/RUNBOOKS.md`, `docs/OBSERVABILITY_STRATEGY.md` (modify)

**Acceptance criteria — product:**
- [ ] The daily purge job exists in staging and production and is paused until activation; nothing is purged or warned while it is paused.
- [ ] The operator is paged for a purge job stuck, `FAILED`, provider-incomplete, a payment landing during a purge, or a day with no purge run (only when the job is enabled), with a runbook link on each alert.
- [ ] The runbooks tell an operator what to do for each, including returning a payment by hand and re-purging after a restore.
- [ ] `docs/RUNBOOKS.md` carries the LGPD data-subject erasure response-time placeholder (owner supplies the number, M17-S51).

**Acceptance criteria — technical:**
- Unit:
  - [ ] The trigger handler registers `cron-billing-tenant-purge` and calls one use case; the controller route is guarded like its siblings (spec)
- Integration:
  - [ ] The cron route runs `RunTenantPurgeSweepJob` end to end against the in-memory/real test DB with the flag on and does nothing with it off
- [ ] `terraform test` for `modules/scheduler` and `modules/monitoring` pass (the job is `paused` per the env list; alerts are disabled while paused)
- [ ] `terraform plan` for staging and prod shows only the new job, alerts and (staging) wiring; no unrelated drift
- [ ] Checkov / Tfsec clean
- [ ] `pubsub-catalog.json` regenerated and in sync; `env-contract` and `no-infra-app-mix` pass (`infra-app-mix-ok` label on PR1)
- [ ] `tsc --noEmit` clean, lint clean

**IAM / permissions:**

| Principal | Role | Resource |
|---|---|---|
| Cloud Scheduler publisher SA | `roles/pubsub.publisher` | topic `ikaro-cron-billing-tenant-purge` (Foundation grant; the topic does not exist until PR1 applies, so this binding **cannot** be in PR1) |
| Backend push subscriber / DLQ grants | per `pubsub-catalog.json` | derived by Foundation from the catalog on `main` (no code) |

**Live-verification check (the Foundation grant derives from the catalog, so the check is on the grant after the apply, not on a code PR):** (a) after PR1 applies, `gcloud scheduler jobs describe ikaro-cron-billing-tenant-purge --location=<region> --project=<project>` shows `state: PAUSED` in staging and in prod; (b) after the Foundation apply, `gcloud pubsub topics get-iam-policy projects/<project>/topics/ikaro-cron-billing-tenant-purge` lists the publisher binding in **both** projects (an empty `{"etag": …}` means it was never applied); (c) with the job paused, `gcloud monitoring policies list` shows the "did not run" policy disabled and the four other alert policies enabled; (d) a manual one-off trigger in staging (`gcloud scheduler jobs run` after a temporary resume, or a direct publish) with the flag **off** returns `200` and logs `billing_tenant_purge_run { skipped: 'FLAG_OFF' }`, then re-pause. Pass = every item above matches; an un-runnable item is a stuck condition, not something the merge review is expected to catch.
**PR sequence:** row "A new Pub/Sub topic (… cron trigger) + its app code": **1 PR + 1 manual Foundation apply** (no Foundation PR: the grants derive from the catalog).
- PR1 (`envs/*` + app, **`infra-app-mix-ok`** label created with the PR: `gh pr create --label infra-app-mix-ok`): trigger handler, cron route, name constant, regenerated `pubsub-catalog.json`, the `locals.jobs` entry, pause wiring (prod list, new staging wiring), monitoring alerts, runbooks.
- Manual step after PR1 merge: dispatch `foundation-deploy.yml` with `apply=true` from `main`, review the staging and prod plans, approve `staging-foundation` then `production-foundation`; verify with the IAM-policy read above. A merged Foundation PR applies nothing; skipping this step breaks nothing in CI and leaves the topic without grants.
**Notes for other owners:** the LGPD data-subject erasure response time is the owner's decision (M17-S51), recorded in `docs/RUNBOOKS.md` as a placeholder until supplied.

---

---

### M27-S24 — Spanning golden path: operator delete to erased tenant (UC-147, UC-132)

**Agent:** `fullstack-ts`
**Complexity:** L
**Docs to load:** `docs/TESTING_STRATEGY.md` § Mandatory Patterns, § Running Playwright locally; `docs/ENGINEERING_RULES_TESTING.md` § An integration test seeding fixtures under fixed/hardcoded tenant UUIDs, § An E2E test that computes "today", § Node's default V8 heap limit; `docs/USE_CASES.md` UC-132, UC-141, UC-147, UC-149; `journeys/platform/accounts.md`; `journeys/manager/billing.md`; `/tmp` tmpfs note (clear the Jest/node compile cache before local E2E)
**Dependencies:** M27-S05, M27-S06, M27-S07, M27-S08, M27-S09, M27-S10, M27-S11, M27-S12, M27-S13, M27-S14, M27-S15, M27-S19, M27-S20, M27-S21, M27-S22, M27-S23
**Pattern:** Playwright E2E per `docs/TESTING_STRATEGY.md` plus one backend integration test that drives the nine participants end to end with the real event bus adapter in-process; reusable flows live in `apps/web/e2e/helpers/billing/**`.

**Description:**
The milestone's per-story test plans are airtight and the seams between them are not. This story owns the **spanning scenarios** and nothing else. **Golden path A (operator delete):** an operator signs in on Ikaro's own tenant, suspends a throwaway tenant seeded with real rows in every context (bookings with attendees, customers, staff, loyalty entries and a redemption, notification logs, a chatbot session, a lead form, hotsite config, storage objects under `tenants/<id>/` and `tmp/<id>/`, a billing account with a trial registration); opens the delete page, types the slug and a reason; observes the grid row go `REQUESTED → "Excluindo… n/9"` with the root phase last; the tenant's manager session is denied immediately (the `purging` denial) and a logged-in customer session of that tenant gets `403 TENANT_SUSPENDED` after completion, never a `500` and never a throw (the public `/{slug}` page answers 404); when the job is `COMPLETED` the row disappears from the grid, `/{slug}` answers 404, the slug can be registered by a new tenant, **every table in the data map is empty for the tenant** (a schema-driven assertion that lists the data map's tables, so a new table without a participant fails the test), the kept rows exist (`subscriptions` marked, `charges`, `tenant_purge_jobs/steps`, `operator_audit` with the `DELETE_TENANT` reason), the storage prefixes are empty, and exactly one `tenant_purge_completed` ledger line was logged. **Golden path B (manager discard):** a fresh never-paid tenant discards by typing its slug; the "Descartando…" message comes from the `202` response; the billing page is no longer reachable; the same end state as A (reason `SELF_SERVICE_DISCARD`, trial eligibility freed: the same tax id can start a new trial). **Golden path C (system purge):** a suspended tenant aged past the threshold is picked up by the sweep (the clock helper advances time), warned at 30/7 days, purged. **Failure and retry path:** a participant forced to fail (a test double that throws for BOOKING) leaves the job `FAILED` after the dead-letter threshold with the participant named, retry completes it, and the root phase starts only after all eight. **Observation side confirmed:** the grid progress (`purgeJob` field, S18), the manager's closing message (from the `202`), and the logged-in customer's `403 TENANT_SUSPENDED` (and the public `/{slug}` 404) each have an asserting step; no step assumes a view that no story builds. **Tenant isolation:** a second throwaway tenant with the same kinds of rows is untouched, including a customer who has a row at both tenants (invariant 5: only the erased tenant's `customers` row is removed). **Honouring the traps:** fixtures use unique generated tenant UUIDs with symmetric complete setup/teardown (no corrupted shared Postgres state); "today" is computed through the app's tenant timezone helper, not the runner clock; a purged tenant is never the shared `autospa-premium` tenant (the reset-from-seed note applies to the other specs).

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none (the E2E stack sets `FEATURE_FLAG_TENANT_PURGE=true` through the local e2e env, not a committed secret).

**Files to create/modify:**
- `apps/web/e2e/tenant-purge-operator-delete.spec.ts`, `tenant-purge-manager-discard.spec.ts`, `tenant-purge-system-sweep.spec.ts`, `tenant-purge-failure-retry.spec.ts` (new; test cases only)
- `apps/web/e2e/helpers/billing/purge-seed.ts`, `purge-assertions.ts` (new; seeding of the throwaway tenant across contexts and the schema-driven emptiness check), `apps/web/e2e/helpers/billing/index.ts` (modify — exports), `apps/web/e2e/helpers/billing/tenant-seed.ts` (modify — reuse)
- `apps/backend/src/contexts/billing/application/use-cases/tenant-purge.end-to-end.integration.spec.ts` (new — the nine participants against the real adapters in-process), `apps/backend/src/test/integration-global-setup.ts` (modify — registration)
- `docs/TESTING_STRATEGY.md` (modify — one line under the Billing E2E list)

**Acceptance criteria — product:**
- [ ] Deleting a throwaway tenant erases all of its data in every context and storage, keeps exactly the documented fiscal/audit rows, frees the slug and locks the tenant out from the first second.
- [ ] A customer who has accounts at two tenants keeps the other one.
- [ ] A failed participant is visible, retryable and does not leave a half-erased tenant reachable.

**Acceptance criteria — technical:**
- Integration:
  - [ ] The nine-participant end-to-end test over the real adapters: every table of `tenant-purge_DATA_MAP.md` is empty, kept rows exist, counts match the ledger line
  - [ ] Failure of one participant → `FAILED` → retry → `COMPLETED`; the root phase runs once
- Tenant isolation:
  - [ ] A second tenant's rows in every table survive; a customer at both tenants keeps the other tenant's `customers` row
- E2E (Playwright, local per `docs/TESTING_STRATEGY.md`; story worktree only, `pnpm infra:e2e` then `pnpm infra:e2e:down`):
  - [ ] Operator delete A (grid progress, `purging` denial, customer `403 TENANT_SUSPENDED`, row gone, `/{slug}` 404, slug reusable)
  - [ ] Manager discard B (closing message from the `202`, billing page unreachable, trial eligibility freed)
  - [ ] System sweep C (clock advance, 30/7 warnings, purge)
  - [ ] Failure and retry path
- [ ] No spec relies on a shared tenant's state (symmetric setup/teardown asserted by the helper spec)
- [ ] Coverage ≥80% on changed code (helpers)
- [ ] `tsc --noEmit` clean, lint clean

---

---

### M27-S25 — Staging enablement: flag, cron and live verification (infra) — prod stays deferred

**Agent:** `devops`
**Complexity:** M
**Docs to load:** `infra/terraform/README.md` § New-resource PR-sequencing playbook (row "A new plain env var" — the value change, not a new var), § IAM binding review discipline; `docs/RUNBOOKS.md` § Billing "Purge", "Restore, then re-purge"; `docs/RELEASE_LIFECYCLE_OPERATIONS.md`; `docs/discovery/tenant-purge/tenant-purge.md` decisions 14, 15, 26 and the owner's 2026-12-13 prod-deferral note; `docs/DATA_RETENTION_AND_PRIVACY.md` § Planned: automated tenant erasure (Billing, M27, slice G)
**Dependencies:** M27-S23, M27-S24
**Pattern:** Plain composition — flip two switches in the staging env root and verify them live; no code.

**Description:**
Everything before this story ships with the flag off and the cron paused. This story turns the purge on **in staging only**, as the live proof the whole chain works against real infrastructure (real Pub/Sub, real Cloud Run, real storage buckets, the real DLQ). `FEATURE_FLAG_TENANT_PURGE` becomes `true` in `envs/staging/main.tf` `env_vars`, and `ikaro-cron-billing-tenant-purge` is removed from the paused list S23 adds for staging and the monitoring "did not run" alert becomes enabled for it. Production is **not** touched: it keeps the flag off and the job paused (the owner deferred prod activation 2026-12-13; M26-S39 is the launch gate that a later story reopens), and the story records that explicitly. After the apply, the verification runs a real purge in staging against a throwaway tenant created by the existing provisioning flow and records the results in the story: nine steps complete, the ledger line, the buckets empty, the slug released, the alerts quiet. A failed or un-runnable check is a stuck condition; the staging exempt demo tenants (`elviodentista`, `smassagem`) are **never** the target (RUNBOOKS guard).

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** the staging value of `FEATURE_FLAG_TENANT_PURGE` (the variable exists since S16b); nothing else.

**Files to create/modify:**
- `infra/terraform/envs/staging/main.tf` (modify — flag value, paused list)
- `docs/RUNBOOKS.md` (modify — the staging verification record and the "prod stays paused" note), `plan/M27-TENANT-PURGE.md` (modify — the live-verification evidence, at mark-done)

**Acceptance criteria — product:**
- [ ] In staging an operator can delete a throwaway tenant and watch it erase completely; the daily job runs and warns/purges per the rules.
- [ ] Production behaviour is unchanged (flag off, job paused); the operator CLI `repurge` and the runbook "Restore, then re-purge" are exercised once in staging.

**Acceptance criteria — technical:**
- [ ] Checkov / Tfsec clean; `terraform plan` for staging shows only the flag value and the un-paused job/alert; prod plan shows no change

**IAM / permissions:** none (no new principals or roles).
**Live-verification check:** (a) `gcloud run services describe <backend> --project=ikaro-staging` shows `FEATURE_FLAG_TENANT_PURGE=true`; prod shows `false` or unset; (b) `gcloud scheduler jobs describe ikaro-cron-billing-tenant-purge … --project=ikaro-staging` is `ENABLED`, prod `PAUSED`; (c) create a throwaway tenant, suspend and delete it from the dashboard (or `billing-operator.sh delete`), and confirm in staging: job `COMPLETED` with nine recorded steps, one `tenant_purge_completed` log line with counts, `gcloud storage ls gs://<private>/tenants/<id>/ gs://<public>/tenants/<id>/ gs://<private>/tmp/<id>/` empty, the slug registrable again, the DLQ subscription empty, no purge alert fired; (d) force a failure once (a participant stopped by a staging-only mechanism agreed at discovery), confirm `FAILED` + alert + retry completes it; (e) `billing-operator.sh repurge <id> --operator "<name>" --reason <text>` is accepted on the erased tenant (its earlier job is `COMPLETED`; the restored-tenant case) and refused (`409 BILLING_PURGE_NOT_ALLOWED`) on an active tenant that has no earlier `COMPLETED` job. Pass = every line matches; any un-runnable line is a stuck condition.
**PR sequence:** row "A new plain env var" (value change only): **1 PR** — PR1 (`envs/staging/main.tf` + `docs/RUNBOOKS.md`; no `apps/**` change, so no `infra-app-mix-ok`). **No Foundation change and no secrets.** The live check runs after PR1 applies and before the merge review is presented as ready (`/pr-land` live-verification gate).
**Notes for other owners:** production activation (flag, unpause, Foundation sync, the M26-S39 launch gate) is a later story; the owner's "no prod yet" and the unwired `BFF_AUTH_MODE` prod gap remain open and are not this story's.
