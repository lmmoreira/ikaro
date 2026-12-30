# Dev Notes — GUEST: Teste Grátis da Ikaro (`/ikaro-trial`)

> The authoritative contracts are `docs/API_CONTRACTS.md` § Billing — Public Signup API (BFF, no JWT) and `docs/USE_CASES.md` UC-127 / UC-128; this file describes what the draft screens assume. Implemented by M26-S33 (pages) on top of S22-S24 (slug check, prices, signup session and tenant routes) and S25 (resend), plus M26-S34 (hotsite CTA): all built. `GAP` = does not exist yet. The call-to-action module on Ikaro's hotsite (`01`) is configured from `manager/prototypes/hotsite/01g` (UC-131).

## Overview

16 screens for the self-service trial signup served at `/ikaro-trial`, branded as the Ikaro (platform-owner) tenant: hotsite CTA (`01`), details and price table (`02*`), Google step (`03*`), business form (`04*`), account created (`05`). The pages, the resend and the CTA module are all built (BFF and backend half S22-S25, pages S33 (BR monthly only), CTA module S34). This file is shaped to the `journeys/README.md` dev-notes template; the per-screen sections hold props, BFF call, validation and states.

## File map

| File | Status | Action |
|---|---|---|
| `apps/web/shells/hotsite/components/TrialSignupCtaModule.tsx` (+ `TrialSignupCtaConfigPanel.tsx`) | ✅ Built | M26-S34 (contract: S26) |
| `apps/web/app/[slug]/ikaro-trial/{page,signup/page,account-created/page,account-unverified/page,terms/page,privacy/page}.tsx` | ✅ Built | M26-S33 (thin; owner slug only through `isOwnerSlug`, `notFound()` otherwise; metadata and chrome from `features/billing/api/ikaro-trial-page.server.ts`) |
| `apps/web/features/billing/components/public/IkaroTrialDetails.tsx`, `TrialPriceTable.tsx` | ✅ Built | M26-S33 (`02`, `02c`, `02d`) |
| `apps/web/features/billing/components/public/TrialGoogleStep.tsx`, `TrialAlreadyUsedNotice.tsx`, `TrialEntryFlow.tsx` | ✅ Built | M26-S33 (`03`, `03c`; `TrialEntryFlow` picks the step from the signup session) |
| `apps/web/features/billing/components/public/TrialSignupForm.tsx`, `SlugField.tsx`, `TrialTextField.tsx` | ✅ Built | M26-S33 (`04*`; the tax id has a live CPF/CNPJ mask, `model/tax-id-mask.ts`) |
| `apps/web/features/billing/components/public/AccountCreatedPage.tsx`, `GoogleAccountUnverifiedNotice.tsx`, `LegalTextPage.tsx`, `TrialPageFrame.tsx` | ✅ Built | M26-S33 (`05`, the unverified-account page, the hosted legal texts, the shared page chrome and button row) |
| `apps/web/features/billing/hooks/useSignupSession.ts`, `useSlugAvailability.ts`, `useResendInvitation.ts`, `usePublicPrices.ts`, `useCreateTenantSignup.ts`, `useTrialSignupForm.ts`, `useCountdown.ts` | ✅ Built | M26-S33 |
| `apps/web/features/billing/model/slug-suggestions.ts`, `trial-signup-form.ts`, `tax-id-mask.ts`, `ikaro-trial-page.ts`, `features/billing/legal/terms-texts.ts` | ✅ Built | M26-S33 |
| `apps/web/features/platform/api/signup.ts` | ✅ Built | M26-S33 — client-only `bffClient` calls: the slug check, the session read, the resend and the final signup `POST` (through the `/v1` gateway, which allows that one path a 40 s timeout; no server action) |
| `apps/web/proxy.ts` | ✅ Built | M26-S33 — runtime rewrite `/ikaro-trial/*` to the owner slug |
| Prototype screens: `01-ikaro-hotsite-cta`, `02-ikaro-trial-details-br`, `02b-ikaro-trial-details-us`, `02c-ikaro-trial-prices-loading`, `02d-ikaro-trial-prices-error`, `03-signup-google-step`, `03b-signup-turnstile-failed`, `03c-signup-trial-already-used`, `04-signup-form`, `04b-signup-slug-taken`, `04c-signup-validation-error`, `04d-signup-submitting`, `04e-signup-rate-limited`, `04f-signup-provision-failed`, `04g-signup-us-selected`, `05-welcome-trial-started` (all `.html`) | ✅ Built (`02b`, `04g`: US variant, not offered until M28) | Reference only |

