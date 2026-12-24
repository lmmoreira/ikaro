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

// The author's content in a region. A region that starts with the generated frame (the opening chrome
// marker) is an earlier expansion: its content is whatever sits between the end of the opening chrome and
// the start of the closing chrome, markers included, so a marker written inside the content (in a script
// string, in a code sample) stays content. Any other region is the bare content of a first expansion.
function contentOf(region: string): string {
  const trimmed = region.replace(/^\s+/, '');
  if (!trimmed.startsWith(CHROME_OPEN)) return region.replace(/^\n/, '').replace(/\n$/, '');
  const openingEnd = trimmed.indexOf(CHROME_CLOSE);
  const closingStart = trimmed.lastIndexOf(CHROME_OPEN);
  const framed =
    openingEnd === -1 || closingStart <= openingEnd
      ? ''
      : trimmed.slice(openingEnd + CHROME_CLOSE.length, closingStart);
  const body = /^\n<!-- ds:content -->\n([\s\S]*)\n<!-- \/ds:content -->\n$/.exec(framed);
  if (!body) {
    throw new Error(
      `ds:include: the generated frame is malformed (expected ${CONTENT_OPEN} … ${CONTENT_CLOSE} between the two chrome blocks)`,
    );
  }
  return body[1];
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

// Any `<!-- ds:include` that `OPEN` does not read as a whole directive (a missing space before `-->`,
// no `-->` at all) would be left in the page as plain text and the shell silently absent.
const LOOSE_OPEN = /<!--\s*ds:include\b/g;
const LOOSE_CLOSE = /<!--\s*\/ds:include\b/g;

function assertWellFormedMarkers(page: string): void {
  const opens = page.match(LOOSE_OPEN)?.length ?? 0;
  const strictOpens = page.match(OPEN)?.length ?? 0;
  if (opens !== strictOpens) {
    throw new Error(
      `ds:include: ${opens - strictOpens} directive(s) are malformed; write <!-- ds:include <name> key=value … -->`,
    );
  }
  const closes = page.match(LOOSE_CLOSE)?.length ?? 0;
  const strictCloses = page.split(CLOSE).length - 1;
  if (closes !== strictCloses) {
    throw new Error(
      `ds:include: ${closes - strictCloses} closing marker(s) are malformed; write ${CLOSE}`,
    );
  }
}

export function expandPage(page: string, catalog: ShellCatalog): string {
  assertWellFormedMarkers(page);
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
  if (page.includes(CLOSE, cursor)) throw new Error(`${CLOSE} without a ds:include before it`);
  return output + page.slice(cursor);
}
