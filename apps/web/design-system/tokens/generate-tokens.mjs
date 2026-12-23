// Writes (or, with --check, verifies) the generated token stylesheets in `design-system/tokens/`.
// The generator is TypeScript that imports app code, so Vite's module runner loads it with the
// plugins and aliases the unit tests use (the `@/` alias and the `next/font/google` stub).
// `runnerImport` ignores a config file, so those two parts are read from the vitest config and
// passed in directly.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfigFromFile, runnerImport } from 'vite';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outputDir = join(webRoot, '..', '..', 'design-system', 'tokens');
const check = process.argv.includes('--check');

const loaded = await loadConfigFromFile(
  { command: 'serve', mode: 'test' },
  join(webRoot, 'vitest.config.ts'),
);
if (!loaded) throw new Error('apps/web/vitest.config.ts not found');
const { module } = await runnerImport(
  join(webRoot, 'design-system/tokens/generate-token-files.ts'),
  {
    root: webRoot,
    plugins: loaded.config.plugins,
    resolve: { alias: loaded.config.resolve?.alias },
  },
);
const inputs = {
  globalsCss: readFileSync(join(webRoot, 'app/globals.css'), 'utf8'),
  tailwindThemeCss: readFileSync(
    createRequire(import.meta.url).resolve('tailwindcss/theme.css'),
    'utf8',
  ),
};
const files = module.generateTokenFiles(inputs);

const stale = files.filter((file) => {
  const target = join(outputDir, file.path);
  return !existsSync(target) || readFileSync(target, 'utf8') !== file.content;
});

if (check) {
  if (stale.length > 0) {
    console.error(
      `Stale generated tokens: ${stale.map((file) => file.path).join(', ')}. Run: pnpm design-system:tokens`,
    );
    process.exit(1);
  }
  console.log('Generated tokens are up to date.');
} else {
  mkdirSync(outputDir, { recursive: true });
  for (const file of files) writeFileSync(join(outputDir, file.path), file.content);
  console.log(`Wrote ${files.length} files to design-system/tokens/`);
}
