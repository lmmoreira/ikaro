import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { classNames } from '../../tokens/class-lists';

// What the app's source says about layering, icons, motion and palette use (TD78 Story 6a). Tailwind
// defines no z-index scale and no icon list, so these foundations are enumerated from the source
// itself and compared with the tables the entries publish: a value used in code and missing from
// its table fails, and so does a listed value no code uses any more. A static reader: a class built
// from a variable is not seen.
export interface SourceFile {
  /** Path relative to `apps/web`. */
  readonly path: string;
  readonly source: string;
}

const SOURCE_FOLDERS = ['app', 'features', 'shared', 'shells'];

// A sorted copy: the lib this project compiles against has no `toSorted`.
function sorted<T>(items: readonly T[], compare: (a: T, b: T) => number): T[] {
  const copy = [...items];
  copy.sort(compare);
  return copy;
}

const byText = (a: string, b: string): number => a.localeCompare(b);

const TEST_FILE = /\.(spec|stories)\.tsx?$/;

function walk(directory: string, extensions: readonly string[], found: string[]): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'e2e') walk(path, extensions, found);
    } else if (
      extensions.some((extension) => entry.name.endsWith(extension)) &&
      !entry.name.endsWith('.d.ts') &&
      !TEST_FILE.test(entry.name)
    ) {
      found.push(path);
    }
  }
}

function read(webRoot: string, extensions: readonly string[]): SourceFile[] {
  const paths: string[] = [];
  for (const folder of SOURCE_FOLDERS) walk(join(webRoot, folder), extensions, paths);
  return sorted(paths, byText).map((path) => ({
    path: relative(webRoot, path),
    source: readFileSync(path, 'utf8'),
  }));
}

/** Every component source file of the app: no spec, no story, no e2e. */
export function readSourceFiles(webRoot: string): SourceFile[] {
  return read(webRoot, ['.tsx']);
}

/** Every module that can import an icon: components and the `.ts` nav and model files. */
export function readIconModules(webRoot: string): SourceFile[] {
  return read(webRoot, ['.ts', '.tsx']);
}

/** A value, how often the source uses it, and in how many files. */
export interface Usage {
  readonly value: string;
  readonly uses: number;
  readonly files: readonly string[];
}

function tally(found: readonly (readonly [string, string])[]): Usage[] {
  const byValue = new Map<string, { uses: number; files: Set<string> }>();
  for (const [value, file] of found) {
    const entry = byValue.get(value) ?? { uses: 0, files: new Set<string>() };
    entry.uses += 1;
    entry.files.add(file);
    byValue.set(value, entry);
  }
  return [...byValue].map(([value, { uses, files }]) => ({
    value,
    uses,
    files: sorted([...files], byText),
  }));
}

// A class name without its variant prefixes (`md:hover:z-10` is `z-10`).
function utility(name: string): string {
  return name.slice(name.lastIndexOf(':') + 1);
}

function utilities(file: SourceFile): string[] {
  return classNames(file.source).map(utility);
}

/** Every z-index the source sets (`z-10`, `z-[70]`), as the number. */
export function scanZIndex(files: readonly SourceFile[]): Usage[] {
  const found = tally(
    files.flatMap((file) =>
      utilities(file).flatMap((name) => {
        const value = /^z-(\d+|\[(\d+)\])$/.exec(name);
        return value ? [[value[2] ?? value[1], file.path] as const] : [];
      }),
    ),
  );
  return sorted(found, (a, b) => Number(a.value) - Number(b.value));
}

interface LucideImport {
  /** The name the library exports. */
  readonly exported: string;
  /** The name the file draws it under (`Check as Tick` is `Tick`). */
  readonly local: string;
}

const LUCIDE_IMPORT = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]lucide-react['"]/g;
const COMPONENT_NAME = /^[A-Z]\w*$/;

function lucideImports(source: string): LucideImport[] {
  const found: LucideImport[] = [];
  for (const [, list] of source.matchAll(LUCIDE_IMPORT)) {
    for (const part of list.split(',')) {
      const item = part.trim();
      // A type-only specifier (`type LucideIcon`) is not an icon drawn at runtime.
      if (item.startsWith('type ')) continue;
      const [exported, local = exported] = item.split(' as ').map((name) => name.trim());
      if (COMPONENT_NAME.test(exported) && COMPONENT_NAME.test(local)) {
        found.push({ exported, local });
      }
    }
  }
  return found;
}

/** Every icon imported from `lucide-react`, by the name the library exports. */
export function scanIcons(files: readonly SourceFile[]): Usage[] {
  const found = tally(
    files.flatMap((file) =>
      lucideImports(file.source).map(({ exported }) => [exported, file.path] as const),
    ),
  );
  return sorted(found, (a, b) => byText(a.value, b.value));
}

// `h-4`, `size-4` (a step of Tailwind's 4px scale) and `h-[18px]`, `size-[1.5rem]` (an arbitrary
// length), as CSS px.
const SCALE_CLASS = /(?<![-\w:])(?:size|h)-(\d+(?:\.\d+)?)(?![-\w])/g;
const LENGTH_CLASS = /(?<![-\w:])(?:size|h)-\[(\d+(?:\.\d+)?)(px|rem)\](?![-\w])/g;

function sizesOf(attributes: string): Set<string> {
  const sizes = new Set<string>();
  for (const [, units] of attributes.matchAll(SCALE_CLASS)) {
    sizes.add(`${Number(units) * 4}px`);
  }
  for (const [, length, unit] of attributes.matchAll(LENGTH_CLASS)) {
    sizes.add(`${unit === 'rem' ? Number(length) * 16 : Number(length)}px`);
  }
  for (const [, pixels] of attributes.matchAll(/\bsize=\{(\d+)\}/g)) sizes.add(`${pixels}px`);
  return sizes;
}

/** The sizes icons are drawn at: `h-4 w-4`, `size-4`, `h-[18px]` classes and `size={16}` props, as CSS px. */
export function scanIconSizes(files: readonly SourceFile[]): Usage[] {
  const found: (readonly [string, string])[] = [];
  for (const file of files) {
    const icons = lucideImports(file.source).map(({ local }) => local);
    if (icons.length === 0) continue;
    const tag = new RegExp(String.raw`<(?:${icons.join('|')})\b([^>]*?)/?>`, 'g');
    for (const [, attributes] of file.source.matchAll(tag)) {
      for (const size of sizesOf(attributes)) found.push([size, file.path]);
    }
  }
  return sorted(tally(found), (a, b) => Number.parseFloat(a.value) - Number.parseFloat(b.value));
}

const TRANSITION = /^transition(?:-(?:all|colors|opacity|shadow|transform|none|\[[^\]]+\]))?$/;

