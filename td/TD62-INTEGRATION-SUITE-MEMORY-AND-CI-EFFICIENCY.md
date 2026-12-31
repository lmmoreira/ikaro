# TD62 — Backend integration suite: memory, time and CI efficiency

## Status

- **Type**: Technical Debt / CI and test-suite efficiency
- **Priority**: High (the heap ceiling has been raised three times as a stopgap and the next added suites reach it again; no production risk, a recurring CI failure and a slow critical path)
- **Context**: `apps/backend` (Jest `integration` project, `src/test/**` helpers and global setup), `.github/workflows/pr-tests.yml`; docs `docs/ENGINEERING_RULES_TESTING.md`, `docs/TESTING_STRATEGY.md`, `docs/CI_TRAPS.md`
- **Created**: 2026-11-28
- **Discovered**: M26-S16, PR #852, round 1: the `Backend Integration Tests` job died with `FATAL ERROR: Ineffective mark-compacts near heap limit` (exit 134) at the 6144 MB ceiling, about 7 minutes into one Jest worker (169 suites). The fix at the time was a third bump, 6144 to 8192.
- **Decision status**: Stories 0, 1 and 3 are done; Story 2 (sharding) was deferred, its budget warning fired, and it is reopened and discovered (2026-12-31). Any story still begins with `/story-discovery`.
- **Related**: `td/TD08-AUDIT-REMEDIATION-BACKLOG.md` (AUD-044, the first heap-ceiling fix), `docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit, `plan/M26-TENANT-BILLING-COLLECTION-LAUNCH.md` (the Playwright shard and time budget)

---

## Problem

The backend integration suite runs as one Jest worker (`--maxWorkers=1`, `apps/backend/package.json`) over 169 `*.integration.spec.ts` files. It has outgrown its memory budget three times, and each time the answer was a bigger ceiling, never a cause:

| When | Change | Trigger |
|---|---|---|
| TD08 AUD-044 (PR #484) | an explicit `--max-old-space-size` on the four Jest scripts | a local OOM at V8's default ~2.2 GB |
| M26-S05 | 5120 to 6144 | two added files; the last suite sat near 4.9 GB of 5120 |
| M26-S16 (PR #852) | 6144 to 8192 | three added files; the CI job crashed at about 5.9 GB (exit 134) |

`docs/ENGINEERING_RULES_TESTING.md` already says that growth past the ceiling "is a case for finding which suites retain memory, not for another bump". This TD does that.

**Evidence gathered while drafting (verified 2026-11-28):**

- **Memory is the proven failure, not time.** The crash was a heap exhaustion in a worker that retains every suite's compiled modules, entity metadata and Nest module graphs until the run ends. Closing is not the leak: every Nest-booting spec has an `app.close()` and every `createTestDataSource` spec a `destroy()` (token grep, 2026-11-28), so the growth is the per-file module registry of one long-lived worker.
- **Where the suites come from.** Of 169 files, 97 boot a full Nest application, each building its own `TypeOrmModule.forRoot` pool and entity list (34 through `createBookingIntegrationApp`, 15 through `createBillingIntegrationApp`, 13 each through the notification and platform helpers, the rest through smaller ones or `Test.createTestingModule`); 71 compose repositories by hand over `createTestDataSource()` (52 entities each time); one talks only to the fake GCS emulator.
- **Time is a long tail, and a secondary cost.** In the log of the crashed run, 168 suites passed and only 22 took more than 5 seconds (141 s in total); the rest are short suites that each pay the same fixed startup. The job takes 8m46s to 10m55s over the last eight runs, about the same as `Web Unit Tests` (7m31s to 13m6s) and each Playwright leg (9 to 15m), so shortening it alone barely shortens a PR's wait. It is on the critical path together with those jobs, and it has no `timeout-minutes`.
- **Type-checking runs in every suite.** `apps/backend/jest.config.ts` sets `ts-jest` with only a `tsconfig` option: no `isolatedModules` and no `diagnostics` setting, so each of the 169 integration files (and the unit suites) is compiled with full type-checking, while CI also runs `tsc --noEmit` as its own gate (`apps/backend` type-check includes the spec files).
- **Container reuse looks inert.** CI sets `TESTCONTAINERS_REUSE_ENABLE: 'true'` (`pr-tests.yml:107`) and `docs/ENGINEERING_RULES_TESTING.md` plus three specs' comments rely on one reused Postgres, but no `.withReuse()` call exists anywhere in `apps` or `packages` (the Testcontainers API needs both). `integration-global-setup.ts` starts a Postgres and a fake GCS container and runs about 80 migrations on every run.
- **No data.** The integration job uploads nothing: no JUnit or JSON report, no `--logHeapUsage`, no `slowTestThreshold`, no per-suite timing. CI also has no Jest cache and no sharding; every test job repeats checkout, `pnpm install` and a cold TypeScript compile.
- **A workaround exists, locally only.** `docs/CI_TRAPS.md` records four sequential Jest processes with `--shard=<i>/4` at 4096 MB each, which passed 164 suites and 2,263 tests when the single process was killed three times in M26-S18b. CI never used it.

---

## Non-negotiable constraint: no loss of test coverage

**Every story below must leave the integration (and unit) suites testing exactly what they test today. This is mandatory, not a goal.** A speed or memory gain that costs a test is a failed story.

- No test is deleted, skipped (`.skip`, `xit`, `todo`), merged away, moved out of the integration project, or weakened (a looser assertion, a removed case, a mock added where a real database ran) to save time or memory.
- **Separate scenarios stay separate tests; only their shared setup may be shared.** Two related tests are never combined into one `it` to save a setup: that hides which scenario broke and puts the assertions at risk. The saving is taken from the setup instead (hoisting a read-only arrange into `beforeAll`, which Story 1 measured and dropped), and it is allowed only for an arrange that the tests merely read.
- The **set of suites and tests that run in CI must not shrink.** Story 0 records the baseline (suite count, test count, the sorted list of suite paths) from a green run; every later story proves, with numbers, that the same suites and the same test count run afterwards. A sharded run proves it mechanically: the union of the suites executed by all shards equals the set of `*.integration.spec.ts` files on disk, and CI fails when it does not (Story 2).
- **Type safety of test code must not drop.** If Jest stops type-checking per file (Story 1), `tsc --noEmit` must still type-check every spec and test helper, and a deliberately introduced type error in a spec must fail the CI type-check job (shown once, in the PR, and not committed).
- **SonarCloud's differential coverage is unchanged.** Integration specs feed no coverage report today (they are excluded from `collectCoverageFrom`), and the unit coverage that does feed it (`backend-coverage`) must be produced exactly as before; the quality gate result on the PR is the evidence.
- A change to Jest configuration, transforms or test helpers is accepted only when the **same tests pass with the same count** before and after, in CI and not only locally.

Every story's acceptance criteria repeats this as its own checkable line.

---

## Chosen approach

Decided while drafting (the options and the discovery open points are in each story):

1. **Measure before changing anything** (Story 0). The heap has been raised blind three times; the first story produces per-suite heap and time data in CI and the root cause of retention, so no later story is a guess.
2. **Shard the CI job** (Story 2) because it is the structural memory fix: each shard's worker loads only its share of the suites, so the ceiling stops being a function of the whole suite's size, and wall time falls with it. It is the answer already proven locally in `docs/CI_TRAPS.md`. **Deferred 2026-11-28** after Story 1's numbers (see Story 2).
3. **Lower the cost of each suite** (Story 1) only where Story 0's numbers show a lever pays, with an adopt-or-drop rule per lever.
4. **Make regression visible** (Story 3) with a budget in the job output instead of another silent bump. It shipped (PR #858): its warning is what reopens Story 2.

```mermaid
graph TD
  S0["Story 0: measure and root-cause"] --> S1["Story 1: cut the per-suite cost"]
  S0 --> S2["Story 2: shard the CI job (deferred)"]
  S1 --> S3["Story 3: keep it from regressing"]
  S3 -.->|"budget warning fires"| S2