## BFF as built (M26-S22–S24; `apps/bff/src/features/platform/signup.public.controller.ts`, `features/billing/billing.public.controller.ts`)

- **Address proposal:** leaving the business name fills the address field from it (`slugFromName`); it keeps following the name until the visitor types or picks an address, and the live check then judges it.
- **Throttles** (in-memory `@Throttle`, best-effort per instance): the slug check is 30 requests per minute per IP; the tenant `POST` is 10 per minute per IP (the hard controls are Turnstile, the trial rule and the per-tax-id rule).
- **Caching:** the slug check, the session read and the tenant `POST` answer `Cache-Control: no-store` (a cached `available` would be wrong the moment someone takes the slug); the public prices answer `public, max-age=300`.
- **Cookies** (`features/auth/signup-session.service.ts`): the signup session cookie is `__Host-signup_session` in production (`signup_session` elsewhere) and the resend credential cookie is `__Host-signup_resend` (`signup_resend` elsewhere). The tenant `POST` replaces the signup cookie with the resend credential only on success; the visitor's email and name come from the session, never from the body.
- **Dev/E2E only:** `POST /auth/dev-signup-session` (`auth.controller.ts`) sets the signup session cookie without Google, behind the same gates as dev-login (`ENABLE_DEV_AUTH`, never in production). Playwright uses it to start a signup.
- **Redirects:** the tenant `POST` answers `201` with `nextPath: '/ikaro-trial/account-created'`; the signup OAuth callback redirects to `/ikaro-trial/signup`, or to `/ikaro-trial/account-unverified` for an unverified Google email.

## Known limitations of the prototype

- **`03` and `03b` draw a Turnstile widget on the Google step.** Prototype debt, kept as is: Turnstile is verified only on the final `POST /v1/public/signup/tenant` (M26-S33 rule R9), so the widget belongs to the form step (`04`), and the `03b` "verification failed" state is the failure state of that widget (`400 SIGNUP_TURNSTILE_FAILED`).
- **The annual toggle (Mensal | Anual) is drawn on `02`/`02b` but deferred to slice H / post-launch.** M26-S33 is BR monthly only and renders no toggle.
- **The US variant (`02b`, `04g`) is not offered by M26-S33**: Brasil only until M28 (a documented non-goal).
- **The 60 s "Reenviar e-mail" cooldown on `05` is a UI-only cosmetic cooldown**; the enforced limit is a plain burst throttle of 10 per minute per IP, set in M26-S25 (Screen 5).
- **Links "Termos de Uso" / "Política de Privacidade" are `href="#"`** in the prototype's `04`–`04g`; the built pages link them to `/ikaro-trial/terms` and `/ikaro-trial/privacy` (M26-S33).
- **Not drawn:** the `SIGNUP_TRIAL_NOT_AVAILABLE` 409 other than as the form banner (and the `03c` card for the session read). There is no "signup closed" screen: Ikaro closes signup by disabling the `TRIAL_SIGNUP_CTA` module in its hotsite configuration (M26-S24 discovery).

**Screens:** 16 — `01` hotsite CTA · `02`/`02b` details (BR / US) · `02c` prices loading · `02d` prices error · `03` Turnstile + Google · `03b` Turnstile failed · `03c` trial already used · `04` form · `04b` slug taken · `04c` validation errors · `04d` submitting · `04e` rate limited · `04f` creation failed · `04g` US selected · `05` account created.

## Screen 1 (`01`) — Ikaro hotsite with trial CTA (`TrialSignupCtaModule`)

