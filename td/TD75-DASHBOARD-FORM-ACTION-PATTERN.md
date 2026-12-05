# TD75 — DASHBOARD-FORM-ACTION-PATTERN

## Status

- **Type**: Technical Debt / Dashboard UX consistency
- **Priority**: Medium (no data loss on the screens with a guard, but four edit screens lose unsaved edits silently on Cancelar, and the button vocabulary differs from screen to screen)
- **Context**: `apps/web` only: `shared/components/ui/form-action-pane.tsx`, `shared/components/DiscardChangesDialog.tsx`, the dashboard edit, create and confirmation screens of `features/booking`, `features/staff`, `features/platform` (Settings) and `features/billing`, plus `docs/ENGINEERING_RULES_FRONTEND.md`
- **Created**: 2026-12-05
- **Discovered**: testing M26-S30 (the Billing Plano tab) by hand, 2026-12-05: the Billing tabs showed "Descartar alterações", Service edit showed "Cancelar" with a dialog, Resources showed "Cancelar" with no dialog, and Settings showed only "Salvar".
- **Decision status**: Ready for discovery in the dependency order below. Story 0 (an audit of every dashboard screen) runs first and ends by revising the later stories from what it finds; each story still begins with `/story-discovery`.
- **Related**: `plan/M26-TENANT-BILLING-COLLECTION-LAUNCH.md` § M26-S30 (the "Descartar alterações" decision on the Billing tabs), `apps/web/features/booking/components/dashboard/services/useServiceEditLeaveGuard.ts` (the existing guard and the 2026-09-18 decision that left shell navigation unguarded), `docs/ENGINEERING_RULES_FRONTEND.md` (UI layer model, the `DiscardChangesDialog` row), `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` § Tabbed single-page editor pattern

## Problem

The dashboard has no rule for the secondary button of a form or for what happens to unsaved edits when the manager leaves. Today (read from the code on 2026-12-05, not from a running app):

| Screen | Secondary button | Unsaved edits |
|---|---|---|
| Service edit (`ServiceEditPage.tsx`) | "Cancelar", leaves for the list | `DiscardChangesDialog`; the topbar back button and `beforeunload` are guarded too |
| Hotsite module config (`ModuleConfigShell.tsx`) | "Cancelar" | `DiscardChangesDialog` |
| Resources create and edit (`ResourceCreateForm.tsx`, `ResourceEditFormFields.tsx`), Service create (`ServiceCreatePage.tsx`), Staff detail (`StaffDetailPage.tsx`), Staff invite (`InviteForm.tsx`) | "Cancelar", a plain `cancelHref` link on `FormActionPane` | none: leaving loses the edits silently |
| Billing Dados and Plano tabs | "Descartar alterações", resets in place, only while dirty | not applicable (the page is not left) |
| Settings (`SettingsFormActions.tsx`) | none, only "Salvar" | none |
| Confirmation pages | mixed: `ResourceDeactivateConfirm.tsx` has "Cancelar", `DeactivateConfirmPage.tsx` (staff) has "Voltar para equipe" links, the customer cancel confirmation has "Voltar" | not applicable |

Nothing enforces or documents a pattern: no lint rule, detector or doc covers it (the only doc mention is the `DiscardChangesDialog` row of the UI layer table in `docs/ENGINEERING_RULES_FRONTEND.md`). The unsaved-changes guard of Service edit says in its own comment that Sidebar and BottomNav navigation is **not** guarded because no existing mechanism intercepts shell-level navigation, and that this was decided out of scope at `/story-discovery` on 2026-09-18.

## Chosen approach (decided with the user, 2026-12-05; the guard of shell navigation is left open)

One principle: the label says what happens to the screen and to the edits.

| Label | What it does | Where |
|---|---|---|
| The action's own name ("Salvar", "Criar serviço", "Confirmar plano", "Desativar…") | The primary button | Every form and confirmation page |
| **Cancelar** | Leaves the screen without doing the thing, so it always navigates away. When edits are unsaved it asks first with `DiscardChangesDialog` | Create and edit pages opened from a list, and destructive confirmation pages |
| **Descartar alterações** | Stays on the page and resets the fields to the last saved values. Shown only while something is unsaved. No dialog | Top-level pages with no list to return to: the Billing tabs and Settings |
| **Voltar** | Pure navigation with nothing to lose | Detail views, result pages, steps of a flow |

