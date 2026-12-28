# M28 — Tenant Billing: Stripe / US (staging, Stripe test mode)

**Phase:** Local Development
**Goal:** Give Billing a second provider behind the same `BillingProviderPort` so a US tenant can sign up, be issued a **taxless** USD hosted Stripe Invoice and pay it, all on **staging against Stripe test mode and `USD_FAKE`**. Preparation only: no US tenant exists, no Stripe account is live, production is untouched. **Scope changed by the M28-S01 probe (2026-12-28):** Stripe Tax is not supported for Ikaro's Brazilian account (`stripe_tax_inactive`, `docs/STRIPE_PROVIDER.md` § 1), so M28 charges no US tax; tax work (S04, S07 as first drafted) is deferred until a tax source exists.
**Depends on:** M26 (the money loop, `BillingProviderPort`, the registry, the contract suite, the Asaas adapter and weekly job, the manager billing page, self-signup) and M27 (the purge data map).
**Blocks:** a later US production-activation story, synchronised with M17-S37 and M26-S39 (see Known open items), and M29 (automatic collection).
**Design rationale:** `docs/discovery/stripe-us/stripe-us.md` (the permanent *why*). Canonical docs it was promoted into: `docs/USE_CASES.md` UC-113, 114, 118, 127, 128 (amended, no new UC), `docs/DOMAIN_MODEL.md` § Billing, `docs/DATABASE_SCHEMA.md` § `charge_tax_lines` (the canonical shape for the deferred tax work; the discovery's `line_no` key is superseded). **Where this file and the discovery differ** (BFF-only signature check, no `line_no` key, no tax columns at all (the tax schema is deferred with S04), no address at signup, `invoice.payment_failed` ignored, an unknown webhook target writing no inbox row, the optional-EIN eligibility policy), this file and the canonical docs win; the discovery keeps its history, `docs/API_CONTRACTS.md` § Billing, `docs/TECH_STACK_DECISIONS.md` § 10, `docs/RUNBOOKS.md`.

## Non-Goals
- No saved-card auto-charge (M29) and no Stripe Billing subscriptions (Ikaro issues its own charges).
- No ACH, no USD payouts, no US legal entity.
- **No US tax in M28:** Stripe Tax is unavailable to the Brazilian account, so every US charge is taxless (`automatic_tax` off, `taxMinor = 0`, no `charge_tax_lines`); no tax filing or registration in code either (an accountant task). The tax design is kept in `docs/DATABASE_SCHEMA.md` slice E and `docs/discovery/stripe-us/stripe-us.md` for the later work.
- No refund tool: refunds stay manual in the Stripe dashboard (RUNBOOKS).
- No USD price change (the seeded list stays).
- **No production activation.** The adapter code serves `USD_STRIPE_LIVE` in production when its secret is set (as `BRL_ASAAS_LIVE` does), but no production secret is created and nothing is observed in production here.
- No new aggregate, event, UC or prototype.

## Known open items
1. **Production gate (carried, owner: the author of the US production-activation story).** Adding `'US'` to `SIGNUP_SUPPORTED_COUNTRIES` (S09) also opens US signup in production. Production has no deploy yet (M17-S37 deferred), so nothing opens today; before production activation that story must verify no US trial is created in production without a working `USD_STRIPE_LIVE` secret and webhook, and must own the live smoke charge, as M26-S39 does for `BRL_ASAAS_LIVE`. The launch gates G1 to G7 of `docs/STRIPE_PROVIDER.md` § 4 (fees and FX, US tax source, hosted-page expiry, `refund.failed` and live disputes, webhook auto-disable, account activation) belong to that story too: M28 cannot observe them in test mode.
2. **Finalization-failure hold (DEFERRED with the tax work, was carried by S07).** Without `automatic_tax` no invoice can fail location validation (`docs/STRIPE_PROVIDER.md` § 1 (items 1 and 13)), so there is no hold to store in M28. Starting facts kept for the later work: the retry that applies is the pending-creation job (`typeorm-charge.job-queries.ts` `buildPendingCreationQuery`), `ChargeProviderCreationStatus` already has `FAILED` and the creation outcome `HELD` exists (`reactivate-subscription.use-case.ts`).
3. **US tax source and the accountant's decision (owner: founder and accountant), plus real Stripe fees / BRL conversion fee.** M28 collects zero tax. Options for later: a US entity (Atlas) that can use Stripe Tax, or another tax source; whether US sales tax applies at all depends on economic nexus (`docs/STRIPE_PROVIDER.md` S10). The +40% list is unconfirmed; staging only.
4. **Stripe test account and keys (founder) — done for S01 (a full `sk_test_` key, to be rotated after S01).**
5. **SDK or a hand-written HTTP client (S05 `[DESIGN]`).** Decided at S05's discovery with the probe's evidence (Asaas used a hand-written client over the shared resilient dispatchers).
6. **`charges.amount_minor` for a provider-finalized charge (DEFERRED with S04).** Not needed: with no tax the invoice total equals the subtotal.
7. **Taxful observation (DEFERRED).** Non-zero tax lines and `invoice.finalization_failed` were not observable (`docs/STRIPE_PROVIDER.md` § 2 (rows 6 and 7)); they need a Stripe account in a Stripe Tax country.
8. **`invoice.payment_failed` (settled by S01).** Observed: a failed or Pix-abandoned attempt leaves a `send_invoice` invoice `open` with `invoice.payment_failed`, and `invoice.overdue` never arrives after the due date (`docs/STRIPE_PROVIDER.md` § 1 (items 4 and 8)). It normalizes to `Ignored` (logged) and the invoice goes overdue through the existing due-date sweep.

## Build order

| Wave | Stories |
|---|---|
| 0 | S01 probe and provider doc |
| 1 | S02 contract suite, port shape and `USD_FAKE`; S03 secrets and guard |
| 2 | S04 tax schema: **deferred** (no tax in M28) |
| 3 | S05 `StripeBillingProvider`, normalizer and weekly Stripe leg |
| 4 | S06 Stripe webhook route and processor routing |
| 5 | S07 tax on the charge: **deferred** (no tax in M28) |
| 6 | S08 operator, simulator and US recipes; S09 US signup backend and BFF |
| 7 | S10 US web |
| 8 | S11 staging golden path and stale-reference sweep |

```mermaid
graph TD
  S01 --> S02 & S03
  S02 -.-> S04
  S02 & S03 --> S05 --> S06
  S04 -.-> S07
  S05 & S06 -.-> S07
  S06 --> S09
  S09 & S08 --> S10
  S02 & S06 --> S08
  S03 & S05 & S06 & S08 & S09 & S10 --> S11
```

**Milestone-level decisions (Decisions log):** the Stripe signature is verified **in the BFF only**, with the secret held there, exactly as the Asaas token is (`docs/API_CONTRACTS.md` § Provider webhooks); the backend adapter's `parseWebhook` only normalizes, and the webhook processor selects the adapter by the delivery's provider (today it always uses the BR one, `provider-webhook-processor.service.ts:126`); the fake is a provider-flavoured instance chosen by the registry, like the BR fake; **taxless (decided with the owner on 2026-12-28 after S01 found Stripe Tax unavailable to the Brazilian account):** USD invoices are created with `automatic_tax` off, an explicit `currency`, `payment_settings.payment_method_types = ['card']`, a required customer email and the pinned `Stripe-Version`; the tax schema (S04) and the tax-on-the-charge story (S07) are **deferred** until a tax source exists, so there is no `charge_tax_lines`, no nullable `amount_minor` and no finalization-failure hold in M28; a refund or dispute event names only a PaymentIntent, which the adapter resolves to our invoice through `GET /v1/invoice_payments` outside the stateless `parseWebhook` (`docs/STRIPE_PROVIDER.md` § 1 (item 5)), and **S02 owns the seam** (the port method, the event field that carries the PaymentIntent id, the fake and the contract-suite capability) that S05's normalizer and S06's processor consume; the hosted invoice URL is not constant across reads and its expiry could not be observed, so the adapter stores **no expiry** and re-reads the current URL on demand (§ 1 (item 16), gate G4), and S01 recorded **no return redirect** for a hosted invoice, so the billing page polls for the payment instead (S05, S10); the billing address stays required for every country as an Ikaro product rule even though Stripe needs none while M28 is taxless (S09); no `feature_prices.tax_behavior` column (the per-country fact stays in `CountrySpec`); US signup collects no address (as BR does), the manager completes it on the billing page; `OTHER` stays typed and is never sent as `us_ein`; ZIP+4 stays accepted; no shared-clock advance in staging. One provider-adapter pattern (Strategy per provider, one shared contract suite), no new abstraction; BR must stay byte-identical (`taxMinor = 0`, no tax lines, existing BR specs unchanged and green); `KEYS_WITHOUT_ADAPTER_YET` ends **empty**; every registry caller keeps the M26 rule (background `tryResolve` + skip-and-log, request path `resolve`).

**Rollout rule:** no US trial can exist before the charge lifecycle ships: S09 (which enables US signup) depends on S05 and S06, so a real tenant never reaches a US signup without the adapter and the webhook.

**Spanning scenario (owned by S11):** a US manager signs up on staging → trial → the issue job creates a taxless USD Stripe Invoice → the manager opens the hosted link and pays with a test card → the signed webhook lands → the charge is paid → the billing page shows the US shape (four tabs, no tax lines) → a manual refund and a test dispute are observed. Observation side: S10 supplies the signup and billing-page views.


---

### M28-S01 — Stripe test-mode probe and the Stripe provider doc **[GATE]** ✅ Done

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/discovery/stripe-us/stripe-us.md` §2, §4 (CAND-08), §8; `docs/ASAAS_PROVIDER.md` (the shape and legend to mirror); `docs/discovery/tenant-billing/tenant-billing_PROVIDERS.md` §2; `docs/TECH_STACK_DECISIONS.md` § 10. PAYMENT PROVIDERS; `plan/M25-TENANT-BILLING-FOUNDATION.md` M25-S01 (the probe precedent); `docs/STORY_SCHEMA.md` § Draft readiness gate.
**Dependencies:** none in the repo. **External prerequisite (owner: founder): a Stripe account in test mode and a restricted test secret key, shared out of band.** Never commit a key; the repo is public.
**Pattern:** Documentation spike, the M25-S01 form: observe first, write the facts, label each. The legend is the Asaas one: **V** documented, **I** inferred, **NF** not found, **O** observed in test mode on a stated date, plus an explicit **NR** (not reproducible in test mode: the attempted setup, the reason, the source, the downstream consequence and the owner or gate). An **O** is not a production confirmation.

**Description:**
Open the Stripe test account and run the flow before any code. **Method (decided at discovery, 2026-12-28):** every call is plain REST (`curl` or Python over HTTPS, the way the adapter will call Stripe), with the key read from the environment (the owner's full `sk_test_` key is a recorded deviation from the restricted key above, to be rotated when this story ends). Webhooks are received on a **registered endpoint**: `POST /v1/webhook_endpoints` (it returns the endpoint's own `whsec_` secret; it pins the endpoint's API version only when `api_version` is passed, otherwise the endpoint follows the account default, so the probe registers one of each: `docs/STRIPE_PROVIDER.md` § 1 (item 7)) pointing at a `cloudflared` quick tunnel to a local listener, the M25-S01 form, and the listener verifies each delivery with the exact algorithm S06's BFF will use. The owner opens the hosted invoice URL in a browser and pays once with a test card. Scripts, listener, tunnel URL and endpoint stay out of the repo (session scratchpad); the endpoint is deleted when the story ends. Tax: try `automatic_tax` first, and ask the owner for dashboard setup only if the call shows it is needed. Record in a new canonical provider doc under `docs/` (`STRIPE_PROVIDER`, same shape as `docs/ASAAS_PROVIDER.md`) one **end-to-end run** (create customer and invoice, finalize, hosted payment with a test card, the signed deliveries, an authoritative re-read of the invoice, sanitized, dated) and a **per-check result** for each of: invoice lifecycle and every event payload (`invoice.finalized`, `invoice.paid`, `invoice.payment_failed`, `invoice.finalization_failed`, `invoice.voided`, `charge.refunded`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`) **plus** `invoice.overdue`, `invoice.marked_uncollectible`, `invoice.sent`, `invoice.payment_action_required`, `invoice.deleted` (each mapped or recorded as ignored with the reason); **the Stripe API version** (the account's and the webhook endpoint's, pinned and recorded: payload shapes such as `invoice.paid` versus `invoice.payment_succeeded` and the invoice-to-charge linkage depend on it); **the linkage of a refund or dispute event to our invoice and charge reference** (those events carry the Stripe Charge or PaymentIntent, not our invoice, and `ProviderChargeEventBase` needs `providerChargeId`, `providerCustomerId`, `chargeReference` and `amountMinor` from a local, stateless `parseWebhook`: record which fields arrive and whether the processor needs a re-read, with the consequence for S05's normalizer and S06's tests); `send_invoice` versus the hosted page (expiry and regeneration, for UC-119); `automatic_tax` with no registrations (zero tax, the breakdown shape including jurisdiction, tax type and rate); an invalid location (`customer_tax_location_invalid`, `invoice.finalization_failed`), **test clocks on standalone invoices** (whether they advance a send_invoice invoice), and whether the **same draft invoice can be finalized after the customer's address is fixed** (an **exit condition**: S07's cancel-or-reuse decision is blocked until this has an O or NR result); ZIP and ZIP+4 and state validation; `tax_code` `txcd_10103001`; paid-invoice void; idempotency-key retry after a lost response, **and the primitives S05's recovery needs**: per-invoice-item idempotent create and its recovery after an ambiguous failure, pagination of invoice items and of invoices found by `metadata`, eventual visibility of a just-created object in a search, and the idempotency key's expiry; the `us_ein` tax-id type; signature header format and tolerance; the webhook endpoint's disable behaviour and what the API exposes for account health; how a card could be saved (input for M29). Fees and the BRL conversion fee stay open (they need the real account). The doc ends with a **"what this changes for S02–S11"** table. Every divergence from the discovery's assumptions is corrected in the affected canonical docs in the same change (`docs/API_CONTRACTS.md`, `docs/DATABASE_SCHEMA.md`, `docs/TECH_STACK_DECISIONS.md`, `docs/DOMAIN_MODEL.md`, whichever restate it), and in the affected story text of this file; one that cannot be fixed yet blocks the dependent stories until its owner decides.

