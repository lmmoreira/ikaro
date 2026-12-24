import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page, expect, test } from '@playwright/test';
import { clippedElements } from './clipped-elements';

// The catalog's real-browser checks (TD78 Story 6): what jsdom cannot see (colour contrast, sizes,
// reflow, forced colors, pointer modes). Every story of the built catalog, at 390 and 1280. The
// checklist these implement is docs/DESIGN_SYSTEM.md § 11. Accessibility.

interface IndexEntry {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly name: string;
}

const index = JSON.parse(
  readFileSync(join(__dirname, '..', '..', '..', 'storybook-static', 'index.json'), 'utf8'),
) as { entries: Record<string, IndexEntry> };
const STORIES = Object.values(index.entries).filter((entry) => entry.type === 'story');

const VIEWPORTS = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1280, height: 800 },
} as const;

const FOCUSABLE =
  ':is(a[href], button, input, select, textarea, [tabindex]):not([disabled]):not([tabindex="-1"])';
// A modal dialog hides the page behind it, so its own controls are the ones a user can reach.
const MODAL = '[role="dialog"], [role="alertdialog"]';

async function openStory(page: Page, id: string): Promise<void> {
  await page.goto(`/iframe.html?id=${id}&viewMode=story`);
  await page.locator(`#storybook-root > *, ${MODAL}`).first().waitFor({ state: 'visible' });
  await page.evaluate(() => document.fonts.ready);
}

async function reachable(page: Page): Promise<Locator> {
  const modal = page.locator(MODAL);
  return (await modal.count()) > 0 ? modal.first().locator(FOCUSABLE) : page.locator(FOCUSABLE);
}

async function visibleControls(page: Page): Promise<Locator[]> {
  const all = await (await reachable(page)).all();
  const visible: Locator[] = [];
  for (const control of all) if (await control.isVisible()) visible.push(control);
  return visible;
}

// Whether the focused element draws something a user can see: an outline or a box-shadow.
async function focusIndicator(page: Page): Promise<{ outline: boolean; shadow: boolean }> {
  return page.evaluate(() => {
    const style = getComputedStyle(document.activeElement as Element);
    return {
      outline: style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0,
      shadow: style.boxShadow !== 'none',
    };
  });
}

