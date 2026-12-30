# MANAGER — Assinatura (Billing, Plan & Payment)

**Actor(s):** MANAGER
**Goal:** See what the tenant pays Ikaro and why, pay an open charge in one click, keep the billing identity valid, choose the plan for the next paid period, cancel or reactivate — all self-service, without contacting Ikaro
**UCs covered:** UC-117 (billing page), UC-118 (billing identity), UC-119 (pay an open charge), UC-130 (trial banner and first charge), UC-133 (cancel), UC-134 (reactivate), UC-136 (change plan), UC-125 (locked features: upsell to the Plano tab); UC-135 (Pix Automático), UC-143 (automatic card collection, slice F2), UC-144 (billing cycle, slice H), UC-145 (annual add-on, slice H)
**Status:** Manager web screens: the page shell, the Resumo and Cobranças tabs shipped in M26-S27 and "Pagar agora" (the payment link, the return and the wait for the confirmation) in M26-S28, the Dados de cobrança tab in M26-S29, the Plano tab with the buy actions of the locked-feature screens in M26-S30, and the cancel confirmation page with "Reativar assinatura" and the Resumo's scheduled-cancel state in M26-S31, and the dashboard banner, the suspended manager's redirect to this page and the disabled navigation in M26-S32; the BFF/backend half is shipped (`GET /v1/billing/access` since M25-S13; M26-S14–S20: summary, charges, identity GET/PUT, plan GET, `plan/preview`, `PUT plan`, `plan/confirm`, `charges/:id/payment-link`, `payment-return`, `cancel`, `reactivate`). (S22–S26 are the self-signup stories, not manager screens.) Every billing screen is built except the Cobrança automática tab, a deferred "Em breve" preview (`AutoBillingComingSoon`); the locked-feature screens (`03`, `03b`) and the manager suspended notice shipped earlier, in M25-S29 (M26-S32 now links it to the billing page, and no redirect points to it any more), and M26-S30 added the buy actions to the locked-feature screens.

> Promoted from `docs/discovery/tenant-billing/` via `/discovery-to-milestone`. The permanent *why* (research, decisions, operating model) stays in `docs/discovery/tenant-billing/tenant-billing.md`. The prototype is **illustrative**: prices, dates, tier names and the Ikaro URL are invented (fictional tenants Lavacar BeloAuto — BR — and Sunrise Auto Spa — US). Where a screen and the docs differ, the docs win. The other billing screens — locked features and the suspended experience of staff, customers and the public hotsite (UC-120–UC-125), the self-signup flow (UC-127–UC-131) and the discard / purge screens (UC-132, UC-141, UC-142) — are promoted with their own journeys: locked features (`03`, `03b`) and the discard page (`10`) are in this folder; the staff, customer, public-hotsite and signup screens are in `staff/prototypes/login`, `customer/prototypes/minha-conta`, `guest/prototypes/unpublished-hotsite` and `guest/prototypes/ikaro-trial`.
>
> **Retention copy:** use "Seus dados são mantidos por pelo menos 90 dias (180 se já houve pagamento); depois dessa data (a partir de {data mais cedo possível}) podem ser apagados. Antes da exclusão automática, enviamos um aviso por e-mail."; `summary.purgeAt` is always the earliest possible date. A page that has `purgeAt` (the suspended ones) states the exact number from `summary.hasEverPaid` (180 if true, 90 if false); the cancel pages have no `purgeAt` and keep the generic sentence. "Falar com a gente" links to the platform-owner tenant's hotsite booking page.

## Flow

