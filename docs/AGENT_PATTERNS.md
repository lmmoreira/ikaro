# Agent Patterns — Ikaro

> **When to load:** writing any backend, test, BFF, notification or web form code: token-efficient code skeletons distilled from real files; the rules they follow are in `docs/CODE_STANDARDS.md` and `docs/ENGINEERING_RULES_SHARED.md`.
> **Tags:** agent-process, backend, web

> Token-efficient code templates. Load this whenever writing any code (§10 maps it to "Writing any code").
> Each skeleton is distilled from a real file in the repo — copy and substitute `Xxx`/`xxx`/`XXX` with your context name.
> Canonical source files are noted in each section — read them only when you need something the skeleton doesn't cover.

---

## Backend — Core Patterns

### 1. Repository Port

```typescript
// src/contexts/<ctx>/application/ports/xxx-repository.port.ts
import { XxxAggregate } from '../../domain/xxx.aggregate';

export const XXX_REPOSITORY = Symbol('IXxxRepository');

export interface IXxxRepository {
  findById(id: string, tenantId: string): Promise<XxxAggregate | null>;
  findAllByTenant(tenantId: string, filters?: XxxFilters): Promise<XxxAggregate[]>;
  save(entity: XxxAggregate): Promise<void>;
}
```

**Not enforced today:** most ports declare only the methods a caller needs (e.g. `customer-repository.port.ts` has no `findAllByTenant`). Every tenant-scoped method still takes `tenantId`.

**Applies to `shared/infrastructure/` cross-cutting classes too, not just bounded-context aggregates.** Any class outside a `typeorm-xxx.repository.ts` file that touches `@InjectRepository`, `Repository<T>.query()`, raw SQL, or `EntityManager` directly has the same problem a context's use case would have — extract the port to `shared/ports/xxx-repository.port.ts` and the adapter to `shared/infrastructure/<feature>/typeorm-xxx.repository.ts`. Worked example: `shared/infrastructure/outbox/typeorm-outbox.repository.ts` — `OutboxPublisher`/`OutboxRelayService` originally embedded every `INSERT`/`SELECT ... FOR UPDATE SKIP LOCKED`/`UPDATE`/`DELETE` statement directly before this split (TD24 D13; see `docs/ANTI_PATTERNS.md`).

**Transaction boundary:** a repository port describes reads/writes only. Do not add `runInTransaction(...)` to it and do not pass `EntityManager` through it. The use case/service injects `ITransactionManager` and owns the short transaction; the TypeORM repository adapter joins the ambient manager with `getActiveEntityManager()`. If the flow includes external I/O, claim durable work in one short transaction, perform I/O outside it, then mark/release in another short transaction.

**Checklist before writing a new class in `shared/infrastructure/` (or any infrastructure folder):**
1. Does it touch a database or raw SQL directly? → extract a repository port first (above), even if there's only one call site today.
2. Does it implement more than one interface/port? → confirm each interface's methods are actually invoked through the token *this* class will occupy — not merely carried along by DI alias chaining (`docs/ANTI_PATTERNS.md`'s ISP-via-alias-chaining row).
3. Is its DI registration a `useExisting` alias of a functional token that's expected to be rebound to a different implementation later? → make this class the anchor bare provider instead, and have the functional token(s) alias *it* (`docs/ANTI_PATTERNS.md`'s anchor-direction row).

---

### 2. Domain Error Class

```typescript
// src/contexts/<ctx>/domain/errors/xxx-domain.error.ts
export class XxxDomainError extends Error {
  readonly code: XxxErrorCode; // from @ikaro/types
  readonly field?: string;

  constructor(message: string, code: XxxErrorCode, field?: string) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype); // required — instanceof fails without this
    this.name = 'XxxDomainError';
    this.code = code;
    this.field = field;
  }
}

export class XxxNotFoundError extends XxxDomainError {
  constructor(id: string) {
    super(`Xxx not found: ${id}`, XxxErrorCode.NOT_FOUND);
    this.name = 'XxxNotFoundError';
  }
}

export class XxxInvalidStateError extends XxxDomainError {
  constructor(message: string) {
    super(message, XxxErrorCode.INVALID_STATE);
    this.name = 'XxxInvalidStateError';
  }
}
```

---

### 3. Error Mapper

```typescript
// src/contexts/<ctx>/infrastructure/http/xxx-error.mapper.ts
import { HttpStatus } from '@nestjs/common';
import { throwProblemDetail } from '@ikaro/nestjs-http';
import { mapSharedAddressError } from '../../../../shared/http/address-validation-error.mapper';
import { mapSharedVoError } from '../../../../shared/http/vo-validation-error.mapper';
import { XxxDomainError, XxxNotFoundError } from '../../domain/errors/xxx-domain.error';

export function mapXxxError(err: unknown): never {
  mapSharedAddressError(err); // only when the context accepts an Address
  mapSharedVoError(err); // shared value-object validation errors
  if (err instanceof XxxNotFoundError) {
    throw throwProblemDetail(HttpStatus.NOT_FOUND, err.code, err.message, err.field);
  }
  if (err instanceof XxxDomainError) {
    throw throwProblemDetail(HttpStatus.BAD_REQUEST, err.code, err.message, err.field);
  }
  if (err instanceof Error) throw err;
  throw new Error(`Unexpected error: ${String(err)}`);
}
```

`code` is mandatory on every Problem Details body: the domain error carries a typed `code` (and optional `field`) from `@ikaro/types`, as `CustomerDomainError` does in `apps/backend/src/contexts/customer/domain/errors/customer-domain.error.ts`.

Canonical example: `apps/backend/src/contexts/customer/infrastructure/http/customer-error.mapper.ts`

---

### 4. Zod DTO Schema

```typescript
// src/contexts/<ctx>/application/dtos/update-xxx.dto.ts
import { z } from 'zod';

export const UpdateXxxSchema = z.object({
  name: z.string().min(1).optional(),
  serviceId: z.uuid(),          // z.uuid() — NOT z.string().uuid() (Zod v4); never `tenantId` (RequestContext, §6)
  email: z.email().optional(),  // z.email() — NOT z.string().email() (Zod v4)
  field: z.string().nullable().optional(),
});

export type UpdateXxxDto = z.infer<typeof UpdateXxxSchema>;
```

**When NOT to add a Zod schema:** if the DTO only carries a `bookingId` (or similar) that comes from a `@Param` decorated with `CanonicalParseUUIDPipe`, there is no request body to validate — a Zod schema is dead code. Use a plain TypeScript interface instead:

```typescript
// src/contexts/<ctx>/application/dtos/approve-xxx.dto.ts
// No Zod — bookingId comes from CanonicalParseUUIDPipe on the @Param
export interface ApproveXxxDto {
  bookingId: string;
}
```

Canonical examples: `approve-booking.dto.ts`, `cancel-booking-as-admin.dto.ts`

---

### 5. Use Case — Read (no write)

> **Naming:** Input type = `{ClassName}Input` · Output type = `{ClassName}Result` (`ClassName` includes the `UseCase` suffix, e.g. `CreateBookingUseCaseInput`) — both defined in the use case file. HTTP request/query schemas stay in `dtos/` as `{Action}Schema` + `{Action}Dto` (HTTP-layer only). Never pass a Zod-inferred DTO directly as the use case input type.
>
> **No `RequestContext` in use cases.** The controller extracts `tenantId`, `actorId`, `correlationId`, and any `settings.*` fields from `RequestContext` and forwards them as plain DTO fields. Use cases are pure functions of their input — safe to call from event handlers, scheduled jobs, and cross-context adapters.

```typescript
// src/contexts/<ctx>/application/use-cases/get-xxx.use-case.ts
import { Inject, Injectable } from '@nestjs/common';
import { XxxNotFoundError } from '../../domain/errors/xxx-domain.error';
import { IXxxRepository, XXX_REPOSITORY } from '../ports/xxx-repository.port';

export type GetXxxUseCaseInput = {
  tenantId: string;
  actorId: string;
};

export type GetXxxUseCaseResult = {
  id: string;
  tenantId: string;
  // ... other serialisable fields (no VO types — use .value, .address, .toJSON())
};

@Injectable()
export class GetXxxUseCase {
  constructor(
    @Inject(XXX_REPOSITORY) private readonly repo: IXxxRepository,
  ) {}

  async execute(dto: GetXxxUseCaseInput): Promise<GetXxxUseCaseResult> {
    const entity = await this.repo.findById(dto.actorId, dto.tenantId);
    if (!entity) throw new XxxNotFoundError(dto.actorId);
    return {
      id: entity.id,
      tenantId: entity.tenantId,
      // map VO fields: entity.email.address, entity.phone?.value ?? null
    };
  }
}
```

