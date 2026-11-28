'use strict';

// Turns the backend integration run's outputs into one readable summary (TD62). The suite runs as
// one Jest invocation per project (scripts/integration-run.cjs), and each writes, into one folder:
//   - `heap-<name>.ndjson`, one line per suite from scripts/integration-heap-reporter.cjs (duration
//     and the heap the worker held after the suite; survives a worker that dies out of memory);
//   - `jest-<name>.json`, Jest's own `--json --outputFile` (the run's totals and the test names).
// Any file may be missing or partial: a crashed run still produces what it recorded. A run that
// wrote the reporter's default `heap.ndjson` / `jest.json` is read as one invocation named `run`.
//
//   node scripts/integration-report.cjs [--dir <folder>] [--top <n>] [--list]
//
// In CI (`GITHUB_STEP_SUMMARY` set) the markdown view is also appended to the job summary.
// It never fails the job: a missing input prints a note and exits 0.

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_TOP = 15;
const DEFAULT_DIR = 'integration-report';
const HEAP_FILE = /^heap(?:-(.+))?\.ndjson$/;
const JEST_FILE = /^jest(?:-(.+))?\.json$/;

function normalizeSuitePath(suitePath) {
  const match = /(?:^|\/)(apps\/.*)$/.exec(suitePath.replaceAll('\\', '/'));
  return match ? match[1] : suitePath;
}

function parseHeapEntries(text) {
  const entries = [];
  let skipped = 0;
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      skipped += 1;
    }
  }
  return { entries, skipped };
}

function suitesFromHeap(entries) {
  return entries.map((entry, index) => ({
    order: index + 1,
    path: normalizeSuitePath(entry.path),
    durationMs: entry.durationMs,
    heapMB: typeof entry.heapMB === 'number' ? entry.heapMB : null,
    status: entry.status,
    tests: (entry.passed || 0) + (entry.failed || 0) + (entry.skipped || 0),
  }));
}

function suitesFromJest(jestReport) {
  return (jestReport.testResults || []).map((result, index) => ({
    order: index + 1,
    path: normalizeSuitePath(result.name),
    durationMs: result.endTime - result.startTime,
    heapMB: null,
    status: result.status === 'failed' ? 'failed' : 'passed',
    tests: (result.assertionResults || []).length,
  }));
}

function totalsFrom(suites, jestReport) {
  if (jestReport) {
    return {
      source: 'jest',
      suites: jestReport.numTotalTestSuites,
      failedSuites: jestReport.numFailedTestSuites,
      tests: jestReport.numTotalTests,
      failedTests: jestReport.numFailedTests,
      skippedTests: (jestReport.numPendingTests || 0) + (jestReport.numTodoTests || 0),
    };
  }
  return {
    source: 'heap',
    suites: suites.length,
    failedSuites: suites.filter((suite) => suite.status === 'failed').length,
    tests: suites.reduce((sum, suite) => sum + suite.tests, 0),
    failedTests: null,
    skippedTests: null,
  };
}

function heapFigures(suites) {
  const withHeap = suites.filter((suite) => suite.heapMB !== null);
  if (withHeap.length === 0) {
    return { first: null, last: null, peak: null, growthPerSuite: null, count: 0 };
  }
  const first = withHeap[0];
  const last = withHeap[withHeap.length - 1];
  const growthPerSuite =
    withHeap.length > 1 ? (last.heapMB - first.heapMB) / (withHeap.length - 1) : null;
  return {
    first,
    last,
    peak: withHeap.reduce((best, suite) => (suite.heapMB > best.heapMB ? suite : best)),
    growthPerSuite: growthPerSuite === null ? null : Math.round(growthPerSuite * 10) / 10,
    count: withHeap.length,
  };
}

function rank(suites, top) {
  return {
    slowest: [...suites].sort((a, b) => b.durationMs - a.durationMs).slice(0, top),
    heaviest: suites
      .filter((suite) => suite.heapMB !== null)
      .sort((a, b) => b.heapMB - a.heapMB)
      .slice(0, top),
  };
}

// The summary of one Jest invocation.
function buildSummary({
  heapEntries = [],
  skippedLines = 0,
  jestReport = null,
  top = DEFAULT_TOP,
}) {
  const suites = heapEntries.length > 0 ? suitesFromHeap(heapEntries) : [];
  const ordered = suites.length > 0 ? suites : jestReport ? suitesFromJest(jestReport) : [];
  return {
    totals: totalsFrom(ordered, jestReport),
    skippedLines,
    totalDurationMs: ordered.reduce((sum, suite) => sum + suite.durationMs, 0),
    ...rank(ordered, top),
    heap: heapFigures(ordered),
    failed: ordered.filter((suite) => suite.status === 'failed').map((suite) => suite.path),
    suitePaths: ordered.map((suite) => suite.path).sort(),
    suites: ordered,
  };
}

function sumOrNull(values) {
  return values.some((value) => value === null || value === undefined)
    ? null
    : values.reduce((sum, value) => sum + value, 0);
}

// One summary over several invocations: totals add up, the rankings span every suite, and the
// heap figures stay per invocation, because each one is its own Jest process with its own heap.
function combineSummaries(named, top = DEFAULT_TOP) {
  if (named.length === 0) return buildSummary({ top });
  const suites = named.flatMap(({ name, summary }) =>
    summary.suites.map((suite) => ({ ...suite, run: name })),
  );
  const sources = new Set(named.map(({ summary }) => summary.totals.source));
  return {
    totals: {
      source: sources.size === 1 ? [...sources][0] : 'jest and heap',
      suites: sumOrNull(named.map(({ summary }) => summary.totals.suites)),
      failedSuites: sumOrNull(named.map(({ summary }) => summary.totals.failedSuites)),
      tests: sumOrNull(named.map(({ summary }) => summary.totals.tests)),
      failedTests: sumOrNull(named.map(({ summary }) => summary.totals.failedTests)),
      skippedTests: sumOrNull(named.map(({ summary }) => summary.totals.skippedTests)),
    },
    skippedLines: named.reduce((sum, { summary }) => sum + summary.skippedLines, 0),
    totalDurationMs: named.reduce((sum, { summary }) => sum + summary.totalDurationMs, 0),
    ...rank(suites, top),
    heapByRun: named.map(({ name, summary }) => ({ name, heap: summary.heap })),
    failed: named.flatMap(({ summary }) => summary.failed),
    suitePaths: named.flatMap(({ summary }) => summary.suitePaths).sort(),
    suites,
  };
}

function seconds(ms) {
  return `${(ms / 1000).toFixed(1)} s`;
}

function heapText(suite) {
  return suite.heapMB === null ? 'n/a' : `${suite.heapMB} MB`;
}

function rowLabel(suite) {
  return suite.run ? `${suite.run} ${suite.order}` : String(suite.order);
}

function renderTable(rows, markdown) {
  if (markdown) {
    return [
      '| # | Suite | Time | Heap after |',
      '|---|---|---|---|',
      ...rows.map(
        (suite) =>
          `| ${rowLabel(suite)} | \`${suite.path}\` | ${seconds(suite.durationMs)} | ${heapText(suite)} |`,
      ),
    ];
  }
  return rows.map(
    (suite) =>
      `  ${rowLabel(suite).padStart(8)}  ${seconds(suite.durationMs).padStart(8)}  ${heapText(suite).padStart(8)}  ${suite.path}`,
  );
}

function renderHeapLine(heap, label = '') {
  if (heap.count === 0) {
    return `${label}Heap: no per-suite figures (the run did not use --logHeapUsage).`;
  }
  const growth =
    heap.growthPerSuite === null ? '' : `, +${heap.growthPerSuite} MB per suite on average`;
  return (
    `${label}Heap after the first suite ${heap.first.heapMB} MB, after the last ${heap.last.heapMB} MB ` +
    `(suite ${heap.last.order}), peak ${heap.peak.heapMB} MB (suite ${heap.peak.order})${growth}.`
  );
}

