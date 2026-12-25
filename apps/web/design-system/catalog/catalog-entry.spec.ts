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
    const missing = entry.codePaths.filter((path) => !existsSync(join(repoRoot, path)));
    expect(missing).toEqual([]);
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
