# M27 — Tenant Purge and Discard

**Phase:** Post-launch lifecycle (slice G of the billing discovery; follows M26)
**Goal:** End a tenant. Build the durable, resumable, nine-participant purge that erases a tenant's data (daily automatic purge of a suspended tenant at 90/180 days, UC-132; the manager's discard of a never-paid trial, UC-141; the operator's delete, UC-147), the job progress and retry surface (UC-149), the seven-day warning, and the safety rules around it (the denial from the moment a purge is requested, no race with a payment or a reactivation, the late-event hardening). The daily cron stays paused until every participant ships.
**Depends on:** M26 (suspension, `GetTenantAccessUseCase`, the operator surface, the `billing.tenant_purge_*` tables and the `TENANT_PURGE_WARNING` template). M17-S51 (LGPD lifecycle runbooks) reuses this milestone's data map.
**Blocks:** M28 (Stripe / US) only softly: its BILLING step must keep `charge_tax_lines` (the data map already says so). Nothing else is gated on M27. Production activation of the cron is deferred with M26-S39 (no prod yet).
**Design rationale:** `docs/discovery/tenant-purge/tenant-purge.md` (+ `tenant-purge_DATA_MAP.md`, the per-context deletion map) — kept as the permanent *why*. Canonical docs: `docs/USE_CASES.md` UC-132, UC-134, UC-141, UC-147–UC-149; `docs/DOMAIN_MODEL.md` § Context 7: Billing Context; `docs/DOMAIN_EVENTS.md` § Billing Context Events; `docs/DATABASE_SCHEMA.md` § Schema: `billing`; `docs/LOCK_CATALOG.md` (B-R1, B-J1, B-I1); `docs/ERROR_CATALOG.md`; `docs/API_CONTRACTS.md`; `docs/DATA_RETENTION_AND_PRIVACY.md`; `docs/RUNBOOKS.md` § Billing "Purge". Journeys: `journeys/platform/accounts.md` (screens `08`–`10`), `journeys/manager/billing.md` (`10`–`10f`).

**Non-Goals**
- No data export before erasure (decision 4). No slug quarantine (decision 7). No refund tool (decision 8: a payment landing during a purge is returned by hand). Trial farming after a purge is an accepted risk (decision 11).
- No deleting the provider customer, paid payments or NFS-e (decision 6; the provider is a data processor).
- No partial or per-context erasure; no self-service full delete for a paying tenant (UC-141 stays limited to never-paid trials).
- No notification to a tenant's end customers that their data was erased.
- Not erased, documented as residual: `shared.outbox` / `shared.inbox` (swept after 14 days), database backups (7 retained), GCS soft-delete (7 days), Cloud Logging, DLQ messages, CDN caches, the kept Billing fiscal rows and `provider_events`.
- Custom hostnames (M17-S40) are a future tenth participant, not designed here.
- A tenant `isActive` flag no longer exists (removed by S03e); the suspension is the only access state.
- `loyalty.balance_expiry_log` has no `tenant_id` (an invariant 1 breach): the LOYALTY step works around it through a join (S09); fixing the table is a separate TD.
- Production activation: activation is staged (S25 and S25b); production is deferred with M26-S39.
- **No write fence.** A per-tenant write lock, an admitted-transaction runner, a detector over every transaction and upload/promotion tracking were designed as S03c and built (PR #933, closed unmerged 2026-12-15). They are not part of this milestone: see § Re-plan 2026-12-15.

**Known open items** (each named in the story that carries it; none is resolved by guesswork)
- **Fiscal retention years** for `charges` / `charge_lines` / `charge_tax_lines` and the NFS-e references — the accountant; kept indefinitely until known (S12).
- **Retention of `tenant_purge_jobs` / `tenant_purge_steps` as erasure evidence** — owner (S13: kept indefinitely until decided); **what `last_error` may contain** (no PII) — S15 carries only this second part.
- **LGPD data-subject erasure response time** the runbook promises — owner (S23 runbook; M17-S51).
- **PROVIDER retry count N** — resolved at M27-S11 discovery: 5 complete passes of 2, 4, 8 and 16 s, code constants (no env vars).
- **Batch size and time budget** — tune with the largest staging tenant in the S25 drill (decided at M27-S06 discovery: no staging tenant can be measured before all nine participants exist).
- **Operator accounts list**: the active-row "Isentar" action, copying the shipped shell (sidebar, bottom-nav) and the filter chips, pagination and `.acc-cols` grid into the new screens are recorded in `journeys/platform/accounts.md` and decided at story discovery (S19).
- **Whether an operator may delete an exempt tenant** (UC-147 allows it today) now that a purge needs 24 hours of suspension: this plan assumes the exemption is removed and the tenant suspended first, with no exempt shortcut. Confirmed by the owner on 2026-12-15.
- **The discard as a suspension** (S16b, S22): decided by the owner on 2026-12-15 (re-plan below). Who may undo a discard during its first 24 hours, and whether the suspension notifies anyone for a never-paid trial, are decided at S16b discovery.
- **Tables created outside a `CREATE TABLE` migration statement**: compare the data map against a schema dump (S06 adds a per-schema completeness guard; S13 owns the final check).
- Resolved in this milestone: the STORAGE owning context is Platform (S05), PROVIDER is Billing (S11), `provider_events` is kept (S12), the purge events live in `src/shared/purge/events/` (S02, verified there).

---

## Re-plan 2026-12-15 — purge only after 24 hours of suspension; no write fence

**Decision (owner, 2026-12-15).** A purge is requested only for a tenant that has been `SUSPENDED` for at least 24 hours: subscription `status = 'SUSPENDED'` and `suspended_at <= now - 24 h` (`PURGE_MIN_SUSPENSION_HOURS`, a code constant, not a tenant setting). The automatic selection already waits 90 or 180 days (UC-132), so the rule changes nothing there. It applies to the operator delete (UC-147, S17) and is checked by `RequestTenantPurgeUseCase` (S13) for every reason, with no exemption.

**Why this replaces S03c.** S03c serialized every tenant write against the purge request (a per-tenant advisory lock P-W1, an admitted-transaction runner over ~75 writers, an `architecture-check` detector, and a table tracking signed uploads and copies to a result). It guarded writes still in flight when a purge starts. After 24 hours of suspension nothing is in flight: a signed upload URL lives 15 minutes, a promotion copy runs for seconds, the access guard has denied the tenant's requests for a day (a `SUSPENDED` access answer is cached for 10 s), and the gated event bus skips the suspended-skipping handlers. The remaining writers (handlers declared `skipWhenSuspended: false`, redelivered events) are covered by S21's per-handler re-check. The cost of the fence was a 358-file change set, two Critical review findings about storage settlement and a lock port every future writer would have to use.

**Not covered by the 24 hours, and how each is handled:**
- **The manager's discard of a never-paid trial (UC-141, S16b).** The discard is a suspension, not a purge request: it suspends the tenant with the new reason `SELF_DISCARD` (a never-paid tenant already suspended for `NON_PAYMENT` or `CANCELED` keeps its original `suspended_at`), and the daily sweep (S22) requests the purge, reason `SELF_SERVICE_DISCARD`, once `suspended_at` is 24 hours old, with no warning e-mails. The ordinary suspension applies from the moment of the discard, so the rule needs no exemption and no start delay. A consequence the owner accepted: a visitor who discards to start again (UC-127 A3) can sign up again, and reuse the slug, only after the purge completes, about a day later.
- **A re-purge after a database restore (UC-150, dropped 2026-12-19).** No special path: the operator runs the ordinary delete (UC-147) for the restored tenant, so the same 24-hour suspension applies, and finds the affected tenants in the `tenant_purge_completed` log (see S13b).
- **An exempt or active tenant.** No shortcut: the operator removes the exemption and suspends the tenant, then waits 24 hours (open item above).

**Accepted residual risks.** (1) A `skipWhenSuspended: false` handler re-checks that the tenant is not purging and then writes; there is no lock between the two steps, so a write can land in a window of milliseconds after a participant finished. The participant's final-count verification and S21's re-check make this very unlikely; it is not impossible. (2) A write that reaches a stale instance after the denial is not expected: a `SUSPENDED` answer is cached for 10 s and the purge starts at least 24 hours later. (3) A provider charge-creation call in flight when the tenant is suspended ends within seconds, long before the PROVIDER step starts.

**What stays from the delivered stories:** the `purge_requested_at` column and its denial (S01, S03), the durable purge job and B-J1 (S02), the charge-selector exclusion and the payment-during-purge rule (S03b). S03d proposes removing the two in-flight fences S03b added around the provider call.

---

## Build order

The table, diagram and story dependencies use the original IDs. Build in wave order. Within each wave, follow the explicit dependencies and avoid parallel changes to shared files. S25b separates scheduled activation from the manual drill. S21 moves forward so the coordinator can rely on the late-event guard. Until S25, keep both schedulers paused.

**Common delivery rule.** For each story adding a subscription, regenerate the catalog in the same change, review the mixed application/infra plan, verify the deployed push subscription and its native inspection DLQ, and verify catalog-derived IAM after the Foundation apply. Check live state after merge wherever provisioning depends on main. No manual Terraform apply. Every new migration uses the next available timestamp and updates integration setup and the schema inventory.

| Story | Theme | Depends on |
|---|---|---|
| M27-S01 | `purge_requested_at` column, audit actions and purge error codes | — |
| M27-S02 | Purge job aggregate, repository, B-J1 lock and the purge events (incl. `TenantDeactivated`) | S01 |
| M27-S03 | Purge denial in the access decision, refusals and subscription batch reads | S01, S02 |
| M27-S03b | Billing job selectors and payment-during-purge rule | S03 |
| M27-S03d | Remove the in-flight fences S03b added and fix the stale wording in the delivered S01–S03b code (S03c was dropped) | S03b |
| M27-S03e | Remove the `TenantDeactivated` event and the `DEACTIVATE_TENANT` action that S16 would have used | S01, S02 |
| M27-S04 | Participant kit (shared eraser, handler base, completion publishing) | S02, S03, S03d |
| M27-S21 | Late-event hardening: handlers that run for a denied tenant must not recreate erased data | S03, S03d |
| M27-S13 | Purge coordinator: request, record steps, request the root, complete (UC-132) | S01, S02, S03, S04, S21 |
| ~~M27-S13b~~ | ❌ Dropped 2026-12-19: independent restore evidence (see its story) | S13 |
| M27-S15 | Failure recording, stall display and manual retry (UC-149) | S02, S03e, S04, S13 |
| M27-S05 | STORAGE participant: `IStorageService.deletePrefix` and the Platform-owned storage erasure (UC-132) | S02, S04, S15 |
| M27-S06 | BOOKING participant: erase the Booking context's tenant data in FK order (UC-132) | S02, S04, S15 |
| M27-S07 | CUSTOMER participant: erase the tenant's customers (UC-132) | S02, S04, S15 |
| M27-S08 | STAFF participant: erase the tenant's staff (UC-132) | S02, S04, S15 |
| M27-S09 | LOYALTY participant: erase loyalty data, including the `balance_expiry_log` that has no `tenant_id` (UC-132) | S02, S04, S15 |
| M27-S10 | NOTIFICATION participant: erase notification logs and tenant templates (UC-132) | S02, S04, S15 |
| M27-S11 | PROVIDER participant: cancel open charges at the payment provider, keep the provider customer (UC-132) | S02, S03, S03b, S04, S15 |
| M27-S12 | BILLING participant: anonymise the billing account and erase the registration, keep the fiscal rows (UC-132) | S01, S02, S04, S15 |
| M27-S14 | PLATFORM root step: data, tenant root and slug, last (UC-132, CAND-04) | S04, S13, S15 |
| ~~M27-S16~~ | ❌ Dropped 2026-12-19: the operator suspends instead (see its story) | S01, S02 |
| M27-S16b | Manager discards a never-paid tenant (UC-141) | S01, S13, S14, S15 |
| M27-S17 | Operator deletes a tenant (UC-147) | S01, S13, S16b |
| M27-S18 | BFF operator routes, the `purgeJob` list field, internal routes and CLI parity (UC-147, 149) | S15, S17 |
| M27-S19 | Operator screens: row actions, delete, purge progress and retry | S18 |
| M27-S20 | Manager discard page: "Descartar este teste" replaces the interim message (UC-141, UC-127 A3) | S16b |
| M27-S22 | Daily eligibility sweep and the seven-day warning | S13, S16b, S03, S15 |
| M27-S23 | Daily selection trigger, paused scheduler, alerts and runbooks (infra) | S15, S22 |
| M27-S24 | Spanning golden path: operator delete to erased tenant (UC-147, UC-132) | S05, S06, S07, S08, S09, S10, S11, S12, S13, S14, S15, S19, S20, S21, S22, S23 |
| M27-S25 | Staging manual activation (infra) | S23, S24 |
| M27-S25b | Enable automatic selection in staging after evidence review | S25 |

```mermaid
graph TD
  S01 --> S02
  S01 --> S03
  S02 --> S03
  S03 --> S03b
  S03b --> S03d
  S03d --> S04
  S03d --> S21
  S02 --> S04
  S03 --> S04
  S03 --> S21
  S01 --> S13
  S02 --> S13
  S03 --> S13
  S04 --> S13
  S21 --> S13
  S02 --> S15
  S04 --> S15
  S03e --> S15
  S01 --> S03e
  S02 --> S03e
  S13 --> S15
  S02 --> S05
  S04 --> S05
  S15 --> S05
  S02 --> S06
  S04 --> S06
  S15 --> S06
  S02 --> S07
  S04 --> S07
  S15 --> S07
  S02 --> S08
  S04 --> S08
  S15 --> S08
  S02 --> S09
  S04 --> S09
  S15 --> S09
  S02 --> S10
  S04 --> S10
  S15 --> S10
  S02 --> S11
  S03 --> S11
  S03b --> S11
  S04 --> S11
  S15 --> S11
  S01 --> S12
  S02 --> S12
  S04 --> S12
  S15 --> S12
  S04 --> S14
  S13 --> S14
  S15 --> S14
  S01 --> S16b
  S13 --> S16b
  S14 --> S16b
  S15 --> S16b
  S01 --> S17
  S13 --> S17
  S16b --> S17
  S15 --> S18
  S17 --> S18
  S18 --> S19
  S16b --> S20
  S13 --> S22
  S16b --> S22
  S03 --> S22
  S15 --> S22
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
  S25 --> S25b
```

## Wave 0 — Foundations

### M27-S01 — `purge_requested_at` column, audit actions and purge error codes ✅ Done

**2026-12-19:** the `DEACTIVATE_TENANT` audit action added here is removed again by M27-S03e (S16, its only writer, was dropped).

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/DATABASE_SCHEMA.md` § Global Standards + `billing.subscriptions` + `billing.operator_audit`; `docs/ENGINEERING_RULES_BACKEND.md` § Adding a CHECK constraint to an existing table with live rows; `docs/ENGINEERING_RULES_SHARED.md` § Adding a new error — checklist; `docs/ERROR_CATALOG.md` § Code Origins
**Dependencies:** none
**Pattern:** expand-only migration; aggregate prop + `requestPurge(now)` (state only, no orchestration); typed domain errors mapped in `billing-error.mapper.ts`.

**Description:** The single denormalized fact "a purge was requested" (decision D22) plus the vocabulary the later stories need. No behavior reads the column yet (S03 does).

**Steps:**
1. Migration `1748500000053-AddPurgeRequestedAtToSubscriptions`: `ALTER TABLE billing.subscriptions ADD COLUMN purge_requested_at timestamptz NULL`; partial standalone index `IDX_billing_subscriptions_purge_requested_at ON (purge_requested_at) WHERE purge_requested_at IS NOT NULL` (cross-tenant cron/batch reads have no `tenant_id`).
2. Same migration: replace `CHK_billing_operator_audit_action` with `DELETE_TENANT`, `DEACTIVATE_TENANT` added, as `DROP` + `ADD … NOT VALID` + separate `VALIDATE CONSTRAINT` (pattern of `1748500000042`). Expand only. `down()` (decided at discovery): `DELETE FROM billing.operator_audit WHERE action IN ('DELETE_TENANT','DEACTIVATE_TENANT')`, then restore the four-action CHECK (`DROP` + `ADD … NOT VALID` + `VALIDATE`), then drop the index and the column. It destroys those audit rows on rollback, which the user accepted; the migration comment says so and does not claim low-lock behaviour (`migrationsTransactionMode "all"` holds the lock to commit; the table is tiny).
3. `OPERATOR_AUDIT_ACTIONS` gains the two values; `operatorAuditToDomain` already tolerates a payload with no extra keys — add the `{}` payload test.
4. `Subscription` aggregate: `purgeRequestedAt` prop/getter, `requestPurge(now)` (idempotent no-op when already set; throws nothing). Mapper, entity, `SubscriptionCacheRecord`, builders.
5. Error codes `BILLING_PURGE_IN_PROGRESS`, `BILLING_PURGE_NOT_ALLOWED` (409) and `BILLING_PURGE_PROTECTED` (403) in `@ikaro/types` `BillingErrorCode`, both `errors.json` files, typed domain errors, mapper branches (the two 409 codes map to 409, `BILLING_PURGE_PROTECTED` to 403). `docs/ERROR_CATALOG.md` § Code Origins: move the three codes from "planned" to "shipped".

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration:** `1748500000053`. **i18n keys:** the three codes in `errors.json` (both locales). **Env vars / flags:** none.

**Files to create/modify (locked at discovery, 2026-12-14):**
- `apps/backend/src/contexts/billing/infrastructure/migrations/1748500000053-AddPurgeRequestedAtToSubscriptions.ts` (create)
- `apps/backend/src/test/integration-global-setup.ts` (import + migrations array entry after `…052`)
- `apps/backend/eslint.config.js` (`PERSISTENCE_BYPASS_IGNORES` entry after `…052`; `docs/DEFINITION_OF_DONE.md`, the new-migration checklist item)
- `apps/backend/src/contexts/billing/domain/subscription.types.ts` (`purgeRequestedAt: Date | null` in `SubscriptionProps`)
- `apps/backend/src/contexts/billing/domain/subscription.aggregate.ts` (field, constructor line, `baseProps` null, getter, `requestPurge(now)`)
- `apps/backend/src/contexts/billing/infrastructure/entities/subscription.entity.ts`
- `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-subscription.mapper.ts` (`subscriptionToDomain`, `subscriptionToEntity` **and `subscriptionUpdateSet`**: an omitted column is never persisted)
- `apps/backend/src/contexts/billing/infrastructure/repositories/caching-subscription.repository.ts` (`SubscriptionCacheRecord`, `toCacheRecord`, `toDomain`)
- `apps/backend/src/contexts/billing/domain/operator-audit.ts` (`OPERATOR_AUDIT_ACTIONS`)
- `apps/backend/src/contexts/billing/domain/errors/purge.errors.ts` (create: `PurgeInProgressError`, `PurgeNotAllowedError`, `PurgeProtectedError`)
- `apps/backend/src/contexts/billing/infrastructure/http/billing-error.mapper.ts` (a `mapPurgeRefusal` helper; `mapBillingError` reached 41 lines against the 40-line cap, so the `ExemptProtectedError` 403 branch moved into a `mapOperatorRefusal` helper that also calls `mapPurgeRefusal`)
- `packages/types/src/error-codes.ts`, `packages/i18n/locales/{en,pt-BR}/errors.json`
- `apps/backend/src/test/builders/billing/subscription.builder.ts`, `subscription-entity.builder.ts` (default `null` + `withPurgeRequestedAt()`)
- Specs: `purge.errors.spec.ts` (new, added at `/pre-pr`: pins each error's wire code and name), `subscription.aggregate.spec.ts`, `operator-audit.spec.ts`, `typeorm-operator-audit.repository.spec.ts`, `billing-error.mapper.spec.ts`, `typeorm-subscription.mapper.spec.ts`, `caching-subscription.repository.spec.ts`, `typeorm-subscription.repository.integration.spec.ts`, `typeorm-operator-audit.repository.integration.spec.ts`
- Docs: `docs/DATABASE_SCHEMA.md` (migration entry `3h`, the `operator_audit.action` lines: `RETRY_PURGE` arrives with S15, drop the "planned" wording on the column), `docs/DOMAIN_MODEL.md` (`requestPurge(now)` in the Subscription method list), `docs/ERROR_CATALOG.md` (the trio from "planned" to "shipped", lines 112 and 116)
- Verify-only: `apps/web/shared/lib/i18n/error-codes-exhaustiveness.spec.ts` (runs unchanged), `docs/API_CONTRACTS.md` (no route returns the codes yet), `packages/architecture-check/architecture-policy.json` (no `error-mapper-coverage` exception needed)

**Acceptance criteria — product:** none user-visible; the column and codes exist and nothing changes for any tenant.
**Acceptance criteria — technical:**
- Unit (`subscription.aggregate.spec.ts`): `requestPurge(now)` sets `purgeRequestedAt`; a second call with a later `now` keeps the first timestamp and raises no event; it sets and throws nothing on an exempt, a TRIALING and a SUSPENDED subscription; it changes no other field (status, `suspendedAt`, `exempt`, items). `Subscription.requestPurge()` lives here only: S13 consumes it and does not re-test set-once.
- Unit (`operator-audit.spec.ts`): `OperatorAudit.record` accepts `DELETE_TENANT` and `DEACTIVATE_TENANT`. Unit (`typeorm-operator-audit.repository.spec.ts`): a `{}` payload reconstitutes with `reason: ''` and `details: {}`.
- Unit (`billing-error.mapper.spec.ts`): `PurgeInProgressError` → 409 `BILLING_PURGE_IN_PROGRESS`; `PurgeNotAllowedError` → 409 `BILLING_PURGE_NOT_ALLOWED`; `PurgeProtectedError` → 403 `BILLING_PURGE_PROTECTED` (not 409).
- Unit (`typeorm-subscription.mapper.spec.ts`, `caching-subscription.repository.spec.ts` case "reproduces the aggregate exactly through the cache record"): a set and a null `purgeRequestedAt` round-trip through the entity mapper and the cache record.
- Integration (`typeorm-subscription.repository.integration.spec.ts`): `save()` after `requestPurge` writes `purge_requested_at`, a re-read returns it, and a later unrelated `save()` does not clear it (pins `subscriptionUpdateSet`); `IDX_billing_subscriptions_purge_requested_at` exists as a partial index on `(purge_requested_at) WHERE purge_requested_at IS NOT NULL`.
- Integration (`typeorm-operator-audit.repository.integration.spec.ts`): `DELETE_TENANT` and `DEACTIVATE_TENANT` insert; the old four still insert; an unknown value is still rejected by `CHK_billing_operator_audit_action`; `pg_constraint.convalidated` is true for it. This replaces "migration applies on a populated table" (decided at discovery: no committed migration spec, `docs/ENGINEERING_RULES_TESTING.md` § Migration specs; the CI migration run over the built schema is the check).
- Tenant isolation (same integration spec, beside "never returns another tenant's subscription"): tenant A marked, tenant B's subscription reads `purgeRequestedAt = null`, and reading A's tenant id with B's returns nothing.
- Exhaustiveness: `apps/web` error-code exhaustiveness spec green (both locales carry the three codes).
- Coverage ≥ 80% on changed code; `tsc --noEmit` clean; `pnpm architecture-check` green (builder defaults, error-mapper coverage).

**Resolved during story-discovery (2026-12-14):**
- **Pattern:** none beyond plain composition: one aggregate method (copy of `confirmPlan(now)`, minus the throw), the existing column set of `purgeWarning30SentAt`, and the Billing mapper's per-group helper pattern (`mapPurgeRefusal`). Force: one more nullable fact on an aggregate that already carries three; no new abstraction.
- **Decisions:** 1. Error copy → neutral sentences (decided by: user). pt-BR / en: `BILLING_PURGE_IN_PROGRESS` "Esta conta está em processo de exclusão e não pode ser alterada." / "This account is being deleted and cannot be changed."; `BILLING_PURGE_NOT_ALLOWED` "Esta ação não é permitida para esta conta no estado atual." / "This action is not allowed for this account in its current state."; `BILLING_PURGE_PROTECTED` "Esta conta é protegida e não pode ser excluída nem desativada." / "This account is protected and cannot be deleted or deactivated." Page-specific hints belong to the S19/S20 screens. 2. `down()` deletes the two new action rows, then narrows the CHECK (decided by: user, against the author's recommendation of a refusing guard; it destroys audit rows on rollback, accepted). 3. Upgrade proof → schema assertions on the built schema only, relying on the CI migration run; no real-environment populated-table check (decided by: user). 4. `RETRY_PURGE` is not added here: S15 adds it in its own migration (evidence: this file, S15 "New migration" line; `docs/DATABASE_SCHEMA.md` is corrected to say so). 5. Reviewer's CHECK-lock concern (under `migrationsTransactionMode "all"` the lock is held to commit): rejected with evidence: `docs/ANTI_PATTERNS.md` prescribes the same-file `NOT VALID` + `VALIDATE` split, `1748500000009`'s comment keeps the policy, `…042` is the precedent, the table is tiny; the migration comment makes no low-lock claim. 6. No cache-record defensive default: the cache is the in-process store (`app.module.ts:48`), so a deploy leaves no old record (evidence: author).
- **Design review:** `Subscription.requestPurge(now)`: state-only method persisted by the normal `save()` (rejected: a repository-level `UPDATE`, which would put a business fact in an adapter); no new port, existing `ISubscriptionRepository` chain carries the column; likely next changes: S03 reads it (no change here), a future "restore clears the mark" is one aggregate method plus one mapper line (not planned: DOMAIN_MODEL says never cleared). Errors in a new `purge.errors.ts` because `billing-domain.error.ts` is at its file budget. Not a hot path.
- **Out of scope / Non-goals:** nothing reads the column (S03); no `RETRY_PURGE` (S15); no route, event, handler, UI, flag or Terraform; no cache-record versioning; no committed migration spec.
- **Independent review:** Codex via `/external-review`, 2 rounds, final VERDICT `CHANGES_REQUESTED` (critical 0, important 1: carry the user's answers into the contract, which this block does; minor 1: add `typeorm-operator-audit.repository.spec.ts`, accepted). Round 1 `BLOCKED_NEEDS_DECISION`: three Important findings, two settled by the user's answers, one rejected with evidence (decision 5).
- **Not verified:** whether CI fails after the `max-lines-aggregate` exception's `reviewBy` (2026-12-31) for `subscription.aggregate.ts`; the exact line count of `mapBillingError` against the 40-line function cap (the helper is planned regardless); the upgrade of an already populated `billing.operator_audit` and the execution of `down()` are not exercised by any test (user decision 3).

---

### M27-S02 — Purge job aggregate, repository, B-J1 lock and the purge events (incl. `TenantDeactivated`) ✅ Done

**2026-12-19:** the `TenantDeactivated` class, builder, audit-log line and Pub/Sub catalog entry built here are removed by M27-S03e (S16, its only emitter, was dropped).

**Agent:** backend-ts + devops
**Complexity:** L
**Docs to load:** `docs/DOMAIN_MODEL.md` (purge job); `docs/DOMAIN_EVENTS.md` (purge events, `TenantDeactivated`); `docs/LOCK_CATALOG.md` § The order locks are taken in; `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers, § Choosing a race-condition primitive; `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors; `infra/terraform/README.md` row "A new Pub/Sub topic … + its app code"
**Dependencies:** M27-S01
**Pattern:** plain aggregate (no `AggregateRoot`: the coordinator, S13, publishes through `IOutboxPublisher`) + repository port + TypeORM adapter + `InMemory` twin; B-J1 is `findByIdForUpdate`; events extend `DomainEvent`, published later through the outbox. **Event home (decided, 2026-12-14):** the three events every participant imports (`TenantPurgeRequested`, `TenantPurgeContextCompleted`, `TenantPurgeRootRequested`) live in `apps/backend/src/shared/purge/events/`, one shared class each, so no participant story needs a `permittedEdges` entry; `TenantPurgeWarning` stays in Billing (only Billing publishes it; Notification consumes it through the existing billing-event `permittedEdges` precedent, S22) and `TenantDeactivated` lives in Platform.

**Description:** `TenantPurgeJob` (+ `TenantPurgeStep`) over the **existing** `billing.tenant_purge_jobs` / `tenant_purge_steps` tables (created by migration `1748500000039`, `apps/backend/src/contexts/billing/infrastructure/migrations/1748500000039-CreateBillingSchema.ts`: the reason CHECK already has `OPERATOR_REQUEST`, the status CHECK has `REQUESTED/IN_PROGRESS/FAILED/COMPLETED`, the partial unique index B-Q1 `UQ_billing_tenant_purge_jobs_in_flight` is `WHERE status <> 'COMPLETED'`, the step table has `metadata JSONB`). **No migration is needed.** Statuses move `REQUESTED → IN_PROGRESS → COMPLETED`, with `REQUESTED | IN_PROGRESS → FAILED → IN_PROGRESS`. A tenant normally has one job (a second request is refused once `purge_requested_at` is set), so the repository defines "latest" as the newest `(requested_at, id)`. Nothing creates a job, publishes an event or reads the aggregate yet: S13 (coordinator, creation under B-R1), S15 (failure recording, the retry use case) and S04 (participant kit) consume it.

**Steps:**
1. **Shared event home: verified at discovery (2026-12-14).** (a) The catalog generator (`packages/infra-scripts/src/pubsub-catalog.ts`) reads `<Class>.name` syntactically from the `subscribe()` call, so a shared event gets its topic; (b) `src/shared/` is importable by every context (`docs/REPOSITORY_STRUCTURE.md` § Context isolation rule), confirmed again by `pnpm dep-cruise` at implementation; (c) the `purge/` carve-out is already in `docs/REPOSITORY_STRUCTURE.md` § Shared folder (verify-only). `domain-event-audit-coverage` scans only `contexts/*/domain/events/*.event.ts`, so it does **not** protect the three shared events: the pin is the `EVENT_BUILDERS` map in `billing-audit-log.handler.spec.ts`, extended with every purge event the handler subscribes. If `dep-cruise` rejects the import, fall back to Billing-owned classes plus one `permittedEdges` entry per participant handler (precedent: `TenantProvisioned`) and record the change in S04/S05–S12.
2. `shared/purge/purge-participants.ts`: the nine participants as one `PURGE_PARTICIPANTS` const + `PurgeParticipant` type (the only TS copy; the CHECK in migration 039 is the DB copy, proven equal by an integration round trip). `PurgeJobStatus` lives in the Billing domain beside the aggregate (`tenant-purge-job.types.ts`); `PurgeReason` shipped in `shared/purge/purge-reason.ts` instead, because the shared `TenantPurgeRequested` event needs it and `shared/` cannot import a context (PR #928).
3. Aggregate and step. `TenantPurgeJob.create(...)` (REQUESTED), `reconstitute(...)`, `recordStep(participant, now, { counts, metadata? })` returning `{ recorded, rootRequestDue, completed }`, `markFailed(lastError, now)`, `retry(now)` (bare `FAILED → IN_PROGRESS`, no audit, no event: S15 owns the retry use case). Rules: a duplicate participant, any step while `FAILED` or `COMPLETED`, and PLATFORM before the eight others return `recorded: false` and change nothing; the first recorded step moves `REQUESTED → IN_PROGRESS`; `rootRequestDue` is true only on the call that records the 8th distinct non-PLATFORM step; PLATFORM's recorded step (all eight present) moves to `COMPLETED` and sets `completedAt`; an illegal transition throws `IllegalPurgeJobTransitionError` (code `BILLING_CONCURRENT_MODIFICATION`, like `IllegalChargeTransitionError`); an unknown participant, `counts` that are not non-negative safe integers, or `metadata` that is not a plain object throws `PurgeJobInvariantError` (domain-only, a programming-contract guard, an `architecture-policy.json` `error-mapper-coverage` exception with `owner: billing`, `reviewBy: 2026-12-31`, copying `ChargeInvariantError`). Newly recorded steps sit in a pending list the repository drains (Booking's `saveAll` pattern); the step stores `counts` and `metadata` separately and the mapper persists the one JSONB column as **`{ counts, metadata }`** (nested, decided at discovery; no `metadata` key when none), reading a null JSONB back as `counts = {}`, `metadata = null`.
4. Repository port `ITenantPurgeJobRepository` (`TENANT_PURGE_JOB_REPOSITORY`: `findLatestByTenant`, `findByIdForUpdate` = B-J1 (throws outside a transaction, like `findByIdForUpdate` on `IChargeRepository`), `save`) with `TypeOrmTenantPurgeJobRepository` and an `InMemory` twin; entities registered; `save()` is `UPDATE … WHERE tenant_id AND id` with **no optimistic version** (the table has no `version` column; B-J1 is the primitive), inserts new steps with `orIgnore` (first result wins; precedent `typeorm-balance-expiry-log.repository.ts`), and maps the B-Q1 unique violation to `PurgeInProgressError`. `docs/LOCK_CATALOG.md`: B-J1 entry updated, § 3.1 row split (S02 owns the repository-level serialization test; the "exactly one `TenantPurgeRootRequested` published" scenario moves to a row S13 owns).
5. Events: `TenantPurgeRequested { purgeJobId, reason }`, `TenantPurgeContextCompleted { purgeJobId, participant, completedAt, counts, metadata? }` (`metadata` is an optional free-form plain object defined by each participant story: S11 sets `{ warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds }`; Billing stores `{ counts, metadata }` in `tenant_purge_steps.metadata`), `TenantPurgeRootRequested { purgeJobId }` (shared home); `TenantPurgeWarning { subscriptionId, daysBefore, purgeAt, suspensionReason, recipientEmail }` (`noticeId` and `suspendedAt` were built in S02 and are removed by S22) (Billing; instants are ISO strings and `recipientEmail` is `string | null`, as in `SubscriptionCancelled`); `TenantDeactivated { deactivationId }` (Platform; class only, dropped with S16 and removed by S03e). One `subscribe(<Event>.name, …, LogDomainEventUseCase.CONSUMER_NAME, { skipWhenSuspended: false })` per event in `BillingAuditLogHandler` / `PlatformAuditLogHandler`.
6. Regenerate `infra/terraform/pubsub-catalog.json` (five new topics, each with consumer `audit-log`).

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration:** none. **i18n / env / flags:** none.

**Files to create/modify (locked at discovery, 2026-12-14):**
- `apps/backend/src/shared/purge/purge-participants.ts` (+ spec pinning the nine, in CHECK order); `apps/backend/src/shared/purge/events/{tenant-purge-requested,tenant-purge-context-completed,tenant-purge-root-requested}.event.ts` (+ one `.event.spec.ts` each) (create)
- `apps/backend/src/contexts/billing/domain/events/tenant-purge-warning.event.ts` (+ spec), `apps/backend/src/contexts/platform/domain/events/tenant-deactivated.event.ts` (+ spec) (create)
- `apps/backend/src/contexts/billing/domain/{tenant-purge-job.aggregate,tenant-purge-job.types,tenant-purge-step}.ts` (+ specs) (create)
- `apps/backend/src/contexts/billing/domain/errors/purge.errors.ts` (+ `purge.errors.spec.ts`) (modify: `IllegalPurgeJobTransitionError`, `PurgeJobInvariantError`); `apps/backend/src/contexts/billing/infrastructure/http/billing-error.mapper.ts` (+ `.spec.ts`) (modify: extend the existing `IllegalChargeTransitionError ||` condition; no new branch, the function is at its 40-line budget); `packages/architecture-check/architecture-policy.json` (modify: the `PurgeJobInvariantError` exception)
- `apps/backend/src/contexts/billing/application/ports/tenant-purge-job-repository.port.ts` (create)
- `apps/backend/src/contexts/billing/infrastructure/entities/{tenant-purge-job,tenant-purge-step}.entity.ts` (create, existing columns only); `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-tenant-purge-job.{repository,mapper}.ts` (+ unit specs, `typeorm-tenant-purge-job.repository.integration.spec.ts`, `typeorm-tenant-purge-job.repository.lock.integration.spec.ts`) (create)
- `apps/backend/eslint.config.js` (modify: the repository path in the reviewed-persistence list beside `typeorm-operator-audit.repository.ts`)
- `apps/backend/src/contexts/billing/infrastructure/events/billing-audit-log.handler.ts` (+ spec), `apps/backend/src/contexts/platform/infrastructure/events/platform-audit-log.handler.ts` (+ spec) (modify)
- `apps/backend/src/contexts/billing/billing.module.ts` (modify: `TypeOrmModule.forFeature` entities, `{ provide: TENANT_PURGE_JOB_REPOSITORY, useClass }`); `apps/backend/src/contexts/platform/platform.module.ts` (verify-only: the audit handler is already provided)
- `apps/backend/src/test/repositories/billing/in-memory-tenant-purge-job.repository.ts`; `apps/backend/src/test/builders/billing/{tenant-purge-job,tenant-purge-job-entity,tenant-purge-step-entity,tenant-purge-warning-event}.builder.ts`; `apps/backend/src/test/builders/shared/{tenant-purge-requested,tenant-purge-context-completed,tenant-purge-root-requested}-event.builder.ts`; `apps/backend/src/test/builders/platform/tenant-deactivated-event.builder.ts`; the three `index.ts` barrels (create/modify; date defaults relative to `Date.now()`)
- `apps/backend/src/test/integration-global-setup.ts` (modify: register both entities)
- `infra/terraform/pubsub-catalog.json` (generated: `pnpm --filter @ikaro/infra-scripts run pubsub-catalog`)
- Docs: `docs/LOCK_CATALOG.md`; `docs/DATABASE_SCHEMA.md` (the intro line "the coordinator that writes them is M27" and the step `metadata` column wording); `docs/DOMAIN_EVENTS.md` (the five headings `TenantDeactivated`, `TenantPurgeWarning`, `TenantPurgeRequested`, `TenantPurgeContextCompleted`, `TenantPurgeRootRequested`: "class built M27-S02, emitter S22/S13"); `docs/DOMAIN_MODEL.md` (§ TenantPurgeJob "entity and repository are built by M27"); `docs/BOUNDED_CONTEXTS.md` (`TenantPurge*` "unbuilt" in the Billing diagram)
- Verify-only: `docs/REPOSITORY_STRUCTURE.md`, `packages/architecture-check/src/detectors/domain-event-audit-coverage.ts` (scope), no `.http` file (no route)

**IAM / permissions:** Terraform's Pub/Sub module provisions topics and subscriptions from the catalog. Foundation applies derived grants. Verify each new subscription in the story that registers its handler.
**Live-verification check (post-merge: nothing exists to check until the Foundation apply dispatches from `main`):** the `foundation-deploy.yml` apply run (`apply=true`) shows `Creation complete` for each new IAM member in staging and prod; then `gcloud pubsub topics get-iam-policy projects/<project>/topics/ikaro-TenantPurgeRequested` (and the other four) lists the workload service account as publisher, and each `ikaro-<Event>-audit-log` subscription (and its `-dlq` topic) exists, for all five events.
**PR sequence:** one PR (app + `pubsub-catalog.json`, label `infra-app-mix-ok`, created with `gh pr create --label infra-app-mix-ok`), then dispatch `foundation-deploy.yml` with `apply=true` from `main`, then the live check above.

**Acceptance criteria — product:** none user-visible.
**Acceptance criteria — technical:**
- Unit (`tenant-purge-job.aggregate.spec.ts`):
  - [ ] every legal transition; every illegal one throws `IllegalPurgeJobTransitionError`, including `retry()` from REQUESTED / IN_PROGRESS / COMPLETED and `markFailed` from COMPLETED / FAILED
  - [ ] named negative guarantee `completed_job_never_moves_back`
  - [ ] a duplicate participant returns `recorded: false` and keeps the first counts; steps while FAILED or COMPLETED and PLATFORM before the eight others are not recorded
  - [ ] `rootRequestDue` is true exactly once, on the 8th distinct non-PLATFORM step, in any order across all nine participants (7th, 9th and a replay are false); PLATFORM's step completes the job
  - [ ] an unknown participant, negative or fractional `counts`, and array or scalar `metadata` throw `PurgeJobInvariantError`
- Unit (other): `typeorm-tenant-purge-job.mapper` spec (nested `{ counts, metadata }` round trip; null JSONB reads back as `counts = {}`, `metadata = null`); in-memory twin spec (B-Q1 `PurgeInProgressError`, allowed after COMPLETED); one spec per event (envelope and exact data keys); `billing-audit-log.handler.spec.ts` and `platform-audit-log.handler.spec.ts` (each new event subscribed with the literal option and reaches `LogDomainEventUseCase`); `purge.errors.spec.ts` (both new errors); `billing-error.mapper.spec.ts` (`IllegalPurgeJobTransitionError` → 409 `BILLING_CONCURRENT_MODIFICATION`); repository unit spec (`findByIdForUpdate` outside a transaction throws).
- Integration (`typeorm-tenant-purge-job.repository.integration.spec.ts`):
  - [ ] B-Q1 rejects a second in-flight row for a tenant with `PurgeInProgressError` and allows a new row after `COMPLETED`
  - [ ] "latest" = newest `(requested_at, id)` with two rows for one tenant, including an equal `requested_at` broken by id
  - [ ] all 9 participants, 3 reasons and 4 statuses persist and reload; an unknown participant is rejected by the CHECK
  - [ ] a status-only `save()` persists `FAILED`, `COMPLETED`, `completed_at`, `last_error` and `FAILED → IN_PROGRESS`
  - [ ] a step saved twice is inserted once and the first counts win (mutation-checked: a plain insert instead of `orIgnore` fails it)
  - [ ] `findByIdForUpdate` for a missing job inside a transaction returns `null`
- Integration, lock (`typeorm-tenant-purge-job.repository.lock.integration.spec.ts`, its own tenant): two concurrent transactions `findByIdForUpdate` + `recordStep` + `save` serialize with no lost update (mutation-checked: a non-locking read fails it).
- Tenant isolation (same integration spec): tenant B never reads tenant A's job through `findLatestByTenant` or `findByIdForUpdate(B, A.id)` (`null`); a step carrying tenant B and job A violates the composite FK.
- Detectors/CI: the regenerated `pubsub-catalog.json` lists a topic for each of the five events; `lock-catalog-coverage`, `pnpm dep-cruise`, `error-mapper-coverage` and `pnpm architecture-check` green.
- E2E: none (no route, no UI).
- [ ] Coverage ≥ 80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-14):**
- **Pattern:** plain aggregate + repository port/adapter/in-memory twin, no named GoF pattern. Force: one durable coordinator record whose concurrency primitive is the row lock B-J1 (a creation race is S13's).
- **Decisions:** 1. Aggregate does not raise events; S13 publishes through `IOutboxPublisher` (decided by: evidence, S13 "Request", S04 `TenantPurgeCompletionPublisher`, `docs/DOMAIN_EVENTS.md` `TenantPurgeRequested` Trigger; reviewer agreed). 2. Row lock only, no optimistic version (evidence: no `version` column in migration 039:379-390, story says no migration). 3. `recordStep` returns `{ recorded, rootRequestDue, completed }`; the aggregate decides readiness (evidence: this story's AC; reviewer agreed). 4. Steps are ignored in FAILED/COMPLETED, premature PLATFORM and duplicates (evidence: S13 "Steps", S15 "Late completions for FAILED are replayed on retry"). 5. The aggregate validates participant, counts and metadata shape and throws `PurgeJobInvariantError` (decided by: user). 6. Step JSONB is nested `{ counts, metadata }`, not flat `{ counts, ...metadata }` (decided by: user, against the then-documented flat wording: S02 step 3, S04 and two docs are corrected in this change). 7. `metadata` is a free-form plain object, no allowlist (decided by: user). 8. `IllegalPurgeJobTransitionError` reuses `BILLING_CONCURRENT_MODIFICATION` (evidence: `IllegalChargeTransitionError`, S15 expects 409 on a non-FAILED retry). 9. The B-Q1 loser maps to `PurgeInProgressError` in the repository (evidence: `UQ_billing_charges_period` → `ChargeAlreadyExistsError`). 10. Live check moves post-merge (4l). 11. Reviewer's claim that Booking's pending-transitions precedent does not exist: rejected with evidence (`typeorm-booking-status-transition.repository.ts` `saveAll` exists); Loyalty is cited for `orIgnore`.
- **Design review:** `TenantPurgeJob`: port `ITenantPurgeJobRepository` → `TypeOrmTenantPurgeJobRepository`; second adapter `InMemoryTenantPurgeJobRepository`; provided by `billing.module.ts` with `useClass`; likely next changes: S15 a `restartProgress` method (aggregate), a tenth participant (one constant, a CHECK migration, one handler). Not a hot path.
- **Out of scope / Non-goals:** job creation, the coordinator and the step-recording use case (S13); denial and refusals (S03); failure recording, the retry use case and the retry audit (S15); the participant kit (S04); `@ikaro/types` mirror of participant/reason/status and its `closed-enum-registry` pair (S18); the `TenantDeactivated` emitter (S16) and `TenantPurgeWarning` emitter (S22); any route, UI, migration, flag or i18n.
- **Independent review:** Claude fallback (Codex hit its usage limit; Claude ran through the user's token file) via `/external-review`, 3 rounds (1 full, 2 delta, 1 delta after the user's answers), final VERDICT `CHANGES_REQUESTED` (critical 0; round 3 important 2, both draft-consistency, accepted by writing this contract fresh with the nested model only); disagreement: one (decision 11), settled by evidence.
- **Not verified:** `pnpm dep-cruise` acceptance of `contexts/billing/domain` importing `shared/purge/`; `aggregate-primitive-vo` on the new aggregate's prop names; whether `mapBillingError` still fits its 40-line cap after the extended condition; live Foundation/IAM/Pub-Sub state (post-merge only).

---

### M27-S03 — Purge denial in the access decision, refusals and subscription batch reads ✅ Done

**Agent:** backend-ts
**Complexity:** L
**Docs to load:** `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement; `docs/USE_CASES.md` UC-134, UC-142; `docs/DOMAIN_MODEL.md` access paragraph; `docs/BOUNDED_CONTEXTS.md`
**Dependencies:** M27-S01, M27-S02 (the refusals read the job state through `ITenantPurgeJobRepository`)
**Pattern:** Billing owns the decision. The BFF forwards it. Plain extension of the existing access use case plus one shared refusal helper; no new abstraction. The authoritative, uncached, fail-closed purge read (the current guard and event gate fail open on lookup error, and a cached operational entry survives 300 s on another instance) was dropped with S03c (2026-12-15): S03 ships the decision, the refusals and the batch reads, and makes no claim of race safety; the purge rule covers the window instead (§ Re-plan 2026-12-15). Preserve ordinary access behaviour when the absence of a purge is established.

**Description:**
1. A subscription with `purge_requested_at` set returns `{status:'SUSPENDED', suspensionReason:null, operational:false, features:[], purging:true}`; never throws. `evaluateTenantAccess` treats `purging` as denied under every policy (`MANAGER_BILLING`, `AUTHENTICATED`, `EVERYONE` included). `entitledAt` → `[]`; `entitlementEndsAt`/`bookableUntil` → null.
2. After the root is deleted, a customer session gets `403 TENANT_SUSPENDED` from the guard (never 500, never fail-open).
3. Guard precedence: an already denied manager session gets `403 TENANT_SUSPENDED` before the command. The following domain conflicts apply to requests admitted before a race or separately authorised operator routes. Reactivate, unsuspend and payment-link creation refuse on `purge_requested_at` (`409 BILLING_PURGE_IN_PROGRESS` while a job is in flight or `FAILED`; once the job is `COMPLETED` the code is `409 BILLING_REACTIVATE_NOT_ALLOWED` on reactivate and `409 BILLING_PURGE_IN_PROGRESS` is not used again — unsuspend and payment-link, which are not the reactivate route, answer the same `BILLING_REACTIVATE_NOT_ALLOWED` for a purged tenant). The job read happens on the refusal path only. The refusal runs first in each use case (payment-link: before the charge lookup and before the paid / usable-link early returns, so a marked tenant never receives a link). The post-provider fences (the READY write under B-R1, D26, and the payment-link `store()` write) are S03b's, not S03's: a pre-call refusal does not make a provider call already in flight race-safe.
4. Subscription batch reads: on `ISubscriptionRepository`, `listSuspendedTenantIds` (`buildSuspendedIdsQuery` filters `status = 'SUSPENDED'`) and `findTenantIdsNotEntitledTo` must **include** marked tenant IDs regardless of status or entitlement (`OR purge_requested_at IS NOT NULL`). These are exclusion sets consumed by `TenantJobRunner` and published hotsite filtering. Jobs using `includingSuspended` or encountering failed batch reads rely on the purge rule at write time (the tenant has been denied for 24 hours before anything erases); the due-for-issue / sweep / reminder selectors, which already carry the literal `NOT s.exempt` (`typeorm-subscription.sweep-queries.ts`, `typeorm-subscription.repository.ts`, `typeorm-subscription.price-impact-queries.ts`, `typeorm-subscription.sweep-selectors.ts`), add `purge_requested_at IS NULL` beside it so the partial indexes still apply. `getBookableUntil` is not a repository batch read: it is `TenantAccessPort.getBookableUntil`, served by `GetBookableUntilUseCase` through `billing-tenant-access.adapter.ts`, and returns null for a purge-requested tenant. `listSummaries` (operator list, S18 decides its COMPLETED exclusion), `findExistingTenantIds`, `listMerchantProfileKeys` are unchanged.
4a. The marker `purging: true` lives on the backend `TenantAccess` interface (`apps/backend/src/shared/ports/tenant-access.port.ts`) and is internal-only: `BackendTenantAccessSchema` (`apps/bff/src/features/billing/billing.schemas.ts`) strips it and `toBillingAccessResponse` (`billing.mapper.ts`) builds each role's view field by field, so no role-reduced view carries the flag. (`packages/types/src/tenant-access.ts` holds only the evaluator, no role-reduced views.)
4b. The access lookup stays reachable for a purging tenant. Denying purging under every policy would make the backend guard refuse `GET /internal/billing/tenants/{id}/access` (the BFF forwards the caller's `X-Tenant-ID`; the guard evaluates the header tenant), the BFF reader rethrows the 4xx and the web reader treats the error as no access info, so no suspended redirect. The BFF's single reader `tenant-access.reader.ts` therefore calls the route without `X-Tenant-ID` (new `BackendHttpService.getWithoutTenant`, tenant-less headers + `X-Internal-Key`); the guard already passes a request with no tenant, the tenant stays explicit in the path, and the evaluator keeps the literal "every policy" rule. No new suspension policy.
5. NULL column behaves exactly as today (non-regression contract).

**Backend HTTP surface:** existing routes only; the three refusals above are new responses on `POST …/billing/reactivate`, `POST /internal/tenants/{id}/billing/unsuspend` and the payment-link route.
**BFF endpoint spec:** none (BFF forwards the typed 409/403).
**New migration / i18n / env / flags:** none (codes added in S01).

**Files to create/modify** (locked at story-discovery; paths under `apps/backend/src/contexts/billing/` unless stated):
- modify `domain/subscription.aggregate.ts` (`entitledAt` → `[]`, `entitlementEndsAt` → null when purge requested; `bookableUntil` follows; the file already has a reviewed `max-lines-aggregate` exception), `domain/errors/subscription-lifecycle.errors.ts` (`'PURGED'` in `ReactivateNotAllowedReason`)
- modify `application/use-cases/get-tenant-access.use-case.ts` (purging shape first in `fromSubscription`), verify-only-or-modify `get-bookable-until.use-case.ts`
- modify `apps/backend/src/shared/ports/tenant-access.port.ts` (`purging?: true`; doc comments of the two list reads now say they include purge-marked ids); verify `infrastructure/cross-context/billing-tenant-access.adapter.ts`
- modify `packages/types/src/tenant-access.ts` (`TenantAccessView.purging?`, evaluator denies under every policy) + `tenant-access.spec.ts`
- create `application/helpers/purge-refusal.helper.ts` (+ spec); modify `application/use-cases/{reactivate-subscription,unsuspend-tenant,get-or-regenerate-charge-payment-link}.use-case.ts` (+ specs and any spec that constructs them directly, e.g. `billing-owner-operator.controller.spec.ts`; payment-link gains the subscription and job ports); verify `billing.module.ts` wiring (`TENANT_PURGE_JOB_REPOSITORY` comes from `billing-operator-persistence.module-providers.ts`)
- modify `infrastructure/repositories/typeorm-subscription.repository.ts` (`buildSuspendedIdsQuery`, `buildNotEntitledQuery` with `Brackets`, `buildDueForIssueQuery`), `typeorm-subscription.sweep-queries.ts` (4 selectors), `typeorm-subscription.price-impact-queries.ts` (2 selectors); verify-only `typeorm-subscription.sweep-selectors.ts`, `caching-subscription.repository.ts` (batch reads already forward uncached)
- modify `apps/backend/src/test/repositories/billing/in-memory-subscription.repository.ts`; modify if a spec needs it `apps/backend/src/test/builders/shared/tenant-access.builder.ts`, `apps/backend/src/test/infrastructure/in-memory-tenant-access.port.ts`
- modify `apps/bff/src/shared/http/backend-http.service.ts` (+ spec: `getWithoutTenant`), `apps/bff/src/features/billing/tenant-access.reader.ts` (+ `tenant-access.reader.spec.ts`); verify-only `infrastructure/controllers/internal-billing-access.controller.ts` (update its stale header comment only)
- verify-only: `infrastructure/http/billing-error.mapper.ts` (both errors already mapped), `typeorm-signup-registration.repository.ts` (trial-eligibility reads: S12/S13), `typeorm-charge.reconcile-queries.ts` (S03b), `typeorm-billing-kpi.repository.ts`
- docs, in the implementation commit: `docs/API_CONTRACTS.md` (the `GET /internal/billing/tenants/{tenantId}/access` row and the "internal `provisional` / `degraded` markers" line: add `purging`), `docs/DOMAIN_MODEL.md` (access paragraph, `TenantAccessPort` section), `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement (purging denies under every policy; the gate's own lookup is tenant-less); verify `docs/USE_CASES.md` UC-134 A1

**Acceptance criteria — product:** a manager of a purge-requested tenant cannot reactivate or initiate payment through Ikaro. A payment already in flight is still recorded; the tenant's customers see the suspended page; nothing changes for any other tenant.
**Acceptance criteria — technical** (each bullet is a named test; a spec path is the file it lives in):
- Unit `get-tenant-access.use-case.spec.ts`: `purge_requested_returns_denied_shape_with_purging` (ACTIVE, TRIALING, SUSPENDED and exempt each); `purging_lookup_never_throws` (also when `getTenantInfo` would throw not-found); `null_column_output_identical_to_today` (golden comparison over TRIALING/ACTIVE/PAST_DUE/SUSPENDED/exempt, with and without a pending BOOKING removal).
- Unit `packages/types/src/tenant-access.spec.ts`: `purging_denied_under_manager_billing` and under every entry of `SUSPENSION_ACCESS_POLICIES` × every role incl. unauthenticated (`AUTHENTICATED`, `EVERYONE` included).
- Unit `subscription.aggregate.booking-cap.spec.ts` (and `subscription.aggregate.spec.ts`): `entitledAt_empty_and_entitlementEndsAt_null_when_purge_requested`; an unmarked subscription unchanged; `get-bookable-until.use-case.spec.ts`: null for a marked tenant.
- Unit `purge-refusal.helper.spec.ts`: REQUESTED, IN_PROGRESS, FAILED → `PURGE_IN_PROGRESS`; COMPLETED → `REACTIVATE_NOT_ALLOWED` (`'PURGED'`); `purge_marked_without_job_fails_closed` → `PURGE_IN_PROGRESS`.
- Unit, the three use-case specs: each refuses and changes nothing; `payment_link_refused_before_charge_lookup_and_early_returns` (paid, usable-link and missing charge on a marked tenant all refuse; no provider call); `unmarked_subscription_never_reads_the_job` (spy on `findLatestByTenant`).
- Integration `cancel-reactivate.use-case.integration.spec.ts`: reactivate and unsuspend on a marked tenant under B-R1 with real Postgres, both job states.
- Integration `typeorm-subscription.repository.access-batch.integration.spec.ts`: both exclusion sets include marked ACTIVE exempt, TRIALING, SUSPENDED and PAST_DUE tenants and leave the unmarked baseline unchanged; a marked row with NULL `suspended_at`; EXPLAIN of the three changed reads recorded on representative data (`enable_seqscan` off; record the real plan, do not require a specific one).
- Integration `typeorm-subscription.repository.integration.spec.ts` (and the sweep spec): each of the 7 selectors excludes a marked row and includes its unmarked twin.
- `tenant-job-runner.spec.ts`: a marked tenant is skipped for `operational` scope and included for `includingSuspended`; `list-published-hotsites.use-case.spec.ts`: a marked tenant is dropped.
- Integration, guard + real use case: `guard_returns_403_after_root_deleted` (subscription kept, tenant row absent, role CUSTOMER).
- Integration `internal-billing-access.controller.integration.spec.ts`: `access_lookup_without_tenant_header_answers_operational_false_for_purging_tenant`; the same route called with the purging tenant's header is not relied on; a marked tenant's header on a business route (e.g. billing page) still answers 403.
- BFF unit `tenant-access.reader.spec.ts`: `access_lookup_sends_no_tenant_header`; `purging_flag_stripped_by_BackendTenantAccessSchema_and_absent_from_every_role_view` (real schema parse of `{…, purging: true}`, then `toBillingAccessResponse` for MANAGER, STAFF, CUSTOMER); `backend-http.service.spec.ts`: `getWithoutTenant` sends `X-Internal-Key` and no `X-Tenant-ID`.
- Tenant isolation: tenant A's purge never denies tenant B (access, both exclusion sets, the three refusals).
- E2E: none; S24 owns the spanning golden path.
- Coverage ≥ 80%; `tsc --noEmit` clean.

**Resolved during story-discovery (2026-12-14):**
- **Pattern:** plain extension of `GetTenantAccessUseCase` + one shared application helper `purge-refusal.helper.ts` (no new port or abstraction) — force: three use cases need one job-state → error-code decision, and a copy in each is the drift the helper removes.
- **Decisions:** 1. Who owns the authoritative, uncached, fail-closed purge read → it was assigned to S03c and dropped with it (2026-12-15, § Re-plan); S03's Pattern line reworded, no race-safety claim here (decided by: user; reviewer agreed). 2. How the access lookup stays reachable while "every policy" denies → BFF reader calls it tenant-less (`BackendHttpService.getWithoutTenant`), no new policy, evaluator literal (decided by: user; reviewer's preferred candidate). 3. Post-provider fences (READY write under B-R1 / D26, payment-link `store()`) → S03b (decided by: user). 4. The `'PURGED'` reason + `BILLING_REACTIVATE_NOT_ALLOWED` for COMPLETED on reactivate, unsuspend and payment-link (evidence: `docs/USE_CASES.md` UC-134 A1). 5. Column set but no job → fail closed with `PURGE_IN_PROGRESS` (author, evidence: B-R1 sets both together, so this is a repair-only state). 6. Aggregate methods return the purged values (evidence: story step 1 names `entitledAt`/`entitlementEndsAt`; `get-billing-summary` and `plan-view.helper` read `entitledAt` too). 7. `NOT s.exempt` sites: `sweep-queries.ts` ×4, `typeorm-subscription.repository.ts` due-for-issue, `price-impact-queries.ts` ×2 get `purge_requested_at IS NULL`; signup-registration, charge reconcile and KPI reads are not S03's (author).
- **Design review:** access shape → aggregate methods + use-case early return, no port (second adapter n/a), provided by the existing use case; refusal helper → depends on `ISubscriptionRepository` results and `ITenantPurgeJobRepository` (token `TENANT_PURGE_JOB_REPOSITORY`, in-memory twin exists), likely next changes: S13/S17 reuse the helper (1 file each), a new reason is one union member. Hot path (guard): 0 added queries per request; the refusal path costs two queries (job, then its steps), only when the column is set.
- **Out of scope / Non-goals:** the uncached authoritative read, P-W1 fence and failed-lookup fail-closed (S03c, dropped 2026-12-15); the READY-write and payment-link `store()` post-provider fences (built in S03b, removed by S03d), job and charge selectors, the webhook rule (S03b); late event handlers (S21); signup trial-eligibility reads (S12/S13); `listSummaries` COMPLETED exclusion (S18); any UI.
- **Independent review:** Codex, 1 round, VERDICT BLOCKED_NEEDS_DECISION (critical=1, important=4, minor=2): all accepted or settled by the three user decisions; the Critical (post-provider payment-link race) is assigned to S03b, not claimed here; two Minor corrections (job read is two queries; no mandated planner shape) applied. No delta review: the answers adopted the reviewer's own preferred candidates.
- **Not verified:** EXPLAIN plans on representative data; behaviour of every other `ANY_AUTHENTICATED` / `AUTH_TENANT_SWITCH` route for a purging tenant's header (classified by reading controllers); that no BFF caller other than `tenant-access.reader.ts` reads the access route (grep found one).

---

### M27-S03b — Billing job selectors and payment-during-purge rule ✅ Done

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_BACKEND.md` § Billing; `docs/LOCK_CATALOG.md` B-C1; `docs/USE_CASES.md` UC-114
**Dependencies:** M27-S03
**Pattern:** one shared `NOT EXISTS`/join helper reused by every charge selector (not ten copies).

**Description:** Every Billing job that reads charges (`pendingCreation`, `ambiguous`, `overdue`, `openDue`, `openDueBetween`, `open`, `openRecovery`, `openTrialCharges`, `providerCancelPending`, `recentlyPaid`) excludes a purge-requested subscription via the shared helper. The webhook (not a job) keeps recording payments but `ApplyChargeFactService` must not reactivate or advance the subscription for a purge-requested tenant and logs `billing_payment_during_purge`. The S11 tenant-specific resolution path remains available even for locally cancelled charges. Prevent late facts and in-flight provider responses from restoring payment/receipt links or personal fields. `provider-charge-creation.service` re-checks `purge_requested_at` before creating at the provider. **Post-provider fences (moved here from S03 at its discovery):** the `READY` write in `provider-charge-creation.service` (it already takes B-R1 first to read the exemption, `docs/LOCK_CATALOG.md` B-C1) re-checks `purge_requested_at` too and treats a purge like the exempt case (cancel the charge and flag it for the cancel retry instead of announcing it, D26); and the payment-link use case's `store()` (it renews and saves the URL under B-C1 after the provider call) must not restore a link for a purge-requested tenant. S03 only adds the pre-call refusal in that use case, so S03b adds `get-or-regenerate-charge-payment-link.use-case.ts` to its files and tests both interleavings (purge admitted while the provider call is in flight) with real transactions.

**Superseded in part by M27-S03d (2026-12-15):** the post-provider fences described above (the `READY` write branch and `markCreationReadyForPurge`, the payment-link `store()` B-R1 take) and the claim-SQL exclusion, with their tests, were removed after the write lock was dropped; the pre-call `'PURGING'` refusal, the ten selector exclusions, the payment-during-purge rule and receipt suppression stay as delivered.

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.

**Files to create/modify** (locked at story-discovery; paths under `apps/backend/src/` unless stated):
- create `contexts/billing/infrastructure/repositories/typeorm-charge.purge-filter.ts` (the shared correlated `NOT EXISTS` over `billing.subscriptions … purge_requested_at IS NOT NULL`)
- modify `contexts/billing/infrastructure/repositories/typeorm-charge.job-queries.ts` (3 builders), `typeorm-charge.reconcile-queries.ts` (7 builders), `typeorm-charge.sql.ts` (`CLAIM_FOR_PROVIDER_CREATION_SQL` gains the same exclusion; the creation service's re-check is the second line, not a replacement); verify-only `typeorm-charge.job-selectors.ts`, `typeorm-charge.repository.ts` (they call the builders)
- modify `contexts/billing/application/helpers/charge-fact.ts` (+ existing `charge-fact.spec.ts`): the purge branch of the pure fact decision
- modify `contexts/billing/application/services/apply-charge-fact.service.ts` (+ specs): no subscription save, `billing_payment_during_purge` after commit, `paid` stays null
- modify `contexts/billing/application/services/provider-charge-creation.service.ts` (+ specs): fresh subscription read, `'PURGING'` result before the claim, the `storeReady` purge fence (three branches)
- modify `contexts/billing/application/use-cases/get-or-regenerate-charge-payment-link.use-case.ts` (+ specs): `store()` takes B-R1 then B-C1 and runs `assertNotPurging` on the locked subscription (S03 owns the same file's pre-call refusal)
- modify `contexts/billing/domain/charge.aggregate.ts` (+ `charge.aggregate.provider.spec.ts`, `charge.aggregate.spec.ts`): `markCreationReadyForPurge(provider, providerChargeId)`; `markPaid(..., exempt, purging = false)` puts the flag on the event
- modify `contexts/billing/domain/events/charge-paid.event.ts` (`purging?: boolean`, `forCharge(..., exempt, purging)`; `eventVersion` stays 1, absent = not purging, the `exempt` precedent), `test/builders/billing/charge-paid-event.builder.ts`
- modify `contexts/notification/infrastructure/events/charge-paid-notification.handler.ts` (+ spec: forwards `purging`), `contexts/notification/application/dtos/send-charge-paid-notification.dto.ts`, `contexts/notification/application/use-cases/send-charge-paid-notification/send-charge-paid-notification.use-case.ts` (+ spec: `{ emailSent: false }` for `exempt || purging`, before any read or write), `test/builders/notification/send-charge-paid-notification-dto.builder.ts` (default + purging setter)
- modify `contexts/billing/application/ports/charge-repository.port.ts` (comments only), `test/repositories/billing/in-memory-charge.repository.ts` (`purgeRequestedTenants` set consulted by every `list*ForJob`, like `trialEnds`)
- verify-only: `retry-pending-charge-creation.use-case.ts`, `period-charge-issuer.service.ts`, `provider-charge-reissue.service.ts`, `reactivate-subscription.use-case.ts` (`HANDED_OVER`): a new `'PURGING'` member must not break them; `typeorm-billing-kpi.repository.ts`, `typeorm-charge.operator-summary.ts` (must keep seeing purge-marked tenants); `provider-webhook-processor.service.ts` (`findByIdForJob` stays unfiltered)
- docs, in the implementation commit: `docs/LOCK_CATALOG.md` (B-C1 text: the payment link `store()` is now B-R1 → B-C1; the § 3.1 test rows, with the lock-removal mutation check), `docs/DOMAIN_EVENTS.md` § ChargePaid (`purging?` and its narrative at the section intro), `docs/BUSINESS_LOGIC_REFERENCE.md` (Billing: `markCreationReady`, the creation lease, refund and chargeback, the notification narrative), plus this plan's S11 and S21 lines naming the flag

**Acceptance criteria — product:** a tenant being purged is never charged, reminded or reconciled again by a Billing job; a late payment is still recorded and never reactivates the tenant, restores a link or e-mails anyone. A provider call already in flight when the purge is admitted is cancelled at the provider by the `READY` fence (built; S03d removes it: no provider call is still in flight when a participant starts).
**Acceptance criteria — technical** (each bullet is a named test; a spec path is the file it lives in):
- Unit `charge-fact.spec.ts`: `paid_fact_for_purge_requested_subscription_marks_charge_paid_and_leaves_subscription_unchanged` (PERIOD and RECOVERY charge × ACTIVE, PAST_DUE, SUSPENDED); `purge_payment_passes_no_receipt_url_no_recipient_and_purging_true`; `revived_cancelled_charge_during_purge_cancels_replacement_without_realigning`; `settled_sibling_during_purge_keeps_today_double_payment_outcome` (charge stays `CANCELED`, flag cleared, `doublePaid`) and `open_sibling_after_period_moved_on_during_purge_keeps_today_outcome`; `refund_and_chargeback_during_purge_record_charge_only_no_suspension_no_recovery_charge`; `unmarked_subscription_outcomes_identical_to_today` (golden over the existing cases).
- Unit `apply-charge-fact.service.spec.ts` / `.revival.spec.ts`: `payment_during_purge_logs_billing_payment_during_purge_once_after_commit_and_not_billing_charge_paid`; `held_period_payment_during_purge_logs_the_alert_exactly_once`; `reversal_during_purge_logs_no_purge_alert`; `duplicate_delivery_during_purge_logs_nothing_twice`; the subscription is never saved for a purge fact.
- Unit `charge.aggregate.provider.spec.ts`: `markCreationReadyForPurge` stores provider and id, `READY`, no link, no event, on `PENDING`, `CANCELED` and `PAID`; same provider and id repeat is a no-op; a different id or provider throws. `charge.aggregate.spec.ts`: `markPaid_with_purging_puts_the_flag_on_the_event`, unflagged keeps it absent or false.
- Unit `provider-charge-creation.service.spec.ts`: `purge_requested_returns_PURGING_without_claim_or_provider_call`; `purge_check_reads_the_subscription_fresh_a_cached_unmarked_copy_is_ignored`; unmarked tenant unchanged.
- Unit notification: `send-charge-paid-notification.use-case.spec.ts` `purging_sends_nothing_and_writes_no_log_row` (negative guarantee) and an unflagged event unchanged; `charge-paid-notification.handler.spec.ts` forwards `purging`, and an old-shape event without the field is handled as not purging.
- Unit `in-memory-charge.repository` (new or existing spec): `purgeRequestedTenants` excludes in each of the ten `list*ForJob`.
- Integration (new `typeorm-charge.repository.purge-filter.integration.spec.ts`): one case per selector (ten), excluded when marked, included when NULL; tenant isolation per selector (tenant A marked, tenant B's identical charges still selected); a keyset page over marked and unmarked tenants returns every unmarked row; EXPLAIN of each of the ten with the filter still uses its documented index (the existing `toUseIndex` assertions in `typeorm-charge.repository.queries.integration.spec.ts` and `…ambiguous.integration.spec.ts` stay green; record the real plans).
- Integration `typeorm-charge.repository.integration.spec.ts`: `claim_for_provider_creation_returns_false_for_a_purge_requested_tenant`.
- Integration (real transactions, controlled provider response) `provider-charge-creation.service.integration.spec.ts`: purge admitted while the provider call is in flight → the `READY` write cancels, stores the provider id with no link, flags and cancels at the provider, no `ChargeIssued`; the same for an already `CANCELED` charge (flag set, cancel at provider); for a charge a webhook made `PAID` in between: id stored with no link, status stays `PAID`, no flag, no provider cancel; `purge_committed_between_claim_and_createCharge_ends_cancelled_at_the_provider` (the pinned boundary); B-R1 → B-C1 order kept, a creator parked behind a transaction holding the subscription row decides on its committed state; **mutation check**: reading the subscription without the lock in `storeReady` makes it fail.
- Integration `get-or-regenerate-charge-payment-link.use-case.integration.spec.ts`: purge admitted while the regenerate call is in flight → `store()` neither saves nor returns a URL (`BILLING_PURGE_IN_PROGRESS`, and `BILLING_REACTIVATE_NOT_ALLOWED` once COMPLETED); a `store()` parked behind a transaction that holds the subscription row and marks the purge sees it committed and refuses; the existing PAID-between-call-and-store test unchanged; **mutation check**: dropping the B-R1 read from `store()` fails the parked test.
- Integration `internal-billing-webhook.controller.integration.spec.ts`: a webhook for a purge-requested tenant's charge answers 200, records `PAID` with no receipt URL, leaves the subscription row unchanged.
- Callers of `ProviderChargeCreationResult` compile and behave unchanged with `'PURGING'` (retry, issuer, reissue, `HANDED_OVER` specs stay green).
- Tenant isolation: exclusion, the claim and the purge branches affect only the marked tenant.
- E2E: none; S24 owns the spanning golden path.
- Coverage ≥ 80%; `tsc --noEmit` clean.

**Resolved during story-discovery (2026-12-15):**
- **Pattern:** one shared `NOT EXISTS` filter helper for the ten selectors; a purge branch inside the pure `applyChargeFact`; the post-provider writes fenced under B-R1 → B-C1 — force: ten copies of one join drift, and the fact function is the one place a provider fact becomes a change.
- **Decisions:** 1. `store()` takes B-R1 → B-C1, not a plain read under B-C1 (evidence: only the subscription row lock serialises against admission; reviewer-accepted). 2. Refund and chargeback for a purging tenant record the charge only: no suspension, no recovery charge, no purge log line (decided by: user). 3. The receipt is suppressed by a new optional `purging` flag on `ChargePaid`, like `exempt`, with `receiptUrl` and `recipientEmail` null (decided by: user, over "S21 is the boundary"). 4. New aggregate method `markCreationReadyForPurge`, markCreationResolved untouched (decided by: user). 5. A cancelled charge paid for a period a settled sibling already holds keeps today's outcome (stays `CANCELED`, double-payment warning, returned by hand, decision 8) and also logs `billing_payment_during_purge` once; no new representation (decided by: user). 6. A revived charge during purge keeps the replacement cancellation (the unique period index) and drops only the realign. 7. `READY` fence has three branches: open → cancel, flag, cancel at provider; already `CANCELED` → id with no link, flag, cancel at provider; `PAID` → id with no link, no flag, no cancel (reviewer-accepted). 8. The creation service reads the subscription with `findFreshByTenantId` and answers `'PURGING'` before the claim (author, evidence: the access cache survives 300 s on another instance). 9. `billing_payment_during_purge` is logged at `warn` for `PAID` facts that are not duplicates, after commit; `billing_charge_paid` does not fire for them.
- **Design review:** filter helper → `IChargeRepository` unchanged, `TypeOrmChargeRepository` ships it, the in-memory twin takes a `purgeRequestedTenants` set, likely next changes: a new selector is 1 file plus the twin, a second exclusion reason is the helper only; fact branch → pure function, no port; flag → the `exempt` precedent, a new reader of the flag is one line in its handler. Load: one anti-join probe per candidate row on cross-tenant cron selectors, nothing unbounded, an excluded tenant leaves the selection so keyset paging cannot starve.
- **Out of scope / Non-goals:** the authoritative fail-closed read and P-W1 (S03c, dropped 2026-12-15: the pre-check and the claim do not stop a purge that commits after the claim, the `READY` fence is the net); the generic denied-tenant guard of the other Billing e-mail handlers (S21); S11's retry loop; S12's link scrubbing; subscription sweep selectors (S03); a durable record for an extra payment on a held period (a possible follow-up, not needed now).
- **Independent review:** Codex, 2 rounds, final VERDICT BLOCKED_NEEDS_DECISION on the sibling point, settled by the user's decision 5; all other findings accepted and reflected (the `SendChargePaidNotificationDtoBuilder`, mutation checks, the pinned pre-provider interleaving, held-period tests, narrative docs).
- **Not verified:** EXPLAIN plans with the new filter (first implementation step: add the helper to one builder and run its spec); that the controlled-provider harnesses of the two integration specs support the in-flight interleavings; that the KPI and operator-summary reads need no change.

---

## Wave 1 — Write safety and participant protocol

### M27-S03c — Serialize purge admission with tenant writes ❌ Dropped

**Dropped 2026-12-15 by the owner, after it was built and reviewed (PR #933, closed unmerged; branch `feat/m27-s03c-purge-write-admission` kept on the remote at `eceda9c9a`).** The story serialized every tenant write against the purge request: a per-tenant advisory lock (P-W1), an admitted-transaction runner over every writer, an `architecture-check` detector, an uncached purge read on the access port and a table tracking signed uploads and promotion copies to a definitive result. It is replaced by one rule: a purge is requested only for a tenant suspended for at least 24 hours, with the trial discard made a suspension too (§ Re-plan 2026-12-15). Where its pieces went:
- the minimum-age predicate → S13 (request);
- the late-event re-check of "tenant exists and is not purging" → S21, which reads the cached access answer and needs no uncached read;
- real-storage proof of the upload race, placeholder revocation and pending-copy settlement → not needed; S05 only deletes and verifies the three prefixes;
- the lock-catalog entry P-W1 and its docs → to be removed from the docs in the re-plan's documentation pass.

---

### M27-S03d — Remove the in-flight fences S03b added and fix the stale wording in the delivered S01–S03b code ✅ Done

**Agent:** backend-ts
**Complexity:** S
**Docs to load:** `docs/LOCK_CATALOG.md` § Billing locks (B-R1, B-C1 and the lock-order table rows for the payment link); `docs/USE_CASES.md` UC-134 A1, UC-141; `docs/BUSINESS_LOGIC_REFERENCE.md` (Billing charge creation); this plan's § Re-plan 2026-12-15
**Dependencies:** M27-S03b
**Pattern:** deletion of guards for a window the purge rule closes; no new abstraction.

**Description:** S03b added two guards against a purge being admitted while a provider call is in flight, plus a claim-SQL repeat of the pre-check, all of which existed because the write lock P-W1 (S03c) was planned and is now dropped: (1) the post-provider `READY` write branch in `ProviderChargeCreationService.recordCreation` and `Charge.markCreationReadyForPurge` (a `READY` charge with a provider id and no payment link); (2) the payment-link `store()` taking B-R1 before B-C1 to run `assertNotPurging` (B-C1 alone before S03b); (3) the `NOT EXISTS (… purge_requested_at IS NOT NULL)` block in `CLAIM_FOR_PROVIDER_CREATION_SQL`. Under the re-plan no purge starts before 24 hours of suspension (S13), and a provider call ends within seconds, so a charge created or a link regenerated in that window is an ordinary open charge that the PROVIDER step (S11) cancels and the BILLING step (S12) scrubs. Remove the three, restore the pre-S03b write (exemption re-read under B-R1, B-C1 on the charge, `markCreationReady`), and fix the stale wording the review of S01–S03b found. **Stays:** the `'PURGING'` result and the fresh pre-check (`findFreshByTenantId`) before the claim, the ten selector exclusions and their helper, the S03 pre-call `assertNotPurging` in the payment-link use case, the payment-during-purge rule, `ChargePaid.purging` and receipt suppression. **Optional trim chosen by the owner (2026-12-15):** also drop the `structuredClone` and `deepFreeze` in `TenantPurgeStep` (S02): the coordinator is its only caller and feeds it its own participants' values. Not trimmed: the S03 reactivate and payment-link refusals, the idle `TenantPurgeWarning` and `TenantDeactivated` topics.

**Backend use case steps:** none (removal).
**Backend HTTP surface:** none. **BFF endpoint spec:** none. **New migration / i18n keys / env vars / feature flags:** none (no event is added or removed, so `pubsub-catalog.json` is unchanged).

**Files to create/modify** (locked at story-discovery; paths under `apps/backend/src/` unless stated):
- modify `contexts/billing/application/services/provider-charge-creation.service.ts`: delete the purge branch of `recordCreation` (inline the exempt/ordinary body back into the transaction callback), reword the comments that name S03b, S03c or P-W1 (the result-type docblock, the `'PURGING'` check, the B-R1 comment, the `recordCreation` docblock); keep `'PURGING'` and `findFreshByTenantId`
- modify `contexts/billing/domain/charge.aggregate.ts`: delete `markCreationReadyForPurge`; keep `markPaid(..., purging)`
- modify `contexts/billing/application/use-cases/get-or-regenerate-charge-payment-link.use-case.ts`: `store()` back to B-C1 only; reword the class docblock and the pre-call comment ("does not fence a provider call already in flight"); keep the pre-call `assertNotPurging`
- modify `contexts/billing/infrastructure/repositories/typeorm-charge.sql.ts`: remove the `NOT EXISTS` block and the comment words naming it
- modify `test/repositories/billing/in-memory-charge.repository.ts` and `.spec.ts`: remove the `purgeRequestedTenants` check in `claimForProviderCreation` and the test `the creation claim is refused for the marked tenant only`, so both adapters answer the same; the ten `list*ForJob` exclusions stay
- modify `contexts/billing/application/helpers/purge-refusal.helper.ts`: docblock sentence "a request admitted before the purge was requested"
- modify `contexts/billing/domain/errors/purge.errors.ts`: header comment ("nothing throws them yet")
- modify `contexts/billing/domain/tenant-purge-step.ts` and `.spec.ts`: keep the validation and the `completedAt` copy; assign `counts` and `metadata` as given; delete the two "owns nested metadata" tests and adjust `keeps a plain-object metadata and copies both objects`
- modify specs: `provider-charge-creation.service.spec.ts` (delete `purge_committed_between_claim_and_createCharge…`, `a cancel at the provider that fails…`, `a charge already CANCELED while the call was in flight…`, `a charge a webhook paid while the call was in flight…`; keep the three others), `provider-charge-creation.service.integration.spec.ts` (delete the four fence tests, keep `purge_requested_returns_PURGING_before_the_claim`, reword the heading comment), `get-or-regenerate-charge-payment-link.use-case.spec.ts` (delete the three `store_fence` tests), `get-or-regenerate-charge-payment-link.use-case.integration.spec.ts` (delete the two fence tests), `domain/charge.aggregate.provider.spec.ts` (delete the `markCreationReadyForPurge` describe), `typeorm-charge.repository.purge-filter.integration.spec.ts` (delete the claim case; keep the ten selector cases)
- verify-only: `application/ports/charge-repository.port.ts` (the claim contract text names no purge rule), `provider-charge-cancellation.service.ts`, `retry-pending-charge-creation.use-case.ts`, `period-charge-issuer.service.ts`, `provider-charge-reissue.service.ts`
- docs: `docs/LOCK_CATALOG.md` (B-C1 "Taken by"/"Protects" text lines 161–162, the payment-link test row at 274 and the lock-order row at 315: the link store is B-C1 alone again), `docs/BUSINESS_LOGIC_REFERENCE.md` (`markCreationReadyForPurge` at 829 and the READY write and claim-predicate sentences at 930), `docs/DOMAIN_MODEL.md` (the S03b sentence at 1957 about fences and S03c), and this plan's S03 and S03b blocks (mark the post-provider fences as removed by S03d)

**Acceptance criteria — product:** a tenant with a purge requested is never charged, reminded or reconciled again by a Billing job once its purge is visible to the job; a provider call already started when the purge commits (including the milliseconds between the fresh pre-check and the claim) is allowed to finish and is cancelled by S11. Its `ChargeIssued` e-mail is stopped by the purging guard S21 adds to the `charge-issued` notification handler; until S21 ships nothing runs a purge (the sweep's scheduler job stays paused), so no tenant is affected. A late payment is still recorded without reactivating the tenant or e-mailing a receipt.
**Acceptance criteria — technical:**
- Unit `provider-charge-creation.service.spec.ts`: the three kept tests pass unchanged (`purge_requested_returns_PURGING_without_claim_or_provider_call`, `purge_check_reads_the_subscription_fresh_a_cached_unmarked_copy_is_ignored`, `a tenant with no purge requested is unaffected`); new `purge_committed_after_the_pre_check_gives_an_ordinary_READY_charge_with_its_link_and_a_ChargeIssued` (documents the accepted behaviour); the exempt-while-in-flight tests stay green.
- Integration (controlled provider) `provider-charge-creation.service.integration.spec.ts`: `purge_requested_returns_PURGING_before_the_claim` unchanged; new `purge_committed_during_the_provider_call_stores_the_link_and_announces_the_charge` (real transactions, the purge marked while the call is in flight).
- Unit `get-or-regenerate-charge-payment-link.use-case.spec.ts`: the pre-call refusals (`REACTIVATE_NOT_ALLOWED` once COMPLETED, tenant isolation, `unmarked_subscription_never_reads_the_job`) unchanged; new `a_purge_requested_while_the_regenerate_call_is_in_flight_stores_and_returns_the_link` (documents the accepted behaviour).
- Integration `get-or-regenerate-charge-payment-link.use-case.integration.spec.ts`: the existing B-C1 test (a payment landing between the provider call and the store is not overwritten) stays green; the store takes no subscription lock (assert through the lock-order test already in that file or a new `store_takes_b_c1_only`).
- Integration `typeorm-charge.repository.purge-filter.integration.spec.ts`: the ten selector cases, the keyset case and tenant isolation unchanged; new `claim_for_provider_creation_ignores_the_purge_marker` (the claim is eligibility-and-lease only, and returns true for a marked tenant) with `in-memory-charge.repository.spec.ts` asserting the same answer (adapter parity).
- Unit `tenant-purge-step.spec.ts`: validation, unknown participant, non-plain metadata, `completedAt` copy and `reconstitute` tests unchanged and green.
- `grep -rn "S03c\|P-W1" apps/backend/src` and `grep -rn markCreationReadyForPurge apps packages` are empty (checked in `/pre-pr`).
- Tenant isolation: the selector isolation case stays; no new query is added.
- E2E: none (S24 owns the spanning golden path). Coverage ≥ 80% on changed code; `tsc --noEmit` clean; `pnpm lint` clean (the removed tests are deleted, never skipped).

**Resolved during story-discovery (2026-12-15):**
- **Pattern:** none (deletion) — force: guards for a window the purge rule closes (24 h of suspension) cost a lock-order change, a READY-without-link state and a claim predicate that only shrinks a milliseconds-wide gap.
- **Decisions:** 1. Remove the READY-write purge branch, `markCreationReadyForPurge`, the `store()` B-R1 take and the claim-SQL `NOT EXISTS` (decided by: user, 2026-12-15; the reviewer noted the claim predicate is not an exact duplicate of the pre-check, because it also sees a purge committed after the pre-check; the user accepted that gap and qualified the AC accordingly). 2. The in-memory claim drops its purge check with the SQL one so the adapters agree (reviewer-accepted). 3. Replace the removed fence tests with tests that pin the accepted behaviour (an ordinary READY charge with a link, `ChargeIssued` published; a link stored) so the contract is not left untested (reviewer-accepted). 4. The `ChargeIssued` e-mail for a tenant that is purging is stopped by S21's guard on the `charge-issued` notification handler (evidence: S21 enumeration lists it; handler declares `skipWhenSuspended: false`). 5. Optional trims: drop `TenantPurgeStep` clone/freeze (decided by: user); keep the S03 reactivate and payment-link pre-call refusals (the plan and UC-134 A1 require the purge refusal; reviewer) and leave the idle Pub/Sub topics (outside this story, reviewer). 6. `BILLING_PURGE_PROTECTED` is the owner-protected 403 (UC-147 A2, plan S01 line 202), already what S17 uses (evidence). 7. No reason is exempt from the 24-hour rule: the trial discard is a suspension and a restore re-purge needs the tenant suspended first (§ Re-plan 2026-12-15, updated the same day).
- **Design review:** no new component. Candidates: (A) remove both fences and the claim predicate (chosen); (B) keep the READY fence, remove only the `store()` B-R1; (C) keep everything and reword comments. Port/adapters unchanged; likely next changes: S11 cancels open charges and S21 adds the purging guard to the charge-issued handler (neither touches this code). Load: n/a, a lock removed from the payment-link store, one subquery removed from the claim.
- **Out of scope / Non-goals:** the S03 refusals, the selector helper and its ten call sites, the payment-during-purge rule and receipt suppression, `findFreshByTenantId`, `'PURGING'`, the idle topics, any change to S01 or S02 beyond the `purge.errors.ts` header comment and the `TenantPurgeStep` trim.
- **Independent review:** Codex, 1 round, VERDICT BLOCKED_NEEDS_DECISION (critical=0, important=3, minor=2): the in-memory adapter parity, the claim-predicate characterisation with the "never charged" AC, and replacement tests were accepted; the one decision (claim predicate and AC wording) was settled by the user; no delta review (the answers confirmed the recommendation).
- **Not verified:** the exact lines of the purge-filter integration spec's claim case and whether the controlled-provider harness in `provider-charge-creation.service.integration.spec.ts` has other users once four tests go (implementer reads first); EXPLAIN after the predicate removal (the claim stays a primary-key lookup with `FOR UPDATE SKIP LOCKED`); a hard upper bound on a provider call (the BUSINESS_LOGIC_REFERENCE describes a call that outlasts the 10-minute lease, which the 24-hour rule covers in practice; S11's cancel of open charges is the net).

---

### M27-S03e — Remove tenant deactivation: the `TenantDeactivated` event, the `DEACTIVATE_TENANT` action and the tenant `isActive` flag ✅ Done

**Agent:** backend-ts
**Complexity:** S
**Docs to load:** `docs/DOMAIN_EVENTS.md` (the `TenantDeactivated` placeholder heading); `docs/ANTI_PATTERNS.md` § A domain event is drained; `docs/DATABASE_SCHEMA.md` § `billing.operator_audit`; `infra/terraform/README.md` § New-resource PR-sequencing playbook (it has no row for removing an event: this story's sequence below is the rule); `docs/ENGINEERING_RULES_BACKEND.md` § Migration backfills; `docs/ENGINEERING_RULES_TESTING.md` § Migration specs
**Dependencies:** M27-S01, M27-S02 (both Done); M27-S15 is ordered after this story (both rewrite the `operator_audit.action` CHECK)
**Pattern:** none: a deletion of delivered code, like S03d. Nothing new is built.

**Description:** S16 (the operator "Desativar" action) is dropped, so these delivered pieces have no emitter or writer and are removed:
1. **The `TenantDeactivated` event** (S02): `apps/backend/src/contexts/platform/domain/events/tenant-deactivated.event.ts` (+ spec), `apps/backend/src/test/builders/platform/tenant-deactivated-event.builder.ts` and its line in `builders/platform/index.ts`, its `subscribe(...)` block and import in `platform-audit-log.handler.ts` (+ spec), and its entry in `infra/terraform/pubsub-catalog.json` (regenerated with `pnpm --filter @ikaro/infra-scripts run pubsub-catalog`).
2. **The `DEACTIVATE_TENANT` audit action** (S01): the union member and comment in `operator-audit.ts` (+ spec), the two repository specs that name it, and the `operator_audit.action` CHECK, narrowed by a new migration `1748500000058-RemoveDeactivateTenantAuditAction` (`DROP` + `ADD … NOT VALID` + `VALIDATE`, the shape of `1748500000053`). It is a contract step, safe because no code path ever wrote the value (`OperatorAudit.record` is called with literal actions only) and `VALIDATE` fails closed if a row existed. `down()` restores the six-action CHECK. Migration `…053` has already run and is never edited.
3. **Stale wording that names UC-148, UC-142 or "deactivated"**, including two runtime default messages and the user-facing copy: `purge.errors.ts` (header comment and the default messages of `PurgeNotAllowedError` and `PurgeProtectedError`), `billing-error.mapper.ts`, `packages/types/src/error-codes.ts`, `raise-tenant-unavailable-notices.use-case.ts`, the `BILLING_PURGE_PROTECTED` value in both `errors.json` files (`…cannot be deleted.` / `…não pode ser excluída.`), and `docs/ERROR_CATALOG.md` (also its stale "mismatched restore proof, UC-147/148/150").
4. **The tenant `isActive` flag and everything that reads it** *(scope extended 2026-12-19, decided by: user, "remove it all")*. A tenant has no inactive state: the one state that ends its access is a Billing suspension (automatic for non-payment, or the operator's `OPERATOR` suspension, UC-111). Nothing in production ever called `Tenant.deactivate()`. Removed: `Tenant.deactivate()`, the `isActive` prop, getter and entity column mapping, the two `TenantInactiveError` guards in `updateName` / `updateSettings`, `TenantInactiveError` and its mapper branch and spec, the `PlatformErrorCode.TENANT_INACTIVE` code (`PLATFORM_TENANT_INACTIVE`) and its two `errors.json` entries, `TenantStatusFilter` and the `status` filter of `GetTenantsUseCase` / `findMany`, `isActive` on `GetTenants`, `GetTenantBillingInfo` and `ListTenantsCreatedBefore` results and on Billing's `BillingTenantInfo` port, `findAllActive()` (renamed `findAll()`: its only caller is the published-hotsites list, which already drops suspended tenants), the Billing `TENANT_INACTIVE` outcome of the charge issuer and of provider creation (and the `tenantIsActive` Platform read per charge), the `skippedInactive` count of the self-heal repair, the test builders' `withIsActive`, the seed's `is_active` value, the web `'tenant-deactivated'` auth-error reason with its `errorTenantDeactivated*` copy, and the customer and staff login prototype screens that drew it (`01d-error-tenant-deactivated.html` deleted). `ITenantDirectoryPort.listActiveTenants` keeps its name: it is the list a cron iterates, and the runner excludes suspended tenants itself.
5. **A new migration `apps/backend/src/contexts/platform/infrastructure/migrations/1748500000059-DropTenantsIsActive.ts`** drops `platform.tenants.is_active` (`down()` re-adds it `NOT NULL DEFAULT true`; every row was `true`). A contract step that ships with the code that stopped mapping the column, so the previous revision fails for the length of the rollout; nothing is in production (the staging window is the only cost). Registered in `integration-global-setup.ts` and `PERSISTENCE_BYPASS_IGNORES`.

**Backend HTTP surface:** none. **BFF endpoint spec:** none. **i18n keys:** no new key; two values change. **Env vars / feature flags:** none.
**New migration:** `apps/backend/src/contexts/billing/infrastructure/migrations/1748500000058-RemoveDeactivateTenantAuditAction.ts` (`…057` is the highest existing across contexts); registered in `apps/backend/src/test/integration-global-setup.ts` after `KeyRecurringAssignmentsByRequirement1748500000057`; `docs/DATABASE_SCHEMA.md` § `billing.operator_audit` (migration entry `3i`).

**Files to create/modify:**
- delete: `tenant-deactivated.event.ts` (+ `.spec.ts`), `tenant-deactivated-event.builder.ts`
- modify: `builders/platform/index.ts`, `platform-audit-log.handler.ts` (+ `.spec.ts`: "exactly the 2 platform domain event(s)"), `operator-audit.ts` (+ `.spec.ts`), `typeorm-operator-audit.repository.spec.ts`, `typeorm-operator-audit.repository.integration.spec.ts`, `purge.errors.ts`, `billing-error.mapper.ts`, `packages/types/src/error-codes.ts`, `packages/i18n/locales/en/errors.json`, `packages/i18n/locales/pt-BR/errors.json`, `raise-tenant-unavailable-notices.use-case.ts`, `infra/terraform/pubsub-catalog.json`, `apps/backend/src/test/integration-global-setup.ts`
- verify-only: `purge.errors.spec.ts`, `billing-error.mapper.spec.ts` (neither asserts the changed wording), `tenant.aggregate.spec.ts` is edited (its `deactivate()` and `isActive` cases go)
- create: the migration above
- docs: `docs/DOMAIN_EVENTS.md` (delete the placeholder `TenantDeactivated` heading), `docs/DOMAIN_MODEL.md` (the `operator_audit.action` sentence), `docs/DATABASE_SCHEMA.md` (the action list, the M27 migration list, the new migration entry), `docs/ERROR_CATALOG.md`, `docs/discovery/tenant-purge/tenant-purge.md` (two "removed by M27-S03e" notes become past tense)

**IAM / permissions:** none to add. Removing the catalog event destroys, in each project, the topic `ikaro-TenantDeactivated`, its DLQ topic, the push subscription `ikaro-TenantDeactivated-audit-log` and its DLQ-inspect subscription, plus their Foundation IAM members. All four were created in staging and prod by the apply of S02's merge (infra-deploy run 49390449798), so this is a real destroy. Nothing was ever published to them (no emitter).
**PR sequence (decided at discovery, user):** one mixed app and infra PR (`gh pr create --label infra-app-mix-ok`; the catalog is the only infra file, no `foundation/**` file changes). After the merge: (1) the staging envs apply runs by itself; (2) dispatch `foundation-deploy.yml` with `apply=false` and read the staging and prod plans: they must show only removals of the `TenantDeactivated` members; if a plan errors (for example a 404 reading an IAM member of the destroyed topic), stop and report, do not force; (3) dispatch the Foundation apply (`apply=true`, approve the `staging-foundation` and `production-foundation` Environments) **before** approving the prod envs apply, so prod removes the grants first and then the topic. **Not verified at discovery:** how the google provider reads a Foundation IAM member whose topic no longer exists (staging is envs-first by construction), and the staging `operator_audit` row count for `DEACTIVATE_TENANT` (gcloud and database access were unavailable; the no-writer argument is by construction).
**Live-verification check (post-merge):** after the applies, `gcloud pubsub topics list` and `gcloud pubsub subscriptions list` in `ikaro-staging` and `ikaro-prod` show none of the four `TenantDeactivated` resources, and the Foundation apply logs show the matching IAM members destroyed.
  - ⚠️ Post-merge live verification (2026-12-19): the envs and Foundation applies in staging and prod show the four `TenantDeactivated` resources destroyed and no Foundation drift (evidence on PR #945). Not run: the `gcloud pubsub ... list` read (auth expired) and the staging `DEACTIVATE_TENANT` row count.

**Acceptance criteria — product:** none user-visible. The only visible change is the `BILLING_PURGE_PROTECTED` sentence, which no longer says "deactivated".
**Acceptance criteria — technical:**
- [ ] `grep -rn "TenantDeactivated\|DEACTIVATE_TENANT" apps packages infra docs` (excluding `docs/discovery/**`, `plan/**`, `docs/USE_CASES.md` UC-142 stub, the delivered migration `…053`, and the new migration and its integration spec) finds nothing; `apps/web` no longer carries the `errorTenantDeactivated*` keys or the `'tenant-deactivated'` reason
- [ ] Unit (`operator-audit.spec.ts`): `OPERATOR_AUDIT_ACTIONS` equals `['GRACE','SUSPEND','UNSUSPEND','SET_EXEMPT','DELETE_TENANT']` and `DELETE_TENANT` still records with the reason payload; fails if the member is re-added
- [ ] Unit (`typeorm-operator-audit.repository.spec.ts`): a `DELETE_TENANT` row with a `{}` payload reconstitutes with `reason: ''` and `details: {}`
- [ ] Unit (`platform-audit-log.handler.spec.ts`): the handler subscribes to exactly `LeadFormSubmissionReceived` and `TenantProvisioned`, all with consumer `audit-log` and `skipWhenSuspended: false`
- [ ] Integration (`typeorm-operator-audit.repository.integration.spec.ts`): the CHECK admits each of the five actions, **rejects `DEACTIVATE_TENANT` and `PAYMENT_OVERRIDE`** through `CHK_billing_operator_audit_action`, and `pg_constraint.convalidated` is true; it fails if migration `…058` is not registered
- [ ] Migration `down()` (no migration spec, per `docs/ENGINEERING_RULES_TESTING.md` § Migration specs): run up, down, up against a throwaway local Postgres, check the CHECK definition after each step with `pg_get_constraintdef`, and record the three results in the PR body
- [ ] CI detectors pass with the event gone: `domain-event-audit-coverage`, the `pubsub-catalog` regenerate-and-diff job, `doc-link-integrity`, `closed-enum-registry`, `english-names`; `pnpm architecture-check` exit 0
- [ ] `grep -rn "isActive\|deactivate" apps/backend/src/contexts/platform apps/backend/src/test/builders/platform apps/backend/src/test/repositories/platform` finds only the new migration and its comment; `grep -rn "PLATFORM_TENANT_INACTIVE\|TENANT_INACTIVE\|tenant-deactivated\|errorTenantDeactivated" apps packages docs` (excluding `docs/discovery/**`, `plan/**`) finds nothing
- [ ] Migration `…059` `up` / `down` / `up` on a throwaway Postgres: the column is gone, back with `NOT NULL DEFAULT true`, gone again; the Platform and Billing integration suites pass with it registered
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-19):**
- **Pattern:** none: plain deletion — force: three delivered pieces have no emitter or writer after S16 was dropped, and a live topic with four resources and a CHECK value would otherwise sit unused.
- **Decisions:** 1. CHECK → narrow it with a new migration `…058`, not leave it wide (decided by: evidence, the union's doc says it mirrors the CHECK, and nothing ever wrote the value; recommended in the discovery draft); 2. infra order → staging envs-first (automatic), Foundation plan read before applying, prod Foundation-first before approving the prod envs apply (decided by: user); 3. scope widened to the two runtime default messages and the `BILLING_PURGE_PROTECTED` locale copy, found by grep (decided by: evidence); 4. *(reversed 2026-12-19, decided by: user)* `Tenant.deactivate()`, the `isActive` flag, `platform.tenants.is_active` and the web auth-error reason are removed too (item 4 and 5 above); it was first kept because it predated M27 and had no caller either; 5. the migration `down()` is verified by a manual up/down/up run recorded in the PR, not by a spec (decided by: evidence, `docs/ENGINEERING_RULES_TESTING.md` § Migration specs; reviewer-accepted).
- **Design review:** n/a — no new component. Candidates considered for the CHECK: narrow (chosen) / leave wide / drop only the union member; for the topic: remove the catalog entry (the only option, CI diffs the regenerated catalog).
- **Out of scope / Non-goals:** `RETRY_PURGE` and the `next_due_at` drop (S15); any new purge behaviour; editing migration `…053`; the staff, service and resource `isActive` flags (a different concept); renaming `ITenantDirectoryPort.listActiveTenants`.
- **Independent review:** Codex, 1 round, VERDICT BLOCKED_NEEDS_DECISION with 0 critical and 2 important; both accepted and fixed (the literal grep criterion now lists its exclusions, the `down()` verification is named); the reviewer did not complete the file, history and infrastructure checks (it listed them as unverified), so those rest on the author's evidence above; the infra-order decision it raised is settled by the user.
- **Not verified:** the provider's read of an IAM member whose topic is gone; the staging row count of `DEACTIVATE_TENANT`; live GCP state was read from CI logs because gcloud auth is expired in this session.

---

### M27-S04 — Participant kit (shared eraser, handler base, completion publishing) ✅ Done

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers (Pub/Sub consumers); `docs/DOMAIN_EVENTS.md` (`TenantPurgeContextCompleted`); `docs/BOUNDED_CONTEXTS.md` § Rule 2; `docs/discovery/tenant-purge/tenant-purge.md` decisions 16–19
**Dependencies:** M27-S02, M27-S03, M27-S03d (the cleanup of the delivered code lands before new work builds on it)
**Pattern:** one-use-case handler; durable progress per tenant, job and participant; literal `{ skipWhenSuspended: false }`; `event.correlationId` into the DTO; thrown errors prefixed `[PARTICIPANT]` (decision 16). The purge events are the shared classes of S02, so a participant handler needs no `permittedEdges` entry.

**Description:** `apps/backend/src/shared/purge/` holds the kit every participant story (S05–S12, S14) cites **by these exact names**:
- `BatchEraser` (`batch-eraser.ts`): `eraseInBatches(deleteBatch, { batchSize, maxPasses })` loops a caller-supplied bounded `deleteBatch(limit)` until it returns 0, sums per-table counts and fails loudly past `maxPasses`.
- `TenantPurgeParticipantHandler<TInput>` (abstract, `tenant-purge-participant.handler.ts`): owns the constructor, logger and `handle()` (it has no `subscribe()`: each concrete handler writes the literal `subscribe(…, { skipWhenSuspended: false })` so the catalog generator and detectors see it), calls exactly one use case, passes `event.correlationId`, and rethrows errors prefixed with the participant name (`[BOOKING] …`).
- `TenantPurgeCompletionPublisher` (`tenant-purge-completion.publisher.ts`): publishes `TenantPurgeContextCompleted { purgeJobId, participant, completedAt, counts, metadata? }` through `IOutboxPublisher.publish(envelope)` (`OUTBOX_PUBLISHER`, `shared/ports/outbox-publisher.port.ts`, inside the caller's transaction; not `IDomainEventPublisher`, because there is no aggregate); Billing stores `{ counts, metadata }` (nested) in `tenant_purge_steps.metadata`.
- `InMemoryTenantPurgeParticipant` (test harness, `src/test/infrastructure/`): a participant double for coordinator and handler specs.
Use `shared.tenant_purge_work` (S04 migration, `docs/DATABASE_SCHEMA.md`) through `ITenantPurgeWorkRepository`, and the protocol lives in a fifth class, `TenantPurgeWorkService` (`tenant-purge-work.service.ts`), so the handler stays thin and the eraser a pure loop. The inbox claim records delivery only; completion meaning lives in the work row (`result`, `completed_at`). Admission: validate the committed job, tenant and phase through `ITenantPurgeDispatchValidator`, implemented by Billing (`BillingTenantPurgeDispatchValidator`, S04; it reads through the new `ITenantPurgeJobRepository.findById(tenantId, jobId)`, no lock): `REQUESTED` and `IN_PROGRESS` admit; `FAILED`, `COMPLETED`, an unknown job and another tenant's job are refused; PLATFORM is admitted only with eight non-root steps recorded. The work row is created by `INSERT … ON CONFLICT DO NOTHING` and then locked `FOR UPDATE` (lock `P-K1`), only after admission. The kit opens **one transaction per batch** holding the row lock, the participant's `deleteBatch(limit)` and the counts/checkpoint update; the callback joins it and never calls `txManager.run()` (a nested `run()` opens a second connection). A crash resumes at the last committed batch. External work uses a bounded lease with a generation check on return, idempotent external operations and a fresh postcondition check; no transaction is held over network I/O. `counts` (confirmed deletions) and `unknown_outcomes` (operations of unknown result) are separate, and `unknown_outcomes` are never counted as confirmed. Finalize refuses while `unknown_outcomes` is non-empty; a participant that legitimately completes with a warning (PROVIDER after its N attempts) resolves them into `metadata` (plain JSON object, size-capped, content pinned PII-free by that participant's story) and clears them in the same finalize call. At the time budget, the kit checkpoints and enqueues the continuation through the outbox in the same transaction, leaving the participant incomplete: the continuation is a fresh envelope of the participant's own phase event (`TenantPurgeRequested`, or `TenantPurgeRootRequested` for PLATFORM), the same mechanism S15's retry uses to re-drive a phase; other participants replay their stored result. (As built, every committed batch also set `next_due_at`, a wake-up for a progress monitor; S15 removes that column and its two indexes, 2026-12-19, because no monitor exists.) Duplicate delivery cannot start a concurrent lease or turn an incomplete claim into success. Finalize writes the verified result, enqueues the completion and clears `checkpoint`, the lease and `next_due_at` in one transaction. A completed replay re-emits the stored `counts` and `metadata` with a new event ID. All S05–S14 participant references to publishing mean this protocol. The kit's constants (`tenant-purge-kit.constants.ts`: batch size 500, max passes 2000, time budget 40 s, lease TTL 120 s) are provisional starting values, tuned in the S25 staging drill on the largest staging tenant.

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration:** expand-only shared work table, indexed for tenant/job (the two partial indexes and `next_due_at`, built for a monitor, are dropped by S15). Register in integration setup. **i18n / env / flags:** none.

**Files to create/modify:**
- `apps/backend/src/shared/purge/{batch-eraser,tenant-purge-participant.handler,tenant-purge-completion.publisher,tenant-purge-work.service,tenant-purge-work.types,tenant-purge-kit.constants}.ts` (+ specs; `tenant-purge-work.service.integration.spec.ts`)
- `apps/backend/src/shared/ports/{tenant-purge-work-repository.port,tenant-purge-dispatch-validator.port}.ts` (new: `TENANT_PURGE_WORK_REPOSITORY`, `TENANT_PURGE_DISPATCH_VALIDATOR`)
- `apps/backend/src/shared/infrastructure/purge/{tenant-purge-work.entity,typeorm-tenant-purge-work.repository,tenant-purge-kit.module}.ts` (+ specs, `.integration.spec.ts`, `.lock.integration.spec.ts`): the adapter sits beside `shared/infrastructure/inbox/` because use cases may not import `shared/infrastructure/`; `TenantPurgeKitModule` is `@Global()` and exports both kit tokens and the service
- `apps/backend/src/shared/infrastructure/migrations/1748500000054-CreateSharedTenantPurgeWork.ts` (new; recheck the next free timestamp at implementation)
- `apps/backend/src/app.module.ts` (modify: import `TenantPurgeKitModule`) · `apps/backend/src/test/integration-global-setup.ts` (modify: entity and migration)
- `apps/backend/src/test/builders/tenant-purge-work.builder.ts` (new) · `apps/backend/src/test/infrastructure/{in-memory-tenant-purge-work.repository,in-memory-tenant-purge-dispatch-validator,in-memory-tenant-purge-participant}.ts` (new)
- `apps/backend/src/contexts/billing/application/ports/tenant-purge-job-repository.port.ts`, its TypeORM adapter and in-memory twin (modify: add `findById(tenantId, jobId)`, no lock)
- `apps/backend/src/contexts/billing/infrastructure/purge/billing-tenant-purge-dispatch-validator.ts` (+ spec, `.integration.spec.ts`) (new) · `apps/backend/src/contexts/billing/billing.module.ts` (modify: provide and export `TENANT_PURGE_DISPATCH_VALIDATOR`, as `TENANT_ACCESS_PORT`)
- `docs/DATABASE_SCHEMA.md`, `docs/LOCK_CATALOG.md` (lock `P-K1`), `docs/DOMAIN_EVENTS.md` (continuation trigger) (modify) · `docs/REPOSITORY_STRUCTURE.md` (verify-only: already names the `shared/purge/` carve-out)
- Verify-only: `packages/architecture-check/architecture-policy.json` (an entry only if a detector asks)

**Acceptance criteria — product:** none user-visible.
**Acceptance criteria — technical:**
- Unit:
  - [ ] `batch_eraser_sums_counts_until_a_batch_returns_zero`; `batch_eraser_fails_loudly_past_max_passes` (`batch-eraser.spec.ts`)
  - [ ] `rethrows_with_participant_prefix_and_correlation_id`; `calls_exactly_one_use_case`; `test_subclass_passes_skipWhenSuspended_false` (the spec's test subclass spells the literal `subscribe(…, { skipWhenSuspended: false })` and the bus receives exactly it); `base_source_has_no_subscribe_call` (`tenant-purge-participant.handler.spec.ts`). The abstract base has no `subscribe()`; each participant story asserts the detectors and handler-name uniqueness on its own concrete class
  - [ ] `refuses_unknown_cross_tenant_terminal_failed_and_premature_platform_jobs`; `a_refused_admission_deletes_nothing` (`tenant-purge-work.service.spec.ts`, in-memory validator)
  - [ ] `external_calls_never_run_inside_the_transaction` (no active transaction when the external callback runs; `transactional-io` stays green)
  - [ ] `unresolved_outcomes_block_finalize_until_resolved_into_metadata`; `provider_style_exhausted_attempts_complete_with_warning_and_opaque_ids_never_counted`
  - [ ] `at_the_time_budget_it_checkpoints_enqueues_one_continuation_and_stays_incomplete` (clock injected)
  - [ ] `a_job_marked_failed_mid_invocation_finishes_within_budget_and_the_coordinator_ignores_it`
  - [ ] `completion_publisher_carries_counts_numbers_only_and_metadata_as_a_plain_object` (`tenant-purge-completion.publisher.spec.ts`)
- Integration (real Postgres, `tenant-purge-work.service.integration.spec.ts`, `typeorm-tenant-purge-work.repository.integration.spec.ts`):
  - [ ] `crash_after_a_committed_batch_resumes_at_the_checkpoint_without_double_counting`; `rollback_after_a_batch_leaves_counts_and_rows_unchanged`
  - [ ] `finalize_commits_result_and_completion_together_and_clears_checkpoint_and_lease`; `completion_rollback_leaves_no_outbox_row_and_no_result`
  - [ ] `a_completed_replay_reemits_original_counts_and_metadata_with_a_new_event_id`; `a_replay_preserves_unresolved_charge_ids_and_warning`
  - [ ] `a_duplicate_during_a_live_lease_is_acknowledged_and_next_due_at_stays_set`; `checkpoint_and_continuation_outbox_roll_back_together`
  - [ ] `oversized_checkpoint_and_metadata_are_rejected_by_the_check`
  - [ ] `billing_validator_refuses_a_failed_completed_unknown_or_other_tenant_job_against_real_rows`
- Lock (`tenant-purge-work.lock.integration.spec.ts`, mutation-checked, on its own tenant, `docs/LOCK_CATALOG.md` § 3.1):
  - [ ] `concurrent_first_deliveries_create_one_row_and_hold_one_lease`; `parallel_duplicates_cannot_hold_two_leases`; `an_expired_lease_is_taken_over_and_the_stale_generation_is_rejected`; `an_incomplete_claim_never_becomes_success`
- Tenant isolation:
  - [ ] `eraser_never_touches_other_tenant` (the eraser against a real table deletes only the given tenant's rows, `batch-eraser.integration.spec.ts`)
  - [ ] `work_for_a_job_of_another_tenant_is_rejected_by_the_composite_fk`
- E2E: none: S24 owns the spanning golden path and nothing here is routed.
- [ ] Negative guarantee: an incomplete claim, a duplicate delivery and a live lease never produce a completion (the three tests above pin it)
- [ ] Coverage ≥ 80% on changed code; `tsc --noEmit` clean; `transactional-io`, `global-module-export-pairing`, builder and doc-pointer detectors green

**Resolved during story-discovery (2026-12-16):**
- **Pattern:** ports and adapters around a durable work row, plus an abstract thin handler and a pure batch loop. Force: nine participants across seven contexts need one crash-safe, replay-safe erase protocol that no single context owns.
- **Decisions:** 1. Continuation → republish the participant's own phase event (decided by: user, recommended option A over a targeted `TenantPurgeWorkContinued` event). 2. Work table links to the Billing job by a composite FK `(tenant_id, job_id)` → `billing.tenant_purge_jobs (tenant_id, id)` (decided by: user; invariant 4; cross-schema FKs: this work table's own FK to `billing.tenant_purge_jobs` is the one the purge adds; no `booking` table references `platform.tenants` (verified at M27-S06 discovery)). 3. A fifth class `TenantPurgeWorkService` owns the protocol (decided by: evidence, handler must be thin and the eraser pure; reviewer-accepted). 4. The Billing validator adapter is in S04 and reads through a new unlocked `findById` (evidence: the S02 port has only `findLatestByTenant` and `findByIdForUpdate`; reviewer-accepted). 5. A job turning `FAILED` mid-invocation: the invocation finishes within its budget and the coordinator ignores it (evidence: S15 ignores late completions for a `FAILED` job until its retry). 6. First work row created by insert-on-conflict then `FOR UPDATE`; new lock `P-K1`, taken alone (reviewer-accepted). 7. The base has no subscribe helper; each concrete handler writes the literal `subscribe()` (evidence: the catalog generator reads the call site; reviewer-accepted). 8. Unresolved outcomes block finalize until a participant resolves them into `metadata` (reviewer-accepted: PROVIDER completes with a warning). 9. Batch size 500, max passes 2000, time budget 40 s, lease TTL 120 s are provisional (tuned in the S25 staging drill).
- **Design review:** `TenantPurgeWorkService` → `ITenantPurgeWorkRepository` / `TypeOrmTenantPurgeWorkRepository` (second adapter: in-memory twin; provided by global `TenantPurgeKitModule`) and `ITenantPurgeDispatchValidator` / `BillingTenantPurgeDispatchValidator` (provided and exported by `BillingModule`). Likely next changes: a tenth participant (constants, CHECK migration, one handler); batch tuning (constants file).
- **External counts (decided 2026-12-16, user, after review):** the kit counts only what `eraseTable` deletes, atomically with its rows. It offers no way to add a count after an external call, because that cannot be both crash-safe and replay-safe without evidence of the operation itself. S05 (GCS removals by bucket/prefix, where `deletePrefix` returns 0 on replay) and S11 (provider outcomes) each design their own replay-safe record of the external operation and its count, and name how it reaches the completion `counts`/`metadata`. *(S05, 2026-12-23, user: lower-bound counts through `eraseTable` with a no-I/O callback, undercounting at most one batch after a crash.)*
- **Out of scope / Non-goals:** the participant use cases (S05–S12, S14), the coordinator (S13), failure recording and retry (S15), any `subscribe()` call, any Foundation or Terraform change, a new event class.
- **Independent review:** Codex, 1 round, final VERDICT: BLOCKED_NEEDS_DECISION (2 Critical, 8 Important, 1 Minor; all accepted or settled by evidence; the two open design points answered by the user as the reviewer's preferred options).
- **Not verified:** whether the `architecture-check` detectors need an `architecture-policy.json` entry for the shared token that Billing implements; whether the global module's exports pass `global-module-export-pairing`; real checkpoint size and the tuning constants; acknowledgment and delayed-wake-up behaviour under concurrent push delivery; the final migration timestamp.

---

### M27-S21 — Late-event hardening: handlers that run for a denied tenant must not recreate erased data ✅ Done

**Agent:** backend-ts
**Complexity:** L
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge.md` CAND-03 A3/A4, decision 24 and open item 3; `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement — the declarative choke points (item 3, Events); `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers and § Billing (partly built) — provider webhooks, the access port, gated subscriptions and trigger jobs; `docs/BOUNDED_CONTEXTS.md` § Communication Patterns; `docs/ENGINEERING_RULES_TESTING.md` § Notification spec setup and § InMemory doubles; `docs/RUNBOOKS.md` § A message landed in a dead-letter topic
**Dependencies:** M27-S03, M27-S03d (its accepted in-flight `ChargeIssued` case relies on this story's guard on the `charge-issued` handler)
**Pattern:** Extension of the existing delivery gate (decorator `GatedEventBus`): an opt-in `SubscribeOptions.skipWhenPurging`, read once per delivery through the existing `TenantAccessPort`; no per-handler or per-use-case reinvention and no new cross-context adapter. Force: one place decides delivery against tenant state, so the 18 consumers below, and any future one, cannot recreate erased data and the use cases carry no access logic (`docs/ENGINEERING_RULES_SHARED.md` item 3). The two loyalty crons that bypass `TenantJobRunner` skip purge-marked tenants through one new batch read on the same port.

**Description:**
Events are delivered at least once, with retries and backlog, so an event published before a purge can arrive after a participant has finished. Handlers declared `skipWhenSuspended: true` are already dropped by the gate for a purging tenant (`purging` implies `operational: false`). The risk is the 18 subscriptions declared `{ skipWhenSuspended: false }` that write tenant data or send e-mail and so run for a purging tenant. They add `skipWhenPurging: true` to their literal; `GatedEventBus` then reads `getAccess(event.tenantId)` once and, when the answer is `purging`, acknowledges and drops the event and logs `late_event_skipped_purge` (`tenantId`, `eventId`, `eventName`, `consumerName`; no PII). **Fail closed:** for a subscription that sets `skipWhenPurging`, a thrown lookup or a `degraded: true` answer makes the gate throw so the transport nacks and redelivers (push returns 5xx; recovery after the 5 delivery attempts is the documented dead-letter replay, `docs/RUNBOOKS.md`); every other subscription keeps today's fail-open, and an envelope with no `tenantId` still runs. **Enumeration (verified at story-discovery, open item 3; `grep` over `apps/backend/src`):** (1) loyalty `BookingCompletedHandler` (earn and redemption settlement write `loyalty_entries/balances/redemptions`; its use case still reads access itself for earning and fails open there after a healthy gate read); (2) booking `StaffDeactivatedHandler`; (3-6) the four `TenantProvisioned` consumers (booking `TenantProvisionedBookingHandler`, staff `TenantProvisionedHandler`, billing `TenantProvisionedBillingHandler`, notification `TenantProvisionedNotificationHandler`): after an erase the booking and staff use cases throw "already marked processed but no … found" and the billing one throws `SignupRegistrationNotAvailableError`, a nack loop the gate now prevents; (7) booking `SubscriptionSuspendedTenantUnavailableHandler`; (8) notification `StaffInvitedHandler`; (9) `TenantUnavailableNoticeHandler`; (10-18) the nine Billing e-mail handlers (`billing-reminder`, `charge-paid`, `plan-changed`, `charge-issued`, `subscription-suspended`, `price-change-announced`, `subscription-past-due`, `subscription-reactivated`, `subscription-cancelled`). A `ChargePaid` landing during a purge is still recorded in Billing (S03b) but produces no `notification_logs` row or e-mail. **Out of scope (verified):** the five `*-audit-log.handler.ts` files (write only `shared.inbox` and a log line), Platform's three hotsite-revalidation handlers (no tenant data), `dead-letter.handler.ts` (logs only), and every purge participant handler (it must run for a purging tenant); the S22 warning handler declares its own value in S22. **The tenant that no longer exists is not a separate case:** a purge needs a retained subscription (S13) and no code deletes a tenant before S14, so a purged tenant always answers `purging` (the subscription is kept, S12); a tenant that is both missing and subscriptionless is unreachable and is not handled. **System-wide crons outside `TenantJobRunner`, reviewed one by one:** `ExpirePointsJob` and `NotifyExpiringPointsJob` skip purge-marked tenants through a new `TenantAccessPort.listPurgingTenantIds()` (ids of tenants with `purge_requested_at IS NOT NULL`, any status; one indexed read per run through `IDX_billing_subscriptions_purge_requested_at`; a failed read throws so the trigger is redelivered; suspended tenants still expire and notify, O-L1). The skipped tenant's entries are never expired: a purging tenant can never become operational again (reactivation is refused, S03) and S09 erases them, so advancing the expiry watermark past them is intended. The list is read once per run, so a purge requested mid-run is not seen for the rest of that run: **accepted residual (user decision, 2026-12-16)** because it cannot recreate loyalty data (`ExpirePointsJob`: an erased balance is never upserted and `balance_expiry_log.entry_id` has a foreign key to `loyalty_entries`, so the group fails and the next run is clean; `NotifyExpiringPointsJob`: at most a tenant-keyed outbox row, swept at 14 days, whose e-mail handler the gate drops). The retention purges (`ChatbotRetentionPurgeJob`, `LeadFormRetentionPurgeJob`, `ResourceOccupancyRetentionPurgeJob`, `PurgeProviderEventsUseCase`) only delete, and `ChatbotBalancePollJob` writes one global balance: none can create tenant data. A cached pre-purge copy up to 10 s old on another instance and the milliseconds between the gate's read and a handler's write stay the plan's accepted residuals (§ Re-plan 2026-12-15).

**Backend use case steps:** none (no use case changes). **Backend HTTP surface:** none. **BFF endpoint spec:** none. **New migration / i18n keys / env vars / feature flags:** none (the partial index exists; `pubsub-catalog.json` is unchanged because the generator reads no option key).

**Files to create/modify** (locked at story-discovery; paths under `apps/backend/src/` unless stated):
- `shared/ports/event-bus.port.ts` (modify: `skipWhenPurging?`, docblock); `shared/infrastructure/event-bus/gated-event-bus.ts` (modify: wrap on the key, skip on `purging`, fail closed on throw or `degraded`) + `gated-event-bus.spec.ts` (modify)
- `shared/infrastructure/event-bus/event-handler-suspension-declarations.spec.ts` (modify: the regex at lines 21-27 matches the whole literal and must accept the new key; pin the 18; closed-world list so a new `skipWhenSuspended: false` handler must be classified as "must skip when purging" or "runs while purging")
- the 18 handler files (modify: add `skipWhenPurging: true` to the literal) and their `*.handler.spec.ts` (modify: the exact `{ skipWhenSuspended: false }` option assertions, 21 handler specs mention the option, e.g. `booking-completed.handler.spec.ts:31`): `contexts/loyalty/infrastructure/events/booking-completed.handler.ts`, `contexts/booking/infrastructure/events/{staff-deactivated,tenant-provisioned,subscription-suspended-tenant-unavailable}.handler.ts`, `contexts/staff/infrastructure/events/tenant-provisioned.handler.ts`, `contexts/billing/infrastructure/events/tenant-provisioned-billing.handler.ts`, `contexts/notification/infrastructure/events/{tenant-provisioned,staff-invited,tenant-unavailable-notice,billing-reminder-notification,charge-paid-notification,plan-changed-notification,charge-issued-notification,subscription-suspended-notification,price-change-announced-notification,subscription-past-due-notification,subscription-reactivated-notification,subscription-cancelled-notification}.handler.ts`
- `shared/ports/tenant-access.port.ts` (modify: `listPurgingTenantIds()`); `contexts/billing/application/ports/subscription-repository.port.ts`, `infrastructure/repositories/typeorm-subscription.repository.ts`, `caching-subscription.repository.ts` (forwards uncached like the other batch reads) + `caching-subscription.repository.spec.ts`, `infrastructure/cross-context/billing-tenant-access.adapter.ts` + `billing-tenant-access.adapter.spec.ts`, new `application/use-cases/list-purging-tenant-ids.use-case.ts` (+ spec), `billing.module.ts` (provider) (all under `contexts/billing/`); `test/repositories/billing/in-memory-subscription.repository.ts`, `test/infrastructure/in-memory-tenant-access.port.ts` (`seedPurging` also feeds the new list)
- `contexts/loyalty/application/jobs/expire-points.job.ts` and `notify-expiring-points.job.ts` (modify: inject the access port, skip purging tenants' groups, fail the run on a failed read) + `expire-points.job.spec.ts`, `notify-expiring-points.job.spec.ts`, `*.job.integration.spec.ts`, `contexts/loyalty/application/loyalty-balance-lock.integration.spec.ts` (constructs `ExpirePointsJob` directly), `loyalty.module.ts` if the provider list needs it
- integration specs through the real gate (the loyalty, booking and notification integration apps already run `GatedEventBus` over a hand-built transport): `contexts/loyalty/infrastructure/events/booking-completed.handler.integration.spec.ts`, `contexts/booking/infrastructure/events/staff-deactivated.handler.integration.spec.ts`, `tenant-provisioned.handler.integration.spec.ts` (booking and staff), `tenant-unavailable-notice.integration.spec.ts`, `contexts/notification/infrastructure/events/billing-emails.handler.integration.spec.ts` (modify), plus new ones for the Billing and Notification `TenantProvisioned` consumers, `staff-invited` and `SubscriptionSuspended` fan-out where absent
- docs in the implementation commit: `docs/discovery/tenant-purge/tenant-purge.md` § 8. Open items (named owner), item 3 (mark resolved with the final list), `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement — the declarative choke points (item 3) and `docs/ENGINEERING_RULES_BACKEND.md` (the gated-subscriptions paragraph and the batch-read sentence at line 212: the option, the fail-closed exception, the new batch read), `docs/DOMAIN_MODEL.md` § `TenantAccessPort` (the batch reads it enumerates), `docs/BOUNDED_CONTEXTS.md` if it lists the declared options
- verify-only: `contexts/billing/application/use-cases/get-tenant-access.use-case.ts` (already answers `purging` first), the five audit-log handlers, the three Platform revalidation handlers, the purge participant handlers, `packages/infra-scripts/src/pubsub-catalog.ts`, the nine `send-*-notification` use cases and `base-billing-notification.use-case.ts` (unchanged)

**Acceptance criteria — product:**
- [ ] After a tenant's purge has been requested, no late event recreates its loyalty entries, staff, resources, subscription, templates or notification rows.
- [ ] A payment that lands during a purge is still recorded (fiscal), but produces no new notification row or e-mail for the erased tenant.
- [ ] Provisioning a brand-new tenant and ordinary suspended-tenant e-mails behave exactly as today.

**Acceptance criteria — technical:**
- Unit `gated-event-bus.spec.ts`:
  - [ ] `skipWhenPurging_acknowledges_and_drops_for_a_purging_tenant` (handler not called, one `late_event_skipped_purge` log with `tenantId`, `eventId`, `eventName`, `consumerName` and no personal data)
  - [ ] Negative guarantee: `skipWhenPurging_still_runs_for_a_suspended_non_purging_tenant` and `..._for_an_operational_tenant` (the guard keys on `purging`, not on suspension)
  - [ ] `a_subscription_without_skipWhenPurging_performs_no_access_lookup` (default off; `getAccessCalls` empty) and `a_subscription_without_skipWhenPurging_still_fails_open_on_a_lookup_error`
  - [ ] `lookup_error_nacks_and_never_calls_the_handler_for_skipWhenPurging`, `degraded_answer_nacks_for_skipWhenPurging`, `envelope_without_tenantId_runs`
  - [ ] `purging_tenant_A_does_not_skip_tenant_B_in_the_same_subscription`; a redelivered event is skipped again and never reaches the handler
- Unit `event-handler-suspension-declarations.spec.ts`: [ ] `the_18_listed_subscriptions_declare_skipWhenPurging_true`; [ ] `closed_world_every_skipWhenSuspended_false_handler_is_classified`; [ ] `participants_audit_log_and_dead_letter_never_declare_skipWhenPurging`; the `event-handler-suspension-declaration` detector still passes (the `skipWhenSuspended` literal is unchanged on every handler)
- Unit `list-purging-tenant-ids.use-case.spec.ts`, `billing-tenant-access.adapter.spec.ts` (delegation), `caching-subscription.repository.spec.ts` (uncached forwarding), `expire-points.job.spec.ts` and `notify-expiring-points.job.spec.ts`: [ ] a purging tenant's due entries are skipped (no balance write, no expiry log, no outbox), a suspended non-purging tenant is still processed, an empty list changes nothing, a failed list read throws before any write and before the watermark advances
- Integration (real Postgres, real `GatedEventBus`, real handler and use case; each affected subscription is exercised by name, once with a purging tenant and once with an ordinary `SUSPENDED` tenant):
  - [ ] Per context, with the tenant seeded in its post-erasure state: loyalty `BookingCompleted` with a points discount writes no entry, balance, redemption or inbox row; booking `StaffDeactivated` and `SubscriptionSuspended` change nothing and publish no command; Staff, Booking, Notification and Billing `TenantProvisioned` for a purged tenant (subscription kept, tenant row absent) create nothing and do not throw; a genuinely new tenant still provisions everything
  - [ ] Notification: `ChargePaid` records the charge in Billing and writes no `notification_logs` row and sends no e-mail; `ChargeIssued` for a purging tenant (S03d's accepted case) writes no row and sends no e-mail; the other seven Billing e-mail handlers, `StaffInvited` and `TenantUnavailableNotice` likewise, parametrised in `billing-emails.handler.integration.spec.ts`
  - [ ] Transport behaviour: a thrown or degraded lookup through the push dispatch writes no side effect and answers 5xx; after recovery the redelivery runs the handler once
  - [ ] `listPurgingTenantIds` repository integration: marked `ACTIVE`, `TRIALING`, `SUSPENDED` and exempt tenants are included, unmarked ones are not; the `EXPLAIN` is recorded (`enable_seqscan` off, the real plan, as `typeorm-subscription.repository.access-batch.integration.spec.ts` does)
  - [ ] `ExpirePointsJob` with entries read and then erased: the first run fails on the foreign key and recreates nothing, the retry succeeds; `loyalty-balance-lock.integration.spec.ts` still passes
- Tenant isolation:
  - [ ] A purging tenant A does not suppress tenant B's late events (in each context's integration spec) nor B's expiry and warning
- E2E: none — covered by integration; spanning path is S24
- [ ] Negative guarantee (named): an ordinary `SUSPENDED` tenant's `skipWhenSuspended: false` handlers still run (the guard keys on `purging`, not on suspension)
- [ ] The `skipWhenSuspended` literal is unchanged on every handler (`event-handler-suspension-declaration` passes)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-16):**
- **Pattern:** extension of the existing delivery gate with an opt-in `skipWhenPurging` (decorator `GatedEventBus`) — force: one place decides delivery against tenant state, so 18 consumers and any future one cannot recreate erased data and no use case carries access logic.
- **Decisions:** 1. Guard home → the delivery gate, not a helper in each use case as this story first read (decided by: user, 2026-12-16; evidence `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement — the declarative choke points (item 3), reviewer agreed it fits once failure semantics were fixed). 2. Lookup failure → fail closed for `skipWhenPurging` subscriptions only (nack and redeliver; recovery is the documented dead-letter replay); the 10 s stale-cache window and the milliseconds check/write window stay accepted (decided by: user). 3. The two loyalty crons → skip purge-marked tenants through a new `TenantAccessPort.listPurgingTenantIds()`, honouring S09's "S21 covers them" (decided by: user). 4. The "tenant no longer exists" branch is dropped: a purged tenant always answers `purging` because its subscription is kept (decided by: user; evidence plan S12 "Retained", no tenant-delete path before S14). 5. A once-per-run list means a purge requested mid-run is not seen for the rest of that run → accepted residual, backstopped by the `balance_expiry_log` foreign key and outbox-only writes (decided by: user). 6. Skipped expiry entries of a purging tenant are never expired and the watermark may pass them (author; the tenant cannot become operational again, S09 erases them). 7. Handler specs asserting the exact option object, three extra spec files and four docs join the file list (reviewer-accepted).
- **Design review:** gate extension → no new port (it already depends on `TenantAccessPort`), provided by `event-bus.module.ts` (`EVENT_BUS` → `GatedEventBus`), second adapter n/a; batch read → port method on `TenantAccessPort`, Billing adapter plus `InMemoryTenantAccessPort` twin. Likely next changes: S22's warning handler declares the key in one literal; a future purge-aware cron reads the same list. Load: +1 `getAccess` per delivery on 18 subscriptions only, served from `CachingSubscriptionRepository` (operational 300 s, `SUSPENDED` 10 s), nothing unbounded; one indexed read per cron run.
- **Out of scope / Non-goals:** the use cases and their constructors, a lock between the check and the write, the S22 warning handler, the loyalty eraser's tolerance of a re-inserted `balance_expiry_log` row (S09), any UI.
- **Independent review:** Codex, 2 rounds, final VERDICT BLOCKED_NEEDS_DECISION (round 2: critical=1 important=4 minor=1; the Critical, the once-per-run snapshot window, was settled by the user's decision 5, the Importants accepted: files, docs, watermark lifecycle, recovery path). Disagreement: reviewer asked for a fresh per-group check or a lock; user chose to accept the snapshot (reviewer disagrees, user decided).
- **Not verified:** the `EXPLAIN` plan of the new query on representative data; whether the per-context integration apps can drive the push-dispatch path for the transport test (implementer reads `pubsub-push.controller.integration.spec.ts` first); that every one of the 21 handler specs needs only an option-literal change; exact line numbers in the nine `send-*` use cases (unchanged).
---

## Wave 2 — Coordination and retry

### M27-S13 — Purge coordinator: request, record steps, request the root, complete (UC-132) ✅ Done

  - ⚠️ docs/BUSINESS_LOGIC_REFERENCE.md has no purge-coordinator section (the eighth-step rule) — to add with the S24 close-out, 2026-12-17

**Agent:** backend-ts
**Complexity:** L
**Docs to load:** `docs/USE_CASES.md` UC-132 (all), UC-134 A1; `docs/DOMAIN_EVENTS.md` § Billing Context Events (`TenantPurgeRequested`, `TenantPurgeContextCompleted`, `TenantPurgeRootRequested`); `docs/LOCK_CATALOG.md` § Billing locks (B-R1, B-Q1, B-J1, B-I1 ladder); `docs/ENGINEERING_RULES_BACKEND.md` § Transactions, § Event Handlers, § Choosing a race-condition primitive; `docs/DOMAIN_MODEL.md` § Aggregate: Subscription, TenantPurgeJob; `docs/discovery/tenant-purge/tenant-purge.md` decisions 8, 12, 14, 17, 25
**Dependencies:** M27-S01, M27-S02, M27-S03, M27-S04 (S05–S12 are not required: the coordinator is tested with in-memory participants), M27-S21
**Pattern:** Command use cases under B-R1 (creation) and B-J1 (step recording); the job row is the coordinator state (process-manager shape: the job records which participants finished, and the eighth recorded step triggers the next phase). Event handlers are thin: one use case each.

**Description:**
**Request.** Every entry point uses `RequestTenantPurgeUseCase`. Take B-R1 via a fresh locked read. Apply the reason-specific predicate inside the lock through `Subscription.assertPurgeAdmissible` (decided at discovery 2026-12-16: complete for `OPERATOR_REQUEST` only; `SUSPENSION_AGE` and `SELF_SERVICE_DISCARD` are registered fail-closed until S22 and S16b supply their rules and the `SELF_DISCARD` reason; see "Resolved during story-discovery" below, which wins over any older wording in this block). **Minimum suspension age:** for every reason (`SUSPENSION_AGE`, `OPERATOR_REQUEST`, `SELF_SERVICE_DISCARD`) the subscription must be `SUSPENDED` with `suspended_at <= now - PURGE_MIN_SUSPENSION_HOURS` (24, a code constant); an exempt or active tenant is refused with `409 BILLING_PURGE_NOT_ALLOWED` (one code for the age and the exemption refusals; the not-yet-eligible answer carries the date it becomes available) until its exemption is removed and it has been suspended that long. No reason is exempt: `SELF_SERVICE_DISCARD` additionally requires the suspension reason `SELF_DISCARD` and is requested only by the sweep (S22). Never trust earlier status or `canDiscard` alone. Refuse the owner (`PLATFORM_OWNER_TENANT_SLUG`), stale state and duplicate jobs with S01/S03 codes. In one transaction set `purge_requested_at` once, insert `REQUESTED` under B-Q1, persist required audit and enqueue `TenantPurgeRequested` via `IOutboxPublisher`. Verify the flag/job invariant by read-back and rollback tests. This is a committed local request (the independent-evidence story S13b was dropped, 2026-12-19). Cache eviction is a convenience: the tenant has been suspended for at least 24 hours, so every instance already denies it.

**Steps.** `TenantPurgeContextCompletedHandler` passes `event.correlationId` to one use case. Under B-J1 verify tenant, job, phase, participant and durable work result. Ignore unknown, cross-tenant, terminal, premature PLATFORM and duplicate results. Preserve FAILED until operator retry. Insert a unique step with original counts and validated metadata. Move to IN_PROGRESS on first progress. Only the eighth distinct non-root insert enqueues `TenantPurgeRootRequested` atomically. PLATFORM completes only after all eight. Update progress on real work. B-I1 remains separate. Record PII-free completion telemetry keyed by tenant and job, deduplicated by that key. S13 exposes locked admission policies implemented by later entry points. No incomplete policy can admit a request. Verify the data map against a migrated schema before activation.
**Reload after a rolled-back transaction (carried from M27-S02).** `ITenantPurgeJobRepository.save()` marks the aggregate persisted as soon as its statements run, even inside an outer `txManager.run()` that later rolls back, so a retried transaction must reload the job under B-J1 (`findByIdForUpdate`) and never reuse the instance from the failed attempt.

**Backend use case steps:**
**UC-132 — request:** validate reason, actor, correlation and tenant. Commit the complete request above. Actual bus delivery is out of transaction.
**UC-132 — record a step:** atomically record the step and enqueue the next phase when due. A crash before dispatch must be recoverable from the outbox.
**Backend HTTP surface:** none (event-driven; the entry-point stories add the routes).
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none (the table, column and codes are S01/S02).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/domain/purge-admission.ts` (+ `.spec.ts`) (new): the per-reason rules as a `Record<PurgeReason, PurgeAdmissionRule>` (compile-time exhaustive; the runtime lookup throws on a missing key, never admits); `apps/backend/src/contexts/billing/domain/billing-constants.ts` (modify — `PURGE_MIN_SUSPENSION_HOURS = 24`)
- `apps/backend/src/contexts/billing/domain/subscription.aggregate.ts` (modify — `assertPurgeAdmissible(reason, now, isPlatformOwner)`, revise the `requestPurge` JSDoc: callers call the assertion first on the B-R1 locked instance) + `subscription.aggregate.purge-admission.spec.ts` (new)
- `apps/backend/src/contexts/billing/domain/errors/purge.errors.ts` (+ `purge.errors.spec.ts`) (modify — `PurgeNotAllowedError` gains `availableAt: Date | null`); `apps/backend/src/contexts/billing/infrastructure/http/billing-error.mapper.ts` (+ spec) (modify — `params: { availableAt }`, precedent `PriceNoticeTooShortError` → `minNoticeDays`)
- `apps/backend/src/contexts/billing/application/use-cases/request-tenant-purge.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`, `.lock.integration.spec.ts`) (new); `record-tenant-purge-step.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new). Input/Result types per `{ClassName}Input`/`{ClassName}Result` (`RequestTenantPurgeUseCaseInput`, …)
- `apps/backend/src/contexts/billing/infrastructure/events/tenant-purge-context-completed.handler.ts` (+ `.spec.ts`) (new; literal `{ skipWhenSuspended: false }`, never `skipWhenPurging`; class name unique); `apps/backend/src/shared/infrastructure/event-bus/event-handler-suspension-declarations.spec.ts` (modify — list the handler under the "runs while suspended" billing files)
- `apps/backend/src/contexts/billing/billing.module.ts` (modify — providers)
- `apps/backend/src/shared/ports/tenant-purge-work-repository.port.ts`, `apps/backend/src/shared/infrastructure/purge/typeorm-tenant-purge-work.repository.ts` (+ integration spec), `apps/backend/src/test/infrastructure/in-memory-tenant-purge-work.repository.ts` (modify — a non-locking `find(key)`; `findForUpdate` would nest lock P-K1 under B-J1)
- `apps/backend/src/contexts/billing/application/ports/tenant-purge-job-repository.port.ts` (modify, JSDoc only — "retention period not decided")
- `infra/terraform/pubsub-catalog.json` (regenerated: `pnpm --filter @ikaro/infra-scripts run pubsub-catalog`; a new consumer on `TenantPurgeContextCompleted`)
- `docs/LOCK_CATALOG.md` (modify — B-J1/B-Q1 "planned" → built, the creation × reactivation/payment race tests and the step-recording race test in § 3.1), `docs/DATA_RETENTION_AND_PRIVACY.md` (modify — jobs and steps kept, retention not decided), `docs/ERROR_CATALOG.md` and `docs/API_CONTRACTS.md` (modify — `BILLING_PURGE_NOT_ALLOWED` carries `params.availableAt`), `docs/DOMAIN_MODEL.md` § `TenantPurgeJob` (modify — the coordinator is built), `docs/DOMAIN_EVENTS.md` (verify-only: § `TenantPurgeContextCompleted` already lists Billing's coordinator; fix "planned" wording only if stale)
- Verify-only (already built, do not recreate): `tenant-purge-job.aggregate.ts`, `billing-tenant-purge-dispatch-validator.ts`, `billing-audit-log.handler.ts`, `Subscription.requestPurge`, `TenantPurgeJobBuilder`, `TenantPurgeJobEntityBuilder`, `TenantPurgeStepEntityBuilder`, `TenantPurgeContextCompletedEventBuilder`, `InMemoryTenantPurgeJobRepository`, `InMemoryOutboxPublisher`, the Billing context entry of `docs/BOUNDED_CONTEXTS.md` (already lists the consumer)

**IAM / permissions:** the new subscription and its `-dlq` topic come from the catalog (no hand-written grants).
**PR sequence:** 1 PR with the app code and the regenerated catalog, created with `gh pr create --label infra-app-mix-ok` (`infra/terraform/README.md` § New-resource PR-sequencing playbook, row "A new Pub/Sub topic … + its app code"); then **apply Foundation, no PR**: dispatch `foundation-deploy.yml` with `apply=true` from `main`, review both plans, approve `staging-foundation` and `production-foundation`.
**Live-verification check (post-merge: nothing exists to check before the Foundation apply):** after the apply, `gcloud pubsub subscriptions get-iam-policy` on the new subscription and its `-dlq` topic shows the expected bindings in both projects; the apply run's logs show `Creation complete` for the new subscription.

**Acceptance criteria — product:**
- [ ] A purge request for an eligible tenant makes the denial total at once (the tenant is already suspended; S03's denial reads the new column and denies it under every policy) and starts the nine-step erasure; a request for Ikaro's own tenant, a non-eligible tenant or a tenant with a job is refused with the documented typed code.
- [ ] The job shows `REQUESTED`, then `IN_PROGRESS`, then `COMPLETED` when all nine steps are recorded; the completion writes a `tenant_purge_completed` diagnostic keyed by tenant and job with per-participant counts and no personal data.
- [ ] The root phase starts only after the eight other steps are recorded, and starts exactly once even when two participants finish at the same moment.
- [ ] DEFERRABLE (stated, not hidden): the "column set iff a job exists" invariant is held by one transaction plus a test and a read-back assertion, not by a database constraint.
- [ ] S13 admits only `OPERATOR_REQUEST`; `SUSPENSION_AGE` and `SELF_SERVICE_DISCARD` are refused for every tenant until S22 and S16b register their rules (stated, not hidden).

**Acceptance criteria — technical:**
- Unit (aggregate, `subscription.aggregate.purge-admission.spec.ts`):
  - [ ] `operator_request_refuses_a_tenant_suspended_23h59_and_accepts_one_suspended_exactly_24h` (the clock injected, never the wall clock); the refusal is `PurgeNotAllowedError` with `availableAt = suspendedAt + 24 h`
  - [ ] `operator_request_refuses_an_active_tenant_and_an_exempt_tenant` (any suspension reason is accepted once 24 h old)
  - [ ] `the_platform_owner_is_refused_with_PurgeProtectedError_before_any_other_rule`; `purge_requested_at_set_refuses_with_PurgeInProgressError_even_for_a_completed_job`
  - [ ] `suspension_age_and_self_service_discard_are_refused_even_for_a_fully_eligible_tenant` (a tenant suspended 200 days, seven-day warning mark set, never paid and paid; a `SELF_DISCARD`-like 25 h suspension) with `PurgeNotAllowedError`; `a_reason_missing_from_the_rule_table_throws_and_never_admits` (the runtime lookup; the table type is exhaustive at compile time)
- Unit (use cases and handler):
  - [ ] `request_tenant_purge`: calls `assertPurgeAdmissible` on the locked instance before `requestPurge`, the owner check runs before the transaction (`IBillingPlatformPort.isPlatformOwner`), a refused request writes nothing and publishes nothing (both placeholder reasons included), a successful one writes the job (`REQUESTED`), calls `Subscription.requestPurge` (set-once is S01's test), enqueues `TenantPurgeRequested` with the reason and the correlation id in the same transaction; `RequestTenantPurgeUseCase` reads no rollout switch (there is none: S16b dropped it)
  - [ ] `record_tenant_purge_step`: records from the **stored** durable result (original counts, metadata and completion time), never from the event payload; ignores a step whose work row is missing or incomplete, an event whose payload differs from the stored result, an unknown job (acknowledged, not recorded), another tenant's job, a terminal job, a premature PLATFORM step; first step → `IN_PROGRESS`; a duplicate `(job, participant)` is a no-op; the eighth distinct non-PLATFORM step is the only one that enqueues `TenantPurgeRootRequested`; PLATFORM completes the job; a `FAILED` job stays `FAILED`; a malformed payload on a terminal job still throws (validation runs before the terminal check)
  - [ ] Completion telemetry: `tenant_purge_completed` (`tenant_id`, `purge_job_id`, `reason`, per-participant counts, no personal data) is logged after commit at most once per handled completion; a redelivered completion logs nothing; zero lines after a crash between commit and log is accepted (the job row is the durable record)
  - [ ] Handler: calls exactly one use case, rethrows, passes `event.correlationId`, subscribes with the literal `{ skipWhenSuspended: false }`, listed in `event-handler-suspension-declarations.spec.ts`
- Integration:
  - [ ] **Race (B-R1, B-Q1):** two simultaneous requests for one tenant produce one job (the second is `PurgeInProgressError`); a reactivation racing a request leaves either "reactivated, no job" or "job, reactivation refused"; **a payment confirmation (the real `ApplyChargeFactService`) racing a request** leaves either "paid and reactivated, no job" or "job, payment recorded and the subscription untouched" (each mutation-checked: read without `findByTenantIdForUpdate`)
  - [ ] **Race (B-J1):** two participants recording their steps at the same time on a job with seven steps publish `TenantPurgeRootRequested` once (assert one outbox row; mutation-check: unlocked read)
  - [ ] A failure after the job insert rolls back the column and the job together; a committed request has both (read-back assertion)
  - [ ] A retried step transaction reloads the job under B-J1 and never reuses the instance from the failed attempt (carried from S02)
  - [ ] The real Billing integration app boots and resolves the handler and the work repository (no module cycle with `TenantPurgeKitModule`); `find(key)` reads without a lock and answers `null` for another tenant's key
  - [ ] No bus publish inside `txManager.run()` (`transactional-io` passes)
- Tenant isolation:
  - [ ] A step event carrying tenant B's id for tenant A's job is ignored; a request affects only the given tenant's subscription
- E2E: none — covered by integration; the spanning golden path is S24
- [ ] Negative guarantee: `purge_requested_at` is never cleared by any path (aggregate spec, S01), and a `COMPLETED` job never moves back (state-machine spec)
- [ ] Known open item carried (retention of `tenant_purge_jobs` / `tenant_purge_steps` as erasure evidence — owner decision): the rows are kept after `COMPLETED` indefinitely, no job deletes them, and the story states "retention period not decided" in the JSDoc of the repository port and in `docs/DATA_RETENTION_AND_PRIVACY.md`; not guessed
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-16):**
- **Pattern:** command use cases + an aggregate-owned admission rule + a thin event handler; the job aggregate is the process-manager state. Force: four callers with different predicates over one admission transaction, and nine concurrent completions that must trigger the next phase exactly once. The rule is `Subscription.assertPurgeAdmissible(reason, now, isPlatformOwner)` (precedent `clearExempt(now, actor, isPlatformOwner)`), delegating the per-reason table to `domain/purge-admission.ts` so the 1349-line aggregate barely grows.
- **Decisions:** 1. `SUSPENSION_AGE` and `SELF_SERVICE_DISCARD` ship as registered fail-closed placeholders; S22 registers the real rule: age plus a seven-day warning mark at least seven full days old (`docs/USE_CASES.md` UC-132 step 1; simplified 2026-12-19, the episode-aware notice evidence is dropped) and S16b the `SELF_DISCARD` rule (the reason and its CHECK exist only from S16b) (decided by: user, reviewer-accepted). 2. `tenant_purge_completed` is a best-effort log after commit, documented as diagnostic; the COMPLETED job and its steps are the durable record (decided by: user). 3. The admission rule lives on the aggregate (decided by: user's question, agreed: it owns every fact the rule reads, and the owner flag is resolved by the caller as `clearExempt` does). 4. The step is recorded from the participant's durable work row through a new non-locking `find` (`findForUpdate` would take P-K1 under B-J1, a new lock order) (evidence: story text line 645, `tenant-purge-work.transitions.ts` finalize + completion in one transaction; reviewer-accepted). 5. The owner check runs before the transaction through `IBillingPlatformPort.isPlatformOwner` (evidence: `set-tenant-exempt.use-case.ts:71`). 6. No audit row in S13 and no `repurge` policy: S17 owns both (`txManager.run()` opens a new transaction and never joins one, so the audit must be an argument of this use case, as S17 says). 7. The handler never sets `skipWhenPurging` (it would drop every completion; `gated-event-bus.ts:58`). 8. A malformed event is rethrown (nack); an unknown job is acknowledged. 9. The new consumer on `TenantPurgeContextCompleted` needs the catalog regeneration, `infra-app-mix-ok` and a post-merge Foundation apply (reviewer-added; not in the original story).
- **Design review:** `Subscription.assertPurgeAdmissible` → rules in `purge-admission.ts` (exhaustive `Record<PurgeReason, rule>`, runtime lookup throws) · second adapter n/a (pure) · likely next changes: S17 adds the audit argument and the `repurge` policy (use case + `purge-admission.ts`), S16b/S22 replace one placeholder each (`purge-admission.ts` + spec). `RecordTenantPurgeStepUseCase` → `TENANT_PURGE_JOB_REPOSITORY` (B-J1), `TENANT_PURGE_WORK_REPOSITORY.find` (+ in-memory twin), `OUTBOX_PUBLISHER`, `CLOCK`, `TRANSACTION_MANAGER`; a tenth participant changes `PURGE_PARTICIPANTS` and the literal `8` in `TenantPurgeJob.recordStep` (should read `NON_ROOT_PURGE_PARTICIPANTS.length`; verify, S02 code). Load: 9 deliveries per job, one B-J1 transaction and one plain read each; not a hot path.
- **Out of scope / Non-goals:** audit rows (S17); failure recording, the stall display and retry (S15); restore evidence (S13b, dropped); HTTP routes (S17/S18); the `SELF_DISCARD` reason and its rule (S16b); warning sending, the mark and the real `SUSPENSION_AGE` rule (S22); the final check of the data map against a migrated schema (carried to S24, because it needs every participant's own completeness guard).
- **Independent review:** Codex, 2 rounds. Round 1: `BLOCKED_NEEDS_DECISION` (1 critical accepted — a timestamp-only notice rule is unsafe; 4 important accepted except the `DOMAIN_EVENTS.md` consumer edit, rejected with evidence: § `TenantPurgeContextCompleted` already lists Billing's coordinator; 1 minor accepted). Round 2 (delta after the user's answers): `CHANGES_REQUESTED`, all findings accepted and applied here (fail-closed contract, aggregate file list and spec, exhaustive table with a throwing runtime lookup, telemetry wording).
- **Not verified:** the exact catalog-regeneration command and Foundation dispatch inputs (taken from the playbook text); whether `InMemorySubscriptionRepository.findByTenantIdForUpdate` fits the use-case specs; that the Billing integration app resolves the work repository without a cycle (covered by a named test); that the Billing context entry of `docs/BOUNDED_CONTEXTS.md` is current (it already lists `TenantPurgeContextCompleted`).

---

### M27-S13b — Independent restore evidence before destructive work ❌ Dropped

**Dropped 2026-12-19 by the owner, at story-discovery, before any code.** The story built a private evidence bucket outside the database (immutable intent, authorization, completion and abandoned objects), a gate in the dispatch validator, a restore-source column and the Terraform and IAM to protect them, so that an operator could prove after a database restore that a purge had been authorized. The owner's judgment: restoring a database and losing purged tenants is rare, harmless when it happens (the data is simply back, and nothing reaches the tenant's customers) and fixed by hand, so the machinery is not worth it. **What replaces it:** after a restore the operator runs the ordinary delete (UC-147) again for each tenant that had been purged: the restored tenant is suspended, waits the 24 hours, and the operator types the slug and a reason. The `tenant_purge_completed` ledger line S13 already writes (Cloud Logging survives a database restore) tells the operator which tenants those are. UC-150 (re-purge with verified evidence) is dropped with it. Where its pieces went:
- the independent authorization gate before destructive work, the intent, completion and abandoned objects, the 503 on missing evidence, the bucket, its IAM and env var → not built;
- the restore-source column and unique index, and the replay-safe admission → not built (a second request for a tenant whose `purge_requested_at` is set is refused as today);
- "reconcile missing external completion markers" → removed from S15; "absent restoration evidence" alert → removed from S23;
- the `repurge` use case, internal route and CLI verb → removed from S17 and S18; the restore drill → removed from S24 and S25.
The code comments that still said "S13b adds the independent evidence" were corrected on 2026-12-19 (commit `8913444ef`).

---

### M27-S15 — Failure recording, stall display and manual retry (UC-149) ✅ Done

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-149; `docs/API_CONTRACTS.md` § Billing — Owner Operator API (`purge/retry`); `docs/discovery/tenant-purge/tenant-purge.md` decisions 16, 17, 24 and CAND-07; `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers, § Transactions; `docs/LOCK_CATALOG.md` B-J1; `docs/OBSERVABILITY_STRATEGY.md` § Where a change belongs
**Dependencies:** M27-S02, M27-S04, M27-S13
**Pattern:** the participant handler base classifies a thrown error; a permanent error is recorded on the job under B-J1 through a port Billing implements (the shape of `ITenantPurgeDispatchValidator`, opposite direction); a transient error is rethrown and Pub/Sub's own redelivery retries it. No timer, no monitor, no scheduler.

**Decision (owner, 2026-12-19): no automatic repair, no progress monitor.** The 15-minute repair, the second 15-minute wait before `FAILED`, the leases-and-planned-waits scan, the `repair_requested_at` / `next_check_at` columns, the due index and the five-minute recovery cron are all dropped. Retry is automatic only where Pub/Sub already provides it, for transient errors. Everything else waits for the operator, who retries by hand.

**Description:**
1. **Failure recording.** `TenantPurgeParticipantHandler` (S04) catches the error its use case throws and asks a pure classifier (`classifyPurgeError`) for `TRANSIENT` or `PERMANENT`. `PERMANENT` is an explicit list only: PostgreSQL error classes 22 (data exception), 23 (integrity: foreign key, check, unique, not null) and 42 (syntax or undefined object), and `PurgeJobInvariantError`. Everything else is `TRANSIENT`, including `TransactionContentionError`, deadlock and serialization failures, lock-not-available, query timeout, connection loss, GCS and provider errors, and any unrecognised error: it is rethrown with the `[PARTICIPANT]` prefix and Pub/Sub redelivers it with backoff (an unrecognised error is never turned into a `FAILED` job). For `PERMANENT` the handler calls `ITenantPurgeFailureRecorder.record({ tenantId, jobId, participant, code, constraint? })` and, when that succeeds, acknowledges the message instead of rethrowing; if the recorder itself throws, the original error is rethrown so nothing is lost. `code` is one of `DATA_ERROR`, `FK_VIOLATION`, `CHECK_VIOLATION`, `UNIQUE_VIOLATION`, `NOT_NULL_VIOLATION`, `SCHEMA_ERROR`, `INVARIANT`; `constraint` is the PostgreSQL constraint name when the error carries one (a schema identifier, no tenant data).
2. **The Billing side.** `BillingTenantPurgeFailureRecorder` (infrastructure, beside the dispatch validator) calls `RecordTenantPurgeFailureUseCase`: under B-J1 it re-reads the job and, only when it is `REQUESTED` or `IN_PROGRESS`, calls the existing `TenantPurgeJob.markFailed(lastError)` with `[PARTICIPANT] CODE constraint` (at most 200 characters). A terminal job, an unknown job and another tenant's job change nothing. After commit it logs `billing_purge_job_failed` (`error`: `tenant_id`, `purge_job_id`, `participant`, `code`, `constraint`; no message text, no payload). The full exception goes to the structured error log and the trace of the participant's own invocation, keyed by `tenant_id` and `purge_job_id`, never into the job row, an event or the audit.
3. **Stall display.** There is no stored flag and no new column. `lastProgressAt` is the greatest of the job's `updated_at` (moved by the request, every recorded step and every retry) and the `updated_at` of the job's `shared.tenant_purge_work` rows (moved by every committed batch), read through a new `ITenantPurgeWorkRepository.latestUpdatedAt(tenantId, jobId)`. A job is **stalled** when it is `REQUESTED` or `IN_PROGRESS` and `now - lastProgressAt` exceeds `PURGE_STALL_MINUTES` (60, a constant in one file). The operator list (S18) exposes `stalled` and the grid (S19) shows "Sem progresso". Because progress is the last committed batch, a very large participant that keeps committing batches is never flagged.
4. **Retry (UC-149).** Allowed for a `FAILED` job or a stalled one; anything else is `409 BILLING_CONCURRENT_MODIFICATION`. Under B-J1 it re-reads the job and checks the same predicate, then: for `FAILED`, the existing `retry()` (`FAILED → IN_PROGRESS`, clearing `last_error`); for a stalled `REQUESTED`/`IN_PROGRESS` job, a plain `jobs.save(job)` (the repository stamps `updated_at` with the injected clock, so the stall clears); inserts the `RETRY_PURGE` audit row with `{}` payload even for the CLI (never persist, emit or log free text); and atomically enqueues `TenantPurgeRequested` when fewer than eight steps are recorded or `TenantPurgeRootRequested` when eight are. Participants skip completed work through their stored results and resume the rest from the checkpoint. A late completion for a `FAILED` job is ignored until the retry.
5. **Cleanup of the S04 monitor hook.** `shared.tenant_purge_work.next_due_at` and its two standalone partial indexes (`(next_due_at) WHERE completed_at IS NULL` and `(lease_expires_at) WHERE lease_expires_at IS NOT NULL`) existed only for the monitor this story drops, so the kit stops writing `next_due_at` and one migration drops the column and both indexes (the pre-production exception of `docs/DEFINITION_OF_DONE.md`: no live rows). The lease columns and the lease itself stay.

Transient errors that persist until Pub/Sub gives up end in the consumer's DLQ with the job still `IN_PROGRESS`; S23 alerts on that and the stall display and manual retry cover it.

**Backend use case steps:**
**UC-149 — record failure:** as above, under B-J1, ignoring terminal and stale observations.
**UC-149 — retry:** as above.
**Backend HTTP surface:** also add `POST /internal/tenants/:tenantId/billing/purge/retry { operator, reason }` behind `PlatformAdminGuard` for CLI parity. Dashboard route extends `apps/backend/src/contexts/billing/infrastructure/controllers/billing-owner-operator.controller.ts` — `POST /billing/operator/accounts/:tenantId/purge/retry` → `202` (`@UseGuards(ManagerRoleGuard, PlatformOwnerGuard)`, `@SuspensionAccess('ANY_AUTHENTICATED')`, like the existing operator routes).
**BFF endpoint spec:** the BFF route is S18's.
**New migrations** (`1748500000060-AddRetryPurgeAuditAction`, `1748500000061-DropPurgeWorkNextDueAt`): (1) add `RETRY_PURGE` to the `operator_audit.action` CHECK using the expand/validate sequence (S03e has already removed `DEACTIVATE_TENANT`, so the CHECK lists `GRACE`, `SUSPEND`, `UNSUSPEND`, `SET_EXEMPT`, `DELETE_TENANT`, `RETRY_PURGE`); (2) drop `shared.tenant_purge_work.next_due_at` and its two partial indexes. Register both in `integration-global-setup.ts`; update `docs/DATABASE_SCHEMA.md`. No progress column is added.

**Files to create/modify:** (locked at discovery, 2026-12-20; `create` / `modify` / `verify-only`)
- Classifier and handler: `apps/backend/src/shared/purge/tenant-purge-error-classifier.ts` (+ spec) (create); `apps/backend/src/shared/purge/tenant-purge-participant.handler.ts` (+ spec) (modify — recorder as the base's second constructor parameter, the permanent branch)
- Failure port: `apps/backend/src/shared/ports/tenant-purge-failure-recorder.port.ts` (create: `TENANT_PURGE_FAILURE_RECORDER`, `ITenantPurgeFailureRecorder`, the `PurgeFailureCode` union beside the work types); `apps/backend/src/test/infrastructure/in-memory-tenant-purge-failure-recorder.ts` (create — second adapter, sibling of `in-memory-tenant-purge-dispatch-validator.ts`)
- Work table (`next_due_at` removed, `latestUpdatedAt` added): `apps/backend/src/shared/ports/tenant-purge-work-repository.port.ts`, `apps/backend/src/shared/infrastructure/purge/{tenant-purge-work.entity,typeorm-tenant-purge-work.repository}.ts` (+ specs), `apps/backend/src/shared/purge/{tenant-purge-work.types,tenant-purge-work.transitions,tenant-purge-work.session}.ts` (+ specs; the "progress monitor through `next_due_at`" comment goes), `apps/backend/src/test/infrastructure/in-memory-tenant-purge-work.repository.ts`, `apps/backend/src/test/builders/shared/tenant-purge-work-{record,entity}.builder.ts` (modify)
- Job aggregate and repository: `apps/backend/src/contexts/billing/domain/{tenant-purge-job.aggregate,tenant-purge-job.types}.ts` (+ spec) (modify — read-only `updatedAt`, `markPersisted(savedAt)`, `isStalled(now, latestWorkUpdatedAt)`, `PURGE_STALL_MINUTES`); `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-tenant-purge-job.repository.ts` and `typeorm-tenant-purge-job.mapper.ts` (+ specs) (modify — `CLOCK` injected, every save stamped with `clock.now()`, the stale "monitor" comment at lines 37-38 goes); `apps/backend/src/test/repositories/billing/in-memory-tenant-purge-job.repository.ts` (+ spec), `apps/backend/src/test/builders/billing/tenant-purge-job.builder.ts` (modify)
- Audit: `apps/backend/src/contexts/billing/domain/operator-audit.ts` (+ spec) (modify — `RETRY_PURGE`, an action that carries no reason, `payload()` is `{}` for it)
- Billing use cases and adapter: `apps/backend/src/contexts/billing/application/use-cases/{record-tenant-purge-failure,retry-tenant-purge}.use-case.ts` (+ specs, integration specs) (create); `apps/backend/src/contexts/billing/infrastructure/purge/billing-tenant-purge-failure-recorder.ts` (+ spec) (create); `apps/backend/src/contexts/billing/billing-operator-persistence.module-providers.ts` (modify — both use cases, `TENANT_PURGE_FAILURE_RECORDER` with `useClass`, token added to `moduleExports`)
- Migrations: `apps/backend/src/contexts/billing/infrastructure/migrations/1748500000060-AddRetryPurgeAuditAction.ts` (create — shape of `…058`: DROP + `ADD … NOT VALID` + `VALIDATE`), `apps/backend/src/shared/infrastructure/migrations/1748500000061-DropPurgeWorkNextDueAt.ts` (create), `apps/backend/src/test/integration-global-setup.ts`, `docs/DATABASE_SCHEMA.md` (modify)
- HTTP: `apps/backend/src/contexts/billing/infrastructure/controllers/billing-owner-operator.controller.ts`, `internal-billing-operator.controller.ts` (+ specs, integration specs) (modify); `apps/backend/http/billing/owner-operator.http`, `operator.http` (modify)
- Test harness: `apps/backend/src/test/utils/tenant-purge-work-world.ts` (modify — a test participant for the real foreign-key scenario)
- Docs (as built, same PR): `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers (a purge-specific exception to "handle() rethrows": the participant handler base classifies and acknowledges a permanent error), `docs/LOCK_CATALOG.md` (B-J1 lines 143, 193, 293, 339: failure recording and retry built), `docs/OBSERVABILITY_STRATEGY.md` line 100 (`billing_purge_job_failed` built), `docs/API_CONTRACTS.md` lines 1692 and 1915 and `docs/USE_CASES.md` UC-149 (drop "planned"), `docs/DOMAIN_MODEL.md` (TenantPurgeJob: `updatedAt`, stall), `docs/AGENT_PATTERNS.md` pattern 28 (the handler's second constructor parameter), `docs/RUNBOOKS.md` § Purge (add: a retry that does nothing within two minutes of a failure, or work stranded by a killed instance, is recovered by the stall display and the same retry)
- verify-only: `apps/backend/src/shared/purge/tenant-purge-work.service.ts` (BUSY stays acknowledged; no change), `apps/backend/src/contexts/billing/billing.module.ts` (consumes the persistence helper), `apps/backend/src/shared/infrastructure/purge/tenant-purge-kit.module.ts`, `packages/types`, `packages/i18n`, BFF and web (S18/S19)

**Acceptance criteria — product:**
- [ ] A permanent error is recorded on the job at once as `FAILED` with the participant and a short code (the grid that shows it is S18/S19); "Tentar novamente" (the retry use case and both routes) resumes it without redoing completed steps.
- [ ] A purge with no committed progress for an hour is stalled (the predicate and the read are S15's; the "Sem progresso" column is S18/S19), and the same retry is accepted for it. A large participant that keeps committing batches is never stalled.
- [ ] A retry resumes the correct phase (the root phase when the eight other steps are done).
- [ ] A transient error is never turned into `FAILED` by this story: it is retried by redelivery.
- [ ] A dead-lettered message of any other event never changes a purge job.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `tenant-purge-error-classifier.spec.ts`: `23503`/`23001` → `FK_VIOLATION`, `23514` → `CHECK_VIOLATION`, `23505`/`23P01` → `UNIQUE_VIOLATION`, `23502` → `NOT_NULL_VIOLATION`, other class 23 and class 22 → `DATA_ERROR`, class 42 → `SCHEMA_ERROR`, each PERMANENT with the driver's `constraint`; `TenantPurgeInvalidWorkValueError` and `TenantPurgeInvalidBatchResultError` → PERMANENT `INVARIANT`; `TransactionContentionError`, `40P01`, `40001`, `55P03`, `57014`, a connection error, a GCS error, `TenantPurgeUnresolvedOutcomesError`, `TenantPurgeEraserExhaustedError` and an unrecognised error → TRANSIENT; the driver error is found through `cause`
  - [ ] `tenant-purge-participant.handler.spec.ts`: a permanent error calls the recorder once and acknowledges (after logging the full exception with tenant and job ids); a transient error is rethrown with the `[PARTICIPANT]` prefix and the recorder is not called; a recorder failure rethrows the original error
  - [ ] No exception text, payload or personal data reaches `last_error`, the `billing_purge_job_failed` field set or the audit (an error whose message holds an e-mail address leaves no trace in any of them): `tenant-purge-error-classifier.spec.ts` and `record-tenant-purge-failure.use-case.spec.ts`
  - [ ] `record-tenant-purge-failure.use-case.spec.ts`: `REQUESTED`/`IN_PROGRESS` → `FAILED` with `[PARTICIPANT] CODE constraint` of at most 200 characters; `COMPLETED`, an already `FAILED` job, an unknown job and another tenant's job change nothing and do not throw (negative guarantee: a `COMPLETED` job is never moved to `FAILED`); `billing_purge_job_failed` is logged once after commit, never when nothing changed
  - [ ] `retry-tenant-purge.use-case.spec.ts`: refuses `COMPLETED`, a non-stalled in-flight job and a tenant with no job (`BILLING_CONCURRENT_MODIFICATION`); `FAILED` → `IN_PROGRESS` with `last_error` cleared; fewer than eight steps → `TenantPurgeRequested`, eight → `TenantPurgeRootRequested`; the audit payload is `{}`; a CLI `reason` with identifying text is not persisted, emitted or logged; the latest of several jobs by `(requested_at, id)` is the one retried (UC-149 A3)
  - [ ] `tenant-purge-job.aggregate.spec.ts`: stalled at 60 minutes and 0.001 s, not at 59:59 or exactly 60:00; the newest of the job's and the work rows' `updated_at` wins; no work rows; a `REQUESTED`/`IN_PROGRESS` job only
  - [ ] `operator-audit.spec.ts`: `RETRY_PURGE` records with no reason and `payload()` is `{}`; every other action still rejects an empty reason
- Integration:
  - [ ] **Race (B-J1):** two simultaneous retries of one `FAILED` job, and of one stalled job, republish once; the second is `409 BILLING_CONCURRENT_MODIFICATION` (`retry-tenant-purge.use-case.lock.integration.spec.ts`, own tenant, mutation-checked: `findByIdForUpdate` → `findById` fails it); with the app's `AdvanceableClock` ahead of and behind wall time
  - [ ] A `FAILED` job whose root phase failed retries into `TenantPurgeRootRequested`, not `TenantPurgeRequested`
  - [ ] A real foreign-key violation inside a participant batch (the work world's test participant) marks the job `FAILED` once, rolls back that batch and leaves the other participants' completed steps; a retry then completes it after the cause is fixed. Permanent errors at admission and finalize are recorded too; a failing lease release still records the failure
  - [ ] Rollback removes both the retry and the outbox intent. After commit a transport failure preserves that intent.
  - [ ] An older in-flight invocation that fails permanently after a retry restarted the job marks it `FAILED` again (intentional, pinned); a failure for a `COMPLETED` job changes nothing
  - [ ] A completion for a `FAILED` job is ignored until the retry, then recorded from the stored result (`record-tenant-purge-step.use-case.integration.spec.ts`)
  - [ ] The job repository stamps `updated_at` from the injected clock; `latestUpdatedAt` is the maximum across participants, `null` with none, `null` for another tenant's job
  - [ ] The migrations drop `next_due_at` and both indexes and add `RETRY_PURGE` to the CHECK; the kit still passes its crash-resume, lease and continuation tests
- Tenant isolation:
  - [ ] A failure recorded for tenant A never touches tenant B's job. Both retry routes act on the tenant in the path only.
  - [ ] The owner route returns `404` to a non-owner manager (`PlatformOwnerGuard`) and `403` to `STAFF`/`CUSTOMER`; the internal route rejects a missing or invalid key; success is `202` on both (controller specs and integration specs)
- E2E: none — no UI; covered by integration
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-20):**
- **Pattern:** ports and adapters for the failure recorder (`ITenantPurgeFailureRecorder` in `shared/ports`, implemented by Billing, the opposite direction of `ITenantPurgeDispatchValidator`) plus one pure classifier — force: the kit lives in `shared/` and cannot read or write Billing's job, and the classification must be testable without a database. No other named pattern.
- **Decisions:** 1. Classify and record in the handler base, as the story says (the base gains the recorder as a second constructor parameter; no concrete handler exists yet) → decided by: the story, kept after the reviewer showed the `settle()` alternative misses admission, claim and continuation errors. 2. Permanent errors: PostgreSQL classes 22, 23, 42 plus `TenantPurgeInvalidWorkValueError` and `TenantPurgeInvalidBatchResultError` as `INVARIANT`; `PurgeJobInvariantError` is dropped from the list (a Billing domain error `shared/` cannot import, thrown only by the coordinator); `TenantPurgeUnresolvedOutcomesError` and `TenantPurgeEraserExhaustedError` stay transient → user. 3. Timestamp: the aggregate gets a read-only `updatedAt`, the job repository takes `CLOCK` and stamps every save with it, `markPersisted(savedAt)` carries it back; `restartProgress(now)` is dropped, a stalled-job retry is a plain `jobs.save(job)` → user (and evidence: the aggregate holds no `updated_at`, the repository stamped `new Date()`, the work rows use `IClock`). 4. A delivery that finds a live lease stays acknowledged (S04 unchanged, lease 120 s): Pub/Sub retry timing and dead-letter counts are best effort, so making BUSY retryable cannot guarantee a post-expiry delivery, and a guarantee needs the monitor the owner dropped on 2026-12-19. Recovery is the stall display plus the same retry; the runbook says so → user, on the reviewer's evidence. Residual risk accepted: a killed instance or a failed lease release can strand a participant's work until the job shows as stalled (60 minutes) and the operator retries; S23 alerts on lack of progress. 5. No attempt counter: a permanent error is a fact about the participant's data, so a stale in-flight failure after a retry marks the job `FAILED` again and the operator retries again → author, reviewer agrees (pinned by a named test). 6. A tenant with no job on retry is `409` ("anything else", the story) → evidence. 7. Maximum delivery attempts are 5 (`max_delivery_attempts` in `infra/terraform/modules/pubsub/main.tf`); `updated_at` moves on every job save; the Billing use case may read the work port from `shared/ports` (`record-tenant-purge-step.use-case.ts` already does) → evidence. 8. The `next_due_at` drop is safe: no non-test code calls `TenantPurgeWorkService` or `RequestTenantPurgeUseCase`, and no concrete participant handler exists, so no job and no work row can exist in any environment; it is a new migration, never an edit of `…054` → evidence (deployed table contents not inspected). 9. `RETRY_PURGE` is the first action with an empty payload: `OperatorAudit.record` accepts no reason for it and `payload()` is `{}`; the reader already tolerates it (`typeorm-operator-audit.mapper.ts`) → evidence.
- **Design review:** `ITenantPurgeFailureRecorder` → `BillingTenantPurgeFailureRecorder` · second adapter the in-memory recorder in `test/infrastructure` · provided by `billing-operator-persistence.module-providers.ts` (`useClass`, exported). Likely next changes: a new permanent SQL class → one file (the classifier + spec); a tenth participant → classifier and recorder untouched. Not a hot path: one B-J1 transaction per failed delivery or retry, no I/O inside.
- **Out of scope / Non-goals:** the BFF route, the `purgeJob`/`stalled` list fields and the grid text (S18, S19); the CLI `retry` verb (S18); the DLQ and `FAILED`-job alerts (S23); an automatic wake-up or monitor; an attempt counter; changing S04's BUSY handling or the lease TTL.
- **Independent review:** Codex, 2 rounds, final VERDICT: BLOCKED_NEEDS_DECISION on the BUSY guarantee, resolved by user decision 4 (the reviewer's recommended option); reviewer-accepted: clock mismatch fixed in the repository, both use cases registered in the persistence helper, work-world and repository files added, stale monitor comment swept, the handler-rule exception added to the docs list, the stage, release-failure, interleaving and CLI free-text test rows; reviewer's "service `settle()` placement is not equivalent" accepted (withdrew that proposal).
- **Not verified:** the exact driver error shape and SQLSTATE per case on TypeORM v1 (check first, with the real-FK scenario); actual rows in deployed databases; live Pub/Sub redelivery timing (not relied on); the local pull-mode adapter's log level for a thrown purge error (`gcp-pubsub-event-bus.adapter.ts`, unchanged here).

---

## Wave 3 — Erasure participants and root

### M27-S05 — STORAGE participant: `IStorageService.deletePrefix` and the Platform-owned storage erasure (UC-132) ✅ Done

  - Foundation applied 2026-12-23 (`foundation-deploy.yml` run 51386051069): the `purge-tenant-storage` subscriber and `-dlq` publisher bindings were created in `ikaro-staging` and `ikaro-prod`. Real-GCS behaviour is M27-S25's check.

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (STORAGE row, residual list), `docs/discovery/tenant-purge/tenant-purge.md` CAND-06 and decisions 5 and 24 (late events), `docs/USE_CASES.md` UC-132 step 3, `docs/DOMAIN_EVENTS.md` § Billing Context Events (`TenantPurgeRequested`, `TenantPurgeContextCompleted`), `docs/API_CONTRACTS.md` § Stored objects in responses and requests, `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers, `docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit (large listings), `docs/BOUNDED_CONTEXTS.md` § Rule 2 — Communication via Events or BFF Only
**Dependencies:** M27-S02 (the shared `TenantPurgeRequested` / `TenantPurgeContextCompleted` event classes), M27-S04 (`BatchEraser`, `TenantPurgeParticipantHandler`, `TenantPurgeCompletionPublisher`), M27-S15
**Pattern:** Port + Adapter for the new storage capability (a new method on the existing `IStorageService` port, a GCS adapter and an in-memory twin), plus the S04 participant kit for the handler. No named GoF pattern beyond that.

**Description:**
STORAGE is one of the nine participants (`tenant_purge_steps.participant = 'STORAGE'`). It erases every stored object that belongs to the tenant. `IStorageService` (`apps/backend/src/shared/ports/storage.service.port.ts`) has only a single-object `delete`; there is no list and no prefix delete, so this story adds one port method, `deletePrefix(prefix: string, bucket: 'private' | 'public', maxObjects: number): Promise<number>`, which lists the objects under the prefix and deletes at most `maxObjects` of them, returning how many it deleted (0 means nothing is left). It is bounded so the use case can check the kit's time budget and renew its lease between calls (`PURGE_TIME_BUDGET_MS` 40 s, lease 120 s). A missing prefix deletes 0 (idempotent). The method refuses an empty prefix or one that does not end in `/` (a typed `InvalidStoragePrefixError`), so a bug can never turn into "delete the bucket".

**What is erased (verified in code and Terraform, 2026-12-14).** (1) `tenants/<tenantId>/` in the **private** bucket (`GCS_BUCKET_NAME`; confirmed writers: `tenants/<id>/bookings/<bookingId>/…` by Booking's photo and attachment promotion, `tenants/<id>/hotsite/…` by Booking's service-image promotion); (2) `tenants/<tenantId>/` in the **public** bucket (`GCS_PUBLIC_BUCKET_NAME`; hotsite images, `getPublicUrl`); (3) the bucket-root `tmp/<tenantId>/` prefix in the **private** bucket (every upload lands there first, `GenerateAttachmentSignedUrlUseCase` and `GenerateHotsiteImageSignedUrlUseCase`; the bucket's lifecycle rule deletes `tmp/` after 2 days, so this only shortens the window; `copy()` always reads `tmp/` from the private bucket, so no `tmp/` prefix exists in the public one). The data map's earlier prefixes `access` and `billing` have no writer in the code and need no special case: the whole `tenants/<id>/` prefix covers them if one ever appears. The Terraform buckets have **no retention policy and no bucket lock** (only lifecycle rules: `tmp/` deleted at 2 days, `tenants/` moved to Nearline at 60 days and deleted at `booking_photo_retention_days` = 365), so a delete is never blocked; GCS soft-delete keeps deleted objects 7 days (residual, documented in the data map).

**Decided at drafting (2026-12-14): the owning context of the STORAGE handler is Platform.** `TenantPurgeStorageHandler` and `PurgeTenantStorageUseCase` live in `contexts/platform/`. Why: `tenants/<id>/` is a tenant-level concern, not one context's data (Booking writes `bookings/` and `hotsite/`, Platform writes `hotsite/`); Platform owns the `Tenant` aggregate and **already** manipulates the `tenants/<tenantId>/` prefix (`hotsite-image-promotion.service.ts`, `permanentPrefix: tenants/${tenantId}/`) and already imports `StorageModule`; Billing must not reach into another context's data (data-map rule 3) and Booking would own only part of the prefix. Platform's own **PLATFORM** participant is a different step (phase 2, the root) and does not conflict: its two handlers are distinct classes on distinct events. This resolves the discovery's open item 10 for STORAGE; the PROVIDER half of that item is resolved in M27-S11.

**Handler behaviour.** The use case runs through `TenantPurgeWorkService.execute({ participant: 'STORAGE', phase: { kind: 'REQUESTED', reason } })` like its sibling `PurgeTenantRootUseCase` (S04 admission, durable replay, lease, time budget, completion publishing: the use case publishes nothing itself). For each of the three prefixes it deletes one bounded batch through the port **outside any transaction**, then records the batch with `session.eraseTable(key, …)` whose callback does **no I/O** and only returns the count just deleted (then 0), so the count and the checkpoint commit atomically (the same no-I/O closure shape S14 uses for the slug). It repeats until a batch deletes 0, then verifies all three once more. No upload revocation or tracking is needed: the tenant has been denied for at least 24 hours, a signed upload URL lives 15 minutes and a promotion copy runs for seconds (§ Re-plan 2026-12-15). A verification listing that finds an object deletes it and repeats, up to a pass cap: a safety net for the accepted residual risk of a write landing in the milliseconds before the denial is seen, not a drain loop.

**Counts are a lower bound after a crash (decided 2026-12-23, user, at S05 discovery).** S04's "External counts" decision left S05 to design its own record. A crash between the GCS delete and the commit of its count loses that batch's count (at most `STORAGE_BATCH_SIZE`, 1000 objects); it never overcounts. An exact count needs the deleted names in the 8 KB checkpoint (batches of about 50) or a new table; both were declined as machinery for a telemetry number. Erasure is proven by the final verification listing, not by the counts.

**Backend use case steps:**
1. `execute()` calls `TenantPurgeWorkService.execute` (admission and replay are the kit's: a completed replay re-emits the stored counts and never calls storage).
2. Build the three (bucket, prefix) pairs from the `tenantId` with `tenantStoragePrefixes(tenantId)` (`contexts/platform/domain/`), never string-concatenated in the use case. The helper rejects a `tenantId` that is not a UUID.
3. Per pair: loop `session.ensureTimeLeft()` → `storage.deletePrefix(prefix, bucket, STORAGE_BATCH_SIZE)` → `session.eraseTable(<count key>, …)` until a batch returns 0. Count keys: `gcs_private_tenants`, `gcs_public_tenants`, `gcs_private_tmp` (numbers only, no PII). The use case enforces its **own outer cap** (`STORAGE_MAX_BATCHES`, = `PURGE_MAX_PASSES`) over this loop and throws `TenantPurgeEraserExhaustedError` past it: `eraseTable`'s inner cap resets on every call and never bounds the outer loop (reviewer-accepted). At the time budget the kit checkpoints `{ pairIndex }` and continues.
4. Verify: one more bounded deletion per pair; a non-zero result counts, deletes and repeats the pass, up to `STORAGE_VERIFY_MAX_PASSES` = 3, then throws (transient: the kit retries with backoff).
5. A storage error propagates; the kit's handler wraps it `[STORAGE]` and nacks. `InvalidStoragePrefixError` is a bug-only error and stays transient (`classifyPurgeError` lists permanent errors explicitly).

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none (the bucket names are the existing `GCS_BUCKET_NAME` / `GCS_PUBLIC_BUCKET_NAME`).

**Transaction and network I/O placement:** checkpoint and enqueue via S04 transactions. GCS calls always run outside them.

**Files to create/modify:**
- `apps/backend/src/shared/ports/storage.service.port.ts` (modify — `deletePrefix(prefix, bucket, maxObjects)`)
- `apps/backend/src/shared/infrastructure/gcs/gcs-signed-url.adapter.ts` (+ `.spec.ts`, `gcs-signed-url.adapter.integration.spec.ts`) (modify — `deletePrefix` over `bucket.getFiles({ prefix, maxResults })`, deleting each listed file with `ignoreNotFound`)
- `apps/backend/src/test/infrastructure/in-memory-storage.service.ts` (modify — a bucket dimension for the stored paths, `deletePrefix`, `markAsUploaded(path, bucket = 'private')`; its 18 callers stay unchanged)
- `apps/backend/src/shared/domain/invalid-storage-prefix.error.ts` (new — typed domain error, no HTTP mapping; sibling `clock-advance-out-of-range.error.ts`; add an `error-mapper-coverage` exception in `packages/architecture-check/architecture-policy.json` only if the detector asks, as `EmailDeliveryException` did)
- `apps/backend/src/contexts/platform/domain/tenant-storage-prefixes.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/platform/application/use-cases/purge-tenant-storage.use-case.ts` (+ `.spec.ts`) (new — `PurgeTenantStorageUseCaseInput` (`tenantId`, `purgeJobId`, `correlationId`, `reason`) / `PurgeTenantStorageUseCaseResult`, `CONSUMER_NAME = 'purge-tenant-storage'`)
- `apps/backend/src/contexts/platform/infrastructure/events/tenant-purge-storage.handler.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — sibling `tenant-purge-root-requested-platform.handler.ts`)
- `apps/backend/src/contexts/platform/platform-purge.module.ts` (modify — provide the use case and handler, and `imports: [StorageModule]` since `PlatformModule` does not export it; **not** `platform.module.ts`)
- `infra/terraform/pubsub-catalog.json` (modify — regenerated: a new `purge-tenant-storage` consumer on `TenantPurgeRequested`)
- `docs/DOMAIN_EVENTS.md`, `docs/BOUNDED_CONTEXTS.md`, `docs/discovery/tenant-purge/tenant-purge.md` (verify-only — already say STORAGE belongs to Platform; fix only if a count or `deletePrefix` signature is described)
- Verify-only: `apps/backend/src/test/utils/platform-integration-app.ts` (already boots `PlatformPurgeModule` and the kit)

**Delivery (infra):** a new consumer on an existing topic is a new subscription, so the PR carries the regenerated catalog and the label `infra-app-mix-ok` (`gh pr create --label infra-app-mix-ok`). **After the merge, apply Foundation:** dispatch `foundation-deploy.yml` with `apply=true` from `main`, approve the staging and production Foundation Environments, then confirm with `gcloud pubsub subscriptions get-iam-policy` and `describe` that the `purge-tenant-storage` subscription and its `-dlq` topic exist with the expected bindings in both projects (`infra/terraform/README.md` § New-resource PR-sequencing playbook). The check cannot run before the merge. The real-GCS check (paging and `ignoreNotFound` against a real bucket, both signers) is S25's, not this story's.

**Acceptance criteria — product:**
- [ ] After a purge, no object remains under `tenants/<tenantId>/` in either bucket or under `tmp/<tenantId>/` in the private bucket; another tenant's objects are untouched.
- [ ] The step reports the objects it removed per bucket and prefix in the completion `counts` (the `tenant_purge_completed` ledger line). After a crash the figure is a lower bound, never an overcount.
- [ ] Residual copies (GCS soft-delete 7 days, CDN caches of public hotsite images) are the documented ones; this story does not try to remove them.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `purge_tenant_storage_deletes_all_three_pairs_until_empty_and_reports_counts_per_key` (`purge-tenant-storage.use-case.spec.ts`, `InMemoryStorageService`, in-memory work repository)
  - [ ] `purge_tenant_storage_never_calls_storage_with_a_prefix_outside_this_tenant` — negative guarantee: every prefix the in-memory service receives starts with `tenants/<thisTenantId>/` or `tmp/<thisTenantId>/` (same spec)
  - [ ] `purge_tenant_storage_stops_at_the_time_budget_and_continues_from_the_stored_pair` (injected clock, same spec)
  - [ ] `purge_tenant_storage_throws_past_its_own_outer_cap` — an always-non-empty storage fails with `TenantPurgeEraserExhaustedError`, proving the cap bounds the outer loop (same spec)
  - [ ] `purge_tenant_storage_deletes_an_object_found_on_the_verification_pass_and_repeats`, `purge_tenant_storage_throws_after_the_verification_pass_cap` (same spec)
  - [ ] `purge_tenant_storage_lets_a_storage_error_propagate` (same spec)
  - [ ] `tenant_storage_prefixes_returns_exactly_the_three_pairs`; `tenant_storage_prefixes_rejects_a_blank_or_non_uuid_tenant_id` (`tenant-storage-prefixes.spec.ts`)
  - [ ] `delete_prefix_rejects_an_empty_prefix_and_one_without_a_trailing_slash` with `InvalidStoragePrefixError`, in the GCS adapter spec and the in-memory twin; `delete_prefix_honours_max_objects_and_lists_with_the_prefix_and_max_results` (adapter spec, stubbed `Storage`)
  - [ ] Handler spec (`tenant-purge-storage.handler.spec.ts`): subscribes with the literal `{ skipWhenSuspended: false }`, calls exactly one use case, passes `event.correlationId` and `event.data.reason`, the participant is `STORAGE`, the class name is unique across the codebase
- Integration:
  - [ ] `gcs-signed-url.adapter.integration.spec.ts` (GCS emulator): `delete_prefix` pages through more objects than one page in several bounded calls, returns the exact count per call, a second drain returns 0, a missing prefix returns 0, another tenant's object survives; `tenants/<id>` without the slash is refused
  - [ ] `tenant-purge-storage.handler.integration.spec.ts` (real kit via the platform integration app, real adapter against the emulator): seed objects in both buckets and `tmp/`, deliver `TenantPurgeRequested`, assert everything is gone and the stored completion carries the counts per key; a second delivery of the same event re-emits the original counts without touching storage (storage call spy at zero)
- Tenant isolation:
  - [ ] `purge_of_tenant_a_leaves_tenant_b_objects_in_both_buckets_and_tmp` (same integration spec: two tenants, emulator)
- E2E: none — covered by the S24 spanning test
- [ ] `pnpm architecture-check` green with the regenerated catalog (consumer line and `event-handler-suspension-declaration`)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-23):**
- **Pattern:** Port + Adapter for the storage capability (`IStorageService` → `GcsSignedUrlAdapter`, second adapter `InMemoryStorageService`, provided by `StorageModule`) plus the S04 participant kit; plain composition otherwise. Force: the three prefixes live in object storage the port cannot list or bulk-delete today, and the kit forbids network I/O inside its transaction.
- **Decisions:** 1. Counts → a lower bound after a crash, recorded through `eraseTable` with a no-I/O callback after the bounded delete (decided by: user; replaces the plan's implied exact sum and adds a line to S04's "External counts" note). 2. `deletePrefix` is bounded by a `maxObjects` argument so the kit's 40 s budget and lease can be honoured (decided by: evidence, `tenant-purge-kit.constants.ts`; reviewer did not dispute). 3. The use case owns an outer cap over its storage loop because `eraseTable`'s inner cap resets per call (reviewer-accepted, `batch-eraser.ts:26`). 4. Registered in `PlatformPurgeModule`, not `PlatformModule` (evidence: `platform-purge.module.ts` comment; `PlatformModule` does not export `StorageModule`). 5. `tenantStoragePrefixes` rejects a non-UUID `tenantId` (author, a blank id would build `tenants//`). 6. `InvalidStoragePrefixError` stays transient (evidence: `classifyPurgeError` lists permanent errors explicitly). 7. The real-GCS check moves to S25 (it was misplaced under Unit).
- **Design review:** `deletePrefix` → `IStorageService` / `GcsSignedUrlAdapter` · second adapter `InMemoryStorageService` · provided by `StorageModule`. `PurgeTenantStorageUseCase` composes `TenantPurgeWorkService` and `STORAGE_SERVICE`. Likely next changes: a further prefix = one entry in `tenantStoragePrefixes` + one count key; another storage provider = a new adapter, no use-case change. Load: per-tenant job, off the request path, at most `STORAGE_BATCH_SIZE` objects per call and 40 s per delivery.
- **Out of scope / Non-goals:** exact crash-proof counts; GCS soft-delete and CDN residuals; the real-bucket check (S25); the coordinator and the other participants.
- **Independent review:** Codex, 1 round, final VERDICT: BLOCKED_NEEDS_DECISION (1 Critical, 1 Important; the Critical was the count rule, settled by the user; the Important accepted). The review was partial (it states it could not check every claim); the author verified the draft's claims against the code.
- **Not verified:** real GCS behaviour (S25). Checked at implementation: the emulator honours `maxResults` and `prefix` (adapter integration spec, 5 objects drained 2+2+1+0); `error-mapper-coverage` needed no policy entry.

**Implementation deviations (2026-12-23):**
- `deletePrefix` returns `{ listed, deleted }`, not one number: the drain ends when `listed` is 0, and the count records only `deleted` (an object that vanished between the listing and its delete, 404, is listed but not counted), so a count never overstates, as the acceptance criterion requires.
- `STORAGE_BATCH_MARGIN_MS` (10 s): the kit checks the time budget before it records a batch, so a batch that ran past the deadline was deleted but never counted. The use case now calls `session.continueWith(checkpoint)` before a batch when less than the margin remains.
- `apps/backend/src/shared/domain/assert-storage-prefix.ts` (+ spec) added: one guard both `deletePrefix` implementations call. It also refuses a single top-level folder (`tenants/`, `tmp/`), beyond the story's "empty or no trailing slash".
- The handler integration spec is `tenant-purge-storage.handler.gcs.integration.spec.ts` (a real-storage spec must carry `gcs` in its name to run in the `integration-gcs` project).
- **Root-cause fix folded in (S14's handler):** `TenantPurgeRootRequestedPlatformHandler` was wired to the event bus instead of its use case (the base class's `@Inject(EVENT_BUS)` shadows an undecorated first constructor parameter), so the first real root delivery would have thrown `execute is not a function`. Fixed with an explicit `@Inject(PurgeTenantRootUseCase)` and pinned by the new `tenant-purge-root-requested-platform.handler.integration.spec.ts` (mutation-checked: it fails without the fix); the rule is in `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers (Pub/Sub consumers).

---

### M27-S06 — BOOKING participant: erase the Booking context's tenant data in FK order (UC-132) ✅ Done

**Agent:** backend-ts
**Complexity:** L
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (BOOKING row), `docs/discovery/tenant-purge/tenant-purge.md` CAND-03 and decisions 5 and 24, `docs/DATABASE_SCHEMA.md` § Schema: `booking` (every table, the composite `(tenant_id, id)` FKs, the `ON DELETE CASCADE` ones), `docs/LOCK_CATALOG.md` § The order locks are taken in (confirm no booking lock is needed for a denied tenant), `docs/ENGINEERING_RULES_BACKEND.md` § Transactions and § Event Handlers, `docs/AGENT_PATTERNS.md` Pattern #1 (a port for raw SQL), `docs/ENGINEERING_RULES_TESTING.md` § An integration test seeding fixtures under fixed/hardcoded tenant UUIDs
**Dependencies:** M27-S02, M27-S04, M27-S15
**Pattern:** Port + Adapter (`IBookingTenantEraser` with a TypeORM adapter; the use case never touches SQL) around `BatchEraser` (S04); the ordered table list is data, not control flow.

**Description:**
BOOKING is by far the largest participant, and a primary user of the batch loop (many bookings, lines, occupancy rows per busy tenant). It erases every row of the `booking` schema for the tenant, children before parents, in bounded batches (`BatchEraser` (S04)), each batch in its own short transaction under the 2 s lock wait. Every one of the 23 tables has `tenant_id` (24 were ever created; `recurring_booking_schedule_exceptions` was dropped); the FK graph below was read from the migrations, not from the data map.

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

**Two corrections to the data map, made in this story's contract:** (a) `recurring_booking_schedule_exceptions` is **not erased because it no longer exists** (dropped by M23-S24, migration `1748500000021-DropRecurringBookingScheduleExceptions`; only its `down()` recreates it); the revised map excludes it. (b) The data map listed `schedule_openings` and `schedule_closures` last, after `resources`; their nullable `resource_id` FK makes that order fail with an FK violation for any opening or closure bound to a resource, so they go before `resources` (step 11).

**Schema-completeness guard.** The ordered list lives in one constant. An integration test reads `information_schema.columns` for schema `booking` and fails if any table that has a `tenant_id` column is missing from the list (or from an explicit, commented exclusion list that is empty today). A future booking table cannot silently escape the purge. This also answers the discovery's open item 2 for this schema.

**Write ordering.** No booking write is in flight when this step starts (the tenant has been denied for at least 24 hours). Verify that the hold-expiry and recurrence-generation jobs skip a tenant with a purge requested (the access exclusion sets of S03). Bulk removal emits only the completion via S04. No booking cancellation, notification or loyalty event is generated.

**Backend use case steps:**
1. Apply S04 admission and durable replay. Resume unfinished work, replay only a verified final result.
2. `PurgeBookingTenantDataUseCase` iterates the ordered table list through `IBookingTenantEraser.deleteBatch(tenantId, table, limit)`; each call runs inside the one short transaction the S04 kit opens per batch (2 s lock wait; the adapter never calls `txManager.run()` itself, because a nested `run()` opens a second connection outside the kit's transaction) deleting up to `limit` rows by `ctid` of that tenant's rows; the S04 eraser loops until a call returns 0 for the table, then moves to the next.
3. After the last table, one final count query per table (`SELECT count(*) … WHERE tenant_id = $1`, no lock) must return 0 for every table; a non-zero count (a row created between passes) triggers another pass, bounded by a pass cap that fails loudly.
4. Publish `TenantPurgeContextCompleted { participant: 'BOOKING', counts: { <table>: n } }` with `event.correlationId`.
5. Any failure propagates with the `[BOOKING]` prefix.

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** **none** (the occupancy FK-index migration `1748500000064` planned at discovery was dropped at implementation: see decision 2); no i18n keys, env vars or flags. The batch size is a constant owned by the S04 kit (provisional 500 rows; tuned in the S25 staging drill, decided at discovery); no per-participant env var.

**Transaction and network I/O placement:** every batch is one transaction opened by the S04 kit (`TenantPurgeWorkService`) containing the DELETE and the durable batch progress; the eraser adapter joins it; there is no network I/O in this participant. Admission, durable replay and the completion publish are the kit's (`TenantPurgeWorkService.execute` and its finalize), not the use case's: the use case supplies only `work(session)`.

**Files to create/modify:**
- `apps/backend/src/contexts/booking/domain/booking-purge-tables.ts` (new — the 23 table names in FK order, `as const`, type `BookingPurgeTable`; the use case iterates it, so it cannot live in the adapter)
- `apps/backend/src/contexts/booking/application/ports/booking-tenant-eraser.port.ts` (new — `IBookingTenantEraser { deleteBatch(tenantId, table, limit); hasRows(tenantId, table) }`, `BOOKING_TENANT_ERASER`)
- `apps/backend/src/contexts/booking/application/use-cases/purge-booking-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — `PurgeBookingTenantDataUseCaseInput` / `…Result`, `CONSUMER_NAME = 'purge-tenant-booking'`)
- `apps/backend/src/contexts/booking/infrastructure/repositories/typeorm-booking-tenant-eraser.repository.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — maps the closed table union to `"booking"."<table>"` and calls the shared helper; `hasRows` is a `SELECT EXISTS` through `getActiveEntityManager() ?? dataSource.manager`)
- `apps/backend/src/contexts/booking/infrastructure/events/tenant-purge-booking.handler.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — `TenantPurgeBookingHandler`)
- `apps/backend/src/contexts/booking/booking-purge.module.ts` (new — adapter, use case and handler; a module of its own like `PlatformPurgeModule`, because the use case needs the global purge kit and Billing's failure recorder) · `apps/backend/src/app.module.ts` (modify — import it beside `PlatformPurgeModule`). `booking.module.ts` is **not** touched.
- `apps/backend/src/shared/infrastructure/purge/delete-tenant-rows-batch.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — the `ctid`-batched DELETE extracted from Platform: `(schema, table, tenantId, limit)`, throws outside a transaction, rejects an identifier that is not `[a-z][a-z0-9_]*`) · `apps/backend/src/contexts/platform/infrastructure/repositories/delete-tenant-rows-batch.ts` (+ its `.spec.ts`) (modify — keeps its `TenantPurgeTable` union and delegates; its five repository callers are untouched)
- ~~`1748500000064-AddResourceOccupancyAssignmentIndex.ts`, the entity `@Index` and its `integration-global-setup.ts` registration~~ **dropped at implementation** (decision 2): no migration ships. `apps/backend/eslint.config.js` (modify — `typeorm-booking-tenant-eraser.repository.ts` joins `PERSISTENCE_BYPASS_IGNORES`, the reviewed-adapter registry)
- `apps/backend/src/test/repositories/booking/in-memory-booking-tenant-eraser.repository.ts` (new — per tenant and table row counts, an `erasureLog`)
- `apps/backend/src/test/utils/seed-booking-tenant.ts` (new — seeds a full tenant across the 23 tables from the existing entity builders; no such helper exists) · `apps/backend/src/test/utils/booking-integration-app.ts` (modify — a `withPurgeKit` option like `platform-integration-app.ts`: `TenantPurgeWorkEntity`, `TenantPurgeKitModule`, `testTenantPurgeParticipantModule()`, `BookingPurgeModule`)
- `infra/terraform/pubsub-catalog.json` (modify, generated with `pnpm --filter @ikaro/infra-scripts run pubsub-catalog` — consumer `purge-tenant-booking` on `TenantPurgeRequested`; the PR is created with `--label infra-app-mix-ok`)
- `apps/backend/src/shared/purge/tenant-purge-kit.constants.ts` (modify — comment only: "tuned in S06" becomes "tuned in the S25 staging drill")
- `docs/DATABASE_SCHEMA.md` (modify — § Schema: `booking`: a pointer to the purge list) · `docs/LOCK_CATALOG.md` (modify — one hazard line in § 5 and the P-K1 entry: the occupancy retention sweep and a purge batch can deadlock or hit the 2 s lock timeout; either is transient and redelivered)
- Verify-only: `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (BOOKING row is already correct), `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers (already holds the explicit-`@Inject` rule), `packages/architecture-check/architecture-policy.json` (an entry only if a detector asks)

**Acceptance criteria — product:**
- [ ] After a purge no row of the tenant remains in any `booking` table, including the minors' names in `booking_attendees`; another tenant's rows are untouched.
- [ ] The step reports a per-table deleted count (the ledger line sums them).
- [ ] An opening or closure bound to a resource, a booking generated by a recurring schedule, a legged service with pools and a class service all erase without FK errors.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `walks_the_23_tables_in_order_and_loops_each_to_zero` (`purge-booking-tenant-data.use-case.spec.ts`, `InMemoryBookingTenantEraserRepository` through the in-memory kit as `purge-tenant-root.use-case.spec.ts` builds it): per-table counts reach the work row and the completion through the kit
  - [ ] `a_row_appearing_after_its_table_was_emptied_triggers_a_second_verify_pass`; `still_non_empty_after_the_verify_cap_throws_eraser_exhausted` (same spec)
  - [ ] `a_completed_replay_returns_replayed_with_the_original_counts` (same spec)
  - [ ] `a_failure_on_the_5th_table_propagates_and_a_rerun_resumes_with_earlier_tables_at_zero` (same spec)
  - [ ] `with_less_than_the_margin_left_it_continues_and_returns_continued` (same spec, injected clock)
  - [ ] `publishes_nothing_but_the_kits_continuation_and_completion_envelopes` (same spec)
  - [ ] Handler (`tenant-purge-booking.handler.spec.ts`): `subscribes_only_to_TenantPurgeRequested_with_consumer_purge_tenant_booking_and_skipWhenSuspended_false`; `calls_exactly_one_use_case_and_passes_event_correlationId_and_reason`; `accepts_the_parsed_json_envelope_and_refuses_the_root_event`; `rethrows_with_the_BOOKING_prefix`
  - [ ] `delete-tenant-rows-batch.spec.ts` (shared): `throws_outside_a_transaction`; `rejects_an_identifier_that_is_not_lowercase_snake`; the Platform wrapper's existing spec still passes unchanged (`delegates_to_the_shared_helper`)
- Integration (real Postgres):
  - [ ] `purge-booking-tenant-data.use-case.integration.spec.ts`: seed a full tenant with `seedBookingTenant()` (bookings with lines, attendees, status transitions, quote revisions, line resource assignments and occupancy; recurring schedules with assignments and generated bookings; availability alerts with attempts; a future-commitment exception; a legged service with requirement pools; a class service with a class pool and an intake schema; openings and closures bound to a resource; resources of each type), run the purge, assert every one of the 23 tables is empty for the tenant and the counts equal what was seeded
  - [ ] same spec: `batch_size_1_and_larger_than_the_table_both_finish_and_each_batch_is_one_kit_transaction`; `a_second_run_preserves_the_original_result_and_deletes_nothing`
  - [ ] same spec, negative guarantee: `purging_creates_no_business_event_and_never_touches_another_tenants_outbox_rows` (real outbox through `findOutboxRows`)
  - [ ] `typeorm-booking-tenant-eraser.repository.integration.spec.ts`: `every_fk_edge_in_pg_constraint_has_its_child_before_its_parent_in_the_list` (derived from the catalog, no hand-copied pairs); `schema_completeness_every_booking_table_with_a_tenant_id_column_is_in_the_list_or_in_the_commented_empty_exclusion_list`; `gives every foreign key of the booking schema an index it can seek on` (an index of the referencing table that leads with `tenant_id` or an FK column; it passes today and fails for a future table with none)
  - [ ] `delete-tenant-rows-batch.integration.spec.ts` (shared): deletes at most `limit` of one tenant's rows and returns the count
  - [ ] `tenant-purge-booking.handler.integration.spec.ts`: `delivering_through_the_registered_subscription_runs_the_real_use_case_and_publishes_the_BOOKING_completion` (mutation-checked: removing the explicit `@Inject` fails it)
- Tenant isolation:
  - [ ] `purge-booking-tenant-data.use-case.integration.spec.ts`: `two_fully_seeded_tenants_purging_A_leaves_every_row_of_B_in_every_table_including_its_fk_chains` (row counts per table)
- E2E: none — covered by the S24 spanning test
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean, `pnpm architecture-check` clean
- [ ] Post-merge live check (cannot run before the merge: it adds a consumer): the PR is opened with `--label infra-app-mix-ok`; after merge dispatch `foundation-deploy.yml` with `apply=true` from `main`, approve both Environments, then confirm `gcloud pubsub subscriptions get-iam-policy` on the new `purge-tenant-booking` subscription and its `-dlq` in staging and production

**Resolved during story-discovery (2026-12-23):**
- **Pattern:** Port + Adapter (`IBookingTenantEraser` + `TypeOrmBookingTenantEraserRepository`) around the S04 kit; the ordered table list is data in `domain/`. Force: 23 tables with an FK graph, one cross-table concern, so a single eraser beats ~15 per-repository methods; the use case never touches SQL.
- **Decisions:** 1. The `ctid`-batched DELETE is extracted to `shared/infrastructure/purge/delete-tenant-rows-batch.ts` and Platform delegates; S07–S10 and S12 reuse it (decided by: user, recommended option). 2. **Corrected at implementation (decided by: user, after the premise was corrected):** the planned expand-only migration `1748500000064` was dropped. The discovery premise ("deleting an assignment scans all of `resource_occupancy` per row") was overstated: `resource_occupancy` already has tenant-led indexes, so Postgres seeks the FK check within the tenant, and the purge erases occupancy before assignments so no child rows remain to find. An exact-column index would only speed normal assignment deletes at the cost of one more btree on a hot write table. The FK-index guard stays, with the accurate rule (tenant-led or FK-led index); it passes today (every `booking` foreign key has one) and fails for a future table with none. 3. S06 keeps the provisional kit constants; tuning is re-pointed to the S25 staging drill and the wording in S04, the Known open items and the constants comment is corrected (decided by: user, recommended option). 4. A module of its own, `BookingPurgeModule`, imported by `AppModule` only, not `booking.module.ts` (evidence: `platform-purge.module.ts` comment; reviewer: not assessed). 5. The ordered list lives in `domain/booking-purge-tables.ts` (evidence: the use case iterates it and application cannot import infrastructure). 6. Admission, replay and the completion publish are the kit's; the use case only supplies `work(session)` (evidence: `tenant-purge-work.service.ts`). 7. The final check is `hasRows` (`SELECT EXISTS`), not a `count(*)`; a verify pass repeats while any table has rows, capped at 3 passes like STORAGE (decided by: author). 8. No new lock; the only contention is the cross-tenant occupancy retention sweep, accepted and documented as a hazard (evidence: `typeorm-resource-occupancy.repository.ts:201`, `docs/LOCK_CATALOG.md` P-K1 "alone"). 9. Test plan: the list-equals-constant unit test is dropped (a self-comparison cannot fail; the catalog-derived completeness test guarantees it), FK order is proven from `pg_constraint`, and the "large tenant stays inside the lock-wait budget" line is replaced by the FK-index guard (reviewer-accepted).
- **Design review:** `IBookingTenantEraser` → `TypeOrmBookingTenantEraserRepository` · second adapter `InMemoryBookingTenantEraserRepository` · provided by `BookingPurgeModule` (`useClass`) · likely next changes: a new `booking` table → one list entry plus its migration (the completeness guard fails until then); another participant needing the batched delete → one call to the shared helper.
- **Out of scope / Non-goals:** HTTP, BFF and web; tuning the kit constants (S25); other participants; changing the Platform repositories' behaviour; erasing anything outside schema `booking`; storage objects (S05 owns `tenants/<id>/bookings/`).
- **Independent review:** Codex, 1 round, **partial** (it verified the table list, the session API and the occupancy FK, and could not complete the rest) · VERDICT: BLOCKED_NEEDS_DECISION (critical=0, important=1, unverified=2) · the one Important finding (self-comparing list test) accepted and reflected; Q1–Q3 were decided by the user.
- **Not verified:** `pg_index` of a migrated database (the FK-index guard now reads it from `pg_index` on a migrated test database and passes); whether `DELETE … WHERE ctid IN (SELECT ctid … LIMIT n)` plans as a TID scan on all 23 tables on Cloud SQL; staging data volume; that `pnpm architecture-check` accepts the new module without an `architecture-policy.json` entry.

---

### M27-S07 — CUSTOMER participant: erase the tenant's customers (UC-132) ✅ Done

**Agent:** backend-ts
**Complexity:** S
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (CUSTOMER row), `docs/discovery/tenant-purge/tenant-purge.md` CAND-03, `docs/DATABASE_SCHEMA.md` § Schema: `customer`, `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers, `docs/AGENT_PATTERNS.md` Pattern #1, `docs/TENANT_ISOLATION_STRATEGY.md` (customers are multi-tenant, invariant 5)
**Dependencies:** M27-S02, M27-S04, M27-S15
**Pattern:** Port + Adapter (`ICustomerTenantEraser`) around the S04 kit, in the exact shape S06 shipped for BOOKING (ordered table list in `domain/`, per-table `deleteBatch`/`hasRows`, verify passes).

**Description:**
CUSTOMER erases the `customer.customers` rows of the tenant: names, phones, e-mails and the tenant-scoped Google identity. The context has one table, `customers`, with no foreign keys in or out (no migration references it and no other schema references it; the integration spec reads `pg_constraint` to prove it), so there is no order to respect today. Customers are multi-tenant (invariant 5): the same Google `sub` has one row per tenant, and the unique key is `(tenant_id, google_oauth_id)`, so deleting `WHERE tenant_id = $1` leaves the same person's rows at other tenants untouched. The participant keeps S06's table-list shape even for one table, so a future `customer` table is one array entry plus its migration. Bulk deletion: no `Customer` aggregate is loaded and **no domain event is published** (no `CustomerDeactivated`-style event), only the kit's `TenantPurgeContextCompleted`. Loyalty and Booking hold `customer_id` values with no FK, and their own participants erase their rows in the same purge. Late writes are excluded by the tenant denial (at least 24 hours before the purge, UC-132 A6), not by a lock: the context has no event consumer, and the only writers are `FindOrCreateCustomerUseCase` and `UpdateCustomerProfileUseCase`. `UpdateCustomerProfileUseCase` is behind the access guard; `FindOrCreateCustomerUseCase` is **not**: its route (`POST /internal/customers`, the pre-auth customer login) takes the tenant from the body and sends no `X-Tenant-ID`, so the guard never decides it. The use case therefore asks `TenantAccessPort` for the body tenant on the create path only and refuses a tenant whose purge was requested (`purging`) with `403 TENANT_SUSPENDED`; a suspended tenant that is not purging keeps today's behavior, and a customer that already exists is still returned (a login is not a registration). The BFF login maps the refusal to the `tenant-not-found` page.

**Backend use case steps:**
1. `PurgeCustomerTenantDataUseCase.execute` calls `TenantPurgeWorkService.execute` (admission, durable replay, lease and time budget are the kit's).
2. For each table of `CUSTOMER_PURGE_TABLES`, `session.eraseTable(table, limit => eraser.deleteBatch(tenantId, table, limit))`; then a verify pass with `hasRows`, up to `CUSTOMER_VERIFY_MAX_PASSES = 3`, else `TenantPurgeEraserExhaustedError`.
3. The kit publishes `TenantPurgeContextCompleted { participant: 'CUSTOMER', counts: { customers: n } }` with `event.correlationId` at finalize; the use case never publishes. Failures propagate with the `[CUSTOMER]` prefix (the base handler).

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none. New Pub/Sub consumer `purge-tenant-customer` (see the live check below).

**Files to create/modify:**
- `apps/backend/src/contexts/customer/domain/customer-purge-tables.ts` (new — `CUSTOMER_PURGE_TABLES`, `CustomerPurgeTable`)
- `apps/backend/src/contexts/customer/application/ports/customer-tenant-eraser.port.ts` (new — `ICustomerTenantEraser`, `CUSTOMER_TENANT_ERASER`)
- `apps/backend/src/contexts/customer/application/use-cases/purge-customer-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — `CONSUMER_NAME = 'purge-tenant-customer'`)
- `apps/backend/src/contexts/customer/infrastructure/repositories/typeorm-customer-tenant-eraser.repository.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — delegates to the shared `deleteTenantRowsBatch`)
- `apps/backend/src/contexts/customer/infrastructure/events/tenant-purge-customer.handler.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new; the context has no `events/` folder yet — `TenantPurgeCustomerHandler`, explicit `@Inject` on its use case)
- `apps/backend/src/contexts/customer/customer-purge.module.ts` (new — `CustomerPurgeModule`, imported by `AppModule` only, like `BookingPurgeModule`)
- `apps/backend/src/app.module.ts` (modify: import `CustomerPurgeModule`) · `apps/backend/eslint.config.js` (modify: `PERSISTENCE_BYPASS_IGNORES` entry for the raw-SQL adapter)
- `apps/backend/src/test/repositories/customer/in-memory-customer-tenant-eraser.repository.ts` (new)
- `apps/backend/src/contexts/customer/application/use-cases/find-or-create-customer.use-case.ts` (+ `.spec.ts`) (modify: `TENANT_ACCESS_PORT`, refuse a `purging` tenant on the create path), `.../domain/errors/customer-domain.error.ts` (`CustomerTenantPurgingError`), `.../infrastructure/http/customer-error.mapper.ts` (+ `.spec.ts`), `.../controllers/internal-customer.controller.ts` (+ `.spec.ts`, `.integration.spec.ts`: `.catch(mapCustomerError)`) · `apps/bff/src/features/auth/auth-tenant-login.flow.ts` (+ `auth-controller-flow.service.spec.ts`: a `403` on registration redirects to `tenant-not-found`)
- `apps/backend/src/test/utils/seed-customer-tenant.ts` (new — seed and count helpers for the integration specs)
- `apps/backend/src/test/utils/customer-integration-app.ts` (modify: opt-in `withPurgeKit` — `TenantPurgeWorkEntity`, `testTenantPurgeParticipantModule()`, `TenantPurgeKitModule`, `CustomerPurgeModule`, a `RoutingInMemoryEventBus` and the returned `eventBus` — and opt-in `useRealOutbox`: keep the real `OUTBOX_PUBLISHER` and register `OutboxEventEntity`; default off, so the three existing customer integration specs keep their bus)
- `infra/terraform/pubsub-catalog.json` (modify, generated with `pnpm --filter @ikaro/infra-scripts run pubsub-catalog` — consumer `purge-tenant-customer` on `TenantPurgeRequested`)
- `docs/DATABASE_SCHEMA.md` (modify: a "Tenant purge" line under `customer.customers`, as S06 did for `booking`) · `docs/BOUNDED_CONTEXTS.md` (modify: the Tenant purge paragraph lists CUSTOMER among the built steps)
- Verify-only: `apps/backend/src/contexts/customer/customer.module.ts` (untouched), `apps/backend/src/test/integration-global-setup.ts` (`CustomerEntity`, its migrations and `TenantPurgeWorkEntity` already registered), `apps/backend/src/test/builders/customer/customer-entity.builder.ts` (reused), `docs/LOCK_CATALOG.md` (no lock), `packages/architecture-check/architecture-policy.json` (an entry only if a detector asks)

**Acceptance criteria — product:**
- [ ] After a purge, no customer row of the tenant remains; the same person's customer rows at other tenants are untouched.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `walks_the_customers_table_and_loops_it_to_zero` (`purge-customer-tenant-data.use-case.spec.ts`, `InMemoryCustomerTenantEraserRepository` through the in-memory kit as `purge-booking-tenant-data.use-case.spec.ts` builds it): `counts.customers` reaches the work row and the completion with the event's `correlationId`
  - [ ] `a_row_appearing_after_the_table_was_emptied_triggers_a_second_verify_pass`; `still_non_empty_after_the_verify_cap_throws_eraser_exhausted` (same spec)
  - [ ] `a_completed_replay_returns_replayed_with_the_original_counts`; `a_failure_propagates_and_a_rerun_resumes` (same spec)
  - [ ] **Negative guarantee, pinned:** `publishes_nothing_but_the_kits_continuation_and_completion_envelopes` (same spec)
  - [ ] Handler (`tenant-purge-customer.handler.spec.ts`): `subscribes_only_to_TenantPurgeRequested_with_consumer_purge_tenant_customer_and_skipWhenSuspended_false` (literal); `calls_exactly_one_use_case_and_passes_event_correlationId_and_reason`; `accepts_the_parsed_json_envelope_and_refuses_the_root_event`; `rethrows_with_the_CUSTOMER_prefix`
  - [ ] Adapter (`typeorm-customer-tenant-eraser.repository.spec.ts`): `delegates_to_deleteTenantRowsBatch_for_schema_customer`; `rejects_a_table_outside_the_list`; `hasRows_reports_true_and_false`
- Integration (real Postgres):
  - [ ] `purge-customer-tenant-data.use-case.integration.spec.ts`: seed 1 customer and 1,100 (`generate_series`, three batches at the kit's 500) for a tenant, run, assert 0 remain and `counts.customers` equals what was seeded; `a_second_run_preserves_the_original_result_and_deletes_nothing`
  - [ ] same spec, negative guarantee (real outbox, `useRealOutbox`, read with `findOutboxRows`): `purging_creates_no_business_event_and_never_touches_another_tenants_outbox_rows` (tenant B gets a real outbox row first)
  - [ ] `typeorm-customer-tenant-eraser.repository.integration.spec.ts`: `has_no_foreign_key_into_or_out_of_the_customer_schema` (from `pg_constraint`); `schema_completeness_every_customer_table_with_a_tenant_id_column_is_in_the_list`; `every_foreign_key_has_its_child_before_its_parent` (derived from the catalog, vacuous today and a guard for the next table)
  - [ ] `tenant-purge-customer.handler.integration.spec.ts`: `delivering_through_the_registered_subscription_runs_the_real_use_case_and_publishes_the_CUSTOMER_completion` (mutation-checked: removing the explicit `@Inject` fails it)
- Tenant isolation:
  - [ ] `purge-customer-tenant-data.use-case.integration.spec.ts`: `the_same_google_sub_at_tenant_A_and_B_purging_A_leaves_Bs_row_intact`
- E2E: none — covered by the S24 spanning test
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean, `pnpm architecture-check` clean (handler-name uniqueness, literal `{ skipWhenSuspended }`, `global-module-export-pairing`)
- [ ] Post-merge live check (cannot run before the merge: it adds a consumer): the PR is opened with `--label infra-app-mix-ok`; after merge dispatch `foundation-deploy.yml` with `apply=true` from `main`, approve both Environments, then confirm `gcloud pubsub subscriptions get-iam-policy` on the new `purge-tenant-customer` subscription and its `-dlq` in staging and production

**Resolved during story-discovery (2026-12-23):**
- **Pattern:** Port + Adapter (`ICustomerTenantEraser` + `TypeOrmCustomerTenantEraserRepository`) around the S04 kit, with the ordered table list as data in `domain/`. Force: S06's shape, so every participant is added the same way and a second `customer` table is one array entry; the use case never touches SQL.
- **Decisions:** 1. Mirror S06 exactly (table list, per-table `deleteBatch`/`hasRows`, verify loop) rather than a single-table port without a verify pass (decided by: user, against the recommended simpler option, for long-term reuse). 2. `CustomerPurgeModule` of its own, imported by `AppModule` only (evidence: `booking-purge.module.ts` comment, `platform-purge.module.ts`). 3. Late writes are excluded by the tenant denial, not by a lock (evidence: UC-132 A6 `docs/USE_CASES.md:3205`; no `subscribe(` in `contexts/customer`; only two HTTP use cases write `customers`). **Corrected at PR review (2026-12-23, decided by: user, "Refuse it in the use case")**: `FindOrCreateCustomerUseCase` was not behind the access decision (the pre-auth route sends no tenant header, `tenant-access.guard.ts:36` lets it through), so the use case now refuses a `purging` tenant itself (see the description); the verify pass narrows but does not close the check-to-completion window (reviewer-accepted: the draft's "one table cannot be repopulated" was refuted). 4. `customer-integration-app.ts` gets opt-in `withPurgeKit` and `useRealOutbox`; existing specs keep their bus (reviewer-accepted: the real-outbox test needs the real publisher and entity). 5. The multi-batch test seeds 1,100 rows, not 250, because the kit batch is 500 (reviewer-accepted). 6. No lock is taken, so `docs/LOCK_CATALOG.md` is unchanged.
- **Design review:** `ICustomerTenantEraser` → `TypeOrmCustomerTenantEraserRepository` · second adapter `InMemoryCustomerTenantEraserRepository` · provided by `CustomerPurgeModule` (`useClass`) · likely next changes: a new `customer` table → one list entry plus its migration (the completeness guard fails until then); another participant → one call to the shared `deleteTenantRowsBatch`. Load: n/a, 500-row batches on the `(tenant_id)` index.
- **Out of scope / Non-goals:** HTTP, BFF and web; any customer domain event; other participants; kit tuning (S25); customer profile edit; data other contexts hold by `customer_id` (their participants erase it).
- **Independent review:** Codex, 1 round (partial) · VERDICT: BLOCKED_NEEDS_DECISION (critical=0, important=3, minor=1) · all four findings accepted and reflected; the one design choice was decided by the user.
- **Not verified:** the live `customer` foreign-key inventory (the integration spec proves it from `pg_constraint`); that `pnpm architecture-check` accepts `CustomerPurgeModule` without an `architecture-policy.json` entry; the Postgres plan of the `ctid` delete on Cloud SQL at scale.

---

### M27-S08 — STAFF participant: erase the tenant's staff (UC-132) ✅ Done

**Agent:** backend-ts
**Complexity:** S
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (STAFF row), `docs/discovery/tenant-purge/tenant-purge.md` CAND-03 and CAND-04 A2, `docs/DATABASE_SCHEMA.md` § Schema: `staff`, `docs/TENANT_ISOLATION_STRATEGY.md` (multi-tenant staff, invariant 6), `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers
**Dependencies:** M27-S02, M27-S04, M27-S15
**Pattern:** Port + Adapter (`IStaffTenantEraser`) around the S04 kit.

**Description:**
STAFF erases the `staff.staff` rows of the tenant (names, e-mails, the tenant-scoped Google identity, invitation and deactivation attribution). Like customers, staff are multi-tenant (`UNIQUE(tenant_id, google_oauth_id)`, invariant 6): the same person who staffs another tenant keeps that row. The table has no foreign keys in or out (verified: no migration references it; Booking's `STAFF`-type resources and `owner_staff_id` are plain UUID columns, erased by BOOKING in the same purge). Bulk deletion: no `Staff` aggregate is loaded and **no `StaffDeactivated` event is published** — that event would trigger Booking's `CascadeStaffDeactivationUseCase` (resources, future-commitment exceptions) against a tenant whose Booking data is being erased in the same purge — and no staff e-mail is sent. After this step, a staff session of the purged tenant fails closed: the access decision is denied under every policy, so the backend tenant guard answers `403 TENANT_SUSPENDED` on `/staff/me/status` before the staff lookup (the `ActiveStaffGuard` `404` → `401` branch covers a stale JWT, not a purge; owner decision 2026-12-21, M27-S14 round 1; its comment in `apps/bff/src/shared/guards/active-staff.guard.ts` is corrected by the PLATFORM story, S14).

**Backend use case steps:**
1. Apply S04 admission and durable replay. Resume unfinished work, replay only a verified final result.
2. Delete the tenant's `staff` rows in bounded batches until a final count is 0.
3. Publish `TenantPurgeContextCompleted { participant: 'STAFF', counts: { staff: n } }` with `event.correlationId`; failures propagate with `[STAFF]`.

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/src/contexts/staff/domain/staff-purge-tables.ts` (new — `STAFF_PURGE_TABLES = ['staff']`, `StaffPurgeTable`)
- `apps/backend/src/contexts/staff/application/ports/staff-tenant-eraser.port.ts` (new — `IStaffTenantEraser`, `STAFF_TENANT_ERASER`)
- `apps/backend/src/contexts/staff/application/use-cases/purge-staff-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — `CONSUMER_NAME = 'purge-tenant-staff'`, `STAFF_VERIFY_MAX_PASSES = 3`)
- `apps/backend/src/contexts/staff/infrastructure/repositories/typeorm-staff-tenant-eraser.repository.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — delegates to the shared `deleteTenantRowsBatch`)
- `apps/backend/src/contexts/staff/infrastructure/events/tenant-purge-staff.handler.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — `TenantPurgeStaffHandler`, explicit `@Inject` on its use case)
- `apps/backend/src/contexts/staff/staff-purge.module.ts` (new — `StaffPurgeModule`, imported by `AppModule` only, like `CustomerPurgeModule`; `staff.module.ts` is **not** touched)
- `apps/backend/src/app.module.ts` (modify: import `StaffPurgeModule`) · `apps/backend/eslint.config.js` (modify: `PERSISTENCE_BYPASS_IGNORES` entry for the raw-SQL adapter)
- `apps/backend/src/test/repositories/staff/in-memory-staff-tenant-eraser.repository.ts` (new) · `apps/backend/src/test/repositories/staff/in-memory-staff.repository.ts` (modify: the new link method)
- `apps/backend/src/test/utils/staff-integration-app.ts` (new — no staff harness exists; opt-in `withPurgeKit` and `useRealOutbox`, as `customer-integration-app.ts`) · `apps/backend/src/test/utils/seed-staff-tenant.ts` (new — seed, count and cleanup helpers)
- **Link race (decided):** `apps/backend/src/contexts/staff/application/ports/staff-repository.port.ts` (modify: `linkGoogleAccount(staff): Promise<boolean>`, an update-only write) · `.../infrastructure/repositories/typeorm-staff.repository.ts` (+ `.spec.ts`, `staff.repository.integration.spec.ts`) (modify: `UPDATE staff.staff SET google_oauth_id, name, updated_at WHERE id AND tenant_id`, `23505` still mapped to `StaffAlreadyExistsError`/conflict as `save` does) · `.../application/use-cases/link-google-account.use-case.ts` (+ `.spec.ts`) (modify: call it inside the transaction; `false` → `StaffNotFoundError`) · `.../infrastructure/controllers/internal-staff.controller.integration.spec.ts` (modify) · `apps/bff/src/features/auth/auth-staff-login.flow.ts` (+ `auth-controller-flow.service.spec.ts`) (modify: a `404` on the link call redirects to `invite-not-found`; today it rethrows as a `500`)
- `infra/terraform/pubsub-catalog.json` (modify, generated with `pnpm --filter @ikaro/infra-scripts run pubsub-catalog` — consumer `purge-tenant-staff` on `TenantPurgeRequested`)
- `docs/DATABASE_SCHEMA.md` (modify: a "Tenant purge" line under `staff.staff`) · `docs/BOUNDED_CONTEXTS.md` (modify: STAFF among the built steps) · `docs/API_CONTRACTS.md` (modify: the `link-google` row)
- Verify-only: `apps/backend/src/contexts/staff/staff.module.ts`, `apps/backend/src/test/integration-global-setup.ts` (`StaffEntity` and its migrations registered), `apps/backend/src/test/builders/staff/staff-entity.builder.ts` (reused), `docs/LOCK_CATALOG.md` (no lock: the link is one atomic `UPDATE`), `packages/architecture-check/architecture-policy.json` (an entry only if a detector asks)

**Acceptance criteria — product:**
- [ ] After a purge, no staff row of the tenant remains; a person who is staff at another tenant keeps that row.
- [ ] No staff-deactivation side effect (no Booking cascade, no e-mail) is triggered by the erasure.
- [ ] A staff sign-in that is still in flight when the erasure finishes cannot bring a staff row back.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `purge-staff-tenant-data.use-case.spec.ts` (in-memory kit and eraser, as the customer spec): `walks_the_staff_table_and_loops_it_to_zero` (`counts.staff`, the event's `correlationId`); `a_row_appearing_after_the_table_was_emptied_triggers_a_second_verify_pass`; `still_non_empty_after_the_verify_cap_throws_eraser_exhausted`; `a_completed_replay_returns_replayed_with_the_original_counts`; `a_failure_propagates_and_a_rerun_resumes`
  - [ ] **Negative guarantee, pinned:** `publishes_nothing_but_the_kits_continuation_and_completion_envelopes` (same spec: no `StaffDeactivated`, no other event)
  - [ ] `tenant-purge-staff.handler.spec.ts`: `subscribes_only_to_TenantPurgeRequested_with_consumer_purge_tenant_staff_and_skipWhenSuspended_false` (literal); `calls_exactly_one_use_case_and_passes_event_correlationId_and_reason`; `accepts_the_parsed_json_envelope_and_refuses_the_root_event`; `rethrows_with_the_STAFF_prefix`
  - [ ] `typeorm-staff-tenant-eraser.repository.spec.ts`: `delegates_to_deleteTenantRowsBatch_for_schema_staff`; `rejects_a_table_outside_the_list`; `hasRows_reports_true_and_false`
  - [ ] `link-google-account.use-case.spec.ts`: `a_link_that_updates_no_row_throws_StaffNotFoundError`; the existing deactivated, email-mismatch and conflict cases still pass
  - [ ] BFF `auth-controller-flow.service.spec.ts`: `a_404_on_the_link_call_redirects_to_invite_not_found`; **negative guarantee, pinned:** `a_403_on_the_link_call_still_redirects_to_staff_deactivated`
- Integration (real Postgres):
  - [ ] `purge-staff-tenant-data.use-case.integration.spec.ts`: seed 1 manager and 1,100 staff (`generate_series`, three batches at the kit's 500), run, assert 0 remain and `counts.staff` equals the seeded count; `a_second_run_preserves_the_original_result_and_deletes_nothing`
  - [ ] same spec, negative guarantee (`useRealOutbox`, `findOutboxRows`): `purging_creates_no_business_event_and_never_touches_another_tenants_outbox_rows` (tenant B gets a real outbox row first). The staff context has no e-mail sender (grep of `contexts/staff`), so e-mail leaves only through events: no event means no e-mail
  - [ ] `typeorm-staff-tenant-eraser.repository.integration.spec.ts`: `has_no_foreign_key_into_or_out_of_the_staff_schema` (from `pg_constraint`); `schema_completeness_every_staff_table_with_a_tenant_id_column_is_in_the_list`; `every_foreign_key_has_its_child_before_its_parent` (vacuous today, a guard for the next table)
  - [ ] `tenant-purge-staff.handler.integration.spec.ts`: `delivering_through_the_registered_subscription_runs_the_real_use_case_and_publishes_the_STAFF_completion` (mutation-checked: removing the explicit `@Inject` fails it)
  - [ ] `staff.repository.integration.spec.ts`: `linkGoogleAccount_on_a_deleted_row_returns_false_and_inserts_nothing` (mutation-checked: swapping the `UPDATE` for `save` fails it); `linkGoogleAccount_updates_only_the_row_of_that_tenant`
  - [ ] `internal-staff.controller.integration.spec.ts`: `link_google_for_a_staff_row_erased_after_the_read_answers_404_and_leaves_no_row` (the row is deleted between the use case's read and its write by a deterministic hook)
- Tenant isolation:
  - [ ] `purge-staff-tenant-data.use-case.integration.spec.ts`: `the_same_google_identity_staffing_tenants_A_and_B_purging_A_leaves_Bs_row_role_and_google_id_intact`. Signing in at B is proved by the row staying intact with its `google_oauth_id` and `is_active`; the end-to-end sign-in is S24's
- E2E: none — covered by the S24 spanning test (staff session fails closed)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean, `pnpm architecture-check` clean (handler-name uniqueness, literal `{ skipWhenSuspended }`, `global-module-export-pairing`)
- [ ] Post-merge live check (cannot run before the merge: it adds a consumer): the PR is opened with `--label infra-app-mix-ok`; after merge dispatch `foundation-deploy.yml` with `apply=true` from `main`, approve both Environments, then confirm `gcloud pubsub subscriptions get-iam-policy` on the new `purge-tenant-staff` subscription and its `-dlq` in staging and production

**Resolved during story-discovery (2026-12-23):**
- **Pattern:** Port + Adapter (`IStaffTenantEraser` + `TypeOrmStaffTenantEraserRepository`) around the S04 kit, ordered table list as data in `domain/`. Force: S07's shape, so every participant is added the same way and a second `staff` table is one array entry; the use case never touches SQL.
- **Decisions:** 1. Mirror S07/S06 (own `StaffPurgeModule` imported by `AppModule` only, not `staff.module.ts`; evidence `customer-purge.module.ts` comment). 2. A new `staff-integration-app.ts` with opt-in `withPurgeKit`/`useRealOutbox` (none exists; reviewer-agreed that a shared harness is justified only by reuse, and the three specs here reuse it). 3. Late writes by the tenant denial: the guarded routes (invite, update, deactivate, activate) are denied under every policy; `TenantProvisionedHandler` declares `skipWhenPurging: true`; `resend-first-manager-invitation` writes no row. 4. **Link race (decided by: user, "Update-only link"; reviewer-accepted Critical):** `POST /internal/staff/:id/link-google` is pre-auth, sends no `X-Tenant-ID`, reads the row outside the transaction and `save()` is a TypeORM select-then-insert, so it could re-insert an erased row. A check before the write (S07's refusal, a `TenantAccessPort` read) is not atomic and was rejected; the link becomes one `UPDATE … WHERE id AND tenant_id`, `0` rows → `404`, no lock, no new error code. The BFF maps that `404` to `invite-not-found` (today a `500`); a `403` stays `staff-deactivated`. S07's FindOrCreate has the same check-then-write shape and is **not** changed here (a customer is created, not updated, so an update-only form does not apply; out of scope, noted for the owner). 5. No lock, so `docs/LOCK_CATALOG.md` is unchanged. 6. Multi-batch test seeds 1,100 rows (kit batch is 500).
- **Design review:** `IStaffTenantEraser` → `TypeOrmStaffTenantEraserRepository` · second adapter `InMemoryStaffTenantEraserRepository` · provided by `StaffPurgeModule` (`useClass`) · likely next changes: a new `staff` table → one list entry plus its migration (the completeness guard fails until then); another participant → one call to `deleteTenantRowsBatch`. Load: n/a, 500-row batches on `IDX_staff_staff_tenant_id`.
- **Out of scope / Non-goals:** HTTP surface, web, any staff domain event, other writers' stale-read saves (behind the denial), the S07 customer check-then-write shape, kit tuning (S25), the `ActiveStaffGuard` comment (S14).
- **Independent review:** Codex, 1 round · VERDICT: BLOCKED_NEEDS_DECISION (critical=1, important=3, minor=0) · all accepted: the Critical redesigned the link race (user decided); the BFF 403/404 distinction, the other-tenant sign-in wording and the e-mail-path evidence are reflected above.
- **Not verified:** that `pnpm architecture-check` accepts `StaffPurgeModule` without an `architecture-policy.json` entry; the Postgres plan of the `ctid` delete at scale; that no other caller of `IStaffRepository.save` for a link exists (grep at implementation); the full production e-mail path beyond "the staff context has no sender".

---

### M27-S09 — LOYALTY participant: erase loyalty data, including the `balance_expiry_log` that has no `tenant_id` (UC-132) ✅ Done

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (LOYALTY row, findings), `docs/discovery/tenant-purge/tenant-purge.md` CAND-03 and decisions 5 and 24, `docs/DATABASE_SCHEMA.md` § Schema: `loyalty`, `docs/BOUNDED_CONTEXTS.md` (Loyalty: append-only entries, redemptions), `docs/ENGINEERING_RULES_BACKEND.md` § Transactions, § Event Handlers and § A lock only orders callers who both acquire it, `docs/ENGINEERING_RULES_TESTING.md` § Standalone index for a cross-tenant system job
**Dependencies:** M27-S02, M27-S04, M27-S15
**Pattern:** Port + Adapter (`ILoyaltyTenantEraser`) around the S04 kit; the join delete for the one tenant-less table is an adapter detail.

**Description:**
LOYALTY erases `loyalty_entries`, `loyalty_redemptions`, `loyalty_balances` and the expiry log. `LoyaltyEntry` and `LoyaltyRedemption` are append-only **in the domain**; there is no database trigger, rule or revoked privilege that blocks a `DELETE` (verified in the migrations), so the purge deletes them through the adapter without touching the aggregates. Customer ids are plain UUIDs with no FK to the Customer schema.

**The tables and the order (verified against the migrations, 2026-12-14):** (1) `balance_expiry_log` — **it has no `tenant_id`** (PK `entry_id`, FK → `loyalty_entries(id)`), an existing breach of multi-tenancy invariant 1 that this story does **not** fix (a separate TD candidate, recorded in the data map): rows are deleted through a join, `DELETE … WHERE ctid IN (SELECT l.ctid FROM loyalty.balance_expiry_log l JOIN loyalty.loyalty_entries e ON e.id = l.entry_id WHERE e.tenant_id = $1 LIMIT $2)`; (2) `loyalty_redemptions` (`tenant_id`, no FK); (3) `loyalty_entries` (`tenant_id`; the FK target of the log, so the log goes first); (4) `loyalty_balances` (PK `(tenant_id, customer_id)`, no FK). `expiry_sweep_state` is global with no tenant and is kept.

**Expiry race.** `ExpirePointsJob` and the expiring-points notifier bypass the tenant runner. S21 covers them: a tenant with a purge requested is skipped. A run that started before the request finishes within its page, long before this step starts. A late log row that makes the entries delete fail with `FK_balance_expiry_log_entry` starts another pass (decision 3 below); verify all four tables at the end.

**Backend use case steps:**
1. Apply S04 admission and durable replay. Resume unfinished work, replay only a verified final result.
2. Delete in the order above, each table in bounded batches, until a final count (including the log via the join) is 0 for all four tables.
3. Publish `TenantPurgeContextCompleted { participant: 'LOYALTY', counts: { balance_expiry_log, loyalty_redemptions, loyalty_entries, loyalty_balances } }` with `event.correlationId`; failures propagate with `[LOYALTY]`.
4. No `PointsExpired`, `LoyaltyRedeemed` or notification. Allow only purge outbox records.

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none. (The standalone index question for the log join is answered by the existing `loyalty_entries` indexes: the join seeks by `entries.tenant_id`; the story's integration test asserts the plan uses an index scan on a seeded tenant, per `docs/ENGINEERING_RULES_TESTING.md`'s cross-tenant-job guidance, and adds no index unless it does not.)

**Files to create/modify** (locked at story-discovery; paths under `apps/backend/src/` unless stated):
- `contexts/loyalty/domain/loyalty-purge-tables.ts` (new — `LOYALTY_PURGE_TABLES = ['balance_expiry_log', 'loyalty_redemptions', 'loyalty_entries', 'loyalty_balances']` in erase order, `LoyaltyPurgeTable`, and `LOYALTY_PURGE_KEPT_TABLES = ['expiry_sweep_state']`)
- `contexts/loyalty/application/ports/loyalty-tenant-eraser.port.ts` (new — `ILoyaltyTenantEraser`, `LOYALTY_TENANT_ERASER`: `deleteBatch(tenantId, table, limit)` and `hasRows(tenantId, table)`, as S08)
- `contexts/loyalty/application/use-cases/purge-loyalty-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — `CONSUMER_NAME = 'purge-tenant-loyalty'`, `LOYALTY_VERIFY_MAX_PASSES = 3`; walks the list through `session.eraseTable`, then verifies with `hasRows`; a pass that fails with the `FK_balance_expiry_log_entry` violation on `loyalty_entries` starts another pass, see decision 3)
- `contexts/loyalty/infrastructure/repositories/typeorm-loyalty-tenant-eraser.repository.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — the three tenant tables delegate to `deleteTenantRowsBatch`; `balance_expiry_log` runs `DELETE … WHERE ctid IN (SELECT l.ctid FROM loyalty.balance_expiry_log l JOIN loyalty.loyalty_entries e ON e.id = l.entry_id WHERE e.tenant_id = $1 LIMIT $2)` and a join `hasRows`, through the new shared executor)
- `contexts/loyalty/infrastructure/events/tenant-purge-loyalty.handler.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — `TenantPurgeLoyaltyHandler`, explicit `@Inject` on its use case, literal `{ skipWhenSuspended: false }`)
- `contexts/loyalty/loyalty-purge.module.ts` (new — `LoyaltyPurgeModule`, imported by `AppModule` only, as `StaffPurgeModule`; `useClass` for the eraser token)
- `app.module.ts` (modify: import `LoyaltyPurgeModule`) · `eslint.config.js` (modify: `PERSISTENCE_BYPASS_IGNORES` entry for the raw-SQL adapter, `apps/backend/eslint.config.js`)
- `shared/infrastructure/purge/delete-tenant-rows-batch.ts` (+ `.spec.ts`) (modify: extract one narrow exported executor that runs a `DELETE … RETURNING` inside the active transaction and returns the count; `deleteTenantRowsBatch` calls it, behaviour unchanged)
- `test/repositories/loyalty/in-memory-loyalty-tenant-eraser.repository.ts` (new)
- `test/utils/loyalty-integration-app.ts` (modify: opt-in `withPurgeKit` — `TenantPurgeWorkEntity`, `testTenantPurgeParticipantModule()`, `TenantPurgeKitModule`, `LoyaltyPurgeModule`; default off so the existing loyalty integration specs keep their wiring; `useRealOutbox` already exists)
- `test/utils/seed-loyalty-tenant.ts` (new — seed entries, expiry-log rows, redemptions and balances with `generate_series`/`unnest`, count helpers per table, a recognizable `expiry_sweep_state` row helper)
- `infra/terraform/pubsub-catalog.json` (modify, generated with `pnpm --filter @ikaro/infra-scripts run pubsub-catalog` — consumer `purge-tenant-loyalty` on `TenantPurgeRequested`)
- `docs/DATABASE_SCHEMA.md` (modify: a "Tenant purge" line under the `loyalty` schema, as S06–S08; mention the log join and the kept `expiry_sweep_state`) · `docs/BOUNDED_CONTEXTS.md` (modify: LOYALTY among the built steps)
- Verify-only: `contexts/loyalty/loyalty.module.ts` (not touched), `test/integration-global-setup.ts` (loyalty entities and migrations registered), `test/builders/loyalty/*` (reused), `docs/LOCK_CATALOG.md` (no lock), `packages/architecture-check/architecture-policy.json` (an entry only if a detector asks)

**Acceptance criteria — product:**
- [ ] After a purge, no loyalty entry, redemption, balance or expiry-log row of the tenant remains; other tenants' loyalty data, including their expiry logs, is untouched.
- [ ] `expiry_sweep_state` (global) is untouched.
- [ ] Erasing loyalty data publishes no `PointsExpired`, `LoyaltyRedeemed` or notification.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `purge-loyalty-tenant-data.use-case.spec.ts` (in-memory kit and eraser, as the staff spec): `walks_the_four_tables_in_order_log_redemptions_entries_balances_and_loops_each_to_zero` (counts per table, the event's `correlationId`); `a_row_appearing_after_the_tables_were_emptied_triggers_a_second_verify_pass`; `still_non_empty_after_the_verify_cap_throws_eraser_exhausted`; `a_completed_replay_returns_replayed_with_the_original_counts`; `a_failure_propagates_and_a_rerun_resumes`
  - [ ] same spec, FK race: `an_fk_balance_expiry_log_entry_violation_on_entries_starts_another_pass_from_the_log`; `the_fk_retry_is_capped_and_ends_as_eraser_exhausted_not_a_permanent_failure`; **negative guarantee, pinned:** `an_fk_violation_of_another_constraint_is_rethrown_unchanged` and `the_expected_fk_on_another_table_is_rethrown_unchanged`
  - [ ] **Negative guarantee, pinned:** `publishes_nothing_but_the_kits_continuation_and_completion_envelopes` (no `PointsExpired`, no `LoyaltyRedeemed`, no other event)
  - [ ] `tenant-purge-loyalty.handler.spec.ts`: `subscribes_only_to_TenantPurgeRequested_with_consumer_purge_tenant_loyalty_and_skipWhenSuspended_false` (literal); `calls_exactly_one_use_case_and_passes_event_correlationId_and_reason`; `accepts_the_parsed_json_envelope_and_refuses_the_root_event`; `rethrows_a_transient_error_with_the_LOYALTY_prefix`
  - [ ] `typeorm-loyalty-tenant-eraser.repository.spec.ts`: `delegates_the_three_tenant_tables_to_deleteTenantRowsBatch_for_schema_loyalty`; `the_expiry_log_batch_joins_through_loyalty_entries_by_tenant_with_ctid_and_limit`; `rejects_a_table_outside_the_list`; `hasRows_reports_true_and_false_for_tenant_tables_and_through_the_join_for_the_log`; `the_log_batch_outside_a_transaction_throws`
  - [ ] `delete-tenant-rows-batch.spec.ts`: the extracted executor throws outside a transaction and normalizes both result shapes; the existing cases still pass
- Integration (real Postgres):
  - [ ] `purge-loyalty-tenant-data.use-case.integration.spec.ts`: seed 1,100 entries (three batches at the kit's 500) with at least 600 expiry-log rows, redemptions and balances; run; assert all four tables hold nothing for the tenant and the stored counts equal what was seeded; `a_second_run_preserves_the_original_result_and_deletes_nothing`
  - [ ] same spec: `expiry_sweep_state_row_is_unchanged_after_the_purge` (seed a recognizable row, compare it before and after)
  - [ ] same spec, negative guarantee (`useRealOutbox`, `findOutboxRows`): `purging_creates_no_business_event_and_never_touches_another_tenants_outbox_rows`
  - [ ] same spec, real FK race: `a_log_row_inserted_for_a_tenant_entry_after_the_log_was_emptied_still_ends_with_zero_rows` (a deterministic hook between passes inserts the row; the failed batch rolls back and the stored counts stay consistent with the rows deleted); `an_unrelated_fk_violation_is_not_retried` (a different constraint failing on the real database ends as the permanent failure the handler records)
  - [ ] same spec, resume: `a_failure_after_committed_batches_resumes_and_completes_with_consistent_counts`
  - [ ] `typeorm-loyalty-tenant-eraser.repository.integration.spec.ts`: `schema_completeness_every_loyalty_table_is_in_the_list_or_the_explicit_kept_list` and `every_loyalty_table_with_a_tenant_id_column_is_in_the_list` (so `balance_expiry_log` is the one listed table without it); `every_foreign_key_has_its_child_before_its_parent` (derived from `pg_constraint`; the log before entries); `no_trigger_or_rule_on_a_loyalty_table_blocks_the_delete` (from `pg_trigger` / `pg_rewrite` on the real schema); `the_expiry_log_batch_uses_the_entries_tenant_index_and_probes_the_log_by_primary_key` (through `explainPlan`, `apps/backend/src/test/utils/explain-plan.ts`, a floor, not proof at scale: `docs/ENGINEERING_RULES_TESTING.md` § An `EXPLAIN` assertion that passes locally proves little about a small test table)
  - [ ] `tenant-purge-loyalty.handler.integration.spec.ts`: `delivering_through_the_registered_subscription_runs_the_real_use_case_and_publishes_the_LOYALTY_completion` (mutation-checked: removing the explicit `@Inject` fails it)
- Tenant isolation:
  - [ ] `purge-loyalty-tenant-data.use-case.integration.spec.ts`: `purging_tenant_A_leaves_tenant_Bs_entries_redemptions_balances_and_expiry_log_rows_intact` (B's log rows are reached through the join)
- E2E: none — covered by the S24 spanning test
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean, `pnpm architecture-check` clean (handler-name uniqueness, literal `{ skipWhenSuspended }`, `global-module-export-pairing`)
- [ ] Post-merge live check (cannot run before the merge: it adds a consumer): the PR is opened with `--label infra-app-mix-ok`; after merge dispatch `foundation-deploy.yml` with `apply=true` from `main`, approve both Environments, then confirm `gcloud pubsub subscriptions get-iam-policy` on the new `purge-tenant-loyalty` subscription and its `-dlq` in staging and production

**Resolved during story-discovery (2026-12-24):**
- **Pattern:** Port + Adapter (`ILoyaltyTenantEraser` + `TypeOrmLoyaltyTenantEraserRepository`) around the S04 kit, ordered table list as data in `domain/`. Force: S06–S08's shape, so every participant is added the same way and a new `loyalty` table is one array entry; the use case never touches SQL, and the tenant-less log is an adapter detail.
- **Decisions:** 1. Own `LoyaltyPurgeModule` imported by `AppModule` only, not `loyalty.module.ts` (decided by: evidence, `staff-purge.module.ts`, `customer-purge.module.ts`, S07 decision 2). 2. One port with a table-shaped `deleteBatch`/`hasRows`; the adapter branches on `balance_expiry_log` (reviewer-accepted over a second port method). 3. **FK race (decided by: user, "Scoped auto-retry"):** an expiry run that started before the purge request can insert a `balance_expiry_log` row after the log was emptied; the entries delete then fails with `FK_balance_expiry_log_entry` (no `ON DELETE`), which the kit classes as a permanent failure (`tenant-purge-error-classifier.ts`) and the handler records without redelivery. The use case therefore treats **only** an `FK_VIOLATION` whose `constraint` is `FK_balance_expiry_log_entry` on the `loyalty_entries` table as "another pass", capped by `LOYALTY_VERIFY_MAX_PASSES`, ending as the kit's transient `TenantPurgeEraserExhaustedError`; every other integrity error stays permanent (reviewer-accepted; the 24 hours in the re-plan is suspension age, not a request-to-run delay, so the overlap is rare but real). The story's earlier line "propagated with `[LOYALTY]`" was wrong for an FK error and is replaced by this. 4. One narrow shared executor extracted from `deleteTenantRowsBatch` for the join delete (decided by: user, "Narrow shared executor"); not a general raw-SQL helper. 5. `expiry_sweep_state` is kept, pinned by a seeded-row test, not only by list membership. 6. No lock (`docs/LOCK_CATALOG.md` unchanged); no migration, no index (the log join seeks `IDX_loyalty_entries_tenant_id`, asserted by `explainPlan`). 7. `balance_expiry_log` lacking `tenant_id` is not fixed here (a separate TD).
- **Design review:** `ILoyaltyTenantEraser` → `TypeOrmLoyaltyTenantEraserRepository` · second adapter `InMemoryLoyaltyTenantEraserRepository` · provided by `LoyaltyPurgeModule` (`useClass`) · likely next changes: a new loyalty table → one list entry (the completeness guard fails until then); another tenant-less table → one more branch in the adapter. Load: n/a, 500-row batches.
- **Out of scope / Non-goals:** HTTP surface, web, any loyalty domain event, adding `tenant_id` to `balance_expiry_log`, kit tuning (S25), the `ExpirePointsJob` skip (S21, done).
- **Independent review:** Codex, 1 round · VERDICT: BLOCKED_NEEDS_DECISION (critical=0, important=4, minor=1) · all accepted and reflected (the 24-hour premise, the constraint-scoped retry, the missing contract, the `expiry_sweep_state` test, the `apps/backend/eslint.config.js` path); the two design points were decided by the user.
- **Not verified:** the Postgres plan of the join delete at scale (the `explainPlan` test is a floor); that `pnpm architecture-check` accepts `LoyaltyPurgeModule` and the harness change without an `architecture-policy.json` entry; that the `constraint` name reaches `classifyPurgeError` through the TypeORM driver error for this statement (the real-database FK test proves it); the notify-expiring-points job's skip beyond reading it.

---

### M27-S10 — NOTIFICATION participant: erase notification logs and tenant templates (UC-132) ✅ Done

**Agent:** backend-ts
**Complexity:** S
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (NOTIFICATION row), `docs/discovery/tenant-purge/tenant-purge.md` CAND-03 and decisions 5 and 24, `docs/DATABASE_SCHEMA.md` § Schema: `notification` (`notification_templates.tenant_id` nullability, the partial unique index `UQ_notification_templates_global`), `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers and § Adding a new notification type (platform-scoped templates), `docs/ENGINEERING_RULES_TESTING.md` § Platform tenant cache — adapter boundary and invalidation timing (not applicable here, read to confirm)
**Dependencies:** M27-S02, M27-S04, M27-S15
**Pattern:** Port + Adapter (`INotificationTenantEraser`) around the S04 kit.

**Description:**
NOTIFICATION erases `notification_logs` (recipient e-mail addresses, subjects, delivery status, including the purge warnings' own log rows) and the `notification_templates` rows whose `tenant_id` equals the tenant's. **The platform-scoped Billing templates have `tenant_id IS NULL`** (M26-S11: the 17 platform rows are never copied to a tenant), and `tenant_id = $1` never matches a NULL, so the filter is correct and the global defaults and the platform templates are left alone; a test pins that. Neither table has foreign keys in or out (verified). Bulk deletion: no `NotificationLog` / `NotificationTemplate` aggregate is loaded, nothing is sent, and **no event is published** except the completion.

**Backend use case steps:**
1. Apply S04 admission and durable replay. Resume unfinished work, replay only a verified final result.
2. Delete the tenant's `notification_logs` rows, then its `notification_templates` rows, in bounded batches until both final counts are 0.
3. Publish `TenantPurgeContextCompleted { participant: 'NOTIFICATION', counts: { notification_logs: n, notification_templates: n } }` with `event.correlationId`; failures propagate with `[NOTIFICATION]`.

**A late-event note (owned by S21, recorded here).** The nine Billing e-mail handlers, `StaffInvited` and `TenantUnavailableNotice` (all `skipWhenSuspended: false`) write a `notification_logs` row for the tenant: after this step has run, a late event (for instance a `ChargePaid` for a payment that lands during the purge, decision 8) could recreate one. S21 (✅ Done) added the not-purging check (`skipWhenPurging`) to those handlers; this participant does nothing special for it, and its own final-count loop only guarantees zero at the moment it completes.

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify** (locked at story-discovery; paths under `apps/backend/src/` unless stated):
- `contexts/notification/domain/notification-purge-tables.ts` (new — `NOTIFICATION_PURGE_TABLES = ['notification_logs', 'notification_templates']` in erase order, `NotificationPurgeTable`; no kept tables)
- `contexts/notification/application/ports/notification-tenant-eraser.port.ts` (new — `INotificationTenantEraser`, `NOTIFICATION_TENANT_ERASER`: `deleteBatch(tenantId, table, limit)` and `hasRows(tenantId, table)`, as S08/S09)
- `contexts/notification/application/use-cases/purge-notification-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — `CONSUMER_NAME = 'purge-tenant-notification'`, `NOTIFICATION_VERIFY_MAX_PASSES = 3`; walks the list through `session.eraseTable`, then verifies with `hasRows`, as `PurgeStaffTenantDataUseCase`)
- `contexts/notification/infrastructure/repositories/typeorm-notification-tenant-eraser.repository.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — both tables delegate to `deleteTenantRowsBatch('notification', …)`; `hasRows` on `"tenant_id" = $1`; closed-list check)
- `contexts/notification/infrastructure/events/tenant-purge-notification.handler.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new — `TenantPurgeNotificationHandler`, explicit `@Inject` on its use case, literal `{ skipWhenSuspended: false }`)
- `contexts/notification/notification-purge.module.ts` (new — `NotificationPurgeModule`, imported by `AppModule` only, as `StaffPurgeModule`/`LoyaltyPurgeModule`; `useClass` for the eraser token) — **not** `notification.module.ts`
- `app.module.ts` (modify: import `NotificationPurgeModule`) · `eslint.config.js` (modify: `PERSISTENCE_BYPASS_IGNORES` entry for the raw-SQL adapter, `apps/backend/eslint.config.js`)
- `test/repositories/notification/in-memory-notification-tenant-eraser.repository.ts` (new)
- `test/utils/notification-integration-app.ts` (modify: opt-in `withPurgeKit` — `TenantPurgeWorkEntity`, `testTenantPurgeParticipantModule()`, `TenantPurgeKitModule`, `NotificationPurgeModule`; default off; `useRealOutbox` already exists)
- `test/utils/seed-notification-tenant.ts` (new — seed logs and a tenant template copy with `INSERT … SELECT`/`unnest`, per-table count helpers, a snapshot reader for the `tenant_id IS NULL` template rows, cleanup)
- `infra/terraform/pubsub-catalog.json` (modify, generated with `pnpm --filter @ikaro/infra-scripts run pubsub-catalog` — consumer `purge-tenant-notification` on `TenantPurgeRequested`)
- `docs/DATABASE_SCHEMA.md` (modify: a "Tenant purge" line under the `notification` schema, as S06–S09, naming the `NULL`-tenant rows kept) · `docs/BOUNDED_CONTEXTS.md` (modify: line 532, NOTIFICATION among the built steps)
- Verify-only: `contexts/notification/notification.module.ts` (not touched), `test/integration-global-setup.ts` (notification entities and migrations registered), `test/builders/notification/*` (reused, incl. `withPlatformScope()`), `docs/LOCK_CATALOG.md` (no lock), `shared/infrastructure/event-bus/event-handler-suspension-declarations.spec.ts` (its `PURGE_PARTICIPANT_HANDLER` regex already exempts `tenant-purge-notification.handler.ts`), `packages/architecture-check/architecture-policy.json` (an entry only if a detector asks)

**Acceptance criteria — product:**
- [ ] After a purge, no notification log and no template row of the tenant remains, so no recipient e-mail of the tenant's customers or staff is kept.
- [ ] The global default templates and the platform-scoped Billing templates (`tenant_id IS NULL`) are untouched and keep working for every other tenant.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `purge-notification-tenant-data.use-case.spec.ts` (in-memory kit and eraser, as the staff spec): `walks_logs_then_templates_and_loops_each_to_zero` (counts per table, the event's `correlationId`); `a_row_appearing_after_the_tables_were_emptied_triggers_a_second_verify_pass`; `still_non_empty_after_the_verify_cap_throws_eraser_exhausted`; `a_completed_replay_returns_replayed_with_the_original_counts`; `a_failure_propagates_and_a_rerun_resumes`
  - [ ] same spec, **negative guarantee, pinned:** `publishes_nothing_but_the_kits_continuation_and_completion_envelopes`
  - [ ] **Negative guarantee, pinned:** `typeorm-notification-tenant-eraser.repository.spec.ts`: `delegates_both_tables_to_deleteTenantRowsBatch_for_schema_notification` (the shared statement filters `"tenant_id" = $1`, which never matches a `NULL`); `rejects_a_table_outside_the_list`; `hasRows_reports_true_and_false`
  - [ ] `tenant-purge-notification.handler.spec.ts`: `subscribes_only_to_TenantPurgeRequested_with_consumer_purge_tenant_notification_and_skipWhenSuspended_false` (literal); `calls_exactly_one_use_case_and_passes_event_correlationId_and_reason`; `accepts_the_parsed_json_envelope_and_refuses_the_root_event`; `rethrows_a_transient_error_with_the_NOTIFICATION_prefix`
- Integration (real Postgres):
  - [ ] `purge-notification-tenant-data.use-case.integration.spec.ts`: seed at least 1,100 logs (three batches at the kit's 500) and a full per-locale tenant template copy; **before the run assert both a global default and a platform-scoped (`tenant_id IS NULL`, `PLATFORM_SCOPED_TEMPLATE_KEYS`) template exist and take a snapshot of every `tenant_id IS NULL` row (id, key, channel, locale, subject, a hash of the body)**; run; the tenant's tables hold nothing, the stored counts equal what was seeded, **the snapshot is identical after the run and the real lookups `findAllDefaults()` and `findPlatformTemplate()` still return those templates** (reviewer-accepted: a count alone can pass when one row is removed and another added); `a_second_run_preserves_the_original_result_and_deletes_nothing`
  - [ ] same spec, negative guarantee (`useRealOutbox`, `findOutboxRows`): `purging_creates_no_business_event_and_never_touches_another_tenants_outbox_rows`
  - [ ] same spec, resume: `a_failure_after_committed_batches_resumes_and_completes_with_consistent_counts`
  - [ ] `typeorm-notification-tenant-eraser.repository.integration.spec.ts`: `schema_completeness_every_notification_table_is_in_the_list_or_the_explicit_kept_list`; `every_notification_table_with_a_tenant_id_column_is_in_the_list` (`notification_templates.tenant_id` is nullable, so the guard also asserts the `NULL`-preserving filter); `no_foreign_key_into_or_out_of_the_notification_schema` (from `pg_constraint`); `no_trigger_or_rule_on_a_notification_table_blocks_the_delete` (from `pg_trigger` / `pg_rewrite`)
  - [ ] `tenant-purge-notification.handler.integration.spec.ts`: `delivering_through_the_registered_subscription_runs_the_real_use_case_and_publishes_the_NOTIFICATION_completion` (mutation-checked: removing the explicit `@Inject` fails it)
- Tenant isolation:
  - [ ] `purge-notification-tenant-data.use-case.integration.spec.ts`: `purging_tenant_A_leaves_tenant_Bs_logs_and_templates_intact`
- E2E: none — covered by the S24 spanning test
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean, `pnpm architecture-check` clean (handler-name uniqueness, literal `{ skipWhenSuspended }`, `global-module-export-pairing`)
- [ ] Post-merge live check (cannot run before the merge: it adds a consumer): the PR is opened with `--label infra-app-mix-ok`; after merge dispatch `foundation-deploy.yml` with `apply=true` from `main`, approve both Environments, then confirm `gcloud pubsub subscriptions get-iam-policy` on the new `purge-tenant-notification` subscription and its `-dlq` in staging and production

**Resolved during story-discovery (2026-12-24):**
- **Pattern:** Port + Adapter (`INotificationTenantEraser` + `TypeOrmNotificationTenantEraserRepository`) around the S04 kit, ordered table list as data in `domain/`. Force: S06–S09's shape, so every participant is added the same way and a new `notification` table is one array entry (the completeness guard fails until then); the use case never touches SQL.
- **Decisions:** 1. Own `NotificationPurgeModule` imported by `AppModule` only, not `notification.module.ts` (decided by: evidence, `staff-purge.module.ts`, `loyalty-purge.module.ts`). 2. One port with a table-shaped `deleteBatch`/`hasRows`, reusing `deleteTenantRowsBatch` unchanged (decided by: evidence, S08 adapter; reviewer agreed). 3. `NULL`-tenant templates (global defaults and the 17 platform rows) are protected by the `tenant_id = $1` filter, not by extra code, and pinned by a row snapshot plus the real lookups (reviewer-accepted). 4. No lock (`docs/LOCK_CATALOG.md` unchanged), no migration, no index (both tables already have a `tenant_id` index). 5. The late-event note's "S21 adds" is corrected: S21 is done, and `tenant-purge-notification.handler.ts` is exempt from the suspension-declarations spec by its filename pattern. 6. The Foundation apply is post-merge (new consumer), as S09.
- **Design review:** `INotificationTenantEraser` → `TypeOrmNotificationTenantEraserRepository` · second adapter `InMemoryNotificationTenantEraserRepository` · provided by `NotificationPurgeModule` (`useClass`) · likely next changes: a new notification table → one list entry; another tenant-less table → one more adapter branch (as loyalty's log). Load: n/a, 500-row batches through the kit.
- **Out of scope / Non-goals:** HTTP surface, web, any notification domain event, S21's handler guards (done), kit tuning (S25).
- **Independent review:** Codex, 1 round · VERDICT: BLOCKED_NEEDS_DECISION (critical=0, important=1, minor=0; no decision was actually needed) · the one Important finding accepted and reflected (snapshot and real lookups instead of a count); the reviewer reported its own review incomplete (no FK/trigger live check, exhaustive caller and history review not done), so those stay under Not verified.
- **Not verified:** that `pnpm architecture-check` accepts `NotificationPurgeModule` and the harness change without an `architecture-policy.json` entry; that the notification harness resolves the purge kit's providers next to `PlatformModule`/`StaffModule`; that the integration database holds migration-seeded `NULL`-tenant rows (the test asserts it before the run, seeding with `withPlatformScope()` if not); that no FK or trigger enters or leaves the schema (grep of the migrations found none; the integration guard checks the live catalog).

---

### M27-S11 — PROVIDER participant: cancel open charges at the payment provider, keep the provider customer (UC-132) ✅ Done

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (PROVIDER row), `docs/discovery/tenant-purge/tenant-purge.md` decisions 6, 8, 12 and 18, CAND-03 and CAND-05, `docs/USE_CASES.md` UC-132 A3 and A7, `docs/ENGINEERING_RULES_BACKEND.md` § Transactions (no cross-service I/O inside `txManager.run()`) and § Event Handlers, `docs/LOCK_CATALOG.md` § Billing locks (B-C1), `docs/ASAAS_PROVIDER.md`, `docs/OBSERVABILITY_STRATEGY.md` § 7. Dashboards, alerts and uptime checks
**Dependencies:** M27-S02, M27-S03 (the denial), M27-S03b (the Billing-job exclusion, reconcile included, that this story's retry design depends on), M27-S04, M27-S15
**Pattern:** Reuse the existing `ProviderChargeCancellationService` (the provider side of cancelling charges, shared by the status sweep and the cancel paths) behind the S04 kit; bounded persistent retries via the work record.

**Description:**
PROVIDER cancels every open charge of the tenant at the payment provider (Asaas today, Stripe later) and **keeps** the provider customer, the paid payments and the NFS-e (fiscal retention; the provider is a data processor, disclosed in the M26-S39 privacy text). S12 clears links while retaining the provider IDs needed for reconciliation (`billing_accounts.provider_customer_id`, `charges.provider_charge_id`), which is why the step needs no ordering against the BILLING step (S12) (decision 12). The step lives in the **Billing** context (it needs the `BillingProviderRegistryPort`), in its own handler and use case distinct from S12's.

**The mechanism that already exists, and what it does not do.** `ProviderChargeCancellationService.execute({ tenantId, chargeIds, correlationId })` cancels at the provider the charges the **caller** already cancelled locally and flagged `provider_cancel_pending` in its own transaction; it runs outside any transaction (except the last short one clearing the flag, B-C1), never throws, and returns `{ cancelled, paid, leftFlagged, skipped }`. A charge it could not cancel stays flagged and **reconcile (M26-S07) retries it** — but S03b excludes a purging tenant from every Billing job, reconcile included, so for a purge nothing else will retry. This story therefore owns the retry. (A discrepancy between the service's contract and the purge, found while drafting; see the final report.)

**Use case steps (the contract; locked at discovery 2026-12-24, replaces the first draft of steps 2-5):**
1. Run through the kit: `TenantPurgeWorkService.execute({ participant: 'PROVIDER', phase: { kind: 'REQUESTED', reason }, work })` (admission, durable replay, lease, 40 s budget, completion event), like `PurgeBillingTenantDataUseCase`. `CONSUMER_NAME = 'purge-tenant-provider'`.
2. **Durable state** is the work row's checkpoint `{ completedPasses, afterId, notBefore, startedAt, found, paymentUnverifiedIds }` (fixed size, no per-charge map). The first delivery saves `startedAt` and `found` (the size of the unresolved set) once. A pass counts only when it is **complete**: `completedPasses` rises at the end of a pass, never at its start, so a crash or a continuation cannot use up an attempt without a call.
3. **A pass** walks the tenant's unresolved charges in keyset pages (`afterId`, ordered by id, page size 50) and saves the checkpoint after each charge. Per charge: (a) an open charge is cancelled locally in one short `txManager.run` in lock order B-R1 (`loadSubscriptionForUpdate`) then the batched B-C1 (`lockOpenCharges` + `cancelLocally`, saves inline); B-C1 alone would deadlock against `ApplyChargeFactService` (`docs/LOCK_CATALOG.md` B-C1 Level); (b) a TD64 ambiguous creation goes to `AmbiguousCreationResolverService.resolve` (never `createCharge`); a `RESOLVED` creation is then flagged and put through the cancel path of (c) once more (user decision 2026-12-24), because the resolver stores a paid invoice with no flag and discards its own cancel's local failure, so the purge applies the payment or rethrows the error itself; (c) a flagged charge goes to `ProviderChargeCancellationService.execute({ chargeIds: [id] })` outside any transaction; (d) the persisted state is re-read: a charge is resolved only when the flag is cleared or the charge is `PAID`. The service's outcome label never decides resolution. A subscription whose merchant profile has no adapter is unresolved at once, with no calls. Three consecutive `UNAVAILABLE` outcomes end the pass early (the provider is down) and count it as complete.
4. **Retry:** at most `PURGE_PROVIDER_MAX_ATTEMPTS = 5` complete passes (code constants in `billing-constants.ts`, not env vars: user decision 2026-12-24). Before pass n+1: `notBefore = now + PURGE_PROVIDER_RETRY_DELAY_MS * 2^(n-1)` (2, 4, 8, 16 s). A wait is in-process, clamped to `remainingMs`, with `renewLease`; when the wait would exceed the remaining budget the delivery ends with `session.continueWith(checkpoint)` and the next delivery (fresh 40 s, at least the 16 s maximum wait) resumes at the same pass and `afterId`. A delivery makes at least one provider call before it may continue. Only `UNAVAILABLE` and the resolver's `WAITING` are retried in later passes; a refusal such as `NOT_CANCELLABLE` is attempted again only because the pass re-reads the set (at most 5 calls). The number of deliveries is finite: at most about 5 x ceil(unresolved / 5).
5. **Payment verification:** a charge the provider says is paid counts as paid only when the persisted charge is `PAID` after `ApplyChargeFactService`. An `ILLEGAL` or unapplied fact leaves the charge flagged, adds its id to `paymentUnverifiedIds` (kept to 50 ids) and writes one `billing_purge_payment_unverified` log line (opaque charge id, no PII). Nothing instructs a cancellation or refund before the operator reconciles; a verified late payment is recorded with the S03b log and manual return, without reactivation.
6. **Completion:** after the last pass (or when the set is empty): `session.setCount` once per key, from durable facts only: `found`, `paid` (the payments this step recorded, counted in the checkpoint from the settler's `PAID` outcome and recovered from the in-flight charge after a crash; not `paid_at >= startedAt`, because a provider's payment time can precede the step), `unresolved` (the set re-read) and `cancelled = found - unresolved - paid`. `setCount` assigns an absolute value, so a replay or a crash before finalize cannot double a count. With `unresolved > 0` return metadata `{ warning: 'OPEN_CHARGES_NOT_CANCELLED', chargeIds` (first 100 local ids)`, totalUnresolved, paymentUnverifiedIds, totalPaymentUnverified }` (the checkpoint tracks up to 150 distinct unverified charges so the total is exact across passes and a changing set; the first 50 ids are listed; beyond 150 the metadata adds `totalPaymentUnverifiedIsLowerBound: true`), log `billing_purge_provider_incomplete` once (fixed fields `event`, `tenant_id`, `purge_job_id`, the counts; no PII) and complete **without throwing**: a stuck provider never holds the erasure (decision 18, UC-132 A3). The ids beyond the first 100 are recovered by the same tenant-scoped unresolved query (the rows are fiscal and stay); the runbook says so. With `unresolved = 0` complete clean (no `metadata.warning`).
7. A failure that is not a provider failure (a database error, the local cancel transaction) propagates and is prefixed `[PROVIDER]` by the handler; a permanent one is recorded on the job by the kit (S15).

**What this step does not touch:** the provider customer is not deleted; `revokeAutoBilling` is not called (auto-billing is M29, not built); no refund; no tenant data is deleted, so no batch loop applies.

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none. The retry count and delay are code constants (no env var, no Terraform change). One new Pub/Sub subscription (`purge-tenant-provider` on `TenantPurgeRequested`): catalog line regenerated, PR labelled `infra-app-mix-ok`, **post-merge: apply Foundation** (dispatch `foundation-deploy.yml` apply=true from `main`, approve both Environments, check the new subscription and its `-dlq` IAM in staging and prod; the live check runs after the merge).

**Transaction and network I/O placement:** the local cancel is one short `txManager.run()` with no I/O; every provider call and every wait is outside any transaction. The `transactional-io` detector must stay green.

**Files to create/modify (locked at discovery, 2026-12-24; nearest sibling read: M27-S12, commit 2a6d83ee7):**
- `apps/backend/src/contexts/billing/application/use-cases/purge-provider-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`, `.lock.integration.spec.ts`) (create; `PurgeProviderTenantDataUseCaseInput` / `…Result`)
- `apps/backend/src/contexts/billing/infrastructure/events/tenant-purge-provider.handler.ts` (+ `.spec.ts`, `.integration.spec.ts`) (create; `TenantPurgeProviderHandler`, `TenantPurgeRequested` only, literal `{ skipWhenSuspended: false }`)
- `apps/backend/src/contexts/billing/billing-purge.module.ts` (modify: register the use case and the handler)
- `apps/backend/src/contexts/billing/application/services/provider-charge-cancellation.service.ts` (+ `.spec.ts`) (modify: `outcomes: { chargeId, outcome, reason? }[]` on the result; a non-provider error becomes `LOCAL_ERROR` carrying the error, counted as `leftFlagged` for the six existing callers; `settlePaid` returns `LEFT_FLAGGED` or `PAID_UNAPPLIED` when `ApplyChargeFactService` says `ILLEGAL`)
- `apps/backend/src/contexts/billing/application/ports/charge-repository.port.ts`, `infrastructure/repositories/typeorm-charge.repository.ts` and `typeorm-charge.purge-queries.ts` (+ `typeorm-charge.repository.purge-unresolved.integration.spec.ts`), `apps/backend/src/test/repositories/billing/in-memory-charge.repository.ts` (+ spec) (modify: `listPurgeUnresolvedByTenant(tenantId, afterId, limit)` = open, `CANCELED` + `provider_cancel_pending`, and `CANCELED` + creation `PENDING` + no provider id + last attempt set (the `IDX_billing_charges_ambiguous_creation` predicate); tenant-scoped, served by `IDX_billing_charges_history`. `countPaidSince` was dropped at implementation: `paid` is counted in the checkpoint)
- `apps/backend/src/contexts/billing/domain/billing-constants.ts` (modify: `PURGE_PROVIDER_MAX_ATTEMPTS`, `PURGE_PROVIDER_RETRY_DELAY_MS`, page size, list caps)
- `apps/backend/src/shared/purge/tenant-purge-work.types.ts`, `tenant-purge-work.session.ts` (+ `tenant-purge-work.service.spec.ts`, `.integration.spec.ts`) (modify: `setCount(key, n)` on the session, additive, user decision 2026-12-24)
- `apps/backend/src/contexts/billing/infrastructure/providers/fake-billing.provider.ts` (+ spec) (modify: a persistent failure mode, `failNextCall` is one-shot)
- Added during implementation (user decision 2026-12-25, same PR): `apps/backend/src/shared/utils/resilient-dispatchers.ts` (+ `.spec.ts`, `.bulkhead.spec.ts`) (modify: `createResilientDispatchers({ maxConnections, connectTimeoutMs, retry })` builds one agent per client, so a provider's connection cap, its bulkhead, and its retry numbers belong to it alone; the GET and POST error-code sets stay fixed; `DEFAULT_RESILIENT_DISPATCHERS` keeps the uncapped behaviour of OpenRouter and Turnstile), `shared/utils/fetch-and-parse-json.ts` (modify: uses the default pair), `billing/infrastructure/providers/asaas-http.client.ts` (+ spec) (modify: `ASAAS_MAX_CONNECTIONS = 40`, below Asaas's 50 concurrent GETs, per instance); new specs `purge-provider-charge-settler.service.spec.ts` and extended `purge-provider-checkpoint.spec.ts`
- Added during implementation (user decision 2026-12-25, same PR): the `adapters/` folders go, because `infrastructure/` is flat (`docs/ARCHITECTURE.md`): `billing/infrastructure/cross-context/billing-tenant-access.adapter.ts` (class `BillingTenantAccessAdapter`, owner first like `platform-tenant-settings.adapter.ts`), `notification/infrastructure/localization/json-localization.adapter.ts`, `platform/infrastructure/frontend-revalidation/` and `platform/infrastructure/package-template-catalogue/`
- `apps/backend/src/test/utils/billing-integration-app.ts`, `apps/backend/src/test/utils/seed-billing-tenant.ts` (modify: boot the PROVIDER step; seed open, flagged and ambiguous charges)
- `apps/backend/src/shared/infrastructure/event-bus/event-handler-suspension-declarations.spec.ts` (modify: the new `subscribe()`)
- `infra/terraform/pubsub-catalog.json` (modify, regenerated)
- `docs/LOCK_CATALOG.md` (modify: B-R1 → B-C1 taker from the purge, § 3.1 row for the concurrency test), `docs/OBSERVABILITY_STRATEGY.md` (modify: `billing_purge_provider_incomplete` and `billing_purge_payment_unverified` planned → built), `docs/BOUNDED_CONTEXTS.md` (participant built), `docs/RUNBOOKS.md` § Purge (modify: ids beyond 100 come from the unresolved query), `docs/discovery/tenant-purge/tenant-purge.md` (§8 item 10 resolved)
- Verify-only: the six other callers of `ProviderChargeCancellationService` (`cancel-subscription`, `retry-provider-charge-cancel`, `set-tenant-exempt`, `sweep-one-subscription`, `provider-charge-reissue`, `ambiguous-creation-resolver`; specs rerun), `apps/backend/src/app.module.ts` (already imports `BillingPurgeModule`), `docs/DOMAIN_EVENTS.md` (PROVIDER metadata wording)

**Acceptance criteria — product:**
- [ ] After a clean PROVIDER completion, no charge of the tenant is left open at the provider; the provider customer, paid payments and NFS-e are untouched and Ikaro still holds the opaque ids.
- [ ] When the provider cannot be reached after the configured attempts, the purge is **not blocked**: the step completes with a warning, the operator is alerted and cancels the charges by hand (decision 18, an explicit product choice: a stuck provider must not hold the tenant's erasure hostage).
- [ ] A charge paid at the provider while the purge runs is recorded as paid (never lost), the purge continues, and an alert tells the operator; Ikaro does not refund.

**Acceptance criteria — technical:**
- Unit (`purge-provider-tenant-data.use-case.spec.ts`, in-memory ports, fake provider):
  - [ ] All charges cancelled on the first pass: one completion, no warning, counts `{ found, cancelled, paid: 0, unresolved: 0 }` match
  - [ ] Cancel fails twice then succeeds: exactly 3 complete passes, completes clean; fails always: exactly 5 passes, completes with `metadata.warning = 'OPEN_CHARGES_NOT_CANCELLED'`, the charge ids and `totalUnresolved`, one `billing_purge_provider_incomplete` line, **no throw**
  - [ ] Provider paid and applied counts once; duplicate fact with a matching payment; `ILLEGAL`; charge missing; provider-paid but local-unpaid stays unresolved in `paymentUnverifiedIds` with one `billing_purge_payment_unverified` line and no cancel or refund instruction
  - [ ] Empty unresolved set completes with no provider call; ambiguous creation resolved, `WAITING` retried, expired lease, missing adapter (unresolved at once, no calls), database error propagates, a replay preserves the warning and does not retry externally
  - [ ] Interrupted pass resumes at `afterId`: more unresolved failing charges than one 40 s delivery can attempt; every id gets each attempt, none starves, the delivery count is finite
  - [ ] Crash windows: after saving the pass boundary and before any call, after a provider result and before the checkpoint save, and after the local commit; a pass that never made a call does not consume an attempt, no confirmed charge is lost or counted twice
  - [ ] A wait longer than the remaining budget ends as `CONTINUED` and the next delivery resumes at the same pass; three consecutive `UNAVAILABLE` end the pass early; a duplicate delivery never resets `completedPasses`
  - [ ] More than 100 unresolved charges and more than 50 unverified payments: the lists are cut, the totals are exact, completion is a warning and not a failure, and the worst-case result stays under the 16 KB cap
  - [ ] **Negative guarantee, pinned:** the use case never deletes a charge, the billing account or the provider customer, never calls `revokeAutoBilling`, and never calls the provider while a transaction is active (the spec asserts the transaction state at each provider call)
  - [ ] An ordinary open charge that a provider call created and stored with a payment link in the window between the fresh pre-check and the claim (S03d's accepted case) is cancelled at the provider like any open charge, and its `ChargeIssued` e-mail is stopped by S21's guard on the `charge-issued` handler
  - [ ] A non-provider failure (the local cancel transaction fails) propagates with `[PROVIDER]`
- Unit, other files:
  - [ ] `tenant-purge-provider.handler.spec.ts`: subscribes only to `TenantPurgeRequested`, literal `{ skipWhenSuspended: false }`, one use case, passes `event.correlationId`, prefixes `[PROVIDER]`, rethrows
  - [ ] `provider-charge-cancellation.service.spec.ts`: the outcome list; `LOCAL_ERROR` versus `LEFT_FLAGGED`; `ILLEGAL` is not reported as `PAID`; the six existing callers' specs stay green
  - [ ] `tenant-purge-work.session` / `.service` specs: `setCount` assigns an absolute value, survives a continuation and a replay, and rejects a negative or non-integer value
  - [ ] `in-memory-charge.repository.spec.ts` and the fake provider spec: the same predicate as the Postgres query; the persistent failure mode
- Integration (real Postgres, fake provider; `purge-provider-tenant-data.use-case.integration.spec.ts`):
  - [ ] Seed a subscription with an open `PERIOD` charge and an open `RECOVERY` charge both created at the provider; run; both are `CANCELED` locally, the provider shows them cancelled, the flag is cleared, the charge rows still exist
  - [ ] On persistent outage the unresolved ids are recorded and the alert line is written; replaying the completed step preserves the warning and does not retry externally
  - [ ] A subscription already marked `purge_requested_at` (the real state during the step) does not stop the step from reading and cancelling its own charges
  - [ ] `typeorm-charge.repository.purge-unresolved.integration.spec.ts`: `listPurgeUnresolvedByTenant` returns open, flagged and attempted-ambiguous charges, and not a never-attempted cancelled charge, a paid charge or another tenant's; keyset paging by id
  - [ ] `tenant-purge-provider.handler.integration.spec.ts`: a published `TenantPurgeRequested` reaches the handler and the step completes
  - [ ] **Concurrency, own tenant, mutation-checked** (`purge-provider-tenant-data.use-case.lock.integration.spec.ts`): a webhook payment (`ApplyChargeFactService`) landing between the open-charge read and the lock leaves that charge uncancelled and counted paid; mutation: drop the B-R1 take and the test fails
- Tenant isolation:
  - [ ] Two tenants with open charges; purging A cancels only A's charges and never calls the provider for B, whose rows and flags are unchanged
- E2E: none: covered by the S24 spanning test (the fake provider)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-24):**
- **Pattern:** participant kit + reuse of `ProviderChargeCancellationService` and `AmbiguousCreationResolverService`, no new abstraction — force: the kit already gives admission, lease, replay, budget and completion publishing, and the service is the one provider-cancel path.
- **Decisions:** 1. Retry state is one fixed-size checkpoint with a durable page cursor and a pass counter, not per-charge `unknownOutcomes` (decided by: user, 2026-12-24; reviewer Critical: the 8 KB cap would fail the job on overflow, against decision 18). 2. Retry count and delay are code constants, not env vars (decided by: user). 3. `session.setCount` (absolute, idempotent) on the kit; counts are assigned once at completion (`found` and `paid` from the checkpoint, `unresolved` re-read from the database, `cancelled` as the remainder; deviation found at implementation: `paid` cannot come from `countPaidSince(startedAt)`, because the provider reports a payment time that can precede the step, and Asaas reports a date with no time, so a payment this step recorded would be miscounted as cancelled) and the keys are `found`, `cancelled`, `paid`, `unresolved` (`skipped` is dropped, it is not derivable) (decided by: user chose a kit session method; `setCount` instead of `addCount` and the derivation are reviewer-accepted for crash safety). 4. Local cancel takes B-R1 then batched B-C1; B-C1 alone would deadlock against `ApplyChargeFactService` (evidence: `docs/LOCK_CATALOG.md` B-C1 Level). 5. Transport retry stays in the provider client (per provider); the purge retry stays in the use case (decided by: user question, 2026-12-24). 6. A provider outage completes with a warning, never throws (decision 18, UC-132 A3).
- **Design review:** `listPurgeUnresolvedByTenant` on the existing `IChargeRepository` (adapters `TypeOrmChargeRepository`, `InMemoryChargeRepository`, token `CHARGE_REPOSITORY`); likely next changes: Stripe (M28) = no file here (the registry resolves by merchant profile key); auto-billing revoke (M29) = one call and one test. Rejected: per-charge `unknownOutcomes`; a retry inside the provider client (multiplies the other retry layers and cannot see the purge budget).
- **Out of scope / Non-goals:** `revokeAutoBilling`, deleting the provider customer, refunds, the alert policy (S23), manual provider reconciliation (runbook), a DELETE retry at the transport level.
- **Independent review:** Codex, 2 rounds, round 1 `BLOCKED_NEEDS_DECISION` (1 Critical, 1 Important, both accepted; incomplete by its own account), round 2 `CHANGES_REQUESTED` (2 Critical, 3 Important, all accepted and reworked above); no third round (ceiling).
- **Not verified:** whether the Asaas adapter can throw a non-`ProviderRequestError` for a provider-side failure (response parsing); the exact wording to edit in `docs/OBSERVABILITY_STRATEGY.md` and `docs/DOMAIN_EVENTS.md`; the cost of the tenant query on a very large charge history (bounded per tenant).

---

### M27-S12 — BILLING participant: anonymise the billing account and erase the registration, keep the fiscal rows (UC-132) ✅ Done

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (BILLING row), `docs/discovery/tenant-purge/tenant-purge.md` decisions 6, 11, 13, 20 and CAND-03, `docs/DATABASE_SCHEMA.md` § Schema: `billing` (`billing_accounts`, `signup_registrations`, `provider_events`, `operator_audit`), `docs/DATA_RETENTION_AND_PRIVACY.md` § Billing, `docs/LOCK_CATALOG.md` § Billing locks (B-I1 alone; the B-R1 → B-J1 ladder), `docs/ENGINEERING_RULES_BACKEND.md` § Transactions and § Event Handlers, `docs/USE_CASES.md` UC-127 A3 (trial eligibility)
**Dependencies:** M27-S01 (the `DELETE_TENANT` audit action), M27-S02, M27-S04, M27-S15
**Pattern:** Participant kit (S04 `TenantPurgeWorkService`) + Port/Adapter (`IBillingTenantEraser`, raw SQL adapter), exactly the shape of S06–S10; anonymise in place instead of deleting where a fiscal row must survive.

**Description:**
BILLING erases the personal data Billing holds, keeps what tax law requires, and **frees trial eligibility for every purge reason** (decision 11). It runs on `TenantPurgeRequested` like the other participants, in Billing, as a handler distinct from S11's. Note the timing: `subscriptions.purge_requested_at` is **already set** when the job is created (S13, decision 13), so this step does not set it, and the column means "a purge started or finished", never "erasure finished" (that is job `COMPLETED`).

**What it does, table by table (columns verified in the migrations, 2026-12-14):**
- **`signup_registrations`:** delete `WHERE tenant_id = $1`. The row holds `google_sub`, `tax_id_type`, `tax_id` and the accepted terms; deleting it, together with clearing the tax id on `billing_accounts` below, frees the trial-farming rules (UC-127 A3: same Google `sub`, same CPF/CNPJ) so the same person can start a new trial after any purge. The farming window this opens is an accepted risk (decision 11). `tenant_id` is nullable and unique on this table; rows of a registration that never completed have no tenant and are out of scope.
- **`provider_events`: kept (decided 2026-12-14).** The webhook idempotency inbox (`provider`, `event_id`, `event_type`, timestamps) holds **no personal data**, is opaque-id evidence tied to the kept charges, already has its own 30-day retention job (`cron-billing-provider-events-purge`, UC-114 A6), and erasing it would weaken webhook dedupe for a late provider retry. The BILLING step does not touch it; a spec pins that (negative guarantee below).
- **`billing_accounts`:** **anonymise in place** (one row per tenant, kept because charges and the provider ids hang off it): set to NULL `tax_id_type`, `tax_id`, `legal_name`, `billing_email`, `address`, `auto_billing_label` and `terms_accepted_by` (the signing admin's e-mail, which the data map's older list missed along with `auto_billing_label`); all of them are nullable. **Kept:** `id`, `tenant_id`, `provider`, `provider_customer_id` (opaque), `auto_billing`, `auto_billing_status`, `terms_version`, `terms_accepted_at`. Clearing `tax_id` also removes the row from the partial `tax_id` index the trial-farming lookup uses.
- **`operator_audit`:** set `payload` to `{}` on every row except `DELETE_TENANT`; a `DELETE_TENANT` row is canonicalised to exactly `{"reason":"OPERATOR_REQUEST"}` (decided at discovery: the retained evidence never depends on the writer; S17 inserts the fixed code, this step makes sure a row written any other way keeps nothing else). Only rows whose payload differs are updated. Keep actor, action, tenant, row ID and time. A `RETRY_PURGE` row is already inserted as `{}` (S15).
- **Retained (charge URLs scrubbed):** `subscriptions`, `subscription_items`, `charges`, `charge_lines` (and `charge_tax_lines` once M28 creates it), `provider_events` (`tenant_id` is `NOT NULL` there, so the schema-completeness guard lists it explicitly as kept), `tenant_purge_jobs` and `tenant_purge_steps`. Fiscal retention years are unknown (the accountant, discovery §8 item 1): kept indefinitely until known.

**Idempotence and the "final count".** Deleting is naturally idempotent; the anonymisation updates only rows that still need it (`WHERE tenant_id = $1 AND (tax_id IS NOT NULL OR … )`, and `payload <> '{}'::jsonb AND action <> 'DELETE_TENANT'`), so a rerun updates 0 rows. The final count is the number of rows still needing deletion or anonymisation (0). Rows are few per tenant (one account, a handful of audit rows), so these are single short statements; `charges` and `signup_registrations` go through `BatchEraser` (S04). `provider_events` is not touched at all.

**Locking (corrected at discovery).** The kit runs every batch inside one transaction that already holds **P-K1** (the work row); the adapter's statement joins it. The step therefore takes **no explicit B-I1, B-R1, B-C1 or B-J1**: each batch is a single `UPDATE`/`DELETE` that takes its implicit row locks after P-K1. No cycle: no Billing path holds a billing row lock and then waits for P-K1 (admission reads the job without a lock; the coordinator records the step in a separate transaction under B-J1 after the outbox relays the completion). A manager identity save holding B-I1 makes the anonymisation wait and then win. The `charges` batch locks several rows, which S11 also locks (`findByIdsForUpdate`, `ORDER BY id`), so it selects its ids `ORDER BY id LIMIT $2 FOR UPDATE` in a CTE and updates `FROM` it, in the same deterministic order, and bumps `charges.version` (B-C1's second line of defence: a stale optimistic `save()` fails instead of putting a link back). `docs/LOCK_CATALOG.md` (lines naming "B-I1 alone" for the purge, B-I1 Level, B-J1 Level, P-K1 Level, § 3.1) is corrected in the same change.

**Backend use case steps (the kit does admission, durable replay, lease, time budget and publishes `TenantPurgeContextCompleted` with the per-table counts, like `PurgeNotificationTenantDataUseCase`):**
1. `TenantPurgeWorkService.execute({ participant: 'BILLING', phase: { kind: 'REQUESTED', reason }, work })`.
2. `work(session)`: up to 3 passes (`BILLING_VERIFY_MAX_PASSES`) over `BILLING_PURGE_TABLES = ['signup_registrations','billing_accounts','operator_audit','charges']`, each by `session.eraseTable(table, (limit) => eraser.eraseBatch(tenantId, table, limit))` (a delete for `signup_registrations`, a batched `UPDATE … WHERE <still needs it>` for the other three; a batch returning 0 ends the table), then `eraser.hasPendingWork` per table; still pending after the last pass → `TenantPurgeEraserExhaustedError`.
3. Counts keys are the four table names. Failures propagate with `[BILLING]` (`TenantPurgeParticipantHandler`).
4. **No domain event** besides the completion (no `SubscriptionCancelled`, no e-mail).

**Backend HTTP surface:** none.
**New migration / i18n keys / env vars / feature flags:** none (the `DELETE_TENANT` CHECK value is S01's migration).

**Files to create/modify (locked at discovery, 2026-12-24; sibling read: M27-S10, commit 123c95beb):**
- `apps/backend/src/contexts/billing/domain/billing-purge-tables.ts` (create — the closed list)
- `apps/backend/src/contexts/billing/application/ports/billing-tenant-eraser.port.ts` (create — `IBillingTenantEraser { eraseBatch(tenantId, table, limit); hasPendingWork(tenantId, table) }`, `BILLING_TENANT_ERASER`)
- `apps/backend/src/contexts/billing/application/use-cases/purge-billing-tenant-data.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (create; `CONSUMER_NAME = 'purge-tenant-billing'`)
- `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-billing-tenant-eraser.repository.ts` (+ `.spec.ts`, `.integration.spec.ts`) (create; reuses `deleteTenantRowsBatch` for the delete)
- `apps/backend/src/contexts/billing/infrastructure/events/tenant-purge-billing.handler.ts` (+ `.spec.ts`, `.integration.spec.ts`) (create — `TenantPurgeBillingHandler`, `TenantPurgeRequested` only, literal `{ skipWhenSuspended: false }`)
- `apps/backend/src/contexts/billing/billing-purge.module.ts` (create — imported by `AppModule` only; **not** `billing.module.ts`, which stays unmodified: its test apps do not provide the purge kit)
- `apps/backend/src/app.module.ts`, `apps/backend/eslint.config.js` (raw-SQL file list), the `event-handler-suspension-declarations.spec.ts` (locate by grep) (modify)
- `infra/terraform/pubsub-catalog.json` (modify, regenerated: new consumer on `TenantPurgeRequested`; the PR needs `infra-app-mix-ok`; **post-merge: apply Foundation** (dispatch `foundation-deploy.yml` apply=true from `main`, approve both Environments, check the new subscription and its `-dlq` IAM in staging and prod))
- `apps/backend/src/test/repositories/billing/in-memory-billing-tenant-eraser.repository.ts` (create); `apps/backend/src/test/utils/seed-billing-tenant.ts` (create — seed and count helpers); `apps/backend/src/test/utils/billing-integration-app.ts` (modify — boot `BillingPurgeModule` and the in-memory validator; the kit module is already imported); reuse the billing builders
- `docs/LOCK_CATALOG.md` (modify — see Locking, plus a § 3.1 row for the concurrency tests), `docs/DATABASE_SCHEMA.md`, `docs/BOUNDED_CONTEXTS.md` (modify — participant built, like S10)
- Verify-only: `docs/DATA_RETENTION_AND_PRIVACY.md` (line 83 already lists `terms_accepted_by` and `auto_billing_label`), `docs/DOMAIN_EVENTS.md`, `domain/operator-audit.ts` and `typeorm-operator-audit.mapper.ts` (already reconstitute from `{}`, specced by S01), `application/helpers/charge-fact.ts` (S03b already stores no `receipt_url` for a purging tenant)

**Acceptance criteria — product:**
- [ ] After a purge, the tenant's billing identity is gone: no tax id, legal name, billing e-mail, address, auto-billing label or terms-signer e-mail remains; the signup registration is deleted; the same person can start a new trial (same Google account, same tax id).
- [ ] Every charge, charge line, subscription and item survives (fiscal), with the opaque provider ids only; the operator audit rows survive with their payload blanked, except the `DELETE_TENANT` row, which keeps only the fixed reason code `OPERATOR_REQUEST`.
- [ ] Open item carried (named, not assumed): the fiscal retention years (accountant).
- [ ] `provider_events` rows of the tenant survive the purge unchanged (kept by decision).

**Acceptance criteria — technical:**
- Unit:
  - [ ] `purge-billing-tenant-data.use-case.spec.ts`: runs the four targets in order, completes with the four counts and `correlationId`; a completed redelivery replays the original result
  - [ ] same: `hasPendingWork` still true after the third pass → `TenantPurgeEraserExhaustedError`
  - [ ] same, **negative guarantee, pinned:** the port exposes only `eraseBatch` and `hasPendingWork` (no method that could delete `subscriptions`, `subscription_items`, `charges`, `charge_lines`, `tenant_purge_jobs`, `tenant_purge_steps` or an `operator_audit` row), asserted on the port surface
  - [ ] `typeorm-billing-tenant-eraser.repository.spec.ts`: each target's statement filters `tenant_id` and respects `limit`; an unknown target throws; `eraseBatch` outside a transaction throws
  - [ ] `tenant-purge-billing.handler.spec.ts`: subscribes only to `TenantPurgeRequested`, literal `{ skipWhenSuspended: false }`, one use case, passes `event.correlationId`, prefixes `[BILLING]`, rethrows
- Integration (real Postgres, real kit; `purge-billing-tenant-data.use-case.integration.spec.ts`):
  - [ ] Seed a tenant with a completed registration, an account with every personal field set, a subscription with items, charges (every link set) with lines, provider events, audit rows (`GRACE` with free text, `RETRY_PURGE`, and `DELETE_TENANT` with free text and an extra field); run; registration gone, account personal columns NULL with provider ids, `auto_billing*`, `terms_version`/`terms_accepted_at` intact, charge links and expiry NULL with fiscal facts, lines, subscription, items, jobs and steps unchanged and `charges.version` +1, every audit payload `{}` except `DELETE_TENANT` = `{"reason":"OPERATOR_REQUEST"}`; a second run updates 0 rows
  - [ ] **Negative guarantee, pinned:** the tenant's `provider_events` rows are byte-for-byte unchanged
  - [ ] More than one batch: more than 500 charges (`PURGE_BATCH_SIZE`) finish with the right count; the adapter spec calls `eraseBatch` with `limit` 1 and with a `limit` larger than the table (the constant is not patchable, only `BatchEraser`'s `batchSize` option)
  - [ ] Trial eligibility: after the step, `GetSignupEligibilityUseCase` (same Google sub) and `ReserveSignupRegistrationUseCase` (same CPF/CNPJ) allow a new trial; an unrelated disqualifying registration still blocks
  - [ ] Late payment: `ApplyChargeFactService` applying PAID to a purged tenant's charge leaves `receipt_url` NULL (the S03b guarantee, pinned from the purge side)
  - [ ] **Schema-completeness guard** (`typeorm-billing-tenant-eraser.repository.integration.spec.ts`, reads `information_schema`): every `billing` table with a `tenant_id` column is erased, anonymised or on the explicit kept list (`subscriptions`, `subscription_items`, `provider_events`, `charge_lines`, `tenant_purge_jobs`, `tenant_purge_steps`; `operator_audit` is anonymised), and `feature_prices`, `feature_price_versions`, `provider_health` are on the explicit exclusion list
  - [ ] **Concurrency, own tenant, mutation-checked** (same file): a holder keeping `chargeRepo.findByIdsForUpdate(ids)` open makes the `charges` batch wait and then scrub the committed row; two batches over overlapping rows in opposite orders do not deadlock (mutation: drop `ORDER BY id`); a manager identity save holding B-I1 makes the anonymisation wait and the anonymised row wins
  - [ ] `tenant-purge-billing.handler.integration.spec.ts`: a published `TenantPurgeRequested` reaches the handler and the step completes
- Tenant isolation:
  - [ ] Two tenants with registrations, accounts, charges, events and audit rows; purging A leaves every row and column of B intact (including B's `tax_id` and audit payloads)
- E2E: none — covered by the S24 spanning test (which also owns the real delete-then-retry free-text assertion, moved there at discovery)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-24):**
- **Pattern:** participant kit + port/adapter, no new abstraction — force: reuse the kit's admission, lease, replay and completion publishing instead of hand-writing them (the original steps 1–3 were the kit's job).
- **Decisions:** 1. `DELETE_TENANT` audit row → canonicalised to `{"reason":"OPERATOR_REQUEST"}` when it differs (decided by: user, 2026-12-24; the reviewer preferred keeping a validated code and stripping the rest, and left it to the owner). 2. The ACs about submitting free text on delete and retry move to S24, because S17 (not built) owns the insertion; S12 proves the step on seeded rows (decided by: user). 3. Separate `BillingPurgeModule`, not `billing.module.ts` (evidence: S06–S10 and `platform-purge.module.ts` comments). 4. No explicit B-I1; the statement joins the kit's P-K1 transaction, `charges` batch locks `ORDER BY id` and bumps `version` (evidence: `tenant-purge-work.session.ts`, LOCK_CATALOG B-C1). 5. `provider_events` kept: columns are `provider, event_id, tenant_id, event_type, received_at, processed_at` only (evidence: `provider-event.entity.ts`). 6. Late-payment URL guarantee already exists (S03b); S12 adds only the integration assertion. 7. The in-flight creation `READY` write is not fenced, but a purge needs ≥ 24 h suspension, so it is not reachable (stated, untested). 8. `SetTenantExemptUseCase` refuses a purge-requested tenant, set and clear, with the existing purge refusal (`assertNotPurging`, UC-134 A1), so a free-text `SET_EXEMPT` audit row cannot land after this step has blanked the audit payloads (decided by: user, 2026-12-24, at PR review round 1; the story had not covered the route). Files: `set-tenant-exempt.use-case.ts` (+ spec, the cancel/reactivate integration spec, the cancel harness and the two operator controller specs that construct it), `docs/USE_CASES.md` UC-137 A4 and UC-134 A1, `docs/API_CONTRACTS.md` (the exempt route's errors).
- **Design review:** `IBillingTenantEraser` → `TypeOrmBillingTenantEraserRepository`, second adapter `InMemoryBillingTenantEraserRepository`, provided by `{ provide: BILLING_TENANT_ERASER, useClass }` in `BillingPurgeModule`; likely next changes: `charge_tax_lines` (M28) = one list entry plus the failing completeness test; a new personal account column = one SQL list plus the seed. Rejected alternative: the existing aggregate repositories (per-row loads, B-R1/B-C1 locks inside the kit transaction, `billing_accounts.save()` rewrites every column).
- **Out of scope / Non-goals:** S11 PROVIDER; S17's insertion of `DELETE_TENANT`; a new fence on the manager identity save (the guard's answer is at most 10 s stale; accepted residual after S03c/S03d dropped in-flight fences); the fiscal retention years (open item with the accountant).
- **Independent review:** Codex, 1 round, VERDICT: BLOCKED_NEEDS_DECISION (0 critical, 1 important accepted: the batch-size test mechanism, fixed above; the one decision went to the user). The review was limited by its own account (it did not check the history, importers or every scenario).
- **Not verified:** the exact path of `event-handler-suspension-declarations.spec.ts`; `docs/DOMAIN_EVENTS.md` BILLING wording; the lock order of `WITH … ORDER BY … LIMIT … FOR UPDATE` feeding an `UPDATE … FROM` (the concurrency test proves it); the identity-save residual race (accepted, untested).

---

### M27-S14 — PLATFORM root step: data, tenant root and slug, last (UC-132, CAND-04) ✅ Done

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-132 (the root phase), UC-134 A1; `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (PLATFORM row); `docs/ENGINEERING_RULES_BACKEND.md` § Transactions, § Event Handlers; `docs/ENGINEERING_RULES_TESTING.md` § Platform tenant cache — adapter boundary and invalidation timing; `docs/DATABASE_SCHEMA.md` § Schema: `platform`
**Dependencies:** M27-S04 (`TenantPurgeParticipantHandler`, `BatchEraser`), M27-S13 (`TenantPurgeRootRequested` is published by the coordinator), M27-S15
**Pattern:** Participant kit (S04) + Repository port extension (`ITenantRepository.delete`); cache invalidation stays in `CachingTenantRepository` behind `CachePort`, best-effort after commit.

**Description:**
Platform is the ninth participant and runs only on `TenantPurgeRootRequested` (not on `TenantPurgeRequested`; nothing is deleted in Platform before the other eight finish, decision 12). `PurgeTenantRootUseCase` deletes, in bounded batches through S04's `BatchEraser`, in FK order: `chatbot_messages`, `chatbot_sessions` (client IP), `lead_form_submission_question_refs`, `lead_form_answers`, `lead_form_submissions`, `lead_form_configs`, `hotsite_configs`; then, in one short transaction, the `tenants` row (the slug is free the moment it commits). `chatbot_provider_balance` is global and is kept. `ITenantRepository` has no delete today (`tenant-repository.port.ts`), so a `delete(tenantId)` method is added to the port, the TypeORM adapter and the in-memory twin; `CachingTenantRepository` invalidates its 60 s `findById` entry best-effort after the commit (`findBySlug` is uncached), and other instances may serve the cached tenant for up to 60 s, accepted (decision 23: the access check answers the denied `purging` shape first, never a throw). After commit the use case asks the frontend to revalidate the tenant's hotsite by the slug captured durably before deletion through the frontend revalidation port (`RevalidateTenantHotsiteUseCase` by ID skips a missing tenant) (a network call, never inside the transaction), then publishes `TenantPurgeContextCompleted { participant: 'PLATFORM', counts }`. Idempotent: resume unfinished invalidation by captured slug if deletion already committed, then finalize via S04. Clear the temporary slug after successful invalidation. Cache entries for a released slug must be bound to tenant identity so a new registrant cannot serve the previous site. The handler `TenantPurgeRootRequestedPlatformHandler` is declared `{ skipWhenSuspended: false }`, calls one use case, rethrows, and prefixes thrown errors `[PLATFORM]` (S04). The stale `ActiveStaffGuard` comment ("no hard-delete path exists anywhere in apps/backend/src/contexts/staff/", `apps/bff/src/shared/guards/active-staff.guard.ts:78`, and two spec titles repeating it) is corrected in this story, because the hard-delete path now exists.

**Backend use case steps:**
**UC-132 — root phase:** verify all eight steps, erase children, persist temporary slug and delete root atomically. After commit invalidate by ID and slug, revalidate the frontend by slug, then finalize the durable result.
**Backend HTTP surface:** none (event-driven).
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/src/contexts/platform/application/use-cases/purge-tenant-root.use-case.ts` (+ `.spec.ts`, `.integration.spec.ts`) (create)
- `apps/backend/src/contexts/platform/infrastructure/events/tenant-purge-root-requested-platform.handler.ts` (+ `.spec.ts`) (create)
- `apps/backend/src/contexts/platform/application/ports/tenant-repository.port.ts` (modify — `delete(tenantId): Promise<string | null>`, returns the released slug), `infrastructure/repositories/typeorm-tenant.repository.ts` (+ spec), `infrastructure/repositories/caching-tenant.repository.ts` (+ spec: `scheduleAfterCommit` invalidation), `apps/backend/src/test/repositories/platform/in-memory-tenant.repository.ts` (modify)
- Batched `deleteByTenantBatch(tenantId, limit)` on the existing Platform ports and their TypeORM adapters + in-memory twins (modify): `chatbot-message`, `chatbot-session`, `lead-form-submission` (question refs, answers, submissions: three methods), `lead-form-config`, `hotsite-config` (`CachingHotsiteConfigRepository` invalidates after commit)
- `application/ports/frontend-revalidation.port.ts` (modify — add `revalidateOrThrow(slug)`), `infrastructure/frontend-revalidation/frontend-revalidation.adapter.ts` (+ spec, negative paths: non-2xx, network error, success), `apps/backend/src/test/infrastructure/in-memory-frontend-revalidation.port.ts` (modify)
- `apps/backend/src/contexts/platform/platform-purge.module.ts` (create — `PlatformPurgeModule` provides the use case and handler; imported by `AppModule` only, because 20+ integration apps import `PlatformModule` without the purge kit) and `platform.module.ts` (modify — exports the repository and revalidation tokens it needs); `platform-settings.module.ts` (modify only if it must provide the changed tenant repository/revalidation port: it provides both, verify at implementation)
- `apps/backend/src/test/utils/platform-integration-app.ts` (modify — a `withPurgeKit` option: `TenantPurgeKitModule` + a stub `TENANT_PURGE_DISPATCH_VALIDATOR`, a real `billing.tenant_purge_jobs` row through `TenantPurgeJobBuilder`, as `tenant-purge-work-world.ts` does)
- `infra/terraform/pubsub-catalog.json` (modify, regenerated: new consumer on `TenantPurgeRootRequested`; the PR needs the `infra-app-mix-ok` label)
- `apps/bff/src/shared/guards/active-staff.guard.ts` (comment at :93), `active-staff.guard.spec.ts` (:177), `apps/bff/src/features/staff/staff.controller.component.spec.ts` (:156) (modify — correct the stale "no hard-delete path" wording)
- `docs/DOMAIN_EVENTS.md` (verify-only: the root consumer line already names Platform), `docs/DOMAIN_MODEL.md` (verify-only: no "root is never deleted" claim found), `docs/LOCK_CATALOG.md` (verify-only: no new explicit lock)

**Acceptance criteria — product:**
- [ ] After the purge completes the slug is free: `/{slug}` answers 404 and a new tenant can register the slug immediately (accepted impersonation risk, decision 7).
- [ ] A customer or staff session of the erased tenant fails closed (`403 TENANT_SUSPENDED` for a customer and for a staff session alike, never a `500`; corrected from `401` for staff on 2026-12-21, owner decision at M27-S14 round 1).
- [ ] Platform deletes nothing until `TenantPurgeRootRequested` arrives.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `purge-tenant-root.use-case.spec.ts`: child-first order (messages, sessions, question refs, answers, submissions, lead-form configs, hotsite configs), counts per table, the `tenants` row deleted last; a re-run on a deleted tenant deletes nothing, revalidates from the checkpoint slug and still completes
  - [ ] `purge-tenant-root.use-case.spec.ts`: the slug captured by the delete survives the terminating zero-row batch (`nextCheckpoint` runs twice; the second call keeps the slug); an already-deleted root with no captured slug completes without revalidating
  - [ ] `tenant-purge-root-requested-platform.handler.spec.ts`: subscribes only to `TenantPurgeRootRequested` with a literal `{ skipWhenSuspended: false }` (Platform has no handler on `TenantPurgeRequested`), passes `event.correlationId`, prefixes thrown errors `[PLATFORM]`
  - [ ] `caching-tenant.repository.spec.ts`: `delete` invalidates the id entry after commit and not on rollback; `caching-hotsite-config` `deleteByTenantBatch` invalidates the same way
  - [ ] `frontend-revalidation.adapter.spec.ts`: `revalidateOrThrow` throws on non-2xx and on a network error, resolves on success; `revalidate()` still swallows (negative guarantee, its 3 callers unchanged)
  - [ ] Each `deleteByTenantBatch` unit spec respects `limit` and the `tenant_id` filter
- Integration (`purge-tenant-root.use-case.integration.spec.ts`, real database, `withPurgeKit`):
  - [ ] A tenant with chatbot sessions and messages, a lead form (config, submissions, answers, question refs) and a hotsite config is fully removed; `chatbot_provider_balance` is untouched
  - [ ] A batch failure rethrows and leaves the `tenants` row in place (the job stays `IN_PROGRESS`)
  - [ ] Revalidation runs after the delete commit with the captured slug; a first `revalidateOrThrow` failure nacks, the slug is still in the checkpoint, and the redelivery revalidates and finalizes (checkpoint cleared)
  - [ ] The root event delivered twice after completion deletes once and re-emits the completion with a new `eventId`
  - [ ] Re-registering the slug right after the purge gives a new tenant id; the old id's access decision stays denied; backend caches (`platform:tenant:<id>`, `platform:hotsite-config:modules-enabled:<id>`) never serve the old entries
- Tenant isolation:
  - [ ] Deleting tenant A's Platform data leaves tenant B's chatbot, lead forms, hotsite config and `tenants` row untouched (same integration spec)
- E2E: none. The warm-ISR and old-session crossing is proved in S24's spanning path (owner decision, 2026-12-20: strict retry, the stale window on a failed revalidation is bounded by the 300 s `HOTSITE_REVALIDATE_SECONDS` and accepted)
- [ ] Post-merge (cannot run before the merge): the Foundation apply dispatch (`foundation-deploy.yml`, `apply=true`, from `main`) creates the push subscription and its `-dlq` for the new consumer in staging and prod; check the subscription, DLQ and IAM with `gcloud pubsub`
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-20):**
- **Pattern:** participant kit (S04) + repository-port extension — force: one resumable, lease-protected, bounded erasure with the completion enqueued atomically, without a second protocol.
- **Decisions:** 1. Revalidation shape → add `revalidateOrThrow(slug)` to the port, `revalidate()` stays best-effort (decided by: user; reviewer preferred an explicit result, user decided). 2. Slug-cache identity → strict retry, accept the stale window bounded by 300 s, no web change; the real crossing moves to S24 (decided by: user). 3. Root delete → `DELETE … WHERE id = :id RETURNING slug` in the same transaction as the checkpoint, no explicit lock (evidence: kit runBatch computes `nextCheckpoint` inside the batch transaction; reviewer-accepted). 4. The checkpoint must keep the slug across the zero-row terminating batch: `nextCheckpoint(0)` returns the existing checkpoint (reviewer-accepted, review Critical 1). 5. Child erasure → extend the existing ports, not a new erasure port, because the hotsite-config decorator owns cache invalidation (evidence: caching-hotsite-config.repository.ts:37-39). 6. Admission of PLATFORM after eight steps is the kit validator's job (billing-tenant-purge-dispatch-validator.ts:34-39), not re-checked in Platform. 7. A revalidation that never succeeds keeps the job `IN_PROGRESS` and stalled after 60 minutes until the web recovers or the operator retries (UC-149): accepted behaviour.
- **Design review:** `PurgeTenantRootUseCase` → `TenantPurgeWorkService` (kit) · second adapter: in-memory repositories and `InMemoryFrontendRevalidationPort` · provided by `platform-purge.module.ts` (`useClass`) · likely next changes: a new Platform table = one batch method + one `eraseTable` line; another revalidation consumer = none.
- **Out of scope / Non-goals:** web cache identity binding, the ISR/JWT end-to-end crossing (S24), the Billing completion (S13), Platform data other than the seven tables and the root, a LOCK_CATALOG row (no new explicit lock; P-K1 first, the `DELETE` row lock last).
- **Independent review:** Codex · 1 round · VERDICT BLOCKED_NEEDS_DECISION (2 critical, 2 important, 1 minor): the slug-overwrite and in-memory-fake findings accepted and reworked; the web-cache and revalidation-API points decided by the user; the DOMAIN_EVENTS minor accepted (verify-only).
- **Not verified:** test builders for lead-form rows; whether `platform-settings.module.ts` needs the same provider change; whether any BFF/web path trusts a JWT `tenantSlug` alone (S24); the error classifier's handling of a revalidation `fetch` failure (assumed TRANSIENT, tenant-purge-error-classifier.ts:68).

---

## Wave 4 — Lifecycle and entry points

### M27-S16 — Operator deactivates a tenant (UC-148, UC-142 emitter) and reactivation re-activates it ❌ Dropped

**Dropped 2026-12-19 by the owner, before any code, while simplifying the milestone.** The story added an operator "Desativar" action: `Tenant.deactivate()` with a `deactivationId` generation on Platform and Billing, three phases (PENDING, SUSPENDED, ACTIVATING), an indexed recovery deadline, a consumer that suspended the subscription `CANCELED`, a reactivation handler that called a new `Tenant.activate()`, recovery of overdue transitions inside the S15 monitor (itself dropped), a feature flag and the recovery-charge exception for an inactive tenant. The owner's judgment: the operator can already suspend a tenant (UC-111), and a suspension starts the same clock, so a second way to reach it is not worth that machinery.
- "Desativar", the `deactivate` routes (dashboard and internal), the CLI verb, `canDeactivate`, `deactivated` and `deactivationPending` → not built (removed from S18 and S19);
- UC-142 (the `TenantDeactivated` consumer) and UC-148 → dropped, with their `TenantDeactivated` event, the `DEACTIVATE_TENANT` audit action and `FEATURE_FLAG_TENANT_DEACTIVATION`;
- the generations, phases, recovery deadline, `Tenant.activate()` and the inactive-tenant recovery exception → not built;
- the delivered pieces that existed only for it (the `TenantDeactivated` class, builder and audit-log line from S02, the Pub/Sub catalog entry, and the `DEACTIVATE_TENANT` value from S01) → removed by **M27-S03e**;
- what replaces it: the operator suspends the tenant (UC-111, reason `OPERATOR`); the clean-up clock starts at the suspension; UC-147 deletes it after 24 hours of suspension. `Tenant.deactivate()` and the `isActive` flag were first kept as dead code and then removed by S03e (2026-12-19).

---

### M27-S16b — Manager discards a never-paid tenant (UC-141) ✅ Done

**Agent:** `backend-ts + bff-ts`
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-141, UC-127 A3; `docs/API_CONTRACTS.md` § Billing — Manager API (`discard`, summary `canDiscard`, `purgeAt`); `docs/discovery/tenant-purge/tenant-purge.md` decisions 11, 22, 23 (decision 26's rollout flag is dropped); `docs/BFF_ARCHITECTURE.md` § Module & Controller Naming Conventions; `docs/CODE_STANDARDS.md` (env vars, `.http` files); `docs/ENGINEERING_RULES_SHARED.md` § Adding a new error — checklist
**Dependencies:** M27-S01, M27-S13, M27-S14, M27-S15
**Pattern:** A thin command use case over a new `Subscription.discard(now)` transition (a suspension with the reason `SELF_DISCARD`); it makes no purge request, the sweep (S22) does; no rollout flag (decided 2026-12-21, user: nothing runs in prod, no suspended tenant exists in staging, and the sweep's own scheduler job stays paused); the canonical read (`BillingSummary`) whose `canDiscard` is computed in the backend and forwarded.

**Description:**
**Discard** (UC-141, `POST /v1/billing/discard { confirmSlug }` → `200 { purgeAt }`, any manager of the tenant): allowed only for a tenant that has **never paid**, is not `exempt`, is TRIALING or SUSPENDED for NON_PAYMENT or CANCELED and has no job. The discard is a **suspension**, not a purge request: under B-R1 `Subscription.discard(now)` suspends a `TRIALING` tenant with the new suspension reason `SELF_DISCARD`, or, for a never-paid tenant already suspended for NON_PAYMENT or CANCELED, changes the reason to `SELF_DISCARD` and keeps the original `suspended_at`. The response carries `purgeAt = suspended_at + 24 h`, the earliest instant the sweep (S22) can request the purge (reason `SELF_SERVICE_DISCARD`, no warning e-mails). The sweep runs daily, so erasure starts at the first run at or after `purgeAt`; a never-paid tenant already suspended for 24 hours or more keeps its old `suspended_at` and is erased at the next run (accepted: it is already denied, so a new wait would protect nothing). The ordinary suspension denies the tenant from the moment of the discard, but its manager keeps the billing access the `MANAGER_BILLING` policy gives until the purge is requested (reactivation and payment are the ordinary rules; who may undo is decided below). A second discard of a `SELF_DISCARD` tenant is idempotent: `200` with the same `purgeAt`. The server re-checks the typed slug (`400` on mismatch). **New suspension reason:** `SELF_DISCARD` is added to `SuspensionReason` (`subscription.types.ts`), to its CHECK (`CHK_billing_subscriptions_suspension_reason_value`: an expand-only migration, drop then add `NOT VALID` then `VALIDATE`), to the **one shared list** `BILLING_SUSPENSION_REASONS` that replaces the independent copies (see the decisions block), to the reminder and recovery logic (a discarded tenant gets no payment-recovery reminders: `RECOVERY_SUSPENSION_REASONS` already excludes it, pinned by a test), to `docs/DATABASE_SCHEMA.md` and to `integration-global-setup.ts`. **Decided at S16b discovery (2026-12-21):** `SubscriptionSuspended` with this reason sends **no** suspension e-mail and no booking `TenantUnavailable` notices; **who may undo** a discard is the ordinary rules (UC-134 reactivation with its one-month recovery charge, and any payment reactivates; once the purge is requested nothing can: `BILLING_PURGE_IN_PROGRESS` / `403 TENANT_SUSPENDED`); a tenant suspended `CANCELED` (a manager's own cancel) **may** be discarded (UC-141 preconditions). Refusals: ever paid, exempt or operator-suspended → `409 BILLING_DISCARD_NOT_ALLOWED` (new `BillingErrorCode`, locale entries in both `errors.json`; `docs/ERROR_CATALOG.md` already lists it); a job that already exists → `409 BILLING_PURGE_IN_PROGRESS`; a typed slug that does not match → `400 BILLING_SLUG_CONFIRMATION_MISMATCH` (new shared `BillingErrorCode`, also used by S17's operator delete; both `errors.json` entries and a `docs/ERROR_CATALOG.md` row). **No rollout flag** (decided 2026-12-21, user, superseding discovery decision 26): the discard and `canDiscard` are always available to an eligible tenant, and the daily sweep (S22) stays behind its own paused scheduler job. **`canDiscard` today is the typed literal `false` in three places** (`packages/types/src/billing.dto.ts:132`, BFF `billing.schemas.ts:84` as `z.literal(false)`, and `billing-summary.helper.ts:164`); this story widens the type to `boolean`, the schema to `z.boolean()`, and computes the value in the backend helper (never paid, not exempt, TRIALING or SUSPENDED for NON_PAYMENT or CANCELED, no job). The BFF carries no copy of the rule (a layer never re-implements another layer's decision): it forwards the backend answer. The page hand-off (replace `discardInterim`) is S20. **Web fallout that cannot wait (S16b):** the shared type widens, so the web's exhaustive `Record<BillingSuspensionReason, …>` (`billing-view-model.ts`) gains a `SUSPENDED_SELF_DISCARD` state and badge, the recovery actions the chosen undo needs (the reactivate button with no open charge and the creation retry, today `SUSPENDED_CANCELED` only), and a retention line that states the 24-hour erase date instead of the hard-coded 90 days (`retentionOf`, `BillingSummaryNotices.tsx`), with the three per-reason `web.json` entries in both locales. S20 refines wording against the prototype. The aggregate's `purgeAt` (and the `purgeAt` in `SubscriptionSuspended`) is reason-aware here: `suspended_at + 24 h` for `SELF_DISCARD`; S22 adds only the seven-day floor.

**Backend use case steps:**
**UC-141 — discard:** 1. Slug check against the tenant's slug (no lock). 2. Recheck the full UC-141 predicate under B-R1, then `Subscription.discard(now)` and save (the suspension events publish through the aggregate's outbox). 3. Return `200 { purgeAt }`.
**Backend HTTP surface:** extends `apps/backend/src/contexts/billing/infrastructure/controllers/billing.controller.ts` — `POST /billing/discard { confirmSlug }` → `200 { purgeAt }` (`@NoFeatureGate()`, `@SuspensionAccess(MANAGER_BILLING)`, manager role).
**BFF endpoint spec:** extends `apps/bff/src/features/billing/billing.controller.ts` — `POST /v1/billing/discard` (`@Roles('MANAGER')`, JWT-gated, **not** under `/public/`); body `{ confirmSlug: string }` (Zod in `billing.schemas.ts`), response `200 { purgeAt: string }`; errors forwarded as the backend's Problem Details.
**New migration / i18n keys / env vars / feature flags:** no env var and no flag (see the decision above); `BILLING_DISCARD_NOT_ALLOWED` (`@ikaro/types` + both `errors.json`; the exhaustiveness spec passes).

**Carried from M27-S13 (discovery 2026-12-16):** S13 registers `SELF_SERVICE_DISCARD` fail-closed in `domain/purge-admission.ts`. This story introduces the `SELF_DISCARD` reason (type and CHECK migration), so it also replaces that placeholder with the real rule: the subscription is `SUSPENDED` with reason `SELF_DISCARD`, never paid, not exempt and suspended for at least `PURGE_MIN_SUSPENSION_HOURS`, with its boundary tests (23 h 59 refused, exactly 24 h accepted; a `NON_PAYMENT` or `OPERATOR` suspension refused).

**Files to create/modify (locked at discovery; `…/billing` = `apps/backend/src/contexts/billing`):**
- `…/billing/application/use-cases/discard-trial.use-case.ts` (+ spec, integration spec) (new; mirrors `cancel-subscription.use-case.ts`: `loadSubscriptionForUpdate` under B-R1, the aggregate decides, `save()` inline in `txManager.run()`; the slug is read before the transaction through `BILLING_PLATFORM_PORT.getTenantInfo`)
- `…/billing/domain/subscription.aggregate.ts` and `subscription.types.ts` (+ specs, new `subscription.aggregate.discard.spec.ts`) (modify — `discard(now, …)`, `SuspensionReason` becomes the shared list, `purgeAtFrom` by reason, `PurgeAdmissionFacts` gain `suspensionReason` and `hasEverPaid`), `…/billing/domain/purge-admission.ts` (+ spec) (modify — the real `SELF_SERVICE_DISCARD` rule replaces `notYetAvailable`), `…/billing/domain/reminder-schedule.ts` (+ spec) (verify-only plus a pinning test), the new typed refusal in `…/billing/domain/errors/` (a new file: `billing-domain.error.ts` is at its line budget)
- `packages/types/src/protocol/billing-suspension.ts` (new — `BILLING_SUSPENSION_REASONS = [...] as const` and the derived type, framework-neutral), `packages/types/package.json` (modify — `exports` and `typesVersions` for `./protocol/billing-suspension`), `scripts/dependency-cruiser.config.cjs` (modify — add that one subpath to `backend-types-protocol-subpaths-only`, no wildcard), every consuming `tsconfig.json` `paths` entry (backend, and any other project that resolves the subpath), `packages/types/src/billing.dto.ts` (re-export; `BillingSuspensionReason` derives from it; `canDiscard: boolean`; `BillingDiscardResponse { purgeAt: string }`)
- the copies that become aliases or imports of that list: `apps/backend/src/shared/ports/tenant-access.port.ts` (+ `apps/backend/src/test/builders/shared/tenant-access.builder.ts`), `apps/backend/src/contexts/notification/application/dtos/send-subscription-suspended-notification.dto.ts`, `apps/bff/src/features/billing/billing.schemas.ts` and `billing-operator.schemas.ts` (both `z.enum(BILLING_SUSPENSION_REASONS)`; the latter was missing from the story's list)
- `…/billing/infrastructure/migrations/1748500000062-AddSelfDiscardSuspensionReason.ts` (new, expand-only: DROP, ADD … NOT VALID, VALIDATE; `1748500000061` is the highest timestamp across every context's migrations folder), `docs/DATABASE_SCHEMA.md` and `apps/backend/src/test/integration-global-setup.ts` (modify with it)
- `…/notification/application/use-cases/send-subscription-suspended-notification/send-subscription-suspended-notification.use-case.ts` (+ spec) (modify — `SELF_DISCARD` returns `{ emailSent: false }` like `CANCELED`); `…/booking/application/use-cases/raise-tenant-unavailable-notices.use-case.spec.ts` (verify-only plus a pinning test: `NOTIFYING_REASONS` excludes it)
- `…/billing/application/helpers/billing-summary.helper.ts` and `get-billing-summary.use-case.ts` (+ specs) (modify — compute `canDiscard`)
- No rollout flag: no flag port, provider, in-memory twin, env var, `.env.example` entry or Terraform row (decided 2026-12-21, user)
- `packages/types/src/error-codes.ts` (modify — `BILLING_DISCARD_NOT_ALLOWED`, `BILLING_SLUG_CONFIRMATION_MISMATCH`), `packages/i18n/locales/pt-BR/errors.json`, `packages/i18n/locales/en/errors.json`, `docs/ERROR_CATALOG.md` (modify)
- `…/billing/infrastructure/controllers/billing.controller.ts` (+ specs), `apps/backend/http/billing/billing.http` (modify); `…/billing/infrastructure/http/billing-error.mapper.ts` (+ spec) (modify)
- `apps/bff/src/features/billing/billing.controller.ts`, `billing.schemas.ts`, `billing.types.ts`, `billing.mapper.ts` (+ specs), `apps/bff/http/billing/billing.http`, `apps/bff/src/test/builders/billing-summary.builder.ts` (modify)
- web: `apps/web/features/billing/model/billing-view-model.ts` (+ spec), `apps/web/features/billing/components/BillingSummaryNotices.tsx` (+ spec), `apps/web/features/billing/model/account-actions.ts` (verify-only), `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (modify — the `SELF_DISCARD` state, recovery actions and the 24-hour retention line)
- docs: `docs/USE_CASES.md` (UC-141 step 4 and the "planned" notes), `docs/API_CONTRACTS.md`, `docs/DOMAIN_MODEL.md`, `docs/DOMAIN_EVENTS.md`, `docs/discovery/tenant-purge/tenant-purge.md` (decision 23 is superseded by the suspension design: correct it), and in this plan S17, S20 and S22 text (below)

**Acceptance criteria — product:**
- [ ] A manager of a never-paid tenant can discard it by typing the tenant slug; the tenant is suspended immediately and is erased automatically by the first daily run at or after `suspended_at + 24 h`.
- [ ] A tenant that ever paid, an exempt tenant, or an operator-suspended tenant cannot discard (`BILLING_DISCARD_NOT_ALLOWED`); a tenant already being erased gets `BILLING_PURGE_IN_PROGRESS`.
- [ ] `canDiscard` is `true` only when the action would be accepted.

**Acceptance criteria — technical:**
- Unit (`subscription.aggregate.discard.spec.ts`, `purge-admission.spec.ts`):
  - [ ] A `TRIALING` tenant is suspended with `SELF_DISCARD`, `suspended_at = now`, and `SubscriptionSuspended` carries `purgeAt = suspended_at + 24 h`
  - [ ] A never-paid tenant suspended `NON_PAYMENT` or `CANCELED` keeps its `suspended_at`; only the reason changes
  - [ ] Refusals: ever paid, exempt, `OPERATOR`, `PAYMENT_REVERSED`, purge already requested (`PurgeInProgressError`); a second discard of a `SELF_DISCARD` tenant is a no-op with the same `purgeAt` and no second event
  - [ ] `SELF_SERVICE_DISCARD` admission: 23 h 59 refused, exactly 24 h accepted, a `NON_PAYMENT` or `OPERATOR` reason refused, ever paid refused, exempt refused
  - [ ] `reactivationPath` returns `RECOVERY` for `SELF_DISCARD`; `reminder-schedule` plans no recovery reminder for it; Booking `NOTIFYING_REASONS` excludes it (pinning test); the Notification use case returns `{ emailSent: false }` for it
- Unit (use case, summary, BFF):
  - [ ] `DiscardTrialUseCase`: slug mismatch → `BILLING_SLUG_CONFIRMATION_MISMATCH` before any lock is taken
  - [ ] `canDiscard` true/false per case (false for a `SELF_DISCARD` tenant: the page shows its banner, the POST stays idempotent); BFF schema accepts `boolean` and the mapper forwards the backend value
  - [ ] `BILLING_SUSPENSION_REASONS` is the single list: a spec asserts the backend, BFF and Notification types accept every member
- Unit (web, Vitest):
  - [ ] `SELF_DISCARD` view model: reactivate button with no open charge, the creation retry when the recovery charge has no link, the 24-hour retention line (never "90 dias"), in both locales
- Integration (real DB, own tenants, `createBillingIntegrationApp`):
  - [ ] A discard on a `TRIALING` tenant leaves status `SUSPENDED`, reason `SELF_DISCARD`, the access answer denied and `purgeAt = suspended_at + 24 h`; a second discard answers `200` with the same `purgeAt`
  - [ ] **Race (B-R1, named):** a discard racing a first payment: payment first → refused (`ever paid`); discard first → suspended, then the payment follows the ordinary reactivation rule and the tenant is no longer eligible for `SELF_SERVICE_DISCARD` admission
  - [ ] The CHECK accepts every member of `BILLING_SUSPENSION_REASONS` (a row per member, isolated cleanup)
- Tenant isolation / roles:
  - [ ] The tenant is the caller's JWT tenant (the route has no tenant id): a manager of tenant B can never discard tenant A; `STAFF`/`CUSTOMER` → `403`; a request with no JWT through the registered global `JwtAuthGuard` → `401` (BFF, with earlier guards satisfied)
  - [ ] A wrong slug answers `400 BILLING_SLUG_CONFIRMATION_MISMATCH` through the backend and BFF paths (mapper and both locale entries)
- E2E: none — the page E2E is S20 (the sweep-skips-a-paid-tenant assertion belongs to S22, whose job does not exist yet)
- [ ] Negative guarantees (named tests): an exempt or ever-paid tenant is never discardable; the BFF holds no eligibility rule (controller spec asserts it forwards); no e-mail and no booking notice for `SELF_DISCARD`
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean, `pnpm dep-cruise` clean

**Resolved during story-discovery (2026-12-21):**
- **Pattern:** thin command use case over an aggregate transition (`Subscription.discard`), mirroring `CancelSubscriptionUseCase`. Force: one decision owner (the aggregate).
- **Decisions:** 1. Suspension e-mail and booking notices for `SELF_DISCARD` → none (decided by: user; discovery decision 22 agrees; Notification early return, Booking allow-list unchanged and pinned). 2. Undo → ordinary UC-134 reactivation and payment, nothing new (user); S20's copy may say a discard can be reversed by paying until the purge is requested. 3. A `CANCELED`-suspended never-paid tenant may be discarded (evidence: UC-141 preconditions). 4. Shared reason list (user): one `BILLING_SUSPENSION_REASONS` in a new protocol subpath `@ikaro/types/protocol/billing-suspension` (the backend may import only protocol subpaths, `scripts/dependency-cruiser.config.cjs` `backend-types-protocol-subpaths-only`; reviewer-accepted over a root import); the DB CHECK and the web's exhaustive state map stay separate by nature, each guarded by a test. 5. Web fallout is part of this story (user, reviewer-accepted scope: state, recovery actions, 24-hour retention line, three locale entries); S20 refines. 6. Slug mismatch → new shared `BILLING_SLUG_CONFIRMATION_MISMATCH` (user), reused by S17. 7. `canDiscard` is false for a `SELF_DISCARD` tenant; the POST stays idempotent (author; the product criterion only requires `true` ⇒ accepted). 8. `purgeAt` is reason-aware in the aggregate (24 h for `SELF_DISCARD`); S22 adds the seven-day floor only. 9. No rollout flag and no env var: S16b adds none and S22 reads none (decided by: user, 2026-12-21; the sweep's scheduler job ships paused).
- **Design review:** no rollout flag (decided 2026-12-21, user). `DiscardTrialUseCase` → one `save()` under B-R1, no new lock (so no `docs/LOCK_CATALOG.md` change beyond confirming B-R1's user list) · next changes: discard for an ever-paid tenant (aggregate predicate), a different wait (`PURGE_MIN_SUSPENSION_HOURS`). Not a hot path.
- **Out of scope / Non-goals:** the discard page and its copy (S20), the daily sweep and the sweep-skips-a-reactivated-tenant assertion (S22), the operator delete (S17).
- **Independent review:** Codex, 2 rounds (round 1 partial, `BLOCKED_NEEDS_DECISION`; round 2 delta, `CHANGES_REQUESTED`: one Critical and three Important, all accepted after re-verification: the retention copy, the protocol-subpath rule, the recovery actions, the sweep sequencing). The unauthenticated-caller test and the 401 detail were added.
- **Not verified:** `docs/LOCK_CATALOG.md` B-R1 entry; whether `pnpm dep-cruise` and the `paths` entries resolve the new subpath (checked first at implementation); Platform's `SubscriptionSuspended` hotsite-revalidation handler for any reason-specific behaviour.

---

### M27-S17 — Operator deletes a tenant (UC-147)

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-147, UC-132; `docs/API_CONTRACTS.md` § Billing — Owner Operator API (`delete`) and the internal `delete` route; `docs/discovery/tenant-purge/tenant-purge.md` CAND-01, decisions 2, 30; `docs/RUNBOOKS.md` § Billing "Purge"; `docs/ENGINEERING_RULES_BACKEND.md` § Transactions
**Dependencies:** M27-S01, M27-S13, M27-S16b (the shared `BILLING_SLUG_CONFIRMATION_MISMATCH` code)
**Pattern:** Thin command use cases over the coordinator's `RequestTenantPurgeUseCase` (S13): each adds only its own precondition policy and the audit row; no second mechanism.

**Description:**
**Delete (UC-147).** Server-check slug through the Platform adapter, require a trimmed reason of 1–500 characters and warn against personal data. Recheck `SUSPENDED` for at least 24 hours (`PURGE_MIN_SUSPENSION_HOURS`, enforced by S13; an exempt or active tenant is refused until its exemption is removed and it has been suspended that long), owner protection, no existing job and slug under the S13 request lock. Write `DELETE_TENANT` with the authenticated staff UUID or typed CLI operator and the fixed audit reason code `OPERATOR_REQUEST` in that transaction. Return `202 { purgeJobId, status: 'REQUESTED' }`. Use UC-147 refusals. After a database restore there is no special path: the operator runs this same delete for each restored tenant that had been purged (UC-150 was dropped, see S13b).

**Backend use case steps:**
**UC-147 — operator delete:** 1. Load the account state (suspended and for how long / exempt / own tenant / job). 2. Server-side slug and reason validation. 3. `RequestTenantPurgeUseCase` (`OPERATOR_REQUEST`) with the audit row in the same transaction. 4. Return `202`.
**Backend HTTP surface:** extends `billing-owner-operator.controller.ts` — `POST /billing/operator/accounts/:tenantId/delete { reason, confirmSlug }` → `202` (`ManagerRoleGuard`, `PlatformOwnerGuard`, `@SuspensionAccess('ANY_AUTHENTICATED')`); extends `internal-billing-operator.controller.ts` — `POST /internal/tenants/:tenantId/billing/delete` (key-guarded `PlatformAdminGuard`).
**BFF endpoint spec:** the BFF route is S18's.
**New migration / i18n keys / env vars / feature flags:** none (codes S01).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/use-cases/operator-delete-tenant.use-case.ts` (+ specs, integration specs) (new)
- `apps/backend/src/contexts/billing/application/use-cases/request-tenant-purge.use-case.ts` (+ specs) (modify — the audit argument; S13 owns the file, this story extends it)
- `apps/backend/src/contexts/billing/application/ports/tenant-purge-job-repository.port.ts` and its TypeORM/in-memory implementations (modify — "latest job by `requested_at`" lookup)
- `apps/backend/src/contexts/billing/infrastructure/controllers/billing-owner-operator.controller.ts`, `internal-billing-operator.controller.ts` (+ specs), `apps/backend/http/billing/owner-operator.http`, `operator.http` (modify)
- `apps/backend/src/contexts/billing/infrastructure/http/billing-error.mapper.ts` (+ spec) (modify only if a branch is missing)

**Acceptance criteria — product:**
- [ ] An operator can delete a tenant that has been suspended for at least 24 hours after typing its slug and a reason; the denial becomes total immediately (`purging`) and an audit entry names the operator and the reason.
- [ ] An active paying tenant, a tenant suspended for less than 24 hours, Ikaro's own tenant and a tenant with a job are refused with the documented codes; the staging exempt demo tenants are refused outright (`409 BILLING_PURGE_NOT_ALLOWED`) until their exemption is removed and they have been suspended 24 hours, so a mistaken click cannot delete them.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Precondition matrix: suspended any reason for 24 hours or more (accepted), suspended 23 h 59 and exactly 24 h (the clock injected), exempt (refused), active non-exempt, own tenant, job in flight (`409 BILLING_PURGE_NOT_ALLOWED` for every refusal except the owner `403` and the job `409 BILLING_PURGE_IN_PROGRESS`; the not-yet-eligible refusal carries the date it becomes available); slug mismatch `400`; reason length 1–500
  - [ ] Duplicate CLI calls return the mapped result without a second audit row; a missing subscription is `404` and creates nothing.
- Integration:
  - [ ] **Race (B-R1, B-Q1):** an operator delete racing the daily sweep (including a `SELF_DISCARD` tenant the sweep is selecting) yields one job and one `BILLING_PURGE_IN_PROGRESS`; an operator delete racing a discard still needs 24 hours of suspension, because the discard only changes the reason
  - [ ] The audit row and the job are written in one transaction (a failure rolls back both)
  - [ ] "Latest job" lookup with two rows for one tenant returns the newest
- Tenant isolation:
  - [ ] Deleting tenant A cannot reach tenant B's subscription; `404` for a non-owner staff, `403` for `STAFF`/`CUSTOMER`
- E2E: none — spanning path is S24
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

### M27-S18 — BFF operator routes, the `purgeJob` list field, internal routes and CLI parity (UC-147, 149)

**Agent:** `backend-ts + bff-ts`
**Complexity:** M
**Docs to load:** `docs/API_CONTRACTS.md` § Billing — Owner Operator API and § Billing — Provider Webhooks and Internal API; `docs/BFF_ARCHITECTURE.md` § Module & Controller Naming Conventions and § Web → BFF Transport Layer; `docs/ENGINEERING_RULES_BACKEND.md` § Backend read use cases for cross-context access; `docs/RUNBOOKS.md` § Billing; `docs/CODE_STANDARDS.md`; `journeys/platform/accounts.md`; `journeys/platform/prototypes/accounts/dev-notes.md` (M27 section)
**Dependencies:** M27-S15 (retry), M27-S17 (delete)
**Pattern:** Plain composition — BFF controller methods forwarding to the backend (no policy); the BFF operator list has no mapper today (`billing-operator.controller.ts` returns `BackendOperatorAccountsSchema.parse(raw)`), so the read side is a Zod schema extension plus the shared DTO, not a new mapper (the backend already computes the counts, a BFF mapper "from job + steps" would duplicate that decision); one canonical read endpoint extended (no second endpoint for the purge progress).

**Description:**
Extend `ListOperatorAccountsUseCase` per `docs/API_CONTRACTS.md` § Billing — Owner Operator API. Read latest job by `(requested_at, id)` descending, steps and `providerIncomplete` from recorded PROVIDER metadata. Derive `providerCancellationPending` from persisted charge flags. Compute `canDelete` in the backend, calling S13's eligibility predicate (one implementation, never a copy). `canDelete` is false until the tenant has been `SUSPENDED` for `PURGE_MIN_SUSPENSION_HOURS` (24, S13); the row also carries `deleteAvailableAt` (the instant it becomes true, `null` when the tenant is not suspended or the delete is otherwise unavailable; field name confirmed at discovery), so the screen can say when instead of leaving a disabled button unexplained. Exclude completed tenants before pagination and totals on the ordinary list. For an exact tenant ID return an explicit terminal job even when the Platform row is absent, using a minimal job-only result with no reconstructed identity. A missing result never proves completion. BFF validates shape, requires manager JWT and forwards actor and backend owner guard errors. Extend `scripts/billing-operator.sh` with `delete` and `retry` using `--operator` and `--reason`, plus `--confirm-slug` for delete. Internal list stays unchanged.

**Backend use case steps:** extends `ListOperatorAccountsUseCase` (read-only; the purge-job lookup is a batched read by the page's tenant ids, no N+1; tenant-scoped).
**Backend HTTP surface:** reuses `GET /billing/operator/accounts` (extended response) and the routes of S15 and S17; no new backend route.
**BFF endpoint spec:** `POST /v1/billing/operator/accounts/:tenantId/delete` (`{ reason, confirmSlug }` → `202 { purgeJobId, status: 'REQUESTED' }`), `POST .../purge/retry` (no body → `202`), `GET /v1/billing/operator/accounts` (response gains `purgeJob` and the delete flags). Errors: the backend's Problem Details forwarded (`BILLING_PURGE_*`, `BILLING_CONCURRENT_MODIFICATION`, `400` slug mismatch).
**New migration / i18n keys / env vars / feature flags:** none (error translations are S01; UI copy is S19).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/use-cases/list-operator-accounts.use-case.ts` (+ spec, integration spec) (modify — `purgeJob` batched read); `apps/backend/src/contexts/billing/application/ports/tenant-purge-job-repository.port.ts` and implementations (modify — `findLatestByTenantIds`)
- `packages/types/src/billing.dto.ts` (modify — `BillingOperatorAccountDto.purgeJob` incl. `steps` and the delete flags; run the `ikaro-types-drift` check)
- `apps/bff/src/features/billing/billing-operator.controller.ts`, `billing-operator.schemas.ts` (+ specs, `billing-operator.controller.component.spec.ts`), `apps/bff/http/billing/operator.http` (modify; no mapper and no `billing.types.ts` change unless a new `billing-operator.mapper.ts` is justified at discovery)
- `apps/backend/http/billing/owner-operator.http`, `operator.http` (modify — if S15/S17 did not add them)
- `scripts/billing-operator.sh` (modify), `docs/RUNBOOKS.md` § Billing (modify — the shell offboarding bullet and the verbs)
- `apps/web/features/billing/api/operator.ts`, `operator.server.ts` (+ specs) are S19's

**Acceptance criteria — product:**
- [ ] The operator accounts list shows, per tenant, whether a purge is requested, running (`n/9`), failed (which participant, short code), stalled (no committed progress for an hour) or provider-incomplete; a completed purge's row is gone.
- [ ] The operator can delete and retry from the dashboard routes and from the shell with the same results and audit rows.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Backend use case: `purgeJob` fields (status, counts, `steps`, `failedParticipant` and `failureCode` parsed from `last_error`, `stalled` from S15's predicate, `providerIncomplete`) from job + steps + the work rows' latest activity; null when no job; the latest of several jobs; a subscription whose latest job is `COMPLETED` is excluded only from the general list. Test terminal lookup after root deletion, before first poll, after refresh and with a provider warning
  - [ ] `canDelete` and `deleteAvailableAt` (suspended 23 h 59, exactly 24 h, exempt, active, own tenant, job in flight) come from the same predicate and `PURGE_MIN_SUSPENSION_HOURS` that S13 uses: one shared function, never a second implementation
  - [ ] BFF schema-parse test: `BackendOperatorAccountsSchema` accepts the extended shape and rejects a malformed `purgeJob`
  - [ ] BFF schemas reject a reason over 500 characters and a missing `confirmSlug`; the controller forwards without eligibility logic
  - [ ] A wrong typed slug answers `400 BILLING_SLUG_CONFIRMATION_MISMATCH` (the shared code M27-S16b adds; this story reuses it, adds no second code)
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

## Wave 5 — Frontend and automatic selection

### M27-S19 — Operator screens: row actions, delete, purge progress and retry

**Agent:** `frontend-ts`
**Complexity:** L
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model and § A form's error or success message lives in the action pane; `docs/BFF_ARCHITECTURE.md` § Web → BFF Transport Layer; `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `journeys/platform/accounts.md`; `journeys/platform/prototypes/accounts/dev-notes.md`
**Dependencies:** M27-S18
**Pattern:** Existing page + action-pane pattern (`PlatformAccountsPage`, `AccountRow`, `AccountActionPage`); React Query hooks over `bffClient`; polling hook for job progress; plain Tailwind + shadcn (no `--ba-*`).

**Description:**
The dashboard operator surface gains the M27 actions, following the built sibling screens `01`–`07`. **List** (`PlatformAccountsPage` / `AccountRow`): a new row action "Excluir" (hidden for Ikaro's own tenant, which shows "Sem ações"; "Excluir" enabled only when the backend's `canDelete` is true (a tenant suspended for at least 24 hours); a tenant suspended for less shows it disabled with "Disponível em <data e hora>" from `deleteAvailableAt` (both locales); an active or exempt tenant shows it disabled with no date; a row with a job shows the action disabled), and a job-status cell: "Excluindo… n/9", "Falhou em <participante>" or "Sem progresso" (the stalled state), each with "Tentar novamente", and a provider-incomplete badge. The "Sem progresso" variant is a new state of the built prototype `10`: draw it through `/prototype` before the component (the journey, `dev-notes.md` and the README index stay in step). **Pages** (routes under `app/dashboard/platform/accounts/[tenantId]/`): `delete` (lists what is erased and kept, states the slug is released and that backups and storage trash persist up to 7 days; typed slug and reason with client validation and the server re-check; no exempt-tenant variant (an exempt or not-yet-eligible tenant gets the refusal of UC-147 A3/A8 with the available date instead of the form); refusals `BILLING_PURGE_*` shown in the action pane), and `purge` (progress of the nine steps drawn from `purgeJob.steps` with the root phase shown last, "Plataforma — etapa final", polling the list read while a job is in flight, retry on `FAILED` or stalled; use exact-ID lookup and require explicit COMPLETED for the expected job, including after reload. Show unavailable for an absent result, preserve provider warnings and support unknown failed participant. Follow `canDelete`, including exempt and suspended refusals). Components rely on `useTenant()` for the signed-in tenant id (own-tenant detection) and `FeedbackMessage` for every message; specs mock `useTenant`. Screens follow `journeys/platform/prototypes/accounts/` (`01e`, `08`–`08e`, `09`–`09i`, `10`–`10e`); the prototype is the visual reference, the code wins where they differ. **Known open items carried here (story-discovery decides, never assumed):** (a) the active row in `01e` omits "Isentar", which the shipped row offers; (b) the new prototype screens use a reduced shell (sidebar and bottom-nav) instead of the shipped one; (c) `01e` is drawn as a member-row layout while the built page uses the `.acc-cols` grid with filter chips and pagination; the page keeps the built grid, chips and pagination and the prototype is redrawn at discovery. **Localization:** every visible string comes from `useTranslations()` with keys in **both** `pt-BR` and `en` (`packages/i18n/locales/*/web.json`); error codes use the existing error-translation path (S01's entries).

**Prototype references:** `journeys/platform/prototypes/accounts/` — `01e-accounts-list-purge.html`, `09-delete.html` … `09i`, `10-purge-job-in-progress.html` … `10e`, and `dev-notes.md` (M27 section: props, state machine, file map).
**Backend HTTP surface:** none (consumes S18's BFF routes).
**BFF endpoint spec:** none new (consumes `GET /v1/billing/operator/accounts`, `POST .../delete|purge/retry`).
**New migration / i18n keys / env vars / feature flags:** i18n keys in `packages/i18n/locales/pt-BR/web.json` and `en/web.json` under the existing operator namespace `dashboard.platform.accounts.*` (`platformAccounts` exists only as the nav key `dashboard.nav.platformAccounts`): actions, pages, statuses, step names; English key names; no env vars.

**Files to create/modify:**
- `apps/web/shared/lib/billing/feature-registry.ts` and spec — register the three new operator pages explicitly.
- `apps/web/features/billing/model/account-actions.ts` (+ `.spec.ts`) (modify — `AccountRowAction` gains `delete`; `accountActionsOf(facts, ownTenantId)` is the single function that decides row actions so the list and the action pages can never disagree; own-tenant detection comes from `useTenant()`, the only source of the tenant id in hooks)
- `apps/web/features/billing/test/operator-test-data.ts` (modify — fixtures gain `purgeJob` and the delete flags); `useOperatorFormatters.ts` (modify only if a new formatter is needed)
- `apps/web/features/billing/components/operator/accounts/PlatformAccountsPage.tsx`, `AccountRow.tsx`, `AccountActionPage.tsx` (+ `.spec.tsx`) (modify)
- `apps/web/features/billing/components/operator/accounts/PurgeJobPanel.tsx`, `PurgeStepList.tsx`, `DeleteTenantForm.tsx` (+ `.spec.tsx` each, same commit) (new; names confirmed against the prototype `dev-notes.md` props at discovery)
- `apps/web/app/dashboard/platform/accounts/[tenantId]/delete/page.tsx`, `purge/page.tsx` (new; thin pages)
- `apps/web/features/billing/api/operator.ts`, `operator.server.ts` (+ specs) (modify — the three actions, the extended list type from `@ikaro/types`)
- `apps/web/features/billing/hooks/useDeleteTenant.ts`, `useRetryPurge.ts`, `usePurgeJobProgress.ts` (+ specs) (new); `useOperatorAccounts.ts` (modify)
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (modify)
- `apps/web/e2e/platform-owner.spec.ts` (modify — the new row actions for the owner) and `apps/web/e2e/helpers/billing/account-ui.ts` (modify — helpers, not spec bodies)
- `journeys/platform/prototypes/accounts/dev-notes.md`, `journeys/platform/accounts.md` (modify — the resolved open items)

**Acceptance criteria — product:**
- [ ] The operator sees Excluir per row with the right availability, can delete (typed slug, reason) and watch progress `n/9` until the row disappears; a failed or stalled job shows the participant (when known) and a working retry.
- [ ] Ikaro's own tenant shows no actions; an exempt tenant has Excluir disabled until its exemption is removed and it has been suspended 24 hours (UC-147 A6).
- [ ] Every visible string exists in pt-BR and en; the screens match the prototype states (loading, validation, submitting, error, success).
- [ ] DEFERRABLE (stated): the three open items above are decided at story-discovery, not by default.

**Acceptance criteria — technical:**
- Unit (Vitest):
  - [ ] `AccountRow` per state: own tenant, active, suspended, exempt, job `REQUESTED/IN_PROGRESS/FAILED`, stalled, provider-incomplete
  - [ ] Delete form: slug mismatch blocks submit, reason ≤ 500, submitting disables, server refusal shown in the action pane (`FeedbackMessage`, no hand-written `role="alert"`)
  - [ ] Progress hook polls only while a job is in flight and stops on `COMPLETED`/`FAILED`; axe has no violations on the three pages
- E2E:
  - [ ] Playwright (owner): suspend and delete a throwaway tenant suspended for 24 hours or more (dev clock advanced) by typing its slug and see progress, and see Excluir disabled with its date for one suspended less (full path in S24; this spec covers the screens)
- [ ] Negative guarantee: Excluir is never enabled for the own tenant, an active tenant, an exempt tenant or a tenant suspended for less than 24 hours (component spec per case, and the page refusal of UC-147 A8 for a stale list: an exempt or not-yet-eligible tenant loads the account and shows the refusal with the date instead of the form; the disabled state shows the date when `deleteAvailableAt` is set)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

### M27-S20 — Manager discard page: "Descartar este teste" replaces the interim message (UC-141, UC-127 A3) ✅ Done

**Agent:** `frontend-ts`
**Complexity:** M
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, § A form's error or success message lives in the action pane; `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `journeys/manager/billing.md`; `journeys/manager/prototypes/billing/dev-notes.md` (discard section)
**Dependencies:** M27-S16b
**Pattern:** The existing cancel-page pattern (`app/dashboard/billing/cancel/page.tsx` + `CancelSubscriptionPage`): a separate action page opened from the billing page, a mutation hook, the action pane for feedback.

**Description:**
Replace the interim "contact Ikaro" line (`discardInterim` in `BillingSummaryNotices.tsx` and the `billing-view-model.ts` flag that feeds it) with a real "Descartar este teste" button, shown when the summary's `canDiscard` is `true`, linking to a new `app/dashboard/billing/discard/page.tsx` (`DiscardTrialPage`, name confirmed at discovery). The page reuses `BillingActionPane` (`apps/web/features/billing/components/BillingActionPane.tsx`) and `FeedbackMessage` as `CancelSubscriptionPage` does, and reads the tenant slug for the typed-slug check from `useTenant().tenantSlug` (specs mock `useTenant`). The page states what happens (the tenant is suspended at once and is erased automatically by the first daily run at or after 24 hours of suspension (a tenant already suspended for 24 hours or more, at the next run); S16b decided: the ordinary rules apply, so until the purge is requested the manager can still reactivate by paying; the copy may say so), what is erased, what is kept (the provider's customer record under fiscal duty, the audit entry; backups and storage trash up to 7 days), that the slug is freed, and the same tax id can start a new trial, only after the erase, about a day later; the manager types the tenant slug; submit calls `POST /v1/billing/discard`. After the `200` the page shows the "Descartando…" state **from the response itself**: the tenant is suspended, but the `MANAGER_BILLING` policy keeps the billing page reachable until the purge is requested; the page never polls the billing summary and ends on a static closing message built from `purgeAt` with a sign-out link, and reopening the billing page shows the suspended page whose `SELF_DISCARD` banner names the erase date. Refusals render in the action pane: `BILLING_DISCARD_NOT_ALLOWED` (a neutral heading that covers ever-paid, exempt, and operator-suspended), `BILLING_PURGE_IN_PROGRESS`, `400` slug mismatch (also blocked on the client). UC-127 A3 offers sign-in guidance only for the same verified Google account when enabled. The manager must authenticate before seeing or executing discard. **Prototype gaps from the discovery are now drawn** in `journeys/manager/prototypes/billing/` (`10`, `10b` submitting, `10c` slug mismatch, `10d` not allowed, `10e` error, `10f` "Descartando…"); the prototype's file map names `DiscardTrialPage` as a proposal and the code wins. Copy is localized in both locales.

**Prototype references:** `journeys/manager/prototypes/billing/10-discard-trial-confirm.html`, `10b-discard-submitting.html`, `10c-discard-slug-mismatch.html`, `10d-discard-not-allowed.html`, `10e-discard-error.html`, `10f-discarding.html`, `dev-notes.md`.
**Backend HTTP surface:** none (consumes S16b).
**BFF endpoint spec:** none new (consumes `POST /v1/billing/discard`).
**New migration / i18n keys / env vars / feature flags:** i18n keys in both `web.json` files under `dashboard.billing.discard.*` (the sibling is `dashboard.billing.cancel`); the existing `dashboard.billing.summary.discardInterim` key (line 3698 in both `web.json` files) is removed from both locales in the same change, together with `discardInterim` in `billing-view-model.ts` (type at line 98, `discardInterimOf` at line 242, assignment at line 270; replaced by `showDiscard`) and its spec assertions. The UC-127 A3 copy under `hotsite.ikaroTrial.alreadyUsed` (`restartHint`, line 705 in both files) changes too.

**Files to create/modify:**
- `apps/web/shared/lib/billing/feature-registry.ts` and spec — register `/dashboard/billing/discard`. Update `apps/web/features/billing/components/public/TrialAlreadyUsedNotice.tsx` and `TrialEntryFlow.tsx`, their specs and both locales for UC-127 A3. Use only the session’s verified `existingTenantSlug` only. Preserve contact-only behaviour for tax-only matches. Test that `TrialFormBanners.tsx` stays generic on an ambiguous submit rejection.
- `apps/web/app/dashboard/billing/discard/page.tsx` (new; thin, tenant name from the session claims like `cancel/page.tsx`)
- `apps/web/features/billing/components/DiscardTrialPage.tsx` (+ `.spec.tsx`) (new), with its sub-components `DiscardCopy.tsx`, `DiscardSlugField.tsx`, `DiscardClosing.tsx` (+ specs) (new, split to respect the 200-line `.tsx` function cap)
- `apps/web/features/billing/components/ConfirmBlock.tsx`, `ConfirmPaneButtons.tsx` (+ specs) and `apps/web/features/billing/hooks/useFirstValue.ts` (+ spec) (new — extracted from `CancelSubscriptionPage.tsx`'s local `Block`, `CancelButtons` and `useFirstValue`), `apps/web/features/billing/components/CancelSubscriptionPage.tsx` (+ spec) (modify — uses them; behaviour unchanged, spec stays green)
- `apps/web/features/billing/model/billing-summary-actions.ts` (+ spec) (modify — the outlined red "Descartar este teste" pane button after "Cancelar assinatura", `BILLING_DISCARD_HREF`) and `apps/web/features/billing/components/BillingSummaryTab.tsx` (+ spec) (modify — the `discard` label); `apps/web/features/billing/model/billing-view-model.ts` (+ spec) (modify — `discardInterim` replaced by `showDiscard`); `apps/web/features/billing/components/BillingSummaryNotices.tsx` (+ spec) (modify — the interim notice removed). `apps/web/features/billing/test/billing-test-data.ts` (verify-only: `canDiscard` default)
- `apps/web/features/billing/hooks/useDiscardTrial.ts` (+ spec) (new), `apps/web/features/billing/hooks/useBillingSummary.ts` (+ spec) (modify — `invalidateBillingReads` takes an opt-in `refetch: false`), `apps/web/features/billing/api/billing.ts` (+ spec) (modify — `discardTrial`), `apps/web/features/billing/model/discard-outcome.ts` (+ spec) (new — refusal mapper and slug-equality helper)
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (modify)
- `apps/web/e2e/billing-discard.spec.ts` (new; a separate spec because it destroys its throwaway tenant, so it cannot be a `test.step` of `billing-cancel-reactivate.spec.ts`), `apps/web/e2e/helpers/billing/billing-page.ts` (modify — `BillingPaneKey` gains `'discard'`)
- `apps/web/proxy.ts` (verify-only: the `/dashboard/billing` prefix is already manager-only)
- `journeys/manager/prototypes/billing/dev-notes.md` (drop the "interim/deferred" notes; correct the `10f` note at line 398 — the billing page stays reachable after the `200`), `journeys/manager/billing.md`, `journeys/guest/prototypes/ikaro-trial/dev-notes.md` (the `03c` "until M27" notes) (modify)

**Acceptance criteria — product:**
- [ ] A manager of a never-paid trial sees "Descartar este teste", confirms by typing the slug and ends on the "Descartando…" message; reopening the billing page shows the suspended page whose `SELF_DISCARD` banner names the erase date.
- [ ] A tenant that cannot discard sees no button (and, if reached directly, the refusal in the action pane).
- [ ] The page never promises an e-mail and states the 7-day residuals.
- [ ] All copy in pt-BR and en; the old interim message is gone.

**Acceptance criteria — technical:**
- Unit (Vitest):
  - [ ] `DiscardTrialPage.spec.tsx`: a typed slug equal to `useTenant().tenantSlug` enables submit and a different one keeps it blocked with the field message; the submitting state ("Descartando…", field read-only, "Cancelar" disabled)
  - [ ] `DiscardTrialPage.spec.tsx`: `BILLING_DISCARD_NOT_ALLOWED`, `BILLING_PURGE_IN_PROGRESS`, the slug-mismatch `400` and a `5xx` each render in the action pane `FeedbackMessage` (no hand-written `role="alert"`); `canDiscard` false reached directly shows the refusal, not the form; a non-MANAGER session renders nothing and makes no request
  - [ ] `DiscardTrialPage.spec.tsx` (pt-BR and en): the `200` ends on the static closing message built from the response's `purgeAt` in the tenant timezone, with a sign-out link; the copy never promises an e-mail, states the 7-day residuals, and for a tenant already suspended for more than 24 hours states the `purgeAt` date, never a fresh 24 hours
  - [ ] `discard-outcome.spec.ts`: each error code maps to its refusal kind; the slug-equality helper
  - [ ] `billing-summary-actions.spec.ts`, `billing-view-model.spec.ts`, `BillingSummaryNotices.spec.tsx`: the discard pane button exists only when `canDiscard` is `true`, after "Cancelar assinatura"; the interim line and `discardInterim` are gone
  - [ ] `TrialAlreadyUsedNotice.spec.tsx`, `TrialEntryFlow.spec.tsx` (both locales): the sign-in guidance appears only with the verified `existingTenantSlug`; a tax-only refusal stays contact-only and shows no slug; `TrialFormBanners.spec.tsx`: an ambiguous submit rejection stays generic
  - [ ] `feature-registry.spec.ts`: `/dashboard/billing/discard` is listed in `UNGATED_ROUTES`; `CancelSubscriptionPage.spec.tsx` stays green after the extraction
- Hook:
  - [ ] Negative guarantee (`useDiscardTrial.spec.tsx`): with a mounted `useBillingSummary` observer, no summary request is made after the `200` (the reads are only marked stale, `refetch: false`); reopening the billing page reads fresh
- E2E:
  - [ ] Playwright (`billing-discard.spec.ts`): a fresh never-paid tenant opens the Resumo, uses the pane button, types its slug and lands on the closing message (using the throwaway-tenant helper; the erasure itself is verified in S24)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-22):**
- **Pattern:** plain composition following `CancelSubscriptionPage` (an action page, a mutation hook, the action pane for feedback) — force: the discard page is the second consumer of the cancel page's `Block`, button pair and `useFirstValue`, so they are extracted inside `features/billing` (decided by: user, option A) instead of copied. No new `ui/` component: three confirm pages exist (`CancelSubscriptionPage`, `DeactivateConfirmPage`, the customer `ConfirmPage`) but are drawn differently, and the UI layer model in `docs/ENGINEERING_RULES_FRONTEND.md` promotes a frame only when 3 or more places draw it the same way.
- **Decisions:** 1. The "Descartar este teste" button lives in the action pane built by `billing-summary-actions.ts`, beside "Cancelar assinatura", not in `BillingSummaryNotices` (evidence: `journeys/manager/prototypes/billing/dev-notes.md:90`; author). 2. After the `200` the hook marks the billing reads stale without refetching (`refetch: false`); a plain `invalidateBillingReads` would refetch a mounted summary observer and break "no summary request after the 200" (reviewer-accepted, `apps/web/features/billing/hooks/useBillingSummary.ts:39`). 3. The product criterion "the billing page is no longer reachable" is corrected: the page stays reachable under the `MANAGER_BILLING` policy and shows the `SELF_DISCARD` banner (reviewer-accepted; `docs/USE_CASES.md` UC-141). 4. UC-127 A3 stays in this story as sign-in guidance only: the dashboard login accepts only `tenantSlug` (`apps/web/app/dashboard/login/page.tsx:7`), so there is no return path to the discard page and the copy tells the manager to open Assinatura (evidence). 5. The closing copy is built from `purgeAt` ("first daily run at or after 24 hours"), with no e-mail promise and no exact execution time (evidence: this story's description). 6. The leave button of the confirmation is "Cancelar" (its primary is a destructive action, not a cancellation: `docs/ENGINEERING_RULES_FRONTEND.md` § Which label for which kind of screen); the refusal screen keeps "Voltar" (PR review round 1). 7. The confirmation and the closing message say the discard can still be undone until the deletion starts, by reactivating and paying (decided by: user, 2026-12-22, on PR #958; S16b decision 2), and that an already-blocked account keeps its original 24-hour count; only the erasure itself is irreversible.
- **Design review:** `DiscardTrialPage` → `useDiscardTrial` + `discard-outcome` → `bffClient` `discardTrial`; no port, plain HTTP through the existing client · second adapter n/a · likely next changes: a third billing confirm page reuses `ConfirmBlock`/`ConfirmPaneButtons` (1 new file); an operator-side delete confirm reuses the slug field (extract it, 2 files). Not a hot path.
- **Out of scope / Non-goals:** backend and BFF (S16b owns them), the purge sweep, operator screens, a new `ui/` primitive, any polling of the summary, a deep link from sign-in to the discard page (the login has no return path).
- **Independent review:** Codex, 1 round, `BLOCKED_NEEDS_DECISION` (0 critical, 2 important accepted, 2 questions dropped, the open sign-up navigation point settled by the login evidence above); no second round because the rework was small and backed by code evidence.
- **Not verified:** the throwaway-tenant helper options in `apps/web/e2e/helpers/billing/provisioning.ts` for a never-paid tenant; which sign-out link component the closing message reuses (`Sidebar.tsx` and `MoreSheet.tsx` have one); whether `docs/API_CONTRACTS.md` needs an edit.

---

### M27-S22 — Daily eligibility sweep and the seven-day warning ✅ Done

**Agent:** backend-ts
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` UC-132 (steps 1–3, A1–A5); `docs/DOMAIN_EVENTS.md` `TenantPurgeWarning`; `docs/BOUNDED_CONTEXTS.md` § Communication Patterns; `docs/ENGINEERING_RULES_BACKEND.md` § Adding a new notification type, § Event Handlers, § Transactions; `docs/ENGINEERING_RULES_TESTING.md` § Standalone index for a cross-tenant system job; `docs/DATABASE_SCHEMA.md` § Schema: `billing` (subscriptions columns and indexes)
**Dependencies:** M27-S13, M27-S16b, M27-S03 (`purge_requested_at` exclusion), M27-S15
**Pattern:** System job over the shared tenant-runner-free cross-tenant selection, like `SweepSubscriptionStatusesJob` (keyset paged by id, **one transaction per subscription**), delegating each tenant to a use case; Billing publisher + Notification handler (the Billing-event → Notification mapping pattern of M26-S11/S12). No new table, no new event, no new topic.

**Decision (owner, 2026-12-19): one warning, seven days before, and that is all.** The automatic clean-up sends one `TenantPurgeWarning` e-mail seven days before the purge and then purges. There is no 30-day warning, no notice table, no notice id, no receipt event, no delivery reconciliation and no replacement flow. A tenant that is reactivated or pays before the purge is simply no longer suspended, so its mark is cleared (already built, `Subscription` reactivation) and the next suspension starts over. The mark means "handed to Notification" (the event is in the outbox in the same transaction as the mark), not "the mail server accepted it": delivery is Notification's ordinary at-least-once retry, and a failed send raises the alert of S23.

**Description:**
`RunTenantPurgeSweepJob` has no rollout flag (decided 2026-12-21, user, at S16b): its scheduler job ships paused, and publishing a manual trigger is a deliberate operator action. It pages by id (keyset), excluding Ikaro's own tenant, exempt tenants and subscriptions with `purge_requested_at` set, and takes each candidate in its own transaction under B-R1 (`findByTenantIdForUpdate`), re-reading the whole rule. The nominal deadline is `suspended_at` + 90 days (never paid) or 180 days (paid at least once). Per subscription:
1. **Not yet warned** (`purge_warning_7_sent_at` is null) and `now >= nominal deadline − 7 days`: resolve the recipient (billing e-mail, else `null` and the managers), set `purge_warning_7_sent_at = now` and enqueue `TenantPurgeWarning` through `IOutboxPublisher` in the same transaction. `purgeAt` in the event is the effective date (below). A tenant already past its nominal deadline when the job first runs is warned the same way and waits the seven days.
2. **Warned** and `now >= max(nominal deadline, purge_warning_7_sent_at + 7 days)`: call `RequestTenantPurgeUseCase` with reason `SUSPENSION_AGE`.
3. Otherwise nothing.

The effective date (`Subscription.purgeAt`, shown in the manager's summary and in the e-mail) is the nominal deadline until the warning is marked, and `max(nominal deadline, mark + 7 days)` after it. Before the mark the date is a lower bound. Reactivation already clears the mark.

The same job also selects a tenant suspended with the reason `SELF_DISCARD` once `suspended_at` is 24 hours old and requests the purge with reason `SELF_SERVICE_DISCARD`, with no warning e-mail (the manager discarded it deliberately); for it `purgeAt` is `suspended_at + 24 h` and the selection also requires `purge_requested_at` unset and no job in flight (S13 rechecks under B-R1). The operator delete is an explicit action outside this rule. S15 owns failed and stalled jobs.

**Backend use case steps:**
**UC-132 — sweep:** `RunTenantPurgeSweepJob` pages the candidates and calls one use case per subscription (`SweepTenantPurgeUseCase`: lock, re-read, one of the three branches above). The mark save and the outbox enqueue share one `txManager.run()`; no network I/O inside it.
**UC-132 — warning e-mail:** `TenantPurgeWarningHandler` (`skipWhenSuspended: false`) invokes one use case, `SendTenantPurgeWarningNotificationUseCase`, which checks that the tenant still exists and has no purge requested, uses `TENANT_PURGE_WARNING` for the billing e-mail or the managers, localizes `purgeDate` in the tenant timezone and sends only while `TenantAccessPort.getAccess(tenantId).operational` is false (a tenant reactivated or paid since the event sends nothing). One neutral template for every suspension reason (decided at discovery): its text says to settle the payment or, if Ikaro suspended the account, to contact support. No export promise. When the send throws, the handler logs `notification_purge_warning_failed` (`warn`: `tenantId`, `eventId`, no address) and rethrows, so Pub/Sub retries it and S23 alerts on the line.
**Backend HTTP surface:** none in this story (the cron controller route and trigger are S23).
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none for env vars (no rollout flag, see S16b). One migration (`<next>-DropPurgeWarning30SentAt`, the pre-production exception of `docs/DEFINITION_OF_DONE.md`: no live rows) drops `subscriptions.purge_warning_30_sent_at`, which only the removed 30-day warning would have used; register it in `integration-global-setup.ts` and update `docs/DATABASE_SCHEMA.md`. No locale key is new: `TENANT_PURGE_WARNING` and its two locale entries exist from M26-S11 (the `daysBefore` variable is always 7); the text of `TenantPurgeWarning.manager` in `packages/i18n/locales/{pt-BR,en}/notifications.json` is reworded to cover both a payment suspension and an Ikaro (OPERATOR) one, with the same variables. The text is read from that file at send time (`1748500000050-SeedBillingTemplates.ts` comment), so no notification migration is needed. The migration timestamp is `1748500000063` (highest found: `…062-AddSelfDiscardSuspensionReason`).

**Carried from M27-S13 (discovery 2026-12-16):** S13 registers `SUSPENSION_AGE` fail-closed in `domain/purge-admission.ts`. This story replaces that placeholder with the real rule: the subscription has been suspended for its 90 or 180 days **and** `purge_warning_7_sent_at` is set **and** at least seven full days old. Age alone, or a warning marked less than seven days ago, never admits (boundary tests at exactly 7 days and 6 days 23 h 59).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/jobs/run-tenant-purge-sweep.job.ts` (+ `.spec.ts`, `.integration.spec.ts`) (new)
- `apps/backend/src/contexts/billing/application/use-cases/sweep-tenant-purge.use-case.ts` (+ spec) (new)
- `apps/backend/src/contexts/billing/application/ports/subscription-repository.port.ts`, its TypeORM adapter and in-memory twin (+ specs) (modify — `findPurgeCandidates(afterId, limit, now)`)
- `apps/backend/src/contexts/billing/domain/subscription.aggregate.ts` (+ spec), `subscription.types.ts`, `purge-admission.ts` (+ spec) (modify — `markPurgeWarned(now)`, the real `SUSPENSION_AGE` rule, `purgeAt` with the seven-day floor, the 30-day field removed)
- `apps/backend/src/contexts/billing/domain/events/tenant-purge-warning.event.ts` (+ spec) and `apps/backend/src/test/builders/billing/tenant-purge-warning-event.builder.ts` (modify — `noticeId` and `suspendedAt` removed)
- `apps/backend/src/contexts/billing/infrastructure/entities/subscription.entity.ts`, `repositories/typeorm-subscription.mapper.ts`, `repositories/caching-subscription.repository.ts`, `apps/backend/src/test/builders/billing/{subscription,subscription-entity}.builder.ts` (modify — the 30-day field removed)
- `apps/backend/src/contexts/notification/infrastructure/events/tenant-purge-warning.handler.ts` (+ spec, integration spec), `apps/backend/src/contexts/notification/application/use-cases/send-tenant-purge-warning-notification/send-tenant-purge-warning-notification.use-case.ts` (+ specs) (new)
- `apps/backend/src/contexts/notification/domain/billing-notification-template-key.mapping.ts` (+ spec) (modify only if the variables change; the row exists)
- `apps/backend/src/contexts/billing/infrastructure/migrations/<next>-DropPurgeWarning30SentAt.ts` (new), `docs/DATABASE_SCHEMA.md` and `apps/backend/src/test/integration-global-setup.ts` (modify with it); `<next>-AddSubscriptionsPurgeSweepIndex.ts` only if the EXPLAIN of `IDX_billing_subscriptions_suspended_at` shows it is needed
- `packages/i18n/locales/pt-BR/notifications.json` and `packages/i18n/locales/en/notifications.json` (modify — `TenantPurgeWarning.manager` neutral text, same variables)
- `apps/backend/src/test/builders/billing/subscription*.builder.ts` and `integration-global-setup.ts` as listed; `docs/DOMAIN_EVENTS.md` § TenantPurgeWarning, `docs/USE_CASES.md` UC-132 header, `docs/DATABASE_SCHEMA.md`, `docs/BOUNDED_CONTEXTS.md` (modify — the "built"/"planned" wording and the dropped column)
- Billing and Notification modules (no env or Terraform change); the Notification use case injects the shared `TenantAccessPort` (verify `pnpm dep-cruise` accepts the import before writing it). The integration spec also asserts the sweep skips a `SELF_DISCARD` tenant that paid and was reactivated before the purge request (moved here from S16b, whose sweep does not exist yet).

**IAM / permissions:** the event and its topic exist from M27-S02, but the new `send-tenant-purge-warning-notification` consumer is a **new subscription**: `pubsub-catalog.json` is regenerated (found at implementation: the original text said no catalog change), so the PR carries the `infra-app-mix-ok` label and, after the merge, the **Foundation apply** (dispatch `foundation-deploy.yml` with `apply=true` from `main`, review both plans, approve `staging-foundation` then `production-foundation`; check the IAM on the new subscription and its `-dlq` topic).
**PR sequence:** one PR (label `infra-app-mix-ok`), then the post-merge Foundation apply.
**Live-verification check (post-merge):** the environment apply (`envs/staging`, `envs/prod`) creates the new subscription and its `-dlq` topic (check the apply log or `gcloud pubsub subscriptions describe`); then the Foundation apply logs show `Creation complete` for their IAM members in staging and production. The scheduler job does not exist until S23, so nobody is warned or purged before then.
**Deviation recorded at implementation:** the selector is `findPurgeCandidatesForJob(now, limit, after?)`, a keyset on `(suspended_at, tenant_id)` like its sibling and ordered like `IDX_billing_subscriptions_suspended_at`, not `findPurgeCandidates(afterId, limit, now)`. `RequestTenantPurgeUseCase` and the sweep share `TenantPurgeRequesterService` because a use case never imports another use case.

**Acceptance criteria — product:**
- [ ] Age alone never suffices. At the 90/180-day boundary a tenant is purged only when its warning is at least seven full days old, including a tenant already overdue when the job first runs (warned that day, purged seven days later).
- [ ] One warning e-mail is sent per suspension, seven days before the effective date, with one neutral text that names both ways out (settle the payment, or contact support when Ikaro suspended the account). A tenant reactivated or paid before the purge gets no purge and no e-mail, even from a redelivered warning, and a later suspension is warned again.
- [ ] With its scheduler job paused nothing runs, so nothing is purged and nothing is warned.
- [ ] A discarded trial is erased automatically by the first daily run at or after 24 hours of suspension, with no warning e-mail.
- [ ] A `SELF_DISCARD` tenant that is reactivated, paid or no longer `SELF_DISCARD` between selection and the recheck is not purged (race test under B-R1)
- [ ] A job stuck after acceptance shows as failed or stalled and is retried by hand (S15).

**Acceptance criteria — technical:**
- Unit:
  - [ ] `purge-admission.spec.ts`: `SUSPENSION_AGE` admits only a suspended, non-exempt subscription past its 90 (never paid) or 180 (paid) days with `purge_warning_7_sent_at` set and at least 7 days old; refused at 6 d 23 h 59 and at no mark; admitted at exactly 7 d
  - [ ] `subscription.aggregate.spec.ts`: `markPurgeWarned(now, correlationId, recipientEmail)` marks once and raises one `TenantPurgeWarning` (a second call raises nothing); `purgeAt` is the nominal date before the mark and `max(nominal, mark + 7 d)` after it, and `suspended_at + 24 h` for `SELF_DISCARD`; reactivation clears the mark
  - [ ] `sweep-tenant-purge.use-case.spec.ts` (InMemory ports): not yet warned and `now >= nominal − 7 d` marks and publishes, boundary at exactly 7 d before and 1 s earlier; an overdue tenant is warned that day and not purged; a warned tenant at `max(nominal, mark + 7 d)` calls `RequestTenantPurgeUseCase` with `SUSPENSION_AGE`; `SELF_DISCARD` at exactly 24 h requests `SELF_SERVICE_DISCARD` with no warning, not at 23 h 59; `NON_PAYMENT`/`OPERATOR` never selected by the discard rule; exempt, owner tenant and `purge_requested_at` set are skipped
  - [ ] `run-tenant-purge-sweep.job.spec.ts`: pages by keyset over more than one page, one failing tenant does not stop the others and the first error is rethrown after the run line is logged
  - [ ] `send-tenant-purge-warning-notification.use-case.spec.ts` and `tenant-purge-warning.handler.spec.ts`: recipient is the billing e-mail else the managers; `purgeDate` in the tenant timezone; both locales render with no "export" text; nothing is sent when `getAccess().operational` is true (reactivated); `notification_purge_warning_failed` (`warn`: `tenantId`, `eventId`, no address) is logged and the error rethrown on a failed send; the subscription literal is `{ skipWhenSuspended: false, skipWhenPurging: true }`
- Integration:
  - [ ] `run-tenant-purge-sweep.job.integration.spec.ts` **Race (B-R1):** a reactivation racing the purge branch: the reactivated tenant is not purged; a `SELF_DISCARD` tenant that paid and was reactivated before the request is skipped
  - [ ] same spec: the mark and the outbox row commit together (read back both) and no publish happens inside `txManager.run()`; a second run the same day sends nothing
  - [ ] same spec: `EXPLAIN` of the candidate selection uses an index (recorded in the story); a new standalone index only if it does not
  - [ ] `tenant-purge-warning.handler.integration.spec.ts`: a warning redelivered after reactivation or after the purge request neither sends nor writes a `notification_logs` row; a redelivery after a send is deduped by `eventId`
- Tenant isolation:
  - [ ] the sweep integration spec seeds tenants A and B: warning, mark and purge request for A never touch B; `notification_logs` rows carry the right tenant
- E2E: none — covered by integration; the spanning path is S24
- [ ] Negative guarantees (each pinned by a named test above): an `exempt` tenant (Ikaro's own tenant is always exempt) is never selected; a tenant with `purge_requested_at` set is never selected twice; a reactivated tenant gets no e-mail
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-22):**
- **Pattern:** system job over a cross-tenant keyset selection, one transaction per subscription, delegating to one use case; Billing event consumed by a Notification handler — force: the job must not starve rows it skips and one failure must not stop the others.
- **Decisions:** 1. Warning e-mail copy → one neutral template for every reason, reworded in both `notifications.json` files, no new key or migration (decided by: user; the story's "OPERATOR copy points to support" is dropped as a separate text). 2. Event emission → `Subscription.markPurgeWarned(now, correlationId, recipientEmail)` raises `TenantPurgeWarning` and the use case publishes pending events in the same transaction (decided by: user, recommendation; precedent `SubscriptionSuspended`, `subscription.aggregate.ts` ~L1381). 3. Handler flags `{ skipWhenSuspended: false, skipWhenPurging: true }` (evidence: `subscription-suspended-notification.handler.ts`; S21 left the value to S22). 4. A reactivated tenant gets no e-mail: the use case reads the shared `TenantAccessPort` and sends only while `operational` is false (reviewer finding, accepted; the purge gate alone cannot cover reactivation). 5. Lock order: the warning branch takes B-R1 and writes the mark and outbox in one transaction; the purge branch reads without a lock and calls `RequestTenantPurgeUseCase` outside the sweep's transaction (it takes B-R1 itself and re-checks; `txManager.run()` never joins a transaction). 6. The owner tenant is excluded because it is always exempt (`docs/DATABASE_SCHEMA.md` exempt row); a test pins it, no extra port call.
- **Design review:** `SweepTenantPurgeUseCase` → ISubscriptionRepository (`findPurgeCandidates`) + InMemory twin, CLOCK, TRANSACTION_MANAGER, DOMAIN_EVENT_PUBLISHER, `RequestTenantPurgeUseCase` · likely next changes: another warning lead (one constant + selection), another reason (`purge-admission.ts` + selection). Load: daily cron, keyset pages of `BILLING_JOB_PAGE_SIZE`, one short transaction per candidate, no network I/O inside it.
- **Out of scope / Non-goals:** the cron route, trigger, scheduler and alerts (S23); failed/stalled jobs (S15); any UI; a second e-mail template.
- **Independent review:** Codex, 1 round, VERDICT BLOCKED_NEEDS_DECISION (1 Critical accepted and resolved by decision 4; the review reports it was incomplete and could not support approval) · no second round.
- **Not verified:** the `EXPLAIN` of the candidate query (run it first, with the two thresholds and `has_ever_paid`); that `pnpm dep-cruise` allows the Notification use case to import the shared `TenantAccessPort`; whether `docs/BUSINESS_LOGIC_REFERENCE.md` has a Billing purge section to update.

---

## Wave 6 — Operations and spanning verification

### M27-S23 — Daily selection trigger, paused scheduler, alerts and runbooks (infra)

**Agent:** `devops + backend-ts`
**Complexity:** L
**Docs to load:** `infra/terraform/README.md` § New-resource PR-sequencing playbook (row "A new Pub/Sub topic … cron trigger" and row "A new plain env var"), § IAM binding review discipline, § Gotchas; `infra/terraform/foundation/README.md`; `docs/ENGINEERING_RULES_INFRA.md` § Cloud Run CPU throttling; `docs/OBSERVABILITY_STRATEGY.md` § Where a change belongs; `docs/RUNBOOKS.md` § Billing; `docs/GITHUB_WORKFLOWS_GUIDELINES.md`; `docs/discovery/tenant-purge/tenant-purge.md` decisions 14, 15, 18, 24 and CAND-09
**Dependencies:** M27-S15 (the alert signals), M27-S22 (the job it triggers)
**Pattern:** The existing billing cron shape: a trigger handler (`registerTrigger`) + a cron controller route + a catalog line + a `google_cloud_scheduler_job` in `modules/scheduler`'s `locals.jobs`, created **paused** through the same `paused_job_keys` mechanism M26 uses; monitoring in `billing_alerts.tf`.

**Description:**
The daily job and its alerts do not exist yet (`pubsub-catalog.json` has the six `cron-billing-*` entries, no purge entry; staging has no paused-job wiring at all, only prod does). There is one scheduler job: S15 dropped the five-minute recovery cron (2026-12-19), so nothing runs between daily selections. Keep the job paused initially. **App half:** `TenantPurgeTrigger` handler (`registerTrigger` for `cron-billing-tenant-purge`, like `reminders-trigger.handler.ts`), the cron route `POST /cron/billing-tenant-purge` in `cron-billing.controller.ts` calling S22's `RunTenantPurgeSweepJob`, the name added to `cron-trigger-names.constants.ts`, `pubsub-catalog.json` regenerated (`pnpm --filter @ikaro/infra-scripts run pubsub-catalog`). **Infra half:** the scheduler job `ikaro-cron-billing-tenant-purge` in `modules/scheduler` `locals.jobs` (mandatory in the same PR: `variables.tf` rejects a catalog `cron-*` topic with no job); created **paused in staging and production** (decision 14: the cron stays disabled until every participant ships): prod adds the key to `local.paused_billing_scheduler_jobs`; **staging gets new wiring** (`paused_job_keys` on the scheduler module and `billing_paused_scheduler_jobs` on the monitoring module in `envs/staging/main.tf`, which today pass neither); monitoring in `billing_alerts.tf`: a "did not run" alert on `billing_tenant_purge_run` (disabled while the job is paused; the daily alert window is capped at 25 h, a job that never reports must violate), a **purge DLQ** alert (undelivered messages in the dead-letter subscriptions of the purge consumers: a transient error that outlasted Pub/Sub's retries leaves the job `IN_PROGRESS` and this is the operator's signal; the metric, the consumer list and the policy shape are settled at this story's discovery), a **`FAILED` job** alert (`billing_purge_job_failed`, S15), a purge-warning failure alert (`notification_purge_warning_failed`, S22), an **provider-incomplete** alert (`billing_purge_provider_incomplete`, S11) and a `billing_payment_during_purge` alert (decision 8: the operator returns the money by hand), dashboard tiles, runbook links. **Foundation:** the scheduler-publisher grant now derives from the pubsub catalog, so no Foundation code change and no second PR is needed (verified against the code at the 2026-12-14 audit). After merge, the post-merge **Foundation apply** (dispatch `foundation-deploy.yml` with `apply=true` from `main`, review both plans, approve `staging-foundation` then `production-foundation`) provisions the new topic's grants. **Runbooks** (`docs/RUNBOOKS.md` § Billing): "Purge" (nine steps, the stuck/failed alerts, retry), "Provider incomplete" (cancel the open charges by hand in the provider dashboard), "Payment during a purge" (return the money by hand; Ikaro performs no refunds), "After a database restore" (find the purged tenants in the `tenant_purge_completed` log and run the delete again), the staging exempt-tenant guard, the LGPD data-subject erasure response time (**open item: a product/legal number the owner supplies**, M17-S51). Production stays paused (activation is deferred).

**Backend HTTP surface:** extend `cron-billing.controller.ts` with `POST /cron/billing-tenant-purge` under the existing cron guard.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none new. Register the trigger name and catalog entry.

**Files to create/modify:**
- `apps/backend/src/contexts/billing/infrastructure/events/tenant-purge-trigger.handler.ts` (+ spec), `cron-trigger-names.constants.ts` (modify), `apps/backend/src/contexts/billing/infrastructure/controllers/cron-billing.controller.ts` (+ `cron-billing.controller.spec.ts`), `apps/backend/http/billing/cron.http` (modify), `apps/backend/src/contexts/billing/billing.module.ts` (modify)
- `infra/terraform/pubsub-catalog.json` (regenerated), `infra/terraform/modules/scheduler/main.tf` (+ `tests/`) (modify — the job), `infra/terraform/modules/scheduler/variables.tf` (modify — `cron_topic_ids` description and the validation's hard-coded "all 14" list and message become 15 with `cron-billing-tenant-purge`. Update resource and validation fixtures, reject a missing key and an unknown sixteenth trigger), `infra/terraform/envs/prod/main.tf` (modify — pause list), `infra/terraform/envs/staging/main.tf` (modify — new pause wiring)
- `infra/terraform/modules/monitoring/billing_alerts.tf`, `variables.tf` (+ `tests/`) (modify — the schedule alert plus all operational alerts listed below, tiles; the "did not run" alert is an entry in `local.billing_job_alerts` (line 47), which the `for_each` resource at line 713 turns into a policy, enabled unless the job is in `billing_paused_scheduler_jobs`)
- `infra/terraform/README.md` (modify — the cron-count row that still says 80 or the old list, so it matches the catalog)
- `docs/RUNBOOKS.md`, `docs/OBSERVABILITY_STRATEGY.md` (modify)

**Acceptance criteria — product:**
- [ ] The schedule starts paused. Until S25b even a manually published daily trigger cannot initiate automatic selection.
- [ ] The operator is paged for a purge job stuck, `FAILED`, provider-incomplete, purge-warning failure, a dead-lettered purge message, a payment landing during a purge, or a day with no purge run (only when the job is enabled), with a runbook link on each alert.
- [ ] The runbooks tell an operator what to do for each, including returning a payment by hand and running the delete again after a database restore (the affected tenants are in the `tenant_purge_completed` log), and deleting an active or exempt tenant (suspend it, remove any exemption, wait 24 hours of suspension, then delete).
- [ ] `docs/RUNBOOKS.md` carries the LGPD data-subject erasure response-time placeholder (owner supplies the number, M17-S51).

**Acceptance criteria — technical:**
- Unit:
  - [ ] The handler registers its own trigger and delegates to one use case. Verify the guarded route.
- Integration:
  - [ ] Run the cron route end to end; on an empty selection it changes nothing.
- [ ] Terraform scheduler and monitoring tests cover all 15 jobs, independent pause lists and missed-run alert enablement. Operational alerts remain active while paused.
- [ ] Both plans contain only the new job, pause wiring, subscriptions and related monitoring changes.
- [ ] Checkov / Tfsec clean
- [ ] `pubsub-catalog.json` regenerated and in sync; `env-contract` and `no-infra-app-mix` pass (`infra-app-mix-ok` label on PR1)
- [ ] `tsc --noEmit` clean, lint clean

**IAM / permissions:**

| Principal | Role | Resource |
|---|---|---|
| Cloud Scheduler publisher SA | `roles/pubsub.publisher` | topic `ikaro-cron-billing-tenant-purge` (Foundation grants; the topic does not exist until PR1 applies, so this binding **cannot** be in PR1) |
| Backend push subscriber / DLQ grants | per `pubsub-catalog.json` | derived by Foundation from the catalog on `main` (no code) |

**Live-verification check:** after apply verify the schedule initially PAUSED and its missed-run policy disabled in each environment. Check publisher IAM, push subscription and inspection DLQ for the topic. Verify all operational policies, including the purge DLQ alert. In staging publish one manual trigger while no tenant is eligible and observe the run log with zero candidates. At S25b prove the missed-run alert activates with its schedule. Missing evidence blocks activation.
**PR sequence:** row "A new Pub/Sub topic (… cron trigger) + its app code": **1 PR + 1 manual Foundation apply** (no Foundation PR: the grants derive from the catalog).
- PR1 (`envs/*` + app, **`infra-app-mix-ok`** label created with the PR: `gh pr create --label infra-app-mix-ok`): the handler, route and constant, regenerated `pubsub-catalog.json`, the `locals.jobs` entry, pause wiring (prod list, new staging wiring), monitoring alerts, runbooks.
- Manual step after PR1 merge: dispatch `foundation-deploy.yml` with `apply=true` from `main`, review the staging and prod plans, approve `staging-foundation` then `production-foundation`; verify with the IAM-policy read above. A merged Foundation PR applies nothing; skipping this step breaks nothing in CI and leaves the topic without grants.
**Notes for other owners:** the LGPD data-subject erasure response time is the owner's decision (M17-S51), recorded in `docs/RUNBOOKS.md` as a placeholder until supplied.

---

### M27-S24 — Spanning golden path: operator delete to erased tenant (UC-147, UC-132)

**Agent:** `fullstack-ts`
**Complexity:** L
**Docs to load:** `docs/TESTING_STRATEGY.md` § Mandatory Patterns, § Running Playwright locally; `docs/ENGINEERING_RULES_TESTING.md` § An integration test seeding fixtures under fixed/hardcoded tenant UUIDs, § An E2E test that computes "today", § Node's default V8 heap limit; `docs/USE_CASES.md` UC-132, UC-141, UC-147, UC-149; `journeys/platform/accounts.md`; `journeys/manager/billing.md`; `/tmp` tmpfs note (clear the Jest/node compile cache before local E2E)
**Dependencies:** M27-S05, M27-S06, M27-S07, M27-S08, M27-S09, M27-S10, M27-S11, M27-S12, M27-S13, M27-S14, M27-S15, M27-S19, M27-S20, M27-S21, M27-S22, M27-S23
**Pattern:** Playwright E2E per `docs/TESTING_STRATEGY.md` plus one backend integration test that drives the nine participants end to end with the real event bus adapter in-process; reusable flows live in `apps/web/e2e/helpers/billing/**`.

**Description:**
This story owns the **spanning scenarios** and nothing else. **Golden path A (operator delete):** an operator signs in on Ikaro's own tenant, suspends a throwaway tenant (the test then advances the non-production dev clock past 24 hours of suspension, `docs/RUNBOOKS.md` § Dev clock (non-production); before that the grid shows Excluir disabled with its available date) seeded with real rows in every context (bookings with attendees, customers, staff, loyalty entries and a redemption, notification logs, a chatbot session, a lead form, hotsite config, storage objects under `tenants/<id>/` and `tmp/<id>/`, a billing account with a trial registration); opens the delete page, types the slug and a reason; observes the grid row go `REQUESTED → "Excluindo… n/9"` with the root phase last; the tenant's manager session is denied immediately on this single local instance (the `purging` denial) and a logged-in customer session of that tenant gets `403 TENANT_SUSPENDED` after completion, never a `500` and never a throw (the public `/{slug}` page answers 404); when the job is `COMPLETED` the row disappears from the grid, `/{slug}` answers 404, the slug can be registered by a new tenant, **every erase target in the data map is empty for the tenant** (a schema-driven assertion that lists the data map's tables, so a new table without a participant fails the test), the kept rows exist (`subscriptions` marked, `charges`, `tenant_purge_jobs/steps`, `operator_audit` with the `DELETE_TENANT` reason code), the storage prefixes are empty, and `tenant_purge_completed` can be correlated. **Golden path B (manager discard):** a fresh never-paid tenant discards by typing its slug; the tenant is suspended with `SELF_DISCARD` and the closing message comes from the `200` response (`purgeAt`); the suspended billing page names the erase date; the test advances the dev clock 24 hours, the sweep requests the purge (reason `SELF_SERVICE_DISCARD`) and the end state is the same as A (trial eligibility freed: the same tax id can start a new trial). **Golden path C (system purge):** a suspended tenant aged past the threshold is picked up by the sweep (the clock helper advances time), warned seven days before, purged. **Failure and retry path:** a participant forced to fail (a test double that throws for BOOKING) leaves the job `FAILED` at once (a permanent error, S15) with the participant and code, retry completes it, and the root phase starts only after all eight. **Observation side confirmed:** the grid progress (`purgeJob` field, S18), the manager's closing message (from the `200`), and the logged-in customer's `403 TENANT_SUSPENDED` (and the public `/{slug}` 404) each have an asserting step; no step assumes a view that no story builds. **Tenant isolation:** a second throwaway tenant with the same kinds of rows is untouched, including a customer who has a row at both tenants (invariant 5: only the erased tenant's `customers` row is removed). **Honouring the traps:** fixtures use unique generated tenant UUIDs with symmetric complete setup/teardown (no corrupted shared Postgres state); "today" is computed through the app's tenant timezone helper, not the runner clock; a purged tenant is never the shared `autospa-premium` tenant (the reset-from-seed note applies to the other specs).

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Carried from M27-S13 (discovery 2026-12-16):** the final check that the data map (`docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md`) matches a migrated schema, including tables created outside a `CREATE TABLE` migration statement, is made here, once every participant's own schema-completeness guard exists (S06–S12, S14); S13 cannot make it earlier.

**Files to create/modify:**
- `apps/web/e2e/tenant-purge-operator-delete.spec.ts`, `tenant-purge-manager-discard.spec.ts`, `tenant-purge-system-sweep.spec.ts`, `tenant-purge-failure-retry.spec.ts` (new; test cases only)
- `apps/web/e2e/helpers/billing/purge-seed.ts`, `purge-assertions.ts` (new; seeding of the throwaway tenant across contexts and the schema-driven emptiness check), `apps/web/e2e/helpers/billing/index.ts` (modify — exports), `apps/web/e2e/helpers/billing/tenant-seed.ts` (modify — reuse)
- `apps/backend/src/contexts/billing/application/use-cases/tenant-purge.end-to-end.integration.spec.ts` (new — the nine participants against the real adapters in-process), `apps/backend/src/test/integration-global-setup.ts` (modify — registration)
- `docs/TESTING_STRATEGY.md` (modify — one line under the Billing E2E list)

**Acceptance criteria — product:**
- [ ] Deleting a throwaway tenant erases all of its data in every context and storage, keeps exactly the documented fiscal/audit rows, frees the slug and denies the tenant under every policy from the request on.
- [ ] A customer who has accounts at two tenants keeps the other one.
- [ ] A failed participant is visible, retryable and does not leave a half-erased tenant reachable.

**Acceptance criteria — technical:**
- Integration:
  - [ ] Verify every erase, anonymise and retain rule against migrated schemas. Test concurrent duplicate, crash between batches, a stalled job retried by hand (including a lost root request), stale cache, the 24-hour refusal for every reason, a late event after the participant finished, ambiguous invoice, real payment recovery, the seven-day warning (OPERATOR and payment wording), terminal first poll and slug reuse.
  - [ ] Moved from M27-S12 (discovery 2026-12-24): submit e-mail-like free text on the real delete (S17) and a retry after BILLING has completed; afterwards only `OPERATOR_REQUEST` and the structured audit columns remain on the audit rows, and a redelivery cannot restore the raw input
  - [ ] Failure of one participant → `FAILED` → retry → `COMPLETED`; the root phase runs once
- Tenant isolation:
  - [ ] A second tenant's rows in every table survive; a customer at both tenants keeps the other tenant's `customers` row
- E2E (Playwright, local per `docs/TESTING_STRATEGY.md`; story worktree only, `pnpm infra:e2e` then `pnpm infra:e2e:down`):
  - [ ] Operator delete A (grid progress, `purging` denial, customer `403 TENANT_SUSPENDED`, row gone, `/{slug}` 404, slug reusable)
  - [ ] Manager discard B (closing message from the `200`, the suspended billing page naming the erase date, trial eligibility freed once the sweep has erased it)
  - [ ] System sweep C (clock advance, seven-day warning, purge)
  - [ ] Failure and retry path
- [ ] No spec relies on a shared tenant's state (symmetric setup/teardown asserted by the helper spec)
- [ ] Coverage ≥80% on changed code (helpers)
- [ ] `tsc --noEmit` clean, lint clean

---

## Wave 7 — Staging activation

### M27-S25 — Staging manual activation (infra)

**Agent:** `devops`
**Complexity:** M
**Docs to load:** `infra/terraform/README.md` § New-resource PR-sequencing playbook (row "A new plain env var" — the value change, not a new var), § IAM binding review discipline; `docs/RUNBOOKS.md` § Billing "Purge"; `docs/RELEASE_LIFECYCLE_OPERATIONS.md`; `docs/discovery/tenant-purge/tenant-purge.md` decisions 14, 15, 26 and the owner's 2026-12-13 prod-deferral note; `docs/DATA_RETENTION_AND_PRIVACY.md` § Planned: automated tenant erasure (Billing, M27, slice G)
**Dependencies:** M27-S23, M27-S24
**Pattern:** Plain composition — verify the manual admissions live in staging while the daily scheduler job stays paused; no code.

**Description:**
Staging only. Split the rollout into S25 and S25b. Manual admissions (the discard, the operator delete) need no switch. Keep automatic selection paused. Verify only disposable tenants. Never target `elviodentista` or `smassagem`. Production remains deferred to M26-S39.

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none (S16b has no flag).

**Files to create/modify:**
- `infra/terraform/envs/staging/main.tf` (modify — only if the paused list needs a change)
- `docs/RUNBOOKS.md` (modify — the staging verification record and the "prod stays paused" note), `plan/M27-TENANT-PURGE.md` (modify — the live-verification evidence, at mark-done)

**Acceptance criteria — product:**
- [ ] Verify operator deletion while automatic selection remains paused.
- [ ] Production behaviour is unchanged (job paused); the operator CLI `delete` is exercised once in staging.

**Acceptance criteria — technical:**
- [ ] Checkov / Tfsec clean. The staging plan changes nothing unexpected (the daily scheduler job stays paused). Production unchanged.

**IAM / permissions:** none (no new principals or roles).
**Live-verification check:** after merge, verify the staging daily scheduler job is paused. S25b unpauses it. Run the real GCS S05 delete-and-verify check (S05 § Real GCS staging check). Delete a disposable tenant (suspended at least 24 hours beforehand: suspend it the day before, since the staging drill has no clock to advance), verify nine steps, empty public/private tenant prefixes and private tmp, slug reuse and quiet alerts. Force a participant failure (a permanent error), observe the `FAILED` row, the alert and the retry. Record evidence in the follow-up PR. The discard drill (a disposable never-paid tenant: `200 { purgeAt }`, then erased by the sweep once `purgeAt` has passed) needs the sweep, so it runs in S25b. Failed or unavailable proof blocks S25b.
**PR sequence:** pre-merge plans and review. `.github/workflows/infra-deploy.yml` applies after merge. No manual Terraform apply. Explicitly disclose outstanding post-merge verification at merge review.
**Notes for other owners:** production activation (unpause, Foundation sync, the M26-S39 launch gate) is a later story; the owner's "no prod yet" and the unwired `BFF_AUTH_MODE` prod gap remain open and are not this story's.

---

### M27-S25b — Enable automatic selection in staging after evidence review

**Agent:** devops
**Complexity:** S
**Docs to load:** `docs/RUNBOOKS.md` § Purge, `infra/terraform/README.md` § Layout
**Dependencies:** M27-S25
**Pattern:** environment-only rollout after the observed manual delete.

**Description:** Require the S25 post-merge evidence and a read-only eligibility inventory. Check permanent demo exemptions, existing deadlines and every overdue tenant's warning status. Unpause only the staging daily scheduler and enable its missed-run alert. Keep production deferred to M26-S39.
**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:** `infra/terraform/envs/staging/main.tf`, `docs/RUNBOOKS.md` and this plan for evidence.
**IAM / permissions:** no new grants.
**PR sequence:** separate staging PR after S25. Review plans pre-merge. Apply via main only.
**Live-verification check:** after apply observe an actual run on a disposable tenant, the seven-day warning and the seven-day wait of an overdue tenant. Verify production unchanged. If unsafe, pause selection through the deployment pipeline.
**Acceptance criteria — product:** automatic deletion requires the seven-day warning period and excludes protected tenants.
**Acceptance criteria — technical:** Terraform tests, Checkov, Tfsec and staging-only plan. Record scheduler state, alert status and run evidence before marking done.
