---
name: bad-smell-audit
description: Run a structural bad-smell audit across the full stack. Covers `apps/backend/src/`, `apps/bff/src/`, and `apps/web/`. Report every finding with file path and line number. Group findings by layer and category. At the end give a total issue count. Fix nothing - audit only.
metadata:
  short-description: Structural bad-smell audit
---

Run a structural bad-smell audit across the full stack. Covers `apps/backend/src/`, `apps/bff/src/`, and `apps/web/`. Report every finding with file path and line number. Group findings by layer and category. At the end give a total issue count. Fix nothing — audit only.

Optional argument: `$ARGUMENTS`
- `backend` or a context path (e.g. `contexts/customer`) — restrict to backend only
- `bff` — restrict to BFF only
- `web` — restrict to web only
- blank — scan all three layers
- Append `--pr` to any of the above to scope checks to PR-changed files only (e.g. `backend --pr`, `web --pr`)

---

## PR mode (`--pr` flag)

When `--pr` is present, do **not** scan the full layer directory. Instead:

1. Compute the changed file list for the relevant layer:
```bash
# backend --pr
git diff origin/main...HEAD --name-only | grep "^apps/backend/"

# bff --pr
git diff origin/main...HEAD --name-only | grep "^apps/bff/"

# web --pr
git diff origin/main...HEAD --name-only | grep "^apps/web/"
```

2. Pass this file list to the Explore agent as its explicit scope — the agent greps and reads **only those files**, not the full directory tree.
3. **BE-4 is retired** — full-codebase missing-builder coverage (entities, events, commands, primary-key `uuidv7()` defaults, and the test-data-harness registration map) is now enforced mechanically by `pnpm architecture-check`'s `test-builder-coverage`, `entity-builder-pk-uuidv7-default`, and `test-harness-registration` detectors (TD37-S07) — no LLM audit step needed for it, in `--pr` mode or otherwise. `scripts/pre-pr.sh`'s own diff-scoped BE-4 check (run by `/pre-pr` Step 1) is unrelated and still runs — it's a fast, already-mechanical, PR-diff-only check, not the audit-prompt version being retired here.
4. **BE-1 is also retired** — full-codebase, aggregate-props-typed-as-primitive-when-a-VO-exists coverage is now enforced mechanically by `pnpm architecture-check`'s `aggregate-primitive-vo` detector, against the closed, reviewed registry in `packages/architecture-check/architecture-policy.json`'s `aggregateValueObjectRegistry` (TD37-S09) — no LLM audit step needed for it, in `--pr` mode or otherwise.
5. **The advisory design and performance checks (BE-8 to BE-10, WEB-12) also run in `--pr` mode,** scoped to the changed files, and are reported apart from the blocking findings.
6. **WEB-8, WEB-9 and BFF-4 are CI-enforced too** (ESLint `raw-fetch-web`, the `ikaro-types-drift` detector and dependency-cruiser): do not hand them to the agents. WEB-3 is enforced for the direct-return forms only, so the agents check just its nested residual. All other checks (BE-2, BE-3, BE-5, BE-6, BE-7, BFF-1–3, BFF-5, WEB-1, WEB-2, WEB-3 residual, WEB-4–7, WEB-10, WEB-11) run normally but scoped to the changed file list.

If the `git diff` for a layer returns zero files, skip that layer entirely and report `(no changed files in this layer)`.

---

## Execution — parallel Explore agents

Spawn three Explore agents in parallel, one per layer. Give each agent the full check list from its corresponding section below plus its exact scope path. Request "very thorough" search breadth. Do not write the report until all three agents have returned findings.

| Agent | Scope | Checks to pass |
|---|---|---|
| Backend | `apps/backend/src/` (full) or changed files list (--pr) | Backend checks section (BE-1 through BE-7; BE-1 and BE-4 retired — see PR mode note above) and the advisory BE-8 to BE-10 |
| BFF | `apps/bff/src/` (full) or changed files list (--pr) | BFF checks section (BFF-1 through BFF-5; BFF-4 is CI-enforced, skip it) |
| Web | `apps/web/` (full) or changed files list (--pr) | Web checks section (WEB-1 through WEB-11; WEB-8 and WEB-9 are CI-enforced, skip them; WEB-3 only for the nested residual its section names) and the advisory WEB-12 |

If `$ARGUMENTS` restricts to a single layer or a specific context path, spawn only the relevant agent.

---

