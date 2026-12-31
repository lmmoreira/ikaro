const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const v8 = require('node:v8');

const {
  SLOW_SUITE_MS,
  budgetAnnotations,
  buildSummary,
  combineSummaries,
  main,
  normalizeSuitePath,
  parseArgs,
  parseHeapEntries,
  renderSummary,
} = require('./integration-report.cjs');
const IntegrationHeapReporter = require('./integration-heap-reporter.cjs');

function entry(name, durationMs, heapMB, extra = {}) {
  return {
    path: `/repo/apps/backend/src/${name}.integration.spec.ts`,
    durationMs,
    heapMB,
    status: 'passed',
    passed: 2,
    failed: 0,
    skipped: 0,
    ...extra,
  };
}

function ndjson(entries) {
  return entries.map((item) => JSON.stringify(item)).join('\n') + '\n';
}

test('ranks the slowest suites first and keeps the run order in `order`', () => {
  const summary = buildSummary({
    heapEntries: [entry('a', 1000, 100), entry('b', 9000, 200), entry('c', 4000, 300)],
    top: 2,
  });
  assert.deepEqual(
    summary.slowest.map((suite) => [suite.path, suite.order]),
    [
      ['apps/backend/src/b.integration.spec.ts', 2],
      ['apps/backend/src/c.integration.spec.ts', 3],
    ],
  );
});

test('reports the heap series: first, last, peak and the average growth per suite', () => {
  const summary = buildSummary({
    heapEntries: [entry('a', 1, 100), entry('b', 1, 400), entry('c', 1, 250), entry('d', 1, 300)],
  });
  assert.equal(summary.heap.first.heapMB, 100);
  assert.equal(summary.heap.last.heapMB, 300);
  assert.equal(summary.heap.peak.heapMB, 400);
  assert.equal(summary.heap.peak.order, 2);
  assert.equal(summary.heap.growthPerSuite, 66.7);
  assert.deepEqual(
    summary.heaviest.map((suite) => suite.heapMB),
    [400, 300, 250, 100],
  );
});

test('a suite without a heap figure is listed by time but never by heap', () => {
  const summary = buildSummary({ heapEntries: [entry('a', 5, null), entry('b', 1, 120)] });
  assert.equal(summary.heaviest.length, 1);
  assert.equal(summary.heap.count, 1);
  assert.equal(summary.heap.growthPerSuite, null);
  assert.match(renderSummary(summary), /n\/a/);
});

test('a failing suite is named and counted', () => {
  const summary = buildSummary({
    heapEntries: [entry('a', 1, 10), entry('b', 2, 20, { status: 'failed', failed: 1 })],
  });
  assert.deepEqual(summary.failed, ['apps/backend/src/b.integration.spec.ts']);
  assert.equal(summary.totals.failedSuites, 1);
  const text = renderSummary(summary);
  assert.match(text, /Failed suites/);
  assert.match(text, /b\.integration\.spec\.ts/);
});

test('an empty report says so and does not throw', () => {
  const summary = buildSummary({});
  assert.equal(summary.totals.suites, 0);
  assert.equal(summary.heap.count, 0);
  assert.match(renderSummary(summary), /No suite results were recorded/);
  assert.match(renderSummary(summary), /did not use --logHeapUsage/);
});

test('totals come from the Jest report when present, from the heap file otherwise', () => {
  const heapEntries = [entry('a', 1, 10), entry('b', 1, 20)];
  const jestReport = {
    numTotalTestSuites: 169,
    numFailedTestSuites: 0,
    numTotalTests: 1793,
    numFailedTests: 0,
    numPendingTests: 1,
    numTodoTests: 2,
    testResults: [],
  };
  assert.deepEqual(buildSummary({ heapEntries, jestReport }).totals, {
    source: 'jest',
    suites: 169,
    failedSuites: 0,
    tests: 1793,
    failedTests: 0,
    skippedTests: 3,
  });
  const fromHeap = buildSummary({ heapEntries }).totals;
  assert.equal(fromHeap.source, 'heap');
  assert.equal(fromHeap.suites, 2);
  assert.equal(fromHeap.tests, 4);
});

