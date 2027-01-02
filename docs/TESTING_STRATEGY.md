# Testing Strategy - Ikaro

> **When to load:** writing or reviewing tests: the pyramid, domain, application, integration, contract and E2E layers, test data builders, the mandatory tenant-isolation and integration-app-helper patterns, concurrency tests, apps/web testing infrastructure (Vitest, axe, per-component coverage), parallelism and CI quality gates; rules learned from failures are in `docs/ENGINEERING_RULES_TESTING.md`, CI failure causes in `docs/CI_TRAPS.md`; the partly built Billing provider strategy (fake, sandbox, contract suite, injectable clock) is in § Testing the billing provider.
> **Tags:** testing

## Philosophy

Tests in Ikaro are **executable specifications**. Each test proves that a specific piece of behaviour from `docs/USE_CASES.md` works — not just that code runs. An AI agent implementing any UC must write tests first (TDD) and must be able to run them locally before pushing.

**Three non-negotiable rules:**
1. Every UC must have a unit test, an integration test, and a tenant-isolation test. A data-only migration is the one exception: it gets no integration spec; verify it against real data in a real environment and record the result in the story (`docs/ENGINEERING_RULES_TESTING.md` § Migration specs).
2. Tests are co-located with source: `booking.spec.ts` lives next to `booking.aggregate.ts`.
3. No `.skip()`, `.only()`, or `setTimeout()` in any test file — CI blocks the merge. `.skip()`/`.only()` are CI-enforced via ESLint (`jest/no-disabled-tests`/`jest/no-focused-tests`, `vitest/no-disabled-tests`/`vitest/no-focused-tests`, TD37-S15); `setTimeout` in a test body has no dedicated detector yet.
4. **A new or changed Playwright spec must actually be run** (`pnpm local:e2e <spec>`) against the real stack before it's considered done. Inspecting rendered HTML with `curl` or reasoning from the source code is not a substitute — it cannot catch wrong-page selectors, timezone-parsing mismatches, or formatting differences (e.g. capitalization) that only show up when the real browser renders the real app. TD02-S09's `localization.spec.ts` shipped with 3 such bugs that only surfaced once the suite was actually executed.

---

## Tools

| Layer | Tool | Why |
|---|---|---|
| Backend unit + integration | **Jest** | NestJS default, excellent DI mocking, mature |
| Frontend unit + component | **Vitest** | Faster than Jest, native ESM, Vite-native |
| Frontend components | **React Testing Library** | Tests behaviour, not implementation |
| HTTP integration | **Supertest** | NestJS-native HTTP testing |
| Real DB / Pub/Sub | **Testcontainers** | One shared ephemeral Postgres container per Jest invocation (started in `globalSetup`); isolation is per-tenant UUID |
| API contract | **Spectral** *(planned — not implemented)* | OpenAPI linting — validates spec consistency in CI |
| E2E | **Playwright** | Full browser automation, cross-context flows |
| In-memory fakes | **Manual** | Hand-written in-memory adapters (see §In-Memory Adapters) |
| Frontend API mocking | **`vi.spyOn(globalThis, 'fetch')` / `vi.mock()`** | Vitest stubs for BFF calls (MSW is not used in `apps/web`) |

**Running Jest by hand — two traps.** `jest --selectProjects unit <path>` reads `<path>` as another project name and runs the whole suite; filter with `--testPathPatterns <regex>` (for example `--testPathPatterns 'shared/application/jobs'`). Run the backend unit suite through `pnpm --filter @ikaro/backend test:unit`: a raw `jest` run lacks the `--max-old-space-size` setting and dies with `JavaScript heap out of memory` (`docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit).

---

## The Testing Pyramid

```
              ▲
             /E2E\          Playwright — one test per user flow, only what a browser must prove
            /─────\
           / Contr.\        Spectral — OpenAPI spec validation
          /─────────\
         /Integration\      Jest + Testcontainers — real Postgres (+ fake-gcs-server); in-memory event bus
        /─────────────\
       /  Application  \    Jest + in-memory adapters — use case logic
      /─────────────────\
     /   Domain (Unit)   \  Jest — pure TypeScript, zero dependencies
    /─────────────────────\
```

**Coverage target:** ≥ 80% on **changed code** (differential — measured by SonarCloud on PRs). Each app also enforces a global floor in its own Jest/Vitest config (`apps/backend/jest.config.ts`, `apps/bff/jest.config.ts`, `apps/web/vitest.config.ts`). Fast layers (domain, application) carry most of the coverage; slow layers (integration, E2E) prove the wiring.

---

## Layer 1 — Domain Tests (Pure Unit)

**Scope:** Entities, value objects, aggregates, domain services inside `domain/`.

**Rules:**
- Zero framework imports (`@nestjs/*`, `typeorm`, etc.).
- Zero mocks. Domain logic takes plain objects in, returns plain objects or domain events out.
- Every valid and invalid state machine transition must have its own test.
- Tests run in milliseconds. If a domain test is slow, something is wrong.

**File location:** `<file>.spec.ts` co-located with `<file>.ts`.

### Naming convention
```
describe('<ClassName> / <methodName>()')
  it('should <expected behaviour> when <precondition>')
  it('should throw <ErrorType> when <invalid precondition>')
```

> **Illustrative shorthand:** the snippets below use `BookingFactory`, `booking.approveBooking(id)`, `InvalidStateTransitionError`, `NotFoundError` and `Booking.requestBooking(actor, slot, ...)`. None exist as written. Real equivalents: `BookingBuilder` (`src/test/builders/booking/`), `booking.approve(actor, correlationId, scheduledAt?)`, `InvalidBookingTransitionError` and the `Booking*Error` classes in `contexts/booking/domain/errors/`, `Booking.requestBooking(input)` — see `booking.aggregate.ts`. Keep the shape, not the names. The use-case construction in these snippets (`new ApproveBookingUseCase(bookingRepo, eventBus)`, `new RescheduleBookingUseCase(bookingRepo, eventBus)`) is shorthand too: a real use case takes its repository ports, `TRANSACTION_MANAGER` and its domain services in its constructor and never receives an event bus (aggregates raise events, and the repository `save()` drains them into the outbox), so assert on the published events through the integration app's bus or on the aggregate's drained events, and build the use case the way the existing spec next to it does.

### Example — Booking aggregate state machine
```typescript
// src/contexts/booking/domain/booking.spec.ts

describe('Booking / approveBooking()', () => {
  it('should transition PENDING to APPROVED and emit BookingApproved', () => {
    const booking = BookingFactory.pending({ tenantId: TENANT_A_ID });

    booking.approveBooking(STAFF_ID);

    expect(booking.status).toBe(BookingStatus.APPROVED);
    expect(booking.approvedBy).toBe(STAFF_ID);
    expect(booking.domainEvents).toContainEqual(
      expect.objectContaining({ eventName: 'BookingApproved', tenantId: TENANT_A_ID }),
    );
  });

  it('should transition INFO_REQUESTED to APPROVED', () => {
    const booking = BookingFactory.infoRequested({ tenantId: TENANT_A_ID });
    booking.approveBooking(STAFF_ID);
    expect(booking.status).toBe(BookingStatus.APPROVED);
  });

  it('should throw InvalidStateTransitionError when booking is APPROVED', () => {
    const booking = BookingFactory.approved({ tenantId: TENANT_A_ID });
    expect(() => booking.approveBooking(STAFF_ID))
      .toThrow(InvalidStateTransitionError);
  });

  it('should throw InvalidStateTransitionError when booking is COMPLETED', () => {
    const booking = BookingFactory.completed({ tenantId: TENANT_A_ID });
    expect(() => booking.approveBooking(STAFF_ID))
      .toThrow(InvalidStateTransitionError);
  });
});

// State machine coverage matrix — every transition must be tested
describe('Booking state machine', () => {
  const validTransitions = [
    { from: 'PENDING',        action: 'approve',          to: 'APPROVED' },
    { from: 'PENDING',        action: 'reject',           to: 'REJECTED' },
    { from: 'PENDING',        action: 'requestInfo',      to: 'INFO_REQUESTED' },
    { from: 'PENDING',        action: 'cancel',           to: 'CANCELLED' },
    { from: 'INFO_REQUESTED', action: 'submitInfo',       to: 'PENDING' },
    { from: 'INFO_REQUESTED', action: 'approve',          to: 'APPROVED' },
    { from: 'INFO_REQUESTED', action: 'reject',           to: 'REJECTED' },
    { from: 'INFO_REQUESTED', action: 'cancel',           to: 'CANCELLED' },
    { from: 'APPROVED',       action: 'complete',         to: 'COMPLETED' },
    { from: 'APPROVED',       action: 'cancel',           to: 'CANCELLED' },
    { from: 'APPROVED',       action: 'markNoShow',       to: 'NO_SHOW' },   // after the appointment ends
    { from: 'NO_SHOW',        action: 'correctNoShow',    to: 'COMPLETED' }, // manager only
  ];

  test.each(validTransitions)(
    'valid: $from → $to via $action',
    ({ from, action, to }) => {
      const booking = BookingFactory.withStatus(from as BookingStatus);
      (booking as any)[action + 'Booking']?.(/* minimal args */);
      expect(booking.status).toBe(to);
    },
  );

  const terminalStates = ['COMPLETED', 'REJECTED', 'CANCELLED']; // NO_SHOW is excluded: a manager can correct it to COMPLETED
  test.each(terminalStates)(
    'terminal: %s cannot transition to any state',
    (state) => {
      const booking = BookingFactory.withStatus(state as BookingStatus);
      expect(() => booking.approveBooking(STAFF_ID)).toThrow(InvalidStateTransitionError);
      expect(() => booking.cancelBooking(STAFF_ID)).toThrow(InvalidStateTransitionError);
    },
  );
});
```

### Example — Booking aggregate invariants
```typescript
describe('Booking / requestBooking()', () => {
  it('should throw MissingPickupAddressError when a pickup service is selected without an address', () => {
    const pickupService = ServiceFactory.withPickup();
    expect(() =>
      Booking.requestBooking(GUEST_ACTOR, SLOT, [pickupService], undefined /* no address */),
    ).toThrow(MissingPickupAddressError);
  });

  it('should snapshot service price into BookingLine at request time', () => {
    const service = ServiceFactory.create({ price: Money.of(100, 'BRL') });
    const booking = Booking.requestBooking(GUEST_ACTOR, SLOT, [service], null);
    expect(booking.lines[0].priceAtBooking).toEqual(Money.of(100, 'BRL'));
  });
});
```

---

## Layer 2 — Application Tests (Use Case + In-Memory Adapters)

**Scope:** Use cases in `application/use-cases/`. Tests the orchestration logic with all external ports replaced by in-memory fakes.

**Rules:**
- No real database, no real Pub/Sub. All ports are in-memory implementations.
- Every use case test MUST include a **tenant isolation assertion** (attempt access as wrong tenant → expect `NotFoundError` or `ForbiddenError`).
- Tests run in milliseconds.

### In-Memory Adapters

In-memory adapters live in `src/test/infrastructure/` (ports and shared infrastructure) and `src/test/repositories/<context>/` (repositories), and implement the same port interfaces as real adapters:

```typescript
// src/test/repositories/booking/in-memory-booking.repository.ts
export class InMemoryBookingRepository implements IBookingRepository {
  private store = new Map<string, Booking>();

  async save(booking: Booking): Promise<void> {
    this.store.set(`${booking.tenantId}:${booking.id}`, booking);
  }

  async findById(id: string, tenantId: string): Promise<Booking | null> {
    return this.store.get(`${tenantId}:${id}`) ?? null;
  }

  async findAllByTenant(tenantId: string): Promise<Booking[]> {
    return [...this.store.values()].filter(b => b.tenantId === tenantId);
  }
}

// src/test/infrastructure/in-memory-event-bus.ts
export class InMemoryEventBus implements IEventBus {
  readonly published: Envelope[] = [];

  async publish(event: Envelope): Promise<void> {
    this.published.push(event);
  }

  async subscribe(_eventName: string, _handler: Function): Promise<void> {}

  clear(): void { this.published.length = 0; }
}
```

### Example — Use case test (with mandatory tenant isolation)
```typescript
// src/contexts/booking/application/use-cases/approve-booking.use-case.spec.ts

describe('ApproveBookingUseCase', () => {
  let useCase: ApproveBookingUseCase;
  let bookingRepo: InMemoryBookingRepository;
  let eventBus: InMemoryEventBus;

  beforeEach(() => {
    bookingRepo = new InMemoryBookingRepository();
    eventBus = new InMemoryEventBus();
    useCase = new ApproveBookingUseCase(bookingRepo, eventBus);
  });

  it('should approve a PENDING booking and publish BookingApproved', async () => {
    const booking = BookingFactory.pending({ tenantId: TENANT_A });
    await bookingRepo.save(booking);

    await useCase.execute({ bookingId: booking.id, staffId: STAFF_ID, tenantId: TENANT_A });

    const saved = await bookingRepo.findById(booking.id, TENANT_A);
    expect(saved!.status).toBe(BookingStatus.APPROVED);
    expect(eventBus.published).toHaveLength(1);
    expect(eventBus.published[0]).toMatchObject({
      eventName: 'BookingApproved',
      tenantId: TENANT_A,
    });
  });

  // ─── MANDATORY TENANT ISOLATION TEST ───────────────────────────────────────
  it('should throw NotFoundError when booking belongs to a different tenant', async () => {
    const booking = BookingFactory.pending({ tenantId: TENANT_A });
    await bookingRepo.save(booking);

    await expect(
      useCase.execute({ bookingId: booking.id, staffId: STAFF_ID, tenantId: TENANT_B }),
    ).rejects.toThrow(NotFoundError);

    // no events published for failed cross-tenant attempts
    expect(eventBus.published).toHaveLength(0);
  });
  // ───────────────────────────────────────────────────────────────────────────

  it('should throw InvalidStateTransitionError when booking is already APPROVED', async () => {
    const booking = BookingFactory.approved({ tenantId: TENANT_A });
    await bookingRepo.save(booking);

    await expect(
      useCase.execute({ bookingId: booking.id, staffId: STAFF_ID, tenantId: TENANT_A }),
    ).rejects.toThrow(InvalidStateTransitionError);

    expect(eventBus.published).toHaveLength(0);
  });
});
```

---

## Layer 3 — Infrastructure Tests (Integration)

**Scope:** Repository adapters, event consumers, REST controllers. Uses real PostgreSQL (via Testcontainers; the global setup also starts fake-gcs-server for the few storage specs). There is no Pub/Sub emulator in integration tests: `EVENT_BUS`/`OUTBOX_PUBLISHER` are overridden with in-memory doubles (see the notification integration app helper below).

**Rules:**
- ONE shared Postgres container is started once per Jest invocation (a full run makes two: the `integration` and `integration-gcs` projects) in `src/test/integration-global-setup.ts` (wired in `apps/backend/jest.config.ts`); migrations run there, and specs connect through `TEST_DATABASE_URL`. A spec never starts its own container. Locally, integration and component specs run only through `pnpm local:int backend|bff <jest args>` (`--all` for a whole suite), which takes the lock of `scripts/heavy-lock.sh`; a direct `jest` run is refused outside GitHub Actions.
- `beforeAll`: build the app/DataSource against the shared database.
- `afterEach`: truncate context tables (not drop) — keeps the schema, clears data.
  **Not enforced today:** most specs do not truncate; they rely on per-suite `tenantId` values.
- `afterAll`: destroy the DataSource / close the app (the container is stopped by global teardown).
- Each test suite creates its own unique `tenantId` (UUID) to avoid cross-test contamination even within the same container.

### Testcontainers setup (illustrative — the real container lives in `integration-global-setup.ts`)
```typescript
// src/contexts/booking/infrastructure/repositories/booking.repository.integration.spec.ts
import { DataSource } from 'typeorm';
import { createTestDataSource } from '../../../../test/test-datasource';

let dataSource: DataSource;

