// Loads a TypeScript module of the web app the way the unit tests do, so a generator can import app
// code: Vite's module runner with the plugins and aliases of `vitest.config.ts` (the `@/` alias and
// the `next/font/google` stub). `runnerImport` ignores a config file, so those two parts are read
// from the vitest config and passed in directly. Shared by every `design-system` generator entry.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfigFromFile, runnerImport } from 'vite';

export const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
export const repoRoot = join(webRoot, '..', '..');

// `modulePath` is relative to `apps/web`.
export async function importTs(modulePath) {
  const loaded = await loadConfigFromFile(
    { command: 'serve', mode: 'test' },
    join(webRoot, 'vitest.config.ts'),
  );
  if (!loaded) throw new Error('apps/web/vitest.config.ts not found');
  const { module } = await runnerImport(join(webRoot, modulePath), {
    root: webRoot,
    plugins: loaded.config.plugins,
    resolve: { alias: loaded.config.resolve?.alias },
  });
  return module;
}
