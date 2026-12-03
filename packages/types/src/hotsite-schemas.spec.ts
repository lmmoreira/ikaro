import { TrialSignupCtaModuleDataSchema } from './hotsite-schemas';

const text = (length: number): string => 'x'.repeat(length);

describe('TrialSignupCtaModuleDataSchema', () => {
  it('accepts the minimal data, and an omitted variant stays omitted for the renderer to default', () => {
    const result = TrialSignupCtaModuleDataSchema.safeParse({ title: 'T', ctaLabel: 'Go' });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ title: 'T', ctaLabel: 'Go' });
  });

  it.each([
    ['title', 80, 81],
    ['ctaLabel', 30, 31],
  ] as const)('%s accepts %i characters and rejects %i', (field, max, over) => {
    const base = { title: 'T', ctaLabel: 'Go' };

    expect(TrialSignupCtaModuleDataSchema.safeParse({ ...base, [field]: text(max) }).success).toBe(
      true,
    );
    expect(TrialSignupCtaModuleDataSchema.safeParse({ ...base, [field]: text(over) }).success).toBe(
      false,
    );
    expect(TrialSignupCtaModuleDataSchema.safeParse({ ...base, [field]: '' }).success).toBe(false);
  });

  it('accepts a 200-character subtitle and rejects 201', () => {
    const base = { title: 'T', ctaLabel: 'Go' };

    expect(TrialSignupCtaModuleDataSchema.safeParse({ ...base, subtitle: text(200) }).success).toBe(
      true,
    );
    expect(TrialSignupCtaModuleDataSchema.safeParse({ ...base, subtitle: text(201) }).success).toBe(
      false,
    );
  });

  it('rejects a configurable link target and any other unknown key (negative guarantee: the link is fixed)', () => {
    const base = { title: 'T', ctaLabel: 'Go' };

    expect(TrialSignupCtaModuleDataSchema.safeParse({ ...base, href: '/other' }).success).toBe(
      false,
    );
    expect(
      TrialSignupCtaModuleDataSchema.safeParse({ ...base, ctaTarget: 'booking-form' }).success,
    ).toBe(false);
  });

  it('accepts both variants and rejects a variant the module does not offer', () => {
    const base = { title: 'T', ctaLabel: 'Go' };

    expect(TrialSignupCtaModuleDataSchema.safeParse({ ...base, variant: 'centered' }).success).toBe(
      true,
    );
    expect(
      TrialSignupCtaModuleDataSchema.safeParse({ ...base, variant: 'left-aligned' }).success,
    ).toBe(true);
    expect(
      TrialSignupCtaModuleDataSchema.safeParse({ ...base, variant: 'immersive' }).success,
    ).toBe(false);
  });
});
