# Business diagnostics — Discovery

**Status** · Initial brief · 2026-12-14 · Pre-canonical · [Discovery priorities](../proprity.md)

## Outcome

A manager asking “Por que sábado aparece indisponível?” can identify the limiting condition and decide whether any change is warranted. A full schedule can be a healthy business.

## Historical questions & decisions

- 2026-12-14 — Where should explanations come from? Use deterministic evidence from the owning business rules. Dashboard and support can use it independently of AI.
- 2026-12-14 — How much belongs in onboarding? First-run checks stay with [smart onboarding](../smart-onboarding/smart-onboarding.md). Investigate recurring and date-specific problems here.

## First investigation

Trace [GetAvailability](../../../apps/backend/src/contexts/booking/application/use-cases/get-availability.use-case.ts) and [resource requirements](../../../apps/backend/src/contexts/booking/domain/resource-requirement-availability.ts) for a 90-minute service. Compare two separate 60-minute gaps with one contiguous 90-minute gap. Repeat with an incompatible free resource and a closed day.

| Observation | Useful answer | Next action |
|---|---|---|
| Outside the booking window | Explain the applicable date rule in tenant time | View policy |
| No compatible resource configured | Identify the unmet requirement | Review service |
| Compatible resources fully occupied | Explain the lack of a suitable interval | Try another date |
| Evidence incomplete or stale | State what could not be verified | Refresh or contact support |

## Design questions

- Where does the engine first discard the evidence needed for an explanation? Can it expose reason codes on demand without duplicating availability calculations or slowing public searches?
- How should several simultaneous blockers be ordered? Include the service, requested interval, time of evaluation and safe supporting facts. Avoid exposing other customers' details.
- Can a manager reproduce the result after changing configuration? Recheck current availability before suggesting success. A diagnostic read never reserves a slot.
- Which additional questions recur around publication, feature access, booking state or notification delivery? Expand only after observing demand.

Validate reasons against the actual booking decision on the same fixtures. Measure correct explanations and successful next actions. Defer automatic fixes and broad background monitoring.
