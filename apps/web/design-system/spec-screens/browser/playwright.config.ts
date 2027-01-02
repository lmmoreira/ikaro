import { defineConfig } from '@playwright/test';

// The exported spec screens in a real browser, opened as files (TD78 Story 15a). Local only, like
// the catalog's browser checks: run `pnpm local:e2e --exec pnpm design-system:screens:browser`.
export default defineConfig({
  testDir: '.',
  testMatch: '*.pw.ts',
  reporter: 'list',
});
