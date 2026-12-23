import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';
import { playwright } from '@vitest/browser-playwright';

export default defineConfig({
  plugins: [react(), tsconfigPaths()],
  resolve: {
    alias: [
      {
        find: /^@ikaro\/types$/,
        replacement: path.resolve(__dirname, '../../../packages/types/src/index.ts'),
      },
      {
        find: /^@ikaro\/i18n$/,
        replacement: path.resolve(__dirname, '../../../packages/i18n/src/index.ts'),
      },
      {
        find: 'next/font/google',
        replacement: path.resolve(__dirname, '../__mocks__/next-font-google.ts'),
      },
      { find: 'next/image', replacement: path.resolve(__dirname, '../__mocks__/next-image.ts') },
      { find: 'next/link', replacement: path.resolve(__dirname, '../__mocks__/next-link.ts') },
      { find: 'client-only', replacement: path.resolve(__dirname, '../__mocks__/client-only.ts') },
      { find: 'server-only', replacement: path.resolve(__dirname, '../__mocks__/server-only.ts') },
    ],
  },
  optimizeDeps: {
    include: [
      'next/navigation',
      'next-intl',
      'react-dom/client',
      '@tanstack/react-query',
      'vitest-browser-react',
    ],
  },
  test: {
    include: ['spike/browser/*.browser.spec.tsx'],
    setupFiles: ['spike/browser/setup.ts'],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright({ launchOptions: { executablePath: process.env.CHROME_BIN } }),
      instances: [{ browser: 'chromium' }],
      viewport: { width: 1280, height: 800 },
      expect: {
        toMatchScreenshot: {
          comparatorName: 'pixelmatch',
          comparatorOptions: { threshold: 0, allowedMismatchedPixels: 0 },
        },
      },
    },
  },
});
