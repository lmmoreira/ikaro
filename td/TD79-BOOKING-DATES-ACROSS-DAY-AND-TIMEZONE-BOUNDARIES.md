# TD79 — BOOKING-DATES-ACROSS-DAY-AND-TIMEZONE-BOUNDARIES

## Status

- **Type**: Technical Debt / Frontend correctness (dates and timezones)
- **Priority**: Medium (a user report of wrong dates on the staff list; other paths can save or suggest the wrong day)
- **Context**: `apps/web` only (booking and schedule surfaces of the dashboard)
- **Created**: 2026-12-25
- **Discovered**: card IKA-14 (user test report: "the booking list page shows the wrong date for bookings made near midnight"), then a code reading of the date paths
- **State**: Pending, ready for `/story-discovery TD79`
- **Related**: `apps/web/shared/lib/formatting/calendar-day.ts` (the rule for picker Dates), `apps/web/features/billing/hooks/useNow.ts` (the live clock to reuse)

## Problem

**The IKA-14 report.** The requester says the page had been opened before midnight and was not reloaded, and that it also happened on a second phone. They have only a screenshot from the user, which has not been seen. Nothing has been reproduced. The screen, the booking times, the date shown and the device timezone are unconfirmed.

The likely cause is the staff Agenda left open across midnight. `apps/web/app/dashboard/bookings/page.tsx` computes `today` once on the server, and `BookingQueuePage` never moves it. A refetch (for example on return to the tab) still asks for the old day. "Today" therefore keeps the previous day's bookings, and `queue/BookingCard.tsx` shows only the time on those cards.

**Related defects found by reading the code** (they do not need midnight to pass):

- `RescheduleBookingPage.tsx`, `useInitialSlotSuggestions.ts` and `booking-approve-action.ts` take `scheduledAt.slice(0, 10)`, the UTC date. In `America/Sao_Paulo` a booking from 21:00 gives the next day.
- `WeekNav.tsx` builds day keys with `toISODate` (UTC) from local-midnight Dates. On a device ahead of UTC every key is one day early: activity dots, dimmed days and day selection are off by one, on both the Agenda and the schedule page.
- `ScheduleDateTimeRangeSheet.tsx` passes the calendar's local-midnight Date through `toISODateInTimezone`. On a device east of the tenant's timezone, a closure or special opening is saved on the previous day.

## Chosen approach (decided in this session, 2026-12-25; `/story-discovery` has not run)

- One live "tenant today" hook, built on the existing `useNow` clock (every minute and when the tab becomes visible), used by the Agenda and the schedule page. `useNow` moves to `apps/web/shared/`, because it now serves two domains.
- Day keys come from the existing helpers: `toISODateInTimezone` for an instant, `toLocalISODate` for a local-midnight calendar Date.

**Out of scope:**

- The public booking calendar's held "today" (`AvailabilityCarousel.tsx`, `useAvailabilityCalendarState.ts`).
- The customer list splitting its sections by device midnight (`features/customer/booking-sections.ts`).
- The default `startsOn` in the recurring-schedule forms, and the Topbar date, which uses the device timezone.

## Story

### TD79 — Dashboard booking dates stay right across midnight and device timezones

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/CODE_STANDARDS.md`, `docs/ENGINEERING_RULES_SHARED.md`, `docs/ENGINEERING_RULES_FRONTEND.md`, `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`, `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure, `docs/ENGINEERING_RULES_TESTING.md` § A test never depends on the calendar day
**Dependencies:** none
**Pattern:** plain composition — no named pattern applies (a small hook over the existing clock hook)

**Discovered:** 2026-12-24, user test report (card IKA-14) and code reading.
**Root cause:** for the report, likely but not reproduced: `today` is fixed at load (`app/dashboard/bookings/page.tsx:17`). For the related defects, traced in code: `RescheduleBookingPage.tsx:70`, `useInitialSlotSuggestions.ts:32`, `booking-approve-action.ts:33`, `WeekNav.tsx:98`, `ScheduleDateTimeRangeSheet.tsx:149`.

**Description:**

