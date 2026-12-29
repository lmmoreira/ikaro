import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { STORIES, VIEWPORTS, openStory } from './catalog-helpers';

// The real-browser checks of the shells (TD78 Story 12) that jsdom cannot see: the breakpoint each
// piece of chrome appears at, the skip link, the page-level accessibility rules the generic check
// switches off for a component shown alone, and the "Mais" sheet's modal behaviour. The generic
// per-story checks (axe, tab order, focus indicator, target size, reflow) run for every shell story
// too, in catalog.pw.ts.

// What the stories' fixtures call the person signed in and the tenant (`shell-frames.tsx`, `harness.tsx`).
const USER_NAME = 'Camila Duarte';
const TENANT_NAME = 'Lava Rápido';

const SHELL_STORIES = STORIES.filter((story) => story.title.startsWith('Shells/'));
// The two shells that wrap a page and so have the page's own landmarks to check. The hotsite frame
// and the two small pieces are shown around sample content, not as a page.
const PAGE_SHELLS = SHELL_STORIES.filter((story) =>
  ['Shells/Dashboard', 'Shells/Customer account'].includes(story.title),
);

async function visible(page: Page, selector: string): Promise<boolean> {
  return page.locator(selector).first().isVisible();
}

async function onTop(link: Locator): Promise<boolean> {
  return link.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return hit === node || node.contains(hit);
  });
}

async function focusIsIn(page: Page, selector: string): Promise<boolean> {
  return page.evaluate(
    (within) => document.querySelector(within)?.contains(document.activeElement) ?? false,
    selector,
  );
}

test('the catalog has the five shell entries and their stories', () => {
  const titles = new Set(SHELL_STORIES.map((story) => story.title));
  expect([...titles].sort((a, b) => a.localeCompare(b))).toEqual([
    'Shells/Customer account',
    'Shells/Dashboard',
    'Shells/Hotsite',
    'Shells/Nav link',
    'Shells/Skip link',
  ]);
});

