# Tenant purge, discard and deactivation — Discovery

**Status:** discovery draft (2026-12-14) — not canonical. Promote with `/discovery-to-milestone docs/discovery/tenant-purge/tenant-purge.md`.
**Milestone target:** M27 (follow-up to M26). Next discovery: M28 (Stripe / US).
**Companions:** `tenant-purge_DATA_MAP.md` (the per-context deletion map, the single data inventory M17-S51 reuses) · `prototype/` (operator screens).

---

## 1. Problem and framing

Ikaro keeps every tenant's data forever today. M26 built suspension (a tenant that does not pay is locked out) but nothing ever **ends** a tenant. Three things are missing, all already specified at the use-case level and marked "slice G (deferred)":

| UC | What | State today |
|---|---|---|
| UC-132 | Daily `cron-billing-tenant-purge`: erase a tenant suspended 90 days never-paid / 180 days if ever paid; warnings at 30 and 7 days | specified; no code; tables `billing.tenant_purge_jobs` / `tenant_purge_steps` exist, unused |
| UC-141 | Manager discards a never-paid trial tenant (`summary.canDiscard`) | specified; web shows an interim "contact Ikaro" message |
| UC-142 | `TenantDeactivated` → Billing suspends the tenant `CANCELED` | specified; `Tenant.deactivate()` has no production caller, so the event is never emitted |

This discovery adds: **operator-initiated deletion** and an **operator "Desativar tenant" action** (the missing emitter), and decides the per-context deletion rules the UCs left open.

Why it matters (PM lens): LGPD erasure duty for a Brazilian SaaS holding customer names, phones, e-mails, minors' names (booking attendees) and chatbot IPs; and the cost floor of keeping dead tenants. Nothing here is MVP-blocking, which is why it is its own milestone after launch gating (M26-S39).

## 2. Settled decisions (dated log in §9)

