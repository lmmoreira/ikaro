// Pure text rules of the `journey-integrity` check (TD78-S14): relative links, hand-written colours
// and pasted shells. Every function reads one string.
//
// Known limits: links are read from HTML `href`/`src`, markdown inline links and reference
// definitions only (a target with spaces or built by a script is skipped); a colour set through an
// SVG paint keyword is not seen; a shell hand-copied under other class names passes.
import { inlineCss, markdownLinkTargets, relativeTargets } from '../journey-inventory-scan';

const FENCE = /^ {0,3}(```|~~~)[\s\S]*?^ {0,3}\1[^\n]*$/gm;
const INLINE_CODE = /`[^`\n]*`/g;
const REFERENCE = /^ {0,3}\[[^\]\n]+\]:[ \t]*<?([^\s>]+)>?/gm;
const COMMENT = /<!--[\s\S]*?-->/g;

export function markdownTargets(markdown: string): string[] {
  const prose = markdown.replace(FENCE, '').replace(INLINE_CODE, '');
  const references = Array.from(prose.matchAll(REFERENCE), (match) => match[1]);
  return [...markdownLinkTargets(prose), ...relativeTargets(references)];
}

const CSS_HEX = /:[^;{}]*?(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))\b/g;

export function cssHexColours(css: string): string[] {
  return Array.from(css.matchAll(CSS_HEX), (match) => match[1]);
}

const COLOUR_FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;
const NAMED_COLOUR =
  /(?<![-\w.#])(?:white|black|red|green|blue|gr[ae]y|orange|yellow|purple|pink)(?![-\w(])/i;

// `var(…)` with its fallback, however deep, is a token reference and not a literal colour.
function withoutVariables(value: string): string {
  let current = value;
  let previous = '';
  while (current !== previous) {
    previous = current;
    current = current.replace(/var\((?:[^()]|\([^()]*\))*\)/g, '');
  }
  return current;
}

/** The first literal colour a page's own CSS declares without a token, hex excluded. */
export function literalStyleColour(html: string): string | undefined {
  for (const css of inlineCss(html)) {
    for (const declaration of css.split(/[;{}]/)) {
      const colon = declaration.indexOf(':');
      if (colon < 0) continue;
      const value = withoutVariables(declaration.slice(colon + 1));
      if (COLOUR_FUNCTION.test(value) || NAMED_COLOUR.test(value)) return declaration.trim();
    }
  }
  return undefined;
}

// The chrome classes of the hand-copied shells of `journeys/shared/`.
const LEGACY_CHROME = new Set(['sidebar', 'bottom-nav', 'dashboard-topbar']);
const CLASSED_TAG = /<([a-z]+)\b[^>]*?\sclass\s*=\s*(["'])(.*?)\2/gi;
const LANDMARKS = new Set(['aside', 'header', 'nav']);

/** `tag class` of every landmark a generated shell partial draws. */
export function shellLandmarks(partials: string[]): Set<string> {
  const found = new Set<string>();
  for (const partial of partials) {
    for (const [, tag, , classes] of partial.matchAll(CLASSED_TAG)) {
      if (LANDMARKS.has(tag.toLowerCase())) found.add(`${tag.toLowerCase()} ${classes}`);
    }
  }
  return found;
}

export function pastedShell(html: string, landmarks: Set<string>): string | undefined {
  for (const [, tag, , classes] of html.replace(COMMENT, '').matchAll(CLASSED_TAG)) {
    const legacy = classes.split(/\s+/).some((token) => LEGACY_CHROME.has(token));
    if (legacy || landmarks.has(`${tag.toLowerCase()} ${classes}`)) {
      return `<${tag} class="${classes}">`;
    }
  }
  return undefined;
}
