# TD66 — REMOVE-TEMPORARY-TRIVY-IGNORE-NODE-BASE-IMAGE

## Status

- **Type**: Technical Debt / Container supply chain (the Trivy image gate)
- **Priority**: Medium (three fixable HIGH base-image findings (OpenSSL and BusyBox) are exempt from the Trivy gate until this lands; the exemption expires on its own on 2027-01-15, after which every scan fails again, so the deadline is real)
- **Context**: `apps/backend`, `apps/bff` and `apps/web` Dockerfiles, `.github/workflows/pr-tests.yml`, `.github/workflows/deploy-staging.yml`, the repo-root `.trivyignore`
- **Created**: 2026-12-01 (widened 2026-12-02: two more CVEs on the same image, PR #876)
- **Discovered**: PR #873 (M26-S40), round 1: the three `Trivy Image Scan` jobs failed on a base-image CVE that nothing in the PR touches. The owner decided the same day to add a temporary, expiring ignore in that PR and to track its removal here.
- **State**: ✅ Done — implemented and merged via PR #901 (2026-12-09, `92b46a0cde`): the six `FROM` pins moved to `node:22-alpine3.25`, `.trivyignore` and both `trivyignores` inputs deleted. The `deploy-staging.yml` run on the merge commit (run 48313244782) passed its three Trivy scans, pushes, migrate and deploy, and smoke test.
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

### Story 0 — Bump the node base image digest and remove the temporary Trivy ignore ✅ Done

**Agent:** devops
**Complexity:** S
**Docs to load:** `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Docker base-image digest pinning (Dependabot), `docs/CI_TRAPS.md` § A `Trivy Image Scan` that fails on every PR at once is usually a newly published CVE in a transitive package, `docs/CI_TRAPS.md` § A `Trivy Image Scan` that fails in seconds on a Docker Hub error is registry trouble, not your change
**Dependencies:** M26-S40 (its PR adds the `.trivyignore` file and the `trivyignores` inputs this story removes; Done). External dependency, now met by `node:22-alpine3.25` (checked 2026-12-09): a published `node:22-alpine3.x` image whose `libcrypto3` and `libssl3` are at or above the Fixed Version Trivy reports (`libcrypto3` and `libssl3` `3.5.10-r0`, `busybox` and `ssl_client` `1.37.0-r32`, the highest Fixed Versions of the three CVEs; Alpine 3.24's repository already has them).
**Pattern:** plain composition. No named pattern applies: a base-image digest bump and the deletion of the exemption it makes unnecessary.

**Discovered:** 2026-12-01, PR #873 round 1 (three `Trivy Image Scan` failures on a base-image CVE).
**Root cause:** the six `FROM node@sha256:0e1754758c…` lines (`apps/backend/Dockerfile:3,55`, `apps/bff/Dockerfile:3,43`, `apps/web/Dockerfile:3,25`) pin an image whose `libcrypto3` and `libssl3` are `3.5.9-r0`; the Trivy gate (`trivyignores` input at `pr-tests.yml:735` and `deploy-staging.yml:240`) fails on CVE-2026-124709, CVE-2026-107494 and CVE-2026-140044 until the pin moves to an image that carries the fix.

**Description:**
Move all six `FROM` lines to the `node:22-alpine3.25` digest above, then delete the temporary exemption in the same PR. This is an Alpine minor bump (3.24 to 3.25), not a rebuild of the same minor: no rebuilt `22-alpine3.24` exists. It is done by hand: Dependabot runs (action bumps merged 2026-12-07) but proposed no node PR, because a digest-only pin gives it no tag to follow to a newer Alpine minor. Before editing (re-run both on the day, an advisory published since may be on the image):

1. Confirm the candidate image carries the fix: `docker run --rm --entrypoint sh node@sha256:<digest> -c 'node --version; cat /etc/alpine-release; apk info -v | grep -E "^libcrypto3|^libssl3|^busybox|^ssl_client"'` shows `libcrypto3` and `libssl3` at or above `3.5.10-r0` and `busybox` and `ssl_client` at or above `1.37.0-r32`; then run the three scans on the candidate, because an advisory published since may be on it.
2. Confirm it is the same variant (Alpine family, Node 22 major, a size close to the current ~55 MB) with `docker manifest inspect` or the Docker Hub tags API, per `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Docker base-image digest pinning (PR #309: a digest-only bump once jumped to the Debian image).

Then: bump the six digests to the same value, delete `.trivyignore`, delete the `trivyignores` input from both workflow steps, and open the PR. The PR's own `Trivy Image Scan` jobs, with no exemption in play, are the proof.

**Deadline:** `.trivyignore` carries `exp:2027-01-15` on all three entries. This story must merge before that date, otherwise the three scans fail again on their own. If no fixed image exists by then, escalate to the owner for a decision rather than extending the date silently.

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/Dockerfile`, `apps/bff/Dockerfile`, `apps/web/Dockerfile` (modify: the two `FROM` digests in each, builder and runner, and the `# node:22-alpine` comment above each, which becomes `# node:22-alpine3.25`)
- `.trivyignore` (delete: created by M26-S40)
- `.github/workflows/pr-tests.yml` (modify: remove the `trivyignores` input and its comment line, lines 734-735, of the `Trivy scan` step)
- `.github/workflows/deploy-staging.yml` (modify: remove the `trivyignores` input and its comment line, lines 239-240, of the `Trivy scan` step)
- `docs/CI_TRAPS.md` (modify: the "OS package of the base image whose fix no published image carries yet" paragraph rewritten as history, done in story-discovery)
- `.github/dependabot.yml`, `.coderabbit.yaml` (verify-only: docker entries and the digest-only rule are unchanged)

**Acceptance criteria — product:**
- [x] A PR and a staging deploy pass the Trivy image gate with no exemption for CVE-2026-124709, CVE-2026-107494 or CVE-2026-140044.
- [x] The base image of all three services is one and the same digest, of the same Alpine and Node 22 variant as before.

**Acceptance criteria — technical:**
- [x] Candidate versions (PR body, command output quoted): `libcrypto3` and `libssl3` at or above `3.5.10-r0`, `busybox` and `ssl_client` at or above `1.37.0-r32`; the base image scans with zero HIGH/CRITICAL OS findings (`docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy:latest image --severity HIGH,CRITICAL --ignore-unfixed --pkg-types os <image>`).
- [x] Variant check (PR body): Alpine family (`cat /etc/alpine-release` is 3.25.x), Node 22 major, image size close to the previous pin (239,148,387 B vs 239,056,363 B on 2026-12-09), never the Debian image (PR #309).
- [x] `grep -rn "node@sha256" apps/*/Dockerfile` shows one digest on all six lines (output in the PR body); the three `# node:22-alpine` comments read `# node:22-alpine3.25`.
- [x] `test ! -e .trivyignore` and `grep -rn "trivyignores\|\.trivyignore" .github` finds nothing.
- [x] PR CI, per service (backend, bff, web): the `Trivy scan` step and the `Boot smoke test` step each show as executed and successful in the job's step list, not merely a green matrix leg (both steps carry `if: needs.detect-changes.outputs.app == 'true'` at `pr-tests.yml:715-750` and can no-op).
- [x] Post-merge: the `deploy-staging.yml` run on the merge commit shows the three `Trivy scan` jobs, `push` and the deploy green; the run id and commit are recorded on the PR.
- [x] `docs/CI_TRAPS.md` has no present-tense claim that a `.trivyignore` exists or that the Trivy steps read one.
- Unit / integration / tenant-isolation / E2E: n/a, no application code changes. Checkov: n/a, its step scans `infra/terraform` only.

**Live-verification check:** the PR's own CI run shows `Trivy Image Scan (backend)`, `(bff)` and `(web)` green with the exemption gone, with the scan and boot-smoke steps actually executed (the `app` filter of `detect-changes` triggers on `apps/**`, `pr-tests.yml:42`, so a Dockerfile change runs them). After the merge, the `deploy-staging.yml` run on the merge commit passes its three Trivy scans, push and deploy (post-merge evidence, recorded on the PR).
**PR sequence:** one PR, no Terraform and no Foundation apply. Not an infra + app mix (`infra/terraform/**` is untouched).

## Self-dry-run findings

- **No workaround inside the TD itself (§4o):** the ignore is the owner-approved temporary boundary, it carries an expiry and this TD is its removal; the TD's own change is the root-cause fix (the digest bump) plus the deletion.
- **Premises verified before drafting:** the six `FROM` digests, the Dockerfile policy note (`apps/backend/Dockerfile:59-61`), the two Trivy steps (`pr-tests.yml:725`, `deploy-staging.yml:231`), Dependabot's Docker entries for the three app directories, and the CVE and image versions (Trivy log of the failing jobs, a local Trivy scan and `apk info` on both images).
- **Resolved in `/story-discovery` (2026-12-09):** (a) Dependabot is running (merged bumps #892-#894 on 2026-12-07) but cannot propose this bump, a digest-only pin gives it no tag to follow to Alpine 3.25; (b) the `exp:` date needs no extension, the fixed image exists.

**Resolved during story-discovery (2026-12-09):**
- **Pattern:** none: plain composition. Force: six `FROM` pins carry CVE-affected OpenSSL and BusyBox; the root-cause fix is moving the pin, then the exemption has no reason to exist.
- **Decisions:** 1. Target image `node:22-alpine3.25`, digest `sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694` (Node 22.23.5, Alpine 3.25.0) rather than waiting for a rebuilt 3.24 (decided by: user, "go ahead", after the recommendation; evidence: no `22-alpine3.24` rebuild since 2026-11-12, exemption expires 2027-01-15). 2. The three Dockerfile comments name `alpine3.25` (author). 3. `docs/CI_TRAPS.md` paragraph rewritten as history, not just appended to (reviewer-accepted: an appended sentence would leave false present-tense claims). 4. Dependabot wording limited to what the precedent supports: no tag anchor, so the bump is manual (reviewer-accepted). 5. Verification requires executed scan and smoke steps per service, and a post-merge staging run on the merge commit (reviewer-accepted, confirmed in `pr-tests.yml:715-750`).
- **Design review:** n/a, no new component.
- **Out of scope / Non-goals:** automating cross-minor base-image bumps (no evidence of recurrence; the CI_TRAPS paragraph says how to find the newest tag); Dependabot config changes; Terraform; any application code.
- **Independent review:** Codex, 1 round, VERDICT CHANGES_REQUESTED (0 Critical, 3 Important, 1 Minor), all four accepted and reflected above; its "user approval unverified" note was a gap in its inputs, not a finding.
- **Not verified:** the three built images' Trivy result and boot on Alpine 3.25 (only the PR's CI proves it; a local base-image OS scan found 0 HIGH/CRITICAL); advisories published after 2026-12-09; non-amd64 contents.
