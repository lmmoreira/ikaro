# CI Traps — Ikaro

> **When to load:** a CI, SonarCloud, Prettier, Zod, NestJS DI or pre-push failure, or before a first commit to avoid one; coding mistakes that block a merge are in `docs/ANTI_PATTERNS.md`.
> **Tags:** infra, testing

> Failures this project repeatedly produces in CI and SonarCloud.
> Check your code against this list before the first commit — fixing pre-push is much cheaper than fixing post-push.

---

## SonarCloud violations (block CI)

These are flagged as bugs/code smells and cause the Quality Gate to fail.

| Rule | Wrong ❌ | Correct ✅ |
|------|---------|-----------|
| **S1940** Negated condition | `dto.x !== undefined ? dto.x : fallback` | `dto.x ?? fallback` |
| **S1940** Negated condition (nullable) | `dto.x !== undefined ? dto.x : existing` | `dto.x === undefined ? existing : dto.x` (flip branch) |
| **S3358** Nested ternary | `a ? b ? c : d : e` | flat `if / else if / else` block |
| **S6582** Optional chain | `x && x.y` | `x?.y` |
| **S1788** Default param order | `fn(required, optional = 1, second: string)` | `fn(required, second: string, optional = 1)` |
| **S1874** Deprecated React submit event type | `FormEvent<HTMLFormElement>` in a submit handler | `SubmitEvent<HTMLFormElement>` |
| **S2933** Member never reassigned | `private props: XxxProps` · `private updatedAt = new Date()` | `private readonly props: XxxProps` · `private readonly updatedAt = new Date()` |
| **Duplicate class** | `StaffInvited` defined in both `staff/` and `platform/` | event lives in the **publishing** context only |
| **Unused variable** | `const _x = ...` | remove it entirely |
| **S2699** No assertion in test | Integration test that uses only supertest's `.expect(403)` — SonarCloud does not recognise chained supertest `.expect()` as a Jest assertion | Capture the response (`const res = await request(...).set(...)`) then add `expect(res.status).toBe(403)` |
| **void operator** | `void tenantId;` to suppress an unused-parameter warning | Use an underscore prefix: `_tenantId` in the method signature |
| **S7763** Re-export written as import-then-export | `import type { IssueChargeOutcome } from '../services/x'; export type { IssueChargeOutcome };` (typical when a type moves into a service and the old file keeps re-exporting it) | `export type { IssueChargeOutcome } from '../services/x';` (keep a separate `import` only if the file also uses the type itself) |
| **S7776** Array membership check on a fixed set | `const MODULE_TYPES: readonly T[] = [...]; MODULE_TYPES.includes(x)` | `const MODULE_TYPES: ReadonlySet<T> = new Set([...]); MODULE_TYPES.has(x)` |
| **S7765** `.some()` used to test membership | `LIVE_KEYS.some((key) => key === value)` | `LIVE_KEYS.includes(value)`, or a `Set` with `.has(value)`. A `readonly Literal[]` rejects a plain `string` argument to `.includes`, so build the set as `new Set<string>(LIVE_KEYS)` instead of casting |
| **S2187** "Add some tests to this file" on a `.spec.ts` | The spec's only content is a call to a shared-suite helper (`runBillingProviderContract(...)`), so Sonar sees no `it` | Put one real `it` in the file (for example one that pins a property of the harness the suite runs on); the helper's own cases still run |
| **S3776** Cognitive Complexity > 15 | One method with several sequential/nested `if` cap-checks or branches — common in a use case enforcing many independent business rules in order | Extract each cohesive branch (e.g. "existing session" vs. "new session" resolution, a shared sub-check both paths call) into its own private method. Behavior stays identical; only the call graph changes. See `SendChatMessageUseCase` (M19-S05, PR #360) for a real 21→under-15 refactor |
| Mutating array method (`.reverse()`, `.sort()`, `.splice()`) chained mid-expression | `return entities.reverse().map(...)` — reads as a pure chain but `.reverse()` mutates `entities` in place and returns the same reference | `entities.reverse(); return entities.map(...);` as two statements — or `entities.toReversed().map(...)` if the project's tsconfig `lib` target is ES2023+ (this repo's isn't, as of 2026-08) |

**S2933 appears in two recurring spots:**
- **Aggregate `props` field** — `private props: XxxProps` set once in the constructor, then its *contents* mutate via `increment()` / `decrement()`. `readonly` applies to the reference, not the object's internals — this is always safe to add.
- **Builder fields without a `withXxx()` setter** — any field you initialise but never provide a fluent setter for is effectively final. Add `readonly`; if you later need a setter, the compiler will stop you.

---

## Zod v4 format (block CI via SonarCloud)

| Wrong ❌ | Correct ✅ |
|---------|-----------|
| `z.string().uuid()` | `z.uuid()` |
| `z.string().email()` | `z.email()` |
| `z.string().url()` | `z.url()` |

The chained forms are deprecated in Zod v4. SonarCloud (S1874) flags them; no ESLint rule covers it.

---

## Prettier violations (block CI)

| Trap | Details |
|------|---------|
| Line > 100 chars | Prettier enforces `printWidth: 100` — break chained calls at each `.` |
| Import not sorted | Prettier/ESLint auto-orders imports — don't manually reorder |
| Trailing comma missing | Prettier adds trailing commas in multi-line — let it |
| Prettier run from a subfolder | `.prettierignore` is read from the current directory only, so `cd apps/backend && prettier --write ../../docs/X.md` skips the root file that exempts `docs/`, `plan/` and `*.md`, and reformats the whole document (M26-S10: about 1,200 lines of `docs/USE_CASES.md`). Run prettier from the repo root and never on a markdown file |

Run `pnpm prettier --write .` locally before committing. Never fix Prettier issues by hand — re-run the formatter.

---

## TypeScript strict violations (block CI via `tsc --noEmit`)

| Pattern | Problem | Fix |
|---------|---------|-----|
| `as any` | Banned by `strict: true` | Use proper type or `as unknown as T` with a justification comment |
| `@ts-ignore` | Banned | Fix the underlying type error |
| Passing `AddressProps` where `Address` VO is expected | Type mismatch | Use `Address.create({ ...dto.address, complement: dto.address.complement ?? undefined })` |
| `complement: string \| null \| undefined` passed to VO | VO `create()` expects `string \| undefined` | Normalise: `complement: dto.complement ?? undefined` |
| `testAddress()` return type | Returns an `Address` VO (`testAddressProps()` returns the plain `AddressProps`) | For a use case DTO that takes raw props, use `testAddressProps()`; don't pass `testAddress()` to `Address.create()` |

---

## NestJS DI failures (crash at integration test startup)

These appear as `Nest can't resolve dependencies of XxxUseCase (?, ...)` in test output.

| Symptom | Root cause | Fix |
|---------|-----------|-----|
| `Nest can't resolve IEventBus` | `EventBusModule` missing from integration app | Add `EventBusModule` to `imports[]` in the integration app helper |
| `Nest can't resolve ITransactionManager` | `TransactionManagerModule` missing | Add `TransactionManagerModule` |
| `Cannot read properties of undefined` (reading `tenantId`) | `RequestModule` missing from the **context module** — not just the test app | Add `RequestModule` to the context's own `xxx.module.ts` `imports[]` |
| `Nest can't resolve IXxxRepository` | `{ provide: XXX_REPOSITORY, useClass: TypeOrmXxxRepository }` missing from `providers[]` | Add the provider entry to the module |
| TypeORM entity not registered | Entity class not in `entities[]` of `TypeOrmModule.forRoot` | Add entity to the integration app's `forRoot` entity list |
| `ProvisionTenantUseCase` DI crash | `EventBusModule` missing — `PlatformModule` always needs it | Add `EventBusModule` + `.overrideProvider(EVENT_BUS).useValue(new InMemoryEventBus())` and `.overrideProvider(EVENT_BUS_TRANSPORT).useValue(...)` (the same instance) |

---

## Integration test runtime failures

| Symptom | Root cause | Fix |
|---------|-----------|-----|
| Pub/Sub idempotency: `newCount > countBeforeRedeliver` fails randomly | Parallel integration tests publish same-named events on shared subscriptions | Scope the dispatcher filter to **both** `templateKey` AND `m.to === specificEmail` |
| `A dynamic import callback was invoked without --experimental-vm-modules` in the real-GCS spec (`hotsite-admin.controller.gcs-promotion`), and `Cannot read properties of undefined (reading 'close')` from its `afterAll` — passes through `pnpm --filter @ikaro/backend test:integration` (there is no root `test:integration` script), fails when run with a bare `jest` | A real-storage spec needs `NODE_OPTIONS=--experimental-vm-modules` (`@google-cloud/storage` dynamically imports the pure-ESM `node-fetch`); only the `test` and `test:integration:gcs` scripts set it, and only the `integration-gcs` Jest project (the specs whose file name contains `gcs`) runs with it, because the flag makes Jest retain about a third more heap and run about a third slower for every suite it covers (TD62-S1). It fails **every** time without the flag — it is an invocation difference, not a flaky test (TD56-S01: ~30 clean reruns under CPU load and parallel workers found nothing before the unflagged run reproduced it). The `integration-gcs` project's setup file, and `createPlatformIntegrationApp({ useRealStorage: true })`, now fail immediately with a message naming the script | Run a real-storage spec through `pnpm --filter @ikaro/backend test:integration:gcs`, and any other integration spec with `npx jest <path> --selectProjects integration`. **Before calling any failure flaky, rerun it through the repo's own script and compare the invocation (flags, env vars, project selection, worker count) with the run that failed** — and say "not reproduced" rather than naming a load or concurrency theory you have not shown |
| Slug uniqueness constraint on second tenant | Fixed slug reused across runs | Append `uuidv7()` to slug: `` `prefix-${uuidv7()}` `` |
| `googleOAuthId` UNIQUE constraint violated | Fixed string reused in `beforeEach` across multiple runs | Use `uuidv7()` for generated IDs — never `Date.now()` or a fixed string |
| Aggregate-count assertion flakes | Shared `tenantAId` collects rows from other `it()` blocks | Use an inline unique `tenantId` per `it()` for count-sensitive assertions |
| `PLATFORM_ADMIN_KEY` rejected | Key < 32 chars | Use a ≥ 32-char string (e.g. a UUID literal `'xxx-integ-key-00000000-0000-4000'`) |
| `waitFor` timeout on async assertion | Pub/Sub handler not triggered or test app missing subscription | Ensure `EventBusModule` is imported without override in story integration specs |
| A native `<dialog>` renders in the top-left corner instead of centered, or its tests fail to find the dialog/button roles | The component uses a native dialog but never calls `showModal()`, or the jsdom test harness does not mock `HTMLDialogElement.prototype.showModal` / `close`. Dashboard and account modals no longer hit this: since TD58-S04 they are Radix `ui/dialog` (`BookingActionSheetShell`), which needs neither. Only the branded hotsite lightbox (`shells/hotsite/components/GalleryGrid.tsx`) is still a native `<dialog>` | For a remaining native dialog: keep it controlled with `showModal()`/`close()` and an inner layout wrapper, define `showModal` and `close` on `HTMLDialogElement.prototype` before rendering in Vitest, and prefer `getByRole('dialog', { hidden: true })` if jsdom does not expose the accessible name the way the browser does. For a new dashboard or account modal, use `ui/dialog` instead |
| PATCH endpoint returns 400 instead of expected status in component/integration test | Zod body schema has all-optional fields but no `.default({})` — `ZodValidationPipe` receives `undefined` when body is omitted | Add `.default({})` at the end of every `z.object({…})` used on a PATCH endpoint where the body is optional. Pattern: `z.object({ reason: z.string().min(1).optional() }).default({})` |
| Setup step in integration test returns 404, causing the actual assertion to fail for wrong reason | Integration test chains through a `PATCH/POST` endpoint that is not yet implemented | Before writing integration test blocks, verify every setup-step endpoint exists: `grep -n "@Patch\|@Post\|@Get\|@Delete" <context>.controller.ts` |
| `FetchError: connect ECONNREFUSED 127.0.0.1:4443` in booking or notification integration tests (even for suites unrelated to GCS) | `StorageModule` registered adapter with `useExisting`, which adds a standalone class provider that is instantiated even when `STORAGE_SERVICE` is overridden; `onApplicationBootstrap()` then tries to reach the GCS emulator | Use `useClass` in `StorageModule` (already fixed); ensure `createBookingIntegrationApp()` and `createNotificationIntegrationApp()` default-override `STORAGE_SERVICE` with `InMemoryStorageService` |
| New env var added to `env.validation.ts` passes unit tests but fails a job that boots the **real** app with `Invalid input: expected string, received undefined` | `ConfigModule.forRoot({ validate: validateEnv })` calls `validate` **synchronously, the moment `app.module.ts` is imported** — for bff this happens transitively at the top of every `*.component.spec.ts` file, before `beforeAll`/`createTestApp()` ever runs. Any `process.env[...]` assignment inside `createTestApp()` is too late to affect this specific check (confirmed by moving the real `apps/bff/.env` aside locally — `bff-component`'s `env:` block in `pr-tests.yml` is genuinely load-bearing, not dead code). Backend integration tests are the exception: they build a `TestingModule` directly, never importing the real `AppModule`/going through `main.ts` — only vars a given spec's code path actually reads need setting (`integration-global-setup.ts` for cross-cutting ones, individual specs for narrower ones like `PLATFORM_ADMIN_KEY`) | Add the new var to whichever job actually boots the real app: `pr-tests.yml`'s `bff-component` `env:` block, the relevant integration spec/`integration-global-setup.ts` (backend integration, only if read on the path under test), or `pr-tests.yml`'s `trivy-scan` job's boot-smoke-test step `env:` (backend/bff boot) |
| `TypeError: Configuration key "X" does not exist` from `ConfigService.getOrThrow('X')`, even though `X` has a `.default(...)` in the Zod schema | Zod's `.default()` only applies to the object `validateEnv()` *returns* — `ConfigService` reads raw `process.env` directly and never sees it, unless something copies the validated/defaulted values back. `ConfigModule.forRoot({ validate: validateEnv })` does this automatically via `@nestjs/config`'s own `assignVariablesToProcess()` — both backend's and bff's `app.module.ts` wire it this way. If a module's `ConfigModule.forRoot()` doesn't pass `validate`, nothing copies schema defaults into `process.env` and every `getOrThrow()` on a defaulted-but-unset key throws the moment that provider is constructed | Wire `validate: validateEnv` into that app's `ConfigModule.forRoot()`. Backend's `validateEnv()` `throw`s rather than `process.exit()`s specifically so this is safe to do — see the next row. |
| Worried that wiring `validate: validateEnv` into `ConfigModule.forRoot()` will crash a future test the moment it imports the real `AppModule` | `NestFactory.create()` wraps bootstrap in NestJS's own "exceptions zone" and calls `process.exit(1)` on **any** fatal bootstrap exception — regardless of whether the underlying code throws or calls `exit` itself, so production behavior is unaffected either way. `Test.createTestingModule(...).compile()` does **not** have this wrapper — confirmed empirically (a `validate` that throws inside `compile()` surfaces as a normal, catchable rejected promise; a `validate` that calls `process.exit()` directly kills the Jest worker outright, no catch possible) | Always `throw` from a `validate` callback, never call `process.exit()` directly inside it — `throw` is safe under both `NestFactory.create()` (still hard-exits, same as before) and `Test.createTestingModule().compile()` (catchable) |
| A smoke test or component test passes locally every time but fails identically every time in CI | A real, gitignored `.env` file on the dev machine (`apps/backend/.env`, `apps/bff/.env`) supplies values CI's fresh checkout never has. For Docker builds specifically, this is worse than it sounds: `.dockerignore`'s `.env*` pattern does **not** reliably exclude nested `apps/*/.env` paths from the build context, so even a `--no-cache` local image build can silently bake a real local `.env` into the image (confirmed: `apps/backend/.env` ended up at `/app/.env` and inside `pnpm deploy`'s `/standalone` output) — see TD06 follow-up | Before trusting any local "it passes" result for a smoke test or component test, move the relevant `apps/*/.env` file aside (`mv apps/backend/.env /tmp/...`) and rerun. If the result changes, the original pass was contaminated and not representative of CI. Backend **integration** specs are structurally immune now (`testConfigModule()` ignores the file, and an ESLint rule bans importing `ConfigModule` in test code; `docs/ENGINEERING_RULES_TESTING.md`). |
| New controller's integration spec passes locally and in CI, but a reviewer flags the endpoint as "effectively unauthenticated in this test" | `InternalApiGuard` is registered as a **global** `APP_GUARD` — it gates *every* route (not just `/internal/*` paths), but integration app helpers don't wire it by default | Register `extraProviders: [{ provide: APP_GUARD, useClass: InternalApiGuard }]`, set `process.env['INTERNAL_API_KEY']`, and add `.set('X-Internal-Key', KEY)` to every request — mirror `internal-tenant-read.controller.integration.spec.ts` (incl. cleanup in `afterAll`) |
| Manifest/config aggregate looks correct in unit tests but reconstituted seed data is incomplete or fails validation | `seed.ts` inserts JSONB columns via raw SQL (`JSON.stringify({...})`), bypassing the aggregate's `create()` factory — `tsc`/lint can't catch a shape mismatch inside a stringified plain object literal | When you expand required fields on a JSONB-persisted aggregate (e.g. `HotsiteBranding`/`HotsiteModule`), grep `seed.ts` for raw inserts of that entity and update the literals to match the new shape |
| `POST /cron/loyalty-expiry` intermittently returns 500 (`QueryFailedError`, FK violation on `FK_balance_expiry_log_entry`) | `ExpirePointsJob` (renamed from `ExpirePointsUseCase`) reads via global `findUnprocessedDueBetween()` (by design, no tenant filter — CLAUDE.md §3); a test in another spec file can transiently create a `loyalty_entries` row with a near-now past `expiresAt` that's globally visible. If that row is deleted (`afterEach`) before the cron's later `markProcessedMany` INSERT runs, the FK constraint fails | Production never deletes entries, so the sweep no longer re-checks existence per row (`existsById()` was removed in TD60-S01); a stale row fails only its own customer group, which `ExpirePointsJob` isolates and retries. Test rows that a global scan can see must still be unique per test and cleaned up symmetrically |
| `cron-loyalty.controller.integration.spec.ts` fails CI-only (reproduces in CI, not locally even after 6+ local attempts — isolated and full-suite), asserting a `LoyaltyBalanceEntity` row is `undefined` that the test itself just `.save()`d | Same architectural root as the row above (global, unscoped `findUnprocessedDueBetween()` — then `findExpiringBefore()` — scanning the whole shared integration DB) but a different symptom: this file's 4 top-level `it()` blocks shared one hardcoded `CUSTOMER_ID` constant across every test, so any two tests' balance/entry rows collided on the exact same `(tenant_id, customer_id)` identity — the FK-violation fix above only concerns the entry row, not this. Investigated twice (M17-S34, 2026-08-05, diagnostics added and removed without a full fix; then 2026-08-26) — the precise interleaving was never pinned down either time, only ruled out as a `maxWorkers: 1`-violating race, a thrown/swallowed exception (job logs showed zero errors both times), or a builder/ID collision | Give every test in a file exercising a global cron job its own unique id (`uuidv7()`) for any row identity the job's global scan could touch — never share a hardcoded customer/entity id across `it()` blocks in the same file, even under one shared tenant. The nested `describe('POST /cron/loyalty-expiry-warning', ...)` block in this same file already did this correctly (`const inlineCustomer = uuidv7();` per test) before the top-level tests were fixed to match |
| A GitHub Actions job named `Playwright E2E` fails before any browser/test output appears | The workflow died during backend bootstrap, not during browser execution. In this repo, Playwright jobs also run infra startup, migrations, seed, and service readiness before `Run Playwright E2E`. A real example was backend seeding failing with Postgres `inconsistent types deduced for parameter $5` from raw SQL in `seed.ts`; the job looked like a Playwright failure but never reached the browser stage | Check the job steps in order: `Run migrations`, `Seed database`, `Start services and wait for readiness`, then the browser step. If the failure is pre-browser, reproduce it as a backend bootstrap problem (`pnpm db:migrate`, `pnpm db:seed`, clean Docker volume if needed) before touching frontend or Playwright code |
| `docker/init-db.sh` (or any psql bootstrap script) fails with `syntax error at or near ":"` after switching a hardcoded password to a psql variable | psql's client-side `:'var'` interpolation is suppressed inside dollar-quoted (`$$ ... $$`) regions — treated as verbatim text, the same way it skips interpolation inside `''`/`E''` string literals. A `CREATE USER ... WITH PASSWORD :'pw'` line embedded inside a `DO $$ BEGIN ... END $$;` block never gets substituted; the literal `:'pw'` text reaches Postgres and fails to parse | Move the interpolation to a plain top-level statement instead, outside any dollar-quoted block: `SELECT format('CREATE USER x WITH PASSWORD %L', :'pw') WHERE NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'x') \gexec` — `\gexec` executes the generated SQL text as a separate statement, sidestepping the DO-block restriction entirely (M17-S27 precedent, 2026-07-24: the first attempt embedding `:'migrator_pw'` directly inside a `DO $$ $$` block broke `integration-global-setup.ts`'s bootstrap step, caught by re-running the integration suite) |
| A Cloud Run job/service log line reads `injected env (N) from .env // tip: <something> [some-domain.com]` or similar, styled like an odd/suspicious injected instruction | This is `dotenv` v17's own real, unmodified source (`lib/main.js`'s `TIPS` array) — a hardcoded list of self-promotional one-liners it randomly appends to its own startup log line, including real entries advertising the maintainer's other products (`dotenvx.com`, `vestauth.com`). Not tampering, not a compromised dependency, not prompt injection — verified against the actual installed package source, not just the log text (M17-S27 precedent, 2026-07-24: initially treated as a possible injection attack until traced to `dotenv@17.4.2`'s literal `_getRandomTip()` function) | Don't spend time auditing the dependency tree over this specific string shape — grep `node_modules/dotenv/lib/main.js` for `TIPS` to confirm it's the same list before treating any variant of this line as suspicious. Passing `{ quiet: true }` to `dotenv.config()` suppresses this (and all other) dotenv log output — every call site in this repo does this to keep production/CI logs clean |
| A `/pr-land` wait (`scripts/pr-round-status.sh`) never returns although CI looks finished | Three causes seen, none a CI problem. (1) The headless `codex exec` found no story/TD ID in the PR, printed "please provide the ID" and **exited without posting**, so the script used to wait forever for a comment (PR #569); it now exits 3 and prints the dead run's log tail once no `codex exec ... PR #<N>` process has been running for `CODEX_GONE_POLLS` polls (default 3; `CODEX_LIVENESS_CHECK=0` when Codex runs on another host). (2) A reviewdog `actionlint` check-run opened `in_progress` and GitHub rejected the closing PATCH (`reviewdog: failed to post result`), leaving it pending forever while its workflow run shows completed (PR #568). `gh pr checks` listing exactly one `pending` row for a long time is the tell; the script now exits 4 and names the stuck rows once every pending row is a check-run whose workflow run already completed (`STUCK_POLLS` polls, default 4). PR #712 waited 8 hours on one before this guard existed. (3) With `--wait-coderabbit`, a CodeRabbit run that had nothing to flag posts no review and no comment beyond its two bookkeeping acks and reports through a Checks-API run named `CodeRabbit`, so the wait never ended; the script now reads that run (`check_name=CodeRabbit`: a head carries 50+ runs and the endpoint returns 30 a page). A script that dies with `command not found` or `unbound variable` right after its own file was edited is not a CI failure either: never edit `scripts/pr-round-status.sh` while a round's run is in flight, because bash reads a running script incrementally. | Check `pgrep -af "codex exec.*PR #<N>"` and the tail of `/tmp/pr-<N>-codex-review*.log` first. For a story-less PR, put a `## Story` section saying so in the body and say so in the dispatch prompt (`/pre-pr` Step 5b). For the ghost check, find the "PR — Quality Gates" run for the head commit and `gh run rerun <id> --failed`. If GitHub answers "This workflow run cannot be retried" (PR #643), rerun just the failed job: `gh api repos/lmmoreira/ikaro/actions/runs/<run-id>/jobs` for its id, then `gh api -X POST repos/lmmoreira/ikaro/actions/jobs/<job-id>/rerun`. reviewdog can also fail with `failed to create check: POST …/check-runs: 500` (a GitHub API error, not a lint finding); it is fixed the same way. **After a `--failed` re-run, read `mergeStateStatus`:** if it is `BLOCKED` with every visible check green, the re-run attempt only re-reports the job it re-ran, and GitHub no longer shows the required checks that passed in attempt 1 (Architecture validation, Dependency graph validation, Terraform env-var contract). Compare required against reported names as in the `BLOCKED` row below, then re-run the whole workflow with `gh run rerun <run-id>` (no `--failed`) (PR #655). |
| `gh pr merge` and `gh api -X PUT repos/<repo>/pulls/<N>/merge` both return `500` / "Something went wrong while executing your query" on a PR whose `mergeStateStatus` is `CLEAN` | GitHub-side and transient (PR #566, 2026-10-07: nine failures over about ten minutes, then it merged; githubstatus.com showed everything operational). Nothing in the PR is wrong, and a shorter commit message or another merge method does not help. | Retry with spacing of a minute or more, reading `gh pr view <N> --json state` before each attempt so a call that half-succeeded is never repeated blindly. Keep the squash policy; do not switch methods to get past it. |
| Local Playwright fails randomly: `page.goto: Page crashed`, `net::ERR_INSUFFICIENT_RESOURCES`, 30–90 s timeouts, on specs that pass in CI | On a host where `/tmp` is a small tmpfs, Jest's cache (`/tmp/jest_rs`, ~1.6 GB) plus `/tmp/node-compile-cache` fill it and Chromium starves (M23-S33, 2026-10-07: 17 of 18 specs failing; all green in 8 s after clearing it). | `df -h /tmp` before a local run; above ~60%, delete `/tmp/jest_rs` (no Jest running). Do this before resetting the DB or suspecting the app. |
| Locally, the lead-form, leads and chatbot-widget Playwright specs fail while everything else passes | The local env lacks what CI sets: `CHATBOT_LLM_FAKE=true` and `TURNSTILE_SECRET_KEY` in `apps/backend/.env` (and no leftover `CHATBOT_LLM_PROVIDER`: the backend refuses to start locally with the retired key, even when `CHATBOT_LLM_FAKE=true` is also set), and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in `apps/web/.env.local`. The Turnstile values are Cloudflare's always-pass test keys already in the `.env.example` files; `fake` is Playwright-only (`apps/backend/.env.example`). | Add the three keys (remove `CHATBOT_LLM_PROVIDER` if the file still has it) and restart the dev servers. Run the web app with `next dev`: `next start` refuses to boot without `BFF_AUTH_MODE=iam`, a deliberate guard that must not be bypassed. `curl` the booking pages once first, because a cold dev compile blows the 30 s default timeout. |
| A booking-flow Playwright spec fails in CI and not locally | Time of day, or data left by earlier specs on the same tenant: see `docs/ENGINEERING_RULES_TESTING.md` § An E2E fixture or assertion that depends on "what is bookable now". | Download the run's artifacts (`gh run download <run> -n playwright-traces-1 -n playwright-traces-2 -n server-logs-1 -n server-logs-2 -D <empty dir>`; each of the two CI legs uploads its own, and the server logs exist only for a failed leg, so name only the ones the run has) and read each `error-context.md` snapshot and the trace's `*-trace.network` bodies before theorising. Reproduce at the same hour, not with a faked offset. |
| `git push` from a new worktree branch would target `main` | `git worktree add -b <branch> <dir> origin/main` sets the new branch's upstream to `origin/main`. | `git branch --unset-upstream` right after creating it, then push with `-u origin <branch>`. |
| A `git push` fails in the `ci:fast` hook on a lint or test error in a file you were editing while it ran, but the same check passes by hand | The hook reads the **working tree**, not the commit being pushed: an edit made while the push runs (a spec added before the code it needs was saved) is tested too. M23-S14, 2026-10-15: `list-future-commitment-exceptions` failed in the hook and passed minutes later. | Do not edit tracked files while a push runs. Re-run the failing check by hand, then push again. |
| A background `nohup git push` reports "completed (exit code 0)" but `git log origin/<branch> -1` did not move | The notification is the launcher shell exiting, not the push: the hook is still running under it. | Wait on the real process with an anchored pattern (`until ! pgrep -f "^git push" >/dev/null; do sleep 5; done`), read the log tail, then confirm the remote head moved. An anchored pattern does not match the waiting shell's own command line; an unanchored one does and never returns. |
| `[doc-link-integrity]` fails on a **doc or plan file** you just wrote (`file:line [doc-link-integrity] § heading does not resolve …` or a missing-file message) | Two writing-time traps. (a) A backticked path under `docs/` ending in `.md` that names a file that does not exist yet is a missing file. (b) The text after `§` is read up to the next punctuation, so a citation followed by an extra qualifier in the same clause (a number plus the word "item", or a trailing "lists the same set") looks for a heading by that whole phrase | (a) Name a not-yet-created doc without its path until it exists. (b) End the citation where the heading ends, as in `docs/ASAAS_PROVIDER.md` § 1) or `docs/API_CONTRACTS.md` § Provider port (Ikaro's terms). and put the qualifier in a separate clause. Run `pnpm architecture-check` and read its `file:line` lines before committing, as the hook would <!-- doc-link:example --> |
| `max-lines-per-function` (40 lines) fails only when you push | The rule is part of `ci:fast`'s lint step; a type-check and the unit specs do not run it. A method that grew past 40 lines while you added a feature (M23-S14: `currentAlternatives`, `findConflictingWindows`) first fails at the push, which costs a full hook run. | Run `npx eslint <changed files>` in the app before committing; split a long method into a private helper, or lift a long SQL string into a module-level constant. |
| A `Playwright E2E` job is cancelled at its 30-minute limit, almost every spec fails from the very first test, and the startup log printed "All services ready" within seconds | The stack came up unhealthy on that runner; the failures are every test failing fast and retrying until the job timeout, not a spec bug. M23-S14, 2026-10-15, PR #610: head `10050f19b8` failed this way and the identical code passed on a re-run (the previous head had passed too). | `gh run rerun <run-id> --failed` once. If the same pattern comes back, treat it as real: read the "Start services" step and the backend log for the first failure before re-running again. |
| A `Playwright E2E` job is cancelled at its limit (`##[error]The operation was canceled.` as the last line) while **every spec that ran passed** and the test numbers were advancing normally, so `SonarCloud Analysis` and `All Checks Passed` fail or skip behind it | The suite outgrew the job cap, not a spec or the stack: when this was first written (M23-S13) about 330 tests took 14–15 minutes on a CI runner after about 5 minutes of setup, and the whole workflow already took 17–26 minutes (those are historical figures; the current ones are at the end of this row). M23-S13, PR #613, 2026-10-15/16: two heads were cancelled at 20 minutes with nothing failing (a third passed). The cap was raised from 20 to 30. Note the SonarCloud issue list then shows the *previous* head's issues, because its analysis was skipped. | Read the log for a `✘` first; with none, `gh run rerun <run-id> --failed` once. If it comes back at the cap, first check the `Install Playwright browsers` step's duration (next row) before blaming the tests; then trim the suite rather than raising the cap again. The suite is now 321 tests and takes 14–17 minutes of Playwright (it was 445 and 20–21 before the TD59-S01 trim); the cap went 20 → 30 → 45 (2026-11-06) and was set back to 35 by TD59-S00 once the install step was bounded. Since TD59-S03 the job is 2 shard legs of about 11 minutes each and the cap is 20; with `fail-fast` a leg cancelled because its sibling failed ends with the same `The operation was canceled.` line, so find the leg that failed first and read that one. |
| A `Playwright E2E` job is cancelled at its cap while the tests ran at their normal speed, because the `Install Playwright browsers` step took minutes (a healthy run: 13–41 s) | `playwright install chromium --with-deps` ran `apt-get` against the runner's Ubuntu mirror to fetch nine font packages the runner image does not carry (every library Chromium needs is already installed). On 2026-11-05 (run 42092698239) the mirror served 21.9 MB at 43 kB/s: 8 min 23 s of fetch, 9.5 min for the step, then 18 min of tests hit the 30-minute cap. Across 57 runs that step was over a minute three times (66 s, 162 s, 572 s); `pnpm install` (max 67 s) and `docker compose up` (max 30 s) showed no such tail. The browser download itself takes about 15 s, so a browser cache would not have helped. | TD59-S00 dropped `--with-deps` and gave the step `timeout-minutes: 3`, removing the apt dependency instead of retrying around it. If Chromium later fails to launch with a missing-dependencies error after a runner-image update, install just the named packages in a bounded step (timeout plus one retry) rather than restoring `--with-deps`. |
| A worktree-isolated session refuses a command as "too complex to verify that it stays inside the worktree" (inline `source …`, `export X=$(...)`, `cd <dir>` combined with git in one call, `git -C <main checkout>`, `&&` chains with redirects) | The guard rejects anything whose text it cannot show is not a git operation outside the worktree, including a script file it cannot read. | Use plain single commands: do a `cd` as its own call first. A script file the guard can read (the session scratchpad, or inside the worktree) does run with `bash <script>`, so wrap a multi-step sequence, including one that needs `source`, in one (the same advice as the row below). For a DB or API check write a small `node <file>.js` **inside the worktree** (untracked, delete it afterwards) that loads `.env` itself; use `git -C` only with the worktree's own path. Committing to `main` from a worktree session needs `ExitWorktree` with `keep` first — see `.claude/commands/mark-done.md` step 6. |
| `jest --selectProjects integration <path>` runs **every** integration suite instead of one spec (and `pnpm exec jest` at the repo root answers `Command "jest" not found`) | `--selectProjects` takes several values, so a path placed after it is read as a second project name; jest is installed per package, not at the root | Put the path first and run from the package: `pnpm --filter @ikaro/backend exec jest <path> --selectProjects integration` (a following `--maxWorkers=2`, as in the unit command, also ends the list). Stop a run started by mistake by its PID, not with `pkill -f` |
| A backend integration run dies in `integration-global-setup` with `Bind for 0.0.0.0:14443 failed: port is already allocated` | The fake-GCS emulator container binds a fixed host port, so two integration runs on one host cannot overlap: another session's `/pre-pr` run, or its pre-push hook, holds it. Two heavy jobs together can also get a background run reaped for low memory, which is not a test failure | `docker ps` shows the holder; wait for that run's PID to exit (never kill another session's run), then run yours. After a low-memory reap, do not restart on your own: report it and start again when memory is free |

---

## Snyk SCA failures (dependency vulnerabilities)

Snyk runs weekly (`weekly-jobs.yml`, every Monday), not per-PR — moved off the PR gate 2026-09-14 after the org's 200-test/month quota was repeatedly exhausted by `/pr-land`'s own iterative rounds (each dependency-file-touching round re-ran a full `--all-projects` scan). Snyk still scans the **whole** dependency tree in that weekly run, so a freshly-disclosed CVE in an untouched transitive dependency can surface there independent of any specific PR. The findings and their fixes below still apply whenever a weekly Snyk run (or a manual `pnpm --filter <pkg> ... run` against Snyk's CLI) flags something.

**This is a deliberate, budget-driven tradeoff, not an oversight.** Trivy Image Scan already provides substantial per-PR overlap for the same class of finding — it independently caught the nodemailer CVE that first surfaced this gap. A dependency CVE merged via a PR now surfaces at most nearly 7 days later (the next Monday 08:00 UTC run — `weekly-jobs.yml`'s `cron: '0 8 * * 1'`) instead of blocking that PR outright.

**Security dependency overrides are temporary compatibility boundaries, not permanent pins.** When a fixed upstream release becomes available, update the override and lockfile together, then verify the resolved dependency graph with the repository scanners — never leave a stale vulnerable version pinned merely because the override once addressed an older advisory (see row 2 below for the check-before-bumping mechanics).

| Symptom | Root cause | Fix |
|---------|-----------|-----|
| Snyk flags a transitive dependency as vulnerable, but `package.json`'s `pnpm.overrides` already pins a fixed version | pnpm 11 silently ignores `pnpm.overrides` / `pnpm.patchedDependencies` declared in `package.json` — no warning, no error. Overrides must live in `pnpm-workspace.yaml` since the v10→v11 migration. | Move the `overrides:` block to `pnpm-workspace.yaml` (same key/value syntax, root-level key). Verify with `pnpm why <package> -r` — more than one resolved version means the override isn't applying. |
| An override "fixes" a CVE today but the same package gets re-flagged later for a different CVE | The override pins to one version forever; if that exact version is later found vulnerable, the override now blocks a newer, already-safe version from resolving naturally | Before bumping an override, check what resolves **without** it (`pnpm why <pkg> -r` after temporarily removing it) — if natural resolution is already ≥ the fix version, delete the override instead of bumping it |
| `pnpm install` doesn't pick up an override or version bump | A plain install does not re-resolve packages already settled in the lockfile | `pnpm update <package> -r` to force re-resolution; re-verify with `pnpm why <package> -r` |
| An override targets a sub-dependency pinned by a *direct* dependency (e.g. `next>sharp`) | The direct dependency may pin below the fix deliberately, not just conservatively — don't assume a same-major-version bump is automatically safe | Check whether the direct dependency's own declared range already permits the fix (e.g. `^5.3.4` allows `5.10.1`) — if so, it's just a stale lockfile resolution and a plain override is safe. If the range excludes the fix (0.x caret semantics: `^0.34.5` excludes `0.35.0`), read the fix version's actual changelog for breaking changes, then grep the direct dependency's own installed `dist/` for usage of anything removed/changed before trusting the override — don't reason from the CVE description alone. Real incident: TD27 PR #185, 2026-07-22 (`fast-xml-parser` was a safe stale-lockfile case; `sharp` needed the full verification before overriding past Next's own pin) |

---

## SonarCloud Quality Gate failures with no useful detail in the scanner log

> **"0 open issues" never means the gate passed.** Duplication (`new_duplicated_lines_density`) and coverage are gate *conditions*, not issues, so the issues API stays empty while the gate fails. `scripts/pr-round-status.sh` prints the gate's failing conditions next to the issue count; if it shows any, run the triage playbook below.

The scanner CLI only ever prints `QUALITY GATE STATUS: FAILED` with a dashboard link — no condition breakdown. Query the API directly instead of guessing:

```bash
# Gate conditions (need SONAR_TOKEN — ask the user for one if you don't have it; never write it to a file or commit).
# Try without -u first: this project's read API answered every call below unauthenticated
# during M17-S31's review response (2026-07-20) — only add -u "$SONAR_TOKEN:" if you get a 401/403.
curl -s -u "$SONAR_TOKEN:" "https://sonarcloud.io/api/qualitygates/project_status?projectKey=lmmoreira_ikaro&pullRequest=<PR#>" | python3 -m json.tool

# Per-file new-code coverage/duplication breakdown
curl -s -u "$SONAR_TOKEN:" "https://sonarcloud.io/api/measures/component_tree?component=lmmoreira_ikaro&pullRequest=<PR#>&qualifiers=FIL&metricKeys=new_duplicated_lines,new_uncovered_lines,new_uncovered_conditions" | python3 -m json.tool

# Exact duplicated block (file + line range) once you know which file
curl -s -u "$SONAR_TOKEN:" "https://sonarcloud.io/api/duplications/show?key=<project>:<path/to/file.ts>&pullRequest=<PR#>" | python3 -m json.tool
```

### Sonar triage playbook

1. Read the live `project_status` for the PR and note the exact failing metric.
2. Read the PR `component_tree` and identify the exact file(s) that contribute to the failure.
3. If the metric is duplication-related, read `duplications/show` and fix the shared source, not the symptom. A scripted migration that swaps N different call sites for one identical JSX block repeated in a single file trips this gate even though the issue list is empty (TD58-S03: four identical link blocks were 6 of 47 new lines, 12.8%); extract one local component in the same change.
4. If the metric is coverage-related, add the smallest test that exercises the touched line or branch.
5. If the metric does not move after a change, stop and re-query Sonar before editing again.
6. Re-check the live Sonar result after the push. Do not declare the issue fixed from local test output alone.

| Symptom | Root cause | Fix |
|---------|-----------|-----|
| A one-line, obviously-safe fix (e.g. adding `readonly`) fails `new_coverage` or `new_duplicated_lines_density` | The touched file already had 0% coverage, or the touched line sits inside a large pre-existing duplicate block (common between near-identical parallel implementations, e.g. backend/bff having their own copy of the same small class) — the gate only "sees" the problem once that line becomes part of the diff | Use the API calls above to find the exact file/line before changing anything else. If it's a real coverage hole, add a test for the touched code path (check branch coverage too — `new_uncovered_conditions`, not just line coverage). If it's pre-existing duplication between files that shouldn't be merged into this PR's scope, revert that specific edit and track the duplication as its own TD instead of forcing a refactor into an unrelated PR. |
| `new_coverage` fails on a new file, but every line is verifiably covered locally — confirmed via a from-scratch `git worktree` + `pnpm install --frozen-lockfile` reproduction matching CI exactly | The new/changed code lives in a directory excluded from `sonar.sources` and/or not fed into `sonar.javascript.lcov.reportPaths` — its real coverage is invisible to the gate entirely. `packages/*` is excluded by default in this repo (wired in: `apps/backend/src`, `apps/bff/src`, `apps/web`, plus `packages/observability`, `packages/env-validation`, `packages/validation` and `packages/hotsite-templates`) since `packages/types`/`packages/config` never needed coverage tracking (type-only/config-only) | If the new code is a `packages/*` package with real runtime logic and its own test suite, add it to `sonar.sources` + `sonar.tests`, add its `coverage/lcov.info` to `sonar.javascript.lcov.reportPaths`, and add a `pnpm --filter <pkg> test:cov` step to every coverage-generating workflow (`pr-tests.yml` runs the per-package `test:cov` and the SonarCloud scan; `weekly-jobs.yml` runs the scheduled scan) — see the `packages/observability` PR for the exact diff |
| `new_coverage` fails on a changed `apps/web/shells/**` file (Sonar reports 0% for it), though it has a passing sibling spec | `apps/web/vitest.config.ts` only writes lcov data for the globs in `coverage.include`, and `shells/**` was missing from that list. `sonar-project.properties` does not exclude `shells/**`, so Sonar saw real source with no coverage record. Local test runs stay green because unit tests never read the include list. (TD55-S05, PR #658, 2026-10-22: found only after two rounds, via `component_tree` showing `new_coverage` 0.0 on two specced files) | Confirm with the `component_tree` call above, then check the directory is listed in `coverage.include` in `apps/web/vitest.config.ts`. After adding a glob, run `pnpm exec vitest run --coverage` in `apps/web` and read the lcov per-file numbers and the global thresholds before pushing (a newly measured directory can lower the global average). Never fix it by excluding the file from Sonar. |
| The "SonarCloud Analysis" check shows green / Quality Gate status is `OK`, but `sonarcloud.io`'s Issues tab still lists open MINOR/LOW-impact issues on the PR (e.g. `S7735` "Unexpected negated condition") | The default Sonar way gate only fails when a **new-code rating** (reliability/security/maintainability) drops below A; a rating of A tolerates some MINOR/LOW-severity issues. `sonar.qualitygate.wait=true` makes the scanner watch that rating only — it does not enforce "zero new issues" by itself | The `sonar` job in `pr-tests.yml` has its own "Fail on any new SonarCloud issue" step — a separate `curl` to `/api/issues/search?statuses=OPEN,CONFIRMED` that fails the job if `.total > 0`. This is the actual zero-new-issues enforcement; the gate rating is necessary but not sufficient. Don't remove this step assuming the gate already covers it — it was removed once on that exact (incorrect) assumption in AUD-024 and had to be restored during the M13-S13 PR #48 review after 2 MINOR issues slipped through a green gate. |
| A PR-blocking SonarCloud MINOR/LOW issue is reported on a line that, diffed against the base commit, is byte-identical to before your change | The zero-new-issues gate (row above) determines "new" via SCM blame, not semantic diffing. Rewriting a whole file with a single `Write` (instead of targeted `Edit`s) makes git attribute every line — including untouched ones — to the latest commit, so pre-existing debt on those lines surfaces as a "new" finding | Diff the flagged line against the pre-change commit (`git show <base-sha>:<path>`) before assuming you introduced it. If it's genuinely pre-existing and just misattributed, fix it anyway — it's real debt and the gate won't pass otherwise — but don't waste time hunting for what you broke. To avoid the misattribution recurring, prefer `Edit` over a full-file `Write` when refactoring a file that has unchanged sections, so git's diff preserves blame on the unchanged lines. |
| `new_duplicated_lines_density` fails on a PR | The PR introduced a duplicate block that is still counted in the live analysis, even if the code looks cleaner locally | Find the exact duplicated files/lines with `duplications/show`, extract the shared logic into one reusable component/helper, or remove one side entirely. If the duplicate lives across two parallel implementations, the right fix is usually a shared abstraction plus both call sites updated to use it. |
| `new_uncovered_lines` or `new_uncovered_conditions` fails on a PR | The touched code path or branch is not covered by tests | Add or update the smallest test that executes the exact line or branch the gate reports. |
| Sonar still fails after a refactor and the metric is unchanged | The refactor moved code without eliminating the failing pattern | Re-query the live Sonar API and change strategy. The correct fix is the one that moves the metric, not the one that feels locally cleaner. |

---

## A suite count, test total or file hash in a doc is a fact about one commit

A TD or PR body that cites "170 suites, 2,351 tests, hash `3391535b1349134b`" is true of the commit it was measured on. Merging `main` into the branch can add a spec (TD62-S1: M26-S19a added one integration spec of 11 tests, so the totals became 171, 2,362 and a new hash) and the cited figures silently stop matching what CI prints. After every merge of `main`, recompute the numbers that a later reader or reviewer will compare with CI output, and state both sets (before and after the merge) rather than overwriting one. A hash is also only reproducible from the directory and command it was taken with: `find src ... | sort | sha256sum` run from `apps/backend` differs from `find apps/backend/src ...` run from the repo root because the path prefix is part of the hashed text, so write the command and the directory next to every hash.

## A green Codex/CI/SonarCloud-issues read is not sufficient proof a PR can merge

Before asking the user to merge, confirm mergeability directly with `gh pr view <PR-number> --repo lmmoreira/ikaro --json mergeStateStatus,mergeable` and only proceed once `mergeStateStatus` is `CLEAN`. SonarCloud's aggregate Quality Gate conditions (e.g. `new_coverage`) can fail even with 0 open issues from the issues-search API (see the Sonar triage playbook above — the gate and the issues list are different checks), and GitHub's own branch-protection evaluation can diverge from what the individual check list shows.

TD37-S23/PR #450 precedent, 2026-08-31: asked to merge with 0 Sonar issues and 0/0/0 Codex findings, but `mergeStateStatus` was `BLOCKED` on a `new_coverage` condition invisible to the issues-only check — caught only when the merge command itself failed.

**A `gh pr checks <N> --watch --required` that exits 0 is the same kind of partial read.** It stops when the required checks finish and ignores the others. M26-S14, 2026-11-25: the watcher exited 0 while Web Unit Tests and both Playwright shards were still pending and `mergeStateStatus` was `BLOCKED`. Watch without `--required` (or re-run `gh pr checks` and count `pass`/`pending`/`fail`), then read `mergeStateStatus`. A detached `git push` has the matching trap: the background-task notice "completed (exit code 0)" is the launcher shell, not the push, so wait on the push's own PID and confirm the remote head moved.

---

## `gh run view --log-failed` can report "still in progress" for a run that has already completed and failed

`gh run view <run-id> --job <job-id> --log-failed` sometimes returns `run <id> is still in progress; logs will be available when it is complete` even when the job finished and failed minutes ago. Don't take that at face value or retry-loop waiting for it to "finish" — query the job directly instead, which reflects the real state immediately:

```bash
# Confirms actual status/conclusion — trust this over gh run view's summary
gh api repos/<org>/<repo>/actions/jobs/<job-id> --jq '{name, status, conclusion, started_at, completed_at}'

# Full raw log for a completed job, regardless of what `gh run view` claims
gh api repos/<org>/<repo>/actions/jobs/<job-id>/logs
```

Found while triaging PR #360's SonarCloud job (2026-08-12): `gh pr checks` and `gh api .../check-runs` both already showed `conclusion: "failure"`, `status: "completed"`, but `gh run view --log-failed` on the exact same job ID still claimed it was in progress. The job-by-ID API calls above were correct immediately; `gh run view`'s own view of the run was just stale.

---

## Docker build/Trivy passing does not mean the container boots

`Trivy Image Scan` only does **static filesystem vulnerability scanning**; it never starts the container. `pr-tests.yml`'s `trivy-scan` job now has a "Boot smoke test" step after the Trivy scan for exactly this reason — it `docker run`s the built image and fails the job if the container exits within 5s instead of staying up (see TD06). It only proves the process survives module-resolution and starts listening — it does **not** prove the app is fully healthy (no live DB/Pub/Sub in that job), so a backend/bff Dockerfile change can still pass the smoke test and fail for DB-dependent reasons in real deployment; that class of failure is covered by integration tests, not this gate.

Before this existed, bff's production image had apparently never successfully booted, undetected, until a manual `docker run` smoke test caught it. To reproduce that kind of check manually (e.g. for a Dockerfile change not yet pushed, or to debug a smoke-test failure locally):

```bash
docker build -f apps/<service>/Dockerfile -t <service>-smoke .
docker run --name <service>-smoke-test -d -p <port>:<port> -e <required env vars> <service>-smoke
sleep 5 && docker logs <service>-smoke-test   # look for "successfully started", not a stack trace
docker inspect <service>-smoke-test --format='{{.State.Status}} exitCode={{.State.ExitCode}}'
docker rm -f <service>-smoke-test && docker rmi <service>-smoke
```

To isolate whether a boot failure is caused by your current change or already exists on `main`, reproduce it in an isolated worktree rather than guessing:

```bash
git worktree add /tmp/<name>-main-test main
cd /tmp/<name>-main-test && docker build -f apps/<service>/Dockerfile -t <service>-main-test .
# ...run/inspect as above...
cd - && git worktree remove /tmp/<name>-main-test --force
```

| Symptom | Root cause | Fix |
|---------|-----------|-----|
| `Error [ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING]` on container start, referencing a `packages/*` dependency's `.ts` source | See the matching `ANTI_PATTERNS.md` entry — a workspace package shipped raw TS as `main` | Ship compiled JS for that package; see `ANTI_PATTERNS.md` |
| `Error: Cannot find module 'x'` on container start, where `x` works fine in every dev/test run | See the matching `ANTI_PATTERNS.md` entry — `x` is misclassified under `devDependencies` or only available transitively | Add `x` to the failing app's `dependencies`; sweep all production imports the same way to catch siblings of the same bug |
| A `-r <preload-file>` flag documented in `package.json`'s own `"start"` script silently never runs in the real deployed container, with zero error anywhere | The Dockerfile's own `CMD` is a **separate, independent** command from `package.json`'s scripts — `CMD ["node", "dist/main.js"]` never invokes `"start"` at all, so any preload flag that script documents is pure documentation unless the Dockerfile's `CMD` *also* includes it. The boot smoke test above does **not** catch this: the process still starts and stays up fine either way, since the missing preload just means a module never gets patched/initialized, not a crash | `CMD` must explicitly include every preload flag `package.json`'s `"start"` describes, e.g. `CMD ["node", "-r", "./dist/tracing.js", "dist/main.js"]` — never assume the two are in sync just because one documents the other. Real incident: M17-S34, 2026-08-04 — `apps/{backend,bff}/Dockerfile` had `CMD ["node", "dist/main.js"]` since M17-S33 (no `-r ./dist/tracing.js`), so the OTel SDK never started in any real deployment; `docker build`+Trivy+the boot smoke test all passed the entire time because the container booted and served traffic normally, just without tracing. Only surfaced once a real collector sidecar existed to reveal the silence (M17-S34) — verify any `-r`/preload-flag Dockerfile change by actually `docker run`-ing the built image and confirming the preloaded module's *effect* (not just that the process stays up), not by trusting `package.json` and the Dockerfile agree. |

---

## A `Trivy Image Scan` that fails in seconds on a Docker Hub error is registry trouble, not your change

**Symptom:** `Trivy Image Scan (bff)` and/or `(web)` fail after 12–25 s while `(backend)` can pass in the same run, and `All Checks Passed` fails only because of those rows. `gh run view <run-id> --log-failed` shows the image build dying at the first `FROM` or while booting buildkit, with no scan finding at all: `unexpected status from HEAD request to https://registry-1.docker.io/v2/library/node/manifests/sha256:… 429 Too Many Requests`, and later `failed to fetch oauth token … https://auth.docker.io/token: 504 Gateway Timeout` or `net/http: request canceled (Client.Timeout exceeded …)` pulling `moby/buildkit:buildx-stable-1`.

**It is not your diff** when no Dockerfile, lockfile or dependency changed. Never edit a Dockerfile or the workflow in the feature PR to "fix" it.

**What to do:** read the failing job's log (never assume the cause), then `gh run rerun <run-id> --failed`, which re-runs only the failed jobs. A re-run minutes later usually meets the same throttle, so space retries out by tens of minutes. After about three failed re-runs over ~20 minutes it is a stuck condition for `/pr-land`: tell the user, quoting the exact error. The durable fix — authenticated Docker Hub pulls in the Trivy jobs, or a mirrored base image — is its own TD, not a patch in the story's PR. (M23-S44, PR #581, 2026-10-10: Docker Hub throttled and then its auth service returned 504s for about an hour; all three scans passed on a re-run once it recovered.)


## A `Trivy Image Scan` that fails on every PR at once is usually a newly published CVE in a transitive package

**Symptom:** `Trivy Image Scan (bff)` and `(web)` fail after minutes (the images build), `(backend)` passes, and `All Checks Passed` fails only because of those rows. The job log ends with a table of `HIGH`/`CRITICAL` findings with a `Fixed Version`, naming a package your diff never touched. Every other open PR fails the same way.

**It is not your diff** when no dependency changed, and a re-run will not help: the advisory is new and the image still ships the old version. Find who pulls the package in with `pnpm why <package>`.

**What to do:** if the fixed version is inside the allowed range, refresh only that package's entries in `pnpm-lock.yaml` in their own commit on the branch (`pnpm update <package> --recursive --depth Infinity --lockfile-only` can rewrite unrelated peer-resolution suffixes; keep only the lines that name the package, its `resolution` block and its dependents). No `overrides` entry and no manifest change: an override is a temporary pin the "No workarounds" rule forbids when the range already allows the fix. Confirm with a frozen install after deleting `node_modules/.pnpm-workspace-state-v1.json` (pnpm otherwise reports "Already up to date" against a stale state file), then push. If the fix is outside the range, upgrade the direct dependency that pulls it in. (TD53-S6, PR #650: `follow-redirects` 1.16.0 to 1.16.1, five lockfile lines.)

**The package can be a direct dependency, not a transitive one (TD56-S01, PR #659).** `next` 16.3.8 failed `Trivy Image Scan (web)` with two CRITICAL advisories (unauthenticated remote code execution) and one HIGH, all fixed in 16.4.1, while `apps/web/package.json` already allowed it (`^16.3.4`); the lockfile was just resolving an older patch. The lockfile-only refresh above is the default. PR #659 instead raised the range floor to `^16.4.1` and ran a full `pnpm install`, which also moved ~65 unrelated lockfile lines; that works, and a floor stops a future lockfile regeneration from resolving below the fix, but it is a manifest change the default avoids. Either way: an upgrade of the dependency, never an `overrides` pin, and run the dependency's own test suite before pushing, since the image build only runs in CI.

---

## `proxy.ts` unit tests passing does not mean the CSP actually works in a browser

`proxy.spec.ts` calls `proxy(request)` directly and asserts on the returned `Content-Security-Policy` header string — this proves the header-building logic is correct, it does **not** prove the policy actually permits everything the rendered page needs. Discovered in AUD-007 (`td/TD08-AUDIT-REMEDIATION-BACKLOG.md`): 28/28 unit tests green, `tsc`/`eslint` clean, and `script-src` was still wrong — scoping `'unsafe-inline'` to only the hotsite route (reasoning: "dashboard has no developer-authored inline `<script>` tag") missed that **Next.js injects its own inline hydration/RSC-payload `<script>` tags into every server-rendered page**, hotsite or not. `/dashboard/login` was actually broken (real CSP violations blocking hydration) until this was caught by loading the page in an actual browser.

Any CSP/security-header change must be verified against a running dev stack before it's considered done, not just against the unit test suite:

```bash
ROUTE=/dashboard/login

# 1. Headers are actually being sent
curl -sD - -o /dev/null "http://localhost:3000${ROUTE}" | grep -i content-security-policy

# 2. No console violations when the page actually renders (needs @playwright/test — not the bare
#    `playwright` package name, which pnpm's strict node_modules won't resolve from apps/web directly).
#    Closes the browser and exits non-zero if a CSP violation was seen, so this fails loudly instead
#    of hanging or silently exiting 0.
node -e "
import('@playwright/test').then(async ({ chromium }) => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage();
  let sawViolation = false;
  page.on('console', m => {
    if (m.type() === 'error' && /content security policy/i.test(m.text())) {
      console.log(m.text());
      sawViolation = true;
    }
  });
  await page.goto(\`http://localhost:3000\${process.env.ROUTE}\`, { waitUntil: 'networkidle' });
  await browser.close();
  if (sawViolation) process.exitCode = 1;
});
"
```

Check at least one route from every distinct policy branch the middleware produces (e.g. hotsite vs. dashboard vs. auth), not just one representative route — a per-route-group CSP difference is exactly the kind of branch a unit test can assert on paper while still being wrong about what the browser actually needs.

---

## Web test binary resolution (`npx vitest` vs `pnpm exec vitest`)

`ci:fast` runs web tests via `pnpm --filter @ikaro/web test`, which resolves the Vitest binary from the workspace's own `node_modules`. Running tests via `npx --prefix apps/web vitest run` can resolve to a completely different binary — different version, different plugin chain — producing results that don't match CI.

**The trap:** an agent sees 4 specs "failing" with `npx` and spends time on phantom fixes. The same specs pass immediately with `pnpm`. Or vice versa: `npx` gives a green result that CI later contradicts.

| Wrong ❌ | Correct ✅ |
|---------|-----------|
| `npx --prefix apps/web vitest run <file>` | `pnpm --prefix apps/web exec vitest run <file>` |
| `npx --prefix apps/web vitest run` | `pnpm --filter @ikaro/web test` |

**Rule:** to verify web tests locally in a way that matches `ci:fast`, always use `pnpm --filter @ikaro/web test` (full suite) or `pnpm --prefix apps/web exec vitest run <file>` (single spec). Never use `npx vitest` for authoritative results.

---

## JSX inside `vi.mock()` factories for external (node_modules) packages

Vite v8 changed its import-analysis pass to use Rolldown (a Rust-based parser). Rolldown rejects JSX — it can only parse plain JS/TS. When Vitest hoists `vi.mock('some-package', () => ({ default: () => <a>...</a> }))` to the top of the file, the hoisted code runs through Vite's import-analysis **before** the React JSX transform, causing a parse failure on every spec that contains this pattern.

This broke four specs simultaneously in M13-S16 (`Sidebar`, `BottomNav`, `ManagerSheet`, `CustomerShell`) — all used `vi.mock('next/link', ...)` with a JSX factory. The error message is:

```
Failed to parse source for import analysis because the content contains invalid JS syntax.
If you use tsconfig.json, make sure to not set jsx to preserve.
Unexpected JSX expression
```

**Fix pattern** (same as `next/image` and `next/font/google`): use a global `resolve.alias` in `vitest.config.ts` pointing to a `__mocks__/<name>.ts` file that uses `React.createElement` instead of JSX:

```ts
// vitest.config.ts — resolve.alias block
'next/link': path.resolve(__dirname, '__mocks__/next-link.ts'),
```

```ts
// apps/web/__mocks__/next-link.ts
import React from 'react';
const MockLink = ({ href, children, className, onClick, ...rest }) =>
  React.createElement('a', { href, className, onClick, ...rest }, children);
export default MockLink;
```

Remove every per-file `vi.mock('next/link', ...)` that used JSX — the global alias takes over automatically.

**Packages already aliased in `vitest.config.ts`:** `next/font/google`, `next/image`, `next/link`, `client-only`, `server-only`.

**Rule:** if you need to mock any external package whose factory would return a React component (JSX), **do not** write `vi.mock('package', () => ({ default: () => <...> }))`. Check `apps/web/__mocks__/` first; if no mock exists, create one using `React.createElement` and wire it in `vitest.config.ts`. JSX belongs in the component file, not in a mock factory.

---

## Pre-push hook failures (`ci:fast`)

`ci:fast` = `pnpm build:test-deps && pnpm lint && pnpm prettier --check . && pnpm type-check && pnpm architecture-check && pnpm --filter @ikaro/backend test:unit && pnpm --filter @ikaro/bff test:unit && pnpm --filter @ikaro/hotsite-templates test` (the last step was added with TD56: the package's specs are the only gate on the template catalogue and its append-only asset manifest, and no CI job ran them before; TD37-S22, 2026-09-01: added `pnpm architecture-check` after `type-check` — full-codebase static architecture validation now runs at push time, not just in a separate CI job)

Runs automatically on `git push`. Fix these before re-pushing.

| Failure message | Cause | Fix |
|-----------------|-------|-----|
| `Barrel import from ports/` | `import ... from '../../ports'` | Import from the specific file path |
| `Barrel import from shared/domain/` | `import ... from '../../shared/domain'` | Import from the specific file |
| `no-restricted-imports: cross-context import` | Context A importing from Context B's path | Route through `src/shared/` or a port+adapter |
| Jest `Cannot find module` | Wrong relative path depth | Count the `../` levels from the spec file location |
| `[doc-link-integrity] § heading does not resolve` on a **source file** (not a doc) | A `§ Heading` citation of a doc, inside a string or comment, must match the heading text exactly; the check also scans string literals, and a heading containing backticks cannot be written inside a template literal (it ends the string and the file stops parsing) | Cite the exact heading in a comment above the code, and keep the runtime message to the plain file path |
| Type error on `complement` field | VO expects `string \| undefined`, DTO has `string \| null \| undefined` | Normalise with `?? undefined` at the VO call site |
| `Test Suites: N failed` while every executed test passed, with `A jest worker process was terminated by another process: signal=SIGTERM`; or a `pnpm --filter @ikaro/backend test:integration` run that ends `Exit status 143` with no `FAIL` line | Two heavy Jest runs ran at once on the same host (two agent sessions: a pre-push hook, a unit run or the integration suite): `earlyoom` sees the memory spike and SIGTERMs the Jest workers. `/tmp` is a tmpfs here, so the Jest cache (`/tmp/jest_rs`) counts as RAM too. It is not a test failure | Before starting a push or an integration run, and again after a failure, `pgrep -af "jest\|git push"` to see the other run; wait on that PID (never a `pgrep -f` loop), `rm -rf /tmp/jest_rs`, then run yours again on its own. Kill only a tree you started, by PID. Never `--no-verify` |
| Every suite after some point fails with `connect ECONNREFUSED 127.0.0.1:<port>` and `Test Suites: N failed` while the first suites passed, or `test:integration` ends `Exit status 143` | One jest process running the whole backend integration suite grows past the host's RAM and `earlyoom` kills it, or kills the Postgres test container mid-run (the later suites then find nothing listening). Not a code failure | Run the suite as four sequential jest processes so memory resets between them: `NODE_OPTIONS="--max-old-space-size=4096" npx jest --selectProjects integration --maxWorkers=1 --shard=<i>/4` for i = 1..4, from a script file, and the real-storage specs once with `NODE_OPTIONS="--experimental-vm-modules --max-old-space-size=4096" npx jest --selectProjects integration-gcs --maxWorkers=1`. Read each run's `Tests:` line. M26-S18b: the single process was killed three times, the four shards passed (164 suites, 2,263 tests) |
| `Backend Unit Tests` fails with every test passing and `Jest: Coverage for branches (76.84%) does not meet "global" threshold (80%)` right after a ts-jest tsconfig gained `isolatedModules` (a per-file, transpile-only compile) | The per-file output emits a type-guard expression for every decorator-metadata reference (`typeof (_a = typeof X !== "undefined" && X) === "function" ? _a : Object`), and Istanbul counts each as branches that never take their `Object` side. TD62-S1: the unit run went from 8,695 branches at 88.97% to 15,161 at 76.84%, statements, functions and lines unchanged; SonarCloud's new-code coverage would drop for every PR touching a decorated class | Keep the type-aware compile (`tsconfig.json`) for the unit project and every coverage run; the per-file compile (`tsconfig.jest.json`) is for the integration projects only (`apps/backend/jest.config.ts`: `perFileTransform`, `typedTransform`). Read the `Branches : x% ( covered/total )` line, not only the percentage: a jump in the total is this, not a coverage drop in the code |
| `Type check` fails in CI on an integration spec that passed locally in Jest | The integration projects compile file by file (`tsconfig.jest.json`, `isolatedModules`), so Jest reports no type error; only `tsc --noEmit` (`pnpm type-check`) checks the spec, with `tsconfig.json` | Run `pnpm --filter @ikaro/backend type-check` before pushing (the pre-push hook does). Do not read a green Jest run of an integration spec as a type check |
| A shard or a unit run dies at start with `ENOENT … /tmp/jest_rs/haste-map-…`, or the pre-push hook shows `Jest worker ran out of memory and crashed` while every test passed | Another session cleared `/tmp` (a tmpfs) or ran heavy work at the same time; the Jest cache counts as RAM | Rerun only the affected shard (or push again once `pgrep -af "jest\|git push"` shows nothing else running). Never `--no-verify` |
| `scripts/pr-round-status.sh` exits 3 and its tail shows `ERROR: Incomplete response returned, reason: max_output_tokens` | The headless Codex review ran out of output tokens and never posted. The script's hint ("the PR names no story/TD ID") is only the most common cause | Remove the leftovers (`pr-land.md` Step 1), re-dispatch with a prompt that says "keep every intermediate agent output short and post the review comment as soon as the findings are verified", and run the script again with a fresh `--since` |
| A CodeRabbit finding you never saw, reported later by Codex as "already flagged and still unresolved" | CodeRabbit's **pre-merge checks** ("No Workarounds", "Description", "Docstring") live in its walkthrough **issue comment** (`gh api repos/lmmoreira/ikaro/issues/<N>/comments`, the one with the `Pre-merge checks` table), not in the review body or the inline comments | In round 1, read that comment's table and pool every ⚠️ row whose check this repo cares about ("No Workarounds" does); the "Description" and "Docstring Coverage" rows are generic noise |
| `pnpm architecture-check` (in the pre-push hook or `ci:fast`) aborts with `JavaScript heap out of memory` on unchanged code, with plenty of free RAM | The tool loads every registered app's TypeScript project into one process and grew past V8's default ~2.2 GB old-space ceiling, the same default that caps an un-flagged Jest run (`docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit). Seen in M25-S08, where it looked like a hook failure but was not a violation | The package's `check` script sets the ceiling explicitly: `node --max-old-space-size=4096 dist/cli.js` (`packages/architecture-check/package.json`). Do not retry blindly or skip the hook; if it recurs near 4 GB, raise the flag rather than trimming a detector |

---

## Stale local state after a merge/pull — workspace package `dist/`, worktree `.env`

Both are purely local-sandbox risks (never a real-CI one — a fresh GitHub Actions checkout always installs/builds/injects secrets from scratch) that produce a failure indistinguishable from a real regression in whatever was just merged in.

- **After a `git merge`/pull brings in changes to a workspace package's own exports (`packages/types`, `packages/validation`, etc.), rebuild that package before trusting a local type-check or `ci:fast`'s pre-push hook.** These packages are consumed by others via their built `dist/` output, not live source — `ci:fast` never rebuilds dependencies itself, it assumes `dist/` is already current. A stale local `dist/` produces a `TS2339: Property 'X' does not exist` error that looks exactly like a real bug in the freshly-merged source (M20-S05 precedent, 2026-08-25: both `packages/types` and `packages/validation` had stale `dist/` in the same push attempt, back to back, each producing a different confusing type error before `pnpm --filter <pkg> run build` — or a full `pnpm build` — resolved it).
- **A worktree's own copied `.env` file can go stale relative to sibling stories merged into `main` after the worktree was created.** A test/dev server reading `process.env` at runtime has no way to know a required var was added by a later story; the resulting failure looks exactly like a real regression from whatever was just merged (M20-S12 precedent, 2026-08-27: a worktree created before M20-S05/S09 landed `TURNSTILE_SECRET_KEY` was missing it from `apps/bff/.env`; every Turnstile-gated BFF test returned 400 instead of its expected 200/404/429/401, until `getOrThrow('TURNSTILE_SECRET_KEY')`'s fail-closed `catch` block was traced and `diff <(grep -oE '^[A-Z_]+=' .env.example) <(grep -oE '^[A-Z_]+=' .env)` found the gap). After merging sibling-story changes into a long-lived worktree, check each touched app's `.env.example` for vars its own `.env` is missing, the same way you'd rebuild a stale `dist/`.
- **The same drift runs the other way: a variable `main` retired can still sit in the worktree's `.env`, and startup validation rejects it.** The symptom hides the message. M26-S14, 2026-11-25: after merging `main` (M26-S21 replaced `CHATBOT_LLM_PROVIDER=fake` with `CHATBOT_LLM_FAKE=true`), the pre-push hook failed only on `src/app.module.spec.ts` with `Jest worker encountered 4 child process exceptions`, which reads like an out-of-memory kill. Running that one spec (`pnpm --filter @ikaro/backend exec jest src/app.module.spec.ts --selectProjects unit --coverage=false`) printed the real `Error: CHATBOT_LLM_PROVIDER was replaced by …`. Diff the `.env` keys against `.env.example` in both directions, and run a lone worker-crash spec by itself before blaming memory.

---

## `pre-pr.sh`'s custom checks only run once — never re-verified during a PR's own bot-fix round loop

`/pre-pr`'s own skill text is explicit: *"If a PR is already open for this branch, this skill exits immediately."* That means `pre-pr.sh` — including every one of its bespoke grep checks (E2E-1/2/3 as they were when this trap was found — since migrated to ESLint, see "Resolved" below — BE-2/3/5/7, WEB-1/4/5/6/7, etc., none of which are ESLint rules or `tsc` errors) — runs **once**, before a PR is first created, and never again for that PR. Once the PR is open, `/pr-land`'s round loop only re-runs `ci:fast` (ESLint + `tsc --noEmit` + unit tests) plus Codex/CodeRabbit review on each new commit. A `pre-pr.sh`-only check has no gate re-checking it for any commit added during the bot-fix loop.

**Proven, not hypothetical:** PR #429 (M20-S08, 22 commits across its own bot-fix round loop, merged 2026-08-27) shipped a real E2E-1 violation (`getByLabel(`/`getByText(` in `apps/web/e2e/hotsite-editor.spec.ts`) — a rule that had existed since M13-S41 (2026-06-18), two months earlier. It sat on `main` undetected until M20-S12's own work found it the next day. Most likely mechanism: the violating test code was added in a later round-loop commit, after the PR's one-time `pre-pr.sh` gate had already passed.

**What this means in practice:** "pre-pr already passed" is only true as of the commit that triggered it — never assume it still covers whatever the bot-fix loop has added since. If you add or change code that a `pre-pr.sh`-only check (not `ci:fast`, not an ESLint rule) would have caught, re-run the relevant check by hand before pushing. The underlying trap applies to every remaining `pre-pr.sh`-only check until each gets the same treatment.

**Resolved for E2E-1/E2E-2/E2E-3 (TD37-S23, 2026-08-31):** all three migrated from `pre-pr.sh` bespoke grep checks to real ESLint `no-restricted-syntax` selectors in `apps/web/eslint.config.js`, which run as part of `pnpm lint`/`ci:fast` on every push — including every bot-fix round-loop commit, not just the one `pre-pr.sh` run before a PR first opens. `scripts/pre-pr.sh`'s own E2E-1/E2E-2/E2E-3 checks were removed once the ESLint rules confirmed identical scope, so there's no longer a duplicate/stale check to fall out of sync.

---

## Backend unit coverage: the global `functions` gate (85%) drops when you replace specs, not only when you add untested code

`apps/backend/jest.config.ts` gates the unit project on global statements 85 / branches 80 / functions 85 / lines 85, and `jest` exits 1 with every test green. The log line is easy to miss: `Jest: Coverage for functions (84.05%) does not meet "global" threshold (85%)`. Compare against a recent passing run's `Functions : 85.13% ( 3941/4629 )` line (`gh api --allow-escape-sequences repos/<owner>/<repo>/actions/jobs/<job-id>/logs | sed 's/\x1b\[[0-9;]*m//g' | grep -E 'Functions +:'`).

M23-S36 replaced ten specs with four, and dropped 23 points of function coverage for two reasons that no single file shows: (1) each `subscribe(…, (event) => this.handle(event))` is a function, and a spec that exercises one subscription leaves the other arrows unexecuted; (2) the deleted specs were the only callers of most event builders, so those builders' `withTenantId()`/`build()` went uncovered. **Rule:** when a refactor deletes specs, drive every function the new code creates, and let each test build its input with the real builder for that case (`it.each` over a map of builders) instead of one representative event.

---

## SonarCloud CPD (Duplicated Lines %) > 3% on new code

SonarCloud gates on ≤ 3% duplicated lines on **new code**. A private method duplicated across two use cases easily pushes past this threshold.

| Situation | Wrong ❌ | Correct ✅ |
|-----------|---------|-----------|
| Admin-email logic duplicated in two notification use cases | `private sendAdminEmail(...)` method in each use case (~18+ lines each) | Call `dispatchTemplatesToMany()` on `BaseNotificationUseCase` (`docs/AGENT_PATTERNS.md` #21); the use cases don't carry their own dispatch/log flow |
| Payload serialisation repeated in multiple aggregate methods | Inline `this.props.lines.map(...)` block copy-pasted into `approve()`, `cancel()`, `reschedule()` | Extract `private lineSummaryPayload()` / `private totalPricePayload()` helpers in the aggregate |

**Rule:** Any block of ~10 identical lines that appears in ≥ 2 new files will breach the CPD gate. Extract before it ships — retrofitting after CI fails requires an extra commit cycle.

**Per-class boilerplate counts too (M23-S36):** four handlers that each copied the same constructor + logger field + `handle()` body (24 lines) drove `new_duplicated_lines_density` to 9.3% against the 3% gate, even though every handler's own subscribe list was different. Put the shared half in a base class (`AuditLogHandlerBase`) and keep only the per-class parts in each subclass. Check the per-file numbers before reasoning about *where* the duplication is: `curl -s "https://sonarcloud.io/api/measures/component_tree?component=lmmoreira_ikaro&pullRequest=<N>&metricKeys=new_duplicated_lines,new_lines&qualifiers=FIL&ps=50"` — a bot review can name the wrong block (it blamed the subscribe calls; loyalty's whole subscribe block is 5 lines, yet the file showed 24 duplicated).

**Sibling use cases count too (M23-S28):** the three customer-email use cases for the recurring-schedule events each repeated the same constructor, template lookup, customer and service resolution, skip guard and dispatch: 141 duplicated lines, 5.9% against the 3% gate, with SonarCloud reporting 0 open issues throughout (only the gate failed). They now extend `BaseRecurringScheduleCustomerNotificationUseCase`, which holds the flow and leaves each subclass its input type and two hooks (`templateKeyFor`, `variablesFor`): the template-method shape of `BaseBookingReminderNotificationUseCase` (`docs/AGENT_PATTERNS.md` #23). When writing the second sibling of a flow, ask whether a third will copy it, and extract before pushing.

**Cross-app exception:** removing a translation/mapping layer between two systems that previously used different naming conventions (e.g. a BFF dropping its snake_case↔camelCase translation once the backend itself switched to camelCase — M13-S10) can make their validation schemas become textually near-identical, even though nothing is functionally duplicated — each app independently re-validates the same business rules for a legitimate reason (the BFF gives fast feedback before round-tripping to the backend; the backend stays authoritative). Reuse `@ikaro/validation` where both apps can safely share the exact validation contract. Do not add a Sonar CPD exclusion merely to preserve an accidental duplicate; any intentional exception must be explicitly justified in the PR and remain narrow.

**Concrete precedent — genuinely identical code, not the cross-app exception above:** M17-S31 (2026-07-20) needed the exact same tiny `uuidv7()`/`isUuidV7()` pair in both `apps/backend` and `apps/bff`. Duplicating it deliberately (to keep the two apps decoupled) worked fine as a single function, but the gate failed (4.4% vs. the 3% threshold) the moment a second identical function was added to both copies. This is real duplication, not independently-justified re-validation — the fix was to extract it, not exclude it via `sonar.cpd.exclusions`. It landed in `@ikaro/validation`, whose own `package.json` description already declares "never consumed by apps/web" (the exact constraint this `node:crypto`-using code needed) and which both apps already depend on via a plain main-barrel import — see the next section for why a new package.json `exports` subpath was tried first and didn't work.

**Two apps' schemas that must stay identical belong in one package both can import (TD56-S01).** The story locked an "independent mirror" between `@ikaro/validation` and `apps/web` for four new strict shapes (`NAVIGATION`, `CONTENT_BLOCK`, the section `presentation`, the detail-page settings), and the two copies alone took new-code duplication to 4.2% against the 3% gate with 0 open issues. They now live once in `packages/types/src/hotsite-schemas.ts` (`@ikaro/types` already carries zod as a peer dependency, and apps/web imports it); only the loose, older module schemas stay mirrored, held together by fixtures. A mirror is justified when the rules genuinely differ per app, not when only the import restriction forces a second copy.

**Moved code can be misreported as "new" duplication:** SonarCloud's PR-diff `new_duplicated_lines_density` metric is computed against the diff, not against whether the duplicated *content* is actually new. Extracting an existing inline block into a brand-new file (e.g. splitting a controller's inline Zod schemas into a sibling `*.schemas.ts` file) makes every line of that block show up as "added" in the diff, even though the text itself already existed pre-move and was already duplicated against the backend's equivalent schema before the extraction. Don't trust the PR-scoped percentage alone when a finding coincides with a pure move/rename — verify with the SonarCloud API (`/api/duplications/show` for the file, `/api/measures/component_tree` comparing the PR branch vs. `main`) whether the flagged lines were duplicated on `main` already. If they were, apply the cross-app exception above deliberately; do not add a broad exclusion or treat the move itself as the source of the duplication.

---

## `moduleResolution: "Node"` doesn't see package.json `exports` subpaths

`apps/backend/tsconfig.json` and `apps/bff/tsconfig.json` both set `"moduleResolution": "Node"` (classic Node resolution) — a deliberate override of the base config's `NodeNext` (`packages/config/tsconfig.base.json`). Classic resolution only understands a package's `main`/`types` fields; it does not read the `exports` field at all, so a package.json `exports` subpath (e.g. `"./uuid-v7": { "types": "./dist/uuid-v7.d.ts", ... }`) type-checks fine in isolation but fails `tsc --noEmit` with `TS2307: Cannot find module` the moment backend or BFF tries to import it (confirmed the hard way during M17-S31's review response, 2026-07-20, before landing on the real fix below).

**A subpath export that is genuinely needed also needs a `paths` entry in every consuming project, or `pnpm dep-cruise` fails with `not-to-unresolvable`.** dependency-cruiser does not read a package's `exports`: `apps/backend/tsconfig.json` maps `@ikaro/types/protocol/*` to `../../packages/types/dist/protocol/*` for exactly this reason, and a bare import of an unmapped subpath is unresolvable in every project. TD56-S01 added `@ikaro/types/testing/hotsite-module-contract` (shared test fixtures) with `exports` and `typesVersions` only, and the first CI run failed on it in backend, web and validation; the fix was a `"@ikaro/types/testing/*"` entry in each of those three `tsconfig.json` files. Reproduce locally with `pnpm dep-cruise` (it needs `packages/types/dist` built).

**If you need to scope a shared utility to backend+BFF only (never apps/web):** don't reach for a subpath export on `@ikaro/types` (its main barrel is what apps/web imports, so a subpath doesn't even solve the actual isolation problem — it only adds an unresolvable import). Instead, put the file in a package whose own `package.json` description already declares it's backend+BFF-only — `@ikaro/validation` is exactly that (*"Shared Zod business-rule validation schemas for backend and bff — never consumed by apps/web"*) — and export it from that package's plain main barrel. Both apps already depend on it, so no subpath is needed at all.

---

## Bulk find-and-replace refactors (snake_case → camelCase, renames)

A blanket `sed`/find-replace on a field name is unsafe the moment that exact identifier is reused by a **different, unrelated** DTO or contract. `country_code` existed both in `TenantSettingsProps.localization` (the rename target, M13-S10) and in the unrelated `ProvisionTenantDto`/`POST /internal/tenants` request body — a repo-wide rename silently corrupted the second one twice in the same session, each time only caught by a failing integration test, never by `tsc`.

Worse: `tsc --noEmit` passing after a bulk rename is **not** proof the test fixtures are correct. A mock built with an `as unknown as X` cast (common for `jest.fn()` mocks that don't conform to a strict interface) bypasses the type checker entirely — a stale field name inside one of these mocks compiles cleanly and only fails when the test actually runs.

**Before running a bulk rename:**
1. Grep every occurrence of the identifier first; group by which DTO/contract each one actually belongs to — don't assume one name means one meaning.
2. After the `sed`, run the full affected test suite (not just `tsc --noEmit`) — type-checking alone will miss any fixture hidden behind a type-erasing cast.

---

## Early return + downstream branch coverage gap

Adding an early-return guard (e.g., `if (existingCustomer && existingAdmin) return`) closes a happy path quickly but creates new uncovered branches: the false-arms of the downstream `if (!existingCustomer)` / `if (!existingAdmin)` blocks that are now only reachable when **one** log exists.

SonarCloud gates on **branch** coverage (not just line coverage) for new code. Missing false-arms show as uncovered even when line coverage looks fine.

**Fix pattern:** add two partial-retry tests per use case — one that pre-seeds only the customer log, one that pre-seeds only the admin log:

```typescript
it('sends only admin email when customer log already exists (partial retry)', async () => {
  await logRepo.save(NotificationLog.create({ ..., notificationType: 'XXX_CUSTOMER', channel: 'EMAIL' }));
  const result = await useCase.execute(baseDto);
  expect(result.customerEmailSent).toBe(false);
  expect(result.adminEmailSent).toBe(true);
});

it('sends only customer email when admin log already exists (partial retry)', async () => {
  await logRepo.save(NotificationLog.create({ ..., notificationType: 'XXX_ADMIN', channel: 'EMAIL' }));
  const result = await useCase.execute(baseDto);
  expect(result.customerEmailSent).toBe(true);
  expect(result.adminEmailSent).toBe(false);
});
```

These two tests together cover the four branch combinations introduced by the early return + two independent guards.

---

## A compile/test failure only exists in CI, and won't reproduce even in a clean clone

GitHub Actions' `pull_request` trigger checks out the **speculative merge** of your branch with the base branch (`main`) — `refs/pull/<N>/merge` — not your branch's raw HEAD. If `main` has concurrently changed a file your branch also touches, even with zero textual conflict (git auto-merges cleanly, no `CONFLICT` markers), the *merged result* can fail to compile or fail a test that neither branch fails on its own.

**Symptom:** CI reports a compile error (e.g. `TS2554: Expected 1-3 arguments, but got 4`) at lines that look correct in `git show <your-commit>:<file>`. The error does not reproduce in a completely fresh `git clone` + `pnpm install --frozen-lockfile` + the exact CI command — because that reproduces your branch *alone*, not the PR's speculative merge with the current tip of `main`.

Found in TD23-S11: `main` merged a concurrent story (TD24-S02) that changed a shared test helper's function signature (`makeController()`, 4 params → 3, dropping `eventBus`) in `staff.controller.spec.ts`. The PR branch had added new call sites elsewhere in that same file, still using the old 4-arg form — `main` never touched those specific lines, so git's line-based merge saw no conflict, but the merged file ended up calling a 3-param function with 4 arguments.

**Fix:** `git fetch origin main && git merge origin/main` locally, reconcile any content only your branch added against `main`'s changes by hand, re-verify locally, then push. Don't spend time trying to reproduce a CI-only failure by inspecting your own commit in isolation — check whether `main` has diverged first.

**Never rebase an already-pushed/reviewed branch.** Rebasing rewrites the already-pushed commits and forces a `--force` push, which invalidates existing review/CI history on those commits. A regular merge commit + normal push keeps everything intact.

**A stale local branch can make a bot review flag files as wrongly "deleted" that were never touched.** If another session merges new files to `main` while your feature branch is still based on an older commit, a cross-tool reviewer (Codex/CodeRabbit) diffing your branch against the *current* `main` can report those files as removed by your PR — they're not; your branch's base just predates their creation. The check isn't "does the finding look plausible" (it will) — it's whether your branch has actually merged the latest `main` yet. Run `git fetch --unshallow origin` first if the worktree is a shallow clone (`git merge origin/main` otherwise fails with `fatal: refusing to merge unrelated histories`), then `git merge origin/main` and re-push before re-triaging the finding.

**The same stale base also makes a bot report changes to files the PR never touched, not only "deleted" ones.** Codex's two-dot diff against a newer `main` listed 46 `apps/web` files as differing in a billing-only PR (M25-S09, PR #765 round 2). Before triaging a finding on a file outside the PR, compare it with `gh pr view <N> --json files` (GitHub's own file list for the PR) and `gh api repos/<org>/<repo>/compare/main...<sha>` (a three-dot comparison: the files on the branch side only). If the file is in neither, the finding is about code outside the PR: decline it in a `Re:` comment with that evidence (naming the owning story if the concern is real on `main`), or merge `origin/main` first if you want the next review to be against a current base. Do not "fix" the file in the PR.

**The inverse also happens: a branch that predates a deletion on `main` makes a reviewer report the deleted files as *added* by your PR.** A cross-tool reviewer comparing your branch tree to the current `main` tree sees files `main` removed after you forked as present only on your side. (PR #759, round 1: five migration integration specs deleted on `main` were reported as an Important "this PR adds migration specs"; `gh pr view <N> --json files` listed the PR's 13 real files and none of them.) Before the first Codex dispatch, if `main` has moved, `git merge origin/main`, and tell the reviewer to read the merge-base diff. Answer such a finding with the file list and the merge, not a code change.

**A bot review's claim that a required doc update is "missing from this PR" only checked this PR's own diff — it did not check whether the doc is already correct on the current `main`.** A doc update that landed earlier (e.g. during story-discovery, committed and merged before the feature branch's implementation work even began) shows zero diff in the implementation PR, because there's nothing left to change — not because the doc was skipped. Verify against `main`'s real current content, not the PR diff: `gh api repos/<org>/<repo>/compare/main...<commit-sha>` returns `{"status": "identical"}` when that earlier commit (and everything in it) is already part of `main`, which answers the question directly and doesn't require a full `git fetch --unshallow` just to check whether a specific commit is already there. M22-S01 precedent, PR #479 round 9, 2026-09-15: Codex flagged a migration adding 5 new tables as missing a matching `docs/DATABASE_SCHEMA.md` update "in the same PR" — the doc already fully documented every table and column the migration created, column-for-column, landed in an earlier story-discovery commit confirmed identical to `main`'s tip via the API compare above. Declined with that evidence rather than adding a no-op doc change to satisfy the finding.

---

## Playwright E2E flakiness that reproduces in CI but not locally — pull the actual trace/log artifacts, don't guess

> **A spec that passes in the morning and fails in the afternoon is clock-dependent.** M23-S28 (2026-10-08): four slot-conflict specs failed from about midday on, on `main` too, and had passed earlier in the day. The spec took the guest's slot through the page (the first day that lists any slot, which is today while hours remain) and booked "the same slot" with a helper that skips days with fewer than 8 slots left (tomorrow), so no conflict arose and the guest's booking succeeded. Compare the two bookings' timestamps in the database and derive both from one source (`docs/ENGINEERING_RULES_TESTING.md` § "what is bookable now", consequence 5).

> **A whole-suite collapse can pass on the next run with identical app code, and a cancelled job saves no artifacts.** M23-S36 (2026-10-08): the first run failed ~196 specs from test #1 onward and ended with `The operation was canceled`; the run's artifact list held only `web-coverage` and `bff-coverage`, so there were no traces or server logs to read. The next run, which changed only unit-spec files, passed every spec, and another PR passed the same morning. Before treating such a run as a regression, check whether the job was *cancelled* (timeout) rather than failed, whether sibling PRs pass, and whether the app code changed between the two runs; if the cause stays unknown, say so rather than inventing one.

A CI-only Playwright failure is tempting to diagnose from the error message alone (a timeout, a stuck `.click()`) — but a fixed 30s action timeout can mean anything from "the button never existed" to "a network race put the page in a completely different state." Guessing from the error text, or trying to force-reproduce locally via repeated/stress runs, can burn a lot of time chasing the wrong mechanism — local hardware and timing rarely match CI's actual conditions closely enough for that to be reliable.

**Do this instead:** the `pr-tests.yml` Playwright job uploads `playwright-report-N` and `playwright-traces-N` (N = the leg, 1 or 2) whenever a leg is not cancelled, so a leg that passed after a retry keeps its trace, and `server-logs-N` only when that leg failed. Download and inspect them directly rather than theorizing:
```bash
gh api repos/<owner>/<repo>/actions/runs/<run-id>/artifacts --jq '.artifacts[] | {name, id}'
gh api repos/<owner>/<repo>/actions/artifacts/<artifact-id>/zip > artifact.zip
# cheapest first look — a full accessibility/DOM snapshot at the moment of failure, no trace viewer needed
unzip -p artifact.zip "<spec-name>/error-context.md"
```
`error-context.md`'s "Page snapshot" section shows exactly what was rendered when the action timed out — often immediately revealing the real cause (e.g. an unrelated error page rendered mid-flow) rather than the symptom the error message describes. Only unzip and open the full `trace.zip` in Playwright's trace viewer if `error-context.md` isn't enough (no `unzip` on the dev host: `python3 -I` with `zipfile` reads it, and the `*-trace.network` file inside is one JSON object per request).

**Download a failed attempt's artifacts before you re-run the workflow.** A re-run uploads artifacts under the same names and replaces the earlier attempt's, so `gh api .../artifacts/<id>/zip` answers `404` for the failed attempt afterwards, and the run-wide artifact list shows only the newest attempt (TD59-S03: the first trace of a flaky test was lost this way and cost a whole extra flake cycle). `gh run download <run-id> -p 'playwright-*' -D <empty dir>` right after the attempt completes, then re-run. A leg that passes after a retry keeps its trace only because that step runs on every non-cancelled leg.

**Which trace mode:** `trace: 'on-first-retry'` (the repo's setting) records the *retry*, which usually passes, so for a test that flakes once and then passes it shows the good run, not the failure. `retain-on-first-failure` records the failed first attempt, but tracing every test's first attempt made each CI leg about 2 minutes slower (median slower leg 11.4 min against 14 min, TD59-S03), so it is a diagnostic switch for the branch that is chasing a flake, not a standing setting. Do not leave it on.

Real incident: M18-S03, 2026-07-29. A customer-flow E2E spec failed intermittently in CI with `locator.click: Test timeout of 30000ms exceeded` on an existing, already-rendered button. Several plausible-sounding theories (Next.js dev-mode on-demand route compilation, backend mutation latency) were pursued first, based on local reproduction attempts that were themselves inconsistent (failed once, then passed repeatedly on identical re-runs). The actual `error-context.md` page snapshot showed the same thing on every single CI failure: the global "Tenant não encontrado" not-found page — immediately pointing at a duplicated, un-deduplicated data fetch (see CLAUDE.md's `fetchManifest`/`cache()` invariant) rather than anything related to the click or the button at all.

Second incident: TD59-S03, 2026-11-07. A `page.waitForResponse` for the publish POST timed out at 30 s in about one run in three and passed on retry. "The publish response is slow on a loaded runner" fitted the error text and was believed for four runs. The saved trace of a failed first attempt showed otherwise: the click had completed in 20 ms and the browser sent **no request at all** for the next 29 s (the only publish POST in the trace was the end-of-test reset). A `waitForResponse` timeout with the click logged as done is "the request was never sent" until the trace's network log says otherwise. Cause: dnd-kit swallows a click that follows a drop within 50 ms (`docs/ENGINEERING_RULES_TESTING.md` § A flaky E2E is a race to find, item 5).

---

## Cloudflare Turnstile's test sitekey never renders an interactive iframe

**Cloudflare's "always passes visible" test sitekey (`1x00000000000000000000AA` — the only sitekey this repo ever configures) auto-verifies without rendering an interactive challenge iframe at all.** The real widget script runs against it and calls `turnstile.render()` normally, but instead of loading a visible `<iframe src="https://challenges.cloudflare.com/...">`, it writes a dummy token straight into its own hidden `<input type="hidden" name="cf-turnstile-response">` the moment `render()` resolves. An E2E assertion built around `page.frameLocator('iframe[src*="challenges.cloudflare.com"]')` will time out waiting for an element the test key was never going to produce — no matter how correct the surrounding app code is.

**Confirmed empirically (M20-S09 PR #433, 2026-08-26):** the same "guest completes Turnstile" E2E assertion failed identically across three consecutive review rounds. The first two fix attempts were both real, correct, necessary bugs — a `TurnstileWidget` lifecycle bug that recreated the real widget on every parent re-render, and a completely missing CSP allowance for `challenges.cloudflare.com` that would have broken the feature in production for every real visitor — but neither one was ever going to make an iframe appear, because the test key doesn't produce one. The actual root cause was only found by instrumenting the live test with `page.evaluate()` to dump the widget's real DOM and `window.turnstile`'s state, which showed a fully-rendered, fully-verified widget with zero `<iframe>` elements anywhere in the tree.

**Fix:** wait on the hidden input Cloudflare's own client exposes for this exact non-JS-fallback purpose, not on iframe rendering:

```ts
// BAD — the test sitekey never renders this
const turnstileFrame = page.frameLocator('iframe[src*="challenges.cloudflare.com"]');
await expect(turnstileFrame.locator('body')).toBeVisible({ timeout: 15_000 });

// GOOD — this is what the test sitekey actually produces
await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(/.+/, {
  timeout: 15_000,
});
```

If a future story adds a *second*, differently-configured Turnstile widget (a real production sitekey exercised against a different environment), re-verify this assumption for that specific sitekey before reusing the hidden-input wait — this behavior is a documented property of the test key, not necessarily every key. (Relocated from the former `ENGINEERING_RULES.md`, 2026-09-20, TD41 — this is a test-execution nuance, not a code anti-pattern.)

---

## SonarCloud's `sonar.tests`/`sonar.test.inclusions` is a separate analysis path from `sonar.sources`/`sonar.exclusions`

**Excluding a directory from `sonar.sources`/`sonar.exclusions` does NOT exclude it from being scanned as a "test" if it still matches `sonar.test.inclusions`.** SonarCloud runs two independent classification passes over the same files: one decides what counts as `sources` (application code, subject to `sonar.exclusions`), the other decides what counts as `tests` (subject to a *different* config key, `sonar.test.inclusions`/`sonar.test.exclusions`). A directory already excluded from the first pass can still be picked up by the second, with its own separate rule set — including test-quality rules like S1607 ("remove this unit test or explain why it is ignored"), which fires on Playwright's own documented `test.skip(condition, reason)` API.

**Confirmed empirically (TD44-S4, PR #516, 2026-09-26):** `apps/web/e2e/**` was already excluded from `sonar.sources`, but a genuine, temporary `test.skip(...)` call added to a spec under that same directory still tripped S1607 — the first thing in this repo's e2e suite to ever hit it, since e2e specs essentially never use `test.skip()`.

**Fix:** add the directory to `sonar.test.exclusions` too, as its own separate config key — don't assume the `sonar.exclusions` entry already covers it:

```properties
sonar.test.exclusions=apps/web/e2e/**
```

---

## CI workflow configuration traps

These affect `.github/workflows/` files, not application code — but cause CI to fail or produce misleading results just as surely.

| Trap | Root cause | Fix |
|------|-----------|-----|
| SonarCloud job re-runs `test:cov` for all packages, doubling PR build time | A Sonar job (`sonar` in `pr-tests.yml`, displayed as "SonarCloud Analysis") generates its own coverage instead of downloading artifacts that sibling test jobs already uploaded | Declare `needs: [backend-unit, bff-unit, web-unit]`, download their artifacts via `actions/download-artifact`, and only run `test:cov` for packages not covered by those jobs (`@ikaro/observability`, `@ikaro/env-validation`, `@ikaro/validation`, `@ikaro/hotsite-templates`). See `pr-tests.yml` for the reference pattern. |
| Trivy permanently blocks PRs on a CVE that has no upstream fix | Removing `ignore-unfixed: true` means un-patchable CVEs fail every PR — authors can do nothing to resolve them | Keep `ignore-unfixed: true` in the PR-blocking Trivy scan. Track unfixed CVEs separately in `weekly-jobs.yml`'s `trivy-unfixed` job (Monday cron, `ignore-unfixed: false`, `exit-code: '0'`, SARIF uploaded to GitHub Security tab). |
| A CI step uses `npx -y <tool>` — different jobs on the same PR can silently get different tool versions | `npx -y` downloads the latest version at runtime — not pinned, not cached, not in the lockfile | Add the CLI as a root `devDependency` (pinned in `pnpm-lock.yaml`, cached by `actions/setup-node`) and use `pnpm exec <tool>` in the workflow step. See `wait-on` in `pr-tests.yml` as the reference. |
| An `actions/*` step uses a floating tag (`@v4`) — zizmor / CodeRabbit flags it as Major security | GitHub-owned action tags are mutable — the tag can be silently redirected to a new commit with different code | Pin ALL actions (including `actions/checkout`, `actions/setup-node`, `actions/download-artifact`) to full commit SHAs. The workflow files are the source of truth for the current SHAs (`grep -rhn 'uses:' .github/workflows`); `docs/GITHUB_WORKFLOWS_GUIDELINES.md` has the lookup command under § 7. CI Implementation Conventions. |
| "Optimizing" the Checkov job's path condition from a step-level `if:` to a workflow/job-level `paths:` filter — or assuming "no job-level `if:`" alone is enough to keep a job unconditional when it has a `needs:` chain | The `checkov` job must *run and report success* on every PR (it's shape-compatible with a required status check). With `on.pull_request.paths` the job never starts on non-terraform PRs — the check stays "Expected — waiting for status" forever and blocks merge (same failure class as the S08 infra-only PRs that needed `--admin` bypass, from the other direction). **Corrected 2026-07-23:** "job unconditional" (zero job-level `if:`) turned out NOT sufficient by itself. `checkov`'s `needs: [test-suite-passed]` has no explicit `if:` either, so it falls back to the *implicit default* `if: success()` — which doesn't just check the direct need's conclusion, it propagates a "skipped" status transitively from further upstream (`backend-unit` etc., skipped on an infra-only PR) even though `test-suite-passed` itself explicitly used `if: always()` and genuinely resolved to `success`. Confirmed live on PR #192: `checkov` never actually scanned Terraform on an infra-only PR at all — the whole job silently skipped before its own `dorny/paths-filter` step ever ran, despite matching this row's "keep it unconditional" guidance exactly. | Keep the step-level design (below) **and** add an explicit job-level `if: always() && needs.test-suite-passed.result == 'success'` — the `always()` specifically breaks transitive skip-propagation from jobs this one doesn't even directly depend on; the explicit result check still correctly refuses to run if the direct need genuinely failed. Then: `dorny/paths-filter` step computes the filter, scan + SARIF-upload *steps* gated on `steps.filter.outputs.terraform == 'true'`. See `gitleaks`/`snyk-sca`/`checkov`/`trivy-scan` in `pr-tests.yml` for the corrected pattern. Filter path is `infra/terraform/**` (fixed in M17-S11 — the original `infrastructure/terraform/**` was stale and the gate silently never fired) |
| A job that consumes `vars.X`/`secrets.X` reads an empty string even though the value is definitely set on the repo | The value is set as an **environment-scoped** GitHub Variable/Secret, but this job declares no `environment:` (e.g. a PR-triggered plan job, which must run without an approval gate) — GitHub only exposes environment-scoped values to jobs that declare that exact environment | Use repo-level (not environment-scoped) Variables/Secrets for anything a no-`environment:` job needs. See `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Repository Secrets vs. Variables — this exact rule was already documented from M17-S23 and still got violated once during M17-S24, so don't assume "I know the rule" is enough; grep the section against every new Variable/Secret you add. |
| A branch-protection required-check name is added the same PR that introduces the workflow/job producing it | The check doesn't exist on `main` yet — every *other* open PR (based on `main`) has no workflow to produce that check name at all, so it sits as "Expected, waiting to be reported" forever, forcing an admin-override merge on unrelated work | Never add a context to `required_status_checks` until its producing workflow is already merged to `main` and has run there successfully at least once. Merge the workflow first (not required), confirm a real run on `main`, *then* `gh api PATCH .../required_status_checks` as a distinct follow-up step. Real incident: M17-S24, 2026-07-21. |
| A required check name (e.g. `Trivy Image Scan (backend)`) never satisfies even though the job visibly ran/skipped in the Actions UI | **Corrected 2026-07-23 — the original diagnosis here was wrong, verify empirically before trusting a theory this table itself once recorded.** First, the fact that made both the original AND this session's own initial diagnosis wrong: GitHub branch protection treats a required check that genuinely *reports* "skipped" as satisfying the requirement, same as "success" (documented GitHub behavior — search "GitHub required status check skipped" if this needs re-confirming later). A check that merely reports skipped is NOT the bug here. The actual bug is narrower and different in kind: a check name that never reports *at all* (not even as skipped) stays "Expected — waiting for status" forever, and THAT blocks merge. It's NOT about a job-level `if:` being present. `trivy-scan` had *zero* job-level `if:` for a full day (the 2026-07-22 "fix" below) and the exact same collapse into the raw, un-templated `Trivy Image Scan (${{ matrix.service }})` reproduced live on PR #192. The real mechanism is the same transitive skip-propagation as the Checkov row above: with no explicit `if:`, the job falls back to implicit `if: success()`, which propagates "skipped" from jobs several levels upstream (`backend-unit` etc.) even though the job's *direct* need (`test-suite-passed`) genuinely succeeded — so the job never starts at all, and a job that never starts can't expand its matrix, regardless of *why* it never started. | Add an EXPLICIT job-level `if: always() && needs.test-suite-passed.result == 'success'` (not "remove the `if:` entirely") — `always()` breaks the transitive skip-propagation; the explicit result check still refuses to run if the direct need genuinely failed. Per-step conditions (e.g. `needs.detect-changes.outputs.app == 'true'`) still correctly gate the real build/scan work once the job is allowed to start. Real incidents: TD27 PR #185 (2026-07-22, misdiagnosed as "job-level `if:` + matrix" — that fix removed the `if:` entirely and didn't actually resolve it) and a fresh CI-gate PR (2026-07-23, root-caused for real against live PR #192 evidence). |
| PR's `mergeStateStatus` is `BLOCKED` even though `gh pr checks` shows every check passing or correctly skipping | A required-status-check name in branch protection has silently drifted from what the producing workflow's job actually reports (renamed at some point without updating branch protection) — GitHub treats an unmatched required name as "never reported," not "failed," so it never shows up in the visible failure list | Compare `gh api repos/<owner>/<repo>/branches/main/protection/required_status_checks --jq '.checks[].context'` against the actual reported names on the PR's head commit: `gh api --paginate repos/<owner>/<repo>/commits/<sha>/check-runs --jq '.check_runs[].name'` (the `--paginate` matters — the API's default page size truncates before alphabetically-late names like `SonarCloud`/`TypeScript`, which will look "missing" even when they ran fine). Any required name with no matching reported name is the actual blocker. Real incident: TD27 PR #185, 2026-07-22 — `SonarCloud Code Analysis` was required, the job reports `SonarCloud Analysis`; this exact class of gap was already flagged as an open mystery in the operator-local (gitignored, so absent from a fresh clone) `docs/BOOTSTRAP_LOG.md`'s M17-S08 entry (2026-07-15: "several required checks never triggered... worth investigating separately") but never root-caused until this session. **If the missing names belong to a workflow that was just re-run with `--failed`, re-run the whole workflow (`gh run rerun <run-id>`) instead of touching branch protection** (PR #655). |
| `docker buildx build --cache-from`/`--cache-to type=gha` silently never caches — every build is a full rebuild, no error, no warning | `ACTIONS_RUNTIME_TOKEN`/cache endpoint vars exist on the runner but aren't exposed to plain `run:` steps by default — only `docker/build-push-action` auto-detects and injects them; a raw `docker buildx build` in a `run:` step gets nothing | Add `crazy-max/ghaction-github-runtime` as a step before any `docker buildx build` using `type=gha` cache. Real incident, M17-S25/TD30, 2026-07-22: found missing in three separate places at once (`pr-tests.yml`, both of `deploy-staging.yml`'s build jobs, `weekly-jobs.yml`) — the gap had existed silently since whichever story first added Trivy scanning. |
| Assuming a repo's PR review is mandatory because `required_status_checks` has many entries configured | `required_status_checks` only gates the PR *merge button* — it doesn't, by itself, block a direct push to the branch. Whether direct pushes are blocked at all is a **separate** setting (`required_pull_request_reviews`/`restrictions`) | Before relying on "a PR is required" as a security assumption, check `gh api repos/<owner>/<repo>/branches/<branch>/protection --jq '{required_pull_request_reviews, restrictions}'` directly. Real finding, TD30 story-discovery, 2026-07-22: this repo has extensive required status checks but no enforced "require PR before merging" setting at all. |
| `gh run rerun <run-id>` on a workflow gated by a "still current" staleness check (compares `HEAD` of the target branch against the run's own triggering SHA) keeps failing that check forever, even on a fresh rerun | A rerun reuses the *original* run's `GITHUB_SHA` — it never updates to the branch's current tip. Once the branch moves past that commit, the staleness check can never pass again for that run object, no matter how many times it's rerun | Trigger a genuinely new run instead: `workflow_dispatch` (if available) targets whatever the branch's tip is *at trigger time*, giving it a fresh `GITHUB_SHA` every time. Real incident: M17-S27, 2026-07-23 — `deploy-staging.yml`'s `check-current` job correctly detected staleness on every rerun of a run triggered before a docs-only commit landed on `main`, since that commit didn't match the workflow's own `paths:` filter and so never produced a fresh run of its own. |
| A path-filtered `push`-triggered workflow has no way to manually redeploy the branch's current tip without a real, matching code change | An empty commit (`git commit --allow-empty`) doesn't help — GitHub's `paths:` filter matches *changed files*, and a truly empty commit changes none, so it never triggers a path-filtered workflow at all, contrary to what "trigger via empty commit" instructions sometimes assume | Add `workflow_dispatch: {}` to the workflow's `on:` block, matching whatever sibling workflow in the same repo already has it (e.g. a promote/deploy pipeline for another environment). Real incident: M17-S27, 2026-07-23 — `deploy-staging.yml` had no `workflow_dispatch` while `deploy-production.yml` already did; discovered only when a real redeploy was needed and neither an empty commit nor `gh run rerun` worked. |
| WIF verification fails with `gcloud auth list --filter=status:ACTIVE` even though `google-github-actions/auth` succeeded | The auth action supplies an external-account credential file; `gcloud auth list` does not expose the expected active-account field in that mode | Verify the generated credential file's `service_account_impersonation_url` against the expected IAM Credentials URL without echoing either value. This proves the authenticated target without logging credential content (TD34, 2026-07-24). |
| `gcloud run deploy` with multi-container `--container=NAME` flags fails with `ERROR: (gcloud.run.deploy) unrecognized arguments: --region, --project` — the error text misleadingly suggests trying `gcloud alpha run deploy`/`gcloud beta run deploy` | The **stable** track already supports `--container`/`--depends-on` (confirmed via `gcloud run deploy --help`) — the real, documented rule is that non-container-specific flags (`--region`, `--project`, etc.) must be specified **before** the first `--container` flag; anything placed after gets parsed as belonging to that container's own flag group instead, and the generic "try alpha/beta" suggestion in the error is a red herring, not the actual fix | Put every service-level flag (`--region`, `--project`, ...) before the first `--container=...` group in the command. Real incident: M17-S34, 2026-08-04 — the first real staging deploy after the collector sidecar story merged failed with exactly this error; reproduced locally against a live `gcloud` CLI (old ordering reproduces the failure verbatim, corrected ordering gets past arg-parsing) before fixing `deploy-staging.yml`/`deploy-production.yml`. |
| A CI gate meant to enforce "prerequisite Y was actually done" is built as a path-diff check (`dorny/paths-filter`, or native `on.push.paths`) instead of a live-state check | A diff only answers "did *this push* touch path X" — `gh run rerun` reuses the same already-computed diff and can never clear it (a different, worse failure mode than the staleness row above: here no rerun clears it, fresh or not), AND any later, unrelated push also has an empty diff against X regardless of whether Y was ever satisfied, so the gate silently passes even when Y was never done at all | Check live state instead of a diff: e.g. `git merge-base --is-ancestor <last-relevant-commit> <candidate-commit>` combined with `gh api repos/<owner>/<repo>/actions/workflows/<other-workflow>.yml/runs` to confirm a qualifying run of the *other* workflow actually succeeded at or after the last relevant change — not "did this commit's diff mention it." Real incident: M19-S02, 2026-08-11 — a first-drafted `foundation-apply-required` gate in `infra-deploy.yml` (meant to block automatic applies until Foundation's separately-gated IAM apply had actually run) shipped with exactly this flaw, plus a wrong first-attempted remediation message ("just re-run this workflow"), before a live-state redesign replaced it entirely. |
| A new CI check needs to verify state owned by a separately-privileged pipeline (e.g. a protected Foundation/IAM apply) | Reaching for that pipeline's own service-account credential — even a read-only one — widens the *checking* workflow's blast radius into a boundary it was deliberately never granted access to; the check only needs to know whether the other pipeline already ran, not to act as its identity | Prefer a zero-new-trust signal already available to the checking workflow's existing permissions — here, the GitHub Actions API (`gh api .../actions/workflows/<name>/runs`, default `GITHUB_TOKEN`, `permissions: { actions: read }`) to ask "did workflow W succeed," instead of impersonating the other side's Terraform planner/deployer identity to ask the infrastructure directly. Real incident: M19-S02, 2026-08-11 — granting `infra-deploy.yml` read-only impersonation of Foundation's planner SA to check IAM state was under consideration, caught before implementation by the question "does tf-planner have the same access as foundation — could that be a privilege-escalation problem?" — TD34's whole point is that these identities stay separate. |
| A label-based override (`infra-app-mix-ok`) added after the PR is opened does not turn the check green | `pr-quality.yml` runs on `pull_request` types `opened`/`synchronize`/`reopened`, not `labeled`, and a rerun replays the original event payload, whose label list predates the label | Create the PR with the label (`gh pr create --label ...`). If it is already open, push any commit (or close and reopen the PR) so a fresh event carries the label (M23-S28). Observed even with the label on `gh pr create` (M25-S15b, PR #774): the first run's `opened` event can still lack it, so the check shows red on round 1 with no code at fault, and the next push or a close-and-reopen clears it. So: whenever a diff mixes `infra/terraform/**` with `apps/**`/`packages/**`, open the PR already carrying the label, and never wait for the check to fail before adding it |
| A diagnostic "baseline" draft PR off `main` shows its Playwright and unit jobs as `skipping` and the gate "passes" | The `detect-changes` filter (`apps/**`, `packages/**`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.nvmrc`, `docker/**`, `scripts/integration-*.cjs`, the two PR workflows) matches nothing in an empty commit, so every app job is skipped | Make the baseline commit change one filtered file harmlessly (a trailing newline in `.nvmrc` works), then compare its failing set with the PR under investigation; close the draft PR and delete its branch afterwards (M23-S28) |
| A Bash call in a worktree-isolated session is refused with "too complex to verify that it stays inside the worktree" | The guard parses the command: `git`/`gh` combined with `&&`, `$(...)`, a pipe feeding a computed value, a loop, or `-f key="$(...)"` cannot be shown to stay inside the worktree | One simple statement per call with literals inlined (compute first, paste after: e.g. a base64 string for `gh api -f content=...`). Put poll loops in a script file and run `bash <script>`. Run `git fetch` and `git diff` as separate calls. Never `git checkout main` inside a worktree: restore single files with `git checkout origin/main -- <path>` (M23-S28) |

---

## Two PRs that are each green can be red together on `main`

The gates (`pr-tests.yml`, `pr-quality.yml`) run on `pull_request` only. `main` is not re-tested when a PR merges, and two PRs that never saw each other can merge hours apart without a re-run. M23-S36 and M23-S32 each passed Playwright on their own branch; after both merged, four slot-conflict scenarios failed on every later PR, including ones that touched none of that code (M23-S28, 2026-10-08).

**Diagnose, do not assume it is your change:**
1. Compare the failing test set with your diff. Failures in an area you did not touch are the first signal.
2. Prove it with a baseline: a draft PR off `main` whose only change is a newline in `.nvmrc` (an empty commit is skipped, see the workflow-traps table), then compare the failing sets. If `main` fails the same way, the cause is not your PR.
3. Reproduce and fix it locally (`docs/TESTING_STRATEGY.md` § Layer 5, "Running Playwright locally") instead of spending a 12-minute CI round per theory. A CI gate failing on a pre-existing issue is fixed on the branch that needs it green, in its own commit (CLAUDE.md §7), not skipped.
4. Read the failing run's own evidence before theorising: the page snapshot in `error-context.md`, the backend log, and the rows in the database. In M23-S28 the page showed "request sent" where a conflict was expected, and the two bookings were on different days, which pointed at a clock-dependent helper rather than a backend double booking.

---

## A shared domain error needs its mapper in `shared/http/`, and a use case with no `await` must not be `async`

- **A domain error that lives in `src/shared/domain/` and is raised by a route and by a direct caller** fails `shared-vo-error-mapper-coverage` if its mapper sits in a context's `http/` directory (the detector then expects that context's own mapper, such as S06's `billing-error.mapper.ts`). Put it at `src/shared/http/<name>-error.mapper.ts` (`clock-error.mapper.ts`, M25-S12).
- **SonarCloud `typescript:S7503` flags an `async` method with no `await`.** Make the use case synchronous. The controller then wraps the call in `try/catch` and `return mapXxxError(err)`: there is no promise to `.catch`.

---

## A `/pr-review` run by Claude as seven parallel agents costs about ten times what Codex's run of the same skill does

Seven `general-purpose` agents each re-read the same diff and the same large docs: about 1.17M tokens for one review of a 2,100-line PR (M26-S19a), against 60–150k tokens for a Codex run. A run that dies on a usage limit and is relaunched pays it twice. When the runner is not Codex, `/pr-review` runs **single-pass** (one reader, all lenses, one read) in round 1 and **delta** (only the commits since the last `Head reviewed:` line) afterwards, with reading rules that keep production and spec files in full and read docs, the plan file and skill mirrors as hunks or by `cmp` (`.claude/commands/pr-review.md` Step 0b). Do not fan the lenses out into agents to "make it more thorough": the full mode is Codex's, and a delta that only touches comments, diagrams or docs needs no review round.

## Quick pre-commit checklist

Before every `git commit`, verify:

- [ ] `dto.x !== undefined ?` patterns → replaced with `??` or positive `=== undefined` branch
- [ ] No nested ternaries — use `if/else`
- [ ] No `z.string().uuid()` or `z.string().email()` — use `z.uuid()`, `z.email()`
- [ ] Lines ≤ 100 chars — run `pnpm prettier --write .`
- [ ] Every generated ID uses `uuidv7()` — not `Date.now()`, not fixed strings
- [ ] Slugs in integration tests are unique: `` `prefix-${uuidv7()}` ``
- [ ] `RequestModule` in context module `imports[]` (not just the test app)
- [ ] `EventBusModule` in integration app `imports[]`
- [ ] Domain events listed in the **publishing** context, not duplicated
- [ ] Every `@Patch` body schema with all-optional fields ends with `.default({})`
- [ ] Every endpoint called as a setup step in `*.integration.spec.ts` exists in the controller (`grep -n "@Patch\|@Post" controller.ts`)
- [ ] No private `sendAdminEmail`-style methods duplicated across notification use cases — dispatch through `BaseNotificationUseCase` (`dispatchTemplatesToMany()`, `docs/AGENT_PATTERNS.md` #21)
- [ ] Early-return guard added? → add two partial-retry tests (one log pre-seeded each way) to cover the new branch arms
- [ ] Builder/aggregate fields with no `withXxx()` setter → mark `readonly` (S2933)
- [ ] Integration test 403/404 assertions use `expect(res.status).toBe(403)` — not bare supertest `.expect(403)` (S2699)
- [ ] Unused method parameters suppressed with `_param` prefix — not `void param;`
- [ ] Global (non-tenant-scoped) cron use cases that read-then-write (e.g. `findUnprocessedDueBetween` → `markProcessedMany`) isolate each unit of work so a row that went stale across an `await` boundary fails one group, not the whole run
- [ ] New/changed dependency override goes in `pnpm-workspace.yaml` — never `package.json`'s `pnpm` field (silently ignored on pnpm 11)
- [ ] Before a bulk rename/`sed`, grepped every occurrence to confirm the identifier isn't reused by a different, unrelated DTO/contract — and ran the affected test suites afterward, not just `tsc --noEmit`
- [ ] Web test results verified with `pnpm --filter @ikaro/web test` or `pnpm --prefix apps/web exec vitest run` — NOT `npx vitest` (different binary, produces false results)
- [ ] Any new `vi.mock()` for an external package that returns JSX → created `apps/web/__mocks__/<name>.ts` + added `resolve.alias` in `vitest.config.ts` instead of putting JSX inside the factory (Vite v8 rejects JSX at import-analysis time)
