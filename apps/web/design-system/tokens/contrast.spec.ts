import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type LinearRgb, compositeOver, contrastRatio, parseColor } from './color';
import { readSemanticTokens } from './read-semantic-tokens';
import { REVIEWED_NOT_PAIRS, REQUIRED_RATIO, TOKEN_PAIRS, type PairColor } from './token-pairs';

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

// Every class list a source file builds: each quoted string (single, double or template quote,
// over several lines), plus the strings inside one `cn(...)` or `clsx(...)` call joined into one
// list, because the arguments of a call are applied to the same element.
export function classLists(source: string): string[] {
  const literal = /'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g;
  const strings = (text: string): string[] =>
    [...text.matchAll(literal)].map(
      ([, single, double, template]) => single ?? double ?? template ?? '',
    );
  const lists = strings(source);
  for (const call of source.matchAll(/\b(?:cn|clsx)\(/g)) {
    let depth = 1;
    let index = call.index + call[0].length;
    const start = index;
    while (depth > 0 && index < source.length) {
      if (source[index] === '(') depth += 1;
      if (source[index] === ')') depth -= 1;
      index += 1;
    }
    lists.push(strings(source.slice(start, index - 1)).join(' '));
  }
  return lists;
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

  describe('classLists', () => {
    it('reads single, double and template quotes and joins the strings of a cn() call', () => {
      const lists = classLists(
        "const a = 'text-muted-foreground'; const b = \"bg-muted\"; const c = cn('text-primary', cond && `bg-accent`);",
      );
      expect(lists).toContain('text-muted-foreground');
      expect(lists).toContain('bg-muted');
      expect(lists).toContain('text-primary bg-accent');
    });

    it('reads a template literal that spans lines', () => {
      expect(classLists('const a = `text-primary\n  bg-accent`;')).toContain(
        'text-primary\n  bg-accent',
      );
    });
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
  const TOKENS =
    'foreground|muted-foreground|subtle-foreground|primary-foreground|secondary-foreground|accent-foreground|destructive-foreground|popover-foreground|card-foreground|primary|destructive|secondary|muted|accent|popover|card|background|destructive-tint|destructive-border|destructive-text|success-tint|success-border|success-text|surface-app';
  const known = new Set([
    ...TOKEN_PAIRS.map((p) => `${p.foreground.token.slice(2)}|${p.background.token.slice(2)}`),
    ...Object.keys(REVIEWED_NOT_PAIRS),
  ]);

  function unclassifiedCombinations(file: string, source: string): string[] {
    const textClass = new RegExp(`(?<![-\\w])(?:[\\w\\[\\]=:-]+:)?text-(${TOKENS})(?![-\\w])`, 'g');
    const surfaceClass = new RegExp(
      `(?<![-\\w])(?:[\\w\\[\\]=:-]+:)?bg-(${TOKENS})(?:/\\d+)?(?![-\\w])`,
      'g',
    );
    const found: string[] = [];
    for (const classList of classLists(source)) {
      for (const [, text] of classList.matchAll(textClass)) {
        for (const [, surface] of classList.matchAll(surfaceClass)) {
          if (!known.has(`${text}|${surface}`))
            found.push(`${file}: text-${text} on bg-${surface}`);
        }
      }
    }
    return found;
  }

  it('every text and surface token combination in the shared ui primitives is inventoried', () => {
    const uiDir = join(webRoot, 'shared/components/ui');
    const unclassified: string[] = [];
    for (const file of readdirSync(uiDir).filter(
      (f) => f.endsWith('.tsx') && !f.endsWith('.spec.tsx'),
    )) {
      unclassified.push(...unclassifiedCombinations(file, readFileSync(join(uiDir, file), 'utf8')));
    }
    expect(unclassified).toEqual([]);
  });

  it('fails on an unlisted combination of a new token (negative control)', () => {
    expect(
      unclassifiedCombinations('probe.tsx', "const a = 'text-success-text bg-destructive-tint';"),
    ).toEqual(['probe.tsx: text-success-text on bg-destructive-tint']);
    expect(
      unclassifiedCombinations('probe.tsx', "const a = 'text-success-text bg-success-tint';"),
    ).toEqual([]);
  });
});
