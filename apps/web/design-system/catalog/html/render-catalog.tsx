import { cleanup, render } from '@testing-library/react';
import { catalogStories } from '../stories';

export interface CatalogHtmlFile {
  /** Path below the repository's top-level `design-system/catalog/` folder. */
  readonly path: string;
  readonly content: string;
}

// React and Radix generate ids (`aria-labelledby`, `aria-controls`) from a counter that keeps
// growing across renders, so the same story would serialise differently on a second run. The ids
// are renamed in order of appearance.
export function normaliseIds(html: string): string {
  const names = new Map<string, string>();
  for (const [, id] of html.matchAll(/\sid="([^"]+)"/g)) {
    if (!names.has(id)) names.set(id, `ds-id-${names.size + 1}`);
  }
  let result = html;
  for (const [id, name] of names) result = result.split(id).join(name);
  return result;
}

// The inline properties Radix's popper and select layers set on the nodes of an open list. A
// declaration list is read by splitting, not by one pattern, so a long style cannot backtrack.
const RADIX_LAYER_PROPERTIES = new Set([
  'position',
  'left',
  'top',
  'transform',
  'min-width',
  'z-index',
  'will-change',
  'pointer-events',
  'flex',
  'display',
  'flex-direction',
  'overflow',
  'box-sizing',
  'max-height',
  'outline',
  'animation',
]);

function declarationNames(style: string): string[] {
  return style
    .split(';')
    .map((declaration) => declaration.trim())
    .filter((declaration) => declaration !== '')
    .map((declaration) => declaration.slice(0, declaration.indexOf(':')).trim());
}

function isRadixScaffoldingStyle(style: string): boolean {
  const names = declarationNames(style);
  return (
    names.length > 0 &&
    names.every((name) => name.startsWith('--radix-') || RADIX_LAYER_PROPERTIES.has(name))
  );
}

// The modal layer's own `pointer-events` on the page behind it, while it is open.
function isPointerEventsStyle(style: string): boolean {
  const declarations = style
    .split(';')
    .map((declaration) => declaration.trim())
    .filter((declaration) => declaration !== '');
  return (
    declarations.length === 1 &&
    ['pointer-events: none', 'pointer-events: auto'].includes(declarations[0] ?? '')
  );
}

// What the real component renders for one story: the container's markup plus every node a portal
// added to <body> (an open dialog). The attributes the modal layer sets on the page behind it are
// left out, they describe the moment of capture, not the component.
export function serialise(container: HTMLElement): string {
  // Works on a copy: React still owns the live nodes and removes them again on cleanup.
  const copy = document.createElement('div');
  copy.append(container.cloneNode(true));
  for (const node of document.body.children) {
    if (node !== container) copy.append(node.cloneNode(true));
  }
  // A story's own frame (layout padding, filler text) is for the gallery, not part of the component.
  for (const filler of copy.querySelectorAll('[data-catalog-filler]')) filler.remove();
  for (const frame of copy.querySelectorAll('[data-catalog-frame]')) {
    frame.replaceWith(...Array.from(frame.childNodes));
  }
  // Radix's focus guards are scaffolding of the live page; they carry inline styles of their own.
  for (const guard of copy.querySelectorAll('[data-radix-focus-guard]')) guard.remove();
  // The popper layer positions an open list (`position: fixed`, a transform, `--radix-*` variables)
  // and Radix sets `pointer-events` on parts it manages: both describe the moment and the place of
  // the capture, not the component, so only these styles are removed. Any other `style` stays and
  // fails the generated-HTML spec.
  for (const wrapper of copy.querySelectorAll('[data-radix-popper-content-wrapper]')) {
    wrapper.removeAttribute('style');
    for (const inner of wrapper.querySelectorAll('[style]')) {
      if (isRadixScaffoldingStyle(inner.getAttribute('style') ?? '')) {
        inner.removeAttribute('style');
      }
    }
  }
  for (const managed of copy.querySelectorAll('[style]')) {
    if (isPointerEventsStyle(managed.getAttribute('style') ?? '')) {
      managed.removeAttribute('style');
    }
  }
  // The container itself is the test renderer's wrapper, not part of the component.
  const parts = [
    ...(copy.firstElementChild?.childNodes ?? []),
    ...Array.from(copy.children).slice(1),
  ]
    .map((node) => (node instanceof Element ? node.outerHTML : (node.textContent ?? '')))
    .filter((part) => part !== '');
  return (
    normaliseIds(parts.join('\n'))
      // The modal layer sets this on its overlay and content while it is open; it is behaviour.
      .replace(/\sstyle="pointer-events: auto;"/g, '')
      .replace(/\sdata-aria-hidden="true"/g, '')
      .replace(/\saria-hidden="true"(?=[^>]*data-aria-hidden)/g, '')
  );
}

export function renderCatalogFiles(): CatalogHtmlFile[] {
  const files: CatalogHtmlFile[] = [];
  for (const story of catalogStories()) {
    // A foundation story has no HTML equivalent (the entry omits `htmlEquivalent`).
    if (story.folder === undefined) continue;
    const { container } = render(<story.Story />);
    files.push({
      path: `${story.folder}/${story.file}.html`,
      content: `${serialise(container)}\n`,
    });
    cleanup();
  }
  const manifest = {
    note: 'Generated by `pnpm design-system:catalog-html` from the real components. Do not edit.',
    files: files.map((file) => file.path),
  };
  files.push({ path: 'catalog.manifest.json', content: `${JSON.stringify(manifest, null, 2)}\n` });
  return files;
}
