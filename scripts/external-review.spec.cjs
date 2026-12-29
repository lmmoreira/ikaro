const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const script = process.env.EXTERNAL_REVIEW_SCRIPT || path.resolve(__dirname, 'external-review.sh');

// Runs the real script against fake `codex` / `claude` binaries. A fake is a bash snippet; it
// receives the real argv, so a spec can also assert how the reviewer was invoked.
function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'external-review-spec-'));
  const logs = path.join(dir, 'logs');
  fs.mkdirSync(logs);
  const fake = (name, body) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
    return file;
  };
  return { dir, logs, fake };
}

const markerDirs = new Map();
function markerDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'external-review-marker-'));
  markerDirs.set(dir, true);
  return dir;
}

function run(args, env = {}, { cwd } = {}) {
  const result = spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    cwd,
    timeout: 60_000,
    // The script records an open PR round in a marker file; a spec must never write the real one.
    env: { ...process.env, CLAUDECODE: '', PR_ROUND_MARKER_DIR: markerDir(), ...env },
  });
  const parse = (line) =>
    Object.fromEntries([...(line || '').matchAll(/(\w+)=(\S*)/g)].map((m) => [m[1], m[2]]));
  const statusLines = (result.stdout || '')
    .split('\n')
    .filter((l) => l.startsWith('EXTERNAL_REVIEW '));
  // `fields` is the first status line (the launch proof with --wait); `final` is the last (the outcome).
  return {
    code: result.status,
    out: result.stdout,
    err: result.stderr,
    fields: parse(statusLines[0]),
    final: parse(statusLines[statusLines.length - 1]),
  };
}

const base = (sb, extra = {}) => ({
  EXTERNAL_REVIEW_LOG_DIR: sb.logs,
  EXTERNAL_REVIEW_WATCH_SECONDS: '1',
  ...extra,
});
const pr = (...more) => [
  'dispatch',
  '--kind',
  'pr-review',
  '--id',
  '855',
  '--cwd',
  os.tmpdir(),
  ...more,
];
const discovery = (sb, ...more) => [
  'dispatch',
  '--kind',
  'story-discovery-review',
  '--id',
  'M26-S05',
  '--cwd',
  os.tmpdir(),
  '--draft',
  path.join(sb.dir, 'draft.md'),
  '--out',
  path.join(sb.dir, 'out', 'review.md'),
  ...more,
];

const LIMIT_LOG = [
  'Reading additional input from stdin...',
  'OpenAI Codex v0.167.2',
  'session id: 01a22337',
  'user',
  'Run the pr-review skill against GitHub PR #855',
  'ERROR: You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), try again at 7:51 PM.',
  'ERROR: You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), try again at 7:51 PM.',
].join('\n');

