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
import { classesInStylesheet, unresolvedClasses } from './stylesheet-classes';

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
    const missing: Record<string, string[]> = {};
    for (const file of shellFiles(join(designSystem, 'shells'))) {
      const unresolved = unresolvedClasses(readFileSync(file, 'utf8'), known);
      if (unresolved.length > 0) missing[file] = unresolved;
    }
    expect(missing).toEqual({});
  });

  it('maps --surface-panel to gray-50, the same step as --surface-app', () => {
    const globals = readFileSync(globalsPath, 'utf8');
    const value = (name: string): string | undefined =>
      new RegExp(`${name}:\\s*([^;]+);`).exec(globals)?.[1];
    expect(value('--surface-panel')).toBe(value('--surface-app'));
    expect(committedCss).toContain('.bg-surface-panel');
    expect(committedCss).toContain('.hover\\:bg-surface-panel');
  });

  it('flags a class the stylesheet does not define (negative control)', () => {
    const known = classesInStylesheet('.flex{display:flex}.gap-2{gap:.5rem}');
    expect(unresolvedClasses('<p class="flex gap-2 not-a-class group">x</p>', known)).toEqual([
      'not-a-class',
    ]);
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
        'design-system/spec-screens/journeys/trip/screen.tsx': 'export const g = "p-[37px]";',
        'design-system/spec-screens/journeys/trip/screen.spec.tsx': 'export const h = "p-[41px]";',
        'design-system/spec-screens/journeys/trip/trip.fixture.ts': 'export const i = "p-[43px]";',
      });
      const css = await buildPrototypeCss({
        globalsPath: path,
        globalsCss: readFileSync(path, 'utf8'),
        base: scratch,
        hotsiteDefaultsCss,
      });
      expect(css).toContain('p-\\[13px\\]');
      expect(css, 'a class of a journey screen').toContain('p-\\[37px\\]');
      for (const ignored of ['17', '19', '23', '29', '31', '41', '43']) {
        expect(css, `p-[${ignored}px]`).not.toContain(`p-\\[${ignored}px\\]`);
      }
    }, 60_000);
  });
});
