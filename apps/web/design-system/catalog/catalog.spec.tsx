// @vitest-environment jsdom
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { configureAxe } from 'jest-axe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BADGE_SIZES, BADGE_VARIANTS } from './entries/badge.entry';
import { BUTTON_SIZES, BUTTON_VARIANTS } from './entries/button.entry';
import { entry as initialsAvatarEntry } from './entries/initials-avatar.entry';
import { AVATAR_TONES } from '@/shared/components/ui/initials-avatar';
import type { CatalogEntry } from './catalog-entry';
import { setPathname } from '../shells/navigation-mock';
import { catalogStories } from './stories';
import { CUSTOM_PRESETS } from './branding';
import {
  ENGINE_PALETTE_CLASS,
  SAAS_TOKEN_CLASS,
  isBrandedEntry,
  isHotsiteOnlyFile,
} from './branded-entries';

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

const entryModules = import.meta.glob<{
  entry: { htmlEquivalent?: string; codePaths: readonly string[] };
}>('./entries/*.entry.ts', { eager: true });

// A palette step (`bg-red-50`, `text-gray-900`) or `white`: a primitive draws semantic tokens
// instead (docs/DESIGN_SYSTEM.md § 9. Governance). `black` is left out on purpose: the overlay
// scrim is `bg-black/50`, a dimming layer, not a palette colour.
const PALETTE_CLASS =
  /(?:^|[\s'"`])((?:[^\s'"`:]+:)*(?:bg|text|border(?:-[trblxyse])?|ring|divide|fill|stroke|outline)-(?:(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}|white)\b)/g;

function paletteClasses(source: string): string[] {
  return [...source.matchAll(PALETTE_CLASS)].map((match) => match[1]);
}

// The keys a `cva` variant group declares in `button.tsx`: the names a story must cover.
function cvaKeys(source: string, group: 'variant' | 'size'): string[] {
  const block =
    new RegExp(`\\n\\s{6}${group}: \\{([\\s\\S]*?)\\n\\s{6}\\}`).exec(source)?.[1] ?? '';
  return [...block.matchAll(/^\s{8}'?([a-z-]+)'?:/gm)].map((match) => match[1]);
}

const DISPLAY_FILES = [
  'badge',
  'card',
  'section-card',
  'notice',
  'empty-state',
  'avatar',
  'initials-avatar',
  'list-card',
  'labeled-section',
  'section-label',
  'page-header',
  'filter-chip',
  'choice-card',
  'drag-handle',
  'floating-create-button',
  'week-day-row',
];

const NAVIGATION_FILES = [
  'tabs',
  'pagination',
  'popover',
  'command',
  'calendar',
  'time-picker',
  'pill-select',
  'pill-multi-select',
  'color-picker',
  'font-picker',
  'form-action-pane',
];

// Resolves once the page has stopped changing for a moment: a pattern story's data arrives through
// stubbed requests after the first paint, with no signal of its own to wait on.
function untilQuiet(root: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => restart());
    let quiet: ReturnType<typeof setTimeout>;
    const limit = setTimeout(finish, 5000);
    function finish(): void {
      clearTimeout(quiet);
      clearTimeout(limit);
      observer.disconnect();
      resolve();
    }
    function restart(): void {
      clearTimeout(quiet);
      quiet = setTimeout(finish, 200);
    }
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    restart();
  });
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
      // A pattern state is reached by a play, and a list state once its stubbed data has arrived:
      // axe checks the state the story names, not the first render.
      const named = story.play !== undefined || story.id.startsWith('patterns-');
      if (named) setPathname(story.pathname ?? '/');
      const { container } = render(<story.Story />);
      if (story.play !== undefined) await story.play(container);
      if (named) await untilQuiet(container.ownerDocument.body);
      expect(container.ownerDocument.body.textContent?.trim().length).toBeGreaterThan(0);
      expect(await axe(container.ownerDocument.body)).toHaveNoViolations();
    },
    // An axe pass over a whole page story is real work whose cost follows the runner: a shared CI
    // runner running the full suite needed more than the suite-wide 10 s for a few pattern stories.
    30_000,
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

  it('has stories for the five shell entries, none with a generated folder', () => {
    const shells = stories.filter((story) => story.id.startsWith('shells-'));
    const groups = new Set(shells.map((story) => story.id.split('--')[0]));
    expect([...groups].sort()).toEqual([
      'shells-customer-account',
      'shells-dashboard',
      'shells-hotsite',
      'shells-nav-link',
      'shells-skip-link',
    ]);
    expect(shells.filter((story) => story.folder !== undefined)).toEqual([]);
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

  describe('the tenant-branded entries', () => {
    const branded = Object.entries(entryModules).filter(([, module]) =>
      isBrandedEntry(module.entry),
    );
    const folderOf = (entryFile: string): string =>
      entryModules[entryFile]?.entry.htmlEquivalent ?? '';
    const presetIds = CUSTOM_PRESETS.map((preset) =>
      preset.name
        .toLowerCase()
        .replaceAll(/[^a-z0-9]+/g, '-')
        .replaceAll(/^-|-$/g, ''),
    );

    it('has the 10 primitives, the 14 hotsite pieces and the 2 picker looks', () => {
      expect(
        branded.map(([file]) => file.replace('./entries/', '').replace('.entry.ts', '')).sort(),
      ).toEqual(
        [
          'about-module',
          'availability-carousel-hotsite',
          'booking-cta-module',
          'brand-card',
          'branded-button',
          'branded-capacity-bar',
          'branded-choice-chip',
          'branded-feedback-message',
          'branded-field-feedback',
          'branded-input',
          'branded-muted-text',
          'branded-panel',
          'branded-select',
          'branded-textarea',
          'chatbot',
          'contact-module',
          'content-block-module',
          'footer',
          'gallery-module',
          'hero-module',
          'hotsite-auth-bar',
          'lead-form-module',
          'service-list-module',
          'slot-picker-hotsite',
          'testimonials-module',
          'trial-signup-cta-module',
        ].sort(),
      );
    });

    it.each(branded.map(([file]) => [file] as const))(
      '%s shows the default branding and each custom branding, and only the default has HTML',
      (file) => {
        const folder = folderOf(file);
        const own = stories.filter((candidate) =>
          candidate.id.startsWith(`components-${folder}--`),
        );
        const customs = own.filter((candidate) =>
          presetIds.some((preset) => candidate.id.endsWith(`--${preset}`)),
        );
        expect(customs.map((candidate) => candidate.id.split('--')[1]).sort()).toEqual(
          [...presetIds].sort(),
        );
        expect(customs.filter((candidate) => candidate.folder !== undefined)).toEqual([]);
        expect(own.length - customs.length).toBeGreaterThanOrEqual(1);
      },
    );

    it('has no dashboard token class in the stories of any branded entry', () => {
      for (const [file] of branded) {
        const source = readFileSync(
          join(__dirname, file.replace('.entry.ts', '.stories.tsx')),
          'utf8',
        );
        expect(source.match(SAAS_TOKEN_CLASS)?.[0], `${file} stories`).toBeUndefined();
      }
    });

    it('reads no Tailwind palette colour in the code of a branded entry', () => {
      const files = new Set(
        branded.flatMap(([, module]) => module.entry.codePaths).filter(isHotsiteOnlyFile),
      );
      expect(files.size).toBeGreaterThan(20);
      for (const path of files) {
        const source = readFileSync(
          join(__dirname, '..', '..', path.replace('apps/web/', '')),
          'utf8',
        );
        expect(source.match(ENGINE_PALETTE_CLASS)?.[0], path).toBeUndefined();
      }
    });

    it('catches a palette colour, with or without an opacity, and lets a written-out colour through (negative control)', () => {
      expect('text-white').toMatch(ENGINE_PALETTE_CLASS);
      expect('bg-black/50').toMatch(ENGINE_PALETTE_CLASS);
      expect('hover:bg-amber-50').toMatch(ENGINE_PALETTE_CLASS);
      expect('border-red-600').toMatch(ENGINE_PALETTE_CLASS);
      expect('text-[oklch(100%_0_0)]').not.toMatch(ENGINE_PALETTE_CLASS);
      expect('bg-[var(--ba-primary)]').not.toMatch(ENGINE_PALETTE_CLASS);
      expect('whitespace-nowrap text-whitesmoke').not.toMatch(ENGINE_PALETTE_CLASS);
    });

    it('catches a dashboard token class and lets a tenant token and a layout class through (negative control)', () => {
      expect('<div className="bg-primary">').toMatch(SAAS_TOKEN_CLASS);
      expect('<div className="text-muted-foreground">').toMatch(SAAS_TOKEN_CLASS);
      expect('<div className="border-border">').toMatch(SAAS_TOKEN_CLASS);
      expect('<div className="font-sans">').toMatch(SAAS_TOKEN_CLASS);
      expect(
        '<div className="grid max-w-sm gap-4 text-sm font-medium text-[var(--ba-text)]">',
      ).not.toMatch(SAAS_TOKEN_CLASS);
    });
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

  describe('the pilot and form-control primitives', () => {
    const files = [
      'button',
      'feedback-message',
      'action-pane',
      'dialog',
      'alert-dialog',
      'input',
      'textarea',
      'native-select',
      'select',
      'checkbox',
      'checkbox-field',
      'radio',
      'radio-field',
      'switch-field',
      'number-input',
      'label',
      'field-feedback',
      'file-input',
      'file-dropzone',
      // The display primitives (Story 8): every one of them, none draws a raw palette class.
      ...DISPLAY_FILES,
      // The navigation, overlay and picker primitives (Story 9): every one of them.
      ...NAVIGATION_FILES,
    ];

    it.each(files)('%s draws no raw palette class', (name) => {
      const source = readFileSync(join(webRoot, `shared/components/ui/${name}.tsx`), 'utf8');
      expect(paletteClasses(source)).toEqual([]);
    });

    it('flags a palette class (negative control)', () => {
      expect(
        paletteClasses("cn('border-red-200 bg-white hover:bg-red-50 bg-black/50 bg-primary')"),
      ).toEqual(['border-red-200', 'bg-white', 'hover:bg-red-50']);
    });

    it('sees a palette class behind a bracketed variant or on one side (negative control)', () => {
      expect(
        paletteClasses(
          "cn('aria-[invalid=true]:bg-red-50 [&>svg]:text-gray-500 data-[state=checked]:bg-white border-t-gray-200')",
        ),
      ).toEqual([
        'aria-[invalid=true]:bg-red-50',
        '[&>svg]:text-gray-500',
        'data-[state=checked]:bg-white',
        'border-t-gray-200',
      ]);
    });
  });

  describe('the form controls (TD78 Story 7)', () => {
    const FORM_CONTROLS: Record<string, readonly string[]> = {
      'components-input': ['default', 'filled', 'invalid', 'disabled'],
      'components-textarea': ['default', 'filled', 'invalid', 'disabled'],
      'components-native-select': ['default', 'selected', 'invalid', 'disabled'],
      'components-select': ['default', 'selected', 'open', 'invalid', 'disabled'],
      'components-checkbox': ['unchecked', 'checked', 'disabled'],
      'components-checkbox-field': ['inline', 'with-hint', 'menu', 'disabled', 'sr-only-label'],
      'components-radio': ['group', 'disabled'],
      'components-radio-field': [
        'group',
        'with-hint-and-trailing',
        'menu',
        'disabled',
        'sr-only-label',
      ],
      'components-switch-field': ['off', 'on', 'with-hint', 'disabled'],
      'components-number-input': ['suffix', 'prefix', 'invalid', 'disabled'],
      'components-label': ['default'],
      'components-field-feedback': ['message'],
      'components-file-input': ['as-button-label'],
      'components-file-dropzone': ['empty', 'with-hint', 'with-preview', 'invalid', 'disabled'],
    };

    it.each(Object.entries(FORM_CONTROLS))(
      '%s has a story for each state it names',
      (group, names) => {
        const ids = stories.map((candidate) => candidate.id);
        for (const name of names) expect(ids, `${group}--${name}`).toContain(`${group}--${name}`);
      },
    );

    it('covers each of the twelve controls and both row components in an entry', () => {
      const covered = new Set(
        Object.values(
          import.meta.glob<{ entry: { codePaths: readonly string[] } }>('./entries/*.entry.ts', {
            eager: true,
          }),
        ).flatMap((module) => module.entry.codePaths),
      );
      for (const name of [
        'input',
        'textarea',
        'native-select',
        'select',
        'checkbox',
        'checkbox-field',
        'radio',
        'radio-field',
        'switch-field',
        'number-input',
        'label',
        'field-feedback',
        'file-input',
        'file-dropzone',
      ]) {
        expect(covered, name).toContain(`apps/web/shared/components/ui/${name}.tsx`);
      }
    });

    it('lists every unitPosition number-input.tsx declares, and fails one it does not know', () => {
      const source = readFileSync(join(webRoot, 'shared/components/ui/number-input.tsx'), 'utf8');
      const declared = /unitPosition\?: ((?:'[a-z]+'(?: \| )?)+)/.exec(source)?.[1] ?? '';
      const positions = [...declared.matchAll(/'([a-z]+)'/g)].map((match) => match[1]).sort();
      expect(positions).toEqual(['prefix', 'suffix']);
      const stories = catalogStories().map((candidate) => candidate.id);
      for (const position of positions)
        expect(stories).toContain(`components-number-input--${position}`);
      const withNew = source.replace("'prefix' | 'suffix'", "'prefix' | 'suffix' | 'inside'");
      expect([
        ...(/unitPosition\?: ((?:'[a-z]+'(?: \| )?)+)/.exec(withNew)?.[1] ?? '').matchAll(
          /'([a-z]+)'/g,
        ),
      ]).toHaveLength(3);
    });

    it('renders the open Select as a listbox with its options', () => {
      const open = story('components-select--open');
      render(<open.Story />);
      expect(screen.getByRole('listbox')).toBeInTheDocument();
      expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
        'Segunda',
        'Terça',
        'Sábado',
      ]);
    });

    it('renders a number input without any inline style, in both unit positions', () => {
      for (const id of ['components-number-input--suffix', 'components-number-input--prefix']) {
        const numberStory = story(id);
        const { container } = render(<numberStory.Story />);
        expect(container.querySelector('[style]')).toBeNull();
        cleanup();
      }
    });
  });

  describe('the display primitives (TD78 Story 8)', () => {
    const DISPLAY: Record<string, readonly string[]> = {
      'components-badge': ['solid', 'tones', 'soft-chips', 'sizes'],
      'components-card': ['plain', 'with-header'],
      'components-section-card': ['default', 'compact'],
      'components-notice': ['variants', 'title-only', 'body-only'],
      'components-empty-state': ['with-action', 'without-action'],
      'components-avatar': ['fallback', 'sizes'],
      'components-initials-avatar': ['tones', 'no-name', 'long-name'],
      'components-list-card': [
        'with-header',
        'without-header',
        'loading',
        'empty',
        'empty-with-icon-body-and-action',
        'unordered-rows',
      ],
      'components-labeled-section': ['default'],
      'components-section-label': ['tones', 'elements'],
      'components-page-header': ['title-only', 'eyebrow-and-description', 'with-actions'],
      'components-filter-chip': ['row', 'disabled'],
      'components-choice-card': ['group', 'disabled'],
      'components-drag-handle': ['default', 'disabled'],
      'components-floating-create-button': ['default'],
      'components-week-day-row': ['open', 'closed', 'with-copy-action', 'twelve-hour'],
    };

    it.each(Object.entries(DISPLAY))('%s has a story for each state it names', (group, names) => {
      const ids = stories.map((candidate) => candidate.id);
      for (const name of names) expect(ids, `${group}--${name}`).toContain(`${group}--${name}`);
    });

    it('covers each of the sixteen primitives in an entry', () => {
      const covered = new Set(
        Object.values(entryModules).flatMap(
          (module) => (module as unknown as { entry: { codePaths: string[] } }).entry.codePaths,
        ),
      );
      for (const name of DISPLAY_FILES) {
        expect(covered, name).toContain(`apps/web/shared/components/ui/${name}.tsx`);
      }
    });

    describe('Badge', () => {
      const source = readFileSync(join(webRoot, 'shared/components/ui/badge.tsx'), 'utf8');

      it('lists every variant and size badge.tsx declares', () => {
        expect([...BADGE_VARIANTS].sort()).toEqual(cvaKeys(source, 'variant').sort());
        expect([...BADGE_SIZES].sort()).toEqual(cvaKeys(source, 'size').filter(Boolean).sort());
      });

      it('fails a variant the list does not know (negative control)', () => {
        const withNew = source.replace("neutral: '", "'brand-new': 'x',\n        neutral: '");
        expect(cvaKeys(withNew, 'variant')).toContain('brand-new');
      });

      it('renders every variant in its stories', () => {
        const names = ['solid', 'tones', 'soft-chips'].map((name) =>
          story(`components-badge--${name}`),
        );
        const rendered = names.map((candidate) => {
          const { container } = render(<candidate.Story />);
          const count = container.querySelectorAll('.rounded-full').length;
          cleanup();
          return count;
        });
        expect(rendered.reduce((sum, count) => sum + count, 0)).toBe(BADGE_VARIANTS.length);
      });
    });

    // A tone the component declares and the entry does not list (or the reverse) is a stale entry.
    const toneDrift = (declared: readonly string[], listed: readonly string[]): string[] => [
      ...declared.filter((tone) => !listed.includes(tone)).map((tone) => `missing: ${tone}`),
      ...listed.filter((tone) => !declared.includes(tone)).map((tone) => `unknown: ${tone}`),
    ];

    it('lists exactly the tones InitialsAvatar declares, and draws one avatar for each', () => {
      const declared = Object.keys(AVATAR_TONES);
      const listed = initialsAvatarEntry.states.filter(
        (state) => state !== 'no name' && state !== 'long name',
      );
      expect(toneDrift(declared, listed)).toEqual([]);

      const tones = story('components-initials-avatar--tones');
      const { container } = render(<tones.Story />);
      expect(container.querySelectorAll('[data-slot="initials-avatar"]')).toHaveLength(
        declared.length,
      );
    });

    it('reports a renamed or added tone (negative control)', () => {
      const declared = Object.keys(AVATAR_TONES);
      const renamed = declared.map((tone) => (tone === 'rose' ? 'pink' : tone));
      expect(toneDrift(renamed, declared)).toEqual(['missing: pink', 'unknown: rose']);
      expect(toneDrift([...declared, 'teal'], declared)).toEqual(['missing: teal']);
    });

    it('closes the week-day row: the pickers go and the checkbox stays a 24 px row', () => {
      const closed = story('components-week-day-row--closed');
      const { container } = render(<closed.Story />);
      expect(screen.getByRole('checkbox', { name: /Fechado — Domingo/ })).toBeChecked();
      expect(container.querySelector('label.min-h-6')).not.toBeNull();
      for (const picker of screen.getAllByRole('combobox')) expect(picker).toBeDisabled();
    });
  });

  describe('navigation, overlays and pickers (TD78 Story 9)', () => {
    const STATES: Record<string, readonly string[]> = {
      'components-tabs': ['underline', 'segmented', 'disabled-trigger'],
      'components-pagination': [
        'first-page',
        'middle-with-ellipses',
        'last-page',
        'as-buttons',
        'single-page',
      ],
      'components-popover': ['closed', 'open'],
      'components-command': ['items', 'filtered', 'empty'],
      'components-calendar': ['single', 'range', 'disabled-days'],
      'components-time-picker': ['twenty-four-hours', 'twelve-hours', 'disabled'],
      'components-pill-select': ['default', 'disabled-option', 'selected-and-disabled', 'invalid'],
      'components-pill-multi-select': ['none', 'some', 'selected-and-disabled', 'invalid'],
      'components-color-picker': ['valid', 'invalid-hex', 'empty', 'open'],
      'components-font-picker': ['closed', 'open'],
      'components-form-action-pane': [
        'default',
        'submitting',
        'with-error-feedback',
        'with-unsaved-changes-guard',
      ],
      'components-availability-carousel': [
        'days',
        'selected',
        'fully-booked',
        'loading',
        'load-error',
      ],
      'components-slot-picker': [
        'slots',
        'selected',
        'within-notice-dot',
        'empty',
        'loading',
        'load-error',
      ],
    };

    it.each(Object.entries(STATES))('%s has a story for each state it names', (group, names) => {
      const ids = stories.map((candidate) => candidate.id);
      for (const name of names) expect(ids, `${group}--${name}`).toContain(`${group}--${name}`);
    });

    it('covers each of the eleven components and both picker views in an entry', () => {
      const covered = new Set(
        Object.values(
          import.meta.glob<{ entry: { codePaths: readonly string[] } }>('./entries/*.entry.ts', {
            eager: true,
          }),
        ).flatMap((module) => module.entry.codePaths),
      );
      for (const name of NAVIGATION_FILES) {
        expect(covered, name).toContain(`apps/web/shared/components/ui/${name}.tsx`);
      }
      expect(covered).toContain(
        'apps/web/features/booking/components/public/AvailabilityCarouselView.tsx',
      );
      expect(covered).toContain('apps/web/features/booking/components/public/SlotPickerView.tsx');
    });

    it('shows the open popover, font list and colour picker with their content', () => {
      const popover = story('components-popover--open');
      render(<popover.Story />);
      expect(screen.getByText(/Escolha o tipo de agendamento/)).toBeInTheDocument();
      cleanup();
      const font = story('components-font-picker--open');
      render(<font.Story />);
      expect(screen.getAllByTestId('font-picker-option')).toHaveLength(3);
      cleanup();
      const colour = story('components-color-picker--open');
      const { baseElement } = render(<colour.Story />);
      expect(baseElement.querySelector('.react-colorful')).not.toBeNull();
    });

    it('filters the command list and shows the empty message', () => {
      const filtered = story('components-command--filtered');
      render(<filtered.Story />);
      expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
        'Lavagem simples',
        'Lavagem completa',
      ]);
      cleanup();
      const empty = story('components-command--empty');
      render(<empty.Story />);
      expect(screen.getByText('Nenhum serviço encontrado.')).toBeInTheDocument();
    });

    it('pins the calendar to a fixed month so the HTML never follows the clock', () => {
      const single = story('components-calendar--single');
      const { container } = render(<single.Story />);
      expect(screen.getByRole('grid', { name: /2026/ })).toBeInTheDocument();
      expect(container.querySelector('[data-day="2026-01-15"]')).not.toBeNull();
      expect(container.querySelector('[data-day="2026-01-31"]')).not.toBeNull();
    });

    it('renders a single page as nothing but its note', () => {
      const single = story('components-pagination--single-page');
      render(<single.Story />);
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
      expect(screen.getByText(/Uma única página/)).toBeInTheDocument();
    });
  });

  describe('the one invalid look', () => {
    // A target that cannot carry aria-invalid keeps the class; every other import is a field that
    // sets aria-invalid and passes nothing else.
    const REVIEWED_IMPORTS = new Set([
      'shared/components/ui/field-feedback.tsx',
      'shared/components/ui/file-dropzone.tsx',
      'features/billing/components/operator/OperatorDateField.tsx',
      'features/booking/components/recurring/NewRecurringScheduleDateField.tsx',
      'features/booking/components/dashboard/bookings/new-booking/NewBookingServiceCard.tsx',
    ]);

    function importsOfInvalidClass(root: string, directory = ''): string[] {
      const found: string[] = [];
      for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
        const relative = directory === '' ? entry.name : `${directory}/${entry.name}`;
        if (entry.isDirectory()) {
          if (['node_modules', '.next', 'e2e', 'storybook-static'].includes(entry.name)) continue;
          found.push(...importsOfInvalidClass(root, relative));
        } else if (/\.(?:ts|tsx)$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name)) {
          const source = readFileSync(join(root, relative), 'utf8');
          if (/\bFIELD_INVALID_CLASS\b/.test(source)) found.push(relative);
        }
      }
      return found;
    }

    it('lets only a target that cannot carry aria-invalid import FIELD_INVALID_CLASS', () => {
      const offenders = ['app', 'features', 'shared', 'shells'].flatMap((folder) =>
        importsOfInvalidClass(webRoot, folder).filter((file) => !REVIEWED_IMPORTS.has(file)),
      );
      expect(offenders).toEqual([]);
    });
  });
});

