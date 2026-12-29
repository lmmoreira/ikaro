# M27 — Tenant Purge and Discard — Implementation Details (IA)

29 stories shipped 2026-12-14 → 2026-12-29 (PRs #927–#1008); S03c (write fence), S13b (restore evidence), S16 (operator deactivate) dropped ❌. Why: `docs/discovery/tenant-purge/tenant-purge.md`; per-table deletion rules: `tenant-purge_DATA_MAP.md`; locks: `docs/LOCK_CATALOG.md` (B-R1, B-J1, B-Q1, P-K1); ops: `docs/RUNBOOKS.md` § Purge; this file is the map.

## Flow

`sweep (daily) | operator delete` → `TenantPurgeRequesterService` (B-R1: job `REQUESTED` + `purge_requested_at` + outbox; operator: `DELETE_TENANT` audit) → `TenantPurgeRequested` → 8 participants → `TenantPurgeContextCompleted` ×8 → recorder (B-J1) → `TenantPurgeRootRequested` → PLATFORM → 9th completion → `COMPLETED`.
Manager discard is **only a suspension** (`SELF_DISCARD`); the sweep requests the purge 24 h later.

## Artifacts

### Shared kit (`apps/backend/src/`)

| Area | Artifacts |
|---|---|
| `shared/purge/` | `tenant-purge-work.service.ts` (admit → claim → work → finalize), `.transitions.ts`, `.session.ts`, `tenant-purge-participant.handler.ts` (base), `batch-eraser.ts`, `tenant-purge-completion.publisher.ts`, `tenant-purge-error-classifier.ts`, `purge-participants.ts`, `purge-reason.ts`, `tenant-purge-kit.constants.ts`, `events/` |
| `shared/infrastructure/purge/` | `tenant-purge-kit.module.ts`, `typeorm-tenant-purge-work.repository.ts`, `tenant-purge-work.entity.ts`, `delete-tenant-rows-batch.ts` (`deleteTenantRowsBatch`, `deleteReturningBatch`) |
| `shared/ports/` | `tenant-purge-work-repository`, `tenant-purge-dispatch-validator`, `tenant-purge-failure-recorder`, `sleeper`; `IStorageService.deletePrefix(prefix, bucket, maxObjects) → {listed, deleted}` |
| `shared/infrastructure/event-bus/gated-event-bus.ts` | `skipWhenPurging` subscribe option, `TenantAccessUnavailableError` |
| `packages/types` | `purge-participants.ts` (`PURGE_PARTICIPANTS`, subpath `protocol/purge-participants`), `billing-suspension.ts` (suspension reasons) |

### Participants

Each: `<ctx>-purge.module.ts` (imported by `AppModule`, **not** the context module) + `infrastructure/events/tenant-purge-<x>.handler.ts` + `purge-<x>-tenant-data.use-case.ts`; SQL ones add an eraser port, `TypeOrm…`/`InMemory…` adapters and a table list in `domain/`.

| Participant | Where / table list | Notes |
|---|---|---|
| BOOKING | `booking/domain/booking-purge-tables.ts` (23 tables, FK order) | |
| CUSTOMER | `customer-purge-tables.ts` | `FindOrCreateCustomerUseCase` refuses a purging tenant |
| STAFF | `staff-purge-tables.ts` | Google link is update-only (`linkGoogleAccount`), never `save()` |
| LOYALTY | `loyalty-purge-tables.ts` | `balance_expiry_log` via join; `expiry_sweep_state` kept; late FK conflict re-walks (≤3) |
| NOTIFICATION | `notification-purge-tables.ts` | `tenant_id IS NULL` templates survive |
| BILLING | `billing-purge-tables.ts`, `typeorm-billing-tenant-eraser.repository.ts` | deletes `signup_registrations`; anonymises `billing_accounts`, `operator_audit`, `charges` links |
| PROVIDER | `purge-provider-tenant-data.use-case.ts`, `purge-provider-charge-settler.service.ts`, `domain/purge-provider-checkpoint.ts` | cancels open charges; keeps customer, paid payments, NFS-e |
| STORAGE | `platform/…/purge-tenant-storage.use-case.ts`, `platform/domain/tenant-storage-prefixes.ts` | `tenants/<id>/` (both buckets), `tmp/<id>/` (private) |
| PLATFORM (root) | `platform/…/purge-tenant-root.use-case.ts`, `tenant-purge-root-requested-platform.handler.ts` | chatbot, lead form, hotsite, then `tenants`; slug kept in checkpoint until `revalidateOrThrow(slug)` |

### Coordinator and entry points (`contexts/billing/`)

| Area | Artifacts |
|---|---|
| Domain | `tenant-purge-job.aggregate.ts` (+ `.types`, `tenant-purge-step`), `purge-admission.ts` (rule per reason), `purge-failure.ts`, `errors/purge.errors.ts`; `Subscription.requestPurge/markPurgeWarned/discard/purgeAt/canDiscard` |
| Use cases | `record-tenant-purge-step`, `record-tenant-purge-failure`, `retry-tenant-purge`, `operator-delete-tenant`, `discard-trial`, `sweep-tenant-purge`, `list-purging-tenant-ids`, `evict-tenant-access-cache` |
| Service / job | `tenant-purge-requester.service.ts`, `run-tenant-purge-sweep.job.ts` |
| Adapters | `typeorm-tenant-purge-job.repository.ts`, `typeorm-charge.purge-filter.ts`, `billing-tenant-purge-dispatch-validator.ts`, `billing-tenant-purge-failure-recorder.ts` |
| Handlers | `tenant-purge-context-completed.handler.ts`, `tenant-purge-trigger.handler.ts` |

### HTTP

| Route | Use |
|---|---|
| `POST /cron/billing-tenant-purge` | sweep by hand (`apps/backend/http/billing/cron.http`) |
| `POST /billing/discard` (backend + BFF) | UC-141; `200 {purgeAt}` |
| `POST /billing/operator/accounts/:tenantId/{delete,purge/retry}` (backend + BFF) | dashboard |
| `POST /internal/tenants/:tenantId/billing/{delete,purge/retry}` | CLI: `scripts/billing-operator.sh delete\|retry` (relay VM only) |
| `POST /internal/dev/billing/tenants/:tenantId/evict-access` | non-production, E2E |

### Web (`apps/web/`)

`/dashboard/billing/discard` (`DiscardTrialPage`, `TypedSlugField`); `/dashboard/platform/accounts/[tenantId]/{delete,purge?job=<id>}` (`DeleteTenantForm`, `PurgeJobPanel`, `PurgeStepList`, row states in `AccountRow`); state table `features/billing/model/purge-job-state.ts` (`IN_PROGRESS`/`STALLED`/`FAILED`/`COMPLETED`; polls every 5 s in flight); `model/discard-outcome.ts`.

## DB

| Migration | Change |
|---|---|
| (039, M25) | `billing.tenant_purge_jobs` / `_steps`; `UQ_billing_tenant_purge_jobs_in_flight` |
| 1748500000053 | `subscriptions.purge_requested_at` + partial index; audit actions |
| 054 (shared) | `shared.tenant_purge_work`, PK `(tenant_id, job_id, participant)`, composite FK to the job |
| 058 / 060 | audit CHECK: drop `DEACTIVATE_TENANT` / add `RETRY_PURGE` |
| 059 (platform) | drop `tenants.is_active` |
| 061 (shared) | drop `next_due_at` and **both** work indexes (`_due`, `_lease`) |
| 062 | suspension reason `SELF_DISCARD` |
| 063 | drop `purge_warning_30_sent_at` |

## Events, triggers, logs

- Events: `TenantPurgeRequested` (8 consumers + audit), `TenantPurgeContextCompleted`, `TenantPurgeRootRequested`, `TenantPurgeWarning`. `TenantDeactivated` removed.
- Scheduler `ikaro-cron-billing-tenant-purge`, `0 4 * * *` UTC (topic `cron-billing-tenant-purge`): **enabled in staging, paused in prod** (`local.paused_billing_scheduler_jobs`, unpaused by M26-S39).
- Alerts (`modules/monitoring/billing_alerts.tf`): `billing_purge_job_failed`, `billing_purge_provider_incomplete`, `billing_payment_during_purge`, `notification_purge_warning_failed`, job-did-not-run (`billing_tenant_purge_run`); DLQs use the shared DLQ alert.
- Other log lines: `tenant_purge_completed` (counts per participant; restore ledger), `billing_purge_warning_marked`, `billing_purge_requested_by_sweep`, `billing_purge_not_admitted`, `billing_tenant_purge_failed`, `late_event_skipped_purge`.
- Errors: `BILLING_PURGE_{IN_PROGRESS,NOT_ALLOWED,PROTECTED}`, `BILLING_DISCARD_NOT_ALLOWED`, `BILLING_SLUG_CONFIRMATION_MISMATCH`.

## Numbers (code)

| Constant | Value |
|---|---|
| Min suspension before any purge / discard wait | 24 h |
| Nominal deadline | 90 d never paid, 180 d ever paid (`subscription.types.ts`) |
| Warning | 7 d before; purge = max(nominal, mark + 7 d) |
| Batch / passes / time budget / lease | 500 / 2000 / 40 s / 120 s |
| Storage batch / verify passes / margin | 1000 / 3 / 10 s |
| PROVIDER passes / backoff | 5 / 2,4,8,16 s (constants, no env var) |
| Stall (`PURGE_STALL_MINUTES`) | > 60 min without job or work `updated_at` |
| Work JSON caps | checkpoint, unknown outcomes 8 KB; result 16 KB |

No feature flag, no new env var.

## Structural decisions / gotchas

- **Admission:** owner tenant → `purge_requested_at` set → reason rule; `operatorDeleteAvailability` (list `canDelete`) shares it. Exempt or active tenants have no shortcut (clear exempt → suspend → 24 h).
- **No write fence.** 24 h suspension + denial + `skipWhenPurging` cover late writes; a millisecond check/write window is accepted.
- **`purge_requested_at` is never cleared** and is the denial marker: `GetTenantAccessUseCase` answers it first, never throws (also after the root is gone). `subscriptions` rows are kept; charge jobs exclude them; loyalty crons skip `listPurgingTenantIds()`.
- **`skipWhenPurging`** (19 subscriptions) fails **closed** (nack) on lookup error or `degraded`; other gate options fail open. A new `skipWhenSuspended: false` handler that writes tenant data needs it.
- **Payment during a purge** is recorded only: no suspension, recovery charge, links or receipt (`ChargePaid.purging`); no refunds.
- **BFF:** the access read for a purging tenant is tenant-less (`getWithoutTenant`, `@AdmitTenantDenial`).
- **Handler base never subscribes**; each handler writes its literal `subscribe(…, { skipWhenSuspended: false })` (catalog generator). Explicit `@Inject(UseCase)`: an undecorated first ctor param is shadowed by the base's `@Inject(EVENT_BUS)` (bug found at S05).
- **Errors:** PostgreSQL 22/23/42 + kit shape errors = permanent → job `FAILED` + ack; everything else redelivers. `last_error` = `[PARTICIPANT] CODE constraint`.
- **Coordinator builds steps from the durable work row**, not the event payload. Retry republishes `Requested` or `RootRequested`; allowed only for `FAILED` or stalled. No monitor, no auto-repair.
- **`ctid` batches skip concurrently updated rows** → every eraser needs a verify pass; `UPDATE` batches pick by PK.
- **External work counts** are not atomic with the kit: STORAGE counts are a lower bound; PROVIDER uses `setCount` once at completion.
- **A new table** in a purged schema fails that participant's completeness integration spec until listed. **A tenth participant:** `PURGE_PARTICIPANTS`, two CHECK migrations (steps, work), one module/handler, i18n label, and the literal `8` in `TenantPurgeJob.recordStep`.
- **Residue by design:** outbox/inbox (14 d), backups, GCS soft-delete (7 d), logs, DLQ, CDN, fiscal rows, `provider_events`. Restore: find tenants in `tenant_purge_completed`, rerun the ordinary delete.
- **Slug is released** at root commit (no quarantine); stale slug cache bounded by 300 s; trial eligibility always freed.

## Auth

Manager: discard own never-paid tenant (typed slug). Platform owner (dashboard) or CLI: delete/retry any tenant but Ikaro's own. From the request on: denied under every policy (`SUSPENDED` answer cached ≤ 10 s).

## Tests

`test/utils/purge-world.ts`, `tenant-purge-work-world.ts`, `seed-<ctx>-tenant.ts`; `billing-integration-app.ts` option `withAllPurgeParticipants`; `tenant-purge.end-to-end.integration.spec.ts`; E2E `apps/web/e2e/tenant-purge-{operator-delete,manager-discard,system-sweep,failure-retry}.spec.ts`, helpers `e2e/helpers/billing/purge-{seed,assertions,checks}.ts`. A real-storage spec needs `gcs` in its file name.

## Proven in staging (2026-12-29) / not proven

Proven: dashboard delete of two tenants (1,050-object prefix paged, neighbour intact, slug reused); sweep by `gcloud scheduler jobs run` with dates edited in SQL (discard, warning e-mail, hold, erase); scheduled 04:00 runs logged `selected=0`.

| Unproven | Owner |
|---|---|
| Scheduled run selecting an eligible tenant unaided | M26-S39 |
| Seven real days between warning and erasure | M26-S39 |
| CLI `delete` from the relay VM (arguments, relay auth, internal route) | M26-S39 |
| Paid-tenant path live (180 d, warning at 173) | no story |
| Batch size / time budget tuned on a large tenant (drill tenants were near-empty) | no story |
| Forced failure / retry in staging (covered by tests only, by decision) | — |
| Anything in production (deferred, job paused) | M26-S39 |

Owner waivers at S25: Tfsec not clean (13 findings, no Terraform change); a reconcile DLQ alert fired in the window (Asaas sandbox).

## Open (owner / accountant)

Fiscal retention years; retention of job/step rows; LGPD erasure response time (`<days>` placeholder in the runbook); `loyalty.balance_expiry_log` has no `tenant_id` (separate TD).
