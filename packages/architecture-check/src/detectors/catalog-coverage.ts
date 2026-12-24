import { Node, type Project } from 'ts-morph';
import type { Finding, ScanResult } from '../model';
import { sourceLine } from '../project';

const RULE = 'catalog-coverage';
const POLICY_FILE = 'packages/architecture-check/architecture-policy.json';
export const CATALOG_BASELINE_FILE = 'packages/architecture-check/catalog-coverage-baseline.json';

// The components the catalog must cover: the primitives and the tenant-branded set. A spec and the
// hotsite `.ts` helpers (palette, style) are not components.
const COMPONENT_FILE = /^apps\/web\/shared\/components\/(?:ui|hotsite)\/[^/]+\.tsx$/;
const SPEC_FILE = /\.spec\.tsx$/;
const ENTRY_FOLDER = 'apps/web/design-system/catalog/entries/';
const ENTRY_FILE = /\.entry\.ts$/;

export interface CatalogCoverageException {
  path: string;
  rationale: string;
  owner: string;
  reviewBy: string;
}

/** What the CLI learned from git about this change; absent when the change check is not run. */
export type CatalogChangeContext =
  // `baseBaseline` is the baseline at the base revision, or null when the file did not exist there
  // (the change that introduces it).
  | { status: 'resolved'; changedFiles: string[]; baseBaseline: string[] | null }
  | { status: 'unresolved'; ci: boolean };

export interface CatalogCoveragePolicy {
  repositoryFiles: string[];
  baseline: string[];
  exceptions: CatalogCoverageException[];
  change?: CatalogChangeContext;
}

interface CatalogEntryFile {
  path: string;
  codePaths: string[];
}

function finding(file: string, line: number, message: string): Finding {
  return { rule: RULE, file, line, message };
}

function isComponent(path: string): boolean {
  return COMPONENT_FILE.test(path) && !SPEC_FILE.test(path);
}

// The repository-relative path of an entry file directly inside the entries folder (a fixture
// project roots paths elsewhere). Storybook, the entry spec and the HTML generator read only the
// immediate children of that folder, so a nested file never counts as coverage here either.
function relativeEntryPath(absolute: string): string | undefined {
  const index = absolute.indexOf(ENTRY_FOLDER);
  if (index < 0) return undefined;
  const path = absolute.slice(index);
  return path.slice(ENTRY_FOLDER.length).includes('/') ? undefined : path;
}

// `entry.stories.tsx` is the entry's sibling: a change to either one counts as reviewing it.
function storiesSibling(entryPath: string): string {
  return entryPath.replace(ENTRY_FILE, '.stories.tsx');
}

function stringLiteralValue(node: Node): string | undefined {
  return Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node)
    ? node.getLiteralValue()
    : undefined;
}

function readEntries(web: Project, findings: Finding[]): CatalogEntryFile[] {
  const entries: CatalogEntryFile[] = [];
  for (const sourceFile of web.getSourceFiles()) {
    const path = relativeEntryPath(sourceFile.getFilePath());
    if (!path || !ENTRY_FILE.test(path)) continue;
    const initializer = sourceFile.getVariableDeclaration('entry')?.getInitializer();
    const property = Node.isObjectLiteralExpression(initializer)
      ? initializer.getProperty('codePaths')
      : undefined;
    const array = Node.isPropertyAssignment(property) ? property.getInitializer() : undefined;
    const values = Node.isArrayLiteralExpression(array)
      ? array.getElements().map(stringLiteralValue)
      : undefined;
    if (!values || values.some((value) => value === undefined)) {
      findings.push(
        finding(
          path,
          initializer ? sourceLine(sourceFile, initializer.getStart()) : 1,
          '`export const entry` must be an object literal whose `codePaths` is an array of string literals; the check cannot read this entry, so it cannot tell what it covers.',
        ),
      );
      continue;
    }
    entries.push({ path, codePaths: values as string[] });
  }
  return entries;
}

function exceptionFindings(
  exceptions: CatalogCoverageException[],
  targets: Set<string>,
  covered: Set<string>,
  baseline: Set<string>,
): Finding[] {
  const findings: Finding[] = [];
  for (const exception of exceptions) {
    for (const field of ['path', 'rationale', 'owner', 'reviewBy'] as const) {
      if (!exception[field]?.trim()) {
        findings.push(
          finding(
            POLICY_FILE,
            1,
            `A ${RULE} exception needs a non-empty "${field}" (exact path, rationale, owner and review date; no wildcard): ${JSON.stringify(exception)}.`,
          ),
        );
      }
    }
    if (exception.path?.includes('*')) {
      findings.push(
        finding(
          POLICY_FILE,
          1,
          `A ${RULE} exception names an exact path, not a wildcard: "${exception.path}".`,
        ),
      );
    } else if (exception.path && !targets.has(exception.path)) {
      findings.push(
        finding(
          POLICY_FILE,
          1,
          `The ${RULE} exception for "${exception.path}" matches no component under shared/components/ui or shared/components/hotsite; remove it.`,
        ),
      );
    } else if (covered.has(exception.path) || baseline.has(exception.path)) {
      findings.push(
        finding(
          POLICY_FILE,
          1,
          `"${exception.path}" has a catalog entry or a baseline row, so its ${RULE} exception is dead; remove it.`,
        ),
      );
    }
  }
  return findings;
}