beforeAll(async () => {
  dataSource = await createTestDataSource(); // connects to TEST_DATABASE_URL
});

afterAll(async () => {
  await dataSource.destroy();
});
```

### Example — Repository integration test
```typescript
describe('BookingRepository', () => {
  let repo: BookingRepository;
  const TENANT_A = uuidv7();
  const TENANT_B = uuidv7();

  beforeEach(() => {
    repo = buildBookingRepository(dataSource); // constructor arguments: see the real spec above
  });

  it('should save and retrieve a booking within the same tenant', async () => {
    const booking = BookingFactory.pending({ tenantId: TENANT_A });
    await repo.save(booking);

    const found = await repo.findById(booking.id, TENANT_A);
    expect(found).not.toBeNull();
    expect(found!.tenantId).toBe(TENANT_A);
  });

  it('should return null when booking is queried with wrong tenant', async () => {
    const booking = BookingFactory.pending({ tenantId: TENANT_A });
    await repo.save(booking);

    const found = await repo.findById(booking.id, TENANT_B);
    expect(found).toBeNull(); // tenant isolation enforced at query level
  });

  it('should return only bookings belonging to the queried tenant', async () => {
    await repo.save(BookingFactory.pending({ tenantId: TENANT_A }));
    await repo.save(BookingFactory.pending({ tenantId: TENANT_A }));
    await repo.save(BookingFactory.pending({ tenantId: TENANT_B })); // different tenant

    const results = await repo.findAllByTenant(TENANT_A);
    expect(results).toHaveLength(2);
    expect(results.every(b => b.tenantId === TENANT_A)).toBe(true);
  });
});
```

### Example — Event idempotency test
```typescript
describe('LoyaltyEventConsumer — idempotency', () => {
  it('should insert N entries when BookingCompleted has N lines', async () => {
    const event = BookingCompletedFactory.withLines(3, { tenantId: TENANT_A, customerId: CUSTOMER_ID });
    await consumer.handle(event);

    const entries = await loyaltyRepo.findByCustomer(CUSTOMER_ID, TENANT_A);
    expect(entries).toHaveLength(3);
  });

  it('should be a no-op when the same BookingCompleted event is replayed', async () => {
    const event = BookingCompletedFactory.withLines(3, { tenantId: TENANT_A, customerId: CUSTOMER_ID });

    await consumer.handle(event);
    await consumer.handle(event); // replay — simulates at-least-once delivery

    const entries = await loyaltyRepo.findByCustomer(CUSTOMER_ID, TENANT_A);
    expect(entries).toHaveLength(3); // NOT 6 — UNIQUE(tenant_id, booking_line_id) is the guard
  });

  it('should not create LoyaltyEntries for guest bookings', async () => {
    const event = BookingCompletedFactory.withLines(2, { tenantId: TENANT_A, customerId: null });
    await consumer.handle(event);

    const entries = await loyaltyRepo.findByTenant(TENANT_A);
    expect(entries).toHaveLength(0);
  });
});
```

---

## Concurrency Tests (lock order and races)

In-memory doubles never block, so a unit test cannot show that a lock waits, in what order locks are taken, or that a race ends consistently. Those properties are tested against Postgres, in `*.integration.spec.ts`; `docs/LOCK_CATALOG.md` § 3.1, which names the test that proves each lock.

| Kind | What it does | What it proves |
|---|---|---|
| **Lock contract** (deterministic) | Hold a lock in one transaction, start the use case, wait until Postgres shows a session blocked on a lock, assert it has not finished (and, for a resource lock, that it does not already own the worklist entry row), release, assert the result | The lock order that makes a deadlock impossible; the same result on every run |
| **Outcome** | Run the operations and assert the data the lock protects (for example, exactly one of two overlapping closures is created) | The business invariant, where no database constraint backs it |
| **Race** (bounded) | Run two real operations at once, 3 to 6 rounds, assert the invariant and that no error is a deadlock (`40P01`) | Catches a regression; cannot prove there is none, so it never stands alone |

Files: `booking-lock-order.integration.spec.ts` (resource-lock paths, the service row, four races), `booking-context-locks.integration.spec.ts` (staff, tenant day, resource deactivation), the last-manager test in `staff.controller.integration.spec.ts`. Shared helpers: `src/test/utils/booking-lock-race-world.ts` (one tenant, two rooms and a service per scenario; `holdTransaction`, `holdResourceLocks`, `waitForBlockedLock`, `entryRowIsFree`, `resourceLockIsFree`). Cost: about 5 seconds for 15 tests in the first file and 3 seconds for 7 in the second, on the integration job's existing Postgres container. Detail and pitfalls: `docs/ENGINEERING_RULES_TESTING.md` § Concurrency tests.

---

## Layer 4 — Contract Tests (Spectral)

> ⚠️ **Not implemented:** there is no `docs/api/openapi.yaml`, no `.spectral.yml` and no Spectral step in any workflow. API contracts live in `docs/API_CONTRACTS.md` and the shared Zod/DTO schemas (`@ikaro/validation`, `@ikaro/types`). The rest of this layer describes the original design intent.

**Scope (design intent — not implemented, see the warning above):** the OpenAPI spec at `docs/api/openapi.yaml` would be validated against Spectral rules in CI.

**Goal:** Prevent broken or inconsistent API contracts before a single line of implementation is written or changed.

**Setup:**
```yaml
# .spectral.yml
extends: ['spectral:oas']
rules:
  operation-success-response: warn
  openapi-tags: off
  info-contact: off
```

**CI step (runs in Stage 1 — Static Analysis):**
```bash
npx @stoplight/spectral-cli lint docs/api/openapi.yaml --fail-severity warn
```

**What Spectral enforces:**
- Every endpoint has at least one success response defined.
- Every error response uses RFC 9457 `application/problem+json` content type.
- No `any` or untyped `object` in request/response schemas.
- Required fields are marked as `required`.
- Enum values match the domain model (`PENDING`, `APPROVED`, etc.).

---

## Layer 5 — End-to-End Tests (Playwright)

Which specs belong to which tier and area, and how to label a new one: `docs/TEST_CATALOG.md`.

**Scope:** Full user journeys from browser to database, through the real BFF and backend.

**Rules:**
- Happy path only — edge cases belong to unit and integration layers.
- **Local dev:** `pnpm local:e2e <spec>`, only the touched specs (§ Running Playwright locally).
- **Template images:** `pnpm infra:up` seeds the hotsite template catalogue's images into the GCS emulator (`pnpm hotsite-templates:seed`); the CI `e2e` job runs the same seed as an explicit step, because it starts compose directly. A stack started any other way (`docker compose up`, a restarted emulator) renders template images as broken until the seed runs again.
- **CI:** the `e2e` job in `.github/workflows/app-tests.yml` runs the `critical` and related specs on every applicable PR to `main` and the full Playwright suite on every applicable push to `main` before a staging deploy (what is selected: `docs/TEST_CATALOG.md` § What runs when). It starts the required dependencies and services, installs Chromium, and runs `pnpm --filter @ikaro/web e2e:ci`. E2E is **not** a local-only gate. It does not feed the SonarCloud coverage gate (see the coverage-exclusions note near the end of this doc).
- **One test per user flow, not per assertion.** The suite is a few hundred tests run one at a time within each of four CI legs, and every test pays its own login and seed (about 1-1.5 s each). The variants of a flow that share its setup (an axe pass, a phone viewport, a second role, an empty state, the "back" link) are named `test.step` blocks of that flow's test, not tests of their own; keep a merged test under about 12 s. A step that needs state the survivor no longer has goes where that state exists, not at the end. A test with its own login, seed or booking is not a variant of another flow: folding it in saves almost nothing (the one such merge measured about 0.3 s) and costs failure isolation, so it stays a separate test.
- **Error paths, validation and copy belong to Vitest/jest, not here.** An E2E test earns its place by proving what jsdom cannot: real routing, the real BFF and backend, a persisted reload, cookies, a real browser's layout or CSS.
- **Before adding an E2E test, answer four questions.** The suite reached 445 tests because each story added tests without anyone looking at the whole (a review of it found about half removable, TD59-S01), and an E2E test is the most expensive one: it averages about 3.5 s in CI (1-1.5 s of it login and seed) and runs in one of four legs of about 3 to 15 minutes. (1) Which existing E2E test already visits this route or flow? Grep `apps/web/e2e` for the route and the `data-testid`s you would assert. (2) Can the new behaviour be a named `test.step` of that test? If it shares the flow's login and seed, it should be. (3) Is every assertion one only a real browser can make? An assertion jsdom or an integration test can make goes there instead. (4) Does it keep any `.serial()` group small? A retry replays the whole group (about 2 minutes for the 37-test `hotsite-editor` file), so a big serial file makes every flake expensive. These questions are about duplicates, not about fewer tests: a route or flow with no E2E test needs its own, and an E2E test never replaces the unit or integration test of the same behaviour, which is written as well. Folding into a step also has a limit: a test with its own login, seed or booking stays separate (failure isolation), and a `.serial()` file does not grow without bound. If a CI leg drifts above about 15 minutes, review the suite for duplicates the way TD59-S01 did, before raising a cap.
- **Deleting or merging an E2E test needs proof that nothing is lost.** Every assertion it made must reappear in a surviving E2E step or in a named Vitest assertion that you have read and broken on purpose (change the source line the assertion depends on and the spec must fail: a spec that passes without the behaviour is not coverage). Compare the assertion statements of the old and the new suite mechanically, and keep any test whose only proof is a mocked unit test of a real backend outcome. Each `app/**/page.tsx` route keeps at least one scenario.
- Keep Playwright specs focused on test cases. Move reusable flows, login/setup helpers, and fixture-like actions into `apps/web/e2e/helpers/<feature>/**` and expose them through folder `index.ts` barrels.
- Before adding a new E2E helper, grep the existing helper tree first. Split by concern instead of growing a shared `misc` helper.
- **Login helpers use dev-login, never real Google OAuth.** `loginAsStaff(page, email, tenantSlug)`/`loginAsCustomer(...)` POST the BFF's `POST /auth/dev-login` (gated by `ENABLE_DEV_AUTH=true` + `X-Internal-Key`), which mints a real `access_token` cookie — byte-identical to a genuine OAuth session, no Google mocking needed.
- **`page.request` shares the page's own cookie jar — a real gotcha for fixture-seeding helpers.** If a helper needs to log in as a *different* user purely to seed state (e.g. linking a staff member's Google account as part of a fixture, without wanting to actually be logged in as them for the test), calling dev-login through `page.request` silently overwrites the test's own session cookie with the fixture user's. The test then continues believing it's still logged in as its original subject, while every subsequent request is actually authenticated as the fixture user — this shows up as confusing, intermittent `403`s with no obvious connection to a cookie. Any fixture-seeding call that logs in as someone other than the test's primary user must use an isolated `playwrightRequest.newContext()`, never the shared `page.request`.
- **Assert on user-visible outcomes only.** External side effects (emails, events, webhooks) belong in integration tests — not in Playwright tests — unless the side effect *is* the primary user-visible result of the action being tested. Example: UC-001 (guest submits → PENDING) has no immediate user-facing email, so no MailHog assertion. UC-003 (admin approves → customer email) does — that assertion belongs in the UC-003 E2E test, not here.
- **MailHog is available via `page.request`** (`GET http://localhost:8025/api/v2/messages`) when email verification is appropriate, but only add it when the email is synchronous to the tested action and directly confirms the user journey succeeded.
- **Open the hotsite editor with `openVisualEditor(page)` (`e2e/helpers/hotsite/`), never a bare `page.goto('/dashboard/hotsite')`.** The page always lands in the visual editor (also after a reload; `enterDetailedEditor(page)` reaches the tabbed one), and the helper waits for the `ssr:false` preview, which is the hydration signal. A click on a row of the longer module list made before hydration is lost, because hydration resets the inspector's scroll to the top.
- **A control that swaps element type after hydration needs the post-hydration variant in the selector.** The dashboard topbar back control is a plain `<a>` until a page registers `onBackOverride`, then becomes a `<button data-testid="topbar-back-button">`; a click landing during the swap is silently lost. Target `button[data-testid="topbar-back-button"]` (which only exists once hydrated) instead of the bare testid.

### Running Playwright locally

**One command: `pnpm local:e2e <playwright args>`** (`scripts/local-e2e.sh`), from any checkout. It takes `e2e.lock` and a lock slot, starts Postgres/Pub/Sub/GCS/MailHog in a compose project of its own (`ikaro-e2e`, with its own volume), runs the migrations and the seed, so every run starts from an empty database like CI, starts the apps, runs Playwright with `--workers=1` and removes every app, container, network and volume it created. Nothing needs to be started or torn down by hand, and a direct Playwright run outside GitHub Actions is refused. Setting it up needs no ask (CLAUDE.md §0).

- **Arguments** go to Playwright, with paths relative to `apps/web`: `pnpm local:e2e e2e/guest-booking.spec.ts -g "UC-001"`. `--workers`, `-j` and `--retries` are refused. `--all` runs the whole suite (CI's job: it takes about 20 minutes and every other heavy run, pushes included, waits for it). Nothing runs without arguments.
- **`--exec <command>`** runs a script or a visual comparison, from the repo root, with the stack and the apps up. Use it to run several things on one stack.
- **Run only the specs the change touches** (run a local E2E only when the change can break a flow only a browser sees, such as layout, routing, auth or a seeded state, and leave what Vitest proves to Vitest), selecting by **title** (`-g "…"`): line numbers shift as soon as you edit the file, and `file:line` for a line that is no longer a test start reports "No tests found". Several `file:line` arguments in one call are not accepted either.
- **Time limits.** A local run passes `--timeout=90000`, because a cold `next dev` compiles each route on its first visit (your own `--timeout` wins), waits 15 s on each assertion instead of 5 s, and never retries, also with `CI=1` (`--retries` is refused). The whole run may take 60 minutes (`--ui` and `--debug`: 15), `IKARO_LOCK_TIMEOUT` seconds to change it.
- **A dev stack blocks a run.** Its containers have the same names and ports, running or stopped. Stop it with `pnpm infra:down` (the database is kept, files in the storage emulator are lost; never `down -v`) and say so. A `pnpm dev` you did not start is not yours to stop: the run reports the busy port.
- **Waiting and recovery.** Only one e2e run exists on a machine; a second one waits (`pnpm lock:status` shows who holds what). A run whose caller or session ends is torn down; when the system kills the whole session, lock holder included (a logout, a stopped systemd scope), the next run does it. After a `kill -9` of the lock holder its containers stay until the next run removes them. Never start `local:e2e` from inside another locked run. The other heavy runs and how to wait on or stop them: `docs/LOCAL_RUN_LOCK.md`.
- **A worktree that has not merged `main`** still has the old per-worktree E2E command, which deletes the dev database volume: merge `main` into it first.
- **A ready worktree.** The project's `WorktreeCreate` hook (`.claude/settings.json`, script `.claude/worktree-create.sh`) creates it with the gitignored env files copied (`apps/backend/.env`, `apps/bff/.env`, `apps/web/.env.local`, `apps/web/.env.playwright.local`), full history and dependencies installed. If a check shows any of those missing, do the manual steps in `/implement-story` Step 0.
- **Environment.** The values the apps and the specs need (the keys, `ENABLE_DEV_AUTH`, the fake chatbot provider, the Turnstile test keys) come from the copied env files, so nothing is exported by hand. The billing specs (`billing-*.spec.ts`) also need `PLATFORM_ADMIN_KEY` (the backend's own value) and `PLAYWRIGHT_BACKEND_URL` (`http://localhost:3001`) in `apps/web/.env.playwright.local`, because they provision and suspend tenants through the backend's operator routes; CI passes both in `app-tests.yml`. A worktree created from a main checkout whose copy predates them needs the two lines added, and a missing key fails only the calls that need it (`helpers/billing/backend.ts`). The signup, soft-navigation and hotsite-CTA specs (`ikaro-trial-*.spec.ts`, `hotsite-trial-signup-cta.spec.ts`) also need Ikaro's own tenant slug, `PLATFORM_OWNER_TENANT_SLUG=ikaro`, in the web (`apps/web/.env.local`) and the backend (`apps/backend/.env`) environment: CI sets it (`app-tests.yml`), `apps/web/.env.example` has it and `apps/backend/.env.example` has it commented, so a worktree whose copies predate it needs the line added (without it `/ikaro-trial` is a 404 and the owner-only CTA row never appears).

**A CI-only E2E failure is reproduced locally after the first red, not after the third.** Run the failing spec (and the helper it shares) here before changing anything: it shows whether the cause is the spec, the helper or the app, and a fix is then checked in minutes. Never re-run CI hoping for green (`docs/ENGINEERING_RULES_TESTING.md` § A flaky E2E is a race to find). If a local run fails everywhere at once and the `pnpm dev` log shows thousands of `Compiled in` lines, it is a recompile storm, not your change: cancel the run, start it again, and trust no result from the storm. Every run starts from a fresh database, so no state from an earlier experiment survives.

A worktree session's Bash guard refuses `source`, `xargs` and `$(...)`, so run anything that needs a prepared environment through a tiny wrapper script kept outside the repo (`. <env file>; exec "$@"`).

**A missing browser is an environment problem, not a code failure.** `browserType.launch: Executable doesn't exist at …/chromium_headless_shell-<revision>/…` means the installed Playwright wants a Chromium revision this machine has not downloaded (usually a cache holding an older revision after the dependency moved). Either run `npx playwright install chromium` from `apps/web` (a download into `~/.cache/ms-playwright`, outside the repo, so ask first), or run now without a download: keep a config file outside the repo that imports `apps/web/playwright.config`, overrides `testDir` with the absolute path of `apps/web/e2e` and sets `projects[0].use.launchOptions.executablePath` to the cached headless-shell binary, then run `pnpm local:e2e --config <that file> e2e/<spec>.ts -g "<title>"` (the guard still applies: the base config names it by absolute path). The older build is good enough to check a spec locally (TD61-S1: the cache held revision 1254 and Playwright wanted 1255), and CI's own install is the authoritative run. Never commit the override.

**A before/after screenshot comparison for a styling change (design tokens, `globals.css`, a shared `ui/` primitive) is set up on purpose; the first attempt usually measures the setup, not the change.** Capture "before" with the old source of only the changed files (`git checkout origin/main -- <files>`, restored afterwards with `git checkout HEAD -- <files>`), then compare "after" with Playwright's `toHaveScreenshot`: `--update-snapshots` writes the baselines, and the compare run uses `expect.soft` (so every screen is compared in one run), `fullPage`, `animations: 'disabled'` and **`threshold: 0`** (the default per-pixel tolerance of 0.2 hides real colour shifts, and `maxDiffPixels: 0` alone does not lower it). Run both captures inside one `pnpm local:e2e --exec <script>`, so they share one stack and dataset. Keep the spec untracked and delete it, its snapshots and `test-results/` afterwards. Four traps:
- **Restart the web dev server cleanly after every source swap** (stop it by PID, delete `apps/web/.next`, start it again from the same `--exec` script, so that the run's teardown finds it). A server whose CSS did not rebuild across the swap rendered the baseline with a white sidebar and a "1 Issue" overlay, which looks like a regression and is not. Look at one baseline image before trusting the set.
- **Run both sides read-only against one fixed dataset.** A spec that seeds data (a service, a customer) changes the pages between the two captures; seed once, outside both runs.
- **Expect differences that are not findings:** per-run unique text (a new customer's email), the Next dev "Compiling…" badge, and pages that scroll to the current time (the schedule grid, offset by a few pixels between captures).
- **State what the comparison covers.** A screen that is bit-identical at `threshold: 0` is a proof; a screen that differs is judged against the list of shifts the story recorded, not against zero. (TD58-S07, 2026-11-07: 19 screens; every tenant hotsite, the booking wizard and the hotsite login were bit-identical.)
- **Reach a page behind a flow through the flow, and warm its route first.** A cold dev server compiles a route on first hit and a direct `page.goto` to a booking-step or slot-list page can loop reloads while it does; `curl` the route once, then walk to it the way a user does (service, then day, then slot). A state that needs a failing or empty backend response (the slot list's empty and error states) is forced with `page.route`, not by changing data.
- **A one-off capture spec lives outside the repo whenever you commit or push.** The pre-push hook lints untracked files too, so a scratch `zz-*.spec.ts` left under `apps/web/e2e/` fails the push on a lint rule that has nothing to do with the change. Keep it, and its `-snapshots` folder, in the scratchpad and copy it in for the run.

**MVP E2E scenarios:**
1. Guest submits a booking request → admin receives notification → booking in PENDING (UC-001 + UC-018)
2. Admin approves booking → customer receives confirmation email (UC-003)
3. Staff marks booking complete with actual prices → loyalty entry created (UC-009)
4. Customer cancels an approved booking within window → confirmation email sent (UC-007)
5. Customer login with multiple tenants → tenant selection screen → correct data visible (UC-021)

**Example:**
```typescript
// e2e/guest-booking.spec.ts
test('UC-001: guest can submit a booking request and see pending confirmation', async ({ page }) => {
  await page.goto('/ikaro');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await gotoBookingPage(page, '/ikaro/booking'); // from './helpers/booking-form/goto'
  await expect(page.locator('[data-testid="step-service-selection"]')).toBeVisible();

  await page.locator('[data-testid="service-card"]').first().click();
  await page.locator('[data-testid="step-next"]').click();

  await page.locator('[data-testid="day-option"]:not([disabled])').first().click();
  await page.locator('[data-testid="time-slot"]').first().click();
  await page.locator('[data-testid="step-next"]').click();

  await page.locator('[data-testid="input-name"]').fill('João Silva');
  await page.locator('[data-testid="input-email"]').fill('joao@test.com.br');
  await page.locator('[data-testid="input-phone"]').fill('31999990000');
  await page.locator('[data-testid="step-next"]').click();

  await page.locator('[data-testid="step-confirm"]').click();
  await expect(page.locator('[data-testid="booking-success"]')).toBeVisible();
});
```

### Translated strings — unit tests vs E2E (mandatory distinction)

| Layer | Asserting translated strings | Rule |
|---|---|---|
| **Unit test** | ✅ Acceptable | Locale IS component behaviour — `getByText('Hoje')` proves `dayLabel()` returns the correct pt-BR string. When i18n ships, inject locale context and update the assertion. |
| **E2E test** | ⚠️ Never as the *selector*; as an element's *content* it is fine | Locale is an external variable across the whole system. Locate every element with `data-testid` so the test survives any locale change; asserting a translated string as that element's content is allowed, and mandatory for localization tests (Selector rule 5 below). |

Example of what is correct in a unit test:
```ts
// AvailabilityCarousel.spec.tsx — ✅ testing component behaviour
expect(screen.getByText('Hoje')).toBeInTheDocument(); // dayLabel() for index 0
expect(screen.getByText('Ter')).toBeInTheDocument();  // dayLabel() for Tuesday
```

Example of what is wrong in an E2E test:
```ts
// guest-booking.spec.ts — ❌ breaks when locale changes
await page.getByLabel(/nome/i).fill('E2E Teste');
// ✅ correct
await page.locator('[data-testid="input-name"]').fill('E2E Teste');
```

---

### E2E Selector Strategy (mandatory — all Playwright tests)

> **Updated (`M13-S41`):** this section previously recommended `getByLabel`/`getByText` as a first-choice selector strategy. That guidance directly contradicted the "Translated strings" rule immediately above (which correctly forbids exactly that) and was walked back during `M13-S41` after four separate follow-up commits were needed to strip `getByLabel`/`getByText` usages that had crept in under the old guidance. It's corrected here to match what's actually enforced (`apps/web/eslint.config.js`'s E2E-1 `no-restricted-syntax` selector, TD37-S23) and what every real spec in `apps/web/e2e/*.spec.ts` does today.

**Priority order — use the first that applies:**

**1. `getByRole` where a stable ARIA role/name fits — `getByLabel`/`getByText` are forbidden**

`getByRole` (e.g. `page.getByRole('tab', { name: 'Branding' })`) is used throughout the existing E2E suite and isn't blocked by tooling — in practice it's mostly used for widgets (tabs, dialogs) where the accessible name is also the visible label. **`getByLabel` and `getByText` are forbidden everywhere in `apps/web/e2e/*.spec.ts`**, with no exception — enforced mechanically by the E2E-1 ESLint rule (`apps/web/eslint.config.js`, TD37-S23), which fails `pnpm lint`/`ci:fast` on every push, not just once before a PR is first created. For anything else — form fields, dynamic content, action buttons, success/error states — use `data-testid` (below), not an accessibility selector matched against translatable copy.

```ts
// ✅ used in this codebase's real specs (hotsite-editor.spec.ts)
page.getByRole('tab', { name: 'Branding' })

// ❌ forbidden — E2E-1 blocks this
page.getByLabel(/e-mail/i)
page.getByText('Salvar')
```

**2. `data-testid` for structural anchors**

Good candidates: complex widgets, dynamic content, action buttons, success/error states — anything without a stable accessible name.

```ts
page.locator('[data-testid="booking-success"]')
page.locator('[data-testid="day-option"]')
page.locator('[data-testid="step-next"]')   // action button
page.locator('[data-testid="step-confirm"]') // action button
```

**3. Never encode data into `data-testid`**

Embed the data value in a separate `data-*` attribute. The testid is an identity, not a record key. Enforced mechanically on every component definition site (`apps/web/**/*.tsx`, excluding `.spec.tsx`) by two ESLint rules (`apps/web/eslint.config.js`, TD37-S23): **E2E-2** bans an ISO date (`YYYY-MM-DD`) embedded in a `data-testid` string literal; **E2E-3** bans any template-literal `data-testid` value.

```ts
// ✅
<button data-testid="day-option" data-date={date} />
page.locator('[data-testid="day-option"]:not([disabled])').first()

