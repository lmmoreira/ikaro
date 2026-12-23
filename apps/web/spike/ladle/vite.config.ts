import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import tsconfigPaths from 'vite-tsconfig-paths';
const r = (p: string): string => path.resolve(__dirname, p);
export default defineConfig({
  plugins: [react(), tsconfigPaths({ root: r('../..') })],
  resolve: {
    alias: [
      { find: /^@ikaro\/types$/, replacement: r('../../../../packages/types/src/index.ts') },
      { find: /^@ikaro\/i18n$/, replacement: r('../../../../packages/i18n/src/index.ts') },
      { find: 'next/font/google', replacement: r('../../__mocks__/next-font-google.ts') },
      { find: 'next/image', replacement: r('../../__mocks__/next-image.ts') },
      { find: 'next/link', replacement: r('../../__mocks__/next-link.ts') },
      { find: 'client-only', replacement: r('../../__mocks__/client-only.ts') },
      { find: 'server-only', replacement: r('../../__mocks__/server-only.ts') },
      { find: 'next/navigation', replacement: r('./next-navigation-stub.ts') },
    ],
  },
});
