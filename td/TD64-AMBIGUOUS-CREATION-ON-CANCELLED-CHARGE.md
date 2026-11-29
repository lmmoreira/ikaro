# TD64 — AMBIGUOUS-CREATION-ON-CANCELLED-CHARGE

## Status

- **Type**: Technical Debt / Billing correctness
- **Priority**: Low (needs process death inside one provider call during a cancel race; the consequence is a stray payable invoice, never lost money)
- **Context**: Billing (`ProviderChargeCreationService`, `BillingProviderPort`, the cancel-retry family of jobs, `IChargeRepository`)
- **Created**: 2026-11-29
- **Discovered**: M26-S19b PR #857 review, round 3 (the `hasUnresolvedProviderCancel` in-flight clause)
- **State**: Discovered 2026-11-29 (design decided, see Chosen approach); Story 0 implemented on `feat/td64-s0-ambiguous-creation-resolver`, in PR review
- **Related**: M26-S05 (the creation claim and lease), M26-S06 (`ProviderChargeCancellationService`), M26-S07 (reconcile and the cancel retry); M26-S19b added `hasUnresolvedProviderCancel`, which makes a replacement wait only inside the 10-minute creation lease; M26-S37 (the real Asaas adapter implements the lookup this TD adds to the port)

## Problem

