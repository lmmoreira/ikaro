# Discovery priorities

**2026-12-14 · Proposed discussion order** · Focus on Brazilian appointment businesses reaching their first real booking. These priorities guide discovery. They do not assign milestones or add launch gates.

## Product experience

| Order | Discovery | Next decision |
|---|---|---|
| 1 · Now | [Smart onboarding](smart-onboarding/smart-onboarding.md) | Walk through solo and shared-resource businesses. Reconcile existing presets with M24 before separating appointment setup. Include guided website creation and a booking check. |
| 2 · Next | [Product simplification](product-simplification/product-simplification.md) | Observe a manager adding a service or professional after signup. Identify which advanced choices can stay hidden until needed. |
| 3 · Next | [Business diagnostics](business-diagnostics/business-diagnostics.md) | Trace an unavailable slot back to the booking decision. Move this earlier if unexplained availability blocks activation. |
| 4 · Pilot feedback | [Help center](help-center/help-center.md) | Turn recurring questions into verified guides linked from the relevant screens. |
| 5 · Conditional | [Ikaro assistant](ikaro-assistant/ikaro-assistant.md) | Compare unresolved questions against the cost and accuracy of read-only AI assistance. Proceed only with a meaningful improvement. |

Start with one end-to-end appointment journey. Record where owners need help, whether they can publish a usable link and whether customers complete a real booking. Revisit this order after the first assisted setups. Keep classes and sessions in M24. No runtime AI is required for the first four discoveries.

## Billing follow-ups

Track these in parallel using the reserved sequence and prerequisites in [M26](../../plan/M26-TENANT-BILLING-COLLECTION-LAUNCH.md). The numbers below are existing targets. Product discovery order does not change them.

| Target | Discovery | Revisit when |
|---|---|---|
| M29 | [Automatic collection](automatic-collection/automatic-collection.md) | Production Asaas PJ is live and M26-S39 evidence is available. Verify Pix Automático and the hosted card flow against the provider. |
| M30 | [Annual billing](annual-billing/annual-billing.md) | Annual prices are decided. Check cycle changes and mid-year additions against the preceding collection work. |

## Already promoted

Keep these as decision history. Follow their plans for delivery status and launch requirements.

- [Multivertical booking](multivertical-booking/multivertical-booking.md) — M21–M24. Reuse the [onboarding presets](multivertical-booking/multivertical-booking_ONBOARDING_PRESETS.md).
- [Tenant billing](tenant-billing/tenant-billing.md) — M25–M26. Continue existing launch verification separately.
- [Tenant purge](tenant-purge/tenant-purge.md) — [M27](../../plan/M27-TENANT-PURGE.md). Preserve the existing M26 launch dependency.
- [Stripe / US](stripe-us/stripe-us.md) — [M28](../../plan/M28-STRIPE-US.md), staging in Stripe test mode. Production activation waits for a live Stripe account and the US sales-tax decision; verify fees and provider behavior.

## Promotion

Keep open questions, evidence and prototype work inside each discovery folder. Reconcile overlapping use cases and stories before promotion. A discovery can yield multiple milestones or close without implementation.
