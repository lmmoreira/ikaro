# STAFF — Horários (Schedule & Closure Management)

**Actor(s):** STAFF | MANAGER  
**Goal:** View the calendar of bookings and manage schedule closures and openings  
**UCs covered:** UC-010a, UC-010b, UC-010c, UC-010d, UC-010e, UC-010f, UC-057 (✅ Done — M22 Cluster 2, manager bounded multi-resource column view)  
**Status:** Built — resource-scoped extension shipped in `M21-S05`; the Cluster 2 bounded multi-resource columns board shipped in `M22-S06`, see `dev-notes.md`

## Flow

```mermaid
flowchart TD
    classDef existing fill:#e6ffe6,stroke:#3a3
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee

    Start(["Sidebar → Horários"]) --> Schedule["/dashboard/schedule<br/>Week calendar — bookings (all statuses, filterable)<br/>+ closures + openings overlay"]

    Schedule --> WeekNav(("Navegar semana"))
    WeekNav --> Schedule  %% o rótulo do mês cobre toda a semana visível: "Outubro – Novembro 2026" (M18-S11)

    Schedule --> ClickSlot(("Botão Bloquear período<br/>(cabeçalho do dia)"))
    ClickSlot --> ClosureSheet["ClosureFormSheet<br/>Bloquear período<br/>(UC-010a)"]
    ClosureSheet --> ClosureForm{"Formulário válido?"}
    ClosureForm -- não --> ClosureSheet
    ClosureForm -- sim → POST /closures --> ClosureSuccess["calendário atualizado<br/>slot marcado como bloqueado"]
    ClosureSuccess --> Schedule

    Schedule --> ClickClosure(("Click em bloqueio existente"))
    ClickClosure --> RemoveClosureSheet["RemoveClosureDialog<br/>Remover bloqueio?<br/>(UC-010b)"]
    RemoveClosureSheet -- cancelar --> Schedule
    RemoveClosureSheet -- confirmar → DELETE /closures/:id --> RemoveClosureSuccess["calendário atualizado<br/>slot liberado"]
    RemoveClosureSuccess --> Schedule

    Schedule --> ClickClosedDay(("Click em dia fechado<br/>(business_hours null)"))
    ClickClosedDay --> OpeningSheet["OpeningFormSheet<br/>Abrir dia especial<br/>(UC-010c)"]
    OpeningSheet --> OpeningForm{"Formulário válido?"}
    OpeningForm -- não --> OpeningSheet
    OpeningForm -- sim → POST /openings --> OpeningSuccess["calendário atualizado<br/>janela de abertura exibida"]
    OpeningSuccess --> Schedule

    Schedule --> ClickOpening(("Click em abertura existente"))
    ClickOpening --> RemoveOpeningSheet["RemoveOpeningDialog<br/>Remover abertura?<br/>(UC-010d)"]
    RemoveOpeningSheet -- cancelar --> Schedule
    RemoveOpeningSheet -- confirmar → DELETE /openings/:id --> RemoveOpeningSuccess["dia volta ao estado fechado"]
    RemoveOpeningSuccess --> Schedule

    class Schedule,ClosureSheet,ClosureSuccess,RemoveClosureSheet,RemoveClosureSuccess,OpeningSheet,OpeningSuccess,RemoveOpeningSheet,RemoveOpeningSuccess existing

    %% M21 Cluster 1 — resource-scoped extension (MANAGER-only, shipped M21-S05)
    Schedule --> ResourceFilter(("MANAGER marca um ou mais<br/>Resources no filtro"))
    ResourceFilter --> ScheduleScoped["Week view: mesma tela,<br/>calendário mesclado dos Resources<br/>marcados (UC-010e/f)"]
    ScheduleScoped --> ClickSlot
    ScheduleScoped --> ClickClosedDay
    ScheduleScoped --> ResourceFieldPick(("no formulário, MANAGER escolhe<br/>1 Resource p/ este bloqueio/abertura"))
    ResourceFieldPick --> ClosureSheet
    ResourceFieldPick --> OpeningSheet

    class ResourceFilter,ScheduleScoped,ResourceFieldPick existing

    %% M22 Cluster 2 — bounded multi-resource columns board (MANAGER-only, Day view, shipped M22-S06)
    ResourceFilter --> ScheduleColumns["Day view: uma coluna por Resource<br/>marcado, bookings + closures/openings<br/>próprios + tenant-wide (UC-057)"]
    ScheduleColumns --> ClickColumnBlock(("Click em bloco de uma coluna"))
    ClickColumnBlock --> ClickSlot
    ClickColumnBlock --> RemoveClosureSheet
    ClickColumnBlock --> RemoveOpeningSheet

    class ScheduleColumns,ClickColumnBlock existing
```

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/dashboard/schedule` | `SchedulePage` (week calendar grid) | M13-S21 | ✅ Done |
| Closure creation bottom sheet | `ClosureFormSheet` within `SchedulePage` | M13-S21 | ✅ Done |
| Closure removal confirmation | `RemoveClosureDialog` within `SchedulePage` | M13-S21 | ✅ Done |
| Opening creation bottom sheet | `OpeningFormSheet` within `SchedulePage` | M13-S21 | ✅ Done |
| Opening removal confirmation | `RemoveOpeningDialog` within `SchedulePage` | M13-S21 | ✅ Done |
| Resource filter (view) + resource-scoped calendar | `ResourceFilterMenu` within `SchedulePage` | M21-S05 | ✅ Done (M21 Cluster 1, UC-010e/f) |
| Resource field (write, per action) | `ResourceSelectField` within `ClosureFormSheet`/`OpeningFormSheet` | M21-S05 | ✅ Done (M21 Cluster 1, UC-010e/f) |
| Day-view columns board (one column per checked Resource) | `ScheduleResourceColumnsBoard` within `ScheduleMainView` | M22-S06 (+ TD43, TD44) | ✅ Done (M22 Cluster 2, UC-057) |
| Buffer/turnover-blocked tail inside each column | `ScheduleTimelineEventRenderer` (new `buffer` event kind) | M18-S10 | ✅ Done — prototype `09-colunas-buffer.html` |

## Prototype

Folder: `staff/prototypes/horarios/`

| File | Screen | UC | Status |
|---|---|---|---|
| `index.html` | Navigation hub + dry-run checklist | — | ✅ Criado |
| `00-schedule.html` / `00-schedule-next.html` | Semana atual / próxima semana | UC-010a–d | ✅ Criado |
| `01-closure-form.html` | Bloquear período | UC-010a | ✅ Criado |
| `01b-closure-conflict.html` | Bloqueio em conflito | UC-010a | ✅ Criado |
| `01c-closure-warning.html` | Bloqueio criado com aviso (agendamentos na janela) | UC-010a A4 | ✅ Criado |
| `02-remove-closure.html` | Bloqueio removido | UC-010b | ✅ Criado |
| `03-closed-day.html` | Dia fechado | UC-010c | ✅ Criado |
| `04-opening-form.html` | Abrir dia especial | UC-010c | ✅ Criado |
| `05-opening-created.html` | Abertura criada | UC-010c | ✅ Criado |
| `06-remove-opening.html` | Abertura removida | UC-010d | ✅ Criado |
| `07-horarios-recurso.html` | Horários filtrados por recurso (MANAGER) | M21-S05 | ✅ Criado (illustrative, from discovery — not a validated prototype; see the M21 section) |
| `08-visao-geral-manager.html` | Visão geral do MANAGER: colunas limitadas por recurso | UC-057 | ✅ Criado (M22-S06) |
| `09-colunas-buffer.html` / `09b-so-walace.html` | Tempo mantido após cada agendamento (buffer) | M18-S10 | ✅ Criado |
| `10-filtros-flutuantes.html` | Filtros de status e recurso como dock | M23-S50 | ✅ Criado |
| `11-erros-carregar.html` | **TD57-S12.** Failure states of the schedule page: `#agenda` (`schedule-fetch-error`, page-level with retry), `#colunas` (`day-grid-fetch-error`, replaces the resource columns board), `#filtro` (`resource-filter-error`, inside the floating resource-filter popover), `#recurso` (`resource-select-field-error`, field-level under the Recurso select of the closure/opening sheet) | UC-010 / UC-057 | TD57-S12 | ✅ Criado |

