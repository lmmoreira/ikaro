import { describe, expect, it } from 'vitest';
import { CURRENT_TERMS_VERSION } from '@ikaro/types';
import { findLegalText, LEGAL_LOCALE } from './terms-texts';

describe('findLegalText', () => {
  it.each(['terms', 'privacy'] as const)(
    'hosts a %s text for the version the API returns, in pt-BR',
    (document) => {
      const text = findLegalText(document, LEGAL_LOCALE, CURRENT_TERMS_VERSION);

      expect(text).not.toBeNull();
      expect(text?.title).not.toBe('');
      expect(text?.sections.length).toBeGreaterThan(0);
    },
  );

  it('uses the current version when none is asked for', () => {
    expect(findLegalText('terms', LEGAL_LOCALE)).toBe(
      findLegalText('terms', LEGAL_LOCALE, CURRENT_TERMS_VERSION),
    );
  });

  it('marks the provisional texts so the page can say so', () => {
    expect(findLegalText('terms', LEGAL_LOCALE)?.placeholder).toBe(true);
    expect(findLegalText('privacy', LEGAL_LOCALE)?.placeholder).toBe(true);
  });

  it.each([
    ['an unknown version', 'terms', LEGAL_LOCALE, '1999-01'],
    ['a locale with no text', 'terms', 'en', CURRENT_TERMS_VERSION],
    ['an empty version', 'privacy', LEGAL_LOCALE, ''],
    ['an inherited property name', 'terms', LEGAL_LOCALE, 'constructor'],
    ['another inherited property name', 'privacy', LEGAL_LOCALE, '__proto__'],
    ['an inherited locale', 'terms', 'toString', CURRENT_TERMS_VERSION],
  ] as const)('returns null for %s, never another version', (_label, document, locale, version) => {
    expect(findLegalText(document, locale, version)).toBeNull();
  });
});
