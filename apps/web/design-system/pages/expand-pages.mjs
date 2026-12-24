// Expands the `<!-- ds:include … -->` directives of static prototype pages in place, from the
// generated shells in `design-system/shells/`. With --check it changes nothing and fails when a page
// holds stale chrome. Usage: pnpm design-system:pages [--check] <page.html>…
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { importTs, repoRoot } from '../run-ts.mjs';

const args = process.argv.slice(2);
const check = args.includes('--check');
// pnpm runs the script from `apps/web`; a page path is read from where the command was typed.
const cwd = process.env.INIT_CWD ?? process.cwd();
const pages = args.filter((arg) => arg !== '--check').map((arg) => resolve(cwd, arg));
if (pages.length === 0) {
  console.error('Usage: pnpm design-system:pages [--check] <page.html>…');
  process.exit(2);
}

const { expandPage } = await importTs('design-system/pages/expand-shells.ts');
const shellsDirectory = join(repoRoot, 'design-system', 'shells');
const manifest = JSON.parse(readFileSync(join(shellsDirectory, 'shells.manifest.json'), 'utf8'));
const catalog = {
  variants: manifest.variants,
  read: (file) => readFileSync(join(shellsDirectory, file), 'utf8'),
};

let stale = 0;
for (const page of pages) {
  const before = readFileSync(page, 'utf8');
  let after;
  try {
    after = expandPage(before, catalog);
  } catch (error) {
    console.error(`${page}: ${error.message}`);
    process.exit(1);
  }
  if (after === before) continue;
  if (check) {
    console.error(`${page}: stale shell chrome. Run: pnpm design-system:pages ${page}`);
    stale += 1;
  } else {
    // Write a sibling file, then rename it over the page: a failed or interrupted write leaves the
    // author's file as it was.
    const temporary = `${page}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, after);
      renameSync(temporary, page);
    } catch (error) {
      rmSync(temporary, { force: true });
      console.error(`${page}: ${error.message}`);
      process.exit(1);
    }
    console.log(`Expanded ${page}`);
  }
}
if (stale > 0) process.exit(1);
