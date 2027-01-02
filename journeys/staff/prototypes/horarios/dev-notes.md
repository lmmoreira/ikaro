# Dev Notes — STAFF: Horários (Schedule & Closure Management)

## Overview

Dashboard section for managing the weekly schedule of bookings and controlling schedule closures/openings. Fully shipped (`M13-S21`, ✅ Done). Updated 2026-07-31 — this file previously described the journey as unbuilt and cited pre-domain-slice paths (`apps/web/components/schedule/**`); the real components live under the domain-slice tree.

## File map (all ✅ shipped)

| File | Status |
|---|---|
| `apps/web/app/dashboard/schedule/page.tsx` | ✅ Exists |
| `apps/web/features/booking/components/dashboard/schedule/SchedulePage.tsx` | ✅ Exists |
| `apps/web/features/booking/components/dashboard/schedule/ClosureFormSheet.tsx` | ✅ Exists |
| `apps/web/features/booking/components/dashboard/schedule/RemoveClosureDialog.tsx` | ✅ Exists |
| `apps/web/features/booking/components/dashboard/schedule/OpeningFormSheet.tsx` | ✅ Exists |
| `apps/web/features/booking/components/dashboard/schedule/RemoveOpeningDialog.tsx` | ✅ Exists |
| `apps/web/features/booking/components/dashboard/schedule/ScheduleDateTimeRangeSheet.tsx` | ✅ Exists — shared date/time-range sub-form, not mentioned in the original draft |
| `apps/web/features/booking/components/dashboard/schedule/ScheduleRemovalDialog.tsx` + `ScheduleRemovalSummary.tsx` | ✅ Exists — shared removal-confirmation building blocks used by both `RemoveClosureDialog` and `RemoveOpeningDialog`, not mentioned in the original draft |
| `apps/bff/http/schedule/*.http` | ✅ Exists |

## BFF calls (all verified — endpoints implemented)

> The `{ type: '...' }` error shapes below are illustrative, not BFF error codes. Errors are RFC 9457 Problem Details carrying the backend codes in `packages/types/src/error-codes.ts` (`BookingErrorCode`; see `docs/ERROR_CATALOG.md`): date in the past → `BOOKING_CLOSURE_DATE_IN_PAST` / `BOOKING_OPENING_DATE_IN_PAST`; closure overlap → `BOOKING_SCHEDULE_ALREADY_CLOSED`; existing opening → `BOOKING_SCHEDULE_OPENING_ALREADY_EXISTS`; day already open in settings → `BOOKING_DAY_ALREADY_OPEN_IN_SETTINGS`.

```
GET /v1/schedule/closures?from=YYYY-MM-DD&to=YYYY-MM-DD
  Header: Authorization: Bearer {jwt}
  Response: { items: ScheduleClosure[] }   // ScheduleClosureListResponse

POST /v1/schedule/closures
  Header: Authorization: Bearer {jwt}
  Body: { date: string, reason: 'STAFF_DAY_OFF'|'MAINTENANCE'|'HOLIDAY', startTime?: string, endTime?: string, notes?: string }
  Response 201: ScheduleClosure
  Response 409: { type: 'ClosureConflict', message: string }
  Response 422: { type: 'PastDateError', message: string }

DELETE /v1/schedule/closures/:id → 204

GET /v1/schedule/openings?from=YYYY-MM-DD&to=YYYY-MM-DD
  Header: Authorization: Bearer {jwt}
  Response: { items: ScheduleOpening[] }   // ScheduleOpeningListResponse

POST /v1/schedule/openings
  Header: Authorization: Bearer {jwt}
  Body: { date: string, startTime: string, endTime: string, notes?: string }
  Response 201: ScheduleOpening
  Response 409: { type: 'OpeningConflict' }
  Response 422: { type: 'PastDateError' | 'DayAlreadyOpenError' }

DELETE /v1/schedule/openings/:id → 204

GET /v1/bookings?status=<csv>&from=YYYY-MM-DD&to=YYYY-MM-DD
  Header: Authorization: Bearer {jwt}
  Response: paginated BookingListItem[]
  status: the page sends every status (SCHEDULE_BOOKING_STATUS_ALL, features/booking/model/booking-status.ts) —
          PENDING, INFO_REQUESTED, APPROVED, REJECTED, CANCELLED, COMPLETED, NO_SHOW. ScheduleStatusFilterMenu hides
          PENDING by default (SCHEDULE_BOOKING_STATUS_DEFAULT); it is not an APPROVED-only calendar.
```

## Screen: SchedulePage (`/dashboard/schedule`)

**File:** `apps/web/app/dashboard/schedule/page.tsx` + `apps/web/features/booking/components/dashboard/schedule/SchedulePage.tsx` (✅ Exists)

**Type:** Server page — prefetches the current week's closures, openings, and bookings of all statuses (the default view hides PENDING); passes to the client component.

**Week range:** Monday–Sunday of the currently selected week (default: current week).

## Component: SchedulePage (client)

**File:** `apps/web/features/booking/components/dashboard/schedule/SchedulePage.tsx` (✅ Exists — real component name; an earlier draft called this `ScheduleView`)

**Client component** (`'use client'`) — handles selected day state and sheet open/close.

**Props** (`SchedulePageProps`, `SchedulePage.tsx`): `initialClosures`, `initialOpenings`, `initialBookings`, `businessHours`, `todayKey`, `weekStartKey`, `initialSelectedDateKey?`, `slotGranularityMinutes`. The route (`app/dashboard/schedule/page.tsx`) reads `?weekStart=` and `?date=` from the URL, resolves them in the tenant's timezone, and fetches closures, openings and the week's bookings (`listAllBookings`) before rendering. The earlier `ScheduleViewProps` / `ScheduleState` shapes are gone: the page's state and handlers live in `useSchedulePageController` (`features/booking/schedule/`), which `SchedulePage` calls.

**Week navigation:** `weekStartKey` drives the `from`/`to` query params on all BFF calls and the `WeekNav` component (prev/next arrows). The header label covers the whole visible week, so a week crossing a month reads `Outubro – Novembro 2026` (M18-S11, shared `WeekNav`). Advancing a week = `weekStartKey + 7 days`. The time grid re-fetches when `weekStartKey` changes.

