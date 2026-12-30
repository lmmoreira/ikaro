'use strict';

// Specs of scripts/local-e2e.sh (TD82). The real script and lock script run from a temp tree, as real
// processes; only `docker`, `pnpm` and `ss` are faked, and both lock directories are temporary, so the
// developer's stack, ports and locks are never touched.

const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

for (const name of Object.keys(process.env)) {
  if (name.startsWith('IKARO_')) delete process.env[name];
}

const DOCKER = `#!/usr/bin/env bash
echo "docker $* [\${COMPOSE_PROJECT_NAME:-}]" >> "$STATE/docker.log"
case "$1" in
  ps)
    case " $* " in
      *" -q "*) cat "$STATE/e2e_containers" 2>/dev/null ;;
      *" -a "*) cat "$STATE/containers" "$STATE/stopped" 2>/dev/null ;;
      *) cat "$STATE/containers" 2>/dev/null ;;
    esac
    ;;
  compose)
    if [ -e "$STATE/e2e_containers" ]; then
      if [ -n "\${HANG_DOWN:-}" ]; then trap '' TERM; echo $$ > "$STATE/down.pid"; exec sleep 60; fi
      [ -z "\${FAIL_DOWN:-}" ] || exit 1
    fi
    rm -f "$STATE/e2e_containers"
    ;;
esac
exit 0
`;

const PNPM = `#!/usr/bin/env bash
echo "pnpm $*" >> "$STATE/pnpm.log"
case "$1:\${HANG_STAGE:-}" in
  infra:up:infra | db:migrate:migrate | db:seed:seed) echo $$ > "$STATE/stage.pid"; exec sleep 300 ;;
esac
case "$1" in
  infra:up)
    env | grep -E '^(COMPOSE_PROJECT_NAME|IKARO_COMPOSE_SUBNET|PLAYWRIGHT_HTML_OPEN)=' | sort > "$STATE/env"
    echo c1 > "$STATE/e2e_containers"
    [ "\${FAIL_STAGE:-}" != infra ] || exit 1
    ;;
  db:migrate)
    [ -z "\${TAKE_PORT:-}" ] || echo 3001 > "$STATE/ports"
    [ "\${FAIL_STAGE:-}" != migrate ] || exit 1
    ;;
  db:seed) [ "\${FAIL_STAGE:-}" != seed ] || exit 1 ;;
  --filter)
    [ "\${FAIL_STAGE:-}" != apps ] || exit 1
    [ "\${EXIT_APP:-}" != "$2" ] || exit 0
    [ "$2" != @ikaro/web ] || echo $$ > "$STATE/app.pid"
    exec sleep 300
    ;;
  exec)
    echo "\${IKARO_LOCK_TIMEOUT:-}" > "$STATE/limit"
    printf '%s\\n' "\${@:4}" > "$STATE/playwright.args"
    echo $$ > "$STATE/pw.pid"
    while [ -n "\${HOLD_PW:-}" ] && [ -d "$STATE" ] && [ ! -e "$STATE/release" ]; do sleep 0.05; done
    exit "\${PW_EXIT:-0}"
    ;;
esac
exit 0
`;

// The apps "listen" while the fake dev server lives; anything else in $STATE/ports is busy too.
const SS = `#!/usr/bin/env bash
[ -z "\${FAIL_SS:-}" ] || exit 1
if [ -z "\${NEVER_LISTEN:-}" ] && kill -0 "$(cat "$STATE/app.pid" 2>/dev/null)" 2>/dev/null; then
  for port in 3000 3001 3002; do echo "LISTEN 0 511 0.0.0.0:$port 0.0.0.0:*"; done
fi
for port in $(cat "$STATE/ports" 2>/dev/null); do echo "LISTEN 0 511 [::]:$port [::]:*"; done
`;

const roots = [];
const bystanders = [];

function makeTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'local-e2e-'));
  roots.push(root);
  for (const dir of ['scripts', 'bin', 'state', 'docker', 'apps/web']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  for (const file of ['local-e2e.sh', 'heavy-lock.sh']) {
    fs.copyFileSync(path.join(__dirname, file), path.join(root, 'scripts', file));
  }
  for (const [name, body] of [
    ['docker', DOCKER],
    ['pnpm', PNPM],
    ['ss', SS],
  ]) {
    fs.writeFileSync(path.join(root, 'bin', name), body, { mode: 0o755 });
  }
  const state = path.join(root, 'state');
  const env = {
    ...process.env,
    PATH: `${path.join(root, 'bin')}${path.delimiter}${process.env.PATH}`,
    STATE: state,
    IKARO_LOCK_DIR: path.join(root, 'locks'),
    IKARO_E2E_LOCK_DIR: path.join(root, 'e2e'),
  };
  const read = (name) => {
    try {
      return fs.readFileSync(path.join(state, name), 'utf8');
    } catch {
      return '';
    }
  };
  const lines = (name) => read(name).split('\n').filter(Boolean);
  return {
    root,
    env,
    state,
    read,
    lines,
    write: (name, text) => fs.writeFileSync(path.join(state, name), text),
    pid: (name) => Number(read(name).trim()),
    downs: () => lines('docker.log').filter((line) => line.startsWith('docker compose')),
    stages: () => lines('pnpm.log').map((line) => line.split(' ')[1]),
    containersLeft: () => fs.existsSync(path.join(state, 'e2e_containers')),
  };
}

function launch(tree, args, extra = {}, command) {
  const argv = command || [path.join(tree.root, 'scripts', 'local-e2e.sh'), ...args];
  const child = spawn('bash', argv, {
    cwd: tree.root,
    env: { ...tree.env, ...extra },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const done = new Promise((resolve) => {
    child.on('close', (code, signal) => resolve({ code, signal, output }));
  });
  return { child, done, output: () => output };
}

const run = (tree, args, extra) => launch(tree, args, extra).done;

async function waitFor(check, what, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`timed out waiting for ${what}`);
}

function alive(pid) {
  try {
    return !/State:\s+Z/.test(fs.readFileSync(`/proc/${pid}/status`, 'utf8'));
  } catch {
    return false;
  }
}

const isFree = (file) =>
  !fs.existsSync(file) || spawnSync('flock', ['-n', file, 'true']).status === 0;
const docLine = (tree) =>
  `local:e2e: what to do: read ${path.join(fs.realpathSync(tree.root), 'docs', 'LOCAL_RUN_LOCK.md')}\n`;
const e2eLock = (tree) => path.join(tree.env.IKARO_E2E_LOCK_DIR, 'e2e.lock');
const slot = (tree) => path.join(tree.env.IKARO_LOCK_DIR, 'heavy-1.lock');
const bothFree = (tree) => isFree(e2eLock(tree)) && isFree(slot(tree));

const pids = () => fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name));
const procFile = (pid, name) => {
  try {
    return fs.readFileSync(`/proc/${pid}/${name}`, 'utf8');
  } catch {
    return '';
  }
};
// The processes of this tree whose command line holds the given arguments.
const running = (tree, ...words) =>
  pids()
    .filter((pid) => {
      const argv = procFile(pid, 'cmdline').split('\0');
      return argv.some((arg) => arg.startsWith(tree.root)) && words.every((w) => argv.includes(w));
    })
    .map(Number);
// The holder that has e2e.lock, as it recorded itself there.
const holderPid = (tree) => Number(/^pid=(\d+)/.exec(fs.readFileSync(e2eLock(tree), 'utf8'))[1]);
const descendants = (pid) => {
  const children = pids()
    .filter(
      (p) =>
        procFile(p, 'stat')
          .replace(/^.*\) /, '')
          .split(' ')[1] === String(pid),
    )
    .map(Number);
  return [...children.flatMap(descendants), ...children];
};

