import { describe, expect, it } from 'vitest';
import {
  LEGACY_SECTION_PADDING,
  legacySectionBackground,
  sectionCardBackground,
  sectionButton,
  sectionCardTextColor,
  sectionHeadingStyle,
  sectionTextColor,
} from './module-styles';

// The helpers every flow section reads its colours through. Each falls back to today's tenant
// token, so a section without `presentation.surface` is byte-for-byte what it always was; the
// scoped `--ba-section-*` token only wins once the section shell has set it.
describe('flow section style helpers', () => {
  it('text follows the section token, falling back to the tenant text colour', () => {
    expect(sectionTextColor).toBe('var(--ba-section-text, var(--ba-text))');
    expect(sectionHeadingStyle).toMatchObject({
      fontFamily: 'var(--ba-heading-font)',
      color: sectionTextColor,
    });
  });

  it.each([
    [undefined, 'var(--ba-background)'],
    ['default', 'var(--ba-background)'],
    ['alt', 'var(--ba-secondary)'],
  ] as const)('the legacy background of a %s section is %s', (variant, expected) => {
    expect(legacySectionBackground(variant)).toBe(expected);
  });

  it.each([
    [undefined, 'var(--ba-section-card-bg, var(--ba-secondary))'],
    ['default', 'var(--ba-section-card-bg, var(--ba-secondary))'],
    ['alt', 'var(--ba-section-card-bg, var(--ba-background))'],
  ] as const)(
    'a %s section card uses the section card token, falling back to %s',
    (variant, expected) => {
      expect(sectionCardBackground(variant)).toBe(expected);
    },
  );

  it('keeps the long-standing section padding', () => {
    expect(LEGACY_SECTION_PADDING).toBe('var(--ba-section-py) 1.5rem');
  });
});

describe('sectionCardTextColor (TD51-S05)', () => {
  it('reads on the secondary card of a default section: the section text, else the secondary text', () => {
    expect(sectionCardTextColor('default')).toBe(
      'var(--ba-section-text, var(--ba-secondary-text))',
    );
    expect(sectionCardTextColor(undefined)).toBe(
      'var(--ba-section-text, var(--ba-secondary-text))',
    );
  });

  it('keeps the page text colour on the page-background card of an alternate section', () => {
    expect(sectionCardTextColor('alt')).toBe(sectionTextColor);
  });
});

describe('sectionButton', () => {
  it('is the branded button by default, with the exact style and class every module used before', () => {
    expect(sectionButton(false)).toEqual({
      style: {
        backgroundColor: 'var(--ba-btn-bg)',
        color: 'var(--ba-btn-text)',
        borderColor: 'var(--ba-btn-border)',
        borderRadius: 'var(--ba-btn-radius, var(--ba-radius))',
      },
      className:
        'inline-block border-2 px-8 py-3 font-semibold transition-all motion-reduce:transition-none hover:bg-[var(--ba-btn-hover-bg)] hover:opacity-90',
    });
  });

  it('is the section surface inverted on an explicit surface, without the branded hover fill', () => {
    expect(sectionButton(true)).toEqual({
      style: {
        backgroundColor: 'var(--ba-section-text)',
        color: 'var(--ba-section-button-text, var(--ba-section-bg))',
        borderColor: 'var(--ba-section-text)',
        borderRadius: 'var(--ba-btn-radius, var(--ba-radius))',
      },
      className:
        'inline-block border-2 px-8 py-3 font-semibold transition-all motion-reduce:transition-none hover:opacity-90',
    });
  });
});
