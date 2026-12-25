import { type LinearRgb, compositeOver, contrastRatio, parseColor } from './color';
import { classLists } from './class-lists';

// The contrast sweep (TD78 Story 6a): every class list of every component source file that sets a
// text colour and an opaque background colour in the same list, measured against WCAG 2.2 AA. A
// static reader with a stated limit: a background inherited from an ancestor, a colour built from a
// variable and a state variant (`hover:`) are not seen, so a pair it reports is a pair that is drawn
// together in one `cn()` alternative or one string. A hit that is not a real pair goes on the
// reviewed list in `token-pairs.ts` with its reason.
export interface SweepFile {
  readonly path: string;
  readonly source: string;
}

export interface SweepFinding {
  readonly file: string;
  readonly foreground: string;
  readonly background: string;
  readonly ratio: number;
}

export type ColourLookup = (name: string) => string | undefined;

const MINIMUM_TEXT_RATIO = 4.5;

/** A lookup over the semantic tokens (`primary`) and the palette steps (`gray-500`, `white`). */
export function colourLookup(
  tokens: ReadonlyMap<string, string>,
  palette: ReadonlyMap<string, string>,
): ColourLookup {
  return (name) => tokens.get(`--${name}`) ?? palette.get(name) ?? BASIC.get(name);
}

const BASIC = new Map([
  ['white', '#ffffff'],
  ['black', '#000000'],
]);

interface Applied {
  readonly name: string;
  readonly alpha?: number;
}

// The colour utilities of one class list that carry no variant (`hover:text-x` is another state).
function appliedColours(list: string, kind: 'text' | 'bg', lookup: ColourLookup): Applied[] {
  const found: Applied[] = [];
  for (const name of list.split(/\s+/)) {
    if (name.includes(':') || !name.startsWith(`${kind}-`)) continue;
    const [colour, alpha] = name.slice(kind.length + 1).split('/');
    if (lookup(colour) === undefined) continue;
    found.push({ name: colour, alpha: alpha === undefined ? undefined : Number(alpha) / 100 });
  }
  return found;
}

function resolve(applied: Applied, lookup: ColourLookup, under?: LinearRgb): LinearRgb {
  const colour = parseColor(lookup(applied.name) as string);
  return applied.alpha !== undefined && under
    ? compositeOver(colour, applied.alpha, under)
    : colour;
}

function label(applied: Applied): string {
  return applied.alpha === undefined
    ? applied.name
    : `${applied.name}/${Math.round(applied.alpha * 100)}`;
}

// Every foreground of one class list that falls under the threshold on an opaque background of it.
function listFindings(
  file: string,
  list: string,
  lookup: ColourLookup,
  threshold: number,
): SweepFinding[] {
  const backgrounds = appliedColours(list, 'bg', lookup).filter((bg) => bg.alpha === undefined);
  const found: SweepFinding[] = [];
  for (const foreground of appliedColours(list, 'text', lookup)) {
    for (const background of backgrounds) {
      const under = resolve(background, lookup);
      const ratio = contrastRatio(resolve(foreground, lookup, under), under);
      if (ratio < threshold) {
        found.push({
          file,
          foreground: label(foreground),
          background: label(background),
          ratio: Math.round(ratio * 100) / 100,
        });
      }
    }
  }
  return found;
}

export function sweepContrast(
  files: readonly SweepFile[],
  lookup: ColourLookup,
  threshold = MINIMUM_TEXT_RATIO,
): SweepFinding[] {
  const findings = new Map<string, SweepFinding>();
  for (const file of files) {
    for (const list of classLists(file.source)) {
      for (const finding of listFindings(file.path, list, lookup, threshold)) {
        findings.set(`${finding.file}|${finding.foreground}|${finding.background}`, finding);
      }
    }
  }
  return [...findings.values()];
}

// Text, an icon or a card faded by an `opacity-*` class is drawn lighter than any colour the sweep
// above measures, and a class reader cannot know the colour it inherits. So every opacity under 100
// at rest is listed here and must be fixed or reviewed with its reason (`REVIEWED_OPACITY` in
// `token-pairs.ts`). A disabled control is exempt from WCAG 1.4.3 and is recognised by
// `cursor-not-allowed` or `pointer-events-none` in the same class list.
export interface OpacityHit {
  readonly file: string;
  /** The opacity as written: `60` for `opacity-60`, `[0.55]` for `opacity-[0.55]`. */
  readonly opacity: string;
}

const OPACITY = /^opacity-(\d+|\[[\d.]+\])$/;

export function sweepOpacity(files: readonly SweepFile[]): OpacityHit[] {
  const hits = new Map<string, OpacityHit>();
  for (const file of files) {
    for (const list of classLists(file.source)) {
      const names = list.split(/\s+/);
      if (names.includes('cursor-not-allowed') || names.includes('pointer-events-none')) continue;
      for (const name of names) {
        const opacity = OPACITY.exec(name)?.[1];
        // 100 is no fade, and 0 hides the element (a check mark that is not selected).
        if (opacity === undefined || opacity === '100' || opacity === '0') continue;
        hits.set(`${file.path}|${opacity}`, { file: file.path, opacity });
      }
    }
  }
  return [...hits.values()];
}
