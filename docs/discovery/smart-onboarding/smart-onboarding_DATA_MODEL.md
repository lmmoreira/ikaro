# Proposed persistence and transaction boundaries

[Discovery](smart-onboarding.md) · Review sketch only, updated 2026-12-16. Table names and ownership below are candidates. No migrations are authorized by this document. See [Implementation design](smart-onboarding_IMPLEMENTATION.md) for the decisions behind it.

## Separate three lifecycles

A catalogue entry (a versioned package, not a table) suggests answers. A shared draft captures intent. Applied booking and website records continue to belong to the existing domains. Changing a preset must never mutate either of the other two. Do not store progress in tenant settings or create shadow copies of the complete domain model.

| Candidate relation                  | Key and fields                                                                                                                                                                                                                       | Invariants and purpose                                                                                                                                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| platform.onboarding_category_demand | tenant_id, id, term (normalized, bounded length), count, first_seen_at, last_seen_at                                                                                                                                                    | Candidate, open whether to store it or only count it. Unique (tenant_id, term). No user id. Written by its own command, never by a read. Free text can hold anything, so the length is bounded and the term is never joined to a person.                |
| platform.onboarding_drafts          | tenant_id, id, mode (initial or reconfigure), status (EDITING, DEFERRED, APPLIED, FINISHED), revision, category_key, catalogue_version, schema_version, last_step, answers JSONB, created_by, updated_by, created_at, updated_at, completed_at | One current guided draft per tenant in the proposed first cut. Managers collaborate through revisions. Preserve the prior completed outcome when starting a later edit.                                                                 |
| booking.onboarding_applications     | tenant_id, id, request_id, draft_id, draft_revision, input_digest, result JSONB, applied_at, actor_id                                                                                                                                | Booking-owned replay receipt persisted with the scheduling writes. Unique (tenant_id, request_id) and (tenant_id, draft_id, draft_revision). References to another context are opaque values. Return the original created IDs on retry. |

Every row carries tenant_id UUID NOT NULL. Composite PKs and indexes start with tenant_id. Use UUIDv7 IDs, timestamptz instants, tenant-local weekdays and wall times for recurring hours. Validate status/mode and nonnegative revisions. Composite local FKs use (tenant_id, id).

## Catalogue decision (2026-12-16)

The catalogue is a versioned package, read through a Platform port (the pattern of `ITemplateCatalogue` and `packages/hotsite-templates`). No catalogue table, no per-tenant projection, no distribution event and no operator write path exist. The draft stores `category_key` and `catalogue_version` so a release that changes suggestions never rewrites an in-progress draft: the draft keeps its confirmed answers and only new starts see new suggestions. Retiring a type hides it from new starts. If a database-backed catalogue is ever wanted, only the port adapter changes. The rejected alternative (an operator-owned catalogue under the platform-owner tenant with an explicit published projection) needed a distribution path, fan-out sizing and purge rules for tenant-neutral rows, and bought only operator edits without a deploy, which was not worth that cost.

## What the draft holds and what it does not

| Answer | Stored in | Reason |
| ------ | --------- | ------ |
| Category, name, services, team references, rooms and equipment units, stages, website description, template key, progress | The draft | Not live business data until the apply |
| Hours, approval mode, buffer | `tenants.settings`, written when the step is finished | One source of truth. A resume reads the live settings |
| Phone, WhatsApp, address, social links | `tenants.settings.businessInfo`, written when the step is finished | Same. Contact data is therefore **not** in the draft and adds nothing to the purge inventory |
| Site content and logo | The existing hotsite save | Existing owner |

A step written to settings can be edited from Configurações later without touching the draft. The draft's `last_step` only says where to resume.

## Shapes and indexes

