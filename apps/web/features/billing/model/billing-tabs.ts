// The five tabs of the billing page (UC-117) and the `?tab=` value that selects one. The same
// values are the deep-link targets of S30 and S32 (`/dashboard/billing?tab=plano`).
export const BILLING_TABS = ['resumo', 'plano', 'cobrancas', 'dados', 'automatica'] as const;

export type BillingTab = (typeof BILLING_TABS)[number];

export const DEFAULT_BILLING_TAB: BillingTab = 'resumo';

// The cancel confirmation page (S31): a separate page, never a tab.
export const BILLING_CANCEL_PATH = '/dashboard/billing/cancel';

// An unknown or missing value falls back to the Resumo, never an error: a stale link must still land
// on the page.
export function parseBillingTab(value: string | null | undefined): BillingTab {
  return BILLING_TABS.find((tab) => tab === value) ?? DEFAULT_BILLING_TAB;
}

export function billingTabHref(tab: BillingTab): string {
  return tab === DEFAULT_BILLING_TAB ? '/dashboard/billing' : `/dashboard/billing?tab=${tab}`;
}
