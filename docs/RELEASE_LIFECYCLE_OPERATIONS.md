# Release Lifecycle & Operations - Ikaro

> **When to load:** following a change from local development to production, the hotfix path, secrets and configuration management, rollback or release monitoring; incident procedures are in `docs/RUNBOOKS.md`.
> **Tags:** infra

## Overview

This document provides a step-by-step operational guide for the entire lifecycle of a change in Ikaro, from the first line of code on a local machine to the final deployment in Production.

---

## 1. Feature Lifecycle (The Standard Path)

### **Step 1: Local Development**
1. **Branch:** Create a short-lived branch `feat/M0X-SYY-<short-description>` (see CLAUDE.md §1).
2. **Environment:** Run `pnpm infra:up` (`docker/docker-compose.yml`, plus the template-image seed into the GCS emulator) for a local PostgreSQL, GCP Pub/Sub Emulator, GCS emulator, and Mailhog. No Prometheus/Grafana/Loki stack exists locally or otherwise (`package.json`'s `obs:up` script was removed 2026-08-04 — it pointed at a compose file that never existed). To see real traces locally, see `docs/OBSERVABILITY_STRATEGY.md` § Local development.
3. **TDD:** Write a failing test in the `domain` or `application` layer.
4. **Implement:** Write the minimal code to pass the test.
5. **Verify:** Run `pnpm ci:fast` locally (lint, Prettier check, type-check, architecture-check, and the backend, BFF and hotsite-templates unit tests, not the web tests; the pre-push hook runs it too).

### **Step 2: The Pull Request (PR)**
1. **Push:** Push to GitHub. The pre-push hook runs `ci:fast` (never bypassed with `--no-verify`).
2. **Pre-PR gate and open PR:** Run `/pre-pr` (script checks, agent checks, bad-smell audit, integration tests). It opens the PR, targeted at `main`, only after it clears; `gh pr create` before that is forbidden. `/pr-land` then drives the CI, SonarCloud and bot-review loop, and the merge ask comes last (`.copilot/context.md` §9).
3. **CI Trigger:** GitHub Actions runs:
   - Linting & Type-checking.
   - All Unit & Integration tests (via Testcontainers).
   - Security scans (Gitleaks, Trivy, Checkov and dependency review; Snyk SCA runs weekly instead, not per-PR — see `docs/CI_TRAPS.md`).
   - Architecture checks (`architecture-check`, dependency-cruise).
   - SonarCloud Quality Gate.
4. **Review:** Peer review focusing on Architecture, Security, and UC compliance.

### **Step 3: Merge to Main & Staging**
1. **Merge:** Once approved and CI is green, merge (Squash & Merge) into `main`.
2. **CD Trigger (Staging):** `deploy-staging.yml` runs on every merge to `main`; it tests and deploys when the merge touches a `deploy` path of `.github/app-paths.yml`, so a docs-, `plan/`- or `infra/`-only merge does not deploy, and one that touches only `app` (test) paths, such as `journeys/**`, runs the suite without deploying. The exception is a push holding a Git merge commit: it always tests and deploys. A failing test stops the deploy. It can also be started manually (`workflow_dispatch`) to test and redeploy `main`'s current tip. It then:
   - Build Docker images for the backend, BFF and web.
   - Push to Artifact Registry.
   - Run Database Migrations in the Staging environment.
   - Deploy a new **Cloud Run revision** to Staging (`deploy-staging.yml`).
3. **Smoke Test:** Automated check of the health routes only — `/v1/health/ready` on the BFF (Staging reaches it through the web app's `/v1` gateway; Production calls the BFF host directly) and `/api/health/ready` on the web app. There is no login-flow check.

### **Step 4: Promotion to Production**
1. **UAT:** (Optional) User Acceptance Testing in Staging.
2. **Promotion:** Triggered manually via the GitHub Action **"App — Production Promote Pipeline"** (`deploy-production.yml`, `workflow_dispatch`). Its only inputs are `image_sha` (optional — blank promotes whatever SHA Staging currently runs) and `smoke_tenant_slug` (optional — adds a real-tenant public read to the smoke test). The only gated job (`environment: production`, required reviewer) is `migrate-and-deploy`; `validate-and-summarize` runs before it and `smoke` after.
   - **No New Build:** The *exact same* Docker image from Staging is used.
   - **Production Migrations:** Run migrations against the Prod DB.
   - **Cloud Run revisions:** the deploy creates a new revision and points `latestRevision` traffic at it; the previous revisions stay available for rollback (the 5 most recent per service are retained).
3. **Production smoke test** (`smoke` job, through the edge domains, not `*.run.app`): BFF `/v1/health/ready`; web `/api/health/ready`; when `smoke_tenant_slug` is set, a public read of `/v1/public/platform/manifest/<slug>` (skipped with a notice otherwise); and a check that the root page's served HTML carries `window.__PUBLIC_ENV__` with `NEXT_PUBLIC_BFF_URL` = `/v1` and no `run.app` origin. There is no login-flow check.
4. **Verification:** No Grafana/Loki stack is deployed (see `docs/OBSERVABILITY_STRATEGY.md`'s file-level banner) — check Cloud Trace for latency/error spans and Cloud Logging for `ERROR`-level entries instead. Dashboards/alerts-as-code (M17-S35) is implemented (`infra/terraform/modules/monitoring`) — see `docs/OBSERVABILITY_STRATEGY.md` § Dashboards, alerts and uptime checks. The dashboard, uptime checks and alert policies, including the three `error_rate_5xx` policies (their MQL type bug is fixed and was live-verified in staging on 2026-08-09), are live in staging.

---

## 2. The Hotfix Path (Emergency)

When a critical bug is found in Production:

1. **Branch:** `fix/<short-description>` from `main`.
2. **Fix:** Implement the fix + a regression test.
3. **Fast-Track PR:** ask for prioritized review in the PR description. (No workflow, PR template or label gate enforces an "Emergency" label — it is a convention only.)
4. **CI Bypass:** (NEVER allowed) All tests must still pass.
5. **Deploy:** Once merged to `main` (when a `deploy` path of `.github/app-paths.yml` changed or the push holds a merge commit; otherwise there is no staging deploy), it deploys to Staging automatically once the test suite passes on `main`. Production is a separate manual promotion (`deploy-production.yml`, required-reviewer approval); its smoke job runs after the deploy.

---

## 3. Configuration & Secrets Management

- **Secrets and credentials** (DB passwords, API keys) are stored in **GCP Secret Manager** (`infra/terraform/modules/secrets`) and mounted into Cloud Run as `secret_key_ref` env vars through each service's `secret_env_vars` map (`modules/cloudrun-service`, `modules/migrate-job`).
- **Non-secret runtime config** (URLs, feature flags, ports) is plain Terraform `env_vars` on the same modules, not Secret Manager.
- **Injection:** Cloud Run resolves a `secret_key_ref` when a revision is created, not lazily inside the container (comment in `modules/cloudrun-service/main.tf`); the module references each secret at `version = "latest"` and omits `secret_env_vars` entirely while `bootstrap_mode` is true (the secret containers have no versions yet). Runtime pickup of a newly added secret version is not asserted here; check Cloud Run's documented behavior for `latest` before relying on it. **NEVER** store secrets in `.env` files committed to the repo.
- **Local:** Use `.env.local` (ignored by git) for local development secrets.

---

## 4. Rollback Procedures

If a deployment causes a regression:

### **Automated Rollback**
There is no timed auto-rollback. A new Cloud Run revision that fails its startup probe (about 180 s: 18 failures × 10 s) never becomes ready, so it does not receive traffic and the previous revision keeps serving. A revision that is already serving and degrades later is **not** rolled back automatically — use the manual rollback below.

### **Manual Rollback**
1. **GitHub Action:** **"App — Production Emergency Rollback"** (`rollback-production.yml`, `workflow_dispatch`). Inputs: `service` (`ikaro-backend`, `ikaro-bff`, `ikaro-web` or `all-three`) and `revision` (optional — blank sends traffic back to each service's previous revision; or name an exact Cloud Run revision, which is valid for a single service only: the workflow rejects a non-empty `revision` when `service` is `all-three`, so leave it blank then). Gated by the `production` environment approval.
2. **Process:** 
   - An instant Cloud Run **traffic shift** to the chosen earlier revision — no rebuild and no image change. It is per service, not a guaranteed cross-service consistent state; see the workflow's header comment and `docs/RUNBOOKS.md`.
   - The shift **pins** traffic to that revision until the next `deploy-production.yml` run unpins it (`docs/CI_CD_PIPELINE.md` § Production promotion and rollback).
   - **Note on Migrations:** If the deployment included a breaking database migration, the rollback must be handled with extreme care (Expand/Contract pattern is preferred to avoid this).

---

## 5. Monitoring the Release

> No "Release Dashboard"/Grafana/Loki exists. Dashboards, alerts and uptime checks are code (`infra/terraform/modules/monitoring`) — see `docs/OBSERVABILITY_STRATEGY.md` § Dashboards, alerts and uptime checks. The dashboard, uptime checks and alert policies, including the three `error_rate_5xx` policies (their MQL type bug is fixed and was live-verified in staging on 2026-08-09), are live in staging.

During and after deployment, the team monitors:
- **Success Rate / Latency (P99):** the Engineering dashboard and the 5xx-rate and p99 alerts in Cloud Monitoring (Cloud Trace is sampled, 10% in production, so use it to drill into a slow request, not to measure rates) — should remain > 99% success, P99 not increasing by more than 10%.
- **Error Logs:** Cloud Logging for new `ERROR`-level entries; correlate via `correlationId` (also promoted to `logging.googleapis.com/trace`/`spanId` for trace↔log linking).