- A catalogue definition (in the package) contains localized label and synonym lists, an icon key, service suggestions with stable IDs and positive durations, per-category question content, a recommended template key and default site copy. No service price property. Forbid executable code and arbitrary API paths.
- Draft answers use stable local IDs for people, rooms, devices, services and legs. References are IDs rather than array positions. Distinguish a draft person from an existing staff UUID. Preserve user-entered prices using the existing money representation at the domain boundary. Reject duplicate IDs, missing references, invalid ranges and contradictory modes.
- Keep a bounded snapshot for each reviewed definition. Separate rows for service suggestions are justified only if independently queried, reused or edited across presets. Do not index every JSON property. Measure draft size and save frequency for 40 services × 15 people before considering child rows or patch history.
- Partial unique draft index on (tenant_id) for editing, deferred and applying statuses. Current dashboard lookup uses that same predicate. History uses (tenant_id, updated_at DESC, id). Published catalog browsing uses (tenant_id, available, preset_key). No cleanup job proposed until a retention window and access path are agreed.
- Store typed workflow status and version outside JSON. Store file references in tenant storage only. Never copy authentication credentials, raw uploads, signup tax details or rehearsal contact data. Limit retained draft personal data. Add the draft table to the M27 PLATFORM participant list and to the purge data map before launch. Proposed retention: answers deleted 30 days after the draft is finished and 90 days after it was last touched while abandoned (owner to confirm). That cleanup is a cross-tenant system job, so it needs a standalone index on `updated_at` in addition to the tenant-first ones, and the demand table needs one on `term` if an operator aggregates it.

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
| Autosave on page close while another manager saved      | The close-time save carries the expected revision, gets a 409 and is dropped. The next open shows the newer draft and the unsent edits are not silently applied. |
| Draft storage fails during autosave                      | Show that the draft was not saved, keep the answers on screen, retry on the next step and never claim a save that did not happen.                          |

## Atomicity (decided 2026-12-16)

The planned UC-075 bootstrap promised atomic scheduling and working hours. Settings belong to Platform, so atomic hours would need a same-process bounded port into Platform's settings use case, a lock-catalogue ordering for both and an integration test. **Decision:** hours and contact are saved step by step through the existing settings update, and only the Booking graph is atomic. UC-075's rollback wording is narrowed accordingly at promotion.

- The Booking apply is one `txManager.run` that creates resources, services, requirements, legs, policy and the receipt. A STAFF resource takes the tenant-staff lock, and several staff need one batched lock in a deterministic order plus a new lock-catalogue entry. Network work such as page revalidation runs after commit.
- Hours are saved before the apply because a resource's working hours are validated against the tenant's.
- Invitations and publication remain independent explicit operations. Website failure never rolls back valid booking setup. Recovery reads the business state again. Never retry by deleting potentially edited resources.

## Commands, facts and projections

| Command                 | Owner and fact                                                              | Consumer                                   |
| ----------------------- | --------------------------------------------------------------------------- | ------------------------------------------ |
| Save answers or defer   | Platform draft, local revision update                                       | Dashboard progress and conflict comparison |
| Invite a staff member   | Not done by onboarding. The manager uses Equipe (existing StaffInvited)     | Existing delivery pipeline only            |
| Apply initial schedule  | Booking use case with a replay receipt. No event for the MVP (decision 2026-12-16) | Setup receipt and readiness                |
| Save or publish site    | Existing Platform operations                                                | Preview or published site                  |

Any new domain event must follow [the shared envelope](../../DOMAIN_EVENTS.md), including eventId, tenantId, occurredAt, correlationId, eventName, eventVersion and data. Register audit coverage, consumer deduplication and suspension handling. Prefer synchronous read models over new events for wizard navigation. Prove real topic wiring if new distribution is introduced.

## Lesson progress (open)

Recommended first release: device storage, no server. A lesson's finished mark is neither a draft answer nor tenant configuration. It belongs to a person (a manager or a staff member, possibly on several devices), and a person can belong to several tenants, so any server storage is keyed by tenant and user, never by tenant alone. Options to compare: none (device storage only), a per-user preference, or a small tenant-scoped table. No analytics need is established yet. Do not store progress inside the onboarding draft: it would be deleted with it and would be wrong for staff who never saw the wizard.

## Migration and retention checks

New tables can be introduced empty. Detect existing business configuration at entry, without auto-enrolling every historical tenant. Never infer that “no draft” means “new business”. Test trial provisioning, purge, reinstatement, malformed old drafts, tenant mismatch, unsupported schema versions and independent rollback of a new UI release. Define archive duration and maximum draft size before production.
