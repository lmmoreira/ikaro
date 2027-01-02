---
name: prototype
description: Create or change a prototype screen in the Ikaro design system - pick the authoring path (exported from the real components, or hand-written from the catalog), find the real component and its built sibling first, treat the code as the source of truth, apply the screen-pattern checklist, verify with screenshots, and keep the journey .md, manifest, index and story in step. Call it before drawing any prototype screen or restyling one.
metadata:
  short-description: Draw a prototype screen in the Ikaro design system
---

Create or change prototype screens so they look and behave like the product that exists, not like a fresh design. A prototype is a picture of what the code does (or will do, for an unbuilt story) in the shared design system; it is never a place to invent a new look.

> **HARD RULE — NO PRODUCT CODE CHANGES:** this command writes `journeys/`, `prototypes/`, the screen definitions, fixtures and journey-local copy under `apps/web/design-system/spec-screens/journeys/`, the registry `apps/web/design-system/spec-screens/journeys.ts`, a migration story's click-through smoke in `spec-screens/browser/spec-screens.pw.ts` and, for a new hotsite tenant, its entries in `shells/hotsite-frame.tsx` and `shells/variants.ts`, the regenerated output (stylesheet and route map included), and a removed or renamed row of `packages/architecture-check/journey-integrity-baseline.json` when the check asks (never a new row). Nothing else. A shared component or `packages/i18n` is changed by a story. A doc outside `journeys/` (a `plan/` or `td/` story, a `docs/` mention) is edited only with its own doc-gate yes. A migration story also deletes the old folder it replaces.

Read `docs/DESIGN_SYSTEM.md` § 5, § 9 and § 13 (which authoring path, what may be edited) and `journeys/README.md` (journey documents, unhappy-path screens, `dev-notes.md`). Editing an old page under `journeys/*/prototypes/` also needs `journeys/LEGACY_PROTOTYPES.md`. This command is the order of work and the pattern checklist; it does not restate them.

## Step 0 — Preconditions (CLAUDE.md §15)

Any new screen needs `/docs-audit` clean first; a new or restructured journey then goes: journey `<actor>/<slug>.md` → `<actor>/use-cases.md` → `journeys/README.md` index → only then screens. A one-sentence factual sync of an existing screen needs only the normal doc-gate yes. Everything in a prototype that code will receive (file names, route segments, `data-testid`s, i18n key names) is English; only the visible copy is localized.

**Pick the path now (`docs/DESIGN_SYSTEM.md` § 13), and say which.** An exported journey, and any new journey once approved (except one with any frame the exporter cannot draw: customer account, login, which is hand-written as a whole), is a screen definition (a new journey is also listed in `spec-screens/journeys.ts`) plus `pnpm design-system:screens` (`design-system/README.md`); a page with the exporter header is never hand-edited, and a `historyDir` folder is never edited (its migration story deletes it). A hand-written page is a sketch, part of such a journey, or a change to an old unmigrated journey. Steps 3 and 4 apply to both paths; the `ds:include` bullet only to hand-written pages.

**A new design that is not built** needs no story of its own: the user's request and the doc-gate yes cover its definition, fixtures and copy. Promoting a `docs/discovery/` doc goes through `/discovery-to-milestone` Step 2c instead.

## Migrating a built journey

Only on request, and only as a story: TD78 Story 19 is a container for Stories 19a to 19e (grouped by user type), each run through `/story-discovery`, with one screen map and one commit per journey. If its dependencies are not done, say so and let the user decide. A row of TD78's Story 19 migration table that is not *migrate* (delete HTML, clean up) follows that table's Actions list, not the steps below. Order, after `/docs-audit` is clean:

1. The running app is the reference (a planned journey: the old pages and the journey `.md`). List every old screen and state, including states a script shows inside one file, and map each to a new one or say why it is dropped. Record that map in the story; the user approves it before anything old is deleted. A page kept for design reference rather than as a screen is kept or deleted by an explicit decision in the map.
2. Write the manifest and definitions (`design-system/README.md` § Writing spec screens), `prototypeDir` under `prototypes/<actor>/<english-slug>/`, and generate.
3. Move the screen notes of `dev-notes.md` into the journey `.md` under "Screen notes", keeping what the code does not say; drop what is stale.
4. Delete the old prototype folder in the same change. A journey split across stories differs: the first one maps every old screen and assigns it to a part, the manifest names the old folder in `historyDir`, the parts run one after another, the old folder stays untouched, and the last one deletes it. Repoint every link and citation to it (`git grep`), and drop its `journey-integrity-baseline.json` rows.
5. Compare with the app at 1280 and 390 px, then Steps 5 and 6. Add the story's click-through smoke to `spec-screens/browser/spec-screens.pw.ts` (run it only as `pnpm local:e2e --exec pnpm design-system:screens:browser`).

