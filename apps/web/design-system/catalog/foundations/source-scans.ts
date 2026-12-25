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

function walk(directory: string, found: string[]): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'e2e') walk(path, found);
    } else if (/\.tsx$/.test(entry.name) && !/\.(spec|stories)\.tsx$/.test(entry.name)) {
      found.push(path);
    }
  }
}

/** Every component source file of the app: no spec, no story, no e2e. */
export function readSourceFiles(webRoot: string): SourceFile[] {
  const paths: string[] = [];
  for (const folder of SOURCE_FOLDERS) walk(join(webRoot, folder), paths);
  return paths
    .sort()
    .map((path) => ({ path: relative(webRoot, path), source: readFileSync(path, 'utf8') }));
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
    files: [...files].sort(),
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
  return tally(
    files.flatMap((file) =>
      utilities(file).flatMap((name) => {
        const value = /^z-(\d+|\[(\d+)\])$/.exec(name);
        return value ? [[value[2] ?? value[1], file.path] as const] : [];
      }),
    ),
  ).sort((a, b) => Number(a.value) - Number(b.value));
}

function lucideImports(source: string): string[] {
  const names: string[] = [];
  for (const [, list] of source.matchAll(
    /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['"]lucide-react['"]/g,
  )) {
    for (const part of list.split(',')) {
      const name = part
        .replace(/^\s*type\s+/, '')
        .split(/\s+as\s+/)[0]
        .trim();
      if (/^[A-Z]\w*$/.test(name)) names.push(name);
    }
  }
  return names;
}

/** Every icon imported from `lucide-react`, by the name the library exports. */
export function scanIcons(files: readonly SourceFile[]): Usage[] {
  return tally(
    files.flatMap((file) => lucideImports(file.source).map((name) => [name, file.path] as const)),
  ).sort((a, b) => a.value.localeCompare(b.value));
}

/** The sizes icons are drawn at: `h-4 w-4` and `size-4` classes, and `size={16}` props, as CSS px. */
export function scanIconSizes(files: readonly SourceFile[]): Usage[] {
  const found: (readonly [string, string])[] = [];
  for (const file of files) {
    const icons = lucideImports(file.source);
    if (icons.length === 0) continue;
    const tag = new RegExp(`<(?:${icons.join('|')})\\b([^>]*?)/?>`, 'g');
    for (const [, attributes] of file.source.matchAll(tag)) {
      const sizes = new Set<string>();
      for (const [, units] of attributes.matchAll(/(?<![-\w:])size-(\d+(?:\.\d+)?)(?![-\w])/g)) {
        sizes.add(`${Number(units) * 4}px`);
      }
      for (const [, units] of attributes.matchAll(/(?<![-\w:])h-(\d+(?:\.\d+)?)(?![-\w])/g)) {
        sizes.add(`${Number(units) * 4}px`);
      }
      for (const [, pixels] of attributes.matchAll(/\bsize=\{(\d+)\}/g)) sizes.add(`${pixels}px`);
      for (const size of sizes) found.push([size, file.path]);
    }
  }
  return tally(found).sort((a, b) => parseFloat(a.value) - parseFloat(b.value));
}

const TRANSITION = /^transition(?:-(?:all|colors|opacity|shadow|transform|none))?$/;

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
    tally(
      files.flatMap((file) =>
        utilities(file)
          .filter((name) => test.test(name))
          .map((name) => [name, file.path] as const),
      ),
    ).sort((a, b) => a.value.localeCompare(b.value, 'en', { numeric: true }));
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

const PALETTE_UTILITY =
  /^(?:bg|text|border|ring|divide|fill|stroke|outline|from|via|to)-((?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}|white|black)(?:\/\d+)?$/;

/** The raw palette steps feature code draws instead of a token (`text-gray-500`, `bg-white`). */
export function scanPalette(files: readonly SourceFile[]): Usage[] {
  return tally(
    files.flatMap((file) =>
      utilities(file).flatMap((name) => {
        const step = PALETTE_UTILITY.exec(name)?.[1];
        return step ? [[step, file.path] as const] : [];
      }),
    ),
  ).sort((a, b) => b.uses - a.uses);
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
    unlisted: [...usedValues].filter((value) => !listedValues.has(value)).sort(),
    unused: [...listedValues].filter((value) => !usedValues.has(value)).sort(),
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
