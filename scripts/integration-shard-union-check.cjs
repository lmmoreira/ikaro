'use strict';

// CI runs the backend integration suite in shards (TD62-S2). This checks that the shards together
// ran it all: every `*.integration.spec.ts` on disk exactly once, none failed, pending or empty,
// and no fewer suites and tests than the floor below. It reads Jest's own JSON only, and a report
// that is missing or unreadable is a failure, never an empty shard.
//
//   node scripts/integration-shard-union-check.cjs --dir <folder> --shards <n> [--selection <folder>]
//
// With `--selection` (a pull request, TD84-S4) the shards must have run exactly the backend specs
// `test-select.cjs plan` listed, and the floor does not apply. Run from the repository root.
//
// `<folder>` holds one `backend-integration-report-<i>` folder per shard, as
// actions/download-artifact writes them. The first shard also carries the real-storage project.

const fs = require('node:fs');
const path = require('node:path');

const { listOnDisk } = require('./integration-projects-check.cjs');
const { readList } = require('./test-select.cjs');

// The suite on `main` when sharding shipped. Lower them only in a reviewed diff that says which
// tests were removed and why; they may be raised at any time.
const FLOOR = { suites: 242, tests: 3166 };
const FOLDER_PREFIX = 'backend-integration-report-';
const GCS_SHARD = 1;

function expectedReports(dir, shards) {
  const reports = [];
  for (let shard = 1; shard <= shards; shard += 1) {
    const names = shard === GCS_SHARD ? ['main', 'gcs'] : ['main'];
    for (const name of names) {
      reports.push(path.join(dir, `${FOLDER_PREFIX}${shard}`, `jest-${name}.json`));
    }
  }
  return reports;
}

function unexpectedFolders(folders, shards) {
  const expected = new Set(
    Array.from({ length: shards }, (_, index) => `${FOLDER_PREFIX}${index + 1}`),
  );
  return folders.filter((folder) => !expected.has(folder)).sort();
}

// A report nobody expects is a run nobody counted, such as a second shard given `--gcs`.
function unexpectedReports(dir, shards, list) {
  const expected = new Set(expectedReports(dir, shards));
  const found = Array.from({ length: shards }, (_, index) =>
    path.join(dir, `${FOLDER_PREFIX}${index + 1}`),
  ).flatMap((folder) => list(folder).map((file) => path.join(folder, file)));
  return found.filter((file) => /jest-[^/\\]*\.json$/.test(file) && !expected.has(file)).sort();
}

// Jest reports absolute paths; the disk listing is relative to `apps/backend`.
function suitePath(name) {
  const normalized = name.replaceAll('\\', '/');
  const marker = '/apps/backend/';
  const at = normalized.lastIndexOf(marker);
  return at === -1 ? normalized : normalized.slice(at + marker.length);
}

function suiteProblems(suite) {
  const name = suitePath(suite.name);
  const tests = suite.assertionResults;
  if (!Array.isArray(tests) || tests.length === 0) return [`${name}: ran no tests`];
  const problems = [];
  if (suite.status !== 'passed') problems.push(`${name}: suite ${suite.status}`);
  const notPassed = tests.filter((test) => test.status !== 'passed');
  if (notPassed.length > 0) {
    const statuses = [...new Set(notPassed.map((test) => test.status))].join(', ');
    problems.push(`${name}: ${notPassed.length} test(s) not passed (${statuses})`);
  }
  return problems;
}

// One report's suites, or why the report cannot be trusted.
function readReport(file, read, mayBeEmpty) {
  let report;
  try {
    report = JSON.parse(read(file));
  } catch (error) {
    return { suites: [], problems: [`${file}: cannot be read (${error.message})`] };
  }
  const results = report?.testResults;
  if (!Array.isArray(results) || results.some((suite) => typeof suite?.name !== 'string')) {
    return { suites: [], problems: [`${file}: not a Jest JSON report`] };
  }
  if (results.length === 0 && !mayBeEmpty)
    return { suites: [], problems: [`${file}: ran no suites`] };
  return { suites: results, problems: [] };
}

// `expected` is the disk listing, or the selected list on a pull request.
function unionProblems(executed, expected, unexpected) {
  const counts = new Map();
  for (const file of executed) counts.set(file, (counts.get(file) ?? 0) + 1);
  const wanted = new Set(expected);
  return [
    ...expected.filter((file) => !counts.has(file)).map((file) => `${file}: ran in no shard`),
    ...[...counts]
      .filter(([, count]) => count > 1)
      .map(([file, count]) => `${file}: ran ${count} times`),
    ...[...counts.keys()]
      .filter((file) => !wanted.has(file))
      .map((file) => `${file}: ran but ${unexpected}`),
  ];
}

function checkShards({ dir, shards, folders, list, read, onDisk, selected = null, floor = FLOOR }) {
  const partial = selected !== null;
  const reports = expectedReports(dir, shards).map((file) => readReport(file, read, partial));
  const suites = reports.flatMap((report) => report.suites);
  const executed = suites.map((suite) => suitePath(suite.name));
  const tests = suites.reduce((sum, suite) => sum + (suite.assertionResults?.length ?? 0), 0);
  const problems = [
    ...unexpectedFolders(folders, shards).map((folder) => `${folder}: unexpected report folder`),
    ...unexpectedReports(dir, shards, list).map((file) => `${file}: unexpected report`),
    ...reports.flatMap((report) => report.problems),
    ...suites.flatMap(suiteProblems),
    ...(partial
      ? unionProblems(executed, selected, 'was not selected')
      : unionProblems(executed, onDisk, 'is not on disk')),
  ];
  if (!partial && suites.length < floor.suites) {
    problems.push(`${suites.length} suites ran, below the floor of ${floor.suites}`);
  }
  if (!partial && tests < floor.tests)
    problems.push(`${tests} tests ran, below the floor of ${floor.tests}`);
  return { problems, suites: suites.length, tests, ok: problems.length === 0 };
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

function listFolder(folder) {
  return fs.existsSync(folder) ? fs.readdirSync(folder) : [];
}

function main(argv, write) {
  const { dir, shards, selection = null } = parseArgs(argv);
  const backendDir = path.resolve(__dirname, '..', 'apps', 'backend');
  const result = checkShards({
    dir,
    shards,
    folders: listFolder(dir),
    list: listFolder,
    read: (file) => fs.readFileSync(file, 'utf8'),
    onDisk: listOnDisk(path.join(backendDir, 'src'), backendDir).map((file) =>
      file.replaceAll('\\', '/'),
    ),
    selected:
      selection === null
        ? null
        : readList(selection, 'backend').specs.map((file) => suitePath(`/${file}`)),
  });
  write(`Shards ran ${result.suites} suites and ${result.tests} tests.`);
  if (result.ok) return 0;
  write(['The shards did not run what they should:', ...result.problems].join('\n  '));
  return 1;
}

module.exports = { FLOOR, checkShards, expectedReports, main, parseArgs, suitePath };

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2), (text) => console.log(text));
  } catch (error) {
    console.error(`integration-shard-union-check: ${error.message}`);
    process.exitCode = 2;
  }
}
