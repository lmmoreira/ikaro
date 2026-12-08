# CUSTOMER — Form actions and unsaved changes (my-account)

**Actor(s):** CUSTOMER (`/[slug]/my-account/**`)
**Goal:** The customer account says the same things as the dashboard: the same secondary-button words, a guard only on the two screens where the customer types something, and a pane that holds only buttons, results, a live summary or a disabled-button reason.
**UCs covered:** none — a cross-cutting UI pattern (TD75). The rules and the dashboard screens are in `manager/form-actions.md`; this journey draws the customer-account kinds.
**Status:** ✅ Built — TD75 Stories 4, 6, 7 and 8 aligned the customer-account screens (prototypes drawn in TD75-S01, 2026-12-05; the pattern is in `docs/ENGINEERING_RULES_FRONTEND.md`).

## Flow

```mermaid
flowchart TD
    Conf["Confirmation page"] -->|"primary is a cancellation<br/>(Confirmar cancelamento, Cancelar aviso)"| V["Secondary = Voltar"]
    Conf -->|"any other primary<br/>(Encerrar recorrência)"| C["Secondary = Cancelar"]
    Step["Reschedule: only a date and a slot"] -->|"leave"| Vs["Voltar, selection discarded, no prompt"]
    Form["New recurring form / info-response form<br/>(typed text, files)"] -->|"Cancelar or topbar back, edited"| Dlg["DiscardChangesDialog"]
    Form -->|"nothing edited"| Out["Leaves at once"]
    Res["Result page"] --> Vr["Voltar… (plain navigation)"]
```

## Pages referenced

| Kind | Prototype | Real screen | Rule shown |
|---|---|---|---|
| Confirmation, cancelling primary | `01-booking-cancel-confirm.html` | `/my-account/bookings/[id]/cancel` | "Confirmar cancelamento" + Voltar; no caption in the pane |
| Confirmation, cancelling primary | `02-alert-cancel-confirm.html` | `/my-account/alerts/[id]/cancel` | "Cancelar aviso" + Voltar (was "Manter aviso") |
| Confirmation, other primary | `03-recurrence-end-confirm.html` | `/my-account/recurring-schedules/[id]/end` | "Encerrar recorrência" + Cancelar (was "Manter recorrência") |
| Step with nothing typed | `04-reschedule-step.html` | `/my-account/bookings/[id]/reschedule` | Voltar ao agendamento, no guard; live summary in the pane |
| Form, dirty | `05-new-recurring-dirty-dialog.html` | `/my-account/recurring-schedules/new` | Cancelar and the topbar back ask first |
| Form, dirty | `06-info-response-dirty-dialog.html` | `/my-account/bookings/[id]` (INFO_REQUESTED) | typed answer and photos are guarded |
| Result states | `07-recurring-result-states.html` | `/my-account/recurring-schedules/new` (CONFLICT, FAILURE) | result pages say Voltar, never Cancelar |
| Detail with a pane | `08-detail-pane-no-caption.html` | `/my-account/bookings/[id]` | buttons only, the deadline note lives in the page body |

## Open questions / gaps

- [x] The customer account's own navigation (tab nav, `+ Novo` menu, avatar menu) with unsaved edits asks with the same dialog (decided 2026-12-08, shipped by TD75 Story 8; logout keeps the browser prompt).
- [x] Reschedule with only a slot picked is a step: Voltar, no guard (decided 2026-12-05).
