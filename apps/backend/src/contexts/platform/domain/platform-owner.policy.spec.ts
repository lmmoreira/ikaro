import { PlatformOwnerPolicy } from './platform-owner.policy';

describe('PlatformOwnerPolicy', () => {
  it('recognises the owner slug', () => {
    expect(new PlatformOwnerPolicy('ikaro').isOwner('ikaro')).toBe(true);
  });

  it('refuses any other slug', () => {
    expect(new PlatformOwnerPolicy('ikaro').isOwner('lavacar')).toBe(false);
  });

  it('matches exactly: neither a different case nor a prefix or suffix counts', () => {
    const policy = new PlatformOwnerPolicy('ikaro');

    expect(policy.isOwner('Ikaro')).toBe(false);
    expect(policy.isOwner('ikaro-trial')).toBe(false);
    expect(policy.isOwner('my-ikaro')).toBe(false);
  });

  it('makes nobody the owner when the variable is unset, and does not throw', () => {
    const policy = new PlatformOwnerPolicy(null);

    expect(policy.isOwner('ikaro')).toBe(false);
    expect(policy.isOwner('lavacar')).toBe(false);
  });
});