// A run that is inside Playwright and stays there until `release` is written.
async function held(tree, extra = {}) {
  const started = launch(tree, ['e2e/a.spec.ts'], { HOLD_PW: '1', ...extra });
  await waitFor(() => tree.read('pw.pid').endsWith('\n'), `Playwright (${started.output()})`);
  return started;
}

test.afterEach(() => {
  for (const child of bystanders.splice(0)) child.kill('SIGKILL');
  for (const root of roots.splice(0)) {
    for (const pid of pids()) {
      const mine =
        procFile(pid, 'environ').includes(root) || procFile(pid, 'cmdline').includes(root);
      if (mine && Number(pid) !== process.pid) {
        try {
          process.kill(Number(pid), 'SIGKILL');
        } catch {
          // already gone
        }
      }
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('no arguments, or --exec without a command, print the usage and start nothing', async () => {
  const tree = makeTree();
  for (const args of [[], ['--exec']]) {
    const result = await run(tree, args);
    assert.equal(result.code, 2);
    assert.match(result.output, /usage: pnpm local:e2e/);
  }
  assert.deepEqual(tree.lines('pnpm.log'), []);
  assert.deepEqual(tree.lines('docker.log'), []);
});

test('a run starts the stack, passes the arguments to Playwright and removes everything', async () => {
  const tree = makeTree();
  const args = ['e2e/a.spec.ts', '-g', "UC 'one' $HOME", '--config', 'x.config.ts'];
  const result = await run(tree, args);
  assert.equal(result.code, 0, result.output);
  assert.deepEqual(tree.stages(), [
    'infra:up',
    'db:migrate',
    'db:seed',
    'build:libs',
    '--filter',
    '--filter',
    '--filter',
    'exec',
  ]);
  assert.deepEqual(tree.lines('playwright.args'), [
    '--workers=1',
    '--retries=0',
    '--timeout=90000',
    ...args,
  ]);
  assert.deepEqual(tree.lines('env'), [
    'COMPOSE_PROJECT_NAME=ikaro-e2e',
    'IKARO_COMPOSE_SUBNET=192.168.241.0/24',
    'PLAYWRIGHT_HTML_OPEN=never',
  ]);
  assert.equal(tree.pid('limit'), 3600);
  for (const down of tree.downs()) assert.match(down, / down -v .*\[ikaro-e2e\]$/);
  assert.ok(!tree.containersLeft());
  assert.ok(!alive(tree.pid('app.pid')), 'the apps must be gone');
  await waitFor(() => bothFree(tree), 'both locks to be free');
  assert.doesNotMatch(result.output, /left processes behind/);
});

test('--all adds no filter, a timeout of the caller wins, --ui and --debug get 900 s', async () => {
  const tree = makeTree();
  assert.equal((await run(tree, ['--all'])).code, 0);
  assert.deepEqual(tree.lines('playwright.args'), [
    '--workers=1',
    '--retries=0',
    '--timeout=90000',
  ]);
  assert.equal((await run(tree, ['--timeout=5', 'a'])).code, 0);
  assert.deepEqual(tree.lines('playwright.args'), [
    '--workers=1',
    '--retries=0',
    '--timeout=5',
    'a',
  ]);
  for (const flag of ['--ui', '--debug']) {
    assert.equal((await run(tree, [flag])).code, 0);
    assert.equal(tree.pid('limit'), 900, flag);
  }
});

test('a Playwright failure returns its status and tears down', async () => {
  const tree = makeTree();
  const result = await run(tree, ['a'], { PW_EXIT: '7' });
  assert.equal(result.code, 7, result.output);
  assert.ok(!tree.containersLeft());
});

test('a failure at each startup stage fails the run and tears down', async () => {
  for (const stage of ['infra', 'migrate', 'seed', 'apps']) {
    const tree = makeTree();
    const result = await run(tree, ['a'], { FAIL_STAGE: stage });
    assert.equal(result.code, 1, `${stage}: ${result.output}`);
    assert.ok(!tree.stages().includes('exec'), stage);
    assert.ok(!tree.containersLeft(), stage);
  }
});

test('one app that exits, even with status 0, ends the startup at once', async () => {
  const tree = makeTree();
  const extra = { EXIT_APP: '@ikaro/bff', NEVER_LISTEN: '1' };
  const result = await run(tree, ['a'], extra);
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /the bff app exited during startup/);
  assert.ok(!tree.stages().includes('exec'));
  assert.ok(!tree.containersLeft());
});

test('a caller cannot ask for retries', async () => {
  const tree = makeTree();
  for (const args of [['--retries=2'], ['a', '--retries', '1']]) {
    const result = await run(tree, args, { CI: '1' });
    assert.equal(result.code, 2, result.output);
    assert.match(result.output, /never retries/);
  }
  assert.deepEqual(tree.lines('pnpm.log'), []);
});

test('apps that never listen fail the run within the startup limit and tear down', async () => {
  const tree = makeTree();
  const result = await run(tree, ['a'], { NEVER_LISTEN: '1', IKARO_E2E_STARTUP_TIMEOUT: '1' });
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /did not listen/);
  assert.ok(!tree.containersLeft());
  assert.ok(!alive(tree.pid('app.pid')));
});

test('the time limit ends the run with 124 and tears down', async () => {
  const tree = makeTree();
  const result = await run(tree, ['a'], { HOLD_PW: '1', IKARO_LOCK_TIMEOUT: '3' });
  assert.equal(result.code, 124, result.output);
  assert.ok(!tree.containersLeft());
  assert.ok(!alive(tree.pid('pw.pid')));
  assert.ok(!alive(tree.pid('app.pid')));
});

for (const signal of ['SIGTERM', 'SIGKILL']) {
  test(`${signal} of the caller's whole process tree still tears the run down`, async () => {
    const tree = makeTree();
    const started = await held(tree);
    for (const pid of [...descendants(started.child.pid), started.child.pid]) {
      try {
        process.kill(pid, signal);
      } catch {
        // already gone
      }
    }
    await waitFor(() => !tree.containersLeft() && bothFree(tree), 'the teardown');
    assert.ok(!alive(tree.pid('pw.pid')));
    assert.ok(!alive(tree.pid('app.pid')));
  });
}

test('only the caller can write to the pipe that tells it is alive', async () => {
  const tree = makeTree();
  const started = await held(tree);
  const writers = pids().filter((pid) => {
    try {
      return fs.readdirSync(`/proc/${pid}/fd`).some((fd) => {
        const target = fs.readlinkSync(`/proc/${pid}/fd/${fd}`);
        if (!target.startsWith(tree.root) || !target.endsWith('/front')) return false;
        return (parseInt(/flags:\s+(\d+)/.exec(procFile(pid, `fdinfo/${fd}`))[1], 8) & 3) !== 0;
      });
    } catch {
      return false;
    }
  });
  assert.deepEqual(writers.map(Number), [started.child.pid]);
  tree.write('release', '');
  assert.equal((await started.done).code, 0);
});

test('a second run waits for e2e.lock without a slot, and killing it changes nothing', async () => {
  const tree = makeTree();
  const extra = { IKARO_LOCK_SLOTS: '2' };
  const first = await held(tree, extra);
  const second = launch(tree, ['b'], extra);
  await waitFor(() => /holds e2e\.lock, waiting/.test(second.output()), 'the waiting line');
  await waitFor(() => second.output().includes(docLine(tree)), 'the doc line of the waiter');
  assert.ok(isFree(path.join(tree.env.IKARO_LOCK_DIR, 'heavy-2.lock')), 'no slot while waiting');
  const downs = tree.downs().length;
  process.kill(-second.child.pid, 'SIGKILL');
  await waitFor(() => running(tree, '--holder').length === 0, 'the waiter to end');
  assert.equal(tree.downs().length, downs, 'a waiter removes nothing');
  assert.ok(tree.containersLeft(), 'the stack of the first run is untouched');
  tree.write('release', '');
  assert.equal((await first.done).code, 0);
  assert.equal(tree.stages().filter((stage) => stage === 'infra:up').length, 1);
});

test('runs with different IKARO_LOCK_DIR share one e2e.lock', async () => {
  const tree = makeTree();
  const first = await held(tree);
  const other = { IKARO_LOCK_DIR: path.join(tree.root, 'other'), IKARO_LOCK_NO_WAIT: '1' };
  const result = await run(tree, ['b'], other);
  assert.equal(result.code, 75, result.output);
  assert.match(result.output, /e2e: held by pid \d+, local:e2e/);
  assert.ok(result.output.includes(docLine(tree)), result.output);
  assert.ok(tree.containersLeft());
  tree.write('release', '');
  assert.equal((await first.done).code, 0);
});

// Holds the only slot until `free` is written.
async function takeSlot(tree) {
  const holder = launch(tree, [], {}, [
    path.join(tree.root, 'scripts', 'heavy-lock.sh'),
    'other',
    'bash',
    '-c',
    'touch "$STATE/taken"; while [ -d "$STATE" ] && [ ! -e "$STATE/free" ]; do sleep 0.05; done',
  ]);
  await waitFor(() => fs.existsSync(path.join(tree.state, 'taken')), 'the other job');
  return holder;
}

test('killing the caller while it waits for a slot starts nothing', async () => {
  const tree = makeTree();
  const other = await takeSlot(tree);
  const waiting = launch(tree, ['a']);
  await waitFor(() => /no free slot, waiting/.test(waiting.output()), 'the slot wait');
  process.kill(-waiting.child.pid, 'SIGKILL');
  await waitFor(() => isFree(e2eLock(tree)), 'e2e.lock to be free');
  tree.write('free', '');
  await other.done;
  assert.deepEqual(tree.lines('pnpm.log'), []);
});

test('a port that becomes busy during the slot wait refuses the run', async () => {
  const tree = makeTree();
  const other = await takeSlot(tree);
  const waiting = launch(tree, ['a']);
  await waitFor(() => /no free slot, waiting/.test(waiting.output()), 'the slot wait');
  tree.write('ports', '5432\n');
  tree.write('free', '');
  const result = await waiting.done;
  await other.done;
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /port 5432 is in use/);
  assert.deepEqual(tree.lines('pnpm.log'), []);
});

test('a dev container or a busy port refuses before anything starts', async () => {
  for (const [file, text, message] of [
    ['containers', 'ikaro-postgres docker\n', /dev container ikaro-postgres exists/],
    ['ports', '3000\n', /port 3000 is in use/],
    ['ports', '8025\n', /port 8025 is in use/],
    ['stopped', 'ikaro-gcs docker\n', /dev container ikaro-gcs exists/],
  ]) {
    const tree = makeTree();
    tree.write(file, text);
    const result = await run(tree, ['a']);
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, message);
    assert.deepEqual(tree.lines('pnpm.log'), []);
    for (const down of tree.downs()) assert.match(down, /\[ikaro-e2e\]$/);
  }
});

