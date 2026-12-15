# Smart onboarding — Discovery

**Status** · Active discovery · 2026-12-14 · Pre-canonical · [Discovery priorities](../proprity.md)

**Review first** · [Golden path prototype](prototype/manager-02-quick-start.html) · [Full-journey prototype](prototype/index.html) · [Delivery estimate](smart-onboarding_PROMOTION_SKETCH.md) · [Engineering gaps](smart-onboarding_GAP_ANALYSIS.md)

Start with BeloAuto. Choose the individual path, supply prices and check the first available time. Then try Casa Íris to inspect specialist assignments and the spa itinerary. Switch to the operator catalog to test composition independently. These examples are local, fictional and intentionally isolated from production.

## Outcome

A manager can turn the way they describe their business into a working appointment link, see what customers will see and verify that a suitable time can actually be booked. Measure the first real booking separately from setup completion.

## Historical questions & decisions

- 2026-12-14 — Should the hotsite have a separate onboarding flow? Include it in setup and reuse guided customization later in the dashboard.
- 2026-12-14 — Which industries? Support appointment businesses across industries. Keep classes, enrollments and mixed session setup with M24.
- 2026-12-14 — Does personalization require AI? Use conditional questions, curated suggestions and templates. No model calls. **Revised 2026-12-14:** website text drafting may use a model, as an accelerator only. See [Website text drafting](#website-text-drafting-revised-decision). Questions, presets and setup never depend on a model.
- 2026-12-14 — How do managers enter? Open automatically on the first manager login for a new business. Allow skipping, resuming from the dashboard and reopening guided setup from Settings. Reopening starts from current business data.
- 2026-12-14 — How deep should setup go? Aim for an operational business with few follow-up edits. Ask about exceptions progressively and hand off unusual cases to specialized editors. Keep optional enhancements skippable.
- 2026-12-14 — Which experience? Combine short questions, live previews and a resumable checklist in one responsive journey. Give mobile and desktop equal priority.
- 2026-12-14 — Who controls presets? Option B. Ikaro's operator can publish combinations of supported capabilities without a deployment. Managers customize their own businesses. Developers own new interactions and business behavior.
- 2026-12-14 — Who can resume? Any active manager of the same business. Protect acknowledged changes with revision checks and show conflicts.
- 2026-12-14 — Should presets suggest prices? No. Prices start blank and the manager supplies them. Reopening existing services preserves their actual values.
- 2026-12-14 — Can a professional be scheduled without an invitation? Prefer separation where supported. Existing active records including managers may be scheduled before first sign-in. A new appointment-only identity without an invitation requires a separate domain decision.
- 2026-12-14 — How do we teach booking? Offer a customer rehearsal followed by a simulated manager view. Keep real bookings, messages and occupancy untouched.

- 2026-12-14 — Where do people enter the flow? At “Quem atende?”, select existing members or explicitly invite a new member. The invite is a real access decision in the product and simulated only in discovery. Allow assigning services while first login is pending.

- 2026-12-14 — Is the full chapter journey the default? No. A short golden path is the default: category, services with prices, hours, website, link live. Team, rooms, equipment and stages are asked inside the services step, only when the manager's answer needs them. Editor personalization and rehearsal become next steps after the link works. The full journey stays as the deep path for complex businesses. Presets remain operator-managed (Option B); this changes only what a first-time manager sees first.
- 2026-12-15 — How does the manager tell us about the business? With rules, not free text. A manager does not know what to type, so the product asks short questions about constraints, in business language, and only where the answer can limit capacity. Questions stay generic and presume nothing about the business (not every barbershop has a washbasin); the examples shown come from the chosen business type, to help the manager think. Details in [the question model](smart-onboarding_UX.md#ask-about-constraints-not-about-equipment).
- 2026-12-15 — Is team, room and equipment configuration a fixed set of fields? No. Two generic questions (a space that serves one client at a time, equipment that serves one client at a time), asked only when there is a team, with a live “how many clients at once” box that names what limits the agenda and what one more unit would change. A solo manager sees none of it. The box is a teaching aid, not the booking engine.
- 2026-12-15 — Business hours or each person's hours? The golden path configures only the business hours and says so. Each team member's own schedule is edited later in Recursos. There is no “same hours for everyone” question.
- 2026-12-15 — What does the published screen offer? “Enviar no WhatsApp” and “Copiar link” in the action pane, then “Começar a usar o Ikaro” (opens the agenda). No QR code. Three next steps remain and the rest live in “Como fazer”.
- 2026-12-15 — Where do practical tutorials live? A “Como fazer” menu item for every role, not only managers. Lessons run on the real screens with a helper that points at what to look at, using the manager's own business, never a temporary tenant. A lesson that needs data starts by creating it (booking goes first). See [Como fazer](smart-onboarding_UX.md#como-fazer-lessons-on-the-real-screens).
- 2026-12-14 — Does onboarding rebuild specialist editors? No. It prepares data, previews it and hands off to the existing editor with a return path (website editor, service stages, team). A static prototype cannot reproduce the visual hotsite editor; embedding it in the wizard needs a spike (dashboard topbar and leave-guard dependencies, locked-module provider, no stored template marker).

## Design principles

Reference rules for making Ikaro easy for a first-time manager. Use them to judge any onboarding or simplification screen.

1. **Time to first value.** The north star is how fast the manager sees their own link with real slots. Setup completeness is secondary. Measure the first real booking separately.
2. **Business questions, not system fields.** Ask “Quem atende?” and “Quanto tempo leva?”. Never expose resource types, selection modes or booking models.
3. **Safe defaults that fail conservative.** “One client at a time” can only under-book. Complexity (team, rooms, equipment, stages) is revealed in place by the answer that needs it. A solo manager never sees it.
4. **Ask only what changes the outcome.** One question per decision. Show a follow-up only when an earlier answer makes it relevant. Prefilled values come from signup, the category or earlier answers.
5. **Show, don't describe.** A live preview updates as the manager answers. Real slot arithmetic beats an explanation.
6. **Never invent business facts.** Prices start blank and are the manager's. Generated text uses only what the manager wrote and data already entered. No awards, years in business, testimonials or prices.
7. **Reuse the product's own screens, vocabulary and controls.** Setup condenses the real Services, Recursos, Equipe and Configurações screens (same labels, same fields, same eligible chips) so what the manager learns here carries over. Where a specialist editor is richer (website), hand off with a return path instead of copying it.
8. **Every step is skippable, resumable and editable afterwards.** Skipping never blocks the working link. A failed optional step never blocks the required ones.
9. **Dynamic by construction.** Presets are operator-published compositions of typed blocks. Developers own new block types and behavior; operators compose; managers customize their own business.
10. **Local activation.** Sharing is part of setup: a WhatsApp message, a copyable link and an Instagram bio tip, because that is how local businesses get their first customers.
11. **Rules guide the manager; free text does not.** Ask about constraints, in business language, only where the answer can limit capacity. Stay generic, presume nothing about the business, and show examples of the chosen business type. Questions get more specific only when an earlier answer needs it.
12. **Teach on the real product.** After setup, practical lessons (“Como fazer”) show the real screens with the manager's own business and point at what matters, instead of describing screens or showing fake ones.

## Website text drafting (revised decision)

Original decision: no model calls. Revised: a model may draft website copy from the manager's own description. The rest of onboarding remains deterministic.

- **Flow.** Manager ticks modules (about, how it works, photos, testimonials, contact, contact form), writes a free-text description, then receives draft text for hero title and subtitle, about and how-it-works. Each text is editable, regenerable and labeled “Sugestão automática” until edited. Photos and testimonials stay placeholders. Nothing is published automatically.
- **Output contract.** Structured fields validated against the module schemas, never raw markup.
- **No invented claims.** The prompt and output check allow only content traceable to the description and entered services. Evidence to collect: how often managers accept, edit or discard drafts.
- **Fallback.** If the provider is unavailable, the budget is exhausted or the manager skips, the category preset's default copy is used and setup continues. The prototype demonstrates this state.
- **Boundaries to settle before promotion.** Per-tenant budget and rate limit (a trial tenant may not have paid), what data reaches the provider (the description and service names, never customer data), redaction and retention, pt-BR tone checks. Use the existing provider adapters and the public chatbot's accounting and failure handling as the starting point; keep it a Platform use case behind the LLM port, separate from the support-assistant discovery.

## Working documents

| Question                                                | Discovery                                                  |
| ------------------------------------------------------- | ---------------------------------------------------------- |
| What can an operator change without deploying?          | [Presets and catalog](smart-onboarding_PRESETS.md)         |
| Does the journey fit a solo owner and a complex spa?    | [Business scenarios](smart-onboarding_SCENARIOS.md)        |
| Where do definitions, answers and applied changes live? | [Architecture proposals](smart-onboarding_ARCHITECTURE.md) |
| What does the manager see and do?                       | [Experience and rehearsal](smart-onboarding_UX.md)         |
| Which operations belong to each actor?                  | [20 candidate use cases](smart-onboarding_USECASES.md)     |
| What can be reused and what blocks delivery?            | [Gap analysis](smart-onboarding_GAP_ANALYSIS.md)           |
| Which data is durable and how do retries work?          | [Data model](smart-onboarding_DATA_MODEL.md)               |
| Which reads and commands are required?                  | [Contract sketch](smart-onboarding_API.md)                 |
| How do screens map to components and states?            | [Prototype notes](prototype/dev-notes.md)                  |
| What could ship first?                                  | [Promotion sketch](smart-onboarding_PROMOTION_SKETCH.md)   |
| What is the shortest path to a live link?               | [Golden path](smart-onboarding_UX.md#golden-path-the-default-first-run) |
| How are team, space and equipment questions derived?    | [Question model](smart-onboarding_UX.md#ask-about-constraints-not-about-equipment) |
| How does the manager learn the product afterwards?      | [Como fazer](smart-onboarding_UX.md#como-fazer-lessons-on-the-real-screens) |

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
- Como fazer: does a lesson built on a real booking by the manager's own Google account work in practice (does a customer login replace the manager's session in the same browser)? Is a practice flag worth the cost across booking, notifications, loyalty and reporting, or is starting the lesson at the first real booking enough? See the [gap analysis](smart-onboarding_GAP_ANALYSIS.md#como-fazer-and-capacity-questions).
- Observe owners working unaided. Record time to first valid slot, preview and shared link, skipped steps, corrections and requests for help. A fully occupied week alone should never imply broken setup.

Possible delivery slices are setup and validation, adaptive questions, then website and activation. Test the whole journey before choosing milestone boundaries.

## Non-Goals / Out of scope

No AI in questions, presets or scheduling decisions (website text drafting is the only model use, see above), arbitrary executable workflow editor, class booking, real booking created by rehearsal, automatic website publication or bulk replacement of a live business. Do not change the signup identity process, add staff access silently, or require finishing every optional setting before opening the dashboard.

## Promotion readiness

The discovery is ready for product and engineering review. It is not approved for promotion. Validate the two extremes with owners, prove the atomic setup boundary and published-catalog read path, confirm the professional lifecycle, test multi-stage occupancy, agree on draft retention and review the M24 ownership split. See the delivery sketch for the estimate and exclusions. No canonical files or existing journey screens have moved.