When a charge is cancelled (a plan save, a manager cancel or the operator's exempt) while its provider creation call is in flight, the charge is `CANCELED` locally with no provider id. If the process dies before `storeReady` stores the id, the provider may hold a payable invoice that nothing ever finds:

- No retry selects a cancelled charge. The creation retry selects open charges only (`typeorm-charge.job-queries.ts:44`, `status IN ('PENDING','OVERDUE')`), `ProviderChargeCreationService.execute` answers `NOT_PENDING` for a charge that is not open (`provider-charge-creation.service.ts:94`), and the claim SQL also needs an open charge.
- The cancel retry (S07) selects charges flagged `provider_cancel_pending`, and the only code that sets that flag for a charge cancelled during creation is `storeReady` (`provider-charge-creation.service.ts:322`), which runs only if the provider call returns.
- The orphan therefore stays payable at the provider. When the cancel was part of a replacement (a plan save, a reactivate), the payer holds two payable invoices for one period. M26-S19b makes the replacement wait while the creation is in flight, but only inside the lease; after it the replacement proceeds.

The window is narrow (process death inside one provider call, at the same moment as a cancel) and the consequence is a stray invoice rather than lost money, which is why the priority is Low. It exists for every cancel path, not only the plan save.

## Chosen approach (decided at story discovery, 2026-11-29)

**Resolve the ambiguity by looking the charge up at the provider; never re-run the creation.** `BillingProviderPort` gains `findChargeByReference(externalReference)`, which lists the provider's charges whose `externalReference` equals our charge id (Asaas: `GET /v3/payments?externalReference=…`, observed in the sandbox, `docs/ASAAS_PROVIDER.md` A23). A new resolver service handles each **ambiguous** charge: `CANCELED`, `provider_charge_id` null, `provider_creation_status = 'PENDING'`, a recorded creation attempt older than the lease.

- **Found:** the match the charge keeps is the paid one when the provider reports one (the payment webhook finds the charge by its stored provider id, so keeping a payable invoice beside a paid one would drop the payment), otherwise the first payable match. It is stored through the new `Charge.markCreationResolved(provider, providerChargeId)` (legal only on a `CANCELED` charge whose creation never completed; it stores the provider and id, with no link and no event, which `markCreationReady` would need a fake URL for), `provider_cancel_pending` is set when it is still payable, and the existing cancel path (`ProviderChargeCancellationService`) cancels it. **More than one match** (`externalReference` is a label, not a key, A23): every other payable match is cancelled first and a `warn` is logged, because nothing may stay payable. A match the provider reports as paid is a real payment: it is never cancelled and the webhook settles it. A duplicate that turns out to be paid while it is being cancelled (the provider answers `ChargeAlreadyPaidError`) becomes the kept match, and the one kept so far is cancelled instead.
- **Not found:** the lookup is not trusted at once (whether Asaas's list is read-after-write consistent is not found in the docs). Only when the attempt is older than the lease plus 5 minutes is the charge marked resolved with the new aggregate method `markCreationAbandoned()`, legal only on a `CANCELED` charge, which sets `provider_creation_status = 'FAILED'`. `FAILED` is already in the table's CHECK and was unreachable until now; every selector filters on `'PENDING'`, so a resolved charge leaves the selection. A younger attempt stays selected and is looked up again.
- **The replacement waits for the resolution.** `hasUnresolvedProviderCancel`'s in-flight clause stops using the lease window alone: an ambiguous cancelled charge keeps the replacement waiting until it is resolved. A wait is capped at 24 hours from the attempt; after that the replacement proceeds and `billing_ambiguous_creation_unresolved` is logged at `error` for an operator (a provider that stays down must not leave the manager with no invoice forever).

Rejected: **re-running `createCharge` inside the provider's `Idempotency-Key` retention window** (the first design of this TD). It depends on a window nobody has measured (`docs/ASAAS_PROVIDER.md` G15), it needs a second mechanism for a charge older than the window (the same lookup this design uses), it widens three entry gates (the retry selector, `execute` and the claim SQL), and it can issue a second invoice that then has to be cancelled. Rejected: blocking the replacement forever (the manager would have no invoice for a case nothing resolves).

### Story 0 — Resolve an ambiguous creation on a cancelled charge

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/LOCK_CATALOG.md` § B-C1 and the charge-issue row, `docs/ENGINEERING_RULES_BACKEND.md` § Billing (partly built) — provider webhooks, the access port, gated subscriptions and trigger jobs and § Transactions, `docs/ENGINEERING_RULES_TESTING.md` § An `EXPLAIN` assertion that passes locally proves little, `docs/BUSINESS_LOGIC_REFERENCE.md` (the Billing sections on issue and cancel), `docs/ASAAS_PROVIDER.md` A23
**Dependencies:** M26-S05, S06, S07 and S19b are merged. M26-S37 is not a dependency: this story ships the port method and the fake adapter, S37 implements it for Asaas.
**Pattern:** ports and adapters. The force it resolves: the resolver must find a provider invoice by our reference whichever provider holds it, so the lookup is a `BillingProviderPort` method with the fake now and the Asaas adapter (S37) as the second implementation, provided through the existing `BILLING_PROVIDER_REGISTRY`. The resolver itself is plain composition.
**Discovered:** 2026-11-29, M26-S19b PR #857 review round 3.
**Root cause:** `provider-charge-creation.service.ts:94` (`!charge.open` answers `NOT_PENDING`), the claim SQL's open-charge predicate and `typeorm-charge.job-queries.ts:44` (the open-only selector) leave a cancelled charge whose creation was in flight with no owner.

**Description:**
A charge cancelled while its provider creation call is in flight, whose process then died, may have a created provider invoice that nothing resolves. The fix adds a resolver for the ambiguous charge (see Chosen approach): a cross-tenant job selector that pages by keyset, `ProviderChargeCreationService` untouched except for sharing the store-and-flag step, the new port method and the in-flight clause change. The resolver runs as one more repair step of `SelfHealJob` (the hourly `cron-billing-self-heal` trigger, UC-140): no new trigger, Pub/Sub topic or subscription, so no catalog line, no `infra-app-mix-ok` label and no Foundation apply; one app-only PR, with a per-run cap on the selector. The selector is written in the column order of its own standalone partial index (`WHERE status = 'CANCELED' AND provider_charge_id IS NULL AND provider_creation_status = 'PENDING'`, ordered by `provider_creation_last_attempt_at`, `id`), because an index on `(tenant_id, …)` cannot serve a cross-tenant job. A charge the resolver cannot resolve yet (the provider is down, a younger attempt) stays selected, so the page keysets over `(last attempt, id)` and never starves the rows behind it within a run. Across runs the walk starts at the oldest row again, so a run that reaches its 15 s budget on charges that stay unresolvable leaves the rows behind them for a later run; this is accepted because such charges are rare, each is logged at `error` once past 24 hours (`billing_ambiguous_creation_unresolved`) for an operator, and no lookup is slow enough to fill the budget outside a provider outage, which stops every run alike.

**Backend use case steps:** none (a job selector, a resolver service and a port method).
**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** one expand-only index migration (the timestamp is the next free one across every context's `migrations/` folder, checked at implementation); `integration-global-setup.ts` and `docs/DATABASE_SCHEMA.md` (the index row, and `provider_creation_status = 'FAILED'` now reachable) in the same change. No i18n keys, env vars or flags. Grace margin (5 minutes) and wait cap (24 hours) are constants in `billing-constants.ts`.

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/ports/billing-provider.port.ts` (modify — `findChargeByReference`), `apps/backend/src/contexts/billing/infrastructure/providers/fake-billing.provider.ts` (+ spec) (modify), `apps/backend/src/test/contracts/billing-provider.contract.ts` (modify — one case, tagged *sandbox-live* for S37)
- `apps/backend/src/contexts/billing/domain/charge.aggregate.ts` (+ spec) (modify — `markCreationAbandoned()`), `apps/backend/src/contexts/billing/domain/billing-constants.ts` (modify — the grace margin and the wait cap)
- `apps/backend/src/contexts/billing/application/services/ambiguous-creation-resolver.service.ts` (+ spec) (new), `apps/backend/src/contexts/billing/application/jobs/self-heal.job.ts` (+ spec and integration spec) (modify — the resolver step), `provider-charge-creation.service.ts` (+ spec) (modify — the shared store-and-flag step, the wait cap)
- `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-charge.job-queries.ts`, `typeorm-charge.sql.ts`, `typeorm-charge.repository.ts` (+ specs) (modify — the selector and the new in-flight clause), `apps/backend/src/contexts/billing/application/ports/charge-repository.port.ts` and `apps/backend/src/test/repositories/billing/in-memory-charge.repository.ts` (modify)
- one new migration under `apps/backend/src/contexts/billing/infrastructure/migrations/`, `apps/backend/src/test/infrastructure/integration-global-setup.ts` (modify)
- `docs/LOCK_CATALOG.md`, `docs/BUSINESS_LOGIC_REFERENCE.md`, `docs/DATABASE_SCHEMA.md`, `docs/API_CONTRACTS.md` § Provider port (modify — the method list)

**Acceptance criteria — product:**
- [ ] A charge cancelled while its provider creation was in flight, whose process died before the provider id was stored, never leaves a payable provider invoice behind.
- [ ] A replacement invoice never stays payable beside such an orphan, and a replacement is never withheld for more than 24 hours.

**Acceptance criteria — technical:**
- Unit:
  - [ ] The resolver finds the provider invoice, stores it, flags it and cancels it; the charge ends with the provider id stored and the flag cleared.
  - [ ] Two matches for one reference: every non-paid match is cancelled and a warning is logged; a match reported as paid is never cancelled.
  - [ ] Nothing found, attempt older than the lease plus 5 minutes: the charge is marked `FAILED`. Nothing found, younger attempt: left selected.
  - [ ] A provider failure on the lookup leaves the charge selected for the next run.
  - [ ] **Negative guarantee:** a cancelled charge that has a provider id, a cancelled charge with no recorded attempt, one whose attempt is still inside the lease, an open charge and a charge already `FAILED` are each left alone by the resolver (each its own named test).
  - [ ] **Negative guarantee:** `markCreationAbandoned()` throws on a charge that is not `CANCELED`.
  - [ ] The in-flight clause keeps the replacement waiting while an ambiguous charge is unresolved, and releases it after 24 hours with `billing_ambiguous_creation_unresolved` logged at `error`.
- Integration:
  - [ ] Against Postgres, the selector returns the ambiguous charge after the lease and neither before it nor once it is `FAILED` or has an id, keyset-paged and ordered like its index; the selector's `EXPLAIN` uses the new index.
  - [ ] End to end on the fake provider: a created-but-unstored invoice ends cancelled with the flag cleared; a provider that never saw the call ends with the charge `FAILED` and nothing payable.
  - [ ] A concurrent resolver run and a cancel-retry run on one charge end consistent (its own tenant, mutation-checked, per `docs/LOCK_CATALOG.md`).
- Tenant isolation: [ ] another tenant's ambiguous charge is never selected or touched by this tenant's run.
- Contract: [ ] `findChargeByReference` passes the shared contract suite on the fake; the sandbox-live leg is S37's.
- E2E: none — covered by integration
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean
