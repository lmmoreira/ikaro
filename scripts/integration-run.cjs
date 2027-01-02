'use strict';

// Runs the backend integration suite as its Jest projects, one invocation each, and fails when any
// of them fails (TD62). The real-storage specs need `--experimental-vm-modules`, which makes Jest
// retain far more memory and run slower for every suite, so they run in their own project
// (`integration-gcs`, `test:integration:gcs`) and everything else runs without the flag
// (`integration`, `test:integration:main`). The Node options of each live in `apps/backend/package.json`.
//
//   node ../../scripts/integration-run.cjs [--report] [--shard=<i>/<n> [--gcs]] [--selection=<dir>]
//
// `--selection` names the folder `test-select.cjs plan` wrote (TD84-S4): only its backend specs run,
// each in the project that owns it, and an invocation with none of them still leaves its report.
//
// Without `--shard` it runs every project. CI splits the suite over several jobs (TD62-S2): each
// passes `--shard`, which reaches the `integration` project only, and exactly one of them passes
// `--gcs`, which adds the real-storage project. scripts/integration-shard-union-check.cjs then
// verifies that the jobs together ran every spec once.
//
// Run from `apps/backend`. With `--report` each invocation also writes its per-suite time and heap
// (scripts/integration-heap-reporter.cjs) and Jest's JSON into `integration-report/`, and
// scripts/integration-report.cjs prints the merged summary after both, whatever their exit codes.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const { readList } = require('./test-select.cjs');

const INVOCATIONS = [
  { name: 'main', script: 'test:integration:main' },
  { name: 'gcs', script: 'test:integration:gcs' },
];
const REPORT_DIR = 'integration-report';
const APP = 'apps/backend/';
// The same split as the `integration-gcs` project in apps/backend/jest.config.ts.
const REAL_STORAGE_SPEC = /[^/]*gcs[^/]*\.integration\.spec\.ts$/;
const REPORTER = '<rootDir>/../../../scripts/integration-heap-reporter.cjs';

function reportArgs(invocation) {
  return [
    '--logHeapUsage',
    '--json',
    `--outputFile=${REPORT_DIR}/jest-${invocation.name}.json`,
    '--reporters=default',
    `--reporters=${REPORTER}`,
  ];
}

function reportEnv(invocation) {
  return { INTEGRATION_HEAP_FILE: path.join(REPORT_DIR, `heap-${invocation.name}.ndjson`) };
}

// Runs every invocation, in order, even after one failed, and returns each one's exit code plus
// the overall one: the first non-zero code, so a failure of a later invocation is never hidden.
function runInvocations(invocations, run) {
  const results = invocations.map((invocation) => ({
    name: invocation.name,
    status: run(invocation),
  }));
  const failed = results.find((result) => result.status !== 0);
  return { results, exitCode: failed ? failed.status : 0 };
}

// The invocations of one run: everything, or one shard of `integration`, plus `integration-gcs`
// when this shard is the one that carries it.
function selectInvocations({ shard, gcs }) {
  if (shard === null) return INVOCATIONS;
  return INVOCATIONS.filter((invocation) => invocation.name === 'main' || gcs);
}

function shardArgs(invocation, shard) {
  return invocation.name === 'main' && shard !== null ? [`--shard=${shard}`] : [];
}

// The selected specs of one invocation, relative to the app.
function filesOf(invocation, specs) {
  return specs
    .filter((file) => REAL_STORAGE_SPEC.test(file) === (invocation.name === 'gcs'))
    .map((file) => file.slice(APP.length));
}

// `null` files: no selection, the whole project. Jest runs everything when given no path, so the
// caller never passes an empty list on.
function fileArgs(files) {
  return files === null ? [] : ['--passWithNoTests', '--runTestsByPath', ...files];
}

function writeEmptyReport(invocation) {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  fs.writeFileSync(path.join(REPORT_DIR, `jest-${invocation.name}.json`), '{"testResults":[]}');
}

function spawnInvocation(invocation, { report, shard, specs = null }, spawn) {
  const files = specs === null ? null : filesOf(invocation, specs);
  if (files !== null && files.length === 0) {
    console.log(`integration-run: no selected spec for ${invocation.name}`);
    if (report) writeEmptyReport(invocation);
    return 0;
  }
  const args = [
    'run',
    invocation.script,
    ...shardArgs(invocation, shard),
    ...(report ? reportArgs(invocation) : []),
    ...fileArgs(files),
  ];
  const env = { ...process.env, ...(report ? reportEnv(invocation) : {}) };
  const result = spawn('pnpm', args, { stdio: 'inherit', env });
  return result.status === null ? 1 : result.status;
}

const SHARD = /^--shard=([1-9]\d*)\/([1-9]\d*)$/;
const SELECTION = /^--selection=(.+)$/;

// A path or a misspelt flag would be ignored and the whole suite would run, ten minutes of the
// wrong thing, so anything unknown is refused.
function parseArgs(argv) {
  const shards = argv.filter((arg) => SHARD.test(arg));
  const selections = argv.filter((arg) => SELECTION.test(arg));
  const unsupported = argv.filter(
    (arg) => arg !== '--report' && arg !== '--gcs' && !SHARD.test(arg) && !SELECTION.test(arg),
  );
  if (unsupported.length > 0) {
    throw new Error(
      `unsupported argument(s): ${unsupported.join(' ')}. ` +
        'This script takes --report, --shard=<i>/<n>, --gcs and --selection=<dir> only. ' +
        'For chosen specs run ' +
        '`pnpm local:int backend <path>`.',
    );
  }
  if (shards.length > 1) throw new Error('unsupported argument(s): --shard given twice.');
  if (selections.length > 1) throw new Error('unsupported argument(s): --selection given twice.');
  const selection = selections.length ? { selection: SELECTION.exec(selections[0])[1] } : {};
  const gcs = argv.includes('--gcs');
  if (shards.length === 0) {
    if (gcs) throw new Error('unsupported argument(s): --gcs needs --shard.');
    return { report: argv.includes('--report'), shard: null, gcs, ...selection };
  }
  const [, index, total] = SHARD.exec(shards[0]);
  if (Number(index) > Number(total)) {
    throw new Error(`unsupported argument(s): ${shards[0]} names a shard past the last one.`);
  }
  return { report: argv.includes('--report'), shard: `${index}/${total}`, gcs, ...selection };
}

// `spawn` is replaced in the spec, so the run can be read without starting Jest.
function main(argv, spawn = spawnSync) {
  let options;
  try {
    options = parseArgs(argv);
    if (options.selection !== undefined) {
      options.specs = readList(path.resolve(options.selection), 'backend').specs;
    }
  } catch (error) {
    console.error(`integration-run: ${error.message}`);
    return 2;
  }
  if (options.report) {
    fs.rmSync(REPORT_DIR, { recursive: true, force: true });
  }
  const { results, exitCode } = runInvocations(selectInvocations(options), (invocation) =>
    spawnInvocation(invocation, options, spawn),
  );
  if (options.report) {
    spawn(process.execPath, [path.resolve(__dirname, 'integration-report.cjs')], {
      stdio: 'inherit',
    });
  }
  for (const result of results) {
    console.log(`integration-run: ${result.name} exited with ${result.status}`);
  }
  return exitCode;
}

module.exports = {
  INVOCATIONS,
  fileArgs,
  filesOf,
  main,
  parseArgs,
  reportArgs,
  reportEnv,
  runInvocations,
  selectInvocations,
  shardArgs,
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
