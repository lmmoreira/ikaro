# CI/CD Pipeline

> **When to load:** understanding which GitHub workflows run on a pull request, on push, on a staging deploy, a production promotion or a schedule, and how they fit together; the YAML under `.github/workflows/` is authoritative, branching and PR rules are in `docs/GITHUB_WORKFLOWS_GUIDELINES.md`.
> **Tags:** infra

This document describes the workflow topology that exists in the repository. Workflow YAML under `.github/workflows/` is authoritative for triggers, permissions, and job implementation; this guide explains how those workflows fit together.

## Pull-request validation

Two workflows provide the main PR gates:

- `.github/workflows/pr-quality.yml` ("PR — Quality Gates") — formatting, linting, type-check, `architecture-check`, `dependency-cruise`, `knip`, `attw-check`, `actionlint`, `zizmor`, the `pubsub-catalog` and `env-contract` checks, the infra PR-shape guards (`no-infra-app-mix`, `no-foundation-plus-other-infra-mix`), and other static quality gates. See `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § 5.
- `.github/workflows/pr-tests.yml` ("PR — Quality And Security") — the applicable unit, component, integration, and E2E suites (the reusable `app-tests.yml`, which staging deployment calls too; a PR runs the `critical` and related integration, component and E2E specs, `docs/TEST_CATALOG.md` § What runs when), plus SonarCloud, dependency review, Gitleaks, Trivy, Checkov, and the `all-checks-passed` aggregate.
  The `all-checks-passed` aggregate's `needs` are `test-suite-passed`, `gitleaks`, `trivy-scan`, `checkov` and `sonar` — **not** `dependency-review`, which reports as its own "Dependency Review" check (it runs only after `test-suite-passed` succeeds on an app change, and fails on `high` severity).

Additional path-scoped validation:

- `.github/workflows/build-otel-collector.yml` builds, validates, and scans the custom collector image when its Docker/configuration surface changes. Its `workflow_dispatch` runs only the build-and-scan job; the image push runs on a `push` to `main` only.
- `.github/workflows/infra-deploy.yml` and `.github/workflows/foundation-deploy.yml` own Terraform planning/deployment concerns for their separate roots.

The exact job list can evolve; do not duplicate it in milestone plans. Read the workflow being changed and follow `docs/GITHUB_WORKFLOWS_GUIDELINES.md`.

## Local pre-push validation

`git push` runs the repository's `ci:fast` hook. Do not bypass it with `--no-verify`. The hook's heavy command runs under a lock slot shared by every worktree and clone of the developer (`scripts/heavy-lock.sh`, TD72 and TD82), so a second push waits for the first instead of running beside it. `pnpm ci:fast` takes the same lock when run by hand, as does `pnpm local:int`, the only local way to run integration and component specs; `IKARO_LOCK_SLOTS` (default 1) sets how many run together and `pnpm lock:status` shows the holders; what to do about a wait: `docs/LOCAL_RUN_LOCK.md`. A push that changes only docs or tooling files (`*.md`, `td/`, `plan/`, `scripts/`, `infra/terraform/`, `.agents/`, `.claude/`, `.copilot/`, `.github/`, `.githooks/`, `journeys/`, `docs/`, `archive/`) skips the rest of `ci:fast` but still runs `architecture-check`, which guards dead doc pointers, doc headers and the `.copilot/context.md` size budget. For the project-specific PR preparation and review sequence, use the procedures in `.copilot/context.md` §9 and `scripts/pre-pr.sh`. CI runs the full integration and component suites on `main`, and the `critical` and related specs on a PR.

## Staging deployment

`.github/workflows/deploy-staging.yml` is the application staging pipeline. Its implemented sequence is:

1. run the whole test suite (`app-tests.yml`), in parallel with the next three steps (deployment waits for both);
2. build immutable application images;
3. scan the images;
4. push them to Artifact Registry;
5. sync the hotsite template catalogue's images to the public bucket (create-only, then verified — details below), then execute the migration Cloud Run job and wait for success;
6. deploy the application services;
7. run smoke/health verification.

The workflow runs on every push to `main`. Its `detect` job reads every commit of the push against `.github/app-paths.yml` (`scripts/ci-changed-paths.cjs`): an `app` path runs the test suite, a `deploy` path also builds and deploys (a push holding a merge commit does both, whatever it touched), so a test-only input is tested without a deploy and a red suite deploys nothing. It can also be started by hand with `workflow_dispatch`, which always tests and deploys. Only `main` pushes images or deploys.

Before the migration, both `migrate-and-deploy` jobs sync the hotsite template catalogue's images to the public bucket (create-only, hash-checked, then verified over the public URL), so no code that references a catalogue path deploys before its image exists; staging additionally proves the deployer cannot overwrite a released object (`docs/RUNBOOKS.md` § Hotsite template catalogue). Migration failure blocks deployment. Applications never run schema synchronization at startup. A run is stale when a newer commit on `main` touched a `deploy` path, or the newer commits include a merge commit; `check-current` asks, and `migrate-and-deploy` asks again before any side effect, so a slower older run cannot overwrite a newer deploy. Other newer commits do not stop it, and a deploy already running is never cancelled. Infrastructure jobs share the `staging-mutations` group, where only one job can wait: one of them can replace a waiting app deploy, which is then started by hand with `workflow_dispatch`.

## Production promotion and rollback

- `.github/workflows/deploy-production.yml` promotes reviewed artifacts to production through the protected production workflow; its `migrate-and-deploy` job runs the same catalogue asset sync and `--verify` before the migration (it has no overwrite-attempt check; that proof is staging's).
- `.github/workflows/rollback-production.yml` performs the explicit production traffic rollback procedure. It moves traffic with `update-traffic --to-revisions=<revision>=100`, which pins the service to that revision. The next `deploy-production.yml` run unpins it (`update-traffic --to-latest`, after its deploys); to serve a fixed revision without promoting, run that command by hand (`infra/terraform/README.md` § Gotchas, traffic-pin precedent).

Production is a promotion of known artifacts, not an independent rebuild. After a manual Cloud Run diagnostic deployment, verify that traffic points to the latest revision; see `infra/terraform/README.md` § Gotchas.

## Foundation and environment infrastructure

Foundation and environment Terraform use separate roots and states:

- `.github/workflows/foundation-deploy.yml` — project-level/shared prerequisites.
- `.github/workflows/infra-deploy.yml` — environment infrastructure.

`infra-deploy.yml` triggers and manual inputs (full detail and rationale: `infra/terraform/README.md` § Pipeline triggers and manual dispatches):

- A `push` to `main` that changes `infra/terraform/**` outside `foundation/**` auto-applies staging and then, after environment approval, prod. Both applies wait on `foundation-applied-check`, which fails unless a successful `foundation-deploy.yml` apply (staging and prod) exists at or after the last commit that touched `foundation/**`; re-run that job after the Foundation apply, no new commit needed.
- `foundation-deploy.yml` applies only on a manual `workflow_dispatch` from `main` with its boolean `apply` input set to `true`; pull requests only plan.
- `infra-deploy.yml`'s `workflow_dispatch` input `verify_normal_deployer_environment` (`none` / `staging` / `prod`): `none` runs the drift jobs on demand, `staging` / `prod` run a protected no-change apply that proves the normal deployer identity cannot mutate Foundation IAM.

They do not exchange Terraform outputs automatically. Apply ordering and manually bridged values are documented in `infra/terraform/README.md`, which is authoritative for infrastructure deployment mechanics.

## Scheduled maintenance

`.github/workflows/weekly-jobs.yml` contains repository maintenance that is intentionally time-based rather than part of every PR (including the weekly Snyk scan).

`.github/workflows/infra-deploy.yml` also has a weekly cron (Monday 09:30 UTC) that runs Terraform drift detection (`drift-staging`, `drift-prod`); the response to a failure is `docs/RUNBOOKS.md` § A Terraform drift check failed.

### Weekly billing provider contract job

A scheduled job (`.github/workflows/weekly-billing-contract.yml`, M26-S37; every Monday at 09:00 UTC, and on demand with `workflow_dispatch`) runs the shared billing-provider contract suite against the Asaas sandbox with `asaas-billing.provider.contract.spec.ts` (Stripe test mode joins with slice E, M28), so drift between `FakeBillingProvider` and the real APIs is caught within a week; the same suite runs against the fake on every PR. It needs one repository secret, `ASAAS_API_KEY_SANDBOX` (the sandbox account staging also uses; the job never receives a webhook, so it holds no webhook token), is not a required check on `main`, and a failure blocks no merge; it shows only as a failed workflow run — `docs/TESTING_STRATEGY.md` § Testing the billing provider — fake, sandbox, contract suite and clock. **Not enforced today:** one de-duplicated issue per failure — `weekly-billing-contract.yml` has no issue step (`permissions: contents: read`).

---

## SonarCloud and coverage

SonarCloud enforces the quality gate, including at least 80% coverage on changed code. Local aggregate coverage percentages are useful diagnostics but do not replace the differential gate. Test strategy and suite ownership live in `docs/TESTING_STRATEGY.md`.

## Security model

- Prefer GitHub OIDC/workload identity over long-lived cloud service-account keys.
- Keep workflow `permissions:` minimal per job.
- Pin third-party actions according to `docs/GITHUB_WORKFLOWS_GUIDELINES.md`.
- Image and dependency findings must be fixed at their maintained source rather than hidden through workflow exclusions.
- Terraform security scanning must target the real roots under `infra/terraform/`.

## Canonical references

- Workflow implementation: `.github/workflows/*.yml`
- Workflow authoring rules: `docs/GITHUB_WORKFLOWS_GUIDELINES.md`
- Testing: `docs/TESTING_STRATEGY.md`
- Release operations: `docs/RELEASE_LIFECYCLE_OPERATIONS.md`
- Terraform deployment and gotchas: `infra/terraform/README.md`
- CI failure patterns: `docs/CI_TRAPS.md`