**Backend use case steps:** none. **Backend HTTP surface:** none. **New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- the Stripe provider doc under `docs/`, named `STRIPE_PROVIDER` (new; it does not exist until this story ships) with the sanitized payload samples as an appendix (no key, no real customer data, no signing material)
- `docs/README.md` (modify: the index row, `:51` says Stripe has no doc), `docs/ASAAS_PROVIDER.md` (modify: line 3 "When to load" and line 8 "Scope", both say Stripe has no doc), `docs/TESTING_STRATEGY.md` (modify: `:891` points Stripe divergences at `tenant-billing_PROVIDERS.md` until Stripe has its own doc), `docs/discovery/stripe-us/stripe-us.md` (modify: a supersession pointer under CAND-08 and the open items it resolves; keep the history)
- `docs/discovery/tenant-billing/tenant-billing_PROVIDERS.md` (modify: add the pointer to the doc; the superseded `TaxCalculationPort` note is already there, keep it as history)
- `docs/TECH_STACK_DECISIONS.md` § 10 (modify: the doc is now real)
- `plan/M28-STRIPE-US.md` (modify: the corrections to S02–S11 the probe requires)

**Acceptance criteria — product:**
- [ ] A Stripe test account exists and one full test-mode invoice flow was run and recorded; no US tenant, no production change.

**Acceptance criteria — technical:**
- [ ] Every item in the per-check list above has an **O** result with the sanitized payload, or an **NR** entry with its setup, reason, source, consequence and owner. A documentation citation alone is **V**, never **O**.
- [ ] The "what this changes" table exists and every row is either applied (canonical doc and story text corrected) or carried as a blocking gate with an owner.
- [ ] **Item-by-item inventory:** the doc has one result (O with a sanitized payload, or NR with setup, reason, source, consequence and owner) for each item named in the description, checked one by one and not by row count: each of the 11 listed events and the extra events (`invoice.overdue`, `invoice.marked_uncollectible`, `invoice.sent`, `invoice.payment_action_required`, `invoice.deleted`), the account and endpoint API versions, the refund and dispute linkage to our invoice and charge reference, the recovery primitives, the draft retry after an address fix, and test clocks on standalone invoices.
- [ ] **Product path evidence:** one dated run records create customer and invoice, finalize, payment of the hosted page with a test card, the signed deliveries received on the registered endpoint and verified with the BFF's algorithm, and the authoritative re-read of the same invoice. If the hosted payment or a signed delivery cannot be done, the story is reported blocked or its criteria are changed with the owner; an NR does not satisfy this bullet.
- [ ] Manual read of every excerpt, header and appendix block, plus Gitleaks: no full or restricted key, signing secret, tunnel URL, real card or personal data in the doc or appendix (a prefix grep alone is not the proof).
- [ ] The stale pointers (`docs/README.md`, `docs/ASAAS_PROVIDER.md` lines 3 and 8, `docs/TESTING_STRATEGY.md:891`, `docs/TECH_STACK_DECISIONS.md` § 10, the tenant-billing discovery pointer) are each read and now name the doc; a `docs-for` lookup finds it by its tags; `pnpm architecture-check` (incl. `doc-link-integrity`, `doc-orientation`) clean.
- [ ] Coverage and `tsc`: n/a (docs only).

**Resolved during story-discovery (2026-12-28):**
- **Pattern:** none: documentation spike (the M25-S01 form), plain composition. Force: S02 to S11 are built from observed behaviour, not documentation reading.
- **Decisions:** 1. Probe calls are plain REST, as the adapter will make them (decided by: user). 2. Webhooks on a registered endpoint through a `cloudflared` quick tunnel and a local listener verifying with the BFF's algorithm, not the Stripe CLI (decided by: user, after the reviewer and author both noted the CLI signs with its own secret). 3. Hosted payment is done by the owner in a browser and is required (reviewer-accepted). **Outcome (2026-12-28): the owner asked the agent to pay it, so it was paid headless with Playwright on the hosted page, with the test card (decided by: user).** 4. The owner's full test key is a recorded deviation from the restricted key, rotated after S01 (decided by: user). 5. Tax is tried first; dashboard setup only if the call needs it (decided by: evidence/reviewer). **Outcome (2026-12-28): Stripe Tax is unavailable to the Brazilian account, so M28 is taxless (decided by: user, option 1); the tax-only probe items are NR with the reason `stripe_tax_inactive`.** 6. `docs/TESTING_STRATEGY.md:891` is modified here, not verify-only (reviewer-accepted: it points Stripe divergences at the tenant-billing discovery). 7. Test clocks on standalone invoices are a probe item (reviewer-accepted).
- **Design review:** n/a: no new component.
- **Out of scope / Non-goals:** any `.ts`, infra or secret in the repo; real fees and the BRL conversion fee; tax registrations; a production key or endpoint; the webhook disable-after-failures behaviour if it needs days of real failures (recorded as NR with the reason).
- **Independent review:** Codex, 1 round, CHANGES_REQUESTED (0 Critical, 5 Important, 1 Minor), all accepted and reflected here, none contested.
- **Not verified:** every Stripe behaviour (the purpose of the story); that a `charges_enabled=false` account can create and finalize invoices; fees and FX.

---

### M28-S02 — Extend the contract suite, widen the identity and make `USD_FAKE` Stripe-faithful

**Agent:** `backend-ts`
**Complexity:** L
**Docs to load:** the Stripe provider doc (S01), `docs/TESTING_STRATEGY.md` § Testing the billing provider — fake, sandbox, contract suite and clock, `docs/ENGINEERING_RULES_TESTING.md` § Billing provider tests, `docs/API_CONTRACTS.md` § Provider port.
**Dependencies:** M28-S01.
**Pattern:** Contract-first: the shared suite gains the Stripe cases before any adapter exists; the fake is a provider-flavoured instance selected by the registry (like the BR fake), brought up to the suite. Strategy per provider, one suite for every implementation.

**Description:**
Widen the port's customer identity so the adapter receives the **tax-id type, our account id and a required email** (today `ProviderCustomerIdentity` carries neither type nor account id, `billing-provider.port.ts:10-22`, `provider-charge-creation.service.ts:248-267` does not pass them, and `email` may be `null` while Stripe refuses a `send_invoice` invoice for a customer without one, `docs/STRIPE_PROVIDER.md` § 1 (item 2)): an `OTHER` value must be distinguishable from an `EIN`, the account reference must reach the provider and a missing email must raise a typed error before any Stripe call (BR keeps `null` allowed; S02 states what the issuer does with it, which existing hold path it takes and which error code carries it, and tests it; the email is the billing email, else the managers' fallback, § 1 (item 2)); propagate and test it for both providers. **No tax work** (Stripe Tax is unavailable to the Brazilian account, § 1 (item 1)): `ProviderTaxBreakdown` stays empty and unchanged, there is no taxable fixture, no `ChargeFinalizationFailed` fact and no `ProviderFinalizationFailedError`. Extend `billing-provider.contract.ts` first with the Stripe cases the probe observed: finalized-invoice event sequences (`invoice.finalized`, then `invoice.paid` and `invoice.payment_succeeded` for one payment), refund and dispute events that name only a PaymentIntent (§ 1 (item 5)) with the won and lost dispute outcomes, a failed payment leaving the invoice open, void of an open versus a paid invoice (and of an already-void one, which also answers 400 and is an idempotent re-read, § 1 (item 9)), a zero-total invoice that finalizes straight to paid, provider-specific assumptions in the suite (the CNPJ identity, Asaas payment sequences) moved behind declared capabilities and per-provider fixtures so both suites pass for real reasons, auto-billing declared unsupported, duplicate and out-of-order delivery. **S02 owns the shared seams the Stripe stories consume:** a refund or dispute event carries only a PaymentIntent, so the port gains a lookup that resolves it to our charge (PaymentIntent, then the invoice payment, then `metadata.chargeId`, § 1 (item 5)) and `NormalizedProviderEvent` gains the field that carries the PaymentIntent id (today `ProviderChargeEventBase` has only a required `providerChargeId`, `provider-events.ts:12-18`), each with its fake counterpart and a suite capability, so the contract suite's event assertions on `chargeReference` and `providerCustomerId` become "resolved through the port lookup" for refunds and disputes (a Stripe refund or dispute has `chargeReference: null` and a dispute has no customer, § 1 (item 5)); `findChargeByReference` also takes the provider customer id, because recovery lists the customer's invoices and filters on `metadata.chargeId` (search lagged 117 s and is never the recovery path, § 1 (item 11)); the lookup is registered like the other network methods in `externalSideEffectPorts`. Then make a **USD fake instance** (the current `FakeBillingProvider` is the BR fake: it is the registry that throws `ProviderNotSupportedError` for `USD_FAKE`, `billing-provider.registry.ts:45-49`) with its own webhook shape and scenario state, register `USD_FAKE`, and generalise the BR-only fake harness (`fake-billing-provider.harness.ts`) and the tagging audit to cover the expanded registry. `refund` is declared as a capability, not faked. The fake's own rules stop BR-only for the USD instance: `assertValidNewCharge` throws `TAX_ID_REQUIRED` without a tax id and `INVALID_CURRENCY` for anything but BRL (`fake-charge-rules.ts`), which would block a US charge with no EIN, and `FakeBillingProvider` hardcodes `FakeAsaasWebhookEmitter` and returns an empty tax breakdown (`fake-billing.provider.ts:56-64`); the USD instance accepts a US charge in USD with an optional tax id and uses `fake-stripe-webhook.emitter.ts`. `BRL_FAKE` behaviour is unchanged. Signature verification is **not** a provider-port case: it lives in the BFF (S06).

