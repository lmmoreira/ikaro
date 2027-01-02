# TD78 — Ikaro Design System and Prototyping Workflow

## Status
- **Type**: Technical Debt / Design System, Prototyping Workflow and UX Consistency
- **Priority**: High (prototype and UI drift affects discovery, implementation and review on every frontend story)
- **Context**: apps/web, journeys, new `design-system/` and `prototypes/` roots, `packages/architecture-check`, agent skills
- **Created**: 2026-12-18
- **Restructured**: 2026-12-22 (replaces the first 10-story draft; same problem, new approach and 20 smaller stories)
- **Reviewed**: 2026-12-23 (maturity review against the repo: doc location, check coverage, screenshot infrastructure, foundations, catalog freshness gate, story dependencies and sizing; Stories 6a and 6b added, numbering of 1–20 unchanged)
- **Revised**: 2026-12-30 (Story 15 split into 15a, built pilot, and 15b, planned pilot, so the method is checked against the app)
- **Revised**: 2026-12-31 (user decision: every journey is migrated to the new prototypes and the old HTML is deleted, replacing "freeze shipped prototypes"; Stories 17–20 rewritten, Story 18a added; where a completed story's record still says frozen, this revision wins)
- **Revised**: 2027-01-01 (user decisions at Story 16 discovery: until its journey is migrated, old prototype HTML may be edited in place and is never a source for a new journey, replacing "not hand-edited" in approach 3; an approved new journey is exported from the real components, and hand-written HTML is a throwaway exploration except where the exporter has no frame yet)
- **Revised**: 2027-01-02 (user decisions at Story 17 discovery: Story 17 no longer generates manifests, it classifies the journeys and plans the Story 19 cut; each migration writes its journey's manifest, and the three pattern journeys are not rebuilt, only their old HTML is deleted; a large journey is migrated by several stories and its old folder is deleted by the last; old hubs get no new banner; where a completed story's record says otherwise, this revision wins; later the same day the user replaced the 43 per-journey stories with five grouped by user type, `19a` to `19e`, which replaces Story 17 decisions 4 and 7)
- **Discovered**: User-reported drift between prototypes and the built UI; review of the journeys workflow.
- **Decision status**: Ready for story discovery in the dependency order below; each story still begins with `/story-discovery`. Story 19 is a container for Stories 19a to 19e, grouped by user type from Story 17's migration table.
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
   - `journeys/` keeps the *what and why*: journey `.md`, `use-cases.md` and the new journey manifest. Existing prototypes stay in place until their journey is migrated (approach 3), then are deleted and their links and story citations updated.
   - `design-system/` (new, target path confirmed in Story 2/3) holds generated tokens, compiled component CSS, generated shell partials and the generated output of the component/pattern catalog. The catalog's own code (harness, stories, generators, baselines) lives in `apps/web`, where the real components, the `@/` alias, lint and type-check already apply (Story 2 record, D6).
   - `prototypes/` (new, target path confirmed in Story 2/3) holds the prototypes built from the design system: every new one and every migrated one.
   - `docs/DESIGN_SYSTEM.md` (new) is the entry point agents load. It lives in the repo's top-level docs folder, the only place the `doc-orientation` mechanism recognises (`ORIENTATION_DOC_REGEX` in `packages/architecture-check/src/doc-tags.ts` matches only that folder's top-level `.md` files and `journeys/README.md`): a file anywhere else would get no `When to load`/`Tags` contract and no `docs-for` routing. Story 3 created it and every citation uses the full path.
   - `doc-link-integrity` checks paths that start with `docs`, `plan`, `td`, `journeys`, `infra` or `design-system` (`detectors/doc-link-integrity.ts`). `prototypes/` is not added to that prefix list: journey docs cite their own `prototypes/<name>/` folders relative to the journey (12 such citations in `journeys/` and `plan/`), and a root-anchored check flags those as missing. Story 4 creates both roots (each with a short README) and adds `design-system` to the prefix list in the same change.
3. **Migrate every journey, then delete the old HTML** (decided with the user 2026-12-31). The prototypes are a living reference of the whole product, shipped and planned, so every journey is rebuilt in `prototypes/` from the design system, except the three pattern journeys (`manager/form-actions`, `customer/form-actions`, `manager/feedback-pane`): they are not rebuilt, and their old HTML is deleted after a state-by-state comparison with the catalog patterns (revised 2027-01-02). No old screen is hand-aligned. The old HTML of a journey is deleted in the same change that passes its replacement, never later; git history keeps it. A journey too large for one story is migrated by consecutive stories: its old folder stays untouched, named by the manifest's `historyDir`, until the last one deletes it (revised 2027-01-02). Until a journey is migrated its old HTML may be edited in place for a story's changes, and is never copied into a new journey (revised 2027-01-01). Each migrated screen is then maintained: the drift check fails when a component, copy or shell change leaves an export stale.
4. **Lifecycle.** Every journey is `Exploration` → `Approved` → `Built` → `Retired`, recorded in its manifest.
5. **Two prototype tiers, decided by a spike.** (a) low-fidelity HTML explorations, disposable, written against the generated CSS and shell partials; (b) spec screens composed from the real React components with fixtures. If the spike (Story 2) shows rendering real screens is too costly, tier (b) is dropped and tier (a) is the only path; the TD then still removes hex, inline-style and shell copy-paste drift, but its prototypes are not literally built from components. The decision record states which.
6. **Parity is enforced mechanically, not by prose.** A journey manifest plus a `journey-integrity` check in `packages/architecture-check` with a ratchet baseline (the baseline of files not yet in a manifest may shrink, never grow; new prototype files must be clean, and edits to existing `journeys/` files are not checked for colour or shell rules, per Story 14). No claim that skill text alone prevents drift.
7. **Existing infrastructure first.** Reuse Vitest + jsdom + RTL, jest-axe, Playwright + `@axe-core/playwright`, `globals-css-tokens.spec.ts`, `hotsite-token-isolation.spec.ts` and the `architecture-check` detectors. A catalog tool (Storybook, Ladle, Histoire or an in-app route) and a visual-comparison tool are chosen in Story 2 from a working pilot; none is assumed. **No screenshot or snapshot spec exists in `apps/web` today** (and `playwright.config.ts` sets no `threshold`/`maxDiff`), so every "threshold-0 screenshot" in this TD depends on a harness Story 2 selects and Story 5 builds first: baseline storage, OS/font determinism, tolerance and CI cost (Story 4 proves the hotsite with a one-off before and after instead).
8. **Foundations and governance are part of the system, not an afterthought.** Components sit on documented foundations (colour roles, type, spacing, radius, elevation, icons, motion, breakpoints, layering; Story 6a). A change to a `shared/components/ui/` primitive without its catalog entry fails a mechanical check (Story 6b), so the catalog cannot drift the way the prototypes did. Contribution, deprecation and decision rights are written in Story 3.

**Out of scope:** `docs/discovery/**` prototypes are not retrofitted (future discovery work may use the design system). Dark mode is out of scope (the app is light-only today); the foundations doc states so explicitly, together with the `color-scheme` and `forced-colors` position. No change to production visuals except a defect the catalog proves, fixed in the same story.

## Hard constraints (apply to every story)

