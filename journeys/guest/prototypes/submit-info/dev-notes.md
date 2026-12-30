# Dev Notes — GUEST: Responder à Solicitação de Informação

## Overview

✅ Fully shipped (`M13-S38`/`S39`/`S40`). Standalone public page (`/bookings/[id]/submit-info`) that allows a guest (or authenticated customer via a separate path in the Minha Conta journey) to respond to an admin's info request.

## File map (all ✅ shipped)

| File | Status |
|---|---|
| `apps/web/app/bookings/[id]/submit-info/page.tsx` | ✅ Exists |
| `apps/web/features/booking/components/public/SubmitInfoForm.tsx` | ✅ Exists |
| `apps/web/features/booking/components/public/InvalidLinkView.tsx` | ✅ Exists |
| `apps/web/features/booking/components/public/SubmitInfoSuccessView.tsx` | ✅ Exists — success card (screen 01f) rendered by `SubmitInfoForm` |
| `send-booking-info-requested-notification.use-case.ts` (`buildRespondLink()`) | ✅ Updated — emits `/submit-info` (guests only; a customer is linked to `/{slug}/my-account/bookings/{id}`), not `/responder` |

The backend rename described below already shipped in the same story as the frontend page.

## Screen 01 — Formulário de resposta (`SubmitInfoPage` / `SubmitInfoForm`)

**File:** `apps/web/app/bookings/[id]/submit-info/page.tsx` (✅ Exists)

**Route:** `/bookings/[id]/submit-info?token=<JWT>`

**Routing note:** `bookings/` is a static Next.js segment — takes priority over the top-level `[slug]/` dynamic segment. No conflict.

**Page type:** Server component — decodes and verifies token server-side. Renders error state if invalid.

**Token validation (server-side):**
```ts
// page.tsx — verifyGuestToken / decodeUnverifiedTenantSlug from '@/features/booking/model/guest-token'
const payload = token ? verifyGuestToken(token) : null;
const brandingSlug = payload?.tenantSlug ?? (token ? decodeUnverifiedTenantSlug(token) : null);
// no payload / payload.bookingId !== params.id -> render 01b-invalid-link state
```

**BFF call to pre-fill booking summary:**
```
GET /v1/bookings/:id/guest?token=<JWT>
  (shipped in M13-S39 — `bookings-guest.controller.ts`; fetched by `fetchGuestBookingSummary()` in `features/booking/api/public.server.ts`)
```

**"Mensagem da equipe" box (shipped, TD51-S05):** `SubmitInfoForm` draws it as a `BrandedPanel` on the tenant's secondary colour, with the message in the derived `--ba-secondary-text` and its label in `--ba-secondary-accent`, so it stays readable whatever the tenant's text colour. `01-submit-form.html` draws the same box in a fixed light blue (`#eff6ff`) as a stand-in for the tenant palette; the shipped colours come from the tenant, not from the prototype.

**Form component props:**
```ts
interface SubmitInfoFormProps {
  readonly bookingId: string;
  readonly token: string;
  readonly summary: SubmitInfoFormSummary | null;
  readonly brandName?: string;
  readonly brandingStyle?: React.CSSProperties;
  readonly locale?: string;
  readonly timezone?: string;
  readonly timeFormat?: TimeFormat;
  readonly tenantSlug?: string;
}
```

**BFF call (submission):**
```
PATCH /v1/bookings/:id/submit-info/guest?token=<JWT>
  Body: { response: string, photoUrls?: string[] }
  Response: { bookingId: string, status: "PENDING", infoSubmittedAt: string }
  No X-Tenant-Slug header required — TenantGuard bypassed by @Public()
  The BFF forwards `contactEmail` from the verified token's payload to the backend alongside the body
  (`bookings-guest.controller.ts`); the client never sends it.
```

**Validation:**
| Field | Rule | Error message (pt-BR) |
|---|---|---|
| `response` | `min(1)` after trim | "Informe sua resposta antes de enviar." |
| `photoUrls[]` | optional; each matches the BFF regex `/^tmp\/[^/]+\/[^/]+\/.+$/` (`bookings.schemas.ts`) | (validated BFF-side only) |

**States:**
- `idle` → form shown, button enabled
- `submitting` → button disabled with the label "Enviando…" (no spinner), textarea disabled
- `success` → replace form with success banner (same page, no navigation)
- `error` → show the error box below the form (under the submit button), preserve form values; there is no separate retry button, the visitor presses "Enviar resposta" again
- `invalid-link` → show error state (rendered by server component before form mounts)

**Error messages (pt-BR):**
- Network/5xx: "Não foi possível enviar sua resposta. Verifique sua conexão e tente novamente." See `01e-submit-error.html`.
- Token invalid/expired/mismatched at submit (code `GUEST_TOKEN_INVALID`, `GUEST_TOKEN_MISSING` or `GUEST_TOKEN_BOOKING_MISMATCH` — `EXPIRED_LINK_CODES` in `SubmitInfoForm.tsx`): the form enters `error` with `kind: 'expired'`; the message comes from `resolveErrorMessage(code)` (not a bespoke "Seu link expirou…" string) and the whole form is replaced by an `<a href="?">` CTA labelled `t('tokenExpiredCta')` ("Voltar", pt-BR `web.json`) — retrying with an already-invalid token would just fail again. There is no `?error=expired` redirect. No separate prototype screen was built for this variant; it is documented inline as a comment in `01e-submit-error.html`.

