const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const script = process.env.PR_ROUND_STATUS_SCRIPT || path.resolve(__dirname, 'pr-round-status.sh');

// Runs the real script against a fake `gh` (canned `gh pr checks` output per poll; the last
// snapshot repeats; `gh pr view --json comments` returns `opts.comments` when set; the commit
// check-runs endpoint returns `opts.checkRuns` — the first 30 unless filtered with `check_name`,
// like GitHub's — and every other `gh api` call an empty list) and a fake
// `curl` (SonarCloud: no open issues). `jq` is the real one.
//
// A test that proves "this input must NOT end the wait" sets `opts.stopAfterPolls`: on that poll
// the fake `gh` terminates the script itself, so the run ends deterministically after exactly
// that many polls. Killing it from outside on a wall-clock timeout instead leaves the script's
// children (`sleep`, the fake `gh`, `jq`) writing into the temp dir while it is removed, which
// failed the cleanup with ENOTEMPTY on a slow CI runner.
function run(snapshots, env = {}, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-round-status-'));
  snapshots.forEach((rows, index) => {
    fs.writeFileSync(
      path.join(dir, `poll-${index + 1}.txt`),
      rows.map((row) => row.join('\t')).join('\n') + '\n',
    );
  });
  fs.writeFileSync(path.join(dir, 'count'), '0');
  // The script waits 60s when no check has shown up yet; a test that starts from an empty list
  // asks for a `sleep` that returns at once.
  if (opts.fakeSleep) {
    fs.writeFileSync(path.join(dir, 'sleep'), '#!/usr/bin/env bash\nexit 0\n', { mode: 0o755 });
  }
  fs.writeFileSync(
    path.join(dir, 'comments.json'),
    JSON.stringify({
      comments: (opts.comments || []).map((c) => ({
        createdAt: c.createdAt,
        url: c.url || 'https://example.test/comment',
        author: { login: c.author || 'someone' },
        body: c.body,
      })),
    }),
  );
  fs.writeFileSync(
    path.join(dir, 'check-runs.json'),
    JSON.stringify({ check_runs: opts.checkRuns || [] }),
  );
  // `opts.suiteRuns`: the workflow runs of the check suite that owns a bare check-run row.
  fs.writeFileSync(
    path.join(dir, 'suite-runs.json'),
    JSON.stringify({ workflow_runs: opts.suiteRuns || [] }),
  );
  fs.writeFileSync(
    path.join(dir, 'gh'),
    `#!/usr/bin/env bash
if [ "$1" = "pr" ] && [ "$2" = "checks" ]; then
  n=$(($(cat "${dir}/count") + 1)); echo "$n" > "${dir}/count"
  [ "$n" -ne "${opts.stopAfterPolls || 0}" ] || kill -TERM "$(cat "${dir}/script.pid")"
  f="${dir}/poll-$n.txt"; [ -f "$f" ] || f="${dir}/poll-${snapshots.length}.txt"
  cat "$f"; exit 0
fi
if [ "$1" = "pr" ] && [ "$2" = "view" ]; then
  cat "${dir}/comments.json"; exit 0
fi
if [ "$1" = "api" ]; then
  jqexpr=""; prev=""
  for a in "$@"; do [ "$prev" = "--jq" ] && jqexpr="$a"; prev="$a"; done
  case "$*" in
    *check-runs/[0-9]*) echo '{"check_suite":{"id":77}}' | jq -r "$jqexpr" ;;
    *check_suite_id=77*) jq -r "$jqexpr" "${dir}/suite-runs.json" ;;
    *check_name=CodeRabbit*) jq '{check_runs: [.check_runs[] | select(.name == "CodeRabbit")]}' "${dir}/check-runs.json" ;;
    *check-runs*) jq '{check_runs: .check_runs[0:30]}' "${dir}/check-runs.json" ;;
    *) echo '[]' ;;
  esac
  exit 0
fi
exit 0
`,
    { mode: 0o755 },
  );
  fs.writeFileSync(path.join(dir, 'curl'), `#!/usr/bin/env bash\necho '{"issues":[]}'\n`, {
    mode: 0o755,
  });
  // A fake `pgrep` standing in for "is the headless Codex for this PR still running": alive for
  // the first `codexAliveCalls` calls, gone afterwards (default: alive forever, i.e. the
  // pre-existing behaviour). `codexLog` is what the dead Codex left in its log.
  const aliveCalls = opts.codexAliveCalls === undefined ? 1e9 : opts.codexAliveCalls;
  fs.writeFileSync(path.join(dir, 'pgrep-count'), '0');
  fs.writeFileSync(
    path.join(dir, 'pgrep'),
    `#!/usr/bin/env bash
n=$(($(cat "${dir}/pgrep-count") + 1)); echo "$n" > "${dir}/pgrep-count"
[ "$n" -le ${aliveCalls} ]
`,
    { mode: 0o755 },
  );
  if (opts.codexLog) {
    fs.writeFileSync(path.join(dir, 'pr-491-codex-review-spec.log'), opts.codexLog);
  }

  // `exec` keeps the pid, so script.pid is the script's own, which the fake `gh` may signal.
  const result = spawnSync(
    'bash',
    [
      '-c',
      'echo $$ > "$1"; shift; exec bash "$@"',
      'bash',
      path.join(dir, 'script.pid'),
      script,
      '491',
      ...(opts.extraArgs || []),
    ],
    {
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        POLL_INTERVAL: '0',
        STABLE_POLLS: '3',
        CODEX_LOG_DIR: dir,
        ...env,
      },
      encoding: 'utf8',
      // A safety net only: a healthy run ends on its own or through `stopAfterPolls`.
      timeout: 20000,
    },
  );
  const polls = Number(fs.readFileSync(path.join(dir, 'count'), 'utf8'));
  const pgrepCalls = Number(fs.readFileSync(path.join(dir, 'pgrep-count'), 'utf8'));
  fs.rmSync(dir, { recursive: true, force: true });
  return { ...result, polls, pgrepCalls };
}

