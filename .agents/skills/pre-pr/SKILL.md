---
name: pre-pr
description: Run the pre-PR checklist against the current branch. This is the mandatory gate - run it once when the story implementation is complete. If a PR is already open for this branch, this skill exits immediately. Once it opens the PR, posts the CodeRabbit review trigger, dispatches Codex /pr-review in the background, verifies it started, then hands off to /pr-land.
metadata:
  short-description: Run the mandatory pre-PR checklist
---

Run the pre-PR checklist against the current branch. This is the mandatory gate — run it **once** when the story implementation is complete. If a PR is already open for this branch, this skill exits immediately.

> **AGENT RULE:** Runs automatically once local implementation self-verification (type-check, lint, tests) is clean — no separate permission prompt to start it. This was already authorized when `/story-discovery` returned READY for this story (CLAUDE.md §9's autonomous implementation chain).

> **STUCK-CONDITION RULE (applies to every step below, not just Step 4):** "Fix it and re-run" has an implicit bound — if the same failure survives a couple of genuine fix attempts, or the only apparent fix would be a workaround CLAUDE.md §7 forbids, stop and escalate to the user as a stuck condition (CLAUDE.md §9) rather than continuing to iterate.

---

## Step 0 — Pre-flight

**1. Check if a PR is already open for this branch:**
```bash
gh pr list --head "$(git rev-parse --abbrev-ref HEAD)" --json number,url --jq '.[0]'
```
If a PR exists → print its number and URL, then **stop**:
> PR #N is already open — pre-pr is a no-op at this point. Monitor CI checks with `gh pr checks <N> --repo lmmoreira/ikaro`.

**2. Check for uncommitted changes:**
```bash
git status --short
```
If there are staged or modified files → list all of them for visibility, then commit with specific file names (never `git add -A`) — no permission prompt needed, this is already covered by the chain-wide authorization from story-discovery's READY verdict (CLAUDE.md §9). Follow the commit format in `/implement-story` Step 3: `feat(<context>): <description> (<story-id>)` (`<story-id>` is `M0X-SYY` or `TDNN-SYY`), with the `Co-Authored-By` trailer (Codex adds `Co-Authored-By: Codex <noreply@openai.com>` explicitly; Claude Code adds its own).

**3. Check the branch is mergeable with `main` before `gh pr create`.** Run `git fetch origin`, then `git merge-tree --write-tree origin/main HEAD` as its own call (a non-zero exit means conflicts). On a conflict, `git merge origin/main` (never rebase), resolve, re-run the affected checks, push, and only then open the PR. A PR that opens `CONFLICTING` runs no CI at all, and the first sign is a status script that sees one check instead of dozens (TD53-S6, PR #650: a 430-file rename conflicted with hotsite work that landed during the story). A large rename or rewrite also needs a fresh citation scan after the merge, because the merged-in files can carry the old form.

---

## Step 1 — Script checks (automated)

Run:
```bash
bash scripts/pre-pr.sh
```

This covers (the script's own header is the source of truth): checks 1, 5, 6, 7, 11, 12, 14, 15, 17, 18, 22–29 (28: a new entity must be registered in `integration-global-setup.ts`; 29: names in code are English: new paths and routes, i18n key names, test ids and exported names; Portuguese only as locale values; runs the `english-names` detector alone, `scripts/english-names-check.sh`); W1; WEB-1/WEB-4/WEB-5/WEB-6/WEB-7; BE-2–BE-5/BE-7 (changed files only; BE-4, builders for new entities, events and commands, still runs here, while `/bad-smell-audit` no longer runs it). Check 16 (`.skip()`/`.only()` in tests) was retired (TD37-S15) — now enforced full-codebase via ESLint (`jest/no-disabled-tests`/`jest/no-focused-tests`, `vitest/no-disabled-tests`/`vitest/no-focused-tests`) as part of `pnpm lint`, not this script. E2E-1/E2E-2/E2E-3 were likewise retired (TD37-S23) — now enforced via ESLint (`apps/web/eslint.config.js`'s `no-restricted-syntax` E2E-1/E2E-2/E2E-3 selectors) within each rule's configured scope (E2E-1: `apps/web/e2e/**/*.spec.ts`; E2E-2/E2E-3: `apps/web/**/*.tsx`, excluding `*.spec.tsx`) as part of `pnpm lint`, not this script.

If the script exits with issues, fix them and re-run. Do not proceed to Step 2 with script failures outstanding.

**Docs-only branches:** the pre-push hook skips the rest of `ci:fast` when a push touches only docs/tooling files but still runs `pnpm architecture-check` (dead pointers, `doc-orientation`, the `context.md` size budget), and blocks the push on a non-zero exit. Run it yourself before committing a docs change anyway, so the failure shows before the push; treat a non-zero exit as a script failure.

---

## Step 2 — Compiler checks

Identify which apps have changed files. Fire all relevant commands in parallel:

```bash
# backend (if changed)
pnpm --filter @ikaro/backend run type-check 2>&1 | grep -E 'error TS' | head -20
pnpm --filter @ikaro/backend run lint 2>&1 | grep -E ' error ' | head -20

# bff (if changed)
pnpm --filter @ikaro/bff run type-check 2>&1 | grep -E 'error TS' | head -20
pnpm --filter @ikaro/bff run lint 2>&1 | grep -E ' error ' | head -20

# web (if changed)
pnpm --filter @ikaro/web run type-check 2>&1 | grep -E 'error TS' | head -20
pnpm --filter @ikaro/web run lint 2>&1 | grep -E ' error ' | head -20
```

Empty output = clean. Any `error TS` line = failure; report and stop.

Also run the dependency graph gate, whenever the diff adds a file or an import (CI's "Dependency graph validation"; `ci:fast` does not run it, so a circular import first shows up on the PR):

```bash
pnpm dep-cruise 2>&1 | grep -E 'error |violation' | head -20
```

Only `✔ no dependency violations found` lines = clean. An `error no-circular` or `not-to-unresolvable` line = failure; report and stop. (A `import type` still counts as an edge: break a cycle by moving the shared type into the file both sides import, not by switching to `import type`.)

---

## Step 3a — Agent checks (diff-triggered, loaded on demand)

List the changed files once (`git diff --name-only origin/main...HEAD`), then **load `docs/DEFINITION_OF_DONE.md`** and **consult `docs/ANTI_PATTERNS.md` by diff trigger, not whole**: it is about 175 rows (127 KB, and `/pr-review` reads it in full once per review), so for each kind of file in the diff `grep -n -i -E` the table for the identifiers and nouns of what changed (a decorator, a class suffix such as `use-case`, `controller`, `repository`, `module`, `handler`, a library or helper name, `migration`, `React`, `Tailwind`) and read only the rows that match, then the rows the table below cites by name. Run only the rows the diff triggers and record every other row as "n/a" in the final summary. When a row fires, **read the cited section** instead of working from its one line here: each rule's full explanation lives in exactly one canonical doc, and a line below is only the trigger and the way to check it. Script results from Step 1 are not repeated here.

**Already enforced before this step, so not re-checked by hand.** The chain pushes before `/pre-pr`, and the pre-push hook runs `pnpm lint` and `pnpm architecture-check`. What each one covers, by the rule id `pnpm architecture-check` prints, so the limit of the claim is visible: `transactional-save`: a repository `save()` in a use case (`contexts/*/application/*.use-case.ts`, receiver typed `*Repository`) outside an `ITransactionManager.run()` callback, and nothing else; `aggregate-primitive-vo`: a property of an aggregate whose name is in its closed registry (`aggregateValueObjectRegistry` in `architecture-policy.json`: `email`, `phone`, `address`, `slug`, `color`, the money fields, `startTime`/`endTime`, `date`, `timezone`) typed as a primitive and not the shared VO, and not getter return types; `error-prototype-chain`: a class that extends `Error` directly and declares a constructor without `Object.setPrototypeOf(this, new.target.prototype)` (a subclass of a base domain error inherits it); `lock-catalog-coverage`: every locking port method's name appears somewhere in `docs/LOCK_CATALOG.md`, and nothing about the entry's content, order or test; `unsafe-use-existing` and `reverse-di-alias` (with script check 24): the `useExisting` anti-pattern. What these do not cover is checked in the rows and sections below. If code changed since the last push, `pnpm architecture-check` re-runs all of them.

### Triggered checks

| If the diff contains… | Verify | Rule lives at |
|---|---|---|
| a new route (`@Get/@Post/@Put/@Patch/@Delete`) in a `*.controller.ts` | a request block exists in `apps/backend/http/<context>/<resource>.http` (backend) or `apps/bff/http/<module>/<resource>.http` (BFF), covering the happy path and the main error cases | `docs/CODE_STANDARDS.md` § Controller rules |
| any changed `*.controller.ts` (a reordered decorator counts, not only a new route) | every literal `@Get('path')` is declared before any `@Get(':param')` in the class | `docs/ANTI_PATTERNS.md` (dynamic route before a static one) |
| a new `@Patch` | if the Zod body schema is all-optional it ends with `.default({})`: without it `ZodValidationPipe` rejects `undefined` with a 400 that unit tests do not see | `docs/CI_TRAPS.md` § Integration test runtime failures |
| a changed `*.controller.ts` or `*.service.ts` (backend, BFF) | public methods have an explicit return type (`: Promise<…>` or `: Type`); only web has an ESLint rule for it | no canonical home yet |
| a changed controller or use case | the controller calls use cases with `.catch(mapXxxError)`, never `try/catch` with a rethrown `HttpException`; a use case never `throw new HttpException` (script check 22 covers the use-case half) | `docs/CODE_STANDARDS.md` § Domain error contract (mandatory) |
| a changed `*.use-case.ts` that raises domain events | the use case never flushes them itself (no `clearDomainEvents()`, no publishing of pending events): the aggregate's repository drains them into the outbox as the last step of `save()`, inside the same transaction. The one exception is an aggregate method that changes no state (event-only): the use case publishes through `IDomainEventPublisher.publishPending(aggregate)` inside `txManager.run()` and calls no `save()`; any other direct outbox publish or `clearDomainEvents()` is a finding | `docs/ENGINEERING_RULES_BACKEND.md` § Aggregate domain events → outbox |
| a changed `*.handler.ts` or `*.listener.ts` | the DTO passed to the use case carries `event.correlationId`, never `uuidv7()` or a new id: handlers pass correlation ids through, they never originate them | `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers |
| a `@Global()` in a `*.module.ts` | a nearby comment says why it is global and where it is imported (the `exports:` pairing is CI-enforced) | no canonical home yet |
| a `*.module.ts` whose controllers or services inject `RequestContext` | `RequestModule` is in `imports:`: it is not `@Global()` | `docs/CODE_STANDARDS.md` § `/internal` routes and RequestContext |
| a changed `*.aggregate.ts` | props typed as a shared VO wherever the concept has one (`docs/VALUE_OBJECTS_REFERENCE.md`), including fields the registry does not name, and each getter returns the VO, not a primitive | `docs/ENGINEERING_RULES_SHARED.md` § Option A — aggregate props typed as VOs (mandatory) |
| a changed repository port, a changed `txManager.run(…)` callback, or a changed job, service or handler that calls a repository `save()` | no port exposes `runInTransaction(...)` or an `EntityManager`; the callback holds only database work: no event publish, HTTP or client call, storage call or other cross-service network I/O (the `transactional-io` detector knows only the side-effect methods registered with it, so a new one is checked here and registered there); a repository `save()` in a job, service or handler (the detector reads use cases only) is inside `txManager.run()` too; a durable-work relay claims or leases in a short transaction, does its I/O outside, then marks or releases in a second | `docs/ENGINEERING_RULES_BACKEND.md` § Transactions |
| a new `import … from 'typeorm'` or `'@nestjs/typeorm'` (even `import type`) in a file that is not an entity, a migration, a module or a `typeorm-*.repository.ts` | it is a finding: ESLint bans the persistence APIs by name only (`Repository`, `EntityManager`, `DataSource`, `QueryRunner`, the query builders), so another symbol passes lint. A helper that only builds SQL returns plain strings and parameters instead | `docs/ENGINEERING_RULES_BACKEND.md` § Layering inside `application/` |
| a new `@Controller('/internal/…')` or an `/internal/` path in a changed controller | the caller has no actor: either before a JWT exists (OAuth callback, public signup, tenant provisioning) or a non-user caller (provider webhook, operator or dev tooling), guarded by `InternalApiGuard`. If the BFF can send `X-Actor-*` headers for it (`buildBackendHeaders(req)`) it is misplaced: move it to the authenticated controller | `docs/ENGINEERING_RULES_BACKEND.md` § `/internal/` routes are pre-auth only |
| a new block in a `*.integration.spec.ts` | every route used as a setup step (before the `it()`) has a decorator in the controller: a missing one returns 404 and silently corrupts the setup chain | `docs/CI_TRAPS.md` § Integration test runtime failures |
| a changed `*.use-case.ts` or `domain/` file containing a literal number or duration that is a business threshold (hours, days, a cap, a limit, a percentage) | it is read from `tenants.settings` (the exact key is named in `docs/TENANTS_SETTINGS_SCHEMA.md`), or the story's recorded decisions say it is fixed; a hardcoded `48`, `180` or `7` breaks per-tenant configuration | `docs/TENANTS_SETTINGS_SCHEMA.md` § Settings by Category; `docs/ANTI_PATTERNS.md` (hardcoded business values) |
| a function that duplicates a shared helper | no inline `deepMerge` (use `apps/backend/src/shared/utils/deep-merge.ts`), and no body that re-implements trimming, digit-stripping or format conversion a shared VO or util already has | `docs/REPOSITORY_STRUCTURE.md` § Shared folder (`apps/backend/src/shared/`) |
| a response or request field that refers to a stored object (an image or document path: `tenants/…`, `tmp/…`, `*ImageUrl`, `*Path`) | the response carries a full URL from `IStorageService.getPublicUrl`, resolved at the response boundary; requests take the path. In `apps/web/` no code joins a host to a path for saved data (ESLint `IMAGE_BASE_URL_SELECTOR` blocks only `NEXT_PUBLIC_HOTSITE_IMAGE_BASE_URL`; a hardcoded host or a second variable is not caught) | `docs/API_CONTRACTS.md` § Stored objects in responses and requests |
| a changed `.tsx` in `apps/web/` with `<Image fill>` | it also has a `sizes` prop (`"100vw"` full width, `"(min-width: 640px) 50vw, 100vw"` half column); no ESLint rule enforces it | `docs/ANTI_PATTERNS.md` (`<Image fill>` without `sizes`) |
| a changed file in `apps/web/` that fetches | `bffServerFetch` is never in a `'use client'` file; `bffClient` is never in a Server Component (`page.tsx`, `layout.tsx`, or any file without `'use client'`); no raw `fetch()` builds a BFF route URL outside `apps/web/shared/lib/api/` and `features/*/api/` | `docs/BFF_ARCHITECTURE.md` § Web → BFF Transport Layer |
| a file the script flagged for `--ba-*` (check 27) | the variable is not coming from a hotsite component imported into the dashboard; a file under `shells/dashboard/` or a dashboard/account tree of a feature is a defect (rewrite with Tailwind and shadcn); `features/customer` is allowed only for the three tenant-branded customer files | `docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception |
| a file the script flagged for `dangerouslySetInnerHTML` (WEB-1) | the value passed to `__html` is sanitized (`DOMPurify.sanitize()` or equivalent) before use | `docs/ENGINEERING_RULES_SHARED.md` § Controller, Route, and Shared-UI Boundaries |
| a changed component in `apps/web/features/**/components`, `apps/web/shells/**/components` or `apps/web/shared/components` | every field of a component's props `interface` or `type` is `readonly` (Sonar S6759) | `docs/ENGINEERING_RULES_SHARED.md` § Controller, Route, and Shared-UI Boundaries |
| a new or changed dashboard or account screen under `apps/web/features/**/components` or `apps/web/shells/dashboard/**` (a list, a detail, a form with an action pane; not the tenant-branded public hotsite screens, which use the `--ba-*` building blocks of § The `--ba-*` exception) | the screen is built from the primitives of its type: a list is `ListCard` + `ListCardRows` (filters in the card's `header`), with an `InitialsAvatar` when the row design has one (the Resources rows have none), the page-level status or type badge of a detail, create or edit page is a `TopbarStatusBadge` (a badge beside a list row stays in the row), a message is `FeedbackMessage`; the new screen and its built sibling were compared side by side at 1280 and 390 px; the prototype matches the built component (a difference is corrected in the prototype); no `divide-y`/`divide-x` without a colour (ESLint), no border colour left to the default outside the dashboard | `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives |
| a new or changed `*.integration.spec.ts`, or a new file under `apps/backend/src/test/` | the spec takes its outbox, relay, inbox, transaction manager and `DataSource` from the context's `create<Context>IntegrationApp()` (option `useRealOutbox`/`outboxConfig`/`failableOutbox` when missing), reads and deletes rows with `findOutboxRows`/`deleteOutboxRows`, and nothing in `src/test/` rebuilds what a module or an existing helper provides (grep first) | `docs/ENGINEERING_RULES_TESTING.md` § An integration spec takes every bean from its context's integration app |
| a new or changed spec of any layer that handles dates | no calendar literal stands for "now" (grep `20[2-9][0-9]-[01][0-9]-[0-3][0-9]` in the spec: each hit is a fixture fact or a clock-boundary constant), and the spec was run under two other time zones and with the clock shifted | `docs/ENGINEERING_RULES_TESTING.md` § A test never depends on the calendar day |
| a rewrite of a canonical doc (`docs/RUNBOOKS.md`, `docs/OBSERVABILITY_STRATEGY.md`, `docs/DATABASE_SCHEMA.md`, `docs/API_CONTRACTS.md`) | run `/docs-audit changed:<first-sha>^..HEAD` and fix what it reports before the PR opens: a doc defect the story caused is cheapest to fix now, and PR reviewers read the diff, not the sentences it left stale around it (M26-S36: 7 defects, one naming the wrong signal in the operator runbook, survived six Codex rounds and surfaced only at `/mark-done`) | `.claude/commands/docs-audit.md` |

### Design quality (the questions `/story-discovery` §4o2 asked)
For every new class, module or helper in the diff, check without waiting for a reviewer: infrastructure (a cache, a client, I/O) sits behind a port provided through DI and no concrete adapter is created with `new` at module scope or held in module-level mutable state; the same call, decorator or helper does not exist twice across the two apps or the diff (extract it into `packages/*` when both need it); nothing is exported without a consumer. A **new** component with no port, or a duplicate, is a finding to fix before the PR opens, not after. A new BFF guard, interceptor or cache that calls the backend to decide something the backend already decides (entitlement, suspension, status) is also a finding: remove it and annotate the backend route (`docs/BFF_ARCHITECTURE.md` § Purpose, `docs/ANTI_PATTERNS.md`).

### A new job's home and a changed selector's order
These each failed a PR after a green local run (M26-S05), and `/pre-pr` is where they are cheapest to catch:
- A class that loops over many rows and calls use cases is a job: it lives in `application/jobs/` as `*.job.ts` and no `*.use-case.ts` imports another use case (`pnpm dep-cruise` fails on it; `docs/ENGINEERING_RULES_BACKEND.md` § Layering inside `application/`).
- A changed `ORDER BY` or keyset on a job selector is written in the column order of the index that serves it, and its integration spec `EXPLAIN`s the exact SQL (`docs/ENGINEERING_RULES_TESTING.md` § An `EXPLAIN` assertion that passes locally proves little).

### Cron jobs and cron-published Commands (`*.job.ts`, `domain/commands/*.command.ts`)
For every changed or new job under `application/jobs/`, verify against `docs/ENGINEERING_RULES_BACKEND.md` § Adding a cron-published event (items 1–11): a per-tenant job loops over tenants only through `TenantJobRunner` (`WindowedTenantJob` is the Booking-local convenience over it for the reminder jobs; a job such as `AvailabilityAlertSweepJob` may call the runner directly) with `REMINDER_WINDOW`/`ALERT_SWEEP_WINDOW` from `tenant-local-window.helpers.ts` (no copied `WINDOW_START`/`WINDOW_END`, no `catch` that only logs, no loop that aborts on the first tenant's error); no `await` inside a `for` loop (use `mapSequentially`), including the publish loop inside `txManager.run()`; reads happen before `txManager.run()`; every Command extends `Command` with a deterministic `dedupKey`; and a new Command with a consumer has its `pubsub-catalog.json` entry regenerated and the story's post-merge Foundation-apply step named. A new Command's payload follows item 11 (booking-side: the contact, like booking events; customer-record-based: ids only).

### New or changed lock → lock catalog and concurrent test
For changed files, grep for `lockTenantDay|lockTenantStaff|lockResources|lockService|lockCustomerAlerts|findByIdForUpdate|FOR UPDATE|pessimistic_write|pg_advisory`. If the diff adds one or moves where one is taken, verify the lock is acquired in the order `docs/LOCK_CATALOG.md` (§ 2) gives and that a concurrent integration test names it (`lock-catalog-coverage` only checks that the method's name appears in the catalog, so an acquisition that is added or moved still needs its § 3 entry, § 4 sequence and § 3.1 test updated by hand, and the catalog's order and business case reread against the change). A lock test that passes with the lock removed is not coverage (`docs/ENGINEERING_RULES_TESTING.md` concurrency rules).

### Every new source file has its own unit spec, and the changed files are measured one by one
For every file the diff adds under `apps/backend/src/contexts/*/{domain,application,infrastructure}/`, `apps/bff/src/features/**` or `packages/*/src/` (not a port, a module, a `*.types.ts`/`*.dto.ts`, a builder or an in-memory fake), a sibling `<name>.spec.ts` must exist. An integration spec, or the spec of a use case that calls the file, does not replace it: pure helpers, row mappers and SQL-result mappers are exactly what those hide. Then measure the changed files, not the suite: run `pnpm --filter @ikaro/backend exec jest <spec paths> --selectProjects unit --coverage --collectCoverageFrom='<path relative to src>' --coverageReporters=text > <scratchpad>/cov.log 2>&1` (the jest `rootDir` is `src`, so a glob starting `apps/...` matches nothing and prints 0%; send the output to a file because the app logs bury the table) and the same with `pnpm --filter @ikaro/bff` for BFF files. A file under about 80% lines, or an exported function no unit test runs, is a finding to fix before the PR opens. (M26-S14: a pure helper had no spec, a SQL-result mapper sat at 25% and a row-mapper function never ran in a unit test, a tiebreak branch and a BFF mapping were uncovered; SonarCloud's gate is differential and the integration specs ran all of it, and three review rounds did not notice. The user did.)

### Diff against the story's locked decisions
Re-read the story's `Resolved during story-discovery` block (its pattern, decisions, locked file list, named test plan and non-goals; older stories may call these "Decisions already made" or "Locked at `/story-discovery`") and its "Files to create/modify" list, and compare each against the diff. A decision not implemented as written, a listed file that is missing or moved, or a listed artifact (a builder, a helper, a doc, a test) that was dropped is a **deviation**. Do not open the PR with one unannounced: tell the user in the same message what the story said, what shipped and why, and when it is deliberate update the story text in the PR's own commit. A reviewer must never be the first to find one. (M23-S44: the story specified a builder and a round-trip test, the implementation shipped only the parser, and Codex raised it as a Critical in round 1.)

Do the same for the story's `Acceptance criteria — technical` bullets: each one names a spec, test or command that proves it, found in the diff or in CI. A bullet that holds only by construction ("imports nothing from X", "exempt", "not blocked") needs a test that pins it, and the pin must run through the new mechanism itself: existing specs that run without the new guard, decorator or gate and stay green prove nothing about an "exempt" or "not blocked" line, so it needs its own named test in the new spec (M25-S18a: the guard's exempt-tenant guarantee was argued from unchanged specs and cost a review round). A bullet with none is a deviation to fix or announce, not something to leave for `/mark-done` to find after the merge (TD57-S01: an action-pane line saying `shared/` imports nothing from `@/shells` had no test, and neither the PR review nor CI noticed).

--- A story with no `Resolved during story-discovery` block (an older one, or one that skipped discovery) has no locked decisions to diff: say so in the summary and rely on its acceptance criteria and the use case.

### Acceptance criteria and use-case flows: all of them, before the PR opens

The checks above prove the code is well made; this one proves it is **complete**. `/mark-done` audits the same things after the merge, and a gap found there costs a follow-up PR, so find it now. Read the story's `Acceptance criteria — product` **and** `— technical` lists and the use case it cites (`docs/USE_CASES.md`), then build one table, one row per item:

- every **product** bullet: the code path (`file:line`) or test that delivers the behavior, including each error and edge case it names (the exact status, message and copy, not "an error");
- every **technical** bullet: the spec, test or command that proves it (the paragraph above on bullets that hold only by construction applies);
- the use case's **main flow and every alternative flow the story's scope includes**: the test or code path for each. An alternative flow or edge case that is in the use case but in no AC line is exactly what a user finds later: either implemented and tested now, or named in "Deviations" below as out of scope with the reason;
- every **state transition** the story triggers is valid per CLAUDE.md §5 (the booking state machine), and an invalid one is rejected with the status the use case names;
- the story's **non-goals**: confirm none was built.

A row with no evidence is fixed now, or announced as a deviation: never left for a reviewer or `/mark-done` to find. This table goes into the PR body (Final step), where `/pr-review` and `/mark-done` read it.

### Definition of Done: the rows this diff triggers

Walk `docs/DEFINITION_OF_DONE.md`: its checklist, and the table "Which checks a story's diff triggers" (`/mark-done` Step 4 runs the same table after the merge). For each item the diff triggers, record the evidence or "n/a: <why>"; the ones that most often reach review unchecked are a changed algorithm or event not reflected in `docs/BUSINESS_LOGIC_REFERENCE.md`, a migration without its `docs/DATABASE_SCHEMA.md` table and `integration-global-setup.ts` registration, a flipped journey `GAP` status, sibling Create/Edit files that drifted apart, and a getter derived from aggregate state with no test that runs every transition touching its inputs. A check that can only run after the merge (a Pub/Sub IAM binding, a live cloud state) is listed as "post-merge: `/mark-done`", not skipped.

### Read your own diff

Read `git diff origin/main...HEAD` once end to end as a reviewer would: leftover debug code, commented-out code, a `TODO` with no TD behind it, an unrelated edit, a file outside the story's locked list, a secret or token (Gitleaks gates the repo, and it is public). Anything unexplained is removed or explained in the PR body.

---

## Step 3b — bad-smell-audit (mandatory, per changed layer)

Identify which layers have changed files, then invoke bad-smell-audit in PR mode for each in parallel:

```
apps/backend/ changed  →  /bad-smell-audit backend --pr
apps/bff/ changed      →  /bad-smell-audit bff --pr
apps/web/ changed      →  /bad-smell-audit web --pr
```

The `--pr` flag scopes the audit to files changed in this branch only. BE-4 is retired from both `/bad-smell-audit` modes (mechanized by `pnpm architecture-check`, TD37-S07); the script's own diff-scoped BE-4 (Step 1) still runs. Use `/bad-smell-audit backend` (no flag) for a full codebase audit on demand.

Wait for all invocations to complete before continuing. The audit reports findings per check and a total issue count (it never says "FAIL"): **a total above 0 blocks Step 4**. Fix every finding, then re-run the audit for that layer. The audit's **Advisory** block (design and performance: a call per item in a loop, an unbounded collection read, a new filter with no index, a mutation that leaves another feature's data stale) is not in that total and never blocks: fix what is cheap to fix, and list each one you leave, with the reason, under "Advisory findings" in the PR body.

---

## Step 4 — Integration tests (autonomous)

**Before starting, check the machine.** Push hooks queue behind each other now (`scripts/pre-push-lock.sh`, TD72), but a run you start by hand does not take that lock. Run `free -m` and `pgrep -af '^git push|jest'`: another session's push hook or test run alongside this one has made earlyoom SIGTERM jest workers (a failed hook with every test green, M26-S22), and Claude Code kills a background run when memory is critically low. Start only with about 6 GB free and nothing else running, run the two suites below one at a time, and if one was killed for memory, restart it only once the machine is quiet. A SIGTERM is never a code failure and never a reason for `--no-verify`.

**Run the whole backend suite in four shards when memory is tight.** One jest process over all the suites outgrows the host and `earlyoom` kills it (and sometimes the Postgres container, after which every later suite fails with `ECONNREFUSED`). Put a loop in a script file and run it with `run_in_background: true`: for `i` in 1..4, `NODE_OPTIONS="--max-old-space-size=4096" npx jest --selectProjects integration --maxWorkers=1 --shard=$i/4 > <scratchpad>/be-integration-shard$i.log`, then once more for the real-storage specs, `NODE_OPTIONS="--experimental-vm-modules --max-old-space-size=4096" npx jest --selectProjects integration-gcs --maxWorkers=1 > <scratchpad>/be-integration-gcs.log` (the integration suite is two Jest projects: only the specs whose file name contains `gcs` need the flag), then read each log's `Test Suites:` and `Tests:` lines. The shards are the same suite, so the "run all" decision above still holds. `docs/CI_TRAPS.md` has the symptoms of a killed run.

**Choose the backend scope from the diff, not by habit.** `jest --findRelatedTests` selects the integration specs that import a changed file, directly or through other files, so the dependency graph does the picking and no list is written by hand. Count first, run nothing:

```bash
cd apps/backend
npx jest --listTests --selectProjects integration integration-gcs --findRelatedTests <every changed non-spec file under apps/backend/src, relative to apps/backend> | grep -c '\.spec\.ts'
npx jest --listTests --selectProjects integration integration-gcs | grep -c '\.spec\.ts'   # not `wc -l`: it also counts jest's banner lines (182 against 179 in M26-S26)
```

- **Run only the related specs** when the related count is under about 60% of the suite **and** the diff changes no widely imported file. New code in a module few specs boot, or a contained change to one flow, is this case. Run `npx jest --selectProjects integration --maxWorkers=1 --findRelatedTests <files>` with `NODE_OPTIONS="--max-old-space-size=5120"` (flags before the file list, because it consumes everything after it), and the same with `--selectProjects integration-gcs --maxWorkers=1` and `NODE_OPTIONS="--experimental-vm-modules"` when the related list holds a `gcs` spec.
- **Run the whole suite** when the related count is about 60% or more, when the diff touches a widely imported file (anything under `src/shared/`, a shared domain error or base class, the test harness under `src/test/`, a `*.module.ts` that many test apps boot), or when the PR changes many existing flows. Counting is cheap, so do it before deciding; M26-S22 was a mostly new feature, yet its 28 changed files reached 152 of 159 suites through one widely imported domain error and the shared test apps, so it ran everything.
- A brand-new file wired into a module is not isolated: it reaches every spec that boots that module (M26-S22's new slug files each reached 56 suites through `platform.module.ts`).
- State the choice and both counts in the PR body (`related N of M, ran related | ran all`). CI always runs the whole suite, so a narrowed local run never replaces it; it only decides how much of it runs here first.
- The BFF component suite is small (about 30 suites) and always runs whole.

```bash
pnpm --filter @ikaro/backend test:integration > <scratchpad>/be-integration.log 2>&1   # both Jest projects, one after the other
pnpm --filter @ikaro/bff test:component > <scratchpad>/bff-component.log 2>&1
```

Run each as its own command with `run_in_background: true` and wait for its completion notice, never in the foreground. The backend suite takes about 5 minutes in CI (5m17s for 171 suites at TD62 Story 1's merge) and longer on a small local host, close enough to the foreground timeout ceiling that a foreground run can reach it: a foreground run that reaches it is killed and takes its test containers with it, and the failures printed at the end (`terminating connection due to administrator command`, `the database system is shutting down`) are that teardown, not a test failure. Read the `Test Suites:` and `Tests:` lines of each log and `grep '^FAIL'` it.

```
### Step 4 — Integration tests
✅ PASS — X suites, Y tests
```
or:
```
### Step 4 — Integration tests
❌ FAIL — [failing suite and test names]
Blocked: fix failures before opening the PR.
```

If the BFF component suite fails every spec with `ENV validation failed: ... received undefined`, the worktree is missing its gitignored env files (`apps/bff/.env`, `apps/backend/.env`, `apps/web/.env.local`): copy them from the main checkout (`/implement-story` Step 0 item 4) and re-run. It is not a code failure, and the first run in a fresh worktree is where it shows.

If a failure survives a couple of genuine fix attempts, or the only apparent fix would be a workaround CLAUDE.md §7 forbids, stop and escalate to the user as a stuck condition (CLAUDE.md §9) rather than continuing to iterate.

---

## Final — Verdict and PR gate

Emit the full summary:

```
## Pre-PR Checklist — <branch>

Step 0   pre-flight          ✅
Step 1   script              ✅  0 issues
Step 2   type-check + lint   ✅  clean
Step 3a  agent checks        ✅  clean  (triggered rows only, the rest n/a)
Step 3a  AC + UC flows        ✅  N of N evidenced (table in the PR body)
Step 3a  Definition of Done   ✅  rows triggered: <list> / n/a
Step 3b  bad-smell-audit     ✅  clean (backend + web)
Step 4   integration tests   ✅  X suites, Y tests

---
Total issues: 0
```

**If all steps pass**, proceed directly to `gh pr create` (CLAUDE.md §9 PR GATE: forbidden until this skill clears) — no permission prompt; this was authorized when `/story-discovery` returned READY. State that all checks passed and the PR is being opened, then open it:

```bash
gh pr create --title "feat(<context>): <description> (<story-id>)" --repo lmmoreira/ikaro --body "$(cat <<'EOF'
## Summary
- <bullet>

## Story
<story-id>

## Acceptance criteria evidence
| Acceptance criterion (product and technical) | Evidence: `file:line`, test, or command |
|---|---|
| <criterion> | <evidence> |

Use case flows: <UC-0NN main flow and each alternative flow in scope, each with its test or path; anything out of scope named with the reason>

## Deviations from the story
<none, or: what the story said, what shipped and why>

## Test plan
- Type-check, lint, unit: <result>
- Integration: <related N of M, ran related | ran all>: <result>
- E2E: <result, or "none: covered by <where>">

## Not verified
<what could not be checked here and why (for example a live check that can only run after the merge), or "none">

## Advisory findings
<each advisory design or performance finding from the audit that was not fixed, with the reason, or "none">

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

`<story-id>` is `M0X-SYY` for a milestone story or `TDNN-SYY` for a TD story. A PR with no story or TD ID (a chore or test-infrastructure fix) drops `(<story-id>)` from the title, and its `## Story` section says it is intentionally story-less (see Step 5b). In a worktree session the heredoc form is refused as too complex to verify: write the body to a file in the scratchpad and pass `--body-file`. The body needs real line breaks (a heredoc, as above, or `--body-file`): inside shell double quotes `\n` stays a literal backslash-n, so `## Story` would not be a Markdown section, and Step 5b's headless Codex review depends on finding it.

**If the diff touches both `infra/terraform/**` and `apps/**`/`packages/**`** (typically a regenerated `infra/terraform/pubsub-catalog.json` beside app code), pass `--label infra-app-mix-ok` in the same `gh pr create` call and put the playbook's PR-body note in the body. The `no-infra-app-mix` check reads the labels present when the PR event fires, so a label added afterwards does not clear it (`docs/CI_TRAPS.md` § CI workflow configuration traps). Decide this **before** `gh pr create`, from `git diff --name-only origin/main...HEAD`: a PR that mixes infra and app code is opened already carrying the label, never labelled after the check fails. Even then round 1 can show this check red (`docs/CI_TRAPS.md`, the `infra-app-mix-ok` row); that is expected and not a finding.

**If any step failed**, list the blocking issues and stop. Do not open the PR.

---

## Step 5 — Trigger CodeRabbit, dispatch Codex, hand off (mandatory, once the PR exists)

**5a. Trigger CodeRabbit's full review.** This repo's CodeRabbit config skips automatic review on this OSS repo ("manual review required") — its own auto-posted summary comment says so. Post the trigger comment right after `gh pr create` succeeds:

```bash
gh pr comment <N> --repo lmmoreira/ikaro --body "@coderabbitai review"
```

This is a one-time trigger for round 1 only — `/pr-land` never re-posts it on later rounds.

**5b. Dispatch `/pr-review` to Codex, through `/external-review`.** First capture the round-1 timestamp `/pr-land` needs to distinguish this round's comments from anything later: `since=$(date -u +%Y-%m-%dT%H:%M:%SZ)` (as its own call). Then dispatch with one plain script call; the mechanics, the worktree rule, the runtime differences and every failure outcome live in `.claude/commands/external-review.md` and are not restated here:

```bash
bash scripts/external-review.sh dispatch --kind pr-review --id <N> --round 1
```

The dispatch also records the open round in the worktree's marker file, which the `Stop` hook reads to keep the loop going; `/pr-land` Step 4 says when it is deleted. Do not merely state that it was dispatched: the call's first output line (`EXTERNAL_REVIEW status=STARTED … pid=… log=…`) is the launch proof, and it comes from the same call, so there is no separate `pgrep` to run. `/pr-review` handles review, verification, and posting its own mandatory PR comment. Carry straight on to Step 5c: never end a turn to wait (`/implement-story` Step 4 has the wait rule).

**A PR with no story or TD ID** (a test-infrastructure fix, a chore) must say so before dispatching: put a `## Story` section in the PR body stating it is intentionally story-less, and pass this sentence as the `--extra-file` of the dispatch (a one-line file in the scratchpad): *"This PR is intentionally story-less (its body says so under '## Story'). Do not stop to ask for an ID; skip acceptance-criteria and UC-flow verification, review correctness, security, performance, architecture and test quality, and post the review comment as usual."* Otherwise the headless Codex finds no resolvable ID, asks for one, and exits without posting (PR #569, 2026-10-07), and `/pr-land` waits for a comment that never comes.

**`FINISHED` is not a failure:** a review that ended inside the watch window may already have posted. `/external-review` says how to check (a posted comment ending in a `VERDICT:` line) and what to do if it is absent; if it is there, carry on to Step 5c with that as round 1's review.

**If the call returns anything other than `STARTED` or a `FINISHED` that posted** (a usage limit, an outdated or signed-out CLI, a missing binary, any failure), follow `/external-review` (it defines each outcome, the fallback and when the user must be told) and post the fallback's review as round 1's. Hand off to `/pr-land` either way, and tell it when round 1's review is not Codex's, so it runs its status script without `--wait-codex`.

Pass `$since` to `/pr-land` along with the PR number when handing off (Step 5c) — it's round 1's waiting timestamp for `scripts/pr-round-status.sh`.

Tell the user the PR is open, the CodeRabbit trigger was posted, and the review was **verified started** (the pid and log from the call's first line, or, in a Codex session, the persistent session's id) or that the fallback review was posted and why. Do not wait for completion before considering pre-pr complete. If the dispatch call did not return `STARTED`, report the launch failure; never claim a review was dispatched.

**5c. Hand off to `/pr-land`.** This is where `/pre-pr`'s own scope ends — round 1's CI, CodeRabbit, and Codex results are collected and triaged by `/pr-land`, not here. Invoke it with the PR number, in the same turn; its Step 1 says how the wait is run (a fresh background agent, so the main session stays free).