## BFF calls (verified — all implemented)

| Operation | Method | Path | Guard |
|---|---|---|---|
| List closures | `GET` | `/v1/schedule/closures` | STAFF \| MANAGER |
| Create closure | `POST` | `/v1/schedule/closures` | STAFF \| MANAGER |
| Remove closure | `DELETE` | `/v1/schedule/closures/:id` | STAFF \| MANAGER; **MANAGER only** for a resource-scoped closure (STAFF gets `403 BOOKING_FORBIDDEN`, TD68-S0) |
| List openings | `GET` | `/v1/schedule/openings` | STAFF \| MANAGER |
| Create opening | `POST` | `/v1/schedule/openings` | STAFF \| MANAGER |
| Remove opening | `DELETE` | `/v1/schedule/openings/:id` | STAFF \| MANAGER; **MANAGER only** for a resource-scoped opening (STAFF gets `403 BOOKING_FORBIDDEN`, TD68-S0) |
| List bookings (for calendar display) — all statuses; see note below | `GET` | `/v1/bookings?status=<csv>&from=&to=` | STAFF \| MANAGER |
| Day grid for the bounded resource columns (UC-057) and Week view | `GET` | `/v1/schedule/day-grid?date=` | MANAGER |
| **M21 Cluster 1:** list/create with `resourceId` | `GET`/`POST` | `/v1/schedule/closures`, `/v1/schedule/openings` — `resourceId` optional field/query param | STAFF\|MANAGER unscoped; **MANAGER only** when `resourceId` is set |
| **M21 Cluster 1:** list resources for the filter menu / resource field | `GET` | `/v1/resources?type=&isActive=` | MANAGER |

