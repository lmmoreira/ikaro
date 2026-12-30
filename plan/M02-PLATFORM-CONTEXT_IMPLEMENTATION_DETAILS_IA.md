# M02 — Implementation Details for AI Agents

> ⚠️ **Stale paths:** this doc predates TD-21's BFF domain-slice migration — any `apps/bff/src/<flat-name>/` path here is now `apps/bff/src/features/<domain>/`. See `docs/REPOSITORY_STRUCTURE.md` for the current layout.

**Audience:** AI coding agents working on M03 and beyond.  
**Purpose:** Avoid re-learning what M02 already solved. Read when touching the Platform context, TenantContext, TypeORM setup, or REST Client HTTP files.  
**Companion:** Always read `CLAUDE.md` first. Then load this file when working on any M03+ story that touches tenants, auth, or settings.

---

## 1. What M02 Built (quick reference)

| Artifact | Location | Notes |
|---|---|---|
| Tenant aggregate | `src/contexts/platform/domain/tenant.aggregate.ts` | `create()`, `updateSettings()`, `updateName()` (no `isActive` flag or `deactivate()`: removed in M27-S03e; suspension lives in Billing) |
| HotsiteConfig aggregate | `src/contexts/platform/domain/hotsite-config.aggregate.ts` | Created atomically with Tenant via `ITransactionManager` |
| TenantSettings value object | `src/contexts/platform/domain/value-objects/tenant-settings.vo.ts` | Full validation in `create()`, defaults in `default()`, no-validation in `reconstitute()` |
| Platform domain errors | `src/contexts/platform/domain/errors/platform-domain.error.ts` | `PlatformDomainError`, `SlugAlreadyTakenError`, `TenantNotFoundError` (`TenantInactiveError` removed in M27-S03e) |
| Domain events | `src/contexts/platform/domain/events/` | `TenantProvisioned` only — `StaffInvited` and `StaffDeactivated` were moved to `staff/domain/events/` in M04 (events live in the publishing context) |
| ITenantRepository port | `src/contexts/platform/application/ports/tenant-repository.port.ts` | `findBySlug`, `findById`, `save`, `existsBySlug` |
| IHotsiteConfigRepository port | `src/contexts/platform/application/ports/hotsite-config-repository.port.ts` | `findByTenantId`, `save` |
| TypeORM entities | `src/contexts/platform/infrastructure/entities/` | `TenantEntity`, `HotsiteConfigEntity` |
| TypeORM repositories | `src/contexts/platform/infrastructure/repositories/` | `TypeOrmTenantRepository`, `TypeOrmHotsiteConfigRepository` |
| Cross-cutting cache | `src/shared/infrastructure/cache/` + `src/shared/ports/cache.port.ts` | Shared cache adapter/port used by context-specific caching decorators |
| DB migrations | `src/contexts/platform/infrastructure/migrations/` | `CreatePlatformTenants`, `CreatePlatformHotsiteConfigs` |
| PlatformModule | `src/contexts/platform/platform.module.ts` | Imports `TenantModule` *(historical: no longer in the codebase — see the request-context note above)* — never exports repository tokens |
| TenantContext | `src/shared/tenant/tenant-context.ts` | AsyncLocalStorage-based, not request-scoped DI *(historical: replaced by `RequestContext` / `RequestInterceptor` in `apps/backend/src/shared/request/` — no longer in the codebase)* |
| TenantInterceptor | `src/shared/tenant/tenant.interceptor.ts` | Skips `/health` and `/internal` — reads `X-Tenant-ID` header *(historical: replaced by `RequestContext` / `RequestInterceptor` in `apps/backend/src/shared/request/` — no longer in the codebase)* |
| TenantModule | `src/shared/tenant/tenant.module.ts` | Exported from AppModule; also imported by PlatformModule — safe due to shared AsyncLocalStorage *(historical: replaced by `RequestContext` / `RequestInterceptor` in `apps/backend/src/shared/request/` — no longer in the codebase)* |
| PlatformAdminGuard | `src/shared/guards/platform-admin.guard.ts` (moved from `contexts/platform/infrastructure/guards/` in M25-S15a) | `crypto.timingSafeEqual` + SHA-256 normalisation |
| ManagerRoleGuard | `src/shared/guards/manager-role.guard.ts` | Shipped as a stub in M02 (always returned true); enforces the real MANAGER check via `X-Actor-Role` since M03-S05 and now lives in `src/shared/guards/` |
| platform-error.mapper.ts | `src/contexts/platform/infrastructure/http/platform-error.mapper.ts` | Maps `SlugAlreadyTakenError`→409, `TenantNotFoundError`→404, `PlatformDomainError`→400 |
| ProvisionTenantUseCase | `src/contexts/platform/application/use-cases/provision-tenant.use-case.ts` | Writes Tenant + HotsiteConfig atomically; publishes `TenantProvisioned` |
| InternalTenantController | `src/contexts/platform/infrastructure/controllers/internal-tenant.controller.ts` | `POST /internal/tenants` — guarded by `PlatformAdminGuard` |
| UpdateTenantSettingsUseCase | `src/contexts/platform/application/use-cases/update-tenant-settings.use-case.ts` | Deep-merges partial settings |
| TenantSettingsController | `src/contexts/platform/infrastructure/controllers/tenant-settings.controller.ts` | `PATCH /tenants/settings` — reads `tenantId` from `TenantContext` |
| deepMerge utility | `src/shared/utils/deep-merge.ts` | Wraps `deepmerge` npm package; `DeepPartial<T>` typed; arrays replaced not concatenated |
| HTTP test files | `apps/backend/http/platform/` | `internal-tenants.http`, `tenant-settings.http` |
| Test builders | `src/test/builders/platform/` | `TenantBuilder`, `HotsiteConfigBuilder`, `TenantSettingsPropsBuilder`, `TenantEntityBuilder`, `HotsiteConfigEntityBuilder` |
| In-memory repos | `src/test/repositories/platform/` | `InMemoryTenantRepository`, `InMemoryHotsiteConfigRepository` |
| deepMerge utility | `src/shared/utils/deep-merge.ts` | Wraps `deepmerge` npm package; `DeepPartial<T>` typed — **import from here, never re-implement** |
| Email VO | `src/shared/value-objects/email.vo.ts` | `Email.isValid(str)` / `Email.create(str)` — normalises to lowercase; getter: `.address` |
| PhoneNumber VO | `src/shared/value-objects/phone-number.vo.ts` | Brazilian 10–11 digits; strips non-digits on `create()`; `isValid()` for conditional construction; getter: `.value`; `format()` |
| Slug VO | `src/shared/value-objects/slug.vo.ts` | `/^[a-z0-9-]+$/`; `Slug.create(str)` / `Slug.isValid(str)`; getter: `.value` — used for `Tenant.slug` |
| Timezone VO | `src/shared/value-objects/timezone.vo.ts` | `Intl.supportedValuesOf('timeZone')` check; getter: `.value` |
| TimeOfDay VO | `src/shared/value-objects/time-of-day.vo.ts` | HH:MM string; `isBefore()` comparison; getter: `.value` — used in TenantSettings businessHours |
| HexColor VO | `src/shared/value-objects/hex-color.vo.ts` | `/#[0-9A-Fa-f]{6}/`; normalises to uppercase; getter: `.value` — used in HotsiteConfig branding |
| Address VO | `src/shared/value-objects/address.ts` | `create()` validates CEP; `reconstitute()` skips validation (for DB reads); `toJSON()` → `AddressProps`; `AddressProps` exported |

