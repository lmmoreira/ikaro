'use strict';

// Runs the backend integration suite as its Jest projects, one invocation each, and fails when any
// of them fails (TD62). The real-storage specs need `--experimental-vm-modules`, which makes Jest
// retain far more memory and run slower for every suite, so they run in their own project
// (`integration-gcs`, `test:integration:gcs`) and everything else runs without the flag
// (`integration`, `test:integration:main`). The Node options of each live in `apps/backend/package.json`.
//
//   node ../../scripts/integration-run.cjs [--report] [--shard=<i>/<n> [--gcs]]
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

const INVOCATIONS = [
  { name: 'main', script: 'test:integration:main' },
  { name: 'gcs', script: 'test:integration:gcs' },
];
const REPORT_DIR = 'integration-report';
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

function spawnInvocation(invocation, { report, shard }) {
  const args = [
    'run',
    invocation.script,
    ...shardArgs(invocation, shard),
    ...(report ? reportArgs(invocation) : []),
  ];
  const env = { ...process.env, ...(report ? reportEnv(invocation) : {}) };
  const result = spawnSync('pnpm', args, { stdio: 'inherit', env });
  return result.status === null ? 1 : result.status;
}

const SHARD = /^--shard=([1-9]\d*)\/([1-9]\d*)$/;

// A path or a misspelt flag would be ignored and the whole suite would run, ten minutes of the
// wrong thing, so anything unknown is refused.
function parseArgs(argv) {
  const shards = argv.filter((arg) => SHARD.test(arg));
  const unsupported = argv.filter(
    (arg) => arg !== '--report' && arg !== '--gcs' && !SHARD.test(arg),
  );
  if (unsupported.length > 0) {
    throw new Error(
      `unsupported argument(s): ${unsupported.join(' ')}. ` +
        'This script takes --report, --shard=<i>/<n> and --gcs only. For chosen specs run ' +
        '`pnpm local:int backend <path>`.',
    );
  }
  if (shards.length > 1) throw new Error('unsupported argument(s): --shard given twice.');
  const gcs = argv.includes('--gcs');
  if (shards.length === 0) {
    if (gcs) throw new Error('unsupported argument(s): --gcs needs --shard.');
    return { report: argv.includes('--report'), shard: null, gcs };
  }
  const [, index, total] = SHARD.exec(shards[0]);
  if (Number(index) > Number(total)) {
    throw new Error(`unsupported argument(s): ${shards[0]} names a shard past the last one.`);
  }
  return { report: argv.includes('--report'), shard: `${index}/${total}`, gcs };
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(`integration-run: ${error.message}`);
    return 2;
  }
  if (options.report) {
    fs.rmSync(REPORT_DIR, { recursive: true, force: true });
  }
  const { results, exitCode } = runInvocations(selectInvocations(options), (invocation) =>
    spawnInvocation(invocation, options),
  );
  if (options.report) {
    spawnSync(process.execPath, [path.resolve(__dirname, 'integration-report.cjs')], {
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