Canonical example: `apps/backend/src/contexts/customer/application/use-cases/get-customer-by-id.use-case.ts`

---

### 6. Use Case — Write (with transaction; events drained by the repository)

```typescript
// src/contexts/<ctx>/application/use-cases/update-xxx.use-case.ts
import { Inject, Injectable } from '@nestjs/common';
import { ITransactionManager, TRANSACTION_MANAGER } from '../../../../shared/ports/transaction-manager.port';
import { XxxNotFoundError } from '../../domain/errors/xxx-domain.error';
import { IXxxRepository, XXX_REPOSITORY } from '../ports/xxx-repository.port';

export type UpdateXxxUseCaseInput = {
  tenantId: string;
  actorId: string;
  correlationId: string;
  // ... HTTP body fields merged in by the controller (never add these to the Zod schema)
  name?: string;
  field?: string | null;
};

export type UpdateXxxUseCaseResult = { id: string /* ... */ };

@Injectable()
export class UpdateXxxUseCase {
  constructor(
    @Inject(XXX_REPOSITORY) private readonly repo: IXxxRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: ITransactionManager,
  ) {}

  async execute(dto: UpdateXxxUseCaseInput): Promise<UpdateXxxUseCaseResult> {
    // 1. Load BEFORE the transaction (reads are outside txManager.run)
    const entity = await this.repo.findById(dto.actorId, dto.tenantId);
    if (!entity) throw new XxxNotFoundError(dto.actorId);

    // 2. Partial-update pattern (when fields are optional)
    const name = dto.name ?? entity.name;
    const field = dto.field === undefined ? entity.field : dto.field; // use === undefined for nullable fields

    // 3. Mutate via aggregate method (records domain events internally)
    entity.update(name, field);

    // 4. Write inside transaction
    await this.txManager.run(() => this.repo.save(entity));

    // 5. No event flush here: for an event-emitting aggregate, repo.save() drains its domain
    //    events into the outbox inside the same transaction (ENGINEERING_RULES_BACKEND.md,
    //    "Aggregate domain events → outbox (repo auto-flush)"). Never inject EVENT_BUS or call
    //    clearDomainEvents() in a use case. A method that changes no state publishes through
    //    IDomainEventPublisher.publishPending(aggregate) instead of a save().

    return { id: entity.id /* ... */ };
  }
}
```

**Partial-update field resolution:**
- `dto.field ?? entity.field` — for fields that can't be explicitly nulled
- `dto.field === undefined ? entity.field : dto.field` — for nullable fields where `null` means "clear"

Canonical example: `apps/backend/src/contexts/customer/application/use-cases/update-customer-profile.use-case.ts`

---

### 7. Backend Controller

```typescript
// src/contexts/<ctx>/infrastructure/controllers/xxx.controller.ts
import { Body, Controller, Get, HttpCode, HttpStatus, Patch, UseGuards } from '@nestjs/common';
import { RequestContext } from '../../../../shared/request/request-context';
import { RequiresFeature, SuspensionAccess, ZodValidationPipe } from '@ikaro/nestjs-http';
import { CustomerRoleGuard } from '../../../../shared/guards/customer-role.guard';
import { mapXxxError } from '../http/xxx-error.mapper';
import { UpdateXxxDto, UpdateXxxSchema } from '../../application/dtos/update-xxx.dto';
import { GetXxxUseCase, GetXxxUseCaseResult } from '../../application/use-cases/get-xxx.use-case';
import { UpdateXxxUseCase, UpdateXxxUseCaseResult } from '../../application/use-cases/update-xxx.use-case';

@Controller('xxxs')
@RequiresFeature('HOTSITE') // pick the feature, or @NoFeatureGate (CI: tenant-access-route-metadata)
@SuspensionAccess('DEFAULT_DENY') // pick the suspension policy
@UseGuards(CustomerRoleGuard) // pick the role guard
export class XxxController {
  constructor(
    private readonly getXxx: GetXxxUseCase,
    private readonly updateXxx: UpdateXxxUseCase,
    private readonly ctx: RequestContext,  // controller extracts context; use cases never inject it
  ) {}

  @Get('me')
  getMe(): Promise<GetXxxUseCaseResult> {
    const { tenantId, actorId } = this.ctx;
    return this.getXxx.execute({ tenantId, actorId: actorId! }).catch(mapXxxError);
  }

  @Patch('me')
  @HttpCode(HttpStatus.OK)
  updateMe(
    @Body(new ZodValidationPipe(UpdateXxxSchema)) body: UpdateXxxDto,
  ): Promise<UpdateXxxUseCaseResult> {
    const { tenantId, actorId, correlationId } = this.ctx;
    return this.updateXxx
      .execute({ ...body, tenantId, actorId: actorId!, correlationId })
      .catch(mapXxxError);
  }
}
```

**Controller rules (non-negotiable):**
- Controller is the **only** layer that injects `RequestContext`. Extract `tenantId`, `actorId`, `correlationId`, and any `settings.*` values here; forward as DTO fields to the use case.
- One-liner method body: `return this.useCase.execute(input).catch(mapXxxError)`
- Never `throw` inside a controller method — synchronous `throw` bypasses `.catch(mapXxxError)`
- No business logic — controllers call use cases only

Canonical example: `apps/backend/src/contexts/customer/infrastructure/controllers/customer.controller.ts`

---

### 8. Backend Module

```typescript
// src/contexts/<ctx>/xxx.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransactionManagerModule } from '../../shared/infrastructure/transaction-manager.module';
import { RequestModule } from '../../shared/request/request.module';
import { XXX_REPOSITORY } from './application/ports/xxx-repository.port';
import { GetXxxUseCase } from './application/use-cases/get-xxx.use-case';
import { UpdateXxxUseCase } from './application/use-cases/update-xxx.use-case';
import { XxxController } from './infrastructure/controllers/xxx.controller';
import { XxxEntity } from './infrastructure/entities/xxx.entity';
import { TypeOrmXxxRepository } from './infrastructure/repositories/typeorm-xxx.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([XxxEntity]),
    RequestModule,             // always — controller injects RequestContext; RequestModule is NOT @Global()
    TransactionManagerModule, // always — write use cases use ITransactionManager
    // AuditLogModule,        // add when the context has domain events: its XxxAuditLogHandler subscribes each one (events publish via the repository/outbox; EventBusModule is @Global)
    // OtherContextModule,    // add only if cross-context port+adapter needed (import the module, not its repo token)
  ],
  controllers: [XxxController],
  providers: [
    { provide: XXX_REPOSITORY, useClass: TypeOrmXxxRepository },
    GetXxxUseCase,
    UpdateXxxUseCase,
  ],
  exports: [
    // Export read use cases only when another context's adapter injects them.
    // Prefer GetXxxByIdUseCase or broad GetXxxsUseCase with filter DTOs.
  ],
})
export class XxxModule {}
```

Canonical example: `apps/backend/src/contexts/customer/customer.module.ts`

---

### 9. HTTP Request File

```http
# apps/backend/http/<ctx>/xxxs.http
@baseUrl    = http://localhost:3001
@tenantId   = 10000000-0000-4000-8000-000000000001
@actorId    = 20000000-0000-4000-8000-000000000001

### GET /xxxs/me — happy path
GET {{baseUrl}}/xxxs/me
X-Tenant-ID: {{tenantId}}
X-Actor-ID: {{actorId}}
X-Actor-Type: CUSTOMER
X-Actor-Role: CUSTOMER
X-Correlation-ID: test-corr-id

###

### PATCH /xxxs/me — partial update
PATCH {{baseUrl}}/xxxs/me
Content-Type: application/json
X-Tenant-ID: {{tenantId}}
X-Actor-ID: {{actorId}}
X-Actor-Type: CUSTOMER
X-Actor-Role: CUSTOMER
X-Correlation-ID: test-corr-id

{
  "field": "new-value"
}

###

### GET /xxxs/me — 404 (unknown actorId)
GET {{baseUrl}}/xxxs/me
X-Tenant-ID: {{tenantId}}
X-Actor-ID: 00000000-0000-4000-8000-000000009999
X-Actor-Type: CUSTOMER
X-Actor-Role: CUSTOMER
X-Correlation-ID: test-corr-id
```