// Polls a "must keep waiting" test lets the script make before the fake `gh` ends it: more than
// STABLE_POLLS (3), so a script that wrongly settled would already have exited by then.
const STOP_POLLS = 6;

// The script was still polling when the fake `gh` terminated it: it neither exited by itself nor
// hit the safety timeout.
function assertStillWaiting(result, message) {
  assert.equal(result.error, undefined, 'the safety timeout must not be what ended the run');
  assert.equal(result.signal, 'SIGTERM', message);
  assert.equal(result.polls, STOP_POLLS, message);
}

const row = (name, bucket) => [name, bucket, '10s', `https://example.test/${name}`];
const GATE = 'All Checks Passed';

test('does not finish while jobs gated by needs: (Sonar, the aggregate gate) have not been created yet', () => {
  const early = [row('ESLint', 'pass'), row('Backend Unit Tests', 'pass')];
  const complete = [...early, row('SonarCloud Analysis', 'pass'), row(GATE, 'pass')];

  const result = run([early, early, complete]);

  assert.equal(result.status, 0);
  assert.ok(
    result.polls >= 3,
    `expected to keep polling past the early snapshot, polled ${result.polls}x`,
  );
  assert.match(result.stdout, /All 4 CI checks passed/);
});

test('reports a failing aggregate gate as a CI failure', () => {
  const result = run([
    [row('ESLint', 'pass'), row('SonarCloud Analysis', 'fail'), row(GATE, 'fail')],
  ]);

  assert.equal(result.status, 1);
  assert.match(result.stdout, /2 of 3 CI checks failed/);
  assert.match(result.stdout, /SonarCloud Analysis/);
});

test('keeps waiting while any row is still pending, then finishes at the gate', () => {
  const running = [row('ESLint', 'pass'), row('Backend Unit Tests', 'pending')];
  const done = [row('ESLint', 'pass'), row('Backend Unit Tests', 'pass'), row(GATE, 'pass')];

  const result = run([running, running, done]);

  assert.equal(result.status, 0);
  assert.ok(result.polls >= 3);
  assert.match(result.stdout, /All 3 CI checks passed/);
});