> **Booking statuses on the calendar (code wins):** `apps/web/app/dashboard/schedule/page.tsx` requests every status (`SCHEDULE_BOOKING_STATUS_ALL` in `features/booking/model/booking-status.ts`: PENDING, INFO_REQUESTED, APPROVED, REJECTED, CANCELLED, COMPLETED, NO_SHOW), not only APPROVED. `ScheduleStatusFilterMenu` lets staff narrow the set; its default (`SCHEDULE_BOOKING_STATUS_DEFAULT`) is everything except PENDING.

## ScheduleClosure form fields (UC-010a)

| Field | Type | Required | Validation |
|---|---|---|---|
| `date` | date picker | ✅ | not in the past (enforced by the backend aggregate — `ClosureDateInPastError`; the BFF only checks `z.iso.date()`) |
| `reason` | enum select: `STAFF_DAY_OFF` \| `MAINTENANCE` \| `HOLIDAY` | ✅ | one of three values |
| `startTime` | time input | ❌ (null = full-day) | if provided, `endTime` must also be provided |
| `endTime` | time input | ❌ (null = full-day) | must be > `startTime` |
| `notes` | text area | ❌ | max 200 chars is the product spec — not enforced by the BFF (`notes: z.string().optional()`) or the backend aggregate |

**Error states (from UC-010a alt flows):**
- `422` date in the past → "Não é possível fechar a agenda para uma data no passado."
- `409` overlapping closure, including a full-day vs. partial conflict (one code) → "A agenda já está fechada para esta data."
- Warning (not blocking): approved bookings exist in the window → "{count} agendamentos já estão dentro deste bloqueio."

## ScheduleOpening form fields (UC-010c)

