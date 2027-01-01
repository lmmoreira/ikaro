// @tier standard
// @area hotsite, billing

import { expect, test, type Page } from '@playwright/test';
import { loginAsStaff } from './helpers/auth';
import {
  closeActorPages,
  newActorPage,
  signInAsOwnerManager,
  snapshotOwnerHotsite,
} from './helpers/billing';
import { getHotsiteConfig } from './helpers/hotsite/hotsite-api';
import { enterDetailedEditor, openVisualEditor } from './helpers/hotsite/hotsite-editor-navigation';

// UC-131 (M26-S35, the component and editor panel of M26-S34, the contract of M26-S26): the
// `TRIAL_SIGNUP_CTA` section is a 13th module only Ikaro's own tenant may add, configured in BOTH editors
// of the hotsite, and a visitor who sees it reaches `/ikaro-trial`. Not a step of `hotsite-editor.spec.ts`:
// that spec runs as the non-owner tenant and cannot reach the owner-only row. The owner's hotsite is
// shared state, so each journey puts it back.
//
// A tenant that is not the owner sees twelve rows and no CTA row, in either editor.

test.describe.configure({ mode: 'serial' });

const OWNER_ROW = '[data-testid="layout-row"]';
const toggle = (type: string) => `[data-testid="layout-row-toggle-${type}"]`;
const configure = (type: string) =>
  `[data-testid="layout-row-configure"][data-module-type="${type}"]`;
const CTA = 'TRIAL_SIGNUP_CTA';

let restoreHotsite: (() => Promise<void>) | undefined;

// A row's switch is set to ON, not toggled: a click on a switch that is already on would turn the section off.
async function switchRowOn(page: Page, type: string): Promise<void> {
  const row = page.locator(toggle(type));
  if ((await row.getAttribute('aria-checked')) !== 'true') await row.click();
  await expect(row).toHaveAttribute('aria-checked', 'true');
}

test.afterEach(async () => {
  try {
    await restoreHotsite?.();
  } finally {
    restoreHotsite = undefined;
    await closeActorPages();
  }
});

async function ownerPage(browser: Parameters<typeof newActorPage>[0]): Promise<Page> {
  const page = await newActorPage(browser);
  await signInAsOwnerManager(page);
  restoreHotsite = await snapshotOwnerHotsite(page);
  return page;
}

// A visitor opens the public hotsite, sees the saved section and follows its button.
async function visitorFollowsTheCta(
  browser: Parameters<typeof newActorPage>[0],
  copy: { title: string; ctaLabel: string },
): Promise<void> {
  const visitor = await newActorPage(browser);
  await visitor.goto('/ikaro');
  const section = visitor.locator('#trial-signup');
  await expect(section).toContainText(copy.title);
  const button = section.locator('a[href="/ikaro-trial"]');
  await expect(button).toContainText(copy.ctaLabel);
  await button.click();
  await expect(visitor).toHaveURL(/\/ikaro-trial$/);
  await expect(visitor.getByTestId('trial-page')).toBeVisible();
}

test.describe('the TRIAL_SIGNUP_CTA section', () => {
  test('the owner adds it in the visual editor, edits it in the inspector, publishes it, and a visitor follows it', async ({
    browser,
  }) => {
    const page = await ownerPage(browser);
    const copy = { title: 'Experimente o Ikaro grátis', ctaLabel: 'Começar agora' };

    await openVisualEditor(page);
    await expect(page.locator(OWNER_ROW)).toHaveCount(13);

    await test.step('the 13th row is switched on and its panel opens in the inspector', async () => {
      await switchRowOn(page, CTA);
      await page.locator(configure(CTA)).click();
      await expect(page.locator('#trial-signup-cta-title')).toBeVisible();
    });

    await test.step('the title and the button label show in the preview before Apply', async () => {
      await page.locator('#trial-signup-cta-title').fill(copy.title);
      await page.locator('#trial-signup-cta-cta-label').fill(copy.ctaLabel);
      await expect(
        page.getByTestId('hotsite-preview-content').locator('#trial-signup'),
      ).toContainText(copy.title);
      await page.getByTestId('visual-inspector-apply').click();
      await expect(page.getByTestId('visual-structure')).toBeVisible();
    });

    await test.step('publishing saves it', async () => {
      await page.locator('[data-testid="visual-command"][data-command="publish"]').click();
      await expect(page.getByTestId('hotsite-action-success-banner')).toBeVisible();
      const saved = await getHotsiteConfig(page);
      const cta = saved.layout.find((module) => module.type === CTA);
      expect(cta?.enabled).toBe(true);
      expect(cta?.data).toMatchObject(copy);
    });

    await test.step('a visitor sees the section and follows it to the signup', async () => {
      await visitorFollowsTheCta(browser, copy);
    });
  });

  test('the owner configures it in "Editar em detalhes", publishes it, and a visitor follows it', async ({
    browser,
  }) => {
    const page = await ownerPage(browser);
    const copy = { title: 'Teste grátis por 14 dias', ctaLabel: 'Quero testar' };

    await openVisualEditor(page);
    await enterDetailedEditor(page);
    await page.getByRole('tab', { name: 'Layout' }).click();
    await expect(page.locator(OWNER_ROW)).toHaveCount(13);

    await switchRowOn(page, CTA);
    await page.locator(configure(CTA)).click();
    await page.locator('#trial-signup-cta-title').fill(copy.title);
    await page.locator('#trial-signup-cta-cta-label').fill(copy.ctaLabel);
    await page.getByTestId('module-config-apply-desktop').click();
    await page.getByTestId('hotsite-publish-desktop').click();
    await expect(page.getByTestId('hotsite-action-success-banner')).toBeVisible();

    const saved = await getHotsiteConfig(page);
    expect(saved.layout.find((module) => module.type === CTA)?.data).toMatchObject(copy);

    await visitorFollowsTheCta(browser, copy);
  });

  // UC-131 A1: the section belongs to Ikaro's tenant. Another tenant's editors list the twelve ordinary
  // rows and have no row, no toggle and no panel for it.
  test('a tenant that is not the owner sees twelve rows and no signup row, in both editors', async ({
    browser,
  }) => {
    const page = await newActorPage(browser);
    await loginAsStaff(page, 'admin@autospa.com.br', 'autospa-premium');

    await openVisualEditor(page);
    await expect(page.locator(OWNER_ROW)).toHaveCount(12);
    await expect(page.locator(toggle(CTA))).toHaveCount(0);

    await enterDetailedEditor(page);
    await page.getByRole('tab', { name: 'Layout' }).click();
    await expect(page.locator(OWNER_ROW)).toHaveCount(12);
    await expect(page.locator(toggle(CTA))).toHaveCount(0);
  });
});