**Backend use case steps:** none. **Backend HTTP surface:** none. **New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/ports/billing-provider.port.ts` identity fields (modify: type, account id, email), the PaymentIntent lookup and the customer id on `findChargeByReference`; `apps/backend/src/contexts/billing/domain/provider-events.ts` (modify: the PaymentIntent id field); `packages/architecture-check/architecture-policy.json` (modify: the lookup as an external side effect) and `docs/API_CONTRACTS.md` § Provider port
- `apps/backend/src/test/contracts/billing-provider.contract.ts` and `billing-provider.contract-cases*.ts` (modify: Stripe cases from the declarative registry; the fake and the adapter agree)
- `apps/backend/src/contexts/billing/infrastructure/providers/fake-billing.provider.ts` (+ `.spec.ts`), `fake-billing.types.ts`, `fake-charge-rules.ts` (modify: the instance is provider-flavoured), `fake-stripe-webhook.emitter.ts` (new, next to `fake-asaas-webhook.emitter.ts`)
- `apps/backend/src/test/contracts/fake-billing-provider.harness.ts` (modify: not BR-only; two instances hold independent state) and the existing tagging audit `asaas-billing.provider.contract.tagging.spec.ts` (modify or mirror for the fakes)
- `apps/backend/src/contexts/billing/application/ports/billing-provider.port.ts` identity fields and `provider-charge-creation.service.ts` (+ spec) (modify: the type and account id), `billing.module.ts` (modify: the two-instance composition)
- `apps/backend/src/contexts/billing/infrastructure/providers/billing-provider.registry.ts` (+ `.spec.ts`) and `billing-provider.registry.coverage.spec.ts` (modify: `USD_FAKE` served, removed from the allow-list)
- `apps/backend/src/contexts/billing/infrastructure/providers/fake-billing.provider.contract.spec.ts` (the shared-suite wiring) and `fake-billing.provider.contract.integration.spec.ts` (modify: the USD leg; the assertion at `:36` that USD is unsupported is replaced, BR behavioural coverage kept) and `billing-provider.registry.spec.ts` (its `it.each` block at `:34-40` asserts "has no adapter yet" for `USD_FAKE`, `BRL_ASAAS_SANDBOX` and `USD_STRIPE_TEST`: only the `USD_FAKE` row is replaced, the others stay until S05)
- `docs/TESTING_STRATEGY.md` (modify)

**Acceptance criteria — product:**
- [ ] A local US subscription can be issued a taxless charge against `USD_FAKE`; nothing for a Brazilian tenant changes.

**Acceptance criteria — technical:**
- Unit: [ ] the whole suite passes for `BRL_FAKE` unchanged and for `USD_FAKE`; [ ] the PaymentIntent lookup resolves a refund and a dispute to our charge and answers "none" for an unknown one, in the fake and through the suite capability; [ ] `findChargeByReference` takes the customer id; [ ] a void of an already-void invoice is an idempotent re-read; [ ] a missing email's outcome and error code are asserted; [ ] the USD fake accepts a USD charge with no tax id and rejects a non-USD one, while the BR fake still requires a tax id and BRL; [ ] a refund and a dispute event that name only a PaymentIntent map to the right fact, a lost dispute is a chargeback and a won one is not, a failed payment leaves the charge open, and a missing email raises a typed error before the call; [ ] a paid invoice cannot be voided (`ChargeAlreadyPaidError`); [ ] `findChargeByReference` returns every match for the reference (the reference is the charge id, unique across tenants: the port has no tenant argument, so isolation is by id, stated and not tested as a filter).
- Integration: [ ] `fake-billing.provider.contract.integration.spec.ts` issues a US charge through the real issue path (a product-path test for the product criterion above); the real-inbox webhook leg for USD is S06's, which makes the processor provider-aware.
- Tenant isolation: [ ] the existing fake tenancy cases pass for the USD instance.
- [ ] **BR non-regression:** BR behaviour and its coverage are preserved; only the two assertions that USD is unsupported change. Two fake instances keep independent state (a test proves a charge in one is invisible to the other).
- [ ] The identity's tax-id type and account id reach both providers' `ensureCustomer` (test for `EIN` and `OTHER`).
- [ ] `registry.coverage.spec.ts`: `USD_FAKE` no longer in the allow-list.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

---

### M28-S03 — Stripe secrets, provider-config guard and env contract **[infra]**

**Agent:** `devops + backend-ts`
**Complexity:** M
**Docs to load:** `infra/terraform/README.md` § New-resource PR-sequencing playbook and § IAM binding review discipline, `docs/ENGINEERING_RULES_INFRA.md` § Billing configuration, `docs/RUNBOOKS.md` § Billing (secret rotation), M26-S01 and M26-S37 (the same shape for Asaas).
**Dependencies:** M28-S01.
**Pattern:** The Asaas configuration path: a Secret Manager entry per key, a factory provider over `ConfigService`, a guard that refuses a live key outside production, `env-contract` as the single schema.

**Description:**
Add `stripe-secret-key` (backend) and `stripe-webhook-secret` (**BFF**, where the signature is verified, S06) **the way Asaas is provisioned** (M26-S01): the containers live in the shared `base_secret_ids`, so they exist in **both** projects; the Foundation grants and the `secret_env_vars` wiring are added in **both** env roots (inert in production while `bootstrap_mode` is true); **only the staging value is populated here** (Stripe test values), and populating the production value, and checking it is non-empty before `bootstrap_mode` ends, is an item of the later production-activation story (a zero-version production secret would otherwise fail a deploy). **The staging webhook endpoint is created through `POST /v1/webhook_endpoints`, which returns its signing secret and honours `api_version` and `enabled_events`** (URL: the staging web origin plus `/v1/public/billing/webhooks/stripe`; `enabled_events` exactly the eight events that `docs/STRIPE_PROVIDER.md` § Event dispositions for the normalizer marks as acted on: `invoice.paid`, `invoice.voided`, `charge.refunded`, `refund.created`, `refund.updated`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`; **registered with an explicit `api_version` equal to the `Stripe-Version` constant this story defines (`2026-12-16.endive`, § 1 (item 7)) and S05 imports**, because an endpoint without one follows the account default, `docs/STRIPE_PROVIDER.md` § 1 (item 7); the same applies to the production endpoint later) and stores that endpoint's signing secret as the `stripe-webhook-secret` value; deliveries fail until S06 merges, which is harmless in test mode. Foundation and env roots must change together (`env-contract` is all-or-nothing, `infra/terraform/README.md`). Follow the playbook's safe three-PR sequence with the populate step on its own line: `gcloud secrets versions add` right after the accessor-grant PR, because a zero-version secret fails exactly like a missing grant. Add a key-prefix check beside `provider-config.guard.ts` (the guard today decides on the merchant-profile key, `provider-config.guard.ts:3-25`, and never sees an API key) so a configured Stripe key is checked by environment mode (a `sk_live_` key refused outside production, a test key refused in production), proven through the factory in `billing-config.providers.ts` with a real configured key and not only the guard in isolation, `billing-config.providers.ts`, the backend and BFF env validation (both variables **optional** in every environment, like `ASAAS_*`, so a production deploy with the inert empty containers still boots) and `.env.example`. The weekly Stripe leg and its repository secret move to S05, which is the story that can run it. **The staging value is not the S01 probe key** (that full `sk_test_` key is rotated first, Known open items 4) and the key's permissions are recorded. The three Asaas-only webhook log filters in `infra/terraform/modules/monitoring/billing_alerts.tf` (`billing_webhook_failure`, `billing_webhook_5xx`, `billing_webhook_ok`, each matching `/v1/public/billing/webhooks/asaas`) are extended to the Stripe route in a monitoring-only fourth PR, so a failing Stripe webhook pages like an Asaas one.

**Backend use case steps:** none. **Backend HTTP surface:** none. **New migration / i18n keys / env vars / feature flags:** env vars `STRIPE_SECRET_KEY` (backend), `STRIPE_WEBHOOK_SECRET` (BFF); no migration, i18n or flag.

**Files to create/modify:**
- `infra/terraform/modules/monitoring/billing_alerts.tf` (+ its `terraform test`) (modify: the Stripe route in the three webhook filters), `apps/backend/src/contexts/billing/infrastructure/providers/stripe-api-version.ts` (new: the one `Stripe-Version` constant)
- `infra/terraform/modules/secrets/main.tf` (`base_secret_ids`), `infra/terraform/foundation/modules/runtime-identities/main.tf` and `foundation/envs/{staging,prod}/main.tf`, `infra/terraform/envs/{staging,prod}/main.tf`, `infra/terraform/SECRETS.md` (modify)
- `apps/backend/src/config/env.validation.ts` (+ spec), `apps/bff/src/config/env.validation.ts` (+ spec) (modify)
- `apps/backend/src/contexts/billing/infrastructure/providers/provider-config.guard.ts` (+ `.spec.ts`), `apps/backend/src/contexts/billing/infrastructure/config/billing-config.providers.ts` (modify)
- `apps/backend/.env.example` and the BFF env example (modify)
- `docs/RUNBOOKS.md`, `docs/ENGINEERING_RULES_INFRA.md` (modify)

**Acceptance criteria — product:**
- [ ] Staging can read the Stripe test keys and a staging webhook endpoint exists with its signing secret stored and an explicit `api_version` (read back with `GET /v1/webhook_endpoints/{id}`); production gains inert, empty containers and wiring only (no live key, no live endpoint).

