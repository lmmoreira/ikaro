// Writes (or, with --check, verifies) the prototype stylesheet and the font it uses in the
// top-level `design-system/` folder: `css/prototype.css`, `fonts/inter-latin.woff2`, `fonts/OFL.txt`.
// Run `pnpm design-system:tokens` first when a token changed: the stylesheet appends the hotsite
// defaults that file holds.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { importTs, repoRoot, webRoot } from '../run-ts.mjs';

const outputDir = join(repoRoot, 'design-system');
const check = process.argv.includes('--check');

const module = await importTs('design-system/css/generate-css-files.ts');
const fontPackageDirectory = dirname(
  createRequire(import.meta.url).resolve('@fontsource-variable/inter/package.json'),
);
const files = await module.generateCssFiles({ webRoot, repoRoot, fontPackageDirectory });

const stale = files.filter((file) => {
  const target = join(outputDir, file.path);
  return !existsSync(target) || !readFileSync(target).equals(Buffer.from(file.content));
});

if (check) {
  if (stale.length > 0) {
    console.error(
      `Stale generated files: ${stale.map((file) => file.path).join(', ')}. Run: pnpm design-system:css`,
    );
    process.exit(1);
  }
  console.log('The prototype stylesheet and font are up to date.');
} else {
  for (const file of files) {
    const target = join(outputDir, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.content);
  }
  console.log(`Wrote ${files.length} files to design-system/`);
}
