# Tenant purge, discard and deactivation — Discovery

**Status:** promoted on 2026-12-14 into the canonical docs and milestone M27 (§9). This folder stays the permanent *why*; the canonical docs hold the *what*.
**Milestone target:** M27 (slice G of the billing discovery). Follow-up to M26; M28 to M30 follow (`docs/discovery/stripe-us/`, `automatic-collection/`, `annual-billing/`).
**Companions:** `tenant-purge_DATA_MAP.md` (the per-context deletion map, the single data inventory M17-S51 reuses) · `prototype/` (operator screens).

---

## 1. Problem and framing

Ikaro keeps every tenant's data forever today. M26 built suspension (a tenant that does not pay is locked out) but nothing ever **ends** a tenant. Three things are already specified at use-case level and marked "slice G (deferred)":

| UC | What | State today (verified 2026-12-14) |
|---|---|---|
| UC-132 | Daily `cron-billing-tenant-purge`: erase a tenant suspended 90 days never-paid / 180 days if ever paid (any suspension reason, not exempt); warnings at 30 and 7 days | specified; no code; the cron is not in `pubsub-catalog.json` or Terraform; tables `billing.tenant_purge_jobs` / `tenant_purge_steps` exist, unused; `API_CONTRACTS.md` already lists the cron row and the summary fields `purgeAt` (the earliest possible clean-up date) and `canDiscard` |
| UC-141 | Manager discards a never-paid tenant (`POST /v1/billing/discard { confirmSlug }` → `202 { purgeJobId }`) | specified and in the API contract; the web shows an interim "contact Ikaro" message; the prototype `journeys/manager/prototypes/billing/10-discard-trial-confirm.html` **already exists** (its component is a `GAP`) |
| UC-142 | `TenantDeactivated` → Billing suspends `CANCELED` and the clock starts | specified; `Tenant.deactivate()` exists (`tenant.aggregate.ts:127`, only sets `isActive = false`) with **no production caller and no event class**; `isActive = false` has no user-visible effect today, the lockout comes from the billing suspension |

This discovery adds **operator-initiated deletion** and an **operator "Desativar tenant" action** (the missing emitter), and settles the per-context deletion rules, the coordination and the safety rules the UCs left open.

Why it matters (PM lens): LGPD erasure duty for a Brazilian SaaS holding customer names, phones, e-mails, minors' names (booking attendees) and chatbot IPs; and the cost floor of keeping dead tenants. Not MVP-blocking, which is why it is its own milestone after launch gating (M26-S39).

## 2. Settled decisions (dated log in §9)

