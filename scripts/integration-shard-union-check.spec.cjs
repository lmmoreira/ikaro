const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  checkShards,
  expectedReports,
  main,
  parseArgs,
  suitePath,
} = require('./integration-shard-union-check.cjs');

const ON_DISK = [
  'src/a.integration.spec.ts',
  'src/b.integration.spec.ts',
  'src/gcs.integration.spec.ts',
];
const FLOOR = { suites: 3, tests: 3 };
const report = (index) => path.join('reports', `backend-integration-report-${index}`);
const MAIN_1 = path.join(report(1), 'jest-main.json');
const GCS_1 = path.join(report(1), 'jest-gcs.json');
const MAIN_2 = path.join(report(2), 'jest-main.json');

function suite(file, statuses = ['passed'], status = 'passed') {
  return {
    name: `/home/runner/work/ikaro/ikaro/apps/backend/${file}`,
    status,
    assertionResults: statuses.map((each) => ({ status: each })),
  };
}

const jest = (...testResults) => JSON.stringify({ testResults });

function completeRun() {
  return {
    [MAIN_1]: jest(suite(ON_DISK[0])),
    [GCS_1]: jest(suite(ON_DISK[2])),
    [MAIN_2]: jest(suite(ON_DISK[1])),
  };
}

function check(files, overrides = {}) {
  return checkShards({
    dir: 'reports',
    shards: 2,
    folders: ['backend-integration-report-1', 'backend-integration-report-2'],
    list: (folder) =>
      Object.keys(files)
        .filter((file) => path.dirname(file) === folder)
        .map((file) => path.basename(file)),
    read: (file) => {
      if (!(file in files)) throw new Error('ENOENT');
      return files[file];
    },
    onDisk: ON_DISK,
    floor: FLOOR,
    ...overrides,
  });
}

function assertFails(result, pattern) {
  assert.equal(result.ok, false);
  assert.match(result.problems.join('\n'), pattern);
}

test('passes when both projects together ran every spec once', () => {
  assert.deepEqual(check(completeRun()), { problems: [], suites: 3, tests: 3, ok: true });
});

test('expects the real-storage report from the first shard only', () => {
  assert.deepEqual(expectedReports('reports', 2), [MAIN_1, GCS_1, MAIN_2]);
});

test('fails on a spec that ran in no shard', () => {
  const onDisk = [...ON_DISK, 'src/new.integration.spec.ts'];
  assertFails(check(completeRun(), { onDisk }), /src\/new\.integration\.spec\.ts: ran in no shard/);
});

test('fails on a spec that ran twice', () => {
  const files = { ...completeRun(), [MAIN_2]: jest(suite(ON_DISK[1]), suite(ON_DISK[0])) };
  assertFails(check(files), /a\.integration\.spec\.ts: ran 2 times/);
});

test('fails on a suite path that is not on disk', () => {
  const files = { ...completeRun(), [MAIN_2]: jest(suite(ON_DISK[1]), suite('src/x.spec.ts')) };
  assertFails(check(files), /src\/x\.spec\.ts: ran but is not on disk/);
});

for (const [title, file, content, pattern] of [
  ['a missing main report', MAIN_2, undefined, /jest-main\.json: cannot be read/],
  ['a missing real-storage report', GCS_1, undefined, /jest-gcs\.json: cannot be read/],
  ['a corrupt report', MAIN_1, '{"testResults":[', /jest-main\.json: cannot be read/],
  ['a report without results', GCS_1, '{}', /not a Jest JSON report/],
  ['a result without a name', MAIN_1, jest({}), /not a Jest JSON report/],
  ['an empty shard', MAIN_2, jest(), /ran no suites/],
  ['a suite with no tests', MAIN_2, jest(suite(ON_DISK[1], [])), /ran no tests/],
  ['a pending test', MAIN_2, jest(suite(ON_DISK[1], ['pending'])), /not passed \(pending\)/],
  ['a todo test', MAIN_2, jest(suite(ON_DISK[1], ['todo'])), /not passed \(todo\)/],
  ['a failed test', MAIN_2, jest(suite(ON_DISK[1], ['failed'], 'failed')), /suite failed/],
]) {
  test(`fails on ${title}`, () => {
    const files = completeRun();
    if (content === undefined) delete files[file];
    else files[file] = content;
    assertFails(check(files), pattern);
  });
}

