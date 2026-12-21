# Smart onboarding architecture

[Smart onboarding](smart-onboarding.md) · Design options, updated 2026-12-18 (Serviços re-cut), second decision batch 2026-12-16 · see [Implementation design](smart-onboarding_IMPLEMENTATION.md)

**What this answers.** Which layer owns each piece of information, how a journey is resolved, how a draft is persisted and how the first setup is applied. **When to read it.** Before arguing about ownership or a transaction boundary. Decisions D1 to D3 are the owner's; D4 onward are recommendations in the implementation design, to confirm at story discovery. Reconfiguration is out of scope (D3).

## Where changes live

| Information                                                             | Proposed home                            | Change mechanism                              |
| ----------------------------------------------------------------------- | ---------------------------------------- | --------------------------------------------- |
| Available question types, meanings, dependencies and allowed conditions | Version-controlled typed registry        | Reviewed deployment                           |
| Categories, synonyms, suggestions and per-category question content     | Versioned package read through a Platform port (decision 2026-12-16) | Reviewed change and deploy                    |
| Shared interface labels                                                 | Existing i18n packages                   | Ship both locales together                    |
| Catalogue copy                                                          | Package copy files, pt-BR and en         | Build-time key parity check                   |
| Answers, resume position and progress                                   | Tenant-scoped server draft               | Save through authenticated manager operations |
| Applied schedules, resources, services and website                      | Existing owning domains                  | Authorized domain use cases                   |
| Apply receipt and draft status (`APPLYING`, `APPLIED`)                  | Booking receipt, Platform draft          | Recovery without replay, see below            |
| Suggested website text                                                  | Platform model-provider port, per call   | Manager accepts or edits before it is saved   |
| Hours, approval mode, buffer, contact data                              | Existing tenant settings                 | Saved when each step is finished              |
| Lesson definitions (steps, screens, anchors, copy)                      | Version-controlled content in the web app | Reviewed deployment, both locales together    |
| A user's finished lessons                                               | Open: per user, not in the tenant draft  | See the data model note                       |

**Extension example.** A developer can add an existing equipment question to a pet shop entry by editing its definition and copy files. A developer adding a new answer that changes availability must also define its meaning, validation, domain mapping, localized control and tests.

## Resolve the journey

Resolve visible blocks from the catalogue entry, current answers and backend-authorized features. Use stable IDs for questions and repeated items. A chapter can contain multiple blocks. Use the same answer model on desktop and mobile.

The first question of the Serviços step has three answers: only me, a team, or only the space or equipment (resource-only, owner decision D1). When “solo” becomes “team”, expose professional eligibility. When the answer reverses, exclude hidden answers from application and show consequential removals before saving. Revalidate on the server. A missing eligibility list can mean all active resources of a type in [existing booking logic](../../../apps/backend/src/contexts/booking/domain/resource-requirement-availability.ts). Never translate “nobody selected” into unrestricted eligibility by accident. "Todos, por padrão" on the professionals is a deliberate answer stored as an unrestricted pool (`resourcePoolIds` null = any, so people invited later join automatically; recommended, confirm at story discovery); "Escolher quais" stores explicit ids and an empty explicit list is rejected.

## Golden path and website text drafting

The [golden path](prototype/manager-02-quick-start.html) is a presentation of the same blocks and shared draft, not a second setup model: six steps (business, services, hours, contact, site, live) over the resolved journey, follow-up questions revealed in place by the answer that needs them. A manager who needs a deeper shape reaches the existing editors.

Website text is the one place a model is used (decision revised on 2026-12-14). Keep it behind the existing Platform model-provider port and out of every decision: it drafts copy for hero, about and how-it-works from the manager's own description. A failure, timeout or exhausted budget falls back to the category's default copy and never blocks setup. Nothing a model returns is saved or published without the manager's review. Open spikes: whether the chat-shaped provider port and the chatbot's accounting fit a single-turn drafting call, and where the per-tenant budget lives so drafting cannot consume the public chatbot's.

