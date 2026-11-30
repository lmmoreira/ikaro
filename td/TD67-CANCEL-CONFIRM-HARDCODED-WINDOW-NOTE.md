# TD67 — CANCEL-CONFIRM-HARDCODED-WINDOW-NOTE

## Status

- **Type**: Technical Debt / Customer web copy (a hardcoded business value in UI text)
- **Priority**: Low (wording only, no behavior change; but the note states a policy that is wrong for any tenant that changed its window, any service with an override, and every pending request)
- **Context**: Web (customer `my-account` cancel flow), i18n, customer journey prototypes; backend and BFF unchanged
- **Created**: 2026-11-30
- **Discovered**: TD66-S0 `/mark-done` docs audit, while checking what still described the cancellation window as tenant-only
- **State**: Open — one story, discovery done 2026-11-30, ready for implementation
- **Related**: `archive/td/TD66-SERVICE-CANCELLATION-WINDOW-OVERRIDE-UNREAD.md` (the per-service override this note ignores), `plan/M13-DASHBOARD-FRONTEND.md` (M13-S27: "never hardcode 48 client-side"), `docs/USE_CASES.md` UC-007, `journeys/customer/prototypes/minha-conta/`

## Problem

The customer's cancel-confirmation page tells the customer "Cancelamentos com menos de 48 horas de antecedência podem não ser aceitos conforme a política do estabelecimento." (`packages/i18n/locales/pt-BR/web.json:772`, `customer.cancelConfirm.warningNote`; the English locale carries the same literal at the same line). `apps/web/features/customer/components/my-account/CancelConfirmPage.tsx:105` renders it unconditionally, for every booking. The `48` has been there since M13-S27 (commit `3f40b7d5d`, 2026-07-05), copied from the validated prototype, even though the same milestone's plan says the web must never hardcode the window and had the backend compute `cancellableUntil` for exactly that reason.

It is wrong in three ways today:

- **A tenant that changed its window.** `settings.booking.cancellationWindowHours` is editable from 0 to 720 hours in the dashboard (default 48). A tenant at 24 hours still warns its customers about 48.
- **A service with an override.** Since TD66-S0 a booking's effective window is the largest of its lines' `cancellationWindowHoursOverride ?? tenant window`, so the number the customer is shown can differ from the one the server enforces.
- **A booking that has no window.** `app/[slug]/my-account/bookings/[id]/cancel/page.tsx` renders the page for any status, and `canCancelBooking` offers "Cancelar" on `PENDING` and `INFO_REQUESTED` requests too. Those are never time-restricted (UC-007), yet their customers read a warning about a 48-hour rule that does not apply to them.

The correct value is already on the page: `CancelConfirmPage` receives a `CustomerBookingDetailResponse`, whose `cancellableUntil` is the backend-computed deadline (set only for `APPROVED`), and the detail page and the cancel-error page already render it (`customer.bookingDetail.cancelWindowNote`, "Cancelamento gratuito até {date} às {time}", `CancelErrorPage`).

The validated prototypes carry the same literal (`journeys/customer/prototypes/minha-conta/03-cancel-confirm.html`, `03c-…`, `03d-…`, and "(48 horas antes do serviço)" in `02-agendamento-detail.html` and `16b-detalhe-empresa-inativa.html`), so the fix updates them with the code.

### Why this matters

A customer reads this note at the moment they decide to cancel. A wrong number either scares someone who is well inside their window or reassures one who is not, and a pending request shows a rule that cannot apply to it.

## Chosen approach

Decided at discovery (2026-11-30):

- No hardcoded hour count anywhere in the customer's cancel copy. Any date shown comes from `booking.cancellableUntil`, the backend-computed per-booking deadline; the web does not compute or guess a window. No backend, BFF or `@ikaro/types` change.
- **Copy A.** For an `APPROVED` booking the confirm page shows an info-tone note with the detail page's own wording: pt-BR "Cancelamento gratuito até {date} às {time}", en "Free cancellation until {date} at {time}", formatted with `formatDateLong` and `formatTime` like `CancelAction`, both in the tenant's time zone (see "Added in review"). A `PENDING` or `INFO_REQUESTED` booking shows no note (it has no window). Rejected: B (drop the note, which loses the deadline context, for example when the page is reached from a recurring schedule that never showed it) and C (a generic sentence, which still warns a customer who is inside the window).
- **The rule is "`cancellableUntil !== null` shows the note", with no status check in the web.** The backend already returns `cancellableUntil` only for `APPROVED`; checking the status again in the web would re-implement that decision (the same shape as `CancelErrorPage.tsx:36`).
- **Key.** `customer.cancelConfirm.windowNote` replaces `customer.cancelConfirm.warningNote`, which is deleted from both locales so no key is left orphaned.
- **`ConfirmPage`.** `notice` and `noticeTone` become optional and the notice box renders only when a notice is given. Verified: today the box renders unconditionally, so a `null` notice leaves an empty coloured box. The three existing callers (`CancelConfirmPage`, `AvailabilityAlertCancelConfirm`, `RecurringScheduleEndConfirm`) all pass a notice and are unaffected.
- **Prototypes.** The `PENDING` and `INFO_REQUESTED` variant (the same screen without the note box) is documented in `dev-notes.md` only; no new screen file is created, which would trigger `.copilot/context.md` §15's hard stop for what is the same screen minus one box.

