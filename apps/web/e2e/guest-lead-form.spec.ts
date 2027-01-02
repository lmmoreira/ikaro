// @tier standard
// @area leads

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { HotsiteAdminContentResponse, LeadFormConfigResponse } from '@ikaro/types';
import { loginAsStaff } from './helpers/auth';
import {
  getHotsiteConfig,
  publishHotsite,
  toUpdateRequest,
  unpublishHotsite,
  updateHotsiteConfig,
} from './helpers/hotsite';
import {
  getLeadFormConfig,
  toLeadFormUpdateRequest,
  updateLeadFormConfig,
} from './helpers/platform';

// autospa-premium: same shared-tenant convention as chatbot-widget.spec.ts/hotsite-editor.spec.ts
// (this file also mutates its hotsite-config row).
const MANAGER_EMAIL = 'admin@autospa.com.br';
const MANAGER_TENANT_SLUG = 'autospa-premium';

const QUESTION_TEXT_ID = randomUUID();
const QUESTION_SINGLE_ID = randomUUID();
const QUESTION_MULTI_ID = randomUUID();

function fixtureQuestions() {
  return [
    {
      id: QUESTION_TEXT_ID,
      label: 'Qual serviço você precisa?',
      type: 'TEXT' as const,
      required: true,
      order: 1,
    },
    {
      id: QUESTION_SINGLE_ID,
      label: 'Qual seu carro favorito?',
      type: 'SINGLE_CHOICE' as const,
      required: true,
      options: ['Sedan', 'SUV'],
      order: 2,
    },
    {
      id: QUESTION_MULTI_ID,
      label: 'Melhores horários para contato?',
      type: 'MULTIPLE_CHOICE' as const,
      required: false,
      options: ['Manhã', 'Tarde'],
      order: 3,
    },
  ];
}

test.describe.serial('lead-form public page (GUEST) — M20-S09', () => {
  let originalHotsite: HotsiteAdminContentResponse;
  let originalLeadForm: LeadFormConfigResponse;

  test.beforeEach(async ({ page }) => {
    await loginAsStaff(page, MANAGER_EMAIL, MANAGER_TENANT_SLUG);
    originalHotsite = await getHotsiteConfig(page);
    originalLeadForm = await getLeadFormConfig(page);

    await updateHotsiteConfig(page, {
      ...toUpdateRequest(originalHotsite),
      layout: [
        ...originalHotsite.layout.filter((module) => module.type !== 'LEAD_FORM'),
        {
          type: 'LEAD_FORM',
          enabled: true,
          data: { title: 'Quer um orçamento personalizado?', ctaLabel: 'Preencher formulário' },
        },
      ],
    });
    await updateLeadFormConfig(page, {
      audienceMode: 'GUEST_AND_CUSTOMER',
      questions: fixtureQuestions(),
    });
    if (!originalHotsite.isPublished) await publishHotsite(page);
  });

  test.afterEach(async ({ page }) => {
    await updateLeadFormConfig(page, toLeadFormUpdateRequest(originalLeadForm));
    await updateHotsiteConfig(page, toUpdateRequest(originalHotsite));
    if (originalHotsite.isPublished) {
      await publishHotsite(page);
    } else {
      await unpublishHotsite(page);
    }
  });

  test('guest fills the form (one of each question type), completes Turnstile, and submits successfully', async ({
    browser,
  }) => {
    // A fresh, cookie-free context — the fixture's own `page` carries the staff session
    // loginAsStaff() set up in beforeEach, which would make this "guest" test actually exercise
    // an authenticated-staff visit instead (PR #433 review, CodeRabbit + confirmed by the real
    // CI failure: the widget correctly branched on session state, but this test's own claim of
    // testing the guest path was never true).
    const guestContext = await browser.newContext();
    const page = await guestContext.newPage();

    await page.goto(`/${MANAGER_TENANT_SLUG}/lead-form`);

    await expect(page.getByTestId('lead-form-name')).toBeVisible();
    await page.getByTestId('lead-form-name').fill('Fernanda Alves');
    await page.getByTestId('lead-form-email').fill('fernanda@example.com');
    await page.getByTestId('lead-form-phone').fill('+5511988887777');

    await page
      .locator(`[data-testid="lead-form-question"][data-question-id="${QUESTION_TEXT_ID}"]`)
      .fill('Preciso de uma lavagem completa');
    await page
      .locator(
        `[data-testid="lead-form-question-option"][data-question-id="${QUESTION_SINGLE_ID}"][data-option-value="SUV"]`,
      )
      .check();
    await page
      .locator(
        `[data-testid="lead-form-question-option"][data-question-id="${QUESTION_MULTI_ID}"][data-option-value="Manhã"]`,
      )
      .check();

    // Real Turnstile widget script, running against Cloudflare's always-pass test sitekey
    // (NEXT_PUBLIC_TURNSTILE_SITE_KEY, app-tests.yml) — never mocked/stubbed. This test sitekey
    // auto-verifies without ever rendering an interactive challenge iframe: it injects a dummy
    // token straight into its own hidden `cf-turnstile-response` input the moment
    // `turnstile.render()` resolves, so an `iframe[src*="challenges.cloudflare.com"]` never
    // appears (confirmed via local headed/trace debugging, M20-S09 PR #433 round 4). Wait on the
    // hidden input Cloudflare's own client documents for this exact non-JS-fallback purpose.
    await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(/.+/, {
      timeout: 15_000,
    });

    await page.getByTestId('lead-form-submit').click();

    await expect(page.getByTestId('lead-form-success')).toBeVisible({ timeout: 15_000 });

    await guestContext.close();
  });

  // M20-S15 regression test: CSP is a document-response header the browser only re-reads on a
  // fresh top-level navigation, never on a Next.js client-side (next/link) transition. Every
  // other test in this file uses page.goto() straight to /lead-form, which would never have
  // caught this — the bug only manifested when a guest's browser first loaded a *different*
  // hotsite page fresh (here, the home page) and then soft-navigated into /lead-form via the
  // CTA link, carrying forward the home page's own CSP.
  test('Turnstile still renders after a soft (client-side) navigation from the hotsite home page', async ({
    browser,
  }) => {
    const guestContext = await browser.newContext();
    const page = await guestContext.newPage();

    await page.goto(`/${MANAGER_TENANT_SLUG}`);
    await page.getByTestId('lead-form-cta').click();

    await expect(page).toHaveURL(new RegExp(`/${MANAGER_TENANT_SLUG}/lead-form$`));
    await expect(page.getByTestId('lead-form-name')).toBeVisible();

    // Same wait as the main submission test above — the Turnstile test sitekey auto-verifies by
    // writing a token into this hidden input the moment turnstile.render() resolves.
    await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(/.+/, {
      timeout: 15_000,
    });

    await guestContext.close();
  });

  test('shows a validation error and preserves the entered data when a required field is left blank', async ({
    browser,
  }) => {
    const guestContext = await browser.newContext();
    const page = await guestContext.newPage();

    await page.goto(`/${MANAGER_TENANT_SLUG}/lead-form`);

    await page.getByTestId('lead-form-name').fill('Fernanda Alves');
    await page.getByTestId('lead-form-submit').click();

    await expect(page.getByTestId('lead-form-validation-banner')).toBeVisible();
    await expect(page.getByTestId('lead-form-email-error')).toBeVisible();
    await expect(page.getByTestId('lead-form-name')).toHaveValue('Fernanda Alves');

    await guestContext.close();
  });

  test('a module disabled between teaser render and page load resolves to the Unavailable state', async ({
    page,
  }) => {
    await updateHotsiteConfig(page, {
      ...toUpdateRequest(await getHotsiteConfig(page)),
      layout: (await getHotsiteConfig(page)).layout.map((module) =>
        module.type === 'LEAD_FORM' ? { ...module, enabled: false } : module,
      ),
    });

    await page.goto(`/${MANAGER_TENANT_SLUG}/lead-form`);

    await expect(page.getByTestId('lead-form-name')).not.toBeVisible();
    await expect(page.locator('h1')).toContainText(/Página indisponível|Page unavailable/);
    await expect(page).toHaveTitle(/(Página indisponível|Page unavailable) — Ikaro/);
    // The same neutral page as an unpublished hotsite, under exactly one top bar (this visitor is
    // the signed-in manager, so the bar shows the staff area link rather than the login links).
    await expect(page.getByTestId('hotsite-auth-bar')).toHaveCount(1);
    await expect(page.getByTestId('hotsite-staff-authenticated-link')).toBeVisible();
  });
});

