'use strict';

// CI runs the web unit suite in shards and merges their blob reports (TD84-S1). This checks that the
// merged run, the one coverage is computed from, holds the whole suite: one blob per shard, every
// spec file exactly once, and every test passed. A merge with a blob missing exits 0, so this is
// what fails it.
//
//   node scripts/web-shard-union-check.cjs --blobs <dir> --shards <n> --report <json> --files <list>
//
// `<dir>` holds the shards' `blob-<i>.json`, `<json>` is the merge's `--reporter=json` output and
// `<list>` the output of `vitest list --filesOnly`.

const fs = require('node:fs');

const WEB_MARKER = '/apps/web/';

function readable(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function blobProblems(names, shards, readBlob) {
  const expected = Array.from({ length: shards }, (_, index) => `blob-${index + 1}.json`);
  return [
    ...expected.filter((name) => !names.includes(name)).map((name) => `${name}: missing blob`),
    ...names.filter((name) => !expected.includes(name)).map((name) => `${name}: unexpected blob`),
    ...expected
      .filter((name) => names.includes(name) && !readable(readBlob(name)))
      .map((name) => `${name}: unreadable blob`),
  ];
}

// Vitest reports absolute paths; the file list is relative to `apps/web`.
function suitePath(name) {
  const normalized = name.replaceAll('\\', '/');
  const at = normalized.lastIndexOf(WEB_MARKER);
  return at === -1 ? normalized : normalized.slice(at + WEB_MARKER.length);
}

function specFiles(listing) {
  return listing
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /\.spec\.tsx?$/.test(line))
    .map(suitePath);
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

function unionProblems(executed, listed) {
  const counts = new Map();
  for (const file of executed) counts.set(file, (counts.get(file) ?? 0) + 1);
  const known = new Set(listed);
  return [
    ...listed.filter((file) => !counts.has(file)).map((file) => `${file}: ran in no shard`),
    ...[...counts]
      .filter(([, count]) => count > 1)
      .map(([file, count]) => `${file}: ran ${count} times`),
    ...[...counts.keys()]
      .filter((file) => !known.has(file))
      .map((file) => `${file}: ran but is not a listed spec`),
  ];
}

// The merged report's suites, or why it cannot be trusted.
function readReport(text) {
  let report;
  try {
    report = JSON.parse(text);
  } catch (error) {
    return { suites: [], problems: [`merged report cannot be read (${error.message})`] };
  }
  const results = report?.testResults;
  if (!Array.isArray(results) || results.some((suite) => typeof suite?.name !== 'string')) {
    return { suites: [], problems: ['merged report is not a JSON test report'] };
  }
  return { suites: results, problems: [] };
}

function checkShards({ shards, blobs, readBlob, report, listing }) {
  const { suites, problems: reportProblems } = readReport(report);
  const listed = specFiles(listing);
  const tests = suites.reduce((sum, suite) => sum + (suite.assertionResults?.length ?? 0), 0);
  const problems = [
    ...blobProblems(blobs, shards, readBlob),
    ...reportProblems,
    ...(listed.length === 0 ? ['the spec file list is empty'] : []),
    ...suites.flatMap(suiteProblems),
    ...unionProblems(
      suites.map((suite) => suitePath(suite.name)),
      listed,
    ),
  ];
  return { problems, files: suites.length, tests, ok: problems.length === 0 };
}

function parseArgs(argv) {
  const flags = ['--blobs', '--shards', '--report', '--files'];
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    if (!flags.includes(flag) || !argv[index + 1]) break;
    values[flag.slice(2)] = argv[index + 1];
  }
  if (argv.length !== flags.length * 2 || Object.keys(values).length !== flags.length) {
    throw new Error('usage: --blobs <dir> --shards <n> --report <json> --files <list>');
  }
  const shards = Number(values.shards);
  if (!Number.isInteger(shards) || shards < 1) throw new Error('--shards needs a positive integer');
  return { ...values, shards };
}

function main(argv, write) {
  const { blobs: dir, shards, report, files } = parseArgs(argv);
  const result = checkShards({
    shards,
    blobs: fs.existsSync(dir) ? fs.readdirSync(dir) : [],
    readBlob: (name) => fs.readFileSync(`${dir}/${name}`, 'utf8'),
    report: fs.readFileSync(report, 'utf8'),
    listing: fs.readFileSync(files, 'utf8'),
  });
  write(`Shards ran ${result.files} spec files and ${result.tests} tests.`);
  if (result.ok) return 0;
  write(['The shards did not run the whole suite:', ...result.problems].join('\n  '));
  return 1;
}

module.exports = { checkShards, main, parseArgs, specFiles, suitePath };

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2), (text) => console.log(text));
  } catch (error) {
    console.error(`web-shard-union-check: ${error.message}`);
    process.exitCode = 2;
  }
}