## Backend checks (scope: `apps/backend/src/`)

### BE-1. RETIRED — mechanized by `pnpm architecture-check` (TD37-S09)

This used to check for aggregate `Props` fields typed as a plain primitive when a shared VO already exists for that exact concept. It's now enforced mechanically, full-codebase, on every CI run — no LLM audit step needed. Skip this check; do not re-add it here. See `packages/architecture-check/src/detectors/aggregate-primitive-vo.ts` and its closed registry, `architecture-policy.json`'s `aggregateValueObjectRegistry`.

### BE-2. Duplicated `isValidXxx` / inline validation functions outside `src/shared/value-objects/`

Grep for:
- `function isValid` outside `src/shared/value-objects/`
- `const isValid` outside `src/shared/value-objects/`
- Inline regex patterns like `/^[a-z0-9-]+$/`, `/^#[0-9A-Fa-f]{6}$/`, `/@.*\./` in domain or application layer files (not in value-objects)
- `Intl.supportedValuesOf` calls outside `src/shared/value-objects/`

### BE-3. `makeXxx()` helpers or inline TypeORM entity/event/command construction in tests

Grep for:
- `function make` in `*.spec.ts` or `*.integration.spec.ts` files — **then read each match's body before flagging it**: only a real finding if it constructs a TypeORM entity (`new XxxEntity(...)` or an entity-typed object literal) or a `DomainEvent`/`Command` subclass. A helper that builds a mock (`ConfigService`, `ExecutionContext`, `Reflector`, a fake port/adapter) or a plain application-layer DTO is **not** the smell this check targets — it's about bypassing `src/test/builders/`, not "any function named `make*`." (Confirmed via TD23-S17: without the read-the-body step, this bullet produced 25/25 false positives — every match was a mock/DTO factory.)
- `new XxxEntity()` called directly inside a test `it()` or `describe()` block (not inside a builder class)
- Object literals typed as (or targeting) a TypeORM entity inside test files — whether **assigned to a variable first** or **passed directly as an inline argument** to a repository call (`.save({...})`, `.insert({...})`, `.update({...}, ...)`) when a builder for that entity already exists. (Confirmed via the skill-creator eval on 2026-07-23: a version of this check scoped to "assigned to a variable" only missed `ds.getRepository(LoyaltyBalanceEntity).save({ tenantId, customerId, currentPoints: 500 })` in `booking-completed.handler.integration.spec.ts` — a real, repeated bypass of the existing `LoyaltyBalanceEntityBuilder` that a freeform audit with no such restriction caught. The assignment step was never the smell; bypassing the builder is.)
- `new XxxEvent(...)` or `new XxxCommand(...)` (classes extending `DomainEvent`/`Command`) constructed inline with all constructor args spelled out, in **two or more** spec files (a single one-off construction in one file is fine; repetition across files is the smell)

- A `*.integration.spec.ts` outside `shared/infrastructure/outbox/` that constructs `new OutboxPublisher(`, `new OutboxRelayService(` or `new TypeOrmOutboxRepository(`, passes an `InMemoryInboxRepository` or a fake transaction manager to a relay, copies a `SELECT`/`DELETE` on `shared.outbox`, or builds a test helper, factory or world that a harness option (`useRealOutbox`, `outboxConfig`, `failableOutbox`) or `findOutboxRows`/`deleteOutboxRows` already provides: boot the context's integration app instead (`docs/ENGINEERING_RULES_TESTING.md` § An integration spec takes every bean from its context's integration app)
- A new or changed spec (any layer) with a calendar literal that stands for "now" (`YYYY-MM-DD` matches in an input or an expectation), or `setSystemTime` to a literal day only to keep one true: compute from the clock the code reads (`docs/ENGINEERING_RULES_TESTING.md` § A test never depends on the calendar day)

The fix pattern: create a `XxxEntityBuilder` (for entities) or `XxxEventBuilder`/`XxxCommandBuilder` (for `DomainEvent`/`Command` classes) in `src/test/builders/<context>/`.

### BE-4. RETIRED — mechanized by `pnpm architecture-check` (TD37-S07)

This used to check for missing `XxxEntityBuilder`/`XxxEventBuilder`/`XxxCommandBuilder` for existing classes. It's now enforced mechanically, full-codebase, on every CI run — no LLM audit step needed. Skip this check; do not re-add it here. See `packages/architecture-check/src/detectors/test-builder-coverage.ts`, `entity-builder-pk-default.ts`, and `test-harness-registration.ts`.

