# TD78 — Ikaro Design System and Prototype Alignment

## Status
- **Type**: Technical Debt / Design System and UX Consistency
- **Priority**: High (shared UI and prototype drift affects discovery, implementation, and review)
- **Context**: apps/web, journeys, design-system documentation, agent skills and checks
- **Created**: 2026-12-18
- **Discovered**: User-reported drift and review of existing prototype and UI workflows.
- **Decision status**: Ready for story discovery in dependency order; each story requires `/story-discovery` before implementation. Inventory may refine rollout partitions without dropping scope.
- **Related**: `journeys/README.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives; `.agents/skills/prototype/SKILL.md`; `.agents/skills/create-discovery/SKILL.md`.

## Problem

Ikaro already has shared React UI primitives under `apps/web/shared/components/ui/`, prototype styles and shells under `journeys/shared/`, and documented UI conventions. These are separately maintained representations: for example, `journeys/shared/feedback-pane.css` explicitly mirrors React feedback and action-pane components. `docs/ANTI_PATTERNS.md` records a list-screen discrepancy involving filter placement and row styling. The prototype skill prescribes manual comparison with the real component, but contributors and agents lack one complete, navigable contract mapping foundations, components, states, behavior and patterns across the two representations. A code-wins rule alone does not prove parity or ensure the code itself conforms to an intended, agreed design.

The initial inventory found 597 HTML files under `journeys/**/prototypes/`, including indexes; this is a snapshot, not a count of unique screens or defects. Those folders include both shipped and planned journeys. Their status, meaningful states, actual implementation and applicable design context must be established before remediation. Existing `docs/discovery/**` prototypes are excluded from the retrofit; future discovery workflows should nevertheless be able to use the design system.

## Chosen approach

Decided with the user in this session: create a rich, documented design system grounded in Ikaro's existing product, with reusable HTML/CSS prototype representations mapped to real React components and patterns. A skill and suitable checks will help maintain parity. Dashboard and account shells retain their fixed SaaS styling; tenant-branded flows use their documented branded boundary. Do not assume one visual system applies to all contexts.

For shipped behavior, inspect actual code and intended product/design decisions; reconcile prototype and code against the agreed design. A mismatch is evidence to investigate, not proof that either side is defective. Correct actual code defects or missing reusable capabilities in the appropriate story. For unbuilt functionality, distinguish proposed design from existing implementation and preserve its story and business intent. Escalate conflicting or undocumented product decisions during story discovery. HTML representations need not duplicate full production functionality, but document and test the interactions needed for the intended prototype review or usability testing. Never claim that skill instructions alone guarantee zero drift.

Shared design-system materials, catalogs, visual comparisons and automation must reuse existing infrastructure where suitable; choose exact tools and token-sharing mechanism in story discovery based on an inventory and a working pilot. No mandatory Storybook, Figma, new runtime or framework is assumed. Story-level file lists name known roots and likely files; discoveries must expand exact files after inventory and before parallel execution. Existing discovery prototypes are not changed by this TD.

## Dependencies

```mermaid
graph TD
  S01[01 Inventory and contract] --> S02[02 Foundations and guidelines]
  S01 --> S03[03 Component parity pilot]
  S02 --> S03
  S03 --> S04[04 Shared components and catalog]
  S04 --> S05[05 Patterns and shared shells]
  S05 --> S06[06 Manager and staff prototypes]
  S05 --> S07[07 Customer and guest prototypes]
  S05 --> S08[08 Platform prototypes]
  S05 --> S09[09 Skills and parity checks]
  S06 --> S10[10 Reconciliation]
  S07 --> S10
  S08 --> S10
  S09 --> S10
```

Rollout stories may overlap on shared files and must not run concurrently until `/run-batch` verifies their actual file lists; shared fixes belong in the foundation stories or are sequenced. If inventory demonstrates a group is too large for one PR, split it into dependency-ordered stories before implementation; all actor folders and prototype files remain in scope.

### Story 1 — Inventory, boundaries and design-system contract

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `journeys/README.md`; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives; `docs/ANTI_PATTERNS.md`.
**Dependencies:** none
**Pattern:** inventory and explicit representation mapping.

**Description:** Inventory existing UI and prototype assets, tokens, shells, reusable controls, common patterns, state coverage, relevant checks and documentation. Classify every journey prototype folder and HTML file including indexes by actor, journey, design context, shipped/planned status and known code mapping; capture unknowns rather than guessing. Identify actual drift and planned design changes with evidence, check existing TDs for overlap, and establish a maintainable design-system entry point, ownership, parity semantics and discrepancy-resolution policy. Include a concrete breakdown of rollout stories and file sets, preserving all journey prototype scope and excluding `docs/discovery/**` retrofits.

**Prototype references:** `journeys/{manager,staff,customer,guest,platform}/prototypes/`.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `docs/` — new design-system entry point and inventory; exact paths agreed in discovery.
- `td/TD78-IKARO-DESIGN-SYSTEM-AND-PROTOTYPE-ALIGNMENT.md` — refined partitions and verified dependencies.
- `journeys/README.md` — links and ownership only where needed.

**Acceptance criteria — product:**
- [ ] A reader can find the current design-system contract and distinguish existing, planned and unknown representations.
- [ ] Every journey prototype folder and HTML file is accounted for, including indexes, with actor, status and applicable context; known discrepancies have evidence and an owner or follow-up story.
- [ ] Dashboard, customer account and tenant-branded boundaries and the rules for resolving code/design disagreements are documented.
**Acceptance criteria — technical:**
- Unit: none — documentation and inventory only; verify counts and paths with reproducible read-only commands.
- E2E: none — no behavior change.
- [ ] Validate inventory paths, story partitions, links and existing checks; no discovery prototype retrofit.
- [ ] Coverage ≥80% on changed code where applicable; `tsc --noEmit` and lint clean when code changes.

### Story 2 — Foundations, tokens and UX guidelines

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** Story 1 design-system entry point; `docs/ENGINEERING_RULES_FRONTEND.md`; `docs/ENGINEERING_RULES_SHARED.md` § Authoring new i18n UI copy keys; `journeys/README.md`.
**Dependencies:** TD78-S01
**Pattern:** semantic design tokens and documented context boundaries.

**Description:** Define and document existing and agreed foundations: color and semantic roles, typography, spacing, sizes, borders, icons, motion, responsive behavior, focus, content terminology, localization and accessibility. Map SaaS and branded contexts to real styles and prototype assets, including permitted customization. Choose and document a maintainable synchronization approach after inspecting existing token sources; consolidate only where behavior remains correct or approved fixes are made. Do not equate hotsite `--ba-*` with fixed dashboard/account tokens.

**Prototype references:** `journeys/shared/` and representative inventoried journey screens.
**New migration / i18n keys / env vars / feature flags:** none anticipated; discovery identifies required translations in both locales.
**Files to create/modify:**
- `docs/` — design-system foundation and guideline documents, exact paths from Story 1.
- `journeys/shared/tokens.css` and `journeys/shared/customer-shell.css`.
- `apps/web/` — existing token or style sources identified by inventory, if corrections are needed.

**Acceptance criteria — product:**
- [ ] Designers and agents can select correct foundations for each interface context, including localized content and accessibility.
- [ ] Token mappings and documented exceptions explain how React and HTML stay aligned and where tenant customization applies.
**Acceptance criteria — technical:**
- Unit: named token or theme mapping checks if code is changed; validate representative branded and fixed-palette values.
- E2E: none unless story discovery identifies a changed user journey requiring it.
- [ ] Inspect representative desktop/mobile and branded variants; verify keyboard focus and contrast for affected states.
- [ ] Coverage ≥80% on changed code where applicable; `tsc --noEmit` and lint clean when code changes.

### Story 3 — Pilot component parity and catalog

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** Story 1 inventory and Story 2 foundations; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `journeys/README.md`.
**Dependencies:** TD78-S01, TD78-S02
**Pattern:** paired representations with shared semantic contract.

**Description:** Pilot a navigable catalog pairing actual React examples with shared prototype representations for a button, feedback message and dialog, including applicable SaaS/branded variants. Document intent, usage, states, mapping, accessibility, real code paths and intentionally simulated behavior. Correct verified implementation defects and missing HTML assets; do not substitute an inaccurate look-alike. Compare rendered desktop/mobile examples and evaluate maintainable visual/behavior verification and token sharing, documenting the chosen approach and limitations before broader rollout.

**Prototype references:** representative inventoried screens using button, feedback and dialog; `journeys/shared/feedback-pane.css`.
**New migration / i18n keys / env vars / feature flags:** none anticipated; discovery identifies required translations.
**Files to create/modify:**
- `apps/web/shared/components/ui/button.tsx`, `feedback-message.tsx`, `dialog.tsx` and their existing specs, if fixes are warranted.
- `journeys/shared/feedback-pane.css` and prototype shared assets established in discovery.
- `docs/` — component catalog and parity guidance, exact paths chosen in discovery.

**Acceptance criteria — product:**
- [ ] A reviewer can inspect both representations, their intended usage and documented behavioral limitations for the three pilot components.
- [ ] Verified discrepancies are fixed or explicitly resolved; new design decisions are reviewed rather than inferred from appearance.
**Acceptance criteria — technical:**
- Unit: component tests cover modified button, feedback and dialog behavior, including applicable keyboard and accessibility states.
- E2E: none unless a changed production journey requires it.
- [ ] Compare representative rendered variants at desktop/mobile; document comparison method, tolerances, remaining gaps and maintenance cost.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 4 — Complete component representations and catalog

**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** Story 1 inventory; Stories 2–3 foundations and pilot; `docs/ENGINEERING_RULES_FRONTEND.md`; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure.
**Dependencies:** TD78-S03
**Pattern:** reusable components with paired representation contracts.

**Description:** Extend the pilot to inventoried reusable controls across relevant contexts: inputs, selection controls, cards, badges, navigation primitives, pagination, pickers and other components actually used by journey prototypes. Implement shared HTML/CSS and necessary prototype interactions, map each to real React implementation and states, document usage and accessibility, and fix confirmed product defects or missing shared components. Preserve independently justified context-specific implementations. Split into additional ordered stories if the inventory makes one PR too large; no inventoried component may silently disappear from scope.

**Prototype references:** all inventoried journey prototype folders and `journeys/shared/`.
**New migration / i18n keys / env vars / feature flags:** discovery identifies required i18n keys in both locales; otherwise none.
**Files to create/modify:**
- `apps/web/shared/components/ui/` and existing branded component paths identified in inventory.
- `journeys/shared/` — shared component assets.
- `docs/` — component catalog and usage guidance.

**Acceptance criteria — product:**
- [ ] Each inventoried reusable component has a discoverable mapping, variants, usage guidance and accurate representation or an explicit tracked gap.
- [ ] Shipped UI defects found in scope are corrected; proposed or unbuilt components are labeled accordingly.
**Acceptance criteria — technical:**
- Unit: cover changed React controls and important states, keyboard interaction and accessibility; new components include their required specs.
- E2E: named affected journeys only where changed behavior cannot be adequately verified by component tests.
- [ ] Verify representative React/HTML visual parity and interaction differences in each context; record exceptions with rationale.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 5 — Patterns, shells and prototype composition

**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** Stories 1–4 catalog and guidelines; `journeys/README.md`; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/ENGINEERING_RULES_FRONTEND.md`.
**Dependencies:** TD78-S04
**Pattern:** composition of shared components into documented journey patterns.

**Description:** Establish shared prototype assets and catalog guidance for patterns actually used in Ikaro: list/filter/pagination, forms and action panes, feedback, empty/loading/error states, confirmation, shells and navigation, and relevant branded/customer flows. Map each to production composition and documented behavior. Avoid forcing incompatible contexts together; document necessary prototype-only interactions. Correct confirmed production inconsistencies and missing shared capabilities in scope, and make shared HTML assets practical to reuse without copy-pasting entire shells where feasible.

**Prototype references:** `journeys/shared/` and representative actor folders from the inventory.
**New migration / i18n keys / env vars / feature flags:** discovery identifies required translations; otherwise none.
**Files to create/modify:**
- `journeys/shared/` — shared CSS, HTML and any necessary prototype interaction assets.
- `apps/web/shared/components/ui/`, `apps/web/shells/` and inventoried feature paths where verified fixes are needed.
- `docs/` — pattern catalog and composition guidelines.
- `journeys/README.md` — canonical asset usage.

**Acceptance criteria — product:**
- [ ] A creator can assemble a representative dashboard and branded journey from documented patterns with correct states and responsive behavior.
- [ ] Pattern contracts explain when to use them, associated React and HTML pieces, and known behavioral differences.
**Acceptance criteria — technical:**
- Unit: cover changed production component behavior and any shared interaction logic, including keyboard and focus behavior.
- E2E: named representative journey if production behavior changes; otherwise none.
- [ ] Compare representative rendered patterns and shells on desktop and mobile in applicable contexts.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 6 — Align manager and staff journey prototypes

**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** Story 1 inventory; design-system catalog and patterns; `journeys/README.md`; `docs/ENGINEERING_RULES_FRONTEND.md`.
**Dependencies:** TD78-S05
**Pattern:** shared pattern composition and evidence-based reconciliation.

**Description:** Review and align every manager and staff prototype HTML file and associated indexes, notes and journey references against the inventoried design system. Distinguish planned flows from shipped screens; preserve business meaning, navigation and meaningful states. Correct verified production defects or missing reusable code, or create an explicit dependency if too large. Inventory and split into smaller stories before implementation if needed; do not simply sample the folders.

**Prototype references:** `journeys/manager/prototypes/`, `journeys/staff/prototypes/`.
**New migration / i18n keys / env vars / feature flags:** discovery identifies required translations; otherwise none.
**Files to create/modify:**
- `journeys/manager/prototypes/`, `journeys/staff/prototypes/` and associated journey indexes and notes.
- `apps/web/features/` and `apps/web/shells/` — exact affected implementation and specs determined during discovery.

**Acceptance criteria — product:**
- [ ] Every inventoried manager and staff prototype, including indexes and relevant states, is reconciled or has an explicit tracked gap and owner.
- [ ] Shipped and proposed behavior remain distinguishable; navigation and meaningful states remain reviewable.
**Acceptance criteria — technical:**
- Unit: named tests for any changed React behavior, including accessibility and localization where affected.
- E2E: named affected production journeys when behavior changes; otherwise none.
- [ ] Render representative screens and states at desktop/mobile; check links and inventory completeness.
- [ ] Coverage ≥80% on changed code where applicable; `tsc --noEmit` and lint clean when code changes.

### Story 7 — Align customer and guest journey prototypes

**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** Story 1 inventory; design-system catalog and patterns; `journeys/README.md`; `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` relevant sections; `docs/ENGINEERING_RULES_FRONTEND.md`.
**Dependencies:** TD78-S05
**Pattern:** shared pattern composition with explicit fixed and branded contexts.

**Description:** Review and align every customer and guest prototype HTML file, index and associated journey note with the correct fixed-account or tenant-branded representation. Preserve planned journeys, meaningful states, branding, responsive behavior and business intent. Fix verified production defects or create an explicit dependency for a separately scoped fix. Split the actor groups into smaller ordered stories if needed after inventory.

**Prototype references:** `journeys/customer/prototypes/`, `journeys/guest/prototypes/`.
**New migration / i18n keys / env vars / feature flags:** discovery identifies required translations; otherwise none.
**Files to create/modify:**
- `journeys/customer/prototypes/`, `journeys/guest/prototypes/` and related journey indexes and notes.
- `apps/web/features/`, `apps/web/shells/` — exact affected paths determined during discovery.

**Acceptance criteria — product:**
- [ ] Every inventoried customer and guest prototype, index and relevant state is reconciled or has an explicit tracked gap and owner.
- [ ] Fixed account styling and tenant-branded flows use the correct boundaries, including proposed screens.
**Acceptance criteria — technical:**
- Unit: named tests for affected React behavior, theme boundaries and accessibility.
- E2E: named affected production journeys when behavior changes; otherwise none.
- [ ] Render representative fixed and branded screens at desktop/mobile and check navigation and inventory coverage.
- [ ] Coverage ≥80% on changed code where applicable; `tsc --noEmit` and lint clean when code changes.

### Story 8 — Align platform journey prototypes

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** Story 1 inventory; design-system catalog and patterns; `journeys/README.md`; `docs/ENGINEERING_RULES_FRONTEND.md`.
**Dependencies:** TD78-S05
**Pattern:** shared pattern composition and evidence-based reconciliation.

**Description:** Review and align every platform prototype HTML file and associated indexes and notes with the actual platform shell, components and approved patterns. Preserve platform-specific navigation and roles, proposed versus shipped status and meaningful states. Correct verified product defects or explicitly track separately scoped dependencies.

**Prototype references:** `journeys/platform/prototypes/`.
**New migration / i18n keys / env vars / feature flags:** discovery identifies required translations; otherwise none.
**Files to create/modify:**
- `journeys/platform/prototypes/` and related journey indexes and notes.
- `apps/web/features/` and `apps/web/shells/` — exact affected paths determined during discovery.

**Acceptance criteria — product:**
- [ ] Every inventoried platform prototype, index and relevant state is reconciled or has an explicit tracked gap and owner.
- [ ] Platform navigation and its distinct role context remain accurate.
**Acceptance criteria — technical:**
- Unit: named tests for any changed React behavior and role-specific presentation.
- E2E: named affected production journey when behavior changes; otherwise none.
- [ ] Render representative platform states at desktop/mobile and validate links and inventory coverage.
- [ ] Coverage ≥80% on changed code where applicable; `tsc --noEmit` and lint clean when code changes.

### Story 9 — Skills, change ownership and parity verification

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `.agents/skills/prototype/SKILL.md`; `.agents/skills/create-discovery/SKILL.md`; `journeys/README.md`; Story 3 pilot and Story 5 pattern contract.
**Dependencies:** TD78-S05
**Pattern:** shared contract with change-triggered verification.

**Description:** Update relevant skill and documentation entry points so discovery, prototype and implementation work find the catalog, use the correct context and mapped components, describe proposed gaps, and distinguish prototype simulation from production behavior. Define who updates paired representations when React or HTML changes. Adopt appropriate repeatable visual and behavioral comparisons based on the pilot; reuse existing checks first and add automation only where it provides reliable value. Future discovery prototypes may use the system, but do not retrofit existing `docs/discovery/**` files. Preserve journey audit and permission gates.

**Prototype references:** representative `journeys/**/prototypes/` and `journeys/shared/`; existing discovery prototypes are out of scope.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `.agents/skills/prototype/SKILL.md` and `.agents/skills/create-discovery/SKILL.md` — verify canonical backing files and symlinks before editing.
- `journeys/README.md` and design-system docs from prior stories.
- Existing test/check paths selected during discovery; CI configuration only if justified and explicitly approved.

**Acceptance criteria — product:**
- [ ] An agent can create a discovery or journey prototype using documented HTML representations and flag a missing component without inventing a false equivalent.
- [ ] Maintainers can determine the owner, required updates, checks and resolution path for a design-system change.
**Acceptance criteria — technical:**
- Unit: named tests for any new check or parity tool, including a deliberately mismatched example and a matching example.
- E2E: none unless required to validate an adopted browser-based comparison.
- [ ] Exercise the workflow on representative dashboard and branded components; document what the checks cannot prove.
- [ ] Coverage ≥80% on changed code where applicable; `tsc --noEmit` and lint clean when code changes.

### Story 10 — Full reconciliation and handoff

**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** Story 1 inventory and all TD78 catalog, rollout and verification outputs; `journeys/README.md`; `docs/DEFINITION_OF_DONE.md`.
**Dependencies:** TD78-S06, TD78-S07, TD78-S08, TD78-S09
**Pattern:** inventory reconciliation and evidence-based acceptance.

**Description:** Reconcile the complete inventory against the actual rollout and current repository, including files added or moved while stories were in progress. Verify each prototype, shared representation, catalog entry and associated story or journey reference is accounted for; resolve real in-scope gaps and stale references. Review representative cross-context, desktop/mobile, accessible and interactive flows and record evidence and limitations. A genuine unresolved defect cannot be declared complete merely because it is logged; either fix it or agree a separately scoped dependency and retain this story as blocked until the user accepts the disposition.

**Prototype references:** all `journeys/**/prototypes/` and `journeys/shared/`.
**New migration / i18n keys / env vars / feature flags:** none anticipated.
**Files to create/modify:**
- `docs/` — design-system inventory, catalog and final reconciliation.
- `journeys/README.md`, affected `journeys/` prototype notes, indexes and shared assets.
- `apps/web/` — exact verified fixes identified by reconciliation.

**Acceptance criteria — product:**
- [ ] Complete journey prototype inventory is reconciled, with no silently omitted folders, screens, indexes, states or actor contexts.
- [ ] Catalog, shared HTML representations and React implementation accurately communicate the agreed design, known simulation limits, ownership and maintenance process.
- [ ] Existing discovery prototypes have not been retrofitted as part of this TD.
**Acceptance criteria — technical:**
- Unit: named regression tests for any production code corrected in reconciliation.
- E2E: named affected production journeys if behavior changes; otherwise none.
- [ ] Run the adopted parity checks and document representative visual, accessibility, interaction and mobile verification with limitations.
- [ ] Check links, mappings and inventory against current files; run the applicable documentation audit.
- [ ] Coverage ≥80% on changed code where applicable; `tsc --noEmit` and lint clean when code changes.