function renderHeapLines(summary) {
  if (summary.heapByRun) {
    return summary.heapByRun.map(({ name, heap }) => renderHeapLine(heap, `[${name}] `));
  }
  return [renderHeapLine(summary.heap)];
}

function renderSummary(summary, { markdown = false, top = DEFAULT_TOP } = {}) {
  const { totals } = summary;
  const heading = markdown ? '## ' : '';
  const sub = markdown ? '### ' : '';
  const lines = [
    `${heading}Backend integration run`,
    '',
    `Suites: ${totals.suites ?? 'n/a'} (${totals.failedSuites ?? 'n/a'} failed) · ` +
      `tests: ${totals.tests ?? 'n/a'}` +
      (totals.failedTests === null ? '' : ` (${totals.failedTests} failed)`) +
      ` · suite time: ${seconds(summary.totalDurationMs)} · totals from ${totals.source}`,
    ...renderHeapLines(summary),
  ];
  if (summary.skippedLines > 0) {
    lines.push(`Note: ${summary.skippedLines} unreadable line(s) skipped in the heap file.`);
  }
  if (summary.failed.length > 0) {
    lines.push('', `${sub}Failed suites`, ...summary.failed.map((suitePath) => `- ${suitePath}`));
  }
  if (summary.slowest.length === 0) {
    lines.push('', 'No suite results were recorded.');
    return lines.join('\n');
  }
  lines.push('', `${sub}${top} slowest suites`, '', ...renderTable(summary.slowest, markdown));
  if (summary.heaviest.length > 0) {
    lines.push(
      '',
      `${sub}${top} suites with the most heap held after them`,
      '',
      ...renderTable(summary.heaviest, markdown),
    );
  }
  return lines.join('\n');
}

function parseArgs(argv) {
  const options = { dir: DEFAULT_DIR, top: DEFAULT_TOP, list: false };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--dir') options.dir = argv[++index];
    else if (flag === '--top') options.top = Number(argv[++index]);
    else if (flag === '--list') options.list = true;
    else throw new Error(`Unknown argument: ${flag}`);
  }
  if (!Number.isInteger(options.top) || options.top < 1) {
    throw new Error('--top needs a positive integer');
  }
  return options;
}

function readJestReport(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// The invocations a report folder holds, by the name in the file names, sorted by name.
function readInvocations(dir, top) {
  const names = new Set();
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  for (const file of files) {
    const match = HEAP_FILE.exec(file) || JEST_FILE.exec(file);
    if (match) names.add(match[1] || 'run');
  }
  return [...names].sort().map((name) => {
    const suffix = name === 'run' ? '' : `-${name}`;
    const heapFile = path.join(dir, `heap${suffix}.ndjson`);
    const heap = fs.existsSync(heapFile)
      ? parseHeapEntries(fs.readFileSync(heapFile, 'utf8'))
      : { entries: [], skipped: 0 };
    return {
      name,
      summary: buildSummary({
        heapEntries: heap.entries,
        skippedLines: heap.skipped,
        jestReport: readJestReport(path.join(dir, `jest${suffix}.json`)),
        top,
      }),
    };
  });
}

function main(argv, env, write) {
  const options = parseArgs(argv);
  const summary = combineSummaries(readInvocations(options.dir, options.top), options.top);
  write(renderSummary(summary, { top: options.top }));
  if (options.list) {
    write(
      `\nSuite paths (${summary.suitePaths.length}, sorted):\n${summary.suitePaths.join('\n')}`,
    );
  }
  if (env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(
      env.GITHUB_STEP_SUMMARY,
      `${renderSummary(summary, { markdown: true, top: options.top })}\n`,
    );
  }
  return summary;
}

module.exports = {
  buildSummary,
  combineSummaries,
  main,
  normalizeSuitePath,
  parseArgs,
  parseHeapEntries,
  renderSummary,
};

if (require.main === module) {
  try {
    main(process.argv.slice(2), process.env, (text) => console.log(text));
  } catch (error) {
    console.error(`integration-report: ${error.message}`);
    process.exitCode = 1;
  }
}
