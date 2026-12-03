import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve, sep } from 'node:path';
import type { Finding, ScanResult } from '../model';

const RULE = 'jest-cache-directory';
const POLICY_FILE = 'packages/architecture-check/architecture-policy.json';
const HELPER = 'jestCacheDirectory';
const HELPER_MODULE = 'scripts/jest-cache-directory.cjs';
const CONFIG_FILE = /(^|\/)jest\.config\.(?:ts|js|cjs|mjs)$/;
const REMEDIATION = `set \`cacheDirectory: ${HELPER}('<package>')\`, imported from ${HELPER_MODULE} (Jest's default cache lives under os.tmpdir(), a RAM-backed tmpfs on the development host; docs/ENGINEERING_RULES_TESTING.md § Where the Jest cache lives)`;

export interface JestCacheDirectoryException {
  path: string;
  rationale: string;
  owner: string;
  reviewBy: string;
}

/** One Jest project of a config as Jest itself resolves it. */
export interface ResolvedJestProject {
  name: string;
  cacheDirectory: string;
}

/** Resolves the effective projects of the Jest config at `file` (relative to `rootDir`). Throws when it cannot. */
export type ShowConfigRunner = (rootDir: string, file: string) => ResolvedJestProject[];

// Every Jest config, and every project inside it, must resolve to a `cacheDirectory` under the
// shared helper's base. The check asks Jest what it resolves (`jest --showConfig`) instead of reading
// the config's source: a spread, a computed key, a reassigned variable or a mutated object all end in
// the effective value, so no way of writing the config can pass this check while Jest still caches
// under `os.tmpdir()`, a RAM-backed tmpfs on the development host.
export function checkJestCacheDirectory(
  rootDir: string,
  files: string[],
  exceptions: JestCacheDirectoryException[],
  runShowConfig: ShowConfigRunner = showConfigWithJest,
): ScanResult {
  const findings: Finding[] = [...validateExceptions(exceptions)];
  const configs = files.filter(
    (file) => CONFIG_FILE.test(file) && !file.split('/').includes('node_modules'),
  );
  const excepted = new Set(exceptions.map((exception) => exception.path));

  for (const path of excepted) {
    if (!configs.includes(path)) {
      findings.push({
        rule: RULE,
        file: POLICY_FILE,
        line: 1,
        message: `The ${RULE} exception for "${path}" matches no Jest config; remove it.`,
      });
    }
  }

  const allowedRoot = join(loadHelper().jestCacheRoot(), 'jest') + sep;
  for (const file of configs) {
    if (excepted.has(file)) continue;
    findings.push(...checkConfigFile(rootDir, file, allowedRoot, runShowConfig));
  }
  return { rule: RULE, scannedTargets: configs.length, findings };
}

function checkConfigFile(
  rootDir: string,
  file: string,
  allowedRoot: string,
  runShowConfig: ShowConfigRunner,
): Finding[] {
  const report = (message: string): Finding => ({
    rule: RULE,
    file,
    line: 1,
    message: `${message}: ${REMEDIATION}.`,
  });

  let projects: ResolvedJestProject[];
  try {
    projects = runShowConfig(rootDir, file);
  } catch (error) {
    const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
    return [
      report(`Jest could not resolve this config (${reason}), so its cacheDirectory is unknown`),
    ];
  }
  if (projects.length === 0) {
    return [report('Jest resolved no project from this config, so its cacheDirectory is unknown')];
  }

  const findings: Finding[] = [];
  for (const project of projects) {
    if (!(resolve(project.cacheDirectory) + sep).startsWith(allowedRoot)) {
      findings.push(
        report(
          `The ${project.name} project resolves cacheDirectory to "${project.cacheDirectory}", outside ${allowedRoot}`,
        ),
      );
    }
  }
  return findings;
}

function validateExceptions(exceptions: JestCacheDirectoryException[]): Finding[] {
  const findings: Finding[] = [];
  for (const exception of exceptions) {
    for (const field of ['path', 'rationale', 'owner', 'reviewBy'] as const) {
      if (!exception[field]?.trim()) {
        findings.push({
          rule: RULE,
          file: POLICY_FILE,
          line: 1,
          message: `A ${RULE} exception needs a non-empty "${field}" (exact path, rationale, owner and review date; no wildcard exceptions): ${JSON.stringify(exception)}.`,
        });
      }
    }
    if (exception.path?.includes('*')) {
      findings.push({
        rule: RULE,
        file: POLICY_FILE,
        line: 1,
        message: `A ${RULE} exception names an exact path, not a wildcard: "${exception.path}".`,
      });
    }
  }
  return findings;
}

// The helper is the single definition of the allowed base, so the check reads it instead of copying
// the rule. It lives at the repository root, a fixed distance from this file.
function loadHelper(): { jestCacheRoot: () => string } {
  return createRequire(__filename)(resolve(__dirname, '../../../../', HELPER_MODULE));
}

// Names the config explicitly: with two `jest.config.*` files in one folder Jest's own lookup fails.
export function showConfigArgs(file: string): string[] {
  return ['exec', 'jest', '--showConfig', '--config', basename(file)];
}

// `jest --showConfig` prints the resolved config of every project as JSON.
function showConfigWithJest(rootDir: string, file: string): ResolvedJestProject[] {
  const output = execFileSync('pnpm', showConfigArgs(file), {
    cwd: join(rootDir, dirname(file)),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const parsed = JSON.parse(output) as {
    configs?: Array<{ displayName?: { name?: string }; cacheDirectory?: string }>;
  };
  return (parsed.configs ?? []).map((config, index) => ({
    name: config.displayName?.name ? `"${config.displayName.name}"` : `#${index + 1}`,
    cacheDirectory: config.cacheDirectory ?? '',
  }));
}
