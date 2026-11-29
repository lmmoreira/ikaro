# TD64 — AMBIGUOUS-CREATION-ON-CANCELLED-CHARGE

## Status

- **Type**: Technical Debt / Billing correctness
- **Priority**: Low (needs process death inside one provider call during a cancel race; the consequence is a stray payable invoice, never lost money)
- **Context**: Billing (`ProviderChargeCreationService`, the creation retry selector, `IChargeRepository`)
- **Created**: 2026-11-29
- **Discovered**: M26-S19b PR #857 review, round 3 (the `hasUnresolvedProviderCancel` in-flight clause)
- **State**: Open — one story, awaiting story discovery
- **Related**: M26-S05 (the creation claim and lease), M26-S06 (`ProviderChargeCancellationService`), M26-S07 (reconcile and the cancel retry); M26-S19b added `hasUnresolvedProviderCancel`, which makes a replacement wait only inside the 10-minute creation lease

## Problem

When a charge is cancelled (a plan save, a manager cancel or the operator's exempt) while its provider creation call is in flight, the charge is `CANCELED` locally with no provider id. If the process dies before `storeReady` stores the id, the provider may hold a payable invoice that nothing ever finds:

- No retry selects a cancelled charge. The creation retry selects open charges only (`typeorm-charge.job-queries.ts:44`, `status IN ('PENDING','OVERDUE')`), `ProviderChargeCreationService.execute` answers `NOT_PENDING` for a charge that is not open (`provider-charge-creation.service.ts:94`), and the claim SQL also needs an open charge.
- The cancel retry (S07) selects charges flagged `provider_cancel_pending`, and the only code that sets that flag for a charge cancelled during creation is `storeReady` (`provider-charge-creation.service.ts:322`), which runs only if the provider call returns.
- The orphan therefore stays payable at the provider. When the cancel was part of a replacement (a plan save, a reactivate), the payer holds two payable invoices for one period. M26-S19b makes the replacement wait while the creation is in flight, but only inside the lease; after it the replacement proceeds.

The window is narrow (process death inside one provider call, at the same moment as a cancel) and the consequence is a stray invoice rather than lost money, which is why the priority is Low. It exists for every cancel path, not only the plan save.

## Chosen approach (decided in this session, 2026-11-29)

The creation step is **contractually** idempotent on our charge id: `createCharge` called again with the same `externalReference` must return the charge it already created (`billing-provider.port.ts:41–46`). The fake provider honours it today. **The real Asaas adapter is still planned (M26-S37, `docs/ASAAS_PROVIDER.md:6`)**: the sandbox showed that a repeated `POST /v3/payments` with the same `Idempotency-Key` answers `409` with an empty body (`docs/ASAAS_PROVIDER.md:83`), so the adapter has to send the key and look the charge up on the 409, but **how long production remembers a key is unmeasured** (`docs/ASAAS_PROVIDER.md` G15, `:161`), and `externalReference` alone is a label, not a key (two charges can share it). `storeReady` already cancels what it stored for a cancelled charge, and only the entry gates exclude the ambiguous case. So the intended fix lets the retry resolve an **ambiguous** cancelled charge (`CANCELED`, no provider id, a creation attempt recorded, lease expired): it re-runs the creation, which returns the existing provider charge or creates one, and `storeReady` then flags and cancels it. **This only holds while the provider still remembers the key.** A retry after the retention window could create a second invoice (which `storeReady` would then cancel, so nothing stays payable, but the original orphan would remain), so discovery must settle, as a prerequisite and not an assumption: (a) the measured retention window (G15) and an upper time bound for the retry inside it, and (b) what resolves an ambiguous charge older than that bound (a lookup of the provider's charges by reference, which would be a new port method, or an operator step). Rejected: blocking the replacement forever (the manager would have no invoice for a case nothing resolves).

### Story 0 — Resolve an ambiguous creation on a cancelled charge

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/LOCK_CATALOG.md` § B-C1 and the charge-issue row, `docs/ENGINEERING_RULES_BACKEND.md` § Billing (partly built) — provider webhooks, the access port, gated subscriptions and trigger jobs and § Transactions, `docs/ENGINEERING_RULES_TESTING.md` § An `EXPLAIN` assertion that passes locally proves little, `docs/BUSINESS_LOGIC_REFERENCE.md` (the Billing sections on issue and cancel)
**Dependencies:** M26-S37 (the real Asaas adapter and the measured `Idempotency-Key` retention, `docs/ASAAS_PROVIDER.md` G15); M26-S05, S06, S07 and S19b are merged
**Pattern:** plain composition. The existing idempotent creation step is reused and its entry gates widened; no named pattern applies.
**Discovered:** 2026-11-29, M26-S19b PR #857 review round 3.
**Root cause:** `provider-charge-creation.service.ts:94` (`!charge.open` answers `NOT_PENDING`), the claim SQL's open-charge predicate and `typeorm-charge.job-queries.ts:44` (the open-only selector) exclude a cancelled charge whose creation was in flight.

**Description:**
A charge cancelled while its provider creation call is in flight, whose process then died, may have a created provider invoice that nothing resolves. The fix widens the three entry points (the retry selector, `ProviderChargeCreationService.execute` and the claim) to include an ambiguous cancelled charge: `CANCELED`, `provider_charge_id` null, `provider_creation_status = 'PENDING'` and a recorded attempt older than the lease and younger than the retention bound that discovery measures (`docs/ASAAS_PROVIDER.md` G15). For such a charge the service re-runs `createCharge` with the same `externalReference`: inside that bound the provider returns the invoice it already holds, or creates one if the first call never reached it, and `storeReady`, which already handles a cancelled charge, stores the id, sets `provider_cancel_pending` and cancels it at the provider. One create-and-cancel pair is wasted when the provider never saw the first call; that is the accepted cost. A charge whose attempt is older than the bound is not retried by this path, because the provider may no longer recognise the key and the retry could leave the original orphan payable; discovery specifies how it is resolved (a lookup of the provider's charges by reference, which would be a new port method, or an operator step) and the story's tests cover it. Once the ambiguity is resolved, `hasUnresolvedProviderCancel`'s in-flight clause (M26-S19b) only has to cover the lease window as it does today. Discovery decides the selector's shape and index (it must be written in the column order of the index that serves it), whether the claim needs its own SQL branch, and whether the in-flight clause should wait until resolved instead of until the lease ends.

**Backend use case steps:** none (a job selector and a service gate).
**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** possibly one expand-only index migration for the new selector (then `integration-global-setup.ts` and `docs/DATABASE_SCHEMA.md` in the same change); discovery decides. No i18n keys, env vars or flags.

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/services/provider-charge-creation.service.ts` (+ spec) (modify)
- `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-charge.job-queries.ts`, `typeorm-charge.sql.ts`, `typeorm-charge.repository.ts` (+ specs) (modify)
- `apps/backend/src/contexts/billing/application/ports/charge-repository.port.ts` and `apps/backend/src/test/repositories/billing/in-memory-charge.repository.ts` (modify, if the selector gains a parameter)
- `docs/LOCK_CATALOG.md`, `docs/BUSINESS_LOGIC_REFERENCE.md` (modify)

**Acceptance criteria — product:**
- [ ] A charge cancelled while its provider creation was in flight, whose process died before the provider id was stored, never leaves a payable provider invoice behind.
- [ ] A replacement invoice never stays payable beside such an orphan.

**Acceptance criteria — technical:**
- Unit:
  - [ ] An ambiguous cancelled charge is claimed, created idempotently and cancelled at the provider; the provider charge ends cancelled and the flag cleared.
  - [ ] **Negative guarantee:** a cancelled charge that has a provider id, a cancelled charge with no recorded attempt, one whose attempt is still inside the lease and one whose attempt is older than the retention bound are left alone by the retry (each its own named test).
  - [ ] An ambiguous charge older than the retention bound is handled by the resolution discovery specifies (a provider lookup by reference or an operator step), and its test shows no payable invoice stays behind.
- Integration:
  - [ ] Against Postgres, the selector returns the ambiguous charge after the lease and before the retention bound, and neither before nor after, ordered like its index; the fake provider holds a created charge for it and it ends cancelled with the flag cleared; the selector's `EXPLAIN` uses its index.
  - [ ] A provider that never saw the first call: the retry creates and cancels one charge, and nothing stays payable.
- Tenant isolation: [ ] another tenant's ambiguous charge is never selected or touched by this tenant's run.
- E2E: none — covered by integration
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean
