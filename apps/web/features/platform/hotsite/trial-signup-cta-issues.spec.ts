import { describe, expect, it } from 'vitest';
import { TrialSignupCtaModuleDataSchema } from '@ikaro/types';
import { TRIAL_SIGNUP_CTA_LIMITS, trialSignupCtaIssues } from './trial-signup-cta-issues';

const VALID = { title: 'Teste grátis', ctaLabel: 'Testar' };

describe('trialSignupCtaIssues', () => {
  it('reports nothing for valid data, with or without a presentation sibling', () => {
    expect(trialSignupCtaIssues(VALID)).toEqual([]);
    expect(trialSignupCtaIssues({ ...VALID, presentation: { surface: 'primary' } })).toEqual([]);
  });

  it('reports an empty or missing title and label as empty', () => {
    expect(trialSignupCtaIssues({ ...VALID, title: '' })).toEqual([
      { field: 'title', reason: 'empty' },
    ]);
    expect(trialSignupCtaIssues({ title: VALID.title })).toEqual([
      { field: 'ctaLabel', reason: 'empty' },
    ]);
  });

  it('reports every failing field once, in one pass', () => {
    expect(
      trialSignupCtaIssues({ title: 'x'.repeat(81), subtitle: 'x'.repeat(201), ctaLabel: '' }),
    ).toEqual([
      { field: 'title', reason: 'tooLong' },
      { field: 'subtitle', reason: 'tooLong' },
      { field: 'ctaLabel', reason: 'empty' },
    ]);
  });

  // The counters and messages show TRIAL_SIGNUP_CTA_LIMITS; the schema is what decides. Pinning
  // each limit at its edge means a change to either side fails here, not in production.
  it.each(['title', 'subtitle', 'ctaLabel'] as const)(
    'the %s limit shown to the manager is the limit the schema enforces',
    (field) => {
      const max = TRIAL_SIGNUP_CTA_LIMITS[field];
      const parse = (length: number) =>
        TrialSignupCtaModuleDataSchema.safeParse({ ...VALID, [field]: 'x'.repeat(length) }).success;

      expect(parse(max)).toBe(true);
      expect(parse(max + 1)).toBe(false);
      expect(trialSignupCtaIssues({ ...VALID, [field]: 'x'.repeat(max) })).toEqual([]);
      expect(trialSignupCtaIssues({ ...VALID, [field]: 'x'.repeat(max + 1) })).toEqual([
        { field, reason: 'tooLong' },
      ]);
    },
  );

  describe('the section presentation', () => {
    it('reports a half-typed custom colour, which the commit refuses too', () => {
      expect(
        trialSignupCtaIssues({ ...VALID, presentation: { surface: 'custom', customColor: '#12' } }),
      ).toEqual([{ field: 'presentation', reason: 'invalid' }]);
    });

    it('accepts a complete custom colour and a surface-only presentation', () => {
      expect(
        trialSignupCtaIssues({
          ...VALID,
          presentation: { surface: 'custom', customColor: '#112233' },
        }),
      ).toEqual([]);
      expect(trialSignupCtaIssues({ ...VALID, presentation: { surface: 'secondary' } })).toEqual(
        [],
      );
    });

    it('reports the text and the presentation together', () => {
      expect(
        trialSignupCtaIssues({
          title: '',
          ctaLabel: 'Ir',
          presentation: { surface: 'custom', customColor: '#12' },
        }),
      ).toEqual([
        { field: 'title', reason: 'empty' },
        { field: 'presentation', reason: 'invalid' },
      ]);
    });
  });
});
