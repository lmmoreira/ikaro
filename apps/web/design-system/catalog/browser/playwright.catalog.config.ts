import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

// The catalog's real-browser checks (TD78 Story 6). Local only: no CI job runs them, so run
// `pnpm design-system:catalog:check` before a PR that touches a catalogued component. It builds the
// catalog, serves `storybook-static` and walks every story at 390 and 1280.
export const CATALOG_PORT = 6007;

export default defineConfig({
  testDir: '.',
  testMatch: '*.pw.ts',
  fullyParallel: true,
  reporter: 'list',
  use: { baseURL: `http://127.0.0.1:${CATALOG_PORT}` },
  webServer: {
    // Paths are absolute: the server starts from the config's own folder.
    command: `node ${join(__dirname, 'serve-static.mjs')} ${join(__dirname, '..', '..', '..', 'storybook-static')} ${CATALOG_PORT}`,
    url: `http://127.0.0.1:${CATALOG_PORT}/index.json`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
