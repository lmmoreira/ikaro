# Ikaro assistant — Discovery

**Status** · Initial brief · 2026-12-14 · Pre-canonical · [Discovery priorities](../proprity.md)

## Outcome

An authenticated manager can describe an unusual problem in their own words and receive an explanation grounded in product guidance and permitted business data. Test whether this improves resolution enough to justify recurring cost.

## Historical questions & decisions

- 2026-12-14 — Where does AI add value? Explore open-ended troubleshooting after deterministic help and diagnostics. Keep onboarding, website creation and routine configuration usable independently.
- 2026-12-14 — Is MCP required? Leave transport open. First establish the narrow capabilities a support conversation actually needs.

## First experiment

“Tenho dois profissionais livres na sexta. Por que a limpeza de pele só aparece de manhã?”

1. Clarify the service and date when ambiguous. Use the tenant's timezone.
2. Retrieve a reviewed [help article](../help-center/help-center.md) for general behavior. Request [diagnostic evidence](../business-diagnostics/business-diagnostics.md) for the actual service and interval.
3. Explain only supported causes. If the shared device is occupied, show the relevant interval without naming another customer. Link to the permitted screen.
4. If evidence is missing, contradictory or outdated, state the uncertainty and offer a minimal support summary for the manager to review.

## Technical questions and boundaries

Inspect the [existing public chatbot](../../../apps/backend/src/contexts/platform/application/use-cases/send-chat-message.use-case.ts) for reusable provider, accounting and failure handling. Keep privileged tools, conversations and permissions isolated from public visitors.

- Start read-only. Derive tenant and actor from the authenticated request and enforce permissions per operation. Keep raw SQL, production credentials, source code and internal engineering docs outside the assistant.
- Compare direct typed tools with MCP only when another client needs the same capabilities. Keep domain decisions in existing use cases.
- What data must reach a provider? Define redaction, retention, audit scope and per-tenant budgets. Bound calls and latency. Preserve direct help during outages or exhausted budgets.
- Defer mutations, autonomous actions and BI. Any later write needs a separate decision on review, authorization and recovery.

Evaluate anonymized support cases against direct help and diagnostic screens. Compare verified resolution, unsupported claims, escalation quality, latency and cost per resolved case. Include ambiguous requests, denied access and provider failure. Stop if the simpler path performs as well.
