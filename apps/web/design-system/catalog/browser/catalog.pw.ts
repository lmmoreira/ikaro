import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page, expect, test } from '@playwright/test';
import { type IndexEntry, STORIES, VIEWPORTS, openStory } from './catalog-helpers';
import { clippedElements } from './clipped-elements';

// The catalog's real-browser checks (TD78 Story 6): what jsdom cannot see (colour contrast, sizes,
// reflow, forced colors, pointer modes). Every story of the built catalog, at 390 and 1280. The
// checklist these implement is docs/DESIGN_SYSTEM.md § 11. Accessibility.

const FOCUSABLE =
  ':is(a[href], button, input, select, textarea, [tabindex]):not([disabled]):not([tabindex="-1"])';
// A modal dialog hides the page behind it, so its own controls are the ones a user can reach.
const MODAL = '[role="dialog"], [role="alertdialog"]';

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
    // A visually hidden control (the file input behind its dropzone or button label) is clipped to
    // 1 px: the label around it is what draws the indicator.
    const active = document.activeElement as Element;
    const box = active.getBoundingClientRect();
    const shown = box.width <= 1 && box.height <= 1 ? (active.closest('label') ?? active) : active;
    const draws = (element: Element): { outline: boolean; shadow: boolean } => {
      const style = getComputedStyle(element);
      return {
        outline: style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0,
        shadow: style.boxShadow !== 'none',
      };
    };
    // A control inside a box that draws the ring on focus-within (NumberInput) shows it there.
    const box2 = shown.parentElement?.closest(':focus-within:not(body):not(html)') ?? null;
    const own = draws(shown);
    const wrapper = box2 && box2 !== shown ? draws(box2) : own;
    // A list option (Select) shows its focus by the fill the highlighted one has and the others lack.
    const option = shown.getAttribute('role') === 'option';
    const other = option ? document.querySelector('[role="option"]:not([data-highlighted])') : null;
    const filled =
      option && other
        ? getComputedStyle(shown).backgroundColor !== getComputedStyle(other).backgroundColor
        : false;
    return {
      outline: own.outline || wrapper.outline,
      shadow: own.shadow || wrapper.shadow || filled,
    };
  });
}