**Acceptance criteria — technical:**
- Unit: [ ] guard: a live key outside production refused, a test key in production refused, a missing key allowed (the adapter is then simply not served: skip-and-log); [ ] env-contract specs cover both variables in the right app only.
- [ ] Env validation accepts both variables unset in production (boot test).
- [ ] No secret value or signing secret in a log or error.
- [ ] The populated staging key is not the S01 probe key, and the endpoint's `enabled_events` and `api_version` read back as specified.
- [ ] A non-2xx Stripe webhook delivery is counted by the failure and 5xx metrics (the module's `terraform test` asserts the filters name both routes).
- [ ] `terraform fmt`, `validate` and the module `terraform test` suites pass; Checkov and tfsec clean on the change.

**IAM / permissions:** `secretAccessor` for the backend runtime service account on `stripe-secret-key` and for the BFF runtime service account on `stripe-webhook-secret`, in both projects (as Asaas); only the staging values are populated; no Pub/Sub, no new topic.
**Live-verification check (phase by phase, never all in the first PR):** after PR1 and its apply, `gcloud secrets describe` shows both containers in staging; after PR2, the grants resolve (`gcloud secrets get-iam-policy`); after the populate step, `gcloud secrets versions list` shows an enabled version of each; after PR3 merges and deploys, the backend and BFF revisions are healthy with the secrets mounted (no `secret_env_vars` hazard).
**PR sequence:** 3 PRs per the playbook's safe row: (1) secret containers, (2) the accessor grants, (3) the app wiring (`secret_env_vars`, env contract, guard) after the populate step; plus a monitoring-only PR (4) for the alert filters, independent of the secret sequence. `infra-app-mix-ok` is stated at discovery from the actual diff.

---

### M28-S04 — Tax schema: `charges.tax_amount_minor`, the relaxed `amount_minor` and `charge_tax_lines` ⏸ Deferred (2026-12-28)

> **Deferred (2026-12-28, by the M28-S01 probe):** Stripe Tax is not supported for Ikaro's Brazilian account, so M28 issues taxless invoices and nothing here is needed (`docs/STRIPE_PROVIDER.md` § 1 (item 1); with no tax the invoice total equals the subtotal, so `amount_minor` stays non-null). **Reopen when** a US tax source exists (a US entity such as Atlas, or another tax source, plus the accountant's decision: Known open items 3). The body below is the design kept for that day; S05 to S11 do not depend on it.

**Agent:** `backend-ts`
**Complexity:** L
**Docs to load:** `docs/DATABASE_SCHEMA.md` § Schema: `billing` (`charges` slice E columns at `:1414-1416`, `charge_tax_lines` at `:1455`, the BILLING purge step at `:1512`), `docs/DOMAIN_MODEL.md` § Charge, `docs/ENGINEERING_RULES_BACKEND.md` § A wholesale-replaced child collection and § Migration backfills, `docs/ANTI_PATTERNS.md` § A plain `ALTER TABLE`, `docs/DEFINITION_OF_DONE.md` § Migration history — pre-production exception.
**Dependencies:** M28-S01 (what the breakdown carries), M28-S02 (the widened port shape).
**Pattern:** Expand-only migration; an immutable child collection of the `Charge` aggregate, the same shape as `charge_lines` (composite FK, tenant-first, written once). The canonical doc, not the discovery, is the schema.

