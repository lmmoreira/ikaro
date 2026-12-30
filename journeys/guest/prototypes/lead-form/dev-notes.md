# Dev Notes — GUEST: Submit Lead Form

**Status:** ✅ Shipped in M20-S07/S09. The teaser, dedicated page, validation states, authentication return flow, and submission path are implemented. Canonical behavior: `docs/USE_CASES.md` UC-038–UC-040.

---

## Overview

A single-page public form at `/[slug]/lead-form`, reached from the `LEAD_FORM` hotsite module's teaser CTA (rendered on the hotsite itself — see `shared/hotsite.html`'s `.lead-form-teaser` section, mirroring `BookingCtaModule.tsx`'s full-section treatment, not `ask-chatbot`'s floating bubble — this module has its own dedicated page, so it earns a real section, not a widget). No dedicated teaser screen in this folder — the section lives directly on the already-shared hotsite mockup. Guest fills name/email/phone (always mandatory) plus up to 20 manager-authored questions, completes a Cloudflare Turnstile challenge, and submits.

**Also handles the `CUSTOMER_ONLY`-audience gate** (`01g-login-required.html`) — reached instead of `01-form.html` when the manager restricted this form to logged-in customers and the visitor isn't authenticated. See `customer/prototypes/lead-form/` for the authenticated, pre-filled variant of the same page.

---

## File map

| File | Status | Role |
|---|---|---|
| `apps/web/app/[slug]/lead-form/page.tsx` | ✅ Shipped M20-S09 | Server component — reads the manifest, resolves the `LEAD_FORM` module (the neutral `UnavailablePage` when disabled; M25-S30), renders `HotsiteAuthBar` + `LeadFormWidget`; it does **not** fetch the question catalog |
| `apps/web/features/platform/components/public/LeadFormWidget.tsx` | ✅ Shipped M20-S09 | Client component — fetches the question catalog (`fetchLeadFormConfigClient`), owns the state machine below and the submit |
| `apps/web/features/platform/components/public/LeadFormTerminalCard.tsx` | ✅ Shipped M20-S09 | Shared card for the terminal error states (submission error, rate-limited) |
| `apps/web/shells/hotsite/components/LeadFormModule.tsx` | ✅ Shipped M20-S07 | Teaser section on the hotsite itself, mirroring `BookingCtaModule.tsx` |
| `packages/types/src/enums.ts` | ✅ Shipped M20-S01/S07 | Defines the `LEAD_FORM` member of the hotsite module-type union |
| `packages/types/src/hotsite.ts` | ✅ Shipped M20-S01/S07 | Defines `LeadFormModuleData` |
| `apps/web/app/api/platform/lead-form/submissions/route.ts` | ✅ Shipped | Next Route Handler the client POSTs to (`submitLeadFormClient`, a deliberate raw `fetch` that carries the customer bearer token); forwards to the BFF submissions endpoint |
| `apps/web/features/platform/hooks/useLeadFormData.ts` | ✅ Shipped | Loads the question catalog and the customer profile (prefill; `CUSTOMER_ONLY` resolution), exposes `moduleUnavailable` and `retryConfig`; `LeadFormWidget` consumes it |
| `apps/web/features/platform/hooks/useLeadFormState.ts` | ✅ Shipped | Owns the submit state machine (`SubmitPhase`), validation and the Turnstile token; `LeadFormWidget` consumes it |
| `apps/web/features/platform/components/public/LeadFormFields.tsx`, `LeadFormQuestionField.tsx`, `LeadFormPhoneField.tsx`, `LeadFormSkeleton.tsx`, `LeadFormSuccess.tsx`, `LeadFormLoginRequiredGate.tsx` | ✅ Shipped | Form fields, per-question field, phone field, loading skeleton, success card and the `CUSTOMER_ONLY` login gate used by `LeadFormWidget` |

---

## Prototype variants — alternate states

