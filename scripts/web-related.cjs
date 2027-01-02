'use strict';

// The web unit tests related to the current change (TD84-S3): a local shortcut, CI runs them all.
// See docs/TESTING_STRATEGY.md § apps/web Testing Infrastructure.
//
//   pnpm test:related
//
// "Changed" is everything between the merge base with origin/main and the working tree, untracked
// files included. Anything import tracing cannot follow runs the full suite, and an error exits
// non-zero: this never answers "nothing to run" because it could not tell.

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const WEB = 'apps/web/';
const FULL_RUN_FILES = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.npmrc',
  '.nvmrc',
  'apps/web/package.json',
  'apps/web/tsconfig.json',
  'apps/web/vitest.config.ts',
  'apps/web/vitest.setup.ts',
  // The lint-rule specs load the config with require(), and the config reads the policy.
  'apps/web/eslint.config.js',
  'packages/architecture-check/architecture-policy.json',
]);
// Read by web specs from disk, so a change there counts although nothing imports it.
const READ_BY_SPECS = [WEB, 'journeys/', 'prototypes/', 'design-system/'];
const SPEC = /\.spec\.tsx?$/;
// Import tracing does not show what a spec reads from disk, so such a spec runs with every change.
// Their helpers that read disk all live under design-system/, which always runs as a whole.
const READS_DISK =
  /(from\s+|require\(|import\()['"](node:)?(fs|fs\/promises|child_process)['"]|import\.meta\.glob/;
const ALWAYS_FOLDER = `${WEB}design-system/`;

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

function fields(output) {
  return output.split('\0').filter(Boolean);
}

function mergeBase(root) {
  if (git(root, ['rev-parse', '--is-shallow-repository']).trim() !== 'false') {
    throw new Error('the checkout is shallow: run `git fetch --unshallow origin` first');
  }
  try {
    return git(root, ['merge-base', 'origin/main', 'HEAD']).trim();
  } catch {
    throw new Error('there is no merge base with origin/main: fetch it first');
  }
}

/** `{ file, gone }` per changed path; both sides of a rename, the old one marked gone. */
function changedFiles(root) {
  const records = fields(
    git(root, ['diff', '--name-status', '-M', '--no-ext-diff', '-z', mergeBase(root)]),
  );
  const changed = [];
  for (let index = 0; index < records.length;) {
    const status = records[index++][0];
    if (status === 'R') changed.push({ file: records[index++], gone: true });
    changed.push({ file: records[index++], gone: status === 'D' });
  }
  const untracked = fields(git(root, ['ls-files', '--others', '--exclude-standard', '-z']));
  return [...changed, ...untracked.map((file) => ({ file, gone: false }))];
}

function manifest(root, folder) {
  const file = path.join(folder, 'package.json');
  try {
    return JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  } catch (error) {
    throw new Error(`${file} cannot be read: ${error.message}`);
  }
}

function workspaceDependencies(json) {
  const all = { ...json.dependencies, ...json.devDependencies, ...json.peerDependencies };
  return Object.entries(all)
    .filter(([, version]) => String(version).startsWith('workspace:'))
    .map(([name]) => name);
}

/** The folders of the workspace packages apps/web depends on, directly or through another one. */
function webPackages(root) {
  const folders = new Map();
  for (const entry of fs.readdirSync(path.join(root, 'packages'), { withFileTypes: true })) {
    const folder = `packages/${entry.name}`;
    if (!entry.isDirectory() || !fs.existsSync(path.join(root, folder, 'package.json'))) continue;
    folders.set(manifest(root, folder).name, folder);
  }
  const found = new Set();
  const queue = workspaceDependencies(manifest(root, 'apps/web'));
  while (queue.length) {
    const name = queue.pop();
    const folder = folders.get(name);
    if (!folder) throw new Error(`workspace dependency ${name} has no folder under packages/`);
    if (found.has(folder)) continue;
    found.add(folder);
    queue.push(...workspaceDependencies(manifest(root, folder)));
  }
  return [...found];
}

function untraceable({ file, gone }) {
  const source = file.startsWith(WEB) && !file.startsWith(`${WEB}e2e/`);
  return gone && source && !SPEC.test(file);
}

function fullRunReason(changed, packages) {
  const trigger = changed.find(
    ({ file }) =>
      FULL_RUN_FILES.has(file) || packages.some((folder) => file.startsWith(`${folder}/`)),
  );
  if (trigger) return `${trigger.file} can affect any test`;
  const lost = changed.find(untraceable);
  return lost ? `${lost.file} was deleted or renamed` : null;
}

function alwaysRun(root) {
  const listed = fields(
    git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', WEB]),
  );
  return listed.filter(
    (file) =>
      SPEC.test(file) &&
      !file.startsWith(`${WEB}e2e/`) &&
      fs.existsSync(path.join(root, file)) &&
      (file.startsWith(ALWAYS_FOLDER) ||
        READS_DISK.test(fs.readFileSync(path.join(root, file), 'utf8'))),
  );
}

/** What to run: `{ reason }` for the full suite, `{ files }` (relative to apps/web), or `{}`. */
function plan(root) {
  const changed = changedFiles(root);
  const reason = fullRunReason(changed, webPackages(root));
  if (reason) return { reason };
  if (!changed.some(({ file }) => READ_BY_SPECS.some((folder) => file.startsWith(folder)))) {
    return {};
  }
  const mine = changed
    .filter(({ file, gone }) => !gone && file.startsWith(WEB))
    .map(({ file }) => file);
  const files = [...new Set([...mine, ...alwaysRun(root)])];
  return { files: files.map((file) => file.slice(WEB.length)).sort() };
}

function pnpm(root, args) {
  const result = spawnSync('pnpm', args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function main(argv, cwd) {
  if (argv.length) throw new Error(`takes no arguments, got: ${argv.join(' ')}`);
  const root = git(cwd, ['rev-parse', '--show-toplevel']).trim();
  const { reason, files } = plan(root);
  if (!reason && !files) {
    console.log('test:related: no web unit test is related to this change');
    return 0;
  }
  console.log(
    reason
      ? `test:related: running the full web suite, ${reason}`
      : `test:related: running the specs related to ${files.length} files`,
  );
  // The web imports the packages' built output, which can be older than their source.
  const built = pnpm(root, ['build:libs']);
  if (built) return built;
  const vitest = ['--filter', '@ikaro/web', 'exec', 'vitest'];
  return pnpm(
    root,
    reason ? [...vitest, 'run'] : [...vitest, 'related', '--run', '--passWithNoTests', ...files],
  );
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2), process.cwd());
  } catch (error) {
    process.stderr.write(`test:related: ${error.message}\n`);
    process.exitCode = 1;
  }
}
