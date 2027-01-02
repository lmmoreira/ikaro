# TD84 — Faster CI and tiered test selection

## Status

- **Type**: Technical Debt / CI speed and main-branch verification
- **Priority**: High (a PR run took about 23 minutes before integration and Playwright went to four shards, and nothing tests `main` after a merge)
- **Context**: `.github/workflows/pr-tests.yml`, `.github/workflows/deploy-staging.yml`, branch protection, `apps/web` (Vitest, Playwright), `apps/backend` and `apps/bff` test specs, `packages/architecture-check`, `scripts/`
- **Created**: 2026-12-31
- **Discovered**: owner request while reviewing TD62's integration job time and heap budget
- **Decision status**: Ready for discovery in the dependency order below; each story still begins with `/story-discovery`.
- **Related**: `archive/td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (Story 2, integration sharding, shipped in PR #1020), `archive/td/TD82-SHARED-LOCK-FOR-HEAVY-LOCAL-RUNS.md`, TD59 (E2E trim and 2 shards)

## Problem

Measured over 27 successful PR runs (2026-12-29 to 31): median wall time 23m12s. Median job times: Playwright leg 1 14m58s, integration 14m05s, Web Unit 14m04s, Playwright leg 2 14m01s, Trivy web 5m, Backend Unit 4m19s, Sonar 2m55s. These were taken before TD62 Story 2 (integration shards, PR #1020) and the four Playwright shards (PR #1024) landed. The Trivy jobs start only after every test job has passed (`pr-tests.yml`, `trivy-scan` `needs: [detect-changes, test-suite-passed]`), so they add their time to the end.

`deploy-staging.yml` runs no tests (build, scan, push, migrate, deploy, health curls). Branch protection has `strict: false`, so two PRs can each pass and break together on `main`. `Web Unit Tests`, `BFF Unit Tests`, `BFF Component Tests`, `Playwright E2E` and `Test Suite Passed` are not required checks (`docs/GITHUB_WORKFLOWS_GUIDELINES.md:70`).

## Chosen approach (decided with the owner in session, 2026-12-31; story discovery has not run)

First make `main` verified and the pipeline faster without dropping a test. Only then label tests and, if the measured gain justifies it, run fewer of them on a PR (Story 4 discovery replaced that condition, owner decision 5). TD62's "the set of tests that run in CI must not shrink" binds TD62's own stories; Story 4 here is the one story that changes it for PRs, and the full run on `main` (Story 0) is what makes that acceptable.

```mermaid
graph TD
  S0[0: full suite on main] --> S4[4: selection on PRs]
  S0 --> S1
  S1[1: parallel pipeline] --> S4
  T[TD62 Story 2] --> S4
  S2[2: catalog and check] --> S3[3: local web unit selection]
  S2 --> S4