> **Cross-cutting cache rule (added for AUD-011):** cache is a shared backend capability, but namespace/policy stay context-owned. The shared layer exposes a `CachePort` + Nest adapter, and contexts wrap repositories with caching decorators such as `CachingTenantRepository`. Keep cache key prefixes like `platform:tenant:` next to the owning context so eviction policy stays explicit and testable.

> **Use case result naming rule (mandatory — introduced M02):** Every use case `execute()` return type must be named `{UseCaseClassName}Result` and exported from the same `.use-case.ts` file. Never `*Info`, `*Dto`, or raw `T[]`. Examples from this milestone: `ProvisionTenantUseCaseResult`, `UpdateTenantSettingsUseCaseResult`, `GetTenantByIdUseCaseResult`, `GetTenantBySlugUseCaseResult`.

> **Request DTO naming rule (mandatory — introduced M02):** Input DTOs are named `{Action}Dto`; Zod schema is `{Action}Schema`. Never `{Action}RequestDto` or any other suffix. When a path param must accompany a body (e.g. `staffId` from `@Param`), pass them as **separate arguments** to the use case — `execute(staffId, dto)` — never merge into a composite DTO. Examples: `ProvisionTenantDto` / `ProvisionTenantSchema`, `UpdateTenantSettingsDto` / `UpdateTenantSettingsSchema`.

---

## 1b. Shared Value Objects — Catalogue and Mapper Patterns

### Standard toDomain / toEntity pattern

```typescript
// toDomain — DB primitive → VO (always construct from raw)
email: Email.create(entity.email),
phone: entity.phone ? PhoneNumber.create(entity.phone) : null,
slug: Slug.create(entity.slug),

// toEntity — VO → DB primitive (always extract)
entity.email = customer.email.address;     // Email getter
entity.phone = customer.phone?.value ?? null;  // PhoneNumber getter
entity.slug  = tenant.slug.value;          // Slug getter
```

