import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [react(), tsconfigPaths()],
  test: {
    environment: 'node',
    globals: true,
    testTimeout: 10_000,
    setupFiles: ['./vitest.setup.ts'],
    include: ['**/*.spec.{ts,tsx}'],
    // Vitest swaps a stylesheet for an empty string unless it is listed here. The catalog's
    // foundation entries import `app/globals.css` and Tailwind's `theme.css` as text (`?raw`), the
    // same way Storybook does, and read their tokens from it.
    css: { include: [/\.css\?raw$/] },
    exclude: ['**/node_modules/**', '**/.next/**', '**/e2e/**'],
    // components/hotsite specs run in jsdom — each spec file declares:
    //   // @vitest-environment jsdom
    // shared/lib/** stays in the default node environment with no change.
    coverage: {
      provider: 'v8',
      reporter: ['lcov', 'text-summary'],
      reportsDirectory: './coverage',
      thresholds: {
        statements: 90,
        branches: 80,
        functions: 90,
        lines: 99.9,
      },
      include: [
        'shared/lib/**',
        'shared/utils/**',
        'shared/components/**',
        'app/**',
        'providers/**',
        'features/**',
        'shells/**',
        'design-system/**/*.{ts,tsx}',
        // test-utils.tsx and __mocks__/** are real, normally-`import`ed modules (renderWithIntl,
        // getPillOption, the next/image|next/link|next/font/google|client-only|server-only
        // replacements below) — every spec that imports them already exercises real coverage for
        // them, so they belong here rather than in sonar-project.properties' coverage.exclusions.
        // vitest.setup.ts deliberately isn't listed: it loads via Vitest's own `setupFiles`
        // mechanism (line 12), outside the per-spec-file module graph v8's coverage provider
        // instruments — confirmed empirically, it produces zero lcov entries even when added here.
        'test-utils.tsx',
        '__mocks__/**',
      ],
      exclude: [
        '**/*.spec.*',
        '**/node_modules/**',
        '**/.next/**',
        '**/app/**/page.tsx',
        '**/app/**/layout.tsx',
        // The catalog's Storybook config and its local real-browser checks run in Storybook and
        // Playwright, never in Vitest.
        'design-system/catalog/config/**',
        'design-system/catalog/browser/**',
        'design-system/spec-screens/browser/**',
        'playwright.config.ts',
      ],
    },
  },
  resolve: {
    alias: {
      // Module-level side effects: these modules run infra code at import time — always swap globally.
      // next/link also causes Vite v8 import-analysis to reject JSX in vi.mock() factory closures
      // when the mock spans multiple lines, so it is aliased globally instead of per-file.
      'next/font/google': path.resolve(__dirname, '__mocks__/next-font-google.ts'),
      'next/image': path.resolve(__dirname, '__mocks__/next-image.ts'),
      'next/link': path.resolve(__dirname, '__mocks__/next-link.ts'),
      'client-only': path.resolve(__dirname, '__mocks__/client-only.ts'),
      'server-only': path.resolve(__dirname, '__mocks__/server-only.ts'),
    },
  },
});