```

Story 1 and Story 2 were independent once Story 0 landed. Story 1 removed most of the memory pressure, so Story 3 (visibility) goes first and Story 2 waits for its trigger.

---

## Stories

### Story 0 — Measure the integration suite and find what retains memory 🔴 ✅ Done

**Agent:** `backend-ts + devops`
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit, `docs/TESTING_STRATEGY.md`, `docs/CI_TRAPS.md` (the earlyoom and local-shard rows), `docs/STORY_SCHEMA.md`
**Dependencies:** none (foundation)
**Pattern:** Plain composition: a reporting script and CI flags over the existing job; no named design pattern applies, and no test code is changed.

**Description:**
Produce the data every later story is judged by, and name the cause of the memory growth. Add `--logHeapUsage` and a JSON report (`--json --outputFile`) to the CI integration run, upload the report as a workflow artifact (and print a short summary in the job log: total suites and tests, the 15 slowest suites, the heap after each of the heaviest 15 and at the last suite). Add `scripts/integration-report.cjs` (with a `.spec.cjs` run by `node --test`, as `pr-round-status.spec.cjs` is) that turns that JSON into the summary, so the same view is available locally.

Then investigate and record, in this TD's `## Findings` section, with numbers:

1. **Baseline** (from a green CI run, not a local run): `Test Suites` and `Tests` totals, the sorted list of suite paths, job duration, peak heap. These are the coverage baseline the whole TD must preserve.
2. **Where the memory goes:** run the suite locally in `--logHeapUsage` mode, and in at least one bisection (for example only the 97 Nest-booting suites against only the 71 hand-composed ones, or each context folder alone) to see which group's retained heap grows per suite; test whether the growth is the ts-jest compile and module registry, entity metadata (52 to 55 entities loaded per DataSource), the Nest module graph, or `TypeOrmModule` pools that outlive `app.close()`. Report the retained MB per suite for each group, and whether `workerIdleMemoryLimit` or running the same suites in separate processes flattens it.
3. **Where the time goes** for a typical short suite: transform and type-check, entity-metadata and DataSource initialisation, Nest `createTestingModule` plus `app.init()`, and the test bodies; one representative of each helper (`createBookingIntegrationApp`, `createBillingIntegrationApp`, `createTestDataSource`, `createSweepWorld`).
4. **Container reuse:** whether `TESTCONTAINERS_REUSE_ENABLE` does anything today (no `.withReuse()` exists), what one run spends on starting the containers and running about 80 migrations, and whether a pre-migrated template database would be safe given the fixed-UUID isolation rule (`docs/ENGINEERING_RULES_TESTING.md` § An integration test seeding fixtures under fixed/hardcoded tenant UUIDs).
5. **Repeated per-test setup (read-only analysis, nothing is changed):** the repository has about 1,793 integration test cases in 169 specs, every spec boots its app or `DataSource` once in `beforeAll`, and 35 specs also use `beforeEach`. List the specs where several tests repeat the same arrange (the same seed or fixture call), and the `beforeEach` blocks that re-seed data the tests only read; count them and estimate the seconds each would save if the arrange ran once (starting from the largest files: `booking.controller`, `recurring-booking-schedule.controller`, `service.controller`). Report overlapping scenarios for the owner to read as findings only: no test is merged, removed or edited under this TD, and a pair of tests that look redundant is listed with its evidence and left alone.
6. A ranked list of levers with their measured gain, which Stories 1 and 2 take as their input.

Fix the documentation drift the investigation proves: the container-reuse statements in `docs/ENGINEERING_RULES_TESTING.md` and `docs/TESTING_STRATEGY.md` say what the code does, and the heap-ceiling paragraph points to this TD.

