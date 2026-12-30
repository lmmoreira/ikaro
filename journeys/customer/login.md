# CUSTOMER — Login (UC-021 + UC-023)

**Actor(s):** CUSTOMER  
**Goal:** Customer authenticates with Google OAuth from a tenant's hotsite and lands on that tenant's hotsite in logged-in state; customers belonging to multiple tenants can switch tenant after login  
**UCs covered:** UC-021, UC-023  
**Status:** Reviewed

> **Scope change (2026-06-24, `M13-S14` discovery session):** the original design included a login-time tenant-selection screen (`/select-tenant`, UC-021 Case B) for a customer logging in via a generic, tenant-agnostic entry point. No such entry point exists in this product — every login starts from a specific tenant's hotsite, which always supplies the tenant slug directly. That branch (`handleMultiTenantLogin`'s 2+-tenant case, `POST /auth/token`) is unreachable from any shipped UI and was descoped permanently — see `docs/USE_CASES.md` UC-021. Multi-tenant customers are still fully supported via UC-023 (switch tenant after login), which is now part of this same flow/story.

## Flow

```mermaid
flowchart TD
    classDef existing fill:#e6ffe6,stroke:#3a3
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee
    classDef descoped fill:#f3f4f6,stroke:#9ca3af,stroke-dasharray: 2 2,color:#6b7280

    Hotsite["/{tenantSlug}<br/>Hotsite do estabelecimento"] -->|"Clica Entrar"| Login
    Hotsite -->|"Clica Agendar (já logado)"| Booking["/{tenantSlug}/booking<br/>Formulário de Agendamento"]

    Login["/{tenantSlug}/login<br/>Login do Cliente"] --> GoogleBtn(("Clica Entrar com Google<br/>GET /v1/auth/google?tenantSlug={slug}"))
    GoogleBtn --> Google["Google OAuth Consent"]
    Google --> Callback{"BFF /v1/auth/google/callback<br/>handleTenantLogin"}

    Callback -->|"UC-021 main flow<br/>find-or-create customer in tenant"| PhoneCheck{"phone and address set?"}
    Callback -->|"Falha de auth"| AuthError["/auth/error<br/>?reason=..."]
    %% Not enforced today: only tenant-not-found / no-tenant redirect here; a cancelled Google consent returns a 401 from the BFF callback (google-callback.guard.ts)
    SelectTenantDescoped["❌ DESCOPED: /select-tenant<br/>(handleMultiTenantLogin unreachable —<br/>no slug-less entry point exists)"]

    PhoneCheck -->|"Sim"| CustomerArea["/{tenantSlug}<br/>Hotsite, logado (HotsiteAuthBar)"]
    PhoneCheck -->|"Não — UC-021 A3"| PhoneCompletion["✅ prompt de telefone e endereço<br/>(InformationCompletionPrompt) — não dispensável"]
    PhoneCompletion --> PhoneSubmit(("PATCH /v1/customers/me<br/>{ name?, phone? (E.164), defaultAddress? }"))
    PhoneSubmit --> CustomerArea

    CustomerArea -->|"UC-023: Trocar empresa (avatar dropdown)"| SwitchPage["✅ /switch-tenant"]
    SwitchPage --> SwitchPost(("POST /v1/auth/switch-tenant<br/>{ targetTenantId }"))
    SwitchPost --> CustomerArea

    class Hotsite,Booking,Login,AuthError,PhoneCompletion,SwitchPage existing
    class SelectTenantDescoped descoped
```

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/{tenantSlug}` | hotsite pages | M12 | ✅ Existente |
| `/{tenantSlug}/booking` | `BookingForm` | M12-S07 | ✅ Existente |
| `/{tenantSlug}/login` | `LoginPage` | M13-S42 | ✅ Existente |
| `/auth/error` | `AuthErrorPage` | M13-S02/S42 | ✅ Existente (shared with staff) |
| ~~`/select-tenant`~~ | ~~`SelectTenantPage`~~ | — | ❌ Descoped — see scope-change note above |
| profile completion prompt | `InformationCompletionPrompt` (`apps/web/features/customer/components/`) | M13-S14 | ✅ Existente |
| `/switch-tenant` | `apps/web/app/switch-tenant/page.tsx` | M13-S14 (folded from original M13-S30) | ✅ Existente |
| `HotsiteAuthBar` "Trocar empresa" trigger | avatar dropdown item (`HotsiteAuthBarDropdown.tsx`, `apps/web/shells/hotsite/components/`) | M13-S14 | ✅ Existente |
| Customer-area "Trocar empresa" trigger | avatar dropdown item (`CustomerTopbar.tsx`, inside `CustomerShell`) | M13-S14 | ✅ Existente |

## BFF calls in this flow

| Call | When |
|---|---|
| `GET /v1/auth/google?tenantSlug={slug}` | Customer clicks "Entrar" from hotsite |
| `POST /internal/customers` | BFF callback (`handleTenantLogin`) — find or create customer for tenant |
| `PATCH /v1/customers/me { name?, phone?: string \| null, defaultAddress?: Address \| null }` | UC-021 A3 — phone + default-address collection (`InformationCompletionPrompt` shows while either is missing; every field is optional in the BFF schema and `phone`/`defaultAddress` are nullable, `customers.schemas.ts`; the prompt sends `phone` + `defaultAddress`, and reads the profile through the same-origin `/api/customers/me?slug=` proxy, not `bffClient`) |
| `GET /v1/customers/tenants` | UC-023 — list other tenants customer belongs to (includes the current tenant — the switch screen renders it as the non-clickable "Atual" card) |
| `POST /v1/auth/switch-tenant { targetTenantId }` | UC-023 — switch active tenant |

> Removed: `GET /v1/auth/google` (no slug), `GET /internal/customers/tenants?googleOAuthId=...`, `POST /v1/auth/token` — all only reachable via the now-descoped multi-tenant login branch.

## Open questions / gaps

- [x] **Customer area after login:** where does the customer land after successful login? — **Resolved.** Customer lands on `/{slug}` (hotsite, logged-in state); no separate customer dashboard follow-up story is needed, per `M13-DASHBOARD-FRONTEND.md`'s open-questions section.
- [x] **Phone completion placement (UC-021 A3):** is this a separate page or an inline modal/banner on the first screen after login? — **Resolved.** Implemented as a mandatory, non-dismissible inline bottom-sheet component (`M13-S14`) — no "skip" option, unlike the original draft.
- [x] **`/auth/error` shared route:** staff and customer auth failures both redirect to `/auth/error?reason=...`. — **Resolved.** One shared page (`apps/web/app/auth/error/page.tsx`), content driven by `?reason`. Already built (`M13-S02`/`M13-S42`).
- [x] **UC-023 trigger:** the "Trocar empresa" action lives somewhere in the customer area after login. Which component holds it? — **Resolved.** `HotsiteAuthBar`'s avatar dropdown (already shipped, `M13-S42`) — and, since `M13-S16` built `CustomerShell` (`apps/web/features/customer/components/CustomerShell.tsx`), also `CustomerTopbar`'s avatar dropdown inside the my-account shell (both exist today).
- [x] **Generic login entry (no tenantSlug):** is there a branded entry point for a slug-less login? — **Resolved: not needed for MVP.** No current product flow requires logging in without first knowing which tenant's hotsite you're on. The BFF's slug-less branch (`handleMultiTenantLogin`) and `/select-tenant` were descoped rather than built — see `docs/USE_CASES.md` UC-021. Revisit only if a tenant-agnostic entry point (e.g. a unified cross-tenant customer portal) is ever scoped as its own feature.

## Prototype

Folder: `customer/prototypes/login/`

| File | Screen | UC | Story | Status |
|---|---|---|---|---|
| `index.html` | Navigation hub | — | — | ✅ Criado (pre-dates the 2026-06-24 scope change — its Caso B section is no longer being built) |
| `00-hotsite.html` | Hotsite entry (redirect → shared/hotsite.html) | — | — | ✅ Criado |
| `00-login.html` | Customer login screen (redirect → shared/login.html) | UC-021 | M13-S42 | ✅ Criado — implemented |
| `00b-login-error.html` | Falha ao entrar (`/{slug}/login?error=`) — erro branded abaixo do botão Google, `role="alert"`. **Not enforced today:** no BFF path redirects to `/{slug}/login?error=`; a failed or cancelled Google consent ends on the BFF callback with a `401` (`apps/bff/src/features/auth/guards/google-callback.guard.ts`) | UC-021 | TD57-S16 | ✅ Criado — TD57-S16 |
| `01-select-tenant.html` | Selecionar estabelecimento (Caso B) | UC-021 Caso B | — | ❌ Descoped — not being built, see scope-change note above |
| `02-phone-completion.html` | Completar perfil — telefone e endereço (modal sobre o hotsite). **Redesenhado 2026-11-03 (TD57-S11)**: o protótipo antigo só pedia telefone; o componente entregue pede também o endereço padrão | UC-021 A3 | M13-S14 · TD57-S11 | ✅ Criado — copy from the real `auth.informationCompletion*` keys |
| `01b-error.html` | Auth error (no-tenant, email-mismatch) — only these two are drawn (this journey is the customer flow); the shared `AuthErrorPage` (`app/auth/error/page.tsx`) maps 7 reasons (`not-a-staff-member`, `staff-deactivated`, `email-mismatch`, `invite-not-found`, `account-linked-elsewhere`, `tenant-not-found`, `no-tenant`) plus a fallback, the staff ones drawn in `staff/prototypes/login/` | UC-021 A1 err | M13-S02/S42 | ✅ Criado — implemented |
| `01b-loading.html` | Carregando estabelecimentos (skeleton) — part of the descoped Caso B picker | UC-021 Caso B | — | ❌ Descoped — not being built (tagged DESCOPED in `index.html`; note the `01b` prefix is shared with the live `01b-error.html`) |
| `01c-fetch-error.html` | Erro ao carregar estabelecimentos — part of the descoped Caso B picker | UC-021 Caso B | — | ❌ Descoped — not being built (tagged DESCOPED in `index.html`) |
| `02b-validation-error.html` | Erro de validação no telefone — mensagem sob o campo (aria-invalid) | UC-021 A3 | M13-S14 · TD57-S11 | ✅ Criado — live, listed in `index.html` and `dev-notes.md` |
| `02c-address-error.html` | Endereço incompleto — contorno vermelho nos campos obrigatórios vazios (sem texto: não há chave i18n hoje) | UC-021 A3 | TD57-S11 | ✅ Done (TD57-S11) |
| `02d-submit-error.html` | Falha ao salvar — mensagem branded sob os campos, acima do botão | UC-021 A3 | TD57-S11 | ✅ Done (TD57-S11) |
| `dev-notes.md` | Implementation handoff | — | M13-S02/S42 | ✅ Criado (predates the scope change — its `/select-tenant`/generic-entry sections are superseded by this file) |

The switch-tenant feature (UC-023) reuses `customer/prototypes/minha-conta/05-trocar-empresa.html`, not a file in this folder.