**File:** `apps/web/shells/hotsite/components/TrialSignupCtaModule.tsx` (built, M26-S34; mirrors `BookingCtaModule` in the same folder). Hero, booking CTA and `HotsiteAuthBar` EXIST.
**Props:** `{ variant?: 'centered'|'left-aligned'; title: string; subtitle?: string; ctaLabel: string }` plus the section-level `presentation.surface` (same as every other hotsite module; `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § TRIAL_SIGNUP_CTA) . Button links to `/ikaro-trial`.
**BFF call:** `GET /v1/public/platform/manifest/ikaro` (existing; new module type `TRIAL_SIGNUP_CTA`).
**States:** static. **Mobile:** sections stack, buttons centered, not full width on desktop.
**Restriction (built, M26-S26):** settled in `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § TRIAL_SIGNUP_CTA — layout rules reject the module on any tenant whose slug is not `PLATFORM_OWNER_TENANT_SLUG` (server-side); `ikaro` is only this prototype's illustrative slug.

## Screen 2 (`02` / `02b` / `02c` / `02d`) — /ikaro-trial details (`IkaroTrialDetails`, `TrialPriceTable`)

**File:** `apps/web/app/[slug]/ikaro-trial/page.tsx` (thin) rendering `apps/web/features/billing/components/public/IkaroTrialDetails.tsx` and `TrialPriceTable.tsx`; `/ikaro-trial` is rewritten in `proxy.ts` to the platform-owner slug (`docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § The `/ikaro-trial` pages; built, M26-S33). Prices come from `usePublicPrices` (retry for `02d`). Table rows built from the price list; feature texts are i18n keys (both locales).
**Props:** `{ country: 'BR'|'US' }` (switch state, default from browser locale, BR if unknown; only `BR` is offered until M28, `02b` is a documented non-goal).
**BFF call:**
```
GET /v1/public/billing/prices?country=BR|US   (@Public)
  Response: { countryCode, currency, taxBehavior, items: [{ featureKey, tier: 'STANDARD'|'BASIC'|'PLUS', amountMinor, upcoming?: { amountMinor, effectiveFrom } }] }   (canonical shape in `docs/API_CONTRACTS.md` § Billing — Public Signup API)
  A country that is not offered answers exactly `{ items: [] }` (no `countryCode`, not an error); the page narrows on `countryCode`. `Cache-Control: public, max-age=300`.
```
`upcoming` is an announced future price of that item (the amount in force stays in `amountMinor`; a date appears only inside `upcoming`). No prototype draws it; the price table (M26-S33) renders it with Billing's own "Novo valor a partir de" wording.
**States:** loading (02c, skeleton rows) -> ok (02/02b) / error (02d).
**Decision (02d):** prices are informational, so a load failure does NOT block signup. The warning explains this and offers retry; "Começar teste grátis" stays enabled.
**Error copy:** "Não foi possível carregar os preços agora." / "Tentar novamente".
**Notes:** CHATBOT shows BASIC and PLUS prices (PLUS is a real catalog price: R$ 79,00 / US$ 110.60, the seeded US list being the BR list plus 40% (M25-S04); the default total is R$ 245,00 / US$ 343.00 and the page lists only the five features). `02b` draws exactly these US prices, with the annual column at ten times the monthly price. Dependency hints ("Requer Agendamento") come from the closed dependency map. The annual toggle drawn in `02`/`02b` is slice H / post-launch (M26-S33 is BR monthly only, no toggle); coupons are out of scope. Money: `R$ 49,00` (pt-BR) / `US$ 68.60`. Mobile: table stays a single column of rows, switch above it.

## Screen 3 (`03` / `03b` / `03c`) — Google step (`TrialGoogleStep`, `TrialAlreadyUsedNotice`)

> **Turnstile placement (canonical, UC-127):** Turnstile is verified **only** on the final tenant-creation `POST` (the widget belongs to the form step, screen 4); this Google step has no Turnstile. The drafts `03`/`03b` still draw a widget and a "Turnstile failed" state on this step (known limitation, see above); the failed state belongs to screen 4 (`400 SIGNUP_TURNSTILE_FAILED`).

**File:** `apps/web/app/[slug]/ikaro-trial/signup/page.tsx` for the owner slug; `TrialGoogleStep.tsx` renders until `useSignupSession` returns a session, then `TrialSignupForm` renders on the same route (built, M26-S33). The Google button is a link to `/v1/auth/google?type=signup` through the same-origin gateway; there is no `redirect` parameter (the BFF callback redirects to `/ikaro-trial/signup`, or to `/ikaro-trial/account-unverified` for an unverified Google email) and the step creates no tenant.
**Props:** none. The Turnstile token is obtained on the form step (screen 4) and sent in the tenant creation call.
**BFF call:** `GET /v1/public/signup/session` after the OAuth callback -> `{ email, name, trialAvailable, existingTenantSlug?, termsVersion }` (`trialAvailable=false` when an earlier self-signup tenant of this Google `sub` never paid; the tax-id rule is applied on the final `POST`; `docs/USE_CASES.md` UC-127 A3).
**States:** idle (Google button enabled) -> 03c trial not available (`trialAvailable = false`); (`03b` Turnstile failed: see the note above.)
**Error copy:** 03b "Não foi possível verificar que você é uma pessoa." ; 03c "Você já tem um teste em andamento ou não concluído" ("conclua o pagamento do seu teste atual") + "Entrar na conta existente" + the discard guidance: sign in to the existing account, open Assinatura and choose "Descartar este teste" (UC-141, the manager page of M27-S20; the dashboard login accepts only `tenantSlug`, so there is no deep link). The guidance appears only with the existing tenant of the same Google account; a CPF/CNPJ-only refusal stays contact-only. Eligibility is released only by a completed purge (the discard, the 90/180-day clean-up or the operator delete), never by cancelling.
**Mobile:** single column.
**Decided:** the signup session is a short-lived (30 min), signed, httpOnly cookie reusing `JWT_SECRET` with a distinct `typ`/`aud` and cookie name, set by the OAuth callback and bound to the verified Google account (API_CONTRACTS § Billing — Public Signup API).

## Screen 4 (`04` / `04b`–`04g`) — Signup form (`TrialSignupForm`, `SlugField`)

**File:** `apps/web/features/billing/components/public/TrialSignupForm.tsx` and `SlugField.tsx` (built, M26-S33); hooks `useSlugAvailability`, `useCreateTenantSignup` (the final submit is a `bffClient` mutation through the `/v1` gateway) and `useTrialSignupForm`; suggestions from `features/billing/model/slug-suggestions.ts`. Use primitives from `apps/web/shared/components/ui/`; form errors use `BrandedFeedbackMessage`.
**Props:** `{ googleName: string; googleEmail: string }` (read-only, from the session). This screen carries the **Turnstile widget** (single-use token sent in the final `POST`). The 409 `SIGNUP_TRIAL_NOT_AVAILABLE` on submit (an earlier self-signup tenant of this Google account never paid, or the CPF/CNPJ already belongs to an unpaid account) shows a banner on the form that names both causes, with the tax id marked and the typed values kept; the `03c` card (`TrialAlreadyUsedNotice`) is only for the session read's `trialAvailable = false`. A submit that finds the signup session expired replaces the form with the Google step (`<TrialGoogleStep sessionExpired />`, `TrialSignupForm.tsx`).
**BFF calls:**
```
GET  /v1/public/signup/slug-availability?slug=    -> { status: 'available'|'taken'|'reserved'|'invalid', reason? }  (debounced ~400ms)
POST /v1/public/signup/tenant
  Body: { businessName, slug, countryCode: 'BR' (BR only until M28), taxId? (BR, CPF or CNPJ), acceptedTermsVersion?, turnstileToken }  (no language: it derives from the country)
  Response 201: { tenantSlug, nextPath: '/ikaro-trial/account-created' }  (clears the signup session and sets the `signup_resend` credential cookie; does not issue a tenant JWT)
```
**Validation:**
| Field | Rule | Error message |
|---|---|---|
| businessName | required, trimmed, max 120 | "Informe o nome do negócio." |
| slug | 3-30 chars, a-z 0-9 hyphen, no leading/trailing hyphen | one message per reason: `hotsite.ikaroTrial.form.slug.invalid.{TOO_SHORT,TOO_LONG,INVALID_CHARACTERS,INVALID_HYPHEN}` |
| slug | reserved word (admin, api, www...) | "Este endereço é reservado. Escolha outro." |
| slug | taken | "Este endereço já está em uso. Escolha outro." (`form.slug.taken`; suggestions listed below) |
| countryCode | required, BR only until M28 (`422 SIGNUP_COUNTRY_NOT_SUPPORTED` for any other) | none (the selector offers only Brasil) |
| terms | must be checked; version recorded | "Aceite os Termos de Uso e a Política de Privacidade para continuar." |
**States:** idle -> checking slug -> ok/taken (04b); submit -> submitting (04d) -> account-created/check-email page (05) / validation error 422 (04c, whole form, worst case: reserved slug "admin", empty name, no country, terms unchecked) / 429 (04e) / tenant-creation failure 5xx (04f). Server errors on submit (`docs/ERROR_CATALOG.md`):
| Status | Code | Rendering |
|---|---|---|
| 400 | `SIGNUP_TURNSTILE_FAILED` | Failure state of the form's widget (the `03b` message, drawn on the Google step in the prototype); a fresh token is requested before the next submit |
| 409 | `SIGNUP_SLUG_TAKEN` | Submit race after the live check passed: `04b` state with suggestions |
| 409 | `SIGNUP_TRIAL_NOT_AVAILABLE` | a banner on the form that names both causes (this CPF/CNPJ or this Google account), with the tax id marked and the typed values kept; the `03c` card is only for the session read's `trialAvailable = false` |
| 422 | `SIGNUP_TERMS_NOT_ACCEPTED`, `SIGNUP_SLUG_INVALID`, `SIGNUP_SLUG_RESERVED` (plus `SIGNUP_TAX_ID_INVALID` / `SIGNUP_TAX_ID_REQUIRED`; `SIGNUP_COUNTRY_NOT_SUPPORTED` only for a crafted non-BR request) | `04c` whole-form validation errors |
| 429 | `SIGNUP_RATE_LIMITED` | `04e`, wait time from `Retry-After` |
| 5xx / timeout | provisioning failed or its outcome is unknown | `04f`. The copy says nothing was created, which holds only for a definite failure: after a timeout the tenant may exist and the reservation is kept, so a retry can answer `409 SIGNUP_TRIAL_NOT_AVAILABLE` with `existingTenantSlug` (the page offers sign-in) until the one-hour sweep clears it; M26-S33 words it without claiming nothing was created |
**Error copy** (`packages/i18n/locales/{pt-BR,en}/web.json`): 04e `hotsite.ikaroTrial.form.rateLimited.*`; 04f `hotsite.ikaroTrial.form.failed.*` ("Não conseguimos concluir o seu cadastro." / "Tente de novo em instantes. Se você já recebeu o e-mail de convite, entre com a sua conta Google."), which does not claim that nothing was created. Post-commit manager/Billing setup is durable asynchronous work; its handoff is the account-created page and existing invitation/login email, not a dashboard redirect.
**Notes:** slug and country are immutable after creation (hint shown). URL preview uses `ikaro.app/{slug}` (illustrative domain). Desktop buttons are inline, not stretched. Bot Turnstile token is single-use; after a failed submit the page must re-request a token.

## Conventions and decisions added in the review pass

- **Currency display:** the public price page keeps the `US$` prefix (`US$ 68.60`, period as decimal separator, as in the BRL page's `R$`) on the United States table, including the pt-BR text around it; `02b` and `04g` stay `lang="pt-BR"` because the page is Portuguese until the visitor chooses the country (the page's own note says so), only the price strings are USD. The real implementation formats with `Intl.NumberFormat` for the page locale and the price list's currency.
- **US gate:** the US switch/option (`02b`, `04g`) is not offered until M28; a crafted US request is refused by Billing's reservation with `422 SIGNUP_COUNTRY_NOT_SUPPORTED` (UC-127 A7).
- **Slug-taken suggestions (`04b`)** are generated client-side (typed slug plus a suffix) and each is checked with `GET /v1/public/signup/slug-availability`; the endpoint returns no suggestions.
- **Placeholder links:** "Termos de Uso" and "Política de Privacidade" are `href="#"` in the signup form screens `04`–`04g` (prototype placeholders; `03` and `03b` only mention them as plain text). The built pages link them to `/ikaro-trial/terms` and `/ikaro-trial/privacy` (M26-S33).
- **Dashboard shell language:** the manager billing screens for the US tenant (`manager/prototypes/billing/02c`, `02e`; tenant "Sunrise Auto Spa") keep the dashboard shell (sidebar, topbar, nav) in pt-BR while the page content is English. Whether the shell language follows the tenant country or the user is a product decision still open.

## Screen 5 (`05`) — Account created / check email (`AccountCreatedPage`)

**File:** `apps/web/app/[slug]/ikaro-trial/account-created/page.tsx` + `apps/web/features/billing/components/public/AccountCreatedPage.tsx`; hook `useResendInvitation` (built, M26-S33).
**BFF call:** none after the `POST /v1/public/signup/tenant` response except the resend below. The screen must not call an authenticated billing endpoint and must not poll provisioning.
**States:** account created (this screen). It confirms the verified Google email and explains that access instructions were sent there. It offers a rate-limited **"Reenviar e-mail"** button (disabled with the hint "Disponível novamente em 60 s" after each send — a **UI-only cosmetic cooldown**, not the enforced limit) and a second block **"Já confirmou? Entrar com Google"** (one-click login with the same Google account), shown **only when the resend response says `ready: true`** (the first manager exists); "Falar com a gente" stays only as a footnote link. There is no dashboard button, checklist, trial-end date, or claim that the asynchronous manager/Billing setup has already completed.
**Resend (M26-S25, the BFF route is built; the page and hook are M26-S33):**
```
POST /v1/public/signup/resend   (@Public, no body)
  Auth: resend credential cookie issued at the signup 201 (signed, typ/aud signup-resend, bound to { tenantId, email }, 30 min)
  Response 200: { sent: boolean, ready: boolean }
  401 without a valid credential (generic, no enumeration); 429 SIGNUP_RATE_LIMITED + Retry-After
```
Enforced limit: a plain burst throttle (best-effort per BFF instance, 10 per minute per IP, M26-S25). `{ sent: false, ready: false }` means the first-manager row does not exist yet (the page keeps waiting); `{ sent: false, ready: true }` means the manager already linked Google (no email sent). `sent: true` means the invitation was raised again, not that an email left the system (Notification skips it while the tenant has no invitation template). The BFF does not clear the resend credential when the manager has signed in (it expires with its 30 minutes); a further call answers `{ sent: false, ready: true }` and sends nothing.
**Copy** (`hotsite.ikaroTrial.created.*`): "Sua conta foi criada" / "Enviamos as instruções de acesso para o e-mail da sua conta Google. Abra o e-mail para entrar e começar seu teste de 14 dias." / "Não recebeu o e-mail?" "Confira a caixa de spam. Se ainda não chegou, peça um novo envio."
**Mobile:** single column; primary login link not full width on desktop.

---

## Addenda that apply to these screens (from the discovery review rounds)

- **Signup.** The language field was removed from `04*`; language derives from the country. The country selector offers only "Brasil" by default with the hint "Define a moeda, o fuso padrão e o idioma"; "Estados Unidos" appears only in `04g`, a documented non-goal until M28. Error `SIGNUP_TRIAL_NOT_AVAILABLE` on submit is a banner on the form; the `03c` card is for the session read's `trialAvailable = false`.
- **BR tax ID at signup.** `04*` has a required "CPF ou CNPJ" field for BR: one input with a live mask (CPF up to 11 digits, CNPJ from the 12th character or the first letter, letters accepted, 14 characters at most) and no type select; the check digits are validated by the backend (error `SIGNUP_TAX_ID_INVALID`/`SIGNUP_TAX_ID_REQUIRED`, shown under the field; screen 04c shows the invalid case). It is saved to the billing account and is editable but not blankable on the Dados tab for BR tenants.
- **New `04g-signup-us-selected`** (UC-127 A7): US selected, CPF/CNPJ hidden, note that the full address is collected in the dashboard before the first charge; not reachable until M28 (documented non-goal).
- **Signup details.** `05` has a rate-limited "Reenviar e-mail" (60 s cosmetic cooldown; enforced by a plain burst throttle of 10 per minute per IP, M26-S25) and "Já confirmou? Entrar com Google"; `03c` offers "Entrar na conta existente" or discarding the unpaid trial; `04*` offers only "Brasil" (US only in `04g`, a non-goal until M28) with the hint "Define a moeda, o fuso padrão e o idioma"; `02b` is in Portuguese before the country is picked and says so.
- **Price tables (`02`, `02b`).** Same toggle (slice H / post-launch; not built by M26-S33); the header becomes "Preço anual", amounts switch to "/ano" with "equivale a .../mês" (the US page keeps its existing Portuguese UI copy).

**Prototype review (2026-12-09).** `02`/`02c`/`02d` are BR and monthly only (no country switch, no annual toggle); button rows are centred, side by side and of equal size on every screen; errors and notices follow the `BrandedFeedbackMessage` look (error and success only) and field messages the `BrandedFieldFeedback` look; `05` shows a success notice after a resend and does not print the email; `04f` does not claim that nothing was created. `03` and `03b` still draw the Turnstile widget, which is superseded: Turnstile lives on the form step only (M26-S33 decision R9).
