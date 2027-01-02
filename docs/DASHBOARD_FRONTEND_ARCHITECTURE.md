# Dashboard Frontend Architecture (Backoffice) - Ikaro

> **When to load:** building or changing the authenticated dashboard (staff and manager shell) or the customer My Account shell: role-based rendering, the fixed SaaS palette, shared shadcn/ui components, quality gates and folder structure; the public hotsite is in `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md`, frontend rules in `docs/ENGINEERING_RULES_FRONTEND.md`; the manager billing page ("Assinatura"), the platform owner's operator pages and the suspended-state routing are covered here too.
> **Tags:** web, prototypes

## Overview

The Dashboard is the authenticated area of Ikaro where **Customers** manage their bookings/loyalty and **Staff** manage the business operations. It is a single React application that dynamically adapts its layout and capabilities based on the user's **Role** and **Tenant Context**.

---

## 1. Role-Based Rendering (RBR)

> **Two separate shells, not one `AppShell` with a mode switch.** M13 (`plan/M13-DASHBOARD-FRONTEND.md`, stories `S15`/`S16`) builds a **staff/manager dashboard shell** at `/dashboard/**` and a **separate customer "Minha Conta" shell** at `/{slug}/my-account/**`. They live under different route trees, are protected by different proxy checks, and share no top-level shell component. There is no unified `AppShell`/"mode" concept and no `CommandCenter`/`BookingTimeline`/`LoyaltyCard`/`ServiceEditor`/`TenantSwitcher` components — those names predate the M13 plan and were never built.

> **Naming note:** the customer area's pt-BR *concept* "Minha Conta" keeps that name in UI copy. The journey is `journeys/customer/my-account.md`; its old prototype folder (`journeys/customer/prototypes/minha-conta/`) keeps the pt-BR name until the journey is migrated. The production route/file/component names are English (`my-account`, not `minha-conta`) per the code-standards English-only rule (`CLAUDE.md` §7) — established in `M13-S42`.