**Description:**
One expand migration adds the slice-E persistence (`docs/DATABASE_SCHEMA.md:1284`: "`tax_amount_minor` etc. do not exist until slice E"): `charges.tax_amount_minor` (BIGINT, nullable, the immutable tax snapshot written once at finalization), the relaxation of `charges.amount_minor` to nullable for a charge the provider finalizes (**`[DESIGN]`, Known open items 6**: S04's discovery confirms nullable against every reader of `amountMinor`, BR is never null, or picks store-subtotal-then-overwrite), and the new `billing.charge_tax_lines` table exactly as the canonical doc specifies (`tenant_id`, `charge_id`, `jurisdiction`, `tax_type`, `rate_basis_points` nullable, `amount_minor`, `provider_calculation_id`; PK `(tenant_id, charge_id, jurisdiction, tax_type)`; composite FK `(tenant_id, charge_id)`). A `CHECK`, if any, on an existing live table follows the `NOT VALID` + `VALIDATE` split. The `Charge` aggregate carries the tax lines and `taxMinor`, validated to sum; the repository writes them with the charge and reads them back. **Purge:** `charge_tax_lines` is **kept**, like `charges` and `charge_lines`, for fiscal reasons (the BILLING step anonymizes in place, `docs/DATABASE_SCHEMA.md:1512`); S04 makes the purge data map and its spec say so and adds nothing that deletes them. No `feature_prices.tax_behavior` column (the per-country fact stays in `CountrySpec.taxBehavior`, M26-S23).

**Backend use case steps:** none (persistence only). **Backend HTTP surface:** none. **New migration / i18n keys / env vars / feature flags:** one migration (next free global timestamp across every context, re-checked at discovery); no i18n, env or flag.

**Files to create/modify:**
- `apps/backend/src/contexts/billing/infrastructure/migrations/<next free timestamp>-AddChargeTaxSchema.ts` (new)
- `apps/backend/src/contexts/billing/infrastructure/entities/charge.entity.ts` (modify), `charge-tax-line.entity.ts` (new), `apps/backend/src/contexts/billing/billing-entities.ts` (modify). A nullable `amount` is a type-breaking change across `Charge.amount` (a non-null `MinorAmount`), `charge.types.ts`, the mapper, `typeorm-charge.job-queries.ts` and `ApplyChargeFactService`: the story lists each compile error it causes
- `apps/backend/src/contexts/billing/domain/charge-tax-line.ts` (+ `.spec.ts`) (new), `charge.aggregate.ts` (+ specs), `charge.types.ts` (modify)
- `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-charge.mapper.ts`, `typeorm-charge.repository.ts`, `typeorm-charge.operator-summary.ts` (+ specs) (modify)
- `apps/backend/src/contexts/billing/domain/billing-purge-tables.ts` and the BILLING purge-step spec (modify: the table is listed as retained)
- `apps/backend/src/test/integration-global-setup.ts` and the persistence-bypass registrations (modify), the charge builder (modify: tax lines default empty)
- `docs/DATABASE_SCHEMA.md` (modify: the columns and table are now created), `docs/DOMAIN_MODEL.md` (verify)

**Acceptance criteria — product:**
- [ ] No visible change; existing charges read back with no tax lines and unchanged amounts.

**Acceptance criteria — technical:**
- Unit: [ ] the aggregate rejects tax lines whose sum differs from `taxMinor`; [ ] BR charges keep `taxMinor = 0`, no lines and a non-null amount.
- Integration: [ ] a charge with two tax lines round-trips; [ ] the composite FK rejects a line pointing at another tenant's charge; [ ] a snapshot is written once and a rollback of the surrounding transaction leaves none.
- Tenant isolation: [ ] tenant B cannot read tenant A's tax lines through the repository.
- [ ] **Retention:** after the BILLING purge step the tenant's `charge_tax_lines` rows still exist (extends the purge spec) and nothing deletes them.
- [ ] **Every reader of `amountMinor` is enumerated and its behaviour for an unfinalized (null) amount is specified and tested** (known readers: `typeorm-charge.operator-summary.ts:52` turns null into zero, `billing-summary.helper.ts:187-188` dereferences it); BR amounts are never null.
- [ ] Existing rows: verified by a real-environment before/after check recorded in the story (a charge written before the migration reads back identical), not a migration spec (`docs/ENGINEERING_RULES_TESTING.md` § Migration specs); the normal repository tests are kept.
- [ ] Migration follows `docs/ENGINEERING_RULES_BACKEND.md`; the `docs/DATABASE_SCHEMA.md` rows match it.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

---

### M28-S05 — `StripeBillingProvider`, its event normalizer and the weekly Stripe leg **[GATE]**

**Agent:** `backend-ts + devops`
**Complexity:** L
**Docs to load:** the Stripe provider doc (S01), `docs/TECH_STACK_DECISIONS.md` § 10, `docs/TESTING_STRATEGY.md` § Testing the billing provider, `docs/ENGINEERING_RULES_BACKEND.md` § OpenRouter chatbot outbound HTTP resilience — connect-timeout, retry classification, and provider selection, `docs/API_CONTRACTS.md` § Provider port, `docs/USE_CASES.md` UC-114 A5 and UC-119, M26-S37 (the Asaas adapter this mirrors).
**Dependencies:** M28-S01, M28-S02 (the contract suite and the widened identity), M28-S03 (config, secrets, guard). (S04 is deferred: no tax.)
**Pattern:** Adapter implementing `BillingProviderPort` (Strategy per provider); the same contract suite runs against the fake and the adapter; a scheduled workflow runs the test-mode leg.

**Description:**
Implement the port against Stripe. `ensureCustomer` (the tax-id type and account id arrive through S02's widened identity): the stored customer id updates, else look up by our reference **before** creating and recover from a first-call race or timeout (the port's rule, `billing-provider.port.ts:100-105`); the US address; the EIN sent as `us_ein` **only** when the identity's type is `EIN`, in the dashed form `12-3456789` (the only form probed, and an invalid value answers 400 `tax_id_invalid`, § 1 (item 14)), which maps to a typed non-fatal outcome: the customer is still created, without the tax id (`OTHER` is never sent as `us_ein`); our tenant and account ids in `metadata`. `createCharge`: a **taxless** USD Stripe Invoice with our line items (`currency: 'usd'` set explicitly, `automatic_tax.enabled = false`, no `tax_code`: Stripe Tax is unavailable to the account, `docs/STRIPE_PROVIDER.md` § 1), `collection_method = send_invoice`, `days_until_due`, `payment_settings.payment_method_types = ['card']` (otherwise Pix is offered), a customer email that the identity guarantees (a missing one fails typed before the call), our charge id and the step as the idempotency key of **each** request (a key reused with different parameters answers 400, § 1 (item 12)) and our charge id in `metadata`, then finalize with `auto_advance=false` (Ikaro delivers the link itself; `/send` is never called); because it is several Stripe requests, each step is idempotent and a failure **between steps resumes from the invoice found by reference**: S01 proves the primitives and this story specifies and tests the recovery algorithm per step (an ambiguous per-line create, pagination, eventual visibility, an expired idempotency key; several matches are allowed by the port, `billing-provider.port.ts:121-128`) so no duplicate line, invoice or half-finalized bill results; returns `providerChargeId`, the hosted URL, the total and an empty tax breakdown; the port's required `returnUrl` is ignored (S01 recorded no return redirect for a hosted invoice, so the harness answers `'NOT_SENT'` for it and the page polls, S10); a zero-total invoice finalizes straight to `paid` and is never sent to Stripe as a charge. `fetchChargeStatus` (the invoice with `expand[]=payments.data.payment.payment_intent`, then the charge for `REFUNDED` and `PARTIALLY_REFUNDED`, then the dispute when the charge is disputed for `CHARGEBACK` and `disputeOpen`: the invoice stays `paid` after a refund or a lost dispute, `docs/STRIPE_PROVIDER.md` § 1 (item 17)); `cancelCharge` (void; a paid invoice raises `ChargeAlreadyPaidError` after a re-read, and an already-void invoice is an idempotent re-read, § 1 (item 9)); `regeneratePaymentLink` re-reads the invoice and returns its current `hosted_invoice_url` (the URL differs on every read and earlier values keep working, § 1 (item 16); expiry cannot be observed in test mode, NR-4 and gate G4), and the adapter stores **no expiry** (`paymentUrlExpiresAt` stays `null`), so the manager path reuses the stored link and never treats it as dead; `findChargeByReference` (every match: it lists the customer's invoices and filters on `metadata.chargeId`, never the search endpoint, § 1 (item 11); the customer id comes from S02's widened port); `readAccountHealth` and `reenableWebhookQueue` as the probe found them (mapped, or "not applicable" documented). Every request carries the API version pinned by S01 (`Stripe-Version`), one constant that S03's endpoint registration shares (a request header never pins a webhook payload, `docs/STRIPE_PROVIDER.md` § 1 (item 7)). `parseWebhook` **only normalizes** (the signature was verified by the BFF; refund and dispute events are linked to our charge by the fields S01 recorded, and when the body alone is not enough the story says where the extra lookup happens, never inside the stateless `parseWebhook`): `invoice.paid`, `invoice.payment_failed`, `invoice.voided`, `charge.refunded`, `refund.*`, `charge.dispute.*` map to the existing facts, `charge.refunded`, `refund.*` and `charge.dispute.*` carry the charge and PaymentIntent but never our invoice or reference (no `invoice` field, metadata empty, and the dispute events carry no `customer` either), so the normalizer emits the PaymentIntent id in the field S02 added and the processor resolves our invoice through the lookup S02 added to the port, which this adapter implements (`GET /v1/invoice_payments?payment[type]=payment_intent&payment[payment_intent]=…`, then `metadata.chargeId`), never inside the stateless `parseWebhook`; `invoice.payment_failed` and `invoice.payment_action_required` map to `Ignored` (logged) per Known open items 8, `charge.dispute.closed` with `lost` maps to the chargeback fact and with `won` to nothing, `refund.failed` to `Ignored` with a log (NR). Every other event the probe saw (`invoice.created`, `.updated`, `.finalized`, `.payment_succeeded`, `.marked_uncollectible`, `.sent`, `.deleted`, `charge.succeeded`) has its disposition and reason in `docs/STRIPE_PROVIDER.md` § 2 (Event dispositions for the normalizer), and S05 implements that table. The normalizer only maps; the state outcomes (a partial refund or an open dispute does not suspend, a confirmed full reversal does, except the first invoice during a trial, `docs/RUNBOOKS.md:420`) are proven by S06's integration tests through the processor, per `docs/USE_CASES.md` UC-114 A5. `invoice.payment_failed` follows Known open items 8.
Register `USD_STRIPE_TEST` outside production and `USD_STRIPE_LIVE` in production when `STRIPE_SECRET_KEY` is set (the same adapter, like `BRL_ASAAS_LIVE`); with S02's `USD_FAKE` the registry then serves **every key reachable in each environment** (local `USD_FAKE`, staging `USD_STRIPE_TEST`, production `USD_STRIPE_LIVE`) and `KEYS_WITHOUT_ADAPTER_YET` is **empty**. Append the adapter path to every `externalSideEffectPorts` entry except `parseWebhook`. Every request has an explicit timeout; no secret, tax id or URL in a log or error. Add the Stripe leg to `weekly-billing-contract.yml` with one repository secret (the test key); the leg is not a required check, and the workflow never echoes the hosted URL (it carries a token and the repository is public) and masks it before use. The purge provider-call budget (`PURGE_PROVIDER_CHARGE_RESERVE_MS`, `billing-constants.ts:161-166`) is sized for three sequential 8 s Asaas calls; Stripe's `fetchChargeStatus` is two or three reads plus a possible void, so the budget is reviewed against it and the review stated in the PR (changed only if it does not hold).

**Backend use case steps:** none (adapter). **Backend HTTP surface:** none. **New migration / i18n keys / env vars / feature flags:** none (env from S03); a `package.json` change only if the SDK is chosen (`[DESIGN]`, Known open items 5); one GitHub repository secret (manual step stated explicitly).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/infrastructure/providers/stripe-billing.provider.ts` (new) with `stripe-billing.provider.customer.spec.ts`, `.charge.spec.ts`, `.status.spec.ts`, `stripe-http.client.ts` (+ `.spec.ts`) or the SDK wrapper, `stripe-payload.mapper.ts`, `stripe-recorded-fixtures.ts`
- `apps/backend/src/contexts/billing/infrastructure/providers/stripe-event-normalizer.ts` (+ `.spec.ts`) (new)
- `apps/backend/src/contexts/billing/infrastructure/providers/stripe-billing.provider.contract.spec.ts` and `.contract.tagging.spec.ts` (new: the test-mode harness, runs only when the env is present) and `apps/backend/src/test/contracts/stripe-test-billing-provider.harness.ts` (new)
- `apps/backend/src/contexts/billing/infrastructure/providers/billing-provider.registry.ts` (+ `.spec.ts`) and `billing-provider.registry.coverage.spec.ts` (modify: allow-list empty)
- `apps/backend/src/contexts/billing/billing.module.ts` (modify: wiring)
- `packages/architecture-check/architecture-policy.json` (modify: the adapter path on each `externalSideEffectPorts` entry, including S02's lookup)
- `apps/backend/src/contexts/billing/domain/billing-constants.ts` (modify only if the purge budget review says so)
- `.github/workflows/weekly-billing-contract.yml` (modify: the Stripe leg)
- the Stripe provider doc, `docs/TESTING_STRATEGY.md`, `docs/CI_CD_PIPELINE.md`, `docs/GITHUB_WORKFLOWS_GUIDELINES.md`, `docs/API_CONTRACTS.md` § Provider port, `docs/RUNBOOKS.md` (the repository-secret rotation entry) (modify)

**Acceptance criteria — product:**
- [ ] A US charge created at Stripe test mode returns a payable hosted link and a total equal to its subtotal with no tax lines; proven by the workflow's live leg (create, fetch the invoice as `open`, GET the hosted URL and get a page, void), not by fixtures alone. Nothing changes for Brazilian tenants.

**Acceptance criteria — technical:**
- Unit: [ ] `ensureCustomer` with and without a stored id, lookup-before-create, race and timeout recovery, `EIN` → `us_ein` and `OTHER` never; [ ] `createCharge`: line items, `currency`, `automatic_tax` off, card-only `payment_settings`, `send_invoice`, a missing email failing typed, the idempotency key, no drift in minor units, and a failure **after each step** resumes without a duplicate invoice; [ ] void of a paid invoice → `ChargeAlreadyPaidError`; [ ] the normalizer's full table, duplicate and out-of-order delivery, partial refund and open dispute do not suspend, confirmed full reversal does, a refund and a dispute event resolved through the PaymentIntent lookup (and an unresolvable one acknowledged, never throwing), a lost dispute → chargeback and a won one → nothing; [ ] the auto-billing methods answer unsupported, reference lookup pages through every match, account health is mapped as the probe found; [ ] no secret, tax id or URL in any error or log line; [ ] every request has an explicit timeout.
- Unit (status and edges): [ ] `fetchChargeStatus` makes two reads for a paid or refunded invoice and three when disputed, the expand stops at four levels, a won dispute leaves the charge `PAID`, `needs_response` and `under_review` give `disputeOpen`, a lost one gives `CHARGEBACK`, a partial refund (`amount_refunded` 1000 of 6800) is `PARTIALLY_REFUNDED`, and `externalReference` comes from `metadata.chargeId`; [ ] void of an already-void invoice re-reads and does not throw; [ ] `tax_id_invalid` creates the customer without a tax id; [ ] the invoice is finalized with `auto_advance=false` and `/send` is never called; [ ] recovery lists by customer and never uses search; [ ] `regeneratePaymentLink` returns the re-read URL and no expiry is stored; [ ] the weekly workflow prints no hosted URL.
- Integration: [ ] the contract suite passes for `USD_STRIPE_TEST` with the harness present and skips cleanly without it.
- Tenant isolation: [ ] lookups key on the charge id and the tenant and account `metadata`, never on a name.
- [ ] **BR non-regression:** the Asaas specs are unchanged and green.
- [ ] `registry.coverage.spec.ts`: the allow-list is **empty**, every key reachable per environment is served.
- [ ] The Stripe leg ran green **before PR2's merge review** on a revision holding both the adapter and the workflow (dispatched from PR2's branch with the test secret) and again after the merge: record each run id and the executed-case count (the skip guard in `weekly-billing-contract.yml`), not only "green"; if it cannot run before the merge it is a stuck condition, reported.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit`, lint and `architecture-check` clean.

**IAM / permissions:** one GitHub repository secret (the Stripe test key only); no cloud IAM change.
**Live-verification check:** `gh workflow run weekly-billing-contract.yml --ref <pr2-branch>` before PR2's merge review, then from `main` after it; the run log shows the Stripe cases by name and a non-zero executed count.
**PR sequence:** 2 PRs: PR1 (app) the adapter, normalizer, registry and policy, reviewed with the harness run locally against the staging test key (command recorded in the PR); PR2 (devops, workflow only) the weekly leg and the repository secret. The pre-merge workflow run is **PR2's gate**: PR2's branch is cut from `main` after PR1 merged, so a dispatch from it holds both the adapter and the Stripe leg; the post-merge run from `main` is an additional check.

---

### M28-S06 — Stripe webhook: BFF route with signature check and the provider-aware processor

**Agent:** `backend-ts + bff-ts`
**Complexity:** M
**Docs to load:** the Stripe provider doc, `docs/BFF_ARCHITECTURE.md` § Module & Controller Naming Conventions, `docs/API_CONTRACTS.md` § Provider webhooks and § Internal backend endpoints, `docs/DOMAIN_EVENTS.md` (billing), M26-S04 (the Asaas webhook this mirrors).
**Dependencies:** M28-S05.
**Pattern:** Public provider-called BFF controller in its own file that authenticates the delivery and forwards JSON to the internal route; the adapter normalizes; the existing inbox dedupe by provider event id.

**Description:**
Add `POST /v1/public/billing/webhooks/stripe` in its own controller file. **The BFF verifies the signature** (`Stripe-Signature`, HMAC-SHA256 over `t.payload` of the **raw body**, 5-minute tolerance, timing-safe, `STRIPE_WEBHOOK_SECRET`; the header carries `t`, `v1` and also a `v0` entry, and only `v1` is verified; the route accepts `Content-Type: application/json; charset=utf-8`, § 1 (item 6)), exactly where the Asaas token is checked; **the live BFF parser reads JSON for every webhook path before the controller runs (`body-limits.ts:17-42`), so the route gets its own bounded (64 KB) raw-byte path**, Asaas behaviour unchanged, and a test pins that the bytes reaching the check are the bytes Stripe sent, **through the public web gateway too** (`apps/web/app/v1/[...path]/route.ts:52-79`). A bad, stale or missing signature answers **`401`** and forwards nothing; success is exactly **`200`** after the transaction commits (never `201`/`204`); a duplicate, an unknown target and an event Ikaro does not act on are acknowledged `200` (an unknown target writes no inbox row), as the canonical contract states (`docs/API_CONTRACTS.md` § Provider webhooks). The BFF forwards the JSON to `POST /internal/billing/webhooks/stripe` (a new provider slug in `WEBHOOK_PROVIDER_BY_SLUG` and `WebhookProviderSlugSchema`). **The processor is made provider-aware:** `ProviderWebhookProcessorService.parse` resolves the adapter of the delivery's own provider, no longer always the BR one (`provider-webhook-processor.service.ts:126`); an `InvalidProviderWebhookError` there now means an authenticated but malformed body, which stays acknowledged `200` and reconciled, because the BFF already authenticated it (UC-114 A8). A refund or dispute fact whose PaymentIntent resolves to no charge of ours is acknowledged `200` and logged without an inbox row (the processor calls the PaymentIntent lookup S02 added to the port, `docs/STRIPE_PROVIDER.md` § 1 (item 5)), so a later redelivery can still be applied once the charge exists. `PaymentChargeback` and `NormalizedChargeStatus` stay as they are: only a `lost` dispute is a chargeback and `disputeOpen` already exists (`docs/STRIPE_PROVIDER.md` § 1 (items 10 and 17)). The normalizer reads the shapes recorded under the pinned `api_version`; what a delivery carrying another version does (logged and not applied, or applied) is decided here, because an endpoint left without a pin follows the account default (`docs/STRIPE_PROVIDER.md` § 1 (item 7)).

**Backend use case steps:** none new; `process-provider-webhook.use-case.ts` is reused. **Backend HTTP surface:** extends the existing `InternalBillingWebhookController` (`internal/billing/webhooks/:provider`) with the `stripe` slug and the processor change; exact shape confirmed at `/story-discovery`. **BFF endpoint spec:** `POST /v1/public/billing/webhooks/stripe`, `@Public()`, `@SkipThrottle()`, `@HttpCode(200)`, header `Stripe-Signature`, `401` on a failed check, no `@BypassWebOnlyGuard()`. **New migration / i18n keys / env vars / feature flags:** none (env from S03).

**Files to create/modify:**
- `apps/bff/src/features/billing/billing.stripe-webhook.public.controller.ts` (+ `.spec.ts`, `.component.spec.ts`) (new: its own file like the Asaas one), the raw-body setup for that route (modify the BFF bootstrap or module), `apps/bff/src/features/billing/billing.module.ts` (modify)
- `apps/backend/src/contexts/billing/infrastructure/controllers/internal-billing-webhook.controller.ts` (+ spec) and the slug map and schema (modify)
- `apps/backend/src/contexts/billing/application/services/provider-webhook-processor.service.ts` (+ specs) (modify: provider-aware parse)
- `apps/bff/src/shared/http/body-limits.ts` (+ a new `body-limits.spec.ts`, none exists today) (modify: the route-specific raw path)
- `apps/web/app/v1/[...path]/route.ts` (+ spec) (verify, modify only if the bytes are not preserved)
- `apps/backend/http/billing/webhooks.http` and `apps/bff/http/billing/webhooks.http` (modify: a signed example)
- `docs/API_CONTRACTS.md` (the `stripe` route is now built; its Authenticity, Processing and port-comment lines and UC-114's main flow were already corrected to the BFF-only check at the M28 audit, verify them), `docs/DOMAIN_EVENTS.md`, the Stripe provider doc, and any other list that names the Asaas webhook route (grep `webhooks/asaas`; the BFF marks it `@Public()` on `billing.webhook.public.controller.ts`, and the log-based alerts are S03's) (modify)

**Acceptance criteria — product:**
- [ ] A paid Stripe test invoice marks the charge paid on staging (observed by S11).

**Acceptance criteria — technical:**
- Unit (BFF): [ ] valid, bad, stale and missing signature (`401`, nothing forwarded); [ ] `STRIPE_WEBHOOK_SECRET` unset fails closed (`401`, backend not called), like the Asaas route; [ ] a body over 64 KB is refused; [ ] a regression test proves the bytes checked are the bytes sent, and the Asaas route is unchanged; [ ] `200` and the headers on success.
- Unit (BFF, header shape): [ ] a header with `v0` and `v1` verifies on `v1` only; [ ] the raw route accepts `application/json; charset=utf-8`; [ ] a delivery whose `api_version` differs from the pinned one follows the decision made here (logged and not applied, or applied) and is tested.
- Unit (backend): [ ] the processor parses with the adapter of the delivery's provider (a Stripe body is never parsed by the BR adapter, an Asaas body never by Stripe's); [ ] the full event table; duplicate and out-of-order delivery; an unknown event ignored; an unknown target acknowledged with no inbox row; [ ] a refund or dispute for a PaymentIntent that resolves to no charge is acknowledged `200` with no inbox row.
- Integration: [ ] a Stripe-shaped fixture through the real inbox turns a charge paid exactly once and is a no-op on redelivery; [ ] a partial refund and an open dispute leave the subscription active and a confirmed full reversal suspends it (except the first invoice during a trial, `docs/RUNBOOKS.md:420`), each with a mismatched amount or reference rejected and a redelivery harmless; [ ] a validly signed malformed or non-object body is acknowledged `200`; [ ] a backend or database failure answers non-2xx so Stripe retries.
- Tenant isolation: [ ] an event whose invoice metadata names tenant A can only affect tenant A's charge.
- [ ] No secret or signature value in a log or error. **BR non-regression:** the Asaas webhook specs are unchanged and green.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

