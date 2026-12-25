// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { configureAxe } from 'jest-axe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUTTON_SIZES, BUTTON_VARIANTS } from './entries/button.entry';
import { catalogStories } from './stories';

vi.mock('next/navigation', async () => (await import('../shells/navigation-mock')).navigationMock);

// jsdom cannot resolve colour contrast (the browser spec does), and a component shown alone sits
// in no page landmark.
const axe = configureAxe({
  rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
});

const webRoot = join(__dirname, '..', '..');
const stories = catalogStories();

function story(id: string): (typeof stories)[number] {
  const found = stories.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`no story ${id}`);
  return found;
}

const entryModules = import.meta.glob<{ entry: { htmlEquivalent?: string } }>(
  './entries/*.entry.ts',
  { eager: true },
);

// A palette step (`bg-red-50`, `text-gray-900`) or `white`: a primitive draws semantic tokens
// instead (docs/DESIGN_SYSTEM.md § 9. Governance). `black` is left out on purpose: the overlay
// scrim is `bg-black/50`, a dimming layer, not a palette colour.
const PALETTE_CLASS =
  /(?:^|[\s'"`])((?:[a-z-]+:)*(?:bg|text|border|ring|divide|fill|stroke|outline)-(?:(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}|white)\b)/g;

function paletteClasses(source: string): string[] {
  return [...source.matchAll(PALETTE_CLASS)].map((match) => match[1]);
}

// The keys a `cva` variant group declares in `button.tsx`: the names a story must cover.
function cvaKeys(source: string, group: 'variant' | 'size'): string[] {
  const block =
    new RegExp(`\\n\\s{6}${group}: \\{([\\s\\S]*?)\\n\\s{6}\\}`).exec(source)?.[1] ?? '';
  return [...block.matchAll(/^\s{8}'?([a-z-]+)'?:/gm)].map((match) => match[1]);
}

describe('the component catalog', () => {
  afterEach(() => cleanup());

  it('has a story for every example of the four pilot entries', () => {
    expect(stories.length).toBeGreaterThanOrEqual(25);
    expect(new Set(stories.map((story) => story.id)).size).toBe(stories.length);
  });

  it.each(stories.map((story) => [story.id, story] as const))(
    '%s renders and passes axe (colour contrast is checked in the browser)',
    async (_id, story) => {
      const { container } = render(<story.Story />);
      expect(container.ownerDocument.body.textContent?.trim().length).toBeGreaterThan(0);
      expect(await axe(container.ownerDocument.body)).toHaveNoViolations();
    },
  );

  it('has stories for the eight foundation entries, none with a generated folder', () => {
    const foundations = stories.filter((story) => story.id.startsWith('foundations-'));
    const groups = new Set(foundations.map((story) => story.id.split('--')[0]));
    expect([...groups].sort()).toEqual([
      'foundations-colour',
      'foundations-hotsite-colour',
      'foundations-iconography',
      'foundations-layering',
      'foundations-motion',
      'foundations-shape-and-elevation',
      'foundations-spacing-and-layout',
      'foundations-typography',
    ]);
    expect(foundations.filter((story) => story.folder !== undefined)).toEqual([]);
  });

  it('keeps one generated HTML folder per entry, named by the entry', () => {
    const folders = [
      ...new Set(stories.flatMap((story) => (story.folder === undefined ? [] : [story.folder]))),
    ].sort();
    const declared = Object.values(entryModules)
      .flatMap((module) =>
        module.entry.htmlEquivalent === undefined ? [] : [module.entry.htmlEquivalent],
      )
      .sort();
    expect(folders).toEqual(declared);
  });

  describe('Button', () => {
    const source = readFileSync(join(webRoot, 'shared/components/ui/button.tsx'), 'utf8');

    it('lists every variant and size button.tsx declares', () => {
      expect([...BUTTON_VARIANTS].sort()).toEqual(cvaKeys(source, 'variant').sort());
      expect([...BUTTON_SIZES].sort()).toEqual(cvaKeys(source, 'size').sort());
    });

    it('fails a variant that the list does not know (negative control)', () => {
      const withNew = source.replace("link: '", "'brand-new': 'x',\n        link: '");
      expect(cvaKeys(withNew, 'variant')).toContain('brand-new');
    });

    it('renders every variant and every size in its stories', () => {
      const variants = story('components-button--variants');
      const sizes = story('components-button--sizes');
      render(<variants.Story />);
      expect(screen.getAllByRole('button')).toHaveLength(BUTTON_VARIANTS.length);
      cleanup();
      render(<sizes.Story />);
      expect(screen.getAllByRole('button')).toHaveLength(BUTTON_SIZES.length);
    });
  });

  describe('FeedbackMessage', () => {
    it('announces an error as an alert and a success as a status', () => {
      const error = story('components-feedback-message--error');
      const success = story('components-feedback-message--success');
      render(<error.Story />);
      expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível salvar');
      cleanup();
      render(<success.Story />);
      expect(screen.getByRole('status')).toHaveTextContent('Alterações salvas');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  describe('the five pilot primitives', () => {
    const files = ['button', 'feedback-message', 'action-pane', 'dialog', 'alert-dialog'];

    it.each(files)('%s draws no raw palette class', (name) => {
      const source = readFileSync(join(webRoot, `shared/components/ui/${name}.tsx`), 'utf8');
      expect(paletteClasses(source)).toEqual([]);
    });

    it('flags a palette class (negative control)', () => {
      expect(
        paletteClasses("cn('border-red-200 bg-white hover:bg-red-50 bg-black/50 bg-primary')"),
      ).toEqual(['border-red-200', 'bg-white', 'hover:bg-red-50']);
    });
  });
});
