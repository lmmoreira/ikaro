'use strict';

// The real command runs in a temporary Git repository with a fake `pnpm` first on PATH. The last
// test lets that fake start the repository's real Vitest.

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(__dirname, 'web-related.cjs');
const VITEST = path.join(ROOT, 'apps/web/node_modules/.bin/vitest');

const COMPONENT = 'apps/web/features/a/a.ts';
const COMPONENT_SPEC = 'apps/web/features/a/a.spec.ts';
const OTHER_SPEC = 'apps/web/features/b/b.spec.ts';
const DISK_SPEC = 'apps/web/shared/disk.spec.ts';
const GLOB_SPEC = 'apps/web/shared/glob.spec.tsx';
const IMPORT_SPEC = 'apps/web/shared/import.spec.ts';
const DESIGN_SPEC = 'apps/web/design-system/plain.spec.ts';
const ALWAYS = [
  'design-system/plain.spec.ts',
  'shared/disk.spec.ts',
  'shared/glob.spec.tsx',
  'shared/import.spec.ts',
];

const FAKE_PNPM = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.PNPM_LOG, JSON.stringify(args) + '\\n');
if (args[0] === 'build:libs') process.exit(Number(process.env.BUILD_STATUS || 0));
if (process.env.REAL_VITEST) {
  const extra = ['--globals', '--reporter=json', '--outputFile=' + process.env.REPORT];
  const run = spawnSync(process.env.REAL_VITEST, [...args.slice(4), ...extra], {
    cwd: path.join(process.cwd(), 'apps/web'),
    stdio: 'inherit',
  });
  process.exit(run.status ?? 1);
}
process.exit(Number(process.env.VITEST_STATUS || 0));
`;

function write(root, file, content = '') {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
}

function git(root, ...args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function commit(root, message) {
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', message);
}

const json = (value) => JSON.stringify(value);

function fixture(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'web-related-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'repo');
  write(base, 'bin/pnpm', FAKE_PNPM);
  fs.chmodSync(path.join(base, 'bin/pnpm'), 0o755);
  write(root, 'package.json', json({ name: 'root' }));
  const uses = (name) => ({ dependencies: { [name]: 'workspace:*', zod: '1.0.0' } });
  write(root, 'apps/web/package.json', json({ name: '@x/web', ...uses('@x/direct') }));
  write(root, 'packages/direct/package.json', json({ name: '@x/direct', ...uses('@x/deep') }));
  write(root, 'packages/deep/package.json', json({ name: '@x/deep' }));
  write(root, 'packages/unused/package.json', json({ name: '@x/unused' }));
  write(root, 'packages/direct/src/index.ts');
  write(root, COMPONENT, 'export const a = 1;\n');
  write(
    root,
    COMPONENT_SPEC,
    "import { a } from './a';\ntest('a', () => expect(a).toBeTruthy());\n",
  );
  write(root, 'apps/web/features/b/b.ts', 'export const b = 1;\n');
  write(root, OTHER_SPEC, "import { b } from './b';\ntest('b', () => expect(b).toBe(1));\n");
  write(root, DISK_SPEC, "import { readFileSync } from 'node:fs';\ntest('disk', () => {});\n");
  write(root, GLOB_SPEC, "test('glob', () => import.meta.glob('./*.none'));\n");
  write(root, IMPORT_SPEC, "test('import', async () => void (await import('node:fs')));\n");
  write(root, 'apps/web/features/a/notes.md');
  write(root, DESIGN_SPEC, "test('design', () => {});\n");
  write(root, 'apps/web/e2e/flow.spec.ts', "import fs from 'node:fs';\n");
  write(root, 'apps/backend/src/x.ts');
  write(root, 'docs/a.md');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'spec@example.test');
  git(root, 'config', 'user.name', 'spec');
  commit(root, 'base');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'checkout', '-qb', 'feature');
  return { base, root };
}

function run({ base, root }, env = {}) {
  const log = path.join(base, 'pnpm.log');
  fs.rmSync(log, { force: true });
  const result = spawnSync('node', [CLI], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${base}/bin:${process.env.PATH}`, PNPM_LOG: log, ...env },
  });
  const calls = fs.existsSync(log)
    ? fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse)
    : [];
  return { ...result, calls };
}

const VITEST_ARGS = ['--filter', '@x/web', 'exec', 'vitest'];

/** The files handed to `vitest related`, or the string 'full', or null when nothing ran. */
function selected(repo) {
  const { status, stderr, calls } = run(repo);
  assert.equal(status, 0, stderr);
  if (!calls.length) return null;
  assert.deepEqual(calls[0], ['build:libs']);
  const [, , , , command, ...rest] = calls[1];
  if (command === 'run') return 'full';
  assert.deepEqual(rest.slice(0, 2), ['--run', '--passWithNoTests']);
  assert.deepEqual(calls[1].slice(0, 4), ['--filter', '@ikaro/web', ...VITEST_ARGS.slice(2)]);
  return rest.slice(2);
}

const withAlways = (...files) => [...ALWAYS, ...files].sort();

test('a component change is passed with the always-run specs', (t) => {
  const repo = fixture(t);
  write(repo.root, COMPONENT, 'export const a = 2;\n');
  assert.deepEqual(selected(repo), withAlways('features/a/a.ts'));
});

test('staged, unstaged and untracked files are included', (t) => {
  const repo = fixture(t);
  write(repo.root, COMPONENT, 'export const a = 2;\n');
  git(repo.root, 'add', '-A');
  write(repo.root, 'apps/web/features/b/b.ts', 'export const b = 2;\n');
  write(repo.root, 'apps/web/features/c/new file.ts');
  assert.deepEqual(
    selected(repo),
    withAlways('features/a/a.ts', 'features/b/b.ts', 'features/c/new file.ts'),
  );
});

