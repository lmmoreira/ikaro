// What the `journey-integrity` rules read from an HTML or markdown file, taken from real parsers so
// comments, script strings, code blocks and unquoted attributes are read as a browser or a markdown
// renderer reads them.
import { Lexer, walkTokens, type Token } from 'marked';
import { parse, type DefaultTreeAdapterMap } from 'parse5';

type Node = DefaultTreeAdapterMap['node'];

export interface ClassedElement {
  tag: string;
  classes: string;
}

export interface HtmlDocument {
  // Relative `href` and `src` targets, fragment and query removed.
  links: string[];
  // The text of every `style` attribute and `<style>` block.
  styles: string[];
  // The values of SVG and legacy paint attributes, as `[name, value]`.
  paints: [string, string][];
  classed: ClassedElement[];
  comments: string[];
}

const LINK_ATTRIBUTES = new Set(['href', 'src', 'xlink:href']);
const PAINT_ATTRIBUTES = new Set([
  'fill',
  'stroke',
  'stop-color',
  'flood-color',
  'lighting-color',
  'color',
  'bgcolor',
]);

function textOf(node: Node): string {
  return 'childNodes' in node
    ? node.childNodes.map((child) => ('value' in child ? child.value : '')).join('')
    : '';
}

function readElement(node: DefaultTreeAdapterMap['element'], found: HtmlDocument): string[] {
  const targets: string[] = [];
  for (const { name, value, prefix } of node.attrs) {
    const attribute = prefix ? `${prefix}:${name}` : name;
    if (LINK_ATTRIBUTES.has(attribute)) targets.push(value);
    else if (attribute === 'style') found.styles.push(value);
    else if (PAINT_ATTRIBUTES.has(attribute)) found.paints.push([attribute, value]);
    else if (attribute === 'class') found.classed.push({ tag: node.tagName, classes: value });
  }
  if (node.tagName === 'style') found.styles.push(textOf(node));
  return targets;
}

// A scheme, a root-absolute app route or a fragment is not a file of the repository. Anything else is
// a relative path, spaces and `+` included: a parser never reads a target out of a script.
function relativePaths(targets: string[]): string[] {
  return targets
    .map((target) => target.trim())
    .filter((target) => !/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(target))
    .map((target) => target.split('#')[0].split('?')[0])
    .filter(Boolean);
}

export function readHtml(html: string): HtmlDocument {
  const found: HtmlDocument = { links: [], styles: [], paints: [], classed: [], comments: [] };
  const targets: string[] = [];
  const pending: Node[] = [parse(html)];
  while (pending.length > 0) {
    const node = pending.pop() as Node;
    if (node.nodeName === '#comment') found.comments.push((node as { data: string }).data);
    if ('tagName' in node) targets.push(...readElement(node, found));
    if ('content' in node) pending.push(node.content);
    // Pushed in reverse so elements are read in document order.
    if ('childNodes' in node) pending.push(...[...node.childNodes].reverse());
  }
  found.links = relativePaths(targets);
  return found;
}

/**
 * The page with every `<!--` that does not open a real comment defused, at the same offsets: what a
 * script string, a `<style>` block or an attribute holds is text, not a marker.
 */
export function maskTextMarkers(html: string): string {
  const starts = new Set<number>();
  const pending: Node[] = [parse(html, { sourceCodeLocationInfo: true })];
  while (pending.length > 0) {
    const node = pending.pop() as Node;
    if (node.nodeName === '#comment') {
      const { sourceCodeLocation } = node as DefaultTreeAdapterMap['commentNode'];
      if (sourceCodeLocation) starts.add(sourceCodeLocation.startOffset);
    }
    if ('content' in node) pending.push(node.content);
    if ('childNodes' in node) pending.push(...node.childNodes);
  }
  return html.replace(/<!--/g, (opening, offset: number) =>
    starts.has(offset) ? opening : '<!~~',
  );
}

// Inline links, images, reference definitions and raw HTML of a markdown file; code is never a link.
export function markdownTargets(markdown: string): string[] {
  const tokens = new Lexer().lex(markdown);
  const targets: string[] = [];
  walkTokens(tokens, (token: Token) => {
    if (token.type === 'html') targets.push(...readHtml(token.raw).links);
    if ((token.type === 'link' || token.type === 'image') && 'href' in token) {
      targets.push(token.href as string);
    }
  });
  targets.push(...Object.values(tokens.links).map((link) => link.href ?? ''));
  return [...new Set(relativePaths(targets))];
}
