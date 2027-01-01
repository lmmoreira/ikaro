---
name: prototype
description: Create or change a prototype screen under journeys/<actor>/prototypes/ so it matches the implemented dashboard code and the existing prototypes - find the real component and the nearest sibling prototype first, treat the code as the source of truth, reuse existing classes, apply the screen-pattern checklist, verify with screenshots, and keep the journey .md, dev-notes, README index and story in step. Call it before drawing any prototype screen or restyling one.
metadata:
  short-description: Draw a prototype screen in the Ikaro design system
---

Create or change prototype screens so they look and behave like the product that exists, not like a fresh design. A prototype is a picture of what the code does (or will do, for an unbuilt story) in the shared design system; it is never a place to invent a new look.

> **HARD RULE — NO CODE CHANGES:** this command writes only under `journeys/` (HTML, `dev-notes.md`, `index.html`), plus removing (or renaming with its file) a row of `packages/architecture-check/journey-integrity-baseline.json` when the check asks for it; never add a row. It never edits `apps/`, other `packages/` files or a doc outside `journeys/`. One exception, for an exported journey: its screen definitions under `apps/web/design-system/spec-screens/journeys/` and the regenerated `prototypes/` output. A shared product component is changed by a story, never from this command.

Read `journeys/README.md` Part 2 (Shared assets, Screen HTML conventions, State checklist) and Part 4 (pitfalls) for the file rules. This command is the order of work and the pattern checklist; it does not restate them.

## Step 0 — Preconditions (CLAUDE.md §15)

A new or restructured journey needs `/docs-audit` clean first, then: journey `<actor>/<slug>.md` → `<actor>/use-cases.md` → `journeys/README.md` index → only then `<actor>/prototypes/<slug>/`. A one-sentence factual sync of an existing screen needs only the normal doc-gate yes. Everything in a prototype that code will receive (file names, route segments, `data-testid`s, i18n key names, class names the story calls "exact") is English; only the visible copy is pt-BR.

**Exported journeys are not drawn by hand.** When the journey manifest's `prototypeDir` is under `prototypes/`, its pages are generated from the real components. Change the journey's screen definitions in `apps/web/design-system/spec-screens/journeys/`, then run `pnpm design-system:screens` (`design-system/README.md`) and commit the result. Never edit those pages, and never change the `historyDir` folder: it is the old version, which TD78 Story 19 deletes. The `journeys/` documents and the manifest are still kept in step (Step 6); Steps 3 and 4 are for hand-written screens.

## Step 1 — Find the references before drawing anything (mandatory, print it)

For every screen, fill this table and show it to the user before writing HTML:

| Screen | Real component / page (`apps/web/...`) | Nearest existing prototype of the same type |
|---|---|---|

- **Screen type** is one of: list, form with an action pane, detail, confirmation, empty/loading/error variant, shell/nav.
- **Real component:** `ls apps/web/shared/components/ui/` and grep `apps/web/features/**/components/**` for the nearest screen of that type (a list: `LeadFormSubmissionsList`; a filter row: `ui/filter-chip.tsx`; a form: `ui/action-pane.tsx`, `ui/form-action-pane.tsx`; an empty state: `ui/empty-state.tsx`). "None built yet" is a valid answer, never a guess.
- **Sibling prototype:** open one prototype of the same type from another actor folder (`manager/prototypes/resources/01-resources-list.html`, `manager/prototypes/leads/01-submissions-list.html`, `staff/prototypes/servicos/03-service-edit.html`, `manager/prototypes/feedback-pane/*`). Copy its content structure and class names, not its shell or literal colours (`journey-integrity` rejects both in a new file).
- **Read the built component's JSX, not only its name:** where the filters sit (inside or above the card), what the row is made of, which `ui/` components it composes, where the action pane and the topbar badge sit. Copy that, then the sibling prototype's classes. A screenshot of the running page beats a description from memory, and setting up the local stack and dev servers for it needs no ask (CLAUDE.md §0, Local verification gate, which also says how Playwright runs and never to stop a `pnpm dev` you did not start). A `file://` prototype needs no ask either.
- No row may stay empty. If no sibling exists, say so and ask before inventing one.

## Step 2 — The code is the source of truth

- A screen whose feature is **built**: the prototype describes what the code renders. If the prototype and the code differ, change the prototype and its `dev-notes.md`; never the other way round. List every difference you found for the user.
- A screen whose story is **not built**: the story spec wins, but only where the code has no equivalent. A control the product already has (a filter, a pagination bar, an avatar row, a badge, a dialog) is drawn the way the code draws it.
- When code and a still-intended spec disagree, ask. Do not choose.

## Step 3 — Reuse, do not invent

- Use the classes that already exist in `journeys/shared/tokens.css`, `feedback-pane.css` and the sibling (`filter-tabs`/`filter-tab`, `member-row`, `list-avatar`, `pagination`/`page-btn`, `fb-layout`, `fb-pane`, `fb-mobile-bar`, `role-badge`, `status-badge`). A new class needs a reason you can state.
- Draw the dashboard shell (sidebar, bottom nav, "Mais" sheet) with `<!-- ds:include dashboard role=… route=… -->` … `<!-- /ds:include -->`, link `design-system/css/prototype.css`, then run `pnpm design-system:pages <page.html>` (`design-system/README.md`); never retype, paste or edit the generated chrome, `journey-integrity` rejects it in a new screen. Links you write yourself are real, never `href="#"` or a self-loop.
- `--ba-*` is hotsite-only; a dashboard screen uses the fixed platform blue and the shared tokens.
- Never invent a token value; read it from `tokens.css` or the generated `design-system/tokens/*.css` (`pnpm design-system:tokens`); never hand-copy it.

