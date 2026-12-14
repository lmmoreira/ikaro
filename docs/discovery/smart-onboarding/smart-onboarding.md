# Smart onboarding — Discovery

**Status** · Active discovery · 2026-12-14 · Pre-canonical · [Discovery priorities](../proprity.md)

**Review first** · [Open the interactive prototype](prototype/index.html) · [Delivery estimate](smart-onboarding_PROMOTION_SKETCH.md) · [Engineering gaps](smart-onboarding_GAP_ANALYSIS.md)

Start with BeloAuto. Choose the individual path, supply prices and check the first available time. Then try Casa Íris to inspect specialist assignments and the spa itinerary. Switch to the operator catalog to test composition independently. These examples are local, fictional and intentionally isolated from production.

## Outcome

A manager can turn the way they describe their business into a working appointment link, see what customers will see and verify that a suitable time can actually be booked. Measure the first real booking separately from setup completion.

## Historical questions & decisions

- 2026-12-14 — Should the hotsite have a separate onboarding flow? Include it in setup and reuse guided customization later in the dashboard.
- 2026-12-14 — Which industries? Support appointment businesses across industries. Keep classes, enrollments and mixed session setup with M24.
- 2026-12-14 — Does personalization require AI? Use conditional questions, curated suggestions and templates. No model calls.
- 2026-12-14 — How do managers enter? Open automatically on the first manager login for a new business. Allow skipping, resuming from the dashboard and reopening guided setup from Settings. Reopening starts from current business data.
- 2026-12-14 — How deep should setup go? Aim for an operational business with few follow-up edits. Ask about exceptions progressively and hand off unusual cases to specialized editors. Keep optional enhancements skippable.
- 2026-12-14 — Which experience? Combine short questions, live previews and a resumable checklist in one responsive journey. Give mobile and desktop equal priority.
- 2026-12-14 — Who controls presets? Option B. Ikaro's operator can publish combinations of supported capabilities without a deployment. Managers customize their own businesses. Developers own new interactions and business behavior.
- 2026-12-14 — Who can resume? Any active manager of the same business. Protect acknowledged changes with revision checks and show conflicts.
- 2026-12-14 — Should presets suggest prices? No. Prices start blank and the manager supplies them. Reopening existing services preserves their actual values.
- 2026-12-14 — Can a professional be scheduled without an invitation? Prefer separation where supported. Existing active records including managers may be scheduled before first sign-in. A new appointment-only identity without an invitation requires a separate domain decision.
- 2026-12-14 — How do we teach booking? Offer a customer rehearsal followed by a simulated manager view. Keep real bookings, messages and occupancy untouched.

- 2026-12-14 — Where do people enter the flow? At “Quem atende?”, select existing members or explicitly invite a new member. The invite is a real access decision in the product and simulated only in discovery. Allow assigning services while first login is pending.

## Working documents

| Question                                                | Discovery                                                  |
| ------------------------------------------------------- | ---------------------------------------------------------- |
| What can an operator change without deploying?          | [Presets and catalog](smart-onboarding_PRESETS.md)         |
| Does the journey fit a solo owner and a complex spa?    | [Business scenarios](smart-onboarding_SCENARIOS.md)        |
| Where do definitions, answers and applied changes live? | [Architecture proposals](smart-onboarding_ARCHITECTURE.md) |
| What does the manager see and do?                       | [Experience and rehearsal](smart-onboarding_UX.md)         |
| Which operations belong to each actor?                  | [17 candidate use cases](smart-onboarding_USECASES.md)     |
| What can be reused and what blocks delivery?            | [Gap analysis](smart-onboarding_GAP_ANALYSIS.md)           |
| Which data is durable and how do retries work?          | [Data model](smart-onboarding_DATA_MODEL.md)               |
| Which reads and commands are required?                  | [Contract sketch](smart-onboarding_API.md)                 |
| How do screens map to components and states?            | [Prototype notes](prototype/dev-notes.md)                  |
| What could ship first?                                  | [Promotion sketch](smart-onboarding_PROMOTION_SKETCH.md)   |

These are working hypotheses around the decisions above. No new endpoint, schema, screen or milestone is approved by this discovery.

## Reconcile prior work first

Start with the [original presets and bootstrap](../multivertical-booking/multivertical-booking_ONBOARDING_PRESETS.md), [UC-075 and UC-129](../../USE_CASES.md) and [M24](../../../plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md) S21, S22 and S05. A/B/C/G cover appointment scenarios. Preserve D/E/F for later. At promotion decide which appointment responsibilities move out of M24 and how the optional trial checklist fits. Avoid two owners for the same wizard or bootstrap.

## Proposed experience

1. Reuse the business name from signup and ask for the category. Offer “Outro” with editable defaults. Category suggests language and services. It never determines what the business can do.
2. Ask what limits simultaneous appointments. Skip irrelevant questions. Only ask about customer choice of professional when it matters.
3. Confirm services, prices, durations, who can perform them and any required spaces or equipment. Mark examples clearly. Review hours, exceptions and booking rules in everyday language.
4. Show an editable summary before applying. Respect UC-075's atomic setup and existing configuration. A return or retry should preserve work without duplicating resources.
5. Populate the [template gallery](../../../apps/web/features/platform/components/hotsite/HotsiteTemplateGallery.tsx) previews with real tenant content. Pick a style, logo, colors and images. Preserve manual edits, distinguish samples and keep publication explicit.
6. Offer a test booking as a customer followed by a simulated manager review, without reserving capacity or sending notifications. Show the first blocking issue and a direct route to fix it. Offer publication and sharing when eligible.

## First workshop

| Business         | Ask the owner                              | Verify against current booking behavior                |
| ---------------- | ------------------------------------------ | ------------------------------------------------------ |
| Solo hairdresser | Can you serve anyone else during coloring? | Distinguish exclusive time from multi-stage work       |
| Salon            | Does every stylist perform every service?  | Eligible professionals and shared equipment            |
| Car wash         | Can every bay handle every vehicle?        | Interchangeable capacity versus specialized bays       |
| Dental clinic    | Which rooms can each procedure use?        | Simultaneous professional and room availability        |
| Spa              | Do treatments share a device?              | A free room alone may be insufficient                  |
| Room rental      | Does the customer choose a room?           | Space-only scheduling without an invented professional |

For each scenario map answers to existing primitives, infer only safe defaults and record unsupported combinations. Start with solo and shared-resource extremes before adding categories.

## Open questions and evidence

- Website publication is optional. How should cross-device resume handle competing edits, existing services and incomplete drafts from another manager?
- Which steps depend on the plan, trial state or manager permissions? What happens when access changes mid-flow?
- Can the current preview and availability paths support a safe simulation? Define exactly what the simulation proves.
- Observe owners working unaided. Record time to first valid slot, preview and shared link, skipped steps, corrections and requests for help. A fully occupied week alone should never imply broken setup.

Possible delivery slices are setup and validation, adaptive questions, then website and activation. Test the whole journey before choosing milestone boundaries.

## Non-Goals / Out of scope

No runtime AI, arbitrary executable workflow editor, class booking, real booking created by rehearsal, automatic website publication or bulk replacement of a live business. Do not change the signup identity process, add staff access silently, or require finishing every optional setting before opening the dashboard.

## Promotion readiness

The discovery is ready for product and engineering review. It is not approved for promotion. Validate the two extremes with owners, prove the atomic setup boundary and published-catalog read path, confirm the professional lifecycle, test multi-stage occupancy, agree on draft retention and review the M24 ownership split. See the delivery sketch for the estimate and exclusions. No canonical files or existing journey screens have moved.
