import { describe, expect, it } from 'vitest';
import type { BillingPlanChangeDto } from '@ikaro/types';
import { makeBillingPlan } from '../test/billing-test-data';
import { changeDeltaMinor, changeTiming } from './plan-changes';

const { features } = makeBillingPlan();

function change(overrides: Partial<BillingPlanChangeDto>): BillingPlanChangeDto {
  return {
    featureKey: 'LEAD_FORM',
    kind: 'ADD',
    fromTier: null,
    toTier: 'STANDARD',
    effectiveFrom: '2026-11-10',
    ...overrides,
  };
}

describe('changeDeltaMinor', () => {
  it('prices a change at an announced list price that starts on or before the day it applies', () => {
    const announced = features.map((feature) =>
      feature.featureKey === 'LEAD_FORM'
        ? {
            ...feature,
            tiers: feature.tiers.map((tier) => ({
              ...tier,
              upcoming: { amountMinor: 2500, effectiveFrom: '2026-11-10' },
            })),
          }
        : feature,
    );

    expect(changeDeltaMinor(change({}), announced)).toBe(2500);
    expect(changeDeltaMinor(change({ effectiveFrom: '2026-11-09' }), announced)).toBe(1900);
  });

  it('keeps the current price when the announced one starts after the change applies', () => {
    const announced = features.map((feature) =>
      feature.featureKey === 'LEAD_FORM'
        ? {
            ...feature,
            tiers: feature.tiers.map((tier) => ({
              ...tier,
              upcoming: { amountMinor: 2500, effectiveFrom: '2026-12-10' },
            })),
          }
        : feature,
    );

    expect(changeDeltaMinor(change({}), announced)).toBe(1900);
  });

  it('adds the price of the tier that is added', () => {
    expect(changeDeltaMinor(change({}), features)).toBe(1900);
  });

  it('takes the price of the tier that leaves off the total', () => {
    expect(
      changeDeltaMinor(change({ kind: 'REMOVE', fromTier: 'STANDARD', toTier: null }), features),
    ).toBe(-1900);
  });

  it('is the difference between the two tiers of a tier change, up or down', () => {
    const up = change({
      featureKey: 'CHATBOT',
      kind: 'TIER_CHANGE',
      fromTier: 'BASIC',
      toTier: 'PLUS',
    });
    const down = change({
      featureKey: 'CHATBOT',
      kind: 'TIER_CHANGE',
      fromTier: 'PLUS',
      toTier: 'BASIC',
    });

    expect(changeDeltaMinor(up, features)).toBe(4000);
    expect(changeDeltaMinor(down, features)).toBe(-4000);
  });

  it('is null when a price is unknown, so the line shows no amount instead of a wrong one', () => {
    expect(changeDeltaMinor(change({ toTier: 'PLUS' }), features)).toBeNull();
    expect(
      changeDeltaMinor(change({ kind: 'REMOVE', fromTier: 'PLUS', toTier: null }), features),
    ).toBeNull();
  });
});

describe('changeTiming', () => {
  it('is dated when the change has a day and "at payment" when it has none (A14)', () => {
    expect(changeTiming(change({}))).toBe('DATED');
    expect(changeTiming(change({ effectiveFrom: null }))).toBe('AT_PAYMENT');
  });
});