// ❌ — breaks when dates change; couples tests to seed data
<button data-testid={`day-card-${date}`} />
page.locator('[data-testid="day-card-2026-06-01"]')
```

**4. One attribute, one responsibility**

| Attribute | Purpose |
|---|---|
| `data-testid` | Element identity |
| `data-date`, `data-user-id` | Data value |
| `data-status` | Runtime state |

Never mix concerns in a single attribute.

**5. Never use translated text as the *selector*** — asserting it as *content* is fine, and mandatory for localization tests

Hardcoding UI copy to **locate** an element breaks under i18n. Use `data-testid` (or a stable, non-translated `id`/`idPrefix`) to find the element; only then assert the translated string as its content via `toContainText()`/`toHaveText()`.

```ts
// ✅ — locate by testid, survives translation to any language
page.locator('[data-testid="step-next"]').click()

// ❌ — using translated text as the locator breaks the day localization ships
page.getByRole('button', { name: 'Próximo' }).click()
```

**Exception:** when the test's entire purpose is validating localization itself (e.g. confirming a label reads "CEP" for a BR tenant and "ZIP Code" for a US tenant), asserting the translated string is the point of the test — that's still rule-compliant as long as the *locator* is `data-testid`/stable `id`, never the text itself:

```ts
// ✅ — locator is the stable id; the translated text is only the assertion target
await expect(page.locator('label[for="contact-address-zip-code"]')).toHaveText('ZIP Code');

// ❌ — the translated text IS the locator; breaks the moment copy changes
await page.getByLabel('ZIP Code').click();
```

When `getByRole` is the right locator (rule 1 — structural landmarks only, never form fields), use a **case-insensitive regex** so capitalisation changes don't break the test:

```ts
// ✅
page.getByRole('heading', { name: /escolha os serviços/i })

// ❌ — getByLabel is forbidden outright (rule 1), regex or not
page.getByLabel(/e-mail/i)
```

---

## Test Data Builders

Every test that needs domain objects uses a **Builder class** — never constructs aggregates or entities by hand, and never a plain factory function. Builders live in `src/test/builders/<context>/` (see "Builder class pattern" under Mandatory Patterns for the naming and location rules, and `pnpm architecture-check`'s `test-builder-coverage` detector for the coverage requirement).

> **Note on the examples in this document:** several snippets below write `BookingFactory.approved(...)`, `SlotFactory.nextWeek()` and similar. That is illustrative shorthand for "an approved booking" and "a slot next week"; in real specs build them with the context's builders (`src/test/builders/booking/`), for example `new BookingBuilder()…build()`.

**Rule:** builders always produce **valid** domain objects. Override only what the scenario needs — never build invalid states by bypassing the aggregate.

### Test constants

There is no shared constants file. Each spec declares the tenant, staff and customer ids it needs (for example `const TENANT_A = …` at the top of the spec file), using fixed literal UUIDs for readability.

---

## Tenant Isolation Test — Mandatory Pattern

Every use case test file **must** contain at least one test that crosses tenant boundaries and asserts isolation. This is the minimum viable isolation test:

```typescript
// Pattern: create data in TENANT_A, attempt access as TENANT_B
it('should not expose TENANT_A data to TENANT_B', async () => {
  // Arrange: create resource in tenant A
  const resource = await createInTenantA();

  // Act: attempt access as tenant B
  const result = actor === 'customer-or-staff'
    ? await useCase.execute({ id: resource.id, tenantId: TENANT_B })
    : await repo.findByTenant(resource.id, TENANT_B);

  // Assert: either null (repository) or NotFoundError (use case)
  expect(result).toBeNull(); // or .rejects.toThrow(NotFoundError)
});
```

**There is no shared helper for this.** Each spec states the cross-tenant assertion directly (`expect(result).toBeNull()` or `.rejects.toThrow(NotFoundError)`, as above), so the assertion stays next to the data it protects.

---

## Architecture Isolation Test

The Context Isolation Contract (Rule 1 in `docs/BOUNDED_CONTEXTS.md`) is expressed as a policy, not as a hand-written list of ESLint zones:

- **The policy:** `contextDependencyMatrix` in `packages/architecture-check/architecture-policy.json` — `default: "deny"` plus a `permittedEdges` list. Each permitted edge names the exact source file (a cross-context adapter), the target context and the exact target paths it may import, with a rationale and an owner. There is no wildcard entry.
- **The checker:** `scripts/dependency-cruiser.config.cjs` turns that policy into dependency-cruiser rules (denied by default; a permitted source may import only its exact target paths). `pnpm dep-cruise` runs it over the codebase.
- **What blocks merge:** two checks in `pr-quality.yml`'s "Dependency graph validation" job. `pnpm dep-cruise:test` (`scripts/dependency-cruiser-config.spec.cjs`) proves that every permitted edge in the policy produces an exception limited to that edge's exact source and target paths, and that the application-layer rules keep their severity (it does not scan the code). `pnpm dep-cruise` is the scan itself and exits non-zero on any finding, so a cross-context import, a use case importing another use case or a job, a job importing `infrastructure/`, or a circular import fails the PR; the baseline is zero. A handler that subscribes to another context's event or command needs its exact `permittedEdges` entry (`docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers); where shared application code goes is in § Layering inside `application/`. Add a permitted edge only with the rationale and review the policy requires. For a job to block a merge it must also be a required status check on `main` (a repository setting).
- **ESLint** still bans related shortcuts through `no-restricted-imports` in `apps/backend/eslint.config.js` (the ports barrel, the shared-domain barrel, direct TypeORM use outside repository adapters); those do block merge.

> **Note on `src/shared/`:** the policy governs context-to-context imports. Imports from `src/shared/` are the intended cross-cutting path and are allowed.

---

## BookingRescheduled Test Examples

UC-008 (admin reschedules) produces a `BookingRescheduled` event and requires its own test coverage. It is easy to miss because the booking status does not change (stays `APPROVED`) — only `scheduledAt` updates.

### Domain unit test — aggregate