| Field | Type | Required | Validation |
|---|---|---|---|
| `date` | date picker (closed days only) | ✅ | not in the past; day-of-week must be null in `business_hours` (both enforced by the backend; the BFF only checks `z.iso.date()`) |
| `startTime` | time input | ✅ | |
| `endTime` | time input | ✅ | must be > `startTime` |
| `notes` | text area | ❌ | max 200 chars is the product spec — not enforced by the BFF (`notes: z.string().optional()`) or the backend aggregate |

**Error states (from UC-010c alt flows):**
- `422` date in the past → "Não é possível abrir a agenda para uma data no passado."
- `422` day already open in `business_hours` → "Este dia já está aberto nas configurações de horário de funcionamento."
- `409` opening already exists for this date → "Já existe uma abertura de agenda para esta data."
- `422` resource opening with no business-wide opening on a normally closed day (`BOOKING_TENANT_OPENING_REQUIRED`) → "Abra o negócio para essa data antes de abrir um recurso específico."
- `422` resource opening wider than the business window (`BOOKING_OPENING_EXCEEDS_TENANT_WINDOW`) → "A janela de abertura do recurso não pode ultrapassar a abertura do negócio para essa data."
- `409` removing a business-wide opening that resource openings depend on (UC-010d, `BOOKING_TENANT_OPENING_HAS_RESOURCE_DEPENDENTS`) → "Remova as aberturas específicas de recursos dessa data antes de remover a abertura geral do negócio."

## Open questions / gaps

