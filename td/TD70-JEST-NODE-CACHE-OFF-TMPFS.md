# TD70 — JEST-NODE-CACHE-OFF-TMPFS

## Status

- **Type**: Technical Debt / Local developer and agent environment (test tooling)
- **Priority**: Medium (no production risk and never a code failure, but it has killed the pre-push hook and background runs in three separate stories and each time cost a retry or a review round; the documented remedy is itself a workaround)
- **Context**: every Jest config (`apps/backend`, `apps/bff`, nine `packages/*`), `scripts/`, `packages/architecture-check`, root and app `package.json` scripts, and the docs and skill text that tell people to clear `/tmp/jest_rs`
- **Created**: 2026-12-02
- **Discovered**: M26-S27 (PR #874), 2026-12-02. The pre-push hook's backend unit run ended with 748 of 749 suites passed (9,051 tests) and one `Test suite failed to run` for `signal=SIGTERM`; earlier the same day the Claude Code harness stopped a background `git push` for low memory. With no test or app process running, `/tmp` held 2.7 GB.
- **State**: Story 0 ✅ Done (PR #879, merged 2026-12-03). Story 1 remains open and begins with `/story-discovery`; it reuses the cache base directory Story 0 defined.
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

- One cache per tool under that base (`ikaro/jest/<package>`, `ikaro/node-compile`), shared by every worktree of the checkout. Jest keys its transform cache on file contents and config, and its haste map on the root, so worktrees at different paths do not collide, and a new worktree starts warm instead of rebuilding about 1.9 GB.
- The location comes from one helper, not from eleven copies of a path.
- The guard is an `architecture-check` detector (the repo's mechanism for "a rule contributors forget"), not a doc line.

Rejected, with reasons:

- **`export TMPDIR=~/.cache/tmp` in the shell profile.** Per machine, enforced for nobody else, and it moves every tool's temp files including the agent harness's own scratch directory, whose behaviour with a custom `TMPDIR` is unknown.
- **Symlinks from `/tmp` (the 2026-12-02 stopgap).** Lost at reboot, and defeated by the documented `rm -rf /tmp/jest_rs`.
- **`node_modules/.cache/jest` per checkout.** Standard for tool caches, but every worktree (the repo uses one per story) would build and keep its own multi-GB copy and start cold.
- **Shrinking the problem (fewer workers, more shards, "check the machine" before each run).** That is the current workaround; it treats a memory symptom and leaves 1.9 GB resident.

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
4. **Docs that prescribe the workaround.** Rewrite the three rows of `docs/CI_TRAPS.md` that tell a contributor to clear `/tmp/jest_rs`: line 121 (a Playwright row; its `/tmp/node-compile-cache` half stays for Story 1), and lines 382 and 386 (§ Pre-push hook failures (`ci:fast`)). The cache is on disk now; the clear command is `rm -rf "$(node -p "require('./scripts/jest-cache-directory.cjs').jestCacheRoot()")/jest"` (not `${XDG_CACHE_HOME:-$HOME/.cache}`, which differs from the helper for a relative `XDG_CACHE_HOME`); the lasting rule is "do not put a cache under `/tmp`". Update the live instructions in `td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (lines 81, 136 and 155: "clearing `/tmp/jest_rs`", "`/tmp/jest_rs` is cleared before every cold run") to the new location. `.claude/commands/pre-pr.md:177` has no cache remark (verified), so it and its `.agents/skills/pre-pr/SKILL.md` mirror are **not edited** and `scripts/codex-skill.sh` is not run. Add a short section to `docs/ENGINEERING_RULES_TESTING.md` next to § Node's default V8 heap limit: where the caches live, why (tmpfs counts as RAM and swap, and the earlyoom rule), how to clear them, the exact guarantee (the helper never reads `os.tmpdir()` or `TMPDIR`; an absolute `XDG_CACHE_HOME` the contributor points at tmpfs is theirs to avoid) and that a new Jest config must call the helper.
5. **Existing host (non-destructive).** The 2026-12-02 stopgap symlinks and `~/.cache/jest_rs` are left in place: nothing in the repo depends on them and nothing is deleted by this story. Verification compares an inventory taken before and after the run (below) instead of relying on `/tmp/jest_*` being absent, because a symlink, another OS user's `/tmp/jest_<uid>` or an earlier run can already be there. The PR body tells the owner the old link and `~/.cache/jest_rs` (about 1.9 GB) can be removed by hand.

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none. The helper honours the standard `XDG_CACHE_HOME` and introduces no new variable.

**Files to create/modify (locked at discovery, 2026-12-03):**
- `scripts/jest-cache-directory.cjs`, `scripts/jest-cache-directory.d.cts`, `scripts/jest-cache-directory.spec.cjs` (create: helper exporting `jestCacheDirectory(name)` and `jestCacheRoot()`; spec runs with `node --test`, shape of `scripts/integration-run.spec.cjs`)
- root `package.json` (modify: script `jest-cache-directory:test` = `node --test scripts/jest-cache-directory.spec.cjs`, next to `external-review:test`) and `.github/workflows/pr-quality.yml` (modify: a `pnpm jest-cache-directory:test` step after the `external-review:test` step, line ~49), because a `node --test` spec runs in CI only through a script and a step
- `apps/backend/jest.config.ts` (modify: a `cacheDirectory` const used by the three inline projects `unit`, `integration`, `integration-gcs` and the top level), `apps/bff/jest.config.ts`, `packages/architecture-check/jest.config.ts`, `packages/env-validation/jest.config.ts`, `packages/hotsite-templates/jest.config.ts`, `packages/http-utils/jest.config.ts`, `packages/infra-scripts/jest.config.ts`, `packages/nestjs-http/jest.config.ts`, `packages/observability/jest.config.ts`, `packages/types/jest.config.ts`, `packages/validation/jest.config.ts` (modify)
- `packages/architecture-check/src/detectors/jest-cache-directory.ts` and `jest-cache-directory.spec.ts` (create: detector with permanent positive and negative fixtures), `packages/architecture-check/src/cli.ts` (modify: register in the results array, reading `repositoryFiles`) and `src/index.ts` (modify: export); `packages/architecture-check/architecture-policy.json` (verify-only: no exception expected; a deliberate one uses `exceptions[]` with `rule`, `path`, `rationale`, `owner`, `reviewBy`)
- `docs/ENGINEERING_RULES_SHARED.md` (modify: list `jest-cache-directory` in § architecture-check detectors — the rules an agent trips while writing code, ~line 369), `docs/ENGINEERING_RULES_TESTING.md` (modify: new section beside § Node's default V8 heap limit), `docs/CI_TRAPS.md` (modify: rows at 121, 382, 386), `td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md` (modify: lines 81, 136, 155)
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

### Story 1 — Move or disable Node's compile cache for `tsc`

**Agent:** devops
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_TESTING.md` (the section Story 0 adds), `docs/CODE_STANDARDS.md`
**Dependencies:** Story 0 (it defines the `ikaro` cache base directory this story reuses)
**Pattern:** plain composition: one environment setting in the entry points that run `tsc`, no new abstraction.

**Description:**
`typescript` (5.9.3 and 6.0.3, `lib/tsc.js` and `tsserver.js`) calls `module.enableCompileCache()`; with `NODE_COMPILE_CACHE` unset Node uses `<os.tmpdir()>/node-compile-cache` (487 MB on 2026-12-02, one `v<node>-<arch>-<hash>-<uid>` folder per Node and TypeScript build). The repo sets nothing, so every `pnpm type-check`, `pnpm lint` (typed rules) and `pnpm ci:fast` grows a RAM-backed cache.

Decide with a measurement, not by taste:

1. **Measure** `pnpm type-check` (three apps), cold and warm, for each of three settings: the default (cache in tmpfs), `NODE_COMPILE_CACHE=<base>/node-compile` (cache on disk), `NODE_DISABLE_COMPILE_CACHE=1` (no cache). Record wall time and the cache size after each, on a quiet host (`free -m` before; nothing else running).
2. **Choose.** If the on-disk cache is within about 10% of the default warm time, set `NODE_COMPILE_CACHE` to `<base>/node-compile` where the type-check and lint entry points run (the root and per-app `package.json` scripts that invoke `tsc`; read the real script names before editing, do not assume them). If the cache saves under a few seconds, set `NODE_DISABLE_COMPILE_CACHE=1` there instead and delete the idea of a cache. Either way the setting lives in the repo, not in a profile.
3. **Resolve the base** from Story 0's helper logic (the same `XDG_CACHE_HOME` rule) rather than repeating it in shell; if a script cannot call the helper, document the one line it uses.
4. **Document** the choice and the measured numbers in the section Story 0 adds to `docs/ENGINEERING_RULES_TESTING.md`.

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** the environment variable `NODE_COMPILE_CACHE` (a standard Node variable, set by the repo's scripts only) or `NODE_DISABLE_COMPILE_CACHE`; no new application variable.

**Files to create/modify:**
- the root `package.json` and the per-app `package.json` scripts that run `tsc` or typed lint (modify: read the real script names first; do not edit one that does not call `tsc`)
- `docs/ENGINEERING_RULES_TESTING.md` (modify: the measured numbers and the decision)

**Acceptance criteria — product:**
- [ ] Running type-check and lint locally leaves `/tmp/node-compile-cache` absent or unchanged in size (record `du -sm` before and after in the PR body).
- [ ] The type-check wall time with the chosen setting is within the measured tolerance; the numbers of all three settings are in the PR body.

**Acceptance criteria — technical:**
- Unit: none: configuration of existing scripts only (no new logic to unit-test); if Story 1 adds a script helper, it gets its own spec.
- Integration: n/a.
- Tenant isolation: n/a.
- E2E: none: covered by the verification run (`pnpm type-check`, `pnpm lint`, `pnpm ci:fast` green locally and in CI).
- [ ] `pnpm type-check`, `pnpm lint` and `pnpm architecture-check` clean; CI green with the same scripts (the runner's home directory is writable).
- [ ] Coverage ≥80% on changed code (no changed code expected)
- [ ] `tsc --noEmit` clean, lint clean