**Time grid:**
- Show slots from `businessHours[dayOfWeek].open` to `businessHours[dayOfWeek].close`
- For normally-closed days (`business_hours[dayOfWeek] = null`): show empty state + "Abrir dia especial" CTA
- For days with a `ScheduleOpening`: show green opening window rows; rows outside the opening = grey
- Slot height: 72px per 30-min slot (`getSlotHeight` in `schedule-timeline-formatting.ts`; raised from 48 by TD44 Story 5 — see below), scaling with `slot_granularity_minutes`
- Booking blocks: blue left border + `--ba-secondary` background in the prototype; the shipped blocks tint per booking status (`SCHEDULE_BOOKING_TIMELINE_CLASSES` in `booking-status.ts`, e.g. APPROVED `bg-green-50`, NO_SHOW `bg-violet-50`); link to `/dashboard/bookings/[id]`
- Closure blocks: grey hatch (`repeating-linear-gradient 135deg`) + grey left border; onclick opens `RemoveClosureDialog`
- If a booking falls inside a closure window: orange tint + warning icon (UC-010a A4)

**Week strip dots:** the shipped strip is the shared `WeekNav` (`shells/dashboard/components/WeekNav.tsx`), not a Horários-specific one: a dot (`bg-blue-600`, `bg-white/80` on the highlighted day) per day that has ≥1 visible booking (after the status filter), a ScheduleOpening or a ScheduleClosure (`buildActiveDates`, `schedule-page-derived.ts`); no dot if empty; closed days rendered with `opacity-40` (`buildDimmedDates`). The prototype's green `#16a34a` dot differs from the shipped blue one.

**No FAB for closures/openings:** the shipped page has no floating action button for these. `ScheduleDayHeader` (`ScheduleDayHeader.tsx:24-25,85-90`) renders header buttons: "Bloquear período" (`onBlockPeriod`) on open days and "Abrir dia especial" (`onOpenSpecialDay`) on closed days. The only floating control on the page is `ResourceFilterMenu`'s own always-on-top filter button.

## Component: ClosureFormSheet (UC-010a)

**File:** `apps/web/features/booking/components/dashboard/schedule/ClosureFormSheet.tsx` (✅ Exists)

**shadcn/ui:** shipped as `ScheduleDateTimeRangeSheet` on `BookingActionSheetShell` (`bookings/sheets/BookingActionSheetShell.tsx`), a molecule on the shared `ui/dialog`: a bottom sheet on mobile, a centred card from `sm`. No `<Sheet>` component and no right-side variant.

**Form fields:**

| Field | Component | Validation |
|---|---|---|
| `date` | date picker (`Popover` + `Calendar`) | required; not in the past |
| `reason` | `NativeSelect` | required; one of `STAFF_DAY_OFF`, `MAINTENANCE`, `HOLIDAY` |
| `startTime` | `TimeSelectField` (`ui/select`) | optional; if provided, `endTime` must also be provided |
| `endTime` | `TimeSelectField` (`ui/select`) | optional; must be > `startTime` |
| `notes` | `<Textarea>` | optional; max 200 chars |

**Labels (pt-BR):**
- `STAFF_DAY_OFF` → "Folga da equipe"
- `MAINTENANCE` → "Manutenção"
- `HOLIDAY` → "Feriado"
- Empty start/end = full-day closure. Shipped hint (`dashboard.schedule.fullDayHint`): "Se a data inteira estiver bloqueada, deixe horário inicial e final em branco." (the prototype HTML `00`/`01` draws a shorter "Vazio = dia inteiro" — prototype copy, not the shipped string)

**Error messages (pt-BR):**
- 409 overlap, including a full-day vs partial conflict (one code, `BOOKING_SCHEDULE_ALREADY_CLOSED`): "A agenda já está fechada para esta data."
- 422 past date (`BOOKING_CLOSURE_DATE_IN_PAST`): "Não é possível fechar a agenda para uma data no passado."
- 400 half-filled time range (`BOOKING_CLOSURE_TIME_RANGE_INCOMPLETE`): "Informe o horário de início e término, ou deixe ambos em branco para um fechamento de dia inteiro."
- Warning (201 + bookings exist, UC-010a A4): non-blocking inline banner (`dashboard.schedule.closureWarning`) — "# agendamento já está dentro deste bloqueio." / "# agendamentos já estão dentro deste bloqueio."
- (Error strings are the shipped `packages/i18n/locales/pt-BR/errors.json` copy; the earlier draft wording here differed.)

**On success:** close sheet; optimistically update `SchedulePage` state; show warning banner if returned (do NOT block on warning — closure was created)

## Component: RemoveClosureDialog (UC-010b)

**File:** `apps/web/features/booking/components/dashboard/schedule/RemoveClosureDialog.tsx` (✅ Exists, built on the shared `ScheduleRemovalDialog`/`ScheduleRemovalSummary`)

**shadcn/ui:** shipped as `ScheduleRemovalDialog` on `BookingActionSheetShell` (shared `ui/dialog`; bottom sheet on mobile, centred card from `sm`) — confirmation only, compact

Shows: reason label + formatted date + time range. "Remover bloqueio" button = destructive red. On success: 204, close sheet, remove from local state.

## Component: OpeningFormSheet (UC-010c)

**File:** `apps/web/features/booking/components/dashboard/schedule/OpeningFormSheet.tsx` (✅ Exists)

**Form fields:**

| Field | Component | Validation |
|---|---|---|
| `date` | date picker (`Popover` + `Calendar`) | pre-filled from selected closed day; editable |
| `startTime` | `TimeSelectField` (`ui/select`) | required |
| `endTime` | `TimeSelectField` (`ui/select`) | required; must be > `startTime` |
| `notes` | `<Textarea>` | optional; max 200 chars |

