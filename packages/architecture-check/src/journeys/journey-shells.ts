// The generated shell chrome a prototype page may hold, checked against the shell its `ds:include`
// names (the contract of `apps/web/design-system/pages/expand-shells.ts`, read as text so this
// package does not import the web app).

import { maskTextMarkers, readHtml } from './journey-document';

export interface ShellVariant {
  file: string;
  name: string;
  attrs: Record<string, string>;
  slot: boolean;
}

export interface ShellSource {
  variants: ShellVariant[];
  read: (file: string) => string;
}

const INCLUDE = /<!-- ds:include ([^>]*?) -->([\s\S]*?)<!-- \/ds:include -->/g;
const MARKER = /^\s*\/?ds:(?:include|chrome)\b/;

const chrome = (html: string): string => `<!-- ds:chrome -->${html}<!-- /ds:chrome -->`;

function variantFor(directive: string, source: ShellSource): ShellVariant | undefined {
  const [name, ...pairs] = directive.trim().split(/\s+/);
  const wanted = pairs.map((pair) => pair.split(/=(.*)/s, 2).join('=')).sort();
  return source.variants.find((variant) => {
    const attrs = Object.entries(variant.attrs).map(([key, value]) => `${key}=${value}`);
    return variant.name === name && attrs.sort().join(' ') === wanted.join(' ');
  });
}

// The page content of an expanded region, or undefined when its chrome is not the generated one.
function contentOf(region: string, variant: ShellVariant, source: ShellSource): string | undefined {
  const html = source.read(variant.file);
  if (!variant.slot) return region === `\n${chrome(html)}\n` ? '' : undefined;
  const [before, after] = html.split('<!-- ds:slot -->');
  const opening = `\n${chrome(before)}\n<!-- ds:content -->\n`;
  const closing = `\n<!-- /ds:content -->\n${chrome(after ?? '')}\n`;
  const framed = region.startsWith(opening) && region.endsWith(closing);
  return framed ? region.slice(opening.length, region.length - closing.length) : undefined;
}

/**
 * The page with verified chrome removed (its content stays), and one message for every include or
 * chrome marker that is not the generated expansion.
 */
export function stripShells(
  page: string,
  source: ShellSource,
): { authored: string; problems: string[] } {
  const problems: string[] = [];
  let authored = '';
  let copied = 0;
  for (const match of maskTextMarkers(page).matchAll(INCLUDE)) {
    const [whole, directive] = match;
    const original = page.slice(match.index, match.index + whole.length);
    const region = original.slice(original.indexOf('-->') + 3, original.lastIndexOf('<!--'));
    const variant = variantFor(directive, source);
    const content = variant ? contentOf(region, variant, source) : undefined;
    if (content === undefined) {
      problems.push(
        `\`ds:include ${directive}\` does not hold the generated shell; run \`pnpm design-system:pages <page>\``,
      );
    }
    authored += page.slice(copied, match.index) + (content ?? region);
    copied = match.index + whole.length;
  }
  authored += page.slice(copied);
  if (problems.length === 0 && readHtml(authored).comments.some((text) => MARKER.test(text))) {
    problems.push('a `ds:include` or `ds:chrome` marker is malformed or outside its include');
  }
  return { authored, problems };
}
