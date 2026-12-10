import { afterEach, describe, expect, it, vi } from 'vitest';
import { getTalkToUsHref } from './talk-to-us';

describe('getTalkToUsHref', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('points at the owner tenant booking page', () => {
    expect(getTalkToUsHref('ikaro')).toBe('/ikaro/booking');
  });

  it.each([undefined, '', '   '])('hides the link without a usable slug (%j)', (slug) => {
    vi.stubEnv('PLATFORM_OWNER_TENANT_SLUG', undefined);
    expect(getTalkToUsHref(slug)).toBeNull();
  });

  it('reads the owner slug from the environment when no argument is given', () => {
    vi.stubEnv('PLATFORM_OWNER_TENANT_SLUG', 'ikaro');
    expect(getTalkToUsHref()).toBe('/ikaro/booking');
  });

  it('hides the link when no argument is given and the variable is not set', () => {
    vi.stubEnv('PLATFORM_OWNER_TENANT_SLUG', undefined);
    expect(getTalkToUsHref()).toBeNull();
  });

  it('lets an explicit argument win over the environment', () => {
    vi.stubEnv('PLATFORM_OWNER_TENANT_SLUG', 'ikaro');
    expect(getTalkToUsHref('other')).toBe('/other/booking');
  });
});
