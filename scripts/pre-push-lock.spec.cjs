'use strict';

// Specs of scripts/pre-push-lock.sh and of the glue in .githooks/pre-push that calls it (TD72). Every test
// runs the real script (and, for the glue, the real hook file copied into a temp tree) as real processes, in a
// real temp git repository with a real linked worktree. Only `pnpm` is faked for the hook tests.
//
// Ordering is never decided by a sleep. A test that needs "the first caller holds the lock" waits for a file
// the holder writes once it runs; one that needs "the second caller is waiting" waits for the waiting line on
// its stderr; and the holder only ends when the test creates its `release` file.

const assert = require('node:assert/strict');
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const script = path.resolve(__dirname, 'pre-push-lock.sh');
const hookSource = path.resolve(__dirname, '..', '.githooks', 'pre-push');
const WAITING = /waiting for them to finish/;

function resolveBin(name) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    const candidate = path.join(dir, name);
    if (dir && fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`${name} not found on PATH`);
}
const BASH = resolveBin('bash');

const tmpDirs = [];
function tmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}
test.after(() => {
  for (const dir of tmpDirs) {
    // A held command that a failed test never released would loop forever and keep this run from ending.
    try {
      fs.writeFileSync(path.join(dir, 'release'), '');
    } catch {
      // the directory is gone or is not a gate
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function git(cwd, ...args) {
  return execFileSync(
    'git',
    ['-c', 'user.name=spec', '-c', 'user.email=spec@example.test', ...args],
    {
      cwd,
      stdio: 'pipe',
    },
  )
    .toString()
    .trim();
}

// A repository with one commit, a linked worktree of it and a subfolder.
function makeRepo() {
  const root = tmp('pre-push-lock-');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'c0');
  const worktree = path.join(root, 'worktree');
  git(repo, 'worktree', 'add', '-q', worktree, '-b', 'other');
  const sub = path.join(repo, 'a', 'b');
  fs.mkdirSync(sub, { recursive: true });
  return { root, repo, worktree, sub };
}

// Starts a process and collects its output. `done` resolves with the exit code, the signal and the output.
function launch(command, args, { cwd, env, detached = false, input } = {}) {
  const child = spawn(command, args, {
    cwd,
    env: env || process.env,
    detached,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => (stdout += chunk));
  child.stderr.on('data', (chunk) => (stderr += chunk));
  child.stdin.end(input || '');
  const done = new Promise((resolve) => {
    child.on('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
  return { child, done, out: () => stdout, err: () => stderr };
}

function lock(args, options) {
  return launch(BASH, [script, ...args], options);
}

async function waitFor(check, what, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`timed out waiting for ${what}`);
}

const exited = (child) => new Promise((resolve) => child.once('exit', resolve));

// A command that signals it runs (`held`), waits for `release`, then logs `holder-end`.
const HOLD = [
  BASH,
  '-c',
  'touch "$1/held"; while [ -d "$1" ] && [ ! -e "$1/release" ]; do sleep 0.05; done; echo holder-end >> "$1/log"',
  '_',
];
// A command that logs that it ran, and fails the mutual-exclusion check if another one is inside.
const EXCLUSIVE = [
  BASH,
  '-c',
  'mkdir "$1/busy" || echo OVERLAP >> "$1/log"; sleep 0.15; rmdir "$1/busy"; echo "ran $2" >> "$1/log"',
  '_',
];

function gate() {
  return tmp('pre-push-gate-');
}
const release = (dir) => fs.writeFileSync(path.join(dir, 'release'), '');
const readLog = (dir) => {
  const file = path.join(dir, 'log');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
};
const held = (dir) => () => fs.existsSync(path.join(dir, 'held'));

test('an uncontended run executes the command, passes its stdout and prints nothing else', async () => {
  const { repo } = makeRepo();
  const result = await lock([BASH, '-c', 'echo hello'], { cwd: repo }).done;
  assert.equal(result.code, 0);
  assert.equal(result.stdout, 'hello\n');
  assert.equal(result.stderr, '');
});

test('the command exit status comes back unchanged (0, 1, 7 and 99)', async () => {
  const { repo } = makeRepo();
  for (const status of [0, 1, 7, 99]) {
    const result = await lock([BASH, '-c', `exit ${status}`], { cwd: repo }).done;
    assert.equal(result.code, status, `status ${status}`);
    assert.equal(result.stderr, '', `status ${status} printed something`);
  }
});

test('arguments with spaces, quotes and $ reach the command unchanged', async () => {
  const { repo } = makeRepo();
  const result = await lock([BASH, '-c', 'printf "%s|" "$@"', '_', 'a b', "c'd", '$HOME', '"q"'], {
    cwd: repo,
  }).done;
  assert.equal(result.stdout, 'a b|c\'d|$HOME|"q"|');
});

test('a second caller waits, prints one waiting line and starts only after the first ends', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const first = lock([...HOLD, dir], { cwd: repo });
  await waitFor(held(dir), 'the holder to run');
  const second = lock([BASH, '-c', 'echo second >> "$1/log"', '_', dir], { cwd: repo });
  await waitFor(() => WAITING.test(second.err()), 'the waiting line');
  assert.deepEqual(readLog(dir), [], 'the second command must not have run yet');
  release(dir);
  const [firstResult, secondResult] = await Promise.all([first.done, second.done]);
  assert.equal(firstResult.code, 0);
  assert.equal(secondResult.code, 0);
  assert.deepEqual(readLog(dir), ['holder-end', 'second']);
  assert.equal(secondResult.stderr.split('\n').filter((line) => WAITING.test(line)).length, 1);
  assert.equal(firstResult.stderr, '', 'the holder never waited');
});

test('three waiters at once never run together', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const first = lock([...HOLD, dir], { cwd: repo });
  await waitFor(held(dir), 'the holder to run');
  const waiters = ['one', 'two', 'three'].map((name) =>
    lock([...EXCLUSIVE, dir, name], { cwd: repo }),
  );
  await waitFor(() => waiters.every((waiter) => WAITING.test(waiter.err())), 'every waiting line');
  release(dir);
  await Promise.all([first.done, ...waiters.map((waiter) => waiter.done)]);
  const log = readLog(dir);
  assert.ok(!log.includes('OVERLAP'), `two commands overlapped: ${log.join(',')}`);
  assert.equal(log.filter((line) => line.startsWith('ran ')).length, 3);
  assert.equal(log[0], 'holder-end');
});

test('the repo root, a subfolder and a linked worktree share one lock', async () => {
  const { repo, worktree, sub } = makeRepo();
  const dir = gate();
  const first = lock([...HOLD, dir], { cwd: repo });
  await waitFor(held(dir), 'the holder to run');
  const fromWorktree = lock([...EXCLUSIVE, dir, 'worktree'], { cwd: worktree });
  const fromSub = lock([...EXCLUSIVE, dir, 'sub'], { cwd: sub });
  await waitFor(
    () => WAITING.test(fromWorktree.err()) && WAITING.test(fromSub.err()),
    'both callers to wait on the root holder',
  );
  release(dir);
  await Promise.all([first.done, fromWorktree.done, fromSub.done]);
  const log = readLog(dir);
  assert.ok(!log.includes('OVERLAP'));
  assert.deepEqual(log.slice(1).sort(), ['ran sub', 'ran worktree']);
});

test('killing the holder process group frees the lock at once', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const holder = lock([...HOLD, dir], { cwd: repo, detached: true });
  await waitFor(held(dir), 'the holder to run');
  process.kill(-holder.child.pid, 'SIGKILL');
  await holder.done;
  const next = await lock([BASH, '-c', 'echo next'], { cwd: repo }).done;
  assert.equal(next.stdout, 'next\n');
  assert.equal(next.stderr, '', 'the next push must not wait');
});

test('a child that outlives its killed parent keeps the lock until it ends', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  // The parent is killed; the background child still holds the inherited descriptor until it is released.
  // `held` is created by the child, so seeing it proves the child exists before the parent is killed.
  const holder = lock(
    [
      BASH,
      '-c',
      '( touch "$1/held"; while [ -d "$1" ] && [ ! -e "$1/release" ]; do sleep 0.05; done; echo child-end >> "$1/log" ) >/dev/null 2>&1 & wait',
      '_',
      dir,
    ],
    { cwd: repo },
  );
  await waitFor(held(dir), 'the surviving child to run');
  process.kill(holder.child.pid, 'SIGKILL');
  await holder.done;
  const second = lock([BASH, '-c', 'echo second >> "$1/log"', '_', dir], { cwd: repo });
  await waitFor(() => WAITING.test(second.err()), 'the waiting line while the child lives');
  release(dir);
  await second.done;
  assert.deepEqual(readLog(dir), ['child-end', 'second']);
});

for (const [signal, code] of [
  ['SIGTERM', 143],
  ['SIGINT', 130],
]) {
  test(`a waiter canceled with ${signal} never starts its command and leaves no flock behind`, async () => {
    const { repo } = makeRepo();
    const dir = gate();
    const first = lock([...HOLD, dir], { cwd: repo });
    await waitFor(held(dir), 'the holder to run');
    const waiter = lock([BASH, '-c', 'touch "$1/ran"', '_', dir], { cwd: repo });
    await waitFor(() => WAITING.test(waiter.err()), 'the waiting line');
    // Only this waiter's own flock child: another push or another run of this spec may be waiting on the host.
    const flocks = () =>
      spawnSync('pgrep', ['-x', '-P', String(waiter.child.pid), 'flock'])
        .stdout.toString()
        .split('\n')
        .filter(Boolean).length;
    // The waiting line is printed before flock is started, so wait for the child itself.
    await waitFor(() => flocks() === 1, 'the waiter to start its blocked flock');
    process.kill(waiter.child.pid, signal);
    const result = await waiter.done;
    assert.equal(result.code, code);
    assert.ok(!fs.existsSync(path.join(dir, 'ran')), 'a canceled waiter must not run its command');
    await waitFor(() => flocks() === 0, 'the blocked flock to be gone');
    release(dir);
    await first.done;
  });
}

test('flock missing from PATH: one warning, the command runs, its status passes through', async () => {
  const { repo } = makeRepo();
  const emptyBin = tmp('pre-push-empty-bin-');
  const env = { ...process.env, PATH: emptyBin };
  const result = await lock([BASH, '-c', 'echo ran; exit 7'], { cwd: repo, env }).done;
  assert.equal(result.code, 7);
  assert.equal(result.stdout, 'ran\n');
  assert.match(result.stderr, /flock is not installed, running without the push lock/);
  assert.equal(result.stderr.trim().split('\n').length, 1);
});

test('a lock file that cannot be opened rejects the push and never runs the command', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  // A directory where the lock file belongs: a deterministic open failure, even for a privileged user.
  fs.mkdirSync(path.join(repo, '.git', 'ikaro-pre-push.lock'));
  const result = await lock([BASH, '-c', 'touch "$1/ran"', '_', dir], { cwd: repo }).done;
  assert.equal(result.code, 1);
  assert.match(result.stderr, /cannot open the push lock/);
  assert.ok(!fs.existsSync(path.join(dir, 'ran')));
});

test('outside a git repository the push is rejected and the command never runs', async () => {
  const outside = tmp('pre-push-outside-');
  const dir = gate();
  const env = { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(outside) };
  const result = await lock([BASH, '-c', 'touch "$1/ran"', '_', dir], { cwd: outside, env }).done;
  assert.equal(result.code, 1);
  assert.match(result.stderr, /cannot resolve the git common directory/);
  assert.ok(!fs.existsSync(path.join(dir, 'ran')));
});

test('a flock failure that is not contention is rejected: no wait, no unlocked run', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const stubs = tmp('pre-push-stub-');
  fs.writeFileSync(path.join(stubs, 'flock'), '#!/bin/sh\nexit 71\n', { mode: 0o755 });
  const env = { ...process.env, PATH: `${stubs}${path.delimiter}${process.env.PATH}` };
  const result = await lock([BASH, '-c', 'touch "$1/ran"', '_', dir], { cwd: repo, env }).done;
  assert.equal(result.code, 1);
  assert.match(result.stderr, /flock failed \(exit 71\)/);
  assert.doesNotMatch(result.stderr, WAITING);
  assert.ok(!fs.existsSync(path.join(dir, 'ran')));
});