---

### M28-S07 — Store tax on the charge, handle a rejected address at finalization and show tax on every read ⏸ Deferred (2026-12-28)

> **Deferred (2026-12-28, by the M28-S01 probe):** with no tax there is no tax to store, no rejected address at finalization and no hold (`docs/STRIPE_PROVIDER.md` § 1 (items 1 and 13); § 2 (row 6) is NR). **Reopen with S04** when a US tax source exists. The manager-read pieces that still apply to a taxless US charge (the total equals the subtotal, no tax lines) are covered by S10's page and S06's tests. The body below is the design kept for that day.

**Agent:** `backend-ts + bff-ts`
**Complexity:** L
**Docs to load:** `docs/USE_CASES.md` UC-113 (A7, `:2840`, the trial-end wording), UC-115, UC-117, `docs/BUSINESS_LOGIC_REFERENCE.md` § Billing (the recovery-charge hold), `docs/API_CONTRACTS.md` § Billing — Manager API, `docs/ENGINEERING_RULES_BACKEND.md` § Transactions, the Stripe provider doc.
**Dependencies:** M28-S04, M28-S05, M28-S06.
**Pattern:** Reuse the charge-creation service; the provider call stays outside `txManager.run()`; one canonical read endpoint extended, no second one (CLAUDE.md §8).

