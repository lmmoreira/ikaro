'use strict';

// Specs of scripts/heavy-lock.sh and of the glue in .githooks/pre-push that calls it (TD72, TD82). Every
// test runs the real script (and, for the glue, the real hook file copied into a temp tree) as real
// processes, in a real temp git repository with a real linked worktree and its own lock directory, so the
// developer's real locks are never touched. Only `pnpm` is faked, in some hook tests.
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

const script = path.resolve(__dirname, 'heavy-lock.sh');
const hookSource = path.resolve(__dirname, '..', '.githooks', 'pre-push');
const WAITING = /no free slot, waiting/;
const DOC_LINE = /^heavy-lock: what to do: read (.+)$/m;
const docOf = (checkout) => path.join(fs.realpathSync(checkout), 'docs', 'LOCAL_RUN_LOCK.md');
// A fixture checkout gets its own doc, so a test can open the path a message names.
const writeDoc = (checkout) => {
  fs.mkdirSync(path.join(checkout, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(checkout, 'docs', 'LOCAL_RUN_LOCK.md'), `doc of ${checkout}\n`);
};
const openNamedDoc = (output) => fs.readFileSync(DOC_LINE.exec(output)[1], 'utf8');

for (const name of Object.keys(process.env)) {
  if (name.startsWith('IKARO_')) delete process.env[name];
}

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
  const root = tmp('heavy-lock-');
  process.env.IKARO_LOCK_DIR = path.join(root, 'locks');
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
  // A script that refuses at once may exit before its stdin is closed.
  child.stdin.on('error', (error) => {
    if (error.code !== 'EPIPE') throw error;
  });
  child.stdin.end(input || '');
  const done = new Promise((resolve) => {
    child.on('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
  return { child, done, out: () => stdout, err: () => stderr };
}

function lock(args, options) {
  return launch(BASH, [script, 'spec', ...args], options);
}
const run = (args, options) => launch(BASH, [script, ...args], options);
const withEnv = (extra) => ({ ...process.env, ...extra });
const lockFile = (n = 1) => path.join(process.env.IKARO_LOCK_DIR, `heavy-${n}.lock`);

function alive(pid) {
  try {
    return !/State:\s+Z/.test(fs.readFileSync(`/proc/${pid}/status`, 'utf8'));
  } catch {
    return false;
  }
}
const pidIn = (dir, name) => Number(fs.readFileSync(path.join(dir, name), 'utf8').trim());
const hasPid = (dir, name) => () =>
  fs.existsSync(path.join(dir, name)) &&
  fs.readFileSync(path.join(dir, name), 'utf8').endsWith('\n');
// Ends the command's process group, which the supervisor made separate from its own.
const killGroup = (pid) => {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // already gone
  }
};
// A command that ignores SIGTERM, with a grandchild that inherits that.
const STUBBORN = 'trap "" TERM; sleep 60 & echo $! > "$1/grand"; echo $$ > "$1/child"; wait';
const slotIsFree = async (cwd) =>
  (await lock([BASH, '-c', 'true'], { cwd, env: withEnv({ IKARO_LOCK_NO_WAIT: '1' }) }).done)
    .code === 0;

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

test('the repo root, a subfolder, a linked worktree and another clone share one lock', async () => {
  const { root, repo, worktree, sub } = makeRepo();
  const clone = path.join(root, 'clone');
  git(root, 'clone', '-q', repo, clone);
  const dir = gate();
  const first = lock([...HOLD, dir], { cwd: repo });
  await waitFor(held(dir), 'the holder to run');
  const fromWorktree = lock([...EXCLUSIVE, dir, 'worktree'], { cwd: worktree });
  const fromSub = lock([...EXCLUSIVE, dir, 'sub'], { cwd: sub });
  const fromClone = run(['ci:fast', ...EXCLUSIVE, dir, 'clone'], { cwd: clone });
  await waitFor(
    () => [fromWorktree, fromSub, fromClone].every((caller) => WAITING.test(caller.err())),
    'every caller to wait on the root holder',
  );
  release(dir);
  await Promise.all([first.done, fromWorktree.done, fromSub.done, fromClone.done]);
  const log = readLog(dir);
  assert.ok(!log.includes('OVERLAP'));
  assert.deepEqual(log.slice(1).sort(), ['ran clone', 'ran sub', 'ran worktree']);
});

test('killing the holder and its command frees the lock at once', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const holder = lock([BASH, '-c', 'echo $$ > "$1/child"; sleep 60', '_', dir], { cwd: repo });
  await waitFor(hasPid(dir, 'child'), 'the holder to run');
  process.kill(holder.child.pid, 'SIGKILL');
  killGroup(pidIn(dir, 'child'));
  await holder.done;
  await waitFor(() => !alive(pidIn(dir, 'child')), 'the command to be gone');
  const next = await lock([BASH, '-c', 'echo next'], { cwd: repo }).done;
  assert.equal(next.stdout, 'next\n');
  assert.equal(next.stderr, '', 'the next run must not wait');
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
  await exited(holder.child);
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
  test(`a waiter canceled with ${signal} never starts its command`, async () => {
    const { repo } = makeRepo();
    const dir = gate();
    const first = lock([...HOLD, dir], { cwd: repo });
    await waitFor(held(dir), 'the holder to run');
    const waiter = lock([BASH, '-c', 'touch "$1/ran"', '_', dir], { cwd: repo });
    await waitFor(() => WAITING.test(waiter.err()), 'the waiting line');
    process.kill(waiter.child.pid, signal);
    const result = await waiter.done;
    assert.equal(result.code, code);
    release(dir);
    await first.done;
    assert.ok(await slotIsFree(repo));
    assert.ok(!fs.existsSync(path.join(dir, 'ran')), 'a canceled waiter must not run its command');
  });
}

test('flock missing from PATH: nothing runs', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const env = withEnv({ PATH: tmp('heavy-lock-empty-bin-') });
  const result = await lock([BASH, '-c', 'touch "$1/ran"', '_', dir], { cwd: repo, env }).done;
  assert.equal(result.code, 1);
  assert.match(result.stderr, /flock is required/);
  assert.ok(!fs.existsSync(path.join(dir, 'ran')));
});

test('a lock file that cannot be opened rejects the push and never runs the command', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  // A directory where the lock file belongs: a deterministic open failure, even for a privileged user.
  fs.mkdirSync(lockFile(), { recursive: true });
  const result = await lock([BASH, '-c', 'touch "$1/ran"', '_', dir], { cwd: repo }).done;
  assert.equal(result.code, 1);
  assert.match(result.stderr, /cannot open the lock/);
  assert.ok(!fs.existsSync(path.join(dir, 'ran')));
});

