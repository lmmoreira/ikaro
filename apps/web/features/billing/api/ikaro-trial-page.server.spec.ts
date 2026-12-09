import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
);
const fetchManifest = vi.hoisted(() => vi.fn());
const getTranslations = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ notFound }));
vi.mock('next-intl/server', () => ({ getTranslations }));
vi.mock('@/features/platform/api.server', () => ({ fetchManifest }));
vi.mock('@/features/platform/hotsite/site-origin', () => ({
  resolveSiteOrigin: () => 'https://app.example.test',
}));

import { ikaroTrialMetadata, loadOwnerChrome } from './ikaro-trial-page.server';

const manifest = { branding: { brandName: 'Ikaro Plataforma' }, tenant: { name: 'Ikaro' } };

beforeEach(() => {
  vi.stubEnv('PLATFORM_OWNER_TENANT_SLUG', 'ikaro');
  fetchManifest.mockReset().mockResolvedValue(manifest);
  notFound.mockClear();
  getTranslations.mockReset().mockResolvedValue((key: string) => `t:${key}`);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('loadOwnerChrome', () => {
  it('returns the owner brand and the hotsite home for the owner slug', async () => {
    await expect(loadOwnerChrome('ikaro')).resolves.toEqual({
      brandName: 'Ikaro Plataforma',
      homeHref: '/ikaro',
    });
    expect(fetchManifest).toHaveBeenCalledWith('ikaro');
  });

  it('answers not found for any other slug, without reading a manifest', async () => {
    await expect(loadOwnerChrome('lavacar')).rejects.toThrow('NEXT_NOT_FOUND');

    expect(fetchManifest).not.toHaveBeenCalled();
  });

  it('answers not found for every slug when the owner slug is not configured', async () => {
    vi.stubEnv('PLATFORM_OWNER_TENANT_SLUG', undefined);

    await expect(loadOwnerChrome('ikaro')).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('does not depend on the owner hotsite being published', async () => {
    fetchManifest.mockResolvedValue({ ...manifest, isPublished: false, layout: [] });

    await expect(loadOwnerChrome('ikaro')).resolves.toMatchObject({ homeHref: '/ikaro' });
  });
});

describe('ikaroTrialMetadata', () => {
  it('builds the indexable details metadata with the canonical /ikaro-trial', async () => {
    const metadata = await ikaroTrialMetadata('details', 'ikaro');

    expect(getTranslations).toHaveBeenCalledWith('hotsite.ikaroTrial.meta.details');
    expect(metadata.alternates?.canonical).toBe('https://app.example.test/ikaro-trial');
    expect(metadata.title).toBe('t:title — Ikaro');
  });

  it.each([
    ['entrar', 'entrar'],
    ['conta-criada', 'contaCriada'],
    ['conta-nao-verificada', 'contaNaoVerificada'],
    ['termos', 'termos'],
    ['privacidade', 'privacidade'],
  ] as const)('keeps %s out of search results', async (page, key) => {
    const metadata = await ikaroTrialMetadata(page, 'ikaro');

    expect(getTranslations).toHaveBeenCalledWith(`hotsite.ikaroTrial.meta.${key}`);
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it('returns no metadata for a slug that is not the owner’s', async () => {
    await expect(ikaroTrialMetadata('details', 'lavacar')).resolves.toEqual({});
    expect(getTranslations).not.toHaveBeenCalled();
  });
});
