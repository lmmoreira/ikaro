import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { config as loadDotenv } from 'dotenv';

const playwrightEnvPath = path.resolve(__dirname, '.env.playwright.local');

loadDotenv({ path: playwrightEnvPath, quiet: true });

export default defineConfig({
  testDir: './e2e',
  // Refuses a run outside `pnpm local:e2e` (GitHub Actions excepted). An absolute path, so a config
  // outside the repo that imports this one still loads it.
  globalSetup: path.join(__dirname, 'e2e', 'global-setup.cjs'),
  // CI shards the suite across jobs (--shard=N/M). With fullyParallel on, Playwright would split
  // individual tests; off, it splits by file, so a file's tests (and its serial groups) stay together.
  fullyParallel: !process.env.CI,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // A local run shares the machine with other work and compiles each route on its first visit, so an
  // assertion waits longer than Playwright's 5 s. CI keeps the default.
  expect: { timeout: process.env.GITHUB_ACTIONS === 'true' ? 5_000 : 15_000 },
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000',
    trace: 'on-first-retry',
    // TD38: deliberately NOT setting X-Web-Internal-Key here via extraHTTPHeaders. That option
    // applies to the whole browser context -- not just Playwright's own page.request.* API
    // calls, but every real fetch/XHR the page itself makes too. It broke the guest photo
    // upload and hotsite image upload flows: both PUT the file directly from the browser to a
    // GCS signed URL, and a signed URL's CORS preflight only allows the exact header set baked
    // into X-Goog-SignedHeaders -- an extra unsigned header made fake-gcs-server's (and real
    // GCS's) preflight reject the request with a 403 and no CORS headers at all, which Chrome
    // then reports as a generic "blocked by CORS policy" fetch failure (found by reproducing
    // the CI failure locally and inspecting the Playwright trace's network log, TD38 PR #298).
    // The 12 e2e/helpers/** files that call the BFF directly (bypassing the /v1 gateway, for
    // test-setup speed) instead pass X-Web-Internal-Key explicitly per call -- see
    // e2e/helpers/auth/shared.ts's WEB_INTERNAL_KEY export.
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // webServer intentionally omitted — tests run against an already-running stack.
  // Local: `pnpm local:e2e` starts it, runs with one worker and removes it (scripts/local-e2e.sh)
  // CI: the `e2e` job in app-tests.yml starts the full stack before running Playwright (absorbed from M16-S06).
});