**Error messages (pt-BR):**
- 409 already exists (`BOOKING_SCHEDULE_OPENING_ALREADY_EXISTS`): "Já existe uma abertura de agenda para esta data."
- 422 past date (`BOOKING_OPENING_DATE_IN_PAST`): "Não é possível abrir a agenda para uma data no passado."
- 422 day already open (`BOOKING_DAY_ALREADY_OPEN_IN_SETTINGS`): "Este dia já está aberto nas configurações de horário de funcionamento."
- 422 resource opening with no business-wide opening on a normally closed day (`BOOKING_TENANT_OPENING_REQUIRED`): "Abra o negócio para essa data antes de abrir um recurso específico."
- 422 resource opening wider than the business window (`BOOKING_OPENING_EXCEEDS_TENANT_WINDOW`): "A janela de abertura do recurso não pode ultrapassar a abertura do negócio para essa data."
- 409 on removing a business-wide opening with dependent resource openings (`BOOKING_TENANT_OPENING_HAS_RESOURCE_DEPENDENTS`): "Remova as aberturas específicas de recursos dessa data antes de remover a abertura geral do negócio."

## Component: RemoveOpeningDialog (UC-010d)

Same pattern as `RemoveClosureDialog`. Shows date + window. "Remover abertura" = destructive. On 204: revert day to closed state in local view.

## BottomNav visibility

`SchedulePage` is a top-level dashboard route — BottomNav should be visible (unlike drill-down detail pages). No suppression needed.

## Route registration

Shipped: `apps/web/app/dashboard/schedule/page.tsx` is in the dashboard sidebar nav (the `DASHBOARD_NAV` registry in `shells/dashboard/model/dashboard-nav.ts`, `Clock` icon, label key `nav.schedule`).

## shadcn/ui component map

| Prototype pattern | shadcn/ui |
|---|---|
| FAB button | not built — header buttons in `ScheduleDayHeader` (`onBlockPeriod`, `onOpenSpecialDay`) |
| Bottom sheet (form) | `BookingActionSheetShell` (shared `ui/dialog`) via `ScheduleDateTimeRangeSheet` |
| Confirmation sheet | `BookingActionSheetShell` via `ScheduleRemovalDialog` |
| Booking time block | `<Card>` with coloured left border via `className` |
| Closure block (hatch) | plain `<div>` — CSS `repeating-linear-gradient` not in shadcn |
| Warning inline banner | plain amber `<div>` in `ScheduleDayHeader` (`closureWarning`); errors use `FeedbackMessage` |
| Success inline banner | not built (there is no `Alert` component) |

## Resolved decisions (all shipped in `M13-S21`)

1. **Calendar granularity** — week strip (Mon–Sun day buttons) + a time grid for the selected day, as prototyped.
2. **Booking block interaction** — clicking an approved booking navigates to `/dashboard/bookings/[id]`.
3. **Warning banner** — UC-010a A4 is non-blocking: closure is created, then a warning banner shows if approved bookings exist in the window.
4. **BFF `.http` coverage** — `apps/bff/http/schedule/*.http` exists for all closure/opening/availability endpoints.

---

## ✅ Resource-scoped extension (UC-010e, UC-010f — M21 Cluster 1, shipped `M21-S05`)

