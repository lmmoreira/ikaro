# Form actions (dashboard) — dev notes

> **Purpose:** the TD75-S01 prototypes show, screen by screen, the button words, the unsaved-changes dialog and the action-pane content that Story 1 writes into the "Form actions and unsaved changes" section of `docs/ENGINEERING_RULES_FRONTEND.md`. They are the audit reference, not an implementation spec; TD75 Stories 2 to 8 shipped the rules on the real screens.
> Open `index.html`. Desktop shows the pane at the right; narrow the window below 1024 px for the fixed mobile bar. `12-mobile-bars.html` shows the bar at 360 px.

## Screen map

| File | Rule shown | Real screen (today) | Aligned by |
|---|---|---|---|
| `01-resource-create-clean`, `01b-…-dirty-dialog` | Cancelar leaves at once when clean; asks (`DiscardChangesDialog`) when dirty | `ResourceCreateForm` (guarded) | shipped (TD75 Story 2) |
| `02-service-edit-guarded` | Cancelar, topbar back and the shell navigation guarded | `ServiceEditPage` + `useDashboardLeaveGuard` | shipped (shell guard: TD75 Story 5) |
| `03-settings-clean`, `03b-settings-dirty` | top-level page: "Salvar" and "Descartar alterações" always present while the form is editable, Salvar and Descartar both disabled while clean, Descartar resets in place, no dialog | `SettingsFormActions` (Salvar, Descartar alterações, no caption), `useSettingsFormState` | TD75 Story 3 (done) |
| `03c-billing-dados-dirty`, `03d-billing-dados-clean` | the same rule on Billing Dados (Plano editable behaves alike; no revert button where the form is read-only, loading, error or provisioning) | `BillingIdentityForm`, `BillingPlanTab` (revert is always listed, disabled while clean) | TD75 Story 3 (done) |
| `04-staff-deactivate-confirm` | confirmation: primary = the action, secondary = Cancelar | `DeactivateConfirmPage` | shipped |
| `05-sheet-reject` | sheet: Cancelar; typed text closes without a prompt | `RejectBookingSheet` | shipped |
| `05b-sheet-cancel-reservations` | primary is a cancellation → secondary "Voltar" | `CancelSheet`, `AdminCancelBookingSheet` (Voltar); `ReassignSheet`, `RecurringDecisionSheet` (Cancelar) | TD75 Story 4 (done) |
| `06-detail-disabled-reason` | a one-line reason for a disabled button is allowed in the pane | booking detail (`noShowAvailableAfter`) | shipped |
| `07-reschedule-summary` | live summary allowed; typed notes make it a guarded form | `RescheduleActionRail` | shipped (guard: TD75 Story 2) |
| `08-detail-no-pane` | no button, no message: no pane, full width | booking detail for STAFF (no pane, so no column is reserved) | shipped (TD75 Story 6) |
| `09-result-mark-complete` | result page: "Voltar…", no caption | `MarkCompleteSuccessView` | shipped (TD75 Story 6) |
| `10-new-booking-step` | step: "Voltar"; live summary | `NewBookingStepLayout` | shipped |
| `11-shell-navigation-guarded` | Sidebar, BottomNav and MoreSheet ask before leaving a dirty form (decided 2026-12-06) | `Sidebar`, `BottomNav`, `MoreSheet` through `ShellNavLink` | TD75 Story 5 (done) |

## Decisions the screens encode (TD75-S01, 2026-12-05)

1. Dismiss next to a cancelling primary is "Voltar"; otherwise "Cancelar".
2. Sheets and dialogs never ask before closing.
3. The pane holds buttons, result messages, a live summary of what the action submits and a one-line disabled-button reason; never a static caption.
4. A screen is a guarded create/edit page only when it holds typed text, a chosen file or a configured set of values; a single pick is a step.
5. Entry actions that cancel a domain thing keep their own names ("Cancelar agendamento"); the bare "Cancelar" is only the leave button.

## Known limitations

- Static HTML: the dialog opens with a script, the buttons do not navigate to real next states; classes mimic the real Tailwind components (`feedback-pane.css`, `tokens.css`).
- The Sidebar on `11-…` only opens the dialog; the decision is made and shipped (TD75 Story 5), the prototype stays static.