| Screen | Scenario | Notes |
|---|---|---|
| `01-form.html` | Happy path — `GUEST_AND_CUSTOMER` audience, unauthenticated | |
| `01b-loading.html` | Initial `GET /public/platform/lead-form/:slug` in flight | |
| `01c-validation-error.html` | Required question blank / invalid email — full form re-shown, only the invalid field highlighted (UC-039 A3/A4) | |
| `01d-captcha-error.html` | Turnstile token expired/failed at submit (UC-039 A1) | |
| `01e-rate-limited.html` | `429 PLATFORM_LEAD_FORM_DAILY_CAP_REACHED` (UC-039 A2) | |
| `01h-submitting.html` | `POST .../submissions` in flight | Whole form disabled, not just the button — a slow response can't let the visitor edit an answer mid-submit |
| `01i-submission-error.html` | Generic network/5xx failure — not a known error code | Distinct from `01c`/`01d`/`01e`, which each map to a specific documented status; "Tentar novamente" resubmits, data not lost |
| `01f-success.html` | Submission accepted (UC-039 postcondition) | Terminal state |
| `01g-login-required.html` | `audienceMode === 'CUSTOMER_ONLY'` + unauthenticated (UC-040 A1) | Gates into `../../../customer/prototypes/login/00-login.html` |

---

## BFF calls

```
GET /public/platform/lead-form/:slug
  Header: X-Tenant-Slug: {slug}
  Response: { audienceMode: 'GUEST_AND_CUSTOMER' | 'CUSTOMER_ONLY',
              questions: [{ id, label, type, required, options? }] }
  400 VALUE_INVALID — the path slug differs from the X-Tenant-Slug header (BFF check,
    `assertSlugMatchesTenantHeader` in `platform.public.controller.ts`; applies to both calls)
  404 — tenant slug not found, or LEAD_FORM module isn't enabled

POST /public/platform/lead-form/:slug/submissions   (the web client reaches this through the Next Route Handler
  POST /api/platform/lead-form/submissions?slug=…, which forwards it)
  Header: X-Tenant-Slug: {slug}
  Body: { name, email, phone, answers: [{questionId, value}], turnstileToken }
  Response 200: { submissionId }
  Backend verifies turnstileToken via Cloudflare siteverify, as the first step of submission
  processing (moved here from the BFF in M20-S14 — the BFF's ALL_TRAFFIC egress has no Cloud NAT,
  so its own outbound siteverify call had no route out). The BFF now just forwards the token.
  400 — missing/invalid name/email/phone, unanswered required question, or Turnstile failed
  401 — CUSTOMER_ONLY + unauthenticated
  429 PLATFORM_LEAD_FORM_DAILY_CAP_REACHED — tenant-wide or per-IP daily cap
    (enforced BACKEND-side via lead_form_submissions count queries, mirroring Chatbot's
    checkNewSessionVolumeCaps pattern — never a BFF-layer check)
  404 — tenant slug not found, or module isn't enabled
```

Full contract: `docs/API_CONTRACTS.md` § Lead Form Widget (Public).

---

## Validation (client-side)

| Field | Rule | Error message |
|---|---|---|
| `name` | min 1 char | "Informe seu nome." |
| `email` | valid email (client: `z.email()`; server: `Email` VO — reuses `EMAIL_FORMAT_INVALID`) | "Informe um e-mail válido." |
| `phone` | required (client only checks non-empty); format validated server-side by the `PhoneNumber` VO (`PHONE_FORMAT_INVALID`) | "Informe um telefone válido." |
| any `required: true` question | non-empty answer | "Selecione uma opção." / "Este campo é obrigatório." |
| `turnstileToken` | valid per Cloudflare `siteverify` | "Verificação de segurança expirou, tente novamente." |

## States

`idle → submitting → validation-error / captcha-error / rate-limited / submission-error / success` (the real `SubmitPhase` union, exported from `apps/web/features/platform/hooks/useLeadFormState.ts`). The question-catalog fetch (prototype `01b-loading.html`) and the filled form are not `SubmitPhase` members — the loading skeleton shows while the config is unset (`undefined`/`null`), the form once it resolves.