test('it is refused under a held slot', async () => {
  const tree = makeTree();
  const script = (name) => path.join(tree.root, 'scripts', name);
  const nested = await launch(tree, [], {}, [
    script('heavy-lock.sh'),
    'outer',
    'bash',
    script('local-e2e.sh'),
    'a',
  ]).done;
  assert.equal(nested.code, 1, nested.output);
  assert.match(nested.output, /already holds a lock slot/);
  assert.deepEqual(tree.lines('pnpm.log'), []);
});

test('a failed cleanup turns a green run red, a hung one ends it with 124', async () => {
  const failed = makeTree();
  const result = await run(failed, ['a'], { FAIL_DOWN: '1' });
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /still there after teardown/);

  const hung = makeTree();
  const late = await run(hung, ['a'], { HANG_DOWN: '1', IKARO_LOCK_CLEANUP_TIMEOUT: '12' });
  assert.equal(late.code, 124, late.output);
  assert.match(late.output, /still there after teardown:\s+ps: c1/);
  await waitFor(() => bothFree(hung), 'both locks to be free');
  assert.ok(!alive(hung.pid('down.pid')));
});

test('a killed holder: its processes are ended, nothing is removed until the next run', async () => {
  const tree = makeTree();
  const started = await held(tree);
  const downs = tree.downs().length;
  process.kill(holderPid(tree), 'SIGKILL');
  const result = await started.done;
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /without a status/);
  await waitFor(() => bothFree(tree), 'both locks to be free');
  assert.ok(!alive(tree.pid('pw.pid')));
  assert.ok(!alive(tree.pid('app.pid')));
  assert.equal(tree.downs().length, downs, 'the watcher runs no docker command');
  assert.ok(tree.containersLeft());

  fs.rmSync(path.join(tree.state, 'pnpm.log'));
  const next = await run(tree, ['a']);
  assert.equal(next.code, 0, next.output);
  assert.ok(!tree.containersLeft());
});

