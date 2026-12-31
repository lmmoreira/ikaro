# TD70 — JEST-NODE-CACHE-OFF-TMPFS

## Status

- **Type**: Technical Debt / Local developer and agent environment (test tooling)
- **Priority**: Medium (no production risk and never a code failure, but it has killed the pre-push hook and background runs in three separate stories and each time cost a retry or a review round; the documented remedy is itself a workaround)
- **Context**: every Jest config (`apps/backend`, `apps/bff`, nine `packages/*`), `scripts/`, `packages/architecture-check`, root and app `package.json` scripts, and the docs and skill text that tell people to clear `/tmp/jest_rs`
- **Created**: 2026-12-02
- **Discovered**: M26-S27 (PR #874), 2026-12-02. The pre-push hook's backend unit run ended with 748 of 749 suites passed (9,051 tests) and one `Test suite failed to run` for `signal=SIGTERM`; earlier the same day the Claude Code harness stopped a background `git push` for low memory. With no test or app process running, `/tmp` held 2.7 GB.
- **State**: ✅ Done — Story 0 (PR #879, 2026-12-03) and Story 1 (PR #882, 2026-12-04): the Jest cache lives off the RAM-backed `/tmp`, and `/mark-done` step 8b clears Node's compile cache (the scripts are not changed; see Story 1 for the measurements behind that decision).
- **Related**: `docs/CI_TRAPS.md` § Pre-push hook failures (`ci:fast`) (three rows describe the symptom and prescribe `rm -rf /tmp/jest_rs`), `.claude/commands/pre-pr.md` (the "check the machine" paragraph), `TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY` (the suite's own heap and CI cost; this TD is about where the caches live, not how much a suite retains), `docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit

## Problem

On the development host `/tmp` is a RAM-backed tmpfs (`df` shows `tmpfs 3.9G … /tmp`), and the Linux kernel pushes tmpfs pages to swap when memory is tight, so everything under `/tmp` counts against RAM and swap whether or not any process is running. Two tools keep their caches there by default, and neither repository setting moves them:

1. **Jest.** Its default `cacheDirectory` is `<realpath of os.tmpdir()>/jest_<uid in base 36>` (`jest-config@30.5.2`, `build/index.js:758-770`), which is `/tmp/jest_rs` for uid 1000. All 11 Jest configs in the repo (`apps/backend`, `apps/bff` and `packages/architecture-check`, `env-validation`, `hotsite-templates`, `http-utils`, `infra-scripts`, `nestjs-http`, `observability`, `types`, `validation`) leave it unset (`git grep cacheDirectory` finds nothing), and there is no shared base config to set it once. Measured on 2026-12-02: **1.86 GB** in `/tmp/jest_rs`.
2. **Node's compile cache.** `typescript@5.9.3` and `@6.0.3` call `module.enableCompileCache()` in `lib/tsc.js` and `tsserver.js`, whose default directory is `<os.tmpdir()>/node-compile-cache`; the repo sets no `NODE_COMPILE_CACHE`. Measured: **487 MB** in `/tmp/node-compile-cache`.

The host also runs `earlyoom -r 60 -m 5 -s 50 --prefer ^(node|jest|vitest|chrome|chromium|headless_shell|java|postgres)$`: it sends SIGTERM to a preferred process when available RAM is under 5% **and** free swap is under 50%. With about 2.7 GB parked in `/tmp`, swap sat at 3.6 GB of 8 GB used while RAM showed 1.4 GB used and "nothing running", so free swap was only about 55%: one more spike (the pre-push hook runs the backend unit suite with `--maxWorkers=2` and `--max-old-space-size=3072`, so two workers plus the parent can each grow to about 3 GB) crosses the line and a jest worker is killed. (The earlyoom log itself is not readable by the agent's user, so the exact peak is inferred, not read.)

The recorded history is the same shape three times: M26-S22 (a failed hook with every test green), M26-S18b (one integration process killed three times) and M26-S27 (a worker killed at 748 of 749 suites, and a background push reaped by the harness for low memory).

**What exists today is a workaround, not a fix.** `docs/CI_TRAPS.md` § Pre-push hook failures (`ci:fast`) tells contributors to wait for other runs and `rm -rf /tmp/jest_rs`; `.claude/commands/pre-pr.md` has a "check the machine" paragraph; the integration suite runs in four shards because one process outgrows RAM. None of it removes the 1.9 GB that sits in RAM for no reason. On 2026-12-02 the two caches were moved by hand to `~/.cache` and replaced by symlinks in `/tmp` (outside the repo): `/tmp` dropped from 2.7 GB to 350 MB and free swap rose from 55% to 84%. That hack is lost at the next reboot (tmpfs is emptied), and the documented `rm -rf /tmp/jest_rs` removes the symlink and recreates the cache in tmpfs, so it is not a fix either.

**Not affected, as far as known (not verified):** CI. GitHub-hosted runners keep `/tmp` on disk, and `.github/` has no Jest cache step (`git grep jest_rs .github` is empty). Other `/tmp` caches seen on the host are small and out of scope: `v8-compile-cache-1000` (15 MB), `playwright-transform-cache-1000` (4 MB); ESLint's cache is `.eslintcache` in the package. Whether Vitest (`apps/web`) writes under `/tmp` was not checked.

## Chosen approach (decided with the owner, 2026-12-02)

Put each cache on disk under the per-user cache directory, **`${XDG_CACHE_HOME:-$HOME/.cache}/ikaro/`**, by setting the location **explicitly in the repo** (so every contributor, every worktree and every agent gets it, with no profile edit), and add a guard so a new Jest config cannot fall back to `os.tmpdir()`.

- One cache per tool under that base (`ikaro/jest/<package>`; Node's compile cache is not relocated, `/mark-done` clears it: Story 1), shared by every worktree of the checkout. Jest keys its transform cache on file contents and config, and its haste map on the root, so worktrees at different paths do not collide, and a new worktree starts warm instead of rebuilding about 1.9 GB.
- The location comes from one helper, not from eleven copies of a path.
- The guard is an `architecture-check` detector (the repo's mechanism for "a rule contributors forget"), not a doc line.

Rejected, with reasons:

- **`export TMPDIR=~/.cache/tmp` in the shell profile.** Per machine, enforced for nobody else, and it moves every tool's temp files including the agent harness's own scratch directory, whose behaviour with a custom `TMPDIR` is unknown.
- **Symlinks from `/tmp` (the 2026-12-02 stopgap).** Lost at reboot, and defeated by the documented `rm -rf /tmp/jest_rs`.
- **`node_modules/.cache/jest` per checkout.** Standard for tool caches, but every worktree (the repo uses one per story) would build and keep its own multi-GB copy and start cold.
- **Shrinking the problem (fewer workers, more shards, "check the machine" before each run).** That is the current workaround; it treats a memory symptom and leaves 1.9 GB resident.
- **For Node's compile cache: `NODE_COMPILE_CACHE` or `NODE_DISABLE_COMPILE_CACHE=1` on the 29 `tsc` scripts.** Measured at Story 1 discovery (2026-12-03): `tsc` is only about 4 of the 18 MB a lint plus type-check cycle writes; eslint, prettier, jest, vitest and `pnpm` itself all write to the default folder too, so this covers about 22% of the writes and the story's own "unchanged" criterion would still fail for lint.
- **For Node's compile cache: the same prefix on every script that starts a Node tool (about 100 scripts).** The most complete fix available in the repo, but `pnpm` writes 2 MB before any script runs, so the cache can never be "absent", and it is large repeated machinery for a cache of about 20 MB per checkout path on a tmpfs that is 12% used.

## Stories

### Story 0 — Explicit disk-backed `cacheDirectory` in every Jest config, with a guard and the docs ✅ Done

**Agent:** devops
**Complexity:** M
**Docs to load:** `docs/CI_TRAPS.md` § Pre-push hook failures (`ci:fast`), `docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit, `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors — the rules an agent trips while writing code, `docs/TESTING_STRATEGY.md` (Running Playwright locally, for the no-repo-change environment notes), `docs/CODE_STANDARDS.md`, `.claude/commands/pre-pr.md` (the "check the machine" paragraph)
**Dependencies:** none
**Pattern:** plain composition for the helper (one pure function every config calls); the guard is a detector in the existing `architecture-check` registry that checks the value Jest resolves (`jest --showConfig`), not the config's source (registered like `jest-fn-port-mock` or `test-harness-registration`). The force: a default that silently resolves to RAM must fail a build, not live in a contributor's memory.

**Discovered:** 2026-12-02, M26-S27 (PR #874): a pre-push hook killed by SIGTERM with every test green.
**Root cause:** none of the 11 Jest configs sets `cacheDirectory`, so Jest's default (`os.tmpdir()/jest_<uid>`, `jest-config/build/index.js:758-770`) puts the cache in the RAM-backed `/tmp`.

**Description:**
Give every Jest config an explicit `cacheDirectory` on disk and make that unforgettable.

1. **Helper.** One function, `jestCacheDirectory(name: string): string`, returns `<base>/jest/<name>` where `<base>` is `process.env.XDG_CACHE_HOME` if it is set and absolute, else `os.homedir() + '/.cache'`, then `/ikaro`. It never reads `os.tmpdir()` and never reads `TMPDIR`, so a contributor who exports `TMPDIR` cannot send it back to tmpfs. `name` is the package folder (`backend`, `bff`, `types`, ...), so two configs never share a haste map.
   *Where it lives (decided at discovery, 2026-12-03):* `scripts/jest-cache-directory.cjs` plus a typed `scripts/jest-cache-directory.d.cts`. The configs sit outside every package's `tsconfig` `include` (`src/**/*`), so `tsc --noEmit` never sees them; only ts-node, which Jest uses to load `jest.config.ts`, resolves the `require`. The module also exports `jestCacheRoot()` (the `<base>/ikaro` directory), so a doc's clear command and the helper share one base resolution.
2. **The 11 configs.** Add `cacheDirectory: jestCacheDirectory('<package>')`. `apps/backend/jest.config.ts` declares `projects: [...]` (line 65: the `unit`, `integration` and `integration-gcs` projects): Jest reads `cacheDirectory` per project config as well as at the top, so discovery must set it where Jest actually uses it for each project and prove it with `jest --showConfig` (the printed `cacheDirectory` of every project is under the base). Keep each config's other options untouched.
3. **The guard.** A new `architecture-check` detector `jest-cache-directory` finds every `jest.config.{ts,js,cjs,mjs}` outside `node_modules` (read from `repositoryFiles`, `src/cli.ts:181`, because the configs are outside every tsconfig `include`), runs `jest --showConfig` in its folder and fails when any project it resolves has a `cacheDirectory` outside `<jestCacheRoot()>/jest/` (or when Jest cannot resolve the config or resolves no project). A `/tmp` literal, `os.tmpdir()`, a missing key or any hand-built path fails with a message naming the file, the project, the resolved path and the helper. **Changed at PR review, 2026-12-03 (decided with the owner):** discovery chose a static reading that required a call of `jestCacheDirectory(...)`; three review rounds each found a new way to write a config that the static reader missed (a spread, a computed key, a reassigned `let`), so the check now asks Jest for the effective value, which leaves no way of writing the config to bypass it. The cost is about one second per config (about 11 s in `architecture-check`). A deliberate exception goes in `packages/architecture-check/architecture-policy.json` with an exact path, rationale, owner and review date (the repo's rule: no wildcard exceptions). Register it where the other detectors are registered (discovery reads the registry file) and cite it in `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors — the rules an agent trips while writing code, because `doc-detector-citations` requires a doc pointer.
4. **Docs that prescribe the workaround.** Rewrite the three rows of `docs/CI_TRAPS.md` that tell a contributor to clear `/tmp/jest_rs`: line 121 (a Playwright row; its `/tmp/node-compile-cache` half stays for Story 1), and lines 382 and 386 (§ Pre-push hook failures (`ci:fast`)). The cache is on disk now; the clear command is `rm -rf "$(node -p "require('./scripts/jest-cache-directory.cjs').jestCacheRoot()")/jest"` (not `${XDG_CACHE_HOME:-$HOME/.cache}`, which differs from the helper for a relative `XDG_CACHE_HOME`); the lasting rule is "do not put a cache under `/tmp`". Update the live instructions in `archive/td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (lines 81, 136 and 155: "clearing `/tmp/jest_rs`", "`/tmp/jest_rs` is cleared before every cold run") to the new location. `.claude/commands/pre-pr.md:177` has no cache remark (verified), so it and its `.agents/skills/pre-pr/SKILL.md` mirror are **not edited** and `scripts/codex-skill.sh` is not run. Add a short section to `docs/ENGINEERING_RULES_TESTING.md` next to § Node's default V8 heap limit: where the caches live, why (tmpfs counts as RAM and swap, and the earlyoom rule), how to clear them, the exact guarantee (the helper never reads `os.tmpdir()` or `TMPDIR`; an absolute `XDG_CACHE_HOME` the contributor points at tmpfs is theirs to avoid) and that a new Jest config must call the helper.
5. **Existing host (non-destructive).** The 2026-12-02 stopgap symlinks and `~/.cache/jest_rs` are left in place: nothing in the repo depends on them and nothing is deleted by this story. Verification compares an inventory taken before and after the run (below) instead of relying on `/tmp/jest_*` being absent, because a symlink, another OS user's `/tmp/jest_<uid>` or an earlier run can already be there. The PR body tells the owner the old link and `~/.cache/jest_rs` (about 1.9 GB) can be removed by hand.

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none. The helper honours the standard `XDG_CACHE_HOME` and introduces no new variable.

**Files to create/modify (locked at discovery, 2026-12-03):**
- `scripts/jest-cache-directory.cjs`, `scripts/jest-cache-directory.d.cts`, `scripts/jest-cache-directory.spec.cjs` (create: helper exporting `jestCacheDirectory(name)` and `jestCacheRoot()`; spec runs with `node --test`, shape of `scripts/integration-run.spec.cjs`)
- root `package.json` (modify: script `jest-cache-directory:test` = `node --test scripts/jest-cache-directory.spec.cjs`, next to `external-review:test`) and `.github/workflows/pr-quality.yml` (modify: a `pnpm jest-cache-directory:test` step after the `external-review:test` step, line ~49), because a `node --test` spec runs in CI only through a script and a step
- `apps/backend/jest.config.ts` (modify: a `cacheDirectory` const used by the three inline projects `unit`, `integration`, `integration-gcs` and the top level), `apps/bff/jest.config.ts`, `packages/architecture-check/jest.config.ts`, `packages/env-validation/jest.config.ts`, `packages/hotsite-templates/jest.config.ts`, `packages/http-utils/jest.config.ts`, `packages/infra-scripts/jest.config.ts`, `packages/nestjs-http/jest.config.ts`, `packages/observability/jest.config.ts`, `packages/types/jest.config.ts`, `packages/validation/jest.config.ts` (modify)
- `packages/architecture-check/src/detectors/jest-cache-directory.ts` and `jest-cache-directory.spec.ts` (create: detector with permanent positive and negative fixtures), `packages/architecture-check/src/cli.ts` (modify: register in the results array, reading `repositoryFiles`) and `src/index.ts` (modify: export); `packages/architecture-check/architecture-policy.json` (verify-only: no exception expected; a deliberate one uses `exceptions[]` with `rule`, `path`, `rationale`, `owner`, `reviewBy`)
- `docs/ENGINEERING_RULES_SHARED.md` (modify: list `jest-cache-directory` in § architecture-check detectors — the rules an agent trips while writing code, ~line 369), `docs/ENGINEERING_RULES_TESTING.md` (modify: new section beside § Node's default V8 heap limit), `docs/CI_TRAPS.md` (modify: rows at 121, 382, 386), `archive/td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (modify: lines 81, 136, 155)
- verify-only, not edited: `.claude/commands/pre-pr.md` (no cache remark at line 177) and `.agents/skills/pre-pr/SKILL.md`; `.claude/commands/pr-land.md:82`, `.claude/commands/external-review.md:66` and `scripts/external-review.sh:42` (their `/tmp` is for review logs, not Jest)

**Acceptance criteria — product:**
- [ ] A local Jest run (a package, the backend unit suite, the integration shards, the pre-push hook) writes its cache under the helper's base (`${XDG_CACHE_HOME}` when absolute, else `~/.cache`) in `ikaro/jest/` and creates no new entry under `/tmp/jest_*` (shown by a before/after inventory, below).
- [ ] With the cache warm, `/tmp` stays near its idle size after a full `ci:fast` (record `df -h /tmp` before and after in the PR body).
- [ ] A new Jest config, or a new inline project, whose resolved `cacheDirectory` is outside the helper's base (none set, `os.tmpdir()`, a `/tmp` path, any path Jest resolves elsewhere) fails `pnpm architecture-check` with a message naming the file, the project, the resolved path and the helper. The helper stays the authoring convention; the guard enforces the resolved value, so a path built another way that lands under the base also passes.
- [ ] No live doc or TD instruction still tells a contributor to `rm -rf /tmp/jest_rs`.

**Acceptance criteria — technical:**
- Unit (helper, `scripts/jest-cache-directory.spec.cjs`, run by `pnpm jest-cache-directory:test`):
  - [ ] the default is `<homedir>/.cache/ikaro/jest/<name>`
  - [ ] an absolute `XDG_CACHE_HOME` replaces the base (`<xdg>/ikaro/jest/<name>`)
  - [ ] a relative or empty `XDG_CACHE_HOME` is ignored (falls back to the home default)
  - [ ] negative guarantee: exporting `TMPDIR` (to a different path) leaves the result unchanged, so the helper never reads `TMPDIR` or `os.tmpdir()`
  - [ ] two names give two directories
  - [ ] `jestCacheRoot()` equals the parent of `jestCacheDirectory(x)`'s `jest` folder, so the documented clear command and the helper agree, including for a relative `XDG_CACHE_HOME`
- Unit (detector, `packages/architecture-check/src/detectors/jest-cache-directory.spec.ts`):
  - [ ] a config resolving under the helper's base passes, including every project of a multi-project config (the backend shape)
  - [ ] a resolved path outside the base fails, with file, project, path and the helper's name in the message: Jest's `os.tmpdir()` default, a hand-built path, a sibling that shares the base's prefix, an empty path
  - [ ] one project outside the base fails while a sibling under it passes
  - [ ] Jest cannot resolve the config, or resolves no project: fails closed
  - [ ] one test against real Jest and a real repository config (`packages/types/jest.config.ts`) passes; the same config with a reassigned `let`, a mutation, a spread and a computed key put in it was run once and failed with the real resolved path
  - [ ] a policy exception with `rationale`, `owner` and `reviewBy` passes; one missing a field is rejected
  - [ ] scanned-target count: no `jest.config.*` discovered gives `scannedTargets: 0` (the CLI fails the run); the real repo reports 11 targets and 0 findings
- Integration: n/a (tooling, no database).
- Tenant isolation: n/a (no tenant data).
- Verification run (named; commands, locations and results go in the PR body): (1) record an inventory first: `find /tmp/jest_* ~/.cache -maxdepth 1 -newer <marker>` style listing of `/tmp/jest_*` (including other users' folders, which are ignored) and of `~/.cache/ikaro`; (2) for each of the 11 configs `npx jest --showConfig` prints a `cacheDirectory` under the base (backend: `unit`, `integration` and `integration-gcs`, each project block); (3) `pnpm --filter @ikaro/types test`, `pnpm --filter @ikaro/backend test:unit`, one integration shard and the pre-push hook each write under `ikaro/jest/<package>` and change nothing under `/tmp/jest_*` (compare the inventory); (4) `df -h /tmp` before and after `ci:fast`.
- [ ] Live CI check (the story edits `.github/workflows/pr-quality.yml`): the PR's own `PR — Quality Gates` run executes the new `jest-cache-directory:test` step and the `architecture-check` job with the new detector, both green (the workflow has no `paths` filter, `pr-quality.yml` triggers on every pull request to `main`); every other job is green with no Jest cache step (the runner's home directory is writable). A failed or un-runnable check is a stuck condition.
- [ ] `pnpm architecture-check` clean on the diff (including `doc-detector-citations` and `doc-link-integrity`), `pnpm dep-cruise` passes with the `require` of `scripts/` from the configs, and `pnpm knip` reports nothing for the new files (checked at implementation: `dep-cruise` is clean; `knip` is a report-only step in `pr-quality.yml` and already exits 1 on findings that exist on `main`, none of them in this diff).
- E2E: none: covered by the verification run above.
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-03):**
- **Pattern:** none beyond plain composition: one pure function every config calls, plus a detector in the existing `architecture-check` registry that checks the resolved value through `jest --showConfig` (registered like `jest-fn-port-mock` and `doc-link-integrity`) — force: a default that silently resolves to RAM must fail a build, not live in a contributor's memory.
- **Decisions:** 1. Helper location → `scripts/jest-cache-directory.cjs` + `.d.cts` (decided by: evidence; configs are outside every tsconfig `include`, scripts hold `.cjs` helpers with `node --test` specs); 2. Detector strictness → at discovery the helper call (or a same-file const initialised by it) was required (decided by: user); changed at PR review to the resolved value from `jest --showConfig` under the helper's base, because a static reader kept missing ways of writing a config (decided by: user, 2026-12-03); 3. `pre-pr.md` and its mirror → not edited, no cache remark exists (evidence: `.claude/commands/pre-pr.md:177`; reviewer-accepted); 4. Clear command → derived from `jestCacheRoot()`, not `${XDG_CACHE_HOME:-$HOME/.cache}` (reviewer-accepted: a relative `XDG_CACHE_HOME` would clear the wrong folder); 5. Guarantee wording → the helper never reads `os.tmpdir()` or `TMPDIR`; it does not promise an absolute `XDG_CACHE_HOME` is disk-backed (reviewer-accepted); 6. Existing host → nothing deleted, verification by before/after inventory (reviewer-accepted); 7. The helper spec runs through a root `package.json` script and a `pr-quality.yml` step (evidence: `pr-quality.yml:42-50`); 8. TD62's live `/tmp/jest_rs` instructions are updated (reviewer-accepted); 9. `CI_TRAPS.md` rows are 121 (Playwright), 382, 386, not three rows of one section (evidence: `docs/CI_TRAPS.md`).
- **Design review:** `jestCacheDirectory`/`jestCacheRoot` → pure functions, no I/O, no port; second adapter n/a; provided by `scripts/jest-cache-directory.cjs`; likely next changes: a new package config adds one line (the detector forces it), another tool's cache reuses `jestCacheRoot()`. Detector → one `jest --showConfig` per config found in `repositoryFiles`, registered in `src/cli.ts`; next change: a new config extension is one glob.
- **Out of scope / Non-goals:** Story 1 (`NODE_COMPILE_CACHE`); a CI Jest cache step; Vitest; `/tmp` review logs (`scripts/external-review.sh`); deleting the stopgap symlinks or `~/.cache/jest_rs`; `pre-pr.md`.
- **Independent review:** Codex via `/external-review`, 1 round, VERDICT: CHANGES_REQUESTED (critical=0, important=5, minor=1), all accepted and reflected above; no second round (the rework followed the reviewer's own suggestions; no design the reviewer had not seen). No disagreements.
- **Not verified at discovery (checked at implementation, 2026-12-03):** `pnpm dep-cruise` accepts the `require('../../scripts/…')` from the configs (clean); `pnpm knip` is report-only in CI and flags none of the new files; `--showConfig` prints a `cacheDirectory` under `~/.cache/ikaro/jest/<package>` for all 11 configs (the backend for each of its 3 projects). Still not verified: whether `apps/web` Vitest writes under `/tmp`; the earlyoom log (unreadable by this user).

### Story 1 — Clear Node's compile cache at `/mark-done` (no script change) ✅ Done

**Agent:** devops
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_TESTING.md` § Where the Jest cache lives (the section the new one sits beside), `docs/CI_TRAPS.md` (the Playwright row that mentions `/tmp/node-compile-cache`), `.claude/commands/mark-done.md` (step 8a), `docs/CODE_STANDARDS.md`
**Dependencies:** Story 0 (Done)
**Pattern:** none: one shell step in a command file, no abstraction. Force: a cache keyed by file path grows once per checkout and its entries die with the worktree, so the right moment to clear it is the one that removes the worktree.

**Description:**
`typescript`, `eslint`, `prettier`, `jest`, `vitest` and `pnpm` itself call `module.enableCompileCache()`, so with `NODE_COMPILE_CACHE` unset every one of them writes to `<os.tmpdir()>/node-compile-cache` (measured 2026-12-03 with a fresh `TMPDIR`: eslint 9.7 MB, prettier 4.0 MB, `tsc` 3.9 MB, jest 2.6 MB, vitest 2.6 MB, `pnpm --version` 2.0 MB; one checkout's `pnpm lint` plus `pnpm type-check` wrote 18 MB, 2,189 files). Entries are keyed by file path as well as content (the same file at another path adds an entry), so the cache grows once per worktree and the entries of a removed worktree are dead weight: 582 MB on this host on 2026-12-03.

The story as first written (set `NODE_COMPILE_CACHE` or `NODE_DISABLE_COMPILE_CACHE=1` on the `tsc` scripts) cannot meet its own "unchanged" criterion: it covers about 22% of the writes, and no package script can stop `pnpm`'s own 2 MB. Whole `pnpm type-check` took 50.3 s and 53.2 s with the cache disabled and 48.9 s and 51.0 s with it warm, so timing is not a reason either way (the host was not quiet: another session ran Vitest). Decided with the owner (2026-12-03): leave every script as it is and clear the cache when a story is marked done. This is mitigation, not elimination: it bounds what accumulates between two `/mark-done` runs and nothing more.

1. **New step 8b in `.claude/commands/mark-done.md`**, right after step 8a, run for every story (a worktree story or a direct-branch story) and after 8a whether or not 8a removed anything. A failure of the step is reported, never fatal. No ask (same authorization as 8a). The command, with fixed roots, a name filter and an allowed-root check (the first draft derived the path from `os.tmpdir()` and a safety check rightly flagged a variable-derived `rm -rf`):
   ```bash
   U="$(id -u)"; : "${U:?}"
   for d in /tmp/node-compile-cache "${HOME:?}/.cache/node-compile-cache"; do
     r="$(realpath -e "$d" 2>/dev/null)"
     case "$r" in
       /tmp/node-compile-cache|"${HOME:?}"/.cache/node-compile-cache)
         find "${r:?}" -mindepth 2 -maxdepth 2 -type f -path "${r}/v*-${U}/*" -delete ;;
       *) echo "skip $d (missing, or not one of the two compile-cache folders)" ;;
     esac
   done
   ```
   It deletes only the plain files directly inside folders named `v*-<your uid>` (Node's shape: `v24.21.0-x64-964aae3f-1000`; a cache folder is flat, 0 subfolders in every tool measured) inside one of two exact folders, through the resolved path; a root that is a symlink is followed only when it resolves to exactly one of those two folders (the 2026-12-02 stopgap `/tmp/node-compile-cache` → `~/.cache/node-compile-cache`), any other target is skipped (a symlink to the Jest cache or to an unrelated folder under `/tmp` or `~/.cache` included), a matching child symlink is left alone, nothing ever recurses into a subfolder (so the Jest cache is not reachable even with `XDG_CACHE_HOME` set inside a compile-cache folder, where it sits in `<xdg>/ikaro/jest`), the emptied `v…` folders stay, and an empty `U` or `HOME` aborts the shell before `find` runs. There is no `rm -rf`. (Changed at PR review, 2026-12-03, decided by the owner: the first version used `rm -rf` of the whole `v*-<uid>` folder after an allowed-prefix check, then an exact-folder check; both could delete a Jest cache that lives inside a compile-cache folder, and `find … -type f -delete` over the flat files removes the whole class. The owner had asked to narrow the command further.) `realpath -e` is GNU coreutils (the host is Linux).
2. **Docs.** A new section `## Node's compile cache` in `docs/ENGINEERING_RULES_TESTING.md`, right after § Where the Jest cache lives: who writes the cache (the table above), that entries are path-keyed so growth is per checkout, why the scripts are not changed (the numbers above, and that `pnpm` writes before any script runs), the clear command (the same lines as step 8b) with the manual fallback "run it when `df -h /tmp` passes 60%", the narrow concurrency observation (see the verification run), and the Linux-only note. `docs/CI_TRAPS.md` line 121's second half (delete `/tmp/node-compile-cache`) points at that section instead of repeating a bare `rm`.
3. **Mirror.** `bash scripts/codex-skill.sh` regenerates `.agents/skills/mark-done/SKILL.md`. All `.claude/commands/*.md` files were byte-identical to their mirrors at discovery, so the diff must contain only `mark-done`; check `git status` after (the script also rewrites the vendored skill folders).

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none. No `package.json`, helper or detector changes.

**Files to create/modify (locked at discovery, 2026-12-03):**
- `.claude/commands/mark-done.md` (modify: new step 8b between 8a, line ~103, and step 9)
- `.agents/skills/mark-done/SKILL.md` (modify: regenerated with `bash scripts/codex-skill.sh`; nothing else under `.agents/skills/` may change)
- `docs/ENGINEERING_RULES_TESTING.md` (modify: new section `## Node's compile cache` after § Where the Jest cache lives, before § An integration test seeding fixtures)
- `docs/CI_TRAPS.md` (modify: the Playwright row at line 121)
- `td/TD70-JEST-NODE-CACHE-OFF-TMPFS.md` (modify: this story's heading and State line at `/mark-done`)
- verify-only, not edited: the 13 `package.json` files that run `tsc` (29 scripts), root `package.json`, `.githooks/pre-push`, `.github/workflows/*.yml` and `scripts/*.sh` (none calls `tsc` directly; CI and the hook go through the pnpm scripts), `scripts/jest-cache-directory.cjs` (the compile-cache command does not use it), `scripts/codex-skill.sh`

**Acceptance criteria — product:**
- [ ] After `/mark-done`, `/tmp/node-compile-cache` and `~/.cache/node-compile-cache` hold no cache file of yours (the files directly inside `v*-<your uid>` folders; the emptied folder shells stay, a few bytes that Node reuses; `du -sm` before and after in the PR body), and the Jest cache (`~/.cache/ikaro/jest`) is untouched.
- [ ] The docs state what accumulates between two `/mark-done` runs (18 MB for one lint plus type-check cycle in one checkout path, measured 2026-12-03) and the manual fallback (`df -h /tmp` above 60%), so a long-running or interrupted story has a documented remedy.
- [ ] No live doc says the repo's scripts set, move or disable the compile cache, and `docs/CI_TRAPS.md` line 121 points at the new section.

**Acceptance criteria — technical:**
- Unit: none: a step in a command file and docs (nothing to unit-test); the verification run below is the proof.
- Integration: n/a.
- Tenant isolation: n/a.
- E2E: none.
- Verification run (commands and results in the PR body), against a scratch tree with the two roots replaced, using the same `case` structure as step 8b:
  - [ ] the cache files directly inside own-uid `v*-<uid>` folders are deleted and the emptied folder shell stays; the files of a `v*-99999` folder (another user) and a non-matching sibling (a Jest-shaped folder) are kept
  - [ ] a `/tmp` root that is a symlink to `~/.cache/node-compile-cache` is followed (contents cleared, the link stays)
  - [ ] a root that is a symlink to any other folder is skipped and its target is intact, each tried with a real deletion in the scratch tree: a folder outside `/tmp` and `~/.cache`, an unrelated folder under `/tmp`, and a copy of the Jest cache folder holding a matching `v*-<uid>` child
  - [ ] a matching child symlink is left alone and its target is intact
  - [ ] with `XDG_CACHE_HOME` set to a folder inside a compile-cache folder (`…/node-compile-cache/v1-<uid>`), the Jest cache at `<xdg>/ikaro/jest` survives a real run, and the previous `rm -rf` text deletes it (mutation check)
  - [ ] both roots absent, and an existing but empty root, exit 0
  - [ ] an empty `U` or `HOME` aborts before any `rm` (nothing deleted)
  - [ ] concurrent use: `tsc` (four at once), eslint, jest, prettier and `pnpm` run to exit 0 while the cache folder is deleted repeatedly (observed with Node v24.21.0, `typescript` 5.9.3 and 6.0.3; the docs say exactly this and no more: a failed cache flush only re-warms, and other Node or tool versions are not covered)
  - [ ] the shipped step run once for real on this host over cache entries a real Node tool run (any of eslint, prettier, `tsc`, jest or `pnpm` writes them) just wrote through the stopgap symlink: `du -sm ~/.cache/node-compile-cache` before and after, and `ls -l /tmp/node-compile-cache` still shows the link
  - [ ] `git status` after `bash scripts/codex-skill.sh` shows only `.agents/skills/mark-done/SKILL.md` besides the edited docs
- [ ] `pnpm architecture-check` clean (including `doc-link-integrity` for the new section's pointers) and `pnpm prettier --check .` clean.
- [ ] Live CI check: none beyond the PR's own `PR — Quality Gates` run (no workflow, script or `.github/` file changes); its prettier and `architecture-check` jobs are green.
- [ ] Coverage ≥80% on changed code (no changed code)
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-03):**
- **Pattern:** none: plain composition (one shell step) — force: a path-keyed cache grows once per checkout and its entries die with the worktree, so it is cleared where the worktree is removed.
- **Decisions:** 1. Design → clear the compile cache at `/mark-done`, no script edits (decided by: user, 2026-12-03; evidence: eslint, prettier, jest, vitest and `pnpm` all write the default folder, `pnpm` writes 2 MB before any script runs, entries are path-keyed, whole `pnpm type-check` is about 2 s faster warm: 50.3/53.2 s disabled vs 48.9/51.0 s warm). 2. The story's two original criteria are replaced: "type-check and lint leave `/tmp/node-compile-cache` unchanged" (unreachable, see above) and the three-way timing comparison (not needed; the numbers above are indicative, the host was busy) (decided by: user, 2026-12-03). 3. Command shape → fixed literal roots, an exact-folder check on the `realpath -e` result, `v*-<uid>` name filter, `find -mindepth 2 -maxdepth 2 -type f -delete` over the flat cache files instead of `rm -rf`, `${X:?}` guards (decided by: user, 2026-12-03, after a safety check flagged the first `os.tmpdir()`-derived draft and the owner asked to narrow it; the `find` form was chosen by the owner at PR review among three options after a reviewer showed that `rm -rf` of a whole `v*-<uid>` folder could delete a Jest cache living inside it). 4. Step 8b runs for every story, after 8a regardless of its result, failure reported not fatal (author default; reviewer's open point answered). 5. The Jest cache is never cleared by this step (evidence: `docs/CI_TRAPS.md` line 386, another session may be running Jest). 6. The stopgap symlink `/tmp/node-compile-cache` → `~/.cache/node-compile-cache` stays; the first real run clears its contents, and the owner can delete the link by hand. 7. No detector and no spec for the `tsc` scripts (nothing is changed there).
- **Design review:** no new component: one shell step in a command file and one docs section. Likely next changes: a new Node tool needs nothing (the step clears by folder shape); a changed `TMPDIR` default needs the roots in the step edited (1 file plus its mirror).
- **Out of scope / Non-goals:** relocating or disabling the cache in scripts; a detector; Vitest or Playwright caches other than the compile cache; the CI runners; clearing the Jest cache; macOS support for `realpath -e`; the owner's auto-memory notes about clearing the cache before local E2E.
- **Independent review:** Codex via `/external-review`, 2 rounds. Round 1: CHANGES_REQUESTED (critical=0, important=3, minor=1): the timing evidence was not from a quiet host, lint and `ci:fast` were missing from the verification, unconditional shared cleanup was unscoped; all accepted and reflected (the decision moved off timing, scope narrowed to own-uid folders, per-tool writers measured). Round 2: BLOCKED_NEEDS_DECISION (critical=0, important=3, minor=1): the "unchanged" criterion had no replacement, symlink shapes and the trigger were unspecified, concurrency evidence covered only `tsc`; the owner decided the design, and the rest is in the story above (replacement criteria, tested symlink shapes, trigger, eslint/jest/prettier/pnpm tested under deletion). The review's point that "no complete fix exists in the repo" was too broad is accepted: the claim is limited to package scripts. No disagreement left open.
- **Not verified:** whether the 582 MB came only from already-removed worktrees; behavior on macOS or with other Node, `typescript` or tool versions; concurrent deletion for tools other than the five tested; the earlyoom log (unreadable by this user); whether `bash scripts/codex-skill.sh` leaves the vendored skill folders byte-identical (check `git status` at implementation).
