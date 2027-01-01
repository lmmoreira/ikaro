# TD80 — Staff bookings menu label: "Agenda" → "Agendamentos" (pt-BR)

> **Tags:** web-frontend

## Status
- **Type**: Technical Debt / UX copy
- **Priority**: Low (wording only; nothing is broken)
- **Context**: apps/web dashboard shell, packages/i18n, journeys/
- **Created**: 2026-12-26
- **Discovered**: user report, card IKA-18
- **State**: Ready for story discovery
- **Related**: M13 (dashboard shell, where the label was specified)

## Problem
The staff menu entry for `/dashboard/bookings` reads "Agenda" in pt-BR (`packages/i18n/locales/pt-BR/web.json:3129`) and "Bookings" in en. The report finds "Agenda" unintuitive; it also sits next to "Horários". The report suggested "Para Hoje", rejected because the page also lists items needing action, the next days and other periods.

## Chosen approach (decided by the requester, 2026-12-26)
pt-BR "Agendamentos"; en stays "Bookings"; the in-page "Filtrar agenda" and "Mostrar na agenda" stay; prototypes and journey notes change in the same PR.

### TD80 — Rename the pt-BR bookings menu label

**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (sidebar item list); `journeys/README.md`
**Dependencies:** none
**Pattern:** plain composition — no named pattern applies

**Description:**
Change the value of `dashboard.nav.bookings` in pt-BR. That one key drives the sidebar, the mobile bottom tab, the page title and three back links (`apps/web/shells/dashboard/model/dashboard-nav.ts:80`, `topbar-route.ts:19,89,199,212`). The key, routes, folder and file names do not change.

In `journeys/**`, change only text that names this menu item or page: sidebar, bottom nav, top bar title and back link, `<title>`/`<h1>`, the injected nav in `manager/prototypes/hotsite/editor-vision/ikaro-shell.js`, and notes/prose naming the menu or page (about 270 HTML files contain the word). Use `/prototype`. No blanket word replace: "Agenda de turmas" (guest book-a-class), the "Ex: Agenda lotada..." placeholders and the "Agenda do dia" e-mail keep their wording. `plan/` history is not edited.

**Backend use case steps / Backend HTTP surface / BFF endpoint spec:** none
**Prototype references:** `journeys/staff/prototypes/agenda/` and every prototype that draws the dashboard nav
**New migration / i18n keys / env vars / feature flags:** none (one existing value changes)

**Files to create/modify:**
- `packages/i18n/locales/pt-BR/web.json`
- `apps/web/e2e/scheduling-exceptions.spec.ts` (lines 305, 425, 457)
- the generated shells, pages and exported screens that draw the menu, regenerated with `pnpm design-system:shells`, `design-system:pages` and `design-system:screens`
- `apps/web/shells/dashboard/components/{Sidebar,BottomNav,Topbar}.spec.tsx` (mock labels)
- `apps/web/shared/lib/i18n/dashboard-nav-labels.spec.ts` (new)
- `apps/web/features/booking/components/dashboard/bookings/queue/AgendaFilterMenu.spec.tsx`
- `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`
- `journeys/**` (HTML, `ikaro-shell.js`, journey and dev-notes `.md`)

**Acceptance criteria — product:**
- [ ] In pt-BR the sidebar, bottom tab, page title and back links read "Agendamentos"
- [ ] In en they still read "Bookings"
- [ ] "Filtrar agenda" and "Mostrar na agenda" are unchanged
- [ ] Prototypes and journey notes show the new label; the excluded wordings are unchanged

**Acceptance criteria — technical:**
- Unit:
  - [ ] Sidebar, BottomNav and Topbar specs pass with the new mock label
  - [ ] New `dashboard-nav-labels.spec.ts` reads the real locale files and pins `dashboard.nav.bookings`: "Agendamentos" in pt-BR, "Bookings" in en (the shell specs mock translations, so they prove neither)
  - [ ] `AgendaFilterMenu.spec.tsx` (real pt-BR messages): the existing closed-menu test still finds the "Filtrar agenda" button, and an open-menu assertion that "Mostrar na agenda" is shown is added
- E2E:
  - [ ] `scheduling-exceptions.spec.ts` selects the link by "Agendamentos" and passes
- [ ] Excluded wordings unchanged: `git grep -n -E "Agenda de turmas|Agenda lotada" -- journeys/` returns the same hits before and after; `git diff --exit-code origin/main -- packages/i18n/locales/pt-BR/notifications.json` is clean ("Agenda do dia")
- [ ] Bottom tab label fits at mobile width (screenshot check)
- [ ] Design-system inventory spec still passes after the prototype edit
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean
