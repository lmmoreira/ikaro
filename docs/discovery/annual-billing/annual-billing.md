# Annual billing (BR and US) — Discovery

**Status:** discovery draft (2026-12-14) — not canonical. Promote with `/discovery-to-milestone docs/discovery/annual-billing/annual-billing.md`.
**Milestone target:** M30 (slice H). Follows M29 (`docs/discovery/automatic-collection/`).
**Background:** `docs/USE_CASES.md` UC-144 (switch cycle) and UC-145 (mid-year add-on) · `docs/DOMAIN_MODEL.md` (`Subscription.cycle`, the constants block) · `docs/DATABASE_SCHEMA.md` § `billing.feature_prices` (seed text) and § `billing.subscriptions` · `docs/ASAAS_PROVIDER.md` (G13) · `plan/M26-TENANT-BILLING-COLLECTION-LAUNCH.md` (M30 line).

---

## 1. Problem and framing

Everything is billed monthly. Annual billing improves cash flow (Ikaro collects a year up front), cuts involuntary churn to one decision a year, and gives the tenant a 15% saving. M26 left only the groundwork: `cycle` is `MONTHLY` only, UC-144 and UC-145 are specified, the M26 gate was "the owner sets the annual prices". The owner set the rule on 2026-12-14: **annual price = monthly × 12 with a 15% discount, for BR and US.**

## 2. Settled decisions (log in §9)

1. **Annual prices are seeded rows**, computed once from the monthly list by the owner's rule. The result is exact in minor units for every current price (the monthly amounts are multiples of 10 and the factor is 12 × 0.85 = 10.2), so **no rounding rule is needed**:

| Feature | BR monthly → annual (BRL minor) | US monthly → annual (USD minor) |
|---|---|---|
| HOTSITE | 4900 → 49980 | 6860 → 69972 |
| BOOKING | 10900 → 111180 | 15260 → 155652 |
| LOYALTY | 2900 → 29580 | 4060 → 41412 |
| CHATBOT `BASIC` | 3900 → 39780 | 5460 → 55692 |
| CHATBOT `PLUS` | 7900 → 80580 | 11060 → 112812 |
| LEAD_FORM | 1900 → 19380 | 2660 → 27132 |

   (Verify the arithmetic again at story discovery: `amount × 12 × 85 / 100`.) The seed is a new idempotent migration, `SeedAnnualFeaturePrices` (upsert on the natural key `(feature_key, country_code, tier, cycle)`, one version each, a fixed `effective_from`, `created_by = 'SYSTEM'`, `reason` naming this rule), run in **every environment**, production included, like `SeedFeaturePrices` (M25-S04). Before this migration the `cycle` CHECKs relax from `MONTHLY` to `MONTHLY | ANNUAL` (expand-only: drop + `ADD … NOT VALID` + `VALIDATE`; both `feature_prices.cycle` and `subscriptions.cycle`).
