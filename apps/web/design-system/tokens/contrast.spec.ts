import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type LinearRgb, compositeOver, contrastRatio, parseColor } from './color';
import { readSemanticTokens } from './read-semantic-tokens';
import { EXEMPT_PAIRS, REQUIRED_RATIO, TOKEN_PAIRS, type PairColor } from './token-pairs';

const webRoot = join(__dirname, '..', '..');
const globalsCss = readFileSync(join(webRoot, 'app/globals.css'), 'utf8');
const values = new Map(
  readSemanticTokens(globalsCss).tokens.map(({ name, value }) => [name, value]),
);

function colorOf({ token, alpha, over }: PairColor): LinearRgb {
  const value = values.get(token);
  if (!value) throw new Error(`${token} is not defined in globals.css`);
  const color = parseColor(value);
  return alpha === undefined || !over
    ? color
    : compositeOver(color, alpha, colorOf({ token: over }));
}

describe('design token contrast (WCAG 2.2 AA)', () => {
  it.each(
    TOKEN_PAIRS.map(
      (pair) =>
        [`${pair.foreground.token} on ${pair.background.token} (${pair.state})`, pair] as const,
    ),
  )('%s meets its threshold', (_label, pair) => {
    const ratio = contrastRatio(colorOf(pair.foreground), colorOf(pair.background));
    expect(ratio).toBeGreaterThanOrEqual(REQUIRED_RATIO[pair.role]);
  });

  it('lists every pair once', () => {
    const keys = TOKEN_PAIRS.map((p) => `${p.foreground.token}|${p.background.token}|${p.state}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('fails a pair that falls under its threshold (negative control)', () => {
    const paleOnWhite = contrastRatio(
      parseColor('oklch(92.8% 0.006 264.531)'),
      parseColor('#ffffff'),
    );
    expect(paleOnWhite).toBeLessThan(REQUIRED_RATIO['non-text']);
  });

  // A change detector, not a proof: it reads the string literals of the shared UI primitives and
  // fails on a text token that meets a surface token in one class list and is in neither the
  // inventory nor the reviewed-exempt list. A new combination has to be classified here.
  it('every text and surface token combination in the shared ui primitives is inventoried', () => {
    const tokens =
      'foreground|muted-foreground|subtle-foreground|primary-foreground|secondary-foreground|accent-foreground|destructive-foreground|popover-foreground|card-foreground|primary|destructive|secondary|muted|accent|popover|card|background|destructive-tint|surface-app';
    const textClass = new RegExp(`(?<![-\\w])(?:[\\w\\[\\]=:-]+:)?text-(${tokens})(?![-\\w])`, 'g');
    const surfaceClass = new RegExp(
      `(?<![-\\w])(?:[\\w\\[\\]=:-]+:)?bg-(${tokens})(?:/\\d+)?(?![-\\w])`,
      'g',
    );
    const known = new Set([
      ...TOKEN_PAIRS.map((p) => `${p.foreground.token.slice(2)}|${p.background.token.slice(2)}`),
      ...EXEMPT_PAIRS,
    ]);
    const uiDir = join(webRoot, 'shared/components/ui');
    const unclassified: string[] = [];
    for (const file of readdirSync(uiDir).filter(
      (f) => f.endsWith('.tsx') && !f.endsWith('.spec.tsx'),
    )) {
      const source = readFileSync(join(uiDir, file), 'utf8');
      for (const [, single, template] of [...source.matchAll(/'([^'\n]*)'|`([^`\n]*)`/g)]) {
        const literal = single ?? template ?? '';
        for (const [, text] of literal.matchAll(textClass)) {
          for (const [, surface] of literal.matchAll(surfaceClass)) {
            if (!known.has(`${text}|${surface}`))
              unclassified.push(`${file}: text-${text} on bg-${surface}`);
          }
        }
      }
    }
    expect(unclassified).toEqual([]);
  });
});
