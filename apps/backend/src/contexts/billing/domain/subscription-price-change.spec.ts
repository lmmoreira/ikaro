import { CalendarDate } from '../../../shared/value-objects/calendar-date.vo';
import { SubscriptionInvariantError } from './errors/billing-domain.error';
import { previewPriceChange, type PriceChangePreviewInput } from './subscription-price-change';

const day = (value: string): CalendarDate => CalendarDate.create(value);

const input = (overrides: Partial<PriceChangePreviewInput> = {}): PriceChangePreviewInput => ({
  selection: [
    { featureKey: 'BOOKING', tier: 'STANDARD' },
    { featureKey: 'CHATBOT', tier: 'PLUS' },
  ],
  cycle: 'MONTHLY',
  anchorDay: 10,
  nextPeriodStart: day('2027-01-10'),
  effectiveFrom: day('2027-01-10'),
  quotes: [
    { featureKey: 'BOOKING', tier: 'STANDARD', oldAmountMinor: 4900, newAmountMinor: 5390 },
    { featureKey: 'CHATBOT', tier: 'PLUS', oldAmountMinor: 9900, newAmountMinor: 9900 },
    { featureKey: 'LOYALTY', tier: 'STANDARD', oldAmountMinor: 2900, newAmountMinor: 3190 },
  ],
  ...overrides,
});

describe('previewPriceChange', () => {
  it('lists only the changed items and totals every open item at both amounts', () => {
    const preview = previewPriceChange(input());

    expect(preview?.changes).toHaveLength(1);
    expect(preview?.oldMonthlyTotalMinor).toBe(14800);
    expect(preview?.newMonthlyTotalMinor).toBe(15290);
  });

  it('ignores a quote the tenant does not hold', () => {
    const preview = previewPriceChange(input());

    expect(preview?.changes.map((c) => c.featureKey)).toEqual(['BOOKING']);
  });

  it('is null when no open item changes price', () => {
    expect(
      previewPriceChange(input({ selection: [{ featureKey: 'CHATBOT', tier: 'PLUS' }] })),
    ).toBeNull();
  });

  it('refuses a plan that holds a price the list does not quote', () => {
    expect(() =>
      previewPriceChange(input({ selection: [{ featureKey: 'HOTSITE', tier: 'STANDARD' }] })),
    ).toThrow(SubscriptionInvariantError);
  });

  it('reports the due date of the period that first carries the change', () => {
    expect(previewPriceChange(input())?.firstAffectedDueDate.value).toBe('2027-01-10');
    expect(
      previewPriceChange(input({ effectiveFrom: day('2027-01-11') }))?.firstAffectedDueDate.value,
    ).toBe('2027-02-10');
    expect(
      previewPriceChange(input({ effectiveFrom: day('2027-05-02') }))?.firstAffectedDueDate.value,
    ).toBe('2027-05-10');
  });

  it('names a period on or after a date decades away, never one before it', () => {
    const preview = previewPriceChange(input({ effectiveFrom: day('2078-01-11') }));

    expect(preview?.firstAffectedDueDate.value).toBe('2078-02-10');
  });

  it.each([
    ['2100-12-31', '2101-01-10'],
    ['2100-12-10', '2100-12-10'],
    ['2027-01-10', '2027-01-10'],
    ['2027-02-09', '2027-02-10'],
    ['2027-02-11', '2027-03-10'],
  ])(
    'names the first period on or after %s as %s without walking month by month',
    (from, expected) => {
      expect(
        previewPriceChange(input({ effectiveFrom: day(from) }))?.firstAffectedDueDate.value,
      ).toBe(expected);
    },
  );

  it('refuses a plan total beyond the safe integer range', () => {
    expect(() =>
      previewPriceChange(
        input({
          quotes: [
            {
              featureKey: 'BOOKING',
              tier: 'STANDARD',
              oldAmountMinor: Number.MAX_SAFE_INTEGER,
              newAmountMinor: 1,
            },
            { featureKey: 'CHATBOT', tier: 'PLUS', oldAmountMinor: 1, newAmountMinor: 1 },
          ],
        }),
      ),
    ).toThrow(SubscriptionInvariantError);
  });

  it('falls back to the change date when there is no period to name', () => {
    const preview = previewPriceChange(
      input({ nextPeriodStart: null, effectiveFrom: day('2027-03-03') }),
    );

    expect(preview?.firstAffectedDueDate.value).toBe('2027-03-03');
  });
});
