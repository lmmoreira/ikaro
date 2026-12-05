import { describe, expect, it } from 'vitest';
import type { BillingPlanChangeDto } from '@ikaro/types';
import { createBillingFormatters } from './billing-format';
import { changeLineText, type BillingTranslator } from './plan-change-text';

const f = createBillingFormatters({
  locale: 'pt-BR',
  dateFormat: 'DD/MM/YYYY',
  currency: 'BRL',
  timezone: 'America/Sao_Paulo',
});

// Echoes the key and the values, so a spec reads which sentence was chosen and what filled it.
const t: BillingTranslator = (key, values) =>
  values === undefined ? key : `${key} ${JSON.stringify(values)}`;

const DATED = '2026-11-10';
const change = (overrides: Partial<BillingPlanChangeDto>): BillingPlanChangeDto => ({
  featureKey: 'CHATBOT',
  kind: 'ADD',
  fromTier: null,
  toTier: 'STANDARD',
  effectiveFrom: DATED,
  ...overrides,
});

describe('changeLineText', () => {
  it('says the day a dated change applies', () => {
    expect(changeLineText(t, change({ kind: 'ADD' }), false, f)).toContain(
      'plan.changes.line.add.dated',
    );
    expect(changeLineText(t, change({ kind: 'ADD' }), false, f)).toContain('10/11/2026');
  });

  it('names the tiers of a tier change', () => {
    const text = changeLineText(
      t,
      change({ kind: 'TIER_CHANGE', fromTier: 'BASIC', toTier: 'PLUS' }),
      false,
      f,
    );

    expect(text).toContain('plan.changes.line.tierChange.dated');
    expect(text).toContain('"from":"tiers.BASIC"');
    expect(text).toContain('"to":"tiers.PLUS"');
  });

  it('says "with the payment" when there is no date (a payment suspension)', () => {
    const text = changeLineText(t, change({ kind: 'REMOVE', effectiveFrom: null }), false, f);

    expect(text).toContain('plan.changes.line.remove.atPayment');
    expect(text).toContain('"date":""');
  });

  it('describes a change by what the first charge includes while the trial plan is unconfirmed', () => {
    expect(changeLineText(t, change({ kind: 'ADD' }), true, f)).toContain(
      'plan.changes.line.add.trial',
    );
    expect(changeLineText(t, change({ kind: 'REMOVE' }), true, f)).toContain(
      'plan.changes.line.remove.trial',
    );
  });

  it('keeps a change with no date out of the trial wording', () => {
    expect(changeLineText(t, change({ kind: 'ADD', effectiveFrom: null }), true, f)).toContain(
      'plan.changes.line.add.atPayment',
    );
  });
});