### JSONB columns (Address, branding objects)

```typescript
// toDomain — double cast, use reconstitute() to skip re-validation
defaultAddress: entity.defaultAddress
  ? Address.reconstitute(entity.defaultAddress as unknown as AddressProps)
  : null,

// toEntity — extract plain object, double cast for JSONB column type
entity.defaultAddress =
  (customer.defaultAddress?.toJSON() as unknown as Record<string, unknown>) ?? null;
```

**Why double cast?** TypeORM types JSONB columns as `Record<string, unknown>` but `AddressProps` is a typed interface. TypeScript won't allow a direct cast; `as unknown as T` is the correct escape hatch.

### In-memory repo comparisons

When an in-memory repo stores domain aggregates and searches by a VO field, compare using the primitive:
```typescript
findBySlug(slug: string): Tenant | null {
  return this.tenants.find(t => t.slug.value === slug) ?? null;
}
```

### CustomerEntityBuilder (added in M03-S01)

```
src/test/builders/customer/customer-entity.builder.ts
src/test/builders/customer/index.ts   ← barrel: CustomerBuilder + CustomerEntityBuilder
```

Use `CustomerEntityBuilder` for any integration test that inserts a raw `CustomerEntity` row.

---

## 2. Critical Gotchas

**#1 — TypeORM connection: use explicit DB_* vars, never DATABASE_URL**  
Passwords from GCP Secret Manager contain arbitrary chars (`@`, `:`, `/`) that break URL parsing silently. Always use:
```
DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME
```
Never `DATABASE_URL`.

**#2 — TypeOrmModule.forRootAsync, never forRoot**  
`forRoot({ … process.env['X'] … })` evaluates at import time, before dotenv runs → always `undefined`. Use `forRootAsync({ useFactory: () => ({ … }) })` — factory runs during DI build, after dotenv.

**#3 — REST Client HTTP files: `{{varName}}` not `{{$env varName}}`**  
`$env` reads OS-level env vars. REST Client environment values (e.g. `backendUrl`) live in `.vscode/settings.json`. Always use `{{backendUrl}}` for REST Client vars and `{{$dotenv VAR}}` only for `.env` secrets (e.g. `PLATFORM_ADMIN_KEY`).

**#4 — TenantContext is AsyncLocalStorage, not request-scoped DI**  
`TenantContext` holds no state itself — it delegates to a module-level `AsyncLocalStorage<TenantStore>`. This means:
- Importing `TenantModule` in both `AppModule` and `PlatformModule` is safe — both `TenantContext` instances share the same storage. *(historical: replaced by `RequestContext` / `RequestInterceptor` in `apps/backend/src/shared/request/` — no longer in the codebase)*
- No `REQUEST` scope needed — AsyncLocalStorage propagates through async chains automatically.
- `TenantInterceptor` calls `runWithTenantContext(tenantId, correlationId, () => next.handle().subscribe(subscriber))` to bind the store to the request. *(historical: replaced by `RequestContext` / `RequestInterceptor` in `apps/backend/src/shared/request/` — no longer in the codebase)*

**#5 — PlatformAdminGuard: SHA-256 before timingSafeEqual**  
`timingSafeEqual` requires equal-length buffers. Rather than padding, we hash both sides with SHA-256 first. This also prevents key-length leaks (different-length tokens take the same time to compare).

**#6 — ManagerRoleGuard is fully implemented (since M03-S05)**  
`apps/backend/src/shared/guards/manager-role.guard.ts` reads the `X-Actor-Role` request header forwarded by BFF (guards run before interceptors, so `RequestContext` is not populated yet) and blocks any role other than `MANAGER` with a 403. No longer a stub.

**#7 — No tenant active flag (changed by M27-S03e)**  
A tenant has no `isActive` and `Tenant` has no `deactivate()`; `platform.tenants.is_active` was dropped (migration `1748500000059`). The one state that blocks a tenant is Billing's suspension, enforced by the tenant-access gate, never by the aggregate.

**#8 — deepMerge: null overrides are preserved, arrays are replaced**  
`deepMerge({ saturday: { open:'09:00', close:'17:00' } }, { saturday: null })` → `{ saturday: null }`.  
`deepMerge({ layout: ['HERO','GALLERY'] }, { layout: ['HERO'] })` → `{ layout: ['HERO'] }`.  
This is important for businessHours day closure and HotsiteConfig layout updates.

**#9 — PlatformModule never exports repository tokens**  
Repository tokens (`TENANT_REPOSITORY`, `HOTSITE_CONFIG_REPOSITORY`) are only injected within PlatformModule's own providers. Cross-context data flows through BFF orchestration or domain events. Never add these to `exports`.