test('dry run: the default reviewer is Codex and the prompt keeps the pgrep contract', () => {
  const sb = sandbox();
  const r = run(pr('--round', '2', '--dry-run'), base(sb));
  assert.equal(r.code, 0);
  assert.equal(r.fields.reviewer, 'codex');
  assert.equal(r.fields.status, 'DRY_RUN');
  assert.equal(r.fields.log, path.join(sb.logs, 'pr-855-codex-review-r2.log'));
  const prompt = r.out.split('\n').find((l) => l.startsWith('prompt:'));
  assert.match(prompt, /against GitHub PR #855 on lmmoreira\/ikaro/);
  assert.match(prompt, /\.agents\/skills\/pr-review\/SKILL\.md/);
  assert.match(prompt, /review-pr-855/);
});

test('Codex runs at high reasoning effort unless told otherwise, and Claude never gets the flag', () => {
  const sb = sandbox();
  const command = (r) => r.out.split('\n').find((l) => l.startsWith('command:'));
  assert.match(command(run(pr('--dry-run'), base(sb))), /-c model_reasoning_effort=high/);
  assert.match(
    command(run(discovery(sb, '--dry-run'), base(sb))),
    /-c model_reasoning_effort=high/,
  );
  const lowered = run(pr('--dry-run'), base(sb, { EXTERNAL_REVIEW_CODEX_EFFORT: 'medium' }));
  assert.match(command(lowered), /-c model_reasoning_effort=medium/);
  assert.doesNotMatch(command(lowered), /model_reasoning_effort=high/);
  const claude = run(discovery(sb, '--reviewer', 'claude', '--dry-run'), base(sb));
  assert.doesNotMatch(command(claude), /model_reasoning_effort/);
});

test('Codex first, always: both kinds default to Codex, and Claude is chosen only explicitly', () => {
  const sb = sandbox();
  const pr1 = run(
    ['dispatch', '--kind', 'pr-review', '--id', '855', '--cwd', os.tmpdir(), '--dry-run'],
    base(sb),
  );
  assert.equal(pr1.fields.reviewer, 'codex');
  const round3 = run(
    [
      'dispatch',
      '--kind',
      'pr-review',
      '--id',
      '855',
      '--round',
      '3',
      '--cwd',
      os.tmpdir(),
      '--dry-run',
    ],
    base(sb),
  );
  assert.equal(round3.fields.reviewer, 'codex');
  const disc = run(discovery(sb, '--dry-run'), base(sb));
  assert.equal(disc.fields.reviewer, 'codex');
  // CLAUDECODE (a Claude session) must not change the choice any more.
  const inClaude = run(discovery(sb, '--dry-run'), base(sb, { CLAUDECODE: '1' }));
  assert.equal(inClaude.fields.reviewer, 'codex');
  // The removed "other tool" option is rejected, not silently ignored.
  assert.equal(
    run(
      ['dispatch', '--kind', 'pr-review', '--id', '855', '--author', 'claude', '--dry-run'],
      base(sb),
    ).code,
    2,
  );
});

test('the Claude fallback: --reviewer claude gives a restricted tool list and its own log name', () => {
  const sb = sandbox();
  const r = run(discovery(sb, '--reviewer', 'claude', '--dry-run'), base(sb));
  assert.equal(r.fields.reviewer, 'claude');
  assert.equal(r.fields.log, path.join(sb.logs, 'story-M26-S05-claude-review-r1.log'));
  const command = r.out.split('\n').find((l) => l.startsWith('command:'));
  assert.match(command, /claude -p/);
  assert.match(command, /--permission-mode dontAsk/);
  assert.match(command, /\.claude\/commands\/story-discovery-review\.md/);
  assert.doesNotMatch(command, /dangerously-skip-permissions|bypassPermissions/);
  const pr1 = run(
    [
      'dispatch',
      '--kind',
      'pr-review',
      '--id',
      '855',
      '--reviewer',
      'claude',
      '--cwd',
      os.tmpdir(),
      '--dry-run',
    ],
    base(sb),
  );
  assert.equal(pr1.fields.reviewer, 'claude');
});

test('dry run: story-discovery-review prompt names the story, the draft and the output file', () => {
  const sb = sandbox();
  const r = run(discovery(sb, '--dry-run'), base(sb));
  assert.equal(r.fields.log, path.join(sb.logs, 'story-M26-S05-codex-review-r1.log'));
  const command = r.out.split('\n').find((l) => l.startsWith('command:'));
  assert.match(command, /story-discovery-review/);
  assert.match(command, /M26-S05/);
  assert.match(command, /draft\.md/);
  assert.match(command, /review\.md/);
});

test('dry run: a story id with a letter suffix is accepted for a milestone and for a TD story', () => {
  const sb = sandbox();
  for (const id of ['M26-S19b', 'TD78-S06b']) {
    const args = discovery(sb, '--dry-run');
    args[args.indexOf('M26-S05')] = id;
    const r = run(args, base(sb));
    assert.equal(r.fields.log, path.join(sb.logs, `story-${id}-codex-review-r1.log`));
  }
});

test('--draft-mode says so in the prompt and also accepts a bare milestone id', () => {
  const args = [
    'dispatch',
    '--kind',
    'story-discovery-review',
    '--draft',
    'a',
    '--out',
    'b',
    '--dry-run',
  ];
  for (const id of ['TD82', 'M27-S01', 'M27']) {
    const result = run([...args, '--id', id, '--draft-mode']);
    assert.equal(result.code, 0, id);
    assert.match(result.out, /This is draft mode/);
  }
  assert.doesNotMatch(run([...args, '--id', 'TD82']).out, /This is draft mode/);
});

test('--draft-mode is refused for a PR review', () => {
  const result = run([
    'dispatch',
    '--kind',
    'pr-review',
    '--id',
    '855',
    '--draft-mode',
    '--dry-run',
  ]);
  assert.equal(result.code, 2);
});

test('a PR prompt takes the story-less sentence from --extra-file', () => {
  const sb = sandbox();
  const extra = path.join(sb.dir, 'extra.txt');
  fs.writeFileSync(extra, 'This PR is intentionally story-less.');
  const r = run(pr('--dry-run', '--extra-file', extra), base(sb));
  const prompt = r.out.split('\n').find((l) => l.startsWith('prompt:'));
  assert.match(prompt, /intentionally story-less\.$/);
});

test('bad arguments exit 2 without launching anything', () => {
  const sb = sandbox();
  const bad = [
    ['dispatch', '--kind', 'nonsense', '--id', '1'],
    ['dispatch', '--kind', 'pr-review', '--id', 'abc'],
    ['dispatch', '--kind', 'pr-review', '--id', '1; rm -rf /'],
    ['dispatch', '--kind', 'story-discovery-review', '--id', 'M26', '--draft', 'a', '--out', 'b'],
    ['dispatch', '--kind', 'story-discovery-review', '--id', 'M26-S05'],
    [
      'dispatch',
      '--kind',
      'story-discovery-review',
      '--id',
      'TD78-S06bb',
      '--draft',
      'a',
      '--out',
      'b',
    ],
    ['dispatch', '--kind', 'pr-review', '--id', '1', '--round', '../x'],
    ['dispatch', '--kind', 'pr-review', '--id', '1', '--author', 'gemini'],
    ['cleanup', '--id', '12*'],
    ['classify'],
    ['frobnicate'],
    [],
  ];
  for (const args of bad) {
    const r = run(args, base(sb));
    assert.equal(r.code, 2, `expected exit 2 for ${JSON.stringify(args)}, got ${r.code}\n${r.err}`);
  }
});

test('UNAVAILABLE (13): the reviewer binary is not installed', () => {
  const sb = sandbox();
  const r = run(pr(), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: path.join(sb.dir, 'no-such-codex') }));
  assert.equal(r.code, 13);
  assert.equal(r.fields.status, 'UNAVAILABLE');
  assert.match(r.out, /action: fallback for this round AND tell the user/);
});