```mermaid
flowchart TD
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee
    classDef deferred stroke:#888,stroke-dasharray: 2 4,fill:#eee

    Banner["SubscriptionBanner on every dashboard page but this section, built M26-S32<br/>trial / past due / address missing (UC-130), a small x hides it until reload"] -->|"Confirmar plano / Pagar agora"| Billing
    Nav(["Sidebar: Assinatura (manager only), built M26-S27"]) --> Billing
    Locked["locked feature — Configurações Chatbot / direct URL (03, 03b), built M25-S29, buy actions added M26-S30<br/>settings preserved (UC-125)"] -.->|"Contratar este recurso"| Plan
    Billing["/dashboard/billing<br/>Assinatura — tabs: Resumo · Plano · Cobranças · Dados · Automática (UC-117); shell, Resumo and Cobranças built M26-S27"]

    Billing -->|"Pagar agora (UC-119)"| Hosted(("Provider-hosted payment page"))
    Hosted -->|"returns: payment-return, polls ~60 s"| Pending["Resumo — aguardando a confirmação do pagamento (01i)"]
    Pending -->|"webhook / refresh confirms"| Billing
    Pending -->|"polling window ends (5 s for ~60 s), still unconfirmed"| Failed["Resumo — 'ainda processando' + Tentar pagar novamente + atualizar manualmente (01o is folded into this state, M26-S28)"]
    Failed -->|"Tentar pagar novamente"| Hosted
    Billing -->|"price change scheduled"| PriceNotice["Resumo/Plano — aviso de mudança de preço (01k)"]
    PriceNotice --> Billing
    Billing -->|"exempt tenant"| Exempt["toda aba — só o aviso de conta isenta, sem painel de ações (01l)"]
    Billing -->|"link expired"| Expired["Resumo — link expirado, gerar novo (01j)"]
    Expired --> Hosted

    Billing -->|"Dados de cobrança (UC-118)"| Identity["Dados tab — country-driven form (02), built M26-S29"]
    Identity -->|"invalid"| IdentityErr["Field errors (02b)"]
    IdentityErr --> Identity
    Identity -->|"save"| Billing

    Billing -->|"Plano (UC-136)"| Plan["Plano tab — next-period selection + preview (08), built M26-S30"]
    Plan -->|"dependency unmet / BOOKING in use"| PlanErr["Selection rejected (08c, 08i)"]
    PlanErr --> Plan
    Plan -->|"trial: Confirmar plano"| Billing
    Plan -->|"save"| Billing

    Billing -->|"Cancelar assinatura (UC-133)"| CancelConfirm["Separate confirmation page (06), built M26-S31"]
    CancelConfirm -->|"ACTIVE or paid trial"| Scheduled["Cancelada — acesso até dd/mm (06b)"]
    CancelConfirm -->|"unpaid trial: immediate (06d) · PAST_DUE: immediate (06f)"| Suspended["Conta suspensa por cancelamento — única página acessível (01e)"]
    CancelConfirm -->|"paid trial: effective at the end of the first paid period (06e)"| Scheduled
    NonPayment["Conta suspensa por falta de pagamento (01d; payment reversed 01m, by Ikaro 01n)"] -->|"Pagar agora: one-month recovery charge (UC-119)"| Hosted
    Scheduled -->|"Reativar assinatura (UC-134), only before the cancel date (after it the undo is refused with 409 until the status sweep suspends the account, then the recovery charge applies, UC-134 A7)"| Billing
    Suspended -->|"Reativar assinatura: recovery charge (UC-134)"| Hosted

    Billing -->|"Descartar este teste (never paid, UC-141)"| Discard["Discard confirmation — type the slug (10; 10b submitting, 10c mismatch, 10d refused, 10e error)"]
    Discard -->|"200 purgeAt: suspended, erased 24 h later"| Discarding["Descartando… (10f)"]
    Discard -->|"confirm"| Erased(("Tenant erased, slug and trial freed"))

    Billing -.->|"deferred slices"| Deferred["Deferred: Cobrança automática — Pix Automático / card (UC-135, UC-143; 07*) · Ciclo anual e add-on (UC-144, UC-145; 01q, 11, 12, 13)"]:::deferred
```