Decided: Billing keeps "Descartar alterações" on both tabs and Settings gets the same (the user chose it over "Cancelar" because Billing also has "Cancelar assinatura", and because "Cancelar" elsewhere means "leave this page"). The guard reuses `DiscardChangesDialog` and generalizes `useServiceEditLeaveGuard`; no new lint rule or detector is added.

**What the action pane holds (decided with the user while building M26-S30, 2026-12-05).** The pane holds buttons and the result message of an action, never a caption line that restates the tab or a button (for example "Esta aba é só leitura.", "Salva só a aba…", "Aguardando a confirmação do pagamento."). A screen with no button and no result message has no pane, and its content takes the whole width (the 22rem column is not reserved). An account for which the whole page is moot (an exempt Billing account) shows one notice on every tab and nothing else. Billing is the reference implementation (`BillingActionPane`, `hasPaneContent` in `features/billing/model/billing-tab-action.ts`); the audit checks every other `ActionPane` and `FormActionPane` screen against it.

Open, decided at `/story-discovery` of Story 5: whether leaving by the Sidebar or BottomNav with unsaved edits is guarded. It reverses the 2026-09-18 decision recorded in `useServiceEditLeaveGuard.ts`, so Story 5 lists the options side by side before any code.

## Story dependency graph

```mermaid
graph TD
  S0[Story 0 audit] --> S1[Story 1 pattern doc]
  S1 --> S2[Story 2 shared leave guard]
  S1 --> S3[Story 3 Settings revert]
  S0 --> S4[Story 4 confirmation labels]
  S1 --> S4
  S2 --> S5[Story 5 shell navigation guard]
```

---

### Story 0 — Audit every dashboard screen against the pattern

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

### Story 1 — Write the form-action pattern into the frontend rules

**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model; this TD's `## Chosen approach` and `## Audit findings (Story 0)`
**Dependencies:** Story 0
**Pattern:** plain composition — no named pattern applies (documentation)

**Description:** Add one section to `docs/ENGINEERING_RULES_FRONTEND.md`, "Form actions and unsaved changes", holding the label table of `## Chosen approach` as the rule: the primary button is named for its action; "Cancelar" leaves and asks first only when edits are unsaved (with `DiscardChangesDialog`); "Descartar alterações" resets in place on a top-level page and only while dirty; "Voltar" is plain navigation. Include the reason for the Billing and Settings choice (a top-level page has nowhere to leave to; Billing has "Cancelar assinatura") and the status of shell navigation (guarded or not, as Story 5 settles it), and point the existing `DiscardChangesDialog` row of the UI layer table at it. Stories 2 to 4 cite this section; nothing else restates it. Whether the rule also needs a row in `docs/ANTI_PATTERNS.md` is decided at discovery from the audit (a recurring miss is a row; a one-off is not). The same section states what the action pane holds: buttons and an action's result message only, no caption line, no pane (and no reserved column) when a screen has neither, and Billing as the reference.

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** none

**Files to create/modify:**
- `docs/ENGINEERING_RULES_FRONTEND.md` (modify: the new section and the pointer from the UI layer table row)

**Acceptance criteria — product:**
- [ ] The section states each label, what it does and where it applies, and names `DiscardChangesDialog` as the one dialog.
- [ ] A reader can pick the right label for a new create, edit, top-level or confirmation screen without reading code.
- [ ] The section says the action pane holds buttons and result messages only, and that a screen with neither has no pane and a full-width content area.

**Acceptance criteria — technical:**
- Unit:
  - [ ] none — documentation only
- E2E:
  - [ ] none — documentation only
- [ ] `pnpm architecture-check` clean, `/docs-audit docs/ENGINEERING_RULES_FRONTEND.md` clean

---

