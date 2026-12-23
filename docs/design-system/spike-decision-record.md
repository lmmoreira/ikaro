# TD78 Story 2: spike decision record

**Date:** 2026-12-23 · **Story:** TD78-S02 (`td/TD78-IKARO-DESIGN-SYSTEM-AND-PROTOTYPE-ALIGNMENT.md`) · **Status:** decided; open items listed at the end.

**Spike code:** branch `spike/td78-s02-render-catalog-pilots` at commit `4e165f30373ae9fbbfb2ce09a657bb30c4661f93`, pushed and kept, never merged. Every command below is in `apps/web/spike/README.md` on that branch.

**Environment of every measurement:** 2 vCPU, 7 GB RAM, Ubuntu 26.04, Node 24.21.0, pnpm 11.1.1, Next 16.4.6 (Turbopack), Vite 8, Vitest 4.1.12, Tailwind 4, React 19, `@playwright/test` 1.65.1 driving the chromium headless shell build 1254 that was already on the host (the matching 1255 build was not installed). **Time used:** one working session of about 1 h of spike work, far inside the 3-day budget; no question is left unanswered.

## Decisions

| # | Decision | Evidence |
|---|---|---|
| D1 | **Tier (b) ships.** A prototype screen can be a React screen built from the real components with fixtures, rendered to static HTML. | Q1, Q4: six screens and three shells rendered from the real components in 3.7 s. |
| D2 | **Shell partials are rendered from the real components by a generator**, not authored once with a parity test. | Q4: `DashboardShell`, `CustomerShell` and hotsite modules render from fixtures with only a `next/navigation` stub. |
| D3 | **Prototype stylesheet = the app's real Tailwind v4 entry compiled with PostCSS** (`@tailwindcss/postcss` on `app/globals.css`). | Q2: 116,002 bytes, 0.5 to 1.3 s, identical hash on repeat, no new dependency. |
| D4 | **Visual comparison = Playwright `toHaveScreenshot`**, threshold 0 and `maxDiffPixels` 0, one baseline per project (viewport). Not Vitest browser mode. | Q3: no new dependency; 12 screens, three consecutive runs, zero diff. |
| D5 | **Catalog tool = Storybook 11 with `@storybook/nextjs-vite`.** Ladle is the named fallback; the in-app route is rejected; Histoire is rejected. Stories use CSF so the tool stays swappable. | Q3 matrix below. |
| D6 | **Catalog code, harness and generators live in `apps/web`** (a new folder there, named by Story 3). The top-level `design-system/` and `prototypes/` roots hold **generated static output and docs only (HTML, CSS, markdown), no TSX.** | Q3 layout checks below. |
| D7 | **Baselines and CI.** Baselines are committed beside the specs and are produced and compared only in one pinned browser build, in a container image shared by local runs and CI. Per-PR cost bound: at most 6 runner-minutes, in a job parallel to the existing ones (projected, see Q3). | Q3; cross-host determinism is open (O1). |

## Q1. Render from the real components