test('LIMIT (10): the real usage-limit text, fallback and no user interruption', () => {
  const sb = sandbox();
  const codex = sb.fake('codex', `cat <<'EOF'\n${LIMIT_LOG}\nEOF\nexit 1`);
  const r = run(pr(), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: codex }));
  assert.equal(r.code, 10);
  assert.equal(r.fields.status, 'LIMIT');
  assert.match(r.out, /not a stuck condition, no need to interrupt the user/);
  assert.doesNotMatch(r.out, /tell the user/);
});

test('LIMIT is recognised even when the CLI exits 0 inside the watch window', () => {
  const sb = sandbox();
  const codex = sb.fake('codex', `cat <<'EOF'\n${LIMIT_LOG}\nEOF\nexit 0`);
  const r = run(pr(), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: codex }));
  assert.equal(r.code, 10);
});

test('AUTH (12): a signed-out claude reviewer says so and asks for the user', () => {
  const sb = sandbox();
  const claude = sb.fake(
    'claude',
    "echo 'Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again.'; exit 1",
  );
  const r = run(
    [
      'dispatch',
      '--kind',
      'pr-review',
      '--id',
      '855',
      '--reviewer',
      'claude',
      '--cwd',
      os.tmpdir(),
    ],
    base(sb, { EXTERNAL_REVIEW_CLAUDE_BIN: claude }),
  );
  assert.equal(r.code, 12);
  assert.equal(r.fields.status, 'AUTH');
  assert.match(r.out, /tell the user in the same turn to sign claude in again/);
});