- **The tenant hotsite must not change by a pixel.** Any token or primitive change proves it with threshold-0 screenshots and `hotsite-token-isolation.spec.ts`. Dashboard/account never read `--ba-*` and hotsite never reads dashboard tokens (`docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception).
- **Everything in code is English**, including new folder, file, class and test-id names in `design-system/` and `prototypes/`. Visible copy lives in locale values (`pt-BR` and `en` together).
- **A defect the catalog or a prototype review proves in production UI is fixed in the same story**, not parked as a follow-up TD.
- **Accessibility target: WCAG 2.2 AA** for catalog entries. axe covers only part of it, so Story 6 defines one checklist every entry repeats: axe; a keyboard and focus-order matrix (including focus return for overlays); a visible focus-ring token; target size (2.5.8); reduced motion; reflow and 200% zoom; contrast validated for every foundation colour pair and every token pair actually used.
- **Every catalog entry covers states × breakpoints** (mobile and desktop) and the pointer modes it supports (hover, touch), not only a default state.
- **The catalog cannot go stale silently:** a change to a `shared/components/ui/` file without its catalog entry fails Story 6b's check.
- **Permission gates stay.** The journeys hard stop (`/docs-audit` baseline, journey `.md` before any prototype) now covers `prototypes/` too. `/story-discovery` runs before every story below.

## Deferred decisions and what settles each

| Decision | Settled by |
|---|---|
| Catalog tool (Storybook / Ladle / Histoire / in-app route) and where its code lives (workspace vs `apps/web`) | Settled by the Story 2 record (`spike-decision-record.md` in the design-system folder under `docs`): Storybook 11 with `@storybook/nextjs-vite`, Ladle as fallback, code in `apps/web` (D5, D6) |
| Whether tier (b) TSX spec screens ship | Settled by the Story 2 record: tier (b) ships (D1) |
| Visual-comparison tool, baseline storage, tolerance and CI cost | Story 2 chose Playwright `toHaveScreenshot` (D4, D7); the user then dropped the committed harness at Story 5 discovery (2026-12-24): a one-off real-app comparison instead, later stories reword their screenshot lines |
| Whether shell partials are rendered from the real components or authored once and guarded by a parity test | Settled by the Story 2 record: rendered from the real components by a generator (D2) |
| Whether hotsite modules (server components that fetch their own data) can render from fixtures | Settled by the Story 2 record: all ten `*Module.tsx` files render from typed fixtures, and so does the hotsite shell (`HotsiteAuthBar` in four session states, plus `Footer`). The modules are props-driven (no `'use client'`, no fetch). Open for Story 5 (O7): pinning the clock for date-bearing renders and composing the pieces into the `[slug]` layout |
| Exact root names `design-system/` and `prototypes/` | Settled by Story 3: top-level `design-system/` (generated output and markdown only) and `prototypes/` (new prototypes only); no collision with `.gitignore`, workspaces, Sonar or dependency-cruiser configs; the catalog's code folder in `apps/web` is `apps/web/design-system/` (`docs/DESIGN_SYSTEM.md` § 4) |
| Boundary between design-system components and reusable feature components (`features/**/components`) and where the customer shell lives (`features/customer/components/`, not `shells/`) | Settled by Story 3: the boundary is `docs/DESIGN_SYSTEM.md` § 6; the customer shell stays where it is |
| Which journeys are retired instead of migrated (no screens of their own, or superseded by catalog patterns) | Settled at Story 17 discovery: none is retired. The three pattern journeys keep their `.md` and lose only their old HTML |
| Journey table for Stories 19a to 19e | Story 17 migration table |

The catalog's code folder is `apps/web/design-system/catalog/` (Story 3); where the table says a story writes into it (Stories 6 to 12), that is the folder. The top-level `design-system/` and `prototypes/` roots hold **no TSX or TS source**: they take generated static output (HTML, CSS, the catalog tool's built JavaScript bundles and images, if Story 6 decides to commit the built catalog) and markdown (Story 2 record, D6).

## Dependencies

```mermaid
graph TD
  S01[01 Inventory] --> S02[02 Spike and decision record]
  S01 --> S03[03 Entry doc, contexts, lifecycle]
  S02 --> S03
  S03 --> S04[04 Token pipeline]
  S04 --> S05[05 Compiled CSS and shell partials]
  S05 --> S06[06 Catalog harness and pilot]
  S06 --> S06a[06a Foundations]
  S06 --> S06b[06b catalog-coverage check]
  S06a --> S07[07 Form controls]
  S06a --> S08[08 Display primitives]
  S06a --> S09[09 Navigation, overlays, pickers]
  S06a --> S10[10 Branded hotsite set]
  S07 --> S11[11 Patterns]
  S08 --> S11
  S09 --> S11
  S11 --> S12[12 Shells]
  S04 --> S13[13 Journey manifest]
  S11 --> S13
  S13 --> S14[14 journey-integrity check]
  S02 --> S15a[15a Spec-screen path, built pilot]
  S12 --> S15a
  S13 --> S15a
  S15a --> S15b[15b Planned pilot]
  S14 --> S16[16 Skills, README split, context.md]
  S15a --> S16
  S15b --> S16
  S14 --> S17[17 Classify journeys and plan the migration]
  S13 --> S17
  S14 --> S18[18 English paths in journeys]
  S16 --> S19[19 Migrate every journey]
  S17 --> S19
  S18 --> S19
  S15b --> S18a[18a Remaining frames]
  S18a --> S19
  S10 --> S19
  S19 --> S20[20 Reconciliation]
  S12 --> S20
  S06b --> S20
```

Stories 7–10 may run in parallel once Stories 6 and 6a land, provided `/run-batch` confirms their file lists do not overlap. Story 6b may run in parallel with them (it only reads `ui/` and the catalog). Story 19 is a **container, not a runnable story**: its work is Stories 19a to 19e, run one at a time; `/run-batch` never picks up any of them; every journey stays in scope.

---

## Phase 0 — Measure and decide

### Story 1 — Generated inventory and classification ✅ Done
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `journeys/README.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model; `docs/STORY_SCHEMA.md`.
**Dependencies:** none
**Pattern:** plain composition — a read-only script emitting a reproducible report.

**Description:** Add a read-only script that walks `journeys/**` and emits a machine-readable inventory (JSON) plus a short generated summary doc: every prototype folder and HTML file (indexes included) with actor, journey, design context (dashboard, customer account, tenant-branded, platform, prototype-only), shipped / planned / unknown status (derived from the journey `Status`, `EXISTS`/`GAP` markers, the pages table and story links, with an explicit `unknown` rather than a guess), size, inline-style and hex counts, local `<style>`/CSS/JS use, linked shared assets and named React components. It also reports Portuguese path segments, broken relative links and overlap with existing TDs and `docs/ANTI_PATTERNS.md` entries. The output is the input of Stories 17–19 and 20; it must be re-runnable so Story 20 can diff it against the repository at the end. It also records per-journey hex and inline-style counts (the adoption baseline Story 14 trends and Story 20 compares), lists every `apps/web/shared/components/ui/*.tsx` file and every component under `features/**/components` imported by two or more features (input of Stories 6a, 6b, 11 and 12), and flags journeys that lack a manifest-ready status. Do not hand-classify 592 files.

**Prototype references:** `journeys/{manager,staff,customer,guest,platform}/prototypes/`, `journeys/shared/`.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify (locked in story-discovery, 2026-12-23):**
- `packages/architecture-check/src/journey-inventory.ts` — create: pure `buildInventory(rootDir, reader)`, scanners, markdown renderer (sibling: `doc-tags.ts`, `docs-for.ts`).
- `packages/architecture-check/src/journey-inventory-cli.ts` — create: CLI entry with `runJourneyInventory(argv, rootDir, io)` and fs reader (sibling: `docs-for.ts` shape, `english-names-cli.ts`).
- `packages/architecture-check/src/journey-inventory.spec.ts` — create: Jest spec over temp fixture trees (sibling: `docs-for.spec.ts`).
- `packages/architecture-check/package.json` — modify: script `journey-inventory` (explicit yes given in discovery).
- `inventory.json` and `inventory.md` in a new `design-system` folder under `docs` — create: generated, committed snapshot (path may be moved by Story 3).
- `packages/architecture-check/architecture-policy.json` — verify-only (`portugueseWords` is read, not edited).

**Acceptance criteria — product:**
- [ ] Every journey prototype file is accounted for with actor, journey, context and status or `unknown`; counts match `find journeys -path '*prototypes*' -name '*.html'` (592 on 2026-12-22); `journeys/shared/*.html` is a separate kind.
- [ ] A reader can list the planned/draft journeys that Story 19 must cover and the shipped ones that Story 17 freezes; a journey whose signals conflict is `unknown` with the reason, never shipped.
- [ ] Each journey lists its UCs and story links and a manifest-readiness flag (Story 13/17 input); the overlap field is citation-based (`td/*.md` files and `docs/ANTI_PATTERNS.md` rows citing the journey folder slug or `journeys/<actor>/…` path).
**Acceptance criteria — technical** (all in `packages/architecture-check/src/journey-inventory.spec.ts` unless stated):
- Unit:
  - [ ] Status: Status line, pages-table Status column and linked stories' done-state all agree → shipped / planned; any disagreement or no signal → `unknown` with reason; `GAP`/`EXISTS` markers are counted but never decide.
  - [ ] A shipped journey whose prototype still carries `GAP` stays shipped and is reported with a marker signal count.
  - [ ] Per-file metrics: inline `style=` count, total and distinct hex, `<style>` block, local CSS/JS, linked shared assets, size.
  - [ ] Context: each actor folder, and a `customer-shell.css` link, maps to its context; a file with no actor folder (`journeys/shared/`) is `prototype-only` with the reason recorded; a `tokens.css` link decides nothing (151 manager, 96 staff and 57 platform dashboard prototypes link it as the README instructs, as do the hotsite ones; decided with the user in the PR #961 review).
  - [ ] Components: `COMPONENT (GAP): X`, `COMPONENT: Y (EXISTS) — path` and `dev-notes.md` `## Screen N — … (`Component`)` headings parsed; none → empty.
  - [ ] Portuguese path segment flagged from the policy words; English path clean; `contact` not flagged.
  - [ ] Broken relative `href`/`src`/md link flagged; existing, anchor-only and absolute URLs not.
  - [ ] Completeness: every `prototypes/**/*.html` appears exactly once and the kind counts equal a `find`-style count.
  - [ ] Lists `shared/components/ui/*.tsx` without specs; a component under `features/**/components` imported from ≥2 distinct groups (`features/<f>`, `shells/<s>`, `shared`, `app`) is listed with its groups, one imported by a single group is not; a relative import is resolved.
  - [ ] UCs and story IDs extracted from a journey `.md`; a journey without a parseable status or UC list gets `manifestReady: false`.
  - [ ] Citations: a `td/*.md` citing a journey folder slug is listed under that journey; none → empty.
  - [ ] Determinism: building twice, and with the reader's file order reversed, gives identical JSON and markdown; no timestamp, sha or absolute path in the output.
  - [ ] CLI: `runJourneyInventory` writes both files and returns 0; unknown flag → 2.
- Integration / tenant isolation / E2E: none — an offline script reading no tenant data.
- [ ] Manual, recorded in the PR body: on the real tree the JSON's prototype-html count equals the `find` count, and a second run leaves `git diff` empty.
- [ ] Jest coverage of the new module ≥80% (`pnpm --filter @ikaro/architecture-check test:cov`; Sonar does not analyse this package); `tsc --noEmit`, lint and `pnpm architecture-check` clean.

**Resolved during story-discovery (2026-12-23):**
- **Pattern:** plain composition (pure builder + injected reader + thin CLI) — force: the spec runs on fixture trees without touching the repo and Story 14's `journey-integrity` detector reuses the scanner.
- **Decisions:** 1. Home → `packages/architecture-check` TS CLI, not `scripts/*.cjs` (decided by: user; evidence: its Jest suite already runs in `pr-quality.yml`, Story 14 reuses it). 2. Status classification → combine Status line, pages table and story links; any conflict → `unknown`; markers never decide (user; 320 of 592 files carry markers and shipped screens still say GAP). 3. Outputs → generated JSON + md committed in the new `design-system` folder under `docs` as a snapshot, no staleness gate; package.json script approved (user). 4. Overlap → citation-based (user; only 2 TDs and 0 ANTI_PATTERNS rows cite `journeys/`). 5. Cross-feature component = ≥2 distinct importer groups, owner counted when a sibling file imports it (author). 6. Coverage AC reworded: Sonar does not cover this package (reviewer-independent, `sonar-project.properties`).
- **Design review:** inventory generator — `InventoryReader` port → fs reader (CLI) · second adapter = in-memory/temp-tree reader in the spec · likely next changes: Story 14 detector reuses the scanner (2 files); new status keyword or context (1 file + a spec row). Not a hot path.
- **Out of scope / Non-goals:** editing any prototype, freeze banner (Story 17), manifest (13), renames (18), CI gate on the snapshot (Story 14's ratchet).
- **Independent review:** Codex through `/external-review`, 2 rounds, both `BLOCKED_NEEDS_DECISION` (draft: 0 critical, 5 important, 1 minor; written story: 0 critical, 6 important, 1 minor). Settled by decisions 1 to 3 and 8 to 10. The reviewer preferred keeping the no-edit rule (decision 1) and covering only edited skill pairs (decision 7). The final change to decision 2 was not re-reviewed.
- **Not verified:** the full status-keyword set (28 of 75 journey `.md` sampled; implementation extends it from the full run and leaves the rest `unknown`); that the new `design-system` folder under `docs` collides with no tool glob (run `pnpm architecture-check` first); scan runtime over 9.7 MB.

### Story 2 — Spike and decision record: render from real components, token pipeline, catalog tool ✅ Done
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model; `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; Story 1 inventory.
**Dependencies:** TD78-S01
**Pattern:** timeboxed spike ending in a decision record; the spike code is throwaway unless the record adopts it.

**Description:** Timeboxed to 3 working days (an extension needs the user's yes; the unfinished questions are then recorded as open, not guessed). Answer four questions with working evidence, not opinion, and write one decision record: (1) **Render from real components** — can one list screen (e.g. `ResourceListPage`), one dialog and one tenant-branded hotsite step render outside the app from the real components with fixtures, and what do providers, `next-intl`, React Query, the router and server components cost (existing `apps/web/__mocks__/next-*` and Playwright `page.route` mocking are the starting point)? Is a screen's data-fetching container separable from its view, or would that need production refactors? (2) **Token and CSS pipeline** — can the real Tailwind v4 output and `globals.css` tokens be compiled to a stylesheet that static HTML links, with the hotsite untouched? (3) **Catalog and visual-comparison tool** — pilot at least Storybook-class and lighter options (Ladle/Histoire/in-app route) against build time, CI cost, axe and snapshot support, and where its code can live under the workspace layout. The repo has no screenshot spec today, so the pilot also settles baseline storage, OS and font determinism, the tolerance model and the CI cost per PR, with a stated upper bound for catalog + axe + visual comparison; Story 4 builds the hotsite proof on this answer. (4) **Static shell and hotsite rendering** — can the dashboard shell, the customer account shell (`features/customer/components/CustomerShell`, not in `shells/`) and the hotsite shell render to static HTML with the auth, tenant, locale and router context they need, and can the hotsite modules (`apps/web/shells/hotsite/components/*Module`, several fetch their own data) render from fixtures? Decide whether Story 5's partials are rendered from the components or authored once and guarded by a parity test. The record states the chosen approach, the rejected ones with reasons, the cost per screen, whether tier (b) TSX spec screens ship, and the fallback if not. Apply the repo rule on mounting complexity: generate more than one candidate before refining one.

**Prototype references:** `journeys/manager/prototypes/resources/`, `journeys/shared/dashboard-shell.html`, `journeys/shared/customer-dashboard.html`, `journeys/shared/hotsite.html`.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify (locked in story-discovery, 2026-12-23):**
- The decision record, named `spike-decision-record.md`, in the design-system folder under `docs` (beside Story 1's inventory; a nested file, so it needs no orientation header; Story 3 may move it and rewrite citations) — create.
- This TD file — modify: the Deferred-decisions rows settled by the record, and Story 2's own status line.
- Spike code on a pushed branch `spike/td78-s02-*` (pilot devDependencies, lockfile, throwaway files): **not merged**, kept, its SHA cited in the record; adopted code is re-landed by the story that owns it.
- `apps/web/**`, `packages/**`, `package.json`, `pnpm-workspace.yaml` on the PR branch — verify-only: the PR diff must not contain them, except a production defect the spike proves (see the last technical bullet).

**Acceptance criteria — product:**
- [ ] The decision record answers the four questions with evidence (timings, bundle/CI cost, what broke) and states the chosen approach and the fallback.
- [ ] It names the visual-comparison tool, baseline storage, tolerance model and the CI cost bound (labelled projected when not measured on CI), and states how shell partials and hotsite modules are produced.
- [ ] It states whether `design-system/` and `prototypes/` hold TSX, HTML or both, and where catalog code lives, checked against the tsconfig `@/` alias, `apps/web/eslint.config.js` globs, dependency-cruiser, `sonar-project.properties` and the vitest `include` (evidence per tool, not assumed).
- [ ] Every candidate tool piloted or rejected carries a reason; Histoire is rejected for lack of React support and hosted visual services for sending UI to an external service.
**Acceptance criteria — technical:**
- Unit: none — spike; any adopted code lands with specs in its owning story.
- E2E: none.
- Pilot evidence (each recorded in the record with command, result and timing; manual, no spec):
  - [ ] Question 1: `ResourceListPage` (list screen), one dialog and one tenant-branded hotsite step each render outside the app from the real component with fixtures; the cost of providers, `next-intl`, React Query and router stubs is stated, and whether the data-fetching container is separable from the view without production refactors.
  - [ ] Question 2: the real Tailwind v4 output and `globals.css` tokens compile to a stylesheet that a static HTML file links, and the hotsite renders unchanged with it (a screenshot comparison at threshold 0 or the reason it cannot yet be taken).
  - [ ] Question 3: at least Storybook (`@storybook/nextjs-vite`), Ladle and an in-app route are piloted for the catalog, and Vitest browser `toMatchScreenshot` against Playwright `toHaveScreenshot` for visual comparison, with build time, axe support, baseline storage, OS and font determinism (two runs, zero diff), tolerance model and a stated per-PR CI cost bound.
  - [ ] Question 4: the dashboard shell, `CustomerShell` and the hotsite shell render to static HTML with their auth, tenant, locale and router context, and the hotsite modules render from fixtures; the record decides whether Story 5's partials are rendered from components or authored once with a parity test.
  - [ ] The record states whether tier (b) TSX spec screens ship and the fallback if not.
- [ ] Reproducible: on a clean worktree of the cited spike SHA every command in the record is re-run and matches within the stated variance; the result is pasted in the PR body.
- [ ] `git diff --name-only origin/main...HEAD` of the PR is pasted in the PR body and lists only the record and this TD file, except a production defect the spike proves, which is fixed in the same PR with its own spec and a hotsite-unchanged proof (the TD's same-story rule).
- [ ] `pnpm architecture-check` clean (doc-link-integrity, doc orientation).
- Time budget: each question gets bounded attempts and its elapsed time is recorded; an unfinished question is logged as open in the record, and an extension needs the user's yes.

**Resolved during story-discovery (2026-12-23):**
- **Pattern:** none: a timeboxed spike ending in one decision record — force: Stories 3 to 6 and 15 build on its choices, so they must come from working evidence, not opinion.
- **Decisions:** 1. Spike code → pushed branch `spike/td78-s02-*`, kept, SHA cited; not merged (decided by: user; alternative was a named folder in the PR). 2. Permissions on the spike worktree → pilot devDependencies and lockfile, local pilot servers and one `next build` allowed; the compose stack stays off (user). 3. A production defect the spike proves → fixed in the same PR with its own spec and hotsite-unchanged proof, the strict "no production changes" line is relaxed only for that (user; evidence: TD hard constraints). 4. Candidates → catalog: Storybook `@storybook/nextjs-vite`, Ladle, in-app route; visual: Vitest browser `toMatchScreenshot` vs Playwright `toHaveScreenshot`; Histoire rejected (no React in its docs), hosted services rejected (user). 5. Record path → the design-system folder under `docs`, which resolves the Story 2/3 circularity (author; evidence: `ORIENTATION_DOC_REGEX` in `doc-tags.ts` only matches top-level docs files). 6. Time budget → bounded attempts per question plus recorded elapsed time (author). 7. CI cost → measured locally in a CI-equivalent container and projected against existing job durations read with `gh`, labelled projected (author).
- **Design review:** n/a — no new production component.
- **Out of scope / Non-goals:** building the catalog, token pipeline, partials (Stories 4 to 6), the final root names (Story 3), any production change other than a proven defect.
- **Independent review:** Codex, 1 round, partial, `VERDICT: BLOCKED_NEEDS_DECISION` — 2 Important accepted (defect rule vs no-production-change line, explicit pilot rows for dialog, branded step and static CSS), 1 added question settled by the user (decision 3).
- **Not verified:** Storybook support for Next 16.4, Vite 8, Vitest 4 and Tailwind 4; Ladle with React 19 and Vite 8; that any fixture render works; font and OS determinism; real CI cost; collisions of a top-level `design-system/` root with tool globs.

### Story 3 — Design-system entry doc: contexts, lifecycle, ownership, target layout ✅ Done
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** Story 1 inventory and Story 2 decision record; `journeys/README.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` (the branding sections).
**Dependencies:** TD78-S01, TD78-S02
**Pattern:** single canonical entry point with pointers, not restated rules.

**Description:** Create `docs/DESIGN_SYSTEM.md` in the repo's top-level docs folder (with the `When to load` and `Tags` header the `doc-orientation` detector requires), the one place an agent or designer starts. It states: the three design contexts and their boundaries (dashboard/staff, customer account, tenant-branded hotsite and its `--ba-*` exception; platform as a dashboard variant) and the token vocabulary map (`--ba-*`, `--ik-*`, semantic tokens) with what is being retired; the layer model (pointing at `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, not copied); the journey lifecycle (`Exploration`, `Approved`, `Built (frozen)`, `Retired`) and what each allows; the final root names and layout of `design-system/` and `prototypes/` as decided in this story (Resolved block); the update rule (which artifact changes with which in the same PR when a component changes: React, generated CSS, catalog entry, manifest), with no named owners: this is a single-developer repository and the repository author is the only decision-maker; the discrepancy-resolution policy (code wins for shipped UI; a mismatch is evidence, not proof of a defect; a new design decision is reviewed, never inferred from appearance); the WCAG 2.2 AA target; the explicit dark-mode out-of-scope statement; and the prototype i18n rule (HTML prototypes carry locale values, never new key names; English identifiers). It also fixes, once:
- **Scope boundary:** what counts as a design-system component (`shared/components/ui/`, `shared/components/hotsite/`, the shells) versus a reusable feature component (`features/**/components`, e.g. resource list pages, `TenantOptionRow`, `TopbarStatusBadge`), and where the customer account shell lives (`features/customer/components/`, outside `shells/`): it stays, with the reason, or moves in a named story. The platform "Somente Ikaro" section is stated as a dashboard variant.
- **Governance:** how a component is added, changed or deprecated; the rule that a primitive change ships its catalog entry (enforced by Story 6b); who decides a new design decision; the deprecation path for a primitive still used by feature code.
- **Content and voice (pt-BR first):** microcopy rules, form-label and error-message tone, empty-state and error wording, date, money and number formatting (pointing at the existing formatting helpers, not copying them).
- **Accessibility checklist:** the checklist itself is defined in Story 6; this doc states the target (WCAG 2.2 AA for catalog entries; existing production UI keeps the 2.1 AA rules of `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` and `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md`) and links to it.
- **Display modes:** the `color-scheme` and `forced-colors` position (light-only; what forced-colors must not break).
The doc's `When to load` and `Tags: web, prototypes` header (tags that already exist in `architecture-policy.json`) is what registers it with `doc-orientation` and `docs-for`; no policy edit is needed.

**Prototype references:** none.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
**Files to create/modify (locked in story-discovery, 2026-12-23):**
- `docs/DESIGN_SYSTEM.md` — create, in the top-level docs folder (a top-level `*.md` there is recognised by `ORIENTATION_DOC_REGEX`).
- `docs/README.md` — modify: add the doc to the "## Reading order" list (`doc-orientation` fails without it).
- `td/TD78-IKARO-DESIGN-SYSTEM-AND-PROTOTYPE-ALIGNMENT.md` — modify: rewrite the bare `DESIGN_SYSTEM.md` citations (and the interim sentence in Chosen approach 2) to the full path, and record the decided names in the Deferred-decisions rows.
- `packages/architecture-check/architecture-policy.json`, `src/doc-tags.ts`, `src/detectors/doc-link-integrity.ts` — verify-only (tags exist; the prefix list extension is Story 4).
- `docs/design-system/inventory.*`, `spike-decision-record.md` — verify-only (stay: the inventory CLI default dir and its spec hard-code the path).
- `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`, `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` — not edited (WCAG 2.1 AA stays for production UI).
- `.copilot/context.md` §10 loading rows are updated in Story 16, not here.

**Acceptance criteria — product:**
- [ ] A reader finds, from one doc, which context applies to a screen, which token vocabulary it uses, the lifecycle state allowed for a prototype, and what must be updated with a change.
- [ ] The doc links the Story 1 inventory and the Story 2 decision record and contains no rule it merely copies from another doc.
- [ ] Every citation of this doc in TD78 is rewritten to its full path in the same change.
- [ ] The scope boundary, governance, content/voice and display-mode sections exist and each states its update rule (which artifact changes with which); no section names an owner.
**Acceptance criteria — technical:**
- Unit / integration / tenant isolation / E2E: none — documentation, no code and no data. The checks below are the repo's own.
- [ ] `pnpm architecture-check` exits 0: `doc-orientation` has no finding for `docs/DESIGN_SYSTEM.md` and none for `docs/README.md`'s Reading order; `doc-link-integrity` has no finding (every `path § heading` pointer in the new doc and every `docs/DESIGN_SYSTEM.md` citation in the TD resolves).
- [ ] `pnpm --filter @ikaro/architecture-check test` passes (existing `doc-tags.spec.ts`, `doc-link-integrity` and `detectors/doc-orientation.spec.ts` suites).
- [ ] `pnpm --filter @ikaro/architecture-check docs-for --file apps/web/shared/components/ui/button.tsx` and `docs-for --tag prototypes` both list `docs/DESIGN_SYSTEM.md`; output pasted in the PR body.
- [ ] Negative control, local and not committed: removing the README line makes `pnpm architecture-check` fail; restored afterwards; result noted in the PR body.
- [ ] Manual checklist in the PR body: three contexts, token map (`--ba-*`, `--ik-*`, semantic), four lifecycle states with what each allows, the update rule, the scope boundary, governance, content/voice, display modes, WCAG target, links to the Story 1 inventory and the Story 2 record, every TD78 citation rewritten, and no rule copied from another doc (each is a `§ heading` pointer).
- [ ] Citations use `path § heading`: the detector strips `#` fragments, so an anchor-only link is not validated and is not used.

**Resolved during story-discovery (2026-12-23):**
- **Pattern:** none: one pointer doc — force: agents and designers need one place that says which context, token vocabulary and lifecycle state applies; the rules stay in their owning docs, so nothing is restated.
- **Decisions:** 1. Owners → none; single-developer repo, the repository author decides, sections state an update rule instead (decided by: user). 2. Customer shell → stays in `features/customer/components/`, documented as a shell outside `shells/` (user; documentation only, no code change). 3. Names → top-level `design-system/` (generated output and markdown only) and `prototypes/` (new prototypes only); catalog code, stories and generators in `apps/web/design-system/`, outside `app/` and `shared/components/ui/`; `docs/design-system/` keeps the reports (user; evidence: D6 of the Story 2 record: not a pnpm workspace, no `@/` alias, inverted dependency). 4. WCAG → 2.2 AA for catalog entries only; the two 2.1 AA docs are unchanged (user). 5. Content/voice → descriptive of shipped copy, each rule with its evidence (`packages/i18n/locales/pt-BR/web.json`: "você" 131 values and "tu" none; standalone retry button "Tentar novamente" 27 values; "Não foi possível …" opens 104 error messages; empty states start "Nenhum/Nenhuma", 60); a new convention needs the author's approval (user). 6. Manifest location → beside the journey `.md` in `journeys/<actor>/` (Story 13); Story 15's pilot manifest sits there too, `prototypes/<actor>/<journey>/` holds exported HTML only (reviewer-accepted, fixed in this commit). 7. Display modes → light-only; no `color-scheme`, `forced-colors`, `motion-reduce` or `dark:` exists in `apps/web`; the doc states what must hold (state never by colour alone, a visible focus indicator: `ui/button.tsx` focus is a `ring-1` box-shadow that forced-colors removes) and names Stories 6 and 6a as owners of proof and fix, without claiming compliance (author, reviewer-checked). 8. `docs/README.md` Reading order gets the new doc (author; evidence `doc-orientation.ts` `checkReadmeListsEveryDoc`).
- **Design review:** n/a — no new component; one pointer doc over several per-concern docs. Likely next changes: a new design context or vocabulary → this one doc; a new lifecycle state → this doc and Story 13's schema.
- **Out of scope / Non-goals:** `.copilot/context.md` §10 (Story 16); creating `design-system/`, `prototypes/` and extending the policy tag globs or the `doc-link-integrity` prefixes (Story 4); moving `docs/design-system/`; fixing a focus-ring or forced-colors defect (Stories 6, 6a); the "owner" wording of Stories 6b, 17 and 20 (not amended here).
- **Independent review:** Codex, 2 rounds (round 1 partial), final `VERDICT: CHANGES_REQUESTED` on the delta, all findings accepted and applied (owner wording in description and AC, manifest location in Story 15, stale WCAG edits removed); round 1: 5 Important and 1 Minor accepted, WCAG alternative adopted by the user.
- **Not verified:** that `docs-for` lists the new doc as predicted (needs the doc); Storybook, Sonar and dependency-cruiser treatment of `apps/web/design-system/` (Story 6, O4); real forced-colors rendering in a browser.

---

## Phase 1 — One source of truth

### Story 4 — Token pipeline: generated prototype tokens and hotsite-isolation proof ✅ Done
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/DESIGN_SYSTEM.md`; Story 2 decision record; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` § 2. Colour System — Fixed SaaS Palette (NOT the hotsite `--ba-*` tokens); `docs/ENGINEERING_RULES_FRONTEND.md` § Hotsite full-page components must explicitly paint `--ba-background`.
**Dependencies:** TD78-S03
**Pattern:** build-time generation from a single source.

**Description:** Generate, from `apps/web/app/globals.css` and `apps/web/features/platform/hotsite/default-branding.ts` (through the real `applyBranding`), the stylesheets prototypes link: the SaaS semantic tokens (dashboard and account), the `--ba-*` defaults with the `--font-*` family definitions, and the `--ik-*` values, each token's origin recorded in a manifest. The built app is the source of truth: `--ik-primary`, `--ik-on-primary`, `--ik-soft`, `--ik-text`, `--ik-bg` and `--ik-border` take the app's values; `--ik-radius` and `--ik-radius-card` take Tailwind's `--radius-lg`/`--radius-xl` (the 8px and 12px the shell's `rounded-lg`/`rounded-xl` use); `--ik-shadow` and `--ik-font` have no app token and stay literals, checked against the rendered app. `journeys/shared/tokens.css` stops being a hand-maintained source (its `--ba-*` lines are replaced by an import of the generated file; `color-scheme: only light` stays), and `customer-shell.css` imports the generated `--ik-*` file first, so a customer page that links only that stylesheet resolves them; `reschedule-picker.css` keeps its fallbacks. Its reusable classes move to Story 5's compiled CSS. A contrast spec covers every token pair the system uses, and this story fixes the three pairs that fail AA today (see the contract below). The hotsite is proven unchanged by the isolation specs, a diff that shows the only app-source change is the three token values, and a one-off before and after render of the seeded hotsite pages (not committed). The permanent visual-comparison harness is built by Story 5, where the first static render needs it. The story also creates the `design-system/` and `prototypes/` roots (each with a short README) and extends the `doc-link-integrity` prefix list to cover `design-system/`.

**Prototype references:** `journeys/shared/tokens.css`, `journeys/shared/customer-shell.css`, `journeys/shared/reschedule-picker.css`.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `apps/web/design-system/tokens/` (create): `read-semantic-tokens.ts`, `build-hotsite-defaults.ts`, `render-token-files.ts`, `color.ts`, `token-pairs.ts`, `generate-tokens.mjs` (thin entry using Vite `runnerImport` with the web vitest alias for `next/font/google`), each with its `.spec.ts`; `contrast.spec.ts`; `generated-files.spec.ts`.
- `design-system/tokens/` (generated, create): `semantic.css`, `hotsite-defaults.css`, `ik-tokens.css`, `tokens.manifest.json`; `design-system/README.md`, `prototypes/README.md`.
- `journeys/shared/tokens.css`, `journeys/shared/customer-shell.css` (modify); `journeys/shared/reschedule-picker.css` (verify-only).
- `apps/web/app/globals.css` (3 token values and the comments that call every token a palette step), `apps/web/shared/lib/design-tokens/globals-css-tokens.spec.ts` (the 3 pins only); `hotsite-token-isolation.spec.ts` verify-only, unchanged.
- `packages/architecture-check/src/detectors/doc-link-integrity.ts` + `.spec.ts`.
- Scripts `design-system:tokens` and `design-system:tokens:check` in `apps/web/package.json` and root `package.json` (explicit yes); `apps/web/vitest.config.ts` coverage `include` adds `design-system/**` (explicit yes); `.github/workflows/pr-tests.yml` adds `design-system/**` to the `app` filter of `detect-changes` (explicit yes), so an output-only edit runs `web-unit`.
- Docs: `docs/DESIGN_SYSTEM.md` (final file names, the `--ik-*` and exception wording, lines about the harness owner), `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (the "each token is a palette step" claim), `docs/design-system/spike-decision-record.md` (O1/O6 owners to Story 5).

**Acceptance criteria — product:**
- [ ] Changing a token in `globals.css` or the hotsite defaults and re-running the generator changes the prototype stylesheets; no token value is copied by hand.
- [ ] The tenant hotsite renders identically before and after (one-off render, zero diff, same-revision repeat also zero diff).
- [ ] Every colour pair the system uses meets WCAG AA at its role's threshold; the pairs that failed (muted text on muted, destructive text on its tint, placeholder text, the field border and the primary hover) are fixed with the smallest change, and the user approved the before and after screenshots.
- [ ] A customer prototype that links only `customer-shell.css` resolves all `--ik-*`; the frozen customer prototypes now show the app's values.
**Acceptance criteria — technical:**
- Unit (specs under `apps/web/design-system/tokens/` unless named):
  - [ ] `read-semantic-tokens.spec.ts`: emits every `:root` token and its `--color-*` alias; ignores non-token rules (gallery grid, `body`, dashboard border).
  - [ ] `build-hotsite-defaults.spec.ts`: emits every key `applyBranding(DEFAULT_HOTSITE_BRANDING)` returns, and a `--font-<id>` for every `FONT_MAP` entry; a changed default changes the output.
  - [ ] `render-token-files.spec.ts`: a changed source value changes the output; the manifest names the origin of every token; output is byte-identical on two runs.
  - [ ] `generated-files.spec.ts`: committed files equal generated output; the 14 `--ba-*` values `tokens.css` defined before this change equal the generated ones after resolving variables; `customer-shell.css` starts with the import of `ik-tokens.css` and no longer defines the six repointed `--ik-*`.
  - [ ] `color.spec.ts`: oklch and hex to relative luminance pinned to known values (black on white 21:1, equal colours 1:1, Tailwind steps).
  - [ ] `contrast.spec.ts`: every pair in `token-pairs.ts` (each with source file, state, role and threshold 4.5 or 3:1) meets its threshold, no exception list; a class combination found in `shared/components/ui` and not in the inventory fails the spec.
  - [ ] `globals-css-tokens.spec.ts`: pins amended for exactly the changed tokens, nothing else; `hotsite-token-isolation.spec.ts` green and unchanged.
  - [ ] `doc-link-integrity.spec.ts`: a missing path under `design-system/` fails, an existing path passes.
- E2E: none. Evidence in the PR body (not tests): hotsite before and after for `/lavacar-beloauto`, `/autospa-premium`, `/ikaro` at two viewports on identical seed data, footer year masked; before and after of the dashboard screens that use the fixed tokens (the account screens were not captured: Not verified in the PR); a sample of frozen customer prototypes before and after (computed font and `color-scheme`, a page linking only `customer-shell.css`); a negative control that stale generated output fails `design-system:tokens:check` in CI.
- [ ] `git diff --name-only` shows no app-source change except `app/globals.css` and the spec pins.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit`, lint and `pnpm dep-cruise` clean.

**Resolved during story-discovery (2026-12-23):**
- **Pattern:** build-time generation from one source: pure functions plus a thin `.mjs` entry — force: the prototype stylesheets stop being hand-copied from `globals.css` and `applyBranding`, so they cannot drift.
- **Decisions:** 1. Generator runs through Vite `runnerImport` (direct devDependency, `apps/web/package.json:50`) with the web vitest alias for `next/font/google`; extracting `FONT_MAP` would not remove the need for a TS runner because `apply-branding.ts` imports extensionless `./color-math` and `./field-border` (evidence; reviewer-checked). 2. `--ik-*`: real app values win (user): six variables repointed, the two radii read from the Tailwind theme, two stay literals; the generated `ik-tokens.css` holds literal resolved values with origin recorded, imported first by `customer-shell.css`. 3. Contrast: fix the three failing pairs in this story (user): the smallest change reaching 4.5, shades computed first and approved on before and after screenshots; no exception list; if the inventory finds more failures than these three, stop and ask before widening scope. The inventory found two more, both approved by the user on 2026-12-23 and 2026-12-24: the field border `--input` (1.24:1, WCAG 1.4.11 needs 3:1) and the primary button hover (white on `bg-primary/90`, 4.46:1), fixed by darkening `--primary` 0.6%. Five tokens changed in total. 4. No permanent visual harness, no CI screenshot job (user: heavy for a rare event); a one-off hotsite before and after instead; the harness, pinned image and font, and CI cost move to Story 5; an unstable zero-diff on the same revision is a stuck condition, not proof. 5. Drift guard: `design-system/**` added to the `detect-changes` `app` filter plus a negative control (reviewer-accepted; the filter otherwise skips `web-unit` for output-only edits). 6. `tokens.css` keeps `color-scheme: only light`; the font test compares resolved values. 7. Pair inventory is explicit and source-referenced per state and role; a class scan is only a change detector (reviewer-accepted). 8. Script names `design-system:tokens` and `design-system:tokens:check` with root aliases (precedent `test:e2e`).
- **Design review:** generator: candidates (A) `runnerImport` entry (chosen), (B) `tsx` plus loader alias, (C) extract `FONT_MAP`, (D) hand copy rejected; port: n/a offline script; next changes: a new semantic token or a new derived `--ba-*` regenerates with no other file edit; load: n/a not a hot path.
- **Out of scope / Non-goals:** the permanent visual harness and CI screenshot job (Story 5); compiled component CSS and shell partials (Story 5); catalog (Story 6); changing any token other than the five approved (`--muted-foreground`, `--destructive`, `--subtle-foreground`, `--input`, `--primary`); migrating `--ik-*` consumers (Story 19); deleting the legacy CSS (Story 20); self-hosted Inter for static pages (Story 5).
- **Independent review:** Codex, 2 rounds, final `VERDICT: CHANGES_REQUESTED` on the delta (0 Critical, 5 Important, 1 Minor), all accepted and applied.
- **Not verified:** exact contrast ratios (my estimates: muted on muted 4.39, destructive on tint 4.36, placeholder 2.60) and that three fixes suffice for every real use; stability of the real hotsite renders and fonts; binary and doc behaviour of the new roots under Sonar and dependency-cruiser (Story 6 / O4); a `design-system/**` filter edit running the whole `app` job set on output-only PRs.

### Story 5 — Compiled component CSS and generated shell partials ✅ Done
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/DESIGN_SYSTEM.md`; Story 2 decision record; Story 4 output; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (shell sections).
**Dependencies:** TD78-S04
**Pattern:** generated artefacts consumed by static HTML.

**Description:** Produce the compiled Tailwind v4 stylesheet static prototypes link, so a prototype using `bg-primary`, `rounded-lg` or a component class gets exactly the CSS the app ships. Replace copy-pasted shells with generated partials (dashboard sidebar, topbar, bottom nav and bottom sheet, customer topbar and bottom nav, hotsite page frame: brand/auth bar, content slot and footer) rendered from the real shell components (Story 2 D2) from typed fixtures, with an include mechanism for static HTML: in-place marker expansion by a script. Static rendering needs tenant, locale and router context, and `CustomerShell` lives in `features/customer/components/`; the harness from the Story 2 spike is promoted. The partials supersede `journeys/shared/dashboard-shell.html`, `customer-dashboard.html`, `hotsite.html` and the brand/auth-bar HTML pasted by README Part 2, which stay untouched here (Story 16 rewrites the README, Story 20 deletes the masters). Existing frozen prototypes keep their current files; nothing in `journeys/**` is rewritten.

**Prototype references:** `journeys/shared/dashboard-shell.html`, `journeys/shared/customer-dashboard.html`, `journeys/shared/hotsite.html`.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- Create `apps/web/design-system/css/`: `compile-css.mjs` (thin entry), `build-prototype-css.ts` (pure compile), `css.spec.ts`.
- Create `design-system/css/prototype.css` (generated: compiled app CSS + the generated `--ba-*` defaults + the Inter `@font-face`) and a `fonts` folder under the top-level design-system root (`inter-latin.woff2`, `OFL.txt`, copied by the generator from the vendored copy of the Inter file the app serves, `apps/web/design-system/css/fonts/`, pinned by sha256 in `css.spec.ts`; no `@fontsource-variable/inter` release matches Google's build, decided at PR review 2026-12-24). The Story 5 files also include `css/generate-css-files.ts` (the pure generator both the entry and the spec call) and `run-ts.mjs` (the shared TS runner, which Story 4's `generate-tokens.mjs` now uses too).
- Create `apps/web/design-system/shells/`: `harness.tsx` (providers), `navigation-mock.ts` (the `next/navigation` mock), `variants.ts` (the variant matrix and its typed fixtures, in place of a `fixtures.ts`), `render-shells.tsx` (renders each variant; clock and timezone pinned), `generate-shell-files.spec.tsx` (compares committed output with the generated one; writes it when `DESIGN_SYSTEM_WRITE=1`), `shells.spec.tsx` (structure checks).
- Create a `shells` folder under the top-level design-system root, with `dashboard`, `customer` and `hotsite` subfolders of `.html` partials and `shells.manifest.json` (generated). The hotsite partials are one page frame per session state (`loading`, `signed-out`, `customer`, `staff`: header, content slot, footer, inside the tenant layout's root), not separate header and footer files.
- Create `apps/web/design-system/pages/`: `expand-shells.ts`, `expand-shells.spec.ts`, `expand-pages.mjs`.
- Modify (explicit yes): `apps/web/package.json` (scripts `design-system:css`, `design-system:shells`, `design-system:pages` and `:check` variants), root `package.json` aliases, `pnpm-lock.yaml`; `sonar-project.properties` (coverage exclusions for the new `.mjs` entries, as Story 4 did for `generate-tokens.mjs`); `apps/web/vitest.config.ts` (the coverage include now covers `design-system/**/*.tsx`); not in the original list: `scripts/dep-cruise.cjs` (excludes the new ESM-only entries, as Story 4 did) and `.prettierignore` (the generated CSS and shell HTML).
- Docs: `docs/DESIGN_SYSTEM.md` (§4, §7, §14), `design-system/README.md`, `prototypes/README.md`, `docs/design-system/spike-decision-record.md` (O1 and O6 closed as not built, user decision 2026-12-24; O7 clock pinned, composition into the `[slug]` layout not done).
- Not modified: `.github/**`, `journeys/**`, the hotsite. One owner-approved production change (review round 2, 2026-12-24): `aria-current="page"` on the active item of the dashboard Sidebar, BottomNav, the scheduling-exceptions sidebar item and the customer tab and bottom navs, with specs (`shells/dashboard/components/`, `features/customer/components/`).

**Acceptance criteria — product:**
- [ ] A new static prototype page links one stylesheet and includes shell partials, with no pasted shell markup and no hand-written colour.
- [ ] Rendered desktop and mobile shells match the app's shells in the same data state (one-off comparison below).
**Acceptance criteria — technical:**
- Unit (Vitest, node or jsdom, specs under `apps/web/design-system/`):
  - [ ] `css/css.spec.ts`: every utility class on every generated partial resolves to a selector in `prototype.css`; compiling three times gives identical bytes; a class string added only in a spec or e2e file does not change the output; the file carries the `--ba-*` defaults and an Inter `@font-face` whose file exists on disk.
  - [ ] `shells/generate-shell-files.spec.tsx`: committed shells, CSS and font manifest equal the generated output; three consecutive generator runs are byte-identical.
  - [ ] `shells/shells.spec.tsx`: every dashboard variant has the nav/header/main landmarks, nav labels equal the role's `DASHBOARD_NAV` entries and exactly one `aria-current` item is the variant's route; the STAFF variant lacks manager-only items and the owner-only section; the `sheet=open` dashboard variants (the shell with the "Mais" sheet opened by a click, `nav.hasSheet`) are not inert, has the visible backdrop and the manager sheet items; customer variants carry `customer-nav-items` with the active tab; hotsite page frame in loading, signed-out, customer and staff states with its footer, year pinned.
  - [ ] `pages/expand-shells.spec.ts`: expansion is idempotent (twice equals once), keeps the author's content byte-for-byte, fails on an unknown variant and on malformed or unbalanced markers, and `--check` flags stale chrome.
- E2E: none (the only production change, `aria-current`, is covered by the navigation components' own specs).
- [ ] One-off proof, evidence in the PR body and the decision record, nothing committed: the generated manager, staff, customer and hotsite (header and footer) shells against the running app on the local E2E stack, desktop 1280 and mobile 390, same data state, content area masked, footer year masked; method, tolerance and the font the app really renders are recorded.
- [ ] `git diff --name-only` shows no change under `apps/web` production source (except the approved navigation `aria-current` change above), `journeys/**` or `.github/**`.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit`, lint and `pnpm dep-cruise` clean.

**Resolved during story-discovery (2026-12-24):**
- **Pattern:** generated artefacts consumed by static HTML (pure functions plus thin entries, as Story 4) — force: prototype CSS and shell chrome stop being hand-copied from the app, so they cannot drift from it.
- **Decisions:** 1. Visual comparison: no committed harness, no baselines, no pinned image, no CI job (user, 2026-12-24: "don't see need of this visual comparison"; supersedes spike D4/D7 and the Story 5 text above before this rewrite); the "match the app" claim is a one-off real-stack comparison. Later TD lines that assume the harness (Story 6 snapshot comparison, Story 10 hotsite screenshot spec, Story 20 visual suites, the hard constraint on threshold-0 screenshots) are reworded at each story's own discovery. 2. Include mechanism: in-place marker expansion by script (user). 3. Fonts: match the app (user): no webfont for dashboard and customer pages (the app never loads Geist: `app/globals.css:69` declares `--font-geist-sans`, `app/layout.tsx` has no loader); Inter self-hosted for the hotsite only (`DEFAULT_FONT='Inter'`, `features/platform/hotsite/font-config.ts:75`); a proven Geist defect is recorded and reported, not fixed here. 4. One story, not split (user). 5. Partials are rendered from the real components in Vitest/jsdom (D2), compare-by-default and write-on-flag; the hotsite header needs jsdom because it reads `/api/session` in an effect. 6. CSS source scan limited to production dirs (`@source` / `@source not` for specs, e2e, `design-system`) so a test string never changes the output (reviewer-accepted). 7. Dashboard variants: role × one route per nav entry visible to that role, plus a separate open-sheet variant (reviewer-accepted: `MoreSheet` mounts only when `nav.hasSheet`, `DashboardShell.tsx:89`, and takes `open`). 8. Legacy masters and README Part 2 untouched (Story 16, Story 20).
- **Design review:** CSS compiler: (A) PostCSS plus `@tailwindcss/postcss` over `globals.css` (chosen, spike 116 KB, stable hash) vs (B) Next's build CSS; shell generator: (A) Vitest/jsdom (chosen) vs (B) Node plus manual jsdom vs (C) hand-authored plus parity test (rejected by D2); include: (A) marker expansion (chosen) vs (B) runtime JS; port: n/a offline scripts; next changes: a new nav entry or token regenerates with no other file edit; load: n/a not a hot path.
- **Out of scope / Non-goals:** a committed visual harness or CI job; the catalog (Story 6 on); rewriting or freezing any prototype; deleting the legacy CSS and masters (Story 20); README split (Story 16); composing shell pieces into the `[slug]` layout; any app-font change.
- **Independent review:** Codex, 2 rounds, final `VERDICT: CHANGES_REQUESTED` on the delta (0 Critical, 3 Important, 1 Minor), all accepted and applied (the drafts had not absorbed the user's decisions yet; this block is the reconciled contract).
- **Not verified:** `@fontsource-variable/inter` availability, version, latin woff2 path and licence; the font the app really renders; whether `SubscriptionBanner` can be seeded to "no alert" through the query cache; the byte-stability of PostCSS output across machines.
- **As shipped (PR #970, 2026-12-24, reconciled at `/mark-done`):** the one-off proof is in `docs/design-system/spike-decision-record.md` § Story 5 one-off proof: 0 differing pixels for the manager and staff dashboard, the customer account, the hotsite header (signed out) and the hotsite footer at 1280 and 390 (the footer on a tenant with the module enabled through the editor; the mobile header differs only by the nav menu button the seeded tenant has no links for). Not compared against the live app: the owner role, the open "Mais" sheet and the customer Bookings and Loyalty tabs (jsdom specs only). The font question resolved: the shipped Inter is the app's own file, vendored (the first build used fontsource and was 4% wider). Geist is never loaded by the app, so the dashboard renders in the system font: a defect recorded, not fixed. The byte-stability of the PostCSS output across machines held on CI (the committed-equals-generated spec passed there). Review added: an explicit Tailwind `optimize: false`, a pinned `TZ`, atomic page writes, and rejection of malformed include markers.

---

## Phase 2 — Component and pattern catalog

### Story 6 — Catalog harness and pilot: button, feedback-message, dialog ✅ Done
**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** `docs/DESIGN_SYSTEM.md`; `docs/design-system/spike-decision-record.md` (Q1, Q3, O3 to O5); `docs/TESTING_STRATEGY.md` § apps/web Testing Infrastructure; `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives.
**Dependencies:** TD78-S05
**Pattern:** state-matrix catalog entry (one entry per component: intent, usage, variants, states, a11y, code path, HTML equivalent).

**Description:** Stand up Storybook 11 with `@storybook/nextjs-vite` (D5) and its entry format, and pilot it on `ui/button`, `ui/feedback-message` and `ui/action-pane`, and the dialog family (`ui/dialog`, `ui/alert-dialog`, `DiscardChangesDialog`, `UnsavedChangesDialog`, `ShellNavigationGuardDialog`): every variant and state rendered from the real component at mobile (390) and desktop (1280) widths and in the pointer modes it supports (hover, touch), with the shared accessibility checklist (axe; keyboard and focus-order matrix with focus return for overlays; focus-ring token; target size 2.5.8; reduced motion; reflow and 200% zoom; forced-colors focus indicator). The story writes the checklist and the entry template once; Stories 6a to 12 repeat them unchanged. Each entry links the real file and carries the generated HTML equivalent: a script renders each story from the real component and commits the markup, so static prototypes stop depending on the hand-copied `journeys/shared/feedback-pane.css` (which stays, untouched, for its 221 linking prototypes until Story 20). The five pilot `ui/` primitives move from raw palette classes to semantic tokens (user decision 2026-12-24), adding the tokens FeedbackMessage needs. Fix verified implementation defects found, in the same story. There is no committed visual comparison and no CI job for the catalog (user decisions 2026-12-24, Story 5 and Story 6 discovery).

**Prototype references:** `journeys/shared/feedback-pane.css` (read only) and representative screens using the three components.
**New migration / i18n keys / env vars / feature flags:** none. New design tokens (below). Stories reuse existing pt-BR keys through the Story 5 `Providers` harness; a story that needs a key adds it to both locales.
**Files to create/modify:**
- Create `apps/web/design-system/catalog/config/` (not `.storybook/`: the `tsconfig` include and lint skip dot-folders): `main.ts` (framework, addons, story globs, Vite aliases of `@ikaro/types` and `@ikaro/i18n` to their `src` entries, which are CommonJS builds that browsers cannot import), `preview.tsx` (imports `app/globals.css`, wraps stories in `design-system/shells/harness.tsx` `Providers`, mobile and desktop viewport presets).
- Create `apps/web/design-system/catalog/`: `catalog-entry.ts` (typed `CatalogEntry`: intent, usage, variants, states, a11y results, code path, HTML equivalent, owner) and `catalog-entry.spec.ts`; `entries/button.stories.tsx`, `entries/feedback-message.stories.tsx`, `entries/action-pane.stories.tsx`, `entries/dialog-family.stories.tsx` (`ShellNavigationGuardDialog` needs a navigation-guard registry provider and a trigger that opens it); `catalog.spec.tsx` (jsdom smoke).
- Create `apps/web/design-system/catalog/html/`: `generate-catalog-html.ts` (renders each story, open dialogs through `document.body`, clock pinned), `generate-catalog-html.spec.tsx`.
- Create `apps/web/design-system/catalog/browser/`: `playwright.catalog.config.ts` and `catalog.pw.ts` (real-browser checks over `storybook build` output; local only).
- Create, generated, the `catalog` folder under the top-level design-system root: one HTML file per story and `catalog.manifest.json`.
- Modify `apps/web/app/globals.css`: the new tokens `--destructive-border`, `--destructive-text`, `--success-tint`, `--success-border`, `--success-text` (five; `--success` already existed), each with its `@theme inline` `--color-*` alias; regenerate the token output (`pnpm design-system:tokens`) and the compiled stylesheet (`pnpm design-system:css`, whose generated-equals-committed spec fails otherwise). Modify `apps/web/design-system/tokens/token-pairs.ts` and `apps/web/design-system/tokens/contrast.spec.ts` (new pairs for every drawn combination, the fixed token list in its change detector extended with the five names, and a negative control that fails on an unlisted new-token combination).
- Modify `apps/web/shared/components/ui/button.tsx`, `feedback-message.tsx`, `action-pane.tsx`, `dialog.tsx`, `alert-dialog.tsx` and their specs: raw palette classes to tokens, each state mapped explicitly (`button.tsx` `destructive-outline` and the FeedbackMessage error use different reds; the mapping and any visible change are recorded in the entry), plus defects the browser checks prove.
- Modify (explicit yes): `apps/web/package.json` and root `package.json` (devDependencies `storybook`, `@storybook/nextjs-vite`, `@storybook/addon-a11y`; scripts `design-system:catalog`, `design-system:catalog:build`, `design-system:catalog:check`, `design-system:catalog-html`, `design-system:catalog-html:check`), `pnpm-lock.yaml`, `pnpm-workspace.yaml` (`allowBuilds` `esbuild: false`, `msw: false`, the supply-chain decision O3), `.gitignore` (`storybook-static`), `.prettierignore` (generated HTML), `sonar-project.properties` and `scripts/dep-cruise.cjs` (config and browser files, as Stories 4 and 5 did). No `.github/**` change.
- Docs (explicit yes): `docs/DESIGN_SYSTEM.md` (§11 gets the checklist, new §15 the entry template, §4, §7 and §14 rows; no renumbering), `docs/design-system/spike-decision-record.md` (close O3 and O4, part of O5, record the cost measured), `design-system/README.md`, `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives (look in the catalog first), `docs/TESTING_STRATEGY.md` (catalog checks and where they sit), `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (pointer from its shared component library section, if it has one), `.copilot/context.md` §10 (one load row for design-system work; Story 16 does the full update; run `pnpm architecture-check` first, it guards that file's budgets).
- Verify only: `journeys/shared/feedback-pane.css` (221 linking prototypes, not modified), `apps/web/design-system/shells/harness.tsx`, `apps/web/shared/lib/design-tokens/hotsite-token-isolation.spec.ts`, `apps/web/shared/lib/design-tokens/globals-css-tokens.spec.ts`.

**Acceptance criteria — product:**
- [ ] A reviewer runs the catalog and sees each variant and state of the pilot components with usage guidance and a link to the real code.
- [ ] A proven discrepancy is fixed or recorded as a reviewed design decision.
- [ ] The five pilot primitives draw no raw palette class; the visible changes this causes are listed in their entries.
**Acceptance criteria — technical:**
- Unit (Vitest, specs under `apps/web/design-system/catalog/` unless noted):
  - [ ] `catalog-entry.spec.ts`: every entry has every template field and its code path exists on disk; an entry missing a field fails.
  - [ ] `catalog.spec.tsx` (jsdom): every story renders and passes jest-axe (colour contrast is not checked there, as in `docs/TESTING_STRATEGY.md` § Axe accessibility testing); every `buttonVariants` variant and size has a story; FeedbackMessage error renders `role="alert"` and success an `<output>`; the five pilot files contain no raw palette class (negative guarantee).
  - [ ] `html/generate-catalog-html.spec.tsx`: committed HTML and manifest equal the generated output, three consecutive runs are byte-identical, every story has an HTML file, no inline hex or `style=` colour, the open `DiscardChangesDialog` and `UnsavedChangesDialog` HTML contain their real title and both action buttons, and every class used resolves to a rule in the compiled prototype stylesheet (story-only wrapper classes included).
  - [ ] `tokens/contrast.spec.ts` and `css/css.spec.ts`: every drawn pair of the five new tokens meets its WCAG threshold; each new utility has a CSS rule that resolves to its token; the change detector fails on an unlisted new-token combination; committed `prototype.css` equals regenerated.
  - [ ] Component specs of the five modified primitives cover every changed class and the keyboard and focus behaviour they already had.
- Integration: none (no backend). Tenant isolation: not applicable, no tenant data.
- Browser (`browser/catalog.pw.ts`, local script, run before the PR; CI does not enforce it):
  - [ ] Every story at 390 and 1280: axe with `color-contrast` enabled has no violation.
  - [ ] Keyboard and focus-order matrix: Tab order of each story is the visual order; a dialog opened from a trigger and one opened from state returns focus to the opener on Escape and on cancel; focus stays inside while open.
  - [ ] Focus ring visible on every focusable control, also under `forcedColors: 'active'`.
  - [ ] Target size at least 24 px for every interactive control except the documented inline text actions.
  - [ ] Reflow at 320 px and 200% zoom: no horizontal scroll and no clipped content.
  - [ ] `prefers-reduced-motion: reduce`: no running animation or transition longer than the documented limit.
  - [ ] `ActionPane`: desktop aside visible and mobile bar hidden at 1280, the reverse at 390.
  - [ ] Hover is checked in a mouse context and absent in a touch context.
- E2E: none; no production journey changes.
- [ ] Hotsite unchanged: `git diff --name-only` shows no hotsite file; one-off before and after of the hotsite header and footer on the local E2E stack, desktop and mobile, with the method and result in the PR body and the decision record, nothing committed; `hotsite-token-isolation.spec.ts` and `globals-css-tokens.spec.ts` pass.
- [ ] The accessibility checklist and entry template are in `docs/DESIGN_SYSTEM.md` where Stories 6a to 12 read them; the catalog's local-only browser checks and their cost are recorded.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit`, lint, `pnpm dep-cruise` and `pnpm architecture-check` clean.

**Resolved during story-discovery (2026-12-24):**
- **Pattern:** state-matrix catalog entry (typed `CatalogEntry` next to CSF stories) plus generated HTML equivalents (Story 5's compare-by-default, write-on-flag generator) — force: variants and states of the primitives are enumerated once from the real components and checked mechanically, so prototypes and reviewers stop relying on hand-drawn copies.
- **Decisions:** 1. Real-browser checks run locally with a pnpm script; no CI job, no `.github/**` change (user); a jsdom smoke spec runs in the existing web-unit job, so the docs state that CI does not enforce the browser checks. 2. Raw palette classes in the five pilot primitives move to semantic tokens, and the five-token family is added (user); the 29 other files with raw red or green stay as they are. 3. The built Storybook is built on demand and not committed; the generated HTML equivalents are (recommended, no objection). 4. The committed visual-snapshot line is dropped (user, Story 5 decision). 5. `journeys/shared/feedback-pane.css` is not modified or replaced here (221 linking prototypes, Story 5 decision; Story 20 deletes it). 6. Config lives in a non-dot folder so type-check and lint cover it (evidence: the `tsconfig` include glob). 7. Checklist in `docs/DESIGN_SYSTEM.md` §11, template as a new §15 (no renumbering; other docs cite section numbers). 8. Canonical docs are updated as listed above (user, 2026-12-24). 9. `allowBuilds` `esbuild` and `msw` set to `false` as in the spike, as the story's supply-chain decision (to confirm at the explicit yes for `pnpm-workspace.yaml`).
- **Design review:** Storybook plus the existing Playwright and axe packages, jsdom smoke in the unit job; second adapter would be Ladle (the named fallback), stories are CSF so only the config folder changes. Likely next changes: a new catalog entry (Stories 6a to 12) is one stories file and its entry object; swapping the tool touches only the config folder. Not a hot path.
- **Out of scope / Non-goals:** a CI job or committed visual harness; committing the built Storybook; extending `expand-pages` to include catalog HTML (a later story decides how prototypes consume it); the 29 other files with raw red or green; foundations catalog entries (Story 6a); the `catalog-coverage` check (Story 6b).
- **Independent review:** Codex, 2 rounds, final `VERDICT: CHANGES_REQUESTED` on the delta (0 Critical, 5 Important, 1 Minor), all accepted and applied: token aliases, regenerated stylesheet, the contrast detector's fixed token list and its negative control, a class-resolution test for catalog HTML, named browser assertions, an explicit state mapping for the two reds. Round 1 findings (package aliases, keyboard matrix, question wording) were accepted too; the claim that portal dialogs are unproven was answered by the Story 2 record and covered by a content assertion.
- **Not verified:** Storybook 11.1 CLI config-directory flag, `composeStories` export and build with `nextjs-vite`; lint behaviour on the new folder; the full transitive import graph from hotsite code to the pilot primitives (direct importers: none); the colour values and ratios after the token mapping; whether the browser checks prove any further defect; the HTML capture of every dialog-family state beyond the Story 2 alert-dialog example.

### Story 6a — Catalog: foundations ✅ Done
**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** `docs/DESIGN_SYSTEM.md`; Story 6 entry template (`apps/web/design-system/catalog/catalog-entry.ts`); `apps/web/app/globals.css`; `apps/web/features/platform/hotsite/default-branding.ts`; `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` § 2. Branding & Design Token System.
**Dependencies:** TD78-S06
**Pattern:** state-matrix catalog entry for foundations, rendered from readers of the real sources (generated token output, the Tailwind theme file, the real `applyBranding()`, source scans), never typed by hand.

**Description:** Components sit on foundations, and today no document or catalog entry states them. Catalog, from the real tokens and Tailwind theme: colour roles (brand/primary, neutral, surface, border, semantic success and destructive, sidebar; `warning`, `info` and chart colours do not exist and the entry says so) with each token's origin and the contexts that may use it; typography (fonts, scale, weights, line heights, truncation); spacing scale; radius; elevation/shadow; borders and focus ring; iconography (`lucide-react`, sizes, the chatbot icons, when to use an icon alone); motion (durations, easings, `prefers-reduced-motion` behaviour); breakpoints and layout grid; z-index/layering (sheets, dialogs, popovers, floating create button). For every colour pair the system uses, a contrast test records the ratio; a foundation pair that fails WCAG 2.2 AA is a defect fixed in this story. The hotsite `--ba-*` foundations are catalogued separately from the SaaS ones.

**Prototype references:** `journeys/shared/tokens.css`, `journeys/shared/customer-shell.css` (read only).
**New migration / i18n keys / env vars / feature flags:** none (sheet copy is pt-BR sample text in the stories, as in Story 6).
**Files to create/modify:**
- Create `apps/web/design-system/catalog/foundations/` (+ one `.spec.ts` each): `colour.ts` (roles from `readSemanticTokens(globals.css)`), `hotsite-foundations.ts` (reuses `buildHotsiteDefaults()` and calls the real `applyBranding()` once per enum value; fonts from `FONT_MAP` in `font-config.ts`; the private `BORDER_RADIUS`/`SECTION_PY`/`SHADOW` constants are not exported), `tailwind-theme.ts` (spacing, type scale, radius, shadow, ease, default duration, breakpoints from `node_modules/tailwindcss/theme.css`), `source-scans.ts` (z-index values, lucide icon imports and sizes, duration/transition utilities, palette steps in use).
- Create in `apps/web/design-system/catalog/entries/` (title `Foundations/<Name>`): `foundation-colour`, `foundation-hotsite-colour`, `foundation-typography`, `foundation-spacing-layout`, `foundation-shape-elevation` (radius, shadow, borders, focus ring), `foundation-iconography`, `foundation-motion`, `foundation-layering`, each `.entry.ts` + `.stories.tsx`; responsive layout, no wide table (320/640 reflow).
- Modify `catalog/catalog-entry.ts` + `catalog-entry.spec.ts` (`htmlEquivalent` optional; completeness and uniqueness checks ignore it when absent), `catalog/stories.ts` and `catalog/html/render-catalog.tsx` (a story whose entry has no `htmlEquivalent` generates no HTML).
- Modify `apps/web/design-system/tokens/token-pairs.ts` and `contrast.spec.ts`: sidebar pairs (`text-white/60|40|35` over `--sidebar`), the full sweep of every non-spec, non-e2e `.tsx` under `app/`, `features/`, `shared/`, `shells/`, and a reviewed-exempt list (each entry: file, pair, reason).
- Modify `apps/web/shells/dashboard/components/Sidebar.tsx` + `Sidebar.spec.tsx`, and the non-hotsite sites the sweep proves failing (final set decided at implementation; the 2026-12-24 scan listed ScheduleTimelineBoard, ServiceCard, AvailabilityAlertList, RecurringScheduleList, CustomerLoyaltyEntriesTab, LoyaltyHistoryHelpers, LoyaltySearchResults, HotsiteSharingPreview, SettingsGeneralSection, StaffDetailPage) with their specs.
- Modify `apps/web/app/globals.css`: remove the dead `--font-geist-*` references, pin the measured stack explicitly; regenerate `design-system/tokens/*` (`pnpm design-system:tokens`) and `design-system/css/prototype.css` (`pnpm design-system:css`) if their output changes.
- Docs (explicit yes given at discovery, 2026-12-24): `docs/DESIGN_SYSTEM.md` (§7 row, §14 row, §15 foundation entries have no HTML), `docs/design-system/spike-decision-record.md` (Geist closed), `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` § 2. Colour System (pointer).
- Verify only: every hotsite-tree file (`app/[slug]`, `shells/hotsite`, `features/platform/hotsite`, `shared/components/hotsite`, `features/*/components/public`), including `LeadFormSuccess.tsx` and `LeadFormTerminalCard.tsx`; `shared/lib/design-tokens/hotsite-token-isolation.spec.ts` and `globals-css-tokens.spec.ts`; `catalog/browser/catalog.pw.ts` (reads every story from Storybook's `index.json`); `catalog/html/generate-catalog-html.spec.tsx`; committed `design-system/catalog/**` (must not change); `design-system/tokens/ik-tokens.ts` and `read-semantic-tokens.spec.ts` (their Geist strings are a prototype literal and a fixture); `packages/architecture-check/catalog-coverage-baseline.json`.

**Acceptance criteria — product:**
- [ ] A reader finds every colour role, type, spacing, radius, elevation, icon, motion, breakpoint and layering rule with its token name, context and usage guidance, and no foundation exists only in a prototype.
- [ ] No text in the dashboard, customer account or feature screens falls under WCAG AA contrast; the hotsite looks exactly as before.
**Acceptance criteria — technical:**
- Unit (Vitest; specs under `apps/web/design-system/catalog/foundations/` unless noted):
  - [ ] `colour.spec.ts`: changing a token value in a fixture `globals.css` changes the colour entry's data; a token with no role entry fails.
  - [ ] `hotsite-foundations.spec.ts`: one reading per enum value (radius, spacing, shadow) from the real `applyBranding()`; no SaaS token name appears in the hotsite sheet and no `--ba-*` name in the SaaS one.
  - [ ] `tailwind-theme.spec.ts`: a fixture theme gives the expected spacing, radius, shadow, ease, breakpoint and type keys; the real file yields them too.
  - [ ] `source-scans.spec.ts`: a z-index value used in app code and absent from the layer table fails; an unlisted lucide icon fails; a listed value no longer used fails.
  - [ ] `catalog-entry.spec.ts`: an entry without `htmlEquivalent` is complete; two entries with the same folder still fail.
  - [ ] `catalog.spec.tsx`: every foundation story renders and passes jest-axe. `html/generate-catalog-html.spec.tsx`: no HTML file is generated for a foundation story, and the committed component HTML and manifest stay byte-identical.
  - [ ] `tokens/contrast.spec.ts`: every pair of the sweep and of the sidebar meets 4.5:1 (3:1 for large text or graphics) or is on the reviewed list; an unlisted failing pair fails (negative control); a reviewed entry whose pair no longer exists fails; mutually exclusive `cn()` variants are exercised so a pair that never coexists is not reported. The spec states its limit: a background inherited from an ancestor is not seen.
  - [ ] Negative guarantee: a spec asserts `globals.css` contains no `--font-geist`.
  - [ ] Component specs of every modified site (`Sidebar.spec.tsx` and the sweep fixes) cover the changed class.
- Integration: none (no backend). Tenant isolation: not applicable, no tenant data.
- Browser (`catalog.pw.ts`, local, run before the PR): [ ] every foundation story at 390 and 1280: axe with `color-contrast`, reflow at 320 and 640, target size; reduced-motion and focus-ring results are recorded in the motion and shape entries.
- E2E: none. One-off, nothing committed: [ ] before/after of computed `font-family` and a threshold-0 screenshot of dashboard, customer account and hotsite on the local E2E stack, with method and result in the PR body.
- [ ] Hotsite unchanged: `git diff --name-only` shows no hotsite-tree file; `hotsite-token-isolation.spec.ts` and `globals-css-tokens.spec.ts` pass.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit`, lint, `pnpm dep-cruise` and `pnpm architecture-check` clean.

**Resolved during story-discovery (2026-12-24):**
- **Pattern:** state-matrix foundation entries rendered from readers — force: foundations are enumerated once from their real sources and checked mechanically, so a changed token or a new unlisted z-index or icon fails instead of drifting.
- **Decisions:** 1. Foundations generate no HTML equivalent; `htmlEquivalent` is optional (user; evidence: the generated-HTML spec forbids hex and `style=`). 2. Contrast: full sweep with fixes and a reviewed-exempt list, hotsite tree never changed (user; the two lead-form glyphs are `aria-hidden` decorative, exempt, evidence `LeadFormSuccess.tsx:16`, `LeadFormTerminalCard.tsx:41`). 3. Geist: dead reference removed and the measured stack pinned, so nothing visible changes (user). 4. No new non-colour tokens: spacing, radius, shadow, type, motion and breakpoints are read from the Tailwind theme, layering and icons from a source scan (evidence: `globals.css` defines colour only). 5. Eight entries; complexity raised from M to L. 6. Hotsite foundations reuse `buildHotsiteDefaults()` and the real `applyBranding()` (reviewer-accepted). 7. The three docs above are updated under the yes given at discovery.
- **Design review:** pure readers (file system injected) feeding stories; second source would be a fixture theme. Likely next changes: a new token appears in the colour entry with no file change besides its role text; a new z-index is one row of the layer table. Not a hot path.
- **Out of scope / Non-goals:** new non-colour tokens, any hotsite-tree change, a sweep of borders or inherited backgrounds, dark mode, baseline rows of S6b, HTML copies of foundations.
- **Independent review:** Codex, 2 rounds, final `VERDICT: CHANGES_REQUESTED` on the delta (1 Critical, 2 Important), all accepted: the contract reflects the full sweep, replaces the obsolete options, and the reviewed list names site and reason with a mutually-exclusive-variant test. Round 1 findings (`FONT_MAP` in `font-config.ts`, reuse of `buildHotsiteDefaults()`, missing foundation coverage rows) accepted. Both reviews were partial by the reviewer's own report.
- **Shipped beyond the locked list (user decision, 2026-12-25, PR review round 3):** an opacity sweep (`sweepOpacity` in `tokens/contrast-sweep.ts`, `REVIEWED_OPACITY` and `TENANT_BRANDED_PATHS` in `tokens/token-pairs.ts`) and the removal of `opacity-*` from text and cards in the dashboard and account trees (`BookingCard`, `LoyaltyEntriesPanel`, `LoyaltyPage`, `CustomerLoyaltyHeader`, `WeekNav`, `calendar`, `feedback-message`, `native-select`, `BookingCompletionSummary`); tenant-branded trees stay unswept. Stories 7 to 12 meet both lists when they run the sweep.
- **Not verified:** whether removing the `@theme inline --font-sans` override alone reproduces today's stack (hence the pinned, measured stack and before/after proof); alpha for the sidebar fix (smallest passing step, to compute); the final failing-site list (the 14-site scan was a heuristic); whether any hotsite-tree site is a real failure (recorded, not fixed, and put to the user); lint behaviour on the new folder.

### Story 6b — `catalog-coverage` check (the catalog cannot go stale) ✅ Done
**Agent:** frontend-ts
**Complexity:** S
**Docs to load:** `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors; `packages/architecture-check/src/detectors/lock-catalog-coverage.ts` and `english-names.ts` as detector precedents; Story 6 entry format (`apps/web/design-system/catalog/catalog-entry.ts`).
**Dependencies:** TD78-S06
**Pattern:** detector with a ratchet baseline and a base-revision change check — force: the catalog is hand-written, so without a mechanical check it goes stale the way the prototypes did.

**Description:** Add a `catalog-coverage` detector to `packages/architecture-check`. Scope: every non-spec `apps/web/shared/components/ui/*.tsx` and `apps/web/shared/components/hotsite/*.tsx`. (1) Each has a catalog entry (its path in some `entries/*.entry.ts` `codePaths`, read from the AST of the already-registered `apps/web` project), is in the baseline, or has an exact-path exemption in `architecture-policy.json` `exceptions[]` (`rule: 'catalog-coverage'`, rationale, owner, review date, never a wildcard). (2) An entry whose `codePath` is gone fails. (3) The baseline lists today's 47 uncatalogued components (39 `ui/`, 8 `hotsite/`); a listed path that is now catalogued or gone fails, so it can only shrink. (4) Change check against the base revision, which the CLI derives itself as `git merge-base HEAD origin/main` (no env var, no hook change): a covered file changed in the diff without its `.entry.ts` or `.stories.tsx` in the same diff fails, and a path added to the baseline versus the base revision fails (the PR that introduces the baseline file is allowed). If the base cannot be resolved: locally a loud "change check skipped" line, with `CI` set a finding (fail closed, never a silent skip on a shallow clone). No escape hatch: an edit that changes nothing an entry describes touches the entry or stories file. Stories 7 to 10 each delete their components' rows from the baseline; Story 20 closes it.

**Prototype references:** none.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- Create `packages/architecture-check/src/detectors/catalog-coverage.ts` and `catalog-coverage.spec.ts`.
- Modify `packages/architecture-check/src/index.ts` (export) and `src/cli.ts` (read the baseline, derive the base revision, call the detector with the `apps/web` project and `repositoryFiles`).
- Create (explicit yes, given at discovery) `packages/architecture-check/catalog-coverage-baseline.json`: one path per line, so Stories 7 to 10 merge cleanly in parallel.
- Modify (explicit yes, given at discovery) `.github/workflows/pr-quality.yml`: `fetch-depth: 0` on the `architecture-check` job only.
- Modify (explicit yes, given at discovery) `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors (one line), `docs/GITHUB_WORKFLOWS_GUIDELINES.md` (detector table row), `docs/DESIGN_SYSTEM.md` (the update-rule table, the governance bullet "Changing a primitive" and the open-items table; each says "Story 6b will enforce it / review until then").
- Verify only: `packages/architecture-check/architecture-policy.json` (no exemption planned), `apps/web/design-system/catalog/catalog-entry.spec.ts` (its "path exists" rule overlaps the detector's on purpose: it runs only in the web CI job, the detector on every push).

**Acceptance criteria — product:**
- [ ] CI fails when a new `ui/` or `hotsite/` component has no catalog entry, or a covered component changes without its entry, and does not fail on today's baseline.
**Acceptance criteria — technical:**
- Unit (`catalog-coverage.spec.ts`, permanent positive and negative fixtures, scanned-target count):
  - [ ] An uncatalogued component outside the baseline fails with file, line and remediation; a catalogued one passes and is counted.
  - [ ] One entry listing several files (the dialog family) covers all of them.
  - [ ] An entry whose `codePath` is gone fails; an entry with no readable `codePaths` array fails (never skipped).
  - [ ] A baselined path that is now catalogued or gone fails; an uncatalogued path not in the baseline fails.
  - [ ] A path added to the baseline versus the base revision fails; the PR that introduces the baseline file passes.
  - [ ] A covered `ui/*.tsx` in the diff with no `.entry.ts` or `.stories.tsx` in it fails; with one it passes; a spec-only or uncovered change is not flagged.
  - [ ] Base unresolvable: no `CI` gives the "skipped" line and no finding; with `CI` set it is a finding.
  - [ ] An exemption with an empty field, a wildcard, a path matching nothing, or a catalogued path fails; `.spec.tsx` and the hotsite `.ts` helpers are not targets.
- Integration (CLI, run in `/pre-pr`): on `main` plus the baseline `pnpm architecture-check` exits 0 and prints `catalog-coverage: scanned N target(s)`; editing a covered component on a scratch branch without its entry fails it.
- E2E: none. Tenant isolation: not applicable.
- [ ] Runs inside the `ci:fast` time budget: `pnpm architecture-check` time before and after, in the PR body.
- [ ] Live check: the PR's own `pr-quality` run shows the `architecture-check` job passing with `fetch-depth: 0` and the change check active.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

**Resolved during story-discovery (2026-12-24):**
- **Pattern:** detector with a ratchet baseline and a base-revision change check — force: a hand-written catalog goes stale unless a mechanical check fails the build.
- **Decisions:** 1. Change check compares with the base revision via git, as this story's criterion says (user; the reviewer agreed; a content digest was rejected because a re-stamp passes with the entry untouched, and a coverage-only check leaves non-rendering changes and baseline growth to review). 2. No escape hatch for a no-visible-change edit: touch the entry or stories file (user, by choosing the recommended option). 3. The CLI derives the base itself, with no env var or hook change; unresolvable base fails closed in CI (author). 4. The baseline is a separate one-path-per-line JSON file, not 47 `exceptions[]` rows (evidence: temporary debt, parallel merges). 5. Detector over a Vitest rule: it runs on every push, including docs-only (evidence: `.githooks/pre-push`). 6. The explicit yes for the baseline JSON, `pr-quality.yml` and the four docs was given at discovery.
- **Design review:** pure function `checkCatalogCoverage(webProject, repositoryFiles, policy)`, file system and git injected, composed in `cli.ts`; second adapter is the fixture project. Likely next changes: a new covered folder is one scope constant and a fixture; Stories 7 to 10 only delete baseline lines. Not a hot path.
- **Out of scope / Non-goals:** catalog entries for baselined components (Stories 7 to 12), a visual comparison, a new CI job, changes to `catalog-entry.spec.ts`, closing the baseline (Story 20).
- **Independent review:** Codex, 1 round, `VERDICT: BLOCKED_NEEDS_DECISION` (0 Critical, 2 Important, both accepted: the digest option did not meet the criterion, and a working-tree baseline cannot prove it never grew). The reviewer reported its own claim-by-claim check as not exhaustive; no second round ran because the user confirmed the recommendation. The review script rejected the id `TD78-S06b` (its TD pattern has no letter suffix), so it was dispatched as `TD78`.
- **Not verified:** `codePaths` parsing across all four entries (read, not run); the baseline run time; `git merge-base HEAD origin/main` on the PR merge ref in the real `pr-quality` job.

### Story 7 — Catalog: form controls ✅ Done
**Agent:** frontend-ts
**Complexity:** L (raised from M at discovery, 2026-12-25: 14 entries, two new row components, a token migration of seven primitives, one invalid-look mechanism and a gray-50 sweep)
**Docs to load:** `docs/DESIGN_SYSTEM.md` (§ 9, § 11, § 12, § 14, § 15); Story 6 entry format (`apps/web/design-system/catalog/catalog-entry.ts`, `entries/button.entry.ts` and `button.stories.tsx` as the sibling); `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, § Reuse the repo's UI primitives, § A form's error or success message lives in the action pane.
**Dependencies:** TD78-S06, TD78-S06a (both Done); S6b's `catalog-coverage` check and baseline (Done).
**Pattern:** state-matrix catalog entry (one entry per component, `Components/<Name>` stories), plus one composed `ui/` pattern for the labelled option row (`CheckboxField`, `RadioField`; precedent `ui/switch-field.tsx`).

**Description:** Catalog `ui/input`, `textarea`, `native-select`, `select`, `checkbox`, `radio`, `switch-field`, `number-input`, `label`, `field-feedback`, `file-input` and `file-dropzone`, and the two new row components `CheckboxField` and `RadioField`: default, hover, focus, filled, invalid, disabled, with unit and prefix variants where they exist, from the real components, with generated HTML. Defects found are fixed in the same story: the seven raw-palette primitives move to semantic tokens (user decision, as S6 did for its pilots), the neutral-panel token is added and swept, the invalid look becomes one mechanism, `NumberInput` loses its computed inline padding, and the forced-colors focus and file-dropzone focus defects are fixed.

**Prototype references:** `journeys/manager/prototypes/configuracoes/`, `equipe/`, `resources/` (shipped, frozen history: the code wins, no acceptance criterion is derived from them).
**New migration / i18n keys / env vars / feature flags:** none. Story sample copy is pt-BR text inside stories (as S6). One new design token `--surface-panel`.
**Files to create/modify:**
- Create `apps/web/shared/components/ui/checkbox-field.tsx` and `radio-field.tsx` (+ `.spec.tsx` each): a native `<label>` row (mark, label text, optional hint, optional trailing count, hover fill; `srOnlyLabel` mode renders a ≥24×24 px label target around a bare mark). Forward `ref`, `name`, `value`, `checked`, `disabled`, `data-testid` and events to the native input.
- Create in `apps/web/design-system/catalog/entries/` (`.entry.ts` + `.stories.tsx` each, 28 files): `input`, `textarea`, `native-select`, `select`, `checkbox`, `checkbox-field`, `radio`, `radio-field`, `switch-field`, `number-input`, `label`, `field-feedback`, `file-input`, `file-dropzone`. `Select` also has an open story (`defaultOpen`).
- Generated: `design-system/catalog/<entry>/*.html` and `catalog.manifest.json` (`pnpm design-system:catalog-html`), `design-system/css/prototype.css` (`pnpm design-system:css`), `design-system/tokens/*` (`pnpm design-system:tokens`).
- Modify `apps/web/shared/components/ui/`: `input`, `textarea`, `native-select`, `select`, `checkbox`, `radio`, `switch-field`, `number-input`, `label`, `field-feedback`, `file-dropzone` (+ their specs). Raw palette to tokens; `outline-none` to `outline-hidden` on Input, Textarea, NativeSelect and the Select trigger (and the SelectItem highlight, if the browser run proves it); `aria-invalid` drives `border-destructive bg-destructive-tint ring-1 ring-destructive` on Input, Textarea, NativeSelect, the Select trigger and FileDropzone `invalid`; `FIELD_INVALID_CLASS` stays, on the same tokens, only for a target that cannot carry `aria-invalid` (a popover trigger button, a card label); `NumberInput` becomes a bordered flex wrapper with an in-flow unit (no inline `style`): its `className` styles the field surface (the wrapper), `wrapperClassName` stays width and placement; `FileDropzone` card gets a `focus-within` ring with `outline-hidden`.
- Modify `apps/web/app/globals.css`: `--surface-panel` equal to gray-50 exactly, with its `@theme inline` alias; modify `design-system/tokens/token-pairs.ts` and `contrast.spec.ts` (non-text pairs: field edge, switch on/off track, invalid edge and tint, the panel token; the sweeps stay green).
- Modify the catalog harness: `catalog/catalog.spec.tsx`; `catalog/html/render-catalog.tsx` (strip the Radix popper wrapper's positioning `style` at capture, next to the existing `pointer-events` and focus-guard strips) and `html/generate-catalog-html.spec.tsx` (open Select is captured, no `style="` anywhere, a non-Radix `style` still fails); `catalog/browser/catalog.pw.ts`.
- Modify call sites: every `Checkbox` and `Radio` site with the standard row shape moves to `CheckboxField`/`RadioField` (15 and 11 sites; `features/booking/components/dashboard/FilterCheckboxOption.tsx` becomes a thin wrapper or is removed; `SchedulingExceptionRow.tsx` uses `srOnlyLabel`; a site with nested rich content, or in the hotsite tree (`TrialSignupForm.tsx`), moves only if the threshold-0 one-off shows no change, else keeps the bare control with the reason recorded in the PR body); every `FIELD_INVALID_CLASS` caller on one of the five controls drops the class and sets `aria-invalid` (about 25 files and their specs: `GuestContactForm`, `PolicyNumberField`, `AddressTextField`, `PersonalInfoStep`, `ContactInfoFields`, `IntakeQuestionField`, `SubmitInfoForm`, `IntakeAttendeesList`, `lead-form-field-binding`, `LeadFormSortableQuestion`, and the rest from `grep -rl FIELD_INVALID_CLASS`); `OperatorDateField.tsx` and `NewRecurringScheduleDateField.tsx` keep the (tokenised) class on the trigger button; `NewBookingServiceCard.tsx` takes its invalid cue from the `CheckboxField` row; all 18 `NumberInput` callers are audited (their `className` border, background, padding and `focus:` overrides move to the wrapper and use `focus-within:`, or are deleted when they only repeat the default look; `ServicePriceDurationFields.tsx` is the prefix case); every `bg-gray-50` site (47 occurrences, 37 files) is classified by role and migrated: page background to `bg-surface-app`, panel fill to `bg-surface-panel`, hover and disabled state recorded one by one (the table of file, role and token goes in the PR body); `LoyaltyPage.spec.tsx` and `BookingCard.spec.tsx` class assertions follow. `bg-slate-50` elsewhere (18 occurrences) is reported, not changed.
- Modify (explicit yes given at discovery, 2026-12-25) `packages/architecture-check/catalog-coverage-baseline.json` (delete the 12 rows; the new row components get entries, so nothing is added).
- Docs (explicit yes given at discovery): `docs/DESIGN_SYSTEM.md` (§14: the neutral-panel row resolved, the baseline row; §15: row components, invalid mechanism, `--surface-panel`), `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives, `docs/TESTING_STRATEGY.md` (the new local browser checks, if added).
- Verify only: `features/booking/components/public/AvailabilityAlertPickers.tsx` (Select) and `features/billing/components/public/TrialSignupForm.tsx` (Checkbox) (hotsite tree), `shared/components/hotsite/**` (own `BRANDED_FIELD_INVALID_CLASS`, untouched), `shared/lib/design-tokens/hotsite-token-isolation.spec.ts`, `globals-css-tokens.spec.ts`, `catalog-entry.spec.ts` (globs entries; no change).

**Acceptance criteria — product:**
- [ ] Every listed control and both row components have an entry with all their states, usage guidance and the matching generated HTML classes (the open Select included).
- [ ] The seven primitives draw no raw palette class; every visible shift is listed in its entry `deviations`.
- [ ] One invalid look: border, tint and ring on the destructive tokens, driven by `aria-invalid`; the forced-colors focus and file-dropzone keyboard focus are visible.
- [ ] Checkbox and radio rows are a labelled target of at least 24 px by design; the 16 px mark does not change.
**Acceptance criteria — technical:**
- Unit (Vitest):
  - [ ] `catalog/catalog.spec.tsx`: every one of the 12 controls and both row components is covered by an entry's `codePaths`; every story renders and passes jest-axe (generic block); a story exists for each state named in its entry (Input/Textarea/NativeSelect/Select: default, filled, invalid, disabled; NumberInput: suffix and prefix; Checkbox/Radio and their rows: unchecked, checked, disabled, grouped; SwitchField: off, on, hint, disabled; FieldFeedback: message and empty; FileDropzone: empty, preview and hint, invalid); `NumberInput` `unitPosition` values equal the source union (negative control as `cvaKeys`); the open Select story renders a `listbox` with its options; the 12 files and the 2 new ones contain no raw palette class (extend `files`, the existing negative control stays).
  - [ ] `html/generate-catalog-html.spec.tsx`: committed HTML equals generated, three runs byte-identical, the open Select HTML keeps its options and has no `style="`, a stray non-Radix `style="color:red"` still fails, every class resolves in the compiled stylesheet.
  - [ ] `tokens/contrast.spec.ts` and `css/css.spec.ts`: the field edge, switch on/off track against thumb and row, invalid edge and tint meet 3:1 (text 4.5:1); `--surface-panel` equals gray-50 and the compiled sheet maps it; committed `prototype.css` equals regenerated.
  - [ ] `checkbox-field.spec.tsx` and `radio-field.spec.tsx`: a click on the label text and on the padding toggles once; disabled blocks it; hint and trailing count stay out of the accessible name; ref, `data-testid`, `name` and `value` reach the input; `srOnlyLabel` renders one label of at least `size-6` and no nested interactive element; axe clean.
  - [ ] Modified primitive specs: Input, Textarea, NativeSelect, Select trigger carry `outline-hidden` and the unified `aria-[invalid=true]` classes (fails if reverted); FileDropzone `invalid` and `focus-within` classes; NumberInput: no `style` attribute, prefix and suffix, `aria-describedby` to the unit, `className` on the wrapper, invalid and disabled through the wrapper, a long unit; SwitchField on tokens; Checkbox, Radio, Label, FieldFeedback on tokens.
  - [ ] Invalid mechanism: a scan spec fails an import of `FIELD_INVALID_CLASS` outside a reviewed list (the two date-picker buttons, FileDropzone if it still needs it); the five controls show the cue only through `aria-invalid`; `NewBookingServiceCard.spec.tsx` (unavailable card) and the two date-field specs assert the visible cue and the error association, then clear it.
  - [ ] `SchedulingExceptionRow.spec.tsx`: the checkbox sits in a label target of at least 24 px, toggles on a click of the wrapper and does not activate the card link.
  - [ ] The call-site specs of every migrated caller still pass (`ServicePriceDurationFields`, the `FIELD_INVALID_CLASS` specs listed above, `LoyaltyPage.spec.tsx:217`, `BookingCard.spec.tsx:209`), with class assertions updated to the tokens.
- Integration: none (no backend). Tenant isolation: not applicable, no tenant data.
- Browser (`catalog.pw.ts`, local, run before the PR; CI does not enforce it):
  - [ ] Every new story at 390 and 1280: axe with `color-contrast`, tab order, focus indicator in normal and forced colors, target size, reduced motion; reflow at 320 and 640 (the generic blocks cover new stories).
  - [ ] `Select`: Enter or ArrowDown opens, ArrowDown moves, Enter selects, Escape closes and focus returns to the trigger; the highlighted option has an indicator in forced colors.
  - [ ] `FileDropzone`: keyboard focus draws a visible indicator on the card, also in forced colors; its target is measured on the card, not the clipped input.
  - [ ] `CheckboxField`/`RadioField`: a click on the padding and the text changes state once; rendered row at least 24 px at 390; a radio group moves with the arrow keys and leaves with Tab; `SchedulingExceptionRow` measured on the rendered feature (its local E2E stack screen), recorded in the PR body.
  - [ ] `SwitchField`: Space and Enter toggle `aria-checked`; a disabled one is not focusable. Pointer modes: the hover check becomes a table (Button, SwitchField, FileDropzone).
- E2E: none; no production journey changes. One-off, nothing committed: [ ] threshold-0 before/after on the local E2E stack, method and result in the PR body: a `NumberInput` prefix field (service price) and a suffix field (duration), the agenda filter menu rows, an invalid field, the trial-signup terms checkbox, the availability-alert select, one customer account page that carries a migrated gray-50 (the swap is pixel-identical).
- [ ] Hotsite unchanged: no file of the hotsite tree changes unless its one-off shows no difference; `hotsite-token-isolation.spec.ts` and `globals-css-tokens.spec.ts` pass.
- [ ] `pnpm architecture-check` exits 0, prints the `catalog-coverage` count and the baseline holds 35 rows; coverage ≥80% on changed code; `tsc --noEmit`, lint and `pnpm dep-cruise` clean.

**Resolved during story-discovery (2026-12-25):**
- **Pattern:** state-matrix catalog entries, plus one composed `ui/` pattern for the option row — force: the controls' states are enumerated once from the real components and checked mechanically, and the row is promoted because at least seven files hand-roll the same label row and five override the mark's look (`FilterCheckboxOption.tsx:29`), past the three-copies rule (`docs/DESIGN_SYSTEM.md` § 6).
- **Decisions:** 1. Migrate the seven raw-palette primitives to tokens now, overriding the TD's "no production visual change" line as S6 did (user). 2. New `--surface-panel` token equal to gray-50 and a role-classified sweep of the 37 gray-50 files, customer-account routes included (pixel-identical by construction, none in the hotsite tree); slate-50 reported, not changed (user, recommended; the classification refined after review). 3. The checkbox and radio mark stays 16 px (user: the size is right); the labelled row becomes the target through `CheckboxField` and `RadioField`, migrated in this PR (user); no spacing exception. 4. `NumberInput` is restructured to an in-flow unit, no inline style, no allow-list (user); callers' `className` audited. 5. The Radix Select popper wrapper's positioning style is stripped at capture so the open Select has HTML (author, recommended and accepted; fallback closed-only HTML goes back to the user if infeasible). 6. One invalid look, border + tint + ring on tokens, driven by `aria-invalid` (user); `FIELD_INVALID_CLASS` stays tokenised for targets that cannot carry `aria-invalid` (reviewer-accepted: `aria-invalid` is not valid on a button, and a card label cannot carry it). 7. Fourteen entries; `FileInput` has its own entry (evidence: standalone use in `GalleryImageManager.tsx`; reviewer-accepted). 8. `outline-none` to `outline-hidden` on the four fields and a dropzone `focus-within` ring, fixed in-story as defects (evidence: `docs/DESIGN_SYSTEM.md` § 12). 9. Docs, baseline JSON edit and the catalog harness changes are covered by the yes given at discovery.
- **Design review:** `CheckboxField`/`RadioField` compose the native `Checkbox`/`Radio` (candidates: extend `Checkbox` with label props, reuse `ChoiceCard`/`PillSelect`: rejected, those are button or group semantics, `ui/choice-card.tsx:10`, `ui/pill-select.tsx:46`); no I/O, so no port. Likely next changes: a new row variant is one prop on the row component; a new invalid carrier is one entry in the reviewed list. Not a hot path.
- **Out of scope / Non-goals:** the other `ui/` components (Stories 8 to 10), the branded hotsite controls, slate-50 migration, dark mode, a committed visual harness, any CI job for the browser checks.
- **Independent review:** Codex, 2 rounds (round 1 `BLOCKED_NEEDS_DECISION`, partial by its own report; round 2 on the user's changes `CHANGES_REQUESTED`, 0 Critical, 5 Important, all re-verified in the code and accepted: the date-picker buttons and service card, the NumberInput caller classes, the bare scheduling-exception checkbox, the gray-50 role classification, a single consistent contract). No round 3; both reviews were partial and nothing was run.
- **Not verified:** the browser checks were not run (every predicted defect is a prediction: forced-colors focus, dropzone focus, switch track contrast); Radix open-Select serialisation in jsdom and whether the strip is narrow enough; whether `aria-[invalid=true]` and `[appearance:textfield]` classes resolve in `classesInStylesheet`; whether any existing E2E walks the scheduling-exception screen; whether `TrialSignupForm` and `AvailabilityAlertPickers` render in the tenant hotsite at runtime; `AGENT_PATTERNS.md`, `ENGINEERING_RULES_SHARED.md`, `CODE_STANDARDS.md` and `DEFINITION_OF_DONE.md` were read by section only (backend-oriented).

### Story 8 — Catalog: display primitives ✅ Done
**Agent:** frontend-ts
**Complexity:** L (raised from M at discovery, 2026-12-26: 16 entries, a token family for every raw palette colour, Badge convergence over about ten call sites, five predicted accessibility fixes)
**Docs to load:** `docs/DESIGN_SYSTEM.md` (§ 6, § 9, § 11, § 14, § 15); Story 7's entry format (`apps/web/design-system/catalog/entries/switch-field.entry.ts` and `.stories.tsx` as the sibling, `dialog-family.entry.ts` for an entry that covers several exports); `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, § Reuse the repo's UI primitives.
**Dependencies:** TD78-S06, TD78-S06a, TD78-S06b, TD78-S07 (all Done). `WeekDayRow` renders `TimePicker` (Story 9's component): stories use the real one, no Story 9 entry is needed.
**Pattern:** state-matrix catalog entry (one entry per component, `Components/<Name>` stories), as Story 7.

**Description:** Catalog `ui/badge`, `card`, `section-card`, `notice`, `empty-state`, `avatar`, `initials-avatar`, `list-card`, `labeled-section`, `section-label`, `page-header`, `filter-chip`, `choice-card`, `drag-handle`, `floating-create-button` and `week-day-row`: 16 entries (sub-exports such as `CardHeader`, `AvatarFallback`, `ListCardRows` live in the main component's entry), from the real components, with generated HTML. Defects found are fixed in the same story: every raw palette class of the 13 primitives that have one moves to a token, `Badge` stops being bypassed, and the accessibility defects the browser check proves are fixed.

**Prototype references:** list and detail screens across `journeys/manager/prototypes/` and `journeys/staff/prototypes/` (shipped, frozen history: the code wins, no acceptance criterion is derived from them).
**New migration / i18n keys / env vars / feature flags:** none. Story sample copy is pt-BR text inside stories. New design tokens in `app/globals.css` (see decisions).
**Files to create/modify:**
- Create in `apps/web/design-system/catalog/entries/` (`.entry.ts` + `.stories.tsx` each, 32 files): `badge`, `card`, `section-card`, `notice`, `empty-state`, `avatar`, `initials-avatar`, `list-card`, `labeled-section`, `section-label`, `page-header`, `filter-chip`, `choice-card`, `drag-handle`, `floating-create-button`, `week-day-row`.
- Generated: `design-system/catalog/<entry>/*.html`, `catalog.manifest.json` (`pnpm design-system:catalog-html`), `design-system/css/prototype.css` (`pnpm design-system:css`), `design-system/tokens/*` (`pnpm design-system:tokens`).
- Modify `apps/web/shared/components/ui/`: `badge`, `notice`, `empty-state`, `initials-avatar`, `week-day-row`, `section-label`, `page-header`, `section-card`, `list-card`, `filter-chip`, `choice-card`, `drag-handle`, `floating-create-button` (+ their specs): raw palette to tokens; `Badge` gains a `teal` tone and bordered-tint variants; `DragHandle` and `WeekDayRow` fixes if the browser check proves them (24 px target; `WeekDayRow` uses `CheckboxField` and `Button variant="link"`). Verify only: `card`, `avatar`, `labeled-section` (no palette; no spec exists for `card` and `avatar`, none is required unless they change).
- Modify `apps/web/app/globals.css` (+ `@theme inline` aliases) and the generated tokens: new tokens, each equal to today's palette step (pixel-identical by construction), named by role where a role exists (`info`, `warning`, booking status) and neutrally where categorical (avatar tones). Modify `design-system/catalog/foundations/colour.ts` entry rows (a token with no role fails `colour.spec.ts`), `design-system/tokens/token-pairs.ts` and `contrast.spec.ts` (its token list at line 63 is a closed list: add the new tokens and a negative control that uses one).
- Modify call sites that pass their own colour to `Badge` (re-grep every `<Badge`, multi-line, before starting): `BookingCard.tsx` (status and `typeBadgeClass`), `BookingDetailPage.tsx`, `CustomerTopbar.tsx`, `SchedulingExceptionRow.tsx` (status and type chip, line 63), `BookingListItem.tsx` (a `span` today, becomes `Badge`), `RecurringScheduleCard.tsx` (teal), `ServiceCard.tsx` (three bordered chips and the active/inactive chip, line 81), `PreviewSelectionWrapper.tsx` (`bg-blue-600 text-white`), with their specs. Delete `BOOKING_STATUS_CLASSES` in `features/booking/model/booking-status.ts`; replace the equality pin in `booking-status.spec.ts` with independent status-to-tone expectations. `SCHEDULE_BOOKING_TIMELINE_CLASSES` (not a Badge) stays.
- Modify the harness: `catalog/catalog.spec.tsx` (state map, Badge tone list against the cva keys, `AVATAR_TONES` keys, raw-palette guard `files`), `browser/catalog.pw.ts` (mobile-only set; hover table rows), create `browser/display-primitives.pw.ts` (sibling `form-controls.pw.ts`).
- Modify (explicit yes at discovery) `packages/architecture-check/catalog-coverage-baseline.json` (delete the 16 rows; 19 remain) and docs: `docs/DESIGN_SYSTEM.md` (§ 14 baseline, § 15 display primitives and the token rules), `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives, `docs/TESTING_STRATEGY.md` (the local browser checks).
- Verify only: `shared/lib/design-tokens/hotsite-token-isolation.spec.ts`, `globals-css-tokens.spec.ts`; the tenant hotsite tree imports none of the 16 (grep at discovery).

**Acceptance criteria — product:**
- [x] Every listed primitive has an entry with variants, states, usage guidance and the generated HTML classes; every visible shift is listed in its entry `deviations` with its reason.
- [x] The 13 primitives draw no raw palette class; `Badge` is no longer given its own colour by any call site.
- [x] Targets are at least 24 px (`DragHandle`, `WeekDayRow`'s closed checkbox and copy action); the mobile-only `FloatingCreateButton` is hidden from `lg` up.
- [x] The tenant hotsite is unchanged.
**Acceptance criteria — technical:**
- Unit (Vitest):
  - [x] `catalog/catalog.spec.tsx`: every entry's stories render and pass jest-axe; each state has a story (Badge: 4 variants, every tone incl. `teal`, 2 sizes, the bordered variants; Notice: 3 variants, title only, body only; EmptyState: with and without action; InitialsAvatar: 6 tones, null name, two-letter cut; ListCard: header and rows, no header, message, `ul`; SectionLabel: both tones and the 7 `as` elements; PageHeader: eyebrow, description, actions; FilterChip and ChoiceCard: selected, unselected, disabled; DragHandle: grip, disabled; WeekDayRow: open, closed, with copy action, 12h; Card; SectionCard: default and compact; LabeledSection; Avatar: fallback and sizes; FloatingCreateButton); Badge tones equal the cva keys and `AVATAR_TONES` its keys (negative controls); the 13 files draw no palette class (negative control).
  - [x] `html/generate-catalog-html.spec.tsx`: committed HTML equals generated, three runs identical, no `style="`, every class resolves in `prototype.css`.
  - [x] Token specs: each new token's value equals its intended palette step (a test per token); `contrast.spec.ts` sees a new token in the shared-UI sweep (negative control) and every text and surface pair is at least 4.5:1; `css.spec.ts`, `colour.spec.ts`, `globals-css-tokens.spec.ts`, `hotsite-token-isolation.spec.ts` pass.
  - [x] `badge.spec.tsx`: each tone and bordered variant composes with `border-0` correctly; `booking-status.spec.ts`: independent status-to-tone expectations (not a comparison with another map); `BookingListItem.spec.tsx`: status text, accessible name and unchanged size and spacing as a `Badge`.
  - [x] Modified primitives: `drag-handle.spec.tsx` (the 24 px class, fails if reverted), `week-day-row.spec.tsx` (uses `CheckboxField` and `Button`, closing disables both pickers, copy calls `onCopyToWeekdays`); call-site specs of every changed Badge consumer and of the ListCard, DragHandle and WeekDayRow importers still pass.
- Integration: none. Tenant isolation: not applicable, no backend or tenant data.
- Browser (`catalog.pw.ts`, `display-primitives.pw.ts`, local, run before the PR; CI does not enforce):
  - [x] Every new story at 390 and 1280: axe with `color-contrast`, tab order, focus indicator in normal and forced colors, target size, reduced motion, reflow at 320 and 640; hover and touch table rows for FilterChip and ChoiceCard.
  - [x] FilterChip and ChoiceCard toggle `aria-pressed` on click and Space/Enter; DragHandle target at least 24 px at both widths; WeekDayRow closing disables both pickers.
  - [x] FloatingCreateButton is visible just below `lg`, hidden at `lg` and at 1280; its link target at least 24 px.
- E2E: none; no production journey changes. One-off, nothing committed: [x] threshold-0 before and after on the local E2E stack, method and result in the PR body: a booking card and the booking detail, the customer topbar and bookings list, a service card, a ListCard page, settings working hours, a hotsite-editor drag row and the preview selection wrapper, and a public hotsite page.
- [x] `pnpm architecture-check` exits 0 and the baseline holds 19 rows; coverage at least 80% on changed code; `tsc --noEmit`, lint and `pnpm dep-cruise` clean.

**Resolved during story-discovery (2026-12-26):**
- **Pattern:** state-matrix catalog entries — force: the primitives' states are enumerated once from the real components and checked mechanically, and the baseline only shrinks.
- **Decisions:** 1. Every raw palette class of the 13 primitives moves to a token, including the hue maps (user, overriding the TD's "no production visual change" line as Story 7 did; the reviewer preferred catalog-only: reviewer disagrees, user decided). Design locked by the author: each new token equals today's palette step, so hues are pixel-identical; neutrals move to the existing tokens with small shifts listed in `deviations`; no shade convergence between Notice and Badge. 2. Badge is converged everywhere (user): the booking status call sites use `BOOKING_STATUS_TONE`, `BOOKING_STATUS_CLASSES` is deleted, a `teal` tone and bordered-tint variants are added, the four extra overrides the reviewer found (`SchedulingExceptionRow` type chip, `ServiceCard` active chip, `PreviewSelectionWrapper`, `BookingCard` type) are included (reviewer-accepted). 3. Complexity L; `FloatingCreateButton` is a mobile-only story (user). 4. `pnpm design-system:catalog:check` may be run locally without asking (user). 5. Entries are one per component, sub-exports in the main entry (author, as `dialog-family`). 6. The image-loaded `Avatar` state is not a story (Radix swaps in the image after a network load); stated in `usage`.
- **Design review:** no I/O, so no port; likely next changes: a new Badge tone is `badge.tsx` + its entry + one generated file; a new avatar tone is `initials-avatar.tsx` + entry + token. Not a hot path.
- **Out of scope / Non-goals:** Stories 9 to 12 components, the branded hotsite set, `SCHEDULE_BOOKING_TIMELINE_CLASSES`, slate-50 elsewhere, dark mode, a committed visual harness, a CI job for the browser checks.
- **Independent review:** Codex, 2 rounds (round 1 `BLOCKED_NEEDS_DECISION`, partial; round 2 on the delta `CHANGES_REQUESTED`, 0 Critical, 4 Important, all re-verified and accepted: the two extra Badge overrides, the closed token list in `contrast.spec.ts:63`, the exact value of each new token, the non-tautological status test); both reviews partial, nothing was run.
- **Not verified:** every predicted defect (the browser check was not run); the exact token names and values and their 4.5:1 pairs; pixel equivalence; whether `fixed` can be contained in a story frame; whether Radix `Avatar` serialises deterministically in the HTML generator; the full multi-line Badge inventory (re-grep first).

### Story 9 — Catalog: navigation, overlays and pickers ✅ Done
**Agent:** frontend-ts
**Complexity:** L (raised from M at discovery, 2026-12-26: 13 entries, six primitives to tokens, two new pure views, a capture strip for two data-driven pickers, open-overlay HTML)
**Docs to load:** `docs/DESIGN_SYSTEM.md` (§ 6, § 9, § 11, § 14, § 15); Story 8's entry format (`apps/web/design-system/catalog/entries/dialog-family.entry.ts` for an overlay entry, `select.entry.ts` for an open-list entry); `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, § Reuse the repo's UI primitives.
**Dependencies:** TD78-S06, TD78-S06a, TD78-S06b, TD78-S07, TD78-S08 (all Done).
**Pattern:** state-matrix catalog entry (one per component, `Components/<Name>` stories), as Story 8; plus a pure dashboard-only view for each of the two availability pickers.

**Description:** Catalog `ui/tabs` (underline, segmented), `pagination`, `popover`, `command`, `calendar`, `time-picker`, `pill-select`, `pill-multi-select`, `color-picker`, `font-picker`, `form-action-pane`, plus the booking `AvailabilityCarousel` and `SlotPicker` (`variant="dashboard"`): 13 entries, from the real components, with generated HTML. The two pickers fetch their own data and set inline styles, so each gets a new dashboard-only pure view (classes, no fetch, no clock) that the existing component renders for `variant="dashboard"`. `journeys/shared/reschedule-picker.css` is superseded by these entries and stays untouched until Story 20 deletes it. Defects found are fixed in the same story.

**Prototype references:** `journeys/shared/reschedule-picker.css` (linked by 13 shipped prototype files; frozen history: the code wins, no acceptance criterion is derived from them).
**New migration / i18n keys / env vars / feature flags:** none. Story sample copy is pt-BR text inside stories. No new design token anticipated; if one is needed it equals today's palette step (as Story 8).
**Files to create/modify:**
- Create in `apps/web/design-system/catalog/entries/` (`.entry.ts` + `.stories.tsx` each, 26 files): `tabs`, `pagination`, `popover`, `command`, `calendar`, `time-picker`, `pill-select`, `pill-multi-select`, `color-picker`, `font-picker`, `form-action-pane`, `availability-carousel`, `slot-picker`.
- Create `apps/web/features/booking/components/public/AvailabilityCarouselView.tsx` and `SlotPickerView.tsx` (+ `.spec.tsx` each): dashboard-only, pure, classes only (`rounded-xl`, `border-blue-200 bg-white text-blue-700`, selected `border-blue-600 bg-blue-600 text-white`, shadows as arbitrary classes; values equal today's), no `style`, no `--ba-*`, no fetch, no clock; props carry days or slots, selection, state (loading, error, empty, fully booked) and callbacks.
- Modify `AvailabilityCarousel.tsx` and `SlotPicker.tsx`: keep fetch, clock and the hotsite branch **byte for byte**; render the new view when `variant === 'dashboard'`. Their container specs stay as they are.
- Modify `apps/web/shared/components/ui/{tabs,pagination,popover,command,time-picker,font-picker}.tsx` (+ specs): raw palette to the existing semantic tokens (35 classes by count; visible shifts in `deviations`); `outline-none` to `outline-hidden` on tabs triggers and content, popover content, command input and item, font-picker trigger, colour-picker input. Modify `calendar`, `pill-select`, `pill-multi-select`, `color-picker`, `form-action-pane` only where the browser check proves a defect (predicted, unproven: `Pagination` disabled link still navigates; `PillSelect` has one tab stop per radio and no arrow keys, fix = roving tabindex and arrows with role, `data-testid`, `data-value` and `aria-checked` unchanged; target sizes).
- Modify the harness: `catalog/catalog.spec.tsx` (state map; raw-palette `files` + the 11; folder per entry), `catalog/html/render-catalog.tsx` (open popover, command, calendar capture; a narrow strip of data-driven values scoped **by component and element**: swatch `background-color` on the colour-picker trigger, `font-family` on the font-picker trigger value and each option, react-colorful gradient and pointer styles; any other `style` still fails) and `html/generate-catalog-html.spec.tsx`, `catalog/browser/catalog.pw.ts` (`OPEN_OVERLAY_STORIES`, mobile-only set), create `catalog/browser/navigation-overlays.pw.ts` (sibling `display-primitives.pw.ts`).
- Generated: `design-system/catalog/<entry>/*.html`, `catalog.manifest.json` (`pnpm design-system:catalog-html`), `design-system/css/prototype.css` (`pnpm design-system:css`), `design-system/tokens/*` (`pnpm design-system:tokens`).
- Modify (explicit yes at discovery) `packages/architecture-check/catalog-coverage-baseline.json` (delete the 11 rows; 8 remain) and docs: `docs/DESIGN_SYSTEM.md` (§ 14 baseline, § 15 "Navigation, overlays and pickers" with the rules that came out of it), `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives, `docs/TESTING_STRATEGY.md` (the local browser checks).
- Modify (explicit yes at discovery) this TD's Story 20 file list: delete `journeys/shared/reschedule-picker.css` once its frozen prototype consumers are reconciled (the 13 files under `minha-conta/15*`, `agenda/05*`, `scheduling-exceptions/01e-reagendar.html`).
- Verify only: `journeys/shared/reschedule-picker.css`; `shared/lib/design-tokens/hotsite-token-isolation.spec.ts`, `globals-css-tokens.spec.ts`; the importers of the changed primitives (`LoyaltyPage.tsx`, `NewReservationMenu.tsx`, `AvailabilityAlertPickers.tsx`, `ScheduleDateTimeRangeSheet.tsx`, `NewRecurringScheduleDateField.tsx`, `LeadFormDateRangeControl.tsx`, `OperatorDateField.tsx`, `NewMenu.tsx`, `RecurringScheduleFields.tsx`, `LeadFormSubmissionsList.tsx`, `PlatformAccountsPage.tsx`; grep their specs for a palette class assertion); `CustomerTabNav` does not import `ui/tabs`.

**Acceptance criteria — product:**
- [ ] Every listed component has an entry with variants, states (open and closed for overlays), usage guidance and the generated HTML classes; every visible shift is in its entry `deviations` with its reason; the colour and font entries state that their swatch colour and font faces are data-driven and stripped from the HTML.
- [ ] The six primitives draw no raw palette class; no focusable control in scope relies on `outline-none` alone.
- [ ] The dashboard carousel and slot list look exactly as before (classes equal today's inline values); the tenant hotsite is unchanged (its branch is untouched).
- [ ] A defect the browser check proves is fixed in the same story and listed in the entry.
**Acceptance criteria — technical:**
- Unit (Vitest):
  - [ ] `catalog/catalog.spec.tsx`: every story renders and passes jest-axe; a story per state (Tabs: underline, segmented, disabled trigger; Pagination: first, middle with two ellipses, last, single page renders nothing, link mode and button mode; Popover, FontPicker, ColorPicker: closed and open; Command: items, filtered, empty; Calendar: single, range, disabled days, `today` and `defaultMonth` pinned by props; TimePicker: 24h, 12h, disabled; PillSelect and PillMultiSelect: unselected, selected, disabled, selected and disabled, invalid; FormActionPane: default, submitting, error feedback; carousel: days with month marker, selected, unavailable, fully booked, loading, load error; slots: list, selected, notice dot, empty, loading, load error); the 11 `ui/` files draw no raw palette class (negative control stays); every entry's `htmlEquivalent` has a folder and no folder lacks an entry.
  - [ ] `html/generate-catalog-html.spec.tsx`: committed HTML equals generated, three runs identical, no `style="` and no hex, every class resolves in `prototype.css`; the open popover, command and calendar keep their content; the capture strip removes each allowed property only on its own component's element (colour-picker swatch, font-picker trigger and option, react-colorful), and a negative control proves the same property on an unrelated element, a mixed declaration and an unrelated style still fail.
  - [ ] `AvailabilityCarouselView.spec.tsx` and `SlotPickerView.spec.tsx`: every state renders; no `style` attribute; no `--ba-` string; axe clean. `AvailabilityCarousel.spec.tsx` and `SlotPicker.spec.tsx` unchanged and green, plus one case each that `variant="hotsite"` still renders the exact inline style values of today (default and selected day, default and selected slot, the amber empty box) and `variant="dashboard"` renders the view.
  - [ ] Modified primitive specs: `tabs.spec.tsx` (tokens, `outline-hidden`; fails if reverted), `pagination.spec.tsx`, `popover.spec.tsx`, `command.spec.tsx`, `time-picker.spec.tsx`, `font-picker.spec.tsx`; if fixed, `pagination.spec.tsx` (a disabled control does not navigate) and `pill-select.spec.tsx` (single tab stop, arrows skip a disabled option, controlled value follows, role and `data-*` unchanged); call-site specs of every importer still pass.
  - [ ] `tokens/contrast.spec.ts` still passes with the six files on tokens (text and surface pairs at least 4.5:1); `css.spec.ts`, `globals-css-tokens.spec.ts`, `hotsite-token-isolation.spec.ts` pass; a new token (if any) has a test pinning its value to its palette step.
- Integration: none. Tenant isolation: not applicable, no backend or tenant data.
- Browser (`catalog.pw.ts`, `navigation-overlays.pw.ts`, local, run before the PR; CI does not enforce):
  - [ ] Every new story at 390 and 1280: axe with `color-contrast`, tab order, focus indicator in normal and forced colors, target size, reduced motion, reflow at 320 and 640; open-overlay stories in `OPEN_OVERLAY_STORIES`.
  - [ ] Popover, FontPicker, ColorPicker: Enter or Space opens, Escape closes and focus returns to the trigger; Command: ArrowDown and ArrowUp move the highlight with an indicator in forced colors, typing filters, Enter selects; Calendar: arrows move the focused day, Enter selects, PageUp and PageDown change month, day target at least 24 px; Tabs: arrows and Home and End move and activate, a disabled trigger is skipped; Pagination: Enter on a disabled control changes nothing; PillSelect: one tab stop and arrow keys; PillMultiSelect: Space toggles `aria-pressed`; carousel: day buttons reachable by Tab, chevrons shown from 640 and at least 24 px.
- E2E: none new; no production journey changes. Run locally, verify-only, the specs that walk the pickers: `guest-booking`, `authenticated-booking`, `booking-window`, `booking-chosen-resource`, `my-account-reschedule`, `staff-new-booking`, `staff-booking-lifecycle`, `availability-alert`, `hotsite-editor`, `scheduling-exceptions`. One-off, nothing committed: [ ] threshold-0 before and after on the local E2E stack, same fixture data and the same steps to reach each state, at 390 and 1280, method and result in the PR body: hotsite date strip (default, selected, unavailable, month marker) and slot list (default, selected, empty, error); availability-alert pickers (popover, calendar, time-picker, select); staff reschedule page (dashboard variant); customer loyalty tabs; one paginated list.
- [ ] `pnpm architecture-check` exits 0 and the baseline holds 8 rows; coverage at least 80% on changed code; `tsc --noEmit`, lint and `pnpm dep-cruise` clean.

**Resolved during story-discovery (2026-12-26):**
- **Pattern:** state-matrix catalog entries, plus dashboard-only pure views for the two pickers — force: the catalog renders synchronously and forbids inline styles, and the two pickers fetch in an effect and set inline styles; a new component never reads both branding systems (`.copilot/context.md` §7 "Web styling boundary"), so the hotsite branch stays in the existing components untouched.
- **Decisions:** 1. Pickers: dashboard-only pure views, existing components render them for `variant="dashboard"`, hotsite branch byte for byte (user; the reviewer's Critical on a shared dual-brand view accepted). 2. `reschedule-picker.css` stays untouched, Story 20 deletes it after reconciling the 13 frozen consumers, its file list names it (user; precedent `feedback-pane.css`, `docs/DESIGN_SYSTEM.md` § 15). 3. Colour and font pickers get generated HTML with a narrow strip of data-driven values scoped by component and element, stated in the entries' `deviations` (user; reviewer-accepted scoping). 4. `PillSelect`: if the browser proves the missing arrow keys, roving tabindex and arrows with role and test ids unchanged (user). 5. Six `ui/` primitives move raw palette to existing tokens and `outline-none` to `outline-hidden`, with shifts listed in `deviations` (author, `docs/DESIGN_SYSTEM.md` § 9 and § 15, as Stories 6 to 8; the user overrode the TD's "no visual change" line in those stories). 6. Feature-component palette (carousel, slots) is not tokenised (author: the § 9 ban is for `ui/`). 7. Complexity L. 8. Docs, baseline JSON and harness edits covered by the discovery yes.
- **Design review:** no I/O, so no port; the views are the seam. Likely next changes: a new slot state is one prop and a story; a hotsite picker view (Story 10) is a separate component beside these.
- **Out of scope / Non-goals:** Stories 10 to 12 components, a hotsite view of the pickers, tokenising feature components, deleting `reschedule-picker.css`, dark mode, a committed visual harness, a CI job for the browser checks.
- **Independent review:** Codex, 2 rounds (round 1 `BLOCKED_NEEDS_DECISION`, partial; round 2 on the delta `CHANGES_REQUESTED`, 0 Critical, 3 Important and 1 Minor, all re-verified and accepted: contract rewritten to the decisions, Story 20 named, element-scoped strip with negative controls, selected font display stripped). No round 3; both reviews were partial and nothing was run.
- **Not verified:** every predicted defect (browser check not run); the exact token mapping and 4.5:1 pairs; whether `cmdk` emits an inline style and whether `react-colorful` emits inline styles or a `<style>` tag; Radix Popover serialisation in the HTML generator; that no importer spec asserts a palette class beyond `tabs.spec.tsx:131`; the E2E list was grepped by test id only.
- **Deviations at implementation (2026-12-26):** (1) `FontPicker` and `ColorPicker` gained a `defaultOpen` prop so the catalog can show the open state, and both name their dialog with their label. (2) `PopoverContent` is a typed union that requires `aria-label`, `aria-labelledby` or `role="menu"`; seven call sites were named with strings that already existed (no new i18n key). (3) `CommandEmpty` must follow `CommandList`. (4) The containers `AvailabilityCarousel` and `SlotPicker` lost their dead dashboard conditionals, so their hotsite branch is the same output but not the same text; their container specs assert the dashboard through classes and pin the hotsite style strings. (5) `Pagination`'s disabled link has no `href`, and `PillSelect` has a roving tab stop and arrow keys, both proven by the browser check. (6) The tab-order and clipped-content browser checks were refined (row overlap; content inside a horizontal scroller). (7) The tenant-branded availability-alert page uses `TimePicker` and `Popover`; its hour-minute colon now draws with `text-subtle-foreground` instead of the raw grey (measured at threshold 0 against `main`), and the owner accepted that shift on 2026-12-26. (8) The generated-HTML strip is scoped by element and property, and a story with `parameters.catalogHtml: false` is gallery-only (the open colour picker and a one-page pagination).

### Story 10 — Catalog: tenant-branded hotsite component set ✅ Done
**Agent:** frontend-ts
**Complexity:** L (raised from M at discovery, 2026-12-26: 23 entries and 46 files, a branding-preset matrix, a generator rule change, two new hotsite picker views, a token-isolation browser check)
**Docs to load:** `docs/DESIGN_SYSTEM.md` (§ 6, § 9, § 11, § 14, § 15); `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md` (branding and module sections); `docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception, § Hotsite full-page components, § Reuse the repo's UI primitives; Story 9's entry format (`apps/web/design-system/catalog/entries/slot-picker.entry.ts` and `.stories.tsx` as the sibling for a picker, `foundation-hotsite-colour.entry.ts` for the branding presets).
**Dependencies:** TD78-S06, TD78-S06a, TD78-S06b, TD78-S09 (all Done).
**Pattern:** state-matrix catalog entry (one per component, `Components/<Name>` stories) rendered inside a branding wrapper that applies the real `applyBranding()`; separate implementations for separate branding systems (a branded entry never reads a SaaS token, and a SaaS entry never reads `--ba-*`).

**Description:** Catalog the branded primitives in `apps/web/shared/components/hotsite/` (`BrandedInput`, `BrandedTextarea`, `BrandedSelect`, `BrandedFeedbackMessage`, `BrandedFieldFeedback`, `BrandedPanel`, `BrandedMutedText`), the hotsite modules in `apps/web/shells/hotsite/components/` (`HeroModule`, `AboutModule`, `ServiceListModule`, `BookingCtaModule`, `ContentBlockModule`, `GalleryModule`, `TestimonialsModule`, `ContactModule`, `LeadFormModule`, `TrialSignupCtaModule`, the chatbot, `BrandCard`, `HotsiteAuthBar`, `Footer`) and the tenant-branded look of the two booking pickers (`AvailabilityCarousel`, `SlotPicker`, `variant="hotsite"`): 23 entries. Each shows the default branding and at least two tenant-customised brandings (colours, rounded vs square, button style) and states what a tenant may customise. The spike (Story 2, Q1) found the ten `*Module` components props-driven (no fetch, no `'use client'`), so no view/container split is planned; only `HotsiteAuthBar` (reads `/api/session`) and the chatbot widget do I/O, and they render from stubbed fetch as the shell generator already does. The two pickers fetch and set inline styles, so each gets a new hotsite-only pure view beside Story 9's dashboard views. The HTML generator's `no style=` rule is corrected to its real intent (see decisions), never the production components. Defects the browser check proves are fixed in the same story with the hotsite-unchanged proof.

**Prototype references:** `journeys/shared/hotsite.html`, `hotsite-logged-in.html`, `journeys/guest/prototypes/`, `journeys/customer/prototypes/book-a-service/` (shipped, frozen history: the code wins, no acceptance criterion is derived from them).
**New migration / i18n keys / env vars / feature flags:** none. Story sample copy is pt-BR text inside stories; modules read the real messages through the catalog providers.
**Files to create/modify:**
- Create in `apps/web/design-system/catalog/entries/` (`.entry.ts` + `.stories.tsx` each, 46 files): `branded-input`, `branded-textarea`, `branded-select`, `branded-feedback-message`, `branded-field-feedback`, `branded-panel`, `branded-muted-text`, `hero-module`, `about-module`, `service-list-module`, `booking-cta-module`, `content-block-module`, `gallery-module`, `testimonials-module`, `contact-module`, `lead-form-module`, `trial-signup-cta-module`, `chatbot`, `brand-card`, `hotsite-auth-bar`, `footer`, `availability-carousel-hotsite`, `slot-picker-hotsite`. Fixtures are typed from `@ikaro/types` (no casts); service fixtures reuse `hotsiteServiceBookingDefaults` from `test-utils.tsx`.
- Create a branding decorator and the preset list in `apps/web/design-system/catalog/` (a story parameter `branding`: default or a named preset; the wrapper's `style` is `applyBranding(config)`, the presets reuse `foundations/hotsite-foundations.ts`'s readings). Each custom preset is measured at 4.5:1 for its text pairs with `features/platform/hotsite/color-math.ts` in a spec before it is used.
- Create `apps/web/features/booking/components/public/AvailabilityCarouselHotsiteView.tsx` and `SlotPickerHotsiteView.tsx` (+ `.spec.tsx` each): pure, hotsite-only, inline `--ba-*` styles equal to today's, no fetch, no clock, never a SaaS token. Modify `AvailabilityCarousel.tsx` and `SlotPicker.tsx` so `variant="hotsite"` renders the view; fetch, clock and the dashboard branch stay as they are (their specs pin today's hotsite inline style strings).
- Modify the harness: `catalog/catalog.spec.tsx` (state map, folder per entry, a spec that the entries' wrapper markup carries no SaaS token class), `html/render-catalog.tsx` and `html/generate-catalog-html.spec.tsx` (the rule below), `browser/catalog.pw.ts`, create `browser/hotsite.pw.ts` (sibling `navigation-overlays.pw.ts`). Pin the clock for `Footer` and any date-bearing story (`PINNED_NOW` pattern from `design-system/shells/render-shells.tsx`).
- Generated: `design-system/catalog/<entry>/*.html` (default branding only), `catalog.manifest.json` (`pnpm design-system:catalog-html`), `design-system/css/prototype.css`, `design-system/tokens/*` as the commands regenerate them.
- Modify (explicit yes at discovery) `packages/architecture-check/catalog-coverage-baseline.json` (delete the 7 branded rows; `TurnstileWidget.tsx` is the 8th) and docs: `docs/DESIGN_SYSTEM.md` (§ 14 baseline, § 15 "Tenant-branded hotsite set" with the HTML rule and the isolation check), `docs/ENGINEERING_RULES_FRONTEND.md` § Reuse the repo's UI primitives, `docs/TESTING_STRATEGY.md` (the local browser checks).
- Modify (needs its own explicit yes at implementation: policy JSON) `packages/architecture-check/architecture-policy.json`: one exact-path `catalog-coverage` exception for `apps/web/shared/components/hotsite/TurnstileWidget.tsx` (rationale: it renders an empty container and loads Cloudflare's script, which draws its own iframe, so nothing of Ikaro's is drawn; owner; review date), and the Turnstile row deleted from the baseline in the same change (the detector flags an exception that coexists with a baseline row). The baseline holds 0 rows afterwards.
- Verify only: `shared/lib/design-tokens/hotsite-token-isolation.spec.ts` (its roots already include `features/*/components/public` and `shells/hotsite`), `globals-css-tokens.spec.ts`, the `shared/components/hotsite/*` and `shells/hotsite/components/*` files (edited only for a defect the browser check proves), the E2E specs that walk the hotsite and the booking pickers (`guest-booking`, `authenticated-booking`, `booking-window`, `chatbot-widget`, `hotsite-auth-bar`, `guest-lead-form`, `authenticated-lead-form`, `hotsite-editor`, `service-public-page`, `hotsite-trial-signup-cta`).

**Acceptance criteria — product:**
- [ ] Every listed component has an entry with variants, states, usage guidance, what a tenant may customise, and the default branding plus at least two customised brandings shown; deviations are listed.
- [ ] A branded entry never draws with a dashboard token; the tenant hotsite and the booking pickers look exactly as before (the hotsite is unchanged).
- [ ] Generated HTML exists for the default branding of each entry; custom brandings are gallery-only.
- [ ] A defect the browser check proves is fixed in the same story and listed in the entry.
**Acceptance criteria — technical:**
- Unit (Vitest):
  - [ ] `catalog/catalog.spec.tsx`: every story renders under every preset and passes jest-axe; each state has a story (primitives: default, invalid, disabled, with hint; feedback: each variant; modules: every layout and variant the component takes, empty and populated; auth bar: loading, signed out, customer, staff; footer; chatbot: closed launcher, idle, sending, interrupted; pickers: days with month marker, selected, unavailable, fully booked, loading, error; slots: list, selected, empty, loading, error); every entry has a folder or a stated gallery-only reason; entry wrappers carry no SaaS token class (negative control).
  - [ ] Presets: each custom preset's text pairs are at least 4.5:1 by `color-math.ts` (negative control: an all-alike palette fails the measure).
  - [ ] `html/generate-catalog-html.spec.tsx`: committed HTML equals generated, three runs identical; an inline `style` passes only when each declaration is a tenant-token reference (`var(--ba-*)`, fallback chains included) or a plain CSS keyword, except layout geometry and the type scale, which may be lengths and numbers; a tenant-owned value (a user image focal point such as Hero `objectPosition`, a chosen font) is stripped by an element- and property-scoped strip; negative controls: a hex, a SaaS token (`var(--primary)`), a literal corner radius, a literal font family, a mixed declaration, the same property on an unrelated element and any other style attribute all fail.
  - [ ] `AvailabilityCarouselHotsiteView.spec.tsx` and `SlotPickerHotsiteView.spec.tsx`: every state renders, no SaaS token, axe clean. `AvailabilityCarousel.spec.tsx` and `SlotPicker.spec.tsx`: `variant="hotsite"` renders the view with exactly today's inline style strings (default and selected day, default and selected slot, the amber empty box); the dashboard branch unchanged.
  - [ ] `hotsite-token-isolation.spec.ts`, `globals-css-tokens.spec.ts`, `contrast.spec.ts`, `css.spec.ts` still pass.
- Integration: none. Tenant isolation: not applicable, no backend or tenant data.
- Browser (`catalog.pw.ts`, `hotsite.pw.ts`, local, run before the PR; CI does not enforce):
  - [ ] Every branded story under every preset at 390 and 1280: axe with `color-contrast`, tab order, focus indicator in normal and forced colors, target size, reduced motion, reflow at 320 and 640.
  - [ ] Interactions: `HotsiteNavigation` menu by keyboard; the chatbot panel opens, sends and closes with focus returned; `TestimonialsCarousel` and `GalleryGrid` by keyboard; the picker views by Tab and Enter.
  - [ ] Token isolation: the token inventory comes from the compiled stylesheet (`app/globals.css` plus Tailwind's `theme.css`, both colour and non-colour: radius, font, spacing); every token is overridden with a sentinel valid for its CSS type, and no computed colour, background, border, outline, box-shadow, radius or font-family in any branded story equals a sentinel (normalised computed values); separate negative controls prove a colour token and a non-colour token are each caught (a story-local element using `bg-primary`, another using a theme radius).
- E2E: none new; no production journey changes. Run locally, verify-only, the specs listed under Verify only. One-off, nothing committed: [ ] threshold-0 before and after on the local E2E stack, same fixture data, at 390 and 1280, method and result in the PR body: a public hotsite page (default branding and one customised), the hotsite booking date strip and slot list (default, selected, empty, error), and every production file the story touched.
- [ ] `pnpm architecture-check` exits 0 with the baseline at 0 rows and the Turnstile exception live; coverage at least 80% on changed code; `tsc --noEmit`, lint and `pnpm dep-cruise` clean.

**Resolved during story-discovery (2026-12-26):**
- **Pattern:** state-matrix catalog entries in a branding wrapper, plus two hotsite-only pure picker views — force: the catalog renders synchronously and forbids inline styles while the branded tree is drawn by tenant tokens (inline `var(--ba-*)` is the documented mechanism, `docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception); the two systems stay separate implementations.
- **Decisions:** 1. Generated HTML (user, no-workaround): the generator rule is corrected to its intent, the components are not rewritten: an inline style passes when every colour, corner-radius and font-family declaration is a tenant-token reference (or a plain CSS keyword) and layout geometry and the type scale may be lengths and numbers (corrected at PR review, user 2026-12-27: about 130 real sites carry layout lengths, and the rule's purpose is that nothing a tenant owns is hard-coded), tenant-owned values are stripped element- and property-scoped, everything else fails with negative controls; default branding only, custom brandings gallery-only (`parameters.catalogHtml: false`). Rewriting about 130 inline sites to classes was rejected: it risks the hotsite and still could not express data-driven values. 2. The two booking pickers' hotsite looks are included (user), as hotsite-only pure views. 3. `TurnstileWidget` gets a `catalog-coverage` exception, not an entry (user): it draws no Ikaro UI and an entry would need the network or a mock. 4. All 23 entries; complexity L (user). 5. No view/container split except the two picker views (author, spike Q1); `HotsiteAuthBar` and the chatbot render from stubbed fetch (shell generator precedent). 6. Token isolation is proved in a real browser over the compiled token inventory, not by one colour (reviewer-accepted, round 2). 7. The coverage detector does not scan `shells/hotsite`, so those entries are not mechanically kept fresh; this is stated in the entries and § 15 and left to Story 20 (author).
- **Design review:** no I/O in the catalog; the seam is the branding decorator (second use: Stories 11 and 12). Pickers: port n/a, the view is the seam; likely next changes: a new branding preset is one list entry, a new branded primitive is component + entry + stories + one generated folder + a baseline row. Not a hot path.
- **Out of scope / Non-goals:** the tenant-branded customer flow pages (`features/*/components/public`: booking form steps, login, contact info fields) beyond the primitives they use, Stories 11 and 12 components, extending the coverage detector to `shells/hotsite`, rewriting hotsite components to classes, dark mode, a committed visual harness, a CI job for the browser checks.
- **Independent review:** Codex, 2 rounds (round 1 `BLOCKED_NEEDS_DECISION`, 3 Important; round 2 on the delta `CHANGES_REQUESTED`, 0 Critical, 1 Important, accepted: the isolation check covers the compiled inventory including Tailwind theme tokens); both reviews partial, nothing was run.
- **Not verified:** every predicted defect (browser check not run); the exact set of inline styles each module emits (inventory the allowed declarations first); preset values and their 4.5:1 pairs; that `HotsiteAuthBar` and the chatbot render every state from stubbed fetch without a split; that Radix or `next/image` serialise deterministically in the HTML generator; the exact Tailwind theme token list; the E2E list was grepped by file name only.
- **Deviations at implementation (2026-12-27):** (1) The generated-HTML inline-style rule is property-scoped: colour, corner radius and font family must be `--ba-*` references (or one of the fixed colours listed in `branded-feedback-palette.ts` / `branded-fixed-colours.ts`), and layout lengths and numbers pass; the strip of tenant-owned values is element- and property-scoped (decision 1, corrected at PR review by the user). (2) Each entry has one all-states story per custom branding, not one story per state per preset. (3) `PickerLoadError` is removed: each picker view draws its own error message. (4) `TAB_ORDER_DEVIATIONS` in the browser check records the stories whose tab order differs from DOM order on purpose. (5) The hotsite-token isolation check covers `globals.css` plus Tailwind `theme.css`, and hotsite-only components write their colours and corner radii out (`oklch` literals, `rounded-[1rem]`) instead of reading theme utilities; `catalog.spec.tsx` also scans hotsite-only files for palette utilities (`ENGINE_PALETTE_CLASS`). (6) `BRANDED_FIELD_INVALID_CLASS` is a literal red pinned against `theme.css` by a spec. (7) `sonar.cpd.exclusions` now excludes `apps/web/design-system/catalog/entries/*.entry.ts` from duplication (user). (8) The threshold-0 before/after covered nine screens; the picker's selected and empty states and the two custom brandings were not captured, and the owner checked them by eye in a browser before the merge.

### Story 11 — Catalog: patterns ✅ Done
**Agent:** frontend-ts
**Complexity:** L (raised from M at discovery, 2026-12-27: five pattern entries and fixtures, two new `ui/` primitives migrated into seven list screens, a prototype correction, a `CatalogEntry` extension, a browser keyboard check, docs)
**Docs to load:** `docs/DESIGN_SYSTEM.md` (§ 6, § 7, § 8, § 10, § 14, § 15); `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, § Reuse the repo's UI primitives, § A form's error or success message lives in the action pane, § Form actions and unsaved changes, § A detail page opened from a list must carry `?returnTo=`; `docs/ANTI_PATTERNS.md` (the list-screen row); `journeys/README.md` (state checklist, § Unhappy path variant screens); `docs/design-system/spike-decision-record.md` (D1, Q4).
**Dependencies:** TD78-S07, TD78-S08, TD78-S09 (all Done).
**Pattern:** `Patterns/<Name>` catalog entries that render the real built screen from fixtures (tier b, spike D1), one per pattern, each citing its built sibling; the divergences the catalog proves are fixed in production in the same story through two `ui/list-card` primitives.

**Description:** Document and render the patterns Ikaro actually uses, each tied to its built sibling and the primitives it composes: list screen with filters inside the card and pagination, form with action pane and the three form-action labels, detail screen with `returnTo` back arrow and topbar status badge, confirmation (dialog and page), and the state set every screen must cover (loading, empty, fetch error, validation error, submitting, success, partial failure). Patterns also cite the reusable feature components they compose (resource list pages, `TenantOptionRow`, `TopbarStatusBadge`) and apply the Story 3 content and voice rules (labels, error and empty-state wording, date/money formatting) as part of each pattern's required content. This replaces the prose checklist in `journeys/README.md` ("State checklist", "Unhappy path variant screens") with catalog entries and fixtures the manifest (Story 13) can reference by name. Reconcile the list-screen discrepancy recorded in `docs/ANTI_PATTERNS.md`.

**Prototype references:** `journeys/manager/prototypes/resources/`, `journeys/manager/prototypes/form-actions/`, `journeys/customer/prototypes/form-actions/`, `journeys/staff/prototypes/agenda/`.
**New migration / i18n keys / env vars / feature flags:** none. The real screens read existing keys; sample row text is pt-BR data inside stories. No key is added: title-only empty states reuse each screen's existing message.
**Files to create/modify:**
- Create in `apps/web/design-system/catalog/entries/` (`.entry.ts` + `.stories.tsx` each): `pattern-list-screen`, `pattern-form-screen`, `pattern-detail-screen`, `pattern-confirmation`, `pattern-screen-states` (title group `Patterns/<Name>`; no generated HTML). Fixtures and router/query stubs in `apps/web/design-system/catalog/patterns/` (typed from `@ikaro/types`, no casts; the `Providers` and `makeQueryClient` harness and `shells/navigation-mock.ts` are reused). Exemplars (render without a component change; a screen that cannot render stops the story for a decision): list `ResourceListPage`; form `ResourceCreateForm` / `ResourceEditFormFields`; detail `StaffDetailPage`; confirmation `ResourceDeactivateConfirm` and `DeactivateConfirmPage`.
- Modify `catalog/catalog-entry.ts` (+ spec): pattern entries require `builtSibling`, `composes`, `prototypeSimulation` (checked non-empty, paths exist). Modify `catalog/catalog.spec.tsx` (state map per pattern, smoke + axe, no generated folder for `patterns-*`, the list pattern renders the real `ResourceListPage`), create `catalog/browser/patterns.pw.ts` (keyboard path of the form/action pane, local, run before the PR).
- Modify `apps/web/shared/components/ui/list-card.tsx` (+ spec, + the `list-card` entry and stories): add `ListCardSkeleton` (rows, `aria-busy`, test id passed through; shape = the Accounts/Prices rows) and `ListCardEmpty` (title, optional body, optional icon, optional action; dashboard tokens only) which replaces `ListCardMessage`.
- Migrate to them (+ specs): `ResourceListPage` (skeleton while loading, `ListCardEmpty`), `ServiceListPage`, `TeamListPage`, `PlatformAccountsPage` and `PlatformPricesPage` (keep `accounts-skeleton`/`prices-skeleton`/`accounts-empty`/`prices-empty` test ids), `LoyaltySearchResults` (skeleton aligned to the Accounts/Prices shape, empty keeps its icon), `LeadFormSubmissionsList` (zero-submissions state inside a `ListCard` with its call to action). Customer-account `ui/empty-state` stays (a different surface) and is cited by the entry. `ServiceListPage`, `TeamListPage` and `LeadFormSubmissionsList` are fed by their server page and have no client loading branch: their loading skeleton is a `(list)/loading.tsx` per section (the page moves into a `(list)` route group so the create, edit and detail routes keep no list skeleton) rendering the new `shells/dashboard/components/DashboardListLoading.tsx` (+ spec). Decided at PR review, 2026-12-28, by the user: standardize, so all seven lists share the skeleton.
- Prototype (journeys hard stop: `/docs-audit manager/resources` clean baseline first, then `/prototype`): correct `journeys/manager/prototypes/resources/01-resources-list.html` (filters inside the card, the second filter row), add `01b` loading, `01c` empty and `01d` fetch-error variants, update its `index.html`, `dev-notes.md`, `journeys/manager/resources.md` and `journeys/README.md`'s index.
- Docs (explicit yes at discovery): `docs/DESIGN_SYSTEM.md` (pattern index, § 7 row, § 14, § 15 `Patterns/` group), `docs/ENGINEERING_RULES_FRONTEND.md` (§ Reuse the repo's UI primitives points to the entries), `docs/ANTI_PATTERNS.md` (the list-screen row cites the entry), `journeys/README.md` (replace only the "State checklist" table with a pointer to `Patterns/Screen states`; the variant naming, `index.html` tagging and `dev-notes.md` gap obligations stay, so the later reference at the "Fix" paragraph still resolves), `td/TD78-...md` deviations at close.
- Verify only: `catalog-coverage-baseline.json` stays empty; `LoyaltySearchResults.tsx`, the Accounts/Prices specs; E2E specs `resources-manage`, `services-manage`, `platform-owner`, `leads-golden-path`, `leads-search` and the spec that walks the Loyalty customer search (run locally, named in the PR body).

**Acceptance criteria — product:**
- [ ] Each pattern states when to use it, its built sibling, its components, its required states and its known prototype-only simulation.
- [ ] A creator can assemble a list and a form screen from the patterns without opening raw HTML.
- [ ] The seven dashboard list screens share one loading skeleton and one empty-state look (the proven divergence is fixed, not recorded as a deviation); the tenant hotsite is unchanged.
- [ ] The resources prototype matches the built list and has loading, empty and fetch-error variants; the README state-checklist table points to the catalog entries.
**Acceptance criteria — technical:**
- Unit (Vitest):
  - [ ] `catalog/catalog.spec.tsx`: each pattern has a story per state it names (list: loading, empty, filtered-empty, fetch error, populated, paged; form: pristine, dirty, submitting, validation error, server error, success, partial failure; detail with `returnTo` and badge; confirmation as page and as dialog), every `patterns-*` story passes jest-axe, none has a generated folder, the list story contains the real `ResourceListPage` with its filters inside the card header.
  - [ ] `catalog/catalog-entry.spec.ts`: a pattern missing `builtSibling`, `composes` or `prototypeSimulation`, or citing a missing path, fails (negative control).
  - [ ] `ui/list-card.spec.tsx`: `ListCardSkeleton` renders N rows with `aria-busy` and the passed test id; `ListCardEmpty` renders title-only, with body, icon and action.
  - [ ] Page specs (Resources, Services, Team, Accounts, Prices, Loyalty search, Lead submissions): the skeleton shows while loading and the empty state shows its title, body and action; a page without its skeleton or empty look fails. The three server-fed lists have no client loading branch, so `DashboardListLoading.spec.tsx` pins the shared skeleton and that each of their routes has its `(list)/loading.tsx` and no section-level one.
- Browser (`patterns.pw.ts`, local, before the PR; CI does not enforce): form pattern Tab order, a dirty Cancelar opens `DiscardChangesDialog`, Escape returns focus, Enter submits; tab order and axe for each pattern story at 390 and 1280.
- Integration: none. Tenant isolation: not applicable, no backend or tenant data.
- E2E: production behaviour changes (loading and empty states), so the named journeys run locally, verify-only, with results in the PR body: `resources-manage`, `services-manage`, `platform-owner`, `leads-golden-path`, `leads-search` and the Loyalty customer-search spec. No new E2E assertion on a transient loading state (flaky by nature); the unit specs above pin it.
- [ ] `pnpm architecture-check` exits 0; coverage at least 80% on changed code; `tsc --noEmit`, lint and `pnpm dep-cruise` clean.

**Resolved during story-discovery (2026-12-27):**
- **Pattern:** `Patterns/<Name>` entries that render the real screen from fixtures, plus `ListCardSkeleton` and `ListCardEmpty` in `ui/list-card.tsx` — force: a hand-built or prose pattern drifts from the product the way the prototypes did (spike D1, Q4: the real list screen renders from the catalog providers); three list skeletons and five empty looks exist today (`PlatformAccountsPage.tsx:59` and `PlatformPricesPage.tsx:54` are byte-identical, `LoyaltySearchResults.tsx:14` is a near-copy, `ResourceListPage` loads with plain text).
- **Decisions:** 1. List state divergence (user): align, promote and unify, not document-only; `ListCardSkeleton` takes the Accounts/Prices shape (Loyalty loses its trailing pill and gains the pulse), `ListCardEmpty` takes Loyalty's built shape (optional icon circle, title, optional body, optional action) on dashboard tokens, and replaces `ListCardMessage` and the three richer one-off empties. The look is the union of what is built, not a new design; if the owner dislikes a result in the browser it is changed in this PR. 2. Prototype (user): the resources prototype is corrected now through `/prototype`, after a clean `/docs-audit` baseline. 3. Exemplars render from the real components with the existing harness; a screen that cannot render from a seeded cache is a stop-and-ask, resolved first by the spike's tier (a) fallback (an HTML exploration marked as a simulation), never by a hand-composed React copy. 4. `CatalogEntry` gains `builtSibling`, `composes`, `prototypeSimulation` for pattern entries. 5. Pattern entries get no generated HTML (the `components-` rule in `stories.ts` is unchanged). 6. README: only the state-checklist table is replaced by a pointer; the variant naming, tagging and gap obligations stay until Story 16. 7. Content and voice rules (`docs/DESIGN_SYSTEM.md` § 10) are cited by each pattern, not restated.
- **Design review:** no I/O in the catalog; the seams are the existing providers and the router and query stubs. Likely next changes: a new list screen is already the sibling plus one fixture row; a new pattern state is one story, one `states` line and one test row. Not checked mechanically: `catalog-coverage` does not scan feature files, so a pattern entry can go stale with CI green (the same gap Story 10 left for `shells/hotsite`); each entry says so.
- **Out of scope / Non-goals:** shells (Story 12), the journey manifest (13), the TSX authoring path (15), the README split and the bulk freeze of shipped prototypes (16, 17), extending `catalog-coverage` to feature files, the customer-account list empties (`ui/empty-state`), pagination or error handling added to a list that has none (documented per screen), any hotsite change.
- **Independent review:** Codex, 1 round (`BLOCKED_NEEDS_DECISION`, 0 Critical, 5 Important, partial, nothing run). Accepted: the three skeletons are not one frame (two are identical), so promotion rests on the user's decision and not on the 3-copy rule; the spike's fallback is tier (a); production changes need named E2E; the checklist replacement keeps the mandatory obligations; Story 17 has not frozen the resources prototype.
- **Not verified:** that the form, detail and confirmation exemplars render from the router stub and a seeded cache without a component change (only `ResourceListPage` was read in full); the exact state list per pattern; the visible effect of the new skeleton and empty look in a browser; that the platform-owner and leads E2E tolerate the changed markup.
- **Deviations at implementation (2026-12-28):** (1) The three server-fed lists (Services, Team, Lead submissions) gained a loading screen through a `(list)/loading.tsx` per route group rendering `DashboardListLoading`, on the user's decision at PR review; the "Migrate to them" and "Page specs" lines carry one sentence recording it. (2) Unplanned visible production fixes found by the generic browser checks on the real screens: gray-400 and 50%-alpha text moved to `text-muted-foreground`, the topbar back link and the resource row actions reached 24 px, the list skeleton stopped pulsing under reduced motion, the resource type picker and the settings mobile bar stopped overflowing at 320 px. (3) A field focused from the keyboard on mobile scrolls clear of the fixed action bar: `MobileActionBar` carries `data-mobile-action-bar` and `globals.css` adds `scroll-padding-bottom` below `lg`; `SettingsForm` bottom padding `pb-28` became `pb-56`. (4) `@testing-library/dom` is a devDependency of `apps/web` (plays use it; `storybook/test` is unresolvable by `pnpm dep-cruise`). (5) Every settings state of the form pattern is the real `SettingsForm` against a stubbed transport, and the jsdom axe check runs a story's play and waits for the page to settle before checking. (6) The two-column page grids that had no mobile column template were fixed on every page that uses them (`grid-cols-1` before `lg:grid-cols-[minmax(0,1fr)_22rem]`), in a follow-up change after the merge, not only on the two exemplars.

### Story 12 — Catalog: shells ✅ Done
**Agent:** frontend-ts
**Complexity:** L (raised at discovery 2026-12-28 from M: five entries, a skip link on two shells, the More sheet rebuilt on `ui/dialog`, shared dialog motion)
**Docs to load:** `docs/DESIGN_SYSTEM.md`; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model.
**Dependencies:** TD78-S11
**Pattern:** composition of shells from catalogued patterns; documented context boundaries.

**Description:** Catalog the three shells (dashboard with sidebar, topbar, bottom nav and sheet in `apps/web/shells/dashboard/`; customer account in `apps/web/features/customer/components/` (`CustomerShell`, `CustomerTopbar`, `CustomerBottomNav`, `CustomerTabNav`) per Story 3's decision on where it lives; hotsite in `apps/web/shells/hotsite/`) and the shared `ShellNavLink`, at desktop and mobile, including the platform "Somente Ikaro" section (a dashboard variant), with the chrome states prototypes need (active item, topbar status badge, drill-down page without bottom nav, floating create button). This is where the README Part 4 CSS gotchas (`.topbar-avatar`, `.topbar-brand`, `.week-nav`, bottom nav on drill-down pages) become shell behaviour documented once and generated, not rediscovered per prototype.

**Prototype references:** `journeys/shared/dashboard-shell.html`, `customer-dashboard.html`, `hotsite.html`, `journeys/platform/prototypes/`.
**New migration / i18n keys / env vars / feature flags:** one i18n key (`common.skipToContent`, both locales) and one for the More sheet's dialog name (`dashboard.nav.moreSheetTitle`, both locales; namespace verified at implementation); no migration, env var or flag.
**Files to create/modify (locked at discovery, 2026-12-28):**
- Create, catalog: `apps/web/design-system/catalog/entries/shell-{dashboard,customer-account,hotsite,nav-link,skip-link}.entry.ts` and `.stories.tsx` (title `Shells/<Name>`, no `htmlEquivalent`; each carries the freshness deviation: `catalog-coverage` does not scan shells, Story 20 owns that); `apps/web/design-system/catalog/browser/shells.pw.ts`; `apps/web/design-system/shells/hotsite-frame.tsx` (pure TSX: hotsite root + auth bar + footer + fixtures, no Vitest or RTL import).
- Modify, catalog: `catalog-entry.ts` (`shell: { context, partials }`, `missingEntryFields`), `catalog-entry.spec.ts`, `catalog.spec.tsx`, `browser/hotsite.pw.ts` and `browser/hotsite-isolation.ts` (select the hotsite shell stories though the entry has no `htmlEquivalent`, assert the four ids), `browser/catalog.pw.ts` (only for a proven reviewed deviation), `entries/foundation-layering.entry.ts` and `entries/foundation-motion.entry.ts` (new stacking and motion), `entries/dialog-family.entry.ts` and its stories (motion).
- Modify, generator: `design-system/shells/variants.ts` (one fixed drill-down variant per `BottomNav` family, from one table), `render-shells.tsx` (use `hotsite-frame.tsx`; capture the open sheet's portal output for `sheet=open`), `shells.spec.tsx` (partition by variant kind), `pages/expand-shells.spec.ts` (exact-attrs expansion, unknown route throws), `design-system/README.md`; regenerate `design-system/shells/**` and `shells.manifest.json` (hotsite partials must stay identical to the pre-change `git diff`, additions and deletions included).
- Modify, production: create `apps/web/shared/components/SkipLink.tsx` + `.spec.tsx`; `shells/dashboard/components/DashboardShell.tsx` (+ `.spec.tsx`) and `features/customer/components/CustomerShell.tsx` (+ `.spec.tsx`): skip link first, `main` gets `id="main-content"`, the customer `main` also `tabIndex={-1}`; `shells/dashboard/components/MoreSheet.tsx` rebuilt on `ui/dialog` (+ `MoreSheet.spec.tsx`, `BottomNav.spec.tsx`, `BottomNav.tsx` only if its trigger changes); `shared/components/ui/dialog.tsx` and `ui/alert-dialog.tsx` (+ specs): shared enter/exit motion, off under reduced motion; `app/globals.css` (keyframes and `--animate-*` tokens, if `hotsite-token-isolation.spec.ts` stays green); `packages/i18n/locales/{pt-BR,en}/web.json`.
- Modify, docs: `docs/DESIGN_SYSTEM.md` (§11 bypass-blocks item, §14 open items, §15 Shells paragraph, the Part 4 disposition table), `td/TD78-…md` Stories 13 and 15 (carry-forward line).
- Modify, E2E: `apps/web/e2e/resources-manage.spec.ts` (keyboard skip-link step; the sheet's closed-state assertions become the unmounted lifecycle; keep the guarded-navigation handoff) and `apps/web/e2e/my-account-bookings.spec.ts` (customer skip-link step).
- Verify-only: `journeys/README.md` (Stories 16 and 17 own it), `shells/hotsite/**`, `shared/components/hotsite/**` (must not change), `ShellNavLink.tsx`.

**Acceptance criteria — product:**
- [ ] Each shell has desktop and mobile entries with its states and the context it belongs to.
- [ ] Each README Part 4 CSS gotcha is either absorbed into a generated shell behaviour or explicitly marked obsolete (table in `docs/DESIGN_SYSTEM.md`).
- [ ] A keyboard user reaches a "skip to content" link first on the dashboard and customer shells and lands in the page content; the hotsite is unchanged, its missing link recorded as a deviation and open item.
- [ ] The More sheet closes on Escape, takes focus when it opens, gives it back to "Mais" and blocks the page behind it; every sheet and dialog opens and closes with the same motion, none under reduced motion.
**Acceptance criteria — technical:**
- Unit:
  - [ ] `catalog-entry.spec.ts`: the five `Shells/` entries are pinned; each `shell.context` is one of dashboard, customer-account, hotsite or shared, `shell.partials` names existing folders, none has `htmlEquivalent`, an empty `shell` field is reported by `missingEntryFields`.
  - [ ] `catalog.spec.tsx`: every `Shells/` story renders in jsdom from the real components and has no generated HTML folder.
  - [ ] `SkipLink.spec.tsx`: href `#main-content`, text in both locales; `DashboardShell.spec.tsx` and `CustomerShell.spec.tsx`: the skip link is the first focusable element and `main` carries the id (customer also `tabIndex -1`).
  - [ ] `shells.spec.tsx`: top-level, sheet-open and drill-down variants asserted separately; every dashboard and customer variant starts with the skip link; no hotsite variant has one; each drill-down family has no `nav.fixed`, and a back link only where the bare shell resolves one (team detail and loyalty detail get their provider state in the fixture); the `sheet=open` variants contain the real dialog, overlay and items and exactly one slot, with no stale `aria-hidden` on the page.
  - [ ] `expand-shells.spec.ts`: a directive with the exact drill-down attrs expands with its slot; an unknown route throws and lists the known ones.
  - [ ] `MoreSheet.spec.tsx`: dialog role with a localized name, Escape and backdrop close, focus enters and returns to "Mais", items, lock marks and disabled entries as before, `more-sheet-panel` kept, content absent when closed; `ui/dialog` and `ui/alert-dialog` specs: enter and exit classes, none under reduced motion.
- Integration: none (no backend).
- Tenant isolation: not applicable (no tenant data); the hotsite token isolation is the browser check below.
- Browser (`pnpm design-system:catalog:check`):
  - [ ] `shells.pw.ts`: at 1280 the sidebar and its identity footer are visible, the bottom nav and the topbar avatar are not; at 390 the reverse; the drill-down story has no bottom nav; the floating create button sits above the bottom nav at 390 and is not visible at 1280; the week navigation shows its month row; the customer shell shows its tab nav from 1024 and its bottom nav below, brand visible on desktop.
  - [ ] `shells.pw.ts`: first Tab reveals the skip link above the sticky topbar, Enter moves focus into `main`, the next Tab continues inside it, at 390 and 1280, in both shells; the link is hidden again when blurred and is at least 24 px.
  - [ ] `shells.pw.ts`: axe on the dashboard and customer shell stories with `landmark-one-main`, `page-has-heading-one` and `region` enabled, at both viewports.
  - [ ] `shells.pw.ts`: the More sheet at 390: name, focus entry, Tab and Shift+Tab stay inside, Escape and backdrop close, focus returns to "Mais"; at 1280 the button is not visible; open and close run with an animation, and none under `prefers-reduced-motion`.
  - [ ] `hotsite.pw.ts`: the four hotsite shell story ids are in the swept set, the poison sweep passes and its negative control still fails on a dashboard token.
  - [ ] A before/after comparison of the More sheet (closed and open, 390 and 1280) and of the booking action sheet and one centred dialog recorded in the PR, with the intended motion change named.
- E2E: the existing `resources-manage.spec.ts` (dashboard, mobile sheet path included) and `my-account-bookings.spec.ts` (customer) gain a keyboard skip-link step and keep their other assertions; run both locally (`pnpm infra:e2e`) before the PR.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean; `pnpm design-system:shells:check` clean with the hotsite partials identical to the pre-change diff.

**Resolved during story-discovery (2026-12-28):**
- **Pattern:** plain composition of the real shell components inside Storybook stories (the Story 11 pattern entries) — force: the catalog must show real chrome states without a copy that drifts; no new abstraction (a shared bottom-sheet is promoted at its third use, `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model).
- **Decisions:** 1. Skip link → added to the dashboard and customer shells, hotsite left out as a documented deviation and open item (decided by: user; reviewer verified WCAG 2.4.1 is met by landmarks but a skip link is the keyboard-user practice). 2. Typed `shell: { context, partials }` field on `CatalogEntry` (user). 3. Mapping generated nav hrefs to prototype entry pages deferred to Stories 13 to 15, the `#` gotcha marked obsolete as a hand-copy defect; carry-forward lines added to Stories 13 and 15 (user). 4. Drill-down partials are fixed fixture variants, one per `BottomNav` family from a single table (user chose fixed fixtures; per-family author, reviewer-accepted). 5. One pure shared hotsite frame for generator and story (reviewer-accepted). 6. The More sheet is rebuilt on `ui/dialog` with `BookingActionSheetShell`'s recipe, controlled state and the opener-focus-return hook, a visually hidden localized title, `more-sheet-panel` kept (user). 7. Dialog motion: one reduced-motion-aware enter and exit in `ui/dialog` and `ui/alert-dialog` for every dialog and sheet, chosen as the best long-term design over matching the instant booking sheets (user). 8. `catalog-coverage` is not extended to shells; Story 20 owns it (author; reviewer agreed). 9. E2E is a keyboard step in the two existing specs, no new standalone test (reviewer-accepted).
- **Design review:** shell entries → plain stories on real components, second adapter n/a; skip link → `shared/components/SkipLink.tsx` used by two shells, next change (hotsite) is one line; More sheet → `ui/dialog` + controlled state; dialog motion → keyframes in `globals.css`, next change is a new dialog variant needing no motion code. Not a hot path.
- **Out of scope / Non-goals:** a hotsite skip link; mapping nav hrefs to prototype pages (Stories 13 to 15); extending `catalog-coverage` to shells (Story 20); promoting a shared bottom-sheet primitive; any change under `shells/hotsite` or `shared/components/hotsite`.
- **Independent review:** Codex, 3 rounds (round 3 on the More sheet rebuild), final `VERDICT: CHANGES_REQUESTED` on the delta, all 16 Important findings (7, 4 and 5 per round) accepted and applied, 0 rejected; the 3 rounds exceed the usual 2 because round 3 reviewed a design the user changed after round 2.
- **Not verified:** that Tailwind v4 `@theme` keyframes drive Radix `Presence` exit in this app; that new `--animate-*` tokens keep `hotsite-token-isolation.spec.ts` green; that the two stacked dialogs (sheet then unsaved-changes) hand focus over cleanly; that `InformationCompletionPrompt` is not a third bottom-sheet; whether `ui/dialog` consumers' specs rely on instant unmount.

---

## Phase 3 — Workflow and enforcement

### Story 13 — Journey manifest schema and generator ✅ Done
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/DESIGN_SYSTEM.md`; `journeys/README.md`; `docs/STORY_SCHEMA.md`; Story 1 inventory format.
**Dependencies:** TD78-S04, TD78-S11
**Pattern:** single machine-readable source generating human views.
**Carried from Story 12 (discovery 2026-12-28):** the generated shell partials link to production routes (`/dashboard/bookings`), not to prototype pages; mapping each generated nav href to its journey's prototype entry page (the old `#`/self-loop gotcha, `journeys/README.md` Part 4) is a manifest field this story defines (each journey's entry page) so the expansion step can rewrite hrefs.

**Description:** Define a small manifest per journey (location decided in Story 3: next to the journey `.md` in `journeys/<actor>/`) recording: journey id, actor, design context, lifecycle state, UCs, story ids, prototype location (legacy `journeys/` path or `prototypes/` path), and per screen: file, state name (catalog pattern state), component and path, EXISTS/GAP, notes. A generator builds the prototype `index.html` hub, the README index table and the journey's pages table from it, so status is written once. Pilot on two journeys (one shipped, one planned, chosen from Story 1) without editing their screen HTML.

**Prototype references:** the two pilot journeys named in discovery.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- Create: `packages/architecture-check/src/journeys/journey-manifest.ts` (schema, loader, file checks), `journey-manifest-render.ts` (pure renderers), `journey-manifest-cli.ts` (write and `--check`), each with its `.spec.ts`.
- Create: `journeys/manager/team.manifest.json`, `journeys/guest/book-a-class.manifest.json`.
- Modify: `packages/architecture-check/package.json` (`zod`, a `journey-manifest` script) and `pnpm-lock.yaml`.
- Modify: `journeys/manager/prototypes/equipe/index.html` and `journeys/guest/prototypes/book-a-class/index.html` (generated); `journeys/manager/team.md`, `journeys/guest/book-a-class.md` (generated table regions); `journeys/README.md` (the two pilot index rows and how to edit a generated file); `docs/DESIGN_SYSTEM.md` §§ 4, 5, 7, 14.
- Verify only: the pilots' screen HTML and `dev-notes.md` (not edited).

**Acceptance criteria — product:**
- [ ] The two pilot journeys' index hub and README row are generated from their manifests and match the previous content in substance.
- [ ] A reviewer can see lifecycle state, stories and per-screen component mapping from the manifest alone.
**Acceptance criteria — technical:**
- Unit (fixtures only; no spec reads the real `journeys/` tree):
  - [ ] `journeys/journey-manifest.spec.ts`: accepts a valid manifest; rejects an unknown lifecycle, context, state or status, a missing required field and an unknown key.
  - [ ] Same spec: fails on a listed screen file that is missing, a prototype HTML file (other than `index.html`) that is not listed, a duplicate file, an entry screen that is not a listed screen, `EXISTS` without a component name and an existing path, and `GAP` with a path; accepts `GAP` with a component name only; resolves an entry route to its screen (`/dashboard/team` → `01-team-list.html`).
  - [ ] `journeys/journey-manifest-render.spec.ts`: byte-identical output across runs and key order; hub sections, checklist, open questions and link targets, the README row and both journey tables survive (the Prototype table keeps its `index.html` and `dev-notes.md` rows).
  - [ ] Same spec: escapes HTML and table pipes; replaces only the marked region and fails on a missing or doubled marker; `built` renders the "Built — the code is the reference" banner; `retired` renders no hub and no README row and leaves files alone.
  - [ ] `journeys/journey-manifest-cli.spec.ts`: a second write changes nothing; `--check` exits non-zero on a stale output and writes nothing; a usage error exits 2.
- E2E: none.
- [ ] Coverage ≥80% on the new files (`jest --coverage` locally; Sonar does not cover this package); `tsc --noEmit` and lint clean.
- [ ] `pnpm --filter @ikaro/architecture-check journey-manifest --check` is clean on the committed pilots.

**Resolved during story-discovery (2026-12-29):**
- **Pattern:** single source → generated views; force: a journey's status is written by hand in the hub, the README and the journey tables, which can disagree.
- **Decisions:** 1. Schema → Zod, JSON manifests (user). 2. Home → `packages/architecture-check/src/journeys/` (user; Stories 14, 17 and 18 use the manifest there). The inventory files stay where they are. 3. Pilots → `manager/team` (lifecycle `built`) and `guest/book-a-class` (lifecycle `exploration`: the journey says Draft) (user). 4. Generate both the "Pages referenced" and "Prototype" tables (user). 5. A `built` hub gets the banner now; Story 17 reuses it, and excluding frozen journeys from agent context stays Story 16 (user). 6. `--check` is built here and wired into CI by Story 14; no workflow change in this story (author; a real-tree unit spec is ruled out by `docs/ENGINEERING_RULES_TESTING.md` § A unit test pins a rule on fixtures). 7. `EXISTS` requires component name and path, `GAP` a name only; hub links are structured data; retired follows `docs/DESIGN_SYSTEM.md` § 5 (reviewer-accepted).
- **Design review:** loader reads through an injected reader (as `journey-inventory.ts`); renderers are pure; CLI has the same shape as `journey-inventory-cli.ts`. Likely next changes: a screen field (schema + renderer), the Story 14 rule (imports the loader). Story 15 should consume a generated route → prototype-page file under `design-system/`, not import this package.
- **Out of scope / Non-goals:** the `journey-integrity` detector and baseline (Story 14), navigation href rewriting (Story 15), freezing other journeys (Story 17), README split and skills (Story 16), the other 32 journeys, any screen HTML edit.
- **Independent review:** Codex · 1 round · `BLOCKED_NEEDS_DECISION` (0 critical, 5 important, 1 minor); all findings accepted or settled by the user's decisions.
- **Not verified:** `/docs-audit` baseline for the two pilots has not run — run it before touching their files; whether generated hubs match the old ones in substance is judged in the PR. `guest/book-a-class.md` records Portuguese routes (`/{slug}/aulas/...`): copy as written, and flag it for `M24-S19` discovery.

### Story 14 — `journey-integrity` check with ratchet baseline ✅ Done
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors; `packages/architecture-check` detector conventions (`doc-link-integrity` as the nearest precedent); Story 13 schema; `docs/CI_TRAPS.md` (architecture-check entries).
**Dependencies:** TD78-S13
**Pattern:** detector with a baseline ratchet.

**Carried from Story 13 (discovery 2026-12-29):** run `journey-manifest --check` in CI (through this detector), so a hand edit of a generated hub, table or index row fails.

**Description:** Add a `journey-integrity` detector to `packages/architecture-check`. Rules: every manifest validates (duplicate entry route or generated output fails); every generated hub, table and README row matches the generator; every prototype `.html` other than a hub is listed in a manifest, unless its journey is `built` or `retired` or its path is in the baseline; every relative link in `journeys/**` and `prototypes/**` resolves; a path added or renamed to under a prototype folder has no Portuguese word; and no hand-written hex colour, literal `style=` colour or pasted shell in (a) any file under `prototypes/` and (b) any file **added** under `journeys/` against the merge-base with `origin/main` (untracked included, a detected rename is not an addition). Existing `journeys/` files are not checked for those three rules, even when edited. The baseline holds only the paths of files not yet in a manifest; it may only shrink, and a renamed path keeps its row. The check prints the total hex colours and inline styles for all prototypes and for the non-frozen ones (Story 20 compares them with the Problem snapshot). Register any exception in `architecture-policy.json` with owner and review date, never by wildcard.

**Prototype references:** the two pilot manifests from Story 13.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify** (under `packages/architecture-check/` unless noted):
- Create: `src/detectors/journey-integrity.ts`, `src/journeys/journey-html-rules.ts` (colour and shell rules), `src/journeys/journey-change-context.ts`, each with its `.spec.ts`; `src/journeys/journey-manifest-outputs.ts` (generation moved out of the CLI); `journey-integrity-baseline.json`.
- Modify: `src/journeys/journey-manifest.ts` and `.spec.ts` (no unlisted-file check for `built`/`retired`); `src/journeys/journey-manifest-cli.ts`; `src/catalog-change-context.ts` (share the merge-base resolution); `src/cli.ts`; `src/index.ts`.
- Modify (repo): `docs/ENGINEERING_RULES_SHARED.md` § architecture-check detectors (one line); `docs/DESIGN_SYSTEM.md` §§ 5 and 7 (CI now reads the manifests); `journeys/README.md` (adding a screen, resolving a failure).
- Verify only: `src/journeys/journey-manifest-cli.spec.ts`, `src/catalog-change-context.spec.ts`, `src/journey-inventory-scan.ts` (reused scanners), `design-system/shells/shells.manifest.json` and partials, `apps/web/design-system/pages/expand-shells.ts` (the chrome contract), `architecture-policy.json` (no exception expected; a new one needs an explicit yes).

**Acceptance criteria — product:**
- [ ] CI fails when a new prototype file uses a hex colour, links a missing file or lacks a manifest entry, and does not fail on today's existing files.

**Acceptance criteria — technical** (fixtures only; no spec reads the real `journeys/` tree; `detectors/journey-integrity.spec.ts` unless named):
- Unit — manifests and generated files:
  - [ ] passes a matching fixture tree
  - [ ] fails on an invalid manifest, a missing listed screen, a duplicate entry route and a duplicate generated output
  - [ ] fails on a hand-edited or missing generated hub, table or README row
- Unit — listing and baseline:
  - [ ] fails on an unlisted screen not in the baseline; passes a baselined one and a hub
  - [ ] passes an unlisted screen in a `built` or `retired` journey (also in `journeys/journey-manifest.spec.ts`; a missing listed file still fails)
  - [ ] fails on a stale baseline row and on an added row; passes a renamed row and the first introduction of the baseline; fails when a later deletion and recreation adds rows
- Unit — links and paths:
  - [ ] fails on a broken HTML `href`/`src`, inline Markdown link and reference-style definition; ignores external, root-absolute and fragment targets and examples in code blocks
  - [ ] fails on an added or renamed-to Portuguese prototype path; passes an unchanged or edited one
- Unit — colour and shell rules (`journeys/journey-html-rules.spec.ts`, with cases taken from real files):
  - [ ] fails on hex and a literal style colour; passes `var()` colours and `href="#top"`
  - [ ] fails on a pasted shell; passes ordinary page `nav`/`header` elements
  - [ ] passes an intact slot-shell frame and a whole fragment; fails on an edited chrome block, one that does not match the variant its `ds:include` names, and malformed markers
- Unit — what is checked:
  - [ ] fails on an added journey file (tracked or untracked, also in a `built` journey); passes an edited or renamed one with old violations; always checks `prototypes/**`
  - [ ] `journeys/journey-change-context.spec.ts`: added, modified, renamed (staged) and untracked files; an unstaged move reads as an addition; unresolved base is a finding in CI and a skip locally
- Unit — run contract:
  - [ ] zero scanned targets fails; freezing an unchanged journey leaves the all-prototype totals and lowers the non-frozen ones; both are printed
- E2E: none.
- [ ] `pnpm architecture-check` passes on the real tree and its added time is measured against `ci:fast`.
- [ ] Coverage ≥80% on changed code (`jest --coverage` locally); `tsc --noEmit` and lint clean.

**Resolved during story-discovery (2026-12-29):**
- **Pattern:** detector with a shrink-only baseline; force: manifests and the generator exist but nothing in CI reads them.
- **Decisions:** 1. Old prototype files → no colour or shell checks, even when edited; new files must be clean (decided by: user; replaces the earlier changed-file and per-journey-count wording). 2. Baseline → unlisted paths only (user). 3. Loader skips the unlisted check for `built`/`retired` (reviewer-accepted). 4. Link syntax → HTML `href`/`src`, inline Markdown, reference definitions; the inventory scanners need a definition scanner added; unsupported forms are documented (reviewer-accepted). 5. A chrome block must match the exact variant its `ds:include` names, read from `shells.manifest.json`, without importing `apps/web` (reviewer-accepted). 6. The shell rule's pass and fail cases come from the real tree first; narrow it if it flags valid markup (`docs/ENGINEERING_RULES_SHARED.md` § A new `architecture-check` detector must be decidable from source text). 7. A new screen in a journey without a manifest fails until that journey has one (product criterion and shrink-only baseline).
- **Design review:** one detector reusing the manifest loader and renderers and the inventory scanners, with a change context shared with `catalog-coverage`; not a hot path. Likely next changes: Story 18 renames (baseline rows only), Story 17 manifests (delete baseline rows).
- **Accepted limits:** a hand-written colour can be added to an existing `journeys/` file unnoticed, and a file merged clean is not rechecked when edited later (user). CSS files outside new work are not scanned. An unstaged move reads as a new file, so stage renames before checking.
- **Out of scope / Non-goals:** manifests for other journeys and freezing (Story 17), renames (Story 18), navigation href rewriting (Story 15), skills (Story 16), any screen HTML edit.
- **Independent review:** Codex · 2 rounds · final VERDICT: CHANGES_REQUESTED (0 critical, 2 important, 1 minor); all three are reflected in this contract.
- **Not verified:** zero broken links under the wider link syntax; the shell rule against the real tree; added runtime.

---

### Story 15a — TSX spec-screen authoring path (tier b), piloted on one built journey ✅ Done
**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** `docs/DESIGN_SYSTEM.md`; Story 2 decision record; Stories 11–12 patterns and shells; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model.
**Dependencies:** TD78-S02, TD78-S12, TD78-S13
**Pattern:** composition of real components with fixtures, exported to static review output.
**Carried from Story 12 (discovery 2026-12-28):** the generated shell partials link to production routes (`/dashboard/bookings`), not to prototype pages; mapping each generated nav href to its journey's prototype entry page (the old `#`/self-loop gotcha, `journeys/README.md` Part 4) is applied by the authoring path using the Story 13 manifest (changed at discovery, 2026-12-30: by a generated script in each exported page, not by rewriting at expansion).

**Also carried from Story 13 (discovery 2026-12-29):** the page expander reads a generated route → prototype-page file under `design-system/`, written from the manifests; `apps/web` does not import `packages/architecture-check`.

**Description:** Implement the tier (b) path exactly as Story 2's record decides: a prototype screen written as TSX that composes catalogued components and shells with fixture data, with a provider wrapper (locale, tenant, router stubs) and a static export so reviewers without a dev server can open it. Pilot on the **built** journey `manager/team` (its manifest marks every screen `EXISTS`), covering every screen of that manifest, so the output can be checked against the running app. Compare each screen three ways, at desktop and mobile widths: running app, old prototype, new export. Record every difference and its cause (tooling, fixture data, missing catalog entry, old-prototype drift, app defect) and fix the tooling and catalog causes until the export matches the app; the app is the reference. The comparison is a one-off local check: no committed harness and no CI screenshot job (Story 5 decision). **If Story 2 recorded that tier (b) is not viable, this story instead delivers the documented HTML-against-generated-CSS authoring path (partials, generated classes, a screen template) and the pilot uses that; the story states which branch was taken.** Missing components surface as explicit `GAP` entries, never look-alikes.

**Prototype references:** `journeys/manager/prototypes/equipe/`.
**New migration / i18n keys / env vars / feature flags:** none anticipated; copy lives in locale values in both locales.
**Files to create/modify (locked at discovery, 2026-12-30):**
- Create: `apps/web/design-system/spec-screens/` (screen definitions, typed fixtures, renderer, export writer, specs, and a `file://` browser check with its own Playwright config).
- Modify: `apps/web/design-system/shells/variants.ts`, `render-shells.tsx`, `page-topbar-state.tsx`, `shells.spec.tsx`; `design-system/shells/**` and `design-system/css/prototype.css` (regenerated).
- Modify: `packages/architecture-check/src/journeys/journey-manifest.ts`, `journey-manifest-render.ts`, `journey-manifest-outputs.ts`, `journey-manifest-cli.ts` and their specs (route map written under `design-system/`; a `prototypes/` folder in the README row; hub handoff links, stylesheet and banner).
- Modify: `journeys/manager/team.manifest.json`, `journeys/manager/team.md`, `journeys/README.md` (index row), `journeys/manager/prototypes/equipe/dev-notes.md`.
- Create (generated): `prototypes/manager/team/`, the route map under `design-system/`.
- Modify: `apps/web/package.json`, `package.json` (screen scripts); `.github/workflows/pr-tests.yml` (`prototypes/**` in the `app` filter).
- Modify or create: `docs/DESIGN_SYSTEM.md`, `design-system/README.md`, `prototypes/README.md`, a new comparison note for this story in `docs/design-system/`.
- Verify-only: `apps/web/design-system/catalog/patterns/` (`bff-stub`, `fixtures`), `apps/web/design-system/pages/expand-shells.ts`, `apps/web/vitest.config.ts`, `sonar-project.properties`.

**Acceptance criteria — product:**
- [ ] `manager/team` is clickable from its generated index, shows every state of its manifest, and a missing component is labelled `GAP` instead of imitated.
- [ ] A reviewer can open the static export without running the app.
- [ ] Each exported screen matches the running app at desktop and mobile widths, and every remaining difference is listed with its cause.
**Acceptance criteria — technical:**
- Unit (`apps/web/design-system/spec-screens/render-screens.spec.tsx`):
  - [ ] Renders a fixture screen inside the providers in pt-BR.
  - [ ] `02b` shows the duplicate-e-mail field error; `03b` and `03c` show their page feedback.
  - [ ] Typed field values and the selected role, with its topbar badge, survive serialisation.
  - [ ] A synthetic `GAP` screen is labelled, with no look-alike.
  - [ ] Every `href` resolves to an exported page through the route map or is marked unavailable; a control that is not simulated is marked.
- Unit (`apps/web/design-system/spec-screens/generate-screen-files.spec.tsx`):
  - [ ] Committed files equal a fresh render, and three runs are byte-identical.
  - [ ] One exported page per manifest screen; a missing, extra or stale file fails.
- Unit (`apps/web/design-system/shells/shells.spec.tsx`):
  - [ ] The deactivate variant has the back link and title and no bottom bar; the team list has the invite action; invite and detail have the role badge.
- Unit (`packages/architecture-check/src/journeys/journey-manifest*.spec.ts`):
  - [ ] The route map is written from the manifests; a retired journey is left out.
  - [ ] For a `prototypes/` folder the README row, both handoff links and the stylesheet are correct, and this export gets no "do not copy" banner.
- Integration / tenant isolation: none (no backend).
- E2E (local script, no CI job):
  - [ ] Over `file://`, all seven screens are reached from the generated index, invite → back and deactivate → cancel work, and axe passes on each screen.
- [ ] `journey-integrity` and `pnpm architecture-check` pass.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

**Resolved during story-discovery (2026-12-30):**
- **Pattern:** composition of real components with typed fixtures, rendered to static HTML with a drift spec (the catalog-HTML and shell-partial precedent). Force: a prototype screen cannot drift from the component it shows.
- **Decisions:** 1. Chrome → the page content inside a `ds:include` directive, expanded from the generated partials (evidence: Story 2 record D2; `journey-integrity` compares chrome byte for byte). 2. The `equipe` manifest is repointed to the export; the old HTML stays as history (user). 3. Navigation → a generated script in each page; each screen declares the production route it stands for, and a destination with no page is marked unavailable, never mapped elsewhere (user; per-screen routes reviewer-accepted). 4. Only the journey's flows are simulated (invite, deactivate, edit, back); filters, activate, resend and the rest are marked as not simulated (user). 5. One story, size L (user). 6. Export folder `prototypes/manager/team/`, because `equipe` is on the Portuguese-word list (author). 7. The new hub links the generated CSS and has no banner (Story 17 exception; reviewer-accepted). 8. The browser check is local with its own config, because the catalog config starts a Storybook server (reviewer-accepted). 9. `prototypes/**` joins the `app` filter so a hand edit runs the drift spec (author).
- **Tooling gaps to fix:** no partial for `/dashboard/team/[id]/deactivate`; the partials pass no topbar action; the invite and detail role badge is missing; the detail title fixture differs from `STAFF_MEMBER`.
- **Design review:** screen renderer → reuses the shell harness, `serialise`, `expandPage` and `bff-stub`; rejected alternative: Storybook stories as the screen source (no shell, no routing). Next changes: a new journey is one screen-definition file plus its manifest; a new drill-down route is `BottomNav` plus `DRILL_DOWN_ROWS`. Not a hot path.
- **Out of scope / Non-goals:** the planned journey (15b); skills and README split (16); freezing other journeys (17); renames (18); a CI job for browser or visual checks.
- **Independent review:** Codex, 1 round, `VERDICT: BLOCKED_NEEDS_DECISION` (0 critical, 4 important, 1 minor); all findings accepted, the open decisions settled by the user.
- **Not verified:** that serialisation keeps controlled input values and checked state; that the four screens render with only the navigation mock and BFF stub; topbar actions of other sections; no export or app comparison has been run; the standards docs were not read in full.

### Story 15b — Pilot the authoring path on one planned journey ✅ Done
**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** `docs/DESIGN_SYSTEM.md`; Story 15a's authoring path and recorded differences; Stories 11–12 patterns and shells; `docs/ENGINEERING_RULES_FRONTEND.md` § UI layer model, § The `--ba-*` exception, § Hotsite full-page components.
**Dependencies:** TD78-S15a
**Pattern:** composition of real components with fixtures, exported to static review output.

**Description:** Write the screens of the **planned** journey `guest/book-a-class` with the path Story 15a delivers. Each screen keeps the old prototype's layout and flow, is built from existing components (plus the three new branded ones below) and labels the unbuilt M24 component with a `GAP` notice. The Use Cases win where an old screen contradicts them. There is no running app to compare with, so compare with the old prototype for screens, states and navigation. Close with a verdict on the method: whether it works for built and planned journeys and which limits remain, for Stories 16 and 19. The old prototype folder is then deleted (approach 3).

**Prototype references:** the old `book-a-class` prototype folder of the guest journeys (deleted by this story).
**New migration / i18n keys / env vars / feature flags:** none. Copy for unbuilt screens is journey-local `pt-BR` and `en` JSON beside the screen definitions; no key is added to `packages/i18n`.

**Screens** (numbering may be adjusted, names stay English): `01-class-agenda` (includes a full session, UC-085), `01a` loading, `01b` empty (UC-085 A1), `01c` fetch error; `02-class-access` (anonymous guest, group of 2), `02a` invalid, `02a2` submitting, `02b` verification sent, `02b2` customer with contract (UC-086), `02b3` customer pay-per-class (UC-087); `02c-guest-verified`, `02c2` pending approval, `02d-guest-verification-expired`, `02e` session filled during verification (UC-097 A3); `03-waitlist` (one seat), `03b-waitlist-error` (duplicate, UC-090 A1), `03c` login required (UC-090 A3); `04-business-profile` (marked open scope).

**Files to create/modify** (locked at discovery; new files under `apps/web/` unless noted):
- Create: screen definitions, typed fixtures and the two locale files under `apps/web/design-system/spec-screens/journeys/`, split to stay within the lint file limits.
- Create: `branded-button`, `branded-choice-chip` and `branded-capacity-bar` under `apps/web/shared/components/hotsite/`, each with its spec, catalog entry, story and generated catalog HTML.
- Modify: `apps/web/design-system/catalog/catalog.spec.tsx` (branded entry list) and the generated catalog manifest.
- Modify: `apps/web/design-system/spec-screens/` `spec-journey.ts` (frame is dashboard or hotsite), `journeys.ts`, `render-screens.tsx` (a screen may carry both content and `GAP`; the hotsite `GAP` notice uses no dashboard colour), `render-screens.spec.tsx`, `browser/spec-screens.pw.ts` (both journeys).
- Modify: `apps/web/design-system/shells/` `variants.ts`, `hotsite-frame.tsx`, `render-shells.tsx`, `shells.spec.tsx`; regenerate the shell manifest and add studio variants (`tenant=studio`) for the signed-out and customer sessions, with studio name, tagline and contact data.
- Modify: `apps/web/design-system/css/build-prototype-css.ts` and `css.spec.ts` (scan the journey screen files only, specs and fixtures excluded); regenerate the prototype stylesheet.
- Create (generated): `prototypes/guest/book-a-class/`.
- Modify: `journeys/guest/book-a-class.manifest.json` (prototype folder, screens, hub links), `journeys/guest/book-a-class.md` (flow, folder text, open questions, the three screen notes from `dev-notes.md`), `journeys/README.md` (index row).
- Delete: the old `book-a-class` prototype folder of the guest journeys, `dev-notes.md` included.
- Modify (hrefs only): `journeys/customer/prototypes/minha-conta/08-turmas-lista.html`, `09c-turma-detail-serie.html`, `journeys/guest/prototypes/book-a-service/15-login-required.html`.
- Modify: `plan/M24-MULTIVERTICAL-CLASSES-SESSIONS.md` (references to the old folder), `docs/DESIGN_SYSTEM.md` (the planned-journey exception to "not drawn as a look-alike", the deleted-folder and `dev-notes.md` lifecycle text, the authoring path), `docs/ENGINEERING_RULES_FRONTEND.md` (the three primitives).
- Create: a verdict note for this story in the `docs` design-system folder.
- Verify-only: the generated route map under the design-system root (no entry route), the Story 14 baseline (no rows for this journey), the Story 1 inventory snapshot (keeps old paths by design).

**Acceptance criteria — product:**
- [ ] The journey is clickable from its generated index and shows every screen listed above; every unbuilt component is labelled `GAP`.
- [ ] A written verdict states what the method can and cannot do.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `render-screens.spec.tsx`: a signed-out screen and a customer screen get the matching studio hotsite shell, header and footer identity included, and the dashboard frame is unchanged.
  - [ ] Same spec: a screen with content and a gap renders both.
  - [ ] Same spec or a journey spec: group quantity is capped by remaining capacity; a group pays in person; the free first class is offered only to a solo guest; a logged-in customer without a contract sees no e-mail verification; the waitlist is one seat; a guest must log in to join it; post-verification outcomes are confirmed, pending approval and session filled.
  - [ ] A journey spec renders in both `pt-BR` and `en`, with real messages still resolving (nested keys included), and the two locale files have the same keys.
  - [ ] `shells.spec.tsx`: the studio variants carry the studio data and every existing variant is byte-identical.
  - [ ] `css.spec.ts`: a class used only in a journey screen is compiled; one used only in a spec or fixture is not.
  - [ ] `branded-button`, `branded-choice-chip`, `branded-capacity-bar` specs: variants, disabled and focus; chip accessible name, `aria-pressed` and keyboard; capacity value and accessible meaning; tenant tokens only.
  - [ ] `generate-screen-files.spec.tsx` and `generate-shell-files.spec.tsx`: committed output equals a fresh render, one page per manifest screen.
- Integration / tenant isolation: none (no backend).
- E2E (local script over `file://`, no CI job):
  - [ ] Every screen opens from the index and passes axe at 1280 and 390 px.
  - [ ] Every navigation branch works: full session to waitlist login, both access tabs, contract and pay-per-class confirmation, verification sent, expired, confirmed, pending and filled. Controls that are not simulated (day strip, filters) are marked.
- [ ] `journey-integrity` and `pnpm architecture-check` pass; the tenant hotsite pages are unchanged.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

**Resolved during story-discovery (2026-12-31):**
- **Pattern:** composition of real components with typed fixtures, rendered to static HTML with a drift spec (15a). Force: a prototype screen cannot drift from the components it shows.
- **Decisions:** 1. Unbuilt screens → composed from real components with a `GAP` notice (decided by: user). 2. Missing pieces → three shared catalogued branded components; existing hotsite pages are not migrated onto them; hours, empty and loading states, team avatars and the bottom bar are composed inside the screens (user). 3. Copy → journey-local `pt-BR` and `en`, exported in `pt-BR` (user). 4. `dev-notes.md` → dropped, its screen notes move into the journey `.md` (user). 5. `04-business-profile` → migrated, open scope (user). 6. Header and footer → studio shell variants (user). 7. Old screens that contradict UC-085/087/088/090/097 → the UCs win (evidence: `docs/USE_CASES.md`). 8. Browser check local only (15a decision 8). 9. `03b-waitlist-erro` → `03b-waitlist-error` (`english-names` word list).
- **Design review:** guest frame → the existing generated hotsite shells plus two studio variants; screens → the 15a exporter; next changes: M24-S19 swaps drafted markup for its components, a new tenant-branded journey is one definition plus its manifest. Not a hot path.
- **Out of scope / Non-goals:** building the M24 class components or routes; new keys in `packages/i18n`; migrating existing hotsite pages to the new components; simulating the day strip or filters; skills and README split (16); other journeys (17, 19).
- **Independent review:** Codex, 2 rounds; round 1 `BLOCKED_NEEDS_DECISION` (settled by the user), round 2 `CHANGES_REQUESTED` (0 critical, 4 important, 1 minor), all accepted and reflected here.
- **Not verified:** nothing has been rendered, so hotsite components inside the exporter, axe results and the new components' palette contrast are unknown; the `/docs-audit` baseline for this journey has not run (run it before editing `journeys/`, and use `/prototype`).

**As shipped (differences from the locked contract):**
- Added screens `02b4` (awaiting staff), `02b5` (confirmed below the threshold), `02f` (sign in) and `03c`, so every branch is reachable by click and both UC-087 outcomes are shown.
- `journey-integrity` no longer judges the colours of a page under `prototypes/` that carries the exporter's header, because the product's own components emit fixed colours; `generate-screen-files.spec.tsx` fails a page that claims the header outside a listed journey.
- Also modified: `.prettierignore` (the generated folder), `design-system/README.md`, and two citations of the deleted folder in this document.
- Changed after the PR opened, on the user's review of old against new screens: decision 5 is reversed (`04-business-profile` dropped, no use case or story covers it); the cases without a screen were drawn (`02b7` UC-086 A1, `02b8` and `02f2` UC-087 A1, `03e` and `03f` UC-090 step 1, `03g` UC-090 A2, `03h` to `03j` the same choice after a class fills during verification, `02b9` UC-087 A2); success, waiting and warning states are told apart, through a `warning` variant of `BrandedFeedbackMessage`.

### Story 16 — Skills, README split and agent-context updates ✅ Done
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `.claude/commands/prototype.md`; `.agents/skills/prototype/SKILL.md`; `.agents/skills/create-discovery/SKILL.md`; `.copilot/context.md` §15; `journeys/README.md`; `docs/AGENT_CONTEXT_TRAP_SCENARIOS.md` § How to edit `context.md`.
**Dependencies:** TD78-S14, TD78-S15a, TD78-S15b
**Pattern:** one canonical doc per concern, others point at it.

**Description:** Update the agent and human entry points to the new workflow. `/prototype` and the `create-discovery` skill load `docs/DESIGN_SYSTEM.md`, build new prototypes in `prototypes/` from the catalog and generated CSS (never hand-aligning old HTML, per approach 3), record a missing component as a `GAP` instead of inventing a look-alike, distinguish prototype simulation from production behaviour, never copy from a not-yet-migrated prototype under `journeys/`, and keep the journey `.md`-before-prototype order and the `/docs-audit` baseline. Split `journeys/README.md` into: the spec (folder structure, journey file template, mermaid conventions, workflow), a pointer to `docs/DESIGN_SYSTEM.md` for assets and patterns, and an archived lessons log (the Part 4 items that Story 12 made obsolete are removed, the rest kept short). Update `.copilot/context.md` §15 and §10 loading table (write to `.copilot/context.md` directly, never through the symlinks) so not-yet-migrated prototypes are in the "never load" set and the design-system doc is in the frontend loading rows. Edit `docs/DEFINITION_OF_DONE.md` only for the journey GAP-status rule that now reads the manifest. State plainly what the checks cannot prove.

**Carried from Story 13 (2026-12-29):** the skills must work with journey manifests (generated hub, Status line, tables and README row). `/prototype`, `/docs-audit` and `docs/DEFINITION_OF_DONE.md` already carry a short rule; keep it through the rewrite and check `/discovery-to-milestone` too.

**Carried from Story 14 (2026-12-30):** `/prototype` Step 3 still takes content classes from `journeys/shared/tokens.css`, while a new screen's shell links `design-system/css/prototype.css`, which lacks some of them (`filter-tabs`, `list-avatar`). Decide how a new screen styles its content and say so in the skills.

**Carried from the docs audit (2027-01-01):** say when a screen is hand-built HTML from the catalog and when it is exported from React (`apps/web/design-system/spec-screens/`). `/create-discovery` output stays in `docs/discovery/<NAME>/prototype/` (its hard rule): "build new prototypes in `prototypes/`" above applies to `/prototype`, and discovery prototypes may only use the design-system CSS and shells. `.claude/commands/create-discovery.md` is part of the skill pair to edit, and `.agents/skills` copies are regenerated with `scripts/codex-skill.sh`. `docs/DESIGN_SYSTEM.md` §§ 4, 7 and 14 were brought up to approach 3 by the audit; recheck them here.

**Prototype references:** none.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- modify: `docs/DESIGN_SYSTEM.md` (the one canonical home of the prototype workflow rules: §§ 5, 7, 13, 14, 15 and one short section on building a prototype screen), `journeys/README.md` (short spec; the `When to load`/`Tags` header and the Index table stay).
- create: `LEGACY_PROTOTYPES.md` in `journeys/` (rules still needed to edit old pages; deleted by Story 20).
- modify: `.claude/commands/prototype.md`, `create-discovery.md`, `discovery-to-milestone.md` (§ 2c and the prototype-references line), `docs-audit.md`, `implement-story.md`, `story-discovery.md` (4k), `pre-pr.md` (the screen review row); verify-only or small: `pr-review.md`.
- modify: the matching `.agents/skills/*/SKILL.md`, only by running `bash scripts/codex-skill.sh`.
- modify: `.copilot/context.md` (§§ 10, 15, 17), `packages/architecture-check/agent-context-policy.json` (budgets; needs the user's explicit yes).
- modify: `docs/DEFINITION_OF_DONE.md`, `docs/ANTI_PATTERNS.md` (the `tokens.css` class-name row), `docs/ENGINEERING_RULES_FRONTEND.md` (the feedback reference that names an old prototype), `design-system/README.md`, `prototypes/README.md`.
- create: `packages/architecture-check/src/detectors/skill-mirror.ts` and `skill-mirror.spec.ts`; modify: `packages/architecture-check/src/cli.ts`, `src/index.ts`.
- modify: this TD file.
- **Added at implementation (user's request, 2027-01-01):** the whole of `.copilot/context.md` was trimmed, not only §§ 10, 15 and 17, and every size budget lowered. Its review-time traps moved to `.claude/commands/pr-land.md` and `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § 7, with `docs/AGENT_CONTEXT_TRAP_SCENARIOS.md` repointed; the detector is also listed there and in `docs/ENGINEERING_RULES_SHARED.md`.

**Acceptance criteria — product:**
- [ ] An agent asked for a new prototype finds `docs/DESIGN_SYSTEM.md`, builds in `prototypes/`, flags a missing component and does not copy from a not-yet-migrated prototype.
- [ ] `journeys/README.md` is a short spec; nothing rule-bearing is lost (every removed rule is either moved, made obsolete with a reason, or enforced by Story 14).
**Acceptance criteria — technical:**
- Unit (`skill-mirror.spec.ts`):
  - [ ] A `.claude/commands/<name>.md` whose `.agents/skills/<name>/SKILL.md` differs is a finding.
  - [ ] A command with no mirror is a finding.
  - [ ] Identical pairs, and a Codex-only skill with no command, give no finding.
- [ ] The detector is registered in the CLI and `pnpm architecture-check` passes on the real tree, including the `.copilot/context.md` guard (budgets, anchors, symlinks).
- E2E: none.
- [ ] One throwaway journey is run end to end and then removed: manifest, hand-built page with `ds:include` and catalog markup, `design-system:pages`, `journey-manifest`, `architecture-check`, screenshots at 390 and 1280; the discovery-promotion path of `discovery-to-milestone.md` § 2c is walked too. Result in the PR body.
- [ ] The same run walks a screen added to an unmigrated journey (manifest written first, old screens and links kept) and a screen added to an exported journey through its screen definition, and runs `pnpm design-system:screens:check`.
- [ ] A fresh agent asked to prototype one screen, given only the docs, follows the new workflow. Result in the PR body.
- [ ] The PR body lists each rule removed from `journeys/README.md` as moved, obsolete (with reason) or enforced.
- [ ] `docs/DESIGN_SYSTEM.md` states what the checks cannot prove.

**Resolved during story-discovery (2027-01-01):**
- **Pattern:** one canonical doc per concern; `docs/DESIGN_SYSTEM.md` owns the prototype workflow rules, `journeys/README.md` owns the journey spec, skills point and do not restate.
- **Decisions:**
  1. Old prototype HTML before migration → may be edited in place for a story's changes; never copied into a new journey; readable as a reference for flow and states only when a story or journey cites it (not in default context) (decided by: user; the reviewer preferred keeping the no-edit rule).
  2. Hand-written HTML is a throwaway exploration; from `Approved` on, a new journey is spec screens exported from the real components, with a `GAP` notice for an unbuilt piece, so nothing is converted at ship. `/discovery-to-milestone` promotion authors the screen definitions and may write them, their fixtures and their locale files, the same code exception `/prototype` has. A context the exporter cannot draw yet (customer account, login) stays hand-written under `prototypes/` until Story 18a, and a story shipping such a screen depends on Story 18a and exports it. The shipping story of an exported `GAP` screen swaps the drafted piece for the real component. No generator change (decided by: user at the second review, replacing "export when the feature ships").
  3. Undefined CSS class on a hand-built page → no check: the pages are throwaway, exported pages are already checked (`generate-screen-files.spec.tsx`), and the screenshot step shows it. The limit is documented (decided by: user).
  4. Every new prototype goes to `prototypes/`, including discovery promotion of a new journey; `/create-discovery` output stays in `docs/discovery/<NAME>/prototype/` (evidence: Chosen approach 2; this story's audit note).
  5. Content of a hand-written page (a sketch, or a context awaiting Story 18a): markup from `design-system/catalog/`, only classes `design-system/css/prototype.css` defines, never `journeys/shared/tokens.css` (evidence: its classes are absent from the compiled stylesheet).
  6. Exported or hand-built → an exported page is the one with the exporter header; only those are never hand-edited (evidence: `journey-integrity.ts` `EXPORTED_PAGE`).
  7. Skill copies cannot diverge → a detector over every command and its mirror; vendored skill folders are out of scope. Symlinks are out: `scripts/codex-skill.sh` replaces them with copies (evidence; the reviewer would cover only edited pairs).
  8. A journey is authored one way at a time, because its manifest has one `prototypeDir`: a screen added to an unmigrated journey goes in its old folder (new-file rules: `ds:include`, design-system classes, listed in the manifest, which is written for all its screens first if missing); a screen added to an exported journey goes through its screen definition, never by hand (evidence: `journey-manifest.ts`, `generate-screen-files.spec.tsx` "no more and no less").
  9. A journey becomes `built` only when all its screens have shipped; until then each screen's `EXISTS`/`GAP` in the manifest says which is real (evidence: manifest per-screen status).
  10. The rules for screens that ship are review-enforced, so they are written at every entry point: `story-discovery.md` 4k, `implement-story.md`, `pre-pr.md`, `docs/DEFINITION_OF_DONE.md` (look up the shipped route in the manifests, not only the story's references).
- **Design review:** skill-mirror detector, sibling of `detectors/agent-context-file.ts`; no port, not a hot path.
- **Out of scope / Non-goals:** manifests for the other journeys (17), path renames and the pt-BR naming note in `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (18), exporter frames (18a), migration (19), a stylesheet class check, a banner for hand-built hubs.
- **Independent review:** Codex through `/external-review`, 1 round on the draft, `BLOCKED_NEEDS_DECISION` (0 critical, 5 important, 1 minor); decisions 1 to 3 settle it.
- **Not verified:** whether catalog HTML sits cleanly in a `ds:include` slot (check in the throwaway run first); that the stale-mention sweep is exhaustive (redo it by meaning at implementation).

---

## Phase 4 — Rollout from the inventory

### Story 17 — Classify the journeys and plan the migration ✅ Done
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/DESIGN_SYSTEM.md` §§ 5, 13; `.claude/commands/prototype.md` § Migrating a built journey; Story 1 inventory (re-run to a scratch folder, not committed).
**Dependencies:** TD78-S13, TD78-S14
**Pattern:** plain documentation: one migration table, one shared procedure.

**Description:** Only two journeys have a manifest, and the others cannot get a generated one: the schema needs an `EXISTS`/`GAP` status per screen and a component path per built screen, which the old HTML mostly does not record. So this story writes no manifest. It adds to Story 19 a migration table of all 34 journeys: journey, old folder or folders, old screen count, what happens (migrate, delete old HTML only, clean up only, nothing), whether it needs the Story 18a frames (customer account and both logins), its parts and their story ids, and the order. Screen status is not recorded here: each migration decides it screen by screen against the code.

**Prototype references:** all journeys in the Story 1 inventory.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- modify: this TD file (the table, in Story 19).
- verify only: `journeys/**/prototypes/**`, `packages/architecture-check/**` (nothing changes).

**Acceptance criteria — product:**
- [ ] Every journey is in the table with what happens to it; no old prototype folder is left out.
- [ ] No prototype HTML changes.

**Acceptance criteria — technical:**
- Unit: none (documentation only).
- E2E: none.
- [ ] The table's journeys equal the 34 journey `.md` files under `journeys/` (not `use-cases.md`, `README.md`, `LEGACY_PROTOTYPES.md`).
- [ ] A file-by-file comparison, not only totals, assigns every file under `journeys/*/prototypes/` to a row, including nested folders (`manager/prototypes/hotsite/editor-vision`, `hotsite-impl`) and `manager/prototypes/lead-form`, which belongs to `manager/lead-form-config` although the inventory reports it without a journey.
- [ ] Story ids are unique, and each part of a split journey depends on the one before it.
- [ ] `pnpm architecture-check` passes; `git diff --stat` shows no prototype file.

**Resolved during story-discovery (2027-01-02):**
- **Pattern:** none: one table and one shared procedure. Force: nothing temporary is built around HTML that will be deleted.
- **Decisions:**
  1. No manifests are generated; each migration writes its journey's manifest (decided by: user).
  2. Completeness is proved inside each migration by the `/prototype` § Migrating a built journey map, approved by the user; no ledger file or CI check (user).
  3. `manager/form-actions`, `customer/form-actions` and `manager/feedback-pane` keep their `.md`; only their old HTML is deleted, after a state-by-state comparison with the catalog patterns. No journey is retired (user).
  4. Split above about 25 screens into stories `TD78-S19a`, `S19b` and so on, then `S19aa`, `S19ab` after `S19z`; all stay under Story 19 (user).
  5. A split journey's old folder stays untouched until its last story deletes it; the first story maps all old screens and assigns each to a part (user; `journey-integrity` already skips a `historyDir` folder).
  6. No new "the code is the reference" banner on old hubs (user).
  7. Each cut story is written with `/create-story` just before it is picked up, so its file list is read from the folder as it is then (user).
  8. The six hotsite templates are validated and in use on staging, so the hotsite migration does not wait on a sign-off (user).
- **Design review:** no new component.
- **Out of scope / Non-goals:** migrating any screen, writing any manifest or cut story, renames (18), frames (18a).
- **Independent review:** Codex through `/external-review`, 1 round, `BLOCKED_NEEDS_DECISION` (0 critical, 7 important, 1 minor); its decisions are 3 to 8 above. It preferred moving the hotsite mockups to a permanent home; decision 8 removes the need.
- **Not verified:** that the catalog patterns show every state the three pattern journeys draw (their migration checks it); that nothing builds from `hotsite-impl/` (the hotsite migration checks it); the number of parts per large journey.

### Story 18 — English paths in `journeys/` ✅ Done
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/ANTI_PATTERNS.md` (english-names); `packages/architecture-check` `english-names` detector; Story 1 inventory (list of Portuguese segments); Story 14.
**Dependencies:** TD78-S14
**Pattern:** plain rename: `git mv`, a one-off reference replace and a path rule in the existing gate, with no redirects.

**Description:** Rename the Portuguese names of the journey `.md` files, and of the one manifest that has such a name, under `journeys/`, and rewrite every inbound link, citation and manifest id. The approved names: `customer/minha-conta` → `customer/my-account`, `customer/reservar-aula` → `customer/book-a-class`, `manager/configuracoes` → `manager/settings`, `manager/equipe` (manifest and its id included) → `manager/team`, `manager/turmas` → `manager/classes`, `staff/turmas` → `staff/classes`, `staff/fidelidade` → `staff/loyalty`, `staff/horarios` → `staff/schedule`, `staff/servicos` → `staff/services`. Old prototype folders and their files are not renamed (Story 19 deletes them), but their links to renamed documents are rewritten. Visible copy inside prototypes stays pt-BR. Use `git mv` so history follows. The replace runs once and no script is committed. `english-names` judges the path names (and only the paths) under `journeys/`, old prototype folders excepted, and under `prototypes/`; the `journey-integrity` rule that fails a newly added or renamed-to Portuguese prototype path stays, so a new Portuguese file inside an old folder still fails.

**Prototype references:** the journey documents and manifests with Portuguese names in the Story 1 report.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- rename: the nine journey `.md` files above and `journeys/manager/equipe.manifest.json`.
- modify (references): `journeys/README.md`, the journey documents, `use-cases.md` lists and old prototype notes and hubs that link to a renamed file; `plan/` (M13, M18, M21–M25); `td/TD51-GENERAL-FIXES.md` and this TD (the Story 19 table included); `docs/DESIGN_SYSTEM.md`, `docs/design-system/td78-s15a-comparison.md`, `docs/design-system/td78-s15b-verdict.md`, `docs/discovery/multivertical-booking/prototype/` notes; `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md` (the naming note: old folders keep their names until migrated); `.claude/commands/docs-audit.md`, `.claude/commands/story-discovery.md` and their `.agents` mirrors (`bash scripts/codex-skill.sh`); `design-system/README.md`; `apps/web/design-system/spec-screens/journeys/manager-team.tsx`, `apps/web/design-system/spec-screens/spec-journey.ts`.
- regenerate, in the order `design-system/README.md` documents: manifest outputs and the exported team hub (`prototypes/manager/team/index.html`).
- modify (gate): `packages/architecture-check/src/detectors/english-names.ts` and `.spec.ts`, `detectors/journey-integrity.spec.ts`, `packages/architecture-check/architecture-policy.json` (add `configuracoes`, `turmas`, `fidelidade`, `horarios`, `reservar`, `aula` to `portugueseWords`; approved by the user).
- verify only: `archive/`, `docs/design-system/inventory.json` and `.md` (historical snapshot), `packages/architecture-check/src/journey-inventory.spec.ts` (invented fixtures), `journey-integrity-baseline.json`.

**Acceptance criteria — product:**
- [ ] No Portuguese path segment remains under `journeys/` (old prototype folders awaiting Story 19 excepted) or `prototypes/`, and no document links to an old path.

**Acceptance criteria — technical:**
- Unit:
  - [ ] `english-names.spec.ts`: a Portuguese journey document name under `journeys/` fails.
  - [ ] `english-names.spec.ts`: a Portuguese name under `prototypes/` fails.
  - [ ] `english-names.spec.ts`: a file in an existing old folder `journeys/*/prototypes/` passes.
  - [ ] `journey-integrity.spec.ts`: a new Portuguese-named file inside an old prototype folder still fails.
- Integration / Tenant isolation / E2E: none (no runtime code).
- [ ] The existing generator and screen checks pass after regeneration: manifest, README index, hub and screen definition agree on `manager/team`.
- [ ] `pnpm architecture-check` passes (`doc-link-integrity`, `journey-integrity`, `english-names`).
- [ ] A repository-wide search finds no old journey path or id, plain-text citations included, except in `archive/`, the two inventory snapshots and the inventory spec fixtures.

**Resolved during story-discovery (2027-01-02):**
- **Pattern:** none: plain composition. Force: the rename runs once, so no tool is built around it.
- **Decisions:**
  1. The nine names in the description (decided by: user).
  2. One-off replace instead of the rewrite script and its spec (user).
  3. Path rule in `english-names`; `journey-integrity` keeps its new-path rule; the six words go into the policy file (user; reviewer preferred keeping both boundaries).
  4. The old-name search covers journey paths and ids, not the words, and excepts the historical snapshots (user).
  5. The spec for an unchanged baseline count is dropped: no baseline row names a renamed file, and `journey-integrity.spec.ts` already passes a renamed row (user).
- **Design review:** no new component.
- **Out of scope / Non-goals:** renaming old prototype folders or their files (Story 19), rewriting `archive/` or the inventory snapshots, changing pt-BR visible copy.
- **Independent review:** Codex through `/external-review`, 1 round, `BLOCKED_NEEDS_DECISION` (0 critical, 6 important, 1 minor); its points are reflected above and its decisions are 1 to 5.
- **Not verified:** generators and tests were not run; the reference file list needs one more sweep at implementation. The class routes are planned (the staff one is `/dashboard/classes/staff`).

### Story 18a — Frames for the journeys the exporter cannot draw yet
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/DESIGN_SYSTEM.md`; Stories 12, 15a and 15b.
**Dependencies:** TD78-S15b
**Pattern:** reuse of the generated shell partials by the screen exporter.

**Description:** The exporter draws the dashboard frame, and Story 15b adds the public hotsite frame. Add the frames still missing for migration: the customer account shell, and any other (for example login pages) the manifests or inventory show. Prove each with one exported screen compared with the running app.

**Prototype references:** `journeys/customer/prototypes/`.
**New migration / i18n keys / env vars / feature flags:** none anticipated.
**Files to create/modify:** the exporter and fixtures in `apps/web/design-system/`; the pilot's exported HTML under `prototypes/`.

**Acceptance criteria — product:**
- [ ] Every design context a journey uses can be exported with its own frame.
**Acceptance criteria — technical:**
- Unit: the exporter spec covers each new frame.
- E2E: none; the comparison with the app is a local one-off.
- [ ] `journey-integrity` passes; the tenant hotsite is unchanged.

### Story 19 — Migrate every journey to the design system (container for Stories 19a to 19e)
**Agent:** frontend-ts
**Complexity:** L (container — not runnable; `/story-discovery` operates on Stories 19a to 19e)
**Docs to load:** `docs/DESIGN_SYSTEM.md`; Story 1 inventory; Stories 11–15b patterns and authoring path; `journeys/README.md`.
**Dependencies:** TD78-S10, TD78-S16, TD78-S17, TD78-S18, TD78-S18a
**Pattern:** regenerate per journey, driven by the manifest and `journey-integrity`.

**Description:** Handle every journey as its Story 17 table row says. Migrate each *migrate* row, shipped and planned, to `prototypes/` with the Story 15a path, preserving navigation, business intent and every meaningful state. For a built journey the running app is the reference; for a planned one the old prototype and the journey `.md` are. Each migration writes the journey's manifest and deletes its old HTML in the same change (including folders already replaced, such as `equipe`): repoint the manifest if there is one, move the screen notes of `dev-notes.md` into the journey `.md` and delete it, update links and story citations and drop its baseline rows. This story is a **container** for five stories grouped by user type: 19a manager operations, 19b staff, 19c billing and platform operator, 19d guest, 19e customer and logins. Each journey inside them is handled on its own: its own screen map approved by the user, its own commit and a click-through smoke. The five run one at a time, in order, not through `/run-batch`: they share the journey registry, the README index, the compiled stylesheet, the route map and the baseline. No journey may silently drop out; an unresolved defect is fixed or agreed as a separately scoped dependency with the story held blocked until the user accepts it.

**Procedure:** `/prototype` § Migrating a built journey and `design-system/README.md` § Writing spec screens.
**Each of the five stories checks (from `docs/design-system/td78-s15b-verdict.md`, load it at discovery):** the frame the journey needs exists (dashboard, hotsite, or one Story 18a adds); a new tenant needs two shell variants (`shells/hotsite-frame.tsx`, `shells/variants.ts`); fixtures are `*.fixture.ts`; classes the screens use live in the journey folder; the export is `pt-BR`.
**Known inbound link:** `docs/discovery/smart-onboarding/prototype/` links into `journeys/manager/prototypes/equipe/`; Story 19a repoints those links.

**Migration table (Story 17).** Every journey and every old prototype folder, in run order; screens are the `.html` files other than `index.html` on 2027-01-02, nested folders included. Each migration re-reads its folder, which may have changed since. 33 journeys with old pages, in five stories; `guest/book-a-class` is already migrated.

- **Dependencies:** every row needs `TD78-S10`, `S16`, `S17` and `S18`; a row marked "yes" also needs `S18a`; a row marked "confirm" is on hotsite routes, and its story checks before it starts whether any screen needs the customer-account or login frame.
- **Actions:** *migrate* follows `/prototype` § Migrating a built journey; *delete HTML* compares each old screen and state with the catalog patterns, moves what the code does not say from `dev-notes.md` into the kept journey `.md`, and deletes the old folder; *clean up* checks the old `equipe` screens against the exported ones, moves any remaining `dev-notes.md` note the same way, then deletes the old folder; *nothing* is already migrated.
- **Order:** 19a to 19e; the three *delete HTML* rows come first in 19a because the `feedback-pane` hub links into folders that are migrated later. Any story that deletes a folder repoints the links into it.
- **Names:** journey names are the English ones `TD78-S18` gave them; old prototype folders keep theirs until migrated. Each migration picks the English folder name under `prototypes/`.
- **Also in the old folders:** `manager/hotsite` holds `editor-vision/` and `hotsite-impl/` (design reference and about 78 MB of images). Story 19a decides each in the map and checks that nothing builds from them.
- **Not in this table:** `journeys/shared/` (removed by Story 20) and the prototypes under `docs/discovery/`, which this TD does not migrate.

| Order | Journey | Old folder (`journeys/…`) | Screens | What happens | Needs 18a | Story ids |
|---|---|---|---|---|---|---|
| 1 | `manager/form-actions` | `manager/prototypes/form-actions` | 17 | delete HTML | no | S19a |
| 2 | `customer/form-actions` | `customer/prototypes/form-actions` | 8 | delete HTML | no | S19a |
| 3 | `manager/feedback-pane` | `manager/prototypes/feedback-pane` | 9 | delete HTML | no | S19a |
| 4 | `manager/team` | `manager/prototypes/equipe` | 7 | clean up | no | S19a |
| 5 | `manager/onboarding` | `manager/prototypes/onboarding` | 2 | migrate | no | S19a |
| 6 | `manager/lead-form-config` | `manager/prototypes/lead-form` | 4 | migrate | no | S19a |
| 7 | `manager/settings` | `manager/prototypes/configuracoes` | 5 | migrate | no | S19a |
| 8 | `manager/lead-form-submissions` | `manager/prototypes/leads` | 5 | migrate | no | S19a |
| 9 | `manager/resources` | `manager/prototypes/resources` | 6 | migrate | no | S19a |
| 10 | `staff/classes` | `staff/prototypes/turmas` | 7 | migrate | no | S19b |
| 11 | `staff/loyalty` | `staff/prototypes/fidelidade` | 8 | migrate | no | S19b |
| 12 | `manager/classes` | `manager/prototypes/turmas` | 9 | migrate | no | S19a |
| 13 | `manager/scheduling-exceptions` | `manager/prototypes/scheduling-exceptions` | 10 | migrate | no | S19a |
| 14 | `staff/schedule` | `staff/prototypes/horarios` | 16 | migrate | no | S19b |
| 15 | `staff/services` | `staff/prototypes/servicos` | 20 | migrate | no | S19b |
| 16 | `manager/hotsite` | `manager/prototypes/hotsite` | 30 | migrate | no | S19a |
| 17 | `staff/agenda` | `staff/prototypes/agenda` | 40 | migrate | no | S19b |
| 18 | `manager/billing` | `manager/prototypes/billing` | 57 | migrate | no | S19c |
| 19 | `platform/prices` | `platform/prototypes/prices` | 20 | migrate | no | S19c |
| 20 | `platform/accounts` | `platform/prototypes/accounts` | 41 | migrate | no | S19c |
| 21 | `guest/unpublished-hotsite` | `guest/prototypes/unpublished-hotsite` | 1 | migrate | no | S19d |
| 22 | `guest/ask-chatbot` | `guest/prototypes/ask-chatbot` | 6 | migrate | no | S19d |
| 23 | `guest/service-detail` | `guest/prototypes/service-detail` | 6 | migrate | no | S19d |
| 24 | `guest/submit-info` | `guest/prototypes/submit-info` | 6 | migrate | no | S19d |
| 25 | `guest/submit-lead-form` | `guest/prototypes/lead-form` | 11 | migrate | no | S19d |
| 26 | `guest/ikaro-trial` | `guest/prototypes/ikaro-trial` | 16 | migrate | no | S19d |
| 27 | `guest/book-a-service` | `guest/prototypes/book-a-service` | 55 | migrate | no | S19d |
| 28 | `customer/submit-lead-form` | `customer/prototypes/lead-form` | 2 | migrate | confirm | S19e |
| 29 | `customer/book-a-class` | `customer/prototypes/reservar-aula` | 10 | migrate | confirm | S19e |
| 30 | `customer/login` | `customer/prototypes/login` | 11 | migrate | yes | S19e |
| 31 | `staff/login` | `staff/prototypes/login` | 11 | migrate | yes | S19e |
| 32 | `customer/book-a-service` | `customer/prototypes/book-a-service` | 24 | migrate | confirm | S19e |
| 33 | `customer/my-account` | `customer/prototypes/minha-conta` | 77 | migrate | yes | S19e |
| 34 | `guest/book-a-class` | — | 0 | nothing | no | — |

**Prototype references:** every journey in the Story 17 table.
**New migration / i18n keys / env vars / feature flags:** per story; copy in both locales.
**Files to create/modify:**
- Per story (19a to 19e): screens and fixtures in `apps/web/design-system/`, the export under `prototypes/`, the manifest, the journey `.md`, the deleted old folder; production files only for proven defects.

**Acceptance criteria — product:**
- [ ] Every *migrate* journey is exported from the design system, with its manifest, states and journey `.md` accurate; no journey in the table keeps old HTML.
- [ ] Proposed and shipped behaviour remain distinguishable; planned screens that need an unbuilt component say so (`GAP`).
**Acceptance criteria — technical:**
- Unit: per story.
- E2E: per journey, a click-through smoke with axe.
- [ ] `journey-integrity` clean for every covered journey; baseline did not grow.

### Story 19a — Migrate the Manager operations journeys to the design system
**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** `docs/DESIGN_SYSTEM.md` §§ 5, 9, 13; `.claude/commands/prototype.md` § Migrating a built journey; `design-system/README.md` § Writing spec screens; `docs/design-system/td78-s15b-verdict.md`; each journey's `.md`.
**Dependencies:** TD78-S10, TD78-S16, TD78-S17, TD78-S18
**Pattern:** regenerate per journey, driven by the manifest and `journey-integrity`.

**Description:** Handle these 12 journeys (112 old screens on 2027-01-02) as their action says (Story 19 § Actions). For *migrate*, the running app is the reference for a built screen and the old page plus the journey `.md` for a planned one; export to `prototypes/<actor>/<slug>/`, write the manifest, move the screen notes of `dev-notes.md` into the journey `.md`, delete the old folder, repoint every link and citation (`git grep`) and drop the folder's `journey-integrity-baseline.json` rows. Work one journey at a time, one commit per journey, and never start deleting a journey's old folder before the user has approved that journey's map of old screens and states to new ones. A journey that stalls is fixed, or moved to a separately scoped story while this story stays blocked until the user accepts that; it is never dropped silently. The five stories run one at a time, in order, not through `/run-batch`: they share the journey registry, the browser suite, the route map, the stylesheet, the README index and the baseline.
- `manager/feedback-pane`, `manager/form-actions` and `customer/form-actions` go first: the `feedback-pane` hub links into folders migrated later.
- Repoint the `docs/discovery/smart-onboarding/prototype/` links into `manager/prototypes/equipe/` when that folder is deleted.
- `manager/prototypes/hotsite` holds `editor-vision/` and `hotsite-impl/` (design reference and about 78 MB of images): decide each in the journey's screen map and check that nothing builds from them.
- `journeys/manager/team.manifest.json` already exists: remove or reconcile its `historyDir` when `equipe` is deleted.

| Journey | Old folder | Screens | Action |
|---|---|---|---|
| `manager/form-actions` | `journeys/manager/prototypes/form-actions` | 17 | delete HTML |
| `customer/form-actions` | `journeys/customer/prototypes/form-actions` | 8 | delete HTML |
| `manager/feedback-pane` | `journeys/manager/prototypes/feedback-pane` | 9 | delete HTML |
| `manager/team` | `journeys/manager/prototypes/equipe` | 7 | clean up |
| `manager/onboarding` | `journeys/manager/prototypes/onboarding` | 2 | migrate |
| `manager/lead-form-config` | `journeys/manager/prototypes/lead-form` | 4 | migrate |
| `manager/settings` | `journeys/manager/prototypes/configuracoes` | 5 | migrate |
| `manager/lead-form-submissions` | `journeys/manager/prototypes/leads` | 5 | migrate |
| `manager/resources` | `journeys/manager/prototypes/resources` | 6 | migrate |
| `manager/scheduling-exceptions` | `journeys/manager/prototypes/scheduling-exceptions` | 10 | migrate |
| `manager/classes` | `journeys/manager/prototypes/turmas` | 9 | migrate |
| `manager/hotsite` | `journeys/manager/prototypes/hotsite` | 30 | migrate |

**Prototype references:** the old folders above.
**New migration / i18n keys / env vars / feature flags:** screen copy that has no key yet goes in both locales; nothing else.
**Files to create/modify:**
- create, per *migrate* journey: `apps/web/design-system/spec-screens/journeys/<actor>-<slug>.tsx` (with its fixtures), `prototypes/<actor>/<slug>/`, `journeys/<actor>/<slug>.manifest.json`.
- modify: `apps/web/design-system/spec-screens/journeys.ts`, `apps/web/design-system/spec-screens/browser/spec-screens.pw.ts`, each journey `.md`, `journeys/README.md` (generated rows), `packages/architecture-check/journey-integrity-baseline.json` (rows removed), files that link into a deleted folder.
- delete: the old folders above.
- per journey where needed: its journey-local `locales/pt-BR.json` and `en.json`, fixtures and specs (named at discovery).
- regenerate and commit in full, in the order `design-system/README.md` gives: `design-system/routes/prototype-routes.json`, `design-system/css/prototype.css`, and every already exported page under `prototypes/` that changes with them.
- production files only for a proven defect.

**Acceptance criteria — product:**
- [ ] Every *migrate* journey above is exported from the design system, with its manifest, every meaningful state and an accurate journey `.md`.
- [ ] No journey above keeps old HTML; what the code does not say is kept in its journey `.md`.
- [ ] A screen of unbuilt behaviour says so (`GAP`).

**Acceptance criteria — technical:**
- Unit: the spec-screen generator spec covers each new definition, plus a targeted test where a definition's states or transitions are not pinned by it.
- E2E (local only, `pnpm local:e2e --exec pnpm design-system:screens:browser`; CI does not run it): per *migrate* journey a click-through of its branches and back paths, with axe on its states.
- [ ] Each journey's approved screen map is recorded in this story before its folder is deleted. It covers every state, including those a script shows and the loading, empty, error and retry states the journey offers, and gives a reason for each omission.
- [ ] *delete HTML* and *clean up* journeys: the map compares each old screen with the catalog patterns or the export, and shows where each kept note went.
- [ ] Each *migrate* journey is compared with the running app at 1280 and 390 px where built; unbuilt pieces show `GAP`.
- [ ] No link or citation to a deleted folder remains (`git grep` and `journey-integrity`).
- [ ] `pnpm architecture-check` passes; the baseline only shrinks; the tenant hotsite is unchanged.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 19b — Migrate the Staff journeys to the design system
**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** `docs/DESIGN_SYSTEM.md` §§ 5, 9, 13; `.claude/commands/prototype.md` § Migrating a built journey; `design-system/README.md` § Writing spec screens; `docs/design-system/td78-s15b-verdict.md`; each journey's `.md`.
**Dependencies:** TD78-S10, TD78-S16, TD78-S17, TD78-S18, TD78-S19a
**Pattern:** regenerate per journey, driven by the manifest and `journey-integrity`.

**Description:** Handle these 5 journeys (91 old screens on 2027-01-02) as their action says (Story 19 § Actions). For *migrate*, the running app is the reference for a built screen and the old page plus the journey `.md` for a planned one; export to `prototypes/<actor>/<slug>/`, write the manifest, move the screen notes of `dev-notes.md` into the journey `.md`, delete the old folder, repoint every link and citation (`git grep`) and drop the folder's `journey-integrity-baseline.json` rows. Work one journey at a time, one commit per journey, and never start deleting a journey's old folder before the user has approved that journey's map of old screens and states to new ones. A journey that stalls is fixed, or moved to a separately scoped story while this story stays blocked until the user accepts that; it is never dropped silently. The five stories run one at a time, in order, not through `/run-batch`: they share the journey registry, the browser suite, the route map, the stylesheet, the README index and the baseline.

| Journey | Old folder | Screens | Action |
|---|---|---|---|
| `staff/classes` | `journeys/staff/prototypes/turmas` | 7 | migrate |
| `staff/loyalty` | `journeys/staff/prototypes/fidelidade` | 8 | migrate |
| `staff/schedule` | `journeys/staff/prototypes/horarios` | 16 | migrate |
| `staff/services` | `journeys/staff/prototypes/servicos` | 20 | migrate |
| `staff/agenda` | `journeys/staff/prototypes/agenda` | 40 | migrate |

**Prototype references:** the old folders above.
**New migration / i18n keys / env vars / feature flags:** screen copy that has no key yet goes in both locales; nothing else.
**Files to create/modify:**
- create, per *migrate* journey: `apps/web/design-system/spec-screens/journeys/<actor>-<slug>.tsx` (with its fixtures), `prototypes/<actor>/<slug>/`, `journeys/<actor>/<slug>.manifest.json`.
- modify: `apps/web/design-system/spec-screens/journeys.ts`, `apps/web/design-system/spec-screens/browser/spec-screens.pw.ts`, each journey `.md`, `journeys/README.md` (generated rows), `packages/architecture-check/journey-integrity-baseline.json` (rows removed), files that link into a deleted folder.
- delete: the old folders above.
- per journey where needed: its journey-local `locales/pt-BR.json` and `en.json`, fixtures and specs (named at discovery).
- regenerate and commit in full, in the order `design-system/README.md` gives: `design-system/routes/prototype-routes.json`, `design-system/css/prototype.css`, and every already exported page under `prototypes/` that changes with them.
- production files only for a proven defect.

**Acceptance criteria — product:**
- [ ] Every *migrate* journey above is exported from the design system, with its manifest, every meaningful state and an accurate journey `.md`.
- [ ] No journey above keeps old HTML; what the code does not say is kept in its journey `.md`.
- [ ] A screen of unbuilt behaviour says so (`GAP`).

**Acceptance criteria — technical:**
- Unit: the spec-screen generator spec covers each new definition, plus a targeted test where a definition's states or transitions are not pinned by it.
- E2E (local only, `pnpm local:e2e --exec pnpm design-system:screens:browser`; CI does not run it): per *migrate* journey a click-through of its branches and back paths, with axe on its states.
- [ ] Each journey's approved screen map is recorded in this story before its folder is deleted. It covers every state, including those a script shows and the loading, empty, error and retry states the journey offers, and gives a reason for each omission.
- [ ] *delete HTML* and *clean up* journeys: the map compares each old screen with the catalog patterns or the export, and shows where each kept note went.
- [ ] Each *migrate* journey is compared with the running app at 1280 and 390 px where built; unbuilt pieces show `GAP`.
- [ ] No link or citation to a deleted folder remains (`git grep` and `journey-integrity`).
- [ ] `pnpm architecture-check` passes; the baseline only shrinks; the tenant hotsite is unchanged.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 19c — Migrate the Billing and platform operator journeys to the design system
**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** `docs/DESIGN_SYSTEM.md` §§ 5, 9, 13; `.claude/commands/prototype.md` § Migrating a built journey; `design-system/README.md` § Writing spec screens; `docs/design-system/td78-s15b-verdict.md`; each journey's `.md`.
**Dependencies:** TD78-S10, TD78-S16, TD78-S17, TD78-S18, TD78-S19b
**Pattern:** regenerate per journey, driven by the manifest and `journey-integrity`.

**Description:** Handle these 3 journeys (118 old screens on 2027-01-02) as their action says (Story 19 § Actions). For *migrate*, the running app is the reference for a built screen and the old page plus the journey `.md` for a planned one; export to `prototypes/<actor>/<slug>/`, write the manifest, move the screen notes of `dev-notes.md` into the journey `.md`, delete the old folder, repoint every link and citation (`git grep`) and drop the folder's `journey-integrity-baseline.json` rows. Work one journey at a time, one commit per journey, and never start deleting a journey's old folder before the user has approved that journey's map of old screens and states to new ones. A journey that stalls is fixed, or moved to a separately scoped story while this story stays blocked until the user accepts that; it is never dropped silently. The five stories run one at a time, in order, not through `/run-batch`: they share the journey registry, the browser suite, the route map, the stylesheet, the README index and the baseline.

| Journey | Old folder | Screens | Action |
|---|---|---|---|
| `manager/billing` | `journeys/manager/prototypes/billing` | 57 | migrate |
| `platform/prices` | `journeys/platform/prototypes/prices` | 20 | migrate |
| `platform/accounts` | `journeys/platform/prototypes/accounts` | 41 | migrate |

**Prototype references:** the old folders above.
**New migration / i18n keys / env vars / feature flags:** screen copy that has no key yet goes in both locales; nothing else.
**Files to create/modify:**
- create, per *migrate* journey: `apps/web/design-system/spec-screens/journeys/<actor>-<slug>.tsx` (with its fixtures), `prototypes/<actor>/<slug>/`, `journeys/<actor>/<slug>.manifest.json`.
- modify: `apps/web/design-system/spec-screens/journeys.ts`, `apps/web/design-system/spec-screens/browser/spec-screens.pw.ts`, each journey `.md`, `journeys/README.md` (generated rows), `packages/architecture-check/journey-integrity-baseline.json` (rows removed), files that link into a deleted folder.
- delete: the old folders above.
- per journey where needed: its journey-local `locales/pt-BR.json` and `en.json`, fixtures and specs (named at discovery).
- regenerate and commit in full, in the order `design-system/README.md` gives: `design-system/routes/prototype-routes.json`, `design-system/css/prototype.css`, and every already exported page under `prototypes/` that changes with them.
- production files only for a proven defect.

**Acceptance criteria — product:**
- [ ] Every *migrate* journey above is exported from the design system, with its manifest, every meaningful state and an accurate journey `.md`.
- [ ] No journey above keeps old HTML; what the code does not say is kept in its journey `.md`.
- [ ] A screen of unbuilt behaviour says so (`GAP`).

**Acceptance criteria — technical:**
- Unit: the spec-screen generator spec covers each new definition, plus a targeted test where a definition's states or transitions are not pinned by it.
- E2E (local only, `pnpm local:e2e --exec pnpm design-system:screens:browser`; CI does not run it): per *migrate* journey a click-through of its branches and back paths, with axe on its states.
- [ ] Each journey's approved screen map is recorded in this story before its folder is deleted. It covers every state, including those a script shows and the loading, empty, error and retry states the journey offers, and gives a reason for each omission.
- [ ] *delete HTML* and *clean up* journeys: the map compares each old screen with the catalog patterns or the export, and shows where each kept note went.
- [ ] Each *migrate* journey is compared with the running app at 1280 and 390 px where built; unbuilt pieces show `GAP`.
- [ ] No link or citation to a deleted folder remains (`git grep` and `journey-integrity`).
- [ ] `pnpm architecture-check` passes; the baseline only shrinks; the tenant hotsite is unchanged.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 19d — Migrate the Guest journeys to the design system
**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** `docs/DESIGN_SYSTEM.md` §§ 5, 9, 13; `.claude/commands/prototype.md` § Migrating a built journey; `design-system/README.md` § Writing spec screens; `docs/design-system/td78-s15b-verdict.md`; each journey's `.md`.
**Dependencies:** TD78-S10, TD78-S16, TD78-S17, TD78-S18, TD78-S19c
**Pattern:** regenerate per journey, driven by the manifest and `journey-integrity`.

**Description:** Handle these 7 journeys (101 old screens on 2027-01-02) as their action says (Story 19 § Actions). For *migrate*, the running app is the reference for a built screen and the old page plus the journey `.md` for a planned one; export to `prototypes/<actor>/<slug>/`, write the manifest, move the screen notes of `dev-notes.md` into the journey `.md`, delete the old folder, repoint every link and citation (`git grep`) and drop the folder's `journey-integrity-baseline.json` rows. Work one journey at a time, one commit per journey, and never start deleting a journey's old folder before the user has approved that journey's map of old screens and states to new ones. A journey that stalls is fixed, or moved to a separately scoped story while this story stays blocked until the user accepts that; it is never dropped silently. The five stories run one at a time, in order, not through `/run-batch`: they share the journey registry, the browser suite, the route map, the stylesheet, the README index and the baseline.
- `guest/ikaro-trial` runs under the Ikaro tenant, which `apps/web/design-system/shells/hotsite-frame.tsx` does not have (only default and studio): add the tenant fixture and the session variants its screens need, compared with the running page.

| Journey | Old folder | Screens | Action |
|---|---|---|---|
| `guest/unpublished-hotsite` | `journeys/guest/prototypes/unpublished-hotsite` | 1 | migrate |
| `guest/ask-chatbot` | `journeys/guest/prototypes/ask-chatbot` | 6 | migrate |
| `guest/service-detail` | `journeys/guest/prototypes/service-detail` | 6 | migrate |
| `guest/submit-info` | `journeys/guest/prototypes/submit-info` | 6 | migrate |
| `guest/submit-lead-form` | `journeys/guest/prototypes/lead-form` | 11 | migrate |
| `guest/ikaro-trial` | `journeys/guest/prototypes/ikaro-trial` | 16 | migrate |
| `guest/book-a-service` | `journeys/guest/prototypes/book-a-service` | 55 | migrate |

**Prototype references:** the old folders above.
**New migration / i18n keys / env vars / feature flags:** screen copy that has no key yet goes in both locales; nothing else.
**Files to create/modify:**
- create, per *migrate* journey: `apps/web/design-system/spec-screens/journeys/<actor>-<slug>.tsx` (with its fixtures), `prototypes/<actor>/<slug>/`, `journeys/<actor>/<slug>.manifest.json`.
- modify: `apps/web/design-system/spec-screens/journeys.ts`, `apps/web/design-system/spec-screens/browser/spec-screens.pw.ts`, each journey `.md`, `journeys/README.md` (generated rows), `packages/architecture-check/journey-integrity-baseline.json` (rows removed), files that link into a deleted folder.
- delete: the old folders above.
- per journey where needed: its journey-local `locales/pt-BR.json` and `en.json`, fixtures and specs (named at discovery).
- regenerate and commit in full, in the order `design-system/README.md` gives: `design-system/routes/prototype-routes.json`, `design-system/css/prototype.css`, and every already exported page under `prototypes/` that changes with them.
- production files only for a proven defect.

**Acceptance criteria — product:**
- [ ] Every *migrate* journey above is exported from the design system, with its manifest, every meaningful state and an accurate journey `.md`.
- [ ] No journey above keeps old HTML; what the code does not say is kept in its journey `.md`.
- [ ] A screen of unbuilt behaviour says so (`GAP`).

**Acceptance criteria — technical:**
- Unit: the spec-screen generator spec covers each new definition, plus a targeted test where a definition's states or transitions are not pinned by it.
- E2E (local only, `pnpm local:e2e --exec pnpm design-system:screens:browser`; CI does not run it): per *migrate* journey a click-through of its branches and back paths, with axe on its states.
- [ ] Each journey's approved screen map is recorded in this story before its folder is deleted. It covers every state, including those a script shows and the loading, empty, error and retry states the journey offers, and gives a reason for each omission.
- [ ] *delete HTML* and *clean up* journeys: the map compares each old screen with the catalog patterns or the export, and shows where each kept note went.
- [ ] Each *migrate* journey is compared with the running app at 1280 and 390 px where built; unbuilt pieces show `GAP`.
- [ ] No link or citation to a deleted folder remains (`git grep` and `journey-integrity`).
- [ ] `pnpm architecture-check` passes; the baseline only shrinks; the tenant hotsite is unchanged.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 19e — Migrate the Customer and logins journeys to the design system
**Agent:** frontend-ts
**Complexity:** L
**Docs to load:** `docs/DESIGN_SYSTEM.md` §§ 5, 9, 13; `.claude/commands/prototype.md` § Migrating a built journey; `design-system/README.md` § Writing spec screens; `docs/design-system/td78-s15b-verdict.md`; each journey's `.md`.
**Dependencies:** TD78-S10, TD78-S16, TD78-S17, TD78-S18, TD78-S18a, TD78-S19d
**Pattern:** regenerate per journey, driven by the manifest and `journey-integrity`.

**Description:** Handle these 6 journeys (135 old screens on 2027-01-02) as their action says (Story 19 § Actions). For *migrate*, the running app is the reference for a built screen and the old page plus the journey `.md` for a planned one; export to `prototypes/<actor>/<slug>/`, write the manifest, move the screen notes of `dev-notes.md` into the journey `.md`, delete the old folder, repoint every link and citation (`git grep`) and drop the folder's `journey-integrity-baseline.json` rows. Work one journey at a time, one commit per journey, and never start deleting a journey's old folder before the user has approved that journey's map of old screens and states to new ones. A journey that stalls is fixed, or moved to a separately scoped story while this story stays blocked until the user accepts that; it is never dropped silently. The five stories run one at a time, in order, not through `/run-batch`: they share the journey registry, the browser suite, the route map, the stylesheet, the README index and the baseline.

| Journey | Old folder | Screens | Action |
|---|---|---|---|
| `customer/submit-lead-form` | `journeys/customer/prototypes/lead-form` | 2 | migrate |
| `customer/book-a-class` | `journeys/customer/prototypes/reservar-aula` | 10 | migrate |
| `customer/login` | `journeys/customer/prototypes/login` | 11 | migrate |
| `staff/login` | `journeys/staff/prototypes/login` | 11 | migrate |
| `customer/book-a-service` | `journeys/customer/prototypes/book-a-service` | 24 | migrate |
| `customer/my-account` | `journeys/customer/prototypes/minha-conta` | 77 | migrate |

**Prototype references:** the old folders above.
**New migration / i18n keys / env vars / feature flags:** screen copy that has no key yet goes in both locales; nothing else.
**Files to create/modify:**
- create, per *migrate* journey: `apps/web/design-system/spec-screens/journeys/<actor>-<slug>.tsx` (with its fixtures), `prototypes/<actor>/<slug>/`, `journeys/<actor>/<slug>.manifest.json`.
- modify: `apps/web/design-system/spec-screens/journeys.ts`, `apps/web/design-system/spec-screens/browser/spec-screens.pw.ts`, each journey `.md`, `journeys/README.md` (generated rows), `packages/architecture-check/journey-integrity-baseline.json` (rows removed), files that link into a deleted folder.
- delete: the old folders above.
- per journey where needed: its journey-local `locales/pt-BR.json` and `en.json`, fixtures and specs (named at discovery).
- regenerate and commit in full, in the order `design-system/README.md` gives: `design-system/routes/prototype-routes.json`, `design-system/css/prototype.css`, and every already exported page under `prototypes/` that changes with them.
- production files only for a proven defect.

**Acceptance criteria — product:**
- [ ] Every *migrate* journey above is exported from the design system, with its manifest, every meaningful state and an accurate journey `.md`.
- [ ] No journey above keeps old HTML; what the code does not say is kept in its journey `.md`.
- [ ] A screen of unbuilt behaviour says so (`GAP`).

**Acceptance criteria — technical:**
- Unit: the spec-screen generator spec covers each new definition, plus a targeted test where a definition's states or transitions are not pinned by it.
- E2E (local only, `pnpm local:e2e --exec pnpm design-system:screens:browser`; CI does not run it): per *migrate* journey a click-through of its branches and back paths, with axe on its states.
- [ ] Each journey's approved screen map is recorded in this story before its folder is deleted. It covers every state, including those a script shows and the loading, empty, error and retry states the journey offers, and gives a reason for each omission.
- [ ] *delete HTML* and *clean up* journeys: the map compares each old screen with the catalog patterns or the export, and shows where each kept note went.
- [ ] Each *migrate* journey is compared with the running app at 1280 and 390 px where built; unbuilt pieces show `GAP`.
- [ ] No link or citation to a deleted folder remains (`git grep` and `journey-integrity`).
- [ ] `pnpm architecture-check` passes; the baseline only shrinks; the tenant hotsite is unchanged.
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.

### Story 20 — Full reconciliation and handoff
**Agent:** frontend-ts
**Complexity:** M
**Docs to load:** `docs/DESIGN_SYSTEM.md`; Story 1 inventory script (re-run); `docs/DEFINITION_OF_DONE.md`; `journeys/README.md`.
**Dependencies:** TD78-S06b, TD78-S12, TD78-S19
**Pattern:** inventory reconciliation and evidence-based acceptance.

**Description:** Re-run the Story 1 inventory against the current repository (including files added or moved during the TD) and reconcile: every old prototype file is deleted, after its journey was migrated or, for the pattern journeys, compared with the catalog, none silently omitted; every catalogued component maps to real code and every shipped primitive in `shared/components/ui/` is catalogued or listed as a tracked gap; stale references (`tokens.css` hand values, `--ik-*`, `feedback-pane.css`, the old README rules, skill text) are removed or explained; the `--ik-*` vocabulary and `journeys/shared/` hand-written look-alikes are retired where no consumer remains. Review representative cross-context flows at desktop and mobile with axe and the visual comparisons, and record limitations. Confirm `docs/discovery/**` prototypes were not retrofitted. A genuine unresolved defect is fixed or agreed as a separately scoped dependency, and this story stays blocked until the user accepts the disposition.

*Discovery note (added 2026-12-26 after M27-S19):* M27-S19 added about 36 raw palette classes (`text-gray-*`, `bg-gray-100`, `text-blue-600`) in `features/billing/components/operator/**`, matching its sibling operator pages, and no lint rule bans them outside `shared/components/ui/`. At discovery, count raw palette classes in `features/` and `shells/`, and decide whether a ratchet check (baseline plus fail on growth, as in Story 14) and a token sweep are warranted, or whether this is already covered. No decision is made here.

**Prototype references:** all of `journeys/**/prototypes/`, `prototypes/`, `design-system/`.
**New migration / i18n keys / env vars / feature flags:** none.
**Files to create/modify:**
- `docs/DESIGN_SYSTEM.md` and the generated inventory; `journeys/README.md`; leftover shared assets removed; `apps/web/` only for fixes reconciliation proves.
- Delete `LEGACY_PROTOTYPES.md` in `journeys/` (added by Story 16) once no old prototype is left.
- Removing the empty Story 14 baseline also needs the CLI change: `packages/architecture-check/src/cli.ts` reads the file unconditionally (found at Story 16 discovery).
- Delete `journeys/shared/` (hand-written CSS and HTML masters, including `reschedule-picker.css`) once no old prototype links it, and the Story 14 baseline once it is empty.
- Retire the Story 1 inventory tooling once the final reconciliation run is recorded in the handoff: delete `packages/architecture-check/src/journey-inventory-cli.ts`, its `journey-inventory` script in `packages/architecture-check/package.json`, and the committed snapshot under `docs/design-system/` (`inventory.json`, `inventory.md`); keep only the scanner and builder code that Story 14's `journey-integrity` check imports (`journey-inventory-scan.ts`, and what of `journey-inventory.ts` it uses), renamed if its name no longer fits. The inventory is a migration tool, so nothing may keep reading the snapshot after this (added after TD78-S01 merged).

**Acceptance criteria — product:**
- [ ] The final inventory shows zero unaccounted files and zero uncatalogued primitives without a tracked gap; Story 6b's baseline is empty or every remaining entry is a registered exemption with owner and review date.
- [ ] Adoption is reported against the Problem snapshot (592 files, 12,818 inline styles, 117 hex colours, 501 local `<style>` blocks); no old prototype HTML remains.
- [ ] The catalog, generated CSS, shells and `docs/DESIGN_SYSTEM.md` describe the system as it is, including known simulation limits, ownership and the maintenance process.
- [ ] Existing discovery prototypes are unchanged, except links repointed when their target was deleted.
- [ ] `catalog-coverage` also covers `shells/hotsite` (`docs/DESIGN_SYSTEM.md` §§ 14 and 15 assign it to this story).
**Acceptance criteria — technical:**
- Unit: named regression tests for any production code corrected here.
- E2E: named journeys if production behaviour changes; otherwise none.
- [ ] Full `journey-integrity`, `architecture-check`, hotsite-isolation and visual comparison suites green; documentation audit run (`/docs-audit` on the changed docs).
- [ ] Coverage ≥80% on changed code; `tsc --noEmit` and lint clean.
- [ ] The Story 1 inventory CLI, its package script and the committed snapshot are deleted, no file or doc still points at them (`pnpm architecture-check` dead-pointer check clean), and the scanner code `journey-integrity` uses keeps its own spec.