Method: `apps/web/spike/render-static.spec.tsx` (Vitest, jsdom, the repo's existing infrastructure) renders each screen with the real component and writes its HTML; Playwright then screenshots the result at 1280 and 390 px.

| Screen | Real component | What the fixture needed | Result |
|---|---|---|---|
| List screen | `ResourceListPage` with its real `useResources` hook | A `QueryClient` seeded under `['resources', tenantId, undefined]`, `TenantProvider`, `FormattingProvider`, `NextIntlClientProvider` with the real pt-BR messages, and a `next/navigation` stub | Renders correctly (filters, grouped rows, badges, actions). No hook mock and **no view/container split was needed**. |
| Dialog | `ui/alert-dialog` | Same providers; a Radix portal renders into `document.body`, so the capture is `document.body.innerHTML` | Renders correctly with the overlay. |
| Tenant-branded hotsite step | `ContactInfoFields` (branded inputs) | A wrapper whose `style` is `applyBranding(DEFAULT_HOTSITE_BRANDING)` | Renders with the `--ba-*` values, including the invalid-field state. |
| Hotsite modules | `HeroModule`, `AboutModule` | Typed props only | Render. All ten `shells/hotsite/components/*Module.tsx` files have no `'use client'` and no fetch call (grep), so the TD's premise that "several fetch their own data" does not hold for them: their data comes through props. My `HeroModule` fixture was cast and rendered no headline, so fixtures must be typed from `@ikaro/types`. |

Cost: the six renders take **3.65 s** wall in one Vitest run (import 1.69 s, tests 0.55 s). The provider harness is 45 lines; each screen adds 10 to 20 lines of fixture. The existing `next/link`, `next/image` and `next/font/google` aliases in `apps/web/vitest.config.ts` are reused; only `next/navigation` needs a stub (`usePathname`, `useRouter`, `useSearchParams`, `useParams`).

Not exercised: mutations (the reactivate and deactivate actions), screens that call a bespoke hook with no React Query cache behind it. Both are Story 6 and 11 concerns.

**Found in a real browser (Vitest browser mode, Ladle, Storybook):** the workspace packages `@ikaro/types` and `@ikaro/i18n` are built as CommonJS (`main: dist/index.js`), so a named import fails in the browser ("does not provide an export named ..."). Every browser-based tool needs an alias to the package `src` entry (two lines each). The Next route and the jsdom path are unaffected.

## Q2. Token and CSS pipeline

`apps/web/spike/build-css.mjs` runs PostCSS with `@tailwindcss/postcss` over the unmodified `app/globals.css`.

- Output `app.css`: **116,002 bytes**, compiled in 0.5 to 1.3 s, **identical sha256 on repeated runs**, with no new dependency. A static HTML file links it and renders the app's real styles (screenshots above).
- **Hotsite isolation experiment** (spike branch only, reverted): changing `--primary` in `globals.css` and recompiling changed the list screen, dialog, dashboard shell and customer shell (desktop) and the first three on mobile, while the hotsite step and hotsite modules stayed **pixel-identical at threshold 0 in both viewports**. Reverting restored 12 of 12. This is a cheap, stack-free proxy for "the hotsite did not move" and Story 4 should keep it as its fast check.
- Limit: this proves the static hotsite renders are isolated from dashboard tokens, not that the app's own hotsite pages (layout, `next/font`, `PublicEnvScript`) are pixel-unchanged. Story 4 still needs its full-page hotsite screenshots on the local E2E stack for that claim.
- Not measured: class-level parity between this stylesheet and the Next build's CSS (the screens match visually; a count of classes was too noisy to be evidence).

## Q3. Catalog tool, visual comparison, layout

### Visual comparison

| | Playwright `toHaveScreenshot` | Vitest browser `toMatchScreenshot` |
|---|---|---|
| New dependencies | none (`@playwright/test` and `@axe-core/playwright` are already in `apps/web`) | `@vitest/browser-playwright` (pinned to the Vitest version), `vitest-browser-react` |
| Determinism at threshold 0 | 12 screens (6 x 2 viewports): **three consecutive compare runs, zero diff** | 1 screen: two consecutive runs, zero diff |
| Time | 12 screens plus axe: **14 to 20 s** per run | 11 to 14 s for one test (start-up dominated) |
| Baseline size | 344 KB for 12 | 38 KB for 1 |
| Setup traps found | `snapshotPathTemplate` must contain `{projectName}`, or the mobile run overwrites the desktop baseline (6 false failures in my first run) | config key is `test.browser.expect.toMatchScreenshot` (a top-level `test.expect` is ignored); CJS alias; `optimizeDeps.include` or Vite reloads the test; baseline file name embeds `chromium-linux` |
| Verdict | **chosen** | rejected: heavier, OS-named baselines, adds two dependencies for no capability the chosen path lacks |

### Catalog tool

| | Storybook 11.1.0 + `@storybook/nextjs-vite` | Ladle 5.1.1 | In-app route (`/ds-spike`) | Histoire |
|---|---|---|---|---|
| Fits this stack | peer ranges accept `next ^16`, `vite ^8`, `react ^19`, `typescript ^6` | peers `react >=18`; **depends on its own `vite ^6`**, a second Vite major next to the repo's Vite 8 | is the app | its docs list Vue and Svelte only: **rejected without a pilot** (React unsupported) |
| Build | **11.3 s**, 7.5 MB | **14 s** (17 s wall), 1.9 MiB | `next build` **47.7 s** (1 m 43 s from cold with the failing type-check), peak 1.98 GB | n/a |
| Rendered the real list screen | yes, identical screenshot on two runs | yes, identical on three runs | yes (200 in 0.38 s), identical on two runs | n/a |
| `next/*` handling | framework-provided (one `parameters.nextjs` entry) | none: I wrote a `next/navigation` stub and aliases | native | n/a |
| axe | addon; 3 page-level findings on an isolated component (`landmark-one-main`, `page-has-heading-one`, `region`) to be switched off for catalog entries | addon; 0 findings | same 3 page-level findings | n/a |
| Cost found | pnpm 11 writes `esbuild: set this to true or false` and `msw: ...` into `allowBuilds` in `pnpm-workspace.yaml` and **every `pnpm exec` and `pnpm run` fails with `ERR_PNPM_IGNORED_BUILDS` until both are decided** (Ladle brings the same two). A supply-chain decision for the adopting story (the spike set both to `false`; the pilots ran). | same | **every top-level folder under `app/` must be a reserved tenant slug**: the backend guard `slug-policy.spec.ts` ("reserves every top-level route segment of the web app") failed the pre-push hook; also type-checked, linted and shipped with the production build; every route in the build's route table is `ƒ` (dynamic) except `/robots.txt` | n/a |
| Verdict | **chosen** | fallback (lighter, but no Next integration and a duplicate Vite) | **rejected** | **rejected** |

Hosted visual-review services (for example Chromatic) are rejected without a pilot: they send the UI to an external service and add a paid dependency.

### Where catalog code lives (checked, not assumed)

| Tool | Finding |
|---|---|
| `pnpm-workspace.yaml` | workspaces are `apps/*` and `packages/*` only; a top-level `design-system/` is not one and could not carry its own dependencies. |
| `apps/web/tsconfig.json` | `include` is `**/*.ts` and `**/*.tsx`, so anything inside `apps/web` is type-checked (my spike files broke `next build` until fixed). A separate package importing `@/features/...` would need the same alias and would invert the app-to-package dependency direction. |
| ESLint | `apps/web/eslint.config.js` applies `files: ['**/*.ts', '**/*.tsx']`; spike files failed `jsx-a11y/aria-role` and `explicit-module-boundary-types` until fixed. |
| Vitest | `include: ['**/*.spec.{ts,tsx}']` picks up a spec anywhere in `apps/web`. |
| Sonar | `sonar.sources` includes `apps/web` wholesale and `sonar.exclusions` lists `apps/web/e2e/**`; catalog code in `apps/web` needs an exclusion (or coverage) decision, in both the sources and the tests paths. |
| dependency-cruiser | the `web` rules classify only `^(app|features|shells|shared)/` as production source; a new top-level folder in `apps/web` is outside those rules. To be re-checked by Story 6. |
| `.gitignore` | no entry collides with `design-system`, `prototypes`, `storybook` or `ladle`. |

Consequence (D6): the harness, stories, generators and baselines live in `apps/web` where the real components, aliases and lint already apply; the generators write static output to the top-level roots. This amends the TD's wording that the catalog sits in `design-system/`.

### CI cost bound (projected, not measured on CI)

Existing jobs in the latest green `pr-tests.yml` run: Web Unit Tests 705 s (660 s of tests), Playwright E2E 701 s and 710 s per shard, change detection 12 s, `pnpm install` 31 s. A new design-system job would add: install 31 s, browser install (the E2E job allows 3 min), CSS 1 s, render spec 4 s, 12 screenshots with axe 14 to 20 s on 2 vCPU, Storybook build 11 s. **Stated bound: at most 6 runner-minutes and 15 MB of artifacts per PR, in a job parallel to the 12-minute ones, so wall-clock neutral.** The 12-screen figure scales roughly 1.7 s per screenshot; Story 6 must re-measure once the catalog has more than 12.

## Q4. Static shell and hotsite rendering

- `DashboardShell` (sidebar, topbar, bottom nav, "more" sheet, manager nav) renders around the real list screen with the providers above and the `usePathname` stub; the screenshot matches the app's look (dark rail, blue active item, badges). `SubscriptionBanner` mounts for a manager and did not appear in the capture; its states (suspended, trial) were not exercised.
- `CustomerShell` (`features/customer/components`, outside `shells/`) renders from plain props: tenant name, slug, user name.
- Hotsite modules render from fixtures (Q1).
- Decision D2: Story 5's partials are produced by a generator that renders the real components, so they cannot drift from them by construction, instead of a hand-authored file plus a parity test. The static output has no interactivity (menus, sheets); prototypes need the closed state and explicit variant files, which is what the journeys already do.
- Tier (b) screens cost 10 to 20 lines of typed fixture per screen plus the shared harness. The fallback, if a screen needs a hook with no cache behind it, is a tier (a) HTML exploration against the same stylesheet and partials.

## Production defects

None proven by the pilots. The `@ikaro/types` and `@ikaro/i18n` CommonJS builds are a tooling constraint, not a defect.

## Open items (handed to a named story)

| # | Open | Owner |
|---|---|---|
| O1 | **Cross-host determinism.** All zero-diff runs used one host and one browser build. Baselines made on another OS or font set will differ (the static pages fall back to the system sans font because `next/font/google` is aliased to a mock). Pin one container image and a self-hosted Inter for the catalog, then re-run the three-times check in CI. | Story 4 |
| O2 | Full-page hotsite screenshots on the local E2E stack (the real app, with layout and fonts) for the "hotsite unchanged" claim. | Story 4 |
| O3 | Decide `allowBuilds` for `esbuild` and `msw` (supply-chain review) before adopting Storybook. | Story 6 |
| O4 | Sonar and dependency-cruiser treatment of the catalog folder in `apps/web`; reserve nothing in `app/`. | Story 6 |
| O5 | Mutation flows and hook-without-cache screens; `SubscriptionBanner` states. | Stories 6 and 11 |
| O6 | Per-PR CI cost measured on a real CI run. | Story 4 and 6 |

## Reproduce

On a clean checkout of the spike commit: `pnpm install --frozen-lockfile`, then the commands in `apps/web/spike/README.md`, run from `apps/web`.

**Done on 2026-12-23 from a fresh clone of the pushed branch (commit above), outside the working tree:** install 53.9 s; `build-css.mjs` 116,002 bytes with the same sha256 prefix (`0a72ce74d9635e3`...) as in the working tree; render spec 6 passed; Playwright baseline creation 12 passed, then two compare runs 12 passed (17.8 s and 17.0 s); Vitest browser mode failed once by design (new baseline) and passed on the second run; `ladle build` 8 s (1.71 MiB); `storybook build` 5.7 s. The cold-cache figures in Q3 (14 s and 11 s) are higher than these warm ones; both are inside the CI bound.

The `next build` route pilot is not repeated there: its files are kept under `spike/in-app-route/` and must be copied to `app/ds-spike/` first (see the README).
