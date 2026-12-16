# Smart onboarding architecture

[Smart onboarding](smart-onboarding.md) · Design options, updated 2026-12-16 · see [Implementation design](smart-onboarding_IMPLEMENTATION.md)

## Where changes live

| Information                                                             | Proposed home                            | Change mechanism                              |
| ----------------------------------------------------------------------- | ---------------------------------------- | --------------------------------------------- |
| Available question types, meanings, dependencies and allowed conditions | Version-controlled typed registry        | Reviewed deployment                           |
| Categories, synonyms, suggestions and per-category question content     | Versioned package read through a Platform port (decision 2026-12-16) | Reviewed change and deploy                    |
| Shared interface labels                                                 | Existing i18n packages                   | Ship both locales together                    |
| Catalogue copy                                                          | Package copy files, pt-BR and en         | Build-time key parity check                   |
| Answers, resume position and progress                                   | Tenant-scoped server draft               | Save through authenticated manager operations |
| Applied schedules, resources, services and website                      | Existing owning domains                  | Authorized domain use cases                   |
| Suggested website text                                                  | Platform model-provider port, per call   | Manager accepts or edits before it is saved   |
| Hours, approval mode, buffer, contact data                              | Existing tenant settings                 | Saved when each step is finished              |
| Lesson definitions (steps, screens, anchors, copy)                      | Version-controlled content in the web app | Reviewed deployment, both locales together    |
| A user's finished lessons                                               | Open: per user, not in the tenant draft  | See the data model note                       |

**Extension example.** A developer can add an existing equipment question to a pet shop entry by editing its definition and copy files. A developer adding a new answer that changes availability must also define its meaning, validation, domain mapping, localized control and tests.

## Resolve the journey

Resolve visible blocks from the catalogue entry, current answers and backend-authorized features. Use stable IDs for questions and repeated items. A chapter can contain multiple blocks. Use the same answer model on desktop and mobile.

When “solo” becomes “team”, expose professional eligibility. When the answer reverses, exclude hidden answers from application and show consequential removals before saving. Revalidate on the server. A missing eligibility list can mean all active resources of a type in [existing booking logic](../../../apps/backend/src/contexts/booking/domain/resource-requirement-availability.ts). Never translate “nobody selected” into unrestricted eligibility by accident.

## Golden path and website text drafting

The [golden path](prototype/manager-02-quick-start.html) is a presentation of the same blocks and shared draft, not a second setup model: six steps (business, services, hours, contact, site, live) over the resolved journey, follow-up questions revealed in place by the answer that needs them. A manager who needs a deeper shape reaches the full journey from the same draft.

Website text is the one place a model is used (decision revised on 2026-12-14). Keep it behind the existing Platform model-provider port and out of every decision: it drafts copy for hero, about and how-it-works from the manager's own description. A failure, timeout or exhausted budget falls back to the preset's default copy and never blocks setup. Nothing a model returns is saved or published without the manager's review. Open spikes: whether the chat-shaped provider port and the chatbot's accounting fit a single-turn drafting call, and where the per-tenant budget lives so drafting cannot consume the public chatbot's.

## Question model and capacity derivation

The questions that shape capacity are one generic block pair (a space that serves one client at a time, equipment that serves one client at a time), not per-category fields. A category supplies only content for them: the unit kinds it suggests, the example and the “why” sentence, a stage example and a buffer example. The registry owns the question meaning and its validation; the catalogue package owns the content. A category with no suggestions (Outro) still gets the same questions.

Answers map onto existing primitives: a Sim creates Sala resources (rooms) or Equipamento resources (equipment) named “<kind> <n>”, each service lists eligible professionals, rooms and equipment, and an empty list is rejected rather than read as unrestricted. The capacity shown is derived from those answers (the smallest of eligible professionals, rooms in use and equipment in use) and is labeled illustrative; the booking engine's `resource_occupancy` exclusivity remains the authority. Hidden answers (solo, or Não) are excluded from application, like any hidden block.

## Como fazer: lesson layer

Lessons are content plus a presentation layer over the live screens, not a second UI. A lesson is an ordered list of steps; a step names a route, an anchor on that route, copy in both locales and an optional “open” link. The layer draws the highlight and helper above the live page and never sends input to it. Each target needs a stable anchor (for example a `data-tour` attribute); no screen has one today, and adding them must not change layout or tab order. Where a lesson needs data that a new business lacks, it begins with a step that creates it through the ordinary customer flow, so no onboarding-specific write path exists. Lesson progress is the only state it keeps. Open questions: whether it is per user or per tenant, whether it needs a server at all, and how a customer login in the same browser affects the manager's session.

## Persistence and access

- The catalogue is a package, so it needs no tenant isolation and no distribution. A draft stores the category key and the catalogue version it started from.
- A draft has a tenant ID, draft ID, creating manager, stable step ID, revision, status, timestamps and schema-validated answers. Hours and contact are not stored in it: they go to tenant settings when their step is finished. Keep temporary answers out of permanent tenant settings.
- Any current manager of the same tenant may resume the shared draft. Check manager access and tenant scope on every read and write. Use tenant-first indexes and composite references within the tenant. Keep personal data out of analytics.
- Save acknowledged changes server-side so the manager can switch devices, at every step change and on page close with the expected revision. Reject stale revisions and let the manager compare changes. Never report a failed save as complete.
- Keep an in-progress definition stable across releases. Revalidate current permissions and domain constraints before apply. Explain incompatible answers and reopen only affected steps.

## First setup versus reopening

[UC-075](../../USE_CASES.md) and [M24-S21/S22](../../../plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md) describe planned initial bootstrap. Before promotion reconcile their minimum-answer contract, post-creation review and already-configured rejection with the richer journey.

1. **Propose.** Derive an editable plan without live changes. Validate each category's answers explicitly. Resolve existing staff identities before creating anything.
2. **Save the business settings.** Hours and contact are saved through the existing settings update when their steps are finished, hours before any resource is created.
3. **Apply the Booking graph.** One transaction creates resources, services, requirements, legs, policy and the replay receipt. Define retry identity and conflict handling for simultaneous submissions and re-read current state before applying. Network work runs after commit.
4. **Site and publication.** Saving and publishing the site use the existing operations and stay explicit. If the site step fails after scheduling succeeded, resume that step and show what was saved.
5. **Reopen from Settings.** Read current business data and propose only selected differences. Preserve manual edits and existing bookings. Use update operations and existing future-commitment checks. Never replay initial creation against a live tenant.

The [resource form](../../../apps/web/features/booking/components/dashboard/resources/ResourceCreateForm.tsx) requires a staff reference for a staff resource. Active managers and staff are eligible before first login, so the wizard lists people who already exist and sends the manager to Equipe to invite the rest. No supported path for creating a name-only professional without invitation was found, and the wizard does not create one. A draft name alone cannot authorize access.

## Evidence before promotion

Test stale drafts, repeated apply, an unknown category key, access changes, tenant isolation, autosave conflicts and interrupted website setup. Resolve ownership and transaction boundaries before proposing migrations or endpoints.
