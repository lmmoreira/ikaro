import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readSourceFiles } from '../catalog/foundations/source-scans';
import { readPalette } from '../catalog/foundations/colour';
import { type LinearRgb, compositeOver, contrastRatio, parseColor } from './color';
import { classLists } from './class-lists';
import { colourLookup, sweepContrast, sweepOpacity } from './contrast-sweep';
import { readSemanticTokens } from './read-semantic-tokens';
import {
  REVIEWED_NOT_PAIRS,
  REVIEWED_OPACITY,
  REVIEWED_SWEEP_PAIRS,
  TENANT_BRANDED_PATHS,
  REQUIRED_RATIO,
  TOKEN_PAIRS,
  type PairColor,
} from './token-pairs';

const webRoot = join(__dirname, '..', '..');
const globalsCss = readFileSync(join(webRoot, 'app/globals.css'), 'utf8');
const values = new Map(
  readSemanticTokens(globalsCss).tokens.map(({ name, value }) => [name, value]),
);
const themeCss = readFileSync(join(webRoot, 'node_modules/tailwindcss/theme.css'), 'utf8');

function colorOf({ token, alpha, over }: PairColor): LinearRgb {
  // A token starting with `--` is read from globals.css; anything else is a literal colour.
  const value = token.startsWith('--') ? values.get(token) : token;
  if (!value) throw new Error(`${token} is not defined in globals.css`);
  const color = parseColor(value);
  if (alpha === undefined || !over) return color;
  return compositeOver(color, alpha, colorOf(typeof over === 'string' ? { token: over } : over));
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
  const TOKENS =
    'foreground|muted-foreground|subtle-foreground|primary-foreground|secondary-foreground|accent-foreground|destructive-foreground|popover-foreground|card-foreground|primary|destructive|secondary|muted|accent|popover|card|background|destructive-tint|destructive-border|destructive-text|success-tint|success-border|success-text|surface-app|surface-panel|tone-[a-z]+-(?:tint|ink|wash|edge)';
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
    // A tone token is read by the same sweep: an unlisted ink on a tint is reported, a listed one is not.
    expect(
      unclassifiedCombinations('probe.tsx', "const a = 'text-tone-blue-ink bg-tone-red-tint';"),
    ).toEqual(['probe.tsx: text-tone-blue-ink on bg-tone-red-tint']);
    expect(
      unclassifiedCombinations('probe.tsx', "const a = 'text-tone-blue-ink bg-tone-blue-tint';"),
    ).toEqual([]);
  });
});

// The sweep: every non-spec, non-e2e `.tsx` under app/, features/, shared/ and shells/. Its limit is
// stated, not hidden: a background inherited from an ancestor is not seen (the sidebar's own pairs are
// inventoried above for that reason), and a state variant is another state, so only the classes a list
// applies at rest are paired.
describe('the contrast sweep over every component source file', () => {
  const lookup = colourLookup(values, readPalette(themeCss));
  const swept = () => sweepContrast(readSourceFiles(webRoot), lookup);
  const keyOf = (finding: { file: string; foreground: string; background: string }) =>
    `${finding.file}|${finding.foreground}|${finding.background}`;
  const reviewedKeys = REVIEWED_SWEEP_PAIRS.map((entry) => `${entry.file}|${entry.pair}`);

  it('reports no pair under 4.5:1 that is not on the reviewed list', () => {
    const unreviewed = swept()
      .filter(
        (finding) =>
          !reviewedKeys.includes(`${finding.file}|${finding.foreground}|${finding.background}`),
      )
      .map(
        (finding) =>
          `${finding.ratio} ${finding.foreground} on ${finding.background} in ${finding.file}`,
      );
    expect(unreviewed).toEqual([]);
  });

  it('has no reviewed entry whose pair no longer exists', () => {
    const found = new Set(swept().map(keyOf));
    expect(reviewedKeys.filter((key) => !found.has(key))).toEqual([]);
  });

  it('gives every reviewed entry a reason', () => {
    expect(REVIEWED_SWEEP_PAIRS.filter((entry) => entry.reason.trim() === '')).toEqual([]);
  });

  it('fails an unlisted failing pair (negative control)', () => {
    const findings = sweepContrast(
      [{ path: 'probe.tsx', source: "const a = 'bg-gray-100 text-gray-400';" }],
      lookup,
    );
    expect(findings.map(keyOf)).toEqual(['probe.tsx|gray-400|gray-100']);
    expect(findings[0].ratio).toBeLessThan(4.5);
  });

  it('passes the pair a token was tuned for', () => {
    expect(
      sweepContrast(
        [{ path: 'probe.tsx', source: "const a = 'bg-muted text-muted-foreground';" }],
        lookup,
      ),
    ).toEqual([]);
  });

  it('composites a translucent text colour over its background', () => {
    const faint = sweepContrast(
      [{ path: 'probe.tsx', source: "const a = 'bg-sidebar text-white/35';" }],
      lookup,
    );
    expect(faint.map(keyOf)).toEqual(['probe.tsx|white/35|sidebar']);
    expect(
      sweepContrast(
        [{ path: 'probe.tsx', source: "const a = 'bg-sidebar text-white/50';" }],
        lookup,
      ),
    ).toEqual([]);
  });

  it('does not report a pair whose two classes sit in mutually exclusive cn() variants', () => {
    const source = "const a = cn('p-2', on ? 'text-gray-400' : 'bg-gray-100');";
    expect(sweepContrast([{ path: 'probe.tsx', source }], lookup)).toEqual([]);
    const joined = "const a = cn('p-2', on ? 'text-gray-400 bg-gray-100' : 'x');";
    expect(sweepContrast([{ path: 'probe.tsx', source: joined }], lookup)).toHaveLength(1);
  });

  it('ignores a state variant, which is another state', () => {
    const source = "const a = 'bg-gray-100 hover:text-gray-400';";
    expect(sweepContrast([{ path: 'probe.tsx', source }], lookup)).toEqual([]);
  });
});

