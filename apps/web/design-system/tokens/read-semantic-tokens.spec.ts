import { readSemanticTokens, readThemeVariable } from './read-semantic-tokens';

const CSS = `
@import 'tailwindcss';
/* a comment with --fake: value; inside */
:root {
  --background: #ffffff;
  --primary: oklch(54.6% 0.245 262.881); /* blue-600 */
}
@theme inline {
  --color-background: var(--background);
  --color-primary: var(--primary);
  --font-sans: var(--font-geist-sans);
}
@layer base {
  * { border-color: var(--border); }
}
body { --not-a-token: 1; }
`;

describe('readSemanticTokens', () => {
  it('reads every :root token with its value and ignores comments', () => {
    const { tokens } = readSemanticTokens(CSS);
    expect(tokens).toEqual([
      { name: '--background', value: '#ffffff' },
      { name: '--primary', value: 'oklch(54.6% 0.245 262.881)' },
    ]);
  });

  it('keeps the --color-* aliases and drops the font entries that reference undefined variables', () => {
    const { colorAliases } = readSemanticTokens(CSS);
    expect(colorAliases.map((alias) => alias.name)).toEqual([
      '--color-background',
      '--color-primary',
    ]);
  });

  it('ignores declarations outside :root and @theme inline', () => {
    const names = readSemanticTokens(CSS).tokens.map((token) => token.name);
    expect(names).not.toContain('--not-a-token');
  });

  it('fails loudly when the stylesheet has no :root block', () => {
    expect(() => readSemanticTokens('body { color: red; }')).toThrow(/Block not found/);
  });
});

describe('readThemeVariable', () => {
  const THEME =
    '@theme default {\n  --color-gray-900: oklch(21% 0.034 264.665);\n  --radius-lg: 0.5rem;\n}';

  it('reads one variable of the Tailwind theme', () => {
    expect(readThemeVariable(THEME, '--radius-lg')).toBe('0.5rem');
  });

  it('throws for a variable the theme does not define', () => {
    expect(() => readThemeVariable(THEME, '--color-missing')).toThrow(/no --color-missing/);
  });
});
