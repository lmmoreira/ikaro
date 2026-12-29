# TD82 - One lock for heavy local runs, and related-only local testing

## Status
- **Type**: Technical Debt / Developer Tooling
- **Priority**: Medium (no production impact; parallel sessions cost failed pushes, killed test runs and destroyed local stacks)
- **Context**: `scripts/`, `.githooks/`, `docker/`, backend and BFF Jest setup, Playwright config, `.claude/commands/`, `docs/`
- **Created**: 2026-12-29
- **Discovered**: request to make local e2e wait for other sessions; picks up what `archive/td/TD72-PRE-PUSH-HOOK-MEMORY-CONTENTION.md` left out of scope
- **Decision status**: ready for `/story-discovery` story by story, in order 1, 2, 3
- **Related**: `td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (suite memory and CI time, not local locking)

## Problem
Only the pre-push hook is locked (`scripts/pre-push-lock.sh:53`, one lock per clone). `pnpm ci:fast` run by hand and integration runs take no lock (`.claude/commands/pre-pr.md:181`), and parallel heavy runs have made earlyoom SIGTERM Jest workers (same paragraph). The e2e stack has fixed container names and ports, shares the dev database volume, and `scripts/infra-e2e.sh` removes whatever stack exists, so one worktree's run can destroy another's. Teardown after e2e is an instruction, not enforced (`docs/TESTING_STRATEGY.md` § Running Playwright locally). `pre-pr.md:183-201` and `implement-story.md:68` can run full integration suites locally.

## Chosen approach (decided with the user while drafting, 2026-12-29; story-discovery has not run)
- One set of lock slots per developer under `~/.cache/ikaro/` (`IKARO_LOCK_SLOTS`, default 1), for `ci:fast`, architecture-check on docs-only pushes, integration and e2e. No manual acquire or release.
- `pnpm local:int` and `pnpm local:e2e` are the local entry points. No escape hatch for running integration or Playwright directly outside CI.
- Locally only related specs. CI runs the full suites when its app filter matches (`.github/workflows/pr-tests.yml:40-56`); a change outside that filter is proven by the story's live check.
- E2E has its own compose project and volume, runs from any checkout, and removes every app, container, network and volume it created.
- Ubuntu only: `flock` and `timeout` are required, with no fallback.
- Time limits: 30 minutes for push and integration, 60 for e2e, adjustable.
- New `LOCAL_RUN_LOCK.md` doc; no new skill.
- Not covered: two OS users on one machine.

```mermaid
graph TD
  S1[Story 1: lock + local:int] --> S2[Story 2: local:e2e] --> S3[Story 3: lock doc]
