# Onboarding category catalogue

[Smart onboarding](smart-onboarding.md) · Working proposal · updated 2026-12-16

**Revised 2026-12-16.** The catalogue ships as a versioned package, not as an operator-edited database. The earlier operator workflow (draft, preview, publish, retire) is dropped. Adding a business type is a reviewed change plus a deploy. A Platform port hides the source, so a database-backed catalogue stays possible later without changing consumers.

## What the catalogue holds

One definition per business type, in the shape of `packages/hotsite-templates` (a definition file plus `copy/pt-BR` and `copy/en`, with a build-time check that both locales carry the same keys). It has no images, so there is no asset sync.

| Field | Content |
| ----- | ------- |
| Stable key | `wash`, `salon`, `pet`, `clinic`, `spa`, `law`, `nails`, `tattoo`, `photo`, `rental`, `garage`, `vet`, `cowork` and `other` |
| Names and synonyms | Localized label and search words (accent-insensitive, no model call): “manicure” finds nails and eyebrows, “tatuador” finds tattoo and piercing, “quadra” finds space rental |
| Icon | An allowlisted key |
| Suggested services | Stable ids, localized names and positive durations. **No price** |
| Per-category question content | Space and equipment kinds, the example and “why” sentences under each question, a stage example, a buffer example and the suggested buffer. Empty for Outro, which still gets the same generic questions |
| Recommended template | A key of the six real hotsite templates, shown only as a badge, never preselected |
| Default site copy | Hero, about and how-it-works text used when drafting is skipped or fails |

Forbidden in a definition: executable code, arbitrary API paths, cycles, a price, a reference to classes or sessions (not in scope until M24 ships them).

## Editing boundaries

| Owner | Can change | Example |
| ----- | ---------- | ------- |
| Developer, through a reviewed change | The catalogue entries, copy and synonyms; new field types, answer meanings, scheduling rules and operations | Add “Advocacia” as two files and a test |
| Tenant manager | Actual services, prices, schedules, eligible people and spaces, presentation and publishing | Offer consultations only on Wednesdays |

Separate industry, operations and appearance. A solo lawyer and a large practice share a service catalogue while seeing different staffing questions. A visual style never changes availability.

## Business types to test

| Category | Starting suggestions | Branch that changes the journey |
| -------- | -------------------- | ------------------------------- |
| Lava-rápido (wash) | Simple wash, detailed wash | A bay or equipment may limit concurrent work |
| Salão ou barbearia | Haircut, beard, coloring | With a team, a chair or washbasin only as examples under the generic questions |
| Pet shop | Bath, grooming, combined appointment | A specialized station may limit concurrent bookings |
| Clínica | Consultation, return visit, procedure | Rooms and professionals together |
| Estética e spa | Massage, facial, multi-stage treatment | Ask which stages need a therapist, room or device |
| Advocacia | Initial consultation, contract review | A meeting room may be shared by several lawyers |
| Unhas e sobrancelha, Tatuagem e piercing, Fotografia, Oficina e auto center, Veterinária | Services of the type | Space or equipment as generic examples |
| Aluguel de espaço ou quadra, Coworking e salas | Hourly or daily use | A space-only booking with no invented professional. Open desks that serve several people at once are not covered (a room's `maxCapacity`) |
| Outro | A blank service card | Ask what limits concurrent appointments. No suggestions. A search with no match offers Outro and is counted as demand |

One category only. A second or combined category was tried and removed. Classes and groups are not mentioned in onboarding. The [original presets](../multivertical-booking/multivertical-booking_ONBOARDING_PRESETS.md) are starting examples. Keep appointment presets A/B/C/G traceable and do not expose D/E/F here.

## Extension test

A developer adds three types that do not exist yet (for example manicure, photographer, personal trainer) as two files each, runs the package tests and previews solo and team routes. It should take about 15 minutes. A type that needs more means the catalogue shape is missing something. Then change the suggested consultation duration and verify that a new manager gets the new suggestion, an in-progress manager keeps confirmed answers and a live tenant keeps its own duration. No catalogue release edits a tenant's business data.

Open: who reviews translations, and what happens when a recommended template is retired while a manager is editing.
