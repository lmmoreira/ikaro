# Stripe / US billing — Discovery

**Superseded in part (M28-S01, 2026-12-28):** the probe found Stripe Tax unavailable to Ikaro's Brazilian account, so decision 3 (tax-agnostic adapter with `automatic_tax`), CAND-06 and the `charge_tax_lines` data model are deferred; M28 is taxless. See `docs/STRIPE_PROVIDER.md` § 1 and `plan/M28-STRIPE-US.md`. This file keeps its history.
**Status:** discovery draft (2026-12-14) — not canonical. Promote with `/discovery-to-milestone docs/discovery/stripe-us/stripe-us.md`.
**Milestone target:** M28 (slice E of the billing discovery). Follows M26 (Asaas, BR) and the M27 discovery (`docs/discovery/tenant-purge/`).
**Background (read, not repeated):** `docs/TECH_STACK_DECISIONS.md` §10 (the provider decision) · `docs/discovery/tenant-billing/tenant-billing_PROVIDERS.md` §2 (Stripe facts S1–S11, mostly unobserved) · `docs/ASAAS_PROVIDER.md` (the shape the Stripe provider doc must copy) · `plan/M26-TENANT-BILLING-COLLECTION-LAUNCH.md` lines ~289–291 (the M26 hand-offs this milestone must include).

---

## 1. Problem and framing

Billing resolves a US tenant to `USD_FAKE` locally and `USD_STRIPE_LIVE` in production (`resolveMerchantProfileKey`), but **no adapter exists for either**: every background caller skips-and-logs (`registry.tryResolve`) and a manager action answers `503 BILLING_PROVIDER_UNAVAILABLE`. Signup is Brazil-only (`SIGNUP_SUPPORTED_COUNTRIES = ['BR']`). M28 gives Ikaro a second provider behind the same `BillingProviderPort`, so a US tenant can sign up, be charged in USD and be taxed.

**Why now (PM lens):** preparation, not a US customer (decision 1). The milestone sequences everything buildable without a live account first, and leaves the commercial gates as named open items. Two real risks to price in: a Brazilian-CNPJ Stripe account settles in **BRL only** (no USD payouts, no ACH), so a USD card charge is converted with an **unknown FX fee**, plus the 2% international-card fee (S1/S2); and Ikaro absorbs provider fees in the list price.

## 2. Settled decisions (log in §9)

