# Dev Notes — PLATFORM: Prices (list prices, adjustments and scheduled changes)

## Overview
The second "Somente Ikaro" page: the owner's manager sees every list price with the next scheduled one, raises or lowers prices by a percentage over a country or by one exact price on a date, adds a price, and stops offering one. **Every change is a preview first** (`dryRun=true`), then an apply that carries the preview's hash. Journey: `platform/prices.md`. Story: `M26-S42` (discovery 2026-12-12), which fronts the three use cases of `M26-S38` (built) through owner-session routes. Rules (rounding, the 40-day notice, `previewHash`, `announced_at`, the one email per affected tenant): `docs/USE_CASES.md` UC-112 and `docs/API_CONTRACTS.md` § Billing — Provider Webhooks and Internal API; none is restated here.

Everything in code is English; Portuguese is only the visible copy.

## File map

| File | Status | Action |
|---|---|---|
| `apps/web/shells/dashboard/model/dashboard-nav.ts` | ✅ EXISTS | Same entry as `accounts/dev-notes.md` (the "Preços" item of the `platform` group) |
| `apps/web/app/dashboard/platform/prices/page.tsx` | ✅ EXISTS | Created: thin, renders `PlatformPricesPage` |
| `apps/web/app/dashboard/platform/prices/{adjust,new}/page.tsx` | ✅ EXISTS | Created: thin; `adjust` renders the form and, after "Ver prévia", the preview in the same route |
| `apps/web/app/dashboard/platform/prices/[featureKey]/[countryCode]/[tier]/{schedule,unselect}/page.tsx` | ✅ EXISTS | Created: thin |
| `apps/web/features/billing/components/operator/prices/PlatformPricesPage.tsx`, `PriceRow.tsx` (+ `.spec.tsx`; the country tabs are `FilterChip`s in the page, no `PriceCountryTabs`) | ✅ EXISTS | Created |
| `…/prices/PriceAdjustForm.tsx`, `PriceAdjustPreview.tsx`, `PriceScheduleForm.tsx`, `PriceCreateForm.tsx`, `PriceUnselectConfirm.tsx` (+ `.spec.tsx`) | ✅ EXISTS | Created |
| `apps/web/features/billing/api/operator.ts`, `hooks/useOperatorPrices.ts`, `model/price-change.ts` | ✅ EXISTS | Created: fetchers, the rounding display helper, the 40-day minimum date |
| `apps/bff/src/features/billing/billing-operator.controller.ts` (+ schemas; no mapper file) | ✅ EXISTS | Same controller as `accounts` (one operator controller for both pages) |
| `apps/backend/src/contexts/billing/infrastructure/controllers/internal-billing-prices-admin.controller.ts` | ✅ Built (M26-S38) | Key-guarded only (`InternalApiGuard` + `PlatformAdminGuard`) and unchanged; S42 adds `billing-owner-operator.controller.ts` (`ManagerRoleGuard` + `PlatformOwnerGuard`) calling the same use cases |
| `packages/i18n/locales/{pt-BR,en}/web.json` | ✅ EXISTS | Keys added, both locales |

## Screen 1 — Preços list (`PlatformPricesPage`) — `01-prices-list.html`

**BFF call (read: new `ListOperatorPricesUseCase`, backend `GET /billing/operator/prices?countryCode=`):**
```
GET /v1/billing/operator/prices?countryCode=BR
  Response: { countryCode, currency,
              items: [{ featureKey, tier, cycle, currency, amountMinor, selectable,
                        upcoming: { amountMinor, effectiveFrom, announcedAt } | null }] }
```
**Topbar badge:** the screens that act on one price (schedule, schedule preview, stop offering) show its situation in the topbar (`Oferecido`). The list, the bulk adjust and its preview, and create have none.

The country tabs are the same rounded filter chips as the accounts list, in the header of the list card, the rows are the same avatar rows as `manager/prototypes/resources/01-resources-list.html`, and "+ Novo preço" is the topbar button on desktop and the floating `+` on mobile, as on that page. Country is a tab, never a currency switch inside one list. Amounts are minor units; the page formats them (`R$ 49,00`). Seeded BR monthly list (M25-S04): HOTSITE 4900 · BOOKING 10900 · LOYALTY 2900 · CHATBOT BASIC 3900 / PLUS 7900 · LEAD_FORM 1900. The "Próximo preço" column is the pending version (amount, date); the "Oferecido / Não oferecido a novos" chip is `selectable`.
Action pane: **Reajustar todos os preços** (primary), **Novo preço** (secondary). Row actions: **Agendar preço**, **Parar de oferecer**.
**States:** loading (`01b`) · fetch error (`01c`) · loaded. After any change the list shows a success `FeedbackMessage` above it, as `TeamListPage` does after an invite (decided at M26-S42 discovery).

## Screen 2 — Reajustar todos os preços (`PriceAdjustForm`) — `02`, `02b`, `02c`, `02d`