2. **The annual price is stored, never derived at read time.** A later monthly price change does not silently reprice annual; each price has its own version history and its own notice (UC-144 A4). The rule (×12, −15%) is the seed's and the operator tool's, not a runtime formula.
3. **The cycle belongs to the whole subscription**, never to a feature (UC-144); no mixed cycles (`BILLING_CYCLE_NOT_AVAILABLE` when a selected feature has no annual price).
4. **Ikaro does not perform refunds** (owner, 2026-12-14). Consequences already in the specs: cancelling an annual subscription ends it at the paid period's end (UC-133); annual → monthly applies at the end of the paid year and refunds nothing (UC-144 A3); removing a feature mid-year takes effect at renewal, nothing refunded (UC-145 A2). An operator may return a duplicate payment by hand as an exceptional act, never as a product feature.
5. **BR card installments (parcelamento) up to 12x** for the annual charge, as a plain provider charge with an installment count (a recurring checkout cannot carry installments: Asaas rejects `RECURRENT` combined with other charge types). **The year of access starts only when the card charge is fully authorised for 12x**, not at the first installment (owner's answer), so a missed installment is never a free month. Pix and boleto stay a single charge. US annual is a single charge (no installments).
6. **Auto-collection extends to the annual charge** with M29's saved card, once the maximum single card value and the yearly-cycle behaviour are verified (G13). Until then an annual tenant pays the hosted link once a year.
7. **Annual issue lead is 30 days** (the monthly lead is `CHARGE_ISSUE_LEAD_DAYS = 10`): the manager needs time to pay a large invoice; carried from the M26 plan.

## 3. Domain distillation

### Events
No new domain event. `PlanChanged` already carries the cycle (UC-144). `ChargeIssued` and `ChargePaid` are unchanged. The annual renewal is the existing issue job with a different period length.

### Commands → aggregate
- `ScheduleCycleSwitch { cycle }` → `Subscription` (`next_cycle`, `next_cycle_from`; applied at the next paid period start).
- `AddAddon { featureKey, tier }` → `Subscription` + a `Charge` of kind `ADDON` (UC-145: remaining whole months × the monthly price, capped at the annual price).
- Period arithmetic: `next_due_date` advances by one month or one year; `anchor_month` (the renewal month) is stored for an annual subscription.

### Cross-context policies
Billing-internal. Entitlement items follow the paid period as today (the exclusion constraint rules apply unchanged); an annual item runs `[period_start, period_start + 1 year)`.

### Read models
The Plano tab shows both cycles' totals and "equivale a R$ X/mês" (annual ÷ 12, display only: BOOKING R$ 92,65). The existing plan read and preview endpoints take the cycle; no second endpoint (CLAUDE.md §8).

## 4. Candidate use cases

### CAND-01 — Manager chooses or switches the billing cycle (UC-144, as specified)
- Main flow, alternatives and events as in UC-144: toggle Mensal | Anual on the Plano tab (or while confirming the first plan during the trial); save schedules `next_cycle`; an unpaid issued invoice is cancelled and re-issued in the new cycle. A1 next invoice already paid → switch at the following renewal. A2 no annual price → option hidden. A3 annual → monthly at the end of the paid year, nothing refunded. A4 annual price change → notice (see open item 1).
- **Added here:** the Plano tab previews the saving ("economia de R$ X por ano") from the seeded rows; a suspended subscription's selection is always monthly (UC-134 A5).

### CAND-02 — Annual charge issue, payment and renewal
- The issue job creates an annual `PERIOD` charge 30 days before the renewal date; amounts come from the annual price rows; tax follows the country (BR inclusive, US exclusive with M28's tax lines — superseded: M28 issues taxless invoices and its tax stories are deferred, `plan/M28-STRIPE-US.md`). Payment, `PAST_DUE`, grace and suspension follow the monthly ladder with the annual period. A late annual payment that arrives after the period started keeps the paid period's start (UC-114 rules apply).
- Alternative flows: A1 price changed between issue and payment → the issued charge keeps its snapshot (`charge_lines`). A2 the subscription is cancelling → no renewal charge is issued. A3 country without an annual price (not seeded) → the issue job skips and logs; never a crash.

### CAND-03 — Pay the annual charge in card installments (BR)
- On the hosted payment page the manager picks card in up to 12x (provider feature); the port gains an installment option on `createCharge` for annual charges, BR card only; the charge is `PAID` when the provider confirms the full authorisation for 12x (decision 5).
- Alternatives: A1 the card is refused → the charge stays open, the ladder applies. A2 a chargeback later → the existing chargeback path; Ikaro does no refund, the dispute follows the provider's process. A3 the maximum single card value is below the annual total → the page offers Pix/boleto or a smaller plan (G13 measures the limit). A4 US → no installment option.

### CAND-04 — Mid-year add-on (UC-145, as specified)
- "Você paga só os meses restantes": remaining whole months × the feature's **monthly** price, never more than its annual price; `POST /v1/billing/plan/addon` creates an `ADDON` charge due on issue; the item starts at payment and renews with the plan. A1 never paid → the charge expires, no item. A2 feature removed later → at renewal, nothing refunded. A3 monthly subscription → `409 BILLING_ADDON_NOT_ALLOWED`.

### CAND-05 — Annual price changes by the operator
- UC-112 gains the annual cycle: the operator's price list shows both cycles; the percentage run (M26-S38) applies per cycle; the notice period for an annual price is longer than monthly (open item 1). A price change never touches an already-issued annual charge.

### CAND-06 — Automatic collection of the annual charge
- With M29's saved card active, the annual charge is attempted automatically at issue (30 days before renewal) or on the due date (open item 3); a refused card falls back to the hosted link. Gated on G13 (maximum single card value, a card kept for a year).

### CAND-07 — Probe (first story)
- On the real Asaas account and Stripe test mode: installment count on a plain charge and its webhook sequence (a payment per installment or one), the maximum single card value, the card's behaviour for a charge 30+ days before due, whether a card token survives a year, and Stripe's annual invoice. Output: `docs/ASAAS_PROVIDER.md` / `docs/STRIPE_PROVIDER.md` updates (V / O / I) before code.

### CAND-08 — Seed and migration
- `SeedAnnualFeaturePrices` (decision 1) and the CHECK relaxations; an integration spec reads the seeded rows; a contract test asserts `annual = monthly × 12 × 0.85` for every seeded pair so the rule cannot drift; `integration-global-setup.ts` and `docs/DATABASE_SCHEMA.md` updated in the same change.

### CAND-09 — Operator view
- The accounts grid shows the cycle; the operator can see an annual subscriber's renewal date. No operator action changes a tenant's cycle (the manager owns it).

## 5. Data model critique

- **New values, no new tables:** `subscriptions.cycle`, `feature_prices.cycle` gain `ANNUAL`; `subscriptions.next_cycle` / `next_cycle_from` and `anchor_month` (all nullable, slice H) arrive; `charges.kind` gains `ADDON`. Every CHECK change is expand-only (`NOT VALID` + `VALIDATE`, a new migration, never an edit of one that has run).
- **Seeded prices are the source of truth** (decision 2); a per-pair contract test prevents drift. Any rounding would be a finding: today there is none.
- **Point-in-time snapshots:** `charge_lines` already snapshot the price and description at issue; an annual charge carries its own period dates; nothing re-reads the live price after issue.
- **`anchor_month`** is denormalized from the subscription's first paid period; its reason (the renewal month survives a plan change) is stated on the column.
- **Indexes:** the issue job selects due subscriptions by `next_due_date`; annual adds a longer horizon but no new access path; a cross-tenant job index (`next_due_date`) already exists for the monthly case. No new index.
- **Growth:** an annual subscriber has fewer charges than a monthly one; `ADDON` charges are bounded by the features list.
- **Migration timestamp:** the next free one across all contexts (CLAUDE.md migrations rule).

## 6. Prototype

**No new prototype.** The Plano tab prototype exists (`journeys/manager/prototypes/billing/`). Gaps to check at promotion with `/prototype`: the Mensal | Anual toggle with "equivale a R$ X/mês" and the saving line, the card-in-12x choice on the payment screen, the add-on confirmation ("Você paga só os meses restantes"), and the annual renewal notice. The discovery does not write `journeys/`.

## 7. Non-Goals

- **No refunds** of any kind in the product (decision 4).
- **No proration on cycle or plan changes** (they apply at the next paid period; the only partial charge is the UC-145 add-on).
- **No mixed cycles** per subscription and no per-feature cycle.
- **No multi-year plans, no custom discounts and no coupons.**
- **No installments for US, Pix or boleto.**
- **No discount other than the owner's 15%** (a different percentage is a later price-version change through UC-112).

## 8. Open items (named owner)

1. **Annual price-change notice:** UC-144 A4 says 60 days, the constant `PRICE_CHANGE_MIN_NOTICE_DAYS` is 30. Reconcile at promotion — owner; recommended 60 for annual, 30 monthly.
2. **Installment behaviour** (webhook per installment or one, maximum card value, the 12x authorisation rule of decision 5) — probe story; if Asaas pays the merchant per installment while authorising once, the rule needs no change, only the reconcile.
3. **When the annual auto-charge fires:** at issue (30 days before) or on the due date — owner at story discovery; recommended the due date, with a notice email days before.
4. **Cash-flow and tax of a year collected up front** (revenue recognition, NFS-e timing for an annual charge) — the accountant.
5. **Annual NFS-e:** one note for the year versus monthly notes — the accountant and the Asaas NFS-e behaviour (probe).
6. **First-year trial:** the manager may confirm the first plan as annual during the trial (UC-144); the first annual charge is due at the trial's end. Confirm with the owner.
7. **Production activation:** production stories are synchronised later.

## 9. Historical questions and decisions

### 2026-12-14 — Round 1 and 2
| Question | Decision |
|---|---|
| Annual price rule | Seeded rows: monthly × 12 × 0.85, both countries; exact in minor units, no rounding |
| Order with M29 | M29 monthly only; M30 extends auto-collection to the yearly charge |
| BR installments | Card up to 12x as a plain charge with an installment count |
| When does the year of access start with installments | Only when the card charge is fully authorised for 12x |
| Refund policy | Ikaro does not perform refunds; its own mistakes returned by hand as an exceptional act |

### Corrections to apply at promotion (not applied now)
- `docs/DATABASE_SCHEMA.md`: the seed paragraph gains the annual list; the `cycle` CHECK rows and the slice H columns move from "later" to built.
- `docs/DOMAIN_MODEL.md`: slice H status; `docs/USE_CASES.md` UC-144 A4 / the notice constant reconciled; UC-145 unchanged.
- `docs/API_CONTRACTS.md`: the plan read/preview/addon routes' cycle fields.
- `docs/ASAAS_PROVIDER.md` G13 reworded around the probe (installments and the maximum card value).
- The M26 plan's M30 line: the gate "the owner sets the annual prices" is answered (the rule above).