1. Operator deletion reuses **the same purge job, tables and nine participants** as the automatic purge (reason `OPERATOR_REQUEST`); it is not a second mechanism.
2. Operator delete allowed on a **suspended** tenant **or an exempt** tenant (never Ikaro's own tenant); typed slug confirmation; `operator_audit` entry with the operator and reason.
3. Operator **deactivate** emits `TenantDeactivated`; UC-142 cancels open charges and sets the subscription `SUSPENDED`/`CANCELED`, starting the 90/180-day clock.
4. **No export.** The purge warning (30 and 7 days) states the erasure date and that paying reactivates; no data export is offered.
5. **Deletion style: bounded batches, resumable.** Each participant deletes table by table in FK order, N rows per short transaction, looping until the tenant has zero rows; a re-run is a no-op; completion is published only when everything is empty.
6. **PROVIDER step:** cancel open charges at the provider; keep the provider customer, paid payments and NFS-e (fiscal retention; the provider is a data processor, disclosed in the S39 privacy text). Ikaro keeps only the opaque provider ids.
7. **Slug released immediately** when the purge completes. The impersonation/phishing window (someone registers the old slug and inherits links and search results) is an **accepted risk** (see Non-Goals).
8. **Race:** once a job exists the purge wins. Reactivation, unsuspend and payment-link are refused with `BILLING_PURGE_IN_PROGRESS` (`409`); a payment that lands afterwards is recorded, the purge continues, and an alert tells the operator to refund it.
9. **One data map**, owned by M27 (`tenant-purge_DATA_MAP.md`); M17-S51 (LGPD lifecycle runbooks) reuses it instead of building its own inventory.

## 3. Domain distillation

### Events
| Event | Status | Notes |
|---|---|---|
| `TenantPurgeWarning` | documented, no class | at 30 and 7 days before erasure; consumed by Notification |
| `TenantPurgeRequested` | documented, no class | `purgeJobId`, `reason` (`SUSPENSION_AGE` \| `SELF_SERVICE_DISCARD` \| `OPERATOR_REQUEST`); published after the durable job row exists |
| `TenantPurgeContextCompleted` | documented, no class | one per participant, echoes `purgeJobId`; idempotent by `(job, participant)` |
| `TenantPurgeCompleted` | **new** | published by Billing when every non-root participant completed; Platform consumes it to delete the `tenants` root and free the slug (CAND-04) |
| `TenantDeactivated` | documented, never emitted | emitted by the new operator action (CAND-02) |

Each new `DomainEvent` needs its line in its context's `<Context>AuditLogHandler` (CI-enforced `domain-event-audit-coverage`), a topic via the catalog, and the post-merge Foundation apply step (CLAUDE.md §7).

### Commands → aggregate
- `RequestTenantPurge` → `TenantPurgeJob` (Billing; extends the existing coordinator, not a new aggregate).
- `DeactivateTenant` → `Tenant` (Platform; existing aggregate, existing `deactivate()`).
- Each participant's `PurgeTenantData` → no aggregate: a use case over repositories (a bulk deletion, not a domain-state change; a bounded loop per table).

### Cross-context policies
Billing coordinates; every other context reacts to `TenantPurgeRequested` and answers with `TenantPurgeContextCompleted` (events, not ports — CLAUDE.md §7 priority). Platform deletes its root last, after `TenantPurgeCompleted`. No SQL join across contexts.

### Read models
Operator grid needs per tenant: `purgeJob` summary (`status`, `reason`, `requestedAt`, `completedParticipants/total`, `lastError`). Served by the existing operator accounts list (extend its row; do not add a second read endpoint — CLAUDE.md §8, duplicate reads).

## 4. Candidate use cases

> Format per `docs/USE_CASES.md`. All operator actions are `MANAGER` of the platform operator tenant (the existing operator surface; the actor comes from `RequestContext`).

### CAND-01 — Operator deletes a tenant
- **Actor:** Platform operator (signed-in manager of Ikaro's own tenant).
- **Preconditions:** target tenant is `SUSPENDED` (any reason) **or** `exempt`; target is **not** Ikaro's own tenant; no job in flight for it (`UQ_billing_tenant_purge_jobs_in_flight`).
- **Trigger:** "Excluir" row action in the accounts grid.
- **Main flow:** (1) dialog shows slug, display name, state, what is erased and what is kept; (2) operator types the slug and a reason (≤ 500 chars); (3) `POST …/operator/accounts/:tenantId/delete` creates the job (`OPERATOR_REQUEST`) and writes `operator_audit` (`action = DELETE_TENANT`, operator id, reason); (4) subscription is held/suspended, in-flight provider charges are cancelled by the PROVIDER step; (5) `TenantPurgeRequested` is published; (6) the grid row shows "Excluindo… n/9".
- **Alternative flows:** A1 slug mismatch → client validation, no request. A2 tenant is Ikaro's own → `403 BILLING_EXEMPT_PROTECTED`-style typed error (new code `TENANT_PURGE_PROTECTED`). A3 tenant is active and not exempt → `409 TENANT_PURGE_NOT_ALLOWED` (suspend first). A4 a job already in flight → `409 BILLING_PURGE_IN_PROGRESS`. A5 concurrent modification → `409 BILLING_CONCURRENT_MODIFICATION` (existing). A6 an exempt tenant: deletion proceeds directly (decision 2; the system purge never touches exempt tenants, UC-132 A4).
- **Postconditions:** job `REQUESTED`; the tenant can no longer be reactivated.
- **Events:** `TenantPurgeRequested`.

### CAND-02 — Operator deactivates a tenant (UC-142 emitter)
- **Actor:** Platform operator. **Preconditions:** tenant active/trial/late, not exempt-of-Ikaro.
- **Main flow:** "Desativar" row action → dialog with reason → `POST …/operator/accounts/:tenantId/deactivate` calls `Tenant.deactivate()`, emits `TenantDeactivated`; Billing's UC-142 cancels open charges and sets the subscription `SUSPENDED` with reason `CANCELED`; the 90/180-day clock starts.
- **Alternatives:** A1 already deactivated → `409` idempotent no-op with the current state. A2 exempt tenant → allowed (the operator chose it) but the system purge still skips it until it is also deleted by CAND-01. A3 provider cancellation fails → the event is retried (consumer idempotent), the grid shows the pending state.
- **Events:** `TenantDeactivated`.

### CAND-03 — A context erases its tenant data (every participant)
- **Actor:** system (event consumer). **Trigger:** `TenantPurgeRequested`.
- **Main flow:** the participant deletes its tables per the data map, children first, `LIMIT` batches per short transaction (no cross-service I/O inside the transaction), until a final count is zero; then publishes `TenantPurgeContextCompleted`.
- **Alternatives:** A1 redelivery → deletes nothing more, republishes completion (idempotent by `eventId` and by the empty state). A2 a batch fails → the handler rethrows, the message is retried, the job shows `IN_PROGRESS`; after the dead-letter threshold the job becomes `FAILED` with `last_error`. A3 a **late event** recreates rows for the purged tenant (a handler running after completion) → every consumer must check the tenant exists before writing, and a test asserts no rows appear (see open item 3).
- **Events:** `TenantPurgeContextCompleted`.

### CAND-04 — Platform deletes the root and frees the slug
- **Actor:** system. **Trigger:** `TenantPurgeCompleted`.
- **Flow:** delete `tenants` row (and `hotsite_configs` if still present) last; the slug is free immediately (decision 7); Platform's own `TenantPurgeContextCompleted` is part of the nine participants and is published before the root deletion is confirmed by Billing.
- **Alternative:** the tenant cache (`CachingTenantRepository`) is invalidated after the commit (best-effort).

### CAND-05 — Reactivation and payment refused during a purge
- **Actor:** manager / provider webhook. **Trigger:** reactivate, unsuspend, payment link on a tenant with a job.
- **Flow:** refused `409 BILLING_PURGE_IN_PROGRESS` (both locale entries; the purged-tenant case UC-134 already reserves for M27). A webhook confirming payment for a purging tenant is recorded in `provider_events`/`charges` as usual, the purge continues, a `billing_payment_during_purge` log line and an alert fire, and the operator refunds manually (runbook).
- **Alternative:** the payment arrives after Billing's rows were anonymized → the charge row is kept (fiscal), only the alert fires.

### CAND-06 — Storage erases the tenant prefix
- **Flow:** list and delete every object under `tenants/<tenantId>/` in both the private and the public bucket (`bookings`, `hotsite`, `tmp`, `billing`, `access`), in batches, then complete. Needs a **new port method** (`IStorageService` has only single-object `delete`): `deletePrefix(prefix, bucket)` returning the count deleted; the GCS adapter lists with a page token. Residual: GCS soft-delete keeps objects 7 days.
- **Alternative:** object missing → ignore (idempotent).

### CAND-07 — Operator sees job status and retries a failed one
- **Flow:** the grid row shows `REQUESTED` / `IN_PROGRESS n/9` / `FAILED` (with the failing participant and a short error) / `COMPLETED` (row disappears, the audit entry remains). "Tentar novamente" re-publishes `TenantPurgeRequested` for the same job (idempotent participants skip what is complete).
- **Alternatives:** A1 retry on a job that is not `FAILED` → `409`. A2 two operators retry at once → the in-flight unique index and a row lock make the second a no-op.

### CAND-08 — Automatic purge (UC-132) and manager discard (UC-141) — carried, not redesigned
Both already specified. This milestone **implements** them on the shared coordinator and applies two corrections at promotion: UC-132's warning no longer offers an export, and its postcondition "slug is free" stays valid (decision 7). UC-141 hand-offs: replace the interim `discardInterim` line with a "Descartar este teste" button, add `journeys/manager/prototypes/billing/10-discard-trial-confirm.html`, swap UC-127 A3's "contact Ikaro" message.

## 5. Data model

See `tenant-purge_DATA_MAP.md` for the per-context deletion map. Billing-owned changes this milestone:

- `billing.tenant_purge_jobs`: **no change** (reason CHECK already has `OPERATOR_REQUEST`).
- `billing.operator_audit.action` CHECK: add `DELETE_TENANT` and `DEACTIVATE_TENANT` (expand-only migration: drop + `ADD … NOT VALID` + `VALIDATE`, never edit a run migration; next free timestamp across all contexts — CLAUDE.md migrations rule).
- `billing.tenant_purge_steps.participant` CHECK already lists the nine participants; a later extra participant (custom hostnames, M17-S40) is an expand-only CHECK change.
- Index: the daily cron selects suspended tenants past the threshold; check that an existing `(status, suspended_at)` shape serves it, otherwise add a **standalone** index (a cross-tenant system job cannot use a `tenant_id`-first composite — CLAUDE.md §7).
- Growth: `tenant_purge_jobs`/`steps` are kept after completion as the erasure evidence (one row per tenant, small). Retention of that evidence is an open item (fiscal/LGPD accountability).

## 6. Prototype

`prototype/` covers the **new** operator screens only (the UC-141 discard page already exists in `journeys/manager/prototypes/billing/`): grid row actions and job-status states, deactivate dialog, typed-slug delete dialog, with loading, validation, submitting, error and success variants. Layout follows the nearest built sibling, `journeys/platform/prototypes/accounts/` (suspend/exempt screens use an action pane; the dialog variants here are the one departure: a typed-slug confirmation is a blocking confirmation, so it uses a dedicated page with the same action pane, not a modal, to stay consistent with `02-suspend.html`).

## 7. Non-Goals

- **No data export** before erasure (decision 4).
- **No slug quarantine** (decision 7): accepted impersonation/phishing window; revisit if a real incident occurs.
- **No deleting the provider customer or NFS-e** (decision 6): fiscal retention.
- **No partial/per-context erasure** (e.g. erase only bookings): a purge is whole-tenant.
- **No self-service full delete for a paying tenant**: UC-141 stays limited to never-paid trials; a paying tenant cancels (UC-133) and waits for the clock or asks the operator.
- **Not erased, documented as residual:** `shared.outbox`/`inbox` rows (in-flight purge events; swept after 14 days), database backups (7 days), GCS soft-delete (7 days), Cloud Logging, DLQ messages. Residual-data wording goes in the privacy/retention doc at promotion.
- **Custom hostnames (M17-S40, Cloudflare for SaaS)** are not built; when they ship they become a participant hook (a 10th step); not designed here.
- **Existing breach not fixed here:** `loyalty.balance_expiry_log` has no `tenant_id` (invariant 1); the purge works around it through a join, a separate TD may fix the table.

## 8. Open items (named owner)

1. **Fiscal retention years** for `charges` / `charge_lines` / `charge_tax_lines` (M28) and the NFS-e references — the accountant (same input as M26-S39 item 2). Until known, those rows are kept indefinitely.
2. **Tables created outside a `CREATE TABLE` migration statement** were not inventoried (the map derives from migrations); verify with a schema dump at story discovery.
3. **Late-event recreation test** — every consumer writing tenant data needs a "tenant exists" guard or the purge can be undone by an in-flight event; story discovery decides guard vs. a `tenants.status = PURGING` marker.
4. **Batch size and per-participant timeout** — tune at implementation with the largest staging tenant; keep each transaction under the 2 s lock-wait limit.
5. **Retention of `tenant_purge_jobs/steps`** as erasure evidence and what `last_error` may contain (no PII).
6. **M17-S51** depends on this map; its story text should point here at promotion.

## 9. Historical questions and decisions

### 2026-12-13 — Round 1 (framing)
| Question | Decision |
|---|---|
| Where does the discovery live? | New `docs/discovery/tenant-purge/` |
| M17-S51 (LGPD runbooks) data inventory vs M27's map | One data map, owned by M27; S51 reuses it |
| Operator-initiated deletion: allowed when? | Only after cancel or suspension (later widened by round 3 to include exempt tenants) |
| Offer an export before erasure? | No; the warning states the date and the reactivation option |

### 2026-12-13 — Round 2
| Question | Decision |
|---|---|
| How does a context delete a big tenant's data? | Bounded batches, resumable (avoids the 2 s lock-wait limit; re-run is a no-op) |
| What happens at the provider? | Cancel open charges, keep the provider customer (fiscal retention) |
| Slug reuse after purge | Release immediately (the 90-day quarantine recommended in discovery was declined; risk accepted, see Non-Goals) |
| A job exists and the manager pays | Purge wins; payment flagged for refund; `409 BILLING_PURGE_IN_PROGRESS` |

### 2026-12-13 — Round 3
| Question | Decision |
|---|---|
| Exempt tenants (non-Ikaro) | Operator may delete an exempt tenant directly; Ikaro's own tenant is never deletable |
| UC-142 emitter | Add an operator "Desativar tenant" action (calls `Tenant.deactivate()`, emits `TenantDeactivated`) |
| Prototype scope | Operator delete + deactivate dialogs and job status |

### Corrections to apply at promotion (not applied now)
- UC-132: remove the export mention from the warning wording.
- `docs/DATA_RETENTION_AND_PRIVACY.md` § "Planned: automated tenant erasure": replace with the data map and the residual-data list.
- UC-134 A7 / `docs/API_CONTRACTS.md`: add `BILLING_PURGE_IN_PROGRESS`, `TENANT_PURGE_NOT_ALLOWED`, `TENANT_PURGE_PROTECTED` with both locale entries and `docs/ERROR_CATALOG.md` rows.
- `docs/DOMAIN_EVENTS.md`: add `TenantPurgeCompleted`; mark the others implemented.
- `docs/DATABASE_SCHEMA.md`: `operator_audit.action` values.
- `docs/LOCK_CATALOG.md`: any new lock (the in-flight unique index plus a row lock on the job is the planned primitive).
- Infra: new topics/subscriptions → Foundation apply step; the cron `cron-billing-tenant-purge` is already catalogued? (verify at story discovery).
