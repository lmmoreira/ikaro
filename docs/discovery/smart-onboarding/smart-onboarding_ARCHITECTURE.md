# Smart onboarding architecture

[Smart onboarding](smart-onboarding.md) · Design options to validate · 2026-12-14

## Where changes live

| Information                                                             | Proposed home                            | Change mechanism                              |
| ----------------------------------------------------------------------- | ---------------------------------------- | --------------------------------------------- |
| Available question types, meanings, dependencies and allowed conditions | Version-controlled typed registry        | Reviewed deployment                           |
| Categories, suggestions, ordering and composition of existing blocks    | Versioned operator catalog in PostgreSQL | Operator preview and publish                  |
| Shared interface labels                                                 | Existing i18n packages                   | Ship both locales together                    |
| Editable catalog content                                                | Localized catalog values                 | Validate pt-BR and English before publishing  |
| Answers, resume position and progress                                   | Tenant-scoped server draft               | Save through authenticated manager operations |
| Applied schedules, resources, services and website                      | Existing owning domains                  | Authorized domain use cases                   |
| Suggested website text                                                  | Platform model-provider port, per call   | Manager accepts or edits before it is saved   |

**Extension example.** An operator can add an existing equipment question to a pet shop journey. A developer adding a new answer that changes availability must define its meaning, validation, domain mapping, localized control and tests. Reordering a supported block should require no deployment when its prerequisites remain satisfied.

## Resolve the journey

Resolve visible blocks from the published preset, current answers and backend-authorized features. Use stable IDs for questions and repeated items. A chapter can contain multiple blocks. Use the same answer model on desktop and mobile.

When “solo” becomes “team”, expose professional eligibility. When the answer reverses, exclude hidden answers from application and show consequential removals before saving. Revalidate on the server. A missing eligibility list can mean all active resources of a type in [existing booking logic](../../../apps/backend/src/contexts/booking/domain/resource-requirement-availability.ts). Never translate “nobody selected” into unrestricted eligibility by accident.

## Golden path and website text drafting

The [golden path](prototype/manager-02-quick-start.html) is a presentation of the same blocks and shared draft, not a second setup model: five steps over the resolved journey, follow-up questions revealed in place by the answer that needs them. A manager who needs a deeper shape reaches the full journey from the same draft.

Website text is the one place a model is used (decision revised on 2026-12-14). Keep it behind the existing Platform model-provider port and out of every decision: it drafts copy for hero, about and how-it-works from the manager's own description. A failure, timeout or exhausted budget falls back to the preset's default copy and never blocks setup. Nothing a model returns is saved or published without the manager's review. Open spikes: whether the chat-shaped provider port and the chatbot's accounting fit a single-turn drafting call, and where the per-tenant budget lives so drafting cannot consume the public chatbot's.

## Persistence and access

- Investigate an operator-owned catalog under the platform owner's tenant with an explicit published projection for consuming tenants. Resolve how distribution works within tenant isolation before selecting storage. No unscoped tenant reads or manager access to operator drafts.
- Model a draft with tenant ID, draft ID, creating manager, definition version, stable step ID, revision, status, timestamps and schema-validated answers. Compare versioned JSONB sections with normalized repeated items. Keep temporary answers outside permanent tenant settings.
- Any current manager of the same tenant may resume the shared draft. Check manager access and tenant scope on every read and write. Use tenant-first indexes and composite references within the tenant. Keep personal data out of analytics.
- Save acknowledged changes server-side so the manager can switch devices. Reject stale revisions and let the manager compare changes. Never report a failed save as complete. Decide retention for abandoned drafts.
- Keep an in-progress definition stable across releases. Revalidate current permissions and domain constraints before apply. Explain incompatible answers and reopen only affected steps. A catalog rollback must leave applied tenant data intact.

## First setup versus reopening

[UC-075](../../USE_CASES.md) and [M24-S21/S22](../../../plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md) describe planned initial bootstrap. Before promotion reconcile their minimum-answer contract, post-creation review and already-configured rejection with the richer journey.

1. **Propose.** Derive an editable plan without live changes. Validate each preset's answers explicitly. Resolve existing location and staff identities before creating anything.
2. **Apply scheduling.** Preserve atomicity for the Booking graph. Define retry identity and conflict handling for simultaneous submissions. Re-read current state before applying. Publish committed events through existing mechanisms.
3. **Coordinate other domains.** Determine ownership of hours, professional registration and website edits. Keep remote calls outside database transactions. If the site step fails after scheduling succeeds, resume the failed step and show what was saved. Publication remains explicit.
4. **Reopen from Settings.** Read current business data and propose only selected differences. Preserve manual edits and existing bookings. Use update operations and existing future-commitment checks. Never replay initial creation against a live tenant.

The [resource form](../../../apps/web/features/booking/components/dashboard/resources/ResourceCreateForm.tsx) requires a staff reference for a staff resource. Active managers and staff are eligible before first login. No supported path for creating a name-only professional without invitation was found. A draft name alone cannot authorize access.

## Rehearsal boundary

First investigate an authenticated preview using the existing [availability read](../../../apps/backend/src/contexts/booking/application/use-cases/get-availability.use-case.ts) after setup, with a transient example confirmation and manager view. No booking command, reservation, approval mutation, event or notification. An illustrative state must never promise a successful future write. Compare the preview with real booking behavior in isolated tests.

## Evidence before promotion

Test stale drafts, repeated apply, invalid catalog references, access changes, tenant isolation and interrupted website setup. Verify a trial rehearsal leaves bookings, occupancy, messages, loyalty and production business metrics unchanged. Resolve ownership and transaction boundaries before proposing migrations or endpoints.