test('claude reviewer: the token file reaches the child environment and never the output or the log', () => {
  const sb = sandbox();
  // Generated per run, so no token-shaped literal is ever committed (Gitleaks gates this repo).
  const secret = `spec-${require('node:crypto').randomBytes(12).toString('hex')}`;
  const tokenFile = path.join(sb.dir, 'token');
  fs.writeFileSync(tokenFile, `${secret}\n`);
  const claude = sb.fake(
    'claude',
    '[ "$CLAUDE_CODE_OAUTH_TOKEN" = "' + secret + '" ] && echo has-token || echo no-token; exit 0',
  );
  const args = [
    'dispatch',
    '--kind',
    'pr-review',
    '--id',
    '855',
    '--reviewer',
    'claude',
    '--cwd',
    os.tmpdir(),
  ];
  const r = run(
    args,
    base(sb, { EXTERNAL_REVIEW_CLAUDE_BIN: claude, EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE: tokenFile }),
  );
  assert.equal(r.code, 0);
  const log = fs.readFileSync(r.fields.log, 'utf8');
  assert.match(log, /has-token/);
  for (const text of [r.out, r.err, log]) assert.ok(!text.includes(secret), 'the token leaked');
});

test('the log is created owner-only and never through a pre-existing symlink', () => {
  const sb = sandbox();
  const codex = sb.fake('codex', "echo 'session id: abc'; sleep 30");
  const victim = path.join(sb.dir, 'victim.txt');
  fs.writeFileSync(victim, 'precious');
  const planted = path.join(sb.logs, 'pr-855-codex-review-r1.log');
  fs.symlinkSync(victim, planted);
  const r = run(pr(), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: codex }));
  const pid = Number(r.fields.pid);
  try {
    assert.equal(r.code, 0);
    assert.equal(
      fs.readFileSync(victim, 'utf8'),
      'precious',
      'the symlink target was written through',
    );
    assert.equal(fs.lstatSync(r.fields.log).isSymbolicLink(), false);
    assert.equal(fs.statSync(r.fields.log).mode & 0o777, 0o600);
  } finally {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        /* gone */
      }
    }
  }
});

test('an update notice that contains the token is redacted too', () => {
  const sb = sandbox();
  const secret = `spec-${require('node:crypto').randomBytes(12).toString('hex')}`;
  const tokenFile = path.join(sb.dir, 'token');
  fs.writeFileSync(tokenFile, secret);
  const claude = sb.fake('claude', 'echo "Update available: $CLAUDE_CODE_OAUTH_TOKEN"; exit 0');
  const r = run(
    [
      'dispatch',
      '--kind',
      'pr-review',
      '--id',
      '855',
      '--reviewer',
      'claude',
      '--cwd',
      os.tmpdir(),
    ],
    base(sb, {
      EXTERNAL_REVIEW_CLAUDE_BIN: claude,
      EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE: tokenFile,
      CLAUDE_CODE_OAUTH_TOKEN: '',
    }),
  );
  assert.match(r.out, /update notice/);
  assert.ok(
    !r.out.includes(secret) && !r.err.includes(secret),
    'the token leaked through the update notice',
  );
});

test('claude reviewer: an exported CLAUDE_CODE_OAUTH_TOKEN wins over the token file; no source leaves it unset', () => {
  const sb = sandbox();
  const tokenFile = path.join(sb.dir, 'token');
  fs.writeFileSync(tokenFile, 'file-value');
  const claude = sb.fake('claude', 'echo "token=[$CLAUDE_CODE_OAUTH_TOKEN]"; exit 0');
  const args = [
    'dispatch',
    '--kind',
    'pr-review',
    '--id',
    '855',
    '--reviewer',
    'claude',
    '--cwd',
    os.tmpdir(),
  ];
  const exported = run(
    args,
    base(sb, {
      EXTERNAL_REVIEW_CLAUDE_BIN: claude,
      EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE: tokenFile,
      CLAUDE_CODE_OAUTH_TOKEN: 'from-env',
    }),
  );
  assert.match(fs.readFileSync(exported.fields.log, 'utf8'), /token=\[from-env\]/);
  const none = run(
    args,
    base(sb, { EXTERNAL_REVIEW_CLAUDE_BIN: claude, CLAUDE_CODE_OAUTH_TOKEN: '' }),
  );
  assert.match(fs.readFileSync(none.fields.log, 'utf8'), /token=\[\]/);
  const missing = run(
    args,
    base(sb, {
      EXTERNAL_REVIEW_CLAUDE_BIN: claude,
      CLAUDE_CODE_OAUTH_TOKEN: '',
      EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE: path.join(sb.dir, 'nope'),
    }),
  );
  assert.equal(missing.code, 0);
});

