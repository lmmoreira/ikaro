# Automatic collection (Pix Automático and saved card), BR and US — Discovery

**Status:** discovery draft (2026-12-14) — not canonical. Promote with `/discovery-to-milestone docs/discovery/automatic-collection/automatic-collection.md`.
**Milestone target:** M29 (slice F). Follows M26 (Asaas), M27 and M28 discoveries (`docs/discovery/tenant-purge/`, `docs/discovery/stripe-us/`). Followed by M30 (`docs/discovery/annual-billing/`).
**Background:** `docs/USE_CASES.md` UC-135 (Pix Automático) and UC-143 (provider-hosted recurring card) · `docs/ASAAS_PROVIDER.md` (A7, A20–A22, gates G6, G10–G13, § 1 item 7) · `docs/discovery/stripe-us/stripe-us.md` (decision 2: US pays by hosted invoice first, saved card here) · `docs/DATABASE_SCHEMA.md` § `billing.billing_accounts` (`auto_billing`, `auto_billing_status`, `auto_billing_label`).

---

## 1. Problem and framing

Every tenant pays each month by opening the hosted payment link. The "Cobrança automática" tab renders "Em breve" (UC-117) with no endpoint behind it, and UC-135 / UC-143 are BR-only and gated. A manager who forgets the link goes `PAST_DUE`, then `SUSPENDED`, which is the main churn path for a monthly SaaS. M29 lets a tenant pay without acting each month.

**PM lens:** automatic collection lowers involuntary churn, the strongest lever on a small-tenant subscription base. It also carries real risk: a card that silently fails, a charge the manager did not expect, and no Ikaro refund path (policy: **Ikaro does not perform refunds**, decision 8).

## 2. Settled decisions (log in §9)

1. **M29 is monthly only.** Annual charges join in M30, after the yearly-cycle and maximum-card-value behaviour is verified (G13).
2. **One mechanism for both countries: save a card once, Ikaro keeps issuing its own charges.** The card is saved on the provider's hosted page and Ikaro charges it with each invoice it issues, so price changes, plan timing and the early invoice stay Ikaro's policy (the settled rule that Ikaro issues its own charges, `docs/TECH_STACK_DECISIONS.md` §10).
   - **BR:** the `creditCardToken` the Asaas hosted invoice returns (`docs/ASAAS_PROVIDER.md` A21 and § 1 item 7); a new `POST /v3/payments` with the token was `CONFIRMED` at once in the sandbox.
   - **US:** a Stripe-hosted card-saving page (Checkout setup mode or the portal; the M28 probe observes it first), then `collection_method = charge_automatically` on each Ikaro-issued invoice.
