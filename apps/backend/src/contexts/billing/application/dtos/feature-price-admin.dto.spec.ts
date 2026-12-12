import {
  AdjustFeaturePricesSchema,
  DryRunQuerySchema,
  PutFeaturePriceSchema,
  ScheduleFeaturePriceVersionSchema,
} from './feature-price-admin.dto';

const operator = { operator: 'Ana Souza', reason: 'annual adjustment' };
const adjust = { countryCode: 'BR', percent: 10, effectiveFrom: '2027-02-01', ...operator };

describe('AdjustFeaturePricesSchema', () => {
  it('defaults the rounding to one minor unit and leaves cycles and exclusions unset', () => {
    const parsed = AdjustFeaturePricesSchema.parse(adjust);

    expect(parsed.roundToMinor).toBe(1);
    expect(parsed.cycles).toBeUndefined();
    expect(parsed.expectedPreviewHash).toBeUndefined();
  });

  it.each([
    ['zero', 0],
    ['−90', -90],
    ['below −90', -95],
    ['above 100', 100.01],
    ['three decimals', 1.005],
  ])('refuses a percent of %s', (_label, percent) => {
    expect(AdjustFeaturePricesSchema.safeParse({ ...adjust, percent }).success).toBe(false);
  });

  it.each([-89.99, -0.01, 0.01, 7.5, 100])('accepts a percent of %s', (percent) => {
    expect(AdjustFeaturePricesSchema.safeParse({ ...adjust, percent }).success).toBe(true);
  });

  it('requires the operator and the reason', () => {
    expect(AdjustFeaturePricesSchema.safeParse({ ...adjust, operator: '' }).success).toBe(false);
    expect(AdjustFeaturePricesSchema.safeParse({ ...adjust, reason: undefined }).success).toBe(
      false,
    );
  });

  it('parses ANNUAL so the use case can refuse it with a typed error, and rejects any other cycle', () => {
    expect(AdjustFeaturePricesSchema.safeParse({ ...adjust, cycles: ['ANNUAL'] }).success).toBe(
      true,
    );
    expect(AdjustFeaturePricesSchema.safeParse({ ...adjust, cycles: ['WEEKLY'] }).success).toBe(
      false,
    );
  });

  it('accepts only a sha-256 hex as the expected hash', () => {
    expect(
      AdjustFeaturePricesSchema.safeParse({ ...adjust, expectedPreviewHash: 'a'.repeat(64) })
        .success,
    ).toBe(true);
    expect(
      AdjustFeaturePricesSchema.safeParse({ ...adjust, expectedPreviewHash: 'xyz' }).success,
    ).toBe(false);
  });

  it('refuses a date after the supported range on both price-change routes', () => {
    expect(
      AdjustFeaturePricesSchema.safeParse({ ...adjust, effectiveFrom: '2100-12-31' }).success,
    ).toBe(true);
    expect(
      AdjustFeaturePricesSchema.safeParse({ ...adjust, effectiveFrom: '2101-01-01' }).success,
    ).toBe(false);
    const exact = { amountMinor: 5200, ...operator };
    expect(
      ScheduleFeaturePriceVersionSchema.safeParse({ ...exact, effectiveFrom: '9999-12-31' })
        .success,
    ).toBe(false);
  });

  it('refuses a malformed date', () => {
    expect(
      AdjustFeaturePricesSchema.safeParse({ ...adjust, effectiveFrom: '01/02/2027' }).success,
    ).toBe(false);
  });
});

describe('PutFeaturePriceSchema', () => {
  const key = { featureKey: 'CHATBOT', tier: 'PLUS', countryCode: 'BR', cycle: 'MONTHLY' };

  it('reads a body with amount and currency as a create', () => {
    const parsed = PutFeaturePriceSchema.parse({
      ...key,
      amountMinor: 7900,
      currency: 'brl',
      ...operator,
    });

    expect(parsed).toMatchObject({ amountMinor: 7900, currency: 'BRL' });
  });

  it('reads selectable false as a hide, and refuses selectable true', () => {
    expect(
      PutFeaturePriceSchema.safeParse({ ...key, selectable: false, ...operator }).success,
    ).toBe(true);
    expect(PutFeaturePriceSchema.safeParse({ ...key, selectable: true, ...operator }).success).toBe(
      false,
    );
  });

  it('refuses a zero amount, a missing currency and a tier the feature does not have', () => {
    expect(
      PutFeaturePriceSchema.safeParse({ ...key, amountMinor: 0, currency: 'BRL', ...operator })
        .success,
    ).toBe(false);
    expect(PutFeaturePriceSchema.safeParse({ ...key, amountMinor: 100, ...operator }).success).toBe(
      false,
    );
    expect(
      PutFeaturePriceSchema.safeParse({
        ...key,
        tier: 'NOPE',
        amountMinor: 100,
        currency: 'BRL',
        ...operator,
      }).success,
    ).toBe(false);
  });
});

describe('ScheduleFeaturePriceVersionSchema and DryRunQuerySchema', () => {
  it('needs a positive integer amount, a date, the operator and the reason', () => {
    const ok = { amountMinor: 5200, effectiveFrom: '2027-02-01', ...operator };

    expect(ScheduleFeaturePriceVersionSchema.safeParse(ok).success).toBe(true);
    expect(ScheduleFeaturePriceVersionSchema.safeParse({ ...ok, amountMinor: 52.5 }).success).toBe(
      false,
    );
    expect(ScheduleFeaturePriceVersionSchema.safeParse({ ...ok, amountMinor: 0 }).success).toBe(
      false,
    );
    expect(ScheduleFeaturePriceVersionSchema.safeParse({ ...ok, reason: '' }).success).toBe(false);
  });

  it('applies by default and previews only for dryRun=true', () => {
    expect(DryRunQuerySchema.parse({}).dryRun).toBe(false);
    expect(DryRunQuerySchema.parse({ dryRun: 'false' }).dryRun).toBe(false);
    expect(DryRunQuerySchema.parse({ dryRun: 'true' }).dryRun).toBe(true);
    expect(DryRunQuerySchema.safeParse({ dryRun: 'yes' }).success).toBe(false);
  });
});
