import { describe, expect, it } from 'vitest';
import { getTalkToUsHref } from './talk-to-us';

describe('getTalkToUsHref', () => {
  it('points at the owner tenant booking page', () => {
    expect(getTalkToUsHref('ikaro')).toBe('/ikaro/booking');
  });

  it.each([undefined, '', '   '])('hides the link without a usable slug (%j)', (slug) => {
    expect(getTalkToUsHref(slug)).toBeNull();
  });

  it('hides the link until S33 backs the helper with the env: no argument', () => {
    expect(getTalkToUsHref()).toBeNull();
  });
});