**Implemented, not drawn — config-load failure:** when the `GET …/lead-form/:slug` call fails (`config === null`), `LeadFormWidget` renders a terminal card (`LeadFormTerminalCard`, `leadForm.submissionErrorTitle`/`submissionErrorBody`, retry button `leadForm.retryButton` that refetches the config). It reuses the `01i` copy but is a distinct state — `01i` is the *submission* error. No prototype screen draws it. The customer-profile prefill and the `CUSTOMER_ONLY` resolution come from the `useLeadFormData` hook (`features/platform/hooks/useLeadFormData.ts`).

## Mobile notes

Single-column `step-container` layout throughout (same wrapper `guest/prototypes/book-a-service` uses) — no grid breakpoints needed since every field (name/email/phone/questions) is already full-width at every viewport. Choice-type question options (`.q-option` rows) stack vertically regardless of width. The Turnstile widget box (`.turnstile-box`) reflows to full-width on narrow screens; no horizontal scroll risk since it has no fixed-width children.

## Known limitations (flagged, not silently dropped)

- No manual delete/edit of a single submission — the retention cron (UC-043) is the only deletion path.
- No LGPD erasure-before-expiry path — explicitly out of scope for M20 (see `plan/M20-LEAD-FORM-MODULE.md` Non-Goals).
- No per-submission notification (email/webhook) to the manager for MVP — dashboard + list view only (CSV export also removed from scope, see Non-Goals).
- ~~`NEXT_PUBLIC_TURNSTILE_SITE_KEY` must be added to the runtime-env allowlist.~~ — **Resolved.** It is in `PUBLIC_ENV_KEYS` in `apps/web/shared/lib/runtime-env/public-env.ts` (read via `getPublicEnv()`, not a raw build-time `NEXT_PUBLIC_*` read — TD29 precedent).

## Branded inline feedback (`01j-erro-feedback.html`, `01k-sucesso-feedback.html`)

**Status:** the component shipped with TD57-S06 (`shared/components/hotsite/branded-feedback-message.tsx`); the form uses it since TD57-S16. See § TD57-S16 below. The pattern, its shared CSS (`shared/feedback-pane.css`, `.fb-ba*`) and the rules are in `manager/prototypes/feedback-pane/dev-notes.md`.

The public hotsite has no shell and no `ActionPane`, so the message card sits directly under the submit button and reads `--ba-*` (font, radius). The offending field gets a red outline and its own message (`aria-invalid` + `aria-describedby`). Errors use `role="alert"`, success `role="status"`. Decided in TD57-S06: the colour is a fixed semantic red/green on the box's own white surface with a 4px accent bar, a fixed dark 1px ring and a faint shadow; only radius and fonts follow the tenant.

## TD57-S16 — branded feedback on the public hotsite forms (drawn 2026-11-04)

The public hotsite uses the branded feedback pattern (`manager/prototypes/feedback-pane/`, `docs/ENGINEERING_RULES_FRONTEND.md` § A form's error or success message lives in the action pane; branded counterpart from TD57-S06), not hand-rolled boxes. There is no shell and no `ActionPane`: a form-level message sits directly under the primary button (`.fb-ba .fb-ba-error`, `role="alert"`); a field message is `.fb-field-msg` with `aria-invalid` + `aria-describedby` on the input (`.fb-field-invalid`). `ErrorAlert` is removed. Every `data-testid` is kept on the same element. Drawn 2026-11-04 (build: TD57-S16).

| Screen | State | Rule |
|---|---|---|
| `01c` | Validation | Banner `lead-form-validation-banner` is a branded error under "Enviar"; each invalid field `.fb-field-invalid` + `.fb-field-msg`. |
| `01d` | Captcha expired | The amber banner is now a branded error (`lead-form-captcha-banner`) under "Tentar novamente": no new variant, the only visual change is amber → red. |
| `01j`, `01k` | Field + form error, success | Already branded (TD57-S06); `01k` success is `<output>`. |

`01e` (rate limited) and `01i` (generic failure) replace the whole form with `LeadFormTerminalCard` — destination pages, unchanged.