test('a lock directory that cannot be created: nothing runs', async () => {
  const { root, repo } = makeRepo();
  const dir = gate();
  fs.writeFileSync(path.join(root, 'file'), '');
  const env = withEnv({ IKARO_LOCK_DIR: path.join(root, 'file', 'locks') });
  const result = await lock([BASH, '-c', 'touch "$1/ran"', '_', dir], { cwd: repo, env }).done;
  assert.equal(result.code, 1);
  assert.match(result.stderr, /cannot create the lock directory/);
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

test('a waiter is told the PID, label, worktree and start time of the holder', async () => {
  const { repo, worktree } = makeRepo();
  const dir = gate();
  const first = run(['first-label', ...HOLD, dir], { cwd: worktree });
  await waitFor(held(dir), 'the holder to run');
  const second = lock([BASH, '-c', 'true'], { cwd: repo });
  await waitFor(() => WAITING.test(second.err()), 'the waiting line');
  const details = new RegExp(
    `held by pid ${first.child.pid}, first-label in ${fs.realpathSync(worktree)}, since \\d{4}-`,
  );
  await waitFor(() => details.test(second.err()), 'the holder details');
  release(dir);
  await Promise.all([first.done, second.done]);
});

test('no-wait exits 75 without running the command', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const first = lock([...HOLD, dir], { cwd: repo });
  await waitFor(held(dir), 'the holder to run');
  const env = withEnv({ IKARO_LOCK_NO_WAIT: '1' });
  const result = await lock([BASH, '-c', 'touch "$1/ran"', '_', dir], { cwd: repo, env }).done;
  assert.equal(result.code, 75);
  assert.match(result.stderr, /no free slot[\s\S]*held by pid/);
  assert.ok(!fs.existsSync(path.join(dir, 'ran')));
  release(dir);
  await first.done;
});

test('a wait and a no-wait refusal name the lock doc, by a path that exists', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const first = lock([...HOLD, dir], { cwd: repo });
  await waitFor(held(dir), 'the holder to run');
  const env = withEnv({ IKARO_LOCK_NO_WAIT: '1' });
  const refused = await lock([BASH, '-c', 'true'], { cwd: repo, env }).done;
  const waiting = lock([BASH, '-c', 'true'], { cwd: repo });
  await waitFor(() => DOC_LINE.test(waiting.err()), 'the doc line of the waiter');
  release(dir);
  await Promise.all([first.done, waiting.done]);
  for (const output of [refused.stderr, waiting.err()]) {
    const named = DOC_LINE.exec(output)[1];
    assert.equal(named, docOf(path.resolve(__dirname, '..')));
    assert.ok(fs.existsSync(named), `${named} does not exist`);
  }
});

