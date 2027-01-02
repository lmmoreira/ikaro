'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { checkLegs, main, parseArgs } = require('./e2e-shard-union-check.cjs');

const A = 'apps/web/e2e/a.spec.ts';
const B = 'apps/web/e2e/helpers/b.spec.ts';
const FLOOR = { files: 2, tests: 2 };
const leg = (index) => path.join('reports', `playwright-results-${index}`, 'results.json');

function suite(file, ...statuses) {
  const specs = statuses.map((status, index) => ({ title: `t${index}`, tests: [{ status }] }));
  return { file, specs: [], suites: [{ file, specs }] };
}

const report = (suites, errors = []) => JSON.stringify({ suites, errors });

const completeRun = () => ({
  [leg(1)]: report([suite('a.spec.ts', 'expected')]),
  [leg(2)]: report([suite('helpers/b.spec.ts', 'expected')]),
});

function check(files, overrides = {}) {
  return checkLegs({
    dir: 'reports',
    shards: 2,
    folders: ['playwright-results-1', 'playwright-results-2'],
    read: (file) => {
      if (!(file in files)) throw new Error('ENOENT');
      return files[file];
    },
    onDisk: [A, B],
    floor: FLOOR,
    ...overrides,
  });
}

function assertFails(result, pattern) {
  assert.equal(result.ok, false);
  assert.match(result.problems.join('\n'), pattern);
}

test('passes when the legs together ran every spec once', () => {
  assert.deepEqual(check(completeRun()), { problems: [], files: 2, tests: 2, ok: true });
});

test('a missing or invalid leg report fails, with or without a selection', () => {
  const missing = { [leg(1)]: completeRun()[leg(1)] };
  assertFails(check(missing), /results\.json: cannot be read/);
  assertFails(check(missing, { selected: [A] }), /cannot be read/);
  assertFails(check({ ...completeRun(), [leg(2)]: '{}' }), /not a Playwright JSON report/);
});

test('a run error fails', () => {
  const files = { ...completeRun(), [leg(2)]: report([], [{ message: 'global setup died' }]) };
  assertFails(check(files, { selected: [A] }), /global setup died/);
});

test('a spec run twice or not at all fails', () => {
  const twice = { ...completeRun(), [leg(2)]: completeRun()[leg(1)] };
  assertFails(check(twice), /a\.spec\.ts: ran in 2 legs/);
  assertFails(check(twice), /b\.spec\.ts: ran in no leg/);
});

test('a finally failed test fails; a pass on retry passes once', () => {
  const withStatus = (status) => ({
    ...completeRun(),
    [leg(1)]: report([suite('a.spec.ts', status)]),
  });
  assertFails(check(withStatus('unexpected')), /a\.spec\.ts: "t0" unexpected/);
  assert.deepEqual(check(withStatus('flaky')).problems, []);
  assert.deepEqual(check(withStatus('skipped')).problems, []);
});

test('a pull request runs exactly the selected specs, with no floor, and a leg may be empty', () => {
  const files = { ...completeRun(), [leg(2)]: report([]) };
  const floor = { files: 99, tests: 99 };
  assert.equal(check(files, { selected: [A], floor }).ok, true);
  assertFails(check(completeRun(), { selected: [A] }), /b\.spec\.ts: ran but was not selected/);
  assert.equal(check({ [leg(1)]: report([]), [leg(2)]: report([]) }, { selected: [] }).ok, true);
});

test('a full run keeps the floor and the disk listing', () => {
  const floor = { files: 3, tests: 3 };
  assertFails(check(completeRun(), { floor }), /2 spec files ran, below[\s\S]*2 tests ran, below/);
  assertFails(check(completeRun(), { onDisk: [A] }), /b\.spec\.ts: ran but is not on disk/);
});

test('an unexpected report folder fails', () => {
  const folders = ['playwright-results-1', 'playwright-results-2', 'playwright-results-3'];
  assertFails(check(completeRun(), { folders }), /playwright-results-3: unexpected report folder/);
});

test('the command reads the selection list, and an unreadable one is an error', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-union-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };
  write(A, '');
  write('r/playwright-results-1/results.json', report([suite('a.spec.ts', 'expected')]));
  const args = (lists) => [
    '--dir',
    path.join(root, 'r'),
    '--shards',
    '1',
    '--selection',
    path.join(root, lists),
  ];
  write('lists/e2e.json', JSON.stringify({ suite: 'e2e', specs: [A], skipped: [] }));
  assert.equal(
    main(args('lists'), () => {}, root),
    0,
  );
  assert.throws(() => main(args('nowhere'), () => {}, root), /cannot be read/);
});

test('arguments are checked', () => {
  assert.deepEqual(parseArgs(['--dir', 'r', '--shards', '4']), { dir: 'r', shards: 4 });
  assert.throws(() => parseArgs(['--dir', 'r']), /usage/);
  assert.throws(() => parseArgs(['--dir', 'r', '--shards', '0']), /positive/);
  assert.throws(() => parseArgs(['--dir', 'r', '--shards', '4', '--selection']), /usage/);
});
