# TD75 — DASHBOARD-FORM-ACTION-PATTERN

## Status

- **Type**: Technical Debt / Dashboard UX consistency
- **Priority**: Medium (no data loss on the screens with a guard, but four edit screens lose unsaved edits silently on Cancelar, and the button vocabulary differs from screen to screen)
- **Context**: `apps/web` only: `shared/components/ui/form-action-pane.tsx`, `shared/components/DiscardChangesDialog.tsx`, the dashboard edit, create and confirmation screens of `features/booking`, `features/staff`, `features/platform` (Settings) and `features/billing`, plus `docs/ENGINEERING_RULES_FRONTEND.md`
- **Created**: 2026-12-05
- **Discovered**: testing M26-S30 (the Billing Plano tab) by hand, 2026-12-05: the Billing tabs showed "Descartar alterações", Service edit showed "Cancelar" with a dialog, Resources showed "Cancelar" with no dialog, and Settings showed only "Salvar".
- **Decision status**: Ready for discovery in the dependency order below. Story 0 (the audit) is done (PR #887, 2026-12-05) and revised the later stories, adding Stories 6, 7 and 8; Story 2 is done (PR #889, 2026-12-06); Story 3 is done (PR #890, 2026-12-06); Story 4 is done (PR #891, 2026-12-07); Story 5 is done (PR #895, 2026-12-07); the remaining stories follow in the dependency order below, and each still begins with `/story-discovery`.
- **Related**: `plan/M26-TENANT-BILLING-COLLECTION-LAUNCH.md` § M26-S30 (the "Descartar alterações" decision on the Billing tabs), `apps/web/features/booking/components/dashboard/services/useServiceEditLeaveGuard.ts` (the existing guard and the 2026-09-18 decision that left shell navigation unguarded), `docs/ENGINEERING_RULES_FRONTEND.md` (UI layer model, the `DiscardChangesDialog` row), `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` § 3. Shared Component Library (the "Tabbed single-page editor pattern" paragraph)

## Problem

The dashboard has no rule for the secondary button of a form or for what happens to unsaved edits when the manager leaves. Today (read from the code on 2026-12-05, not from a running app):

| Screen | Secondary button | Unsaved edits |
|---|---|---|
| Service edit (`ServiceEditPage.tsx`) | "Cancelar", leaves for the list | `DiscardChangesDialog`; the topbar back button and `beforeunload` are guarded too |
| Hotsite module config (`ModuleConfigShell.tsx`) | "Cancelar" | `DiscardChangesDialog` |
| Resources create and edit (`ResourceCreateForm.tsx`, `ResourceEditFormFields.tsx`), Service create (`ServiceCreatePage.tsx`), Staff detail (`StaffDetailPage.tsx`), Staff invite (`InviteForm.tsx`) | "Cancelar", a plain `cancelHref` link on `FormActionPane` | none: leaving loses the edits silently |
| Billing Dados and Plano tabs | "Descartar alterações", resets in place, only while dirty | the page itself is not left, but a dirty tab is lost on a Sidebar exit with no warning (browser, Story 0) |
| Settings (`SettingsFormActions.tsx`) | none, only "Salvar configurações" (plus a caption line in the pane) | none, and no saved baseline to revert to (Story 0) |
| Confirmation pages (corrected by the Story 0 audit) | the dashboard ones already say "Cancelar": `DeactivateConfirmPage.tsx` (staff) and `ServiceDeactivatePage.tsx`; `ResourceDeactivateConfirm.tsx` adds a second desktop secondary, "Voltar para Recursos". The "Voltar para…" links are on the error and not-found screens. The customer ones are `ConfirmPage`'s three callers: "Voltar" (booking cancel), "Manter recorrência", "Manter aviso" | not applicable |

Nothing enforces or documents a pattern: no lint rule, detector or doc covers it (the only doc mention is the `DiscardChangesDialog` row of the UI layer table in `docs/ENGINEERING_RULES_FRONTEND.md`). The unsaved-changes guard of Service edit says in its own comment that Sidebar and BottomNav navigation is **not** guarded because no existing mechanism intercepts shell-level navigation, and that this was decided out of scope at `/story-discovery` on 2026-09-18.

## Chosen approach (decided with the user, 2026-12-05; the guard of shell navigation is left open)

One principle: the label says what happens to the screen and to the edits.

| Label | What it does | Where |
|---|---|---|
| The action's own name ("Salvar", "Criar serviço", "Confirmar plano", "Desativar…") | The primary button | Every form and confirmation page |
| **Cancelar** | Leaves the screen without doing the thing, so it always navigates away. When edits are unsaved it asks first with `DiscardChangesDialog` | Create and edit pages opened from a list, and destructive confirmation pages |
| **Descartar alterações** | Stays on the page and resets the fields to the last saved values. Always on screen, disabled while nothing is unsaved (it neither appears nor moves). No dialog | Top-level pages with no list to return to: Settings and the Billing Dados and Plano tabs |
| **Voltar** | Pure navigation with nothing to lose | Detail views, result pages, steps of a flow |

Decided: Billing keeps "Descartar alterações" on both tabs and Settings gets the same (the user chose it over "Cancelar" because Billing also has "Cancelar assinatura", and because "Cancelar" elsewhere means "leave this page"). The guard reuses `DiscardChangesDialog` and generalizes `useServiceEditLeaveGuard`; no new lint rule or detector is added.

**Form buttons are stable (decided with the user, 2026-12-06).** On a top-level form page "Salvar…" and "Descartar alterações" are both on screen whenever the form is on screen and editable, and "Descartar alterações" is disabled while the form equals the last saved values, enabled once it differs, and disabled while saving; "Salvar…" follows the same rule: disabled while clean and while saving (decided with the user, 2026-12-06, after the first draft kept it enabled on Settings and the two screens differed). A button never appears or disappears with the dirty state. Where the form is not editable or not shown (Billing Plano read-only, loading, error or provisioning; Dados loading, error or provisioning; the Resumo and Cobranças tabs) there is no revert button at all, not even a disabled one. The leave buttons ("Cancelar", "Voltar") do not depend on edits and are always enabled. Today Billing already disables "Salvar" while clean but renders "Descartar alterações" only while dirty (`BillingIdentityForm.tsx`, `BillingPlanTab.tsx`); Settings has neither.

**What the action pane holds (decided with the user while building M26-S30, 2026-12-05).** The pane holds buttons and the result message of an action, never a caption line that restates the tab or a button (for example "Esta aba é só leitura.", "Salva só a aba…", "Aguardando a confirmação do pagamento."). **Revised at the Story 1 discovery (2026-12-05, user decision):** two things besides buttons and the result message may sit in the pane, because they belong to the action itself and change with it: a live summary of the values the primary action will submit (Reschedule's "De / Para", the New booking step rail's client, services, date and total) and a one-line reason a button is disabled ("Disponível após o término do atendimento ({time})"). A static explanatory line never may. A screen with no button and no result message has no pane, and its content takes the whole width (the 22rem column is not reserved). An account for which the whole page is moot (an exempt Billing account) shows one notice on every tab and nothing else. Billing is the reference implementation (`BillingActionPane`, `hasPaneContent` in `features/billing/model/billing-tab-action.ts`); the audit checks every other `ActionPane` and `FormActionPane` screen against it.

**Decided with the user, 2026-12-06: shell navigation is guarded.** Leaving the dashboard by the Sidebar, the BottomNav or the MoreSheet with unsaved edits asks first, with the same `DiscardChangesDialog` and labels as every other leave ("Continuar editando" / "Descartar alterações"); with nothing edited it navigates at once. This reverses the 2026-09-18 decision recorded in `useServiceEditLeaveGuard.ts`. It is delivered by Story 5; until Story 5 ships the shell does not ask, and the rule says so. What stays for Story 5's `/story-discovery` is the mechanism, not whether to guard.

## Audit findings (Story 0)

Read from the code at commit `c9efd4fef` on 2026-12-05, then partly confirmed in a browser. 117 screen and state rows (dashboard 81, customer account 36) and 16 sheet and dialog rows. Nothing was changed in `apps/web`.

### How the audit was done

- **Reading.** Three readers each took a slice (dashboard bookings, schedule and scheduling exceptions; the other dashboard sections; the customer account) and wrote a first table. Three independent verifiers then re-derived every row from the code without trusting the first table. The first tables were not reliable: 24 of 356 `file:line` citations pointed past the end of their file, and the verifiers made about 100 corrections to cells (labels, captions, topbar targets, which exits exist). Two verdicts changed (the locked hotsite module, the hotsite template dialogs); the rest stood. **This is why the tables cite files, never line numbers**: a line number was the least reliable part of the first pass and drifts with every edit. A row's evidence is the file names to open, and the quoted label or caption is searchable.
- **Labels and captions.** Every quoted pt-BR string in the tables (160 distinct ones) was checked against `packages/i18n/locales/pt-BR/*.json` by script; all exist.
- **Browser pass** (the user authorised the stack for this story): `pnpm infra:e2e`, then `pnpm dev`, headless Chromium (the revision Playwright 1.65.1 asks for was not installed, so the cached older headless shell was used through a config kept outside the repo), manager, staff and customer through the dev-login helper, desktop 1280 px and a 390 px viewport for five screens. The seeded tenant `lavacar-beloauto` is a billing-exempt account, so Billing was also read on a freshly provisioned trial tenant; the seeded bookings belong to another customer row and render "Tenant não encontrado" for a dev-login customer, so the customer pages were read on a customer with bookings of its own. A second run, to settle the two STAFF empty-pane cases that review round 1 found still open, created a NO_SHOW booking and a "Reservas a resolver" entry through the existing E2E helpers (`createNoShowBooking`, `seedWorklistEntries`) and read the detail page as STAFF at 1280 px and 390 px (a temporary spec, deleted before the commit). Mobile bars outside those two cases and the five sampled screens are read from the code (`mobileActions` is a prop in every caller; the five sampled agreed with it each time). Stack stopped by PID and `pnpm infra:e2e:down` run afterwards; no generated file was left in the tree.
- **`Checked in` column.** `browser` = the row's pane text, labels and guard behaviour were observed; `code; pane seen in browser` = only part of the row was; `code` = read from the code only. 28 rows `browser`, 15 partly, 74 `code`.
- **Route completeness.** `find apps/web/app/dashboard -name page.tsx` (33 routes) and `find 'apps/web/app/[slug]/my-account' -name page.tsx` (14 routes) were matched against the tables' route column by script: all 47 routes have at least one row, none has zero. A route with several screens, tabs or states has one row each (the booking detail has 9). Customer routes in the tables are written relative to `/[slug]/my-account`. Routes with no form are listed as `no form, not in scope` with the reason.
- **Judgment calls the tables make.** The "Ações" heading of a pane is a heading, not a caption. A summary block (Reschedule's "De / Para", the new-booking step rail) is not a button or a result message; it is marked in the row and left for Story 1 to rule on. A hint that explains a disabled button ("Disponível após o término do atendimento") was judged to match the pane rule.

Recorded route list (sorted, 47 `page.tsx` files, relative to `apps/web`):

```text
app/dashboard/billing/page.tsx
app/dashboard/bookings/[id]/complete/page.tsx
app/dashboard/bookings/[id]/page.tsx
app/dashboard/bookings/[id]/reschedule/page.tsx
app/dashboard/bookings/new/booking/page.tsx
app/dashboard/bookings/new/page.tsx
app/dashboard/bookings/page.tsx
app/dashboard/bookings/recurring/[id]/page.tsx
app/dashboard/bookings/recurring/new/page.tsx
app/dashboard/hotsite/page.tsx
app/dashboard/leads/[id]/page.tsx
app/dashboard/leads/page.tsx
app/dashboard/login/page.tsx
app/dashboard/loyalty/[customerId]/page.tsx
app/dashboard/loyalty/page.tsx
app/dashboard/page.tsx
app/dashboard/resources/[id]/deactivate/page.tsx
app/dashboard/resources/[id]/page.tsx
app/dashboard/resources/new/page.tsx
app/dashboard/resources/page.tsx
app/dashboard/schedule/page.tsx
app/dashboard/scheduling-exceptions/[exceptionId]/reschedule/page.tsx
app/dashboard/scheduling-exceptions/page.tsx
app/dashboard/services/[id]/deactivate/page.tsx
app/dashboard/services/[id]/edit/page.tsx
app/dashboard/services/new/page.tsx
app/dashboard/services/page.tsx
app/dashboard/settings/page.tsx
app/dashboard/suspended/page.tsx
app/dashboard/team/[id]/deactivate/page.tsx
app/dashboard/team/[id]/page.tsx
app/dashboard/team/invite/page.tsx
app/dashboard/team/page.tsx
app/[slug]/my-account/alerts/[id]/cancel/page.tsx
app/[slug]/my-account/alerts/[id]/page.tsx
app/[slug]/my-account/alerts/page.tsx
app/[slug]/my-account/bookings/[id]/cancel/error/page.tsx
app/[slug]/my-account/bookings/[id]/cancel/page.tsx
app/[slug]/my-account/bookings/[id]/page.tsx
app/[slug]/my-account/bookings/[id]/reschedule/page.tsx
app/[slug]/my-account/bookings/page.tsx
app/[slug]/my-account/loyalty/page.tsx
app/[slug]/my-account/page.tsx
app/[slug]/my-account/recurring-schedules/[id]/end/page.tsx
app/[slug]/my-account/recurring-schedules/[id]/page.tsx
app/[slug]/my-account/recurring-schedules/new/page.tsx
app/[slug]/my-account/recurring-schedules/page.tsx
```

Pane callers: every non-spec file under `features`, `shells` and `shared` that mentions `ActionPane` or `FormActionPane` (38 files, 31 of them rendering the JSX) was matched by file name against this section by script; none is missing.

### What the audit found, in one view

| Finding | Count | Where |
|---|---|---|
| Pane carries a caption line (against the pane rule) | 43 of 117 rows | 14 bookings area, 10 other dashboard sections, 19 customer account; `FormActionPane`'s `hint` prop, `ConfirmPage`'s required `asideNote`, `NewRecurringScheduleLayout`'s required `aside` and the hand-rolled rails (`BookingOutcomeActionRail`, `RecurringApprovalActions`) build it in |
| Leaves a form with unsaved edits and no prompt (missing guard) | 12 rows | the 5 `FormActionPane` forms (Resource create and edit, Service create, Team invite, Staff detail), Mark complete, Booking reschedule, Reschedule from the worklist, New booking step 0, the staff New recurring pattern form, and on the customer side the New recurring form and the info-response form |
| Wrong label | 6 rows | the staff New recurring pattern form ("Voltar" where it leaves the flow and drops the draft); the Resource deactivate confirm (two secondaries on desktop, "Voltar para Recursos" and "Cancelar", one on mobile); the hotsite locked-module panel (Aplicar, Preview and Cancelar still drawn beside a locked card; to confirm in a browser); the three customer `ConfirmPage` confirmations ("Voltar", "Manter recorrência", "Manter aviso", none of them "Cancelar") |
| "Cancelar" on a result page (against "result pages use Voltar"; not a verdict in the tables) | 2 rows | the customer New recurring result states CONFLICT and FAILURE |
| Missing revert | 1 row | Settings, which also has **no saved baseline** (see below) |
| Empty pane that still reserves the 22rem column | 2 rows, both confirmed in a browser | the booking detail for STAFF on a NO_SHOW booking (a caption, no button) and for STAFF with nothing left to do (the aside renders nothing while the grid class is unconditional) |
| Cancelar and the topbar back go to different places | 2 rows | Mark complete (browser: Cancelar goes to the Agenda, the topbar back to the booking), Reschedule from "Reservas a resolver" (code) |
| Dashboard confirmation pages that already follow the pattern | 2 of 3 | Staff and Service deactivate say "Cancelar" (browser); the "Voltar para…" links the TD blamed are on the error or not-found screens, where "Voltar" is right. Resource deactivate says "Cancelar" too but adds a second secondary on desktop (see Wrong label) |
| Sheets and dialogs mix "Cancelar" and "Voltar" to dismiss | 3 of 16 | `RecurringDecisionSheet`, `ReassignSheet`, `CancelSheet` say "Voltar"; none asks before closing a typed reason |
| Leaving through the Sidebar or BottomNav with edits | every screen with a form, **Service edit included** | browser: Service edit, Resources, Services, Team, Billing Dados leave with no dialog |

Facts that change a later story:

- **Settings has no saved baseline.** `SettingsForm` initialises its values from `initial` once and `initial` is never replaced after a save, so a "Descartar alterações" that resets to `initial` would restore the values from before the last save. Story 3 needs the baseline as state, not only a button.
- **`FormActionPane` and `ConfirmPage` build the caption in.** `FormActionPane` has an optional `hint` prop (only `InviteForm` passes it), `ConfirmPage` has a required `asideNote`, and `NewRecurringScheduleLayout` a required `aside`. Removing the caption means changing those APIs, not only the call sites.
- **Billing is the reference only in part.** Its Plano and Dados tabs match the pattern (browser). Its grid drops the pane column through `hasPane`, but `getTalkToUsHref()` is called with no slug at every caller and returns null, so the "Falar com a gente" control that would fill the Resumo pane never renders; Resumo then has no pane for paid and suspended accounts. An exempt account shows the one notice and no pane on every tab (browser).
- **Only Service edit guards anything** (Cancelar, topbar back through `onBackOverride`, `beforeunload`), and `beforeunload` exists nowhere else in `apps/web`. The customer account has no guard of any kind, and its chrome is its own (`CustomerShell` with a `CustomerTopbar` whose back link comes from `backHrefOverride`, no `onBackOverride`; see the note under its table).
- **`useServiceEditLeaveGuard` imports `useDashboardTopbarStatus` from `shells/dashboard/components/topbar-status-context`.** A `hooks/` or `model/` file may not import a `components/` directory (`docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model), and `shared/` may not import `shells/`; Story 2 settles how the shared hook gets the topbar handle.

Found outside this TD's scope (recorded, not fixed here; each needs its own owner): `getTalkToUsHref()` never returns a link; the service deactivate page for an inactive service calls `notFound()`, which renders the hotsite's "Tenant não encontrado" inside a dashboard route; the locked hotsite module still draws the inspector or drill-down pane around the locked card; the hotsite visual editor's applied-but-unpublished draft is lost on a Sidebar exit.

### Dashboard: bookings, schedule and scheduling exceptions

| Screen | Route | Kind | Secondary label → what it does | Dirty guard (Cancelar / topbar back / beforeunload) | Pane: caption · can be empty · reserves column | Verdict | Checked in | Evidence (files) |
|---|---|---|---|---|---|---|---|---|
| Agenda queue (list, "+ Novo" menu, filter) | /dashboard/bookings | top-level | No form. "+ Novo" opens a menu with "Agendamento" and "Recorrência"; "Limpar filtro" resets the filter in place | n/a / n/a (top-level) / none | no pane · n/a · n/a | no form, not in scope (list with no pane) | code | BookingQueuePage.tsx; NewMenu.tsx |
| Schedule (day/week timeline) | /dashboard/schedule | top-level | No secondary on the page. "Abrir dia especial" and "Bloquear período" open sheets (see sheet table) | n/a / n/a (top-level) / none | no pane · n/a · n/a | no form, not in scope (sheets in table 2) | code; pane seen in browser | SchedulePage.tsx; ScheduleDayHeader.tsx |
| Reservas a resolver: list | /dashboard/scheduling-exceptions | top-level | Row buttons "Reatribuir", "Reagendar", "Cancelar" (opens CancelSheet; cancels the reservations, does not leave). Fixed bulk bar repeats "Reatribuir" and "Cancelar" | n/a / n/a (top-level) / none | no pane (fixed bulk bar with helper "Reagendar é uma reserva por vez — use o botão da linha.") · n/a · n/a | no form, not in scope ("Cancelar" here means cancel the reservations, opposite of leave-without-doing) | code; pane seen in browser | SchedulingExceptionWorklistPage.tsx; BulkActionBar.tsx; SchedulingExceptionRow.tsx |
| Reservas a resolver: bulk result | /dashboard/scheduling-exceptions (after bulk action) | result | "Voltar à lista" (outline button): in-place return to the list, nothing to lose | n/a / n/a / none | no pane · n/a · n/a | matches | code | BulkResultList.tsx; SchedulingExceptionWorklistPage.tsx |
| Reservas a resolver: empty / loading / error | /dashboard/scheduling-exceptions | top-level | Empty: "Ver recursos" link; error: "Tentar de novo" retry in the message; loading: skeleton | n/a / n/a / none | no pane · n/a · n/a | n/a | code | SchedulingExceptionWorklistPage.tsx |
| Booking detail: triage (PENDING or INFO_REQUESTED, no open exception) | /dashboard/bookings/[id] | detail | No Cancelar/Voltar in the pane. "Aprovar" (in place), "Rejeitar" and "Pedir info" (sheets; "Pedir info" hidden for INFO_REQUESTED) | n/a / none, topbar "Voltar" Link to returnTo or /dashboard/bookings / none | heading "Ações" only, no caption · no · grid always reserves the 22rem column, pane never empty | matches | browser | BookingDetailAsideCard.tsx; BookingActionPanel.tsx; BookingDetailPage.tsx |
| Booking detail: APPROVED | /dashboard/bookings/[id] | detail | No secondary. "Marcar concluído" and "Reagendar" (router.push), "Marcar não compareceu" (sheet), "Cancelar agendamento" (sheet) | n/a / none, topbar Link / none | hint "Disponível após o término do atendimento ({time})." under the disabled no-show button · no · never empty | matches (hint explains a disabled button; judgment call) | browser | BookingDetailAsideCard.tsx; BookingActionPanel.tsx; BookingDetailPage.tsx |
| Booking detail: slot conflict after failed Aprovar | /dashboard/bookings/[id] (actionState slot-conflict) | step | "← Voltar sem aprovar": ghost button, in place, back to idle detail; same label also in SlotConflictAlert in the main column | n/a / none, topbar Link / none | YES: heading "Aprovando", contact, services, line "Horário solicitado: {time}" (summary above one button) · no · never empty | caption in pane (summary lines) | code | BookingDetailAsideCard.tsx; BookingDetailPage.tsx |
| Booking detail: terminal (COMPLETED, REJECTED, CANCELLED, just-decided in-session) | /dashboard/bookings/[id] | detail / result | "Voltar à agenda" (primary Link to returnTo or /dashboard/bookings), pure navigation. Variants add a note | n/a / none, topbar Link / none | YES in 2 variants, desktop only: "Se foi um engano, um gerente pode corrigir o registro."; "Este agendamento foi cancelado. Não há mais ações disponíveis." · no · never empty | matches; caption in pane (2 variants) | code; pane seen in browser | BookingDetailAsideCard.tsx |
| Booking detail: NO_SHOW, MANAGER | /dashboard/bookings/[id] | detail | "Corrigir para concluído" (opens a sheet) plus a paragraph restating what it does | n/a / none, topbar Link / none | YES: "Somente gerentes podem corrigir um não comparecimento. O agendamento volta a constar como concluído e o cliente recebe os pontos do serviço." (also in mobile bar) · no · never empty | caption in pane | code | BookingActionPanel.tsx; BookingDetailAsideCard.tsx |
| Booking detail: NO_SHOW, STAFF | /dashboard/bookings/[id] | detail | No button. Pane = heading "Ações" + text only | n/a / none, topbar Link / none | YES, the only content: "Nenhuma ação disponível. Somente um gerente pode corrigir este registro." · YES (no button, no result) · YES, 22rem column reserved; mobile bar holds only the text | empty pane reserves column; caption in pane | browser (desktop 1280 px: pane with "Ações" and the caption, no button, grid `616px 352px`; 390 px: a fixed bar holding only the caption) | BookingActionPanel.tsx; BookingDetailAsideCard.tsx; BookingDetailPage.tsx |
| Booking detail: decision panel (MANAGER, open exception) | /dashboard/bookings/[id] | detail | No secondary. "Reatribuir" (or "Reatribuir {resource}"), "Reagendar" (APPROVED only), "Cancelar agendamento" (CancelSheet); heading "Decisão" | n/a / none, topbar Link / none | YES: "As mesmas ações de Reservas a resolver, para esta reserva. Resolver fecha a pendência. O cliente é avisado por e-mail."; per-entry "Sem alternativa compatível — reagende ou cancele" · partly (loading or load error: no button) · no | caption in pane | code | BookingDecisionPanel.tsx; BookingDetailAsideCard.tsx |
| Booking detail: decision panel, refresh failed | /dashboard/bookings/[id] | result | No button. Heading "Decisão" + error message "Resolvido, mas não conseguimos recarregar a reserva. Recarregue a página." inside actions (not the result slot) | n/a / none, topbar Link / none | no caption · message only, no button (allowed) · n/a | matches (result message only) | code | BookingDecisionPanel.tsx |
| Booking detail: STAFF, needs a decision, or panel with nothing left | /dashboard/bookings/[id] | detail | Aside renders nothing; main-column banner tells STAFF to ask a manager | n/a / none, topbar Link / none | no pane · YES (renders nothing) · YES, grid is unconditional so an empty 22rem column stays (plus mobile bottom padding) | empty pane reserves column | browser for STAFF with an open exception (desktop: the grid has one child and still lays out `616px 352px`, so the right column is blank; 390 px: no bar); code for "panel with nothing left" | BookingDetailAsideCard.tsx; BookingDecisionPanel.tsx; BookingDetailPage.tsx |
| Mark complete: form | /dashboard/bookings/[id]/complete | confirmation / create-or-edit | "Cancelar" (surface Link) to resolveReturnTo or the Agenda (/dashboard/bookings), not the booking detail. Discards prices, points, photos, notes | none, plain Link / none, topbar "Voltar" always goes to /dashboard/bookings/{id} (differs from Cancelar) / none | no caption; error in result slot · no (always "Confirmar conclusão" and "Cancelar") · never empty | missing guard; Cancelar and topbar back go to different places | code; pane seen in browser | MarkCompleteActionRail.tsx; MarkCompleteBookingPage.tsx; useMarkCompleteSubmission.ts |
| Mark complete: success view | /dashboard/bookings/[id]/complete (after submit) | result | "Voltar à agenda" (primary Link), no secondary | n/a / none, topbar Link / none | YES: "Este agendamento foi concluído. Não há mais ações disponíveis." (hand-rolled rail, repeated in mobile bar) · no · never empty | matches; caption in pane | code | MarkCompleteSuccessView.tsx; BookingOutcomeLayout.tsx; BookingOutcomeActionRail.tsx |
| Reschedule: form (and slot-conflict state) | /dashboard/bookings/[id]/reschedule | create-or-edit | "Cancelar" (surface Link) to the booking detail. Discards date, slot, notes. Conflict state adds "← Voltar sem reagendar" above the grid, in place | none, plain Link / none, topbar "Voltar" to /dashboard/bookings/{id} / none | no caption, but a summary block: heading "Resumo", "De", "Para", "Ainda não selecionado" (also in mobile bar) · no · never empty | missing guard; pane holds a summary block (judgment call) | code; pane seen in browser | RescheduleActionRail.tsx; RescheduleBookingPage.tsx |
| Reschedule: success view | /dashboard/bookings/[id]/reschedule (after submit) | result | Primary "Ver detalhe atualizado" + secondary "Voltar à agenda" (link to the agenda) | n/a / none, topbar Link / none | YES: "Este agendamento foi reagendado. Você pode abrir o detalhe atualizado ou voltar à agenda." · no · never empty | matches; caption in pane | code | RescheduleSuccessView.tsx; BookingOutcomeLayout.tsx |
| Reschedule from "Reservas a resolver" | /dashboard/scheduling-exceptions/[exceptionId]/reschedule | create-or-edit | Same screen: "Cancelar" Link to returnHref (returnTo or the worklist). After success router.push to returnHref (no success view) | none, plain Link / none, topbar "Reservas a resolver" always to the list (can differ from Cancelar) / none | same as Reschedule form (summary block, no caption) · no · never empty | missing guard; topbar back and Cancelar can differ in target | code | SchedulingExceptionReschedulePage.tsx; topbar-route.ts |
| New booking: step 0, choose customer | /dashboard/bookings/new | create-or-edit-from-list | "Cancelar" (surface button) pushes /dashboard/bookings. Discards picked customer or typed guest contact | none / none, topbar "Agenda" Link / none | YES: "Quem ainda não tem cadastro entra em Novo contato. No próximo passo você monta o agendamento." (also in mobile bar) · no · never empty | missing guard (low-risk dirty state); caption in pane | code; pane seen in browser | CustomerChooserStep.tsx; NewBookingChooserPage.tsx; BookingOutcomeActionRail.tsx |
| New booking: steps (services, resource, duration, availability, intake) | /dashboard/bookings/new/booking | step | "Voltar" (surface): chooser from the services step, previous step otherwise | n/a (no Cancelar) / none, topbar "Agenda" leaves the flow / none | no text caption; desktop rail shows a summary card (client, services, date, total) above the buttons · no · never empty | matches | code | NewBookingStepLayout.tsx; NewBookingForStaffPage.tsx |
| New booking: confirmation step | /dashboard/bookings/new/booking (confirmation) | confirmation | Primary "Criar agendamento"; secondary "Voltar" (hidden while submitting) | n/a / none / none | no caption in the rail (summary card is in the main column) · no · never empty | matches | code | NewBookingConfirmStep.tsx; NewBookingStepLayout.tsx |
| New booking: created outcome | /dashboard/bookings/new/booking (after 201) | result | "Ver agendamento" (primary), "Criar outro", "Voltar à agenda" | n/a / none / none | no caption in the rail · no · never empty | matches | code | NewBookingOutcome.tsx |
| New booking: failure outcome | /dashboard/bookings/new/booking (confirmation error) | result | "Escolher outra data" / "Escolher outro cliente" / "Tentar novamente" plus "Voltar à agenda" | n/a / none / none | no caption in the rail · no · never empty | matches | code | NewBookingOutcome.tsx; staff-booking-failure.ts |
| New recurring reservation: pattern form | /dashboard/bookings/recurring/new | create-or-edit-from-list | "Voltar": outline Link to /dashboard/bookings, leaves the whole flow and discards the draft pattern. By the pattern this is a Cancelar mislabelled | none, plain Link / none, topbar "Agenda" Link / none | YES: "Verificamos todas as ocorrências do período antes de criar; se alguma não estiver disponível, nada é criado." or "Corrija os campos destacados para criar a recorrência." (also mobile bar) · no · never empty | wrong label; missing guard; caption in pane | code | NewRecurringScheduleForStaff.tsx; NewRecurringScheduleLayout.tsx |
| New recurring: no eligible services | /dashboard/bookings/recurring/new (services empty) | result / dead-end | No Cancelar/Voltar. Links "Ver serviços" and "Fazer um agendamento"; way out is the topbar "Agenda" | n/a / none / none | no pane (full-width Card) · n/a · no | matches (no pane; no explicit exit button, judgment call) | code | NewRecurringScheduleForStaffNoServices.tsx; NewRecurringScheduleForStaff.tsx |
| New recurring: result ACTIVE | /dashboard/bookings/recurring/new (outcome ACTIVE) | result | "Voltar à agenda" (primary), "Criar outra" (outline, to the chooser) | n/a / none / none | YES: "A recorrência foi registrada. Não há mais ações neste pedido." · no · never empty | matches; caption in pane | code | NewRecurringScheduleForStaffResult.tsx |
| New recurring: result CONFLICT / CAP_REACHED / FAILURE | same route (outcome state) | result | "Alterar padrão" (primary, in place, draft kept) and "Voltar à agenda" (outline) | n/a / none / none | YES: "Altere o padrão e tente de novo — o que você montou foi mantido." · no · never empty | matches; caption in pane | code | NewRecurringScheduleForStaffResult.tsx |
| New recurring: result PHONE_NOT_SET / CUSTOMER_NOT_FOUND | same route (outcome state) | result | "Escolher outro cliente" (primary Link to the chooser) and "Voltar à agenda" (outline) | n/a / none / none | YES: "Nada foi criado." · no · never empty | matches; caption in pane | code | NewRecurringScheduleForStaffResult.tsx |
| Recurring request approval: decidable (PENDING_APPROVAL) | /dashboard/bookings/recurring/[id] | detail | "Voltar à agenda" (ghost Link) under "Aprovar recorrência" ("Tentar aprovar de novo" after failure) and "Recusar"; each opens RecurringDecisionSheet. No Cancelar | n/a / none, topbar Link / none | YES: "Uma única decisão para as reservas do período. Depois de aprovada, cada ocorrência é confirmada sem nova revisão."; heading "Ações" · no · never empty; hand-rolled pane, not ActionPane | matches; caption in pane | code | RecurringApprovalActions.tsx; RecurringScheduleApprovalDetail.tsx |
| Recurring request approval: settled or read-only | /dashboard/bookings/recurring/[id] | detail / result | Only "Voltar à agenda" (primary-styled Link) | n/a / none, topbar Link / none | YES: "Este pedido não tem mais ações disponíveis." or "Este pedido já foi decidido e não tem ações disponíveis." · no · never empty | matches; caption in pane | code | RecurringApprovalActions.tsx; RecurringScheduleApprovalDetail.tsx |
| Recurring request approval: loading / load error | /dashboard/bookings/recurring/[id] | result | Error: ghost "Voltar à agenda" Link; "Tentar de novo" retry (not for 404 "Este pedido não foi encontrado."). Loading: plain text | n/a / none / none | no pane · n/a · n/a (returns before the grid) | matches | code | RecurringApprovalLoadError.tsx; RecurringScheduleApprovalDetail.tsx |

### Dashboard: billing, hotsite, leads, loyalty, resources, services, settings, suspended and team

| Screen | Route | Kind | Secondary label → what it does | Dirty guard (Cancelar / topbar back / beforeunload) | Pane: caption · can be empty · reserves column | Verdict | Checked in | Evidence (files) |
|---|---|---|---|---|---|---|---|---|
| Dashboard home | /dashboard | n/a | none; server redirect to /dashboard/bookings | n/a / n/a / no | no pane · n/a · n/a | n/a (no screen) | code | app/dashboard/page.tsx |
| Staff login | /dashboard/login | step | none; no tenantSlug: text "Por favor, acesse pelo site da sua empresa."; with slug: anchor "Entrar com Google" (full-page OAuth) | n/a / n/a / no | no pane · n/a · n/a | no form, not in scope (login step, no pane) | code | app/dashboard/login/page.tsx |
| Suspended, manager | /dashboard/suspended | result | none; single outlined anchor "Sair" (logout URL) | n/a / n/a / no | no pane · n/a · n/a | no form, not in scope (result notice) | code | ManagerSuspendedNotice.tsx; app/dashboard/suspended/page.tsx |
| Suspended, staff | /dashboard/suspended | result | none; single outlined anchor "Sair" | n/a / n/a / no | no pane · n/a · n/a | no form, not in scope (result notice) | code | StaffSuspendedNotice.tsx |
| Billing, Resumo tab | /dashboard/billing (?tab=resumo) | top-level | no Cancelar, no revert; conditional secondaries "Atualizar agora" (window ended), "Dados de cobrança" (address failure), "Falar com a gente" (never) | n/a / n/a / no; Sidebar unguarded | no caption (result "Não foi possível abrir a página de pagamento") · yes, routinely (no primary) · no (grid only when hasPane) | matches | browser | billing-summary-actions.ts; BillingActionPane.tsx; BillingTabs.tsx |
| Billing, Plano tab (editable) | /dashboard/billing?tab=plano | top-level | "Descartar alterações" → resets selection in place, only while dirty; primary "Salvar plano" / "Confirmar plano"; "Ir para Dados de cobrança" | n/a / n/a / no; dirty Plano lost on Sidebar, no dialog | no caption (save feedback) · no · n/a | matches; shell-exit gap (Sidebar/BottomNav loses dirty draft, no dialog) | browser | BillingPlanTab.tsx; usePlanEditor.ts |
| Billing, Plano tab (read-only / loading / error / provisioning) | /dashboard/billing?tab=plano | top-level | none (nothing registers in these states) | n/a / n/a / no | no caption · yes (action null) · no (grid class dropped) | matches | code | BillingPlanTab.tsx; billing-tab-action.ts; BillingTabs.tsx |
| Billing, Cobranças tab | /dashboard/billing?tab=cobrancas | detail | none; in-content pager "Anterior" / "Próxima" (not a pane) | n/a / n/a / no | no caption · yes (registers no buttons) · no | matches | browser | BillingChargesTab.tsx; billing-tab-action.ts |
| Billing, Dados de cobrança tab (form loaded) | /dashboard/billing?tab=dados | top-level | "Descartar alterações" → resets to last saved in place, only while dirty; primary "Salvar alterações" | n/a / n/a / no; dirty lost on Sidebar, no dialog | no caption (saved / fixFields / saveFailed feedback) · no · n/a | matches; stale code comment still says "Cancelar" | browser | BillingIdentityForm.tsx; useBillingIdentityForm.ts |
| Billing, Dados tab (loading / error / provisioning) | /dashboard/billing?tab=dados | step | none in pane; content has "Tentar novamente" (retry) | n/a / n/a / no | no caption · yes (nothing registers) · no | matches | code | BillingIdentityTab.tsx; BillingProvisioning.tsx |
| Billing, Automática tab | /dashboard/billing?tab=automatica | detail | none; "Em breve" panel, never registers | n/a / n/a / no | no caption · yes · no | matches | browser | BillingTabs.tsx; AutoBillingComingSoon.tsx |
| Billing, exempt account (every tab) | /dashboard/billing | result | none; ExemptNotice "Conta isenta de cobrança" only, tab bar still renders | n/a / n/a / no | no pane · n/a (not mounted) · no | matches | browser | BillingTabs.tsx; ExemptNotice.tsx |
| Billing, page-level load error / provisioning / skeleton | /dashboard/billing | result | none; retry "Tentar novamente"; "Falar com a gente" only if talkToUsHref set (never) | n/a / n/a / no | no pane · n/a · n/a | no form, not in scope (result states) | code | BillingPage.tsx; BillingProvisioning.tsx; BillingRouteError.tsx |
| Hotsite, visual editor (default) with global contexts | /dashboard/hotsite (visual) | top-level | none; toolbar "Templates", "Branding e estilo", "Organizar módulos", "Compartilhamento", "Editar em detalhes", "Ver site publicado", "Publicar"; no Cancelar | n/a / n/a (no topbar back in visual mode) / no; applied-but-unpublished draft lost on any exit | no ActionPane · n/a · n/a (grid is preview plus inspector) | n/a (no pane; unpublished draft unguarded, needs browser) | code; pane seen in browser | VisualHotsiteEditorView.tsx; VisualCommandRow.tsx; useHotsiteEditorTopbarOverride.ts |
| Hotsite, visual editor with a module open | /dashboard/hotsite (visual, module) | create-or-edit-from-list | "Cancelar" → leaves module to structure list, dialog "Descartar alterações?" only when dirty; ghost "← Voltar para organizar módulos" does the same; primary "Aplicar" | yes (dialog only when dirty) / n/a (no override in visual mode) / no | no ActionPane (buttons in inspector card) · n/a · n/a | matches; minor: ghost back and "Cancelar" duplicate each other | code | VisualModuleInspector.tsx; useVisualModuleBuffer.ts |
| Hotsite, detailed editor tabs | /dashboard/hotsite (detailed, tabs) | top-level | none in pane; pane "Publicar alterações", "Preview", "Visitar site"; topbar back "Voltar à edição visual" keeps draft; "Despublicar hotsite" in content | n/a / override, not guarded (nothing to lose) / no; unpublished draft lost on Sidebar | caption "Alterações não publicadas só são visíveis no Preview — o hotsite público continua mostrando a versão anterior." (desktop only) · no · n/a | caption in pane | code | HotsiteEditorMainView.tsx; useHotsiteEditorTopbarOverride.ts |
| Hotsite, detailed editor: module config drill-down | /dashboard/hotsite (module-config) | create-or-edit-from-list | "Cancelar" → back to tabs, dialog only when dirty; primary "Aplicar"; outlined "Preview" | yes (dialog only when dirty) / yes (topbar "Voltar" routed to same request) / no | caption "Configurar: {módulo}" + "As alterações são aplicadas ao rascunho — ainda não são visíveis no hotsite público." (desktop only) · no · n/a | caption in pane | code | ModuleConfigShell.tsx; useModuleConfigDiscard.ts |
| Hotsite, detailed editor: Preview | /dashboard/hotsite (preview) | result | none in pane; primary "Publicar agora"; back only via topbar "Voltar a editar" | n/a / override, nothing to lose, no guard / no | caption "Visualizando alterações não publicadas" (desktop only) · no · n/a | caption in pane | code | HotsitePreview.tsx; useHotsiteEditorTopbarOverride.ts |
| Hotsite, Preview opened from a module config | /dashboard/hotsite (module-config-preview) | result | none in pane; topbar "Voltar a editar" returns to module-config, data kept | n/a / override, no data loss / no | caption "Visualizando alterações não publicadas" (same HotsitePreview) · no · n/a | caption in pane | code | ModuleConfigPreviewScreen.tsx; HotsitePreview.tsx |
| Hotsite, template apply / undo dialogs | /dashboard/hotsite | confirmation (dialog) | Apply dialog: "Cancelar" dismisses, "Aplicar template" confirms; undo: "Desfazer template", dialog keep "Cancelar", confirm "Desfazer mesmo assim" | n/a / n/a / no | dialogs, no pane · n/a · n/a | matches; judgment call: other DiscardChangesDialog callers say "Continuar editando", product call, not a defect | code | ApplyTemplateDialog.tsx; HotsiteTemplateGallery.tsx |
| Hotsite, locked module panel | /dashboard/hotsite (locked module) | detail | LockedFeatureCard ("Contratar este recurso", "Ver minha assinatura", "Falar com a gente" never) replaces only the form panel; Aplicar / Preview / Cancelar chrome remains | as the underlying screens (never dirty) / as underlying / no | as underlying screens (detailed: caption "Configurar: X" present) · no · n/a | wrong label (Aplicar/Preview/Cancelar still shown beside a locked card; needs browser) | code | LockedFeatureCard.tsx; VisualModuleInspector.tsx; hotsite-editor-views.tsx |
| Leads list | /dashboard/leads | detail (list) | none; query controls "Aplicar" / "Limpar", "Aplicar filtros" / "Limpar filtros"; empty-state link "Configurar o Lead Form" | n/a / n/a / no | no pane · n/a · n/a | no form, not in scope (query controls) | code; pane seen in browser | LeadFormSearchPanel.tsx; LeadFormSubmissionsList.tsx |
| Lead detail | /dashboard/leads/[id] | detail | none; back is topbar link "Leads" | n/a / plain Link, nothing to lose / no | no pane · n/a · n/a | no form, not in scope (read-only detail) | code | LeadFormSubmissionDetail.tsx |
| Loyalty search | /dashboard/loyalty | detail (list) | none; one debounced search input, no submit | n/a / n/a / no | no pane · n/a · n/a | no form, not in scope (search only) | code; pane seen in browser | LoyaltySearchPage.tsx |
| Customer loyalty detail | /dashboard/loyalty/[customerId] | detail | none; back is topbar link "Fidelidade" | n/a / plain Link, nothing to lose / no | no pane · n/a · n/a | no form, not in scope (read-only detail) | code | CustomerLoyaltyPage.tsx |
| Customer loyalty route error | /dashboard/loyalty/[customerId] (error) | result | none; FeedbackMessage with retry "Tentar novamente" | n/a / n/a / no | no pane · n/a · n/a | n/a | code | app/dashboard/loyalty/[customerId]/error.tsx |
| Resources list | /dashboard/resources | detail (list) | none; row link "Desativar" and FloatingCreateButton | n/a / n/a / no | no pane · n/a · n/a | no form, not in scope (list) | code | ResourceRow.tsx; ResourceListPage.tsx |
| Resource create | /dashboard/resources/new | create-or-edit-from-list | "Cancelar" → plain Link to /dashboard/resources; primary "Criar recurso" | no / no (plain Link, label "Recursos") / no; browser: dirty leaves with no dialog | no caption · no · n/a | missing guard | browser | ResourceCreateForm.tsx; form-action-pane.tsx; topbar-route.ts |
| Resource edit | /dashboard/resources/[id] | create-or-edit-from-list | "Cancelar" → plain Link to /dashboard/resources; primary "Salvar alterações" | no / no (plain Link) / no; browser: no dialog | no caption · no · n/a | missing guard | browser | ResourceEditFormFields.tsx; ResourceEditForm.tsx |
| Resource edit, loading / load error | /dashboard/resources/[id] | step | none; "Carregando..." or retry "Tentar novamente"; no pane | n/a / n/a (plain Link) / no | no pane · n/a · n/a (no grid) | n/a | code | ResourceEditForm.tsx |
| Resource deactivate confirm | /dashboard/resources/[id]/deactivate | confirmation | desktop two secondaries: outlined link "Voltar para Recursos" and "Cancelar" (router.back()); mobile only "Cancelar" | n/a / plain Link / no | no caption; redundant "Voltar para Recursos" above destructive "Confirmar desativação" · no · n/a | wrong label (duplicate secondaries on desktop, mobile differs; Cancelar is history-dependent) | browser | ResourceDeactivateConfirm.tsx; topbar-route.ts |
| Resource deactivate load error / inactive redirect | /dashboard/resources/[id]/deactivate | result | none; retry "Tentar novamente"; inactive resource redirects to list | n/a / n/a / no | no pane · n/a · n/a (no grid) | n/a | code | ResourceDeactivatePage.tsx |
| Service list | /dashboard/services | detail (list) | none; FloatingCreateButton | n/a / n/a / no | no pane · n/a · n/a | n/a | code | ServiceListPage.tsx |
| Service create | /dashboard/services/new | create-or-edit-from-list | "Cancelar" → plain Link to /dashboard/services; primary "Criar serviço" | no / no (plain Link, label "Voltar") / no; browser: no dialog | no caption · no · n/a | missing guard | browser | ServiceCreatePage.tsx; topbar-route.ts |
| Service edit, Detalhes tab (active) | /dashboard/services/[id]/edit | create-or-edit-from-list | "Cancelar" → dialog "Descartar alterações?" / "Continuar editando" / "Descartar alterações" when any tab dirty; primary "Salvar alterações" | yes (any tab dirty) / yes (same dialog) / yes (native prompt); Sidebar unguarded (documented decision) | no caption · no · n/a | matches (reference for guard) | browser | ServiceEditPanels.tsx; useServiceEditLeaveGuard.ts; ServiceEditPage.tsx |
| Service edit, Detalhes tab (inactive) | /dashboard/services/[id]/edit | create-or-edit-from-list | "Cancelar" guarded as above; primary becomes "Ativar serviço" (type=button, activates) | yes / yes / yes | caption "Ative este serviço para salvar alterações e voltar a exibi-lo no agendamento." (also in content card) · no · n/a | caption in pane | code | ServiceEditPanels.tsx |
| Service edit, Recursos tab | /dashboard/services/[id]/edit (recursos) | create-or-edit-from-list | "Cancelar" guarded; primary "Salvar recursos" | yes / yes / yes | no caption · no (panels stay mounted) · no (grid unconditional) | matches | browser | ServiceEditPanels.tsx; ServiceResourceRequirementsPanel.tsx; service-tab-action.ts |
| Service edit, Políticas tab | /dashboard/services/[id]/edit (politicas) | create-or-edit-from-list | "Cancelar" guarded; primary "Salvar políticas" | yes / yes / yes | no caption · no · no | matches | browser | ServiceBookingPolicyPanel.tsx; ServiceEditPanels.tsx |
| Service edit, Formulário tab | /dashboard/services/[id]/edit (formulario) | create-or-edit-from-list | "Cancelar" guarded; primary "Publicar formulário" | yes / yes / yes | no caption · no · no | matches | browser | ServiceIntakeSchemaPanel.tsx; ServiceEditPanels.tsx |
| Service edit, Página pública tab | /dashboard/services/[id]/edit (pagina) | create-or-edit-from-list | "Cancelar" guarded; primary "Salvar página pública" | yes / yes / yes | no caption · no · no | matches | browser | ServicePublicPageTab.tsx; ServiceEditPanels.tsx |
| Service deactivate confirm | /dashboard/services/[id]/deactivate | confirmation | "Cancelar" → Link to the edit page (not router.back()); primary destructive "Confirmar desativação" | n/a / plain Link (label "Editar serviço") / no | caption "Esta ação pode ser revertida editando o serviço novamente." (duplicated in the card) · no · n/a | caption in pane | browser | ServiceDeactivatePage.tsx; topbar-route.ts |
| Service deactivate, not found | /dashboard/services/[id]/deactivate | result | no component; notFound() renders root not-found ("Tenant não encontrado", link "Voltar para o Ikaro") | n/a / topbar back only if chrome renders (unconfirmed) / no | no pane · n/a · n/a | n/a (wrong content: hotsite not-found text on a dashboard route; needs browser) | code | deactivate/page.tsx; service-route.server.ts; app/not-found.tsx |
| Settings | /dashboard/settings | top-level | none; pane only "Salvar configurações"; no revert; form has no dirty flag and no saved baseline (initial never replaced after save) | n/a / n/a / no; no dirty state exists | caption "As configurações afetam novos agendamentos. Horários de funcionamento entram em vigor imediatamente." (desktop only) · no · n/a | missing revert; caption in pane | browser | SettingsFormActions.tsx; SettingsForm.tsx |
| Locked feature page (layout FeatureGate) | /dashboard/{leads,loyalty,...} when not held | result | none; locked card "Contratar este recurso" / "Ver minha assinatura" (managers); "Falar com a gente" never rendered | n/a / n/a / no | no pane · n/a · n/a | no form, not in scope (locked card) | code | FeatureGate.tsx; LockedFeaturePage.tsx; LockedFeatureCard.tsx |
| Team list | /dashboard/team | detail (list) | none; row link "Desativar" and FloatingCreateButton "Convidar membro" | n/a / n/a / no | no pane · n/a · n/a | no form, not in scope (list) | code | MemberRow.tsx; TeamListPage.tsx |
| Team invite | /dashboard/team/invite | create-or-edit-from-list | "Cancelar" → plain Link to /dashboard/team; primary "Enviar convite" | no / no (plain Link, label "Equipe") / no; browser: no dialog | caption "O convite expira em 7 dias. A pessoa deve entrar com o mesmo e-mail informado." (desktop only) · no · n/a | missing guard; caption in pane | browser | InviteForm.tsx; form-action-pane.tsx |
| Staff detail / edit | /dashboard/team/[id] | create-or-edit-from-list | "Cancelar" → plain Link to /dashboard/team; primary "Salvar" (only edit page with "Salvar" rather than "Salvar alterações") | no / no (plain Link) / no; browser: no dialog | no caption · no · n/a | missing guard | browser | StaffDetailPage.tsx |
| Staff deactivate confirm | /dashboard/team/[id]/deactivate | confirmation | "Cancelar" (router.back()); "Voltar para Equipe" exists only on the blocked screen; primary destructive "Confirmar desativação" | n/a / plain Link (label "Equipe") / no | caption "Esta ação revoga o acesso imediatamente. O membro pode ser reativado novamente a qualquer momento." · no · n/a | caption in pane | browser | DeactivateConfirmPage.tsx; topbar-route.ts |
| Staff deactivate, blocked | /dashboard/team/[id]/deactivate (blockedCode) | result | "Voltar para Equipe" → outlined link to /dashboard/team, rendered twice (card and hand-built aside); no ActionPane | n/a / plain Link / no | caption repeats the card hint (e.g. "Se você precisa deixar a equipe, peça a outro Gerente para desativar sua conta.") · n/a (hand-built aside) · n/a | caption in pane (pseudo-pane only repeats content; duplicate back link) | code | DeactivateConfirmPage.tsx |

### Customer account (`/[slug]/my-account`, routes relative to it)

| Screen | Route | Kind | Secondary label → what it does | Dirty guard (secondary button / beforeunload / topbar back) | Pane: caption · can be empty · reserves column | Verdict | Checked in | Evidence (files) |
|---|---|---|---|---|---|---|---|---|
| Customer home (counts, renewal card, tiles) | `/` | detail | none; links `Renovar` / `Ver reservas` (HomeRenewalCard), BookingListItem preview rows, empty-state CTA `Fazer agendamento` | n/a / no beforeunload / no back override (brand shown) | no pane · n/a · n/a | no form, not in scope (read-only dashboard of links and count tiles) | browser | HomeDashboard.tsx; HomeRenewalCard.tsx |
| Bookings list | `/bookings` | detail | none; two `EntryRow` links (recurring, alerts), mobile `NewReservationMenu`, BookingListItem rows, `BookingEmptyState` CTA | n/a / none / none | no pane · n/a · n/a | no form, not in scope (list page, entry links only) | browser | BookingsList.tsx |
| BookingListItem row links (rows of the bookings list and of the home preview) | `/bookings` and `/` (rows) | detail | `Cancelar` (APPROVED + cancellable) and `Cancelar solicitação` (PENDING): plain Links to `<detail>/cancel`; `Prazo encerrado` (text); `Responder` (INFO_REQUESTED) | n/a (plain Link) / none / none | no pane · n/a · n/a | n/a (entry link; "Cancelar" here means start cancelling the booking, a naming collision with "Cancelar = leave", for Story 1/4) | code; two of the labels seen in browser | BookingListItem.tsx |
| Booking detail, with pane (APPROVED with an open cancel or reschedule window, PENDING, INFO_REQUESTED, or a closed status) | `/bookings/[id]` | detail | no secondary; pane by status: `Reagendar` + `Cancelar agendamento` (APPROVED); `Cancelar solicitação` (PENDING); `Enviar resposta` + `Cancelar solicitação` (INFO_REQUESTED); `Fazer novo agendamento` + `Ver meus pontos →` (closed) | n/a / no beforeunload / topbar back (`Agendamentos`, `Fidelidade` or `Recorrência`) is a plain link, unguarded even with a dirty info textarea | caption: closed note, e.g. `Este agendamento foi cancelado e o horário foi liberado. Nada mais a fazer aqui.`; APPROVED `Cancelamento gratuito até {date} às {time}` and `Você pode reagendar até {date} às {time}`; PENDING and INFO_REQUESTED none · no · no | caption in pane; empty-pane handling matches | code; pane seen in browser | BookingDetailPage.tsx; CancelAction.tsx; booking-detail-actions.ts |
| Booking detail, no pane (APPROVED past both the cancel and the reschedule windows, or a suspended tenant that cannot reschedule past the cancel window) | `/bookings/[id]` | detail | none: no buttons, content full width, only the topbar back link | n/a / none / topbar back only | no pane · n/a (not mounted) · no (grid class not applied) | matches | code | BookingDetailPage.tsx; booking-detail-actions.ts |
| Booking cancel confirmation (confirm state) | `/bookings/[id]/cancel` | confirmation | `Voltar` → `router.back()` (history back, not a fixed href); primary `Confirmar cancelamento` (`Cancelando...`) | none and none needed / no beforeunload / topbar back `Agendamento` (or `Recorrência` with returnTo), unguarded | caption `Tem certeza? O agendamento será cancelado permanentemente.` (asideNote, first in pane) · no (two buttons) · n/a | wrong label; caption in pane | code; pane and labels seen in browser, target of Voltar not checked | CancelConfirmPage.tsx; ConfirmPage.tsx |
| Booking cancel confirmation (window-expired result) | `/bookings/[id]/cancel/error` | result | secondary `Contato via WhatsApp` (external, only with a tenant number); primary `Voltar ao agendamento` → booking or returnTo | none (navigation only) / no beforeunload / topbar back `Agendamento` / `Recorrência` | no caption (message is a page-level FeedbackMessage) · no (primary required) · n/a | matches | code | CancelErrorPage.tsx; OutcomePage.tsx |
| Recurrence end confirmation (confirm state) | `/recurring-schedules/[id]/end` | confirmation | `Manter recorrência` → `router.push(detailHref)`; primary `Encerrar recorrência` (`Encerrando...`) | none needed / no beforeunload / topbar back `Recorrência` to the detail | caption `Tem certeza? As reservas futuras desta recorrência serão canceladas.` (asideNote) · no · n/a | wrong label; caption in pane | code | RecurringScheduleEndConfirm.tsx; ConfirmPage.tsx |
| Alert cancel confirmation (confirm and retry states) | `/alerts/[id]/cancel` | confirmation | `Manter aviso` → `router.push(detailHref)`; primary `Cancelar aviso` (`Cancelando…`; `Tentar novamente` after a failure) | none needed / no beforeunload / topbar back `Aviso` to the detail | caption `Tem certeza? Você deixa de ser avisado sobre vagas para este serviço.` (asideNote) · no · n/a | wrong label; caption in pane (primary `Cancelar aviso` collides with the meaning of `Cancelar`) | code | AvailabilityAlertCancelConfirm.tsx; ConfirmPage.tsx |
| ConfirmPage (shared component of the three confirmations above) | (component, no route) | confirmation | two buttons `confirm` (destructive) and `keep` (outline, `onKeep`); labels come from the three callers | none / n/a / n/a | caption: required `asideNote` prop rendered as a `<p>` in the pane (source of all three captions) · no · n/a (always two buttons) | caption in pane (prop must be removed or moved out of the pane) | code; pane seen in browser | ConfirmPage.tsx |
| Reschedule form (pick a new slot) | `/bookings/[id]/reschedule` | create-or-edit-from-list (no text fields, only date and slot) | `Voltar ao agendamento` → Link to the booking detail (keeps returnTo); primary `Confirmar novo horário` (`Reagendando...`), disabled until a slot is picked | none (selected date/slot lost silently, nothing typed) / no beforeunload / topbar back `Agendamento` unguarded | caption `Escolha o novo horário. O agendamento continua aprovado e você receberá a confirmação por email.` + deadline note `Você pode reagendar até {date} às {time}` + `O que vai mudar` summary · no · n/a | caption in pane (label `Voltar ao agendamento`, not `Cancelar`: judgment call for Story 1) | code; pane seen in browser | RescheduleActionPane.tsx; CustomerReschedulePage.tsx |
| Reschedule success (result) | `/bookings/[id]/reschedule` (state `movedTo`) | result | `Meus agendamentos` → bookings list; primary `Ver agendamento` | none / no beforeunload / topbar back still `Agendamento` (component stays mounted) | no caption (links only) · no · n/a | matches (`Voltar` wording not used, acceptable) | code | RescheduleSuccessView.tsx; CustomerReschedulePage.tsx |
| Reschedule window expired (result) | `/bookings/[id]/reschedule` (state `windowClosed` / `windowExpired`) | result | optional `Contato via WhatsApp`; primary `Voltar ao agendamento` | none / no beforeunload / topbar back `Agendamento` | no caption · no (primary always present) · n/a | matches | code | RescheduleWindowExpiredView.tsx; CustomerReschedulePage.tsx |
| Alerts list | `/alerts` | detail | none; per-row link `Cancelar aviso` (ACTIVE only, entry to the confirmation); empty-state CTA `+ Novo agendamento` | n/a / none / none | no pane · n/a · n/a | no form, not in scope (list; `Cancelar aviso` is an entry link, same wording collision as BookingListItem) | browser | AvailabilityAlertList.tsx; alert-model.ts |
| Alert detail, active alert | `/alerts/[id]` | detail | `Voltar` → alerts list; other pane button `Cancelar aviso` (destructive Link to the confirmation) | none / no beforeunload / topbar back `Meus avisos` to the list | caption `Você será avisado por e-mail enquanto o aviso estiver ativo, até` + bold expiry date · no · n/a | caption in pane; `Voltar` correctly used | code | AvailabilityAlertDetail.tsx |
| Alert detail, finished alert (NOTIFIED / EXPIRED / CANCELLED) | `/alerts/[id]` | detail | `Voltar`; other button `Novo agendamento` (link to the booking hotsite) | none / no beforeunload / topbar back `Meus avisos` | caption `Este aviso já foi encerrado e fica no histórico por 90 dias. Para ser avisado de novo, crie um novo aviso no passo de data e horário de um agendamento.` · no · n/a | caption in pane | code | AvailabilityAlertDetail.tsx |
| Recurring schedules list | `/recurring-schedules` | detail | none; per-row `Renovar` (only when `offersRenewal`), mobile `NewReservationMenu`, empty-state CTA `+ Nova reserva recorrente` | n/a / none / none | no pane · n/a · n/a | no form, not in scope (list; entry links only) | code | RecurringScheduleList.tsx |
| Recurring schedule detail, active | `/recurring-schedules/[id]` | detail | `Voltar` → `returnTo ?? list`; other buttons `Encerrar recorrência` (destructive link), `Renovar` (only ACTIVE with `renewable === true`) | none / no beforeunload / topbar back `Reservas recorrentes` or `Agendamento` (with returnTo) | caption `Recorrência ativa até` + bold end date · no · n/a | caption in pane | code | RecurringScheduleDetail.tsx; recurring-schedule-model.ts |
| Recurring schedule detail, ENDED / CANCELLED (terminal) | `/recurring-schedules/[id]` | detail | `Voltar`; `Renovar` only for ENDED with `renewable !== false`; no `Encerrar` button | none / no beforeunload / topbar back as above | caption ENDED `Recorrência encerrada em` + bold date, CANCELLED `Recorrência encerrada` · no (back link always) · n/a | caption in pane | code | RecurringScheduleDetail.tsx; recurring-schedule-model.ts |
| Recurring schedule detail, PENDING_APPROVAL (delegates to PendingView) | `/recurring-schedules/[id]` (state) and the post-create result in `/recurring-schedules/new` | result | no secondary; single pane button `Ver minhas recorrências` → list | none / no beforeunload / topbar back `Reservas recorrentes` | caption `Enviaremos a decisão por e-mail. O horário fica protegido durante a análise.` · no · n/a | caption in pane | code | RecurringSchedulePendingView.tsx; NewRecurringSchedulePage.tsx |
| RecurringScheduleOccurrences links (inside the schedule detail) | `/recurring-schedules/[id]` (rows, only in `upcoming` mode) | detail | `Pular esta ocorrência` and `Reagendar esta ocorrência`: entry links with returnTo; in `history` mode the date is a plain link | n/a / none / none | no pane · n/a · n/a | n/a (entry links) | code | RecurringScheduleOccurrences.tsx |
| New recurring schedule, step 1: pattern form | `/recurring-schedules/new` (state `pattern`; also `?renew=` prefilled) | create-or-edit-from-list | `Cancelar` → plain Link to the recurring list (typed pattern discarded); primary `Revisar` | missing guard: no dialog, no dirty check (draft is local useState, starts non-blank) / no beforeunload / topbar back, desktop tab nav, `+ Novo` and avatar menu unguarded | caption `Escolha o padrão da recorrência. Nada é reservado até você revisar e confirmar.` (after a failed review `Corrija os campos destacados e tente novamente. O padrão que você montou foi mantido.`) · no · n/a | missing guard; caption in pane (`Cancelar` label matches) | code | NewRecurringScheduleForm.tsx; NewRecurringScheduleLayout.tsx; NewRecurringSchedulePage.tsx |
| New recurring schedule, step 1 without services (empty state) | `/recurring-schedules/new` (state `service === null`) | detail | none; heading, hint and one link `Fazer um agendamento` to the booking hotsite | n/a / no beforeunload / topbar back `Reservas recorrentes` | no pane · n/a (not mounted) · no | matches (no button group, no pane) | code | NewRecurringScheduleForm.tsx; NewRecurringScheduleNoServices.tsx |
| New recurring schedule, step 2: review | `/recurring-schedules/new` (state `review`) | step | `Voltar` → `setStep('pattern')` (draft kept); primary `Confirmar recorrência` (`Enviando…`); both disabled while submitting | none needed / no beforeunload / topbar back goes to the list and loses the draft, unguarded | caption `Confirme para criar todas as reservas do período de uma vez. Se alguma não estiver disponível, nada é criado.` · no · n/a | caption in pane; `Voltar` correctly used for a step | code | NewRecurringScheduleReview.tsx; NewRecurringSchedulePage.tsx |
| New recurring schedule, result ACTIVE (created) | `/recurring-schedules/new` (state `result`, kind `ACTIVE`) | result | `Voltar à lista` → list; primary `Ver reserva recorrente` | none / no beforeunload / topbar back to the list | caption `Sua recorrência está ativa. As reservas aparecem em Agendamentos.` (repeats the page success message body) · no · n/a | caption in pane | code | NewRecurringScheduleResult.tsx |
| New recurring schedule, result CONFLICT | same route, kind `CONFLICT` | result | `Cancelar` → list (draft dropped); primary `Alterar padrão` (back to pattern) | none (draft lost on leaving) / no beforeunload / topbar back to list | caption `Nenhuma reserva parcial foi criada. Ajuste o padrão ou o período para evitar as datas afetadas.` · no · n/a | caption in pane; `Cancelar` on a result page (the pattern says `Voltar` for results) | code | NewRecurringScheduleResult.tsx |
| New recurring schedule, result CAP_REACHED | same route, kind `CAP_REACHED` | result | `Ver minhas recorrências` → list; primary `Alterar padrão` | none / no beforeunload / topbar back to list | caption `Nada foi criado. Encerre uma recorrência que você não usa mais ou altere o padrão.` · no · n/a | caption in pane | code | NewRecurringScheduleResult.tsx |
| New recurring schedule, result FAILURE | same route, kind `FAILURE` | result | `Cancelar` → list; primary `Tentar novamente` (`Enviando…` while retrying) | none / no beforeunload / topbar back to list | caption `Nada foi criado. O padrão que você montou foi mantido.`; error in the pane feedback slot (`new.failureBody`) · no · n/a | caption in pane; `Cancelar` on a result page | code | NewRecurringScheduleResult.tsx |
| NewRecurringScheduleLayout / `ActionPane` of the creation flow (component) | (component) | n/a | renders the grid and its own `ActionPane({ aside, children })`; required `aside: string` always rendered as `<p>` before the children | n/a / n/a / n/a | caption: structural, the required `aside` prop sources every caption in the six creation-flow pane states · no · n/a (always has buttons) | caption in pane (structural) | code | NewRecurringScheduleLayout.tsx |
| Loyalty (balance, entries, redemptions) | `/loyalty` | detail | none; empty-state CTA `Agendar agora` (only when `canStartBooking`) and entry/redemption row links | n/a / none / none | no pane · n/a · n/a | no form, not in scope (read-only history) | browser | LoyaltyPage.tsx |
| Error boundaries of the my-account tree | `my-account/error.tsx`, `my-account/alerts/error.tsx` (not routes) | n/a | `FeedbackMessage` with retry action `Tentar novamente`; `alerts/error.tsx` renders `AvailabilityAlertListError` | n/a / none / none | no pane · n/a · n/a | no form, not in scope (error boundary, retry action only) | code | MyAccountRouteError.tsx; error.tsx |
| Profile-completion prompt (phone + address) | not under `my-account`: mounted in `app/[slug]/layout.tsx`, overlays every my-account page for a customer with missing phone/address | blocking modal (create-or-edit-from-list: not applicable) | no secondary; primary `Salvar e continuar`; below it a text link `Sair` (logout href, not a cancel) | none (cannot be dismissed on purpose, only exit is logout) / none / none | no pane (inline `BrandedFeedbackMessage`, branded `--ba-*` tree, not `ActionPane`) · n/a · n/a | n/a (out of the dashboard pattern: blocking branded modal) | code | InformationCompletionPrompt.tsx; layout.tsx |
| Info-response form (inside booking detail, INFO_REQUESTED) | `/bookings/[id]` (state with `showInfoFields`) | create-or-edit-from-list | no secondary; pane has `Enviar resposta` (`Enviando...`; `Tentar novamente`) + destructive link `Cancelar solicitação` (cancels the booking, not the form); no `Reagendar` | missing guard: typed response and photos lost on any exit / no beforeunload / topbar back unguarded | no caption (buttons + result message only) · no · n/a | missing guard (pane itself matches the pattern: buttons + result only) | code | InfoSubmitForm.tsx; BookingDetailPage.tsx; booking-sections.ts |
| OutcomePage (shared component for result screens) | (component) | result | required `primary` and optional `secondary` links, no secondary-as-cancel | none / n/a / n/a | no caption (pane holds links only, explicit comment in code) · no (`primary` required) · n/a (grid unconditional) | matches (reference pattern in the customer area) | code | OutcomePage.tsx |
| CancelAction (cancel link in booking detail) | (component) used by `/bookings/[id]` | detail | destructive link `Cancelar agendamento` (APPROVED) or `Cancelar solicitação` (PENDING / INFO_REQUESTED) to `<detail>/cancel`; entry to the confirmation | n/a / n/a / n/a | caption: `<p>` free-cancellation deadline note, only for APPROVED with a deadline · no · n/a | caption in pane (deadline note) | code; pane seen in browser | CancelAction.tsx |
| Customer shell chrome (for the whole tree) | all | n/a | n/a | n/a / n/a / see note below | n/a · n/a · n/a | n/a | code | CustomerShell.tsx |

### Sheets and dialogs (label only, code only)

| Sheet or dialog | Primary label | Secondary label → action | Evidence (files) |
|---|---|---|---|
| BookingActionSheetShell (shared shell for the booking sheets) | submit text from the submitLabel prop | cancelLabel shown twice (link-muted top-right and outline at the bottom): closes with no confirmation (Escape and backdrop too); failure shows above the buttons | BookingActionSheetShell.tsx |
| AdminCancelBookingSheet | "Cancelar agendamento" (reason optional) | "Cancelar": closes the sheet; same word as the primary's first word | AdminCancelBookingSheet.tsx |
| RejectBookingSheet | "Rejeitar" | "Cancelar": closes the sheet | RejectBookingSheet.tsx |
| RequestInfoSheet | "Enviar" | "Cancelar": closes the sheet | RequestInfoSheet.tsx |
| NoShowSheet | "Confirmar não comparecimento" | "Cancelar": closes the sheet | NoShowSheet.tsx |
| CorrectNoShowSheet | "Confirmar correção" | "Cancelar": closes the sheet | CorrectNoShowSheet.tsx |
| RecurringDecisionSheet (approve / reject a recurring request) | "Confirmar aprovação" or "Confirmar recusa" ("Enviando…" while submitting) | "Voltar": closes the sheet | RecurringDecisionSheet.tsx |
| OpeningFormSheet ("Abrir dia especial") | "Abrir dia" | "Cancelar": closes the sheet | OpeningFormSheet.tsx |
| ClosureFormSheet ("Bloquear período") | "Bloquear" | "Cancelar": closes the sheet | ClosureFormSheet.tsx |
| ScheduleDateTimeRangeSheet (generic shell of the two above) | submitLabel prop | cancelLabel prop (both callers pass common.cancel, "Cancelar") | ScheduleDateTimeRangeSheet.tsx |
| ScheduleRemovalDialog (generic) | submitLabel prop | "Cancelar" (hard-coded common.cancel): closes the dialog | ScheduleRemovalDialog.tsx |
| RemoveOpeningDialog | "Remover abertura" | "Cancelar" (via ScheduleRemovalDialog) | RemoveOpeningDialog.tsx; ScheduleRemovalDialog.tsx |
| RemoveClosureDialog | "Remover bloqueio" | "Cancelar" (via ScheduleRemovalDialog) | RemoveClosureDialog.tsx; ScheduleRemovalDialog.tsx |
| ReassignSheet ("Reservas a resolver", also opened from the decision panel) | "Reatribuir # reserva(s)" (ICU plural) | "Voltar": closes the sheet | ReassignSheet.tsx |
| CancelSheet ("Reservas a resolver", also opened from the decision panel) | "Cancelar # reserva(s)" (destructive) | "Voltar": closes the sheet | CancelSheet.tsx |
| SlotConflictAlert (in-page alert on detail and reschedule, not a sheet) | "Aprovar neste →" on detail; "Reagendar neste →" on reschedule | "← Voltar sem aprovar" or "← Voltar sem reagendar": ghost button, in place | SlotConflictAlert.tsx; RescheduleBookingPage.tsx |

### Cross-screen notes by slice

**Slice A (bookings, schedule, scheduling exceptions).**

- No screen in slice A has a dirty guard: no dialog on Cancelar, no `onBackOverride` on the topbar back (always a plain Link), no `beforeunload`; Sidebar and BottomNav are unguarded (known, decided out of scope). 5 of 32 rows carry a Cancelar or Voltar that leaves a dirty form with no prompt (Mark complete form, Reschedule form, Reschedule from worklist, New booking step 0, New recurring pattern form).
- 1 row has a wrong label: the New recurring pattern form uses "Voltar" for what is a Cancelar (leaves the flow, discards the draft).
- 2 rows have an empty pane that still reserves the 22rem column: Booking detail NO_SHOW as STAFF (caption only, no button) and STAFF with an open exception or nothing left (renders nothing). The grid is unconditional in every file; both cases were then confirmed in a browser (STAFF on a NO_SHOW booking: a 352 px pane holding a heading and a caption; STAFF with an open exception: a blank 352 px column).
- 14 of 32 rows carry a caption (text line) in the pane; 3 more rows carry a non-button summary block or card, which is a judgment call (Reschedule form, Reschedule from worklist, New booking steps). The "Ações" heading is treated as a heading, not a caption (judgment call). The "Disponível após o término do atendimento ({time})." hint on APPROVED was judged to match (it explains a disabled button).
- Cancelar and topbar back disagree: on Mark complete, Cancelar goes to the Agenda while the topbar back goes to /dashboard/bookings/{id} (confirmed in the browser). On Reschedule from "Reservas a resolver", the topbar back always goes to the list while Cancelar goes to returnHref (code only).
- Sheet dismiss words are inconsistent: "Cancelar" in booking-detail and schedule sheets but "Voltar" in RecurringDecisionSheet, ReassignSheet and CancelSheet (3 of 16 rows); in CancelSheet the primary is "Cancelar # reserva(s)" with "Voltar" as dismiss. No sheet asks before closing, even with a typed reason.
- In the worklist, "Cancelar" is a destructive action (cancel the reservations), the opposite of the pattern's "Cancelar" = leave without doing.
- Three pane styles coexist: shared ActionPane (detail, mark complete, reschedule, recurring layout), hand-rolled rails (BookingOutcomeActionRail, RecurringApprovalActions), and the fixed BulkActionBar; FormActionPane has no caller in this slice. Mobile bars repeat the caption or summary where no mobileActions is passed (Mark complete, Reschedule, recurring layout). Browser coverage: 2 rows fully, 6 rows partly (pane or targets only); all sheets and dialogs are code only.

**Slice B (the other dashboard sections).**

- Create/edit-from-list rows with a missing guard: 5 of 5 plain-FormActionPane forms (Resource create, Resource edit, Service create, Team invite, Staff detail); in the browser each leaves with no dialog on Cancelar, topbar back and Sidebar, and no beforeunload prompt. `FormActionPane` cancelHref is a plain Link with no guard hook.
- Only the Service edit page (all 5 tabs, 6 rows) has a guarded Cancelar, a guarded topbar back and a beforeunload listener; it is the single place that registers beforeunload. Sidebar/BottomNav is unguarded everywhere, including Service edit (documented decision).
- The Settings form has no saved baseline: `initial` is never replaced after a save, so a reset-to-initial "Descartar alterações" would restore pre-save values; the story needs its own saved-baseline state, not only a revert button.
- `getTalkToUsHref()` returns null at every caller (no slug passed), so "Falar com a gente" never renders on Billing Resumo, the page-level billing error, locked feature pages or the locked hotsite card.
- Billing is the only screen that can render with no pane and a full-width tab: its grid class applies only when `hasPane`; 5 rows can render an empty or absent pane (Resumo routinely, Plano read-only, Cobranças, Dados loading, Automática), plus the exempt row with no pane. Every other grid is unconditional.
- 10 rows carry a pane caption (Hotsite detailed tabs, module config, Preview, Preview from module, Service edit inactive, Service deactivate, Settings, Team invite, Staff deactivate, Staff blocked); the caption is desktop-only in the Hotsite, Settings and Team invite rows (the mobile bar has none).
- The locked hotsite module still draws the inspector or drill-down pane (Aplicar / Preview / Cancelar, plus the caption in the detailed view) around the locked card; marked `wrong label`, to confirm in a browser.
- Billing Plano and Dados use "Descartar alterações" in place (no dialog, only while dirty), confirmed in the browser; a dirty draft there is lost on Sidebar exit with no warning (shell guard gap).
- Resource deactivate confirm shows two secondaries on desktop ("Voltar para Recursos" and "Cancelar") but only "Cancelar" on mobile; its "Cancelar" and Staff deactivate's "Cancelar" use router.back() (history-dependent), while Service deactivate's goes to a fixed edit-page Link.
- Judgment calls the verified file flags: the hotsite template dialogs dismissed by "Cancelar" are classed as matching the pattern (other DiscardChangesDialog callers say "Continuar editando"; a product call); Service edit's dialog confirm label equals the page-level reset label "Descartar alterações"; the hotsite visual editor has no pane and its unpublished draft is unguarded (needs browser).

**Slice C (customer account).**

Note: the customer account has no dashboard Sidebar. `CustomerShell` renders a sticky `CustomerTopbar` (brand, or a back link when a page sets `backHrefOverride`; `+ Novo` menu desktop only; avatar menu with `← Site {tenantName}`, `Trocar empresa`, `Sair`), a desktop-only `CustomerTabNav` and a mobile `CustomerBottomNav` rendered only on `/`, `/bookings`, `/loyalty` (items `Início`, `Agendamentos`, `Fidelidade`).

In-app leave paths of a dirty form: topbar back, desktop tab nav, desktop `+ Novo` menu, avatar menu (on mobile only topbar back and avatar menu). None is guarded: no beforeunload, no `DiscardChangesDialog`, no leave-guard hook anywhere in the customer account.

Only two screens hold editable client state a leave would discard: the new-recurring-schedule pattern/review draft and the info-response textarea/photos; the reschedule slot is lost too but holds no typed input.

- The three ConfirmPage confirmations use three different keep labels, none of them `Cancelar`: `Voltar` (booking cancel, `router.back()`), `Manter recorrência` (end, navigates to the schedule detail), `Manter aviso` (alert cancel, navigates to the alert detail); all three are rated `wrong label`.
- The booking-cancel `Voltar` uses history back (`router.back()`), the other two navigate to the detail with `router.push`; the `router.back()` target on a deep link (empty history) was not checked in a browser.
- All three confirmations render the required `asideNote` prop of ConfirmPage as the first `<p>` in the pane (browser-confirmed for the booking cancel: `Tem certeza? O agendamento será cancelado permanentemente.`), so the caption must be removed or moved out of the pane once for all three.
- `Cancelar` on a result page appears on 2 of the 4 new-recurring result states (CONFLICT, FAILURE), against the rule that result pages use `Voltar`; the other result pages here use `Voltar ao agendamento`, `Meus agendamentos`, `Voltar à lista`, `Ver minhas recorrências`.
- The new-recurring-schedule step 1 `Cancelar` is a plain Link with no dialog and no dirty check; the draft starts non-blank (first service, `09:00`, earliest start date), so a dirty check needs a comparison with the initial draft; topbar back, tab nav, `+ Novo` and avatar menu are unguarded exits too. The info-response form is the only other row with `missing guard` (2 rows in total).
- Of the 36 rows, 19 are `caption in pane`, 3 are `wrong label`, 6 are `no form, not in scope`; 7 rows are `browser` and 4 are `code; pane seen in browser`; no row is `empty pane reserves column` or `missing revert` (the 22rem grid is unconditional except on the booking detail, which drops it when there is no pane).
- Judgment calls flagged by the verified file: reschedule form `Voltar ao agendamento` instead of `Cancelar` (a step with nothing typed to lose, Story 1 decides whether it counts as create/edit opened from a list); `Cancelar`/`Cancelar aviso`/`Cancelar solicitação` entry links in lists and details collide with `Cancelar = leave the screen` (record for Story 1/4); the profile-completion modal is out of the dashboard pattern; `FormActionPane` exists but is unused in the customer account.
- Browser did not cover: alert detail and cancel confirmation, recurring-schedule detail and end confirmation, the info-response form, the new-recurring form and its result states (the customer used had only the `Fazer um agendamento` entry), the booking detail closed statuses.

### Not seen in a browser

Customer alerts detail and cancel confirmation, the recurring-schedule detail and end confirmation, the customer info-response form, the customer New recurring form and its result states (the customer used had only the "Fazer um agendamento" entry), the staff New recurring pattern form, every sheet and dialog, the hotsite visual editor's inspector and template dialogs, leads and loyalty sub-screens, the booking detail's closed statuses other than COMPLETED, mobile bars other than the five sampled (Settings, Billing, Team invite, Resource create, Service edit). Their rows say `code`.

### Revisions this audit made to the TD

- **Problem** (the confirmation-page row) is corrected from the code.
- **Story 1** also rules on: sheets and dialogs (the dismiss label), the entry links named "Cancelar…" in lists, whether a step of a flow such as Reschedule counts as a create or edit page, and the summary block in a pane; and it decides the `docs/ANTI_PATTERNS.md` row from these counts (43 captions, 12 missing guards).
- **Story 2** grows from 5 to 10 dashboard screens, removes `FormActionPane`'s `hint`, and makes the topbar back and Cancelar agree. Complexity M becomes L.
- **Story 3** gains the saved baseline and the removal of the Settings caption (the same files).
- **Story 4** loses Staff and Service deactivate (already "Cancelar") and keeps the Resource deactivate duplicate secondary; it takes the customer `ConfirmPage` trio (label and `asideNote` caption together, same files), the two result states and, if Story 1 rules sheets in, the three sheets.
- **Story 5** keeps its options; the count it was waiting for is above: every screen with a form leaves silently through the shell.
- **New Story 6** (the action pane holds buttons and results only) takes the 38 captions the other stories do not touch (43 rows, less Team invite, Settings and the three `ConfirmPage` confirmations) and the two empty-pane cases.
- **New Story 7** (an unsaved-changes guard on the customer account's flows).
- **New Story 8** ⚪ (the customer account's own navigation: tab nav, `+ Novo` menu and avatar menu), so every unguarded exit the audit records has an owning story.
- The dependency graph is updated.

## Story dependency graph

```mermaid
graph TD
  S0[Story 0 audit] --> S1[Story 1 pattern doc]
  S1 --> S2[Story 2 shared leave guard]
  S1 --> S3[Story 3 Settings and Billing stable buttons]
  S0 --> S4[Story 4 confirmation labels]
  S1 --> S4
  S2 --> S6[Story 6 action pane content]
  S4 --> S6
  S3 --> S6
  S2 --> S7[Story 7 customer account guard]
  S6 --> S7
  S2 --> S5[Story 5 shell navigation guard]
  S5 --> S8[Story 8 customer navigation guard]
  S7 --> S8
```

Revised by the Story 0 audit: Stories 6, 7 and 8 are new, Story 4 is smaller, Story 2 is larger. A story that touches a file removes the pane caption in it (Story 2: `FormActionPane`'s `hint` and `InviteForm`; Story 3: the Settings caption; Story 4: `ConfirmPage`'s `asideNote` and its three callers), except the `aside` of `NewRecurringScheduleLayout` and its callers (the staff pattern form, the customer form, review and result states), which Story 6 owns whoever else opens those files, so Story 6 sweeps only what is left and runs after Stories 2, 3 and 4: Story 3 owns the Settings caption, so the global "no pane shows a caption" criterion cannot pass earlier, and Stories 2 and 4 share files with it (the Mark complete and Reschedule rails, the New recurring layout and result files). Story 7 runs after Story 6 for the same reason (the customer New recurring form). Story 3 shares no file with Stories 2, 4 and 5 and can run in parallel with them; only Story 6 waits for it.

---

### Story 0 — Audit every dashboard screen against the pattern ✅ Done

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; this TD's `## Chosen approach`
**Dependencies:** none
**Pattern:** plain composition — no named pattern applies (a read-only audit)

**Description:** Establish where the app really is before anything is changed. Walk every route under `apps/web/app/dashboard/**` (`billing`, `bookings`, `hotsite`, `leads`, `loyalty`, `resources`, `schedule`, `scheduling-exceptions`, `services`, `settings`, `team`, plus `suspended` and the customer-facing confirmation pages this TD names) and, for each screen that has a form, a create or edit page, or a confirmation, record in a findings table: the screen and route, its kind (create or edit from a list, top-level page, confirmation, detail), the secondary button label and what it does, whether unsaved edits are guarded (Cancelar link, topbar back, `beforeunload`, Sidebar and BottomNav), and the verdict against the table in `## Chosen approach` (matches, wrong label, missing guard, missing revert). Read the code first; start the app only with the user's go-ahead (CLAUDE.md §0), and mark which rows were checked in the browser and which only in code. The findings go into this file under `## Audit findings (Story 0)`. The story ends by **revising the TD as a whole**: stories 2 to 5 are re-scoped from the findings (a screen the audit adds to Story 2 or 4, a story the audit shows to be unnecessary, a new story for a pattern gap this TD did not know), and the dependency graph is updated. For every screen with an action pane also record whether the pane carries a caption line, whether it can render empty (no button, no message) and whether the content then still reserves the pane column, against `## Chosen approach`'s rule on what the action pane holds.

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** none

**Files to create/modify:**
- `td/TD75-DASHBOARD-FORM-ACTION-PATTERN.md` (modify: the `## Audit findings (Story 0)` section, the corrected `## Problem` confirmation-page row, the revised stories and graph)
- verify-only (read, never edited): the 33 `apps/web/app/dashboard/**/page.tsx` and the 14 `apps/web/app/[slug]/my-account/**/page.tsx` routes with the components they render; `apps/web/shared/components/ui/action-pane.tsx`, `form-action-pane.tsx`; `apps/web/features/billing/components/BillingActionPane.tsx`, `features/billing/model/billing-tab-action.ts`; `features/customer/components/my-account/ConfirmPage.tsx` and its callers `CancelConfirmPage.tsx`, `RecurringScheduleEndConfirm.tsx`, `AvailabilityAlertCancelConfirm.tsx`; `features/staff/components/team/InviteForm.tsx`; `features/booking/components/dashboard/services/useServiceEditLeaveGuard.ts`; `docs/TESTING_STRATEGY.md` § Running Playwright locally

**Acceptance criteria — product:**
- [ ] Every dashboard route under `apps/web/app/dashboard/**` and every customer-account route under `apps/web/app/[slug]/my-account/**` appears in the findings table, or is listed as "no form, not in scope" with the reason.
- [ ] Each row names its verdict against the pattern and whether it was checked in the code only or in the browser.
- [ ] The later stories name the screens the audit assigned to them.

**Acceptance criteria — technical:**
- Unit:
  - [ ] none — documentation only, no code changes
- E2E:
  - [ ] none — read-only audit; the browser pass below is a manual check, not a spec
- Audit checks (the evidence lives in the TD's findings section; `/mark-done` re-runs 1):
  - [ ] 1. Route completeness: the findings record the sorted, deduplicated route paths of both trees (`find apps/web/app/dashboard -name page.tsx` and the same for `app/[slug]/my-account`); a `diff` of that list against the table's normalized route column is empty, or each absent route is listed "no form, not in scope" with a reason. A route with tabs or conditional states has one row per screen or state.
  - [ ] 2. Mandatory components: one row per `ActionPane` / `FormActionPane` caller (36 files under `features` and `shells` at discovery, specs excluded), customer ones included. `InviteForm.tsx` (passes `hint` to `FormActionPane`) and `ConfirmPage.tsx` with its three callers (a caption inside the pane) are named rows.
  - [ ] 3. Row fields: screen and route; kind (create or edit from a list, top-level, confirmation, detail); secondary label and what it does; guard status per exit (Cancelar, topbar back, `beforeunload`, Sidebar, BottomNav); pane checks (caption line, can render empty, column reserved); verdict (matches, wrong label, missing guard, missing revert); `Checked in` (`code` or `browser`).
  - [ ] 4. A separate label-only table for sheets and dialogs (`BookingActionSheetShell` and its sheets, `ReassignSheet`, `CancelSheet`, `RecurringDecisionSheet`, the schedule opening and closure sheets, `ScheduleRemovalDialog`), no guard analysis.
  - [ ] 5. Browser pass, in a story worktree, on every row code cannot settle (conditional or empty pane, mobile bar, the 22rem column) plus one screen per pane type: Billing (the reference), Settings, `InviteForm`, a customer `ConfirmPage` screen, Resources create (does Cancelar lose edits silently), Service edit (the guarded exits). Rows are marked `browser`; a closing list names what was not seen in a browser. Setup and teardown per `docs/TESTING_STRATEGY.md` § Running Playwright locally: `pnpm infra:e2e`, then `pnpm dev` from the worktree root and `pnpm exec wait-on tcp:localhost:3001 tcp:localhost:3002 tcp:localhost:3000`; afterwards stop the apps by PID (never `pkill -f`), delete the `apps/web/AGENTS.md` and `apps/web/CLAUDE.md` that `next dev` generated, then `pnpm infra:e2e:down`. The user authorised the stack for this story on 2026-12-05; no further ask.
  - [ ] 6. Rework: the `## Problem` confirmation-page row is corrected from the code (staff, resource and service deactivate confirmations already say "Cancelar"; their "Voltar para…" links are on the error or not-found screen); every gap found has an owning story (existing 2 to 5 or a new one); a story left without screens is marked dropped with the reason; the dependency graph is updated; Story 2 records that `useServiceEditLeaveGuard` imports `topbar-status-context` from a `components/` directory, with the fix left to Story 2's own discovery.
- [ ] `pnpm architecture-check` clean (doc pointers), `/docs-audit td/TD75-DASHBOARD-FORM-ACTION-PATTERN.md` clean

**Resolved during story-discovery (2026-12-05):**
- **Pattern:** none: plain composition. Force: none, a read-only audit and a doc revision.
- **Decisions:** 1. Customer scope → all 14 `my-account` pages for labels and guards, on top of the mandatory `ActionPane` / `FormActionPane` screens and the three `ConfirmPage` confirmations (decided by: user); 2. sheets and dialogs → a separate label-only block (decided by: user); 3. verification → code plus a browser pass (decided by: user); 4. the E2E stack may be started and stopped as needed, in a worktree (decided by: user); 5. the route set is the file-system listing, not this story's route list, which omits the dashboard home, `login` and the `bookings/*` sub-routes (evidence: `find`); 6. the TD's confirmation-page claim is corrected from the code (evidence: `DeactivateConfirmPage.tsx:45`, `ResourceDeactivateConfirm.tsx:53`, `ServiceDeactivatePage.tsx:51`); 7. completeness is a path-set diff, not a count (reviewer-accepted).
- **Design review:** n/a: no new component.
- **In scope, named so it is not read as out:** the hotsite editor, visual and detailed (`app/dashboard/hotsite`: `ModuleConfigShell`, `ApplyTemplateDialog`, `HotsiteTemplateGallery`), which already carries "Cancelar" and `DiscardChangesDialog`.
- **Out of scope / Non-goals:** the public and branded routes (`app/[slug]/booking`, `lead-form`, `login`, `servicos`, `bookings/[id]/submit-info`), which use the branded feedback pattern and have no `ActionPane`; `app/select-staff-tenant` and `app/switch-tenant`, which are pick-a-tenant pages with no edits to lose (listed "no form, not in scope" in the findings); any `.ts`, `.tsx` or locale change; editing `docs/ENGINEERING_RULES_FRONTEND.md` (Story 1 owns it); stale labels in `journeys/**`; guard analysis of sheets; a lint rule or detector.
- **Independent review:** Codex, 2 rounds, final VERDICT: CHANGES_REQUESTED, all 5 Important findings accepted and reworked, none rejected, no open disagreement. Round 1 found the `InviteForm` hint caller, the unchecked customer confirmation labels and count-based completeness; round 2 found the browser-pass setup and teardown steps and the stale scratch draft.
- **Not verified:** the exact pt-BR wording of the customer confirmation labels; pane geometry and the guarded exits in a browser (the audit does this).

---

### Story 1 — Write the form-action pattern into the frontend rules ✅ Done

**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model; this TD's `## Chosen approach` and `## Audit findings (Story 0)`
**Dependencies:** Story 0
**Pattern:** plain composition — no named pattern applies (documentation)

**Description:** Add one section to `docs/ENGINEERING_RULES_FRONTEND.md`, "Form actions and unsaved changes", holding the label table of `## Chosen approach` as the rule: the primary button is named for its action; "Cancelar" leaves and asks first only when edits are unsaved (with `DiscardChangesDialog`); "Descartar alterações" resets in place on a top-level page, always present and disabled while clean; "Voltar" is plain navigation. Include the reason for the Billing and Settings choice (a top-level page has nowhere to leave to; Billing has "Cancelar assinatura") and the status of shell navigation (not guarded today, per the 2026-09-18 decision; Story 5 changes this row if it reverses that decision), and point the existing `DiscardChangesDialog` row of the UI layer table at it. Stories 2 to 4 cite this section; nothing else restates it. Whether the rule also needs a row in `docs/ANTI_PATTERNS.md` is decided at discovery from the audit (a recurring miss is a row; a one-off is not): the audit counts 43 of 117 screen rows with a caption in the pane and 12 rows that leave a form with unsaved edits and no prompt, which is recurring by that test. **Rulings the audit leaves to this story** (each is a row of the section, with the audit's rows as evidence): (a) sheets and dialogs: the dismiss label ("Cancelar" in 11 of the 16 rows, "Voltar" in 3, the other two being the shared shell, whose label is a prop, and an in-page alert with "← Voltar sem aprovar") and whether a sheet with a typed reason asks before closing; (b) the entry links named "Cancelar…" in lists and detail pages (`Cancelar solicitação`, `Cancelar aviso`), which collide with "Cancelar = leave the screen"; (c) whether a step of a flow with nothing typed (the customer Reschedule form, "Voltar ao agendamento") is a create or edit page or a step; (d) the confirmation whose primary already says "Cancelar…" (`Cancelar aviso`): what its secondary is called; (e) a summary block in the pane (Reschedule's "De / Para") is or is not allowed beside the buttons. The same section states what the action pane holds: buttons, an action's result message, a live summary of the values the action submits and a one-line reason a button is disabled (never a static caption line), no pane (and no reserved column) when a screen has none of these, and Billing as the reference.

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** none

**Files to create/modify:**
- `docs/ENGINEERING_RULES_FRONTEND.md` (modify: the new section `## Form actions and unsaved changes — …`, placed between `## A form's error or success message lives in the action pane…` and `## Every apps/web route renders per request…`; pointers in the table rows "A confirm / destructive prompt" (`DiscardChangesDialog`) and "The save and cancel buttons of a create or edit form" (`ui/form-action-pane`))
- `docs/ANTI_PATTERNS.md` (modify: one merge-blocking row after the TD57/TD58 web rows, pointing at the new section; its fix column states the label rule, the unsaved-edits rule and the pane rule in one line each)
- `td/TD75-DASHBOARD-FORM-ACTION-PATTERN.md` (modify: this story's contract, `## Chosen approach` pane paragraph, Stories 4, 6 and 7 text; written at discovery)
- `journeys/manager/form-actions.md`, `journeys/customer/form-actions.md`, `journeys/manager/prototypes/form-actions/**`, `journeys/customer/prototypes/form-actions/**` (create: the journey files and the HTML prototypes the user reviews before the rules section is written, per `.copilot/context.md` §15), the two `use-cases.md` rows and two `journeys/README.md` index rows (modify)
- four baseline fixes from the §15 `/docs-audit` of `journeys/` (modify): `journeys/manager/prototypes/billing/dev-notes.md`, `journeys/customer/prototypes/login/dev-notes.md`, `journeys/customer/prototypes/minha-conta/dev-notes.md`, `15g-reagendado.html`, `15j-fora-do-prazo.html`
- verify-only, no change expected: `docs/AGENT_PATTERNS.md` (Pattern #26), `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (§ Tabbed single-page editor pattern), `docs/USE_CASES.md` (UC A4 of the hotsite module config), `journeys/manager/billing.md`, `journeys/manager/prototypes/billing/dev-notes.md`
- not changed on purpose: `.copilot/context.md` (§10 already loads the rules doc whole for dashboard work; the TD decided no new lint rule or detector), `apps/web/**`, `packages/i18n/**`

**Acceptance criteria — product:**
- [ ] The section rules on the five points (a) to (e) above, each with the rule and the audit rows it rests on (screen names and counts written into the section; no `td/` path, no line numbers).
- [ ] The section states each label, what it does and where it applies, and names `DiscardChangesDialog` as the one dialog.
- [ ] A reader can pick the right label for a new create, edit, top-level, confirmation, detail, result or step screen, and for a sheet or dialog, without reading code.
- [ ] The user has reviewed the `form-actions` prototypes (manager and customer) and approved or changed each screen before the section is written; the section matches the approved screens.
- [ ] The section says the action pane holds buttons, result messages, a live summary of the values the action submits and a one-line reason a button is disabled, never a static caption line; and that a screen with none of these has no pane and a full-width content area.

**Acceptance criteria — technical** (documentation: every bullet is a reviewer read or a script, there is no unit or E2E test):
- Unit:
  - [ ] none — documentation only
- E2E:
  - [ ] none — documentation only
- Checks, each named and run before the PR:
  - [ ] `section_rules_on_every_audit_ruling` (reviewer read): one row or bullet per ruling (a) to (e), each with the rule, the screens and the counts it rests on, and the answers in the decisions block below
  - [ ] `section_label_semantics_read` (reviewer read): the prose says what each of "Cancelar", "Descartar alterações", "Voltar" and the primary's own name does and where it applies; a grep that a label is quoted is not enough
  - [ ] `quoted_labels_exist_in_locale` (script): every pt-BR label the section quotes exists in `packages/i18n/locales/pt-BR/web.json`
  - [ ] `section_decision_table_covers_every_screen_kind` (reviewer read): one row per Kind in the audit (create or edit opened from a list, top-level page, confirmation, detail, result, step of a flow) plus sheet and dialog
  - [ ] `section_pane_rule_empty_case_and_exceptions` (reviewer read): states what the pane may hold, the no-pane and full-width case, the live-summary and disabled-button-reason exceptions, and Billing as the reference (`BillingActionPane`, `hasPaneContent` exist: `grep -rn hasPaneContent apps/web/features/billing`)
  - [ ] `section_states_shell_navigation_unguarded` (reviewer read): the status row says Sidebar, BottomNav and MoreSheet navigation is to be guarded (decided 2026-12-06), that Story 5 delivers it, and that until then the shell does not ask
  - [ ] `anti_patterns_row_points_at_section`: the new row's pointer to the new rules section (written as an arrow, the doc path and the section's heading, once the section exists) resolves
  - [ ] `dependent_stories_match_rulings` (grep and read): Stories 2, 4, 6, 7 and `## Chosen approach` agree with every decision below, acceptance criteria included
- [ ] `pnpm architecture-check` clean (`doc-link-integrity`, `doc-detector-citations`, `doc-size-annotations` over the new text)
- [ ] `/docs-audit docs/ENGINEERING_RULES_FRONTEND.md` clean (baseline run before the edit; a finding already in the file is fixed in this change)

**Resolved during story-discovery (2026-12-05):**
- **Pattern:** none: plain composition (one rules section) — force: label and guard decisions are made screen by screen in review today, with no rule to cite.
- **Decisions:**
  1. (a)+(d) Dismiss label next to a cancelling primary → **"Voltar" when the primary action is itself a cancellation ("Cancelar aviso", "Cancelar # reserva(s)", "Cancelar agendamento", "Confirmar cancelamento"), "Cancelar" otherwise**, one rule for sheets and confirmation pages (decided by: user; the alternatives were "Cancelar" everywhere and "Manter …"). Consequences owned by Story 4: `AdminCancelBookingSheet` "Cancelar" → "Voltar"; `ReassignSheet` and `RecurringDecisionSheet` "Voltar" → "Cancelar"; `CancelSheet` unchanged; alert-cancel "Manter aviso" → "Voltar"; recurrence-end "Manter recorrência" → "Cancelar"; booking-cancel keeps "Voltar" (not a wrong label any more, its caption still goes).
  2. (a) A sheet or dialog with typed text does not ask before closing: **sheets and dialogs are exempt from the unsaved-edits rule** (one short field, opened from a screen that is still there) (decided by: user).
  3. (e) The pane may hold **a live summary of the values the action submits and a one-line reason a button is disabled**, never a static caption (decided by: user; revises the 2026-12-05 "buttons and result only" decision in `## Chosen approach`). No screen has to move for it.
  4. (c) The customer Reschedule form (nothing typed, only a slot) is **a step: "Voltar", selection discarded, no prompt** (decided by: user). Criterion for the section: a screen is a create or edit page (guarded "Cancelar") only when it holds typed text, a chosen file or a configured set of values the user would have to rebuild; the staff Reschedule form holds notes, so it is one (Story 2).
  5. (b) Entry actions that cancel a domain thing keep their contextual labels and either presentation (a page or a sheet): "Cancelar solicitação", "Cancelar aviso", "Cancelar agendamento", the worklist's "Cancelar # reserva(s)". The bare "Cancelar" is reserved for a form's leave-the-screen secondary; no rename (decided by: evidence, audit rows "Alerts list", "Alert detail", "CancelAction", the worklist rows; corrected after the independent review, which found the worklist and booking detail open sheets).
  6. `DiscardChangesDialog` stays the one dialog; keep label "Continuar editando", confirm label "Descartar alterações" (the same words as the in-place reset on purpose: both throw away unsaved edits). Evidence: locale keys `discardConfirmKeepEditing` / `discardConfirmDiscardButton`; callers `ServiceEditPage`, `useServiceEditLeaveGuard`, `ModuleConfigShell`, `HotsiteTemplateGallery`, `VisualModuleInspector` (decided by: evidence).
  7. `docs/ANTI_PATTERNS.md` gets one row: a recurring miss by this TD's own test (43 of 117 rows with a caption, 12 with a missing guard) and no lint rule or detector is planned, so the row is what `/pre-pr` and `/pr-review` enforce on a new screen (decided by: evidence).
  8. No `.copilot/context.md` change (decided by: evidence).
  9. The section names only code that survives the TD (`FormActionPane`, `ActionPane`, `DiscardChangesDialog`, `BillingActionPane`, `hasPaneContent`), never `hint`, `asideNote` or `aside`, and lists no non-conforming screens, so `/docs-audit` finds no drift while Stories 2 to 8 are open; it cites TD75 by id only, never by path (the TD is archived when done and `doc-link-integrity` reads paths).
  10. **Stable form buttons** (decided by: user, 2026-12-06): on a top-level form page "Salvar…" and "Descartar alterações" are both on screen whenever the form is editable and "Descartar alterações" is disabled while clean (Settings, Billing Dados, Billing Plano); "Salvar…" is disabled while clean and while saving on Settings and Billing alike (user, 2026-12-06, revising an earlier draft that kept it enabled on Settings); no revert button where the form is not editable. Billing's revert button changes from rendered-only-while-dirty to always present, in Story 3.
  11. **Shell navigation is guarded** (decided by: user, 2026-12-06): the Sidebar, BottomNav and MoreSheet ask with `DiscardChangesDialog`; Story 5 delivers it and picks the mechanism; the section says the shell does not ask until then. The customer account's navigation (Story 8) stays open.
  12. **Deviation recorded at implementation:** `.copilot/context.md` changes by one mechanical edit, the size annotation of `docs/ENGINEERING_RULES_FRONTEND.md` in the two §10 rows (62 KB to 73 KB), because `doc-size-annotations` fails otherwise; decision 8 (no content change to that file) still holds.
- **Design review:** n/a — no new component; placement candidates were a new section in the frontend rules (chosen), extending the feedback section, or `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; likely next changes: Story 5 and Story 8 edit one status row; a new label is one table row.
- **Out of scope / Non-goals:** any `apps/web` or locale change; fixing a deviating screen (Stories 2 to 8); the shell-navigation decision (Story 5); a lint rule or detector for the pattern; `.copilot/context.md`.
- **Independent review:** Codex, 1 round, `VERDICT: BLOCKED_NEEDS_DECISION` (0 critical, 5 important, 2 minor); every finding re-verified and accepted (ruling (b) corrected, rulings (a), (c), (e) put to the user, two semantic checks added, the fifth `DiscardChangesDialog` caller recorded); the user's answers confirmed the recommendations, so no second round.
- **Not verified:** each sheet's exact labels (the audit's table was relied on; Story 4's discovery re-reads them); browser behaviour; whether `/docs-audit` already has findings on the rest of `docs/ENGINEERING_RULES_FRONTEND.md`; the audit's row counts were not recounted.

---

### Story 2 — A shared unsaved-changes guard for create and edit pages opened from a list ✅ Done

**Agent:** frontend-ts
**Complexity:** L (was M: the Story 0 audit grew it from 5 screens to 10)
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` (the "Form actions and unsaved changes" section that Story 1 adds) and § UI layer model; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `docs/CODE_STANDARDS.md`
**Dependencies:** Story 0, Story 1
**Pattern:** plain composition — one shared hook that the forms call; no named pattern applies

**Revised by the Story 0 audit.** Five dashboard screens are added to the five below, all of which leave a form with unsaved edits and no prompt (`## Audit findings (Story 0)`): the booking Mark complete form (`MarkCompleteBookingPage.tsx`, `MarkCompleteActionRail.tsx`: line prices, loyalty points, photos, notes), the booking Reschedule form (`RescheduleBookingPage.tsx`, `RescheduleActionRail.tsx`), the Reschedule form opened from "Reservas a resolver" (`SchedulingExceptionReschedulePage.tsx`), the New booking chooser step 0 (`NewBookingChooserPage.tsx`, `CustomerChooserStep.tsx`: the guest fields) and the staff New recurring pattern form (`NewRecurringScheduleForStaff.tsx`), whose "Voltar" leaves the whole flow and drops the draft, so it becomes "Cancelar" with the dialog. Also in this story: `FormActionPane`'s `hint` prop is removed together with `InviteForm`'s caption (the pane rule; the prop is the only way the shared pane carries a caption line). The caption is the only place that says the invitation expires in 7 days and that the person must sign in with the same e-mail, so that text moves into the form body next to the e-mail field instead of being deleted. On Mark complete and on the Reschedule form opened from the worklist the topbar back and Cancelar go to the same place (browser: today Mark complete's Cancelar goes to the Agenda and the topbar back to the booking). The customer account is Story 7, not this one. Layering: `useServiceEditLeaveGuard` imports `useDashboardTopbarStatus` from `shells/dashboard/components/topbar-status-context`; a shared hook may not import a `components/` directory or, from `shared/`, a shell, so how it gets the topbar handle (a parameter, or a thin dashboard adapter around a hook that shares only the dirty and navigation logic) is decided at this story's discovery with both options on the table.

**Description:** Resources create and edit, Service create, Staff detail and Staff invite leave through a plain `cancelHref` link and lose unsaved edits silently, while Service edit guards the same exits with `useServiceEditLeaveGuard` (the Cancelar click, the topbar back button through `onBackOverride`, and `beforeunload`) and `DiscardChangesDialog`. Generalize that hook into a shared one (the list href becomes a parameter; the dirty flag comes from the form) and make `FormActionPane`'s Cancelar use it when the form is dirty, so the four screens, and any screen the audit adds, get the same behavior as Service edit, and Service edit itself uses the shared hook. A form with nothing unsaved leaves at once, with no dialog. The dialog's labels come from the existing keys of the Service edit page, moved to a shared namespace if the audit shows more than the services page needs them. Sidebar and BottomNav navigation stays as it is (Story 5).

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** the dialog's title, description and two button labels in a shared namespace of `packages/i18n/locales/{pt-BR,en}/web.json` (both locales), or none if the existing services keys are reused; no migration, env var or flag.

**Files to create/modify** (locked at discovery, 2026-12-06):
- `apps/web/shared/lib/unsaved-changes/use-unsaved-changes-guard.ts` + `.spec.tsx` (create: the shell-agnostic core hook `useUnsavedChangesGuard({ isDirty, leaveHref, setOnBackOverride? })`; returns `{ discardConfirmOpen, closeDiscardConfirm, handleCancelClick, handleConfirmDiscard }`; owns the dialog state, the `beforeunload` listener and the topbar-back registration through the setter it is given; imports no shell, feature or `components/` directory)
- `apps/web/shells/dashboard/components/use-dashboard-leave-guard.ts` + `.spec.tsx` (create: the dashboard adapter `useDashboardLeaveGuard(isDirty, leaveHref)`; reads `useDashboardTopbarStatus()?.setOnBackOverride` and calls the core; Story 5 extends this file)
- `apps/web/features/booking/components/dashboard/services/useServiceEditLeaveGuard.ts` (delete: replaced by the adapter; `ServiceEditPage.tsx` switches to it with `/dashboard/services`, behaviour unchanged) and, if one exists, its spec (move onto the adapter)
- `apps/web/shared/components/ui/form-action-pane.tsx` + `.spec.tsx` (modify: new optional `onCancelClick` prop on the Cancelar link in the desktop pane and the mobile bar; the `hint` prop and its `<hr>` block are removed; the pane renders no dialog, it is a `ui/` primitive and may not import a shell)
- `apps/web/features/booking/components/dashboard/services/ServiceEditPage.tsx` (modify), `ServiceEditPage.spec.tsx`, `ServiceEditPage.legs.spec.tsx` (verify-only: they mock navigation and the topbar context, not the old hook)
- `apps/web/features/booking/components/dashboard/resources/ResourceCreateForm.tsx`, `ResourceEditFormFields.tsx` (modify; `ResourceEditForm.tsx` verify-only: it sets `backHrefOverride`, which the guard's `onBackOverride` outranks) and their specs
- `apps/web/features/booking/components/dashboard/services/ServiceCreatePage.tsx` (modify) and its spec
- `apps/web/features/staff/components/team/StaffDetailPage.tsx`, `InviteForm.tsx` (modify: `InviteForm` also drops the `hint` caption and shows the 7-day-expiry and same-e-mail text in the form body next to the e-mail field) and their specs
- `apps/web/features/booking/components/dashboard/bookings/mark-complete/MarkCompleteBookingPage.tsx`, `MarkCompleteActionRail.tsx` (modify; the rail's Cancelar link goes through `onCancelClick`); `apps/web/features/booking/hooks/useMarkCompleteLoyalty.ts`, `useMarkCompleteSubmission.ts` (modify only if the page cannot read prices, points, photos and notes from what they already return; decided by the first spec that needs it) and their specs
- `apps/web/app/dashboard/bookings/[id]/complete/page.tsx` (modify: `backHref` becomes the booking detail with the validated `returnTo` kept, as `reschedule/page.tsx:34` does with `appendReturnTo`) and a unit test of that derivation
- `apps/web/features/booking/components/dashboard/bookings/reschedule/RescheduleBookingPage.tsx`, `RescheduleActionRail.tsx`; `.../scheduling-exceptions/SchedulingExceptionReschedulePage.tsx`; `.../bookings/new-booking/NewBookingChooserPage.tsx`, `CustomerChooserStep.tsx` (modify: the step reports its dirty state to the page through an `onDirtyChange` callback, the same shape as `useServiceDetailsForm`'s); `.../bookings/recurring/NewRecurringScheduleForStaff.tsx` (modify: "Voltar" becomes "Cancelar" with the guard); each with its spec
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (modify, both in the same change: the shared dialog title, keep and discard labels in one shared namespace, per-surface descriptions naming what would be lost, the invite text if it moves key, the staff New recurring "Cancelar")
- `apps/web/e2e/resources-manage.spec.ts` (modify: one new `test` on Resources create; a `test.step` of the existing test is not possible because that test ends on the deactivated state and the dialog flow needs a fresh clean form)
- `docs/ENGINEERING_RULES_FRONTEND.md` (modify: the sentence "Until TD75 Story 2 generalises `useServiceEditLeaveGuard` ..." in § Form actions and unsaved changes now names the shared guard and its dashboard adapter) and `docs/AGENT_PATTERNS.md` (modify: the canonical-source pointer to `useServiceEditLeaveGuard.ts` in the "leave guard" pattern)
- `td/TD75-DASHBOARD-FORM-ACTION-PATTERN.md` (modify: this contract)
- **Added at implementation** (each is a file the work could not ship without; the shipped hook also returns `requestLeave`, for a Cancelar that is a button): `apps/web/shared/components/UnsavedChangesDialog.tsx` + spec (the dialog with the shared labels, used by every guarded page); `apps/web/features/booking/model/mark-complete-dirty.ts` + spec; `apps/web/features/booking/model/recurring-staff-dirty.ts` + spec (the staff pattern form's dirty rule: the resources the form preselects are not edits); `apps/web/features/booking/model/booking-navigation.ts` + spec (`bookingActionHrefs`, the Cancelar, topbar back and result targets of Mark complete and Reschedule, used by both route pages: `complete/page.tsx` and `reschedule/page.tsx`); `AfterServicePhotoUpload.tsx` (`onUploadingChange`: a photo still uploading is not in the list yet) and `useMarkCompleteSubmission.ts` (a failed refresh after the completion no longer undoes it); `apps/web/test-utils.tsx` (`registeredTopbarBack`); `apps/web/e2e/team-manage.spec.ts` (its Cancelar after an edit now confirms the discard); the `common.unsavedChanges` locale keys.
- not changed: `DiscardChangesDialog.tsx` (labels stay props), the hotsite callers, `SettingsFormActions.tsx` (Story 3), the customer account (Story 7), the Sidebar, BottomNav and MoreSheet (Story 5)

**Acceptance criteria — product:**
- [ ] On Resources create and edit, Service create, Staff detail and Staff invite, pressing "Cancelar" (or the topbar back button) with unsaved edits asks "Continuar editando" or "Descartar alterações"; keeping editing stays on the page with the edits, discarding leaves for the list.
- [ ] With nothing edited, "Cancelar" leaves at once, with no dialog.
- [ ] Reloading or closing the tab with unsaved edits shows the browser's own prompt.
- [ ] Service edit behaves exactly as before.
- [ ] The five screens the audit added (Mark complete, Reschedule, Reschedule from the worklist, New booking step 0, the staff New recurring pattern form) behave like the first five: Cancelar and the topbar back ask when dirty and leave at once when clean; the staff New recurring pattern form's button reads "Cancelar".
- [ ] On Mark complete and on the Reschedule form opened from the worklist, Cancelar and the topbar back lead to the same page.
- [ ] `FormActionPane` has no `hint` prop and the Team invite pane holds only its buttons and its result message.
- [ ] The Team invite form still tells the manager that the invitation expires in 7 days and that the person must sign in with the same e-mail, now in the form body.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `use-unsaved-changes-guard.spec.tsx`: `dirty_click_opens_dialog_and_does_not_navigate`; `clean_click_navigates_and_opens_nothing` (negative guarantee); `confirm_closes_dialog_and_navigates_to_leaveHref`; `keep_editing_closes_dialog_and_stays`; `beforeunload_prevented_only_while_dirty_and_listener_removed_on_unmount`; `topbar_back_registered_via_setter_dirty_opens_dialog_clean_navigates`; `topbar_back_cleared_on_unmount_and_on_route_change`
  - [ ] `use-dashboard-leave-guard.spec.tsx`: `reads_setOnBackOverride_from_topbar_context`; `works_without_a_topbar_provider`
  - [ ] `form-action-pane.spec.tsx`: `cancel_link_calls_onCancelClick_on_desktop_and_mobile`; `without_onCancelClick_cancel_is_a_plain_link` (negative guarantee); `renders_no_caption_line`
  - [ ] one spec per migrated form, each with `dirty_cancel_shows_dialog`, `keep_editing_keeps_values`, `untouched_cancel_leaves_without_dialog`, `edit_then_revert_to_initial_is_clean`, `dirty_topbar_back_shows_dialog`, `failed_save_stays_guarded`: Resources create, Resources edit (baseline seeded from the loaded resource), Service create, Staff detail (baseline from `staff`), Staff invite, Reschedule, Reschedule from the worklist, New booking step 0 (guest fields and customer pick; `onDirtyChange` reaches the page so Cancelar and the topbar back agree; continuing to the next step does not prompt), staff New recurring (baseline is the initial draft: `serviceId` of the first service and the default time and date, not empty; untouched form is clean; a refusal or outcome returns to an editable form that is still guarded)
  - [ ] Mark complete spec: each of line prices, loyalty points, photos and notes independently makes the form dirty; an unchanged pre-existing photo list is clean; `result_view_in_place_is_not_guarded` (after a successful completion the dirty flag is cleared, back and `beforeunload` do not prompt); a failed completion stays guarded
  - [ ] `InviteForm.spec.tsx`: `pane_holds_only_buttons_and_result` and `form_body_shows_expiry_and_same_email_text` (pt-BR and en)
  - [ ] `complete/page` derivation unit test: `cancel_and_topbar_back_both_go_to_booking_detail_keeping_validated_returnTo`; an invalid `returnTo` falls back; worklist reschedule: Cancelar and topbar back both equal `returnHref`
  - [ ] `ServiceEditPage.spec.tsx` and `.legs.spec.tsx` stay green on the adapter (behaviour unchanged, `/dashboard/services` leave target)
  - [ ] locale parity: the new dialog keys exist in both `pt-BR` and `en` (the existing i18n exhaustiveness test covers it)
- Tenant isolation: none, no data access changes
- E2E:
  - [ ] `resources-manage.spec.ts` new test `create_resource_cancel_asks_when_dirty`: open create, edit a field, Cancelar, dialog shown, "Continuar editando" keeps the value, Cancelar again, "Descartar alterações" lands on the Resources list; the other screens are unit-proven because the dialog is the shared component
- Observability: none
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean (the TD58-S14 and S15 layer rules hold for the two new files)
- [ ] `pnpm architecture-check` clean (doc edits)

**Resolved during story-discovery (2026-12-06):**
- **Pattern:** a shell-agnostic core hook plus a thin dashboard adapter (ports-and-adapters in miniature) — force: the customer account (Story 7) has no `onBackOverride`, so the guard's dialog, dirty and `beforeunload` logic must not import the dashboard shell, while ten dashboard forms must not repeat the topbar wiring and Story 5 needs one place to register dirty state with the shell.
- **Decisions:**
  1. Hook layering → core in `shared/lib/unsaved-changes/`, adapter `useDashboardLeaveGuard` beside `topbar-status-context` (decided by: user; the alternative was the core alone with each caller passing the setter; reviewer leaned the same way).
  2. Mark complete and the worklist reschedule: Cancelar and the topbar back both go to the screen the action was opened from: the booking detail with the validated `returnTo` for Mark complete, `returnHref` for the worklist (decided by: user; reviewer-accepted; adds the `complete/page.tsx` change).
  3. Dirty baseline is the form's actual initial values captured once (empty defaults on a create form, the loaded entity on an edit form, the initial draft with its non-empty defaults on staff New recurring), compared by value so typing then reverting is clean; not a "touched" flag from `feedback.edit` (decided by: evidence, `NewRecurringScheduleForStaff.tsx:67`; reviewer-accepted).
  4. A successful save that redirects needs no bypass, because the guard intercepts only Cancelar, the topbar back and `beforeunload`, not `router.push`. A page that shows its result in place (Mark complete's success view, Reschedule's `rescheduled`, New recurring's outcome) clears the dirty flag when the result renders; a failed save keeps it (decided by: evidence, `useServiceEditLeaveGuard.ts`; reviewer-accepted).
  5. `FormActionPane` stays a `ui/` primitive: it takes `onCancelClick` and renders no dialog; the page renders `DiscardChangesDialog` as `ServiceEditPage` does (decided by: evidence, the TD58-S15 lint block in `eslint.config.js`).
  6. New booking step 0: the chooser step owns the editable state and reports dirty to the page through `onDirtyChange`, so Cancelar and the topbar back share one flag (decided by: evidence, `useServiceDetailsForm`'s `onDirtyChange`; reviewer-accepted).
  7. Scope: the staff New recurring pattern form is in this story; the customer New recurring and info-response forms are Story 7 (decided by: evidence, this TD).
- **Design review:** guard → no I/O port; the second adapter is Story 7's customer adapter; provided by the caller passing the setter or the adapter reading the context (no module state). Likely next changes: Story 5 shell guard (the adapter and the topbar context, 2 to 3 files); Story 7 customer guard (one new adapter, the core unchanged). Load: n/a — not a hot path.
- **Out of scope / Non-goals:** the Sidebar, BottomNav and MoreSheet guard (Story 5); the customer account (Stories 7 and 8); the Settings and Billing revert buttons (Story 3); confirmation labels (Story 4); sheets and dialogs (exempt by the rule); any lint rule or detector.
- **Independent review:** Codex, 1 round, `VERDICT: BLOCKED_NEEDS_DECISION` (0 critical, 5 important, 0 minor); every finding re-verified or accepted (the recurring baseline, the in-place result, the chooser state ownership, the `complete/page.tsx` file, the scope question corrected) and the two decision points went to the user, who confirmed the recommendations, so no second round.
- **Not verified:** which of `useMarkCompleteLoyalty`/`useMarkCompleteSubmission` must expose more for a dirty flag; whether per-form specs already exist (each form's spec is "existing or new"); runtime precedence of `onBackOverride` over `backHrefOverride` on Resources and Staff detail (read from `Topbar.tsx:46-90`, not run); browser behaviour.

---

### Story 3 — Stable "Salvar" and "Descartar alterações" on Settings and the Billing Dados and Plano tabs ✅ Done

**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` (the "Form actions and unsaved changes" section that Story 1 adds); `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys; the Billing precedent `apps/web/features/billing/components/BillingPlanTab.tsx` (`revert`)
**Dependencies:** Story 1
**Pattern:** plain composition — no named pattern applies

**Revised by the Story 0 audit.** Settings has no dirty flag and no saved baseline: `SettingsForm.tsx` seeds its values from `initial` once and never replaces `initial` after a save, so a reset to `initial` would restore the values from before the last save; the baseline must become state. Its primary reads "Salvar configurações" (key `dashboard.settingsPage.submit`), not "Salvar". The pane also carries a caption line (`actionHint`, in `SettingsActionPane`), which this story removes together with the key, since the pane rule is buttons and results only and the file is already open. The mobile bar has no caption, so only the desktop pane changes.

**Description:** Settings (`/dashboard/settings`) has only "Salvar configurações" (`SettingsFormActions.tsx`), so an edit can only be undone by editing it back by hand. Add "Descartar alterações" beside it. "Salvar configurações" is disabled while the form equals the last saved values and while saving, like Billing's Salvar (decided with the user, 2026-12-06, revising the discovery draft that kept it enabled). "Descartar alterações" is always on screen, disabled while the form equals the last saved values and enabled once it differs; "Descartar alterações" resets every field (including the hours editor and the sections a manager may not see) to those values, clears any save message, stays on the page, and opens no dialog. The dirty state and the saved baseline come from the form's own state; how the Settings form tracks them today (`SettingsForm.tsx` and its sections) is verified at discovery. The label comes from a locale key in both locales.

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** one "Descartar alterações" key under the settings namespace of `packages/i18n/locales/{pt-BR,en}/web.json` (both locales); no migration, env var or flag.

**Files to create/modify:**
- `apps/web/features/platform/hooks/useSettingsFormState.ts` + `.spec.tsx` (create: the form values, the saved baseline, the field setters, `dirty`, `discard`, `markSaved`; sibling hooks live in this folder, e.g. `useSettingsZipLookup.ts`)
- `apps/web/features/platform/components/settings/SettingsForm.tsx` + `.spec.tsx` (modify: use the hook, mark the save, pass `dirty` and `onDiscard` to the pane)
- `apps/web/features/platform/components/settings/SettingsFormActions.tsx` + `.spec.tsx` (modify: "Descartar alterações" in the desktop pane and as a row with "Salvar configurações" in the mobile bar, `data-testid` `settings-discard-desktop` / `settings-discard-mobile`; the `actionHint` paragraph and its `<hr>` are removed; Salvar and Descartar share one disabled condition, `!dirty || isSubmitting`)
- `apps/web/features/platform/hooks/useSettingsZipLookup.ts` + `.spec.tsx` (modify: every postal-code change and every discard invalidates the pending lookup; today only an 8-digit code bumps the sequence)
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (modify: add `dashboard.settingsPage.discard`, remove `dashboard.settingsPage.actionHint`)
- `apps/web/features/billing/components/BillingIdentityForm.tsx` and `BillingPlanTab.tsx` (modify: the revert button is always in the list, `disabled: !dirty || isPending`; Salvar is not touched) with `BillingIdentityTab.spec.tsx` (line 187), `BillingPlanTab.spec.tsx` (lines 252 and 389), which assert the button absent while clean, and `BillingIdentityForm.spec.tsx` (verify)
- `apps/web/e2e/settings.spec.ts` (modify: one `test.step` inside "edits fields across sections and the new values survive a reload")
- Already edited at discovery (uncommitted until the discovery commit, do not redo): `docs/ENGINEERING_RULES_FRONTEND.md` (Stable form buttons, table row), this file, `journeys/manager/form-actions.md`, `journeys/manager/prototypes/form-actions/dev-notes.md`, `03-settings-clean.html`
- verify-only: `apps/web/e2e/billing-missing-feature.spec.ts` (saves from a locked-sections page: it edits the e-mail first, because Salvar is disabled while clean), `journeys/manager/prototypes/configuracoes/*.html` (older prototype that still draws the caption; superseded by `form-actions/`)

**Acceptance criteria — product:**
- [ ] With no edit, Settings shows a disabled "Salvar configurações" and a disabled "Descartar alterações", and the pane holds no caption line.
- [ ] After an edit, "Descartar alterações" is enabled; pressing it restores every field to the last saved values, disables it again, clears any message and does not leave the page or open a dialog.
- [ ] On Billing Dados (form loaded) and Plano (editable), "Descartar alterações" is on screen and disabled while clean and enabled while dirty; in Plano read-only and the loading, error and provisioning states of both tabs there is no revert button.
- [ ] After a successful save, the saved values are the new baseline: editing and discarding returns to them, not to the values from before the save.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `SettingsFormActions.spec`: "Salvar configurações" and "Descartar alterações" are both disabled while clean, enabled while dirty and disabled while saving; the mobile bar holds both buttons; no caption renders
  - [ ] `useSettingsFormState.spec`: typing a value and typing it back is clean; `discard` restores values and `markSaved` moves the baseline
  - [ ] `SettingsForm.spec`: discard restores a text field, the hours editor and a toggle, clears the message and the field errors, and renders no dialog
  - [ ] `SettingsForm.spec`: after a save of `"  Shop  "` and a lowercase state the screen shows `Shop` and the uppercase state, the form is clean, and discard keeps them (the baseline is the server response, not the typed values)
  - [ ] `SettingsForm.spec`: an edit typed while the save is in flight stays dirty after the save settles, and the baseline advances
  - [ ] `SettingsForm.spec`: a failed save leaves the baseline and the values as they were
  - [ ] `SettingsForm.spec`: a partial rename failure leaves the name dirty and discard returns the previous name
  - [ ] `SettingsForm.spec`: with a locked section, a save sends none of its keys and discard leaves the section as it was
  - [ ] `SettingsForm.spec`: re-rendering with a different `initial` after an edit does not move the baseline (`docs/ENGINEERING_RULES_FRONTEND.md` § What a guarded form measures its edits against)
  - [ ] `useSettingsZipLookup.spec` and `SettingsForm.spec`: a lookup that resolves after discard, or after the postal code was shortened again, does not change the address or re-dirty the form
  - [ ] `BillingIdentityTab.spec` and `BillingPlanTab.spec`: "Descartar alterações" is listed and disabled while clean, enabled while dirty, disabled while pending; absent on read-only Plano and in the loading, error and provisioning states
- E2E:
  - [ ] a `test.step` in `settings.spec.ts` "edits fields across sections…": change a field, "Descartar alterações", the field is back and "Descartar alterações" is disabled again (no new test: the route and the login are the same)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-06):**
- **Pattern:** none: plain composition — force: Settings has no saved baseline and `SettingsForm` is at about 190 of the 200-line function cap, so the values, baseline and reset move to a hook as `docs/ENGINEERING_RULES_FRONTEND.md` § Form actions and unsaved changes requires.
- **Decisions:** 1. Salvar and Descartar are both disabled while clean and while saving on every top-level page (decided by: user, 2026-12-06: the discovery draft kept Salvar enabled on Settings, and the user then found Settings and Billing inconsistent). 2. Billing's Salvar is not touched (Dados already disables it while clean, Plano also needs a quote); only the revert button becomes always listed (decided by: evidence, `BillingIdentityForm.tsx`, `BillingPlanTab.tsx`). 3. After a settings save the baseline is `toSettingsFormValues(response)`, since the request is normalized (name trimmed, address trimmed, state uppercased: `settings-form-validation.ts:29`, `settings-form-address-validation.ts:67`); the screen follows it unless the values changed during the save; with a rename failure the name keeps the previous baseline (decided by: reviewer-accepted). 4. Every postal-code change and every discard invalidates a pending lookup (decided by: reviewer-accepted; folded into this story as the root-cause fix of a stale-result race). 5. Mobile bar: one row, Descartar left of Salvar (`journeys/manager/prototypes/form-actions/12-mobile-bars.html:53`). 6. E2E: a step of the existing edit test, not a new test.
- **Design review:** `useSettingsFormState` — candidates: inline state in `SettingsForm` (rejected: past the function cap) or a hook (chosen); no port, pure state; next likely changes: a new settings field touches `settings-form-types.ts` and `toSettingsFormValues` only, and Story 5's shell guard passes the hook's `dirty` to `useDashboardLeaveGuard`.
- **Out of scope / Non-goals:** the shell-navigation guard on Settings (Story 5); Billing's Salvar enablement (it already follows the rule); the older `journeys/manager/prototypes/configuracoes/` prototype.
- **Independent review:** Codex, 2 rounds, final VERDICT: CHANGES_REQUESTED (round 2: 1 Important accepted and folded in, 1 rejected as a misreading of the draft, 1 Minor accepted); the two rounds are the ceiling, nothing is left contested.
- **Not verified:** whether the `updateTenantSettings` mock in `SettingsForm.spec` can return a full `TenantSettingsResponse`; whether the contact e-mail field is unlocked for every billing profile if the E2E step uses it (`settings-locked-sections.ts`); the both-locale exhaustiveness test on a removed key.

---

### Story 4 — Align the labels of the confirmation pages and sheets ✅ Done

**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` (the "Form actions and unsaved changes" section that Story 1 adds); this TD's `## Audit findings (Story 0)`
**Dependencies:** Story 0, Story 1
**Pattern:** plain composition — no named pattern applies

**Description:** Confirmation pages and sheets for destructive actions do not agree on their secondary button, and the customer confirmations carry a caption in the pane. By the pattern (Story 1's rulings (a) and (d), decided 2026-12-05), a confirmation's or sheet's secondary button is "Cancelar" (leave without doing the thing; there are no edits to guard), except when the primary action is itself a cancellation ("Cancelar aviso", "Cancelar # reserva(s)", "Cancelar agendamento", "Confirmar cancelamento"), where it is "Voltar" so no screen shows two buttons that both start with "Cancelar"; "Voltar" is also for a result page or a step of a flow, and the pane holds buttons and results only. This story renames the labels on the pages listed above, keeps each page's destination (Resource deactivate excepted), and removes `ConfirmPage`'s caption. Wording and locale keys move in both locales, and each page's spec asserts the label.

**Revised by the Story 0 audit.** The dashboard confirmations already say "Cancelar" (Staff and Service deactivate, browser-confirmed; the "Voltar para…" links are on error and not-found screens), so they are out, except the Resource deactivate confirm, which shows two secondaries on desktop ("Voltar para Recursos" and "Cancelar") and one on mobile and whose "Cancelar" is `router.back()` (history-dependent): it keeps one "Cancelar" with a fixed destination, the same on both widths. **Revised again by the Story 1 discovery (2026-12-05).** The rule is "Voltar" when the primary is itself a cancellation, "Cancelar" otherwise (Story 1 decision 1). So: `CancelConfirmPage.tsx` (primary "Confirmar cancelamento") keeps "Voltar" and is no longer a wrong label, only its caption goes (and its `router.back()` destination is checked here, as the audit asks); `AvailabilityAlertCancelConfirm.tsx` ("Manter aviso", primary "Cancelar aviso") becomes "Voltar"; `RecurringScheduleEndConfirm.tsx` ("Manter recorrência", primary "Encerrar recorrência") becomes "Cancelar"; all three go through `ConfirmPage.tsx`, whose required `asideNote` caption is removed in the same change (label and caption share the files). The "Cancelar" on the CONFLICT and FAILURE result states of `NewRecurringScheduleResult.tsx` are result pages and say "Voltar". The dashboard sheets the audit lists are in this story now: `AdminCancelBookingSheet.tsx` ("Cancelar agendamento" primary) "Cancelar" → "Voltar"; `ReassignSheet.tsx` and `RecurringDecisionSheet.tsx` "Voltar" → "Cancelar"; `CancelSheet.tsx` ("Cancelar # reserva(s)" primary) keeps "Voltar"; the other sheets and dialogs already say "Cancelar" and stay. Sheets and dialogs never ask before closing (Story 1 decision 2). Complexity: S for the confirmations alone, M with the three sheets and their specs; revisit at discovery.

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** label keys changed or added in `packages/i18n/locales/{pt-BR,en}/web.json` (both locales), the list set by the audit; no migration, env var or flag.

**Files to create/modify:**
- `apps/web/features/booking/components/dashboard/resources/ResourceDeactivateConfirm.tsx` + `.spec.tsx` (modify: one "Cancelar" link to `/dashboard/resources` on both widths, the "Voltar para Recursos" link removed)
- `apps/web/features/customer/components/my-account/ConfirmPage.tsx` + `.spec.tsx` (modify: `asideNote` prop and its `<p>` removed)
- `apps/web/features/customer/components/my-account/CancelConfirmPage.tsx` + `.spec.tsx` (modify: caption removed, stale `confirmNote` fixture removed; "Voltar" and its `router.back()` stay)
- `apps/web/features/customer/components/my-account/RecurringScheduleEndConfirm.tsx` + `.spec.tsx` (modify: secondary `common.cancel`, caption removed)
- `apps/web/features/customer/components/my-account/AvailabilityAlertCancelConfirm.tsx` + `.spec.tsx` (modify: secondary `common.back`, caption removed; the spec click on `cancelKeep` updated)
- `apps/web/features/customer/components/my-account/NewRecurringScheduleResult.tsx` + `.spec.tsx` (modify: the CONFLICT and FAILURE list links use `new.backButton`)
- `apps/web/features/booking/components/dashboard/bookings/sheets/AdminCancelBookingSheet.tsx` + `.spec.tsx` (modify: `cancelLabel` = `common.back`)
- `apps/web/features/booking/components/dashboard/scheduling-exceptions/ReassignSheet.tsx` + `.spec.tsx` (modify: `cancelLabel` = `common.cancel`)
- `apps/web/features/booking/components/dashboard/bookings/recurring/RecurringDecisionSheet.tsx` + `.spec.tsx` (modify: `cancelLabel` = `common.cancel`)
- `apps/web/features/booking/components/dashboard/scheduling-exceptions/CancelSheet.spec.tsx` (modify: pins the "Voltar" label; `CancelSheet.tsx` itself is verify-only)
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (modify: delete `customer.cancelConfirm.confirmNote`, `customer.recurringSchedules.endAside`, `customer.recurringSchedules.endKeep`, `customer.alerts.cancelAside`, `customer.alerts.cancelKeep`, `dashboard.recurringApproval.sheetBack`, `dashboard.resourcesPage.backToResources`)
- verify-only: `apps/web/e2e/**` (no step clicks the old labels, grepped), `DeactivateConfirmPage.tsx` (staff) and `ServiceDeactivatePage.tsx` (already "Cancelar"), `BookingDecisionPanel.spec.tsx`, `journeys/{customer,manager}/prototypes/form-actions/` dev-notes

**Acceptance criteria — product:**
- [ ] Every confirmation page and sheet named in the revision blocks follows Story 1's rule: secondary "Voltar" when the primary is itself a cancellation (alert-cancel, booking-cancel, `AdminCancelBookingSheet`, `CancelSheet`), "Cancelar" otherwise (recurrence-end, `ReassignSheet`, `RecurringDecisionSheet`, the dashboard confirmations); each goes where the old button went (Resource deactivate: one button, same on desktop and mobile).
- [ ] The three customer confirmations show no caption line in the pane.
- [ ] A result page after the action keeps "Voltar" navigation.

**Acceptance criteria — technical:**
- Unit (vitest jsdom; `useTranslations` is mocked to return the key, so a spec asserts the key, `common.back` vs `common.cancel`; the words are the unchanged `common.*` values):
  - [ ] `CancelConfirmPage.spec.tsx`: the secondary is "Voltar" (`backButton`) and calls `router.back()`; no static caption in the normal state and in the failure state, where the error result still renders
  - [ ] `RecurringScheduleEndConfirm.spec.tsx`: the secondary is `common.cancel` and pushes the schedule's detail path; no caption
  - [ ] `AvailabilityAlertCancelConfirm.spec.tsx`: the secondary is `common.back` and pushes the alert's detail path; no caption; the existing click on the old key is updated
  - [ ] `ConfirmPage.spec.tsx`: renders without `asideNote`; the pane holds the two buttons and, on failure, the feedback, and no other text
  - [ ] `NewRecurringScheduleResult.spec.tsx`: CONFLICT and FAILURE show "Voltar" (`backButton`) linking to the list
  - [ ] `AdminCancelBookingSheet.spec.tsx`: both shell dismiss controls (header and footer) show `common.back` and closing calls `onClose`
  - [ ] `ReassignSheet.spec.tsx` and `RecurringDecisionSheet.spec.tsx`: the dismiss controls show `common.cancel` and close
  - [ ] `CancelSheet.spec.tsx` (negative guarantee, holds by construction): the dismiss controls keep the `back` key
  - [ ] `ResourceDeactivateConfirm.spec.tsx`: exactly one secondary in the desktop pane and one in the mobile pane, a link to `/dashboard/resources` (not `router.back()`), no "Voltar para Recursos"
- Integration / tenant isolation: not applicable (labels only, no query, route or endpoint).
- E2E:
  - [ ] no new scenario; `grep` of `apps/web/e2e` finds no step on the old labels; re-run the grep at implementation
- [ ] The dead keys are gone from both locales and `locale-family-key-parity.spec.ts` and the web exhaustiveness specs pass
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Resolved during story-discovery (2026-12-06):**
- **Pattern:** none, plain composition. Force: none; the story is a rename of labels and removal of a prop.
- **Decisions:** 1. Source of the words → reuse `common.back` / `common.cancel` and `customer.recurringSchedules.new.backButton`, delete the per-page keys that held the old words, no renames (decided by: evidence, the keys exist in both locales; reviewer agreed). 2. `ConfirmPage` loses `asideNote`; the consequences each caption stated are already in the page's subtitle or notice, so no text moves (evidence, reviewer-accepted). 3. `CancelConfirmPage` "Voltar" keeps `router.back()`: the story keeps each page's destination except Resource; the audit's check is recorded here, it is history-dependent (a reload or deep link leaves the account) while the topbar back goes to `returnTo ?? /<slug>/my-account/bookings/<id>`; changing it is a separate scope decision (reviewer-accepted, the author's first proposal to change it was withdrawn). 4. The pane test asserts no static caption and keeps failure feedback (reviewer-accepted). 5. No E2E change (grep). 6. Complexity is M.
- **Design review:** no new component; no port; likely next changes: a new confirmation picks `common.*` by the rule (1 file), the pattern's word changes (2 files, both locales); not a hot path.
- **Out of scope / Non-goals:** the booking-cancel back destination; other sheets and dialogs that already say "Cancelar"; staff and service deactivate pages; Story 6's pane captions on other screens; shell navigation guards.
- **Independent review:** Codex via /external-review · 1 round · CHANGES_REQUESTED (0 critical, 2 important, 1 minor, all accepted) · no disagreement left.
- **Not verified:** the two form-actions prototypes' `dev-notes.md` (read first at implementation); that no spec outside the listed ones names a deleted key (the sweep found none; re-grep before deleting).

---

### Story 5 — Guard Sidebar and BottomNav navigation with unsaved edits ✅ Done

**Agent:** frontend-ts
**Complexity:** L (was M: discovery added Settings, Billing and the hotsite editor)
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` (§ Form actions and unsaved changes, § One dialog, and the status of shell navigation; § UI layer model); `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure
**Dependencies:** Story 2, Story 3
**Pattern:** a navigation-interceptor slot in a provider above shell and page (the shape of the topbar status context), consulted by the shell's nav links through `next/link`'s `onNavigate`; the page's own guard registers into it and keeps its own dialog. Force: the shell must not hold per-page state, and a page must never read the shell or build its own interception.

**Description:** Leaving a dirty form through the Sidebar, the BottomNav or the MoreSheet loses the edits silently on every screen, including those with a guard (the 2026-09-18 decision, reversed by the user on 2026-12-06: shell navigation is guarded). Delivered for the ten Story 2 forms (through `useDashboardLeaveGuard`, no change to those pages), Settings, the Billing page (Dados and Plano) and the hotsite editor. The browser's Back button, the customer account (Story 8) and the logout link are not covered by the dialog: logout is a plain `<a>` to the BFF, which gets the browser's own `beforeunload` prompt wherever a guard is mounted (decided with the user, 2026-12-07).

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** two description keys in both locales (`dashboard.settingsPage.unsavedChangesDescription`, `dashboard.billing.unsavedChangesDescription`); the dialog title and labels (`common.unsavedChanges.*`) and the hotsite's own discard keys are reused; no migration, env var or flag.

**Files to create/modify:**
- `apps/web/shells/dashboard/components/navigation-guard-context.tsx` + `.spec.tsx` (create: one interceptor slot with an owner token, `useRegisterNavigationInterceptor(fn)` and `useNavigationInterceptor()`; a ref, so a dirty change re-renders nothing)
- `apps/web/shells/dashboard/components/topbar-status-context.tsx` + spec (modify: composes the new provider inside `DashboardTopbarStatusProvider`, so its four mount sites do not change)
- `apps/web/shells/dashboard/components/ShellNavLink.tsx` + `.spec.tsx` (create: `next/link` with `onNavigate`; skipped when the target has the current pathname, since a same-path navigation leaves nothing behind: Billing keeps every tab's draft mounted)
- `apps/web/shells/dashboard/components/Sidebar.tsx`, `BottomNav.tsx`, `MoreSheet.tsx`, `SchedulingExceptionsNavItem.tsx` + their four specs (modify: every nav `Link` becomes `ShellNavLink`; the logout `<a>` stays; the sheet's `onClose` still runs on a blocked click)
- `apps/web/__mocks__/next-link.ts` (modify: calls `onNavigate` after `onClick` and honours its `preventDefault`; today it drops it onto the `<a>`)
- `apps/web/shared/lib/unsaved-changes/use-unsaved-changes-guard.ts` + spec (modify: the interceptor registers once per mount and reads `isDirty` through a latest-value ref, and `beforeunload` is attached only while dirty, so typing causes no effect or listener churn; split into `useShellNavigationGuard({ isDirty, registerNavigationInterceptor })` (dialog state, `pendingHref`, `beforeunload`, slot registration; no `leaveHref`, no Cancelar, no topbar back) and the existing `useUnsavedChangesGuard`, rebuilt on it; its confirm goes to `pendingHref ?? leaveHref`; `useBeforeUnloadPrompt` is exported)
- `apps/web/shells/dashboard/components/use-dashboard-leave-guard.ts` + spec (modify: also registers the slot) and `use-dashboard-navigation-guard.ts` + `.spec.tsx` (create: `useDashboardNavigationGuard(isDirty)` for top-level pages, never registers `setOnBackOverride`)
- `apps/web/features/billing/components/BillingTabs.tsx` + spec (modify: registers once from `dirtyTabs.size > 0` and renders one `UnsavedChangesDialog`; the panels stay untouched)
- `apps/web/features/platform/components/settings/SettingsForm.tsx` + spec and an extracted helper next to it (modify: `useDashboardNavigationGuard(dirty)` and `UnsavedChangesDialog`; the file is 247 lines, so the hook call and dialog go in a helper)
- `apps/web/features/platform/components/hotsite/useVisualModuleBuffer.ts` + spec (modify: a public `requestLeave(next): boolean`, true when parked behind its Apply-or-discard dialog), `hotsite-module-buffer.ts` + spec (modify: the dirtiness rule also covers the `module-config-preview` view, which retains the unapplied `localData`), `useModuleConfigDiscard.ts` + spec (modify: the existing hook gains a stored continuation, `requestLeaveTo(next): boolean`; its `confirmDiscard` runs the continuation if present, else returns to the tabs; Back and the shell exit share one hook and one dialog, no second hook), `modules/ModuleConfigShell.tsx` + spec (modify: the discard dialog moves out to the editor so one instance serves the module-config and preview views), `HotsiteEditor.tsx` + spec (modify: renders that one dialog for both views, registers one mode-gated interceptor (visual: the buffer; detailed: the discard hook) and mounts `useBeforeUnloadPrompt` for the active dirty flow)
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (modify: the two description keys, both locales; parity: `apps/web/shared/lib/i18n/locale-key-parity.spec.ts`)
- `apps/web/e2e/resources-manage.spec.ts` (modify: one `test.step` in "Cancelar on an edited create form…")
- `docs/ENGINEERING_RULES_FRONTEND.md` (modify: § One dialog, and the status of shell navigation, and the "Top-level form page" row that says "guarded when the shell navigation is"), `journeys/manager/form-actions.md`, `journeys/manager/prototypes/form-actions/dev-notes.md`, `02-service-edit-guarded.html` and `11-shell-navigation-guarded.html` (modify: the shell is now guarded, the Sidebar is no longer "deliberately inert"), `td/TD75-DASHBOARD-FORM-ACTION-PATTERN.md` (this contract; the Story 5 text no longer cites `useServiceEditLeaveGuard.ts`, renamed in Story 2)
- verify-only: the ten Story 2 forms, `BillingIdentityForm.tsx`, `BillingPlanTab.tsx`, `DiscardChangesDialog.tsx`, `UnsavedChangesDialog.tsx`, `Topbar.tsx`, `ModuleConfigShell.tsx`

**Acceptance criteria — product:**
- [ ] With unsaved edits, a click on a Sidebar, BottomNav or MoreSheet item asks "Continuar editando" or "Descartar alterações"; keeping editing stays on the page with the edits, discarding goes to the clicked item. With nothing edited it navigates at once.
- [ ] That holds on the Service, Resource, Team, booking and Reschedule forms, on Settings, on Billing (Dados or Plano dirty, one dialog), and on the hotsite editor (the visual buffer, the detailed module config and its preview).
- [ ] Settings and Billing show no topbar back arrow because of the guard.
- [ ] A modified click (new tab) and the logout link are not intercepted; with unsaved edits, logout shows the browser's own prompt.
- [ ] After this story ships, the rule's status for shell navigation reads "guarded" instead of "not guarded yet".

**Acceptance criteria — technical:**
- Unit:
  - [ ] `use-unsaved-changes-guard.spec.tsx`: `dirty_shell_click_opens_dialog_and_does_not_navigate`; `clean_shell_click_navigates_and_opens_nothing` (negative guarantee); `confirm_after_shell_click_pushes_clicked_href_not_leaveHref`; `keep_editing_clears_pending_href`; `cancelar_after_a_kept_shell_click_still_goes_to_leaveHref`; the existing specs stay green
  - [ ] `use-unsaved-changes-guard.spec.tsx` (performance): `typing_does_not_re_register_the_interceptor`; `beforeunload_listener_exists_only_while_dirty`; `ShellNavLink.spec.tsx`: `a_dirty_change_does_not_re_render_nav_links`
  - [ ] `navigation-guard-context.spec.tsx`: `unmount_clears_slot`; `stale_unregister_does_not_clear_a_newer_registration`; `without_provider_navigation_is_not_intercepted`
  - [ ] `ShellNavLink.spec.tsx`: `onNavigate_asks_the_slot_and_prevents_default_when_taken`; `clean_click_is_not_prevented`; `same_pathname_is_not_intercepted`; `no_provider_navigates_normally`
  - [ ] `Sidebar.spec`, `BottomNav.spec`, `MoreSheet.spec`, `SchedulingExceptionsNavItem.spec`: every nav item (main, manager, scheduling-exceptions, tab, sheet items) asks the slot when dirty; `more_sheet_closes_on_a_blocked_click`; `logout_stays_a_plain_anchor_and_is_not_intercepted` (negative guarantee)
  - [ ] `use-dashboard-navigation-guard.spec.tsx`: `top_level_guard_never_registers_a_topbar_back_override`
  - [ ] `BillingTabs.spec.tsx`: `two_dirty_tabs_one_registration_and_one_dialog`; `dados_dirty_plano_clean_asks`; `a_clean_panel_never_clears_a_dirty_registration`; `after_save_or_discard_clean_navigates`; `same_path_other_tab_is_not_a_leave`
  - [ ] `SettingsForm.spec.tsx`: `dirty_shell_click_asks_with_the_settings_description`; `clean_navigates`; `after_save_navigates_at_once`; `discard_in_place_makes_it_clean`
  - [ ] `useVisualModuleBuffer.spec.ts`: `dirty_requestLeave_parks_and_confirm_runs_the_continuation`; `clean_requestLeave_returns_false`; `keep_editing_drops_the_continuation`
  - [ ] `hotsite-module-buffer.spec.ts`: `a_dirty_module_in_the_preview_view_is_dirty`; `a_clean_preview_is_clean`
  - [ ] `useModuleConfigDiscard.spec.ts`: `dirty_requestLeaveTo_opens_the_dialog_and_confirm_runs_the_continuation_not_the_tabs`; `clean_returns_false`; `keep_editing_clears_the_continuation`; `back_still_returns_to_the_tabs`; and `HotsiteEditor.spec.tsx`: `visual_mode_dirty_buffer_asks_through_the_buffer_dialog`; `detailed_module_config_dirty_asks_and_confirm_navigates_to_the_href`; `detailed_preview_dirty_asks_through_a_reachable_dialog`; `detailed_mode_with_a_stale_dirty_visual_buffer_and_a_clean_module_does_not_ask`; `clean_editor_navigates`; `beforeunload_prevented_only_while_the_active_flow_is_dirty`; the existing Back-to-tabs behaviour is unchanged
  - [ ] locale parity for the two new keys (`locale-key-parity.spec.ts`)
- Tenant isolation: none, no data access changes
- Integration: none, no backend
- E2E:
  - [ ] `resources-manage.spec.ts`, a `test.step` in "Cancelar on an edited create form asks first…" (the same route and login): on the dirty create form, a Sidebar item shows the dialog, "Continuar editando" keeps the value, the Sidebar item again plus "Descartar alterações" lands on the clicked section
- Observability: none
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean (the layer rules hold: no hook imports a `components/` directory)
- [ ] `pnpm architecture-check` clean (doc edits)

**Resolved during story-discovery (2026-12-07):**
- **Pattern:** an interceptor slot in a provider above shell and page + `next/link` `onNavigate` — force: the shell must hold no per-page state; the App Router has no router-level navigation events, so intercepting there would mean patching `history`, a workaround §7 forbids (option (c) rejected by evidence, `node_modules/next/dist/client/app-dir/link.js:51-85` shows the per-link hook).
- **Decisions:** 1. Dialog stays page-owned (one `UnsavedChangesDialog` per page naming what is lost; no second dialog) and confirm goes to the clicked item through `pendingHref` (decided by: evidence, § One dialog). 2. One slot, one registration per page; a page with several dirty sources aggregates before registering: Billing registers from `BillingTabs` `dirtyTabs`, never per panel, because every panel stays mounted (decided by: reviewer-accepted, `BillingTabs.tsx:31-38`). 3. Top-level pages (Settings, Billing) use a shell-only adapter that never registers a topbar back, so no fake back arrow (reviewer-accepted, `Topbar.tsx:72`). 4. A same-pathname navigation is not a leave and is not intercepted: Billing's tabs keep every draft mounted, so a query-only change loses nothing; a dialog promising loss there would not discard (reviewer-accepted, corrected after round 2). 5. Settings, Billing Dados and Plano are in scope (decided by: evidence, Story 3's contract and the rule). 6. The hotsite editor is in scope with full coverage: the visual buffer through its existing dialog, the detailed module config and its preview (which keeps unapplied `localData`) through the existing `useModuleConfigDiscard` and one shared dialog rendered by the editor (no third hook or dialog, per the user's no-duplication rule, 2026-12-07), gated by mode, plus a `beforeunload` prompt (decided by: user, 2026-12-07, after the extra cost was shown). The applied-but-unpublished shared draft stays out of scope (this TD, "Found outside this TD's scope"). 7. Logout: the browser prompt only, because confirming our dialog and then hard-navigating would trigger a second native prompt (decided by: user, 2026-12-07). 8. E2E is a step of the existing test, not a new test (decided by: evidence, `resources-manage.spec.ts` same route).
- **Quality rules (user, 2026-12-07):** no workaround, shared components first, UI performance counted: one `ShellNavLink` for every nav call site, one `UnsavedChangesDialog` for every page, the slot is a stable ref in a memoized context value (a dirty change re-renders nothing), registration once per mount, `beforeunload` only while dirty.
- **Design review:** navigation slot → port `(href) => boolean`; adapters: the core `useShellNavigationGuard` and the hotsite's mode-gated interceptor; second adapter later: Story 8's customer shell; provided by `useRegisterNavigationInterceptor` and `ShellNavLink` (no module state). Likely next changes: a new dirty page → calls the adapter only (0 shell files); Story 8 → a customer provider and link wrapper (2 to 3 files). Load: n/a — not a hot path (one ref read per click).
- **Out of scope / Non-goals:** the browser Back button, the customer account (Story 8), the logout dialog, the hotsite's applied-but-unpublished draft, the in-page Billing tab switch (drafts survive it), the New booking steps after step 0 (Story 2 decision).
- **Independent review:** Codex, 2 rounds (r1 BLOCKED_NEEDS_DECISION, r2 CHANGES_REQUESTED, both fully reworked; the user's last answer chose the hotsite full coverage the reviewer recommended, so no third round); every finding re-verified, accepted except r1's "compare the full URL", replaced by the same-path rule (decision 4) after r2 showed the Billing consequence.
- **Not verified:** the real-browser behaviour of `onNavigate` plus the Radix alert dialog over an open MoreSheet (focus return, accessibility: check by hand in the local E2E stack before the PR); the exact lifetime of `visualContext` across detailed-mode transitions (the named regression test pins it); whether `ModuleConfigPreviewScreen` needs the dialog inside itself or the editor level renders it (the contract puts it at the editor level).

---

### Story 6 — The action pane holds buttons and results only

**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` (the "Form actions and unsaved changes" section that Story 1 adds); this TD's `## Audit findings (Story 0)` (the rows marked `caption in pane` and `empty pane reserves column`); `apps/web/features/billing/model/billing-tab-action.ts` and `BillingTabs.tsx` (the reference: `hasPaneContent`, the grid class applied only when there is a pane)
**Dependencies:** Story 1, Story 2, Story 3, Story 4
**Pattern:** plain composition — no named pattern applies; Billing's `hasPane` conditional is the precedent for the empty-pane case

**Description:** Added by the Story 0 audit, which found 43 of 117 screen rows with a caption line in the action pane (the pattern says a pane holds buttons and an action's result message only) and 2 rows where an empty pane still reserves the 22rem column. Stories 2, 3 and 4 already remove the captions of the files they open (`FormActionPane`'s `hint` and `InviteForm`, Settings, `ConfirmPage`'s `asideNote` and its three callers). This story removes the rest, row by row from the audit tables: the booking detail states and the Mark complete and Reschedule rails (`BookingOutcomeActionRail`, `RecurringApprovalActions`, `ActionPane` callers under `features/booking/components/dashboard/bookings/`), the hotsite `ModuleConfigShell`, `HotsitePreview` and `HotsiteEditorMainView` panes, the Service edit inactive and Service deactivate captions, the Staff deactivate and Staff blocked captions, and the customer reschedule, booking detail and `NewRecurringScheduleLayout` aside lines. A caption that explains something a manager needs is moved into the page body next to what it describes, not deleted; the row's evidence names where. A pane with neither button nor result renders no pane and its page uses the full width, as Billing does: the booking detail for STAFF on NO_SHOW and with nothing left to do (both seen in a browser during Story 0: a blank 352 px column for an open exception, a caption-only pane for NO_SHOW; the story pins them in jsdom and one Playwright check). The hotsite locked-module panel (buttons beside a locked card) is checked in a browser first and fixed here if confirmed. Exact row list is taken from the tables at discovery; locale keys that lose their last user are removed in both locales.

**Revised after Story 4 (2026-12-07, decided by: user while testing Story 4's screens).** The dashboard bookings area says "Voltar à agenda" on its detail and result screens, a page-specific form of the rule's "Voltar" that the Story 0 audit recorded as it was. The rule table names the bare "Voltar" for detail views and result pages, so this story renames every "Voltar à agenda" to **"Voltar"**: the booking detail aside card (`BookingDetailAsideCard.tsx`), the Mark complete success view (`MarkCompleteSuccessView.tsx`), the Reschedule success view (`RescheduleSuccessView.tsx`), the New booking outcomes (`NewBookingOutcome.tsx`, created and failure), the staff New recurring result (`NewRecurringScheduleForStaffResult.tsx`, every state) and the recurring approval detail and its load error (`RecurringApprovalActions.tsx`, `RecurringApprovalLoadError.tsx`). Each keeps its destination (the agenda or `returnTo`). The `backToAgenda` keys lose their last user and are deleted in both locales (four occurrences in each, to be re-grepped at discovery), and the specs and any E2E step that read "Voltar à agenda" are updated. Open question for discovery: on the recurring approval detail the "Voltar" of a decidable request is a `ghost` button under "Aprovar recorrência" and "Recusar", which reads as plain text; decide whether it becomes a normal outline button like the other secondary buttons (the same Story 1 pattern says a secondary is a button).

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** keys removed or moved in `packages/i18n/locales/{pt-BR,en}/web.json` (both locales); no migration, env var or flag.

**Files to create/modify:**
- every file named in the audit rows marked `caption in pane` that Stories 2, 3 and 4 do not already clear (modify) and its spec; this includes the required `aside` of `NewRecurringScheduleLayout.tsx` and its callers `NewRecurringScheduleForStaff.tsx`, `NewRecurringScheduleResult.tsx` (four result states), `NewRecurringScheduleReview.tsx` and `NewRecurringScheduleForm.tsx`, which Stories 2, 4 and 7 open for other reasons but do not clear
- `apps/web/features/booking/components/dashboard/bookings/detail/BookingDetailPage.tsx` and its aside card (modify: no pane, no 22rem column when there is nothing to show) and its spec
- the files that render "Voltar à agenda" (`BookingDetailAsideCard.tsx`, `MarkCompleteSuccessView.tsx`, `RescheduleSuccessView.tsx`, `NewBookingOutcome.tsx`, `NewRecurringScheduleForStaffResult.tsx`, `RecurringApprovalActions.tsx`, `RecurringApprovalLoadError.tsx`) and their specs (modify: label "Voltar", destination unchanged)
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (modify; the `backToAgenda` keys deleted)
- `apps/web/e2e/` specs that assert a removed caption or the label "Voltar à agenda" (modify, found by grep); one booking-detail check for the no-pane case

**Acceptance criteria — product:**
- [ ] No action pane in the dashboard or the customer account shows a static caption line (a live summary of the values the action submits and a one-line reason a button is disabled stay, per Story 1 decision 3); each removed caption that carried information still appears in the page body.
- [ ] A booking detail with no button and no result shows no pane and uses the full width.
- [ ] Every other pane is unchanged, desktop and mobile.
- [ ] No dashboard screen says "Voltar à agenda": the detail and result screens listed above say "Voltar" and go where the old button went.

**Non-goals:** the captions Stories 2, 3 and 4 already remove; labels other than the "Voltar à agenda" rename above, and unsaved-changes behaviour (Stories 2, 4, 5, 7); the hotsite visual editor (it has no pane); a new lint rule or detector for the pane rule (Story 1 decided: none, `docs/ANTI_PATTERNS.md` row only).

**Acceptance criteria — technical:**
- Unit:
  - [ ] one spec per changed component asserting the pane holds only buttons, the result message, a live summary and a disabled-button reason (no static caption)
  - [ ] `BookingDetailPage` spec: STAFF on NO_SHOW and STAFF with nothing left render no `<aside>` and no 22rem grid class (the negative guarantee has its own named test)
  - [ ] one spec per renamed screen asserts "Voltar" with the same `href` as before, and no "Voltar à agenda"; the `backToAgenda` keys are gone and the locale parity and exhaustiveness specs pass
- E2E:
  - [ ] any existing Playwright step that reads a removed caption is updated; one check for the no-pane booking detail
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

### Story 7 — Unsaved-changes guard on the customer account's flows

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` (the "Form actions and unsaved changes" section that Story 1 adds); this TD's `## Audit findings (Story 0)` customer table and its chrome note; the shared hook of Story 2
**Dependencies:** Story 1, Story 2, Story 6
**Pattern:** plain composition — reuses Story 2's hook and `DiscardChangesDialog`; how the hook gets the customer topbar's back handle is decided at discovery, as in Story 2

**Description:** Added by the Story 0 audit. The customer account has no unsaved-changes guard of any kind, and two screens hold edits a leave discards: the New recurring form (`NewRecurringScheduleForm.tsx`, whose "Cancelar" is a plain Link; the draft starts non-blank, so dirty means different from the initial draft) and the info-response form (`InfoSubmitForm.tsx`: text and photos). Their exits are the secondary button, the topbar back link (`CustomerTopbar`, `backHrefOverride`), the desktop tab nav, the `+ Novo` menu and the avatar menu. `NewRecurringSchedulePage` keeps the draft in its own state and swaps `NewRecurringScheduleForm` for `NewRecurringScheduleReview` (and later a result), so a guard mounted only on the form would be gone while the customer reviews the draft: the guard is registered by the page and stays on through the pattern and review steps, with the result step (the draft is saved) unguarded. This story applies Story 2's guard to those two forms and their topbar back link; the account's own tab nav, `+ Novo` menu and avatar menu belong to Story 8 and stay unguarded until it ships. The Reschedule form (nothing typed) is covered by Story 1's ruling (c).

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** none expected (Story 2's dialog keys are reused)

**Files to create/modify:**
- `apps/web/features/customer/components/my-account/NewRecurringScheduleForm.tsx`, `InfoSubmitForm.tsx` (modify) and their specs
- `apps/web/features/customer/components/CustomerTopbar.tsx`, `customer-topbar-status-context.tsx` (modify, only if the back link must be guarded) and their specs
- `apps/web/e2e/` customer recurring and info-response specs (extended)

**Acceptance criteria — product:**
- [ ] On the New recurring flow the guard holds on the review step as well as on the pattern step, and is off once the schedule is created.
- [ ] On both forms, with unsaved edits, the secondary button and the topbar back ask "Continuar editando" or "Descartar alterações"; with nothing edited they leave at once.

**Acceptance criteria — technical:**
- Unit:
  - [ ] one spec per form: dirty asks, clean leaves (the clean case has its own named test)
- E2E:
  - [ ] one Playwright scenario on the New recurring flow: edit the pattern, go to the review step, press the topbar back, the dialog asks (the info-response form is covered in jsdom)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Non-goals:** the customer account's tab nav, `+ Novo` menu and avatar menu (Story 8; Story 5 is the dashboard shell only); the Reschedule form and the profile-completion modal (Story 1 ruled the first a step, "Voltar" with no guard and the selection discarded, decided 2026-12-05; the second is out of the dashboard pattern); a shared customer-side hook if Story 2's hook can be reused as is.

---

### Story 8 — Guard the customer account's navigation with unsaved edits ⚪

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` (the "Form actions and unsaved changes" section that Story 1 adds, with the shell-navigation status Story 5 settles) and § UI layer model; this TD's `## Audit findings (Story 0)` customer table and its chrome note
**Dependencies:** Story 5, Story 7
**Pattern:** to be named at discovery; it follows the outcome of Story 5 (the same options: leave unguarded and document it, a provider above shell and page, or a router-level intercept), applied to `CustomerShell`

**Description:** Added by the Story 0 audit so that every unguarded exit it records has an owner. A customer with unsaved edits in the New recurring flow or the info-response form can leave through the tab nav (`CustomerTabNav`), the `+ Novo` menu or the avatar menu with no prompt (on mobile only the avatar menu and the topbar back remain: `CustomerBottomNav` shows only on the three tab routes, `shouldShowCustomerBottomNav` in `customer-nav-items.ts`, and both forms are drill-down routes, so it is not an exit); Story 7 guards the two forms' own buttons and the topbar back link only. This story decides, with Story 5's outcome in hand, whether those three exits are guarded, and either guards them through the same mechanism or records "left unguarded, and why" in Story 1's section. ⚪ exploratory: it ships only after the options are weighed, and may end as "left unguarded, documented"; it is last in the graph so that Story 5 has settled the mechanism first.

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** none expected (Story 2's dialog keys are reused)

**Files to create/modify:**
- `apps/web/features/customer/components/CustomerTabNav.tsx`, `CustomerTopbar.tsx` and the avatar and `+ Novo` menu components it renders (modify, if the guard option is chosen) and their specs
- the shared provider or hook of Stories 2 and 5 (modify: the customer shell registers with it)
- `docs/ENGINEERING_RULES_FRONTEND.md` (modify: the rule's status for customer navigation)

**Acceptance criteria — product:**
- [ ] With unsaved edits in a customer form, a click on a tab, the `+ Novo` menu or the avatar menu asks "Continuar editando" or "Descartar alterações"; with nothing edited it navigates at once.
- [ ] Or, if discovery settles on leaving it unguarded: the rule states that customer navigation is not guarded and why.

**Acceptance criteria — technical:**
- If the guard is built:
  - [ ] unit: one spec per guarded nav component: dirty blocks and asks; clean navigates (the negative guarantee has its own named test)
  - [ ] E2E: one Playwright scenario on the dirty New recurring form clicking a tab
- If discovery leaves it unguarded:
  - [ ] no code changes; the rule in `docs/ENGINEERING_RULES_FRONTEND.md` records the decision and its reason, and the story ends with that doc change and no test
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Non-goals:** the dashboard shell (Story 5); the two forms' own buttons and the topbar back link (Story 7).