```

## Stories

### Story 0 — Run the full suite on `main` and gate the staging deploy on it 🔴 ✅ Done

- ⚠️ Live checks (e) and (g), stale-run behaviour during an in-flight deploy, are covered by unit tests but not yet observed live, 2027-01-01

**Agent:** devops
**Complexity:** M
**Docs to load:** `docs/GITHUB_WORKFLOWS_GUIDELINES.md`, `docs/CI_CD_PIPELINE.md`, `docs/CI_TRAPS.md` § CI workflow configuration traps
**Dependencies:** none
**Pattern:** plain composition: one reusable workflow (`workflow_call`) holding the test jobs, called by both pipelines

**Description:**
Move the six app test jobs (backend unit, backend integration with its four shards and aggregator, BFF unit, web unit, BFF component, Playwright with its four shards) into a reusable workflow that ends in a verdict job: on an app change every job must be `success`. `pr-tests.yml` calls it, and `Test Suite Passed` accepts a skipped call only when `detect-changes` succeeded and reported no app change. `deploy-staging.yml` calls it too, in parallel with build and scan; `check-current` and `migrate-and-deploy` need its success, so a red `main` does not reach staging. `deploy-staging.yml` triggers on every push to `main` (no native `paths:`), and one script reads every commit of the push and decides `test` and `deploy`; `deploy` implies `test`, and `workflow_dispatch` forces both. `push` and `migrate-and-deploy` run only on `refs/heads/main`. A run is stale when a commit between its own and `main`'s tip touches a deploy path; it is checked in `check-current` and again at the start of `migrate-and-deploy`, before any side effect. A deploy already running is never cancelled. There is no queue change and no automatic re-dispatch, and the per-service `cancel-in-progress` concurrency on `build-scan` and `push` is removed, so a late older run cannot kill a newer run's build.

**Backend use case steps:** none. **Backend HTTP surface:** none. **BFF endpoint spec:** none. **New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `.github/workflows/app-tests.yml` (new)
- `.github/app-paths.yml` (new: the test and deploy path lists, read by both pipelines)
- `scripts/ci-changed-paths.cjs`, `scripts/ci-changed-paths.spec.cjs` (new: push detection and staleness, one implementation)
- `.github/workflows/pr-tests.yml`, `.github/workflows/deploy-staging.yml` (modify)
- `.github/workflows/pr-quality.yml`, `package.json` (modify: run the script's spec)
- `docs/GITHUB_WORKFLOWS_GUIDELINES.md`, `docs/CI_CD_PIPELINE.md`, `docs/TESTING_STRATEGY.md`, `docs/RELEASE_LIFECYCLE_OPERATIONS.md`, `docs/CI_TRAPS.md` (modify)
- verify-only: `scripts/pr-round-status.sh` and its spec (check names), `scripts/integration-shard-union-check.cjs`

**Acceptance criteria — product:**
- [ ] A commit on `main` with a failing test is not deployed to staging.
- [ ] A PR with a failing Playwright or web unit test cannot be merged.

**Acceptance criteria — technical:**
- Unit (`scripts/ci-changed-paths.spec.cjs`):
  - [ ] app code gives test and deploy; a test-only input (`journeys/`) gives test only; an ordinary doc gives neither; `.nvmrc`, `package.json`, `pnpm-workspace.yaml` and `.npmrc` give deploy; deploy always implies test
  - [ ] one push holding a change and its revert still gives deploy, also across a merge commit (full history)
  - [ ] deleted and renamed files, nested paths and dotfiles are matched
  - [ ] unreadable or incomplete history: detection fails the run and the stale check says stale; a run whose commit is not an ancestor of the tip is stale
- Integration: none. Tenant isolation: n/a (CI only). E2E: none
- Workflow:
  - [ ] `actionlint` and `zizmor` clean
  - [ ] a failed, cancelled or unexpectedly skipped test job fails `Test Suite Passed` and skips `migrate-and-deploy`
  - [ ] a dispatch never skips a test job
  - [ ] a docs-only and an infra-only PR stay mergeable, with every required context reported, Checkov still running and Sonar still receiving the three coverage artifacts

**Test filter (in `.github/app-paths.yml`):** today's list plus `journeys/**`, `scripts/jest-cache-directory.cjs`, `scripts/ci-changed-paths.cjs`, `docs/TESTING_STRATEGY.md`, `.npmrc`, the path file, `app-tests.yml` and `deploy-staging.yml`. **Deploy list:** today's four entries plus `package.json`, `pnpm-workspace.yaml`, `.npmrc`, `.nvmrc` (the deploy job installs Node from it) and the path file.

**Resolved during story-discovery (2026-12-31):**
- **Pattern:** reusable workflow and plain `needs` gating; force: one test definition for PR and deploy.
- **Changed at PR review (2027-01-01, user):** a range holding a merge commit gives test and deploy, and makes an older run stale, whatever the merge touched.
- **Decisions:** 1. a run is stale only when a newer commit touched a deploy path; no auto-dispatch (user). 2. require `Test Suite Passed` and remove `Backend Unit Tests` and `Backend Integration Tests` (user). 3. no `queue: max` (user). 4. builds are no longer auto-cancelled; push detection reads the whole commit range; `.nvmrc` is a deploy input (reviewer-accepted).
- **Accepted risks:** an infra or foundation job in `staging-mutations` can replace a pending app deploy (true today; run the workflow by hand). A flaky test blocks staging (re-run failed jobs; no skip switch). A revert rollback now waits for the suite (move Cloud Run traffic for urgent cases). `[skip ci]` on a newer deploy-path commit leaves nothing deployed until a manual run. The push-to-staging window grows, so more runs go stale.
- **Design review:** `app-tests.yml`: a new test job is added there and to its verdict job. `ci-changed-paths.cjs`: a new path edits only `app-paths.yml`.
- **Out of scope / Non-goals:** web unit sharding and Trivy ordering (Story 1); the production workflow; the `staging-mutations` behaviour.
- **Independent review:** Codex, 2 rounds, final `CHANGES_REQUESTED`; its 2 Critical and 2 Important findings are applied above and were not re-reviewed. Round 1 preferred the latest-tip dispatch; the user chose path-aware staleness.
- **Not verified:** check names and result propagation from the reusable workflow; whether the app-deployer identity accepts a non-`main` ref.

**IAM / permissions:** no new permission and no GCP change. Test jobs keep `contents: read` and receive no staging credentials.
**Live-verification check:** before any protection edit, save the full current protection configuration and confirm the `Test Suite Passed` name and behaviour on the PR and on a second open PR. Then: (a) throwaway PRs with a failing Playwright test and, separately, a failing web unit test are not mergeable, with that test job shown red; (b) after merge, the test jobs finish before `migrate-and-deploy` starts; (c) a dispatch from a throwaway branch with a failing test shows the test jobs red and no migration, and one with passing tests reaches neither push nor migration; (d) a docs-only and an infra-only PR are mergeable; (e) a newer deploy-path commit leaves the older run without a mutation; (f) a dispatch on a docs-only tip runs every test job; (g) a docs-only commit (not a merge commit) pushed during a deploy run does not stop it. The protection edit is run by the owner or with an explicit yes.
**PR sequence:** 1 PR; the protection edit happens while it is open (order above).

### Story 1 — Shorten the PR pipeline without dropping a test 🔴 ✅ Done

**Agent:** devops
**Complexity:** M
**Docs to load:** `docs/GITHUB_WORKFLOWS_GUIDELINES.md`, `docs/CI_TRAPS.md`, `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure
**Dependencies:** Story 0 (the jobs it edits move there)
**Pattern:** matrix fan-out with an aggregator job, as `backend-integration` in `app-tests.yml`

**Description:**
Three changes, one branch, one PR. (1) `trivy-scan` needs only `detect-changes`, so scans run beside tests; its job and step `if:` expressions stop reading `needs.test-suite-passed.result`; `all-checks-passed` still needs both. (2) Web Unit Tests run as a four-shard Vitest matrix with blob reports; an aggregator job named `Web Unit Tests` checks completeness, merges the blobs, applies the coverage thresholds and uploads the same `web-coverage` `lcov.info` for Sonar. (3) The four Playwright legs (added in their own PR) are rebalanced with shard weights. Integration sharding is TD62 Story 2 and is not repeated here. Estimate from past timings, not measured: a PR run of about 13 minutes against a median of 23.2 (12 runs, 2026-12-31 to 2027-01-01), assuming no job waits for a runner.

**Backend use case steps:** none. **Backend HTTP surface:** none. **BFF endpoint spec:** none. **New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `.github/workflows/app-tests.yml` (modify: `web-unit-shard` matrix, `Web Unit Tests` aggregator, shard weights on the Playwright run step)
- `.github/workflows/pr-tests.yml` (modify: `trivy-scan` needs and `if:`)
- `scripts/web-shard-union-check.cjs`, `scripts/web-shard-union-check.spec.cjs` (new)
- `package.json`, `.github/workflows/pr-quality.yml` (modify: run the new spec)
- `.github/app-paths.yml` (modify: add `scripts/web-shard-*.cjs` to `app`)
- `docs/GITHUB_WORKFLOWS_GUIDELINES.md`, `docs/CI_TRAPS.md`, `docs/TESTING_STRATEGY.md` (modify), `docs/CI_CD_PIPELINE.md` (modify if it states what changed)
- verify-only: `scripts/pr-round-status.sh`, `.github/workflows/deploy-staging.yml` (reads the reusable workflow), `apps/web/vitest.config.ts` (thresholds are zeroed per shard on the command line)

**Acceptance criteria — product:**
- [ ] A PR run's median wall time drops, comparing several runs after the change with the 23.2-minute baseline.

**Acceptance criteria — technical:**
- Unit (`scripts/web-shard-union-check.spec.cjs`):
  - [ ] fails on a spec file missing from, repeated in or extra to the merged report
  - [ ] fails on a skipped, todo or failed test, and on a file with no tests
  - [ ] fails on a missing, extra, misnamed or unreadable blob or report
  - [ ] passes a complete run
- Integration: none. Tenant isolation: n/a (CI only). E2E: none new
- Implementation gate, before web sharding is kept:
  - [ ] on one commit, unsharded and sharded-then-merged full-suite runs hold the same tests (multiset by file and full name) and the same `lcov.info` (files, zero-coverage ones included, and line, branch and function hits); otherwise web coverage stays unsharded and the speed-up is re-measured
- Workflow (on the PR and throwaway pushes):
  - [ ] a failed, cancelled or missing web shard fails `Web Unit Tests`, `Test Verdict` and `Test Suite Passed`
  - [ ] lowered coverage fails `Web Unit Tests`; SonarCloud passes on the merged `lcov.info`
  - [ ] on an app PR all three Trivy legs run the build, scan, `.env` leak check and boot smoke test (none skipped); a deliberately bad image fails `All Checks Passed` (put the `.env` into the built image: `.dockerignore` keeps it out of the context)
  - [ ] docs-only and infra-only PRs report all three Trivy checks and stay mergeable; what GitHub reports when change detection fails is recorded, and the merge is blocked
  - [ ] the weighted Playwright listings (`CI=1`, `--list --shard=i/4`), taken together, equal the unsharded listing by test identity, and the tests each leg executed equal its listing; per-leg durations are recorded; all four legs are green
  - [ ] `actionlint` and `zizmor` clean

**Resolved during story-discovery (2027-01-01):**
- **Pattern:** matrix fan-out with an aggregator; force: one long job sets the wall time.
- **Decisions:** 1. Playwright rebalance is part of this story and PR (user). 2. shard weights `PWTEST_SHARD_WEIGHTS=59:152:97:104` on the "Run Playwright E2E" step, not 7 equal legs (user), which add 3 jobs. 3. `trivy-scan` uses `if: always() && needs.detect-changes.result == 'success'`, steps gate on the app output (reviewer-accepted). 4. completeness is checked on the report merged from the downloaded blobs: every file of `vitest list --filesOnly` exactly once, every test passed, blob count equal to the shard count; test identities are compared once, at the gate, because a full `vitest list` did not finish in 580 s locally (evidence; reviewer-accepted problem, fix not re-reviewed). 5. thresholds are zeroed per shard with `--coverage.thresholds.*=0`, no config edit (evidence).
- **Design review:** `web-shard-union-check.cjs` is a small sibling of `integration-shard-union-check.cjs`, not a generalisation (different report shape). A new shard count edits `app-tests.yml` only; a Playwright leg count change also needs the same number of weights.
- **Implementation notes:** blobs go to a non-hidden folder (`upload-artifact` skips hidden files); no `--` before `--shard`. A merge with one blob missing exits 0, hence the check. On a 56-file subset the merged coverage equalled the unsharded one.
- **Risks:** `PWTEST_SHARD_WEIGHTS` is not in the official Playwright docs (Playwright 1.66.1 code: `lib/runner/index.js`), so an upgrade can change or drop it; the weights drift as specs are added and are retuned by hand; a test that depended on sharing a leg's database with another file can fail after the move, and is fixed, not retried. The local command that reproduces a CI leg (`docs/TESTING_STRATEGY.md`) must set the same weights. About 18 jobs can run at once in `pr-tests.yml`, against 20 on a GitHub Free account (plan not checked), so jobs can queue.
- **Out of scope / Non-goals:** more Playwright legs, automatic weight tuning, integration sharding, `deploy-staging.yml`'s own build and scan.
- **Independent review:** Codex, 3 rounds, each `CHANGES_REQUESTED`; round 3 had 0 Critical, 2 Important and 1 Minor, applied here and not re-reviewed.
- **Not verified:** full-suite merge equality and real timings with four web shards; live effect of the weights (listing only: 59, 152, 97, 104 of 412 tests, union complete); the simulated 11.4 to 7.2 minutes on the slowest leg.

**IAM / permissions:** none.
**Live-verification check:** the PR's own run shows the counts, the merged coverage, the per-leg durations and the wall time, plus the throwaway runs above.
**PR sequence:** 1 PR.

## Findings

**Story 1, measured 2027-01-01 (PR #1031).** This replaces the Story 1 block's "Not verified" line and is the newer baseline for Story 4.

| | Before (12 runs) | After (2 runs of the PR) |
|---|---|---|
| Whole PR run | 23.2 min | 14.1 and 15.2 min |
| Web unit tests (with shards: first shard start to merge end) | 14.8 min | 6.6 min |
| Slowest Playwright leg | 13.4 min | 9.8 min |

- The 23.2 is the baseline recorded at discovery; the two per-job "before" figures are medians of 12 later runs, and the "after" ones of the 2 runs.
- Full-suite equality (run 53155428076): 995 files and 12622 tests, and 1272 `lcov.info` files, identical unsharded and merged. The weighted Playwright legs ran 59, 152, 97 and 104 tests, their listings.
- After the merge, a docs-only (#1037) and an infra-only (#1038) PR reported all three Trivy checks, passed, and were blocked only by the required review.
- Two runs are a small sample: take the median again from later PR runs before relying on it.

**Selection replay, measured 2027-01-02 (Story 3 discovery, `main` at `4f7b48bad`).** The last 150 non-merge commits touching `apps/` or `packages/` stand in for PRs. "Cleanup" means the selector ignoring files no test depends on.

| Suite (critical specs included) | Runs in full today | After cleanup | Average share of spec files run, after cleanup |
|---|---|---|---|
| Playwright E2E | 140 | 126 | 89% |
| Backend integration | 127 | 92 | 86% |
| BFF component | 122 | 85 | 74% |

- All three suites run in full on 122 commits today and 85 after cleanup. Critical specs: backend 133 of 242, BFF 13 of 36, E2E 20 of 86.
- Today's noise: a change to `.agents/`, `.copilot/`, `infra/`, `.prettierignore`, `packages/architecture-check/` and the like selects everything.
- What still selects everything after cleanup: mostly translations, shared types, shared app code, migrations, and deleted or non-TypeScript files.
- Limits: these count spec files, not minutes. The cleanup list also ignored `.github/`, which should keep selecting everything, so the real gain is smaller. Files deleted since a commit were judged as deleted.
- Story 3 `local:e2e --changed` (no critical set) would have answered "everything" for 140 of 150 commits, so it was dropped.
- Web unit, with Story 3's rules: full suite 77, nothing 41, related only 32 (median 4% of spec files). Full suite 27 min; the 30 disk-reading specs alone 2 min.

**Story 4 measurement, 2027-01-02 (Story 4 discovery).** Timings: 19 successful first-attempt `pr-tests.yml` runs with web shards (2027-01-01 14:50 to 2027-01-02, four branches). Changes: the last 150 squash-merged PR commits on `main` touching `apps/` or `packages/`. Each timed run is paired with each PR; the saving is the drop of the slowest test job, taken off the whole run (Trivy only gates the last job); the figure is the difference of the two medians.

| What a PR would run | Median PR run |
|---|---|
| Everything (today) | 14.1 min |
| Selection with today's rules (4 of 150 PRs can skip a Playwright spec, 7 with a selector cleanup) | 14.1 min |
| Ceiling: Playwright, integration and component free on every PR | 11.7 min |
| Story 4 (estimate) | 11.7 min |

- The Story 4 estimate selects, per PR, critical specs, changed specs and mapped areas, with every spec for a public-page or harness change. A Playwright job is 2.5 min of setup plus the selected specs' seconds (one run, 2027-01-02) over four legs, never more than measured; web unit, integration, component and unit jobs keep their measured times.
- Critical share of test time in that run: backend integration 232 of 356 s, Playwright 408 of 1270 s.
- Limits: a small sample; queueing is not modelled; files deleted since a PR count as deleted.

### Story 2 — Test catalog: label every integration and E2E spec ✅ Done

**Agent:** devops + backend-ts + web-ts
**Complexity:** L
**Docs to load:** `docs/TESTING_STRATEGY.md`, `docs/ENGINEERING_RULES_TESTING.md`, `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors
**Dependencies:** none
**Pattern:** declarative tags read by one selector (no per-runner mechanism)

**Description:**
Each backend `*.integration.spec.ts` (242), BFF `*.component.spec.ts` (36, the BFF's integration tier) and Playwright spec (86 files, 412 tests) starts with a header comment: `@tier critical` or `@tier standard`. Playwright specs also carry `@area <name>[, <name>]`; integration and component specs carry no area, because Jest already finds related ones by import tracing (`--findRelatedTests`) while a browser test's imports do not show which app code it exercises. Labels are per file, so Jest (which has no tags) and Playwright use the same mechanism. One checked-in area map lists, for each E2E area, the source paths it covers. An `architecture-check` detector fails on a spec with no header, an unknown area or tier, or an area-map path that no longer exists; the required `Architecture validation` check runs it. Critical means a failure would lose data or money, cross a tenant boundary, break sign-in, or stop a customer from booking. The detector also rejects a duplicated or empty header. It proves spelling and existence, not that a map is complete, so shared paths map to everything and an uncertain case selects everything; a changed spec is always selected, a deleted or renamed source path selects everything (import tracing walks only files that still exist), and an unreadable catalog is a hard error, never an empty selection. A selector script, `scripts/test-select.cjs`, takes a list of changed paths and prints the specs: E2E by area, integration and component by `--findRelatedTests`. A migration, a seed, `packages/**`, the lockfile or test or CI configuration selects everything, and so does, for E2E, a path that is neither covered by an area nor on the skip list below.

Selector precedence, first match wins: a changed integration, component or E2E spec is always selected; a path on the map's run-everything list (shared code and the triggers above) selects everything, even when an area also matches it; a path on the skip list selects nothing; a path covered by areas selects those areas; anything else selects everything. The skip list holds only `docs/`, `td/`, `plan/`, `journeys/`, `prototypes/`, `design-system/` and unit specs. A deleted or renamed source and a changed non-`.ts` file under the backend or BFF select everything. Two backend specs read source files from disk (`tenant-purge.end-to-end.integration.spec.ts`, `entity-column-types.integration.spec.ts`), so any backend source change selects them by name.

**Documentation (owner requirement, 2027-01-01):** agents must be able to see each group of tests, its tier and area, and exactly what runs when. A new, short, hand-written `TEST_CATALOG.md` in `docs/` holds: what `critical` and `standard` mean, with examples; each area, what it covers and when a change touches it; a table of which groups run in local self-verify, `/pre-pr`, PR CI and on `main`; and the commands that list specs by tier or area. It lists no spec files: the headers are the source and the command prints the current list. Each area's source paths stay in `scripts/test-areas.json`. `.copilot/context.md` gets a row in its loading table, and `docs/TESTING_STRATEGY.md` links to the catalog.

**Backend use case steps:** none. **Backend HTTP surface:** none. **BFF endpoint spec:** none. **New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- modify (header only): 242 `apps/backend/src/**/*.integration.spec.ts`, 36 `apps/bff/src/**/*.component.spec.ts`, 86 Playwright specs under `apps/web/e2e/` (5 of them helper specs in subfolders, labelled `standard`)
- create: `scripts/test-areas.json`, `scripts/test-select.cjs`, `scripts/test-select.d.cts`, `scripts/test-select.spec.cjs`
- create: `packages/architecture-check/src/detectors/test-catalog.ts` and `test-catalog.spec.ts`
- create: `TEST_CATALOG.md` in `docs/`, with the `When to load` and `Tags` header
- modify: `packages/architecture-check/src/cli.ts`, `src/index.ts`
- modify: `package.json` (list command and selector spec script), `.github/workflows/pr-quality.yml` (run the spec after `build:test-deps`)
- modify: `.github/app-paths.yml` (add the selector and area map to `app`, not to `deploy`)
- modify: `docs/TESTING_STRATEGY.md`, `docs/ENGINEERING_RULES_SHARED.md` (detector list), `.copilot/context.md` (loading table row)
- added at implementation (user): `.claude/commands/story-discovery.md` and `implement-story.md` with their `.agents` mirrors (classify new specs); also `docs/README.md` (reading order) and `agent-context-policy.json` (budget ratchet)
- verify-only: `scripts/ci-changed-paths.cjs`, `scripts/integration-projects-check.cjs`, `apps/backend/jest.config.ts`, `apps/bff/jest.config.ts`

**Acceptance criteria — product:**
- [ ] A contributor can list the critical specs and the E2E specs of one area with one command.
- [ ] A new spec without a label fails CI with a message saying how to label it.

- [ ] An agent can read, in `TEST_CATALOG.md`, what each tier and area means and which groups run at each point.

**Acceptance criteria — technical:**
- Unit (`scripts/test-select.spec.cjs`, through the real command line):
  - [ ] lists by tier and by area with exact membership
  - [ ] one area selects only its specs; several areas select the union
  - [ ] an unknown path selects all; a run-everything path selects all even when an area matches it
  - [ ] a skipped path selects nothing and does not hide a run-everything path beside it
  - [ ] migration, seed, `packages/**`, lockfile, CI or test configuration, a deleted source, a renamed source and a non-`.ts` backend or BFF file each select all
  - [ ] a changed spec is selected even under the skip list; `--include-critical` adds the critical set
  - [ ] a backend source change selects the two disk-reading specs
  - [ ] an unreadable or malformed map and a failed Jest run are errors, never an empty selection; zero related specs is a valid result
  - [ ] real `--findRelatedTests` output: both backend Jest projects (a GCS spec included), and BFF component specs without its unit specs
  - [ ] specs are found by folder and suffix at both depths (top-level and nested)
- Unit (`test-catalog.spec.ts`):
  - [ ] missing, duplicate or empty header, unknown tier, unknown area, E2E spec without an area, area on an integration or component spec, each at both depths
  - [ ] a map path matching no file, an area with no spec, an area in the map but not in `TEST_CATALOG.md` and the reverse
  - [ ] no spec found is a failure; a correct tree passes
- Integration: none. Tenant isolation: n/a (tooling only). E2E: none new
- [ ] The detector follows `docs/ENGINEERING_RULES_SHARED.md` on new detectors: decidable from source text, corpus first, limits documented
- [ ] No test behaviour changes: Playwright test names are identical before and after, and each spec's diff adds only header lines
- [ ] Every Playwright spec is edited, so the whole suite is run once with `pnpm local:e2e --all`
- [ ] `tsc --noEmit` clean, lint clean

**Live-verification check:** on the PR, a throwaway unlabelled spec fails `Architecture validation`.

**Resolved during story-discovery (2027-01-01):**
- **Pattern:** declarative header tags with one parser; force: Jest has no tags, and the selector and the CI check must not disagree.
- **Decisions:** 1. areas (user): `booking` (public booking and service pages), `customer-account` (my-account, profile prompt), `staff-agenda` (dashboard bookings, schedule, approvals), `catalog` (services, resources), `hotsite` (editor, templates, chatbot, localization, not-found), `leads`, `loyalty`, `billing` (with trial signup), `auth-team` (logins, tenant switch, team), `platform` (platform owner, tenant purge, settings); a spec may carry several. 2. the selector skips only the paths listed in the description (user). 3. headers are `// @tier …` and `// @area …` as the first lines (evidence: no spec has a leading comment). 4. the implementer assigns tiers; a file is `critical` if its main subject protects against data loss, money errors, cross-tenant access, broken sign-in or a blocked booking, not merely because one case in it does (changed at implementation, user: 181 of 242 backend specs hold a tenant-isolation case); the PR body lists every `critical` file (reviewer-accepted).
- **Design review:** `test-select.cjs` owns header and map parsing and the detector imports it, as `jest-cache-directory` does. A new area edits the map, the catalog doc and headers; a new test root edits the selector only. Specs are not found with `matchesAny` and a `**/` pattern, which misses top-level files.
- **Out of scope / Non-goals:** running fewer tests anywhere (Stories 3 and 4); labels on unit or web unit specs.
- **Changed after review (user, 2027-01-01):** public tenant pages (`apps/web/app/[slug]/**`) belong to no area, so any change there selects every E2E spec; areas narrow dashboard pages, features and contexts. The map is not proven complete, which Story 4 must allow for.
- **Risks:** the TD78-S16 story also adds a detector and edits `context.md`, so merge `main` before the PR; a `context.md` row must fit its section budget (trim in the same section, or ask) and needs the trap scenarios re-run.
- **Independent review:** Codex, 1 round, `BLOCKED_NEEDS_DECISION` (2 Critical, 4 Important, 1 Minor); all accepted, the two open choices decided by the user; the reworked text was not re-reviewed.
- **Not verified:** how many specs a one-context change reaches (matters for Story 4); TD78-S16's pending edits; the exact current test count.

**IAM / permissions:** none.
**PR sequence:** 1 PR.

### Story 3 — Run only related web unit tests locally ✅ Done

**Agent:** devops + web-ts
**Complexity:** S
**Docs to load:** `docs/TESTING_STRATEGY.md`, `docs/TEST_CATALOG.md`, `docs/LOCAL_RUN_LOCK.md`
**Dependencies:** none (Story 2's catalog doc is updated here)
**Pattern:** plain composition

**Description:**
`pnpm test:related` runs the web unit tests related to the current change, without coverage thresholds. Self-verify runs the whole web suite today (`implement-story.md` Step 2), which took 27 minutes on the 2-core development machine. CI keeps running the full web suite with coverage. The E2E half this story first had (`pnpm local:e2e --changed`) is dropped: see `## Findings`.

**Backend use case steps:** none. **Backend HTTP surface:** none. **BFF endpoint spec:** none. **New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- create: `scripts/web-related.cjs`, `scripts/web-related.spec.cjs`
- modify: `apps/web/package.json` (`test:related`), `package.json` (`test:related`, `web-related:test`)
- modify: `.github/workflows/pr-quality.yml` (run `pnpm web-related:test` next to `pnpm test-select:test`)
- modify: `.claude/commands/implement-story.md` and `.agents/skills/implement-story/SKILL.md` (self-verify runs the related web tests)
- modify: `docs/TESTING_STRATEGY.md`, `docs/TEST_CATALOG.md` ("What runs when" and commands), `docs/GITHUB_WORKFLOWS_GUIDELINES.md` (extra-checks list)
- verify-only: `.claude/commands/pre-pr.md` (runs no web unit suite), `scripts/local-e2e.sh`, `.github/app-paths.yml`

**Acceptance criteria — product:**
- [ ] One command runs the web unit tests related to the current change.
- [ ] The "what runs when" table in `TEST_CATALOG.md` matches the new command.

**Acceptance criteria — technical:**
- Unit (`scripts/web-related.spec.cjs`, through the real command line, temporary Git repository, fake `pnpm`/Vitest unless said):
  - [ ] a component change passes it and the always-run specs to `vitest related`
  - [ ] staged, unstaged and untracked files are included
  - [ ] commits since the merge base with `origin/main` are included; commits only on `origin/main` are not
  - [ ] a deleted or renamed non-spec file under `apps/web` (outside `e2e/`) runs the full suite
  - [ ] a deleted or renamed spec does not; a renamed or new spec is run
  - [ ] each full-suite trigger runs the full suite
  - [ ] a package `apps/web` depends on, directly or through another, runs the full suite; one it does not (`packages/architecture-check`, apart from its policy file: decision 5) does not
  - [ ] a missing or malformed package manifest is an error, never "nothing to run"
  - [ ] a change under `journeys/`, `prototypes/` or `design-system/` runs the always-run specs
  - [ ] a backend-only change and a clean tree run nothing and say so
  - [ ] the libraries are built before any test run, and a failed build exits non-zero
  - [ ] a missing `origin/main`, a shallow clone and a failing Vitest run exit non-zero
  - [ ] with the real Vitest on a small fixture, exactly the expected spec files execute (a changed spec, a changed import, an always-run spec)
- Integration: none. Tenant isolation: n/a (tooling only). E2E: none
- [ ] lint clean

**Live-verification check:** one real `pnpm test:related` on a one-component change runs the expected files.

**Resolved during story-discovery (2027-01-02):**
- **Pattern:** plain composition: one script over Git and `vitest related`. Bare `vitest --changed` is rejected: it traces only files that still exist, and misses `?raw` imports and specs that read files from disk.
- **Decisions:** 1. the E2E half is dropped (user). 2. The full-suite package trigger is `apps/web`'s workspace dependency closure, read from the manifests at run time, not all of `packages/**` (user). 3. The libraries are built before testing, because the web imports their `dist` (reviewer-accepted; `pnpm build:libs` took 21 s). 4. Specs that always run when anything runs: those that import `fs` or `child_process` or use `import.meta.glob`, plus every spec under `apps/web/design-system/`; no hand-kept path map (evidence: the disk-reading helpers found are all under `design-system/`). 5. Other full-suite triggers: root `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `.nvmrc`, and `apps/web`'s `package.json`, `tsconfig.json`, `vitest.config.ts`, `vitest.setup.ts`, and (added in review) `apps/web/eslint.config.js` and `packages/architecture-check/architecture-policy.json`, which web lint-rule specs load without a manifest dependency. 6. Tests run only when the change touches `apps/web/`, `journeys/`, `prototypes/`, `design-system/` or a trigger. 7. Changed means the diff from the merge base with `origin/main` plus staged, unstaged and untracked files, deletions and both sides of a rename. 8. The script is not added to `app-paths.yml`: the app test jobs do not run it.
- **Design review:** `web-related.cjs`, no port (a CLI over Git and Vitest); standalone, its triggers are exact paths and folder prefixes.
- **Out of scope / Non-goals:** any change to what CI runs for the apps or to coverage; E2E selection; integration and component selection; the heavy-run lock for web unit runs; labels on web unit specs.
- **Known limits:** a widely imported file still runs much of the suite (`ui/button.tsx`: 521 of 995 files, 21 min). A spec that reads disk only through a helper outside `design-system/` would be missed locally; CI runs everything. No tree-scanning guard or detector for it (reviewer suggested a detector; rejected as too much for a local shortcut).
- **Independent review:** Codex, 1 round, `BLOCKED_NEEDS_DECISION` (1 Critical, 5 Important, 1 Minor). Stale builds, the real-Vitest case and the rename rules accepted; the two choices decided by the user (Codex leaned to keeping the E2E command as specced).
- **Not verified:** how many specs a typical change selects beyond the replay below; whether the real-Vitest case runs in the `pr-quality` job; timings come from one run each.

### Story 4 — PRs run the critical and related tests; `main` runs everything ⚪

**Progress:** Part A (relabel and limit) merged 2027-01-02 in PR #1043: 41 of 242 backend integration specs (22% of their test time), 7 of 86 Playwright, 6 of 36 BFF component. Part B (PRs run critical and related specs) is in PR 2; the story stays open until it merges and its live checks are recorded. Beyond the file list: the `test-catalog` detector and its spec follow the map keys `noTestReads` and `e2eRunEverything`. The BFF component job is not sharded, so it has no union check. `deploy-staging.yml` gains one marker step, `Nothing to test`, in its detect job (it changes nothing that runs): the API does not show job outputs, and `main-health.cjs` needs the detect answer.

**Agent:** devops + backend-ts + web-ts
**Complexity:** L
**Docs to load:** `docs/TEST_CATALOG.md`, `docs/TESTING_STRATEGY.md`, `docs/GITHUB_WORKFLOWS_GUIDELINES.md`, `docs/CI_TRAPS.md` § CI workflow configuration traps
**Dependencies:** Stories 0–3 and TD62 Story 2 (all done)
**Pattern:** plain composition: one selector decides, each test job runs a file list; force: PR time must follow the core and the size of the change, not the size of the suite

**Description:**
Owner goal (2027-01-02): PR runs stay small as the application and its tests grow; `main` keeps running the whole suite before a staging deploy. This replaces the 3-minute adoption bar and the 30-PR collection (owner decision 5).

Part A, relabel (no CI behaviour change). `critical` narrows to the core guards: sign-in, customer booking, charging, tenant isolation, data deletion; per core flow, the one or two specs that guard it. Variants, edge cases, alternative repositories and per-participant purge specs covered by an end-to-end purge spec become `standard`. Target, as a ceiling: critical backend integration specs at most about 40% of that suite's test time (today 232 of 356 s, 65%, 133 of 242 specs; one CI run); Playwright (20 of 86, 32%) and BFF component (13 of 36) are re-read with the same rule. Tenant isolation stays guarded: for each bounded context at least one `critical` spec asserts cross-tenant denial. The PR body lists every spec that leaves `critical`, with the spec that still guards its flow, or says none does. The `test-catalog` detector gets a per-suite cap on the number of `critical` specs (`criticalLimit` in `scripts/test-areas.json`, set to the count after relabelling); raising it is a reviewed edit. The cap counts specs, not time: time is not decidable from source.

**The rule for a new spec** (written into `docs/TEST_CATALOG.md` § Tiers, the one source the commands point to). A new spec is `standard` unless all three hold:
1. Its main subject is one of the five guards: sign-in, customer booking, charging, tenant isolation, data deletion.
2. If it fails, a user is harmed: money or data is lost, another tenant's data is reachable, someone cannot sign in or a customer cannot book. A wrong screen, filter, message or setting is not this.
3. No `critical` spec already guards that harm on that flow. If one does, add the case to it, or mark the new spec `standard`.
When unsure, `standard`: `main` still runs it. A new `critical` spec names, in the story's test plan and the PR body, the harm it guards and why no existing `critical` spec covers it; that is also the reason given when the limit is raised. A change to a spec's tier is reviewed the same way. `/story-discovery` and `/implement-story` apply the rule when naming a new spec, and `/pr-review` and `/story-discovery-review` report a `critical` label that does not meet it.

Part B, selection on PRs. `app-tests.yml` takes an input `selection` (`full` default, `pr`); only `pr-tests.yml` passes `pr`, so `deploy-staging.yml` is unchanged and runs everything. Every test job checks out the same commit (`github.sha`), which the `select` job also uses. A `select` job reads the changed files from the commit the jobs actually test: on `pull_request` the checkout is the PR's merge commit, so the diff is `HEAD^1..HEAD` (fetch depth 2; renames as delete plus add): the PR's own changes against the base as tested. Commits that already reached a moved base are in the tested tree but do not add to the selection. It publishes one list file per suite. A missing or unreadable list, a `HEAD` without two parents or any selector error fails the run; an empty list is valid only when the file says so.
- Playwright: critical + changed specs + the areas mapped to changed paths. Shared code, unmapped, deleted and `packages/**` paths no longer select everything. Public tenant pages (`apps/web/app/[slug]/**`) still do (Story 2 owner decision; 1 PR of 150 changes outcome), and so does the test harness: `apps/web/playwright.config.ts`, `apps/web/e2e/global-setup.cjs`, `apps/web/e2e/helpers/**`, the seed, `docker/**`, `app-tests.yml`. Shard weights apply to `full` only.
- Backend integration (both Jest projects) and BFF component: critical + changed + import-related specs. Today's run-everything rules stay (migrations, seeds, `packages/**`, configuration, untraceable files), because tracing cannot follow them and this job is not the slowest. Selector cleanup so that files no test depends on (agent docs, `infra/`, `apps/*/http/`, tooling packages) select nothing, each entry checked for a test that reads it.
- Web unit, backend unit and BFF unit always run in full, with today's coverage gates (changed code and each app's global floor). Selecting web unit specs was considered and left out: a partial run cannot be shown to feed Sonar the same coverage on every future change.
- Union checks compare executed specs with the selected set on `pr` (no floor) and keep the disk listing and floor on `full`. Playwright has no union check today: add `scripts/e2e-shard-union-check.cjs`, which reads each leg's JSON report and fails on a selected spec file run in no leg or in two, an unselected spec, a test whose final outcome after retries is not passed or skipped (a pass on retry is a pass, and retries are not extra runs), or a missing or unreadable leg report. The JSON reporter is added beside the HTML one, so traces and reports stay. A leg with no selected spec is valid. Each job summary lists what was skipped and why.
- Red `main`: before asking to merge, `/pr-land` runs `scripts/main-health.cjs`: it walks `deploy-staging.yml` runs on `main` from the newest. A run is passed over only when its detect job succeeded and said there is nothing to test; the first other run decides: green if its test jobs all passed, red if detect or a test failed or was cancelled, pending if still running. An API error, incomplete job data or no deciding run across all pages is unknown. Only green lets the merge ask go ahead unflagged.

**Expected effect (estimate, not a target):** replaying the last 150 merged PRs over 19 timed runs, median PR wall time 14.1 → about 11.7 min. The median PR runs 35 of 86 Playwright specs (p25 33, p75 75). The web unit suite (about 7.5 min) then bounds most PRs; if it grows, it gets more shards. Backend integration narrows only on the PRs with no run-everything path (about 16 to 42 of 150, depending on the cleanup), so its relabel pays mainly as the suite grows.

**Accepted risks:** a change to shared web code, a package or a migration can pass its PR's Playwright run and fail on `main`, after merge; staging is not deployed until fixed. The area map is hand-kept and not proven complete.

**Backend use case steps:** none. **Backend HTTP surface:** none. **BFF endpoint spec:** none. **New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- PR1 modify: headers of the relabelled specs; `scripts/test-areas.json` (`criticalLimit`); `scripts/test-select.cjs`, `.d.cts`, `.spec.cjs` (read the limit); `packages/architecture-check/src/detectors/test-catalog.ts` and `.spec.ts`; `docs/TEST_CATALOG.md` (tier definition, the rule for a new spec, limit); `.claude/commands/story-discovery.md`, `implement-story.md`, `pr-review.md`, `story-discovery-review.md` and their `.agents` mirrors; `docs/AGENT_PATTERNS.md` (its spec-template labels, where they state a tier)
- PR2 modify: `scripts/test-select.cjs`, `.spec.cjs`, `scripts/test-areas.json` (PR rules); `scripts/integration-run.cjs`, `.spec.cjs` (accept a file list); `scripts/integration-shard-union-check.cjs`, `.spec.cjs`; `.github/workflows/app-tests.yml`, `pr-tests.yml`; `scripts/e2e-shard-union-check.cjs`, `scripts/main-health.cjs` and their specs (new); `package.json` and `.github/workflows/pr-quality.yml` (run the new specs); `.github/app-paths.yml` (`scripts/e2e-shard-*` in `app`; `main-health.cjs` runs only from `/pr-land`, so its spec in `pr-quality.yml` is its check)
- PR2 docs: `docs/TEST_CATALOG.md`, `docs/TESTING_STRATEGY.md`, `docs/CI_CD_PIPELINE.md`, `docs/GITHUB_WORKFLOWS_GUIDELINES.md`, `.claude/commands/pr-land.md`, `pre-pr.md`, `implement-story.md` and their `.agents` mirrors, `td/TD84-FASTER-CI-AND-TIERED-TEST-SELECTION.md` (record the new decision and that it replaces owner decision 5; decision 4 stays; the archived TD62 is not edited)
- verify-only: `.github/workflows/deploy-staging.yml`, `scripts/pr-round-status.sh` (check names unchanged)

**Acceptance criteria — product:**
- [ ] A PR runs the critical and related tests and says which it skipped.
- [ ] Every push to `main` that changes test inputs runs every test before a staging deploy, as today.
- [ ] A new `critical` spec beyond the limit fails CI until the limit is raised in the same diff.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `test-catalog.spec.ts`: over the limit fails per suite; at and under pass; a missing or malformed limit fails
  - [ ] `test-select.spec.cjs`: a shared web file and a `packages/**` file select critical plus mapped areas only for Playwright; each harness path selects all; a changed, deleted or renamed `apps/web/app/[slug]/**` path selects all; a changed spec is selected; a deleted source does not select all Playwright specs; integration and component keep today's run-everything cases; a cleanup path selects only critical; a failing Jest or unreadable map is an error
  - [ ] `test-select.spec.cjs`, revision: a rename and a deletion are read from `HEAD^1..HEAD`; a `HEAD` with one parent is an error
  - [ ] `e2e-shard-union-check.spec.cjs`: missing or invalid leg report, spec run twice or not at all, unselected spec and finally-failed test fail; fail-then-pass on retry passes once; an empty leg passes; `pr` and `full` modes
  - [ ] `main-health.spec.cjs`: failed, cancelled, pending, detect failed, API error, incomplete job data (a missing job, conclusion or detect output gives unknown), paginated, none found, and a newer nothing-to-test run after a red one (still red)
  - [ ] `integration-run.spec.cjs`: a file list runs only those files in both projects; an empty list for one shard or project passes
  - [ ] both union-check specs: a selected spec not run, an unselected spec run and a missing or unreadable list file each fail; an explicit empty list passes; `full` still enforces the disk listing and the floor
- Integration: none. Tenant isolation: n/a (tooling; the per-context critical isolation spec is listed in PR1's body). E2E: none new
- Relabel: [ ] the PR body has a table per bounded context naming the `critical` spec that asserts cross-tenant denial; a context without one gets no spec demoted until it has one
- Relabel: [ ] no per-participant purge spec is demoted unless the PR names the test in a `critical` spec that exercises that participant
- Relabel: [ ] `TEST_CATALOG.md` states the three-question rule with one `critical` and one `standard` example per guard, and each command named above points to it without restating it
- Relabel: [ ] before/after counts and test time per suite; [ ] critical backend integration time at or below about 40% (owner, 2027-01-02: a ceiling, not a number to fill; PR 1 landed at 22%)
- Workflow:
  - [ ] every sharded job proves executed equals selected on `pr`, and equals the catalog on `full`
  - [ ] a failed `select` job fails `Test Suite Passed`
  - [ ] every test job logs the same checked-out commit as `select`, also when a new head is pushed mid-run
  - [ ] `actionlint` and `zizmor` clean
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2027-01-02):**
- **Pattern:** plain composition: one selector, each test job runs a list; force: PR time must follow the core and the change.
- **Decisions:** 1. PRs run critical plus changed or related specs, `main` runs all, replacing the 3-minute bar and the 30-PR collection (user). 2. critical backend integration specs go to about 40% of test time, in this story (user). 3. a limit on the number of critical specs and a written rule for new ones (user). 4. web unit tests stay full on PRs (user, reviewer-accepted). 5. public tenant pages keep selecting every Playwright spec (evidence: Story 2 owner decision).
- **Design review:** `e2e-shard-union-check.cjs` and `main-health.cjs` are small CLIs beside the existing union checks, no port; a new test job adds its list in `app-tests.yml`, a new harness path edits the selector's map.
- **Out of scope / Non-goals:** selecting unit tests; more shards; changes to what `main` runs.
- **Independent review:** Codex, 3 rounds: round 1 on the rewrite and round 2 `BLOCKED_NEEDS_DECISION` (1 Critical, 6 Important, 1 Minor each), round 3 `CHANGES_REQUESTED` (0 Critical, 2 Important, 1 Minor). All are applied; the round 3 fixes were not re-reviewed.
- **Not verified:** the relabelled set and whether 40% is reached without losing a guard; real duration of a partial Playwright leg; queueing; the selector, union check and main-health behaviour on GitHub.

**IAM / permissions:** none.
**Live-verification check:** before PR2 merges, one temporary commit runs the workflow with `selection: full` and shows every spec run; after merge, the `main` run shows the same. On PR2 and throwaway PRs: a one-page dashboard change runs critical plus its areas (counts in the summary); a migration PR runs all integration specs; a public-page change runs every Playwright spec; a PR behind a moved base selects its own changes correctly.
**PR sequence:** 2 PRs. PR1: relabel and limit. PR2: selection (after PR1, so the first selected run uses the reviewed set).

---

## Evidence rows (readiness gate)

| Row | Result |
|---|---|
| Flows | PR (`pr-tests.yml`), merge to main and manual redeploy (`deploy-staging.yml:97-117`), production (`deploy-production.yml`, manual promote of staging images, no tests), local (`local-int.sh`, `local-e2e.sh`, `.githooks/pre-push` runs `ci:fast`) |
| Siblings | weekly jobs run no full suite (`weekly-jobs.yml:97-103`, unit coverage only); no tag or catalog exists in `apps/web/e2e` |
| Files | paths above read or listed from the repo; new files marked new |
| Claims | `/pre-pr` Step 4 already uses `--findRelatedTests` (`.claude/commands/pre-pr.md:181-200`); E2E specs talk to running apps, with two web imports in `apps/web/e2e/helpers/billing/feature-pages.ts:4-5`; no integration spec imports a migration (the suite gets them from `integration-global-setup.ts`; `seed.ts` and one unit spec also import some), so import tracing cannot select integration specs by migration |
| Existing data | n/a: no runtime data |
| Sequencing | 0, then 1; 2 then 3; 4 last, after TD62 Story 2. Stories 0, 1 and 4 share workflow files, 2 and 3 share `docs/TESTING_STRATEGY.md`: one at a time |
| Tests | each story names unit specs or a live check for its criteria |
| Docs | `docs/TESTING_STRATEGY.md:431`, `pre-pr.md:183`, `implement-story.md:66`, `pr-tests.yml:17-24`, `docs/GITHUB_WORKFLOWS_GUIDELINES.md:70,94` state today's behaviour |

## Owner decisions (2026-12-31)

1. The full suite runs on every `main` commit that changes app code, whether or not it deploys; docs-only commits are skipped.
2. BFF component specs are in the catalog.
3. `critical`/`standard` labels on every integration, component and Playwright spec; area labels on Playwright only.
4. Local runs take related tests only, without the critical set. Since 2027-01-02 the command covers web unit tests only; E2E `--changed` is dropped (Story 3).
5. Story 4 is adopted only if it cuts median PR wall time by at least 3 minutes; the residual risk of a hand-kept E2E area map, caught only by the full run on `main`, is accepted. Replaced 2027-01-02 (Story 4 discovery): PR time follows the critical set and the size of the change. No 3-minute bar and no 30-PR collection. The risk that a shared, package or migration change fails only on `main` is accepted.
6. A staging run is stale only when a newer commit touched a deploy path; newer commits outside those paths do not stop it, and nothing is re-dispatched (replaces the earlier latest-tip rule, decided in Story 0 discovery).

## Review record

Two independent Codex rounds in draft mode (2026-12-31), both `BLOCKED_NEEDS_DECISION`; confirmed findings are applied and the decisions are answered above. The text after round 2 was not reviewed again.
