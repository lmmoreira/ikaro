# MANAGER — Form actions and unsaved changes (button vocabulary, guard and action pane)

**Actor(s):** MANAGER and STAFF (dashboard); the customer account follows the same rules in `customer/form-actions.md`
**Goal:** Every dashboard screen that has a primary action says, with the same words, what its secondary button does to the screen and to the edits, asks before losing unsaved edits only where that matters, and keeps the action pane to what belongs to the action.
**UCs covered:** none — a cross-cutting UI pattern (TD75), not a use case. Source of truth once Story 1 ships: the "Form actions and unsaved changes" section of `docs/ENGINEERING_RULES_FRONTEND.md`. Lives under `manager/` because the dashboard is its main surface.
**Status:** Draft — prototypes drawn for review (TD75-S01, 2026-12-05). Nothing here is built as a rule yet: the screens in `apps/web` still deviate (Stories 2 to 8 of TD75 align them).

## Flow

```mermaid
flowchart TD
    Open["Screen opened"] --> Kind{"What kind of screen?"}
    Kind -->|"create / edit opened from a list"| Form["Form: primary = the action's name<br/>secondary = Cancelar"]
    Kind -->|"top-level page (Settings, Billing)"| Top["Page: primary = Salvar…<br/>Salvar and Descartar alterações always present; Descartar disabled while clean, Settings keeps Salvar enabled (only where the form is editable)"]
    Kind -->|"confirmation page"| Conf["Primary = the action<br/>secondary = Cancelar, or Voltar when the primary is a cancellation"]
    Kind -->|"sheet / dialog"| Sheet["Same rule as a confirmation<br/>never asks before closing"]
    Kind -->|"detail, result, step"| Nav["Voltar = plain navigation<br/>nothing to lose"]

    Form -->|"Cancelar, nothing edited"| Leave["Leaves at once"]
    Form -->|"Cancelar, edited"| Dlg["DiscardChangesDialog<br/>Continuar editando / Descartar alterações"]
    Top -->|"Descartar alterações"| Reset["Fields back to the last saved values, in place, no dialog"]
    Form -.->|"Sidebar / BottomNav"| Silent["Not guarded today (2026-09-18 decision; TD75 Story 5 reopens it)"]
```

## Pages referenced

Each screen below is drawn in `prototypes/form-actions/` with the rule it shows. "Real screen" is where the component lives today; the prototype shows the target, not always today's behaviour.

| Kind | Prototype | Real screen | Rule shown |
|---|---|---|---|
| Create from a list, clean | `01-resource-create-clean.html` | `/dashboard/resources/new` (`ResourceCreateForm`) | Cancelar leaves at once when nothing was typed |
| Create from a list, dirty | `01b-resource-create-dirty-dialog.html` | same | Cancelar asks first: `DiscardChangesDialog` |
| Edit with tabs | `02-service-edit-guarded.html` | `/dashboard/services/[id]/edit` | Cancelar and the topbar back guarded; Sidebar not |
| Top-level page, clean | `03-settings-clean.html` | `/dashboard/settings` | Salvar (enabled) and Descartar alterações (disabled) are on screen while nothing is edited |
| Top-level page, dirty | `03b-settings-dirty.html` | same | both buttons enabled; Descartar alterações resets in place, no dialog |
| Top-level page, Billing dirty | `03c-billing-dados-dirty.html` | `/dashboard/billing?tab=dados` | the same rule on Billing Dados (Salvar already behaves this way today) |
| Top-level page, Billing clean | `03d-billing-dados-clean.html` | same | both disabled (Billing keeps its own Salvar disabling); Descartar is listed while clean since TD75 Story 3 |
| Confirmation | `04-staff-deactivate-confirm.html` | `/dashboard/team/[id]/deactivate` | primary names the action, secondary Cancelar |
| Sheet, plain primary | `05-sheet-reject.html` | `RejectBookingSheet` | Cancelar; typed text closes with no prompt |
| Sheet, cancelling primary | `05b-sheet-cancel-reservations.html` | `CancelSheet` | primary starts with "Cancelar", so the dismiss is Voltar |
| Pane with a disabled-button reason | `06-detail-disabled-reason.html` | `/dashboard/bookings/[id]` | a one-line reason beside a disabled button is allowed |
| Pane with a live summary | `07-reschedule-summary.html` | `/dashboard/bookings/[id]/reschedule` | a live De / Para summary is allowed; Cancelar guards the notes |
| No pane | `08-detail-no-pane.html` | `/dashboard/bookings/[id]` (nothing left to do) | no buttons and no message: no pane, full width |
| Result page | `09-result-mark-complete.html` | `/dashboard/bookings/[id]/complete` (after submit) | Voltar à agenda; no caption |
| Step of a flow | `10-new-booking-step.html` | `/dashboard/bookings/new/booking` | Voltar between steps, live summary in the pane |
| Shell navigation | `11-shell-navigation-guarded.html` | any dirty form | Sidebar, BottomNav and MoreSheet ask first (decided 2026-12-06; today they leave silently, TD75 Story 5 delivers it) |
| Mobile bars | `12-mobile-bars.html` | the same panes at 360 px | buttons in the fixed bar, same labels |

## Open questions / gaps

- [x] Shell navigation (Sidebar, BottomNav, MoreSheet) with unsaved edits is guarded (decided 2026-12-06); TD75 Story 5 picks the mechanism. Customer-account navigation (Story 8) is still open.
- [x] Dismiss label next to a cancelling primary: "Voltar" (decided 2026-12-05, TD75-S01).
- [x] Sheets and dialogs never ask before closing (decided 2026-12-05).
- [x] The pane may hold a live summary and a disabled-button reason, never a static caption (decided 2026-12-05).