**Prototype vs current code:** `01-submit-form.html` draws an "Aguardando info" badge, the "Seu agendamento" / "O que precisamos saber" headings and the contact e-mail; the form draws none of them. `01e-submit-error.html` draws a "Tentar novamente" button and `01c-submitting.html` a spinner; the code has neither.

## Photo upload flow (✅ shipped, different design than originally proposed)

No dedicated `POST /v1/bookings/:id/presigned-url/guest` endpoint was created. Instead the existing
`POST /bookings/attachments/signed-url` route gained a `guestToken` branch
(`createGuestAttachmentSignedUrl()` in `apps/web/features/booking/api/public.ts`), reusing the same
upload endpoint the authenticated flow uses. That route is `@Public()` and throttled to 10 requests per minute (`@Throttle`, `bookings-attachments.controller.ts`).

## Screen 01b — Link inválido (`SubmitInfoPage` error state)

**Rendered by:** same `page.tsx` when token is missing/invalid/expired or booking is no longer `INFO_REQUESTED`.

Shows: reason list + "Ir para o site" CTA + "Entrar / Criar conta" link.

**Detection order:**
1. No `token` query param → invalid
2. `verifyGuestToken()` returns null (bad signature/expired) → invalid
3. `payload.bookingId !== params.id` → invalid (token reuse attempt)
4. Fetch the guest booking summary (always attempted, `fetchGuestBookingSummary()`); `GUEST_BOOKING_NOT_AWAITING_INFO` (booking no longer `INFO_REQUESTED`) → `InvalidLinkView reason="processed"` (i18n key `processedMessage`, "Este agendamento já foi processado."; no prototype screen draws it). Any other failure degrades to rendering the form without a summary card.

## Screen 01f — Sucesso

**Rendered by:** `SubmitInfoSuccessView`, which `SubmitInfoForm` swaps in for the form in-place after a 200 OK.

Shows: green check icon + "Resposta enviada!" + booking summary card + "Ir para o site" + "Criar conta / Entrar" CTA.

**"Criar conta" CTA reasoning:** Guest completing this flow has shown intent to engage — this is the lowest-friction moment to invite them into the authenticated experience. Keep it subtle (secondary link, not a button).

## Known limitations (all resolved — kept for history)

- ~~No branding per tenant~~ — **Resolved.** The page applies the tenant's real branding via `fetchManifestSafely` + `applyBranding()`.
- ~~Booking summary endpoint for guests~~ — **Resolved.** `GET /v1/bookings/:id/guest` exists and is used via `fetchGuestBookingSummary()`.
- ~~Photo upload unconfirmed~~ — **Resolved**, via the `guestToken`+`bookingId` branch on the existing signed-url endpoint (see Photo upload flow above).

## Mobile notes

- Single-column layout, max-width 560px centered
- Textarea min-height 7rem; user can expand
- Submit button full-width at bottom
- No auth bar, no nav, no bottom-tab — this is a standalone page

## TD57-S16 — branded feedback on the public hotsite forms (drawn 2026-11-04)

The public hotsite uses the branded feedback pattern (`manager/prototypes/feedback-pane/`, `docs/ENGINEERING_RULES_FRONTEND.md` § A form's error or success message lives in the action pane; branded counterpart from TD57-S06), not hand-rolled boxes. There is no shell and no `ActionPane`: a form-level message sits directly under the primary button (`.fb-ba .fb-ba-error`, `role="alert"`); a field message is `.fb-field-msg` with `aria-invalid` + `aria-describedby` on the input (`.fb-field-invalid`). `ErrorAlert` is removed. Every `data-testid` is kept on the same element. Drawn 2026-11-04 (build: TD57-S16).

| Screen | State | Rule |
|---|---|---|
| `01d` | Empty response | Field `.fb-field-invalid` + `.fb-field-msg` (`aria-describedby`); focused on submit. |
| `01e` | Submit failed | Branded error under the submit button ("Enviar resposta"); the typed response and photos are kept. |

`01b` (invalid link) is a page state, not feedback, and is unchanged.


## Branded field edge (TD51-S06)

Every branded input, textarea and select draws its border from `--ba-field-border` (`shared/tokens.css`), not from the faint `--ba-secondary`. The token is derived in `applyBranding()`: the first of 21 steps from the page colour towards the text colour that reaches 3:1 against both the page and the secondary colour (WCAG 1.4.11), so the edge is visible on any tenant palette. Screens opt in with `<body class="branded-fields">`; the phone-prefix spans use the token directly. Fill, radius and text colours are unchanged, the invalid state keeps the fixed red outline, and the focus ring still wins. The lead-form fields and the availability-alert page (`16*`) keep their own look (out of scope).
