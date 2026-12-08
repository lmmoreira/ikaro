# TD76 — CUSTOMER-MOBILE-LIST-PAGES-NAVIGATION

## Status

- **Type**: Technical Debt / Customer account navigation (bug)
- **Priority**: Medium (a phone user on two list pages cannot reach Início or Fidelidade; the browser back and the avatar menu still work)
- **Context**: `apps/web` only: the customer shell's navigation (`features/customer/components/customer-nav-items.ts`, `CustomerBottomNav.tsx`, `CustomerTabNav.tsx`)
- **Created**: 2026-12-08
- **Discovered**: user report while testing TD75-S08 by hand, 2026-12-08: after "Voltar" from the New recurring form the phone showed `Reservas recorrentes` with no navigation at all
- **State**: Ready for discovery; the story begins with `/story-discovery TD76`
- **Related**: `archive/td/TD75-DASHBOARD-FORM-ACTION-PATTERN.md` Story 8 (the nav links are `ShellNavLink`, so a guarded page already asks before they navigate), `plan/M13-DASHBOARD-FRONTEND.md` § M13-S28 (the rule that hid the bar on drill-down routes)

## Problem

On a phone the customer account's only way to switch tabs is `CustomerBottomNav`. The desktop `CustomerTabNav` is `hidden lg:flex` and the bottom nav is `lg:hidden`, and it renders only when `shouldShowCustomerBottomNav(pathname)` is true (`customer-nav-items.ts:66-70`), which matches `href === pathname` against the three tab routes (Início, Agendamentos, Fidelidade).

`/{slug}/my-account/recurring-schedules` and `/{slug}/my-account/alerts` are list pages reached from the Agendamentos side of the account (Home's cards, the bookings list, "Voltar" from the New recurring form). They are neither tabs nor drill-downs, so they fall through the exact match. Neither `RecurringScheduleList` nor `AvailabilityAlertList` sets a topbar back override, so on a phone these two pages have no tab nav, no bottom nav and no back control. Only the avatar menu and the in-page links remain. On desktop the tab nav shows on every page, so only phones are hit.

The behaviour is pre-existing on `main` (M13-S28 hid the bar on drill-down routes; the registry never learned about these list routes) and was not introduced by TD75 Story 8. The recurring list was seen on a device; the alerts list is the same by code, not seen on a device.

## Story 0 — Show the customer navigation on the recurring-schedules and alerts list pages on mobile

**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` (§ UI layer model, and the customer navigation paragraph under § One dialog, and the status of shell navigation)
**Dependencies:** none
**Pattern:** registry-driven route table: each nav item declares the extra list routes it owns, and `shouldShowCustomerBottomNav` and `isCustomerNavActive` both read the registry, so no second route list appears. Force: the registry is already the single place that knows the tab routes (its own comment says "the routes are the registry's own items, never a second list").
**Discovered:** 2026-12-08, user report while testing TD75-S08
**Root cause:** `customer-nav-items.ts:66-70` matches `href === pathname`, and the two list routes are not in the registry.

**Description:** Two options for discovery to settle with the user: (a) the registry owns the list routes, so the bottom nav shows on `/my-account/recurring-schedules` and `/my-account/alerts` with Agendamentos marked active (recommended: the bar offers every destination, where a back offers one); (b) a topbar back to Agendamentos on those two pages, leaving the bar hidden. The detail, form and cancel routes (`bookings/[id]`, `recurring-schedules/new`, `[id]`, `end`, the alert detail and cancel) stay drill-downs, which discovery confirms. Discovery also confirms whether the alerts list is reachable from the customer UI today. The bottom-nav links are `ShellNavLink` since TD75 Story 8, so a dirty guarded page asks before they navigate.

**Backend HTTP surface:** none
**BFF endpoint spec:** none
**New migration / i18n keys / env vars / feature flags:** none

**Files to create/modify** (to lock at discovery):
- `apps/web/features/customer/components/customer-nav-items.ts` + `customer-nav-items.spec.ts` (modify: the registry gains the owned list routes)
- `apps/web/features/customer/components/CustomerBottomNav.spec.tsx` (modify: a list-route render test)
- `apps/web/features/customer/components/CustomerTabNav.spec.tsx` (modify: the active-tab case, if option (a))
- `docs/ENGINEERING_RULES_FRONTEND.md` (modify only if the customer navigation paragraph states the exact-match rule)

**Acceptance criteria — product:**
- [ ] On a phone, `/my-account/recurring-schedules` and `/my-account/alerts` show the bottom nav, with Agendamentos marked active (option (a)), or give a way back to Agendamentos (option (b)).
- [ ] The detail, form and cancel routes still hide the bottom nav.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `customer-nav-items.spec.ts`: the two list routes show the bar; a booking detail, `recurring-schedules/new` and a cancel route do not; the Agendamentos tab is active on the list routes
  - [ ] `CustomerBottomNav.spec.tsx`: renders on a list route
  - [ ] `CustomerTabNav.spec.tsx`: the active-tab case on a list route
- Tenant isolation: none, no data access changes
- Integration: none, no backend
- E2E:
  - [ ] none: the Playwright config has only the Desktop Chrome project, so a phone check belongs in the unit tests
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean, `pnpm dep-cruise` clean