async function checkAxe(page: Page, id: string): Promise<void> {
  await openStory(page, id);
  const result = await new AxeBuilder({ page })
    // Page-level rules that a component shown alone cannot satisfy.
    .disableRules(['landmark-one-main', 'page-has-heading-one', 'region'])
    .analyze();
  expect(
    result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`),
  ).toEqual([]);
}

async function walkTabOrder(page: Page): Promise<{ top: number; left: number }[]> {
  const count = (await visibleControls(page)).length;
  const rects: { top: number; left: number }[] = [];
  // A modal puts focus on its first control itself, so the walk starts from that control.
  const startsFocused = await page.evaluate(
    (modal) => document.querySelector(modal)?.contains(document.activeElement) ?? false,
    MODAL,
  );
  for (let step = 0; step < count; step += 1) {
    if (!(startsFocused && step === 0)) await page.keyboard.press('Tab');
    rects.push(
      await page.evaluate(() => {
        const box = (document.activeElement as Element).getBoundingClientRect();
        return { top: Math.round(box.top), left: Math.round(box.left) };
      }),
    );
  }
  return rects;
}

async function checkTabOrder(page: Page, id: string): Promise<void> {
  await openStory(page, id);
  const rects = await walkTabOrder(page);
  const misordered = rects.filter((rect, i) => {
    const before = rects[i - 1];
    if (!before) return false;
    return Math.abs(rect.top - before.top) <= 4 ? rect.left < before.left : rect.top < before.top;
  });
  expect(misordered, `Tab order against reading order: ${JSON.stringify(rects)}`).toEqual([]);
}

async function checkFocusIndicator(page: Page, id: string): Promise<void> {
  for (const forcedColors of ['none', 'active'] as const) {
    await page.emulateMedia({ forcedColors });
    await openStory(page, id);
    const count = (await visibleControls(page)).length;
    for (let step = 0; step < count; step += 1) {
      await page.keyboard.press('Tab');
      const indicator = await focusIndicator(page);
      const label = await page.evaluate(() =>
        (document.activeElement as HTMLElement).outerHTML.slice(0, 80),
      );
      expect(indicator.outline || indicator.shadow, `${forcedColors}: ${label}`).toBe(true);
      // Forced colors removes a box-shadow, so only an outline survives it.
      if (forcedColors === 'active') expect(indicator.outline, label).toBe(true);
    }
  }
}

async function checkTargetSize(page: Page, id: string): Promise<void> {
  await openStory(page, id);
  const small = await page.evaluate((selector) => {
    const found: string[] = [];
    for (const element of document.querySelectorAll(selector)) {
      if (element.closest('[data-catalog-inline]')) continue; // inline text action, exempt in 2.5.8
      const box = element.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue; // not rendered at this width
      if (box.width < 24 || box.height < 24) {
        found.push(
          `${element.outerHTML.slice(0, 60)} ${Math.round(box.width)}x${Math.round(box.height)}`,
        );
      }
    }
    return found;
  }, FOCUSABLE);
  expect(small).toEqual([]);
}

const COLOUR_PROPERTIES = new Set([
  'color',
  'background-color',
  'border-color',
  'outline-color',
  'text-decoration-color',
  'fill',
  'stroke',
  'box-shadow',
]);

async function checkReducedMotion(page: Page, id: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStory(page, id);
  for (const control of await visibleControls(page)) {
    await control.hover();
    const running = await page.evaluate(() =>
      document.getAnimations().map((animation) => ({
        property: (animation as CSSTransition).transitionProperty ?? 'animation',
        duration: Number(animation.effect?.getComputedTiming().duration ?? 0),
      })),
    );
    for (const item of running) {
      expect(COLOUR_PROPERTIES.has(item.property), `animates ${item.property}`).toBe(true);
      expect(item.duration).toBeLessThanOrEqual(200);
    }
  }
}

function registerStoryChecks(story: IndexEntry): void {
  test.describe(story.id, () => {
    test('axe, including colour contrast, finds no violation', ({ page }) =>
      checkAxe(page, story.id));
    test('Tab visits the controls in reading order', ({ page }) => checkTabOrder(page, story.id));
    test('a focused control shows a focus indicator, also in forced colors', ({ page }) =>
      checkFocusIndicator(page, story.id));
    test('every enabled control is at least 24 by 24 CSS px (2.5.8)', ({ page }) =>
      checkTargetSize(page, story.id));
    test('with reduced motion only brief colour changes run', ({ page }) =>
      checkReducedMotion(page, story.id));
  });
}

for (const [viewportName, size] of Object.entries(VIEWPORTS)) {
  test.describe(`every story at ${viewportName} (${size.width}px)`, () => {
    test.use({ viewport: size });
    for (const story of STORIES) registerStoryChecks(story);
  });
}

for (const [label, size] of [
  ['400% zoom (320 CSS px)', { width: 320, height: 256 }],
  ['200% zoom (640 CSS px)', { width: 640, height: 512 }],
] as const) {
  test.describe(`reflow at ${label}`, () => {
    test.use({ viewport: size });
    for (const story of STORIES) {
      test(`${story.id} does not scroll sideways or clip content`, async ({ page }) => {
        await openStory(page, story.id);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
        expect(await clippedElements(page)).toEqual([]);
      });
    }
  });
}

test.describe('the clipped-content check', () => {
  test.use({ viewport: { width: 320, height: 256 } });

  test('flags a box that hides what overflows it and an element drawn outside the viewport', async ({
    page,
  }) => {
    await page.setContent(
      `<div style="overflow:hidden;width:100px"><p style="width:400px;white-space:nowrap">cut off text</p></div>
       <p style="position:absolute;left:600px">off screen</p>`,
    );
    const found = await clippedElements(page);
    expect(found.some((line) => line.startsWith('hides overflow'))).toBe(true);
    expect(found.some((line) => line.startsWith('outside the viewport'))).toBe(true);
  });

  test('passes an ellipsis truncation and content that fits', async ({ page }) => {
    await page.setContent(
      `<p style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;width:100px">a very long label that is truncated on purpose</p>
       <p>fits</p>`,
    );
    expect(await clippedElements(page)).toEqual([]);
  });
});

test.describe('ActionPane draws the desktop aside or the mobile bar, never both', () => {
  const panes = STORIES.filter((story) => story.title === 'Components/Action pane');
  for (const story of panes) {
    test(`${story.id} at 1280`, async ({ page }) => {
      await page.setViewportSize(VIEWPORTS.desktop);
      await openStory(page, story.id);
      await expect(page.getByTestId('action-pane-desktop')).toBeVisible();
      await expect(page.getByTestId('action-pane-mobile')).toBeHidden();
    });
    test(`${story.id} at 390`, async ({ page }) => {
      await page.setViewportSize(VIEWPORTS.mobile);
      await openStory(page, story.id);
      await expect(page.getByTestId('action-pane-mobile')).toBeVisible();
      await expect(page.getByTestId('action-pane-desktop')).toBeHidden();
    });
  }
});

test.describe('a dialog moves focus in and gives it back to its opener', () => {
  test.use({ viewport: VIEWPORTS.desktop });
  const OPENERS: Record<string, string> = {
    'components-dialog-family--dialog-from-trigger': 'Abrir detalhes',
    'components-dialog-family--dialog-from-state': 'Abrir detalhes',
    'components-dialog-family--alert-dialog-from-trigger': 'Cancelar reserva',
    'components-dialog-family--shell-navigation-guard': 'Ir para Configurações',
  };

  for (const [id, openerName] of Object.entries(OPENERS)) {
    for (const closeWith of ['Escape', 'the cancel button'] as const) {
      test(`${id}: closed with ${closeWith}`, async ({ page }) => {
        await openStory(page, id);
        const opener = page.getByRole('button', { name: openerName, exact: true });
        await opener.focus();
        await page.keyboard.press('Enter');
        const dialog = page.locator(MODAL).first();
        await expect(dialog).toBeVisible();
        expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);

        // Focus stays inside while the dialog is open.
        for (let step = 0; step < 6; step += 1) {
          await page.keyboard.press('Tab');
          expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
        }

        if (closeWith === 'Escape') {
          await page.keyboard.press('Escape');
        } else {
          await dialog
            .getByRole('button', { name: /^(Fechar|Voltar|Continuar editando)$/ })
            .first()
            .focus();
          await page.keyboard.press('Enter');
        }
        await expect(dialog).toBeHidden();
        await expect(opener).toBeFocused();
      });
    }
  }
});

test.describe('hover changes a button only where a pointer can hover', () => {
  const storyId = 'components-button--default';
  const background = (page: Page): Promise<string> =>
    page.getByRole('button').evaluate((node) => getComputedStyle(node).backgroundColor);

  test('a mouse hover changes the background', async ({ page }) => {
    await openStory(page, storyId);
    const rest = await background(page);
    await page.getByRole('button').hover();
    await page.waitForTimeout(250);
    expect(await background(page)).not.toBe(rest);
  });

  test.describe('on a touch screen', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: VIEWPORTS.mobile });
    test('a tap leaves no hover colour behind', async ({ page }) => {
      await openStory(page, storyId);
      expect(await page.evaluate(() => matchMedia('(hover: hover)').matches)).toBe(false);
      const rest = await background(page);
      await page.getByRole('button').tap();
      await page.waitForTimeout(250);
      expect(await background(page)).toBe(rest);
    });
  });
});
