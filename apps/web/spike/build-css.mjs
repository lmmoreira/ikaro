// Spike Q2: compile the app's real Tailwind v4 entry (app/globals.css) to a static stylesheet.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';

const from = new URL('../app/globals.css', import.meta.url).pathname;
const css = readFileSync(from, 'utf8');
const t0 = performance.now();
const result = await postcss([tailwind({ base: new URL('..', import.meta.url).pathname })]).process(
  css,
  { from },
);
mkdirSync(new URL('./out/', import.meta.url), { recursive: true });
writeFileSync(new URL('./out/app.css', import.meta.url), result.css);
console.log(`compiled ${result.css.length} bytes in ${Math.round(performance.now() - t0)} ms`);
