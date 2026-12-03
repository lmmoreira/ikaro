# TD73 — FLAKY-PLAN-ASSERTIONS-IN-INTEGRATION-SPECS

## Status

- **Type**: Technical Debt / Test reliability (backend integration suite)
- **Priority**: High (a flaky test turns an unrelated PR red and costs a full rerun of the integration job; the owner's rule is that this repository does not tolerate flaky tests)
- **Context**: `apps/backend` integration specs that assert on a query plan (thirteen specs under `contexts/{billing,booking,loyalty,platform}/infrastructure/repositories/`), `src/test/utils/`, `docs/ENGINEERING_RULES_TESTING.md`
- **Created**: 2026-12-03
- **Discovered**: PR #879, run 47156774715, job "Backend Integration Tests" (a doc-only head): one test failed (Jest lists it twice, in the suite output and in its end-of-run summary) and passed on the job's rerun.
- **State**: Open — single story, discovered and READY (2026-12-03); implementation next. The cause is proven (below); no investigation story is needed.
- **Related**: `docs/ENGINEERING_RULES_TESTING.md` § An `EXPLAIN` assertion that passes locally proves little about a small test table (the documented class, M26-S05), `td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (the same job's memory and time), `docs/CI_TRAPS.md` § Integration test runtime failures

## Problem

`typeorm-subscription.repository.access-batch.integration.spec.ts` › `listSuspendedTenantIds` › "is served by the partial index on suspended_at, not a sequential scan" failed in CI (`expect(subscriptionScans.some((node) => node['Index Name'] === 'IDX_billing_subscriptions_suspended_at')).toBe(true)` received `false`, line 135) on a head that changed only a TD document, and passed on the two earlier heads and on the rerun.

**The cause, reproduced on 2026-12-03 in a throwaway worktree (nothing committed):**

1. **In the real suite.** The full integration project in one invocation (`jest --selectProjects integration --maxWorkers=1`, the CI shape) failed on its first run (1 failed, 2470 passed) and passed on the second. With the plan logged, the failing run chose `Sort` over `Index Scan` on `IDX_billing_subscriptions_status_past_due_since`, not the partial index, and `billing.subscriptions` had `reltuples = 2`, `relpages = 1`, `last_autoanalyze` seconds earlier (`last_analyze` null): autovacuum analyzed the table mid-suite. The passing run's table had never been analyzed (`reltuples = -1`) and chose `Index Scan` on `IDX_billing_subscriptions_suspended_at` only.
2. **On demand.** A scratch spec seeded N rows of other statuses, ran `ANALYZE`, then inserted the suspended row (statistics gathered before the row exists, as a mid-suite autoanalyze does) and planned the repository's exact query with `SET LOCAL enable_seqscan = off`, as the spec does today. N = 0, 1, 2: the partial index wins. N = 5, 50, 500: it does not (`partial=false`). With `SET LOCAL enable_sort = off` added, the partial index won for every N from 0 to 500.

**Mechanism.** The query is `WHERE status = 'SUSPENDED' ORDER BY suspended_at ASC` (`typeorm-subscription.repository.ts:141`). Two indexes serve the equality on `status`: the partial index (which returns rows already in `suspended_at` order) and the status index (which needs a `Sort`). With statistics from before the suspended row existed, a one-row sort is estimated as nearly free, the two plans tie on cost and the planner picks either. Turning sequential scans off, which every plan-asserting spec does, does not remove the competing index. This is not a product defect: at real table sizes the partial index avoids the sort and wins.

**Scope of the pattern (corrected at story-discovery, 2026-12-03: the first draft said nine specs).** `grep -rlE enable_seqscan apps/backend/src` lists thirteen integration specs, about 25 plan assertions, each with its own hand-written `EXPLAIN` code: eight read a JSON plan through a copied `collectNodes` (billing `typeorm-charge.{operator-summary,repository.ambiguous,repository.queries,repository.sweep}` and `typeorm-subscription.repository.{access-batch,issue,sweep}`, platform `typeorm-tenant.repository.created-before`), plus booking `typeorm-feature-removal-blockers.repository` (also JSON, two tests); four read the text plan (billing `typeorm-provider-event.repository`, `typeorm-signup-registration.repository`, booking `typeorm-future-commitment-exception.repository`, loyalty `typeorm-loyalty-entry.repository`). None prints the plan when it fails, and the repository already works around the same class of tie by hand in several of them: `DROP INDEX` of the competing index inside the rolled-back transaction (`typeorm-charge.repository.{queries,sweep}`, `typeorm-subscription.repository.sweep`: "a near-empty table ties them") and `enable_indexscan = off` (`typeorm-signup-registration.repository`). Only `access-batch` has been reproduced; whether the other twelve are exposed is not verified.

`docs/ENGINEERING_RULES_TESTING.md` documents the class ("can pass on a developer's nearly empty test database and fail in CI") but its remedy covers only the `ORDER BY` shape of a job selector and ends "CI's run is the check".

Not a CI retry artefact: the backend integration path has no retry (`scripts/integration-run.cjs`, `pr-tests.yml`).

## Chosen approach (decided with the owner, 2026-12-03, at story-discovery)

1. **Keep the plan assertions** (they guard the cross-tenant job queries; M26-S05 is the precedent where a reorder lost the index in CI), and **do not mask the flake**: no retry, no `jest.retryTimes`, no skip, no loosened assertion (CLAUDE.md §7).
2. **One shared helper, per-call planner settings** (the owner chose this over an always-on `enable_sort = off`). The default is `enable_seqscan = off` only, as today; a call states the extra setting its query needs: `access-batch` passes `sort: off` (the only reproduced and validated case), `signup-registration` keeps `indexscan: off`, and the specs that drop a competing index keep that through `withoutIndexes`. The helper never claims the plan is independent of statistics; it removes the known ties and prints the whole plan when an assertion fails.
3. **All thirteen specs migrate** (owner decision). Each keeps what its assertion proves (per-spec table in Story 0), so migration never changes test meaning.

## Stories

### Story 0 — One plan-assertion helper: known ties removed, the whole plan shown on failure 🔴

**Agent:** backend-ts
**Complexity:** L (thirteen specs, about 25 assertions, one helper, one doc section)
**Docs to load:** `docs/ENGINEERING_RULES_TESTING.md` § An `EXPLAIN` assertion that passes locally proves little about a small test table, `docs/TESTING_STRATEGY.md` § Mandatory Patterns, `docs/CODE_STANDARDS.md`, `docs/CI_TRAPS.md` § Integration test runtime failures
**Dependencies:** none
**Pattern:** plain composition: one test helper in `apps/backend/src/test/utils/` that all thirteen specs call, replacing thirteen hand-written copies. Force: the same `EXPLAIN` code was copied thirteen times, each with its own tie workaround and none showing the plan on failure.

**Discovered:** 2026-12-03, PR #879, run 47156774715.
**Root cause:** stale-statistics cost tie between `IDX_billing_subscriptions_suspended_at` and `IDX_billing_subscriptions_status_past_due_since`, proven by reproduction (Problem, above).

**Description:**
1. **The helper** (`apps/backend/src/test/utils/explain-plan.ts`, sibling of `wait-for-blocked-row-lock.ts`, no port: it is test code). `explainPlan(dataSource, sql, parameters?, options?)` opens a transaction, runs `options.prepare?.(runner)` inside it, applies `SET LOCAL enable_seqscan = off` plus the per-call `options.planner` (`sort: 'off'`, `indexscan: 'off'`) and `options.withoutIndexes` (a `DROP INDEX` inside the transaction, today's pattern), runs `EXPLAIN (FORMAT JSON)`, always rolls back and releases the runner (also when `prepare` or `EXPLAIN` throws), and returns `{ nodes, json }`. Settings are `SET LOCAL`, so nothing leaks to the connection pool. The assertions are `expect` matchers registered by importing the module (SonarCloud S2699 does not count a custom assertion function as an assertion, found in round 1 of the PR): `expect(plan).toUseIndex(indexName, { relation? })`, `.toHaveNoSeqScan({ relation? })` and `.toHavePlanNode(description, predicate)`; a failure message holds the description and the whole plan JSON. A bitmap index scan takes the relation of the bitmap heap scan above it, so a relation-scoped check sees it. The default is seqscan off only; nothing turns sort off unless the call asks.
2. **Per-spec migration.** Every existing assertion keeps its meaning; the table below is the contract (settings and checks to preserve). A text-plan assertion becomes the equivalent node predicate (`Index Only Scan` → `Node Type`; the `Index Cond` regex stays a predicate over the node's `Index Cond`).

| Spec (under `contexts/…/infrastructure/repositories/`) | Today | Keep through the helper |
|---|---|---|
| billing `typeorm-charge.operator-summary` | JSON, seqscan off | index used: `IDX_billing_charges_history` |
| billing `typeorm-charge.repository.ambiguous` | JSON, seqscan off | index used: `IDX_billing_charges_ambiguous_creation` |
| billing `typeorm-charge.repository.queries` (two tests, ten queries) | JSON, seqscan off, `withoutIndexes` for the pending-creation query | index used per query, `withoutIndexes` kept; **the open-trial-charges query adds `planner: { indexscan: 'off' }`** (found at implementation, below) |
| billing `typeorm-charge.repository.sweep` | JSON, seqscan off, `withoutIndexes: [IDX_billing_charges_cancel_pending]` | index used: `IDX_billing_charges_open` |
| billing `typeorm-subscription.repository.access-batch` (two tests) | JSON, seqscan off | relation-scoped: partial index `IDX_billing_subscriptions_suspended_at` on `subscriptions` and no `Seq Scan`; no `Seq Scan` on `subscription_items`. **This test adds `planner: { sort: 'off' }`** (the proven fix) |
| billing `typeorm-subscription.repository.issue` | JSON, seqscan off | relation-scoped: `IDX_billing_subscriptions_issuing` on `subscriptions`, no `Seq Scan` |
| billing `typeorm-subscription.repository.sweep` (four tests) | JSON, seqscan off, `withoutIndexes` of the tied competitors | index used and the no-`Seq Scan` flag, `withoutIndexes` kept |
| platform `typeorm-tenant.repository.created-before` | JSON, seqscan off | index used: `IDX_platform_tenants_created_at` |
| booking `typeorm-feature-removal-blockers.repository` (two tests) | JSON, seqscan off | an `Index Cond` that names `tenant_id` |
| booking `typeorm-future-commitment-exception.repository` (two tests) | text, seqscan off | no `Seq Scan` and one of `IDX_booking_fce_tenant_affected` / `UQ_booking_fce_open_impact`; an `Index Only Scan` on `UQ_booking_fce_open_impact` |
| billing `typeorm-provider-event.repository` | text, seqscan off, inside `dataSource.transaction` | index used: `IDX_billing_provider_events_received_at` |
| billing `typeorm-signup-registration.repository` | text, seqscan off **and** `enable_indexscan = off` | index used: `IDX_billing_billing_accounts_tax_id`, with `planner: { indexscan: 'off' }` |
| loyalty `typeorm-loyalty-entry.repository` (two tests) | text, **session-level** `SET` + `RESET` | index used: `IDX_loyalty_entries_expires_at`; becomes transaction-local `SET LOCAL`, **and adds `planner: { indexscan: 'off' }`** (found at implementation, below) |

3. **Verify against the cause, not by green runs.** `explain-plan.integration.spec.ts` reproduces the tie **without touching a shared table** (an `ANALYZE` updates `pg_class.reltuples` in place and is not undone by a rollback): inside the helper's `prepare`, it creates a temporary table with the two index shapes of the subscriptions query (a partial index on `suspended_at` where `status = 'SUSPENDED'`, a plain `(status, past_due_since)` index), inserts N rows of other statuses, runs `ANALYZE` on the temporary table, then inserts the one suspended row. For N = 5, 50 and 500 the helper called with `planner: { sort: 'off' }` must use the partial index. **The first implementation step is the mutation check**: with the setting removed the test must fail for N = 5, 50 and 500; if the temporary table does not reproduce the tie, switch to a uniquely named scratch table in the same transaction (DDL rolls back) and record that in the PR. Then the full integration project runs **three consecutive times** (`pnpm --filter @ikaro/backend test:integration:main`, the CI shape: one invocation, `--maxWorkers=1`) with no failure; commands and results go in the PR body.
4. **Docs.** The `EXPLAIN` section of `docs/ENGINEERING_RULES_TESTING.md` (named under `Docs to load`) keeps its `ORDER BY` / index column-order warning, replaces the closing "CI's run is the check" with the mechanism (statistics gathered before a row exists make two indexes tie, which `enable_seqscan = off` does not remove) and the helper, and says what the helper guarantees (known ties removed, plan printed) and what it does not (independence from statistics for every query).

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/src/test/utils/explain-plan.ts` (create), `explain-plan.spec.ts` (create, unit), `explain-plan.integration.spec.ts` (create)
- the thirteen specs in the table above (modify: delete local `collectNodes`/`explain`/`indexesUsed`/`nodesOf`, call the helper)
- `docs/ENGINEERING_RULES_TESTING.md` (modify, the `EXPLAIN` section)
- `td/TD73-FLAKY-PLAN-ASSERTIONS-IN-INTEGRATION-SPECS.md` (this file; `State` line at mark-done)
- verify-only: `docs/CI_TRAPS.md` (no row describes this flake; `enable_sort` is mentioned nowhere in `td/`, `docs/`, `plan/` before this TD)

**Acceptance criteria — product:**
- [ ] The `access-batch` plan assertion no longer depends on table statistics: the reproduction passes for N = 5, 50 and 500 with `sort: 'off'` and fails for the same N without it.
- [ ] A failing plan assertion prints the whole plan.
- [ ] No spec keeps its own copy of `collectNodes`, `explain` or `indexesUsed`.
- [ ] Each migrated assertion proves what it proved before (the table above), including the relation-scoped no-`Seq Scan` checks, the `Index Cond` check, the `Index Only Scan` check, the alternative-index match and the `withoutIndexes` and `indexscan` settings.

**Acceptance criteria — technical:**
- Unit (`explain-plan.spec.ts`, fake plan JSON): `toUseIndex passes when the index is in a scan node`; `toUseIndex fails with the whole plan JSON when it is not`; `toUseIndex honours the relation filter`; `toHaveNoSeqScan passes on an index-only plan`; `toHaveNoSeqScan fails with the plan on a Seq Scan`; `toHavePlanNode fails with its description and the plan when the predicate is false`.
- Integration (`explain-plan.integration.spec.ts`, real PostgreSQL): `uses the partial index with sort off for 5, 50 and 500 other rows after a stale ANALYZE` (it.each); `uses the partial index with 0, 1 and 2 other rows`; `rolls back what prepare created, also when EXPLAIN fails`; `releases the runner and leaves no planner setting on the connection after a failure`; `drops withoutIndexes only inside the transaction (the index is back afterwards)`.
- Integration, the thirteen migrated specs: every existing test still passes and each still asserts what the table says.
- Whole-suite stability: three consecutive full integration project runs (`pnpm --filter @ikaro/backend test:integration:main`) with no failure.
- Tenant isolation: n/a (plans only; the reproduction uses a temporary table).
- E2E: none.
- [ ] Mutation check recorded in the PR (setting removed → the reproduction fails for N = 5, 50, 500).
- [ ] No retry, skip or loosened assertion added.
- [ ] `tsc --noEmit` clean, lint clean, coverage ≥ 80% on changed code, `pnpm architecture-check` clean

**Resolved during story-discovery (2026-12-03):**
- **Pattern:** none beyond plain composition (one shared test helper) — force: thirteen hand-copied `EXPLAIN` blocks, each with its own tie workaround, none showing the plan on failure.
- **Decisions:** 1. scope → all thirteen specs, not the nine the TD first named (decided by: user; evidence `grep -rlE enable_seqscan apps/backend/src`). 2. keep the plan assertions, via the helper, per-call planner settings with seqscan-off as the default; no always-on `enable_sort = off` (decided by: user; reviewer-accepted: sort-off is proven for one query only, and the repository already needs per-query settings in `typeorm-signup-registration.repository.integration.spec.ts:270` and the `withoutIndexes` calls). 3. the reproduction uses a temporary table inside the helper's transaction, because `ANALYZE` changes `pg_class` in place and a rollback does not restore it (author, reviewer-accepted). 4. full-project stability = three consecutive runs of `test:integration:main` (author, reviewer-accepted). 5. the closing sentence of the `EXPLAIN` doc section is rewritten, its `ORDER BY` warning stays (reviewer-accepted).
- **Design review:** explain-plan helper — candidates: (A) a setting copied into each spec, (B) one shared helper; chose B. No port (test code); sibling `wait-for-blocked-row-lock.ts`; likely next changes: a new plan assertion touches its own spec only, a new planner knob touches the helper only. Not a hot path.
- **Out of scope / Non-goals:** changing any production query or index; replacing plan assertions with catalog index-definition checks (offered to the user, declined); making every assertion independent of statistics (the helper removes known ties and shows the plan, it does not promise more); verifying the twelve other specs' exposure one by one.
- **Independent review:** Codex, 1 round, VERDICT BLOCKED_NEEDS_DECISION (critical 0, important 5, minor 1); all five Important findings and the minor one accepted and reflected above; the user then decided the two scope and settings questions. No second round: the user's answers adopted the reviewer's position.
- **Not verified:** whether the other twelve specs are exposed to a stale-statistics tie (only `access-batch` was reproduced); that a temporary table reproduces the tie (first implementation step, with a stated fallback); that the backend integration path has no retry beyond what the TD cites (`scripts/integration-run.cjs`, `pr-tests.yml`, not traced end to end by the reviewer); the runtime added by the extra statements (expected negligible).
- **Found at implementation (2026-12-03):** the verification found two more ties of the same class, so the contract grew by two settings and no new mechanism. (1) The third full-project run failed `typeorm-charge.repository.queries` › "serves each reconcile selector from its own index": after an `ANALYZE` the planner reads `subscriptions` through its tenant unique index (a `UNIQUE` constraint that composite foreign keys use, so it cannot be dropped inside the transaction) at the same cost as the trial index; the helper printed the plan. With plain index scans off only a bitmap scan can use an index condition, which leaves the trial index and `UQ_billing_charges_period`, the same trick `typeorm-signup-registration` already used. (2) A temporary `ANALYZE` of the whole database before every plan, run over the 13 specs, failed one more assertion, the loyalty sweep read (primary-key scan with a filter against `IDX_loyalty_entries_expires_at`); the same setting fixes it, and the 13 specs then pass under that probe. The probe was a local edit, not committed. Final proof: three consecutive full integration project runs on the final code, 2479 tests each.