## Question model and capacity derivation

The questions that shape capacity are a generic Não/Sim pair ("Alguma sala limita a agenda?", "Algum equipamento limita a agenda?"), asked only of a team, plus one business-wide question, "Seu cliente escolhe o profissional?" (CUSTOMER or AUTO); resource-only asks one limits question instead. They are not per-category fields. A category supplies content and narrowing data for them: the sala and equipment kinds it suggests, what each suggested service uses (`uses`, by kind), suggested stages, the example and the “why” sentence, a stage example and a buffer example. The category only narrows; the manager's answer decides whether something limits the agenda. Vocabulary: sala → ROOM, equipamento → EQUIPMENT; "Local" is the LOCATION type and is never used for rooms. The registry owns the question meaning and its validation; the catalogue package owns the content. A category with no suggestions (Outro) still gets the same questions.

Answers map onto existing primitives. A Não creates nothing and writes no requirement of that type. A Sim lists kinds with unit counts and creates one ROOM (sala) or EQUIPMENT resource per unit, named “<kind> <n>”; each service ticks the kinds it uses, and its requirement of that type carries the unit ids of the ticked kinds as its pool (`uses.room` kinds are alternatives; `uses.equip` kinds are required together, but a service or stage carries at most one requirement per resource type (`duplicate-type`), so the catalogue allows at most one equipment kind per service or stage, enforced by the package test). An empty tick set on a Sim is rejected. The STAFF requirement's selection mode comes from the tenant-wide answer (CUSTOMER_CHOICE or AUTO_ANY) and applies to flat services only; a staged service is always system-assigned. In resource-only mode no staff resource and no STAFF requirement is written, the limits page requires at least one sala, the per-service sala/equipment choice stays, and a service with no sala in `uses` is valid there.

**Stages (owner decision D2).** A service with stages is written through the legs operation, not flat requirements. Each stage starts as a copy of the service's who and what, and a stage carries at most one requirement per resource type. Setting legs clears the service's flat requirements and its service-level buffer. Continuity, customer choice per stage and richer pools are handed off to Serviços, then Recursos. The capacity shown is derived from those answers (the smallest of eligible professionals, rooms in use and equipment in use) and is labeled illustrative; the booking engine's `resource_occupancy` exclusivity remains the authority. Hidden answers (solo, or Não) are excluded from application, like any hidden block. **Catalogue-supplied stages (2026-12-18):** a catalogue variant (Coloração, Banho e tosa, Tratamento completo) is applied only when the manager has a sala or equipment kind a stage uses, because a stage needs at least one requirement (`ServiceLeg` rejects `requires-resource-requirement`, including a `staff:false` pause); otherwise the service stays one block. Suggested stages are flagged as a suggestion, and a manual change to the structure is never overridden. Review blocks if the last kind a stage uses is removed (`STAGE_REQUIRES_RESOURCE`); a kind used by no service is only a warning.

## Como fazer: lesson layer

Lessons are content plus a presentation layer over the live screens, not a second UI. A lesson is an ordered list of steps; a step names a route, an anchor on that route, copy in both locales and an optional “open” link. The layer draws the highlight and helper above the live page and never sends input to it. Each target needs a stable anchor (for example a `data-tour` attribute); no screen has one today, and adding them must not change layout or tab order. Where a lesson needs data that a new business lacks, it begins with a step that creates it through the ordinary customer flow, so no onboarding-specific write path exists. Lesson progress is the only state it keeps. Open questions: whether it is per user or per tenant, whether it needs a server at all, and how a customer login in the same browser affects the manager's session.

## Persistence and access