test('falls back to a stable check list, with a warning, when the gate row never appears', () => {
  const rows = [row('ESLint', 'pass'), row('Prettier', 'pass')];

  const result = run([rows]);

  assert.equal(result.status, 0);
  assert.ok(result.polls >= 4, `needs STABLE_POLLS unchanged polls, polled ${result.polls}x`);
  assert.match(result.stderr, /No 'All Checks Passed' row appeared/);
  assert.match(result.stdout, /All 2 CI checks passed/);
});

test('detects a Codex review comment even when its preamble wording drifts — PR #510 regression, 2026-09-24', () => {
  const done = [row('ESLint', 'pass'), row(GATE, 'pass')];
  const since = '2026-01-01T00:00:00Z';
  // Round 1 on PR #510 dropped the leading emoji and used a plain hyphen instead of the em
  // dash the skill's own template uses ("🤖 ... via /pr-review — Codex") — the old regex
  // (`Automated review via \`?/pr-review\`? — Codex`, connector hardcoded to the em dash)
  // never matched this and hung the script forever.
  const result = run(
    [done],
    {},
    {
      extraArgs: ['--wait-codex', '--since', since],
      comments: [
        {
          createdAt: '2026-01-01T00:05:00Z',
          url: 'https://example.test/codex-comment',
          body: '> Automated review via /pr-review - Codex, 4-agent review.\n\n## PR Review',
        },
      ],
    },
  );

  assert.equal(result.status, 0);
  assert.match(result.stdout, /Codex review: https:\/\/example\.test\/codex-comment/);
});

// PR #535 regression, 2026-09-29: a Codex report that starts straight at "## PR Review", with no
// "Automated review via /pr-review" line at all, was never detected, so the script waited forever
// with CI, SonarCloud and Codex all finished.
test('detects a Codex review comment that has no /pr-review preamble line — PR #535 regression', () => {
  const done = [row('ESLint', 'pass'), row(GATE, 'pass')];
  const since = '2026-01-01T00:00:00Z';

  const result = run(
    [done],
    {},
    {
      extraArgs: ['--wait-codex', '--since', since],
      comments: [
        {
          createdAt: '2026-01-01T00:05:00Z',
          url: 'https://example.test/codex-no-preamble',
          body: '## PR Review — #535 — M23-S18\n\n**Reviewed by:** Codex, 4-agent review\n',
        },
      ],
    },
  );

  assert.equal(result.status, 0);
  assert.match(result.stdout, /Codex review: https:\/\/example\.test\/codex-no-preamble/);
});

test('does not treat a review signed by someone else as the Codex review', () => {
  const done = [row('ESLint', 'pass'), row(GATE, 'pass')];
  const since = '2026-01-01T00:00:00Z';

  // No Codex report exists, so the script must keep waiting; the fake `gh` ends the run after STOP_POLLS polls.
  const result = run(
    [done],
    {},
    {
      extraArgs: ['--wait-codex', '--since', since],
      stopAfterPolls: STOP_POLLS,
      comments: [
        {
          createdAt: '2026-01-01T00:05:00Z',
          body: '## PR Review — #535 — M23-S18\n\n**Reviewed by:** a human teammate\n',
        },
      ],
    },
  );

  assertStillWaiting(result, 'a review signed by someone else must not end the wait');
  assert.doesNotMatch(result.stdout || '', /Codex review:/);
});