1. **Preparation, no US tenant yet.** Gated parts stay explicit open items.
2. **Collection: hosted invoice, tenant pays manually each cycle** (`collection_method = send_invoice`), exactly like the BR Asaas flow. Saved-card `charge_automatically` belongs to M29's hosted recurring card (UC-143), so US and BR gain automatic collection together.
3. **Tax: tax-agnostic adapter.** Every charge is created with `automatic_tax` and the catalog `taxBehavior = EXCLUSIVE` (already read by the provider since M26-S23); the adapter stores whatever breakdown Stripe returns. With no tax registrations Stripe returns zero tax, so launch works either way; the accountant's decision only turns registrations on in the Stripe dashboard, plus any display change.
4. **Scope: everything ships to staging against Stripe test mode** (`USD_STRIPE_TEST`), including US signup. Production opening is separate: no feature flag (production does not exist yet, decision 9).
5. **Probe first.** M28's first story opens a Stripe **test-mode** account (owner: the founder), observes, and writes `docs/STRIPE_PROVIDER.md` (labels V / O / I, same shape as `docs/ASAAS_PROVIDER.md`) **before** the contract suite or the adapter. M26-S37 learned the opposite order the hard way.
6. **`invoice.finalization_failed` leaves the charge unissued and asks for the billing address**: the manager is asked to fix the address (the existing error `BILLING_ADDRESS_REQUIRED`, `billing-domain.error.ts:345`, which today describes a recovery charge "held until the tax id and the address are saved"), and the next issue-job run retries. **Correction (docs audit, 2026-12-28):** `ADDRESS_REQUIRED` is an error code, not a charge state; no "held" status exists (`ChargeStatus` is `PENDING | PAID | OVERDUE | FAILED | CANCELED | REFUNDED | CHARGEBACK`, `ChargeProviderCreationStatus` is `PENDING | READY | FAILED`, `charge.types.ts:15,24`). The intent (no new charge status) stands; **how the hold is stored is decided at the story discovery of the adapter story** after reading how the recovery-charge hold works today.
7. **USD prices already exist.** M25-S04's `SeedFeaturePrices` inserts the US list (the BR amounts + 40%, the owner's call) in every environment. M28 seeds nothing; real fees may change it later through the operator price route (UC-112, with its notice rule).
8. **Order of work** (from the M26 hand-off): probe → contract suite extended first (signature verification inside `parseWebhook`, the `automatic_tax` breakdown, finalized-invoice event sequences) → Stripe-faithful `USD_FAKE` → `StripeBillingProvider` (append its path to `externalSideEffectPorts`) → `USD_STRIPE_TEST` run weekly against test mode → revisit `PaymentChargeback` / `NormalizedChargeStatus` → remove each key from `KEYS_WITHOUT_ADAPTER_YET` as its adapter registers, leaving the allow-list empty.
9. **Production is synchronised later.** Production stories (live secret, live webhook, opening US signup there) are written when production activation is scheduled, the way M26-S39 is. **Production-gate item (recorded, not solved here):** adding `'US'` to `SIGNUP_SUPPORTED_COUNTRIES` in the shared constant would open US signup in production too; before production activation, either `USD_STRIPE_LIVE` is wired or a US trial is created that nobody can pay (its charges skip-and-log). The production-activation story must verify this.
10. **No provider subscriptions:** Ikaro issues its own charges (settled, `TECH_STACK_DECISIONS.md` §10); Stripe Invoices are the hosted object.

## 3. Domain distillation

### Events
No new domain event. Webhooks map to the existing normalized events: `invoice.paid` → paid; `invoice.payment_failed`; `charge.refunded`; `charge.dispute.created/updated/closed` → the `PaymentChargeback` path; `refund.updated/failed`. One provider event needs a mapping: **`invoice.finalization_failed`** (decision 6). The normalizer's allowed shapes are checked in the probe (S7 lists the events; their exact payloads are unobserved).

### Commands → aggregate
`createCharge` (Stripe Invoice with our line items, `tax_code` `txcd_10103001` SaaS business use, `automatic_tax.enabled`, `send_invoice`) returns `CreatedProviderCharge` with `tax.lines` filled (the field exists and is always empty today). `Charge` (existing aggregate) gains the tax lines; no new aggregate. `Tenant` and `Subscription` are untouched.

### Cross-context
None: the change stays inside Billing behind the port. (`resolveMerchantProfileKey('staging','US')` returns `USD_STRIPE_TEST`: verified by the docs audit of 2026-12-28 at `merchant-profile-key.ts:36-46` (local `USD_FAKE`, staging `USD_STRIPE_TEST`, production `USD_STRIPE_LIVE`); the M26 note only lists the local and production values.)

### Read models
The manager billing page renders the US shape: four tabs (no "Cobrança automática"), tax-exclusive labels ("+ imposto calculado na cobrança"), the tax lines of an invoice. One existing read; no second endpoint (CLAUDE.md §8).

## 4. Candidate use cases

> All provider calls are outside `txManager.run()` (CI-enforced); every registry caller keeps the M26 rule (background: `tryResolve` + skip-and-log; request path: `resolve`).

