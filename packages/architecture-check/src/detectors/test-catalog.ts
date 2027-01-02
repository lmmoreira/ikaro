import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import type { Finding, ScanResult } from '../model';

const RULE = 'test-catalog';
const SELECTOR_MODULE = 'scripts/test-select.cjs';
export const TEST_CATALOG_DOC = 'docs/TEST_CATALOG.md';
const AREAS_HEADING = /^## Areas\s*$/;
const AREA_ROW = /^\|\s*`([^`]+)`\s*\|/;

type Selector = typeof import('../../../../scripts/test-select.cjs');

// Every integration, component and Playwright spec declares a tier (and a Playwright spec its
// areas), no suite holds more critical specs than the map's limit, the area map points at files that exist and the catalog doc names the same areas. It
// reads the headers with the selector's own parser. It proves spelling and existence only: not
// that a tier is right, nor that an area's paths are complete.
export function checkTestCatalog(rootDir: string, files: string[]): ScanResult {
  const selector = loadSelector();
  let map: ReturnType<Selector['readMap']>;
  try {
    map = selector.readMap(rootDir);
  } catch (error) {
    const finding = { rule: RULE, file: selector.MAP_FILE, line: 1, message: String(error) };
    return { rule: RULE, scannedTargets: 1, findings: [finding] };
  }
  const areaNames = Object.keys(map.areas);
  const findings: Finding[] = [];
  const usedAreas = new Set<string>();
  const critical = { e2e: 0, backend: 0, bff: 0 };
  let scannedTargets = 0;
  for (const file of files) {
    const suite = selector.suiteOf(file);
    if (!suite || !existsSync(resolve(rootDir, file))) continue;
    scannedTargets += 1;
    const source = readFileSync(resolve(rootDir, file), 'utf8');
    const header = selector.parseHeader(source, suite, areaNames);
    header.areas.forEach((area) => usedAreas.add(area));
    if (!header.problems.length && header.tier === 'critical') critical[suite] += 1;
    findings.push(
      ...header.problems.map((message) => ({
        rule: RULE,
        file,
        line: 1,
        message: `${message}. How to label a spec: docs/TEST_CATALOG.md.`,
      })),
    );
  }
  findings.push(...checkCriticalLimit(selector.MAP_FILE, map.criticalLimit, critical));
  findings.push(...checkMapPaths(selector, map, files));
  findings.push(...checkAreas(rootDir, selector.MAP_FILE, areaNames, usedAreas));
  return { rule: RULE, scannedTargets, findings };
}

// The limit keeps `critical` meaning something: raising it is a visible, reviewed edit.
function checkCriticalLimit(
  mapFile: string,
  limits: Record<string, number>,
  counts: Record<string, number>,
): Finding[] {
  return Object.entries(counts)
    .filter(([suite, count]) => count > limits[suite])
    .map(([suite, count]) => ({
      rule: RULE,
      file: mapFile,
      line: 1,
      message: `${count} critical ${suite} specs, over the limit of ${limits[suite]}. Apply the rule for a new spec in ${TEST_CATALOG_DOC} before raising "criticalLimit.${suite}".`,
    }));
}

function checkMapPaths(
  selector: Selector,
  map: ReturnType<Selector['readMap']>,
  files: string[],
): Finding[] {
  const patterns = [
    ...map.runEverything,
    ...map.noTestReads,
    ...map.skip,
    ...map.e2eRunEverything,
    ...map.alwaysOnBackendChange,
    ...Object.values(map.areas).flat(),
  ];
  return [...new Set(patterns)]
    .filter((pattern) => !selector.matchesAny(files, [pattern]))
    .map((pattern) => ({
      rule: RULE,
      file: selector.MAP_FILE,
      line: 1,
      message: `"${pattern}" matches no file: fix or remove it.`,
    }));
}

function checkAreas(
  rootDir: string,
  mapFile: string,
  areaNames: string[],
  usedAreas: Set<string>,
): Finding[] {
  const documented = documentedAreas(resolve(rootDir, TEST_CATALOG_DOC));
  const report = (file: string, message: string): Finding => ({
    rule: RULE,
    file,
    line: 1,
    message,
  });
  return [
    ...areaNames
      .filter((area) => !usedAreas.has(area))
      .map((area) => report(mapFile, `area "${area}" has no spec.`)),
    ...areaNames
      .filter((area) => !documented.includes(area))
      .map((area) => report(TEST_CATALOG_DOC, `area "${area}" is missing from "## Areas".`)),
    ...documented
      .filter((area) => !areaNames.includes(area))
      .map((area) => report(TEST_CATALOG_DOC, `area "${area}" is not in ${mapFile}.`)),
  ];
}

/** The first column, in backticks, of the table under `## Areas`. */
function documentedAreas(path: string): string[] {
  if (!existsSync(path)) return [];
  const areas: string[] = [];
  let inSection = false;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (line.startsWith('## ')) inSection = AREAS_HEADING.test(line);
    const area = inSection ? AREA_ROW.exec(line)?.[1] : undefined;
    if (area) areas.push(area);
  }
  return areas;
}

function loadSelector(): Selector {
  return createRequire(__filename)(resolve(__dirname, '../../../../', SELECTOR_MODULE));
}
