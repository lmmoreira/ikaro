# TD72 — PRE-PUSH-HOOK-MEMORY-CONTENTION

## Status

- **Type**: Technical Debt / Local developer and agent environment (pre-push hook, test tooling)
- **Priority**: Medium (no production risk and never a code failure, but a push whose every test passed fails and has to be repeated; it has happened in four stories and costs a full hook run, about four minutes, each time)
- **Context**: `.githooks/pre-push`, `apps/backend/package.json` (`test:unit`, `test:cov`), `apps/backend/jest.config.ts`, and the docs and skill text that tell people to "check the machine" before a push
- **Created**: 2026-12-03
- **Discovered**: TD70-S00 (PR #879), 2026-12-03. A round-1 fix push failed with 10 Jest workers SIGTERMed while every executed test passed. `/proc/<pid>/cwd` showed a second `git push` from another worktree (the M26-S26 session) running at the same moment, and Claude Code reaped a background watcher for low memory twice.
- **State**: ✅ Done — both stories shipped in one PR, #884 (2026-12-04): Story 0 (the lock, `scripts/pre-push-lock.sh`) and Story 1 (the unit run now uses one Jest worker, measured: median Jest peak 3.2 GB against 5.9 GB, 1.5 times the wall time, and two workers lost a worker to `earlyoom` in one of three runs on an idle host). Owner waived the full `ci:fast` pair from two different worktrees (2026-12-04); the cross-worktree case was run for real with `architecture-check`.
- **Related**: `archive/td/TD70-JEST-NODE-CACHE-OFF-TMPFS.md` (moved the Jest cache off the RAM-backed `/tmp`; this TD is about two hooks running at once), `archive/td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (the integration suite's heap and CI cost; not the pre-push unit run), `docs/CI_TRAPS.md` § Pre-push hook failures (`ci:fast`) (rows describing the symptom), `.claude/commands/pre-pr.md` (the "check the machine" paragraph), `docs/CI_CD_PIPELINE.md` (the pre-push hook paragraph)

## Problem

The pre-push hook runs `pnpm ci:fast` whenever a push changes app code (`.githooks/pre-push`, last line), and `ci:fast` runs the backend unit suite as `NODE_OPTIONS="--max-old-space-size=3072" jest --selectProjects unit --maxWorkers=2` (`apps/backend/package.json:15`). Two workers plus the parent can each grow to about 3 GB. Measured on 2026-12-03 while one hook ran: the two workers held 3.1 GB and 2.9 GB resident (`ps -eo pid,rss`), on a host with 7.9 GB (`free -m`). One hook therefore uses most of the machine, and a second heavy run beside it cannot fit.

The host runs `earlyoom` (`-r 60 -m 5 -s 50 --prefer ^(node|jest|…)$`), which sends SIGTERM to a Jest worker when available RAM is under 5% and free swap under 50% (the log is not readable by the agent's user, so the exact peak is inferred, as in TD70). The result is `Test Suites: N failed … A jest worker process was terminated by another process: signal=SIGTERM` with every executed test green, and a push that did not happen.

The recorded history: M26-S22 (a failed hook, every test green), M26-S27 (748 of 749 suites, a worker killed), and TD70-S00 on 2026-12-03 (attempt 1: 750 of 751 suites, one worker killed, cause not identified; attempt 3: two hooks started in the same minute, PIDs 10356 (this worktree) and 10432 (the M26-S26 worktree) by `/proc/<pid>/cwd`, and the log of the first holds 10 SIGTERMed workers). The integration suite has the same shape and already runs as four shards for it (`docs/CI_TRAPS.md`, TD62).

**Every worktree runs the same hook file.** `git config core.hooksPath` is `/opt/ikaro-base/.githooks`, an absolute path into the main checkout, so a worktree's own `.githooks/` copy is never executed and a change to the hook reaches worktree pushes only once it is on `main` and pulled there. All checkouts of the clone share one git common directory, but `git rev-parse --git-common-dir` only prints it as an absolute path from a linked worktree: from the main checkout it prints `.git`, and from `apps/backend` it prints `../../.git` (measured 2026-12-04, git 2.53.0). A lock path must use `git rev-parse --path-format=absolute --git-common-dir`.

**What exists today is advice, not a guard.** `docs/CI_TRAPS.md` § Pre-push hook failures (`ci:fast`) and `.claude/commands/pre-pr.md` ("Before starting, check the machine") tell a session to `pgrep` for another push or Jest run and wait. That cannot close a race: two sessions that look at the same moment both see an empty machine, and a session started later cannot see one that has not begun its heavy phase (the S26 hook was in `prettier --check` when mine started). Nothing in the repository serializes the hooks (`git grep flock` finds only Terraform and M17 text).

**Not affected, as far as known:** CI (GitHub-hosted runners run one job per VM), and a single session pushing alone.

## Chosen approach (decided with the owner, 2026-12-03)

1. **Serialize the hook first (Story 0).** Wrap the heavy `pnpm ci:fast` call in `flock` on a lock file in the git common directory, so a second push waits for the first instead of running beside it. It costs nothing when one session pushes, needs no change to the suite, and removes the cause of every failure above that came from two runs at once. The kernel releases a `flock` when the last process holding the locked descriptor exits, so a dead push never leaves a stale lock; a child the command spawned that outlives it keeps the lock until it ends, which is correct because that child is still using the memory.
2. **Measure before changing the suite (Story 1).** Compare `--maxWorkers=1` and `2`, and per-worker memory (the unit project keeps the type-aware ts-jest compile, so each worker holds a whole TypeScript program), with the host quiet, and change the setting only if the numbers justify it.

Rejected, with reasons:

- **`--maxWorkers=1` now.** Slower on every push to partly fix a problem that exists only when two sessions push together: one hook would still hold about 3.5 GB, so two together (about 7 GB) would still be marginal on a 7.9 GB host.
- **`--no-verify` or skipping the unit leg.** Forbidden (CLAUDE.md §0) and it removes the check.
- **More documentation.** The advice already exists and cannot close a race.

## Stories

### Story 0 — Serialize the pre-push `ci:fast` across worktrees 🔴 ✅ Done

**Agent:** devops
**Complexity:** S
**Docs to load:** `docs/CI_TRAPS.md` § Pre-push hook failures (`ci:fast`), `docs/CI_CD_PIPELINE.md` (the paragraph on `git push` and the `ci:fast` hook), `.claude/commands/pre-pr.md` (the "check the machine" paragraph), `docs/ENGINEERING_RULES_INFRA.md`, `docs/CODE_STANDARDS.md`
**Dependencies:** none
**Pattern:** plain composition: the existing hook's last line runs under an advisory file lock (`flock`) in the git common directory. Force: two heavy `ci:fast` runs at once exceed the host's RAM and earlyoom kills workers; a kernel-released lock cannot go stale.

**Discovered:** 2026-12-03, TD70-S00 (PR #879): a push failed with 10 SIGTERMed workers while another worktree's hook ran.
**Root cause:** nothing orders two pre-push hooks. `.githooks/pre-push` runs `pnpm ci:fast` directly, and `ci:fast` runs the backend unit suite with two workers of up to 3 GB each (`apps/backend/package.json:15`).

**Description:**
Make a second pre-push hook wait for the first.

1. **The lock.** `scripts/pre-push-lock.sh <command…>` opens `"$(git rev-parse --path-format=absolute --git-common-dir)/ikaro-pre-push.lock"` on a file descriptor, takes the lock, and then `exec`s the command, so the lock lives as long as any process holding the descriptor. When the lock is held it prints one line saying it is waiting for another push's checks, then blocks until it is free (no limit; Ctrl-C ends the wait and a canceled waiter never starts its command).
2. **What is locked.** Both hook branches run through the script: `pnpm ci:fast` and the docs/tooling branch's `pnpm architecture-check` (measured 2026-12-04: peak 2,644,776 kB resident, 57 s, on a quiet host, so one docs-only push beside a `ci:fast` would exceed 7.9 GB).
3. **Where it lives and how the hook finds it.** In the script, not inline: it is the shape of `scripts/pr-round-status.sh` (script, `node --test` spec, root `*:test` script, `pr-quality.yml` step), it can be reused for another heavy command, and the spec tests it without git's pre-push stdin protocol. The hook calls it as `bash "$(dirname "$0")/../scripts/pre-push-lock.sh" <command>`, never through the cwd: every worktree runs the main checkout's hook file (`core.hooksPath` is `/opt/ikaro-base/.githooks`), and a worktree created before this merges has no copy of the script.
4. **Degraded and failing cases.** `flock` not installed (stock macOS, probably Git Bash): print a warning and run the command unlocked. `flock` installed but the lock cannot be opened or its directory cannot be resolved: reject the push with a diagnostic (a fault on a host that has the tool loses the protection silently otherwise). A `flock` error other than contention is the same fault, never a reason to wait or to proceed. The conflict exit code of the non-blocking attempt is its own value, so contention is told apart from any other error.
5. **Docs.** `docs/CI_TRAPS.md` § Pre-push hook failures (`ci:fast`) (the rows that prescribe `pgrep` and waiting, and the port-14443 row that blames another session's pre-push hook) and `.claude/commands/pre-pr.md` ("check the machine") say the hooks queue now and that a heavy run that is not the hook (an integration shard, a review, local Playwright) is still the contributor's to check; `docs/CI_CD_PIPELINE.md` says the hook is serialized. Regenerate the `.agents/skills/pre-pr/SKILL.md` mirror with `bash scripts/codex-skill.sh` in the same commit.

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none. No new variable; the lock file lives in the git directory and is never committed.

**Files to create/modify (locked 2026-12-04):**
- create `scripts/pre-push-lock.sh`, `scripts/pre-push-lock.spec.cjs`
- modify `.githooks/pre-push` (both branches through the script; header comment), `package.json` (root script `pre-push-lock:test` = `node --test scripts/pre-push-lock.spec.cjs`), `.github/workflows/pr-quality.yml` (one step after `jest-cache-directory:test`, with a comment)
- modify `docs/CI_TRAPS.md` (the `Test Suites: N failed … SIGTERM` row and the port-14443 row, plus a sentence under the § Pre-push hook failures (`ci:fast`) heading if the rows need it), `docs/CI_CD_PIPELINE.md` (§ Local pre-push validation), `.claude/commands/pre-pr.md` (Step 4 "check the machine") and regenerate `.agents/skills/pre-pr/SKILL.md` with `bash scripts/codex-skill.sh` (every other mirror is byte-identical today, so `git status` must show only `pre-pr` changed)
- verify-only: `.copilot/context.md` §0 (its text stays true; editing it triggers the section budgets and the scenario eval), `.claude/commands/implement-story.md` Step 4, `docs/ENGINEERING_RULES_TESTING.md` (Story 1 owns the worker-count table)

**Acceptance criteria — product:**
- [x] Two pushes with app changes started at the same moment from two different worktrees run `ci:fast` one after the other; neither loses a Jest worker to SIGTERM, and the second prints that it is waiting.
  - **Owner decision, 2026-12-04 (PR #884):** the real run with a full `ci:fast` in both hooks was done from one worktree (two pushes started together, one after the other, waiting line printed, no worker kill, lock free after both and after a single push), and the cross-worktree case was run for real with `architecture-check` in both hooks, from a worktree and the main checkout. The full `ci:fast` pair from two different worktrees was waived: it needs a second worktree with its own install and about 25 more minutes of exclusive host time, and the lock is one file in the shared repository directory that every worktree resolves identically (`scripts/pre-push-lock.spec.cjs`, the repo root, a subfolder and a linked worktree share one lock).
- [x] A push whose process tree is killed while holding the lock leaves nothing behind: the next push starts at once. A child that outlives its parent keeps the lock until it ends (the memory is still in use).
- [x] A single push behaves and costs exactly what it does today, and prints nothing extra.
- [x] A docs/tooling-only push runs `architecture-check` under the same lock and waits like any other push.
- [x] `flock` not installed: the push prints a warning and runs unlocked. `flock` installed but the lock cannot be opened: the push is rejected with a diagnostic.
- [x] No doc or skill text tells a contributor to `pgrep` and wait as the only protection against two hooks.

**Acceptance criteria — technical:** (every scenario is a `node:test` of real processes in `scripts/pre-push-lock.spec.cjs`; each fails if the named production line is removed)
- Unit, wrapper:
  - an uncontended run executes the command, passes its stdout and prints no waiting line
  - exit statuses 0, 1, 7 and 99 come back unchanged (99 pins that the lock never uses its own exit code for the command)
  - a second invocation started while the first holds the lock does not start its command until the first ends (order log) and prints exactly one waiting line
  - three waiters at once never overlap (concurrent-command counter stays at 1)
  - the repo root, a subfolder and a linked worktree of one repo (`git init` + `git worktree add` in a temp dir) contend on one lock
  - SIGKILL of the holder's whole process group lets the next invocation start without waiting
  - SIGKILL of only the command while a child it spawned survives keeps the lock held until the child ends
  - a waiter canceled with SIGTERM or SIGINT never starts its command
  - `flock` absent from `PATH`: one warning, the command runs, its status passes through
  - lock file cannot be opened (a directory at the lock-file path, deterministic for a privileged user): a diagnostic and a non-zero exit, the command never runs
  - a `flock` error that is not contention is not treated as contention (no wait, no unlocked run)
  - arguments with spaces, quotes and `$` reach the command unchanged
- Unit, hook glue (the real `.githooks/pre-push` copied into a temp tree with a fake `pnpm` on `PATH`, real git stdin lines for real commits):
  - a commit changing `apps/x.ts`: the fake receives `ci:fast`, under the lock (two hooks started together run it one after the other)
  - a commit changing only a markdown file: the fake receives `architecture-check` and the skip line is printed, under the lock
  - one app hook and one docs-only hook started together share one lock (never run together)
  - the fake exits 3: the hook exits non-zero
  - the hook invoked by absolute path from a cwd that is another worktree without `scripts/pre-push-lock.sh` still finds the script
- Integration: n/a (tooling, no database).
- Tenant isolation: n/a (no tenant data).
- Verification run (named, results in the PR body): with the change on a branch, push for real, through the changed hook (`git -c core.hooksPath=<worktree>/.githooks push`), from two worktrees at once to a throwaway bare repository in the scratchpad (never `origin`), with app code in each diff so `ci:fast` runs. Record the order, the waiting line, both exit statuses and `free -m` at the heavy phase of each; check the lock is free only after both have finished (a second holder may legitimately take it first); then one extra single push alone, followed at once by `flock -n <lock> true`, proves the real `ci:fast` leaves no process holding the descriptor.
- E2E: none: covered by the verification run above.
- [x] `pnpm architecture-check` clean (including `doc-link-integrity` for the edited docs), `.agents` mirror regenerated, `pnpm pre-push-lock:test` green locally and as the new `pr-quality.yml` step on the PR.
- [x] Coverage ≥80% on changed code (n/a for the `.sh`/`.cjs` tooling, which Sonar does not instrument; recorded, not skipped)
- [x] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-04):**
- **Pattern:** none beyond plain composition: a wrapper script that holds an advisory file lock for the life of the wrapped command. Force: two heavy hook runs at once exceed the 7.9 GB host and `earlyoom` SIGTERMs Jest workers.
- **Decisions:** 1. Lock both hook branches → yes (decided by: user; evidence: `architecture-check` peak 2.6 GB, 57 s). 2. Logic in a tested wrapper script, not inline or a Node wrapper → yes (user; evidence: `scripts/pr-round-status.sh` precedent). 3. Wait limit → none, Ctrl-C ends the wait (user). 4. `flock` missing → warn and run unlocked; lock unopenable or unresolvable → reject with a diagnostic (user; the reject half was the reviewer's recommendation). 5. Lock path from `git rev-parse --path-format=absolute --git-common-dir`, the plain form is relative from the main checkout (evidence: measured). 6. Descriptor lock then `exec "$@"`, not `flock <file> <cmd>`, no `-o`, no `-E` for the command: SIGTERM to `flock` leaves its child running, and its conflict code collides with a command that exits 99; without `-o` the lock outlives a killed wrapper while a child still holds the descriptor (evidence: prototype runs, 2026-12-04). 7. The hook finds the script through `dirname "$0"`, never the cwd (evidence: `core.hooksPath` is `/opt/ikaro-base/.githooks`).
- **Design review:** `scripts/pre-push-lock.sh`: no port (a process wrapper); degraded mode (no `flock`) is the second path; called only by `.githooks/pre-push`; likely next changes: serialize another heavy local command (a lock-name argument plus the caller, 2 files), add a wait limit (one `flock -w` flag plus a spec row, 2 files); not a hot path.
- **Out of scope / Non-goals:** Story 1 (worker count); serializing non-hook heavy runs (integration shards, `/pre-pr`, Playwright, a review); `.copilot/context.md`; packaging `flock` for macOS or Windows; showing who holds the lock.
- **Independent review:** Codex (independent), 1 round, VERDICT `BLOCKED_NEEDS_DECISION` (0 Critical, 4 Important, 1 Minor, 1 question added); all five findings accepted and reflected above (hook-level verification, release checked after the queue drains, waiter cancellation and mixed-branch and deterministic open-failure scenarios, the unopenable-lock decision, TD narrative corrected); the four design questions went to the user. The reviewer could not re-run the measurements, so they are marked unverified by it and verified by the author on 2026-12-04.
- **Not verified:** `flock` behaviour on macOS and Git for Windows (not installed here; the warning path is spec'd instead); that a full real `ci:fast` leaves no process holding the descriptor (the verification run proves it); a real two-worktree run through the hook (after implementation). The pre-push hook that runs for this story's own push is the old one: root `package.json` is outside the hook's `skip_pattern`, so that push runs `ci:fast` without the lock.

### Story 1 — Measure 1 vs 2 Jest workers and per-worker memory, then decide ⚪ ✅ Done

> **Scope change (owner decision, 2026-12-04):** this story ships in Story 0's PR (#884), not separately. The first real `ci:fast` run in that PR showed one hook alone taking the host to 7.1 GB used (Jest 5.9 GB) and being reaped. Measured as specified here (three alternating pairs, quiet host): `--maxWorkers=2` lost a worker to `earlyoom` in one of three runs with no second hook; `--maxWorkers=1` never did, at a median 3.2 GB Jest peak and 1.5 times the wall time, which meets the proposed threshold. `test:unit` is now `--maxWorkers=1`; `test:cov` is unchanged. The table and decision are in `docs/ENGINEERING_RULES_TESTING.md`. `workerIdleMemoryLimit` was measured three times and not adopted (same memory as one worker, 1.5 times slower). Coverage with 1 and 2 workers matches (one branch of 9,254 differs). Step 2 (`--logHeapUsage` per suite) was not run: the decision did not need it.

**Agent:** devops
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit is unrelated to actual host/container RAM — a Jest OOM kill on a host with plenty of free memory is the default ceiling, not a leak, `docs/CI_TRAPS.md` (the `isolatedModules` coverage row for the unit project), `archive/td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (its measurement protocol, reused here), `docs/CODE_STANDARDS.md`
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
- [x] The measured table (three pairs per setting, medians, every raw number) is in the PR body and in the doc.
- [x] The decision is recorded with its reason, including "no change".

**Acceptance criteria — technical:**
- Unit: none unless a script helper is added (then it gets its own spec).
- Integration: n/a.
- Tenant isolation: n/a.
- E2E: none: covered by the measurement protocol.
- [x] If a setting changes: the unit suite still runs the same specs and the coverage figures are unchanged (statements, branches, functions, lines), compared before and after.
- [x] `pnpm architecture-check` clean, `tsc --noEmit` clean, lint clean.
