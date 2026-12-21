# Onboarding category catalogue

[Smart onboarding](smart-onboarding.md) · Working proposal · updated 2026-12-18

**What this answers.** What a business type ("category") contributes to the guided setup: which fields a catalogue entry holds, what each category suggests, which entries default to a team, a solo person or a space, which categories show staged services, how a draft is protected from catalogue releases, and how a developer adds a type. **Read it when** you change or add a catalogue entry, or need the data behind a UX question ([UX](smart-onboarding_UX.md)). The acceptance test for each business is in [SCENARIOS](smart-onboarding_SCENARIOS.md).

**Wording.** Current-scope text says "catalogue entry" or "category default copy". The word "preset" appears only in lines marked superseded or historical (the old multivertical presets A/B/C/G, linked below).

**Revised 2026-12-16.** The catalogue ships as a versioned package, not as an operator-edited database. The earlier operator workflow (draft, preview, publish, retire) is dropped. Adding a business type is a reviewed change plus a deploy. A Platform port hides the source, so a database-backed catalogue stays possible later without changing consumers.

## Contents

- [What the catalogue holds](#what-the-catalogue-holds)
- [Editing boundaries](#editing-boundaries)
- [Business types to test](#business-types-to-test)
- [The who default per category](#the-who-default-per-category)
- [Pages of the Serviços step](#pages-of-the-servicos-step)
- [Resource-only service shape](#resource-only-service-shape)
- [Staged services by category](#staged-services-by-category)
- [Pinning rule](#pinning-rule)
- [Extension test](#extension-test)

## What the catalogue holds

One definition per business type, in the shape of `packages/hotsite-templates` (a definition file plus `copy/pt-BR` and `copy/en`, with a build-time check that both locales carry the same keys). It has no images, so there is no asset sync.

| Field | Content |
| ----- | ------- |
| Stable key | `wash`, `salon`, `barber`, `pet`, `clinic` (clínica médica), `dentist`, `spa`, `law`, `nails`, `tattoo`, `photo`, `rental`, `garage`, `vet`, `cowork` and `other` (`barber` and `dentist` were split from `salon` and `clinic` on 2026-12-18: their services and equipment differ) |
| Names and synonyms | Localized label and search words (accent-insensitive, no model call): "manicure" finds nails and eyebrows, "tatuador" finds tattoo and piercing, "quadra" finds space rental |
| Icon | An allowlisted key |
| `who` default | `solo`, `team` or `space`: which "Como funciona o seu atendimento?" option is preselected (see [below](#the-who-default-per-category)) |
| Suggested services | Stable ids, localized names and positive durations. **No price.** A `uses` list of the sala and equipment kinds the service normally occupies; the `uses.room` kinds are alternatives, shown "Cabine de tatuagem ou Maca" ([below](#what-a-suggested-service-uses)). Optionally a `stages` list for a service that usually has stages (see [below](#staged-services-by-category)) |
| Per-category question content | Sala and equipment kinds, the example and "why" sentences under each question, a stage example for the "Esse serviço tem etapas, como ...?" question, a buffer example and the suggested buffer. Empty for Outro, which still gets the same generic questions |
| Recommended template | A key of the six real hotsite templates, shown only as a badge, never preselected |
| Default site copy | Hero, about and how-it-works text used when drafting is skipped or fails, and for "Sem modelo" |

Forbidden in a definition: executable code, arbitrary API paths, cycles, a price, a reference to classes or sessions (not in scope until M24 ships them).

## Editing boundaries

| Owner | Can change | Example |
| ----- | ---------- | ------- |
| Developer, through a reviewed change | The catalogue entries, copy and synonyms; new field types, answer meanings, scheduling rules and operations | Add "Advocacia" as two files and a test |
| Tenant manager | Actual services, prices, schedules, eligible people and spaces, presentation and publishing | Offer consultations only on Wednesdays |

Separate industry, operations and appearance. A solo lawyer and a large practice share a service catalogue while seeing different staffing questions. A visual style never changes availability.

## Business types to test

| Category | Starting suggestions (from the JSON) | Branch that changes the journey |
| -------- | ------------------------------------ | ------------------------------- |
| Lava-rápido (`wash`) | Lavagem simples, Lavagem completa, Polimento (Politriz), Higienização interna, Lavagem a seco (all Box). No stages | A box or the polisher may limit concurrent work |
| Salão de beleza (`salon`) | Corte, Coloração (3 stages), Escova, Progressiva, Hidratação (Cadeira, Lavatório) | With a team, a chair or washbasin limits the agenda; the colour pause keeps the chair |
| Barbearia (`barber`) | Corte, Barba, Corte e barba, Barboterapia, Sobrancelha (Cadeira; no equipment kind) | A shared chair |
| Pet shop (`pet`) | Banho (Banheira), Banho e tosa (2 stages), Tosa higiênica (Mesa de tosa), Banho com hidratação (Banheira) | A bathtub or grooming table may limit concurrent bookings |
| Clínica médica (`clinic`) | Consulta, Retorno (Consultório), Eletrocardiograma (+ Eletrocardiógrafo), Ultrassonografia (+ Aparelho de ultrassom), both in Consultório or Sala de procedimentos | Salas, and the one ECG or ultrasound machine |
| Odontologia (`dentist`) | Avaliação inicial (Raio-X), Limpeza, Radiografia panorâmica (Sala de raio-X + Raio-X), Clareamento, Tratamento de canal (Consultório) | A shared X-ray room |
| Estética e spa (`spa`) | Massagem, Limpeza de pele, Tratamento completo (3 stages), Drenagem linfática, Depilação a luz pulsada (Cabine de estética + Luz pulsada) | Which stage needs a therapist or a sala; the one pulsed-light device |
| Advocacia (`law`) | Consulta inicial presencial (Sala de reunião), Consulta online (no sala), Assinatura de contrato e procuração (Sala de reunião) | A meeting room may be shared by several lawyers |
| Unhas e sobrancelha (`nails`) | Esmaltação em gel, Alongamento em gel (Bancada, Cabine UV/LED), Manicure, Manutenção de alongamento (Bancada), Pedicure (Cadeira de pedicure) | Most have their own cabin: the common answer is Não |
| Tatuagem e piercing (`tattoo`) | Sessão de tatuagem, Tatuagem pequena, Piercing (Cabine de tatuagem ou Maca; Máquina de tatuagem on the tattoos). No stages | Cabine and Maca are alternatives |
| Fotografia (`photo`) | Ensaio, Sessão de produto, Ensaio newborn, Ensaio gestante (Estúdio) | Lighting is included in the studio; no equipment kind |
| Oficina e auto center (`garage`) | Troca de óleo, Revisão geral, Troca de pastilhas (Elevador), Alinhamento (Elevador, Alinhador), Balanceamento (Balanceadora, no sala) | A lift or an aligner |
| Veterinária (`vet`) | Consulta, Vacinação (Consultório), Cirurgia (Sala de cirurgia), Ultrassom (Consultório + Ultrassom), Radiografia (Sala de radiologia) | A shared consultório, surgery or X-ray room |
| Aluguel de espaço ou quadra (`rental`), Coworking e salas (`cowork`) | Quadra (1 hora), Salão de festas (4 horas, + Churrasqueira) / Sala de reunião (1 hora, meio período, dia inteiro), Sala de treinamento (meio período) | **Resource-only** ("Só a sala ou equipamento") is preselected; no invented professional. Open desks that serve several people at once are not covered (a room's `maxCapacity`) |
| Outro (`other`) | A blank service card | Ask what limits concurrent appointments. No suggestions. A search with no match offers Outro |

One category only. A second or combined category was tried and removed. Classes and groups are not mentioned in onboarding. The [original presets](../multivertical-booking/multivertical-booking_ONBOARDING_PRESETS.md) (historical; the wording "preset" is kept only for that document) are starting examples. Keep appointment presets A/B/C/G traceable and do not expose D/E/F here.

## The who default per category

(owner decision D1 for the space option; the other defaults are recommended — confirm at story discovery.) The default only preselects the first answer of the Serviços step ("Como funciona o seu atendimento?"); the manager can always change it, and **any** category may choose "Só a sala ou equipamento".

| `who` default | Categories | Preselected option |
| ------------- | ---------- | ------------------ |
| `space` | `rental` (Aluguel de espaço ou quadra), `cowork` (Coworking e salas) | "Só a sala ou equipamento" (the JSON does not carry `who`; it lives in the prototype's `CATS`) |
| `solo` | every other category, including `other` | "Só eu", unless the manager says "Uma equipe" |

A team is never the default: the manager chooses it, and the roster of existing people appears only then.

**Naming (owner decision, 2026-12-18).** The product's ROOM type is "Sala" (Recursos); "Local" is the LOCATION type and is not used for rooms. The wizard therefore says "sala" everywhere, resource-only included. Kind names (Box, Cadeira, Quadra, Estúdio) stay category examples.

## Pages of the Serviços step

(2026-12-18, prototype `manager-02-quick-start.html` is the source of truth.) Sub-pages:
- Solo: who → services.
- Team: who → rooms ("Alguma sala limita a agenda?") → equip ("Algum equipamento limita a agenda?") → services.
- Resource-only: who → limits ("O que o cliente reserva?") → services. The limits page requires at least one sala ("Adicione pelo menos uma sala que o cliente reserva."); the per-service check ("Marque a sala em que ... acontece") moves to the services page, and a service with no sala in its `uses` is valid.

Rules of each rooms and equip page: Não/Sim with nothing preselected; "fill only if it limits appointments"; a category example; "Responda Não se cada profissional tem o seu". Sim reveals tap-to-add chips (the category's kinds, with unit counts) and "Ou digite outro". The old combined "Você precisa de salas ou equipamentos?" page and the "do you share?" gate are gone.

"Seu cliente escolhe o profissional?" is asked once on the team page and applies to every service. In "Mais opções" each service has per-kind checkboxes with unit counts, always shown for rooms and equipment; eligibility is by kind, not by unit. Only staff keeps "Todos, por padrão / Escolher quais". The "Quem escolhe a sala/o equipamento?" radios appear only in resource-only mode. The service row reads "Usa, além do profissional: X e Y" or "Usa só o profissional"; a listed kind that no service uses raises an "Atenção" warning. The last-step review lists, per service, what it uses and its stages, and says "O cliente reserva a sala" for resource-only.

## What a suggested service uses

(Added 2026-12-18, recommended: confirm at story discovery.) Each suggested service lists the kinds it normally occupies, by the same names as the category's sala and equipment examples: garage "Troca de óleo" uses *Elevador*; "Alinhamento" uses *Elevador* and *Alinhador*; "Balanceamento" uses only *Balanceadora* (no sala); salon "Coloração" uses *Cadeira* and *Lavatório*; law "Consulta online" uses nothing but the professional. `uses.room` kinds are **alternatives** (tattoo "Cabine de tatuagem ou Maca": the service uses one of them); `uses.equip` lists what the service needs. A kind named here must exist in the category's examples (a package test checks it; the JSON currently passes).

How the wizard uses it: nothing is created from `uses` alone, and the catalogue never says whether a team shares anything (that is the manager's answer). When a team answers Sim to rooms or equipment and taps a kind, the kind goes to every service, narrowed only where `uses` lists it for specific services. A kind the catalogue does not list, or one the manager types, goes to every service. Outro and any service the manager adds have no `uses`: a kind the team adds goes to every service. In resource-only mode, salas go to every service and equipment to none (the manager adds it in "Mais opções"). A catalogue release never changes a draft (see the pinning rule): the resolved `uses` is pinned with the suggestions.

Why not ask per service: it exposed the model (kinds, switches, pools) to every manager. Why not skip resources and fix later: a team that omits a shared chair or basin over-books, so the question cannot be deferred, only made cheaper: two short questions that say to answer only if the thing limits appointments. The `uses` values in the prototype are illustrative guesses, not reviewed, and need confirming with real managers.

## The reviewed suggestions file

(2026-12-18, draft.) The suggested services, the rooms and equipment they use and the staged variants are in [smart-onboarding_CATALOGUE.json](smart-onboarding_CATALOGUE.json), the source of truth for the prototype. `prototype/catalogue.js` is generated from it (a static prototype opened from `file://` cannot fetch a file), so edit the JSON and regenerate. The JSON owns services, `uses`, `stages`, the sala and equipment kinds, synonyms and some copy; the `who` default, icon, buffer, recommended template and most copy stay in the prototype's `CATS`, whose leftover `spaces`, `gear` and `services` are dead data overridden by the JSON. Each category and service carries a confidence mark (✓ supported by a public source, ~ judgment to confirm with an owner of that business) and its sources; no entry has been reviewed by a business owner yet.

What the research changed (a handful of public sources, mostly Sebrae guides, supplier blogs and city health-department documents; none ranks services or says what is shared in practice):
- **Few and relevant.** Two or three services per category, only the rooms and equipment that could plausibly make a second client wait.
- **Cowork:** the open desk ("Estação de trabalho") is out, since it serves several people at once (out of scope above); the call booth was not found in Brazilian coworkings.
- **Tattoo:** laser removal is out (a clinic service, not standard in studios). The machine is needed by a session; whether it limits the agenda is the manager's answer.
- **Garage:** alignment needs a lift, ramp or pit **plus** the aligner; balancing is a separate service with its own machine.
- **Nails:** both gel services need the UV/LED cabin; most nail techs have their own, so the common answer is Não.
- **Staged variants** (Coloração, Banho e tosa, Tratamento completo) are in the file and wired into the prototype. A stage that frees the professional (`staff: false`, such as the colour pause) still has to hold a room or equipment, because `ServiceLeg` rejects a stage with no resource requirement; so such a variant only applies when the manager has that room or equipment, and otherwise the service stays one block. The prototype applies a variant only for a team that has listed at least one room or equipment a stage uses, and a manager who changes the structure by hand (Sim, Não, add or remove a stage) is never overridden. A solo manager, or a team whose people each have their own, sees one block.

## How the expanded list was researched and checked

(2026-12-21.) The list grew from 34 to 64 suggested services (up to 5 per category), with up to 4 room kinds and 4 equipment kinds. Method: four research passes found candidates with a page they had opened and a quote for each; four independent checkers then re-fetched the raw page text of every cited page (not a summary) and judged each item. Only items that survived were added.
- **✓ means a checker found the name or duration on a page.** The duration of one shop (a Booksy or Fresha listing) is a data point, not a standard, so those durations stay a typical value inside a range stated in the item's note. Whether a room or machine really limits the agenda is always the manager's answer.
- **~ means plausible for the industry but not confirmed by a page**, with the reason in the item's `note`.
- **Dropped after checking:** panoramic X-ray as a second equipment kind (it duplicated the existing Raio-X), Desmontadora de pneus and Scanner (blocked sources, no service used them), Sauna ou ofurô and Camarim (no service used them; the camarim source was Portuguese), Sala de exames (no evidence, overlapped Sala de procedimentos), Retoque de tatuagem (no source at all), the legal "Reunião de acompanhamento" (quote did not support it), Chácara ou espaço de eventos (source blocked, duplicated Salão de festas), and the separate Quadra de areia and Quadra de society (they would overlap the generic Quadra chip).
- **Sources blocked or down during the check:** WeWork, Casamentos, ClassPass, Cronoshare, Petz and some Loja do Mecânico pages. Newborn and gestante durations stay ~ for that reason.
- **Rule kept:** an added room or equipment kind must be used by at least one service, or the services page would warn "usado por nenhum serviço".
- **Open:** every entry still needs a review by a real owner of that business.
- **Open, new since TD72 Story 4:** a service may now use several equipment kinds (each its own labelled requirement), so categories such as photo (lighting kit, camera) could get equipment suggestions. Each new kind needs the same research and independent check before it is added; none is added yet.

## Resource-only service shape

A service created in "Só a sala ou equipamento" mode has this shape. Nothing here changes for `rental` and `cowork` except that the option is preselected.

| Aspect | Rule |
| ------ | ---- |
| Requirements | One ROOM requirement (the sala), optionally one labelled EQUIPMENT requirement per equipment kind (TD72 Story 4) (by default salas go to every service and equipment to none; the manager adds equipment in "Mais opções"). **No STAFF requirement is written** |
| Eligible pool | The sala units the service may use (and equipment, if any). At least one sala must exist; an empty pool blocks the limits page |
| Capacity | The number of eligible sala units; tenant hours apply |
| Who picks | The manager chooses per service ("Quem escolhe a sala?", shown when the service has more than one unit): the customer chooses the sala, or the system assigns one |
| Duration | Positive whole minutes with no maximum (an all-day rental needs 1440) |
| Not covered | Several people sharing one sala at once (`maxCapacity`); handled outside onboarding |

Verify at story discovery (Wave 0 spike): a booking of a service with no STAFF requirement completes end to end. The domain evidence so far is that `assertResourceRequirementsAvailable` ([resource-requirement-availability.ts](../../../apps/backend/src/contexts/booking/domain/resource-requirement-availability.ts)) does not require a STAFF type.

## Staged services by category

(owner decision D2.) A catalogue entry may offer a staged variant **only where the business really has stages**, and "Não, uma etapa só" stays the default everywhere else; the manager decides.

Rules that apply to every staged service:
- At least 2 stages (`Service.setLegs` throws below 2); the total duration is computed (stages plus transitions), never typed.
- Every stage has its own Profissional, Sala and Equipamento (nothing is inherited at run time). A stage is pre-filled once, when it is created, from the catalogue stage's `uses` and `staff` flag, as a starting point ("Sugestão do segmento").
- A stage needs at least one requirement (`ServiceLeg`). A stage that frees the professional (`staff: false`, such as the colour pause) must therefore hold a sala or equipment.
- The catalogue variant applies only for a team that has listed at least one sala or equipment kind a stage uses; a solo manager, or a team that answered Não to rooms and equipment, sees one block. A manager who changes the structure by hand is never overridden.
- A stage may carry several requirements of one resource type (up to 4, each labelled; TD72 Story 4). Staged services are system-assigned. Stage continuity (the same therapist throughout) and larger pools are handled in Serviços → Recursos.

Catalogue content (durations and needs are judgment (~) to confirm with real owners; all transitions are 0):

| Category | Staged service | Stage | Min | Prof. | Sala | Equip. |
| -------- | -------------- | ----- | --- | ----- | ---- | ------ |
| `salon` | Coloração (100 min) | Aplicação | 30 | yes | Cadeira | no |
| `salon` | | Pausa | 40 | no | Cadeira | no |
| `salon` | | Lavagem e finalização | 30 | yes | Cadeira | Lavatório |
| `pet` | Banho e tosa (90 min) | Banho | 45 | yes | no | Banheira |
| `pet` | | Tosa | 45 | yes | Mesa de tosa | no |
| `spa` | Tratamento completo (110 min) | Esfoliação | 30 | yes | Sala de massagem | no |
| `spa` | | Envoltório e descanso | 20 | no | Sala de massagem | no |
| `spa` | | Massagem | 60 | yes | Sala de massagem | no |

Only `salon`, `pet` and `spa` offer a staged variant. Every other category keeps "Não, uma etapa só" as the default, and the "Esse serviço tem etapas, como ...?" question still shows the category's stage example. The four-stage spa of the Casa Íris case ([SCENARIOS S5](smart-onboarding_SCENARIOS.md#s5-a-spa-with-a-multi-stage-experience)) is a manual edit of the pre-filled 3-stage variant, and the earlier workshop spa with sauna, massage and facial remains a valid example of a shared device per stage.

## Pinning rule

(recommended, D18 — confirm at story discovery.) A draft stores the **resolved** suggestions it was given (service names, durations in minutes and category copy) at the moment the manager chooses the category, together with the `catalogue_version` it came from. A later catalogue release never changes or breaks an existing draft; only a manager who starts a new draft sees the new suggestions. A live tenant is never touched: no catalogue release edits a tenant's business data.

**Demand.** The catalogue search stores no free-text term until a review process and a retention policy exist. It counts only matched versus unmatched searches (no tenant link, see the retention proposals in [DATA_MODEL](smart-onboarding_DATA_MODEL.md)). The earlier idea of recording the searched text is superseded.

## Extension test

A developer adds three types that do not exist yet (for example personal trainer, tutor, driving instructor) as two files each, runs the package tests and previews the solo, team and (for a sala) resource-only routes. It should take about 15 minutes. A type that needs more means the catalogue shape is missing something.

Steps the test checks:
1. Add the definition file and the `copy/pt-BR` and `copy/en` files; the build check fails if a key is missing in one locale. Declare what each suggested service uses (`uses`); this is the part that makes the 15-minute target harder, so time it.
2. Set the `who` default and, only if the business really has stages, a `stages` example.
3. Run the package tests (no price, no executable content, durations positive) and open the wizard preview for the new key.
4. Change a suggested consultation duration and verify: a new manager gets the new suggestion, an in-progress draft keeps its pinned suggestions, a live tenant keeps its own duration.

Open: who reviews translations, and what happens when a recommended template is retired while a manager is editing.
