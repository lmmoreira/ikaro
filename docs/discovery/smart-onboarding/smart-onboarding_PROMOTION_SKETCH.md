# Delivery options and sizing

[Discovery](smart-onboarding.md) · Planning hypothesis, revised 2026-12-16 · No assigned milestone numbers (M28–M30 are reserved)

## Revised 2026-12-16

Superseded by the decisions in the [discovery](smart-onboarding.md) and the [implementation design](smart-onboarding_IMPLEMENTATION.md): the catalogue is a package (group A loses operator authoring and distribution), the rehearsal is dropped (group C loses its rehearsal stories), hours and contact are saved per step, the wizard invites only through one simple name-and-e-mail form (changed later the same day), and CAND-21/22 (contact, demand) are added. The same day, the owner added three decisions: resource-only businesses are supported, multi-stage services are asked with one plain question and each stage has its own professional, sala and equipment, pre-filled once from the service, and the wizard never reconfigures a live business (group E and CAND-14 leave this milestone). An external review then re-cut the work into waves; the implementation design carries the current cut of about 42 to 52 stories plus about 8 for Como fazer (it replaces the earlier 22–26 and will be fixed after the Wave 0 spikes). The [promotion readiness table](smart-onboarding_GAP_ANALYSIS.md) lists each blocker with its status and the section that holds it. On 2026-12-18 the Serviços step was re-cut (kind-level eligibility, tenant-wide customer choice, Não/Sim questions, catalogue-supplied stages) and catalogue-content and question stories were added to the implementation design cut. Do not take any number below as the live estimate. **Everything below this line is the earlier plan**, kept for comparison and not updated: its operator-catalogue wave, rehearsal group, "What could change the estimate" rows and pilot text predate the decisions above.

<details>
<summary>Earlier plan (superseded, kept for comparison; its story counts, operator catalogue, rehearsal and reconfiguration groups no longer apply)</summary>

## Recommendation (earlier)

Deliver an appointment pilot end to end before expanding complexity. A solo operator should be able to get from the first manager login to a bookable service, optionally personalize a site and rehearse the customer flow. Ship a small editable catalog with that path to prove that operator changes work without deployment. Then extend the same blocks to teams, complex assignments and live changes. Keep M26 launch requirements independent.

The pilot is intentionally narrower than the final scope. A business requiring unsupported constraints must see that limitation before activation and retain access to the existing editors. The pilot must never silently simplify a real spa into a single-resource appointment.

## How the range was built

Count separately testable delivery stories including their unit, integration, UI, accessibility, locale, audit and E2E obligations. Low end assumes existing adapters and components can be composed. High end allows separate stories for back-end and front-end portions, migration or retry work. Numbers are scope estimates, not durations, deadlines or commitments.

| Delivery group                             | Candidates       | Work packages with story ranges                                                                                                                                    | Total |
| ------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| A · Catalog and shared setup               | 01–03, 08, 15–17 | Tenant-safe catalog storage and publication 2–3, operator authoring and validation 2–3, shared draft and conflict recovery 2–3, first-login routing and resume 1–2 | 7–11  |
| B · First working appointment              | 02–04, 07, 09–10, 18 | Typed block resolution and defaults 1–2, service and price editing 1–2, hours and policy 1–2, atomic apply and replay 2–3, readiness and pilot path 1–2, golden-path steps and inline follow-ups 1–2 | 7–13  |
| C · Website and rehearsal                  | 10–13, 19        | Template previews and preservation 2–3, publication and sharing 1–2, service/slot rehearsal 2–3, manager outcome and completion 1–2, website text drafting with fallback 2–4 | 8–14  |
| D · Teams and mixed constraints            | 04–07, 09–10, 12 | Staff linking and invitation boundary 2–3, facility units and bulk eligibility 2–3, staged treatments 2–4, recompute and rehearsal parity across combinations 2–3  | 8–13  |
| E · Existing businesses and operator depth | 08, 14–17        | Settings entry and current-data import 1–2, diff and impact 2–3, safe per-area apply and recovery 2–4, advanced preset preview and retirement 2–3                  | 7–12  |

