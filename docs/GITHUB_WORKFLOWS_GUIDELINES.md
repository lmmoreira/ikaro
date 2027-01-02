# GitHub Workflows & Collaboration Guidelines - Ikaro

> **When to load:** branching, commits, pull requests, code review, the automated CI gates and the architecture-check detector list, or CI implementation conventions; the workflow topology is in `docs/CI_CD_PIPELINE.md`, repeated CI failures in `docs/CI_TRAPS.md`.
> **Tags:** infra

## Overview

Ikaro follows **Trunk-Based Development (TBD)** to ensure high velocity and professional code quality. This document defines the rules for branching, commits, and Pull Requests.

---

## 1. Branching Strategy

We use a single long-lived branch: `main`. (The repo's default branch is `main`; `master` is not used.)

### **Feature Branches**
- **Life Span:** Maximum 24-48 hours.
- **Naming Convention:** `feat/M0X-SYY-<short-description>` or `fix/<short-description>` (see CLAUDE.md §1). The only other branches are the script-generated `chore/relay-vm-up-<env>` / `chore/relay-vm-down-<env>` from `scripts/relay-vm-up.sh` / `relay-vm-down.sh`, which open a PR toggling the relay VM without applying it.
- **Scope:** One branch = One small, verifiable change (e.g., a single Use Case step).

### **Trunk-Based Development Rules**
1. **Pull Frequently:** Rebase a local, not-yet-pushed branch onto `main` before its first push. Once a branch is pushed or under review, bring `main` in with `git merge origin/main` — never rebase it (`.copilot/context.md` §9, `docs/CI_TRAPS.md`).
2. **Small Batches:** If a feature is large, use **Feature Flags** to merge partial code into `main` without breaking production.
3. **Delete Branches:** After merging, delete the feature branch immediately.

---

## 2. Commit Conventions

We follow **Conventional Commits** to ensure a readable and automated changelog.

**Format:** `<type>(<scope>): <description>`

### **Types:**
- `feat`: A new feature (e.g., `feat(booking): implement guest request UC-001`).
- `fix`: A bug fix.
- `docs`: Documentation only changes.
- `style`: Changes that do not affect the meaning of the code (white-space, formatting).
- `refactor`: A code change that neither fixes a bug nor adds a feature.
- `test`: Adding missing tests or correcting existing tests.
- `chore`: Changes to the build process or auxiliary tools.

---

## 3. Pull Request (PR) Standards

A PR is a request to merge code into `main`. It must meet the following criteria:

### **The PR Template**
Every PR must include:
- **Description:** What was changed and WHY.
- **Related Use Cases:** Link to the specific UC-xxx from `docs/USE_CASES.md`.
- **Verification:** Proof that the code works (e.g., screenshots of tests passing, logs).
- **Checklist:**
  - [ ] Lint & Type-check passed.
  - [ ] Unit tests added/updated.
  - [ ] Integration tests added/updated (for adapters).
  - [ ] Tenant isolation verified.

### **The "Zero Failure" Rule**
A PR cannot be merged if any check in the CI pipeline fails. This includes:
- **SonarCloud:** No new issues (the `sonar` job fails on any open or confirmed one) and a green quality gate.
- **Test Coverage:** Must stay above 80% for the changed modules.

Snyk (dependency SCA) is **not** part of this per-PR gate — see §5 below.

### **What GitHub itself enforces on `main`** (read from the API 2026-12-29)
- **Ruleset "Iki needs approval":** a pull request with one approving review (stale approvals dismissed on push), no force-push, no deletion. The repository-role bypass is `always`, so an admin can merge without the approval or push directly (how doc-only commits reach `main`). Do not treat the ruleset as proof that nothing unreviewed is on `main`. It also requires an extra approval for unattributed changes.
- **Ruleset "Copilot Auto Review":** also active on `main` (no deletion, Copilot code review).
- **Required status checks** (branch protection): `ESLint`, `Prettier`, `TypeScript`, `Architecture validation`, `Dependency graph validation`, `Terraform env-var contract`, `actionlint`, `zizmor`, `Test Suite Passed`, `Gitleaks Secret Scan`, `Trivy Image Scan (backend)`, `(bff)`, `(web)`, `Checkov IaC Scan`, `SonarCloud Analysis`, `Infra PR Checks Passed`. The test jobs (reported as `App tests / <job>`), `All Checks Passed`, `Pub/Sub topic/subscription catalog` and the two infra PR-shape gates are **not** in that list. They still must be green before a merge; do not read a mergeable PR as proof that they passed. Re-read the live list with `gh api repos/lmmoreira/ikaro/branches/main/protection/required_status_checks --jq '.checks[].context'`.

---

## 4. Code Review Guidelines

- **Focus on the Domain:** Does the code correctly implement the business logic defined in `DOMAIN_MODEL.md`?
- **Security First:** Is there any potential for tenant data leaks?
- **Architecture:** Does the code respect the Hexagonal layers (Domain → Application → Adapter)?
- **Aesthetics:** Is the code idiomatic, clean, and well-named?

---

## 5. Automated Gates (CI Pipeline)

Every pull request to `main` triggers (`pr-quality.yml`, `pr-tests.yml` — they run on `pull_request`, not on every push to a branch):
1. **Linting:** Prettier & ESLint check.
2. **Static Analysis:** `tsc` (TypeScript) verification.
3. **Tests:** Execution of the full Test Pyramid (Unit → Integration, plus the BFF component tests and the sharded Playwright E2E legs), with coverage above 80% on changed code (SonarCloud differential).
4. **Security:** Gitleaks scan for secrets, Trivy image scan, and Checkov IaC scan.
5. **Quality Gate:** SonarCloud analysis must be "GREEN".

(This list is a summary, not exhaustive. Additional gating jobs: `architecture-check`, `actionlint`/`zizmor`, the Terraform env-var contract and `pubsub-catalog` (regenerates `infra/terraform/pubsub-catalog.json` and fails on a diff). The dependency-graph scan (`dependency-cruise`, job "Dependency graph validation") **blocks** on any finding (cross-context imports, application layering, import cycles). **Report-only, never blocking:** the unused-dependency and dead-export scan (`knip`) and the package publish-shape check (`attw-check`) run with `continue-on-error`.)

**Aggregate jobs:** the aggregate jobs that summarise a PR's checks are `All Checks Passed` (`pr-tests.yml`: tests, Gitleaks, Trivy, Checkov, Sonar) and `Infra PR Checks Passed` (`infra-deploy.yml`), plus `Test Suite Passed` (`pr-tests.yml`, the required check for the whole app test suite, which the `sonar` job also needs), plus the individual `pr-quality.yml` jobs (ESLint, Prettier, TypeScript, Architecture validation); `pr-quality.yml` has no aggregator of its own.

**Infra PR-shape gates (both in `pr-quality.yml`):**
- `no-infra-app-mix` — a PR touching Terraform and application code fails unless it carries the `infra-app-mix-ok` label. The label must already be on the PR **when CI first starts**: the check does not re-run on the `labeled` event. Details: `infra/terraform/README.md`.
- `no-foundation-plus-other-infra-mix` — a PR may not change `foundation` together with any other Terraform root (hard fail, no label escape; the TD39 apply-order deadlock guard).

**One test suite, two callers (TD84):** the app test jobs live in `app-tests.yml`, a reusable workflow that `pr-tests.yml` and `deploy-staging.yml` both call. A caller sees one result for it, so its last job, `Test Verdict`, fails unless every job succeeded, and `Test Suite Passed` accepts a skipped suite only when `detect-changes` succeeded and found no app change. `Backend Integration Tests` is still the aggregator over the `Backend Integration Shard (i/4)` matrix, and `Web Unit Tests` is the aggregator over `Web Unit Shard (i/4)`: it merges the shards' blob reports, applies the coverage thresholds, and fails unless `scripts/web-shard-union-check.cjs` finds every spec exactly once with every test passed. `Trivy Image Scan` needs only change detection, so it runs beside the tests (TD84-S1). A new test job goes into `app-tests.yml` and into `Test Verdict`'s `needs` and results; it needs no branch protection change. **A PR does not run every test (TD84-S4):** `pr-tests.yml` passes `selection: pr`, the `Select Tests` job lists the specs and `Playwright Suite Check` and `Backend Integration Tests` compare what ran with the list; a new sharded job needs the same comparison. Every test job checks out `github.sha` (`docs/TEST_CATALOG.md` § On a PR). Which paths run the suite is `.github/app-paths.yml`. About 18 jobs of `pr-tests.yml` can run at once, against a limit of 20 concurrent jobs on a GitHub Free account (this account's plan was not checked) that other workflows share, so check the room before adding a shard or a job: past it, jobs queue.

**`architecture-check`** runs the detector suite's own tests (`pnpm --filter @ikaro/architecture-check test`) before the detectors themselves, and the same job also runs the integration-tooling checks (`pnpm integration-tooling:test`, `pnpm integration-projects:check`) and `pnpm pr-round-status:test`, `pnpm external-review:test`, `pnpm jest-cache-directory:test`, `pnpm heavy-lock:test`, `pnpm test-select:test`, `pnpm e2e-shard-union-check:test`, `pnpm main-health:test` and `pnpm web-related:test`; the detectors are listed below (run `pnpm architecture-check` locally; rule ids are what the failure message prints; their policy lives in `packages/architecture-check/architecture-policy.json`).

| Rule id | What it enforces |
|---|---|
| `skill-mirror` | every `.claude/commands/*.md` has a byte-identical copy at `.agents/skills/<name>/SKILL.md` (`bash scripts/codex-skill.sh` regenerates them) |
| `agent-context-file` | `.copilot/context.md` exists, its pointers resolve, no PR-number/ISO-date literals, each section within its budget (`agent-context-policy.json`), the `CLAUDE.md`/`AGENTS.md`/`gemini.md` symlinks agree |
| `doc-link-integrity` | every cited `docs/`, `plan/`, `td/`, `journeys/`, `infra/` or `design-system/` path exists, and a `` `path.md` § heading `` citation matches a heading, bold lead-in or table row in its target. Scans canonical docs, `.claude/commands/`, `.copilot/`, `docs/…` citations in non-spec code comments and non-frozen `plan/`/`td/` files; skips `docs/discovery/`, `archive/`, `> Frozen: <date>` files, fenced code blocks and lines marked `<!-- doc-link:example -->`; exceptions live under `docLinkIntegrity` in `architecture-policy.json` |
| `doc-orientation` | every top-level `docs/*.md` opens, within its first 15 lines, with a `> **When to load:**` line (at least 20 characters) and a `> **Tags:**` line whose tags are all in the vocabulary (`docOrientation.tags` in `architecture-policy.json`, each tag with a description and code globs); every vocabulary tag is used by some doc and every tag with globs matches a tracked file. A doc is deep-checked by `/docs-audit` when one of its tags has globs, light-checked otherwise. The shared `doc-tags` module also backs the `docs-for` helper: `pnpm --filter @ikaro/architecture-check docs-for --tag <name…>` lists a tag's docs, `--file <path…>` or `--range <a>..<b>` lists the docs for changed files and the files no tag covers, `--json` for scripts |
| `doc-detector-citations`, `doc-size-annotations` | a detector id named in a doc (`` `id` detector ``) is a rule the run really prints; a `N KB` figure beside a `docs/…md` path in `.copilot/context.md` is within about 8% (at least 2 KB) of the file's size. The citation check reads `docs/` (not `docs/discovery/`), `.claude/commands/` and `.copilot/context.md`, skips fenced blocks, and sees only an id written next to the word "detector"; the size check reads `.copilot/context.md` only |
| `english-names` | paths and route segments, i18n key names, test ids and declared names are English, as are the paths under `journeys/` and `prototypes/` (closed word list; exceptions by exact path and name in `architecture-policy.json`) |
| `jest-cache-directory` | every `jest.config.*` sets `cacheDirectory` through `scripts/jest-cache-directory.cjs`, so the cache stays off the RAM-backed `/tmp` |
| `test-catalog` | every backend integration, BFF component and Playwright spec starts with `// @tier` (Playwright also `// @area`), `scripts/test-areas.json` paths match a file, and its areas are the ones in `docs/TEST_CATALOG.md` |
| `transactional-io`, `transactional-save` | no cross-service network I/O inside `txManager.run()`; every repository `save()` is textually inside the callback |
| `unsafe-use-existing`, `reverse-di-alias`, `global-module-export-pairing` | DI: no `useExisting` alias of a class that is also its own provider; a `@Global()` module exports every token it provides |
| `error-mapper-coverage`, `error-prototype-chain`, `vo-create-no-bare-error`, `shared-vo-error-mapper-coverage` | every domain error maps to a typed HTTP error; VOs throw typed errors, not `Error` |
| `aggregate-primitive-vo`, `vo-construction-validation` | aggregate properties use the shared value objects; VO normalization is reachable from `create()` |
| `use-case-result-naming`, `use-case-input-naming` | `execute()` types are named `{ClassName}Result` / `{ClassName}Input` |
| `bff-controller-inline-type`, `ikaro-types-drift`, `closed-enum-registry` | BFF response types live in `.types.ts`; the web transport interfaces agree with `@ikaro/types`; mirrored closed enums have identical members |
| `test-builder-coverage`, `entity-builder-pk-uuidv7-default`, `test-harness-registration`, `no-jest-fn-for-repository-or-port` | every entity has a builder defaulting to `uuidv7()`; integration helpers are registered; ports are faked with `InMemory*`, never `jest.fn()` |
| `domain-event-audit-coverage` | every domain event has an `audit-log` subscription |
| `tenant-access-route-metadata`, `event-handler-suspension-declaration` | every backend route declares its tenant-access policy (UC-125); every `subscribe()` call carries a literal `{ skipWhenSuspended }` |
| `lock-catalog-coverage`, `occupancy-release-choke-point` | every lock in the code is in `docs/LOCK_CATALOG.md`; occupancy is released only through the shared choke-point helper |
| `catalog-coverage` | every `shared/components/ui` and `hotsite` component has a catalog entry or a baseline row, and a covered component changes together with its entry (diffed against `git merge-base HEAD origin/main`, so the job checks out full history) |
| `journey-integrity` | journey manifests are valid and their generated files current; prototype pages are listed (or baselined); relative links resolve; new prototype paths are English; new prototype files hold no hand-written colour or pasted shell (diffed against `git merge-base HEAD origin/main`) |

**Weekly billing provider contract job** (`weekly-billing-contract.yml`, M26-S37) — a scheduled workflow, not a PR gate; description and policy: `docs/CI_CD_PIPELINE.md` § Weekly billing provider contract job; strategy: `docs/TESTING_STRATEGY.md` § Testing the billing provider — fake, sandbox, contract suite and clock.

**Snyk SCA is not part of the per-PR gate** — it runs only as a weekly scheduled scan (`weekly-jobs.yml`, every Monday, `--all-projects`), not as a required PR check. Removed from `pr-tests.yml` and from `main`'s required status checks 2026-09-14 after the org's 200-test/month quota was repeatedly exhausted by `/pr-land`'s iterative bot-review rounds (each dependency-file-touching push re-ran a full-workspace scan). Trivy Image Scan still runs per-PR and substantially overlaps Snyk's coverage for any CVE that ends up in a built image.

---

## 6. Release Management

- **Continuous Deployment:** Merges to `main` that touch a `deploy` path of `.github/app-paths.yml` are automatically deployed to **Staging** once the whole test suite passes on `main`; other merges (docs, `plan/`, `infra/`-only) do not deploy, unless the push holds a merge commit, which always deploys. `deploy-staging.yml` also has a manual `workflow_dispatch` that tests and redeploys `main`'s current tip with no code change.
- **Production Promotion:** Staging deploys as above. **Production** is promoted manually through `deploy-production.yml` (`workflow_dispatch`); its `migrate-and-deploy` job needs the `production` environment's required-reviewer approval, and the smoke test runs after the deploy.

---

## 7. CI Implementation Conventions

**Traps to check before writing pipeline config:**
- A gate that proves a prerequisite was done (a manual apply, another workflow) checks live state, never a path diff (`dorny/paths-filter`, `on.push.paths`): a rerun reuses the same diff and a later push has none (`docs/CI_TRAPS.md`, the path-diff gate row).
- `sonar.exclusions` does not stop a file being analysed as a test: `sonar.test.inclusions` is a separate path (`docs/CI_TRAPS.md` § SonarCloud's `sonar.tests`/`sonar.test.inclusions`).
- A security dependency override is temporary: drop it once the fixed upstream release is adopted (`docs/CI_TRAPS.md` § Snyk SCA failures).

### Action version pinning (supply-chain security)

All GitHub Actions — including GitHub-owned ones (`actions/checkout`, `actions/setup-node`, `actions/upload-artifact`, `actions/download-artifact`) — must be pinned to an **immutable full commit SHA**, never a floating tag (`@v4`, `@main`). Established for third-party actions in AUD-009; extended to all actions in AUD-024.

```yaml
# ❌ Wrong — tag is mutable
- uses: actions/checkout@v4

# ✅ Correct — immutable SHA with tag comment for readability
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
```

**The workflow files are the source of truth for which SHA each action is pinned to** (`grep -rhn 'uses:' .github/workflows`). This doc used to carry a table of the current SHAs; it drifted from the workflows three times (Dependabot bumps the pins without touching the doc), so it was removed rather than corrected a fourth time. Pin format and the Dependabot flow stay as described above; `snyk/actions/node` is now used only in `weekly-jobs.yml`.

To look up the SHA for any action: `gh api repos/<owner>/<repo>/git/ref/tags/<tag> --jq '.object.sha'`

---

### Docker base-image digest pinning (Dependabot)

`FROM` lines in `apps/{backend,bff,web}/Dockerfile` are pinned by digest only (`image@sha256:...`, no tag) — this repo's SonarCloud rule `docker:S8431` fails the build on the tag+digest form, even though both forms are cryptographically equivalent for pinning; digest-only is the decided convention here.

Digest-only pins give Dependabot no tag to anchor updates to, so a proposed bump can silently resolve to a same-repository-but-different-variant digest — a different OS/package set entirely, with no corresponding code change. Before merging any Dependabot Docker PR, confirm the proposed digest still matches the intended image variant: `docker manifest inspect <image>@sha256:<digest>` or the Docker Hub tags API, comparing image size/OS family against the current digest.

**PR #309 precedent (2026-08-03):** Dependabot's proposed bump for `apps/{backend,bff,web}/Dockerfile` silently jumped from `node:22.23.1-alpine` (~55MB) to the full Debian `node:22` image (~390MB), introducing 40 new HIGH-severity `linux-libc-dev` CVEs.

---

### Node / pnpm version — single source of truth

| Where | What it pins |
|-------|-------------|
| `.nvmrc` | Node version (`22`) — read by nvm, asdf, Volta locally |
| `package.json` `"packageManager"` field | pnpm version (`pnpm@11.1.1`) — enforced by Corepack locally |
| `pnpm/action-setup` `version:` | pnpm version in CI (must match `packageManager`) |

All CI workflows use `node-version-file: '.nvmrc'` — never `node-version: '22'`. A Node version bump touches `.nvmrc` only; the workflows pick it up automatically.

---

### Docker image builds — Buildx + GHA layer cache

All `docker build` calls in CI use Docker Buildx with GitHub Actions cache to avoid rebuilding from scratch on every run:

```yaml
- name: Expose GitHub Actions runtime for GHA cache backend
  uses: crazy-max/ghaction-github-runtime@878d8b7a6623bf7103d29f99dc61bf060c1253a5 # v4.1.0

- name: Set up Docker Buildx
  run: docker buildx create --use --driver docker-container

- name: Build image
  run: |
    docker buildx build \
      --cache-from type=gha,scope=<service-name> \
      --cache-to type=gha,scope=<service-name>,mode=max \
      --load \
      -f apps/<service>/Dockerfile \
      -t ikaro-<service>:tag \
      .
```

The `ghaction-github-runtime` step is **required** whenever `docker buildx build` runs directly in a `run:` step rather than through `docker/build-push-action` (corrected 2026-07-22, M17-S25 review — this table previously omitted it in both `pr-tests.yml`'s Trivy scan and the first draft of `deploy-staging.yml`): `ACTIONS_RUNTIME_TOKEN` and the cache endpoint URL exist on the runner, but per Docker's own docs are **not** exposed to plain `run:` steps by default. Without this step, `--cache-from`/`--cache-to type=gha` fails silently — no error, just a full rebuild every time, silently defeating the whole point of caching.

The `scope` parameter is **mandatory** in matrix jobs. Without it, the three Trivy matrix runners (backend/bff/web) compete for the same cache key and evict each other every run.

`--load` exports the built image back to the local Docker daemon so subsequent steps (Trivy scan, env-leak check, boot smoke test) can use it.

---

### SonarCloud coverage — generate once, reuse via artifacts

Coverage must be generated **once** per PR, not re-run by the Sonar job:

1. Test jobs (`backend-unit`, `bff-unit`, `web-unit`) run `test:cov` and upload `lcov.info` via `actions/upload-artifact`. For web, `web-unit-shard` runs `test:cov` with blob reports and zeroed thresholds, and `web-unit` merges them into the one `lcov.info`
2. The `sonar` job declares `needs: [detect-changes, test-suite-passed, tests]`, runs only when `needs.detect-changes.outputs.app == 'true'` (and `test-suite-passed` succeeded), and downloads those artifacts via `actions/download-artifact`
3. The `sonar` job only runs `test:cov` for packages not covered by those sibling jobs (`@ikaro/observability`, `@ikaro/env-validation`, `@ikaro/validation`, `@ikaro/hotsite-templates`)

Never add a Sonar job that re-runs all `test:cov` suites from scratch — see `docs/CI_TRAPS.md § CI workflow configuration traps`.

The quality gate is enforced by `sonar.qualitygate.wait=true` in `sonar-project.properties` — the scanner waits for the gate result and exits non-zero on ERROR, failing the CI job. The `sonarcloud` job in `weekly-jobs.yml` **must** override this with `-Dsonar.qualitygate.wait=false` because branch-mode scans return `NONE` (not ERROR/OK), which `wait=true` incorrectly treats as a failure.

---

### Trivy vulnerability scanning — two-tier strategy

| Scan | File | Trigger | `ignore-unfixed` | `exit-code` | Purpose |
|------|------|---------|-----------------|-------------|---------|
| PR gate | `trivy-scan` job in `pr-tests.yml` | Every PR | `true` | `1` | Block merge on fixable CVEs only |
| Weekly report | `trivy-unfixed` job in `weekly-jobs.yml` | Monday 08:00 UTC | `false` | `0` | Surface unfixed CVEs in GitHub Security tab (SARIF) |

**Temporary `.trivyignore` (TD77):** the repo root holds one expiring entry (CVE-2026-124747, BusyBox in the base image, `exp:2027-01-18`), passed as `trivyignores` to the Trivy step in `pr-tests.yml` and in `deploy-staging.yml`. TD77 removes the file and both inputs together with the digest bump; adding an entry is an owner decision (`docs/CI_TRAPS.md` § A `Trivy Image Scan` that fails on every PR at once is usually a newly published CVE in a transitive package).

Never remove `ignore-unfixed: true` from the PR scan — authors cannot patch CVEs with no upstream fix, so any unfixed CVE would permanently block all PRs.

The weekly scan uploads findings via `github/codeql-action/upload-sarif` to the **GitHub Security tab**, not as a blocking check. The `security-events: write` permission required for this upload must be scoped to the **job level**, not the workflow level (least privilege).

---

### Manual/throwaway workflow triggers — `workflow_dispatch` only works from the default branch

`workflow_dispatch` can only be dispatched (via UI, API, or `gh workflow run`) once the workflow file exists on the repository's **default branch** (`main`). A workflow file that only exists on a feature branch cannot be manually triggered yet, even though GitHub still runs it via other event triggers on that branch.

For a throwaway/smoke-test workflow that needs to run and be verified **before** merging (e.g. testing new GitHub Environments, secrets, or WIF bindings on a feature branch), trigger on `push` scoped to that exact branch instead:

```yaml
on:
  push:
    branches: [feat/my-throwaway-test-branch]
  workflow_dispatch: # free re-runs later, if the branch ever merges
```

Established in M17-S08's WIF smoke-test workflow (`pull_request` + `push: branches: ['**']`) and confirmed again in M17-S23 (`push: branches: [<branch>]`) — both needed to verify GitHub-side configuration from a branch before it was safe or appropriate to merge to `main`.

### Repository Secrets vs. Variables — GCP/WIF identifiers default to Secrets

For GCP identifiers used in CI (WIF provider resource paths, service-account emails, project IDs/numbers, region/registry host strings), the project's convention is:

- **Secrets:** WIF provider resource names (`WIF_PROVIDER_*`) and CI service-account emails (`TF_DEPLOYER_SA_*`, `APP_DEPLOYER_SA_*`, `TF_PLANNER_SA_*`, `TF_FOUNDATION_SA_*`), plus every credential and personal value: `SONAR_TOKEN`, `SNYK_TOKEN`, `ASAAS_API_KEY_SANDBOX` (used by `weekly-billing-contract.yml`), `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `BREVO_SMTP_LOGIN`, `IAM_ADMIN_USER`, `NOTIFICATION_EMAIL`, and any email address or other personal identifier a workflow needs. **Rule: a secret or sensitive value is never a Variable and is never committed.** A Variable's value prints unmasked in workflow logs, and this repository's logs are public. None of these are bearer credentials by themselves — WIF trust is scoped to `repository == lmmoreira/ikaro` plus branch/environment claims regardless of who can read the value — but Secrets auto-redact in every log line, which is free hygiene against a future workflow accidentally echoing one during debugging. Matches Google's own `google-github-actions/auth@v2` reference examples, and this repo's own M17-S08 smoke test (which used temporary repo secrets for the same values, citing public-repo log redaction).
- **Variables:** everything else non-identity-shaped — project IDs (`GCP_PROJECT_*`), region (`GCP_REGION`), registry host (`GAR_HOST`). These are already committed in plaintext elsewhere in this repo (`terraform.tfvars`, `plan/M17-CLOUD-DEPLOY.md`), so there's no hygiene benefit to hiding them, and being readable in logs helps debugging.
- **Identity-shaped values are Secrets (TD54-S2):** `IAM_ADMIN_USER` and `NOTIFICATION_EMAIL` (email addresses) and `CLOUDFLARE_ACCOUNT_ID` (an account identifier) are repo-level Secrets, injected only as `TF_VAR_*` step env in `infra-deploy.yml` and `foundation-deploy.yml`. No step masks them by hand (`::add-mask::` is a workaround for a value that should have been a Secret), and no step echoes them. Secret masking covers workflow logs only; a plan job also writes the full `terraform show` output to `$GITHUB_STEP_SUMMARY`, so the three matching Terraform inputs are declared `sensitive = true` (TD54-S5): Terraform prints `(sensitive value)` for every attribute derived from them. `sensitive` cannot mask a provider-computed `id` that embeds the value (`google_sql_user`'s id is `<email>//<instance>`), so when a plan changes a resource listed in the plan step's `identity_id_resources`, `plan-staging` and `plan-prod` publish addresses and actions only plus a `::warning::` (the job still passes, and the check is keyed on the resource, not the secret's value, so a rotation is covered). A new resource whose id embeds one of these values needs an entry in that list, not `sensitive` alone (`infra/terraform/README.md` § Public-repository security).
- **Scope: repo-level, not environment-scoped**, for any value a PR-triggered `terraform plan`/`tf-planner` job needs — that job intentionally declares no `environment:` (so plans can run on every PR without an approval gate), and an environment-scoped secret/variable is invisible to a job that doesn't declare that environment. Established in M17-S23 — **and still violated once anyway, in M17-S24 (2026-07-21):** `IAM_ADMIN_USER`/`BREVO_SMTP_LOGIN` were both created as environment-scoped values despite this rule already being written down here, and resolved empty in every `plan-*`/`drift-*` job until caught and moved to repo-level. Knowing the rule exists isn't the same as checking a new addition against it — grep this section against every new Variable/Secret before creating it, don't rely on memory.