### **Staff/Manager Shell — `/dashboard/**` (UC-003, UC-004, UC-005, UC-008, UC-009, UC-010, UC-012, UC-013, UC-025 through UC-031, UC-044 through UC-049)**
- **Focus:** Efficiency and task management for STAFF and MANAGER roles. The "Somente Gerente" section (Recursos, Equipe, Configurações, Hotsite) covers UC-025 through UC-031 (staff/settings/hotsite management) and UC-044 through UC-049 (resource management, `M21-S04`) — not listed in earlier revisions of this doc, added here for completeness.
- **Route protection:** `apps/web/proxy.ts` reads the JWT from the `httpOnly` cookie; redirects to `/dashboard/login` if missing or if role is not `STAFF`/`MANAGER`. A separate check further restricts `/dashboard/{settings,team,hotsite,resources,scheduling-exceptions,billing,platform}` to `MANAGER` only (`MANAGER_ONLY_ROUTES`) (STAFF hitting these is redirected to `/dashboard`, not to login — a soft redirect, not an auth failure). `/dashboard/resources` added `M21-S04` (Resource Management dashboard — matches the backend/BFF's own MANAGER-only restriction, `docs/API_CONTRACTS.md` § Resource Management).
- **Layout:** there is no single shared shell for `/dashboard/**` — `apps/web/app/dashboard/layout.tsx` renders no chrome: it only mounts `DismissedBannersProvider` (`features/billing/components/`), the one piece of state that has to outlive a change of section (see the "Assinatura" bullet). Each top-level section owns its own `layout.tsx` (`bookings/`, `hotsite/`, `loyalty/`, `schedule/`, `services/`, `settings/`, `team/`, `leads/`, `scheduling-exceptions/` as of `M20-S10`, `resources/` as of `M21-S04`, `billing/` and `platform/`) that independently reads `{ tenantId, tenantSlug, tenantName, userName, role, locale }` from the JWT via `cookies()`/`getAccessToken()`, calls the shared `loadDashboardShellContext(token, payload)` (`apps/web/shells/dashboard/model/dashboard-shell-context.ts`), and renders `<DashboardShell>` (directly, or through `DashboardSectionShell` / `DashboardLayoutShell`, see Key components). **Updated (`M13-S15`):** the JWT payload was enriched to carry `tenantName`/`userName`/`locale` directly (see `JwtIssuerService`) specifically so shells never need a separate profile/tenant-info fetch — `buildDashboardShellContext` reads these fields straight off the decoded token. `loadDashboardShellContext` itself does make API calls for other things: the tenant's access (`fetchTenantAccess`, which drives the suspended redirect and the locked features), the tenant settings (formatting), for a tenant entitled to Leads, the lead-form status, and, for a `MANAGER`, whether the tenant is the platform owner's (`fetchIsPlatformOwner`). **Corrected (`M20-S10`, story-discovery 2026-08-27):** this doc previously (incorrectly) described a single shared `app/dashboard/layout.tsx` doing this work — it never did; the per-section duplication above is the real, longstanding pattern.
- **Booking detail, no-show (UC-074, M23-S27):** `features/booking/components/dashboard/bookings/detail/` holds the status-aware detail page — `BookingNoShowBanner` and `BookingStatusHistory` (the `booking_status_transitions` card) — and its sheets live in the sibling `bookings/sheets/` folder (not under `detail/`): `NoShowSheet` (STAFF | MANAGER, after the appointment's end) and `CorrectNoShowSheet` (MANAGER only, correction to `COMPLETED`). The staff reschedule and complete flows live in the sibling folders `reschedule/` and `mark-complete/` (`RescheduleBookingPage`, `MarkCompleteBookingPage`).
- **Staff creates a booking on a customer's behalf (UC-108, M23-S40):** the Agenda's single "+ Novo" menu (`NewMenu`) opens `/dashboard/bookings/new` — the shared customer chooser (`CustomerChooserStep`: a registered customer by name, e-mail or phone, or a new contact) — and then `/dashboard/bookings/new/booking`, the public booking flow's step engine in dashboard screens (`NewBookingForStaffPage` and the rest of `new-booking/`). The hotsite and the dashboard share logic, never markup: the model, the flow/selection/form-data hooks and `useBookingFormCore` are common, each flow adds its own submit (`useBookingFormController` / `useStaffBookingFormController`), and no dashboard file reads a `--ba-*` variable. `matchBookingDetailRoute` excludes the static `new` segment.
- **"Reservas a resolver" — the manager worklist of bookings a resource deactivation left needing a decision (UC-073/077, M23-S14):** `/dashboard/scheduling-exceptions` (MANAGER only), under `features/booking/components/dashboard/scheduling-exceptions/`. One card per affected future booking, drawn through the same `BookingCardShell` the Agenda queue's `BookingCard` uses (so the two cannot drift), grouped by the unavailable resource, with a selection bar (Reatribuir · Cancelar) sitting above the mobile bottom nav. Reagendar is one booking at a time: a link to `/dashboard/scheduling-exceptions/[exceptionId]/reschedule`, which renders the existing staff `RescheduleBookingPage` with its confirm swapped for the worklist's resolve (`RESCHEDULE`) so the entry closes with the move. There is no Manter/Dispensar: a booking on a deactivated resource has nobody to perform it. "Selecionar todos" on more than 100 entries is sent in sequential batches of 100 (the resolve endpoint's cap). Data: `GET /scheduling-exceptions`, `POST /scheduling-exceptions/resolve`, and `GET /scheduling-exceptions/count` for the badge (`docs/API_CONTRACTS.md` § Future Commitment Exceptions).
- **"Assinatura" — the manager's billing page (UC-117–UC-119, UC-130, UC-133–UC-136, UC-141):** `/dashboard/billing` (MANAGER only) under `features/billing/components/`, one tabbed page (tabs: UC-117) with destructive actions on separate confirmation routes (`/dashboard/billing/cancel`; `/dashboard/billing/discard`, "Descartar este teste": a never-paid tenant is deleted, typed slug required, UC-141, M27-S20); it adds one manager-only "Assinatura" entry to `DASHBOARD_NAV` (`shells/dashboard/model/dashboard-nav.ts`): `Sidebar.tsx` and `MoreSheet.tsx` render that data-driven list with no per-item edit, there is no bottom tab, and `BottomNav.tsx` hides only on the cancel and discard confirmation pages. Reachability while suspended is UC-117 A5; the routing of suspended tenants is the web's job (`proxy.ts`/layouts read `GET /v1/billing/access`, UC-120). The manager-only `SubscriptionBanner` (`features/billing/components/`, one component for every variant: the trial, past-due and address states of UC-130 are rows of `features/billing/model/banner-state.ts`) mounts once in `shells/dashboard/components/DashboardShell.tsx`, the one component every section layout renders (there is no shared `/dashboard/**` shell, see Layout above): inside `<main>`, above the page, for a `MANAGER` only (the summary route is manager-only) and on no route of the billing section (`isBillingSectionRoute`, `shells/dashboard/model/billing-route.ts`), which carries the same alerts itself. Each banner has a small x that hides it until the page is reloaded: the hidden set lives in `DismissedBannersProvider`, mounted by `app/dashboard/layout.tsx` above every section (each section remounts its shell, so state inside the shell would come back on every section change), keyed by tenant and banner kind, and `DashboardShell` hands the banner its `<main>` (focusable by script only) so focus lands on the page after a dismissal. While the tenant is suspended `resolveDashboardNav` marks every item but the subscription page `disabled` (`reachableWhenSuspended` on the registry entry) and `ShellNavLink` draws a disabled item as an `aria-disabled` span with no `href`, no role and no handler; the two scheduling-exceptions items, which the shells compose outside `DASHBOARD_NAV`, take the same flag and mount no count query. A suspended manager is redirected to `/dashboard/billing` (a suspended staff member to `/dashboard/suspended`) by `resolveSuspendedRedirect`, called from `loadDashboardShellContext`, which every section layout already calls. Contract: `docs/API_CONTRACTS.md` § Billing — Manager API; journey: `journeys/manager/billing.md`.
- **"Somente Ikaro" — the platform owner's own pages (UC-111, UC-112, UC-137, M26-S42; tenant deletion UC-147 and purge retry UC-149, M27):** `/dashboard/platform/accounts` and `/dashboard/platform/prices` (with their action pages: accounts `[tenantId]/{suspend,unsuspend,grace,exempt,delete,purge}`; prices `new`, `adjust` and `[featureKey]/[countryCode]/[tier]/{schedule,unselect}`). The account row offers "Excluir" only as the backend's `canDelete` allows (disabled with the date from `deleteAvailableAt` while the suspension is under 24 hours), `delete` asks for the typed slug and a reason, and `purge?job=<purgeJobId>` draws the purge steps, polls while the job runs and holds the only retry button (the row has none). They live under `features/billing/components/operator/`; the section is a third nav group (`group: 'platform'`, `ownerOnly`) that `Sidebar.tsx` and `MoreSheet.tsx` render under its own label and `BottomNav.tsx` never shows. Only the backend knows who the owner is: `loadDashboardShellContext` reads `isPlatformOwner` from `GET /v1/billing/operator/context` (React `cache()`, MANAGER only, fails closed) and `resolveDashboardNav` shows the items only when it is true; the web never compares a slug. `app/dashboard/platform/layout.tsx` calls `notFound()` when the flag is false, `proxy.ts` lists `/dashboard/platform` in `MANAGER_ONLY_ROUTES`, and the backend `PlatformOwnerGuard` refuses the data routes. The topbar titles and back links come from `shells/dashboard/model/platform-route.ts` and `topbar-route.ts`; the create button of the price list lives in the layout (`resolvePlatformCreateAction`). Lists use the shared `ui/pagination`. Contract: `docs/API_CONTRACTS.md` § Billing — Owner Operator API; journeys: `journeys/platform/`.
- **Locked features and a suspended tenant (built for the manager in M25-S29; UC-121, UC-125):** one route-to-feature registry (`shared/lib/billing/feature-registry.ts`) feeds the nav (a feature the tenant has not bought shows as a padlocked item that keeps its href, `NavLockMark`), the section layouts and a `<FeatureGate>` wrapper (`features/billing/components/`) that renders the locked page instead of `{children}` on the server. The locked card (`LockedFeatureCard`) carries the buy actions for a manager (the "Contratar este recurso" click-through opens the Plano tab of the billing page) and none for staff. Leads has three states: shown (entitled and enabled), hidden (entitled, not enabled by the manager) and locked (not entitled). Every section of Configurações that belongs to a feature swaps for the same card while that feature is not held (Booking without `BOOKING`, Loyalty without `LOYALTY`, Contact form without `LEAD_FORM`, Chatbot without `CHATBOT`; one registry, `SETTINGS_SECTION_FEATURE`), and a save then sends none of a locked section's keys, so the stored values stay untouched (M25-S31a); the gated module panels of the hotsite editor lock the same way (`SERVICE_LIST` and `BOOKING_CTA` with `BOOKING`, the lead form, the Chatbot; `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md`, module filtering). The traps of this wiring (a layout read before the gate, the lock cue, the mobile way out) are in `docs/ENGINEERING_RULES_FRONTEND.md` § A dashboard section gated by a feature. While a tenant is `SUSPENDED`, a redirect helper called from `loadDashboardShellContext` (so from each of the twelve section layouts; `app/dashboard/layout.tsx` renders no shell and does not redirect, and `proxy.ts` only verifies the JWT, which carries no tenant status) redirects by role, and skips `/dashboard/login` and `/dashboard/suspended`: a manager is redirected to `/dashboard/billing` and reaches only it (opening `/dashboard/suspended` by its address still shows the manager notice, with a link to the billing page), staff see the suspended notice (the `/dashboard/suspended` page, branching on role), and a multi-tenant staff member's selection list marks the tenant "Suspensa". The mechanism is `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement — the declarative choke points; the screens are in `journeys/staff/login.md` and `journeys/manager/billing.md`.
- **Staff recurring reservations (UC-070 / UC-071, M23-S13 and S19):** `/dashboard/bookings/recurring/[id]` is the approval screen for a recurrence request (opened from the recurrence cards in the Agenda's "Precisa de ação" block; it renders an `ACTIVE`, `CANCELLED` or `ENDED` schedule read-only), and `/dashboard/bookings/recurring/new` is the staff creation flow behind the "Recorrência" entry of the "+ Novo" menu. There is no list page; schedules are reached from the Agenda and from a booking's "Origem" card.
- **Key components (`apps/web/shells/dashboard/components/`):**
  - `DashboardShell.tsx` — `'use client'` shell wrapper: sidebar (desktop, `≥1024px`) + topbar + bottom nav (mobile, `<1024px`); conditionally renders manager-only nav based on `role`. It draws `SkipLink` (`shared/components/SkipLink.tsx`) first, and `<main id="main-content" tabindex="-1">` (`MAIN_CONTENT_ID`) is its target; the sidebar, the manager and platform groups and the bottom bar are named navigation landmarks (`dashboard.nav.mainNavigation`, `quickNavigation`), and axe's `landmark-unique` fails a repeated name.
  - `Sidebar.tsx` — logo block, nav items (Agenda, Horários, Serviços, Fidelidade, plus Leads when the `LEAD_FORM` module is enabled — `leadFormEnabled`, `M20-S10`; and, for `role === 'MANAGER'` only, "Reservas a resolver" right below Agenda with an open-entries badge — `SchedulingExceptionsSidebarItem`, `M23-S14`, which alone mounts the count query so STAFF never fires it), and a "Somente Gerente" section (Recursos, Equipe, Configurações, Hotsite, Assinatura — `Recursos` added `M21-S04`) shown only when `role === 'MANAGER'`, followed by the "Somente Ikaro" group (Contas, Preços: `/dashboard/platform/{accounts,prices}`) for the platform owner's manager only. The item list is the `DASHBOARD_NAV` registry in `shells/dashboard/model/dashboard-nav.ts` (`M25-S34`), shared with `BottomNav` and `MoreSheet`: `DashboardShell` resolves it once (`resolveDashboardNav`: each item `shown`, `locked` when the feature its route belongs to in `ROUTE_FEATURES` is locked, or `hidden` for a toggled module such as Leads that the manager switched off while the tenant is entitled to it: a tenant that is not entitled sees it `locked` whatever the switch says) and hands the result to the three views, so a new section is one registry entry plus its `ROUTE_FEATURES` row; the scheduling-exceptions items stay composed by the shell.
  - `Topbar.tsx` — back arrow + title on drill-down pages, page title on list pages, avatar + date on desktop. The pathname-to-title and back-link resolution lives in `shells/dashboard/model/topbar-route.ts` (`PAGE_TITLE_KEYS`, `TopbarRouteState`), which uses the route matchers beside it (`booking-route.ts`, `resource-route.ts`, `service-route.ts`, `team-route.ts`, `recurring-schedule-route.ts`, `scheduling-exception-route.ts`, `billing-route.ts`, `platform-route.ts`); a new dashboard section adds its title there, not only to `Sidebar.tsx`. The dashboard's level-one heading is the topbar's: `sr-only lg:not-sr-only`, so it stays in the accessibility tree below `lg`.
  - `BottomNav.tsx` — mobile-only tab bar with the registry entries flagged `bottomTab` (Agenda, Horários, Serviços, Fidelidade) plus "Mais", role-aware. Hides itself only on genuine drill-down routes that have their own topbar back arrow (booking detail and creation, recurring-schedule detail and creation, service actions and creation, loyalty detail, team detail and invite, resource detail and creation, the scheduling-exception reschedule, the billing cancel and discard pages, the platform account and price action pages; a route locked for a missing feature keeps the bar, since no back arrow is drawn there) — top-level sections like `/dashboard/settings` and `/dashboard/hotsite` must stay visible here, or mobile users lose all navigation (a real bug found and fixed in `M13-S37`; see that story's implementation notes). Its "Mais" trigger exists exactly when the resolved navigation has a sheet (`hasSheet`: always for a MANAGER, and for STAFF once Leads is shown or locked, `M20-S10`) — previously MANAGER-only. It also hides on the "Reservas a resolver" reschedule drill-down (`/dashboard/scheduling-exceptions/[id]/reschedule`, `scheduling-exception-route.ts`, `M23-S14`) but not on that section's list, whose fixed selection bar sits above it.
  - `MoreSheet.tsx` (renamed from `ManagerSheet.tsx`, `M20-S10`) — mobile "Mais" bottom-sheet. Renders the header-less items of the resolved navigation (Leads) for either role, plus the manager-only nav items ("Reservas a resolver" first, with the badge — `M23-S14`; then Recursos, Equipe, Configurações, Hotsite, Assinatura — `Recursos` added `M21-S04`) when `role === 'MANAGER'`, and the "Somente Ikaro" items for the platform owner's manager. It is a `ui/dialog` with `motion="sheet"` (modal: focus enters and returns to "Mais", Escape and the scrim close it, a localized name `dashboard.nav.moreSheetTitle`), absent from the page once its exit ends.
  - `SchedulingExceptionsNavItem.tsx` — the manager-only "Reservas a resolver" nav entry (`/dashboard/scheduling-exceptions`) with an open-count badge shown only above zero; rendered by `Sidebar.tsx` and `MoreSheet.tsx`, so a STAFF user never mounts the count query.
  - `WeekNav.tsx` — week-window navigation control (previous/next, today, selectable date) used by the booking queue page and the schedule page.
  - `topbar-status-context.tsx` (`DashboardTopbarStatusProvider`) — route-scoped chrome state (the topbar's `badgeSlot` node, back-href/label/onBack overrides), mounted per-section above both the shell and the page. `Topbar` renders the slot node; a page renders `TopbarStatusBadge`, which portals its badge into it, so the badge lives and dies with the page (no set/clear, no layout seed); the shell knows no feature's status vocabulary.
  - `DashboardLayoutShell.tsx`/`DashboardSectionShell.tsx` — shared layout-composition helpers, both wrapping the page in `<FeatureGate>`. `DashboardLayoutShell` (takes a topbar action) is used by `services/`, `team/`, `resources/`, `scheduling-exceptions/`, `platform/`; `DashboardSectionShell` by `settings/`, `hotsite/`, `leads/`, `billing/` (not yet adopted by `bookings/`, `schedule/`, `loyalty/`, which still hand-roll the same provider nesting and `<FeatureGate>` inline).
  - **The shells are catalogued** as `Shells/*` entries (`apps/web/design-system/catalog/entries/shell-*.entry.ts`), and `design-system/shells/` holds their generated partials for the prototypes. A new drill-down route goes in `BottomNav`'s route list **and** in `DRILL_DOWN_ROWS` (`apps/web/design-system/shells/variants.ts`) together; a drill-down page that writes its own back target or title into the topbar (`StaffDetailPage`, `CustomerLoyaltyPage`) needs an entry in `PAGE_TOPBAR_STATE` there, or its partial draws no back arrow. Changing a shell means `pnpm design-system:shells` (CI runs `design-system:shells:check`).
### **Customer Shell — `/{slug}/my-account/**` (UC-006, UC-007, UC-016, UC-023)**
- **Focus:** Personal booking history and loyalty for the `CUSTOMER` role.
- **Route protection:** `apps/web/proxy.ts` extends the same file with a check for `/{slug}/my-account/**` — redirects to `/{slug}/login` if the JWT is missing/expired, if the role is not `CUSTOMER` (staff must not reach the customer area), or if the JWT's `tenantSlug` does not match the `[slug]` path segment.
- **Layout:** `apps/web/app/[slug]/my-account/layout.tsx` (server component) reads `{ tenantId, tenantName, userName, locale }` from the JWT via `getAccessToken()` (it reads no `role`; the tenant slug is the route's own `[slug]`, which `proxy.ts` has already matched against the JWT), wraps `LocaleProvider`, `TenantProvider` and `CustomerTopbarStatusProvider`, and renders `<CustomerShell>`. **Updated (`M13-S15`/`M13-S16`):** as with the staff shell, the JWT carries `tenantName`/`userName` directly — no separate fetch needed for those. The layout does make one fail-open billing read for the shell (`fetchCustomerTenantOperational` / `fetchCustomerFeatures` from `shared/lib/billing/access.server.ts`), which decides the topbar's "+ Novo" menu and the tabs. `GET`/`PATCH /api/customers/me` (the proxy route added in `M13-S42`) is real and used by the public hotsite flows, not by this layout: the booking and lead-form hooks (`useBookingFormController`, `useBookingSubmission`, `useHotsiteCustomerSession`, `useLeadFormData`) read the profile through `getHotsiteCustomerProfile`, and `InformationCompletionPrompt.tsx` saves it through `updateHotsiteCustomerProfile` (both in `features/platform/hotsite/api/customers.ts`). The **public hotsite's** `HotsiteAuthBar` itself no longer calls `/api/customers/me` directly; it calls `GET /api/session` (see `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` §6), a thin same-origin proxy to the BFF's `GET /auth/session` — the BFF endpoint owns the staff-vs-customer branching, not web.
- **Routes (M23):** `/{slug}/my-account/bookings/[id]/reschedule` ("Reagendar", date and time only — M23-S30), `/{slug}/my-account/recurring-schedules` (list), `…/new` (create, and "Renovar" when opened with `?renewFrom=<scheduleId>`, which pre-fills the form and sends `renewsScheduleId` — M23-S17/S22), `…/[id]` (detail) and `…/[id]/end` (confirm end — M23-S12), and the availability-alerts management pages (M23-S43). `HomeDashboard` is the Início page (M23-S41): the Pontos, Agendamentos, "Recorrências" and "Avisos" tiles all link (the last two only when their count is above zero), followed by the loyalty expiry strip and a "Renovar" card for a running recurring schedule the server flags `renewable`.
- **Key component (`apps/web/features/customer/components/`):**
  - `CustomerShell.tsx` — `'use client'`: topbar (tenant brand + "+ Novo ▾" desktop menu ("Agendamento" → the booking flow, "Reserva recorrente" → the recurring-reservation form) + avatar dropdown with "Sair"/"Site Ikaro"), a desktop-only horizontal tab nav (Início | Agendamentos | Fidelidade, `≥1024px`), a `main-content` slot, and a mobile-only bottom nav with the same tabs (`<1024px`). The tabs follow the tenant's customer-facing features (M25-S31a): Início is always there, Agendamentos needs `BOOKING` and Fidelidade needs `LOYALTY`, read from the role-reduced `GET /v1/billing/access`; the features arrive as a prop for the navs, and the tenant's state (`{ operational, entitledFeatures }`) is provided to everything below the shell by `CustomerTenantAccessProvider` (`M25-S34`): components ask `useCustomerCapabilities()` (exported by `features/customer/components/customer-tenant-access-context.tsx`; the rules are in `features/customer/customer-capabilities.ts` — `showInactiveNotice`, `canStartBooking`, the three-state `newBookingMenu` (absent without `BOOKING`, disabled while the tenant is suspended), `canRespondToInfoRequest`, `canReschedule`, `offersRecurringAndAlerts`, `canManageRecurring`) instead of receiving a `tenantOperational` prop. An unknown answer, and a suspended tenant (whose empty feature list means nothing), keep every tab. It also draws `SkipLink` first with the same `main-content` target; its two navs keep their own names.

---

## 2. Colour System — Fixed SaaS Palette (NOT the hotsite `--ba-*` tokens)

The dashboard and `my-account` shells belong to the **Ikaro SaaS product**, not to any specific tenant's brand. Their colours are **fixed** and must not change per tenant.

| What to use | What NOT to use |
|---|---|
| Tailwind utility classes (`bg-white`, `border-gray-100`, `text-gray-900`, …) | `--ba-primary`, `--ba-secondary`, `--ba-text`, `--ba-background`, or any other `--ba-*` CSS variable |
| shadcn/ui design tokens (`--primary`, `--secondary`, `--muted`, `--border`, …) | `var(--ba-*)` in any inline `style` prop or CSS class |

**Why:** `--ba-*` variables are injected by `applyBranding()` on a wrapper element (`app/[slug]/layout.tsx` for the public hotsite subtree, and the tenant-switch page's own wrapper) and only exist inside that wrapper. In the dashboard routes those variables are never set — referencing them renders the browser default (often transparent or black), silently breaking the component with no build or type error. Under `my-account` they are inherited from the hotsite wrapper, but the account shell stays on the fixed palette by design: a tenant colour would repaint account chrome.

Every semantic colour token (its role and where its value comes from) is catalogued in the `Foundations/Colour` entry of the design-system catalog (`docs/DESIGN_SYSTEM.md` § 15); the hotsite's `--ba-*` foundations are the separate `Foundations/Hotsite colour` entry.

The full rule: **hotsite tree = `--ba-*` tokens; dashboard & account shells = Tailwind + shadcn fixed palette.** The only exception is the tenant-branded customer flows (information completion and the tenant switch): `docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception. See `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` §2 for the `--ba-*` variable definitions and `docs/ANTI_PATTERNS.md` for the concrete failure mode.

---

## 3. Shared Component Library — shadcn/ui

We use **shadcn/ui** as the component foundation. Components are copied into the repository (no runtime dependency), built on Radix UI primitives (accessible by default) and styled with Tailwind CSS.

- **Why shadcn/ui:** Components are owned by the project — no vendor lock-in, full customisation control, Radix UI accessibility primitives, Tailwind theming via its own fixed CSS variables (`--primary`, `--secondary`, etc.) — completely separate from the hotsite `--ba-*` branding token system in `HOTSITE_DYNAMIC_ARCHITECTURE.md`.
- **Atomic layers:** the primitives (buttons, inputs, dialogs, tabs, cards) and the composed patterns built from them live in `shared/components/ui/`, themed by the CSS variables of § 2; feature components compose them, shells wrap them, pages stay thin. Which layer a piece belongs to, what each may import and what ESLint enforces: `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model. There is no toast: a result is reported inline (`docs/ENGINEERING_RULES_FRONTEND.md` § A form's error or success message lives in the action pane).
- **Business modules:** the booking flow's `model/` and hooks (flow, selection, form data, `useBookingFormCore`) are shared between the hotsite and the dashboard; the markup is not. The hotsite flow is branded with `--ba-*`, the staff flow is Tailwind and shadcn, so each has its own components (`features/booking/components/public/` and `bookings/new-booking/`).
- **Quality Rule:** Every UI component must be accessible (WCAG 2.1 AA) and responsive.
- **Catalog:** every `shared/components/ui/` primitive, the tenant-branded hotsite component set and five screen patterns (`Patterns/<Name>`: list, form, detail, confirmation, screen states, each rendering the real built screen) have a catalog entry and stories (`apps/web/design-system/catalog/`); a screen is assembled from the pattern of its type. How to read and extend it: `docs/DESIGN_SYSTEM.md` § 15.

**Colour tokens are the Tailwind v4 palette, named by role** (TD58 Story 7). `app/globals.css` defines each shadcn token (`--primary`, `--muted`, `--border`, `--ring`, …) as the palette step the app actually renders, as an `oklch()` literal, so `bg-primary` and `blue-600` are the same colour. Five tokens (`--primary`, `--muted-foreground`, `--destructive`, `--input`, `--subtle-foreground`) sit a few lightness points off their step, because the step fails WCAG 2.2 AA contrast (TD78 Story 4); `design-system/tokens/contrast.spec.ts` measures every token pair the `ui` primitives draw. The app chrome has its own two, `--surface-app` (the page background behind the dashboard and account shells) and `--sidebar`, and three roles have no shadcn name: `--subtle-foreground` (placeholder and disabled text), `--border-strong` (hover borders) and `--destructive-tint` (invalid-field background). Also defined: `--surface-panel` (panel or row fill), the `--destructive-border`/`-text` and `--success-tint`/`-border`/`-text` tokens, and the `--tone-<hue>-*` family behind status chips and notices (`docs/DESIGN_SYSTEM.md` § 15). A `ui/` primitive uses these tokens, never a raw `gray-*`/`blue-*`/`red-*` class or a hex literal. Two traps: a new token needs its `--color-*` alias in `@theme inline` (without it Tailwind emits no CSS and the element renders transparent, with no build or type error; `shared/lib/design-tokens/globals-css-tokens.spec.ts` pins every token and alias), and the `--foreground`/`--background` family must not be retuned, because `body` reads it and the tenant hotsite inherits `body` text. The tenant hotsite never reads these tokens (`hotsite-token-isolation.spec.ts` fails on a token class or an unlisted `ui/` import anywhere in the branded tree).

**Form feedback and the action pane** are shared components, not per-screen markup: `ui/feedback-message`, `ui/action-pane`, `ui/field-feedback` and `shared/lib/feedback/use-form-feedback` (TD57). Placement, roles, field marking and the row-action rule: `docs/ENGINEERING_RULES_FRONTEND.md` § A form's error or success message lives in the action pane.

**A dashboard list is `ui/list-card`:** one rounded card whose `header` holds the filter chips (so the filters are part of the grid), then `ListCardRows` (the one place that writes `divide-y divide-border`), each row typically an `InitialsAvatar`, a bold name, a grey meta line, badges and text actions, with `ListCardSkeleton` while it loads (a list whose page awaits server data shows it from a `loading.tsx` that renders `DashboardListLoading`, placed in a `(list)` route group beside the page so the create, edit and detail routes of the section do not show a list skeleton), `ListCardEmpty` for an empty list and `ui/pagination` below the card. Resources, Services, Team, Leads, Loyalty search, Accounts and Prices are built from it; the pattern is a template, and its two known variations are the Leads list (its search panel sits above a `ListCard` with no header) and the Resources rows (no avatar). Copy the nearest built sibling for anything else. Inside the dashboard shell the default border colour is the design token (`globals.css`, `[data-slot='dashboard-shell']`), so a stray bare border is not black there; a bare `divide-y`/`divide-x` is a lint error everywhere. A new list copies the built sibling and these primitives, never the prototype alone (`docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives).

**Booking action sheets are built on `ui/dialog` (Radix)** through `BookingActionSheetShell`: the caller always renders the sheet and drives it with `open` (a sheet mounted only while open would lose its exit animation: `docs/ENGINEERING_RULES_FRONTEND.md` § A dialog plays its exit only while its component stays rendered), Radix traps focus, closes on Escape or a backdrop click (both end in `onClose`) and returns focus to the opener, and the shell is a bottom sheet on mobile and a centred card from `sm`. A popover opened inside a sheet portals into the dialog's content element (`contentRef`), because a modal dialog leaves everything outside it inert.

**The page header is `ui/page-header`**, the one header for an account or staff page whose `h1` is not the topbar title (the customer `my-account` pages and the recurring-reservation screens). It sets an optional eyebrow, the title, an optional description and an optional actions slot, and nothing else: it is not `DashboardSectionShell` (a provider wrapper) and not the route-scoped topbar state described under the Staff/Manager shell in § 1. There is no content-container component, because no page sets a page-level width (TD58 Story 5). Usage rules: `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives.

**Tabbed single-page editor pattern** (added via `/docs-audit`, 2026-09-18 — real precedent, previously undocumented): a form with several independently-savable sections uses one page with a tab bar, not stacked sections or separate routes. First shipped in the Hotsite editor (`HotsiteEditorMainView.tsx`/`HotsiteEditor.tsx`, Templates/Branding/Layout/SEO/Manifest tabs, Templates first (TD56-S05) — since TD55-S01 the Hotsite editor opens in the visual editor and these tabs are its "Edit in detail" view) and reused verbatim for `ServiceEditPage`'s M22 Cluster 2 extension (Detalhes/Recursos/Políticas de reserva/Formulário de reserva, plus the Página pública tab — `ServicePublicPageTab`, TD56-S03 — with the publish switch and the public profile). Shape: `ui/tabs` (`Tabs` with `TabsList variant="underline"` and a `TabsTrigger` per tab), never a hand-built bar of `role="tab"` buttons; it renders the `role="tablist"` of `role="tab"` buttons with `aria-selected` and brings arrow-key, Home/End and roving-focus navigation. Each tab controls a `role="tabpanel"`: a `TabsContent`, or a panel component that owns its own role and id and keeps the trigger's `id` / `aria-controls` (the `ServiceEditPage` panels do this and stay mounted-but-hidden, so a tab switch keeps an unsaved draft). `activeTab` is a single piece of state (`useState<TabKey>`), passed to `Tabs` as `value`, owned by the page-level component, not per-panel local state (the `ui/tabs` rules: `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives). Each panel saves independently against its own endpoint and stays on the page (no redirect away) — pair this with a shared dirty-state store (not per-component state) if any panel needs an unsaved-changes warning, since the warning and the tab-label indicator both need to read the same signal.

---

## 4. Engineering Standards & Quality Gates

Since we are following **Trunk-Based Development**, the frontend must have a "Bulletproof" CI pipeline:

### **Static Analysis**
- **TypeScript:** Strict mode enabled. No `any`.
- **Linting:** ESLint with `eslint-plugin-react-hooks` and `eslint-plugin-jsx-a11y`.
- **Formatting:** Prettier (`prettier --check` runs in the pre-push hook, `.githooks/pre-push`, and in the PR's Prettier job).

### **The Testing Pyramid (Frontend)**
1. **Unit Tests (Vitest):** Logic testing for hooks, utilities, and state reducers.
2. **Component Tests (React Testing Library):** Testing user interactions (e.g., "Clicking 'Cancel' opens confirmation modal").
3. **E2E Tests (Playwright):** Critical paths only (e.g., "Staff logs in and approves a booking").
4. **Visual Regression (Optional):** Ensure branding changes don't break layouts. No screenshot tests exist today.

---

## 5. Frontend-BFF Communication

- **State Management:** **TanStack Query (React Query)**.
  - Handles caching, background syncing, and loading states.
  - **Multi-Tenancy:** Every tenant-scoped query key carries `tenantId` (from `useTenant()`), after its namespace segments (e.g. `['bookings', tenantId, …]`, `['billing', 'operator', 'accounts', tenantId, …]`), to prevent cross-tenant data leaks in the local cache and to give tenant-scoped invalidation a single shared prefix to target. The exceptions are keys that hold no tenant data or are not keyed by the tenant id: `['hotsite-templates']` (the platform-owned template catalogue, fetched once per session) the public hotsite flow's `['public', 'resource-options', tenantSlug, serviceId]` (keyed by slug), and the pre-session public signup keys (`['signup', 'session']`, slug availability, public prices by country).
  - **Booking queries specifically** share the `['bookings', tenantId, ...]` prefix so one invalidation (`useInvalidateBookings()` in `apps/web/features/booking/hooks/useBookingMutations.ts`) reaches the queue, detail, and any filtered booking view at once (it also invalidates `['schedule', 'day-grid', tenantId]`, since a booking mutation can change which resource it occupies). If a booking query key's shape ever changes, update this shared invalidation contract in the same change. Booking detail mutations should go through the shared mutation hooks, not ad-hoc `useMutation()` calls in page components, to keep this invalidation contract centralized.
- **API Client (`apps/web/shared/lib/api/bff-client.ts`):** Axios wrapper targeting same-origin `/v1`. The browser attaches the httpOnly session cookie automatically (`__Host-access_token` in production, `access_token` locally); no `Authorization`/`X-Tenant-Slug` headers are attached manually.

**One browser transport pattern applies everywhere:** dashboard, account, and hotsite components call the same-origin `/v1/*` gateway through `bffClient` or a feature API helper. The web server forwards to the absolute `BFF_UPSTREAM_URL`; browser code must never target that host directly. Route Handlers remain appropriate when they add web-owned composition or response behavior, not merely to bridge a cookie.

Do not add a direct cross-origin BFF fetch or try to expose `BFF_UPSTREAM_URL` to browser code.
Likewise, do not fan out across multiple BFF calls inside a page or route file and merge the responses in `apps/web`; if the screen needs composite data, add or extend the BFF contract so the web layer consumes one response and stays composition-only.

**Dashboard section routes must be shell-wrapped.** Any authenticated dashboard area under `app/dashboard/<section>/` needs a sibling `layout.tsx` that loads `DashboardShell` plus the locale/formatting/tenant providers. A bare `page.tsx` under `app/dashboard/<section>/` is a bug: it renders outside the staff shell and breaks the sidebar/topbar/bottom-nav contract. The bare `/dashboard` entry only redirects to `/dashboard/bookings`. The two other deliberate exceptions are `/dashboard/login` (no session yet) and `/dashboard/suspended` (outside the sectioned shell on purpose: no `loadDashboardShellContext`, so no denied settings read for a suspended tenant and no redirect loop, UC-121).

---

## 6. Folder Structure (`apps/web/`)

The tree below reflects the current folder structure. Route files stay thin; feature code lives under `features/`, shell composition lives under `shells/`, and shared helpers live under `shared/`. Route files and pages may fetch and render, but they should not orchestrate multi-call data joins or response merging. Dashboard section routes additionally require a `layout.tsx` sibling to mount the shell.

```
apps/web/
├── app/
│   ├── [slug]/
│   ├── bookings/
│   ├── dashboard/
│   ├── auth/
│   ├── select-staff-tenant/
│   ├── switch-tenant/
│   ├── v1/                 (the same-origin gateway to the BFF: [...path])
│   └── api/
├── features/
│   ├── auth/
│   ├── billing/
│   │   ├── api/
│   │   ├── components/     (BillingPage and tabs, FeatureGate, SubscriptionBanner; operator/ {accounts,prices}; public/ — trial signup)
│   │   ├── hooks/
│   │   ├── model/
│   │   └── legal/, utils/, test/
│   ├── booking/
│   │   ├── api/
│   │   ├── components/     (dashboard/{bookings,resources,schedule,scheduling-exceptions,services}/, public/ — the booking flow — and booking-detail/, recurring/)
│   │   ├── hooks/
│   │   ├── model/
│   │   ├── schedule/       (schedule-page state, derived data and view preferences — M13-S21)
│   │   ├── services/       (form validation and hooks — M13-S22/23/24; the fetchers are in api/)
│   │   └── types/
│   ├── customer/
│   │   ├── api.ts / api.server.ts   (flat files, not an api/ folder)
│   │   ├── alert-model.ts, booking-detail-actions.ts, booking-navigation.ts, booking-sections.ts,
│   │   │   customer-capabilities.ts, home-widgets.ts, recurring-schedule-model.ts   (flat files)
│   │   ├── components/     (CustomerShell, NewReservationMenu, my-account/ …)
│   │   └── hooks/
│   ├── loyalty/            (api.ts, api.server.ts, dashboard-api*.ts flat files; components/, hooks/)
│   ├── platform/
│   │   ├── api.ts, api.server.ts, settings-form*.ts   (flat files)
│   │   ├── api/            (tenant-settings.ts, lead-form-submissions.server.ts, …)
│   │   ├── components/     (hotsite/, leads/, public/, settings/)
│   │   ├── hooks/
│   │   ├── model/          (tenant-settings.ts, lead-form-search.ts)
│   │   └── hotsite/        (manifest/branding/layout modules as flat files — apply-branding.ts,
│   │                        default-layout.ts, page-model.ts, … — plus api/)
│   └── staff/
│       ├── api/
│       ├── components/
│       ├── hooks/
│       └── invite-form.ts, public.ts   (flat files)
├── shells/
│   ├── dashboard/
│   │   ├── components/
│   │   ├── model/
│   │   └── utils/
│   └── hotsite/
│       └── components/
├── shared/
│   ├── components/
│   │   ├── hotsite/        (tenant-branded atoms)
│   │   └── ui/
│   ├── lib/                (`ls apps/web/shared/lib` is authoritative)
│   │   ├── address/ api/ auth/ billing/ design-tokens/ dialog/ eslint/ feedback/
│   │   └── formatting/ health/ i18n/ preferences/ runtime-env/ timing/ unsaved-changes/ upload/
│   └── utils/
├── providers/
├── i18n/
│   └── request.ts
├── design-system/          (catalog entries and stories, token and shell generators — docs/DESIGN_SYSTEM.md)
├── e2e/
├── proxy.ts
└── next.config.ts
```

---

## 7. Deployment

**Runtime public configuration:** browser-visible configuration is injected at runtime by the root-layout Server Component through `PublicEnvScript`; client code reads it through `apps/web/shared/lib/runtime-env/public-env.ts`. Do not use build-time `NEXT_PUBLIC_*` values for deployment-specific endpoints: the same web image is promoted from staging to production, while Cloud Run supplies environment-specific values at runtime. See `docs/BFF_ARCHITECTURE.md` § Web → BFF Transport Layer for transport rules and `plan/M17-CLOUD-DEPLOY.md` D8 for delivery topology.

**Runtime:** GCP Cloud Run — Next.js runs as an SSR Node.js server, not a static export. SSR is required for dynamic `[slug]` routing and server-side session handling.

**Container:** the multi-stage production Docker build lives at `apps/web/Dockerfile` and runs the Next.js SSR server on Cloud Run.

The image is built from the repository's digest-pinned Node 22 Alpine base. Its builder installs the locked dependencies, builds `@ikaro/web`, and creates a production-only `/standalone` with `pnpm deploy --prod --legacy`; the runtime image copies that standalone output and `.next/`, runs as the unprivileged `nodeapp` user, and exposes a container health check. Treat [`apps/web/Dockerfile`](../apps/web/Dockerfile) as the executable source of truth rather than duplicating it here.

**Environment variables at runtime:**

| Variable | Value (prod) | Notes |
|---|---|---|
| `NEXT_PUBLIC_BFF_URL` | `/v1` | Runtime-injected browser base for the same-origin gateway; never a Docker build argument |
| `BFF_UPSTREAM_URL` | `https://bff.<ikaro-domain>/v1` | Server-only absolute BFF base; never exposed to browser code. Staging points it at the BFF's internal-only Cloud Run service URI (`envs/staging/main.tf`) |
| `NODE_ENV` | `production` | |
| `PORT` | `3000` | Cloud Run sets this automatically |
| `APP_ENV` | `production` | Environment tier (`local` by default); set by Terraform on the web service |
| `NEXT_PUBLIC_SITE_URL` | `https://<ikaro-domain>` | Public base URL for canonical URLs, Open Graph tags, JSON-LD and `sitemap.xml`; injected at request time like `NEXT_PUBLIC_BFF_URL` (`shared/lib/runtime-env/public-env.ts`) |
| `NEXT_PUBLIC_HOTSITE_IMAGE_BASE_URL` | public image bucket origin | Origin only: feeds `next/image` `remotePatterns` and the CSP `img-src`. The web never composes an image URL with it |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile site key | Mounted by the `TurnstileWidget` of the public lead-form page and of the trial signup form |
| `WEB_INTERNAL_KEY` | Secret Manager secret | Shared secret sent as `X-Web-Internal-Key` on every BFF call (`shared/lib/api/bff-transport-headers.ts`); required in every environment, identical to the BFF's |
| `JWT_SECRET` | Secret Manager secret | Verifies the access-token cookie in `proxy.ts` and the signed guest info-request token on `/bookings/:id/submit-info`; same value the BFF and backend sign with |
| `HOTSITE_REVALIDATE_SECRET` | Secret Manager secret | Authorises `app/api/revalidate/route.ts`; same value as the backend's |
| `BFF_AUTH_MODE`, `BFF_AUDIENCE` | Cloud Run env | `BFF_AUTH_MODE` is `none` (default) or `iam`, and `getBffAuthMode()` throws when `NODE_ENV=production` and it is not `iam`; in `iam` mode web attaches a Google ID token to every BFF call, with `BFF_AUDIENCE` as an optional audience override (default: the origin of `BFF_UPSTREAM_URL`). Terraform sets `iam` on the staging web service (`envs/staging/main.tf`); the prod root (`envs/prod/main.tf`) does not set it yet, which must be fixed before prod runs the real web image |
| `PLATFORM_OWNER_TENANT_SLUG` | `ikaro` | Server-only, not a secret: `proxy.ts` rewrites `/ikaro-trial/*` to the owner tenant's tree and `getTalkToUsHref()` reads it; same value as the backend's |

**Gateway:** `app/v1/[...path]/route.ts` forwards `/v1/*` to `BFF_UPSTREAM_URL`; no Next.js rewrite or browser-visible BFF host is used.

**CI/CD:** Full pipeline in `docs/CI_CD_PIPELINE.md` and `.github/workflows/deploy-staging.yml`. Summary:
- PR gate: ESLint, `tsc --noEmit`, Vitest, Playwright, Gitleaks
- Merge to `main`: test, build → GAR, deploy Cloud Run staging (auto)
- Production: a separate, manually dispatched promotion of the staging image (`.github/workflows/deploy-production.yml`, 1 reviewer required)
- Smoke test: `curl` against Cloud Run URL after deploy

---

## 8. Local Development

```bash
# Start infrastructure (PostgreSQL, Pub/Sub emulator, GCS emulator, MailHog) and seed the hotsite template assets
pnpm infra:up

# First run, or after new migrations
pnpm db:migrate && pnpm db:seed

# Start all services in watch mode (backend :3001, BFF :3002, web :3000)
pnpm dev
```

**Next.js dev server** (`next dev`) provides:
- Hot Module Replacement (HMR) out of the box
- Server-side rendering on every request (no build step needed locally)

**API calls in local dev:** Browser code calls `/v1`; the Next.js gateway forwards to `BFF_UPSTREAM_URL=http://localhost:3002/v1`.

**Stubbing BFF calls:** the repo does not use MSW (no `msw` dependency, no `apps/web/mocks`, no `NEXT_PUBLIC_MSW` flag). To develop UI before a BFF endpoint exists, run against the local BFF (`pnpm dev`); in tests, `apps/web` specs stub the network with Vitest, either spying on `fetch` (e.g. `vi.spyOn(globalThis, 'fetch')`, see `apps/web/shared/lib/health/check-bff-readiness.spec.ts`) or mocking the shared BFF-transport helper with `vi.mock()` (see `apps/web/features/loyalty/dashboard-api.server.spec.ts`). Details: `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure.

**Hotsite local testing:** Visit `http://localhost:3000/<tenant-slug>` (e.g. `http://localhost:3000/lavacar-beloauto`, a tenant of the dev seed). The `[slug]` route fetches the manifest from the local BFF which calls the local backend.

---

**Status:** Phase 2 - Technical Architecture  
**Validated:** Covers the authenticated dashboard and account use cases (see the UC references in each section).
