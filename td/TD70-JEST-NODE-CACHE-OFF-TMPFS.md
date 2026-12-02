# TD70 — JEST-NODE-CACHE-OFF-TMPFS

## Status

- **Type**: Technical Debt / Local developer and agent environment (test tooling)
- **Priority**: Medium (no production risk and never a code failure, but it has killed the pre-push hook and background runs in three separate stories and each time cost a retry or a review round; the documented remedy is itself a workaround)
- **Context**: every Jest config (`apps/backend`, `apps/bff`, nine `packages/*`), `scripts/`, `packages/architecture-check`, root and app `package.json` scripts, and the docs and skill text that tell people to clear `/tmp/jest_rs`
- **Created**: 2026-12-02
- **Discovered**: M26-S27 (PR #874), 2026-12-02. The pre-push hook's backend unit run ended with 748 of 749 suites passed (9,051 tests) and one `Test suite failed to run` for `signal=SIGTERM`; earlier the same day the Claude Code harness stopped a background `git push` for low memory. With no test or app process running, `/tmp` held 2.7 GB.
- **State**: Open — two independent stories, each begins with `/story-discovery`. Story 0 first (it defines the cache base directory Story 1 reuses).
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

### Story 0 — Explicit disk-backed `cacheDirectory` in every Jest config, with a guard and the docs

**Agent:** devops
**Complexity:** M
**Docs to load:** `docs/CI_TRAPS.md` § Pre-push hook failures (`ci:fast`), `docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit, `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors — the rules an agent trips while writing code, `docs/TESTING_STRATEGY.md` (Running Playwright locally, for the no-repo-change environment notes), `docs/CODE_STANDARDS.md`, `.claude/commands/pre-pr.md` (the "check the machine" paragraph)
**Dependencies:** none
**Pattern:** plain composition for the helper (one pure function every config calls); the guard is a static detector in the existing `architecture-check` registry (the same shape as `jest-fn-port-mock` or `test-harness-registration`). The force: a default that silently resolves to RAM must fail a build, not live in a contributor's memory.

**Discovered:** 2026-12-02, M26-S27 (PR #874): a pre-push hook killed by SIGTERM with every test green.
**Root cause:** none of the 11 Jest configs sets `cacheDirectory`, so Jest's default (`os.tmpdir()/jest_<uid>`, `jest-config/build/index.js:758-770`) puts the cache in the RAM-backed `/tmp`.

**Description:**
Give every Jest config an explicit `cacheDirectory` on disk and make that unforgettable.

1. **Helper.** One function, `jestCacheDirectory(name: string): string`, returns `<base>/jest/<name>` where `<base>` is `process.env.XDG_CACHE_HOME` if it is set and absolute, else `os.homedir() + '/.cache'`, then `/ikaro`. It never reads `os.tmpdir()` and never reads `TMPDIR`, so a contributor who exports `TMPDIR` cannot send it back to tmpfs. `name` is the package folder (`backend`, `bff`, `types`, ...), so two configs never share a haste map.
   *Where it lives is a discovery decision with one constraint:* every config must import it without a build step (Jest loads `jest.config.ts` through `ts-node`) and without breaking the package's own `tsc --noEmit` (`rootDir`/`include`). Candidates, in the order to try: (a) `scripts/jest-cache-directory.cjs` plus a typed `.d.cts` (`scripts/` already holds `.cjs` helpers such as `integration-run.cjs`); (b) a one-file workspace package. Prefer (a) unless `tsc` objects.
2. **The 11 configs.** Add `cacheDirectory: jestCacheDirectory('<package>')`. `apps/backend/jest.config.ts` declares `projects: [...]` (line 65: the `unit`, `integration` and `integration-gcs` projects): Jest reads `cacheDirectory` per project config as well as at the top, so discovery must set it where Jest actually uses it for each project and prove it with `jest --showConfig` (the printed `cacheDirectory` of every project is under the base). Keep each config's other options untouched.
3. **The guard.** A new `architecture-check` detector `jest-cache-directory` scans every `jest.config.{ts,js,cjs,mjs}` outside `node_modules` and fails when a config (or a project inside it) sets no `cacheDirectory`, or sets one that is a literal under `/tmp`, `os.tmpdir()` or `process.env.TMPDIR`. A deliberate exception goes in `packages/architecture-check/architecture-policy.json` with an exact path, rationale, owner and review date (the repo's rule: no wildcard exceptions). Register it where the other detectors are registered (discovery reads the registry file) and cite it in `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors — the rules an agent trips while writing code, because `doc-detector-citations` requires a doc pointer.
4. **Docs and skill text that prescribe the workaround.** Rewrite the three rows of `docs/CI_TRAPS.md` § Pre-push hook failures (`ci:fast`) that say "`/tmp` is a tmpfs here, so the Jest cache (`/tmp/jest_rs`) counts as RAM too … `rm -rf /tmp/jest_rs`": the cache is on disk now, the new clear command is `rm -rf "${XDG_CACHE_HOME:-$HOME/.cache}/ikaro/jest"`, and the lasting rule is "do not put a cache under `/tmp`". Update `.claude/commands/pre-pr.md` (the "check the machine" paragraph: the 6 GB-free threshold and the `pgrep` advice stay, the cache remark goes) and regenerate the `.agents/skills/<name>/SKILL.md` mirror with `bash scripts/codex-skill.sh` in the same commit. Add a short section to `docs/ENGINEERING_RULES_TESTING.md` next to § Node's default V8 heap limit: where the caches live, why (tmpfs counts as RAM and swap, and the earlyoom rule), how to clear them, and that a new Jest config must call the helper.
5. **Migration of an existing host.** The stopgap symlinks from 2026-12-02 (`/tmp/jest_rs` and `/tmp/node-compile-cache` pointing into `~/.cache`) and any leftover `/tmp/jest_*` are removed by hand once; the PR body says so. Nothing in the repo may depend on them.

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none. The helper honours the standard `XDG_CACHE_HOME` and introduces no new variable.

**Files to create/modify:**
- `scripts/jest-cache-directory.cjs` (+ `scripts/jest-cache-directory.d.cts`, and its spec, placed where `scripts/*.spec.cjs` live, see `scripts/external-review.spec.cjs`) (create: the helper, unless discovery picks the package alternative)
- `apps/backend/jest.config.ts`, `apps/bff/jest.config.ts`, `packages/architecture-check/jest.config.ts`, `packages/env-validation/jest.config.ts`, `packages/hotsite-templates/jest.config.ts`, `packages/http-utils/jest.config.ts`, `packages/infra-scripts/jest.config.ts`, `packages/nestjs-http/jest.config.ts`, `packages/observability/jest.config.ts`, `packages/types/jest.config.ts`, `packages/validation/jest.config.ts` (modify)
- `packages/architecture-check/src/detectors/jest-cache-directory.ts` (+ `jest-cache-directory.spec.ts`) (create), the detector registry file in `packages/architecture-check/src/` (modify: register it), `packages/architecture-check/architecture-policy.json` (modify only if an exception is needed)
- `docs/CI_TRAPS.md`, `docs/ENGINEERING_RULES_TESTING.md`, `docs/ENGINEERING_RULES_SHARED.md`, `.claude/commands/pre-pr.md` and its `.agents/skills/pre-pr/SKILL.md` mirror (modify)

**Acceptance criteria — product:**
- [ ] A local Jest run (a package, the backend unit suite, the integration shards, the pre-push hook) writes its cache under `${XDG_CACHE_HOME:-$HOME/.cache}/ikaro/jest/` and creates nothing under `/tmp/jest_*`.
- [ ] With the cache warm, `/tmp` stays near its idle size after a full `ci:fast` (record `df -h /tmp` before and after in the PR body).
- [ ] A new Jest config that sets no `cacheDirectory`, or points one into `/tmp`, fails `pnpm architecture-check` with a message naming the file and the helper.
- [ ] No doc or skill text still tells a contributor to `rm -rf /tmp/jest_rs`.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Helper spec: the default is `<homedir>/.cache/ikaro/jest/<name>`; an absolute `XDG_CACHE_HOME` replaces the base and a relative one is ignored; the result never starts with `os.tmpdir()` even when `TMPDIR` is exported to a different path; two names give two directories.
  - [ ] Detector spec (`jest-cache-directory.spec.ts`): a config with the helper passes; no `cacheDirectory` fails; a `/tmp/...` literal fails; `os.tmpdir()` fails; a `projects` entry without it fails; a policy exception with a rationale passes; a malformed exception is rejected.
- Integration: n/a (tooling, no database).
- Tenant isolation: n/a (no tenant data).
- Verification run (named, results in the PR body): for each of the 11 configs `npx jest --showConfig --selectProjects <each project>` prints a `cacheDirectory` under the base; `pnpm --filter @ikaro/types test` followed by `ls "${XDG_CACHE_HOME:-$HOME/.cache}/ikaro/jest"` shows the cache and `ls -d /tmp/jest_*` finds none created by the run (the 2026-12-02 symlinks removed first).
- [ ] CI is green with no Jest cache step (the runner's home directory is writable).
- [ ] `pnpm architecture-check` clean on the diff, `docs/` pointer checks pass, `.agents` mirror regenerated.
- E2E: none: covered by the verification run above.
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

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
