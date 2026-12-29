# M27 — Tenant Purge and Discard — Implementation Details (Developer)

This document teaches the concepts behind M27: how a platform **ends** a tenant. It covers the durable purge job, the nine participants that each erase their own context's data, how they are coordinated by events, how every step survives redelivery and crashes, which locks protect what, how the tenant is locked out meanwhile, when the daily sweep warns and purges, how a manager discards a trial and an operator deletes a tenant, and what pages someone when it goes wrong. Each idea is shown with code from this repository, so it doubles as a tour of NestJS, DDD and event-driven patterns as Ikaro uses them.

The *why* of each decision lives in `docs/discovery/tenant-purge/tenant-purge.md` and `plan/M27-TENANT-PURGE.md`. Where the two differ, the plan's later amendments and the code win.

Excerpts are copied from the named files. `...` marks lines left out.

---

## 1. Overview

Before M27, Ikaro kept every tenant's data forever. M26 could **suspend** a tenant, but nothing ever ended one. M27 adds the end, with three entry points that all reach the same job:

| Who | Trigger | `PurgeReason` | Use case |
|---|---|---|---|
| Daily sweep | suspended 90 days (never paid) or 180 (paid once), warned 7 days before | `SUSPENSION_AGE` | UC-132 |
| Manager | discards a never-paid trial; the sweep acts 24 h later | `SELF_SERVICE_DISCARD` | UC-141 |
| Operator | "Excluir" on a tenant suspended at least 24 h | `OPERATOR_REQUEST` | UC-147 |

There is one mechanism, not three (discovery decision 1).

```
   request (sweep | operator)
        |  one transaction: job row + purge_requested_at + outbox row
        v
  TenantPurgeRequested ----> BOOKING  CUSTOMER  STAFF  LOYALTY
        |                    NOTIFICATION  BILLING  STORAGE  PROVIDER
        |                        |  each: erase, then publish
        |                        v
        |              TenantPurgeContextCompleted (x8)
        |                        |  Billing records a step on the job
        |                        v  (8th step)
        |              TenantPurgeRootRequested ----> PLATFORM
        |                                               |  data, tenants row, slug
        |                                               v
        |              TenantPurgeContextCompleted (9th) --> job COMPLETED
```

The nine participants:

| Participant | Owning context | What happens |
|---|---|---|
| `BOOKING` | Booking | 23 tables deleted, children first |
| `CUSTOMER` | Customer | `customers` deleted |
| `STAFF` | Staff | `staff` deleted |
| `LOYALTY` | Loyalty | 4 tables deleted, one reached through a join |
| `NOTIFICATION` | Notification | logs and tenant templates deleted; global templates survive |
| `BILLING` | Billing | registration deleted; account, audit and charge links scrubbed; fiscal rows kept |
| `PROVIDER` | Billing | open charges cancelled at the payment provider; nothing deleted |
| `STORAGE` | Platform | every object in the tenant's three storage folders |
| `PLATFORM` | Platform | chatbot, lead form, hotsite, then the `tenants` row (**last**) |

**Why nine separate participants instead of one big `DELETE`?** Each bounded context owns its own schema and never reaches into another's (CLAUDE.md §3 and §7). A single purge service that knew every table would be a cross-context dependency on everything, and one giant transaction would hold locks far past the 2 s lock-wait limit. So each context erases what it owns, in small committed batches.

---

## 2. The Purge Job: a DDD Aggregate

The job is the durable memory of one erasure: its status and which participants have finished. It lives in Billing (`billing.tenant_purge_jobs` / `tenant_purge_steps`).

```ts
// apps/backend/src/contexts/billing/domain/tenant-purge-job.aggregate.ts
  recordStep(
    participant: PurgeParticipant,
    completedAt: Date,
    result: { counts: PurgeStepCounts; metadata?: PurgeStepMetadata },
  ): RecordStepOutcome {
    const step = TenantPurgeStep.record({ participant, completedAt, ...result });
    if (this._status === 'FAILED' || this._status === 'COMPLETED') return NOT_RECORDED;
    if (this.hasStep(participant)) return NOT_RECORDED;
    if (participant === ROOT_PURGE_PARTICIPANT) return this.recordRootStep(step);
    this.addStep(step);
    if (this._status === 'REQUESTED') this._status = 'IN_PROGRESS';
    return { recorded: true, rootRequestDue: this.nonRootStepsRecorded() === 8, completed: false };
  }
```

What makes this an aggregate and not a row with setters:

- **All the rules are inside it.** Duplicates, steps on a dead job and a root step that arrives early are all refused here. Callers cannot get it wrong.
- **It returns a decision, it does not act.** `rootRequestDue` tells the application layer to publish an event. The domain has no outbox, no database and no NestJS import.
- **`create()` versus `reconstitute()`.** `create()` makes a new job with a fresh `uuidv7()`; `reconstitute()` rebuilds a persisted one. `pendingSteps` and `isNew` tell the repository exactly what to insert.
- **Statuses are a small state machine:** `REQUESTED → IN_PROGRESS → COMPLETED`, and `REQUESTED | IN_PROGRESS → FAILED → IN_PROGRESS`. An illegal transition throws a typed `IllegalPurgeJobTransitionError`.

"One job in flight per tenant" is enforced by the database, not only by code:

```ts
// apps/backend/src/contexts/billing/infrastructure/migrations/1748500000039-CreateBillingSchema.ts
      CREATE UNIQUE INDEX "UQ_billing_tenant_purge_jobs_in_flight"
        ON "billing"."tenant_purge_jobs" ("tenant_id")
        WHERE "status" <> 'COMPLETED'
```

A **partial** unique index: any number of completed jobs, at most one other.

---

## 3. Admission: May This Tenant Be Purged?

### Rules as a table of pure functions

```ts
// apps/backend/src/contexts/billing/domain/purge-admission.ts
export const PURGE_ADMISSION_RULES: Readonly<Record<PurgeReason, PurgeAdmissionRule>> = {
  OPERATOR_REQUEST: operatorRequest,
  SUSPENSION_AGE: suspensionAge,
  SELF_SERVICE_DISCARD: selfServiceDiscard,
};
...
export function assertPurgeRequestable(
  reason: PurgeReason,
  facts: PurgeRequestFacts,
  now: Date,
): void {
  if (facts.isPlatformOwner) throw new PurgeProtectedError();
  if (facts.purgeRequestedAt !== null) throw new PurgeInProgressError();
  assertPurgeReasonAdmissible(reason, facts, now);
}
```

