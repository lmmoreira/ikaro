import { afterEach, describe, expect, it } from 'vitest';
import { buildGoogleOAuthUrl, buildSignupGoogleOAuthUrl } from './google-oauth';

describe('buildSignupGoogleOAuthUrl', () => {
  it('points at the same-origin gateway with the signup type and nothing else', () => {
    const url = buildSignupGoogleOAuthUrl();

    expect(url).toBe('/v1/auth/google?type=signup');
    expect(url).not.toContain('tenantSlug');
    expect(url).not.toContain('returnTo');
  });
});

describe('buildGoogleOAuthUrl', () => {
  const originalBffUrl = process.env.NEXT_PUBLIC_BFF_URL;

  afterEach(() => {
    if (originalBffUrl === undefined) {
      delete process.env.NEXT_PUBLIC_BFF_URL;
    } else {
      process.env.NEXT_PUBLIC_BFF_URL = originalBffUrl;
    }
  });

  it('builds the tenant-scoped Google auth URL from the configured BFF base URL', () => {
    process.env.NEXT_PUBLIC_BFF_URL = 'https://bff.example.com/v1/';

    expect(buildGoogleOAuthUrl({ tenantSlug: 'lavacar-bh' })).toBe(
      'https://bff.example.com/v1/auth/google?tenantSlug=lavacar-bh',
    );
  });

  it('adds the staff type and encodes the tenant slug', () => {
    expect(
      buildGoogleOAuthUrl({
        bffUrl: 'https://bff.example.com/v1',
        tenantSlug: 'lavacar bh',
        type: 'staff',
      }),
    ).toBe('https://bff.example.com/v1/auth/google?tenantSlug=lavacar+bh&type=staff');
  });

  it('adds returnTo when provided (M20-S09)', () => {
    expect(
      buildGoogleOAuthUrl({
        bffUrl: 'https://bff.example.com/v1',
        tenantSlug: 'lavacar-bh',
        returnTo: '/lavacar-bh/lead-form',
      }),
    ).toBe(
      'https://bff.example.com/v1/auth/google?tenantSlug=lavacar-bh&returnTo=%2Flavacar-bh%2Flead-form',
    );
  });

  it('throws when the BFF base URL is missing', () => {
    delete process.env.NEXT_PUBLIC_BFF_URL;

    expect(() => buildGoogleOAuthUrl({ tenantSlug: 'lavacar-bh' })).toThrow(
      'NEXT_PUBLIC_BFF_URL is required',
    );
  });
});
