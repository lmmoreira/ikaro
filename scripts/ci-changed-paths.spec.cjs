const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  detect,
  isStale,
  main,
  matchesAny,
  parseArgs,
  parsePathLists,
} = require('./ci-changed-paths.cjs');

// The real lists, so a pattern dropped from the file fails here.
const REAL_FILE = path.join(__dirname, '..', '.github', 'app-paths.yml');
const LISTS = parsePathLists(fs.readFileSync(REAL_FILE, 'utf8'));

const NEITHER = { test: false, deploy: false };
const TEST_ONLY = { test: true, deploy: false };
const BOTH = { test: true, deploy: true };

function repository(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-changed-paths-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'spec',
        GIT_AUTHOR_EMAIL: 'spec@example.com',
        GIT_COMMITTER_NAME: 'spec',
        GIT_COMMITTER_EMAIL: 'spec@example.com',
        GIT_CONFIG_GLOBAL: os.devNull,
        GIT_CONFIG_NOSYSTEM: '1',
      },
    }).trim();
  const write = (file, content = file) => {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    fs.writeFileSync(path.join(cwd, file), content);
  };
  const commit = (message = 'change') => {
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  write('README.md');
  return { cwd, git, write, commit, base: commit('base') };
}

const resultFor = (repo) =>
  detect({ cwd: repo.cwd, lists: LISTS, base: repo.base, head: repo.git('rev-parse', 'HEAD') });

const staleAt = (repo, head) => isStale({ cwd: repo.cwd, lists: LISTS, head, tip: 'main' }).stale;

for (const [file, expected] of [
  ['apps/web/app/page.tsx', BOTH],
  ['packages/types/src/index.ts', BOTH],
  ['.nvmrc', BOTH],
  ['.npmrc', BOTH],
  ['package.json', BOTH],
  ['pnpm-workspace.yaml', BOTH],
  ['.github/app-paths.yml', BOTH],
  ['.github/workflows/deploy-staging.yml', BOTH],
  ['journeys/shared/tokens.css', TEST_ONLY],
  ['docs/TESTING_STRATEGY.md', TEST_ONLY],
  ['scripts/integration-run.cjs', TEST_ONLY],
  ['.github/workflows/app-tests.yml', TEST_ONLY],
  ['docs/ARCHITECTURE.md', NEITHER],
  ['td/TD84.md', NEITHER],
  ['nested/package.json', NEITHER],
  ['scripts/pre-pr.sh', NEITHER],
]) {
  test(`a change to ${file} gives test=${expected.test}, deploy=${expected.deploy}`, (t) => {
    const repo = repository(t);
    repo.write(file);
    repo.commit();
    assert.deepEqual(resultFor(repo), expected);
  });
}

test('a deploy path also runs the tests when the app list does not name it', () => {
  const lists = { app: ['docs/x.md'], deploy: ['apps/**'] };
  assert.equal(matchesAny(['apps/a.ts'], lists.app), false);
  for (const file of LISTS.deploy) assert.ok(LISTS.app.includes(file), `${file} is not tested`);
});

test('a change and its revert in one push still counts', (t) => {
  const repo = repository(t);
  repo.write('apps/a.ts');
  repo.commit('add');
  fs.rmSync(path.join(repo.cwd, 'apps/a.ts'));
  repo.commit('revert');
  assert.equal(repo.git('diff', '--name-only', repo.base, 'HEAD'), '');
  assert.deepEqual(resultFor(repo), BOTH);
  assert.equal(staleAt(repo, repo.base), true);
});

test('a change and its revert on a merged branch still counts', (t) => {
  const repo = repository(t);
  repo.git('switch', '-q', '-c', 'side');
  repo.write('apps/a.ts');
  repo.commit('add');
  fs.rmSync(path.join(repo.cwd, 'apps/a.ts'));
  repo.commit('revert');
  repo.git('switch', '-q', 'main');
  repo.write('docs/note.md');
  repo.commit('main moves');
  repo.git('merge', '-q', '--no-ff', '-m', 'merge', 'side');
  assert.deepEqual(resultFor(repo), BOTH);
});

test('a deleted file and both sides of a rename are matched', (t) => {
  const repo = repository(t);
  repo.write('apps/.hidden/deep/a.ts', 'a long enough line to be detected as a rename\n');
  const withFile = repo.commit('add');
  repo.git('mv', 'apps/.hidden/deep/a.ts', 'README-a.md');
  repo.commit('move out of apps');
  assert.equal(staleAt(repo, withFile), true);
});

test('a newer commit outside the deploy paths does not make a run stale', (t) => {
  const repo = repository(t);
  repo.write('apps/a.ts');
  const mine = repo.commit('mine');
  repo.write('journeys/x.md');
  repo.commit('test input only');
  repo.write('docs/x.md');
  repo.commit('docs');
  assert.equal(staleAt(repo, mine), false);
});