function baselineFindings(
  baseline: string[],
  targets: Set<string>,
  covered: Set<string>,
): Finding[] {
  const findings: Finding[] = [];
  const seen = new Set<string>();
  for (const path of baseline) {
    if (seen.has(path)) {
      findings.push(
        finding(CATALOG_BASELINE_FILE, 1, `"${path}" is listed twice in the baseline.`),
      );
    } else if (!targets.has(path)) {
      findings.push(
        finding(
          CATALOG_BASELINE_FILE,
          1,
          `"${path}" is in the baseline but is not a component under shared/components/ui or shared/components/hotsite (or the file is gone); remove the row.`,
        ),
      );
    } else if (covered.has(path)) {
      findings.push(
        finding(
          CATALOG_BASELINE_FILE,
          1,
          `"${path}" now has a catalog entry; remove its row from the baseline (the baseline only shrinks).`,
        ),
      );
    }
    seen.add(path);
  }
  return findings;
}

function changeFindings(
  change: CatalogChangeContext,
  entries: CatalogEntryFile[],
  targets: Set<string>,
  baseline: string[],
): Finding[] {
  if (change.status === 'unresolved') {
    return change.ci
      ? [
          finding(
            CATALOG_BASELINE_FILE,
            1,
            'The base revision could not be resolved (`git merge-base HEAD origin/main` failed; a shallow checkout has no history), so the change check cannot run. In CI that is a failure, never a silent skip: fetch the full history (`fetch-depth: 0`).',
          ),
        ]
      : [];
  }
  const findings: Finding[] = [];
  const changed = new Set(change.changedFiles);
  for (const entry of entries) {
    const reviewed = changed.has(entry.path) || changed.has(storiesSibling(entry.path));
    if (reviewed) continue;
    for (const codePath of entry.codePaths) {
      if (!targets.has(codePath) || !changed.has(codePath)) continue;
      findings.push(
        finding(
          codePath,
          1,
          `This component changed but its catalog entry did not: update ${entry.path} (or ${storiesSibling(entry.path)}) in the same change, even if only to confirm it still holds.`,
        ),
      );
    }
  }
  if (change.baseBaseline) {
    const before = new Set(change.baseBaseline);
    for (const path of baseline.filter((candidate) => !before.has(candidate))) {
      findings.push(
        finding(
          CATALOG_BASELINE_FILE,
          1,
          `"${path}" was added to the baseline; the baseline only shrinks. Give the component a catalog entry instead.`,
        ),
      );
    }
  }
  return findings;
}

// The catalog is hand-written, so it goes stale unless a build fails when it does: every primitive
// and branded component has a catalog entry, is one of the known gaps in the baseline (which only
// shrinks) or has a reviewed exemption; an entry never points at a file that is gone; and a
// component that changed in this branch changes together with its entry.
export function checkCatalogCoverage(web: Project, policy: CatalogCoveragePolicy): ScanResult {
  const findings: Finding[] = [];
  const entries = readEntries(web, findings);
  const files = new Set(policy.repositoryFiles);
  const targets = new Set(policy.repositoryFiles.filter(isComponent));
  const covered = new Set(entries.flatMap((entry) => entry.codePaths));
  const baseline = new Set(policy.baseline);
  const excepted = new Set(policy.exceptions.map((exception) => exception.path));

  for (const entry of entries) {
    for (const codePath of entry.codePaths.filter((path) => !files.has(path))) {
      findings.push(
        finding(
          entry.path,
          1,
          `\`codePaths\` names ${codePath}, which does not exist; remove it or restore the component.`,
        ),
      );
    }
  }
  for (const path of [...targets].sort()) {
    if (covered.has(path) || baseline.has(path) || excepted.has(path)) continue;
    findings.push(
      finding(
        path,
        1,
        'This component has no catalog entry. Add apps/web/design-system/catalog/entries/<name>.entry.ts and <name>.stories.tsx with this path in `codePaths` (docs/DESIGN_SYSTEM.md § 15), or, only for a genuine exemption, an exact-path `catalog-coverage` exception in architecture-policy.json.',
      ),
    );
  }
  findings.push(
    ...baselineFindings(policy.baseline, targets, covered),
    ...exceptionFindings(policy.exceptions, targets, covered, baseline),
  );
  if (policy.change) {
    findings.push(...changeFindings(policy.change, entries, targets, policy.baseline));
  }
  return { rule: RULE, scannedTargets: targets.size, findings };
}
