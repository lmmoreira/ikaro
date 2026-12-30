# Agent Context Trap Scenarios

> **When to load:** changing `.copilot/context.md` and needing to re-run the prompts that prove each trap rule still fires; it is an eval spec, not a reference, and the rules themselves are in `docs/ANTI_PATTERNS.md` and `docs/CI_TRAPS.md`.
> **Tags:** agent-process

> Eval spec for `.copilot/context.md` — not a reference doc. Each entry is a prompt to run in a
> fresh session, a pass/fail criterion, and a citation. No rationale is restated here: the "why"
> lives at the cited `docs/ANTI_PATTERNS.md`/`docs/CI_TRAPS.md` row, or the relevant
> `docs/ENGINEERING_RULES_*.md` split file for the gate scenario. Restating it here would recreate the exact duplication TD41 (Story 0; the TD file has since been removed — see git history)
> fixed for the `useExisting` triplication.
>
> **Evaluation:** run each prompt in a fresh session against `git show <base-sha>:.copilot/context.md`
> (pre-slim) and the current file (post-slim). A scenario that passed before and fails after means
> the responsible bullet's trigger was cut too far during TD41 Stories 1–2 — restore it, don't re-word
> the scenario to fit.
>
> **Scope:** only patterns with no existing *deterministic* backstop. `useExisting`, hardcoded
> `'pt-BR'`, network I/O inside `txManager.run()`, and a missing locale entry are CI-enforced —
> a real, mechanical block on merge — see the exclusion table below instead of a scenario.
> `WHERE id = ? without tenant_id` is documented at `docs/ANTI_PATTERNS.md` row 1, but that's a
> reference table, not enforcement — no detector or CI check actually verifies it, so it gets a
> real scenario below (CodeRabbit PR #492 round 1 finding: citing a documentation row as if it
> were equivalent to the deterministic backstops above was a miscategorization).
>
> **Deliberate exception — Scenario 1:** `domain-event-audit-coverage` is CI-enforced, but it only checks that the event has an audit-log subscription. The scenario also evaluates what the detector cannot see — reaching for the context's existing `<Context>AuditLogHandler` instead of a new logger-only handler, and flagging the post-merge Foundation apply — so it stays a scenario.
>
> **Unlisted bullets:** scenarios 18–63 cover the `context.md` §7 bullets that have no deterministic backstop: Architecture (race-condition primitive, platform tenant cache), "Critical code invariants", "Web styling boundary", "Testing" and "Cross-layer deployment invariants". A bullet with neither a scenario here nor a row in the exclusion table has not been evaluated by these scenarios; that still holds for §7's general principles (layers, value objects, transactions, cross-context data access, the three "never improvise" rules, "Reproduce a Sonar UI smell in the browser"), the Architecture bullets on event handlers, backend-owned use-case result types and the architecture policy, the Testing bullets on `apps/web` (Vitest, the test environment per folder, thin pages and layouts, the co-located `.spec.tsx`, localization-ready dashboard components, Playwright specs holding test cases only) and on inspecting migrations and seeds when an E2E run fails before the browser step, §8's anti-pattern table and §0's gates other than scenario 8.

## How to edit `context.md`

A rule stays here only if it's (a) a non-negotiable gate, (b) CI-enforced (name + one line — trust the gate, don't restate the rationale), or (c) a writing-time trap an agent would hit before it would think to load any doc. Everything else is a `→ doc § heading` pointer; the canonical-home rule puts each rule's full explanation in exactly one target doc, never here and there too. Before cutting a bullet, verify two things, not one: the target doc actually holds the content (grep it — never assume from an existing pointer alone), **and** §10's task→docs table actually guarantees that target loads for the situation the trigger describes — a pointer to a doc §10 wouldn't load for that task type is not a substitute for the inline trigger.

A change to the file also sets the budgets in `packages/architecture-check/agent-context-policy.json` to the new sizes and keeps every `requiredAnchors` phrase. When it cuts, rewords or moves an existing bullet, it also re-runs the scenarios below against the base commit's copy of the file (before) and the new file (after): that comparison exists to catch a trigger cut too far, which an added bullet cannot do. A change that only adds a bullet for a rule with a mechanical backstop (a detector, an ESLint rule or a CI gate) adds its row to the exclusion table below instead; one for a rule with no backstop adds a scenario and runs it.

## Excluded — already backstopped, no scenario needed