```
POST /v1/billing/operator/prices/adjust?dryRun=true
  Body: { countryCode, percent, roundToMinor, effectiveFrom, reason,
          cycles?: ['MONTHLY'], exclude?: [{ featureKey, tier }] }
  200: { batchPreview: [{ featureKey, tier, cycle, oldAmountMinor, newAmountMinor }],
         unchanged: [{ featureKey, tier, cycle, amountMinor }],
         affectedTenants, sampleTenantTotals: [{ tenantId, oldTotalMinor, newTotalMinor }],
         minNoticeDays, effectiveFrom, previewHash }
  422 BILLING_PRICE_NOTICE_TOO_SHORT | 422 BILLING_PRICE_UNCHANGED
      | 422 BILLING_CYCLE_NOT_AVAILABLE | 422 BILLING_PRICE_CURRENCY_MISMATCH
```
**Validation:**

| Field | Rule | Error message |
|---|---|---|
| `percent` | required, number, negative = decrease | "Informe a porcentagem." |
| `roundToMinor` | one of R$ 0,01 (default 1: the exact percentage to the cent), R$ 0,10, R$ 1,00 (100: whole reais). Decided at M26-S38 discovery; the screens draw R$ 0,01 selected, and `02d` the R$ 1,00 case that leaves every price unchanged. A price that rounds to its current amount is left out of the batch and listed as unchanged in the preview | — |
| `effectiveFrom` | required; for an increase, at least 40 days from today (30 notice + 10 issue lead: `PRICE_CHANGE_MIN_NOTICE_DAYS`, which M26-S38 adds, and `CHARGE_ISSUE_LEAD_DAYS`, already in `billing-constants.ts`); a decrease needs only a future date | "Informe a data." / `02c` copy |
| `reason` | required, 1–500 characters | "Informe o motivo." |
| cycle | locked to Mensal (annual is refused until M30) | — |
| `exclude` | optional list of feature × plan pairs | — |

The minimum date shown in the hint is computed on the client for display only; the server decides (`422`). `02b` draws the whole form with every invalid field outlined (per `journeys/README.md`: never only the errored section).

## Screen 3 — Prévia do reajuste (`PriceAdjustPreview`) — `03`, `03b`, `03d`
The dry-run answer: the old → new table, the number of affected tenants and sample totals. "Aplicar reajuste" re-sends the same body **without** `dryRun` and with `expectedPreviewHash`:
```
POST /v1/billing/operator/prices/adjust
  Body: { …same…, expectedPreviewHash }
  201: { batchId, versions, affectedTenants, announced }
  409 BILLING_PRICE_BATCH_CHANGED        → 03b: prices moved since the preview; nothing applied; regenerate
  (no tenant ceiling: M26-S38 decided at discovery that the fan-out has none, so the former "too many tenants"
   screen and PRICE_ANNOUNCE_MAX_TENANTS no longer exist)
```
The preview states plainly that nothing was saved or sent. Sample tenant names are enriched in the backend (the contract returns only `tenantId`), with the same batched Platform read as the accounts list. The drawn amounts are the exact +10% to the cent (R$ 49,00 → 53,90 …).

## Screen 4 — Agendar preço (`PriceScheduleForm`) — `04`, `04b`, `04c`, `04d`
```
POST /v1/billing/operator/prices/:featureKey/:countryCode/:tier/versions?dryRun=true
  Body: { amountMinor, effectiveFrom, reason }
  200: { affectedTenants, currency, oldAmountMinor, newAmountMinor, minNoticeDays, effectiveFrom }
  without dryRun: 201 { versionId, affectedTenants, announced }
  422 BILLING_PRICE_NOTICE_TOO_SHORT | 422 BILLING_PRICE_UNCHANGED
```
Scheduling for a date that already has a pending version replaces it (UC-112 A5); there is no cancel of a pending version in the contract.

## Screen 5 — Novo preço (`PriceCreateForm`) — `05`, `05b`, `05c`, `05d`
`PUT /v1/billing/operator/prices { featureKey, countryCode, tier, cycle, amountMinor, currency, reason }`. The body cannot carry `selectable` (a `selectable: false` body means "hide"), so a created price is offered at once and the form has no "offered" switch. The chatbot has two plans (Básico, Plus), every other feature one (Padrão). The country and currency are chosen as a pair (the form offers only the matching currency); `05b` and `05c` draw the two `422` answers that remain reachable by a stale form or a direct call. No dry run: a new price touches no existing subscription.

## Screen 6 — Parar de oferecer (`PriceUnselectConfirm`) — `06`, `06b`
`PUT … { featureKey, countryCode, tier, cycle, reason }` with `selectable: false` added by the web client (`hideOperatorPrice`). The reason is required and is recorded in the audit trail. Existing subscribers keep renewing the price (UC-112 A2); only new selections are blocked. Turning it back on is not built and not drawn in M26-S42.

## Known limitations
- **No cancel of a scheduled price** (`01-prices-list.html`, "Próximo preço"): the contract has no operation for it; the only way to change a pending version is to schedule another for the same date.
- **No list of the affected tenants** (`03-adjust-preview.html`): the preview returns a count and sample totals only.
- **US prices are not drawn** beyond the country tab: the same screens apply with USD amounts; the screens draw BR only.

## Open questions
- UC-112 needs the dashboard alternative added (done by M26-S42 in `docs/USE_CASES.md`).
- "Oferecer de novo" for an unselected price: not drawn, not built in M26-S42.