1. **Live tenant day.** A hook returns the tenant's current day key. It starts from the server's key (so the first client render matches the server's), recomputes on mount, every minute and when the tab becomes visible.
2. **Agenda.** `BookingQueuePage` derives today, tomorrow and the window from the live key. A window the user has not moved follows today; a week the user chose with the arrows stays. The server-fetched initial data is used only for the keys it was fetched for (compare with the server's `today`, not the live one), so old rows are never shown under a new day. A selected day that falls out of the window is dropped.
3. **Schedule page.** `todayKey` is live: today highlight, "go to today", the past-date checks of the closure and opening sheets, and the now-line. The selected day and week do not move by themselves.
4. **Instant to day.** Reschedule preselection and both slot-suggestion paths use the tenant's day of `scheduledAt`.
5. **Calendar Date to day.** `ScheduleDateTimeRangeSheet` uses `toLocalISODate`.
6. **Week strip.** `WeekNav` builds its days by calendar-date arithmetic: day keys from the window's start key with `addDaysToDateKey`, and the displayed Dates (local midnight) from those keys. Swapping only the key conversion is not enough: the current `addDays` adds UTC days to a local-midnight Date, so across a daylight-saving fall-back the local date repeats (`America/New_York`, from 2026-10-31: 1 November appears twice). `America/Sao_Paulo` has no such transition today.

**Backend use case steps:** none.
**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**Prototype references:** none (no visual change).
**New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify** (paths under `apps/web/`; each modified component or hook also gets its spec updated):

- `features/billing/hooks/useNow.ts` and `useNow.spec.ts` — move to `shared/`
- `features/billing/components/BillingSummaryNotices.tsx`, `BillingSummaryTab.tsx`, `SubscriptionBanner.tsx` — new import path
- a new hook for the live tenant day, with its spec, in `shared/`
- `features/booking/components/dashboard/bookings/queue/BookingQueuePage.tsx`
- `features/booking/components/dashboard/schedule/SchedulePage.tsx`
- `features/booking/components/dashboard/bookings/reschedule/RescheduleBookingPage.tsx`
- `features/booking/components/dashboard/bookings/detail/BookingDetailPage.tsx` (passes the tenant timezone)
- `features/booking/hooks/useInitialSlotSuggestions.ts`
- `features/booking/model/booking-approve-action.ts`
- `shells/dashboard/components/WeekNav.tsx` (day building and keys)
- `features/booking/components/dashboard/schedule/ScheduleDateTimeRangeSheet.tsx`

**Acceptance criteria — product:**

- [ ] An Agenda left open past the tenant's midnight shows the new day under "Today" without a reload, within one minute or on return to the tab.
- [ ] A week the user chose on the Agenda is not moved by the day change.
- [ ] The schedule page's idea of today follows the day change and leaves the selected day in place.
- [ ] A booking at 21:00 or later (São Paulo) preselects its own day on reschedule and gets slot suggestions for that day.
- [ ] On a device ahead of UTC, the week strip's dots, dimmed days and selection match the day shown.
- [ ] On a device east of the tenant's timezone, a closure or special opening is saved on the day picked.

**Acceptance criteria — technical:**

- Unit (fake clock computed from the real one; explicit device and tenant timezones):
  - [ ] live tenant day: changes at tenant midnight by timer and on visibility; starts from the server key
  - [ ] `BookingQueuePage`: rollover moves an untouched window; a chosen week stays; initial data is not reused for a new key
  - [ ] `SchedulePage`: rollover moves today and keeps the selected day
  - [ ] the three instant-to-day paths with a 21:00+ São Paulo booking
  - [ ] `WeekNav` keys on a device ahead of UTC (the real component: `BookingQueuePage.spec.tsx` mocks it, so it cannot catch this)
  - [ ] `WeekNav` across a daylight-saving fall-back: a 14-day window from 2026-10-31 under `America/New_York` has 14 consecutive keys and matching day numbers (a clock-boundary constant, not "now")
  - [ ] `ScheduleDateTimeRangeSheet` on a device east of the tenant
- Tenant isolation: not applicable (no query, key scoping or endpoint change)
- E2E: none — covered by unit tests with a controlled clock
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

**Before closing IKA-14:** compare the screenshot with the cause above (yesterday's bookings under "Today" fits; a wrong written date does not), and ask whether the second phone had also been open since before midnight. If either does not fit, the card stays open.
