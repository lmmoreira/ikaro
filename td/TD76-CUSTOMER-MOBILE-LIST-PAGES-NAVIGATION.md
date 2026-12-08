# TD76 — CUSTOMER-MOBILE-LIST-PAGES-NAVIGATION

## Status

- **Type**: Technical Debt / Customer account navigation (bug)
- **Priority**: Medium (a phone user on two list pages cannot reach Início or Fidelidade; the browser back and the avatar menu still work)
- **Context**: `apps/web` only: the customer shell's navigation (`features/customer/components/customer-nav-items.ts`, `CustomerBottomNav.tsx`, `CustomerTabNav.tsx`)
- **Created**: 2026-12-08
- **Discovered**: user report while testing TD75-S08 by hand, 2026-12-08: after "Voltar" from the New recurring form the phone showed `Reservas recorrentes` with no navigation at all
- **State**: Discovered 2026-12-08 (contract below); next `/implement-story TD76`
- **Related**: `archive/td/TD75-DASHBOARD-FORM-ACTION-PATTERN.md` Story 8 (the nav links are `ShellNavLink`, so a guarded page already asks before they navigate), `plan/M13-DASHBOARD-FRONTEND.md` § M13-S28 (the rule that hid the bar on drill-down routes)

## Problem

On a phone the customer account's only way to switch tabs is `CustomerBottomNav`. The desktop `CustomerTabNav` is `hidden lg:flex` and the bottom nav is `lg:hidden`, and it renders only when `shouldShowCustomerBottomNav(pathname)` is true (`customer-nav-items.ts:66-70`), which matches `href === pathname` against the three tab routes (Início, Agendamentos, Fidelidade).

