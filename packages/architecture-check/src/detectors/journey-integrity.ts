// TD78-S14: the gate that keeps journeys and prototypes consistent. Manifests and the files they
// generate, listed screens, relative links, English paths, and no hand-written colour or pasted
// shell in new prototype work. Existing `journeys/` files are never judged for colour or shell.
//
// Known limits: CSS files outside new work are not scanned; a file added and merged clean is not
// judged again when it is edited later; see also `journeys/journey-html-rules.ts`.
import { posix } from 'node:path';
import { countInlineStyles, hexColours } from '../journey-inventory-scan';
import {
  JOURNEY_BASELINE_FILE,
  type JourneyChangeContext,
} from '../journeys/journey-change-context';
import {
  isFrozen,
  loadManifest,
  ManifestError,
  type JourneyManifest,
  type ManifestReader,
} from '../journeys/journey-manifest';
import {
  literalCssColour,
  literalHtmlColour,
  type ColourFinding,
} from '../journeys/journey-colours';
import { markdownTargets, readHtml } from '../journeys/journey-document';
import { pastedShell, shellLandmarks } from '../journeys/journey-html-rules';
import { generateOutputs, manifestPaths } from '../journeys/journey-manifest-outputs';
import { stripShells, type ShellSource } from '../journeys/journey-shells';
import type { Finding, ScanResult } from '../model';
import { wordsOf } from './english-names';

const RULE = 'journey-integrity';
const POLICY_FILE = 'packages/architecture-check/architecture-policy.json';
const SHELLS = 'design-system/shells/';
const PROTOTYPE_PATH = /^(?:journeys\/[^/]+\/prototypes|prototypes)\//;
const LINKED_DOC = /^(?:journeys|prototypes)\/.+\.(?:html|md)$/;

export interface JourneyIntegrityException {
  path: string;
  rationale: string;
  owner: string;
  reviewBy: string;
}

export interface JourneyIntegrityInput {
  // Every file of the working tree that git does not ignore.
  files: string[];
  reader: ManifestReader;
  baseline: string[];
  portugueseWords: string[];
  exceptions: JourneyIntegrityException[];
  change: JourneyChangeContext;
}

export interface ColourTotals {
  hex: number;
  inlineStyles: number;
}

export interface JourneyIntegrityResult extends ScanResult {
  totals: { all: ColourTotals; nonFrozen: ColourTotals };
}

function finding(file: string, message: string): Finding {
  return { rule: RULE, file, line: 1, message };
}

function loadAll(
  reader: ManifestReader,
  tolerated: ReadonlySet<string>,
): {
  manifests: JourneyManifest[];
  findings: Finding[];
} {
  const manifests: JourneyManifest[] = [];
  const findings: Finding[] = [];
  for (const path of manifestPaths(reader)) {
    try {
      manifests.push(loadManifest(path, reader, tolerated));
    } catch (error) {
      if (!(error instanceof ManifestError)) throw error;
      findings.push(finding(path, error.problems.join('; ')));
    }
  }
  return { manifests, findings };
}

function generatedFindings(reader: ManifestReader, tolerated: ReadonlySet<string>): Finding[] {
  try {
    return [...generateOutputs(reader, tolerated)]
      .filter(([file, content]) => !reader.exists(file) || reader.read(file) !== content)
      .map(([file]) =>
        finding(
          file,
          'This file is generated from a journey manifest and is out of date or was edited by hand. Change the manifest, then run `pnpm --filter @ikaro/architecture-check journey-manifest`.',
        ),
      );
  } catch (error) {
    return [finding('journeys/README.md', (error as Error).message)];
  }
}

function isScreen(path: string): boolean {
  return (
    PROTOTYPE_PATH.test(path) && path.endsWith('.html') && posix.basename(path) !== 'index.html'
  );
}

// History: a built or retired prototype, and a folder a journey's prototype moved out of.
function frozenFolders(manifests: JourneyManifest[]): string[] {
  return manifests.flatMap((manifest) => [
    ...(isFrozen(manifest) ? [`${manifest.prototypeDir}/`] : []),
    ...(manifest.historyDir ? [`${manifest.historyDir}/`] : []),
  ]);
}

function unlistedScreens(files: string[], manifests: JourneyManifest[]): string[] {
  const listed = new Set(
    manifests.flatMap((manifest) =>
      manifest.screens.map((screen) => `${manifest.prototypeDir}/${screen.file}`),
    ),
  );
  const frozen = frozenFolders(manifests);
  return files.filter(
    (file) => isScreen(file) && !listed.has(file) && !frozen.some((dir) => file.startsWith(dir)),
  );
}

