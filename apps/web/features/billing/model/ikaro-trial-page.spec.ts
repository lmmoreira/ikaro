import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildIkaroTrialMetadata,
  isOwnerSlug,
  parseTenantParam,
  parseVersionParam,
  type IkaroTrialPage,
} from './ikaro-trial-page';

const text = {
  title: 'Teste grátis',
  description: 'Descrição',
  siteUrl: 'https://app.example.test',
};

describe('isOwnerSlug', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is true only for the configured owner slug', () => {
    vi.stubEnv('PLATFORM_OWNER_TENANT_SLUG', 'ikaro');

    expect(isOwnerSlug('ikaro')).toBe(true);
    expect(isOwnerSlug('lavacar-bh')).toBe(false);
    expect(isOwnerSlug('Ikaro')).toBe(false);
    expect(isOwnerSlug('')).toBe(false);
  });

  it.each([undefined, '', '   '])('is false for every slug when the variable is %j', (value) => {
    vi.stubEnv('PLATFORM_OWNER_TENANT_SLUG', value);

    expect(isOwnerSlug('ikaro')).toBe(false);
    expect(isOwnerSlug('')).toBe(false);
  });
});

describe('buildIkaroTrialMetadata', () => {
  it('makes the details page indexable with the canonical /ikaro-trial', () => {
    const metadata = buildIkaroTrialMetadata('details', text);

    expect(metadata.alternates?.canonical).toBe('https://app.example.test/ikaro-trial');
    expect(metadata.robots).toBeUndefined();
    expect(metadata.title).toBe('Teste grátis');
    expect(metadata.description).toBe('Descrição');
  });

  it.each<IkaroTrialPage>([
    'entrar',
    'conta-criada',
    'conta-nao-verificada',
    'termos',
    'privacidade',
  ])('keeps %s out of search results', (page) => {
    const metadata = buildIkaroTrialMetadata(page, text);

    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.alternates).toBeUndefined();
  });
});

describe('parseTenantParam', () => {
  it.each(['lavacar', 'lavacar-beloauto', 'abc', 'a1b'])(
    'keeps a slug-shaped value (%s)',
    (value) => {
      expect(parseTenantParam(value)).toBe(value);
    },
  );

  it.each([
    undefined,
    '',
    'ab',
    'Lavacar',
    '-lavacar',
    'lavacar-',
    'lava--car',
    'lava car',
    'a'.repeat(31),
    '../x',
    'x?y=1',
    'javascript:alert(1)',
  ])('drops a value that is not a slug (%j)', (value) => {
    expect(parseTenantParam(value)).toBeUndefined();
  });

  it('reads the first of several values', () => {
    expect(parseTenantParam(['lavacar', 'other'])).toBe('lavacar');
  });
});

describe('parseVersionParam', () => {
  it('passes the version through and leaves "the current one" to the caller', () => {
    expect(parseVersionParam('2026-11')).toBe('2026-11');
    expect(parseVersionParam(undefined)).toBeUndefined();
    expect(parseVersionParam(['2026-11', 'x'])).toBe('2026-11');
  });

  it('keeps an empty value, which then resolves to not found', () => {
    expect(parseVersionParam('')).toBe('');
  });
});