### Story 2 — A shared unsaved-changes guard for create and edit pages opened from a list

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` (the "Form actions and unsaved changes" section that Story 1 adds) and § UI layer model; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `docs/CODE_STANDARDS.md`
**Dependencies:** Story 0, Story 1
**Pattern:** plain composition — one shared hook that the forms call; no named pattern applies

**Description:** Resources create and edit, Service create, Staff detail and Staff invite leave through a plain `cancelHref` link and lose unsaved edits silently, while Service edit guards the same exits with `useServiceEditLeaveGuard` (the Cancelar click, the topbar back button through `onBackOverride`, and `beforeunload`) and `DiscardChangesDialog`. Generalize that hook into a shared one (the list href becomes a parameter; the dirty flag comes from the form) and make `FormActionPane`'s Cancelar use it when the form is dirty, so the four screens, and any screen the audit adds, get the same behavior as Service edit, and Service edit itself uses the shared hook. A form with nothing unsaved leaves at once, with no dialog. The dialog's labels come from the existing keys of the Service edit page, moved to a shared namespace if the audit shows more than the services page needs them. Sidebar and BottomNav navigation stays as it is (Story 5).

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** the dialog's title, description and two button labels in a shared namespace of `packages/i18n/locales/{pt-BR,en}/web.json` (both locales), or none if the existing services keys are reused; no migration, env var or flag.

**Files to create/modify:**
- `apps/web/features/booking/components/dashboard/services/useServiceEditLeaveGuard.ts` (modify or move: generalized into the shared hook, location decided at discovery from `docs/REPOSITORY_STRUCTURE.md`; candidate `apps/web/shared/lib/`)
- the shared hook and its spec (new)
- `apps/web/shared/components/ui/form-action-pane.tsx` (modify: guarded Cancelar) and its spec
- `apps/web/features/booking/components/dashboard/services/ServiceEditPage.tsx` (modify: uses the shared hook)
- `apps/web/features/booking/components/dashboard/resources/ResourceCreateForm.tsx`, `ResourceEditFormFields.tsx` (modify) and their specs
- `apps/web/features/booking/components/dashboard/services/ServiceCreatePage.tsx` (modify) and its spec
- `apps/web/features/staff/components/team/StaffDetailPage.tsx`, `InviteForm.tsx` (modify) and their specs
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (modify, if keys move)
- `apps/web/e2e/` helper and spec for one create or edit page (new or extended, per `docs/TESTING_STRATEGY.md` § Layer 5)

**Acceptance criteria — product:**
- [ ] On Resources create and edit, Service create, Staff detail and Staff invite, pressing "Cancelar" (or the topbar back button) with unsaved edits asks "Continuar editando" or "Descartar alterações"; keeping editing stays on the page with the edits, discarding leaves for the list.
- [ ] With nothing edited, "Cancelar" leaves at once, with no dialog.
- [ ] Reloading or closing the tab with unsaved edits shows the browser's own prompt.
- [ ] Service edit behaves exactly as before.

**Acceptance criteria — technical:**
- Unit:
  - [ ] shared hook spec: dirty opens the dialog and does not navigate; clean navigates and opens nothing; confirm discards and navigates; `beforeunload` prevented only while dirty and removed on unmount
  - [ ] `FormActionPane.spec`: a dirty form's Cancelar opens the dialog; a clean form's is a plain link (the negative guarantee has its own named test)
  - [ ] one spec per migrated form (Resources create, Resources edit, Service create, Staff detail, Staff invite): dirty then Cancelar shows the dialog; untouched then Cancelar does not
  - [ ] `ServiceEditPage.spec` still green with the shared hook
- E2E:
  - [ ] one Playwright scenario on Resources create: edit a field, Cancelar, dialog, "Continuar editando" keeps the value, Cancelar again, "Descartar alterações" lands on the list; the other screens are covered by unit specs
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

### Story 3 — "Descartar alterações" on Settings

**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` (the "Form actions and unsaved changes" section that Story 1 adds); `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys; the Billing precedent `apps/web/features/billing/components/BillingPlanTab.tsx` (`revert`)
**Dependencies:** Story 1
**Pattern:** plain composition — no named pattern applies

**Description:** Settings (`/dashboard/settings`) has only "Salvar" (`SettingsFormActions.tsx`), so an edit can only be undone by editing it back by hand. Add "Descartar alterações" beside it, as on the Billing tabs: shown only while the form differs from the last saved values, it resets every field (including the hours editor and the sections a manager may not see) to those values, clears any save message, stays on the page, and opens no dialog. The dirty state and the saved baseline come from the form's own state; how the Settings form tracks them today (`SettingsForm.tsx` and its sections) is verified at discovery. The label comes from a locale key in both locales.

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** one "Descartar alterações" key under the settings namespace of `packages/i18n/locales/{pt-BR,en}/web.json` (both locales); no migration, env var or flag.

**Files to create/modify:**
- `apps/web/features/platform/components/settings/SettingsFormActions.tsx` (modify) and its spec
- `apps/web/features/platform/components/settings/SettingsForm.tsx` (modify: the saved baseline and the reset) and its spec
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (modify)
- `apps/web/e2e/` Settings spec (extended)

**Acceptance criteria — product:**
- [ ] With no edit, Settings shows only "Salvar".
- [ ] After an edit, "Descartar alterações" appears; pressing it restores every field to the last saved values, removes the button, clears any message and does not leave the page or open a dialog.
- [ ] After a successful save, the saved values are the new baseline: editing and discarding returns to them, not to the values from before the save.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `SettingsFormActions.spec`: the button is absent while clean and present while dirty
  - [ ] `SettingsForm.spec`: discard restores a text field, the hours editor and a toggle; discard after a save returns to the saved values; no dialog is rendered
- E2E:
  - [ ] one Settings scenario: change a field, "Descartar alterações", the field is back and the button is gone
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

### Story 4 — Align the labels of the confirmation pages

**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` (the "Form actions and unsaved changes" section that Story 1 adds); this TD's `## Audit findings (Story 0)`
**Dependencies:** Story 0, Story 1
**Pattern:** plain composition — no named pattern applies

