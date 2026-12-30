# TD82 - One lock for heavy local runs, and related-only local testing

## Status
- **Type**: Technical Debt / Developer Tooling
- **Priority**: Medium (no production impact; parallel sessions cost failed pushes, killed test runs and destroyed local stacks)
- **Context**: `scripts/`, `.githooks/`, `docker/`, backend and BFF Jest setup, Playwright config, `.claude/commands/`, `docs/`
- **Created**: 2026-12-29
- **Discovered**: request to make local e2e wait for other sessions; picks up what `archive/td/TD72-PRE-PUSH-HOOK-MEMORY-CONTENTION.md` left out of scope
- **Decision status**: story by story, in order 1, 2, 3; TD82-S01 done (PR #1011), 2 and 3 still need `/story-discovery`
- **Related**: `td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (suite memory and CI time, not local locking)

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

### Story 2 - `local:e2e`: one command from start to teardown

**Agent:** devops
**Complexity:** L
**Docs to load:** `docs/TESTING_STRATEGY.md` § Running Playwright locally; `scripts/infra-e2e.sh`; `docker/docker-compose.yml`
**Dependencies:** Story 1
**Pattern:** process-scoped resources owned by one detached supervisor

**Description:** `pnpm local:e2e [spec args]` (`--all` for the full suite, nothing without arguments) starts a detached supervisor that does the whole run. Ports and container names are fixed, so only one e2e run can exist whatever the slot count: the supervisor first takes an exclusive `e2e.lock` and only then a slot, so a waiting e2e holds no slot. It owns both; the foreground command streams its output and returns its exit code. **Isolation:** the supervisor exports `COMPOSE_PROJECT_NAME=ikaro-e2e` and an e2e subnet, so every compose call, including the one inside `pnpm infra:up`, uses the e2e project; `docker-compose.yml` takes the subnet from a variable whose default is today's. Teardown can therefore never remove the dev volume, and a stopped dev network cannot block the run. Container names and ports stay fixed, so a dev container (running or stopped) or a taken port (3000, 3001, 3002, 5432, 8085, 4443, 1025, 8025) makes the command refuse, and `infra:up` during a run fails on the name conflict. **Run:** remove leftovers of an earlier e2e run, start infra, migrate, seed, start `pnpm dev` in its own process group (without the lock descriptor), run Playwright with `--workers=1`, tear down. `apps/web/AGENTS.md` and `CLAUDE.md` are deleted only if this run created them. `--exec <command>` runs a script or visual comparison inside the same lifecycle. **Cleanup:** the supervisor tears down on pass, failure, signal, the time limit, or when the calling command dies (end-of-file on a pipe only the caller writes to). Before releasing it checks that no `ikaro-e2e` container, network or volume and no app process is left. It records the app process group in the lock file. If the supervisor itself dies, or teardown fails, the lock frees and the next run first removes those leftovers, and refuses to start, listing them, if it cannot: no run ever overlaps leftovers, and nobody waits forever. **Guard:** a Playwright `globalSetup` refuses a run outside CI that does not own the lock (the design-system catalog config is separate). `infra:e2e`, `infra:e2e:down` and the worktree-only restriction go. **First task, a spike:** show the supervisor survives the end of a Claude Code and a Codex session long enough to tear down; if it cannot, stop and redesign.

New migration / i18n keys / feature flags: none. Env vars: `IKARO_E2E_SUBNET`, `IKARO_LOCK_TIMEOUT`.

**Files to create/modify:**
- `scripts/local-e2e.sh`, `scripts/local-e2e.spec.cjs`, `scripts/infra-e2e.sh`, `docker/docker-compose.yml`, `package.json`, `.github/workflows/pr-quality.yml`
- `apps/web/playwright.config.ts`, a new `apps/web/e2e/global-setup.ts`
- `.claude/commands/implement-story.md`, `pre-pr.md`, `pr-land.md`, `mark-done.md` (step 8a), their mirrors
- `docs/TESTING_STRATEGY.md`, `docs/INFRASTRUCTURE_SETUP.md`, `docs/INFRASTRUCTURE_TOOLING_MAP.md`, `.copilot/context.md` §0

**Acceptance criteria — product:**
- [ ] One command runs one spec, a group or everything, and leaves nothing running.
- [ ] Killing the command or its session leaves no app, container, network or e2e volume behind.
- [ ] A run past the time limit is torn down.
- [ ] A dev stack, running or stopped, and its database are never removed.
- [ ] A direct Playwright run outside CI is refused; CI is unaffected.

**Acceptance criteria — technical:**
- Unit (`node --test`, stubbed `docker` and `pnpm`):
  - [ ] teardown after success, failure at each startup stage, SIGTERM, SIGKILL of the caller and the time limit
  - [ ] leftovers are removed by the next run after a killed supervisor or a failed teardown; it refuses if it cannot
  - [ ] busy port and running or stopped dev container refuse before anything starts
  - [ ] with 2 slots, a second e2e waits without taking a slot, and an integration run proceeds beside the first
  - [ ] `--exec` failure returns its exit code; a pre-existing `AGENTS.md` is kept
- E2E: one existing spec through `local:e2e`; a direct `npx playwright test` is refused before any test runs
- [ ] Checkov / Tfsec clean

**Live-verification check:** with a stopped dev stack holding data, run one spec: it passes and the dev data is intact afterwards. `kill -9` the command mid-run, then repeat by closing the agent session: within a minute `docker ps -a`, `docker volume ls`, `docker network ls` and `ss -ltn` show nothing of the run. Record the startup time. CI green.

### Story 3 - The lock doc and pointers

**Agent:** devops
**Complexity:** S
**Docs to load:** `docs/README.md`
**Dependencies:** Stories 1 and 2
**Pattern:** plain composition - no named pattern applies

**Description:** A new `LOCAL_RUN_LOCK.md` doc records what takes the lock, what does not (`infra:up`, `pnpm dev`, unit runs of one file), how to read a wait and what to do when stuck (`pnpm lock:status`; never kill another session's holder; never `--no-verify`). The waiting message of `heavy-lock.sh` names this doc. The doc needs `When to load` and `Tags` header lines and a `docs/README.md` listing. Pointers go in `.copilot/context.md` §10, `/run-batch` and `/pr-land`. `.copilot/context.md` is almost at its size budget, so the pointer replaces existing text. `docs/LOCK_CATALOG.md` stays about database locks.

New migration / i18n keys / env vars / feature flags: none.

**Files to create/modify:**
- `LOCAL_RUN_LOCK.md` (new, in the docs folder), `docs/README.md`, `.copilot/context.md`, `scripts/heavy-lock.sh`, `scripts/heavy-lock.spec.cjs`, `.claude/commands/run-batch.md`, `pr-land.md`, their mirrors

**Acceptance criteria — product:**
- [ ] An agent that sees a wait can find who holds the lock and what to do.

**Acceptance criteria — technical:**
- Unit: [ ] the waiting message names the doc
- [ ] A fresh agent given only the waiting line reaches the doc and its recovery steps
- [ ] `pnpm architecture-check` clean and `/docs-audit` clean on changed paths
- [ ] Checkov / Tfsec clean

**Live-verification check:** none beyond the checks above.