### BE-5. Seed file containing DDL

Check `src/shared/database/seed.ts` (and any other file under `src/shared/database/`) for:
- `CREATE TABLE`, `CREATE SCHEMA`, `DROP TABLE`, `DROP SCHEMA`
- `ensureSchemas`, `createSchemas`, `createTable`

Seeds must be data-only. Schema belongs in migrations.

### BE-6. Utility functions duplicated across files (outside `src/shared/utils/`)

Grep for:
- `deepMerge` implemented inline (not imported from `src/shared/utils/deep-merge`)
- Any function body that re-implements string trimming, digit-stripping, or format conversion that already exists in a shared VO or util
- Any function body that re-implements calendar-date-string arithmetic (adding/subtracting days, weekday lookup, local↔UTC conversion) instead of using `src/shared/utils/calendar-date.ts` — check *every* date-handling function in a touched file, not just the first one found duplicated (M23-S04 precedent, 2026-09-28: a private `addDaysToLocalDate` helper reimplementing `Date.UTC`-parsing sat a few lines from a *different* duplication in the same file that this exact audit had already caught and fixed earlier the same session — the day-arithmetic one was missed until the user pointed it out directly)

### BE-7. Builder fields without a `withXxx()` setter must be readonly (S2933)

For each `*.builder.ts` in `src/test/builders/`, find private fields initialised inline (`private fieldName = ...`) that have no corresponding `withFieldName(...)` fluent setter method. SonarCloud (S2933) flags these — a field that's never reassigned via a setter should be `readonly`.

Report: `<file>:<line> — 'fieldName' has no setter; mark readonly`

---

## BFF checks (scope: `apps/bff/src/`)

### BFF-1. Business logic in BFF controllers

BFF controllers must only call service methods and forward results — no domain logic inside controller method bodies. Grep for and flag:
- Multi-branch `if/else` chains with more than one business condition inside controller method bodies
- Mathematical calculations or date arithmetic inside controller method bodies
- Domain error classes instantiated and thrown directly from controller method bodies (not via an exception filter)
- A controller method (or a private helper called only from one) reaching directly into a **different** bounded context's service/repo/adapter — e.g. a booking controller privately fetching loyalty data itself instead of the BFF orchestrating two calls at the composition layer or the backend exposing a combined read
- Multi-call orchestration assembled directly in the controller body: a per-item fan-out (`Promise.all(items.map(...))` making one call per item) or 3+ calls (sequential or `Promise.all`) whose results are manually spread/shaped into the response inline, instead of delegating the orchestration to a mapper or service

