// What a branch did to the journey files, for the `journey-integrity` rules that judge only new work:
// which files are new, which were renamed, and what the baseline held before.
import { mergeBaseWithMain, type GitRunner } from '../catalog-change-context';

export const JOURNEY_BASELINE_FILE = 'packages/architecture-check/journey-integrity-baseline.json';

export type JourneyChangeContext =
  // `added` includes untracked files; `renames` maps a new path to its old one; `baseBaseline` is
  // null when the baseline did not exist at the base revision.
  | {
      status: 'resolved';
      added: Set<string>;
      renames: Map<string, string>;
      baseBaseline: string[] | null;
    }
  | { status: 'unresolved'; ci: boolean };

export function parseBaseline(json: string): string[] {
  return (JSON.parse(json) as { unlistedScreens?: string[] }).unlistedScreens ?? [];
}

function nulSeparated(output: string): string[] {
  return output.split('\0').filter((field) => field.length > 0);
}

// `git diff --name-status -z`: a status field then one path, or two for a rename (`R087 old new`).
function readDiff(output: string): { added: string[]; renames: [string, string][] } {
  const fields = nulSeparated(output);
  const added: string[] = [];
  const renames: [string, string][] = [];
  let index = 0;
  while (index < fields.length) {
    const status = fields[index++];
    const path = fields[index++];
    if (status.startsWith('R')) renames.push([fields[index++], path]);
    else if (status === 'A') added.push(path);
  }
  return { added, renames };
}

function baselineAt(git: GitRunner, base: string): string[] | null {
  if (git(['ls-tree', '--name-only', base, '--', JOURNEY_BASELINE_FILE]).trim() === '') return null;
  return parseBaseline(git(['show', `${base}:${JOURNEY_BASELINE_FILE}`]));
}

// A move that is not staged yet reads as a deletion plus an untracked file, so it counts as new:
// `git add` it before checking.
export function resolveJourneyChangeContext(git: GitRunner, ci: boolean): JourneyChangeContext {
  const base = mergeBaseWithMain(git);
  if (!base) return { status: 'unresolved', ci };
  const diff = readDiff(git(['diff', '--name-status', '-z', '-M', base]));
  const untracked = nulSeparated(git(['ls-files', '--others', '--exclude-standard', '-z']));
  return {
    status: 'resolved',
    added: new Set([...diff.added, ...untracked]),
    renames: new Map(diff.renames),
    baseBaseline: baselineAt(git, base),
  };
}
