# TD78-S02 spike (throwaway, never merged)

Run every command from `apps/web`. `CHROME_BIN` points at a Playwright chromium headless shell; leave it unset
when the browser matching the installed Playwright version is present.

```bash
# Q2 compile the real Tailwind v4 entry (app/globals.css) to a static stylesheet
node spike/build-css.mjs

# Q1 + Q4 render real screens and shells from fixtures to static HTML (jsdom, no app, no stack)
./node_modules/.bin/vitest run spike/render-static.spec.tsx spike/render-hotsite-shell.spec.tsx spike/render-hotsite-modules.spec.tsx

# Q3 visual comparison, Playwright toHaveScreenshot at threshold 0 (first run: add --update-snapshots)
./node_modules/.bin/playwright test -c spike/pw/playwright.spike.config.ts

# Q3 visual comparison, Vitest browser mode toMatchScreenshot (first run creates the baseline and fails by design)
./node_modules/.bin/vitest run -c spike/vitest.browser.config.ts

# Q3 catalog pilots
./node_modules/.bin/ladle build                                   # Ladle
./node_modules/.bin/storybook build -o spike/storybook/build      # Storybook (nextjs-vite)
# in-app route: copy spike/in-app-route to app/ds-spike, then
NODE_OPTIONS=--max-old-space-size=4096 ./node_modules/.bin/next build
```

`pnpm exec` / `pnpm run` need `esbuild` and `msw` set in `allowBuilds` of `pnpm-workspace.yaml`
(Ladle and Storybook pull them in); this branch sets both to `false`.

The route pilot is kept under `spike/in-app-route/` and not under `app/`: a top-level folder under `app/` fails
the backend `slug-policy.spec.ts` guard (every top-level web route segment must be a reserved tenant slug).