test('the doc path is full and right for a relative call from a subfolder, with spaces in it', async () => {
  const { root, repo } = makeRepo();
  const checkout = path.join(root, 'a checkout');
  fs.mkdirSync(path.join(checkout, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(checkout, 'apps', 'web'), { recursive: true });
  fs.copyFileSync(script, path.join(checkout, 'scripts', 'heavy-lock.sh'));
  writeDoc(checkout);
  const dir = gate();
  const first = lock([...HOLD, dir], { cwd: repo });
  await waitFor(held(dir), 'the holder to run');
  const env = withEnv({ IKARO_LOCK_NO_WAIT: '1' });
  for (const [cwd, relative] of [
    [checkout, 'scripts/heavy-lock.sh'],
    [path.join(checkout, 'apps', 'web'), '../../scripts/heavy-lock.sh'],
    [path.join(checkout, 'scripts'), 'heavy-lock.sh'],
  ]) {
    const result = await launch(BASH, [relative, 'spec', BASH, '-c', 'true'], { cwd, env }).done;
    assert.equal(DOC_LINE.exec(result.stderr)[1], docOf(checkout), `${relative} from ${cwd}`);
    assert.equal(openNamedDoc(result.stderr), `doc of ${checkout}\n`);
  }
  release(dir);
  await first.done;
});

test('with 2 slots two run together and a third waits for whichever frees first', async () => {
  const { repo } = makeRepo();
  const env = withEnv({ IKARO_LOCK_SLOTS: '2' });
  const [one, two, log] = [gate(), gate(), gate()];
  const first = lock([...HOLD, one], { cwd: repo, env });
  await waitFor(held(one), 'the first holder');
  const second = lock([...HOLD, two], { cwd: repo, env });
  await waitFor(held(two), 'the second holder, next to the first');
  const third = lock([BASH, '-c', 'echo third >> "$1/log"', '_', log], { cwd: repo, env });
  await waitFor(() => WAITING.test(third.err()), 'the third to wait');
  release(two);
  assert.equal((await third.done).code, 0);
  assert.deepEqual(readLog(log), ['third']);
  release(one);
  await Promise.all([first.done, second.done]);
});

test('an invalid slot count or time limit is an error and nothing runs', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  for (const name of ['IKARO_LOCK_SLOTS', 'IKARO_LOCK_TIMEOUT']) {
    for (const value of ['0', '-1', 'abc', '1.5']) {
      const env = withEnv({ [name]: value });
      const result = await lock([BASH, '-c', 'touch "$1/ran"', '_', dir], { cwd: repo, env }).done;
      assert.equal(result.code, 1, `${name}=${value}`);
      assert.match(result.stderr, new RegExp(`${name} must be a positive integer`));
    }
  }
  assert.ok(!fs.existsSync(path.join(dir, 'ran')));
});

test('a nested call runs at once and takes no second slot', async () => {
  const { repo } = makeRepo();
  const env = withEnv({ IKARO_LOCK_NO_WAIT: '1', IKARO_LOCK_SLOTS: '2' });
  const result = await lock(
    [BASH, script, 'inner', BASH, '-c', `[ ! -e "${lockFile(2)}" ] && echo inner`],
    { cwd: repo, env },
  ).done;
  assert.equal(result.code, 0);
  assert.equal(result.stdout, 'inner\n');
});

