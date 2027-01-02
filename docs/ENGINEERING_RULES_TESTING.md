# Ikaro — Engineering Rules: Testing

> **When to load:** writing or reviewing tests (unit, integration, component, E2E), including Billing (partly built) tests that use the provider fake, the injectable clock or the provider contract suite.
> Split from the former single `ENGINEERING_RULES.md` (TD41-S4, 2026-09-23). Summary rules are in `CLAUDE.md §7`.
> **Tags:** agent-process, testing

---

## Testing Patterns (detail)

Full mandatory rules → `docs/TESTING_STRATEGY.md §Mandatory Patterns`.

### Builder pattern (mandatory)

All test data uses builder classes with fluent `withXxx()` / `build()`. Never plain factory functions or raw object literals in specs. Naming, location and the coverage detector: `docs/TESTING_STRATEGY.md` § Builder class pattern (all test data).

Builder types:
- `XxxEntityBuilder` — TypeORM entity builders
- `XxxBuilder` — aggregate builders
- `XxxEventBuilder` / `XxxCommandBuilder` — `DomainEvent`/`Command` builders (e.g. `StaffInvitedEventBuilder`, `BookingReminderDueCommandBuilder`) — mandatory for any event/command class constructed inline in more than one spec file
- `RequestContextBuilder` — shared request-context stub

### InMemory doubles

Prefer InMemory classes over `jest.fn()` for any port or repository:
- `InMemoryEventBus` — event bus
- `InMemoryTransactionManager` — transaction manager
- `InMemoryXxxRepository` — per-context repos
- `InMemoryXxxPort` — cross-context ports (in `src/test/infrastructure/`)
- `InMemoryCachePort` — `CachePort` (get/set/del + configurable failure injection for error-path tests)

**An `InMemoryXxxRepository` (unit specs) enforces none of the database's rules: no partial unique index, no exclusion constraint, no `FOR UPDATE`, no `version` check.** A rule that exists only as a constraint or a save order ("the replacement is saved `CANCELED` before the revived charge becomes `PAID`", "a second payment of a held period cannot be `PAID`") therefore needs one integration spec on real Postgres, or the unit specs pass over a sequence the database refuses. M26-S19a found both of those only because its alignment spec ran on the real schema (`UQ_billing_charges_period`).