test('no command is a usage error', async () => {
  const { repo } = makeRepo();
  const result = await lock([], { cwd: repo }).done;
  assert.equal(result.code, 2);
  assert.match(result.stderr, /usage/);
});

// --- the glue in .githooks/pre-push -------------------------------------------------------------------------------

// The real hook file and script copied into <root>/hooks/{.githooks,scripts}, the way the main checkout lays them
// out, plus a fake `pnpm` that logs its arguments and fails the mutual-exclusion check when two run together.
// The hook runs by absolute path with the cwd inside a repository that has no scripts/ folder of its own.
function makeHookTree() {
  const repoSet = makeRepo();
  const hooks = path.join(repoSet.root, 'hooks');
  fs.mkdirSync(path.join(hooks, '.githooks'), { recursive: true });
  fs.mkdirSync(path.join(hooks, 'scripts'));
  const hook = path.join(hooks, '.githooks', 'pre-push');
  fs.copyFileSync(hookSource, hook);
  fs.chmodSync(hook, 0o755);
  fs.copyFileSync(script, path.join(hooks, 'scripts', 'pre-push-lock.sh'));

  const bin = path.join(repoSet.root, 'bin');
  const state = path.join(repoSet.root, 'state');
  fs.mkdirSync(bin);
  fs.mkdirSync(state);
  fs.writeFileSync(
    path.join(bin, 'pnpm'),
    [
      '#!/usr/bin/env bash',
      'echo "pnpm $*" >> "$PNPM_STATE/log"',
      'mkdir "$PNPM_STATE/busy" 2>/dev/null || echo OVERLAP >> "$PNPM_STATE/log"',
      'sleep "${PNPM_SLEEP:-0.3}"',
      'rmdir "$PNPM_STATE/busy" 2>/dev/null',
      'exit "${PNPM_EXIT:-0}"',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );

  const c0 = git(repoSet.repo, 'rev-parse', 'HEAD');
  fs.mkdirSync(path.join(repoSet.repo, 'apps'));
  fs.writeFileSync(path.join(repoSet.repo, 'apps', 'x.ts'), 'export const x = 1;\n');
  git(repoSet.repo, 'add', 'apps/x.ts');
  git(repoSet.repo, 'commit', '-q', '-m', 'app change');
  const c1 = git(repoSet.repo, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(repoSet.repo, 'note.md'), '# note\n');
  git(repoSet.repo, 'add', 'note.md');
  git(repoSet.repo, 'commit', '-q', '-m', 'docs change');
  const c2 = git(repoSet.repo, 'rev-parse', 'HEAD');

  const runHook = (kind, { cwd = repoSet.repo, sleep = '0.3', exit = '0' } = {}) => {
    const input =
      kind === 'app'
        ? `refs/heads/b ${c1} refs/heads/b ${c0}\n`
        : `refs/heads/b ${c2} refs/heads/b ${c1}\n`;
    return launch(hook, [], {
      cwd,
      input,
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        PNPM_STATE: state,
        PNPM_SLEEP: sleep,
        PNPM_EXIT: exit,
      },
    });
  };
  const pnpmLog = () => {
    const file = path.join(state, 'log');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
  };
  return { ...repoSet, runHook, pnpmLog };
}