test('a run that died before writing heap data still reports from the Jest file', () => {
  const jestReport = {
    numTotalTestSuites: 1,
    numFailedTestSuites: 0,
    numTotalTests: 1,
    numFailedTests: 0,
    testResults: [
      {
        name: '/repo/apps/backend/src/x.integration.spec.ts',
        startTime: 1000,
        endTime: 3500,
        status: 'passed',
        assertionResults: [{}],
      },
    ],
  };
  const summary = buildSummary({ jestReport });
  assert.equal(summary.slowest[0].durationMs, 2500);
  assert.equal(summary.slowest[0].heapMB, null);
});

test('a skipped or focused suite in the Jest file is not reported as failed', () => {
  const suite = (name, status) => ({
    name: `/repo/apps/backend/src/${name}.integration.spec.ts`,
    startTime: 0,
    endTime: 1000,
    status,
    assertionResults: [{}],
  });
  const summary = buildSummary({
    jestReport: {
      numTotalTestSuites: 3,
      numFailedTestSuites: 1,
      numTotalTests: 3,
      numFailedTests: 1,
      testResults: [suite('a', 'passed'), suite('b', 'pending'), suite('c', 'failed')],
    },
  });
  assert.deepEqual(summary.failed, ['apps/backend/src/c.integration.spec.ts']);
});

test('the sorted suite list is the coverage baseline', () => {
  const summary = buildSummary({ heapEntries: [entry('b', 1, 1), entry('a', 1, 1)] });
  assert.deepEqual(summary.suitePaths, [
    'apps/backend/src/a.integration.spec.ts',
    'apps/backend/src/b.integration.spec.ts',
  ]);
});

test('normalizeSuitePath keeps the repo-relative path and leaves other paths alone', () => {
  assert.equal(
    normalizeSuitePath('/home/runner/work/ikaro/ikaro/apps/backend/src/a.spec.ts'),
    'apps/backend/src/a.spec.ts',
  );
  assert.equal(normalizeSuitePath('C:\\w\\apps\\backend\\a.spec.ts'), 'apps/backend/a.spec.ts');
  assert.equal(normalizeSuitePath('/elsewhere/a.spec.ts'), '/elsewhere/a.spec.ts');
});

test('parseHeapEntries skips a torn last line from a killed worker and counts it', () => {
  const text = ndjson([entry('a', 1, 10)]) + '{"path":"/repo/apps/backend/src/b.integr';
  const { entries, skipped } = parseHeapEntries(text);
  assert.equal(entries.length, 1);
  assert.equal(skipped, 1);
});

test('parseArgs rejects an unknown flag and a bad --top', () => {
  assert.throws(() => parseArgs(['--nope']), /Unknown argument/);
  assert.throws(() => parseArgs(['--top', '0']), /positive integer/);
  assert.equal(parseArgs(['--top', '3', '--list']).list, true);
});

test('main merges the invocations of a report folder, appends markdown to the job summary and tolerates missing files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-report-'));
  const jobSummary = path.join(dir, 'summary.md');
  fs.writeFileSync(
    path.join(dir, 'heap-main.ndjson'),
    ndjson([entry('a', 2000, 111), entry('b', 500, 222)]),
  );
  fs.writeFileSync(path.join(dir, 'heap-gcs.ndjson'), ndjson([entry('c-gcs', 900, 333)]));

  const printed = [];
  main(['--dir', dir, '--list'], { GITHUB_STEP_SUMMARY: jobSummary }, (text) => printed.push(text));
  const out = printed.join('\n');
  assert.match(out, /Suites: 3 .*totals from heap/);
  assert.match(out, /\[gcs\] Heap after the first suite 333 MB/);
  assert.match(out, /\[main\] Heap after the first suite 111 MB/);
  assert.match(out, /Suite paths \(3, sorted\)/);
  const markdown = fs.readFileSync(jobSummary, 'utf8');
  assert.match(markdown, /^## Backend integration run/);
  assert.match(
    markdown,
    /\| main 1 \| `apps\/backend\/src\/a\.integration\.spec\.ts` \| 2\.0 s \| 111 MB \|/,
  );

  const none = [];
  main(['--dir', path.join(dir, 'nope')], {}, (text) => none.push(text));
  assert.match(none.join('\n'), /No suite results were recorded/);
});

