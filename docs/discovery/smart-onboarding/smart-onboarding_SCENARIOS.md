# Business scenarios for guided setup

[Smart onboarding](smart-onboarding.md) · Workshop cases and acceptance tests · updated 2026-12-16

**What this answers.** For each representative business, what the manager answers in the wizard and what must be true afterwards: the Booking graph the apply writes and the availability the real engine is expected to return (hand-computed here; each result must be confirmed by an integration test before it is called a fact). **Read it when** you write a story's test plan, an end-to-end test or a fixture. Screens and copy are in [UX](smart-onboarding_UX.md); catalogue content in [PRESETS](smart-onboarding_PRESETS.md).

**Conventions.** All times, prices and people are examples. Unless a scenario says otherwise: time zone `America/Sao_Paulo`, hours Monday to Saturday 09:00–18:00, the test day is a future Tuesday with no other bookings, and the tenant is new (no services, no non-location resources, site unpublished). Requirements are written as TYPE [eligible pool]: STAFF (professional), ROOM (space), EQUIPMENT. "Graph" means what the Booking apply writes: resources, services, requirements or stages (legs), buffer and tenant hours. Test whether owners can predict what a customer will be able to book before they apply. Never create a fixture in a customer's account.

## Index

| # | Scenario | Kind | Covers |
| - | -------- | ---- | ------ |
| S1 | [One-person car wash](#s1-a-one-person-car-wash) | Happy path | solo, buffer, shared capacity |
| S2 | [Car wash with two bays and three workers](#s2-car-wash-with-two-bays-and-three-workers) | Happy path | team, space limits capacity |
| S3 | [Barbershop with a team](#s3-a-barbershop-with-a-team) | Happy path | team, chairs, capacity box |
| S4 | [Newly created team with no invited workers](#s4-a-newly-created-team-with-no-invited-workers) | Edge | team handoff, capacity copy |
| S5 | [Spa with stages (Casa Íris)](#s5-a-spa-with-a-multi-stage-experience) | Staged example (D2) | stages, per-stage needs |
| S6 | [Court rental](#s6-a-court-rental-resource-only) | Resource-only example (D1) | no professional requirement |
| S7 | [Clinic with rooms and specialties](#s7-a-clinic-with-rooms-and-specialties) | Happy path | eligibility by specialty |
| S8 | [Unknown category through Outro](#s8-an-unknown-category-through-outro) | Edge | no match, generic questions |
| S9 | [Tenant with partial configuration](#s9-a-tenant-with-partial-configuration) | Edge | eligibility, recovery |
| S10 | [Two managers at once](#s10-two-managers-at-once) | Failure | revision conflict, apply race |
| S11 | [AI unavailable](#s11-ai-unavailable) | Failure | drafting failure |
| S12 | [Website publication failure after apply](#s12-website-publication-failure-after-apply) | Failure | partial success |
| S13 | [Sample testimonials](#s13-sample-testimonials) | Failure | publishing blocker |

Run S1 and S5 first, on both device sizes (the two extremes). Record skipped questions, unsafe assumptions, corrections, unsupported constraints and whether the owner correctly predicts a sample booking.

## S1. A one-person car wash

**Owner statement** — "Trabalho sozinho. Tenho dois boxes, mas só consigo lavar um carro por vez."

| Item | Expected |
| ---- | -------- |
| Preconditions | New tenant, category Lava-rápido (`wash`), the manager is the only staff |
| Wizard answers | "Só eu"; no space or equipment questions are shown; services "Lavagem simples" 30 min R$ 40 and "Lavagem completa" 60 min R$ 80; hours 09:00–18:00 Mon–Sat; buffer 0 (test variant 10); "Confirmar automaticamente" |
| Booking graph | 1 STAFF resource (the manager). 2 services, each with one requirement STAFF [manager]; no ROOM. Buffer 0 (variant 10). Tenant hours as entered. Never a second location because setup resumed |
| Availability | With a full wash booked 09:00–10:00, a simple wash at 09:30 is **unavailable**; at 10:00 it is available with buffer 0; with buffer 10 the first offered start is 10:10 or later. Both services contend for the same capacity |

Steps behind it: reuse the signup identity; ask how many cars can actually be served at once (two bays do not establish two concurrent appointments); [original preset A](../multivertical-booking/multivertical-booking_ONBOARDING_PRESETS.md) (historical) proposes a 30-minute buffer, so show its effect before accepting; review the proposed single-location mapping against existing tenant resources.

**Change the answer** — A second worker joins. Ask whether both bays can serve every vehicle before recommending parallel work. Recheck existing commitments and show the changed capacity before applying (in practice: the manager now uses Serviços and Recursos; the wizard is not reopened, see D3).

## S2. Car wash with two bays and three workers

| Item | Expected |
| ---- | -------- |
| Preconditions | Category `wash`; three staff already exist and are active (the manager and two others) |
| Wizard answers | "Uma equipe" with all three selected; space question "Sim": Box 1, Box 2; equipment "Não"; services as S1; "O sistema atribui automaticamente" |
| Booking graph | 2 ROOM resources (Box 1, Box 2). Each service: STAFF [three people] + ROOM [Box 1, Box 2], assignment AUTO. Buffer 10 (example) |
| Capacity box | "2 clientes ao mesmo tempo, limitado por Box. Mais um box permitiria 3." |
| Availability | Three simple washes requested for 09:00: the first two are accepted (one per box); the third is unavailable. At 09:40 (after the buffer) a box is free again |

## S3. A barbershop with a team

**Answers.** A team of three (the manager and two barbers). "Algum atendimento ocupa um espaço que só cabe um cliente por vez?" — Sim, with the category's suggestion "Cadeira": two chairs. "Algum atendimento usa um equipamento que só serve um cliente por vez?" — Não.

| Item | Expected |
| ---- | -------- |
| Preconditions | Category `salon`, three staff exist |
| Wizard answers | As above; services "Corte" 30 min R$ 50 and "Barba" 20 min R$ 35; hours 09:00–19:00; buffer 5 |
| Booking graph | 2 ROOM resources (Cadeira 1, Cadeira 2). Each service: STAFF [three barbers] + ROOM [both chairs]; with two or more professionals the manager chose "O cliente escolhe" or AUTO as answered |
| Capacity box | The smallest of three barbers and two chairs: two clients at once, limited by Cadeira; one more chair would allow three |
| Availability | Three haircuts at 09:00: two accepted, third unavailable; 09:35 is available (buffer 5) |

**Variants.** A shop with no chair limit answers Não to both and is limited only by its barbers. A shop that also shares a washbasin answers Sim to the equipment question and adds it, as an example the category suggested, not an assumption. The same two questions apply to a law firm with a shared meeting room or a spa with a single device.

**Check.** A solo barber sees neither question and "one client at a time". Switching from team to solo clears the chairs and equipment.

## S4. A newly created team with no invited workers

| Item | Expected |
| ---- | -------- |
| Preconditions | New tenant, only the manager exists as staff, category `salon` |
| Wizard answers | "Uma equipe"; the roster shows only the manager; the manager fills the invite form twice (name and surname, e-mail) and the two barbers appear as "Convite pendente", switched on |
| Booking graph | STAFF [manager] plus the two invited barbers (each invited immediately as STAFF and selected) (a pending invitation can be scheduled). An invitation is sent only if the manager used the invite form |
| Copy | While only the manager exists: "Por enquanto só você atende, então cabe um cliente por vez." After each invite the roster lists the new person with "Convite pendente" |
| Availability | One client at a time until the extra people are selected; then capacity follows S3 |

On a plan without the HOTSITE feature the team list returns 403: the roster shows the entitlement message and "Só eu" remains available (verify the copy at story discovery).

## S5. A spa with a multi-stage experience

(owner decision D2, the staged acceptance test.)

**Owner statement** — "Tenho oito terapeutas, quatro salas de massagem, duas de estética e uma sauna. Nem todos fazem todos os tratamentos."

The executable case "Casa Íris" uses a reduced fixture of that spa: two terapeutas (Ana, Bia), one assistente (Caio), two salas (Sala 1, Sala 2), hours 09:00–18:00.

| Item | Expected |
| ---- | -------- |
| Preconditions | New tenant, category `spa`; the people above exist and are active |
| Wizard answers | "Uma equipe"; the service "Tratamento completo" R$ 280; "Esse serviço tem etapas?" — "Sim, tem etapas"; four stages as below; transitions 5 min; each stage's own space and equipment set on Preparação, Tratamento, Descanso and Finalização; hours entered in step 3 |
| Booking graph | Resources: 3 STAFF, 2 ROOM. Service "Tratamento completo": stages (legs) written through the legs operation; **no flat requirements, no service-level buffer** (cleared by `setLegs`); total 120 min computed |
| Availability | See below |

| Stage | Min | Transition after | Needs (per stage) |
| ----- | --- | ---------------- | ----------------- |
| Preparação | 15 | 5 | STAFF [Caio], ROOM [Sala 1, Sala 2] |
| Tratamento | 60 | 5 | STAFF [Ana, Bia], ROOM [Sala 1, Sala 2] |
| Descanso | 15 | 5 | ROOM [Sala 1, Sala 2] (no professional) |
| Finalização | 15 | none | STAFF [Ana, Bia], ROOM [Sala 1, Sala 2] |

A booking at 09:00 runs: Preparação 09:00–09:15, Tratamento 09:20–10:20, Descanso 10:25–10:40, Finalização 10:45–11:00. Each stage needs one of each type listed, so a stage carries at most one requirement per type.

| Request | Expected result | Why |
| ------- | --------------- | --- |
| First booking at 09:00 | Available (Caio, Ana, Sala 1) | All pools free |
| Second booking at 09:00 | Unavailable | Caio, the only assistant, is in Preparação |
| Second booking at 09:15 | Available (Bia, Sala 2) | Caio free; Sala 1 is held from 09:20 |
| Third booking at 09:30 | Unavailable (conditional on the gap-occupancy spike) | Both therapists are still busy in Tratamento, and the rooms are held only if a room stays occupied during transitions, which is unverified |
| A booking while Ana and Bia are both in Tratamento | Unavailable for the Tratamento stage | No free therapist; a free but unqualified person (Caio) does not count |
| Capacity meter | "Etapa mais restrita: Preparação (1 assistente)" | The meter honours the tightest stage |

Removing stages until fewer than 2 remain is blocked ("Um serviço com etapas precisa de pelo menos 2 etapas"). Verify before claiming support: whether the room is held during transitions (gap occupancy), and the same-therapist-throughout continuity, which the wizard hands off to Serviços → Recursos.

**The earlier workshop example (kept, with a shared device).**

| Illustrative stage | Time | Required during this stage |
| ------------------ | ---- | -------------------------- |
| Private sauna | 09:00–09:30 | One exclusive sauna |
| Massage | 09:35–10:35 | One eligible therapist and one massage room |
| Facial | 10:45–11:45 | One eligible specialist, one treatment room and a shared device |

The appointment spans 165 minutes including 5 and 10 minutes of transition time. Ask whether anyone or anything stays reserved during transitions. A gap alone does not establish that requirement.

The [stage editor](../../../apps/web/features/booking/components/dashboard/services/ServiceLegsPanel.tsx) supports staff, room and equipment per stage. The [service aggregate](../../../apps/backend/src/contexts/booking/domain/service.aggregate.ts) requires at least two legs and rejects conflicting custom duration. The [span calculation](../../../apps/backend/src/contexts/booking/domain/service-leg-span.ts) includes only gaps between stages.

Test an occupied device during the facial, a free but unqualified therapist and a missing room. If a constraint cannot be represented, preserve the draft and identify the gap. Link to Serviços → Recursos only if it can actually express the requirement.

## S6. A court rental (resource-only)

(owner decision D1, the resource-only acceptance test.)

| Item | Expected |
| ---- | -------- |
| Preconditions | New tenant, category "Aluguel de espaço ou quadra" (`rental`); the manager is the only staff user and is not a bookable professional here |
| Wizard answers | "Só o espaço ou equipamento" (preselected); spaces "Quadra 1" and "Quadra 2"; no equipment; service "Quadra de society, 1 hora" 60 min R$ 120; "O cliente escolhe" the space; hours 08:00–22:00 daily; buffer 0 |
| Booking graph | 2 ROOM resources. One service with exactly one requirement: ROOM [Quadra 1, Quadra 2]. **No STAFF requirement and no STAFF resource is created.** Tenant hours as entered; duration has no maximum (a 1440-minute "Diária" would be valid) |
| Capacity box | "2 clientes ao mesmo tempo, limitado por Quadra" |
| Availability | Tuesday 19:00 shows two options (Quadra 1, Quadra 2). After Quadra 1 is booked at 19:00, only Quadra 2 is offered at 19:00; after both are booked, 19:00 is unavailable and 20:00 is available; the last start is 21:00 |

Blocked step: removing both spaces shows "Cadastre ao menos um espaço" and the step cannot be finished. Verify (Wave 0 spike): a booking for this service completes end to end with no STAFF requirement. Open desks serving several people at once are not covered.

## S7. A clinic with rooms and specialties

| Item | Expected |
| ---- | -------- |
| Preconditions | Category `clinic`; two doctors exist: Dr. Rui (cardiologia) and Dra. Lia (dermatologia); hours 08:00–17:00; buffer 10 |
| Wizard answers | "Uma equipe"; space "Sim": Consultório 1, Consultório 2; service "Consulta cardiológica" 40 min R$ 300 eligible STAFF [Dr. Rui]; "Consulta dermatológica" 30 min R$ 250 eligible STAFF [Dra. Lia]; both ROOM [Consultório 1, Consultório 2] |
| Booking graph | 2 ROOM resources; each service: STAFF [its specialist] + ROOM [both]; buffer 10 |
| Availability | Cardiology 09:00 booked in Consultório 1, dermatology 09:00 available in Consultório 2. A second cardiology at 09:00 is unavailable (Dr. Rui busy); 09:50 is available. Dr. Rui can never be assigned to the dermatology service |

An optional first consultation with stages ("Triagem", "Consulta") is a [catalogue example](smart-onboarding_PRESETS.md#staged-services-by-category), not a default.

## S8. An unknown category through Outro

| Item | Expected |
| ---- | -------- |
| Preconditions | The manager searches "taxidermista"; no catalogue entry matches |
| Wizard answers | "Outro"; a blank service card, name "Montagem", R$ 400, 120 min; "Só eu"; generic capacity questions (not shown to a solo manager) |
| Booking graph | STAFF [manager]; one service with STAFF [manager]; no suggestions were applied; default site copy is the generic one |
| Telemetry | One unmatched search is counted. The search text is **not** stored |
| Availability | One client at a time; manual setup works without a matching category |

## S9. A tenant with partial configuration

| Variant | Preconditions | Expected |
| ------- | ------------- | -------- |
| a. Already configured | The tenant has an active service (created in Serviços) | Not first-run: no automatic welcome. No wizard data is created. The manager keeps using the existing screens |
| b. Closed after the apply | The draft is APPLIED, the website not yet published | At the next login the welcome resumes at step 6 ("Você já configurou 5 de 6 etapas. Seus serviços e horários estão salvos."); services are **not** re-created; "Colocar no ar" publishes only the website; the Booking apply is never replayed |
| c. Hours and contact saved, services not | Steps 3 and 4 were finished (live settings), the draft stops before the apply | Hours and contact are in the tenant settings even though no service exists; the draft resumes at step 2 or 3 with its services |
| d. Older empty tenant created before the rollout | Empty, no draft, before the rollout marker | Not enrolled automatically (recommended, D17); a "Configuração guiada" card is offered |
| e. "Fazer depois" | A manager defers | The welcome is hidden for every manager of the tenant; the dashboard checklist offers "Continuar configuração" |

## S10. Two managers at once

| Case | Steps | Expected |
| ---- | ----- | -------- |
| Editing the same draft | Managers A and B both load revision 3; A saves a price; B then saves a name | B's save is rejected as a conflict; B sees "Outra pessoa alterou este rascunho" with the newer values beside their unsent edit; nothing is lost; B reconciles and saves; the revision increments |
| Both apply | A and B both tap "Colocar no ar" | The draft moves to APPLYING once (compare-and-set on revision); the other request is rejected or joins the same result; the Booking graph exists exactly once (one receipt for the draft and revision); edits are rejected while APPLYING |
| Manual create during the wizard | A creates a service in Serviços while B applies | The apply re-checks under its lock: it either sees the manual service and stops with a clear message, or finishes first; the worst case is one extra service or resource, never corruption (documented, with an integration test) |
| Settings | A and B change hours at the same time | Last writer wins on the section a step owns (live settings, recommended) |

## S11. AI unavailable

| Item | Expected |
| ---- | -------- |
| Preconditions | The text-drafting call times out or fails (provider down, daily limit reached) |
| Wizard answers | The manager taps "Escrever os textos para mim" |
| Expected | A message "Não conseguimos escrever os textos agora. Mantivemos os textos da sua categoria." The category's default copy is used; the draft and every earlier answer are intact; the manager may retry, edit the text by hand or continue |
| Availability and publishing | Unaffected: the site publishes with "Sem modelo" and the category's copy (Sobre, Como funciona, Serviços, booking action) |

## S12. Website publication failure after apply

| Item | Expected |
| ---- | -------- |
| Preconditions | The Booking apply succeeded (draft APPLIED); publishing the site fails (service error) |
| Expected | State "Scheduling applied, publication failed": "Sua agenda já está ativa, mas o site não foi publicado." with "Tentar publicar o site"; the retry touches only the website; the Booking apply is not replayed (the receipt returns the stored result); services and resources exist exactly once |
| Availability | "Verificar agenda" still returns the first available slot; customers cannot yet book through a public site (not published) |
| Recovery | Closing the page and returning lands on step 6 with the same state (S9b) |

## S13. Sample testimonials

*The blocker is a recommendation (D9) until confirmed at story discovery.*

| Item | Expected |
| ---- | -------- |
| Preconditions | The manager picks a template whose sample content includes testimonials |
| Expected | The Depoimentos module is **off** after applying the template. If the manager switches it on while the sample texts remain: the message "Os depoimentos deste modelo são exemplos e não podem ser publicados..." and "Colocar no ar" is blocked. The BFF and Platform draft validation reject a publish with sample testimonials enabled even if the screen is bypassed. Replacing the texts or switching the module off lifts the blocker |

## A. Additional coverage

| Business | Distinguishing question | Evidence of a correct setup |
| -------- | ----------------------- | --------------------------- |
| Consultant | Is a room needed? | Solo path skips unnecessary space setup |
| Hairdresser | Can you serve another person during coloring? | Only truly free periods are offered |
| Barbershop | Can clients choose a barber? | Choice respects eligibility |
| Multi-bay wash | Can every bay take a van? | A free small bay does not admit a van |
| Detailing | Which jobs need the polisher? | Shared equipment limits only those jobs |
| Salon | Which professionals handle coloring? | Eligibility per service keeps individual exceptions |
| Dental clinic | Which procedures need a specialized chair? | Both dentist and compatible room are available |
| Massage therapist | Is the room shared with anyone else? | Room constraints reflect actual use |
| Room rental | Does the customer select a particular room? | No artificial staff requirement (resource-only, see S6) |
| Photographer | Is a camera kit shared? | Equipment conflicts affect the correct packages |
| Pet shop | Can bathing and grooming overlap? | Each stage reflects its required station |
| Law firm | Are in-person and remote consultations different? | Only in-person visits consume meeting rooms |
| Unlisted business | What limits simultaneous work? | Manual service setup works without a matching category (S8) |

## Test levels

| Level | What it asserts |
| ----- | --------------- |
| Unit | Plan building from answers; capacity box (tightest stage); validation (at least one space, at least 2 stages, no price suggested, no duration cap) |
| Integration | Atomic apply and the resulting graph per scenario (S1, S2, S5, S6); receipt idempotency (S10, S12); apply lock and manual-create race (S10) |
| Availability | The tables above against the real engine after the apply |
| E2E | S1, S5 and S6 end to end on both device sizes; S12 and S13 failure paths |