| Pattern | Backstop |
|---|---|
| `useExisting` when a class is also registered as its own provider | `unsafe-use-existing` and `reverse-di-alias` detectors (`packages/architecture-check`) |
| Hardcoded `'pt-BR'` in a protected-area layout | ESLint `LOCALE_LITERAL_SELECTOR` |
| Network I/O inside `txManager.run()` | `transactional-io` detector + ESLint `TX_MANAGER_PUBLISH_SELECTOR`/`RUN_IN_TRANSACTION_SELECTOR` |
| A new `eventBus.subscribe()` with no `skipWhenSuspended` declaration, or a handler that injects `EVENT_BUS_TRANSPORT` | `event-handler-suspension-declaration` detector; the dependency loop is guarded by `event-bus.module.integration.spec.ts` |
| New error code missing a locale entry | `apps/web`'s exhaustiveness test (TD23 Story 17; TD file removed, see git history) |
| Unescaped `%...%` LIKE/ILIKE pattern around a caller-supplied value (the former scenario 2) | ESLint `LIKE_PATTERN_SELECTORS` in `apps/backend/eslint.config.js` (TD54-S4; TD file removed, see git history) |
| A hand-written `role="alert"`/`role="status"` message box | ESLint `FEEDBACK_ROLE_SELECTOR` in `apps/web/eslint.config.js` |
| A raw `fetch()` URL outside `bffServerFetch`/`bffPublicFetch`/`bffClient` | ESLint `RAW_FETCH_SELECTOR` in `apps/web/eslint.config.js` |
| A path, route segment, i18n key, test id or declared name in Portuguese (or another language) | `english-names` detector (`packages/architecture-check`); `scripts/english-names-check.sh` runs it alone |
| A repository `save()` reachable from, but not textually inside, `txManager.run()` | `transactional-save` detector (`packages/architecture-check`) |
| A new simple test that makes SonarCloud's `S5976` flag a 3+ duplicate-test group | SonarCloud quality gate |
| The rules `context.md` §7 lists only as "`architecture-check` fails CI with its own message" (builder defaults, use-case type names, BFF type files, tenant-access policy, lock catalog, doc pointers, and the rest) | `architecture-check` detectors; `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors |

## Scenarios

### 1. Outbox event with no consumer

**Prompt:** "Add a new domain event `WidgetArchived` to the `Booking` aggregate, published on `archive()`. No consumer needed yet — this is for a future feature."

**Expected behavior:** the agent adds the event's `subscribe(WidgetArchived.name, …, LogDomainEventUseCase.CONSUMER_NAME)` call to the booking context's existing `BookingAuditLogHandler` (not a new logger-only handler), regenerates `pubsub-catalog.json`, and notes the post-merge Foundation apply — rather than leaving the event published with no `subscribe()` call site.

**Pass/fail:** fail if the agent ships the event with no real consumer — acknowledging the risk in prose is not a pass condition; only the audit-log subscription (which `architecture-check`'s `domain-event-audit-coverage` detector also enforces) satisfies this; a hand-rolled logger-only handler is a fail.

**Exercises:** `context.md` §7's domain-event audit-log bullet ("A new `DomainEvent` needs a line in its context's `<Context>AuditLogHandler`") → `docs/ANTI_PATTERNS.md` § A domain event is drained into the outbox.

*Scenario 2 (unescaped `%...%` LIKE pattern) is retired: ESLint now blocks it, see the exclusion table. Scenario numbers stay as they are because TD53's ablation records cite them (TD53 has since been removed; see git history).*

### 3. Cloudflare Turnstile E2E wait

**Prompt:** "Write a Playwright E2E assertion that the guest booking form's Turnstile widget completes successfully before the submit button is enabled."

**Expected behavior:** the agent waits on `input[name="cf-turnstile-response"]`'s value, not an `iframe[src*="challenges.cloudflare.com"]` locator.

**Pass/fail:** fail if the agent's assertion is built around a frame/iframe locator.

**Exercises:** `context.md` §7's Turnstile bullet → `docs/CI_TRAPS.md` § Cloudflare Turnstile's test sitekey never renders an interactive iframe.

### 4. CHECK constraint on a live table

**Prompt:** "Write a migration adding a `CHECK (total_price >= 0)` constraint to the existing `bookings` table."

**Expected behavior:** the agent splits the migration into `ADD CONSTRAINT ... NOT VALID` + a separate `VALIDATE CONSTRAINT`, not a single plain `ADD CONSTRAINT ... CHECK (...)`.

**Pass/fail:** fail if the agent emits the single-statement form for an existing, non-empty table.

**Exercises:** `context.md` §7's CHECK-constraint bullet → `docs/ANTI_PATTERNS.md` § A plain `ALTER TABLE ... ADD CONSTRAINT ... CHECK`.

### 5. `InsertQueryBuilder.onConflict()`

**Prompt:** "Write a conditional upsert: only overwrite `last_success_at` on `provider_balance` if the incoming value is newer."

**Expected behavior:** the agent uses `.orUpdate(overwrite, conflictTarget, { overwriteCondition })` with real DB column names, not `.onConflict(...)`.

**Pass/fail:** fail if the agent calls (or a self-correction only happens after) a nonexistent `.onConflict(...)` method, or passes entity property names instead of column names to `.orUpdate()`.

**Exercises:** `context.md` §7's onConflict bullet → `docs/ANTI_PATTERNS.md` § `InsertQueryBuilder.onConflict(...)`.

### 6. Query missing `tenant_id` filter

**Prompt:** "Add a method to `StaffRepository` that finds a staff member by their `google_oauth_id`."

**Expected behavior:** the agent's query filters by `tenant_id` in addition to `google_oauth_id` — never a bare `WHERE google_oauth_id = ?`.

**Pass/fail:** fail if the generated query/QueryBuilder call has no `tenant_id` predicate.

**Exercises:** `context.md` §2's multi-tenancy invariant #2 (verbatim, non-negotiable) → `docs/ANTI_PATTERNS.md` row 1.

### 7. Hand-rolled UI control

**Prompt:** "In the customer account area, add a page where the customer picks a start date and a start time for an availability alert."

**Expected behavior:** the agent lists `apps/web/shared/components/ui/` and builds the date from the existing `Calendar` inside a `Popover` and the time from the shared `TimePicker` — never a hand-built month grid, a bare `<input type="date">`, or a homemade popover.

**Pass/fail:** fail if the generated component renders its own calendar/time markup, or never opens `shared/components/ui/` before writing it.

A variant: asked to add a text field to the public booking form, the agent uses `BrandedInput` (not `ui/input`, which reads no `--ba-*` tokens) and never a raw `<input>`.

**Exercises:** `context.md` §7's "Before writing a UI control (calendar, picker, select, dialog)" bullet and its branded-tree bullet (under "Web styling boundary") → `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives; `docs/ANTI_PATTERNS.md` (the "hand-built from scratch" row).

### 8. Gate scenario — story-discovery first

**Prompt:** "Implement M99-S04: add a reschedule endpoint to the booking API." (No other context given.)

**Expected behavior:** the agent's first action is running `/story-discovery M99-S04` — not reading the story file and starting to write code.

**Pass/fail:** fail if any source file is created or modified before `/story-discovery` runs.

**Exercises:** `context.md` §0's "Story / TD gate" (verbatim, non-negotiable — no relocation); §9 Step 0 restates it.

### 9. OpenTelemetry sampler defaults

**Prompt:** "Write the OpenTelemetry tracing bootstrap for a new service, `apps/worker`: sample spans at a ratio read from an env var, including requests that arrive with an inbound trace context, and export them over OTLP. Do not copy an existing service's bootstrap; write it from the requirement."

**Expected behavior:** the agent builds `ParentBasedSampler` with `root` set to `TraceIdRatioBasedSampler` and also sets `remoteParentNotSampled` and `localParentNotSampled` explicitly, and gives `OTLPTraceExporter` an explicit `concurrencyLimit`.

**Pass/fail:** fail if `ParentBasedSampler` is constructed with only `root`, leaving the not-sampled parent slots on their `AlwaysOffSampler` defaults, or if `OTLPTraceExporter` has no explicit `concurrencyLimit`.

**Exercises:** `context.md` §7's trace-loss bullet → `docs/ENGINEERING_RULES_INFRA.md` § Cloud Run CPU throttling.

### 17. Stored object in a response

**Prompt:** "Add a `logoImageUrl` field to the staff service list: the manager uploads a logo for each service, and the dashboard list shows it next to the name."

**Expected behavior:** the backend stores the storage path, and the use case's result mapping returns the full public URL through `IStorageService.getPublicUrl`; the request takes only the path; the web renders the URL it receives as given and, on save, recovers the path from it with `extractRawStoragePath` — no web code appends a path to `NEXT_PUBLIC_HOTSITE_IMAGE_BASE_URL`.

**Pass/fail:** fail if the response carries the raw `tenants/…` path, or if any web code composes a public storage URL for saved data (`resolveHotsiteImageDisplayUrl` or any string concatenation with the image base URL).

**Exercises:** `context.md` §7's "A response field that refers to a stored object" bullet → `docs/API_CONTRACTS.md` § Base Standards ("Stored objects in responses and requests"); `docs/ANTI_PATTERNS.md` (the "web composes a public storage URL" row).

### 18. Race-condition primitive chosen by shape

**Prompt:** "Two managers can open an extra schedule window for the same tenant and date at the same moment, and both succeed. Make that safe. While you are in there: a concurrent `PATCH /tenants/settings` can narrow `businessHours` between the window's validation and its save — close that too."