test('hook: an app change runs pnpm ci:fast, and two hooks at once run it one after the other', async () => {
  const tree = makeHookTree();
  const first = tree.runHook('app', { sleep: '0.8' });
  await waitFor(() => tree.pnpmLog().length === 1, 'the first pnpm to start');
  const second = tree.runHook('app', { sleep: '0.8' });
  await waitFor(() => WAITING.test(second.err()), 'the second hook to wait');
  const results = await Promise.all([first.done, second.done]);
  assert.deepEqual(
    results.map((result) => result.code),
    [0, 0],
  );
  assert.deepEqual(tree.pnpmLog(), ['pnpm ci:fast', 'pnpm ci:fast']);
  assert.equal(results[0].stderr, '', 'the first hook never waited');
});

test('hook: a docs-only change runs pnpm architecture-check under the lock and prints the skip line', async () => {
  const tree = makeHookTree();
  const first = tree.runHook('docs', { sleep: '0.8' });
  await waitFor(() => tree.pnpmLog().length === 1, 'the first pnpm to start');
  const second = tree.runHook('docs', { sleep: '0.8' });
  await waitFor(() => WAITING.test(second.err()), 'the second hook to wait');
  const results = await Promise.all([first.done, second.done]);
  assert.deepEqual(tree.pnpmLog(), ['pnpm architecture-check', 'pnpm architecture-check']);
  assert.match(results[0].stdout, /only docs\/tooling changed/);
});

