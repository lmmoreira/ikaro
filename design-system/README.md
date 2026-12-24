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
| `shells/**/*.html`, `shells/shells.manifest.json` | The real shells rendered to one-line HTML: dashboard per role and route (plus the open "Mais" sheet), the customer account per tab, the hotsite page frame per session state. Each has one `<!-- ds:slot -->` where a page's content goes | The shell components, rendered by `apps/web/design-system/shells/` |

Regenerate after changing any source: `pnpm design-system:tokens`. Check without writing: `pnpm design-system:tokens:check`. The unit test `apps/web/design-system/tokens/generated-files.spec.ts` fails when a committed file differs from the generator's output, and `design-system/**` is in the `app` filter of `pr-tests.yml`, so a hand edit here runs that test.

Compiled CSS and fonts: `pnpm design-system:css` (check: `pnpm design-system:css:check`). Shell partials: `pnpm design-system:shells` (check: `pnpm design-system:shells:check`). The specs `css.spec.ts` and `generate-shell-files.spec.tsx` fail when a committed file differs from the generator's output, and also fail on a class a partial uses that the stylesheet lacks.

**Using the partials in a page.** Link `design-system/css/prototype.css`, then write the page's own content between include markers and run `pnpm design-system:pages <page.html>` (`--check` to verify without writing):

```html
<!-- ds:include dashboard role=manager route=/dashboard/bookings -->
  <h1>Agenda</h1>
<!-- /ds:include -->
```

The script fills in the shell's HTML around your content, in place, and is safe to run again; the content between the markers is kept byte for byte. An unknown shell or attribute lists the valid ones. The names and attributes are in `shells/shells.manifest.json`.

The page frame of the hotsite and the customer account carries the tenant's body font on a wrapper; the compiled stylesheet carries the default tenant branding, so a page shows the default look. The dashboard renders in the system sans font, as the built app does today (nothing loads Geist); the customer account and the hotsite sit under the tenant layout and render in Inter.

The generators and their specs live in `apps/web/design-system/` (`tokens/`, `css/`, `shells/`, `pages/`). The decision record is `docs/design-system/spike-decision-record.md`.