test('the codex reviewer never receives the Claude token', () => {
  const sb = sandbox();
  const tokenFile = path.join(sb.dir, 'token');
  fs.writeFileSync(tokenFile, 'codex-must-not-see-this');
  const codex = sb.fake(
    'codex',
    'echo "token=[$CLAUDE_CODE_OAUTH_TOKEN]"; echo "session id: x"; exit 0',
  );
  // A non-empty token inherited from the caller's own environment must not reach Codex either.
  const r = run(
    pr(),
    base(sb, {
      EXTERNAL_REVIEW_CODEX_BIN: codex,
      EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE: tokenFile,
      CLAUDE_CODE_OAUTH_TOKEN: 'inherited-by-the-caller',
    }),
  );
  const log = fs.readFileSync(r.fields.log, 'utf8');
  assert.match(log, /token=\[\]/);
  assert.ok(!log.includes('inherited-by-the-caller') && !log.includes('codex-must-not-see-this'));
});

test('a failure tail the script prints never repeats the token, even when the child echoed it', () => {
  const sb = sandbox();
  const secret = `spec-${require('node:crypto').randomBytes(12).toString('hex')}`;
  const tokenFile = path.join(sb.dir, 'token');
  fs.writeFileSync(tokenFile, secret);
  const claude = sb.fake('claude', `echo "boom while using $CLAUDE_CODE_OAUTH_TOKEN"; exit 2`);
  const r = run(
    [
      'dispatch',
      '--kind',
      'pr-review',
      '--id',
      '855',
      '--reviewer',
      'claude',
      '--cwd',
      os.tmpdir(),
    ],
    base(sb, {
      EXTERNAL_REVIEW_CLAUDE_BIN: claude,
      EXTERNAL_REVIEW_CLAUDE_TOKEN_FILE: tokenFile,
      CLAUDE_CODE_OAUTH_TOKEN: '',
    }),
  );
  assert.equal(r.code, 14);
  assert.match(r.out, /boom while using \[redacted\]/);
  assert.ok(
    !r.out.includes(secret) && !r.err.includes(secret),
    'the token leaked into the script output',
  );
});

test('AUTH (12): a codex login failure is not mistaken for a usage limit', () => {
  const sb = sandbox();
  const codex = sb.fake(
    'codex',
    "echo 'ERROR: not logged in. Run `codex login` to continue (rate limit info unavailable).'; exit 1",
  );
  const r = run(pr(), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: codex }));
  assert.equal(r.code, 12);
});

test('UPDATE (11): an outdated CLI asks for the user and still falls back', () => {
  const sb = sandbox();
  const codex = sb.fake(
    'codex',
    "echo 'ERROR: this version of Codex is outdated. Please update: npm install -g @openai/codex'; exit 1",
  );
  const r = run(pr(), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: codex }));
  assert.equal(r.code, 11);
  assert.equal(r.fields.status, 'UPDATE');
  assert.match(
    r.out,
    /fallback for this round AND tell the user in the same turn that the codex CLI needs updating/,
  );
});

test('an update notice on a healthy run is a note, never a failure', () => {
  const sb = sandbox();
  const codex = sb.fake(
    'codex',
    "echo 'session id: abc'; echo 'Update available! 0.167.2 -> 0.170.0'; echo done; exit 0",
  );
  const r = run(pr(), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: codex }));
  assert.equal(r.code, 0);
  assert.equal(r.fields.status, 'FINISHED');
  assert.match(r.out, /printed an update notice \(not a failure\)/);
});

test('FAILED (14): an unrecognised error prints the log tail and asks for the user', () => {
  const sb = sandbox();
  const codex = sb.fake('codex', "echo 'ERROR: disk exploded'; exit 1");
  const r = run(pr(), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: codex }));
  assert.equal(r.code, 14);
  assert.match(r.out, /--- tail of .* ---/);
  assert.match(r.out, /disk exploded/);
  assert.match(r.out, /tell the user in the same turn/);
});

test('FAILED (14): a non-zero exit with no error line is still a failure', () => {
  const sb = sandbox();
  const codex = sb.fake('codex', 'echo started; exit 3');
  const r = run(pr(), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: codex }));
  assert.equal(r.code, 14);
  assert.match(r.out, /exit status 3/);
});