> The flow above is the main path. The screens table under "Prototype" is the full list; screens not drawn as nodes: trial cancel variants `06d` (immediate, trial never paid, ends in `01e`), `06f` (immediate, `PAST_DUE`, ends in `01e`) and `06e` (first invoice paid, ends in `06b`), `01m`/`01n` (other suspension reasons), the `08*` Plano variants and the `11`–`13`/`01q` annual screens. Suspension routing: `01d` is non-payment (`NON_PAYMENT`), `01e` is cancellation (`CANCELED`, reached from the cancel page `06`/`06d`/`06f`).

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/dashboard/billing` (tabs, `?tab=`) | `BillingPage`, `BillingTabs`, `BillingSummaryTab` (Resumo), `BillingPlanTab` (Plano; `PlanFeatureRow`, `PlanTierSelect`), `BillingChargesTab` (Cobranças), `BillingIdentityTab` (Dados de cobrança; `BillingIdentityForm`), `BillingActionPane`; `AutoBillingComingSoon` (the deferred "Em breve" preview of Cobrança automática). Names follow the `dev-notes.md` File map and `plan/M26` § M26-S27, which win over the prototype-era `ResumoTab`/`PlanoTab`/`CobrancasTab`/`DadosCobrancaTab` | M26-S27 (shell, Resumo, Cobranças), S28 (Pagar agora), S29 (Dados), S30 (Plano); Cobrança automática is a deferred preview | ✅ Built in M26-S27: shell, Resumo, Cobranças; in M26-S28: Pagar agora, the return and the wait; in M26-S29: Dados (`BillingIdentityTab`, `BillingIdentityForm`, `BillingAddressFields`, `AddressRequiredNotice`). Plano (S30): `BillingPlanTab` with its rows, the changes card, the trial prompt and the removal notice. |
| `/dashboard/billing/cancel` — cancel confirmation (a separate page: `app/dashboard/billing/cancel/page.tsx`; S27 hides `BottomNav` there and the suspended-redirect helper skips it) | `CancelSubscriptionPage` (prototype name `CancelSubscriptionConfirm`; the outcomes are the Resumo's own states and "Reativar assinatura" is a Resumo pane button, so there is no `CancelOutcome` or `ReactivateAction` component) | M26-S31 | ✅ Built (M26-S31) |
| A feature the tenant has not bought (its settings section, or its route opened by URL) | `FeatureGate` locked state (settings section) and `LockedFeaturePage` (route opened by URL) (HTTP 200 with the explanation; the API answers `BILLING_FEATURE_NOT_ENTITLED`, 403, M25-S16; the "Contratar este recurso" action is added by M26) | M25-S29 | ✅ Done |
| `/dashboard/billing/discard` — Descartar este teste (a separate page: `app/dashboard/billing/discard/page.tsx`) | `DiscardTrialPage` | M27-S20 | ✅ Built (M27-S20) |
| Every `/dashboard/**` section but billing | `SubscriptionBanner` (manager-only; trial, past due, address missing; dismissible until reload) mounted once in `DashboardShell`, `DismissedBannersProvider` in `app/dashboard/layout.tsx` | M26-S32 | ✅ Done (M26-S32) |
| A suspended manager's navigation | The redirect to `/dashboard/billing` (`suspended-redirect.ts`) and every nav entry but "Assinatura" disabled (`ShellNavLink` `disabled`, no `href`); `ManagerSuspendedNotice` links here | M26-S32 | ✅ Done (M26-S32) |
| `dashboard-nav.ts` (`DASHBOARD_NAV`) | One manager-only "Assinatura" entry; `Sidebar`/`MoreSheet` render it with no edit, no bottom tab | M26-S27 ✅ Done (M26-S27) |

## BFF calls in this flow

| Call | When | Roles |
|---|---|---|
| `GET /v1/billing/summary`, `GET /v1/billing/charges` | Open the page / Cobranças tab (BFF shipped, M26-S14) | MANAGER |
| `GET` / `PUT /v1/billing/identity` | Dados tab (BFF shipped, M26-S16) | MANAGER |
| `POST /v1/billing/charges/{chargeId}/payment-link`, `…/payment-return` | Pagar agora / return from the hosted page (BFF shipped, M26-S15) | MANAGER |
| `GET /v1/billing/plan`, `POST /plan/preview`, `PUT /plan`, `POST /plan/confirm` | Plano tab (BFF shipped, M26-S17, S19b). The web never calls `POST /plan/confirm`: confirming goes through `PUT /plan` | MANAGER |
| `POST /v1/billing/cancel`, `POST /v1/billing/reactivate` | Cancel page / Reativar assinatura (BFF shipped, M26-S20) | MANAGER |
| `GET /v1/billing/access` | Every `/dashboard/**` request (feature entitlement and suspension routing, fetched first in `loadDashboardShellContext`, not `app/dashboard/layout.tsx`; UC-125, UC-121). A suspended manager is redirected to `/dashboard/billing` (M26-S32); suspended staff to `/dashboard/suspended` | any authenticated role |
| `POST /v1/billing/discard` *(built, M27-S16b; the page, M27-S20)* | Descartar este teste (`10`); the pane button renders only while `canDiscard` is true | MANAGER |
| `POST` / `DELETE /v1/billing/auto-billing` *(deferred, not yet built)* | Cobrança automática tab | MANAGER |

UC-124 (Billing Emails to the Manager) has no screen of its own: the emails are Notification templates, not screens, and their links lead back to this page (`/dashboard/billing`).

Full shapes: `docs/API_CONTRACTS.md` § Billing — Manager API (BFF, role MANAGER). A manager of a `SUSPENDED` tenant can reach only these routes (plus access, logout and tenant switch).

## Prototype

Folder: `manager/prototypes/billing/` — relocated from `docs/discovery/tenant-billing/prototype/manager-*.html` (the `manager-` prefix was dropped; letter variants are unchanged). There is no `01p` file: the letter was never used, and there is no `05`: it was the hotsite CTA panel, now `manager/prototypes/hotsite/01g`/`01h`. 57 screens:

| Files | Screens | UC | Status |
|---|---|---|---|
| `01-billing-active`, `01b`–`01e`, `01h`, `01k`, `01l`, `01m`, `01n`, `01r`, `01s` | Resumo by state: ACTIVE (with the open invoice, `01-billing-active`; with nothing open, the common case, `01s`), trial (not confirmed, `01b`; confirmed with the first invoice not issued yet, `01r`), past due, suspended (non-payment / cancelled / payment reversed / by Ikaro), trial with the first invoice issued, price-change notice, exempt | UC-117, UC-119, UC-130, UC-134 ✅ Built (M26-S27): every Resumo layout; ✅ Built (M26-S28): the Pagar agora, Gerar novo link and Tentar pagar novamente buttons; the Reativar button is S31 |
| `01f`, `01g`, `01i`, `01j`, `01o` | Loading, load error, waiting for the payment confirmation, link expired, payment not confirmed (`01o`: not a distinct state — M26-S28 folds it into the "ainda processando" state after the polling window) | UC-117, UC-119 ✅ Built (M26-S27): loading, error and the pending and expired layouts; ✅ Built (M26-S28): the buttons, the return call and the polling |
| `02`, `02b`, `02c`, `02d`, `02e`, `02f` | Dados de cobrança: BR, validation errors, US, saved, US / BR address required | UC-118 | ✅ Built (M26-S29): the validation and the save result are pane messages (`02b`, `02d`), and the address-required screens are the notice on the Dados tab and on the Resumo (`02e`, `02f`) |
| `03`, `03b` | Locked feature: Configurações → Chatbot not contracted (padlocked nav entries, "Contratar este recurso" → `08`), and a locked route opened by URL (built in M25-S29 without the buy actions; M26-S30 added "Contratar este recurso", "Ver minha assinatura" and "Falar com a gente", manager only) | UC-125 | ✅ Done (M25-S29, buy actions M26-S30) |
| `04`, `04b` | Agenda with the trial banner / the past-due banner | UC-130 | ✅ Built (M26-S32); the confirmed-trial, invoice-open, trial-ended and dismiss states are specified, not drawn |
| `06`, `06b`–`06f` | Cancel: confirm, scheduled, error, immediate (trial with nothing paid, `06d`), trial with the first invoice paid, immediate (past due, `06f`) | UC-133 | ✅ Built (M26-S31) |
| `07`, `07b`–`07d` | Cobrança automática (preview only, "prévia – ainda não disponível"): activate, active, pending, error | UC-135 | ❓ Deferred |
| `08`, `08b`–`08i`, `09` | Plano: edit with preview, trial review, dependency error, saved, editable suspended plan before paying (08e, UC-136 A14) and read-only (past due, operator suspension), scheduled changes, save error, BOOKING in use, trial "Confirme seu plano" | UC-136, UC-130 | ✅ Done (M26-S30) |
| `10`, `10b`–`10f` | Discard a never-paid tenant: what is erased and kept, irreversible, blocked at once and erased 24 hours later, type the slug to confirm (`10`); submitting (`10b`); slug mismatch, 400 (`10c`); refused, `409 BILLING_DISCARD_NOT_ALLOWED` (`10d`); error, nothing erased (`10e`); "Descartando…" after the `200` with `purgeAt` (`10f`) | UC-141 | ✅ Built (M27-S20); states drawn 2026-12-14 |
| `11`, `12`, `13`, `01q` | Annual subscription (slice H): summary, mid-year add-on, cancel, suspended recovery | UC-144, UC-145, UC-133, UC-134 | ❓ Deferred |

No screen of the Billing promotion stays in `docs/discovery/tenant-billing/prototype/` (which now holds only an index and the discovery dev-notes). The hotsite trial CTA panel is in `manager/prototypes/hotsite/01g`/`01h`, the public signup screens are in `guest/prototypes/ikaro-trial/`, and flows that cross over are linked by relative path.

**Action pane pattern (every Resumo screen, owner decision 2026-12-01).** Every action of the page is a button in the action pane (desktop, sticky aside) or the stacked action bar (mobile); there are no loose text links for actions. In this order: the single filled primary (`btn-primary`, one per tab: "Pagar agora", "Confirmar plano", "Reativar assinatura"…), then the secondary buttons (`btn-secondary`, outlined): "Falar com a gente" and, only once the payment-confirmation polling window has ended, "Atualizar agora" (before that the page refreshes itself every 5 s, so a manual refresh adds nothing), then the destructive buttons (`btn-secondary danger` in the prototypes, outlined red, never filled): "Cancelar assinatura" and, where the state allows it, "Descartar este teste". No arrows in the labels. There is no "Ver plano" button (owner decision 2026-12-03: the Plano tab is one click away in the tab bar, so the shortcut only repeated it; the only plan action in the pane is the "Confirmar plano" primary of an unconfirmed trial, which opens that tab). The inline "Alterar plano" / "Ver plano" / "Confirmar plano" links inside the content are gone; the only inline links left are the status-row links that switch tab (Cobrança automática). The same rule holds in the real app: `Button` variants `default`, `outline` and `destructive-outline`.

**Cancel confirmation pages (`06`, `06c`, `06d`, `06e`, `06f`; aligned to the TD75 pane rules, 2026-12-08).** The page is **one card** (the question as its `text-sm font-semibold` heading, the subtitle, then the three blocks "Quando termina", "Reembolso" and "E os seus dados?" separated by a hairline) level with the pane's card, like `DeactivateConfirmPage`; there is no loose heading on the page background. The pane holds **two buttons and nothing else**: the filled red **"Cancelar assinatura"** (the commit action of a confirmation page, the same filled `destructive` variant `DeactivateConfirmPage` uses; the *outlined* red button is only the entry button in the Resumo pane) and **"Voltar"** (the primary is itself a cancellation, so the secondary is never "Cancelar"). No "Dúvidas? Falar com a gente" line: a caption is not allowed in a pane, and the "Falar com a gente" button does not exist until the platform-owner slug is configured (S33). A failure keeps the primary named "Cancelar assinatura" and shows the error card **under the buttons** in the pane (on mobile above them in the bar); the manager retries with the same button. On mobile the bar is the fixed stacked bar, the red button first, and the bottom navigation is not shown on this page (S27). The wording is chosen by status **before** the click: `06` ACTIVE, `06e` trial with the first invoice paid, `06d` trial with nothing paid, `06f` `PAST_DUE` or an ACTIVE subscription whose paid period already ended (its copy is "não há período pago em andamento", true for both); no page says "no teste… em atraso…" side by side. No cancel page links to "descartar o teste"; the discard page links back to "Cancelar assinatura" only on its refusal screen.

## Open questions / gaps

- [x] Each M26 story (S27-S32 manager, S33/S34 guest and hotsite CTA) went through `/story-discovery` and shipped.
- [x] `dev-notes.md` was moved as-is from the discovery; the `journeys/README.md` template's **File map** table is now added (apps/web path / status / action, from `plan/M25` and `plan/M26`) and kept in step with the built code. Props, BFF call, validation table and states exist per screen.
- [x] `SubscriptionBanner` mounts once in `shells/dashboard/components/DashboardShell.tsx`, the one component every section layout renders (decided, M26-S32).
- [ ] Not drawn, specified in the dev-notes ("Specified but not drawn"): US banner and Plano warning when the billing address is missing, US Plano preview total with tax label, a revoked Pix Automático authorization, the annual Plano / Cobranças / past-due states, receipts ("Recibo" link), and the billing emails (templates, not screens). Also not drawn: per-tab loading and fetch-error states for Cobranças, Dados and Plano (only the page-level `01f`/`01g` exist); `409 BILLING_PLAN_ALREADY_CONFIRMED` on "Confirmar plano"; payment-link failure on "Pagar agora" (`BILLING_CHARGE_NOT_PAYABLE`, `BILLING_PROVIDER_UNAVAILABLE`: both are mapped to a pay outcome in `billing-pay-outcome.ts`, only the screen is not drawn). The interim "contact Ikaro" message for discarding a never-paid trial is gone: M27-S20 replaced it with the "Descartar este teste" button and the `10`..`10f` screens.
- [x] Plan-change HTTP statuses are decided and shipped (`packages/types/src/error-codes.ts`): `422` for `BILLING_FEATURE_DEPENDENCY_UNMET`, `BILLING_FEATURE_HAS_DEPENDENTS`, `BILLING_PLAN_EMPTY` and `BILLING_NO_PRICE_FOR_COUNTRY`; `409` for `BILLING_FEATURE_IN_USE`, `BILLING_PLAN_CHANGE_NOT_ALLOWED` and `BILLING_PLAN_ALREADY_CONFIRMED`.
- [ ] Removing `BOOKING` must also count M24 class-session bookings, enrolments and waitlists in the in-use guard once M24 ships (UC-136 A11).
- [ ] The M24 routes must declare their entitlement and suspension metadata (`@RequiresFeature` / `@SuspensionAccess`) once enforcement is on.