```typescript
// src/contexts/booking/domain/booking.spec.ts

describe('Booking / rescheduleBooking()', () => {
  it('should update scheduledAt and emit BookingRescheduled when APPROVED', () => {
    const booking = BookingFactory.approved({ tenantId: TENANT_A });
    const previousSlot = booking.scheduledAt;
    const newSlot = SlotFactory.nextWeek();

    booking.rescheduleBooking(STAFF_ID, newSlot, 'Customer request');

    expect(booking.status).toBe(BookingStatus.APPROVED);   // status unchanged
    expect(booking.scheduledAt).toEqual(newSlot.startTime);
    expect(booking.domainEvents).toContainEqual(
      expect.objectContaining({
        eventName: 'BookingRescheduled',
        tenantId: TENANT_A,
        data: expect.objectContaining({
          newSlot: expect.objectContaining({ startTime: newSlot.startTime }),
          previousSlot: expect.objectContaining({ startTime: previousSlot }),
          rescheduledBy: STAFF_ID,
        }),
      }),
    );
  });

  it('should throw InvalidStateTransitionError when rescheduling a PENDING booking', () => {
    const booking = BookingFactory.pending({ tenantId: TENANT_A });
    expect(() => booking.rescheduleBooking(STAFF_ID, SlotFactory.nextWeek(), null))
      .toThrow(InvalidStateTransitionError);
  });

  it('should throw InvalidStateTransitionError when rescheduling a COMPLETED booking', () => {
    const booking = BookingFactory.completed({ tenantId: TENANT_A });
    expect(() => booking.rescheduleBooking(STAFF_ID, SlotFactory.nextWeek(), null))
      .toThrow(InvalidStateTransitionError);
  });
});
```

### Use case test — with mandatory tenant isolation

```typescript
// src/contexts/booking/application/use-cases/reschedule-booking.use-case.spec.ts

describe('RescheduleBookingUseCase', () => {
  let useCase: RescheduleBookingUseCase;
  let bookingRepo: InMemoryBookingRepository;
  let eventBus: InMemoryEventBus;

  beforeEach(() => {
    bookingRepo = new InMemoryBookingRepository();
    eventBus    = new InMemoryEventBus();
    useCase     = new RescheduleBookingUseCase(bookingRepo, eventBus);
  });

  it('should update scheduledAt and publish BookingRescheduled', async () => {
    const booking = BookingFactory.approved({ tenantId: TENANT_A });
    await bookingRepo.save(booking);
    const newSlot = SlotFactory.nextWeek();

    await useCase.execute({
      bookingId:    booking.id,
      tenantId:     TENANT_A,
      staffId:      STAFF_ID,
      newScheduledAt: newSlot.startTime,
      adminNotes:   'Reagendado a pedido do cliente',
    });

    const saved = await bookingRepo.findById(booking.id, TENANT_A);
    expect(saved!.scheduledAt).toEqual(newSlot.startTime);
    expect(saved!.status).toBe(BookingStatus.APPROVED);
    expect(eventBus.published).toHaveLength(1);
    expect(eventBus.published[0]).toMatchObject({
      eventName: 'BookingRescheduled',
      tenantId:  TENANT_A,
    });
  });

  // ─── MANDATORY TENANT ISOLATION TEST ───────────────────────────────────────
  it('should throw NotFoundError when booking belongs to a different tenant', async () => {
    const booking = BookingFactory.approved({ tenantId: TENANT_A });
    await bookingRepo.save(booking);

    await expect(
      useCase.execute({
        bookingId:      booking.id,
        tenantId:       TENANT_B,   // wrong tenant
        staffId:        STAFF_ID,
        newScheduledAt: SlotFactory.nextWeek().startTime,
        adminNotes:     null,
      }),
    ).rejects.toThrow(NotFoundError);

    expect(eventBus.published).toHaveLength(0);
  });
  // ───────────────────────────────────────────────────────────────────────────

  it('should throw SlotUnavailableError when the new slot conflicts', async () => {
    const existing = BookingFactory.approved({ tenantId: TENANT_A });
    const target   = BookingFactory.approved({ tenantId: TENANT_A });
    await bookingRepo.save(existing);
    await bookingRepo.save(target);

    // Try to reschedule `target` into the slot already taken by `existing`
    await expect(
      useCase.execute({
        bookingId:      target.id,
        tenantId:       TENANT_A,
        staffId:        STAFF_ID,
        newScheduledAt: existing.scheduledAt,
        adminNotes:     null,
      }),
    ).rejects.toThrow(SlotUnavailableError);

    expect(eventBus.published).toHaveLength(0);
  });
});
```

> `BookingRescheduled` is consumed by **Notification Context** (sends the customer a "your booking has been rescheduled" email), by Booking's availability-alert rematch handler (`booking-rescheduled-availability-alert.handler.ts`) and by Booking's audit log. Loyalty Context does NOT consume this event — reschedule does not affect points.

---

## Test Parallelism

- **Domain and application tests** are stateless — run fully in parallel (`--runInBand false`, default Jest behaviour). The exception is the pre-push and `ci:fast` unit run: `test:unit` uses `--maxWorkers=1` to stay inside the host's memory (`docs/ENGINEERING_RULES_TESTING.md` § Node's default V8 heap limit, paragraph "The pre-push unit run uses one worker"); CI's `test:cov` still uses two.
- **Integration specs compile file by file** (`apps/backend/tsconfig.jest.json`, `isolatedModules`), so Jest does not type-check them: a type error in an integration spec passes Jest and fails `pnpm type-check` (`tsc --noEmit` checks every spec; the pre-push hook and CI's type-check job run it). A TypeORM column typed with an alias or an enum must declare its `type` (`src/test/entity-column-types.integration.spec.ts` fails otherwise). The unit project keeps the typed compile, because the per-file output inflates Istanbul's branch counts (`docs/CI_TRAPS.md`).
- **Integration tests** share ONE Postgres container per Jest invocation (started in `globalSetup`) and run with `--maxWorkers=1` (`apps/backend/package.json` `test:integration:main` and `test:integration:gcs`, the two Jest projects `integration` and `integration-gcs` that a full run executes one after the other; CI splits `integration` into four shards, each a runner with its own containers, TD62 Story 2). Because each test generates a unique `tenantId` (UUID), rows never collide even though the database is shared.
- **E2E tests run with one worker locally (`pnpm local:e2e`) and in file-sized shards in CI** — `playwright.config.ts` sets `fullyParallel: !process.env.CI` with `workers: process.env.CI ? 1 : undefined`. `pnpm local:e2e` passes `--workers=1`, but the configuration's own default makes every test its own parallel unit, and that applies **within a single spec file** too: Playwright does not serialize tests inside one `test.describe()` block by default, only inside `test.describe.serial()`. In CI the `e2e` job is a matrix of 4 legs (`--shard=N/M`, the total taken from `strategy.job-total`), each a full stack with its own database and the same seed, running one test at a time. With `fullyParallel` off Playwright splits by file, so a file's tests (and its serial groups) stay together and in order inside one leg. Any file can land in any leg, and the split shifts when files are added or removed, so a spec must not rely on another file's data or run order. Pass the flag without a `--` before it (`e2e:ci --shard=2/4` in the workflow): with the `--`, Playwright ignores it and runs every test. A full run (`main`) also sets `PWTEST_SHARD_WEIGHTS` on that step (one weight per leg, TD84-S1; a PR's selected files are not weighted), which moves where the file list is cut so the legs take similar time. A PR leg gets the files of its selection list (the run's `test-selection` artifact, `e2e.json`) and no weights, so reproduce it with `CI=1 pnpm local:e2e <those files> --shard=i/4`. To reproduce one full-run leg locally, set the same value as `app-tests.yml`, or a different set of files runs: `CI=1 PWTEST_SHARD_WEIGHTS=59:152:97:104 pnpm local:e2e --shard=2/4`, with the failing leg's own number. The variable is not in Playwright's documentation (read from 1.66.1's code), so check it still splits after an upgrade: `CI=1 PWTEST_SHARD_WEIGHTS=… pnpm --filter @ikaro/web exec playwright test --list --shard=i/4`. The weights drift as specs are added; retune them when one leg runs clearly longer than the others. A leg count change needs the same number of weights, or Playwright fails the run. **Counting tests across legs:** CI retries a failed test twice (`retries: 2`), and Playwright reports a test that failed once and then passed as `flaky`, not `passed`, so a leg's executed count is its `passed` plus its `flaky` lines (the legs add up to the suite's total, and a leg whose retry fired shows one fewer `passed` and `1 flaky`). A retried test also costs more than itself: a retry replays a whole `.serial()` group, about 2 minutes for the 37-test `hotsite-editor` file. With four legs a job takes about 3 to 15 minutes, setup included (first run, 2026-12-31); a run that lands well above that has probably retried something, so read the `flaky` lines before suspecting the runner. Trace and artifact handling for a flaky leg: `docs/CI_TRAPS.md` § Playwright E2E flakiness that reproduces in CI but not locally.
- **A spec file whose tests mutate a shared, tenant-wide resource (hotsite config, tenant settings — one row per tenant, not a fixture created per test) must wrap that whole `test.describe()` in `.serial()`.** Without it, `fullyParallel` can run two of that file's own tests against the same tenant row concurrently, and one overwrites the other's setup mid-test. Confirmed in M18-S01: adding more `autospa-premium`-mutating tests to `hotsite-editor.spec.ts` broke an unrelated, previously-passing test in the same file via exactly this race. Restoration must live in `afterEach`, not an in-test `try/finally` — a test aborted by Playwright's own per-test timeout can skip straight past a `finally` block, but `afterEach` always runs.
- **`.serial()` only orders a *single* file's own tests — it does not protect against a *different* spec file mutating the same shared tenant row concurrently.** `hotsite-editor.spec.ts` and `settings.spec.ts` both mutate `autospa-premium`'s tenant settings, but `settings.spec.ts` was never wrapped in `.serial()` — the two files can still theoretically race under a local multi-worker run. The only thing that actually rules this out is CI's `workers: 1` (each CI leg runs one test at a time against its own database, so no two files' tests ever execute concurrently against the same tenant row); a local full-suite run hitting this race is a false alarm for the gate that matters, not evidence of a bug — confirm with a `--workers=1` re-run before treating it as one. Real cross-file isolation (e.g. a dedicated tenant per file) would be the actual fix if this ever needs to hold locally too, not just in CI.

---

## Quality Gates (CI)

| Gate | Tool | Failure action |
|---|---|---|
| Zero lint errors | ESLint + Prettier | Block merge |
| Zero cross-context imports, clean application layering, no import cycles | dependency-cruiser, driven by `contextDependencyMatrix` and `layerTaxonomy.application` (`pnpm dep-cruise`, `pnpm dep-cruise:test`) | **Blocking** (job "Dependency graph validation") |
| Type check passes | `tsc --noEmit` | Block merge |
| All tests pass (100%) | Jest / Vitest | Block merge |
| Coverage ≥ 80% on **changed code** | SonarCloud (differential) | Block merge |
| OpenAPI spec valid | Spectral *(planned — not implemented)* | — |
| Security scan clean | Gitleaks | Block merge |
| Image scan clean | Trivy (backend/bff/web images; the otel-collector image is scanned separately in `build-otel-collector.yml` when its files change) | Block merge (backend/bff/web rolled into `All Checks Passed`) |
| IaC scan clean | Checkov | Block merge (rolled into `All Checks Passed`) |
| No new high-severity vulnerable dependency | Dependency Review (`fail-on-severity: high`) | Fails its own "Dependency Review" check; not part of the `All Checks Passed` rollup (`docs/CI_CD_PIPELINE.md`) |
| Architecture rules (detector suite) | `architecture-check` (job "Architecture validation") | Block merge |
| Workflow files valid and hardened | actionlint, zizmor | Block merge |
| Terraform env-var contract and Pub/Sub catalogue in sync | `env-contract`, `pubsub-catalog` (regenerates `infra/terraform/pubsub-catalog.json`, fails on a diff) | Block merge |

