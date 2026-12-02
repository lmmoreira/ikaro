import { describe, expect, it } from 'vitest';
import { BILLING_TABS, DEFAULT_BILLING_TAB, billingTabHref, parseBillingTab } from './billing-tabs';

describe('parseBillingTab', () => {
  it.each(BILLING_TABS)('accepts the %s tab', (tab) => {
    expect(parseBillingTab(tab)).toBe(tab);
  });

  // A stale or hand-typed link must still land on the page.
  it.each([null, undefined, '', 'nope', 'RESUMO', 'plano ', 'cancel'])(
    'falls back to the Resumo for %j',
    (value) => {
      expect(parseBillingTab(value)).toBe(DEFAULT_BILLING_TAB);
    },
  );
});

describe('billingTabHref', () => {
  it('is the bare page for the Resumo and ?tab= for the others', () => {
    expect(billingTabHref('resumo')).toBe('/dashboard/billing');
    expect(billingTabHref('plano')).toBe('/dashboard/billing?tab=plano');
    expect(billingTabHref('cobrancas')).toBe('/dashboard/billing?tab=cobrancas');
    expect(billingTabHref('dados')).toBe('/dashboard/billing?tab=dados');
    expect(billingTabHref('automatica')).toBe('/dashboard/billing?tab=automatica');
  });

  it('round-trips every tab through the parser', () => {
    for (const tab of BILLING_TABS) {
      const query = new URL(billingTabHref(tab), 'http://localhost').searchParams.get('tab');

      expect(parseBillingTab(query)).toBe(tab);
    }
  });
});