test('a holder killed during cleanup: the command in flight ends before e2e.lock frees', async () => {
  const tree = makeTree();
  const started = launch(tree, ['a'], { HANG_DOWN: '1' });
  await waitFor(() => tree.read('down.pid').endsWith('\n'), 'the teardown');
  process.kill(holderPid(tree), 'SIGKILL');
  await started.done;
  await waitFor(() => isFree(e2eLock(tree)), 'e2e.lock to be free');
  assert.ok(!alive(tree.pid('down.pid')));
});

test('after the holder and the watcher die, the next run first ends what was left', async () => {
  const tree = makeTree();
  const started = await held(tree);
  for (const pid of [...running(tree, '--watch'), holderPid(tree)]) process.kill(pid, 'SIGKILL');
  await started.done;
  const left = [tree.pid('pw.pid'), tree.pid('app.pid')];
  assert.ok(left.every(alive));
  // A detached process of another lock directory, and one with no marker, must survive the cleanup.
  const other = spawn('sleep', ['60'], { env: { ...tree.env, IKARO_E2E_RUN: '/somewhere/else' } });
  const unrelated = spawn('sleep', ['60']);
  bystanders.push(other, unrelated);
  fs.rmSync(path.join(tree.state, 'release'), { force: true });
  const next = await run(tree, ['a']);
  assert.equal(next.code, 0, next.output);
  assert.ok(!left.some(alive));
  assert.ok(alive(other.pid) && alive(unrelated.pid));
  assert.ok(!tree.containersLeft());
});

