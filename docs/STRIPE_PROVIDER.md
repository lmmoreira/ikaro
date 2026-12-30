# Stripe Provider — Observed Facts, Test-Mode Observations and Launch Gates

> **When to load:** building or changing `StripeBillingProvider`, the Stripe webhook route or normalizer, the Stripe contract suite or the fake `USD_FAKE`; deciding whether a Stripe behaviour is verified; the decision and the port contract are in `docs/TECH_STACK_DECISIONS.md` § 10 and `docs/API_CONTRACTS.md` § Billing; the Asaas equivalent is `docs/ASAAS_PROVIDER.md`.
> **Tags:** backend, testing
>
> **Built so far (M28-S01 to S03):** the event normalizer (`stripe-event-normalizer.ts`, with `stripe-recorded-fixtures.ts`), the `USD_FAKE` provider, the API-version constant (`stripe-api-version.ts`), the Stripe secrets and the API-key guard (`provider-config.guard.ts`). **Not built:** `StripeBillingProvider` (M28-S05) and the Stripe webhook route (M28-S06), so no key resolves to a real Stripe adapter today.

**Audience:** any engineer or AI agent writing code against Stripe. **Scope:** Stripe only (USD, billed from Ikaro's Brazilian account). The M28 milestone is `plan/M28-STRIPE-US.md`; the permanent rationale is `docs/discovery/stripe-us/stripe-us.md`.

**Provenance.** M28-S01 ran the whole flow in the Ikaro Stripe **test-mode** account on **2026-12-28**: plain REST calls (`curl` and Python over HTTPS, the way the adapter will call Stripe), a webhook endpoint registered through the API and pointed at a `cloudflared` quick tunnel to a local listener that verified every delivery with the algorithm the BFF will use, and a headless browser that paid the hosted invoice page with a test card. Scripts, listener, tunnel and the endpoint stayed out of the repository (the endpoint was deleted afterwards). A short second run on the same day, during the PR review, added the read-only charge, PaymentIntent and dispute reads a second endpoint registered with an explicit `api_version`, a test clock moved 35 days and the hosted URLs opened in a browser (§ 1 (items 7, 16 and 17)). Every observed result below is labelled **O** with that date.

**Labels.** **V** = stated in Stripe's documentation, not run here. **I** = inferred. **NF** = not found. **O** = observed in test mode on 2026-12-28. **NR** = not reproducible in test mode: the attempted setup, the reason, the source, the downstream consequence and the owner or gate are written beside it. **An O result is not a production confirmation:** test mode has no real money, the account is not activated (`charges_enabled: false`, card payments `inactive`), and anything that decides money is re-confirmed in the live account before activation (§ 4).

**Never recorded here:** the API key, a webhook signing secret, a `Stripe-Signature` value, the tunnel URL, hosted invoice URLs (they carry a token) or any personal data. Test data used `example.com` addresses and Stripe's documented test cards.

---

## 1. What changed because of the test-mode run

These are the places where the run contradicted or settled an earlier assumption. The adapter, the normalizer and the plan are written from these, not from the documentation rows in § 3.

1. **Stripe Tax is not available to Ikaro's Brazilian account, so `automatic_tax` cannot be used.** `GET /v1/tax/settings` and `GET /v1/tax/registrations` answer 400 "Stripe Tax isn't yet supported for your country" (appendix, tax: settings and registrations), and `POST /v1/invoices` with `automatic_tax.enabled=true` answers 400 `stripe_tax_inactive` ("not supported for your account country", appendix). **The M28 tax design (an adapter that always sets `automatic_tax`, stores Stripe's breakdown in `charge_tax_lines` and shows tax lines) cannot run from this account.** Decided with the owner on 2026-12-28 (option 1): M28 creates **taxless USD invoices** (`automatic_tax.enabled=false`), every charge carries zero tax, and US tax becomes a later, separate decision (a US entity such as Atlas, or another tax source, plus the accountant's call). The tax breakdown shape, `invoice.finalization_failed` and `customer_tax_location_invalid` are therefore **NR** here (§ 2) and **V** in § 3.
2. **`send_invoice` needs a customer email.** Creating an invoice with `collection_method=send_invoice` for a customer without an email answers 400 "The customer needs a valid email when `collection_method=send_invoice`". `ProviderCustomerIdentity.email` is `string | null` (the port allows none, `billing-provider.port.ts:20`), so the adapter must always send one (the account's billing email: Billing has no source of manager emails, the managers' fallback exists only in Notification) or fail with a typed error before the call; an account that needs one and has none is held by `hasBillableIdentity()` (M28-S02) before it reaches the adapter.
3. **The invoice currency must be set to `usd` explicitly.** An invoice created without `currency` took the account's default, `brl`, and a `usd` invoice item was then refused ("You cannot combine currencies on a single invoice"; appendix, currency). The customer has no currency until its first invoice.
4. **Pix is offered on a USD invoice unless the payment methods are pinned.** The first invoice (no `payment_settings`) showed Pix on the hosted page and its PaymentIntent went to `requires_action` with `pix_display_qr_code` (appendix, payment intent of the first invoice), with `invoice.payment_failed` and `invoice.payment_action_required` as events and the invoice left `open`. The adapter pins `payment_settings.payment_method_types = ['card']` on every invoice (the plan's cards-only decision); with it the page offered only "Pay with card".
5. **A refund or dispute event does not name our invoice.** In API version `2026-12-16.endive` `charge.refunded` has no `invoice` field (the Charge object has none in this version) and empty `metadata` (the invoice's metadata does not propagate to the charge); `refund.*` carry `charge`, `payment_intent` and `customer`, and `charge.dispute.*` carry `charge` and `payment_intent` and **no `customer`** (appendix, linkage). `ProviderChargeEventBase.providerCustomerId` is nullable (`provider-events.ts:21`), so a dispute event normalizes with `null` there and every one of the three with a `null` `chargeReference`; the processor fills both from the invoice found through the PaymentIntent. The way back to our charge is `GET /v1/invoice_payments?payment[type]=payment_intent&payment[payment_intent]=<pi>` (O: returns the invoice id), then the invoice's `metadata.chargeId`. `NormalizedProviderEvent` needs `providerChargeId` and `chargeReference` for a charge event and `parseWebhook` is local and stateless, so **this lookup cannot live in `parseWebhook`**: S05/S06 decide where it sits (the normalizer emits the Stripe charge or PaymentIntent id and the processor resolves it through a port call, or an equivalent), never by a network call inside the normalizer. **Settled by M28-S02:** the normalizer emits a `PaymentUnresolved` event and the port has `findChargeByPayment`; the processor side is M28-S06.
6. **A signed delivery on a registered endpoint works, and the header carries three parts.** `Stripe-Signature` is `t=<unix>,v1=<hmac>` plus a `v0` entry (test mode); the HMAC-SHA256 of `"<t>.<raw body>"` with the endpoint's own secret matched on every one of the 80 deliveries, at an age of 0 to 1 seconds (appendix, the 80 deliveries). The secret is returned once by `POST /v1/webhook_endpoints` (no dashboard step). Event ids were unique (no redelivery was seen), the `Content-Type` is `application/json; charset=utf-8`, the `User-Agent` is `Stripe/1.0 (+https://stripe.com/docs/webhooks)`.
7. **The API version is `2026-12-16.endive`, and a webhook endpoint follows it only when it is pinned explicitly.** The account default is returned in the `Stripe-Version` response header. The first endpoint was registered without `api_version`: its `api_version` was `null` (it follows the account default) and its 80 deliveries carried `2026-12-16.endive`. A `Stripe-Version` header pins the response of that request only, **never the payload of a webhook delivery**, so the plan's assumption that `POST /v1/webhook_endpoints` "pins its API version" held only when `api_version` is passed. A second endpoint registered with `api_version: 2026-12-16.endive` returned and read back that version and delivered five signed events, all carrying it, and only the five types in its `enabled_events` (no `invoice.updated`); an unknown version answers 400 `Invalid Stripe API version` and lists no valid ones (appendix). The pin equals the account default, so this run shows that the endpoint accepts, records and honors a pin, not that a later default change leaves its payloads alone: that part is **V** (Stripe's documentation). So the adapter sends `Stripe-Version` on every request **and** every staging and production endpoint is registered with the same explicit `api_version`, both from one constant (M28-S03).
8. **A send_invoice invoice that is not paid stays `open`; there is no `invoice.overdue`.** After a test clock was advanced three days from creation (two days past the one-day due date) the invoice was still `open`, and still so 35 days on (§ 2 (row 15)) and no `invoice.overdue` event arrived; a failed payment attempt (`invoice.payment_failed`) also leaves it `open`. Overdue is Ikaro's own due-date sweep (Known open item 8 of the plan, confirmed).
9. **A paid invoice cannot be voided and a refund does not change the invoice.** `POST /v1/invoices/{id}/void` on a paid invoice answers 400 "Invoices with `paid` payments cannot be voided" (no machine code, so `ChargeAlreadyPaidError` is decided by a re-read of the status, as for Asaas); on a void invoice it answers 400 "You can only pass in open invoices". After a partial and then a full refund the invoice stayed `status: paid`, `amount_paid` unchanged (appendix, invoice reads): the refund state lives on the charge and in `refund.*`.
10. **A lost dispute leaves the invoice `paid`.** `charge.dispute.created` (`needs_response`), `charge.dispute.updated` (`under_review`) and `charge.dispute.closed` (`won` or `lost`) arrive in order; the invoice is `paid` before and after (appendix, invoice reads), so a lost dispute is applied from `charge.dispute.closed` with `status: lost`, not from an invoice event. The dispute fee observed was R$ 55,00 (`5500` in the BRL balance transaction, appendix, dispute balance transactions), as on Stripe's Brazil pricing page.
11. **Invoice search is eventually consistent; listing by customer is not.** `GET /v1/invoices/search?query=metadata['chargeId']:'…'` returned no result at 7, 10 and 14 seconds after the create and one at 117 seconds (appendix); `GET /v1/invoices?customer=…` listed the new invoice on its first call, 17 seconds after the create. Recovery after an ambiguous failure lists the customer's invoices and filters on `metadata.chargeId`; search is never the recovery path.
12. **Idempotency works per request and is strict.** A repeated `POST /v1/invoiceitems` with the same key and parameters returned the same item with `Idempotent-Replayed: true`; the same key with different parameters answered 400 ("Keys for idempotent requests can only be used with the same parameters"). The 24-hour expiry of a key is **V** only (NR: it needs a day).
13. **Without tax Stripe validates no address.** A customer with state `ZZ` and ZIP `ABCDE` was accepted and its invoice finalized `open`; a customer with no address at all was created. Address validation stays Ikaro's (the shared `CountrySpec`; appendix, address validation).
14. **A `us_ein` tax id is validated by shape and stays unverified.** `12-3456789` was accepted with `verification.status: unavailable`; `123` answered 400 `tax_id_invalid`. A `br_cnpj` id could be added to the same customer. `OTHER` is never sent as `us_ein`.
15. **A zero-total invoice finalizes straight to `paid`** (and emits `invoice.paid`), so a free line set must not be sent to Stripe as a charge (appendix, zero-total invoice, including the `invoice.paid` of that same invoice).
16. **Hosted payment works from the hosted page, and the hosted URL is not constant.** The page shows "Pay with card" (with an optional "Save payment details" checkbox, input for M29), and paying it with the test card `4242 4242 4242 4242` moved the invoice to `paid` with `invoice.finalized`, `charge.succeeded`, `invoice.paid`, `invoice.payment_succeeded` and `invoice.updated` delivered, in that order of first appearance (`invoice.paid` before `invoice.payment_succeeded`). `hosted_invoice_url` changed over one invoice's life: five distinct values were read (the finalize response, the first read, a read after the page was opened, a read after payment, a read after the refunds) and one change happened with no browser interaction at all (the 35-day clock run, § 2 (row 15)); reads taken within a minute of each other were identical, and every earlier value, opened after payment, still rendered the same invoice. So the adapter stores the URL it got at creation, never treats a stored value as dead or as the current one, and `regeneratePaymentLink` re-reads the invoice and returns the current value (the values themselves are never recorded: they carry a token).
17. **`fetchChargeStatus` reads the charge and the dispute for a refund or a chargeback, not only the invoice.** The processor applies `PaymentRefunded` or `PaymentChargeback` only when the re-read says `REFUNDED` or `CHARGEBACK` (`provider-event-fact.ts:36-39`), and the invoice stays `paid` after both (items 9 and 10). The reads that give the state were run (**O**, appendix): `GET /v1/invoices/{id}?expand[]=payments.data.payment.payment_intent` returns the invoice's status and amount and the PaymentIntent with its `latest_charge` id (a fifth level, down to the charge, answers 400: four is the limit); `GET /v1/charges/{latest_charge}` returns `amount_refunded`, `refunded` (true once `amount_refunded` equals `amount`; the first partial refund showed `1000` of `6800` and `false`) and `disputed` with the `dispute` id; `GET /v1/disputes?payment_intent=` returns the dispute `status`. A charge with a **won** dispute still says `disputed: true`, so only a dispute `status` of `lost` means `CHARGEBACK`; `needs_response` and `under_review` are an open dispute on a charge that is still `PAID` (`NormalizedChargeStatus.disputeOpen`) and `won` changes nothing. So `fetchChargeStatus` is two reads for a paid or refunded charge and three when the charge is disputed, and the invoice's own `metadata.chargeId` gives `externalReference`.

---

## 2. Observed in test mode (2026-12-28)

Each row: the check, the result, and what it means for the adapter. Ids, the account and every URL are omitted on purpose; payload excerpts are in the appendix.

| # | Check | Result | Consequence |
|---|---|---|---|
| 1 | End-to-end run: customer, invoice (`send_invoice`, `usd`, card only), two invoice items, finalize, hosted page paid with a test card, signed deliveries verified, authoritative re-read | **O** the invoice went `draft` → `open` (`amount_due` 6800) → `paid` (`amount_paid` 6800) and the re-read after payment confirmed it | The adapter's `createCharge` is this sequence; § 1 (items 2 to 4) are its required parameters |
| 2 | `invoice.finalized`, `invoice.paid`, `invoice.payment_succeeded`, `invoice.payment_failed`, `invoice.voided`, `invoice.marked_uncollectible`, `invoice.sent`, `invoice.deleted`, `invoice.payment_action_required`, `invoice.created`, `invoice.updated`, `charge.succeeded` | **O** each delivered, signed and verified (payload excerpts: appendix) | `invoice.paid` is the paid signal; `invoice.payment_succeeded` duplicates it (dedupe by event id and by re-read) |
| 3 | `charge.refunded`, `refund.created`, `refund.updated` | **O** partial (US$10) then remaining (US$58) refund, both requests and responses in the appendix (refunds); `amount_refunded` is cumulative on the charge | `PaymentPartiallyRefunded` then `PaymentRefunded`; the invoice stays `paid` (§ 1 (item 9)); the invoice is found through the PaymentIntent (§ 1 (item 5)) |
| 4 | `refund.failed` | **NR-1** | The normalizer maps it to `Ignored` with a log until observed |
| 5 | `charge.dispute.created`, `.updated`, `.closed` (won and lost) | **O** (evidence calls and the dispute afterwards in the appendix, disputes) `needs_response` → `under_review` → `won` / `lost`; the invoice stays `paid`; fee R$ 55,00 | `PaymentDisputeOpened` on created and updated, `PaymentChargeback` on closed with `lost`, nothing on closed with `won` |
| 6 | `invoice.finalization_failed`, `customer_tax_location_invalid`, draft retry after an address fix, ZIP and state validation under tax | **NR-2** | The plan's finalization-failure path is deferred with the tax work: no `ChargeFinalizationFailed` fact, no hold, no `ProviderFinalizationFailedError` in M28 |
| 7 | `automatic_tax` breakdown (jurisdiction, tax type, rate) with and without registrations; `tax_code` `txcd_10103001` | **NR-3** | No tax lines, `taxMinor` stays 0; deferred with the tax work |
| 8 | `send_invoice` versus the hosted page: regeneration and `invoice.sent` (UC-119) | **O** the URL changes between reads but every earlier value kept rendering the invoice (§ 1 (item 16), appendix); a finalize with `auto_advance=false` produced no `invoice.sent`, which arrived only after `POST /v1/invoices/{id}/send`, so Ikaro delivers the link itself (appendix); **NR-4** the page's expiry in real time | `regeneratePaymentLink` re-reads the invoice and returns its current `hosted_invoice_url`; an expiring page needs the live account (G4) |
| 9 | Paid-invoice void; open void; double void | **O** § 1 (item 9); the void of an open invoice, the same one again (400) and a paid one (400) with their responses are in the appendix (void) | `ChargeAlreadyPaidError` by re-read |
| 10 | Idempotency retry after a lost response; per-invoice-item idempotent create | **O** § 1 (item 12); the original request, the replay (`Idempotent-Replayed: true`, same item id) and a key reused with other parameters (400) are in the appendix (idempotency) | Every create sends `Idempotency-Key` built from our charge id and the step |
| 11 | Recovery primitives: pagination of invoice items and invoices, search visibility, key expiry | **O** `limit` / `starting_after` / `has_more` on invoices, invoice items and invoice lines; search lag (§ 1 (item 11)); all with excerpts in the appendix; **NR-5** key expiry (a day) | Recovery lists by customer and filters on metadata |
| 12 | `us_ein` tax id | **O** § 1 (item 14); an accepted and a rejected value in the appendix (tax ids) | Sent only for an `EIN` identity |
| 13 | Signature header format and tolerance | **O** § 1 (item 6); the 5-minute tolerance is **V** (the algorithm and the timestamp age were checked, a stale delivery was not forced) | The BFF check: HMAC-SHA256 over `t.payload` of the raw body, timing-safe, reject beyond 300 s |
| 14 | Webhook endpoint disable behaviour and account health | **O** the endpoint object has `status` (`enabled`) and `enabled_events`, and no queue or failure counter; **NR-6** the automatic disabling after sustained failures; no account-health endpoint exists beyond `GET /v1/account` (`charges_enabled`, `capabilities`; excerpt in the appendix) | `readAccountHealth` maps the webhook endpoint's `status` and `charges_enabled`; `reenableWebhookQueue` is "not applicable" unless the live check shows a re-enable call (G6) |
| 15 | Test clocks on standalone (non-subscription) invoices | **O** a customer attached to a test clock: its `send_invoice` invoice (due after one day) stayed `open` after the clock moved 3 days, with no `invoice.overdue` or any other event, and a second one stayed `open` after 35 days with the hosted page still showing "Pay with card" (appendix) | A clock moves such an invoice's time but does not make it overdue or expire its page, so staging does not rely on it (the plan already forbids advancing the shared clock) |
| 16 | How a card could be saved (input for M29) | **O** the hosted page offers "Save payment details"; a Checkout Session in `setup` mode (the `payment_method_types` parameter answers 400, `allowed_payment_method_types: ['card']` works) and a billing-portal session were created over REST (appendix); **NR-7** the saved-card charge itself | Not built in M28 |
| 17 | `invoice.overdue` | **O** (negative) no event after a test clock passed the due date, and the invoice stayed `open` (§ 1 (item 8)); **NR-8** whether it fires for another invoice shape or on the live account | Overdue stays Ikaro's due-date sweep |
| 18 | Duplicate and out-of-order delivery | **NR-9** | The contract suite covers both with fixtures; the processor dedupes by event id |
| 19 | A webhook endpoint pinned to an explicit API version | **O** `POST /v1/webhook_endpoints` with `api_version` returned it and a read back showed it; five signed deliveries on it carried it, and only its `enabled_events` arrived; an unknown version answers 400 (§ 1 (item 7)) | S03 registers every endpoint with the adapter's version constant |
| 20 | Authoritative reads for a refund and a chargeback | **O** invoice with the PaymentIntent expanded, then the charge (`refunded`, `amount_refunded`, `disputed`), then the dispute `status`; the expand cannot reach the charge (§ 1 (item 17)) | `fetchChargeStatus` is two or three reads; S05 maps them |
| 21 | Linkage of a refund or dispute event to our invoice and charge reference | **O** `charge.refunded` and `refund.*` carry `payment_intent`, `customer` and the amounts (`amount` is the charge's on the first, the refund's own on `refund.*`, `amount_refunded` is cumulative); `charge.dispute.*` carry `charge`, `payment_intent` and the disputed `amount` and **no `customer`**; none carries our invoice or `chargeReference` (appendix, linkage); `GET /v1/invoice_payments` filtered by PaymentIntent returned the invoice for the refunded charge, the won dispute and the lost dispute, each created with its own `metadata.chargeId`, and an empty list for an unknown PaymentIntent (appendix, invoice_payments lookup) | `parseWebhook` can fill the PaymentIntent id and `amountMinor` but neither `providerChargeId` nor `chargeReference`, and `providerCustomerId` only for charge and refund events: the processor resolves the rest through the adapter's invoice lookup and re-reads before applying (§ 1 (items 5 and 17)) |

### Not reproducible in test mode (NR register)

One entry per **NR** above, each with the setup that was tried or would be needed, why test mode cannot show it, the source the behaviour rests on, what the adapter does meanwhile and who owns the check.

| NR | Item | Setup | Why not reproducible | Source | Consequence meanwhile | Owner |
|---|---|---|---|---|---|---|
| NR-1 | `refund.failed` | A refund that fails (an insufficient balance, a closed charge) | Every test-mode refund succeeded; none can be made to fail | Stripe docs (**V**: the event exists) | Normalized to `Ignored` with a log | G5, live account |
| NR-2 | `invoice.finalization_failed`, `customer_tax_location_invalid`, draft retry, ZIP and state validation under tax | `automatic_tax` on an invoice with a bad US location | `stripe_tax_inactive` (§ 1 (item 1)): no invoice reaches location validation | Stripe docs (**V**, § 3 S5) | No finalization-failure path in M28 | G3, the later US tax decision |
| NR-3 | Tax breakdown and the effect of `tax_code` | `automatic_tax` with and without registrations | The account country is unsupported; `tax_code` was accepted on an item with `automatic_tax` off and has no effect there | Stripe docs (**V**) | No tax lines, `taxMinor` 0 | G3 |
| NR-4 | Hosted page expiry in real time | Advance a customer's clock far past due and open the page (done: 35 days, the page still showed the invoice with "Pay with card") | Test time did not expire the page; Stripe's own expiry (**V**: 30 days after due) either runs on real time or is not tied to a clock, so only the live account can show it | Stripe docs (**V**) | `regeneratePaymentLink` re-reads and returns the current URL; no expiry is assumed or handled | G4, live account |
| NR-5 | Idempotency key expiry (24 hours) | Replay a key after a day | Needs a real day; test mode keeps no faster clock for it | Stripe docs (**V**) | Recovery after a long gap lists the customer's invoices and filters on `metadata.chargeId` instead of replaying a key | S05 tests it with a fixture |
| NR-6 | Webhook endpoint auto-disable and re-enable | Failing responses for days at a real URL | Needs days of failures; the endpoint object has no failure counter | Stripe docs (**V**) | `readAccountHealth` reads the endpoint `status`; `reenableWebhookQueue` is "not applicable" | G6, live account |
| NR-7 | Saved-card charge (`charge_automatically`) | Charge a stored default payment method | Out of M28's scope: a Checkout `setup` session and a billing-portal session were created but never completed | Stripe docs (**V**) | Not built in M28 | M29's probe |
| NR-8 | `invoice.overdue` for another invoice shape or on the live account | A `send_invoice` invoice past due on a test clock (done: no event, status `open`) | Test mode shows only the negative for this shape | Stripe docs (**V**: the event exists) | Overdue is Ikaro's due-date sweep, which never depends on the event | G5, live account |
| NR-9 | Duplicate and out-of-order delivery | Make the endpoint answer 5xx, or resend an event | None happened in 85 deliveries (every one answered 200); forcing one with a 5xx was not run | Stripe docs (**V**) | The contract suite covers both with fixtures; the processor dedupes by event id | G5, live account |

### Event dispositions for the normalizer

What `parseWebhook` does with each Stripe event the probe saw, recorded here from the observations. `stripe-event-normalizer.ts` implements this table (M28-S02, with `stripe-recorded-fixtures.ts`); M28-S05 wires it into the adapter and may refine a row with its own tests. `Ignored` means the normalizer returns `Ignored` and the delivery is logged.

| Stripe event | Seen | Disposition | Reason |
|---|---|---|---|
| `invoice.paid` | **O** | `PaymentConfirmed` | The paid signal; the processor re-reads the invoice before applying it |
| `invoice.payment_succeeded` | **O** | `Ignored` | Repeats `invoice.paid` for the same payment |
| `invoice.created`, `invoice.updated`, `invoice.finalized` | **O** | `Ignored` | The adapter's own calls already returned the result; `invoice.updated` alone fires on almost every step |
| `invoice.payment_failed` | **O** | `Ignored` | The invoice stays `open` and payable (§ 1 (item 8)); Known open items 8 of the plan |
| `invoice.payment_action_required` | **O** | `Ignored` | Seen only on the Pix attempt of an invoice with no pinned payment methods; a card-only invoice authenticates on the hosted page and stays `open` |
| `invoice.voided` | **O** | `PaymentCancelled` | Our cancel is a void; a void from the dashboard has the same meaning |
| `invoice.marked_uncollectible` | **O** | `Ignored` | No Ikaro fact corresponds to it: write-off and overdue are Ikaro's own sweep, and the charge stays open until the sweep or a cancel acts; the log shows an operator's dashboard action |
| `invoice.sent` | **O** | `Ignored` | It follows only `POST /v1/invoices/{id}/send`, which the adapter never calls: Ikaro delivers the link itself |
| `invoice.deleted` | **O** | `Ignored` | Only a draft can be deleted, so the creation sequence did not finish; recovery lists the customer's invoices by `metadata.chargeId` and creates it again |
| `invoice.overdue` | **NR-8** | `Ignored` if it ever arrives | Never delivered; overdue is Ikaro's due-date sweep |
| `invoice.finalization_failed` | **NR-2** | `Ignored` if it ever arrives | Tax-only; deferred with the tax work |
| `charge.succeeded` | **O** | `Ignored` | The paid signal is `invoice.paid`; the charge has no `invoice` field |
| `charge.refunded` | **O** | `PaymentPartiallyRefunded` or `PaymentRefunded`, decided by the cumulative `amount_refunded` and `refunded` of its own body | One per refund (2 for 2 in the probe); our invoice is resolved through the PaymentIntent and the re-read of the charge verifies before `PaymentRefunded` applies (§ 1 (items 5 and 17)) |
| `refund.created`, `refund.updated` | **O** | `Ignored` | They carry only that refund's own amount, so they cannot tell a full refund from a partial one, and `charge.refunded` covers the same refund |
| `refund.failed` | **NR-1** | `Ignored` | Never delivered |
| `charge.dispute.created`, `charge.dispute.updated` | **O** | `PaymentDisputeOpened` | An open dispute never changes access |
| `charge.dispute.closed` | **O** | `PaymentChargeback` when `lost`, nothing when `won` | § 1 (item 10) |



---

## 3. Fact table (documentation, corrected by § 1 and § 2)

Carried from `docs/discovery/tenant-billing/tenant-billing_PROVIDERS.md` § 2 (S1 to S11); each row says whether the run changed it.

| # | Fact | Label | Design consequence |
|---|---|---|---|
| S1 | A Brazil account settles in BRL only; USD charges are converted (fee not found); initial settlement 30 days (5 for international) | **V** | Launch gate G1 (fees, FX, payouts) |
| S2 | Brazil pricing: domestic card 3,99% + R$ 0,39, +2% international card, dispute R$ 55 | **V** (the dispute fee also **O**, § 1 (item 10)) | The USD list must absorb about 6%+ (G2) |
| S3 | ACH is not available to Brazil merchants; an Atlas US entity gets USD settlement and ACH | **V** | Cards only in M28; Atlas is a later decision, and it is also the way to Stripe Tax (S4) |
| S4 | Stripe Tax computes tax only where the account is registered; with none it returns zero | **V**, **corrected by § 1 (item 1): Stripe Tax is not supported for this account's country at all** | M28 is taxless |
| S5 | A US customer location needs a 5-digit ZIP for tax; an invalid location leaves a draft with `invoice.finalization_failed` | **V**, **NR** here (§ 2 (row 6)) | Deferred with the tax work |
| S6 | Best hosted object is the Invoice (`send_invoice`, `hosted_invoice_url`) | **V**, **O** (§ 1 (item 16)) | `StripeBillingProvider` creates one finalized invoice per Ikaro charge |
| S7 | Webhook events and `Stripe-Signature` (t, v1, 5-minute tolerance, raw body); ordering not guaranteed; retries up to 3 days live | **V**, partly **O** (§ 1 (item 6); the event names were observed except `refund.failed`, `invoice.finalization_failed`, `invoice.overdue`) | The adapter re-reads before applying: the invoice for a payment, the charge and the dispute for a refund or chargeback (§ 1 (item 17)) |
| S8 | Test clocks cover Billing objects; standalone invoices unknown | **O** (§ 2 (row 15)) | Not used |
| S9 | Hosted pages keep card data off Ikaro's servers | **V** | Unchanged |
| S10 | US economic nexus: about US$ 100,000 or 200 transactions a year per state (CA and TX US$ 500,000) | **V** | A business and accountant decision, not code |
| S11 | `charge_automatically` charges a stored default payment method; how a card is saved from a Brazilian account was not confirmed | **V**, partly **O** (§ 2 (row 16)) | M29 |

---

## 4. Verdicts, and the launch gates that remain

**Viable for M28:** taxless USD invoices on `send_invoice`, hosted payment by card, signed webhooks on a registered endpoint, refund and dispute events, idempotent REST. **Not viable from this account:** Stripe Tax and everything built on it. **Not exercised:** production, fees, payouts, the live webhook endpoint.

| Gate | What to confirm in the live, activated account | Why test mode could not |
|---|---|---|
| G1 | USD presentment to US cards from a BR account, the FX spread and fee, real payout timing | No real money in test mode |
| G2 | The exact US card fees (international +2%, FX) so the list absorbs them | The account is not activated |
| G3 | US tax: a US entity (Atlas) or another tax source, the accountant's nexus and registration decision, and what Stripe Tax returns for it | Stripe Tax is unavailable to a BR account (§ 1 (item 1)) |
| G4 | Hosted-invoice page expiry and regeneration after the due date | A test clock moved an invoice 35 days and the page still did not expire (§ 2 (rows 8 and 15), NR-4) |
| G5 | `refund.failed`, duplicate and out-of-order delivery, a live dispute through to funds movement | Not producible in test mode |
| G6 | Webhook endpoint auto-disable after sustained failures, and whether it can be re-enabled by API | Needs days of failures against a real URL |
| G7 | Activate the account (`charges_enabled`, `card_payments` capability) | The account is a fresh sandbox |

---

## 5. Testing against Stripe test mode

- **Environment.** `https://api.stripe.com`, test key (`sk_test_` or restricted `rk_test_`), shown once in the dashboard. Staging resolves US to `USD_STRIPE_TEST` (`merchant-profile-key.ts`) and the weekly contract suite, Asaas-only today, will run against the same account (M28-S05); no adapter serves `USD_STRIPE_TEST` until then. A live key never exists outside production.
- **Receiving webhooks on a developer machine.** Register an endpoint with `POST /v1/webhook_endpoints` (its `secret` is in the response, shown once) pointing at a `cloudflared tunnel --url http://localhost:<port>` quick tunnel, verify each delivery with HMAC-SHA256 over `t.payload`, and delete the endpoint afterwards. The Stripe CLI signs with its own secret and the account default API version, so it is not used.
- **Paying the hosted page.** A headless browser can type the card into the page's frames (inputs `number`, `expiry`, `cvc`, `postalCode`). Test cards (**V**): success `4242 4242 4242 4242`; a dispute is created by attaching `pm_card_createDispute` to the customer and paying with `POST /v1/invoices/{id}/pay`; a dispute is won or lost by submitting `evidence[uncategorized_text]` = `winning_evidence` or `losing_evidence`. The `pm_card_*` test tokens must be attached to the customer before use.
- **A fresh tunnel needs a moment.** A new quick-tunnel hostname took about ten seconds to resolve: events created right after registering the endpoint never reached the listener within 25 seconds (Stripe retries later). Wait for cloudflared's `Registered tunnel connection` line before creating events.
- **What test mode cannot do.** Tax with this account, a failing refund, redelivery, key expiry, account activation and fees (§ 4).
- **Noise to expect.** `invoice.updated` fires on almost every step (25 of the first 72 deliveries); both `invoice.paid` and `invoice.payment_succeeded` arrive for one payment.
- **Secrets.** Test and live keys are separate Secret Manager entries per environment (M28-S03); the key never enters the repository. Stripe serves test and live from one host, so the key's prefix is the only mode switch: the backend refuses to start with a `sk_live_` or `rk_live_` key outside production and with a `sk_test_` or `rk_test_` key in production (`assertProviderApiKeyAllowed`, `docs/ENGINEERING_RULES_INFRA.md` § Billing configuration). The webhook endpoint is registered with the `STRIPE_API_VERSION` constant and the six acted-on events, and its signing secret goes straight into Secret Manager (`docs/RUNBOOKS.md` § Billing, **Provider keys**).

---

## 6. What this changes for S02 to S11

| Story | Change | Source |
|---|---|---|
| S02 | Drop the widened tax-breakdown shape, the taxable fixture and `ChargeFinalizationFailed` / `ProviderFinalizationFailedError`; keep the widened identity (tax-id type, account id, and a required email: a missing one is a billable-identity hold, `CountrySpec.billingEmail`, not a fallback to managers' emails); add the refund/dispute linkage and `payment_failed`-leaves-open cases; S02 also builds the Stripe event normalizer (moved from S05) | § 1 (items 1, 2, 5, 8) |
| S03 | Register every webhook endpoint (staging, later production) with an explicit `api_version`, from the same constant the adapter sends as `Stripe-Version` | § 1 (item 7) |
| S04 | **Deferred** (no `charge_tax_lines`, no tax column, no nullable `amount_minor`: with no tax the invoice total equals the subtotal) | § 1 (item 1) |
| S05 | Adapter creates taxless invoices: explicit `currency`, `payment_settings` card only, `Stripe-Version`, customer email, no `automatic_tax` and no `tax_code`; the refund and dispute events are resolved through the PaymentIntent outside `parseWebhook`; `fetchChargeStatus` reads the invoice with the PaymentIntent expanded, then the charge, then the dispute when the charge is disputed | § 1 (items 2 to 5, 7, 17) |
| S06 | Webhook route unchanged in shape; the processor resolves a refund or dispute through a port call; no `ChargeFinalizationFailed`; S06 decides what a delivery whose `api_version` differs from the pinned constant does | § 1 (items 5, 6, 7) |
| S07 | **Deferred** (no tax on the charge, no rejected-address hold, no early-paid amount race: the total equals the subtotal) | § 1 (item 1) |
| S08 | US variants without the finalization-failure case | § 2 (row 6) |
| S09 | Unchanged (US signup, optional EIN) | none |
| S10 | US page without tax lines and without the "+ imposto calculado na cobrança" label (no tax is charged) | § 1 (item 1) |
| S11 | The golden path observes zero tax and no tax lines; no `charge_tax_lines` to retain | § 1 (item 1) |

---

## 7. Tenant purge (M27): what the adapter must satisfy

M27 shipped after the probe and calls the port for every merchant profile (`purge-provider-tenant-data.use-case.ts`). Today no Stripe adapter exists, so for a Stripe profile the purge cancels charges locally only. For M28-S05:

- **`cancelCharge` is a void, and must be idempotent.** The purge can cancel a charge that is already void; Stripe answers 400 there (§ 1 (item 9)), so the adapter re-reads and returns. A paid invoice raises `ChargeAlreadyPaidError` after the re-read; the purge records the payment and refunds nothing.
- **Keep the customer and the paid invoices.** The purge deletes nothing at the provider, and the port has no delete-customer operation.
- **`findChargeByReference` is used for a creation whose answer was lost;** the stored provider customer id (kept when the billing account is anonymised) is the lookup hint.
- **Call budget.** A delivery starts another charge only with `PURGE_PROVIDER_CHARGE_RESERVE_MS` (20 s) left, sized for three sequential 8 s Asaas calls (`billing-constants.ts`); M28-S05 reviews it against Stripe's reads plus a void.

---

## Appendix — sanitized payload samples

Test-mode excerpts, 2026-12-28, trimmed to the fields the adapter reads. Hosted URLs, the account id, request log URLs and the tunnel are redacted; no key or signing material appears.

```json
{
 "invoice (finalized, send_invoice, card only, no tax)": {
  "id": "in_1Ure903tT6BiBPcooh9hi8vH",
  "object": "invoice",
  "status": "open",
  "collection_method": "send_invoice",
  "currency": "usd",
  "amount_due": 6800,
  "amount_paid": 0,
  "total": 6800,
  "subtotal": 6800,
  "due_date": 1799069962,
  "automatic_tax": {
   "disabled_reason": null,
   "enabled": false,
   "liability": null,
   "provider": null,
   "status": null
  },
  "payment_settings": {
   "default_mandate": null,
   "payment_method_options": null,
   "payment_method_types": [
    "card"
   ]
  },
  "metadata": {
   "chargeId": "c-probe-4"
  },
  "hosted_invoice_url": "<hosted_invoice_url>",
  "invoice_pdf": "<receipt_url>",
  "number": "PXNTZ1BX-0003",
  "customer": "cus_VtQm6nz9jHAeF0",
  "customer_email": "probe@example.com"
 },
 "invoice item (idempotent create, replayed)": {
  "id": "ii_1Urdvw3tT6BiBPcoLqIm6esE",
  "object": "invoiceitem",
  "amount": 4900,
  "currency": "usd",
  "description": "BOOKING PRO",
  "invoice": "in_1Urdvw3tT6BiBPcoxkqYKQjn",
  "metadata": {
   "chargeId": "c-probe-3",
   "line": "1"
  }
 },
 "error: automatic_tax on a BR account": {
  "error": {
   "code": "stripe_tax_inactive",
   "message": "Stripe Tax is not supported for your account country. See the full list of countries supported in: https://stripe.com/docs/tax/supported-countries",
   "type": "invalid_request_error"
  }
 },
 "error: tax settings on a BR account": {
  "error": {
   "message": "Stripe Tax isn't yet supported for your country. Please contact stripe-tax-support@stripe.com to register your interest or if you want to collect tax in a supported market.",
   "type": "invalid_request_error"
  }
 },
 "error: currency mix": {
  "error": {
   "message": "You cannot combine currencies on a single invoice. This invoice has invoice items currency usd that conflicts with the invoice currency brl.",
   "type": "invalid_request_error"
  }
 },
 "error: void a paid invoice": {
  "error": {
   "message": "Invoices with `paid` payments cannot be voided.",
   "type": "invalid_request_error"
  }
 },
 "error: idempotency key reused with other params": {
  "error": {
   "message": "Keys for idempotent requests can only be used with the same parameters they were first used with. Try using a key other than 'probe-c-probe-send' if you meant to execute a different request.",
   "type": "idempotency_error"
  }
 },
 "error: send_invoice needs a customer email": {
  "error": {
   "message": "The customer needs a valid email when `collection_method=send_invoice`.",
   "type": "invalid_request_error"
  }
 },
 "error: invalid us_ein": {
  "error": {
   "code": "tax_id_invalid",
   "message": "Invalid value for us_ein.",
   "param": "value",
   "type": "invalid_request_error"
  }
 },
 "tax id us_ein": {
  "id": "txi_1Urecg3tT6BiBPcoV0f8GMRz",
  "type": "us_ein",
  "value": "12-3456789",
  "verification": {
   "status": "unavailable",
   "verified_address": null,
   "verified_name": null
  }
 },
 "invoice_payments (invoice to payment intent)": {
  "id": "inpay_1Ure913tT6BiBPco9u6K51f8",
  "amount_paid": 6800,
  "invoice": "in_1Ure903tT6BiBPcooh9hi8vH",
  "payment": {
   "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
   "type": "payment_intent"
  },
  "status": "paid"
 },
 "refund (partial)": {
  "id": "re_3Ure913tT6BiBPco0fnqBVQE",
  "object": "refund",
  "amount": 1000,
  "charge": "ch_3Ure913tT6BiBPco0cEXrZBg",
  "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
  "status": "succeeded",
  "currency": "usd"
 },
 "dispute (needs_response)": {
  "id": "du_1Uredr3tT6BiBPco9xGTIPFv",
  "amount": 3000,
  "charge": "ch_3UredK3tT6BiBPco19DxGvo2",
  "payment_intent": "pi_3UredK3tT6BiBPco1j3buFSc",
  "status": "needs_response",
  "reason": "fraudulent",
  "currency": "usd"
 },
 "event invoice.finalized": {
  "id": "evt_1Ure923tT6BiBPcoOx0ETcYn",
  "type": "invoice.finalized",
  "api_version": "2026-12-16.endive",
  "created": 1798465163,
  "data.object": {
   "id": "in_1Ure903tT6BiBPcooh9hi8vH",
   "status": "open",
   "amount_due": 6800,
   "amount_paid": 0,
   "currency": "usd",
   "metadata": {
    "chargeId": "c-probe-4"
   },
   "customer": "cus_VtQm6nz9jHAeF0",
   "collection_method": "send_invoice"
  }
 },
 "event invoice.payment_failed (Pix attempt left the invoice open)": {
  "id": "evt_1Ure833tT6BiBPcoH5W54QyS",
  "type": "invoice.payment_failed",
  "api_version": "2026-12-16.endive",
  "created": 1798465103,
  "data.object": {
   "id": "in_1Urdvw3tT6BiBPcoxkqYKQjn",
   "status": "open",
   "amount_due": 6800,
   "amount_paid": 0,
   "currency": "usd",
   "metadata": {
    "accountId": "a-probe",
    "chargeId": "c-probe-3",
    "tenantId": "t-probe"
   },
   "customer": "cus_VtQm6nz9jHAeF0",
   "collection_method": "send_invoice",
   "attempt_count": 0
  }
 },
 "event invoice.voided": {
  "id": "evt_1Urecp3tT6BiBPcoeeE7lzpH",
  "type": "invoice.voided",
  "api_version": "2026-12-16.endive",
  "created": 1798467010,
  "data.object": {
   "id": "in_1Urech3tT6BiBPcoell8uSBz",
   "status": "void",
   "amount_due": 1000,
   "amount_paid": 0,
   "currency": "usd",
   "metadata": {
    "chargeId": "c-probe-void"
   },
   "customer": "cus_VtQm6nz9jHAeF0",
   "collection_method": "send_invoice"
  }
 },
 "event charge.refunded (no invoice field: link by payment_intent)": {
  "id": "evt_3Ure913tT6BiBPco0XYBhgPw",
  "type": "charge.refunded",
  "api_version": "2026-12-16.endive",
  "created": 1798467039,
  "data.object": {
   "id": "ch_3Ure913tT6BiBPco0cEXrZBg",
   "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
   "customer": "cus_VtQm6nz9jHAeF0",
   "metadata": {},
   "amount": 6800,
   "amount_refunded": 1000,
   "refunded": false,
   "currency": "usd"
  }
 },
 "event refund.created": {
  "id": "evt_3Ure913tT6BiBPco0F02dMFm",
  "type": "refund.created",
  "api_version": "2026-12-16.endive",
  "created": 1798467039,
  "data.object": {
   "id": "re_3Ure913tT6BiBPco0fnqBVQE",
   "charge": "ch_3Ure913tT6BiBPco0cEXrZBg",
   "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
   "amount": 1000,
   "status": "succeeded",
   "metadata": {
    "note": "partial"
   }
  }
 },
 "event charge.dispute.closed": {
  "id": "evt_1Uree83tT6BiBPcofskGojCX",
  "type": "charge.dispute.closed",
  "api_version": "2026-12-16.endive",
  "created": 1798467092,
  "data.object": {
   "id": "du_1Uredr3tT6BiBPco9xGTIPFv",
   "charge": "ch_3UredK3tT6BiBPco19DxGvo2",
   "payment_intent": "pi_3UredK3tT6BiBPco1j3buFSc",
   "amount": 3000,
   "status": "won",
   "reason": "fraudulent"
  }
 },
 "delivery headers and signature (value never recorded)": {
  "content-type": "application/json; charset=utf-8",
  "user-agent": "Stripe/1.0 (+https://stripe.com/docs/webhooks)",
  "Stripe-Signature scheme keys": [
   "t",
   "v0",
   "v1"
  ],
  "v1 signatures": 1
 },
 "webhook endpoint object (secret field omitted)": {
  "id": "we_1UrdvZ3tT6BiBPco6chRV3rn",
  "object": "webhook_endpoint",
  "status": "enabled",
  "api_version": null,
  "enabled_events": [
   "invoice.created",
   "invoice.finalized",
   "invoice.finalization_failed",
   "invoice.paid",
   "invoice.payment_succeeded",
   "invoice.payment_failed",
   "invoice.voided",
   "invoice.overdue",
   "invoice.marked_uncollectible",
   "invoice.sent",
   "invoice.payment_action_required",
   "invoice.deleted",
   "invoice.updated",
   "charge.refunded",
   "charge.succeeded",
   "refund.created",
   "refund.updated",
   "refund.failed",
   "charge.dispute.created",
   "charge.dispute.updated",
   "charge.dispute.closed",
   "invoice.will_be_due"
  ],
  "url": "<tunnel>",
  "livemode": false
 },
 "event charge.dispute.closed (lost: the invoice stays paid)": {
  "id": "evt_1Ureh63tT6BiBPcoOYCCX1kb",
  "type": "charge.dispute.closed",
  "api_version": "2026-12-16.endive",
  "created": 1798467276,
  "data.object": {
   "id": "du_1Uregr3tT6BiBPcoITH1N5de",
   "charge": "ch_3Urego3tT6BiBPco1q5Q3lHn",
   "payment_intent": "pi_3Urego3tT6BiBPco17DQtuvP",
   "amount": 2500,
   "status": "lost",
   "reason": "fraudulent"
  }
 },
 "event invoice.created (same invoice)": {
  "id": "evt_1Ure903tT6BiBPcotnk6BSIg",
  "type": "invoice.created",
  "api_version": "2026-12-16.endive",
  "created": 1798465162,
  "data.object": {
   "id": "in_1Ure903tT6BiBPcooh9hi8vH",
   "status": "draft",
   "collection_method": "send_invoice",
   "currency": "usd",
   "amount_due": 0,
   "amount_paid": 0,
   "total": 0,
   "subtotal": 0,
   "attempt_count": 0,
   "metadata": {
    "chargeId": "c-probe-4"
   },
   "customer": "cus_VtQm6nz9jHAeF0"
  }
 },
 "event invoice.updated (same invoice, the status change)": {
  "id": "evt_1Ure923tT6BiBPcoTDqh6AvR",
  "type": "invoice.updated",
  "api_version": "2026-12-16.endive",
  "created": 1798465163,
  "data.object": {
   "id": "in_1Ure903tT6BiBPcooh9hi8vH",
   "status": "open",
   "collection_method": "send_invoice",
   "currency": "usd",
   "amount_due": 6800,
   "amount_paid": 0,
   "total": 6800,
   "subtotal": 6800,
   "attempt_count": 0,
   "metadata": {
    "chargeId": "c-probe-4"
   },
   "customer": "cus_VtQm6nz9jHAeF0"
  },
  "data.previous_attributes (keys)": [
   "effective_at",
   "ending_balance",
   "hosted_invoice_url",
   "invoice_pdf",
   "number",
   "rendering",
   "status",
   "status_transitions"
  ]
 },
 "event invoice.paid (same invoice)": {
  "id": "evt_1UreC73tT6BiBPconsEM6JhM",
  "type": "invoice.paid",
  "api_version": "2026-12-16.endive",
  "created": 1798465355,
  "data.object": {
   "id": "in_1Ure903tT6BiBPcooh9hi8vH",
   "status": "paid",
   "collection_method": "send_invoice",
   "currency": "usd",
   "amount_due": 6800,
   "amount_paid": 6800,
   "total": 6800,
   "subtotal": 6800,
   "attempt_count": 1,
   "metadata": {
    "chargeId": "c-probe-4"
   },
   "customer": "cus_VtQm6nz9jHAeF0"
  }
 },
 "event invoice.payment_succeeded (same invoice)": {
  "id": "evt_1UreC73tT6BiBPcotwEnZKX3",
  "type": "invoice.payment_succeeded",
  "api_version": "2026-12-16.endive",
  "created": 1798465355,
  "data.object": {
   "id": "in_1Ure903tT6BiBPcooh9hi8vH",
   "status": "paid",
   "collection_method": "send_invoice",
   "currency": "usd",
   "amount_due": 6800,
   "amount_paid": 6800,
   "total": 6800,
   "subtotal": 6800,
   "attempt_count": 1,
   "metadata": {
    "chargeId": "c-probe-4"
   },
   "customer": "cus_VtQm6nz9jHAeF0"
  }
 },
 "event charge.succeeded (the invoice's charge: no invoice field)": {
  "id": "evt_3Ure913tT6BiBPco0mqLr9YX",
  "type": "charge.succeeded",
  "api_version": "2026-12-16.endive",
  "created": 1798465354,
  "data.object": {
   "id": "ch_3Ure913tT6BiBPco0cEXrZBg",
   "status": "succeeded",
   "amount": 6800,
   "amount_refunded": 0,
   "refunded": false,
   "paid": true,
   "disputed": false,
   "dispute": null,
   "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
   "currency": "usd",
   "metadata": {}
  }
 },
 "invoice re-read after payment (same invoice)": {
  "id": "in_1Ure903tT6BiBPcooh9hi8vH",
  "status": "paid",
  "collection_method": "send_invoice",
  "currency": "usd",
  "amount_due": 6800,
  "amount_paid": 6800,
  "total": 6800,
  "subtotal": 6800,
  "attempt_count": 1,
  "metadata": {
   "chargeId": "c-probe-4"
  },
  "customer": "cus_VtQm6nz9jHAeF0",
  "status_transitions.paid_at": 1798465355,
  "auto_advance": false
 },
 "event refund.updated": {
  "id": "evt_3Ure913tT6BiBPco0RW9V97u",
  "type": "refund.updated",
  "api_version": "2026-12-16.endive",
  "created": 1798467041,
  "data.object": {
   "id": "re_3Ure913tT6BiBPco0a0iALr6",
   "status": "succeeded",
   "amount": 5800,
   "charge": "ch_3Ure913tT6BiBPco0cEXrZBg",
   "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
   "currency": "usd",
   "reason": null
  },
  "data.previous_attributes (keys)": [
   "destination_details"
  ]
 },
 "event charge.dispute.created": {
  "id": "evt_1Uregt3tT6BiBPcoeSThmfFs",
  "type": "charge.dispute.created",
  "api_version": "2026-12-16.endive",
  "created": 1798467263,
  "data.object": {
   "id": "du_1Uregr3tT6BiBPcoITH1N5de",
   "status": "needs_response",
   "amount": 2500,
   "charge": "ch_3Urego3tT6BiBPco1q5Q3lHn",
   "payment_intent": "pi_3Urego3tT6BiBPco17DQtuvP",
   "currency": "usd",
   "reason": "fraudulent"
  }
 },
 "event charge.dispute.updated": {
  "id": "evt_3Urego3tT6BiBPco1pViIF7l",
  "type": "charge.dispute.updated",
  "api_version": "2026-12-16.endive",
  "created": 1798467273,
  "data.object": {
   "id": "du_1Uregr3tT6BiBPcoITH1N5de",
   "status": "under_review",
   "amount": 2500,
   "charge": "ch_3Urego3tT6BiBPco1q5Q3lHn",
   "payment_intent": "pi_3Urego3tT6BiBPco17DQtuvP",
   "currency": "usd",
   "reason": "fraudulent"
  },
  "data.previous_attributes (keys)": [
   "evidence",
   "evidence_details",
   "status"
  ]
 },
 "event invoice.marked_uncollectible": {
  "id": "evt_1Urecq3tT6BiBPco5u2CeCq1",
  "type": "invoice.marked_uncollectible",
  "api_version": "2026-12-16.endive",
  "created": 1798467012,
  "data.object": {
   "id": "in_1Ureci3tT6BiBPcoJFRdJamL",
   "status": "uncollectible",
   "collection_method": "send_invoice",
   "currency": "usd",
   "amount_due": 1000,
   "amount_paid": 0,
   "total": 1000,
   "subtotal": 1000,
   "attempt_count": 0,
   "metadata": {
    "chargeId": "c-probe-unc"
   },
   "customer": "cus_VtQm6nz9jHAeF0"
  }
 },
 "event invoice.sent": {
  "id": "evt_1Urecq3tT6BiBPcoZDtfR0uJ",
  "type": "invoice.sent",
  "api_version": "2026-12-16.endive",
  "created": 1798467012,
  "data.object": {
   "id": "in_1Urecj3tT6BiBPcoQH5vYzpe",
   "status": "open",
   "collection_method": "send_invoice",
   "currency": "usd",
   "amount_due": 1000,
   "amount_paid": 0,
   "total": 1000,
   "subtotal": 1000,
   "attempt_count": 0,
   "metadata": {
    "chargeId": "c-probe-send"
   },
   "customer": "cus_VtQm6nz9jHAeF0"
  }
 },
 "event invoice.deleted": {
  "id": "evt_1Urecq3tT6BiBPco5XfioqFI",
  "type": "invoice.deleted",
  "api_version": "2026-12-16.endive",
  "created": 1798467012,
  "data.object": {
   "id": "in_1Urecj3tT6BiBPco0bKUO7Q1",
   "status": "deleted",
   "collection_method": "send_invoice",
   "currency": "usd",
   "amount_due": 1000,
   "amount_paid": 0,
   "total": 1000,
   "subtotal": 1000,
   "attempt_count": 0,
   "metadata": {
    "chargeId": "c-probe-del"
   },
   "customer": "cus_VtQm6nz9jHAeF0"
  }
 },
 "event invoice.payment_action_required (Pix attempt)": {
  "id": "evt_1Ure833tT6BiBPco6JQztRMB",
  "type": "invoice.payment_action_required",
  "api_version": "2026-12-16.endive",
  "created": 1798465103,
  "data.object": {
   "id": "in_1Urdvw3tT6BiBPcoxkqYKQjn",
   "status": "open",
   "collection_method": "send_invoice",
   "currency": "usd",
   "amount_due": 6800,
   "amount_paid": 0,
   "total": 6800,
   "subtotal": 6800,
   "attempt_count": 0,
   "metadata": {
    "accountId": "a-probe",
    "chargeId": "c-probe-3",
    "tenantId": "t-probe"
   },
   "customer": "cus_VtQm6nz9jHAeF0"
  }
 },
 "read: PaymentIntent then charge after the refunds (REFUNDED)": {
  "GET /v1/charges/{latest_charge}": {
   "status": "succeeded",
   "id": "ch_3Ure913tT6BiBPco0cEXrZBg",
   "object": "charge",
   "amount": 6800,
   "amount_captured": 6800,
   "amount_refunded": 6800,
   "refunded": true,
   "paid": true,
   "disputed": false,
   "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
   "currency": "usd",
   "metadata": {}
  },
  "GET /v1/refunds?payment_intent=": [
   {
    "id": "re_3Ure913tT6BiBPco0a0iALr6",
    "amount": 5800,
    "status": "succeeded",
    "charge": "ch_3Ure913tT6BiBPco0cEXrZBg",
    "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
    "reason": null,
    "currency": "usd"
   },
   {
    "id": "re_3Ure913tT6BiBPco0fnqBVQE",
    "amount": 1000,
    "status": "succeeded",
    "charge": "ch_3Ure913tT6BiBPco0cEXrZBg",
    "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
    "reason": null,
    "currency": "usd"
   }
  ]
 },
 "read: charge and dispute after a lost dispute (CHARGEBACK)": {
  "GET /v1/charges/{latest_charge}": {
   "status": "succeeded",
   "id": "ch_3Urego3tT6BiBPco1q5Q3lHn",
   "amount": 2500,
   "amount_refunded": 0,
   "refunded": false,
   "paid": true,
   "disputed": true,
   "dispute": "du_1Uregr3tT6BiBPcoITH1N5de",
   "payment_intent": "pi_3Urego3tT6BiBPco17DQtuvP",
   "currency": "usd"
  },
  "GET /v1/disputes?payment_intent=": [
   {
    "id": "du_1Uregr3tT6BiBPcoITH1N5de",
    "amount": 2500,
    "status": "lost",
    "charge": "ch_3Urego3tT6BiBPco1q5Q3lHn",
    "payment_intent": "pi_3Urego3tT6BiBPco17DQtuvP",
    "reason": "fraudulent",
    "currency": "usd"
   }
  ]
 },
 "read: charge after a WON dispute (disputed stays true)": {
  "status": "succeeded",
  "id": "ch_3UredK3tT6BiBPco19DxGvo2",
  "amount": 3000,
  "refunded": false,
  "disputed": true,
  "dispute": "du_1Uredr3tT6BiBPco9xGTIPFv"
 },
 "read: invoice with expand[]=payments.data.payment.payment_intent (4 levels is the limit)": {
  "invoice.status": "paid",
  "invoice.amount_paid": 6800,
  "payments[0].payment.type": "payment_intent",
  "payments[0].payment.payment_intent": {
   "id": "pi_3Ure913tT6BiBPco0YJqvb2d",
   "status": "succeeded",
   "amount": 6800,
   "latest_charge": "ch_3Ure913tT6BiBPco0cEXrZBg"
  }
 },
 "error: expand of 5 levels": {
  "status": 400,
  "message": "You cannot expand more than 4 levels of a property."
 },
 "webhook endpoint registered with an explicit api_version (url and secret omitted)": {
  "id": "we_1UrgEp3tT6BiBPcokprDugVq",
  "object": "webhook_endpoint",
  "api_version": "2026-12-16.endive",
  "status": "enabled",
  "enabled_events": [
   "invoice.created",
   "invoice.finalized",
   "invoice.paid",
   "invoice.payment_succeeded",
   "charge.succeeded"
  ],
  "livemode": false
 },
 "error: unknown endpoint api_version": {
  "status": 400,
  "type": "invalid_request_error",
  "param": "api_version",
  "message": "Invalid Stripe API version: 2020-01-01"
 },
 "deliveries to the pinned endpoint (signature verified with the BFF algorithm)": [
  {
   "type": "invoice.created",
   "api_version": "2026-12-16.endive",
   "sig_ok": true,
   "age_s": 1,
   "header_parts": [
    "t",
    "v0",
    "v1"
   ]
  },
  {
   "type": "invoice.finalized",
   "api_version": "2026-12-16.endive",
   "sig_ok": true,
   "age_s": 0,
   "header_parts": [
    "t",
    "v0",
    "v1"
   ]
  },
  {
   "type": "charge.succeeded",
   "api_version": "2026-12-16.endive",
   "sig_ok": true,
   "age_s": 0,
   "header_parts": [
    "t",
    "v0",
    "v1"
   ]
  },
  {
   "type": "invoice.paid",
   "api_version": "2026-12-16.endive",
   "sig_ok": true,
   "age_s": 0,
   "header_parts": [
    "t",
    "v0",
    "v1"
   ]
  },
  {
   "type": "invoice.payment_succeeded",
   "api_version": "2026-12-16.endive",
   "sig_ok": true,
   "age_s": 0,
   "header_parts": [
    "t",
    "v0",
    "v1"
   ]
  }
 ],
 "checkout session mode=setup (a way to save a card, input for M29)": {
  "with payment_method_types": {
   "http": 400,
   "message": "The `payment_method_types` parameter is no longer supported when creating a Checkout Session. To limit this session to specific payment methods (for example, card only), use `allowed_payment_method_types`. To remove specific payment methods from your Dashboard"
  },
  "with allowed_payment_method_types: [\"card\"]": {
   "http": 200,
   "object": "checkout.session",
   "mode": "setup",
   "session status": "open",
   "payment_method_types": [
    "card"
   ],
   "currency": "usd",
   "url": "omitted (carries a token)"
  },
  "billing portal session": {
   "http": 200,
   "object": "billing_portal.session",
   "url": "omitted (carries a token)"
  }
 },
 "account excerpt (GET /v1/account; id, email and URLs omitted)": {
  "object": "account",
  "type": "standard",
  "country": "BR",
  "default_currency": "brl",
  "charges_enabled": false,
  "payouts_enabled": false,
  "details_submitted": true,
  "capabilities": {
   "boleto_payments": "inactive",
   "card_payments": "inactive",
   "pix_payments": "inactive",
   "transfers": "inactive"
  }
 },
 "recovery: invoice search by metadata (eventually consistent)": {
  "request": "GET /v1/invoices/search?query=metadata['chargeId']:'<our charge id>'",
  "responses": [
   {
    "seconds_after_the_invoice_was_created": 7,
    "response": {
     "object": "search_result",
     "has_more": false,
     "url": "/v1/invoices/search",
     "next_page": null,
     "data": []
    }
   },
   {
    "seconds_after_the_invoice_was_created": 10,
    "response": {
     "object": "search_result",
     "has_more": false,
     "url": "/v1/invoices/search",
     "next_page": null,
     "data": []
    }
   },
   {
    "seconds_after_the_invoice_was_created": 14,
    "response": {
     "object": "search_result",
     "has_more": false,
     "url": "/v1/invoices/search",
     "next_page": null,
     "data": []
    }
   },
   {
    "seconds_after_the_invoice_was_created": 117,
    "response": {
     "object": "search_result",
     "has_more": false,
     "url": "/v1/invoices/search",
     "next_page": null,
     "data": [
      {
       "id": "in_1Urecj3tT6BiBPcoQH5vYzpe",
       "object": "invoice",
       "status": "open",
       "metadata": {
        "chargeId": "c-probe-send"
       }
      }
     ]
    }
   }
  ]
 },
 "recovery: pagination of invoices found by customer (limit, starting_after, has_more)": {
  "GET /v1/invoices?customer=<id>&limit=2": {
   "object": "list",
   "has_more": true,
   "url": "/v1/invoices",
   "data": [
    {
     "id": "in_1Urecj3tT6BiBPcoQH5vYzpe",
     "object": "invoice",
     "status": "open",
     "metadata": {
      "chargeId": "c-probe-send"
     }
    },
    {
     "id": "in_1Ureci3tT6BiBPcoJFRdJamL",
     "object": "invoice",
     "status": "uncollectible",
     "metadata": {
      "chargeId": "c-probe-unc"
     }
    }
   ]
  },
  "GET /v1/invoices?customer=<id>&limit=2&starting_after=<last id of the page above>": {
   "object": "list",
   "has_more": true,
   "url": "/v1/invoices",
   "data": [
    {
     "id": "in_1Urech3tT6BiBPcoell8uSBz",
     "object": "invoice",
     "status": "void",
     "metadata": {
      "chargeId": "c-probe-void"
     }
    },
    {
     "id": "in_1Ure903tT6BiBPcooh9hi8vH",
     "object": "invoice",
     "status": "paid",
     "metadata": {
      "chargeId": "c-probe-4"
     }
    }
   ]
  },
  "GET /v1/invoices?customer=<id>&limit=100 (the recovery read: filter on metadata.chargeId in the caller)": {
   "object": "list",
   "has_more": false,
   "url": "/v1/invoices",
   "data": [
    {
     "id": "in_1UredK3tT6BiBPcooLhEJzW4",
     "object": "invoice",
     "status": "open",
     "metadata": {
      "chargeId": "c-probe-decl"
     }
    },
    {
     "id": "in_1UredJ3tT6BiBPco7nkHkw3I",
     "object": "invoice",
     "status": "paid",
     "metadata": {
      "chargeId": "c-probe-disp"
     }
    },
    {
     "id": "in_1Urecj3tT6BiBPcoQH5vYzpe",
     "object": "invoice",
     "status": "open",
     "metadata": {
      "chargeId": "c-probe-send"
     }
    },
    {
     "id": "in_1Ureci3tT6BiBPcoJFRdJamL",
     "object": "invoice",
     "status": "uncollectible",
     "metadata": {
      "chargeId": "c-probe-unc"
     }
    },
    {
     "id": "in_1Urech3tT6BiBPcoell8uSBz",
     "object": "invoice",
     "status": "void",
     "metadata": {
      "chargeId": "c-probe-void"
     }
    },
    {
     "id": "in_1Ure903tT6BiBPcooh9hi8vH",
     "object": "invoice",
     "status": "paid",
     "metadata": {
      "chargeId": "c-probe-4"
     }
    },
    {
     "id": "in_1Urdvw3tT6BiBPcoxkqYKQjn",
     "object": "invoice",
     "status": "paid",
     "metadata": {
      "accountId": "a-probe",
      "chargeId": "c-probe-3",
      "tenantId": "t-probe"
     }
    },
    {
     "id": "in_1UrdvO3tT6BiBPcoPpZ0STUD",
     "object": "invoice",
     "status": "paid",
     "metadata": {
      "chargeId": "c-probe-2"
     }
    }
   ]
  }
 },
 "recovery: pagination of invoice items": {
  "GET /v1/invoiceitems?invoice=<id>&limit=1": {
   "object": "list",
   "has_more": true,
   "url": "/v1/invoiceitems",
   "data": [
    {
     "id": "ii_1Ure903tT6BiBPcozt30Bngv",
     "object": "invoiceitem",
     "amount": 1900,
     "currency": "usd",
     "description": "LOYALTY BASIC"
    }
   ]
  },
  "GET /v1/invoiceitems?invoice=<id>&limit=1&starting_after=<id above>": {
   "object": "list",
   "has_more": false,
   "url": "/v1/invoiceitems",
   "data": [
    {
     "id": "ii_1Ure903tT6BiBPco5kb8WbYd",
     "object": "invoiceitem",
     "amount": 4900,
     "currency": "usd",
     "description": "BOOKING PRO"
    }
   ]
  }
 },
 "recovery: pagination of invoice lines": {
  "GET /v1/invoices/{id}/lines?limit=1": {
   "object": "list",
   "has_more": true,
   "url": "/v1/invoices/in_1Ure903tT6BiBPcooh9hi8vH/lines",
   "data": [
    {
     "id": "il_1Ure903tT6BiBPco21VLEOvB",
     "object": "line_item",
     "amount": 1900,
     "currency": "usd",
     "description": "LOYALTY BASIC"
    }
   ]
  },
  "GET /v1/invoices/{id}/lines?limit=1&starting_after=<id above>": {
   "object": "list",
   "has_more": false,
   "url": "/v1/invoices/in_1Ure903tT6BiBPcooh9hi8vH/lines",
   "data": [
    {
     "id": "il_1Ure903tT6BiBPcoh1GStgWS",
     "object": "line_item",
     "amount": 4900,
     "currency": "usd",
     "description": "BOOKING PRO"
    }
   ]
  }
 },
 "test clock A: a customer on a clock, a send_invoice invoice, +3 days (an endpoint was registered: the deliveries are listed)": {
  "POST /v1/test_helpers/test_clocks": {
   "id": "clock_1UredN3tT6BiBPcoNi3QDAgA",
   "object": "test_helpers.test_clock",
   "status": "ready",
   "frozen_time": 1798467045
  },
  "POST /v1/customers (test_clock=<id>)": {
   "id": "cus_VtRWfFH9CRP1mg",
   "object": "customer",
   "test_clock": "clock_1UredN3tT6BiBPcoNi3QDAgA"
  },
  "POST /v1/invoices/{id}/finalize (days_until_due=1)": {
   "id": "in_1UredN3tT6BiBPcola7Ppqo6",
   "status": "open",
   "collection_method": "send_invoice",
   "amount_due": 2000,
   "due_date": 1798553445,
   "customer": "cus_VtRWfFH9CRP1mg"
  },
  "POST /v1/test_helpers/test_clocks/{id}/advance": {
   "id": "clock_1UredN3tT6BiBPcoNi3QDAgA",
   "status": "advancing",
   "frozen_time": 1798467045
  },
  "GET /v1/test_helpers/test_clocks/{id} (once ready)": {
   "id": "clock_1UredN3tT6BiBPcoNi3QDAgA",
   "status": "ready",
   "frozen_time": 1798726245
  },
  "GET /v1/invoices/{id} (after the advance)": {
   "id": "in_1UredN3tT6BiBPcola7Ppqo6",
   "status": "open",
   "collection_method": "send_invoice",
   "amount_due": 2000,
   "amount_paid": 0,
   "due_date": 1798553445
  },
  "seconds the clock is past the invoice due date": 172800,
  "events delivered for the invoice": [
   "invoice.created",
   "invoice.updated",
   "invoice.updated",
   "invoice.finalized"
  ]
 },
 "test clock B: the same shape, +35 days (no endpoint registered)": {
  "POST /v1/test_helpers/test_clocks": {
   "id": "clock_1UrgUt3tT6BiBPcolJn7H5HP",
   "object": "test_helpers.test_clock",
   "status": "ready",
   "frozen_time": 1798474207
  },
  "POST /v1/customers (test_clock=<id>)": {
   "id": "cus_VtTRSebavrLvsD",
   "object": "customer",
   "test_clock": "clock_1UrgUt3tT6BiBPcolJn7H5HP"
  },
  "POST /v1/invoices/{id}/finalize (days_until_due=1)": {
   "id": "in_1UrgUt3tT6BiBPco3IONKViE",
   "status": "open",
   "collection_method": "send_invoice",
   "amount_due": 2000,
   "due_date": 1798560607,
   "customer": "cus_VtTRSebavrLvsD"
  },
  "POST /v1/test_helpers/test_clocks/{id}/advance": {
   "id": "clock_1UrgUt3tT6BiBPcolJn7H5HP",
   "status": "advancing",
   "frozen_time": 1798474207
  },
  "GET /v1/test_helpers/test_clocks/{id} (once ready)": {
   "id": "clock_1UrgUt3tT6BiBPcolJn7H5HP",
   "status": "ready",
   "frozen_time": 1801498207
  },
  "GET /v1/invoices/{id} (after the advance)": {
   "id": "in_1UrgUt3tT6BiBPco3IONKViE",
   "status": "open",
   "collection_method": "send_invoice",
   "amount_due": 2000,
   "amount_paid": 0,
   "due_date": 1798560607
  },
  "seconds the clock is past the invoice due date": 2937600
 },
 "hosted invoice URL over one invoice's life (a fingerprint per read; the value carries a token and is never recorded)": {
  "reads of one invoice": [
   {
    "call": "finalize response",
    "seconds_after_finalize": 0,
    "invoice.status": "open",
    "url_sha256_prefix": "7d8337d7"
   },
   {
    "call": "read",
    "seconds_after_finalize": 66,
    "invoice.status": "open",
    "url_sha256_prefix": "7ec9694a"
   },
   {
    "call": "read",
    "seconds_after_finalize": 122,
    "invoice.status": "open",
    "url_sha256_prefix": "7ec9694a"
   },
   {
    "call": "read",
    "seconds_after_finalize": 156,
    "invoice.status": "open",
    "url_sha256_prefix": "3dc8c557"
   },
   {
    "call": "read",
    "seconds_after_finalize": 202,
    "invoice.status": "paid",
    "url_sha256_prefix": "7a259305"
   },
   {
    "call": "read",
    "seconds_after_finalize": 1877,
    "invoice.status": "paid",
    "url_sha256_prefix": "bc44e306"
   },
   {
    "call": "read",
    "seconds_after_finalize": 1877,
    "invoice.status": "paid",
    "url_sha256_prefix": "bc44e306"
   }
  ],
  "distinct values": 5,
  "every distinct value opened in a browser after payment": "rendered the same invoice, US$ 68.00, paid",
  "clock run B (no browser involved)": {
   "finalize response": "274f7c83",
   "read after the 35-day advance": "1595c974",
   "both opened in a browser after the advance": "the invoice with \"Pay with card\"; no expired or overdue text"
  }
 },
 "linkage: the fields a refund or a dispute event carries (what parseWebhook can fill locally)": {
  "refund.created": {
   "id": "re_3Ure913tT6BiBPco0fnqBVQE",
   "charge": "ch_3Ure913tT6BiBPco0cEXrZBg",
   "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
   "customer": "cus_VtQm6nz9jHAeF0",
   "amount": 1000,
   "invoice": "<no such field>",
   "metadata": {
    "note": "partial"
   }
  },
  "charge.refunded": {
   "id": "ch_3Ure913tT6BiBPco0cEXrZBg",
   "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
   "customer": "cus_VtQm6nz9jHAeF0",
   "amount": 6800,
   "amount_refunded": 1000,
   "invoice": "<no such field>",
   "metadata": {}
  },
  "charge.dispute.created": {
   "id": "du_1Uredr3tT6BiBPco9xGTIPFv",
   "charge": "ch_3UredK3tT6BiBPco19DxGvo2",
   "payment_intent": "pi_3UredK3tT6BiBPco1j3buFSc",
   "customer": "<no such field>",
   "amount": 3000,
   "invoice": "<no such field>",
   "metadata": {}
  }
 },
 "customer created over REST (a US address and our ids in metadata)": {
  "id": "cus_VtQm6nz9jHAeF0",
  "object": "customer",
  "email": "probe@example.com",
  "metadata": {
   "accountId": "a-probe",
   "tenantId": "t-probe"
  },
  "address": {
   "city": "South San Francisco",
   "state": "CA",
   "postal_code": "94080",
   "country": "US"
  }
 },
 "REST response headers kept (the account default API version)": {
  "Content-Type": "application/json",
  "Stripe-Version": "2026-12-16.endive"
 },
 "idempotency: invoice item, the original request, the replay with the same key, and the same key with other parameters": {
  "original: POST /v1/invoiceitems (Idempotency-Key: <key K>)": {
   "http": 200,
   "request": {
    "amount": 1900,
    "currency": "usd",
    "description": "LOYALTY BASIC"
   },
   "response headers": {
    "Idempotent-Replayed": "<header absent>"
   },
   "response": {
    "id": "ii_1Urdvw3tT6BiBPco1OuqY1aT",
    "object": "invoiceitem",
    "amount": 1900,
    "currency": "usd",
    "description": "LOYALTY BASIC",
    "invoice": "in_1Urdvw3tT6BiBPcoxkqYKQjn"
   }
  },
  "replay: the same key and the same parameters": {
   "http": 200,
   "response headers": {
    "Idempotent-Replayed": "true"
   },
   "response": {
    "id": "ii_1Urdvw3tT6BiBPco1OuqY1aT",
    "object": "invoiceitem",
    "amount": 1900,
    "currency": "usd",
    "description": "LOYALTY BASIC",
    "invoice": "in_1Urdvw3tT6BiBPcoxkqYKQjn"
   },
   "same item id as the original": true
  },
  "POST /v1/invoices (Idempotency-Key: <key L>, days_until_due 9 where key L was first used with another value)": {
   "http": 400,
   "response headers": {
    "Idempotent-Replayed": "<header absent>"
   },
   "error": {
    "type": "idempotency_error",
    "message": "Keys for idempotent requests can only be used with the same parameters they were first used with. Try using a key other than 'probe-c-probe-send' if you meant to execute a different request."
   }
  }
 },
 "void: an open invoice, the same invoice again, a paid invoice": {
  "POST /v1/invoices/{open invoice}/void": {
   "http": 200,
   "response": {
    "id": "in_1Urech3tT6BiBPcoell8uSBz",
    "object": "invoice",
    "status": "void",
    "amount_due": 1000,
    "amount_paid": 0,
    "currency": "usd"
   }
  },
  "POST /v1/invoices/{the same invoice}/void": {
   "http": 400,
   "error": {
    "type": "invalid_request_error",
    "message": "You can only pass in open invoices. This invoice isn't open."
   }
  },
  "POST /v1/invoices/{paid invoice}/void": {
   "http": 400,
   "error": {
    "type": "invalid_request_error",
    "message": "Invoices with `paid` payments cannot be voided."
   }
  }
 },
 "invoice_payments lookup: the filter and the response for each PaymentIntent a refund or dispute event named": {
  "GET /v1/invoice_payments?payment[type]=payment_intent&payment[payment_intent]=<PI of the refunded charge>": {
   "http": 200,
   "has_more": false,
   "data": [
    {
     "id": "inpay_1Ure913tT6BiBPco9u6K51f8",
     "object": "invoice_payment",
     "amount_paid": 6800,
     "currency": "usd",
     "invoice": "in_1Ure903tT6BiBPcooh9hi8vH",
     "status": "paid",
     "payment": {
      "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
      "type": "payment_intent"
     }
    }
   ]
  },
  "GET /v1/invoice_payments?payment[type]=payment_intent&payment[payment_intent]=<PI of the won dispute>": {
   "http": 200,
   "has_more": false,
   "data": [
    {
     "id": "inpay_1UredK3tT6BiBPcoGF2SZ1ok",
     "object": "invoice_payment",
     "amount_paid": 3000,
     "currency": "usd",
     "invoice": "in_1UredJ3tT6BiBPco7nkHkw3I",
     "status": "paid",
     "payment": {
      "payment_intent": "pi_3UredK3tT6BiBPco1j3buFSc",
      "type": "payment_intent"
     }
    }
   ]
  },
  "GET /v1/invoice_payments?payment[type]=payment_intent&payment[payment_intent]=<PI of the lost dispute>": {
   "http": 200,
   "has_more": false,
   "data": [
    {
     "id": "inpay_1Urego3tT6BiBPcoW6tmm1Fx",
     "object": "invoice_payment",
     "amount_paid": 2500,
     "currency": "usd",
     "invoice": "in_1Uregn3tT6BiBPco1MHbZZil",
     "status": "paid",
     "payment": {
      "payment_intent": "pi_3Urego3tT6BiBPco17DQtuvP",
      "type": "payment_intent"
     }
    }
   ]
  },
  "GET /v1/invoice_payments?payment[type]=payment_intent&payment[payment_intent]=<a PaymentIntent that no invoice paid>": {
   "http": 200,
   "has_more": false,
   "data": []
  },
  "the invoice each lookup returned is the one whose metadata.chargeId is our reference": {
   "refunded charge: in_1Ure903… created with metadata": {
    "chargeId": "c-probe-4"
   },
   "won dispute: in_1UredJ3… created with metadata": {
    "chargeId": "c-probe-disp"
   },
   "lost dispute: in_1Uregn3… created with metadata": {
    "chargeId": "c-probe-lost"
   }
  }
 },
 "refunds: the partial request and the remaining request, each with its response": {
  "POST /v1/refunds (payment_intent, amount 1000)": {
   "http": 200,
   "response": {
    "id": "re_3Ure913tT6BiBPco0fnqBVQE",
    "object": "refund",
    "amount": 1000,
    "currency": "usd",
    "charge": "ch_3Ure913tT6BiBPco0cEXrZBg",
    "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
    "status": "succeeded",
    "metadata": {
     "note": "partial"
    }
   }
  },
  "POST /v1/refunds (payment_intent, no amount: the remaining balance)": {
   "http": 200,
   "response": {
    "id": "re_3Ure913tT6BiBPco0a0iALr6",
    "object": "refund",
    "amount": 5800,
    "currency": "usd",
    "charge": "ch_3Ure913tT6BiBPco0cEXrZBg",
    "payment_intent": "pi_3Ure913tT6BiBPco0YJqvb2d",
    "status": "succeeded",
    "metadata": {
     "note": "rest"
    }
   }
  }
 },
 "disputes: submitting evidence and the dispute afterwards, won and lost": {
  "POST /v1/disputes/{id} (evidence.uncategorized_text = winning_evidence, submit true)": {
   "http": 200,
   "response": {
    "id": "du_1Uredr3tT6BiBPco9xGTIPFv",
    "object": "dispute",
    "amount": 3000,
    "currency": "usd",
    "charge": "ch_3UredK3tT6BiBPco19DxGvo2",
    "payment_intent": "pi_3UredK3tT6BiBPco1j3buFSc",
    "reason": "fraudulent",
    "status": "under_review"
   }
  },
  "GET /v1/disputes/{id} (the same dispute, later)": {
   "http": 200,
   "response": {
    "id": "du_1Uredr3tT6BiBPco9xGTIPFv",
    "object": "dispute",
    "amount": 3000,
    "currency": "usd",
    "charge": "ch_3UredK3tT6BiBPco19DxGvo2",
    "payment_intent": "pi_3UredK3tT6BiBPco1j3buFSc",
    "reason": "fraudulent",
    "status": "won"
   }
  },
  "POST /v1/disputes/{id} (evidence.uncategorized_text = losing_evidence, submit true)": {
   "http": 200,
   "response": {
    "id": "du_1Uregr3tT6BiBPcoITH1N5de",
    "object": "dispute",
    "amount": 2500,
    "currency": "usd",
    "charge": "ch_3Urego3tT6BiBPco1q5Q3lHn",
    "payment_intent": "pi_3Urego3tT6BiBPco17DQtuvP",
    "reason": "fraudulent",
    "status": "under_review"
   }
  },
  "GET /v1/disputes/{id} (the other dispute, later)": {
   "http": 200,
   "response": {
    "id": "du_1Uregr3tT6BiBPcoITH1N5de",
    "object": "dispute",
    "amount": 2500,
    "currency": "usd",
    "charge": "ch_3Urego3tT6BiBPco1q5Q3lHn",
    "payment_intent": "pi_3Urego3tT6BiBPco17DQtuvP",
    "reason": "fraudulent",
    "status": "lost"
   }
  }
 },
 "tax ids: us_ein accepted, us_ein rejected, br_cnpj accepted": {
  "POST /v1/customers/{id}/tax_ids (us_ein, a valid value)": {
   "http": 200,
   "response": {
    "id": "txi_1Urecg3tT6BiBPcoV0f8GMRz",
    "object": "tax_id",
    "type": "us_ein",
    "value": "12-3456789",
    "country": "US",
    "verification": {
     "status": "unavailable",
     "verified_address": null,
     "verified_name": null
    }
   }
  },
  "POST /v1/customers/{id}/tax_ids (us_ein, \"123\")": {
   "http": 400,
   "error": {
    "type": "invalid_request_error",
    "code": "tax_id_invalid",
    "message": "Invalid value for us_ein.",
    "param": "value"
   }
  },
  "POST /v1/customers/{id}/tax_ids (br_cnpj)": {
   "http": 200,
   "response": {
    "id": "txi_1Urecg3tT6BiBPcoBBTaf4G3",
    "object": "tax_id",
    "type": "br_cnpj",
    "value": "11.222.333/0001-81",
    "country": "BR",
    "verification": {
     "status": "unavailable",
     "verified_address": null,
     "verified_name": null
    }
   }
  }
 },
 "currency: an invoice created with no currency, an item in usd, and the explicit usd invoice": {
  "POST /v1/invoices (no currency)": {
   "http": 200,
   "response": {
    "id": "in_1UrdvO3tT6BiBPcoPpZ0STUD",
    "object": "invoice",
    "status": "draft",
    "currency": "brl",
    "amount_due": 0,
    "amount_paid": 0,
    "collection_method": "send_invoice"
   }
  },
  "POST /v1/invoiceitems (currency usd) on that invoice": {
   "http": 400,
   "error": {
    "type": "invalid_request_error",
    "message": "You cannot combine currencies on a single invoice. This invoice has invoice items currency usd that conflicts with the invoice currency brl."
   }
  },
  "POST /v1/invoices (currency usd)": {
   "http": 200,
   "response": {
    "id": "in_1Urdvw3tT6BiBPcoxkqYKQjn",
    "object": "invoice",
    "status": "draft",
    "currency": "usd",
    "amount_due": 0,
    "amount_paid": 0,
    "collection_method": "send_invoice"
   }
  }
 },
 "zero-total invoice: finalize with no item": {
  "POST /v1/invoices/{id}/finalize (the invoice has no item, amount_due 0)": {
   "http": 200,
   "response": {
    "id": "in_1UrdvO3tT6BiBPcoPpZ0STUD",
    "object": "invoice",
    "status": "paid",
    "currency": "brl",
    "amount_due": 0,
    "amount_paid": 0,
    "collection_method": "send_invoice"
   }
  }
 },
 "address validation: an invalid state and ZIP, and no address at all": {
  "POST /v1/customers (state ZZ, postal_code ABCDE, country US, an email)": {
   "http": 200,
   "address": {
    "city": "X",
    "state": "ZZ",
    "postal_code": "ABCDE",
    "country": "US"
   }
  },
  "POST /v1/invoices (usd, send_invoice) for that customer": {
   "http": 200,
   "response": {
    "id": "in_1UrefZ3tT6BiBPco5Q6hReYp",
    "object": "invoice",
    "status": "draft",
    "currency": "usd",
    "amount_due": 0,
    "amount_paid": 0,
    "collection_method": "send_invoice"
   }
  },
  "POST /v1/invoices/{id}/finalize (one item of 500)": {
   "http": 200,
   "response": {
    "id": "in_1UrefZ3tT6BiBPco5Q6hReYp",
    "object": "invoice",
    "status": "open",
    "currency": "usd",
    "amount_due": 500,
    "amount_paid": 0,
    "collection_method": "send_invoice"
   }
  },
  "POST /v1/customers (no address, an email)": {
   "http": 200,
   "address": null
  }
 },
 "events around POST /v1/invoices/{id}/send (one invoice, seconds on the probe clock from the finalize call)": {
  "what each time measures": "calls: the moment the response came back; events: \"created\" is Stripe's whole-second timestamp of the event, \"received\" is when the listener got the delivery",
  "finalize call (auto_advance=false) returned": 0.0,
  "send call returned": 2.4,
  "invoice.status in the send response": "open",
  "events from the finalize on": [
   {
    "type": "invoice.updated",
    "created (whole second)": 0,
    "received": 0.3
   },
   {
    "type": "invoice.finalized",
    "created (whole second)": 0,
    "received": 0.4
   },
   {
    "type": "invoice.sent",
    "created (whole second)": 2,
    "received": 2.7
   }
  ],
  "reading": "no invoice.sent was delivered after the finalize call and before the send call returned; invoice.sent was created in the second of the send call and received after it returned"
 },
 "payment intent of the first invoice (no payment methods pinned): Pix offered, left in requires_action": {
  "GET /v1/payment_intents?limit=3": {
   "http": 200,
   "data": [
    {
     "id": "pi_3Urdvx3tT6BiBPco1aqSZMuD",
     "object": "payment_intent",
     "status": "requires_action",
     "currency": "usd",
     "amount": 6800,
     "payment_method_types": [
      "card",
      "pix"
     ],
     "next_action.type": "pix_display_qr_code"
    }
   ]
  }
 },
 "dispute balance transactions (the fee is in BRL, the dispute amount in USD)": {
  "GET /v1/disputes/{id} (dispute.balance_transactions)": {
   "http": 200,
   "dispute": {
    "id": "du_1Uredr3tT6BiBPco9xGTIPFv",
    "amount": 3000,
    "currency": "usd",
    "status": "won"
   },
   "balance_transactions": [
    {
     "id": "txn_1Uredr3tT6BiBPcolLAzWP3j",
     "object": "balance_transaction",
     "type": "adjustment",
     "reporting_category": "dispute",
     "description": "Chargeback withdrawal for ch_3UredK3tT6BiBPco19DxGvo2",
     "amount": -17013,
     "fee": 5500,
     "net": -22513,
     "currency": "brl",
     "status": "pending",
     "fee_details": [
      {
       "amount": 5500,
       "currency": "brl",
       "description": "Dispute fee",
       "type": "stripe_fee"
      }
     ]
    },
    {
     "id": "txn_1Uree73tT6BiBPcosTKkOKh4",
     "object": "balance_transaction",
     "type": "adjustment",
     "reporting_category": "dispute_reversal",
     "description": "Chargeback reversal for ch_3UredK3tT6BiBPco19DxGvo2",
     "amount": 17013,
     "fee": 0,
     "net": 17013,
     "currency": "brl",
     "status": "pending",
     "fee_details": []
    }
   ]
  }
 },
 "zero-total invoice: the events delivered after its finalize, and the invoice.paid excerpt": {
  "events (in delivery order)": [
   "invoice.updated",
   "invoice.finalized",
   "invoice.paid",
   "invoice.payment_succeeded"
  ],
  "invoice.paid": {
   "id": "evt_1Urdvi3tT6BiBPcoj3yRwU7W",
   "type": "invoice.paid",
   "api_version": "2026-12-16.endive",
   "data.object": {
    "id": "in_1UrdvO3tT6BiBPcoPpZ0STUD",
    "object": "invoice",
    "status": "paid",
    "currency": "brl",
    "amount_due": 0,
    "amount_paid": 0,
    "collection_method": "send_invoice",
    "metadata": {
     "chargeId": "c-probe-2"
    }
   }
  }
 },
 "tax: settings and registrations on a Brazilian account": {
  "GET /v1/tax/settings": {
   "http": 400,
   "error": {
    "type": "invalid_request_error",
    "message": "Stripe Tax isn't yet supported for your country. Please contact stripe-tax-support@stripe.com to register your interest or if you want to collect tax in a supported market."
   }
  },
  "GET /v1/tax/registrations?status=all": {
   "http": 400,
   "error": {
    "type": "invalid_request_error",
    "message": "Stripe Tax isn't yet supported for your country. Please contact stripe-tax-support@stripe.com to register your interest or if you want to collect tax in a supported market."
   }
  }
 },
 "invoice reads after the refunds and after the lost dispute (the invoice stays paid)": {
  "GET /v1/invoices/{refunded invoice} after both refunds": {
   "id": "in_1Ure903tT6BiBPcooh9hi8vH",
   "object": "invoice",
   "status": "paid",
   "currency": "usd",
   "amount_due": 6800,
   "amount_paid": 6800,
   "metadata": {
    "chargeId": "c-probe-4"
   }
  },
  "GET /v1/invoices/{lost-dispute invoice} after the dispute closed as lost": {
   "id": "in_1Uregn3tT6BiBPco1MHbZZil",
   "object": "invoice",
   "status": "paid",
   "currency": "usd",
   "amount_due": 2500,
   "amount_paid": 2500,
   "metadata": {
    "chargeId": "c-probe-lost"
   }
  }
 },
 "the 80 deliveries to the first endpoint (registered without api_version): signature, age, ids and versions": {
  "deliveries": 80,
  "signature verified with the BFF algorithm (sig_ok true)": 80,
  "inside the 300 s tolerance (tolerance_ok true)": 80,
  "age in seconds (min, max)": [
   0,
   1
  ],
  "distinct event ids": 80,
  "api_version values seen": [
   "2026-12-16.endive"
  ],
  "Content-Type values seen": [
   "application/json; charset=utf-8"
  ],
  "events by type": {
   "charge.dispute.closed": 2,
   "charge.dispute.created": 2,
   "charge.dispute.updated": 2,
   "charge.refunded": 2,
   "charge.succeeded": 3,
   "invoice.created": 10,
   "invoice.deleted": 1,
   "invoice.finalized": 10,
   "invoice.marked_uncollectible": 1,
   "invoice.paid": 5,
   "invoice.payment_action_required": 1,
   "invoice.payment_failed": 2,
   "invoice.payment_succeeded": 4,
   "invoice.sent": 1,
   "invoice.updated": 29,
   "invoice.voided": 1,
   "refund.created": 2,
   "refund.updated": 2
  }
 }
}
```
