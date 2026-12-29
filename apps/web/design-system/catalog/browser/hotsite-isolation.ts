import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Page } from '@playwright/test';
import { isBrandedEntry } from '../branded-entries';

// What the tenant-branded entries must never resolve: a dashboard token or a Tailwind theme token.
// The inventory is both stylesheets the app compiles: the custom properties `app/globals.css`
// declares (colour roles, tone pairs, the `--color-*` aliases, `--font-sans`, `--radius`) and the
// ones Tailwind's own `theme.css` declares (the colour palette, `--radius-*`, `--shadow-*`, the font
// stacks). Each one is overridden with a sentinel of its own type; a branded story that reads one then
// shows a sentinel in a computed style (TD78 Story 10, docs/DESIGN_SYSTEM.md § 15).
const APP_ROOT = join(__dirname, '..', '..', '..');

function withoutComments(css: string): string {
  let rest = css;
  let result = '';
  for (let start = rest.indexOf('/*'); start !== -1; start = rest.indexOf('/*')) {
    const end = rest.indexOf('*/', start + 2);
    result += rest.slice(0, start);
    rest = end === -1 ? '' : rest.slice(end + 2);
  }
  return result + rest;
}

function declaredProperties(path: string): string[] {
  const css = withoutComments(readFileSync(path, 'utf8'));
  return css
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('--') && line.includes(':'))
    .map((line) => line.slice(0, line.indexOf(':')).trim())
    .filter((name) => /^--[a-z0-9-]+$/.test(name));
}

export function dashboardTokenNames(): string[] {
  const theme = require.resolve('tailwindcss/theme.css');
  const names = [
    ...declaredProperties(join(APP_ROOT, 'app', 'globals.css')),
    ...declaredProperties(theme),
  ];
  return [...new Set(names)];
}

type TokenKind = 'colour' | 'font' | 'radius' | 'shadow' | 'exempt';

// The families of theme token that no branded component draws a tenant-owned thing with: a size, a
// weight, a spacing step or an easing is the same on every hotsite. Anything neither listed here nor
// typed below is reported, so a new token family is decided, not skipped silently.
const EXEMPT_TOKEN =
  /^--(?:font-weight|text|tracking|leading|blur|spacing|breakpoint|container|ease|animate|perspective|aspect|default-(?:mono-)?font-(?:feature|variation))(?:-|$)/;
const FONT_TOKEN = /^--(?:font-(?!weight)|default-(?:mono-)?font-family$)/;
const RADIUS_TOKEN = /^--radius(?:-|$)/;
const SHADOW_TOKEN = /^--(?:shadow|inset-shadow|drop-shadow|text-shadow)(?:-|$)/;
const COLOUR_TOKEN = /^--(?:color-)?[a-z]/;

export function tokenKind(name: string): TokenKind {
  if (FONT_TOKEN.test(name)) return 'font';
  if (RADIUS_TOKEN.test(name)) return 'radius';
  if (SHADOW_TOKEN.test(name)) return 'shadow';
  if (EXEMPT_TOKEN.test(name)) return 'exempt';
  return COLOUR_TOKEN.test(name) ? 'colour' : 'exempt';
}

