import { expect, type Locator, type Page } from '@playwright/test';
import { REINSTATEMENT_BOUND_MS } from './suspension';

// Browser mechanics the customer-account scenarios share: where the account lives, a marker that
// proves a navigation stayed on the client, and the responsive controls (a topbar control and its
// phone-width twin). The scenarios' own assertions stay in the specs.

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 800 };

export const accountPath = (slug: string): string => `/${slug}/my-account`;

type ClientSessionWindow = Window & { __e2eClientSession?: string };

// A navigation that stays inside the Next.js client runtime keeps this marker; a full page load
// drops it. The mid-session scenarios prove the page took the tenant state on arrival, not only
// from the account layout, which survives client navigation.
export async function markClientSession(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as ClientSessionWindow).__e2eClientSession = 'kept';
  });
}

export async function expectClientSessionKept(page: Page): Promise<void> {
  expect(await page.evaluate(() => (window as ClientSessionWindow).__e2eClientSession)).toBe(
    'kept',
  );
}

// A control rendered once for the topbar and once for the page body: the first match may be the
// hidden variant, so the locator keeps only what the viewport shows.
export function visibleByTestId(page: Page, testId: string): Locator {
  return page.locator(`[data-testid="${testId}"]:visible`).first();
}

// The "+ Novo" a page draws itself (a phone-width control; on a desktop the topbar owns it, and the
// topbar belongs to the layout that client navigation keeps). The mid-session scenarios assert the
// page's own control, which must follow the tenant state the page took on arrival.
export async function expectPageNewMenu(page: Page, state: 'disabled' | 'enabled'): Promise<void> {
  const original = page.viewportSize();
  await page.setViewportSize(PHONE);
  const testId = state === 'disabled' ? 'new-booking-disabled' : 'new-menu-trigger';
  await expect(
    page.locator(`[data-testid="mobile-new-menu"] [data-testid="${testId}"]`),
  ).toBeVisible({ timeout: REINSTATEMENT_BOUND_MS });
  await page.setViewportSize(original ?? DESKTOP);
}

// The tab nav shows on desktop; the bottom nav on a phone. Both must carry the tab.
export async function expectTabInBothNavs(page: Page, href: string): Promise<void> {
  const original = page.viewportSize();
  await page.setViewportSize(DESKTOP);
  await expect(page.locator(`a[href="${href}"]:visible`).first()).toBeVisible();
  await page.setViewportSize(PHONE);
  await expect(page.locator(`a[href="${href}"]:visible`).first()).toBeVisible();
  await page.setViewportSize(original ?? DESKTOP);
}

// The platform owner's account list and its action pages (suspend, delete, discard), shared by the
// dashboard scenarios that drive them.
export async function openAccountAction(
  page: Page,
  tenantId: string,
  action: string,
): Promise<void> {
  // The list is filtered to nothing the spec controls, so go to the action page directly: it finds the account itself.
  await page.goto(`/dashboard/platform/accounts/${tenantId}/${action}`);
}

// The list holds every tenant the other specs made, 25 to a page, so the row is looked for page by page
// (the last control of the pagination is "next"; it is disabled on the last page).
export async function listRowOf(page: Page, tenantId: string): Promise<Locator | null> {
  await page.goto('/dashboard/platform/accounts');
  const row = page.locator(`[data-testid="account-row"][data-tenant-id="${tenantId}"]`);
  for (let visited = 0; visited < 40; visited += 1) {
    await expect(page.getByTestId('accounts-list')).toBeVisible({ timeout: 30_000 });
    if ((await row.count()) > 0) return row;
    // The pagination is the only labelled nav inside `main`: the sidebar and the bottom bar are named too.
    const next = page.getByRole('main').locator('nav[aria-label]').locator('a, button').last();
    if ((await next.count()) === 0 || (await next.getAttribute('aria-disabled')) === 'true') {
      return null;
    }
    if (await next.isDisabled()) return null;
    const read = page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        response.url().includes('/billing/operator/accounts'),
    );
    await next.click();
    await read;
  }
  return null;
}

// The platform owner deletes a suspended account through the real form (UC-147) and returns the job id
// the request answered with. The first POST of a dev server compiles its route, so the redirect is
// waited for with a long timeout and the answer is read from the response, never from a fixed pause.
export async function deleteAccountAsOwner(
  page: Page,
  tenant: { readonly tenantId: string; readonly slug: string },
  reason: string,
): Promise<string> {
  await openAccountAction(page, tenant.tenantId, 'delete');
  await page.getByTestId('delete-slug').fill(tenant.slug);
  await page.getByTestId('operator-reason').fill(reason);
  const requested = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().includes('/delete'),
  );
  await page.getByTestId('delete-confirm').click();
  const { purgeJobId } = (await (await requested).json()) as { purgeJobId: string };
  await expect(page).toHaveURL(/\/dashboard\/platform\/accounts\?done=delete/, { timeout: 30_000 });
  return purgeJobId;
}