describe('the sidebar pairs match the sidebar source', () => {
  const alphas = (file: string): number[] =>
    [
      ...readFileSync(join(webRoot, file), 'utf8').matchAll(
        /(?<![-\w:])text-white\/(\d+)(?![-\w])/g,
      ),
    ].map((match) => Number(match[1]));
  const inventoried = new Set(
    TOKEN_PAIRS.filter(
      (pair) => pair.usedBy.includes('Sidebar.tsx') && pair.foreground.alpha !== undefined,
    ).map((pair) => Math.round((pair.foreground.alpha ?? 0) * 100)),
  );

  it.each([
    'shells/dashboard/components/Sidebar.tsx',
    'shells/dashboard/components/SchedulingExceptionsNavItem.tsx',
  ])('every text-white/N in %s has a sidebar pair', (file) => {
    expect(alphas(file).filter((alpha) => !inventoried.has(alpha))).toEqual([]);
  });

  it('pins blue-600 in the active-item pair to the palette', () => {
    const blue = readPalette(themeCss).get('blue-600');
    const pair = TOKEN_PAIRS.find((p) => p.state.startsWith('active nav item'));
    expect(pair?.background.token).toBe(blue);
  });
});

// Opacity: text faded by an `opacity-*` class is lighter than any colour a class pair names, so every
// resting opacity under 100 is fixed or reviewed (a disabled control is recognised by its classes).
describe('opacity over text and graphics', () => {
  const inScope = () =>
    readSourceFiles(webRoot).filter(
      (file) => !TENANT_BRANDED_PATHS.some((path) => file.path.startsWith(path)),
    );
  const hitKey = (hit: { file: string; opacity: string }) => `${hit.file}|${hit.opacity}`;
  const reviewedKeys = REVIEWED_OPACITY.map(hitKey);

  it('has no opacity under 100 at rest that is not a disabled control or on the reviewed list', () => {
    expect(
      sweepOpacity(inScope())
        .map(hitKey)
        .filter((key) => !reviewedKeys.includes(key)),
    ).toEqual([]);
  });

  it('has no reviewed opacity entry whose class no longer exists', () => {
    const found = new Set(sweepOpacity(inScope()).map(hitKey));
    expect(reviewedKeys.filter((key) => !found.has(key))).toEqual([]);
  });

  it('gives every reviewed opacity entry a reason', () => {
    expect(REVIEWED_OPACITY.filter((entry) => entry.reason.trim() === '')).toEqual([]);
  });

  it('fails an unreviewed fade (negative control: the inactive card that sat at 55%)', () => {
    const source = "const a = cn('flex', !isActive && 'opacity-[0.55]');";
    expect(sweepOpacity([{ path: 'probe.tsx', source }])).toEqual([
      { file: 'probe.tsx', opacity: '[0.55]' },
    ]);
  });

  it('leaves a disabled control, a variant and a full opacity alone', () => {
    const source =
      "const a = 'cursor-not-allowed opacity-50'; const b = 'hover:opacity-80 aria-selected:opacity-100 opacity-100';";
    expect(sweepOpacity([{ path: 'probe.tsx', source }])).toEqual([]);
  });

  it('keeps dark text on its own tint above 4.5:1 at 80% opacity, for every palette family', () => {
    const palette = readPalette(themeCss);
    const families = [...palette.keys()]
      .filter((step) => step.endsWith('-950'))
      .map((step) => step.slice(0, -4));
    expect(families.length).toBeGreaterThan(10);
    const worst = families.flatMap((family) =>
      ['900', '950'].flatMap((text) =>
        ['50', '100'].map((tint) => {
          const background = parseColor(palette.get(`${family}-${tint}`) as string);
          const foreground = compositeOver(
            parseColor(palette.get(`${family}-${text}`) as string),
            0.8,
            background,
          );
          return {
            pair: `${family}-${text} on ${family}-${tint}`,
            ratio: contrastRatio(foreground, background),
          };
        }),
      ),
    );
    expect(worst.filter((item) => item.ratio < 4.5)).toEqual([]);
  });
});
