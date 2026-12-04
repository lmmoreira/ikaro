# TD72 — PRE-PUSH-HOOK-MEMORY-CONTENTION

## Status

- **Type**: Technical Debt / Local developer and agent environment (pre-push hook, test tooling)
- **Priority**: Medium (no production risk and never a code failure, but a push whose every test passed fails and has to be repeated; it has happened in four stories and costs a full hook run, about four minutes, each time)
- **Context**: `.githooks/pre-push`, `apps/backend/package.json` (`test:unit`, `test:cov`), `apps/backend/jest.config.ts`, and the docs and skill text that tell people to "check the machine" before a push
- **Created**: 2026-12-03
- **Discovered**: TD70-S00 (PR #879), 2026-12-03. A round-1 fix push failed with 10 Jest workers SIGTERMed while every executed test passed. `/proc/<pid>/cwd` showed a second `git push` from another worktree (the M26-S26 session) running at the same moment, and Claude Code reaped a background watcher for low memory twice.
- **State**: Open — two stories, delivered in the same PR as TD70-S00 (owner decision, 2026-12-03); each begins with `/story-discovery`. Story 0 first.
- **Related**: `archive/td/TD70-JEST-NODE-CACHE-OFF-TMPFS.md` (moved the Jest cache off the RAM-backed `/tmp`; this TD is about two hooks running at once), `td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (the integration suite's heap and CI cost; not the pre-push unit run), `docs/CI_TRAPS.md` § Pre-push hook failures (`ci:fast`) (rows describing the symptom), `.claude/commands/pre-pr.md` (the "check the machine" paragraph), `docs/CI_CD_PIPELINE.md` (the pre-push hook paragraph)

## Problem

The pre-push hook runs `pnpm ci:fast` whenever a push changes app code (`.githooks/pre-push`, last line), and `ci:fast` runs the backend unit suite as `NODE_OPTIONS="--max-old-space-size=3072" jest --selectProjects unit --maxWorkers=2` (`apps/backend/package.json:15`). Two workers plus the parent can each grow to about 3 GB. Measured on 2026-12-03 while one hook ran: the two workers held 3.1 GB and 2.9 GB resident (`ps -eo pid,rss`), on a host with 7.9 GB (`free -m`). One hook therefore uses most of the machine, and a second heavy run beside it cannot fit.

The host runs `earlyoom` (`-r 60 -m 5 -s 50 --prefer ^(node|jest|…)$`), which sends SIGTERM to a Jest worker when available RAM is under 5% and free swap under 50% (the log is not readable by the agent's user, so the exact peak is inferred, as in TD70). The result is `Test Suites: N failed … A jest worker process was terminated by another process: signal=SIGTERM` with every executed test green, and a push that did not happen.

The recorded history: M26-S22 (a failed hook, every test green), M26-S27 (748 of 749 suites, a worker killed), and TD70-S00 on 2026-12-03 (attempt 1: 750 of 751 suites, one worker killed, cause not identified; attempt 3: two hooks started in the same minute, PIDs 10356 (this worktree) and 10432 (the M26-S26 worktree) by `/proc/<pid>/cwd`, and the log of the first holds 10 SIGTERMed workers). The integration suite has the same shape and already runs as four shards for it (`docs/CI_TRAPS.md`, TD62).

**Every worktree runs the same hook file.** `git config core.hooksPath` is `/opt/ikaro-base/.githooks`, an absolute path into the main checkout, so a worktree's own `.githooks/` copy is never executed and a change to the hook reaches worktree pushes only once it is on `main` and pulled there. `git rev-parse --git-common-dir` returns the same `/opt/ikaro-base/.git` from the main checkout and from any worktree.

**What exists today is advice, not a guard.** `docs/CI_TRAPS.md` § Pre-push hook failures (`ci:fast`) and `.claude/commands/pre-pr.md` ("Before starting, check the machine") tell a session to `pgrep` for another push or Jest run and wait. That cannot close a race: two sessions that look at the same moment both see an empty machine, and a session started later cannot see one that has not begun its heavy phase (the S26 hook was in `prettier --check` when mine started). Nothing in the repository serializes the hooks (`git grep flock` finds only Terraform and M17 text).

**Not affected, as far as known:** CI (GitHub-hosted runners run one job per VM), and a single session pushing alone.

## Chosen approach (decided with the owner, 2026-12-03)

1. **Serialize the hook first (Story 0).** Wrap the heavy `pnpm ci:fast` call in `flock` on a lock file in the git common directory, so a second push waits for the first instead of running beside it. It costs nothing when one session pushes, needs no change to the suite, and removes the cause of every failure above that came from two runs at once. `flock` is released by the kernel when its holder exits or is killed, so a dead push never leaves a stale lock.
2. **Measure before changing the suite (Story 1).** Compare `--maxWorkers=1` and `2`, and per-worker memory (the unit project keeps the type-aware ts-jest compile, so each worker holds a whole TypeScript program), with the host quiet, and change the setting only if the numbers justify it.

Rejected, with reasons:

- **`--maxWorkers=1` now.** Slower on every push to partly fix a problem that exists only when two sessions push together: one hook would still hold about 3.5 GB, so two together (about 7 GB) would still be marginal on a 7.9 GB host.
- **`--no-verify` or skipping the unit leg.** Forbidden (CLAUDE.md §0) and it removes the check.
- **More documentation.** The advice already exists and cannot close a race.

## Stories

### Story 0 — Serialize the pre-push `ci:fast` across worktrees 🔴

**Agent:** devops
**Complexity:** S
**Docs to load:** `docs/CI_TRAPS.md` § Pre-push hook failures (`ci:fast`), `docs/CI_CD_PIPELINE.md` (the paragraph on `git push` and the `ci:fast` hook), `.claude/commands/pre-pr.md` (the "check the machine" paragraph), `docs/ENGINEERING_RULES_INFRA.md`, `docs/CODE_STANDARDS.md`
**Dependencies:** none
**Pattern:** plain composition: the existing hook's last line runs under an advisory file lock (`flock`) in the git common directory. Force: two heavy `ci:fast` runs at once exceed the host's RAM and earlyoom kills workers; a kernel-released lock cannot go stale.

**Discovered:** 2026-12-03, TD70-S00 (PR #879): a push failed with 10 SIGTERMed workers while another worktree's hook ran.
**Root cause:** nothing orders two pre-push hooks. `.githooks/pre-push` runs `pnpm ci:fast` directly, and `ci:fast` runs the backend unit suite with two workers of up to 3 GB each (`apps/backend/package.json:15`).

**Description:**
Make a second pre-push hook wait for the first.

1. **The lock.** In `.githooks/pre-push`, the last line `pnpm ci:fast` runs under `flock` on `"$(git rev-parse --git-common-dir)/ikaro-pre-push.lock"` (absolute from any worktree, shared by all of them). When the lock is held the hook prints one line saying it is waiting for another push's checks, then blocks until it is free.
2. **What is locked.** Only the heavy leg (`ci:fast`). The docs and tooling branch that runs `pnpm architecture-check` alone is decided at discovery (that script runs with a 4096 MB heap ceiling, `packages/architecture-check/package.json` `check`, so its real peak must be measured before it is left outside the lock).
3. **Discovery decisions, each with a recommendation:** where the logic lives (inline in the hook, or a small tested script the hook calls, `scripts/` already holds `node --test` specs of shell scripts such as `scripts/pr-round-status.spec.cjs`); what the hook does when `flock` is not installed (the host is Linux; a contributor on macOS has none) — fail open with a warning is the recommendation, never a silent skip; whether the wait has a limit; and how the change is verified, given that worktree pushes run the main checkout's hook file (`git -c core.hooksPath=<worktree>/.githooks push` or running the hook script directly from two worktrees).
4. **Docs.** `docs/CI_TRAPS.md` § Pre-push hook failures (`ci:fast`) (the rows that prescribe `pgrep` and waiting) and `.claude/commands/pre-pr.md` ("check the machine") say the hooks queue now and that a heavy run that is not the hook (an integration shard, a review, local Playwright) is still the contributor's to check; `docs/CI_CD_PIPELINE.md` says the hook is serialized. Regenerate the `.agents/skills/pre-pr/SKILL.md` mirror with `bash scripts/codex-skill.sh` in the same commit.

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none. No new variable; the lock file lives in the git directory and is never committed.

**Files to create/modify:** locked at `/story-discovery`. Candidates: `.githooks/pre-push` (modify), a tested wrapper under `scripts/` with its `node --test` spec and a root `package.json` script plus a `pr-quality.yml` step if one is added, `docs/CI_TRAPS.md`, `docs/CI_CD_PIPELINE.md`, `.claude/commands/pre-pr.md` and its `.agents/skills/pre-pr/SKILL.md` mirror.

**Acceptance criteria — product:**
- [ ] Two pushes with app changes started at the same moment from two different worktrees run `ci:fast` one after the other; neither loses a Jest worker to SIGTERM, and the second prints that it is waiting.
- [ ] A push that is killed while holding the lock leaves nothing behind: the next push starts at once.
- [ ] A single push behaves and costs exactly what it does today.
- [ ] A docs/tooling-only push is unchanged unless discovery decides to lock it (then it waits like any other).
- [ ] No doc or skill text tells a contributor to `pgrep` and wait as the only protection against two hooks.

**Acceptance criteria — technical:**
- Unit: a spec of the lock wrapper (or hook script) that runs two real processes: the second does not start its command before the first ends; the exit status of the wrapped command is returned unchanged for 0 and non-zero; killing the holder with SIGKILL frees the lock; a missing `flock` follows the decided path. Named scenarios are fixed at discovery.
- Integration: n/a (tooling, no database).
- Tenant isolation: n/a (no tenant data).
- Verification run (named, results in the PR body): start the hook from two worktrees at once (two terminals or two background jobs) and record the order, the wait line and both exit statuses; record `free -m` at the heavy phase of each.
- E2E: none: covered by the verification run above.
- [ ] `pnpm architecture-check` clean (including `doc-link-integrity` for the edited docs), `.agents` mirror regenerated.
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

### Story 1 — Measure 1 vs 2 Jest workers and per-worker memory, then decide ⚪

**Agent:** devops
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit is unrelated to actual host/container RAM — a Jest OOM kill on a host with plenty of free memory is the default ceiling, not a leak, `docs/CI_TRAPS.md` (the `isolatedModules` coverage row for the unit project), `td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (its measurement protocol, reused here), `docs/CODE_STANDARDS.md`
**Dependencies:** Story 0 (soft: with the hooks serialized, a measurement run is not disturbed by another session's hook)
**Pattern:** plain measurement with a recorded decision; no new mechanism unless the numbers justify one.

**Description:**
Decide with numbers, not by taste, whether the unit run's own footprint should change.

1. **Measure** the backend unit suite (`pnpm --filter @ikaro/backend test:unit`) on a quiet host (`pgrep -af "jest|git push|codex"` empty, `free -m` recorded): `--maxWorkers=2` (today) against `--maxWorkers=1`, and `--maxWorkers=2` with Jest's `workerIdleMemoryLimit` (a worker that has grown past the limit is restarted between suites). A and B alternate (ABAB), three pairs, the median is the figure. Per run record: wall time, peak resident memory of the parent plus workers (sampled with `ps` every 2 s), and any SIGTERM.
2. **Find what the workers retain.** `--logHeapUsage` for the heaviest suites. The unit project keeps the type-aware ts-jest compile on purpose (`apps/backend/jest.config.ts`: `typedTransform`, because the per-file compile distorts branch coverage, `docs/CI_TRAPS.md`), so the per-worker TypeScript program is a known cost and not a defect; the question is whether the limit setting or a worker count trades it for time acceptably.
3. **Decide and record.** Change `test:unit` (the script the hook runs) only if the numbers meet a threshold fixed at discovery (proposed: single-hook peak under about 4 GB at no more than 1.5 times the wall time). `test:cov`, which CI runs, is changed only if the data shows the same gain there and CI wall time stays acceptable. Record the table, the decision and the reason in `docs/ENGINEERING_RULES_TESTING.md` next to § Node's default V8 heap limit…, whichever the outcome (keeping 2 workers with the lock is a valid result).

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:** `docs/ENGINEERING_RULES_TESTING.md` (modify: the table and the decision); `apps/backend/package.json` and possibly `apps/backend/jest.config.ts` (modify only if the decision changes a setting).

**Acceptance criteria — product:**
- [ ] The measured table (three pairs per setting, medians, every raw number) is in the PR body and in the doc.
- [ ] The decision is recorded with its reason, including "no change".

**Acceptance criteria — technical:**
- Unit: none unless a script helper is added (then it gets its own spec).
- Integration: n/a.
- Tenant isolation: n/a.
- E2E: none: covered by the measurement protocol.
- [ ] If a setting changes: the unit suite still runs the same specs and the coverage figures are unchanged (statements, branches, functions, lines), compared before and after.
- [ ] `pnpm architecture-check` clean, `tsc --noEmit` clean, lint clean.
