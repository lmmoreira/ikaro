// @vitest-environment jsdom
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { classesInStylesheet, unresolvedClasses } from '../../css/stylesheet-classes';
import { isBrandedEntry } from '../branded-entries';
import { hardCodedHex, inlineStyleViolations } from './inline-style-rule';
import {
  normaliseIds,
  renderCatalogFiles,
  serialise,
  stripDataDrivenStyles,
} from './render-catalog';

vi.mock(
  'next/navigation',
  async () => (await import('../../shells/navigation-mock')).navigationMock,
);

const OUTPUT_DIRECTORY = join(__dirname, '..', '..', '..', '..', '..', 'design-system', 'catalog');
const STYLESHEET = join(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  '..',
  'design-system',
  'css',
  'prototype.css',
);
// `pnpm design-system:catalog-html` sets this and the spec writes the files; every other run compares.
const WRITE = process.env.DESIGN_SYSTEM_WRITE === '1';

function committedFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? committedFiles(join(directory, entry.name)).map((path) => join(entry.name, path))
      : [entry.name],
  );
}

const entryModules = import.meta.glob<{
  entry: { htmlEquivalent?: string; codePaths: readonly string[] };
}>('../entries/*.entry.ts', { eager: true });

// The drift guard for the catalog's HTML equivalents: the committed files are what the real
// components render now. A component, a token or a story changed without
// `pnpm design-system:catalog-html` fails here.
// Every test renders the whole catalog (about 600 stories), well over the default 10 s.
describe('generated catalog HTML', { timeout: 120_000 }, () => {
  it('equals the committed files (or writes them when DESIGN_SYSTEM_WRITE=1)', () => {
    const files = renderCatalogFiles();
    if (WRITE) {
      for (const file of files) {
        const target = join(OUTPUT_DIRECTORY, file.path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, file.content);
      }
      return;
    }
    for (const file of files) {
      const target = join(OUTPUT_DIRECTORY, file.path);
      expect(
        existsSync(target),
        `${file.path} is missing: run pnpm design-system:catalog-html`,
      ).toBe(true);
      expect(readFileSync(target, 'utf8') === file.content, `${file.path} is stale`).toBe(true);
    }
    expect(committedFiles(OUTPUT_DIRECTORY).sort()).toEqual(files.map((file) => file.path).sort());
  });

  it('ignores a hex in a field value but not a hex anywhere else (negative control)', () => {
    expect(hardCodedHex('<input value="#2563eb" placeholder="#fff">')).toBeUndefined();
    expect(hardCodedHex('<p class="text-[#2563eb]">x</p>')).toBeDefined();
    expect(hardCodedHex('<p>#2563eb</p>')).toBeDefined();
  });

  it('strips a data-driven style only on its own element, and nothing else (negative control)', () => {
    const page = document.createElement('div');
    page.innerHTML = [
      '<button data-testid="color-picker-swatch" style="background-color: red;"></button>',
      '<button data-testid="color-picker-swatch" style="background-color: red; width: 4px;"></button>',
      '<div data-testid="other" style="background-color: red;"></div>',
      '<div role="combobox" aria-haspopup="dialog"><span style="font-family: Lora;">Lora</span></div>',
      '<div role="combobox" aria-haspopup="listbox"><span style="font-family: Lora;">Lora</span></div>',
      '<p style="font-family: Lora;">stray</p>',
      '<label cmdk-label="" style="position: absolute; width: 1px; height: 1px; padding: 0px; margin: -1px; overflow: hidden; clip: rect(0px, 0px, 0px, 0px); white-space: nowrap; border-width: 0px;"></label>',
      '<label cmdk-label="" style="color: red;"></label>',
      '<div role="tablist" style="outline: none;"></div>',
      '<div role="tabpanel" style="animation-duration: 0s;"></div>',
      '<div role="tabpanel" style="outline: none;"></div>',
    ].join('');
    stripDataDrivenStyles(page);
    const styles = [...page.querySelectorAll('[style]')].map((element) => element.outerHTML);
    expect(styles).toEqual([
      '<button data-testid="color-picker-swatch" style="width: 4px;"></button>',
      '<div data-testid="other" style="background-color: red;"></div>',
      '<span style="font-family: Lora;">Lora</span>',
      '<p style="font-family: Lora;">stray</p>',
      '<label cmdk-label="" style="color: red;"></label>',
      '<div role="tabpanel" style="outline: none;"></div>',
    ]);
    expect(page.querySelector('label.sr-only')).not.toBeNull();
  });

  // Three full renders of every story: about 10 s on a CI runner under coverage, so the default
  // 10 s ceiling is the wrong bound for this one test.
  it('is byte-identical on three consecutive runs', { timeout: 60_000 }, () => {
    const runs = [renderCatalogFiles(), renderCatalogFiles(), renderCatalogFiles()];
    expect(runs[1]).toEqual(runs[0]);
    expect(runs[2]).toEqual(runs[0]);
  });

  // A tenant-branded entry is drawn by the tenant's `--ba-*` tokens, so its HTML may carry the inline
  // styles `inline-style-rule.ts` allows; every other entry carries none (a class draws it).
  const brandedFolders = new Set(
    Object.values(entryModules).flatMap(({ entry }) =>
      isBrandedEntry(entry) && entry.htmlEquivalent !== undefined ? [entry.htmlEquivalent] : [],
    ),
  );

  it('has one file per story, none empty, and no hard-coded colour or untokenised style', () => {
    const files = renderCatalogFiles().filter((file) => file.path.endsWith('.html'));
    expect(files.length).toBeGreaterThanOrEqual(25);
    for (const file of files) {
      expect(file.content.trim().length, `${file.path} is empty`).toBeGreaterThan(0);
      if (brandedFolders.has(file.path.split('/')[0] ?? '')) {
        expect(inlineStyleViolations(file.content), `${file.path} has a style`).toEqual([]);
      } else {
        expect(file.content, `${file.path} has a style attribute`).not.toMatch(/\sstyle="/);
      }
      expect(hardCodedHex(file.content), `${file.path} has a hex colour`).toBeUndefined();
    }
  });

  it('treats the 26 branded entries as branded and a SaaS entry as not', () => {
    expect(brandedFolders.size).toBe(26);
    expect(brandedFolders.has('badge')).toBe(false);
  });

  it('generates no HTML for a foundation story, and leaves the component files as they are', () => {
    const paths = renderCatalogFiles().map((file) => file.path);
    expect(
      paths.filter((path) => path.includes('foundation') || path.startsWith('undefined/')),
    ).toEqual([]);
    expect(paths.filter((path) => path.endsWith('.html')).length).toBeGreaterThanOrEqual(25);
    const manifest = JSON.parse(
      readFileSync(join(OUTPUT_DIRECTORY, 'catalog.manifest.json'), 'utf8'),
    ) as { files: string[] };
    expect(manifest.files.filter((path) => path.includes('foundation'))).toEqual([]);
  });

  it('keeps an open dialog with its real title and action buttons', () => {
    const byPath = new Map(renderCatalogFiles().map((file) => [file.path, file.content]));
    const discard = byPath.get('dialog-family/discard-changes.html') ?? '';
    expect(discard).toContain('role="alertdialog"');
    expect(discard).toContain('Descartar alterações?');
    expect(discard).toContain('Continuar editando');
    expect(discard).toContain('>Descartar<');
    const unsaved = byPath.get('dialog-family/unsaved-changes.html') ?? '';
    expect(unsaved).toContain('role="alertdialog"');
    expect(unsaved).toContain('Descartar alterações?');
    expect(unsaved).toContain('Você tem alterações não salvas neste recurso.');
    expect(unsaved).toContain('>Continuar editando<');
    expect(unsaved).toContain('>Descartar alterações<');
    const dialog = byPath.get('dialog-family/dialog-open.html') ?? '';
    expect(dialog).toContain('role="dialog"');
    expect(dialog).toContain('Detalhes da reserva');
  });

  it('defines every class it uses in the compiled prototype stylesheet', () => {
    const known = classesInStylesheet(readFileSync(STYLESHEET, 'utf8'));
    const missing: Record<string, string[]> = {};
    for (const file of renderCatalogFiles().filter((f) => f.path.endsWith('.html'))) {
      const unresolved = unresolvedClasses(file.content, known);
      if (unresolved.length > 0) missing[file.path] = unresolved;
    }
    expect(missing).toEqual({});
  });

  it('keeps the options of the open Select and renders no style attribute for it', () => {
    const open =
      renderCatalogFiles().find((file) => file.path === 'select/open.html')?.content ?? '';
    expect(open).toContain('role="listbox"');
    expect(open.match(/role="option"/g) ?? []).toHaveLength(3);
    expect(open).not.toMatch(/\sstyle="/);
  });

  describe('serialise', () => {
    function capture(markup: string): string {
      const container = document.createElement('div');
      container.innerHTML = markup;
      document.body.append(container);
      const html = serialise(container);
      container.remove();
      return html;
    }

    it('strips the popper layer positioning and Radix pointer-events styles', () => {
      const html = capture(
        '<div data-radix-popper-content-wrapper="" style="position: fixed; transform: translate(0px, 8px); --radix-popper-available-width: 300px;"><div role="listbox" style="pointer-events: auto;"></div></div>',
      );
      expect(html).not.toMatch(/\sstyle=/);
      expect(html).toContain('role="listbox"');
    });

    it('keeps a stray style inside the popper wrapper too', () => {
      const html = capture(
        '<div data-radix-popper-content-wrapper="" style="position: fixed;"><div style="color:red;">x</div></div>',
      );
      expect(html).toMatch(/\sstyle="color:red;"/);
      expect(html).not.toMatch(/position: fixed/);
    });

    it('keeps a style that is not Radix scaffolding, so the generated-HTML check still fails on it', () => {
      const html = capture('<p style="color:red">x</p>');
      expect(html).toMatch(/\sstyle="color:red"/);
    });
  });

  describe('normaliseIds', () => {
    it('renames generated ids in order and keeps references to them in step', () => {
      const html = '<div id="radix-a" aria-labelledby="radix-b"></div><h2 id="radix-b"></h2>';
      expect(normaliseIds(html)).toBe(
        '<div id="ds-id-1" aria-labelledby="ds-id-2"></div><h2 id="ds-id-2"></h2>',
      );
    });

    it('keeps a derived id in step but never rewrites a class that contains an id (negative control)', () => {
      const html =
        '<section id="gallery" aria-describedby="gallery-hint"></section><p id="gallery-hint"></p><div class="gallery-featured-grid"></div>';
      expect(normaliseIds(html)).toBe(
        '<section id="ds-id-1" aria-describedby="ds-id-1-hint"></section><p id="ds-id-1-hint"></p><div class="gallery-featured-grid"></div>',
      );
    });
  });
});
