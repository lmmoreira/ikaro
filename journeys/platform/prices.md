# PLATFORM — Prices (list prices, adjustments and scheduled changes)

**Actor(s):** MANAGER of Ikaro's own tenant (`isPlatformOwner`)
**Goal:** See every list price with the next scheduled one, raise or lower prices (a percentage over a country, or one exact price on a date), add a price, and stop offering one, with the 40-day notice rule and the affected-tenant count shown before anything is applied.
**UCs covered:** UC-112 (operator maintains the list prices)
**Status:** Draft (no screen built; the three price routes and use cases are built, `M26-S38`; the owner-session routes, the guard and the screens are story `M26-S42`, discovery 2026-12-12)

> The rules (rounding, the 40-day notice, `previewHash`, `announced_at`, the per-tenant announcement email) are `docs/USE_CASES.md` UC-112 and `docs/API_CONTRACTS.md` § Billing — Provider Webhooks and Internal API; they are not restated here. Visibility rule: the same as `accounts.md` (owner's manager only, direct URL looks like a missing page).
>
> **Every change is a preview first.** The screens never apply a change straight from a form: "Ver prévia" calls the route with `dryRun=true` and shows the result; "Aplicar" sends the same body with `expectedPreviewHash` (percentage runs). Nothing is saved or sent by a preview.
>
> **Amounts** are drawn in reais for the BR list (HOTSITE 49,00 · BOOKING 109,00 · LOYALTY 29,00 · CHATBOT básico 39,00 / plus 79,00 · LEAD_FORM 19,00, the seed of M25-S04, monthly, tax-inclusive). A price in the US list is USD; a cycle other than monthly is refused until M30, so the cycle control is locked to "Mensal".

## Flow

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee

    Nav(["Sidebar 'Somente Ikaro' → Preços (owner's manager only)"]) --> List
    List["❓ GAP: /dashboard/platform/prices<br/>Preços — country tabs, current and next price per feature and plan (01), UC-112"]:::gap
    List -->|"loading / fetch error"| ListStates["01b / 01c"]:::gap
    ListStates --> List

    List -->|"Reajustar todos os preços"| Adjust["❓ GAP: Reajuste em % — country, percent, rounding, date, reason, exclusions (02)"]:::gap
    Adjust -->|"missing field"| AdjustInvalid["02b"]:::gap
    Adjust -->|"increase with < 40 days → 422"| AdjustNotice["02c"]:::gap
    Adjust -->|"nothing would change → 422"| AdjustUnchanged["02d"]:::gap
    Adjust -->|"Ver prévia (dryRun)"| Preview["❓ GAP: Prévia do reajuste — old → new, affected tenants, sample totals (03)"]:::gap
    Preview -->|"prices moved since the preview → 409"| BatchChanged["03b"]:::gap
    Preview -->|"Aplicar reajuste"| Applied["List + 'Reajuste agendado' (03d)"]:::gap

    List -->|"Agendar preço (row)"| Schedule["❓ GAP: Agendar um preço exato — amount, date, reason (04)"]:::gap
    Schedule -->|"Ver prévia (dryRun)"| SchedulePreview["04b"]:::gap
    Schedule -->|"increase with < 40 days → 422"| ScheduleNotice["04c"]:::gap
    SchedulePreview -->|"Agendar"| Scheduled["List + 'Preço agendado' (04d)"]:::gap

    List -->|"Novo preço"| Create["❓ GAP: Novo preço — feature, country, plan, amount (05)"]:::gap
    Create -->|"currency does not match the country → 422"| CreateCurrency["05b"]:::gap
    Create -->|"cycle other than monthly → 422"| CreateCycle["05c"]:::gap
    Create -->|"Criar"| Created["List + 'Preço criado' (05d)"]:::gap

    List -->|"Parar de oferecer (row)"| Unselect["❓ GAP: Parar de oferecer — selectable = false (06)"]:::gap
    Unselect -->|"confirm"| Unselected["List + 'Preço desativado para novas contratações' (06b)"]:::gap
```

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/dashboard/platform/prices` | `PlatformPricesPage`, `PriceRow` | M26-S42 | ❓ GAP |
| `/dashboard/platform/prices/adjust` (form, preview) | `PriceAdjustForm`, `PriceAdjustPreview` | M26-S42 | ❓ GAP |
| `/dashboard/platform/prices/[featureKey]/[countryCode]/[tier]/schedule` | `PriceScheduleForm` | M26-S42 | ❓ GAP |
| `/dashboard/platform/prices/new` | `PriceCreateForm` | M26-S42 | ❓ GAP |
| `PUT /internal/billing/feature-prices`, `POST …/adjust`, `POST …/{featureKey}/{countryCode}/{tier}/versions` | `internal-billing-prices-admin.controller.ts` | M26-S38 | ✅ Built (backend) |

## Decided at M26-S42 discovery (2026-12-12)

- **Guard.** Same owner-session controller as `accounts.md` (`PlatformOwnerGuard`, 404 for a non-owner); the three price routes are fronted one-to-one under `/v1/billing/operator/prices*`, with S38's `dryRun` and `expectedPreviewHash` contract unchanged.
- **The price list read.** A new `ListOperatorPricesUseCase` (every price of a country, offered or not, with its pending version): `ListSelectablePricesUseCase` and `GetFeaturePriceAtUseCase` return neither a non-offered price nor the pending version.
- **Rounding.** `roundToMinor` defaults to R$ 0,01 (the exact percentage); R$ 0,10 and R$ 1,00 (whole reais) are options. A price that rounds to its current amount is left out of a percentage run and listed as unchanged in the preview.
- **No tenant ceiling.** The fan-out has none (M26-S38), so the "too many tenants" screen (`03c`) is gone.
- **Sample tenant names** in the preview are enriched in the backend with the same batched Platform read as the accounts list (`sampleTenantTotals` carries only `tenantId`).

## Open questions / gaps

- [ ] **UC text.** UC-112 names only "Operator"; M26-S42 adds the dashboard alternative to `docs/USE_CASES.md`.
- [ ] **Which tenants are affected.** The preview returns a count and sample totals; the list of affected tenants is not in the contract and is not drawn.
- [ ] **No edit or delete of a pending version.** A pending version is replaced by scheduling another for the same date (supersession, UC-112 A5); the screen draws no "cancelar agendamento" because the contract has none. Raise it if the product wants one.
- [ ] **"Oferecer de novo".** Turning an offered flag back on is not drawn and not built in M26-S42.
