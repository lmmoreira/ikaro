import { buildCorsOptions } from './cors';

describe('buildCorsOptions', () => {
  it('allows every method the BFF routes use, PUT included', () => {
    expect(buildCorsOptions('https://a.test').methods).toEqual(
      expect.arrayContaining(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']),
    );
  });

  it('splits the comma-separated origins and keeps credentials on', () => {
    const options = buildCorsOptions('https://a.test,https://b.test');

    expect(options.origin).toEqual(['https://a.test', 'https://b.test']);
    expect(options.credentials).toBe(true);
  });
});
