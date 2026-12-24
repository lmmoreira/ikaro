import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildPrototypeCss } from './build-prototype-css';
import { generateCssFiles } from './generate-css-files';

const webRoot = join(__dirname, '..', '..');
const repoRoot = join(webRoot, '..', '..');
const designSystem = join(repoRoot, 'design-system');
// The Inter file `next/font/google` serves the app (see generate-css-files.ts for how to refresh it).
const APP_INTER_SHA256 = 'b7d69bafd0704aab5f420a560e89d7d1d9794670d298c0f9c643313cc15fbe38';
const globalsPath = join(webRoot, 'app', 'globals.css');
const hotsiteDefaultsCss = readFileSync(
  join(designSystem, 'tokens', 'hotsite-defaults.css'),
  'utf8',
);

const committedCss = readFileSync(join(designSystem, 'css', 'prototype.css'), 'utf8');

// Every `.class` a selector of the stylesheet names, with the CSS escapes (`\:`, `\/`, `\[`) undone.
function classesInStylesheet(css: string): Set<string> {
  const names = new Set<string>();
  for (const match of css.matchAll(/\.((?:\\.|[A-Za-z0-9_-])+)/g)) {
    names.add(match[1].replace(/\\(.)/g, '$1'));
  }
  return names;
}

// Classes that carry no rule on purpose: Tailwind marker classes and the icon library's own names.
const UNSTYLED_BY_DESIGN = /^(group|peer|lucide(-[a-z0-9-]+)?)$/;

function shellFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? shellFiles(join(directory, entry.name))
      : entry.name.endsWith('.html')
        ? [join(directory, entry.name)]
        : [],
  );
}

describe('the committed prototype stylesheet', () => {
  it('resolves every class of every generated shell partial', () => {
    const known = classesInStylesheet(committedCss);
    const missing = new Map<string, string>();
    for (const file of shellFiles(join(designSystem, 'shells'))) {
      const html = readFileSync(file, 'utf8');
      for (const match of html.matchAll(/class="([^"]*)"/g)) {
        // The serialiser escapes `&`, `<` and `>` in an attribute (`[&>svg]:size-4`).
        const attribute = match[1]
          .replace(/&gt;/g, '>')
          .replace(/&lt;/g, '<')
          .replace(/&amp;/g, '&');
        for (const name of attribute.split(/\s+/).filter(Boolean)) {
          // `group/name` and `group-hover/name` style names are modifiers of a marker class.
          if (!known.has(name) && !UNSTYLED_BY_DESIGN.test(name) && !name.startsWith('group/')) {
            missing.set(name, file);
          }
        }
      }
    }
    expect(Object.fromEntries(missing)).toEqual({});
  });

  it('carries the hotsite --ba-* defaults and an Inter face whose file exists', () => {
    expect(committedCss).toContain('--ba-primary:');
    expect(committedCss).toContain('--font-inter:');
    const face = /@font-face\s*{[^}]*font-family: 'Inter'[^}]*url\('([^']+)'\)/.exec(committedCss);
    expect(face).not.toBeNull();
    expect(existsSync(join(designSystem, 'css', face?.[1] ?? 'missing'))).toBe(true);
  });

  it('ships the Inter file the app serves, by hash', () => {
    const font = readFileSync(join(designSystem, 'fonts', 'inter-latin.woff2'));
    expect(createHash('sha256').update(font).digest('hex')).toBe(APP_INTER_SHA256);
  });

  it('equals what the generator produces now, with the font and its licence', async () => {
    const files = await generateCssFiles({ webRoot, repoRoot });
    expect(files.map((file) => file.path)).toEqual([
      'css/prototype.css',
      'fonts/inter-latin.woff2',
      'fonts/OFL.txt',
    ]);
    for (const file of files) {
      const committed = readFileSync(join(designSystem, file.path));
      expect(committed.equals(Buffer.from(file.content)), `${file.path} is stale`).toBe(true);
    }
  }, 60_000);
});

describe('compiling the prototype stylesheet', () => {
  const compile = (): Promise<string> =>
    buildPrototypeCss({
      globalsPath,
      globalsCss: readFileSync(globalsPath, 'utf8'),
      base: webRoot,
      hotsiteDefaultsCss,
    });

  it('gives identical bytes on three consecutive runs', async () => {
    const runs = [await compile(), await compile(), await compile()];
    expect(runs[1]).toBe(runs[0]);
    expect(runs[2]).toBe(runs[0]);
  }, 60_000);

  it('fails loudly when the app stylesheet no longer imports Tailwind', async () => {
    await expect(
      buildPrototypeCss({
        globalsPath,
        globalsCss: ':root { --x: 1; }',
        base: webRoot,
        hotsiteDefaultsCss,
      }),
    ).rejects.toThrow(/no longer contains/);
  });

  describe('which source files add utilities', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'ds-css-'));
    afterAll(() => rmSync(scratch, { recursive: true, force: true }));

    // The same layout as `apps/web`: the stylesheet in `app/`, production source beside it.
    function tree(files: Record<string, string>): string {
      mkdirSync(join(scratch, 'app'), { recursive: true });
      writeFileSync(join(scratch, 'app', 'globals.css'), readFileSync(globalsPath, 'utf8'));
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(scratch, path)), { recursive: true });
        writeFileSync(join(scratch, path), content);
      }
      return join(scratch, 'app', 'globals.css');
    }

    it('reads production source and ignores a spec, a fixture, a mock and an e2e test', async () => {
      const path = tree({
        'features/billing/Real.tsx': 'export const a = "p-[13px]";',
        'features/billing/Real.spec.tsx': 'export const b = "p-[17px]";',
        'features/billing/real.fixture.ts': 'export const c = "p-[19px]";',
        'shared/__mocks__/mock.ts': 'export const d = "p-[23px]";',
        'e2e/walk.ts': 'export const e = "p-[29px]";',
        'design-system/story.tsx': 'export const f = "p-[31px]";',
      });
      const css = await buildPrototypeCss({
        globalsPath: path,
        globalsCss: readFileSync(path, 'utf8'),
        base: scratch,
        hotsiteDefaultsCss,
      });
      expect(css).toContain('p-\\[13px\\]');
      for (const ignored of ['17', '19', '23', '29', '31']) {
        expect(css, `p-[${ignored}px]`).not.toContain(`p-\\[${ignored}px\\]`);
      }
    }, 60_000);
  });
});
