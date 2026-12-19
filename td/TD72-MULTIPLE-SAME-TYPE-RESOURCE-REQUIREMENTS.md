# TD72 — Multiple Resource Requirements of the Same Type

## Status

- **Type**: Technical Debt / Domain model gap (multivertical scheduling)
- **Priority**: High (a whole class of services cannot be configured: any service needing two different pieces of the same resource type, e.g. a photo studio's lighting kit and studio camera, both `EQUIPMENT`).
- **Context**: Booking bounded context (backend), Notification context (the REASSIGN email), BFF `features/booking`, `packages/validation`, `packages/types`, `packages/i18n`, web dashboard service form, guest/customer/staff booking flows, booking detail, recurring schedules, prototypes and journeys.
- **Created**: 2026-12-16
- **Discovered**: Product review of the service CRUD resource section: a photo studio service needs "1 lighting kit and 1 camera", and Ikaro can only model "1 equipment among these".
- **Prototypes**: drawn 2026-12-16 for Stories 2, 5, 6 and 7 (photo studio example, "Lume Studio"), referenced in each story and awaiting the owner's review; they are marked GAP in their journeys until built.
- **Decision status**: Ready for story discovery in the dependency order below. Each story still begins with `/story-discovery`; the open decisions listed at the end are resolved there, not here.
- **Related**: `docs/discovery/multivertical-booking/multivertical-booking_DATA_MODEL.md` § 6. Historical audit trail, item 19 (the decision this TD reverses), `docs/DOMAIN_MODEL.md` (`ResourceRequirement`, `ServiceLeg`), `docs/BUSINESS_LOGIC_REFERENCE.md` § selectionMode resolution algorithm, `docs/LOCK_CATALOG.md`, `docs/DATABASE_SCHEMA.md` (booking schema requirement, assignment and occupancy tables), `docs/API_CONTRACTS.md` (services, resource-options, bookings, recurring), `docs/USE_CASES.md` UC-050, UC-051, UC-052, UC-056, UC-061, UC-064, UC-065, UC-069, UC-070, UC-071.

## Problem

A `Service` declares the resources a booking needs as a list of `ResourceRequirement`s: `{ type, selectionMode, resourcePoolIds, requiredQuantity }`, where `type` is one of `LOCATION | STAFF | ROOM | EQUIPMENT`. **The `type` is the requirement's identity.** `UNIQUE(tenant_id, service_id, resource_type)` on `service_resource_requirements` and `UNIQUE(tenant_id, leg_id, resource_type)` on `service_leg_resource_requirements` enforce it, and `assertResourceRequirementsAvailable()` (`domain/resource-requirement-availability.ts`) rejects a repeat with `ResourceRequirementInvalidError('duplicate-type')`.

Consequences, verified against the code:

- A service (or a leg) cannot need two different pieces of equipment at once. "1 lighting kit **and** 1 camera" is impossible. `requiredQuantity = 2` on one `EQUIPMENT` requirement does not model it either: it means "any 2 distinct resources of the pool", so with a larger pool it can pick two cameras and no kit.
- Same-kind units already work (`requiredQuantity` over a pool), and rooms are normally solved by a multi-leg service (one room per leg). Staff has no roles today, so every professional is the same kind. **Equipment is where the gap bites first**, because a service naturally needs several different pieces at the same time, in one flat service or inside one leg. The same limit applies per leg.
- The decision was deliberate. Item 19 of `multivertical-booking_DATA_MODEL.md` (its "6. Historical audit trail" list, 2026-08-05) removed `requirement_index`: "no worked example ever needs two requirements of the same type in one bundle", and it named the exception that would justify bringing it back, adding that doing so "is a simple additive migration". **That migration is not simple.** The investigation behind this TD found:

  1. **A requirement has no stable id.** `ResourceRequirement` is a value object with no id. `toRequirementRow` (`typeorm-service-child-entities.mapper.ts`) mints a fresh `uuidv7()` on every save, and `typeorm-service.repository.ts` replaces the requirement (and leg) rows wholesale on every save. Nothing can point at a requirement across a service edit.
  2. **Stored picks and assignments are keyed by type.** `booking_line_resource_assignments` and `resource_occupancy` carry `resource_type`, `leg_index` and `quantity_position`, never a requirement id. `recurring_booking_schedule_resource_assignments.requirement_id` exists but is always written as `null`. The identity of a pick is `(serviceId, legIndex | null, resourceType)` (`selectionKey()` in `resource-resolution-context.helpers.ts`).
  3. **The wire contract is keyed by type.** `ResourceSelectionItem` is `{ serviceId, legIndex?, resourceType, resourceId }` on POST /bookings, both reschedule bodies and `BookingRescheduleOptions`; the availability query string is `<serviceId>:<legIndex|->:<resourceType>:<resourceId>`; recurring picks are `{ resourceType, resourceId }`.
  4. **The invariant "one resource never fills two requirements of a booking" holds today only by accident**: a resource has one type, so requirements of different types can never share it. With same-type requirements it needs an explicit mechanism.
  5. **Several places would fail silently, not loudly**: `DISTINCT ON (booking_line_id, resource_type, leg_index, quantity_position)` in `typeorm-booking-resource-assignments.helpers.ts` would drop one of two same-type assignments; `booking-detail-resources.helpers.ts` groups by `${lineId}:${resourceType}` and would merge two equipment requirements into one row; `findRequirementForAssignment` returns the first same-type match; the BFF mapper copies fields one by one, so a forgotten `id`/`label` is dropped without an error; React keys and radio group names built from the type collide; `resource-picker-copy` derives "single" vs "multi" from the number of types.

### Why this matters

Ikaro positions itself as a dynamic, multivertical scheduling platform. A photo studio (lighting kit + camera), a dental clinic (chair + scanner), or any service with a bundle of different equipment is a normal case, not an edge case. Today it forces tenants to model it wrongly (one `EQUIPMENT` row for both, or a quantity of 2) with silent over-booking or wrong-resource assignment, or not to offer the service at all.

## Chosen approach (decided in this session, 2026-12-16)

**Give each requirement its own stable identity (`id`) and a tenant-entered `label`; the type stops being the key and only says which resources can fill the requirement.**

- The rule applies to **every** resource type, flat services and legs alike. A per-type exception ("equipment may repeat, the others may not") was rejected: it would be a special case to maintain in the aggregate, the constraint, the form and the docs, and it breaks the first time two different rooms or two staff roles are needed in one step. Equipment is simply where it matters first.
- `requiredQuantity` keeps its meaning: N interchangeable units of one requirement. A second requirement of the same type is for a *different* thing (kit vs. camera).
- A pick becomes `{ requirementId, resourceId }`; `serviceId` and `legIndex` are derivable because a requirement id belongs to exactly one service or leg.
- **Rejected alternative: resource categories** (give each `Resource` a kind such as camera or lighting kit and key the requirement by it). It is tidier for reporting but forces every resource to be categorized and changes the resource CRUD; it can be layered later if the BI side needs it.
- **Rejected alternative: drop the unique constraints and add an index suffix.** Every place that matches by type (picks, assignments, recurring, reassign, detail) would need a new safeguard; this is the accumulating-machinery pattern CLAUDE.md §7 says to avoid.
- **Rollout principle: the last backend story turns the feature on.** Story 1 drops the unique constraints, and only the aggregate's `duplicate-type` rule keeps duplicates from being configured until Story 4 removes it, so every consumer (booking, reschedule, reassign, recurring) is ready before any tenant can configure the new shape.

**Notifications:** only one email names a resource, the customer email after a REASSIGN (`BookingResourceReassigned`); it is covered in Story 2. No other notification (booking request, approval, cancellation, reschedule, recurring, availability alert) carries a resource, and `ResourceDeactivationImpactRaised` (to the manager) has no requirement concept, so none of them changes.

**Out of scope (follow-ups, not part of this TD):** `ClassResourceSlot` for `SESSION` services (a separate, type-keyed pool model, and `ClassResourceSlotDuplicateTypeError` stays); a `preferredRequirementId` on availability alerts (the alert's single `preferredResourceId` keeps meaning "may fill any matching requirement", to be documented); staff roles/labels; journey-wide resource continuity; resource categories.

### Dependency graph

```mermaid
graph TD
  S0["Story 0: requirement identity foundation"] --> S1["Story 1: one-off booking + availability keyed by requirement"]
  S0 --> S3["Story 3: recurring schedules"]
  S1 --> S2["Story 2: booking read side + operations"]
  S1 --> S3
  S1 --> S4["Story 4: enable same-type requirements (backend)"]
  S2 --> S4
  S3 --> S4
  S4 --> S5["Story 5: web service form"]
  S4 --> S6["Story 6: web booking pickers"]
  S5 --> S7["Story 7: web detail/reschedule/recurring + docs + E2E"]
  S6 --> S7
  S2 --> S7
  S3 --> S7
```

### Story 0 — Requirement identity foundation (additive) ✅ Done

**Agent:** backend-ts
**Complexity:** L
**Docs to load:** `docs/DOMAIN_MODEL.md` § Aggregates, Entities, and Value Objects (`Service`, `ResourceRequirement`, `ServiceLeg`); `docs/DATABASE_SCHEMA.md` § Global Standards + the booking schema's requirement and assignment tables; `docs/ENGINEERING_RULES_BACKEND.md` § Transactions and § Migration backfills; `docs/ENGINEERING_RULES_SHARED.md`; `docs/CODE_STANDARDS.md`; `docs/ANTI_PATTERNS.md` (CHECK/ALTER rules); `docs/LOCK_CATALOG.md` § The order locks are taken in.
**Dependencies:** none
**Pattern:** Entity identity via aggregate-owned ids with diff-based child persistence (replacing wholesale delete+insert); expand step of an expand/contract migration.

**Description:**
A requirement has no stable identity: the value object has no id and every save regenerates the row ids. Nothing in the later stories can work until a requirement keeps the same `id` across service edits. This story introduces the identity and the label **without changing any behaviour**: the two type-unique constraints stay in place, so a service still cannot hold two requirements of one type, and the old pick contract is untouched.

Scope:
1. `ResourceRequirement` (and the leg's nested requirements) gain `id` (uuid, domain-generated when absent, kept when supplied) and `label` (tenant-entered text). Equality and `toJSON`/`reconstitute` carry both. `Service.setResourceRequirements()` and `setLegs()` keep the ids of requirements that survive an edit.
2. Persistence stops regenerating ids: `toRequirementRow` writes the requirement's own id, and `typeorm-service.repository.ts` persists requirement and leg-requirement rows by **diffing on id** (insert new, update changed, delete removed) instead of delete-all + insert-all. Legs keep a stable id the same way, because leg requirements hang off the leg row. The wholesale-replace dirty-flag rule (`docs/ENGINEERING_RULES_BACKEND.md` § A wholesale-replaced child collection) must still hold.
3. Migration: add `label VARCHAR(80) NULL` (no backfill, no `NOT NULL`: an old app revision omitting it must keep working during a rolling deploy; a requirement without a label shows its type alone, and Story 4 enforces "label required when a type repeats") and `position INT NOT NULL DEFAULT 0` to `service_resource_requirements` and `service_leg_resource_requirements` (the default lets an old revision still insert). `position` is backfilled per service (per leg) by a fixed type rank (LOCATION, STAFF, ROOM, EQUIPMENT), then `id`, because today's order is undefined (the loader has no `ORDER BY`); reads use `ORDER BY position, id`. Existing rows keep their `id`. Each statement is a plain `ADD COLUMN` (no CHECK on live rows).
4. Migration: add a nullable `requirement_id UUID` snapshot to `booking_line_resource_assignments` (the audit record of what a booking line filled). `resource_occupancy` is not touched (Story 1 adds a column only if its writer needs it). Historical rows stay `NULL` and keep resolving by type (a backfill by type is only safe against the *current* requirement set, and a booking may reference a requirement edited since). No FK is added: requirements are edited and deleted, and old assignments must keep rendering (a plain denormalised column).
5. Additive contract: `ResourceRequirementItem`/`ResourceRequirementRequestItem` (and the leg variants) in `@ikaro/types` and `@ikaro/validation` gain `id` (optional on write, returned on read) and `label`. The BFF mapper (`services.mapper.ts`) copies both. Reads return them; writes accept them; nothing requires them.
6. `caching-service.repository.ts`: the cached record shape changes, so the cache key version is bumped (v6) in the same change.

**Backend use case steps:** `UpdateServiceResourceRequirementsUseCase` and `UpdateServiceLegsUseCase` preserve ids and persist the label; `CreateServiceUseCase` and `UpdateServiceUseCase` mint ids for new requirements; `ServiceResultMapper` returns `id` and `label`.
**Backend HTTP surface:** Reuses `PATCH /services/:id/resource-requirements` and `PUT /services/:id/legs` (and the service read endpoints); request and response gain optional `id` and `label`; no new route.
**BFF endpoint spec:** Reuses the service endpoints in `apps/bff/src/features/booking/services.controller.ts`; request/response pass `id`/`label` through `services.mapper.ts` and `services.schemas.ts`.
**New migration / i18n keys / env vars / feature flags:** one migration (label, position, `booking_line_resource_assignments.requirement_id`); no i18n keys (the label is tenant-entered text); no env vars; no flags.

**Files to create/modify:**
- `apps/backend/src/contexts/booking/domain/resource-requirement.ts`, `service-leg.ts`, `service.aggregate.ts`, `service.types.ts`
- `apps/backend/src/contexts/booking/application/dtos/resource-requirement.dto.ts`, `update-service-resource-requirements.dto.ts`
- `apps/backend/src/contexts/booking/application/use-cases/update-service-resource-requirements.use-case.ts`, `update-service-legs.use-case.ts`, `service-result.mapper.ts`
- `apps/backend/src/contexts/booking/infrastructure/entities/service-resource-requirement.entity.ts`, `service-leg.entity.ts`, `booking-line-resource-assignment.entity.ts`
- `apps/backend/src/contexts/booking/infrastructure/repositories/typeorm-service.repository.ts`, `typeorm-service.mapper.ts`, `typeorm-service-child-entities.mapper.ts`, `typeorm-service-child-loader.ts` (`ORDER BY position, id` on flat and leg requirement reads), `caching-service.repository.ts` (+ their specs; `typeorm-service.repository.integration.spec.ts`)
- `apps/backend/src/contexts/booking/domain/errors/booking-service.error.ts` and `infrastructure/http/booking-error.mapper.ts` (new `ResourceRequirementInvalidError` reasons for an unknown or duplicate id; same error code, so no new i18n code), `application/use-cases/update-service.use-case.ts` and `create-service.use-case.ts` (verify-only unless they build requirements)
- New migration under `apps/backend/src/contexts/booking/infrastructure/migrations/` (timestamp after the latest on `main`; migration timestamps are global)
- `packages/types/src/service.dto.ts`, `packages/validation/src/booking.ts`
- `apps/bff/src/features/booking/services.mapper.ts`, `services.types.ts`, `services.schemas.ts`
- `packages/validation/src/booking.spec.ts` (id/label cases), `apps/bff/src/features/booking/services.mapper.spec.ts`
- Test builders under `apps/backend/src/test/builders/booking/` for the requirement entities and `apps/bff/src/test/builders/hotsite-service.builder.ts`
- `docs/DOMAIN_MODEL.md`, `docs/DATABASE_SCHEMA.md`, `docs/API_CONTRACTS.md` (additive fields)
- `apps/backend/http/booking/services.http` and `apps/bff/http/services/services.http` (the resource-requirements and legs examples show the optional `id` and the `label`)

**Acceptance criteria — product:**
- [ ] Editing a service (for example renaming it or changing a pool) does not change the id of any requirement or leg that was not removed.
- [ ] Every existing requirement still shows its type (the label is optional and empty after the migration); existing services behave exactly as before (same booking, same availability, same picks).
- [ ] Requirements keep a deterministic order across saves and reads.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `service.spec.ts`: `setResourceRequirements()` keeps the id of a supplied-id requirement, keeps the id of an id-less item matched by type, mints one for a new type; a pool-only edit keeps the id; removed then re-added gets a new id.
  - [ ] `service.spec.ts`: `setLegs()` keeps leg and nested requirement ids by supplied id, and for an id-less leg by `legIndex` (nested by type); a leg whose index changed with no id is a new leg.
  - [ ] `service.spec.ts`: an id the service does not hold, an id claimed twice, and a leg's id used in another leg are rejected with `ResourceRequirementInvalidError` (new reason, same error code, mapped in `booking-error.mapper.ts`); label omitted keeps the stored label, `null` clears it, trimmed and max 80 characters.
  - [ ] `typeorm-service-child-entities.mapper.spec.ts` + `typeorm-service.mapper.spec.ts`: rows carry the requirement's own id, `label`, `position`; read orders by `position, id` and round-trips.
  - [ ] `typeorm-service.repository.spec.ts`: an untouched `save()` writes no requirement, leg or pool row; a changed save never deletes a surviving requirement (diff); a key-changed row is deleted and re-inserted with the same id (stubbed `EntityManager` needs a `query` stub).
  - [ ] `service-result.mapper.spec.ts` and BFF `services.mapper.spec.ts`: return `id` and `label` for flat and leg requirements and `id` for legs (each fails if a field is forgotten).
  - [ ] `caching-service.repository.spec.ts`: v6 record round-trips the new fields; a v5-keyed entry is never read.
  - [ ] `packages/validation` `booking.spec.ts`: `id` optional uuid, `label` nullable optional trimmed max 80; non-uuid id and blank-after-trim label rejected.
- Integration (`typeorm-service.repository.integration.spec.ts`, real Postgres, the booking integration app):
  - [ ] Save the same service twice: requirement and leg ids identical after both saves.
  - [ ] Swap two legs' indexes and two requirement types by id in one request: succeeds, ids kept.
  - [ ] Legacy id-less PATCH of resource requirements and of legs (flat and legged) keeps ids and keeps a stored label.
  - [ ] Swap two legs' indexes where each leg has nested requirements with pool rows: every nested requirement and pool row still exists afterwards with the same ids.
  - [ ] `GET` service resource options returns requirements in `position` order.
  - [ ] Boundary: an omitted `id`/`label` in the request reaches the aggregate as absent (not minted, not null); explicit `null` label clears; mixed supplied/omitted ids that collide are rejected.
  - [ ] Convert a flat service to legs and back to flat via `changeBookingModel`: old shape removed, class-pool rows semantics unchanged.
  - [ ] A booking made before an unrelated service edit still resolves its assignment (existing booking integration spec extended).
- Tenant isolation:
  - [ ] Tenant B sends a requirement id owned by tenant A, and an id owned by another service of B: 422, tenant A's row untouched.
- Migration (no migration spec, `docs/ENGINEERING_RULES_TESTING.md` § Migration specs): real-environment verification on legacy-shaped data with several requirements per service and legs: `position` deterministic, ids unchanged, `label` NULL, re-run safe, an old-revision-style insert (no `label`, no `position`) accepted; results recorded in the PR body.
- E2E: none, no user-visible change; the existing service-form E2E stays green (verify-only).
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-17):**
- **Pattern:** aggregate-owned child identity with diff-based persistence (repository reads the service's current requirement, leg and pool rows only when `hasChildrenChanges`, deletes removed and key-changed rows, then updates and inserts); expand step of expand/contract. Force: ids must survive edits and Story 1 to 4 need to point at a requirement.
- **Decisions:** 1. Label: nullable, no backfill, no `NOT NULL`; required-when-a-type-repeats is Story 4 (decided by: user). 2. A supplied id the service does not hold, or claimed twice, is rejected with 422 via a new reason of `ResourceRequirementInvalidError`, never minted (user). 3. An id-less item matches the stored one by type (flat) or by `legIndex` then type (legs); moving or reordering a leg needs ids (user). 4. `booking_line_resource_assignments.requirement_id` added now, plain nullable, no FK; `resource_occupancy` untouched, Story 1 adds a column only if its writer needs it (user). 5. A label omitted on a matched requirement is kept, `null` clears it (reviewer-accepted). 6. Key-changed rows (type or `legIndex`) are deleted and re-inserted with the same id so swaps do not hit the unique indexes, and because the FKs cascade, a re-inserted leg re-inserts its whole subtree (requirements and pools) and a re-inserted requirement re-inserts its pool rows (reviewer-accepted, round 2). 9. The use cases hand the aggregate drafts that keep field presence (`id` absent vs supplied, `label` absent vs `null`); no id is minted and no label defaulted before the aggregate reconciles (reviewer-accepted, round 2). 10. Rollout: nothing writes a label or reads a requirement id until Story 5 and Story 1, and Story 1 deploys only after this story is fully rolled out (dependency order), so an old revision overlapping the deploy window can only regenerate ids nothing references yet (author, evidence: no consumer of the new fields exists in this story; reviewer's drain requirement not adopted). 11. The options endpoint (`list-service-resource-options.use-case.ts:46-77`) follows requirement order, which was undefined and is now `position` order; picks are keyed by type, so no client depends on it (author). 7. `position` backfill uses a fixed type rank then id, `DEFAULT 0` for old writers, reads `ORDER BY position, id` (reviewer-accepted: today's order is undefined). 8. Label max 80 characters, trimmed via `normalizeText`, no uniqueness in this story (Story 4) (author).
- **Design review:** no new port; persistence stays in `TypeOrmServiceRepository` behind `IServiceRepository`, cache in `CachingServiceRepository`. Likely next changes: Story 4 drops the type uniques and adds the label rule (aggregate, schema, one migration); Story 1 writes `requirement_id` (assignment entity and writer only). Not a hot path (admin write; the read adds `ORDER BY` only).
- **Out of scope / Non-goals:** the public hotsite requirement type (`packages/types/src/hotsite.ts`), any pick or availability contract, the web form, `resource_occupancy`. Story 3 owns the recurring-assignment FK (`…017`, `requirement_id` → requirements, no `ON DELETE`): before it writes non-null ids it must decide how removing a referenced requirement behaves, with an AC and test.
- **Independent review:** Codex, 2 rounds. Round 1 BLOCKED_NEEDS_DECISION (1 Critical, 5 Important: accepted or decided with the user). Round 2 (delta, after the user's answers) BLOCKED_NEEDS_DECISION (2 Critical, 2 Important, 1 Minor): the cascade and field-presence findings accepted (decisions 6 and 9), the options order accepted as a test (11), the rolling-deploy Critical rejected with evidence (decision 10: nothing consumes the new fields until Story 1 and 5), obsolete qualifiers removed. Reviewer disagrees on decision 10 (wants old writers drained first); user decided to keep it (only staging has a database), so no drain gate.
- **Implementation deviations from the locked file list:** `apps/backend/eslint.config.js` (the new migration and `typeorm-service-child-sync.ts` join the reviewed TypeORM allowlist), `apps/backend/src/test/integration-global-setup.ts` (migration registration), `typeorm-resource-occupancy.write-queries.ts` (the hand-written assignments INSERT must list `requirement_id`, written NULL), `typeorm-service-child-sync.ts` (new, the diff persistence), `service-requirement-identity.ts` (new, the reconciliation), the web service editor (`apps/web/features/booking/model/editable-service-items.ts` plus type-only changes in `components/dashboard/services/*`, because the shared read types now require `id`); unchanged although listed: `booking-error.mapper.ts` (both error classes already map to 422), `create-service.use-case.ts`/`update-service.use-case.ts` (they never build requirements), `services.schemas.ts` (reuses the shared Zod schema). Unknown or duplicate leg ids use `ServiceLegInvalidError` (reasons `unknown-id`, `duplicate-id`). Migration verified on legacy-shaped data in a scratch Postgres 17: positions by type rank, ids and labels untouched, re-run safe, an insert without `label`/`position` accepted. The booking-before-edit criterion is `booking.controller.integration.spec.ts` (a booking made before an edit of its service, including a requirement edit by id, keeps its assignment and its resources read); the identity, tenant-isolation, boundary and options-order criteria are `service.controller.integration.spec.ts` ('requirement and leg identity (TD72)', over HTTP) plus `typeorm-service.child-identity.integration.spec.ts` (repository level, booted from the booking integration app).
- **Not verified:** the exact migration timestamp (next free after `1748500000054`, recheck on the day); compile impact on the roughly 60 specs and fixtures that call `ResourceRequirement.create`/`reconstitute`; web fixtures that use the shared service types (`apps/web/features/booking/api/services.spec.ts`); whether any current writer fills `recurring_booking_schedule_resource_assignments.requirement_id`.

### Story 1 — One-off booking and availability keyed by requirement ✅ Done

**Agent:** backend-ts + bff-ts
**Complexity:** L
**Docs to load:** `docs/BUSINESS_LOGIC_REFERENCE.md` § selectionMode resolution algorithm, § Availability computation algorithm and the resource-occupancy sections; `docs/LOCK_CATALOG.md` § The order locks are taken in; `docs/DATABASE_SCHEMA.md` (`booking_line_resource_assignments`, `resource_occupancy`); `docs/API_CONTRACTS.md` § Base Standards + bookings, availability and resource-options sections; `docs/ENGINEERING_RULES_BACKEND.md` § Choosing a race-condition primitive, § A lock only orders callers, § Backend read use cases for cross-context access; `docs/BFF_ARCHITECTURE.md` § Web → BFF Transport Layer.
**Dependencies:** Story 0
**Pattern:** Replace a composite natural key `(serviceId, legIndex, type)` with the requirement's identity; a per-booking exclusion set (Specification-style "taken resources") threaded through resolution; expand/contract for the wire contract (dual-accept window).

**Description:**
Move every one-off booking and availability path from "type is the key" to "requirement id is the key", still without allowing duplicates to be configured (Story 4 enables that). After this story the engine is correct for same-type requirements, and that is covered by tests that build such a service directly.

Scope:
1. `selectionKey()` and the selection/pin plumbing (`resource-resolution-context.helpers.ts`, `resource-occupancy.helpers.ts`, `resource-occupancy-candidate-builders.helpers.ts`, `availability-lines.helpers.ts`, `availability-window-resolution.helpers.ts`, `resource-occupancy.types.ts`) key on the requirement id. `findPinnableRequirement` becomes a lookup by id; an unknown id is a typed 422 (today an extraneous pick is ignored on POST /bookings but rejected on the availability read path; the new behaviour is chosen at discovery).
2. **Same-booking exclusion.** Resolution carries a per-booking, per-window set of resource ids already claimed by earlier requirements, so one resource never fills two requirements of the same booking. Order: pinned `CUSTOMER_CHOICE` picks first, then automatic requirements (`AUTO_ANY`, `AUTO_FUNGIBLE_POOL`, `NONE`), excluding the taken ids. The exclusion is computed **after** the resource locks are acquired (`lockCandidateResources()`; a lock only orders callers who both take it). The same resource in two different legs is legitimate (different windows) and stays allowed. The GIST exclusion constraint and `UQ_booking_bkg_line_res_assign_null_safe` remain as backstops, never the primary check.
3. Occupancy and assignment writes store `requirement_id` on `booking_line_resource_assignments` (Story 0's column). `typeorm-booking-resource-assignments.helpers.ts`'s `SELECT DISTINCT ON (booking_line_id, resource_type, leg_index, quantity_position)` is re-keyed on the requirement id (with a type fallback for rows whose `requirement_id` is `NULL`), because it would otherwise silently drop one of two same-type assignments. The replay query (`queryAssignmentsByBookingLines`) returns `requirement_id`.
4. `distinctRequirements` in `resource-candidate-locking.helpers.ts` dedupes by type plus pool; it is verified to be safe as a lock-set builder only (the lock set is the union of resource ids, taken in one sorted `lockResources` call, so lock order is unchanged) and must not be reused for anything identity-sensitive.
5. Fungible-pool capacity accounting for two same-type requirements with different pools is per requirement; confirm in `availability-query.service.ts`, `booking-slot-conflict.service.ts` and `resource-scoped-availability.helpers.ts` (not fully read during the TD investigation).
6. **Wire contract.** `ResourceSelectionItem` becomes `{ requirementId, resourceId }` in `@ikaro/types`/`@ikaro/validation` (POST /bookings guest and authenticated, both reschedule bodies, `BookingRescheduleOptions.resourceSelections`). The availability query grammar becomes `<serviceId>:<requirementId>:<resourceId>`. For one release the backend and BFF also accept the legacy shape (`resourceType` form) **only when it resolves to exactly one requirement**; an ambiguous legacy pick is a 422. `GET /public/services/:id/resource-options` returns `requirementId` and `label` per requirement entry. Saved availability-alert and deep links keep parsing under the legacy grammar during the window.
7. Error payloads: `BookingResourceSelectionRequiredError` and `BookingServiceResourceTypeUnavailableError` carry the requirement label; a new error code for "unknown requirement in selection" is added to `@ikaro/types` with a translation entry in **both** `packages/i18n/locales/pt-BR/errors.json` and `.../en/errors.json`.

**Backend use case steps:**
1. `RequestBookingUseCase` / `RequestAuthenticatedBookingUseCase`: map picks to requirement ids; resolve pinned picks, then automatic requirements with the taken set, under the resource locks.
2. `GetAvailabilityUseCase` / availability summary: pinned requirements narrow by id; unpinned keep the union; the exclusion applies per window.
3. `ListServiceResourceOptionsUseCase`: one entry per requirement with `requirementId` and `label`.

**Backend HTTP surface:** extends POST /bookings (guest and authenticated), the availability and availability-summary GETs, and the resource-options GET; no new route.
**BFF endpoint spec:** the same BFF routes, with `bookings.schemas.ts`, `schedule-availability.schemas.ts` and `schedule-availability-summary.schemas.ts` accepting the new shape and (for one release) the unambiguous legacy shape; mapper tests assert the new fields.
**New migration / i18n keys / env vars / feature flags:** one migration `1748500000056` (timestamp rechecked on the day): backfills `booking_line_resource_assignments.requirement_id`, replaces the assignment null-safe unique index by one that includes the requirement, and drops the two type-unique constraints on the requirement tables (moved here from Story 4; see the Resolved block); one new error code (unknown requirement in a pick) with entries in both locale files; no env vars; no flags.

**Files to create/modify (locked at story-discovery, 2026-12-17; paths under `apps/backend/src/contexts/booking/` unless stated):**
- Domain (new): `domain/resource-assignment-matching.ts` (+ spec): pure exact assignment of requirement units to candidate resources within one overlap group.
- Application, resolution: `application/use-cases/resource-resolution-context.helpers.ts`, `resource-occupancy.types.ts` (`ResourceSelectionInput` becomes `{ requirementId, resourceId }`), `resource-occupancy.helpers.ts` (`buildSelectionsByKey`, `mergeResourceSelections`, `deriveResourceSelectionsFromAssignments`), `resource-occupancy-candidate-builders.helpers.ts` (`consumeSelections` key; matching per flat line and per leg; candidates carry `requirementId`, `null` for the synthetic degenerate LOCATION requirement), `resource-requirement-resolution.helpers.ts` (strict free-and-open check split out of `preferFreeResources`; labelled errors), `resource-candidate-locking.helpers.ts` (verify: lock set unchanged), `booking-request.mapper.ts`, `booking-request.helpers.ts` (+ their specs).
- Application, new: `application/use-cases/resource-selection-resolution.helpers.ts` (+ spec): the one resolver from an external pick (new or legacy shape) to `{ requirementId, resourceId }`.
- Application, availability: `availability-lines.helpers.ts`, `availability-window-resolution.helpers.ts` (pin lookup by id; matching per group over the free and open candidates), `availability-window-candidates.helpers.ts` (verify-only: its `type|pool` cache key is a pool read, not an identity), `resource-scoped-availability.helpers.ts`, `availability-summary.helpers.ts` (verify-only unless they call the combinator), `application/services/availability-query.service.ts` (`toResourceSelections`, line 90), `application/services/booking-slot-conflict.service.ts` (verify-only: it only locks and checks), `list-service-resource-options.use-case.ts` (one entry per requirement with `requirementId` and `label`).
- Application, callers that carry selections: `approve-booking.use-case.ts`, `reschedule-quote.helpers.ts`, `reschedule-booking-in-transaction.helpers.ts`, `booking-reschedule-options.helpers.ts`, `reschedule-booking.use-case.ts`, `reschedule-booking-as-customer.use-case.ts`, `create-booking-by-staff.use-case.ts`, `request-booking.use-case.ts`, `request-authenticated-booking.use-case.ts`, `application/dtos/{request-booking,request-authenticated-booking,reschedule-booking,reschedule-booking-as-customer,get-availability,get-availability-summary}.dto.ts`, `application/ports/resource-occupancy-repository.port.ts` (`ResourceOccupancyCandidate` and `ResourceLineAssignment` gain `requirementId`).
- Infrastructure: `infrastructure/repositories/typeorm-resource-occupancy.write-queries.ts` (one `INSERT … ON CONFLICT (…, requirement) DO UPDATE SET assigned_at … RETURNING` replaces the insert-plus-fallback pair; the id map is keyed by requirement; the fresh insert writes `requirement_id`), `typeorm-resource-occupancy.read-queries.ts` and `typeorm-resource-occupancy.repository.ts` (`queryAssignmentsByBookingLines` returns `requirement_id`), `typeorm-booking-resource-assignments.helpers.ts` (the `DISTINCT ON` slot key becomes `COALESCE(requirement_id::text, 'type:' || resource_type)`), `infrastructure/entities/booking-line-resource-assignment.entity.ts` (index metadata), `service-resource-requirement.entity.ts` and `service-leg.entity.ts` (the two dropped type-uniques), the new migration `infrastructure/migrations/1748500000056-*.ts` (+ registration in `apps/backend/src/test/integration-global-setup.ts`), `resource-occupancy.entity.ts` (verify-only: no column added).
- Errors: `domain/errors/booking-domain.error.ts` (label on `BookingResourceSelectionRequiredError` and `BookingServiceResourceTypeUnavailableError`; new unknown-requirement error), `infrastructure/http/booking-error.mapper.ts`.
- Shared packages: `packages/validation/src/booking.ts` (+ `booking.spec.ts`: the pick schema accepts the new or the legacy member; the query grammar `serviceId:requirementId:resourceId` parses both, the legacy one being the four-part form), `packages/types/src/booking.dto.ts`, `packages/types/src/hotsite.ts` (options entry gains `requirementId` and `label`), `packages/types/src/error-codes.ts`, `packages/i18n/locales/pt-BR/errors.json`, `packages/i18n/locales/en/errors.json`.
- BFF: `apps/bff/src/features/booking/bookings.schemas.ts`, `bookings.types.ts`, `bookings.mapper.ts`, `schedule-availability.schemas.ts`, `schedule-availability-summary.schemas.ts`, `services.public.controller.ts` (:63-75), `services.mapper.ts` (:235), `services.types.ts` (:155) (+ specs).
- Web (type-only): fixtures and call sites that build `HotsiteServiceResourceOptionsRequirement` or `ResourceSelectionItem` (the web keeps sending the legacy shape until Story 6).
- Test builders under `apps/backend/src/test/builders/booking/` (two same-type requirement entities), `apps/backend/http/booking/{bookings,availability,availability-alerts}.http`, `apps/bff/http/bookings/{bookings,availability-alerts}.http`, `apps/bff/http/schedule/schedule-availability.http`.
- Docs: `docs/API_CONTRACTS.md`, `docs/BUSINESS_LOGIC_REFERENCE.md` (selectionMode resolution, pinned selections, availability; the overlap-group rule and the cross-leg turnover limit), `docs/DATABASE_SCHEMA.md` (assignment index, `requirement_id` written, dropped type-uniques), `docs/LOCK_CATALOG.md` (one line: the exclusion is computed under the existing resource lock), `docs/ERROR_CATALOG.md`, `docs/USE_CASES.md` (UC-050/051/061/063/064 where they say one requirement per type).

**Acceptance criteria — product:**
- [ ] A service built with two same-type requirements (test fixture, not yet configurable in the UI) produces availability that needs **both** requirements free, and a booking fills one resource per requirement.
- [ ] A resource that fills one requirement of a booking is never given to another requirement of the same booking, including `AUTO_ANY` and `AUTO_FUNGIBLE_POOL` against an overlapping pool.
- [ ] Services with one requirement per type behave exactly as before (including old links and old clients during the dual-accept window).
- [ ] An unambiguous legacy pick is accepted for one release; an ambiguous one is refused with a clear error.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `resource-assignment-matching.spec.ts`: pinned plus automatic same-type requirements over overlapping pools never share a resource; automatic vs automatic; fungible (quantity 2) vs any over a pool of 3 gives three distinct ids; the greedy trap (X pool {a,b}, Y pool {a} gives X=b, Y=a); infeasible (both pools {a}) returns a typed outcome; 8 requirements over 200 candidates returns a correct assignment (no timing assertion); preference order is kept when no candidates are shared.
  - [ ] `resource-occupancy.helpers.spec.ts`: two same-type requirements with different pools each fill from their own pool; the same resource in two legs or two lines is allowed; a group whose candidate sets are disjoint takes today's path with the same candidates and no extra repository call (characterization tests written first against current code: workload tie-break, fungible id order, pinned picks, candidate-specific turnover, own-occupancy exclusion, two identical-service lines with ordered picks and a reschedule override, quantity above 1).
  - [ ] Degenerate service (no persisted requirement): every candidate carries `requirementId = null`, never the synthetic LOCATION requirement's id.
  - [ ] `resource-requirement-resolution.helpers.spec.ts`: the strict free-and-open check excludes a busy singleton, a closed or out-of-hours resource and a closure; with no strict match the assignment falls back to eligible resources so the established 409 or hours error is raised downstream; pinned and NONE units take part as fixed edges.
  - [ ] `availability-lines.helpers.spec.ts` and `resource-selection-resolution.helpers.spec.ts`: a pick by requirement id pins the right one of two same-type requirements; an unknown id raises the new typed error; a legacy `{ resourceType }` pick resolves only among the CUSTOMER_CHOICE requirements of that service or leg with that type (0 matches keeps today's behaviour, 2 or more is a 422).
  - [ ] `availability-window-resolution.helpers.spec.ts`: two same-type requirements, one free resource shared by both pools, slot not offered; two free resources, offered; the read verdict equals the write path's on the same mixed free, busy and closed fixture (agreement test).
  - [ ] `typeorm-booking-resource-assignments.helpers.spec.ts`: negative guarantee, the latest-assignment SQL returns both same-type assignments of one line.
  - [ ] `typeorm-resource-occupancy.write-queries.spec.ts`: both assignment statements write `requirement_id`; the conflict target includes the requirement; the returned id map is keyed by requirement.
  - [ ] `packages/validation` `booking.spec.ts`: new and legacy pick schema members, new and legacy query grammar, a mixed or malformed list rejected.
  - [ ] BFF `bookings.mapper.spec.ts`, `services.mapper.spec.ts` and the schema specs: `requirementId` and `label` pass through (each fails if a field is forgotten); the legacy shape is forwarded untouched.
  - [ ] Both error classes carry the label; the new code has an entry in both locale files (the web exhaustiveness test) and a row in `docs/ERROR_CATALOG.md`.
- Integration (real Postgres, the booking integration app; two same-type requirement rows are inserted through the entity builders after the constraint drop):
  - [ ] `booking-same-type-requirements.controller.integration.spec.ts` (new, own tenant): two concurrent requests on a service with two same-type requirements and a shared pool of two resources: exactly one wins, the other gets the 409 (`BookingBundlePartiallyUnavailableError`), never a constraint error; mutation-checked.
  - [ ] Same spec: approval and reschedule replay reproduce the same picks per requirement; a swap of two picks on reschedule; the assignment history A to B to A read after the booking is released or cancelled shows A (terminal read); a booking written before this story (NULL requirement id, a degenerate service) still replays and reads by type.
  - [ ] `typeorm-resource-occupancy.repository.integration.spec.ts`: the migration backfill result on legacy-shaped rows; reuse of the same (resource, leg, unit, requirement) refreshes `assigned_at` and returns that row's id whatever the row order; two requirements on one resource keep two rows.
  - [ ] Legacy compatibility: the existing booking and availability integration specs keep the legacy pick shape and pass unchanged (the saved deep links and the old web serialization); one spec sends the legacy shape to a service with two CUSTOMER_CHOICE requirements of that type and gets the 422.
  - [ ] `list-service-resource-options` over HTTP returns `requirementId` and `label` per requirement, flat and legged.
- Tenant isolation:
  - [ ] A requirement id owned by another tenant, in a pick on POST /bookings (guest and authenticated), a reschedule body and the availability query, is rejected as unknown (422), and nothing is written.
- Role matrix:
  - [ ] Guest, customer, staff and manager keep their current access on POST /bookings and the availability reads with a requirement-id pick (existing role specs extended).
- Migration (no migration spec, `docs/ENGINEERING_RULES_TESTING.md` § Migration specs): real-environment verification on legacy-shaped data: the backfill matches by (service, type, leg), rows whose requirement no longer exists stay NULL, a re-run is safe, the old index is gone and the new one enforces, both type-uniques are gone and the tenant-id uniques stay; results recorded in the PR body.
- E2E: none for this story. The web keeps sending the legacy shape until Story 6, so the existing booking and availability E2E specs staying green is the proof of the compatibility window (verify-only).
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean (apps/web included: fixture type fixes)

**Resolved during story-discovery (2026-12-17):**
- **Pattern:** exact assignment (bipartite matching) of requirement units to candidate resources inside an overlap group, one pure function used by the write path and the read path; expand/contract for the wire contract (dual-accept window). Force: with overlapping pools a greedy "taken ids" set fails solvable cases and the read path cannot reproduce it, so slots would be offered that then 409.
- **Decisions:** 1. Overlap group = all requirements of one flat line, or of one leg (every window starts at the same instant); separate lines and legs are independent, as today; a resource's turnover running into the next leg stays an existing edge case, noted in `docs/BUSINESS_LOGIC_REFERENCE.md` (user: exact matching per group). 2. Matching runs only when the candidate sets of a group intersect, so every existing service keeps today's code path, hours-gate failures and error classes; edges are the strict free-and-open candidates (own effective window, hours gate, closures), and with no strict match the assignment falls back to eligible resources so `assertSlotFree` and the hours check raise the established errors; structurally infeasible (pools too small, two requirements pinned to one resource) is a 422 `BookingServiceResourceTypeUnavailableError` (author, reviewer-accepted: `preferFreeResources` is not a feasibility graph). 3. Assignment history: the migration backfills `requirement_id` by (service, type, leg) before the constraints go (unambiguous while types are unique), the null-safe unique index gains the requirement, the upsert is one `INSERT … ON CONFLICT DO UPDATE SET assigned_at … RETURNING`, and `assigned_at` means "last placed"; resource, name and requirement of a row are never rewritten; the latest read keys on `COALESCE(requirement_id::text, 'type:' || resource_type)`; this fixes the existing A to B to A staleness at its root; the first-placement time of a repeated tuple is lost, accepted pre-production (user: recommended option; reviewer-accepted). 4. The two type-unique constraints are dropped in this story's migration, moved from Story 4, so integration tests use real rows; the domain `duplicate-type` rule stays the gate until Story 4 (user). 5. An id in a pick that names no requirement of that service is a 422 on every user-supplied path (guest and authenticated POST, both reschedule bodies, availability); replay of stored assignments ignores ids that no longer exist; a known id on a non-CUSTOMER_CHOICE requirement keeps today's behaviour (ignored on write, 422 on read) (user). 6. Legacy pick shape is accepted until Story 7 deletes it (Story 6 is the first story that sends the new one); a legacy pick resolves among the CUSTOMER_CHOICE requirements of that service or leg with that type (author). 7. The synthetic degenerate LOCATION requirement is never persisted: its candidates carry `requirementId = null` (reviewer-accepted). 8. `resource_occupancy` gets no column: occupancy links to its assignment row (author, evidence: `INSERT_OCCUPANCY_SQL`). 9. Fungible capacity (open decision 6) is answered by the matching; `booking-slot-conflict.service.ts` only locks and checks and is unchanged.
- **Design review:** `resource-assignment-matching.ts`: no port (pure, no I/O); likely next changes: role-qualified staff requirements change only the candidate-set builder, a weighted preference changes only the order passed in. `resource-selection-resolution.helpers.ts`: removing the legacy shape after Story 7 deletes one branch and the legacy member of two schemas. Load: matching is O(units x candidates) in memory per group, no queries; the disjoint-sets check keeps today's cost for single-requirement-per-type services; the cap of open decision 2 is not relied on.
- **Out of scope / Non-goals:** the web (Stories 5 to 7), recurring picks (Story 3), booking detail rows, reassign and the reschedule-options content (Story 2; only the reschedule request-body pick shape is here), enabling duplicates in the aggregate (Story 4), the cross-leg turnover overlap, `preferredRequirementId` on alerts.
- **Independent review:** Codex, 2 rounds. Round 1 BLOCKED_NEEDS_DECISION (3 Critical, 4 Important, 1 Minor): the audit-mutation and legacy-grouping findings, the interval-aware matching scope, the synthetic requirement, the fixture constraint and the missing files and tests were accepted; the cap claim was withdrawn. Round 2 (delta) CHANGES_REQUESTED (3 Critical, 3 Important, 1 Minor): `preferFreeResources` is not a feasibility graph, A to B to A staleness and the fallback join keyed without the requirement were accepted and reworked into decisions 2 and 3; the reworked design was not re-reviewed (two-round ceiling). No point is contested.
- **Not verified:** the exact migration timestamp (next free after `1748500000055`, recheck on the day); whether `Service.reconstitute` plus the entity builders can seed two same-type rows once the constraints are dropped; the exact callers of the combinator in `availability-summary.helpers.ts`; the count of web fixtures needing `requirementId` and `label`; the rolling-deploy window in which an old revision can still write a NULL-requirement row (staging only, no drain gate, as in Story 0 decision 10).

### Story 2 — Booking read side and operations keyed by requirement ✅ Done

**Agent:** backend-ts + bff-ts
**Complexity:** M
**Docs to load:** `docs/BUSINESS_LOGIC_REFERENCE.md` § reschedule, REASSIGN and future-commitment sections; `docs/API_CONTRACTS.md` (booking detail resources, reschedule options, future-commitment worklist); `docs/USE_CASES.md` UC-069, UC-072, UC-073 (and the booking-detail UCs); `docs/ENGINEERING_RULES_BACKEND.md` § Backend read use cases for cross-context access.
**Dependencies:** Story 1
**Pattern:** Lookup by identity with a documented legacy fallback (type) for rows that predate the snapshot.

**Description:**
Every place that asks "which requirement did this assignment fill?" answers it by type today (`findRequirementForAssignment`, first same-type match). Re-key them on the requirement id from the assignment snapshot (Story 1), falling back to type only when `requirement_id` is `NULL` and the service has exactly one requirement of that type. The customer email sent after a REASSIGN is part of this story, because it names the new resource and is ambiguous once a booking holds two same-type resources.

1. `booking-detail-resources.helpers.ts`: group per requirement (today `${lineId}:${resourceType}` merges two same-type requirements), expose `requirementId` and `requirementLabel`, order by position, not `resourceType.localeCompare`.
2. `future-commitment-alternatives.helpers.ts` and `booking-reschedule-options.helpers.ts`: `findRequirementForAssignment` by id; reschedule options emit `{ requirementId, resourceId }` picks and `keptPicks` carrying the requirement label.
3. `resource-reassignment.helpers.ts`: a source resource sits on one specific requirement, so the candidate pool is **that requirement's** pool; a candidate is excluded when it already fills another requirement of the booking (`alreadyOnBooking`); `toMovedCandidate` preserves `requirementId`; explicit-target validation checks the requirement's pool.
4. `RescheduleBookingUseCase`/`RescheduleBookingAsCustomerUseCase`: kept picks are replayed by requirement id.
5. Response DTOs: `BookingLineResourceEntry`, `BookingRescheduleKeptPick` and the assigned-resources payload gain `requirementId` and `requirementLabel`; `resourceType` stays for icons and ordering.
6. **Customer notification after a REASSIGN (the only email that names a resource).** Today `BookingResourceReassigned` carries a single `newResourceName` and the email shows "Novo recurso: <name>" (`newResourceLabel` in `email-tables.json`), or only "another resource now serves your booking" when the moved requirement does not disclose the resource. With a kit and a camera on one booking, "Kit LED painel" alone does not say which item changed. Changes:
   - `BookingResourceReassigned` data gains an optional `requirementLabel: string | null` (additive; `eventVersion` stays 1, existing consumers ignore it). `future-commitment-reassign.helpers.ts` sets it from the moved requirement; `Booking.recordResourceReassigned()` carries it.
   - The disclosure rule is evaluated on the requirement(s) the moved resource filled (decided at discovery, 2026-12-18): the name is included only when **every** affected requirement is `CUSTOMER_CHOICE` or `AUTO_ANY` (`AUTO_FUNGIBLE_POOL`, `NONE` and an undeclared requirement give `null`, as today), and the label is included only together with the name and only when all affected rows filled **one** requirement (otherwise the name goes without a label). One booking can have the source resource on several requirements (the same room in two legs), and one email cannot name hidden and disclosed ones separately.
   - The handler passes `requirementLabel` into `SendBookingResourceReassignedNotificationUseCase`, whose `newResourceLine` reads "<rótulo>: <recurso>" when a label exists (the label replaces the "Novo recurso:" / "New resource:" prefix, composed in code) and keeps today's "<prefixo> <recurso>" otherwise.
   - The manager's reason still never reaches the customer. No other notification names a resource: the booking request, approval, cancellation and reschedule emails, the recurring emails and the availability-alert emails carry no resource, and `ResourceDeactivationImpactRaised` (to the manager) carries only `resourceName` and `affectedCount`, so none of them changes.

**Backend use case steps:** `GetBookingDetailUseCase` resources block; `GetBookingRescheduleOptionsUseCase`; `RescheduleBookingUseCase`; the bulk REASSIGN and future-commitment resolution use cases (`ResolveFutureCommitmentExceptionsUseCase` and `future-commitment-reassign.helpers.ts`); `SendBookingResourceReassignedNotificationUseCase` in the Notification context.
**Backend HTTP surface:** reuses the booking detail, reschedule-options and future-commitment endpoints; response shapes extend, no new route.
**BFF endpoint spec:** the same BFF routes; `bookings.mapper.ts` passes the new fields.
**New migration / i18n keys / env vars / feature flags:** no migration; the REASSIGN email wording changes in both locales (`packages/i18n/locales/pt-BR/email-tables.json` and `.../en/email-tables.json`, and `notifications.json` if the template text changes); no env vars; no flags.
**Prototype references:** `journeys/staff/prototypes/agenda/03m-reassign-two-equipment.html` (Reatribuir offers only the pool of the requirement the source resource filled); the rest of this story has no screen of its own (the labelled rows are Story 7). Open at discovery: with several open future-commitment entries on one booking the decision-panel button reads "Reatribuir {resource}", which two same-type resources may not tell apart.

**Files to create/modify (locked at story-discovery, 2026-12-18; paths under `apps/backend/src/contexts/booking/` unless stated):**
- Ports: `application/ports/booking-repository.port.ts` (`BookingLineResourceAssignment.requirementId`), `application/ports/resource-occupancy-repository.port.ts` (`ResourceBookingImpact.requirementId`).
- Infrastructure: `infrastructure/repositories/typeorm-booking-resource-assignments.helpers.ts` (+ spec: `LATEST_RESOURCE_ASSIGNMENTS_SQL` selects `requirement_id`), `typeorm-resource-occupancy.read-queries.ts` (impact read returns the requirement id), `typeorm-resource-occupancy.repository.ts` and `typeorm-booking.repository.ts` (verify-only: they pass rows through).
- Application: `application/use-cases/future-commitment-alternatives.helpers.ts` (`findRequirementForAssignment` takes the requirement id first, type fallback only when exactly one requirement of that type exists in that flat or leg list; pools per requirement), `booking-detail-resources.helpers.ts` (group per requirement, `requirementId`/`requirementLabel`, requirement-position order), `booking-reschedule-options.helpers.ts` (additive `requirementId`/`requirementLabel`), `resource-reassignment.helpers.ts` (pool and explicit-target check per source requirement; disclosure and label rule), `future-commitment-reassign.helpers.ts` (`requirementLabel` in the result), `resolve-future-commitment-exceptions.use-case.ts` (passes it to `recordResourceReassigned`), `list-future-commitment-exceptions.use-case.ts` (`requirementLabel` on the entry's booking summary), `application/services/raise-future-commitment-exceptions-for-resource.service.ts` (verify-only unless it reads the impact pool by type) (+ their specs). `reschedule-booking.use-case.ts`, `reschedule-booking-as-customer.use-case.ts`, `reschedule-quote.helpers.ts`, `resource-occupancy.helpers.ts` (verify-only: Story 1 already replays picks by requirement id).
- Domain: `domain/booking.aggregate.ts` (`recordResourceReassigned` gains `requirementLabel`), `domain/events/booking-resource-reassigned.event.ts` (optional `requirementLabel: string | null`, `eventVersion` stays 1), `domain/booking-resource-reassigned.spec.ts`.
- Notification (`apps/backend/src/contexts/notification/`): `infrastructure/events/booking-resource-reassigned.handler.ts`, `application/use-cases/send-booking-resource-reassigned-notification/send-booking-resource-reassigned-notification.use-case.ts` (+ specs). `packages/i18n/locales/{pt-BR,en}/email-tables.json` and `notifications.json` verify-only (no new string: the label is composed in code).
- Shared: `packages/types/src/booking.dto.ts` (`BookingLineResourceEntry`, `BookingItineraryLeg`, `BookingRescheduleKeptPick` and the `BookingRescheduleOptions.resourceSelections` item gain `requirementId` and `requirementLabel`; the future-commitment entry summary gains `requirementLabel`); BFF `apps/bff/src/features/booking/bookings.mapper.ts`, `bookings-detail.mapper.ts`, `bookings.types.ts` (+ specs: each new field passes through); web fixtures that build these types (type-only).
- Test builders: `apps/backend/src/test/builders/booking/booking-resource-reassigned-event.builder.ts` (default carries the new field).
- Integration: `apps/backend/src/contexts/booking/infrastructure/booking-same-type-requirements.controller.integration.spec.ts` (Story 1's spec, extended or a sibling on its own tenant) and a notification-consumer path spec of the existing handler tests.
- HTTP: `apps/backend/http/booking/scheduling-exceptions.http`, `bookings.http`; `apps/bff/http/bookings/scheduling-exceptions.http`, `bookings.http`.
- Docs: `docs/API_CONTRACTS.md`, `docs/BUSINESS_LOGIC_REFERENCE.md` (REASSIGN disclosure rule per requirement), `docs/USE_CASES.md` (UC-069, UC-072, UC-073), `docs/DOMAIN_EVENTS.md` (`BookingResourceReassigned` payload, :471), `docs/BOUNDED_CONTEXTS.md` only if its event table lists the payload.
- Checked and unaffected: `notification-template-key.mapping.ts` (`newResourceLine` exists), `docs/LOCK_CATALOG.md` (reassign takes the same resource locks over a narrower candidate set), no migration, no new topic or subscription (no Foundation apply).

**Acceptance criteria — product:**
- [ ] A booking that filled two same-type requirements shows two separate rows, each with its label.
- [ ] Reschedule keeps each requirement's pick separately and shows its label in "kept picks".
- [ ] Bulk REASSIGN of a resource moves the booking to a resource from **the requirement the source filled**, never one already on the booking.
- [ ] Bookings made before this change (no `requirement_id`) still render and reschedule as before.
- [ ] After a REASSIGN on a booking with two same-type resources, the customer's email says which item changed ("Kit de iluminação: Kit LED painel"), in both locales; when the moved requirement does not disclose the resource, the email names neither the resource nor the label, as today.
- [ ] The manager's reason is never part of the customer email.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `booking-detail-resources.helpers.spec.ts`: two same-type named requirements give two entries in requirement-position order, each with `requirementId` and `requirementLabel`; two `AUTO_FUNGIBLE_POOL` same-type requirements give two pool entries with their own quantity; two same-type requirements in one leg keep position order (not `resourceType.localeCompare`); a NULL-`requirement_id` row with an unambiguous type renders as before; a NULL row with two same-type requirements renders one by-type entry with no origin and no label (documented ambiguous-legacy behaviour).
  - [ ] `future-commitment-alternatives.helpers.spec.ts`: `findRequirementForAssignment` by id; type fallback only when exactly one requirement of that type exists in the flat or leg list; ambiguous legacy returns null; a leg lookup never reads the flat list.
  - [ ] `typeorm-booking-resource-assignments.helpers.spec.ts`: the latest-assignment SQL selects `requirement_id` (negative guarantee next to the existing both-assignments test).
  - [ ] `booking-reschedule-options.helpers.spec.ts`: each selection and kept pick carries `requirementId` and `requirementLabel` next to the legacy fields; two same-type kept picks stay two rows.
  - [ ] `resource-reassignment.helpers.spec.ts`: a source on requirement X draws candidates only from X's pool and never from a resource already on the booking; an explicit target in another requirement's pool but not X's is refused (`FutureCommitmentExceptionReassignTargetInvalidError`); the other requirement's occupancy row is re-inserted untouched; `toMovedCandidate` keeps `requirementId`; a source on two requirements (the same resource in two legs) discloses only when both do, and reports a label only when both rows filled one requirement.
  - [ ] `future-commitment-alternatives.helpers.spec.ts` (impacts): alternatives use the pool of the impact's own requirement.
  - [ ] `booking-resource-reassigned.spec.ts`: `recordResourceReassigned` puts `requirementLabel` in the event only together with a disclosed `newResourceName`; `AUTO_FUNGIBLE_POOL`, `NONE` and an undeclared requirement give `null` for both; the event is still `eventVersion` 1.
  - [ ] `booking-resource-reassigned.handler.spec.ts`: the handler maps `requirementLabel` into the use case input; an event without the field (older producer) still works.
  - [ ] `send-booking-resource-reassigned-notification.use-case.spec.ts`: "<rótulo>: <recurso>" with a label, today's "<prefixo> <recurso>" without one, an empty line when nothing is disclosed, in both locales; the rendered email never contains the manager's reason (negative guarantee, pinned).
  - [ ] `list-future-commitment-exceptions.use-case.spec.ts`: the entry's booking summary carries `requirementLabel` of the requirement the source resource filled.
  - [ ] BFF `bookings-detail.mapper.spec.ts` and `bookings.mapper.spec.ts`: `requirementId` and `requirementLabel` pass through for resources, itinerary, kept picks and selections (each fails if a field is forgotten); the customer detail's disclosure filter is unchanged.
- Integration (real Postgres, own tenant, two same-type requirement rows seeded through the entity builders):
  - [ ] REASSIGN across a two-requirement booking moves only the source requirement's resource, leaves the other requirement's row untouched and publishes one `BookingResourceReassigned` with that requirement's label.
  - [ ] Reschedule of a two-requirement booking replays both picks by requirement id; the customer reschedule options for it return two kept picks with their labels.
  - [ ] The booking detail read of a two-requirement booking returns two separate rows with labels; a booking whose assignments have NULL `requirement_id` (written before TD72) still reads, reschedules and reassigns as before.
  - [ ] The published `BookingResourceReassigned` reaches the notification consumer and sends one email naming the label and resource (the emulator consumer path the existing handler specs use).
- Tenant isolation:
  - [ ] Detail, reschedule options, the worklist read and REASSIGN never expose or accept another tenant's requirement or resource (tenant B caller on tenant A booking: 404; a tenant A resource id as tenant B's explicit target: refused).
- Role matrix:
  - [ ] Customer, staff and manager keep their current access on the detail, reschedule-options and REASSIGN routes (existing role specs extended; a guest still gets 401/403).
- E2E: none; covered by integration, UI coverage is Story 7.
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean (apps/web included: fixture type fixes)

**Resolved during story-discovery (2026-12-18):**
- **Pattern:** lookup by identity (requirement id) with one documented legacy fallback by type, inside the single function `findRequirementForAssignment`. Force: the type lookup returns the first same-type requirement, so two same-type requirements merge in the detail, share a pool in REASSIGN and cannot be told apart in an email.
- **Decisions:** 1. REASSIGN email line is "<rótulo>: <recurso>" when a label exists, replacing the "Novo recurso:" prefix, composed in code with no new template variable or locale string (user: recommended option). 2. Reschedule options are additive: the legacy fields stay and `requirementId`/`requirementLabel` are added to each selection and kept pick, because the web serialises the legacy shape until Story 6 and Story 7 deletes it (user). 3. The worklist entry's booking summary gains `requirementLabel` now, and the impact read gains the requirement id, so Story 7 can disambiguate "Reatribuir {resource}" without another backend change (user). 4. Disclosure when one booking has the source resource on several requirements: the name is sent only if every affected requirement discloses, the label only if all affected rows filled one requirement; this replaces the story's "moved requirement only" wording (user, after the reviewer flagged the conflict). 5. Ambiguous legacy row (NULL `requirement_id`, two or more same-type requirements) is treated as "requirement no longer declared": no origin, no label, pool "any active resource of the type" (author). 6. Items 3 and 4 of the story's list were already delivered by Story 1 (`toMovedCandidate` keeps `requirementId`; `deriveResourceSelectionsFromAssignments` replays by id): this story proves them with two-requirement tests and adds no code there (author, evidence resource-reassignment.helpers.ts:236, resource-occupancy.helpers.ts:209-232). 7. No migration, no topic or subscription, no lock change (author).
- **Design review:** `findRequirementForAssignment`: no port (pure); candidates were one function (chosen) vs a second `findRequirementById`; likely next changes: staff roles change only the requirement label and pool source, dropping the legacy fallback removes one branch. Load: not a hot path; one extra column in two existing reads.
- **Out of scope / Non-goals:** the web (Stories 5 to 7), the "Reatribuir" button wording, recurring picks (Story 3), enabling duplicates (Story 4), a `preferredRequirementId` on alerts, journey GAP flips (Story 7).
- **Independent review:** Codex, 1 round, `BLOCKED_NEEDS_DECISION` (0 Critical, 1 Important, 0 Minor). The one finding (disclosure across several affected requirements versus the story text) was accepted and decided by the user (decision 4). The review ended before checking the file list, test plan and design questions, so those rest on the author's own evidence; no second round was run.
- **Not verified:** whether Story 1's integration harness already seeds two same-type requirements through the entity builders; the exact worklist summary DTO file and its BFF mapper; whether `BOUNDED_CONTEXTS.md` lists the event payload; how many web fixtures need the new fields.

### Story 3 — Recurring schedules keyed by requirement ✅ Done

**Agent:** backend-ts + bff-ts
**Complexity:** L
**Docs to load:** `docs/BUSINESS_LOGIC_REFERENCE.md` § recurring reservations; `docs/USE_CASES.md` UC-070, UC-071, UC-073; `docs/DATABASE_SCHEMA.md` (`recurring_booking_schedule_resource_assignments`); `docs/API_CONTRACTS.md` (recurring schedule request/approve); `docs/ENGINEERING_RULES_BACKEND.md` § Migration backfills, § Transactions; `docs/ANTI_PATTERNS.md` (ALTER TABLE rules).
**Dependencies:** Story 0, Story 1
**Pattern:** Lookup by identity (requirement id) replacing a by-type queue, with one documented legacy fallback by type that reuses Story 1's resolver; exact assignment (Story 1's `assignUnits`) for the per-occurrence plan of a bundle. Force: the by-type queue is order-fragile once two same-type `CUSTOMER_CHOICE` requirements exist, and a greedy planner can refuse a bundle that has a valid assignment.

**Description:**
`pickCustomerChoices` (`recurring-service-requirement.helpers.ts`) consumes picks with a per-type queue (`shift()`). `recurring_booking_schedule_resource_assignments.requirement_id` exists (FK to `service_resource_requirements(tenant_id, id)`, no `ON DELETE`) but is always written `null`. With stable ids (Story 0) it can finally be used.

1. The request body picks become `{ requirementId, resourceId }` (`packages/validation/src/booking.ts`, the recurring `resourceSelections`); the legacy `{ resourceType, resourceId }` stays accepted **until Story 7 deletes it** (the web still sends it until Story 6/7), resolved through Story 1's `resolveResourceSelections()` with `unmatchedLegacy: 'ignore'`: unambiguous → resolved, ambiguous or unknown id → 422 `BOOKING_RESOURCE_REQUIREMENT_UNKNOWN` (also another tenant's id).
2. `pickCustomerChoices` indexes by requirement id; a missing pick raises `BookingResourceSelectionRequiredError(type, label)` (the label is passed, so a manager can tell two same-type requirements apart). `buildResourceAssignments` writes the real `requirementId`; approval replays stored rows by id.
3. **Replay rule (fail closed):** a stored row whose `requirement_id` the service still declares → `{ requirementId, resourceId }`; a non-null id the service no longer declares → dropped; **a NULL id is never resolved by type** (after the backfill it means "no known requirement": unmatched, ambiguous, removed, or written by an old revision). The requirement left without a pick refuses the approval with the existing selection-required error; if the only CUSTOMER_CHOICE requirement is gone, the existing policy check (`selection-mode-mismatch`) refuses first. A removed requirement's pick is therefore never attributed to a different requirement.
4. **Migration `1748500000057` (timestamp rechecked on the day), in this order:** drop `FK_booking_rbs_resource_assignments_requirement`; backfill `requirement_id` by `(service_id, resource_type)` only where exactly one requirement of that type exists (Story 1's migration did NOT backfill these rows); add the FK again as `(tenant_id, requirement_id) → service_resource_requirements (tenant_id, id) ON DELETE SET NULL (requirement_id)` as `NOT VALID`, then `VALIDATE CONSTRAINT` as its own statement; add a partial unique index `(tenant_id, recurring_schedule_id, requirement_id) WHERE requirement_id IS NOT NULL` (one pick per requirement, enforced in the database). The column-list `SET NULL (col)` form needs PostgreSQL 15+: verify on a scratch Postgres 17 first and record the lock behaviour.
5. **Root-cause fix in the service child sync:** `typeorm-service-child-sync.ts` stops treating a requirement's (and a leg requirement's) `resource_type` as a delete-and-re-insert key (Story 1's migration already dropped both type-unique constraints, so the reason is gone); a retype becomes an in-place UPDATE that keeps the id. A leg's `leg_index` stays a key. Without this, `SET NULL` would erase a pick on every retype. Remove the "Known limit for TD72 Story 3" comment.
6. **Exact matching for a bundle's per-occurrence plan:** `planBundleOccurrences` (greedy: fixed requirements first, then each takes the least-loaded free resource) is replaced, when the requirements' candidate sets overlap (`haveDisjointCandidates()` false), by `assignUnits()` from `domain/resource-assignment-matching.ts` per occurrence: one unit per requirement, candidates = the requirement's considered resources minus the `unavailableWindows`, in the requirement's preference order (CUSTOMER_CHOICE: the pick; AUTO_ANY: least-loaded then id; AUTO_FUNGIBLE_POOL: id). Disjoint candidates keep today's path and results. Joint-infeasible occurrences are merged with the existing hours/occupancy conflicts before `RecurringBookingScheduleConflictError` is thrown (`recurring-booking-schedule-request.helpers.ts` throws early today), so every affected occurrence is reported. No new queries (day-load query per automatic requirement already exists); cost O(units² × candidates) per occurrence, units capped (open decision 2: 8 per service).
7. `RecurringBookingSchedule.reassignResource` keeps the row's `requirementId` (already true through the spread) and becomes a no-op, returning before `assignmentsDirty` is set, when the target resource is already held by a row of a different requirement. Eligibility already iterates requirements, not types (`assertServiceEligible`); verify-only plus a test.
8. Schedule reads list `resourceAssignments` with `requirementId` and `requirementLabel` (null label when the requirement has none or the id is NULL); label reaches customer and staff reads, `resourceName` stays staff-only. An `AUTO_*` requirement still has no schedule-level resource.

**Backend use case steps:** `RequestRecurringBookingScheduleUseCase`, `ApproveRecurringBookingScheduleUseCase`, the bundle plan and conflict check, occurrence materialisation (verify-only: already writes ids per requirement), schedule result mapping, bulk REASSIGN's schedule-assignment sync (UC-073).
**Backend HTTP surface:** extends the recurring request, approve and read endpoints; no new route (tenant-access policy unchanged).
**BFF endpoint spec:** pass-through. `recurring-booking-schedules.schemas.ts` re-exports the shared validation schema, the controller forwards the backend response unchanged; only specs change.
**New migration / i18n keys / env vars / feature flags:** one migration (FK change + backfill + partial unique index); no new error code (reuses `BOOKING_RESOURCE_REQUIREMENT_UNKNOWN` and the existing selection-required code); no env vars; no flags; no event or topic change (events carry `resourceIds` only), so no Foundation apply.

**Files to create/modify:**
- Backend use cases (`apps/backend/src/contexts/booking/application/use-cases/`): `recurring-service-requirement.helpers.ts`, `recurring-booking-schedule-eligibility.helpers.ts`, `recurring-considered-resources.helpers.ts`, `recurring-occurrence-resource-plan.helpers.ts`, `recurring-booking-schedule-request.helpers.ts`, `recurring-booking-schedule-result.helpers.ts`, `request-recurring-booking-schedule.use-case.ts`, `request-recurring-booking-schedule.types.ts`, `approve-recurring-booking-schedule.use-case.ts`, `list-recurring-booking-schedules.use-case.ts`, `get-recurring-booking-schedule.use-case.ts`; verify-only: `materialize-recurring-schedule-occurrences.helpers.ts`, `recurring-occurrence-occupancy.helpers.ts`
- Domain: `domain/recurring-booking-schedule.aggregate.ts` (reassign guard), `domain/recurring-booking-schedule.types.ts` (request input `requirementId: string`)
- Infrastructure: `infrastructure/repositories/typeorm-service-child-sync.ts`; new migration `infrastructure/migrations/1748500000057-*.ts`; `apps/backend/src/test/integration-global-setup.ts` (migration registration); verify-only: the assignment entity and `typeorm-recurring-booking-schedule.mapper.ts`
- `packages/validation/src/booking.ts` (recurring body: union of `RequirementResourceSelectionSchema` and a recurring legacy `{ resourceType, resourceId }`; the existing `LegacyResourceSelectionSchema` needs `serviceId`), `packages/types/src/recurring-booking-schedule.dto.ts` (assignment `requirementId`/`requirementLabel`, request selection union)
- BFF (verify-only code, spec updates): `apps/bff/src/features/booking/recurring-booking-schedules.{schemas,types,controller}.ts`, `recurring-booking-schedules.schemas.spec.ts`, `recurring-booking-schedules.controller.component.spec.ts`
- Tests: shared same-type seeding util under `apps/backend/src/test/utils/` extracted from `booking-same-type-requirements.controller.integration.spec.ts` (modify it to use the util); new `controllers/recurring-booking-schedule-same-type-requirements.controller.integration.spec.ts`; updated specs `recurring-booking-schedule-eligibility.helpers.spec.ts`, `recurring-occurrence-resource-plan.helpers.spec.ts`, `request-/approve-recurring-booking-schedule.use-case.spec.ts`, `recurring-booking-schedule-result.helpers.spec.ts`, `materialize-recurring-schedule-occurrences.helpers.spec.ts`, `recurring-booking-schedule.aggregate.spec.ts`, `future-commitment-schedule-sync.helpers.spec.ts`, `typeorm-service.child-identity.integration.spec.ts`, `typeorm-service.repository.spec.ts`, `recurring-booking-schedule.controller.spec.ts`
- Docs and requests: `docs/USE_CASES.md` (UC-070 precondition, UC-071, UC-073), `docs/API_CONTRACTS.md` (~:1166 and the schedule response), `docs/DATABASE_SCHEMA.md` (:720-729 and the sync wording), `docs/BUSINESS_LOGIC_REFERENCE.md` § recurring (planner), `apps/backend/http/booking/recurring-booking-schedules.http`, `apps/bff/http/bookings/recurring-booking-schedules.http`; stale comments at `recurring-booking-schedule-eligibility.helpers.ts:48` and `typeorm-service-child-sync.ts:23-26`

**Acceptance criteria — product:**
- [ ] A recurring request for a service with two same-type `CUSTOMER_CHOICE` requirements stores one pick per requirement, regardless of the order the client sends them.
- [ ] Approving the schedule reproduces the same picks; an edit to the service while the request waited refuses the approval, and the refusal names the requirement.
- [ ] A removed requirement's pick is never applied to a different requirement.
- [ ] A bulk REASSIGN of a schedule's pick follows the requirement it fills.
- [ ] A bundle whose automatic requirements have overlapping pools is accepted whenever a valid assignment exists, and refused with every affected occurrence listed otherwise.
- [ ] Existing schedules keep working after the backfill.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `pickCustomerChoices` by requirement id (`recurring-booking-schedule-eligibility.helpers.spec.ts`): reversed input gives the same assignment; a missing pick is `BookingResourceSelectionRequiredError` carrying the label; one resource for two requirements is a typed error; a known id of a non-CUSTOMER_CHOICE requirement is ignored.
  - [ ] Legacy `{ resourceType }` pick: resolved when unambiguous; ambiguous → 422 `('ambiguous')`; unknown id → 422 `('unknown')` (same spec).
  - [ ] `buildResourceAssignments` writes the real `requirementId`.
  - [ ] Request use case stores one assignment per requirement with ids; approve replays by id (`request-/approve-recurring-booking-schedule.use-case.spec.ts`).
  - [ ] Approve: one of two requirements removed → selection-required; sole choice removed → `selection-mode-mismatch`; NULL id never resolved by type; a removed choice plus a newly added same-type choice → refused, the old pick not attributed to the new one.
  - [ ] Result carries `requirementId` and `requirementLabel` (null label when none); the customer read has the label and no `resourceName` (`recurring-booking-schedule-result.helpers.spec.ts`).
  - [ ] Materialisation of two same-type requirements writes two distinct requirement ids per occurrence (`materialize-recurring-schedule-occurrences.helpers.spec.ts`).
  - [ ] Aggregate `reassignResource` keeps the `requirementId`; no-op and not dirty when the target belongs to another requirement; sync-level test: schedule rows {X: A, Y: B}, occurrences moved A→B → no child replacement (`recurring-booking-schedule.aggregate.spec.ts`, `future-commitment-schedule-sync.helpers.spec.ts`).
  - [ ] Planner (`recurring-occurrence-resource-plan.helpers.spec.ts`): resources A, B, C, three AUTO_ANY requirements with pools {A,B}, {A,C}, {A,C}: the OLD planner refuses (proved before the change), exact matching assigns B, A, C; disjoint candidates give the previous result; a genuinely infeasible bundle is a conflict; per-occurrence availability gives per-occurrence assignments; with no contention each requirement gets its preferred resource.
  - [ ] Whole-term check: one occurrence fails hours or occupancy and another is individually feasible but jointly unmatchable → both reported, existing reason precedence kept (request helpers spec).
  - [ ] Service child sync: a retype keeps the row id and issues no delete; a leg `leg_index` change still deletes and re-inserts; a type swap between two requirements works (`typeorm-service.repository.spec.ts`).
  - [ ] BFF schema accepts the id shape and the legacy shape and rejects other shapes (`recurring-booking-schedules.schemas.spec.ts`).
- Integration (real Postgres, `recurring-booking-schedule-same-type-requirements.controller.integration.spec.ts`):
  - [ ] Request → approve → materialise a two-same-type-requirement bundle with the picks sent reversed: stored ids correct, two occupancy rows per occurrence with distinct requirement ids; cancelling one occurrence releases both of its rows and only those.
  - [ ] Retype a referenced requirement via PATCH → 200, row id and the schedule's requirement id unchanged, approval refused (pick of the wrong type); remove it via PATCH → 200, the schedule row's `requirement_id` becomes NULL (row kept), approval refused; flat and leg retype keep ids and pool rows (`typeorm-service.child-identity.integration.spec.ts`).
  - [ ] Legacy shape over HTTP: unambiguous accepted, ambiguous 422.
  - [ ] The partial unique index rejects a second row for the same requirement.
  - [ ] A bundle with overlapping automatic pools that the greedy planner refused is accepted and writes distinct resources per occurrence.
  - [ ] Customer's own request and staff-on-behalf request both succeed with an id pick.
  - [ ] Migration verified on legacy-shaped data in a scratch PostgreSQL 17 and recorded in the PR: unique-type row filled, unmatched row left NULL, ambiguous row left NULL, re-run is a no-op, FK deletion nulls only `requirement_id` (never `tenant_id`), cross-tenant FK rejected, lock behaviour of `NOT VALID`/`VALIDATE`. No migration spec (`docs/ENGINEERING_RULES_TESTING.md` § Migration specs).
- Tenant isolation:
  - [ ] Another tenant's requirement id in a recurring request → 422, nothing written (integration spec above).
- E2E: none here — no UI; Story 7 owns it. No concurrency scenario: no new lock or write path (the request already serialises on the service row and the sorted resource locks).
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-18):**
- **Pattern:** lookup by identity with one legacy fallback through Story 1's resolver; exact assignment (`assignUnits`) for overlapping automatic pools. Force: the by-type queue is order-fragile with two same-type choices, and a greedy planner refuses bundles that have a valid assignment while the one-off path accepts them.
- **Decisions:** 1. FK kept as a composite FK with `ON DELETE SET NULL (requirement_id)`, honouring CLAUDE.md §2 invariant 4 (decided by: user, over the author's drop-FK recommendation). 2. The service sync stops treating `resource_type` as a key, so a retype keeps the id and SET NULL fires only on a genuine removal (author, reviewer-accepted evidence: migration 1748500000056 dropped the type-unique constraints). 3. A NULL requirement id is never resolved by type on approve; the approval refuses with the selection-required error naming the requirement (reviewer-accepted Critical: a removed pick must not move to a new same-type requirement; confirmed by user at the contract ask). 4. Legacy pick shape accepted until Story 7, not one release (author, evidence: the web still sends it; Story 1 decision 6). 5. Unknown id → 422 on the write path, stored ids that no longer exist are dropped on replay (Story 1 decision 5). 6. Exact matching for recurring bundles with overlapping pools (user's criteria "best long-term, correct, no workaround"; confirmed at the contract ask); disjoint candidates keep today's path. 7. Partial unique index for one pick per requirement (author; CLAUDE.md §7 cross-row invariants at the DB layer). 8. `reassignResource` guard (reviewer-accepted). 9. Requirement label reaches customer and staff reads (author, evidence: Story 2 shows labels on reschedule options and the public resource-options). 10. No event, topic, lock or error-code change; BFF is a pass-through; the story's BFF file list and its claim that Story 1's migration backfilled recurring rows were wrong and are corrected here (author).
- **Design review:** no new port (pure functions). Candidates for pick resolution: reuse `resolveResourceSelections` (chosen) vs a recurring-only resolver. Likely next changes: Story 7 deletes the legacy branch and schema member; staff roles change only the requirement label and pool source. Load: not a hot path; matching is in memory, no new queries; cost O(units² × candidates) per occurrence with units capped.
- **Out of scope / Non-goals:** the web (Stories 5 to 7, including showing a removed requirement's pick), enabling duplicates (Story 4), `preferredRequirementId` on alerts, cross-leg turnover, journey GAP flips and legacy removal (Story 7).
- **Independent review:** Codex, 2 rounds. Round 1 BLOCKED_NEEDS_DECISION (1 Critical, 2 Important): replay of an obsolete id and the REASSIGN collision accepted, the wrong spec filename accepted. Round 2 (delta after the user's answers) CHANGES_REQUESTED (1 Critical, 3 Important, 1 Minor): NULL provenance, early conflict throw, cost claim, FK validation strategy and the unfinished counterexample accepted and reworked (decisions 3, 7, the migration order, the test plan); the reworked contract was not re-reviewed (two-round ceiling). No point is contested.
- **Not verified:** `SET NULL (col)` behaviour and locking on PostgreSQL 17 (no psql in the review environment; first implementation step); exact `integration-global-setup.ts` registration shape; whether the backend's `RequestRecurringBookingScheduleSchema` is the shared validation schema or a copy; whether a worklist REASSIGN integration harness exists for a schedule; whether `docs/BUSINESS_LOGIC_REFERENCE.md` keys recurring picks by type; realistic term and candidate caps (performance not measured).

### Story 4 — Enable same-type requirements (backend) ✅ Done

**Agent:** backend-ts + bff-ts
**Complexity:** L
**Docs to load:** `docs/DOMAIN_MODEL.md` (`Service` invariants); `docs/DATABASE_SCHEMA.md` (requirement tables); `docs/ANTI_PATTERNS.md` (ALTER/CHECK rules); `docs/ENGINEERING_RULES_SHARED.md` § Adding a new error — checklist; `docs/ERROR_CATALOG.md` § Code Origins; `docs/API_CONTRACTS.md` services section; `docs/USE_CASES.md` UC-050, UC-051, UC-052, UC-056.
**Dependencies:** Story 1, Story 2, Story 3
**Pattern:** The contract step of expand/contract: the feature switch is the removal of a constraint, preceded by every consumer being ready.

**Description:**
This is the story that turns the capability on. After Stories 0–3, every consumer is keyed by requirement id, so the `duplicate-type` rule can go (the type-unique constraints already went in Story 1's migration).

1. **No migration.** The supporting indexes already exist (`IDX_service_resource_requirements_tenant_service_position` and `IDX_service_leg_resource_requirements_tenant_leg_position`, migration `1748500000056`), and both type-unique constraints are gone.
2. Domain, in `resource-requirement-availability.ts` (extend the existing shared assertion, which `Service.setResourceRequirements()` and `Service.setLegs()` already call per flat set and per leg): remove `duplicate-type`; add `location-not-repeatable` (at most one `LOCATION` per service/leg); `label-required` (every requirement of a type that appears more than once needs a non-empty label; a lone requirement keeps it optional); `duplicate-label` (unique per service-or-leg and type, trimmed and case-insensitive); `too-many-per-type` (at most 4 per type); `too-many-units` (sum of `requiredQuantity` at most 8 per service/leg, which also bounds the matcher cost Story 3 relies on); `combined-demand-unsatisfiable` (per type group, build one unit per `requiredQuantity` with the requirement's candidates and run `assignUnits()` from `resource-assignment-matching.ts`: exact, where the sum-versus-union test would pass `{r1}`, `{r1}`, `{r2,r3}`); the single-requirement case keeps `quantity-exceeds-candidates`.
3. Identity: `reconcileRequirements()` no longer matches an input with no `id` by type when the service holds two or more stored requirements of that type: it is a new requirement when the request names stored ones of that type by id (how the form adds a row), and `id-required` when it names none; single-type services keep matching by type as today.
4. `LOCATION` stays a single implicit requirement (not repeatable). `ClassResourceSlot`/`SESSION` is untouched and keeps `ClassResourceSlotDuplicateTypeError`.
5. **One error code per new reason** (the SESSION slot precedent), each with pt-BR and en text, an `ERROR_CATALOG.md` row and a mapper branch. `field` is the path of the offending row: `resourceRequirements.<i>.label` for a flat service, `legs.<legIndex>.resourceRequirements.<i>.label` inside a leg (the leg's `legIndex`, not its submission index: legs are sorted only after validation), so Story 5 can mark the right row.
6. `ActivateServiceUseCase`, `CreateServiceUseCase` and `UpdateServiceUseCase` do not take or re-check requirements today and stay as they are. The recurrence eligibility helper (UC-055) is re-verified with a same-type test.
7. Docs: `DOMAIN_MODEL.md`, `DATABASE_SCHEMA.md`, `API_CONTRACTS.md`, `USE_CASES.md` UC-050/051/052/056, `BUSINESS_LOGIC_REFERENCE.md`, `LOCK_CATALOG.md` (the line naming the two constraints) say that requirements are identified by id and label, and **item 19 of the multivertical discovery data model gets a dated note that it was reversed here, with the reason**.

**Backend use case steps:** `UpdateServiceResourceRequirementsUseCase` and `UpdateServiceLegsUseCase` (unchanged code: they call the aggregate inside `findByIdForUpdate`; new spec cases only).
**Backend HTTP surface:** reuses `PATCH /services/:id/resource-requirements` and `PUT /services/:id/legs`; new 422 codes (list in the Resolved block).
**BFF endpoint spec:** no change. `services.schemas.ts` only re-exports the shared schemas and `packages/validation/src/booking.ts` has no one-per-type refinement (arrays `.max(20)`); the domain is the single authority for the new limits.
**New migration / i18n keys / env vars / feature flags:** no migration; new error codes with entries in both `packages/i18n/locales/pt-BR/errors.json` and `.../en/errors.json`; no env vars; no flags.

**Files to create/modify:**
- Modify: `apps/backend/src/contexts/booking/domain/resource-requirement-availability.ts` (+ `.spec.ts`), `domain/service-requirement-identity.ts` (+ `service-requirement-identity.spec.ts`), `domain/errors/booking-service.error.ts` (new reasons and error classes), `infrastructure/http/booking-error.mapper.ts` (+ `.spec.ts`)
- Modify: `packages/types/src/error-codes.ts`, `packages/i18n/locales/pt-BR/errors.json`, `packages/i18n/locales/en/errors.json`, `docs/ERROR_CATALOG.md`
- Modify (specs only): `apps/backend/src/contexts/booking/domain/service.spec.ts`, `application/use-cases/update-service-resource-requirements.use-case.spec.ts`, `application/use-cases/update-service-legs.use-case.spec.ts`, `application/use-cases/recurring-booking-schedule-eligibility.helpers.spec.ts` (a same-type case)
- Modify: `apps/backend/src/contexts/booking/infrastructure/controllers/booking-same-type-requirements.controller.integration.spec.ts` (and its fixture `apps/backend/src/test/utils/same-type-requirements-fixture.ts` if a second leg/tenant seed is missing)
- Modify: `apps/backend/http/booking/services.http` and `apps/bff/http/services/services.http`
- Modify docs: `docs/DOMAIN_MODEL.md`, `docs/DATABASE_SCHEMA.md`, `docs/API_CONTRACTS.md`, `docs/USE_CASES.md`, `docs/BUSINESS_LOGIC_REFERENCE.md`, `docs/LOCK_CATALOG.md`, `docs/discovery/multivertical-booking/multivertical-booking_DATA_MODEL.md` (dated reversal note on item 19 and its line 254)
- Verify-only: `domain/service.aggregate.ts`, `domain/resource-requirement.ts`, `application/use-cases/activate-service.use-case.ts`, `create-service.use-case.ts`, `update-service.use-case.ts`, `active-resource-types.util.ts`, `infrastructure/entities/service-resource-requirement.entity.ts`, `service-leg.entity.ts`, `packages/validation/src/booking.ts`, `packages/types/src/service.dto.ts`, `apps/bff/src/features/booking/services.schemas.ts`, `services.controller.ts`, `infrastructure/repositories/typeorm-service.child-identity.integration.spec.ts`

**Acceptance criteria — product:**
- [ ] A manager can save a service (flat or per leg) with two `EQUIPMENT` requirements, each with its own label and pool, and the service is bookable end to end (verified in Story 7's E2E).
- [ ] Saving two requirements of the same type with the same label, a missing label on a repeated type, more than the limits, or a combined demand the pools cannot satisfy is refused with a specific, localized error whose `field` names the row (and the leg).
- [ ] `LOCATION` cannot be repeated; `SESSION` services behave as before.
- [ ] Existing services are unaffected.

**Acceptance criteria — technical:**
- Unit (`resource-requirement-availability.spec.ts`):
  - [ ] Two same-type requirements with distinct labels are accepted, flat and inside a leg.
  - [ ] A repeated type with a null or blank label is `label-required`; a lone requirement with a null label is accepted (negative guarantee).
  - [ ] The same label with different case or spaces is `duplicate-label`; the same label on two different types is accepted.
  - [ ] 4 per type is accepted and 5 is `too-many-per-type`; units summing to 8 are accepted and 9 is `too-many-units`.
  - [ ] A second `LOCATION` requirement is rejected; one is accepted.
  - [ ] Combined demand: two `EQUIPMENT` of quantity 1 over a one-resource union is rejected, over two is accepted; `{r1}`, `{r1}`, `{r2,r3}` is rejected although sum equals union; overlapping pools that are feasible only by re-assignment are accepted.
  - [ ] Negative guarantees: a leg still needs at least one requirement; a `SESSION` service still rejects a duplicate class slot type with `ClassResourceSlotDuplicateTypeError`; one requirement over too small a pool is still `quantity-exceeds-candidates`.
  - [ ] `field` carries `legs.<legIndex>.resourceRequirements.<i>.label` for a leg submitted out of order and `resourceRequirements.<i>.label` for a flat service.
- Unit (`service-requirement-identity.spec.ts`): [ ] an id-less input whose type has two stored requirements is `id-required`; [ ] an id-less input on a single-type service still matches by type; [ ] reordered inputs that carry ids keep their ids and labels; [ ] a duplicate supplied id is still `duplicate-id` and an unknown one `unknown-id`.
- Unit (`service.spec.ts`, the two use-case specs, recurrence eligibility spec): [ ] `setResourceRequirements` and `setLegs` apply the rules per leg and keep ids stable; [ ] the use cases save two same-type requirements and let each new error through; [ ] a service with two same-type `requiredQuantity = 1` requirements stays recurrence-eligible.
- Unit (`booking-error.mapper.spec.ts`): [ ] every new error class maps to 422 (architecture-check error-mapper coverage).
- Integration (`booking-same-type-requirements.controller.integration.spec.ts`):
  - [ ] Save two same-type requirements flat and in a leg, reload: ids and positions are stable; activate the service.
  - [ ] An id-less resend of that service is rejected with `id-required` and nothing is persisted.
  - [ ] End to end through the API: create service, availability, booking, detail shows both resources.
  - [ ] A service saved the old way (one per type, no label) still saves unchanged.
  - [ ] Every new rejection returns the right code and `field` through the real controller.
- Tenant isolation:
  - [ ] A pool referencing another tenant's resource is rejected (`pool-id-not-active`), and another tenant's manager gets 404 on the service.
- Concurrency: none new (no new lock or write path: the save already runs under `findByIdForUpdate`).
- E2E: none here — the configurable UI arrives in Stories 5–7.
- [ ] Both locale files hold every new error code (the exhaustiveness test), `ERROR_CATALOG.md` has the rows.
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-18):**
- **Pattern:** extend the existing shared domain assertion in place, exact feasibility through the existing `assignUnits()` matcher — force: the story's sum-versus-union check admits infeasible sets, and a second matcher would let the config check and the booking-time engine disagree.
- **Decisions:** 1. One error code per new reason, `field` = leg-aware row path, with new codes `SERVICE_RESOURCE_REQUIREMENT_LABEL_REQUIRED`, `_LABEL_DUPLICATE`, `_TYPE_LIMIT_EXCEEDED`, `_UNIT_LIMIT_EXCEEDED`, `_COMBINED_DEMAND_UNSATISFIABLE`, `_LOCATION_NOT_REPEATABLE`, `_ID_REQUIRED` (final names fixed at implementation, same prefix `BOOKING_`) (decided by: user; precedent SESSION slot codes in `packages/types/src/error-codes.ts`). 2. Caps: at most 4 requirements per type and a sum of `requiredQuantity` of at most 8 per service/leg, which also delivers the unit cap Story 3's cost note assumes; a legacy service above 8 units cannot be re-saved until reduced (staging only, no production data) (user). 3. An id-less input never matches by type once its type has two or more stored requirements: a new requirement when the request names stored ones of that type by id, `id-required` when it names none (user; reviewer finding; refined at implementation, because rejecting every id-less row would also have refused the form's own new row). 4. Labels: required on every requirement of a repeated type, optional on a lone one, unique per (service or leg, type), trimmed and case-insensitive; legacy rows stay NULL, no default label (user; Story 0 decision 1). 5. No activation re-check, no migration, BFF/validation/entities verify-only; the domain is the single authority for the new limits, `packages/validation` keeps `.max(20)` (user, evidence: `Service.activate()` only flips `isActive`; no one-per-type refinement exists). 6. Combined demand is exact via `assignUnits()`, per type group, against active resources at save time; a later deactivation is caught at booking time as today (author, reviewer-accepted). 7. `LOCATION` at most one per service/leg (story AC). 8. Open decisions 1 and 2 of this TD are closed by decisions 2 and 4; the "type prefix only when a type repeats" display rule belongs to Stories 5–7.
- **Design review:** domain assertion has no port (pure); second adapter n/a; likely next changes: staff roles change only the candidate-set builder, a cap change is one constant; not a hot path (admin write, units at most 8).
- **Out of scope / Non-goals:** the web (Stories 5–7), a migration, activation or BFF changes, re-validating stored services when a pool resource is later deactivated, `preferredRequirementId` on alerts.
- **Independent review:** Codex, 1 round, VERDICT BLOCKED_NEEDS_DECISION (0 Critical, 3 Important, all accepted: id-less ambiguity, leg-aware field path, unit cap); the user's answers matched the reviewer's suggestions, so no delta round was run.
- **Not verified:** how the assertion receives the input index for `field` (it works on reconciled requirements in input order: confirm at implementation); whether importing `assignUnits` into `resource-requirement-availability.ts` creates a domain import cycle; whether the shared test builders can build two same-type requirements.
- **Implementation deviations from the locked file list:** the seven new errors are one table-driven class `ResourceRequirementSetInvalidError` in its own file `domain/errors/resource-requirement-set.error.ts` (+ spec), because `booking-service.error.ts` hit the 300-line lint cap; the integration cases are a new `service-same-type-requirements-config.controller.integration.spec.ts` instead of extending the 1023-line existing spec; extra docs touched: `ERROR_CATALOG.md` paragraph, `LOCK_CATALOG.md`; the id-less rule was refined at implementation (new requirement when the request names stored ones of that type by id, `id-required` only when it names none) so the form can still add a row; `ActivateServiceUseCase`, BFF, validation and the entities needed no change. Accepted window: see the Story 5 carry-over (silent drop in the old editor).

### Story 5 — Web: service form with repeatable requirements (flat and per leg)

**Agent:** web-ts
**Complexity:** L
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model and § A form's error or success message lives in the action pane; `docs/CODE_STANDARDS.md`; `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `journeys/README.md`.
**Dependencies:** Story 4
**Pattern:** Controlled list-of-rows form (add/remove) with per-row validation; plain composition — no named pattern applies beyond reuse of the existing UI primitives (`ls apps/web/shared/components/ui/` first).

**Description:**
The service edit form is built around "one card per type" (a checkbox card per type: `ServiceFlatRequirementsCard`, `ServiceLegsPanel`, `ServiceResourceTypeFields`, `ServiceResourceRequirementsPanel`, `handleToggleType`, `find(item.type === type)`). Replace it with a list of requirement rows, in both the flat resource tab and each leg.

1. **Prototypes drawn (2026-12-16, awaiting review).** `/prototype` was run for the staff services journey: `journeys/staff/prototypes/servicos/03k-service-edit-two-equipment.html` (flat, Equipamento twice), `03l-service-edit-legs-two-equipment.html` (step 2 with two equipamentos), `03m-service-edit-requirement-label-errors.html` (duplicate and empty rótulo), `03n-service-edit-requirement-combined-demand.html` (overlapping pools that cannot satisfy both items) and `03o-service-edit-requirement-limit.html` (the limit of 4 reached, add disabled). The older `03-service-edit.html` draws two "Como é escolhido" options where the built component draws three; the new files follow the code, and `03-service-edit.html` is reconciled when this story lands. Story discovery re-checks the screens against the code before implementing, and updates the prototype first if the design changes.
2. Each row: type, label (required when a type repeats), selection mode, pool, quantity, remove. "Add resource" with a type select; `LOCATION` stays a single implicit entry and is not offered. Rows are ordered by type rank (staff, room, equipment) then position; the order drives the customer picker order.
3. Identity: the row's `id` is kept in form state and sent back on save, so an edit keeps requirement ids (Story 0). The dirty-compare in `useServiceEditSession`/`ServiceEditPage` uses the id, not the type.
4. Pools of two same-type rows may overlap; the form explains that one resource can only fill one requirement of a booking, and shows the combined-demand error from the backend inline.
5. Accessibility: each row is a `fieldset` with a legend carrying the label; add/remove buttons announce the row ("Remove Equipment 2"); focus moves to the new row's label input after add and to the add button after remove; errors use `aria-describedby`; the mode picker's radio `name` is unique per row id.
6. Localization: all copy through `useTranslations()` with keys in both `packages/i18n/locales/pt-BR/web.json` and `.../en/web.json` (for example `dashboard.servicesPage.addRequirement`, `removeRequirement`, `requirementLabelField`, its placeholder and hint, `requirementLabelRequired`, `requirementLabelDuplicate`, `requirementLimitReached`, `requirementLabelDefault`).

**Prototype references:** `journeys/staff/prototypes/servicos/03k-service-edit-two-equipment.html`, `03l-service-edit-legs-two-equipment.html`, `03m-service-edit-requirement-label-errors.html`, `03n-service-edit-requirement-combined-demand.html`, `03o-service-edit-requirement-limit.html` (base: `03-service-edit.html`, `03d-service-edit-policy-error.html`), `journeys/staff/servicos.md`, `journeys/staff/prototypes/servicos/dev-notes.md` (§ TD72).
**BFF endpoint spec:** none new — consumes the Story 4 service endpoints through `apps/web/features/booking/api/services.ts`.
**New migration / i18n keys / env vars / feature flags:** i18n keys listed above in both locales; no migration, env vars or flags.

**Files to create/modify:**
- `apps/web/features/booking/components/dashboard/services/ServiceFlatRequirementsCard.tsx`, `ServiceLegsPanel.tsx`, `ServiceResourceRequirementsPanel.tsx`, `ServiceResourceTypeFields.tsx`, `ServiceResourceModePicker.tsx`, `ServiceEditPage.tsx`, `ServiceEditConfigTabPanels.tsx`, `ServiceBookingPolicyPanel.tsx`, `ServiceBufferAfterMinutesField.tsx`, `resource-pool-normalization.ts`, `resource-requirement-quantity.ts`
- `apps/web/features/booking/hooks/useServiceEditSession.ts`, `apps/web/features/booking/types/service.ts`, `apps/web/features/booking/api/services.ts`, `apps/web/features/booking/services/useServices.ts`, `staff-service.fixture.ts`, `apps/web/test-utils.tsx`
- A `.spec.tsx` for every new or changed component under the paths above (same commit rule)
- `apps/web/e2e/helpers/services/index.ts`, `services/service-config-api.ts`, `apps/web/e2e/` service configuration spec (`services-resource-config`)
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json`
- `journeys/staff/servicos.md`, `journeys/staff/prototypes/servicos/*.html` and `dev-notes.md`, `journeys/README.md` index if screens are added

**Carry-over from Story 4 (shipped 2026-12-19, PR #944) — MUST be fixed here; it cannot be left for a later story:**
- **Silent data loss in today's editor (accepted for the window only, user decision 2026-12-19, PR #944).** Story 4 lets the API save two requirements of one type, but the current editor treats a type as one row: `handleToggleType` in `ServiceResourceRequirementsPanel.tsx:116-118` (`current.filter((item) => item.type !== type)`) and the leg sibling in `ServiceLegsPanel.tsx:67-75` remove every row of that type, and a save sends the remainder. Backend reconciliation accepts an empty or shortened list and the child sync deletes the omitted rows, and recurring picks linked to a deleted requirement lose their link (`ON DELETE SET NULL`). This story must close it: the toggle never drops a repeated type's rows silently (removal is per row, with the row's label named), and the form must send the `id` of every row it keeps.
- Add to the technical acceptance criteria and keep as a named test: load a service with two same-type requirements (flat and in a leg), save without touching them, and assert both rows keep their ids and labels (unit, and in the E2E reload). Also: toggling a type off when it holds two or more rows asks for confirmation or is not offered.
- Backend rules the form must mirror, with their 422 codes (all have pt-BR and en text in `errors.json`) and the row path in `field` (`resourceRequirements.<i>.<prop>`, or `legs.<legIndex>.resourceRequirements.<i>.<prop>` inside a leg, `legIndex` and not the submission order): `BOOKING_SERVICE_RESOURCE_REQUIREMENT_LABEL_REQUIRED` and `_LABEL_DUPLICATE` (field `label`; required on every row of a repeated type, unique per type, trimmed and case-insensitive), `_TYPE_LIMIT_EXCEEDED` (more than 4 of a type) and `_UNIT_LIMIT_EXCEEDED` (units over 8 per service or leg), `_COMBINED_DEMAND_UNSATISFIABLE` (field `requiredQuantity` of the row the pools cannot fill), `_LOCATION_NOT_REPEATABLE`, and `_ID_REQUIRED` (an id-less row of a type that already has stored rows, when the request names none of them by id: an id-less row is a new requirement only when its stored siblings are sent with their ids). Do not duplicate these rules in the web beyond cheap hints; the backend is the authority.
- A legacy service whose units already sum above 8 cannot be re-saved until reduced; the form shows the unit-limit error on it like any other.

**Acceptance criteria — product:**
- [ ] A manager can add a second `EQUIPMENT` row ("Lighting kit" with its pool, "Camera" with its pool), save, reload and see both, in a flat service and inside a leg.
- [ ] Removing, relabelling or changing a pool keeps the other rows' ids; no data is lost on save.
- [ ] A duplicate label, the cap, an empty pool and an unsatisfiable combined demand each show an inline, localized error on the right row.
- [ ] Existing single-requirement-per-type services open and save exactly as before.
- [ ] The screen is keyboard-operable and announced correctly (add, remove, errors).

**Acceptance criteria — technical:**
- Unit (Vitest, jsdom):
  - [ ] Add and remove rows (flat and leg); the id is preserved through edits and sent on save.
  - [ ] Duplicate label, cap and `LOCATION`-not-offered states.
  - [ ] Dirty-compare is by id (reordering or relabelling marks dirty; a no-op does not).
  - [ ] Axe checks for a two-same-type-row form; focus management after add and remove.
  - [ ] Both locale files contain every new key (exhaustiveness).
- E2E:
  - [ ] Playwright (`pnpm infra:e2e`, story worktree only): configure a service with a lighting kit and a camera, save, reload, verify.
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

### Story 6 — Web: booking pickers keyed by requirement (guest, customer, staff)

**Agent:** web-ts
**Complexity:** L
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, § The `--ba-*` exception; `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` (the booking module's numbered section); `docs/API_CONTRACTS.md` (resource-options and availability); `docs/BFF_ARCHITECTURE.md` § Web → BFF Transport Layer; `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys; `docs/TESTING_STRATEGY.md`; `journeys/README.md`.
**Dependencies:** Story 4
**Pattern:** Key-by-identity UI state (picks stored by requirement id); plain composition otherwise.

**Description:**
The customer, guest and staff pickers keep a pick per `(serviceId, legIndex, resourceType)` and render one section per requirement with a type-based heading. Change them to the requirement id and the label, and make the same-resource exclusion visible.

1. **Prototypes drawn (2026-12-16, awaiting review).** `journeys/guest/prototypes/book-a-service/05i-picker-two-equipment-sections.html` (one section per customer-choice requirement, headed by its label with the type as a caption; the multi-section wording is used because a unit with several requirements never gets the single-type heading), `05j-picker-resource-taken.html` (a resource chosen in one section is disabled in the sibling same-type section, hint "Já escolhida em <rótulo>"), `04k-success-two-equipment-details.html` ("Equipamento · Kit de iluminação: Kit Softbox") and `04l-confirmation-two-equipment.html` (the review lists own picks as "<rótulo>: com <recurso> (sua escolha)", because "com Kit Softbox" alone cannot tell two equipment picks apart). Per the rule settled on 2026-10-03, an automatic resource (the Sala) has no section and no note in the picker. `04e` needs no variant (intake path, no resource lines). Base: `05f-picker-varias-secoes.html`, `04f-success-details-resources.html`, `04-confirmation.html`. The staff new-booking picker shares the model code; its screen is not drawn separately.
2. `model/resource-picks.ts` (`isSamePickTarget`, `findPick`, `setPick`, `toResourceSelectionItem`, `orderPicks` by `TYPE_ORDER`, `removeInvalidPicks`, `isRequirementPicked`), `model/basket-lines.ts`, `model/booking-payload.ts`, `booking-deep-link.ts`, `availability-alert-link.ts` and the booking hooks use the requirement id. `ResourcePicker` and `NewBookingResourcePickerStep` use the requirement id for the radio `groupName` and the React `key`. One section per requirement, headed by its label (fallback "Equipment 1/2"), ordered by service/leg then type rank then position.
3. `model/resource-picker-copy.ts`: the single-vs-multi `scope` is computed from the **number of requirements**, not the set of types.
4. `use-requirement-text.ts` and the type-keyed copy groups (`sectionTitle.*`, `headingSingle.*`, `autoAnyLine.*`, `autoChosen.*`, `resourceNoOptions.*`) get label-aware variants (`sectionTitleLabeled`, `autoAnyLabeled`, `autoChosenLabeled`, `headingMulti` fallbacks) in both locales.
5. A resource already chosen in a sibling same-type section is disabled in the others; the backend's `resource picked twice` 422 stays the backstop.
6. Availability query and deep links are written in the new grammar; links saved before the change keep parsing for one release.
7. `features/platform/hotsite/api/schedule.ts` and `apps/web/e2e/helpers/booking-form/flow.ts` build the new query string; the guest hotsite and the dashboard booking flow share the model code but not branding (`--ba-*` only in the hotsite tree).

**Prototype references:** `journeys/guest/prototypes/book-a-service/05i-picker-two-equipment-sections.html`, `05j-picker-resource-taken.html`, `04k-success-two-equipment-details.html`, `04l-confirmation-two-equipment.html` (base: `05f`, `04f`, `04`), `journeys/guest/book-a-service.md`, `journeys/guest/prototypes/book-a-service/dev-notes.md` (§ TD72).
**BFF endpoint spec:** none new — consumes the Story 1 routes.
**New migration / i18n keys / env vars / feature flags:** i18n keys above in both locales; none else.

**Files to create/modify:**
- `apps/web/features/booking/model/resource-picks.ts`, `basket-lines.ts`, `booking-payload.ts`, `booking-deep-link.ts`, `availability-alert-link.ts`, `resource-picker-copy.ts`, `booking-steps.ts`
- `apps/web/features/booking/components/public/ResourcePicker.tsx`, `ResourcePickerStep.tsx`, `BookingSummaryCard.tsx`, `BookingSubmittedDetails.tsx`, `ConfirmationStep.tsx`
- `apps/web/features/booking/components/dashboard/bookings/new-booking/NewBookingResourcePickerStep.tsx`, `NewBookingSummaryCard.tsx`
- `apps/web/features/booking/hooks/useBookingSelections.ts`, `useSeededResourcePick.ts`, `useBookingFormCore.ts`, `useBookingSubmission.ts`, `useStaffBookingSubmission.ts`
- `apps/web/features/platform/hotsite/api/schedule.ts`, `apps/web/features/booking/components/recurring/use-requirement-text.ts`
- `.spec.tsx` for every new or changed component and unit specs for the model files
- E2E helpers `apps/web/e2e/helpers/booking-form/flow.ts`, `booking-form/seeds.ts`, `booking/create-booking-at.ts`, `booking/staff-new-booking.ts`; specs `booking-chosen-resource`, `booking-auto-journey`, `booking-journey-basket`
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json`
- `journeys/guest/prototypes/book-a-service/*.html` and `dev-notes.md`, `journeys/customer/prototypes/book-a-service/*.html`, the related journey `.md` files

**Carry-over from Story 4 (shipped 2026-12-19, PR #944) — must be handled here:**
- Until this story merges, every web booking flow (hotsite, customer create and renewal, staff recurring create) still submits picks by type. For a flat service with two same-type `CUSTOMER_CHOICE` requirements the backend now saves the configuration (Story 4) but refuses the by-type pick as ambiguous (the type fallback exists only when exactly one requirement of that type exists). So after Story 5 lets a manager create such a service, it cannot be booked from the web until this story ships: merge Stories 5 and 6 back to back, and create no such service on staging in between.
- A refused or missing pick must be shown on the matching requirement's section, not as a page-level error: confirm at this story's discovery which field and label the 422 carries (Story 2 and Story 3 specs name them), since Story 4 added no pick-side error.

**Acceptance criteria — product:**
- [ ] For a service with a lighting kit and a camera, the customer sees two labelled sections (not one "Equipment" section) and must pick for each `CUSTOMER_CHOICE` one; automatic ones show "assigned automatically" under their label.
- [ ] Choosing a resource in one section disables it in the sibling same-type section.
- [ ] Heading and hint copy is correct for two same-type sections (not the single-type wording).
- [ ] The dashboard booking flow behaves the same; guest, customer and staff all submit `{ requirementId, resourceId }`.
- [ ] Old availability and deep links still open correctly for one release.

**Acceptance criteria — technical:**
- Unit (Vitest):
  - [ ] Picks keyed by requirement id: two same-type requirements keep independent picks; `removeInvalidPicks`, `isRequirementPicked`, ordering.
  - [ ] `resource-picker-copy` scope counts requirements; labelled fallback names.
  - [ ] Radio group names and React keys are unique per requirement id (no collision).
  - [ ] The new and the legacy availability query strings round-trip.
  - [ ] Axe on a two-same-type-section picker.
- E2E:
  - [ ] Guest books the photo studio service choosing a kit and a camera.
  - [ ] Staff creates the same booking from the dashboard.
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

### Story 7 — Web: detail, reschedule and recurring; docs, presets and end-to-end sweep

**Agent:** web-ts
**Complexity:** L
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/ENGINEERING_RULES_FRONTEND.md`; `docs/TESTING_STRATEGY.md` § Running Playwright locally; `docs/DEFINITION_OF_DONE.md` (stale-reference sweep); `journeys/README.md`; `docs/discovery/smart-onboarding/smart-onboarding_PRESETS.md`.
**Dependencies:** Story 2, Story 3, Story 5, Story 6
**Pattern:** Plain composition — no named pattern applies; label-aware display of server-provided requirement identity.

**Description:**
The remaining customer- and staff-facing surfaces show or replay picks by type. This story makes them label-aware, adds the end-to-end proof, and closes the documentation.

1. **Prototypes drawn (2026-12-16, awaiting review).** Customer: `journeys/customer/prototypes/minha-conta/15l-reschedule-kept-picks-two-equipment.html` (kept picks under their labels), `13i-new-recurrence-two-equipment.html` (one pill group per customer-choice requirement, with a missing-pick state) and `13j-new-recurrence-review-two-equipment.html` (one recap line per requirement), `02i-booking-detail-two-equipment.html` (the "Recursos reservados" card, one row per requirement with its origin badge). Staff: `journeys/staff/prototypes/agenda/03l-booking-detail-two-equipment.html` (resources card), `03m-reassign-two-equipment.html` (Reatribuir offers only the pool of the requirement the source resource filled), `08c-recurring-approval-two-equipment.html` and `09d-new-recurrence-two-equipment.html` (variants `#two-equipment`, `#missing-pick`, `#empty-pool`). Every row reads "<tipo> · <rótulo>" when a requirement has a label and only the type otherwise. Not redrawn, to be checked at discovery: the staff recurring result recap (`09c`), the other booking-detail states (`01`, `03f`, `03h`, `03i`, `03j`) and the customer reschedule states `15c`–`15k`, which keep their layout and only gain the label rule.
2. Booking detail (`BookingResourcesCard`, `StaffBookingExtras`, `CustomerBookingExtras`, `BookingResourceSummaryLine`): rows read "Equipment · Lighting kit". `RescheduleKeptPicks` (React key and title were `resourceType`), `ReschedulePicker`, `CustomerReschedulePage`: key and title by requirement id and label.
3. Recurring: `model/recurring-requirements.ts`, `recurring-schedule-form.ts`, `recurring-approval.ts`, `recurring-schedule-renewal.ts`, `recurring/resource-recap.ts` (the `auto-${type}`/`choice-${type}` keys collide), `NewRecurringScheduleResources.tsx`, `RecurringScheduleFields.tsx`, `RecurringScheduleApprovalDetail.tsx`, `RecurringScheduleRequestSummary.tsx`, `NewRecurringScheduleForStaffResult.tsx` use the requirement id; the body sends `{ requirementId, resourceId }`.
4. `ResourceDeactivateConfirm`: still not wired to requirements today (the backend deactivation path does not check services); out of scope unless discovery finds otherwise, noted so it is not forgotten.
5. **Docs and presets:** `docs/discovery/smart-onboarding/smart-onboarding_PRESETS.md` ("one `ROOM` requirement, optionally one `EQUIPMENT` requirement"; "at most one requirement per resource type per stage") is corrected and each preset requirement gets a label; `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` is checked for the new column and any purge ordering; the canonical docs touched by Stories 0–4 get a final consistency pass (`/docs-audit`); the stale-reference sweep (`docs/DEFINITION_OF_DONE.md`) greps every remaining "one per type" statement (`USE_CASES.md` UC-050/051/052/056/061/064/065/069/070/071, `HOTSITE_DYNAMIC_ARCHITECTURE.md`, `VALUE_OBJECTS_REFERENCE.md`, the journeys).
6. **End-to-end proof (the TD's acceptance test):** the photo studio journey — a manager configures "Lighting kit" and "Camera"; a guest and a customer book with picks; the staff detail shows both; the customer reschedules (kept picks), a recurring schedule is requested and approved, and a bulk REASSIGN moves one resource.

**Prototype references:** `journeys/customer/prototypes/minha-conta/02i-booking-detail-two-equipment.html`, `13i-new-recurrence-two-equipment.html`, `13j-new-recurrence-review-two-equipment.html`, `15l-reschedule-kept-picks-two-equipment.html`; `journeys/staff/prototypes/agenda/03l-booking-detail-two-equipment.html`, `03m-reassign-two-equipment.html` (also covers Story 2), `08c-recurring-approval-two-equipment.html`, `09d-new-recurrence-two-equipment.html`; `journeys/customer/minha-conta.md`, `journeys/staff/agenda.md` and each folder's `dev-notes.md` (§ TD72).
**BFF endpoint spec:** none new.
**New migration / i18n keys / env vars / feature flags:** i18n keys for "{type} · {label}" rows and the stale/unknown requirement error copy in both locales; none else.

**Files to create/modify:**
- `apps/web/features/booking/components/booking-detail/BookingResourcesCard.tsx`, `apps/web/features/customer/components/my-account/RescheduleKeptPicks.tsx`, `ReschedulePicker.tsx`, `CustomerReschedulePage.tsx`
- `apps/web/features/booking/model/recurring-requirements.ts`, `recurring-schedule-form.ts`, `recurring-approval.ts`, `recurring-schedule-renewal.ts`, `recurrence-shape.ts`, `recurring-service-eligibility.ts`
- `apps/web/features/booking/components/recurring/resource-recap.ts`, `NewRecurringScheduleResources.tsx`, `RecurringScheduleFields.tsx`, `use-recurring-form-feedback.ts`
- `apps/web/features/booking/components/dashboard/bookings/recurring/RecurringScheduleApprovalDetail.tsx`, `RecurringScheduleRequestSummary.tsx`
- `.spec.tsx` for each; E2E helpers `apps/web/e2e/helpers/recurring-schedule.ts`, `scheduling-exceptions.ts`, `booking/detail-seed.ts`; specs `my-account-recurring-schedule-bundle`, `schedule-resource-columns`, plus a new photo-studio spec
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json`
- `docs/discovery/smart-onboarding/smart-onboarding_PRESETS.md`, `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md`, `docs/USE_CASES.md`, `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md`, `docs/VALUE_OBJECTS_REFERENCE.md`
- `journeys/customer/prototypes/minha-conta/*.html` and `dev-notes.md`, `journeys/staff/prototypes/agenda/*.html` and `dev-notes.md`, `journeys/README.md`

**Carry-over from Story 4 (shipped 2026-12-19, PR #944) — must be handled here:**
- The sweep grep for "one per type" must also cover the web comments Story 4 left untouched: `apps/web/features/booking/model/recurring-schedule-renewal.ts:11` and `apps/web/features/booking/model/resource-requirement-quantity.ts` still describe a type-keyed model. The historical comment in migration `1748500000056` (lines 16-17, the old `duplicate-type` gate) is history and stays.
- Story 4's own product criterion "the service is bookable end to end" is proven only through the API (`service-same-type-requirements-config.controller.integration.spec.ts`); the browser proof is this story's photo-studio E2E, so it must configure the two requirements through the Story 5 form, not through an API seed.
- Backend limits that the recurring recap and the unit counts must respect: at most 8 units (sum of `requiredQuantity`) and 4 requirements per type per service or leg, so a recap never needs more than 8 lines per service or leg.
- Before the contract step below (removing the legacy `{ resourceType }` pick shape and the four-part query grammar), grep the web for any caller still sending picks by type: Story 4 left the backend's type fallback in place only for a type held by exactly one requirement.

**Acceptance criteria — product:**
- [ ] Two same-type resources on a booking appear as two labelled rows in the staff and customer booking detail.
- [ ] Reschedule keeps and shows each pick under its label; recurring request, summary and approval show one labelled line per requirement.
- [ ] The photo studio journey works end to end (configure → book as guest and customer → detail → reschedule → recurring → REASSIGN).
- [ ] No canonical doc, journey or preset still says "at most one requirement per type".

**Acceptance criteria — technical:**
- Unit (Vitest):
  - [ ] Detail, kept-picks and recurring recap render two same-type requirements with unique keys and labels (no React key warning).
  - [ ] The recurring form builds and the approval matches `{ requirementId, resourceId }` per requirement.
  - [ ] Axe on the detail card and the recurring recap.
  - [ ] Both locale files contain every new key.
- E2E:
  - [ ] The photo studio journey above as one Playwright spec using helpers under `apps/web/e2e/helpers/`.
  - [ ] Existing booking-detail, reschedule and recurring specs pass unchanged for single-requirement services.
- [ ] `/docs-audit changed` reports a clean baseline; the stale-reference grep returns no remaining "one per type" claim.
- [ ] Contract step of Story 1's compatibility window: the legacy `{ resourceType }` pick shape and the four-part availability query grammar are removed from `packages/validation`, `packages/types`, the BFF schemas and the backend resolver (`resource-selection-resolution.helpers.ts`), with their legacy tests; the saved deep-link parsers in `apps/web` read only the new form.
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

## Open decisions (resolved at each story's `/story-discovery`, not here)

1. **Label rules:** the display form is settled as "<tipo> · <rótulo>" when a label exists and the type alone otherwise (whether the type prefix shows only when a type repeats stays open); required for every requirement, or only when a type repeats; the default label for a migrated row (a neutral per-type name vs. the tenant's locale); a uniqueness scope.
2. **Caps:** the proposed 4 per type and 8 per service or leg.
3. **Legacy pick window:** how many releases the type-based pick and availability grammar are still accepted, and whether an ambiguous one is a 422.
4. **Assignment snapshot:** whether `resource_occupancy` also carries `requirement_id`, and whether `booking_line_resource_assignments.requirement_id` is a plain denormalised column or has a composite FK (edited-away requirements must not break old bookings).
5. **Unknown requirement in a pick:** reject on every path or keep ignoring an extraneous pick on POST /bookings.
6. **Fungible-pool capacity** for two same-type requirements with different pools in `availability-query.service.ts`, `booking-slot-conflict.service.ts` and `resource-scoped-availability.helpers.ts` (not fully read during this TD's investigation).
7. **Alerts:** confirm that `preferredResourceId` meaning "may fill any matching requirement" is acceptable and documented, or add `preferredRequirementId` as a follow-up.