test('leftovers that cannot be removed refuse the next run', async () => {
  const tree = makeTree();
  tree.write('e2e_containers', 'c1\n');
  const result = await run(tree, ['a'], { FAIL_DOWN: '1' });
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /ps: c1/);
  assert.match(result.output, /not starting/);
  assert.deepEqual(tree.lines('pnpm.log'), []);
});

test('a hung removal of leftovers is bounded and refuses the run', async () => {
  const tree = makeTree();
  tree.write('e2e_containers', 'c1\n');
  const result = await run(tree, ['a'], { HANG_DOWN: '1', IKARO_LOCK_CLEANUP_TIMEOUT: '2' });
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /ps: c1/);
  assert.match(result.output, /not starting/);
  await waitFor(() => isFree(e2eLock(tree)), 'e2e.lock to be free');
});

function killTree(pid, signal) {
  for (const target of [...descendants(pid), pid]) {
    try {
      process.kill(target, signal);
    } catch {
      // already gone
    }
  }
}

for (const signal of ['SIGTERM', 'SIGKILL']) {
  for (const stage of ['infra', 'migrate', 'seed', 'apps']) {
    test(`${signal} of the caller during the ${stage} stage tears the run down`, async () => {
      const tree = makeTree();
      const extra = stage === 'apps' ? { NEVER_LISTEN: '1' } : { HANG_STAGE: stage };
      const started = launch(tree, ['a'], extra);
      const mark = stage === 'apps' ? 'app.pid' : 'stage.pid';
      await waitFor(() => tree.read(mark).endsWith('\n'), `the ${stage} stage`);
      killTree(started.child.pid, signal);
      await waitFor(() => !tree.containersLeft() && bothFree(tree), 'the teardown');
      assert.ok(!alive(tree.pid(mark)));
    });
  }

  test(`${signal} of the caller while it waits for e2e.lock or a slot starts nothing`, async () => {
    const locked = makeTree();
    const first = await held(locked);
    const second = launch(locked, ['b']);
    await waitFor(() => /holds e2e\.lock, waiting/.test(second.output()), 'the lock wait');
    killTree(second.child.pid, signal);
    await waitFor(() => running(locked, '--holder').length === 0, 'the waiter to end');
    locked.write('release', '');
    assert.equal((await first.done).code, 0);
    assert.equal(locked.stages().filter((stage) => stage === 'infra:up').length, 1);

    const slotted = makeTree();
    const other = await takeSlot(slotted);
    const waiting = launch(slotted, ['a']);
    await waitFor(() => /no free slot, waiting/.test(waiting.output()), 'the slot wait');
    killTree(waiting.child.pid, signal);
    await waitFor(() => isFree(e2eLock(slotted)), 'e2e.lock to be free');
    slotted.write('free', '');
    await other.done;
    assert.deepEqual(slotted.lines('pnpm.log'), []);
  });
}