### CAND-01 — Issue a USD charge through Stripe
- **Actor:** system (issue-charges job); also a manager "pay now". **Preconditions:** subscription on `USD_STRIPE_*`, identity billable (US address with a 5-digit ZIP; tax id optional per `CountrySpec`).
- **Main flow:** `ensureCustomer` (create or update the Stripe customer with the full address) → `createCharge` creates a Stripe Invoice with our lines, `automatic_tax`, `send_invoice`, our charge id as the idempotency key and in `metadata` → finalize → returns `providerChargeId`, `hosted_invoice_url`, the total and the tax breakdown → the use case stores the charge and its tax lines.
- **Alternatives:** A1 customer location unusable (`invoice.finalization_failed`, or a create-time `customer_tax_location_invalid`) → the charge stays unissued and the manager is asked for the billing address (decision 6; how the hold is stored is open until that story's discovery). A2 retry after a timeout → same idempotency key returns the same invoice; `findChargeByReference` finds one whose answer was lost. A3 Stripe unavailable → `ProviderRequestError`, the job skips and retries next run. A4 zero tax (no registrations) → empty tax lines, total = subtotal. A5 duplicate customer race → the stored `providerCustomerId` is passed in (`knownProviderCustomerId`), as the Asaas adapter does.
- **Events:** the existing charge-issued flow; nothing new.

### CAND-02 — Ingest a Stripe webhook
- **Trigger:** Stripe posts to `POST /v1/public/billing/webhooks/stripe` (BFF public controller, its own file like the Asaas one).
- **Main flow:** the BFF forwards the **raw body bytes** and the `Stripe-Signature` header untouched; the backend's adapter `parseWebhook` verifies the signature (HMAC-SHA256 over `t.payload`, 5-minute tolerance) and normalizes; the existing inbox dedupe by provider event id applies; the use case reacts exactly as for Asaas.
- **Alternatives:** A1 bad or stale signature → `InvalidProviderWebhookError`, `400`, nothing stored. A2 a body parsed and re-serialized upstream would break the signature: the BFF must read the raw body (a trap, test it). A3 duplicate event → acknowledged, no second effect. A4 an event for an unknown invoice → recorded, acked (reconcile heals). A5 delivery gap: Stripe retries up to 3 days in live; the reconcile job closes anything missed.

### CAND-03 — Payment link and cancel
- `regeneratePaymentLink` returns the invoice's `hosted_invoice_url` (S6: the page expires 30 days after due; the exact expiry rules are probe items). `cancelCharge` voids an open invoice; a just-paid invoice raises `ChargeAlreadyPaidError`. A void of a finalized, unpaid invoice is the cancel; a paid one cannot be voided (a refund is manual, the same as today).

### CAND-04 — Account health and webhook re-enable
- `readAccountHealth` and `reenableWebhookQueue` have Asaas semantics (a paused queue). For Stripe the equivalent is an endpoint disabled after sustained failures; the probe records what the API exposes and the adapter maps it to `ProviderAccountHealth` or documents "not applicable" (an unobserved fact until the probe).

### CAND-05 — US signup and identity
- **Actor:** guest signing up. **Main flow:** add `'US'` to `SIGNUP_SUPPORTED_COUNTRIES`; the country selector offers it; the US form uses `CountrySpec` (state, 5-digit ZIP, EIN optional); the EIN's nine digits are **validated** (shape-checked only today) and sent to Stripe as `us_ein`; the public US price list is the seeded USD list, net of tax; the trial starts as for BR.
- **Alternatives:** A1 invalid ZIP/EIN → field errors (existing `SIGNUP_TAX_ID_*` and address validation extended for US). A2 `OTHER` tax-id type stays accepted. A3 a US tenant in production before `USD_STRIPE_LIVE` exists → decision 9's gate. A4 widen the `tax_id_type` CHECK only if the probe shows a new type is needed.

### CAND-06 — Tax lines on the invoice and the billing page
- `charge_tax_lines` rows written with the charge; the manager page shows tax per line and the total with tax; the pre-invoice preview keeps "+ imposto calculado na cobrança" until the invoice exists (tax is computed at finalization, not before — the earlier `TaxCalculationPort` design is replaced, `tenant-billing_PROVIDERS.md` §2).

### CAND-07 — Stripe-faithful fake and contract suite
- Extend `apps/backend/src/test/contracts/billing-provider.contract.ts` first with the Stripe cases; make `FakeBillingProvider` Stripe-faithful and register `USD_FAKE` (today it throws `ProviderNotSupportedError`); the weekly job runs the same suite against `USD_STRIPE_TEST`. The fake emits signed-looking webhooks the same way `fake-asaas-webhook.emitter` does.

### CAND-08 — Probe and provider doc
- Story 1. Observe in test mode and record: invoice lifecycle and event payloads; `send_invoice` vs hosted page behaviour; tax with no registrations; ZIP/state rules; test clocks on standalone invoices; the webhook endpoint's disable behaviour; US card pricing and the conversion fee (real fees need the real account, so those stay open); how a card would be saved (input for M29). Output: `docs/STRIPE_PROVIDER.md` and a corrected `tenant-billing_PROVIDERS.md` pointer.
- **Superseded detail (M28-S01, 2026-12-28):** the 30-day hosted-page expiry, the charge id as the single idempotency key, signature verification inside `parseWebhook` and the expiry and finalization items left to a "probe story" are settled differently in `docs/STRIPE_PROVIDER.md` § 1 and `plan/M28-STRIPE-US.md`: the hosted URL is not constant and its expiry is unobserved (gate G4), every request has its own key, the BFF verifies the signature, and no finalization failure exists without tax.

### CAND-09 — Secrets, webhook and infra
- New secrets `stripe-secret-key` and `stripe-webhook-secret` (test values in staging; live ones are a production story). Follow the Terraform new-secret playbook: the 3-PR sequence, populate each value with `gcloud secrets versions add` as its own step (a zero-version secret fails like a missing grant), `provider-config.guard` extended for the Stripe keys (a live key refused outside production), `env-contract` updated. The BFF webhook route is public and unauthenticated: allow-list it where the Asaas one is. Foundation apply only if a topic or subscription is added (none expected: webhooks use the existing path).

### CAND-10 — Operator and simulator
- UC-138's US variants (carried from M26-S13): the simulate/clock tooling must work for `USD_FAKE` (a simulated paid, failed and disputed invoice); `scripts/billing-*.sh` and the seed recipes gain a US row. A staging US tenant is created by the real signup flow against Stripe test mode.

### CAND-11 — Refunds and disputes (observation only)
- `charge.refunded` and `charge.dispute.*` normalize to the existing refunded and chargeback paths. Ikaro still has no refund tool: an operator refunds in the Stripe dashboard (runbook line at promotion); a dispute raises the existing alert. The probe records the dispute payload and fee (BR pricing lists R$ 55 per dispute).

## 5. Data model critique

- **New table `billing.charge_tax_lines`** (created by M28; it does not exist today — the baseline migration states it arrives with this slice): `tenant_id`, `charge_id`, `line_no`, `description`/jurisdiction label, `rate` (basis points, nullable), `amount_minor`, `provider_calculation_id` (nullable). PK `(tenant_id, charge_id, line_no)`; composite FK `(tenant_id, charge_id)` → `charges`; tenant-first. **Immutable snapshot** of what the provider computed (a later registration change must never rewrite a past invoice), mirroring `charge_lines`.
- `charges.tax_minor` already exists and is `0` for BR (M26-D7); no column change, only the US value.
- Index: read by charge (the PK serves it); no extra index. Growth: a handful of lines per charge, bounded by jurisdictions.
- `merchant_profile_key` and the `tax_id_type` CHECK are unchanged unless the probe says otherwise (a new type needs an expand-only CHECK migration, `NOT VALID` + `VALIDATE`).
- Migration hygiene: the next free timestamp across all contexts; integration-global-setup registration; `docs/DATABASE_SCHEMA.md` row; the M27 data map keeps `charge_tax_lines` once it exists.

## 6. Prototype

**No new prototype.** `journeys/manager/prototypes/billing/` already draws the US shape (four tabs, tax label; `dev-notes.md`, `docs/API_CONTRACTS.md` § Billing — Manager API). The guest signup prototype already has US screens (`journeys/guest/prototypes/ikaro-trial/02b-ikaro-trial-details-us.html`, `04g-signup-us-selected.html`; docs audit 2026-12-28). Gap left to check at promotion with `/prototype`: whether those screens and the identity form draw the state, ZIP and EIN fields. The discovery does not write `journeys/`.

## 7. Non-Goals

- **No saved-card auto-charge** (M29, decision 2) and no Stripe Billing subscriptions (decision 10).
- **No ACH, no USD payouts, no Atlas US entity** (S3): a later option only if a business need appears.
- **No tax filing or registrations in code:** registrations are a dashboard and accountant task; Stripe never files.
- **No refund tool in Ikaro**; refunds stay manual in the Stripe dashboard.
- **No USD price change** in this milestone (decision 7).
- **No production activation:** a separate synchronised production story (decision 9).
- **Not designed here:** US legal pages and privacy text for a Stripe data processor (the S39 equivalent for US, production).

## 8. Open items (named owner)

1. **Stripe test account and keys** — the founder, before the probe story starts.
2. **US sales-tax decision** — the accountant. Until then zero tax is collected on any US charge; staging only, no real US tenant.
3. **Real Stripe fees and the BRL conversion fee** — from the real account (the US pricing page could not be read, S2); may move the +40% list.
4. **Production gate (decision 9)** — owner: whoever writes the production-activation story; must verify no US signup in production without `USD_STRIPE_LIVE`.
5. **Invoice finalization behaviour with no registrations**, test clocks on standalone invoices, hosted-page expiry, the webhook-disable semantics — the probe story.
6. **Economic nexus monitoring** (most states about US$ 100,000 or 200 transactions in 12 months, S10) — accountant, after launch; not a build item.
7. **`resolveMerchantProfileKey('staging','US')`** returns `USD_STRIPE_TEST` — **verified 2026-12-28** (`merchant-profile-key.ts:40-42`); nothing left to confirm.
8. **Raw-body forwarding in the BFF** for the signature check — verify at story discovery that no body parser touches it first.

## 9. Historical questions and decisions

### 2026-12-14 — Round 1 (framing)
| Question | Decision |
|---|---|
| Real US tenant or preparation? | Preparation, no US tenant yet |
| How does a US tenant pay each month? | Hosted invoice, manual at first; saved card with M29 |
| Tax until the accountant decides | Tax-agnostic adapter, zero tax by default |
| Scope width | Staging end to end including US signup; production later (the "behind a flag" option was refined in round 2) |

### 2026-12-14 — Round 2
| Question | Decision |
|---|---|
| Probe before the adapter? | Yes, M28's first story; the founder opens the test account |
| Where do USD prices come from? | Already seeded by M25-S04 (BR + 40%, every environment); nothing new |
| `invoice.finalization_failed` | Hold as "address required", retried next run |
| Keep US closed in production? | No flag; production stories are synchronised later; one production-gate item recorded |

### Corrections to apply at promotion (not applied now)
- `docs/DATABASE_SCHEMA.md`: the `charge_tax_lines` table; `docs/DOMAIN_MODEL.md` slice E status.
- `docs/ERROR_CATALOG.md` and both locale files only if the probe finds a new refusal (none planned).
- `docs/TECH_STACK_DECISIONS.md` §10 and `tenant-billing_PROVIDERS.md`: point at `docs/STRIPE_PROVIDER.md` once it exists.
- `docs/API_CONTRACTS.md`: the `/stripe` webhook route (it is already marked "M28" beside `/asaas`).
- Remove `KEYS_WITHOUT_ADAPTER_YET` entries as adapters register; `infra/terraform/README.md` secrets row.
