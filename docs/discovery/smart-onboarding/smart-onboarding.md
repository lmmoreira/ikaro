# Smart onboarding — Discovery

**Status** · Active discovery · updated 2026-12-18 · Pre-canonical · [Discovery priorities](../proprity.md)

**Review first** · [Golden path prototype](prototype/manager-02-quick-start.html) · [Full-journey prototype](prototype/index.html) · [Implementation design and story cut](smart-onboarding_IMPLEMENTATION.md#proposed-story-cut-before-promotion) · [Catalogue data](smart-onboarding_CATALOGUE.json) · [Earlier estimate](smart-onboarding_PROMOTION_SKETCH.md) · [Engineering gaps](smart-onboarding_GAP_ANALYSIS.md)

Start with BeloAuto. Choose the individual path, supply prices and check the first available time. Then try Casa Íris to inspect specialist assignments and the spa itinerary. The category catalogue is a package, so there is no operator screen to test. These examples are local, fictional and intentionally isolated from production.

## Outcome

A manager can turn the way they describe their business into a working appointment link, see what customers will see and verify that a suitable time can actually be booked. Measure the first real booking separately from setup completion.

## Historical questions & decisions

- 2026-12-14 — Should the hotsite have a separate onboarding flow? Include it in setup and reuse guided customization later in the dashboard.
- 2026-12-14 — Which industries? Support appointment businesses across industries. Keep enrollments and mixed session setup for a later phase (M24).
- 2026-12-14 — Does personalization require AI? Use conditional questions, curated suggestions and templates. No model calls. **Revised 2026-12-14:** website text drafting may use a model, as an accelerator only. See [Website text drafting](#website-text-drafting-revised-decision). Questions, presets and setup never depend on a model.
- 2026-12-14 — How do managers enter? Open automatically on the dashboard landing of the first manager login for a new business (never on a deep link). Allow skipping, resuming from the dashboard and reopening guided setup from Settings (**superseded 2026-12-16, D3: no reopening**). Reopening starts from current business data.
- 2026-12-14 — How deep should setup go? Aim for an operational business with few follow-up edits. Ask about exceptions progressively and hand off unusual cases to specialized editors. Keep optional enhancements skippable.
- 2026-12-14 — Which experience? Combine short questions, live previews and a resumable checklist in one responsive journey. Give mobile and desktop equal priority.
- 2026-12-14 — Who controls presets? Option B. Ikaro's operator can publish combinations of supported capabilities without a deployment. **Superseded 2026-12-16:** the catalogue ships as a versioned package, so adding a business type is a reviewed change plus a deploy (see the decision below). Managers customize their own businesses. Developers own new interactions and business behavior.
- 2026-12-14 — Who can resume? Any active manager of the same business. Protect acknowledged changes with revision checks and show conflicts.
- 2026-12-14 — Should presets suggest prices? No. Prices start blank and the manager supplies them. Reopening existing services preserves their actual values.
- 2026-12-14 — Can a professional be scheduled without an invitation? Prefer separation where supported. Existing active records including managers may be scheduled before first sign-in. A new appointment-only identity without an invitation requires a separate domain decision.
- 2026-12-14 — How do we teach booking? Offer a customer rehearsal followed by a simulated manager view. Keep real bookings, messages and occupancy untouched. **Superseded 2026-12-16:** the rehearsal is dropped. Como fazer teaches the real booking flow on the real screens.

- 2026-12-14 — Where do people enter the flow? At “Quem atende?”, select existing members or explicitly invite a new member. **Revised 2026-12-16:** the wizard only lists people who already exist and tells the manager to invite the rest in Equipe. The invite is a real access decision in the product and simulated only in discovery. Allow assigning services while first login is pending.

- 2026-12-14 — Is the full chapter journey the default? No (**the full journey is superseded 2026-12-16: advanced cases use the existing editors**). A short golden path is the default: category, services with prices, hours, contact details (optional), website, link live. Team, rooms, equipment and stages are asked inside the services step, only when the manager's answer needs them. Editor personalization becomes a next step after the link works. **Revised 2026-12-16:** rehearsal is dropped. The full journey stays as the deep path for complex businesses. The catalogue is a developer-maintained package (revised 2026-12-16, previously Option B); this changes only what a first-time manager sees first.
- 2026-12-15 — How does the manager tell us about the business? With rules, not free text. A manager does not know what to type, so the product asks short questions about constraints, in business language, and only where the answer can limit capacity. Questions stay generic and presume nothing about the business (not every barbershop has a washbasin); the examples shown come from the chosen business type, to help the manager think. Details in [the question model](smart-onboarding_UX.md#ask-about-constraints-not-about-equipment).
- 2026-12-15 — Is team, room and equipment configuration a fixed set of fields? No. Two generic questions (a space that serves one client at a time, equipment that serves one client at a time), asked only when there is a team, with a live “how many clients at once” box that names what limits the agenda and what one more unit would change. A solo manager sees none of it. The box is a teaching aid, not the booking engine. **Superseded 2026-12-18:** the two generic questions became the Não/Sim questions "Alguma sala limita a agenda?" and "Algum equipamento limita a agenda?" (see the 2026-12-18 entries below).
- 2026-12-15 — Business hours or each person's hours? The golden path configures only the business hours and says so. Each team member's own schedule is edited later in Recursos. There is no “same hours for everyone” question.
- 2026-12-15 — What does the published screen offer? “Enviar no WhatsApp” and “Copiar link” in the action pane, then “Começar a usar o Ikaro” (opens the agenda). No QR code. Three next steps remain and the rest live in “Como fazer”.
- 2026-12-15 — Where do practical tutorials live? A “Como fazer” menu item for every role, not only managers. Lessons run on the real screens with a helper that points at what to look at, using the manager's own business, never a temporary tenant. A lesson that needs data starts by creating it (booking goes first). See [Como fazer](smart-onboarding_UX.md#como-fazer-lessons-on-the-real-screens).
- 2026-12-14 — Does onboarding rebuild specialist editors? No. It prepares data, previews it and hands off to the existing editor with a return path (website editor, service stages, team). A static prototype cannot reproduce the visual hotsite editor; embedding it in the wizard needs a spike (dashboard topbar and leave-guard dependencies, locked-module provider, no stored template marker).

- 2026-12-16 — Are onboarding and Como fazer the same thing? No. **Onboarding** is the setup forms that take a business from signup to a live link; it never uses an overlay. **Como fazer** is the lessons over the live screens; it is never part of setup. The last onboarding screen only offers to start the first lesson. Each has its own scope, estimate and promotion path.
- 2026-12-16 — What format are the Como fazer lessons? A spotlight and coach card over the live screens, on the manager's own data, not images or video (they go stale, need two locales and show someone else's business). A step advances when the manager really does the action, not only on “Próximo”. The first lesson is the booking lifecycle. See [the mission](smart-onboarding_UX.md#first-mission-from-request-to-completed-appointment).
- 2026-12-16 — Do we import business data from Google Business? Not at this moment. Out of scope until revisited; the category, hours and services are entered by the manager.
- 2026-12-16 — How is the category chosen? A searchable list with synonyms defined in the catalogue package (no AI), one category (a mixed business picks the closest one or “Outro” and edits the services in the next step). A search that matches nothing offers “Outro” and is recorded, without the manager's identity, as demand a developer can turn into a new catalogue entry. See [Choosing the category](smart-onboarding_UX.md#choosing-the-category).
- 2026-12-16 — How easy must adding a business type be? A developer adds a catalogue entry (name, synonyms, services without prices, the room and equipment kinds, what each suggested service uses by kind, optional suggested stages, a confidence mark and sources, buffer, recommended template) as two reviewed files and a deploy, since 2026-12-16. Lesson wording is web content, not catalogue content. Only a new kind of constraint needs new code beyond that. See the extension test under [open questions](#open-questions-and-evidence).

- 2026-12-16 — How do templates appear in onboarding? As an optional starting point, never a requirement. The real catalogue has **six** templates (BeloAuto, Casa47, Mimo Pet, Origem, Clínica Lume, Lume Studio), so the screen says so, offers “Sem modelo” as a normal choice (selected by default) and says a template is only a starting point to spark ideas. A suggested template per category is shown as a badge, never preselected. Applying one replaces the site's layout, copy, section images, palette and fonts; the name, logo, tagline, SEO, services, prices, contact data, existing gallery photos and testimonials, chatbot and lead-form settings stay the manager's. A template with sample testimonials warns the manager and the final review warns again; we never publish opinions that are not the manager's customers'. Order inside the Site step: the manager's own description first (it is the input to everything else), then the template, then logo and color, then the preview. Because applying a template replaces the text, a manager who already wrote a description gets a one-tap “Escrever de novo para este modelo” that reuses it; the model is never called again automatically. Undo exists.
- 2026-12-16 — Where is contact data collected? In its own step after Horários, with the same fields as Configurações → Contato (phone, WhatsApp, address with CEP lookup, Instagram, Facebook), all optional. Not a hotsite concept: the site's Contato module only reads it.

- 2026-12-16 — Where does the category catalogue live? In a **versioned package** modelled on `packages/hotsite-templates` (definition file plus pt-BR and en copy, build-time key parity), behind a Platform port. Chosen over an operator-edited database to avoid new tables, per-tenant distribution and operator screens. Operator authoring (CAND-15/16/17, P01–P07) is dropped. A port keeps a database possible later.
- 2026-12-16 — How is the setup applied? Hours and contact are saved step by step through the existing settings update. Only the Booking graph (services, resources, requirements, legs) is applied atomically, once, at go-live, with a replay receipt. UC-075's "roll back the whole configuration" is narrowed to that graph.
- 2026-12-16 — Does the wizard invite team members? **Yes, in one simple form (owner, second revision, replaces the earlier "No").** Under "Uma equipe" the manager types name and surname and an e-mail; the person is invited as STAFF immediately (live call to the existing invite endpoint, e-mail included), appears in the list and in every service's eligible list. Roles, resend and removal stay in Equipe. Open for story discovery: sending the e-mail while the draft is still being set up.
- 2026-12-16 — Who sees the wizard and when? Only on the post-login dashboard landing, for a tenant with no active service, no non-location resource, an unpublished site and no deferred or finished draft. Never on a deep link. Dismissing it keeps a deferred draft, so it does not return on every login.
- 2026-12-16 — Is there a rehearsal? No. Dropped (CAND-12, A09). Como fazer teaches booking with the real flow.
- 2026-12-16 — Is a new domain event needed? No. `TenantSchedulingBootstrapped` is unbuilt and has no consumer. State is derived from data. UC-075 is reworded at promotion.
- 2026-12-16 — Milestone number and ownership. Not chosen. M28–M30 are reserved for billing. The onboarding takes M24-S21 and M24-S22 for the appointment setup and M24 keeps S05 for sessions, reconciled once with UC-129.

- 2026-12-16 — Which Contato fields? All of Configurações → Contato: phone, **e-mail** (also the Reply-To of every tenant e-mail, so a live tenant should have one), WhatsApp, CEP with lookup, street, number, **complemento**, district, city, **estado** (required by the backend when an address is set, filled by the CEP lookup and editable) and Instagram and Facebook. All optional as a step, but a filled address needs its estado.
- 2026-12-16 — UC-129's trial banner and "Confirmar plano" step? Kept out of the wizard. The wizard has six steps and no billing step. The trial banner (UC-130, `SubscriptionBanner`) is manager-only and mounted once above the page content, outside the wizard, and "Confirmar plano" (UC-136) stays a billing action reachable after go-live. UC-129 becomes the landing entry to this wizard plus a plain checklist for tenants that skip it. Reconciled once at promotion.
- 2026-12-16 — Role of the Booking apply? Manager only, like `POST /resources`, with `@RequiresFeature('BOOKING')`. The BFF stays `@Roles('MANAGER')`.
- 2026-12-16 — Are businesses that reserve only a space or equipment supported? **Yes, in the first release (owner decision).** "Quem atende?" has a third option, *Só a sala ou equipamento*: no professional is chosen, at least one space is required, the apply writes only space and equipment requirements, and rental and coworking categories start there. Open desks that serve several people at once stay out. A Wave 0 spike proves a booking with no professional requirement completes end to end.
- 2026-12-16 — How does a manager describe a multi-stage service? **Simply (owner decision).** Each service asks one plain question, "Esse serviço tem etapas?", answered Não or Sim. Stages (at least two) each have their own Profissional, Espaço and Equipamento, shown always, never inherited from the service (a stage is pre-filled from the service once, as a starting point). A staged service is assigned by the system (the tenant-wide customer choice of professional does not apply to it); from 2026-12-18 the catalogue can supply suggested stages (see below); the same person throughout, two people at once and customer choice per stage are handed off to Serviços → Recursos. The Casa Íris spa is the acceptance test.
- 2026-12-16 — Does the wizard reconfigure a live business? **No (owner decision).** CAND-14 and the reconfigure operation are out of scope and would be their own later discovery. After the guided setup is finished the manager changes anything in the everyday screens (Serviços, Recursos, Configurações, Hotsite); the prototype shows "Configuração guiada concluída" with links to them.
- 2026-12-16 — External review adopted (recommended, confirm at story discovery). The review found the Booking handoff, recovery and concurrency gaps; the points adopted are recorded as D4–D27 in [the implementation design](smart-onboarding_IMPLEMENTATION.md): APPLYING and APPLIED recovery, the reviewed-revision handoff, lock reuse, rename with a fixed slug, sample testimonials never published, a default site without a template, readiness before publishing, honest autosave, outcome-first welcome with no minute promise, buffer and approval wording, team handoff to Equipe, rollout marker for first-run, resolved suggestions pinned in the draft, no duration cap, and a re-cut story estimate.
- 2026-12-16 — Old deep path? The 34-screen prototype (`manager-01-setup.html`) is kept as a reference and marked superseded. Its operator catalogue screens, rehearsal screens and invite screen describe dropped scope.
- 2026-12-18 — Can Serviços be simpler? **Recommended, confirm at story discovery:** confirm, don't configure. The sub-pages are: solo = who → services; team = who → rooms ("Alguma sala limita a agenda?") → equipment ("Algum equipamento limita a agenda?") → services; resource-only = who → limits ("O que o cliente reserva?") → services. Answers are Não/Sim, nothing is preselected and Não clears with Desfazer (a separate "do you share?" gate and the old combined limits page were tried and removed). The catalogue says what each suggested service uses; a kind the manager adds goes to every service unless the catalogue narrows it (resource-only: salas to every service, equipment to none). Eligibility is by kind: each service has per-kind checkboxes with unit counts, and a kind used by no service shows a warning. "Seu cliente escolhe o profissional?" is asked once for the business (CUSTOMER or AUTO) on the team page; the per-service staff radios are gone, and only resource-only keeps a per-service sala/equipment choice. Stages stay a per-service Não/Sim question (D2); the catalogue supplies suggested stages (Coloração, Banho e tosa, Tratamento completo), flagged as a suggestion and applied only when the manager has a sala or equipment kind a stage uses (a ServiceLeg needs at least one requirement); a manual change is never overridden. The owner confirmation of catalogue-supplied stages is still pending. See [UX](smart-onboarding_UX.md#step-2--serviços-who-what-limits-stages) and [PRESETS](smart-onboarding_PRESETS.md#what-a-suggested-service-uses). Prototype: `manager-02-quick-start.html`.
- 2026-12-18 — Suggested services, salas and equipment per category. Researched and curated into [smart-onboarding_CATALOGUE.json](smart-onboarding_CATALOGUE.json) (source of truth; the prototype mirror is `prototype/catalogue.js`): 16 categories (15 types plus Outro: wash, salon, barber, pet, clinic, dentist, spa, law, nails, tattoo, photo, cowork, rental, garage, vet, other), 64 suggested services, each with `uses` {room[],equip[]} and optional `stages`; `clinic` and `salon` were split into `dentist` and `barber`. Every entry carries a confidence mark (✓ supported by a public source, ~ judgment) and sources, and none is owner-reviewed yet. **Owner decisions, 2026-12-18:** the three staged variants stand (Coloração 100 min, Banho e tosa 90, Tratamento completo 110); a service's `uses.room` kinds are alternatives, its `uses.equip` kinds are required together and, since TD72 Story 4 (done), each becomes its own labelled requirement, so a service or stage may use several equipment kinds (package test: at most 4 per type, unique labels, at most 8 units in total); the resource-only limits page requires at least one sala and a service with no sala in `uses` is valid there.
- 2026-12-18 — Naming. **Decided (owner):** keep the product's labels. A ROOM resource is "Sala" in Recursos, so the wizard says "sala" everywhere, resource-only included. "Local" is the LOCATION type (the tenant singleton) and is never used for rooms. Glossary: sala → ROOM, equipamento → EQUIPMENT, Local → LOCATION (reserved).
- 2026-12-18 — "Todos, por padrão" for professionals. **Recommended, confirm at story discovery:** stored as an unrestricted pool (`resourcePoolIds` null = any), so a person invited later joins automatically; "Escolher quais" stores explicit ids and an empty explicit list is rejected.
- 2026-12-21 — Wider catalogue suggestions. The catalogue grew to 64 suggested services (up to 5 per category), more rooms and equipment. Each addition was researched with an opened page and a quote, then re-fetched and judged by an independent checker; 9 candidates were dropped and many stay marked ~ (judgment). Details and the dropped list: [PRESETS](smart-onboarding_PRESETS.md#how-the-expanded-list-was-researched-and-checked). Still needs an owner review of every entry.

### What the planned UC-075, M24 stories and UC-129 become

| Existing item | Promised | Becomes |
| ------------- | -------- | ------- |
| UC-075 and `POST /onboarding/bootstrap` | Preset plus answers, atomic hours and scheduling, `TenantSchedulingBootstrapped` | Draft-scoped apply of the Booking graph only, with a receipt. Hours are saved per step. No event |
| M24-S21 (bootstrap backend and BFF, presets A/B/C/G) | `BootstrapTenantSchedulingUseCase` and `preset-configuration.service` | Rewritten as the Booking apply use case for the 15 catalogue types plus Outro (16 entries). No preset type |
| M24-S05 (SESSION preset extension, D/E/F) | Branch on preset type to create class templates | Stays with M24 and needs a new premise, since the apply has no preset type. Not part of onboarding |
| M24-S22 (wizard frontend, all presets) | `features/booking/.../onboarding` and `app/dashboard/onboarding`, depends on S05 | Replaced by the six-step wizard under `features/platform/components/onboarding`, with no dependency on S05 |
| UC-129 (first-run checklist) | Welcome page, trial banner, "Confirmar plano" | Landing entry plus checklist, billing items stay in Billing |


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
9. **Easy to extend.** Catalogue entries are reviewed package files built from supported question types. Developers own new question types, behavior and entries; managers customize their own business.
10. **Local activation.** Sharing is part of setup: a WhatsApp message, a copyable link and an Instagram bio tip, because that is how local businesses get their first customers.
11. **Rules guide the manager; free text does not.** Ask about constraints, in business language, only where the answer can limit capacity. Stay generic, presume nothing about the business, and show examples of the chosen business type. Questions get more specific only when an earlier answer needs it.
12. **Teach on the real product.** After setup, practical lessons (“Como fazer”) show the real screens with the manager's own business and point at what matters, instead of describing screens or showing fake ones.

## Website text drafting (revised decision)

Original decision: no model calls. Revised: a model may draft website copy from the manager's own description. The rest of onboarding remains deterministic.

- **Flow.** Manager writes a free-text description first, then receives draft text for hero title and subtitle, about and how-it-works. Each text is editable, regenerable and labeled “Sugestão automática” until edited. Photos and testimonials stay placeholders. Nothing is published automatically.
- **Output contract.** Structured fields validated against the module schemas, never raw markup.
- **No invented claims.** The prompt and output check allow only content traceable to the description and entered services. Evidence to collect: how often managers accept, edit or discard drafts.
- **Fallback.** If the provider is unavailable, the budget is exhausted or the manager skips, the category's default copy is used and setup continues. The prototype demonstrates this state.
- **Boundaries to settle before promotion.** Per-tenant budget and rate limit (a trial tenant may not have paid), what data reaches the provider (the description and service names, never customer data), redaction and retention, pt-BR tone checks. Use the existing provider adapters and the public chatbot's accounting and failure handling as the starting point; keep it a Platform use case behind the LLM port, separate from the support-assistant discovery.

## Working documents

| Question                                                | Discovery                                                  |
| ------------------------------------------------------- | ---------------------------------------------------------- |
| What does the catalogue hold and how is a type added?   | [Category catalogue](smart-onboarding_PRESETS.md)          |
| Does the journey fit a solo owner and a complex spa?    | [Business scenarios](smart-onboarding_SCENARIOS.md)        |
| Where do definitions, answers and applied changes live? | [Architecture proposals](smart-onboarding_ARCHITECTURE.md) |
| What does the manager see and do?                       | [Experience](smart-onboarding_UX.md)                       |
| Where does each piece live and how is it built?         | [Implementation design](smart-onboarding_IMPLEMENTATION.md) |
| Which services, salas, equipment and stages does each category suggest? | [Catalogue data](smart-onboarding_CATALOGUE.json) (source of truth; prototype mirror `prototype/catalogue.js`) |
| Which operations belong to each actor?                  | [Candidate use cases](smart-onboarding_USECASES.md)     |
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
2. Ask what limits simultaneous appointments: a team answers two Não/Sim questions (salas, equipment) and one business-wide question about customer choice of professional; resource-only answers one limits question. Skip irrelevant questions.
3. Confirm services, prices, durations, who can perform them and any required spaces or equipment. Mark examples clearly. Review hours, exceptions and booking rules in everyday language.
4. Show an editable summary before applying. Apply the Booking graph atomically (hours and contact are already saved) and respect existing configuration. A return or retry should preserve work without duplicating resources.
5. Populate the [template gallery](../../../apps/web/features/platform/components/hotsite/HotsiteTemplateGallery.tsx) previews with real tenant content. Pick a style, logo, colors and images. Preserve manual edits, distinguish samples and keep publication explicit.
6. Offer publication and sharing when eligible, then offer the first Como fazer lesson. Show the first blocking issue and a direct route to fix it. No simulated booking: the lesson uses the real flow.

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
- Como fazer: does a lesson built on a real booking by the manager's own Google account work in practice (does a customer login replace the manager's session in the same browser)? Is a practice flag worth the cost across booking, notifications, loyalty and reporting, or is starting the lesson at the first real booking enough? See the [gap analysis](smart-onboarding_GAP_ANALYSIS.md#como-fazer-and-capacity-questions).
- Extension test: a developer adds three catalogue entries that do not exist yet (for example personal trainer, tutor, driving instructor) as two files each and previews solo and team routes. A type that takes more than about 15 minutes means the catalogue shape needs work.
- Constraints the engine cannot ask about yet: price by size or variant (car, pet, hair length), home visits with travel time, in-person versus online. Record a search that matches nothing as demand. Not verified against the backend; check whether service variants exist before promising anything.
- Observe owners working unaided. Record time to first valid slot, preview and shared link, skipped steps, corrections and requests for help. A fully occupied week alone should never imply broken setup.

### Open items, grouped (2026-12-16)

Still open. "Blocks" means it must be answered before a milestone is drafted.

| Group | Item | Blocks promotion |
| ----- | ---- | ---------------- |
| Product | Draft retention: proposal is answers deleted 30 days after finishing and 90 days after abandonment | Yes, owner to confirm |
| Product | Which steps depend on plan, trial or permissions (settings need `HOTSITE`, the apply needs `BOOKING`) and what a locked step shows | Yes |
| Product | Reconciling UC-075, UC-129 and M24-S21/S22/S05 as one wizard | Yes |
| Product | Unmatched searches: recommended to count only and store no free text until a review process and retention policy exist | Yes, owner to confirm |
| Product | "Salvar e sair": the owner removed it; the external review recommends it for long setups | No, owner to confirm |
| Product | Where a manager sets a lunch break, since tenant hours hold one opening and one closing per weekday | No |
| Product | Rollout marker for first-run (tenant flag or creation date) and tenant-wide effect of "Fazer depois" | Yes |
| Product | Lesson storage (device, per user, per tenant and user), practice flag versus a real booking, same-browser customer and manager sessions, completing a booking before its time | Only for Como fazer |
| Technical | Atomic Booking apply: batched staff lock, a new lock-catalogue rule, the APPLYING handoff so the applied plan equals the reviewed revision, and a booking with no professional requirement (Wave 0 spikes) | Yes |
| Technical | Live settings concurrency: last writer wins on the sections a step owns (recommended); a conditional update would be a backend change | Yes, owner to confirm |
| Technical | Single-turn drafting through the model port: per-call timeout and tokens, own per-tenant counter | Yes |
| Technical | First-run composition in the BFF and where the dismissed state lives (a deferred draft is proposed) | Yes |
| Technical | The items under [Verify at story discovery](smart-onboarding_IMPLEMENTATION.md#verify-at-story-discovery) | No, each is a story-level check |
| Technical | Stable `data-tour` anchors and a lesson player | Only for Como fazer |
| Data | Draft size and save frequency (40 services by 15 people) | No |
| Data | Purge participant and retention job index for the draft table | Yes |
| Data | Constraints the engine cannot ask about (price by size, home visits, online versus in person) | No |
| Product | Owner review of every catalogue entry (all 64 services and 16 categories carry confidence ✓/~, none reviewed) | No, owner to confirm before launch |
| Product | Owner confirmation that the catalogue supplies suggested stages | No, owner to confirm |
| Product | Tenant-wide "Seu cliente escolhe o profissional?" (CUSTOMER or AUTO) confirmed as the only staff-choice question; not applicable to staged services | No, owner to confirm |
| Product | "Todos, por padrão" semantics: recommended as an unrestricted pool (null = any, new staff join automatically) | No, confirm at story discovery |
| Product | A kind used by no service: recommended a warning in the review (never a blocker); a Sim with a kind of 0 units is invalid | No, confirm at story discovery |
| Product | Category change after the manager answered salas/equipment: reset, keep or re-suggest (not decided) | No |
| Technical | Zero-requirement flat service (for example a consult with no sala and no equipment, or a resource-only service with no sala in `uses`): valid as a flat service with a STAFF requirement; in resource-only it needs a sala chosen on the services page | No, confirm at story discovery |
| Data | A coworking's open desks serve several people at once (a room's `maxCapacity`), which the one-client-at-a-time questions do not cover | No, record it in the pilot |

Delivery is cut in waves from spikes to rollout in [the implementation design](smart-onboarding_IMPLEMENTATION.md) (about 42 to 52 stories, excluding Como fazer, to be fixed after the spikes). Test the whole journey before choosing milestone boundaries.

## Non-Goals / Out of scope

No AI in questions, catalogue suggestions or scheduling decisions (website text drafting is the only model use, see above), arbitrary executable workflow editor, class booking, a rehearsal or simulated booking, reconfiguring a live business through the wizard, automatic website publication or bulk replacement of a live business. Do not change the signup identity process, add staff access silently, or require finishing every optional setting before opening the dashboard.

## Promotion readiness

The discovery is ready for product and engineering review. It is not approved for promotion. Validate the two extremes with owners, prove the atomic Booking apply boundary, confirm the first-run rule, close the open items marked as blocking above, test multi-stage occupancy, agree on draft retention and review the M24 ownership split. See the delivery sketch for the estimate and exclusions. No canonical files or existing journey screens have moved.
