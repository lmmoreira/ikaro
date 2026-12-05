import { describe, expect, it } from 'vitest';
import { makeBillingPlan, makeBillingSummary } from '../test/billing-test-data';
import {
  baselineSelection,
  canSwitchOn,
  planFingerprint,
  selectionIssues,
  selectionsEqual,
  setChatbotTier,
  startingPriceMinor,
  toggleFeature,
  toRequestBody,
  type PlanSelection,
} from './plan-selection';

const PLAN = makeBillingPlan();
const FEATURE = (key: string) => PLAN.features.find((f) => f.featureKey === key)!;
const FULL = baselineSelection(PLAN);

describe('baselineSelection', () => {
  it('is what is active now when nothing is scheduled', () => {
    expect(FULL).toEqual({
      HOTSITE: 'STANDARD',
      BOOKING: 'STANDARD',
      LOYALTY: 'STANDARD',
      CHATBOT: 'BASIC',
      LEAD_FORM: 'STANDARD',
    });
  });

  it('applies a scheduled removal and a scheduled tier change over what is active now', () => {
    const plan = makeBillingPlan({
      current: PLAN.current.map((item) =>
        item.featureKey === 'LEAD_FORM' || item.featureKey === 'CHATBOT'
          ? { ...item, endsAt: '2026-11-10' }
          : item,
      ),
      scheduled: [
        { featureKey: 'LEAD_FORM', tier: null, startsAt: '2026-11-10' },
        { featureKey: 'CHATBOT', tier: 'PLUS', startsAt: '2026-11-10' },
      ],
    });

    const selection = baselineSelection(plan);

    expect(selection.LEAD_FORM).toBeUndefined();
    expect(selection.CHATBOT).toBe('PLUS');
    expect(selection.HOTSITE).toBe('STANDARD');
  });

  it('adds a feature that only starts later (the trial: the first paid selection over what is entitled)', () => {
    const plan = makeBillingPlan({
      current: PLAN.current.filter((item) => item.featureKey !== 'LOYALTY'),
      scheduled: [{ featureKey: 'LOYALTY', tier: 'STANDARD', startsAt: '2026-11-04' }],
    });

    expect(baselineSelection(plan).LOYALTY).toBe('STANDARD');
  });
});

describe('toggleFeature and setChatbotTier', () => {
  it('switches a feature off and back on with the first tier on sale', () => {
    const off = toggleFeature(FULL, FEATURE('LEAD_FORM'));
    expect(off.LEAD_FORM).toBeUndefined();

    const on = toggleFeature(off, FEATURE('LEAD_FORM'));
    expect(on.LEAD_FORM).toBe('STANDARD');
    expect(toggleFeature(toggleFeature(FULL, FEATURE('CHATBOT')), FEATURE('CHATBOT')).CHATBOT).toBe(
      'BASIC',
    );
  });

  it('never mutates the selection it was given', () => {
    const before = { ...FULL };

    toggleFeature(FULL, FEATURE('LEAD_FORM'));
    setChatbotTier(FULL, 'PLUS', PLAN.features);

    expect(FULL).toEqual(before);
  });

  it('cannot switch on a feature that has no price on sale for the country (A6)', () => {
    const unavailable = {
      ...FEATURE('LEAD_FORM'),
      tiers: [{ tier: 'STANDARD' as const, unitPriceMinor: null, available: false }],
    };

    expect(canSwitchOn(unavailable)).toBe(false);
    expect(toggleFeature({ HOTSITE: 'STANDARD' }, unavailable)).toEqual({ HOTSITE: 'STANDARD' });
  });

  it('moves the chatbot between tiers only while it is in the plan', () => {
    expect(setChatbotTier(FULL, 'PLUS', PLAN.features).CHATBOT).toBe('PLUS');
    expect(setChatbotTier({ HOTSITE: 'STANDARD' }, 'PLUS', PLAN.features).CHATBOT).toBeUndefined();
  });

  it('cannot select a tier that has no price on sale for the country (A6)', () => {
    const noPlus = PLAN.features.map((feature) =>
      feature.featureKey === 'CHATBOT'
        ? {
            ...feature,
            tiers: feature.tiers.map((tier) =>
              tier.tier === 'PLUS' ? { ...tier, unitPriceMinor: null, available: false } : tier,
            ),
          }
        : feature,
    );

    expect(setChatbotTier(FULL, 'PLUS', noPlus)).toBe(FULL);
  });
});

