// Writes (or, with --check, verifies) the generated token stylesheets in `design-system/tokens/`.
// The generator is TypeScript that imports app code, so `../run-ts.mjs` loads it with the plugins
// and aliases the unit tests use.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { importTs, repoRoot, webRoot } from '../run-ts.mjs';

const outputDir = join(repoRoot, 'design-system', 'tokens');
const check = process.argv.includes('--check');

const module = await importTs('design-system/tokens/generate-token-files.ts');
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
