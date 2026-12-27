import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Page } from '@playwright/test';
import { isBrandedEntry } from '../branded-entries';

// What the tenant-branded entries must never resolve: a dashboard token, the custom properties
// `app/globals.css` declares (colour roles, tone pairs, the `--color-*` aliases and `--font-sans`).
// Each one is overridden with a sentinel of its own type; a branded story that reads one then shows a
// sentinel in a computed style (TD78 Story 10, docs/DESIGN_SYSTEM.md § 15).
const APP_ROOT = join(__dirname, '..', '..', '..');

export function dashboardTokenNames(): string[] {
  const css = readFileSync(join(APP_ROOT, 'app', 'globals.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
  return [...new Set([...css.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((match) => match[1]))];
}

// One distinct sentinel per token: a colour is `rgb(7, 13, n)`, a font family a family no font has.
// A token whose type is neither (none today) is reported, not skipped silently.
const COLOUR_SENTINEL = (index: number): string => `rgb(7, 13, ${index})`;
const FONT_SENTINEL = '"zz-sentinel-font"';
const SENTINEL_FONT_FAMILY = /zz-sentinel-font/;
const SENTINEL_COLOUR = /rgba?\(7, 13, \d+/;

export function poisonCss(names: readonly string[]): { css: string; untyped: string[] } {
  const untyped: string[] = [];
  const declarations = names.map((name, index) => {
    if (name === '--font-sans') return `${name}: ${FONT_SENTINEL} !important;`;
    if (
      /^--(?:color-)?[a-z]/.test(name) &&
      !name.startsWith('--radius') &&
      !name.startsWith('--spacing')
    ) {
      return `${name}: ${COLOUR_SENTINEL(index)} !important;`;
    }
    untyped.push(name);
    return '';
  });
  return { css: `html:root { ${declarations.join(' ')} }`, untyped };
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
  ['textDecorationColor', 'textDecorationThickness'],
  ['fill', ''],
  ['stroke', ''],
  ['fontFamily', ''],
] as const;

// Walks every element below `root` (never `root` itself: it is the page's own container and takes
// the page's colour) and reports each computed value that carries a sentinel. Run in the page, so the
// values are the browser's own normalised ones.
export async function leaks(page: Page, root: string): Promise<Leak[]> {
  return page.evaluate(
    ({ selector, properties, colour, font }) => {
      const colourPattern = new RegExp(colour);
      const fontPattern = new RegExp(font);
      const found: { element: string; property: string; value: string }[] = [];
      const container = document.querySelector(selector);
      const elements = container ? [...container.querySelectorAll('*')] : [];
      for (const element of elements) {
        const style = getComputedStyle(element);
        const read = (name: string): string =>
          style.getPropertyValue(name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`));
        const isSvg = element instanceof SVGElement;
        for (const [property, guard] of properties) {
          if ((property === 'fill' || property === 'stroke') && !isSvg) continue;
          if (guard !== '' && (read(guard) === '0px' || read(guard) === 'auto')) continue;
          const value = read(property);
          if (colourPattern.test(value) || fontPattern.test(value)) {
            const id = element.getAttribute('data-testid');
            found.push({
              element: `${element.tagName.toLowerCase()}${id ? `[${id}]` : ''}`,
              property,
              value,
            });
          }
        }
      }
      return found;
    },
    {
      selector: root,
      properties: PROPERTIES.map((entry) => [...entry]),
      colour: SENTINEL_COLOUR.source,
      font: SENTINEL_FONT_FAMILY.source,
    },
  );
}

export async function poison(page: Page): Promise<string[]> {
  const { css, untyped } = poisonCss(dashboardTokenNames());
  await page.addStyleTag({ content: css });
  return untyped;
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
