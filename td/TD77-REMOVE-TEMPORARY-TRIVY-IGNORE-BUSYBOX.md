# TD77 — REMOVE-TEMPORARY-TRIVY-IGNORE-BUSYBOX

## Status

- **Type**: Technical Debt / Container supply chain (the Trivy image gate)
- **Priority**: Medium (one fixable HIGH base-image finding in BusyBox is exempt from the Trivy gate until this lands; the exemption expires on its own on 2027-01-18, after which every scan fails again, so the deadline is real)
- **Context**: `apps/backend`, `apps/bff` and `apps/web` Dockerfiles, `.github/workflows/pr-tests.yml`, `.github/workflows/deploy-staging.yml`, the repo-root `.trivyignore`
- **Created**: 2026-12-18
- **Discovered**: PR #942 (TD72-S02), round 1: the three `Trivy Image Scan` jobs failed on a base-image CVE that nothing in the PR touches. The same finding already failed the `App — Staging Deploy Pipeline` run on `main` of 2026-12-18 10:13 UTC (backend and web build-and-scan legs), so no merge to `main` could deploy to staging. The owner decided the same day to add a temporary, expiring ignore in that PR and to track its removal here.
- **State**: Pending, **blocked on an external fact**: a published `node:22-alpine` image whose `busybox`, `busybox-binsh` and `ssl_client` are at or above `1.38.0-r12`. Not startable until `/story-discovery` confirms such an image exists (its first step).
- **Related**: PR #942 / TD72-S02 (adds the `.trivyignore` this TD removes), `archive/td/TD66-REMOVE-TEMPORARY-TRIVY-IGNORE-NODE-BASE-IMAGE.md` (the same shape, done on 2026-12-09 by moving to `node:22-alpine3.25`), `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Docker base-image digest pinning (Dependabot), `docs/CI_TRAPS.md` § A `Trivy Image Scan` that fails on every PR at once is usually a newly published CVE in a transitive package

## Problem

On 2026-12-18 `Trivy Image Scan (backend)`, `(bff)` and `(web)` failed on PR #942 with one HIGH finding, **CVE-2026-124747** (BusyBox heap buffer overflow in `wget` FTP resume), reported on three packages of the Alpine 3.25.0 base image, `busybox`, `busybox-binsh` and `ssl_client`, all at `1.38.0-r9` with fixed version `1.38.0-r12` (Trivy's summary: `Total: 3 (HIGH: 3, CRITICAL: 0)` per image; runs 50287234031 on the PR and the `main` staging deploy of 2026-12-18 10:13 UTC). The three failures are one cause, and none of the changed files is involved.

The fix exists upstream but no published base image carries it: the newest `node:22-alpine3.25` (digest `sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400`, last updated 2026-12-16) still has `busybox-1.38.0-r9` (checked on 2026-12-18 with `docker run --rm --entrypoint sh node:22-alpine3.25 -c 'apk info -v | grep ^busybox-'`), and the repo pins the older digest `sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694` on six `FROM` lines (`apps/backend/Dockerfile:3,55`, `apps/bff/Dockerfile:3,43`, `apps/web/Dockerfile:3,25`). The repo's policy is to fix OS-package findings by moving the digest, never with an `apk upgrade` (`apps/backend/Dockerfile` comment, `docs/CI_TRAPS.md`), so there is nothing to bump to.

It is not only a PR problem. `deploy-staging.yml` runs the same `trivy-action` scan as a gate before any image is pushed (`exit-code: '1'`, `severity: HIGH,CRITICAL`, `ignore-unfixed: true`), so while the finding stands no merge to `main` deploys to staging. `ignore-unfixed` does not help: the finding has a fix, it is just not in any published image.

## Chosen approach (decided by the owner, 2026-12-18, during PR #942)

A temporary, expiring ignore now, and this TD to remove it. PR #942 adds a repo-root `.trivyignore` with one entry, `CVE-2026-124747 exp:2027-01-18`, and wires it into both Trivy steps (`pr-tests.yml`, `deploy-staging.yml`) through the action's `trivyignores` input. The `exp:` date makes Trivy stop honouring the entry by itself, so the exemption cannot outlive its deadline silently: the scans fail again after it, which is the prompt to finish this TD. The date is 30 days out, the same length of window TD66 used.

A newly published advisory against the same stale image is the same case: it needs its own entry and the owner's decision, never a quiet extension of the date.

Rejected: `apk upgrade` in the runner stages (contradicts the Dockerfile's documented policy and reintroduces non-reproducible package state); waiting with no change (blocks every PR and every staging deploy with no date to wait for); merging red with `--admin` (leaves staging blocked for everyone after it).

## Stories

### Story 0 — Bump the node base image digest and remove the temporary Trivy ignore

**Agent:** devops
**Complexity:** S
**Docs to load:** `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Docker base-image digest pinning (Dependabot), `docs/CI_TRAPS.md` § A `Trivy Image Scan` that fails on every PR at once is usually a newly published CVE in a transitive package, `docs/CI_TRAPS.md` § A `Trivy Image Scan` that fails in seconds on a Docker Hub error is registry trouble, `docs/STORY_SCHEMA.md`
**Dependencies:** TD72-S02 (its PR adds the `.trivyignore` file and the `trivyignores` inputs this story removes). External dependency, not yet met on 2026-12-18: a published `node:22-alpine` image (any Alpine minor) whose `busybox`, `busybox-binsh` and `ssl_client` are at or above `1.38.0-r12`.
**Pattern:** plain composition. No named pattern applies: a base-image digest bump and the deletion of the exemption it makes unnecessary.

**Discovered:** 2026-12-18, PR #942 round 1 (three `Trivy Image Scan` failures on a base-image CVE) and the `main` staging deploy of the same morning.
**Root cause:** the six `FROM node@sha256:4e5e4d771c…` lines pin an image whose `busybox` family is `1.38.0-r9`; the Trivy gate fails on CVE-2026-124747 until the pin moves to an image that carries `1.38.0-r12`.

**Description:**
Move all six `FROM` lines to a digest of a published `node:22-alpine` image that carries the fix, then delete the temporary exemption in the same PR. Dependabot cannot propose this: a digest-only pin gives it no tag to follow (`docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Docker base-image digest pinning), so the bump is manual. Before editing (re-run both on the day, an advisory published since may be on the candidate):

