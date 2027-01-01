# design-system/

Generated design-system output that prototypes and tools read. **Nothing here is edited by hand.**

| Path | What it is | Source of truth |
|---|---|---|
| `tokens/semantic.css` | The dashboard and account tokens and their `--color-*` aliases | `apps/web/app/globals.css` |
| `tokens/hotsite-defaults.css` | The `--ba-*` defaults every new tenant starts with, plus `--font-<id>` for each hotsite font | `applyBranding(DEFAULT_HOTSITE_BRANDING)` and `FONT_MAP` in `apps/web/features/platform/hotsite/` |
| `tokens/ik-tokens.css` | The `--ik-*` values the customer-account prototypes read | What the built customer shell renders (`globals.css`, plus Tailwind palette steps) |
| `tokens/tokens.manifest.json` | Every generated variable with its file and origin | The three sources above |
| `css/prototype.css` | The app's stylesheet, compiled: Tailwind v4 over every production component, `app/globals.css`, then the hotsite `--ba-*` defaults and the Inter `@font-face` | `apps/web/app/globals.css` and the production source under `app/`, `features/`, `shared/`, `shells/`, `providers/` |
| `fonts/inter-latin.woff2`, `fonts/OFL.txt` | Inter (latin, variable), self-hosted for the hotsite only, with its licence | The Inter file the app serves (vendored in `apps/web/design-system/css/fonts/`, pinned by hash) |
| `catalog/<entry>/<story>.html`, `catalog/catalog.manifest.json` | What each catalogued component renders for each story, one HTML file per story (an open dialog includes its portal), with generated ids renamed | The real components, rendered by `apps/web/design-system/catalog/html/` from the stories |
| `routes/prototype-routes.json` | Which prototype page stands for each production route that has one | The journey manifests, written by `pnpm --filter @ikaro/architecture-check journey-manifest` |
| `shells/**/*.html`, `shells/shells.manifest.json` | The real shells rendered to one-line HTML: dashboard per role and route (plus the open "Mais" sheet, and one page per drill-down family with no bottom bar), the customer account per tab, the hotsite page frame per session state. Every dashboard and customer partial starts with the skip link and ends its `main` with `id="main-content"`. Each has one `<!-- ds:slot -->` where a page's content goes | The shell components, rendered by `apps/web/design-system/shells/` |

Regenerate after changing any source: `pnpm design-system:tokens`. Check without writing: `pnpm design-system:tokens:check`. The unit test `apps/web/design-system/tokens/generated-files.spec.ts` fails when a committed file differs from the generator's output, and `design-system/**` is in the `app` filter of `.github/app-paths.yml`, which `pr-tests.yml` reads, so a hand edit here runs that test.

Compiled CSS and fonts: `pnpm design-system:css` (check: `pnpm design-system:css:check`). Shell partials: `pnpm design-system:shells` (check: `pnpm design-system:shells:check`). The specs `css.spec.ts` and `generate-shell-files.spec.tsx` fail when a committed file differs from the generator's output, and also fail on a class a partial uses that the stylesheet lacks.

Which pages are hand-written and which are exported, and what may be edited: `docs/DESIGN_SYSTEM.md` § 13.

**Using the partials in a page.** Link `design-system/css/prototype.css`, then write the page's own content between include markers and run `pnpm design-system:pages <page.html>` (`--check` to verify without writing):

```html
<!-- ds:include dashboard role=manager route=/dashboard/bookings -->
  <h1>Agenda</h1>
<!-- /ds:include -->
```

A drill-down page (a booking opened from the list, a create form, a detail) names its fixture route exactly, for example `<!-- ds:include dashboard role=manager route=/dashboard/bookings/booking-1 -->`: it has no bottom bar and a back arrow where the real shell resolves one. The routes that exist are in `shells/shells.manifest.json`.

The script fills in the shell's HTML around your content, in place, and is safe to run again; the content between the markers is kept byte for byte. An unknown shell or attribute lists the valid ones. The names and attributes are in `shells/shells.manifest.json`.

The page frame of the hotsite and the customer account carries the tenant's body font on a wrapper; the compiled stylesheet carries the default tenant branding, so a page shows the default look. The dashboard renders in the system sans font, as the built app does today (nothing loads Geist); the customer account and the hotsite sit under the tenant layout and render in Inter.

**Spec screens** are whole journeys rendered from real components with typed fixtures: one static page per screen of the journey manifest, inside the generated dashboard or tenant hotsite frame, written under `prototypes/`. Define a journey in `apps/web/design-system/spec-screens/journeys/`, list it in `journeys.ts`, then run `pnpm design-system:screens` (check: `pnpm design-system:screens:check`). Each page carries a small script so it can be clicked from `file://`: a link to a production route with a page opens that page, and every other link or button is marked "Não simulado no protótipo". A component that does not exist yet is named in a `GAP` box: alone, or, for a planned journey, above a composition of shipped pieces (`docs/DESIGN_SYSTEM.md` § 9). `generate-screen-files.spec.tsx` fails on a stale, missing or extra page and on a class the stylesheet lacks. `pnpm design-system:screens:browser` opens the pages in a real browser and runs axe (local only).

Catalog HTML equivalents: `pnpm design-system:catalog-html` (check: `pnpm design-system:catalog-html:check`). `generate-catalog-html.spec.tsx` fails when a committed file differs, on a class the stylesheet lacks, and on an inline style or hex colour. The gallery itself is not committed: `pnpm design-system:catalog` serves it, `pnpm design-system:catalog:check` runs the real-browser accessibility checks (`docs/DESIGN_SYSTEM.md` § 11, § 15).

The generators and their specs live in `apps/web/design-system/` (`tokens/`, `css/`, `shells/`, `pages/`, `catalog/`, `spec-screens/`). The decision record is `docs/design-system/spike-decision-record.md`.