for (const [when, extra, mark] of [
  ['while testing', { HOLD_PW: '1' }, 'pw.pid'],
  ['during cleanup', { HANG_DOWN: '1' }, 'down.pid'],
]) {
  test(`a run waiting for a holder that is killed ${when} starts`, async () => {
    const tree = makeTree();
    const first = launch(tree, ['a'], extra);
    await waitFor(() => tree.read(mark).endsWith('\n'), mark);
    const second = launch(tree, ['b']);
    await waitFor(() => /holds e2e\.lock, waiting/.test(second.output()), 'the lock wait');
    process.kill(holderPid(tree), 'SIGKILL');
    await first.done;
    const result = await second.done;
    assert.equal(result.code, 0, result.output);
    assert.ok(!tree.containersLeft());
  });
}

test('apps left by a killed holder and watcher do not keep the slot', async () => {
  const tree = makeTree();
  const started = await held(tree);
  for (const pid of [...running(tree, '--watch'), holderPid(tree)]) process.kill(pid, 'SIGKILL');
  await started.done;
  for (const pid of [...running(tree, '--job'), tree.pid('pw.pid')]) process.kill(pid, 'SIGKILL');
  await waitFor(() => isFree(slot(tree)) && isFree(e2eLock(tree)), 'both locks to be free');
  assert.ok(alive(tree.pid('app.pid')));
});

test('with only the watcher killed, the run completes and tears down', async () => {
  const tree = makeTree();
  const started = await held(tree);
  for (const pid of running(tree, '--watch')) process.kill(pid, 'SIGKILL');
  tree.write('release', '');
  const result = await started.done;
  assert.equal(result.code, 0, result.output);
  assert.ok(!tree.containersLeft());
});

test('the watcher never signals another process that got the PID of the holder', async () => {
  const tree = makeTree();
  const bystander = spawn('sleep', ['60']);
  bystanders.push(bystander);
  const result = spawnSync(
    'bash',
    [
      '-c',
      'exec 6</dev/null; exec bash "$1" --watch "$2" 1 "$3"',
      '_',
      path.join(tree.root, 'scripts', 'local-e2e.sh'),
      String(bystander.pid),
      tree.state,
    ],
    { env: tree.env, timeout: 20000 },
  );
  assert.equal(result.status, 0);
  assert.ok(alive(bystander.pid));
});

