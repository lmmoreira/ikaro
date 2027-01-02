export type SuiteName = 'e2e' | 'backend' | 'bff';

export const MAP_FILE: string;
export const SUITES: Record<SuiteName, { root: string; suffix: string; areas: boolean }>;

export interface TestAreaMap {
  noTestReads: string[];
  runEverything: string[];
  skip: string[];
  e2eRunEverything: string[];
  alwaysOnBackendChange: string[];
  areas: Record<string, string[]>;
  criticalLimit: Record<SuiteName, number>;
}

export function matchesAny(files: string[], patterns: string[]): boolean;
export function readMap(cwd: string): TestAreaMap;
export function suiteOf(file: string): SuiteName | undefined;
export function parseHeader(
  source: string,
  suite: SuiteName,
  knownAreas: string[],
): { tier: string | undefined; areas: string[]; problems: string[] };
