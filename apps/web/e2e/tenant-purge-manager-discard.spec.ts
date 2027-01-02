// @tier critical
// @area platform, billing

import { expect } from '@playwright/test';
import {
  clockTest as test,
  closeActorPages,
  expectBillingRetained,
  expectSeeded,
  expectTenantErased,
  formatTenantDate,
  keptBillingRows,
  newActorPage,
  openBillingPage,
  paneButton,
  readPurgeJob,
  publishBillingCron,
  readPurgeWarningMark,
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

    await expectSeeded(tenantId);
    const kept = await keptBillingRows(tenantId);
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

    // The suspended billing page names the date the discard answered with, in the tenant's own format
    // (a self-signup tenant is Brazilian: São Paulo time, DD/MM/YYYY).
    await openBillingPage(page);
    await expect(page.getByTestId('billing-retention')).toContainText(
      formatTenantDate(purgeAt, 'America/Sao_Paulo', 'DD/MM/YYYY'),
    );

    await clock.advance({ hours: 25 });
    await publishBillingCron('billing-tenant-purge');
    await waitForPurge(tenantId, 'COMPLETED');
    const job = await readPurgeJob(tenantId);
    expect(job?.reason).toBe('SELF_SERVICE_DISCARD');
    // The sweep honoured the date shown, never an earlier one: read from the stored request time.
    expect(Date.parse(job!.requestedAt)).toBeGreaterThanOrEqual(Date.parse(purgeAt));
    // A discard is never warned about: the mark lives on the subscription, which the purge keeps.
    expect(await readPurgeWarningMark(tenantId)).toBeNull();
    await expectTenantErased(tenantId);
    await expectBillingRetained(tenantId, kept);

    // The same tax id starts a new trial once the first one is erased.
    const again = { ...uniqueSignupIdentity('e2e-purge-b2'), cpf: identity.cpf };
    const second = await newActorPage(browser);
    await signUpThroughUi(second, again);
    expect(await signInFirstManager(second, again)).not.toBe(tenantId);
  });
});