test('commits since the merge base count, commits only on origin/main do not', (t) => {
  const repo = fixture(t);
  write(repo.root, COMPONENT, 'export const a = 2;\n');
  commit(repo.root, 'mine');
  git(repo.root, 'checkout', '-q', 'main');
  write(repo.root, 'apps/web/features/b/b.ts', 'export const b = 2;\n');
  commit(repo.root, 'theirs');
  git(repo.root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(repo.root, 'checkout', '-q', 'feature');
  assert.deepEqual(selected(repo), withAlways('features/a/a.ts'));
});

for (const [name, change] of [
  ['deleted', (root) => fs.rmSync(path.join(root, COMPONENT))],
  ['deleted Markdown', (root) => fs.rmSync(path.join(root, 'apps/web/features/a/notes.md'))],
  ['renamed', (root) => git(root, 'mv', COMPONENT, 'apps/web/features/a/z.ts')],
  ['moved out of apps/web', (root) => git(root, 'mv', COMPONENT, 'docs/z.ts')],
]) {
  test(`a ${name} source file runs the full suite`, (t) => {
    const repo = fixture(t);
    change(repo.root);
    assert.equal(selected(repo), 'full');
  });
}

test('a deleted spec or E2E file does not run the full suite, a renamed spec is run', (t) => {
  const repo = fixture(t);
  fs.rmSync(path.join(repo.root, COMPONENT_SPEC));
  fs.rmSync(path.join(repo.root, 'apps/web/e2e/flow.spec.ts'));
  git(repo.root, 'mv', OTHER_SPEC, 'apps/web/features/b/c.spec.ts');
  assert.deepEqual(selected(repo), withAlways('features/b/c.spec.ts'));
});

for (const file of [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.npmrc',
  '.nvmrc',
  'apps/web/package.json',
  'apps/web/tsconfig.json',
  'apps/web/vitest.config.ts',
  'apps/web/vitest.setup.ts',
  'apps/web/eslint.config.js',
  'packages/architecture-check/architecture-policy.json',
  'packages/direct/src/index.ts',
  'packages/deep/src/new.ts',
]) {
  test(`a change to ${file} runs the full suite`, (t) => {
    const repo = fixture(t);
    const current = path.join(repo.root, file);
    write(repo.root, file, fs.existsSync(current) ? `${fs.readFileSync(current)}\n` : '{}\n');
    assert.equal(selected(repo), 'full');
  });
}

test('a package the web does not depend on runs nothing', (t) => {
  const repo = fixture(t);
  write(repo.root, 'packages/unused/src/index.ts');
  assert.equal(selected(repo), null);
});

for (const [name, content] of [
  ['missing', null],
  ['malformed', '{'],
]) {
  test(`a ${name} manifest of a dependency is an error`, (t) => {
    const repo = fixture(t);
    const file = path.join(repo.root, 'packages/deep/package.json');
    if (content === null) fs.rmSync(file);
    else fs.writeFileSync(file, content);
    const { status, stderr, calls } = run(repo);
    assert.equal(status, 1);
    assert.match(stderr, /@x\/deep has no folder|packages\/deep\/package\.json cannot be read/);
    assert.deepEqual(calls, []);
  });
}

for (const folder of ['journeys', 'prototypes', 'design-system']) {
  test(`a change under ${folder}/ runs the specs that read disk`, (t) => {
    const repo = fixture(t);
    write(repo.root, `${folder}/x.html`);
    assert.deepEqual(selected(repo), ALWAYS);
  });
}

test('a backend-only change and a clean tree run nothing and say so', (t) => {
  const repo = fixture(t);
  assert.match(run(repo).stdout, /no web unit test is related/);
  write(repo.root, 'apps/backend/src/x.ts', 'export {};\n');
  const { status, stdout, calls } = run(repo);
  assert.equal(status, 0);
  assert.match(stdout, /no web unit test is related/);
  assert.deepEqual(calls, []);
});

test('a failed build stops before Vitest, and a failed Vitest run is reported', (t) => {
  const repo = fixture(t);
  write(repo.root, COMPONENT, 'export const a = 2;\n');
  const build = run(repo, { BUILD_STATUS: '3' });
  assert.equal(build.status, 3);
  assert.deepEqual(build.calls, [['build:libs']]);
  assert.equal(run(repo, { VITEST_STATUS: '4' }).status, 4);
});

test('no origin/main and a shallow clone are errors', (t) => {
  const repo = fixture(t);
  write(repo.root, 'apps/web/features/c.ts');
  commit(repo.root, 'mine');
  const clone = path.join(repo.base, 'shallow');
  git(repo.base, 'clone', '-q', '--depth', '1', `file://${repo.root}`, clone);
  assert.match(run({ base: repo.base, root: clone }).stderr, /shallow/);
  git(repo.root, 'update-ref', '-d', 'refs/remotes/origin/main');
  const missing = run(repo);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /origin\/main/);
});

test('real Vitest runs the related specs, a changed spec and the disk readers', (t) => {
  const repo = fixture(t);
  write(repo.root, COMPONENT, 'export const a = 2;\n');
  write(repo.root, 'apps/web/features/d/d.spec.ts', "test('d', () => {});\n");
  const report = path.join(repo.base, 'report.json');
  const { status, stdout, stderr } = run(repo, { REAL_VITEST: VITEST, REPORT: report });
  assert.equal(status, 0, `${stdout}\n${stderr}`);
  const ran = JSON.parse(fs.readFileSync(report, 'utf8'))
    .testResults.map(({ name }) => path.relative(path.join(repo.root, 'apps/web'), name))
    .sort();
  assert.deepEqual(ran, withAlways('features/a/a.spec.ts', 'features/d/d.spec.ts'));
});