> The merge gate on coverage is **differential** (changed files only): SonarCloud computes it on the PR diff, fed by the Jest/Vitest coverage report. Separately, each app's own config enforces a global floor that fails its test run (backend 85/80/85/85, BFF 90/85/90/95, web 90/80/90/90 for statements/branches/functions/lines; read the config for the current numbers), see `docs/CI_TRAPS.md` § Backend unit coverage: the global `functions` gate.
>
> Snyk SCA is not part of this per-PR gate — it runs weekly instead (`weekly-jobs.yml`), see `docs/CI_TRAPS.md` § Snyk SCA failures.
>
> **Playwright/E2E coverage does not feed this gate** — Playwright runs in the `e2e` job of `.github/workflows/app-tests.yml`, but no CI step instruments those runs into the lcov reports SonarCloud reads. A file with real E2E coverage but no Vitest/Jest test (e.g. an async Server Component page/layout that can't be unit-tested — see `apps/web/app/**/page.tsx`, `layout.tsx`, `not-found.tsx`) still needs a `sonar.coverage.exclusions` entry, or the gate fails on 0% regardless of how well the E2E suite actually exercises it. Don't "fix" the exclusion by trying to make the file unit-testable, and don't remove it just because an E2E test now exists for it.
>
> **BFF `*.component.spec.ts` files don't feed this gate either, but for a different reason than E2E:** they run as real Jest tests in CI, but `apps/bff`'s `test:cov` script explicitly excludes them (`--testPathIgnorePatterns='component\.spec\.ts'`), since SonarCloud only ingests the unit-test coverage report. Any logic exercised only at the HTTP/component level — a Zod `.refine()` predicate, a deep mapper branch reached only through a specific request body — shows as uncovered even though a real test exists for it (M13-S10). Add a direct unit-level (`.spec.ts`) test that exercises the same code path (e.g. call `schema.safeParse()` directly, or call the mapper function directly) rather than relying on the component spec alone.

---

## Forbidden Patterns

| Pattern | Reason | Fix |
|---|---|---|
| `it.skip(...)` / `describe.skip(...)` | Hides test failures from CI | Delete the test or fix it. CI-enforced by `jest/no-disabled-tests`/`vitest/no-disabled-tests` (TD37-S15) |
| `it.only(...)` | Masks failures in other tests | Remove before committing. CI-enforced by `jest/no-focused-tests`/`vitest/no-focused-tests` (TD37-S15) |
| `setTimeout` in test body | Makes tests flaky and slow | Use `await`, proper async, or fake timers |
| Mocking a real TypeORM repository in a use case test | Doesn't test real SQL behaviour | Use in-memory adapter for use case layer; real DB for infrastructure layer |
| Shared mutable test state between `it` blocks | Makes tests order-dependent and flaky | Use `beforeEach` to reset state |
| Direct DB writes in domain or application tests | Bypasses aggregate invariants | Use factories; let the aggregate persist via the in-memory adapter |
| Hardcoding a fixed `tenantId` across parallel integration tests | Causes data contamination between suites | Generate a fresh `uuidv7()` per test suite (`import { v7 as uuidv7 } from 'uuid'`) |

---

## Testing Environments

| Environment | Purpose | Data source |
|---|---|---|
| **Local** | Fast feedback during development | Testcontainers (ephemeral) |
| **CI runner** | Gate on every PR | Testcontainers (ephemeral, spun per job) |
| **Staging** | UAT and manual checks (no automated E2E runs against it) | Seeded data |
| **Production** | — | Never tested against directly |

---

## Testing the billing provider — fake, sandbox, contract suite and clock *(partly built, Billing milestone)*

> **PARTLY BUILT.** Under `contexts/billing` the schema migration, the price-list, `Subscription` and `BillingAccount` aggregates and repositories, the injectable clock, and (M25-S14) the `BillingProviderPort`, `FakeBillingProvider`, `BillingProviderRegistry` and the contract suite exist. The simulate endpoint exists (M26-S13), and so do the Asaas adapter and the sandbox leg of the suite (M26-S37); this is the strategy the Billing stories implement (use cases UC-113–UC-116 and UC-138–UC-140 in `docs/USE_CASES.md`). The writing-time traps are in `docs/ENGINEERING_RULES_TESTING.md` § Billing provider tests.

`exempt` is **not** the testing mechanism — it switches charging off. In every non-production environment **every tenant is charged normally** against a fake or sandbox gateway, and the provider is chosen **per environment**, never per tenant (the immutable `merchant_profile_key` given to new subscriptions).

| Environment (`APP_ENV`) | Provider (`merchant_profile_key`) | Email | Time |
|---|---|---|---|
| `local` | `BRL_FAKE` and `USD_FAKE` — one `FakeBillingProvider` class, a BRL instance with Asaas's shape and a USD instance with Stripe's (M28-S02: the registry resolves each key to its own instance); a real adapter can be opted into with a tunnel for webhooks | Mailhog | injectable `IClock`, "advance N days" |
| CI per PR | the fake | Mailhog | fixed clock |
| CI weekly (scheduled) | none — the shared contract suite runs against the Asaas sandbox (Stripe test mode joins in M28-S05) to catch drift between the fake and the real APIs | — | — |
| `staging` | `BRL_ASAAS_SANDBOX` for a new BR subscription (M26-S37; the sandbox contract run is the weekly job above, not a per-subscription check). `simulate` serves only `*_FAKE` keys, so a staging subscription created earlier under `BRL_FAKE` is the one that reaches every state; `USD_STRIPE_TEST` only with the Stripe slice (M28) | Brevo (real email; the recipients are your own test tenants) | operator "advance time" action |
| `production` | live keys only | Brevo | real clock |

- **`FakeBillingProvider`** is an `InMemoryXxx`-style double that is also wired as a real adapter in `local`. It implements the whole `BillingProviderPort` and keeps its charges in memory per process. **One class, two flavours (M28-S02):** a `FakeFlavour` object holds everything that differs by provider (merchant profile key, the rules for a new customer and a new charge, the webhook emitter and the normalizer, what can be paid with, whether auto-billing exists); `BRL_FAKE` gets the Asaas flavour and `USD_FAKE` the Stripe one, and the registry resolves each key to its own instance with its own state (a charge of one is `NOT_FOUND` in the other). The **BRL flavour is Asaas-shaped** (event names, the `evt_<hex>&<n>` ids, São Paulo local `dateCreated`, an `asaas-access-token` header that `parseWebhook` ignores, because the token check is the BFF's). The port calls and the `simulate*` controls queue webhook deliveries, and `drainDeliveries({ duplicate, reverse, delayMs })` hands them out; M26's `simulate` use case delivers them in-process to the webhook use case. Its payment URL is a placeholder until M26 serves one. It reproduces the verified provider behaviour, including the rules Asaas applies when a charge is created (a tax id on the customer, BRL only, a reference of at most 100 characters, the R$ 5,00 minimum, a due date that is a real day not before today in São Paulo; a retry of an existing reference returns that charge) and the refusal to cancel a paid charge (`ChargeAlreadyPaidError`) versus a refunded or charged-back one (`NOT_CANCELLABLE`, never read as a payment): Pix `RECEIVED` only; boleto `CONFIRMED` → `RECEIVED`; card `CONFIRMED`, `RECEIVED` later; overdue; refund; an **opened dispute** (an observation: the charge stays paid and the re-read reports `disputeOpen`, never a chargeback) and a **lost chargeback** (fake only until M26-S37 observes the Asaas event that finalizes one, so the fake emits its own `FAKE_PAYMENT_CHARGEBACK_LOST` name through `simulateChargeback`, next to `simulateDisputeOpened`); **duplicate, delayed and out-of-order** delivery; provider 5xx; expired link; invalid location. A forgiving fake would hide the money loop's real bugs. The **USD flavour is Stripe-shaped** and invents no rule the port itself does not promise: invoices `in_…` with a PaymentIntent `pi_…` of their own, `evt_`/`re_`/`du_` ids, the Stripe API version of the recorded probe, a `content-type` and `user-agent` header (the signature is the BFF's), events built from the recorded payloads and read back through the real `stripe-event-normalizer.ts`; USD only, positive integer lines and a total above zero (`INVALID_AMOUNT`), a customer needs an email (`EMAIL_REQUIRED`, Stripe refuses a `send_invoice` invoice without one), no tax id needed, paid by card only, no automatic billing, and no minimum, past-due or location rule until S05 observes what Stripe does. A refund or dispute event names only the PaymentIntent, so it normalizes to `PaymentUnresolved` and `findChargeByPayment` resolves it; refunds are cumulative (`charge.refunded` carries the sum, and a partial refund that would leave nothing is refused, which the BRL flavour never does); a failed payment leaves the invoice open and payable; a void is delivered once as one cancellation and a second void as nothing; `simulateDuplicateCharge` makes a second charge under one reference for the reference-lookup case.
- **One contract suite, two implementations.** The same provider-agnostic tests (create customer and charge, link, cancel, regenerate link, paid per method, overdue, refund, duplicate / out-of-order webhook, idempotent re-delivery; "invalid location" is Asaas-only and a declared capability, because a taxless Stripe invoice has no location validation) run against the fake on every PR and against the Asaas sandbox weekly (Stripe test mode from M28). Passing both is the proof that swapping the fake for the real adapter is safe; a divergence is a bug in the fake or an undocumented provider behaviour to record in `docs/ASAAS_PROVIDER.md` (Asaas) or `docs/STRIPE_PROVIDER.md` (Stripe, observed in test mode by M28-S01). The Asaas sandbox cannot produce an overdue charge, a chargeback, a boleto refund or a paused webhook queue (`docs/ASAAS_PROVIDER.md` § 5), so those cases run against the fake only, except the refund: on the sandbox a full refund is played from the recorded `PAYMENT_REFUNDED` event and a recorded `REFUNDED` read-back (the payment's own live payload with `status` set to `REFUNDED`), and a partial refund from the recorded event only, because the adapter never returns a partially-refunded status (`recordedRefund` capability): the suite (`apps/backend/src/test/contracts/billing-provider.contract.ts`) takes a harness and a capabilities object, and a runner leaves off the capabilities its provider cannot produce. `fake-billing.provider.contract.spec.ts` runs it on both fake flavours (`BRL_FAKE` and `USD_FAKE`, each with its own fixtures and capabilities, in `fake-billing-provider.harness.ts`) and `fake-billing.provider.contract.integration.spec.ts` runs it through the real Nest wiring. A flavour skips a case only through a capability it declares off, and the audit pins each flavour's off-list: the BRL fake leaves off `paymentKeyedEvents`, `invoiceLifecycle` and `emailRequired` (Stripe's shape); the USD fake leaves off the Asaas-shaped ones (Pix and boleto, event sequences by method, overdue, clearing, the charge-keyed refund and chargeback cases, automatic billing, and the tax id, location and due-date rules). `asaas-billing.provider.contract.spec.ts` runs it on the sandbox when `ASAAS_API_KEY_SANDBOX` is set (and is skipped without it). Every case is a row of `apps/backend/src/test/contracts/billing-provider.contract-cases.ts` with a tag: `SANDBOX_LIVE` (an API call the sandbox answers), `RECORDED_PAYLOAD` (a recorded webhook body read through `parseWebhook`: the per-method event sequences and the duplicate and out-of-order deliveries) or `FAKE_ONLY` (a state the sandbox cannot produce, a delayed delivery or an injected failure, or a Pix or card payment read back from the provider, because the sandbox confirm call always reports a boleto), optionally with the capability it `requires`. A case missing from the registry throws while the suite is built, and `asaas-billing.provider.contract.tagging.spec.ts` audits the registry against the cases the suite registers and against what each runner plays. The sandbox is shared with staging and keeps what it is given, so every case names run-unique references.

**The contract cases, one row each** (`apps/backend/src/test/contracts/billing-provider.contract-cases.ts` is the source; `asaas-billing.provider.contract.tagging.spec.ts` fails when this table and that registry disagree on a title, a tag or a required capability). `SANDBOX_LIVE` and `RECORDED_PAYLOAD` rows run on the Asaas sandbox leg (a row that `requires` a capability runs there only when the sandbox harness has it); `FAKE_ONLY` rows run on the fakes alone (each on the flavours whose capabilities it needs):

| Case | Tag | Requires |
|---|---|---|
| creates a customer once per tenant | `SANDBOX_LIVE` |  |
| creates a customer and a charge for an alphanumeric CNPJ | `SANDBOX_LIVE` | `taxIdEnforced` |
| updates the customer when the identity changes and finds it by the stored id | `SANDBOX_LIVE` |  |
| creates a charge with a hosted payment link | `SANDBOX_LIVE` |  |
| returns the same charge when created twice with one external reference | `SANDBOX_LIVE` |  |
| rejects a charge for a customer location that is not valid | `SANDBOX_LIVE` | `locationValidated` |
| rejects a new charge due before today and accepts one due today | `SANDBOX_LIVE` | `dueDateValidated` |
| rejects an external reference longer than 100 characters | `SANDBOX_LIVE` |  |
| rejects a charge for a customer that has no tax id | `SANDBOX_LIVE` | `taxIdEnforced` |
| regenerates the payment link | `SANDBOX_LIVE` |  |
| cancels a pending charge, and cancelling again does not fail | `SANDBOX_LIVE` |  |
| finds a charge by its external reference, with its status, and finds none for an unknown one | `SANDBOX_LIVE` |  |
| finds every charge that carries the reference, however many the provider holds | `FAKE_ONLY` |  |
| creates a charge with a return URL whether the provider accepts the callback or refuses it | `SANDBOX_LIVE` |  |
| refuses to cancel a charge whose payment is still clearing with ChargeAlreadyPaidError | `SANDBOX_LIVE` | `clearingPayment` |
| refuses to cancel a paid charge with ChargeAlreadyPaidError | `SANDBOX_LIVE` |  |
| reads the webhook queue health and leaves a healthy queue alone | `SANDBOX_LIVE` |  |
| reads an unknown body as an invalid webhook | `RECORDED_PAYLOAD` |  |
| normalises an event type it does not handle to Ignored | `RECORDED_PAYLOAD` |  |
| normalises the same webhook body to the same event every time | `RECORDED_PAYLOAD` |  |
| records a BOLETO payment as paid with its method and receipt | `SANDBOX_LIVE` | `pixAndBoleto` |
| records a PIX payment as paid with its method and receipt | `FAKE_ONLY` | `pixAndBoleto` |
| records a CARD payment as paid with its method and receipt | `FAKE_ONLY` |  |
| emits only RECEIVED for a Pix payment | `RECORDED_PAYLOAD` | `methodSequences` |
| emits CONFIRMED then RECEIVED for a boleto, both normalised as the paid signal | `RECORDED_PAYLOAD` | `methodSequences` |
| emits CONFIRMED for a card now and RECEIVED only when it settles | `RECORDED_PAYLOAD` | `methodSequences` |
| marks an unpaid charge overdue | `FAKE_ONLY` | `overdue` |
| refunds a paid charge (FULL) | `RECORDED_PAYLOAD` | `recordedRefund` |
| refunds a paid charge (PARTIAL) | `FAKE_ONLY` | `refund` |
| delivers a partial refund as PaymentPartiallyRefunded | `RECORDED_PAYLOAD` | `recordedRefund` |
| reports an opened dispute as an observation, never a chargeback | `FAKE_ONLY` | `chargeback` |
| reports a lost dispute as a chargeback (fake only until the Asaas event is verified) | `FAKE_ONLY` | `chargeback` |
| delivers a duplicate with the same event id | `RECORDED_PAYLOAD` | `deliveryControl` |
| delivers out of order and every webhook still reads | `RECORDED_PAYLOAD` | `deliveryControl` |
| holds a delivery back by the requested delay | `FAKE_ONLY` | `deliveryControl` |
| fails the next call once with UNAVAILABLE | `FAKE_ONLY` | `deliveryControl` |
| fails the next call once with LINK_EXPIRED | `FAKE_ONLY` | `deliveryControl` |
| reports a paused webhook queue and recovers it | `FAKE_ONLY` | `queuePause` |
| starts and revokes automatic billing | `FAKE_ONLY` | `autoBilling` |
| reads back the customer identity: tax id type, account id and email | `FAKE_ONLY` |  |
| rejects a charge with a zero total with INVALID_AMOUNT and creates nothing | `FAKE_ONLY` |  |
| rejects a customer with no email with EMAIL_REQUIRED | `FAKE_ONLY` | `emailRequired` |
| resolves a refund that names only the payment through the payment lookup | `FAKE_ONLY` | `paymentKeyedEvents` |
| reaches a full refund through several partial refunds with cumulative amounts | `FAKE_ONLY` | `paymentKeyedEvents` |
| reports a dispute that names only the payment, with no customer | `FAKE_ONLY` | `paymentKeyedEvents` |
| ignores a dispute the merchant won and keeps the charge paid | `FAKE_ONLY` | `invoiceLifecycle` |
| delivers a finalized invoice once, paid once, and ignores the repeats | `FAKE_ONLY` | `invoiceLifecycle` |
| keeps a charge open when a payment attempt fails | `FAKE_ONLY` | `invoiceLifecycle` |
| delivers a void as one cancellation and a second void as nothing | `FAKE_ONLY` | `invoiceLifecycle` |

- **`IClock`** (`src/shared/ports/clock.port.ts`, `now()` only; built in M25-S12) is the port (system clock in production) used by every Billing date decision — trial end, due dates, grace, cancel-at, purge age — and by the sweep jobs. Non-production gets `POST /internal/dev/clock/advance`, `GET /internal/dev/clock` (`{ offsetMs, instanceId }`; the offset is per process, so the staging backend is held to one instance while it is used) and a script like `provision-tenant.sh`; the clock routes need both `X-Internal-Key` and `X-Platform-Admin-Key` (`InternalApiGuard` + `PlatformAdminGuard`); there is no UI. A test never calls `Date.now()` inside Billing code. Specs use `FixedClock` (`src/test/infrastructure/fixed-clock.ts`), an immutable `IClock` double; only `IDevClockControl` moves time.
- **Simulate (no seed endpoint).** `POST /internal/dev/billing/provider/simulate` makes the fake queue the chosen event and hands it in-process to `ProviderWebhookProcessor` (the webhook use case's own service) (no test-only path exists in the use cases). It sits behind `InternalApiGuard` + `PlatformAdminGuard` and exists only when `APP_ENV` is `local` or `staging`, and works only for a subscription whose `merchant_profile_key` is a `*_FAKE` key (local, CI, and a staging subscription created before M26-S37; a sandbox-keyed staging payment is made at the sandbox itself). A billing **state** is reached by a recipe over the primitives (provisioning, the dev clock, the cron publishers, `simulate`), written once in the E2E helper `apps/web/e2e/helpers/billing/billing-seed.ts` as small composable steps (`issueNextCharge`, `payOpenCharge`, `advancePastTrialEnd`, `letPeriodGoUnpaid`, `suspendForNonPayment`, `reachActive`, `reachSuspendedForNonPayment`, …; the other helpers of `apps/web/e2e/helpers/billing/` are re-exported through its `index.ts`), never as a backend endpoint: recipes change with every billing story, and a backend recipe would have to move the process-global clock inside a request. See `docs/API_CONTRACTS.md` § Billing — Provider Webhooks and Internal API.
- **Tenant purge in E2E (M27-S24).** Four specs, `tenant-purge-{operator-delete,manager-discard,system-sweep,failure-retry}.spec.ts`, each provisions its own tenant, seeds every context through the product's routes plus objects in both GCS emulator buckets (`helpers/billing/purge-seed.ts`), runs the real purge, and asserts the END STATE per tenant (`purge-assertions.ts`: empty contexts, tenant row and storage gone, Billing rows kept), never a job count, because the daily sweep acts on every due tenant of the stack. A never-paid tenant is warned first and erased by a later sweep run (`purgeWarningsOf` reads the warning before the erasure takes the log rows). The failure spec makes BOOKING fail with a real foreign key (`addPurgeBlocker`), not a test double. The row-level and fault cases live in `tenant-purge.end-to-end.integration.spec.ts` (backend, `createBillingIntegrationApp({ withAllPurgeParticipants: true })`).
- **Dev-clock isolation in E2E.** The advanceable clock's offset is process-wide and only moves forward, so a spec that advances time does it through one Playwright fixture, `clockTest` (`apps/web/e2e/helpers/billing/billing-clock.ts`, imported as the spec's `test`), and nowhere else: its setup refuses to run unless the run has one worker (CI already does; locally pass `--workers=1`, the way these specs are run anyway), resets the offset through `POST /internal/dev/clock/reset`, and hands the test the only control that advances it; its teardown resets again and asserts `GET /internal/dev/clock` answers `offsetMs: 0`, and runs once per test and per retry, after a pass, a failure and a timeout. `provisionTenant` and the signup helper refuse to create a tenant while the offset is non-zero outside a clock scope, and `billing-clock.spec.ts` fails when any other e2e file names the advance route, so a dirty clock fails the next spec that creates a tenant instead of poisoning it. A clock-moving test provisions every tenant it needs inside its own scope and never reuses one across tests. **Not a Playwright project or a `dependencies` chain:** with `dependencies`, Playwright runs the dependency project in full on every shard (measured with two legs: about 330 tests per leg instead of about 165, a 20-minute-cap breach), and CI's one worker and per-leg stacks already make two specs never overlap. **Stated limits:** the guarantee covers specs that use the fixture and one Playwright invocation per stack (only one stack can run at a time anyway); a worker killed from outside, or a Billing cron run still in flight when the clock resets (it holds the future time it captured at its start, and only logs its end), is outside it, and if the second ever shows as a flake the fallback is a dedicated CI leg for the clock-moving specs, never a re-run. Waiting uses `expect.poll`, never fixed timeouts. **Three traps this fixture's specs hit (M26-S35):** (1) the page's own clock is moved with `page.clock.fastForward`, never `runFor` (it did not advance the page's timers here), and the assertion that the window ended runs in a `toPass` loop that checks every sign together, because a single fast-forward races the page's polling; (2) a fixture runs once per test **and per retry**, so anything it arms (a reset, a restore of a shared row such as the owner hotsite) must be undone in its teardown and registered before the first mutation, or a failed attempt leaks into the next; (3) an absence assertion ("no banner") on a client-fetched read passes vacuously before the read answers, so it waits for that read to answer OK and be ready first (`expectReadySummary` in `helpers/billing/billing-page.ts`).
- **Webhook simulation.** `POST /internal/dev/billing/provider/simulate` calls `ProviderWebhookProcessor` (the webhook use case's own service) in-process (no HTTP hop, no BFF); the guard, the exact-`200` contract and the BFF token check and the real Asaas→BFF reachability are covered by BFF tests and by the production smoke charge, because the staging BFF ingress is internal-only.
- **Live mode cannot be sandboxed.** The production smoke test is one small real charge on a **dedicated non-exempt production test tenant** (never Ikaro's own tenant, which is exempt and cannot be charged), then a refund.

---

## File Structure Reference

```
src/contexts/booking/
├── domain/
│   ├── booking.aggregate.ts
│   ├── booking.spec.ts                     ← domain unit test
│   └── services/
│       ├── availability.service.ts
│       └── availability.service.spec.ts    ← domain unit test
├── application/
│   └── use-cases/
│       ├── approve-booking.use-case.ts
│       └── approve-booking.use-case.spec.ts ← application test (in-memory adapters)
└── infrastructure/
    ├── repositories/
    │   ├── typeorm-booking.repository.ts
    │   └── booking.repository.integration.spec.ts  ← integration test (shared Testcontainers DB)
    ├── controllers/
    │   ├── booking.controller.ts
    │   └── booking.controller.integration.spec.ts  ← HTTP integration (Supertest)
    └── events/
        ├── booking-audit-log.handler.ts
        └── booking-audit-log.handler.spec.ts  ← event handler test

src/test/
├── infrastructure/          ← in-memory ports and shared doubles (InMemoryEventBus, InMemoryTransactionManager, InMemoryBookingPlatformPort, …)
├── repositories/<context>/  ← in-memory repositories (in-memory-booking.repository.ts, …)
├── builders/<context>/      ← test-data builders (see "Builder class pattern" below)
├── factories/               ← shared infra stubs (request-context.factory.ts)
├── utils/                   ← helpers (wait-for.ts, date-helpers.ts, address-helpers.ts, *-integration-app.ts)
├── integration-global-setup.ts / integration-global-teardown.ts / test-datasource.ts
```

```
apps/web/e2e/
├── <journey>.spec.ts        ← one Playwright spec per journey (guest-booking, staff-booking-lifecycle, my-account-detail-cancel, switch-tenant, …)
└── helpers/<feature>/       ← reusable flows (specs are test cases only)
```

---

## Mandatory Patterns (enforced — no exceptions)

### Builder class pattern (all test data)

Always use a **class** with fluent `withXxx()` methods and a `build()` call. Never use a plain factory function (`function makeFoo(...): Foo { return {...} as Foo }`).

| Test data type | Builder location |
|---|---|
| TypeORM entities | `src/test/builders/<context>/XxxEntityBuilder` (uuid-typed primary key fields default to `uuidv7()`) |
| Domain aggregates | `src/test/builders/<context>/XxxBuilder` |
| Domain events / Commands | `src/test/builders/<context>/XxxEventBuilder` / `XxxCommandBuilder` — e.g. `StaffInvitedEventBuilder`, `BookingReminderDueCommandBuilder` (name matches the class suffix — `Command` for classes extending `Command`, `Event` for classes extending `DomainEvent`) |
| Shared infra stubs (e.g. RequestContext) | `src/test/factories/XxxBuilder` — e.g. `RequestContextBuilder` at `src/test/factories/request-context.factory.ts` |

A primary-key field named `tenantId` is exempt — it defaults to the fixed test-tenant literal like every other `tenantId` field, never `uuidv7()`. A non-uuid-typed primary key (e.g. a `varchar` business key) is exempt too. Enforced by `pnpm architecture-check`'s `entity-builder-pk-uuidv7-default` detector (TD37-S07).

### Test setup pattern

**Never** use factory helper functions (`makeUseCase`, `make`, etc.) at describe scope. Always use `let` declarations + `beforeEach` to wire dependencies.

```typescript
// ✅ CORRECT
let useCase: ApproveBookingUseCase;
let repo: InMemoryBookingRepository;
beforeEach(() => {
  repo = new InMemoryBookingRepository();
  useCase = new ApproveBookingUseCase(repo, new InMemoryTransactionManager());
});

// ❌ WRONG
const makeUseCase = () => new ApproveBookingUseCase(...);
```

### InMemory port doubles

Every cross-context port used in tests needs an `InMemoryXxxPort` class in `src/test/infrastructure/` — never a `jest.fn()` inline mock. Provide a sensible default state with setter methods for overrides. The rule and the list of existing doubles: `docs/ENGINEERING_RULES_TESTING.md` § InMemory doubles.

Example: `InMemoryBookingPlatformPort` (`src/test/infrastructure/in-memory-booking-platform.port.ts`) is seeded per tenant with `seedBusinessHoursAndLocale(tenantId, value)` and cleared between tests.

### BFF: two test files per controller (mandatory)

Every `*.controller.ts` in `apps/bff/src/` must have:
- `*.controller.spec.ts` — unit spec
- `*.controller.component.spec.ts` — boots full `AppModule` via `createTestApp()`, mocks `BackendHttpService`; must cover: 401, 403, 400 (Zod), happy path per allowed role, backend error propagation

Canonical examples: `services.controller.component.spec.ts`, `schedule.controller.component.spec.ts`.

### BFF test helper file isolation

`apps/bff/src/test/` has a hard dependency boundary:
- `component-test.helpers.ts` — **component specs only** (imports `AppModule`)
- `backend-http.mock.ts` — **unit specs only** (no `AppModule` dependency)

Never import `component-test.helpers.ts` from a unit spec: it triggers `AppModule` load → `validateEnv()` before env vars are set → crashes 5+ test suites under `jest --coverage`.

BFF `test:cov` must exclude component specs from coverage collection for the same reason.

In `afterEach`, use `resetAllMocks()` not `clearAllMocks()` — `clearAllMocks` leaves `mockReturnValueOnce` queues intact, causing cross-test leakage.

**Backend's narrow per-context integration harnesses don't get `AppModule`-level middleware for free.** Unlike BFF's `component-test.helpers.ts` above (which imports the full `AppModule`), backend's `*-integration-app.ts` helpers (`platform-integration-app.ts`, `booking-integration-app.ts`, etc.) each assemble their own narrow `Test.createTestingModule({ imports: [...] })` with only the modules that specific context needs — never the full `AppModule`. Any middleware registered via `AppModule.configure()` (e.g. `CorrelationMiddleware`, M17-S31) silently does not run in these tests, the same way a provider left out of a narrow test module's `providers:` array silently isn't there. If a test in one of these harnesses needs to exercise `AppModule`-level middleware, register it directly on the test app (`app.use((req, res, next) => new CorrelationMiddleware().use(req, res, next))`, called after `createNestApplication()` and before `app.init()`) — see `request.interceptor.integration.spec.ts` and `error.filter.integration.spec.ts` for the pattern.

### Shared date helpers (mandatory — never inline)

`src/test/utils/date-helpers.ts` exports:
- `futureDate(daysAhead = 1)` — `YYYY-MM-DD` string, UTC
- `pastDate(daysAgo = 1)` — `YYYY-MM-DD` string, UTC
- `addDays(date: string, n: number)` — `YYYY-MM-DD` string shifted by `n` days
- `nextWeekday(utcDayOfWeek: 0–6, weeksAhead?)` — next future date for that UTC day. 0 = Sunday … 6 = Saturday.
- `openDate(nthOpenDay = 1)` — the nth day after today (n ≥ 1) on which the default test tenant is open; two different `n` are always two different dates
- `openSlot(nthOpenDay = 1)` / `openSlotAt(nthOpenDay, localHour)` — a UTC ISO start on that open day at 10:00 (or the given hour, 9–15 for a 30-minute service) tenant-local; the one to use for "a valid booking time"
- `nextOpenInstant(skipSlots = 0)` — the nth half-hour start, at least 30 minutes from now, the default tenant can take a 90-minute window at; for a booking soon enough to fall inside the cancellation window

Always import these; never define `futureDate`, `pastDate`, `nextSunday`, `nextMonday`, etc. inline in any spec file. `nextWeekday()` depends only on today and the requested weekday, so calls for two different weekdays are not guaranteed to come out in weekday order; when a spec needs related dates ("the day after", "a week later"), derive them from one anchor with `addDays()`.

### Shared address helper (mandatory — never inline)

`src/test/utils/address-helpers.ts` exports `testAddress(overrides?: Partial<AddressProps>, countryCode = 'BR'): Address` — a valid Brazilian `Address` VO with sensible defaults — and `testAddressProps(overrides?)` for the raw props. Always import it instead of calling `Address.create({...})` inline.

### Integration test DB isolation

Integration tests share a live DB with no cleanup between tests in the same file. Any `it()` sensitive to aggregate counts (`countActiveManagersByTenant`, `total` in pagination, etc.) **must use a unique tenant UUID** that no other test in the file writes to. Never reuse suite-level `TENANT_A`/`TENANT_B` constants for count-sensitive assertions.

**Full-table-sweep tests (no per-row/per-tenant scoping) — never assert an aggregate mock call count.** Some mechanisms (the outbox relay's scheduled sweep, `SKIP LOCKED` over the whole shared table) scan the *entire* table with no awareness of which test created which row — a leftover unpublished row from another concurrently-running test file against the same shared Testcontainers instance legitimately adds extra calls. `expect(mock).toHaveBeenCalledTimes(N)` after a sweep call is flaky/wrong for reasons unrelated to your test. Instead, filter the mock's calls down to the row/event identity under test (`mock.calls.filter(([e]) => e.eventId === myEventId)`) and assert on that — freely assert the specific row's own DB state (`publishedAt`, etc.), since that's never ambiguous. See `outbox-relay.service.integration.spec.ts`'s SKIP LOCKED test and `typeorm-booking.repository.outbox-cutover.integration.spec.ts` (TD24-S02) for the pattern.

### Registering new migrations and entities in the global setup (MANDATORY)

`src/test/integration-global-setup.ts` holds **explicit** import lists — it does not use a glob. Every time you add a new TypeORM entity or migration you **must** update this file or integration tests will fail with `column X does not exist` / `relation X does not exist`.

**Checklist — do this in the same commit as the migration** (it applies to a migration that only adds an index, not just one that creates a table):

1. **Import the migration class** at the top of `integration-global-setup.ts`.
2. **Add the migration** to the `migrations: [...]` array, keeping timestamp order.
3. **Import the TypeORM entity class** if it is new.
4. **Add the entity** to the `entities: [...]` array.
5. **If the context has its own integration app helper** (e.g. `notification-integration-app.ts`), add the new entity there too.
6. **If that helper is registered as `"partial"` in `architecture-policy.json`'s `testDataHarnessRegistrations`** (every helper except `integration-global-setup.ts` is), add the entity to that entry's `entities` array too — `pnpm architecture-check`'s `test-harness-registration` detector (TD37-S07) compares the helper's actual code array against this exact list and reports an `unexpected` finding if they drift.

Skipping any of these steps is a silent failure: unit tests pass (InMemory doubles never touch the DB), but integration tests will error on the first query that touches the new column/table.

### Integration app helpers — mandatory default overrides for network-calling adapters

Any module that imports an adapter whose `onApplicationBootstrap()` makes a network call (e.g. `StorageModule` → `GcsSignedUrlAdapter` connects to the GCS emulator) will cause **every** integration test using that module to fail with `ECONNREFUSED` when the external service is not running — even tests completely unrelated to that adapter.

**Rule:** every integration app helper that imports such a module must default-override the adapter's token with an in-memory stub before callers can add their own overrides:

```ts
let builder = Test.createTestingModule({ imports: [..., BookingModule] })
  .overrideProvider(EVENT_BUS_TRANSPORT)
  .useValue(routingBus)
  .overrideProvider(STORAGE_SERVICE)          // default — prevents GcsSignedUrlAdapter from being instantiated
  .useValue(new InMemoryStorageService());

for (const { provide, useValue } of overrideProviders) {
  builder = builder.overrideProvider(provide).useValue(useValue);  // caller's override wins
}
```

**When adding a new shared module with a network-calling adapter:** update every integration app helper that imports that module (directly or via `extraModules`) to add a default override for the new token. See the consolidated table below (after the `EVENT_BUS`/`OUTBOX_PUBLISHER` section) for the current per-helper override list, including `STORAGE_SERVICE`.

**Root cause gotcha — `useExisting` vs `useClass`:** register a replaceable adapter token with `useClass`, never as `useExisting` of a class that is also its own provider.

```ts
// Wrong: GcsSignedUrlAdapter is also registered as its own standalone provider
providers: [GcsSignedUrlAdapter, { provide: STORAGE_SERVICE, useExisting: GcsSignedUrlAdapter }]

// Right: the class exists only as the provider of the token, so overriding the token drops it
providers: [{ provide: STORAGE_SERVICE, useClass: GcsSignedUrlAdapter }]
```

Nest instantiates every provider in the module graph when the application bootstraps. `useExisting` only creates an alias, while the class stays registered as a standalone provider, so overriding `STORAGE_SERVICE` in a test replaces the alias but not the class, and the adapter's `onApplicationBootstrap` network calls still run. With `useClass` the class has no provider of its own: the override replaces the provider registered under the token before the testing module is compiled, so nothing constructs the adapter. A token-to-token alias (`{ provide: TRIGGER_BUS, useExisting: EVENT_BUS }` in `event-bus.module.ts`) is not this case. CI-enforced by `packages/architecture-check`'s `unsafe-use-existing` rule; `docs/ANTI_PATTERNS.md` keeps a row for it, and a second row covers the reverse alias direction (`reverse-di-alias`).

### Dual-token override: `EVENT_BUS` + `OUTBOX_PUBLISHER` (TD24-S02)

Since every event-emitting aggregate's repository (9 today — see `docs/DOMAIN_EVENTS.md` § Event Publishing & Consumption, the Transactional outbox bullet) drains domain events through `OUTBOX_PUBLISHER` (not `EVENT_BUS`) inside `save()`, every integration app helper that imports `OutboxModule` (all 7 do, since `OutboxModule` is `@Global()` but must still be imported once into the test's module graph to be reachable) must override **both** tokens with the **same** bus instance:

```ts
const routingBus = new RoutingInMemoryEventBus();
let builder = Test.createTestingModule({ imports: [..., OutboxModule, BookingModule] })
  .overrideProvider(EVENT_BUS_TRANSPORT)
  .useValue(routingBus)
  .overrideProvider(OUTBOX_PUBLISHER)
  .useValue(routingBus); // same instance — subscribe (the transport) and publish (OUTBOX_PUBLISHER) sides must connect
```

**`EVENT_BUS` is the gated bus, `EVENT_BUS_TRANSPORT` is the transport (M25-S21a).** Handlers inject `EVENT_BUS`, which is `GatedEventBus` over `EVENT_BUS_TRANSPORT` (the Pub/Sub adapter); `TRIGGER_BUS` and `PUSHABLE_EVENT_BUS` alias the transport. A helper therefore overrides **`EVENT_BUS_TRANSPORT`**, never only `EVENT_BUS`: overriding just `EVENT_BUS` leaves the real Pub/Sub adapter instantiated as the transport. Two shapes:

- **Keep the real gate** (a helper whose handlers opt in and whose specs assert suspension or purge-skipping, e.g. booking, notification, loyalty; Billing's helper keeps the raw bus unless a spec passes `gatedEventBus: true`, as `tenant-provisioned-billing.handler.integration.spec.ts` does): override `EVENT_BUS_TRANSPORT` only and import `testTenantAccessModule()` (an `InMemoryTenantAccessPort`: every tenant operational with every feature unless a spec calls `seedSuspended()`). Return the hand-built bus, not `moduleRef.get(EVENT_BUS)`, when a spec needs `.published`. A handler that declares `skipWhenPurging` is proven only through the real gate, once with a purging tenant (`seedPurging()`) and once with a merely suspended one.
- **No gate** (a helper that does not import Billing or test suspension, e.g. platform, customer, staff, billing): override **both** `EVENT_BUS` and `EVENT_BUS_TRANSPORT` with the hand-built bus, so `GatedEventBus` is never built and needs no access port.

`event-bus.module.integration.spec.ts` boots the real graph with nothing overridden and fails if the loop `EVENT_BUS → TENANT_ACCESS_PORT → … → OUTBOX_PUBLISHER → OutboxRelayService → EVENT_BUS` is reintroduced (the relay must stay on the transport).

`RoutingInMemoryEventBus` and `InMemoryEventBus` both satisfy `IOutboxPublisher`'s one-method shape (`publish(event: Envelope): Promise<void>`), so no separate outbox test double is needed. Binding one instance to both tokens keeps a flow test's publish and subscribe sides observably connected — but this means flow tests **bypass the real `shared.outbox` table by design** (unless the spec passes `useRealOutbox`): outbox persistence itself is covered by TD24-S01's dedicated `OutboxPublisher`/`OutboxRelayService` specs plus TD24-S02's crash/failure/concurrency integration tests (`typeorm-booking.repository.outbox-cutover.integration.spec.ts`). One test per app — `outbox-full-topology.integration.spec.ts` — opts out of the `OUTBOX_PUBLISHER` override (`useRealOutbox: true` on `createNotificationIntegrationApp()`) specifically to exercise the real outbox table + real relay end-to-end.

**`RoutingInMemoryEventBus`'s after-commit deferral (TD24-S02):** `publish()` checks `getActiveEntityManager()` — if a transaction is ambient (the repo is draining events from inside `txManager.run()`), dispatch is deferred via `scheduleAfterCommit()` rather than run synchronously, composing with the existing BFS queue (an enclosing handler's own nested transaction can still be mid-dispatch when the deferred callback fires). Without this, repos draining events **inside** a transaction would trigger handler execution mid-transaction, on a separate DB connection that cannot see the uncommitted write. Because `flushAfterCommitCallbacks` always runs *before* `txManager.run()` returns (see `docs/ENGINEERING_RULES_BACKEND.md §Transactions`), dispatch still completes before each HTTP response resolves — "dispatched after commit, before the HTTP call resolves," not literally synchronous the way the class's name suggests pre-TD24. `InMemoryEventBus` (used by unit specs) needs no such deferral: `InMemoryTransactionManager` never establishes an ambient transaction context, so `scheduleAfterCommit()` always falls through to immediate execution there.

**General principle for any test double that models deferred/transactional behavior:** record the double's own observability state (a `.published`/`.calls` array) at the same point the thing it's simulating actually becomes durable, not eagerly at the call site. `RoutingInMemoryEventBus.published` used to be pushed synchronously inside `publish()`, before the deferred dispatch — so a transaction that rolled back *after* the event was recorded (a later step in the same `txManager.run()` throwing) would still show the event as "published," a false-positive signal to any assertion checking it. The fix moved the push into `enqueueOrDispatch()`, which only runs either immediately (no ambient transaction) or after a real commit (the deferred path) — so a rollback and a commit now produce genuinely different, correct observable outcomes.

Currently affected helpers and their default overrides:

| Helper | Tokens overridden by default |
|---|---|
| `createBookingIntegrationApp()` | `STORAGE_SERVICE` → `InMemoryStorageService`; `FRONTEND_REVALIDATION_PORT` → in-memory double; `EVENT_BUS_TRANSPORT`/`OUTBOX_PUBLISHER` → same `RoutingInMemoryEventBus` (real `GatedEventBus` on top); `useRealOutbox` / `outboxConfig` keep the real outbox (§ Real outbox in an integration app) |
| `createNotificationIntegrationApp()` | `STORAGE_SERVICE` → `InMemoryStorageService` (BookingModule pulled via `extraModules`); `EVENT_BUS_TRANSPORT`/`OUTBOX_PUBLISHER` → same `RoutingInMemoryEventBus`, real `GatedEventBus` on top (pass `useRealOutbox: true` to skip the `OUTBOX_PUBLISHER` override); `NOTIFICATION_DISPATCHER`, `TENANT_SETTINGS_PORT` → test doubles |
| `createLoyaltyIntegrationApp()` | `EVENT_BUS_TRANSPORT`/`OUTBOX_PUBLISHER` → same `RoutingInMemoryEventBus` (real `GatedEventBus` on top); `STORAGE_SERVICE` → `InMemoryStorageService`; `TENANT_SETTINGS_PORT` → `InMemoryTenantSettingsPort`; `LOYALTY_BOOKING_PORT` → the in-memory service catalog; `useRealOutbox` / `outboxConfig` keep the real outbox |
| `createPlatformIntegrationApp()` | `EVENT_BUS`/`EVENT_BUS_TRANSPORT`/`OUTBOX_PUBLISHER` → same `InMemoryEventBus` (no gate; returned as `eventBus`); `FRONTEND_REVALIDATION_PORT`, `TENANT_SETTINGS_PORT` → in-memory doubles; `STORAGE_SERVICE` → `InMemoryStorageService` unless `useRealStorage`; `useRealOutbox` / `outboxConfig` keep the real outbox |
| `createCustomerIntegrationApp()` | `STORAGE_SERVICE` → `InMemoryStorageService`; `TENANT_SETTINGS_PORT` → `InMemoryTenantSettingsPort`; `EVENT_BUS`/`EVENT_BUS_TRANSPORT`/`OUTBOX_PUBLISHER` → same `InMemoryEventBus` (no gate); `useRealOutbox` / `outboxConfig` keep the real outbox |
| `createStaffIntegrationApp()` | `STORAGE_SERVICE`, `TENANT_SETTINGS_PORT` → in-memory doubles; `EVENT_BUS`/`EVENT_BUS_TRANSPORT`/`OUTBOX_PUBLISHER` → same bus (no gate; a `RoutingInMemoryEventBus` with `withPurgeKit`); `useRealOutbox` / `outboxConfig` keep the real outbox |
| `createBillingIntegrationApp()` | `EVENT_BUS`/`EVENT_BUS_TRANSPORT`/`OUTBOX_PUBLISHER` → same `RoutingInMemoryEventBus` (no gate); with `withAllPurgeParticipants`, `STORAGE_SERVICE`, `FRONTEND_REVALIDATION_PORT` and `TENANT_SETTINGS_PORT` → in-memory doubles; further overrides come in through its `overrideProviders` option; `useRealOutbox`, `failableOutbox` and `outboxConfig` keep the real outbox (§ Real outbox in an integration app) |
| `createSuspendedExperienceApp()` | `EVENT_BUS_TRANSPORT`/`OUTBOX_PUBLISHER` → same `RoutingInMemoryEventBus`; `EVENT_BUS` deliberately **not** overridden, so the real `GatedEventBus` decides delivery from the real Billing access answer; `FRONTEND_REVALIDATION_PORT` and `STORAGE_SERVICE` → in-memory doubles |

### Real outbox in an integration app: `useRealOutbox`, `failableOutbox`, `outboxConfig`

By default a helper routes `OUTBOX_PUBLISHER` to the in-memory bus, so a flow test never writes `shared.outbox`. A spec that proves the outbox itself (a row written in the caller's transaction, an atomic rollback, a relay or sweep delivery, an inline dispatch) keeps the app's real `OutboxPublisher`, relay and inbox instead of building them. The rule and its traps: `docs/ENGINEERING_RULES_TESTING.md` § An integration spec takes every bean from its context's integration app.

| Option | Helpers | Effect |
|---|---|---|
| `useRealOutbox: true` | booking, billing, loyalty, platform, notification, customer, staff | no `OUTBOX_PUBLISHER` override; `OutboxEventEntity` registered where the helper needs it; the relay publishes to the helper's returned `eventBus` |
| `failableOutbox: true` | billing | the real publisher wrapped in `FailingOnceOutboxPublisher`: `app.get<FailingOnceOutboxPublisher>(OUTBOX_PUBLISHER)`, then `failNextPublish()` or `failNextPublishAfterInsert()` |
| `outboxConfig: { … }` | booking, billing, loyalty, platform, customer, staff | sets the `OUTBOX_*` values the publisher and relay read (`OUTBOX_INLINE_DISPATCH_ENABLED`, `OUTBOX_SWEEP_GRACE_SECONDS`, `OUTBOX_SWEEP_BATCH_SIZE`, …) through `setOutboxEnv` (`test/utils/outbox-env.ts`); `testConfigModule()` parses them with the production env schema, so `false` really is false |

Beans come from the app: `app.get(OUTBOX_PUBLISHER)`, `app.get(OutboxRelayService, { strict: false })`, `app.get(OUTBOX_REPOSITORY, { strict: false })`, `app.get(TRANSACTION_MANAGER)`, and `ds`. The app's default is inline dispatch **on**; pass `OUTBOX_INLINE_DISPATCH_ENABLED: false` for a test that calls `relay.relay([id])` itself. Outbox rows are read and deleted with `findOutboxRows` / `deleteOutboxRows` (`test/utils/outbox-rows.ts`), never with copied SQL; `deleteOutboxRows` removes the inbox claims first.

### Testing a route's tenant-access annotation (M25, UC-125)

A story that annotates **backend** routes with `@RequiresFeature` / `@SuspensionAccess` (the Billing enforcement stories: Platform, Booking, Loyalty / Customer / Staff, cross-cutting) ships a metadata spec and a guard spec per context and modifies no existing spec of the controllers it annotates. The BFF carries no annotation and no gate since M25-S33 (the backend guard is the only enforcement point), so a BFF controller has no metadata or guard spec. The existing specs run without the guard, so they only prove "no behaviour change"; they say nothing about the guard itself. The exception to look for before opening the PR: a spec that uses a route as its *undeclared default* fixture (the guard's own component spec used `GET /v1/staff` until M25-S19 annotated it), whose access answer must now carry the feature the route declares. Run the whole backend integration suite of the context, not just the new specs, to find one.

- **Metadata spec** (`*-tenant-access.metadata.spec.ts`, backend): a `MAPPING` table of controller → default `{ feature, policy }`, per-handler overrides and `minRoutes`, read with `routeAccessRequirements(controller, new Reflector())` from `@ikaro/nestjs-http`. The detector proves a declaration exists; this spec proves it is the right one. A controller whose routes mix policies (Loyalty, Customer, Staff: M25-S19) maps its class default plus an `overrides` entry per exception, asserts each override names a real handler, and pins the exact set a suspended tenant still reaches. A route the story requires to be explicit (a `GET :id` that stays `DEFAULT_DENY`) also asserts the handler-owned metadata with `reflector.get(SUSPENSION_ACCESS_KEY, Controller.prototype.handler)`, because the effective policy alone passes on the class default.
- **Guard spec**: backend integration over the context's integration-app helper, with `extraProviders: [{ provide: APP_FILTER, useClass: ErrorFilter }, { provide: APP_GUARD, useClass: TenantAccessGuard }]` and an `InMemoryTenantAccessPort` passed through `overrideProviders` for `TENANT_ACCESS_PORT` (a harness with no such option but with `testTenantAccessModule()`, the Billing stand-in, hands the same instance out as `app.get(TENANT_ACCESS_PORT)`); a context with no harness builds its module inline. A request the guard refuses never reaches a pipe or a use case, so the denial matrices need no valid body.
- **Blocks every guard spec carries:** no feature → `BILLING_FEATURE_NOT_ENTITLED` on every route; suspended → `BILLING_TENANT_SUSPENDED` on every route except those a policy admits (assert their real `200` instead); `an exempt tenant behaves exactly as before` (seed the exempt answer, `ACTIVE`, operational, every feature, then assert no route returns a billing denial and a representative call per family returns its normal result); tenant isolation (one tenant suspended, the other unaffected).
- **The BFF pass-through (M25-S33):** one component spec, `apps/bff/src/features/billing/tenant-access-denial-passthrough.component.spec.ts`, over `createTestApp()` with `BackendHttpService` faked, proves the BFF forwards the backend's typed `403` (`BILLING_FEATURE_NOT_ENTITLED` and `BILLING_TENANT_SUSPENDED`) with identical status, code and body through one authenticated route per feature family and one public slug route, and that it makes **no** access lookup (a negative guarantee, pinned: no call to a `/access` URL). Do not add a per-controller BFF access spec; a new BFF route needs no access test, its backend route's guard spec is the proof.
- **Fixtures:** tenants provisioned through the API take a per-run slug (`uuidv7().slice(-12)`), never a fixed one.

### Real-GCS-emulator integration tests (opt-in `useRealStorage`)

Almost all integration tests use `InMemoryStorageService` (see the default-override rule above). One narrow exception exists: proving the upload/promote/delete storage lifecycle (tmp/ staging → copy → delete) actually works against a real GCS-compatible API, not just an in-memory double that can't catch bucket-target or signed-URL-shape mistakes.

`createPlatformIntegrationApp({ useRealStorage: true })` skips the `STORAGE_SERVICE` override, wiring in the real `GcsSignedUrlAdapter` against a `fsouza/fake-gcs-server` Testcontainer (started once per Jest invocation in `integration-global-setup.ts`, alongside Postgres). Use this option only for the specific spec(s) that need to assert real storage behavior — leave every other integration test on the in-memory default. **A spec that uses real storage must have `gcs` in its file name** (`*-gcs-*.integration.spec.ts`, the `REAL_STORAGE_SPEC` regex in `apps/backend/jest.config.ts`): that is what routes it to the `integration-gcs` Jest project, the only one run with `--experimental-vm-modules`. A real-storage spec without `gcs` in its name runs in the `integration` project without the flag and fails at the first storage call with a dynamic-import error, and `pnpm integration-projects:check` (CI's Architecture validation job) fails the PR on it by name; the guard also refuses a run without the flag (`src/test/integration-run-guard.ts`).

Two non-obvious things had to be solved to make this container usable:

- **A free port chosen by the setup, not Testcontainers' dynamic assignment.** `fake-gcs-server`'s V4 signed URLs are only valid for the exact `host:port` the server was told to expect via `-public-host`/`-external-url` at startup, which must be known before the container's CMD args are set. `integration-global-setup.ts` asks the operating system for a free port first and starts the emulator on it, so two runs on one host (`IKARO_LOCK_SLOTS` above 1) do not collide, and neither conflicts with `pnpm infra:up`'s `4443`.
- **`NODE_OPTIONS=--experimental-vm-modules` on the `integration-gcs` project only (`test:integration:gcs`).** `@google-cloud/storage`'s transitive `teeny-request` dependency unconditionally does a dynamic `import('node-fetch')`, and `node-fetch@3` is pure ESM (no CJS entry) — this throws under Jest's default CJS mode. No dependency upgrade removes this (confirmed against the latest `@google-cloud/storage`, 9.0.0, whose `gaxios` 8 still does `await import('node-fetch')`). The flag makes Jest retain about a third more heap and run about a third slower for every suite it covers (TD62-S1), so only the real-storage specs run with it: the specs whose file name contains `gcs` form the `integration-gcs` project (`test:integration:gcs`, which locally runs through `pnpm local:int backend <path>`), and every other integration spec runs without it (`test:integration:main`). The flag is set on `test:integration:gcs` only — `test:unit`, `test:cov`, `dev` and `build` do not use it. A real-storage spec run without the flag used to fail mid-suite with "A dynamic import callback was invoked without --experimental-vm-modules" — it read as a flaky test and was an invocation difference; the `integration-gcs` project's setup file, and `createPlatformIntegrationApp({ useRealStorage: true })`, now fail immediately with a message naming `pnpm local:int backend` (`src/test/integration-run-guard.ts`). `pnpm integration-projects:check` fails when a spec belongs to no project or to two.

### Notification integration spec helper

All notification story integration specs must use `createNotificationIntegrationApp()` from `src/test/utils/notification-integration-app.ts`.

Options: `dispatcher` (required), `configure` (override providers), `extraModules`, `extraEntities`, `withRequestInterceptor`, `useRealOutbox` (skip the `OUTBOX_PUBLISHER` override to use the real outbox). Returns `{ app, ds, eventBus }`. Never repeat `TypeOrmModule.forRoot` inline.

### Notification cross-handler isolation

`NotificationModule` registers ALL handlers. When a spec runs concurrently with another spec that publishes events those handlers subscribe to, the handler processes foreign events and contaminates idempotency checks. Suppress unrelated handlers with a no-op override:

```typescript
const noOpXxxHandler = { onModuleInit: () => undefined, handle: async () => undefined };
configure: (b) => b.overrideProvider(XxxHandler).useValue(noOpXxxHandler)
```

### Idempotency baseline drain (mandatory — provisioning noise)

When the provisioning flow also emits the same event type you are testing idempotency for, the provisioning's notification email may arrive after you capture `countBeforeRedeliver`, causing a false-positive failure. Extend the initial `waitFor` to also confirm the provisioning's `NotificationLog` row is written before recording the baseline:

```typescript
await waitFor(async () => {
  const aggregate = await ds.getRepository(XxxEntity).findOne({ where: { tenantId, ... } });
  if (!aggregate) return false;
  const provisioningLog = await ds.getRepository(NotificationLogEntity)
    .findOne({ where: { tenantId, notificationType: 'STAFF_INVITED', channel: 'EMAIL' } });
  return provisioningLog !== null;
});
// Only now: publish synthetic event and record countBeforeRedeliver
```

### Controller integration spec — event bus override

Override `EVENT_BUS` and `EVENT_BUS_TRANSPORT` with `new InMemoryEventBus()` in all controller integration specs. Without this override, `GcpPubSubEventBusAdapter` connects to the emulator — gRPC timeouts fail every test if the emulator is unreachable.

---

## apps/web Testing Infrastructure

Test runner: **Vitest** (not Jest) — config at `apps/web/vitest.config.ts`. Scripts: `test`, `test:cov`, `test:watch`. CI runs the suite in four shards (`--shard`, blob reports) and merges them in `Web Unit Tests`, where the coverage thresholds apply (`app-tests.yml`, TD84-S1).

**Locally, run only the related specs: `pnpm test:related`** (`scripts/web-related.cjs`, TD84-S3), without coverage; the full suite takes many minutes and CI runs it. Changed means everything between the merge base with `origin/main` and the working tree, untracked files included. It builds the workspace libraries first, then:

- **the full suite**, when tracing cannot be trusted: a change to a package `apps/web` depends on (directly or through another), the root or web `package.json`, the lockfile, the workspace, Node or npm settings, the web `tsconfig.json`, Vitest config or setup, the web ESLint config or the architecture policy it reads, or a deleted or renamed non-spec file under `apps/web` (outside `e2e/`);
- **`vitest related`** for a change under `apps/web/`, `journeys/`, `prototypes/` or `design-system/`, plus the specs that always run then: those that import `fs` or `child_process` or use `import.meta.glob`, and everything under `apps/web/design-system/`;
- **nothing** otherwise, and it says so.

A widely imported file still selects much of the suite. A spec that reads disk only through a helper outside `design-system/` is not picked up locally: put such a spec under `design-system/`, or give it its own `fs` import.

### Environment setup

**Global mocks in `vitest.config.ts`** (module-level side effects — per-file `vi.mock()` is too late):
```ts
resolve: {
  alias: {
    'next/font/google': path.resolve(__dirname, '__mocks__/next-font-google.ts'),
    'next/image':       path.resolve(__dirname, '__mocks__/next-image.ts'),
    // also aliased globally: 'next/link' (next-link.ts), 'client-only' (client-only.ts), 'server-only' (server-only.ts)
  },
},
```

**Per-file environment declaration** — each component spec file must declare at line 1:
```ts
// @vitest-environment jsdom
```
`lib/**` stays in the default `node` environment — no annotation needed. `next/navigation` and `next/cache` still use per-file `vi.mock()`.

**`apps/web/__mocks__/next-image.ts`:**
```ts
import React from 'react';
const MockImage = ({
  src, alt, fill: _, priority: __, sizes: ___, ...rest
}: React.ImgHTMLAttributes<HTMLImageElement> & {
  src: string; alt: string; fill?: boolean; priority?: boolean; sizes?: string;
}) => React.createElement('img', { src, alt, ...rest });
export default MockImage;
```

**`vitest.setup.ts`:**
```ts
import '@testing-library/jest-dom/vitest';
// /vitest entrypoint registers Vitest's expect() types; bare import leaves matchers untyped in strict mode.
```
The file does more than that import (read it before adding a mock a spec might already get for free): it registers `toHaveNoViolations` globally, defaults `process.env.WEB_INTERNAL_KEY` (`attachBffAuthHeaders()` requires it on every BFF call), and installs jsdom stand-ins for `HTMLDialogElement.showModal`/`close`, `URL.createObjectURL`/`revokeObjectURL`, the pointer-capture methods, `scrollIntoView` and `ResizeObserver`.

**Native `<dialog>` components** (only the branded hotsite lightbox is left; dashboard and account modals are Radix `ui/dialog`, which needs no mock: query `getByRole('dialog', { name })` and drive Escape with `userEvent.keyboard('{Escape}')`)
- `vitest.setup.ts` already replaces `HTMLDialogElement.prototype.showModal` and `.close` globally (they only set/remove the `open` attribute), so a spec needs no mock of its own for a plain open/close; mock them in the spec only to assert on the calls or to model more of the native behavior. jsdom does not fully implement native dialog behavior, and tests that rely on the browser's modal API will otherwise fail or focus the wrong element.
- If a dialog's accessible name is not exposed the same way as in the browser, use `getByRole('dialog', { hidden: true })` or assert on the inner content instead of treating that mismatch as a production bug.

### SonarCloud configuration
- `sonar.coverage.exclusions` (see `sonar-project.properties`): spec/e2e files, `main.ts`/tracing/seed/`data-source.ts`, infrastructure entities, `*.module.ts`, `test/**`, `vitest.setup.ts`, `apps/web/app/**/page.tsx`, `apps/web/app/**/layout.tsx`, `apps/web/app/not-found.tsx`, `apps/web/proxy.ts`, `apps/web/i18n/**`, `apps/web/next.config.ts`, the design-system generator scripts (`design-system/tokens/generate-tokens.mjs`, `run-ts.mjs`, `css/compile-css.mjs`, `pages/expand-pages.mjs`), `apps/web/design-system/catalog/config/**` and `apps/web/design-system/catalog/browser/**` — `apps/web/features/**`, `apps/web/shells/**`, and `apps/web/shared/components/**` are **NOT excluded**
- `sonar.exclusions`: `node_modules`, `dist`, `.next`, `coverage`, migrations, `**/vitest.config.ts`, `**/axe-helper.ts`, `**/eslint.config.js`, `apps/web/e2e/**` (`__mocks__` and `vitest.setup.ts` are not in this list; `vitest.setup.ts` is a coverage exclusion)

### Code standards
- React props interfaces: every field must be **`readonly`** (SonarCloud S6759 — fires on every new component)
- Import Node.js built-ins with `node:` prefix (`node:path`, `node:fs`) — bare names are flagged
- Functions returning CSS custom properties: declare return type as `React.CSSProperties & Record<\`--ba-${string}\`, string>` — never `as React.CSSProperties`

### Component catalog checks (`apps/web/design-system/catalog/`)

- **In CI (the web unit job):** `catalog-entry.spec.ts` (every entry complete, its paths exist), `catalog.spec.tsx` (every story renders and passes axe without contrast, a pattern story or a story with a `play` after the play ran and the page settled; the Button variant and size lists equal `button.tsx`; no raw palette class in the pilot, form-control, display, navigation, overlay and picker `ui/` primitives) and `html/generate-catalog-html.spec.tsx` (the committed HTML equivalents equal what the components render now, byte for byte over three runs, every class resolves in `design-system/css/prototype.css`).
- **In CI (the `architecture-check` job, and every pre-push):** the `catalog-coverage` detector: every `shared/components/ui/*.tsx` and `shared/components/hotsite/*.tsx` has an entry, a row of `packages/architecture-check/catalog-coverage-baseline.json` (which only shrinks) or an exact-path exception; an entry never names a missing file; a covered component that changed against `git merge-base HEAD origin/main` changes together with its `.entry.ts` or `.stories.tsx`. The job checks out full history for that; a shallow clone prints `SKIPPED` locally and fails the run in CI.
- **Local only:** `pnpm local:e2e --exec pnpm design-system:catalog:check` builds the Storybook and runs the real-browser checks of `docs/DESIGN_SYSTEM.md` § 11, at 390 and 1280 (axe with colour contrast, Tab order, focus indicator including forced colors, 24 px targets, reduced motion, reflow, dialog focus return), plus the display-primitive checks of `browser/display-primitives.pw.ts` (FilterChip and ChoiceCard toggle by click, Space and Enter; DragHandle and WeekDayRow 24 px targets and a closed day disabling its pickers; FloatingCreateButton at 390, 1023, 1024 and 1280) the navigation, overlay and picker checks of `browser/navigation-overlays.pw.ts` (Tabs arrow keys and one tab stop, Popover, font and colour pickers open from the keyboard and give focus back on Escape, Command arrow keys, the first page's previous link neither a tab stop nor clickable, PillSelect one tab stop and arrow keys, Calendar day arrows) and the form-control checks of `browser/form-controls.pw.ts` (Select keyboard open, select and Escape with focus return, a labelled row's 24 px target and one-click toggle, radio arrow keys, SwitchField Space/Enter, the dropzone card's focus ring, hover and touch tables) and the tenant-branded checks of `browser/hotsite.pw.ts` (no branded story, default or custom branding, resolves a dashboard token: every custom property of `app/globals.css` is overridden with a typed sentinel and no computed colour, border, shadow or font family may equal one, with a colour and a font negative control). **CI does not run it**: run it before a PR that changes a catalogued component. Run it on the story worktree; it needs no compose stack (it serves the built catalog on port 6007).
- **A threshold-0 before/after run (a PR that restyles a shared component):** every differing capture is traced to a specific diff line before it is recorded as a deliberate change, and the before and after images are kept, not only the diff image. A difference filed under an approved change without that trace can hide a regression (a menu row lost its label's `text-sm font-medium` and the run flagged it as the approved row-height change).

### Axe accessibility testing (hotsite module components)

Every hotsite module component spec must include:
```ts
it('has no axe violations', async () => {
  const { container } = render(<HeroModule data={makeData()} slug="tenant" />);
  expect(await axe(container)).toHaveNoViolations();
});
```
- `toHaveNoViolations` registered globally via `expect.extend(toHaveNoViolations)` in `vitest.setup.ts`
- `color-contrast` rule **disabled in the shared `axe` instance** exported by `apps/web/axe-helper.ts` (`vitest.setup.ts` only registers the matchers) — jsdom cannot resolve CSS custom properties (`--ba-primary`, etc.), causing false-positives on branding tokens; WCAG AA correctness is covered by `contrastRatio` unit tests in `apply-branding.spec.ts`
- `ContactModule`: pass `{ iframes: false }` to `axe()` — jsdom cannot scan cross-origin `<iframe>` (Google Maps embed)
- **Dashboard/account components** use Ikaro's fixed design system (no `--ba-*` tokens) — use the **full** default axe ruleset including `color-contrast`. The tenant-branded customer files (see `docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception) are the exception: jsdom cannot resolve their `--ba-*` colours, for the same reason as the first bullet above

### Per-component minimum test coverage

| Component | Key test cases |
|---|---|
| `HeroModule` | `variant: 'centered'` and `'left-aligned'` render; `ctaTarget: 'booking'` → `href="#booking-form"`; `ctaTarget: 'service-list'` → `href="#service-list"`; no `backgroundImageUrl` → no `<img>`; with `backgroundImageUrl` → `<img>` correct `src`; `subtitle` absent → no subtitle element |
| `ServiceListModule` | Cards rendered from mocked data; `showPrices: false` → price badge absent; `showPoints: false` → points badge absent; zero services → pt-BR empty-state; section has `id="service-list"` |
| `GalleryModule` | 8 images + `maxVisible: 6` → all 8 in DOM (extras `data-gallery-extra`); "Ver mais" button present; click sets `data-gallery-expanded="true"`; `images: []` → section not rendered; `source: 'booking'` + `photoType: 'before'` → "Antes" badge; `loading="lazy"` |
| `TestimonialsModule` | Items render with author and text; `rating: 4` → 4 filled stars; no `rating` → no stars; `layout: 'carousel'` → carousel structure |
| `AboutModule` | `imagePosition: 'left'` → image before text; `imagePosition: 'right'` → image after text; no `imageUrl` → no `<img>`; markdown `body` rendered as HTML; `<script>` in `body` stripped (XSS) |
| `ContactModule` | `showMap: false` → no `<iframe>`; `showWhatsapp: false` → no WhatsApp link; `showAddress: false` → no address; WhatsApp → `wa.me/` with correct number |
| `BookingCtaModule` | CTA links to `/<slug>/booking`; section has `id="booking-form"` |
| `ContentBlockModule` | Each layout renders its items (numbered trust tiles, ordered process steps, images, fact term/value pairs, statement); decorative image has empty `alt`; no image rendered from the Markdown body |
| `LeadFormModule` | Title and CTA link to the lead-form page; section has `id="lead-form"`; `subtitle` rendered only when provided |
| `TrialSignupCtaModule` | CTA links to `/ikaro-trial` with the saved label; `subtitle` optional; alignment per variant; surface tokens; axe |
