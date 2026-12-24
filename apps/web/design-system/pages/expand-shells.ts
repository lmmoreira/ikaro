// Expands the shell directives of a static prototype page in place, so a page carries no hand-pasted
// shell markup. The author writes the directive and the page content; the generated chrome comes from
// `design-system/shells/`:
//
//   <!-- ds:include dashboard role=manager route=/dashboard/bookings -->
//   page content
//   <!-- /ds:include -->
//
// After expansion the region holds the generated chrome around the content, each part between its own
// markers, and expanding again replaces only the chrome (the content is read back between its markers
// and written back byte for byte), so the script is safe to re-run:
//
//   <!-- ds:include dashboard role=manager route=/dashboard/bookings -->
//   <!-- ds:chrome -->…opening chrome…<!-- /ds:chrome -->
//   <!-- ds:content -->
//   page content
//   <!-- /ds:content -->
//   <!-- ds:chrome -->…closing chrome…<!-- /ds:chrome -->
//   <!-- /ds:include -->
//
// A fragment (the hotsite header and footer) has no content: its region is replaced by the chrome.

export const SLOT_MARKER = '<!-- ds:slot -->';

const OPEN = /<!-- ds:include ([^>]*?) -->/g;
const CLOSE = '<!-- /ds:include -->';
const CHROME_OPEN = '<!-- ds:chrome -->';
const CHROME_CLOSE = '<!-- /ds:chrome -->';
const CONTENT_OPEN = '<!-- ds:content -->';
const CONTENT_CLOSE = '<!-- /ds:content -->';

export interface ShellManifestVariant {
  readonly file: string;
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly slot: boolean;
}

export interface ShellCatalog {
  readonly variants: readonly ShellManifestVariant[];
  /** The text of a variant's file, as `shells.manifest.json` names it. */
  readonly read: (file: string) => string;
}

function parseDirective(text: string): { name: string; attrs: Record<string, string> } {
  const [name, ...pairs] = text.trim().split(/\s+/);
  const attrs: Record<string, string> = {};
  for (const pair of pairs) {
    const at = pair.indexOf('=');
    if (at <= 0) throw new Error(`ds:include ${text}: "${pair}" is not key=value`);
    attrs[pair.slice(0, at)] = pair.slice(at + 1);
  }
  return { name, attrs };
}

function describe(variant: Pick<ShellManifestVariant, 'name' | 'attrs'>): string {
  const attrs = Object.entries(variant.attrs).map(([key, value]) => `${key}=${value}`);
  return [variant.name, ...attrs].join(' ');
}

function sameAttrs(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

function findVariant(
  catalog: ShellCatalog,
  directive: { name: string; attrs: Record<string, string> },
): ShellManifestVariant {
  const found = catalog.variants.find(
    (variant) => variant.name === directive.name && sameAttrs(variant.attrs, directive.attrs),
  );
  if (found) return found;
  const sameName = catalog.variants.filter((variant) => variant.name === directive.name);
  const known = (sameName.length > 0 ? sameName : catalog.variants).map(describe).join('\n  ');
  throw new Error(`ds:include ${describe(directive)}: no such shell. Known:\n  ${known}`);
}

// The content between the content markers of an expanded region, or the bare region of a first
// expansion with the one newline that separates it from the directive lines removed.
function contentOf(region: string): string {
  const open = region.indexOf(CONTENT_OPEN);
  if (open === -1) {
    if (region.includes(CONTENT_CLOSE))
      throw new Error('ds:include: /ds:content without ds:content');
    return region.replace(/^\n/, '').replace(/\n$/, '');
  }
  const close = region.indexOf(CONTENT_CLOSE, open);
  if (close === -1) throw new Error('ds:include: ds:content is not closed');
  if (region.indexOf(CONTENT_OPEN, open + 1) !== -1) {
    throw new Error('ds:include: more than one ds:content in a region');
  }
  return region
    .slice(open + CONTENT_OPEN.length, close)
    .replace(/^\n/, '')
    .replace(/\n$/, '');
}

function chrome(html: string): string {
  return `${CHROME_OPEN}${html}${CHROME_CLOSE}`;
}

function expandRegion(
  variant: ShellManifestVariant,
  region: string,
  catalog: ShellCatalog,
): string {
  const html = catalog.read(variant.file);
  if (!variant.slot) return `\n${chrome(html)}\n`;
  const parts = html.split(SLOT_MARKER);
  if (parts.length !== 2) throw new Error(`${variant.file}: expected one ${SLOT_MARKER}`);
  const content = contentOf(region);
  return `\n${chrome(parts[0])}\n${CONTENT_OPEN}\n${content}\n${CONTENT_CLOSE}\n${chrome(parts[1])}\n`;
}

export function expandPage(page: string, catalog: ShellCatalog): string {
  let output = '';
  let cursor = 0;
  OPEN.lastIndex = 0;
  for (let match = OPEN.exec(page); match !== null; match = OPEN.exec(page)) {
    const regionStart = match.index + match[0].length;
    const close = page.indexOf(CLOSE, regionStart);
    if (close === -1) throw new Error(`ds:include ${match[1]}: no matching ${CLOSE}`);
    const region = page.slice(regionStart, close);
    if (new RegExp(OPEN.source).test(region)) {
      throw new Error(`ds:include ${match[1]}: includes cannot be nested`);
    }
    const variant = findVariant(catalog, parseDirective(match[1]));
    output += page.slice(cursor, regionStart) + expandRegion(variant, region, catalog) + CLOSE;
    cursor = close + CLOSE.length;
    OPEN.lastIndex = cursor;
  }
  if (page.indexOf(CLOSE, cursor) !== -1)
    throw new Error(`${CLOSE} without a ds:include before it`);
  return output + page.slice(cursor);
}