**Description:** Confirmation pages for destructive actions do not agree on their secondary button: `ResourceDeactivateConfirm.tsx` has "Cancelar", the staff `DeactivateConfirmPage.tsx` links "Voltar para equipe", the customer cancel confirmation has "Voltar". By the pattern, a confirmation's secondary button is "Cancelar" (leave without doing the thing; there are no edits to guard), and "Voltar" is for a result page or a step of a flow. The audit (Story 0) decides the exact list of pages; this story renames the labels and keeps each page's destination. Wording and locale keys move in both locales, and each page's spec asserts the label.

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** label keys changed or added in `packages/i18n/locales/{pt-BR,en}/web.json` (both locales), the list set by the audit; no migration, env var or flag.

**Files to create/modify:**
- `apps/web/features/booking/components/dashboard/resources/ResourceDeactivateConfirm.tsx`, `apps/web/features/staff/components/team/DeactivateConfirmPage.tsx`, `apps/web/features/booking/components/dashboard/services/ServiceDeactivatePage.tsx`, and the customer cancel confirmation page the audit names (modify) and their specs
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (modify)
- `apps/web/e2e/` specs that assert the old labels (modify, found by grep)

**Acceptance criteria — product:**
- [ ] Every confirmation page the audit lists has "Cancelar" as its secondary button and it goes where the old button went.
- [ ] A result page after the action keeps "Voltar" navigation.

**Acceptance criteria — technical:**
- Unit:
  - [ ] one spec per changed page asserting the label and its destination
- E2E:
  - [ ] any existing Playwright step that clicks the old label is updated; no new scenario
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

---

### Story 5 — Guard Sidebar and BottomNav navigation with unsaved edits ⚪

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` (the "Form actions and unsaved changes" section that Story 1 adds) and § UI layer model; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`
**Dependencies:** Story 2
**Pattern:** to be named at discovery (a navigation-intercept provider above the shell is the candidate; the choice is one of the options below, not decided here)

**Description:** Leaving a dirty form through the Sidebar, the BottomNav or the MoreSheet loses the edits silently on every screen, including those with a guard. `useServiceEditLeaveGuard.ts` records that this was left out on 2026-09-18 because no existing mechanism intercepts shell-level navigation for one page's dirty state. This story reverses that decision only if discovery shows a mechanism that fits the shell without per-page state in the shell. Options to put side by side at `/story-discovery`: (a) leave it unguarded and document it in Story 1's section; (b) a provider above both shell and page (the same shape as the topbar status context, `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model) that the forms register their dirty flag with and that the nav items consult before navigating; (c) intercept at the Next.js router level. Priority and shape follow the audit's count of dirty-form exits. ⚪ exploratory: it ships only after the options are weighed, and may end as "(a), documented".

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** none expected (the dialog keys of Story 2 are reused)

**Files to create/modify:**
- `apps/web/shells/dashboard/components/Sidebar.tsx`, `BottomNav.tsx`, `MoreSheet.tsx` (modify) and their specs, if the provider option is chosen
- the provider and its spec (new, location decided at discovery)
- the shared hook of Story 2 (modify: registers its dirty flag)
- `docs/ENGINEERING_RULES_FRONTEND.md` (modify: the rule's status for shell navigation)

**Acceptance criteria — product:**
- [ ] With unsaved edits, a click on a Sidebar, BottomNav or MoreSheet item asks "Continuar editando" or "Descartar alterações"; with nothing edited it navigates at once.
- [ ] Or, if discovery settles on leaving it unguarded: the rule states that shell navigation is not guarded and why.

**Acceptance criteria — technical:**
- Unit:
  - [ ] provider spec and a nav item spec: dirty blocks and asks; clean navigates (the negative guarantee has its own named test)
- E2E:
  - [ ] one Playwright scenario on a dirty form clicking a Sidebar item
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean
