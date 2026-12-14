# Help center — Discovery

**Status** · Initial brief · 2026-12-14 · Pre-canonical · [Discovery priorities](../proprity.md)

## Outcome

A manager can find a short, accurate answer from the screen where they got stuck, follow it and return to their task. Support both pt-BR and English without runtime AI.

## Historical questions & decisions

- 2026-12-14 — How should engineering knowledge reach clients? Use reviewed customer-facing guides derived from shipped behavior. Keep internal notes and planned features out of customer search.
- 2026-12-14 — Is a chatbot required? Start with contextual links, searchable guides and a route to human support.

## Proposed first articles

| Customer question | Entry point | Evidence to check |
|---|---|---|
| Como altero meus horários? | Schedule settings | Verify normal hours and exceptions in the current UI |
| Por que não aparecem horários? | Availability view | Explain common causes and link to [diagnostics](../business-diagnostics/business-diagnostics.md) when available |
| Como publico meu site? | Hotsite preview | Verify draft, publication and access requirements |
| Como adiciono um profissional? | Team settings | Distinguish scheduling from staff login |

Start with [use cases](../../USE_CASES.md) and [business rules](../../BUSINESS_LOGIC_REFERENCE.md). Verify each instruction against the released interface and current locale labels. A general article can describe possibilities. A claim about this tenant requires authorized live evidence.

## Decisions to test

- Does one contextual link solve the task before a search box is needed? Compare with keyword search including common synonyms and accents.
- Which content is public, and which links depend on role or plan? Handle inaccessible destinations, missing translations and no results.
- Who reviews each language after a feature changes? Try stable article IDs, owning feature, review date and a release check before adopting a publishing system.
- Track failed searches with personal data removed, task completion and repeated support requests. Use real questions to select the next articles.

Keep a future assistant able to cite published articles. Defer a vector index, dedicated CMS and generated answers until simpler retrieval has measurable gaps.
