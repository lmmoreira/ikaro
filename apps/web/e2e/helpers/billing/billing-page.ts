import { expect, type Locator, type Page, type Response } from '@playwright/test';
import { BFF_URL, WEB_INTERNAL_KEY } from '../auth/shared';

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
  | 'discard'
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

// How many columns the billing page's grid has on a desktop viewport: two while the tab has an action
// pane (the content and the 22rem pane), one while it has none and its content spans the full width.
// Only the real CSS layout can show it (`BillingTabs.tsx`), so the browser is the one that counts.
export async function layoutColumns(page: Page): Promise<number> {
  const grid = page.getByTestId('billing-tabs').locator('xpath=following-sibling::div[1]');
  return grid.evaluate(
    (element) => getComputedStyle(element).gridTemplateColumns.split(' ').filter(Boolean).length,
  );
}

// The dashboard's desktop sidebar: the `aside` that holds the billing nav entry (the sidebar has no test
// id of its own, and the action pane is an `aside` too).
export function sidebarOf(page: Page): Locator {
  return page.locator('aside').filter({ has: page.getByTestId('sidebar-nav-billing') });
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

// The billing summary read of a page load: the banner (and the billing page) draw nothing until it
// answers, so an assertion that something is ABSENT must wait for it first, or it passes before the thing
// could have appeared.
function isSummaryRead(response: Response): boolean {
  return response.request().method() === 'GET' && /\/billing\/summary(\?|$)/.test(response.url());
}

// The answer must be a real, ready summary: a failed read (the banner fails silent and never retries) or a
// provisioning answer would also "end" the wait and then prove nothing about what the page shows. The body
// of a response can be gone once the page has navigated (a reload cancels what is in flight), so only its
// status is read from it and the ready state is read again through the API.
async function expectReadySummary(page: Page, answered: Promise<Response>): Promise<void> {
  const response = await answered;
  expect(response.ok(), `the billing summary read answered ${response.status()}`).toBe(true);
  const read = await page.request.get(`${BFF_URL}/billing/summary`, {
    headers: { 'X-Web-Internal-Key': WEB_INTERNAL_KEY! },
  });
  expect(read.ok(), `the billing summary answered ${read.status()}`).toBe(true);
  const body = (await read.json()) as { provisioning?: boolean };
  expect(body.provisioning, 'the billing summary is still provisioning').toBe(false);
}

// Two animation frames: React has drawn what the answer carried.
async function afterNextPaint(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

// Opens a dashboard page and returns once the summary read of THAT load has answered and been drawn.
export async function gotoAfterSummaryRead(page: Page, path: string): Promise<void> {
  const answered = page.waitForResponse(isSummaryRead);
  await page.goto(path);
  await expectReadySummary(page, answered);
  await afterNextPaint(page);
}

// The same for a reload: it returns once the summary read of the reloaded page has answered and been
// drawn, so what the page does at mount (a report of a return, say) has already started.
export async function reloadAfterSummaryRead(page: Page): Promise<void> {
  const answered = page.waitForResponse(isSummaryRead);
  await page.reload();
  await expectReadySummary(page, answered);
  await afterNextPaint(page);
}

// "This page shows no subscription banner", proven: the summary the banner reads has answered and been
// drawn, and still there is none.
export async function expectNoSubscriptionBanner(page: Page, path: string): Promise<void> {
  await gotoAfterSummaryRead(page, path);
  await expect(subscriptionBanner(page)).toHaveCount(0);
}

// A suspended manager's sidebar: "Assinatura" is the one navigation entry that is a link; every other
// entry is drawn disabled (`aria-disabled`) with no link.
export async function expectOnlyBillingNavEnabled(page: Page): Promise<void> {
  const sidebar = sidebarOf(page);
  await expect(sidebar.locator('a[href="/dashboard/billing"]')).toBeVisible();
  await expect(sidebar.locator('a[href="/dashboard/schedule"]')).toHaveCount(0);
  await expect(sidebar.locator('[aria-disabled="true"]').first()).toBeVisible();
  const links = await sidebar
    .locator('a[href^="/dashboard"]')
    .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')));
  expect(links).toEqual(['/dashboard/billing']);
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

// The ZIP lookup of the Dados tab asks ViaCEP, a third party: a spec answers it with a fixed address so
// the autofill is the same on every run and never depends on that service.
export const STUBBED_ADDRESS = {
  street: 'Rua das Flores',
  neighborhood: 'Centro',
  city: 'Belo Horizonte',
  state: 'MG',
} as const;

export async function stubZipLookup(page: Page): Promise<void> {
  await page.route('https://viacep.com.br/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        logradouro: STUBBED_ADDRESS.street,
        bairro: STUBBED_ADDRESS.neighborhood,
        localidade: STUBBED_ADDRESS.city,
        uf: STUBBED_ADDRESS.state,
      }),
    }),
  );
}

export interface IdentityFormValues {
  readonly cpf: string;
  readonly legalName: string;
  readonly zipCode: string;
  readonly number: string;
}

// Fills the Dados tab for a Brazilian tax id. The ZIP fills street, neighborhood, city and state (the
// stubbed lookup); the number is the one field the lookup cannot know.
export async function fillBrazilianIdentity(page: Page, values: IdentityFormValues): Promise<void> {
  await page.getByTestId('billing-identity-tax-id-type').selectOption('CPF');
  await page.getByTestId('billing-identity-tax-id').fill(values.cpf);
  await page.getByTestId('billing-identity-legal-name').fill(values.legalName);
  await page.getByTestId('billing-identity-zip-code').fill(values.zipCode);
  await expect(page.getByTestId('billing-identity-street')).toHaveValue(STUBBED_ADDRESS.street);
  await page.getByTestId('billing-identity-number').fill(values.number);
}