function baselineFindings(input: JourneyIntegrityInput, unlisted: string[]): Finding[] {
  const { baseline, change } = input;
  const findings: Finding[] = [];
  const missing = new Set(unlisted);
  const rows = new Set(baseline);
  for (const path of unlisted.filter((file) => !rows.has(file))) {
    findings.push(
      finding(path, 'This screen is in no journey manifest. List it in the journey manifest.'),
    );
  }
  for (const path of baseline.filter((row) => !missing.has(row))) {
    findings.push(
      finding(
        JOURNEY_BASELINE_FILE,
        `"${path}" is gone, listed in a manifest or in a frozen journey; remove its row.`,
      ),
    );
  }
  if (change.status !== 'resolved' || !change.baseBaseline) return findings;
  const before = new Set(change.baseBaseline);
  for (const path of baseline) {
    if (before.has(path) || before.has(change.renames.get(path) ?? '')) continue;
    findings.push(
      finding(
        JOURNEY_BASELINE_FILE,
        `"${path}" was added to the baseline; the baseline only shrinks. List the screen in a journey manifest.`,
      ),
    );
  }
  return findings;
}

function linkFindings({ files, reader }: JourneyIntegrityInput): Finding[] {
  const known = new Set([...files, '.']);
  for (const file of files) {
    for (let dir = posix.dirname(file); dir !== '.'; dir = posix.dirname(dir)) known.add(dir);
  }
  return files
    .filter((file) => LINKED_DOC.test(file))
    .flatMap((file) => {
      const text = reader.read(file);
      const targets = file.endsWith('.md') ? markdownTargets(text) : readHtml(text).links;
      return [...new Set(targets)]
        .filter((target) => {
          const path = posix.join(posix.dirname(file), safeDecode(target)).replace(/\/$/, '');
          return !known.has(path);
        })
        .map((target) => finding(file, `Broken relative link: ${target}`));
    });
}

