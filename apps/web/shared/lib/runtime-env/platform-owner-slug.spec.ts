import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPlatformOwnerSlug } from './platform-owner-slug';

describe('getPlatformOwnerSlug', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns the configured slug', () => {
    vi.stubEnv('PLATFORM_OWNER_TENANT_SLUG', 'ikaro');
    expect(getPlatformOwnerSlug()).toBe('ikaro');
  });

  it('trims surrounding whitespace', () => {
    vi.stubEnv('PLATFORM_OWNER_TENANT_SLUG', '  ikaro  ');
    expect(getPlatformOwnerSlug()).toBe('ikaro');
  });

  it.each(['', '   '])('treats an empty or blank value (%j) as unset', (value) => {
    vi.stubEnv('PLATFORM_OWNER_TENANT_SLUG', value);
    expect(getPlatformOwnerSlug()).toBeNull();
  });

  it('returns null when the variable is not set', () => {
    vi.stubEnv('PLATFORM_OWNER_TENANT_SLUG', undefined);
    expect(getPlatformOwnerSlug()).toBeNull();
  });
});
