import path from 'node:path';
import type { StorybookConfig } from '@storybook/nextjs-vite';
import { mergeConfig } from 'vite';

// Not a `.storybook/` folder: `tsconfig.json` and ESLint skip dot-folders, and this file is code.
// Run through `pnpm design-system:catalog` (`storybook dev -c design-system/catalog/config`).
const repoRoot = path.resolve(import.meta.dirname, '../../../../..');

const config: StorybookConfig = {
  stories: ['../entries/*.stories.tsx'],
  addons: [],
  framework: '@storybook/nextjs-vite',
  core: { disableTelemetry: true },
  async viteFinal(viteConfig) {
    return mergeConfig(viteConfig, {
      resolve: {
        // `@ikaro/types` and `@ikaro/i18n` are built as CommonJS (`main: dist/index.js`); a browser
        // cannot import a named export from them. The source entry is plain ESM (spike record, Q1).
        // Exact matches only: `@ikaro/i18n/locales/...` is a real subpath of the package.
        alias: [
          {
            find: /^@ikaro\/types$/,
            replacement: path.join(repoRoot, 'packages/types/src/index.ts'),
          },
          {
            find: /^@ikaro\/i18n$/,
            replacement: path.join(repoRoot, 'packages/i18n/src/index.ts'),
          },
        ],
      },
    });
  },
};

export default config;