/** The motion utilities the source uses: durations, transition properties, easings, animations. */
export interface MotionScan {
  readonly durations: readonly Usage[];
  readonly transitions: readonly Usage[];
  readonly easings: readonly Usage[];
  readonly animations: readonly Usage[];
  /** Files that guard motion with `motion-reduce:` or `motion-safe:`. */
  readonly reducedMotionGuards: readonly string[];
}

export function scanMotion(files: readonly SourceFile[]): MotionScan {
  const matching = (test: RegExp): Usage[] =>
    sorted(
      tally(
        files.flatMap((file) =>
          utilities(file)
            .filter((name) => test.test(name))
            .map((name) => [name, file.path] as const),
        ),
      ),
      (a, b) => a.value.localeCompare(b.value, 'en', { numeric: true }),
    );
  return {
    durations: matching(/^duration-(\d+|\[[^\]]+\])$/),
    transitions: matching(TRANSITION),
    easings: matching(/^ease-[a-z-]+$/),
    animations: matching(/^animate-[a-z-]+$/),
    reducedMotionGuards: files
      .filter((file) =>
        classNames(file.source).some((name) => /(^|:)motion-(reduce|safe):/.test(name)),
      )
      .map((file) => file.path),
  };
}

const PALETTE_PROPERTIES = new Set([
  'bg',
  'text',
  'border',
  'ring',
  'divide',
  'fill',
  'stroke',
  'outline',
  'from',
  'via',
  'to',
]);
const PALETTE_FAMILIES = new Set([
  'red',
  'orange',
  'amber',
  'yellow',
  'lime',
  'green',
  'emerald',
  'teal',
  'cyan',
  'sky',
  'blue',
  'indigo',
  'violet',
  'purple',
  'fuchsia',
  'pink',
  'rose',
  'slate',
  'gray',
  'zinc',
  'neutral',
  'stone',
]);
const PALETTE_STEP = /^([a-z]+)-\d{2,3}$/;

// `text-gray-500/60` is `gray-500`; `bg-white` is `white`; anything else is not a palette utility.
function paletteStep(name: string): string | undefined {
  const dash = name.indexOf('-');
  if (dash < 0 || !PALETTE_PROPERTIES.has(name.slice(0, dash))) return undefined;
  const [step, alpha] = name.slice(dash + 1).split('/');
  if (alpha !== undefined && !/^\d+$/.test(alpha)) return undefined;
  if (step === 'white' || step === 'black') return step;
  const family = PALETTE_STEP.exec(step)?.[1];
  return family !== undefined && PALETTE_FAMILIES.has(family) ? step : undefined;
}

/** The raw palette steps feature code draws instead of a token (`text-gray-500`, `bg-white`). */
export function scanPalette(files: readonly SourceFile[]): Usage[] {
  const found = tally(
    files.flatMap((file) =>
      utilities(file).flatMap((name) => {
        const step = paletteStep(name);
        return step ? [[step, file.path] as const] : [];
      }),
    ),
  );
  return sorted(found, (a, b) => b.uses - a.uses);
}

export interface TableDiff {
  /** Used in the source, absent from the table. */
  readonly unlisted: readonly string[];
  /** In the table, no longer used in the source. */
  readonly unused: readonly string[];
}

/** Compares what the source uses with what a foundation table lists. */
export function diffAgainstTable(used: readonly Usage[], listed: readonly string[]): TableDiff {
  const usedValues = new Set(used.map((usage) => usage.value));
  const listedValues = new Set(listed);
  return {
    unlisted: sorted(
      [...usedValues].filter((value) => !listedValues.has(value)),
      byText,
    ),
    unused: sorted(
      [...listedValues].filter((value) => !usedValues.has(value)),
      byText,
    ),
  };
}

/** The files that draw an inline `<svg>` instead of a `lucide-react` icon. */
export function scanInlineSvg(files: readonly SourceFile[]): Usage[] {
  return tally(
    files
      .filter((file) => /<svg\b/.test(file.source))
      .map((file) => [file.path, file.path] as const),
  );
}