test('--owns is true only under a held slot of an ancestor with the recorded start time', async () => {
  const { repo } = makeRepo();
  const owns = () => run(['--owns'], { cwd: repo }).done;
  assert.equal((await owns()).code, 1, 'free lock');
  const inside = await lock([BASH, script, '--owns'], { cwd: repo }).done;
  assert.equal(inside.code, 0, 'a descendant of the holder');
  assert.equal((await owns()).code, 1, 'after the holder ended, its record is stale');

  const dir = gate();
  const first = lock([...HOLD, dir], { cwd: repo });
  await waitFor(held(dir), 'the holder to run');
  assert.equal((await owns()).code, 1, 'another process holds the lock');
  release(dir);
  await first.done;

  const reused = await lock(
    [BASH, '-c', 'sed -i "s/^start=.*/start=1/" "$1"; bash "$2" --owns', '_', lockFile(), script],
    { cwd: repo },
  ).done;
  assert.equal(reused.code, 1, 'the same PID with another start time is another process');
});

test('the time limit ends a command and grandchild that ignore SIGTERM, and nothing else', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const bystander = launch('sleep', ['60']);
  const result = await lock([BASH, '-c', STUBBORN, '_', dir], {
    cwd: repo,
    env: withEnv({ IKARO_LOCK_TIMEOUT: '1' }),
  }).done;
  assert.equal(result.code, 124);
  assert.match(result.stderr, /passed the time limit of 1s/);
  await waitFor(
    () => !alive(pidIn(dir, 'child')) && !alive(pidIn(dir, 'grand')),
    'the group to end',
  );
  assert.ok(alive(bystander.child.pid));
  bystander.child.kill();
  assert.ok(await slotIsFree(repo));
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  test(`a group ${signal} through \`pnpm run\` ends the whole tree and frees the lock`, async () => {
    const { repo } = makeRepo();
    const dir = gate();
    fs.writeFileSync(path.join(dir, 'job.sh'), STUBBORN);
    fs.writeFileSync(
      path.join(repo, 'package.json'),
      JSON.stringify({
        name: 'spec',
        private: true,
        scripts: { job: `bash "${script}" job bash "${dir}/job.sh" "${dir}"` },
      }),
    );
    const job = launch('pnpm', ['run', 'job'], { cwd: repo, detached: true });
    await waitFor(hasPid(dir, 'child'), `the command to run (${job.err()})`, 60000);
    process.kill(-job.child.pid, signal);
    await waitFor(
      () => !alive(pidIn(dir, 'child')) && !alive(pidIn(dir, 'grand')),
      'the tree to end',
    );
    await job.done;
    assert.ok(await slotIsFree(repo));
  });
}

test('a killed supervisor leaves the slot held while its command lives', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const holder = lock([BASH, '-c', 'echo $$ > "$1/child"; sleep 60', '_', dir], { cwd: repo });
  await waitFor(hasPid(dir, 'child'), 'the command to run');
  const command = pidIn(dir, 'child');
  try {
    process.kill(holder.child.pid, 'SIGKILL');
    await exited(holder.child);
    assert.ok(alive(command));
    assert.ok(!(await slotIsFree(repo)));
  } finally {
    killGroup(command);
  }
  await waitFor(() => !alive(command), 'the command to be gone');
  assert.ok(await slotIsFree(repo));
});

for (const [what, command] of [
  ['a shell child', 'sleep 60 & echo $! > "$1/left"; exit 7'],
  // Node closes the lock descriptor in its children, so the descriptor alone would free the slot.
  [
    'a Node child',
    `exec node -e 'const c = require("child_process").spawn("sleep", ["60"], { stdio: "ignore" }); require("fs").writeFileSync(process.argv[1] + "/left", c.pid + "\\n"); c.unref(); process.exitCode = 7' "$1"`,
  ],
]) {
  test(`${what} left behind is ended before the slot is released`, async () => {
    const { repo } = makeRepo();
    const dir = gate();
    const result = await lock([BASH, '-c', command, '_', dir], { cwd: repo }).done;
    assert.equal(result.code, 7, result.stderr);
    assert.match(result.stderr, /'spec' left processes behind/);
    await waitFor(() => !alive(pidIn(dir, 'left')), 'the leftover to be gone');
    assert.ok(await slotIsFree(repo));
  });
}