test('an empty heap file of one invocation does not break the report of the others', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-report-'));
  fs.writeFileSync(path.join(dir, 'heap-main.ndjson'), ndjson([entry('a', 1000, 100)]));
  fs.writeFileSync(path.join(dir, 'heap-gcs.ndjson'), '');

  const printed = [];
  main(['--dir', dir], {}, (text) => printed.push(text));
  assert.match(printed.join('\n'), /Suites: 1 /);
  assert.match(printed.join('\n'), /\[gcs\] Heap: no per-suite figures/);
});

test('combineSummaries adds the totals up and keeps the heap per invocation', () => {
  const jest = (suites, tests) => ({
    numTotalTestSuites: suites,
    numFailedTestSuites: 0,
    numTotalTests: tests,
    numFailedTests: 0,
    testResults: [],
  });
  const main = buildSummary({ heapEntries: [entry('a', 3000, 100)], jestReport: jest(168, 2340) });
  const gcs = buildSummary({ heapEntries: [entry('b-gcs', 1000, 500)], jestReport: jest(1, 9) });
  const merged = combineSummaries([
    { name: 'main', summary: main },
    { name: 'gcs', summary: gcs },
  ]);
  assert.equal(merged.totals.suites, 169);
  assert.equal(merged.totals.tests, 2349);
  assert.deepEqual(
    merged.heapByRun.map(({ name, heap }) => [name, heap.peak.heapMB]),
    [
      ['main', 100],
      ['gcs', 500],
    ],
  );
  assert.deepEqual(
    merged.slowest.map((suite) => suite.run),
    ['main', 'gcs'],
  );
});

test('combineSummaries of no invocation is the empty summary', () => {
  assert.equal(combineSummaries([]).totals.suites, 0);
});

test('a total missing from one invocation is unknown for the whole run, never a partial sum', () => {
  const full = buildSummary({
    heapEntries: [entry('a', 1, 1)],
    jestReport: {
      numTotalTestSuites: 1,
      numFailedTestSuites: 0,
      numTotalTests: 2,
      numFailedTests: 0,
      testResults: [],
    },
  });
  const heapOnly = buildSummary({ heapEntries: [entry('b', 1, 1)] });
  const merged = combineSummaries([
    { name: 'a', summary: full },
    { name: 'b', summary: heapOnly },
  ]);
  assert.equal(merged.totals.failedTests, null);
});

test('the heap reporter writes one line per suite and truncates on a new run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-heap-'));
  const file = path.join(dir, 'nested', 'heap.ndjson');
  const reporter = new IntegrationHeapReporter({}, { outputFile: file });
  reporter.onRunStart();
  reporter.onTestResult(
    {},
    {
      testFilePath: '/repo/apps/backend/src/a.integration.spec.ts',
      perfStats: { start: 1000, end: 4200 },
      memoryUsage: 300 * 1024 * 1024,
      numPassingTests: 3,
      numFailingTests: 0,
      numPendingTests: 1,
      numTodoTests: 0,
    },
  );
  reporter.onTestResult(
    {},
    {
      testFilePath: '/repo/apps/backend/src/b.integration.spec.ts',
      perfStats: { start: 4200, end: 5000 },
      numPassingTests: 0,
      numFailingTests: 0,
      numPendingTests: 0,
      numTodoTests: 0,
      testExecError: { message: 'boom' },
    },
  );
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(lines[0], {
    path: '/repo/apps/backend/src/a.integration.spec.ts',
    durationMs: 3200,
    heapMB: 300,
    limitMB: Math.round(v8.getHeapStatistics().heap_size_limit / (1024 * 1024)),
    status: 'passed',
    passed: 3,
    failed: 0,
    skipped: 1,
  });
  assert.equal(lines[1].status, 'failed');
  assert.equal(lines[1].heapMB, null);

  reporter.onRunStart();
  assert.equal(fs.readFileSync(file, 'utf8'), '');
});

const withLimit = (limitMB) => (heapMB, name) => entry(name, 1000, heapMB, { limitMB });