for (const mergeInto of ['main', 'side']) {
  test(`a docs-only merge is not stale when merged into ${mergeInto}`, (t) => {
    const repo = repository(t);
    repo.git('checkout', '-q', '-b', 'side');
    repo.write('docs/note.md');
    repo.commit('docs on a branch');
    repo.git('checkout', '-q', 'main');
    repo.write('apps/a.ts');
    const mine = repo.commit('mine');
    if (mergeInto === 'side') repo.git('checkout', '-q', 'side');
    repo.git('merge', '-q', '--no-ff', '-m', 'merge', mergeInto === 'side' ? 'main' : 'side');
    if (mergeInto === 'side') repo.git('branch', '-f', 'main', 'side');
    assert.equal(staleAt(repo, mine), false);
  });
}

test('a merge that drops a change the run has is stale', (t) => {
  const repo = repository(t);
  repo.git('checkout', '-q', '-b', 'side');
  repo.write('docs/note.md');
  repo.commit('docs on a branch');
  repo.git('checkout', '-q', 'main');
  repo.write('apps/a.ts');
  const mine = repo.commit('mine');
  repo.git('checkout', '-q', 'side');
  repo.git('merge', '-q', '--no-ff', '--no-commit', 'main');
  repo.git('rm', '-q', '-f', 'apps/a.ts');
  repo.git('commit', '-q', '-m', 'merge, discarding the app change');
  repo.git('branch', '-f', 'main', 'side');
  assert.equal(staleAt(repo, mine), true);
});

test('the run at the tip is not stale', (t) => {
  const repo = repository(t);
  repo.write('apps/a.ts');
  assert.equal(staleAt(repo, repo.commit()), false);
});

test('a commit that is not an ancestor of the tip is stale', (t) => {
  const repo = repository(t);
  repo.git('switch', '-q', '-c', 'side');
  repo.write('docs/side.md');
  const side = repo.commit('side');
  repo.git('switch', '-q', 'main');
  assert.equal(staleAt(repo, side), true);
});

test('unreadable history fails detection and is stale', (t) => {
  const repo = repository(t);
  const unknown = '0'.repeat(40);
  assert.throws(() => detect({ cwd: repo.cwd, lists: LISTS, base: unknown, head: 'HEAD' }));
  assert.equal(staleAt(repo, unknown), true);
  const missingTip = isStale({ cwd: repo.cwd, lists: LISTS, head: repo.base, tip: 'origin/main' });
  assert.equal(missingTip.stale, true);
});

test('a shallow checkout fails detection and is stale', (t) => {
  const repo = repository(t);
  repo.write('docs/x.md');
  repo.commit();
  const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-changed-paths-shallow-'));
  t.after(() => fs.rmSync(clone, { recursive: true, force: true }));
  repo.git('clone', '-q', '--depth', '1', `file://${repo.cwd}`, clone);
  assert.throws(() => detect({ cwd: clone, lists: LISTS, base: 'HEAD', head: 'HEAD' }), /shallow/);
  assert.equal(isStale({ cwd: clone, lists: LISTS, head: 'HEAD', tip: 'HEAD' }).stale, true);
});

test('a forced detection runs both without reading history', () => {
  assert.deepEqual(detect({ cwd: os.tmpdir(), lists: LISTS, force: true }), BOTH);
});

test('the command writes its result to the output file', (t) => {
  const repo = repository(t);
  repo.write('.github/app-paths.yml', fs.readFileSync(REAL_FILE, 'utf8'));
  const base = repo.commit('lists');
  repo.write('apps/a.ts');
  repo.commit();
  const output = path.join(repo.cwd, 'output');
  t.mock.method(console, 'log', () => {});
  main(['detect', '--base', base, '--head', 'HEAD'], repo.cwd, output);
  main(['stale', '--head', 'HEAD', '--tip', 'main'], repo.cwd, output);
  assert.equal(fs.readFileSync(output, 'utf8'), 'test=true\ndeploy=true\nstale=false\n');
});

test('an unreadable list, an unsupported pattern or a bad argument is an error', () => {
  assert.throws(() => parsePathLists("app:\n  - 'a'\n"), /"deploy" list is missing/);
  assert.throws(() => parsePathLists('app:\n  - a\n'), /unreadable line/);
  assert.throws(() => matchesAny(['a'], ['apps/{a,b}/**']), /only "\*"/);
  assert.throws(() => parseArgs(['detect', '--base', 'x']), /--head/);
  assert.throws(() => parseArgs(['stale', '--head', 'x']), /--tip/);
  assert.throws(() => parseArgs(['other']), /expected/);
});
