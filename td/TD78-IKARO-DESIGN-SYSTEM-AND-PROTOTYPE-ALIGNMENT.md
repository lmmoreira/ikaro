# TD78 — Ikaro Design System and Prototyping Workflow

## Status
- **Type**: Technical Debt / Design System, Prototyping Workflow and UX Consistency
- **Priority**: High (prototype and UI drift affects discovery, implementation and review on every frontend story)
- **Context**: apps/web, journeys, new `design-system/` and `prototypes/` roots, `packages/architecture-check`, agent skills
- **Created**: 2026-12-18
- **Restructured**: 2026-12-22 (replaces the first 10-story draft; same problem, new approach and 20 smaller stories)
- **Discovered**: User-reported drift between prototypes and the built UI; review of the journeys workflow.
- **Decision status**: Ready for story discovery in the dependency order below; each story still begins with `/story-discovery`. Story 19 is cut into per-journey stories from Story 1's output before it is discovered.
- **Related**: `journeys/README.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, § The `--ba-*` exception, § Reuse the repo's UI primitives; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md`; `.claude/commands/prototype.md`; `.agents/skills/prototype/SKILL.md`; `.agents/skills/create-discovery/SKILL.md`.

## Problem

The built UI and the prototypes are two hand-maintained representations of the same product, and they drift. Measured on 2026-12-22 (a snapshot, not a count of unique screens):

- `journeys/**/prototypes/` holds **592 HTML files, 9.7 MB**: manager 171, customer 138, guest 116, staff 108, platform 59 (the earlier 597 figure counted a different snapshot). They contain **12,818 inline `style=` attributes**, **501 files with their own `<style>` block** and **117 distinct hex colours** (`#dc2626` alone appears 1,151 times). The design tokens in `apps/web/app/globals.css` are barely consumed, so a token change leaves every prototype behind.
- Shells are copy-pasted into each file (`staff/prototypes/agenda/00-agenda.html` is 40 KB by itself). The shared CSS is a hand-written mirror: `journeys/shared/tokens.css` (574 lines, hex copies of the hotsite defaults plus classes), `customer-shell.css` (278 lines) and `feedback-pane.css`, which says openly that it only imitates the real components. Part 4 of `journeys/README.md` is largely a log of CSS gotchas (`.topbar-avatar` hidden on desktop, `.topbar-brand`, `.week-nav`) that exist because that CSS is not built as components.
- Three token vocabularies coexist without a written map: `--ba-*` (tenant hotsite), `--ik-*` (customer account prototypes) and the semantic tokens of `globals.css` (dashboard and account code).
- A prototype's status lives in HTML comments and tags (about 595 `EXISTS`/`GAP` markers). No file maps a journey to its screens, components and stories, so nothing can check it. There is no lifecycle: a prototype is a handoff spec, but once the feature ships it stays as if it were live, while `docs/ENGINEERING_RULES_FRONTEND.md` already says the code wins. `docs/ANTI_PATTERNS.md` records a list-screen discrepancy (filter placement) that shipped because a stale prototype was copied.
- Prototype paths and file names are Portuguese (`minha-conta`, `reservar-aula`, `configuracoes`, `equipe`, `02-criar-recurso.html`), against the English-names rule; the `english-names` detector covers `apps/` and `packages/` only.
- `journeys/README.md` is 56 KB and mixes the spec, the process and a lessons log.

What already works and is kept: the journey `.md` (mermaid flow, pages table, gaps), the clickable unhappy-path variants, `dev-notes.md` as the implementation handoff, and the `index.html` validation checklist.

## Chosen approach

Decided with the user (2026-12-22):