describe('selectionIssues', () => {
  it('is clean for the full plan', () => {
    expect(selectionIssues(FULL, PLAN.features).any).toBe(false);
  });

  it('names the feature that cannot leave while another needs it (BOOKING with LOYALTY on)', () => {
    const selection: PlanSelection = { ...FULL };
    const without = toggleFeature(selection, FEATURE('BOOKING'));

    const issues = selectionIssues(without, PLAN.features);

    expect(issues.any).toBe(true);
    expect(issues.missing.LOYALTY).toEqual(['BOOKING']);
    expect(issues.leaving.BOOKING).toEqual(['LOYALTY']);
  });

  it('lets dependent features be selected together (LOYALTY with BOOKING and HOTSITE)', () => {
    const issues = selectionIssues(
      { HOTSITE: 'STANDARD', BOOKING: 'STANDARD', LOYALTY: 'STANDARD' },
      PLAN.features,
    );

    expect(issues.any).toBe(false);
  });

  it('treats a selection with nothing in it as empty (A5)', () => {
    const issues = selectionIssues({}, PLAN.features);

    expect(issues.empty).toBe(true);
    expect(issues.any).toBe(true);
  });

  it('removing HOTSITE leaves every feature that needs it unmet', () => {
    const issues = selectionIssues(toggleFeature(FULL, FEATURE('HOTSITE')), PLAN.features);

    expect(Object.keys(issues.missing).sort()).toEqual(['BOOKING', 'CHATBOT', 'LEAD_FORM']);
    expect(issues.leaving.HOTSITE).toEqual(['BOOKING', 'CHATBOT', 'LEAD_FORM']);
  });
});

describe('selectionsEqual and toRequestBody', () => {
  it('compares selections regardless of key order', () => {
    expect(
      selectionsEqual(
        { HOTSITE: 'STANDARD', BOOKING: 'STANDARD' },
        { BOOKING: 'STANDARD', HOTSITE: 'STANDARD' },
      ),
    ).toBe(true);
    expect(selectionsEqual(FULL, setChatbotTier(FULL, 'PLUS', PLAN.features))).toBe(false);
    expect(selectionsEqual(FULL, toggleFeature(FULL, FEATURE('LEAD_FORM')))).toBe(false);
  });

  it('serializes in the catalog order, so one selection is always one request body', () => {
    const a = toRequestBody({ LEAD_FORM: 'STANDARD', HOTSITE: 'STANDARD' }, PLAN.features);
    const b = toRequestBody({ HOTSITE: 'STANDARD', LEAD_FORM: 'STANDARD' }, PLAN.features);

    expect(a).toEqual(b);
    expect(a.items.map((item) => item.featureKey)).toEqual(['HOTSITE', 'LEAD_FORM']);
  });
});

describe('startingPriceMinor', () => {
  it('is the lowest price a feature is sold at', () => {
    expect(startingPriceMinor(FEATURE('CHATBOT'))).toBe(3900);
    expect(startingPriceMinor(FEATURE('HOTSITE'))).toBe(4900);
  });

  it('is null when no tier has a price', () => {
    expect(
      startingPriceMinor({
        ...FEATURE('HOTSITE'),
        tiers: [{ tier: 'STANDARD', unitPriceMinor: null, available: false }],
      }),
    ).toBeNull();
  });
});

describe('planFingerprint', () => {
  const SUMMARY = makeBillingSummary();
  const fingerprint = (plan = makeBillingPlan(), summary = SUMMARY) =>
    planFingerprint(plan, summary);

  it('is equal for equal inputs', () => {
    expect(fingerprint()).toBe(fingerprint(makeBillingPlan(), makeBillingSummary()));
  });

  it.each([
    [
      'a scheduled change',
      () =>
        makeBillingPlan({
          scheduled: [{ featureKey: 'LEAD_FORM', tier: null, startsAt: '2026-11-10' }],
        }),
    ],
    ['the total', () => makeBillingPlan({ totalMinor: 1 })],
    [
      'a price in the catalog',
      () => {
        const plan = makeBillingPlan();
        return {
          ...plan,
          features: plan.features.map((feature) => ({
            ...feature,
            tiers: feature.tiers.map((tier) => ({ ...tier, unitPriceMinor: 1 })),
          })),
        };
      },
    ],
  ])('differs when %s changes', (_name, build) => {
    expect(fingerprint(build())).not.toBe(fingerprint());
  });

  it('differs when the payment state changes', () => {
    expect(
      fingerprint(makeBillingPlan(), makeBillingSummary({ nextDueDate: '2026-12-10' })),
    ).not.toBe(fingerprint(makeBillingPlan(), makeBillingSummary({ nextDueDate: '2027-01-10' })));
    expect(fingerprint(makeBillingPlan(), makeBillingSummary({ status: 'PAST_DUE' }))).not.toBe(
      fingerprint(),
    );
  });
});