test('STARTED (0): a live run is detached, its pid is alive and matches the pgrep contract', () => {
  const sb = sandbox();
  const codex = sb.fake('codex', "echo 'session id: abc'; sleep 30");
  const r = run(pr(), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: codex }));
  const pid = Number(r.fields.pid);
  try {
    // scripts/pr-round-status.sh liveness: pgrep -f "codex exec.*PR #<N>" must find this run.
    const found = spawnSync('pgrep', ['-f', 'codex exec.*PR #855([^0-9]|$)'], { encoding: 'utf8' });
    assert.ok(
      found.stdout.split('\n').map(Number).includes(pid),
      `pgrep did not list ${pid}: ${found.stdout}`,
    );
    assert.equal(r.code, 0);
    assert.equal(r.fields.status, 'STARTED');
    assert.ok(pid > 1);
    assert.doesNotThrow(() => process.kill(pid, 0));
    assert.ok(fs.readFileSync(r.fields.log, 'utf8').includes('session id: abc'));
  } finally {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        /* gone */
      }
    }
  }
});

test('FINISHED (0) with --out written; NO_OUTPUT (16) when the report is missing', () => {
  const sb = sandbox();
  const writes = sb.fake(
    'codex',
    `echo 'session id: abc'; out="${path.join(sb.dir, 'out', 'review.md')}"; echo 'VERDICT: APPROVE' > "$out"; exit 0`,
  );
  const ok = run(discovery(sb, '--wait'), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: writes }));
  assert.equal(ok.code, 0);
  assert.equal(ok.final.status, 'FINISHED');

  const silent = sb.fake('codex2', "echo 'session id: abc'; exit 0");
  const bad = run(discovery(sb, '--wait'), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: silent }));
  assert.equal(bad.code, 16);
  assert.equal(bad.final.status, 'NO_OUTPUT');
});

test('--wait prints the launch proof as soon as the run is verified and the outcome last', () => {
  const sb = sandbox();
  const codex = sb.fake('codex', "echo 'session id: abc'; sleep 2; echo 'tokens used'; exit 0");
  const r = run(pr('--wait'), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: codex }));
  const lines = r.out.split('\n').filter((l) => l.startsWith('EXTERNAL_REVIEW '));
  assert.equal(lines.length, 2, r.out);
  assert.match(lines[0], /status=STARTED/);
  assert.match(lines[1], /status=FINISHED/);
  assert.equal(r.code, 0);
});

test('a stale --out file from an earlier round never counts as this round’s report', () => {
  const sb = sandbox();
  const out = path.join(sb.dir, 'out', 'review.md');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, 'VERDICT: APPROVE (round 1)');
  const silent = sb.fake('codex', "echo 'session id: abc'; exit 0");
  const r = run(discovery(sb, '--wait'), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: silent }));
  assert.equal(r.code, 16);
});

test('--wait: a run that outlives the ceiling is stopped (TIMEOUT 15) and leaves no process behind', () => {
  const sb = sandbox();
  const codex = sb.fake('codex', "echo 'session id: abc'; exec sleep 60");
  const r = run(
    pr('--wait'),
    base(sb, { EXTERNAL_REVIEW_CODEX_BIN: codex, EXTERNAL_REVIEW_TIMEOUT: '3' }),
  );
  assert.equal(r.code, 15);
  assert.equal(r.final.status, 'TIMEOUT');
  assert.equal(r.fields.status, 'STARTED');
  assert.throws(() => process.kill(Number(r.fields.pid), 0));
});

test('a long run whose body quotes a usage-limit error is FINISHED, not LIMIT', () => {
  const sb = sandbox();
  const codex = sb.fake(
    'codex',
    "echo 'session id: abc'; sleep 2; echo 'ERROR: You hit your usage limit (quoted from a PR comment)'; echo 'VERDICT: APPROVE'; exit 0",
  );
  const r = run(pr('--wait'), base(sb, { EXTERNAL_REVIEW_CODEX_BIN: codex }));
  assert.equal(r.code, 0);
  assert.equal(r.final.status, 'FINISHED');
});

test('classify reads a finished dispatch log: limit, clean, and a missing file', () => {
  const sb = sandbox();
  const limit = path.join(sb.logs, 'pr-855-codex-review-r2.log');
  fs.writeFileSync(limit, LIMIT_LOG);
  assert.equal(run(['classify', limit]).code, 10);
  const clean = path.join(sb.logs, 'pr-1-codex-review-r1.log');
  fs.writeFileSync(clean, 'session id: abc\nVERDICT: APPROVE\ntokens used\n3,305\n');
  assert.equal(run(['classify', clean]).code, 0);
  assert.equal(run(['classify', path.join(sb.logs, 'nope.log')]).code, 14);
});

