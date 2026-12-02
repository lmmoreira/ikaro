# TD66 — REMOVE-TEMPORARY-TRIVY-IGNORE-NODE-BASE-IMAGE

## Status

- **Type**: Technical Debt / Container supply chain (the Trivy image gate)
- **Priority**: Medium (three fixable HIGH base-image findings (OpenSSL and BusyBox) are exempt from the Trivy gate until this lands; the exemption expires on its own on 2027-01-15, after which every scan fails again, so the deadline is real)
- **Context**: `apps/backend`, `apps/bff` and `apps/web` Dockerfiles, `.github/workflows/pr-tests.yml`, `.github/workflows/deploy-staging.yml`, the repo-root `.trivyignore`
- **Created**: 2026-12-01 (widened 2026-12-02: two more CVEs on the same image, PR #876)
- **Discovered**: PR #873 (M26-S40), round 1: the three `Trivy Image Scan` jobs failed on a base-image CVE that nothing in the PR touches. The owner decided the same day to add a temporary, expiring ignore in that PR and to track its removal here.
- **State**: Open — one story, blocked on an external event: a rebuilt `node` image that carries the fixed OpenSSL. Awaiting story discovery once that image exists.
- **Related**: PR #873 / M26-S40 (adds the `.trivyignore` entry this TD removes), `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Docker base-image digest pinning (Dependabot), `docs/CI_TRAPS.md` § A `Trivy Image Scan` that fails on every PR at once is usually a newly published CVE in a transitive package

## Problem

On 2026-12-01 `Trivy Image Scan (backend)`, `(bff)` and `(web)` failed on PR #873 with one HIGH finding, **CVE-2026-124709** (OpenSSL denial of service through a memory leak in QUIC stream handling), reported on both `libcrypto3` and `libssl3` at `3.5.9-r0` with fixed version `3.5.9-r2`. The three app images share one base, pinned by digest in six `FROM` lines: `apps/backend/Dockerfile:3,55`, `apps/bff/Dockerfile:3,43` and `apps/web/Dockerfile:3,25` all read `node@sha256:0e1754758c2df4cfa3e68d59e2e1b7374bb7fd9ea6328eaaacf15cc934af8202`, which is Node 22.23.4 on Alpine 3.24.4.

The fix exists upstream (Alpine 3.24's repository offers `libcrypto3 3.5.10-r0`), but no published base image carries it yet: `alpine:3.24` was last rebuilt on 2026-11-08 and `node:22-alpine3.24` (digest `sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a`, Node 22.23.5) on 2026-11-12, and both still ship `3.5.9-r0` (checked with `docker run --entrypoint sh <image> -c 'apk info -v | grep libcrypto3'`). The repo's own rule is that an OS-package finding is fixed by bumping the digest, never by an `apk upgrade` in the Dockerfile (`apps/backend/Dockerfile:59-61`), so there is nothing to bump to yet.

**Widened on 2026-12-02 (PR #876, a test-helper chore).** The three scans failed again, this time on two advisories published after the exemption: **CVE-2026-107494** (OpenSSL denial of service through unbounded QUIC frames, `libcrypto3` and `libssl3` `3.5.9-r0`, fixed in `3.5.10-r0`) and **CVE-2026-140044** (BusyBox information disclosure, `busybox` and `ssl_client` `1.37.0-r31`, fixed in `1.37.0-r32`). The existing entry still works (CVE-2026-124709 no longer appears in the scan); the ignore is per CVE id, so each new advisory against the same stale base image fails the gate until it has its own entry. Re-checked with `docker run --entrypoint sh <image> -c 'apk info -v'`: the pinned digest and the newest published `node:22-alpine3.24` (rebuilt 2026-11-12, the newest `22-alpine*` tag on Docker Hub) both carry `libcrypto3`/`libssl3` `3.5.9-r0` and `busybox`/`ssl_client` `1.37.0-r31`, so there is still nothing to bump to. `main` was affected too: the Staging Deploy Pipeline on the M26-S27 merge commit (`3dc77644e`) failed its three "Build & scan" jobs on these two CVEs.

It is not only a PR problem. `deploy-staging.yml` runs the same `trivy-action` scan as a gate before any image is pushed (`deploy-staging.yml:231`, `exit-code: '1'`, `severity: HIGH,CRITICAL`, `ignore-unfixed: true`), so while the finding stands no merge to `main` can deploy to staging. `ignore-unfixed` does not help: the finding has a fix, only the published image lacks it.

## Chosen approach (decided by the owner, 2026-12-01, during PR #873)

A temporary, expiring ignore now, and this TD to remove it. PR #873 adds a repo-root `.trivyignore` with a single entry, `CVE-2026-124709 exp:2027-01-15`, and wires it into both Trivy steps (`pr-tests.yml:725`, `deploy-staging.yml:231`) through the action's `trivyignores` input. The `exp:` date makes Trivy stop honouring the entry by itself, so a forgotten ignore turns the gate red again instead of hiding the finding for good.

**Widened on 2026-12-02 (decided by the owner, in PR #876):** the same expiring ignore also carries CVE-2026-107494 and CVE-2026-140044, both with `exp:2027-01-15` (the date is not extended). A third and later advisory against this image is the same case: it needs its own entry and the owner's decision, and it is a reason to finish this TD, not to keep adding entries.

Rejected: `apk upgrade` in the runner stages (contradicts the Dockerfile's documented policy and reintroduces non-reproducible package state); waiting for the rebuilt image with no change (blocks every staging deploy, with no date to wait for); merging red with `--admin` (leaves staging blocked for every later merge). The local scan of the pinned base image also lists `Node.js` findings (`brace-expansion`, `cross-spawn`, `pacote`, …): those are npm's bundled packages, which the runner stage already deletes (`rm -rf /usr/local/lib/node_modules/npm …`), so they never reach the scanned image and need no ignore.

## Stories

### Story 0 — Bump the node base image digest and remove the temporary Trivy ignore

**Agent:** devops
**Complexity:** S
**Docs to load:** `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Docker base-image digest pinning (Dependabot), `docs/CI_TRAPS.md` § A `Trivy Image Scan` that fails on every PR at once is usually a newly published CVE in a transitive package, `docs/CI_TRAPS.md` § A `Trivy Image Scan` that fails in seconds on a Docker Hub error is registry trouble, not your change
**Dependencies:** M26-S40 (its PR adds the `.trivyignore` file and the `trivyignores` inputs this story removes). External, and the reason this story waits: a published `node:22-alpine3.x` image whose `libcrypto3` and `libssl3` are at or above the Fixed Version Trivy reports (`libcrypto3` and `libssl3` `3.5.10-r0`, `busybox` and `ssl_client` `1.37.0-r32`, the highest Fixed Versions of the three CVEs; Alpine 3.24's repository already has them).
**Pattern:** plain composition. No named pattern applies: a base-image digest bump and the deletion of the exemption it makes unnecessary.

**Discovered:** 2026-12-01, PR #873 round 1 (three `Trivy Image Scan` failures on a base-image CVE).
**Root cause:** the six `FROM node@sha256:0e1754758c…` lines (`apps/backend/Dockerfile:3,55`, `apps/bff/Dockerfile:3,43`, `apps/web/Dockerfile:3,25`) pin an image whose `libcrypto3` and `libssl3` are `3.5.9-r0`; the Trivy gate in `pr-tests.yml:725` and `deploy-staging.yml:231` fails on CVE-2026-124709, CVE-2026-107494 and CVE-2026-140044 until the pin moves to an image that carries the fix.

**Description:**
When a rebuilt `node:22-alpine3.x` image exists, move all six `FROM` lines to its digest, then delete the temporary exemption in the same PR. Dependabot already watches the three app Dockerfiles every Monday (`.github/dependabot.yml`, `package-ecosystem: docker`), so its bump PR is the usual trigger: this story is done on that PR's branch, or by hand if Dependabot has not proposed one. Before editing:

1. Confirm the candidate image carries the fix: `docker run --rm --entrypoint sh node@sha256:<digest> -c 'node --version; cat /etc/alpine-release; apk info -v | grep -E "^libcrypto3|^libssl3|^busybox|^ssl_client"'` shows `libcrypto3` and `libssl3` at or above `3.5.10-r0` and `busybox` and `ssl_client` at or above `1.37.0-r32`; then run the three scans on the candidate, because an advisory published since may be on it.
2. Confirm it is the same variant (Alpine family, Node 22 major, a size close to the current ~55 MB) with `docker manifest inspect` or the Docker Hub tags API, per `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Docker base-image digest pinning (PR #309: a digest-only bump once jumped to the Debian image).

Then: bump the six digests to the same value, delete `.trivyignore`, delete the `trivyignores` input from both workflow steps, and open the PR. The PR's own `Trivy Image Scan` jobs, with no exemption in play, are the proof.

**Deadline:** `.trivyignore` carries `exp:2027-01-15` on all three entries. This story must merge before that date, otherwise the three scans fail again on their own. If no fixed image exists by then, escalate to the owner for a decision rather than extending the date silently.

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/Dockerfile`, `apps/bff/Dockerfile`, `apps/web/Dockerfile` (modify: the two `FROM` digests in each, the builder and runner stages; the comment lines above them name no digest)
- `.trivyignore` (delete: created by M26-S40)
- `.github/workflows/pr-tests.yml` (modify: remove the `trivyignores` input of the `Trivy scan` step at line 725)
- `.github/workflows/deploy-staging.yml` (modify: remove the `trivyignores` input of the `Trivy scan` step at line 231)

**Acceptance criteria — product:**
- [ ] A PR and a staging deploy pass the Trivy image gate with no exemption for CVE-2026-124709, CVE-2026-107494 or CVE-2026-140044.
- [ ] The base image of all three services is one and the same digest, of the same Alpine and Node 22 variant as before.

**Acceptance criteria — technical:**
- [ ] The candidate image's `libcrypto3`, `libssl3`, `busybox` and `ssl_client` versions are at or above the fixed versions (the command above, output quoted in the PR body).
- [ ] The variant check (Alpine family, Node major, size) is recorded in the PR body.
- [ ] `grep -rn "node@sha256" apps/*/Dockerfile` shows one digest on all six lines.
- [ ] `.trivyignore` does not exist and `grep -rn "trivyignores" .github` finds nothing.
- Checkov: n/a, its step in `pr-tests.yml` scans `infra/terraform` only and this story touches no Terraform.

**Live-verification check:** the PR's own CI run shows `Trivy Image Scan (backend)`, `(bff)` and `(web)` green with the exemption gone (the `app` filter of `detect-changes` in `pr-tests.yml` triggers on `apps/**` Dockerfile changes, so the scans run). After the merge, the next `deploy-staging.yml` run's `Trivy scan` jobs pass too.
**PR sequence:** one PR, no Terraform and no Foundation apply. Not an infra + app mix (`infra/terraform/**` is untouched).

## Self-dry-run findings

- **No workaround inside the TD itself (§4o):** the ignore is the owner-approved temporary boundary, it carries an expiry and this TD is its removal; the TD's own change is the root-cause fix (the digest bump) plus the deletion.
- **Premises verified before drafting:** the six `FROM` digests, the Dockerfile policy note (`apps/backend/Dockerfile:59-61`), the two Trivy steps (`pr-tests.yml:725`, `deploy-staging.yml:231`), Dependabot's Docker entries for the three app directories, and the CVE and image versions (Trivy log of the failing jobs, a local Trivy scan and `apk info` on both images).
- **Open for `/story-discovery`:** (a) whether Dependabot's Docker updates are actually running (the `Dependabot Updates` runs on `main` on 2026-12-01 show a failure, cause not read); (b) whether the `exp:` date should be extended once, with the owner's say-so, if Docker publishes late.
