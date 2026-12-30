import { CATALOG_BASELINE_FILE, type CatalogChangeContext } from './detectors/catalog-coverage';

/** Runs `git <args>` in the repository root and returns stdout; throws when git exits non-zero. */
export type GitRunner = (args: string[]) => string;

const BASE_BRANCH = 'origin/main';

function lines(output: string): string[] {
  return output.split('\n').filter((line) => line.length > 0);
}

// `-z` prints paths verbatim, NUL separated: without it git quotes and escapes a path with an
// unusual character, which would then match no file.
function paths(output: string): string[] {
  return output.split('\0').filter((path) => path.length > 0);
}

function baselineAt(git: GitRunner, base: string): string[] | null {
  if (lines(git(['ls-tree', '--name-only', base, '--', CATALOG_BASELINE_FILE])).length === 0) {
    return null;
  }
  const parsed = JSON.parse(git(['show', `${base}:${CATALOG_BASELINE_FILE}`])) as {
    uncataloguedComponents?: string[];
  };
  return parsed.uncataloguedComponents ?? [];
}

/** The commit this branch is compared with, or undefined when git cannot resolve one. */
export function mergeBaseWithMain(git: GitRunner): string | undefined {
  try {
    return git(['merge-base', 'HEAD', BASE_BRANCH]).trim() || undefined;
  } catch {
    return undefined;
  }
}

// What this branch changed against `main`, derived from git alone: no environment variable and no
// hook has to pass a base in. The base is the merge-base with `origin/main`: on a pull request's
// merge ref that is the tip of `main`, so the diff is the pull request's own change; on `main` itself
// it is HEAD, so the diff is empty. The working tree is diffed (not only commits) so an edit that is
// not committed yet is judged too. A base git cannot resolve (a shallow clone has no history) is
// reported, never read as "nothing changed".
export function resolveCatalogChangeContext(git: GitRunner, ci: boolean): CatalogChangeContext {
  const base = mergeBaseWithMain(git);
  if (!base) return { status: 'unresolved', ci };
  const changedFiles = [
    ...paths(git(['diff', '--name-only', '-z', base])),
    ...paths(git(['ls-files', '--others', '--exclude-standard', '-z'])),
  ];
  return { status: 'resolved', changedFiles, baseBaseline: baselineAt(git, base) };
}