test('classify: no error line is not enough; a Codex log that just stops is a failure', () => {
  const sb = sandbox();
  const stopped = path.join(sb.logs, 'pr-9-codex-review-r1.log');
  fs.writeFileSync(
    stopped,
    'session id: abc\nuser\nRun the pr-review skill\nexec\n/bin/bash -lc ls\n',
  );
  const r = run(['classify', stopped]);
  assert.equal(r.code, 14);
  assert.match(r.out, /no completion marker/);
  const finished = path.join(sb.logs, 'pr-10-codex-review-r1.log');
  fs.writeFileSync(finished, 'session id: abc\nVERDICT: APPROVE\ntokens used\n3,305\n');
  assert.equal(run(['classify', finished]).code, 0);
  const empty = path.join(sb.logs, 'pr-11-codex-review-r1.log');
  fs.writeFileSync(empty, '');
  assert.equal(run(['classify', empty]).code, 14);
});

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
}

test('cleanup removes one PR’s leftovers and worktrees and never a longer-numbered PR’s', () => {
  const sb = sandbox();
  const tmp = path.join(sb.dir, 'tmp');
  fs.mkdirSync(tmp);
  const repo = path.join(sb.dir, 'repo');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(
    repo,
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@t',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'init',
  );
  const mine = path.join(tmp, 'pr12-review');
  const other = path.join(tmp, 'pr123-review');
  const reviewWt = path.join(repo, '.claude', 'worktrees', 'review-pr-12');
  const unrelated = path.join(repo, '.claude', 'worktrees', 'feat-keep');
  git(repo, 'worktree', 'add', '-q', '-b', 'b1', mine);
  git(repo, 'worktree', 'add', '-q', '-b', 'b2', other);
  git(repo, 'worktree', 'add', '-q', '-b', 'b3', reviewWt);
  git(repo, 'worktree', 'add', '-q', '-b', 'b4', unrelated);
  const keep = [
    path.join(sb.logs, 'pr-123-codex-review-r1.log'),
    path.join(tmp, 'pr-review-123.x'),
  ];
  const drop = [
    path.join(sb.logs, 'pr-12-codex-review-r1.log'),
    path.join(sb.logs, 'pr-12-claude-review-r2.log'),
    path.join(tmp, 'pr-review-12.scratch'),
  ];
  [...keep, ...drop].forEach((f) => fs.writeFileSync(f, 'x'));

  const r = run(['cleanup', '--id', '12', '--tmp', tmp, '--repo', repo], base(sb));
  assert.equal(r.code, 0, r.err);
  drop.forEach((f) => assert.equal(fs.existsSync(f), false, `${f} should be gone`));
  keep.forEach((f) => assert.equal(fs.existsSync(f), true, `${f} must survive`));
  assert.equal(fs.existsSync(mine), false);
  assert.equal(fs.existsSync(reviewWt), false);
  assert.equal(fs.existsSync(other), true);
  assert.equal(fs.existsSync(unrelated), true);
});

test('cleanup is also skipped for a reviewer started by absolute path, and for claude -p', () => {
  const sb = sandbox();
  const cases = [
    ['/opt/some/bin/codex exec -C /x PR #7778 on repo', 7778],
    ['/usr/local/bin/claude -p PR #7779 run', 7779],
  ];
  for (const [argv0, id] of cases) {
    const log = path.join(sb.logs, `pr-${id}-codex-review-r1.log`);
    fs.writeFileSync(log, 'x');
    const live = spawnSync(
      'bash',
      ['-c', `exec -a "${argv0}" sleep 30 </dev/null >/dev/null 2>&1 & echo $!`],
      { encoding: 'utf8' },
    );
    const pid = Number(live.stdout.trim());
    try {
      const r = run(['cleanup', '--id', String(id), '--tmp', sb.dir, '--repo', sb.dir], base(sb));
      assert.match(r.out, /still running; skipped/, argv0);
      assert.equal(fs.existsSync(log), true);
    } finally {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        /* gone */
      }
    }
  }
});

