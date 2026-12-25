// The Tailwind theme the app draws spacing, type, radius, shadow, motion and breakpoints from
// (`node_modules/tailwindcss/theme.css`). `app/globals.css` defines colour tokens only, so these
// foundations are read from the theme file itself and never typed by hand (TD78 Story 6a).
export interface ThemeStep {
  readonly key: string;
  readonly value: string;
}

export interface TypeStep {
  readonly key: string;
  readonly size: string;
  readonly lineHeight: string;
}

export interface TailwindTheme {
  /** The base unit every spacing utility multiplies (`p-4` is 4 x this). */
  readonly spacingUnit: string;
  readonly breakpoints: readonly ThemeStep[];
  readonly containers: readonly ThemeStep[];
  readonly type: readonly TypeStep[];
  readonly fontWeights: readonly ThemeStep[];
  readonly leadings: readonly ThemeStep[];
  readonly trackings: readonly ThemeStep[];
  readonly radii: readonly ThemeStep[];
  readonly shadows: readonly ThemeStep[];
  readonly eases: readonly ThemeStep[];
  readonly animations: readonly ThemeStep[];
  readonly defaultDuration: string;
  readonly defaultEase: string;
}

const COMMENT = /\/\*[\s\S]*?\*\//g;

// The text between the braces of the first `@theme` block, nesting respected.
function themeBody(css: string): string {
  const match = /@theme[^{]*\{/.exec(css);
  if (!match) throw new Error('The stylesheet has no @theme block');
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

function variables(css: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const piece of themeBody(css.replace(COMMENT, '')).split(';')) {
    const colon = piece.indexOf(':');
    const name = piece.slice(0, colon).trim();
    if (colon !== -1 && name.startsWith('--')) {
      found.set(
        name,
        piece
          .slice(colon + 1)
          .replaceAll(/\s+/g, ' ')
          .trim(),
      );
    }
  }
  return found;
}

function group(all: Map<string, string>, prefix: string): ThemeStep[] {
  return [...all]
    .filter(
      ([name]) => name.startsWith(`--${prefix}-`) && !name.slice(prefix.length + 3).includes('--'),
    )
    .map(([name, value]) => ({ key: name.slice(prefix.length + 3), value }));
}

function required(all: Map<string, string>, name: string): string {
  const value = all.get(name);
  if (value === undefined) throw new Error(`The Tailwind theme has no ${name}`);
  return value;
}

// A line height the theme writes as a calculation (`calc(1.25 / 0.875)`) is shown as the number it is.
export function lineHeightValue(raw: string): string {
  const calculation = /^calc\(\s*([\d.]+)\s*\/\s*([\d.]+)\s*\)$/.exec(raw);
  if (!calculation) return raw;
  return String(Number((Number(calculation[1]) / Number(calculation[2])).toFixed(4)));
}

export function readTailwindTheme(themeCss: string): TailwindTheme {
  const all = variables(themeCss);
  const type = group(all, 'text')
    .filter((step) => !step.key.startsWith('shadow'))
    .map((step) => ({
      key: step.key,
      size: step.value,
      lineHeight: lineHeightValue(required(all, `--text-${step.key}--line-height`)),
    }));
  return {
    spacingUnit: required(all, '--spacing'),
    breakpoints: group(all, 'breakpoint'),
    containers: group(all, 'container'),
    type,
    fontWeights: group(all, 'font-weight'),
    leadings: group(all, 'leading'),
    trackings: group(all, 'tracking'),
    radii: group(all, 'radius'),
    shadows: group(all, 'shadow'),
    eases: group(all, 'ease'),
    animations: group(all, 'animate'),
    defaultDuration: required(all, '--default-transition-duration'),
    defaultEase: required(all, '--default-transition-timing-function'),
  };
}