test('a cancelled run leaves no time-limit timer behind', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const limit = '4747';
  const timers = () =>
    fs.readdirSync('/proc').filter((pid) => {
      try {
        return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8') === `sleep\0${limit}\0`;
      } catch {
        return false;
      }
    });
  const run = lock([BASH, '-c', 'echo $$ > "$1/job"; exec sleep 60', '_', dir], {
    cwd: repo,
    env: withEnv({ IKARO_LOCK_TIMEOUT: limit }),
  });
  await waitFor(() => fs.existsSync(path.join(dir, 'job')) && timers().length === 1, 'the run');
  run.child.kill('SIGTERM');
  assert.equal((await run.done).code, 143);
  await waitFor(() => timers().length === 0, 'the timer to be gone');
});

test('--status shows every slot, held or free', async () => {
  const { repo } = makeRepo();
  const env = withEnv({ IKARO_LOCK_SLOTS: '2' });
  const dir = gate();
  const first = run(['busy-label', ...HOLD, dir], { cwd: repo, env });
  await waitFor(held(dir), 'the holder to run');
  const status = await run(['--status'], { cwd: repo, env }).done;
  assert.equal(status.code, 0);
  assert.match(status.stdout, /slot 1: held by pid \d+, busy-label[\s\S]*slot 2: free/);
  release(dir);
  await first.done;
});

test('--status shows a held slot past the configured count, and no free one', async () => {
  const { repo } = makeRepo();
  const two = withEnv({ IKARO_LOCK_SLOTS: '2' });
  const one = gate();
  const other = gate();
  const first = run(['first-label', ...HOLD, one], { cwd: repo, env: two });
  await waitFor(held(one), 'the first holder to run');
  const second = run(['second-label', ...HOLD, other], { cwd: repo, env: two });
  await waitFor(held(other), 'the second holder to run');
  const status = () => run(['--status'], { cwd: repo, env: withEnv({}) }).done;
  assert.match((await status()).stdout, /slot 2: held by pid \d+, second-label/);
  release(other);
  await second.done;
  assert.doesNotMatch((await status()).stdout, /slot 2/);
  release(one);
  await first.done;
});

// --- what a caller adds around the command -------------------------------------------------------------

// A cleanup that records whether the slot was still held while it ran.
const PROBE =
  'flock -n "$IKARO_LOCK_DIR/heavy-1.lock" true && echo released > "$OUT" || echo held > "$OUT"';
const cleanupIn = (dir, command = PROBE, extra = {}) =>
  withEnv({ OUT: path.join(dir, 'cleaned'), IKARO_LOCK_CLEANUP: command, ...extra });
const cleaned = (dir) => fs.readFileSync(path.join(dir, 'cleaned'), 'utf8').trim();

test('the cleanup runs after success, failure and the time limit, with the slot still held', async () => {
  const { repo } = makeRepo();
  for (const [command, code, extra] of [
    ['true', 0, {}],
    ['exit 7', 7, {}],
    ['sleep 60', 124, { IKARO_LOCK_TIMEOUT: '1' }],
  ]) {
    const dir = gate();
    const env = cleanupIn(dir, PROBE, extra);
    const result = await lock([BASH, '-c', command], { cwd: repo, env }).done;
    assert.equal(result.code, code, result.stderr);
    assert.equal(cleaned(dir), 'held', command);
  }
});

for (const [signal, code] of [
  ['SIGTERM', 143],
  ['SIGINT', 130],
  ['SIGHUP', 129],
]) {
  test(`the cleanup runs after ${signal}`, async () => {
    const { repo } = makeRepo();
    const dir = gate();
    const holder = lock([BASH, '-c', 'echo $$ > "$1/child"; sleep 60', '_', dir], {
      cwd: repo,
      env: cleanupIn(dir),
    });
    await waitFor(hasPid(dir, 'child'), 'the command to run');
    holder.child.kill(signal);
    assert.equal((await holder.done).code, code);
    assert.equal(cleaned(dir), 'held');
  });
}

test('a waiter that is canceled runs no cleanup', async () => {
  const { repo } = makeRepo();
  const [dir, other] = [gate(), gate()];
  const first = lock([...HOLD, dir], { cwd: repo });
  await waitFor(held(dir), 'the holder to run');
  const waiter = lock([BASH, '-c', 'true'], { cwd: repo, env: cleanupIn(other) });
  await waitFor(() => WAITING.test(waiter.err()), 'the waiting line');
  waiter.child.kill('SIGTERM');
  await waiter.done;
  release(dir);
  await first.done;
  assert.ok(!fs.existsSync(path.join(other, 'cleaned')));
});