1. **Single source of truth.** `apps/web/app/globals.css` stays the token source and `apps/web/shared/components/ui/` the component source. Prototype CSS, tokens and shells are **generated from them**, never copied by hand. Hotsite `--ba-*` defaults are generated from `apps/web/features/platform/hotsite/default-branding.ts`.
2. **Three homes by what a thing is.**
   - `journeys/` keeps the *what and why*: journey `.md`, `use-cases.md` and the new journey manifest. Existing prototypes stay in place (links and story citations keep working).
   - `design-system/` (new, target path confirmed in Story 2/3) holds generated tokens, compiled component CSS, generated shell partials and the component/pattern catalog.
   - `prototypes/` (new, target path confirmed in Story 2/3) holds **new** prototypes, built from the design system.
   - `DESIGN_SYSTEM.md` (new, in the repo's docs folder) is the entry point agents load. It is cited by file name until Story 3 creates it, because the `doc-link-integrity` check rejects a path that does not exist yet; Story 3 then rewrites these citations to the full path.
3. **Freeze, do not hand-align, shipped prototypes.** For a shipped screen the built code is the reference (the repo's own code-wins rule). Shipped prototypes are marked **Built, frozen** mechanically, kept as history, excluded from default agent context and never copied from. Planned and draft journeys are aligned or regenerated from the inventory. A shipped journey that is about to be extended gets a *new* prototype in `prototypes/`, which supersedes the old one.
4. **Lifecycle.** Every journey is `Exploration` → `Approved` → `Built (frozen)` → `Retired`, recorded in its manifest.
5. **Two prototype tiers, decided by a spike.** (a) low-fidelity HTML explorations, disposable, written against the generated CSS and shell partials; (b) spec screens composed from the real React components with fixtures. If the spike (Story 2) shows rendering real screens is too costly, tier (b) is dropped and tier (a) is the only path; the TD then still removes hex, inline-style and shell copy-paste drift, but its prototypes are not literally built from components. The decision record states which.
6. **Parity is enforced mechanically, not by prose.** A journey manifest plus a `journey-integrity` check in `packages/architecture-check` with a ratchet baseline (the count of today's violations may fall, never grow; new or changed prototypes must be clean). No claim that skill text alone prevents drift.
7. **Existing infrastructure first.** Reuse Vitest + jsdom + RTL, jest-axe, Playwright + `@axe-core/playwright`, `globals-css-tokens.spec.ts`, `hotsite-token-isolation.spec.ts` and the `architecture-check` detectors. A catalog tool (Storybook, Ladle, Histoire or an in-app route) and a visual-comparison tool are chosen in Story 2 from a working pilot; none is assumed.

**Out of scope:** `docs/discovery/**` prototypes are not retrofitted (future discovery work may use the design system). Dark mode is out of scope (the app is light-only today); the foundations doc states so explicitly. No change to production visuals except a defect the catalog proves, fixed in the same story.

## Hard constraints (apply to every story)

- **The tenant hotsite must not change by a pixel.** Any token or primitive change proves it with threshold-0 screenshots and `hotsite-token-isolation.spec.ts`. Dashboard/account never read `--ba-*` and hotsite never reads dashboard tokens (`docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception).
- **Everything in code is English**, including new folder, file, class and test-id names in `design-system/` and `prototypes/`. Visible copy lives in locale values (`pt-BR` and `en` together).
- **A defect the catalog or a prototype review proves in production UI is fixed in the same story**, not parked as a follow-up TD.
- **Accessibility target: WCAG 2.2 AA** for catalog entries (axe plus keyboard/focus checks; contrast validated for every token pair actually used).
- **Permission gates stay.** The journeys hard stop (`/docs-audit` baseline, journey `.md` before any prototype) now covers `prototypes/` too. `/story-discovery` runs before every story below.

## Deferred decisions and what settles each

| Decision | Settled by |
|---|---|
| Catalog tool (Storybook / Ladle / Histoire / in-app route) and where its code lives (workspace vs `apps/web`) | Story 2 pilot and decision record |
| Whether tier (b) TSX spec screens ship | Story 2 render-from-real-components spike |
| Visual-comparison tool, tolerance and CI cost | Story 6 pilot |
| Exact root names `design-system/` and `prototypes/` | Story 3 (must not collide with `.gitignore`, workspaces or lint globs) |
| Cut of Story 19 into per-journey stories | Story 1 inventory output |

## Dependencies

```mermaid
graph TD
  S01[01 Inventory] --> S02[02 Spike and decision record]
  S01 --> S03[03 Entry doc, contexts, lifecycle]
  S02 --> S03
  S03 --> S04[04 Token pipeline]
  S04 --> S05[05 Compiled CSS and shell partials]
  S05 --> S06[06 Catalog harness and pilot]
  S06 --> S07[07 Form controls]
  S06 --> S08[08 Display primitives]
  S06 --> S09[09 Navigation, overlays, pickers]
  S06 --> S10[10 Branded hotsite set]
  S07 --> S11[11 Patterns]
  S08 --> S11
  S09 --> S11
  S11 --> S12[12 Shells]
  S04 --> S13[13 Journey manifest]
  S13 --> S14[14 journey-integrity check]
  S02 --> S15[15 Spec-screen authoring path]
  S12 --> S15
  S14 --> S16[16 Skills, README split, context.md]
  S15 --> S16
  S14 --> S17[17 Freeze shipped prototypes]
  S14 --> S18[18 English paths in journeys]
  S16 --> S19[19 Planned and draft journeys]
  S17 --> S19
  S18 --> S19
  S10 --> S19
  S19 --> S20[20 Reconciliation]
  S12 --> S20
```

Stories 7–10 may run in parallel once Story 6 lands, provided `/run-batch` confirms their file lists do not overlap. Story 19 is cut into per-journey stories (about 25 files each at most) before discovery; every non-frozen prototype stays in scope.

---

## Phase 0 — Measure and decide

### Story 1 — Generated inventory and classification
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `journeys/README.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model; `docs/STORY_SCHEMA.md`.
**Dependencies:** none
**Pattern:** plain composition — a read-only script emitting a reproducible report.

**Description:** Add a read-only script that walks `journeys/**` and emits a machine-readable inventory (JSON) plus a short generated summary doc: every prototype folder and HTML file (indexes included) with actor, journey, design context (dashboard, customer account, tenant-branded, platform, prototype-only), shipped / planned / unknown status (derived from the journey `Status`, `EXISTS`/`GAP` markers, the pages table and story links, with an explicit `unknown` rather than a guess), size, inline-style and hex counts, local `<style>`/CSS/JS use, linked shared assets and named React components. It also reports Portuguese path segments, broken relative links and overlap with existing TDs and `docs/ANTI_PATTERNS.md` entries. The output is the input of Stories 17–19 and 20; it must be re-runnable so Story 20 can diff it against the repository at the end. Do not hand-classify 592 files.

**Prototype references:** `journeys/{manager,staff,customer,guest,platform}/prototypes/`, `journeys/shared/`.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `scripts/` — the inventory script (exact name in discovery; check existing `scripts/lib/`).
- `docs/` — generated inventory summary (path agreed in Story 3; until then a path named in discovery).

**Acceptance criteria — product:**
- [ ] Every journey prototype file is accounted for with actor, journey, context and status or `unknown`; counts match `find journeys -path '*prototypes*' -name '*.html'`.
- [ ] A reader can list the planned/draft journeys that Story 19 must cover and the shipped ones that Story 17 freezes.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Script spec over a small fixture tree: classifies a shipped, a planned and an unknown journey; counts inline styles and hex; reports a Portuguese path and a broken link.
- E2E: none — no behaviour change.
- [ ] Re-running produces byte-identical output on an unchanged tree.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 2 — Spike and decision record: render from real components, token pipeline, catalog tool
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; Story 1 inventory.
**Dependencies:** TD78-S01
**Pattern:** timeboxed spike ending in a decision record; the spike code is throwaway unless the record adopts it.

**Description:** Answer three questions with working evidence, not opinion, and write one decision record: (1) **Render from real components** — can one list screen (e.g. `ResourceListPage`), one dialog and one tenant-branded hotsite step render outside the app from the real components with fixtures, and what do providers, `next-intl`, React Query, the router and server components cost (existing `apps/web/__mocks__/next-*` and Playwright `page.route` mocking are the starting point)? Is a screen's data-fetching container separable from its view, or would that need production refactors? (2) **Token and CSS pipeline** — can the real Tailwind v4 output and `globals.css` tokens be compiled to a stylesheet that static HTML links, with the hotsite untouched? (3) **Catalog and visual-comparison tool** — pilot at least Storybook-class and lighter options (Ladle/Histoire/in-app route) against build time, CI cost, axe and snapshot support, and where its code can live under the workspace layout. The record states the chosen approach, the rejected ones with reasons, the cost per screen, whether tier (b) TSX spec screens ship, and the fallback if not. Apply the repo rule on mounting complexity: generate more than one candidate before refining one.

**Prototype references:** `journeys/manager/prototypes/resources/`, `journeys/shared/dashboard-shell.html`, `journeys/shared/hotsite.html`.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `docs/` — decision record (path in Story 3).
- Spike code on a throwaway branch or an explicitly named spike folder; adopted code is re-landed by the story that owns it.

**Acceptance criteria — product:**
- [ ] The decision record answers the three questions with evidence (timings, bundle/CI cost, what broke) and states the chosen approach and the fallback.
- [ ] It states whether `design-system/` and `prototypes/` hold TSX, HTML or both, and where catalog code lives.
**Acceptance criteria — technical:**
- Unit: none — spike; any adopted code lands with specs in its owning story.
- E2E: none.
- [ ] The three pilots run in CI-equivalent conditions locally; results are reproducible from commands in the record.
- [ ] No production file changes in this story.

### Story 3 — Design-system entry doc: contexts, lifecycle, ownership, target layout
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** Story 1 inventory and Story 2 decision record; `journeys/README.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` (the branding sections).
**Dependencies:** TD78-S01, TD78-S02
**Pattern:** single canonical entry point with pointers, not restated rules.

**Description:** Create `DESIGN_SYSTEM.md`, the one place an agent or designer starts. It states: the three design contexts and their boundaries (dashboard/staff, customer account, tenant-branded hotsite and its `--ba-*` exception; platform as a dashboard variant) and the token vocabulary map (`--ba-*`, `--ik-*`, semantic tokens) with what is being retired; the layer model (pointing at `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, not copied); the journey lifecycle (`Exploration`, `Approved`, `Built (frozen)`, `Retired`) and what each allows; the final root names and layout of `design-system/` and `prototypes/` as decided in Story 2; ownership and the update rule (who changes React, generated CSS, catalog and manifest when a component changes); the discrepancy-resolution policy (code wins for shipped UI; a mismatch is evidence, not proof of a defect; a new design decision is reviewed, never inferred from appearance); the WCAG 2.2 AA target; the explicit dark-mode out-of-scope statement; and the prototype i18n rule (HTML prototypes carry locale values, never new key names; English identifiers). Register the doc in the `architecture-check` doc-tag/orientation mechanism so `docs-for` surfaces it.

**Prototype references:** none.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `DESIGN_SYSTEM.md` — new.
- `docs/` doc-tag registration per the existing mechanism (`packages/architecture-check/src/doc-tags.ts` and its spec, only if the mechanism requires a registry edit — verify in discovery).

**Acceptance criteria — product:**
- [ ] A reader finds, from one doc, which context applies to a screen, which token vocabulary it uses, the lifecycle state allowed for a prototype, and who owns an update.
- [ ] The doc links the Story 1 inventory and the Story 2 decision record and contains no rule it merely copies from another doc.
- [ ] Every citation of this doc in TD78 is rewritten to its full path in the same change.
**Acceptance criteria — technical:**
- Unit: none — documentation; existing `doc-link-integrity` and `doc-tags` specs pass with the new doc.
- E2E: none.
- [ ] `pnpm architecture-check` clean (doc orientation, link integrity).

---

## Phase 1 — One source of truth

### Story 4 — Token pipeline: generated prototype tokens and hotsite-isolation proof
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `DESIGN_SYSTEM.md`; Story 2 decision record; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` § tokens; `docs/ENGINEERING_RULES_FRONTEND.md` § Hotsite full-page components.
**Dependencies:** TD78-S03
**Pattern:** build-time generation from a single source.

**Description:** Generate, from `apps/web/app/globals.css` and `apps/web/features/platform/hotsite/default-branding.ts` (with `apply-branding` mappings), the stylesheets prototypes link: SaaS semantic tokens (dashboard and account) and `--ba-*` defaults, with each token's origin recorded. Map `--ik-*` to the semantic tokens and retire it once Story 19 migrates its last consumer (frozen files keep working because the old files stay until Story 20). `journeys/shared/tokens.css` stops being a hand-maintained source: its `--ba-*` block is replaced by the generated one, its reusable classes move to Story 5's compiled CSS. Contrast of every token pair actually used is validated by a test. Prove the hotsite is unchanged: threshold-0 screenshots of representative hotsite pages before and after, plus the existing `hotsite-token-isolation.spec.ts` and `globals-css-tokens.spec.ts`.

**Prototype references:** `journeys/shared/tokens.css`, `journeys/shared/customer-shell.css`.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `design-system/` generated token output and its generator script (names per Story 3).
- `journeys/shared/tokens.css`, `journeys/shared/customer-shell.css` — consume the generated tokens.
- `apps/web/shared/lib/design-tokens/` — a spec that the generated file matches the sources.

**Acceptance criteria — product:**
- [ ] Changing a token in `globals.css` or the hotsite defaults and re-running the generator changes the prototype stylesheet; no token value is copied by hand.
- [ ] The tenant hotsite renders identically before and after.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Generator spec: output contains every semantic token and every `--ba-*` default; a changed source value changes the output.
  - [ ] Contrast spec for the used token pairs.
- E2E: a Playwright screenshot spec at threshold 0 for the hotsite pages named in discovery.
- [ ] `hotsite-token-isolation.spec.ts` and `globals-css-tokens.spec.ts` green and unchanged.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 5 — Compiled component CSS and generated shell partials
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `DESIGN_SYSTEM.md`; Story 2 decision record; Story 4 output; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (shell sections).
**Dependencies:** TD78-S04
**Pattern:** generated artefacts consumed by static HTML.

**Description:** Produce the compiled Tailwind v4 stylesheet static prototypes link, so a prototype using `bg-primary`, `rounded-lg` or a component class gets exactly the CSS the app ships. Replace copy-pasted shells with generated partials (dashboard sidebar, topbar, bottom nav and bottom sheet, customer topbar and bottom nav, hotsite brand/auth bar) emitted from the real shell components' markup (or the approach Story 2 chose), with a documented include mechanism for static HTML (build-time include or a tiny script; decided in the story from Story 2). The partials replace `journeys/shared/dashboard-shell.html`, `customer-dashboard.html` shell chrome and the brand/auth-bar HTML pasted by README Part 2. Existing frozen prototypes keep their current files; nothing in `journeys/**/prototypes/` is rewritten here.

**Prototype references:** `journeys/shared/dashboard-shell.html`, `journeys/shared/customer-dashboard.html`, `journeys/shared/hotsite.html`.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `design-system/` — compiled CSS, partials, build script.
- `apps/web/shells/` — only if a shell's markup needs a testable seam; verified in discovery.

**Acceptance criteria — product:**
- [ ] A new static prototype page links one stylesheet and includes shell partials, with no pasted shell markup and no hand-written colour.
- [ ] Rendered desktop and mobile shells match the app's shells in the same data state.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Build spec: partials contain the real shell's landmarks and nav items; compiled CSS contains the utility classes the partials use.
- E2E: none unless a production shell file changes.
- [ ] Desktop/mobile screenshot comparison of a generated shell against the app's shell, tolerance and method recorded.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

---

## Phase 2 — Component and pattern catalog

### Story 6 — Catalog harness and pilot: button, feedback-message, dialog
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `DESIGN_SYSTEM.md`; Story 2 decision record; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives.
**Dependencies:** TD78-S05
**Pattern:** state-matrix catalog entry (one entry per component: intent, usage, variants, states, a11y, code path, HTML equivalent).

**Description:** Stand up the catalog tool chosen in Story 2 and its entry format, then pilot it on `ui/button`, `ui/feedback-message` (and `ui/action-pane`) and `ui/dialog`/`ui/alert-dialog`: every variant and state rendered from the real component, axe checks, keyboard checks, and a visual snapshot with a documented tolerance. Each entry links the real file and, where static HTML needs one, the generated class contract (replacing the hand-copied `journeys/shared/feedback-pane.css`). Fix verified implementation defects found (in the same story). Record the comparison method, tolerance, remaining gaps and maintenance cost; this entry format is the template Stories 7–12 follow.

**Prototype references:** `journeys/shared/feedback-pane.css` and representative screens using the three components.
**New migration / i18n keys / env vars / feature flags:** none anticipated; discovery lists any in both locales.
**Files to create/modify:**
- `design-system/catalog/` (or the location Story 2 decides) — harness config and the three entries.
- `apps/web/shared/components/ui/button.tsx`, `feedback-message.tsx`, `action-pane.tsx`, `dialog.tsx`, `alert-dialog.tsx` and their specs — only if a defect is proven.
- `journeys/shared/feedback-pane.css` — replaced by generated classes.

**Acceptance criteria — product:**
- [ ] A reviewer opens the catalog and sees each variant and state of the three components with usage guidance and links to the real code.
- [ ] A proven discrepancy is fixed or recorded as a reviewed design decision.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Component specs cover any modified behaviour including keyboard and focus.
  - [ ] Catalog smoke test: every entry renders and passes axe.
- E2E: none unless a production journey changes.
- [ ] Snapshot comparison runs locally and in CI at the recorded tolerance.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 7 — Catalog: form controls
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `DESIGN_SYSTEM.md`; Story 6 entry format; `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives (form-field conventions).
**Dependencies:** TD78-S06
**Pattern:** state-matrix catalog entry.

**Description:** Catalog `ui/input`, `textarea`, `native-select`, `select`, `checkbox`, `radio`, `switch-field`, `number-input`, `label`, `field-feedback`, `file-input`, `file-dropzone`: default, hover, focus, filled, invalid, disabled, with unit and prefix variants where they exist. Fix proven defects in the same story.

**Prototype references:** form screens in `journeys/manager/prototypes/configuracoes/`, `equipe/`, `resources/`.
**New migration / i18n keys / env vars / feature flags:** none anticipated.
**Files to create/modify:**
- `design-system/catalog/` entries; `apps/web/shared/components/ui/` files and specs only where a defect is proven.

**Acceptance criteria — product:**
- [ ] Every listed control has an entry with all its states, usage guidance and the matching generated HTML classes.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Entry smoke + axe for each control; specs for any modified control.
- E2E: none.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 8 — Catalog: display primitives
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `DESIGN_SYSTEM.md`; Story 6 entry format; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model.
**Dependencies:** TD78-S06
**Pattern:** state-matrix catalog entry.

**Description:** Catalog `ui/badge` (tones, sizes), `card`, `section-card`, `notice`, `empty-state`, `avatar`, `initials-avatar`, `list-card` (header slot, rows, message), `labeled-section`, `section-label`, `page-header`, `filter-chip`, `choice-card`, `drag-handle`, `floating-create-button`. Fix proven defects in the same story.

**Prototype references:** list and detail screens across `journeys/manager/prototypes/` and `journeys/staff/prototypes/`.
**New migration / i18n keys / env vars / feature flags:** none anticipated.
**Files to create/modify:**
- `design-system/catalog/` entries; `apps/web/shared/components/ui/` files and specs only where a defect is proven.

**Acceptance criteria — product:**
- [ ] Every listed primitive has an entry with variants, states, usage guidance and generated HTML classes.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Entry smoke + axe for each primitive; specs for any modified primitive.
- E2E: none.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 9 — Catalog: navigation, overlays and pickers
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `DESIGN_SYSTEM.md`; Story 6 entry format; `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives.
**Dependencies:** TD78-S06
**Pattern:** state-matrix catalog entry.

**Description:** Catalog `ui/tabs` (underline, segmented), `pagination`, `popover`, `command`, `calendar`, `time-picker`, `pill-select`, `pill-multi-select`, `color-picker`, `font-picker`, `form-action-pane`, plus the booking `AvailabilityCarousel` + `SlotPicker` (`variant="dashboard"`), replacing `journeys/shared/reschedule-picker.css`. Interactive behaviour (open, keyboard, focus return) is exercised, not only the closed state. Fix proven defects in the same story.

**Prototype references:** `journeys/shared/reschedule-picker.css`, scheduling and picker screens under `journeys/staff/prototypes/agenda/`, `horarios/`.
**New migration / i18n keys / env vars / feature flags:** none anticipated.
**Files to create/modify:**
- `design-system/catalog/` entries; `apps/web/shared/components/ui/` and `apps/web/features/booking/components/public/` files and specs only where a defect is proven; `journeys/shared/reschedule-picker.css` replaced.

**Acceptance criteria — product:**
- [ ] Every listed component has an entry with open/closed and keyboard states and its generated HTML classes where static HTML needs them.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Entry smoke + axe; keyboard and focus-return specs for each overlay; specs for any modified component.
- E2E: none.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 10 — Catalog: tenant-branded hotsite component set
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `DESIGN_SYSTEM.md`; `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` (branding and module sections); `docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception, § Hotsite full-page components.
**Dependencies:** TD78-S06
**Pattern:** separate implementations for separate branding systems (never one component reading both).

**Description:** Catalog `BrandedInput`, `BrandedTextarea`, `BrandedSelect`, the branded feedback counterpart and the hotsite modules prototypes actually draw (hero, service list, booking CTA, brand/auth bar), each rendered under several `applyBranding()` configurations (default, custom colours, rounded vs square, button styles) so tenant customisation is visible. The branded catalog never uses dashboard tokens. Fix proven defects in the same story, with the hotsite-pixels-unchanged proof for anything touched.

**Prototype references:** `journeys/shared/hotsite.html`, `hotsite-logged-in.html`, `journeys/guest/prototypes/`, `journeys/customer/prototypes/book-a-service/`.
**New migration / i18n keys / env vars / feature flags:** none anticipated.
**Files to create/modify:**
- `design-system/catalog/` branded entries; `apps/web/shared/components/hotsite/` and related files only where a defect is proven.

**Acceptance criteria — product:**
- [ ] Each branded component shows default and at least two tenant-customised brandings and states the permitted customisation.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Entry smoke + axe under each branding; a spec that a branded entry never resolves a dashboard-only token.
- E2E: hotsite screenshot spec at threshold 0 for any touched component.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 11 — Catalog: patterns
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `DESIGN_SYSTEM.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives, § A form's error or success message lives in the action pane, § Form actions and unsaved changes; `journeys/README.md` (state checklist).
**Dependencies:** TD78-S07, TD78-S08, TD78-S09
**Pattern:** documented composition of catalogued components, with a built sibling per pattern.

**Description:** Document and render the patterns Ikaro actually uses, each tied to its built sibling and the primitives it composes: list screen with filters inside the card and pagination, form with action pane and the three form-action labels, detail screen with `returnTo` back arrow and topbar status badge, confirmation (dialog and page), and the state set every screen must cover (loading, empty, fetch error, validation error, submitting, success, partial failure). This replaces the prose checklist in `journeys/README.md` ("State checklist", "Unhappy path variant screens") with catalog entries and fixtures the manifest (Story 13) can reference by name. Reconcile the list-screen discrepancy recorded in `docs/ANTI_PATTERNS.md`.

**Prototype references:** `journeys/manager/prototypes/resources/`, `journeys/manager/prototypes/form-actions/`, `journeys/customer/prototypes/form-actions/`, `journeys/staff/prototypes/agenda/`.
**New migration / i18n keys / env vars / feature flags:** none anticipated.
**Files to create/modify:**
- `design-system/catalog/` pattern entries and fixtures; `DESIGN_SYSTEM.md` pattern index; `apps/web/` files only where an inconsistency is proven.

**Acceptance criteria — product:**
- [ ] Each pattern states when to use it, its built sibling, its components, its required states and its known prototype-only simulation.
- [ ] A creator can assemble a list and a form screen from the patterns without opening raw HTML.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Pattern smoke + axe; keyboard path for the form/action-pane pattern; specs for any modified production component.
- E2E: named journey only if production behaviour changes.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 12 — Catalog: shells
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `DESIGN_SYSTEM.md`; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model.
**Dependencies:** TD78-S11
**Pattern:** composition of shells from catalogued patterns; documented context boundaries.

**Description:** Catalog the three shells (dashboard with sidebar, topbar, bottom nav and sheet; customer account; hotsite) at desktop and mobile, including the platform "Somente Ikaro" section, with the chrome states prototypes need (active item, topbar status badge, drill-down page without bottom nav, floating create button). This is where the README Part 4 CSS gotchas (`.topbar-avatar`, `.topbar-brand`, `.week-nav`, bottom nav on drill-down pages) become shell behaviour documented once and generated, not rediscovered per prototype.

**Prototype references:** `journeys/shared/dashboard-shell.html`, `customer-dashboard.html`, `hotsite.html`, `journeys/platform/prototypes/`.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `design-system/catalog/` shell entries; `apps/web/shells/` files only where a defect is proven.

**Acceptance criteria — product:**
- [ ] Each shell has desktop and mobile entries with its states and the context it belongs to.
- [ ] Each README Part 4 CSS gotcha is either absorbed into a generated shell behaviour or explicitly marked obsolete.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Shell smoke + axe (landmarks, skip link, focus order) at both breakpoints; specs for any modified shell.
- E2E: none unless production behaviour changes.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

---

## Phase 3 — Workflow and enforcement

### Story 13 — Journey manifest schema and generator
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `DESIGN_SYSTEM.md`; `journeys/README.md`; `docs/STORY_SCHEMA.md`; Story 1 inventory format.
**Dependencies:** TD78-S04
**Pattern:** single machine-readable source generating human views.

**Description:** Define a small manifest per journey (location decided in Story 3: next to the journey `.md` in `journeys/<actor>/`) recording: journey id, actor, design context, lifecycle state, UCs, story ids, prototype location (legacy `journeys/` path or `prototypes/` path), and per screen: file, state name (catalog pattern state), component and path, EXISTS/GAP, notes. A generator builds the prototype `index.html` hub, the README index table and the journey's pages table from it, so status is written once. Pilot on two journeys (one shipped, one planned, chosen from Story 1) without editing their screen HTML.

**Prototype references:** the two pilot journeys named in discovery.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `design-system/` or `scripts/` generator and the manifest schema (JSON Schema or Zod; reuse what the repo already uses); two pilot manifests under `journeys/`.
- `journeys/README.md` — index table generated section (full README split in Story 16).

**Acceptance criteria — product:**
- [ ] The two pilot journeys' index hub and README row are generated from their manifests and match the previous content in substance.
- [ ] A reviewer can see lifecycle state, stories and per-screen component mapping from the manifest alone.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Schema spec: valid and invalid manifests; generator spec: stable output, missing screen file is an error.
- E2E: none.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 14 — `journey-integrity` check with ratchet baseline
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors; `packages/architecture-check` detector conventions (`doc-link-integrity` as the nearest precedent); Story 13 schema; `docs/CI_TRAPS.md` (architecture-check entries).
**Dependencies:** TD78-S13
**Pattern:** detector with a baseline ratchet.

**Description:** Add a `journey-integrity` detector to `packages/architecture-check`: every manifest validates; every screen file in a manifest exists and every prototype file is in a manifest (or its journey is `Built (frozen)` or `Retired`); relative links resolve; lifecycle and status are present; no Portuguese path segment in a new or changed prototype path (extends `english-names` reach, with the existing exception mechanism); and, for prototypes in `prototypes/` and any changed non-frozen prototype, no hand-written hex colour, no `style=` colour and no pasted shell. Today's violations are recorded in a baseline file the count of which may fall but never grow. Register any exceptions in `architecture-policy.json` with owner and review date, never by wildcard.

**Prototype references:** the two pilot manifests from Story 13.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `packages/architecture-check/src/detectors/journey-integrity.ts` and `.spec.ts`; detector registration; baseline file; `packages/architecture-check/architecture-policy.json` only if an exception is genuinely needed (needs an explicit yes).
- `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors — one line for the new detector.

**Acceptance criteria — product:**
- [ ] CI fails when a new prototype uses a hex colour, links a missing file or lacks a manifest entry, and does not fail on today's frozen files.
**Acceptance criteria — technical:**
- Unit:
  - [ ] A deliberately mismatched example fails and a matching example passes, for each rule.
  - [ ] Ratchet: baseline count may decrease; an increase fails.
- E2E: none.
- [ ] Runs inside `ci:fast` time budget (measured).
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 15 — TSX spec-screen authoring path (tier b), piloted on one planned journey
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `DESIGN_SYSTEM.md`; Story 2 decision record; Stories 11–12 patterns and shells; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model.
**Dependencies:** TD78-S02, TD78-S12
**Pattern:** composition of real components with fixtures, exported to static review output.

**Description:** Implement the tier (b) path exactly as Story 2's record decides: a prototype screen written as TSX that composes catalogued components and shells with fixture data, with a provider wrapper (locale, tenant, router stubs) and a static export so reviewers without a dev server can open it. Pilot on one **planned** journey chosen from Story 1, covering its happy path and the unhappy-path states from the pattern catalog, with the manifest (Story 13) mapping each screen. **If Story 2 recorded that tier (b) is not viable, this story instead delivers the documented HTML-against-generated-CSS authoring path (partials, generated classes, a screen template) and the pilot uses that; the story states which branch was taken.** Missing components surface as explicit `GAP` entries, never look-alikes.

**Prototype references:** the pilot planned journey named in discovery.
**New migration / i18n keys / env vars / feature flags:** none anticipated; copy lives in locale values in both locales.
**Files to create/modify:**
- `prototypes/<actor>/<journey>/` — pilot screens and fixtures; harness/provider wrapper and export script under `design-system/`; the pilot journey's manifest.

**Acceptance criteria — product:**
- [ ] The pilot journey is clickable from its generated index, shows every state of its manifest, and a missing component is labelled `GAP` instead of imitated.
- [ ] A reviewer can open the static export without running the app.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Harness spec: provider wrapper renders a fixture screen; export produces the expected files.
- E2E: a Playwright smoke that clicks through the pilot's index and one flow, with axe on each screen.
- [ ] `journey-integrity` (Story 14) passes on the pilot.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 16 — Skills, README split and agent-context updates
**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `.claude/commands/prototype.md`; `.agents/skills/prototype/SKILL.md`; `.agents/skills/create-discovery/SKILL.md`; `.copilot/context.md` §15; `journeys/README.md`; `docs/AGENT_CONTEXT_TRAP_SCENARIOS.md` § How to edit `context.md`.
**Dependencies:** TD78-S14, TD78-S15
**Pattern:** one canonical doc per concern, others point at it.

**Description:** Update the agent and human entry points to the new workflow. `/prototype` and the `create-discovery` skill load `DESIGN_SYSTEM.md`, build new prototypes in `prototypes/` from the catalog and generated CSS, record a missing component as a `GAP` instead of inventing a look-alike, distinguish prototype simulation from production behaviour, never copy from a frozen prototype, and keep the journey `.md`-before-prototype order and the `/docs-audit` baseline. Split `journeys/README.md` into: the spec (folder structure, journey file template, mermaid conventions, workflow), a pointer to `DESIGN_SYSTEM.md` for assets and patterns, and an archived lessons log (the Part 4 items that Story 12 made obsolete are removed, the rest kept short). Update `.copilot/context.md` §15 and §10 loading table (write to `.copilot/context.md` directly, never through the symlinks) so frozen prototypes are in the "never load" set and the design-system doc is in the frontend loading rows. Edit `docs/DEFINITION_OF_DONE.md` only for the journey GAP-status rule that now reads the manifest. State plainly what the checks cannot prove.

**Prototype references:** none.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `.claude/commands/prototype.md` and `.agents/skills/prototype/SKILL.md`, `.agents/skills/create-discovery/SKILL.md` — verify which is canonical and which is a symlink before editing.
- `journeys/README.md`; `.copilot/context.md`; `docs/DEFINITION_OF_DONE.md`.

**Acceptance criteria — product:**
- [ ] An agent asked for a new prototype finds `DESIGN_SYSTEM.md`, builds in `prototypes/`, flags a missing component and does not copy from a frozen prototype.
- [ ] `journeys/README.md` is a short spec; nothing rule-bearing is lost (every removed rule is either moved, made obsolete with a reason, or enforced by Story 14).
**Acceptance criteria — technical:**
- Unit: none — docs and skills; `architecture-check` guard of `.copilot/context.md` (section budgets, symlinks in sync) passes.
- E2E: none.
- [ ] The workflow is exercised once on a throwaway journey end to end; what the checks cannot prove is documented.

---

## Phase 4 — Rollout from the inventory

### Story 17 — Freeze shipped prototypes
**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `DESIGN_SYSTEM.md` (lifecycle); Story 1 inventory; Story 13–14 manifest and check.
**Dependencies:** TD78-S14
**Pattern:** mechanical, generated change — no hand edits to screens.

**Description:** For every journey Story 1 classified as shipped, set lifecycle `Built (frozen)` in its manifest and add a generated, identical "Built — the code is the reference; do not copy from this prototype" banner to its `index.html` hub (and to each screen only if the banner is injected by script, never by hand-editing screens). Journeys with `unknown` status are listed for the user to classify; none is frozen by guess. The baseline of Story 14 is regenerated and must not grow. Frozen journeys are excluded from default agent context loading (Story 16 rule) and from the `journey-integrity` hand-written-colour rules.

**Prototype references:** all journeys the inventory marks shipped.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- Manifests for the shipped journeys; generated hubs; the freeze script.

**Acceptance criteria — product:**
- [ ] Every shipped journey is frozen and visibly marked; every `unknown` journey is listed with an owner to classify.
- [ ] No frozen screen's markup is hand-edited.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Script spec: shipped journey gets the frozen state and banner; unknown does not; running twice is idempotent.
- E2E: none.
- [ ] `journey-integrity` passes and the baseline did not grow.

### Story 18 — English paths in `journeys/`
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/ANTI_PATTERNS.md` (english-names); `packages/architecture-check` `english-names` detector; Story 1 inventory (list of Portuguese segments); Story 14.
**Dependencies:** TD78-S14
**Pattern:** scripted rename with link rewriting and a redirect-free cut-over.

**Description:** Rename Portuguese folder and file names under `journeys/` and `docs`/`plan`/`td`/`.claude`/`.agents` references to English (`minha-conta` → `my-account`, `reservar-aula` → `book-a-class`, `configuracoes` → `settings`, `equipe` → `team`, file names such as `02-criar-recurso.html`) with a script that rewrites every inbound link and citation, and extend `english-names` (or `journey-integrity`) to cover `journeys/` and `prototypes/`. Visible copy inside prototypes stays pt-BR. The rename mapping is reviewed before it runs. Use `git mv` so history follows; because stories and docs cite old paths, the same change sweeps `docs/`, `plan/`, `td/`, `journeys/` and the skills for the old names in one grep pass.

**Prototype references:** all folders and files with Portuguese segments in the Story 1 report.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `journeys/**` paths (renames), the rewrite script, references in `docs/`, `plan/`, `td/`, `.claude/`, `.agents/`; detector reach in `packages/architecture-check/` (and `architecture-policy.json` only with an explicit yes).

**Acceptance criteria — product:**
- [ ] No Portuguese path segment remains under `journeys/` or `prototypes/`, and no document links to an old path.
**Acceptance criteria — technical:**
- Unit:
  - [ ] Rewrite-script spec: renames a folder and a file, rewrites relative and absolute references, reports an unresolved link.
  - [ ] Detector spec: a Portuguese segment under `journeys/` fails.
- E2E: none.
- [ ] `doc-link-integrity` and `journey-integrity` clean; `git grep` for each old name returns nothing.

### Story 19 — Planned and draft journeys on the design system (cut into per-journey stories)
**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** `DESIGN_SYSTEM.md`; Story 1 inventory; Stories 11–15 patterns and authoring path; `journeys/README.md`.
**Dependencies:** TD78-S10, TD78-S16, TD78-S17, TD78-S18
**Pattern:** regenerate or align per journey, driven by the manifest and `journey-integrity`.

**Description:** For every journey the inventory classifies planned or draft (the M24 Turmas / Reservar-aula drafts and any others Story 1 lists), either regenerate its prototype in `prototypes/` from the catalog (preferred) or align it in place when regeneration costs more, whichever Story 1's per-journey size and Story 15's pilot make cheaper, preserving navigation, business intent and every meaningful state. This story is a **container**: before discovery it is cut with `/create-story` into one story per journey cluster (about 25 files each at most, ordered, with the shared-file overlap checked for `/run-batch`), each carrying its own file list, pilot-style acceptance criteria and a named Playwright smoke. No inventoried planned/draft file may silently drop out; an unresolved defect is fixed or agreed as a separately scoped dependency with the story held blocked until the user accepts it.

**Prototype references:** the planned/draft journeys listed by Story 1.
**New migration / i18n keys / env vars / feature flags:** per cut story; copy in both locales.
**Files to create/modify:**
- Per cut story: its `prototypes/` or in-place journey files, manifests and `dev-notes.md`; production files only for proven defects.

**Acceptance criteria — product:**
- [ ] Every planned/draft prototype is either regenerated from the design system or aligned, with its manifest, states and `dev-notes.md` accurate.
- [ ] Proposed and shipped behaviour remain distinguishable; planned screens that need an unbuilt component say so (`GAP`).
**Acceptance criteria — technical:**
- Unit: per cut story.
- E2E: per cut story, a click-through smoke with axe.
- [ ] `journey-integrity` clean for every covered journey; baseline did not grow.

### Story 20 — Full reconciliation and handoff
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `DESIGN_SYSTEM.md`; Story 1 inventory script (re-run); `docs/DEFINITION_OF_DONE.md`; `journeys/README.md`.
**Dependencies:** TD78-S12, TD78-S19
**Pattern:** inventory reconciliation and evidence-based acceptance.

**Description:** Re-run the Story 1 inventory against the current repository (including files added or moved during the TD) and reconcile: every prototype file is frozen, regenerated, aligned or retired, none silently omitted; every catalogued component maps to real code and every shipped primitive in `shared/components/ui/` is catalogued or listed as a tracked gap; stale references (`tokens.css` hand values, `--ik-*`, `feedback-pane.css`, the old README rules, skill text) are removed or explained; the `--ik-*` vocabulary and `journeys/shared/` hand-written look-alikes are retired where no consumer remains. Review representative cross-context flows at desktop and mobile with axe and the visual comparisons, and record limitations. Confirm `docs/discovery/**` prototypes were not retrofitted. A genuine unresolved defect is fixed or agreed as a separately scoped dependency, and this story stays blocked until the user accepts the disposition.

**Prototype references:** all of `journeys/**/prototypes/`, `prototypes/`, `design-system/`.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `DESIGN_SYSTEM.md` and the generated inventory; `journeys/README.md`; leftover shared assets removed; `apps/web/` only for fixes reconciliation proves.

**Acceptance criteria — product:**
- [ ] The final inventory shows zero unaccounted files and zero uncatalogued primitives without a tracked gap.
- [ ] The catalog, generated CSS, shells and `DESIGN_SYSTEM.md` describe the system as it is, including known simulation limits, ownership and the maintenance process.
- [ ] Existing discovery prototypes are unchanged.
**Acceptance criteria — technical:**
- Unit: named regression tests for any production code corrected here.
- E2E: named journeys if production behaviour changes; otherwise none.
- [ ] Full `journey-integrity`, `architecture-check`, hotsite-isolation and visual comparison suites green; documentation audit run (`/docs-audit` on the changed docs).
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.
