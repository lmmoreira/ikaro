# TD74 — TOPBAR-GENERIC-STATUS-BADGE

## Status

- **Type**: Technical Debt / Dashboard shell (refactor, no behaviour change)
- **Priority**: Low, the lowest we track (nice-to-have; nothing is broken and no user sees a difference; take it only when someone is already in the topbar for another reason)
- **Context**: `apps/web/shells/dashboard/components/` (`topbar-status-context.tsx`, `Topbar.tsx`, `TopbarBillingBadge.tsx`), the booking, services, team and billing pages that set a status, and the three section layouts that seed one
- **Created**: 2026-12-03
- **Discovered**: M26-S41 (PR #880), 2026-12-03. Adding the fourth status badge to the topbar showed that each feature repeats the same four steps (a slot in the context, a setter, a route gate, a label source). The PR followed the existing convention on purpose; this TD records the alternative.
- **State**: ✅ Done — implemented and merged via PR #904 (2026-12-10).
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

The shell's `Topbar` renders one empty slot node and registers it in the provider (`badgeSlot` / `setBadgeSlot`). A page renders `<TopbarStatusBadge label tone />` with a label it has already translated; the component `createPortal`s a `Badge` into that node. It is the only place a topbar badge is drawn and it owns the shared size and shape classes (today copied inline three times in `Topbar.tsx`).

**The badge's life is the page's life.** It is drawn by React as part of the page's own tree, so it appears with the page and disappears with it: no set/clear effects, no mounted-ref guard, no server seed, and a late `setState` on an unmounted page cannot badge the next route. (Design change during implementation, 2026-12-09, after the first review rounds: the first version pushed `{ label, tone }` into a context slot from an effect and seeded it from three layouts, which needed lifecycle guards and extra server reads. A spike validated the portal and the owner chose it: "we always go for the most correct solution".)

**Tones are the only styling API.** There is no `className` escape hatch: it would leave the colour decision in the feature, which is why the `ReactNode` slot was rejected.

`BadgeTone` is the `ui/badge` variant set. Booking's colours that match no existing tone (yellow, red, slate, violet) are added as variants, and `BOOKING_STATUS_TONE` is pinned to `BOOKING_STATUS_CLASSES` by a spec, so booking looks exactly as before. The `slate` variant also reproduces the service "Inativo" and the team role badge exactly (all three are `slate-100/600`), so the only visible difference of the story is the service "Ativo" badge, `emerald-100/700` to the existing `success` tone `green-100/800` (accepted by the owner, 2026-12-09).

- The route gates disappear from the shell: a page shows its badge while it is mounted.
- The shell stops importing booking's class map; booking's colours become tones.
- **No server seed.** On a direct load the badge appears right after hydration instead of in the first paint (accepted by the owner, 2026-12-09); the three layouts lose their seed reads.
- A feature wraps the shell component in a small badge component that owns its vocabulary (`BookingTopbarBadge`, `ServiceTopbarBadge`, `StaffRoleTopbarBadge`; billing inline), so the label and tone mapping exists once.

Rejected, with reasons:
- **A `ReactNode` slot:** lets any page inject arbitrary markup into the shell chrome, and keeps the colour decision in the feature.
- **Normalizing booking colours across all consumers:** changes the look of the customer and staff UIs and loses status distinctions (`COMPLETED` vs `CANCELLED`, the violet of `NO_SHOW`). It needs a design decision, so it is out of scope. The other six `BOOKING_STATUS_CLASSES` consumers (customer topbar, staff booking detail, `BookingCard`, `SchedulingExceptionRow`, customer `BookingListItem`, status icon) may migrate to the tone later, one at a time.
- **Doing it inside M26-S41:** an unrelated refactor of three working features in a PR that only moves one badge.

## Stories

### Story 0 — One generic topbar badge slot ⚪ ✅ Done

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` § Staff/Manager Shell, `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model and § Reuse the repo's UI primitives, `docs/CODE_STANDARDS.md`
**Dependencies:** M26-S41 (adds the fourth slot this story folds in)
**Pattern:** plain composition: a portal slot in the existing route-scoped provider. Force removed: four near-identical blocks in the shell, each importing its own feature's vocabulary.

**Description:**
Replace the four per-feature status slots of `DashboardTopbarStatusProvider` with one portal slot, draw every badge through one `TopbarStatusBadge`, and migrate every setter and every server seed onto it. Behaviour and look are unchanged for the user, apart from the one shade noted in the product acceptance criterion and the badge appearing just after hydration on a direct load.

Questions for discovery (all decided; see **Resolved during story-discovery** below):
1. **Server seeding.** Originally: seed from the layouts. Superseded (2026-12-09): no seed; the page renders its badge into the topbar's slot and the three layouts lose their seed reads.
2. **Where a status is set.** Originally: per-page hooks. Superseded: no hook; the page renders `TopbarStatusBadge` (through a feature wrapper) and React owns its lifetime.
3. **The customer topbar** (`features/customer/components/customer-topbar-status-context.tsx`) is a separate provider with its own slots; left out of this TD.
4. **Tone mapping (decided).** Booking's per-status colours are kept exactly by adding the missing tones (yellow, red, slate, violet) to the `ui/badge` variants and adding `BOOKING_STATUS_TONE`; there is no `className` escape hatch.

**Backend HTTP surface:** none. **BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** none expected (existing label keys are reused).

**Files to create/modify** (locked at `/story-discovery`, all paths under `apps/web/` unless noted; each file's own `.spec` is part of the change):

*Create* (each with its own spec)
- `shells/dashboard/components/TopbarStatusBadge.tsx`: `label` + `tone`; `createPortal`s a `Badge` (`shrink-0 px-3.5 py-2 text-[0.875rem] font-semibold`, `data-testid="topbar-status-badge"`) into the provider's `badgeSlot`, and draws nothing without one.
- `features/booking/components/dashboard/bookings/BookingTopbarBadge.tsx`, `features/booking/components/dashboard/services/ServiceTopbarBadge.tsx`, `features/staff/components/team/StaffRoleTopbarBadge.tsx`, `features/booking/components/dashboard/bookings/recurring/RecurringTopbarBadge.tsx` (recurring-request status, replacing the page's body chip), `features/booking/components/dashboard/resources/ResourceTopbarBadge.tsx` (the resource's type, slate like a team role, on the create, edit and deactivate pages): each owns its vocabulary (label key and tone) once.
- `shells/dashboard/components/topbar-status-badge.fixture.ts` (`expectTopbarBadge`) and `features/booking/components/dashboard/bookings/topbar-badge.fixture.ts` (the 7 statuses × 2 locales cases).

*Modify*
- `shells/dashboard/components/topbar-status-context.tsx`: `badgeSlot` + `setBadgeSlot` replace the four per-feature slots, setters and initial props.
- `shells/dashboard/components/Topbar.tsx`: one `<span ref={setBadgeSlot} className="contents" />`; drops the four blocks, the booking class map import and the route-gate flags.
- `shells/dashboard/components/DashboardLayoutShell.tsx`: `topbarStatusProps` goes (it only carried seeds).
- `shells/dashboard/model/topbar-route.ts`, `billing-route.ts` (`isBillingPageRoute` only), `team-route.ts` (`resolveTeamCreateAction`): gate flags and seed plan removed.
- `shared/components/ui/badge.tsx`: tinted, borderless variants `yellow`, `red`, `slate`, `violet`; exports `BadgeTone`, `badgeVariants`.
- `features/booking/model/booking-status.ts`: `BOOKING_STATUS_TONE` (kept in step with `BOOKING_STATUS_CLASSES` by a spec); `features/billing/model/billing-view-model.ts`: `BILLING_BADGE_TONE`.
- `app/dashboard/{bookings,services,team}/layout.tsx`: seeds and their fetches removed.
- Pages: `BookingDetailPage`, `MarkCompleteBookingPage` (local `status` state), `RescheduleBookingPage` (`showTopbarBadge`, default true; the scheduling-exception reschedule page passes `false`), `ServiceCreatePage`, `ServiceEditPage`, `ServiceDeactivatePage`, `StaffDetailPage`, `InviteForm`, `BillingPage`: render the badge component.
- `features/booking/hooks/useBookingDetailTopbarSync.ts`, `useServiceEditSession.ts`, `features/billing/hooks/useBillingTopbarStatus.ts`: no longer touch the topbar.
- `e2e/billing-page-smoke.spec.ts` and the booking, services, team E2E: assert `topbar-status-badge`.

*Delete*
- `shells/dashboard/components/TopbarBillingBadge.tsx` (+ spec); the feature `use-*-topbar-badge.ts` hooks and the `model/` badge builders of the first version.

*Docs (stale-reference sweep, same PR)*
- `docs/AGENT_PATTERNS.md` Pattern #26, `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (`topbar-status-context.tsx` entry), `journeys/manager/prototypes/billing/dev-notes.md`, `journeys/staff/prototypes/{agenda,servicos}/dev-notes.md`, this TD file.

*Verify-only*
- `features/customer/**` (separate provider); `shells/dashboard/components/DashboardSectionShell.tsx`, `app/dashboard/loyalty/layout.tsx`; `features/booking/components/dashboard/resources/*` and `features/platform/**`; `ChargeStatusBadge` variants.

**Acceptance criteria — product:**
- [ ] Every status badge in the dashboard topbar (booking, service, team role, billing) appears on the same routes with the same label, in both locales. Booking, team, billing and service "Inativo" look exactly as before; the only visible difference is the service "Ativo" badge, `emerald-100/700` to `green-100/800`.
- [ ] No stale badge: after leaving a page that set a badge, the next route shows none (or its own).

**Acceptance criteria — technical:**
- Unit, portal: `TopbarStatusBadge.spec.tsx` — draws into the slot with the shared size and shape; paints each tone; draws nothing without a topbar; a new label replaces the old one, the next page replaces it, and it goes with the page; a `setState` after the page is gone does not badge anything.
- Unit, provider and shell: `topbar-status-context.spec.tsx` (the slot is offered once the topbar registers it), `Topbar.spec.tsx` (draws whatever the page renders on any route, none otherwise), `DashboardLayoutShell.spec.tsx` (the provider is mounted above the page).
- Unit, variants: `badge.spec.tsx` — `yellow`, `red`, `slate`, `violet` render borderless with their exact classes; `destructive` stays solid.
- Unit, drift pin: `booking-status.spec.ts` — for each of the 7 `BookingStatus`, `BOOKING_STATUS_TONE` carries the same background and text classes as `BOOKING_STATUS_CLASSES`.
- Unit, per feature (label and tone, both locales): booking detail, mark-complete and reschedule (each of the 7 statuses, plus "no badge when `showTopbarBadge` is false"); `ServiceTopbarBadge`, `StaffRoleTopbarBadge`, `BookingTopbarBadge` and their pages; billing (`TRIAL` info, `ACTIVE` success, `PAST_DUE` warning, `SUSPENDED` destructive, `CANCELING` and `EXEMPT` neutral).
- **Negative, named:** "clears the topbar badge when it unmounts" in each page spec: the badge leaves with the page by construction.
- Integration / tenant isolation: not applicable, no backend, BFF or data change.
- E2E, each a `test.step` of an existing test, no new test file: `booking-detail.spec.ts` (staff detail shows `topbar-status-badge`, and moving from detail to its mark-complete or reschedule page and back keeps the badge); `services-manage.spec.ts` (the edit page shows the service badge); `services-create.spec.ts` (create then list leaves no stale badge); `team-invite.spec.ts` (the existing `Gerente` header assert stays, and invite then list leaves no role badge); `billing-page-smoke.spec.ts` (existing asserts, new test id). Customer E2E (`topbar-booking-status-badge`) must keep passing untouched.
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean (function and file caps: `.tsx` 200 lines, `.ts` function 40, file 300)

**Resolved during story-discovery (2026-12-09):**
- **Pattern:** a portal slot in the route-scoped provider and one component that draws into it (lifetime = the page's, nothing to set or clear). Force: four near-identical badge blocks in `Topbar.tsx`, each importing its own feature's vocabulary, and the size and shape class string copied five times (Topbar ×3, `TopbarBillingBadge`, `CustomerTopbar`).
- **Decisions:** 1. Component lives in `shells/dashboard/components/` (per this TD), not `shared/components/ui/`: after the change only two copies of the shape remain, under the 3-copy promotion rule (decided by: evidence `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, reviewer-accepted); the customer topbar stays out (TD question 3). 2. Test id: generic `topbar-status-badge` on the component, billing asserts migrate (decided by: evidence, reviewer-agreed). 3. No server seed: the badge appears just after hydration on a direct load (decided by: the owner, 2026-12-09, replacing the original seed decision). 4. No setter and no clear: the badge is part of the page's own tree, so removing the route gates cannot leave a stale one (decided by: the owner, after a spike). 5. New tones are colour-named raw-palette variants (`yellow`, `red`, `slate`, `violet`) next to the existing four, which already use raw palette classes like 26 other `ui/` files; the docs' semantic-token rule (`docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` colour tokens) is not extended to them, and tokenizing `ui/` is a separate TD (decided by: user, 2026-12-09). 6. The visible shift of service "Ativo" (emerald to green) is accepted (decided by: user, 2026-12-09, "small and not that perceptible, welcome for standardization").
- **Design review:** `TopbarStatusBadge`: presentational, no port needed (no I/O); replaceability is the `tone` union; reuse checked: `ui/badge` variants and `TopbarBillingBadge`'s variant map are folded in, no second copy; likely next changes: (1) a fifth feature badge, 0 shell files; (2) customer topbar and the other six `BOOKING_STATUS_CLASSES` consumers adopt `BOOKING_STATUS_TONE`, one file each. Load: not a hot path.
- **Out of scope / Non-goals:** the customer topbar and its provider; migrating the other six `BOOKING_STATUS_CLASSES` consumers; semantic colour tokens for `ui/`; any other visual change; the timeline palette `SCHEDULE_BOOKING_TIMELINE_CLASSES`.
- **Independent review:** Codex, 1 round, `BLOCKED_NEEDS_DECISION` (0 Critical, 3 Important, 2 Minor); accepted: keep `billing-route.ts` and drop only `isBillingPageRoute`, fix the `BillingStatusBadge.tsx` comment, tinted variants are borderless while `destructive` stays solid, add route-transition tests; rejected with evidence: "clear only the current owner" (React runs all unmount cleanups before any mount effect of the same commit, and the booking hooks already rely on it; the new unit test and E2E steps prove it here); the one open decision (semantic tokens) was settled by the user. No second round: the user's answer matched the recommended option.
- **Not verified:** which existing E2E walks booking detail to mark-complete or reschedule (the implementer picks the right spec from `booking-detail.spec.ts` and its neighbours); the full list of the customer E2E that assert `topbar-booking-status-badge` (sampled, not enumerated); no local build, lint or browser run was done in discovery; `billing-route.ts` consumers and `isBillingPageRoute` usage were grepped once and are re-checked at implementation.