Three things to copy from this:

1. `Record<PurgeReason, ...>` is **exhaustive at compile time**: a new reason will not build until it has a rule.
2. `now` is a parameter. The domain never calls `new Date()` to decide, so every boundary is testable.
3. The same function answers the operator list's `canDelete` (`operatorDeleteAvailability`, which catches the errors instead of letting them fly). The button and the refusal cannot disagree.

Note what the operator rule does *not* allow: an exempt or active tenant. The operator removes the exemption, suspends, waits 24 hours, then deletes.

### Why 24 hours, and the design that was thrown away

`PURGE_MIN_SUSPENSION_HOURS = 24`. The first design (story S03c) protected against writes still in flight when a purge starts: a per-tenant advisory lock around about 75 writers, a transaction runner, a CI detector and upload tracking. It was built, reached 358 changed files and was closed unmerged (plan § Re-plan 2026-12-15). After 24 hours of suspension nothing is in flight: signed upload URLs live 15 minutes and the access guard has been refusing the tenant for a day. **A waiting period replaced a concurrency mechanism.** The leftover window is handled per handler (section 9) and recorded as an accepted risk.

### The one way in: a shared service, not a use case calling a use case

The sweep and the operator delete both need to admit a purge. A use case never imports another use case here, so the shared part is an application **service**:

```ts
// apps/backend/src/contexts/billing/application/services/tenant-purge-requester.service.ts
  async request(input: TenantPurgeRequest): Promise<TenantPurgeRequestResult> {
    const isPlatformOwner = await this.platform.isPlatformOwner(input.tenantId);
    return this.txManager.run(async () => {
      const subscription = await loadSubscriptionForUpdate(this.subscriptions, input.tenantId);
      const now = this.clock.now();
      subscription.assertPurgeAdmissible(input.reason, now, isPlatformOwner);
      const job = TenantPurgeJob.create({
        tenantId: input.tenantId,
        reason: input.reason,
        now,
      });
      subscription.requestPurge(now);
      await this.jobs.save(job);
      await this.subscriptions.save(subscription);
      if (input.reason === 'OPERATOR_REQUEST') {
        await this.audits.save(
          OperatorAudit.record({ ... action: 'DELETE_TENANT', reason: DELETE_TENANT_RETAINED_REASON, now }),
        );
      }
      await this.outbox.publish(
        new TenantPurgeRequested(input.tenantId, input.correlationId, {
          purgeJobId: job.id,
          reason: input.reason,
        }),
      );
      return { purgeJobId: job.id, status: 'REQUESTED' as const };
    });
  }
```

Read it as a checklist for any "start a long process" command:

- The cross-context read (`isPlatformOwner`) happens **before** the transaction. No cross-service call inside `txManager.run()`.
- The subscription is read **under a row lock** and re-checked. An earlier unlocked read is only a hint.
- `outbox.publish` writes the event as a row **in the same transaction**. This is the transactional outbox: a relay sends it to Pub/Sub afterwards. There is no window where the job exists but the event was lost, or the event went out for a job that rolled back.
- The input type is a discriminated union, so `OPERATOR_REQUEST` cannot be constructed without an `operator`.
- The audit row stores a fixed reason code. The text the operator typed never gets this far, so no personal data can end up in a row that survives the purge.

---

## 4. Choreography over Events

### How the pieces talk

No participant knows any other participant, and Billing calls none of them. Three events carry the whole process:

| Event | Publisher | Consumers | Means |
|---|---|---|---|
| `TenantPurgeRequested` | Billing | 8 participants | "erase your data" |
| `TenantPurgeContextCompleted` | each participant | Billing | "I finished and verified" |
| `TenantPurgeRootRequested` | Billing | Platform | "the other eight are done" |

To be precise about the name: the fan-out is **choreography** (publish a fact, subscribers react), but there is also a small **coordinator** in Billing that counts completions and decides when the root may run. It is a process manager, because "Platform goes last" is an ordering rule that someone has to own. An earlier design published one "completed" event after nine steps, which was circular since Platform was one of the nine (discovery decision 12).

The events live in `apps/backend/src/shared/purge/events/` because nine participants in seven contexts use them.

### The coordinator trusts the database, not the message

```ts
// apps/backend/src/contexts/billing/application/use-cases/record-tenant-purge-step.use-case.ts
    const { result, completion } = await this.txManager.run<Locked>(async () => {
      const job = await this.jobs.findByIdForUpdate(input.tenantId, input.jobId);
      if (!job) return ignored('JOB_NOT_FOUND');
      const stored = await this.work.find({
        tenantId: input.tenantId,
        jobId: input.jobId,
        participant: input.participant,
      });
      if (!stored?.result || !stored.completedAt) return ignored('WORK_NOT_COMPLETED');

      const outcome = job.recordStep(input.participant, stored.completedAt, {
        counts: stored.result.counts,
        metadata: stored.result.metadata ?? undefined,
      });
      if (!outcome.recorded) return ignored('NOT_RECORDED');

      await this.jobs.save(job);
      if (outcome.rootRequestDue) {
        await this.outbox.publish(
          new TenantPurgeRootRequested(input.tenantId, input.correlationId, {
            purgeJobId: job.id,
          }),
        );
      }
      ...
```

The event only says *look at this participant*. The counts come from the participant's own durable result row. Because the job row is locked (`FOR UPDATE`), two completions arriving at once are processed one after the other, so only one of them can see "this was the eighth" and publish the root request.

### One base class, nine thin handlers

```ts
// apps/backend/src/shared/purge/tenant-purge-participant.handler.ts
  async handle(event: TenantPurgePhaseEvent): Promise<void> {
    try {
      await this.execute(this.toInput(event));
    } catch (error) {
      ...
      const classified = classifyPurgeError(error);
      if (classified.kind === 'PERMANENT' && (await this.recordPermanent(event, classified))) {
        ...
        return;
      }
      this.logger.error(`${this.constructor.name} failed — will nack for retry`, stack, context);
      throw new TenantPurgeParticipantError(this.participant, error);
    }
  }
```

This is the **Template Method** pattern. The base owns `try / classify / rethrow`; a subclass supplies `participant`, `toInput` and `execute` (exactly one use case). Returning normally acknowledges the Pub/Sub message; throwing nacks it, so it is redelivered.

A concrete handler subscribes itself:

```ts
// apps/backend/src/contexts/booking/infrastructure/events/tenant-purge-booking.handler.ts
  constructor(
    // Explicit `@Inject`: the base class's own `@Inject(EVENT_BUS)` sits at index 0 of the same
    // inherited metadata array and would win over the reflected type of this parameter.
    @Inject(PurgeBookingTenantDataUseCase)
    private readonly purgeBookingTenantData: PurgeBookingTenantDataUseCase,
    @Inject(EVENT_BUS) eventBus: IEventBus,
    @Inject(TENANT_PURGE_FAILURE_RECORDER) failureRecorder: ITenantPurgeFailureRecorder,
  ) {
    super(eventBus, failureRecorder);
  }

  onModuleInit(): void {
    this.eventBus.subscribe<TenantPurgeRequested>(
      TenantPurgeRequested.name,
      (event) => this.handle(event),
      PurgeBookingTenantDataUseCase.CONSUMER_NAME,
      { skipWhenSuspended: false },
    );
  }
```

Two NestJS lessons:

- **Constructor injection with inheritance has a trap.** Nest stores `@Inject` tokens by parameter index, and a subclass inherits the base's metadata. Without the explicit `@Inject`, the subclass's first parameter received the event bus; the Platform handler's first real delivery threw `execute is not a function` (the comment in `tenant-purge-root-requested-platform.handler.ts`).
- **The `subscribe()` call is deliberately repeated in every handler.** The Pub/Sub catalog generator and a CI detector read that literal call site, so the base class must not hide it. Every subscription must declare a literal `skipWhenSuspended` (CI-enforced), and here it must be `false`: the tenant *is* suspended, so `true` would drop the purge event.

The event is also checked by name and payload rather than `instanceof`, because a delivered message is parsed JSON, never a class instance.

### Ports between contexts

Participants need two answers that only Billing has: *may I run?* and *record that I can never succeed*. Both are ports in `shared/ports/`, implemented by Billing:

```ts
// apps/backend/src/shared/ports/tenant-purge-dispatch-validator.port.ts
export const TENANT_PURGE_DISPATCH_VALIDATOR = Symbol('ITenantPurgeDispatchValidator');
...
export interface ITenantPurgeDispatchValidator {
  validate(request: TenantPurgeDispatchRequest): Promise<TenantPurgeDispatchDecision>;
}
```

```ts
// apps/backend/src/contexts/billing/infrastructure/purge/billing-tenant-purge-dispatch-validator.ts
    const job = await this.jobs.findById(request.tenantId, request.jobId);
    if (!job) return { admitted: false, reason: 'JOB_NOT_FOUND' };
    if (job.status !== 'REQUESTED' && job.status !== 'IN_PROGRESS') {
      return { admitted: false, reason: 'JOB_NOT_ACTIVE' };
    }
    if (request.participant === ROOT_PURGE_PARTICIPANT) {
      ... // PLATFORM only once all eight others are recorded
```

It **fails closed**: anything but `{ admitted: true }` means nothing is destroyed. A stray, forged or very late event cannot erase a tenant that has no active job.

This is dependency inversion: a TypeScript interface disappears at runtime, so a `Symbol` is the injection token, and the module binds it with `{ provide: TOKEN, useClass: Adapter }` (`useClass`, never `useExisting`, so tests can override the token).

---

## 5. The Participant Kit: Idempotency, Leases and Resumption

Pub/Sub delivers **at least once**. A message can arrive twice, two instances can hold it at once, and an instance can die halfway. A participant's erasure must survive all of that. Instead of nine copies of the logic, `TenantPurgeWorkService` owns it, backed by one row per `(tenant, job, participant)` in `shared.tenant_purge_work`.

### The protocol

```ts
// apps/backend/src/shared/purge/tenant-purge-work.service.ts
  async execute(input: ExecuteTenantPurgeWorkInput): Promise<ExecuteTenantPurgeWorkResult> {
    const key = this.keyOf(input);
    const decision = await this.validator.validate({ ...key, correlationId: input.correlationId });
    if (!decision.admitted) {
      ...
      return { status: 'REFUSED', reason: decision.reason };
    }
    const claim = await this.transitions.claim(key, input.correlationId);
    if (claim.kind === 'BUSY') return { status: 'BUSY' };
    if (claim.kind === 'REPLAYED') return { status: 'REPLAYED' };
    return this.runClaimed(input, key, claim.record);
  }
```

Admit, claim, work, finalize. A participant's use case only supplies the `work` callback.

### Claim: create-or-get, then lock

```ts
// apps/backend/src/shared/purge/tenant-purge-work.transitions.ts
  claim(key: TenantPurgeWorkKey, correlationId: string): Promise<ClaimOutcome> {
    return this.txManager.run(async () => {
      const now = this.clock.now();
      await this.repo.createIfAbsent(key, now);
      const row = await this.repo.findForUpdate(key);
      if (!row) throw new TenantPurgeLeaseLostError();
      if (row.completedAt && row.result) {
        await this.publishCompletion(key, correlationId, row);
        return { kind: 'REPLAYED' } as const;
      }
      if (row.leaseExpiresAt && row.leaseExpiresAt.getTime() > now.getTime()) {
        return { kind: 'BUSY' } as const;
      }
      row.leaseGeneration += 1;
      row.leaseExpiresAt = new Date(now.getTime() + PURGE_LEASE_TTL_MS);
      await this.repo.save(row, now);
      return { kind: 'CLAIMED', record: row } as const;
    });
  }
```

`createIfAbsent` is `INSERT ... ON CONFLICT DO NOTHING`, because **you cannot row-lock a row that does not exist yet**. The `SELECT ... FOR UPDATE` that follows takes the lock.

Three idempotency ideas in fifteen lines:

- **Replay.** A finished row does not redo work; it publishes the stored result again (new event ID, same counts). That matters: if the completion was lost, or Billing ignored it because the job was `FAILED`, a redelivery or a retry gets it through.
- **Lease.** A time-limited claim (`PURGE_LEASE_TTL_MS`, 120 s). A crashed holder does not block forever.
- **Generation (a fencing token).** Each claim increments `leaseGeneration`. Every later write checks it, so a slow old holder that wakes up after someone took over gets `TenantPurgeLeaseLostError` and changes nothing.

