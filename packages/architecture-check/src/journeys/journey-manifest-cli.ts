// `journey-manifest`: rewrites what each journey manifest generates (hub, journey tables, README
// index row). Same shape as `journey-inventory-cli.ts`: an exported runner and a thin entry point.
//
//   journey-manifest            write the generated files
//   journey-manifest --check    write nothing; exit 1 when a generated file is out of date
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadManifest, type JourneyManifest, type ManifestReader } from './journey-manifest';
import {
  renderHub,
  renderPagesTable,
  renderPrototypeTable,
  replaceIndexRow,
  replaceRegion,
} from './journey-manifest-render';

export interface JourneyManifestIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

const USAGE = 'usage: journey-manifest [--check]';
const README = 'journeys/README.md';

export function fileSystemManifestReader(rootDir: string): ManifestReader {
  const list = (folder: string): string[] => {
    if (!existsSync(join(rootDir, folder))) return [];
    return readdirSync(join(rootDir, folder), { withFileTypes: true })
      .flatMap((entry) => {
        const path = `${folder}/${entry.name}`;
        return entry.isDirectory() ? list(path) : [path];
      })
      .sort();
  };
  return {
    read: (path) => readFileSync(resolve(rootDir, path), 'utf8'),
    exists: (path) => existsSync(resolve(rootDir, path)),
    list,
  };
}

// Every file the manifests generate, with the content it should have.
export function generateOutputs(reader: ManifestReader): Map<string, string> {
  const paths = reader.list('journeys').filter((path) => path.endsWith('.manifest.json'));
  if (paths.length === 0) throw new Error('No journey manifest found under journeys/.');
  const outputs = new Map<string, string>();
  let readme = reader.read(README);
  for (const path of paths) {
    const manifest = loadManifest(path, reader);
    readme = replaceIndexRow(readme, manifest);
    for (const [file, content] of journeyOutputs(manifest, path, reader)) {
      outputs.set(file, content);
    }
  }
  outputs.set(README, readme);
  return outputs;
}

function journeyOutputs(
  manifest: JourneyManifest,
  path: string,
  reader: ManifestReader,
): [string, string][] {
  const doc = `journeys/${manifest.id}.md`;
  const withPages = replaceRegion(reader.read(doc), 'pages', renderPagesTable(manifest));
  const tables = replaceRegion(withPages, 'prototype', renderPrototypeTable(manifest));
  if (manifest.lifecycle === 'retired') return [[doc, tables]];
  return [
    [doc, tables],
    [`${manifest.prototypeDir}/index.html`, renderHub(manifest, path)],
  ];
}

// Returns the process exit code: 0 up to date or written, 1 stale under --check, 2 on a usage or
// input error.
export function runJourneyManifest(argv: string[], rootDir: string, io: JourneyManifestIo): number {
  try {
    if (argv.length > 1 || (argv.length === 1 && argv[0] !== '--check')) throw new Error(USAGE);
    const reader = fileSystemManifestReader(rootDir);
    const stale = [...generateOutputs(reader)].filter(
      ([file, content]) => !reader.exists(file) || reader.read(file) !== content,
    );
    if (argv[0] === '--check') {
      for (const [file] of stale) io.stderr(`out of date: ${file}\n`);
      return stale.length > 0 ? 1 : 0;
    }
    for (const [file, content] of stale) {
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