**Backend use case steps:** none (test infrastructure and CI only).
**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `.github/workflows/pr-tests.yml` (modify: `--logHeapUsage`, `--json --outputFile`, the artifact upload and the job summary, on the `backend-integration` job only)
- `apps/backend/package.json` (modify: a `test:integration:report` script that adds the same flags locally; `test:integration` itself unchanged)
- `scripts/integration-report.cjs`, `scripts/integration-report.spec.cjs` (new)
- `scripts/integration-heap-reporter.cjs` (new: a Jest reporter passed on the CLI only, `--reporters default --reporters <file>`, writing each suite's path, duration and `memoryUsage`; no Jest config change)
- `package.json` (root, modify: an `integration-report:test` script, `node --test scripts/integration-report.spec.cjs`; renamed `integration-tooling:test` by TD62-S1, which also runs the orchestrator's and the projects check's specs)
- `.github/workflows/pr-quality.yml` (modify: a step running `pnpm integration-report:test` (now `integration-tooling:test`) beside `dep-cruise:test`, so the spec runs in CI)
- `docs/ENGINEERING_RULES_TESTING.md`, `.copilot/context.md` (modify: the corrected reuse statements and the pointer to these findings); `docs/TESTING_STRATEGY.md` and `docs/CI_TRAPS.md` needed no change in Story 0 (TD62-S1 edits both: the first said one shared ephemeral container per run)
- `.coderabbit.yaml`, `apps/backend/src/test/utils/valid-cpf.ts` and 10 `*.integration.spec.ts` files (modify: comments only, the container-reuse claim)
- `.gitignore` (modify: the `integration-report/` output folder)
- `td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (modify: `## Findings`)

**Acceptance criteria — product:**
- [ ] A contributor can see, for any PR, how long each integration suite took and how much heap the worker held after it, without rerunning anything.
- [ ] The cause of the memory growth, and the measured gain of each candidate lever, are written down with numbers before any suite or config change is made.

**Acceptance criteria — technical:**
- [ ] **No test coverage lost:** this story changes no existing test, assertion, Jest config or helper behaviour (it adds the report script's own spec, and its only edits to integration specs are comment corrections of the container-reuse claim); the green CI run after it shows the same suite and test totals as the baseline it records.
- Unit:
  - [ ] `integration-report.spec.cjs`: the slowest-suite ranking, the heap-after-suite series, a report with a failing suite, an empty report, and a fixture produced by `integration-heap-reporter.cjs` (the reporter has no spec of its own)
  - [ ] the spec runs in CI (`pr-quality.yml`), not only locally
- Integration: none (no application code changes)
- E2E: none
- [ ] The integration job still passes and its duration is not worse than the baseline by more than the cost of the extra flags (reported)
- [ ] `actionlint` and `zizmor` clean on the workflow change
- [ ] **Live-verification check:** open the PR, then read the job's summary and the uploaded artifact from the PR's own CI run (`gh run view <id> --log` and `gh run download`); pass = the report lists 169 suites and the totals equal the baseline, the heap series is present, and the artifact downloads.

**PR sequence:** 1 PR (a workflow and script change, no Terraform, so `infra/terraform/README.md`'s playbook does not apply).

**Discovery decisions (TD62-S0, 2026-11-28):**
- **Pattern:** plain composition; no named pattern applies.
- **Heap source:** Jest 30.5.2's `--json` output carries no `memoryUsage` (only the console reporter prints it), so per-suite heap and duration come from `integration-heap-reporter.cjs`; `--json --outputFile` stays for totals and test names.
- **Local investigation:** the integration suite may be run locally, one process at a time, as four sequential shards at 4096 MB (`docs/CI_TRAPS.md`); stop any container this story starts.
- **Findings in two passes:** the local analysis first; the CI baseline and peak heap as a follow-up commit on the PR branch once the PR's own run is green.
- **Item 5 stays read-only and bounded:** the three named files get a measured saving estimate; the other specs get counts only, gathered by a subagent that returns numbers, not file contents.

---

### Story 1 — Cut the cost of each integration suite where the data says it pays ✅ Done

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_TESTING.md` (§ Node's default V8 heap limit, § An integration test seeding fixtures under fixed/hardcoded tenant UUIDs, § Concurrency tests), `docs/TESTING_STRATEGY.md` (§ Real-GCS-emulator integration tests), Story 0's `## Findings`, `scripts/integration-report.cjs`
**Dependencies:** Story 0 (done)
**Pattern:** Plain composition: Jest configuration and test-helper changes, one lever per commit. No named design pattern applies; nothing new is abstracted.

**Description:**
Story 0 ranked the levers with numbers (`## Findings`). This story **measures each remaining lever under one protocol, then adopts it only if it clears the bar**; a lever below the bar is dropped and its numbers go in the Findings. Every adopted lever is its own commit so a regression is easy to revert.

**Adoption bar.** A lever is adopted when it cuts the single-process **suite time by at least 10%** (the median of three cold A/B runs) **or the peak heap by at least 10%** (a single run is enough when the gain dwarfs the spread: heap repeated within 1 to 4.5% across the lever 1 runs and within 7 to 10% across the lever 0 runs (raw values in the Findings), against gains of about 32%). The gain is counted **net of any fixed cost the lever adds** (lever 0's split adds about 13 s per run) and **as the marginal gain on top of the levers already adopted** (a warm Jest cache already skips type-checking, so lever 1 is judged after lever 2's data). Time is noisy here: two equivalent shard runs took 91 s and 84 s, the first run of a series was slower than the next two by 4 to 41% in 8 of the 10 time series listed below (the two with-flag series show none), and the CI job ranged 8m46s to 10m55s. A time gain is therefore only believed when the median of three clears the bar and the raw runs agree; a heap gain repeated within 1 to 10% and is the sturdier signal.

**Measurement protocol.** The host is quiet (no other Jest, Codex or push hook; `pgrep -af "jest|git push|codex"`); the Jest cache is cleared before every cold run (the command is in `docs/ENGINEERING_RULES_TESTING.md` § Where the Jest cache lives); A and B alternate (ABAB), three pairs, the median is the figure and every raw number is recorded in the Findings; the four-shard recipe at 4096 MB (`docs/CI_TRAPS.md`) is used locally, with `test:integration:report`'s reporter for per-suite figures. The PR's own CI run confirms the result; it does not decide it.

**Levers (locked at discovery, 2026-11-28).** In this order of work:

1. **Lever 2, measurement only: what a warm Jest cache is worth.** Run shard 4/4 (42 suites, 408 tests, the same unit as every other lever here) cold and then warm (same commit) and record the difference, so the later CI-cache story (not yet drafted) is sized with a number: the cache is restored per shard in Story 2's layout, so one shard is the unit that story needs, and the later story re-measures it on the final shard layout rather than extrapolating a whole-suite figure. No workflow cache step is added here: the PR's own first run is always a miss, a `main`-side producer job costs a full integration run per merge, and Story 2's shards each restore the cache, so the cache is designed with the shard layout in that later story.
2. **Lever 1: per-file type-checking in Jest.** Measure ts-jest in transpile-only mode (`isolatedModules` or `diagnostics: false`) as the marginal gain over the warm-cache figure from step 1 and on a cold cache (the path a cache producer and every cold run take). If it is under the bar, or decorator metadata changes (below), measure `@swc/jest` (swc already builds production). `tsc --noEmit` keeps type-checking every spec and helper. **Scope (decided in the PR's first review round):** the per-file compile applies to the integration projects and the global setup only; the unit project and every coverage run keep the type-aware compile, because the per-file output makes Istanbul count the emitted metadata type guards as branches (below).
3. **Lever 0: retire `--experimental-vm-modules` from the main run.** The guard in `src/test/integration-run-guard.ts` demands the flag because `teeny-request` 10 (pinned by a security override in `pnpm-workspace.yaml`; `@google-cloud/storage` itself declares `^9`) does an unconditional `import('node-fetch')` that Jest's CommonJS mode rejects, and only **two specs with 9 tests** reach the real storage emulator: `shared/infrastructure/gcs/gcs-signed-url.adapter.integration.spec.ts` (8) and `contexts/platform/infrastructure/controllers/hotsite-admin.controller.gcs-promotion.integration.spec.ts` (1). **A `@google-cloud/storage` bump does not fix it** (checked against the published 9.0.0: it depends on `gaxios` 8.3.1, whose CommonJS build still does `await import('node-fetch')`), and adapting the specs would weaken them. Measure first with a scratch guard bypass that is never committed: one shard without the flag and without those two specs, against the baseline (about 31 MB retained per suite). Only if it clears the bar, **net of the extra run's fixed cost**, split the two specs into their own Jest project (`integration-gcs`), run by its own invocation that keeps the flag, while the main project drops it. Requirements of the split:
   - the heap reporter writes one file per invocation (today it truncates its file when a run starts, so a second run would overwrite the first) and `scripts/integration-report.cjs` merges them;
   - the script keeps **both** invocations' exit codes, so a failure in the second run is not hidden;
   - `createPlatformIntegrationApp({ useRealStorage: true })` throws the guard's actionable message when the flag is missing, so the cryptic ESM error never returns looking like a flake (the reason the guard was written);
   - a check, in `scripts/` or as a backend unit spec, that the two projects together list exactly the `*.integration.spec.ts` files on disk, so no spec can match neither;
   - `pr-tests.yml` runs both invocations in the same job, and every place that says `--selectProjects integration` is updated: `.claude/commands/pre-pr.md` and `implement-story.md` (regenerate their `.agents` mirrors with `bash scripts/codex-skill.sh`), `docs/CI_TRAPS.md` rows 132 and 376, `docs/TESTING_STRATEGY.md`, `docs/ENGINEERING_RULES_TESTING.md`, and the error text in `src/test/test-datasource.ts`.
4. **Lever 4, measurement only: what the Nest test helpers' module graph costs.** Record, per helper, the load cost of the modules it imports (the booking helper took 1.6 s warm and 6.4 s cold in Story 0). **No helper is changed here**: trimming what a suite boots would change what it tests, which the no-coverage-loss rule forbids unless wiring is not what the suite asserts. A later story decides from this data.

**Dropped, with Story 0's numbers (no work here):** `workerIdleMemoryLimit` (Jest runs in band; there is no worker to recycle), per-suite entity lists (a DataSource initialises in 20 to 85 ms and the hand-composed suites retain a third as much), a template database or container reuse (at most about 2% of a 9 to 11 minute job), hoisting read-only arrange (at most 13.7 s of 335 s, 4%), and another ceiling bump.

**Coverage proofs (the no-coverage-loss constraint, checked mechanically for every adopted lever; the unit suite's branch totals must also stay at 8,695 or close to it, since a jump means the metadata guards are being counted):**
- the sorted `path :: fullName` list of the run equals the baseline of 2,349 unique names (hash `01cc901634c2df4d` once the one title that embeds a per-run random slug, `ikaro-owner-<8 hex>` in `internal-signup.controller.integration.spec.ts`, is normalized; `f6743f99882c6746` unnormalized, from the CI run of Story 0's PR, reproducible on the Story 0 merge commit `d381e521c`), all passed, with the 169 baseline suites matching hash `c883533ccd51ebe1` and the column guard as the one added file (170 files, hash `3391535b1349134b`; 171 files, `800d0b214229b70c` and 2,362 tests once `main`'s M26-S19a integration spec is merged);
- for a transformer change (lever 1), the emitted decorator metadata (`design:type`, `design:paramtypes`, `design:returntype`) of every entity, injectable and controller does not differ in any way that reaches runtime from the current compile (every difference is inert: a TypeORM column that declares its `type`, a Nest parameter with an explicit `@Inject` token), checked by a one-off dump of the `design:*` metadata under both compiles, and pinned by a permanent integration spec (it must run under the per-file compile) that fails when a column would reflect as `Object`: TypeORM and Nest read the metadata at runtime, and explicit column types can hide a difference from the tests;
- for the split (lever 0), the two projects together list exactly the files on disk.

**Backend use case steps:** none.
**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify (only for the levers adopted; the measurement scratch work is never committed):**
- `apps/backend/jest.config.ts` (modify: the transform options if lever 1 is adopted; the `integration-gcs` project and the main project's path ignore if lever 0 is)
- `apps/backend/src/test/integration-run-guard.ts` and `integration-run-guard.spec.ts` (modify, lever 0: the guard names the project that needs the flag; spec cases for both projects)
- `apps/backend/src/test/utils/platform-integration-app.ts` (modify, lever 0: `useRealStorage` throws the guard's message without the flag)
- `apps/backend/src/test/test-datasource.ts` (modify, lever 0: the error text)
- `apps/backend/package.json` (modify: the scripts for the second project and both invocations of `test:integration:report`)
- `scripts/integration-run.cjs` and its spec (new, lever 0: runs both invocations, keeps both exit codes, writes one heap file and one Jest JSON per invocation); `scripts/integration-report.cjs` and its spec (modify, lever 0: merges the invocations of a report folder); `scripts/integration-heap-reporter.cjs` needed no change (it already writes the file named by `INTEGRATION_HEAP_FILE`)
- `scripts/integration-projects-check.cjs` and its spec (new, lever 0: the projects-equal-disk check), run by `pnpm integration-projects:check` in the Architecture validation job
- `.github/workflows/pr-tests.yml` needed no change: the job already runs `test:integration:report`, which now runs both invocations in the same job; `.github/workflows/pr-quality.yml` (modify: the tooling specs and the projects check)
- `package.json` (modify: `integration-tooling:test` and `integration-projects:check`), `apps/backend/tsconfig.jest.json`, `apps/backend/src/test/integration-gcs-setup.ts`, `apps/backend/src/test/entity-column-types.integration.spec.ts` (an integration spec, because it must run under the per-file compile), `apps/backend/src/test/utils/platform-integration-app.spec.ts` (new)
- `.claude/commands/pre-pr.md`, `.claude/commands/implement-story.md` and their regenerated `.agents/skills/*/SKILL.md` mirrors, `docs/CI_TRAPS.md`, `docs/TESTING_STRATEGY.md`, `docs/ENGINEERING_RULES_TESTING.md` (modify: the new invocation, the adopted and dropped levers with their numbers)
- `td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (modify: `## Findings`, the adopt-or-drop table with every raw measurement)

**Acceptance criteria — product:**
- [ ] Each remaining lever has a decision (adopted or dropped) backed by the measured numbers in the Findings, and the levers adopted measurably cut suite time or peak heap by the bar, with before and after figures from CI in the PR body.

**Acceptance criteria — technical:**
- [ ] **No test coverage lost:** the sorted `path :: fullName` list of the integration run is the baseline's 2,349 names (hash `01cc901634c2df4d` with the per-run random slug in one title normalized, all passed) plus the 2 tests of `entity-column-types.integration.spec.ts` (2,351 tests), and the suite list is the baseline's 169 files plus that one (170 files, hash `3391535b1349134b`; the baseline's was `c883533ccd51ebe1`; on a branch that also carries `main`'s M26-S19a (`apply-charge-fact.service.alignment.integration.spec.ts`, 11 tests) the totals are 171 files, hash `800d0b214229b70c`, and 2,362 tests; the check is that every baseline name is still present and that the only additions are named); no spec is deleted, skipped, merged or weakened. No existing integration spec is modified; the spec changes are the guard spec's update and one new unit spec (`platform-integration-app.spec.ts`) and one new integration spec (`entity-column-types.integration.spec.ts`, which must run under the per-file compile it protects).
- [ ] **Transformer equivalence (if lever 1 is adopted):** the decorator metadata of every entity, injectable and controller shows no difference that reaches runtime before and after (the listed differences are in the PR body), and `src/test/entity-column-types.integration.spec.ts` fails when a column reflects as `Object`.
- [ ] **Projects equal disk (if lever 0 is adopted):** a named test fails when a `*.integration.spec.ts` file matches neither project, and passes now; the two specs still run against the real storage emulator in the same CI job.
- [ ] **Lever 0 is decided with numbers:** the specs that need the flag are listed, the retained MB per suite and peak heap with and without the flag are in the Findings, and the extra run's cost is subtracted before the bar is applied.
- [ ] **Type safety kept:** if any type-check setting changes, a deliberately wrong type in one spec fails the CI type-check job (evidence in the PR; not committed), and `tsc --noEmit` still includes every spec and test helper.
- Unit:
  - [ ] `integration-run-guard.spec.ts` (lever 0): the main project runs without the flag; a spec of the `integration-gcs` project without it fails with the actionable message; `useRealStorage: true` without the flag throws the same message
  - [ ] `integration-report.spec.cjs` (lever 0): two heap files merge into one report, a failed second invocation fails the script, an empty second file is tolerated
  - [ ] the full backend unit suite passes with the same tests as before the change plus the two this PR adds (this PR adds 1 suite and 2 tests to the unit suite: 725 suites and 8,648 tests on Story 0's head, 726 and 8,650 on this branch before `main` is merged, whose own unit specs add to both)
- Integration:
  - [ ] the full integration run in CI passes with the same suite and test count and names
- Tenant isolation: [ ] the fixed-UUID and concurrent-lock specs (`docs/LOCK_CATALOG.md` § 3.1) still pass and still fail without their lock (one mutation check named in the PR)
- E2E: none
- [ ] Coverage ≥80% on changed code, `tsc --noEmit` clean, lint clean

**Live-verification check:** the PR's own CI run (the same commit range as the measurement): `Backend Integration Tests` shows 170 suites and 2,351 tests before `main`'s M26-S19a spec is merged, 171 and 2,362 after (the baseline's 169 suites and 2,349 names plus the column guard's 1 suite and 2 tests, plus that spec's 1 suite and 11 tests; the names hash is the baseline's once those 2 are set aside), the merged report lists both invocations, and the job duration and peak heap are reported against Story 0's baseline (10m34s, 6,287 MB). A lever adopted on local numbers whose CI run does not confirm the gain within the noise is reverted. Cold-versus-warm cache numbers are not verified in CI here; the later CI-cache story (not yet drafted) verifies the cache itself.
**PR sequence:** 1 PR (workflow, Jest configuration and test-helper changes; no Terraform, so `infra/terraform/README.md`'s playbook does not apply). If no lever clears the bar, the PR is the Findings plus the docs only.

**Discovery decisions (TD62-S1, 2026-11-28):**
- **Levers kept:** 0, 1, and the measurements of 2 and 4; 3, 5, 6 and 7 dropped with Story 0's numbers.
- **Bar:** 10% suite time (median of three cold A/B runs) or 10% peak heap, net of added fixed cost and marginal over adopted levers; the 5% proposed first was below the measured noise.
- **Transformer:** ts-jest transpile-only first, `@swc/jest` as the fallback, both gated by the decorator-metadata diff.
- **Jest cache:** carved out into a later story, not yet drafted (restore on every run, save only from `main`, designed with the shards); this story only measures cold against warm.
- **Coverage proofs:** the exact test-name list (hash above), the metadata diff and the projects-equal-disk check, on top of the suite and test counts.
- **Dependency bump:** ruled out as a fix for lever 0 (`@google-cloud/storage` 9.0.0 still reaches `await import('node-fetch')` through `gaxios` 8.3.1).

---

### Story 2 — Shard the backend integration job in CI

> **Reopened 2026-12-31.** Deferred on 2026-11-28 after Story 1 (5m17s, peak 3,736 MB). The trigger fired: run 52903114629 peaked at 6,598 MB of 8,240 MB (80%, warns at 60%) with 239 main and 3 gcs suites. The discovery block below replaces the 2026-11-28 correction notes.

**Agent:** `devops`
**Complexity:** M
**Docs to load:** `docs/GITHUB_WORKFLOWS_GUIDELINES.md`, `docs/CI_TRAPS.md` (the sharding and haste-map rows, § CI workflow configuration traps), `docs/ENGINEERING_RULES_TESTING.md` (§ Node's default V8 heap limit), `docs/TESTING_STRATEGY.md`, Story 0's `## Findings`
**Dependencies:** Story 0
**Pattern:** Matrix fan-out with an aggregator job (a fan-out/fan-in of the same command over disjoint slices); the force it resolves is that one worker's heap grows with the whole suite while a shard's grows with its slice.

**Description:**
Run `backend-integration` as a matrix of `--shard=i/N` jobs, each on its own runner with its own Postgres and fake-GCS container (so their containers never collide), with `N` chosen from Story 0's timings so the shards finish close together and each fits the heap ceiling with headroom (the ceiling goes back down from 8192 to a value Story 0's numbers justify; `docs/ENGINEERING_RULES_TESTING.md` is updated to say why). Pre-decided design points:

- **The required check name stays `Backend Integration Tests`.** The branch ruleset requires that check by name, and a matrix renames its jobs to `Backend Integration Tests (1/4)`. A final aggregator job named exactly `Backend Integration Tests` (`needs: <the matrix>`, `if: always()`, passing only when every shard succeeded) keeps the required context unchanged, so the ruleset needs no manual edit and no PR is ever blocked by a missing check. `test-suite-passed` keeps depending on it.
- **The union of the shards must equal the whole suite.** Each shard writes its JSON report (Story 0) as an artifact; the aggregator downloads them and a script, `scripts/integration-shard-union-check.cjs` (with a `.spec.cjs`), fails the job unless the set of suite paths executed across all shards equals the set of `*.integration.spec.ts` files on disk and the summed test count is at least the baseline's. A lost or double-run suite, or a shard that silently ran nothing, turns the check red.
- **Both Jest projects are covered, not only the sharded one.** Since TD62-S1 the suite is two projects: `integration` (sharded here) and `integration-gcs` (the real-storage specs, which need `--experimental-vm-modules`). The matrix shards `test:integration:main`, and the real-storage specs run once, through `test:integration:gcs`, in their own job or one extra matrix leg; the union check reads the report of every shard and of that run, so the two specs cannot drop out when only the main project is sharded. `scripts/integration-run.cjs` runs both invocations today; the shard jobs call the two scripts directly.
- **`fail-fast: false`** on the matrix, so one failing shard does not hide the others' results, and `timeout-minutes` is set (the job has none today).
- Each shard keeps `--maxWorkers=1`, and `TESTCONTAINERS_REUSE_ENABLE` is dropped from the job unless Story 1 made it real.
- Sharding is CI-only. TD82 removed the local full-run commands: locally, integration specs run through `pnpm local:int` on the specs a change touches, and the full suite is left to CI.

**Backend use case steps:** none.
**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**IAM / permissions:** none (workflow permissions unchanged; the shard job keeps `contents: read`; artifact upload and download use the existing token).

**Files to create/modify:**
- `.github/workflows/pr-tests.yml` (modify: the `backend-integration-shard` matrix, the `backend-integration` aggregator, artifacts, timeout, drop `TESTCONTAINERS_REUSE_ENABLE`)
- `scripts/integration-run.cjs`, `scripts/integration-run.spec.cjs` (modify: `--shard=i/N` and `--gcs`)
- `scripts/integration-shard-union-check.cjs`, `scripts/integration-shard-union-check.spec.cjs` (new)
- `scripts/integration-report.cjs`, `scripts/integration-report.spec.cjs` (modify: the budget warning no longer says to reopen this story)
- `package.json` (modify: `integration-tooling:test` lists the new spec)
- `docs/ENGINEERING_RULES_TESTING.md` (heap budget section and the container-reuse sentence), `docs/DEFINITION_OF_DONE.md`, `docs/GITHUB_WORKFLOWS_GUIDELINES.md`, `docs/TESTING_STRATEGY.md`, `docs/CI_TRAPS.md` (modify)
- `.claude/commands/implement-story.md` and its `.agents` mirror (modify)
- `apps/backend/jest.config.ts` (modify only its comments, if the new invocations make them false)
- `td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (modify: `## Findings`)
- verify-only: `apps/backend/package.json` (the shard argument is appended to the existing script)

**Acceptance criteria — product:**
- [ ] The backend integration check on a PR finishes in about the time of its slowest shard instead of the whole suite, and no longer depends on a single worker's heap.
- [ ] Nothing a contributor or the ruleset relies on changes: the check is still called `Backend Integration Tests`, and `All Checks Passed` still gates on it.

**Acceptance criteria — technical:**
- [ ] **No test coverage lost:** the union check passes on the PR's own run, and suite and test totals before and after are in the PR body
- Unit:
  - [ ] `integration-shard-union-check.spec.cjs`: fails on a suite missing from all reports, a suite run twice, an unexpected suite path, a missing shard report, a missing, corrupt or field-less `jest-main.json` or `jest-gcs.json`, an empty shard, a suite with no tests, a pending or todo test, a failed test, and a total below the suite or test floor; passes on a complete run of both projects
  - [ ] `integration-run.spec.cjs`: `--shard=2/4` reaches the main project only; gcs runs only with `--gcs`; a path or a malformed shard is rejected; no arguments behaves as today; `--report` is forwarded; a failure of either invocation fails the run
  - [ ] `integration-report.spec.cjs`: the warning says to add a shard
- Integration: none (the job is the test)
- E2E: none
- [ ] `actionlint` and `zizmor` clean
- [ ] **Live-verification check, before the merge review:** (a) `gh api repos/lmmoreira/ikaro/branches/main/protection/required_status_checks` lists `Backend Integration Tests` and `gh pr checks <N>` shows it passing; (b) per-shard durations and heap are recorded against the baseline; (c) on a throwaway branch, a failing spec in one shard turns `Backend Integration Tests` and `Test Suite Passed` red; (d) on a throwaway run, one suite excluded with `--testPathIgnorePatterns` turns the union check red; (e) a PR with no app change still reports the required check and is mergeable. All results go in a PR comment with the commands.

**Resolved during story-discovery (2026-12-31):**
- **Pattern:** matrix fan-out with an aggregator job. Force: one worker's heap grows with every suite.
- **Decisions:** 1. Shards → 4 (user; simulated slowest-shard suite time 180 to 275 s against 525 to 845 s today, not measured). 2. Heap ceiling → stays 8,192 MB per shard, replacing the "lower it" text above (user; reviewer preferred 4,096 MB; at 4,096 the 60% warning would return at about 360 suites). 3. The storage specs → run on shard 1, after main (user). 4. Test-count floor → kept, with the no-tests and pending checks added; suite and test floors are constants in the union script, recomputed from `main` at implementation and lowered only in a reviewed diff (reviewer-accepted). 5. The aggregator keeps job id `backend-integration` and the name `Backend Integration Tests`, needs the matrix and `detect-changes`, and runs with `if: always()`: it passes on a successful no-app classification, otherwise only when every shard succeeded and the union check passes (evidence: a skipped required job counts as passing). 6. The required check is in legacy branch protection, not the rulesets (evidence: the live API).
- **Design review:** union check is its own script reusing the disk enumeration of `integration-projects-check.cjs`; it validates the raw Jest JSON strictly and normalizes `apps/backend/src/...` and `src/...`, because the report reader tolerates missing files. No port. A new Jest project needs `jest.config.ts`, `PROJECTS`, `INVOCATIONS`, the matrix and the check updated together.
- **Out of scope / Non-goals:** moving the test jobs into a reusable workflow, web unit and Playwright sharding, and test selection (all TD84).
- **Independent review:** Codex, 1 round, `BLOCKED_NEEDS_DECISION` (1 critical, 3 important, 1 minor); all findings accepted except the 4,096 MB preference, settled by the user.
- **Not verified:** real sharded durations; whether any spec depends on rows another suite leaves behind once the assignment changes; `actionlint` and `zizmor` are not installed locally.

**PR sequence:** 1 PR (workflow, script and docs only; no Terraform, no `infra-app-mix-ok` needed). It lands after Story 0 so the report it consumes exists.

---

### Story 3 — Keep the integration suite from regressing ✅ Done

**Agent:** `devops + backend-ts`
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_TESTING.md` (§ Node's default V8 heap limit), `docs/CI_TRAPS.md`, `docs/DEFINITION_OF_DONE.md`, `docs/GITHUB_WORKFLOWS_GUIDELINES.md`, Stories 0 and 1's `## Findings`
**Dependencies:** Story 1 (Story 2 is deferred; if it lands first, the budget is written per shard)
**Pattern:** Plain composition: a budget check over the report Story 0 produces; no named design pattern applies.

**Description:**
Replace "bump the ceiling" with a visible budget over the report Story 0 produces. Decided in discovery (2026-11-29):
- **Shape.** A 2-to-3-line "Budget" block at the top of the existing job summary (peak heap against the ceiling, the share used, the job's suite time). Suites over the slow threshold are flagged inside the existing "slowest suites" table; there is no second table.
- **Ceiling source.** `scripts/integration-heap-reporter.cjs` records V8's real `heap_size_limit` (`v8.getHeapStatistics()`, in the same process as the single Jest worker) as a `limitMB` field, so the report never parses `package.json` and no number is duplicated. V8's limit sits slightly above the `--max-old-space-size` value; the report displays it rounded and the implementation checks the offset empirically. An artifact from before this story has no `limitMB` and degrades to a "ceiling unknown" line.
- **Thresholds.** Warn when the peak passes **60% of the ceiling** (about 4,900 MB of 8,192 MB, roughly 59 more suites of runway at +20 MB per suite, from Story 1's 3,736 MB peak). This is also the trigger that reopens Story 2, and the doc says so. The slow-suite threshold is one **5 s** constant in `integration-report.cjs` only (3 of 171 suites today); `jest.config.ts` gets no `slowTestThreshold`, so the number lives once.
- **Visibility.** The summary plus a `::warning::` annotation, so the PR's Checks tab shows it without opening the job summary. It is never a failing check: an over-budget run exits 0 (a red PR for a slow file would block unrelated work).
- **Docs.** The heap-limit section of `docs/ENGINEERING_RULES_TESTING.md` is rewritten so the next agent's first step is the budget, then a trimmed helper or sharding (reopen Story 2), with a ceiling bump as the last resort and the evidence it needs. `docs/DEFINITION_OF_DONE.md` gets a row in its "which checks a story's diff triggers" table. The "last green run's heap" line in `implement-story.md:61` becomes "read the job summary", and the stale "about 10 minutes (about 600 s for 102 suites)" in `pre-pr.md:224` is corrected to the post-Story-1 figures.

**Backend use case steps:** none.
**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `scripts/integration-heap-reporter.cjs` (modify: record `limitMB`)
- `scripts/integration-report.cjs`, `scripts/integration-report.spec.cjs` (modify: the budget block, slow flag, `::warning::`; the spec already covers the heap reporter)
- `docs/ENGINEERING_RULES_TESTING.md`, `docs/DEFINITION_OF_DONE.md` (modify); `docs/CI_TRAPS.md` only if a trap entry is needed
- `.claude/commands/implement-story.md` (modify: line 61), `.claude/commands/pre-pr.md` (modify: line 224) and the regenerated `.agents` mirrors from `bash scripts/codex-skill.sh`
- `.github/workflows/pr-tests.yml` (modify: the `app` path filter gains `scripts/integration-*.cjs`; found in round 1 of the PR, because a scripts-and-docs change skipped Backend Integration Tests, so the story's own CI evidence could not exist)
- Not touched: `apps/backend/jest.config.ts`, `story-discovery.md` (none carries the text)

**Acceptance criteria — product:**
- [ ] A contributor who adds integration suites sees, in the PR's job summary, how close the job (or each shard, once Story 2 exists) is to its heap budget and which suites are slow, before it becomes a failing job.

**Acceptance criteria — technical:**
- [ ] **No test coverage lost:** no spec changes; the suite and test totals (171 suites, 2,362 tests at Story 1's merge, plus any since) are unchanged on the story's own CI run.
- Unit:
  - [ ] `integration-report.spec.cjs`: a heap over 60% of the ceiling warns (summary line and `::warning::`), one under it does not; a suite over 5 s is flagged in the slowest table; an over-budget run still exits 0; a report with no heap data or no `limitMB` degrades to a message instead of failing; the heap reporter records `limitMB`
- Integration: none
- E2E: none
- [ ] `architecture-check`, `actionlint` and `zizmor` clean; the Codex mirrors regenerated in the same commit
- [ ] **Live-verification check:** the PR's own CI run shows the budget lines in the job's summary; pass = a warning is visible when run against a report fixture over the budget (shown in the PR) and absent on the real green run.

**PR sequence:** 1 PR.

---

## Findings

*(Written by Story 0 and appended to by Stories 1 and 2: the baseline, the retention analysis, the ranked levers, the adopt-or-drop table and the shard layout, each with numbers.)*

### Finding 0 — measurement and root cause (written by Story 0) (2026-11-28)

Measured locally on the development host (8 GB RAM, warm Docker images) with the report tooling this story adds. Local runs were four sequential shards at 4096 MB (`docs/CI_TRAPS.md`), because one 8 GB process does not fit this host beside Docker. **The CI baseline is the second column of the Baseline table, taken from this story's own PR run.**

#### 1. Baseline (the coverage the whole TD must preserve)

| | Local (four shards, cold Jest cache) unless stated |
|---|---|
| Suites | **169** (43, 42, 42, 42 per shard), 0 failed |
| Tests | **2,349** passed, 0 failed (638, 549, 754, 408 per shard); the TD's "about 1,793" was an undercount |
| Sorted suite list | 169 paths (170 after TD62-S1 adds the column guard spec); `cd apps/backend && find src -name '*.integration.spec.ts' \| sort \| sha256sum` starts `c883533ccd51ebe1` (the `src/` path prefix is part of the hashed text, so run it from `apps/backend`). The suites the four shards executed hash to the same value, so **the union of the shards equals the files on disk** |
| Test names | **2,349 unique `path :: fullName`, all passed**; sorted hash `f6743f99882c6746` (taken from the CI artifact of run 46140636192, which expires on 2026-12-12; the list is reproducible on the merge commit `d381e521c`). **One title embeds a per-run random slug** (`ikaro-owner-<8 hex>` in `internal-signup.controller.integration.spec.ts`), so a comparison normalizes it: normalized hash **`01cc901634c2df4d`** |
| Sum of suite durations | 335 s (median suite 1.6 s; 6 suites over 5 s, 50 s in total; slowest `recurring-booking-schedule.controller` 18.2 s) |
| Peak heap per shard | 2,299 / 2,134 / 2,226 / 2,036 MB (first suite 708 to 948 MB) |
| CI job before this PR (last eight runs, from the TD) | 8m46s to 10m55s, one worker, no report |
| **CI run on this PR** (`Backend Integration Tests`, run 46140636192) | 10m34s; **169 suites, 2,349 tests, 0 failed** (the same totals); suite time 552 s; heap 1,131 MB after the first suite and 6,163 MB after the last (suite 169), **peak 6,287 MB**, +30 MB per suite; the 169 suite paths in the artifact hash to `c883533ccd51ebe1`, the value for the files on disk |

#### 2. Where the memory goes: the worker retains every suite, linearly

- **Retention is linear in the number of suites in one process.** Each shard grows from about 0.7 to 0.95 GB after its first suite to 2.0 to 2.3 GB after its 42nd, about **31 MB per suite on average**; there is no plateau and no step. 169 suites at that slope reach about 6 GB, which is the heap the crashed run died at (5.9 GB, exit 134). A separate process per shard resets it, so four shards of 42 peak at 2.0 to 2.3 GB each.
- **Nest-booting suites retain about three times as much as hand-composed ones.** Mean growth after a suite: **97 Nest-booting suites, 46.7 MB (median 48)**; **64 `createTestDataSource` suites, 14.0 MB (median 11)**; 8 others, 30.8 MB. Classification is by the spec's imports (`Test.createTestingModule`, `create*IntegrationApp`, `createSweepWorld`, against `createTestDataSource`). The largest single steps (66 to 103 MB) are all Nest-booting notification, booking and billing specs.
- **Not the cause:** `app.close()`/`destroy()` (every spec has one, token grep); Nest application boot itself (below, it is cheap); the number of entities per DataSource (the hand-composed suites carry the same 52 and retain about a third as much).
- **Most likely cause (not isolated): the per-file module registry.** Jest evaluates the whole module graph again for every spec file (below: the booking helper costs 1.6 s per suite just to load), and a worker that stays alive keeps each file's evaluated modules reachable. The Nest suites load the largest graphs, and they retain the most. Two things could not be tested here: **`--experimental-vm-modules`** (a known Jest leak source; `integration-run-guard.ts` refuses to start without it because `teeny-request` dynamically imports the ESM-only `node-fetch`, and the guard may not be edited in this story), and **`workerIdleMemoryLimit`** (it recycles Jest *workers*; with `--maxWorkers=1` Jest runs in band in the main process, so there is no worker to recycle). Both are measured by Story 1 where a config change is allowed.
- **Running the suites in separate processes flattens it.** Four shards of about 42 suites each stay under 2.3 GB, against the 8 GB ceiling a single process needs.

#### 3. Where the time goes for a typical suite (booking helper, billing helper, `createTestDataSource`, `createSweepWorld`)

One scratch spec (not committed) timed each helper's phases, cold Jest cache then warm:

| Phase | Cold | Warm |
|---|---|---|
| `createTestDataSource()` import (transform + load, 52 entities) | 582 ms | 368 ms |
| `createTestDataSource()` initialise, first / second in the file | 72 ms / 21 ms | 85 ms / 40 ms |
| `createBookingIntegrationApp` helper import (transform + module graph) | **6,393 ms** | **1,612 ms** |
| `createBookingIntegrationApp()` compile + `app.init()`, first / second | 208 ms / 83 ms | 203 ms / 81 ms |
| `createBillingIntegrationApp` helper import | 1,784 ms | 258 ms |
| `createBillingIntegrationApp()` | 56 ms | 67 ms |
| `createSweepWorld` import / call | 247 ms / 22 ms | 33 ms / 19 ms |

**Booting the app and the DataSource is cheap (about 20 to 200 ms). What a suite pays is loading modules: 1.6 s to evaluate the booking graph even with every file already transformed, and 6.4 s on a cold cache, where ts-jest also type-checks.** CI has no Jest cache, so every CI run is the cold case. The mean Nest-booting suite takes 2.26 s, a hand-composed one 1.24 s, so module loading is most of a typical short suite.

#### 4. Container reuse: inert, and a fixed cost of about 13 seconds per run

- `TESTCONTAINERS_REUSE_ENABLE: 'true'` does nothing. Testcontainers 12.2.2 reuses a container only when `.withReuse()` was called (`generic-container.js:91` tests `this.reuse`), and no container in `apps` or `packages` calls it. A GitHub-hosted runner is also a fresh machine for every job. `docs/ENGINEERING_RULES_TESTING.md` § An integration test seeding fixtures under fixed/hardcoded tenant UUIDs and `.copilot/context.md` said a CI container carried corruption into a later run; both are corrected in this story. Ten spec comments, `src/test/utils/valid-cpf.ts` and `.coderabbit.yaml` repeated the old claim; they are corrected in this story (comments only). The `TESTCONTAINERS_REUSE_ENABLE` line in `pr-tests.yml` is removed by Story 2.
- **What one run spends on containers and migrations:** a one-suite run took 14.3, 14.9 and 17.2 s of wall time against 2.0, 2.0 and 5.0 s of Jest time, so Postgres and fake-gcs start, about 80 migrations and teardown cost **about 12 to 13 s per run** (images already pulled). Cross-check: shard 4 without the heap flags took 84 s of wall time for 71 s of suite time, the same 13 s.
- **Pre-migrated template database / real reuse: not worth it.** The ceiling of the gain is about 12 s of a job that takes 9 to 11 minutes (about 2%), per run and per shard, and it would put fixed-UUID rows from one run in front of the next, which the isolation rule exists to prevent. **Drop** (Story 1 lever 6).

#### 5. Repeated per-test setup (read-only; no test was changed or listed for removal)

The numbers that matter:

- 35 of 169 specs have a `beforeEach`. About **2 re-seed data the tests probably only read** (`customer.repository`, `typeorm-expiry-sweep-state.repository`, both unsure); **14 reset state the tests mutate** (must stay); **19 only recreate in-memory fakes, a counter or a spy** (cost nothing). No spec recreates its app per test. The "35 specs use `beforeEach`" figure is therefore not where time goes.
- The three largest files have **no** `beforeEach`; their repeated arrange is inline helper calls per test: `booking.controller` (115 tests; `createApprovedBooking` x5, `createApprovedCustomerBooking` x6, `guestBooking` x8, `createResource` x7; mostly mutating), `recurring-booking-schedule.controller` (81 tests; `seedService` x59, `postFridayPattern` x46; mixed), `service.controller` (62 tests; **`provisionTenant()`, a full `POST /internal/tenants`, x39**, almost always as a deliberate `isolatedTenant`; the one real hoisting candidate, with its isolation purpose to weigh). **Upper bound on the saving, from this run's per-test durations** (the whole test-body time of the file, arrange plus act plus assert, so the real saving is a fraction of it): `service.controller` at most 2.3 s of its 4.1 s (62 tests, median 38 ms), `booking.controller` at most 4.7 s of 8.2 s (115 tests, median 34 ms), `recurring-booking-schedule.controller` at most 6.7 s of 18.2 s (81 tests, median 61 ms). Together at most 13.7 s of the 335 s of suites (4%), even if every arrange cost the whole test; the rest of those files' time is outside their test bodies (module load, `beforeAll`, `afterEach`). Story 1 measures a real hoist where it tries one.
- Overlapping scenarios are by identical test title only and the bodies were not compared; they are findings, not duplicates: the same job idempotency title in three jobs (`admin-schedule-reminder`, `booking-reminder`, `notify-expiring-points`); "tenant isolation: an event of Tenant A never reaches Tenant B" in three notification handlers; the suspended-tenant gate pair in the six `*-tenant-access.integration.spec.ts` files plus `cross-cutting-tenant-access`; `returns 404 when booking does not exist` x8 and cross-tenant service 404 titles x11 inside two controllers; same-file repeats `cannot cancel a booking from tenantB` (booking.controller) and the `customer.controller` tenant-isolation title. Left alone.

#### 6. The measurement itself has a cost: do not force garbage collection

`--expose-gc` makes Jest collect after every suite to read the heap. On shard 4 (42 suites): **plain run 91 s; with `--logHeapUsage`, the reporter and `--json` plus `--expose-gc` 141 s; the same flags without `--expose-gc` 84 s.** The heap series without it stays within about 5% of the forced-GC one (811 to 2,058 MB against 770 to 1,981 MB), because retention dominates. So `test:integration:report` and the CI job run **without** `--expose-gc` and add no measurable time; the 169-suite baseline above was taken with it, so a CI run's heap figures will read a few percent higher.

#### Ranked levers (input to Stories 1 and 2)

| # | Lever | Measured gain | Verdict |
|---|---|---|---|
| 1 | **Shard the CI job (Story 2)**: four sequential processes of about 42 suites peak at 2.0 to 2.3 GB; parallel jobs also divide the time | memory: each shard's peak still grows with the suites it runs (about 31 MB per suite) but it holds a quarter of them, so the per-process peak falls from 6.3 GB (the single CI process, measured) to about 2.3 GB at four shards, and further with more shards; time: a 42-suite shard took 84 s (shard 4, no heap flags, including the 13 s setup) against about 335 s of suites in one job | **Adopt (Story 2)** |
| 2 | **Cut module-load cost per suite (Story 1)**: `ts-jest` `isolatedModules` / `diagnostics` (type-check already runs in `tsc --noEmit`), a lighter module graph for the Nest helpers | the booking helper alone: 6.4 s cold against 1.6 s warm; the whole-run effect of dropping type-check is **not measured**, Story 1 measures it on a cold cache | Measure, then adopt or drop (Story 1) |
| 3 | **Remove the need for `--experimental-vm-modules`** (`teeny-request` ESM import) | **not measured** (the guard blocks it); a known retention source | Measure first in Story 1 |
| 4 | **Hoist read-only arrange** (`service.controller` `provisionTenant`, `customer.repository`) | upper bound 13.7 s of 335 s (4%) over the three largest files; at most two `beforeEach` blocks and one helper | Only if Story 1 times a gain above the noise |
| 5 | **`workerIdleMemoryLimit`** | none: it applies to workers, and `--maxWorkers=1` runs in band | **Drop** |
| 6 | **Template database / real container reuse** | at most about 12 s of 9 to 11 minutes (2%) | **Drop** |
| 7 | **Raise the heap ceiling again** | none | **Drop** (the TD's premise) |

#### Corrections found along the way (done in this story)

- `docs/ENGINEERING_RULES_TESTING.md` and `.copilot/context.md`: the container-reuse statements, the heap-ceiling paragraph now points here.
- `docs/TESTING_STRATEGY.md` already says "one shared ephemeral Postgres container per integration run" (lines 26 and 861), which is correct; it needed no change.

### Finding 1 — the levers, measured (written by Story 1) (2026-11-28)

**Protocol.** Shard 4/4 of the integration project (42 suites, 408 tests) as the unit, one worker, 4096 MB, its own Jest cache directory per variant (cleared for a cold run), ABAB over three rounds, the median of three reported, every run waiting for a host with no other Jest or push hook. A run only counts when it exits 0 with 0 failed tests; runs a memory kill spoiled were discarded and repeated (one baseline run lost its Postgres container, one unit run lost workers to `earlyoom`). The names hash of the 408 tests was identical in every run.

#### Lever 2, measurement only: what a warm Jest cache is worth

| Variant (medians of 3) | Cold: suite time / wall / peak heap | Warm: suite time / wall / peak heap | Warm against cold |
|---|---|---|---|
| Current ts-jest | 93.8 s / 109.4 s / 2,225 MB | 75.2 s / 88.6 s / 2,100 MB | suite -19.8%, wall -19.0% |
| Transpile-only (lever 1) | 85.1 s / 96.1 s / 1,503 MB | 71.3 s / 78.9 s / 1,481 MB | suite -16.2%, wall -17.9% |

A warm cache is worth about **16 to 20% of the time** on this shard and nothing for memory; the cold-cache cost is what every CI run pays today. **The later CI-cache story (not yet drafted) sizes the cache with this number**, and must count the restore time (and, with Story 2's shards, one restore per shard) against it. Raw cold runs, base: wall 123.7, 109.4, 107.8 s; suite 106.5, 93.5, 93.8 s; iso: wall 101.8, 96.1, 88.5 s; suite 85.1, 85.2, 78.4 s. Raw warm, base: wall 120.5, 88.6, 87.4 s (the first round is slower than the other two); iso: wall 91.2, 78.9, 75.4 s.

#### Lever 1: per-file compilation (`tsconfig.jest.json`, `isolatedModules`): adopted for the integration projects

| | Suite time | Wall | Peak heap |
|---|---|---|---|
| Cold, against the current compile | **-9.3%** (93.8 to 85.1 s) | **-12.2%** | **-32.4%** (2,225 to 1,503 MB) |
| Warm, the marginal gain on top of a warm cache | -5.2% | -10.9% | -29.5% |

It clears the bar on **memory** (10%), and the adoption rests on that: heap repeated within 1 to 4.5% across these runs. **The time gain is not distinguishable from noise at n=3**: runs of the same variant differ by more than the gain (base cold wall 123.7, 109.4, 107.8 s; base warm wall 120.5, 88.6, 87.4 s), so the time figures above are medians, not a finding. Raw peak heap (MB): cold base 2,225 / 2,258 / 2,224 and iso 1,487 / 1,503 / 1,515; warm base 2,089 / 2,105 / 2,100 and iso 1,474 / 1,481 / 1,541. The cause is that ts-jest's full compile keeps a TypeScript program, with its type checker, alive in the Jest process for the whole run. The **unit suite** (727 suites, 8,651 tests, cold, one pair, two workers) also went from 139 s to 105 s (-24%) with the same sorted test-name list (hash `b2417612de2060be`) and 0 failures, **but it is not adopted for the unit project: CI's first run failed `Backend Unit Tests` on the branch-coverage gate with every test passing.** A per-file compile emits a type-guard expression for each decorator-metadata reference (`typeof (_a = typeof X !== "undefined" && X) === "function" ? _a : Object`) and Istanbul counts each as branches that never take their `Object` side: the unit run went from **8,695 branches at 88.97% to 15,161 at 76.84%** (global threshold 80%), with statements, functions and lines unchanged. It would also lower SonarCloud's new-code coverage for every PR that touches a decorated class. Decided with the user: **the unit project and every coverage run keep the typed compile; only the integration projects (and the global setup) compile per file**, and the column guard is an integration spec, so it runs under the compile it protects. Integration specs feed no coverage report.

**Equivalence gate (decorator metadata).** A scratch spec dumped, under both compiles, the `design:*` metadata of every exported class (461 classes) and every TypeORM column (553): **no load errors and no difference except `String` becoming `Object` in 26 places, all inert**: 25 columns that declare an explicit `type: 'varchar'` (TypeORM uses the declared type) and 1 constructor parameter (`BillingProviderRegistry.appEnv`) that has an explicit `@Inject(BILLING_APP_ENV)` token (Nest uses the token). A type alias cannot be resolved without the type checker, which swc, the production build, does not have either. Decided with the user: the gate is "no difference that reaches runtime", and a permanent integration spec (`src/test/entity-column-types.integration.spec.ts`, which runs under the compile it protects) fails when a column would reflect as `Object` (mutation-checked: removing the explicit `type` of `AvailabilityAlertEntity.criteriaType` fails it, naming the column). `tsc --noEmit` still type-checks every spec and helper with `tsconfig.json`; `tsconfig.jest.json` only extends it with `isolatedModules`.

#### Lever 0: retiring `--experimental-vm-modules` from the main run: adopted

Measured on lever 1's configuration, warm cache, shard 4 without its real-storage spec (41 suites, 404 tests), flag against no flag:

| | Suite time | Wall | Peak heap |
|---|---|---|---|
| With the flag (medians of 3) | 65.5 s | 73.5 s | 1,493 MB |
| Without it | **42.9 s (-34.5%)** | **51.1 s (-30.5%)** | **1,009 MB (-32.4%)** |

Raw, with the flag: wall 73.5, 75.5, 73.0 s; suite 65.5, 67.6, 64.2 s; heap 1,493, 1,536, 1,435 MB. Without: wall 66.8, 51.1, 45.8 s (the first run after the flag runs is the slowest; it was effectively a cold transform, because Jest's transform cache key includes `supportsDynamicImport` (`callerSupport` in `@jest/transform`), which `jest-runtime` sets from whether the vm-modules flag is on, so the flag and no-flag variants never share transform-cache entries (ts-jest's own `supportsStaticESM` is false in both): the median leaves it out, which makes the -34.5% conservative, and a CI Jest cache needs a separate entry per flag state); suite 56.5, 42.9, 37.4 s; heap 1,081, 984, 1,009 MB. The flag costs a third of the time and a third of the heap for every suite it covers. Only **2 specs with 9 tests** need it (`gcs-signed-url.adapter.integration.spec.ts`, 8 tests, and `hotsite-admin.controller.gcs-promotion.integration.spec.ts`, 1 test). **The dependency bump is ruled out:** `@google-cloud/storage` 9.0.0 depends on `gaxios` 8.3.1, whose CommonJS build still does `await import('node-fetch')` (`build/cjs/src/gaxios.js:691`, checked in the published tarball). The cost of the split is the second invocation, about 13 s of containers and migrations plus the two specs' 4.4 s, against about 22 s saved on a 41-suite shard (about 90 s on all 167): clearly net positive. The two specs now form the `integration-gcs` Jest project (a spec whose file name contains `gcs`), run by `test:integration:gcs` with the flag; everything else runs by `test:integration:main` without it, and `pnpm test:integration` runs both and fails when either fails. **Removal trigger:** when `@google-cloud/storage`'s request path no longer does `import('node-fetch')` in its CommonJS build. Dropping the `teeny-request` override alone does that only while storage stays on `teeny-request` ^9 (which uses `node-fetch` 2) and re-opens the `uuid` advisory the override closes; a bump to storage 9 does not, because `gaxios` 8 still imports it; then drop the `integration-gcs` project, `integration-gcs-setup.ts`, the guard and the `gcs` naming rule, and run everything without the flag.

#### Lever 4, measurement only: what the helpers' module graphs cost

Time to load each helper's module graph in an isolated module registry, under the adopted configuration (first call, which includes the transform when the cache is cold, and a second call, which is the evaluation alone):

| Helper | Cold first / again | Warm first / again |
|---|---|---|
| `createTestDataSource` | 1,384 / 81 ms | 325 / 66 ms |
| billing app | 2,895 / 212 ms | 1,067 / 226 ms |
| booking app | 2,976 / 247 ms | 441 / 197 ms |
| customer app | 1,050 / 208 ms | 292 / 217 ms |
| loyalty app | 558 / 248 ms | 262 / 229 ms |
| notification app | 939 / 217 ms | 338 / 225 ms |
| platform app | 192 / 179 ms | 180 / 195 ms |
| suspended-experience app | 211 / 211 ms | 207 / 199 ms |

Once transformed, a helper's graph evaluates in about **0.1 to 0.25 s**; the 97 Nest-booting suites therefore pay about 20 s of the 316 s (6%), below the bar. Story 0 saw 1.6 s for the booking helper under the full compile, measured differently (an `import()` inside a suite), so the two are not directly comparable. **No helper is trimmed; the lever is dropped.**

#### Verification of the adopted configuration

One `pnpm --filter @ikaro/backend test:integration:report` (both projects, then the merged report), local host, quiet, a partly warm cache (a functional check, not a timing comparison; the PR's CI run is the comparison): exit 0, **169 suites and 2,349 tests, 0 failed**; suite list hash `c883533ccd51ebe1` (equal to the baseline); the sorted test-name list equals the baseline's, apart from **one title that embeds a per-run random slug** (`ikaro-owner-<8 hex>` in `internal-signup.controller.integration.spec.ts`): with that suffix normalized both lists hash to **`01cc901634c2df4d`**. Wall 343 s, suite time 315.9 s; `main` peak 3,281 MB at +17.7 MB per suite (Story 0: 6,287 MB at +30 MB per suite on CI), `gcs` 295 MB. This run predates the scope fix that moved the column guard into the integration project, which adds 1 suite and 2 tests: **170 suites, 2,351 tests, suite-list hash `3391535b1349134b`** (171, 2,362 and `800d0b214229b70c` once `main`'s M26-S19a spec is merged).

#### Adopt-or-drop

| Lever | Measured | Decision |
|---|---|---|
| 0. No `--experimental-vm-modules` in the main run (split of 2 specs) | suite -34.5%, wall -30.5%, heap -32.4% | **Adopted** |
| 1. Per-file compilation | heap -32.4% cold, -29.5% marginal; unit suite -24% but it inflates the branch totals | **Adopted for the integration projects only**, gate: no runtime-visible metadata difference |
| 2. Jest cache in CI | warm is 16 to 20% faster than cold | **Measured only**; a later story (not yet drafted) designs the cache |
| 4. Trimming the helpers' module graphs | about 6% of suite time, 0.1 to 0.25 s per helper | **Dropped**: below the bar, and it would change what suites boot |
| 3, 5, 6, 7 | Story 0's numbers | **Dropped** |

### Finding 4 — sharding (written by Story 2) (2026-12-31)

**Baseline** (CI, one job, run 52903114629): 242 suites (239 `integration`, 3 `integration-gcs`), 3,166 tests, suite time 770 s, peak heap 6,598 MB of 8,240 MB, job 857 s. Job durations over 27 runs: median 845 s, 579 to 937 s.

**Simulated four shards** (Jest orders by a SHA-1 of the relative path, over three runs' per-suite times): 60, 60, 60 and 59 suites; slowest shard 180 to 275 s of suite time; about 1.7 GB peak each. The sharded run's measured figures are on the story's PR.