test('TERM during the cleanup of a successful command does not stop it', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const slow = 'touch "$OUT.started"; sleep 1; echo done > "$OUT"';
  const holder = lock([BASH, '-c', 'true'], { cwd: repo, env: cleanupIn(dir, slow) });
  await waitFor(() => fs.existsSync(path.join(dir, 'cleaned.started')), 'the cleanup');
  holder.child.kill('SIGTERM');
  assert.equal((await holder.done).code, 0);
  assert.equal(cleaned(dir), 'done');
});

test('a failed cleanup makes a green run fail and keeps the status of a failed one', async () => {
  const { repo } = makeRepo();
  for (const [command, code] of [
    ['true', 5],
    ['exit 7', 7],
  ]) {
    const env = withEnv({ IKARO_LOCK_CLEANUP: 'exit 5' });
    const result = await lock([BASH, '-c', command], { cwd: repo, env }).done;
    assert.equal(result.code, code);
    assert.match(result.stderr, /cleanup of 'spec' failed/);
  }
});

test('a hung cleanup is ended at its deadline with what it started, and the slot is freed', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const env = cleanupIn(dir, 'sleep 60 & echo $! > "$OUT"; wait', {
    IKARO_LOCK_CLEANUP_TIMEOUT: '1',
  });
  const result = await lock([BASH, '-c', 'true'], { cwd: repo, env }).done;
  assert.equal(result.code, 124);
  assert.match(result.stderr, /passed 1s and was ended/);
  await waitFor(() => !alive(pidIn(dir, 'cleaned')), 'the cleanup tree to end');
  assert.ok(await slotIsFree(repo));
});

test('the status file holds the final status, after the cleanup', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const file = path.join(dir, 'status');
  const env = withEnv({ IKARO_LOCK_STATUS_FILE: file, IKARO_LOCK_CLEANUP: 'exit 5' });
  await lock([BASH, '-c', 'true'], { cwd: repo, env }).done;
  assert.equal(fs.readFileSync(file, 'utf8'), '5\n');
});

test('neither the timer of a killed holder nor the command keeps the extra lock', async () => {
  const { root, repo } = makeRepo();
  const dir = gate();
  const extra = path.join(root, 'extra.lock');
  const entry = `exec 7>>"${extra}"; flock 7; IKARO_LOCK_EXTRA_FD=7 exec bash "${script}" spec bash -c 'echo $$ > "$1/child"; sleep 60' _ "${dir}"`;
  const holder = launch(BASH, ['-c', entry], { cwd: repo });
  await waitFor(hasPid(dir, 'child'), 'the command to run');
  holder.child.kill('SIGKILL');
  await exited(holder.child);
  try {
    assert.equal(spawnSync('flock', ['-n', extra, 'true']).status, 0, 'the extra lock is free');
  } finally {
    killGroup(pidIn(dir, 'child'));
  }
  // The timer is still alive here; it holds no slot either.
  await waitFor(() => !alive(pidIn(dir, 'child')), 'the command to be gone');
  assert.ok(await slotIsFree(repo));
});

test('a lock call of the command inherits neither the cleanup nor the status file', async () => {
  const { repo } = makeRepo();
  const dir = gate();
  const file = path.join(dir, 'status');
  const env = cleanupIn(dir, 'echo ran >> "$OUT"', { IKARO_LOCK_STATUS_FILE: file });
  const nested = 'IKARO_LOCK_DIR="$2" bash "$1" inner true && test ! -e "$3"';
  const args = [BASH, '-c', nested, '_', script, gate(), file];
  const result = await lock(args, { cwd: repo, env }).done;
  assert.equal(result.code, 0, result.stderr);
  assert.equal(cleaned(dir), 'ran');
});