```
Each story updates the instructions its own guard would otherwise break, with the stale-reference sweep of `docs/DEFINITION_OF_DONE.md`.

### Story 1 - Shared lock, push hook and `local:int`

**Agent:** devops
**Complexity:** M
**Docs to load:** `docs/TESTING_STRATEGY.md` § Test Parallelism; `docs/ENGINEERING_RULES_TESTING.md` (heap and host RAM); `docs/CI_CD_PIPELINE.md`; `docs/CI_TRAPS.md` (killed-run rows)
**Dependencies:** none
**Pattern:** wrapper script around a command holding an advisory `flock` on an inherited descriptor (the existing lock, generalised)

**Description:** `scripts/pre-push-lock.sh` becomes `scripts/heavy-lock.sh <label> <command...>`. There are `IKARO_LOCK_SLOTS` lock files, `$IKARO_LOCK_DIR/heavy-<n>.lock` (default 1 slot, default directory `~/.cache/ikaro`; the directory override keeps specs off the real locks). A run takes the first free slot; with none free it retries every few seconds, so waiting is not first-come first-served. A value that is not a positive integer is an error. Raise it only after trying it on the machine: slots count jobs, not memory. Wherever this text says "the lock", it means the run's slot. The holder writes its PID, process start time, worktree, label and start time into the file; a waiter prints the holders of all busy slots, and `pnpm lock:status` shows every slot. `IKARO_LOCK_NO_WAIT=1` exits 75 at once. **Ownership:** a run owns the lock when the lock is held and the recorded holder is its own ancestor process. Nested calls and the Jest and Playwright guards use that one test, so no environment variable can grant a bypass. The lock stays held until the last process that inherited it exits. The time limit and signals end the whole process group, escalating to SIGKILL. The limit belongs to each locked command, so a script that chains several (`ci-local.sh`) is not locked as a whole. The root `ci:fast` script takes the lock itself, and the hook's call nests. `pnpm local:int backend [jest args]` runs `test:integration:main` and `:gcs` with those args (each keeps its Node options), tolerates no match in one, fails if neither matches and returns the first non-zero exit. `pnpm local:int bff [jest args]` runs component specs. With no arguments it prints usage and runs nothing; `--all` runs the whole suite. **Guard:** backend `integration-global-setup.ts` and a component-only Jest setup in the BFF (not a shared helper, which `app.module.component.spec.ts` does not import) refuse a run outside CI that does not own the lock, naming `pnpm local:int`; unit runs and `jest --showConfig` keep working. As a result `pnpm test` in backend or BFF no longer runs integration or component specs by hand; the docs say to use `test:unit` or `local:int`. `/pre-pr` Step 4 loses its run-all rule and four-shard recipe: it runs related specs through `local:int`, BFF included; when "related" is about 60% or more of the suite it runs the specs the story's test plan names and leaves the rest to CI; the PR body says what ran. `/implement-story` drops `ci:local`, its direct integration `npx jest` command and its old per-clone lock text (Dockerfile changes: build and scan that image; `infra/`: Terraform and Checkov checks).

New migration / i18n keys / feature flags: none. Env vars: `IKARO_LOCK_DIR`, `IKARO_LOCK_SLOTS`, `IKARO_LOCK_NO_WAIT`, `IKARO_LOCK_TIMEOUT`.

**Files to create/modify:**
- `scripts/heavy-lock.sh` (from `pre-push-lock.sh`), `scripts/heavy-lock.spec.cjs` (from `pre-push-lock.spec.cjs`, without the missing-`flock` case)
- `scripts/local-int.sh`, `scripts/local-int.spec.cjs`
- `.githooks/pre-push`, `package.json`, `.github/workflows/pr-quality.yml` (runs both spec files)
- `scripts/integration-run.cjs` (message at :65-69 names `npx jest`), `scripts/integration-run.spec.cjs`
- `scripts/ci-local.sh`
- `apps/backend/src/test/integration-global-setup.ts`, `apps/bff/jest.config.ts`, a new component setup file under `apps/bff/src/test/`
- `.claude/commands/pre-pr.md`, `.claude/commands/implement-story.md`, their `.agents/skills/*/SKILL.md` mirrors (`scripts/codex-skill.sh`)
- `docs/CI_CD_PIPELINE.md`, `docs/CI_TRAPS.md`, `docs/TESTING_STRATEGY.md`, `docs/ENGINEERING_RULES_TESTING.md`

**Acceptance criteria — product:**
- [ ] With the default of 1 slot, while one worktree or clone runs a heavy job, a second waits and says who holds the lock.
- [ ] With N slots, N heavy jobs run together and the next one waits.
- [ ] A killed run frees the lock, once its processes are gone, with no manual step.
- [ ] A direct integration run outside CI is refused with the command to use; CI is unaffected.
- [ ] Agent instructions never ask for a full integration suite locally.

**Acceptance criteria — technical:**
- Unit (`node --test`, real processes):
  - [ ] one lock across two clones and a worktree; `ci:fast` by hand waits like a push
  - [ ] holder details printed; no-wait exits 75 without running the command
  - [ ] 1 slot by default; with 2, two run and a third waits, then takes whichever frees first; an invalid value errors; a nested call takes no second slot
  - [ ] nested call does not block; a non-descendant is refused while the lock is free and while another holds it
  - [ ] a surviving child keeps the lock; after it dies the waiter starts
  - [ ] the time limit ends a command that ignores SIGTERM, and no unrelated process
  - [ ] `local:int`: no arguments, `--all`, backend main-only, gcs-only, mixed, `--findRelatedTests`, no match, failing
  - [ ] no command file under `.claude/commands/` asks for `test:integration`, `ci:local` or a direct integration `jest`
- Integration: `pnpm local:int backend <one spec>` passes; a direct `npx jest` of it and of `app.module.component.spec.ts` is refused; unit runs and `jest --showConfig` work
- E2E: none
- [ ] Checkov / Tfsec clean

**Live-verification check:** two terminals in two worktrees run `local:int`; the second waits and names the first. `kill -9` the first and its children; the second starts. After a killed run, `docker ps -a` shows no Testcontainers container. CI green.

### Story 2 - `local:e2e`: one command from start to teardown

**Agent:** devops
**Complexity:** L
**Docs to load:** `docs/TESTING_STRATEGY.md` § Running Playwright locally; `scripts/infra-e2e.sh`; `docker/docker-compose.yml`
**Dependencies:** Story 1
**Pattern:** process-scoped resources owned by one detached supervisor

**Description:** `pnpm local:e2e [spec args]` (`--all` for the full suite, nothing without arguments) starts a detached supervisor that does the whole run. Ports and container names are fixed, so only one e2e run can exist whatever the slot count: the supervisor first takes an exclusive `e2e.lock` and only then a slot, so a waiting e2e holds no slot. It owns both; the foreground command streams its output and returns its exit code. **Isolation:** the supervisor exports `COMPOSE_PROJECT_NAME=ikaro-e2e` and an e2e subnet, so every compose call, including the one inside `pnpm infra:up`, uses the e2e project; `docker-compose.yml` takes the subnet from a variable whose default is today's. Teardown can therefore never remove the dev volume, and a stopped dev network cannot block the run. Container names and ports stay fixed, so a dev container (running or stopped) or a taken port (3000, 3001, 3002, 5432, 8085, 4443, 1025, 8025) makes the command refuse, and `infra:up` during a run fails on the name conflict. **Run:** remove leftovers of an earlier e2e run, start infra, migrate, seed, start `pnpm dev` in its own process group (without the lock descriptor), run Playwright with `--workers=1`, tear down. `apps/web/AGENTS.md` and `CLAUDE.md` are deleted only if this run created them. `--exec <command>` runs a script or visual comparison inside the same lifecycle. **Cleanup:** the supervisor tears down on pass, failure, signal, the time limit, or when the calling command dies (end-of-file on a pipe only the caller writes to). Before releasing it checks that no `ikaro-e2e` container, network or volume and no app process is left. It records the app process group in the lock file. If the supervisor itself dies, or teardown fails, the lock frees and the next run first removes those leftovers, and refuses to start, listing them, if it cannot: no run ever overlaps leftovers, and nobody waits forever. **Guard:** a Playwright `globalSetup` refuses a run outside CI that does not own the lock (the design-system catalog config is separate). `ci-local.sh` with `RUN_E2E=true` calls `local:e2e --all`. `infra:e2e`, `infra:e2e:down` and the worktree-only restriction go. **First task, a spike:** show the supervisor survives the end of a Claude Code and a Codex session long enough to tear down; if it cannot, stop and redesign.

New migration / i18n keys / feature flags: none. Env vars: `IKARO_E2E_SUBNET`, `IKARO_LOCK_TIMEOUT`.

**Files to create/modify:**
- `scripts/local-e2e.sh`, `scripts/local-e2e.spec.cjs`, `scripts/infra-e2e.sh`, `scripts/ci-local.sh`, `docker/docker-compose.yml`, `package.json`, `.github/workflows/pr-quality.yml`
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
