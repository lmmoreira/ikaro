import { expect } from '@playwright/test';
import {
  clockTest as test,
  closeActorPages,
  expectBillingRetained,
  expectTenantErased,
  newActorPage,
  openBillingPage,
  paneButton,
  readPurgeJob,
  publishBillingCron,
  purgeWarningsOf,
  seedPurgeData,
  signInFirstManager,
  signUpThroughUi,
  uniqueSignupIdentity,
  waitForPurge,
} from './helpers/billing';

// UC-141 golden path (M27-S24): a visitor signs up, the first manager discards the never-paid trial,
// and the daily sweep erases it 24 hours later. The discard screens are M27-S20's; this spec asserts
// that the date the manager is told is the date the sweep honours, and the end state.

test.afterEach(closeActorPages);

test.describe('tenant purge: the manager discards a trial', () => {
  test('the sweep erases the discarded trial at the date the manager was shown', async ({
    browser,
    clock,
  }) => {
    test.setTimeout(420_000);
    const identity = uniqueSignupIdentity('e2e-purge-b');
    const page = await newActorPage(browser);
    await signUpThroughUi(page, identity);
    const tenantId = await signInFirstManager(page, identity);
    await seedPurgeData(browser, {
      tenantId,
      slug: identity.slug,
      name: identity.businessName,
      adminEmail: identity.email,
    });

    await openBillingPage(page);
    await paneButton(page, 'discard').click();
    await page.getByTestId('discard-slug').fill(identity.slug);
    const discarded = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url().includes('/billing/discard'),
    );
    await page.getByTestId('discard-confirm').click();
    const { purgeAt } = (await (await discarded).json()) as { purgeAt: string };
    await expect(page.getByTestId('discard-closing')).toBeVisible();

    await openBillingPage(page);
    await expect(page.getByTestId('billing-retention')).toBeVisible();
    expect(new Date(purgeAt).getTime()).toBeGreaterThan(Date.now());

    // Before the date the sweep leaves the tenant alone.
    await publishBillingCron('billing-tenant-purge');
    expect(await readPurgeJob(tenantId)).toBeNull();

    await clock.advance({ hours: 25 });
    await publishBillingCron('billing-tenant-purge');
    expect(await purgeWarningsOf(tenantId), 'a discard is never warned about').toBe(0);
    await waitForPurge(tenantId, 'COMPLETED');
    expect((await readPurgeJob(tenantId))?.reason).toBe('SELF_SERVICE_DISCARD');
    await expectTenantErased(tenantId);
    await expectBillingRetained(tenantId);

    // The same tax id starts a new trial once the first one is erased.
    const again = { ...uniqueSignupIdentity('e2e-purge-b2'), cpf: identity.cpf };
    const second = await newActorPage(browser);
    await signUpThroughUi(second, again);
    expect(await signInFirstManager(second, again)).not.toBe(tenantId);
  });
});
