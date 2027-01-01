# prototypes/

For new prototypes; the rules are `docs/DESIGN_SYSTEM.md` § 13. A hand-written page links `design-system/css/prototype.css` (the app's compiled stylesheet) and takes its frame from `<!-- ds:include … -->` markers that `pnpm design-system:pages` expands from `design-system/shells/` (usage and the shell list: `design-system/README.md`). The generated component catalog is under `design-system/catalog/` (`docs/DESIGN_SYSTEM.md` § 15).

A journey exported from the real components (`pnpm design-system:screens`, see `design-system/README.md`) lives here as `prototypes/<actor>/<journey>/`: generated, never hand-edited. Its journey `.md` and manifest stay in `journeys/` (an exported journey that was never built has no `dev-notes.md`); open its `index.html` to click through it. Today: `manager/team/` and `guest/book-a-class/`.

The old prototype pages still live in `journeys/**` (`journeys/LEGACY_PROTOTYPES.md`) and read `journeys/shared/tokens.css` and `journeys/shared/customer-shell.css`; both import their token values from `design-system/tokens/`.