## Stories

### Story 0 — Show the booking's real cancellation deadline (or none) on the cancel confirmation

**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model; `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys; `docs/CODE_STANDARDS.md`; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `docs/USE_CASES.md` UC-007; `journeys/README.md`; `journeys/customer/prototypes/minha-conta/dev-notes.md`; `docs/STORY_SCHEMA.md`
**Dependencies:** none (`TD66-S0` is done)
**Pattern:** plain composition — no named pattern applies (render a server-computed value the page already receives, as `CancelErrorPage` and the booking detail do)
**Discovered:** 2026-11-30, TD66-S0 `/mark-done` docs audit
**Root cause:** `customer.cancelConfirm.warningNote` is a literal-48 string in both locale files (`packages/i18n/locales/{pt-BR,en}/web.json:772`), rendered unconditionally by `CancelConfirmPage.tsx:105` (`notice={t('warningNote')}`), while `booking.cancellableUntil` is already in the page's props.

**Description:**

Remove the hardcoded "48 horas" from the customer's cancel confirmation. For an `APPROVED` booking the page shows that booking's own deadline from `booking.cancellableUntil` as an info-tone note ("Cancelamento gratuito até {date} às {time}"); for `PENDING` and `INFO_REQUESTED` (`cancellableUntil` is null) it shows no note, because those have no window. The change is web-only: `cancellableUntil` is already in `CustomerBookingDetailResponse`, computed with the booking's effective window (TD66-S0), and the BFF mapper passes it through. **Decided at TD67-S0 discovery (2026-11-30):** copy A, the `windowNote` key, and `ConfirmPage` taking an optional `notice` and `noticeTone` (see "Chosen approach"). The prototype copy and `dev-notes.md` are brought in line in this story, as a factual sync of existing `journeys/**` files (the normal doc-gate yes, not the new-journey hard stop of `.copilot/context.md` §15). The two detail prototypes (`02`, `16b`) also lose "(48 horas antes do serviço)", which the shipped `CancelAction` never rendered.

**Backend HTTP surface:** none — reuses `GET /bookings/:id` (`cancellableUntil`).
**BFF endpoint spec:** none.
**Prototype references:** `journeys/customer/prototypes/minha-conta/03-cancel-confirm.html`, `03c-cancel-confirm-feedback.html`, `03d-cancel-confirm-feedback-erro.html` (the warning box becomes the info box, in the style of `07h-cancelar-aviso.html`), `02-agendamento-detail.html` and `16b-detalhe-empresa-inativa.html` (drop "(48 horas antes do serviço)"), `dev-notes.md`; parent journey `journeys/customer/minha-conta.md` only lists the screens and quotes no copy, so it is unchanged.
**New migration / i18n keys / env vars / feature flags:** i18n only — `customer.cancelConfirm.windowNote` added and `customer.cancelConfirm.warningNote` deleted, in both `pt-BR` ("Cancelamento gratuito até {date} às {time}") and `en` ("Free cancellation until {date} at {time}"), the same text as the existing `customer.bookingDetail.cancelWindowNote`. No migration, env var or flag.

**Files to create/modify:**
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (`customer.cancelConfirm.windowNote` added, `warningNote` deleted)
- `apps/web/features/customer/components/my-account/CancelConfirmPage.tsx` (+ `CancelConfirmPage.spec.tsx`, whose translation stub and "shows the booking summary and warning" case change)
- `apps/web/features/customer/components/my-account/ConfirmPage.tsx` (+ `ConfirmPage.spec.tsx`): `notice` and `noticeTone` optional, the box renders only with a notice
- `apps/web/e2e/my-account-detail-cancel.spec.ts` (assertions inside the two existing confirm-page flows; no new test)
- `journeys/customer/prototypes/minha-conta/03-cancel-confirm.html`, `03c-cancel-confirm-feedback.html`, `03d-cancel-confirm-feedback-erro.html`, `02-agendamento-detail.html`, `16b-detalhe-empresa-inativa.html`, `dev-notes.md` (the `PENDING` / `INFO_REQUESTED` variant line)
- `apps/web/shared/lib/formatting/{format-time,use-formatting,calendar-day,date-utils}.ts` (+ `format-time.spec.ts`) and the call sites of `formatDateLong` (see "Added in review")
- Stale sweep after the change: grep `docs`, `journeys` and `plan` for the old "48 horas" / "48 hours" cancel copy; closed milestone snapshots (`plan/M13-*`) stay frozen

**Acceptance criteria — product:**
- [ ] The cancel confirmation of an `APPROVED` booking shows "Cancelamento gratuito até {date} às {time}" built from that booking's own `cancellableUntil`, in the info tone, with no hardcoded hour count, so a 24-hour tenant, a 72-hour tenant and a service with an override each show their own deadline.
- [ ] The cancel confirmation of a `PENDING` or `INFO_REQUESTED` booking shows no note and no empty box.
- [ ] `pt-BR` and `en` carry the same meaning in the same commit, `warningNote` no longer exists, and no `48` literal remains in the customer cancel copy.
- [ ] The prototype screens match the shipped page, `02` and `16b` no longer show "(48 horas antes do serviço)", and `dev-notes.md` records the `PENDING` / `INFO_REQUESTED` variant.

**Acceptance criteria — technical:**
- Unit (Vitest, jsdom):
  - [ ] `CancelConfirmPage.spec.tsx`: an `APPROVED` booking renders the date and time from `cancellableUntil`, and two different `cancellableUntil` values render two different deadlines (the number is not a constant)
  - [ ] `CancelConfirmPage.spec.tsx`: a `PENDING` and an `INFO_REQUESTED` booking (`cancellableUntil: null`) render no note (named negative-guarantee tests)
  - [ ] `CancelConfirmPage.spec.tsx`: the rendered notice never contains a literal `48`
  - [ ] `ConfirmPage.spec.tsx`: no notice renders no notice box; a notice renders in its tone (the existing cases keep passing for the three current callers)
- E2E (inside `apps/web/e2e/my-account-detail-cancel.spec.ts`, no new test; both flows already walk the confirm page):
  - [ ] the APPROVED flow (line 15): after opening `/cancel`, "Cancelamento gratuito até" is visible, which proves the real `cancellableUntil` reaches the page through the BFF and backend
  - [ ] the PENDING `test.step` (line 42): the same text is absent on its confirm page
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

## Self-dry-run findings

- **Premise verified (2026-11-30, against `origin/main`):** the literal is at `web.json:772` in both locales; `CancelConfirmPage.tsx:105` renders it with no status check; the cancel route renders the page for any status; `CustomerBookingDetailResponse.cancellableUntil` is the backend-computed deadline, `APPROVED` only; `CancelErrorPage` and the detail page already render it; no other TD or `docs/ANTI_PATTERNS.md` entry tracks this.
- **Need check:** evidence is real and user-visible (one component, two locale lines, five prototype files; wrong in three cases); the cost is one reworded key and a few spec cases; no cheaper layer covers it (a lint rule for hours in copy would be new machinery with one occurrence); the existing solution is `cancellableUntil`, so there is no new backend work.
- **Reversal check:** the fix aligns with a documented decision (M13: never hardcode the window client-side), it does not reverse one.
- **Settled at discovery (2026-11-30):** copy A (info-tone deadline for `APPROVED`, nothing otherwise); key `windowNote` replaces `warningNote`; `ConfirmPage` takes an optional notice (verified: it rendered an empty box for `null`); the `PENDING` variant goes in `dev-notes.md` only; `my-account-detail-cancel.spec.ts` already walks both confirm pages, so assertions go there; `journeys/customer/minha-conta.md` quotes no copy and is unchanged.
- **Added in review (2026-11-30):** the note's date and time disagreed on the time zone, because `formatDateLong` pinned UTC (written for calendar days) while about 25 callers pass instants and pair it with the tenant-zone `formatTime`, `CancelAction` and `CancelErrorPage` included (`2026-06-19T01:00:00Z` at a São Paulo tenant read "Sexta-feira, 19 de junho às 22:00" instead of the 18th). Fixed at the root in this story: `formatDateLong(instant, locale, timezone)` formats in the tenant zone and the new `formatCalendarDateLong(day, locale)` keeps the UTC pin for date-only values (`utcDateFromISO` / `parseDateKey`); the twelve calendar-day call sites moved to it, and the schedule date-range sheet now formats its day string instead of a local-midnight `Date`. Real-`Intl` unit tests pin the São Paulo case.
