// TD78-S14: the gate that keeps journeys and prototypes consistent. Manifests and the files they
// generate, listed screens, relative links, English paths, and no hand-written colour or pasted
// shell in new prototype work. Existing `journeys/` files are never judged for colour or shell.
//
// Known limits: CSS files outside new work are not scanned; a file added and merged clean is not
// judged again when it is edited later; see also `journeys/journey-html-rules.ts`.
import { posix } from 'node:path';
import { countInlineStyles, hexColours, htmlLinkTargets } from '../journey-inventory-scan';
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
  cssHexColours,
  literalStyleColour,
  markdownTargets,
  pastedShell,
  shellLandmarks,
} from '../journeys/journey-html-rules';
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

function loadAll(reader: ManifestReader): {
  manifests: JourneyManifest[];
  findings: Finding[];
} {
  const manifests: JourneyManifest[] = [];
  const findings: Finding[] = [];
  for (const path of manifestPaths(reader)) {
    try {
      manifests.push(loadManifest(path, reader));
    } catch (error) {
      if (!(error instanceof ManifestError)) throw error;
      findings.push(finding(path, error.problems.join('; ')));
    }
  }
  return { manifests, findings };
}

function generatedFindings(reader: ManifestReader): Finding[] {
  try {
    return [...generateOutputs(reader)]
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

function unlistedScreens(files: string[], manifests: JourneyManifest[]): string[] {
  const listed = new Set(
    manifests.flatMap((manifest) =>
      manifest.screens.map((screen) => `${manifest.prototypeDir}/${screen.file}`),
    ),
  );
  const frozen = manifests.filter(isFrozen).map((manifest) => `${manifest.prototypeDir}/`);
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
  const known = new Set(files);
  for (const file of files) {
    for (let dir = posix.dirname(file); dir !== '.'; dir = posix.dirname(dir)) known.add(dir);
  }
  return files
    .filter((file) => LINKED_DOC.test(file))
    .flatMap((file) => {
      const text = reader.read(file);
      const targets = file.endsWith('.md') ? markdownTargets(text) : htmlLinkTargets(text);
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

function englishPathFindings(input: JourneyIntegrityInput): Finding[] {
  const { change } = input;
  if (change.status !== 'resolved') return [];
  const words = new Set(input.portugueseWords);
  return [...change.added, ...change.renames.keys()]
    .filter((path) => PROTOTYPE_PATH.test(path))
    .flatMap((path) => {
      const word = wordsOf(path).find((candidate) => words.has(candidate));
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
      if (file.endsWith('.css')) return colourFindings(file, cssHexColours(text)[0], undefined);
      const { authored, problems } = stripShells(text, source);
      const pasted = pastedShell(authored, landmarks);
      return [
        ...problems.map((problem) => finding(file, problem)),
        ...colourFindings(file, hexColours(authored)[0], literalStyleColour(authored)),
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

function colourFindings(file: string, hex?: string, literal?: string): Finding[] {
  const advice = 'use a design token (design-system/tokens/).';
  return [
    ...(hex ? [finding(file, `Hand-written colour ${hex}: ${advice}`)] : []),
    ...(literal ? [finding(file, `Literal colour in "${literal}": ${advice}`)] : []),
  ];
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
  const { manifests, findings } = loadAll(reader);
  if (findings.length === 0 && manifests.length > 0) findings.push(...generatedFindings(reader));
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
  const frozen = manifests.filter(isFrozen).map((manifest) => `${manifest.prototypeDir}/`);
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
