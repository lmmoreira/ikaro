import { describe, expect, it } from 'vitest';
import { makeBillingPlan } from '../test/billing-test-data';
import { scheduledChangeOf } from './plan-schedule';

describe('scheduledChangeOf', () => {
  it('is null for a feature with nothing scheduled, and when nothing is scheduled at all', () => {
    expect(scheduledChangeOf(makeBillingPlan(), 'HOTSITE')).toBeNull();
    expect(
      scheduledChangeOf(
        makeBillingPlan({
          scheduled: [{ featureKey: 'LEAD_FORM', tier: null, startsAt: '2026-11-10' }],
        }),
        'HOTSITE',
      ),
    ).toBeNull();
  });

  it('is an END for a scheduled removal', () => {
    const plan = makeBillingPlan({
      scheduled: [{ featureKey: 'LEAD_FORM', tier: null, startsAt: '2026-11-10' }],
    });

    expect(scheduledChangeOf(plan, 'LEAD_FORM')).toEqual({ kind: 'END', date: '2026-11-10' });
  });

  it('is a TIER change for a held feature that moves to another tier', () => {
    const plan = makeBillingPlan({
      scheduled: [{ featureKey: 'CHATBOT', tier: 'PLUS', startsAt: '2026-11-10' }],
    });

    expect(scheduledChangeOf(plan, 'CHATBOT')).toEqual({
      kind: 'TIER',
      from: 'BASIC',
      tier: 'PLUS',
      date: '2026-11-10',
    });
  });

  it('is a START for a feature the plan does not hold yet', () => {
    const base = makeBillingPlan();
    const plan = makeBillingPlan({
      current: base.current.filter((item) => item.featureKey !== 'LOYALTY'),
      scheduled: [{ featureKey: 'LOYALTY', tier: 'STANDARD', startsAt: '2026-11-10' }],
    });

    expect(scheduledChangeOf(plan, 'LOYALTY')).toEqual({
      kind: 'START',
      tier: 'STANDARD',
      date: '2026-11-10',
    });
  });
});