## Step 4 — Screen-pattern checklist (each line is a rule the product already follows)

**Lists**
- Status or category filter = rounded chips with the count in the label (`Todos (112)`), active one filled blue, **drawn inside the list's own card as its header row** (a bottom border separates it from the rows), exactly as `ResourceListPage`, `ServiceListPage`, `TeamListPage` and `PlatformAccountsPage` render them through `ui/list-card`; never a loose row above the card.
- A row = initials avatar (`.list-avatar`, colours cycled by row index, the built `ui/initials-avatar`) + bold name + grey meta line, status badges on the right, actions as text links. Not a table with column headers.
- Pagination = the numbered bar `‹ 1 2 3 … N ›`, current page filled, previous disabled on page 1.
- Create = a button in the topbar on desktop and the floating `+` on mobile.
- Loading = skeleton rows in the same row shape. Empty = a centred card with a clear action. Error = a `FeedbackMessage` with a retry.

**Forms and actions**
- The desktop action pane sits to the right; the first content card starts at the same height as the pane. The page heading and intro live inside that first card, not above it.
- Success or error message goes in the action pane (mobile: the bottom bar), never a hand-written alert box in the page body. A field message has no role.
- Buttons are the pane's: primary, then cancel. A destructive primary uses the danger style.

**One entity**
- A screen that acts on one existing item (an edit, a confirmation) shows that item's status as a badge in the topbar, beside the date. A list, a bulk screen, a create screen and a result screen that is itself the list have none.

**Every screen**
- The state checklist of `journeys/README.md` (unhappy-path variants with letter suffixes, `index.html` section, `dev-notes.md` per screen).
- Copy in pt-BR, names in English, no personal data, no real tenant secrets.

## Step 5 — Verify before declaring it done

1. Open the finished screen and its Step 1 sibling at desktop (1280 px) and mobile (390 px) with Playwright (`file://` URLs; the repo's `@playwright/test` and the installed headless Chromium are enough) and look at both screenshots side by side. Check: the filter row, the avatar rows, the pagination, the pane alignment, the topbar badge.
2. Grep the folder for `href="#"` and for Portuguese in file names, ids and classes.
3. Make sure `index.html` lists every file on disk and `dev-notes.md` names the real component from Step 1 for each screen, with its status (`EXISTS` or `GAP — <story>`).
4. Do Step 6 (the documents), then report what you drew, which references you followed, every code-versus-prototype difference you corrected, which documents you updated, and anything you could not verify.

## Step 6 — Keep the documents in step with the screens (every change, not only new journeys)

A prototype change is not done until the text that describes it says the same thing. After the screens are right, check and update, in this order, whatever applies:

**A journey with a manifest** (`journeys/<actor>/<slug>.manifest.json`) has its prototype `index.html`, its Status line, its "Pages referenced" and "Prototype" tables and its README index row generated from it. Wherever a step below touches one of these, edit the manifest instead, then run `pnpm --filter @ikaro/architecture-check journey-manifest`. A new, renamed or removed screen file always needs its manifest entry.

1. **`journeys/<actor>/<slug>.md`:** the mermaid flow (a node per screen, `gap` marks only where nothing is drawn or built), the "Pages referenced" table and the "Open questions" list. A screen added, removed or renamed, or a decision closed, changes them.
2. **`journeys/<actor>/use-cases.md`:** the UC rows and statuses the journey touches.
3. **`journeys/README.md`:** the index row (screen count, built or gap, story id) and, for a new actor folder, the folder tree.
4. **`dev-notes.md` of the folder:** the file map with each real component and its status, the BFF call and its response shape, the validation table, the states and their screens, the pattern source of each screen (Step 1's table), and "Known limitations" (drop every bullet the code no longer has).
5. **`index.html` of the folder:** every file on disk is listed, every unhappy-path variant is in its section.
6. **The story that fronts the screens** (`plan/` or `td/`): its prototype references, screen count, component and file lists and any decision the change settled, so the story does not describe a screen that is no longer drawn. Use `/create-story`'s doc-gate yes for the edit.
7. **Docs that cite the screens** (`docs/USE_CASES.md`, `docs/API_CONTRACTS.md`, a runbook): grep the screen names, routes and component names across `docs/` and `plan/` and fix every stale mention. A fact the code owns (a route, a field) is checked against the code, not copied from another doc.

Then run `/docs-audit journeys/<actor>` (or the journey path) and fix what it reports. When the code is the source of truth (Step 2), the notes change to match the code, never the code to match the notes.

## Never

- Draw a control the product already has in a different shape.
- Let a spec override built code.
- Add a layout, a colour or a class "because it looks better".
- Skip the references table because the screen looks simple.
- Leave the journey `.md`, `dev-notes.md`, the README index or the story describing a screen the way it used to be.
