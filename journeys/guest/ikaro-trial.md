# GUEST — Teste Grátis da Ikaro (Self-Service Trial Signup)

**Actor(s):** GUEST (any visitor; no account yet)
**Goal:** A business owner opens Ikaro's own hotsite, reads what the platform offers and what it costs, signs in with Google, creates a tenant in a few fields and is told to check their email — without a human on Ikaro's side
**UCs covered:** UC-127 (visitor signs up for a trial), UC-128 (public prices and slug check); the call to action that starts the flow is configured by UC-131 (`manager/hotsite.md`); the optional first-run checklist after the first login is UC-129 (`manager/onboarding.md`)
**Status:** the BFF and backend half is built in M26 (S22 slug check, S23 prices, S24 signup session and tenant routes, S25 resend) and the public pages and Terms/Privacy hosting are built (M26-S33); the hotsite CTA is built too (S26 `TRIAL_SIGNUP_CTA` contract and owner-tenant restriction, S34 component and editor panel)

> Self-signup is the **default** way to create a tenant; the operator route (UC-024) is the exception path for exempt and partner tenants. The pages are served at `/ikaro-trial` and are **branded as the Ikaro tenant** (they take the platform-owner tenant's hotsite branding), so the prototype uses the shared hotsite look. They do not depend on the owner hotsite being published (`docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § The `/ikaro-trial` pages). This journey ends at the account-created page; what happens after the invitation email is `staff/login.md`.

## Flow

```mermaid
flowchart TD
    classDef existing fill:#e6ffe6,stroke:#3a3
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee

    Hotsite(["Visitor on Ikaro's hotsite"]) --> Cta["✅ Hotsite with the trial CTA<br/>(TRIAL_SIGNUP_CTA module) — 01-ikaro-hotsite-cta"]
    Cta -->|"Testar grátis"| Details["✅ /ikaro-trial — features and price table<br/>BR only (US switch not offered until M28) — 02-ikaro-trial-details-br, 02b-…-us"]
    Details -.->|"prices loading / failed"| PriceStates["✅ 02c-…-prices-loading, 02d-…-prices-error<br/>signup stays possible"]
    Details -->|"Começar teste grátis"| Google["✅ Google sign-in — 03-signup-google-step"]
    Form -.->|"Turnstile fails on submit"| TsFail["✅ 03b-signup-turnstile-failed (moves to the form step)"]
    Google -.->|"earlier trial of this Google account never paid"| Used["03c-signup-trial-already-used<br/>(sign in to the existing account and discard from Assinatura — UC-141)"]
    Google -.->|"Google email not verified"| Unverified["✅ /ikaro-trial/account-unverified — Google account unverified<br/>(built, M26-S33; no prototype screen)"]
    Google -->|"identity verified"| Form["✅ Business data form — 04-signup-form<br/>name, slug (live check), country, CPF/CNPJ (BR), terms"]
    Form -.->|"slug taken / invalid"| Slug["✅ 04b-signup-slug-taken, 04c-signup-validation-error"]
    Form -->|"submit"| Submitting["✅ 04d-signup-submitting"]
    Form -.->|"US selected"| US["❓ GAP: 04g-signup-us-selected<br/>(no CPF/CNPJ; not offered until M28)"]
    Submitting -.->|"429"| Rate["✅ 04e-signup-rate-limited"]
    Submitting -.->|"creation fails"| Fail["✅ 04f-signup-provision-failed"]
    Submitting -->|"201"| Welcome["✅ Account created — check your email — 05-welcome-trial-started"]
    Welcome -->|"invitation email → Google login"| Login["✅ /dashboard/login?tenantSlug=…<br/>(staff/login.md)"]

    class Login,Cta,Details,PriceStates,Google,TsFail,Used,Unverified,Form,Slug,Submitting,Rate,Fail,Welcome existing
    class US gap
```

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| Ikaro's own hotsite, section with the trial CTA | `TrialSignupCtaModule` (13th module type, platform-owner tenant only; the editor panel is `TrialSignupCtaConfigPanel`) | M26-S34 (contract and owner rule: M26-S26) | ✅ Built |
| `/ikaro-trial` — details and BR price table (Brasil only until M28; the US variant is a documented non-goal) | `IkaroTrialDetails`, `TrialPriceTable` (`features/billing/components/public/`) | M26-S33 (data: S23 prices) | ✅ Built |
| `/ikaro-trial/signup` — **both** the Google step and the business data form: the Google step renders until `GET /v1/public/signup/session` returns a session, then the form renders on the same route (Turnstile is verified only on the final submit) | `TrialGoogleStep`, `TrialSignupForm`, `SlugField`, `TrialAlreadyUsedNotice` | M26-S33 (data: S22 slug check, S24 session and signup) | ✅ Built |
| `/ikaro-trial/account-unverified` — the Google account's email is not verified (the signup callback redirects here and sets no cookie) | `GoogleAccountUnverifiedNotice` | M26-S33 | ✅ Built (no prototype screen) |
| `/ikaro-trial/account-created` — account created (`nextPath` returned by the `201`) | `AccountCreatedPage` | M26-S33 (data: S25 resend) | ✅ Built |
| `/ikaro-trial/terms`, `/ikaro-trial/privacy` — hosted Terms of Use and Privacy Policy for `?v=` or the current `termsVersion` (placeholder, `noindex` pages until the owner supplies the final texts; they gate launch in M26-S39) | static legal pages from `features/billing/legal/terms-texts.ts` | M26-S33 | ✅ Built |

## BFF calls (contract: `docs/API_CONTRACTS.md` § Billing — Public Signup API)

| Call | Used by |
|---|---|
| `GET /v1/public/billing/prices?country=` | details / price table (UC-128) |
| `GET /v1/public/signup/slug-availability?slug=` | the slug field, debounced (UC-128) |
| `GET /v1/public/signup/session` | after the Google callback: `{ email, name, trialAvailable, existingTenantSlug?, termsVersion }` — the form sends `termsVersion` back as `acceptedTermsVersion` (the web keeps no version constant) |
| `POST /v1/public/signup/tenant` | the submit (UC-127). Body `{ businessName, slug, countryCode, taxId?, acceptedTermsVersion?, turnstileToken }`; email and name come from the signup session, never the body. `201 { tenantSlug, nextPath }` sets the `signup_resend` cookie and clears `signup_session`. Errors: `409` `SIGNUP_TRIAL_NOT_AVAILABLE` / `SIGNUP_SLUG_TAKEN`, `422` the slug, tax-id, Terms and country codes, `400` `SIGNUP_TURNSTILE_FAILED`, `429` `SIGNUP_RATE_LIMITED` + `Retry-After` |
| `POST /v1/public/signup/resend` | "Reenviar e-mail" on the account-created page. No body; authenticated by the **resend credential cookie** issued at the signup `201` (signed, `typ`/`aud` `signup-resend`, bound to `{ tenantId, email }`, 30 minutes); without it a generic `401`. Response `200 { sent, ready }`; a plain burst throttle (`429 SIGNUP_RATE_LIMITED` + `Retry-After`; 10 per minute per IP, M26-S25); The "Já confirmou? Entrar com Google" block appears only when `ready` is true (M26-S25). The 60 s disabled button on `05` is a UI-only cosmetic cooldown, not the enforced limit |

## Open questions / gaps

- [x] **Routing mechanism:** the public URL `/ikaro-trial` is a rewrite to the owner tenant's `app/[slug]/…` tree so the pages get `--ba-*` branding; M26-S33 settles it as a runtime rewrite in `apps/web/proxy.ts` (`/ikaro-trial/*` to `/{PLATFORM_OWNER_TENANT_SLUG}/ikaro-trial/*`).
- [x] **CSP for Turnstile** on the `/ikaro-trial` pages (the same trap as the lead-form page — `docs/ENGINEERING_RULES_FRONTEND.md`); M26-S33 notes the `/ikaro-trial` tree is already a hotsite route, so `proxy.ts` already gives it the Turnstile CSP and a spec asserts it.
- [x] **Signup closed** (decided at M26-S24 discovery): there is no server-side switch and no "cadastro indisponível" screen. Ikaro disables the `TRIAL_SIGNUP_CTA` module in its own hotsite configuration and the CTA disappears.
- [x] **Signup session cookie** (decided at M26-S24 discovery): `signup_session` (`__Host-signup_session` in production), 30 minutes; `GET /v1/public/signup/session` without a valid cookie answers `401 AUTH_UNAUTHORIZED`, and the page sends the visitor back to the Google step. The unverified-Google-email page is `/ikaro-trial/account-unverified`, the form step `/ikaro-trial/signup`. `resend` when the first manager already exists answers `200 { sent: false, ready: true }` (M26-S25).
- [x] **Discard guidance on `03c`** (M27-S20): with the existing tenant of the same Google account the notice tells the manager to sign in, open Assinatura and choose "Descartar este teste" (`manager/prototypes/billing/10-discard-trial-confirm.html`); there is no deep link because the dashboard login has no return path.
- [x] **US variant** (decided at M26-S24 discovery): not offered until M28. The country list offers Brasil only, and a crafted US request is refused by Billing's reservation with `422 SIGNUP_COUNTRY_NOT_SUPPORTED`. The US screens (`02b`, `04g`) stay in the prototype as a documented non-goal.
- [x] **Slug suggestions (`04b`):** the "try another" suggestions are generated by the client (for example the typed slug plus a suffix) and each one is checked through the same availability call; the backend returns only the status (`available`/`taken`/`reserved`/`invalid`), never suggestions.
- [x] **Copy:** all strings have pt-BR and en entries (`hotsite.ikaroTrial`); the language of each page derives from the country the visitor picks.

## Prototype

Folder: `guest/prototypes/ikaro-trial/` — hub: `index.html`. The prototype was built inside the billing discovery and moved here as-is; the screens carry a "PROTOTYPE" header.

| File | Screen | UC | Status |
|---|---|---|---|
| `index.html` | Navigation hub + dry-run checklist | — | ✅ Built |
| `01-ikaro-hotsite-cta.html` | Ikaro's hotsite with the trial CTA | UC-131 / UC-127 | ✅ Built |
| `02-ikaro-trial-details-br.html` | Details and price table, Brazil | UC-127 / UC-128 | ✅ Built |
| `02b-ikaro-trial-details-us.html` | Details and price table, United States | UC-127 / UC-128 | ❓ Draft (not offered until M28) |
| `02c-ikaro-trial-prices-loading.html` | Prices loading (skeleton) | UC-128 A1 | ✅ Built |
| `02d-ikaro-trial-prices-error.html` | Prices failed to load (signup still possible) | UC-128 A1 | ✅ Built |
| `03-signup-google-step.html` | Google sign-in (known limitation: the draft still shows a Turnstile widget; canonical placement is the form step, M26-S33 rule R9) | UC-127 | ✅ Built |
| `03b-signup-turnstile-failed.html` | Turnstile failed (drawn on the Google step; in the product this is the failure state of the form step's widget, `400 SIGNUP_TURNSTILE_FAILED`) | UC-127 A2 | ✅ Built |
| `03c-signup-trial-already-used.html` | Trial already used by this Google account | UC-127 A3 | ✅ Built (M26-S33; discard guidance M27-S20) |
| `04-signup-form.html` | Business data form | UC-127 | ✅ Built |
| `04b-signup-slug-taken.html` | Slug taken, with suggestions | UC-127 A1 | ✅ Built |
| `04c-signup-validation-error.html` | Validation errors (whole form) | UC-127 A1 / A5 / A9 | ✅ Built |
| `04d-signup-submitting.html` | Creating the account | UC-127 | ✅ Built |
| `04e-signup-rate-limited.html` | Too many attempts | UC-127 A4 | ✅ Built |
| `04f-signup-provision-failed.html` | Tenant creation failed, nothing created | UC-127 A6 | ✅ Built |
| `04g-signup-us-selected.html` | Country United States selected (no CPF/CNPJ) | UC-127 A7 | ❓ Draft (not offered until M28) |
| `05-welcome-trial-started.html` | Account created — check your email (resend, sign in with Google) | UC-127 A10 | ✅ Built |
| `dev-notes.md` | Implementation handoff (moved as-is from the billing discovery; reshape at story discovery) | — | ✅ Built |

The hub links to `../book-a-service/01-service-selection.html` for the published hotsite look the owner tenant shares with every tenant.
