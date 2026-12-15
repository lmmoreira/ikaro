# Proposed persistence and transaction boundaries

[Discovery](smart-onboarding.md) · Review sketch only. Table names and ownership below are candidates. No migrations are authorized by this document.

## Separate three lifecycles

A published preset suggests answers. A shared draft captures intent. Applied booking and website records continue to belong to the existing domains. Changing a preset must never mutate either of the other two. Do not store progress in tenant settings or create shadow copies of the complete domain model.

| Candidate relation                  | Key and fields                                                                                                                                                                                                                       | Invariants and purpose                                                                                                                                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| platform.onboarding_presets         | tenant_id, id, stable_key, published_version_id nullable, archived_at, revision, created_at, updated_at                                                                                                                              | Platform-owner tenant only. Unique (tenant_id, stable_key). Stable category identity and current publication pointer.                                                                                                                   |
| platform.onboarding_preset_versions | tenant_id, id, preset_id, number, state, schema_version, definition JSONB, created_by, published_at, revision                                                                                                                        | Unique (tenant_id, preset_id, number). Composite FK to local preset. Only draft content is editable. One editable draft per preset via partial unique index.                                                                            |
| platform.onboarding_catalog_entries | tenant_id, id, preset_key, release_number, definition JSONB, checksum, available, received_at                                                                                                                                        | Optional per-tenant projection if distribution is event driven. Unique (tenant_id, preset_key). Reject out-of-order release numbers, including retirement. No FK across tenants.                                                        |
| platform.onboarding_drafts          | tenant_id, id, mode, status, revision, last_step, selected_preset_key, selected_version, schema_version, pinned_definition JSONB, answers JSONB, source_versions JSONB, created_by, updated_by, created_at, updated_at, completed_at | One current guided draft per tenant in the proposed first cut. Managers collaborate through revisions. Preserve the prior completed outcome when starting a later edit.                                                                 |
| booking.onboarding_applications     | tenant_id, id, request_id, draft_id, draft_revision, input_digest, result JSONB, applied_at, actor_id                                                                                                                                | Booking-owned replay receipt persisted with the scheduling writes. Unique (tenant_id, request_id) and (tenant_id, draft_id, draft_revision). References to another context are opaque values. Return the original created IDs on retry. |

Every row carries tenant_id UUID NOT NULL. Composite PKs and indexes start with tenant_id. Use UUIDv7 IDs, timestamptz instants, tenant-local weekdays and wall times for recurring hours. Validate status/mode and nonnegative revisions. Composite local FKs use (tenant_id, id). For a current version pointer, also ensure the version belongs to that preset via a tenant/preset/version unique key. Create preset before assigning the pointer.

## Catalog distribution decision

1. **Recommended investigation.** Look for an established published-catalog boundary that can deliver public, immutable data within the tenant isolation rules. Operator reads and writes remain scoped to the platform owner. Never accept an owner tenant ID from a manager.
2. **If needed, local projection.** Publish an immutable, non-personal release through an approved distribution path and materialize it for each destination tenant. Handle provisioning after publication, replay, lag and missing versions. Reuse idempotent consumers and scope each destination write separately. Determine how destination enumeration is authorized before choosing this option.
3. **Alternative for small catalogs.** Package reviewed snapshots as release assets. This simplifies reads but delays operator changes until deployment, so it fails the live editing goal unless used solely for initial examples.

Do not implement both paths. Quantify catalog size × number of tenants × publication frequency before committing to fan-out. Project only published values. Pin the selected preset snapshot on draft creation or first selection, never every catalog entry. Retirement hides it from new starts. An unsafe or incompatible definition requires a reviewed migration.

## Shapes and indexes

- Definition contains localized label and synonym lists, icon allowlist key, service suggestions with stable IDs and positive durations, template references and ordered block IDs. No service price property. Validate block parameters as discriminated unions. Forbid executable code, arbitrary API paths and cycles.
- Draft answers use stable local IDs for people, rooms, devices, services and legs. References are IDs rather than array positions. Distinguish a draft person from an existing staff UUID. Preserve user-entered prices using the existing money representation at the domain boundary. Reject duplicate IDs, missing references, invalid ranges and contradictory modes.
- Keep a bounded snapshot for each reviewed definition. Separate rows for service suggestions are justified only if independently queried, reused or edited across presets. Do not index every JSON property. Measure draft size and save frequency for 40 services × 15 people before considering child rows or patch history.
- Partial unique draft index on (tenant_id) for editing, deferred and applying statuses. Current dashboard lookup uses that same predicate. History uses (tenant_id, updated_at DESC, id). Published catalog browsing uses (tenant_id, available, preset_key). No cleanup job proposed until a retention window and access path are agreed.
- Store typed workflow status and version outside JSON. Store file references in tenant storage only. Never copy authentication credentials, raw uploads, signup tax details or rehearsal contact data. Limit retained draft personal data and include new records in the M27 purge inventory before launch.

