# TD67 — CANCEL-CONFIRM-HARDCODED-WINDOW-NOTE

## Status

- **Type**: Technical Debt / Customer web copy (a hardcoded business value in UI text)
- **Priority**: Low (wording only, no behavior change; but the note states a policy that is wrong for any tenant that changed its window, any service with an override, and every pending request)
- **Context**: Web (customer `my-account` cancel flow), i18n, customer journey prototypes; backend and BFF unchanged
- **Created**: 2026-11-30
- **Discovered**: TD66-S0 `/mark-done` docs audit, while checking what still described the cancellation window as tenant-only
- **State**: Open — one story, awaiting story discovery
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

Decided now (not left to discovery):

- No hardcoded hour count anywhere in the customer's cancel copy. A number or date shown comes from `booking.cancellableUntil`, the backend-computed per-booking deadline; the web does not compute or guess a window. No backend, BFF or `@ikaro/types` change.
- A `PENDING` or `INFO_REQUESTED` booking shows no cancellation-window warning (it has none).

Left to `/story-discovery`, because it is validated UX copy with prototypes behind it:

- **A (recommended):** for an `APPROVED` booking, replace the note with the booking's own deadline in the style the detail page already uses ("Você pode cancelar até {date} às {time}"), formatted through `useFormatting` like the rest of the page; no note otherwise.
- **B:** drop the note. The page already carries `irreversibleNote` and `confirmNote`, and the server refuses an out-of-window cancel with the dedicated error screen.
- **C:** keep a generic sentence with no number ("Cancelamentos fora do prazo podem não ser aceitos conforme a política do estabelecimento"). Weakest: it still shows a warning to a customer who is inside the window.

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

Remove the hardcoded "48 horas" from the customer's cancel confirmation. For an `APPROVED` booking the page shows that booking's own deadline from `booking.cancellableUntil` (option A in "Chosen approach"; discovery confirms the copy with the user and the prototype); for `PENDING` and `INFO_REQUESTED` it shows no window note, because those have none. The change is web-only: `cancellableUntil` is already in `CustomerBookingDetailResponse`, computed with the booking's effective window (TD66-S0), and the BFF mapper passes it through. `ConfirmPage` takes `notice: React.ReactNode`, so a booking with no note passes `null`; discovery checks that `ConfirmPage` renders nothing (no empty warning box) for a `null` notice and fixes that in the same story if it does not. The same prototype copy and the journey notes are brought in line in this story, as a factual sync of existing `journeys/**` files (the normal doc-gate yes, not the new-journey hard stop of `.copilot/context.md` §15).

**Backend HTTP surface:** none — reuses `GET /bookings/:id` (`cancellableUntil`).
**BFF endpoint spec:** none.
**Prototype references:** `journeys/customer/prototypes/minha-conta/03-cancel-confirm.html`, `03c-cancel-confirm-feedback.html`, `03d-cancel-confirm-feedback-erro.html` (the note), `02-agendamento-detail.html` and `16b-detalhe-empresa-inativa.html` ("(48 horas antes do serviço)"), `dev-notes.md`; parent journey `journeys/customer/minha-conta.md`.
**New migration / i18n keys / env vars / feature flags:** i18n only — `customer.cancelConfirm.warningNote` reworded or replaced in both `pt-BR` and `en` in the same change (exact key and copy locked in discovery; the existing `customer.bookingDetail.cancelWindowNote` "Cancelamento gratuito até {date} às {time}" is the wording precedent). No migration, env var or flag.

**Files to create/modify:** (verify each path at discovery)
- `packages/i18n/locales/pt-BR/web.json`, `packages/i18n/locales/en/web.json` (`customer.cancelConfirm.warningNote`)
- `apps/web/features/customer/components/my-account/CancelConfirmPage.tsx` (+ `CancelConfirmPage.spec.tsx`)
- `apps/web/features/customer/components/my-account/ConfirmPage.tsx` (+ `ConfirmPage.spec.tsx`) only if a `null` notice does not render cleanly today
- `journeys/customer/prototypes/minha-conta/03-cancel-confirm.html`, `03c-cancel-confirm-feedback.html`, `03d-cancel-confirm-feedback-erro.html`, `02-agendamento-detail.html`, `16b-detalhe-empresa-inativa.html`, `dev-notes.md`, and `journeys/customer/minha-conta.md` where it quotes the copy

**Acceptance criteria — product:**
- [ ] The cancel confirmation of an `APPROVED` booking shows no hardcoded hour count; any window it shows is that booking's own `cancellableUntil`, so a 24-hour tenant, a 72-hour tenant and a service with an override each show their own.
- [ ] The cancel confirmation of a `PENDING` or `INFO_REQUESTED` booking shows no cancellation-window warning.
- [ ] `pt-BR` and `en` carry the same meaning in the same commit, and no `48` literal remains in the customer cancel copy.
- [ ] The prototype screens and the journey notes show the same copy as the shipped page.

**Acceptance criteria — technical:**
- Unit (Vitest, jsdom):
  - [ ] `CancelConfirmPage.spec.tsx`: an `APPROVED` booking renders its deadline from `cancellableUntil`, and two different `cancellableUntil` values render two different deadlines (the number is not a constant)
  - [ ] `CancelConfirmPage.spec.tsx`: a `PENDING` and an `INFO_REQUESTED` booking render no window note (named negative-guarantee tests)
  - [ ] `CancelConfirmPage.spec.tsx`: the rendered notice never contains a literal `48`
  - [ ] `ConfirmPage.spec.tsx`: a `null` notice renders no empty notice box (only if `ConfirmPage` changes)
- E2E:
  - [ ] none unless the existing `apps/web/e2e/my-account-detail-cancel.spec.ts` already walks the confirm page, in which case add one `test.step` asserting the deadline text there (discovery greps it; a new test is not added)
- [ ] Coverage ≥80% on changed code
- [ ] `tsc --noEmit` clean, lint clean

## Self-dry-run findings

- **Premise verified (2026-11-30, against `origin/main`):** the literal is at `web.json:772` in both locales; `CancelConfirmPage.tsx:105` renders it with no status check; the cancel route renders the page for any status; `CustomerBookingDetailResponse.cancellableUntil` is the backend-computed deadline, `APPROVED` only; `CancelErrorPage` and the detail page already render it; no other TD or `docs/ANTI_PATTERNS.md` entry tracks this.
- **Need check:** evidence is real and user-visible (one component, two locale lines, five prototype files; wrong in three cases); the cost is one reworded key and a few spec cases; no cheaper layer covers it (a lint rule for hours in copy would be new machinery with one occurrence); the existing solution is `cancellableUntil`, so there is no new backend work.
- **Reversal check:** the fix aligns with a documented decision (M13: never hardcode the window client-side), it does not reverse one.
- **Open for discovery:** which copy (A, B or C), the exact key name, whether `ConfirmPage` renders a `null` notice cleanly, whether `my-account-detail-cancel.spec.ts` already walks the confirm page, and whether `journeys/customer/minha-conta.md` quotes the note.
