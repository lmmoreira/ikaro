import { STRIPE_API_VERSION } from './stripe-api-version';

describe('STRIPE_API_VERSION', () => {
  it('pins the version the webhook endpoints are registered with', () => {
    expect(STRIPE_API_VERSION).toBe('2026-12-16.endive');
  });
});