**Pilot A+B+C = 22–38 stories. Full A through E = 37–63 stories.** The golden path (CAND-18) is counted in B as the default presentation over the same blocks, and website text drafting (CAND-19) in C. Both were added after the first estimate (19–32 and 34–57). A includes a basic versioned release and archive guard. E adds lifecycle management and comparison across complex presets. B includes appointment bootstrap currently planned in M24. Do not count it a second time. Split or combine delivery groups only after the experiments below. No calendar estimate until comparable story throughput is available.

## Dependency order

```mermaid
flowchart LR
  X[Boundary experiments] --> A[Catalog and shared setup]
  A --> B[First working appointment]
  B --> C[Website and rehearsal]
  B --> D[Teams and mixed constraints]
  C --> E[Reconfiguration]
  D --> E
```

- **A exit.** Operator publishes an edited suggestion. Two managers can see the same draft and cannot overwrite each other. A new preset cannot change an old draft. Wrong-tenant reads fail.
- **B exit.** The manager supplies all prices. A one-person business has one effective constraint, no accidental overlap and a validated booking path. Retry after a failed response produces one set of records.
- **C exit.** An optional website can be reviewed, skipped or explicitly published. Rehearsal demonstrates manual and automatic outcomes without side effects. Stop for owner feedback before widening the rollout.
- **D exit.** Run spa, salon, clinic and shared-bay cases against real availability. Explicitly reject unrepresentable requirements. Validate concurrent staff deactivation and equipment contention.
- **E exit.** Existing edits survive a new preset version. Show affected reservations before changes. Prove recovery after one area succeeds and the next fails. No bootstrap against a configured business.

## Not yet in the range

Two additions after the estimate are **not counted**: the Serviços sub-pages (salas, equipment, limits) and the tenant-wide staff choice, with per-category `uses` content in the catalogue and the Como fazer lesson layer (stable anchors, the lesson player, the first lesson, a per-user progress store if one is needed). They are hypotheses to size at promotion. The capacity questions fit inside group B and D work; Como fazer reads as its own group that depends on the anchors and on the spike for same-browser sessions and practice bookings in the gap analysis. Do not use the numbers above as the cost of either.

## What could change the estimate

| Finding                                                                                           | Decision before promotion                                                                      |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| No sanctioned way to publish tenant-neutral catalog entries                                       | Establish distribution ownership and size the infrastructure separately before committing to A |
| Atomic hours plus Booking writes cannot use existing boundaries                                   | Choose a supported port or renegotiate UC-075 before B                                         |
| An uninvited professional must actually be bookable without an existing active staff row          | Separate Staff lifecycle discovery. Excluded from this range until explicitly agreed           |
| Gap occupancy, same-professional continuity or concurrent units require new scheduling primitives | Size an independent Booking extension before promising affected D scenarios                    |
| Full rehearsal must validate submission-only rules                                                | Estimate a side-effect-free decision API separately. The estimate covers read-only projection  |
| Existing website editor lacks safe draft or conflict handling for the intended changes            | Scope version guards and recovery before C                                                     |
| The chat-shaped model-provider port or the chatbot's accounting cannot serve single-turn drafting | Size a drafting port and separate tenant budget before C, or ship C with default copy only    |

## Pilot and release checks

1. Walk through [prototype](prototype/index.html) on phone and desktop with a new manager. Observe unprompted completion, unnecessary questions, price mistakes, preview comprehension and exit/resume.
2. Test empty hours, simultaneous edits, denied access, missing templates, unavailable slots, changes after review and disconnect between commit and receipt.
3. Record entry, deferral, each step reached, valid plan, apply, publication and the start of the first Como fazer lesson as distinct observations. Record the first real booking from the real booking stream only. Do not log names, draft answers, contacts or entered prices.
4. Stage rollout by supported business shape. Keep the dashboard available if guided setup is disabled. Preserve draft reads and existing applied data on rollback. Verify M27 retention and purge coverage before storing customer drafts.
5. Compare completion and support interventions against assisted manual setup. No measured conversion or time saving is claimed yet.

## Promotion checklist

Review the [gap experiments](smart-onboarding_GAP_ANALYSIS.md), reconcile UC-075 and UC-129 once, confirm the ownership and migration strategy, then run the repository promotion process. Move only approved prototype material into canonical journeys under that process. Existing M24 references stay untouched during discovery.

</details>