## Concurrency, retries and recovery

| Situation                                                | Expected result                                                                                                                                            |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two managers begin together                              | The unique current-draft invariant selects one draft. Return that draft to the losing caller.                                                              |
| Both edit revision 8                                     | Conditional update by tenant, draft and revision. Exactly one advances to 9. Show the other manager changed sections and preserve unsent edits for review. |
| A manager leaves the company                             | Recheck active manager status on the next read/write. Another authorized manager can resume using the business identity.                                   |
| Two operators publish from one version                   | Lock the preset, verify expected revision and validate the selected draft before updating the pointer. Older requests receive conflict.                    |
| Retry after a lost response                              | Same request and digest returns original IDs. Changed digest or competing operation conflicts. Receipt retention must exceed the retry period.             |
| Scheduling succeeded but draft checkpoint failed         | Read the Booking receipt before retry. Update progress without replaying resource or service creation.                                                     |
| Another manager changes live hours in a different editor | Revalidate live state before writes. Draft revision alone is insufficient. Require a refreshed comparison.                                                 |

## Atomicity is the largest design risk

The planned UC-075 bootstrap promises atomic scheduling and working hours. Settings belong to Platform. A BFF orchestrating independent saves cannot honor that promise.

- Investigate a same-process bounded port using the same transaction manager and the existing authoritative tenant-hours validation. Confirm required dependency edges, row ordering in the lock catalog, after-commit cache invalidation, and rollback with an integration test. Do not perform network work inside the transaction.
- If the existing boundaries cannot support it, take an explicit product decision to save hours as a separate, visible prerequisite. That changes UC-075 and needs reconciliation before promotion. Do not disguise it as an atomic apply.
- Invitations and publication remain independent explicit operations. Website failure never rolls back valid booking setup. Recovery reads the business state again. Never retry by deleting potentially edited resources.

## Commands, facts and projections

| Command                 | Owner and fact                                                              | Consumer                                   |
| ----------------------- | --------------------------------------------------------------------------- | ------------------------------------------ |
| Publish catalog version | Platform preset, proposed publication fact only if distribution requires it | Tenant-visible catalog                     |
| Save answers or defer   | Platform draft, local revision update                                       | Dashboard progress and conflict comparison |
| Invite a staff member   | Existing Staff invitation and StaffInvited                                  | Existing delivery pipeline only            |
| Apply initial schedule  | Booking orchestration, planned TenantSchedulingBootstrapped after commit    | Setup receipt and readiness                |
| Save or publish site    | Existing Platform operations                                                | Preview or published site                  |
| Rehearse                | Read-only evaluation, no Booking event                                      | Ephemeral customer and manager views       |

Any new domain event must follow [the shared envelope](../../DOMAIN_EVENTS.md), including eventId, tenantId, occurredAt, correlationId, eventName, eventVersion and data. Register audit coverage, consumer deduplication and suspension handling. Prefer synchronous read models over new events for wizard navigation. Prove real topic wiring if new distribution is introduced.

## Lesson progress (open)

A lesson's finished mark is neither a draft answer nor tenant configuration. It belongs to a person (a manager or a staff member, possibly on several devices), and a person can belong to several tenants, so any server storage is keyed by tenant and user, never by tenant alone. Options to compare: none (device storage only), a per-user preference, or a small tenant-scoped table. No analytics need is established yet. Do not store progress inside the onboarding draft: it would be deleted with it and would be wrong for staff who never saw the wizard.

## Migration and retention checks

New tables can be introduced empty. Detect existing business configuration at entry, without auto-enrolling every historical tenant. Never infer that “no draft” means “new business”. Test trial provisioning, purge, reinstatement, malformed old drafts, tenant mismatch, unsupported schema versions and independent rollback of a new UI release. Define archive duration and maximum draft size before production.