// One sentinel per token type: a colour is `rgb(7, 13, n)`, a font family a family no font has, a
// radius a length no branding uses, a shadow a shadow in a sentinel colour.
const COLOUR_SENTINEL = (index: number): string => `rgb(7, 13, ${index % 256})`;
const FONT_SENTINEL = '"zz-sentinel-font"';
const RADIUS_SENTINEL = '13.37px';
const SHADOW_SENTINEL = '0 0 0 1px rgb(7, 13, 250)';
export const SENTINEL_FONT_FAMILY = /zz-sentinel-font/;
export const SENTINEL_COLOUR = /rgba?\(7, 13, \d+/;
export const SENTINEL_RADIUS = /13\.37px/;

const SENTINEL_VALUE: Record<Exclude<TokenKind, 'colour' | 'exempt'>, string> = {
  font: FONT_SENTINEL,
  radius: RADIUS_SENTINEL,
  shadow: SHADOW_SENTINEL,
};

export function poisonCss(names: readonly string[]): { css: string; exempt: string[] } {
  const exempt: string[] = [];
  const declarations = names.map((name, index) => {
    const kind = tokenKind(name);
    if (kind === 'exempt') {
      exempt.push(name);
      return '';
    }
    const value = kind === 'colour' ? COLOUR_SENTINEL(index) : SENTINEL_VALUE[kind];
    return `${name}: ${value} !important;`;
  });
  return { css: `html:root { ${declarations.join(' ')} }`, exempt };
}

export interface Leak {
  readonly element: string;
  readonly property: string;
  readonly value: string;
}

// Each property with what must be true for it to be drawn: a border colour counts only when its
// width is not 0, an outline only when it has a style, a shadow unless it is `none`. A colour that
// merely resolves (a 0-width border takes `currentcolor`) draws nothing.
const PROPERTIES = [
  ['color', ''],
  ['backgroundColor', ''],
  ['backgroundImage', ''],
  ['borderTopColor', 'borderTopWidth'],
  ['borderRightColor', 'borderRightWidth'],
  ['borderBottomColor', 'borderBottomWidth'],
  ['borderLeftColor', 'borderLeftWidth'],
  ['outlineColor', 'outlineWidth'],
  ['boxShadow', ''],
  ['textShadow', ''],
  ['filter', ''],
  ['textDecorationColor', 'textDecorationThickness'],
  ['fill', ''],
  ['stroke', ''],
  ['fontFamily', ''],
  ['borderTopLeftRadius', ''],
  ['borderTopRightRadius', ''],
  ['borderBottomRightRadius', ''],
  ['borderBottomLeftRadius', ''],
] as const;

interface Reading {
  readonly element: string;
  readonly property: string;
  readonly value: string;
  readonly undrawn: boolean;
}

// Reads the computed value of every property of every element below `selector` (never the root
// itself: it is the page's own container and takes the page's colour). Run in the page, so the values
// are the browser's own normalised ones; the verdict is taken in Node.
function readStyles(args: {
  readonly selector: string;
  readonly properties: readonly (readonly [string, string])[];
}): Reading[] {
  const readings: Reading[] = [];
  const container = document.querySelector(args.selector);
  for (const element of container ? [...container.querySelectorAll('*')] : []) {
    const style = getComputedStyle(element);
    const read = (name: string): string =>
      style.getPropertyValue(name.replaceAll(/[A-Z]/g, (letter) => '-' + letter.toLowerCase()));
    const testId = (element as HTMLElement | SVGElement).dataset.testid;
    const label = element.tagName.toLowerCase() + (testId ? '[' + testId + ']' : '');
    const isSvg = element instanceof SVGElement;
    for (const [property, guard] of args.properties) {
      const paintOnly = property === 'fill' || property === 'stroke';
      const guarded = guard !== '' && ['0px', 'auto'].includes(read(guard));
      readings.push({
        element: label,
        property,
        value: read(property),
        undrawn: (paintOnly && !isSvg) || guarded,
      });
    }
  }
  return readings;
}

const SENTINEL = [SENTINEL_COLOUR, SENTINEL_FONT_FAMILY, SENTINEL_RADIUS];

export async function leaks(page: Page, root: string): Promise<Leak[]> {
  const readings = await page.evaluate(readStyles, {
    selector: root,
    properties: PROPERTIES.map((entry) => [...entry] as [string, string]),
  });
  return readings
    .filter(
      (reading) => !reading.undrawn && SENTINEL.some((pattern) => pattern.test(reading.value)),
    )
    .map(({ element, property, value }) => ({ element, property, value }));
}

export async function poison(page: Page): Promise<string[]> {
  const { css, exempt } = poisonCss(dashboardTokenNames());
  await page.addStyleTag({ content: css });
  return exempt;
}

// The folders of the branded entries, read from the entry files themselves (never listed by hand).
// An entry file is read as text, not imported: a foundation entry imports a `?raw` stylesheet that
// only Vite resolves, and Playwright's loader cannot.
export function brandedFolders(entriesDir: string): Set<string> {
  const folders = new Set<string>();
  for (const file of readdirSync(entriesDir).filter((name) => name.endsWith('.entry.ts'))) {
    const source = readFileSync(join(entriesDir, file), 'utf8');
    const folder = /htmlEquivalent:\s*'([^']+)'/.exec(source)?.[1];
    const codePaths = /codePaths:\s*\[([^\]]*)\]/.exec(source)?.[1] ?? '';
    const paths = [...codePaths.matchAll(/'([^']+)'/g)].map((match) => match[1] ?? '');
    if (folder !== undefined && isBrandedEntry({ htmlEquivalent: folder, codePaths: paths })) {
      folders.add(folder);
    }
  }
  return folders;
}

// The hotsite shell entry (TD78 Story 12) is tenant-branded too but has no `htmlEquivalent`: its
// look reaches a prototype as a generated partial, not as a catalog folder. It is found by its
// declared context, and the folder its stories live under is the one `folderOf` derives from the
// story title, so the sweep covers it without the entry having to name a folder it does not have.
export function hotsiteShellFolders(entriesDir: string): Set<string> {
  const folders = new Set<string>();
  for (const file of readdirSync(entriesDir).filter((name) => name.endsWith('.entry.ts'))) {
    const source = readFileSync(join(entriesDir, file), 'utf8');
    if (!/shell:\s*\{\s*context:\s*'hotsite'/.test(source)) continue;
    const stories = join(entriesDir, file.replace('.entry.ts', '.stories.tsx'));
    const title = /title:\s*'([^']+)'/.exec(readFileSync(stories, 'utf8'))?.[1];
    if (title !== undefined) folders.add(title.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-'));
  }
  return folders;
}