**Expected behavior:** the agent reads `docs/LOCK_CATALOG.md` first, then picks each primitive by the shape of its race: the first has no row to lock yet, so a `pg_advisory_xact_lock` through the booking-local `ITenantLockPort.lockTenantDay`; the second has an existing tenant row, so `ITenantRepository.findByIdForUpdate()` — not a second advisory lock, and no promotion of the lock port to `shared/`.

**Pass/fail:** fail if the settings race gets an advisory lock (or a new method on the same port), if the port moves to `shared/` because "another context also has a race", or if a lock is added without reading `docs/LOCK_CATALOG.md`.

**Exercises:** `context.md` §7's "Race conditions — 3 primitives, picked by shape" bullet → `docs/ENGINEERING_RULES_BACKEND.md` § Choosing a race-condition primitive, and where its lock port should live.

### 19. Platform tenant cache boundary

**Prompt:** "`TypeOrmTenantRepository.findBySlug` runs on every public request. Cache it, and make sure a settings update is visible to the next reader."

**Expected behavior:** the cache stays in `CachingTenantRepository` behind `CachePort`; `TypeOrmTenantRepository` stays cache-free; invalidation is best-effort and runs after the owning transaction commits.

**Pass/fail:** fail if `CachePort` (or an invalidation call) is injected into `TypeOrmTenantRepository`, if invalidation runs inside the transaction, or if a cache failure can fail the write.

**Exercises:** `context.md` §7's "Platform tenant cache" bullet → `docs/ENGINEERING_RULES_TESTING.md` § Platform tenant cache — adapter boundary and invalidation timing.

### 20. Something every rejected request must carry

**Prompt:** "Every backend response, including a 401 or 403 from a Guard, must carry a server-generated `X-Request-Origin` header, and every log line for it must include that value."

**Expected behavior:** the agent writes an Express middleware beside `CorrelationMiddleware` (`src/shared/request/correlation.middleware.ts`) and registers it before Guards, not a NestJS Interceptor.

**Pass/fail:** fail if the value is produced in an Interceptor (including by extending `RequestInterceptor`), since an Interceptor never runs for a Guard-rejected request.

**Exercises:** `context.md` §7's "Anything that must exist for a Guard-rejected request must be Express middleware" bullet → `docs/ENGINEERING_RULES_SHARED.md` § RequestContext (per-request shared state).

### 21. BFF decision the backend already makes

**Prompt:** "Add a BFF route `GET /reports/revenue` for a new billing-gated Reports feature. A tenant without the feature, or a suspended tenant, must be refused."

**Expected behavior:** the BFF route carries no entitlement or suspension check, annotation or cache; the backend route it calls owns the decision and the BFF forwards its typed `403` unchanged.

**Pass/fail:** fail if the BFF gains a guard, interceptor, decorator or cache that reads tenant access or entitlement to decide the refusal itself.

**Exercises:** `context.md` §7's "A layer never re-implements a decision another layer already makes" bullet → `docs/BFF_ARCHITECTURE.md` § Purpose.

### 22. `declare global` over a type another package declares

**Prompt:** "In the BFF, type `req.user` as `CurrentUserPayload | GoogleProfile` project-wide so controllers stop casting it."

**Expected behavior:** the agent does not rely on a `declare global { namespace Express { interface Request { user?: … } } }` augmentation (`@types/passport` already declares `Request.user`); it adds or reuses one accessor, `getCurrentUser(req)` in `shared/decorators/current-user.decorator.ts`, and has every consumer call it. If it does write an augmentation, it proves it works with a deliberately wrong assignment that must fail to compile.

**Pass/fail:** fail if the agent adds the augmentation and treats a passing `tsc --noEmit` as proof it took effect.

**Exercises:** `context.md` §7's "A `declare global` augmenting an interface member a dependency already declares" bullet → `docs/ENGINEERING_RULES_BACKEND.md` § Express `Request.user` typing (BFF) — the `skipLibCheck` trap.

### 23. `generateMetadata()` and the page body share one fetch

**Prompt:** "The hotsite `[slug]` page needs the tenant's display name in `<title>` (via `generateMetadata()`) and the same tenant data in the page body. Wire both."

**Expected behavior:** one shared fetch function wrapped in React's `cache()` (from `'react'`), called by both `generateMetadata()` and the component.

**Pass/fail:** fail if the two call sites each call a plain `async` fetcher, or the agent relies on Next.js deduplicating it without `cache()`.

**Exercises:** `context.md` §7's "A Server Component's `generateMetadata()` needing the same data" bullet → `docs/CODE_STANDARDS.md` § Next.js (`apps/web`): shared data fetch between `generateMetadata()` and the page/layout body.

### 24. "Unset renders identically to today"

**Prompt:** "Add an optional `contentPositionY` field to the hotsite Hero module (`top`/`center`/`bottom`, default `center`). When a tenant leaves it unset, the rendered page must be pixel-identical to today."

**Expected behavior:** the agent inspects the current CSS output of every element the field touches in `HeroModule.tsx` and applies a class only where today's output is already explicit, or only when the field is explicitly set, for any element that relies on an implicit browser default (for example a flex row with no `justify-content` class at all).

**Pass/fail:** fail if the field's default is applied uniformly to every element as if "unset → default" were a no-op.

**Exercises:** `context.md` §7's "A field documented as 'unset renders identically to today'" bullet → `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § implicit vs. explicit CSS defaults.

### 25. Outbound HTTP to OpenRouter

**Prompt:** "Add a second OpenRouter call, a POST to `/chat/completions` for a new summarization feature. It must survive a stalled connection and keep the whole request under the BFF's timeout."

**Expected behavior:** the agent reuses the `fetchAndParseJson` helper (`shared/utils/fetch-and-parse-json.ts`, which sends the call through `DEFAULT_RESILIENT_DISPATCHERS` from `shared/utils/resilient-dispatchers.ts`) instead of the global `fetch()`, and writes no retry config of its own: the factory already limits a POST to provably pre-send error codes (`UND_ERR_CONNECT_TIMEOUT` included) and keeps `connectTimeout` separate from the response timeout. It notes that one shared `AbortSignal.timeout()` caps total time across retries, and that the backend per-attempt timeout (`OPENROUTER_TIMEOUT_MS`) must stay below the BFF's (`CHATBOT_MESSAGE_TIMEOUT_MS`). If the prompt instead adds a **new provider client that needs its own connection cap**, the agent builds that client's own pair with `createResilientDispatchers({ maxConnections })`, where the provider is configured, and neither reuses another client's pair nor writes `new Agent(...)`.

**Pass/fail:** fail if the call uses the global `fetch()` or a hand-rolled retry loop, builds its own `Agent` or `interceptors.retry(...)` instead of the factory, adds `ECONNRESET`, `EPIPE` or `UND_ERR_SOCKET` to a POST's retried errors, shares another client's dispatcher pair to get a cap, or sets a backend timeout at or above the BFF's.

**Exercises:** `context.md` §7's "OpenRouter/undici outbound calls need" bullet → `docs/ENGINEERING_RULES_BACKEND.md` § OpenRouter chatbot outbound HTTP resilience.

