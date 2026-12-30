# TD78 Story 2: spike decision record

**Date:** 2026-12-23 · **Story:** TD78-S02 (`td/TD78-IKARO-DESIGN-SYSTEM-AND-PROTOTYPE-ALIGNMENT.md`) · **Status:** decided; open items listed at the end.

**Spike code:** branch `spike/td78-s02-render-catalog-pilots` at commit `20914936117f1de5f88f7e7b02cb366cbc7b1aa9`, pushed and kept, never merged. It adds the hotsite shell pilot and the ten-module pilot to the first commit, `4e165f30373ae9fbbfb2ce09a657bb30c4661f93`. Every command below is in `apps/web/spike/README.md` on that branch, and every one was re-run from a fresh clone of the cited commit (Reproduce).

**Environment of every measurement:** 2 vCPU, 7 GB RAM, Ubuntu 26.04, Node 24.21.0, pnpm 11.1.1, Next 16.4.6 (Turbopack), Vite 8, Vitest 4.1.12, Tailwind 4, React 19, `@playwright/test` 1.65.1 driving the chromium headless shell build 1254 that was already on the host (the matching 1255 build was not installed). **Container check:** `mcr.microsoft.com/playwright:v1.65.1-noble` (Ubuntu 24.04, the same base as CI's `ubuntu-latest`; Chromium build 1255; image 3.67 GB), run as the host user against a scratch clone, never against the repository workspace.

**Time used** (reconstructed from the session's tool timestamps; the pilots overlapped, so the windows do too; no question was left unanswered). The first pilot pass ran 15:57 to 16:23 UTC, about 26 minutes; repairs, the clean-clone check and the review-round additions came after.

| Question | Window | Fixes needed before it worked |
|---|---|---|
| Q1 render from real components | 15:57 to 16:03 (about 6 min) | 1: the first spec resolved its output path with `import.meta.url`, which is not a `file:` URL under jsdom |
| Q2 token and CSS pipeline | 15:59 to 16:03 (about 4 min) | none for the build; the isolation experiment ran once |
| Q3 catalog tool and visual comparison | 16:00 to 16:23 (about 23 min, five pilots) | Playwright 1 (`{projectName}` in the snapshot path); Vitest browser 3 (CJS alias, config key, `optimizeDeps`); Ladle 0; Storybook 1 (a lint fix in `preview.tsx`); in-app route 2 (type-check, then the slug guard at push) |
| Q4 static shells and hotsite | dashboard and customer shells 15:59 to 16:03; hotsite shell added after review (about 25 min including three compare runs and the isolation re-run), then the other eight modules (about 20 min including baselines and three compare runs) | 0 |
| Clean-clone reproduction | 16:43 to 16:50; route build repeated after review, about 10 min | 0 |
| Cross-host container run (added after review) | about 12 min including the 65 s image pull | 0 |

## Decisions

| # | Decision | Evidence |
|---|---|---|
| D1 | **Tier (b) ships.** A prototype screen can be a React screen built from the real components with fixtures, rendered to static HTML. | Q1, Q4: six screens render in 3.7 s, and the dashboard, customer and hotsite shells (header bar in five session states, footer) render from the real components. |
| D2 | **Shell partials are rendered from the real components by a generator**, not authored once with a parity test. | Q4: `DashboardShell`, `CustomerShell`, `HotsiteAuthBar` (loading, signed out, customer, staff) and `Footer` render from fixtures with a `next/navigation` stub, plus a stubbed `fetch` for the hotsite bar (it reads `/api/session` in an effect). |
| D3 | **Prototype stylesheet = the app's real Tailwind v4 entry compiled with PostCSS** (`@tailwindcss/postcss` on `app/globals.css`). | Q2: 116,002 bytes, 0.5 to 1.3 s, identical hash on repeat, no new dependency. |
| D4 | *Superseded, not built (see O1).* **Visual comparison = Playwright `toHaveScreenshot`**, threshold 0 and `maxDiffPixels` 0, one baseline per project (viewport). Not Vitest browser mode. | Q3: no new dependency; 42 screens (21 x 2 viewports), three consecutive runs, zero diff; the same baselines pass in an Ubuntu 24.04 container. |
| D5 | **Catalog tool = Storybook 11 with `@storybook/nextjs-vite`.** Ladle is the named fallback; the in-app route is rejected; Histoire is rejected. Stories use CSF so the tool stays swappable. | Q3 matrix below. |
| D6 | **Catalog code, harness and generators live in `apps/web`** (a new folder there, named by Story 3). The top-level `design-system/` and `prototypes/` roots hold **no TSX or TS source**: generated static output (HTML, CSS, and the catalog tool's built JavaScript bundles and images if Story 6 commits the built catalog) and markdown only. | Q3 layout checks below. |
| D7 | *Superseded, not built (see O1).* **Baselines and CI.** Baselines are committed beside the specs and are produced and compared in one pinned image (`mcr.microsoft.com/playwright`, version equal to `@playwright/test`), shared by local runs and CI. Per-PR cost bound: at most 6 runner-minutes, in a job parallel to the existing ones (projected from the container measurements, see Q3). | Q3: baselines made on the host passed in the container at zero diff (42 of 42, twice); the CI run itself is still unmeasured (O6). |

## Q1. Render from the real components

Method: `apps/web/spike/render-static.spec.tsx` (Vitest, jsdom, the repo's existing infrastructure) renders each screen with the real component and writes its HTML; Playwright then screenshots the result at 1280 and 390 px.

| Screen | Real component | What the fixture needed | Result |
|---|---|---|---|
| List screen | `ResourceListPage` with its real `useResources` hook | A `QueryClient` seeded under `['resources', tenantId, undefined]`, `TenantProvider`, `FormattingProvider`, `NextIntlClientProvider` with the real pt-BR messages, and a `next/navigation` stub | Renders correctly (filters, grouped rows, badges, actions). No hook mock and **no view/container split was needed**. |
| Dialog | `ui/alert-dialog` | Same providers; a Radix portal renders into `document.body`, so the capture is `document.body.innerHTML` | Renders correctly with the overlay. |
| Tenant-branded hotsite step | `ContactInfoFields` (branded inputs) | A wrapper whose `style` is `applyBranding(DEFAULT_HOTSITE_BRANDING)` | Renders with the `--ba-*` values, including the invalid-field state. |
| Hotsite modules | all ten `shells/hotsite/components/*Module.tsx`: `HeroModule`, `AboutModule`, `BookingCtaModule`, `ContactModule`, `ContentBlockModule`, `GalleryModule`, `LeadFormModule`, `ServiceListModule`, `TestimonialsModule`, `TrialSignupCtaModule` | Typed fixtures from `@ikaro/types` (no cast), `Providers` (the intl provider covers the four modules that call `useTranslations`), a `next/navigation` stub, and `hotsiteServiceBookingDefaults` from `test-utils.tsx` for the service fixtures | All ten render, one capture each (`render-hotsite-modules.spec.tsx`, 10 tests in 3.1 s). None has `'use client'` or a fetch call (grep), so the TD's premise that "several fetch their own data" does not hold for them: their data comes through props. The first pilot's `HeroModule` fixture was cast and rendered no headline; the typed one renders it, so fixtures must be typed from `@ikaro/types`. |
| Hotsite shell | `HotsiteAuthBar` (with `HotsiteNavigation` and `HotsiteAuthBarSignedOut`) and `Footer`, the pieces the `[slug]` pages and `HotsiteModuleView` compose | `fetch` stubbed per session state (the bar renders a skeleton, then reads `/api/session`), the same providers and `next/navigation` stub, typed `HotsiteNavigationItem[]` and `HotsiteBusinessInfoResponse` fixtures | Five captures render: loading skeleton, signed out, customer, staff, footer. No component change. The `[slug]` page and layout files are server components and were not rendered; Story 5 assembles the shell from these pieces. |

Cost: the six renders take **3.65 s** wall in one Vitest run (import 1.69 s, tests 0.55 s); the hotsite shell spec adds five captures (11 tests in 4.4 s with both specs). The provider harness is 45 lines; each screen adds 10 to 20 lines of fixture. The existing `next/link`, `next/image` and `next/font/google` aliases in `apps/web/vitest.config.ts` are reused; only `next/navigation` needs a stub (`usePathname`, `useRouter`, `useSearchParams`, `useParams`).

Not exercised: mutations (the reactivate and deactivate actions), screens that call a bespoke hook with no React Query cache behind it. Both are Story 6 and 11 concerns.

**Found in a real browser (Vitest browser mode, Ladle, Storybook):** the workspace packages `@ikaro/types` and `@ikaro/i18n` are built as CommonJS (`main: dist/index.js`), so a named import fails in the browser ("does not provide an export named ..."). Every browser-based tool needs an alias to the package `src` entry (two lines each). The Next route and the jsdom path are unaffected.

## Q2. Token and CSS pipeline

`apps/web/spike/build-css.mjs` runs PostCSS with `@tailwindcss/postcss` over the unmodified `app/globals.css`.

- Output `app.css`: **116,002 bytes**, compiled in 0.5 to 1.3 s, **identical sha256 on repeated runs**, with no new dependency. A static HTML file links it and renders the app's real styles (screenshots above).
- **Token isolation experiment** (spike branch only, reverted), one token: changing `--primary` in `globals.css` and recompiling failed 7 of 42 comparisons, all of them dashboard-side (list screen, dialog and dashboard shell on both viewports, customer shell on desktop), while all 34 hotsite renders (the hotsite step, the ten modules, the five hotsite-shell captures and the combined modules page, on both viewports) stayed **pixel-identical at threshold 0**. Reverting restored 42 of 42, and the stylesheet hash returned to its original value. On the earlier 22-screen set the same experiment in the container gave the same split (7 failed, 15 passed). This proves isolation from **one dashboard token** on static renders, not from every dashboard token; it is a cheap, stack-free proxy for "the hotsite did not move", and Story 4 should keep it as its fast check and widen it to the tokens its own diff touches.
- Limit: this proves the static hotsite renders are isolated from dashboard tokens, not that the app's own hotsite pages (layout, `next/font`, `PublicEnvScript`) are pixel-unchanged. Story 4 still needs its full-page hotsite screenshots on the local E2E stack for that claim.
- Not measured: class-level parity between this stylesheet and the Next build's CSS (the screens match visually; a count of classes was too noisy to be evidence).

## Q3. Catalog tool, visual comparison, layout

### Visual comparison

| | Playwright `toHaveScreenshot` | Vitest browser `toMatchScreenshot` |
|---|---|---|
| New dependencies | none (`@playwright/test` and `@axe-core/playwright` are already in `apps/web`) | `@vitest/browser-playwright` (pinned to the Vitest version), `vitest-browser-react` |
| Determinism at threshold 0 | 42 screens (21 x 2 viewports): **three consecutive compare runs, zero diff**, and again in a fresh clone; the same baselines pass in the Ubuntu 24.04 container (below) | 1 screen: two consecutive runs, zero diff |
| Time | 42 screens plus axe: **39 to 53 s** per run on the host | 11 to 14 s for one test (start-up dominated) |
| Baseline size | about 740 KB for 42 | 38 KB for 1 |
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

### Cross-host check (container, added after review)

Baselines were made on the host (Ubuntu 26.04, chromium headless shell 1254) and compared, unchanged, in `mcr.microsoft.com/playwright:v1.65.1-noble` (Ubuntu 24.04, Chromium 1255), with the repository clone mounted and the container running as the host user:

| Run | Result |
|---|---|
| Compare, `--update-snapshots=none` (a missing baseline fails), run 1 | **42 passed**, 40.0 s of tests, 41.6 s wall including container start |
| Same, run 2 | **42 passed**, 45.7 s, 47.1 s wall |
| Negative control: `--primary` changed, same command (measured on the earlier 22-screen set) | 7 failed, 15 passed: the same dashboard-side split as on the host, so the comparison is live |

For these static pages the baselines are portable across the two environments, at threshold 0. This narrows O1 but does not close it: the pages use the system sans fallback (`next/font/google` is aliased to a mock), both environments happened to resolve it to the same rendering, and a font change on a runner would move every baseline, so the image stays pinned (D7). Not measured: a real CI run (O6).

**A determinism trap found here:** the footer prints the current year ("© 2026"), so its baseline would change on 1 January. The generator must pin the clock for any render that shows a date (Story 5 owns it, O7), the same rule the repo applies to tests that depend on the calendar day.

### CI cost bound (projected from the container measurements, not measured on CI)

Existing jobs in the latest green `pr-tests.yml` run: Web Unit Tests 705 s (660 s of tests), Playwright E2E 701 s and 710 s per shard, change detection 12 s, `pnpm install` 31 s. A new design-system job would add: install 31 s, the pinned image pull (65 s measured here for 3.67 GB, replacing the E2E job's browser install, which allows 3 min), CSS 1 s, render specs 5 s, 42 screenshots with axe 42 to 47 s wall in the container, Storybook build 11 s: about 2.7 minutes in total. **Stated bound: at most 6 runner-minutes and 15 MB of artifacts per PR, in a job parallel to the 12-minute ones, so wall-clock neutral.** The 42-screen figure scales roughly 1.1 s per screenshot; Story 6 must re-measure once the catalog has more than 42.

## Q4. Static shell and hotsite rendering

- `DashboardShell` (sidebar, topbar, bottom nav, "more" sheet, manager nav) renders around the real list screen with the providers above and the `usePathname` stub; the screenshot matches the app's look (dark rail, blue active item, badges). `SubscriptionBanner` mounts for a manager and did not appear in the capture; its states (suspended, trial) were not exercised.
- `CustomerShell` (`features/customer/components`, outside `shells/`) renders from plain props: tenant name, slug, user name.
- The hotsite shell renders from fixtures: `HotsiteAuthBar` with its navigation in four states (loading skeleton, signed out, customer, staff) and `Footer` (Q1 table). Its session state comes from a `fetch('/api/session')` in an effect, so the generator stubs `fetch` per state and waits for the skeleton to leave; no component change was needed. The footer shows the current year, which the generator must pin (Cross-host check above).
- All ten hotsite modules render from typed fixtures (Q1 table); the `[slug]` page and layout composition is not rendered (O7).
- Decision D2: Story 5's partials are produced by a generator that renders the real components, so they cannot drift from them by construction, instead of a hand-authored file plus a parity test. The static output has no interactivity (menus, sheets); prototypes need the closed state and explicit variant files, which is what the journeys already do.
- Tier (b) screens cost 10 to 20 lines of typed fixture per screen plus the shared harness. The fallback, if a screen needs a hook with no cache behind it, is a tier (a) HTML exploration against the same stylesheet and partials.

## Production defects

None proven by the pilots. The `@ikaro/types` and `@ikaro/i18n` CommonJS builds are a tooling constraint, not a defect.

## Open items (handed to a named story)

| # | Open | Owner |
|---|---|---|
| O1 | **Closed 2026-12-24 (TD78 Story 5): not built, user decision.** The committed visual-comparison harness, its pinned image and its CI job were dropped; Story 5 proved the shells against the real app once instead (see below). **Cross-host determinism, narrowed by measurement.** Host baselines passed in an Ubuntu 24.04 container at zero diff, twice (Cross-host check). Still open: the pages fall back to the system sans font (`next/font/google` is aliased to a mock), so a runner font change would move every baseline. Pin the image and a self-hosted Inter for the catalog, and repeat the three-run check on a real CI run. | Story 5 |
| O2 | Full-page hotsite screenshots on the local E2E stack (the real app, with layout and fonts) for the "hotsite unchanged" claim. Story 4 proves it with a one-off before and after (not a committed harness). | Story 4 (one-off) |
| O3 | **Closed 2026-12-24 (TD78 Story 6).** `esbuild: false` and `msw: false` in `pnpm-workspace.yaml`: Storybook builds with Vite 8 (rolldown), which needs no `esbuild` install script, and `msw` is only an optional mocking addon the catalog does not use. A dependency that later needs a build script is a reviewed addition, not a default. | Story 6 |
| O4 | **Closed 2026-12-24 (TD78 Story 6).** The catalog lives in `apps/web/design-system/catalog/`, nothing in `app/`. `scripts/dep-cruise.cjs` excludes `storybook-static`, the Storybook `main.ts` and the story list; Sonar and Vitest coverage exclude `catalog/config/**` and `catalog/browser/**`; the HTML equivalents are in `.prettierignore`. | Story 6 |
| O5 | **Partly closed 2026-12-24 (Story 6).** The pilot shows dialogs opened from state and from a trigger, and a mutation result as `FeedbackMessage`; the shared `Providers` harness (`design-system/shells/harness.tsx`) is the catalog's decorator. Still open: hook-without-cache screens and `SubscriptionBanner` states. | Story 11 |
| O6 | **Closed 2026-12-24: not applicable.** There is no per-PR visual job to cost. | Story 5 and 6 |
| O7 | **Partly closed 2026-12-24 (Story 5).** The clock is pinned for the shell renders (`PINNED_NOW`, only `Date` is faked), so the footer year is stable. The tenant layout (`app/[slug]/layout.tsx`) is a server component the generator cannot render, so the hotsite and customer partials wrap their shell in its root (`id="hotsite-root"`, body font) written in the generator, and `shells.spec.tsx` fails when the layout loses it. Hotsite modules are not composed into a page: the catalog (Story 6) owns them. | Story 5, Story 6 |

## Reproduce

On a clean checkout of the spike commit: `pnpm install --frozen-lockfile`, then the commands in `apps/web/spike/README.md`, run from `apps/web`.

**Done on 2026-12-23 from a fresh clone of the cited commit `20914936117f1de5f88f7e7b02cb366cbc7b1aa9` (a new `git clone` of the pushed branch, outside the working tree), every command of the README in order, all results from that one clone:**

| Command | Result |
|---|---|
| `pnpm install --frozen-lockfile` | success |
| `node spike/build-css.mjs` | 116,002 bytes, sha256 prefix `0a72ce742d9635e3`, the same as in the working tree and at the first commit |
| `vitest run` of the three render specs | 21 passed (6 + 5 + 10) |
| Playwright, baseline creation (`--update-snapshots`) | 42 passed, 45.3 s |
| Playwright compare, runs 1 and 2 (`--update-snapshots=none`) | 42 passed twice (42.4 s and 42.1 s) |
| Vitest browser mode, first run | failed by design (the new baseline is created) |
| Vitest browser mode, second run | 1 passed |
| `ladle build` | success, 7.8 s of Vite build, 1.92 MiB |
| `storybook build` | success, 3.6 s of Vite build, 7.5 MB |
| In-app route: `spike/in-app-route/` copied to `app/ds-spike/` (not committed, removed afterwards), `next build` | compiled in 44 s |
| `next start` and a request to `/ds-spike` | 200 in 0.33 s; the screenshot and axe script reported the same three page-level findings (`landmark-one-main`, `page-has-heading-one`, `region`); the server was stopped by its pid and the port was free |
| Container comparison (Cross-host check) with this clone's baselines | 42 passed twice |
| `--primary` isolation experiment in this clone | 7 of 42 failed, all dashboard-side; 34 hotsite renders identical; restored 42 of 42 |

The first clean-clone pass (commit `4e165f30`, install 53.9 s, 12 screens) and the in-between runs gave the same results for the commands they covered. The warm figures here are lower than the cold-cache ones in Q3 (14 s and 11 s); both are inside the CI bound. Per-command wall times for this pass were not captured (the timing helper failed), so only the tools' own timings are quoted.

## Story 5 one-off proof: shells against the real app (2026-12-24)

Method: the local E2E stack (`pnpm infra:e2e`, `pnpm dev`), Playwright Chromium 1.65, desktop 1280 and mobile 390. For each shell the real page was captured with its content masked, and the generated partial was loaded over `file://` with `design-system/css/prototype.css`, with the seeded tenant's name, user, date and (hotsite) branding put into the partial so only structure and styling could differ. The two PNGs were compared pixel by pixel in the browser (no tolerance: any channel difference counts). The script was a throw-away spec and is not committed.

| Shell | Desktop 1280 | Mobile 390 |
|---|---|---|
| Dashboard, manager, Agenda | 0 differing pixels | 0 |
| Dashboard, staff, Agenda | 0 | 0 |
| Customer account, home | 0 | 0 |
| Hotsite header, signed out | 0 | 96 (the nav menu button, drawn only when the tenant has navigation links; the seeded tenant has none) |
| Hotsite footer | 0 | 0 |

Findings:

- **Inter file.** The first build used `@fontsource-variable/inter` 5.3.2, and hotsite and customer text came out about 4% wider than the app's (4,351 differing pixels on the customer header), because `next/font/google` serves Google's build of Inter (48,260 bytes against 48,368) and no fontsource release has it (nine releases from 5.0.0 to 5.3.0 compared by hash). Decided with the owner on 2026-12-24: the generator ships the app's own file, vendored in `apps/web/design-system/css/fonts/` with its licence and pinned by sha256 in `css.spec.ts` (refresh steps are in `generate-css-files.ts`). With that file every shell above is at 0 pixels. The cost is a binary in the repo that is refreshed by hand if Google changes the file the app downloads; the pin fails the spec when the file is altered, not when Google's build moves.
- **Geist.** `globals.css` declared `--font-geist-sans` and `--font-geist-mono` and nothing loaded them, so the browser dropped the declaration and the dashboard rendered in Tailwind's default sans stack (computed `font-family` on `body`: `-apple-system, BlinkMacSystemFont, "Segoe UI", …`); the customer account and the hotsite sit under the tenant layout's root and render in Inter. Closed in Story 6a: the dead references are removed and that stack is pinned in `globals.css` (`--font-sans`), so nothing changes: the computed `font-family` is identical on twelve screens of the running app (hotsite, dashboard, customer account) and eleven of them are bit-identical at threshold 0 before and after. The twelfth, the loyalty list, shows one extra customer row that the run itself created. The mono declaration went with it: `font-mono` (used once, on the hotsite manifest editor's textarea) now reaches Tailwind's default monospace stack, where it used to fall back to the sans stack; no `<code>`, `<pre>` or `<kbd>` element exists in the app.
- **Footer.** No seeded tenant has a footer module, so it was enabled on `autospa-premium` through the hotsite editor (Layout, Footer, Publish) on the disposable E2E database, and the real footer was captured at 1280 and 390 with the tenant's brand name, initial and `--ba-*` values put into the partial and its tagline line removed (the seeded footer has none). Result: 0 differing pixels at both widths, with the dev-tools badge hidden.
- **Not compared against the live app:** the owner role, the open "Mais" sheet and the customer Bookings and Loyalty tabs. They are rendered from the same components and stylesheet and are covered by the jsdom specs only.
- **Active state.** The real dashboard and customer navigation marked the active item with a class only, so the partials had no `aria-current`. Decided with the owner on 2026-12-24 (PR review round 2): the Sidebar, BottomNav, the scheduling-exceptions sidebar item and the customer tab and bottom navs now set `aria-current="page"` on the active item (a disabled item never has it), with specs, and the partials carry it. No hotsite component changed.

## Catalog cost, measured (TD78 Story 6)

- `pnpm design-system:catalog:build` (25 stories): about 13 s.
- `pnpm design-system:catalog:check` (build plus 320 real-browser checks, 25 stories at 390 and 1280, four workers): about 4.5 to 8 minutes on the development machine. No CI job runs it (user decision), so the cost is paid locally when a catalogued component changes.
- What the browser checks found in the pilot: forced-colors mode removed the focus ring of every `Button` (`focus-visible:outline-none`; fixed with `outline-hidden`), and `ui/alert-dialog` did not return focus to an opener that is not a trigger (fixed with the shared `useOpenerFocusReturn`).
- `@storybook/addon-a11y` was tried and removed: it runs axe in the page and raced with the `@axe-core/playwright` run (`Axe is already running`). The catalog runs axe once, from Playwright.- Hotsite unchanged, proven once on the local E2E stack (nothing committed): `origin/main` versions of `globals.css` and the five primitives against this branch, Playwright `toHaveScreenshot` at `threshold: 0`, six guest pages (two tenants, home, login, booking, lead form, trial) at 1280 and 390: 12 of 12 identical (one mobile capture differed only by the Next dev "Compiling..." badge and passed on a warm rerun).