- [x] **Calendar granularity** — should the Horários view be a week grid (Mon–Sun columns, hourly rows) or a day view with time blocks? — **Resolved (`M13-S21`).** Week strip (Mon–Sun day buttons) with a day strip selector, plus a time grid below for the selected day's slots (per `businessHours`).
- [x] **APPROVED booking display** — bookings appear as colour-coded time blocks on the calendar. What colour? Does clicking a block navigate to the booking detail? — **Resolved (`M13-S21`).** Blue left border + `--ba-secondary` background; links to `/dashboard/bookings/[id]`.
- [x] **Closure visual** — how are closures rendered? — **Resolved (`M13-S21`).** Grey hatched overlay (`repeating-linear-gradient 135deg`); a booking inside a closure window gets an orange tint + warning icon (UC-010a A4).
- [x] **Normally-closed day entry** — how does staff reach the "Abrir dia especial" sheet? — **Resolved (`M13-S21`).** Closed days show an empty state with an "Abrir dia especial" CTA that opens `OpeningFormSheet` (replaces the FAB on those days).
- [x] **Warning for bookings in blocked window** — UC-010a A4 says "show warning." Is this blocking or non-blocking? — **Resolved (`M13-S21`).** Non-blocking inline warning banner shown after the closure is created: "{count} agendamentos já estão dentro deste bloqueio." (`closureWarning`).
- [x] **BFF `.http` gap** — `apps/bff/http/schedule/` has `schedule-closures.http` but is missing `schedule-openings.http` and `availability.http`. — **Resolved/assigned.** `M13-S21` explicitly creates both files as part of its own scope (no longer a "should be created" — it's now a concrete deliverable).
- **Story assignment** — confirmed: `M13-S21` ("Horários: schedule management page + closure/opening flows") is the assigned story. Scope: `ScheduleView`/`SchedulePage`, `ClosureFormSheet`, `RemoveClosureDialog`, `OpeningFormSheet`, `RemoveOpeningDialog`.

## M21 — Multi-Vertical Scheduling, Cluster 1 extension (✅ Done — `M21-S05`)

> Promoted from `docs/discovery/multivertical-booking/`. Covers UC-010e (resource-scoped closure) and UC-010f (resource-scoped opening) — see `docs/DOMAIN_MODEL.md` § Booking Context (`Resource` aggregate), `docs/DATABASE_SCHEMA.md`, `docs/API_CONTRACTS.md`. `07-horarios-recurso.html` (discovery-only illustrative material, not a validated `journeys/` prototype) informed the mechanism but not the final UI, which instead followed this file's own mermaid flow and `dev-notes.md`'s GAP section — see `M21-S05`'s story-discovery notes (`plan/M21-MULTIVERTICAL-FOUNDATION.md`) for the full resolution. Full implementation-handoff detail lives in `dev-notes.md`.

- [x] Shipped in `M21-S05` as **two separate controls**, not one picker (revised mid-implementation, after live testing showed a single-select picker couldn't answer "show me everyone's schedule at once" — a real manager need):
  - **`ResourceFilterMenu`** — a floating, multi-select checkbox filter at the top of the existing `/dashboard/schedule` route (`SchedulePage`), mirroring the existing `ScheduleStatusFilterMenu`'s own trigger+popover shape. Controls what the *calendar view* shows: zero resources checked = today's exact tenant-wide behavior (unchanged default); one or more checked = that resource's own closures/openings merged into the same timeline, in addition to the tenant-wide ones (which always apply regardless) — this merged-timeline behavior for closures/openings is what M21-S05 shipped and still applies to **Week view** today. **Day view instead shows the M22 Cluster 2 bounded columns board below** once M22-S06 shipped it (one column per checked resource, not a merged single timeline) — see that section for the current Day-view behavior. Week view's *bookings* (as opposed to closures/openings) later gained their own resource-filtering behavior — see the TD44 addition below.
  - **`ResourceSelectField`** — a single-select field embedded inside `ClosureFormSheet`/`OpeningFormSheet`, deliberately decoupled from the filter menu's selection. It decides which *one* resource a new block/opening applies to (`resourceId` is a single nullable field on the aggregate, not a list), and always starts fresh at "Todo o negócio" each time a sheet opens — it does not inherit whatever is currently checked in the view filter.
  - Both are MANAGER-only (rendered only for `role === 'MANAGER'`, sourced via the dashboard-wide `TenantProvider`) and both exclude the tenant's own `LOCATION` resource from their options — `resourceId = null` ("Todo o negócio") already represents that scope.
- [x] This extension is **MANAGER-only** when `resourceId` is set (a deliberate, self-consistent restriction the discovery applies to the whole Resource Management surface — no existing precedent to derive it from); the existing tenant-wide flow (UC-010a–d) stays open to STAFF|MANAGER, unchanged.
- [x] Pre-existing navigation gap found during this promotion — `07-horarios-recurso.html`'s sidebar/bottom-nav had 3 links pointing at Cluster 2/4 screens. **Resolved:** they now point at `08-visao-geral-manager.html`, `../servicos/01-servicos-list.html` and `../turmas/01-turmas-proximas.html`.

## M22 Cluster 2 addition — UC-057 (Manager bounded multi-resource column view, ✅ Done — `M22-S06`)

> "Horários" is role-adaptive: a STAFF viewer keeps the tenant-wide timeline above, unchanged (UC-010a–d — resource scoping stays MANAGER-only per `M21-S05`, the picker itself is never rendered for STAFF); a MANAGER viewer who checks one or more resources in "Filtrar recurso", in Day view, gets a bounded columns board instead — one column per checked resource, no new nav item, same "Horários" entry. (Week view's own behavior evolved separately afterward — see the TD44 addition below.) Prototype: `08-visao-geral-manager.html` (relocated from `manager-05-visao-geral.html`, redesigned 2026-09-24 from an unbounded "every active resource" grid to this bounded, checkbox-driven column view). BFF: `GET /v1/schedule/day-grid?date=` (`docs/API_CONTRACTS.md`, shipped `M22-S05`), MANAGER only — used purely as a `resourceId → booking-id` lookup, not a separate rendering source; see `dev-notes.md`.

- [x] Assigned to `M22-S06` — see `plan/M22-MULTIVERTICAL-SERVICE-AVAILABILITY.md`.
- [x] Route-level relationship to Cluster 1's resource-scoped timeline — **resolved during `M22-S06`'s own `/story-discovery` (2026-09-24):** no separate page/route. The columns board renders inline within the existing `/dashboard/schedule` route's Day view, replacing `ScheduleTimelineBoard` only when one or more resources are checked in the same `ResourceFilterMenu` Cluster 1 already shipped. Week view was untouched by M22-S06 itself — see the TD44 addition below for its later, separate change.
- [x] Shipped `M22-S06` — `ScheduleMainView.tsx`/`ScheduleResourceColumnsBoard.tsx`/`schedule-resource-columns.ts` (`apps/web/features/booking/`). See `dev-notes.md` for the full file map.

## TD44 addition — Week view resource-filtered bookings + compact resource-summary line (✅ Done — `TD44` Story 1, Story 2, Story 4)

> Closes the gap M22-S06 left open: Week view's merged timeline already reflected checked resources for closures/openings (`M21-S05`), but never for bookings — unlike Day view's columns board, which narrows *and* labels bookings by resource. `TD44` Story 1 makes Week view behave consistently with Day view through filtering + labeling in its existing merged day-card shape, not a new columns layout (7 days × N columns doesn't fit). `TD44` Story 2 then replaced Story 1's own per-resource badge row with a fixed-shape single line, closing an overflow risk Story 1 itself flagged.

- [x] Design locked in via `/story-discovery` (2026-09-24): zero resources checked = unchanged default (same as Day view); one or more checked = a booking shows only if ≥1 of its assigned resources is checked. **This filtering rule is still live and unchanged** — see the Story 2 round 3 note below for what did change (the resource *badge/name display*, not this visibility filter).
- [x] Resolved via the already-shipped `GET /schedule/day-grid` (`M22-S05`), reused purely as a client-side `resourceId → booking-id` lookup across the 7 visible days — **no backend/DTO change (at Story 1 time).** This is a deliberately different mechanism from the badge idea rejected during `M22-S06`'s own discovery (see `dev-notes.md`'s "rejected intermediate idea" note): that idea needed new backend plumbing because `StaffBookingCardResponse` had no resource field; this one never touches the DTO, since resource identity comes from the day-grid response instead. **Story 2 round 3 (below) later did add the backend field** — but only for the summary line's *naming*, not for this visibility filter, which still uses the day-grid lookup.
- [x] `TD43` (shipped) fixed a booking whose buffer crosses midnight disappearing from the Day-view columns board (now a fixed "Ocupado até {time} — {name}" banner). Week view was not changed and has no equivalent bug: bookings render on their own scheduled day and buffer/turnover time is never drawn, the same simplification the single merged timeline has.
- [x] Shipped `TD44` Story 1 — `useSchedule.ts`, `schedule-week-resource-bookings.ts`, `schedule-timeline-events.ts`, `schedule-timeline.ts`, `schedule-timeline-formatting.ts`, `ScheduleTimelineEventRenderer.tsx`, `schedule-page-core-data.ts`/`schedule-page-timeline-derived.ts`/`schedule-page-query-data.ts` (`apps/web/features/booking/`). **No changes needed** to `ScheduleMainView.tsx`/`ScheduleWeekView.tsx` — filtering/badging happen in the data layer, before either component ever sees the events. See `dev-notes.md` for the full file map.
- [x] **`TD44` Story 2 (`/story-discovery` 2026-09-25) — compact resource-summary line, replacing Story 1's per-resource badge row:** Story 1 originally labeled a matched booking with one `ResourceNameBadge` per matched resource, wrapped inline next to the status badge — unbounded height growth as match count grew, a risk Story 1's own implementation notes flagged as unverified. Story 2 closes it by design: the block's title/subtitle/status row is unchanged, and a single new line is added directly below it (divider, then the line; the existing time-range text moves below this new line), showing the type-prioritized name (**STAFF > ROOM > EQUIPMENT**, alphabetical tiebreak within the same type) + a `+N` count of the rest for 2+ assigned resources (e.g. 3 assigned resources → "Camila +2"), just the name for exactly 1, nothing for 0.
- [x] **Round 3 — "always show," not just when a resource is checked (live user testing, 2026-09-25):** the summary line above now shows a booking's assigned resources **regardless of `ResourceFilterMenu` check state**, in both Day and Week view. Story 1's day-grid-lookup mechanism only ever knew resource names for *checked* resources, so this required a real backend change: `StaffBookingCardResponse` (and `ListBookingsUseCase`) gained `assignedResources: { resourceId, resourceType, resourceName }[]`, sourced from `booking_line_resource_assignments` and batched per page (`TypeOrmBookingRepository.findResourceAssignmentsByBookingId`). The frontend now derives the summary line's `resourceNames` directly from `booking.assignedResources` inside `buildBookingTimelineEvent`, independent of any filter state — this also made the line appear in Day view's merged timeline and resource-columns board for free. **Week view's own booking-visibility filter (whether a booking shows at all) is unchanged and still checked-resource-gated** — only the summary line's content stopped depending on check state. Accessibility: the line itself is plain, presentational `aria-hidden="true"` text; the full assigned-resource list is composed into the enclosing booking block's own `Link` `ariaLabel` instead (`"<contactName>, <resourceNames joined>"`), since a `<div>`'s implicit `generic` role can't carry its own accessible name. Files: `schedule-resource-priority.ts` (`compareResourceAssignmentsByTypePriority`, replacing the old resourceId-keyed comparator), `BookingResourceSummaryLine.tsx` (new — the rendered line, extracted from `ScheduleTimelineEventRenderer.tsx` to stay under the file-length cap), plus backend (`typeorm-booking-resource-assignments.helpers.ts`) and BFF (`bookings.mapper.ts`) changes threading the new field through. The round-1/round-2 `resourceTypeById`/`bookingResourceNamesById`-as-name-lookup machinery was removed as dead code once naming stopped needing a resourceId→name conversion step. Full detail: TD44 Story 2.
- [x] **`TD44` Story 4 (`/story-discovery` 2026-09-25) — density fixes from live-testing feedback:** (1) the grid's per-slot pixel height was decoupled from each block's content-fit minimum — Story 2's shared floor had inflated a normal 9-hour business day to ~1944px scroll height; it's back to ~864px, with the content-fit minimum now applied per block instead. (2) A booking at the tenant's minimum booking granularity dropped its time-range line (redundant with its grid position) while keeping the resource-summary line — **reverted by Story 5 below.** (3) Day view (single timeline and resource-columns board) and Week view auto-scroll once, on load, to bring "now" into view (with ~1h of lookback) when the viewed date/week includes today — new functionality, no regression for a past/future date. (4) Week view's day-card grid no longer duplicates its own header's status badge/booking-count text; Day view's equivalent status/count badges were removed too, for consistency. Full detail: TD44 Story 4; file map in `dev-notes.md`.
- [x] **Round 2 (CodeRabbit + further live testing on the deployed PR, 2026-09-25):** the fixed floor from the initial cut still visibly overflowed a short Week-view booking's true time span — `getBlockMinHeightPx` became content-aware (shrinks with how many footer lines a block actually renders) and Week view's compact scale rose 0.45 → 0.85; an attempt to also drop Week view's resource-summary line at minimum granularity was tried and reverted in the same round — it broke Story 1/2's own resource-filtering feature, which depends on that line staying visible. CodeRabbit independently found the scroll-to-now guard's real bug (didn't reset when the marker's DOM node changed across a Week→Day switch) plus a closed-"today"-card gap and an e2e Sunday-edge case — all fixed. Both day-card badges (Week's `schedule-week-day-badge`, a new Day-view `schedule-day-header-booking-count`) now show a booking count instead of the redundant open/closed status text; the resource-columns board's per-column empty-day text was removed in favor of that one page-level count. `SchedulePage`'s week/day picker + header are now `sticky` below the dashboard Topbar, reusing the same pattern `Topbar`/`Sidebar` already use — no shell change. Full detail: TD44 Story 4 Round 2.
- [x] **`TD44` Story 5 (`/story-discovery` 2026-09-27) — restored the time-range line at every duration, raised the base slot height:** live feedback reconsidering Story 4's minimum-granularity trade-off, now that scroll-to-now and the decoupled per-block `minHeight` make a modestly taller calendar comfortable to navigate. The time-range line always renders now, in every board; `getSlotHeight`'s base multiplier rose from 48 to 72 (picked via a live comparison against the running app) so a minimum-granularity block's rendered height stays visually honest about its real duration — an 18-slot (9-hour) business day now renders at ≈1296px, still comfortably navigable with scroll-to-now. Full detail: TD44 Story 5.

## M18-S10 addition — Who is held after each booking, and why (✅ Done — M18-S10)

> Discovered 2026-10-03 (live report, Lavacar BeloAuto local data): a manager saw 15:00–16:00 as free on Thu 2026-10-08, but a 2h Polimento (+60 min service buffer) was only offered at 08:00. The backend's day-grid already returns each resource's full occupied window (`block.endsAt`, buffer/turnover included, from `resource_occupancy`), but the columns board drew each booking as `scheduledAt + totalDurationMins` only, hiding the held tail — and nothing records *why* the tail exists. TD43's note that "buffer/turnover time is never drawn" was a deliberate simplification that this story reverses for the Day columns board. Prototypes: `prototypes/horarios/09-colunas-buffer.html` (3 columns) and `09b-so-walace.html` (one resource checked). Story: `plan/M18-BOOKING-IMPROVEMENTS.md` § M18-S10.

- [x] Day view, ≥1 resource checked: after each booking, a hatched amber segment per resource column, from the booking's end to that resource's block `endsAt`. **Line 1 names who is held and until when** ("Walace · até 10:00" — always, even with a single resource checked); **line 2 names the origin** ("Buffer do serviço Lavagem simples · 30 min" or "Virada do recurso · 30 min"). Tooltip gives the full sentence.
- [x] A service buffer appears in every resource column of the booking (it applies to all of them); a resource turnover appears only in the column of the resource that causes it.
- [x] Origin = `SERVICE_BUFFER` or `RESOURCE_TURNOVER` (closed, extendable list). The effective gap is `max(service buffer, resource turnover)`, service wins a tie; only the booking's last line carries the service buffer; a legged line's gap is turnover only.
- [x] Origin is **persisted at booking time** (`resource_occupancy.gap_minutes` + `gap_source`) and exposed on the day-grid block as `gap`. Recomputing it later from current config was rejected: wrong after any edit. Legacy rows (no recorded origin) render "Origem não registrada" — never a guessed cause. No backfill.
- [x] Scope (widened during implementation): the columns board shows one strip per held resource; the merged Day timeline (no resource checked) and the Week view day-cards show **one strip per booking** — it runs to the longest hold, names every resource held until then ("Walace, Sala 1 · até 12:30") and the cause (a service buffer wins a tie). MANAGER only (the day-grid route is manager-only); with resources checked in Week view only those are considered.
- [x] Delivered by `M18-S10` (backend-ts + bff-ts + web-ts, size L).

## M23-S50 addition — Both filters move together as a dock (✅ Criado, `M23-S50`)

> The status filter (`ScheduleStatusFilterMenu`) and, for a MANAGER, the resource filter (`ResourceFilterMenu`) share the Agenda's floating-filter behavior; the full rules are in `agenda.md` § "M23-S50 addition". Prototype: `prototypes/horarios/10-filtros-flutuantes.html`.

- **One dock, two pills.** The page's filters travel together: dragging either pill (or choosing a corner in either popover's "Posição" row) moves both. They stack along the chosen corner in a fixed order, status nearest the corner and resource further out (the order they have today), and never overlap in any corner.
- **One remembered corner for the Horários page**, per tenant, separate from the Agenda's. A STAFF user, who has no resource filter, sees the dock with the status pill only.
- **Nothing changes for anyone who never drags:** the pills stay bottom-right where they are today.

