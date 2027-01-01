'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  checkShards,
  main,
  parseArgs,
  specFiles,
  suitePath,
} = require('./web-shard-union-check.cjs');

const LISTING = 'shared/a.spec.ts\nfeatures/b.spec.tsx\n';
const BLOBS = ['blob-1.json', 'blob-2.json'];

function suite(file, statuses = ['passed'], status = 'passed') {
  return {
    name: `/home/runner/work/ikaro/ikaro/apps/web/${file}`,
    status,
    assertionResults: statuses.map((each) => ({ status: each })),
  };
}

const COMPLETE = [suite('shared/a.spec.ts'), suite('features/b.spec.tsx', ['passed', 'passed'])];

function check({ suites = COMPLETE, blobs = BLOBS, readBlob = () => '[]', report, listing } = {}) {
  return checkShards({
    shards: 2,
    blobs,
    readBlob,
    report: report ?? JSON.stringify({ testResults: suites }),
    listing: listing ?? LISTING,
  });
}

test('passes when every listed spec ran once and passed', () => {
  assert.deepEqual(check(), { problems: [], files: 2, tests: 3, ok: true });
});

const FAILURES = [
  ['a spec in no shard', { suites: [COMPLETE[0]] }, /b\.spec\.tsx: ran in no shard/],
  ['a spec run twice', { suites: [...COMPLETE, COMPLETE[0]] }, /a\.spec\.ts: ran 2 times/],
  [
    'a spec that is not listed',
    { suites: [...COMPLETE, suite('shared/c.spec.ts')] },
    /c\.spec\.ts: ran but is not a listed spec/,
  ],
  [
    'a skipped test',
    { suites: [suite('shared/a.spec.ts', ['passed', 'skipped']), COMPLETE[1]] },
    /1 test\(s\) not passed \(skipped\)/,
  ],
  [
    'a todo test',
    { suites: [suite('shared/a.spec.ts', ['todo']), COMPLETE[1]] },
    /not passed \(todo\)/,
  ],
  [
    'a failed test',
    { suites: [suite('shared/a.spec.ts', ['failed'], 'failed'), COMPLETE[1]] },
    /suite failed/,
  ],
  [
    'a spec with no tests',
    { suites: [suite('shared/a.spec.ts', []), COMPLETE[1]] },
    /a\.spec\.ts: ran no tests/,
  ],
  ['a missing blob', { blobs: ['blob-1.json'] }, /blob-2\.json: missing blob/],
  ['an extra blob', { blobs: [...BLOBS, 'blob-3.json'] }, /blob-3\.json: unexpected blob/],
  ['a misnamed blob', { blobs: ['blob-1.json', 'blob.json'] }, /blob\.json: unexpected blob/],
  ['an empty blob', { readBlob: () => '' }, /blob-1\.json: unreadable blob/],
  ['a truncated blob', { readBlob: () => '[{"a"' }, /blob-1\.json: unreadable blob/],
  ['an unreadable report', { report: '{' }, /merged report cannot be read/],
  ['a report of another shape', { report: '{}' }, /not a JSON test report/],
  ['an empty file list', { listing: '\n' }, /the spec file list is empty/],
];

for (const [title, input, message] of FAILURES) {
  test(`fails on ${title}`, () => {
    const result = check(input);
    assert.equal(result.ok, false);
    assert.match(result.problems.join('\n'), message);
  });
}

test('reads spec paths relative to apps/web and drops other lines', () => {
  assert.deepEqual(specFiles('noise\nproxy.spec.ts\n\n'), ['proxy.spec.ts']);
  assert.equal(suitePath('C:\\repo\\apps\\web\\shared\\a.spec.ts'), 'shared/a.spec.ts');
});

test('rejects missing, unknown and invalid arguments', () => {
  const valid = ['--blobs', 'b', '--shards', '4', '--report', 'r', '--files', 'f'];
  assert.deepEqual(parseArgs(valid), { blobs: 'b', shards: 4, report: 'r', files: 'f' });
  assert.throws(() => parseArgs(valid.slice(0, 6)), /usage/);
  assert.throws(() => parseArgs(['--dir', ...valid.slice(1)]), /usage/);
  assert.throws(() => parseArgs(valid.with(3, '0')), /positive integer/);
});

test('reads the files from disk and exits by the result', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'web-shard-'));
  const blobs = path.join(root, 'blobs');
  const report = path.join(root, 'merged.json');
  const files = path.join(root, 'files.txt');
  fs.mkdirSync(blobs);
  for (const name of BLOBS) fs.writeFileSync(path.join(blobs, name), '[]');
  fs.writeFileSync(report, JSON.stringify({ testResults: COMPLETE }));
  fs.writeFileSync(files, LISTING);
  const argv = ['--blobs', blobs, '--shards', '2', '--report', report, '--files', files];
  const lines = [];

  assert.equal(
    main(argv, (line) => lines.push(line)),
    0,
  );
  fs.rmSync(path.join(blobs, 'blob-2.json'));
  assert.equal(
    main(argv, (line) => lines.push(line)),
    1,
  );
  assert.match(lines.join('\n'), /blob-2\.json: missing blob/);
  fs.rmSync(root, { recursive: true, force: true });
});
