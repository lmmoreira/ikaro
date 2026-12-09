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

## Chosen approach (proposed, not decided; settled at `/story-discovery`)

One generic data slot instead of one per feature:

`topbarBadge: { label: string; tone: BadgeTone } | null`, set by the page with a label it has already translated, and drawn by a single `TopbarStatusBadge` component. That component is the only place a topbar badge is drawn, and it owns the shared size and shape classes (today copied inline three times in `Topbar.tsx`).

**Tones are the only styling API.** There is no `className` escape hatch: it would leave the colour decision in the feature, which is why the `ReactNode` slot was rejected.

`BadgeTone` is the `ui/badge` variant set. Booking's colours that match no existing tone (yellow, red, slate, violet) are added as variants, and `BOOKING_STATUS_CLASSES` becomes `BOOKING_STATUS_TONE`, so booking looks exactly as before. Service and team map to existing tones; the small shade shifts (`emerald` to `green`, `slate` to `gray`) are accepted and listed in the acceptance criteria.

- The route gates disappear from the shell: a page shows its badge while it is mounted and clears it on unmount (the pattern `useBillingTopbarStatus` already follows).
- The shell stops importing booking's class map; booking's colours become tones.
- The three server-seeded layouts keep working only if the seed carries a label the layout can translate on the server; this is the main design question for discovery.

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
Replace the four per-feature status slots of `DashboardTopbarStatusProvider` with one `topbarBadge` slot, and migrate every setter and every server seed onto it. Behaviour and look are unchanged for the user.

Questions for discovery, each with a recommendation:
1. **Server seeding.** The booking, services and team layouts seed a status before the page renders. Recommend the layout passing an already translated label and a tone (the server already has the locale messages through `loadDashboardShellContext`), over keeping the old per-feature initial props.
2. **Where a status is set.** Recommend each page keeping its own hook (`useBookingDetailTopbarSync`, the service edit hook, `useBillingTopbarStatus`) and passing the new setter in as a listener, because `hooks/` may not import the shell's context.
3. **The customer topbar** (`features/customer/components/customer-topbar-status-context.tsx`) is a separate provider with its own slots; recommend leaving it out of this TD.
4. **Tone mapping (decided).** Booking's per-status colours are kept exactly by adding the missing tones (yellow, red, slate, violet) to the `ui/badge` variants and turning `BOOKING_STATUS_CLASSES` into `BOOKING_STATUS_TONE`; there is no `className` escape hatch. Discovery confirms the exact variant names and lists the service and team shade shifts.

**Backend HTTP surface:** none. **BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none expected (existing label keys are reused).

**Files to create/modify:** locked at `/story-discovery`. Candidates: `topbar-status-context.tsx` (+ spec), `Topbar.tsx` (+ spec), `TopbarStatusBadge.tsx` (+ spec, new), `shared/components/ui/badge.tsx` (new tone variants), `features/booking/model/booking-status.ts` (`BOOKING_STATUS_TONE`), `TopbarBillingBadge.tsx` (delete), `app/dashboard/{bookings,services,team}/layout.tsx`, `useBookingDetailTopbarSync.ts`, `ServiceEditPage.tsx`, `ServiceCreatePage.tsx`, `ServiceDeactivatePage.tsx`, `StaffDetailPage` and the invite form, `BillingPage.tsx` and `useBillingTopbarStatus.ts`, the booking detail, reschedule and mark-complete pages, and the specs that assert the old slots.

**Acceptance criteria — product:**
- [ ] Every status badge in the dashboard topbar (booking, service, team role, billing) appears on the same routes with the same label, in both locales. Booking and billing look exactly as before; service and team differ only by the listed shade shifts (`emerald` to `green`, `slate` to `gray`).

**Acceptance criteria — technical:**
- Unit: the provider's one slot (set, clear, seed); `Topbar` draws the badge on any route when the slot is set and none when it is `null`; one named test per migrated feature proving its badge still shows with its old label and tone; **negative, named:** a page that unmounts clears the badge.
- E2E: the existing booking, service and team E2E that already assert the topbar badge keep passing; no new test.
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean
