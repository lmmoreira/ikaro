// Reads the design tokens out of the app's own stylesheets, so a prototype stylesheet is generated
// from them and never typed by hand. Two sources: `app/globals.css` (the semantic tokens and their
// `--color-*` aliases) and Tailwind's `theme.css` (the palette steps and radii the customer shell uses).
export interface TokenDeclaration {
  readonly name: string;
  readonly value: string;
}

export interface SemanticTokens {
  readonly tokens: readonly TokenDeclaration[];
  readonly colorAliases: readonly TokenDeclaration[];
}

const COMMENT = /\/\*[\s\S]*?\*\//g;
const DECLARATION = /^\s*(--[a-z0-9-]+)\s*:([\s\S]+)$/;

// The text between the braces of the first block that starts with `opener`, nesting respected.
function blockBody(css: string, opener: RegExp): string {
  const match = opener.exec(css);
  if (!match) throw new Error(`Block not found in the stylesheet: ${opener}`);
  let depth = 1;
  let index = match.index + match[0].length;
  const start = index;
  while (depth > 0 && index < css.length) {
    if (css[index] === '{') depth += 1;
    if (css[index] === '}') depth -= 1;
    index += 1;
  }
  return css.slice(start, index - 1);
}

// A block body is a list of `;`-terminated declarations. Splitting on the terminator and matching
// each piece once keeps the work linear; one regex over the whole body backtracks on a missing `;`.
function declarations(body: string): TokenDeclaration[] {
  return body.split(';').flatMap((piece) => {
    const match = DECLARATION.exec(piece);
    return match ? [{ name: match[1], value: match[2].trim() }] : [];
  });
}

export function readSemanticTokens(globalsCss: string): SemanticTokens {
  const css = globalsCss.replace(COMMENT, '');
  const tokens = declarations(blockBody(css, /:root\s*\{/));
  const colorAliases = declarations(blockBody(css, /@theme inline\s*\{/)).filter((declaration) =>
    declaration.name.startsWith('--color-'),
  );
  return { tokens, colorAliases };
}

// One variable of Tailwind's default theme, for example `--color-gray-900` or `--radius-lg`.
export function readThemeVariable(themeCss: string, name: string): string {
  const found = declarations(blockBody(themeCss.replace(COMMENT, ''), /@theme[^{]*\{/)).find(
    (declaration) => declaration.name === name,
  );
  if (!found) throw new Error(`Tailwind theme has no ${name}`);
  return found.value;
}