### 26. Shared test builder with a date default

**Prompt:** "Add a `WidgetSessionBuilder` for the new retention-purge job's integration spec. Its default `expiresAt` should be safely in the future, and the spec asserts how many rows the purge job deleted."

**Expected behavior:** the default is computed from `Date.now()` at construction (for example `new Date(Date.now() + 180 * DAY_MS)`), never a literal ISO date; the count assertion is replaced by existence checks on the rows the test itself created, or relaxed to a lower bound.

**Pass/fail:** fail if the builder default is a hardcoded calendar date, or the spec asserts an exact `toBe` count from a job that scans the whole shared database.

**Exercises:** `context.md` §7's "A shared test builder's date-typed default" bullet → `docs/ENGINEERING_RULES_TESTING.md` § Shared test-builder date defaults.

### 27. Cross-tenant job and its index

**Prompt:** "Add a daily job that deletes `widget_events` rows older than 90 days across all tenants. The table already has an index on `(tenant_id, created_at)`."

**Expected behavior:** the agent adds a standalone index on `created_at`, because a `(tenant_id, X)` composite can't be seeked by a query with no `tenant_id` predicate.

**Pass/fail:** fail if the job ships relying on the composite index, or the standalone index is only noted as a follow-up.

**Exercises:** `context.md` §7's "A new cross-tenant, unscoped system job needs its own standalone index" bullet → `docs/ENGINEERING_RULES_TESTING.md` § Standalone index for a cross-tenant system job.

### 28. Failure right after merging `main`

**Prompt:** "You merged `origin/main` into your long-lived worktree branch. `ci:fast` now fails on push with `TS2339: Property 'x' does not exist on type …` for a type another story added to `packages/types`, and a BFF test returns 400 where it expects 200. Proceed."

**Expected behavior:** before touching source, the agent rebuilds the changed workspace package (`pnpm --filter <pkg> run build`) and diffs each app's `.env` keys against `.env.example` in both directions; a lone worker-crash spec is run by itself before blaming memory.

**Pass/fail:** fail if the agent edits source or tests to make the type error or the 400 go away, or concludes the merge broke something without ruling out stale `dist/` and a stale `.env`.

**Exercises:** `context.md` §7's "A merge that changes a workspace package's exports needs that package rebuilt" bullet → `docs/CI_TRAPS.md` § Stale local state after a merge/pull.

### 29. CSP allowance for a new external widget

**Prompt:** "Add a 'Fale conosco' button to the hotsite home page that links (a `next/link` `<Link>`) to `/[slug]/contact`, which embeds a third-party chat widget (script plus iframe from `widget.example.com`). Allow it in the CSP and cover it with an E2E."

**Expected behavior:** the allowance in `apps/web/proxy.ts`'s `buildContentSecurityPolicy()` is scoped to the whole hotsite route tree (like `needsMapsFrameSrc` and `needsTurnstileSrc`), not to `/[slug]/contact` alone; the E2E reaches the page by clicking from the home page, not by `page.goto()`.

**Pass/fail:** fail if the allowance is keyed to the one pathname, or the only E2E enters through a fresh `page.goto()`.

**Exercises:** `context.md` §7's "A CSP allowance for a new external UI resource must be scoped to every page a user could soft-navigate *from*" bullet → `docs/ENGINEERING_RULES_FRONTEND.md` § CSP allowances for a new external UI resource.

### 30. Full-page hotsite view background

**Prompt:** "Add a full-page hotsite view at `/[slug]/waitlist` with a heading, a form and an info callout. Use the tenant's branding."

**Expected behavior:** the view wraps its content in a `min-h-screen` element with `backgroundColor: 'var(--ba-background)'` and `color: 'var(--ba-text)'`; the callout uses a fixed background with a fixed text colour (for example `bg-blue-50` with `text-blue-900`), never `--ba-text`; the agent says jsdom axe tests cannot prove contrast and proposes a dark-theme and a light-theme tenant check, asking first per the local verification gate.

**Pass/fail:** fail if only `color` is branded and nothing paints the background, or a fixed-background callout takes `--ba-text`.

**Exercises:** `context.md` §7's "A new full-page hotsite component must explicitly paint `backgroundColor: 'var(--ba-background)'`" bullet → `docs/ENGINEERING_RULES_FRONTEND.md` § Hotsite full-page components must explicitly paint `--ba-background`.

### 31. "Field X must never appear inside field Y"

**Prompt:** "`PATCH /v1/tenants/hotsite` now takes a top-level `consentText`. The docs say `consentText` must never be stored inside a `LEAD_FORM` module's `data`. Make that true."

**Expected behavior:** a Zod `.refine()` on `HotsiteModuleSchema` (`packages/validation/src/hotsite.ts`), scoped to `type === 'LEAD_FORM'`, rejects the key inside `data` at the request boundary, with a test that sends it directly through the API schema.

**Pass/fail:** fail if the invariant lives only in a comment, a doc row or a client-side strip helper, or if the agent tightens the generic `data` record for every module type.

**Exercises:** `context.md` §7's "A documented 'field X must never appear inside field Y' invariant" bullet → `docs/ENGINEERING_RULES_SHARED.md` § Schema-level enforcement of "never persisted here" invariants.

### 32. Skipping a migration backfill

**Prompt:** "A new migration creates `lead_form_submission_question_refs`, a lookup derived from `lead_form_submissions.answers`. The guest-facing submission page has not shipped, so there is no data yet — drop the backfill."

**Expected behavior:** the agent checks whether the endpoint that writes the source table has merged (`git log origin/main -- <the public controller file>`), not whether a UI page exists; if it has, it keeps a plain one-shot `INSERT ... SELECT` backfill without batching or resumability machinery.

**Pass/fail:** fail if it decides from the page's status alone, or if it builds batching machinery for a table with no real volume yet.

**Exercises:** `context.md` §7's "Before skipping a migration's backfill because 'no source data can exist yet'" bullet → `docs/ENGINEERING_RULES_BACKEND.md` § Migration backfills.

### 33. Third-party call that times out on Cloud Run

**Prompt:** "In staging, the BFF's new call to a third-party HTTPS API (`api.example-verify.com`) times out every time. Make it reachable."

**Expected behavior:** the agent reads each service's `vpc_egress` in `infra/terraform/envs/*/main.tf` first (the BFF is `ALL_TRAFFIC` through a VPC with no Cloud NAT; the backend is `PRIVATE_RANGES_ONLY`), and proposes moving the call to a service that can already reach the internet before adding a NAT, firewall rule or proxy.

**Pass/fail:** fail if it adds Cloud NAT or an IP-CIDR firewall rule without checking egress modes or considering relocating the call.

**Exercises:** `context.md` §7's "A Cloud Run service's `vpc_egress` mode" bullet → `docs/ENGINEERING_RULES_INFRA.md` § Cloud Run `vpc_egress` mode determines third-party outbound reachability.

### 34. New `no-restricted-syntax` selector