function safeDecode(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

// The part of a new path that is new: a folder that already held files keeps its old name.
function newPart(path: string, existing: Set<string>): string {
  for (let dir = posix.dirname(path); dir !== '.'; dir = posix.dirname(dir)) {
    if (existing.has(dir)) return path.slice(dir.length + 1);
  }
  return path;
}

function englishPathFindings(input: JourneyIntegrityInput): Finding[] {
  const { change, files } = input;
  if (change.status !== 'resolved') return [];
  const words = new Set(input.portugueseWords);
  const arrived = [...change.added, ...change.renames.keys()];
  const fresh = new Set(arrived);
  const existing = new Set<string>();
  const before = [
    ...files.filter((candidate) => !fresh.has(candidate)),
    ...change.renames.values(),
  ];
  for (const file of before) {
    for (let dir = posix.dirname(file); dir !== '.'; dir = posix.dirname(dir)) existing.add(dir);
  }
  return arrived
    .filter((path) => PROTOTYPE_PATH.test(path))
    .flatMap((path) => {
      const word = wordsOf(newPart(path, existing)).find((candidate) => words.has(candidate));
      return word
        ? [finding(path, `This path has the Portuguese word "${word}": name it in English.`)]
        : [];
    });
}

function shellSource({ reader }: JourneyIntegrityInput): ShellSource {
  const manifest = `${SHELLS}shells.manifest.json`;
  const variants = reader.exists(manifest)
    ? (JSON.parse(reader.read(manifest)) as { variants: ShellSource['variants'] }).variants
    : [];
  return { variants, read: (file) => reader.read(`${SHELLS}${file}`) };
}

// A page `pnpm design-system:screens` wrote: its colours are the ones the real components emit, and
// `generate-screen-files.spec.tsx` fails a page that claims this header without being such a render.
// The colours cannot become tokens here: they are fixed inside shipped components (the feedback
// message's palette, the day strip's shadow), and changing those changes the tenant hotsite.
const EXPORTED_PAGE =
  /^<!DOCTYPE html>\n<!-- Generated by `pnpm design-system:screens` from apps\/web\/design-system\/spec-screens\/\. Do not edit\. -->\n/;

function isExportedPage(file: string, text: string): boolean {
  return file.startsWith('prototypes/') && EXPORTED_PAGE.test(text);
}

// New work: everything under `prototypes/`, and a file added under `journeys/`.
function isNewWork(file: string, change: JourneyChangeContext): boolean {
  if (!/\.(?:html|css)$/.test(file)) return false;
  if (file.startsWith('prototypes/')) return true;
  return change.status === 'resolved' && file.startsWith('journeys/') && change.added.has(file);
}

function styleFindings(input: JourneyIntegrityInput): Finding[] {
  const source = shellSource(input);
  const landmarks = shellLandmarks(
    input.files
      .filter((file) => file.startsWith(SHELLS) && file.endsWith('.html'))
      .map((file) => input.reader.read(file)),
  );
  return input.files
    .filter((file) => isNewWork(file, input.change))
    .flatMap((file) => {
      const text = input.reader.read(file);
      if (file.endsWith('.css')) return colourFindings(file, literalCssColour(text));
      const { authored, problems } = stripShells(text, source);
      const document = readHtml(authored);
      const pasted = pastedShell(document.classed, landmarks);
      return [
        ...problems.map((problem) => finding(file, problem)),
        ...(isExportedPage(file, text) ? [] : colourFindings(file, literalHtmlColour(document))),
        ...(pasted
          ? [
              finding(
                file,
                `Pasted shell markup ${pasted}: use a \`ds:include\` directive (design-system/README.md).`,
              ),
            ]
          : []),
      ];
    });
}

function colourFindings(file: string, found: ColourFinding | undefined): Finding[] {
  if (!found) return [];
  const message = found.colour
    ? `Hand-written colour ${found.colour} in "${found.declaration}": use a design token (design-system/tokens/).`
    : `This CSS cannot be read, so its colours cannot be checked: "${found.declaration}".`;
  return [finding(file, message)];
}

function totalsOf(files: string[], reader: ManifestReader): ColourTotals {
  return files.reduce(
    (sum, file) => {
      const html = reader.read(file);
      return {
        hex: sum.hex + hexColours(html).length,
        inlineStyles: sum.inlineStyles + countInlineStyles(html),
      };
    },
    { hex: 0, inlineStyles: 0 },
  );
}

// An exception lifts the findings of one exact path; one that lifts nothing fails.
function applyExceptions(findings: Finding[], exceptions: JourneyIntegrityException[]): Finding[] {
  const invalid = exceptions.flatMap((exception) =>
    (['path', 'rationale', 'owner', 'reviewBy'] as const)
      .filter((field) => !exception[field]?.trim())
      .map((field) => finding(POLICY_FILE, `A ${RULE} exception needs a non-empty "${field}".`)),
  );
  const excepted = new Set(exceptions.map((exception) => exception.path));
  const unused = [...excepted]
    .filter((path) => path && !findings.some((item) => item.file === path))
    .map((path) =>
      finding(POLICY_FILE, `The ${RULE} exception for "${path}" matches no finding; remove it.`),
    );
  return [...findings.filter((item) => !excepted.has(item.file)), ...invalid, ...unused];
}

export function checkJourneyIntegrity(input: JourneyIntegrityInput): JourneyIntegrityResult {
  const { files, reader, change } = input;
  const tolerated = new Set(input.baseline);
  const { manifests, findings } = loadAll(reader, tolerated);
  if (findings.length === 0 && manifests.length > 0) {
    findings.push(...generatedFindings(reader, tolerated));
  }
  findings.push(
    ...baselineFindings(input, unlistedScreens(files, manifests)),
    ...linkFindings(input),
    ...englishPathFindings(input),
    ...styleFindings(input),
  );
  if (change.status === 'unresolved' && change.ci) {
    findings.push(
      finding(
        JOURNEY_BASELINE_FILE,
        'The base revision could not be resolved (`git merge-base HEAD origin/main` failed), so new files cannot be told apart. Fetch the full history (`fetch-depth: 0`).',
      ),
    );
  }
  const prototypes = files.filter((file) => PROTOTYPE_PATH.test(file) && file.endsWith('.html'));
  const frozen = frozenFolders(manifests);
  return {
    rule: RULE,
    scannedTargets: files.filter((file) => LINKED_DOC.test(file)).length,
    findings: applyExceptions(findings, input.exceptions),
    totals: {
      all: totalsOf(prototypes, reader),
      nonFrozen: totalsOf(
        prototypes.filter((file) => !frozen.some((dir) => file.startsWith(dir))),
        reader,
      ),
    },
  };
}
