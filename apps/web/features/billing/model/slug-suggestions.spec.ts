import { describe, expect, it } from 'vitest';
import { slugFromName, suggestSlugs } from './slug-suggestions';

describe('slugFromName', () => {
  it.each([
    ['Lavacar BeloAuto', 'lavacar-beloauto'],
    ['  Lavação  Belo & Auto!! ', 'lavacao-belo-auto'],
    ['Açaí do Zé', 'acai-do-ze'],
    ['---', ''],
    ['', ''],
  ])('turns %j into %j', (name, slug) => {
    expect(slugFromName(name)).toBe(slug);
  });

  it('cuts to the backend bound without ending on a hyphen', () => {
    const slug = slugFromName('Lava rápido do bairro alto da serra grande');
    expect(slug.length).toBeLessThanOrEqual(30);
    expect(slug).toBe('lava-rapido-do-bairro-alto-da');
    expect(slug.endsWith('-')).toBe(false);
  });
});

describe('suggestSlugs', () => {
  it('offers the typed slug with a suffix, at most three', () => {
    expect(suggestSlugs('lavacar-beloauto')).toEqual([
      'lavacar-beloauto-1',
      'lavacar-beloauto-br',
      'lavacar-beloauto-app',
    ]);
  });

  it('keeps every candidate within 30 characters, including for a 29-character base', () => {
    const base = 'a'.repeat(29);
    const suggestions = suggestSlugs(base);

    expect(suggestions).toHaveLength(3);
    for (const suggestion of suggestions) expect(suggestion.length).toBeLessThanOrEqual(30);
  });

  it('never leaves a trailing hyphen where the base was shortened', () => {
    const base = `${'a'.repeat(25)}-bcdef`;

    for (const suggestion of suggestSlugs(base)) {
      expect(suggestion).not.toMatch(/--/);
      expect(suggestion).not.toMatch(/-$/);
    }
  });

  it('normalises what was typed before adding the suffix', () => {
    expect(suggestSlugs('  Lava Car!! ')).toEqual(['lavacar-1', 'lavacar-br', 'lavacar-app']);
  });

  it.each(['', '   ', '!!!', '-'])('offers nothing for an unusable base (%j)', (typed) => {
    expect(suggestSlugs(typed)).toEqual([]);
  });
});