test('a peak over 60% of the ceiling warns in the summary and as an annotation, one under does not', () => {
  const over = buildSummary({
    heapEntries: [withLimit(1000)(100, 'a'), withLimit(1000)(600, 'b')],
  });
  const overText = renderSummary(over);
  assert.match(overText, /Budget: peak 600 MB of 1000 MB \(60%\), warns at 60%\. OVER BUDGET/);
  assert.equal(budgetAnnotations(over).length, 1);
  assert.match(
    budgetAnnotations(over)[0],
    /^::warning title=Integration suite heap budget::peak 600 MB/,
  );

  const under = buildSummary({
    heapEntries: [withLimit(1000)(100, 'a'), withLimit(1000)(599, 'b')],
  });
  assert.doesNotMatch(renderSummary(under), /OVER BUDGET/);
  assert.match(renderSummary(under), /Budget: peak 599 MB of 1000 MB \(60%\)/);
  assert.deepEqual(budgetAnnotations(under), []);
});

test('the budget is judged per invocation against its own ceiling', () => {
  const merged = combineSummaries([
    { name: 'gcs', summary: buildSummary({ heapEntries: [withLimit(1000)(700, 'g')] }) },
    { name: 'main', summary: buildSummary({ heapEntries: [withLimit(8000)(700, 'm')] }) },
  ]);
  const text = renderSummary(merged);
  assert.match(text, /\[gcs\] Budget: peak 700 MB of 1000 MB \(70%\).*OVER BUDGET/);
  assert.match(text, /\[main\] Budget: peak 700 MB of 8000 MB \(9%\), warns at 60%\.$/m);
  assert.equal(budgetAnnotations(merged).length, 1);
  assert.match(budgetAnnotations(merged)[0], /\(gcs\)/);
});

test('a heap file from before the ceiling was recorded, or with no heap at all, degrades to a message', () => {
  const noLimit = renderSummary(buildSummary({ heapEntries: [entry('a', 1000, 500)] }));
  assert.match(noLimit, /Budget: peak 500 MB, ceiling unknown/);
  assert.deepEqual(budgetAnnotations(buildSummary({ heapEntries: [entry('a', 1000, 500)] })), []);

  const noHeap = renderSummary(buildSummary({ heapEntries: [entry('a', 1000, null)] }));
  assert.match(noHeap, /Budget: no heap figures to compare/);
});

test('a suite over the slow threshold is flagged in the slowest table and counted, one at it is not', () => {
  const summary = buildSummary({
    heapEntries: [
      entry('slow', SLOW_SUITE_MS + 1, 100),
      entry('edge', SLOW_SUITE_MS, 100),
      entry('fast', 100, 100),
    ],
  });
  const text = renderSummary(summary, { markdown: true });
  assert.match(text, /Slow suites \(over 5 s\): 1 of 3\./);
  assert.match(text, /slow\.integration\.spec\.ts` \| 5\.0 s \(slow\) \|/);
  assert.doesNotMatch(text, /edge\.integration\.spec\.ts` \| 5\.0 s \(slow\)/);
});

test('an over-budget run is a warning only: main prints the annotation in CI and returns normally', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-budget-'));
  fs.writeFileSync(path.join(dir, 'heap-main.ndjson'), ndjson([withLimit(1000)(900, 'a')]));
  const ci = [];
  const summary = main(['--dir', dir], { GITHUB_ACTIONS: 'true' }, (text) => ci.push(text));
  assert.ok(ci.some((line) => line.startsWith('::warning ')));
  assert.equal(summary.heapByRun[0].heap.peak.heapMB, 900);

  const local = [];
  main(['--dir', dir], {}, (text) => local.push(text));
  assert.ok(!local.some((line) => line.startsWith('::warning ')));
});

test('the CLI exits 0 on an over-budget run', () => {
  const { spawnSync } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-budget-cli-'));
  fs.writeFileSync(path.join(dir, 'heap-main.ndjson'), ndjson([withLimit(1000)(990, 'a')]));
  const result = spawnSync(
    process.execPath,
    [path.join(__dirname, 'integration-report.cjs'), '--dir', dir],
    { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: '' } },
  );
  assert.equal(result.status, 0);
  assert.match(result.stdout, /OVER BUDGET/);
  assert.match(result.stdout, /^::warning /m);
});

test('an over-budget warning tells the reader to add a shard', () => {
  const summary = buildSummary({
    heapEntries: [{ path: 'apps/backend/src/a.integration.spec.ts', heapMB: 700, limitMB: 1000 }],
  });
  assert.match(budgetAnnotations(summary).join('\n'), /add a shard before raising the ceiling/);
});
