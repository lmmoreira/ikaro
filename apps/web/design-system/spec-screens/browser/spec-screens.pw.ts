import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const hubOf = (directory: string): string =>
  pathToFileURL(join(__dirname, '../../../../../prototypes', directory, 'index.html')).href;

const TEAM_HUB = hubOf('manager/team');
const CLASS_HUB = hubOf('guest/book-a-class');

const TEAM_SCREENS = [
  '01-team-list.html',
  '02-invite-form.html',
  '02b-invite-error.html',
  '03-deactivate-confirm.html',
  '03b-deactivate-self-error.html',
  '03c-deactivate-lastmanager-error.html',
  '04-staff-detail-edit.html',
];

const CLASS_SCREENS = [
  '01-class-agenda.html',
  '01a-class-agenda-loading.html',
  '01b-class-agenda-empty.html',
  '01c-class-agenda-error.html',
  '02-class-access.html',
  '02a-class-access-invalid.html',
  '02a2-class-access-submitting.html',
  '02f-class-access-sign-in.html',
  '02f2-class-access-members-only.html',
  '02b-verification-sent.html',
  '02b2-class-access-contract.html',
  '02b3-class-access-pay-per-class.html',
  '02b4-pay-per-class-received.html',
  '02b5-pay-per-class-confirmed.html',
  '02b6-contract-confirmed.html',
  '02b7-contract-session-filled.html',
  '02b8-class-access-contract-required.html',
  '02c-guest-verified.html',
  '02c2-guest-pending-approval.html',
  '02d-guest-verification-expired.html',
  '02e-guest-session-filled.html',
  '03-waitlist.html',
  '03b-waitlist-error.html',
  '03c-waitlist-login-required.html',
  '03d-waitlist-filled-session.html',
  '03e-waitlist-confirm.html',
  '03f-waitlist-confirm-pay-per-class.html',
  '03g-waitlist-unavailable.html',
  '03h-waitlist-confirm-filled-session.html',
  '03i-waitlist-confirm-pay-per-class-filled-session.html',
  '03j-waitlist-unavailable-filled-session.html',
  '02b9-pay-per-class-session-filled.html',
];

async function open(page: Page, file: string, hub = TEAM_HUB): Promise<void> {
  await page.goto(hub);
  await page.locator(`a[href="${file}"]`).click();
  await expect(page).toHaveURL(new RegExp(`${file}$`));
}

const JOURNEYS = [
  { hub: TEAM_HUB, screens: TEAM_SCREENS },
  { hub: CLASS_HUB, screens: CLASS_SCREENS },
];

for (const width of [1280, 390]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const { hub, screens } of JOURNEYS) {
      for (const file of screens) {
        test(`${file} opens from the index and passes axe`, async ({ page }) => {
          const errors: string[] = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await open(page, file, hub);
          const results = await new AxeBuilder({ page }).analyze();
          expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
          expect(errors).toEqual([]);
        });
      }
    }
  });
}

