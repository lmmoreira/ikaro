const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const {
  INVOCATIONS,
  main,
  parseArgs,
  reportArgs,
  reportEnv,
  runInvocations,
  selectInvocations,
  shardArgs,
} = require('./integration-run.cjs');

test('runs every invocation in order and exits 0 when all of them pass', () => {
  const ran = [];
  const outcome = runInvocations(INVOCATIONS, (invocation) => {
    ran.push(invocation.name);
    return 0;
  });
  assert.deepEqual(ran, ['main', 'gcs']);
  assert.equal(outcome.exitCode, 0);
});

test('a failing first invocation does not stop the second, and the run still fails', () => {
  const ran = [];
  const outcome = runInvocations(INVOCATIONS, (invocation) => {
    ran.push(invocation.name);
    return invocation.name === 'main' ? 1 : 0;
  });
  assert.deepEqual(ran, ['main', 'gcs']);
  assert.equal(outcome.exitCode, 1);
});

test('a failure of the second invocation is never hidden by a passing first one', () => {
  const outcome = runInvocations(INVOCATIONS, (invocation) => (invocation.name === 'gcs' ? 3 : 0));
  assert.equal(outcome.exitCode, 3);
  assert.deepEqual(
    outcome.results.map((result) => [result.name, result.status]),
    [
      ['main', 0],
      ['gcs', 3],
    ],
  );
});

test('each invocation writes its own report files, so one never overwrites the other', () => {
  const [main, gcs] = INVOCATIONS;
  assert.notEqual(reportEnv(main).INTEGRATION_HEAP_FILE, reportEnv(gcs).INTEGRATION_HEAP_FILE);
  assert.ok(reportArgs(main).includes('--outputFile=integration-report/jest-main.json'));
  assert.ok(reportArgs(gcs).includes('--outputFile=integration-report/jest-gcs.json'));
  assert.ok(reportArgs(main).includes('--logHeapUsage'));
});

test('every invocation names an npm script that exists in apps/backend/package.json', () => {
  const scripts = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../apps/backend/package.json'), 'utf8'),
  ).scripts;
  for (const invocation of INVOCATIONS) {
    assert.ok(scripts[invocation.script], `${invocation.script} is not a script`);
  }
});

test('without arguments it runs every project, unsharded', () => {
  assert.deepEqual(parseArgs([]), { report: false, shard: null, gcs: false });
  assert.deepEqual(parseArgs(['--report']), { report: true, shard: null, gcs: false });
  assert.deepEqual(selectInvocations(parseArgs([])), INVOCATIONS);
});

test('a shard reaches the main project only', () => {
  const options = parseArgs(['--report', '--shard=2/4']);
  assert.deepEqual(options, { report: true, shard: '2/4', gcs: false });
  const [main, gcs] = INVOCATIONS;
  assert.deepEqual(selectInvocations(options), [main]);
  assert.deepEqual(shardArgs(main, options.shard), ['--shard=2/4']);
  assert.deepEqual(shardArgs(gcs, options.shard), []);
  assert.deepEqual(shardArgs(main, null), []);
});

test('the real-storage project runs with a shard only when --gcs asks for it', () => {
  assert.deepEqual(selectInvocations(parseArgs(['--shard=1/4', '--gcs'])), INVOCATIONS);
});

test('refuses a path or a malformed shard instead of silently running the whole suite', () => {
  for (const argv of [
    ['src/a.integration.spec.ts'],
    ['--shard=0/4'],
    ['--shard=5/4'],
    ['--shard=1'],
    ['--shard', '1/4'],
    ['--shard=1/4', '--shard=2/4'],
    ['--gcs'],
    ['--report', '--', 'x'],
  ]) {
    assert.throws(() => parseArgs(argv), /unsupported argument/, argv.join(' '));
  }
  assert.throws(() => parseArgs(['src/a.integration.spec.ts']), /pnpm local:int backend <path>/);
});

test('main exits 2 before starting anything when given an unsupported argument', () => {
  const printed = [];
  const original = console.error;
  console.error = (line) => printed.push(line);
  try {
    assert.equal(main(['src/a.integration.spec.ts']), 2);
  } finally {
    console.error = original;
  }
  assert.match(printed.join('\n'), /unsupported argument/);
});