async function checkAxe(page: Page, id: string): Promise<void> {
  await openStory(page, id);
  // Page-level rules that a component shown alone cannot satisfy.
  const rules = ['landmark-one-main', 'page-has-heading-one', 'region'];
  if (OPEN_OVERLAY_STORIES.has(id)) rules.push('aria-hidden-focus');
  const result = await new AxeBuilder({ page }).disableRules(rules).analyze();
  expect(
    result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`),
  ).toEqual([]);
}

// How many times Tab lands inside the story: a radio group is one stop, however many radios it has.
async function tabStops(page: Page): Promise<number> {
  const controls = await visibleControls(page);
  const radios = new Set<string>();
  let stops = 0;
  for (const control of controls) {
    // A control inside a disabled fieldset matches :not([disabled]) but takes no focus.
    if (await control.evaluate((node) => node.matches(':disabled'))) continue;
    const group = await control.evaluate((node) =>
      node instanceof HTMLInputElement && node.type === 'radio' && node.name !== ''
        ? `${node.form?.id ?? ''}|${node.name}`
        : null,
    );
    if (group === null) stops += 1;
    else if (!radios.has(group)) {
      radios.add(group);
      stops += 1;
    }
  }
  return stops;
}

// Stories that open a modal-style overlay from a trigger in the page: Radix hides the page behind
// it from assistive technology while the trigger stays in the tab sequence, which axe's
// aria-hidden-focus rule reports; the overlay itself (a portal) is still checked.
const OPEN_OVERLAY_STORIES = new Set(['components-select--open']);

async function walkTabOrder(page: Page): Promise<{ top: number; left: number; bottom: number }[]> {
  const count = await tabStops(page);
  const rects: { top: number; left: number; bottom: number }[] = [];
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
        // Page coordinates: Tab scrolls a tall story, and a viewport top would then fall as the
        // focus moves down the page.
        return {
          top: Math.round(box.top + window.scrollY),
          left: Math.round(box.left + window.scrollX),
          bottom: Math.round(box.bottom + window.scrollY),
        };
      }),
    );
  }
  return rects;
}

// A reviewed departure from reading order. The lead photo of a right-hand featured gallery comes first
// in the document (it is the main image) and is drawn on the right by its grid area, so Tab reaches
// it before the photos on its left. The story is expected to keep failing the order check; when a
// change makes it pass, the test fails and this row goes.
const TAB_ORDER_DEVIATIONS: Readonly<Record<string, string>> = {
  'components-gallery-module--featured-right':
    'the lead photo is first in the document, drawn on the right',
};

async function checkTabOrder(page: Page, id: string): Promise<void> {
  await openStory(page, id);
  const rects = await walkTabOrder(page);
  const misordered = rects.filter((rect, i) => {
    const before = rects[i - 1];
    if (!before) return false;
    // Controls whose vertical extents overlap are one row (a chevron centred beside taller day
    // buttons), read left to right; otherwise the lower one must come later.
    const sameRow = rect.top < before.bottom && before.top < rect.bottom;
    return sameRow ? rect.left < before.left : rect.top < before.top;
  });
  // At 390 the gallery stacks, so the order holds; the departure is the two-column desktop layout.
  const wide = (page.viewportSize()?.width ?? 0) >= 768;
  if (id in TAB_ORDER_DEVIATIONS && wide) {
    expect(
      misordered,
      `${id} no longer departs from reading order: delete its deviation`,
    ).not.toEqual([]);
    return;
  }
  expect(misordered, `Tab order against reading order: ${JSON.stringify(rects)}`).toEqual([]);
}

async function checkFocusIndicator(page: Page, id: string): Promise<void> {
  for (const forcedColors of ['none', 'active'] as const) {
    await page.emulateMedia({ forcedColors });
    await openStory(page, id);
    const count = await tabStops(page);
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
      // A link inside a sentence (a URL in a chat message) is the same inline exception; a link that
      // is the whole text of its block (a contact line) is not, and still needs 24 px.
      if (
        element.tagName === 'A' &&
        (element.parentElement?.textContent ?? '').trim() !== (element.textContent ?? '').trim()
      ) {
        continue;
      }
      const own = element.getBoundingClientRect();
      if (own.width === 0 && own.height === 0) continue; // not rendered at this width
      // A control smaller than 24 px (a 16 px checkbox mark, a clipped file input) is measured by
      // the <label> a user taps: clicking it activates the control.
      const label =
        element.closest('label') ??
        (element.id ? document.querySelector(`label[for="${CSS.escape(element.id)}"]`) : null);
      const box =
        (own.width < 24 || own.height < 24) && label ? label.getBoundingClientRect() : own;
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

// A colour property or one of its longhands (`border-bottom-color`).
const isColourProperty = (property: string): boolean =>
  COLOUR_PROPERTIES.has(property) || property.endsWith('-color');

async function checkReducedMotion(page: Page, id: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStory(page, id);
  // The page behind an open overlay takes no pointer, so the overlay's own options are hovered.
  const controls = OPEN_OVERLAY_STORIES.has(id)
    ? await page.getByRole('option').all()
    : await visibleControls(page);
  for (const control of controls) {
    // A clipped control (the file input behind its label) cannot be hovered: its label can.
    const clipped = await control.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return box.width <= 1 && box.height <= 1;
    });
    await (clipped ? control.locator('xpath=ancestor::label[1]') : control).hover();
    const running = await page.evaluate(() =>
      document.getAnimations().map((animation) => ({
        property: (animation as CSSTransition).transitionProperty ?? 'animation',
        duration: Number(animation.effect?.getComputedTiming().duration ?? 0),
      })),
    );
    for (const item of running) {
      expect(isColourProperty(item.property), `animates ${item.property}`).toBe(true);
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
