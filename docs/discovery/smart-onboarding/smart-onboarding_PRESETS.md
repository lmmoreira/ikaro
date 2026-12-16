# Onboarding category catalogue

[Smart onboarding](smart-onboarding.md) · Working proposal · updated 2026-12-16

**What this answers.** What a business type ("category") contributes to the guided setup: which fields a catalogue entry holds, what each category suggests, which entries default to a team, a solo person or a space, which categories show staged services, how a draft is protected from catalogue releases, and how a developer adds a type. **Read it when** you change or add a catalogue entry, or need the data behind a UX question ([UX](smart-onboarding_UX.md)). The acceptance test for each business is in [SCENARIOS](smart-onboarding_SCENARIOS.md).

**Wording.** Current-scope text says "catalogue entry" or "category default copy". The word "preset" appears only in lines marked superseded or historical (the old multivertical presets A/B/C/G, linked below).

**Revised 2026-12-16.** The catalogue ships as a versioned package, not as an operator-edited database. The earlier operator workflow (draft, preview, publish, retire) is dropped. Adding a business type is a reviewed change plus a deploy. A Platform port hides the source, so a database-backed catalogue stays possible later without changing consumers.

## Contents

- [What the catalogue holds](#what-the-catalogue-holds)
- [Editing boundaries](#editing-boundaries)
- [Business types to test](#business-types-to-test)
- [The who default per category](#the-who-default-per-category)
- [Resource-only service shape](#resource-only-service-shape)
- [Staged services by category](#staged-services-by-category)
- [Pinning rule](#pinning-rule)
- [Extension test](#extension-test)

## What the catalogue holds

One definition per business type, in the shape of `packages/hotsite-templates` (a definition file plus `copy/pt-BR` and `copy/en`, with a build-time check that both locales carry the same keys). It has no images, so there is no asset sync.

| Field | Content |
| ----- | ------- |
| Stable key | `wash`, `salon`, `pet`, `clinic`, `spa`, `law`, `nails`, `tattoo`, `photo`, `rental`, `garage`, `vet`, `cowork` and `other` |
| Names and synonyms | Localized label and search words (accent-insensitive, no model call): "manicure" finds nails and eyebrows, "tatuador" finds tattoo and piercing, "quadra" finds space rental |
| Icon | An allowlisted key |
| `who` default | `solo`, `team` or `space`: which "Quem atende?" option is preselected (see [below](#the-who-default-per-category)) |
| Suggested services | Stable ids, localized names and positive durations. **No price.** Optionally a `stages` list for a service that usually has stages (see [below](#staged-services-by-category)) |
| Per-category question content | Space and equipment kinds, the example and "why" sentences under each question, a stage example for the "Esse serviço tem etapas, como ...?" question, a buffer example and the suggested buffer. Empty for Outro, which still gets the same generic questions |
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

| Category | Starting suggestions | Branch that changes the journey |
| -------- | -------------------- | ------------------------------- |
| Lava-rápido (`wash`) | Simple wash, detailed wash, combo wash (with stages) | A bay or equipment may limit concurrent work |
| Salão ou barbearia (`salon`) | Haircut, beard, coloring | With a team, a chair or washbasin only as examples under the generic questions |
| Pet shop (`pet`) | Bath, grooming, combined appointment | A specialized station may limit concurrent bookings |
| Clínica (`clinic`) | Consultation, return visit, procedure, first consultation (with stages) | Rooms and professionals together |
| Estética e spa (`spa`) | Massage, facial, multi-stage treatment | Ask which stages need a therapist, room or device |
| Advocacia (`law`) | Initial consultation, contract review | A meeting room may be shared by several lawyers |
| Unhas e sobrancelha, Tatuagem e piercing (tattoo session with stages), Fotografia, Oficina e auto center, Veterinária | Services of the type | Space or equipment as generic examples |
| Aluguel de espaço ou quadra (`rental`), Coworking e salas (`cowork`) | Hourly or daily use | **Resource-only** ("Só o espaço ou equipamento") is preselected; no invented professional. Open desks that serve several people at once are not covered (a room's `maxCapacity`) |
| Outro (`other`) | A blank service card | Ask what limits concurrent appointments. No suggestions. A search with no match offers Outro |

One category only. A second or combined category was tried and removed. Classes and groups are not mentioned in onboarding. The [original presets](../multivertical-booking/multivertical-booking_ONBOARDING_PRESETS.md) (historical; the wording "preset" is kept only for that document) are starting examples. Keep appointment presets A/B/C/G traceable and do not expose D/E/F here.

## The who default per category

(owner decision D1 for the space option; the other defaults are recommended — confirm at story discovery.) The default only preselects the first answer of the Serviços step ("Quem atende?"); the manager can always change it, and **any** category may choose "Só o espaço ou equipamento".

| `who` default | Categories | Preselected option |
| ------------- | ---------- | ------------------ |
| `space` | `rental` (Aluguel de espaço ou quadra), `cowork` (Coworking e salas) | "Só o espaço ou equipamento" |
| `solo` | every other category, including `other` | "Só eu", unless the manager says "Uma equipe" |

A team is never the default: the manager chooses it, and the roster of existing people appears only then.

## Resource-only service shape

A service created in "Só o espaço ou equipamento" mode has this shape. Nothing here changes for `rental` and `cowork` except that the option is preselected.

| Aspect | Rule |
| ------ | ---- |
| Requirements | One ROOM requirement (the space), optionally one EQUIPMENT requirement. **No STAFF requirement is written** |
| Eligible pool | The space units the service may use (and equipment, if any). At least one space unit must exist; an empty pool blocks the step |
| Capacity | The number of eligible space units; tenant hours apply |
| Who picks | The manager chooses per service: the customer chooses the space, or the system assigns one |
| Duration | Positive whole minutes with no maximum (an all-day rental needs 1440) |
| Not covered | Several people sharing one space at once (`maxCapacity`); handled outside onboarding |

Verify at story discovery (Wave 0 spike): a booking of a service with no STAFF requirement completes end to end. The domain evidence so far is that `assertResourceRequirementsAvailable` ([resource-requirement-availability.ts](../../../apps/backend/src/contexts/booking/domain/resource-requirement-availability.ts)) does not require a STAFF type.

## Staged services by category

(owner decision D2.) A catalogue entry may offer a staged example **only where the business really has stages**; no other category shows one, and "Não, uma etapa só" stays the default everywhere. The question shows the category's stage example ("Esse serviço tem etapas, como ...?"); the manager decides.

Rules that apply to every staged service:
- At least 2 stages (`Service.setLegs` throws below 2); the total duration is computed (stages plus transitions), never typed.
- Every stage has its own Profissional, Espaço and Equipamento (nothing is inherited at run time). A stage is pre-filled from the service once, when it is created, as a starting point.
- At most one requirement per resource type per stage. Staged services are system-assigned. Stage continuity (the same therapist throughout) and larger pools are handled in Serviços → Recursos.

Illustrative content (durations and needs are examples to confirm with real managers; "Prof." = professional, "Esp." = space, "Equip." = equipment):

| Category | Staged service | Stage | Min | Transition after | Prof. | Esp. | Equip. |
| -------- | -------------- | ----- | --- | ---------------- | ----- | ---- | ------ |
| `spa` | Tratamento completo (Casa Íris scenario) | Preparação | 15 | 5 | assistente | sala | no |
| `spa` | | Tratamento | 60 | 5 | terapeuta | sala | no |
| `spa` | | Descanso | 15 | 5 | no | sala | no |
| `spa` | | Finalização | 15 | none | terapeuta | sala | no |
| `clinic` | Primeira consulta | Triagem | 15 | 0 | enfermagem | consultório | no |
| `clinic` | | Consulta | 30 | none | médico | consultório | no |
| `wash` | Lavagem combo | Lavagem | 30 | 0 | lavador | box | no |
| `wash` | | Secagem e acabamento | 20 | none | lavador | box | no |
| `tattoo` | Sessão de tatuagem | Preparação e estêncil | 30 | 10 | tatuador | estúdio | no |
| `tattoo` | | Tatuagem | 120 | none | tatuador | estúdio | no |

The spa example totals 120 minutes (105 of stages plus 3 transitions of 5). Categories not listed here (for example `salon`, `law`, `rental`) show no stage example; `salon`'s "lavar e depois cortar" is only the wording of the question, not a suggested staged service. The earlier workshop table of a spa with sauna, massage and facial (see [SCENARIOS](smart-onboarding_SCENARIOS.md#s5-a-spa-with-a-multi-stage-experience)) remains a valid example of a shared device per stage.

## Pinning rule

(recommended, D18 — confirm at story discovery.) A draft stores the **resolved** suggestions it was given (service names, durations in minutes and category copy) at the moment the manager chooses the category, together with the `catalogue_version` it came from. A later catalogue release never changes or breaks an existing draft; only a manager who starts a new draft sees the new suggestions. A live tenant is never touched: no catalogue release edits a tenant's business data.

**Demand.** The catalogue search stores no free-text term until a review process and a retention policy exist. It counts only matched versus unmatched searches (no tenant link, see the retention proposals in [DATA_MODEL](smart-onboarding_DATA_MODEL.md)). The earlier idea of recording the searched text is superseded.

## Extension test

A developer adds three types that do not exist yet (for example personal trainer, tutor, driving instructor) as two files each, runs the package tests and previews the solo, team and (for a space) resource-only routes. It should take about 15 minutes. A type that needs more means the catalogue shape is missing something.

Steps the test checks:
1. Add the definition file and the `copy/pt-BR` and `copy/en` files; the build check fails if a key is missing in one locale.
2. Set the `who` default and, only if the business really has stages, a `stages` example.
3. Run the package tests (no price, no executable content, durations positive) and open the wizard preview for the new key.
4. Change a suggested consultation duration and verify: a new manager gets the new suggestion, an in-progress draft keeps its pinned suggestions, a live tenant keeps its own duration.

Open: who reviews translations, and what happens when a recommended template is retired while a manager is editing.