- The catalogue is a package, so it needs no tenant isolation and no distribution. A draft stores the category key and the catalogue version it started from.
- A draft has a tenant ID, draft ID, creating manager, stable step ID, revision, status, timestamps and schema-validated answers. The column list and the status transition table live in [the data model](smart-onboarding_DATA_MODEL.md). The draft stores the resolved catalogue suggestions at category choice, so a later package release never changes it. Hours and contact are not stored in it: they go to tenant settings when their step is finished. Keep temporary answers out of permanent tenant settings.
- Any current manager of the same tenant may resume the shared draft. Check manager access and tenant scope on every read and write. Use tenant-first indexes and composite references within the tenant. Keep personal data out of analytics.
- Save acknowledged changes server-side so the manager can switch devices, at every step change and on page close with the expected revision. Reject stale revisions and let the manager compare changes. Never report a failed save as complete.
- Statuses (recommended): `EDITING`, `DEFERRED`, `APPLYING`, `APPLIED`, `FINISHED`. The current-draft lookup counts the first four. An `APPLIED` draft resumes at the No ar step, and the website part is derived from the hotsite's `isPublished`. Edits are rejected while `APPLYING`.
- Keep an in-progress definition stable across releases. Revalidate current permissions and domain constraints before apply. Explain incompatible answers and reopen only affected steps.

## First setup (reconfiguration is out of scope)

[UC-075](../../USE_CASES.md) and [M24-S21/S22](../../../plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md) describe planned initial bootstrap. Before promotion reconcile their minimum-answer contract, post-creation review and already-configured rejection with the richer journey. The wizard never reopens after the draft is `FINISHED` (owner decision D3): later changes are made in the existing Serviços, Recursos, Horários or Configurações, and Hotsite screens. A future guided reconfiguration is its own discovery.

1. **Propose.** Derive an editable plan without live changes. Validate each category's answers explicitly. Resolve existing staff identities before creating anything.
2. **Save the business settings.** Hours and contact are live settings saved through the existing settings update when their steps are finished, hours before any resource is created. Last writer wins on the sections a step owns (recommended D7).
3. **Hand off and apply the Booking graph.** Recommended direction, decided in a Wave 0 spike: Platform moves the draft to `APPLYING` with a compare-and-set on `revision`, the BFF sends the plan with `draftId` and `draftRevision`, Booking applies and writes a receipt unique on `(tenant_id, draft_id, draft_revision)`, and Platform moves the draft to `APPLIED`. The alternative is a Booking use case reading the draft through a Platform port. The nearest BFF precedent is `signup.service.ts` (an orchestration with compensation); the BFF docs neither bless nor forbid a read-then-write relay. One transaction creates resources, services, requirements or legs, policy and the receipt. Network work runs after commit. Locks reuse the staff key in one sorted batched call; see the [lock design](smart-onboarding_IMPLEMENTATION.md#locks-and-concurrent-writers).
4. **Site and publication.** Saving and publishing the site use the existing operations and stay explicit. If the site step fails after scheduling succeeded, resume that step and show what was saved.
5. **Recover.** A crash leaves `APPLYING` (safe to resume, the apply is idempotent by receipt) or `APPLIED` (resume at No ar). The Booking apply is never replayed against a live tenant.

**Handoff boundary.** The wizard sets up who and what. Continuity across stages, customer choice per stage, pools beyond the toggles, individual staff hours, lunch breaks and invitations are handed to the existing screens, and the UI copy says so.

The [resource form](../../../apps/web/features/booking/components/dashboard/resources/ResourceCreateForm.tsx) requires a staff reference for a staff resource. Active managers and staff are eligible before first login, so the wizard lists people who already exist and sends the manager to Equipe to invite the rest. No supported path for creating a name-only professional without invitation was found, and the wizard does not create one. A draft name alone cannot authorize access.

## Evidence before promotion

Test stale drafts, repeated apply, a crash while `APPLYING`, resource-only and staged applies, an unknown category key, access changes, tenant isolation, autosave conflicts and interrupted website setup. The scenario list is in the [implementation design](smart-onboarding_IMPLEMENTATION.md#representative-scenarios-acceptance-test-seed-d25). Resolve ownership and transaction boundaries before proposing migrations or endpoints.