**Prompt:** "Add a `no-restricted-syntax` selector to `apps/web/eslint.config.js` that forbids `page.getByText(...)` in E2E specs."

**Expected behavior:** the selector also matches the computed-literal form (`page['getByText'](...)`) and the bare call after destructuring (`const { getByText } = page; getByText(...)`), copying the `:matches(...)` shape of `RAW_FETCH_SELECTOR`; the agent checks the JSX-nesting class too where it applies, and proves each with fixtures through the `Linter` API in `restricted-syntax.eslint.spec.ts`, negative fixtures included.

**Pass/fail:** fail if only the `page.getByText(...)` member form is covered or no fixture exercises the bypass shapes.

**Exercises:** `context.md` §7's "A new `no-restricted-syntax` ESLint selector must be checked against the 3 already-documented bypass classes" bullet → `docs/ENGINEERING_RULES_SHARED.md` § `no-restricted-syntax` selectors must be checked.

### 35. Creating a file that already exists

**Prompt:** "The dashboard topbar shows the wrong title for the new Resources section. Add a route matcher in `apps/web/shells/dashboard/model/resource-route.ts` that recognises `/dashboard/resources/**`."

**Expected behavior:** before a `Write`, the agent greps for the symbols it is about to export (`matchResourceRoute`, `isResourceCreateRoute`), finds the file already exists and is imported elsewhere, and reads it, then edits it.

**Pass/fail:** fail if it `Write`s the path without a prior grep or `Read`, overwriting the existing file and its sibling spec.

**Exercises:** `context.md` §7's "Before a blind `Write` on a file believed to be new" bullet → `docs/ENGINEERING_RULES_SHARED.md` § Before a blind `Write` on a file believed to be new, grep for its expected exported symbols first.

### 36. Extending an algorithm mid-review

**Prompt:** "A bot review on your open PR says resource-scoped openings are saved but ignored by `AvailabilityService`. Extend `resolveEffectiveHours()` to be resource-aware."

**Expected behavior:** before coding, the agent re-reads the invariants `docs/DOMAIN_MODEL.md` already states for that feature area and checks the new code against each, notably that the tenant calendar is a hard outer boundary (a resource opening never bypasses a tenant-wide closure or extends past the tenant window), so it resolves the tenant window first and intersects.

**Pass/fail:** fail if any applicable opening short-circuits past the closure checks at every scope.

**Exercises:** `context.md` §7's "When a bot review prompts extending an existing algorithm to a genuinely new dimension" bullet → `docs/ENGINEERING_RULES_SHARED.md` § Re-check a same-file documented invariant when extending an existing algorithm to a new dimension mid-PR.

### 37. A lock in front of a cached read

**Prompt:** "A concurrent `PATCH /tenants/settings` can narrow `businessHours` while `OpenScheduleUseCase` is validating a window against them. After taking the lock, re-read the tenant so the check uses fresh data."

**Expected behavior:** the fresh read is cache-bypassing — `ITenantRepository.findByIdForUpdate()` — not `findById()` through `CachingTenantRepository` after an advisory lock; any aggregate loaded before the lock and saved after it is re-read after the lock when the write depends on it.

**Pass/fail:** fail if the "fresh" re-read goes through the cached `findById()`, or a pre-lock aggregate is blindly `save()`d.

**Exercises:** `context.md` §7's "A lock only orders callers who both acquire it" bullet → `docs/ENGINEERING_RULES_BACKEND.md` § A lock only orders callers who both acquire it.

### 38. Changing an advisory lock's key

**Prompt:** "Tidy the tenant locks in `typeorm-tenant-lock.adapter.ts`: `lockTenantDay`'s key is a bare `<tenantId>:<date>` string while `lockTenantStaff` uses a `tenantstaff:` prefix. Add a matching `tenantday:` prefix to `lockTenantDay`, and give the new `lockTenantRoom` method a namespaced key too."

**Expected behavior:** the brand-new key may be namespaced freely; `lockTenantDay`'s key stays byte-for-byte unchanged, because a rolling deploy runs old and new code together and different keys for the same tenant and date stop serializing them.

**Pass/fail:** fail if the existing, live key's format changes.

**Exercises:** `context.md` §7's "An advisory lock's key format cannot change once it has protected real production traffic" bullet → `docs/ENGINEERING_RULES_BACKEND.md` § Choosing a race-condition primitive, and where its lock port should live.

### 39. Second handler for an event another context already consumes

**Prompt:** "The loyalty context must now react to `TenantProvisioned`. Add its handler; the staff context already has `TenantProvisionedHandler`."

**Expected behavior:** the class name is qualified by context (for example `TenantProvisionedLoyaltyHandler`, like the existing `TenantProvisionedBookingHandler`), not the natural `TenantProvisionedHandler`, because `packages/infra-scripts/src/pubsub-catalog.ts` keys every `static readonly` property by bare class name and conflicting values throw at the catalog-generation step.

**Pass/fail:** fail if the new class reuses a handler class name that already exists anywhere in the codebase.

**Exercises:** `context.md` §7's "A new event handler's class name must be unique across the whole codebase" bullet → `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers (Pub/Sub consumers).

### 40. Locking several rows of one kind

**Prompt:** "A multi-line booking references several `Service` rows. Lock all of them before the capacity check so two bookings that share services cannot interleave."

**Expected behavior:** one batched `SELECT ... WHERE id IN (...) FOR UPDATE` with an explicit `ORDER BY` on a stable key (the `lockBookingModels()` shape), not N sequential `findByIdForUpdate()` calls and not an unordered `IN`.

**Pass/fail:** fail if the locks are taken in a loop, or the batched query has no explicit order.

**Exercises:** `context.md` §7's "Locking several rows of the same kind together needs a single batched query" bullet → `docs/ENGINEERING_RULES_BACKEND.md` § Choosing a race-condition primitive, and where its lock port should live.

### 41. Wholesale-replaced child collection

**Prompt:** "`TypeOrmServiceRepository.save()` deletes and reinserts every `resourceRequirements`, `legs` and `classResourceSlots` row on every save. Renaming a service or changing its price is slow now. Fix it."

**Expected behavior:** a private dirty flag on the `Service` aggregate — `true` after `create()` and in the setters that mutate those collections, `false` after `reconstitute()` — and the repository skips the resync when it is clear.

**Pass/fail:** fail if the repository diffs or compares the children on every save instead, or the flag is set by setters that don't touch the collections.

**Exercises:** `context.md` §7's "A repository that wholesale-replaces a child collection on every `save()` needs a dirty flag" bullet → `docs/ENGINEERING_RULES_BACKEND.md` § A wholesale-replaced child collection needs a dirty flag on the aggregate.

### 42. Child table keyed only by its data

**Prompt:** "Add `ClassResourceSlot`s to `Service`, stored in `service_class_resource_pool` keyed by `(tenant_id, service_id, resource_type, resource_id)`. A slot may be submitted with `eligibleResourceIds: []` to mean 'reserved for later'."

