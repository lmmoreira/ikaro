# prototypes/

For new prototypes. Link `design-system/css/prototype.css` (the app's compiled stylesheet) and build each page with `<!-- ds:include … -->` markers that `pnpm design-system:pages` expands from `design-system/shells/` (usage and the shell list: `design-system/README.md`). The generated component catalog is under `design-system/catalog/` (`docs/DESIGN_SYSTEM.md` § 15).

Prototype pages still live in `journeys/**` and read `journeys/shared/tokens.css` and `journeys/shared/customer-shell.css`; both import their token values from `design-system/tokens/`.
