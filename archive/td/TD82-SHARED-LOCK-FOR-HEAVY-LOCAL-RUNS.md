# TD82 - One lock for heavy local runs, and related-only local testing

## Status
- **Type**: Technical Debt / Developer Tooling
- **Priority**: Medium (no production impact; parallel sessions cost failed pushes, killed test runs and destroyed local stacks)
- **Context**: `scripts/`, `.githooks/`, `docker/`, backend and BFF Jest setup, Playwright config, `.claude/commands/`, `docs/`
- **Created**: 2026-12-29
- **Discovered**: request to make local e2e wait for other sessions; picks up what `archive/td/TD72-PRE-PUSH-HOOK-MEMORY-CONTENTION.md` left out of scope
- **Decision status**: story by story, in order 1, 2, 3; complete: TD82-S01 (PR #1011), TD82-S02 (PR #1015), TD82-S03 (PR #1016)
- **Related**: `archive/td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (suite memory and CI time, not local locking)

## Problem
Only the pre-push hook is locked (`scripts/pre-push-lock.sh:53`, one lock per clone). `pnpm ci:fast` run by hand and integration runs take no lock (`.claude/commands/pre-pr.md:181`), and parallel heavy runs have made earlyoom SIGTERM Jest workers (same paragraph). The e2e stack has fixed container names and ports, shares the dev database volume, and `scripts/infra-e2e.sh` removes whatever stack exists, so one worktree's run can destroy another's. Teardown after e2e is an instruction, not enforced (`docs/TESTING_STRATEGY.md` § Running Playwright locally). `pre-pr.md:183-201` and `implement-story.md:68` can run full integration suites locally.

## Chosen approach (decided with the user while drafting, 2026-12-29; story-discovery has not run)
- One set of lock slots per developer under `~/.cache/ikaro/` (`IKARO_LOCK_SLOTS`, default 1), for `ci:fast`, architecture-check on docs-only pushes, integration and e2e. No manual acquire or release.
- `pnpm local:int` and `pnpm local:e2e` are the local entry points. No escape hatch for running integration or Playwright directly outside CI.
- Locally only related specs. CI runs the full suites when its app filter matches (`.github/workflows/pr-tests.yml:40-56`); a change outside that filter is proven by the story's live check.
- E2E has its own compose project and volume, runs from any checkout, and removes every app, container, network and volume it created.
- Ubuntu only: `flock` is required, with no fallback. The time limit is the lock script's own watchdog, not `timeout`.
- The guards protect against accidents; they are not bypass-proof (see Story 1).
- Everything that becomes stale is removed, so no agent is misled.
- Time limits: 30 minutes for push and integration, 60 for e2e, adjustable.
- New `LOCAL_RUN_LOCK.md` doc; no new skill.
- Not covered: two OS users on one machine.

```mermaid
graph TD
  S1[Story 1: lock + local:int] --> S2[Story 2: local:e2e] --> S3[Story 3: lock doc]
```
Each story updates the instructions its own guard would otherwise break, with the stale-reference sweep of `docs/DEFINITION_OF_DONE.md`.

### TD82-S01 — Shared lock, push hook and `local:int` ✅ Done

**Agent:** devops
**Complexity:** M
**Docs to load:** `docs/TESTING_STRATEGY.md` § Test Parallelism; `docs/ENGINEERING_RULES_TESTING.md` (heap and host RAM); `docs/CI_CD_PIPELINE.md`; `docs/CI_TRAPS.md` (killed-run rows)
**Dependencies:** none
**Pattern:** wrapper script around a command holding an advisory `flock` on an inherited descriptor (the existing lock, generalised)

**Description:** `scripts/pre-push-lock.sh` becomes `scripts/heavy-lock.sh <label> <command...>`. There are `IKARO_LOCK_SLOTS` lock files, `$IKARO_LOCK_DIR/heavy-<n>.lock` (default 1 slot, default directory `~/.cache/ikaro`; the directory override keeps specs off the real locks). A run takes the first free slot; with none free it retries every few seconds, so waiting is not first-come first-served. A value that is not a positive integer is an error, for the slot count and for the time limit (seconds, default 1800). Raise the slots only after trying it on the machine: slots count jobs, not memory. Wherever this text says "the lock", it means the run's slot. The holder writes its PID, process start time, worktree, label and start time into the file; a waiter prints the holders of all busy slots, and `pnpm lock:status` shows every slot. `IKARO_LOCK_NO_WAIT=1` exits 75 at once. Cancelling a waiting run never starts its command.

**Supervision:** the script stays alive as the holder. It runs the command in its own process group (`set -m`), forwards INT and TERM to the group, and runs its own watchdog: TERM, then KILL. The command cannot read a terminal. The limit belongs to each locked command, so a script that chains several is not locked as a whole. When the command exits, the supervisor ends whatever is left in the group before releasing the slot, because Node closes the lock descriptor in its children (found in PR review, decided by the user 2026-12-29). Accepted limits: a process that detaches itself (`setsid`) escapes the group; after a `kill -9` of the supervisor the watchdog is lost and the slot stays held only while a process that still has the descriptor lives, so a Node child that survives a kill of the supervisor and of `pnpm` does not hold it. Signalling only the `pnpm` PID does not reach the script.

**Ownership:** a run owns the lock when the lock is held and the recorded holder (PID and start time) is its own ancestor process. Nested calls and the Jest guards use that one test (`heavy-lock.sh --owns`).

**Entry points:** the root `ci:fast` script takes the lock itself, and the hook's call nests. `pnpm local:int backend [jest args]` runs `test:integration:main` and `:gcs` with those args (each keeps its Node options). It lists the matching specs first, so a Jest failure is never read as "no match"; it tolerates no match in one project, fails if neither matches and returns the first non-zero exit. `pnpm local:int bff [jest args]` runs component specs. With no arguments it prints usage and runs nothing; `--all` runs the whole suite.

**Guard:** one shared `scripts/heavy-lock-guard.cjs` (with `.d.cts`, like `jest-cache-directory.cjs`), called by the backend `integration-global-setup.ts` before any container starts, and by a BFF `setupFilesAfterEnv` file that acts only on `*.component.spec.ts` (`app.module.component.spec.ts` included). It refuses a run that does not own the lock, naming `pnpm local:int`, and is skipped only when `GITHUB_ACTIONS` is exactly `true`. Unit runs and `jest --showConfig` keep working. This stops accidents only: the variable can be set by hand, and a different `IKARO_LOCK_DIR` or slot count weakens coordination.

**Removal of what becomes stale:** the root scripts `ci:integration`, `ci:full` and `ci:local`, `scripts/ci-local.sh` and the backend script `test:integration` are deleted (CI keeps `test:integration:report`; `local:int` uses `:main` and `:gcs`). The backend and BFF `test` scripts become the unit run, so `pnpm test` keeps working. Every comment, message and doc that names a removed command is updated. The finished-milestone records (M00, M01) keep their text and gain a note that the commands were removed.

**Agent instructions:** `/pre-pr` Step 4 loses its run-all rule and four-shard recipe: it runs related specs through `local:int`, BFF included; when "related" is about 60% or more of the suite it runs the specs the story's test plan names and leaves the rest to CI; the PR body says what ran. `/implement-story` drops `ci:local`, its direct integration `npx jest` command and its old per-clone lock text (Dockerfile changes: build and scan that image; `infra/`: Terraform and Checkov checks).

**Parallel backend runs:** the integration setup started the storage emulator on the fixed port 14443, so with 2 slots the second backend run failed. It now picks a free port (found in a live test with 2 slots, fixed in this story on the user's request, 2026-12-29).

**Rollout:** every worktree runs the main checkout's hook, so all switch once `main` is pulled. A separate clone that has not pulled keeps the old per-clone lock.

New migration / i18n keys / feature flags: none. Env vars: `IKARO_LOCK_DIR`, `IKARO_LOCK_SLOTS`, `IKARO_LOCK_NO_WAIT`, `IKARO_LOCK_TIMEOUT`. One PR, no infrastructure.

**Files to create/modify:**
- Create: `scripts/heavy-lock-guard.cjs`, `.d.cts`, `.spec.cjs`; `scripts/local-int.sh`, `scripts/local-int.spec.cjs`; a component setup file under `apps/bff/src/test/`
- Rename and modify: `scripts/pre-push-lock.sh` to `scripts/heavy-lock.sh`, `scripts/pre-push-lock.spec.cjs` to `scripts/heavy-lock.spec.cjs` (the missing-`flock` case becomes fail-closed)
- Delete: `scripts/ci-local.sh`
- Scripts and CI: `.githooks/pre-push` (call and the `ci:integration` comment), `package.json`, `apps/backend/package.json`, `apps/bff/package.json`, `.github/workflows/pr-quality.yml` (runs the specs, building the packages the real Jest cases need), `.github/workflows/pr-tests.yml` (comment), `scripts/integration-run.cjs` and `.spec.cjs`
- Test setup: `apps/backend/src/test/integration-global-setup.ts`, `integration-run-guard.ts` and `.spec.ts`, `test-datasource.ts`, `utils/platform-integration-app.spec.ts`, `apps/backend/jest.config.ts` (comment), `apps/bff/jest.config.ts`
- Instructions: `.claude/commands/pre-pr.md`, `implement-story.md` and their `.agents/skills/*/SKILL.md` mirrors (`scripts/codex-skill.sh`)
- Docs: `docs/CI_CD_PIPELINE.md`, `CI_TRAPS.md` (including :108, :144, :383, :395-396), `TESTING_STRATEGY.md`, `ENGINEERING_RULES_TESTING.md` (including :225, :442), `DEFINITION_OF_DONE.md`, `REPOSITORY_STRUCTURE.md`, `README.md`, `packages/hotsite-templates/README.md`, `plan/M00-MONOREPO-FOUNDATION_IMPLEMENTATION_DETAILS_IA.md`, `plan/M01-CI-QUALITY-GATES_IMPLEMENTATION_DETAILS_IA.md`, `plan/M01-CI-QUALITY-GATES_IMPLEMENTATION_DETAILS_DEVELOPER.md`
- Verify only: `.vscode/settings.json` (already calls `test`)

**Acceptance criteria — product:**
- [ ] With the default of 1 slot, while one worktree or clone runs a heavy job, a second waits and says who holds the lock.
- [ ] With N slots, N heavy jobs run together and the next one waits.
- [ ] A killed run frees the lock, once its processes are gone, with no manual step.
- [ ] A direct integration run outside GitHub Actions is refused with the command to use; CI is unaffected.
- [ ] Agent instructions never ask for a full integration suite locally, and nothing names a removed command as usable.

**Acceptance criteria — technical:**
- Unit (`node --test`, real processes), `scripts/heavy-lock.spec.cjs`:
  - [ ] two clones and a worktree share one lock; a run labelled `ci:fast` waits like a push
  - [ ] a waiter prints PID, worktree, label and start time of every busy slot; no-wait exits 75 without running the command
  - [ ] 1 slot by default; with 2, two run, a third waits and takes whichever frees first
  - [ ] a slot count or time limit of 0, -1 or text errors without running the command
  - [ ] a nested call does not block and takes no second slot
  - [ ] `--owns` is true for a descendant; false with the lock free, under another holder, and for a stale record with a reused PID
  - [ ] a surviving child keeps the lock of a killed supervisor; after it dies the waiter starts
  - [ ] a child left behind by a command that exited, shell or Node, is ended before the slot is released
  - [ ] the time limit ends a command and grandchild that ignore SIGTERM, and no unrelated process
  - [ ] group TERM and group INT through `pnpm run` end the whole tree and free the lock
  - [ ] a killed supervisor leaves the slot held while its command lives (no survivor left by the spec)
  - [ ] a waiter cancelled with TERM or INT never runs its command
  - [ ] missing `flock` or an unwritable lock directory exits 1 without running the command
  - [ ] `lock:status` shows every slot
  - [ ] hook: an app push runs `ci:fast` and a docs-only push runs `architecture-check`, both locked; the real hook to `pnpm ci:fast` nesting does not block, with stubbed heavy commands
- `scripts/local-int.spec.cjs`:
  - [ ] no arguments, `--all`, backend main-only, gcs-only, mixed, `--findRelatedTests`, no match, a Jest failure in either project, exit codes, bff
  - [ ] the removed scripts and `ci-local.sh` are absent; no command file or current doc asks for them, a full integration suite or a direct integration `jest`
  - [ ] backend and BFF `test` select unit specs only
- `scripts/heavy-lock-guard.spec.cjs`:
  - [ ] passes only when owned or `GITHUB_ACTIONS=true`; refused when unset, with `CI=true` alone and with `GITHUB_ACTIONS=false`
  - [ ] real Jest: a backend integration spec is refused before a container starts; a BFF component spec and `app.module.component.spec.ts` are refused; BFF unit specs run
- `scripts/integration-run.spec.cjs`:
  - [ ] the refused-argument message points to `local:int`; the report still runs both invocations
- Integration (manual, recorded in the PR): `pnpm local:int backend <one spec>` passes; unit runs and `jest --showConfig` work
- Tenant isolation / E2E: none (no query, endpoint or UI)

**Live-verification check:** two terminals in two worktrees run `local:int`; the second waits and names the first. `kill -9` the first and its children; the second starts. The containers of the killed run are gone (others' containers are not counted). CI green.

**Resolved during story-discovery (2026-12-29):**
- **Pattern:** advisory-lock wrapper with a supervisor, the existing lock generalised — force: parallel sessions on one host exhaust memory.
- **Decisions:** 1. `timeout` or own watchdog → supervisor (user; a nested `timeout` left the command running and the lock held on group INT and TERM, a supervisor ended the tree, tested through `pnpm run`; a `systemd` scope was tried and does not force-kill on signals). 2. When guards are skipped → only `GITHUB_ACTIONS=true`, accident protection only (user). 3. Full-run scripts → removed with everything that becomes stale (user). 4. `test` scripts → unit run (follows 3).
- **Design review:** `heavy-lock.sh` supervisor · shared guard in `scripts/`, not one copy per app · BFF per-spec setup file, not a two-project Jest split. Likely next change: the e2e lock (Story 2) calls the same script.
- **Out of scope / Non-goals:** `local:e2e` (Story 2), the lock doc (Story 3), two OS users, containing detached processes.
- **Independent review:** Codex · 2 rounds · round 1 BLOCKED_NEEDS_DECISION (answered by the user), round 2 CHANGES_REQUESTED, all findings accepted into this text · no open disagreement.
- **Not verified:** importing the shared guard from inside `src/` under type-check; real Jest setup behaviour (test path in the setup file, refusal timing); memory use with more than one slot. Check the first two first.

### Story 2 - `local:e2e`: one command from start to teardown ✅ Done
  - ⚠️ Live check not run on the final script: closing a whole agent session mid-run. `kill -9` of the command and Ctrl-C were run on it, and discovery checked the `setsid -f` mechanism under a Claude Code `/exit`; the user accepted skipping it, 2026-12-30.

**Agent:** devops
**Complexity:** L
**Docs to load:** `docs/TESTING_STRATEGY.md` § Running Playwright locally; `scripts/infra-e2e.sh`; `docker/docker-compose.yml`
**Dependencies:** Story 1
**Pattern:** process-scoped resources owned by one detached lock holder, with a watcher that only stops processes

**Description:** `pnpm local:e2e [playwright args]` (`--all` for the full suite, nothing without arguments) does the whole run: infra, migrate, seed, apps, Playwright with `--workers=1`, teardown.

**Processes:** the foreground command starts one detached process with `setsid -f` (a double fork; plain `setsid` was killed by a Claude Code task stop), streams its output and returns its exit code. That process takes an exclusive `e2e.lock` first and only then a slot (`e2e.lock` has one fixed path, `~/.cache/ikaro/e2e.lock`, whatever `IKARO_LOCK_DIR` says, because the compose project it protects is one per machine; only specs move it, with `IKARO_E2E_LOCK_DIR`), so a waiting e2e holds no slot, and it *becomes* the lock holder (`exec heavy-lock.sh`, same process), with `IKARO_LOCK_TIMEOUT` 3600 when unset. There is no separate supervisor process. The foreground refuses when `heavy-lock.sh --owns` is true: the detached process cannot inherit ownership and would wait for its own caller's slot.

**Watcher:** a small background loop in `local-e2e.sh`, started by the detached process before it waits for `e2e.lock`, outside the job's process group. It only stops processes and **never tears anything down** (no `docker` command): only a holder of `e2e.lock` does, and there is only one at a time. A dead caller (end-of-file on a pipe only the caller writes to, so no child may inherit the write end): it sends the holder `TERM`, also while the run is still waiting; a run that has not started the job exits without any cleanup, and a started one tears down as usual. A dead holder: it ends the job's process group, the marked processes and any cleanup command still in flight, and only then exits, which releases `e2e.lock`. The slot frees with the job, and the containers stay until the next run removes them under the lock. Holder identity is its PID with its `/proc` start time, checked again right before a signal. The wait for `e2e.lock` is a polling loop, like the slot wait, so no orphaned `flock` child is left waiting. No process the job starts inherits `e2e.lock`, and `heavy-lock.sh` closes it for its time-limit timer as it does the slot file: the timer outlives a killed holder, and in a test it kept `e2e.lock` held. The job does hold the slot file, until the watcher stops it.

**Teardown:** a new cleanup phase in the lock holder of `heavy-lock.sh`, run after the command group ends and before the slot is released, on every exit path the holder controls (pass, failure, signal, time limit, dead caller). It is not a trap inside the job, which is killed after 5 seconds. The holder's own watchdog (not `timeout`) caps the whole cleanup at 120 seconds, then reports what is left and releases the slot. The cap ends the whole process tree of the cleanup before the lock is released, and each cleanup command runs in a process group the watcher can find. Cleanup ignores `INT`, `TERM` and `HUP` from its first step, on the success path too. A failed cleanup turns a green run into a non-zero exit and never turns a failed run into success. It runs `docker compose down -v -t 10 --remove-orphans` on the `ikaro-e2e` project, stops the app processes, and checks that no `ikaro-e2e` container, network or volume and no marked process is left.

**Finding app processes:** the run sets the environment variable `IKARO_E2E_RUN`, whose value is the directory of its `e2e.lock`, on the job only (never on the holder or the watcher, which cleanup must not kill), so every process the job starts inherits it, including ones `--exec` restarts. Cleanup, at the start and end of a run, stops only the user's own processes whose value equals its own lock directory, excluding itself and its ancestors, then scans again. A run with another `e2e.lock` directory (the specs) is never touched. No state is recorded. A marked process that survives, or a port still busy, refuses the run.

**Isolation:** the run sets `COMPOSE_PROJECT_NAME=ikaro-e2e`, so every compose call, including the one in `pnpm infra:up`, uses the e2e project. `docker-compose.yml` takes the subnet from `IKARO_COMPOSE_SUBNET`, default `192.168.240.0/24` (today's); the run sets it from `IKARO_E2E_SUBNET`, default `192.168.241.0/24`. Container names and ports stay fixed, so a running or stopped dev container, or a taken port (3000, 3001, 3002, 5432, 8085, 4443, 1025, 8025), refuses the run. Agents set the local infra up without asking: on that refusal they stop the dev compose stack themselves with `pnpm infra:down` (data kept, never `down -v`) and say so in their report. A `pnpm dev` they did not start is not theirs to stop; they report the busy port. If cleanup fails, or the holder dies, the lock frees and the next run removes the leftovers first, and refuses, listing them, if it cannot. Order: `e2e.lock`, leftover cleanup, dev-container and port checks, slot, the same checks again (a dev stack may have started during the wait), start.

**Startup and result:** waiting for the apps is limited to 180 seconds, as in CI, and ends at once when an app process exits. After teardown the holder publishes the final status (the one after any cleanup failure or time limit, not the job's own) atomically to a file named for this run only, in the `e2e.lock` directory, which the foreground reads; no status file once the holder is gone means a failed run.

**Playwright:** the run sets `PLAYWRIGHT_HTML_OPEN=never` and passes `--timeout=90000` (a caller's `--timeout` wins) and `--retries=0` (`--retries` is refused). `playwright.config.ts` raises the assertion timeout from 5 s to 15 s outside GitHub Actions (added after the first live runs: the booking page's day list missed 5 s on a cold or loaded machine). Measure the first compile of a cold run and adjust the number. `next.config.ts` sets `agentRules: false`, so a run creates no `AGENTS.md` or `CLAUDE.md` and deletes none. The apps are started one `pnpm` each, so one app that exits during startup, with any status, ends the run. `--exec <command>` runs a script or visual comparison inside the same lifecycle. `--ui` and `--debug` hold the slot while their window is open, so their time limit is 900 seconds when `IKARO_LOCK_TIMEOUT` is unset.

**Guard:** `apps/web/e2e/global-setup.cjs` refuses a run outside GitHub Actions that does not own the lock, using `scripts/heavy-lock-guard.cjs` with its own message (the design-system catalog config is separate). It is `.cjs` because the web image does not copy `scripts/` and `next build` type-checks every `.ts` file. The config names it by absolute path, so an override config outside the repo still loads it.

**Removed:** `scripts/infra-e2e.sh`, `infra:e2e`, `infra:e2e:down`, the root `test:e2e`, the web `e2e` and `e2e:ui` scripts (`e2e:ci` stays for CI; `--ui` goes through `local:e2e`) and the worktree-only restriction. `pnpm lock:status` also shows the `e2e.lock` holder, and every held slot, whatever `IKARO_LOCK_SLOTS` says in that shell.

**Rollout and limits:** a worktree that has not merged `main` keeps the old `infra:e2e`, which deletes the dev database volume, and unguarded Playwright; merge `main` into it before any E2E run. A logout or systemd scope stop kills the holder and the watcher, and a sandboxed Codex is untested; in both cases the next run cleans up. A holder killed outright (`kill -9`) leaves its containers until the next run. A watcher killed on its own is not noticed: the run goes on, and if the caller or holder then dies too, the next run cleans up.

**Accepted limits:** a long run makes every push wait when there is 1 slot, docs-only pushes included, so `--all` is left to CI and the instructions say so. A usual dev stack makes a run refuse until it is stopped (`pnpm infra:down`, data kept). With 2 slots, e2e and `ci:fast` in the same checkout both rebuild the shared packages and can fail at random.

New migration / i18n keys / feature flags: none. Env vars: `IKARO_E2E_SUBNET`, `IKARO_LOCK_TIMEOUT`; internal: `IKARO_E2E_RUN`, `IKARO_COMPOSE_SUBNET`, `IKARO_E2E_LOCK_DIR` (specs). One PR, no infrastructure.

**Files to create/modify:**
- Create: `scripts/local-e2e.sh`, `scripts/local-e2e.spec.cjs`, `apps/web/e2e/global-setup.cjs`
- Delete: `scripts/infra-e2e.sh`
- Scripts: `scripts/heavy-lock.sh`, `heavy-lock.spec.cjs`, `heavy-lock-guard.cjs`, `heavy-lock-guard.d.cts`, `heavy-lock-guard.spec.cjs`, `local-int.spec.cjs`, `package.json` (also adds the new spec to `heavy-lock:test`), `apps/web/package.json`
- Config: `docker/docker-compose.yml`, `apps/web/playwright.config.ts` (also its local-run comment)
- Instructions: `.claude/commands/implement-story.md` (both the screen check and the E2E paragraph), `mark-done.md` (step 8a), their `.agents` mirrors, `.copilot/context.md` §0 (the local verification gate: setting up the local infra and dev servers needs no ask, and E2E is no longer worktree-only)
- Docs: `docs/TESTING_STRATEGY.md` (every local-run mention, the override-config and screenshot recipes, local parallelism), `docs/INFRASTRUCTURE_SETUP.md`, `docs/INFRASTRUCTURE_TOOLING_MAP.md`, `docs/REPOSITORY_STRUCTURE.md`, `docs/ENGINEERING_RULES_BACKEND.md` (the migration-file rule names `infra:e2e`)
- Verify only: `.github/workflows/pr-quality.yml`, `pre-pr.md`, `pr-land.md`, `docs/CI_TRAPS.md`. Records of done stories keep their text.

**Acceptance criteria — product:**
- [ ] One command runs one spec, a group or everything, and leaves nothing running.
- [ ] Killing the command or its session leaves no app, container, network or e2e volume behind.
- [ ] A run past the time limit is torn down.
- [ ] A dev stack, running or stopped, and its database are never removed.
- [ ] A direct Playwright run outside CI is refused; CI is unaffected.

**Acceptance criteria — technical:**
- Unit (`node --test`, real processes, stubbed `docker`, `pnpm` and `ss`, temporary `IKARO_LOCK_DIR` and `IKARO_E2E_LOCK_DIR`), `scripts/local-e2e.spec.cjs`:
  - [ ] no arguments prints usage and starts nothing; spec paths, `--all`, `-g`, `--config`, `--ui` and quoted arguments reach Playwright with `--workers=1`
  - [ ] the 90 s timeout and `PLAYWRIGHT_HTML_OPEN=never` are set; a caller's `--timeout` wins
  - [ ] teardown after success, a test failure (its exit code returned) and a failure at each startup stage
  - [ ] TERM and SIGKILL of the caller's whole process tree, also while waiting for `e2e.lock`, for a slot and in each stage; a waiter never starts
  - [ ] no child keeps the caller pipe open
  - [ ] the time limit ends the run with exit 124 and tears down
  - [ ] a killed holder: the watcher ends the job and the marked processes, runs no `docker` command, and a waiting run starts; also when the holder dies during cleanup, where the in-flight command ends before `e2e.lock` frees
  - [ ] a dead caller ends the holder; a run killed while waiting for `e2e.lock` or a slot does no cleanup, and the run that owns the stack is untouched
  - [ ] the holder is not signalled when its PID now belongs to another process
  - [ ] no process of the job holds `e2e.lock` or the slot file after the holder and the watcher are gone
  - [ ] after a killed holder, with or without its watcher, the next run first removes containers, the volume and marked processes, restarted and detached ones included; it refuses and lists them if it cannot, or if a process's environment cannot be read and its port stays busy
  - [ ] a process marked with another lock directory, and an unrelated process, survive cleanup
  - [ ] running dev container, stopped dev container and busy port each refuse before anything starts; no `down` runs outside project `ikaro-e2e`, and it carries `-v`
  - [ ] with 2 slots a second e2e waits without a slot while another locked job runs; `IKARO_LOCK_NO_WAIT=1` exits 75; a bad slot count or time limit errors
  - [ ] refused under a held slot
  - [ ] after `kill -9` of the holder, while its time-limit timer is still alive, `e2e.lock` is free once the watcher ends
  - [ ] two runs with different `IKARO_LOCK_DIR` share one `e2e.lock`: the second waits and removes nothing of the first
  - [ ] a job that succeeds followed by a failed or timed-out cleanup returns failure or 124 to the caller
  - [ ] with the watcher alone killed the run completes and tears down as usual
  - [ ] a dev container or busy port that appears during the slot wait refuses the run
  - [ ] an app that exits, or never listens, fails the run within the startup limit and tears down; a missing status file is a failure
  - [ ] `--ui` and `--debug` get the 900 s limit
  - [ ] `--exec` returns its exit code; no file of the checkout is deleted
- `scripts/heavy-lock.spec.cjs`:
  - [ ] cleanup runs after success, failure, signal and time limit, with the slot held until it ends
  - [ ] a hung cleanup is ended at its deadline, reports leftovers and releases the slot
  - [ ] `TERM` during cleanup after a successful job does not stop it
  - [ ] the timer holds neither the slot file nor `e2e.lock`
  - [ ] a failed cleanup makes a green run non-zero and keeps a failed run's status
  - [ ] `lock:status` shows the `e2e.lock` holder
- `scripts/heavy-lock-guard.spec.cjs`:
  - [ ] refused when unowned and unset, with `CI=true` alone or `GITHUB_ACTIONS=false`; passes when owned or exactly `true`; the message names `local:e2e`
  - [ ] real Playwright: a direct run is refused before any test, also through a config outside the repo
- `scripts/local-int.spec.cjs`:
  - [ ] the removed scripts and `infra-e2e.sh` are absent, and no command file or current doc asks for them or for a direct `playwright test`
- Manual, recorded in the PR: one existing spec through `local:e2e`; a direct `npx playwright test` is refused; the web Docker image builds
- Tenant isolation / E2E: no new spec (no query, endpoint or UI)
- [ ] Checkov / Tfsec clean

**Live-verification check:** with a stopped dev stack holding known rows, run one spec: it passes and those rows are intact afterwards. `kill -9` the command mid-run, then repeat by closing the agent session: within three minutes `docker ps -a`, `docker volume ls`, `docker network ls` and `ss -ltn` show nothing of the run. Record the startup and first-compile times. CI green.

**Resolved during story-discovery (2026-12-30):**
- **Pattern:** process-scoped resources owned by one detached lock holder, with a watcher. Force: a killed agent session must not leak a stack.
- **Decisions:** 1. Detach → `setsid -f` (evidence: session check below). 2. Teardown → in the lock holder, slot held (reviewer-accepted; releasing first let another heavy job overlap). 3. Cold start → 90 s timeout, no retries, measure (user). 4. Leftover processes → marker variable, not a recorded process group (user); its value is the lock directory, so specs cannot kill a real run (found by a user question). 5. Cleanup deadline 120 s, `down -v`, rescan after kill (reviewer-accepted). 6. `lock:status` shows the e2e holder in this story, not Story 3 (author). 7. One detached process that is also the holder, plus a watcher for a dead caller or holder, in place of a supervisor above the holder (user, after asking how an orphaned run frees the lock: a supervisor could die and leave the holder keeping the slot up to 60 minutes). 8. The watcher only stops processes and never tears down (user, on round 3: a second teardown could delete another run's containers). 9. Agents set the local infra up without asking (user).
- **Session check (the former first task, done):** the `setsid -f` supervisor finished its teardown after a Claude Code task stop, a tool timeout, an interactive Claude Code `/exit` with "Exit and stop tasks", and the end of a `codex exec` session.
- **Design review:** `local-e2e.sh` detached holder and watcher → cleanup phase in `heavy-lock.sh` · shared guard with a per-caller message. Likely next changes: a new compose service or app touches `docker-compose.yml` or the port list in `local-e2e.sh`.
- **Out of scope / Non-goals:** the lock doc (Story 3), the design-system catalog Playwright config, two OS users, guarding old checkouts.
- **Independent review:** Codex · 3 rounds · round 1 BLOCKED_NEEDS_DECISION (answered by the user and the session check), round 2 CHANGES_REQUESTED, both findings accepted into this text · round 3 (lock design) CHANGES_REQUESTED, critical 2, important 4, minor 1, all resolved in this text · no open disagreement. The resolutions of round 3 are not reviewed again.
- **Not verified:** the `exec` plus watcher design (stop and come back to the user if it does not work); that the watcher can find and end an in-flight cleanup after the holder dies; the web image build with the guard (the import risk is inferred from the Dockerfile); startup and first-compile times; marker inheritance through the real `pnpm` and Next process tree; a logout or scope stop; a sandboxed Codex.

### Story 3 - The lock doc and pointers ✅ Done

**Agent:** devops
**Complexity:** S
**Docs to load:** `docs/README.md`
**Dependencies:** Stories 1 and 2
**Pattern:** plain composition - no named pattern applies

**Description:** A new `LOCAL_RUN_LOCK.md` doc records what takes the lock, what does not (`infra:up`, `pnpm dev`, unit runs of one file), how to read a wait and what to do when stuck (`pnpm lock:status`; never kill another session's holder; never `--no-verify`). The waiting message of `heavy-lock.sh` names this doc. The doc needs `When to load` and `Tags` header lines and a `docs/README.md` listing. Pointers go in `.copilot/context.md` §10, `/run-batch` and `/pr-land`. `.copilot/context.md` is almost at its size budget, so the pointer replaces existing text. `docs/LOCK_CATALOG.md` stays about database locks. It also covers the lock files: where they live (`~/.cache/ikaro/heavy-<n>.lock` and `e2e.lock`, `IKARO_LOCK_DIR` moves only the slots), what a holder records in a slot file, and that nobody deletes one, since a new file under the same name would let a second heavy run start beside the first. Record what stopping a run does, per command: a `local:int` run is stopped by ending its whole process tree (stopping only `pnpm` leaves the job running and the slot held; if every wrapper is killed and Jest survives, the slot reads free while Jest runs); a `local:e2e` run is stopped by ending the command, and its holder tears down (after `kill -9` of the holder the next run cleans up).

New migration / i18n keys / env vars / feature flags: none.

**Files to create/modify:**
- Create: `LOCAL_RUN_LOCK.md` in the docs folder
- Modify: `docs/README.md`, `.copilot/context.md`, `scripts/heavy-lock.sh`, `scripts/heavy-lock.spec.cjs`, `scripts/local-e2e.sh`, `scripts/local-e2e.spec.cjs`, `docs/CI_CD_PIPELINE.md`, `docs/TESTING_STRATEGY.md`
- Modify: `.claude/commands/run-batch.md`, `.claude/commands/pr-land.md`, `.claude/commands/implement-story.md` and their `.agents` mirrors
- Verify only: `.claude/commands/pre-pr.md`, `.github/workflows/pr-quality.yml` (runs `heavy-lock:test`)

**Acceptance criteria — product:**
- [ ] An agent that sees a wait can find who holds the lock and what to do.

**Acceptance criteria — technical:**
- Unit (`node --test`), `scripts/heavy-lock.spec.cjs`:
  - [ ] the waiting output names the lock doc by a path that exists
  - [ ] the `IKARO_LOCK_NO_WAIT=1` refusal names it too
  - [ ] the printed path opens when the script is run directly, from the push hook, from a worktree without the doc and from a checkout path with spaces
- Unit, `scripts/local-e2e.spec.cjs`:
  - [ ] the `e2e.lock` waiting output names the doc
  - [ ] the `e2e.lock` no-wait refusal names it
- Manual, recorded in the PR, run by the implementing agent:
  - [ ] a fresh sub-agent given only the waiting output, once for a slot wait and once for an `e2e.lock` wait, opens the doc and names the holder, what to do and what never to do
- [ ] `pnpm architecture-check` clean and `/docs-audit` clean on changed paths
- [ ] Checkov / Tfsec: not applicable, no Terraform

**Live-verification check:** none beyond the checks above.

**Resolved during story-discovery (2026-12-30):**
- **Pattern:** none: plain docs and message strings.
- **Decisions:** 1. Both `e2e.lock` messages (waiting and no-wait) name the doc too, because a second e2e run meets that lock before any slot (user). 2. The message prints the full path to the running script's own copy of the doc, resolved before any trap is set, since `$(...)` is not allowed under one (reviewer-accepted). 3. The new doc is the home of waiting and recovery guidance: `implement-story` keeps one sentence and a pointer, `CI_CD_PIPELINE.md` and `TESTING_STRATEGY.md` keep their own facts and add a pointer (evidence: the same guidance in three places today). 4. `.copilot/context.md` is at its budget, so in the §10 row about database locks the words "(every lock, its order, its business case)" give way to "; heavy-run wait:" and the doc path (evidence: file 57798 of 57800 characters, §10 8435 of 8435). 5. The doc states time limits as defaults that `IKARO_LOCK_TIMEOUT` overrides, with cleanup's own 120 s limit (reviewer-accepted). 6. Doc tags `agent-process, infra`, listed under Delivery in `docs/README.md` (author).
- **Design review:** n/a, no new component.
- **Out of scope / Non-goals:** any change to how the lock behaves; database locks (`docs/LOCK_CATALOG.md`); two OS users.
- **Independent review:** Codex · 1 round · BLOCKED_NEEDS_DECISION, critical 0, important 5, minor 1, all accepted into this text; the one decision answered by the user. The rework is not reviewed again.
- **Not verified:** how a fresh agent behaves with only the waiting output (the manual check above shows it).
