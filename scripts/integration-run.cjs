'use strict';

// Runs the backend integration suite as its Jest projects, one invocation each, and fails when any
// of them fails (TD62). The real-storage specs need `--experimental-vm-modules`, which makes Jest
// retain far more memory and run slower for every suite, so they run in their own project
// (`integration-gcs`, `test:integration:gcs`) and everything else runs without the flag
// (`integration`, `test:integration:main`). The Node options of each live in `apps/backend/package.json`.
//
//   node ../../scripts/integration-run.cjs [--report]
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

function spawnInvocation(invocation, report) {
  const args = ['run', invocation.script, ...(report ? reportArgs(invocation) : [])];
  const env = { ...process.env, ...(report ? reportEnv(invocation) : {}) };
  const result = spawnSync('pnpm', args, { stdio: 'inherit', env });
  return result.status === null ? 1 : result.status;
}

// `test:integration` runs the whole suite and takes `--report` only. Any other argument (a path,
// `--shard=1/4`) would be ignored and the whole suite would run, ten minutes of the wrong thing.
function parseArgs(argv) {
  const unsupported = argv.filter((arg) => arg !== '--report');
  if (unsupported.length > 0) {
    throw new Error(
      `unsupported argument(s): ${unsupported.join(' ')}. ` +
        'test:integration runs the whole suite and takes only --report. For one spec run ' +
        '`npx jest <path> --selectProjects integration` from apps/backend (a spec whose file ' +
        'name contains `gcs`: `--selectProjects integration-gcs` with ' +
        'NODE_OPTIONS=--experimental-vm-modules); for one project or a shard use ' +
        '`pnpm --filter @ikaro/backend test:integration:main` or `test:integration:gcs`.',
    );
  }
  return { report: argv.includes('--report') };
}

function main(argv) {
  let report;
  try {
    ({ report } = parseArgs(argv));
  } catch (error) {
    console.error(`integration-run: ${error.message}`);
    return 2;
  }
  if (report) {
    fs.rmSync(REPORT_DIR, { recursive: true, force: true });
  }
  const { results, exitCode } = runInvocations(INVOCATIONS, (invocation) =>
    spawnInvocation(invocation, report),
  );
  if (report) {
    spawnSync(process.execPath, [path.resolve(__dirname, 'integration-report.cjs')], {
      stdio: 'inherit',
    });
  }
  for (const result of results) {
    console.log(`integration-run: ${result.name} exited with ${result.status}`);
  }
  return exitCode;
}

module.exports = { INVOCATIONS, main, parseArgs, reportArgs, reportEnv, runInvocations };

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
