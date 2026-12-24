# design-system/

Generated design-system output that prototypes and tools read. **Nothing here is edited by hand.**

| Path | What it is | Source of truth |
|---|---|---|
| `tokens/semantic.css` | The dashboard and account tokens and their `--color-*` aliases | `apps/web/app/globals.css` |
| `tokens/hotsite-defaults.css` | The `--ba-*` defaults every new tenant starts with, plus `--font-<id>` for each hotsite font | `applyBranding(DEFAULT_HOTSITE_BRANDING)` and `FONT_MAP` in `apps/web/features/platform/hotsite/` |
| `tokens/ik-tokens.css` | The `--ik-*` values the customer-account prototypes read | What the built customer shell renders (`globals.css`, plus Tailwind palette steps) |
| `tokens/tokens.manifest.json` | Every generated variable with its file and origin | The three sources above |

Regenerate after changing any source: `pnpm design-system:tokens`. Check without writing: `pnpm design-system:tokens:check`. The unit test `apps/web/design-system/tokens/generated-files.spec.ts` fails when a committed file differs from the generator's output, and `design-system/**` is in the `app` filter of `pr-tests.yml`, so a hand edit here runs that test.

The generator and its specs live in `apps/web/design-system/tokens/`. The decision record is `docs/design-system/spike-decision-record.md`.
