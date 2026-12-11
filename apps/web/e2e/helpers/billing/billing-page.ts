import { expect, type Locator, type Page } from '@playwright/test';

// The billing page (`/dashboard/billing`) as the specs see it: one page, five tabs, one action pane
// with a primary action per tab. Locators only (test ids and data attributes, never translated text
// as a selector); the text a spec asserts is passed in by the spec.

export type BillingTabName = 'summary' | 'plan' | 'charges' | 'details' | 'automatic';

// The pane button of the desktop pane (a page draws the pane twice, desktop and mobile).
export type BillingPaneKey =
  | 'pay'
  | 'generate-link'
  | 'retry'
  | 'confirm-plan'
  | 'identity'
  | 'preparing'
  | 'reactivate'
  | 'refresh'
  | 'talk-to-us'
  | 'cancel'
  | 'save'
  | 'revert';

export function paneButton(page: Page, key: BillingPaneKey): Locator {
  return page
    .getByTestId('action-pane-desktop')
    .locator(`[data-testid="billing-pane-button"][data-button="${key}"]`);
}

export function statusBadge(page: Page): Locator {
  return page.locator('header').getByTestId('topbar-status-badge');
}

export function tabTrigger(page: Page, tab: BillingTabName): Locator {
  return page.locator(`[data-testid="billing-tab-trigger"][data-tab="${tab}"]`);
}

export async function openBillingPage(page: Page, tab?: BillingTabName): Promise<void> {
  await page.goto(tab === undefined ? '/dashboard/billing' : `/dashboard/billing?tab=${tab}`);
  await expect(page.getByTestId('billing-tabs')).toBeVisible();
}

export async function openBillingTab(page: Page, tab: BillingTabName): Promise<void> {
  await tabTrigger(page, tab).click();
  await expect(tabTrigger(page, tab)).toHaveAttribute('data-state', 'active');
}

// A feature's row of the Plano tab and its switch (`role="switch"`, `aria-checked`).
export function planRow(page: Page, featureKey: string): Locator {
  return page.locator(`[data-testid="billing-plan-row"][data-feature="${featureKey}"]`);
}

export function planSwitch(page: Page, featureKey: string): Locator {
  return planRow(page, featureKey).getByTestId('billing-plan-switch');
}

// The subscription banner a dashboard section draws (`data-kind` names the variant). The banner reads
// a summary the browser caches, so a spec reloads the section after a change made outside the page.
export function subscriptionBanner(page: Page): Locator {
  return page.getByTestId('subscription-banner');
}

// The summary tab renders one of a few states; `data-state` names it.
export function summaryTab(page: Page): Locator {
  return page.getByTestId('billing-tab-summary');
}

// The hosted payment page of the fake provider is `https://fake-billing.invalid/i/<id>` (an address
// that never resolves): a spec that clicks "Pagar agora" answers it with a stub page so the browser
// really leaves the app, as it does for a real provider, and can come back.
export const FAKE_HOSTED_PAGE = 'https://fake-billing.invalid/**';

export async function stubHostedPaymentPage(page: Page): Promise<void> {
  await page.route(FAKE_HOSTED_PAGE, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><html><body><h1 data-testid="fake-hosted-page">Fake hosted payment page</h1></body></html>',
    }),
  );
}