test.describe('a shell page has its landmarks, one heading outline and no page-level violation', () => {
  for (const viewport of ['mobile', 'desktop'] as const) {
    test.describe(viewport, () => {
      test.use({ viewport: VIEWPORTS[viewport] });
      for (const story of PAGE_SHELLS) {
        test(`${story.id}`, async ({ page }) => {
          await openStory(page, story.id);
          // Storybook's own error display sits before the story in the document and carries links, so
          // axe would take one of those for the page's first link and not recognise the skip link. In
          // the app the skip link is the first link; the scaffolding is removed to look at that page.
          await page.evaluate(() =>
            document.querySelectorAll('.sb-wrapper').forEach((node) => node.remove()),
          );
          // The page-level rules (one main, content inside landmarks, a level-one heading) are the ones
          // catalog.pw.ts switches off; a shell is the page, so they hold here. Colour contrast is
          // checked once, by the generic check.
          const result = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
          expect(
            result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`),
          ).toEqual([]);
          await expect(page.locator('main')).toHaveCount(1);
        });
      }
    });
  }
});

test.describe('the chrome appears at its breakpoint: mobile (390)', () => {
  test.use({ viewport: VIEWPORTS.mobile });

  test('the dashboard has a bottom bar, the topbar avatar and "Mais", and no sidebar or identity footer', async ({
    page,
  }) => {
    await openStory(page, 'shells-dashboard--manager');
    expect(await visible(page, 'aside')).toBe(false);
    await expect(page.locator('aside').getByText(USER_NAME)).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'Navegação rápida' })).toBeVisible();
    await expect(page.getByTestId('topbar-avatar')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mais opções' })).toBeVisible();
  });

  test('a drill-down page has no bottom bar and a back arrow', async ({ page }) => {
    await openStory(page, 'shells-dashboard--drill-down');
    await expect(page.getByRole('navigation', { name: 'Navegação rápida' })).toHaveCount(0);
    await expect(page.getByTestId('topbar-back-button')).toBeVisible();
  });

  test('the floating create button is above the bottom bar', async ({ page }) => {
    await openStory(page, 'shells-dashboard--with-floating-create-button');
    const button = await page.getByRole('link', { name: 'Novo recurso' }).boundingBox();
    const bar = await page.getByRole('navigation', { name: 'Navegação rápida' }).boundingBox();
    expect(button).not.toBeNull();
    expect(bar).not.toBeNull();
    expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThanOrEqual(bar?.y ?? 0);
  });

  test('the customer account has a bottom bar on a tab and none on a drill-down', async ({
    page,
  }) => {
    await openStory(page, 'shells-customer-account--bookings');
    await expect(page.getByRole('navigation', { name: 'customer-bottom-nav' })).toBeVisible();
    await openStory(page, 'shells-customer-account--drill-down');
    await expect(page.getByRole('navigation', { name: 'customer-bottom-nav' })).toHaveCount(0);
  });
});

test.describe('the chrome appears at its breakpoint: desktop (1280)', () => {
  test.use({ viewport: VIEWPORTS.desktop });

  test('the dashboard has a sidebar with its identity footer, and no bottom bar, topbar avatar or "Mais"', async ({
    page,
  }) => {
    await openStory(page, 'shells-dashboard--manager');
    await expect(page.locator('aside')).toBeVisible();
    await expect(page.locator('aside').getByText(USER_NAME)).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Navegação rápida' })).toBeHidden();
    await expect(page.getByTestId('topbar-avatar')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Mais opções' })).toBeHidden();
  });

  test('the floating create button is hidden', async ({ page }) => {
    await openStory(page, 'shells-dashboard--with-floating-create-button');
    await expect(page.getByRole('link', { name: 'Novo recurso' })).toBeHidden();
  });

  test('the customer account has tabs and its brand, and no bottom bar', async ({ page }) => {
    await openStory(page, 'shells-customer-account--home');
    await expect(page.getByRole('navigation', { name: 'customer-tabs' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'customer-bottom-nav' })).toBeHidden();
    await expect(page.locator('header').getByText(TENANT_NAME, { exact: true })).toBeVisible();
  });
});

for (const viewport of ['mobile', 'desktop'] as const) {
  test.describe(`the week navigation at ${viewport}`, () => {
    test.use({ viewport: VIEWPORTS[viewport] });

    test('shows its month row', async ({ page }) => {
      await openStory(page, 'shells-dashboard--with-week-nav');
      const label = page.getByTestId('week-nav-label');
      await expect(label).toBeVisible();
      await expect(label).toHaveText(/\S/);
    });
  });
}

const SKIP_STORIES = ['shells-dashboard--manager', 'shells-customer-account--home'];

for (const viewport of ['mobile', 'desktop'] as const) {
  test.describe(`the skip link at ${viewport}`, () => {
    test.use({ viewport: VIEWPORTS[viewport] });

    for (const id of SKIP_STORIES) {
      test(`${id}: the first Tab shows it above the topbar, Enter moves focus into main, the next Tab continues inside, and it hides again`, async ({
        page,
      }) => {
        await openStory(page, id);
        const link = page.getByRole('link', { name: 'Pular para o conteúdo' });
        // Hidden until focused: it is clipped to a pixel, not removed (a screen reader still has it).
        expect((await link.boundingBox())?.width ?? 0).toBeLessThanOrEqual(1);
        await page.keyboard.press('Tab');
        await expect(link).toBeFocused();
        const box = await link.boundingBox();
        expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
        // It is drawn above the sticky topbar, never under it (WCAG 2.4.11).
        expect(await onTop(link)).toBe(true);
        await page.keyboard.press('Enter');
        await expect(page.locator('main')).toBeFocused();
        await page.keyboard.press('Tab');
        expect(await focusIsIn(page, 'main')).toBe(true);
        expect((await link.boundingBox())?.width ?? 0).toBeLessThanOrEqual(1);
      });
    }
  });
}

test.describe('the customer account swaps its bar for tabs at 1024', () => {
  test('at 1024 it draws the tabs and no bottom bar', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await openStory(page, 'shells-customer-account--home');
    await expect(page.getByRole('navigation', { name: 'customer-tabs' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'customer-bottom-nav' })).toBeHidden();
  });

  test('at 1023 it draws the bottom bar and no tabs', async ({ page }) => {
    await page.setViewportSize({ width: 1023, height: 800 });
    await openStory(page, 'shells-customer-account--home');
    await expect(page.getByRole('navigation', { name: 'customer-bottom-nav' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'customer-tabs' })).toBeHidden();
  });
});

test.describe('the skip link story', () => {
  test.use({ viewport: VIEWPORTS.desktop });

  test('shows it when focused', async ({ page }) => {
    await openStory(page, 'shells-skip-link--focused');
    const link = page.getByRole('link', { name: 'Pular para o conteúdo' });
    // `openStory` puts the keyboard back at the top of the page after the story's play, as a user
    // arriving would be, so the first Tab is what shows the link.
    await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    expect((await link.boundingBox())?.width ?? 0).toBeGreaterThan(40);
  });
});

async function openMoreSheetStory(page: Page): Promise<void> {
  await openStory(page, 'shells-dashboard--manager');
  await page.getByRole('button', { name: 'Mais opções' }).click();
  await expect(page.getByTestId('more-sheet-panel')).toBeVisible();
}

test.describe('the "Mais" sheet is a modal dialog', () => {
  test.use({ viewport: VIEWPORTS.mobile });

  test('it opens as a dialog with a name and focus inside', async ({ page }) => {
    await openMoreSheetStory(page);
    const panel = page.getByRole('dialog', { name: 'Mais opções de navegação' });
    await expect(panel).toBeVisible();
    expect(await panel.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  });

  test('Escape closes it and focus returns to the button that opened it', async ({ page }) => {
    await openMoreSheetStory(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('more-sheet-panel')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Mais opções' })).toBeFocused();
  });

  test('a click on the scrim closes it', async ({ page }) => {
    await openMoreSheetStory(page);
    await page.getByTestId('more-sheet-overlay').click({ position: { x: 20, y: 20 } });
    await expect(page.getByTestId('more-sheet-panel')).toHaveCount(0);
  });

  test('Tab and Shift+Tab stay inside it while open', async ({ page }) => {
    await openMoreSheetStory(page);
    for (let step = 0; step < 24; step += 1) {
      await page.keyboard.press(step < 12 ? 'Tab' : 'Shift+Tab');
      const inside = await page.evaluate(() =>
        document
          .querySelector('[data-testid="more-sheet-panel"]')
          ?.contains(document.activeElement),
      );
      expect(inside).toBe(true);
    }
  });
});

// What the panel's computed animation is right after a close, while it is still leaving. The node is
// taken before the close and read one frame later: Radix keeps it mounted for the animation.
async function animationAfter(
  page: Page,
  panel: Locator,
  close: () => Promise<void>,
): Promise<string> {
  const handle = await panel.elementHandle();
  await close();
  return page.evaluate(async (node) => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return node ? getComputedStyle(node as Element).animationName : 'detached';
  }, handle);
}

async function openMoreSheet(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Mais opções' }).click();
}

async function openBookingSheet(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Recusar solicitação' }).click();
}

const SHEETS = [
  {
    name: 'the "Mais" sheet',
    story: 'shells-dashboard--manager',
    open: openMoreSheet,
    panel: (page: Page) => page.getByTestId('more-sheet-panel'),
  },
  {
    name: 'a booking action sheet',
    story: 'components-dialog-family--booking-action-sheet-from-state',
    open: openBookingSheet,
    panel: (page: Page) => page.getByRole('dialog', { name: 'Recusar solicitação' }),
  },
] as const;

for (const sheet of SHEETS) {
  test.describe(`${sheet.name} animates in and out, and not under reduced motion`, () => {
    test.use({ viewport: VIEWPORTS.mobile });

    test('it slides in, slides out when closed, and is then gone', async ({ page }) => {
      await openStory(page, sheet.story);
      await sheet.open(page);
      const panel = sheet.panel(page);
      await expect(panel).toBeVisible();
      expect(await panel.evaluate((node) => getComputedStyle(node).animationName)).toBe('sheet-in');
      expect(await animationAfter(page, panel, () => page.keyboard.press('Escape'))).toBe(
        'sheet-out',
      );
      await expect(panel).toHaveCount(0);
    });

    test('under reduced motion it neither slides in nor out, and closes at once', async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openStory(page, sheet.story);
      await sheet.open(page);
      const panel = sheet.panel(page);
      await expect(panel).toBeVisible();
      expect(await panel.evaluate((node) => getComputedStyle(node).animationName)).toBe('none');
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0, { timeout: 500 });
    });
  });
}
