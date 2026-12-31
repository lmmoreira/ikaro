// `journey-manifest`: rewrites what each journey manifest generates (hub, journey tables, README
// index row). Same shape as `journey-inventory-cli.ts`: an exported runner and a thin entry point.
//
//   journey-manifest            write the generated files
//   journey-manifest --check    write nothing; exit 1 when a generated file is out of date
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { JOURNEY_BASELINE_FILE, parseBaseline } from './journey-change-context';
import { fileSystemManifestReader, generateOutputs } from './journey-manifest-outputs';

export interface JourneyManifestIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

const USAGE = 'usage: journey-manifest [--check]';

// Returns the process exit code: 0 up to date or written, 1 stale under --check, 2 on a usage or
// input error.
export function runJourneyManifest(argv: string[], rootDir: string, io: JourneyManifestIo): number {
  try {
    if (argv.length > 1 || (argv.length === 1 && argv[0] !== '--check')) throw new Error(USAGE);
    const reader = fileSystemManifestReader(rootDir);
    const tolerated = new Set(
      reader.exists(JOURNEY_BASELINE_FILE) ? parseBaseline(reader.read(JOURNEY_BASELINE_FILE)) : [],
    );
    const stale = [...generateOutputs(reader, tolerated)].filter(
      ([file, content]) => !reader.exists(file) || reader.read(file) !== content,
    );
    if (argv[0] === '--check') {
      for (const [file] of stale) io.stderr(`out of date: ${file}\n`);
      return stale.length > 0 ? 1 : 0;
    }
    for (const [file, content] of stale) {
      mkdirSync(dirname(resolve(rootDir, file)), { recursive: true });
      writeFileSync(resolve(rootDir, file), content);
      io.stdout(`wrote ${file}\n`);
    }
    return 0;
  } catch (error) {
    io.stderr(`${(error as Error).message}\n`);
    return 2;
  }
}

if (require.main === module) {
  const rootDir = resolve(__dirname, '../../../..');
  process.exitCode = runJourneyManifest(process.argv.slice(2), rootDir, {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
}
