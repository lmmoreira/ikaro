// `journey-inventory`: writes the journey inventory (JSON and a short markdown summary) from the
// working tree. Same shape as `docs-for.ts`: an exported runner for the spec and a thin entry point.
//
//   journey-inventory [--out-dir <dir>]   write inventory.json and inventory.md (default: docs/design-system)
//   journey-inventory --stdout            print the JSON instead of writing files
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { englishNamesPolicy, type EnglishNamesPolicyFile } from './detectors/english-names';
import {
  buildInventory,
  renderInventoryJson,
  renderInventoryMarkdown,
  type InventoryReader,
} from './journey-inventory';
import { compareText } from './journey-inventory-scan';

export interface JourneyInventoryIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

const USAGE = 'usage: journey-inventory [--out-dir <dir> | --stdout]';
const DEFAULT_OUT_DIR = 'docs/design-system';
const WALKED_ROOTS = ['journeys', 'plan', 'td', 'archive/td', 'apps/web'];
const SINGLE_FILES = ['docs/ANTI_PATTERNS.md'];
const SKIPPED_DIRECTORIES = new Set([
  'node_modules',
  '.next',
  'coverage',
  'dist',
  'test-results',
  'playwright-report',
]);

function walk(rootDir: string, directory: string, found: string[]): void {
  const entries = readdirSync(join(rootDir, directory), { withFileTypes: true });
  for (const entry of entries.sort((left, right) => compareText(left.name, right.name))) {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) walk(rootDir, path, found);
    } else if (entry.isFile()) {
      found.push(path);
    }
  }
}

export function fileSystemReader(rootDir: string): InventoryReader {
  const found: string[] = [];
  for (const root of WALKED_ROOTS) if (existsSync(join(rootDir, root))) walk(rootDir, root, found);
  found.push(...SINGLE_FILES.filter((path) => existsSync(join(rootDir, path))));
  const files = found.sort(compareText);
  return {
    files: () => files,
    read: (path) => readFileSync(resolve(rootDir, path), 'utf8'),
    size: (path) => statSync(resolve(rootDir, path)).size,
    exists: (path) => existsSync(resolve(rootDir, path)),
  };
}

function parse(argv: string[]): { outDir: string | null } {
  if (argv.length === 0) return { outDir: DEFAULT_OUT_DIR };
  if (argv.length === 1 && argv[0] === '--stdout') return { outDir: null };
  if (argv.length === 2 && argv[0] === '--out-dir') return { outDir: argv[1] };
  throw new Error(USAGE);
}

function loadWords(rootDir: string): string[] {
  const policy = JSON.parse(
    readFileSync(resolve(rootDir, 'packages/architecture-check/architecture-policy.json'), 'utf8'),
  ) as EnglishNamesPolicyFile;
  return englishNamesPolicy(policy).words;
}

// Returns the process exit code: 0 on success, 2 on a usage or input error.
export function runJourneyInventory(
  argv: string[],
  rootDir: string,
  io: JourneyInventoryIo,
  makeReader: (rootDir: string) => InventoryReader = fileSystemReader,
): number {
  try {
    const { outDir } = parse(argv);
    const reader = makeReader(rootDir);
    const inventory = buildInventory(reader, loadWords(rootDir));
    if (inventory.totals.prototypeHtml === 0) {
      throw new Error(
        'No prototype HTML files found under journeys/: refusing to write an empty inventory.',
      );
    }
    if (outDir === null) {
      io.stdout(renderInventoryJson(inventory));
      return 0;
    }
    const target = resolve(rootDir, outDir);
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'inventory.json'), renderInventoryJson(inventory));
    writeFileSync(join(target, 'inventory.md'), renderInventoryMarkdown(inventory));
    io.stdout(`wrote ${outDir}/inventory.json and ${outDir}/inventory.md\n`);
    return 0;
  } catch (error) {
    io.stderr(`${(error as Error).message}\n`);
    return 2;
  }
}

if (require.main === module) {
  const rootDir = resolve(__dirname, '../../..');
  process.exitCode = runJourneyInventory(process.argv.slice(2), rootDir, {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
}