(Added 2026-07-23 after the skill-creator eval found 4 real instances of these two patterns — cross-context reach and multi-call fan-out — in `apps/bff/src/features/{booking,customer,loyalty}` that the original three bullets didn't cover.)

### BFF-2. Module/controller naming — bounded-context vs. aggregate

BFF slice folders under `apps/bff/src/features/` must be named after a bounded context that has a BFF slice (CLAUDE.md §3: `booking`, `customer`, `staff`, `loyalty`, `platform`, `billing`; Notification has none) or a technical slice (`auth`, CLAUDE.md §11), never after an individual aggregate. Check the live list with `ls apps/bff/src/features` and CLAUDE.md §3 and §11 before flagging anything: a name that is a context or a technical slice there is correct. Flag a folder whose name is an aggregate instead (e.g. a `tenants/` folder is wrong — `Tenant` lives inside `platform`).

### BFF-3. Hotsite public controller response types

For `.public.controller.ts` files serving hotsite content, verify that methods returning resource objects or lists are typed with `Hotsite<Resource>Response` / `Hotsite<Resource>ListResponse` (from `@ikaro/types`). Flag methods whose return type is `any`, an anonymous object literal type, or a raw TypeORM entity type.

Note: only applies to existing public controllers serving hotsite content — not every public endpoint is hotsite-related.

### BFF-4. Cross-app boundary violation

**CI-enforced, skip it here.** dependency-cruiser's `no-bff-to-backend-context-import` rule (`scripts/dependency-cruiser.config.cjs`, run by `pnpm dep-cruise`, which `/pre-pr` Step 2 also runs) fails any BFF import that resolves into `apps/backend/src/contexts/`. Kept as the definition of the rule, not a check to perform by hand.


### BFF-5. New BFF Zod schema structurally identical to a new backend DTO schema (same PR)

For each new or changed `*.schemas.ts`/`*.schema.ts` file under `apps/bff/src/features/**` in this PR, find the backend DTO it validates against (same feature/module, typically `apps/backend/src/contexts/<domain>/application/dtos/*.dto.ts`, or the DTO's own class-validator/Zod shape if the backend uses one). Compare field-by-field: if every field name, type, and optionality matches with **no BFF-specific deviation** (no extra field, no different validation rule, no per-app default), flag it as an avoidable duplicate that belongs in `packages/validation/src/<domain>.ts` instead, imported by both apps.

If the two schemas differ (even in one field), that's a deliberate per-app customization, not the smell — do not flag it. Only flag true 1:1 duplication.

Fix pattern: extract to `packages/validation/src/<domain>.ts` as a single shared schema, following the direct-reuse pattern already used for `HotsiteModuleSchema` and `UpdateLeadFormConfigSchema`; import it from both `apps/backend` and `apps/bff` instead of maintaining two copies. Use a builder function (e.g. `buildUpdateTenantSettingsSchema`) instead of direct reuse only when a genuine per-app deviation exists.

(M20-S01 precedent, 2026-08-24: `apps/backend/src/contexts/platform/application/dtos/update-lead-form-config.dto.ts` and `apps/bff/src/features/platform/lead-form.schemas.ts` were shipped as two independently-hand-written, field-for-field identical Zod schemas across 3 bot-review rounds — none of Codex, CodeRabbit, or this audit's then-current checklist caught it. Found only by the user asking directly whether the duplication was correct.)

---

## Web checks (scope: `apps/web/`)

### WEB-1. `dangerouslySetInnerHTML` without sanitization (XSS)

Grep `apps/web/` for `dangerouslySetInnerHTML`. For each match, check whether the value passed to `__html` is sanitized before use (e.g. via `DOMPurify.sanitize()` or equivalent). Flag any usage where the raw, un-sanitized input is passed directly.

### WEB-2. Non-`readonly` fields in React component prop interfaces (SonarCloud S6759)

For `*.tsx` files under `apps/web/features/*/components/`, `apps/web/shells/*/components/`, and `apps/web/shared/components/` (the current domain-slice component locations — there is no flat `apps/web/components/`), find `interface` or `type` declarations used as component props (the function parameter type or `React.FC` first type argument). Report any field not marked `readonly`. Every field in a component props interface must be `readonly`.

(Stale path found 2026-07-23 while building the skill-creator eval for this command: `apps/web/components/` doesn't exist under the post-TD-21 domain-slice layout — same class of bug as WEB-7's old `apps/web/lib/api/` path.)

### WEB-3. CSS custom property type assertions

**Mostly CI-enforced; only the residual is checked here.** The `no-restricted-syntax` selectors in `apps/web/eslint.config.js` flag an `as React.CSSProperties` (or a bare `as CSSProperties`) that is a **direct** child of a `return` or of an arrow function's expression body, including the chained `as unknown as React.CSSProperties`; `pnpm lint` runs at push (the correct type is `React.CSSProperties & Record<`--ba-${string}`, string>`). The selectors do **not** match the assertion when it sits deeper in the returned expression, so check only that: grep the changed files for `as React.CSSProperties` / `as CSSProperties` inside a conditional arm, an object or an array that is returned, where the function produces custom-property keys (keys starting with `--`).

### WEB-4. Component spec files missing `// @vitest-environment jsdom`

For each `*.spec.tsx` file under `apps/web/features/*/components/`, `apps/web/shells/*/components/`, and `apps/web/shared/components/` (the current domain-slice component locations — there is no flat `apps/web/components/`), check that the very first line is exactly:
```
// @vitest-environment jsdom
```
Flag files where this annotation is missing or not on line 1. (`apps/web/shared/lib/**` spec files run in the default `node` environment — exempt from this check.)

### WEB-5. Page/layout unit tests (should be E2E only)

Grep for `*.spec.ts` or `*.spec.tsx` files that are siblings of `page.tsx` or `layout.tsx` under `apps/web/app/`. Pages and layouts require the full Next.js runtime and must only be tested via Playwright E2E. Report any such sibling spec files.

### WEB-6. Bare Node.js built-in imports without `node:` prefix

Grep `apps/web/` for import statements using bare built-in names: `from 'path'`, `from 'fs'`, `from 'os'`, `from 'crypto'`, `from 'stream'`, `from 'util'`, `from 'url'`, `from 'events'`. Flag each occurrence — SonarCloud flags these; use the `node:` prefix instead.

### WEB-7. Fetcher files not mirroring bounded-context names

Check the actual current fetcher/API layout first — `apps/web/features/<domain>/api/**` (post-TD-21 domain-slice migration; there is no flat `apps/web/lib/api/` anymore) and `apps/web/shared/lib/api/**` for cross-cutting transport helpers (`bff-client.ts`, `bff-server.ts`, `errors.ts`, etc.). Within a domain's own `api/` folder, a file is correctly named after the *resource* it fetches, not the domain — the domain is already encoded by the directory path, so `features/booking/api/services.ts` and `features/booking/api/schedule.ts` are both correct as-is. Two different domains can legitimately have same-named files for different purposes (e.g. `features/booking/api/services.ts` for staff CRUD vs. `features/platform/hotsite/api/services.ts` for public hotsite reads of the same underlying aggregate) — that is not the smell. The actual smell is a file named after an aggregate from a *different* bounded context than the directory it lives in (e.g. a `tenants.ts` file — `Tenant` is a `platform` aggregate — sitting inside a non-`platform` domain's `api/` folder), or a cross-cutting `shared/lib/api/**` helper misnamed after an aggregate instead of its actual transport purpose. (Confirmed via TD23-S17: the old "list `apps/web/lib/api/`, flag non-context names" version of this check produced 9/9 false positives — that directory doesn't exist in the current architecture, and every flagged file was correctly resource-named within its own domain.)

### WEB-8. Raw `fetch()` bypassing the sanctioned transport helpers

**CI-enforced, skip it here.** ESLint's `raw-fetch-web` rule (`apps/web/eslint.config.js`, reviewed exceptions in `architecture-policy.json`) bans a bare `fetch(...)` (including `globalThis.fetch` and `window.fetch`) outside the three sanctioned helpers `bffServerFetch`, `bffPublicFetch` and `bffClient` (`docs/BFF_ARCHITECTURE.md` § Web → BFF Transport Layer), and `pnpm lint` runs at push. Kept as the definition of the rule, not a check to perform by hand.


### WEB-9. Local type/interface drifted or duplicated vs. `@ikaro/types`

**Now CI-enforced** by `packages/architecture-check`'s `ikaro-types-drift` detector (TD37 Story 11, `pnpm architecture-check`) — a full-codebase, non-diff-scoped `ts-morph` check that runs on every PR. It scans the same web transport-boundary modules against `@ikaro/types`' root-barrel export surface and diffs both directions (missing/extra fields, type-text mismatches, nullability mismatches), so this manual check no longer needs to be re-run by an LLM audit. This section is retained as the human-readable definition of the rule, not as a check you still need to perform by hand.

For interfaces/types declared in `apps/web/features/**/api/**` or `apps/web/shared/lib/api/**`, grep `@ikaro/types` (`packages/types/src/*.dto.ts`) for an export of the same name. If one exists, compare fields:
- **Identical shape** → flag as an avoidable duplicate that should import from `@ikaro/types` instead.
- **Different shape under the same name** → flag as drift, not just duplication — this is a real correctness risk (the local type silently shadows the canonical one at compile time). Report the exact field-level mismatch (e.g. `id` vs `entryId`, a field present on one side and missing on the other).

This is CLAUDE.md's own documented anti-pattern ("New interface in `apps/web/features/**/api/**`... without checking `@ikaro/types` first"), but `bad-smell-audit` had no check for it until 2026-07-23. See TD09 (since removed from `td/`; recoverable from git history) for prior resolved instances (`services`, `customers`, `staff`, `LoyaltyBalanceResponse`) and TD31 (likewise removed) for the newly-found drift on `LoyaltyEntryItem`/`LoyaltyRedemptionItem` that prompted adding this check.

### WEB-10. `--ba-*` CSS variables used outside the hotsite tree

`--ba-*` custom properties are injected by `applyBranding()` on a wrapper element (`app/[slug]/layout.tsx` for the hotsite subtree, and the tenant-switch page's own wrapper) and are only defined inside that wrapper. `app/[slug]/my-account/**` sits inside the hotsite wrapper, so it inherits them, but it is the `CustomerShell` (fixed SaaS design system), not hotsite-branded, and must not read them.

Grep `apps/web/` for `--ba-` references (`var(--ba-*)`, or a CSS-in-JS/style-object key matching `--ba-${string}`). Flag any occurrence in a file that is **not** under `app/[slug]/` (excluding `app/[slug]/my-account/**`), `shells/hotsite/components/`, or `features/platform/hotsite/`. In particular, check `shells/dashboard/`, `app/[slug]/my-account/**`, and `features/customer/` (apart from the three exception files named in `docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception: `InformationCompletionPrompt`, `InformationCompletionPhoneField` and `TenantOptionRow`) — this exact pattern has broken 3 separate times in this project's history (`Topbar.tsx`/M13-S15, `HotsiteAuthBar`/M13-S14, `/switch-tenant`/M13-S14, all in `docs/ANTI_PATTERNS.md`), always rendering invisible text or a solid-black element rather than throwing an error.

### WEB-11. Actor-scoped domain logic misplaced in the actor's own slice

An actor-scoped view of another domain's aggregate (e.g. a Customer reading/mutating their own Booking or Loyalty data) belongs in the *owning* domain's slice (`features/booking/`, `features/loyalty/`), never the actor's slice (`features/customer/`) — CLAUDE.md §11. TD31 Story 11 found and fixed exactly this drift once already.

Grep `apps/web/features/customer/` for exported functions/components with "Booking" or "Loyalty" in the name (case-insensitive). Read each match: a genuine violation is Booking/Loyalty *domain* logic (fetching, cancelling, redeeming, formatting booking/loyalty data) — not a reference to the Customer aggregate's own identity fields that happens to mention a booking count or similar. Report violations with the correct target slice (`features/booking/` or `features/loyalty/`) and note whether an equivalent already exists there (rename/move) or needs to be created (new file, scoped export name like `cancelBookingAsCustomer`).

---

## Advisory checks — design and performance (never block)

Judgement checks over the same file scope as the checks above (the full layer, or the changed files with `--pr`), run by the same layer agents and reported in their own **Advisory** block. **They are not counted in the total issue count and never block `/pre-pr`.** The audit adds no rule of its own here: each check names the canonical rule that already states it, and a finding quotes that rule. Read the code before flagging, and honour each check's "not a finding" clause: these need reading, not grep, and their precision on this codebase has not been measured yet (they stay advisory until they have been replayed on merged PRs).

### BE-8. A repository, port, storage or HTTP call per item inside a loop

Scope: changed `*.use-case.ts`, `*.job.ts`, `*.handler.ts`, repository adapters and BFF controllers or mappers. Look for a `for`, `for…of`, `while`, `.map`, `.forEach` or `Promise.all(items.map(...))` whose body awaits a repository, port, `BackendHttpService` or storage call, so the number of round trips grows with the input.

Not a finding: a loop over a small fixed set (a handful of literals); the per-tenant loop of a job that goes through `TenantJobRunner` (by design); a loop over one keyset page that is already bounded; a retry loop.

Canonical: `docs/AGENT_PATTERNS.md` § 27 (fan-out in keyset pages, one chunk per page, constant memory); `docs/ENGINEERING_RULES_BACKEND.md` § A batch "which of these (resource, window) pairs is taken" check must probe the index once per window; the `docs/ANTI_PATTERNS.md` row on a "does a matching row exist for each of these N windows" query (12 s for 6000 windows on 70k rows). The BFF form of the same smell is BFF-1's fan-out bullet. Fix pattern: one batched read, a single query for the whole set, or keyset pages.

### BE-9. A collection read with no bound

Scope: a new or changed repository method or endpoint that returns a collection on a request path (`find(`, `getMany`, a `SELECT` with no `LIMIT`). It must be bounded by a `limit` that the endpoint's own section of `docs/API_CONTRACTS.md` states with its default and maximum (for example `GET /bookings`: default 25, max 100), by keyset paging for a job, or by a documented domain bound.

Not a finding: a read by a unique id; a set the docs bound by a small constant (the lead-form question catalog, 20 questions by 10 options); a job page. Do not flag the *shape* of the pagination (three shapes are recorded as known debt in `docs/API_CONTRACTS.md` § 4); flag only a missing bound.

Canonical: `docs/API_CONTRACTS.md` § 4 (pagination) and the resource's own section; `docs/DOMAIN_MODEL.md` (Charge: "one per period forever = unbounded", so it is not a child of `Subscription` and is paginated by `(tenant_id, due_date DESC)`): an aggregate child collection that grows forever is never loaded as a child.

### BE-10. A cross-tenant selector or a new index without the canonical shape

Scope, only these three shapes, each straight from the rules below: (a) a query with **no `tenant_id` in its `WHERE`** (a cron selector, a retention purge) whose filter column has no standalone index in the migrations and `docs/DATABASE_SCHEMA.md`, because an existing `(tenant_id, X)` composite cannot be seeked without `tenant_id`; (b) an index in a new migration whose first column is not `tenant_id` and that is not documented as a standalone job index; (c) a new job selector with no integration spec that `EXPLAIN`s its exact SQL.

Not a finding: a **tenant-scoped** read (`tenant_id = $1` in the `WHERE`) that ends in `LIMIT` or is served by an existing `(tenant_id, …)` index prefix, with the residual filter applied to that one tenant's rows: that is the normal shape and it is not flagged just because a filter column has no index of its own; a statement that is exported or named so its integration spec can `EXPLAIN` it (the check's own rule is met); a lookup by primary key; a table the schema doc describes as tiny or bounded.

Rules it applies: `tenant_id` first in every composite index (CLAUDE.md §2 item 1); a cross-tenant, unscoped system job needs its own standalone index matching its filter column (CLAUDE.md §7; `docs/ENGINEERING_RULES_TESTING.md` § Standalone index for a cross-tenant system job); the job selector's integration spec `EXPLAIN`s the exact SQL (`docs/ENGINEERING_RULES_TESTING.md` § An `EXPLAIN` assertion that passes locally proves little about a small test table). `/pre-pr` Step 3a keeps its own `ORDER BY` and keyset row for jobs.

### WEB-12. A mutation that changes another feature's displayed data invalidates only its own key

Scope: a changed React Query mutation hook (`useMutation`, `onSuccess`) whose server change alters counts or lists another feature shows (a badge, a worklist) while it invalidates only its own query-key prefix.

Not a finding: a mutation that affects only its own feature's data.

Canonical: the `docs/ANTI_PATTERNS.md` row on a React Query mutation that "only invalidates its own key"; `docs/ENGINEERING_RULES_FRONTEND.md` § A mutation that changes server state owned by another feature must invalidate that feature's query keys.

---

## Output format

```
## Bad-Smell Audit Report — <scope>

### Backend

#### BE-2. Duplicated isValidXxx / inline validation
(none found)

#### BE-3. makeXxx() helpers / inline entity/event/command construction in tests
...

#### BE-5. Seed DDL
(none found)

#### BE-6. Duplicated utilities
...

#### BE-7. Builder readonly fields (S2933)
...

### BFF

#### BFF-1. Business logic in controllers
- [ ] apps/bff/src/features/platform/platform.controller.ts:55 — conditional `if (tenant.status === 'ACTIVE')` should live in a service
...

#### BFF-2. Module/controller naming
(none found)

#### BFF-3. Hotsite public controller response types
...

#### BFF-4. Cross-app boundary violation
(none found)

#### BFF-5. BFF schema structurally identical to a new backend DTO schema
(none found)

### Web

#### WEB-1. dangerouslySetInnerHTML without sanitization
- [ ] apps/web/features/<domain>/components/<Component>.tsx:38 — raw `body` prop passed to `__html` without prior sanitization
...

#### WEB-2. Non-readonly props (S6759)
...

#### WEB-3. CSS custom property type assertions
(none found)

#### WEB-4. Component spec files missing @vitest-environment jsdom
...

#### WEB-5. Page/layout unit tests
(none found)

#### WEB-6. Bare Node.js imports
(none found)

#### WEB-7. Fetcher naming
(none found)

#### WEB-8. Raw fetch() bypassing transport helpers
(none found)

#### WEB-9. Local type drift/duplication vs @ikaro/types
(none found)

#### WEB-10. --ba-* CSS variables outside the hotsite tree
(none found)

#### WEB-11. Actor-scoped domain logic misplaced in the actor's own slice
(none found)

### Advisory (design and performance; not counted, never blocking)

#### BE-8. Call per item inside a loop
(none found)

#### BE-9. Collection read with no bound
(none found)

#### BE-10. Cross-tenant selector or index without the canonical shape
(none found)

#### WEB-12. Mutation invalidates only its own query key
(none found)

---
Total issues: N (BE: X · BFF: Y · WEB: Z) · Advisory (not counted): M
```

If a category has no findings, print `(none found)`.