// PR #569 regression, 2026-10-07: the headless Codex found no story/TD ID in the PR, asked for
// one and exited without posting. The script then waited forever for a comment that could never
// arrive, with CI, SonarCloud and CodeRabbit all finished.
test('gives up with exit code 3 once Codex is no longer running and has posted nothing', () => {
  const done = [row('ESLint', 'pass'), row(GATE, 'pass')];

  const result = run(
    [done],
    { CODEX_GONE_POLLS: '2' },
    {
      extraArgs: ['--wait-codex', '--since', '2026-01-01T00:00:00Z'],
      codexAliveCalls: 0,
      codexLog:
        'PR #569 has no resolvable story/TD ID in its body.\nPlease provide the relevant ID.',
    },
  );

  assert.equal(result.status, 3);
  assert.match(result.stderr, /Codex is no longer running for PR #491/);
  assert.match(result.stderr, /no resolvable story\/TD ID/, "the dead run's own log tail is shown");
  assert.equal(result.pgrepCalls, 2, 'gave up after exactly CODEX_GONE_POLLS polls');
});

test('keeps waiting while a Codex process for the PR is still running', () => {
  const done = [row('ESLint', 'pass'), row(GATE, 'pass')];

  const result = run(
    [done],
    { CODEX_GONE_POLLS: '2' },
    {
      extraArgs: ['--wait-codex', '--since', '2026-01-01T00:00:00Z'],
      codexAliveCalls: 3,
    },
  );

  assert.equal(result.status, 3);
  assert.equal(result.pgrepCalls, 5, '3 polls with Codex alive, then 2 without');
});

test('a posted review wins over a missing Codex process', () => {
  const done = [row('ESLint', 'pass'), row(GATE, 'pass')];

  const result = run(
    [done],
    {},
    {
      extraArgs: ['--wait-codex', '--since', '2026-01-01T00:00:00Z'],
      codexAliveCalls: 0,
      comments: [
        {
          createdAt: '2026-01-01T00:05:00Z',
          url: 'https://example.test/codex-comment',
          body: '## PR Review\n\n**Reviewed by:** Codex',
        },
      ],
    },
  );

  assert.equal(result.status, 0);
  assert.match(result.stdout, /Codex review: https:\/\/example\.test\/codex-comment/);
});

test('CODEX_LIVENESS_CHECK=0 restores waiting indefinitely, for a Codex this host cannot see', () => {
  const done = [row('ESLint', 'pass'), row(GATE, 'pass')];

  const result = run(
    [done],
    { CODEX_LIVENESS_CHECK: '0', CODEX_GONE_POLLS: '1', POLL_INTERVAL: '0.1' },
    {
      extraArgs: ['--wait-codex', '--since', '2026-01-01T00:00:00Z'],
      codexAliveCalls: 0,
      stopAfterPolls: STOP_POLLS,
    },
  );

  assertStillWaiting(result, 'still polling when the run was stopped');
  assert.equal(result.pgrepCalls, 0, 'the process is never probed');
});

// CodeRabbit reports through a Checks-API check run named "CodeRabbit". A run with nothing to flag
// posts no review and no comment beyond its two bookkeeping acks, and the commit-status endpoint
// is empty, so before the check-run fallback this script waited on it forever.
const codeRabbitRun = (overrides = {}) => ({
  name: 'CodeRabbit',
  status: 'completed',
  conclusion: 'success',
  started_at: '2026-01-01T00:00:30Z',
  completed_at: '2026-01-01T00:07:00Z',
  output: { title: 'Finished' },
  ...overrides,
});
const BOOKKEEPING_ACKS = [
  {
    createdAt: '2026-01-01T00:00:05Z',
    author: 'coderabbitai',
    body: '<!-- This is an auto-generated comment: summarize by coderabbit.ai -->',
  },
  {
    createdAt: '2026-01-01T00:00:20Z',
    author: 'coderabbitai',
    body: '<!-- This is an auto-generated reply by CodeRabbit -->',
  },
];

test('treats a completed CodeRabbit check run as its response when it posted no review or comment', () => {
  const done = [row('ESLint', 'pass'), row(GATE, 'pass')];

  const result = run(
    [done],
    {},
    {
      extraArgs: ['--wait-coderabbit', '--since', '2026-01-01T00:00:00Z'],
      comments: BOOKKEEPING_ACKS,
      checkRuns: [codeRabbitRun()],
    },
  );

  assert.equal(result.status, 0);
  assert.match(result.stdout, /CodeRabbit: Finished/);
});

test('keeps waiting while the CodeRabbit check run is still in progress', () => {
  const done = [row('ESLint', 'pass'), row(GATE, 'pass')];

  const result = run(
    [done],
    {},
    {
      extraArgs: ['--wait-coderabbit', '--since', '2026-01-01T00:00:00Z'],
      comments: BOOKKEEPING_ACKS,
      checkRuns: [codeRabbitRun({ status: 'in_progress', conclusion: null })],
      stopAfterPolls: STOP_POLLS,
    },
  );

  assertStillWaiting(result, 'an unfinished CodeRabbit run must not end the wait');
});

test('ignores a CodeRabbit check run that started before this round', () => {
  const done = [row('ESLint', 'pass'), row(GATE, 'pass')];

  const result = run(
    [done],
    {},
    {
      extraArgs: ['--wait-coderabbit', '--since', '2026-01-01T00:00:00Z'],
      comments: BOOKKEEPING_ACKS,
      checkRuns: [codeRabbitRun({ started_at: '2025-12-31T23:00:00Z' })],
      stopAfterPolls: STOP_POLLS,
    },
  );

  assertStillWaiting(result, "an earlier round's finished run must not end this one");
});

test('finds the CodeRabbit check run on a head that carries more runs than one page holds', () => {
  const done = [row('ESLint', 'pass'), row(GATE, 'pass')];
  const unrelated = Array.from({ length: 40 }, (_, index) =>
    codeRabbitRun({ name: `job-${index}`, output: { title: 'Other' } }),
  );

  const result = run(
    [done],
    {},
    {
      extraArgs: ['--wait-coderabbit', '--since', '2026-01-01T00:00:00Z'],
      comments: BOOKKEEPING_ACKS,
      checkRuns: [...unrelated, codeRabbitRun()],
    },
  );

  assert.equal(result.status, 0);
  assert.match(result.stdout, /CodeRabbit: Finished/);
});

const ghost = (name) => [name, 'pending', '10s', `https://github.com/lmmoreira/ikaro/runs/555`];

test('exits 5, not green, when no CI check ran at all (a PR that conflicts with main runs none)', () => {
  const result = run([[]], {}, { fakeSleep: true });

  assert.equal(result.status, 5);
  assert.doesNotMatch(result.stdout, /CI checks passed/);
  assert.match(result.stdout, /No CI check ran/);
  assert.match(result.stdout, /mergeStateStatus/);
});

test('gives up with exit code 4 when the only pending check is a ghost of a completed workflow run — PR #712 regression', () => {
  const rows = [row('ESLint', 'pass'), ghost('actionlint')];

  const result = run([rows], { STUCK_POLLS: '3' }, { suiteRuns: [{ status: 'completed' }] });

  assert.equal(result.status, 4);
  assert.match(result.stderr, /can no longer finish/);
  assert.match(result.stderr, /actionlint/);
  assert.match(result.stderr, /gh run rerun/);
  assert.equal(result.polls, 4, 'gave up after STUCK_POLLS polls (plus the initial check)');
});

test('keeps waiting while the workflow run behind a pending check-run is still in progress', () => {
  const running = [row('ESLint', 'pass'), ghost('actionlint')];
  const done = [row('ESLint', 'pass'), row('actionlint', 'pass'), row(GATE, 'pass')];

  const result = run(
    [running, running, running, running, running, done],
    { STUCK_POLLS: '3' },
    { suiteRuns: [{ status: 'in_progress' }] },
  );

  assert.equal(result.status, 0);
  assert.ok(result.polls >= 6);
});

test('does not call a pending check stuck while another pending row is a real running job', () => {
  const rows = [row('Backend Unit Tests', 'pending'), ghost('actionlint')];
  const done = [row('Backend Unit Tests', 'pass'), row('actionlint', 'pass'), row(GATE, 'pass')];

  const result = run(
    [rows, rows, rows, rows, rows, done],
    { STUCK_POLLS: '3' },
    { suiteRuns: [{ status: 'completed' }] },
  );

  assert.equal(result.status, 0);
});

test('ignores a pending check whose suite has no workflow run (SonarCloud, a Terraform Cloud run)', () => {
  const rows = [row('ESLint', 'pass'), ghost('SonarCloud Code Analysis')];
  const done = [...rows.slice(0, 1), row('SonarCloud Code Analysis', 'pass'), row(GATE, 'pass')];

  const result = run([rows, rows, rows, rows, rows, done], { STUCK_POLLS: '3' }, { suiteRuns: [] });

  assert.equal(result.status, 0);
});