1. Operator deletion reuses **the same purge job, tables and nine participants** as the automatic purge (reason `OPERATOR_REQUEST`); it is not a second mechanism.
2. Operator delete is allowed on a **suspended** tenant **or an exempt** tenant, never Ikaro's own (`PLATFORM_OWNER_TENANT_SLUG`); typed slug confirmation; `operator_audit` entry with the operator and reason. An active, non-exempt paying tenant must be suspended first through the existing action.
3. Operator **deactivate** emits `TenantDeactivated`; UC-142 cancels open charges and sets `SUSPENDED` (`CANCELED`), starting the 90/180-day clock.
4. **No export.** The purge warning (30 and 7 days) states the erasure date and that paying reactivates; no data export is offered. (UC-132 step 1 still says "how to ask for an export": corrected at promotion.)
5. **Deletion style: bounded batches, resumable.** Each participant deletes table by table in FK order, N rows per short transaction (the 2 s lock-wait limit), looping until the tenant has zero rows; a re-run is a no-op; completion is published only when everything is empty.
6. **PROVIDER step:** cancel open charges at the provider; keep the provider customer, paid payments and NFS-e (fiscal retention; the provider is a data processor, disclosed in the S39 privacy text). Ikaro keeps only the opaque provider ids.
7. **Slug released immediately** when the purge completes. The impersonation/phishing window is an **accepted risk** (§7).
8. **Race with a payment or a reactivation:** once a job exists the purge wins. Reactivation, unsuspend and payment-link are refused with `BILLING_PURGE_IN_PROGRESS` (`409`); a payment that lands afterwards is recorded, the purge continues, and an alert tells the operator. **Ikaro does not perform refunds** (owner, 2026-12-14): returning such a payment is a by-hand exceptional act from the provider dashboard, documented in a runbook line, never a product feature.
9. **One data map**, owned by M27 (`tenant-purge_DATA_MAP.md`); M17-S51 (LGPD lifecycle runbooks) reuses it.
10. **Lockout while a purge is requested: the access decision denies, through a column on the subscription (supersedes the earlier in-flight-job lookup).** *(Confirmed by the owner, 2026-12-14; the alternatives were "clear exempt, then suspend" and "an exempt tenant cannot be deleted"; promotion round, same day: the job lookup was replaced by the column below.)* An exempt subscription is never suspended (`Subscription` refuses it), so suspension cannot make every tenant inert. Billing already owns the tenant-access decision (`GetTenantAccessUseCase`). The job creation (B-R1, §3) sets `subscriptions.purge_requested_at` in the same transaction that inserts the `tenant_purge_jobs` row; the access decision answers "not operational" for any subscription with the column set, so it needs no job lookup, adds no read to the hot path (it rides the subscription cache, which a `subscriptions.save` evicts on the saving instance; other instances serve an operational entry for up to its 300 s TTL, the same window an ordinary suspension has) and covers exempt tenants. A `FAILED` job keeps the column set, so the tenant stays denied while the operator retries. `billing.tenant_purge_jobs` exists from the Billing baseline migration, but nothing reads or writes it yet: M27 adds the entity and an `ITenantPurgeJobRepository` port with an in-memory twin. The jobs table keeps status, steps, retry and the erasure evidence; the column is only the "a purge started" bit.
11. **Trial eligibility is always freed** (owner, 2026-12-14): the BILLING step deletes the `signup_registrations` row and clears the tax id for every reason, so the same person can start a new trial after any purge. The farming window this opens is accepted (§7).
12. **Ordering:** the only ordering rule is that the **Platform root and slug go last**. Billing publishes a new `TenantPurgeRootRequested` event when the other eight steps are recorded; Platform's own step (data and root) runs on it and its `TenantPurgeContextCompleted` is the ninth completion that completes the job. (The earlier plan, a `TenantPurgeCompleted` published after nine steps, was circular.) PROVIDER needs no ordering against BILLING: the PROVIDER step needs only opaque provider ids, which are kept.
13. **A purged subscription is marked from the moment the purge is requested.** Billing keeps `subscriptions` (and charges) for tax reasons after the tenant root is gone, so the new column `subscriptions.purge_requested_at` (expand-only, set under B-R1 with the job insert, never cleared) excludes it from every Billing job (issue, status sweep, reconcile, self-heal, reminders), from `ListSuspendedTenantIds`, `findTenantIdsNotEntitledTo` and `getBookableUntil` (which today read `SUSPENDED` rows only and would miss an exempt tenant), from the access lookup's "missing subscription / unknown tenant" incident paths, and refuses reactivation permanently: `BILLING_PURGE_IN_PROGRESS` while the job is in flight or `FAILED`, `BILLING_REACTIVATE_NOT_ALLOWED` once it is `COMPLETED` (the "purged tenant" branch UC-134 already reserves for M27). It replaces the earlier `purged_at` (set by the BILLING step) and the in-flight-job lookup; "billing-terminal" and "denied" are the same bit, and "erasure finished" is job `COMPLETED`.
14. **The cron stays disabled until every participant ships** (UC-132 A5, UC-141 A3): story order is (1) the participants and the storage `deletePrefix`, (2) the coordinator, events, operator delete and deactivate, (3) the warnings and the cron enabled last (the scheduler job `paused` through the same mechanism M26 uses, `paused_job_keys`; production synchronised later).
15. **Erasure ledger outside the database:** every completed purge logs one structured `tenant_purge_completed` line (`tenant_id`, `purge_job_id`, `reason`, per-participant counts, no PII). A database restore (backups 7 days, PITR optional via `enable_pitr`) would resurrect erased rows, and the job rows would be restored with it, so the runbook after any restore re-runs the purge for every tenant in the log newer than the restored point.
16. **`FAILED` is set by a Billing DLQ consumer.** Dead-lettered messages go to the shared DLQ topic and Notification's `DeadLetterHandler` only logs them, so nothing would mark a job `FAILED`. Billing adds its own DLQ subscriber (a literal `{ skipWhenSuspended: false }`, a unique class name, one use case) that acts only when the envelope's `eventName` is `TenantPurgeRequested` or `TenantPurgeRootRequested` (`originalEventName` is a Pub/Sub message attribute the handler does not receive; the envelope keeps the original name): it sets the job `FAILED` with a PII-free `last_error` built from `deadLetterReason` (each participant prefixes the error it throws with `[PARTICIPANT]`, so the participant is named, because the DLQ message carries no consumer name) and fires the alert. `REQUESTED → IN_PROGRESS` happens when the first step is recorded. The "job older than a threshold" alert (CAND-04 A1) stays as the fallback for a job that never reaches the DLQ.
17. **Phase handling.** Recording a step takes the job row lock (`findByIdForUpdate`); only the transaction that records the eighth step (every participant except PLATFORM) publishes `TenantPurgeRootRequested`, so two simultaneous completions cannot publish it twice (Platform's step is idempotent by PK as a second line). **Retry** re-publishes whichever phase is pending: `TenantPurgeRequested` while fewer than eight steps are recorded, `TenantPurgeRootRequested` when eight are. A `FAILED` job moves back to `IN_PROGRESS` on retry.
18. **PROVIDER does not block completion forever.** The provider customer, payments and NFS-e are kept regardless, so only open-charge cancellation can fail. After N failed attempts (default 5, configurable) the PROVIDER step is recorded as completed with `metadata.warning = 'OPEN_CHARGES_NOT_CANCELLED'`, a `billing_purge_provider_incomplete` log line and an alert fire, and the runbook has the operator cancel the charges by hand in the provider dashboard. (Resolves the conflict between UC-132 A3 "does not block local erasure" and the nine-step completion rule.)
19. **Re-purge after a restore** is an operator CLI command, `billing-operator.sh repurge <tenantId>`: it creates a new job with reason `OPERATOR_REQUEST` for a tenant whose earlier job is `COMPLETED`, bypassing the suspension and age preconditions (the restored tenant looks active), still refusing Ikaro's own tenant. It is not a dashboard action and has no confirmation page; it writes `operator_audit` (`DELETE_TENANT`).
20. **Access lookup order.** `GetTenantAccessUseCase` evaluates, in this order: (1) a subscription with `purge_requested_at` set → always the denied `SUSPENDED` shape with a `purging` marker on `TenantAccess`, **never a throw**, before and after the root is gone (the guard and the event gate fail open on any lookup error, so a thrown not-found would let late events through); (2) the existing paths. A logged-in customer session after the root is deleted therefore gets `403 TENANT_SUSPENDED` (no new wire code); the public `/{slug}` page still answers `404` because the root is gone; never a `500`.
21. **Deactivation is reversible by a paid reactivation.** `Tenant.activate()` is added; a Platform handler on `SubscriptionReactivated` calls it only for a tenant the operator deactivated (a flag or the aggregate's own state), never for a plain suspend/unsuspend, which never touches `isActive`. Without it a reactivated tenant would stay `is_active = false`: tenant-scoped crons skip it (`listActiveTenants`), settings and name edits throw `TenantInactiveError` and billing skips it (UC-113 A11).
22. **The manager discard sends no confirmation e-mail.** The on-screen confirmation and the billing-page "Descartando…" state are enough; UC-141 step 4 is removed. The NOTIFICATION step erases `notification_logs`, so an e-mail "before erasure starts" would race it.
23. **A trial has no fake suspension.** UC-141 does not suspend a `TRIALING` tenant first; denial comes from `purge_requested_at`. A slug mismatch on discard is `400`, the same as the operator route.
24. **Late-event hardening.** One story, landing before the cron is enabled: every handler declared `skipWhenSuspended: false` that writes tenant data (the four `TenantProvisioned` consumers, loyalty `BookingCompleted`, `CascadeStaffDeactivation`, the Billing e-mail handlers, `StaffInvited`, `TenantUnavailableNotice`) re-checks tenant access or existence, with a required test each; the system-wide crons that bypass `TenantJobRunner` (`ExpirePointsJob` and the retention jobs) are reviewed there.
25. **Payment-link creation** (not under B-R1; it takes B-C1) checks `purge_requested_at` on the subscription it loads, and the READY write under B-R1 re-checks. **Lock ladder:** B-R1 → purge job row (`findByIdForUpdate`), with its own `LOCK_CATALOG` entry (B-J1); the BILLING participant takes B-I1 alone in its own short transactions and then publishes, and the coordinator records that step in a separate B-J1 transaction, so B-J1 and B-I1 never nest.
26. **Rollout flag.** `FEATURE_FLAG_TENANT_PURGE` (a new env var, nothing reads it yet: the story that adds it wires the backend config and the Terraform `env_vars`, and names the read site) gates discard, operator delete and `canDiscard` (today the literal `false` in `packages/types/src/billing.dto.ts`, the BFF `billing.schemas.ts` and `billing-summary.helper.ts`, so the type becomes `boolean`); the cron stays paused through the scheduler. The Platform tenant cache (`CachingTenantRepository`, 60 s per instance) may serve the tenant for up to 60 s after the root delete: accepted, the access check answers first.

## 3. Domain distillation

### Events
| Event | Status (verified) | Notes |
|---|---|---|
| `TenantPurgeWarning` | documented, no class | 30 and 7 days before; data `subscriptionId`, `daysBefore`, `purgeAt`, `recipientEmail?`; Notification sends it (`skipWhenSuspended: false`) |
| `TenantPurgeRequested` | documented, no class | `purgeJobId`, `reason`; published after the durable job row and the lockout (decision 10) exist |
| `TenantPurgeContextCompleted` | documented, no class | `purgeJobId`, `participant`, `completedAt`, `counts` (per-table deleted rows, no PII; stored in the existing `tenant_purge_steps.metadata` and summed into the ledger line); idempotent by `(job, participant)` (PK) |
| `TenantPurgeRootRequested` | **new** | `purgeJobId` (`tenantId` is the envelope field); Billing → Platform when the other eight steps are recorded (decision 12) |
| `TenantDeactivated` | documented, **no class, no emitter** | created and emitted by the operator action (CAND-02); data `reason` (`tenantId` is the envelope field) |

Each new `DomainEvent` needs its line in its context's `<Context>AuditLogHandler` (CI-enforced `domain-event-audit-coverage`; the purge request and completion events are already described as recorded by `BillingAuditLogHandler`), a Pub/Sub topic through the catalog, the regenerated `pubsub-catalog.json` (the PR needs `infra-app-mix-ok`), and the post-merge Foundation apply step (CLAUDE.md §7). Every purge `subscribe()` declares a **literal `{ skipWhenSuspended: false }`** (the tenant is denied while a job runs, so the gate would otherwise skip every participant); each handler class name is unique across the codebase, calls exactly one use case and passes `event.correlationId`.

### Commands → aggregate
- `RequestTenantPurge` → `TenantPurgeJob` (Billing; extends the existing coordinator, not a new aggregate).
- `DeactivateTenant` → `Tenant` (Platform; existing aggregate, existing `deactivate()`).
- Each participant's `PurgeTenantData` → no aggregate: a use case over repositories (a bounded bulk deletion, not a domain-state change).

### Race primitive (the job's creation)
The job is created under **B-R1** (`subscriptionRepo.findByTenantIdForUpdate`): the cron, the discard and the operator delete lock the subscription row, re-check eligibility (age, `exempt`, not reactivated, `purge_requested_at` unset, no job in flight), insert the job and set `purge_requested_at` in the same transaction; the partial unique index (**B-Q1**) is the backstop. Reactivation, unsuspend and payment confirmation already take B-R1, so they serialise with it: a reactivation that wins clears the clock, a job that wins makes reactivation see `purge_requested_at` on the subscription it already locked and refuse. `docs/LOCK_CATALOG.md` B-Q1 gains this pairing at promotion. Provider I/O (cancelling charges) happens in the PROVIDER step, never inside this transaction.

### Cron selection (hot path of a system job)
The daily job selects eligible subscriptions by keyset (paged by id), one transaction per subscription like the status sweep; exempt and in-flight tenants are excluded by the selection itself, so skipped rows cannot starve the rest. Warnings dedupe through `purge_warning_30_sent_at` / `purge_warning_7_sent_at` (cleared on reactivation). A cross-tenant job needs its own standalone index if the existing ones cannot serve `(status, suspended_at)` without `tenant_id` — check at story discovery.

### Read models
The operator accounts grid needs per row `purgeJob { id, status, reason, requestedAt, completedParticipants, totalParticipants, failedParticipant?, lastError?, providerIncomplete, steps: { participant, completedAt }[] }`, added to the existing accounts list read (no second endpoint, CLAUDE.md §8). **Operator-list rule:** a subscription whose latest job (newest `requested_at`) is `COMPLETED` is excluded from the operator list, so a purged tenant's row disappears; the purge progress page treats "row gone after it was seen in progress" as complete. **Shared home of the purge kit:** the three purge event classes and the participant kit (`BatchEraser`, `TenantPurgeParticipantHandler`, `TenantPurgeCompletionPublisher`) live in `apps/backend/src/shared/purge/` because nine contexts publish or consume them; `docs/REPOSITORY_STRUCTURE.md` names it as a third carve-out. The manager summary already carries `purgeAt`, `suspendedAt`, `hasEverPaid`, `canDiscard`.

## 4. Candidate use cases

> Operator actions are done by the signed-in manager of Ikaro's own tenant through the existing operator surface (`PlatformAccountsPage`, BFF `billing/operator/accounts/:tenantId/…`; the backend dashboard routes use `ManagerRoleGuard` + `PlatformOwnerGuard`, the audit actor is the staff UUID from `RequestContext.actorId`; the CLI uses new key-guarded `/internal/...` routes behind `PlatformAdminGuard`, like `suspend`/`exempt`).

> **Candidate → canonical UC:** CAND-01 → UC-147 · CAND-02 → UC-148 (emitter) and UC-142 (consumer) · CAND-03, CAND-04, CAND-06, CAND-10 → UC-132 · CAND-05 → UC-134 A1 and the refusals in UC-141/UC-147 · CAND-07 → UC-149 · CAND-08 → UC-132 and UC-141 · CAND-09 → infrastructure (no UC; milestone stories) · the manual `repurge` (decision 19) → UC-150.

### CAND-01 — Operator deletes a tenant
- **Actor:** Platform operator. **Preconditions:** target is `SUSPENDED` (any reason) **or** `exempt`, is **not** Ikaro's own tenant, and has no job in flight.
- **Trigger:** "Excluir" row action → a confirmation page (same action-pane pattern as `02-suspend.html`).
- **Main flow:** (1) the page lists what is erased and kept and says the slug is released; (2) the operator types the slug and a reason (≤ 500 chars, with a hint not to enter customers' personal data); (3) `POST /v1/billing/operator/accounts/:tenantId/delete { reason, confirmSlug }` creates the job under B-R1 (`OPERATOR_REQUEST`), writes `operator_audit` (`DELETE_TENANT`; the actor is the signed-in manager's staff UUID, the reason is kept in the payload) and sets `subscriptions.purge_requested_at` in the same transaction (decision 10); (4) `TenantPurgeRequested` is published; (5) the grid row shows "Excluindo… n/9".
- **Alternative flows:** A1 slug mismatch → blocked on the client and re-checked by the server (`400`). A2 Ikaro's own tenant → `403 BILLING_PURGE_PROTECTED`. A3 active non-exempt tenant → `409 BILLING_PURGE_NOT_ALLOWED` (suspend first). A4 a job already in flight → `409 BILLING_PURGE_IN_PROGRESS`. A5 concurrent modification → `409 BILLING_CONCURRENT_MODIFICATION` (existing). A6 an exempt tenant proceeds directly (it never needs suspension, decision 10). A7 a tenant whose own manager discarded it a moment earlier → same `409` as A4.
- **Postconditions:** job `REQUESTED`; the tenant is denied; it can no longer be reactivated. **Events:** `TenantPurgeRequested`.

### CAND-02 — Operator deactivates a tenant (UC-142 emitter)
- **Actor:** Platform operator. **Preconditions:** the tenant is not Ikaro's own.
- **Main flow:** "Desativar" → a page with a reason → `POST …/deactivate { reason }` calls `Tenant.deactivate()`, writes `operator_audit` (`DEACTIVATE_TENANT`) and emits `TenantDeactivated`; UC-142 cancels open charges locally and at the provider, clears `cancel_at` and sets `SUSPENDED` (`CANCELED`) (the hotsite revalidation hangs on `SubscriptionSuspended`; the subscription cache entry is evicted after the commit by `CachingSubscriptionRepository.save()`, not by an event); the 90/180-day clock starts.
- **Alternatives:** A1 already deactivated → idempotent no-op. A2 an exempt tenant → the tenant is deactivated but billing is unchanged (UC-142 A1); the system purge still skips it, only CAND-01 removes it. A3 provider cancellation fails → the event is retried (the consumer is idempotent); the grid shows the pending state. A4 reactivation of a deactivated tenant is the manual path of UC-134 and, through decision 21, re-activates the tenant (`Tenant.activate()` on `SubscriptionReactivated`).
- **Note:** `isActive = false` has no user-visible lockout of its own (the lockout is the billing suspension) but it is not inert: tenant-scoped crons skip an inactive tenant, `updateSettings`/`updateName` throw `TenantInactiveError` and billing skips it (UC-113 A11). That is why decision 21 reverses it on reactivation. Whether the BFF and the hotsite should also honour `isActive` stays out of scope (§8). The operator response is `202` with a pending state (the suspension happens asynchronously in the UC-142 consumer), not a synchronous status.

### CAND-03 — A context erases its tenant data (every participant)
- **Actor:** system. **Trigger:** `TenantPurgeRequested` (and, for PLATFORM, `TenantPurgeRootRequested`).
- **Main flow:** the participant deletes its tables per the data map, children first, in `LIMIT` batches of short transactions (no cross-service I/O inside a transaction), until a final count is zero; then publishes `TenantPurgeContextCompleted`. Logs carry `tenant_id`, `purge_job_id` and per-table counts, never PII.
- **Alternatives:** A1 redelivery → deletes nothing more and republishes completion (inbox dedupe plus the empty state). A2 a batch fails → the handler rethrows, the message is retried with backoff, the job stays `IN_PROGRESS`; after the dead-letter threshold Billing's DLQ consumer (decision 16) sets the job `FAILED` with `last_error` (no PII) and an alert fires. A3 **a late event**: the tenant is denied (decision 10), so every handler declared `skipWhenSuspended: true` skips it and cannot recreate rows; the only handlers that still run are those declared `false`: the enumerated list is decision 24 (the late-event hardening story), and each writer must check the tenant exists or is not purging, with a required test per handler. A4 a data-bearing **cron job** iterating tenants through `TenantJobRunner` skips the denied tenant only if `ListSuspendedTenantIds` also returns tenants with `purge_requested_at` (decision 13 widens it); system-wide sweeps outside the runner (`ExpirePointsJob`, retention purges) are reviewed in the hardening story (decision 24).
- **Events:** `TenantPurgeContextCompleted`.

### CAND-04 — Platform deletes the root and frees the slug
- **Actor:** system. **Trigger:** `TenantPurgeRootRequested` (decision 12).
- **Flow:** Platform deletes its own data (chatbot, lead forms, hotsite config), then the `tenants` row, in that order; the slug is free immediately (decision 7); the tenant cache (`CachingTenantRepository`) is invalidated best-effort after the commit; Platform publishes its `TenantPurgeContextCompleted`; Billing records the ninth step, sets the job `COMPLETED` and logs the ledger line (decision 15). The web then answers 404 for `/{slug}`.
- **Alternatives:** A1 the root deletion fails → the message retries and the job stays `IN_PROGRESS`; an alert fires on a job older than a threshold (the `purge step stuck` alert named in `docs/OBSERVABILITY_STRATEGY.md`). A2 after the root is gone, a staff session fails closed (the `ActiveStaffGuard` already answers `401` on a `404` from `/staff/me/status`); a **customer** session (role `CUSTOMER`) skips that guard, so the access lookup must answer the denied `SUSPENDED` shape with the `purging` marker (`403 TENANT_SUSPENDED` at the guard), never a `500` and never a throw, in the order of decision 20 (a required test, both before and after the root is deleted; the `ActiveStaffGuard` comment "no hard-delete path exists" in the BFF, `apps/bff/src/shared/guards/active-staff.guard.ts`, becomes stale and is corrected).

### CAND-05 — Reactivation and payment refused during a purge
- **Actor:** manager / provider webhook. **Trigger:** reactivate, unsuspend, payment link on a tenant with a job.
- **Flow:** `409 BILLING_PURGE_IN_PROGRESS` while the job is in flight or `FAILED`, and `409 BILLING_REACTIVATE_NOT_ALLOWED` once it is `COMPLETED` (typed domain errors, `mapBillingError` branch, both locale entries, `docs/ERROR_CATALOG.md` row). A webhook confirming payment for a purging tenant is recorded as usual, the purge continues, a `billing_payment_during_purge` log line and an alert fire; the operator returns the money by hand (decision 8).
- **Alternative:** the payment arrives after the BILLING step → the charge row is kept (fiscal) and only the alert fires.
- **Covered paths:** reactivation, unsuspend, payment confirmation (the webhook) already take B-R1, so each reads `purge_requested_at` on the subscription it holds locked; payment-link creation takes only B-C1, so it checks the column on the subscription it loads and the READY write under B-R1 re-checks (decision 25); the webhook path records and alerts instead of refusing (a provider cannot be told no).

### CAND-06 — Storage erases the tenant prefix
- **Flow:** list and delete every object under `tenants/<tenantId>/` in the **private and public** buckets (the prefix covers whatever is under it; confirmed writers are `bookings` and `hotsite`) **and the bucket-root `tmp/<tenantId>/` prefix** (uploads land there, not under `tenants/<id>/`, with a 2-day lifecycle), in batches, then complete. `IStorageService` has only a single-object `delete`: a new port method `deletePrefix(prefix, bucket)` returning the count, a GCS adapter that pages the listing, and an in-memory test adapter. **IAM needs no change:** the backend service account is already `roles/storage.objectAdmin` on both buckets (`infra/terraform/foundation/modules/runtime-identities/main.tf:82`). Residual: GCS soft-delete (7 days) and CDN caches of public hotsite images.
- **Alternative:** object missing → ignore (idempotent).

### CAND-07 — Operator sees job status and retries a failed one
- **Flow:** the grid row shows `REQUESTED` / `IN_PROGRESS n/9` / `FAILED` (failing participant, short error) / gone when `COMPLETED` (the audit entry and the ledger line remain). "Tentar novamente" `POST …/purge/retry` re-publishes the pending phase for the same job (`TenantPurgeRequested`, or `TenantPurgeRootRequested` when eight steps are recorded; decision 17) and moves it back to `IN_PROGRESS`; idempotent participants skip what is complete.
- **Alternatives:** A1 retry on a job that is not `FAILED` → `409`. A2 two operators retry at once → the job row lock makes the second a no-op.

### CAND-08 — Automatic purge (UC-132) and manager discard (UC-141): implemented, not redesigned
- Implemented on the shared coordinator. UC-141 hand-offs: replace the interim `discardInterim` line with the "Descartar este teste" button, wire `10-discard-trial-confirm.html` (exists; check it draws the typed slug, the "Descartando…" state and the refusals), swap UC-127 A3's "contact Ikaro" message. UC-132's warning loses the export mention. A manager of a paying tenant who wants erasure sooner than the 180-day clock goes through the operator (CAND-01); the runbook (M17-S51) states the response time for a data-subject erasure request (LGPD).

### CAND-09 — Infrastructure, alerts and operator tooling
- **Scheduler:** the `cron-billing-tenant-purge` job and its topic/subscription do not exist yet: a catalog line, a Terraform scheduler job (paused until activation: production through `local.paused_billing_scheduler_jobs`/`paused_job_keys`; staging passes neither today, so pausing there needs new wiring in the staging env root), monitoring alerts in `billing_alerts.tf` (the daily alert window is capped at 25 h; a job that never reports must violate), and the post-merge Foundation apply for every new topic (the four events). **Observability:** `billing_tenant_purge_run`, a stuck-job alert, a `FAILED`-job alert, the ledger line, dashboard tiles. **Runbooks:** `docs/RUNBOOKS.md` § Billing "Purge" and "Interim" entries; the restore-then-re-purge rule. **Operator CLI:** `scripts/billing-operator.sh` (which today supports `suspend|unsuspend|grace|exempt|list` through key-guarded `/internal/...` routes) gains `delete` and `deactivate` (parity with the dashboard actions, so new internal routes) and `repurge` (CLI only, decision 19). Alerts also cover `billing_purge_provider_incomplete` (decision 18) and the DLQ-set `FAILED` (decision 16).

### CAND-10 — Warning e-mails
- `TenantPurgeWarning` at 30 and 7 days: the notification template key `TENANT_PURGE_WARNING`, its mapping row (`recipientType: manager`, variables `tenantName, purgeDate, daysBefore, billingUrl`) and both locale entries already exist (M26-S11); what is missing is the Billing publisher and the Notification handler and use case (`docs/BOUNDED_CONTEXTS.md`: "its handler is M27's"); the event field is `purgeAt` and maps to the template variable `purgeDate`; recipients the billing e-mail else the managers, no export mention, states the date (`purgeAt`) and that paying reactivates. A1 reactivation clears the marks. A2 a tenant that crosses both thresholds in one run (a late first deploy) gets the 7-day warning only.

## 5. Data model critique

- `billing.tenant_purge_jobs`: **no change** (the reason CHECK already has `OPERATOR_REQUEST`). Kept after completion as erasure evidence; a tenant can have several rows over time (a `repurge` after a restore adds a second one once the first is `COMPLETED`; the partial unique index only forbids two in flight), so `ITenantPurgeJobRepository` defines "latest" as the newest `requested_at`; retention of that evidence is an open item.
- `billing.operator_audit.action` CHECK: add `DELETE_TENANT` and `DEACTIVATE_TENANT` (`action` is `VARCHAR(20)`; `DEACTIVATE_TENANT` is 17 characters and fits, but any later action name must stay ≤ 20 or widen the column). `payload` is `NOT NULL JSONB`: the BILLING step sets every payload to `{}` **except** the `DELETE_TENANT` row, which keeps the operator's reason as accountability evidence (the UI warns not to enter personal data); `actor` is the signed-in manager's staff UUID on the dashboard and the typed operator name on the CLI, never the tenant's data.
- `billing.subscriptions.purge_requested_at TIMESTAMPTZ NULL` (decisions 10 and 13; replaces `purged_at`): set under B-R1 with the job insert, never cleared; it means "a purge has started or finished" (erasure finished is job `COMPLETED`); expand-only; a partial index on the column is needed for the cross-tenant reads that exclude it (`ListSuspendedTenantIds`, `findTenantIdsNotEntitledTo`, `getBookableUntil`, the daily selection), checked at story discovery together with the existing due-date and status predicates. The code-side enum `OPERATOR_AUDIT_ACTIONS` (`operator-audit.ts`) changes together with the CHECK migration, and `OperatorAudit.reconstitute` must tolerate the `{}` payload (`reason = ''`).
- `tenant_purge_steps.participant` already lists the nine participants; a tenth (custom hostnames, M17-S40) is an expand-only CHECK change later.
- Every CHECK change is an expand-only migration (drop + `ADD … NOT VALID` + `VALIDATE`), never an edit of a migration that has run; the timestamp is the next free one across all contexts; `docs/DATABASE_SCHEMA.md` and `integration-global-setup.ts` are updated in the same change.
- **Existing breach found, not fixed here:** `loyalty.balance_expiry_log` has no `tenant_id` (invariant 1); the LOYALTY step deletes it through a join on `loyalty_entries` (a separate TD).
- `charge_tax_lines` does not exist yet (it arrives with M28, `docs/discovery/stripe-us/`); the BILLING step keeps it once it does.

## 6. Prototype

`prototype/` covers the **new** operator screens only: the grid actions with a job in progress, the deactivate page, the typed-slug delete page (incl. an exempt-tenant variant) and the job-status states (including `FAILED` with "Tentar novamente", the retry submitting/error variants, and a "PROVIDER incomplete" warning badge, decisions 16 and 18), each with loading, validation, submitting, error and success variants. It follows the built sibling `journeys/platform/prototypes/accounts/` (`PlatformAccountsPage`, `AccountRow`, `AccountActionPage`; the dialogs are pages with the action pane, like `02-suspend.html`). At promotion the screens moved to `journeys/platform/prototypes/accounts/` as `08`–`10` (01–07 were taken; `01e` is the list with the purge actions) with the journey `journeys/platform/accounts.md`, `use-cases.md` and the README index updated (CLAUDE.md §15). The manager side already has `10-discard-trial-confirm.html`; gaps to add there at promotion: submitting, error, slug-mismatch, the `BILLING_DISCARD_NOT_ALLOWED` refusal, and the "Descartando…" billing-page state (none is drawn today).

## 7. Non-Goals (and accepted risks)

- **No data export** before erasure (decision 4).
- **No slug quarantine** (decision 7): the accepted risk is that someone registers the old slug and inherits links and search results; revisit if a real incident occurs.
- **Trial farming after a purge** (decision 11): accepted; a tenant erased for non-payment or abuse can start a new trial.
- **No deleting the provider customer or NFS-e** (decision 6).
- **No partial or per-context erasure:** a purge is whole-tenant.
- **No self-service full delete for a paying tenant:** UC-141 stays limited to never-paid trials; a paying tenant cancels (UC-133) and waits for the clock or asks the operator.
- **No notification to the tenant's end customers** that their data was erased (the tenant is the controller of its customers' data; the platform erases on the tenant's end).
- **No refund tool** (decision 8).
- **Not erased, documented as residual:** `shared.outbox` / `shared.inbox` rows (the purge's own events; swept after 14 days, `OUTBOX_RETENTION_DAYS` / `INBOX_RETENTION_DAYS` default 14), database backups (7 retained), GCS soft-delete (7 days), Cloud Logging, DLQ messages, CDN caches.
- **Custom hostnames (M17-S40)** are a future participant hook; not designed here.

## 8. Open items (named owner)

1. **Fiscal retention years** for `charges` / `charge_lines` / `charge_tax_lines` (M28) and the NFS-e references — the accountant (same input as M26-S39 item 2). Until known, kept indefinitely.
2. **Tables created outside a `CREATE TABLE` migration statement** — the map derives from the 57 `CREATE TABLE` statements (all mapped except the kept `tenant_purge_*` tables and `outbox`/`inbox`); at story discovery, compare against a schema dump and `explain_plan_probe_leftover` is a test probe (`explain-plan.integration.spec.ts`), not a table; there are 58 `CREATE TABLE` statements for 57 tables (`recurring_booking_schedule_exceptions` is created twice).
3. **Handlers declared `skipWhenSuspended: false`** that write tenant data — enumerated by the promotion (decision 24): the four `TenantProvisioned` consumers, loyalty `BookingCompleted`, `CascadeStaffDeactivation`, nine Billing e-mail handlers, `StaffInvited`, `TenantUnavailableNotice`; the late-event hardening story re-checks and tests each (CAND-03 A3).
4. **Batch size and per-participant timeout** — tune with the largest staging tenant; each transaction stays under the 2 s lock wait.
5. **Retention of `tenant_purge_jobs/steps`** as erasure evidence, and what `last_error` may contain (no PII).
6. **Should the BFF and hotsite honour `Tenant.isActive`?** Out of scope; recorded because UC-142 reads as if deactivation locks a tenant out, while only the billing suspension does.
7. **Data-subject erasure response time** (LGPD) — the response window the runbook promises (owner; M17-S51).
8. **PROVIDER retry count N** (decision 18, default 5) — confirm with the provider's cancellation failure modes.
9. **M17-S51** depends on this map; its story text now points here.
10. **Which context hosts the STORAGE and PROVIDER participant handlers** — the behaviour is settled (CAND-06, the data map), the owning context is not; decide at story discovery (the storage port is shared, the provider adapter is Billing's).

## 9. Historical questions and decisions

### 2026-12-13 — Round 1 (framing)
| Question | Decision |
|---|---|
| Where does the discovery live? | `docs/discovery/tenant-purge/` |
| M17-S51 data inventory vs M27's map | One data map, owned by M27 |
| Operator-initiated deletion: allowed when? | Only after cancel or suspension (widened in round 3 to exempt tenants) |
| Offer an export before erasure? | No; the warning states the date and the reactivation option |

### 2026-12-13 — Round 2
| Question | Decision |
|---|---|
| How does a context delete a big tenant's data? | Bounded batches, resumable |
| What happens at the provider? | Cancel open charges, keep the provider customer |
| Slug reuse after purge | Release immediately (the 90-day quarantine recommended was declined; risk accepted) |
| A job exists and the manager pays | Purge wins; `409 BILLING_PURGE_IN_PROGRESS`; the payment is returned by hand |

### 2026-12-13 — Round 3
| Question | Decision |
|---|---|
| Exempt tenants | Operator may delete an exempt tenant directly; never Ikaro's own |
| UC-142 emitter | An operator "Desativar tenant" action |
| Prototype scope | Operator delete + deactivate dialogs and job status |

### 2026-12-14 — Review round (this document checked against code and docs)
| Finding | Resolution |
|---|---|
| An exempt tenant is never suspended, so a purge could leave its logins working | Decision 10: the access decision denies while a job is in flight (confirmed by the owner 2026-12-14) |
| `TenantPurgeCompleted` was circular (Platform needed it, Billing needed Platform) | Decision 12: `TenantPurgeRootRequested`; Platform's step is the ninth |
| Billing keeps subscriptions after the root is gone, with no marker | Decision 13: a subscription column (renamed `purge_requested_at` and set at job creation in the promotion round) |
| New error codes broke the `BILLING_*` convention | `BILLING_PURGE_IN_PROGRESS`, `BILLING_PURGE_NOT_ALLOWED`, `BILLING_PURGE_PROTECTED` |
| `10-discard-trial-confirm.html` was described as to be built | It exists; gaps listed in §6 |
| Web names were wrong | `PlatformAccountsPage`, `AccountRow`, `AccountActionPage`, route `/dashboard/platform/accounts` |
| Cron, topics and alerts were not covered | CAND-09 and decision 14 |
| Purge handlers would be skipped for a denied tenant | Literal `{ skipWhenSuspended: false }` on every purge `subscribe()` |
| The "ordering" claim between PROVIDER and BILLING | Dropped: only the root-last rule exists (the PROVIDER step needs only kept ids) |
| `operator_audit.payload` is `NOT NULL` | Cleared to `{}`; the `DELETE_TENANT` row keeps its reason |
| A database restore would resurrect erased data | Decision 15: ledger log line and the re-purge rule |
| Trial eligibility after a purge was unspecified | Decision 11: always freed (owner) |
| A customer token skips the staff-active guard | CAND-04 A2 and a required test |
| `Tenant.isActive` has no visible effect | CAND-02 note and open item 6 |
| The job-creation race was only a pointer | The B-R1 + B-Q1 pairing (§3) |
| `charge_tax_lines` did not exist | Removed as an existing table; arrives with M28 |

### 2026-12-14 — Review round 2 (coordination mechanics)
| Finding | Resolution |
|---|---|
| Nothing set a job `FAILED` (the DLQ handler only logs) | Decision 16: a Billing DLQ consumer; `IN_PROGRESS` on the first step |
| Retry ignored the root phase; `RootRequested` could publish twice | Decision 17: job row lock, the eighth step publishes, retry republishes the pending phase |
| Ledger counts had no carrier | `counts` on `TenantPurgeContextCompleted`, stored in `tenant_purge_steps.metadata` |
| Re-purge after a restore had no mechanism | Decision 19: `billing-operator.sh repurge` |
| Access lookup order for a purged tenant was open | Decision 20 |
| PROVIDER failure vs the nine-step completion rule | Decision 18 (default: complete with a warning after N attempts; owner may prefer to block, see §8 item 8) |
| Numbering gap in §8; vague schema-dump item; `purged_at` meaning; webhook path | Fixed in place |

### 2026-12-14 — Promotion round (decisions 21 to 26)
| Question | Decision |
|---|---|
| `isActive = false` has effects and nothing reverses it | Decision 21: `Tenant.activate()` on `SubscriptionReactivated` |
| The access decision's job lookup had no cache and missed batch reads | Decisions 10 and 13 rewritten: column `purge_requested_at` set under B-R1 with the job |
| UC-141 confirmation e-mail races the NOTIFICATION step | Decision 22: dropped |
| Trial "made SUSPENDED first" | Decision 23: no fake suspension; slug mismatch `400` |
| Handlers that write tenant data and run for a denied tenant | Decision 24: hardening story before the cron |
| Payment-link takes only B-C1; the job lock is a new catalog entry | Decision 25: column check and the B-R1 → job ladder (B-I1 stays alone) |
| `canDiscard` is the literal `false` in three places | Decision 26: `FEATURE_FLAG_TENANT_PURGE`, type becomes `boolean` |

### Corrections to apply at promotion (applied in the 2026-12-14 promotion)
- UC-132: remove the export mention; keep "any suspension reason, not exempt"; add `OPERATOR_REQUEST`. UC-141: the manager prototype gaps (§6). UC-142: name the operator action and the `TenantDeactivated` data.
- `docs/DATA_RETENTION_AND_PRIVACY.md` § "Planned: automated tenant erasure": replace with the data map, the residual list and the restore rule; it currently says per-context rules are "specified when each participant's story is written".
- `docs/DOMAIN_EVENTS.md`: add `TenantPurgeRootRequested`, mark the others implemented; `docs/API_CONTRACTS.md`: the operator routes, the `purgeJob` list field; `docs/ERROR_CATALOG.md` and both locale files: the three codes; `docs/DATABASE_SCHEMA.md`: `operator_audit.action`, `subscriptions.purge_requested_at`; `docs/LOCK_CATALOG.md`: B-R1 + B-Q1 pairing; `docs/RUNBOOKS.md` § Billing: Purge, Interim, restore-then-re-purge, by-hand return of a payment.
- Stale code comment at implementation: `ActiveStaffGuard` ("no hard-delete path exists anywhere in apps/backend/src/contexts/staff/").

**Promoted on 2026-12-14** into milestone M27 (the plan file `plan/M27-TENANT-PURGE.md`, drafted right after this promotion). The canonical docs hold the *what*; this folder stays the permanent *why*.
