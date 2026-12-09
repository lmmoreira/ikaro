import { describe, expect, it } from 'vitest';
import { isServiceCreateRoute, matchServiceRoute, resolveServiceCreateSeed } from './service-route';

describe('matchServiceRoute', () => {
  it('matches edit routes', () => {
    expect(matchServiceRoute('/dashboard/services/svc-1/edit')).toEqual({
      serviceId: 'svc-1',
      action: 'edit',
    });
  });

  it('matches deactivate routes', () => {
    expect(matchServiceRoute('/dashboard/services/svc-1/deactivate')).toEqual({
      serviceId: 'svc-1',
      action: 'deactivate',
    });
  });

  it('returns null for other paths', () => {
    expect(matchServiceRoute('/dashboard/services')).toBeNull();
    expect(matchServiceRoute('/dashboard/services/new')).toBeNull();
  });
});

describe('isServiceCreateRoute', () => {
  it('returns true only for the exact create route', () => {
    expect(isServiceCreateRoute('/dashboard/services/new')).toBe(true);
    expect(isServiceCreateRoute('/dashboard/services')).toBe(false);
    expect(isServiceCreateRoute('/dashboard/services/svc-1/edit')).toBe(false);
  });
});

describe('resolveServiceCreateSeed', () => {
  it('seeds an active service on the create route', () => {
    expect(resolveServiceCreateSeed('/dashboard/services/new', false)).toBe(true);
  });

  it('seeds nothing on the create route of a locked tenant, whose form never mounts', () => {
    expect(resolveServiceCreateSeed('/dashboard/services/new', true)).toBeNull();
  });

  it('seeds nothing on any other route', () => {
    expect(resolveServiceCreateSeed('/dashboard/services', false)).toBeNull();
  });
});