**Description:**
Carry the provider's breakdown into the charge: `provider-charge-creation.service.ts` stores `taxMinor`, the tax lines and the finalized total (the US total includes tax; BR stays zero and untouched). Handle a rejected billing address at finalization (`ChargeFinalizationFailed` from S06, a create-time `customer_tax_location_invalid`): no new charge status is added, the manager is warned and asked to fix the address, and the next issue-job run retries. **How the hold is stored is the `[DEFERRABLE]` item** (Known open items 2): decided at this story's discovery after reading `period-charge-issuer.service.ts:105-148` (a pending charge is inserted **before** the provider is called, so UC-113 A7's "a trial with this failure has no charge" wording at `docs/USE_CASES.md:2840` is reconciled with the chosen behaviour and the persisted-unissued row is tested; the trial-end and first-plan behaviour and the warning stay as documented, `subscription-sweep-rules.service.ts:173-183`), how `get-billing-summary.use-case.ts:179` decides `addressRequired` (presence only today: it must also reflect a provider rejection) and the retained **draft invoice** (reuse it if S01 showed it can be finalized after the address fix, otherwise cancel and replace it, with reconciliation). **The early-paid-webhook race** is required reading and a required test: a Stripe payment arriving before the charge is READY must not fail `charge-status-verification.ts:18` for amount (the provider total includes tax, the local charge still carries the subtotal); the story specifies how the finalized total is independently established and how a premature delivery recovers (redelivery or reconcile), and does not weaken the amount or reference checks (it states whether the verifier compares against the finalized total or subtotal plus stored tax); **every caller of the shared verifier is covered** (webhook, reconcile, sweep `sweep-one-subscription.use-case.ts:148-180`, cancellation). **The discovery must produce a state table** covering: the durable identity of the retained draft (S02's `ProviderFinalizationFailedError` carries the draft's identity; the retry query excludes a charge that already has a `providerChargeId`, `typeorm-charge.job-queries.ts:44-50`, and the issuer has already advanced its due date, `period-charge-issuer.service.ts:111-116,146-147`), retry eligibility and the lease, stale and duplicate failure events (attempt-aware, so a stale event cannot reassert a hold after the address is corrected), an address update while provider I/O is in flight, crash recovery between steps, and both entry points (first plan and recovery charge). No plausible implementation may strand an invoice or leave two payable ones. The manager reads keep UC-117's division: the **summary** shows the total with tax, the **charge history** shows the jurisdiction lines.

**Backend use case steps:**
1. Issue (existing `issue-charge-for-subscription`): create the charge locally, call the provider outside the transaction, store the finalized total, `taxMinor` and tax lines in one transaction.
2. Finalization rejected: record the hold per the discovery decision, surface `addressRequired` on the summary read, leave the charge unissued.
3. Next issue-job run after the address changes: retry per the retained-draft decision.
4. Paid webhook before READY: apply per the ordering decision.

**Backend HTTP surface:** extends the existing manager charge-history read (`GET /v1/billing/charges`, backend and BFF, manager role, tenant from the JWT) and the billing summary read (`GET /v1/billing/summary`) with the tax fields, response shapes as `docs/API_CONTRACTS.md` § Billing — Manager API; no new route. **New migration / i18n keys / env vars / feature flags:** none expected; an i18n key only if the address-required copy needs a US variant (decided at discovery, both locales).

**Files to create/modify:**
- `apps/backend/src/contexts/billing/application/services/provider-charge-creation.service.ts` (+ spec), `period-charge-issuer.service.ts` (+ spec), `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-charge.job-queries.ts` (+ spec) (modify)
- `apps/backend/src/contexts/billing/application/helpers/billing-summary.helper.ts` (modify: `:83-91,178-198` read the stored tax instead of zero) and the operator summary reader (modify)
- `apps/backend/src/contexts/billing/application/services/apply-charge-fact.service.ts` (+ spec) and `application/helpers/charge-status-verification.ts` (+ spec) (modify)
- `apps/backend/src/contexts/billing/application/use-cases/issue-charge-for-subscription.use-case.ts`, `get-billing-summary.use-case.ts` and the manager charge-history use case (+ specs) (modify)
- `apps/bff/src/features/billing/billing.schemas.ts` (`:130` rejects non-empty tax lines) and `billing.mapper.ts` (`:201` hardcodes them) (+ specs) (modify)
- `packages/types/src/billing.dto.ts` (the charge history item type; `BillingOpenChargeDto` keeps its shape) (modify)
- `apps/backend/http/billing/billing.http` and `apps/bff/http/billing/billing.http` (modify)
- `docs/API_CONTRACTS.md`, `docs/BUSINESS_LOGIC_REFERENCE.md`, `docs/USE_CASES.md` UC-113 A7 (modify)

**Acceptance criteria — product:**
- [ ] A US charge with zero tax has no tax lines and a total equal to its subtotal; one with tax shows its total with tax in the summary and each jurisdiction line in the charge history (UC-117's division, no new summary field).
- [ ] A US manager whose address Stripe cannot use sees a warning and the way to fix it, and the charge is issued on the next run after the fix.

**Acceptance criteria — technical:**
- Unit: [ ] tax lines and total stored with the charge, summing to `taxMinor`; [ ] zero tax → no lines; [ ] a rejected address leaves no new status and sets the address-required answer; [ ] the BFF schema and mapper pass a non-empty `taxLines` through; the summary helper no longer hardcodes zero for US.
- Integration (against the USD fake): [ ] issue, reject finalization, the **persisted unissued row** and the warning, fix the address, reissue; [ ] a tax snapshot is immutable and round-trips through the database; [ ] **early-paid webhook before READY** applies correctly with amount and reference checks intact; [ ] a retained-draft case per the decision.
- Tenant isolation: [ ] tenant B cannot read tenant A's tax lines through the manager read.
- [ ] **BR non-regression:** BR charges unchanged (`taxMinor = 0`, no lines, amounts equal); existing BR specs green.
- [ ] The storage of the hold follows the discovery decision (Known open items 2); the default above applies until then.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

---

### M28-S08 — Operator and simulator US variants

**Agent:** `backend-ts + devops`
**Complexity:** S
**Docs to load:** `docs/USE_CASES.md` UC-138, `docs/RUNBOOKS.md` § Billing, `docs/TESTING_STRATEGY.md` § Testing the billing provider — fake, sandbox, contract suite and clock.
**Dependencies:** M28-S02, M28-S06 (the simulator's events go through the provider-aware processor).
**Pattern:** Extend the dev-billing simulator and the seed recipes; no new surface.

**Description:**
UC-138's US variants carried from M26-S13: the simulate and clock tooling works for `USD_FAKE`. The simulator can drive a **paid** and a **disputed** US invoice through the fake Stripe emitter and the normal processor. A **failed** payment follows Known open items 8: `invoice.payment_failed` is `Ignored` and the invoice goes overdue through the existing due-date sweep, which the dev clock drives; the story asserts that state (settled by S01: a failed payment leaves the invoice open, `docs/STRIPE_PROVIDER.md` § 1 (items 4 and 8)). The fake's failure injection drops UC-138's "invalid location" case: no tax validation exists in M28 (§ 2 (row 6)). The simulator controller and DTO (`application/dtos/simulate-provider-event.dto.ts`) select the provider's fake instance for the tenant's charge (S02 provides the two-instance composition; `dev-billing.module.ts:31-32` injects one fake today). UC-138's US **with- and without-address** recipes are created in the shared E2E helper, which exists (`apps/web/e2e/helpers/billing/`: the US recipes extend `billing-seed.ts` and `provisioning.ts`, whose tenant creation hard-codes `country_code: 'BR'`), and in the runbook, and a test uses them. The seed recipes and `scripts/billing-*.sh` gain a US row. The RUNBOOKS refund and dispute entries (corrected at promotion) are verified, not rewritten.

**Backend HTTP surface:** reuses the dev-only simulator routes. **New migration / i18n keys / env vars / feature flags:** none.

**Files to create/modify:**
- `apps/backend/src/contexts/billing/infrastructure/dev-billing.module.ts` and the simulator controller and use case (+ specs) (modify: `USD_FAKE`)
- `apps/backend/src/contexts/billing/infrastructure/controllers/**` simulator DTO (`application/dtos/simulate-provider-event.dto.ts`) and controller (+ specs) (modify)
- `apps/web/e2e/helpers/billing/**` (modify: the US recipes in `billing-seed.ts` and `provisioning.ts`; S08 owns them, S10 only consumes them)
- `apps/backend/http/billing/dev-billing.http`, `dev-clock.http` (modify)
- `apps/backend/src/test/utils/seed-billing-tenant.ts` and `scripts/billing-*.sh` seed recipes (modify: a US row), `docs/RUNBOOKS.md`, `docs/TESTING_STRATEGY.md` (modify)

**Acceptance criteria — product:**
- [ ] An operator can simulate a paid and a disputed US invoice, and an overdue one through the dev clock, and see each reach its normal outcome; the US with- and without-address recipes exist and work.

**Acceptance criteria — technical:**
- Unit/Integration: [ ] each simulated outcome drives the same normalized path as the real webhook, through the processor; [ ] the overdue case asserts the charge and subscription state, not only that a call was made; [ ] both providers' simulations are covered together; [ ] the simulator is unreachable in production (existing guard spec extended).
- Tenant isolation: [ ] simulation is scoped to the named tenant's charge.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

---

### M28-S09 — US signup (backend and BFF)

**Agent:** `backend-ts + bff-ts`
**Complexity:** S
**Docs to load:** `docs/USE_CASES.md` UC-127 (A3 trial eligibility, A7 country gate), UC-113, `docs/API_CONTRACTS.md` § Billing — Public Signup API (BFF, no JWT), `packages/i18n/src/country-defaults.ts`, `docs/ERROR_CATALOG.md`.
**Dependencies:** M28-S05 and M28-S06 (the adapter and the webhook must exist before a US trial can be created; S07 is deferred with the tax work).
**Pattern:** Extend the existing validation; no new endpoint. **US signup collects no address**, exactly like Brazilian signup: the manager completes the address on the billing page before the first charge, and the existing address-required notice covers it. **The address requirement itself is a deliberate Ikaro product rule, not a tax rule** (decided 2026-12-28): `hasBillableIdentity()` (`billing-account.aggregate.ts:193-196`) still needs a full address for every country, so a US trial without one is suspended at its end although Stripe needs none while M28 is taxless (§ 1 (item 13)); the rule stays so the identity is complete when tax work starts, and UC-113 and UC-118 say so.

**Description:**
Add `'US'` to `SIGNUP_SUPPORTED_COUNTRIES` (it also gates the public price list, `list-selectable-prices.use-case.ts:60`, so the seeded USD list becomes visible at its list price, with no tax added). The US signup carries the country and an **optional, typed** tax id. **Eligibility policy (decided 2026-12-28):** with no tax id the trial check is Google-only (one trial per Google account); with one supplied the existing tax-id check also applies **to an `EIN` only** (a typed `OTHER` is free text of up to 32 characters and `isTaxIdHeldByUnpaid`, `typeorm-signup-registration.repository.ts`, compares the raw value globally, so one unpaid tenant typing "N/A" would refuse every later US signup that types it; the no-id branch is already Google-only, `reserve-signup-registration.use-case.ts:88-90`); an id added later on the billing page does not retroactively change a trial already granted. The public contract (`docs/API_CONTRACTS.md` signup, which today requires the id) and UC-127 (`docs/USE_CASES.md:3105`) are updated to this in the same change, with UC-127's other BR-only wording (steps 1 and 3, A7 and A9) and a US invalid-EIN flow, with tests for absent, supplied and later-added ids (S10 tests the form side). A supplied id is an `EIN` of nine digits (the validation already exists, `tax-id.vo.ts:43-47`; discovery lists only the real gaps in the signup schemas), and `OTHER` stays accepted and typed, never sent to Stripe as `us_ein` (S05 does the mapping): the type must travel from the BFF signup schema through the internal registration controller and DTO to the value object (`reserve-signup-registration.dto.ts:8`, `internal-billing-registration.controller.ts:57`, `tax-id.vo.ts:57`), with an end-to-end persistence test. ZIP+4 stays accepted in the shared US pattern (no narrowing; Stripe validates no address, § 1 (item 13)). **No migration:** `AllowEinTaxIdType` already allows `CNPJ`, `CPF`, `EIN` and `OTHER` and S01 needs no new type (§ 1 (item 14)). Correct the stale JSDoc and the constant at `billing-constants.ts:96-101`, the hard-coded `SIGNUP_COUNTRIES = ['BR']` of `seed-feature-prices.consistency.spec.ts:10` (so the check covers the US list too) and the `CountrySpec` comment on US `taxBehavior: 'EXCLUSIVE'` (`country-defaults.ts:46-52`): M28 charges no tax, the fact stays for the later tax work. **Production note (Known open items 1):** adding `'US'` opens US signup wherever the code runs; production has no deploy today and the production-activation story owns the gate. **Rollout:** S09 enables the backend before S10's UI exists; an already-open Brazilian signup page and any non-UI caller are unaffected (tested).

**Backend use case steps:** reuse `reserve-signup-registration`, `get-signup-eligibility` and `list-selectable-prices` with US. **Backend HTTP surface:** reuses the existing registration and prices endpoints; the BFF signup schema (`signup.public.schemas.ts`) accepts the US country and the optional typed tax id; exact gaps at discovery. **New migration / i18n keys / env vars / feature flags:** error-code keys in both locales only if a code is added; no migration.

**Files to create/modify:**
- `apps/backend/src/contexts/billing/domain/billing-constants.ts` (+ spec) and `apps/backend/src/contexts/billing/infrastructure/seed-feature-prices.consistency.spec.ts` (modify), `packages/i18n/src/country-defaults.ts` (modify: a comment only)
- `apps/backend/src/contexts/billing/infrastructure/repositories/typeorm-signup-registration.repository.ts` (+ specs) (modify: the held-tax-id check applies to `EIN` only)
- `apps/backend/src/contexts/billing/application/use-cases/reserve-signup-registration.use-case.ts`, `get-signup-eligibility.use-case.ts`, `list-selectable-prices.use-case.ts` (+ specs) (modify, as the gaps need)
- `apps/bff/src/features/platform/signup.public.schemas.ts`, `signup.public.controller.ts`, `signup.service.ts` (+ specs) (modify)
- `packages/validation/src/billing.ts` (+ spec) (modify only for real gaps), `packages/types/src/error-codes.ts` and `packages/i18n/locales/{pt-BR,en}/errors.json` (only if a code is added)
- `apps/backend/src/contexts/billing/infrastructure/controllers/internal-billing-registration.controller.ts` and `apps/backend/src/contexts/billing/application/dtos/reserve-signup-registration.dto.ts` (+ specs) (modify: the tax-id type)
- `apps/backend/http/billing/registrations.http` and `prices.http` (modify)
- `docs/USE_CASES.md` UC-127 and UC-113 and UC-118 (the deliberate address rule), `docs/API_CONTRACTS.md` (modify)

**Acceptance criteria — product:**
- [ ] A guest can start a US trial with the country and an optional EIN; an invalid EIN gets a field error; Brazil is unchanged.

**Acceptance criteria — technical:**
- Unit: [ ] EIN of 9 digits accepted, 8 or 10 rejected, the EIN optional; [ ] `OTHER` accepted and typed; [ ] ZIP+4 still accepted by the shared US pattern; [ ] `SIGNUP_SUPPORTED_COUNTRIES` contains both; the US price list is returned at its list price with no tax added; [ ] an unpaid registration holding `OTHER` "N/A" does not refuse another US signup, while a held `EIN` does; [ ] the seed-consistency spec covers the US list.
- Integration: [ ] a US registration reserves and releases and a US trial is created; [ ] a Brazilian signup issued before the change still completes.
- Tenant isolation: [ ] one tenant's registration cannot be claimed by another.
- [ ] **BR non-regression:** BR signup behaviour is unchanged and its specs green; the one spec asserting US is unsupported (`list-selectable-prices.use-case.spec.ts:214`) is updated.
- [ ] A typed `OTHER` and an `EIN` each persist with their type through to the billing account.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

---

### M28-S10 — US signup and manager billing page (web)

**Agent:** `web-ts`
**Complexity:** M
**Docs to load:** `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`, `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives, `journeys/manager/prototypes/billing/dev-notes.md`, `journeys/guest/prototypes/ikaro-trial/dev-notes.md`, `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys.
**Dependencies:** M28-S09, M28-S08 (it owns the reusable US recipes that S10's E2E uses). S07 is deferred, so S10 reads the existing charge read, which already returns a zero-tax charge.
**Pattern:** Extend the built components with the shared primitives; no new layout; the code wins over a stale prototype.

**Description:**
Offer the United States in the signup country selector with the optional EIN field. **One shared country drives both the price list and the submission** (BR stays the default), the tax-id mask follows the country (`useTrialSignupForm.ts:99` applies the BR mask today), and the price request and the post can never disagree after a country change or a price-fetch failure; show the manager billing page's US shape: four tabs (no automatic-collection tab: `BILLING_TABS` is five tabs for every country today, `model/billing-tabs.ts:3`, and `BillingTabs.tsx`, `BillingTabLabel.tsx`, `BillingSummaryCards.tsx` and `billing-tab-action.ts` draw it or its summary row, so hiding it for the US is new work in those files), no tax labels and no tax lines (US invoices are taxless in M28, `docs/STRIPE_PROVIDER.md` § 1: the total shown is the subtotal), and the "+ imposto calculado na cobrança" wording of the earlier draft is **not** built (a later tax story adds it when tax exists). The US address (state, ZIP incl. ZIP+4) is entered on the billing page's existing address fields. **Copy follows the country and the payment method:** the US price table does not render the `taxExclusive` caption ("Monthly prices, plus taxes.", `en/web.json:666`), the Pix and boleto wording (`pendingBoleto`, `firstChargeBody`, "Pix and boleto can take…", rendered by `BillingSummaryNotices.tsx`) is not shown for a card-only US invoice, and the trial-unavailable banner and the tax-id field errors name the EIN for a US visitor (they are CPF/CNPJ-only today, `en/web.json:748-749,773`). **S01 recorded no return redirect from a Stripe hosted invoice** (S05 ignores `returnUrl`), so the page treats opening the hosted link as the start of its existing awaiting-confirmation poll (UC-119) instead of waiting for `?payment=return`; the exact trigger is confirmed at this story's discovery. **Where the country control lives and how the choice survives the full-page Google redirect** (the details page and the form are separate routes, the details page uses a fixed `SIGNUP_COUNTRY_CODE`, the form's country select is a no-op today, `TrialSignupForm.tsx:152-170`, and the signup session cookie keeps only `{email,name,googleSub}`) **and the signup page language on a country change are decided at this story's discovery.** Check with `/prototype` that the guest US screens draw the optional EIN and that the manager prototype draws the US address fields and no tax lines; a stale prototype is corrected in this story.

**Backend HTTP surface:** none (reads the existing charge read and S09's signup). **Prototype references:** `journeys/manager/prototypes/billing/`, `journeys/guest/prototypes/ikaro-trial/02b-ikaro-trial-details-us.html`, `04g-signup-us-selected.html` (it draws no EIN field and "CPF/CNPJ hidden"), `02c-billing-identity-us.html` (it draws Subtotal, "Texas state sales tax (6.25%)" and Total on every history row) and `02e-billing-identity-us-address-required.html` ("to calculate sales tax"), all corrected here through `/prototype`. **New migration / i18n keys / env vars / feature flags:** new i18n keys in both locales, English key names.

**Files to create/modify:**
- `apps/web/features/platform/api/signup.ts`, the signup form and country selector components, `apps/web/features/billing/model/trial-signup-form.ts`, `components/public/TrialPriceTable.tsx`, `api/public-prices.ts` (+ specs) (modify)
- `apps/web/features/billing/components/BillingPage.tsx`, `BillingChargesTab.tsx`, `BillingAddressFields.tsx`, `BillingPlanTab.tsx`, `BillingTabs.tsx`, `BillingTabLabel.tsx`, `BillingSummaryCards.tsx`, `BillingSummaryNotices.tsx`, `apps/web/features/billing/model/billing-tabs.ts` and `billing-tab-action.ts` (+ specs) (modify)
- `apps/web/app/[slug]/ikaro-trial/page.tsx` (the server price prefetch with `SIGNUP_COUNTRY_CODE`), `apps/web/features/billing/components/public/IkaroTrialDetails.tsx`, `TrialSignupForm.tsx`, `TrialGoogleStep.tsx` and `apps/web/features/billing/api/public-prices.server.ts` (+ specs) (modify)
- `packages/i18n/locales/{pt-BR,en}/web.json` (modify)
- `apps/web/e2e/**` signup and billing specs and helpers, using S08's seed recipe for a US tenant (S10 adds none) (modify)
- `journeys/**` prototype and `dev-notes.md` only where the check finds drift (modify)

**Acceptance criteria — product:**
- [ ] A guest can choose United States and complete the US signup; a US manager sees four tabs and a USD invoice list with no tax label and no tax lines.
- [ ] The Brazilian signup and billing page are unchanged.

**Acceptance criteria — technical:**
- Unit: [ ] the signup form per country with the EIN optional, the mask following the country, and the country-change and price-failure paths; [ ] the signup's retry, release and trial-eligibility paths (UC-127) for a US visitor; [ ] a US charge renders no tax label and no tax line and its total equals its subtotal; [ ] the US labels and totals render; [ ] no hardcoded copy.
- Unit: [ ] a US account shows four tabs and no automatic-collection summary row; [ ] no "plus taxes", Pix or boleto copy for the US; [ ] the EIN trial-unavailable banner; [ ] opening the hosted link starts the awaiting-confirmation poll.
- E2E: [ ] a US signup path; [ ] a US billing page path (four tabs, a USD invoice with no tax line), using S08's seed recipe.
- Tenant isolation: [ ] the signup and the charge reads are covered by S09's and the existing charge read's backend and BFF isolation tests; the web adds no data access of its own.
- [ ] Both locales complete; axe on the new components.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

---

### M28-S11 — Staging US golden path and stale-reference sweep **[GATE]**

**Agent:** `devops + fullstack-ts`
**Complexity:** M
**Docs to load:** `docs/DEFINITION_OF_DONE.md` § stale-reference sweep (the discovery-supersession and symbol searches), `docs/RUNBOOKS.md` § Staging (the shared clock, tenant deletion), M26-S43 and M27-S25 (the staging live-verification and two-day drill forms), the Stripe provider doc.
**Dependencies:** M28-S03 (the staging endpoint), M28-S05 (the weekly run evidence), M28-S06, M28-S08, M28-S09, M28-S10 (S04 and S07 are deferred).
**Pattern:** A checklist gate: every item a verifiable fact with a named check; no feature code. Like M27-S25 it spans two days.

**Description:**
Run the spanning scenario on staging against Stripe test mode with a **disposable** US tenant (never `elviodentista` or `smassagem`): self-signup, the manager enters a US address on the billing page, the issue job is **triggered manually** (the staging clock is shared and forward-only, so it is **not** advanced; if the trial makes the tenant ineligible, the run waits for natural eligibility or uses a tenant provisioned for it, decided at discovery), the hosted link is paid with a test card, the signed webhook lands and the charge is paid, the billing page shows the US shape (four tabs, no tax lines, the invoice total equals its subtotal). Tax is **not exercised and stated so** (Known open items 3 and 7: Stripe Tax is unavailable to the account). Then a manual full or partial refund in the Stripe dashboard and a test dispute (fixtures per `docs/STRIPE_PROVIDER.md` § 5: a dispute needs `pm_card_createDispute` attached to the customer and the invoice paid through `POST /v1/invoices/{id}/pay`, not the 4242 card; a refund and a dispute each need their own paid charge; `winning_evidence` or `losing_evidence` decides the dispute, so the fixtures are a won one, which changes nothing, and a lost one, which suspends outside the trial exception), with the **expected local outcome and alert** per fixture written first, and the tenant's **subscription state stated beforehand** because the first invoice during a trial is the documented exception (`docs/RUNBOOKS.md:420`): a partial refund and an open dispute do not suspend; a confirmed full reversal does outside that exception; the dispute alert fires. Then the stale-reference sweep: grep the literal phrases (`until M28`, `no adapter`, `USD_FAKE throws`, `Stripe is M28`, `no milestone files`, `signature verification inside`, `Stripe adapter verifies`, `Stripe forwards the raw body`, `planned, Billing milestone`) **and** the symbols and concepts (`ProviderNotSupportedError` for US, `KEYS_WITHOUT_ADAPTER_YET`, "planned, not yet built" for the stripe route, slice E markers, which must say **deferred** and never shipped: slice E is the tax work, `docs/DATABASE_SCHEMA.md:1284`, `docs/BOUNDED_CONTEXTS.md:863`) across `docs/`, `journeys/`, `plan/`, `.claude/commands/`, `.copilot/context.md` and code comments, and correct each to the shipped state; the discovery doc keeps its history. **Cleanup:** delete the disposable tenant through the supported path (24 hours of suspension, then the purge); its fiscal rows (`charges`, `charge_lines`) are retained by design and recorded as such. **Not exercised and stated so:** production, `USD_STRIPE_LIVE`, real fees and tax registrations, and the launch gates G1 to G7 of `docs/STRIPE_PROVIDER.md` § 4 (fees and FX, US tax source, hosted-page expiry G4, `refund.failed` and live disputes G5, webhook auto-disable G6, account activation G7), which are recorded as owned by the production-activation story.

**Files to create/modify:**
- the docs, journeys, plan text and command files the sweep finds, `plan/M28-STRIPE-US.md` (evidence), the Stripe provider doc (observations) (modify)

**Acceptance criteria — product:**
- [ ] The scenario passes on staging with evidence recorded in this story (invoice id, charge id, webhook event id, screenshots); the disposable tenant is deleted after the supported wait and its retained rows noted.

**Acceptance criteria — technical:**
- [ ] The refund and dispute outcomes match the expectations written beforehand, including the alert.
- [ ] The sweep's literal and symbol searches return none, or each remaining hit is justified in the story.
- [ ] No production resource is touched; `USD_STRIPE_LIVE` is recorded as not exercised and carried to the production-activation story.
- [ ] The weekly Stripe workflow's latest run id and executed-case count are recorded (S05's bar).
- [ ] `pnpm architecture-check` clean.

**IAM / permissions:** none (read-only `gcloud` and Stripe test-dashboard access by the operator).
**Live-verification check:** the scenario itself on staging with a Stripe test card, plus read-only `gcloud` log reads for the webhook and issue-job lines; no clock advance.
**PR sequence:** PR1, docs only: the evidence and every doc, journey, plan and command-file correction the sweep finds. PR2, only if the sweep finds a stale `.ts` comment (S09 already fixed the known `billing-constants.ts` one): a comment-only code change with its own `/pre-pr`, so PR1 stays docs-only.
