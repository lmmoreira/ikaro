# Guided setup contracts for review

[Discovery](smart-onboarding.md) · **What this answers:** the operations the wizard calls, their authority and failure behavior. **When to read it:** before a BFF or backend story. All routes under onboarding below are proposals unless marked planned. Updated 2026-12-18 (Serviços re-cut: kind-level eligibility, tenant-wide customer choice, Não/Sim questions, catalogue stages); 2026-12-16 (second batch): the catalogue is a package (no operator routes), rehearsal is dropped (no A09), reconfiguration is out of scope (A10 dropped, owner decision D3), hours and contact use the existing settings update, and the draft gains an APPLYING state, a receipt lookup and a rename operation. "Recommended" marks the main agent's recommendations to confirm at story discovery. Paths omit transport prefixes. Resolve exact DTOs and policies before canonical promotion.

## Transport and authority

Manager operations use the authenticated dashboard session. Resolve tenant, actor, role, locale and features on the server. No client tenant override. Use existing BFF session handling and actor forwarding, typed DTOs, per-route access declarations and existing web transport helpers. Never duplicate entitlement logic in the BFF. A different tenant's draft is inaccessible even when the same human belongs to both.

There are no operator operations: the catalogue ships in a package. No public setup endpoint. Every new backend route declares its feature requirement and suspension policy (the `tenant-access-route-metadata` detector). A step whose feature the plan lacks (settings and site need `HOTSITE`, the Booking apply needs `BOOKING`) is shown as locked, never as a failure at the end. Never grant a new route around suspended-tenant enforcement.

## Screen reads and commands