### Batches that commit with their progress

The work callback gets a `session`. Each batch is one short transaction that locks the row, proves ownership, deletes, records the count and renews the lease:

```ts
// apps/backend/src/shared/purge/tenant-purge-work.session.ts
  private async mutate<T>(change: (row: TenantPurgeWorkRecord) => Promise<T> | T): Promise<T> {
    const { result, row } = await this.deps.txManager.run(async () => {
      const locked = await this.deps.repo.findForUpdate(this.key);
      if (locked?.completedAt !== null || locked.leaseGeneration !== this.record.leaseGeneration) {
        throw new TenantPurgeLeaseLostError();
      }
      const changed = await change(locked);
      const now = this.deps.clock.now();
      locked.leaseExpiresAt = new Date(now.getTime() + PURGE_LEASE_TTL_MS);
      await this.deps.repo.save(locked, now);
      return { result: changed, row: locked };
    });
    this.record = row;
    return result;
  }
```

The participant's `deleteBatch` **joins** this transaction. It works through `AsyncLocalStorage`: the transaction manager puts the active `EntityManager` in storage that follows the `await` chain, and repositories ask for it with `getActiveEntityManager()` (`shared/infrastructure/transaction-context.ts`). So "rows deleted" and "rows counted" commit or roll back together.

The loop itself is pure and has a safety cap:

```ts
// apps/backend/src/shared/purge/batch-eraser.ts
    for (let pass = 0; pass < maxPasses; pass++) {
      const deleted = await deleteBatch(batchSize);
      ...
      if (deleted === 0) return total;
      total += deleted;
    }
    throw new TenantPurgeEraserExhaustedError(maxPasses);
```

`PURGE_BATCH_SIZE` is 500, `PURGE_MAX_PASSES` 2000. A loop that would never end fails loudly.

### Time budget and continuation

A push delivery has a 60 s acknowledgement deadline; a big tenant takes longer. The kit gives each delivery 40 s (`PURGE_TIME_BUDGET_MS`). When it runs out, `continueLater` releases the lease and **republishes the participant's own phase event** through the outbox, in one transaction. The next delivery resumes. A long job becomes a chain of short ones.

### Finalize: result and announcement are atomic

`finalize` stores `result` and `completedAt` and enqueues `TenantPurgeContextCompleted` in the same transaction. It refuses while any "unknown outcome" is recorded (an external call whose result nobody knows).

### Errors: transient or permanent?

```ts
// apps/backend/src/shared/purge/tenant-purge-error-classifier.ts
function codeOf(sqlState: string): PurgeFailureCode | null {
  if (sqlState.startsWith('23')) return CLASS_23_CODES[sqlState] ?? 'DATA_ERROR';
  if (sqlState.startsWith('22')) return 'DATA_ERROR';
  if (sqlState.startsWith('42')) return 'SCHEMA_ERROR';
  return null;
}
```

A foreign-key violation will fail the same way forever; retrying it wastes deliveries and ends in a dead-letter queue. So PostgreSQL classes 22 (bad data), 23 (integrity) and 42 (schema) mark the job `FAILED` at once and the message is **acknowledged**. Everything else, including anything unrecognised, is transient and redelivered. The list of permanent errors is explicit; the default is "try again".

What gets stored is only `[PARTICIPANT] CODE constraint`, never exception text, which could contain personal data:

```ts
// apps/backend/src/contexts/billing/application/use-cases/record-tenant-purge-failure.use-case.ts
    const recorded = await this.txManager.run(async () => {
      const job = await this.jobs.findByIdForUpdate(input.tenantId, input.jobId);
      if (!job || (job.status !== 'REQUESTED' && job.status !== 'IN_PROGRESS')) return false;
      job.markFailed(lastErrorOf(input));
      await this.jobs.save(job);
      return true;
    });
```

---

## 6. The Nine Participant Steps

### The common shape (BOOKING)

```ts
// apps/backend/src/contexts/booking/application/use-cases/purge-booking-tenant-data.use-case.ts
  private async erase(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    for (let pass = 0; pass < BOOKING_VERIFY_MAX_PASSES; pass++) {
      await this.eraseEveryTable(tenantId, session);
      if (!(await this.anyRowLeft(tenantId))) return;
    }
    throw new TenantPurgeEraserExhaustedError(BOOKING_VERIFY_MAX_PASSES);
  }

  private async eraseEveryTable(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    for (const table of BOOKING_PURGE_TABLES) {
      await session.eraseTable(table, (limit) => this.eraser.deleteBatch(tenantId, table, limit));
    }
  }
```

**Delete, then verify.** A row can be written between passes, so the step checks that every table is empty before claiming success.

The table list is domain data, ordered **children before parents** because most foreign keys have no `ON DELETE` to rely on:

```ts
// apps/backend/src/contexts/booking/domain/booking-purge-tables.ts
export const BOOKING_PURGE_TABLES = [
  'resource_occupancy',
  'booking_line_resource_assignments',
  ...
  'booking_lines',
  'bookings',
  ...
  'services',
  'resources',
] as const;

export type BookingPurgeTable = (typeof BOOKING_PURGE_TABLES)[number];
```

`as const` plus the derived union type means the compiler knows the closed set of names. Booking, Customer, Staff, Loyalty, Notification and Billing each have an integration test that fails when a new table is missing from their list, which is how the purge stays complete as the schema grows.

### The batched delete

```ts
// apps/backend/src/shared/infrastructure/purge/delete-tenant-rows-batch.ts
  assertIdentifier('schema', schema);
  assertIdentifier('table', table);
  return deleteReturningBatch(
    `"${schema}"."${table}"`,
    `DELETE FROM "${schema}"."${table}"
     WHERE ctid IN (
       SELECT ctid FROM "${schema}"."${table}" WHERE "tenant_id" = $1 LIMIT $2
     )
     RETURNING 1`,
    [tenantId, limit],
  );
```