1. Find the candidate and confirm it carries the fix: list the newest tags (`curl -s "https://hub.docker.com/v2/repositories/library/node/tags?name=22-alpine&page_size=15&ordering=last_updated"`), then `docker run --rm --entrypoint sh node@sha256:<digest> -c 'node --version; cat /etc/alpine-release; apk info -v | grep -E "^busybox|^ssl_client"'` must show `busybox`, `busybox-binsh` and `ssl_client` at or above `1.38.0-r12`. Then run the three scans on the candidate.
2. Confirm it is the same variant (Alpine family, Node 22 major, a size close to the current ~55 MB; never the Debian image, PR #309) with `docker manifest inspect` or the tags API.

Then: bump the six digests to the same value (update the `# node:22-alpine…` comment above each if the Alpine minor changed), delete `.trivyignore`, delete the `trivyignores` input and its comment line from both workflow steps, and open the PR. The PR's own `Trivy Image Scan` jobs, with no exemption in play, are the proof.

**Deadline:** `.trivyignore` carries `exp:2027-01-18`. This story must merge before that date, otherwise the three scans fail again on their own. If no fixed image exists by then, escalate to the owner for a decision rather than extending the date silently.

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/Dockerfile`, `apps/bff/Dockerfile`, `apps/web/Dockerfile` (modify: the two `FROM` digests in each, builder and runner, and the `# node:22-alpine…` comment above each when the Alpine minor changes)
- `.trivyignore` (delete: created by TD72-S02's PR)
- `.github/workflows/pr-tests.yml` (modify: remove the `trivyignores` input and its comment line from the `Trivy scan` step)
- `.github/workflows/deploy-staging.yml` (modify: remove the `trivyignores` input and its comment line from the `Trivy scan` step)
- `docs/CI_TRAPS.md` (modify: the sentence saying reintroducing a `.trivyignore` is again an owner decision gets the 2026-12-18 reintroduction and its removal as history; no present-tense claim that a `.trivyignore` exists once this story lands)
- `.github/dependabot.yml`, `.coderabbit.yaml` (verify-only: docker entries and the digest-only rule are unchanged)

**Acceptance criteria — product:**
- [ ] A PR and a staging deploy pass the Trivy image gate with no exemption for CVE-2026-124747.
- [ ] The base image of all three services is one and the same digest, of the same Alpine family and Node 22 major as before.

**Acceptance criteria — technical:**
- [ ] Candidate versions (PR body, command output quoted): `busybox`, `busybox-binsh` and `ssl_client` at or above `1.38.0-r12`; the base image scans with zero HIGH/CRITICAL OS findings (`docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy:latest image --severity HIGH,CRITICAL --ignore-unfixed --pkg-types os <image>`).
- [ ] Variant check (PR body): Alpine family, Node 22 major, image size close to the previous pin, never the Debian image (PR #309).
- [ ] `grep -rn "node@sha256" apps/*/Dockerfile` shows one digest on all six lines (output in the PR body).
- [ ] `test ! -e .trivyignore` and `grep -rn "trivyignores\|\.trivyignore" .github` finds nothing.
- [ ] PR CI, per service (backend, bff, web): the `Trivy scan` step and the `Boot smoke test` step each show as executed and successful in the job's step list, not merely a green matrix leg (both carry `if: needs.detect-changes.outputs.app == 'true'` and can no-op; a Dockerfile change triggers the `app` filter).
- [ ] Post-merge: the `deploy-staging.yml` run on the merge commit shows the three `Trivy scan` jobs, `push` and the deploy green; the run id and commit are recorded on the PR.
- [ ] `docs/CI_TRAPS.md` has no present-tense claim that a `.trivyignore` exists or that the Trivy steps read one.
- Unit / integration / tenant-isolation / E2E: n/a, no application code changes. Checkov: n/a, its step scans `infra/terraform` only.

**Live-verification check:** the PR's own CI run shows `Trivy Image Scan (backend)`, `(bff)` and `(web)` green with the exemption gone, with the scan and boot-smoke steps actually executed. After the merge, the `deploy-staging.yml` run on the merge commit passes its three Trivy scans, push and deploy (post-merge evidence, recorded on the PR).
**PR sequence:** one PR, no Terraform and no Foundation apply. Not an infra + app mix (`infra/terraform/**` is untouched).

## Self-dry-run findings

- **No workaround inside the TD itself (§4o):** the ignore is the owner-approved temporary boundary, it carries an expiry, and this TD is its removal; the TD's own change is the root-cause fix (the digest bump) plus the deletion.
- **Premises verified before drafting (2026-12-18):** the CVE, its three packages and fixed version (Trivy log of PR #942's failing jobs and of the `main` staging deploy); the newest `node:22-alpine3.25` still at `busybox-1.38.0-r9` (`docker run … apk info -v`); the six `FROM` digests; the two Trivy steps; the precedent TD66 (archived).
- **Open for `/story-discovery`:** whether a fixed image exists on the day; the target may be a newer Alpine minor than 3.25 (then the three Dockerfile comments change too); the `exp:` date needs no extension if the fixed image appears before 2027-01-18.
- **Numbering:** TD73 to TD76 already exist in `archive/td/`, so this is TD77.