3. **UC-143's provider-generated recurring checkout is the fallback**, used only if production refuses the token (gate G12). It stays specified (UC-143) but is not built unless the probe fails. Reasons it is not the default: two systems issue charges for one period (UC-143 A5), it cannot carry installments (Asaas rejects `RECURRENT` combined with other charge types), and it needs the `charges.origin` column.
4. **Pix Automático (UC-135) stays a BR option** next to the saved card. The Asaas account is a legal entity with a CNPJ active for 6+ months (owner's answer, 2026-12-14); what remains of gate G6 is the sandbox and production verification of the flow.
5. **Failure ladder:** a refused or expired card, or a revoked authorization, falls back to the hosted payment link and the normal ladder (`PAST_DUE`, grace, suspension), and the manager is emailed. Disabling returns to manual. Automatic collection never extends a grace period.
6. **No new charge origin.** Because Ikaro issues the charge in both countries, the `charges.origin` column (slice F2) is not needed unless the fallback is built.
7. **The card number never reaches Ikaro.** Only a provider-held token or payment-method reference is stored, never a PAN; the card is typed only on the provider's page (PCI scope stays at provider level).
8. **Refund policy:** Ikaro does not perform refunds. A duplicate payment (an auto-charge and a manual payment for the same period) is a mistake Ikaro fixes by hand: an operator returns it from the provider dashboard as an exceptional act documented in a runbook line, never offered in the product (owner's answer, 2026-12-14).

## 3. Domain distillation

### Events
No new domain event is required: a paid auto-charge raises the existing `ChargePaid` (UC-114); a refused one reuses the existing payment-failed handling. `PlanChanged` is untouched. One new **normalized provider event** may be needed for "authorization revoked / card replaced" (Asaas webhook; Stripe `payment_method.detached` or equivalent), decided in the probe.

### Commands → aggregate
- `StartAutoBilling { mode }` → `BillingAccount` (existing aggregate, existing columns `auto_billing`, `auto_billing_status`, `auto_billing_label`): returns the provider's hosted authorization or card-saving URL (the port already has `startAutoBilling(providerCustomerId, mode)` returning `{ authorizationUrl }`).
- `RevokeAutoBilling` → `BillingAccount` (port `revokeAutoBilling`).
- `IssueCharge` (existing job): after creating the charge, if the account has an active saved card, ask the port to charge it (a new port method, e.g. `chargeSavedCard(providerChargeId or customer + charge)`, or the adapter does it inside `createCharge` when the account is flagged). Decided at story discovery against the contract suite.
- Fake provider: simulate card saved, auto-charge paid, auto-charge refused.

### Cross-context policies
None. Notification sends the manager's emails on the existing billing events (refused charge, card expiring), as for any payment failure.

### Read models
The "Cobrança automática" tab needs `autoBilling { mode, status, label, canEnable, reason }` on the existing billing summary read (`GET /v1/billing`); no second endpoint (CLAUDE.md §8). US tenants see the saved-card option only (no Pix).

## 4. Candidate use cases

> Every provider call is outside `txManager.run()`; callers follow the M26 rule (background `tryResolve`, request path `resolve`).

### CAND-01 — Manager saves a card for automatic payment (BR and US)
- **Actor:** Staff `MANAGER`. **Preconditions:** subscription `ACTIVE` or `PAST_DUE` (a recovery payment can enable it), identity billable, not `exempt`, provider supports the mode (BR: Asaas; US: Stripe, after M28), no card save already pending.
- **Main flow:** `POST /v1/billing/auto-billing { mode: "CARD_SAVED" }` → the port returns a hosted URL → the manager types the card on the provider's page → the provider confirms (webhook or return call) → `auto_billing_status = ACTIVE`, `auto_billing_label` set from the provider (brand + last four, never a PAN).
- **Alternative flows:** A1 abandoned → status stays `PENDING_AUTHORIZATION`, restart offered, expires after 24 h. A2 provider refuses the card → message and retry. A3 mode unsupported for the tenant's country or provider → `409 BILLING_AUTO_BILLING_NOT_AVAILABLE`. A4 already active → `409`/idempotent no-op. A5 `PAST_DUE`: the saved card is used for the next charge; the overdue one still needs its own payment link. A6 exempt → refused.
- **Events:** none new.

### CAND-02 — The issue job charges the saved card
- **Trigger:** the existing issue-charges job, per due subscription whose account is `ACTIVE`.
- **Main flow:** the job creates the `PERIOD` charge as today; then, outside any transaction, asks the provider to charge the saved card; the provider's confirmation arrives as a normal paid webhook and the existing payment use case marks the charge paid.
- **Alternative flows:** A1 card refused → the charge stays open, the manager is emailed with the payment link, the ladder applies. A2 provider timeout → idempotent retry (our charge id is the key); `findChargeByReference` finds an already-attempted charge. A3 amount changed since the manager enabled it → the manager saw the price-change notice (UC-112); no extra consent screen (decision 5 covers expectation). A4 two instances → the existing issue-job lock. A5 a manual payment lands first → the auto-charge is skipped because the charge is already paid; a double payment is the by-hand fix (decision 8).

### CAND-03 — Pix Automático (UC-135), BR only
- Kept as specified: `POST /v1/billing/auto-billing { mode: "PIX_AUTOMATICO" }` → hosted authorization URL (the first payment's QR carries it) → bank approval → webhook marks active. A3 revocation at the bank flips to inactive with the fallback message. A4 US → hidden. The verification (G6) runs in the probe story.

### CAND-04 — Disable automatic collection
- `DELETE /v1/billing/auto-billing` → `revokeAutoBilling`; the status goes `INACTIVE`; the next charge is manual. Alternatives: provider failure → message, retry; already inactive → no-op.

### CAND-05 — Card refused, expired or revoked
- The provider's webhook (or the charge failure) moves the status to `INACTIVE` with a reason; the manager sees "O cartão foi recusado; o link de pagamento mensal continua valendo" with "Ativar de novo". An expiring card (the provider's notice, if any) triggers an email (probe decides whether a signal exists).

### CAND-06 — The "Cobrança automática" tab
- Replaces "Em breve": states `INACTIVE` (offer), `PENDING_AUTHORIZATION`, `ACTIVE` (label, disable), `FAILED` (reason, retry), and not-available (US before M28's adapter; exempt; a suspended tenant that must pay first). Reuses the `ActionPane` and `FeedbackMessage` primitives. Copy in both locales.

### CAND-07 — Probe (first story)
- On the real Asaas account and a Stripe test account: G6 (Pix Automático eligibility and retry behaviour), G10–G12 (token reuse in production, with or without account enablement and `remoteIp`; due-date behaviour and retries), whether the card-saving page can return the payment-method reference, the Stripe card-saving flow, and what a failed auto-charge does. Output: updates to `docs/ASAAS_PROVIDER.md` and `docs/STRIPE_PROVIDER.md` (V / O / I labels) **before** any adapter code (M26-S37 precedent).

### CAND-08 — Fake provider and contract suite
- Extend the contract suite first (`chargeSavedCard` success, refused, idempotent retry), make `FakeBillingProvider` simulate card saved and an auto-charge outcome; simulator routes (UC-138) gain the new events for both countries.

### CAND-09 — Operator visibility
- The operator accounts grid shows `auto_billing` mode and status; an alert fires when auto-charges fail repeatedly across tenants (a provider-wide problem). No operator action to enable or disable a tenant's automatic collection (the manager owns it).

## 5. Data model critique

- **Reuse the existing columns.** `auto_billing` (`NONE` | `PIX_AUTOMATICO` | `CARD_RECURRING`), `auto_billing_status` and `auto_billing_label` already exist; M29 adds the value `CARD_SAVED` (expand-only CHECK migration: drop + `ADD … NOT VALID` + `VALIDATE`; next free timestamp across all contexts). `CARD_RECURRING` stays for the fallback.
- **Token storage (open item):** the provider token or payment-method id must be stored to charge later. It is not a PAN but it is a credential for charging that customer. Options for the probe: (a) look it up at the provider by customer on each charge (no storage), (b) store it encrypted. Prefer (a) if the provider allows it; `docs/ENGINEERING_RULES_*` secret handling applies to (b). Never in logs, events or error messages.
- **Denormalized label:** `auto_billing_label` is a display copy from the provider (brand + last four), refreshed on webhook; it is not a source of truth.
- Indexes: a read per tenant by `tenant_id`; the issue job already selects due subscriptions; no new index unless the alert needs a cross-tenant count (then a standalone index on the status).
- **Growth:** none (one row per billing account).
- **No `charges.origin`** unless the UC-143 fallback is built (then it is an expand-only column, slice F2).

## 6. Prototype

**No new prototype.** `journeys/manager/prototypes/billing/` already draws the "Cobrança automática" tab (BR five-tab shape; US four tabs, no automatic tab today). Gap to check at promotion with `/prototype`: the saved-card variant for US (the tab is hidden for US in the current prototype), the `PENDING_AUTHORIZATION` and `FAILED` states, and the not-available states. The discovery does not write `journeys/`.

## 7. Non-Goals

- **No card form in Ikaro, ever** (decision 7); no API tokenization with card data through Ikaro's server (UC-135 and A7).
- **No annual auto-charge** (M30, decision 1).
- **No Stripe Billing subscriptions** and no Asaas subscriptions unless the UC-143 fallback is built (decisions 2 and 3).
- **No refund tool** (decision 8); a duplicate payment is returned by hand.
- **No operator-initiated enabling of a tenant's automatic collection.**
- **No installment support here:** installments are a M30 annual feature.
- **No Boleto Automático or other methods.**

## 8. Open items (named owner)

1. **Gate G12:** is the Asaas `creditCardToken` reusable in production, with or without account enablement and `remoteIp`? — probe story; decides the saved-card path versus the UC-143 fallback.
2. **G6 and G10–G11:** Pix Automático eligibility and retry behaviour on the real account; the due-date and refused-attempt behaviour — probe story.
3. **Token storage:** look-up at the provider versus encrypted storage — probe story, then story discovery.
4. **Stripe card saving** (Checkout setup mode versus portal; whether the page returns a payment-method id; what a failed `charge_automatically` invoice does) — the M28 probe, then this milestone's probe.
5. **Card-expiry signal:** does either provider notify before a card expires? — probe.
6. **Expected-charge consent:** is an auto-charge preceded by a notice email (days before) as a courtesy? Recommended yes (a card hit unexpectedly with no refund path is a support cost); owner decides at story discovery.
7. **Production activation:** the production stories are synchronised later (no production exists yet).

## 9. Historical questions and decisions

### 2026-12-14 — Round 1 and 2
| Question | Decision |
|---|---|
| Does M29 cover annual charges? | No; monthly only, M30 extends it |
| How does a US tenant pay automatically? | Saved card + `charge_automatically` on Ikaro-issued invoices |
| BR card mechanism | Saved card from the hosted-invoice token + Ikaro-issued charges; UC-143 recurring checkout is the fallback |
| Is the CNPJ gate met? | Yes (owner); G6 reduces to verification |
| Refund policy | Ikaro does not perform refunds; its own mistakes are returned by hand as an exceptional act |

### Corrections to apply at promotion (not applied now)
- UC-143: mark the recurring checkout as the fallback and add the saved-card use case (UC-146 proposed, number checked against the index).
- UC-135 A4 and the "Cobrança automática" tab rows: the US saved-card variant.
- UC-143 A5 ("a double payment is refunded in the provider console"): reword to "returned by hand by an operator (Ikaro performs no refunds as a product feature)".
- `docs/DATABASE_SCHEMA.md`: the `auto_billing` CHECK value `CARD_SAVED`; `docs/DOMAIN_MODEL.md` slice F status.
- `docs/ASAAS_PROVIDER.md`: A21 and gates G10–G12 reworded around the saved-card decision.
- Port contract: `chargeSavedCard` (or the chosen name) added to `BillingProviderPort` and the contract suite.