`/{slug}/my-account/recurring-schedules` and `/{slug}/my-account/alerts` are list pages reached from the Agendamentos side of the account (Home's cards, the bookings list, "Voltar" from the New recurring form). They are neither tabs nor drill-downs, so they fall through the exact match. Neither `RecurringScheduleList` nor `AvailabilityAlertList` sets a topbar back override, so on a phone these two pages have no tab nav, no bottom nav and no back control. Only the avatar menu and the in-page links remain. On desktop the tab nav shows on every page, so only phones are hit.

The behaviour is pre-existing on `main` (M13-S28 hid the bar on drill-down routes; the registry never learned about these list routes) and was not introduced by TD75 Story 8. The recurring list was seen on a device; the alerts list is the same by code, not seen on a device.

## Story 0 — Give the customer list pages a topbar back to Agendamentos and highlight the Agendamentos tab

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` (§ UI layer model; the customer account navigation paragraph at the TD75 Story 8 note), `journeys/customer/prototypes/minha-conta/dev-notes.md` (line 122: the topbar-back rule for the M23 sub-pages)
**Dependencies:** none
**Pattern:** the existing topbar-override mechanism (`CustomerTopbarStatusProvider`) behind one shared hook, plus a data-driven registry entry for the active tab. Force: ten customer pages repeat the same set-and-clear effect and the two lists lack it; the registry is the one place that knows the tab routes.
**Discovered:** 2026-12-08, user report while testing TD75-S08
**Root cause:** the validated prototypes (`14`, `14b`, `07`, `07b`, `07c`, `07d`) and `dev-notes.md:122` draw a topbar back link "Agendamentos" and no bottom nav on the two lists; the built lists, the alerts loading and error screens and the recurring failure screen never set it, and `isCustomerNavActive` (`customer-nav-items.ts:56-59`) does not know those routes belong to Agendamentos.

**Description:** On a phone the two list pages get a "‹ Agendamentos" topbar back (the bottom nav stays hidden on every drill-down, M13-S28). On desktop the same back shows and the Agendamentos tab is highlighted on both lists and their sub-routes. The back is also set on the alerts loading and error screens and on a new `recurring-schedules/error.tsx` boundary.

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** none (the label reuses `customer.nav.bookings`, `packages/i18n/locales/{pt-BR,en}/web.json:651`)

**Files to create/modify** (locked at discovery; paths under `apps/web/` and, unless stated, `features/customer/components/`):
- create: `use-customer-topbar-back.ts` + `use-customer-topbar-back.spec.tsx`
- create: `my-account/RecurringScheduleRouteError.tsx` + `.spec.tsx` (shared error view + the back; forwards `reset`)
- create: `app/[slug]/my-account/recurring-schedules/error.tsx` (precedent `app/[slug]/my-account/alerts/error.tsx`)
- modify: `my-account/RecurringScheduleList.tsx`, `my-account/AvailabilityAlertList.tsx`, `my-account/AvailabilityAlertListStates.tsx` (skeleton and error read the slug from `useTenant().tenantSlug`, `providers/tenant-provider.tsx:31`) + their specs
- modify (migrate the ten copies of the effect onto the hook; the dashboard shell's six copies and `booking/hooks/useBookingDetailTopbarSync.ts` use another context and stay out): `my-account/AvailabilityAlertCancelConfirm.tsx`, `AvailabilityAlertDetail.tsx`, `BookingDetailPage.tsx`, `CancelConfirmPage.tsx`, `CancelErrorPage.tsx`, `CustomerReschedulePage.tsx`, `NewRecurringSchedulePage.tsx`, `RecurringScheduleDetail.tsx`, `RecurringScheduleEndConfirm.tsx`, `RecurringSchedulePendingView.tsx`; their specs stay as the regression proof except `CustomerReschedulePage.spec.tsx` (modify)
- modify: `customer-nav-items.ts` + `customer-nav-items.spec.ts`, `CustomerTabNav.tsx` + `CustomerTabNav.spec.tsx`, `CustomerBottomNav.tsx` + `CustomerBottomNav.spec.tsx`
- modify: `e2e/my-account-alerts.spec.ts`, `e2e/my-account-recurring-schedules.spec.ts` (a step each)
- modify: `journeys/customer/prototypes/minha-conta/dev-notes.md` (a one-line "built by TD76" note beside line 122)
- verify-only: `docs/ENGINEERING_RULES_FRONTEND.md` (the customer navigation paragraph states no exact-match rule)

**Acceptance criteria — product:**
- [ ] On `/{slug}/my-account/recurring-schedules` and `/{slug}/my-account/alerts` (phone and desktop) the topbar shows "‹ Agendamentos", which goes to `/{slug}/my-account/bookings`; also on the alerts loading and error screens and on the recurring list's failure screen.
- [ ] The bottom nav stays hidden on both lists and on every detail, form and cancel route.
- [ ] On desktop the Agendamentos tab is highlighted on both lists and their sub-routes.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `use-customer-topbar-back.spec.tsx`: sets href and label; clears both on unmount; a new href replaces it; a label-only change (same href) replaces the label; no provider does not throw
  - [ ] `RecurringScheduleList.spec.tsx`, `AvailabilityAlertList.spec.tsx`: the back is set to bookings with the translated label, in both locales
  - [ ] `AvailabilityAlertListStates.spec.tsx`: skeleton and error set the back with the tenant-slug href; the retry still calls `onRetry`
  - [ ] `RecurringScheduleRouteError.spec.tsx`: back set, shared error view rendered, retry calls `reset`
  - [ ] `customer-nav-items.spec.ts`: `shouldShowCustomerBottomNav` is false on the two list routes, `recurring-schedules/new`, `recurring-schedules/[id]`, `alerts/[id]` (negative guarantee); `isCustomerNavActive` is true for Agendamentos on both lists and a sub-route, false for Início and Fidelidade; `/alerts-extra` does not activate it (segment boundary)
  - [ ] `CustomerTabNav.spec.tsx`: Agendamentos active on both list routes; `CustomerBottomNav.spec.tsx`: renders nothing on both list routes and the sub-routes
  - [ ] `CustomerReschedulePage.spec.tsx`: the probe also shows the back label; re-render with changed inputs and unmount clear status, href and label
  - [ ] the nine other migrated pages' existing specs pass unchanged
- Tenant isolation: none, no data access changes
- Integration: none, no backend
- E2E:
  - [ ] `my-account-alerts.spec.ts` and `my-account-recurring-schedules.spec.ts`: one `test.step` each, on the existing customer page after `customer.page.setViewportSize(...)` to a phone size (the page comes from `newLoggedInCustomerPage`, which creates its own context, so `test.use({ viewport })` would not apply): assert the viewport, `topbar-back-link` text "Agendamentos", no bottom nav, and the click reaches the bookings tab
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean, `pnpm dep-cruise` clean

**Resolved during story-discovery (2026-12-08):**
- **Pattern:** a shared topbar-back hook over `CustomerTopbarStatusProvider` plus an `activePaths` entry on the Agendamentos registry item — force: ten copies of one effect and a registry that did not know the list routes.
- **Decisions:** 1. Bottom nav vs topbar back → topbar back (decided by: user; evidence `dev-notes.md:122`, prototypes `14`/`07`/`07b`). 2. Hook scope → migrate the ten customer copies (user). 3. Recurring failure screen → add `recurring-schedules/error.tsx`; it also catches errors under `[id]`, `[id]/end` and `new`, where the back says "Agendamentos", as `alerts/error.tsx` does for `alerts/[id]` (user). 4. Desktop active tab → included (user). 5. Active-path matching is on a path-segment boundary; `shouldShowCustomerBottomNav` keeps its exact `href === pathname` rule (reviewer-accepted). 6. The alerts list is reachable from `BookingsList.tsx:148`, `HomeDashboard.tsx:102` (evidence).
- **Design review:** back control — candidates (A) the override mechanism the siblings use (chosen) · (B) bottom nav via the registry; port n/a (React context `CustomerTopbarStatusProvider`); hook sits in `components/` beside `use-customer-leave-guard.ts` because a hook may not import from `components/`; likely next changes: a new customer list needs one hook call; a new Agendamentos-owned route needs one `activePaths` entry; not a hot path.
- **Out of scope / Non-goals:** the six staff-dashboard copies and `useBookingDetailTopbarSync`; any bottom nav on drill-downs; a back on the account-wide `my-account/error.tsx`; real-device verification.
- **Independent review:** Codex, 2 rounds, final VERDICT: CHANGES_REQUESTED (round 2: no Critical, 2 Important and 2 Minor, all accepted; round 1's nine-copy count and its claim that `my-account-alerts.spec.ts` is missing were checked and corrected/rejected with evidence); no open disagreement.
- **Not verified:** behaviour on a physical phone; the alerts skeleton/error back at runtime inside Next's loading/error boundaries (the E2E step covers the success page only).