test('hook: a docs-only hook and an app hook started together share one lock', async () => {
  const tree = makeHookTree();
  const docs = tree.runHook('docs', { sleep: '0.8' });
  await waitFor(() => tree.pnpmLog().length === 1, 'the docs hook to start');
  const app = tree.runHook('app', { sleep: '0.8' });
  await waitFor(() => WAITING.test(app.err()), 'the app hook to wait behind the docs hook');
  await Promise.all([docs.done, app.done]);
  assert.deepEqual(tree.pnpmLog(), ['pnpm architecture-check', 'pnpm ci:fast']);
});

test('hook: a failing check makes the hook exit with its status', async () => {
  const tree = makeHookTree();
  for (const kind of ['app', 'docs']) {
    const result = await tree.runHook(kind, { exit: '3' }).done;
    assert.equal(result.code, 3, `${kind} hook`);
  }
});

test('hook: invoked by absolute path from a worktree that has no scripts folder, it still finds the script', async () => {
  const tree = makeHookTree();
  assert.ok(!fs.existsSync(path.join(tree.worktree, 'scripts')));
  const result = await tree.runHook('app', { cwd: tree.worktree }).done;
  assert.equal(result.code, 0);
  assert.deepEqual(tree.pnpmLog(), ['pnpm ci:fast']);
});