test('fails on a report folder from a shard that should not exist', () => {
  const folders = [
    'backend-integration-report-1',
    'backend-integration-report-2',
    'backend-integration-report-3',
  ];
  assertFails(check(completeRun(), { folders }), /report-3: unexpected report folder/);
});

test('fails on a real-storage report from a shard that should not have run it', () => {
  const files = { ...completeRun(), [path.join(report(2), 'jest-gcs.json')]: jest() };
  assertFails(check(files), /report-2\/jest-gcs\.json: unexpected report/);
});

test('fails below the suite floor and below the test floor', () => {
  assertFails(
    check(completeRun(), { floor: { suites: 4, tests: 3 } }),
    /3 suites ran, below the floor of 4/,
  );
  assertFails(
    check(completeRun(), { floor: { suites: 3, tests: 4 } }),
    /3 tests ran, below the floor of 4/,
  );
});

test('reads a Windows-style or already relative suite path', () => {
  assert.equal(suitePath('C:\\r\\apps\\backend\\src\\a.integration.spec.ts'), ON_DISK[0]);
  assert.equal(suitePath(ON_DISK[0]), ON_DISK[0]);
});

test('takes --dir and --shards only', () => {
  assert.deepEqual(parseArgs(['--dir', 'r', '--shards', '4']), { dir: 'r', shards: 4 });
  for (const argv of [[], ['--dir', 'r'], ['--dir', 'r', '--shards', '0'], ['--x']]) {
    assert.throws(() => parseArgs(argv));
  }
});

test('a pull request must run exactly the selected specs, with no floor', () => {
  const files = { ...completeRun(), [GCS_1]: jest(), [MAIN_2]: jest() };
  const selected = [ON_DISK[0]];
  assert.equal(check(files, { selected, floor: { suites: 99, tests: 99 } }).ok, true);
  assertFails(
    check(files, { selected: [ON_DISK[0], ON_DISK[1]] }),
    /b\.integration.*ran in no shard/,
  );
  assertFails(
    check(completeRun(), { selected }),
    /b\.integration\.spec\.ts: ran but was not selected/,
  );
});

test('an explicit empty selection passes, and a missing report still fails', () => {
  const empty = { [MAIN_1]: jest(), [GCS_1]: jest(), [MAIN_2]: jest() };
  assert.equal(check(empty, { selected: [] }).ok, true);
  assert.equal(check(empty).ok, false);
  const missing = { [MAIN_1]: jest(), [GCS_1]: jest() };
  assertFails(check(missing, { selected: [] }), /cannot be read/);
});

test('the command compares the shards with the selection list, and a missing list is an error', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-union-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };
  write('r/backend-integration-report-1/jest-main.json', jest(suite(ON_DISK[0])));
  write('r/backend-integration-report-1/jest-gcs.json', jest());
  const list = (specs) => JSON.stringify({ suite: 'backend', specs, skipped: [] });
  const run = (lists) => {
    const args = ['--dir', path.join(root, 'r'), '--shards', '1'];
    return main([...args, '--selection', path.join(root, lists)], () => {});
  };
  write('lists/backend.json', list([`apps/backend/${ON_DISK[0]}`]));
  assert.equal(run('lists'), 0);
  write('lists/backend.json', list([`apps/backend/${ON_DISK[1]}`]));
  assert.equal(run('lists'), 1);
  assert.throws(() => run('nowhere'), /cannot be read/);
});