- PostgreSQL has no `DELETE ... LIMIT`, so an inner select picks the batch by `ctid` (a row's physical position).
- A table name cannot be a bind parameter, so it is interpolated, and therefore guarded twice: the adapter checks it against its closed list, and this function checks it is a plain identifier. Values stay bound (`$1`, `$2`).
- A `ctid` can change if a concurrent writer updates the row, so a batch can return 0 while rows remain. That is why the verify pass exists.
- `deleteReturningBatch` throws if there is no active transaction.

### CUSTOMER and STAFF

The same shape with one table each. The list is still data, so a second table is a one-line change.

### LOYALTY: the table without `tenant_id`

`balance_expiry_log` has no `tenant_id`, which breaks multi-tenancy invariant 1 (fixing the table is a separate tech-debt item). It is reached through its entry:

```ts
// apps/backend/src/contexts/loyalty/infrastructure/repositories/typeorm-loyalty-tenant-eraser.repository.ts
export const EXPIRY_LOG_DELETE_BATCH_SQL = `DELETE FROM "loyalty"."balance_expiry_log"
     WHERE ctid IN (
       SELECT l.ctid FROM "loyalty"."balance_expiry_log" l
         JOIN "loyalty"."loyalty_entries" e ON e."id" = l."entry_id"
        WHERE e."tenant_id" = $1 LIMIT $2
     )
     RETURNING 1`;
```

Order matters: the log goes first, or the join would have nothing to find. The system-wide `expiry_sweep_state` row is deliberately kept.

### NOTIFICATION

Logs and templates. `notification_templates.tenant_id` is nullable for global defaults, and `WHERE "tenant_id" = $1` never matches `NULL`, so they survive with no extra code.

### BILLING: erase the person, keep the fiscal record

"Erasure" is not always `DELETE`. Tax law needs the charges; privacy law needs the personal data gone.

```ts
// apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-billing-tenant-eraser.repository.ts
    switch (table) {
      case 'signup_registrations':
        return deleteTenantRowsBatch(BILLING_SCHEMA, table, tenantId, limit);
      case 'billing_accounts':
        return this.anonymiseAccounts(tenantId, limit);
      case 'operator_audit':
        return this.blankAuditPayloads(tenantId, limit);
      case 'charges':
        return this.scrubChargeLinks(tenantId, limit);
    }
```

Because rows stay, "done" cannot mean "no rows". The port asks `hasPendingWork` (is there still a row with personal data?) instead of `hasRows`. The `UPDATE` batches pick rows by primary key, for the `ctid` reason above, and their `WHERE` matches only rows not yet scrubbed, which makes them idempotent. Deleting `signup_registrations` also frees the person to start a new trial (decision 11; the farming risk is accepted).

### PROVIDER: an external system you cannot roll back

This step cancels every open charge at the payment provider. It deletes nothing. It is the most instructive one, because a database transaction cannot cover a remote call.

The loop (`purge-provider-tenant-data.use-case.ts`):

```ts
    const hasAdapter = await this.settler.hasAdapter(input.tenantId);
    if (!hasAdapter) await this.settler.cancelOpenLocally(input.tenantId);
    const delivery = { attempted: 0 };
    while (hasAdapter && attemptsLeft(state)) {
      await this.waitUntilEligible(state, session);
      const pass = await this.runPass(input, session, state, delivery);
      state = pass.state;
      // The pass counter and its backoff are durable before the wait, so a replacement keeps the pacing.
      await session.saveCheckpoint({ ...state });
      if (pass.empty) break;
    }
    return this.complete(input, session, state);
```

and one charge:

```ts
    await session.saveCheckpoint({ ...state, inFlightId: charge.id });
    const result = await this.settler.settle(charge, input.correlationId);
    let next: PurgeProviderCheckpoint = {
      ...state,
      afterId: charge.id,
      inFlightId: null,
      paid: state.paid + (result.paid ? 1 : 0),
    };
```

Patterns to take away:

- **Write your intent before the call.** `inFlightId` is saved first. If the process dies, the next delivery looks that charge up and counts a payment that would otherwise be lost from the totals.
- **Cursor in the checkpoint.** `afterId` means a resume continues, not restarts.
- **Cancel locally first**, so nobody can pay while retries run.
- **Bounded retries with backoff:** 5 passes with waits of 2, 4, 8 and 16 s; three consecutive outages end a pass early.
- **Degrade, do not block.** After the last pass, unresolved charges become a `warning` in the step's metadata plus an alert. A dead provider must not prevent erasing personal data (decision 18).
- **Believe the database, not the call.** The settler's result only steers the retry; what is unresolved is re-read from the charge rows.
- Counts are **assigned** (`setCount`), never added, so a replay cannot double them.

### STORAGE and PLATFORM

STORAGE is in section 12. PLATFORM runs on `TenantPurgeRootRequested`, deletes chatbot, lead-form and hotsite data child-first, then the tenant row, then revalidates the public page:

```ts
// apps/backend/src/contexts/platform/application/use-cases/purge-tenant-root.use-case.ts
  private async erase(tenantId: string, session: TenantPurgeWorkSession): Promise<void> {
    await this.eraseChildren(tenantId, session);
    const slug = await this.eraseRoot(tenantId, session);
    // After the delete committed, outside any transaction: a failure throws, the kit releases the
    // lease and the redelivery finds the slug in the checkpoint.
    if (slug) {
      await session.renewLease();
      await this.frontend.revalidateOrThrow(slug);
    }
  }
```

Here is a subtle problem: after the row is deleted, where would a retry learn which page to revalidate? The delete uses `RETURNING "slug"`, and the slug is written to the checkpoint **in the same transaction** (the third argument of `eraseTable`). The slug is free for a new signup as soon as that commits.

PLATFORM goes last because the tenant row is what everything else hangs from, and because releasing the slug means "this tenant no longer exists".

---

## 7. Locks

| Lock | What it locks | Taken by | Protects against |
|---|---|---|---|
| B-R1 | subscription row `FOR UPDATE` | requester, discard, warning, reactivation, payment | purge racing a payment or reactivation |
| B-Q1 | partial unique index on jobs | the insert | a second job in flight |
| B-J1 | job row `FOR UPDATE` | record step, record failure, retry | double root request, double retry |
| P-K1 | work row `FOR UPDATE` | claim, each batch, finalize, release | two holders of one participant |
| B-C1 | charge rows | PROVIDER local cancel (after B-R1) | a payment settling the same charge |

`docs/LOCK_CATALOG.md` holds the order: **B-R1 → B-J1**, never the reverse, and P-K1 is taken alone. A fixed order is what prevents deadlocks. None of these is held across network I/O.

Each is a different one of the three primitives in the engineering rules: a constraint (B-Q1) when the rule is "no two such rows", a row lock when a row must be read and written consistently. `createIfAbsent` covers "the row does not exist yet" without an advisory lock.

**B-R1 decides the race with a payment or reactivation.** Whoever gets the lock first wins. A reactivation that wins clears the clock, and the purge's re-check refuses. A purge that wins sets `purge_requested_at`, and reactivation sees it and refuses, permanently. A payment that still lands is recorded, the purge continues, and `billing_payment_during_purge` is logged after commit so a human returns the money. Ikaro has no refund feature.

**One edge to know, from reading the code (not tested here).** `BUSY` returns normally, so the handler acknowledges that delivery. If a holder is killed mid-work, Pub/Sub can redeliver (60 s ack deadline, backoff from 10 s) before the 120 s lease expires; that redelivery is answered `BUSY` and consumed. The job then stays in progress until it shows as stalled and an operator retries. The comment on `claim()` names the operator retry as the way out, while the class comment's "a crash resumes at the last committed batch" is true only once something delivers again after the lease expires.

---

## 8. Access Lockout

From the commit that requests a purge, the tenant must be unusable, **including an exempt one**, which can never be `SUSPENDED` in the normal sense. So Billing's single access answer reads one column:

```ts
// apps/backend/src/contexts/billing/application/use-cases/get-tenant-access.use-case.ts
    if (subscription.purgeRequestedAt !== null) return this.purging();
...
  private purging(): TenantAccess {
    return {
      status: 'SUSPENDED',
      suspensionReason: null,
      operational: false,
      features: [],
      purging: true,
    };
  }
```

```ts
// packages/types/src/tenant-access.ts  (inside evaluateTenantAccess)
  if (access.purging === true) return 'TENANT_SUSPENDED';
  if (!access.operational) {
    const policy = requirement.policy ?? 'DEFAULT_DENY';
    return isAdmittedWhileSuspended(policy, role) ? 'ALLOW' : 'TENANT_SUSPENDED';
  }
```

The order is the point. A merely suspended tenant's manager can still open billing and pay; a purging tenant's manager cannot, because nothing may be written for it.

`purge_requested_at` is set once and never cleared. It also removes the subscription from every Billing job selector (`purgeRequestedAt IS NULL`), so nothing issues a new invoice to a tenant being erased. Billing keeps the subscription row after the tenant root is gone, so the answer stays "denied" rather than "not found": the guard fails open on errors, and a thrown not-found would let late events through.

`SUSPENDED` answers are cached for 10 s. After at least 24 hours of suspension that is irrelevant.

Note this adds no new flag and no new gate: M25's "one decision, one owner" still holds.

---

## 9. Late Events: Don't Recreate What You Erased

Events are delivered late and repeatedly. A handler that must run for suspended tenants (`skipWhenSuspended: false`) could write a row **after** the purge deleted everything. A second subscription option handles it:

```ts
// apps/backend/src/contexts/notification/infrastructure/events/tenant-purge-warning.handler.ts
      { skipWhenSuspended: false, skipWhenPurging: true },
```

The gated event bus acknowledges and drops such an event, and it **fails closed** for these subscriptions, the opposite of the M25 default:

```ts
// apps/backend/src/shared/infrastructure/event-bus/gated-event-bus.ts
    try {
      access = await this.access.getAccess(event.tenantId);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      if (options.skipWhenPurging) {
        throw new TenantAccessUnavailableError(consumerName, event.eventId, event.tenantId, reason);
      }
      // Fail open on a lookup error: a Billing read failure must never stop event delivery.
      ...
```

Ordinarily, delivering an email too many is better than losing all events during a Billing hiccup. For erasure, writing when unsure is worse than waiting for a redelivery.

Writers that are not event handlers check explicitly. Customer creation is pre-auth, so no guard sees it:

```ts
// apps/backend/src/contexts/customer/application/use-cases/find-or-create-customer.use-case.ts
    const access = await this.tenantAccess.getAccess(input.tenantId);
    if (access.purging === true) throw new CustomerTenantPurgingError(input.tenantId);
```

`ExpirePointsJob` and `NotifyExpiringPointsJob` each read `listPurgingTenantIds()` once per run and skip those tenants. Staff Google-account linking uses an update-only write, so an erased row stays erased.

There is no lock between "check" and "write", so a window of milliseconds remains. The verify passes make a leftover very unlikely; the plan records it as an accepted residual risk.

---

## 10. The Daily Sweep and the Seven-Day Warning

### The layers of a cron job

```
Cloud Scheduler -> Pub/Sub trigger -> TenantPurgeTriggerHandler   (calls one job, rethrows)
                                        -> RunTenantPurgeSweepJob  (pages, isolates failures)
                                             -> SweepTenantPurgeUseCase (one tenant)
                                                  -> TenantPurgeRequesterService
```

The scheduler job runs daily at `0 4 * * *` UTC in staging and is paused in production.

### Selection: cheap, over-broad, cross-tenant

```ts
// apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-subscription.sweep-queries.ts
  const query = sweepQuery(repo, 's.suspendedAt')
    .where("s.status = 'SUSPENDED'")
    .andWhere('NOT s.exempt')
    .andWhere('s.purgeRequestedAt IS NULL')
    .andWhere(
      `(
        (s.suspensionReason = 'SELF_DISCARD' AND s.suspendedAt <= :discardCutoff)
        OR ((s.suspensionReason IS NULL OR s.suspensionReason <> 'SELF_DISCARD') AND (
          (NOT s.hasEverPaid AND s.suspendedAt <= :neverPaidCutoff)
          OR (s.hasEverPaid AND s.suspendedAt <= :paidCutoff)
        ))
      )`,
      { ... },
    );
  return page(query, 's.suspendedAt', limit, after);
```

- `status = 'SUSPENDED'` is a **literal**, not a parameter: PostgreSQL uses a partial index only if it can prove the query implies the index's condition.
- **Keyset pagination** on `(suspended_at, tenant_id)`, not `OFFSET`. A tenant warned and waiting stays selected, so re-reading the first page would starve everyone behind it.
- This is one of the rare legitimate queries without a `tenant_id` filter: a system job, returning ids and instants only.

### Isolate failures, then still fail

The job sweeps each tenant in its own transaction, logs `billing_tenant_purge_run` with the outcomes, and **then** rethrows the first failure, so one bad tenant does not stop the others and the trigger is still redelivered.

### Deciding: warn or purge

```ts
// apps/backend/src/contexts/billing/application/use-cases/sweep-tenant-purge.use-case.ts
    const snapshot = await this.subscriptions.findFreshByTenantId(tenantId);
    if (snapshot === null) return { outcome: 'NOT_FOUND' };
    const now = this.clock.now();
    if (snapshot.isPurgeWarningDue(now)) {
      return { outcome: await this.warn(snapshot, correlationId) };
    }
    const reason = this.purgeReasonDue(snapshot, now);
    if (reason === null) return { outcome: 'UNCHANGED' };
    return { outcome: await this.requestOrSkip(tenantId, reason, correlationId) };
```

The unlocked read only picks a branch; each branch re-checks under B-R1. A refusal there is a normal outcome (`NOT_ADMITTED`), not an error.

### The date rule

```ts
// apps/backend/src/contexts/billing/domain/subscription.aggregate.ts
  get purgeAt(): Date | null {
    const nominal = this.nominalPurgeAt;
    if (nominal === null || this._purgeWarning7SentAt === null) return nominal;
    if (this._suspensionReason === 'SELF_DISCARD') return nominal;
    const afterWarning = this._purgeWarning7SentAt.getTime() + PURGE_WARNING_DAYS * DAY_MS;
    return new Date(Math.max(nominal.getTime(), afterWarning));
  }
```

**The effective date is the later of the deadline and warning + 7 days.** A never-paid tenant is warned from day 83 and erased from day 90. A tenant already far overdue when the sweep first runs is warned that day and still gets seven days. Age alone never erases.

`markPurgeWarned` sets the timestamp and raises `TenantPurgeWarning` from the aggregate, saved in one transaction, so there is exactly one warning per suspension. Reactivation clears the mark. The mark means "handed to Notification", not "delivered": a failing email is retried and alerted but does not hold the purge.

---

## 11. Discard and Operator Delete

### Discard is a suspension, not a delete

The manager's "Descartar este teste" erases nothing. It suspends the tenant with its own reason and lets the ordinary machinery finish a day later:

```ts
// apps/backend/src/contexts/billing/domain/subscription.aggregate.ts
  discard(now: Date, correlationId: string): boolean {
    if (this._purgeRequestedAt !== null) throw new PurgeInProgressError();
    if (this._exempt || this._hasEverPaid || !this.discardableState) {
      throw new DiscardNotAllowedError();
    }
    if (this._suspensionReason === 'SELF_DISCARD') return false;
    if (this._status === 'TRIALING') {
      this.suspend('SELF_DISCARD', now, correlationId, null);
      return true;
    }
    this._suspensionReason = 'SELF_DISCARD';
    this.addSuspended(this._suspendedAt ?? now, correlationId, null);
    return true;
  }
```

This design is worth studying: the lockout, the 24-hour rule, the sweep and the purge already existed, so discard needed almost no new machinery. A second click returns `false` and writes nothing (idempotent). A never-paid tenant already suspended for non-payment keeps its `suspendedAt`, so it waits no longer than it already has.

The accepted consequence: the slug is reusable only after the purge, about a day later.

The use case shows the minimal shape of a command: check the typed slug without a lock (it cannot change), then lock, ask the aggregate, save only if changed.

```ts
// apps/backend/src/contexts/billing/application/use-cases/discard-trial.use-case.ts
    return this.txManager.run(async () => {
      const subscription = await loadSubscriptionForUpdate(this.subscriptions, input.tenantId);
      const changed = subscription.discard(this.clock.now(), input.correlationId);
      if (changed) await this.subscriptions.save(subscription);
      // Suspended by `discard`, so the date exists: `suspended_at + 24 h`.
      return { purgeAt: (subscription.purgeAt as Date).toISOString() };
    });
```

The route is `POST /billing/discard` in `billing.controller.ts`; the tenant comes from `RequestContext`, never from the body.

### Operator delete

```ts
// apps/backend/src/contexts/billing/infrastructure/controllers/billing-owner-operator.controller.ts
@Controller('billing/operator')
@NoFeatureGate()
@SuspensionAccess('ANY_AUTHENTICATED')
@UseGuards(ManagerRoleGuard, PlatformOwnerGuard)
export class BillingOwnerOperatorController {
...
  @Post('accounts/:tenantId/delete')
  @HttpCode(HttpStatus.ACCEPTED)
  deleteAccount(
    @Param('tenantId', CanonicalParseUUIDPipe) tenantId: string,
    @Body(new ZodValidationPipe(OwnerDeleteTenantSchema)) { confirmSlug }: OwnerDeleteTenantDto,
    @Headers('x-correlation-id') correlationId: string,
  ): Promise<OperatorDeleteTenantUseCaseResult> {
    return this.deleteTenant
      .execute({ tenantId, confirmSlug, correlationId, operator: this.operator() })
      .catch(mapBillingError);
  }
```

NestJS in one route: **guards** decide who may call (a manager, of Ikaro's own tenant), a **pipe** validates input with Zod, `202 Accepted` says "started, not finished", and `.catch(mapBillingError)` turns domain errors into HTTP problems. The controller has no logic. The use case checks the typed slug and hands over to the requester of section 3.

### Retry

`POST accounts/:tenantId/purge/retry` resumes a `FAILED` job, or one **stalled** (no committed progress for 60 minutes, `PURGE_STALL_MINUTES`). Stall is computed on read from `updated_at` of the job and work rows; there is no monitor and no auto-repair.

```ts
// apps/backend/src/contexts/billing/application/use-cases/retry-tenant-purge.use-case.ts
      if (job.status === 'FAILED') {
        job.retry();
      } else if (!(await this.isStalled(job, now))) {
        throw new IllegalPurgeJobTransitionError(job.status, 'retry');
      }
      await this.jobs.save(job);
      await this.audits.save( ... action: 'RETRY_PURGE' ... );
      const phase = rootRequested(job) ? 'ROOT' : 'REQUESTED';
      await this.outbox.publish( ... );
```

Retry is just "publish the phase event again". It is safe only because of section 5: finished participants replay their stored result, unfinished ones resume from their checkpoint. **Idempotency is what makes recovery this simple.**

---

## 12. Storage Paging

A tenant can have millions of objects, and a bucket has no transaction and no "delete folder".

```ts
// apps/backend/src/shared/infrastructure/gcs/gcs-signed-url.adapter.ts
    // One listing page, no auto-pagination: the caller drains by calling again until 0.
    const [files] = await target.getFiles({ prefix, maxResults: maxObjects, autoPaginate: false });
    let deleted = 0;
    for (let start = 0; start < files.length; start += DELETE_PREFIX_CONCURRENCY) {
      const slice = files.slice(start, start + DELETE_PREFIX_CONCURRENCY);
      const outcomes = await Promise.all(slice.map((file) => deleteIfPresent(file)));
      deleted += outcomes.filter(Boolean).length;
    }
    return { listed: files.length, deleted };
```

The port deliberately does **one bounded page**, so the caller can check its time budget and renew its lease between calls. `listed` and `deleted` are separate: "nothing left" is `listed === 0`, while `deleted` never overstates.

A bulk delete by prefix is dangerous, so the prefix is validated:

```ts
// apps/backend/src/shared/domain/assert-storage-prefix.ts
  const segments = prefix.split('/');
  // `a/b/` splits into ['a', 'b', '']: the last entry is the empty one after the trailing slash.
  const isFolderPath = segments.length >= 3 && segments.at(-1) === '';
  if (!isFolderPath || segments.slice(0, -1).includes('')) {
    throw new InvalidStoragePrefixError(prefix);
  }
```

`tenants/<id>/` passes; `tenants/` (everyone) and `tenants/<id>` (also matches longer ids) do not. `tenantStoragePrefixes()` additionally requires a UUID and names the three folders: `tenants/<id>/` in the private and public buckets, and `tmp/<id>/` in the private one.

The use case drains each folder:

```ts
// apps/backend/src/contexts/platform/application/use-cases/purge-tenant-storage.use-case.ts
    for (let batch = 0; batch < STORAGE_MAX_BATCHES; batch++) {
      // Ends this delivery with the checkpoint as it stands and enqueues the continuation.
      if (session.remainingMs() < STORAGE_BATCH_MARGIN_MS)
        session.continueWith({ ...session.checkpoint });
      const { listed, deleted } = await this.storage.deletePrefix(
        folder.prefix,
        folder.bucket,
        STORAGE_BATCH_SIZE,
      );
      // Empty is what the listing says; the count is only what this call removed.
      if (listed === 0) return total;
      total += deleted;
      await this.record(folder.countKey, deleted, session);
    }
```

The network call is **outside** any transaction; only the count is recorded inside one. A crash between the two loses up to one batch from the count, never from the erasure. The counts are a lower bound; the final verify pass over all folders is the proof. No page token is kept: deleted objects vanish from the listing, so "list the first page again" always makes progress.

In the staging drill a tenant with 1,050 objects under one prefix (above the page size of 1000) was erased and the completion line reported all 1,050, which proved the paging against real GCS.

---

## 13. Alerts and Operations

An asynchronous process has no user waiting for it, so failure must be made visible. M27 adds no metrics code: the application writes a **structured log line**, and Terraform turns it into a log-based metric and an alert.

```hcl
# infra/terraform/modules/monitoring/billing_alerts.tf
    job_failed = {
      title       = "job failed"
      filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.message=\"billing_purge_job_failed\""
      ...
```

| Log line | Means | Operator does |
|---|---|---|
| `billing_purge_job_failed` | permanent error, job `FAILED` | fix the cause, retry |
| `billing_purge_provider_incomplete` | charges still open at the provider | cancel by hand |
| `billing_payment_during_purge` | money arrived for a tenant being erased | return by hand |
| `notification_purge_warning_failed` | warning email failed (severity `WARNING`) | check it was retried |

Two more signals: a dead-lettered purge message (a transient error that outlasted Pub/Sub's 5 attempts) matches the shared DLQ alert, and a "did not run" alert watches the daily `billing_tenant_purge_run` line. The four purge-signal policies stay enabled even while the scheduler is paused, because a manual delete, a discard and a retry run regardless.

The log text is a **contract**: the handler comments say not to rename `notification_purge_warning_failed`, because a metric filter reads it. Runbook entries are in `docs/RUNBOOKS.md` § Billing.

`tenant_purge_completed` is logged once, after the commit, with per-table counts and no personal data. It is also how you find purged tenants again after a database restore: run the ordinary delete for each (decision 19). An earlier plan for immutable evidence objects in a protected bucket was dropped as machinery for a rare, harmless case.

---

## 14. What Is Not Erased

Know the limits before promising anyone "everything is gone": `shared.outbox` and `shared.inbox` (swept after 14 days), database backups (7 retained), GCS soft-delete (7 days), Cloud Logging, dead-letter messages, CDN caches, the payment provider's customer, paid payments and NFS-e, and Billing's subscriptions, charges, charge lines, `provider_events` and the purge job itself. There is no data export before erasure.

---

## 15. Takeaways

1. **Make a long destructive process a durable aggregate.** State in a row survives restarts; state in memory does not.
2. **Publish through the outbox, in the same transaction as the state change.**
3. **Each context erases its own data.** A shared kit holds the hard parts; participants stay a few lines.
4. **Assume redelivery.** Unique keys, stored results, leases with a generation number.
5. **Short transactions, no network inside them.** Record intent before an external call.
6. **Separate "retry" from "stop".** Classify errors; default to transient.
7. **Fail closed when the action cannot be undone**, even where the rest of the system fails open.
8. **A waiting period can replace a lock.** S03c is the example of machinery worth throwing away.
9. **Reuse a state you already have.** Discard is a suspension with a reason.
10. **Verify, don't assume.** Every eraser re-checks that nothing is left.

---

## 16. What This Document Does Not Cover or Verify

- Excerpts were read from the named files; some are condensed with `...`. No test, script or cloud command was run.
- The staging results (1,050 objects, warning and purge runs) are the plan's recorded evidence.
- Not yet proven, per the plan: the daily schedule selecting a tenant by itself, seven real days between warning and erasure, the operator CLI `delete` from the relay VM, and the 180-day paid path live. Production activation is deferred (M26-S39).
- The web screens, BFF routes and CLI verbs (S18, S19, S20) are not taught with excerpts.
- `docs/discovery/tenant-purge/tenant-purge.md` still mentions the dropped write lock (P-W1) and deactivate action in places; its header amendment overrides them.