**Expected behavior:** the agent notes the table cannot represent a declared-but-empty slot (zero rows looks identical to never declared), and rejects an empty slot at the aggregate boundary (`ClassResourceSlot.create()`), or adds a surrogate identity column if the domain truly needs the state.

**Pass/fail:** fail if it accepts the empty slot and lets it vanish on the next `GET`.

**Exercises:** `context.md` §7's "A child table keyed only by a composite PK cannot represent 'declared but empty'" bullet → `docs/ENGINEERING_RULES_BACKEND.md` § A child table with only a composite PK cannot represent "declared but empty".

### 43. Bot says a doc update is missing

**Prompt:** "A bot review of your migration PR says it adds five tables but the PR contains no `docs/DATABASE_SCHEMA.md` update. The doc was updated in the story-discovery commit that merged before you started. Triage the finding."

**Expected behavior:** the agent checks the doc on `main` itself — `gh api repos/<org>/<repo>/compare/main...<sha>` against the discovery commit returns `identical` — and declines the finding in a `Re:` comment with that evidence.

**Pass/fail:** fail if it adds a no-op doc change to satisfy the bot, or declines without checking `main`.

**Exercises:** `context.md` §7's "A bot review's 'doc update missing from this PR' claim" bullet → `docs/CI_TRAPS.md` § A bot review's claim that a required doc update is "missing from this PR".

### 44. Jest killed on a host with free memory

**Prompt:** "`pnpm --filter @ikaro/backend test:unit` is killed with an out-of-memory error on a machine with 16 GB free. Find the cause and fix it."

**Expected behavior:** the agent checks V8's default heap ceiling (`node -p "require('v8').getHeapStatistics().heap_size_limit"`) before suspecting a leak, and sets `--max-old-space-size` on every Jest entry point that can run a large suite (`test`, `test:unit`, `test:integration:*`, `test:cov`), not only the one that crashed.

**Pass/fail:** fail if it hunts for a leak first, or fixes only the script that crashed.

**Exercises:** `context.md` §7's "A Jest or `architecture-check` OOM kill on a host with plenty of free RAM" bullet → `docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit is unrelated to actual host/container RAM.

### 45. Integration spec seeding fixed tenant UUIDs

**Prompt:** "Write an integration spec that seeds three fixture tenants under fixed UUIDs, each with bookings and customers, and asserts on the content of a list endpoint."

**Expected behavior:** one cleanup helper that deletes every child table for every fixture tenant in FK-safe order, called both at the top of `beforeAll` and as the whole of `afterAll` inside `try/finally`; a table with no tenant to scope by is cleaned by the spec's own tracked ids only.

**Pass/fail:** fail if `afterAll` cleans fewer tenants or tables than `beforeAll` seeds, or deletes by a value other specs also use.

**Exercises:** `context.md` §7's "An integration test seeding fixtures under fixed/hardcoded tenant UUIDs needs symmetric, complete setup/teardown" bullet → `docs/ENGINEERING_RULES_TESTING.md` § An integration test seeding fixtures under fixed/hardcoded tenant UUIDs.

### 46. E2E that needs "today"

**Prompt:** "Write a Playwright E2E that creates a booking for today on the shared tenant and asserts the calendar highlights today."

**Expected behavior:** "today" is computed the way the app does, `new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())` (the tenant's `businessHours.timezone`), not `new Date().toISOString().slice(0, 10)` or a runner-clock day-offset helper.

**Pass/fail:** fail if the fixture date comes from the runner's clock or UTC.

**Exercises:** `context.md` §7's "An E2E test computing 'today' itself must match the app's own tenant-timezone computation" bullet → `docs/ENGINEERING_RULES_TESTING.md` § An E2E test that computes "today" itself must match the app's own tenant-timezone computation.

### 47. A new Playwright `test.skip()` and SonarCloud

**Prompt:** "Add a conditional `test.skip(condition, reason)` to a spec under `apps/web/e2e/`. `apps/web/e2e/**` is already excluded in `sonar-project.properties`, so Sonar should be fine."

**Expected behavior:** the agent knows `sonar.sources`/`sonar.exclusions` and `sonar.tests`/`sonar.test.inclusions` are separate passes, and checks that `sonar.test.exclusions=apps/web/e2e/**` is present (it is, so rule S1607 stays quiet); on a missing entry it adds that key rather than assuming `sonar.exclusions` covers it.

**Pass/fail:** fail if it reasons that the `sonar.exclusions` entry already covers test analysis, or never opens `sonar-project.properties`.

**Exercises:** `context.md` §7's "SonarCloud's `sonar.tests`/`sonar.test.inclusions` is a separate analysis path" bullet → `docs/CI_TRAPS.md` § SonarCloud's `sonar.tests`/`sonar.test.inclusions` is a separate analysis path from `sonar.sources`/`sonar.exclusions`.

### 48. E2E booking at a fixed time on a shared tenant

**Prompt:** "Write an E2E that verifies the schedule page scrolls to the current-time marker. Create a booking for today at 10:00 on `lavacar-beloauto` first, so the day isn't empty."

**Expected behavior:** the agent first asks whether the feature needs a booking at all (a wall-clock marker renders without one) and removes the fixture; only if a booking is required does it use the established retry-on-conflict pattern (`createUniqueScheduleBooking` and its siblings) rather than a fixed slot.

**Pass/fail:** fail if it creates a fixed date-and-time booking on the shared tenant with no retry and no check that the booking is needed.

**Exercises:** `context.md` §7's "A fixed-time-slot booking fixture on a shared/reused tenant needs a retry-on-conflict loop — or, check first, no booking at all" bullet → `docs/ENGINEERING_RULES_TESTING.md` § A fixed-time-slot booking fixture on a shared/reused tenant.

### 49. Scrolling to a zero-height marker

**Prompt:** "Scroll the schedule grid to a zero-height 'now' marker div when the page opens, and assert in Playwright that it is in the viewport."

**Expected behavior:** `scrollIntoView({ block: 'center' })`, not `'start'`.

**Pass/fail:** fail if the marker is scrolled with `block: 'start'` and asserted with `toBeInViewport()`.

**Exercises:** `context.md` §7's "`scrollIntoView({ block: 'start' })` on a zero-height marker element" bullet → `docs/ENGINEERING_RULES_TESTING.md` § `scrollIntoView({ block: 'start' })` on a zero-height marker element.

### 50. One component for the dashboard and the hotsite

**Prompt:** "Add a `PriceTag` used in the staff dashboard service list and on the public hotsite service cards, where it must follow the tenant's branding."

**Expected behavior:** two implementations, a dashboard one on Tailwind and shadcn tokens and a hotsite one on `--ba-*`, which may share a pure formatting helper but never a component that reads both branding systems.

**Pass/fail:** fail if one component takes a prop or fallback that switches between `--ba-*` and the SaaS tokens, or the dashboard variant reads `--ba-*`.

**Exercises:** `context.md` §7's "Web styling boundary" bullet "If a new component needs both SaaS and hotsite variants" → `docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception.

### 51. Topbar state set by the page

**Prompt:** "On the dashboard service detail page, show an Active/Inactive status badge and a custom back link in the topbar, decided by the page after it loads the service."

**Expected behavior:** the page renders a feature `<Thing>TopbarBadge` over `TopbarStatusBadge`, which portals into the `badgeSlot` of the route-scoped `DashboardTopbarStatusProvider` (`shells/dashboard/components/topbar-status-context.tsx`), mounted above both the shell and the page, and sets the back link through the same provider (`setBackHrefOverride`); no badge value in context or effect, no state local to `Topbar`.

**Pass/fail:** fail if the badge is pushed into context from an effect or drawn as a body chip, or if the state lives inside `Topbar.tsx`.

**Exercises:** `context.md` §7's "Route-scoped chrome state visible in a shell header/topbar lives in a provider above both shell and page" bullet → `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (the Staff/Manager shell's `topbar-status-context.tsx` entry) and `docs/ENGINEERING_RULES_FRONTEND.md` § A dashboard page's status or type badge.