Required: one happy-path block + one block per 4xx case. Every endpoint must have a `.http` file.

Canonical example: `apps/backend/http/customer/customers.http`

---

## Test Patterns

### Test Utilities — Complete Reference

These tables are **not exhaustive** — they show the common entries. `ls` the directory and `grep` the production module for the full set before writing a new double, builder, helper or world (a spec that rebuilds what a module or a harness option already provides is a defect, `docs/ENGINEERING_RULES_TESTING.md` § An integration spec takes every bean from its context's integration app): `apps/backend/src/test/{builders/<ctx>,infrastructure,repositories,factories,utils}`. Builder contexts: `billing`, `booking`, `customer`, `loyalty`, `notification`, `platform`, `shared`, `staff`; `infrastructure/` holds about 40 `InMemory*` port doubles and `repositories/` about 45 in-memory repositories (including `billing/` and `loyalty/`); `utils/` also has `loyalty-integration-app.ts`, `platform-integration-app.ts` and `staff-integration-app.ts`.

#### Helpers (`apps/backend/src/test/utils/`)

| File | Export | Signature | Use for |
|------|--------|-----------|---------|
| `actor-headers.ts` | `actorHeaders` | `(tenantId, actorId, role?, correlationId?)` → `Record<string, string>` | supertest `.set()` calls in integration specs |
| `wait-for.ts` | `waitFor` | `(condition: () => Promise<boolean>, timeoutMs = 8000)` | polling async side effects in story integration specs |
| `date-helpers.ts` | `futureDate`, `pastDate`, `addDays`, `nextWeekday` | `YYYY-MM-DD` strings, UTC | any date a spec needs — see `docs/TESTING_STRATEGY.md` § Shared date helpers (mandatory — never inline) |
| `address-helpers.ts` | `testAddress`, `testAddressProps` | `testAddress(overrides?, countryCode = 'BR')` → `Address`; `testAddressProps(overrides?)` → `AddressProps` | any `Address` a spec needs — see `docs/TESTING_STRATEGY.md` § Shared address helper (mandatory — never inline) |
| `booking-integration-app.ts` | `createBookingIntegrationApp` | `(options?: { extraModules?, extraProviders?, overrideProviders?, useRealOutbox?, outboxConfig? })` → `{ app, ds, eventBus, moduleRef }` | booking context integration tests (`extraProviders` adds root providers such as an `APP_GUARD`) |
| `customer-integration-app.ts` | `createCustomerIntegrationApp` | `(options?: CustomerIntegrationAppOptions)` → `{ app, ds }` | customer context integration tests |
| `notification-integration-app.ts` | `createNotificationIntegrationApp` | `(options: { dispatcher, … })` (`dispatcher` required) → `{ app, ds, eventBus }` | notification context integration tests |
| `billing-integration-app.ts` | `createBillingIntegrationApp` | `(options?: { extraProviders?, overrideProviders?, appEnv?, gatedEventBus?, useRealOutbox?, failableOutbox?, outboxConfig? })` → `{ app, ds, eventBus }` | billing context integration tests; `failableOutbox` for a rollback-on-publish-failure spec |
| `loyalty-integration-app.ts`, `platform-integration-app.ts` | `createLoyaltyIntegrationApp`, `createPlatformIntegrationApp` | `(options?: { extraProviders?, useRealOutbox?, outboxConfig?, … })` → `{ app, ds, eventBus, … }` | loyalty and platform context integration tests |
| `outbox-rows.ts` | `findOutboxRows`, `deleteOutboxRows` | `findOutboxRows(ds, { tenantIds?, eventName? })` → rows with the entity's property names; `deleteOutboxRows(ds, tenantIds)` (inbox claims first) | reading and cleaning `shared.outbox` in any integration spec — never copy the SQL |
| `outbox-env.ts` | `setOutboxEnv` | `(config: Record<string, string \| number \| boolean>)` | the `OUTBOX_*` values a real outbox reads; the apps' `outboxConfig` calls it |

#### Builders (`apps/backend/src/test/builders/<ctx>/`)

| Context | Aggregate builder | Entity builder |
|---------|------------------|----------------|
| `customer` | `customer.builder.ts` → `CustomerBuilder` | `customer-entity.builder.ts` → `CustomerEntityBuilder` |
| `staff` | `staff.builder.ts` → `StaffBuilder` | `staff-entity.builder.ts` → `StaffEntityBuilder` |
| `booking` | `booking.builder.ts` → `BookingBuilder` | `booking-entity.builder.ts` → `BookingEntityBuilder` |
| `platform` | `platform/tenant.builder.ts` → `TenantBuilder` | `platform/tenant-entity.builder.ts` → `TenantEntityBuilder` |

#### InMemory infrastructure (`apps/backend/src/test/infrastructure/`)

| File | Class | Use for |
|------|-------|---------|
| `in-memory-transaction-manager.ts` | `InMemoryTransactionManager` | All unit + controller specs |
| `in-memory-event-bus.ts` | `InMemoryEventBus` | Unit specs; integration app override |
| `in-memory-booking-customer.port.ts` | `InMemoryBookingCustomerPort` | Booking context unit specs |
| `in-memory-notification-dispatcher.ts` | `InMemoryNotificationDispatcher` | Notification unit specs |
| `in-memory-notification-staff.port.ts` | `InMemoryNotificationStaffPort` | Notification unit specs |
| `in-memory-notification-platform.port.ts` | `InMemoryNotificationPlatformPort` | Notification unit specs |
| `in-memory-booking-availability.ts` | `InMemoryBookingAvailabilityPort` | Booking unit specs |
| `in-memory-cache.port.ts` | `InMemoryCachePort` | Any `CachingXxxRepository` unit spec — `.has(key)` for state assertions, `failNextGet/Set/Del(err)` for error-path tests |

#### InMemory repositories (`apps/backend/src/test/repositories/<ctx>/`)

| File | Class |
|------|-------|
| `customer/in-memory-customer.repository.ts` | `InMemoryCustomerRepository` |
| `staff/in-memory-staff.repository.ts` | `InMemoryStaffRepository` |
| `booking/in-memory-booking.repository.ts` | `InMemoryBookingRepository` |
| `notification/in-memory-notification-log.repository.ts` | `InMemoryNotificationLogRepository` |
| `platform/in-memory-tenant.repository.ts` | `InMemoryTenantRepository` |

#### Factories

| File | Class | Builds |
|------|-------|--------|
| `factories/request-context.factory.ts` | `RequestContextBuilder` | `RequestContext` stubs for unit/controller specs |

---

### 10. Aggregate Builder

```typescript
// src/test/builders/<ctx>/xxx.builder.ts
import { XxxAggregate } from '../../../contexts/<ctx>/domain/xxx.aggregate';

export class XxxBuilder {
  private tenantId = '10000000-0000-4000-8000-000000000001';
  private field = 'default-value';

  withTenantId(tenantId: string): this {
    this.tenantId = tenantId;
    return this;
  }

  withField(field: string): this {
    this.field = field;
    return this;
  }

  build(): XxxAggregate {
    const agg = XxxAggregate.create(this.tenantId, this.field);
    agg.clearDomainEvents(); // builders don't produce events — tests assert events explicitly
    return agg;
  }
}
```

---

### 11. Entity Builder

```typescript
// src/test/builders/<ctx>/xxx-entity.builder.ts
import { uuidv7 } from '../../../shared/domain/uuid-v7';
import { XxxEntity } from '../../../contexts/<ctx>/infrastructure/entities/xxx.entity';

export class XxxEntityBuilder {
  private id = uuidv7();              // always uuidv7() — never Date.now() or Math.random()
  private tenantId = '10000000-0000-4000-8000-000000000001';
  private field = 'default';
  private readonly createdAt = new Date('2026-01-01T00:00:00Z');
  private readonly updatedAt = new Date('2026-01-01T00:00:00Z');

  withId(id: string): this { this.id = id; return this; }
  withTenantId(tenantId: string): this { this.tenantId = tenantId; return this; }
  withField(field: string): this { this.field = field; return this; }

  build(): XxxEntity {
    const e = new XxxEntity();
    e.id = this.id;
    e.tenantId = this.tenantId;
    e.field = this.field;
    e.createdAt = this.createdAt;
    e.updatedAt = this.updatedAt;
    return e;
  }
}
```

---

### 12. InMemory Repository

```typescript
// src/test/repositories/<ctx>/in-memory-xxx.repository.ts
import { IXxxRepository } from '../../../contexts/<ctx>/application/ports/xxx-repository.port';
import { XxxAggregate } from '../../../contexts/<ctx>/domain/xxx.aggregate';

export class InMemoryXxxRepository implements IXxxRepository {
  private readonly store = new Map<string, XxxAggregate>();

  async findById(id: string, tenantId: string): Promise<XxxAggregate | null> {
    const entity = this.store.get(id);
    return entity?.tenantId === tenantId ? entity : null; // tenant isolation enforced even in-memory
  }

  async findAllByTenant(tenantId: string): Promise<XxxAggregate[]> {
    return [...this.store.values()].filter((e) => e.tenantId === tenantId);
  }

  async save(entity: XxxAggregate): Promise<void> {
    this.store.set(entity.id, entity);
  }
}
```

---

### 13. Unit Spec — Use Case

```typescript
// src/contexts/<ctx>/application/use-cases/get-xxx.use-case.spec.ts
import { XxxNotFoundError } from '../../domain/errors/xxx-domain.error';
import { XxxBuilder } from '../../../../test/builders/<ctx>/xxx.builder';
import { InMemoryXxxRepository } from '../../../../test/repositories/<ctx>/in-memory-xxx.repository';
import { GetXxxUseCase } from './get-xxx.use-case';

const TENANT_A = '10000000-0000-4000-8000-000000000011'; // unique across ALL spec files in the project

describe('GetXxxUseCase', () => {
  let useCase: GetXxxUseCase;
  let repo: InMemoryXxxRepository;
  let entityId: string;

  beforeEach(async () => {
    repo = new InMemoryXxxRepository();
    const entity = new XxxBuilder().withTenantId(TENANT_A).build();
    await repo.save(entity);
    entityId = entity.id;
    useCase = new GetXxxUseCase(repo); // no RequestContext — pass context fields via DTO
  });

  it('returns the entity for the actor', async () => {
    const result = await useCase.execute({ tenantId: TENANT_A, actorId: entityId });
    expect(result.id).toBeDefined();
  });

  it('throws XxxNotFoundError when actor has no matching entity', async () => {
    await expect(
      useCase.execute({ tenantId: TENANT_A, actorId: '00000000-0000-4000-8000-000000009999' }),
    ).rejects.toBeInstanceOf(XxxNotFoundError);
  });

  it('throws XxxNotFoundError when tenantId does not match (tenant isolation)', async () => {
    const TENANT_B = '10000000-0000-4000-8000-000000000012';
    await expect(
      useCase.execute({ tenantId: TENANT_B, actorId: entityId }),
    ).rejects.toBeInstanceOf(XxxNotFoundError);
  });
});
```

---

### 14. Unit Spec — Controller

```typescript
// src/contexts/<ctx>/infrastructure/controllers/xxx.controller.spec.ts
import { HttpException, HttpStatus } from '@nestjs/common';
import { XxxBuilder } from '../../../../test/builders/<ctx>/xxx.builder';
import { InMemoryXxxRepository } from '../../../../test/repositories/<ctx>/in-memory-xxx.repository';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { RequestContextBuilder } from '../../../../test/factories/request-context.factory';
import { GetXxxUseCase } from '../../application/use-cases/get-xxx.use-case';
import { UpdateXxxUseCase } from '../../application/use-cases/update-xxx.use-case';
import { XxxController } from './xxx.controller';

const TENANT_A = '10000000-0000-4000-8000-000000000013'; // unique across ALL spec files

describe('XxxController', () => {
  let controller: XxxController;
  let repo: InMemoryXxxRepository;
  let entityId: string;

  beforeEach(async () => {
    repo = new InMemoryXxxRepository();
    const entity = new XxxBuilder().withTenantId(TENANT_A).build();
    await repo.save(entity);
    entityId = entity.id;

    const ctx = new RequestContextBuilder()
      .withTenantId(TENANT_A)
      .withActorId(entityId)
      .withActorType('CUSTOMER')
      .build();

    // Construct controller directly — no Test.createTestingModule needed for unit specs
    // Use cases receive no RequestContext — ctx goes to the controller, which extracts fields into DTOs
    controller = new XxxController(
      new GetXxxUseCase(repo),
      new UpdateXxxUseCase(repo, new InMemoryTransactionManager()),
      ctx,
    );
  });

  it('getMe() returns the entity', async () => {
    const result = await controller.getMe();
    expect(result.id).toBe(entityId);
  });

  it('getMe() maps XxxNotFoundError to 404', async () => {
    const ctx = new RequestContextBuilder()
      .withTenantId(TENANT_A)
      .withActorId('00000000-0000-4000-8000-000000009998')
      .build();
    const ctrl = new XxxController(
      new GetXxxUseCase(repo),
      new UpdateXxxUseCase(repo, new InMemoryTransactionManager()),
      ctx,
    );
    const err = await ctrl.getMe().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND);
  });
});
```

---

### 15. Integration App Helper

```typescript
// src/test/utils/xxx-integration-app.ts
import { INestApplication } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EventBusModule } from '../../shared/infrastructure/event-bus/event-bus.module';
import { InboxModule } from '../../shared/infrastructure/inbox/inbox.module';
import { InboxRecordEntity } from '../../shared/infrastructure/inbox/inbox-record.entity';
import { OutboxModule } from '../../shared/infrastructure/outbox/outbox.module';
import { TransactionManagerModule } from '../../shared/infrastructure/transaction-manager.module';
import { EVENT_BUS, EVENT_BUS_TRANSPORT } from '../../shared/ports/event-bus.port';
import { OUTBOX_PUBLISHER } from '../../shared/ports/outbox-publisher.port';
import { STORAGE_SERVICE } from '../../shared/ports/storage.service.port';
import { RequestInterceptor } from '../../shared/request/request.interceptor';
import { RequestModule } from '../../shared/request/request.module';
import { HotsiteConfigEntity } from '../../contexts/platform/infrastructure/entities/hotsite-config.entity';
import { TenantEntity } from '../../contexts/platform/infrastructure/entities/tenant.entity';
import { PlatformModule } from '../../contexts/platform/platform.module';
import { XxxEntity } from '../../contexts/<ctx>/infrastructure/entities/xxx.entity';
import { XxxModule } from '../../contexts/<ctx>/xxx.module';
import { InMemoryEventBus } from '../infrastructure/in-memory-event-bus';
import { InMemoryStorageService } from '../infrastructure/in-memory-storage.service';
import { testCacheModule } from './test-cache-module';
import { testConfigModule } from './test-config-module';
import { testTenantAccessModule } from './test-tenant-access-module';

// A harness takes `useRealOutbox` / `outboxConfig` (and `failableOutbox` where a spec needs a failing publish) instead of a spec building an outbox; see docs/TESTING_STRATEGY.md § Real outbox in an integration app
export async function createXxxIntegrationApp(): Promise<{
  app: INestApplication;
  ds: DataSource;
}> {
  const eventBus = new InMemoryEventBus();

  const moduleRef = await Test.createTestingModule({
    imports: [
      testConfigModule(), // never reads .env
      testCacheModule(),
      testTenantAccessModule(), // stands in for Billing's TENANT_ACCESS_PORT
      TypeOrmModule.forRoot({
        type: 'postgres',
        url: process.env['TEST_DATABASE_URL'],
        entities: [TenantEntity, HotsiteConfigEntity, XxxEntity, InboxRecordEntity /* add all entities used */],
        synchronize: false,
      }),
      TransactionManagerModule, // ITransactionManager
      RequestModule,             // RequestContext + RequestInterceptor
      EventBusModule,           // PlatformModule.ProvisionTenantUseCase requires IEventBus
      OutboxModule,
      InboxModule,
      PlatformModule,           // exposes POST /internal/tenants for API-driven tenant seeding
      XxxModule,
    ],
    providers: [{ provide: APP_INTERCEPTOR, useClass: RequestInterceptor }],
  })
    .overrideProvider(EVENT_BUS)
    .useValue(eventBus) // handlers inject this: the gated bus in production
    .overrideProvider(EVENT_BUS_TRANSPORT)
    .useValue(eventBus) // suppress real Pub/Sub connections in tests (also what TRIGGER_BUS aliases)
    .overrideProvider(OUTBOX_PUBLISHER)
    .useValue(eventBus) // same instance: publish and subscribe stay connected, no real outbox table
    .overrideProvider(STORAGE_SERVICE)
    .useValue(new InMemoryStorageService())
    .compile();

  const app = moduleRef.createNestApplication();
  await app.init();
  return { app, ds: moduleRef.get(DataSource) };
}
```

**Module checklist — omitting any causes a DI crash at test startup:**

| Module / provider | Why required |
|-------------------|-------------|
| `testConfigModule()` / `testCacheModule()` | A test never reads `.env`; supplies the config and cache the real modules expect |
| `testTenantAccessModule()` | `PlatformModule` injects `TENANT_ACCESS_PORT`, which only Billing provides in production |
| `TypeOrmModule.forRoot(...)` | DB connection via `TEST_DATABASE_URL` |
| `RequestModule` | `RequestContext` DI + populates `X-Tenant-ID` header |
| `TransactionManagerModule` | `ITransactionManager` DI for write use cases |
| `EventBusModule` | `PlatformModule` needs `IEventBus` for `ProvisionTenantUseCase` |
| `OutboxModule` / `InboxModule` (+ `InboxRecordEntity`) | Write use cases publish through the outbox; event handlers dedupe through the inbox |
| `PlatformModule` | Provides `POST /internal/tenants` — use it to seed tenants, never insert directly |
| `.overrideProvider(EVENT_BUS)`, `.overrideProvider(EVENT_BUS_TRANSPORT)` and `.overrideProvider(OUTBOX_PUBLISHER)` → the same `InMemoryEventBus` (override only the transport to keep the real `GatedEventBus`, see `docs/TESTING_STRATEGY.md`) | Prevents real GCP Pub/Sub connections and the real outbox relay |
| `.overrideProvider(STORAGE_SERVICE).useValue(new InMemoryStorageService())` | Prevents real GCS access (add `TENANT_SETTINGS_PORT` → `InMemoryTenantSettingsPort` when the context reads tenant settings) |
| `{ provide: APP_INTERCEPTOR, useClass: RequestInterceptor }` | Populates `RequestContext` from `X-Tenant-ID` header on each request |

Canonical example: `apps/backend/src/test/utils/customer-integration-app.ts`

---

### 16. Integration Spec

```typescript
// @tier <critical|standard>
// src/contexts/<ctx>/infrastructure/controllers/xxx.controller.integration.spec.ts
// The @tier line above is required, as the first line: docs/TEST_CATALOG.md says which to pick.
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../../../shared/domain/uuid-v7';
import { XxxEntityBuilder } from '../../../../test/builders/<ctx>/index';
import { actorHeaders } from '../../../../test/utils/actor-headers';
import { createXxxIntegrationApp } from '../../../../test/utils/xxx-integration-app';
import { XxxEntity } from '../entities/xxx.entity';

const TEST_KEY = 'xxx-integ-test-key-must-be-min-32ch!'; // ≥ 32 chars

describe('XxxController (integration)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let tenantAId: string;
  let tenantBId: string;

  beforeAll(async () => {
    process.env['PLATFORM_ADMIN_KEY'] = TEST_KEY;
    ({ app, ds } = await createXxxIntegrationApp());

    // Always provision tenants via API — never insert into DB directly
    const { body: a } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Platform-Admin-Key', TEST_KEY)
      .send({
        name: 'Xxx Tenant A',
        slug: `xxx-a-${uuidv7()}`,
        adminEmail: 'a@xxx.test',
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID, // test/utils/test-registration-id
      })
      .expect(201);
    tenantAId = a.tenantId as string;

    const { body: b } = await request(app.getHttpServer())
      .post('/internal/tenants')
      .set('X-Platform-Admin-Key', TEST_KEY)
      .send({
        name: 'Xxx Tenant B',
        slug: `xxx-b-${uuidv7()}`,
        adminEmail: 'b@xxx.test',
        country_code: 'BR',
        registrationId: TEST_REGISTRATION_ID, // test/utils/test-registration-id
      })
      .expect(201);
    tenantBId = b.tenantId as string;
  });

  afterAll(async () => {
    delete process.env['PLATFORM_ADMIN_KEY'];
    await app.close();
  });

  describe('GET /xxxs/me', () => {
    let entityId: string;

    beforeAll(async () => {
      const entity = new XxxEntityBuilder()
        .withTenantId(tenantAId)
        .withId(uuidv7())
        .build();
      await ds.getRepository(XxxEntity).save(entity);
      entityId = entity.id;
    });

    it('returns the entity for the authenticated actor', async () => {
      const { body } = await request(app.getHttpServer())
        .get('/xxxs/me')
        .set(actorHeaders(tenantAId, entityId, 'CUSTOMER'))
        .expect(200);
      expect(body.id).toBe(entityId);
    });

    // Mandatory tenant-isolation test on every endpoint
    it('tenant isolation: entity from tenant A returns 404 under tenant B context', async () => {
      await request(app.getHttpServer())
        .get('/xxxs/me')
        .set(actorHeaders(tenantBId, entityId, 'CUSTOMER'))
        .expect(404);
    });
  });
});
```

**Integration spec rules:**
- `uuidv7()` for all generated IDs — never `Date.now()`, `Math.random()`, or fixed string literals
- Slugs must be unique per test run: `` `prefix-${uuidv7()}` ``
- Provision tenants via `POST /internal/tenants`, never direct DB insert
- One tenant-isolation test (`it('tenant isolation: ...')`) per endpoint — mandatory for Definition of Done
- For aggregate-count assertions, use an inline unique tenantId per `it()`, never reuse `tenantAId`/`tenantBId`

Canonical example: `apps/backend/src/contexts/customer/infrastructure/controllers/customer.controller.integration.spec.ts`

---

## BFF Patterns

### 17. BFF Module

```typescript
// apps/bff/src/features/<domain>/xxxs.module.ts
import { Module } from '@nestjs/common';
import { BackendHttpModule } from '../../shared/http/backend-http.module';
import { XxxsController } from './xxxs.controller';

@Module({
  imports: [BackendHttpModule],
  controllers: [XxxsController],
})
export class XxxsModule {}
```

Register in `apps/bff/src/app.module.ts` imports array (the module lives under `apps/bff/src/features/<domain>/`).

---

### 18. BFF Controller

```typescript
// apps/bff/src/features/<domain>/xxxs.controller.ts
import { Body, Controller, Get, HttpCode, HttpStatus, Patch } from '@nestjs/common';
import { ZodValidationPipe } from '@ikaro/nestjs-http';
import { Roles } from '../../shared/decorators/roles.decorator';
import { BackendHttpService } from '../../shared/http/backend-http.service';
import { XxxResponse } from './xxxs.types';
// Schemas and Body/Query types live in xxxs.schemas.ts, never inline in the controller
// (CI: bff-controller-inline-type): `export const UpdateXxxBodySchema = z.object({ field: z.string().min(1).optional() });`
// `export type UpdateXxxBody = z.infer<typeof UpdateXxxBodySchema>;`
import { UpdateXxxBody, UpdateXxxBodySchema } from './xxxs.schemas';

@Controller('xxxs')
@Roles('CUSTOMER') // or 'MANAGER' | 'STAFF' — enforced by RolesGuard before reaching backend
export class XxxsController {
  constructor(private readonly backendHttp: BackendHttpService) {}

  @Get('me')
  get(): Promise<XxxResponse> {
    return this.backendHttp.get<XxxResponse>('/xxxs/me');
  }

  @Patch('me')
  @HttpCode(HttpStatus.OK)
  update(
    @Body(new ZodValidationPipe(UpdateXxxBodySchema)) body: UpdateXxxBody,
  ): Promise<XxxResponse> {
    return this.backendHttp.patch<XxxResponse>('/xxxs/me', body);
  }
}
```

**`BackendHttpService` methods:** `.get<T>(path)` · `.post<T>(path, body)` · `.patch<T>(path, body)` · `.delete<T>(path)` · `.put<T>(path, body)` · `.getForPublic<T>(path)` (no auth headers forwarded) · `.postForPublic<T>(path, body)` · `.patchForPublic<T>(path, body, tenantId)` · `.getWithoutTenant<T>(path)` · `.postWithoutTenant<T>(path, body, timeoutMs?)` (no `X-Tenant-ID`; the access read of a purging tenant uses the first)

Canonical example: `apps/bff/src/features/customer/customers.controller.ts`

---

### 19. BFF Unit Spec

```typescript
// apps/bff/src/features/<domain>/xxxs.controller.spec.ts
import { HttpException } from '@nestjs/common';
import { makeBackendHttp } from '../../test/backend-http.mock';
import { XxxsController } from './xxxs.controller';

describe('XxxsController', () => {
  afterEach(() => jest.resetAllMocks());

  it('calls GET /xxxs/me and returns the result', async () => {
    const backendHttp = makeBackendHttp({ get: jest.fn().mockResolvedValue({ id: '1' }) });
    const ctrl = new XxxsController(backendHttp);
    const result = await ctrl.get();
    expect(backendHttp.get).toHaveBeenCalledWith('/xxxs/me');
    expect(result).toEqual({ id: '1' });
  });

  it('propagates backend 404', async () => {
    const backendHttp = makeBackendHttp({
      get: jest.fn().mockRejectedValue(new HttpException({ status: 404 }, 404)),
    });
    const err = await new XxxsController(backendHttp).get().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(404);
  });
});
```

Canonical example: `apps/bff/src/features/customer/customers.controller.spec.ts`

---

### 20. BFF Component Spec

```typescript
// @tier <critical|standard>
// apps/bff/src/features/<domain>/xxxs.controller.component.spec.ts
// The @tier line above is required, as the first line: docs/TEST_CATALOG.md says which to pick.
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  MockHttpService,
  MockBackendHttpService,
  createTestApp,
  makeCustomerJwt,   // or makeManagerJwt / makeStaffJwt
  setupActiveGuardMock,
  request,
} from '../../test/component-test.helpers';

describe('XxxsController (component)', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let httpService: MockHttpService;
  let backendHttpService: MockBackendHttpService;
  let restoreEnv: () => void;

  beforeAll(async () => {
    ({ app, jwtService, httpService, backendHttpService, restoreEnv } = await createTestApp());
  });

  afterAll(async () => {
    await app.close();
    restoreEnv();
  });

  afterEach(() => jest.resetAllMocks());

  // Always test all four: 401, 403, 200, error propagation
  it('returns 401 with no JWT', async () => {
    expect((await request(app.getHttpServer()).get('/v1/xxxs/me')).status).toBe(401);
  });

  it('returns 403 when JWT role is wrong', async () => {
    const token = makeCustomerJwt(jwtService, { role: 'MANAGER' });
    setupActiveGuardMock(httpService);
    const res = await request(app.getHttpServer())
      .get('/v1/xxxs/me')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it('returns 200 on success', async () => {
    const token = makeCustomerJwt(jwtService);
    backendHttpService.get.mockResolvedValue({ id: '1' });
    const res = await request(app.getHttpServer())
      .get('/v1/xxxs/me')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(backendHttpService.get).toHaveBeenCalledWith('/xxxs/me');
  });

  it('propagates backend error', async () => {
    const token = makeCustomerJwt(jwtService);
    // Dynamic import avoids circular-import issues in component test context
    const { HttpException: HE } = await import('@nestjs/common');
    backendHttpService.get.mockRejectedValue(new HE({ status: 404 }, 404));
    const res = await request(app.getHttpServer())
      .get('/v1/xxxs/me')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });
});
```

**Component spec rules:**
- Import from `../../test/component-test.helpers` — never from `../../test/backend-http.mock` (helper-file isolation)
- Use `const { HttpException: HE } = await import('@nestjs/common')` for error propagation tests — dynamic import prevents circular references
- `makeManagerJwt(jwtService, { role: 'STAFF' })` produces a STAFF JWT (pass `role` override)
- `setupActiveGuardMock(httpService)` must be called before any request that goes through the active-staff guard

Canonical example: `apps/bff/src/features/customer/customers.controller.component.spec.ts`

---

## Notification Context Patterns

### 21. Notification Use Case — dispatch through `BaseNotificationUseCase`

Every notification use case extends `BaseNotificationUseCase` (`notification/application/use-cases/base-notification.use-case.ts`) and sends through its dispatch methods; the per-recipient inbox claim, the `NotificationLog` row (sent or failed) and the redelivery behaviour live there once. Never implement a private `sendAdminEmail` method — duplicating that flow in each use case is the smell this pattern exists to prevent.

- One recipient (a customer or guest): `dispatchTemplates(templates, dto, to, variables)`.
- Several recipients (the tenant's managers): fetch the manager emails through the staff port, then `dispatchTemplatesToMany(templates, dto, emails, variables)`. It claims one inbox row per `(eventId, template, recipient)`, so a redelivery re-sends only to the recipient(s) that failed, continues past a single failure, and throws once at the end so Pub/Sub redelivers.

```typescript
// inside execute(), after finding the templates and calling localizeTemplates():
const managerEmails = await this.staffPort.getManagerEmails(dto.tenantId);
if (managerEmails.length === 0) return { emailSent: false };
const emailSent = await this.dispatchTemplatesToMany(
  adminTemplates,
  { tenantId: dto.tenantId, eventId: dto.eventId, correlationId: dto.correlationId },
  managerEmails,
  variables, // typed TemplateVariables<typeof TRIGGER> — see pattern #22
);
```

Canonical example: `apps/backend/src/contexts/notification/application/use-cases/send-booking-info-submitted-notification/send-booking-info-submitted-notification.use-case.ts` (a manager-only email: `getManagerEmails()` → `localizeTemplates()` → variables typed as `TemplateVariables<typeof TRIGGER>` → `dispatchTemplatesToMany()`).

---

### 22. Notification variables — a contract spec, and specs that render the shipped copy

`NotificationTemplate.render()` turns any variable nobody supplied into `''`, so a mismatch between a template and the use case that fills it fails nothing and logs nothing — the email just comes out blank in that place (M23-S37 audited all 22 shipped templates and found several blank-variable defects of exactly this kind). Two rules keep it from coming back:

- **Declare the variables once.** Each `NotificationTemplateKey` entry in `notification-template-key.mapping.ts` lists its `variables`; the contract spec (`notification-template-key.mapping.spec.ts`) fails when an entry's variables differ from the placeholders actually present in the shipped template, in either language. A use case's variables object is typed against its entry.
- **Render the real copy in specs.** A use-case spec that feeds a hand-typed stand-in template can never catch a missing variable. Build the template from the shipped localized copy (see `notification-emails.handler.integration.spec.ts`) and assert on the rendered subject and body, including one `it()` per conditional branch (nullable field, boolean flag) the template renders.

Canonical examples: `apps/backend/src/contexts/notification/domain/notification-template-key.mapping.spec.ts`, `apps/backend/src/contexts/notification/infrastructure/events/notification-emails.handler.integration.spec.ts`

---

### 23. Notification Use Cases sharing one flow — abstract base with template-method hooks

When two or more notification use cases do the same thing and differ only in *which template* and *which extra variables*, they extend one abstract base that holds the flow; each subclass declares its input type and the hooks, with no constructor of its own (Nest reads the base class's parameter metadata, including the `@Inject()` tokens). Precedents: `BaseBookingReminderNotificationUseCase` (explicit subclass constructors) and `BaseRecurringScheduleCustomerNotificationUseCase` (constructor-less subclasses). Copying the flow into siblings breaches the SonarCloud 3% duplication gate (`docs/CI_TRAPS.md`).

```typescript
@Injectable()
export abstract class BaseRecurringScheduleCustomerNotificationUseCase<
  TInput extends RecurringScheduleNotificationInput,
> extends BaseNotificationUseCase {
  constructor(/* @Inject(...) ports */) { super(logRepo, inboxRepo, dispatcher, txManager); }

  protected abstract templateKeyFor(input: TInput): NotificationTemplateKey;
  protected abstract variablesFor(input: TInput, context: RecurringScheduleNotificationContext): Record<string, string>;

  async execute(input: TInput): Promise<{ emailSent: boolean }> {
    // find template rows -> resolve customer/service/tenant (null -> warn and skip)
    // -> localizeTemplates() -> dispatchTemplates() with the common + extra variables
  }
}

@Injectable()
export class SendRecurringScheduleEndedNotificationUseCase extends BaseRecurringScheduleCustomerNotificationUseCase<SendRecurringScheduleEndedNotificationUseCaseInput> {
  protected templateKeyFor(input: SendRecurringScheduleEndedNotificationUseCaseInput) {
    return input.endedBy === 'STAFF'
      ? NotificationTemplateKey.RECURRING_SCHEDULE_ENDED_BY_STAFF_CUSTOMER
      : NotificationTemplateKey.RECURRING_SCHEDULE_ENDED_CUSTOMER;
  }
}
```

**Rules:** the `{ClassName}Input`/`{ClassName}Result` naming detector still applies to each subclass (declare `…UseCaseInput` as an interface and `…UseCaseResult` as a type alias of the base's result). A recipient the flow does not fit (the manager alert dispatches to many and reports `adminEmailSent`) stays a standalone use case. Specs construct the subclass with the same positional ports and use the real `JsonLocalizationAdapter`, so they assert the shipped copy.

---

## Application Layering Patterns

### 24. Shared application logic — a service under thin use cases

Two entry points (two use cases, or a use case and a job) need the same logic: it goes in `application/services/`, never in one use case that the other imports. Each entry point stays a thin use case over the service, which keeps its own `{ClassName}Input`/`{ClassName}Result` naming.

```typescript
// application/services/availability-query.service.ts — the logic; no *UseCase in the name
@Injectable()
export class AvailabilityQueryService {
  async query(input: AvailabilityQueryInput): Promise<AvailabilityQueryResult> { /* ... */ }
}

// application/use-cases/get-availability.use-case.ts — the controller's entry point
export type GetAvailabilityUseCaseInput = AvailabilityQueryInput;
export type GetAvailabilityUseCaseResult = AvailabilityQueryResult;

@Injectable()
export class GetAvailabilityUseCase {
  constructor(private readonly availabilityQuery: AvailabilityQueryService) {}
  execute(input: GetAvailabilityUseCaseInput): Promise<GetAvailabilityUseCaseResult> {
    return this.availabilityQuery.query(input);
  }
}
```

A second caller (`AvailabilityAlertMatchingService`) injects `AvailabilityQueryService` directly. A type or enum another file needs goes in a sibling `*.types.ts`. Helpers used by both jobs and use cases live in `application/helpers/`. Full placement rules: `docs/ENGINEERING_RULES_BACKEND.md` § Layering inside `application/`. CI: `pnpm dep-cruise` (blocking).

### 27. Fan-out then send — one event becomes one small command per recipient

One event must reach a number of recipients that grows with a tenant's data (every customer with an upcoming booking, every member of a list): never one handler that reads them all and sends. Split it in two, each half small, sequential where it must be and idempotent where it can be redelivered. Built in M25-S28 (the customer notice when a tenant becomes unavailable); the three reminder jobs use the same write half.

```typescript
// 1. The command: ids only, deterministic dedupKey keyed on the SOURCE event, so a redelivery of
//    that event writes nothing twice and a later event (a new eventId) notifies again.
export class TenantUnavailableNoticeDue extends Command<{ customerId: string }> {
  constructor(tenantId: string, correlationId: string, data: { customerId: string }, sourceEventId: string) {
    super(tenantId, correlationId, `TenantUnavailableNoticeDue:${tenantId}:${sourceEventId}:${data.customerId}`);
    this.data = data;
  }
}

// 2. The fan-out use case (producer context): keyset pages, one chunk per page. The read runs
//    before the page's transaction opens; the next page starts after the last id of this one.
private async publishNotices(input: Input, cursor: string | null = null, sofar = 0): Promise<number> {
  const page = await this.repo.findRecipientIdsAfter(input.tenantId, input.since, cursor, OUTBOX_PUBLISH_CHUNK_SIZE);
  await publishToOutboxInChunks(
    { txManager: this.txManager, outboxPublisher: this.outboxPublisher },
    page.map((id) => new TenantUnavailableNoticeDue(input.tenantId, input.correlationId, { customerId: id }, input.eventId)),
  );
  const last = page.at(-1);
  return page.length === OUTBOX_PUBLISH_CHUNK_SIZE && last !== undefined
    ? this.publishNotices(input, last, sofar + page.length)
    : sofar + page.length;
}
// 3. The send half (consumer context): a normal notification handler and use case for ONE
//    recipient. It resolves the contact at send time and skips quietly when the recipient is gone.
```

- **Why this shape:** the first handler's delivery stays short and constant-memory, a failure costs one page not the whole list, and the send half is the same single-recipient code every other notification already uses. The Pub/Sub subscriptions are push subscriptions to the shared `ikaro-backend` service with no flow control, a 60 s ack deadline and 5 delivery attempts, so an unbounded handler is the thing that overruns.
- **Ids only in the command:** no email and no name, so no personal data sits in the outbox, in Pub/Sub or in a dead-letter queue. The consumer reads the contact when it sends.
- **Idempotency lives in the `dedupKey`**, not in a "sent" table: `publishToOutboxInChunks` commits one chunk per transaction, so a crash between pages leaves the first pages committed and the retry inserts them again as no-op conflicts and finishes the rest. Test it with a publisher double that fails once between pages (`raise-tenant-unavailable-notices.use-case.spec.ts`) and, for the end-to-end claim, with the real outbox (`tenant-unavailable-notice.integration.spec.ts`).
- **Both handlers declare `skipWhenSuspended` explicitly** (it is a literal on every `subscribe()`); a notice that must go out because of a suspension declares `false` on both, and a mutation check (flip one to `true`, watch the integration spec go red) proves the gate does not drop it.
- **Registrations a new fan-out needs:** a `permittedEdges` entry for each cross-context import, the regenerated `infra/terraform/pubsub-catalog.json`, and a Foundation apply from `main` with the IAM read-back before the story is done.
- **Use it when** the recipient count scales with tenant data. A job that publishes one row per tenant, or an aggregate that raises a handful of events, does not need it.
- **Not yet measured:** the largest recipient count one event can safely fan out to. The outbox still publishes row by row after each commit, so the ceiling is the relay's throughput and the shared service's capacity, not the chunk size. M25-S28 shipped without a load test (no load tooling exists, TD08 AUD-041); measure it before relying on this for a very large list.

Canonical files: `apps/backend/src/shared/utils/publish-to-outbox-in-chunks.ts`, `apps/backend/src/contexts/booking/application/use-cases/raise-tenant-unavailable-notices.use-case.ts`, `apps/backend/src/contexts/booking/infrastructure/events/subscription-suspended-tenant-unavailable.handler.ts`, `apps/backend/src/contexts/notification/infrastructure/events/tenant-unavailable-notice.handler.ts`. Rule: `docs/ENGINEERING_RULES_BACKEND.md` § Transactions.


### 28. Tenant purge participant — a thin handler and a use case that runs its erasure through the kit

Each bounded context erases its own tenant data when a purge phase event arrives. The shared kit (`apps/backend/src/shared/purge/`) owns the claim, lease, resume and completion; the context owns only what to delete. Two classes per context, and a use case never reimplements the kit.

```ts
// 1. The handler: extends TenantPurgeParticipantHandler, calls exactly one use case.
//    It spells out its own literal subscribe() so the Pub/Sub catalog generator and the
//    suspension detector see it; the base class never subscribes. The base's constructor takes
//    the event bus and the failure recorder (TENANT_PURGE_FAILURE_RECORDER): a subclass passes both
//    to super(), and the base records a permanent error on the job and acknowledges (M27-S15).
onModuleInit(): void {
  this.eventBus.subscribe(TenantPurgeRequested.name, (e) => this.handle(e), CONSUMER_NAME,
    { skipWhenSuspended: false });
}
// 2. The use case: one call to the kit, the context's repository code inside the callback.
return this.workService.execute({ tenantId, jobId, participant: 'LOYALTY', correlationId, phase,
  work: async (session) => {
    await session.eraseTable('loyalty_entries', (limit) => this.repo.deleteBatch(tenantId, limit));
  } });
```

- **`deleteBatch` joins the kit's transaction** (one transaction per batch, opened by the kit, which commits the rows, the counts and the checkpoint together) and never calls `txManager.run()`. A cursor that must commit with its rows is the optional `nextCheckpoint(deleted)` argument of `eraseTable`, computed inside that transaction.
- **No network call inside a transaction.** An external call runs between two batch transactions under the lease. The kit counts only what `eraseTable` deleted; a count for an external operation is the participant's own replay-safe record of that operation (the kit has no way to add one after the call, because it cannot be both crash-safe and replay-safe without evidence of the operation itself).
- **Stored values are plain objects with integer numbers only** (checkpoint, unknown outcomes, metadata) and fit their size caps as PostgreSQL stores them; a fraction travels as a string.
- **An unknown outcome blocks completion until resolved.** `recordUnknownOutcome` keeps it on the row; `resolveUnknownOutcome` marks it resolved, and the participant must then report it in the final `metadata`. The row clears it in the transaction that stores the result, so a crash before then leaves it recorded for the redelivery.
- **Time budget:** `ensureTimeLeft()` between external calls and `continueWith(checkpoint)` when work remains. The kit republishes the participant's own phase event (`TenantPurgeRootRequested` for PLATFORM) as the continuation.
- **A new table in a purged schema must be listed in that context's `domain/<ctx>-purge-tables.ts`**, in FK delete order (or in its kept-tables list where one exists): the eraser's completeness integration spec fails until it is. Platform (the root step, `purge-tenant-root.use-case.ts`) has no table list or completeness spec, so a new `platform` tenant table must be added there by hand. A new tenant storage folder is one more entry in `platform/domain/tenant-storage-prefixes.ts`.
- **A batch that deletes by `ctid` or returns 0 rows is not proof the table is empty** (a concurrently updated row is skipped): every eraser runs a verify pass, and `UPDATE` batches pick by primary key.
- **The handler class name is unique across the codebase**, passes `event.correlationId` into the use case and rethrows with the `[PARTICIPANT]` prefix (the base class does it).
- **Use it when** the context holds tenant data to erase. Admission (is the job active) is the kit's, through the dispatch validator port Billing implements; a participant never reads the Billing job.

Canonical files: `apps/backend/src/shared/purge/{tenant-purge-participant.handler,tenant-purge-work.service,tenant-purge-work.types,tenant-purge-error-classifier}.ts` and the port `apps/backend/src/shared/ports/tenant-purge-failure-recorder.port.ts` (Billing's `BillingTenantPurgeFailureRecorder` implements it; the in-memory twin is `InMemoryTenantPurgeFailureRecorder`); the test doubles `InMemoryTenantPurgeParticipant` and `tenant-purge-work-world.ts` under `apps/backend/src/test/`; the lock `P-K1` in `docs/LOCK_CATALOG.md`.

---

## Web Patterns

### 25. Form screen with an action pane and inline feedback

A dashboard or customer-account screen that saves something reports the result in `ActionPane`, marks the offending field, and never draws its own `role="alert"` box. The rule (placement, roles, row actions, alignment) is `docs/ENGINEERING_RULES_FRONTEND.md` § A form's error or success message lives in the action pane; this is the skeleton. Canonical source: `apps/web/shared/lib/feedback/use-form-feedback.spec.tsx` (a harness that wires every piece) and `NewBookingServicesStep.tsx` (`FeedbackMessage` in a real step). A create/edit pair that shares one pane and one hook: `ResourceCreateForm.tsx` and `ResourceEditFormFields.tsx` with the shared `shared/components/ui/form-action-pane.tsx` (also used by `InviteForm.tsx` and `StaffDetailPage.tsx`) and `use-resource-form-support.ts` (extracted so the two forms do not repeat the plumbing, which SonarCloud's duplication gate flags); a tabbed screen whose panels register their save with the page: `ServiceEditPanels.tsx`.

```tsx
'use client';

export function ThingForm(): React.JSX.Element {
  const locale = useResolvedLocale();
  const feedback = useFormFeedback();

  const save = async (): Promise<void> => {
    try {
      await saveThing(values);
      feedback.setSuccess(t('saved'));
    } catch (err) {
      feedback.setFromApiError(err, locale); // message from err.code; marks and focuses err.field if registered
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <Card>
        <CardContent className="space-y-4 p-6">
          <Input
            aria-label={t('durationMin')}
            aria-invalid={feedback.fieldErrors.durationMinMinutes ? true : undefined}
            onChange={(event) => {
              patch({ durationMinMinutes: event.target.value });
              feedback.clear(); // an edit removes the old error and success
            }}
            {...feedback.fieldProps('durationMinMinutes')} // ref + aria-invalid + aria-describedby
          />
          <FieldFeedback id={feedback.fieldErrorId('durationMinMinutes')}>
            {feedback.fieldErrors.durationMinMinutes}
          </FieldFeedback>
        </CardContent>
      </Card>

      <ActionPane
        actions={<Button data-testid="thing-save-desktop" onClick={save}>{t('save')}</Button>}
        mobileActions={<Button data-testid="thing-save-mobile" onClick={save}>{t('save')}</Button>}
        feedback={feedback.feedback}
        // mobileOffsetClassName={MOBILE_ACTION_BAR_CLEARANCE_CLASS} when the screen shows the dashboard BottomNav
      />
    </div>
  );
}
```

Client-side validation uses the same pieces: `feedback.setFieldErrors({ durationMinMinutes: t('required') })` marks every named field and focuses the first in document order; add `feedback.setError(...)` for a form-level line. A control that forwards no ref (`color-picker`, `pill-multi-select`, `time-picker`) takes `ref={feedback.registerField('name')}` on its wrapper. A list-row action uses `FeedbackMessage size="inline"` instead of a pane.

**The public hotsite uses the same hook with a different skin** (it has no shell and no `ActionPane`): render `BrandedFeedbackMessage` (`shared/components/hotsite/`) directly under the submit button with `feedback.feedback`'s `variant`/`title`, and `BrandedFieldFeedback` + `BRANDED_FIELD_INVALID_CLASS` for the field. Never reach for `FeedbackMessage` there (it reads no `--ba-*`) and never colour the box from a tenant token.

### 26. Screen composed of state hooks and presentational panels

A feature screen whose state outgrows its markup (a form draft, the active tab, dirty tracking, a leave guard) is split in three: **hooks** own state and effects, the **page component** wires the hooks and passes plain props, **panels** render. Where each piece lives and what it may import: `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model. Canonical source: `features/booking/components/dashboard/services/ServiceEditPage.tsx` with `hooks/useServiceEditSession.ts`, `hooks/useServiceDetailsForm.ts`, and the leave guard `useDashboardLeaveGuard` (`shells/dashboard/components/`) over `useUnsavedChangesGuard` (`shared/lib/unsaved-changes/`).

```tsx
'use client';

export function ThingEditPage({ thing }: ThingEditPageProps): React.JSX.Element {
  const form = useFormFeedback();
  const session = useThingEditSession({ thing, feedback: form });
  const details = useThingDetailsForm({
    thing,
    feedback: form,
    onDirtyChange: (dirty) => session.setTabDirty('details', dirty),
  });
  const guard = useThingEditLeaveGuard(session.anyDirty);

  return (
    <form onSubmit={details.handleSubmit}>
      <ThingTopbarBadge isActive={session.isActive} /> {/* the PAGE renders its status badge */}
      <ThingEditTabBar activeTab={session.activeTab} onTabChange={session.setActiveTab} />
      <ThingEditDetailsTab name={details.name} onNameChange={details.onNameChange} feedback={form} />
      <ThingEditActionPanels isSubmitting={details.isSubmitting} feedback={form.feedback} />
      <DiscardChangesDialog open={guard.discardConfirmOpen} onCancel={guard.closeDiscardConfirm} /* … */ />
    </form>
  );
}
```

- **Hooks** live in `features/<domain>/hooks/` (pure helpers in `model/`) and import nothing from a `components/` directory (ESLint): a value the page owns arrives as a parameter. A status badge in the dashboard topbar is not one of them: the page renders `<TopbarStatusBadge label tone />` (`shells/dashboard/components/TopbarStatusBadge.tsx`), which portals into the topbar's slot, so the badge lives and dies with the page (a feature wraps it in a small component such as `ServiceTopbarBadge` or `BookingTopbarBadge` that owns its label and tone; no hook, no effect, no server seed). Render it in every return branch of the page.
- **A hook over the 40-line function cap** is split from the start into module-level sub-hooks and helpers inside the same file (`useDetailsFields` and `useDetailsSave` inside `useServiceDetailsForm.ts`), never an `eslint-disable`. Each hook ships its own `renderHook` spec.
- **Panels** (`ServiceEditDetailsTab`, `ServiceEditTabBar`, `ServiceEditActionPanels`) take plain values and callbacks, compose `ui/` primitives, and fetch nothing.
- **The page stays small:** the 200-line `.tsx` function cap and the 300-line file cap are ESLint errors (`ServiceEditPage` is 162 lines). A page that approaches them has a hook or a panel still inside it.
- **Wrong shapes:** all the state inline in one 400-line component; a hook importing a component's context or type; a panel that calls `bffClient` or a mutation hook itself; a second copy of the same panel markup instead of a `ui/` composed pattern once three exist.
