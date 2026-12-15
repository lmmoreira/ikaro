# Operator-managed onboarding presets

[Smart onboarding](smart-onboarding.md) · Working proposal · 2026-12-14

An Ikaro operator should be able to add a law firm or pet shop using existing interactions without deploying software. A tenant manager should be able to ignore every suggestion that does not fit their business.

## Editing boundaries

| Owner          | Can change                                                                                                                 | Example                                                            |
| -------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Ikaro operator | Category, localized names and synonyms, suggested services and durations, supported question groups, recommended templates | Duplicate a professional-services preset and adapt it to law firms |
| Tenant manager | Actual services, prices, schedules, eligible people and spaces, presentation and publishing                                | Offer consultations only on Wednesdays                             |
| Developer      | New field types, answer semantics, scheduling rules, validation, permissions and operations                                | Add a new resource allocation capability                           |

Per-category question content is catalog content, so an operator edits it without a deployment: the space and equipment kinds the category suggests, the example sentence and the “why” sentence under each question, a stage example, a buffer example and the default buffer. A category may leave them empty (Outro), in which case the questions stay generic with no suggestions. The questions themselves, their meaning and their validation stay with developers. Content must read as an example, never as an assumption that the business has it.

Separate industry, operations and appearance. A solo lawyer and a large practice can share a service catalog while seeing different staffing questions. A visual style never changes availability.

## Proposed operator workflow

Use the existing [owner-only platform area](../../../apps/web/app/dashboard/platform/layout.tsx) as the entry point. Enforce ownership in the backend.

1. Create or duplicate a draft. Choose a stable identifier, labels and search synonyms in pt-BR and English. Select an existing icon.
2. Add editable examples. Supply editable durations. Leave every new price blank and require the manager to enter a positive value before application.
3. Select supported blocks and allowed conditions. Preview a solo route, a team route and the generic fallback. Show why a question appears.
4. Check missing translations, invalid references, duplicate IDs, unreachable required answers, dependency cycles and unavailable templates. Reject publication with a link to the offending block.
5. Publish a version. New setups use it. Existing businesses retain their configuration. Archive old versions for new selection while preserving active drafts.

## Example configurations to test

| Category | Starting suggestions                         | Branch that changes the journey                     |
| -------- | -------------------------------------------- | --------------------------------------------------- |
| Law firm | Initial consultation, contract review        | A meeting room may be shared by several lawyers     |
| Pet shop | Bath, grooming, combined appointment         | A specialized station may limit concurrent bookings |
| Spa      | Massage, facial, multi-stage treatment       | Ask which stages need a therapist, room or device   |
| Other    | Blank service card and manual category label | Ask what limits concurrent appointments             |
| Barbershop or salon | Haircut, beard, coloring            | With a team, ask about a chair or washbasin only as examples under the generic space and equipment questions |

The [original presets](../multivertical-booking/multivertical-booking_ONBOARDING_PRESETS.md) are starting examples. Keep appointment presets A/B/C/G traceable. Do not expose class or session options D/E/F in this scope.

## Extension test

Ask an operator to create “Advocacia”, preview both staffing paths and publish. Then change the suggested consultation duration. Verify a new manager gets the new suggestion, an in-progress manager retains confirmed answers and a live tenant keeps its own duration. No catalog operation may edit a tenant's business data.

Open decisions include who reviews translations, which question wording can be customized, and how to retire a template while a manager is editing it. Exclude arbitrary scripts and a general workflow designer.
