# Business scenarios for guided setup

[Smart onboarding](smart-onboarding.md) · Workshop cases · 2026-12-14

All times, prices and people below are examples. Test whether owners can predict what a customer will be able to book before they apply the setup.

## A one-person car wash

**Owner statement** — “Trabalho sozinho. Tenho dois boxes, mas só consigo lavar um carro por vez.”

1. Reuse the signup identity. Ask how many cars can actually be served simultaneously. Two bays do not establish two concurrent appointments.
2. Offer simple wash (30 minutes) and full wash (60 minutes). Ask for prices and whether preparation or cleanup needs extra time. [Preset A](../multivertical-booking/multivertical-booking_ONBOARDING_PRESETS.md) proposes a 30-minute buffer. Show its effect before accepting it.
3. Confirm hours and booking approval. Show one shared constraint across services. Skip staff selection and specialty matrices.
4. Review the proposed single-location mapping against existing tenant resources. Verify both services contend for the same capacity. Never create another location merely because setup resumed.
5. In a controlled example with zero buffer and an existing 09:00–10:00 full wash, a 09:30 simple wash must be unavailable. Test 10:00 with and without cleanup. Do not create that fixture in a customer's account.

**Change the answer** — A second worker joins. Ask whether both bays can serve every vehicle before recommending parallel work. Recheck existing commitments and show the changed capacity before applying.

## A spa with a multi-stage experience

**Owner statement** — “Tenho oito terapeutas, quatro salas de massagem, duas de estética e uma sauna. Nem todos fazem todos os tratamentos.”

Start with services, then ask about shared constraints. Apply common hours and eligibility in groups. Let the manager edit exceptions and review each resulting combination.

| Illustrative stage | Time        | Required during this stage                                      |
| ------------------ | ----------- | --------------------------------------------------------------- |
| Private sauna      | 09:00–09:30 | One exclusive sauna                                             |
| Massage            | 09:35–10:35 | One eligible therapist and one massage room                     |
| Facial             | 10:45–11:45 | One eligible specialist, one treatment room and a shared device |

The appointment spans 165 minutes including 5 and 10 minutes of transition time. Ask whether anyone or anything stays reserved during transitions. A gap alone does not establish that requirement.

The [stage editor](../../../apps/web/features/booking/components/dashboard/services/ServiceLegsPanel.tsx) supports staff, room and equipment per leg. The [service aggregate](../../../apps/backend/src/contexts/booking/domain/service.aggregate.ts) requires at least two legs and rejects conflicting custom duration. The [span calculation](../../../apps/backend/src/contexts/booking/domain/service-leg-span.ts) includes only gaps between stages.

Test an occupied device during the facial, a free but unqualified therapist and a missing room. Ask if the same therapist must follow the guest throughout. Verify continuity and gap occupancy before claiming support. If a constraint cannot be represented, preserve the draft and identify the gap. Only link to an advanced editor if it can actually express the requirement.

## A barbershop with a team

**Answers.** A team of three (the manager and two barbers). “Algum atendimento ocupa um espaço que só cabe um cliente por vez?” — Sim, with the category's suggestion “Cadeira”: two chairs. “Algum atendimento usa um equipamento que só serve um cliente por vez?” — Não.

**What follows.** Capacity is the smallest of three barbers and two chairs: two clients at once, limited by Cadeira. The box says so and that one more chair would allow three. Each service lists the eligible barbers and chairs.

**Variants.** A shop with no chair limit answers Não to both and is limited only by its barbers. A shop that also shares a washbasin answers Sim to the equipment question and adds it, as an example the category suggested, not an assumption. The same two questions apply to a law firm with a shared meeting room or a spa with a single device.

**Check.** A solo barber sees neither question and “one client at a time”. Switching from team to solo clears the chairs and equipment.

## Additional coverage

| Business          | Distinguishing question                           | Evidence of a correct setup                            |
| ----------------- | ------------------------------------------------- | ------------------------------------------------------ |
| Consultant        | Is a room needed?                                 | Solo path skips unnecessary space setup                |
| Hairdresser       | Can you serve another person during coloring?     | Only truly free periods are offered                    |
| Barbershop        | Can clients choose a barber?                      | Choice respects eligibility                            |
| Multi-bay wash    | Can every bay take a van?                         | A free small bay does not admit a van                  |
| Detailing         | Which jobs need the polisher?                     | Shared equipment limits only those jobs                |
| Salon             | Which professionals handle coloring?              | Bulk assignments retain individual exceptions          |
| Dental clinic     | Which procedures need a specialized chair?        | Both dentist and compatible room are available         |
| Massage therapist | Is the room shared with anyone else?              | Room constraints reflect actual use                    |
| Room rental       | Does the customer select a particular room?       | No artificial staff requirement                        |
| Photographer      | Is a camera kit shared?                           | Equipment conflicts affect the correct packages        |
| Pet shop          | Can bathing and grooming overlap?                 | Each stage reflects its required station               |
| Law firm          | Are in-person and remote consultations different? | Only in-person visits consume meeting rooms            |
| Unlisted business | What limits simultaneous work?                    | Manual service setup works without a matching category |

Record skipped questions, unsafe assumptions, corrections, unsupported constraints and whether the owner correctly predicts a sample booking. Run the two extremes first on both device sizes.