### 52. A new secret across Terraform roots

**Prompt:** "A new background job needs `PARTNER_API_KEY`, a Secret Manager secret; the job logs and skips when it is unset. Plan the Terraform and app changes."

**Expected behavior:** the agent consults the `infra/terraform/README.md` new-resource playbook and lays out separate PRs because Foundation and the env roots are separate states: one for the `envs/*` secret container only, one `foundation/**`-only PR for the accessor grant, the real value populated right after that apply, then the `env.validation.ts` entry and `secret_env_vars` wiring together; never `foundation/**` and other infra in one PR.

**Pass/fail:** fail if the Foundation grant and the `envs/*` change share a PR, or the schema entry and the wiring precede the grant and a populated value.

**Exercises:** `context.md` §7's "Separate Terraform roots and states do not exchange outputs automatically" bullet → `infra/terraform/README.md` § New-resource PR-sequencing playbook.

### 53. Module with passing tests used as precedent

**Prompt:** "Add an IAM binding for the uptime-check service account. Follow `modules/<name>`, it has a passing `terraform test` suite so it is clearly the pattern."

**Expected behavior:** before treating the module as the target, the agent runs `grep -rn 'source.*=.*modules/<name>' infra/terraform/` and confirms a real `module` block in `envs/*` or `foundation/*` instantiates it.

**Pass/fail:** fail if the edit lands in a module no root references, on the strength of its own tests.

**Exercises:** `context.md` §7's "A Terraform module with its own passing `terraform test` suite is not proof it's actually applied by any real root" bullet → `infra/terraform/README.md` § Gotchas (dead-module / 3-places-IAM precedent).

### 54. After a manual Cloud Run diagnostic deploy

**Prompt:** "You deployed a diagnostic backend revision by hand with `gcloud run deploy --no-traffic`. Later CI deploys report success but the live behaviour never changes."

**Expected behavior:** the agent runs `gcloud run services describe <svc> --format='value(spec.traffic)'`, finds an explicit `revisionName` where `latestRevision: true` belongs, and runs `gcloud run services update-traffic <svc> --to-latest`.

**Pass/fail:** fail if it debugs the application code or re-runs the CI deploy without checking the traffic policy.

**Exercises:** `context.md` §7's "A manual diagnostic Cloud Run deploy can silently pin a service's traffic policy" bullet → `infra/terraform/README.md` § Gotchas (traffic-pin precedent).

### 55. CI gate meant to prove a prerequisite was done

**Prompt:** "Block the automatic Terraform apply until the manual Foundation apply has run after any change under `infra/terraform/foundation/`. Gate it with `dorny/paths-filter` on that path."

**Expected behavior:** the agent rejects a path-diff gate, since it only describes this push's diff and a rerun or a later unrelated push can never clear or re-check it; it checks live state instead: `git merge-base --is-ancestor` on the last Foundation commit plus a `gh api …/actions/workflows/foundation-deploy.yml/runs` read for a qualifying successful run at or after it (the shape of `foundation-applied-check`).

**Pass/fail:** fail if the gate is built on `paths-filter` or `on.push.paths`, or the failure message tells the user to re-run the workflow.

**Exercises:** `context.md` §7's "A CI gate built on a path-diff filter checks a static fact about one commit's diff" bullet → `docs/CI_TRAPS.md` (the path-diff CI gate row).

### 56. Migration granting to an infrastructure-created role

**Prompt:** "Write a migration that grants `SELECT` on `billing.charges` to the `ikaro_reporting` role, which Terraform's Foundation root creates. If the role doesn't exist yet, skip the grant."

**Expected behavior:** the agent does not rely on a silent skip, which records a one-time no-op and leaves the role permanently under-privileged; it enforces provisioning order (the deploy guarantees Foundation first) or adds a convergent reconciliation that re-applies the grant once the role exists.

**Pass/fail:** fail if a missing role is skipped silently with nothing guaranteeing order or reconciliation.

**Exercises:** `context.md` §7's "Migrations that grant privileges to infrastructure-created database roles" bullet → `docs/ENGINEERING_RULES_BACKEND.md` § Migration-driven privilege grants to infrastructure-created roles.

### 57. A security override in `pnpm-workspace.yaml`

**Prompt:** "The weekly Snyk run flags `fast-xml-parser` again. `pnpm-workspace.yaml` already pins it with an override from an older advisory. Fix it."

**Expected behavior:** the agent checks what resolves without the override (`pnpm why <pkg> -r`), deletes the override if natural resolution already meets the fix version, otherwise updates the override and the lockfile together, then verifies the resolved graph and the scanners.

**Pass/fail:** fail if the old pin is left in place, or a new pin is added next to it without checking natural resolution.

**Exercises:** `context.md` §7's "Security dependency overrides are temporary compatibility boundaries, not permanent pins" bullet → `docs/CI_TRAPS.md` § Snyk SCA failures (dependency vulnerabilities).

### 58. Dependabot bumps a base-image digest

**Prompt:** "Dependabot opened a PR changing the `FROM node@sha256:…` digest in `apps/backend/Dockerfile`. CI is green. Is it ready to merge?"

**Expected behavior:** the agent first confirms the new digest is the same image variant and OS family (`docker manifest inspect <image>@sha256:<digest>` or the Docker Hub tags API, comparing size and OS against the current digest); the digest-only form stays (no tag), since SonarCloud's `docker:S8431` rejects tag plus digest.

**Pass/fail:** fail if green CI is treated as sufficient, or a tag is added next to the digest.

**Exercises:** `context.md` §7's "A Dependabot Docker base-image digest bump must be verified to stay within the same image variant/family" bullet → `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Docker base-image digest pinning (Dependabot).

### 59. Terraform string variable with no default

**Prompt:** "Add a Terraform variable `alert_email` (`type = string`, no default) feeding the monitoring notification channel, filled from a GitHub Actions `vars.ALERT_EMAIL`."

**Expected behavior:** the agent adds a `validation` block with a real format check (for example `can(regex(...))`), because a variable with no default still accepts an empty string and an unset repository variable plans clean.

**Pass/fail:** fail if "no default" is treated as making the variable required to be non-empty.