describe('the patterns (TD78 Story 11)', () => {
  afterEach(() => {
    cleanup();
    setPathname('/');
  });

  const patternEntries = import.meta.glob<{ entry: CatalogEntry }>('./entries/pattern-*.entry.ts', {
    eager: true,
  });
  const allEntries = import.meta.glob<{ entry: CatalogEntry }>('./entries/*.entry.ts', {
    eager: true,
  });
  const entryNames = new Set(Object.values(allEntries).map((module) => module.entry.name));

  // Each state an entry names and the story that shows it. A value with `--` is the story of
  // another pattern, which this entry reuses by name.
  const STATE_STORIES: Record<string, Record<string, string>> = {
    'pattern-list-screen': {
      populated: 'populated',
      loading: 'loading',
      empty: 'empty',
      'filtered empty': 'filtered-empty',
      'fetch error': 'fetch-error',
      'paged (links)': 'paged',
      'zero submissions ever (with action)': 'zero-submissions-ever',
      'no match for the search (with action)': 'no-match-for-the-search',
    },
    'pattern-form-screen': {
      pristine: 'create-pristine',
      dirty: 'create-dirty',
      'validation error': 'create-validation-error',
      submitting: 'create-submitting',
      'server error': 'create-server-error',
      'saved (settings, in place)': 'settings-saved',
      'partial failure (settings saved, rename failed)': 'settings-partial-failure',
      'discard confirmation': 'patterns-confirmation--discard-changes-dialog',
    },
    'pattern-detail-screen': {
      pending: 'pending',
      approved: 'approved',
      'opened from a list (returnTo)': 'opened-from-a-list',
      'edit pristine': 'edit-in-place',
    },
    'pattern-confirmation': {
      asking: 'confirmation-page',
      submitting: 'confirmation-submitting',
      'server error': 'confirmation-server-error',
      'dialog open': 'discard-changes-dialog',
    },
    'pattern-screen-states': {
      loading: 'loading',
      empty: 'empty',
      'filtered empty': 'filtered-empty',
      'fetch error': 'fetch-error',
      'validation error': 'validation-error',
      submitting: 'submitting',
      'server error': 'server-error',
      'saved (success)': 'saved',
      'partial success': 'partial-success',
    },
  };

  // Stories that show a variant of a state an entry already names, not a state of their own.
  const EXTRA_STORIES: Record<string, readonly string[]> = {
    'pattern-form-screen': [
      'settings-clean',
      'settings-dirty',
      'settings-submitting',
      'settings-error',
    ],
    'pattern-confirmation': ['staff-confirmation-page'],
  };

  const patternStories = stories.filter((candidate) => candidate.id.startsWith('patterns-'));

  async function show(id: string): Promise<HTMLElement> {
    const found = story(id);
    setPathname(found.pathname ?? '/');
    const { container } = render(<found.Story />);
    if (found.play !== undefined) await found.play(container);
    return container;
  }

  it('has a story for every state each pattern entry names, and none the entry does not', () => {
    for (const [file, module] of Object.entries(patternEntries)) {
      const key = file.replace('./entries/', '').replace('.entry.ts', '');
      const group = `patterns-${key.replace('pattern-', '')}`;
      const map = STATE_STORIES[key];
      expect(Object.keys(map).sort(), key).toEqual([...module.entry.states].sort());
      for (const storyName of Object.values(map)) {
        const id = storyName.includes('--') ? storyName : `${group}--${storyName}`;
        expect(
          stories.some((candidate) => candidate.id === id),
          id,
        ).toBe(true);
      }
      const ownStories = patternStories.filter((candidate) =>
        candidate.id.startsWith(`${group}--`),
      );
      const named = Object.values(map).filter((name) => !name.includes('--'));
      expect(ownStories.map((candidate) => candidate.id.split('--')[1]).sort(), key).toEqual(
        [...named, ...(EXTRA_STORIES[key] ?? [])].sort(),
      );
    }
  });

  it('generates no HTML for a pattern, and every pattern entry carries a built sibling that exists', () => {
    expect(patternStories.length).toBeGreaterThan(30);
    expect(patternStories.filter((candidate) => candidate.folder !== undefined)).toEqual([]);
    for (const [, module] of Object.entries(patternEntries)) {
      expect(module.entry.pattern).toBeDefined();
      for (const name of module.entry.pattern?.composes ?? []) {
        expect(entryNames.has(name), `${module.entry.name} composes ${name}`).toBe(true);
      }
    }
  });

  describe('the list screen', () => {
    it('renders the real ResourceListPage with its filters inside the card header', async () => {
      await show('patterns-list-screen--populated');

      expect(await screen.findByText('Camila Duarte')).toBeInTheDocument();
      const card = screen.getByTestId('resource-list-card');
      const header = card.querySelector('[data-slot="list-card-header"]');
      expect(header).not.toBeNull();
      expect(header).toContainElement(screen.getByTestId('resource-status-filters'));
      expect(header).not.toContainElement(screen.getByText('Camila Duarte'));
      expect(card.previousElementSibling).toBeNull();
    });

    it('shows the skeleton while loading, the empty look when empty and an alert with retry on a failed load', async () => {
      await show('patterns-list-screen--loading');
      expect(screen.getByTestId('resource-list-skeleton')).toHaveAttribute('aria-busy', 'true');
      cleanup();

      await show('patterns-list-screen--empty');
      expect(await screen.findByTestId('resource-list-empty')).toHaveTextContent(
        'Nenhum recurso encontrado.',
      );
      cleanup();

      await show('patterns-list-screen--fetch-error');
      const error = await screen.findByTestId('resource-list-error');
      expect(error).toHaveAttribute('role', 'alert');
      expect(within(error).getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
    });

    it('keeps the filters and shows the empty look when a filter matches nothing', async () => {
      await show('patterns-list-screen--filtered-empty');

      expect(await screen.findByTestId('resource-list-empty')).toBeInTheDocument();
      expect(screen.getByTestId('resource-status-filters')).toBeInTheDocument();
      expect(screen.queryByText('Camila Duarte')).not.toBeInTheDocument();
    });

    it('pages a server list with links and names the action of each empty state', async () => {
      await show('patterns-list-screen--paged');
      expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('2');
      cleanup();

      await show('patterns-list-screen--zero-submissions-ever');
      expect(screen.getByRole('link', { name: 'Configurar o Lead Form' })).toBeInTheDocument();
      cleanup();

      await show('patterns-list-screen--no-match-for-the-search');
      expect(within(screen.getByTestId('leads-no-results')).getByRole('link')).toBeInTheDocument();
    });
  });

  // These render a whole settings page and drive it: 5 to 8 s on a CI runner, and past the suite-wide
  // 10 s on a slow one.
  describe('the form screen', { timeout: 30_000 }, () => {
    it('leaves through Cancelar to the list and resets a settings form in place with Descartar alterações', async () => {
      await show('patterns-form-screen--create-pristine');
      const [cancel] = screen.getAllByRole('link', { name: 'Cancelar' });
      expect(cancel).toHaveAttribute('href', '/dashboard/resources');
      cleanup();

      await show('patterns-form-screen--settings-clean');
      expect(screen.getByTestId('settings-discard-desktop')).toBeDisabled();
      expect(screen.getByTestId('settings-discard-desktop')).toHaveTextContent(
        'Descartar alterações',
      );
      cleanup();

      await show('patterns-form-screen--settings-dirty');
      expect(screen.getByTestId('settings-discard-desktop')).toBeEnabled();
    });

    it('marks the invalid field and keeps the message under it', async () => {
      await show('patterns-form-screen--create-validation-error');

      const input = await screen.findByTestId('resource-identity-name-input');
      await waitFor(() => expect(input).toHaveAttribute('aria-invalid', 'true'));
    });

    it('disables the primary button while submitting and puts a server error in the pane', async () => {
      await show('patterns-form-screen--create-submitting');
      await waitFor(() =>
        expect(screen.getByTestId('resource-create-save-desktop')).toBeDisabled(),
      );
      cleanup();

      await show('patterns-form-screen--create-server-error');
      const pane = await screen.findByTestId('action-pane-desktop');
      expect(await within(pane).findByRole('alert')).toBeInTheDocument();
    });

    it('shows a saved settings form as a status message in the pane', async () => {
      await show('patterns-form-screen--settings-saved');
      const pane = screen.getByTestId('action-pane-desktop');
      expect(within(pane).getByRole('status')).toHaveTextContent('Configurações salvas!');
    });

    it('says in the pane that the settings were saved and the rename was not, and keeps the typed name marked', async () => {
      await show('patterns-form-screen--settings-partial-failure');
      const pane = screen.getByTestId('action-pane-desktop');
      expect(await within(pane).findByRole('alert')).toHaveTextContent(
        'As configurações foram salvas, mas não foi possível renomear o estabelecimento: Estabelecimento não encontrado.',
      );
      const name = screen.getByLabelText('Nome do estabelecimento *');
      expect(name).toHaveValue('Lava Rápido Norte');
      expect(name).toHaveAttribute('aria-invalid', 'true');
    });

    it('never submits a settings pane natively inside the catalog frame', async () => {
      await show('patterns-form-screen--settings-dirty');
      const form = screen.getByTestId('action-pane-desktop').closest('form');
      expect(fireEvent.submit(form as HTMLFormElement)).toBe(false);
    });
  });

  describe('the detail screen', () => {
    it('writes the status badge and the back arrow into the real topbar, and carries returnTo', async () => {
      await show('patterns-detail-screen--pending');
      expect(await screen.findByTestId('topbar-back-button')).toHaveAttribute(
        'href',
        '/dashboard/bookings',
      );
      expect(await screen.findByText('Pendente')).toBeInTheDocument();
      cleanup();

      await show('patterns-detail-screen--opened-from-a-list');
      await waitFor(() =>
        expect(screen.getByTestId('topbar-back-button')).toHaveAttribute(
          'href',
          '/dashboard/schedule',
        ),
      );
    });
  });

  describe('the confirmation', () => {
    it('names the action on the primary button, disables it while it runs and shows a failure in the pane', async () => {
      await show('patterns-confirmation--confirmation-submitting');
      await waitFor(() =>
        expect(screen.getByTestId('resource-deactivate-confirm-desktop')).toBeDisabled(),
      );
      cleanup();

      await show('patterns-confirmation--confirmation-server-error');
      const pane = await screen.findByTestId('action-pane-desktop');
      expect(await within(pane).findByRole('alert')).toBeInTheDocument();
    });

    it('asks before a dirty form is left, with the shared labels', async () => {
      await show('patterns-confirmation--discard-changes-dialog');

      const dialog = await screen.findByRole('alertdialog');
      expect(within(dialog).getByRole('button', { name: /descartar/i })).toBeInTheDocument();
    });
  });

  describe('the screen states', () => {
    it('says how much of a partial success worked', async () => {
      await show('patterns-screen-states--partial-success');

      expect(screen.getByTestId('recurring-outcome-approved-partial')).toBeInTheDocument();
    });
  });
});