test('cleanup is skipped while a reviewer for that PR is still running', () => {
  const sb = sandbox();
  const log = path.join(sb.logs, 'pr-7777-codex-review-r1.log');
  fs.writeFileSync(log, 'x');
  const live = spawnSync(
    'bash',
    ['-c', 'exec -a "codex exec PR #7777" sleep 30 </dev/null >/dev/null 2>&1 & echo $!'],
    { encoding: 'utf8' },
  );
  const pid = Number(live.stdout.trim());
  try {
    const r = run(['cleanup', '--id', '7777', '--tmp', sb.dir, '--repo', sb.dir], base(sb));
    assert.equal(r.code, 0);
    assert.match(r.out, /still running; skipped/);
    assert.equal(fs.existsSync(log), true);
  } finally {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* gone */
    }
  }
});

test('a PR review dispatch records the open round in the marker, a dry run and a story review do not', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'external-review-marker-'));
  const dry = run(['dispatch', '--kind', 'pr-review', '--id', '987', '--dry-run'], {
    PR_ROUND_MARKER_DIR: dir,
    CLAUDE_CODE_SESSION_ID: 'session-a',
  });
  assert.equal(dry.code, 0);
  assert.equal(fs.existsSync(path.join(dir, 'session-a')), false);

  // A counter left by an earlier round of the same PR must not shorten this one.
  fs.mkdirSync(path.join(dir, 'session-a'));
  fs.writeFileSync(path.join(dir, 'session-a/987.blocks'), '40');

  const sb = sandbox();
  const codex = sb.fake('codex', 'exit 0');
  const live = run(['dispatch', '--kind', 'pr-review', '--id', '987', '--wait'], {
    PR_ROUND_MARKER_DIR: dir,
    CLAUDE_CODE_SESSION_ID: 'session-a',
    EXTERNAL_REVIEW_CODEX_BIN: codex,
    EXTERNAL_REVIEW_LOG_DIR: sb.logs,
  });
  assert.notEqual(live.code, 2, live.err);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'session-a')), ['987']);

  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'external-review-marker-'));
  const draft = path.join(sb.dir, 'draft.md');
  fs.writeFileSync(draft, 'draft');
  run(
    [
      'dispatch',
      '--kind',
      'story-discovery-review',
      '--id',
      'TD78-S09',
      '--draft',
      draft,
      '--out',
      path.join(sb.dir, 'out.md'),
      '--dry-run',
    ],
    { PR_ROUND_MARKER_DIR: other, CLAUDE_CODE_SESSION_ID: 'session-a' },
  );
  assert.deepEqual(fs.readdirSync(other), []);
});

// The Stop hook against a throwaway repository, with a fake `gh` that reports the given PR state.
function stopHook(session, { state = 'OPEN' } = {}) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-round-hook-'));
  spawnSync('git', ['init', '-q', repo]);
  fs.mkdirSync(path.join(repo, 'scripts'));
  fs.writeFileSync(path.join(repo, 'scripts/pr-round-status.sh'), 'echo "status of $1"\n');
  const bin = path.join(repo, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\necho ${state}\n`, { mode: 0o755 });
  const marker = path.join(repo, '.git/pr-rounds/session-a/987');
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, '');
  const result = spawnSync('bash', [path.resolve(__dirname, '../.claude/hooks/pr-round-open.sh')], {
    encoding: 'utf8',
    input: JSON.stringify({ session_id: session, cwd: repo }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: repo, PATH: `${bin}:${process.env.PATH}` },
  });
  return { code: result.status, err: result.stderr, marker };
}

test('the Stop hook holds the session that owns the round, naming its marker', () => {
  const held = stopHook('session-a');
  assert.equal(held.code, 2);
  assert.match(held.err, /status of 987/);
  assert.match(held.err, /pr-rounds\/session-a\/987/);
});

test('the Stop hook never holds a session for the round of another', () => {
  const other = stopHook('session-b');
  assert.equal(other.code, 0);
  assert.equal(other.err, '');
  assert.equal(fs.existsSync(other.marker), true);
});

test('the Stop hook removes the marker of a merged PR', () => {
  const merged = stopHook('session-a', { state: 'MERGED' });
  assert.equal(merged.code, 0);
  assert.equal(fs.existsSync(merged.marker), false);
});
