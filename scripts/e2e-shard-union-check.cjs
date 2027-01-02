'use strict';

// The Playwright legs each run part of the suite (TD84-S4). This checks that together they ran what
// they should: on `main` every spec file on disk and no fewer than the floor below, on a pull request
// exactly the files `test-select.cjs plan` listed. It reads Playwright's own JSON reports only, and a
// report that is missing or unreadable is a failure, never an empty leg.
//
//   node scripts/e2e-shard-union-check.cjs --dir <folder> --shards <n> [--selection <folder>]
//
// `<folder>` holds one `playwright-results-<i>` folder per leg with its `results.json`, as
// actions/download-artifact writes them. Run from the repository root.

const fs = require('node:fs');
const path = require('node:path');

const { SUITES, readList } = require('./test-select.cjs');

// The suite on `main` when selection shipped. Lower them only in a reviewed diff that says which
// tests were removed and why; they may be raised at any time.
const FLOOR = { files: 86, tests: 412 };
const FOLDER_PREFIX = 'playwright-results-';
const { root: E2E_ROOT, suffix: SPEC_SUFFIX } = SUITES.e2e;
// `flaky` is a test that failed and passed on a retry.
const PASSING = new Set(['expected', 'flaky', 'skipped']);

// Every test of a report suite, with the file it is in (relative to Playwright's test folder).
function testsOf(suite) {
  const own = (suite.specs ?? []).flatMap((spec) =>
    (spec.tests ?? []).map((test) => ({ title: spec.title, status: test.status })),
  );
  return [...own, ...(suite.suites ?? []).flatMap(testsOf)];
}

function readReport(file, read) {
  let report;
  try {
    report = JSON.parse(read(file));
  } catch (error) {
    return { files: [], problems: [`${file}: cannot be read (${error.message})`] };
  }
  if (!Array.isArray(report?.suites) || !Array.isArray(report?.errors)) {
    return { files: [], problems: [`${file}: not a Playwright JSON report`] };
  }
  return {
    files: report.suites.map((suite) => ({ file: E2E_ROOT + suite.file, tests: testsOf(suite) })),
    problems: report.errors.map((error) => `${file}: run error: ${error.message}`),
  };
}

function checkLegs({ dir, shards, folders, read, onDisk, selected = null, floor = FLOOR }) {
  const names = Array.from({ length: shards }, (_, index) => `${FOLDER_PREFIX}${index + 1}`);
  const reports = names.map((name) => readReport(path.join(dir, name, 'results.json'), read));
  const ran = reports.flatMap((report) => report.files);
  const tests = ran.flatMap(({ file, tests: own }) => own.map((test) => ({ file, ...test })));
  const counts = new Map();
  for (const { file } of ran) counts.set(file, (counts.get(file) ?? 0) + 1);
  const expected = selected ?? onDisk;
  const wanted = new Set(expected);
  const unexpected = selected === null ? 'is not on disk' : 'was not selected';
  const problems = [
    ...folders
      .filter((folder) => !names.includes(folder))
      .map((folder) => `${folder}: unexpected report folder`),
    ...reports.flatMap((report) => report.problems),
    ...expected.filter((file) => !counts.has(file)).map((file) => `${file}: ran in no leg`),
    ...[...counts]
      .filter(([, count]) => count > 1)
      .map(([file, count]) => `${file}: ran in ${count} legs`),
    ...[...counts.keys()]
      .filter((file) => !wanted.has(file))
      .map((file) => `${file}: ran but ${unexpected}`),
    ...tests
      .filter((test) => !PASSING.has(test.status))
      .map((test) => `${test.file}: "${test.title}" ${test.status}`),
  ];
  if (selected === null && counts.size < floor.files) {
    problems.push(`${counts.size} spec files ran, below the floor of ${floor.files}`);
  }
  if (selected === null && tests.length < floor.tests) {
    problems.push(`${tests.length} tests ran, below the floor of ${floor.tests}`);
  }
  return { problems, files: counts.size, tests: tests.length, ok: problems.length === 0 };
}

function parseArgs(argv) {
  const [dirFlag, dir, shardsFlag, shards, selectionFlag, selection, ...rest] = argv;
  const count = Number(shards);
  const selectionOk =
    selectionFlag === undefined || (selectionFlag === '--selection' && Boolean(selection));
  if (dirFlag !== '--dir' || !dir || shardsFlag !== '--shards' || !selectionOk || rest.length > 0) {
    throw new Error('usage: --dir <folder> --shards <n> [--selection <folder>]');
  }
  if (!Number.isInteger(count) || count < 1) throw new Error('--shards needs a positive integer');
  return { dir, shards: count, ...(selection && { selection }) };
}

function listOnDisk(root) {
  return fs
    .readdirSync(path.join(root, E2E_ROOT), { recursive: true })
    .map((entry) => E2E_ROOT + entry.split(path.sep).join('/'))
    .filter((file) => file.endsWith(SPEC_SUFFIX));
}

function main(argv, write, root = path.resolve(__dirname, '..')) {
  const { dir, shards, selection } = parseArgs(argv);
  const result = checkLegs({
    dir,
    shards,
    folders: fs.existsSync(dir) ? fs.readdirSync(dir) : [],
    read: (file) => fs.readFileSync(file, 'utf8'),
    onDisk: listOnDisk(root),
    selected: selection ? readList(selection, 'e2e').specs : null,
  });
  write(`Legs ran ${result.files} spec files and ${result.tests} tests.`);
  if (result.ok) return 0;
  write(['The legs did not run what they should:', ...result.problems].join('\n  '));
  return 1;
}

module.exports = { FLOOR, checkLegs, listOnDisk, main, parseArgs };

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2), (text) => console.log(text));
  } catch (error) {
    console.error(`e2e-shard-union-check: ${error.message}`);
    process.exitCode = 2;
  }
}
