# Product simplification — Discovery

**Status** · Initial brief · 2026-12-14 · Pre-canonical · [Discovery priorities](../proprity.md)

## Outcome

A manager who completed [onboarding](../smart-onboarding/smart-onboarding.md) can change how their business operates without relearning Ikaro's resource model. Start with the first changes owners make after going live.

## Historical questions & decisions

- 2026-12-14 — Should setup choices permanently determine dashboard complexity? Keep advanced controls reachable as the business evolves.
- 2026-12-14 — Should routine edits require AI? Use guided actions, clear labels and relevant defaults.

## Proposed tasks to observe

| Task | First question | Successful result |
|---|---|---|
| Add a service | Who can perform it? | Eligible times appear without changing unrelated services |
| Hire a second professional | Which services and hours apply? | The new capacity is intentional and account access is a separate decision |
| Add a shared device | Which treatments need it? | The owner understands what now limits simultaneous bookings |
| Refresh the website | What do you want to change? | Preview and undo preserve unrelated edits before publication |

Walk through the [sidebar](../../../apps/web/shells/dashboard/components/Sidebar.tsx), [service fields](../../../apps/web/features/booking/components/dashboard/services/ServiceFormFields.tsx) and [template application flow](../../../apps/web/features/platform/components/hotsite/useHotsiteTemplateApplication.ts). Compare a quick action inside the existing screen with a guided sequence. Keep the shorter path when both work.

## Boundaries and open questions

- First setup belongs to onboarding. Reuse its questions for later edits without rerunning bootstrap.
- Which technical terms actually cause hesitation? Test “Quem atende?” and “O que você precisa para realizar este serviço?” with solo and team managers.
- How can users find advanced settings without navigation moving unexpectedly? Keep permissions and feature access under existing enforcement.
- What if an edit affects future appointments, another manager saved first or the user abandons halfway? Identify existing protections before proposing new ones.

Prioritize observed failures by frequency and consequences. Compare unaided completion, corrections and time on the same tasks before and after each change. Defer a dashboard-wide redesign until evidence supports it.