test('--status shows the holder of e2e.lock', async () => {
  const { root, repo } = makeRepo();
  const env = withEnv({ IKARO_E2E_LOCK_DIR: root });
  const free = await run(['--status'], { cwd: repo, env }).done;
  assert.match(free.stdout, /e2e: free/);
  const entry = `exec 7>>"${root}/e2e.lock"; flock 7; printf 'pid=%s\\nlabel=local:e2e\\n' $$ > "${root}/e2e.lock"; exec bash "${script}" --status`;
  const held = await launch(BASH, ['-c', entry], { cwd: repo, env }).done;
  assert.match(held.stdout, /e2e: held by pid \d+, local:e2e/);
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
  fs.copyFileSync(script, path.join(hooks, 'scripts', 'heavy-lock.sh'));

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
      // A test that needs a run to stay inside sets PNPM_HOLD and releases it itself: no timed overlap.
      'sleep 0.3',
      'while [ -n "${PNPM_HOLD:-}" ] && [ -d "$PNPM_STATE" ] && [ ! -e "$PNPM_STATE/release" ]; do sleep 0.05; done',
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

  const runHook = (kind, { cwd = repoSet.repo, hold = false, exit = '0' } = {}) => {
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
        PNPM_HOLD: hold ? '1' : '',
        PNPM_EXIT: exit,
      },
    });
  };
  const pnpmLog = () => {
    const file = path.join(state, 'log');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
  };
  return { ...repoSet, runHook, pnpmLog, releaseHooks: () => release(state) };
}

test('hook: an app change runs pnpm ci:fast, and two hooks at once run it one after the other', async () => {
  const tree = makeHookTree();
  const first = tree.runHook('app', { hold: true });
  await waitFor(() => tree.pnpmLog().length === 1, 'the first pnpm to start');
  const second = tree.runHook('app', { hold: true });
  await waitFor(() => WAITING.test(second.err()), 'the second hook to wait');
  tree.releaseHooks();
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
  const first = tree.runHook('docs', { hold: true });
  await waitFor(() => tree.pnpmLog().length === 1, 'the first pnpm to start');
  const second = tree.runHook('docs', { hold: true });
  await waitFor(() => WAITING.test(second.err()), 'the second hook to wait');
  tree.releaseHooks();
  const results = await Promise.all([first.done, second.done]);
  assert.deepEqual(tree.pnpmLog(), ['pnpm architecture-check', 'pnpm architecture-check']);
  assert.match(results[0].stdout, /only docs\/tooling changed/);
});

test('hook: a docs-only hook and an app hook started together share one lock', async () => {
  const tree = makeHookTree();
  const docs = tree.runHook('docs', { hold: true });
  await waitFor(() => tree.pnpmLog().length === 1, 'the docs hook to start');
  const app = tree.runHook('app', { hold: true });
  await waitFor(() => WAITING.test(app.err()), 'the app hook to wait behind the docs hook');
  tree.releaseHooks();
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

test('hook: a wait from a worktree without the doc names the doc of the hook checkout', async () => {
  const tree = makeHookTree();
  const checkout = path.join(tree.root, 'hooks');
  writeDoc(checkout);
  assert.ok(!fs.existsSync(path.join(tree.worktree, 'docs')));
  const first = tree.runHook('app', { hold: true });
  await waitFor(() => tree.pnpmLog().length === 1, 'the first pnpm to start');
  const second = tree.runHook('app', { cwd: tree.worktree });
  await waitFor(() => DOC_LINE.test(second.err()), 'the doc line of the second hook');
  tree.releaseHooks();
  assert.equal(DOC_LINE.exec(second.err())[1], docOf(checkout));
  assert.equal(openNamedDoc(second.err()), `doc of ${checkout}\n`);
  await Promise.all([first.done, second.done]);
});

test('hook: the real `pnpm ci:fast` chain nests inside the hook lock without waiting', async () => {
  const tree = makeHookTree();
  const root = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(root.scripts['ci:fast'], 'bash scripts/heavy-lock.sh ci:fast pnpm ci:fast:run');
  fs.writeFileSync(
    path.join(tree.repo, 'package.json'),
    JSON.stringify({
      name: 'spec',
      private: true,
      scripts: {
        'ci:fast': `bash "${script}" ci:fast pnpm ci:fast:run`,
        'ci:fast:run': 'echo heavy-ran',
      },
    }),
  );
  const head = git(tree.repo, 'rev-parse', 'HEAD');
  const base = git(tree.repo, 'rev-parse', 'HEAD~2');
  const hook = path.join(tree.root, 'hooks', '.githooks', 'pre-push');
  const result = await launch(hook, [], {
    cwd: tree.repo,
    input: `refs/heads/b ${head} refs/heads/b ${base}\n`,
    env: withEnv({ IKARO_LOCK_NO_WAIT: '1' }),
  }).done;
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /heavy-ran/);
});