test.describe.serial('lead-form public page (CUSTOMER_ONLY gate) — M20-S09', () => {
  let originalHotsite: HotsiteAdminContentResponse;
  let originalLeadForm: LeadFormConfigResponse;

  test.beforeEach(async ({ page }) => {
    await loginAsStaff(page, MANAGER_EMAIL, MANAGER_TENANT_SLUG);
    originalHotsite = await getHotsiteConfig(page);
    originalLeadForm = await getLeadFormConfig(page);

    await updateHotsiteConfig(page, {
      ...toUpdateRequest(originalHotsite),
      layout: [
        ...originalHotsite.layout.filter((module) => module.type !== 'LEAD_FORM'),
        {
          type: 'LEAD_FORM',
          enabled: true,
          data: { title: 'Quer um orçamento personalizado?', ctaLabel: 'Preencher formulário' },
        },
      ],
    });
    await updateLeadFormConfig(page, {
      audienceMode: 'CUSTOMER_ONLY',
      questions: fixtureQuestions(),
    });
    if (!originalHotsite.isPublished) await publishHotsite(page);
  });

  test.afterEach(async ({ page }) => {
    await updateLeadFormConfig(page, toLeadFormUpdateRequest(originalLeadForm));
    await updateHotsiteConfig(page, toUpdateRequest(originalHotsite));
    if (originalHotsite.isPublished) {
      await publishHotsite(page);
    } else {
      await unpublishHotsite(page);
    }
  });

  test('an unauthenticated visitor is gated with a link into login carrying a returnTo back to this page', async ({
    browser,
  }) => {
    // A fresh, cookie-free context — clearing cookies on the fixture's own context/page would
    // also wipe the staff session afterEach needs to restore the tenant's config, failing
    // cleanup with 401 (PR #433 review, CodeRabbit + confirmed by the real CI failure).
    const guestContext = await browser.newContext();
    const page = await guestContext.newPage();

    await page.goto(`/${MANAGER_TENANT_SLUG}/lead-form`);

    await expect(page.getByTestId('lead-form-login-required')).toBeVisible();
    const cta = page.getByTestId('lead-form-login-required-cta');
    await expect(cta).toHaveAttribute(
      'href',
      `/${MANAGER_TENANT_SLUG}/login?returnTo=${encodeURIComponent(`/${MANAGER_TENANT_SLUG}/lead-form`)}`,
    );

    await guestContext.close();
  });
});
