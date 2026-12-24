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

  it('names a different generated folder per entry', () => {
    const folders = entries.map(([, entry]) => entry.htmlEquivalent);
    expect(new Set(folders).size).toBe(folders.length);
  });

  describe('missingEntryFields', () => {
    it('accepts a complete entry', () => {
      expect(missingEntryFields(COMPLETE)).toEqual([]);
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