> Added by the `/discovery-to-milestone` promotion of `docs/discovery/multivertical-booking/`, shipped by `M21-S05`. Everything above this line is shipped (`M13-S21`) and untouched. `07-horarios-recurso.html` (relocated from the discovery folder's `staff-05-horarios-recurso.html`) is discovery-only illustrative material, not a validated `journeys/` prototype — it grounded the resource-scoped-calendar *mechanism*, but the shipped UI followed this section's own description instead of that file's separate-page illustration (confirmed during `M21-S05` story discovery, 2026-09-04).

**What shipped:** `resourceId` is now an optional field on both `POST /schedule/closures` and `POST /schedule/openings` (existing endpoints — no new routes), plus a `resourceId` query filter on both `GET` list endpoints, all on the same `/dashboard/schedule` route (no new route). The UI is **two separate controls, not one picker** — revised mid-implementation after live testing surfaced a real manager need ("show me everyone's schedule at once") a single-select picker structurally couldn't answer, plus a second, independent need to choose which resource a *new* block/opening applies to:
- **`ResourceFilterMenu`** — a floating, multi-select checkbox filter (mirrors the existing `ScheduleStatusFilterMenu`'s trigger+popover shape) controlling what the *calendar view* shows. Zero resources checked = today's exact tenant-wide behavior, byte-identical to before this story (non-regression requirement). One or more checked = an **explicit separate tenant-wide fetch plus one fetch per checked resource** (`N+1` requests, not `N`) — the backend's `resourceId` filter is an exact match (`resourceId = :id OR IS NULL`, never both in the same response), so the tenant-wide items that always apply to every resource have to be fetched on their own request rather than assumed to ride along inside a resource-scoped response; all results are merged and de-duplicated client-side. Persisted the same way the existing status filter already is (`schedule-preferences.ts`, `localStorage`-backed) — except the resource-id set is additionally **scoped by `tenantId`** in that storage (unlike the status filter, which is a fixed tenant-agnostic enum), so a multi-tenant staff user switching tenants never carries a stale resource id from one tenant into another. A selected resource id that later disappears from the active resource list (deactivated after being checked) is automatically dropped from both the live query and the persisted preference. A failed fetch surfaces as an inline error banner on the page instead of silently rendering an empty schedule.
- **`ResourceSelectField`** — a single-select `<select>` embedded inside `ClosureFormSheet`/`OpeningFormSheet`, deciding which *one* resource the block/opening being created applies to. Deliberately **decoupled** from `ResourceFilterMenu`'s selection: `resourceId` is a single nullable field on the aggregate, not a list, so "I'm viewing 3 resources' calendars merged" has no single answer for "which resource does this new block belong to" — the field always resets to "Todo o negócio" fresh each time a sheet opens, never inheriting the view filter's checked state.

Both controls are MANAGER-only (rendered only for `role === 'MANAGER'`, sourced via the dashboard-wide `TenantProvider`) and both exclude the tenant's own `LOCATION` resource from their options — `resourceId = null` ("Todo o negócio") already represents that scope. See `docs/DOMAIN_MODEL.md` § Booking Context (`Resource` aggregate) and `docs/API_CONTRACTS.md` § Schedule Closures and § Schedule Openings for the full backend/BFF contract (unchanged by this UI revision).

**Auth exception:** a request body with `resourceId` set requires `MANAGER` specifically (not `STAFF`) — the tenant-wide case (`resourceId` omitted) is unchanged, still `MANAGER|STAFF`. Neither `ResourceFilterMenu` nor `ResourceSelectField` render at all for STAFF (hidden, not disabled) — both gated on `role === 'MANAGER'`, sourced via the dashboard-wide `TenantProvider` (extended by `M21-S05` to carry `role`, since no client component in this feature previously needed it). See `docs/API_CONTRACTS.md`.

**File map:**

| File | Status |
|---|---|
| `apps/web/features/booking/schedule/useSelectableResources.ts` | ✅ Done — shared hook (active, non-`LOCATION` resources) behind both controls below |
| `apps/web/features/booking/components/dashboard/schedule/ResourceFilterMenu.tsx` | ✅ Done — multi-select checkbox filter, MANAGER-only, mirrors `ScheduleStatusFilterMenu` |
| `apps/web/features/booking/components/dashboard/schedule/ResourceSelectField.tsx` | ✅ Done — single-select `<select>`, MANAGER-only, embedded in the create sheets |
| `SchedulePage.tsx` | ✅ Extended — renders `ResourceFilterMenu`, threads the checked-resource-id set through the existing `useSchedulePageController`/`schedule-page-ui-state` composition |
| `ClosureFormSheet.tsx` / `OpeningFormSheet.tsx` | ✅ Extended — render `ResourceSelectField`, pass its own locally-selected `resourceId` (if any) into the create request body |
| `schedule-preferences.ts` | ✅ Extended — persists the checked resource-id set the same way `selectedStatuses` already is, but keyed by `tenantId` (resource ids are tenant-specific, unlike the fixed `BookingStatus` enum) |
| `useSchedule.ts` | ✅ Extended — `useScheduleClosures`/`useScheduleOpenings` now accept a `resourceIds: readonly string[]` array; when non-empty, fan out the tenant-wide scope plus one request per id via `useQueries`, merge+de-duplicate the results client-side, and surface `isError`/`error` if any scoped request fails |
| `schedule-page-core-data.ts` | ✅ Extended — reconciles the persisted selected-resource-id set against the tenant's live active-resource list every render (MANAGER only), dropping any id no longer active |
| `apps/web/providers/tenant-provider.tsx` | ✅ Extended — `TenantState`/`TenantProvider` now also carry the actor's `role` (optional — the customer shell never sets it) |
| `packages/types/src/schedule.dto.ts` | ✅ Extended — `resourceId` added to `ScheduleClosure`/`ScheduleOpening`/`CreateClosureRequest`/`CreateOpeningRequest` |

**BFF calls (extended existing endpoints, no new routes):**

```text
GET /v1/schedule/closures?from=...&to=...&resourceId=       // resourceId optional; ResourceFilterMenu issues one call per checked resource PLUS one explicit tenant-wide call (resourceId omitted) whenever any resource is checked
GET /v1/schedule/openings?from=...&to=...&resourceId=       // resourceId optional; same fan-out
POST /v1/schedule/closures   { ..., resourceId?: string }   // 404 if resourceId set and not found/cross-tenant
POST /v1/schedule/openings   { ..., resourceId?: string }   // 404 if resourceId set and not found/cross-tenant
GET /v1/resources?type=&isActive=                            // UC-044 — feeds both ResourceFilterMenu and ResourceSelectField
```

**Navigation links (resolved):** `07-horarios-recurso.html`'s sidebar/bottom-nav no longer points at the discovery-set screens: "Horários" links `08-visao-geral-manager.html` — kept deliberately (owner decision, TD53-S9, 2026-10-21): `07` and `08` are both manager screens and `08` is the manager entry file, whereas the staff pages link `00-schedule.html` (`journeys/LEGACY_PROTOTYPES.md` § Pitfalls: nav items link the canonical entry file). "Serviços" links `../servicos/01-servicos-list.html` and "Turmas" links `../turmas/01-turmas-proximas.html`. The shipped implementation never navigates to this illustrative screen (both controls live in-page on the existing route). The same rule applies to the manager-only `09-colunas-buffer.html` and `09b-so-walace.html`: their active "Horários" item links the manager entry file `08-visao-geral-manager.html`, not themselves (fixed in the journeys docs-audit); `08`'s own closure block links `02-remove-closure.html` (the removal dialog), no longer `href="#"`.

**Resolved decisions (`M21-S05`):**
- [x] `ResourceFilterMenu` defaults to nothing checked — "Todo o negócio" (tenant-wide) — on first load. `LOCATION` is excluded from both controls' options entirely (functionally redundant with the tenant-wide default).
- [x] `ResourceFilterMenu`'s view-time selection (view filter) and `ResourceSelectField`'s write-time selection (which resource a *new* block/opening applies to) are independent, non-syncing state — see "What shipped" above for why.
- [x] A single-select picker was tried first and replaced with the multi-select filter after live testing showed "view every resource's schedule merged together" is a real, common manager need the single-select shape couldn't express at all.
- [x] `ResourceFilterMenu` shows a localized empty-state message ("Nenhum recurso ainda") instead of a blank bordered area when the tenant has no selectable (active, non-`LOCATION`) resources yet.

---

## ✅ Backend/BFF done, frontend redesigned — M22 Cluster 2: Manager multi-resource column view (UC-057)

**Backend + BFF:** `GET /v1/schedule/day-grid` — ✅ Done, shipped in `M22-S05` (merged, PR #506). Read-only, no migration.

```
GET /v1/schedule/day-grid?date=YYYY-MM-DD
  Header: Authorization: Bearer {jwt}   (MANAGER)
  Response: { date, columns: [{ resourceId, name, type, blocks: [{ startsAt, endsAt, kind: 'BOOKING'|'CLASS_SESSION', refId }] }] }
```

Returns **every** active resource's column unconditionally — no `resourceIds` filter param. `blocks` only ever carries `BOOKING`/`CLASS_SESSION` occupancy; it does **not** include closures/openings.

**Frontend — redesigned during discussion 2026-09-24, before `M22-S06` implementation started.** `08-visao-geral-manager.html` originally mocked (2026-07-29, CAND-13c) a standalone grid rendering **every** active resource as its own column. That was dropped: a column-per-resource layout doesn't scale (a 60-resource tenant — many instructors/rooms/equipment — can't fit that many columns regardless of UC-057 A1's type-tab narrowing, which only gets down to sub-groups still too large to render side by side). No layout can show every resource "at a glance" past a handful; the only workable shape is a manager curating a small subset.

That curation tool already exists and shipped in `M21-S05`: the floating **`ResourceFilterMenu`** checkbox filter (see the "Resource-scoped extension" section above). The resolved design reuses it instead of building a new unbounded grid:

- **Zero resources checked** (today's default) → unchanged single merged timeline — no regression.
- **One or more resources checked** → render those checked resources as real side-by-side columns for the selected day, built from **two already-existing sources, no new backend work**:
  - *Bookings* → `GET /schedule/day-grid` (M22-S05), filtered **client-side** to the checked `resourceId`s (the endpoint already resolves `refId` per resource; the frontend just discards the unchecked columns from the response — an optional `resourceIds` query param would trim payload size later, but isn't required to ship this).
  - *Closures/openings* → the existing `resourceId`-scoped fetch (`M21-S05`, unchanged) — already fans out one call per checked resource + one tenant-wide call, merged client-side. **Confirmed 2026-09-24: a manager who checks a resource with a closure already sees that closure today** — this mechanism doesn't need to change, only get rendered per-column instead of merged into one board.

A rejected intermediate idea (worth recording so it isn't re-proposed): labeling each block in the *existing single merged timeline* with a resource-name badge (reusing the `ResourceNameBadge` pattern already used for closures/openings) instead of building columns at all. Rejected because it needed new backend plumbing (`StaffBookingCardResponse` has no resource field — bookings aren't resource-scoped in the DTO) for a *weaker* result (reading labels on shared overlap lanes) than just rendering the day-grid endpoint's already-resolved columns for the checked subset.

**This rejection is scoped to Day view specifically, not badges in general.** `TD44` Story 1 (`/story-discovery`, 2026-09-24) later applies a materially different version of this same badge idea to **Week view**, where columns genuinely aren't viable (7 day-cards × N resource-columns doesn't fit, unlike Day view's single day). It sidesteps the objection above entirely: rather than needing a new resource field on the booking DTO, it derives resource identity client-side from the already-shipped `GET /schedule/day-grid` response (`M22-S05`) — the same lookup technique `schedule-resource-columns.ts` already uses for Day view's columns, just fanned across the 7 visible days instead of one. See the "TD44 addition" entry below.

**File map:**

| File | Status |
|---|---|
| `apps/backend/.../schedule-day-grid.controller.ts` + `get-schedule-day-grid.use-case.ts` | ✅ Done (`M22-S05`) |
| `apps/bff/src/features/booking/schedule-day-grid.controller.ts` | ✅ Done (`M22-S05`) |
| `apps/web/features/booking/components/dashboard/schedule/ScheduleMainView.tsx` | ✅ Done — `M22-S06`. Extracted from `SchedulePage.tsx` (avoids a 3-way nested ternary, SonarCloud S3358); picks week view / bounded columns board / single-day timeline. |
| `apps/web/features/booking/components/dashboard/schedule/ScheduleResourceColumnsBoard.tsx` | ✅ Done — `M22-S06`. A thin layout wrapper rendering one *unmodified* `ScheduleTimelineBoard` per checked resource — day-grid is used only as a `resourceId → booking-id` lookup, filtering the existing unscoped week-bookings list per column (respecting the status filter — a matched booking whose status is unchecked is excluded, not shown as a placeholder) and feeding it straight into the existing `buildTimelineDayData`, not a new rendering engine. Inline in `SchedulePage.tsx`'s Day view, not a separate page/route. |
| `apps/web/features/booking/schedule/schedule-resource-columns.ts` | ✅ Done — `M22-S06`. The booking-id-set join + tenant-wide-closure/opening merge, pure and unit-tested. |

**Open questions — both resolved during `M22-S06`'s own `/story-discovery` (2026-09-24):**
- [x] `docs/USE_CASES.md` UC-057's Main Flow/A1 — reworded to match the bounded/checked-subset behavior (done, same date).
- [x] Route-level relationship to `SchedulePage` — inline in the existing route's Day view only; Week view was untouched **by M22-S06 itself** (its own per-day mini cards already reflected the resource filter for closures/openings, unchanged). See `plan/M22-MULTIVERTICAL-SERVICE-AVAILABILITY.md`'s `M22-S06` entry for the full resolved design, including the tenant-wide-closure-in-every-column rule and the "Ocupado" fallback for an unmatched booking id. **`TD44` Story 1 (2026-09-24) later changes Week view's own behavior for bookings** — see the entry immediately below.

**`TD44` addition — Week view resource-filtered bookings + compact resource-summary line (✅ Done — `TD44` Story 1, Story 2):**

- Gap: Week view's booking rendering never respected "Filtrar recurso" at all (only closures/openings did) — inconsistent with Day view's columns board, which both narrows and labels bookings by resource.
- Story 1 shipped design: a booking shows in Week view only if ≥1 of its assigned resources is checked. Zero checked = unchanged default.
- Mechanism: `useScheduleWeekDayGrid` in `useSchedule.ts` (`useQueries`, one `GET /schedule/day-grid` call per visible day, gated on `resourceIds.length > 0`) — same shape as the existing per-resource `useScheduleClosures`/`useScheduleOpenings` fan-out, just fanned by day instead of by resource. No backend/BFF change. `schedule-week-resource-bookings.ts` turns the fetched responses into a `bookingId -> resourceId[]` lookup (`buildWeekBookingResourceIds`) and the filtering rule itself (`isBookingVisibleForResourceFilter`) — the same day-grid-as-lookup technique `schedule-resource-columns.ts` already uses for Day view, reused rather than reinvented.
- Filtering happens entirely in the data layer, before `weekTimelineCards` is computed (`schedule-page-timeline-derived.ts`) — **`ScheduleMainView.tsx`/`ScheduleWeekView.tsx` needed no changes at all**, since the pre-filtered events just flow through the existing `weekTimelineCards` prop, the same way closure/opening badges already did. (This corrects an incorrect story-discovery assumption that Week view would need the raw `selectedResourceIdSet`/`resourceNameById` props the way the Day-view columns board does — it doesn't, since it never builds its own columns.)
- Story 1 files: `useSchedule.ts`, `schedule-week-resource-bookings.ts` (new), `schedule-timeline-events.ts` (`BookingTimelineEvent.resourceNames: readonly string[]`), `schedule-timeline.ts`, `schedule-timeline-formatting.ts` (new — 3 unrelated helpers split out purely to stay under the 250-line file cap, re-exported from `schedule-timeline.ts`), `ScheduleTimelineEventRenderer.tsx`, `schedule-page-core-data.ts`/`schedule-page-timeline-derived.ts`/`schedule-page-query-data.ts`.
- `TD43` (shipped) fixed the cross-midnight disappearance for the Day-view columns board only. Week view is unchanged: bookings show on their own day and buffer tails aren't drawn, as before. See TD43.
- **Story 2 (`/story-discovery` 2026-09-25) — replaced the per-resource `ResourceNameBadge` row with a compact summary line:** Story 1's original render gave each matched booking one `ResourceNameBadge` per matched resource, wrapped inline next to the status badge — unbounded height growth as match count grew, a risk Story 1's own implementation notes flagged as unverified (short bookings + `flex-wrap` could clip under `overflow-hidden`). Story 2 replaces it with a fixed-shape single line instead: the title/subtitle/status row is unchanged; a new line is added directly below it, separated by a divider (the existing time-range text moves below this new line). Zero assigned resources → no divider, no line (non-regression). Exactly one → the name, no count. Two or more → the type-prioritized name (**STAFF > ROOM > EQUIPMENT**, alphabetical tiebreak within the same type — priority is baked into `resourceNames`' own sort order, not re-derived by the renderer) + a `+N` suffix for the rest (e.g. 3 assigned → "Camila +2"). `data-testid="timeline-block-resource-summary"` — distinct from `timeline-block-resource-name`, which stays reserved for openings/closures (untouched by this story).
  - **Round 2 (bot review + live testing):** a `role="group"` + `aria-label` fix for the line's accessible name; a shared content-driven minimum block height (`getSlotHeight`'s new `minSlotHeightPx` param) applied to Day view's single timeline, Day view's resource-columns board, and Week view's day-cards alike, closing an overflow/clipping risk found via live testing of a real 30-minute booking. **Superseded by `TD44` Story 4 below** — `minSlotHeightPx` conflated the grid's own coordinate unit with each block's content-fit floor, which also inflated the whole day's scroll height; Story 4 decouples the two.
  - **Round 3 — accessibility take 3 + "always show it" (live user testing + Codex, 2026-09-25):** `role="group"` passed WAI-ARIA correctness but tripped SonarCloud S6819. A `<div>`'s implicit `generic` role structurally can't carry its own accessible name regardless of role/sr-only attempts, and the booking block is a single `<Link>` whose own `ariaLabel` is the actually-focusable/announced unit anyway — so `BookingResourceSummaryLine` reverted to a plain, fully presentational `aria-hidden="true"` div with no role, and `renderBookingTimelineEvent` composes the full assigned-resource list straight into the link's own `ariaLabel` instead (`"<contactName>, <resourceNames joined>"`). Separately, the user asked for resource identity to show on **every** booking with an assignment, in both Day and Week view, **regardless of `ResourceFilterMenu` check state** — Story 1's day-grid-lookup mechanism only ever knew names for *checked* resources, so this needed a real backend change: `StaffBookingCardResponse`/`ListBookingsUseCase` gained `assignedResources: { resourceId, resourceType, resourceName }[]`, sourced from `booking_line_resource_assignments` and batched per page (`TypeOrmBookingRepository.findResourceAssignmentsByBookingId`, new `typeorm-booking-resource-assignments.helpers.ts` for the row-grouping). The frontend now derives `resourceNames` directly from `booking.assignedResources` inside `buildBookingTimelineEvent`, independent of filter state — this also makes the line appear in Day view's merged timeline and resource-columns board for free, since both already funnel through the same function. **Week view's own booking-visibility filter (`isBookingVisibleForResourceFilter`) is unchanged and still checked-resource-gated** — only the summary line's content stopped depending on check state. This retired the round-1/round-2 `resourceTypeById`/`bookingResourceNamesById`-as-name-lookup machinery as dead code (`compareResourceIdsByTypePriority` → `compareResourceAssignmentsByTypePriority`, operating on `{resourceType, resourceName}` pairs directly instead of a resourceId-keyed map). Full detail: TD44 Story 2 round 3.
  - Files (final, all rounds): `schedule-resource-priority.ts` (`compareResourceAssignmentsByTypePriority`), `BookingResourceSummaryLine.tsx` (new — the rendered line, `aria-hidden="true"`, no role), `ScheduleTimelineEventRenderer.tsx` (composes the `Link`'s `ariaLabel` from contact name + resource names; footer is a `flex-col` of the summary line then the time range), `schedule-timeline-events.ts` (`buildBookingTimelineEvent` derives `resourceNames` from `booking.assignedResources`), `schedule-timeline-formatting.ts` (`DESKTOP_MIN_BLOCK_HEIGHT_PX`/`COMPACT_MIN_BLOCK_HEIGHT_PX`), plus backend (`typeorm-booking.repository.ts`, `typeorm-booking-resource-assignments.helpers.ts`, `list-bookings.use-case.ts`) and BFF (`bookings.types.ts`, `bookings.mapper.ts`) changes threading `assignedResources` through.

- **`TD44` Story 4 (`/story-discovery` 2026-09-25) — decoupled slot/block height, minimum-granularity content variant, scroll-to-now, and removed redundant status/count labels:** four related information-density fixes from live-testing feedback after Story 2 shipped.
  1. **Grid coordinate unit decoupled from the per-block content-fit floor.** `getSlotHeight(slotGranularityMinutes, scale)` lost its `minHeightPx` param — it's now purely the grid's pixels-per-slot unit (48px/30-min slot at scale 1, the same value the formula already produced pre-Story-2, since the old bare 18px floor never won). `DESKTOP_MIN_BLOCK_HEIGHT_PX`/`COMPACT_MIN_BLOCK_HEIGHT_PX` (values unchanged) are applied per block instead, via a new `getBlockMinHeightPx(compact)` helper, as a CSS `minHeight` on each block's own `TimelineBlockShell` style — a short block can render visually taller than its own slot without inflating the whole day's scroll height, the same way Google Calendar renders short events. Fixes the ~1944px-tall business day Story 2's shared floor produced; a 9-hour day is back to ~864px.
  2. **Minimum-granularity content variant — reverted by `TD44` Story 5 below.** A booking whose duration equals the tenant's `slotGranularityMinutes` dropped only its time-range line (redundant with its own vertical position in the now-readable grid) — the resource-summary line from Story 2 still rendered when assigned. A booking longer than minimum granularity was unchanged. Story 5 restores the time-range line at every duration; see its own entry below.
  3. **Scroll-to-now.** Loading Day view (single timeline and the resource-columns board) or Week view for a range that includes today auto-scrolls once, landing with ~1h of lookback above "now," instead of always starting at the active window's opening time — new `schedule-scroll-to-now.ts` (`resolveNowMarkerTopPx` + `useScrollToNowOnce`), keyed off `selectedDateKey`/the visible week's start so a refetch never re-triggers it. The resource-columns board anchors to only its first rendered column, since each column can have its own independently-resolved active window until `TD44` Story 3 (shared hour axis) ships.
  4. **Removed redundant status/count labels.** `ScheduleTimelineBoard.tsx`'s compact board (Week view's day-cards) no longer renders its own status badge or "N agendamento(s) neste dia" count — both were exact duplicates of information already shown elsewhere (the day-card's own separate header badge, `ScheduleWeekView.tsx`, is untouched and still shows status once). Day view's equivalent elements were removed too, for consistency: `ScheduleMainView.tsx`'s status badge and `ScheduleDayHeader.tsx`'s count badge, along with the now-dead `resolveTimelineTitle`/`timelineTitle`/`bookingEventCount`/`hasBookingInSelectedDay` plumbing through `schedule-page-derived.ts`/`schedule-page-controller-result.ts`/`SchedulePage.tsx`.
  - Files: `schedule-timeline-formatting.ts`, `schedule-timeline.ts`, `schedule-scroll-to-now.ts` (new), `ScheduleTimelineEventRenderer.tsx` (new `data-testid="timeline-block-time-range"`), `ScheduleTimelineBoard.tsx` (new scroll-to-now marker, shared by both boards), `ScheduleMainView.tsx`, `ScheduleResourceColumnsBoard.tsx`, `ScheduleWeekView.tsx` (new `data-testid="schedule-week-day-badge"` on its own header badge), `ScheduleDayHeader.tsx`, `schedule-page-derived.ts`, `schedule-page-controller-result.ts`, `SchedulePage.tsx`. Full detail: TD44 Story 4.
  - **Round 2 (CodeRabbit round-1 findings + live testing on the deployed PR, 2026-09-25):** the fixed per-board floor (`DESKTOP_MIN_BLOCK_HEIGHT_PX`/`COMPACT_MIN_BLOCK_HEIGHT_PX`) still visibly overflowed a short booking's true time span (a 30-min Week-view booking rendered 96px tall against a true 22px slot) — `getBlockMinHeightPx` became content-aware (`(compact, extraLineCount)`), shrinking the floor to match how many of the 2 optional footer lines a block actually renders; Week view's compact scale rose from 0.45 to 0.85 now that the page no longer needs to fit in one screen (see sticky toolbar below); an attempt to also drop the resource-summary line at minimum granularity in Week view specifically was tried and reverted within this same round — it broke Story 1/2's own resource-filtering feature, which depends on that line staying visible. CodeRabbit separately found and this round fixed: the scroll-to-now guard didn't reset when the marker's DOM node changed (root cause of the round-1 Playwright failure — a Week→Day view switch at the same date silently skipped the new marker's scroll), a closed "today" card never mounted the marker at all, and the new e2e test's `nextOpenDateKey(0)` fixture could silently decouple from `todayKey` on a Sunday. Also from live testing (not CodeRabbit): the Week-view day-card badge and a new Day-view header badge now show a booking count (`bookingsOnDay`, extended with an explicit `=0` case) instead of the redundant open/closed status text; `ScheduleResourceColumnsBoard`'s per-column "Nada agendado neste dia" text was removed in favor of that single page-level count; and `SchedulePage`'s week/day picker + header now sit in a `sticky top-[3.375rem]` wrapper (reusing the same sticky pattern `Topbar`/`Sidebar` and `CustomerTabNav` already use — no `DashboardShell.tsx` change needed). Full detail: TD44 Story 4 Round 2.

- **`TD44` Story 5 (`/story-discovery` 2026-09-27) — restored the time-range line at every duration, raised the base slot height:** live product feedback reconsidering Story 4's own minimum-granularity trade-off, now that scroll-to-now and the decoupled per-block `minHeight` (both Story 4) make a modestly taller calendar comfortable to navigate. The time-range line (`data-testid="timeline-block-time-range"`) now always renders, in every board — the `isMinimumGranularity`/`showTimeRangeLine` special case is removed entirely; `extraLineCount` is simply `Number(showResourceLine) + 1`. To keep a minimum-granularity block's rendered height from looking disproportionate next to its real duration, `getSlotHeight`'s base multiplier was raised from 48 to **72** (picked via a live comparison of 60/64/72 against the running app, across Day and Week view, during story-discovery) — an 18-slot (9-hour) business day now renders at ≈1296px, still comfortably navigable with scroll-to-now already in place. Files: `ScheduleTimelineEventRenderer.tsx`, `schedule-timeline-formatting.ts`. Full detail: TD44 Story 5.

## ✅ Done — M18-S10: who is held after each booking, and why (prototypes `09-colunas-buffer.html`, `09b-so-walace.html`)

**Story:** `plan/M18-BOOKING-IMPROVEMENTS.md` § M18-S10 (backend-ts + bff-ts + web-ts, size L). **Problem:** `ScheduleResourceColumnsBoard` draws a matched booking as `scheduledAt + totalDurationMins` (`schedule-timeline-events.ts`), ignoring the day-grid block's `endsAt`, which already includes the effective gap `max(service buffer, resource turnover)`. A manager sees free-looking time the availability engine will refuse — and nothing records *why* the time is held, so the origin cannot be shown.

**Segment content (every segment, every time — including when only one resource is checked):**
- Line 1: `{resource} · até {HH:MM}` — who is held.
- Line 2: `Buffer do serviço {service} · {N} min` or `Virada do recurso · {N} min` — why. A legacy row with no recorded origin shows `Origem não registrada`.
- Tooltip: full sentence (a service buffer holds every resource of the booking; a resource turnover holds only that resource).
- Not clickable; never takes a lane from a booking.

**Behavior rules (locked in the story):**
- Service buffer → same label in every resource column of the booking. Resource turnover → only the causing resource's column (see 09:30 in `09-colunas-buffer.html`: only Walace is held, the Localização is free).
- `max(buffer, turnover)`; a tie goes to the service; both 0 → no segment. Only the booking's last line carries the service buffer; a legged line's gap is turnover only.
- Tail geometry = `block.endsAt − booking end` (positive only); `gap` only supplies the label. Multi-line → one tail; unmatched "Ocupado" placeholder → none; tail crossing midnight → TD43's fixed banner.
- Columns board: one strip per held resource. Merged Day timeline (no resource checked) and Week day-cards: one strip per booking — runs to the longest hold, names every resource held until then, cause = service buffer if any of them has it, else the turnover, else "Origem não registrada". MANAGER only; with resources checked in Week view only those are considered. These two views are not drawn in the prototype.

**Data:** `resource_occupancy` gains nullable `gap_minutes` + `gap_source` (`SERVICE_BUFFER` | `RESOURCE_TURNOVER`), written with the row at booking time by the same `gapFor` the availability pre-filter already uses (create, reschedule, recurring materialization); a resource reassignment recomputes it from the target resource; `GET /schedule/day-grid` blocks gain `gap: { source, minutes, serviceName | null } | null` (`serviceName` = the booking line's `service_name_at_booking`, joined already). No new endpoint. Legacy rows stay NULL (no backfill).

**File map (implemented):**

| Layer | Files |
|---|---|
| Domain | `availability.service.ts` (`resolveFlatGap`), `resource-gap-source.ts` (new — `resolveGap`, the single rule), `day-grid-occupancy-block.ts` |
| Application | `resource-occupancy-candidate-builders.helpers.ts`, `resource-reassignment.helpers.ts`, `materialize-recurring-schedule-occurrences.helpers.ts`, `resource-occupancy-repository.port.ts`, `get-schedule-day-grid.use-case.ts` |
| Infrastructure | `resource-occupancy.entity.ts`, `typeorm-resource-occupancy.write-queries.ts`, `typeorm-booking-availability.adapter.ts`, new migration `AddGapToResourceOccupancy` |
| Types/BFF | `packages/types/src/schedule.dto.ts`, `apps/bff/src/features/booking/schedule.types.ts` (both `DayGridBlock`) |
| Web | `schedule-resource-columns.ts`, `schedule-timeline-events.ts`, `schedule-timeline.ts`, `schedule-timeline-event-list.ts`, `ScheduleTimelineEventRenderer.tsx`, `ScheduleBufferBlock.tsx` (new), `TimelineBlockShell.tsx`, `ScheduleResourceColumnsBoard.tsx` |
| i18n | `packages/i18n/locales/{pt-BR,en}/web.json` — `dayGridBuffer*` keys |

**Prototype notes:** both files are built from `08-visao-geral-manager.html` using the real Oct 8 Lavacar BeloAuto occupancy (bookings 11:00/13:00/16:00 → held until 12:30/15:00/17:30) plus an illustrative 09:00 Lavagem rápida with a 30-min Walace turnover (not Walace's real turnover, which is 5 min) to contrast the two origins. `09b-so-walace.html` is the one-resource-checked case. Free cells are tinted green only in the prototype so gaps are readable; the real board does not tint free time. Nav links point at real, existing screens (`../turmas/01-turmas-proximas.html`).

**Navigation links (resolved):** `08-visao-geral-manager.html` links the real screens `../turmas/02-roster-dia.html` and `../turmas/01-turmas-proximas.html`.

## ✅ Done — M23-S50: both filters move together as a dock (`10-filtros-flutuantes.html`)

Drawn 2026-10-16. The status filter and, for a MANAGER, the resource filter are two pills in one `FloatingFilterDock`: dragging either (or choosing a corner in either "Posição" row) moves both; they stack along the corner with **status nearest the corner and resource further out**, and never overlap. One remembered corner for the Horários page, per tenant, separate from the Agenda's. Full behavior, components and offsets: `../agenda/dev-notes.md` § "M23-S50" and `../../agenda.md` § "M23-S50 addition". Variants: `#cantos-tl|tr|bl|br`, `#posicao`, `#mobile`. A STAFF user has no resource filter, so the dock holds one pill.

## TD57-S12 — failure states of the schedule page (✅ built — `TD57-S12`)

`11-erros-carregar.html` (hash states): `#agenda` — `schedule-fetch-error`, a page-level `FeedbackMessage` with retry (`SchedulePage`); `#colunas` — `day-grid-fetch-error`, replaces the resource columns board, with retry (`ScheduleResourceColumnsBoard`); `#filtro` — `resource-filter-error`, inside the floating resource-filter popover with retry (`ResourceFilterMenu`); `#recurso` — `resource-select-field-error`, field level (outline + `aria-describedby` message) under the Recurso select of the closure/opening sheet (`ResourceSelectField`). Before TD57-S12 these were bare red text boxes with no retry (the prototype `11` draws the new state); the retry button on `#agenda`, `#colunas` and `#filtro` is new: it refetches the failed query and its label is `dashboard.schedule.retry` (both locales).


## Locked-feature gate (billing, UC-125 — built, `M25-S29`) — not drawn in this journey

When the tenant's plan does not hold `BOOKING`, the routes `/dashboard/schedule` do not render the screens above: `FeatureGate` renders `LockedFeaturePage` instead (`features/billing/components/FeatureGate.tsx`), the sidebar/bottom-nav item shows `NavLockMark`, and a layout that would read a record for its topbar skips that read (`isShellRouteLocked`, `shells/dashboard/model/dashboard-shell-context.ts`). The route-to-feature registry is `shared/lib/billing/feature-registry.ts` (`ROUTE_FEATURES`); the backend (`@RequiresFeature`) is the real enforcement. The locked screens are drawn in `manager/prototypes/billing/` (`03`, `03b`), not here.