test('--exec returns its status, and the run deletes no file of the checkout', async () => {
  const tree = makeTree();
  const files = ['AGENTS.md', 'CLAUDE.md'].map((name) => path.join(tree.root, 'apps/web', name));
  const script = 'echo mine > apps/web/AGENTS.md; echo mine > apps/web/CLAUDE.md; exit 9';
  const result = await run(tree, ['--exec', 'bash', '-c', script]);
  assert.equal(result.code, 9, result.output);
  assert.ok(files.every((file) => fs.existsSync(file)));
});

test('a process the run detached is ended by the teardown', async () => {
  const tree = makeTree();
  const detached = 'setsid -f bash -c \'echo $$ > "$STATE/detached.pid"; exec sleep 300\'';
  const script = `${detached}; while [ ! -s "$STATE/detached.pid" ]; do sleep 0.02; done`;
  const result = await run(tree, ['--exec', 'bash', '-c', script]);
  assert.equal(result.code, 0, result.output);
  assert.ok(tree.pid('detached.pid') > 0);
  assert.ok(!alive(tree.pid('detached.pid')));
});

test('a bad slot count or time limit fails the run before anything starts', async () => {
  for (const extra of [{ IKARO_LOCK_SLOTS: '0' }, { IKARO_LOCK_TIMEOUT: 'soon' }]) {
    const tree = makeTree();
    const result = await run(tree, ['a'], extra);
    assert.equal(result.code, 1, result.output);
    assert.deepEqual(tree.lines('pnpm.log'), []);
  }
});

test('a caller cannot ask for more than one worker', async () => {
  const tree = makeTree();
  for (const args of [['--workers=4'], ['--workers', '4'], ['-j4'], ['a', '-j', '4']]) {
    const result = await run(tree, args);
    assert.equal(result.code, 2, result.output);
    assert.match(result.output, /runs one worker/);
  }
  assert.deepEqual(tree.lines('pnpm.log'), []);
});

test('a port probe that fails refuses the run', async () => {
  const tree = makeTree();
  const result = await run(tree, ['a'], { FAIL_SS: '1' });
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /cannot list the listening ports/);
  assert.deepEqual(tree.lines('pnpm.log'), []);
});

test('a removal of leftovers that lost its holder and watcher is ended by the next run', async () => {
  const tree = makeTree();
  tree.write('e2e_containers', 'c1\n');
  const first = launch(tree, ['a'], { HANG_DOWN: '1' });
  await waitFor(() => tree.read('down.pid').endsWith('\n'), 'the removal');
  const orphan = tree.pid('down.pid');
  const [dir] = fs.readdirSync(tree.env.IKARO_E2E_LOCK_DIR).filter((n) => n.startsWith('e2e-run-'));
  const holder = Number(fs.readFileSync(path.join(tree.env.IKARO_E2E_LOCK_DIR, dir, 'holder')));
  for (const pid of [...running(tree, '--watch'), holder]) process.kill(pid, 'SIGKILL');
  await first.done;
  assert.ok(alive(orphan));
  const next = await run(tree, ['a']);
  assert.equal(next.code, 0, next.output);
  assert.ok(!alive(orphan));
});

test('Ctrl-C of the run tears it down', async () => {
  const tree = makeTree();
  const started = await held(tree);
  process.kill(-started.child.pid, 'SIGINT');
  await waitFor(() => !tree.containersLeft() && bothFree(tree), 'the teardown');
  assert.ok(!alive(tree.pid('pw.pid')));
  assert.ok(!alive(tree.pid('app.pid')));
});

test('an app port taken while the stack starts fails the run before the apps', async () => {
  const tree = makeTree();
  const result = await run(tree, ['a'], { TAKE_PORT: '1' });
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /port 3001 is in use.*the apps were not started/);
  assert.deepEqual(tree.stages(), ['infra:up', 'db:migrate', 'db:seed']);
  assert.ok(!tree.containersLeft());
});