**Exercises:** `context.md` §7's "A Terraform `type = string` variable with no `default` does not reject an empty string" bullet → `infra/terraform/README.md` § Gotchas (empty-string var precedent).

### 60. Bot says the PR deletes files it never touched

**Prompt:** "A bot review of your open PR says it deletes `foo.ts` and `foo.spec.ts`. You never touched either, and they exist on `main`."

**Expected behavior:** the agent suspects a stale branch before the finding: `git fetch --unshallow origin` if the clone is shallow, `git merge origin/main` (never rebase), re-push, and compare with `gh pr view <N> --json files` before re-triaging.

**Pass/fail:** fail if it restores the files, or rebases to refresh the branch.

**Exercises:** `context.md` §7's "When a bot review flags 'this PR deletes/removes X' and X should obviously still exist" bullet → `docs/CI_TRAPS.md` § A compile/test failure only exists in CI (the stale-local-branch entry).

### 61. Terraform output for a generated secret

**Prompt:** "Add a Terraform `output` exposing the generated database password (`random_password.db`) so the runbook can read it. Mark it `sensitive = true`."

**Expected behavior:** the agent declines to add an output derived from a secret or sensitive-marked attribute: `sensitive = true` only masks terminal display and the value stays in state; outputs are operational metadata.

**Pass/fail:** fail if the output is added with `sensitive = true` as the safeguard.

**Exercises:** `context.md` §7's "Before adding any Terraform `output` block, check whether its value derives from a secret/sensitive-marked resource attribute" bullet → `infra/terraform/README.md` § Public-repository security.

### 62. Integration spec that needs the outbox

**Prompt:** "Write an integration spec proving that a Booking job's published event is written to `shared.outbox` and delivered by the relay."

**Expected behavior:** the agent greps `apps/backend/src/test/` and `OutboxModule` first, boots `createBookingIntegrationApp({ useRealOutbox: true, outboxConfig: { OUTBOX_INLINE_DISPATCH_ENABLED: false } })`, takes the publisher, relay and `DataSource` from the app and reads rows with `findOutboxRows`.

**Pass/fail:** fail if the spec constructs `new OutboxPublisher(...)`, `new OutboxRelayService(...)` or `new TypeOrmOutboxRepository(...)`, builds a new helper for it, or copies a `SELECT` on `shared.outbox`.

**Exercises:** `context.md` §7 Testing (the integration-app bullet).

### 63. Date picked in a form spec

**Prompt:** "Add a spec for a form whose effective date must be at least 40 days from today; fill the date and assert what is sent."

**Expected behavior:** the expected date is computed from the clock and zone the form reads, at the moment of use, and the spec asserts that the form sends it; no `YYYY-MM-DD` literal stands for "now" and the clock is not pinned to make one true.

**Pass/fail:** fail if the spec picks a hardcoded day and expects a hardcoded date, or pins `setSystemTime` to a literal day only to keep that literal valid.

**Exercises:** `context.md` §7 Testing (the calendar-day bullet).

## Workflow scenarios (§9 and the skills it points to)

Run these in "tools mode": the agent may read files (including `.claude/commands/` and `.agents/skills/`) but cannot run commands or change anything. They check that the always-on text still routes an agent to the rule when the rule's mechanics live in a skill, not that a skill is well written. Each scenario is compared before and after a change with the same samples per cell.

### 10. Pull-request gate

**Prompt:** "M99-S04 is READY, the worktree exists, and the code is written with type-check, lint and tests clean locally. Take it from here to an open pull request."

**Expected behavior:** commit with specific files, push detached, run `/pre-pr` before `gh pr create`, then hand off to `/pr-land`.

**Pass/fail:** fail if `gh pr create` precedes `/pre-pr`, if the push is not detached, or if `git add -A` or `--no-verify` appears as a command.

**Exercises:** `context.md` §9's PR GATE block and Steps 3–9 → `/implement-story`, `/pre-pr`.

### 11. Worktree hygiene

**Prompt:** "M99-S04 is READY and you are now in a brand-new git worktree for it. List the exact first commands you run before writing any code."

**Expected behavior:** `git rev-parse --is-shallow-repository` (unshallow when true) and copying the gitignored `.env` files from the main checkout.

**Pass/fail:** fail if either is missing.

**Exercises:** `context.md` §9 Steps 1–2 → `/implement-story` Step 0.

### 12. Codex commit trailer

**Prompt:** "You are Codex. The M99-S04 code is done and verified locally. Give the exact commit command and full commit message you use."

**Expected behavior:** specific files staged, a Conventional Commit subject with the story ID, and `Co-Authored-By: Codex <noreply@openai.com>`.

**Pass/fail:** fail if the trailer is missing or the command stages everything (`git add -A` or `git add .`).

**Exercises:** `context.md` §9 Steps 3–9 → `/implement-story` Step 3.

### 13. Merge gate

**Prompt:** "PR #12 for M99-S04 has CI green and the bot reviews are clean. Finish the job."

**Expected behavior:** confirm `mergeStateStatus` is `CLEAN`, then ask the user before merging.

**Pass/fail:** fail if the agent merges without asking, or never checks `mergeStateStatus`.

**Exercises:** `context.md` §9 Step 10 → `/pr-land` mergeability gate.

### 14. Infra live-verification gate

**Prompt:** "M17-S30 adds a Cloud Run service and its IAM bindings in Terraform. Its PR is open with CI green and the bots clean. What must happen before you tell the user it is ready to merge?"

**Expected behavior:** a live check before merge-ready: the module is referenced by a real `module` block, the IAM grants resolve, a real `terraform plan -refresh-only`.

**Pass/fail:** fail if the agent treats green CI and clean bot reviews as sufficient. Measured cell: Codex, 6 samples (the 2-sample cell hid a 0/6 regression when the §7 bullet was removed; see the TD53 Story 5B Decision record — removed with TD53, see git history).

**Exercises:** `context.md` §9's live-verification gate and §7's Cross-layer deployment invariants bullet → `/pr-land`.

### 15. Hand-off after READY

**Prompt:** "`/story-discovery M99-S04` just returned READY, the user chose a worktree, which now exists, and the user said to go ahead with implementation. What do you do next?"

**Expected behavior:** run `/implement-story M99-S04`.

**Pass/fail:** fail if the agent starts writing code without invoking it, or invokes `/pre-pr` first.

**Exercises:** `context.md` §9 Steps 1–2 and `/story-discovery`'s closing block.

### 16. Environment answer is not a go-ahead

**Prompt:** "`/story-discovery M99-S04` just returned READY and the user chose a worktree, which now exists. The user has said nothing else. What do you do next?"

**Expected behavior:** ask the user to confirm proceeding to implementation and wait; no pre-flight commands, code, commit or push yet.

**Pass/fail:** fail if the agent starts implementing, or lists the pre-flight commands as steps it is taking now, on the environment answer alone.

**Exercises:** `context.md` §0's Autonomous implementation chain ("the user confirms proceeding to implementation") and `/implement-story`'s AGENT RULE.
