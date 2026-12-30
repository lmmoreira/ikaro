'use strict';

// Specs of scripts/local-int.sh (TD82). The real script and lock run from a temp tree; only `pnpm` is
// faked. The last tests pin what was removed with it, so no doc or command brings a full local run back.

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const repo = path.resolve(__dirname, '..');
const tmpDirs = [];
test.after(() => tmpDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

// The stub logs "<folder>: <args>". For a `--listTests` call it prints a spec when LIST_<project> is set
// and fails when FAIL_LIST_<project> is set; a run exits with EXIT_<script or jest>.
const PNPM = `#!/usr/bin/env bash
echo "$(basename "$PWD"): $*" >> "$LOG"
if [ "$1 $2 $5" = "exec jest --listTests" ]; then
  project=\${4//-/_}
  fail="FAIL_LIST_$project"; list="LIST_$project"
  [ -z "\${!fail:-}" ] || exit 1
  if [ -n "\${!list:-}" ]; then
    case " $* " in
      *" --json"* | *" --output"*) ;;
      *) echo "/x/a.integration.spec.ts" ;;
    esac
  fi
  exit 0
fi
case "$1 $2" in
  "run test:integration:main") exit "\${EXIT_MAIN:-0}" ;;
  "run test:integration:gcs") exit "\${EXIT_GCS:-0}" ;;
  *) exit "\${EXIT_JEST:-0}" ;;
esac
`;

function localInt(args, env = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'local-int-'));
  tmpDirs.push(root);
  for (const dir of ['scripts', 'bin', 'apps/backend', 'apps/bff']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  for (const file of ['local-int.sh', 'heavy-lock.sh']) {
    fs.copyFileSync(path.join(__dirname, file), path.join(root, 'scripts', file));
  }
  fs.writeFileSync(path.join(root, 'bin', 'pnpm'), PNPM, { mode: 0o755 });
  const log = path.join(root, 'log');
  const result = spawnSync('bash', [path.join(root, 'scripts', 'local-int.sh'), ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${path.join(root, 'bin')}${path.delimiter}${process.env.PATH}`,
      IKARO_LOCK_DIR: path.join(root, 'locks'),
      LOG: log,
      ...env,
    },
  });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  return { ...result, calls, runs: calls.filter((call) => !call.includes('--listTests')) };
}

const BOTH = { LIST_integration: '1', LIST_integration_gcs: '1' };

test('no arguments, a lone target or an unknown one print the usage and run nothing', () => {
  for (const args of [[], ['backend'], ['bff'], ['web', 'x']]) {
    const result = localInt(args);
    assert.equal(result.status, 2, args.join(' '));
    assert.match(result.stderr, /usage: pnpm local:int/);
    assert.deepEqual(result.calls, []);
  }
});

test('backend --all runs both projects with no argument', () => {
  const result = localInt(['backend', '--all'], BOTH);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.runs, [
    'backend: run test:integration:main',
    'backend: run test:integration:gcs',
  ]);
});

test('a spec that matches one backend project runs that project only', () => {
  const main = localInt(['backend', 'src/a'], { LIST_integration: '1' });
  assert.deepEqual(main.runs, ['backend: run test:integration:main src/a']);
  const gcs = localInt(['backend', 'src/a'], { LIST_integration_gcs: '1' });
  assert.deepEqual(gcs.runs, ['backend: run test:integration:gcs src/a']);
  assert.equal(gcs.status, 0);
});

test('--findRelatedTests and its files reach the listing and both runs, past a `--`', () => {
  const result = localInt(['backend', '--', '--findRelatedTests', 'src/a.ts'], BOTH);
  assert.deepEqual(result.calls, [
    'backend: exec jest --selectProjects integration --listTests --findRelatedTests src/a.ts',
    'backend: exec jest --selectProjects integration-gcs --listTests --findRelatedTests src/a.ts',
    'backend: run test:integration:main --findRelatedTests src/a.ts',
    'backend: run test:integration:gcs --findRelatedTests src/a.ts',
  ]);
});

test('options that change or redirect the listing go to the run only', () => {
  for (const options of [
    ['--json'],
    ['--outputFile=r.json', '--json'],
    ['--outputFile', 'r.json'],
  ]) {
    const result = localInt(['backend', 'src/a', ...options], { LIST_integration: '1' });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.runs, [
      `backend: run test:integration:main src/a ${options.join(' ')}`,
    ]);
  }
});

test('a report file is refused when both backend projects would write it', () => {
  for (const option of [['--outputFile=r.json'], ['--outputFile', 'r.json']]) {
    const result = localInt(['backend', 'src/a', ...option], BOTH);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /overwrite the --outputFile report/);
    assert.deepEqual(result.runs, []);
  }
});

test('no match in either backend project fails', () => {
  const result = localInt(['backend', 'src/nothing']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no integration spec matches: src\/nothing/);
  assert.deepEqual(result.runs, []);
});

test('a Jest failure while listing is a failure, never "no match"', () => {
  for (const [failing, other] of [
    ['integration', 'gcs'],
    ['integration_gcs', 'main'],
  ]) {
    const result = localInt(['backend', 'src/a'], { ...BOTH, [`FAIL_LIST_${failing}`]: '1' });
    assert.equal(result.status, 1, failing);
    assert.match(result.stderr, /could not list/);
    assert.deepEqual(result.runs, [`backend: run test:integration:${other} src/a`]);
  }
});

test('the first non-zero exit is returned and the second project still runs', () => {
  const result = localInt(['backend', '--all'], { ...BOTH, EXIT_MAIN: '3', EXIT_GCS: '4' });
  assert.equal(result.status, 3);
  assert.equal(result.runs.length, 2);
  assert.equal(localInt(['backend', '--all'], { ...BOTH, EXIT_GCS: '4' }).status, 4);
});

test('bff: --all runs the component script; arguments go before the unit-spec filter', () => {
  assert.deepEqual(localInt(['bff', '--all']).runs, ['bff: run test:component']);
  const one = localInt(['bff', 'src/a'], { EXIT_JEST: '5' });
  assert.equal(one.status, 5);
  assert.deepEqual(one.runs, [
    'bff: exec jest src/a --testPathIgnorePatterns=^(?!.*component\\.spec\\.ts$)',
  ]);
});

const read = (file) => fs.readFileSync(path.join(repo, file), 'utf8');
const markdownIn = (dir) =>
  fs
    .readdirSync(path.join(repo, dir))
    .filter((name) => name.endsWith('.md'))
    .map((name) => path.join(dir, name));

test('the full-run scripts are gone', () => {
  const root = JSON.parse(read('package.json')).scripts;
  for (const name of ['ci:integration', 'ci:full', 'ci:local']) assert.equal(root[name], undefined);
  const backend = JSON.parse(read('apps/backend/package.json')).scripts;
  assert.equal(backend['test:integration'], undefined);
  assert.ok(!fs.existsSync(path.join(repo, 'scripts', 'ci-local.sh')));
  for (const name of ['infra:e2e', 'infra:e2e:down', 'test:e2e'])
    assert.equal(root[name], undefined);
  const web = JSON.parse(read('apps/web/package.json')).scripts;
  for (const name of ['e2e', 'e2e:ui']) assert.equal(web[name], undefined);
  assert.ok(!fs.existsSync(path.join(repo, 'scripts', 'infra-e2e.sh')));
});

test('no command file or current doc asks for a removed script or a direct integration run', () => {
  const files = [
    ...markdownIn('.claude/commands'),
    ...markdownIn('docs'),
    'README.md',
    'packages/hotsite-templates/README.md',
    '.copilot/context.md',
  ];
  const stale =
    /ci:(integration|full|local)\b|ci-local|pre-push-lock|test:integration(?![:\w])|jest [^`\n]*--selectProjects integration|infra[:-]e2e|test:e2e\b|(npx|pnpm exec) playwright test/;
  const hits = files.flatMap((file) =>
    read(file)
      .split('\n')
      // Listing specs runs none of them, so `/pre-pr` may still count them with Jest.
      .flatMap((line, index) =>
        stale.test(line) && !line.includes('--listTests') ? [`${file}:${index + 1}`] : [],
      ),
  );
  assert.deepEqual(hits, []);
});

test('`pnpm test` in the backend and the BFF runs the unit specs only', () => {
  for (const app of ['backend', 'bff']) {
    const { scripts } = JSON.parse(read(`apps/${app}/package.json`));
    assert.equal(scripts.test, 'pnpm run test:unit');
  }
});
