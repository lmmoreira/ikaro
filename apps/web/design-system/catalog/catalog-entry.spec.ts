import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type CatalogEntry, missingEntryFields } from './catalog-entry';

const repoRoot = join(__dirname, '..', '..', '..', '..');

const entryModules = import.meta.glob<{ entry: CatalogEntry }>('./entries/*.entry.ts', {
  eager: true,
});
const entries = Object.entries(entryModules).map(([file, module]) => [file, module.entry] as const);

const COMPLETE: CatalogEntry = {
  name: 'Probe',
  intent: 'A probe.',
  usage: ['Use it in a test.'],
  variants: ['default'],
  states: ['rest'],
  a11y: [{ check: 'axe', result: 'no violation' }],
  codePaths: ['apps/web/package.json'],
  htmlEquivalent: 'probe',
  owner: 'repository author',
};

// The paths an entry cites that do not exist under `root`; a pattern's built sibling counts as cited.
export function missingCitedPaths(
  entry: CatalogEntry,
  exists: (path: string) => boolean,
): readonly string[] {
  const cited = [...entry.codePaths, ...(entry.pattern ? [entry.pattern.builtSibling] : [])];
  return cited.filter((path) => !exists(path));
}

describe('catalog entries', () => {
  it('include the four pilot components (a later story adds more, so the list may grow)', () => {
    expect(entries.map(([file]) => file.replace('./entries/', ''))).toEqual(
      expect.arrayContaining([
        'action-pane.entry.ts',
        'button.entry.ts',
        'dialog-family.entry.ts',
        'feedback-message.entry.ts',
      ]),
    );
  });

  it.each(entries)('%s has every template field', (_file, entry) => {
    expect(missingEntryFields(entry)).toEqual([]);
  });

  it.each(entries)('%s points at files that exist', (_file, entry) => {
    expect(missingCitedPaths(entry, (path) => existsSync(join(repoRoot, path)))).toEqual([]);
  });

  it('has a pattern entry per pattern, each citing a built sibling that exists and no generated folder', () => {
    const patterns = entries.filter(([file]) => file.startsWith('./entries/pattern-'));
    expect(patterns.map(([file]) => file.replace('./entries/', ''))).toEqual([
      'pattern-confirmation.entry.ts',
      'pattern-detail-screen.entry.ts',
      'pattern-form-screen.entry.ts',
      'pattern-list-screen.entry.ts',
      'pattern-screen-states.entry.ts',
    ]);
    for (const [, entry] of patterns) {
      expect(entry.pattern).toBeDefined();
      expect(entry.htmlEquivalent).toBeUndefined();
    }
    const withPattern = entries.filter(([, entry]) => entry.pattern !== undefined);
    expect(
      withPattern.map(([file]) => file).every((file) => file.startsWith('./entries/pattern-')),
    ).toBe(true);
  });

  it('names a different generated folder per entry that has one', () => {
    const folders = entries.flatMap(([, entry]) =>
      entry.htmlEquivalent === undefined ? [] : [entry.htmlEquivalent],
    );
    expect(new Set(folders).size).toBe(folders.length);
  });

  it('gives every foundation entry no generated folder', () => {
    const foundations = entries.filter(([file]) => file.startsWith('./entries/foundation-'));
    expect(foundations.length).toBeGreaterThanOrEqual(8);
    expect(foundations.filter(([, entry]) => entry.htmlEquivalent !== undefined)).toEqual([]);
  });

  describe('missingEntryFields', () => {
    it('accepts a complete entry', () => {
      expect(missingEntryFields(COMPLETE)).toEqual([]);
    });

    it('accepts an entry without htmlEquivalent as complete', () => {
      const foundation: CatalogEntry = { ...COMPLETE, htmlEquivalent: undefined };
      expect(missingEntryFields(foundation)).toEqual([]);
    });

    it('flags an htmlEquivalent that names nothing', () => {
      expect(missingEntryFields({ ...COMPLETE, htmlEquivalent: ' ' })).toContain('htmlEquivalent');
    });

    it('flags a cited path that does not exist, in codePaths and in a pattern built sibling (negative control)', () => {
      const exists = (path: string): boolean => path !== 'apps/web/gone.tsx';
      const pattern = {
        builtSibling: 'apps/web/gone.tsx',
        composes: ['Card'],
        prototypeSimulation: 'none',
      };
      expect(missingCitedPaths({ ...COMPLETE, codePaths: ['apps/web/gone.tsx'] }, exists)).toEqual([
        'apps/web/gone.tsx',
      ]);
      expect(missingCitedPaths({ ...COMPLETE, pattern }, exists)).toEqual(['apps/web/gone.tsx']);
      expect(missingCitedPaths(COMPLETE, exists)).toEqual([]);
    });

    it('accepts a complete pattern and flags each pattern field left empty (negative control)', () => {
      const pattern = {
        builtSibling: 'apps/web/package.json',
        composes: ['Card'],
        prototypeSimulation: 'none',
      };
      expect(missingEntryFields({ ...COMPLETE, pattern })).toEqual([]);
      expect(
        missingEntryFields({ ...COMPLETE, pattern: { ...pattern, builtSibling: ' ' } }),
      ).toContain('pattern.builtSibling');
      expect(missingEntryFields({ ...COMPLETE, pattern: { ...pattern, composes: [] } })).toContain(
        'pattern.composes',
      );
      expect(
        missingEntryFields({ ...COMPLETE, pattern: { ...pattern, prototypeSimulation: '' } }),
      ).toContain('pattern.prototypeSimulation');
    });

    it.each([
      ['intent', { ...COMPLETE, intent: ' ' }],
      ['owner', { ...COMPLETE, owner: '' }],
      ['usage', { ...COMPLETE, usage: [] }],
      ['codePaths', { ...COMPLETE, codePaths: [] }],
      ['a11y item', { ...COMPLETE, a11y: [{ check: 'axe', result: '' }] }],
    ])('flags a missing %s', (field, entry) => {
      expect(missingEntryFields(entry)).toContain(field);
    });
  });
});
