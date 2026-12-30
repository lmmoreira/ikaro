# Form actions (customer account) — dev notes

> **Purpose:** the my-account kinds of the TD75 form-action rules (see `journeys/manager/prototypes/form-actions/dev-notes.md` for the full rule list and the dashboard screens). Uses `shared/customer-shell.css`, never `--ba-*`.

## Screen map

| File | Rule shown | Real screen (today) | Aligned by |
|---|---|---|---|
| `01-booking-cancel-confirm` | "Confirmar cancelamento" + "Voltar"; no caption in the pane | `CancelConfirmPage` via `ConfirmPage` | shipped (TD75 Story 4) |
| `02-alert-cancel-confirm` | "Cancelar aviso" + "Voltar" | `AvailabilityAlertCancelConfirm` | shipped (TD75 Story 4) |
| `03-recurrence-end-confirm` | "Encerrar recorrência" + "Cancelar" | `RecurringScheduleEndConfirm` | shipped (TD75 Story 4) |
| `04-reschedule-step` | step with only a pick: "Voltar ao agendamento", no guard; live summary and deadline reason in the pane | `CustomerReschedulePage` | shipped (labels), Story 6 (caption) |
| `05-new-recurring-dirty-dialog` | guarded form, also on the review step; "Cancelar" and the topbar back ask | `NewRecurringSchedulePage` (the guard) and `NewRecurringScheduleForm` (the Cancelar link) | shipped (TD75 Story 7) |
| `06-info-response-dirty-dialog` | guarded form with text and photos: the topbar back asks; `Cancelar solicitação` does not | `InfoResponseLeaveGuard` in `InfoSubmitForm.tsx` | shipped (TD75 Story 7) |
| `07-recurring-result-states` | result pages say "Voltar" | `NewRecurringScheduleResult` | shipped (TD75 Story 4) |
| `08-detail-pane-no-caption` | pane has only buttons; deadline text in the body | `CancelAction` (deadline note in the page body) | shipped (TD75 Story 6) |

## Known limitations

- The account's own navigation (tab nav, `+ Novo`, avatar menu) asks with the same dialog as 05 and 06 (TD75 Story 8, through `ShellNavLink` and the interceptor the page registers); logout keeps the browser prompt.
- Static HTML only; the dialog is a script toggle.