| ID  | Proposed method and route                     | Input and successful result                                                                                                                                                          |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A01 | GET /onboarding                               | 200 eligibility under the [first-run rule](smart-onboarding_IMPLEMENTATION.md#first-run-entry) (landing only, no service, no non-location resource, unpublished site, no deferred or finished draft, **or** an APPLIED/APPLYING draft exists; plus a rollout marker so older empty tenants get a "Configuração guiada" card instead, D17), current draft summary, resume step, locked steps and safe return route. A BFF composition of existing reads |
| A02 | GET /onboarding/catalog                       | Locale. 200 the whole catalogue (15 types plus Outro, 64 suggested services), translated names and synonyms; per category the sala and equipment kinds (stable English keys), the suggested services (stable id, minutes, `uses` {room[],equip[]} by kind key, optional `stages` {name, minutes, gapAfter, staff, uses}, confidence, sources), the why/example sentences, the recommended template key and default copy, with the package version. Search runs in the browser. No hidden drafts. |
| A03 | POST /onboarding/drafts                       | No body (the former `mode` initial or reconfigure and selected area are **superseded**, D3). 201 new shared draft or 200 existing current draft (idempotent, EDITING, DEFERRED, APPLYING or APPLIED). Dismissing the wizard sets the draft to DEFERRED (per tenant). |
| A04 | GET /onboarding/drafts/:id                    | 200 authorized answers, stable item IDs, pinned version, revision, server validation, editor display label and permitted next steps                                                  |
| A05 | PATCH /onboarding/drafts/:id                  | Expected revision, block ID, typed block value, intent save or defer. See [Autosave behavior](#autosave-and-conflicts-a05). 200 revised draft summary, invalidated sections, next visible block. A stale revision is 409. Rejected with 409 while the draft is APPLYING or later. Persist incomplete values only as drafts. Hours and contact are **not** blocks of the draft (live settings). |
| A06 | POST /onboarding/drafts/:id/review            | Draft revision. 200 the review plan: normalized plan (including resource-only services with ROOM/EQUIPMENT requirements and no STAFF requirement, and staged services with their legs), source versions, unresolved references, proposed creates, warnings (a sala or equipment kind used by no service: `UNUSED_KIND`, never a blocker) and blockers (including enabled sample testimonials, D9, and a stage with no staff, sala or equipment: `STAGE_REQUIRES_RESOURCE`) and a **plan digest bound to the draft revision** (D5). No writes. |
| A07 | POST /onboarding/bootstrap                    | Planned UC-075 initial apply of the **Booking graph only**. Draft ID, expected revision, request ID and plan digest. See [Apply handoff](#apply-handoff-and-receipt-lookup-recommended-d5). 201 created IDs, review and receipt. Replay returns the original IDs. Already configured is a conflict. |
| A07b | GET /onboarding/drafts/:id/receipt (proposal) | Lookup of the apply receipt after a lost connection. 200 `{ status: APPLYING \| APPLIED, draftRevision, result }` with the original created IDs, or 404 when nothing was applied. Read-only. |
| A08 | GET /onboarding/drafts/:id/readiness          | 200 the readiness result with one of the [seven outcome states](#readiness-a08-recommended-d11), the first available slot from the real availability engine, the website state and next actions. |
| ~~A10~~ | ~~POST /onboarding/drafts/:id/changes~~   | **Dropped, out of scope (owner decision D3).** History: expected revision, source versions, accepted change IDs and request ID for a reconfiguration. A future Guided Reconfiguration discovery would reintroduce it. |
| A11 | POST /onboarding/drafts/:id/finish            | Revision and optional deferred sections. 200 final checklist and remaining tasks. Completion never implies site publication.                                                         |
| A12 | POST /onboarding/drafts/:id/website-text      | Revision, description (required, written first), optional chosen template key and optional field to regenerate. 200 text per field with source auto. 200 unavailable with the category's default copy on provider failure. No write. Always started by a manager click, including “Escrever de novo para este modelo”. |
| A13 | POST /onboarding/category-demand              | Matched-or-unmatched flag only (recommended, D18): counts searches, stores **no free-text term** until a review process and a retention policy exist. 204. Its own command because a read never writes. Rate limited per tenant. No user id is stored |

**Existing operations used by the wizard (identifiers H01 to H05):** H01 save the site (`PATCH /tenants/hotsite`), H02 publish (`POST /tenants/hotsite/publish`), H03 update tenant settings (`PATCH /tenants/settings`), H04 stage a logo (`POST /tenants/hotsite/images/signed-url`), **H05 rename the business (`PATCH /tenants`**, BFF [tenant.controller.ts](../../../apps/bff/src/features/platform/tenant.controller.ts) `rename`, backend `RenameTenantUseCase`, recommended D8). The slug is read from the tenant, shown read-only and never recomputed in the browser.

Prefer composing existing reads over adding redundant endpoints. A01/A08 may be two projections of the same query. Never expose the prototype state selector in production.

## Example answer and review

A05 request for an existing draft. Amount semantics must follow the existing service contract and tenant currency. A missing amount is acceptable while editing.

```json
{
  "expectedRevision": 8,
  "intent": "save",
  "blockId": "services",
  "value": {
    "kind": "appointmentServices",
    "items": [
      { "localId": "svc-1", "name": "Lavagem simples", "durationMinutes": 30, "priceAmount": null }
    ]
  }
}
```

A06 response excerpt after that save. Keep issues attached to stable item IDs across reordering.

```json
{
  "revision": 9,
  "canApply": false,
  "issues": [
    { "blockId": "services", "itemId": "svc-1", "field": "priceAmount", "reason": "PRICE_REQUIRED" }
  ],
  "operations": [{ "action": "reuse", "kind": "LOCATION" }]
}
```

Other block variants (decided shapes to validate in both BFF and backend): `{kind:"team", pickStaff:"CUSTOMER"|"AUTO"|null, eligible:"ALL"|[staffId]}`; `{kind:"rooms", ask:"NO"|"YES"|null, kinds:[{key,label,units,addedByManager}]}` and the same for `equipment` (null = unanswered, nothing is preselected; Não clears the kinds; Sim needs at least one kind with at least one unit); a services item carrying `uses:{room:[kindKey],equip:[kindKey]}` (the manager's ticks), `structureChangedByHand` and `stages:[{name,minutes,gapAfter,staff,uses,origin:"SUGGESTED"|"MANUAL"}]`; in resource-only also `roomChoice` and `equipChoice` per service (customer chooses or system assigns); the website description and the template key. Rejected: Não with kinds set, a service ticking a kind with no unit, `pickStaff` set while `who` is space, a stage with no staff, sala or equipment, a service or stage with more than 4 requirements of one type, more than 8 units in total, or two requirements of one type with the same label (TD72 Story 4 limits). Hours, confirmation policy and contact are not draft blocks: they go to the settings update. Use allowlisted keys, typed discriminators, limits from existing schemas and validation in both boundaries. Recheck all referenced entities in the current tenant.

## Autosave and conflicts (A05)

Recommended (D12), to confirm at story discovery.

| Moment | Behavior |
| ------ | -------- |
| After the last edit | Debounced save about one second later at the expected revision |
| Step change | Immediate save |
| Indicator | *Salvando…* · *Rascunho salvo* · *Não salvamos. Tentar de novo* |
| Page close | A `keepalive` save, **best effort, not a guarantee**. A conflicting close-time save gets 409 and is dropped, never applied silently |
| 409 stale revision | The client refetches the latest draft, shows what changed and **keeps the unsent edits** on screen for comparison. It never drops them and never retries over the newer revision |
| Lost | Only when the browser dies and the network fails together |

## Apply handoff and receipt lookup (recommended, D5)

The applied plan must equal the reviewed revision. Recommended direction, to confirm in a Wave 0 spike:

| Step | Operation | Result |
| ---- | --------- | ------ |
| 1 | Platform moves the draft EDITING to **APPLYING** with a compare-and-set on `revision` (the begin-apply transition). Edits are rejected with 409 while APPLYING | The reviewed revision is frozen |
| 2 | The BFF sends the plan, `draftId`, `draftRevision` and the plan digest (A06) to the Booking apply (A07). The receipt is unique on `(tenant_id, draft_id, draft_revision)` | Resources, services, requirements and legs are created in one transaction, with the receipt |
| 3 | Platform moves the draft APPLYING to **APPLIED** | Progress recorded |

A crash after step 1 or 2 leaves APPLYING. It resumes safely because the Booking apply is idempotent by receipt. After a lost connection the client reads the receipt through **A07b** before repeating. Alternative to evaluate in the spike: a Booking use case that reads the draft through a Platform port. The BFF read-then-write relay has no exact precedent; the nearest is [signup.service.ts](../../../apps/bff/src/features/platform/signup.service.ts), and [BFF architecture](../../BFF_ARCHITECTURE.md) neither blesses nor forbids it.

Hours and contact are written live through H03 and are not part of this handoff (D7): last writer wins on the sections a step owns, because a first-run tenant has no resources and the apply validates resource hours against tenant hours.

## Readiness (A08, recommended, D11)

Uses the real availability engine ([schedule availability](../../../apps/backend/src/contexts/booking/infrastructure/controllers/schedule-availability.controller.ts)) after the apply and returns the first available slot. Before the apply any time shown is labelled "estimativa".

| State | Meaning | Next action |
| ----- | ------- | ----------- |
| `AVAILABLE` | Configuration valid and available | Show first slot |
| `FULLY_BOOKED` | Valid but no free slot | Offer another date |
| `INVALID_CONFIGURATION` | Setup invalid | Name the problem and link its screen |
| `AVAILABILITY_UNAVAILABLE` | Availability read failed (503) | Retry, never report ready |
| `PUBLICATION_FAILED` | Scheduling applied, website not published | Retry only the website |
| `VERIFICATION_FAILED` | Website published, verification failed | Explain and retry verification |
| `SAVED_UNPUBLISHED` | Saved without publishing | How to publish later |

## Entitlement and role matrix (recommended, D19)

| Operation | Role | Feature | Notes |
| --------- | ---- | ------- | ----- |
| A01–A06, A08, A11, A13 (BFF composition and draft) | Manager | None of its own | Locked steps come from the feature of the step they lead to |
| A07 Booking apply, A07b receipt | Manager only (`@Roles('MANAGER')`) | `BOOKING` | Like `POST /resources` |
| H03 settings | Manager | `HOTSITE` | Step shown locked on a plan without it |
| H01, H02, H04 site | Manager | `HOTSITE` | Same |
| A12 website text | Manager | `HOTSITE` | Same |
| `GET /staff` roster | Manager | `HOTSITE` (the staff controller carries `@RequiresFeature('HOTSITE')`, [staff.controller.ts](../../../apps/backend/src/contexts/staff/infrastructure/controllers/staff.controller.ts)) | On a plan without it the call returns 403 and the team step explains it |
| H05 rename | Manager | Verify at story discovery | |

New web routes need entries in `apps/web/shared/lib/billing/feature-registry.ts` (its spec `feature-registry.spec.ts` fails on an unmapped `page.tsx`), and a nav item needs `apps/web/shells/dashboard/model/dashboard-nav.ts`.

## Website text drafting (A12)

Supports CAND-19 and the website step of CAND-18.

- **Input.** Category key, business name, service names, selected sections and the manager's description. Bound the description length. No customer data, contacts, prices or other drafts are sent. Never log the description.
- **Output.** A text per supported field, each tagged auto. The response is a suggestion: A12 never writes the website. The manager's accepted text is saved through A05 and H01.
- **Provider.** Reuse the Platform model-provider port and its registry ([port](../../../apps/backend/src/contexts/platform/application/ports/llm-provider.port.ts)). The port is chat-shaped and its accounting is the public chatbot's, so a spike must confirm a single-turn drafting call, a tenant budget separate from the chatbot's, and a per-attempt timeout below the BFF's. Follow the retry and provider-selection rules in the backend engineering rules.
- **Failure is non-blocking.** Timeout, provider error or exhausted budget returns 200 with an unavailable marker and the category's default copy, or 503 when even that cannot be loaded. The setup flow never stops on drafting. Repeated calls are rate limited per tenant.
- **Not an authority.** The model never decides defaults, availability, prices or policies. It cannot invent facts: prompts forbid it and the manager reviews every field before publication.
- **Access.** Same manager session, tenant and suspension rules as the other onboarding reads. Each call is a fresh suggestion and is not cached, so a retry after a lost response may return different text.

## Applying a reviewed plan

1. Load a current tenant-scoped draft. Validate revision, permissions, pinned schema and current business state. Never trust a client-provided graph or an earlier review as authorization.
2. Resolve the selected catalogue key into the Booking plan. There is no preset type in the apply (the word survives here only as the old UC-075 type): the 16 catalogue keys (15 types plus Outro) only supply suggestions, and the plan carries explicit services, resources and requirements. The kind-level answers become the plan like this: Não on salas or equipment writes no resource and no requirement of that type; Sim writes one SALA (ROOM) or EQUIPMENT resource per unit ("<kind> <n>"), and each service gets one requirement of that type whose pool (`resourcePoolIds`) is the unit ids of the kinds ticked for it (the union of alternatives); the STAFF requirement's selection mode is CUSTOMER_CHOICE or AUTO_ANY from the tenant-wide answer, its pool is null ("Todos", recommended) or the chosen people; a staged service is written through legs (AUTO), and every stage needs at least one requirement; resource-only writes no STAFF resource or requirement and keeps the per-service sala/equipment choice. Replace the planned fixed A/B/C/G union once (see the table of what UC-075 and M24-S21/S05/S22 become).
3. Carry a stable request ID and a canonical input digest. The same request must return the original outcome after a lost response. Reusing it with different input conflicts. If already configured, enter comparison rather than calling bootstrap again.
4. For initial scheduling see [transaction boundary](smart-onboarding_DATA_MODEL.md#atomicity-decided-2026-12-16) and [Apply handoff](#apply-handoff-and-receipt-lookup-recommended-d5). Editing an operating business is out of scope (D3): after the draft is FINISHED the manager uses the existing screens.
5. After commit refresh actual availability (A08) and return remaining tasks. If the manager disconnects, recover using the receipt lookup (A07b) and read current status before offering another apply.

## Como fazer

No operation is proposed. Lessons are content in the web app and the actions a lesson asks the person to take use the ordinary booking and agenda operations. Whether a user's finished lessons need a server read and write, or can stay on the device, is open (see the data model note). The capacity box is computed in the page from the answers and from existing availability reads, and needs no operation of its own.

## Existing operations to reuse

The identifiers H01 to H05 used by the use cases are defined above (H05 is the rename, `PATCH /tenants`). H03 covers hours, approval, buffer and contact.

| Surface                                             | Existing implementation                                                                                                            | Boundary                                                                                  |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Tenant settings (hours, approval, buffer, contact)  | PATCH /tenants/settings, manager only, per section and per key | Needs the `HOTSITE` feature. The timezone is read-only. Cache invalidation after commit. Save hours before creating resources with working hours. |
| People                                              | [InviteStaffUseCase](../../../apps/backend/src/contexts/staff/application/use-cases/invite-staff.use-case.ts)                      | Not called by onboarding. Equipe owns it. Explicit confirmation and email.                               |
| Service details, requirements, legs, policy, intake | [Service controller](../../../apps/backend/src/contexts/booking/infrastructure/controllers/service.controller.ts)                  | Reuse domain validation. Independent HTTP creates cannot guarantee atomic initialization. |
| Staff/room/equipment allocation                     | [Resource controller](../../../apps/backend/src/contexts/booking/infrastructure/controllers/resource.controller.ts)                | Verify reference, hours, eligibility, role and future commitments.                        |
| Template list and application                       | GET /tenants/hotsite/templates and POST /tenants/hotsite/templates/:templateId/apply                                               | Return draft content and sample warnings.                                                 |
| Persist and publish                                 | PATCH /tenants/hotsite then explicit POST /tenants/hotsite/publish                                                                 | Recheck replacement and publication conditions separately.                                |
| Availability                                        | [Schedule availability](../../../apps/backend/src/contexts/booking/infrastructure/controllers/schedule-availability.controller.ts) | Apply real service context. Mark every unverified time illustrative.                      |

## Error and recovery contract

All non-success responses use RFC 9457 per [API standards](../../API_CONTRACTS.md). Confirm final codes with the error catalog. Map codes to both locales without leaking another tenant's identifiers.

| Response                                                      | Recovery                                                                                              |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 400 malformed or unknown block                                | Refresh supported definitions. Keep a safe local copy of unsent changes.                              |
| 401 expired session                                           | Return through sign-in and verify the same tenant before resuming.                                    |
| 403 revoked manager, feature or suspension                    | Refetch access. Do not continue a stale privileged action.                                            |
| 404 missing or invisible object                               | Leave the stale view without revealing object ownership. Follow owner-route concealment policy.       |
| 409 stale revision, duplicate configuration, resource changed | Fetch latest, compare changes and request explicit reconciliation. Never overwrite by retry. Keep unsent edits. |
| 409 draft is APPLYING or later (edit rejected)                 | Read the receipt (A07b) and resume at the step the draft state implies.                               |
| 403 on `GET /staff` (plan without `HOTSITE`)                   | Explain that the team list is part of another plan feature. The step stays usable without the roster. |
| 200 AI unavailable (A12)                                      | Keep the category default copy. Never blocks.                                                         |
| 422 invalid application                                       | Show all actionable field errors, link to the first invalid section and preserve other valid answers. |
| 503 transient lock or service failure                         | Show retry. After ambiguous write outcomes reconcile request ID or the receipt (A07b) before repeating. |
| Apply failed, nothing created (rolled back)                   | Draft returns to EDITING at the same revision (recommended). Answers kept, retry.                    |
| Apply succeeded, website save or publish failed               | Draft is APPLIED. Retry only the website (readiness state `PUBLICATION_FAILED`).                      |

Contract tests cover two simultaneous managers, stale browser tabs, revoked access, wrong tenant references, an unknown catalogue key, repeated submits and disconnect after commit.

## Staff invitation handoff for CAND-05

**Revised 2026-12-16 (second revision, owner): the wizard can invite, in a simple way.** The Serviços step has a mini form (name and surname, e-mail). It calls the existing `POST /staff/invite` through the BFF with role `STAFF` (the backend takes `email`, `firstName`, `lastName` and `role`; the manager is the only caller; the staff routes need `HOTSITE`). The call is **live and immediate**, not part of the draft: it creates the staff record and the invitation e-mail goes out through the existing `StaffInvited` handler. That is why the person can be put in each service's eligible list straight away (the apply needs a real `staffId`). The roster is read from `GET /staff`; an invited person who has not logged in is `PENDING` in the list mapper and Booking checks `isActive` independently, so they can already receive appointments. Errors the form must show: invalid e-mail, already in the list, and an address that already belongs to a logged-in person (`StaffAlreadyExistsError`; an unlinked address is re-invited, which is the same call). Saving the draft never invites; only the explicit button does. Permissions, resend and removal stay in Equipe.