**#10 — TenantSettings.create() validates; reconstitute() does not**  
Use `TenantSettings.create(props)` when receiving user input (runs full validation).  
Use `TenantSettings.reconstitute(props)` when loading from DB (skips validation — data was already validated on write).

---

## 3. DB Schema (platform schema)

```sql
-- platform.tenants
id          UUID PRIMARY KEY
name        VARCHAR(255) NOT NULL
slug        VARCHAR(100) NOT NULL UNIQUE
settings    JSONB NOT NULL DEFAULT '{}'
-- is_active was dropped (migration 1748500000059), see gotcha #7
created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()

-- platform.hotsite_configs
id           UUID PRIMARY KEY
tenant_id    UUID NOT NULL REFERENCES platform.tenants(id)
branding     JSONB NOT NULL DEFAULT '{}'
layout       JSONB NOT NULL DEFAULT '[]'
is_published BOOLEAN NOT NULL DEFAULT false
created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
UNIQUE(tenant_id)
```

---

## 4. Request Flow (authenticated backend request)

```
BFF (M03) → X-Tenant-ID, X-Actor-ID, X-Actor-Type, X-Actor-Role headers
  → TenantInterceptor → runWithTenantContext(tenantId, correlationId, ...) *(historical: replaced by `RequestContext` / `RequestInterceptor` in `apps/backend/src/shared/request/` — no longer in the codebase)*
  → TenantContext.tenantId / .actorId / .actorType / .actorRole available anywhere in the call chain
  → Controller reads TenantContext.tenantId → passes to use case
  → Use case queries repo with tenantId → domain logic → save
```

Guest / internal routes skip `TenantInterceptor` (bypass paths: `/health`, `/internal`). *(historical: replaced by `RequestContext` / `RequestInterceptor` in `apps/backend/src/shared/request/` — no longer in the codebase)*

---

## 5. Environment Variables Added in M02

| Var | Required | Notes |
|---|---|---|
| `DB_HOST` | Yes | PostgreSQL host |
| `DB_PORT` | Yes | PostgreSQL port (default 5432) |
| `DB_USER` | Yes | PostgreSQL username |
| `DB_PASSWORD` | Yes | PostgreSQL password — may contain special chars |
| `DB_NAME` | Yes | PostgreSQL database name |
| `PLATFORM_ADMIN_KEY` | Yes | Min 32 chars — protects `POST /internal/tenants` |

---

## 6. Test Patterns Established in M02

**Unit tests** use:
- `InMemoryTenantRepository` + `InMemoryHotsiteConfigRepository` (no DB)
- `InMemoryEventBus` — assert on `.published` array
- `InMemoryTransactionManager` — calls `work()` directly
- `TenantBuilder`, `TenantEntityBuilder` for test data

**Integration tests** use:
- `TEST_DATABASE_URL` env var → Testcontainers PostgreSQL singleton
- `supertest` against a real `INestApplication`
- File-local slug prefixes to avoid UNIQUE conflicts across parallel test files
- `TenantEntityBuilder` for direct DB insertion of edge-case states

**SonarCloud rule to watch (S2699):** Every `it()` must contain at least one Jest `expect()`. Supertest's `.expect(401)` does NOT count. Always destructure `{ body }` and add `expect(body.status).toBe(...)`.

---

## 7. Common Commands

```bash
# Run all platform unit tests
pnpm --filter @ikaro/backend exec jest --testPathPatterns="contexts/platform" --no-coverage --selectProjects unit

# Run platform integration tests
pnpm --filter @ikaro/backend exec jest --testPathPatterns="contexts/platform" --selectProjects integration

# Run migrations
pnpm --filter @ikaro/backend run migration:run

# Type-check
pnpm --filter @ikaro/backend run type-check

# Lint
pnpm --filter @ikaro/backend run lint
```

---

## 8. CLAUDE.md Cross-References

| Topic | Where |
|---|---|
| No DATABASE_URL anti-pattern | `docs/ANTI_PATTERNS.md` |
| forRootAsync timing | `docs/ANTI_PATTERNS.md` |
| REST Client `{{varName}}` syntax | `docs/ANTI_PATTERNS.md` |
| No barrel index.ts in ports/ | `docs/ANTI_PATTERNS.md` |
| No exported repository tokens | `docs/ANTI_PATTERNS.md` |
| mapXxxError helper pattern | `docs/ANTI_PATTERNS.md` |
| ManagerRoleGuard enforcement | M03-AUTHENTICATION.md §M03-S05 |
| X-Actor-* identity headers | CLAUDE.md §2 invariant #11 |
