# Guided setup contracts for review

[Discovery](smart-onboarding.md) · All routes under onboarding below are proposals unless marked planned. Updated 2026-12-16: the catalogue is a package (no operator routes), rehearsal is dropped (no A09), hours and contact use the existing settings update. Paths omit transport prefixes. Resolve exact DTOs and policies before canonical promotion.

## Transport and authority

Manager operations use the authenticated dashboard session. Resolve tenant, actor, role, locale and features on the server. No client tenant override. Use existing BFF session handling and actor forwarding, typed DTOs, per-route access declarations and existing web transport helpers. Never duplicate entitlement logic in the BFF. A different tenant's draft is inaccessible even when the same human belongs to both.

There are no operator operations: the catalogue ships in a package. No public setup endpoint. Every new backend route declares its feature requirement and suspension policy (the `tenant-access-route-metadata` detector). A step whose feature the plan lacks (settings and site need `HOTSITE`, the Booking apply needs `BOOKING`) is shown as locked, never as a failure at the end. Never grant a new route around suspended-tenant enforcement.

## Screen reads and commands

| ID  | Proposed method and route                     | Input and successful result                                                                                                                                                          |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A01 | GET /onboarding                               | 200 eligibility under the [first-run rule](smart-onboarding_IMPLEMENTATION.md#first-run-entry) (landing only, no service, no non-location resource, unpublished site, no deferred or finished draft), current draft summary, resume step, locked steps and safe return route. A BFF composition of existing reads |
| A02 | GET /onboarding/catalog                       | Locale. 200 the whole catalogue (13 types plus Outro), translated names, synonyms, suggestions, per-category question content, recommended template key and default copy, with the package version. Search runs in the browser. No hidden drafts. |
| A03 | POST /onboarding/drafts                       | mode initial or reconfigure, optional selected area. 201 new shared draft or 200 existing active draft (idempotent). Snapshot existing configuration for edits. Dismissing the wizard sets the draft to DEFERRED. |
| A04 | GET /onboarding/drafts/:id                    | 200 authorized answers, stable item IDs, pinned version, revision, server validation, editor display label and permitted next steps                                                  |
| A05 | PATCH /onboarding/drafts/:id                  | Expected revision, block ID, typed block value, intent save or defer. Called on every step change and, with `keepalive`, when the page closes. 200 revised draft summary, invalidated sections, next visible block. A stale revision is 409 and a close-time save that conflicts is dropped. Persist incomplete values only as drafts. Hours and contact are **not** blocks of the draft. |
| A06 | POST /onboarding/drafts/:id/review            | Draft revision. 200 normalized plan, source versions, unresolved references, proposed creates and updates, warnings and blockers. No writes.                                         |
| A07 | POST /onboarding/bootstrap                    | Planned UC-075 initial apply of the **Booking graph only**. Draft ID, expected revision and request ID. The BFF reads the draft and sends the plan, the backend re-validates everything. 201 created IDs, review and receipt. Replay returns the original IDs. Already configured is a conflict. |
| A08 | GET /onboarding/drafts/:id/readiness          | 200 independent checks for scheduling, availability, website state and next actions. A fully booked week is distinct from invalid setup.                                             |
| A10 | POST /onboarding/drafts/:id/changes           | Expected revision, source versions, accepted change IDs and request ID. 200 applied areas, conflicts, pending work and refreshed state. Reuses update rules.                         |
| A11 | POST /onboarding/drafts/:id/finish            | Revision and optional deferred sections. 200 final checklist and remaining tasks. Completion never implies site publication.                                                         |
| A12 | POST /onboarding/drafts/:id/website-text      | Revision, description (required, written first), optional chosen template key and optional field to regenerate. 200 text per field with source auto. 200 unavailable with the category's default copy on provider failure. No write. Always started by a manager click, including “Escrever de novo para este modelo”. |
| A13 | POST /onboarding/category-demand              | Normalized search term with no match. 204. Its own command because a read never writes. Rate limited per tenant. No user id is stored |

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

Other block variants include team references, typed space/equipment units, ordered stages with resource requirements, the website description and the template key. Hours, confirmation policy and contact are not draft blocks: they go to the settings update. Use allowlisted keys, typed discriminators, limits from existing schemas and validation in both boundaries. Recheck all referenced entities in the current tenant.

## Website text drafting (A12)

Supports CAND-19 and the website step of CAND-18.

- **Input.** Category key, business name, service names, selected sections and the manager's description. Bound the description length. No customer data, contacts, prices or other drafts are sent. Never log the description.
- **Output.** A text per supported field, each tagged auto. The response is a suggestion: A12 never writes the website. The manager's accepted text is saved through A05 and H01.
- **Provider.** Reuse the Platform model-provider port and its registry ([port](../../../apps/backend/src/contexts/platform/application/ports/llm-provider.port.ts)). The port is chat-shaped and its accounting is the public chatbot's, so a spike must confirm a single-turn drafting call, a tenant budget separate from the chatbot's, and a per-attempt timeout below the BFF's. Follow the retry and provider-selection rules in the backend engineering rules.
- **Failure is non-blocking.** Timeout, provider error or exhausted budget returns 200 with an unavailable marker and the preset default copy, or 503 when even that cannot be loaded. The setup flow never stops on drafting. Repeated calls are rate limited per tenant.
- **Not an authority.** The model never decides defaults, availability, prices or policies. It cannot invent facts: prompts forbid it and the manager reviews every field before publication.
- **Access.** Same manager session, tenant and suspension rules as the other onboarding reads. Each call is a fresh suggestion and is not cached, so a retry after a lost response may return different text.

## Applying a reviewed plan

1. Load a current tenant-scoped draft. Validate revision, permissions, pinned schema and current business state. Never trust a client-provided graph or an earlier review as authorization.
2. Resolve the selected catalogue key into the Booking plan. There is no preset type in the apply: the 13 catalogue keys only supply suggestions, and the plan carries explicit services, resources and requirements. Replace the planned fixed A/B/C/G union once (see the table of what UC-075 and M24-S21/S05/S22 become).
3. Carry a stable request ID and a canonical input digest. The same request must return the original outcome after a lost response. Reusing it with different input conflicts. If already configured, enter comparison rather than calling bootstrap again.
4. For initial scheduling see [transaction boundary](smart-onboarding_DATA_MODEL.md). For edits reuse existing commands and show partial completion per area. Require a new review for conflicting live versions. Do not silently resubmit unrelated updates.
5. After commit refresh actual availability and return remaining tasks. If the manager disconnects, recover using the receipt and read current status before offering another apply.

## Como fazer

No operation is proposed. Lessons are content in the web app and the actions a lesson asks the person to take use the ordinary booking and agenda operations. Whether a user's finished lessons need a server read and write, or can stay on the device, is open (see the data model note). The capacity box is computed in the page from the answers and from existing availability reads, and needs no operation of its own.

## Existing operations to reuse

The identifiers H01 to H04 used by the use cases are: H01 save the site (PATCH /tenants/hotsite) with the template list and apply, H02 explicit publication, H03 update tenant settings (PATCH /tenants/settings: hours, approval, buffer, contact), H04 stage a logo upload (POST /tenants/hotsite/images/signed-url).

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
| 409 stale revision, duplicate configuration, resource changed | Fetch latest, compare changes and request explicit reconciliation. Never overwrite by retry.          |
| 422 invalid application                                       | Show all actionable field errors, link to the first invalid section and preserve other valid answers. |
| 503 transient lock or service failure                         | Show retry. After ambiguous write outcomes reconcile request ID before repeating.                     |

Contract tests cover two simultaneous managers, stale browser tabs, revoked access, wrong tenant references, an unknown catalogue key, repeated submits and disconnect after commit.

## Staff invitation handoff for CAND-05

**Revised 2026-12-16: the wizard never invites.** It reads the existing [StaffController](../../../apps/bff/src/features/staff/staff.controller.ts) list (GET /staff) and shows people who already exist, including those whose invitation is still pending (a null Google ID is PENDING in the list mapper, and Booking checks `isActive` independently, so they can already receive appointments). A person who is missing is invited in Equipe, and the Serviços step and the published screen say so: the invitation is an e-mail, and the person needs it to log in. The race on a create-only invitation (an unlinked address can be re-invited) is therefore not an onboarding concern, and saving the shared draft never causes an invite as a side effect.