## Step 1 — Find the references before drawing anything (mandatory, print it)

For every screen, fill this table and show it to the user before writing HTML:

| Screen | Real component / page (`apps/web/...`) | Catalog entry / built sibling screen |
|---|---|---|

- **Screen type** is one of: list, form with an action pane, detail, confirmation, empty/loading/error variant, shell/nav.
- **Real component:** `ls apps/web/shared/components/ui/`, read `apps/web/design-system/catalog/entries/` (`docs/DESIGN_SYSTEM.md` § 15) and grep `apps/web/features/**/components/**` for the nearest screen of that type (a list: `ResourceListPage`; a filter row: `ui/filter-chip.tsx`; a form: `ui/action-pane.tsx`; an empty dashboard list: `ListCardEmpty` in `ui/list-card.tsx`; `ui/empty-state.tsx` is the customer account's). "None built yet" is a valid answer, never a guess.
- **Read the built component's JSX, not only its name:** where the filters sit (inside or above the card), what the row is made of, which `ui/` components it composes, where the action pane and the topbar badge sit. A screenshot of the running page beats a description from memory, and setting up the local stack for it needs no ask (CLAUDE.md §0, Local verification gate, which also says how Playwright runs and never to stop a `pnpm dev` you did not start).
- **Never copy an old prototype's markup or classes.** Read one only when the story or journey cites it, for flow and states.
- No row may stay empty. If nothing fits, record a `GAP` and ask before inventing one.

## Step 2 — The code is the source of truth

- A screen whose feature is **built**: the prototype describes what the code renders. If the prototype and the code differ, change the prototype and its screen notes (`journeys/README.md` § `dev-notes.md` template); never the other way round. List every difference you found for the user.
- A screen whose story is **not built**: the story spec wins, but only where the code has no equivalent. A control the product already has (a filter, a pagination bar, an avatar row, a badge, a dialog) is drawn the way the code draws it.
- When code and a still-intended spec disagree, ask. Do not choose.

## Step 3 — Reuse, do not invent

- **Exported path:** compose the shipped `ui/` and feature components; an unbuilt piece goes under a `GAP` notice (`docs/DESIGN_SYSTEM.md` § 9).
- **Hand-written path:** copy the markup from `design-system/catalog/<entry>/<story>.html`; use only classes `design-system/css/prototype.css` defines, never `journeys/shared/tokens.css` (an old page you are editing keeps its own stylesheet).
- Draw the frame with its own include, `dashboard role=… route=…`, `customer tab=…` or `hotsite tenant=… state=…` (`design-system/shells/shells.manifest.json`), between `<!-- ds:include … -->` and `<!-- /ds:include -->`, then run `pnpm design-system:pages <page.html>` (`design-system/README.md`); never retype, paste or edit the generated chrome. Links you write yourself are real, never `href="#"` or a self-loop.
- `--ba-*` is hotsite-only. Never invent or hand-copy a token value (`pnpm design-system:tokens` generates them).

## Step 4 — Screen-pattern checklist (each line is a rule the product already follows)

**Lists**
- Status or category filter = rounded chips with the count in the label (`Todos (112)`), active one filled blue, **drawn inside the list's own card as its header row** (a bottom border separates it from the rows), exactly as `ResourceListPage`, `ServiceListPage`, `TeamListPage` and `PlatformAccountsPage` render them through `ui/list-card`; never a loose row above the card.
- A row = initials avatar (`ui/initials-avatar`, colours cycled by row index) + bold name + grey meta line, status badges on the right, actions as text links. Not a table with column headers.
- Pagination = the numbered bar `‹ 1 2 3 … N ›`, current page filled, previous disabled on page 1.
- Create = a button in the topbar on desktop and the floating `+` on mobile.
- Loading = skeleton rows in the same row shape. Empty = what the built list draws (`ListCardEmpty`), with an action only if the code has one. Error = a `FeedbackMessage` with a retry.

**Forms and actions**
- The desktop action pane sits to the right; the first content card starts at the same height as the pane. The page heading and intro live inside that first card, not above it.
- Success or error message goes in the action pane (mobile: the bottom bar), never a hand-written alert box in the page body. A field message has no role.
- Buttons are the pane's: primary, then cancel. A destructive primary uses the danger style.

**One entity**
- A screen that acts on one existing item (an edit, a confirmation) shows that item's status as a badge in the topbar, beside the date. A list, a bulk screen, a create screen and a result screen that is itself the list have none.

**Every screen**
- Every applicable state of `Patterns/Screen states` is its own screen (`journeys/README.md` § Unhappy path screens).
- Copy localized (an exported journey: `pt-BR` and `en` JSON beside its definition), names in English, no personal data, no real tenant secrets.

## Step 5 — Verify before declaring it done

1. Open the finished screen and its Step 1 sibling at desktop (1280 px) and mobile (390 px) with Playwright (a `file://` URL for the prototype; the running route for a built sibling that is a component, not a page file; the repo's `@playwright/test` and the installed headless Chromium are enough) and look at both screenshots side by side. Check: the filter row, the avatar rows, the pagination, the pane alignment, the topbar badge, and that nothing is unstyled (no check catches a class the stylesheet lacks).
2. Grep the folder for `href="#"` and for Portuguese in file names, ids and classes.
3. Make sure `index.html` lists every screen; a hand-written journey's `dev-notes.md` names the real component from Step 1 with its status (`EXISTS` or `GAP — <story>`). For an exported journey run `pnpm design-system:screens:check`. Then `pnpm architecture-check`.
4. Do Step 6 (the documents), then report what you drew, which references you followed, every code-versus-prototype difference you corrected, which documents you updated, and anything you could not verify.

## Step 6 — Keep the documents in step with the screens (every change, not only new journeys)

A prototype change is not done until the text that describes it says the same thing. After the screens are right, check and update, in this order, whatever applies:

**A journey with a manifest** (`journeys/<actor>/<slug>.manifest.json`) has its prototype `index.html`, its Status line, its "Pages referenced" and "Prototype" tables and its README index row generated from it. Wherever a step below touches one of these, edit the manifest instead, then run `pnpm --filter @ikaro/architecture-check journey-manifest`. A new, renamed or removed screen file always needs its manifest entry.

1. **`journeys/<actor>/<slug>.md`:** the mermaid flow (a node per screen, a `gap` node marks a route that is not built yet and stays until it is, drawn or not), the "Pages referenced" table and the "Open questions" list. A screen added, removed or renamed, or a decision closed, changes them.
2. **`journeys/<actor>/use-cases.md`:** the UC rows and statuses the journey touches.
3. **`journeys/README.md`:** the index row (screen count, built or gap, story id) and, for a new actor folder, the folder tree.
4. **Screen notes** (`journeys/README.md` § `dev-notes.md` template says where they live): the file map with each real component and its status, the BFF call and its response shape, the validation table, the states and their screens, the pattern source of each screen (Step 1's table), and "Known limitations" (drop every bullet the code no longer has).
5. **`index.html` of the folder:** every file on disk is listed, every unhappy-path variant is in its section.
6. **The story that fronts the screens** (`plan/` or `td/`): its prototype references, screen count, component and file lists and any decision the change settled, so the story does not describe a screen that is no longer drawn. Use `/create-story`'s doc-gate yes for the edit.
7. **Docs that cite the screens** (`docs/USE_CASES.md`, `docs/API_CONTRACTS.md`, a runbook): grep the screen names, routes and component names across `docs/` and `plan/` and fix every stale mention. A fact the code owns (a route, a field) is checked against the code, not copied from another doc.

Then run `/docs-audit` on the journeys you touched (`<actor>/<slug>`, comma-separated), not a whole actor folder, and fix what it reports. When the code is the source of truth (Step 2), the notes change to match the code, never the code to match the notes.

## Never

- Draw a control the product already has in a different shape.
- Let a spec override built code.
- Add a layout, a colour or a class "because it looks better".
- Copy an old prototype into new work.
- Skip the references table because the screen looks simple.
- Leave the journey `.md`, the screen notes, the README index or the story describing a screen the way it used to be.
