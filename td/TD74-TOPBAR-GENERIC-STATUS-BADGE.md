# TD74 — TOPBAR-GENERIC-STATUS-BADGE

## Status

- **Type**: Technical Debt / Dashboard shell (refactor, no behaviour change)
- **Priority**: Low, the lowest we track (nice-to-have; nothing is broken and no user sees a difference; take it only when someone is already in the topbar for another reason)
- **Context**: `apps/web/shells/dashboard/components/` (`topbar-status-context.tsx`, `Topbar.tsx`, `TopbarBillingBadge.tsx`), the booking, services, team and billing pages that set a status, and the three section layouts that seed one
- **Created**: 2026-12-03
- **Discovered**: M26-S41 (PR #880), 2026-12-03. Adding the fourth status badge to the topbar showed that each feature repeats the same four steps (a slot in the context, a setter, a route gate, a label source). The PR followed the existing convention on purpose; this TD records the alternative.
- **State**: Open, one story; it begins with `/story-discovery`.
- **Related**: `plan/M26-TENANT-BILLING-COLLECTION-LAUNCH.md` § M26-S41 (the fourth slot), `docs/ENGINEERING_RULES_FRONTEND.md` (UI layer model: shells have "the topbar status context"; § Known reach-ups)

## Problem

`DashboardTopbarStatusProvider` holds one slot per feature that wants a badge in the dashboard topbar: `bookingStatus`, `serviceStatus`, `staffRoleStatus` and, since M26-S41, `billingStatus` (`apps/web/shells/dashboard/components/topbar-status-context.tsx`). `Topbar.tsx` has one block per slot, and each block carries its own three decisions:

- **Route gate:** booking routes (`isBookingRoute`), service routes (`matchServiceRoute`, `isServicesCreateRoute`), team invite and edit routes (`isTeamInviteRoute`, `matchTeamRoute`), and `isBillingPageRoute`.
- **Label source:** `bookingStatusLabels` from `dashboard.bookingDetail`, `servicesT('statusActive')`, `teamT('roleManager')`, and `dashboard.billing.status.*` inside `TopbarBillingBadge`.
- **Colour:** `BOOKING_STATUS_CLASSES` (a map in `features/booking/model/booking-status.ts`, imported by the shell), inline green or grey classes, an inline grey class, and a `ui/badge` tone variant.

The shell therefore knows booking, services, team and billing vocabulary, and a fifth feature repeats the same four steps. Three section layouts also seed these slots on the server (`app/dashboard/bookings/layout.tsx`, `services/layout.tsx`, `team/layout.tsx`, through `topbarStatusProps`), and about ten pages and hooks set them. M26-S41 chose to add a fourth slot rather than refactor three working features inside a billing story.

The cost today is small: one more copy of a short pattern per feature, and a shell that imports `features/booking/model/booking-status.ts`. It is a design smell, not a defect.

## Chosen approach (settled at `/story-discovery`, 2026-12-09)

One generic data slot instead of one per feature:

`topbarBadge: { label: string; tone: BadgeTone } | null`, set by the page with a label it has already translated, and drawn by a single `TopbarStatusBadge` component. That component is the only place a topbar badge is drawn, and it owns the shared size and shape classes (today copied inline three times in `Topbar.tsx`).

**Tones are the only styling API.** There is no `className` escape hatch: it would leave the colour decision in the feature, which is why the `ReactNode` slot was rejected.

`BadgeTone` is the `ui/badge` variant set. Booking's colours that match no existing tone (yellow, red, slate, violet) are added as variants, and `BOOKING_STATUS_CLASSES` becomes `BOOKING_STATUS_TONE`, so booking looks exactly as before. The `slate` variant also reproduces the service "Inativo" and the team role badge exactly (all three are `slate-100/600`), so the only visible difference of the whole story is the service "Ativo" badge, `emerald-100/700` to the existing `success` tone `green-100/800` (accepted by the owner as a welcome standardization, 2026-12-09). This is a maintainability refactor, not a redesign.

- The route gates disappear from the shell: a page shows its badge while it is mounted and clears it on unmount (the pattern `useBillingTopbarStatus` already follows).
- The shell stops importing booking's class map; booking's colours become tones.
- The three server-seeded layouts keep their first-paint badge: they seed `initialTopbarBadge` with a label translated on the server and a tone (decided; no first-paint flash).

Rejected, with reasons:
- **A `ReactNode` slot:** lets any page inject arbitrary markup into the shell chrome, and keeps the colour decision in the feature.
- **Normalizing booking colours across all consumers:** changes the look of the customer and staff UIs and loses status distinctions (`COMPLETED` vs `CANCELLED`, the violet of `NO_SHOW`). It needs a design decision, so it is out of scope. The other six `BOOKING_STATUS_CLASSES` consumers (customer topbar, staff booking detail, `BookingCard`, `SchedulingExceptionRow`, customer `BookingListItem`, status icon) may migrate to the tone later, one at a time.
- **Doing it inside M26-S41:** an unrelated refactor of three working features in a PR that only moves one badge.

## Stories

### Story 0 — One generic topbar badge slot ⚪

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` § Staff/Manager Shell, `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model and § Reuse the repo's UI primitives, `docs/CODE_STANDARDS.md`
**Dependencies:** M26-S41 (adds the fourth slot this story folds in)
**Pattern:** plain composition: a single data slot in the existing route-scoped provider. Force removed: four near-identical blocks in the shell, each importing its own feature's vocabulary.

**Description:**
Replace the four per-feature status slots of `DashboardTopbarStatusProvider` with one `topbarBadge` slot, and migrate every setter and every server seed onto it. Behaviour and look are unchanged for the user, apart from the one shade noted in the product acceptance criterion.

Questions for discovery (all decided; see **Resolved during story-discovery** below):
1. **Server seeding.** The booking, services and team layouts seed a status before the page renders. Recommend the layout passing an already translated label and a tone (the server already has the locale messages through `loadDashboardShellContext`), over keeping the old per-feature initial props.
2. **Where a status is set.** Recommend each page keeping its own hook (`useBookingDetailTopbarSync`, the service edit hook, `useBillingTopbarStatus`) and passing the new setter in as a listener, because `hooks/` may not import the shell's context.
3. **The customer topbar** (`features/customer/components/customer-topbar-status-context.tsx`) is a separate provider with its own slots; recommend leaving it out of this TD.
4. **Tone mapping (decided).** Booking's per-status colours are kept exactly by adding the missing tones (yellow, red, slate, violet) to the `ui/badge` variants and turning `BOOKING_STATUS_CLASSES` into `BOOKING_STATUS_TONE`; there is no `className` escape hatch. Discovery confirms the exact variant names and lists the service and team shade shifts.

**Backend HTTP surface:** none. **BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none expected (existing label keys are reused).

**Files to create/modify** (locked at `/story-discovery`, all paths under `apps/web/` unless noted; each file's own `.spec` is part of the change):

*Create*
- `shells/dashboard/components/TopbarStatusBadge.tsx` (+ spec): takes `label`, `tone`, passes `data-testid`/props through; renders `<Badge variant={tone}>` with the one copy of `shrink-0 px-3.5 py-2 text-[0.875rem] font-semibold`; default `data-testid="topbar-status-badge"`.

*Modify*
- `shells/dashboard/components/topbar-status-context.tsx`: one `topbarBadge` + `setTopbarBadge`, one `initialTopbarBadge` prop; the four per-feature slots, setters and initial props go.
- `shells/dashboard/components/Topbar.tsx`: one `TopbarStatusBadge`; drop the four blocks, `BOOKING_STATUS_CLASSES`/`buildBookingStatusLabels` imports, the badge-only `servicesT`/`teamT` uses and the route-gate flags.
- `shells/dashboard/components/DashboardLayoutShell.tsx`: `topbarStatusProps` follows the new prop type.
- `shells/dashboard/model/topbar-route.ts`: drop the `isBookingRoute`, `isServicesCreateRoute`, `isTeamInviteRoute` outputs (used only by the gates).
- `shells/dashboard/model/billing-route.ts`: drop `isBillingPageRoute` and its tests only; **keep the file**, `isBillingCancelRoute` and `isBillingSectionRoute` have live callers (`topbar-route.ts`, `BottomNav.tsx`, `DashboardShell.tsx`).
- `shells/dashboard/model/team-route.ts`: `resolveTeamLayoutPlan` seeds the badge input for the invite route.
- `shared/components/ui/badge.tsx`: add the tinted, borderless variants `yellow` (`yellow-100/800`), `red` (`red-100/800`), `slate` (`slate-100/600`), `violet` (`violet-100/800`); export `BadgeTone`; rewrite the comment that says data-driven colours pass their own `className`.
- `features/booking/model/booking-status.ts`: add `BOOKING_STATUS_TONE`; keep `BOOKING_STATUS_CLASSES` (six other consumers).
- `app/dashboard/{bookings,services,team}/layout.tsx`: seed `{ label, tone }` translated on the server (the bookings layout gets a translator for `dashboard.bookingDetail`, as services and team already have).
- `features/booking/hooks/useBookingDetailTopbarSync.ts`, `features/booking/hooks/useServiceEditSession.ts`, `features/billing/hooks/useBillingTopbarStatus.ts`: new setter shape; `useServiceEditSession` gains the unmount clear.
- `features/booking/components/dashboard/services/{ServiceCreatePage,ServiceEditPage,ServiceDeactivatePage}.tsx`, `features/staff/components/team/{StaffDetailPage,InviteForm}.tsx`: new setter and **unmount clear** (none of the five clears today).
- `features/booking/components/dashboard/bookings/{detail/BookingDetailPage,mark-complete/MarkCompleteBookingPage,reschedule/RescheduleBookingPage}.tsx`, `features/billing/components/BillingPage.tsx`, `features/billing/model/billing-view-model.ts`: new setter; the page passes the translated label and tone.
- `features/billing/components/BillingStatusBadge.tsx`: comment names the deleted `TopbarBillingBadge`.
- `e2e/billing-page-smoke.spec.ts`: the four `billing-status-badge` asserts move to `topbar-status-badge`.

*Delete*
- `shells/dashboard/components/TopbarBillingBadge.tsx` (+ spec).

*Docs (stale-reference sweep, same PR)*
- `docs/AGENT_PATTERNS.md` Pattern #26 (`setThingStatus`), `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (`topbar-status-context.tsx` entry), `journeys/manager/prototypes/billing/dev-notes.md`, `journeys/staff/prototypes/{agenda,servicos}/dev-notes.md`, this TD file (mark Done at `/mark-done`).

*Verify-only*
- `features/customer/**` (separate provider, out of scope); `shells/dashboard/components/DashboardSectionShell.tsx`, `app/dashboard/loyalty/layout.tsx` (mount the provider with no seed); `features/booking/components/dashboard/resources/*` and `features/platform/**` (read the context for back/title only); `ChargeStatusBadge` variants.

**Acceptance criteria — product:**
- [ ] Every status badge in the dashboard topbar (booking, service, team role, billing) appears on the same routes with the same label, in both locales. Booking, team, billing and service "Inativo" look exactly as before; the only visible difference is the service "Ativo" badge, `emerald-100/700` to `green-100/800`.
- [ ] No stale badge: after leaving a page that set a badge, the next route shows none (or its own).

**Acceptance criteria — technical:**
- Unit, provider: `topbar-status-context.spec.tsx` — `setTopbarBadge` sets and clears the one slot; `initialTopbarBadge` seeds it; a page that unmounts while the next page mounts under the same provider leaves the **new** badge (cleanup-then-set ordering).
- Unit, shell: `Topbar.spec.tsx` — draws one `topbar-status-badge` on any route when the slot is set and none when it is `null`; no route gate remains. `TopbarStatusBadge.spec.tsx` — label, tone class and `data-testid` passthrough.
- Unit, variants: `badge.spec.tsx` — `yellow`, `red`, `slate`, `violet` render borderless with their exact classes; `destructive` stays solid (it keeps `border-transparent`).
- Unit, drift pin: `booking-status.spec.ts` — for each of the 7 `BookingStatus`, the variant in `BOOKING_STATUS_TONE` carries the same background and text classes as `BOOKING_STATUS_CLASSES`.
- Unit, per feature (label and tone as before, both locales): booking detail, mark-complete and reschedule (each of the 7 statuses); service create, edit and deactivate (`ACTIVE` success, `INACTIVE` slate); staff detail and invite (`MANAGER`, `STAFF`, both slate); billing (`TRIAL` info, `ACTIVE` success, `PAST_DUE` warning, `SUSPENDED` destructive, `CANCELING` and `EXEMPT` neutral). Specs: the matching `*.spec.tsx`, `useBookingDetailTopbarSync.spec.tsx`, `BillingPage.spec.tsx`.
- **Negative, named, one per setter:** "clears the topbar badge when it unmounts" in `BookingDetailPage`, `MarkCompleteBookingPage`, `RescheduleBookingPage`, `ServiceCreatePage`, `ServiceEditPage` (through `useServiceEditSession.spec.ts`), `ServiceDeactivatePage`, `StaffDetailPage`, `InviteForm`, `BillingPage` specs. Each fails if the cleanup line is removed.
- Unit, seeds: `team-route.spec.ts` (invite seeds `STAFF`, other routes `null`), `DashboardLayoutShell.spec.tsx` (the seed reaches the provider); `topbar-route.spec.ts` no longer asserts the removed flags; `billing-route.spec.ts` keeps the cancel and section cases.
- Integration / tenant isolation: not applicable, no backend, BFF or data change.
- E2E, each a `test.step` of an existing test, no new test file: `booking-detail.spec.ts` (staff detail shows `topbar-status-badge`, and moving from detail to its mark-complete or reschedule page and back keeps the badge); `services-manage.spec.ts` (the edit page shows the service badge); `services-create.spec.ts` (create then list leaves no stale badge); `team-invite.spec.ts` (the existing `Gerente` header assert stays, and invite then list leaves no role badge); `billing-page-smoke.spec.ts` (existing asserts, new test id). Customer E2E (`topbar-booking-status-badge`) must keep passing untouched.
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean (function and file caps: `.tsx` 200 lines, `.ts` function 40, file 300)

**Resolved during story-discovery (2026-12-09):**
- **Pattern:** plain composition: one data slot in the route-scoped provider and one presentational component. Force: four near-identical badge blocks in `Topbar.tsx`, each importing its own feature's vocabulary, and the size and shape class string copied five times (Topbar ×3, `TopbarBillingBadge`, `CustomerTopbar`).
- **Decisions:** 1. Component lives in `shells/dashboard/components/` (per this TD), not `shared/components/ui/`: after the change only two copies of the shape remain, under the 3-copy promotion rule (decided by: evidence `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, reviewer-accepted); the customer topbar stays out (TD question 3). 2. Test id: generic `topbar-status-badge` on the component, billing asserts migrate (decided by: evidence, reviewer-agreed). 3. Server seed kept: layouts pass a server-translated `{ label, tone }` (decided by: this TD, reviewer). 4. Every setter clears on unmount, because removing the route gates removes the only thing hiding a stale badge; five setters have no cleanup today (decided by: evidence). 5. New tones are colour-named raw-palette variants (`yellow`, `red`, `slate`, `violet`) next to the existing four, which already use raw palette classes like 26 other `ui/` files; the docs' semantic-token rule (`docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` colour tokens) is not extended to them, and tokenizing `ui/` is a separate TD (decided by: user, 2026-12-09). 6. The visible shift of service "Ativo" (emerald to green) is accepted (decided by: user, 2026-12-09, "small and not that perceptible, welcome for standardization").
- **Design review:** `TopbarStatusBadge`: presentational, no port needed (no I/O); replaceability is the `tone` union; reuse checked: `ui/badge` variants and `TopbarBillingBadge`'s variant map are folded in, no second copy; likely next changes: (1) a fifth feature badge, 0 shell files; (2) customer topbar and the other six `BOOKING_STATUS_CLASSES` consumers adopt `BOOKING_STATUS_TONE`, one file each. Load: not a hot path.
- **Out of scope / Non-goals:** the customer topbar and its provider; migrating the other six `BOOKING_STATUS_CLASSES` consumers; semantic colour tokens for `ui/`; any other visual change; the timeline palette `SCHEDULE_BOOKING_TIMELINE_CLASSES`.
- **Independent review:** Codex, 1 round, `BLOCKED_NEEDS_DECISION` (0 Critical, 3 Important, 2 Minor); accepted: keep `billing-route.ts` and drop only `isBillingPageRoute`, fix the `BillingStatusBadge.tsx` comment, tinted variants are borderless while `destructive` stays solid, add route-transition tests; rejected with evidence: "clear only the current owner" (React runs all unmount cleanups before any mount effect of the same commit, and the booking hooks already rely on it; the new unit test and E2E steps prove it here); the one open decision (semantic tokens) was settled by the user. No second round: the user's answer matched the recommended option.
- **Not verified:** which existing E2E walks booking detail to mark-complete or reschedule (the implementer picks the right spec from `booking-detail.spec.ts` and its neighbours); the full list of the customer E2E that assert `topbar-booking-status-badge` (sampled, not enumerated); no local build, lint or browser run was done in discovery; `billing-route.ts` consumers and `isBillingPageRoute` usage were grepped once and are re-checked at implementation.