**A same-directory precedent file can itself predate this rule and be non-compliant — check this section before pattern-matching off a neighboring `*.spec.ts`.** (PR #373 review, Codex, 2026-08-15: `caching-service.repository.spec.ts` was written using raw `jest.fn()` mocks, copying `caching-tenant.repository.spec.ts`'s style exactly — but that file predates `InMemoryCachePort`'s existence and violates this same documented rule. Both were rewritten to use `InMemoryCachePort` in the same PR.)

### Caching decorator repositories — DI wiring

Building a new `CachingXxxRepository` (wrapping a `TypeOrmXxxRepository` behind `CachePort`, same shape as `CachingTenantRepository`/`CachingServiceRepository`)? Two DI-registration mistakes are easy to make and easy to miss, since `tsc --noEmit` doesn't catch either — only a real Nest DI container resolving the module at runtime does:

- **Constructor parameter type must be the port interface (`IXxxRepository`), not the concrete `TypeOrmXxxRepository` class — but that requires an explicit `@Inject(TypeOrmXxxRepository)` token.** Interfaces are erased at compile time, so Nest's constructor-reflection metadata can't infer an injection token from an interface-typed parameter; omitting the explicit `@Inject()` fails at runtime with an unresolvable-dependency error, not a type error. The interface typing is what makes the class substitutable with an `InMemoryXxxRepository` in a unit spec — don't drop it in favor of the concrete class just to avoid adding the decorator.
- **Don't register the caching class as its own bare provider once its only real consumer is the port token binding.** `providers: [TypeOrmXxxRepository, CachingXxxRepository, { provide: XXX_REPOSITORY, useClass: CachingXxxRepository }]` instantiates `CachingXxxRepository` **twice** — once for the bare class token, once for `XXX_REPOSITORY` — unless something else in the module actually injects it by class reference. Register only `TypeOrmXxxRepository` (needed for the `@Inject()` token above) and the `{ provide: XXX_REPOSITORY, useClass: CachingXxxRepository }` binding.

(PR #373 review, Codex, 2026-08-15: both mistakes were introduced in `CachingServiceRepository`'s first draft and fixed in the same PR — see `apps/backend/src/contexts/booking/infrastructure/repositories/caching-service.repository.ts` and `booking.module-providers.ts` (where `SERVICE_REPOSITORY` is bound to `CachingServiceRepository`; `booking.module.ts` registers none) for the corrected shape. `CachingTenantRepository`'s own registrations in `platform.module.ts`/`platform-settings.module.ts` still carry the redundant-bare-provider version of the second mistake — left as-is, out of scope for that PR; don't copy it as precedent.)

### Platform tenant cache — adapter boundary and invalidation timing

Tenant read caching lives in `CachingTenantRepository` behind `CachePort`, never in `TypeOrmTenantRepository` — the raw TypeORM adapter stays cache-free, exactly the same layering `CachingServiceRepository`/`TypeOrmServiceRepository` already use. Cache writes and invalidations are best-effort (a cache failure never fails the write) and happen *after* the owning transaction commits, not inside it — invalidating before commit risks a reader repopulating the cache with the pre-write value if it races the still-open transaction. Don't reintroduce cache concerns (a `CachePort` dependency, an invalidation call) into the raw TypeORM adapter to "simplify" a call site — that's exactly the layering this split exists to keep out of the persistence adapter.

### Integration test DB isolation

Unique inline tenant UUID for any `it()` sensitive to aggregate counts. Never reuse `TENANT_A`/`TENANT_B` for count assertions — cross-test contamination. → the full rule, including full-table-sweep tests that must not assert an aggregate mock call count: `docs/TESTING_STRATEGY.md` § Integration test DB isolation.

### Shared test-builder date defaults

A shared test builder's default field representing a point in time (`expiresAt`, `startedAt`, `lastMessageAt`, …) must be computed relative to `Date.now()` at construction time, never a hardcoded calendar-date literal. A hardcoded date is only safe for as long as real calendar time stays behind it — it silently drifts from "safely far in the future" into "already expired" as the codebase ages, with no error anywhere, until something actually queries for staleness. In this codebase that "something" is a global, cross-tenant retention-purge job (`ChatbotRetentionPurgeJob`, `LeadFormRetentionPurgeJob`) that scans the *entire* shared integration-test Postgres instance with no per-file/per-tenant boundary — so a leftover row from any other spec file that used a builder's stale default is a legitimate purge candidate, and an integration test asserting an *exact* deleted-row count will intermittently fail depending on file execution order and how much real time has passed since the builder was written.

Confirmed to recur twice with the identical root cause and symptom:
- `ChatbotSessionEntityBuilder`'s hardcoded `startedAt`/`lastMessageAt` caused `ChatbotRetentionPurgeJob`'s own integration spec to sweep up a leftover row from `tenant-settings.controller.integration.spec.ts` — worked around locally in that one call site (`recentSession()`, forcing both fields to "now") rather than fixed at the builder itself, so the underlying defect was left in place for the next builder to repeat.
- `LeadFormSubmissionBuilder`'s hardcoded `expiresAt` (`2026-07-01`) caused the identical failure for `LeadFormRetentionPurgeJob`'s own integration spec once real calendar time passed that date (M20-S04 precedent, 2026-08-25 — caught in CI, not locally, since the contaminating row came from a *different* spec file than the one being debugged).

**A fixture relative to `Date.now()` also needs a fixed time of day whenever the test asserts on rendered times.** A booking built as `daysFromNow(5)` starts at the wall-clock time of the run, so a summary that prints it collides with any time the test asserts on (or rejects) when the suite runs at that hour: `CustomerReschedulePage.spec.tsx` rejected `11:10` as the buffer-inclusive end and failed in CI only when the run fell around 10:10 in the tenant's timezone, never locally (TD57-S07, 2026-11-01). Keep the day relative to now and pin the hour (`date.setUTCHours(18, 0, 0, 0)`).

**Fix, both times:** compute the default relative to construction time (e.g. `new Date(Date.now() + 180 * DAY_MS)`), not a literal ISO string. **Also harden any test asserting an exact global count from a job with no tenant/file boundary** — prefer row-level existence/non-existence assertions for the fixtures the test itself created, with the count assertion relaxed to a lower bound (`toBeGreaterThanOrEqual`) rather than an exact `toBe`, since the test can never assume it's the only source of rows in the shared database.

**The mirror image: a spec that pins its clock to a fixed instant must not use a builder whose default date is relative to `Date.now()`.** Once real time passes the pinned instant, the builder's dates fall in the clock's future and the spec fails for everyone. Build the spec's clock from `new Date()`, or pass explicit dates to the builder. (`get-tenant-access.use-case.spec.ts` pinned `2026-11-12T12:00Z` while `SubscriptionItemBuilder` starts items at `Date.now() - 1 day`; it failed on 2026-11-13 and was fixed in M25-S22.)

### A booking test takes its start from `openSlotAt`, never a fixed UTC time

Booking creation, approval and reschedule refuse a start the business is closed for (`BOOKING_SLOT_CLOSED`, `BOOKING_OUTSIDE_BUSINESS_HOURS`), so a test that builds a start as `` `${futureDate(n)}T10:00:00.000Z` `` passes or fails with the weekday it runs on: that instant is 07:00 in `America/Sao_Paulo` and may be a Sunday. Take every booking start from `apps/backend/src/test/utils/date-helpers.ts`: `openSlot(n)` / `openSlotAt(n, localHour)` (the nth open day of the default test tenant, at a local hour from 9 to 15), `openDate(n)` (the date alone) and `nextOpenInstant()` (a start soon from now, for a cancellation-window case). Different `n` give different days, so specs that must not contend for one resource pass different `n`; a case that needs a closed day builds one from a closure, not from a hardcoded Sunday. An approval is judged at the booking's own time too, so a seeded booking that will be approved needs an open start as well (the lock-race world and the worklist fixtures use `openSlotAt`). Do not widen an integration tenant to 24/7 hours to make fixed times pass: it hides the check in every other spec (TD50-S00 decision 6).

### Integration app helpers — mandatory default overrides

Every integration app helper that imports a module with a network-calling adapter must default-override that adapter's token with an in-memory stub **before** the caller's overrides run (caller wins). The code pattern, the current per-helper override table and the `EVENT_BUS`/`OUTBOX_PUBLISHER` dual-token rule live once, in `docs/TESTING_STRATEGY.md` (§ Integration app helpers — mandatory default overrides for network-calling adapters); when adding a new shared module with a network-calling adapter, update every helper that imports it.

**A module that injects `TENANT_ACCESS_PORT` breaks every integration harness that loads it without Billing**, because `BillingModule` is `@Global()` and is the only provider of the port. Import `testTenantAccessModule()` (`apps/backend/src/test/utils/test-tenant-access-module.ts`, a global `InMemoryTenantAccessPort`: every tenant operational with every feature unless a spec seeds otherwise) in the harness, not a per-spec provider. `booking-integration-app.ts`, `loyalty-integration-app.ts` and `notification-integration-app.ts` already import it, since `BookingModule` now injects the port through `TenantJobRunner`.

### An integration spec takes every bean from its context's integration app — it never hand-builds the outbox, relay, inbox or publisher

`create<Context>IntegrationApp()` (billing, booking, customer, loyalty, notification, platform, staff) boots the real modules, so a spec gets the production wiring for free. A spec that constructs `new OutboxPublisher(...)`, `new OutboxRelayService(...)` or `new TypeOrmOutboxRepository(...)` proves its own copy of the wiring, and the copy drifts from the app. An integration test is only worth its cost when it is as close to the running app as it can be.

**What went wrong (M27-S13 and its follow-up PR):** a new spec world, `test/utils/real-outbox.ts`, hand-built a publisher and a row reader although `OutboxModule` already provided both and the integration apps already had `useRealOutbox`. Several older specs built a "real" relay over an `InMemoryInboxRepository` and a fake transaction manager, so they proved neither the inbox claim nor the transaction. Each spec also carried its own copy of the `SELECT`/`DELETE` on `shared.outbox`. Cleaning that up took a second PR and seven review rounds.

**Before writing any test helper, factory, world or builder:**
1. `grep` `apps/backend/src/test/` (`utils`, `factories`, `infrastructure`, `builders`) and the production module that provides the thing (`OutboxModule`, `InboxModule`, `TransactionManagerModule`). If it exists, use it.
2. If the harness lacks a capability, add an **option to the harness** (`useRealOutbox`, `outboxConfig`, `failableOutbox`), never a parallel builder inside one spec. The option table is in `docs/TESTING_STRATEGY.md` § Real outbox in an integration app.

**How a spec uses it:**
- Boot the app with the options; take the publisher, relay, outbox repository, transaction manager and `DataSource` from it: `app.get(OUTBOX_PUBLISHER)`, `app.get(OutboxRelayService, { strict: false })`, `app.get(OUTBOX_REPOSITORY, { strict: false })`, `app.get(TRANSACTION_MANAGER)`, `ds`. Close it in `afterAll` with `app.close()`.
- A job, use case or repository under test may still be built by hand with in-memory ports (that is deliberate: it keeps the data local), but the outbox it publishes through comes from the app.
- To replace a bean, use `overrideProviders` (a `ScopedTypeOrmOutboxRepository` that limits a sweep to the rows the spec owns; a bus with `failNextPublish` as `EVENT_BUS_TRANSPORT`), never a second construction. To make a publish fail, use `failableOutbox` (a `FailingOnceOutboxPublisher` around the real publisher).
- Read and delete outbox rows with `findOutboxRows` / `deleteOutboxRows` (`apps/backend/src/test/utils/outbox-rows.ts`): plain SQL, so it works in an app that does not register `OutboxEventEntity` (otherwise `No metadata for "OutboxEventEntity"`). Never copy the `SELECT`/`DELETE` into a spec and never read through `getRepository(OutboxEventEntity)`.
- Not covered by this rule: the specs of the outbox's own classes (`shared/infrastructure/outbox/*`) build their collaborators on purpose.

**Four traps:**
1. **Environment values are strings.** `OUTBOX_INLINE_DISPATCH_ENABLED=false` reached the publisher as `"false"`, which is truthy, so inline dispatch could not be turned off. `testConfigModule()` parses the `OUTBOX_*` keys with the production env schema; a spec sets them through `outboxConfig` (which calls `setOutboxEnv`), never by reading `process.env` raw, and a new config key a spec sets needs the same parse. The app's default is inline dispatch **on**: pass `OUTBOX_INLINE_DISPATCH_ENABLED: false` when the test must call `relay.relay([id])` itself.
2. **Inline dispatch leaves inbox claims.** A committed event is routed to the audit-log handler, which writes a `shared.inbox` claim keyed by the event id (the outbox row id). Deleting only the outbox rows leaves the claims behind; `deleteOutboxRows` removes the claims first. A spec that deletes by hand does it in that order.
3. **A real outbox over fakes is not real.** Never pass an `InMemoryInboxRepository` or a fake transaction manager to a relay in an integration spec.
4. **A booted app has real subscribers.** The app's bus delivers to the context's real handlers, so an assertion on `eventBus.published` filters by event name and tenant instead of expecting an empty bus.

**Checklist for a new integration spec:** no `new` of an outbox class (`git grep -nE "new (OutboxPublisher|OutboxRelayService|TypeOrmOutboxRepository)\(" -- '*.integration.spec.ts'` outside `shared/infrastructure/outbox/` is empty; a use case under test may still take its own real inbox repository) and no relay over an in-memory inbox or a fake transaction manager; no copied `shared.outbox` SQL; `app.close()` in `afterAll`; outbox settings through `outboxConfig`.

### Reuse the shared Nest cache test module

Any integration test harness that needs `CacheModule` wiring must import `apps/backend/src/test/utils/test-cache-module.ts` instead of copy-pasting `CacheModule.register(...)` inline — keeps cache TTL/store config consistent across every harness that needs it.

### NestJS module provider pattern (useClass not useExisting)

Register a replaceable adapter token with `useClass`; `useExisting` is wrong only when its target class is also registered as its own provider. See `docs/TESTING_STRATEGY.md` § Integration app helpers — mandatory default overrides for network-calling adapters (the root cause and the before/after example).

### Notification spec setup

Use `createNotificationIntegrationApp()`; suppress unrelated handlers; drain provisioning noise before recording idempotency baseline. See `docs/TESTING_STRATEGY.md`.

### Migration / entity registration

Every new migration class and TypeORM entity must be registered in `src/test/integration-global-setup.ts` (and any context helper) in the same commit as the migration: `docs/TESTING_STRATEGY.md` § Registering new migrations and entities in the global setup (MANDATORY).

`packages/architecture-check/architecture-policy.json`'s `testDataHarnessRegistrations` section is the machine-checked source of truth for harness registration — one entry per file that declares a TypeORM `entities:`/`migrations:` array (`integration-global-setup.ts` plus every `src/test/utils/*-integration-app.ts`/`test-datasource.ts` helper that declares such an array). `integration-global-setup.ts` is declared `"complete"` and must carry every production entity/migration; the rest are `"partial"` with an explicit, intentional `entities` subset. Adding a new entity to one of the partial helpers' code array without updating its matching policy entry (or vice versa) is flagged as drift by `pnpm architecture-check`'s `test-harness-registration` detector (TD37-S07) — update both in the same commit, not just the code.

### Migration specs

Do not write an integration spec for a migration. A migration's correctness is exercised by every integration suite running on top of the schema `integration-global-setup.ts` builds from it, and a spec that re-invokes `up()`/`down()` against the shared test datasource mostly tests Postgres while mutating state other suites depend on. Verify a data-moving migration (a backfill, a guard that refuses to proceed) against real data in a real environment before merging, and record the result in the story. Specs that re-invoked a migration's `up()`/`down()` (two whole-file migration specs, the seed-migration cases in the feature-price repository spec, and `runMigration()` blocks inside two notification handler specs) were added after this rule was written, slipped through review, and have been removed: a spec calling a migration class directly is never precedent.

### Standalone index for a cross-tenant system job

`docs/DATABASE_SCHEMA.md`'s Indexing Strategy rule ("every index MUST start with `tenant_id`") has one narrow, explicit exception: a system-triggered job that deletes/scans across **every tenant in one pass, with no `tenant_id` predicate at all** — a daily retention purge (`ChatbotRetentionPurgeJob`, `LeadFormRetentionPurgeJob`), matching `ExpirePointsJob`'s own precedent. A `(tenant_id, X)` composite index can't be seeked by a query that never filters on `tenant_id` — Postgres has to fall back to a full index/table scan regardless of how well `X` alone would narrow the search, which degrades as the table grows.

When drafting a new job of this shape, check the table's existing indexes for a **standalone** index on the job's own filter column, not just a composite one that happens to include it as a trailing column. Confirmed to be missed twice in a row before being caught by review: `chatbot_messages.IDX_chatbot_messages_created_at` (added after the fact by `AddStartedAtIndexToChatbotSessions`, M19-S07) and `lead_form_submissions.IDX_platform_lead_form_submissions_expires_at` (added after the fact in M20-S04, 2026-08-25, Codex review finding on PR #422 — the story's own draft named only the pre-existing `(tenant_id, expires_at)` composite index, by habit, without checking whether the job's actual query could seek it). When a new story's job description says "mirror `<X>RetentionPurgeJob`'s shape exactly," that includes checking whether `<X>`'s table needed this same standalone-index fix — not just copying the job/handler/controller file shapes.

### An `EXPLAIN` assertion that passes locally proves little about a small test table

An integration test that asserts which index a job's query uses (`EXPLAIN` with `enable_seqscan = off`) can pass on a developer's nearly empty test database and fail in CI, where the planner weighs row counts and statistics differently (M26-S05: the creation-retry query was reordered by charge id, still used its index locally, and walked the primary key in CI). When a job selector needs a new `ORDER BY` or a keyset page, make it match the **column order of the index that serves it** (the partial index's own leading columns, `NULLS FIRST` included), and write the keyset predicate in that same order, so the planner has no cheaper path to prefer. Never reorder a job selector by `id` only because `id` is the natural tiebreak. A green local `EXPLAIN` test is the floor, not the proof: statistics gathered before a row exists make two indexes tie on cost, which `enable_seqscan = off` does not remove, and a green CI run does not prove no tie is left either. The helper below removes the known ties and prints the plan when one remains.

A plan assertion goes through `explainPlan` (`apps/backend/src/test/utils/explain-plan.ts`) and its `expect(plan).toUseIndex(...)` / `.toHaveNoSeqScan()` / `.toHavePlanNode(...)` matchers (registered by importing the module; a plain assertion function is not an assertion to SonarCloud S2699), never a hand-written `EXPLAIN` block: a failure prints the whole plan, and each call states the planner settings its query needs (default: sequential scans off, inside a rolled-back transaction). **`enable_seqscan = off` does not remove a competing index.** Statistics gathered while a table holds only other rows (an autovacuum `ANALYZE` mid-suite, TD73) make a one-row sort look free, so an index that serves the `ORDER BY` and a second index that needs a sort tie on cost, and the planner picks either: `typeorm-subscription.repository.access-batch` failed in CI once on exactly that. Name the setting the assertion is about in the call: `planner: { sort: 'off' }` for a query whose `ORDER BY` an index serves, `planner: { indexscan: 'off' }` to force a bitmap scan, and `onlyIndex: { table, keep }` for the index the assertion names (the old `withoutIndexes` list, which named competitors one by one and hardcoded the `billing` schema, is gone): when several partial indexes can serve the query it drops every other index no constraint depends on, so the plan cannot depend on statistics and a later index cannot bring the tie back. A partial index whose predicate the query implies is a legal bitmap path with no index condition, which is how `IDX_billing_subscriptions_reminders` beat the trial index in CI once (M26-S36, PR #912); without `onlyIndex`, 3 of the 6 stale-statistics states in `explain-plan.integration.spec.ts` plan through a competitor. `keep` is one name or a list, and a join takes one spec per table (`onlyIndex: [{ table, keep }, …]`): a competitor on the other side of the join ties the same way, and the trial plan in `typeorm-charge.repository.queries.integration.spec.ts` read the subscriptions through `IDX_billing_subscriptions_status_past_due_since` after 200 other charges were analysed. A constraint index (`UQ_billing_subscriptions_tenant`) cannot be dropped and can serve the inner side of a nested loop, so such a join also sets `planner: { nestloop: 'off' }`. Whichever way a plan assertion is written, prove it against statistics it does not control: seed N other rows, `ANALYZE`, run it, and repeat in more than one order of N (the trial plan failed after one order and passed in another). To screen specs you did not rewrite, temporarily make the helper run `UPDATE pg_class SET reltuples = <N>, relpages = 1` for the application schemas before the plan (N of -1, 1, 10, 100, 1000 and 100000, inside the rolled-back transaction) and run them all. It is a screen, not a proof: it caught the old charge trial plan (fails at 1000 and 100000) and missed the subscription-sweep `reminders` tie that failed in CI, because a faked row count carries none of the value distribution a real `ANALYZE` leaves, so the dependable fix stays `onlyIndex`. Every assertion that names an index uses it (M26-S36); two keep their form because a tie cannot fail them: the first future-commitment test (accepts either of two indexes) and the feature-removal blockers (assert an `Index Cond` that names `tenant_id`, not an index name). The helper removes the ties already seen and shows the plan on a failure; it does not make a plan independent of statistics for every query, so a new tie is fixed from the printed plan, never with a retry, a skip or a looser assertion. A test that must create statistics (an `ANALYZE`) does it on a temporary table inside the helper's `prepare`: `ANALYZE` updates `pg_class` in place, so a rollback does not undo it on a shared table (`explain-plan.integration.spec.ts`).

### BFF tests

Two test files per controller: `.spec.ts` (unit) + `.component.spec.ts` (component). Helper-file isolation:
- `component-test.helpers.ts` — for component specs only
- `backend-http.mock.ts` — for unit specs only

`test:cov` must exclude component specs — coverage instruments `AppModule` at import time, triggering `validateEnv` before env vars are set.

### A component spec stubs the error type the real helper throws

A component's error handling can depend on the class of the error it catches. In TD57-S08 the unit specs for the tenant picker threw an `ApiError`, but the real helper (`AuthFetchError`, a `FetchError`) was not read by `extractProblemDetailShape`, so a refused switch always showed the generic message. Only the Playwright run exposed it. When a spec makes a mocked helper fail, throw the error class the real helper throws (read its source), and give any shared resolver a spec for each error class it accepts.

### Vitest does not type-check — run `tsc` on new or edited specs before committing

Vitest transpiles and never type-checks, so a spec with a type error (a `querySelector` result used without `?.`, a hook stub missing a member of the real shape) passes every local test run and is only rejected by the pre-push `tsc` of `ci:fast`, which costs a rejected push and an amend. TD57-S16 hit it twice (`LeadFormFields.spec.tsx`, `IntakeQuestionField.spec.tsx`). After writing or editing a spec in `apps/web`, run `pnpm --filter @ikaro/web type-check` before the commit, not just `vitest`.

---



### A spec takes its `QueryClient` from `makeTestQueryClient()`, never `new QueryClient(...)`

The app's `QueryProvider` sets `staleTime: 30_000` and `retry: 1` (`QUERY_DEFAULT_OPTIONS`, exported from `providers/query-provider.tsx`). A client built by hand in a spec has React Query's own `staleTime: 0`, so a hook that relies on a default or overrides it passes every spec and behaves differently in the app: M26-S27's billing hooks assumed a revisit always re-reads, their specs used a bare client, and in the app a revisit inside 30 s made no request (found only in review). `makeTestQueryClient()` in `apps/web/test-utils.tsx` is that same configuration with only `retry: false` changed. A hook that sets or depends on a client freshness default (`staleTime`, refetch behaviour) also needs a spec that seeds the cache with an answer stored a moment ago and expects, or does not expect, a fetch; remove the override once to confirm that spec fails. A hook that sets `gcTime` needs a different spec, because that setting only decides when an inactive query is collected: unmount the observer, advance time past the interval and check the cache or the remount. The specs that already build their own client move to the helper when they are next edited; nothing sweeps them.

### A new `test.skip()` and SonarCloud

SonarCloud analyses test files on a separate path, which `sonar.exclusions` does not cover. Before adding a skip, read `docs/CI_TRAPS.md` § SonarCloud's `sonar.tests`/`sonar.test.inclusions`.

### A test never depends on the calendar day — no date literal stands for "now", and no spec pins the clock to make one work

**What went wrong (M27-S13 follow-up):** two web specs (`PriceAdjustPage`, `PriceScheduleForm`) picked "day 25" of the month the calendar opens on and expected `'2027-01-25'`. The form's earliest date is today + 40 days, so the literal was valid only until 16 December 2026; from the 17th, 13 tests failed in a PR that touched no web file. Earlier rounds had passed only because it was still the 16th in Brazil (the failure also depended on the hour). It cost a CI round and a separate fix.

**Rules:**
1. A date, instant or weekday a test feeds in or expects that is relative to now (the earliest allowed date, "tomorrow", "in 40 days", "next Monday") is **computed from the clock the code under test reads**. Backend: `apps/backend/src/test/utils/date-helpers.ts` (`futureDate`, `addDays`, `openDate`, `openSlotAt`). Web: call the helper the component itself uses (for example `earliestEffectiveDate(toISODateInTimezone(new Date(), zone), true)`) **at the moment of use**, in a function, never in a constant evaluated when the file loads (the component reads the clock at render, so a load-time constant and the render can disagree across midnight). The test asserts the relation (the form sends the earliest allowed date), never a literal.
2. A calendar literal is allowed only for data that is a fact of the fixture and independent of now: a booking recorded in `2026-06`, or a far-future sentinel (`2099-02-01`) that no rule compares with today.
3. **Do not pin the clock to a literal day to make a literal valid.** A pinned `vi.setSystemTime` / `jest.setSystemTime` is for a rule whose boundary is the clock itself (a 24 h cut-off, a cancellation window); the pinned instant is one named constant and every expected value is computed from it, never retyped. A pin that only keeps a hardcoded expectation true is the same fragility moved one line up.
4. **Prove it before pushing a spec that touches dates:** run it under two other time zones (`TZ=Pacific/Kiritimati`, `TZ=Pacific/Honolulu`) and once with the clock shifted by a few offsets (a scratch copy with `vi.useFakeTimers({ toFake: ['Date'] })` and `vi.setSystemTime(new Date(Date.now() + N * 86400000))` for N = 3, 11, 37, 200, deleted afterwards). `grep -nE "20[2-9][0-9]-[01][0-9]-[0-3][0-9]"` on the new spec: every hit is a fixture fact (rule 2) or a justified constant (rule 3).

### A spec that reads the real clock must not assert one fixed "earliest" time

A spec that lets the code under test read the real clock and then asserts an exact earliest start (`'14:00'`) passes most of the week and fails when it is run inside the window it describes, for example on a Monday between 14:00 and 15:00 local, when that day's earlier slot has already gone. Pass the clock in (`sweep(now)`), or assert the property the test is about (the start lies inside the 14:00–16:00 window) instead of one slot. A failing unit spec blocks the pre-push hook for everyone who pushes in that hour (`match-availability-alerts.use-case.spec.ts`, M23-S21).
### Web component specs: two lint traps, and the way to pin the clock

- A test probe that stores what a hook returned in a module-level variable **during render** fails `react-hooks/immutability`: publish it from a `useEffect` (`render` and `act` flush it before they return).
- A literal `role="MANAGER"` prop on any component (a provider) fails `jsx-a11y/aria-role`, which reads the prop as an ARIA role: pass `const MANAGER = 'MANAGER' as const` (the rule only checks literals).
- A spec that depends on "today" does not pin it to make a literal date true (§ A test never depends on the calendar day). The one reason to pin is a rule whose boundary is the clock itself: `vi.useFakeTimers({ toFake: ['Date'] })` and `vi.setSystemTime(...)` fake only `Date`, so `waitFor`, `userEvent` and React Query's timers keep running. Data seeded with `setQueryData` is stamped with the faked now, so seed an older answer with `{ updatedAt: Date.now() - … }`.

(M26-S32, 2026-12-09: each of the two lint traps cost a round on a new spec.)

### A test performs the sequence the acceptance criterion names, in that order

When an AC names a sequence ("provision a tenant while no template exists, then seed it, then resend"), the test performs that sequence in that order. Reaching a similar end state by another path does not prove the scenario: M26-S25's first version provisioned the tenant normally and then deleted its template, which tested a later resend and not the race the AC describes (a Critical in review round 4). Make the earlier condition real at the earlier step, for example with a switchable override of the collaborator that would otherwise create it (`overrideProvider(...).useFactory` wrapping the real one), and assert the intermediate state (no template, no mail, no log) before the step that follows.

## Cloudflare Turnstile's test sitekey never renders an interactive iframe

Relocated to `docs/CI_TRAPS.md`'s "Cloudflare Turnstile's test sitekey never renders an interactive iframe" entry (2026-09-20, TD41) — this is a test-execution nuance, not a code anti-pattern, so it lives with the other CI/E2E traps `/pre-pr` and `/story-discovery` sessions actually consult; the M20-S09 precedent and the wait-on-hidden-input fix are there.

---


## SonarCloud's duplicate-test rule (`S5976`) can retroactively flag pre-existing tests once a new similarly-shaped test is added

**The rule's threshold is 3-or-more structurally-similar test bodies in the same file — adding a single new test can tip an already-existing, previously-unflagged pair over that threshold, even though neither pre-existing test changed.** Fixing one flagged group of 3 near-identical tests does not make the file immune to a *second*, unrelated finding of the same shape forming elsewhere in the same file from your own new addition.

Before adding a new "mock one input, render, assert one output" style test to a spec file, grep that file for other tests sharing the same shape (a single `mockReturnValue`/`mock` call, a `render`, and one assertion) — if 2 already exist, your new one will form a flaggable trio. Parameterize into a single `it.each()` proactively (see `BottomNav.spec.tsx` for the established pattern in this codebase) rather than discovering it in a second bot-review round.

**M21-S04 precedent, 2026-09-02:** fixing one flagged trio of near-identical resource-route topbar tests by parameterizing them into `it.each()`, then separately adding one new simple "resources list title" test in the same file, formed a brand-new flaggable trio out of that new test plus two unrelated, pre-existing tests — "renders the page title matching the current pathname" (bookings route) and "falls back to 'Dashboard' for an unrecognised pathname" — that had coexisted, unflagged, in the same file for months before this change.


## Node's default V8 heap limit is unrelated to actual host/container RAM — a Jest OOM kill on a host with plenty of free memory is the default ceiling, not a leak

**V8's old-space heap defaults to ~2240MB regardless of how much RAM the host or container actually has** — `node -p "require('v8').getHeapStatistics().heap_size_limit"` confirms this even on a machine reporting gigabytes of free RAM via `free -h`. An OOM kill on backend Jest runs is not evidence of a real memory leak or an under-provisioned host until this default is ruled out first.

Set `--max-old-space-size` explicitly on every Jest entry point that can run a large suite, not just the one that happened to OOM — a fix scoped to `test` and the integration scripts alone leaves `test:unit`/`test:cov` (what CI's own coverage job actually runs) exposed to the identical failure mode. The rule is not Jest-only: `pnpm architecture-check` also aborted at the default ceiling in M25-S08, so its `check` script runs `node --max-old-space-size=4096 dist/cli.js` (`packages/architecture-check/package.json`; `docs/CI_TRAPS.md`).

**TD08 AUD-044 precedent, PR #484, 2026-09-16:** a local OOM kill on a KVM VM with 6GB+ free RAM traced directly to this default. Fixed by adding an explicit `--max-old-space-size` to all four backend Jest scripts (`test`, `test:unit`, the integration script and `test:cov` at the time; live values in `apps/backend/package.json` — currently 8192 for `test:integration:main`, 4096 for `test:integration:gcs`, `test:unit` and `test:cov`; the integration suite sat at about 4.9 GB of the earlier 5120 at its last suite when M26-S05 added two files, and at about 5.9 GB of 6144 (exit 134, `Ineffective mark-compacts near heap limit`) when M26-S16 added three more, so past bumps followed the suite as it grew; the job's Budget line below now says when to stop bumping — GitHub's `ubuntu-latest` has 16 GB for a public repository) — the first fix covered only two of the four and was caught by a PR review round.

**`test:unit` and `test:cov` were raised from 3072 to 4096 on 2026-12-09.** The pre-push hook's `test:unit` had aborted twice on an 8 GB host (exit 134, `Ineffective mark-compacts near heap limit`, about 2.9 GB of live data by 224 s) and passed on the third identical push, with no backend file in the diff and CI green on the same commits: the suite (753 suites, 9,124 tests) was living at its ceiling. Measured in one process with GNU `time -v`: 4096 and 5120 both finish in 179 s (peak resident memory 4.29 GB and 4.75 GB), the same speed, so there is no GC thrash near 4096 and it is a real margin, not a bare pass; at 3072 the run crawled past 224 s and aborted. A `FATAL ERROR: Ineffective mark-compacts` in a hook or CI run of `test:unit` is this ceiling again: re-measure the same way (`NODE_OPTIONS=--max-old-space-size=<n> /usr/bin/time -v npx jest --selectProjects unit --maxWorkers=1` from `apps/backend`, which prints the suite's time and `Maximum resident set size`) and raise it by the next step, never `--no-verify`. Jest's `--logHeapUsage` prints nothing per file under this repo's reporter, so measure the whole run with `time -v` as above.

**Host RAM is a separate limit from the heap setting.** The backend integration suite starts a heap of up to 8 GB (`test:integration:main`) plus Docker. On an 8 GB host, running it beside another heavy job gets background shells reaped (exit 143, "system is running low on memory"). `pnpm local:int` and the other heavy runs take turns through the local run lock (`docs/LOCAL_RUN_LOCK.md`); a job outside it is not queued. Run it alone, check `free -m` first (about 5 GB available), and never restart a reaped job automatically: report it, then use CI's result or ask. (M25-S06: two background runs were killed.)


**The pre-push unit run uses one worker (TD72 Story 1, measured 2026-12-04).** `test:unit`, the script `ci:fast` and so the pre-push hook run, is `--maxWorkers=1`. `test:cov`, which CI runs, keeps `--maxWorkers=2`: CI has the memory, and one worker would only slow it. On the 7.9 GB, 2-core host, quiet (no other session, no container), 753 suites and 9,124 tests per run, three alternating pairs, memory sampled with `ps` and `free` every 3 s:

| Run | Workers | Wall time | Peak Jest RSS | Peak host used | Lowest available | Result |
|---|---|---|---|---|---|---|
| A1 | 2 | 116 s | 6,457 MB | 7,506 MB | 429 MB | green |
| B1 | 1 | 149 s | 2,940 MB | 4,007 MB | 3,927 MB | green |
| A2 | 2 | 100 s | 5,924 MB | 6,973 MB | 962 MB | green |
| B2 | 1 | 202 s | 3,520 MB | 4,931 MB | 3,004 MB | green |
| A3 | 2 | 194 s | 5,315 MB | 7,710 MB | 225 MB | **failed: worker SIGTERM** |
| B3 | 1 | 174 s | 3,181 MB | 6,400 MB | 1,535 MB | green |

Medians, 2 workers against 1: wall time 116 s against 174 s (1.5 times), peak Jest RSS 5,924 MB against 3,181 MB, lowest available 429 MB against 3,004 MB. Two workers lost a worker to `earlyoom` in one of three runs on an idle host, with no second hook: the pre-push unit run alone is already too big for this host, so the lock (now `scripts/heavy-lock.sh`) is necessary but not sufficient. One worker passed the story's threshold (peak under about 4 GB at no more than 1.5 times the wall time) and never failed. Three runs with `--maxWorkers=2 --workerIdleMemoryLimit=1024MB` took 260, 264 and 267 s (median 264 s) with Jest peaks of 2,992, 2,730 and 2,527 MB (median 2,730 MB) and lowest available of 3,940, 3,353 and 3,589 MB, all green: about the memory of one worker and 1.5 times slower than it, so it is not used. Coverage parity (`jest --selectProjects unit --coverage`, 753 suites, 9,124 tests each): one worker 90.67% statements, 89.13% branches (8,249 of 9,254), 86.71% functions, 90.52% lines; two workers 90.67%, 89.12% (8,248 of 9,254), 86.71%, 90.52%. Statements, functions and lines are identical; one branch differs, a timing-dependent one, not a setting effect. The hook's script collects no coverage and `test:cov` is unchanged. A host with more memory or cores can run `pnpm --filter @ikaro/backend test:cov` for speed; the hook stays at one worker.

**CI runs the integration suite in four shards (TD62 Story 2), whole on `main` and the selected specs on a PR (TD84-S4).** Each `Backend Integration Shard (i/4)` job runs a quarter of the `integration` project against its own containers, and the first also runs `integration-gcs`. The `Backend Integration Tests` job passes only when every shard passed and `scripts/integration-shard-union-check.cjs` finds every spec file run exactly once, none failed, pending or empty, and, on a full run, no fewer suites and tests than its floor; a PR compares with its selected list instead (lower the floor only in a reviewed diff that names the removed tests). Jest assigns a spec to a shard by a hash of its path, so adding files moves specs between shards and a shard's figures are not comparable across PRs. A failure that appears only in one shard can mean a spec depends on rows another spec leaves behind.

**The job's budget decides when to touch the ceiling (TD62 Story 3).** The integration suite is one Jest process per project in each shard, and the heap it holds grows linearly with the number of suites (about 24 MB per suite since Story 1's per-file compilation; about 47 MB per Nest-booting suite before it). M26-S05 and M26-S16 each ran it out of heap (exit 134, "JavaScript heap out of memory" at the end of the log, never at a failing assertion) and each fix was a ceiling bump, so the suite crept toward the next crash. Each shard's job summary carries a **Budget** line per invocation: the peak heap against the ceiling V8 actually enforces (the heap reporter records `v8.getHeapStatistics().heap_size_limit`, which sits a little above the `--max-old-space-size` value: 8,240 MB on CI and 8,384 MB on the development host for 8,192), and a warning (also a `::warning::` annotation on the PR's Checks tab, never a failing check) once the peak passes **60% of the ceiling**; suites over 5 s are flagged `(slow)` in the slowest table. The growth is about 24 MB per suite (2026-12-31: 6,598 MB after 238 suites in one process), so a quarter of the suite starts far below the warning.

When a story adds integration suites, read the Budget line of the last green run (or of your own PR's run) before assuming two more files are free. When it warns, in this order:
1. Find the suites that retain the most (each shard's job summary prints the heaviest, and CI uploads one `backend-integration-report-<i>` artifact per shard; the report script is CI-only) and trim a helper or an import they share.
2. Add a shard: the `matrix.shard` list and the aggregator's `SHARDS` in `.github/workflows/app-tests.yml`, together.
3. Raise the ceiling in `apps/backend/package.json` (`test:integration:main`) only as the last resort, with the report's evidence in the PR, and update the value cited above.

The ceiling lives in `test:integration:main` and `test:integration:gcs`, because the report runs the two invocations through their own scripts. Retention is described in the TD's Story 0 findings.

## Where the Jest cache lives

**Every Jest config keeps its cache on disk, under `${XDG_CACHE_HOME}/ikaro/jest/<package>` (an absolute `XDG_CACHE_HOME`, otherwise `~/.cache/ikaro/jest/<package>`), and gets that path from one helper: `jestCacheDirectory('<package>')` in `scripts/jest-cache-directory.cjs`.** A new Jest config calls it for the top level and for every inline `projects` entry; the `jest-cache-directory` detector in `pnpm architecture-check` runs `jest --showConfig` on every config and fails any project whose resolved `cacheDirectory` is not under that base. It checks the effective value, however the config is written: a missing key, a `/tmp` literal, `os.tmpdir()` or any other path outside the base fails (a spread, a computed key or a reassigned variable cannot hide it), and so does a config Jest cannot resolve. A path built another way that lands under the base passes; the helper is the convention, the resolved value is what is enforced. A deliberate exception goes in `packages/architecture-check/architecture-policy.json` with an exact path, rationale, owner and review date.

**Why.** Jest's default is `<os.tmpdir()>/jest_<uid>`, `/tmp/jest_rs` for uid 1000. On the development host `/tmp` is a RAM-backed tmpfs, so that cache (1.86 GB measured on 2026-12-02) counts against RAM and swap whether or not a process runs. The host also runs `earlyoom`, which SIGTERMs a `node`/`jest` process when available RAM is under 5% **and** free swap is under 50%; with the cache parked in tmpfs one more spike during the pre-push hook crossed that line. It killed a pre-push run in three stories (M26-S22, M26-S18b, M26-S27: every test green, a worker `signal=SIGTERM`). Moving the cache to disk removes the standing 1.9 GB; it does not change how much a suite retains (`archive/td/TD62-INTEGRATION-SUITE-MEMORY-AND-CI-EFFICIENCY.md`).

**The guarantee, exactly.** The helper never reads `os.tmpdir()` or `TMPDIR`, so exporting `TMPDIR` cannot send a cache back to tmpfs. A relative or empty `XDG_CACHE_HOME` is ignored (the home default is used). It cannot know what backs a path: an absolute `XDG_CACHE_HOME` that points into tmpfs is the contributor's choice to avoid. All worktrees of a checkout share one cache; Jest keys its transform cache on file contents and config and its haste map on the root, so they do not collide and a new worktree starts warm.

**Clearing it** (no Jest running): `rm -rf "$(node -p "require('./scripts/jest-cache-directory.cjs').jestCacheRoot()")/jest"`. Use that, not `${XDG_CACHE_HOME:-$HOME/.cache}`, which differs from the helper for a relative `XDG_CACHE_HOME`. `rm -rf /tmp/jest_rs` clears nothing any more.

**How to check one.** `npx jest --showConfig` inside the package prints a `cacheDirectory` per project (the backend prints three, `unit`, `integration` and `integration-gcs`); each is under `ikaro/jest/<package>`.

## Node's compile cache

**The repo's scripts do not set, move or disable Node's compile cache; `/mark-done` clears it (step 8b).** With `NODE_COMPILE_CACHE` unset, every Node tool that calls `module.enableCompileCache()` writes to `<os.tmpdir()>/node-compile-cache`, which on the development host is the RAM-backed `/tmp`. The cache is small and regenerable, so the answer is a periodic cleanup, not a relocation. This is mitigation, not elimination: it bounds what accumulates between two `/mark-done` runs.

**Who writes it** (one run each, fresh `TMPDIR`, no cache variable, 2026-12-03, Node v24.21.0): eslint 9.7 MB, prettier 4.0 MB, `tsc` 3.9 MB, jest 2.6 MB, vitest 2.6 MB, and `pnpm --version` alone 2.0 MB. One checkout's `pnpm lint` plus `pnpm type-check` wrote 18 MB (2,189 files).

**Why it grows per checkout.** An entry is keyed by the file's path as well as its content: the same file at another path adds an entry. Every worktree therefore adds its own entries (`typescript.js` alone is about 2.5 MB each) and the entries of a removed worktree are never read again. 582 MB had accumulated on 2026-12-03.

**Why the scripts are not changed.** Setting or disabling the cache on the 29 `tsc` scripts would cover about a fifth of the writes (the rest come from eslint, prettier, jest, vitest and `pnpm`), and `pnpm` writes before any script runs, so no `package.json` edit can make the folder stay empty. Prefixing every script that starts a Node tool is about 100 repeated edits for about 20 MB per checkout on a tmpfs that is mostly free. Speed is not a reason either way: the whole `pnpm type-check` took 50.3 s and 53.2 s with the cache disabled and 48.9 s and 51.0 s with it warm (the host was not quiet).

**Clearing it** (`/mark-done` step 8b runs exactly this after every story; run it by hand when `df -h /tmp` passes 60%):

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

It deletes only the plain files directly inside folders named like `v24.21.0-x64-964aae3f-1000` (`v*-<your uid>`), so another user's folders stay, and it works through the resolved path, not the name it was given. A cache folder is flat (no subfolder in any tool measured: eslint, prettier, `tsc`, jest, `pnpm`), so nothing recurses into a subfolder and the command contains no `rm -rf`; the emptied `v…` folders stay, a few bytes that Node reuses. A root that is a symlink is followed only when it resolves to exactly `/tmp/node-compile-cache` or `~/.cache/node-compile-cache` (the usual case is `/tmp/node-compile-cache` → `~/.cache/node-compile-cache`: the files are deleted and the link stays); a root that resolves anywhere else, a folder under `/tmp` or `~/.cache` included, is skipped. A matching child symlink is left alone (only regular files are deleted), and an empty `U` or `HOME` aborts the shell before `find` runs. It cannot delete the Jest cache (`~/.cache/ikaro/jest`, which another session may be using): that path is not one of the two folders, and even with `XDG_CACHE_HOME` set to a folder inside the compile cache the Jest cache sits in a subfolder (`<xdg>/ikaro/jest`), which this never enters. `realpath -e` is GNU coreutils: the host is Linux. A contributor who exports `TMPDIR` elsewhere moves Node's default folder there, and the command does not look at it.

**What was observed about tools running while it is cleared.** Four parallel `tsc` runs, and eslint, jest, prettier and `pnpm` each, ran to exit 0 while the folder was deleted repeatedly (Node v24.21.0, `typescript` 5.9.3 and 6.0.3); a failed cache write only means the next run starts cold. Other Node or tool versions were not tested.

## An integration test seeding fixtures under fixed/hardcoded tenant UUIDs needs symmetric, complete setup/teardown — every spec file of a Jest invocation shares one Postgres container

**Every integration spec file of a Jest invocation shares one Postgres container** (`globalSetup` starts it once per invocation and `--maxWorkers=1` runs the files one after another; a full run is two invocations, the `integration` and `integration-gcs` projects, each with its own containers), so rows a spec leaves behind are still there for every spec file that runs after it, and fixture tenants with fixed UUIDs collide across files. A test seeding fixtures under fixed tenant UUIDs whose `afterAll` doesn't delete every child table, in FK-safe order, for every fixture tenant, can crash mid-cleanup and leave orphaned rows that a *later* spec file's `beforeAll` builds on top of.

**Container reuse across runs does not exist in this repository (TD62 Story 0, 2026-11-28).** Setting `TESTCONTAINERS_REUSE_ENABLE: 'true'` (which `pr-tests.yml` did until TD62 Story 2) does nothing: Testcontainers 12 reuses a container only when the code calls `.withReuse()` (`generic-container.js` checks `this.reuse`), no container in `apps` or `packages` does, and a GitHub-hosted runner is a fresh machine for every job anyway. Earlier text here (and in three spec comments and `valid-cpf.ts`) said a CI container carried one run's corruption into a later run; that path never existed. The rule below stands for the in-run path, and for the day anyone adds `.withReuse()`.

Extract one cleanup helper covering every fixture tenant in FK-safe order; call it both defensively at the top of `beforeAll` and as the entirety of `afterAll` (wrapped in `try/finally`).

**A spec that drives the real outbox sweep must claim only its own rows.** The sweep takes every unpublished row past the grace period, whichever spec wrote it, so an unscoped run would publish (through a fake bus) and mark rows another spec left behind. Build the relay over `ScopedTypeOrmOutboxRepository` (`apps/backend/src/test/infrastructure/scoped-typeorm-outbox.repository.ts`) with the set of row ids the spec owns: the real claim predicate still runs, and a foreign row is released again inside the same transaction. Use a batch size larger than the number of rows in the table, so a foreign row can never fill the batch and hide an owned one, and delete the tracked rows in `afterAll`. A capacity spec that inserts thousands of rows should also `ANALYZE` the tables it filled before a plan-sensitive assertion runs (see the `explainPlan` paragraph above).

**TD08 AUD-045 precedent, PR #484, 2026-09-16:** a 3-tenant fixture's `afterAll` only cleaned 2 tenants' child rows; the third's FK violation aborted cleanup, and orphaned rows then reached a later spec's content assertion. The write-up blamed a reused CI container, which TD62 Story 0 found cannot exist (above); the in-run path through the shared container is the one that can. It passed 3/3 locally and failed 2/2 on CI before the fix; the exact ordering was not re-derived.

**The mirror case: a table with no tenant to scope by (`billing.signup_registrations`, whose `tenant_id` is NULL until completion) must be cleaned by the spec's own rows only.** A teardown that deletes by a value other specs also use (a shared tax id, every row of a `source`, "rows created in the last N minutes") deletes another suite's rows when suites share a container or run in parallel. Track the ids the spec was handed back, or give each test a freshly generated unique key (a random Google `sub`, a generated tax id), and delete exactly those; assert on those ids, never on a table-wide count. M25-S09, PR #765 round 1: Codex raised the shared-CPF and recent-OPERATOR-row teardown as Important, and the repository spec had the same flaw.


## An E2E helper that picks a date N days ahead must navigate months until the day cell is visible

The shared calendar opens on the current month and has no `calendar-next-month` test id. A helper that clicks `[data-day="<iso>"] button` directly works only while the target date falls in the month on screen, so the suite stays green for most of the month and turns red the first time a CI run lands within N days of a month end (M23-S23, 2026-10-13: the recurring-reservation specs failed on 1 Nov, and the cause looked unrelated to the PR under test).

**Fix:** one shared helper (`pickCalendarDay` in `apps/web/e2e/helpers/recurring-schedule.ts`) clicks the next-month button until the cell is visible (a bounded loop, never unbounded), and every spec uses it. Match the button by an accessible name that accepts both shipped languages (`/^(Go to the Next Month|Ir para o próximo mês)$/`), because the name follows the calendar's locale. A spec never clicks a `data-day` cell directly. When a date-dependent E2E fails in CI but not on the author's machine, check the calendar date before anything else.

**The same applies to a helper that looks for a day with a bookable slot, not only a visible cell.** On the last evening of a month the month grid's only enabled day is today, with every slot already behind it, so a helper that tries only the days on screen fails on a date and nowhere else (M26-S20, 2026-11-30: the booking page's calendar-widget spec in `hotsite-editor.spec.ts`). `openFirstDayWithSlots(page, 'calendar-day')` in `apps/web/e2e/helpers/booking-form/flow.ts` moves the grid to the next month (bounded: three months) when no day in view lists a slot; the carousel needs nothing because it spans the month boundary itself. To prove such a branch without waiting for the date, force it once (make the helper ignore the first view's result), run the spec locally, and remove the change; never re-run CI hoping for a later date.

## An E2E test that computes "today" itself must match the app's own tenant-timezone computation, not the runner's system clock

**This app resolves "today" as `Intl.DateTimeFormat('en-CA', { timeZone: businessHours.timezone }).format(new Date())` (tenant-local, e.g. `America/Sao_Paulo`) — a naive UTC/local "today" (`new Date().toISOString().slice(0, 10)`, or a day-offset helper anchored to the runner's own clock) diverges from it for a real ~3-hour window every single day** (00:00–03:00 UTC, when UTC's calendar date is already a day ahead of São Paulo's). A fixture built on the wrong "today" doesn't fail loudly — it silently lands on a date the app itself doesn't consider "today," making any assertion about today-specific behavior (a scroll-to-now marker, a same-day badge, a cancellation-window boundary) meaningless rather than red.

**An assertion about "yesterday" must not assume the calendar draws a cell for it.** The calendar draws only the weeks of the displayed month, so on the first of a month that starts a week (2026-11-01 was a Sunday) yesterday has no cell and `toBeDisabled()` on it fails with "element(s) not found". Assert today's cell is enabled (which proves the calendar rendered), then require yesterday's cell to be disabled only if it is drawn (TD57-S07: `my-account-recurring-schedule-create.spec.ts` failed on exactly that day).

**Fix:** compute the fixture's date the exact same way the app under test does, not with a generic day-offset helper:

```ts
const tenantTodayKey = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
}).format(new Date());
```

**Confirmed empirically (TD44-S4, PR #516, 2026-09-26):** a new scroll-to-now E2E test used a generic `nextOpenDateKey(0)` helper (runner-clock "today") for its fixture; CI hit the divergent window twice before the fixture was switched to the tenant-timezone computation above.


## An E2E that needs a booking inside an hours-based window (cancel, reschedule) must not use a day offset — `daysAhead` counts weekdays

`parseDayOffset(daysAhead)` (`e2e/helpers/booking/slot-seed.ts`) skips Saturday and Sunday, because the seeded tenants are closed on Sunday and for part of Saturday, so `daysAhead: 1` means "the next weekday". From a Friday that is Monday, 60+ hours away, outside the 48h `cancellationWindowHours` and reschedule window. A spec asserting "inside the window" with `createFreshApprovedBooking(page, 1, …)` therefore passes Monday to Thursday and fails every Friday, Saturday and Sunday run, with nothing in the code under test to blame.

- **Inside a window measured in hours:** `createFreshApprovedBooking(page, 'soonest', …)`. `parseSoonestSlot` picks an open slot between one hour and 47 hours ahead, spread over every open slot of that window (not only the first day that has one: with a single slot left today the twelve retry seeds all landed on it and the fixture failed with a 409), including Saturday 08:00–14:00 (São Paulo), and throws when none fits instead of returning a start that makes the scenario assert nothing. `createFreshApprovedBooking` makes one attempt for `'soonest'`: a later open day is outside the window it exists for.
- **Outside the window:** a large weekday offset (the existing specs use 9 or more); no weekday can bring that one inside.
- `e2e/helpers/booking/slot-seed.spec.ts` sweeps every half hour of two weeks and pins the Friday-evening and Saturday-evening cases; run any new date helper the same way rather than on the day it was written. A date-dependent E2E that passes today proves nothing about tomorrow.

## An E2E helper that edits Billing rows with SQL must evict the tenant's cached access answer

Billing caches a tenant's subscription (the answer behind the access read) for up to 300 s, and a SQL write never evicts it; only `save()` does. Since M27-S21 the consumers of `TenantProvisioned` read that answer as soon as the subscription exists, so by the time a helper such as `removeFeatures` deletes plan rows, the full plan may already be cached and `expectFeatures` polls a stale answer until it times out (`billing-missing-feature.spec.ts`, found on the PR's first CI run and reproduced locally).

**Fix:** after any SQL edit of `billing.subscriptions` or `billing.subscription_items`, call `evictTenantAccessCache(tenantId)` (`apps/web/e2e/helpers/billing/suspension.ts`), which posts to the dev-only `POST /internal/dev/billing/tenants/:tenantId/evict-access` (`local` and `staging`, both operator keys, `404` in production; `docs/API_CONTRACTS.md`). Prefer an operator route that goes through `save()` when one exists; operator suspend is refused for an exempt tenant, which is why the plan-reduction helper uses the eviction route.

## An E2E fixture or assertion that depends on "what is bookable now" must trim to the clock and leave room — the availability read lists elapsed slots, and the last half hour of a day has nothing to spare

**The availability read lists the whole business day, including hours already behind the clock.** Staff and the alert sweep read the same endpoint, so it is deliberately not trimmed (`docs/BUSINESS_LOGIC_REFERENCE.md` § Booking — Booking Window). Booking a start at or before now is `422 BOOKING_SCHEDULED_IN_PAST`, and the public booking page hides slots before `now + minimum notice`. Four consequences, each of which failed CI for a different spec:

1. **A count compared with the page** (`toHaveCount(apiSlots.length)`) must come from the slots that start after now. `slotsOnDate()` in `apps/web/e2e/helpers/booking-form/flow.ts` already does this; a raw API list over-counts by every elapsed slot of today.
2. **A spec that books "the first slot" and then expects other slots for the same resource needs a day with room.** Booking blocks the slot's duration plus the service buffer, so in the last ~30 minutes before a service's final slot of the day the one slot left is also the last, everything else is already past, and the page shows none. `findFirstSlot()` therefore takes the first day with at least 8 upcoming slots and falls back to the roomiest day for a long multi-leg service that never lists that many.
3. **"The first enabled day in the strip" is not "a day with slots".** Today stays enabled after business hours with nothing left in it. Use `openFirstDayWithSlots()` (same file), which opens the first enabled day that actually lists a slot.
4. **These only reproduce with the real clock.** Moving only the helper's clock forward leaves the page's own clock behind, and the spec passes. When one fails in CI and not locally, download the run's `playwright-traces-<leg>` and `server-logs-<leg>` artifacts (one per CI leg; the server logs exist only for a failed leg; `docs/CI_TRAPS.md` § Playwright E2E flakiness that reproduces in CI but not locally): each failed test's `error-context.md` is the page snapshot, and `trace.zip`'s `*-trace.network` plus `resources/` hold the exact slot lists the page received (`docs/CI_TRAPS.md`).

5. **A spec that must book the very slot the guest's page picked cannot recompute it.** `findFirstSlot()` skips days with fewer than 8 upcoming slots (consequence 2) while the page opens the first day that lists any slot, so late in the day they name different days: the "other customer" books tomorrow, no conflict arises and the guest's booking succeeds. Derive the slot from the day the page opened, after the guest reached the confirmation step: `firstSlotOnDate(page, serviceId, await pickFirstSlot(guest.page), picks)` (`flow.ts`). Every E2E must pass at any hour of the day; a spec that only passes in the morning has two sources of "now" that disagree.

**Confirmed empirically (M23-S33, PRs #566 and #568, 2026-10-07):** 20+ specs failed in a run at 22:14 São Paulo time (today had nothing left), 7 more at about 10:30 (the helper picked elapsed slots), and 3 at 15:52 (the one remaining slot was consumed by the spec's own booking, leaving none for the same resource) — three facets of one dependency, none visible in a single run.

**Confirmed empirically (M23-S28, 2026-10-08):** four slot-conflict specs (`booking-chosen-resource`, `booking-journey-basket` ×2, `booking-submit-routing`) were green at about 10:00 São Paulo time and red from about 13:00, on `main` as well, until they used `firstSlotOnDate()`.

## An integration test never reads the developer's `.env` — build its config module with `testConfigModule()`

**Every backend integration app, and every spec that builds its own Nest module, uses `testConfigModule()`** (`apps/backend/src/test/utils/test-config-module.ts`): `ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true })`. Never a bare `ConfigModule.forRoot()` in test code. `process.env` is still merged, so what `integration-global-setup.ts` exports and what a spec sets itself keep working; only the gitignored `apps/backend/.env` is ignored.

**Why:** a bare `forRoot()` reads `apps/backend/.env` from the working directory. CI's fresh checkout has none, so a local run can differ from CI's in a way no test shows. It happened: Playwright's chatbot spec needs `CHATBOT_LLM_FAKE=true` in that file (named `CHATBOT_LLM_PROVIDER=fake` then; renamed in M26-S21), and the chatbot integration spec, which injects its own double under the `openrouter` registry key, then selected the app's built-in `FakeLlmAdapter` instead and failed 3 of 7, locally only (M23-S33 follow-up, PR #569, 2026-10-07).

**How to apply:** a new `*-integration-app.ts` helper, or an integration spec that builds its own module, imports the factory (a sibling of `testCacheModule()`). A value a spec needs goes into `process.env` in the spec or in the global setup, never into `.env`. The BFF's test code builds no `ConfigModule` today, so there is nothing equivalent to change there.

**Enforced:** `no-restricted-imports` in `apps/backend/eslint.config.js` bans importing `ConfigModule` from `@nestjs/config` in `src/test/**` and every `*.spec.ts`; `test-config-module.ts` is the one exemption. The *import* is banned, not a call shape, so an alias (`ConfigModule as CM`), a namespace import, a re-export and a computed or destructured call are all closed at once. A dynamic `import()` or `require()` is not covered.

## A fixed-time-slot booking fixture on a shared/reused tenant needs either a retry-on-conflict loop, or — check this first — no booking at all

**At least one tenant used across this repo's E2E suite (`lavacar-beloauto`) has a single degenerate LOCATION resource with no per-time-of-day capacity — any two bookings whose windows overlap at all conflict, regardless of which spec file created them.** Several specs already book "today" (`daysAhead: 0`) on this same tenant for legitimate reasons (cancellation-window edge cases), and this codebase has an established, repeated pattern for exactly this shape of problem: retry booking-creation across candidate day offsets/times on a `409`, rather than assuming a fixed slot is free (see `createUniqueScheduleBooking`, `createAuthenticatedBooking`, `createFreshApprovedBooking`). A new test that creates a booking at a fixed date+time with no retry logic will eventually collide with another spec's own fixture on the same tenant.

**Before reaching for that retry loop, check whether the feature under test actually needs a booking to exist at all.** The best fix is often to remove the fixture entirely, not to make its conflict-handling more robust.

**Confirmed empirically (TD44-S4, PR #516, 2026-09-26):** a new scroll-to-now E2E test created a real "today, 10:00" booking with no retry, which passed in isolation but later collided with an unrelated spec's own `daysAhead: 0` fixture on the same tenant, failing with `409 BOOKING_SLOT_UNAVAILABLE` on every attempt including the first. The booking turned out to be unnecessary — the feature being tested (a marker positioned from wall-clock time and business hours) renders unconditionally whether or not any booking exists on the viewed day. Removing the booking fixture removed the whole conflict class, rather than adding a matching retry-across-times loop to route around it.

**A booking that has to exist and has to start inside a short look-ahead is a third case, and a retry loop cannot rescue it.** The `'soonest'` slot (inside the next 47 hours, one hour short of the seeded tenants' 48-hour cancellation and reschedule window) leaves only a handful of candidates, and on a UTC Saturday only two: the tenant is closed on Sunday, so just the Saturday afternoon remains, and each booking blocks 90 minutes, so those two overlap and one booking takes both (`apps/web/e2e/helpers/booking/slot-seed.ts`, `openSoonestSlots`). Three specs booked it on the shared seeded service and whichever ran third got a `409 BOOKING_SLOT_UNAVAILABLE` on every candidate, in fixture setup before any page rendered, and only on the weekday the run fell on. When the candidate set is smaller than the number of specs competing for it, widening the retry changes nothing: book on a room and a 30-minute service of the booking's own and deactivate both in `finally`, which is what `createSoonestApprovedBookingInOwnRoom` does (the shared tenant's other specs then cannot take its slot). A run on a weekday hides the defect, and re-running the failed job after the Saturday window has passed would hide it too: reproduce it by running the competing specs in that window.

**Confirmed empirically (TD58-S07, 2026-11-07):** the third of `my-account-bookings`, `my-account-detail-cancel` and `my-account-reschedule` failed in CI on a Saturday morning; run locally in the same window, the first two passed and the third failed with the identical error, and after the change all three passed together.


## `scrollIntoView({ block: 'start' })` on a zero-height marker element is a fragile edge case for Playwright's `toBeInViewport()`

**A zero-height `<div>` scrolled with `block: 'start'` lands its top edge exactly on the viewport boundary — a fencepost case an "in viewport" intersection check can report as a 0 ratio, intermittently, even though the element genuinely exists in the DOM at the expected position.** This reproduces as CI flakiness that looks unrelated to the actual feature (the failure is "viewport ratio 0", not "element not found"), and won't necessarily reproduce locally on every run.

**Fix:** use `block: 'center'` instead of `'start'` for any zero-height (or otherwise boundary-hugging) scroll target — it clears the viewport edge entirely and, for a "scroll to this moment in time" feature, also better matches showing context on both sides rather than pinning the target to the very top.

**Confirmed empirically (TD44-S4, PR #516, 2026-09-26):** a scroll-to-now marker div using `scrollIntoView({ block: 'start' })` passed locally and in early CI rounds, then failed a later round with `toBeInViewport()` reporting a 0 ratio on the very first assertion. Switching to `block: 'center'` resolved it.


---

## A new table written from existing flows breaks fixtures in three ways the harness registration check does not cover — grep for them before the first full integration run

**When a story makes an existing flow start writing rows into a new table (an audit/history table written by every status change is the canonical case), three kinds of already-green integration fixtures fail, none of them reported by `architecture-check`'s `test-harness-registration` detector (which only covers the shared harness files, not a spec's own setup):**

1. **A spec with its own local `entities:` array.** A spec that builds its own `TypeOrmModule`/`DataSource` instead of using `createBookingIntegrationApp()` / `createTestDataSource()` lists its entities by hand. The new entity is missing, and TypeORM does not say so — `manager.insert(NewEntity, …)` fails with the unhelpful `TypeError: this.subQuery is not a function` (the class is treated as a subquery factory because it has no metadata). Grep `entities: \[` across `*.integration.spec.ts` for a spec that registers the parent entity (e.g. `BookingEntity`) but not the new one.
2. **A teardown that deletes the parent rows.** A `delete({ tenantId })` on the parent now violates the new table's composite foreign key. Delete the child rows first in every helper that deletes the parent — `afterEach`/`beforeEach` blocks *and* shared fixture helpers such as `src/test/utils/future-commitment-db-fixture.ts`. Same symmetric-teardown principle as the fixed-tenant-UUID rule above.
3. **A non-UUID or missing correlation id in test headers.** A `NOT NULL UUID` `correlation_id` column rejects `'test-correlation-id'`, and a spec that sends no `x-correlation-id` at all gets `null` (the real `CorrelationMiddleware` always substitutes a UUIDv7, but the test harness does not mount it). Use a real UUID in `actorHeaders()` and in any spec-local header helper.

**Cheapest check:** run the *full* integration project once before opening the PR, not just the specs for the touched context — in M23-S26 the failures were in `loyalty`, `notification` and `shared/outbox` specs far from the changed code, found only because the whole suite ran (76 suites).

---

## An E2E that seeds a recurring-schedule service needs one resource requirement, an explicit `AUTO_CONFIRM`, and a room of its own

**`POST /recurring-booking-schedules` refuses a service the seeded fixed service is not (`assertServiceEligible`), and answers `PENDING_APPROVAL` with no bookings when the approval mode is unset.** A plain `createService()` has no resource requirement and `defaultApprovalMode: null`, so a spec that only flips `recurrenceEligible` fails in two different, misleading ways. Seed it like this (`apps/web/e2e/helpers/recurring-schedule.ts` → `seedRecurrenceEligibleService`):

1. **Exactly one resource requirement, of a mode that matches the policy.** `resourceRequirements.length !== 1` is a `422` (`legged-or-bundled`); `RESOLVE_PER_OCCURRENCE` needs `AUTO_ANY` or `AUTO_FUNGIBLE_POOL`, `FIXED_ASSIGNMENT` needs `CUSTOMER_CHOICE`.
2. **`defaultApprovalMode: 'AUTO_CONFIRM'` in the same `setBookingPolicy` call.** `null` counts as manual, so the schedule is created `PENDING_APPROVAL` and no occurrence booking exists for the page under test to list.
3. **A room created for that one test.** Occurrences hold real slots; two specs recurring on the shared default pool answer each other `409`. A candidate-start-time loop in the creation helper covers the residual clash, and must break on any status that is not `409` and put the response body in its error — a bare status code hid the eligibility `422` above through a full CI round.

(M23-S12, 2026-10-10: four of five new scenarios failed in CI on the first two causes before a single page was exercised; the E2E had never run locally.)

---

## On a customer account or dashboard detail page every action exists twice — scope an E2E click to `action-pane-desktop`

**The action pane is rendered once for mobile (`action-pane-mobile`, `lg:hidden`) and once for desktop (`action-pane-desktop`, `hidden lg:block`), with identical `data-testid`s inside both.** At Playwright's default desktop viewport the mobile copy is `display: none`, so `getByTestId('…').first()` resolves to the hidden one and `click()` waits for visibility until it times out. Chain from the pane: `page.getByTestId('action-pane-desktop').getByTestId('end-schedule-confirm').click()` (as `my-account-detail-cancel.spec.ts` already does for the cancel button). A list that is rendered only once (an occurrence row's skip link) does not need this. A Vitest spec has the same two copies and fails with "found multiple elements": query through `within(screen.getByTestId('action-pane-desktop'))`, and use `action-pane-mobile` for the bar.

## An E2E that asserts a tenant-wide number (a sidebar badge, a total) races with parallel specs on the shared tenant — assert how it moved, not what it is

**The Reservas a resolver badge counts every open entry of the tenant, and other specs in the same run raise and close entries on that tenant.** An exact `toHaveText(String(openBefore))` before and `openBefore - 2` after passes alone and flakes in CI. Assert a bound the spec itself guarantees: `>= 2` before, and `<= openBefore - 2` after (`expect.poll` with a helper that reads the badge, 0 when it is hidden). Find the spec's own rows by a name it created (a fresh room name), never by position or total. A helper that leaves rows behind must clean them up: `seedWorklistEntries().cleanup()` cancels the bookings still active on the shared rooms before deactivating them, so entries do not pile up on the tenant.

Related: when the point of the spec is that a *cache* is refreshed, navigate client-side (see `docs/ENGINEERING_RULES_FRONTEND.md` § A mutation that changes server state owned by another feature must invalidate that feature's query keys).

## A flaky E2E is a race to find, never a check to re-run — and a conflict retry must widen its search

**A red E2E that passes on re-run is a defect in the spec, the helper or the app. Do not re-run it to get green; find the race and remove it.** One CI failure is enough to act: reproduce it locally first (`docs/TESTING_STRATEGY.md` § Running Playwright locally), where a run is minutes instead of a CI round. Four races from TD57-S14 (PR #715, 2026-11) cover most of what a shared tenant throws at a spec:

1. **A conflict retry that repeats itself is not a retry.** `createAuthenticatedBooking` retried only the same day, over a hashed slot order that repeated, so every attempt hit the same occupied slots. A retry must enlarge what it searches: try every candidate slot once, then walk to the next weekdays (`bookingCandidates`, `DAYS_WALKED`). This extends the fixed-slot rule above.
2. **A UI marker is not proof that a server effect finished.** The loyalty helper waited on `booking-loyalty-points-active`, a test id already on the complete page, so the next `goto` aborted the in-flight `PATCH /bookings/:id/complete`; both bookings stayed `APPROVED` and no `BookingCompleted` was published. After a mutation, wait for its response (`page.waitForResponse` on method and URL, started before the click). When the point of the spec is an async effect (outbox, Pub/Sub, a handler such as loyalty points), also poll for the effect itself (`waitForEarnedPoints`, `waitForRedemption`) before navigating away. Publishing a hotsite is the same: wait for the `POST /tenants/hotsite/publish` response.
3. **An assertion on a capped or paginated list needs a tenant nobody else writes into.** The team page shows the first 100 members, and booking specs invite a staff member per STAFF resource and never remove them, so on `lavacar-beloauto` the list was full and a member created by `team-manage` was not on it. Specs that assert on such a list use `equipe-e2e` (`admin@equipe-e2e.com.br`, seeded by `seedTeamTenant` in `seed.ts`, idempotent in both seed paths). Only the "sole active manager" case stays on `autospa-premium`, because it needs a tenant whose manager count it controls. A new tenant with its own manager is a normal answer to shared-tenant interference; add it to the seed and to the README tenant table.
4. **A recurring term holds its resource on every day it covers.** A weekday schedule holds the tenant's single LOCATION all week, so a term that overlapped the near-term one-off bookings of other specs failed with "no start time was accepted". Recurring specs start their terms 14 weeks out, a multiple of seven so the weekday stays the one the spec names (`termDate()`, `TERM_SHIFT_DAYS`, `DEFAULT_TERM_STARTS_IN` in `helpers/recurring-schedule.ts`). A case that is about a date near today (ending soon, yesterday) keeps `tenantDate()`.
5. **A click right after a dnd-kit drop is swallowed, and nothing in the page says so.** `@dnd-kit/core` adds a capture-phase `click` listener when a drag starts and removes it 50 ms after the drop (`AbstractPointerSensor.detach`, `core.esm.js` about lines 1479 and 1506 in 6.3.1), to stop the drop from counting as a click on the handle. A person cannot click that fast; Playwright can. In `hotsite-editor.spec.ts` the "dragging a module above another" test clicked Publicar 30 ms after `mouse.up()`: the click ran (20 ms, element visible and enabled), the handler never started, no request was sent for the 30 s the test waited, and it failed about one run in three, always passing on retry (TD59-S03, runs 1, 4, 9 and 12). Any E2E that acts after a drag awaits `waitForDragToSettle(page)` (`e2e/helpers/hotsite/`) first: a 50 ms timer set from the page after the drop, which fires after the sensor's own timer because timers fire in the order they were set, so it waits for "the drag has ended" and not for a guessed duration. The symptom to recognise is a `waitForResponse` timeout with the click logged as done: read the trace's network log for whether the request exists (`docs/CI_TRAPS.md` § Playwright E2E flakiness that reproduces in CI but not locally).

---

## An E2E that navigates to the public booking page goes through `gotoBookingPage()` — a bare `goto()` races with the streamed second copy of the wizard

The booking page wraps its form in a Suspense boundary, so for a moment after `load` the hidden streaming segment (`<div hidden id="S:0">`) holds a second copy of the wizard beside the visible one, until React swaps it in. Playwright's strict mode throws at once on a locator that matches both (`strict mode violation: getByTestId('step-service-selection') resolved to 2 elements`), so the same spec passes or fails with the runner's speed. The page is fine; the test looked too early. Navigate with `gotoBookingPage(page, path)` (`apps/web/e2e/helpers/booking-form/goto.ts`), which waits until no hidden streaming segment is left. Do not paper over it with `.first()` or a retry: that hides a second element that should not be there. The first failure is in the trace's frame snapshot (look for `div#S:0[hidden]` next to the wizard), not in the error text.

## Concurrency tests — a tenant per scenario, deterministic first, and a test that passes without the lock is not coverage

Where the strategy lives: `docs/TESTING_STRATEGY.md` § Concurrency Tests; the lock-to-test map: `docs/LOCK_CATALOG.md` § 3.1. The rules a new concurrency test follows:

- **A tenant of its own per scenario** (`createLockRaceWorld`: fresh tenant id, tenant row, two rooms, one service). Nothing is shared, so a failing scenario leaves nothing another test can trip over and no cleanup is needed on a reused database (the staff race test failed once on rows left by an earlier run). The tenant row is required: the events these flows publish are handled by listeners that read the tenant's settings.
- **Prefer the deterministic lock contract to a race.** Hold the lock (`holdTransaction`, `holdResourceLocks`), start the operation, `Promise.race` the blocked-lock probe against the operation finishing (so a missing lock fails with a clear message instead of a timeout), assert it has not finished, release in a `finally`, then assert the result. Use a race loop only to check an invariant a contract test cannot, with 3 to 6 rounds, a fresh world per round, and `expectNoDeadlock`.
- **Scope the blocked-lock probe.** `waitForBlockedLock(ds, kind, since)` counts only sessions that began waiting after `since` (`databaseNow`), so a waiter left over from another test can never satisfy it. When the contenders hit the same table, match the holder instead: the holder reports its own backend pid right after it takes the lock (`SELECT pg_backend_pid()` on the transaction's connection) and the probe waits for a backend whose `pg_blocking_pids` contains that pid. A text filter on the table name can be satisfied by an unrelated waiter on another row (TD60-S00, `loyalty-balance-lock.integration.spec.ts`, helpers `releaseOnceParked` and `waitForParkedBehind`).
- **Mutation-check every new test.** Remove or bypass the lock in the production code (keep the variable used, or the file will not compile and "0 tests ran" looks like a pass), run the test, confirm it fails, and revert in a separate step. Two tests this story first wrote passed without the lock: the service-row "waits" test (a held `FOR UPDATE` blocks the writer's own `UPDATE` anyway) and the two-request HTTP race for the last manager (the requests never overlapped). Both were dropped or replaced; a test that passes either way gives false assurance. **When the writer's own `UPDATE` would block on the held row anyway, a "blocked until released" assertion cannot tell the lock from the row lock.** Use the shape that fails without the lock: hold the transaction, let a second writer *commit* a change to the locked row while the operation is parked, release, and assert the operation acted on the committed state (on an aggregate saved with an optimistic `version`, a missing lock surfaces as the stale-version error). The first B-C1 test of the revived-charge replacement passed with the lock removed until it was rewritten this way (`apply-charge-fact.service.alignment.integration.spec.ts`).
- **When a row is created by an `INSERT ... ON CONFLICT` and then locked, mutation-check the lock itself, on a row that already exists.** The creating `INSERT` already orders the first deliveries, so removing `FOR UPDATE` leaves a first-delivery test green (M27-S04 `P-K1`: the lock removal failed no test until a case with three concurrent deliveries on an existing row was added). Remove each primitive in turn and confirm a test fails for each.
- **Coordinate concurrent steps on promises the code under test resolves, never on `setTimeout`.** A gate the work callback opens (it started, it saved, it was turned away) makes the order deterministic; a sleep passes on a fast machine and flakes on a loaded CI runner. A test that depends on which delivery arrives first asserts the outcome set (one holder, two `BUSY`), not which one.
- **Never feed `it.each` a tuple row shorter than the callback's parameter list.** Jest then passes `done` as the extra argument and the test waits for a callback that never comes, failing only when its timeout runs out (nine scenarios, nine minutes). Map each row to an object: `it.each(rows.map(([name, prepare]) => ({ name, prepare })))('$name', async ({ prepare }) => …)`.
- **A test that holds a lock must not make the waiter wait more than 2s**, because every transaction now fails with `TransactionContentionError` after `DB_LOCK_TIMEOUT_MS` (M23-S49). The contract tests release as soon as the blocked-lock probe sees the waiter; a test that means to outlast the timeout asserts that error instead (`run-in-new-transaction.integration.spec.ts`). To prove a pooled connection does not carry the timeout, use a `DataSource` with `extra: { max: 1 }`.
- **A shared / exclusive advisory lock needs the outcome test, not only the order test.** The shared holder runs the real guard and saves a real row in its transaction; the exclusive side takes the lock and counts, and the test asserts the count sees the row after the release. Mutation-check it by removing the shared lock from the guard, and again by making the shared mode exclusive (the two-bookings-never-wait test then fails). `waitForBlockedLock(ds, 'advisory', since)` works for both modes.
- **Bound an integration run when iterating** with a short limit (`IKARO_LOCK_TIMEOUT=240 pnpm local:int backend <file>`), so a hang costs seconds.
- **A spec that builds its own TypeORM entity list** must include every entity the code under test now reads. `outbox-full-topology` returned 500 on approve until `FutureCommitmentExceptionEntity` was added, because approve began reading the booking's open worklist entries.

## A test of a dialog's exit uses the real dialog and a held animation: a mocked sheet cannot see the defect

jsdom runs no animation, so Radix unmounts a closing dialog at once and a spec passes whether or not the caller cut the exit (`docs/ENGINEERING_RULES_FRONTEND.md` § A dialog plays its exit only while its component stays rendered). A spec that mocks the sheets proves only that a closed replacement exists.

**How:** render the real component (the real sheets), and hold the exit with `holdDialogExit()` and `finishDialogExit(element)` from `apps/web/shared/lib/dialog/dialog-exit.fixture.ts` (the first fakes the computed animation from the element's `data-state`, the second ends it). Open the dialog, take its element, re-render with the change that closes it (a cleared target, an empty list, a failed refresh, a switched view), then assert in this order: `screen.getByRole('dialog')` **is the same element** as before, it has `data-state="closed"`, and after `finishDialogExit` it is gone. Restore the fake in `finally`.
- One case per return path of the component, not one for the main path (`BookingDecisionPanel.exit.spec.tsx` loops the empty and refresh-failed returns).
- A dialog that stays mounted keeps its state: add failure, close, finish exit, reopen for another target, and assert the old error is gone (`schedule/RemoveDialogs.exit.spec.tsx`).
- Before trusting the test, restore the old shape (the early `return sheets`, the missing `key`) and watch it fail.

---

## An E2E assertion that a panel is closed checks the `inert` attribute — a closed sheet that only fades is still "visible" to Playwright

**A panel that closes by fading and sets `inert` stays in the layout at zero opacity.** (The dashboard's `MoreSheet` was one until it became a `ui/dialog`; a dialog is absent from the page once its exit ends, so assert absence for it, and this rule still holds for any other fading panel.) Playwright's `toBeHidden()` and `not.toBeVisible()` treat an element with `opacity: 0` as visible, so they fail on a panel that really is closed, and a `toBeVisible()` on it can pass while it is closed.

**Fix:** assert `await expect(panel).toHaveAttribute('inert', '')` for closed (and `not.toHaveAttribute('inert')` for open); assert what the user can reach (a link inside it, focus) rather than its paint. Found in TD75 Story 5, where the first MoreSheet step failed on `toBeHidden()` after the sheet had closed.

---

## A test of URL composition uses a base URL shaped like the deployed one and different from the local default

A URL that is composed from configuration (a public host, a bucket) is correct only if the test configures it the way a deployed environment does. Local and CI shared one convention (a bucket-inclusive value) that the web's resolver relied on and Terraform did not provide, so every unit test and E2E passed while staging showed broken images (TD56-S07, 2026-10-25).

- Give the test double or the config a base URL that **differs from the local default** in host, in path shape and in whether it carries the bucket (`https://img.example.test/public-bucket`), and assert the whole composed URL, not a suffix.
- A test that passes only because local and CI agree proves nothing about a deployed environment. Where a value can be wrong only after deploy, add an E2E assertion on the real result (an `<img>` with `naturalWidth > 0` and a `src` on the backend-resolved host) instead of on the input.
- Trace how the consumer composes an app-consumed environment variable before you wire its value (`infra/terraform/README.md` § Gotchas).

## A unit test pins a rule on fixtures — it never lints or scans the real tree, because `pnpm lint` and the detectors already do

**A spec that reads every real file of a folder and runs the full production ESLint config over each one takes seconds locally and more than the default 10 s under CI coverage, so it passes on a developer's machine and times out in the pipeline.** The TD58-S14 guard spec had a "holds for the real files" case that did this: 12.6 s in CI against a 10 s limit, while `pnpm lint` (a CI job of its own) already enforces the same rule over the same tree on every PR.

- Pin a lint rule with a spec that runs the real config over small fixtures at realistic paths (`new Linter(...).verify(source, productionConfig, 'features/booking/hooks/example.ts')`): the flagging shapes, the allowed shapes, the exempt paths, and a mutation check that breaks the rule and watches the matching cases fail.
- Leave whole-tree enforcement to `pnpm lint` or an `architecture-check` detector; a unit test that re-scans the tree duplicates it at the cost of a slow, machine-dependent case.
- A test that is slow only in CI is fixed by making it cheaper or removing the duplicate, not by raising its timeout.

## Billing provider tests — a forgiving fake, a real clock or a shared contract gap each hide a money bug

> **PARTLY BUILT** (Billing milestone): `BillingProviderPort`, `FakeBillingProvider` and the contract suite exist since M25-S14; the sandbox leg of the suite and the Asaas adapter are M26. The strategy and the environment matrix are in `docs/TESTING_STRATEGY.md` § Testing the billing provider — fake, sandbox, contract suite and clock; this section is only the writing-time traps.

- **The fake must reproduce the provider's verified quirks, not an idealised flow.** If `FakeBillingProvider` emitted one clean "paid" event for every method, a handler that waits for `CONFIRMED` would pass every test and lock out every Pix payer in production (the verified per-method event sequences are in `docs/TESTING_STRATEGY.md` § Testing the billing provider — fake, sandbox, contract suite and clock). Every webhook handler spec drives the duplicate, delayed and out-of-order variants, not just the happy path.
- **Never stub `BillingProviderPort` with `jest.fn()`.** Use the fake double (`FakeBillingProvider` is also a real adapter wired in `local`). `no-jest-fn-for-repository-or-port` recognises a port by an `I…Port` name or a `/ports/` path, so declare the interface under `application/ports/`; it does not inspect `Test.createTestingModule(...).overrideProvider(...).useValue(...)`, so there the fake is a convention you keep by hand. A spec that needs a provider failure asks the fake to fail the next call.
- **Every Billing date decision reads `IClock`.** A spec that sets `Date.now()` or a hard-coded calendar date passes today and fails on the wrong day (the shared-builder date rule above applies: compute dates relative to the injected clock). Trial end, due date, grace and purge age are tenant-local midnights in `subscriptions.timezone`; assert at least one non-UTC zone.
- **A unit spec that builds a tenant-local date near "today" freezes `Date`, and only `Date`.** `jest.useFakeTimers({ now, doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })` with `jest.useRealTimers()` in `afterEach`: the cap or date is built and read at the same instant, so the test cannot cross tenant-local midnight between them. Building the date from the tenant-local day alone does not remove that race.
- **Stubbing `EntityManager` in a TypeORM adapter unit spec** is a one-method stub cast once (`{ query: jest.fn() } as unknown as EntityManager`), the repo-wide boundary (about twenty specs). Write a one-line rationale at the cast: CodeRabbit's "No Workarounds" pre-merge check flags a new `as unknown as` that has none, and Codex then rates it Critical. The behavior itself is proven against real Postgres by the adapter's integration spec.
- **A test double for a read-only port is read-only too.** `FixedClock` implements only `now()`, frozen at the instant it is built; a spec that needs time to move uses the in-memory `IDevClockControl` double, never an `advance`/`set` on the clock double.
- **A change to the port's behaviour changes the contract suite first.** The same suite runs against the fake (every PR) and the sandboxes (weekly); adding an assertion only on the fake side defeats the proof that the swap is safe.
- **A concurrency spec for the subscription row lock** uses the pattern in § Concurrency tests — a tenant per scenario, deterministic first, and a test that fails without the lock (`docs/LOCK_CATALOG.md` B-R1). In M25 that test is two concurrent `findByTenantIdForUpdate()` callers serialising; the payment-versus-status-sweep race (the paid state wins) is covered by `sweep-one-subscription.use-case.integration` (M26-S06).

## A wrapper that renders its overlay from an effect: the spec waits for it, never reads it synchronously

`PreviewSelectionWrapper` adds the selection overlay after a `MutationObserver` effect has seen the wrapped module render an element, a tick after the module's own content is in the document. A spec that finds the module (`getByRole('link')`) and then reads the overlay with `getByTestId` passes on a quiet machine and fails in CI under load. Use `await screen.findByTestId(...)` or `waitFor`, and run the file three times before pushing (M26-S34).

## A registry is tested by looping it, not by naming its entries — and "one shared read per render" needs a stand-in for React's `cache`

When a rule is "every entry of this data map behaves the same" (every gated hotsite module is locked and omitted, every customer feature has a tab it hides, every button target is kept or dropped by its section's feature), write one table-driven spec over the registry itself (`describe.each` or `it.each` over `Object.entries(REGISTRY)`), not one hand-written case per entry. A new entry is then covered the moment it exists, and a feature added without deciding its surfaces fails a test: `apps/web/shared/lib/billing/feature-surfaces.contract.spec.ts` (every `FEATURE_KEYS` entry owns a surface or is declared in an explicit allow-list) and the module-filtering block of `get-hotsite-manifest.use-case.spec.ts` (a fixture per gated module type, asserted equal to the map's keys) are the models. Derive the expected set from the registry in the assertion, and pin the key set against its source of truth (the schema's options, the type union) so a new target cannot be missed.

- **Prove a read is shared inside one render with a memoising stand-in for `cache`.** React's `cache` only memoises during a server render, so under Vitest it is a plain call and two readers of one request look the same as one. Mock `react` with a `cache` that memoises by arguments in a per-file store, reset it in `beforeEach` (and between two phases of one test that reuse the same argument), and assert a single `bffServerFetch` call (`apps/web/shared/lib/billing/access.server.spec.ts`).
- **Pin the negative guarantee on the registry's neighbours.** A contract spec that only loops the entries misses the case the registry must not change: assert the unchanged output for a tenant with every feature (the very same object back) next to the dropped cases.
- **A rule that every page of a folder decides its feature is tested by scanning the folder, and the scan is shown to fail.** Pages are E2E-only, so a page that forgets its guard has no unit test of its own. A node-env spec lists the folder's `page.tsx` files (`readdirSync`, as `feature-registry.spec.ts` does for the dashboard), requires each to be in a table or declared to have no feature, and reads the page source for the guard call it must make (`customer-pages.contract.spec.ts`, `hotsite-pages.contract.spec.ts`). Remove one guard call and one table row once before the PR and record that the spec failed; a scan that never failed proves nothing. Keep the table in the spec when no code reads it at runtime.
- **A large parallel Vitest run can time out an unrelated spec under load** (`HotsiteEditor.spec.tsx`'s preview wait, the settings hours specs). Re-run the failing file alone before investigating; a failure that also reproduces at the base commit is not yours.

Real incident: M25-S31a, 2026-11-17 (the first reader pair made two backend requests per render and no spec could tell, because `cache` was a no-op in the test).

## An "it was not published / not stored" assertion must read the sink the code writes — and be shown to fail once

A zero-length assertion passes for the wrong reason as easily as the right one. The M27-S03b fence test asserted that no `ChargeIssued` existed by running `SELECT 1 FROM shared.outbox …`, but the billing sweep world publishes through `InMemoryOutboxPublisher`, so that table is never written and the assertion could not fail; it survived review until the positive version of the same check (`expected 1, received 0`) exposed it in M27-S03d.

- **Read the same sink the world wires**: `world.outbox.published` for an in-memory outbox, the `shared.outbox` table only where the real `TypeOrmOutboxPublisher` is wired. Check how the world constructs the publisher before writing the query.
- **Show the assertion can fail**: before trusting an absence check, run it once against a case where the thing is present (or delete the production line and see it go red). A "no X happened" test with no matching "X happens" test beside it is the shape that hides this.
- Same trap for any "nothing was written" check on a table, a file or a queue the test setup replaces with a fake.
- **An E2E cannot assert an absence for asynchronous work that leaves nothing the runner can read.** A cron route returns once its trigger is published, not once the job has consumed it (`docs/API_CONTRACTS.md`, the cron routes), and a run that finds nothing writes no row, so "the sweep did nothing" asserted after the call passes whether the run finished, never started or never will. Pin the negative where the run is observable (a use-case spec for its outcome, a selector spec for who is selected), and let the E2E assert the positive side from stored timestamps, for example that a warning mark is stamped no earlier than day 83. M27-S24: the day-82 sweep boundary.

## A web spec that joins by `requirementId` gives both sides the same id — `requirementOf` mints a fresh one on every call

`requirementOf` and `choiceRequirement` (`apps/web/requirement-test-utils.ts`, re-exported from `test-utils.tsx`) return a requirement with a new generated `requirementId` each time, which is right for a spec that only needs a valid one. A spec whose code joins two things by that id (a leg's requirement to its options entry, a pick to its requirement, an assignment to its row) must set the same id on both, for example `{ ...choiceRequirement('STAFF'), requirementId: 'requirement-1' }` beside an options entry named `requirement-1`; otherwise the join finds nothing and the test fails with an empty result, far from its cause. After changing a join to use the id, run the whole `apps/web` suite: the specs that fail are the fixtures that never agreed.

Real incident: TD72-S07, round 3: `BookingForm.s11b.spec.tsx` failed in CI after `basket-lines.ts` joined legs by id, because its leg fixtures and options entries carried unrelated ids; the same fixture mismatch had just been fixed in `basket-lines.spec.ts`, and only the model folder had been run locally.