// From a screen, clicking a control lands on a page: every branch of the class journey.
const CLASS_BRANCHES: readonly (readonly [string, string, string])[] = [
  ['01-class-agenda.html', '[data-session="s-open"]', '02-class-access.html'],
  ['01-class-agenda.html', '[data-session="s-full"]', '03c-waitlist-login-required.html'],
  ['02-class-access.html', '[data-testid="way-member"]', '02f-class-access-sign-in.html'],
  ['02f-class-access-sign-in.html', '[data-testid="way-guest"]', '02-class-access.html'],
  ['02f-class-access-sign-in.html', '[data-testid="sign-in"]', '02b2-class-access-contract.html'],
  ['02b2-class-access-contract.html', '[data-testid="confirm"]', '02b6-contract-confirmed.html'],
  [
    '02b3-class-access-pay-per-class.html',
    '[data-testid="confirm"]',
    '02b4-pay-per-class-received.html',
  ],
  [
    '02f-class-access-sign-in.html',
    '[data-testid="sign-in-no-contract"]',
    '02b3-class-access-pay-per-class.html',
  ],
  [
    '02b3-class-access-pay-per-class.html',
    '[data-testid="below-threshold"]',
    '02b5-pay-per-class-confirmed.html',
  ],
  ['02-class-access.html', '[data-testid="send-link"]', '02b-verification-sent.html'],
  ['02b-verification-sent.html', '[data-result="confirmed"]', '02c-guest-verified.html'],
  ['02b-verification-sent.html', '[data-result="pending"]', '02c2-guest-pending-approval.html'],
  ['02b-verification-sent.html', '[data-result="expired"]', '02d-guest-verification-expired.html'],
  ['02b-verification-sent.html', '[data-result="filled"]', '02e-guest-session-filled.html'],
  ['02d-guest-verification-expired.html', '[data-testid="back"]', '01-class-agenda.html'],
  [
    '02e-guest-session-filled.html',
    '[data-testid="sign-in"]',
    '03h-waitlist-confirm-filled-session.html',
  ],
  [
    '02b3-class-access-pay-per-class.html',
    '[data-testid="session-filled"]',
    '02b9-pay-per-class-session-filled.html',
  ],
  [
    '02b9-pay-per-class-session-filled.html',
    '[data-testid="join"]',
    '03d-waitlist-filled-session.html',
  ],
  [
    '03h-waitlist-confirm-filled-session.html',
    '[data-testid="join"]',
    '03d-waitlist-filled-session.html',
  ],
  [
    '03h-waitlist-confirm-filled-session.html',
    '[data-testid="without-contract"]',
    '03i-waitlist-confirm-pay-per-class-filled-session.html',
  ],
  [
    '03h-waitlist-confirm-filled-session.html',
    '[data-testid="without-any"]',
    '03j-waitlist-unavailable-filled-session.html',
  ],
  [
    '03i-waitlist-confirm-pay-per-class-filled-session.html',
    '[data-testid="join"]',
    '03d-waitlist-filled-session.html',
  ],
  ['03c-waitlist-login-required.html', '[data-testid="sign-in"]', '03e-waitlist-confirm.html'],
  ['03e-waitlist-confirm.html', '[data-testid="join"]', '03-waitlist.html'],
  [
    '03e-waitlist-confirm.html',
    '[data-testid="without-contract"]',
    '03f-waitlist-confirm-pay-per-class.html',
  ],
  ['03e-waitlist-confirm.html', '[data-testid="without-any"]', '03g-waitlist-unavailable.html'],
  ['03f-waitlist-confirm-pay-per-class.html', '[data-testid="join"]', '03-waitlist.html'],
  [
    '02f-class-access-sign-in.html',
    '[data-testid="members-only"]',
    '02f2-class-access-members-only.html',
  ],
  [
    '02f2-class-access-members-only.html',
    '[data-testid="sign-in-no-contract"]',
    '02b8-class-access-contract-required.html',
  ],
  [
    '02b2-class-access-contract.html',
    '[data-testid="session-filled"]',
    '02b7-contract-session-filled.html',
  ],
  ['02b7-contract-session-filled.html', '[data-testid="join"]', '03d-waitlist-filled-session.html'],
  ['03-waitlist.html', '[data-testid="other-classes"]', '01-class-agenda.html'],
  ['03-waitlist.html', '[data-testid="join-again"]', '03b-waitlist-error.html'],
];

for (const [from, control, to] of CLASS_BRANCHES) {
  test(`${from} ${control} leads to ${to}`, async ({ page }) => {
    await open(page, from, CLASS_HUB);
    await page.locator(control).click();
    await expect(page).toHaveURL(new RegExp(`${to}$`));
  });
}

test('marks the controls of the agenda that are not simulated', async ({ page }) => {
  await open(page, '01-class-agenda.html', CLASS_HUB);
  const unmarked = await page.locator('main button:not([data-ds-not-simulated])').count();
  expect(unmarked).toBe(0);
  expect(await page.locator('main button[data-ds-not-simulated]').count()).toBeGreaterThan(5);
});

// An outline or ghost tenant keeps the resting fill transparent and paints only the hover one.
test('gives the primary button the tenant hover fill', async ({ page }) => {
  await open(page, '02-class-access.html', CLASS_HUB);
  await page.addStyleTag({
    content:
      '* { --ba-btn-bg: transparent !important; --ba-btn-hover-bg: rgb(1, 2, 3) !important; transition: none !important; }',
  });
  const button = page.getByTestId('send-link');
  await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await button.hover();
  await expect(button).toHaveCSS('background-color', 'rgb(1, 2, 3)');
});

test('goes from the list to invite and back, and cancels a deactivation', async ({ page }) => {
  await open(page, '01-team-list.html');
  await page.getByRole('link', { name: '+ Convidar membro' }).first().click();
  await expect(page).toHaveURL(/02-invite-form\.html$/);
  await page.getByTestId('topbar-back-button').click();
  await expect(page).toHaveURL(/01-team-list\.html$/);
  await page.getByRole('link', { name: 'Desativar' }).first().click();
  await expect(page).toHaveURL(/03-deactivate-confirm\.html$/);
  await page.getByRole('button', { name: 'Cancelar' }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/01-team-list\.html$/);
});
