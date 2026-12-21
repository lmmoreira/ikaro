# Proposed persistence and transaction boundaries

[Discovery](smart-onboarding.md) · **What this answers:** what is stored where, the draft's final columns and statuses, retention and concurrency. **When to read it:** before a migration or repository story. This file is the **canonical home of the draft column list**: the [Implementation design](smart-onboarding_IMPLEMENTATION.md) points here. Review sketch only, updated 2026-12-18 (Serviços re-cut, answers document), 2026-12-16 (second batch). "Recommended" marks the main agent's recommendations to confirm at story discovery. Table names and ownership below are candidates. No migrations are authorized by this document. See [Implementation design](smart-onboarding_IMPLEMENTATION.md) for the decisions behind it.

## Separate three lifecycles

A catalogue entry (a versioned package, not a table) suggests answers. A shared draft captures intent. Applied booking and website records continue to belong to the existing domains. Changing a catalogue entry (a package release) must never mutate either of the other two. Do not store progress in tenant settings or create shadow copies of the complete domain model.

| Candidate relation                  | Key and fields                                                                                                                                                                                                                       | Invariants and purpose                                                                                                                                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| platform.onboarding_category_demand | Recommended (D18): **no free-text term stored**. Counters of matched versus unmatched searches only (no `term` column). Candidate fields: id, bucket (`MATCHED` or `UNMATCHED`), day, count. Carries no `tenant_id` link and no user id | If a term is ever stored, first a review process and a retention policy, a bounded length and `UNIQUE (tenant_id, term)` as in the earlier sketch (superseded). Written by its own command, never by a read. Anonymous counters need no purge participant row |
| platform.onboarding_drafts          | **Final columns:** `tenant_id`, `id` (UUIDv7), `status`, `revision`, `last_step`, `category_key`, `catalogue_version`, `answers` JSONB, `created_by`, `updated_by`, `created_at`, `updated_at`. See [Final column list](#draft-columns-final) | One current draft per tenant. Managers collaborate through revisions. `mode` is dropped (owner decision D3: no reconfiguration). |
| booking.onboarding_applications     | tenant_id, id, request_id, draft_id, draft_revision, input_digest, result JSONB, applied_at, actor_id                                                                                                                                | Booking-owned replay receipt persisted with the scheduling writes. Unique (tenant_id, request_id) and (tenant_id, draft_id, draft_revision). References to another context are opaque values. Return the original created IDs on retry. |

Every row carries tenant_id UUID NOT NULL. Composite PKs and indexes start with tenant_id. Use UUIDv7 IDs, timestamptz instants, tenant-local weekdays and wall times for recurring hours. Validate status and nonnegative revisions. Composite local FKs use (tenant_id, id).

## Catalogue decision (2026-12-16)

The catalogue is a versioned package, read through a Platform port (the pattern of `ITemplateCatalogue` and `packages/hotsite-templates`). No catalogue table, no per-tenant projection, no distribution event and no operator write path exist. The draft stores `category_key` and `catalogue_version` so a release that changes suggestions never rewrites an in-progress draft: the draft keeps its confirmed answers and only new starts see new suggestions. Retiring a type hides it from new starts. If a database-backed catalogue is ever wanted, only the port adapter changes. The rejected alternative (an operator-owned catalogue under the platform-owner tenant with an explicit published projection) needed a distribution path, fan-out sizing and purge rules for tenant-neutral rows, and bought only operator edits without a deploy, which was not worth that cost.

## Draft columns (final)

| Column | Notes |
| ------ | ----- |
| `tenant_id` | UUID NOT NULL, first in every index |
| `id` | UUIDv7 |
| `status` | `EDITING`, `DEFERRED`, `APPLYING`, `APPLIED`, `FINISHED` (see below) |
| `revision` | Integer, starts at 1, advances on every successful write (compare-and-set) |
| `last_step` | Step id (`business`, `services`, `hours`, `contact`, `site`, `live`) to resume at |
| `category_key`, `catalogue_version` | Pin of the catalogue package the suggestions came from |
| `answers` | JSONB, schema-validated, shape below |
| `created_by`, `updated_by`, `created_at`, `updated_at` | Audit |

Dropped: `mode` (D3). `schema_version` and `completed_at` are **not kept** as columns: the answers document carries its own `schemaVersion` key (the catalogue pin is already the column `catalogue_version`) and the finished time is derived from the transition (`updated_at` of the FINISHED row) for retention. Recommended; reintroduce a column only if story discovery finds a query needing it.

### Statuses and transitions (recommended, D4, D5)

| From | To | Trigger |
| ---- | -- | ------- |
| (none) | EDITING | First start (A03) |
| EDITING | DEFERRED | "Fazer depois" (per tenant) |
| DEFERRED | EDITING | Manager resumes |
| EDITING | APPLYING | Begin apply, compare-and-set on `revision`. Edits rejected from here |
| APPLYING | APPLIED | Booking apply returns its receipt. A crash leaves APPLYING, which resumes safely (the apply is idempotent by receipt) |
| APPLYING | EDITING | Apply failed with nothing created (rolled back) |
| APPLIED | FINISHED | Site published or explicitly left unpublished |
| APPLYING or APPLIED | (no change) | "Fazer depois" is ignored once the apply has begun; the manager resumes at step 6 |
| FINISHED | (never reopened) | A03 returns the FINISHED draft or 409; it never creates a second draft for a tenant that finished (D3) |

The website part is derived from the hotsite's `isPublished`, not from an extra status. An APPLIED draft resumes at step 6 even though the tenant already has services.

### Answers document (D18, D15)

Holds: business name, category, `who` (`solo`, `team` or `space`, D1); `roomAsk` and `equipAsk` (null unanswered, `NO`, `YES`; nothing is preselected); tenant-wide `pickStaff` (null, `CUSTOMER` or `AUTO`); per kind the key, label, unit count and whether the manager added it; team references and per-service eligible staff (`ALL`, recommended as an unrestricted pool, or ids); services (name, minutes, price, loyalty points) with `uses` {room[],equip[]} by kind key (the manager's ticks) and a `structureChangedByHand` marker; per-service stages (name, minutes, transition, a `staff` flag, `uses` by kind, `origin` `SUGGESTED` or `MANUAL`, D2); in resource-only a `roomChoice` and `equipChoice` per service; the **resolved catalogue suggestions** (names, minutes, `uses`, `stages`, copy) with `catalogue_version`, so a release never changes a draft in progress; the website description and template key, and the answers' `schemaVersion`. Hours and contact are **not** in the draft (live settings, D15).

## What the draft holds and what it does not

| Answer | Stored in | Reason |
| ------ | --------- | ------ |
| Category, name, services, team references, rooms and equipment units, stages, website description, template key, progress | The draft | Not live business data until the apply |
| Hours, approval mode, buffer | `tenants.settings`, written when the step is finished | One source of truth. A resume reads the live settings |
| Phone, WhatsApp, address, social links | `tenants.settings.businessInfo`, written when the step is finished | Same. Contact data is therefore **not** in the draft and adds nothing to the purge inventory |
| Site content and logo | The existing hotsite save | Existing owner |

A step written to settings can be edited from Configurações later without touching the draft. The draft's `last_step` only says where to resume.

## Shapes and indexes

- A catalogue definition (in the package) contains localized label and synonym lists, an icon key, sala and equipment kinds with stable English keys, service suggestions with stable IDs, positive durations, `uses` by kind key and optional suggested `stages`, a confidence mark and sources, per-category question content, a recommended template key and default site copy. No service price property. Forbid executable code and arbitrary API paths. A package test asserts: every `uses` kind (service and stage) exists in the category's kinds; a service or stage has at most 4 equipment kinds (each becomes a labelled requirement, TD72 Story 4) and kind names are unique inside a category; every stage has staff, a sala or equipment, and a `staff:false` stage has a sala or equipment; a staged service has at least 2 stages and its minutes equal the stages plus gaps; both locales have the same keys; no price property; every entry except Outro has a confidence mark and sources. The discovery JSON holds pt-BR display strings as kind identity; the package needs English kind keys with labels in the copy files.
- Draft answers use stable local IDs for people, kinds, units, services and stages. References are IDs rather than array positions. Distinguish a draft person from an existing staff UUID. Preserve user-entered prices using the existing money representation at the domain boundary. Reject duplicate IDs, missing references, invalid ranges and contradictory modes (Não with kinds set, Sim with no unit, a service ticking a kind with no unit, `pickStaff` set while `who` is space, a stage with no requirement).
- Do not index every JSON property. Measure draft size and save frequency for 40 services × 15 people before considering child rows or patch history.
- Partial unique draft index on (tenant_id) for the EDITING, DEFERRED, APPLYING and APPLIED statuses (D4). Current dashboard lookup uses that same predicate. History uses (tenant_id, updated_at DESC, id). Cleanup follows the retention proposal below and is the system job of the next bullet.
- Store typed workflow status and version outside JSON. Store file references in tenant storage only. Never copy authentication credentials, raw uploads, signup tax details. Limit retained draft personal data. Add the draft table to the M27 PLATFORM participant list and to the purge data map before launch. Proposed retention (D20, owner to confirm): answers deleted 30 days after the draft is finished and 90 days after it was last touched while abandoned. Receipts live as long as the tenant and are purged with it (tiny, they give idempotency and audit). Demand counters carry no tenant link. AI usage counters per tenant per day are pruned after 35 days. All go into the M27 purge participant lists. That cleanup is a cross-tenant system job, so it needs a standalone index on `updated_at` in addition to the tenant-first ones, and the demand table needs one on `term` if an operator aggregates it.

## Concurrency, retries and recovery

| Situation                                                | Expected result                                                                                                                                            |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two managers begin together                              | The unique current-draft invariant selects one draft. Return that draft to the losing caller.                                                              |
| Both edit revision 8                                     | Conditional update by tenant, draft and revision. Exactly one advances to 9. Show the other manager changed sections and preserve unsent edits for review. |
| A manager leaves the company                             | Recheck active manager status on the next read/write. Another authorized manager can resume using the business identity.                                   |
| Retry after a lost response                              | Same request and digest returns original IDs. Changed digest or competing operation conflicts. Receipt retention must exceed the retry period.             |
| Scheduling succeeded but draft checkpoint failed         | Read the Booking receipt before retry. Update progress without replaying resource or service creation.                                                     |
| Another manager changes live hours in a different editor | The draft revision protects the draft only. See the settings row above: last writer wins on the step's own sections, and the apply validates against current tenant hours. |
| Autosave on page close while another manager saved      | The close-time save carries the expected revision, gets a 409 and is dropped. The next open shows the newer draft and the unsent edits are not silently applied. |
| A save arrives while the draft is APPLYING or later      | Rejected with 409. The client reads the receipt and resumes at the step the draft state implies (D5).                                                      |
| Apply is in flight and the process dies                  | The draft stays APPLYING. Resume re-reads the receipt, never replays the Booking apply, and moves the draft to APPLIED (D4, D5).                         |
| Manual create (service or resource) races the apply      | The apply re-checks "no active service and no non-LOCATION resource" inside its transaction under the apply lock. Dashboard creators take no shared guard, so the worst case is an extra service or resource, not corruption. Recommended: document, add a simultaneous-manual-create integration test, do not serialize every creator (D6). |
| Two managers save hours or contact at once                | Last writer wins on the section a step owns (`UpdateTenantSettingsUseCase` locks, deep-merges and saves with no expected revision). Accepted because a first-run tenant has no resources yet and the apply validates resource hours against tenant hours. A conditional update would be a backend change, not recommended for the MVP (D7). |
| Draft storage fails during autosave                      | Show that the draft was not saved, keep the answers on screen, retry on the next step and never claim a save that did not happen.                          |

## Atomicity (decided 2026-12-16)

The planned UC-075 bootstrap promised atomic scheduling and working hours. Settings belong to Platform, so atomic hours would need a same-process bounded port into Platform's settings use case, a lock-catalogue ordering for both and an integration test. **Decision:** hours and contact are saved step by step through the existing settings update, and only the Booking graph is atomic. UC-075's rollback wording is narrowed accordingly at promotion.

- The Booking apply is one `txManager.run` that creates resources, services, requirements, legs, policy and the receipt. The staff key `tenantstaff:<tenantId>:<staffId>` ([adapter](../../../apps/backend/src/contexts/booking/infrastructure/repositories/typeorm-tenant-lock.adapter.ts)) is reused, taken in one batched call with ids sorted. The lock catalogue lists L1 keys as never combined in one transaction today, so it needs a new rule; order stays A2 then A3. Only an onboarding-apply advisory key (`onboardingapply:<tenantId>`, new namespace, never shipped) is new. In a space-only business there are no STAFF resources and no staff lock. Network work such as page revalidation runs after commit.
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
